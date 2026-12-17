// Ler a foto ou o PDF de uma mensagem do WhatsApp no PC e montar o texto do turno (item 7, 17/12/2026).
//
// Duas portas:
//  · textoDoTurnoComMidia (ai-agent): a mensagem do DONO que abriu o turno trouxe foto/PDF → o conteúdo entra no texto
//    do turno, num bloco marcado, abaixo da legenda (que continua sendo o pedido). Áudio sem transcrição → aviso.
//  · lerMidiaDaMensagem (whatsapp-read-media, pela ferramenta read_supplier_media): foto/PDF de qualquer contato.
//
// O caminho do arquivo: whatsapp_messages.raw_payload.data.key → Evolution (getBase64FromMediaMessage, a mesma
// baixarMidia dos comprovantes, com teto de 15 MB lendo em pedaços) → tipo real pelos bytes → leitor do PC
// (leitor-do-pc.ts). Nada aqui lança: toda falha vira Leitura { ok: false, motivo }.
import { baixarMidia, LIMITE_BYTES, tamanhoDeclarado, telefoneDaChave, tipoReal } from "../../comprovantes/midia.ts";
import {
  blocoDoArquivoDoDono,
  blocoDoAudioNaoTranscrito,
  type Leitura,
  leituraLigada,
  type MotivoDaFalha,
  temTextoLegivel,
  textoDoTurnoComBloco,
  type TipoDoArquivo,
} from "./conteudo-do-arquivo.ts";
import { type DepsDoLeitor, lerNoPc, type ResultadoDoPc } from "./leitor-do-pc.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
type Qualquer = any;

export interface LinhaDaMensagem {
  id: string;
  body?: string | null;
  message_type?: string | null;
  raw_payload?: unknown;
  phone_normalized?: string | null;
  wa_message_id?: string | null;
  occurred_at?: string | null;
  created_at?: string | null;
}

export const COLUNAS_DA_MENSAGEM = "id, body, message_type, raw_payload, phone_normalized, wa_message_id, occurred_at, created_at";

const ENVELOPES = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension", "documentWithCaptionMessage"];

/** A foto/o documento do payload (desembrulha os envelopes; o documento com legenda chega como message_type "text"). */
export function midiaDoPayload(raw: unknown): { kind: "image" | "document"; mimetype: string | null; nome: string | null } | null {
  let m = (raw as Qualquer)?.data?.message;
  for (let nivel = 0; nivel < 3 && m && typeof m === "object"; nivel++) {
    const dentro = ENVELOPES.map((k) => m[k]?.message).find((x) => x && typeof x === "object");
    if (!dentro) break;
    m = dentro;
  }
  if (!m || typeof m !== "object") return null;
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  if (m.imageMessage && typeof m.imageMessage === "object") return { kind: "image", mimetype: texto(m.imageMessage.mimetype), nome: null };
  if (m.documentMessage && typeof m.documentMessage === "object") {
    return { kind: "document", mimetype: texto(m.documentMessage.mimetype), nome: texto(m.documentMessage.fileName) };
  }
  return null;
}

/** A mensagem é foto ou documento? Pelo message_type, ou pelo payload (documento com legenda). */
export function tipoDaMidia(msg: Pick<LinhaDaMensagem, "message_type" | "raw_payload">): "image" | "document" | null {
  if (msg.message_type === "image" || msg.message_type === "document") return msg.message_type;
  return midiaDoPayload(msg.raw_payload)?.kind ?? null;
}

/** O tipo que o assistente lê ("foto", "pdf"…), pelo que o WhatsApp declarou (antes de baixar). */
function tipoDeclarado(kind: "image" | "document", mimetype: string | null): TipoDoArquivo {
  if (kind === "image") return "foto";
  const m = String(mimetype ?? "").toLowerCase();
  if (m.includes("pdf")) return "pdf";
  if (m.includes("xml")) return "xml";
  if (m.startsWith("image/")) return "foto";
  return "arquivo";
}

/**
 * A key do payload pode baixar a mídia DESTA linha? Mesmo id de mensagem e mesma conversa (telefone). Sem isso, uma key
 * trocada faria ler a mídia de outra conversa. Diferente dos comprovantes, aceita a mídia que a HBR mandou (fromMe).
 */
export function chaveDaLinha(msg: LinhaDaMensagem): unknown | null {
  const k = (msg.raw_payload as Qualquer)?.data?.key;
  if (!k || typeof k !== "object" || typeof k.id !== "string" || typeof k.remoteJid !== "string") return null;
  if (msg.wa_message_id && k.id !== msg.wa_message_id) return null;
  if (msg.phone_normalized && telefoneDaChave(k) !== msg.phone_normalized) return null;
  return k;
}

export interface DepsDaMidia {
  baixar?: typeof baixarMidia;
  lerNoPc?: (admin: Db, a: Parameters<typeof lerNoPc>[1], deps?: DepsDoLeitor) => Promise<ResultadoDoPc>;
  leitor?: DepsDoLeitor;
}

/** Lê a foto/o PDF da mensagem no PC. Nunca lança. */
export async function lerMidiaDaMensagem(
  admin: Db,
  msg: LinhaDaMensagem,
  o: { pedidoPor: string },
  deps: DepsDaMidia = {},
): Promise<Leitura> {
  const kind = tipoDaMidia(msg);
  const doPayload = midiaDoPayload(msg.raw_payload);
  const nome = doPayload?.nome ?? null;
  const tipo = tipoDeclarado(kind ?? "document", doPayload?.mimetype ?? null);
  const falha = (motivo: MotivoDaFalha, t: TipoDoArquivo = tipo): Leitura => ({ ok: false, tipo: t, motivo, nome });
  if (!kind) return falha("formato");
  try {
    const declarado = tamanhoDeclarado(msg.raw_payload);
    if (declarado !== null && declarado > LIMITE_BYTES) return falha("grande");
    const chave = chaveDaLinha(msg);
    if (!chave) return falha("expirou");
    const baixado = await (deps.baixar ?? baixarMidia)({ data: { key: chave } });
    if (!baixado.ok) {
      if (baixado.erro === "arquivo_grande") return falha("grande");
      if (baixado.erro === "evolution_fora") return falha("evolution_fora");
      return falha("expirou");
    }
    if (baixado.bytes.length > LIMITE_BYTES) return falha("grande");
    const real = tipoReal(baixado.bytes);
    if (!real) return falha("formato", kind === "image" ? "foto" : "arquivo");
    const tipoReal_: TipoDoArquivo = real.ext === "pdf" ? "pdf" : real.ext === "xml" ? "xml" : "foto";
    const quando = new Date(String(msg.occurred_at ?? msg.created_at ?? ""));
    const r = await (deps.lerNoPc ?? lerNoPc)(admin, {
      bytes: baixado.bytes,
      tipo: real,
      recebidoEm: Number.isNaN(quando.getTime()) ? new Date() : quando,
      tipoWhatsapp: kind,
      pedidoPor: o.pedidoPor,
      mensagemId: msg.id,
    }, deps.leitor);
    if (!r.ok) return falha(r.motivo, tipoReal_);
    if (r.fonte === "nenhum" || !temTextoLegivel(r.texto)) return falha("sem_texto", tipoReal_);
    return { ok: true, tipo: tipoReal_, fonte: r.fonte, texto: r.texto, paginas: r.paginas, nome };
  } catch {
    return falha("falha");
  }
}

function ehMarcadorDeAudio(texto: string): boolean {
  const t = String(texto ?? "").trim();
  return !t || /^\[audio\]$/i.test(t);
}

/**
 * O texto do turno do dono, com o conteúdo da foto/PDF (ou o aviso de que não foi lido). Sem mensagem, mensagem que não é
 * mídia, ou qualquer erro de leitura da linha: devolve o texto como veio. Nunca lança.
 *
 * Leitura desligada (app_settings.midia_ao_modelo diferente de 'on'): nada é baixado nem lido, e o turno ganha o aviso
 * de que o arquivo não foi lido.
 */
export async function textoDoTurnoComMidia(
  admin: Db,
  p: { mensagemId: string | null | undefined; texto: string; settings: Record<string, string>; pedidoPor: string },
  deps: DepsDaMidia = {},
): Promise<string> {
  if (!p.mensagemId) return p.texto;
  let msg: LinhaDaMensagem | null = null;
  try {
    const { data, error } = await admin.from("whatsapp_messages").select(COLUNAS_DA_MENSAGEM).eq("id", p.mensagemId).maybeSingle();
    if (error) return p.texto;
    msg = data ?? null;
  } catch {
    return p.texto;
  }
  if (!msg) return p.texto;

  // Áudio cuja transcrição falhou: o texto do turno é o marcador cru. Vira o aviso.
  if (msg.message_type === "audio") {
    const corpo = String(msg.body ?? "").trim();
    const transcrito = corpo.startsWith("🎤");
    return !transcrito && ehMarcadorDeAudio(p.texto) ? blocoDoAudioNaoTranscrito() : p.texto;
  }

  const kind = tipoDaMidia(msg);
  if (!kind) return p.texto;
  const doPayload = midiaDoPayload(msg.raw_payload);
  let leitura: Leitura;
  if (!leituraLigada(p.settings)) {
    leitura = { ok: false, tipo: tipoDeclarado(kind, doPayload?.mimetype ?? null), motivo: "desligada", nome: doPayload?.nome ?? null };
  } else {
    leitura = await lerMidiaDaMensagem(admin, msg, { pedidoPor: p.pedidoPor }, deps);
  }
  // Documento sem legenda: o webhook grava o nome do arquivo como corpo. O nome já vai no bloco; não é pedido.
  const semLegenda = doPayload?.nome && p.texto.trim() === doPayload.nome ? "" : p.texto;
  return textoDoTurnoComBloco(semLegenda, blocoDoArquivoDoDono(leitura));
}

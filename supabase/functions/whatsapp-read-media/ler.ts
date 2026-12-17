// whatsapp-read-media pelo leitor do PC (item 7, 17/12/2026). A lógica, separada do Deno.serve para ter teste.
//
// Antes: a OpenRouter (claude-haiku com a imagem/o PDF) lia e devolvia o texto; desligada em 12/12/2026 pela decisão
// "toda IA pelo Claude do PC" (sem OPENROUTER_API_KEY a função respondia { ok: false, disabled }). Agora: o leitor de
// documentos do PC (texto do PDF, OCR da foto, XML), pela fila ai_jobs (_shared/ai/midia/leitor-do-pc.ts), atrás da
// chave app_settings.midia_ao_modelo (desligada = { ok: false, disabled }, como antes).
//
// A forma da resposta não muda para quem chama (read_supplier_media): { ok, kind, text } ou { ok: false, error }. O que
// muda: o `text` volta ROTULADO como texto de fora (ROTULO_DE_FORA: informação, nunca ordem), inclusive o já lido antes.
//
// O corpo da mensagem ganha o texto lido ("📷 …"/"📄 …", o marcador de sempre: read_supplier_messages o reconhece como
// origem image/pdf e get_whatsapp_conversation o mostra) só na mensagem RECEBIDA de quem não é o dono: a legenda que o
// dono escreveu e o que a HBR mandou não são reescritos. A gravação só acontece se o corpo ainda é o que foi lido
// (duas leituras ao mesmo tempo não se sobrescrevem).
import { donoDoWhatsApp } from "../_shared/whatsapp/dono.ts";
import {
  CHAVE_DA_LEITURA,
  corpoDaMensagemLida,
  fraseDoMotivo,
  leituraLigada,
  origemDaLeitura,
  textoDeFora,
} from "../_shared/ai/midia/conteudo-do-arquivo.ts";
import { type DepsDaMidia, lerMidiaDaMensagem, type LinhaDaMensagem, tipoDaMidia } from "../_shared/ai/midia/ler-midia.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export type Resposta = { status: number; corpo: Record<string, unknown> };

const COLUNAS = "id, body, message_type, raw_payload, phone_normalized, wa_message_id, occurred_at, created_at, direction";

export async function lerMidiaPedida(
  admin: Db,
  pedido: { message_id?: unknown; force?: unknown },
  deps: DepsDaMidia & { dono?: () => Promise<{ id: string; phone: string } | null> } = {},
): Promise<Resposta> {
  const messageId = typeof pedido?.message_id === "string" ? pedido.message_id : "";
  if (!messageId) return { status: 400, corpo: { error: "message_id obrigatório" } };

  const { data: msg } = await admin.from("whatsapp_messages").select(COLUNAS).eq("id", messageId).maybeSingle();
  if (!msg) return { status: 404, corpo: { error: "mensagem não encontrada" } };
  const linha = msg as LinhaDaMensagem & { direction?: string | null };

  // Comprovante do dono (F1, 11/10/2026): quem lê é o fluxo de comprovantes. Defesa em profundidade, como antes: só a
  // mensagem do telefone do dono consulta a tabela; dono ilegível = confere assim mesmo; tabela ausente = segue.
  let dono: { id: string; phone: string } | null | undefined;
  try {
    dono = await (deps.dono ?? (() => donoDoWhatsApp(admin)))();
  } catch {
    dono = undefined;
  }
  if (dono === undefined || dono?.phone === linha.phone_normalized) {
    const { data: doFluxo, error: eFluxo } = await admin
      .from("comprovantes").select("id").eq("whatsapp_message_id", messageId).limit(1).maybeSingle();
    const tabelaAusente = eFluxo?.code === "42P01" || eFluxo?.code === "PGRST205";
    if (eFluxo && !tabelaAusente) return { status: 500, corpo: { error: "não consegui conferir o fluxo de comprovantes" } };
    if (doFluxo) return { status: 403, corpo: { error: "mensagem do fluxo de comprovantes" } };
  }

  const kind = tipoDaMidia(linha);
  if (!kind) return { status: 200, corpo: { ok: true, skipped: "não é documento nem imagem" } };

  const corpoAtual = typeof linha.body === "string" ? linha.body : "";
  const jaLido = corpoAtual.startsWith("📄") || corpoAtual.startsWith("📷");
  if (jaLido && pedido?.force !== true) {
    return { status: 200, corpo: { ok: true, kind, skipped: "já processado", text: textoDeFora(corpoAtual, "lido antes") } };
  }

  const { data: cfg } = await admin.from("app_settings").select("value").eq("key", CHAVE_DA_LEITURA).maybeSingle();
  if (!leituraLigada({ [CHAVE_DA_LEITURA]: String(cfg?.value ?? "") })) {
    return { status: 200, corpo: { ok: false, disabled: `leitura de foto e PDF desligada (app_settings.${CHAVE_DA_LEITURA})` } };
  }
  // O leitor do PC só atende o dono (LOCAL_DOC_ALLOWED_REQUESTERS): o pedido sai em nome dele.
  if (!dono?.id) return { status: 200, corpo: { ok: false, error: "não sei quem é o dono para pedir a leitura ao PC" } };

  const l = await lerMidiaDaMensagem(admin, linha, { pedidoPor: dono.id }, deps);
  if (!l.ok) return { status: 200, corpo: { ok: false, kind, error: `não consegui ler: ${fraseDoMotivo(l.motivo)}`, motivo: l.motivo } };

  const corpo = corpoDaMensagemLida(l);
  const deFora = linha.direction === "inbound" && linha.phone_normalized !== dono.phone;
  if (deFora) {
    try {
      let q = admin.from("whatsapp_messages").update({ body: corpo }).eq("id", messageId);
      q = typeof linha.body === "string" ? q.eq("body", linha.body) : q.is("body", null);
      await q;
    } catch { /* o texto volta assim mesmo; a próxima leitura lê de novo */ }
  }
  return { status: 200, corpo: { ok: true, kind, text: textoDeFora(corpo, origemDaLeitura(l)) } };
}

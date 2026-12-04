// Pedido de ajuda do equipamento (04/12/2026): a parte pura da edge pedido-de-ajuda — token, formulário, limite,
// mensagem ao dono e respostas. O index.ts só lê e grava no banco, no Storage e no WhatsApp.
//
// O CONTRATO É DO PI (já escrito e testado do lado dele; não muda aqui):
//   POST multipart/form-data, Authorization: Bearer <token de 64 hex>. Campos: pedido_id, cliente, equipamento, texto e
//   foto (opcional, image/png).
//   2xx = entregue (o Pi dá o pedido por enviado) · 413 = foto grande demais (o Pi repete UMA vez sem a foto: por isso
//   413 só sai com foto presente) · 429 = limite, com Retry-After · outro 4xx = permanente (o Pi desiste do pedido) ·
//   5xx = temporário (o Pi tenta mais tarde; a idempotência por (equipamento, pedido_id) torna a repetição segura).

import type { AvisoDaFonte } from "../_shared/uma-voz/portao.ts";

/** Tamanho máximo da tela (o bucket recusa acima disso também). */
export const LIMITE_DA_FOTO = 5 * 1024 * 1024;
/**
 * O corpo inteiro: acima disto nem se lê o formulário. O texto é cortado em ~20 KB, então um corpo deste tamanho só
 * pode trazer uma foto grande — e 413 faz o Pi repetir sem ela, como o contrato pede.
 */
export const LIMITE_DO_CORPO = 8 * 1024 * 1024;
/** O relatório guardado e mostrado: cerca de 20 KB. */
export const LIMITE_DO_TEXTO = 20_000;
/** A mensagem de texto no WhatsApp (o relatório inteiro fica no banco). */
export const LIMITE_DA_MENSAGEM = 3500;
/** Um pedido aceito a cada 2 minutos por equipamento. */
export const INTERVALO_MINIMO_S = 120;
/** E no máximo 20 em 24 horas. */
export const MAXIMO_EM_24H = 20;
export const RETRY_AFTER_DO_DIA_S = 3600;
/** Uma repetição do Pi enquanto outra tentativa ainda está em curso espera: a tentativa em curso leva até ~50 s. */
export const TENTATIVA_EM_CURSO_S = 90;

const PEDIDO_ID = /^[0-9A-Za-z_-]{1,64}$/;
const TOKEN = /^[0-9A-Fa-f]{64}$/;
const ASSINATURA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// ─── Token ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** O token do cabeçalho Authorization ("Bearer <64 hex>"), ou null. Nunca vai a log. */
export function tokenDoCabecalho(authorization: string | null | undefined): string | null {
  const m = /^\s*Bearer\s+(\S+)\s*$/i.exec(authorization ?? "");
  return m && TOKEN.test(m[1]) ? m[1] : null;
}

/** sha256 do token (o texto exato, sem quebra de linha), em hex minúsculo — o que o banco guarda. */
export async function hashDoToken(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Formulário ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface FotoRecebida {
  bytes: Uint8Array;
}

export interface PedidoValido {
  pedidoId: string;
  cliente: string;
  equipamento: string;
  texto: string;
  textoCortado: boolean;
  foto: FotoRecebida | null;
  /** A foto veio mas não é um PNG (pela assinatura do arquivo): o pedido segue sem ela. */
  fotoIgnorada: string | null;
}

export type Validacao =
  | { ok: true; pedido: PedidoValido }
  | { ok: false; status: 400 | 413; erro: string };

/** Tira caracteres de controle (menos \n e \t), normaliza quebras e corta. */
export function limpo(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  // deno-lint-ignore no-control-regex
  // eslint-disable-next-line no-control-regex
  return v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);
}

function umaLinha(v: unknown, max: number): string {
  return limpo(v, max * 2).replace(/\s+/g, " ").trim().slice(0, max);
}

function ehPng(bytes: Uint8Array): boolean {
  return bytes.length > ASSINATURA_PNG.length && ASSINATURA_PNG.every((b, i) => bytes[i] === b);
}

/** Parte de arquivo do FormData (File/Blob), sem depender da classe global. */
interface ParteDeArquivo {
  size: number;
  type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function ehArquivo(v: unknown): v is ParteDeArquivo {
  return typeof v === "object" && v !== null && typeof (v as ParteDeArquivo).arrayBuffer === "function" &&
    typeof (v as ParteDeArquivo).size === "number";
}

/** Os campos do formulário → o pedido, 400 (pedido_id inválido) ou 413 (foto acima de 5 MB). */
export async function validarFormulario(form: { get(nome: string): unknown }): Promise<Validacao> {
  const pedidoId = form.get("pedido_id");
  if (typeof pedidoId !== "string" || !PEDIDO_ID.test(pedidoId)) {
    return { ok: false, status: 400, erro: "pedido_id inválido" };
  }
  const textoBruto = limpo(form.get("texto"), LIMITE_DO_TEXTO + 1);
  const textoCortado = textoBruto.length > LIMITE_DO_TEXTO;

  let foto: FotoRecebida | null = null;
  let fotoIgnorada: string | null = null;
  const parte = form.get("foto");
  if (ehArquivo(parte) && parte.size > 0) {
    if (parte.size > LIMITE_DA_FOTO) return { ok: false, status: 413, erro: "foto acima de 5 MB" };
    // Vale a assinatura do arquivo, não o tipo declarado (um cliente HTTP pode mandar application/octet-stream): o que
    // não começa como PNG não é guardado nem mostrado, e o pedido segue sem a tela.
    const bytes = new Uint8Array(await parte.arrayBuffer());
    if (bytes.length > LIMITE_DA_FOTO) return { ok: false, status: 413, erro: "foto acima de 5 MB" };
    if (ehPng(bytes)) foto = { bytes };
    else fotoIgnorada = "não é um PNG";
  } else if (typeof parte === "string" && parte.length > 0) {
    fotoIgnorada = "veio como texto";
  }

  return {
    ok: true,
    pedido: {
      pedidoId,
      cliente: umaLinha(form.get("cliente"), 200),
      equipamento: umaLinha(form.get("equipamento"), 200),
      texto: textoCortado ? textoBruto.slice(0, LIMITE_DO_TEXTO) : textoBruto,
      textoCortado,
      foto,
      fotoIgnorada,
    },
  };
}

/** O caminho da tela no bucket privado. */
export function caminhoDaFoto(equipamentoId: string, pedidoId: string): string {
  return `${equipamentoId}/${pedidoId}.png`;
}

// ─── Limite por equipamento ──────────────────────────────────────────────────────────────────────────────────────────────

export type DecisaoDoLimite = { ok: true } | { ok: false; retryAfter: number; motivo: "intervalo" | "dia" };

/**
 * Só conta pedido ACEITO (as linhas de pedidos_de_ajuda): o recusado e a repetição de um pedido já aceito não entram.
 * `ultimoAceitoEm` = o recebido_em mais recente; `aceitosEm24h` = quantos nas últimas 24 h.
 */
export function decidirLimite(p: { ultimoAceitoEm: Date | null; aceitosEm24h: number; agora: Date }): DecisaoDoLimite {
  if (p.ultimoAceitoEm) {
    const passados = (p.agora.getTime() - p.ultimoAceitoEm.getTime()) / 1000;
    if (passados < INTERVALO_MINIMO_S) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil(INTERVALO_MINIMO_S - Math.max(0, passados))), motivo: "intervalo" };
    }
  }
  if (p.aceitosEm24h >= MAXIMO_EM_24H) return { ok: false, retryAfter: RETRY_AFTER_DO_DIA_S, motivo: "dia" };
  return { ok: true };
}

// ─── Repetição de um pedido já registrado ────────────────────────────────────────────────────────────────────────────────

export type Repeticao = "ja_enviado" | "em_curso" | "tentar_de_novo";

/**
 * O que fazer quando o pedido (equipamento, pedido_id) já existe. 'falhou' = a tentativa terminou: tenta de novo na hora.
 * 'recebido' = uma tentativa começou e não terminou: espera TENTATIVA_EM_CURSO_S (pode estar mandando agora); passado
 * isso, a função que a começou morreu no meio e a repetição tenta de novo.
 */
export function decidirRepeticao(p: { status: string; ultimaTentativaEm: Date | null; agora: Date }): Repeticao {
  if (p.status === "enviado") return "ja_enviado";
  if (p.status === "recebido" && p.ultimaTentativaEm && (p.agora.getTime() - p.ultimaTentativaEm.getTime()) / 1000 < TENTATIVA_EM_CURSO_S) {
    return "em_curso";
  }
  return "tentar_de_novo";
}

// ─── A mensagem ao dono ──────────────────────────────────────────────────────────────────────────────────────────────────

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const LINHA_DE_MOTIVO = /^\s*motivo\s*[:=\-–]/;
const PALAVRAS_CHAVE = /\b(alarme|alerta|erro|falha|aviso|bateria|soc|tensao|corrente|inversor|carregador|shore|gerador|solar|temperatura)\b/;

/** A linha do motivo (a que começa com "Motivo:") e até 4 linhas-chave do relatório. */
export function linhasChave(texto: string): { motivo: string | null; chave: string[] } {
  const linhas = texto.split("\n").map((l) => l.trim()).filter(Boolean);
  const iMotivo = linhas.findIndex((l) => LINHA_DE_MOTIVO.test(semAcento(l)));
  const motivo = iMotivo >= 0 ? linhas[iMotivo].replace(/^\s*\S+\s*[:=\-–]\s*/, "").slice(0, 300) || null : null;
  const chave: string[] = [];
  for (let i = 0; i < linhas.length && chave.length < 4; i++) {
    if (i === iMotivo) continue;
    if (PALAVRAS_CHAVE.test(semAcento(linhas[i]))) chave.push(linhas[i].slice(0, 160));
  }
  return { motivo, chave };
}

/** dd/mm HH:MM em Brasília (UTC−3, sem horário de verão). */
export function horaDeBrasilia(d: Date): string {
  const b = new Date(d.getTime() - 3 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(b.getUTCDate())}/${p(b.getUTCMonth() + 1)} ${p(b.getUTCHours())}:${p(b.getUTCMinutes())}`;
}

export type FotoNaMensagem = "nenhuma" | "segue" | "ignorada";

export interface DadosDaMensagem {
  /** equipamentos_de_ajuda.nome e .cliente: o cabeçalho usa SÓ o que está no banco. */
  nome: string;
  cliente: string | null;
  pedidoId: string;
  recebidoEm: Date;
  /** o que o Pi informou (dado relatado, vai no corpo) */
  clienteInformado: string;
  equipamentoInformado: string;
  texto: string;
  textoCortado: boolean;
  foto: FotoNaMensagem;
  fotoIgnorada?: string | null;
}

/** O cabeçalho: "Pedido de ajuda do equipamento — <cliente> (<nome>)", com o cliente e o nome do banco. */
export function cabecalho(nome: string, cliente: string | null): string {
  const c = umaLinha(cliente ?? "", 120);
  const n = umaLinha(nome, 120) || "equipamento";
  return `🆘 *Pedido de ajuda do equipamento* — ${c ? `${c} (${n})` : n}`;
}

/** O texto do WhatsApp, no máximo LIMITE_DA_MENSAGEM caracteres (o relatório é o que se corta). */
export function montarMensagem(d: DadosDaMensagem): string {
  const { motivo, chave } = linhasChave(d.texto);
  const topo: string[] = [cabecalho(d.nome, d.cliente)];
  topo.push(`Motivo: ${motivo ?? "não informado"}`);
  for (const l of chave) topo.push(`• ${l}`);
  topo.push(`Pedido ${d.pedidoId} · ${horaDeBrasilia(d.recebidoEm)}`);
  const informado = [
    d.clienteInformado ? `cliente "${d.clienteInformado.slice(0, 80)}"` : null,
    d.equipamentoInformado ? `equipamento "${d.equipamentoInformado.slice(0, 80)}"` : null,
  ].filter(Boolean);
  if (informado.length) topo.push(`Informado pelo Pi: ${informado.join(", ")}`);
  if (d.foto === "segue") topo.push("📷 A tela segue logo abaixo.");
  else if (d.foto === "ignorada") topo.push(`📷 A tela não veio (${d.fotoIgnorada ?? "arquivo inválido"}).`);

  const inicio = `${topo.join("\n")}\n\n— Relatório —\n`;
  const corte = "\n[… relatório cortado: o texto inteiro está no sistema]";
  const corpo = d.texto || "(sem texto)";
  if (inicio.length + corpo.length <= LIMITE_DA_MENSAGEM && !d.textoCortado) return inicio + corpo;
  const cabe = Math.max(0, LIMITE_DA_MENSAGEM - inicio.length - corte.length);
  return (inicio + corpo.slice(0, cabe) + corte).slice(0, LIMITE_DA_MENSAGEM);
}

/** A legenda da tela. */
export function legendaDaFoto(nome: string, pedidoId: string): string {
  return `Tela do equipamento ${umaLinha(nome, 120) || ""} — pedido ${pedidoId}`.replace(/\s+/g, " ").trim();
}

// ─── Respostas ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Resposta JSON. Nunca leva token nem hash. */
export function resposta(status: number, corpo: Record<string, unknown>, cabecalhos: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cabecalhos },
  });
}

export function respostaDoLimite(d: Extract<DecisaoDoLimite, { ok: false }>): Response {
  return resposta(429, { ok: false, erro: d.motivo === "dia" ? "limite de 20 pedidos em 24 h" : "um pedido a cada 2 minutos" }, {
    "Retry-After": String(d.retryAfter),
  });
}

/** Texto de erro para gravar: sem token/Bearer/sequências longas, uma linha, até 500 caracteres. */
export function erroParaGravar(e: unknown): string {
  const s = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e ?? "erro desconhecido");
  return String(s ?? "")
    .replace(/Bearer\s+\S+/gi, "Bearer <oculto>")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, (m) => `<${m.length}c>`)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500) || "erro desconhecido";
}

/** Corre a promessa com prazo; estourou = null (quem chama trata como falha incerta). */
export async function comPrazo<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// ─── O portão da voz única ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * O aviso do pedido de ajuda ao portão (aviso_registrar). Destino 'deixar', de propósito: 'acorde' tem teto de 2 por dia,
 * só das 08:00 às 19:59 e um por assunto — fora disso o portão GUARDA para a próxima mensagem fixa, e um pedido de ajuda
 * às 21h ficaria calado até a manhã. 'deixar' é a decisão do portão que sempre manda (falaDoPortao: manda = true) e, na
 * repetição da mesma chave (o Pi repetindo depois de um envio que falhou), 'repetido' com antes = 'deixar' também manda.
 */
export function avisoDoPedidoDeAjuda(p: { equipamentoId: string; pedidoId: string; texto: string }): AvisoDaFonte {
  return {
    fonte: "pedido_de_ajuda",
    chave: `ajuda:${p.equipamentoId}:${p.pedidoId}`,
    assunto: `ajuda:${p.equipamentoId}`,
    destino: "deixar",
    referencia: `pedido_de_ajuda:${p.equipamentoId}:${p.pedidoId}`,
    texto: p.texto.slice(0, 4000),
    dados: { equipamento_id: p.equipamentoId, pedido_id: p.pedidoId },
  };
}

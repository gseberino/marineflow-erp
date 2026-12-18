// Grupo do WhatsApp — FASE 1, só ouvir (18/12/2026). A leitura do evento da Evolution quando a conversa é um GRUPO
// (remoteJid "...@g.us"). Pura, sem banco e sem rede.
//
// O EvolutionProvider.parseIncomingWebhook continua devolvendo null para grupo (o 1:1 não muda nada): esta leitura é um
// caminho à parte, que o webhook só usa ANTES do provider, e só para guardar como dado. Nada daqui vira pedido ao
// assistente.
//
// O autor: em grupo, quem escreveu está em key.participant (às vezes em data.participant). Com o multi-device ele pode vir
// como "<id>@lid", que NÃO é telefone; o telefone real, quando a Evolution manda, está em participantAlt / participantPn /
// senderPn. Sem nenhum deles, o autor fica só com o @lid (autorTelefone null).

import { normalizePhoneNumber } from "../normalize.ts";

export type TipoNoGrupo = "texto" | "foto" | "audio" | "video" | "documento" | "figurinha" | "localizacao" | "contato" | "enquete";

export interface MensagemDeGrupo {
  grupoJid: string;
  messageId: string;
  /** A mensagem saiu do número da HBR (o dono, ou alguém com o celular da HBR). Também é só dado. */
  doNumeroDaHbr: boolean;
  /** O que veio como autor: "...@s.whatsapp.net" ou "...@lid". null na mensagem da própria HBR sem participant. */
  autorJid: string | null;
  /** O telefone do autor (só dígitos, com DDI), quando conhecido. */
  autorTelefone: string | null;
  /** O nome que o autor usa no WhatsApp (pushName). Dado de terceiro. */
  autorNome: string | null;
  tipo: TipoNoGrupo;
  texto: string | null;
  /** Referência da mídia (URL criptografada do WhatsApp). A leitura do conteúdo é do Claude do PC, nunca da OpenRouter. */
  midiaUrl: string | null;
  midiaMimetype: string | null;
  /** Id da mensagem citada (resposta a outra). */
  citadaId: string | null;
  ocorreuEm: string;
}

/** O nome do evento como o webhook o recebe ("MESSAGES_UPSERT", "messages.upsert", "SEND_MESSAGE"…), normalizado. */
function nomeDoEvento(p: Record<string, unknown>): string {
  return String(p["event"] ?? p["type"] ?? "").replace(/_/g, ".").toLowerCase();
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
}

function texto(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  return s || null;
}

/** O JID do grupo, se o evento é uma mensagem (nova ou enviada pela API) de um grupo; senão null. */
export function jidDoGrupo(payload: unknown): string | null {
  const p = obj(payload);
  if (!p) return null;
  const ev = nomeDoEvento(p);
  if (ev !== "messages.upsert" && ev !== "send.message") return null;
  const key = obj(obj(p["data"])?.["key"]);
  const jid = String(key?.["remoteJid"] ?? "").trim().toLowerCase();
  return /^[0-9a-z-]+@g\.us$/.test(jid) ? jid : null;
}

/** O telefone (só dígitos) de um JID de pessoa; null para @lid, grupo ou vazio. */
function telefoneDoJid(jid: unknown): string | null {
  const s = String(jid ?? "").trim().toLowerCase();
  if (!s || s.endsWith("@lid") || s.endsWith("@g.us")) return null;
  if (s.includes("@") && !s.endsWith("@s.whatsapp.net") && !s.endsWith("@c.us")) return null;
  const n = normalizePhoneNumber(s);
  return n && /^\d{10,15}$/.test(n) ? n : null;
}

/** Quem escreveu: o JID que veio e o telefone, resolvendo o @lid por participantAlt / participantPn / senderPn. */
export function autorDaMensagem(
  key: Record<string, unknown>, data: Record<string, unknown>,
): { autorJid: string | null; autorTelefone: string | null } {
  const participant = texto(key["participant"]) ?? texto(data["participant"]);
  const candidatos = [
    participant,
    key["participantAlt"], key["participantPn"], key["senderPn"],
    data["participantAlt"], data["participantPn"], data["senderPn"],
  ];
  let autorTelefone: string | null = null;
  for (const c of candidatos) {
    autorTelefone = telefoneDoJid(c);
    if (autorTelefone) break;
  }
  return { autorJid: participant ? participant.toLowerCase() : null, autorTelefone };
}

/** O conteúdo. null = nada a guardar (reação, apagar/editar, chave de criptografia, evento de sistema). */
function conteudo(msg: Record<string, unknown>): Pick<MensagemDeGrupo, "tipo" | "texto" | "midiaUrl" | "midiaMimetype" | "citadaId"> | null {
  const citada = (m: Record<string, unknown> | undefined) => texto(obj(m?.["contextInfo"])?.["stanzaId"]);
  const midia = (m: Record<string, unknown>) => ({
    midiaUrl: texto(m["url"]) ?? texto(m["mediaUrl"]),
    midiaMimetype: texto(m["mimetype"]),
    citadaId: citada(m),
  });

  if (texto(msg["conversation"])) {
    return { tipo: "texto", texto: texto(msg["conversation"]), midiaUrl: null, midiaMimetype: null, citadaId: null };
  }
  const ext = obj(msg["extendedTextMessage"]);
  if (ext && texto(ext["text"])) {
    return { tipo: "texto", texto: texto(ext["text"]), midiaUrl: null, midiaMimetype: null, citadaId: citada(ext) };
  }
  const img = obj(msg["imageMessage"]);
  if (img) return { tipo: "foto", texto: texto(img["caption"]), ...midia(img) };
  const aud = obj(msg["audioMessage"]);
  if (aud) return { tipo: "audio", texto: null, ...midia(aud) };
  const vid = obj(msg["videoMessage"]);
  if (vid) return { tipo: "video", texto: texto(vid["caption"]), ...midia(vid) };
  const doc = obj(msg["documentMessage"]) ?? obj(obj(obj(msg["documentWithCaptionMessage"])?.["message"])?.["documentMessage"]);
  if (doc) return { tipo: "documento", texto: texto(doc["caption"]) ?? texto(doc["fileName"]), ...midia(doc) };
  const fig = obj(msg["stickerMessage"]);
  if (fig) return { tipo: "figurinha", texto: null, ...midia(fig) };
  const loc = obj(msg["locationMessage"]);
  if (loc) {
    return { tipo: "localizacao", texto: texto(loc["name"]) ?? texto(loc["address"]), midiaUrl: null, midiaMimetype: null, citadaId: citada(loc) };
  }
  const cont = obj(msg["contactMessage"]);
  if (cont) return { tipo: "contato", texto: texto(cont["displayName"]), midiaUrl: null, midiaMimetype: null, citadaId: citada(cont) };
  const enq = obj(msg["pollCreationMessage"]) ?? obj(msg["pollCreationMessageV3"]);
  if (enq) return { tipo: "enquete", texto: texto(enq["name"]), midiaUrl: null, midiaMimetype: null, citadaId: null };
  return null;
}

/**
 * A mensagem de grupo, ou null quando o evento não é mensagem de grupo ou não tem nada a guardar.
 * Nunca lança.
 */
export function lerMensagemDeGrupo(payload: unknown): MensagemDeGrupo | null {
  try {
    const grupoJid = jidDoGrupo(payload);
    if (!grupoJid) return null;
    const p = payload as Record<string, unknown>;
    const data = obj(p["data"])!;
    const key = obj(data["key"])!;
    const messageId = texto(key["id"]);
    if (!messageId) return null;
    const msg = obj(data["message"]);
    if (!msg) return null;
    const c = conteudo(msg);
    if (!c) return null;
    const doNumeroDaHbr = key["fromMe"] === true || nomeDoEvento(p) === "send.message";
    const { autorJid, autorTelefone } = autorDaMensagem(key, data);
    const ts = Number(data["messageTimestamp"]);
    const ocorreuEm = new Date(Number.isFinite(ts) && ts > 0 ? ts * 1000 : Date.now()).toISOString();
    return {
      grupoJid, messageId, doNumeroDaHbr, autorJid, autorTelefone,
      autorNome: texto(data["pushName"]),
      ...c,
      ocorreuEm,
    };
  } catch {
    return null;
  }
}

/**
 * A lista de grupos permitidos (app_settings.whatsapp_grupos_permitidos). Aceita JSON (lista de JIDs) ou texto separado
 * por vírgula, espaço ou linha. Só entra o que tem forma de JID de grupo; o resto é ignorado. Vazio/ausente/ilegível = [].
 */
export function gruposPermitidos(valor: unknown): string[] {
  let itens: unknown[] = [];
  if (Array.isArray(valor)) itens = valor;
  else if (typeof valor === "string") {
    const s = valor.trim();
    if (!s) return [];
    if (s.startsWith("[")) {
      try {
        const j = JSON.parse(s);
        itens = Array.isArray(j) ? j : [];
      } catch {
        itens = [];
      }
    } else itens = s.split(/[\s,;]+/);
  }
  const saida = new Set<string>();
  for (const i of itens) {
    const jid = String(i ?? "").trim().toLowerCase();
    if (/^[0-9a-z-]+@g\.us$/.test(jid)) saida.add(jid);
  }
  return [...saida];
}

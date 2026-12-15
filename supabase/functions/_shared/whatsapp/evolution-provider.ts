// EvolutionProvider — implements WhatsAppProvider against Evolution API v2.
// Activated when WHATSAPP_PROVIDER=evolution (cutover B6).
import type { WhatsAppProvider, SendResult, IncomingMessageEvent, StatusContent } from "./types.ts";
import { normalizePhoneNumber } from "./normalize.ts";

export interface EvolutionConfig {
  apiUrl: string;     // e.g. "https://evo.meu-servidor.com" — no trailing slash
  apiKey: string;     // AUTHENTICATION_API_KEY set on the Evolution instance
  instance: string;   // Instance name configured in Evolution (e.g. "marineflow")
}

// Simula digitação humana antes de entregar: o Evolution mostra "digitando…" (presence
// "composing") por `delay` ms e só então envia. Dois motivos:
//  1) Parece natural (foi o que o usuário notou no OpenClaw — a ferramenta "digitava").
//  2) Espaçar o envio reduz o "Aguardando esta mensagem" do WhatsApp, que é
//     dessincronização de sessão E2E do Baileys quando as mensagens saem rápido demais.
// Proporcional ao tamanho do texto (com piso e teto), como um humano digitando.
function typingDelayMs(message: string): number {
  const BASE = 900;     // ms mínimos de "digitando"
  const PER_CHAR = 16;  // ms por caractere
  const CAP = 3000;     // teto para não travar a fila em textos longos
  return Math.min(BASE + (message?.length ?? 0) * PER_CHAR, CAP);
}

// Falha que NÃO prova que a mensagem ficou sem sair (Retorno F0a-1, 05/11/2026): o pedido chegou
// à Evolution, ou pode ter chegado, e a resposta é que se perdeu. 408/504/524 = tempo esgotado
// (o túnel desistiu de esperar a Evolution, que pode ter mandado). Os erros vistos em 60 dias
// (530 e 502 do túnel, "Media upload failed" da Evolution) são certos: nada saiu.
export function falhaHttpIncerta(status: number): boolean {
  return status === 408 || status === 504 || status === 524;
}

// Exceção do fetch: não conectou (DNS, recusa, sem rota) é certa; o resto (tempo esgotado,
// conexão resetada ou fechada no meio da resposta) é incerto. "connection" sozinho não serve:
// "connection reset by peer" também tem a palavra.
export function excecaoIncerta(mensagem: string): boolean {
  return !/dns error|failed to lookup|name resolution|tcp connect error|connection refused|econnrefused|network is unreachable|no route to host/i
    .test(mensagem);
}

// Evolution API returns numeric delivery statuses on messages.update events.
const EVOLUTION_STATUS_MAP: Record<number, string> = {
  1: "pending",
  2: "sent",
  3: "delivered",
  4: "read",
  5: "played",
};

// ─── Campos de mídia para o fluxo de comprovantes (11/10/2026) ─────────────────────────────
// Calculados À PARTE de text/messageType/mediaUrl, que não mudam em caso nenhum (quotes.ts depende
// de body === "[document]"; um documentWithCaptionMessage continua "text" com body "[conteúdo
// vazio]"). Conferido nos payloads reais (60 dias e o histórico inteiro): a legenda de PDF chega em
// documentMessage.caption e a citação em data.contextInfo.stanzaId; nenhum envelope
// ephemeral/viewOnce/documentWithCaption apareceu — o desembrulho é defesa.
const ENVELOPES = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
];

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === "object" && !Array.isArray(v) ? v as Obj : undefined);
const textoOuNulo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** A mensagem de dentro dos envelopes, até 3 níveis. */
function desembrulhar(msgObj: Obj): Obj {
  let atual = msgObj;
  for (let nivel = 0; nivel < 3; nivel++) {
    const dentro = ENVELOPES.map((k) => obj(obj(atual[k])?.["message"])).find(Boolean);
    if (!dentro) break;
    atual = dentro;
  }
  return atual;
}

type CamposDeMidia = Pick<IncomingMessageEvent, "mediaKind" | "caption" | "mimetype" | "fileName" | "quotedId">;

function camposDeMidia(data: Obj, msgObj: Obj): CamposDeMidia {
  const inner = desembrulhar(msgObj);
  const img = obj(inner["imageMessage"]);
  const doc = obj(inner["documentMessage"]);
  const stanza = (o: Obj | undefined) => textoOuNulo(obj(o?.["contextInfo"])?.["stanzaId"]);
  const quotedId = stanza(data) ?? stanza(img) ?? stanza(doc) ?? stanza(obj(inner["extendedTextMessage"]));
  if (img) {
    return { mediaKind: "image", caption: textoOuNulo(img["caption"]), mimetype: textoOuNulo(img["mimetype"]), fileName: null, quotedId };
  }
  if (doc) {
    return {
      mediaKind: "document",
      caption: textoOuNulo(doc["caption"]), // nunca o fileName (decisão 1)
      mimetype: textoOuNulo(doc["mimetype"]),
      fileName: textoOuNulo(doc["fileName"]),
      quotedId,
    };
  }
  return { mediaKind: null, caption: null, mimetype: null, fileName: null, quotedId };
}

export class EvolutionProvider implements WhatsAppProvider {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;
  private readonly instance: string;

  constructor(config: EvolutionConfig) {
    this.baseUrl = config.apiUrl.replace(/\/$/, "");
    this.headers = {
      "Content-Type": "application/json",
      "apikey": config.apiKey,
    };
    this.instance = config.instance;
  }

  private async post(path: string, payload: unknown): Promise<SendResult> {
    try {
      const res = await fetch(`${this.baseUrl}/${path}`, {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({})) as Record<string, unknown>;
      if (res.ok && !body["error"]) {
        // Evolution wraps the message ID as body.key.id
        const key = body["key"] as Record<string, unknown> | undefined;
        const msgId = String(key?.["id"] ?? body["id"] ?? body["messageId"] ?? "");
        return { ok: true, providerMessageId: msgId };
      }
      // Evolution nests the real detail in body.response.message
      const nested = (body["response"] as Record<string, unknown> | undefined);
      const detail = nested?.["message"] ?? nested?.["error"];
      const errMsg = detail
        ? `${body["error"] ?? `HTTP ${res.status}`}: ${detail}`
        : String(body["error"] ?? body["message"] ?? `HTTP ${res.status}`);
      return {
        ok: false,
        error: errMsg,
        retryable: res.status >= 500,
        incerto: falhaHttpIncerta(res.status),
      };
    } catch (err) {
      const mensagem = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: mensagem,
        retryable: true,
        incerto: excecaoIncerta(mensagem),
      };
    }
  }

  async sendText(to: string, message: string): Promise<SendResult> {
    // Evolution v2: flat payload { number, text, delay, presence } (v1 usava options{}).
    return this.post(`message/sendText/${this.instance}`, {
      number: normalizePhoneNumber(to),
      text: message,
      delay: typingDelayMs(message),
      presence: "composing",
    });
  }

  async sendLink(
    to: string,
    message: string,
    linkUrl: string,
    _title?: string,
    _description?: string,
    _imageUrl?: string,
  ): Promise<SendResult> {
    // Evolution has no /send-link equivalent. The URL is embedded in the message
    // body and linkPreview:true lets WhatsApp fetch OG metadata automatically.
    // title, description, imageUrl are not customisable via the Evolution API.
    const text = message.includes(linkUrl) ? message : `${message}\n${linkUrl}`;
    // Evolution v2: flat payload { number, text, linkPreview, delay, presence }.
    return this.post(`message/sendText/${this.instance}`, {
      number: normalizePhoneNumber(to),
      text,
      linkPreview: true,
      delay: typingDelayMs(text),
      presence: "composing",
    });
  }

  async sendDocument(
    to: string,
    fileUrl: string,
    fileName: string,
    caption?: string,
  ): Promise<SendResult> {
    return this.post(`message/sendMedia/${this.instance}`, {
      number: normalizePhoneNumber(to),
      mediatype: "document",
      mimetype: "application/pdf",
      media: fileUrl,
      fileName,
      caption: caption ?? "",
    });
  }

  async checkNumberExists(to: string): Promise<boolean> {
    try {
      const phone = normalizePhoneNumber(to);
      const res = await fetch(
        `${this.baseUrl}/chat/whatsappNumbers/${this.instance}`,
        {
          method: "POST",
          headers: this.headers,
          body: JSON.stringify({ numbers: [phone] }),
        },
      );
      if (!res.ok) return false;
      const body = await res.json().catch(() => []);
      if (!Array.isArray(body) || body.length === 0) return false;
      return (body[0] as Record<string, unknown>)["exists"] === true;
    } catch {
      return false;
    }
  }

  // JID canônico do WhatsApp (para reação / marcar-lida, que exigem o remoteJid completo).
  private jid(to: string): string {
    return `${normalizePhoneNumber(to)}@s.whatsapp.net`;
  }

  // ─── Capacidades aditivas (não afetam o caminho vivo de mensagens) ──────────

  async sendImage(to: string, imageUrl: string, caption?: string): Promise<SendResult> {
    // Mesmo endpoint do documento, mediatype "image" (vitrine de produto / arte promo).
    return this.post(`message/sendMedia/${this.instance}`, {
      number: normalizePhoneNumber(to),
      mediatype: "image",
      media: imageUrl,
      caption: caption ?? "",
    });
  }

  async sendStatus(content: StatusContent): Promise<SendResult> {
    // Status/Stories: sem "number" (não é DM). type text usa cor/fonte; mídia usa caption.
    const payload: Record<string, unknown> = {
      type: content.type,
      content: content.content,
      allContacts: content.allContacts ?? true,
    };
    if (content.type === "text") {
      payload.backgroundColor = content.backgroundColor ?? "#0f6e78";
      payload.font = content.font ?? 1;
    } else {
      payload.caption = content.caption ?? "";
    }
    // statusJidList segmenta quem vê (e desliga allContacts).
    if (content.statusJidList && content.statusJidList.length > 0) {
      payload.statusJidList = content.statusJidList;
      payload.allContacts = false;
    }
    return this.post(`message/sendStatus/${this.instance}`, payload);
  }

  async sendPoll(to: string, name: string, options: string[], selectableCount = 1): Promise<SendResult> {
    return this.post(`message/sendPoll/${this.instance}`, {
      number: normalizePhoneNumber(to),
      name,
      selectableCount,
      values: options,
    });
  }

  async sendReaction(to: string, messageId: string, fromMe: boolean, emoji: string): Promise<SendResult> {
    return this.post(`message/sendReaction/${this.instance}`, {
      key: { remoteJid: this.jid(to), fromMe, id: messageId },
      reaction: emoji,
    });
  }

  async sendPresence(
    to: string,
    presence: "composing" | "recording" | "paused",
    delayMs = 1200,
  ): Promise<SendResult> {
    return this.post(`chat/sendPresence/${this.instance}`, {
      number: normalizePhoneNumber(to),
      presence,
      delay: delayMs,
    });
  }

  async markRead(to: string, messageId: string, fromMe: boolean): Promise<SendResult> {
    return this.post(`chat/markMessageAsRead/${this.instance}`, {
      readMessages: [{ remoteJid: this.jid(to), fromMe, id: messageId }],
    });
  }

  parseIncomingWebhook(payload: unknown): IncomingMessageEvent | null {
    try {
      const p = payload as Record<string, unknown>;
      const eventRaw = String(p["event"] ?? p["type"] ?? "");
      const event = eventRaw.replace(/_/g, ".").toLowerCase();

      // MESSAGES_UPSERT carries new inbound/outbound content. SEND_MESSAGE (15/12/2026) is what the HBR sent through the
      // Evolution API itself (the PC, the connector, a script): same `data` shape, always fromMe. Before, it was dropped
      // here, so the conversation history missed what the HBR had said.
      const enviadaPelaApi = event === "send.message";
      if (event !== "messages.upsert" && !enviadaPelaApi) return null;

      const data = p["data"] as Record<string, unknown> | undefined;
      if (!data) return null;

      const key = data["key"] as Record<string, unknown> | undefined;
      if (!key) return null;

      const remoteJid = String(key["remoteJid"] ?? "");
      // Groups have @g.us JIDs — not handled here.
      if (remoteJid.endsWith("@g.us")) return null;

      const fromMe = key["fromMe"] === true || enviadaPelaApi;
      const messageId = String(key["id"] ?? "");

      // WhatsApp multi-device: when remoteJid is a LID ("<id>@lid"), it is NOT a
      // phone number. The real phone is delivered separately in key.senderPn
      // (inbound) or key.remoteJidAlt. Fall back to remoteJid only as a last resort.
      const senderPn = String(key["senderPn"] ?? "");
      const remoteJidAlt = String(key["remoteJidAlt"] ?? "");
      const phoneSource = remoteJid.endsWith("@lid")
        ? (senderPn || remoteJidAlt || remoteJid)
        : remoteJid;

      // normalizePhoneNumber strips @s.whatsapp.net and normalises DDI.
      const from = normalizePhoneNumber(phoneSource);
      if (!from) return null;

      const senderName = String(data["pushName"] ?? "") || null;

      const msgObj = data["message"] as Record<string, unknown> | undefined;
      if (!msgObj) return null;

      let text: string | null = null;
      let messageType: IncomingMessageEvent["messageType"] = "text";
      let mediaUrl: string | null = null;

      const imgMsg = msgObj["imageMessage"] as Record<string, unknown> | undefined;
      const audMsg = msgObj["audioMessage"] as Record<string, unknown> | undefined;
      const vidMsg = msgObj["videoMessage"] as Record<string, unknown> | undefined;
      const docMsg = msgObj["documentMessage"] as Record<string, unknown> | undefined;

      if (imgMsg) {
        messageType = "image";
        text = String(imgMsg["caption"] ?? "") || null;
        mediaUrl = String(imgMsg["url"] ?? imgMsg["mediaUrl"] ?? "") || null;
      } else if (audMsg) {
        messageType = "audio";
        mediaUrl = String(audMsg["url"] ?? audMsg["mediaUrl"] ?? "") || null;
      } else if (vidMsg) {
        messageType = "video";
        text = String(vidMsg["caption"] ?? "") || null;
        mediaUrl = String(vidMsg["url"] ?? vidMsg["mediaUrl"] ?? "") || null;
      } else if (docMsg) {
        messageType = "document";
        text = String(docMsg["caption"] ?? docMsg["fileName"] ?? "") || null;
        mediaUrl = String(docMsg["url"] ?? docMsg["mediaUrl"] ?? "") || null;
      } else {
        const raw =
          msgObj["conversation"] ??
          (msgObj["extendedTextMessage"] as Record<string, unknown> | undefined)?.["text"] ??
          "";
        text = String(raw).trim() || null;
      }

      // Evolution timestamps are in seconds; convert to ms.
      const ts = data["messageTimestamp"];
      const timestamp = typeof ts === "number" ? ts * 1000 : Date.now();

      return {
        from, messageId, fromMe, text, messageType, mediaUrl, senderName, timestamp,
        ...camposDeMidia(data, msgObj),
        ...(enviadaPelaApi ? { enviadaPelaApi: true } : {}),
      };
    } catch {
      return null;
    }
  }
}

export { EVOLUTION_STATUS_MAP };

// ─── Status de entrega (15/12/2026) ─────────────────────────────────────────────────────
// A Evolution v2 manda o messages.update com data = UM objeto { keyId, remoteJid, fromMe, status: "DELIVERY_ACK" }
// (status em texto). O webhook só lia o formato antigo (lista com key.id e update.status numérico) e
// nada passava de "sent": 287 saídas em 7 dias sem nenhum "entregue" ou "lido". Lê os dois formatos.
// Só devolve o que cabe na coluna (received|sent|delivered|read|failed); PENDING não muda nada.
const STATUS_EM_TEXTO: Record<string, string> = {
  SERVER_ACK: "sent",
  DELIVERY_ACK: "delivered",
  READ: "read",
  PLAYED: "read",
  ERROR: "failed",
};
const STATUS_EM_NUMERO: Record<number, string> = { 0: "failed", 2: "sent", 3: "delivered", 4: "read", 5: "read" };

export type AtualizacaoDeStatus = { id: string; status: "sent" | "delivered" | "read" | "failed" };

export function lerAtualizacoesDeStatus(payload: unknown): AtualizacaoDeStatus[] {
  const p = (payload ?? {}) as Record<string, unknown>;
  const dados = Array.isArray(p["data"]) ? p["data"] : p["data"] && typeof p["data"] === "object" ? [p["data"]] : [];
  const saida: AtualizacaoDeStatus[] = [];
  for (const bruto of dados as Array<Record<string, unknown>>) {
    if (!bruto || typeof bruto !== "object") continue;
    const key = bruto["key"] as Record<string, unknown> | undefined;
    const id = bruto["keyId"] ?? key?.["id"];
    const cru = bruto["status"] ?? (bruto["update"] as Record<string, unknown> | undefined)?.["status"];
    const status = typeof cru === "number" ? STATUS_EM_NUMERO[cru] : typeof cru === "string" ? STATUS_EM_TEXTO[cru.toUpperCase()] : undefined;
    if (typeof id === "string" && id && status) saida.push({ id, status: status as AtualizacaoDeStatus["status"] });
  }
  return saida;
}

// Ordem da entrega: um aviso atrasado não desfaz o que já se sabe (um "delivered" depois do "read").
// "failed" só vale enquanto a mensagem ainda não foi entregue.
export function statusQuePodemSerTrocados(novo: AtualizacaoDeStatus["status"]): string[] {
  switch (novo) {
    case "sent": return [];
    case "delivered": return ["sent", "failed"];
    case "read": return ["sent", "delivered", "failed"];
    case "failed": return ["sent"];
  }
}

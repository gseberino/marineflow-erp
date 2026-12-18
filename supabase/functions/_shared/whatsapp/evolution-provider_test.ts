// Tests for EvolutionProvider
// Run: deno test supabase/functions/_shared/whatsapp/evolution-provider_test.ts
import {
  assertEquals,
  assertFalse,
  assertStringIncludes,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { EvolutionProvider, excecaoIncerta, falhaHttpIncerta, lerAtualizacoesDeStatus, statusQuePodemSerTrocados } from "./evolution-provider.ts";

// ─── helpers ─────────────────────────────────────────────────────────────────

function mockFetch(
  body: unknown,
  status = 200,
): { fetchStub: typeof globalThis.fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchStub: typeof globalThis.fetch = (input, init) => {
    calls.push({ url: typeof input === "string" ? input : (input as Request).url, init });
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    );
  };
  return { fetchStub, calls };
}

function withFetch<T>(
  stub: typeof globalThis.fetch,
  fn: () => Promise<T>,
): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  return fn().finally(() => { globalThis.fetch = original; });
}

const provider = new EvolutionProvider({
  apiUrl: "https://evo.example.com",
  apiKey: "test-api-key-32chars",
  instance: "marineflow",
});

const BASE = "https://evo.example.com";

// ─── sendText ────────────────────────────────────────────────────────────────

Deno.test("sendText: success — extracts providerMessageId from key.id", async () => {
  const { fetchStub } = mockFetch({ key: { id: "BAE123ABC" } });
  const result = await withFetch(fetchStub, () =>
    provider.sendText("5547999999999", "Olá"),
  );
  assertEquals(result, { ok: true, providerMessageId: "BAE123ABC" });
});

Deno.test("sendText: hits correct endpoint URL", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  await withFetch(fetchStub, () => provider.sendText("5547999999999", "Hi"));
  assertEquals(calls[0].url, `${BASE}/message/sendText/marineflow`);
});

Deno.test("sendText: sends phone and text in correct payload shape", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  await withFetch(fetchStub, () => provider.sendText("5547999999999", "Mensagem"));
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.number, "5547999999999");
  assertEquals(body.text, "Mensagem");
});

Deno.test("sendText: normalizes phone number before sending", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  await withFetch(fetchStub, () => provider.sendText("+55 (47) 9-9999-9999", "Hi"));
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.number, "5547999999999");
});

Deno.test("sendText: sets apikey header", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  await withFetch(fetchStub, () => provider.sendText("5547999999999", "Hi"));
  const headers = calls[0].init?.headers as Record<string, string>;
  assertEquals(headers["apikey"], "test-api-key-32chars");
});

Deno.test("sendText: HTTP 500 → ok:false, retryable:true", async () => {
  const { fetchStub } = mockFetch({}, 500);
  const result = await withFetch(fetchStub, () =>
    provider.sendText("5547999999999", "Hi"),
  );
  assertEquals(result, { ok: false, error: "HTTP 500", retryable: true, incerto: false });
});

Deno.test("sendText: HTTP 401 → ok:false, retryable:false", async () => {
  const { fetchStub } = mockFetch({ message: "Unauthorized" }, 401);
  const result = await withFetch(fetchStub, () =>
    provider.sendText("5547999999999", "Hi"),
  );
  assertEquals(result.ok, false);
  assertEquals((result as { retryable: boolean }).retryable, false);
});

Deno.test("sendText: network error → ok:false, retryable:true", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => Promise.reject(new Error("ECONNREFUSED"));
  try {
    const result = await provider.sendText("5547999999999", "Hi");
    assertFalse(result.ok);
    assertEquals((result as { ok: false; error: string; retryable: boolean }).retryable, true);
  } finally {
    globalThis.fetch = original;
  }
});

// Retorno F0a-1 (05/11/2026): falha que não prova que nada saiu fica marcada como incerta.
Deno.test("sendText: tempo esgotado (504/524/408) é incerto; 500, 502, 530 e 401 não", async () => {
  for (const status of [504, 524, 408]) {
    const { fetchStub } = mockFetch({}, status);
    const r = await withFetch(fetchStub, () => provider.sendText("5547999999999", "Hi"));
    assertEquals((r as { incerto?: boolean }).incerto, true, String(status));
  }
  for (const status of [500, 502, 530, 401]) {
    const { fetchStub } = mockFetch({}, status);
    const r = await withFetch(fetchStub, () => provider.sendText("5547999999999", "Hi"));
    assertEquals((r as { incerto?: boolean }).incerto, false, String(status));
  }
  assertEquals(falhaHttpIncerta(200), false);
});

Deno.test("sendText: exceção sem conexão é certa; conexão perdida no meio é incerta", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = () => Promise.reject(new Error("error sending request: connection reset by peer"));
    assertEquals(((await provider.sendText("5547999999999", "Hi")) as { incerto?: boolean }).incerto, true);
    globalThis.fetch = () => Promise.reject(new Error("ECONNREFUSED"));
    assertEquals(((await provider.sendText("5547999999999", "Hi")) as { incerto?: boolean }).incerto, false);
  } finally {
    globalThis.fetch = original;
  }
  assertEquals(excecaoIncerta("error sending request: tcp connect error: Connection refused (os error 111)"), false);
  assertEquals(excecaoIncerta("dns error: failed to lookup address information"), false);
  assertEquals(excecaoIncerta("error sending request: operation timed out"), true);
  assertEquals(excecaoIncerta("connection closed before message completed"), true);
});

// ─── sendLink ────────────────────────────────────────────────────────────────

Deno.test("sendLink: uses sendText endpoint with linkPreview:true", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  await withFetch(fetchStub, () =>
    provider.sendLink("5547999999999", "Veja", "https://example.com"),
  );
  assertEquals(calls[0].url, `${BASE}/message/sendText/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.linkPreview, true);
});

Deno.test("sendLink: appends URL to message when not already included", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  await withFetch(fetchStub, () =>
    provider.sendLink("5547999999999", "Confira nosso site", "https://example.com"),
  );
  const body = JSON.parse(calls[0].init?.body as string);
  assertStringIncludes(body.text, "https://example.com");
});

Deno.test("sendLink: does not duplicate URL when message already contains it", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  const msg = "Acesse https://example.com agora";
  await withFetch(fetchStub, () =>
    provider.sendLink("5547999999999", msg, "https://example.com"),
  );
  const body = JSON.parse(calls[0].init?.body as string);
  const occurrences = (body.text.match(/https:\/\/example\.com/g) || []).length;
  assertEquals(occurrences, 1);
});

// ─── sendDocument ────────────────────────────────────────────────────────────

Deno.test("sendDocument: hits sendMedia endpoint with document mediatype", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "x" } });
  await withFetch(fetchStub, () =>
    provider.sendDocument("5547999999999", "https://cdn.example.com/doc.pdf", "boleto.pdf", "Seu boleto"),
  );
  assertEquals(calls[0].url, `${BASE}/message/sendMedia/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.mediatype, "document");
  assertEquals(body.mimetype, "application/pdf");
  assertEquals(body.media, "https://cdn.example.com/doc.pdf");
  assertEquals(body.fileName, "boleto.pdf");
  assertEquals(body.caption, "Seu boleto");
});

// ─── checkNumberExists ───────────────────────────────────────────────────────

Deno.test("checkNumberExists: returns true when first element has exists:true", async () => {
  const { fetchStub } = mockFetch([{ exists: true, jid: "5547999999999@s.whatsapp.net" }]);
  const exists = await withFetch(fetchStub, () =>
    provider.checkNumberExists("5547999999999"),
  );
  assertEquals(exists, true);
});

Deno.test("checkNumberExists: returns false when exists:false", async () => {
  const { fetchStub } = mockFetch([{ exists: false }]);
  const exists = await withFetch(fetchStub, () =>
    provider.checkNumberExists("5547999999999"),
  );
  assertFalse(exists);
});

Deno.test("checkNumberExists: returns false on HTTP error", async () => {
  const { fetchStub } = mockFetch({}, 500);
  const exists = await withFetch(fetchStub, () =>
    provider.checkNumberExists("5547999999999"),
  );
  assertFalse(exists);
});

Deno.test("checkNumberExists: returns false on network error", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => Promise.reject(new Error("timeout"));
  try {
    assertFalse(await provider.checkNumberExists("5547999999999"));
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("checkNumberExists: hits correct endpoint with numbers array", async () => {
  const { fetchStub, calls } = mockFetch([{ exists: true }]);
  await withFetch(fetchStub, () => provider.checkNumberExists("5547999999999"));
  assertEquals(calls[0].url, `${BASE}/chat/whatsappNumbers/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.numbers, ["5547999999999"]);
});

// ─── parseIncomingWebhook ────────────────────────────────────────────────────

Deno.test("parseIncomingWebhook: LID remoteJid uses senderPn for the real phone", () => {
  // WhatsApp multi-device: remoteJid is a @lid, real phone comes in key.senderPn.
  // senderPn 554799159654 (12-digit) → 9th digit inserted → 5547999159654.
  const payload = {
    event: "messages.upsert",
    instance: "hbr-local",
    data: {
      key: {
        id: "LID001",
        fromMe: false,
        senderPn: "554799159654@s.whatsapp.net",
        remoteJid: "113408678621372@lid",
      },
      pushName: "Gustavo",
      messageTimestamp: 1781145909,
      message: { conversation: "teste lid" },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.from, "5547999159654");
  assertEquals(event?.text, "teste lid");
  assertEquals(event?.senderName, "Gustavo");
});

Deno.test("parseIncomingWebhook: LID falls back to remoteJidAlt when senderPn absent", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: {
        id: "LID002",
        fromMe: false,
        remoteJidAlt: "5547988887777@s.whatsapp.net",
        remoteJid: "999999999999999@lid",
      },
      message: { conversation: "alt" },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.from, "5547988887777");
});

Deno.test("parseIncomingWebhook: MESSAGES_UPSERT text message returns correct event", () => {
  const payload = {
    event: "messages.upsert",
    instance: "marineflow",
    data: {
      key: { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "BAE001" },
      pushName: "João",
      messageTimestamp: 1700000000,
      message: { conversation: "Olá, quero informações" },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.from, "5547999999999");
  assertEquals(event?.messageId, "BAE001");
  assertEquals(event?.fromMe, false);
  assertEquals(event?.text, "Olá, quero informações");
  assertEquals(event?.messageType, "text");
  assertEquals(event?.senderName, "João");
  assertEquals(event?.timestamp, 1700000000 * 1000);
});

Deno.test("parseIncomingWebhook: non messages.upsert event returns null", () => {
  assertEquals(provider.parseIncomingWebhook({ event: "connection.update" }), null);
  assertEquals(provider.parseIncomingWebhook({ event: "messages.update" }), null);
  assertEquals(provider.parseIncomingWebhook({ event: "qrcode.updated" }), null);
});

Deno.test("parseIncomingWebhook: MESSAGES_UPSERT in type field returns correct event", () => {
  const payload = {
    type: "MESSAGES_UPSERT",
    instance: "marineflow",
    data: {
      key: { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "BAE999" },
      pushName: "Maria",
      messageTimestamp: 1700000000,
      message: { conversation: "Olá, esta é uma mensagem inbound" },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.from, "5547999999999");
  assertEquals(event?.messageId, "BAE999");
  assertEquals(event?.text, "Olá, esta é uma mensagem inbound");
  assertEquals(event?.senderName, "Maria");
});

Deno.test("parseIncomingWebhook: group JID (@g.us) returns null", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: { remoteJid: "120363000000000000@g.us", fromMe: false, id: "GRP001" },
      message: { conversation: "grupo" },
    },
  };
  assertEquals(provider.parseIncomingWebhook(payload), null);
});

Deno.test("parseIncomingWebhook: fromMe:true uses remoteJid as 'from'", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: { remoteJid: "5547888888888@s.whatsapp.net", fromMe: true, id: "OUT001" },
      message: { conversation: "Resposta" },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.fromMe, true);
  assertEquals(event?.from, "5547888888888");
});

Deno.test("parseIncomingWebhook: image message sets correct type and mediaUrl", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "IMG001" },
      message: {
        imageMessage: {
          url: "https://mmg.whatsapp.net/img/test.jpg",
          caption: "Foto do barco",
        },
      },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.messageType, "image");
  assertEquals(event?.mediaUrl, "https://mmg.whatsapp.net/img/test.jpg");
  assertEquals(event?.text, "Foto do barco");
});

Deno.test("parseIncomingWebhook: audio message sets correct type, text null", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "AUD001" },
      message: { audioMessage: { url: "https://mmg.whatsapp.net/audio/test.ogg" } },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.messageType, "audio");
  assertEquals(event?.mediaUrl, "https://mmg.whatsapp.net/audio/test.ogg");
  assertEquals(event?.text, null);
});

Deno.test("parseIncomingWebhook: document message extracts caption as text", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "DOC001" },
      message: {
        documentMessage: {
          url: "https://mmg.whatsapp.net/doc/boleto.pdf",
          fileName: "boleto.pdf",
          caption: "Boleto de cobrança",
        },
      },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.messageType, "document");
  assertEquals(event?.text, "Boleto de cobrança");
  assertEquals(event?.mediaUrl, "https://mmg.whatsapp.net/doc/boleto.pdf");
});

Deno.test("parseIncomingWebhook: extendedTextMessage falls back to text.text", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "EXT001" },
      message: {
        extendedTextMessage: { text: "Link com preview" },
      },
    },
  };
  const event = provider.parseIncomingWebhook(payload);
  assertEquals(event?.text, "Link com preview");
  assertEquals(event?.messageType, "text");
});

Deno.test("parseIncomingWebhook: missing data field returns null", () => {
  assertEquals(provider.parseIncomingWebhook({ event: "messages.upsert" }), null);
});

Deno.test("parseIncomingWebhook: missing message object returns null", () => {
  const payload = {
    event: "messages.upsert",
    data: {
      key: { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "X" },
    },
  };
  assertEquals(provider.parseIncomingWebhook(payload), null);
});

// ─── capacidades aditivas ────────────────────────────────────────────────────

Deno.test("sendImage: hits sendMedia with mediatype image + caption", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "IMG" } });
  const r = await withFetch(fetchStub, () =>
    provider.sendImage("5547999999999", "https://cdn/x.jpg", "MultiPlus 3000W — R$ 6.900"),
  );
  assertEquals(r, { ok: true, providerMessageId: "IMG" });
  assertEquals(calls[0].url, `${BASE}/message/sendMedia/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.mediatype, "image");
  assertEquals(body.media, "https://cdn/x.jpg");
  assertEquals(body.caption, "MultiPlus 3000W — R$ 6.900");
  assertEquals(body.number, "5547999999999");
});

Deno.test("sendStatus: text — no 'number', bg color + font, allContacts default true", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "ST1" } });
  await withFetch(fetchStub, () => provider.sendStatus({ type: "text", content: "Promoção!" }));
  assertEquals(calls[0].url, `${BASE}/message/sendStatus/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.type, "text");
  assertEquals(body.content, "Promoção!");
  assertEquals(body.allContacts, true);
  assertEquals(typeof body.backgroundColor, "string");
  assertEquals(body.number, undefined); // status não é DM
});

Deno.test("sendStatus: image uses caption, not bg/font", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "ST2" } });
  await withFetch(fetchStub, () =>
    provider.sendStatus({ type: "image", content: "https://cdn/promo.jpg", caption: "Oferta" }),
  );
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.type, "image");
  assertEquals(body.content, "https://cdn/promo.jpg");
  assertEquals(body.caption, "Oferta");
  assertEquals(body.backgroundColor, undefined);
});

Deno.test("sendStatus: statusJidList segments and turns off allContacts", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "ST3" } });
  await withFetch(fetchStub, () =>
    provider.sendStatus({ type: "text", content: "VIP", statusJidList: ["5547999999999@s.whatsapp.net"] }),
  );
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.allContacts, false);
  assertEquals(body.statusJidList, ["5547999999999@s.whatsapp.net"]);
});

Deno.test("sendPoll: correct endpoint and payload", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "PL" } });
  await withFetch(fetchStub, () =>
    provider.sendPoll("5547999999999", "Qual horário?", ["Quinta 9h", "Sexta 14h"]),
  );
  assertEquals(calls[0].url, `${BASE}/message/sendPoll/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.name, "Qual horário?");
  assertEquals(body.values, ["Quinta 9h", "Sexta 14h"]);
  assertEquals(body.selectableCount, 1);
  assertEquals(body.number, "5547999999999");
});

Deno.test("sendReaction: builds key with full jid + reaction emoji", async () => {
  const { fetchStub, calls } = mockFetch({ key: { id: "RX" } });
  await withFetch(fetchStub, () => provider.sendReaction("5547999999999", "BAE001", false, "✅"));
  assertEquals(calls[0].url, `${BASE}/message/sendReaction/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.reaction, "✅");
  assertEquals(body.key.id, "BAE001");
  assertEquals(body.key.fromMe, false);
  assertEquals(body.key.remoteJid, "5547999999999@s.whatsapp.net");
});

Deno.test("sendPresence: correct endpoint and payload", async () => {
  const { fetchStub, calls } = mockFetch({});
  await withFetch(fetchStub, () => provider.sendPresence("5547999999999", "composing", 900));
  assertEquals(calls[0].url, `${BASE}/chat/sendPresence/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.presence, "composing");
  assertEquals(body.delay, 900);
  assertEquals(body.number, "5547999999999");
});

Deno.test("markRead: sends readMessages array with full jid", async () => {
  const { fetchStub, calls } = mockFetch({});
  await withFetch(fetchStub, () => provider.markRead("5547999999999", "BAE009", false));
  assertEquals(calls[0].url, `${BASE}/chat/markMessageAsRead/marineflow`);
  const body = JSON.parse(calls[0].init?.body as string);
  assertEquals(body.readMessages[0].id, "BAE009");
  assertEquals(body.readMessages[0].remoteJid, "5547999999999@s.whatsapp.net");
});

// ─── Campos novos para os comprovantes (11/10/2026) ──────────────────────────────────────
// Regra (decisão 15): text, messageType e mediaUrl NÃO mudam em caso nenhum — quotes.ts depende de
// body === "[document]". A paridade é conferida contra uma cópia congelada do parser de antes.

/** O cálculo de text/messageType/mediaUrl do parser ANTES dos campos novos (copiado, não mexer). */
// deno-lint-ignore no-explicit-any
function parserAntigo(payload: any): { text: string | null; messageType: string; mediaUrl: string | null } | null {
  const data = payload?.data;
  const msgObj = data?.message;
  if (!data?.key || !msgObj) return null;
  let text: string | null = null;
  let messageType = "text";
  let mediaUrl: string | null = null;
  const imgMsg = msgObj["imageMessage"];
  const audMsg = msgObj["audioMessage"];
  const vidMsg = msgObj["videoMessage"];
  const docMsg = msgObj["documentMessage"];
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
    const raw = msgObj["conversation"] ?? msgObj["extendedTextMessage"]?.["text"] ?? "";
    text = String(raw).trim() || null;
  }
  return { text, messageType, mediaUrl };
}

const KEY = { remoteJid: "5547999999999@s.whatsapp.net", fromMe: false, id: "PAR001" };
const up = (message: unknown, extra: Record<string, unknown> = {}) => ({ event: "messages.upsert", data: { key: KEY, message, ...extra } });

const CASOS_DE_PARIDADE: Array<[string, unknown]> = [
  ["texto (conversation)", up({ conversation: "Olá, quero informações" })],
  ["texto com espaço", up({ conversation: "  oi  " })],
  ["extendedTextMessage", up({ extendedTextMessage: { text: "Link com preview" } })],
  ["foto com legenda", up({ imageMessage: { url: "https://mmg.whatsapp.net/img/test.jpg", caption: "Foto do barco", mimetype: "image/jpeg" } })],
  ["foto sem legenda", up({ imageMessage: { url: "https://mmg.whatsapp.net/img/a.jpg", mimetype: "image/jpeg", viewOnce: false } })],
  ["foto com mediaUrl", up({ imageMessage: { mediaUrl: "https://x/y.jpg" } })],
  ["áudio", up({ audioMessage: { url: "https://mmg.whatsapp.net/audio/test.ogg" } })],
  ["vídeo com legenda", up({ videoMessage: { url: "https://v/1.mp4", caption: "vídeo" } })],
  ["documento com legenda", up({ documentMessage: { url: "https://mmg.whatsapp.net/doc/boleto.pdf", fileName: "boleto.pdf", caption: "Boleto de cobrança" } })],
  ["documento sem legenda", up({ documentMessage: { url: "https://d/n.pdf", fileName: "NFe 123.pdf", mimetype: "application/pdf" } })],
  ["documento sem nome nem legenda", up({ documentMessage: { url: "https://d/n.pdf" } })],
  ["documentWithCaptionMessage", up({ documentWithCaptionMessage: { message: { documentMessage: { url: "https://d/c.pdf", fileName: "c.pdf", caption: "cupom", mimetype: "application/pdf" } } } })],
  ["foto em ephemeralMessage", up({ ephemeralMessage: { message: { imageMessage: { url: "https://i/e.jpg", caption: "efêmera" } } } })],
  ["foto em viewOnceMessageV2", up({ viewOnceMessageV2: { message: { imageMessage: { url: "https://i/v.jpg" } } } })],
  ["texto citando (data.contextInfo)", up({ conversation: "isso aqui" }, { contextInfo: { stanzaId: "CITADA1", participant: "x" } })],
  ["figurinha", up({ stickerMessage: { url: "https://s/1.webp" } })],
  ["álbum", up({ albumMessage: { expectedImageCount: 3 } })],
  ["reação", up({ reactionMessage: { text: "👍" } })],
  ["mensagem vazia", up({})],
];

Deno.test("paridade: text, messageType e mediaUrl idênticos ao parser de antes em todos os casos", () => {
  for (const [nome, payload] of CASOS_DE_PARIDADE) {
    const novo = provider.parseIncomingWebhook(payload);
    const antigo = parserAntigo(payload);
    assertEquals(
      novo ? { text: novo.text, messageType: novo.messageType, mediaUrl: novo.mediaUrl } : null,
      antigo,
      `caso: ${nome}`,
    );
  }
});

Deno.test("paridade: documento sem legenda continua com text = nome do arquivo ([document] não muda)", () => {
  const e = provider.parseIncomingWebhook(up({ documentMessage: { url: "https://d/n.pdf", fileName: "NFe 123.pdf" } }));
  assertEquals(e?.messageType, "document");
  assertEquals(e?.text, "NFe 123.pdf");
  const semNome = provider.parseIncomingWebhook(up({ documentMessage: { url: "https://d/n.pdf" } }));
  assertEquals(semNome?.text, null); // o webhook grava "[document]", como hoje
});

Deno.test("campos novos: foto com legenda", () => {
  const e = provider.parseIncomingWebhook(up({ imageMessage: { url: "https://i/1.jpg", caption: "cupom", mimetype: "image/jpeg" } }));
  assertEquals(e?.mediaKind, "image");
  assertEquals(e?.caption, "cupom");
  assertEquals(e?.mimetype, "image/jpeg");
  assertEquals(e?.fileName, null);
  assertEquals(e?.quotedId, null);
});

Deno.test("campos novos: foto sem legenda (payload real: viewOnce booleano e contextInfo sem citação)", () => {
  const e = provider.parseIncomingWebhook(up({
    imageMessage: { url: "https://i/2.jpg", mimetype: "image/jpeg", viewOnce: false, contextInfo: { mentionedJid: [], groupMentions: [] } },
    messageContextInfo: {},
  }));
  assertEquals(e?.mediaKind, "image");
  assertEquals(e?.caption, null);
  assertEquals(e?.quotedId, null);
});

Deno.test("campos novos: documento com legenda", () => {
  const e = provider.parseIncomingWebhook(up({ documentMessage: { url: "https://d/b.pdf", fileName: "boleto.pdf", caption: "Boleto de cobrança", mimetype: "application/pdf" } }));
  assertEquals(e?.mediaKind, "document");
  assertEquals(e?.caption, "Boleto de cobrança");
  assertEquals(e?.fileName, "boleto.pdf");
  assertEquals(e?.mimetype, "application/pdf");
});

Deno.test("campos novos: documento sem legenda — caption nulo, nunca o nome do arquivo", () => {
  const e = provider.parseIncomingWebhook(up({ documentMessage: { url: "https://d/n.pdf", fileName: "cupom posto.pdf", mimetype: "application/pdf" } }));
  assertEquals(e?.mediaKind, "document");
  assertEquals(e?.caption, null);
  assertEquals(e?.fileName, "cupom posto.pdf");
  assertEquals(e?.text, "cupom posto.pdf"); // o text de sempre
});

Deno.test("campos novos: documentWithCaptionMessage desembrulha; text/messageType seguem de antes", () => {
  const e = provider.parseIncomingWebhook(up({
    documentWithCaptionMessage: { message: { documentMessage: { url: "https://d/c.pdf", fileName: "c.pdf", caption: "nota OS 12", mimetype: "application/pdf" } } },
  }));
  assertEquals(e?.messageType, "text");
  assertEquals(e?.text, null);
  assertEquals(e?.mediaKind, "document");
  assertEquals(e?.caption, "nota OS 12");
  assertEquals(e?.fileName, "c.pdf");
});

Deno.test("campos novos: imagem dentro de ephemeralMessage e de viewOnceMessageV2", () => {
  const ef = provider.parseIncomingWebhook(up({ ephemeralMessage: { message: { imageMessage: { url: "https://i/e.jpg", caption: "pix", mimetype: "image/jpeg" } } } }));
  assertEquals(ef?.mediaKind, "image");
  assertEquals(ef?.caption, "pix");
  const vo = provider.parseIncomingWebhook(up({ viewOnceMessageV2: { message: { imageMessage: { url: "https://i/v.jpg" } } } }));
  assertEquals(vo?.mediaKind, "image");
  assertEquals(vo?.caption, null);
  const duplo = provider.parseIncomingWebhook(up({ ephemeralMessage: { message: { viewOnceMessage: { message: { documentMessage: { fileName: "x.pdf" } } } } } }));
  assertEquals(duplo?.mediaKind, "document");
});

Deno.test("campos novos: texto com data.contextInfo.stanzaId vira quotedId", () => {
  const e = provider.parseIncomingWebhook(up({ conversation: "esse aqui é da OS 12" }, { contextInfo: { stanzaId: "CITADA1" } }));
  assertEquals(e?.quotedId, "CITADA1");
  assertEquals(e?.mediaKind, null);
  assertEquals(e?.caption, null);
  const dentro = provider.parseIncomingWebhook(up({ extendedTextMessage: { text: "ok", contextInfo: { stanzaId: "CITADA2" } } }));
  assertEquals(dentro?.quotedId, "CITADA2");
});

Deno.test("campos novos: áudio, vídeo e figurinha não são mídia do fluxo", () => {
  for (const m of [{ audioMessage: { url: "u" } }, { videoMessage: { url: "u", caption: "c" } }, { stickerMessage: { url: "u" } }]) {
    const e = provider.parseIncomingWebhook(up(m));
    assertEquals(e?.mediaKind, null);
    assertEquals(e?.caption, null);
  }
});

// (15/12/2026) O que a HBR manda pela própria API da Evolution (o PC, o conector) chega como send.message. Antes era
// descartado, o histórico ficava sem a saída e o retorno respondia ao fornecedor como a cliente novo.
Deno.test("send.message: o texto mandado pela API vira saída (fromMe), marcada enviadaPelaApi", () => {
  const ev = provider.parseIncomingWebhook({
    event: "send.message",
    instance: "hbr-local",
    data: {
      key: { remoteJid: "554797010004@s.whatsapp.net", fromMe: true, id: "3EB056F48B6A3C7C49E469" },
      message: { conversation: "Olá! Aqui é o Gustavo, da HBR Systems." },
      messageType: "conversation",
      messageTimestamp: 1781547117,
      status: "PENDING",
    },
  });
  assertEquals(ev?.fromMe, true);
  assertEquals(ev?.enviadaPelaApi, true);
  assertEquals(ev?.messageId, "3EB056F48B6A3C7C49E469");
  assertEquals(ev?.text, "Olá! Aqui é o Gustavo, da HBR Systems.");
  assertEquals(ev?.timestamp, 1781547117000);
});

Deno.test("send.message: documento sem legenda entra com o nome do arquivo", () => {
  const ev = provider.parseIncomingWebhook({
    event: "SEND_MESSAGE",
    data: {
      key: { remoteJid: "554733497772@s.whatsapp.net", fromMe: true, id: "X1" },
      message: { documentMessage: { fileName: "placa-gerador-v3.dxf", mimetype: "application/dxf" } },
      messageTimestamp: 1781550943,
    },
  });
  assertEquals(ev?.messageType, "document");
  assertEquals(ev?.text, "placa-gerador-v3.dxf");
  assertEquals(ev?.enviadaPelaApi, true);
});

Deno.test("messages.upsert segue sem a marca de envio pela API", () => {
  const ev = provider.parseIncomingWebhook({
    event: "messages.upsert",
    data: { key: { remoteJid: "554797010004@s.whatsapp.net", fromMe: false, id: "Y1" }, message: { conversation: "oi" } },
  });
  assertEquals(ev?.fromMe, false);
  assertEquals(ev?.enviadaPelaApi, undefined);
});

// ─── Status de entrega (15/12/2026) ──────────────────────────────────────────────────────

Deno.test("status: formato da Evolution v2 (objeto, status em texto) é lido", () => {
  const payload = {
    event: "messages.update",
    instance: "hbr-local",
    data: { keyId: "3EB0ABC", remoteJid: "5547999806281@s.whatsapp.net", fromMe: true, status: "DELIVERY_ACK", instanceId: "x" },
  };
  assertEquals(lerAtualizacoesDeStatus(payload), [{ id: "3EB0ABC", status: "delivered" }]);
});

Deno.test("status: READ e PLAYED viram read, ERROR vira failed, SERVER_ACK vira sent", () => {
  const um = (status: string) => lerAtualizacoesDeStatus({ data: { keyId: "A", status } })[0]?.status;
  assertEquals(um("READ"), "read");
  assertEquals(um("PLAYED"), "read");
  assertEquals(um("ERROR"), "failed");
  assertEquals(um("SERVER_ACK"), "sent");
});

Deno.test("status: PENDING e status desconhecido não mudam nada (a coluna não aceita)", () => {
  assertEquals(lerAtualizacoesDeStatus({ data: { keyId: "A", status: "PENDING" } }), []);
  assertEquals(lerAtualizacoesDeStatus({ data: { keyId: "A", status: "QUALQUER" } }), []);
  assertEquals(lerAtualizacoesDeStatus({ data: { status: "READ" } }), []);
  assertEquals(lerAtualizacoesDeStatus({}), []);
});

Deno.test("status: o formato antigo (lista, key.id, update.status numérico) continua lido", () => {
  const payload = { data: [{ key: { id: "B1" }, update: { status: 3 } }, { key: { id: "B2" }, update: { status: 4 } }, { key: { id: "B3" }, update: { status: 1 } }] };
  assertEquals(lerAtualizacoesDeStatus(payload), [{ id: "B1", status: "delivered" }, { id: "B2", status: "read" }]);
});

Deno.test("status: um aviso atrasado não rebaixa (read não volta a delivered; failed só sobre sent)", () => {
  assertEquals(statusQuePodemSerTrocados("delivered").includes("read"), false);
  assertEquals(statusQuePodemSerTrocados("read"), ["sent", "delivered", "failed"]);
  assertEquals(statusQuePodemSerTrocados("failed"), ["sent"]);
  assertEquals(statusQuePodemSerTrocados("sent"), []);
});

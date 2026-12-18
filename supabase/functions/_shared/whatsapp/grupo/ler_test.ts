import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { gruposPermitidos, jidDoGrupo, lerMensagemDeGrupo } from "./ler.ts";
import { EvolutionProvider } from "../evolution-provider.ts";

const GRUPO = "120363041234567890@g.us";

function evento(key: Record<string, unknown>, message: Record<string, unknown>, extra: Record<string, unknown> = {}, ev = "messages.upsert") {
  return {
    event: ev,
    data: { key: { remoteJid: GRUPO, fromMe: false, id: "ABC123", ...key }, pushName: "Zé do Pátio", message, messageTimestamp: 1797609600, ...extra },
  };
}

Deno.test("jidDoGrupo: só mensagem (upsert ou send.message) de @g.us", () => {
  assertEquals(jidDoGrupo(evento({}, { conversation: "oi" })), GRUPO);
  assertEquals(jidDoGrupo(evento({}, { conversation: "oi" }, {}, "SEND_MESSAGE")), GRUPO);
  assertEquals(jidDoGrupo(evento({}, { conversation: "oi" }, {}, "MESSAGES_UPSERT")), GRUPO);
  assertEquals(jidDoGrupo(evento({ remoteJid: "5544999990000@s.whatsapp.net" }, { conversation: "oi" })), null);
  assertEquals(jidDoGrupo(evento({ remoteJid: "123@lid" }, { conversation: "oi" })), null);
  assertEquals(jidDoGrupo(evento({ remoteJid: "status@broadcast" }, { conversation: "oi" })), null);
  assertEquals(jidDoGrupo({ event: "messages.update", data: { key: { remoteJid: GRUPO } } }), null);
  assertEquals(jidDoGrupo(null), null);
  assertEquals(jidDoGrupo("lixo"), null);
});

Deno.test("o provider do 1:1 continua devolvendo null para grupo (o 1:1 não muda)", () => {
  const p = new EvolutionProvider({ apiUrl: "https://evo.exemplo", apiKey: "k", instance: "hbr" });
  assertEquals(p.parseIncomingWebhook(evento({ participant: "5544999991111@s.whatsapp.net" }, { conversation: "oi" })), null);
});

Deno.test("texto com participant de telefone", () => {
  const m = lerMensagemDeGrupo(evento({ participant: "5544999991111@s.whatsapp.net" }, { conversation: "  peguei a furadeira  " }))!;
  assertEquals(m.grupoJid, GRUPO);
  assertEquals(m.messageId, "ABC123");
  assertEquals(m.doNumeroDaHbr, false);
  assertEquals(m.autorJid, "5544999991111@s.whatsapp.net");
  assertEquals(m.autorTelefone, "5544999991111");
  assertEquals(m.autorNome, "Zé do Pátio");
  assertEquals(m.tipo, "texto");
  assertEquals(m.texto, "peguei a furadeira");
  assertEquals(m.ocorreuEm, new Date(1797609600 * 1000).toISOString());
});

Deno.test("@lid resolvido por participantAlt", () => {
  const m = lerMensagemDeGrupo(evento({ participant: "98765432101234@lid", participantAlt: "5544999992222@s.whatsapp.net" }, { conversation: "x" }))!;
  assertEquals(m.autorJid, "98765432101234@lid");
  assertEquals(m.autorTelefone, "5544999992222");
});

Deno.test("@lid resolvido por senderPn (na chave ou em data)", () => {
  const a = lerMensagemDeGrupo(evento({ participant: "111@lid", senderPn: "5544999993333@s.whatsapp.net" }, { conversation: "x" }))!;
  assertEquals(a.autorTelefone, "5544999993333");
  const b = lerMensagemDeGrupo(evento({ participant: "111@lid" }, { conversation: "x" }, { senderPn: "5544999994444@s.whatsapp.net" }))!;
  assertEquals(b.autorTelefone, "5544999994444");
});

Deno.test("@lid sem telefone: guarda o @lid, telefone null (nunca o @lid como telefone)", () => {
  const m = lerMensagemDeGrupo(evento({ participant: "98765432101234@lid" }, { conversation: "x" }))!;
  assertEquals(m.autorJid, "98765432101234@lid");
  assertEquals(m.autorTelefone, null);
});

Deno.test("participant em data (formato antigo)", () => {
  const m = lerMensagemDeGrupo(evento({}, { conversation: "x" }, { participant: "5544999995555@s.whatsapp.net" }))!;
  assertEquals(m.autorTelefone, "5544999995555");
});

Deno.test("mensagem do número da HBR (fromMe e send.message) é só dado", () => {
  const a = lerMensagemDeGrupo(evento({ fromMe: true }, { conversation: "quem pegou o macaco?" }))!;
  assertEquals(a.doNumeroDaHbr, true);
  assertEquals(a.texto, "quem pegou o macaco?");
  const b = lerMensagemDeGrupo(evento({}, { conversation: "x" }, {}, "send.message"))!;
  assertEquals(b.doNumeroDaHbr, true);
});

Deno.test("foto: guarda a referência e a legenda", () => {
  const m = lerMensagemDeGrupo(evento({ participant: "5544999991111@s.whatsapp.net" }, {
    imageMessage: { url: "https://mmg.whatsapp.net/v/t62/abc.enc", mimetype: "image/jpeg", caption: "vazamento aqui" },
  }))!;
  assertEquals(m.tipo, "foto");
  assertEquals(m.texto, "vazamento aqui");
  assertEquals(m.midiaUrl, "https://mmg.whatsapp.net/v/t62/abc.enc");
  assertEquals(m.midiaMimetype, "image/jpeg");
});

Deno.test("resposta citando outra (extendedTextMessage)", () => {
  const m = lerMensagemDeGrupo(evento({}, { extendedTextMessage: { text: "tá comigo", contextInfo: { stanzaId: "Q1" } } }))!;
  assertEquals(m.texto, "tá comigo");
  assertEquals(m.citadaId, "Q1");
});

Deno.test("texto junto com a chave de criptografia do grupo é lido; só a chave, não", () => {
  const m = lerMensagemDeGrupo(evento({}, { senderKeyDistributionMessage: { groupId: GRUPO }, conversation: "bom dia" }))!;
  assertEquals(m.texto, "bom dia");
  assertEquals(lerMensagemDeGrupo(evento({}, { senderKeyDistributionMessage: { groupId: GRUPO } })), null);
});

Deno.test("reação, apagar e sem id não guardam nada", () => {
  assertEquals(lerMensagemDeGrupo(evento({}, { reactionMessage: { text: "👍" } })), null);
  assertEquals(lerMensagemDeGrupo(evento({}, { protocolMessage: { type: 0 } })), null);
  assertEquals(lerMensagemDeGrupo(evento({ id: "" }, { conversation: "x" })), null);
});

Deno.test("gruposPermitidos: JSON, texto, lixo e vazio", () => {
  assertEquals(gruposPermitidos("[]"), []);
  assertEquals(gruposPermitidos(""), []);
  assertEquals(gruposPermitidos(undefined), []);
  assertEquals(gruposPermitidos("{nao é lista"), []);
  assertEquals(gruposPermitidos(`["${GRUPO}", "5544999990000@s.whatsapp.net", "x"]`), [GRUPO]);
  assertEquals(gruposPermitidos(` ${GRUPO.toUpperCase()} , 120363000000000001@g.us`), [GRUPO, "120363000000000001@g.us"]);
  assertEquals(gruposPermitidos([GRUPO, GRUPO]), [GRUPO]);
});

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bancoFalso, mensagemFalsa } from "../_shared/ai/midia/midia-fakes_test.ts";
import { marcaDoPayload, TETO_DE_CHAMADAS } from "../_shared/whatsapp/marca-da-transcricao.ts";
import { aindaNaFila } from "../whatsapp-repescar-audios/logica.ts";
import { buscaSemVolta, type DepsDaTranscricao, transcreverMensagem } from "./processar.ts";

const AGORA = Date.parse("2026-12-17T13:00:30.000Z");

function cenario(groq: Array<number | string>, o: { evolution?: "ok" | "404" } = {}) {
  const b = bancoFalso({ whatsapp_messages: [mensagemFalsa({ id: "a1", tipo: "audio", body: "[audio]" })] });
  let t = AGORA;
  let pedidosGroq = 0;
  let buscas = 0;
  const deps: DepsDaTranscricao = {
    agora: () => t,
    dormir: (ms) => { t += ms; return Promise.resolve(); },
    buscar: () => {
      buscas++;
      return Promise.resolve(o.evolution === "404"
        ? { ok: false as const, tentativas: 3, motivos: ["http_404", "http_404", "http_404"] }
        : { ok: true as const, base64: "AAAA", mimetype: "audio/ogg", tentativas: 1 });
    },
    pedirGroq: () => () => {
      const r = groq[Math.min(pedidosGroq++, groq.length - 1)];
      return Promise.resolve(typeof r === "string" ? { status: 200, corpo: { text: r } } : { status: r, corpo: {} });
    },
  };
  return {
    b, deps,
    linha: () => b.tabelas.whatsapp_messages[0],
    pedidosGroq: () => pedidosGroq,
    buscas: () => buscas,
    passar: (ms: number) => { t += ms; },
    agora: () => t,
  };
}

Deno.test("Groq falha 1x e acerta na 2ª: grava a transcrição uma vez e apaga a marca", async () => {
  const c = cenario([500, "o motor do Marlin voltou a esquentar"]);
  const r = await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps);
  assertEquals(r.ok, true);
  assertEquals(r.text, "o motor do Marlin voltou a esquentar");
  assertEquals(c.linha().body, "🎤 o motor do Marlin voltou a esquentar");
  assertEquals(c.linha().raw_payload.mf_transcricao, undefined);
  assertEquals(c.linha().raw_payload.data.key.id, "WAa1"); // o payload da Evolution fica intacto
  assertEquals(c.pedidosGroq(), 2);
});

Deno.test("Groq falha sempre: fica marcado para a repescagem, e para no teto sem repetir mais", async () => {
  const c = cenario([503]);
  for (let i = 1; i <= TETO_DE_CHAMADAS; i++) {
    const r = await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps);
    assertEquals(r.ok, false);
    assertEquals(r.tentativas_do_audio, i);
    assertEquals(c.linha().body, "[audio]");
    const marca = marcaDoPayload(c.linha().raw_payload);
    assertEquals(marca.tentativas, i);
    assertEquals(marca.ocupado_ate, null); // a chamada que acabou solta o áudio
    assertEquals(marca.desistiu, i === TETO_DE_CHAMADAS);
    // a repescagem pega enquanto não desistiu
    assertEquals(aindaNaFila(c.linha(), c.agora()), i < TETO_DE_CHAMADAS);
    c.passar(86_400_000); // a noite seguinte
  }
  const gastos = c.pedidosGroq();
  assertEquals(gastos, 3 * TETO_DE_CHAMADAS);
  // depois do teto: nem Evolution nem Groq
  const r = await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps);
  assertEquals(r.skipped, "desistiu");
  assertEquals(c.pedidosGroq(), gastos);
  assertEquals(c.buscas(), TETO_DE_CHAMADAS);
  // force: o dono pediu de novo — tenta
  c.deps.pedirGroq = () => () => Promise.resolve({ status: 200, corpo: { text: "agora foi" } });
  const forcado = await transcreverMensagem(c.b.admin, { message_id: "a1", force: true }, c.deps);
  assertEquals(forcado.ok, true);
  assertEquals(c.linha().body, "🎤 agora foi");
});

Deno.test("Groq recusa o áudio (400): desiste já na primeira chamada", async () => {
  const c = cenario([400]);
  const r = await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps);
  assertEquals(r.desistiu, true);
  assertEquals(c.pedidosGroq(), 1);
  assertEquals(aindaNaFila(c.linha(), c.agora()), false);
});

Deno.test("mídia que expirou na Evolution (só 404): desiste, sem ir à Groq", async () => {
  const c = cenario(["nunca"], { evolution: "404" });
  const r = await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps);
  assertEquals(r.ok, false);
  assertEquals(r.desistiu, true);
  assertEquals(c.pedidosGroq(), 0);
  assertEquals(buscaSemVolta(["http_502", "http_404"]), false);
  assertEquals(buscaSemVolta(["http_429"]), false);
  assertEquals(buscaSemVolta(["TimeoutError"]), false);
});

Deno.test("não transcreve duas vezes: já transcrito pula; outra chamada em curso pula", async () => {
  const c = cenario(["x"]);
  c.linha().body = "🎤 já tinha";
  assertEquals((await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps)).skipped, "já processado");
  assertEquals(c.pedidosGroq(), 0);

  const d = cenario(["x"]);
  d.linha().raw_payload.mf_transcricao = { tentativas: 1, ocupado_ate: new Date(AGORA + 60_000).toISOString() };
  const r = await transcreverMensagem(d.b.admin, { message_id: "a1" }, d.deps);
  assertEquals(r.skipped, "em_andamento");
  assertEquals(d.pedidosGroq(), 0);
  assertEquals(aindaNaFila(d.linha(), AGORA), false);
  assertEquals(aindaNaFila(d.linha(), AGORA + 120_000), true); // a trava vence sozinha
});

Deno.test("duas chamadas ao mesmo tempo: a segunda a terminar não sobrescreve a primeira", async () => {
  const c = cenario(["segunda versão"]);
  // a primeira chamada gravou no meio do caminho desta
  c.deps.pedirGroq = () => () => {
    c.linha().body = "🎤 primeira versão";
    return Promise.resolve({ status: 200, corpo: { text: "segunda versão" } });
  };
  const r = await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps);
  assertEquals(r.skipped, "já processado");
  assertEquals(c.linha().body, "🎤 primeira versão");
});

Deno.test("não é áudio, sem id, sem key", async () => {
  const c = cenario(["x"]);
  assertEquals((await transcreverMensagem(c.b.admin, {}, c.deps)).status, 400);
  assertEquals((await transcreverMensagem(c.b.admin, { message_id: "zz" }, c.deps)).status, 404);
  c.linha().raw_payload = {};
  assert(String((await transcreverMensagem(c.b.admin, { message_id: "a1" }, c.deps)).error).includes("sem key"));
});

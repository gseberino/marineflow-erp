import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { ESPERAS_GROQ_MS, textoDaGroq, transcreverComRetentativa } from "./transcrever.ts";

function relogio() {
  let t = 0;
  const esperas: number[] = [];
  return { agora: () => t, dormir: (ms: number) => { esperas.push(ms); t += ms; return Promise.resolve(); }, esperas };
}
const sinal = () => new AbortController().signal;

/** Pedidos à Groq fictícios, na ordem: número = status (corpo vazio, ou texto se 200 e houver), "rede" = lança. */
function groq(respostas: Array<number | string | "rede">) {
  let i = 0;
  return {
    pedir: () => {
      const r = respostas[Math.min(i++, respostas.length - 1)];
      if (r === "rede") return Promise.reject(new TypeError("conexão caiu"));
      if (typeof r === "string") return Promise.resolve({ status: 200, corpo: { text: r } });
      return Promise.resolve({ status: r, corpo: { error: { message: "fictício" } } });
    },
    chamadas: () => i,
  };
}

Deno.test("Groq falha 1x (429) e acerta na 2ª, depois de esperar 1,5 s", async () => {
  const g = groq([429, "manda o orçamento do Marlin"]);
  const r = relogio();
  const res = await transcreverComRetentativa(g.pedir, { dormir: r.dormir, agora: r.agora, criarSinal: sinal });
  assertEquals(res, { ok: true, texto: "manda o orçamento do Marlin", tentativas: 2 });
  assertEquals(r.esperas, [ESPERAS_GROQ_MS[0]]);
});

Deno.test("Groq: tempo esgotado e texto vazio também ganham nova tentativa", async () => {
  const g = groq(["rede", 200, "ok, pode fechar"]);
  const r = relogio();
  const res = await transcreverComRetentativa(g.pedir, { dormir: r.dormir, agora: r.agora, criarSinal: sinal });
  assertEquals(res.ok, true);
  assertEquals(g.chamadas(), 3);
});

Deno.test("Groq falha sempre: para em 3 tentativas, com os motivos, sem permanente", async () => {
  const g = groq([503]);
  const r = relogio();
  const res = await transcreverComRetentativa(g.pedir, { dormir: r.dormir, agora: r.agora, criarSinal: sinal });
  assertEquals(res, { ok: false, tentativas: 3, motivos: ["groq_503", "groq_503", "groq_503"], permanente: false });
  assertEquals(g.chamadas(), 3);
});

Deno.test("Groq recusa o áudio (400): não repete e marca permanente", async () => {
  const g = groq([400, "nunca chega"]);
  const r = relogio();
  const res = await transcreverComRetentativa(g.pedir, { dormir: r.dormir, agora: r.agora, criarSinal: sinal });
  assertEquals(res, { ok: false, tentativas: 1, motivos: ["groq_400"], permanente: true });
  assertEquals(r.esperas, []);
});

Deno.test("Groq: sem prazo para mais uma tentativa inteira, para antes (a função não estoura os 150 s)", async () => {
  const g = groq([500]);
  const r = relogio();
  const res = await transcreverComRetentativa(g.pedir, { dormir: r.dormir, agora: r.agora, criarSinal: sinal, prazoMs: 15_000 });
  assertEquals(res.ok, false);
  assertEquals(g.chamadas(), 1);
});

Deno.test("textoDaGroq: só 2xx com texto", () => {
  assertEquals(textoDaGroq(200, { text: "  oi  " }), "oi");
  assertEquals(textoDaGroq(200, { text: "" }), null);
  assertEquals(textoDaGroq(500, { text: "oi" }), null);
  assertEquals(textoDaGroq(200, null), null);
});

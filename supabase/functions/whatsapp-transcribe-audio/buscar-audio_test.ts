// Busca do áudio com novas tentativas (01/12/2026). O que se protege: o 502 passageiro do túnel não vira mais áudio mudo;
// para no primeiro sucesso; respeita 3 tentativas com esperas de 2 s e 5 s; cada tentativa tem sinal de tempo próprio;
// resposta 2xx sem base64 conta como falha; o console nunca leva o corpo (que pode trazer o áudio).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  audioDaResposta,
  buscarAudioComRetentativa,
  ESPERAS_MS,
  motivoDaFalha,
  type PedirMidia,
  TEMPO_POR_TENTATIVA_MS,
  TENTATIVAS,
} from "./buscar-audio.ts";

const AUDIO = "T2dnUwACAAAAAAAAAAB"; // começo de um ogg em base64
type Resp = { status: number; corpo: unknown } | Error;

function roteiro(respostas: Resp[]) {
  const esperas: number[] = [];
  let chamadas = 0;
  const sinais: AbortSignal[] = [];
  const pedir: PedirMidia = (sinal) => {
    sinais.push(sinal);
    const r = respostas[Math.min(chamadas, respostas.length - 1)];
    chamadas++;
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  };
  const op = { dormir: (ms: number) => (esperas.push(ms), Promise.resolve()), criarSinal: () => new AbortController().signal };
  return { pedir, op, esperas, chamadas: () => chamadas, sinais };
}

const ok = { status: 201, corpo: { base64: AUDIO, mimetype: "audio/ogg; codecs=opus" } };

Deno.test("caso de 01/12: 502 do túnel na primeira e áudio na segunda", async () => {
  const r = roteiro([{ status: 502, corpo: {} }, ok]);
  const res = await buscarAudioComRetentativa(r.pedir, r.op);
  assertEquals(res, { ok: true, base64: AUDIO, mimetype: "audio/ogg", tentativas: 2 });
  assertEquals(r.esperas, [ESPERAS_MS[0]]);
});

Deno.test("primeira tentativa boa: uma chamada, nenhuma espera", async () => {
  const r = roteiro([ok]);
  const res = await buscarAudioComRetentativa(r.pedir, r.op);
  assert(res.ok);
  assertEquals(r.chamadas(), 1);
  assertEquals(r.esperas, []);
});

Deno.test("tudo falha: 3 tentativas, esperas de 2 s e 5 s, motivos em rótulo", async () => {
  const tempo = new DOMException("tempo", "TimeoutError");
  const r = roteiro([{ status: 502, corpo: {} }, tempo as unknown as Error, { status: 201, corpo: { base64: "" } }]);
  const res = await buscarAudioComRetentativa(r.pedir, r.op);
  assertEquals(res, { ok: false, tentativas: TENTATIVAS, motivos: ["http_502", "TimeoutError", "sem_base64"] });
  assertEquals(r.esperas, [2_000, 5_000]);
  assertEquals(r.chamadas(), 3);
});

Deno.test("rede caída (exceção) também tenta de novo", async () => {
  const r = roteiro([new TypeError("fetch failed"), ok]);
  const res = await buscarAudioComRetentativa(r.pedir, r.op);
  assertEquals(res.ok && res.tentativas, 2);
});

Deno.test("cada tentativa ganha o seu próprio sinal de tempo; o padrão é 20 s", async () => {
  const r = roteiro([{ status: 502, corpo: {} }, { status: 530, corpo: {} }, ok]);
  await buscarAudioComRetentativa(r.pedir, r.op);
  assertEquals(r.sinais.length, 3);
  assertEquals(new Set(r.sinais).size, 3);
  assertEquals(TEMPO_POR_TENTATIVA_MS, 20_000);
  // pior caso dentro dos 150 s da função, com folga para o Groq
  assert(TENTATIVAS * TEMPO_POR_TENTATIVA_MS + ESPERAS_MS.reduce((a, b) => a + b, 0) <= 70_000);
});

Deno.test("audioDaResposta: base64 no objeto ou como texto; tipo sem os parâmetros; não-2xx é nada", () => {
  assertEquals(audioDaResposta(201, { base64: AUDIO, mimetype: "audio/ogg; codecs=opus" }), { base64: AUDIO, mimetype: "audio/ogg" });
  assertEquals(audioDaResposta(200, AUDIO), { base64: AUDIO, mimetype: "audio/ogg" });
  assertEquals(audioDaResposta(200, { base64: AUDIO }), { base64: AUDIO, mimetype: "audio/ogg" });
  assertEquals(audioDaResposta(502, { base64: AUDIO }), null);
  assertEquals(audioDaResposta(200, {}), null);
  assertEquals(audioDaResposta(200, null), null);
});

Deno.test("motivoDaFalha: só status ou nome do erro", () => {
  assertEquals(motivoDaFalha(502), "http_502");
  assertEquals(motivoDaFalha(null, new TypeError("fetch failed 5547999990000")), "TypeError");
  assertEquals(motivoDaFalha(null, "texto solto"), "erro");
});

Deno.test("o console nunca leva o corpo da resposta", async () => {
  const avisos: string[] = [];
  const original = console.warn;
  console.warn = (...a: unknown[]) => void avisos.push(a.map(String).join(" "));
  try {
    const r = roteiro([{ status: 502, corpo: { erro: "segredo 5547999990000" } }, ok]);
    await buscarAudioComRetentativa(r.pedir, r.op);
    const r2 = roteiro([{ status: 400, corpo: { base64: "", detalhe: "segredo" } }]);
    await buscarAudioComRetentativa(r2.pedir, r2.op);
  } finally {
    console.warn = original;
  }
  assertEquals(avisos.length, 2);
  for (const a of avisos) for (const proibido of ["segredo", AUDIO, "5547"]) assert(!a.includes(proibido), a);
});

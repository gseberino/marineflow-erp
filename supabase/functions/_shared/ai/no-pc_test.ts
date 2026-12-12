// Pedir ao Claude do PC no lugar da OpenRouter (12/12/2026). O que se protege: a ferramenta de saída vira json_schema e a
// resposta volta como o tool_use de sempre; sem reserva; o pedido de outra pessoa que não o assinante não sai; o PC fora
// do ar falha na hora; a espera vencida cancela o job; nada do erro do job vaza (frase fixa).
import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  assinanteParaPedir, chamadorPeloPc, chamarPeloPc, ErroDoPc, frasePraTela, linhaDoPedidoAoPc, nivelDoModelo, resultadoDoJob,
} from "./no-pc.ts";
import { classeDoErro, ehClasseDeErro } from "./classe-do-erro.ts";
import type { CallClaudeParams, ClaudeToolSchema } from "./anthropic.ts";

const ASSINANTE = "ece63ee6-4036-4167-91ba-80226388b534";
const FERRAMENTA: ClaudeToolSchema = {
  name: "escolher", description: "Escolhe uma opção.",
  input_schema: { type: "object", properties: { opcao: { type: "number" } }, required: ["opcao"] },
};
const PEDIDO: CallClaudeParams = {
  model: "anthropic/claude-haiku-4.5",
  system: [{ type: "text", text: "Você escolhe." }],
  messages: [{ role: "user", content: [{ type: "text", text: "Qual?" }] }],
  tools: [FERRAMENTA],
  maxTokens: 200,
};

Deno.test("nivelDoModelo: o nome da OpenRouter vira o nível do gateway", () => {
  assertEquals(nivelDoModelo("anthropic/claude-haiku-4.5"), "haiku");
  assertEquals(nivelDoModelo("anthropic/claude-opus-4"), "opus");
  assertEquals(nivelDoModelo("anthropic/claude-sonnet-4.5"), "sonnet");
  assertEquals(nivelDoModelo(""), "sonnet");
});

Deno.test("linhaDoPedidoAoPc: ferramenta vira json_schema; sem ferramenta, texto; sem reserva; perfil sem ferramenta", () => {
  const l = linhaDoPedidoAoPc(PEDIDO, { assinante: ASSINANTE, tipo: "teste", esperaMs: 30_000, agora: 0 });
  assertEquals([l.provider, l.model, l.task_profile, l.response_format], ["claude-local", "haiku", "text", "json_schema"]);
  assertEquals(l.json_schema, FERRAMENTA.input_schema);
  assertEquals(l.requested_by, ASSINANTE);
  assertEquals(l.prompt, "Qual?");
  assert(String(l.system_prompt).startsWith("Você escolhe."));
  assert(String(l.system_prompt).includes('"escolher": Escolhe uma opção.'));
  assertEquals([l.allow_fallback, l.max_attempts, l.timeout_seconds, l.deadline_at], [false, 1, 30, new Date(30_000).toISOString()]);
  assertEquals(l.metadata, { tipo: "teste", versao: 1, effort: "low" });
  const texto = linhaDoPedidoAoPc({ ...PEDIDO, tools: undefined }, { assinante: ASSINANTE, tipo: "t" });
  assertEquals([texto.response_format, texto.json_schema, texto.system_prompt], ["text", null, "Você escolhe."]);
  // o que não cabe numa volta só é recusado antes de ir à fila
  for (const torto of [
    { ...PEDIDO, tools: [FERRAMENTA, FERRAMENTA] },
    { ...PEDIDO, messages: [{ role: "assistant" as const, content: [{ type: "text" as const, text: "x" }] }] },
    { ...PEDIDO, messages: [{ role: "user" as const, content: [{ type: "tool_result" as const, tool_use_id: "a", content: "x" }] }] },
    { ...PEDIDO, messages: [] },
  ]) {
    try {
      linhaDoPedidoAoPc(torto, { assinante: ASSINANTE, tipo: "t" });
      assert(false, "devia recusar");
    } catch (e) {
      assertEquals((e as ErroDoPc).classe, "o PC recusou o pedido");
    }
  }
});

Deno.test("resultadoDoJob: o tool_use de sempre; texto; falha com frase fixa; resposta torta = resposta inválida", () => {
  assertEquals(resultadoDoJob({ status: "pending" }, FERRAMENTA), null);
  assertEquals(resultadoDoJob({ status: "processing" }), null);
  const r = resultadoDoJob({ status: "completed", response: { data: { opcao: 2 } } }, FERRAMENTA)!;
  assertEquals(r.content, [{ type: "tool_use", id: "pc", name: "escolher", input: { opcao: 2 } }]);
  assertEquals(resultadoDoJob({ status: "completed", response: { text: "oi" } })!.content, [{ type: "text", text: "oi" }]);
  for (const [job, classe] of [
    [{ status: "completed", response: { data: "x" } }, "resposta inválida"],
    [{ status: "completed", response: null }, "resposta inválida"],
    [{ status: "failed", error_code: "deadline_exceeded" }, "o PC não pegou o pedido a tempo (desligado ou fora do ar)"],
    [{ status: "failed", error_code: "Prezado, senha 4471" }, "falha no PC"],
    [{ status: "cancelled" }, "pedido cancelado no PC"],
  ] as const) {
    try {
      resultadoDoJob(job, job.status === "completed" && "response" in job && job.response && "data" in job.response ? FERRAMENTA : FERRAMENTA);
      assert(false);
    } catch (e) {
      assertEquals((e as ErroDoPc).classe, classe);
      // classeDoErro devolve a mesma frase (é o que as rotinas registram)
      assertEquals(classeDoErro(e), classe);
      assert(ehClasseDeErro(classeDoErro(e)));
    }
  }
  // ErroDoPc com classe fora da lista não passa adiante
  assertEquals(classeDoErro(new ErroDoPc("texto do e-mail")), "falha no PC");
});

/** Banco de mentira: grava o insert, devolve os estados em sequência na leitura e registra o cancelamento. */
function banco(estados: Array<Record<string, unknown> | null>, insertErro = false) {
  const inseridos: unknown[] = [];
  const atualizados: unknown[] = [];
  let leitura = 0;
  const admin = {
    from(_t: string) {
      return {
        insert(l: unknown) {
          inseridos.push(l);
          return { select: () => ({ single: () => Promise.resolve(insertErro ? { data: null, error: { message: "x" } } : { data: { id: "j1" }, error: null }) }) };
        },
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: estados[Math.min(leitura++, estados.length - 1)], error: null }) }) }),
        update(v: unknown) {
          atualizados.push(v);
          return { eq: () => ({ in: () => Promise.resolve({ error: null }) }) };
        },
      };
    },
  };
  return { admin, inseridos, atualizados };
}

function relogio() {
  let t = 1_000_000;
  return { agora: () => t, dormir: (ms: number) => { t += ms; return Promise.resolve(); } };
}

Deno.test("chamarPeloPc: espera a resposta e devolve o tool_use", async () => {
  const b = banco([{ status: "pending" }, { status: "processing" }, { status: "completed", response: { data: { opcao: 1 } } }]);
  const r = await chamarPeloPc(b.admin, PEDIDO, { assinante: ASSINANTE, tipo: "t", esperaMs: 30_000 }, { ...relogio(), disponivel: () => Promise.resolve(true) });
  assertEquals(r.content[0], { type: "tool_use", id: "pc", name: "escolher", input: { opcao: 1 } });
  assertEquals(b.inseridos.length, 1);
  assertEquals(b.atualizados.length, 0);
});

Deno.test("chamarPeloPc: sem assinante ou com o PC sem sinal, falha na hora e não põe nada na fila", async () => {
  const b = banco([{ status: "completed" }]);
  const sem = await assertRejects(() => chamarPeloPc(b.admin, PEDIDO, { assinante: null, tipo: "t" }, { disponivel: () => Promise.resolve(true) }));
  assertEquals((sem as ErroDoPc).classe, "sem assinante para pedir ao PC");
  const fora = await assertRejects(() => chamarPeloPc(b.admin, PEDIDO, { assinante: ASSINANTE, tipo: "t" }, { disponivel: () => Promise.resolve(false) }));
  assertEquals((fora as ErroDoPc).classe, "o PC não pegou o pedido a tempo (desligado ou fora do ar)");
  assertEquals(b.inseridos.length, 0);
  const erroNaFila = banco([], true);
  const e = await assertRejects(() => chamarPeloPc(erroNaFila.admin, PEDIDO, { assinante: ASSINANTE, tipo: "t" }, { disponivel: () => Promise.resolve(true) }));
  assertEquals((e as ErroDoPc).classe, "falha no PC");
});

Deno.test("chamarPeloPc: a espera vencida pede o cancelamento do job e falha com tempo esgotado; a falha do job vem com a frase", async () => {
  const b = banco([{ status: "processing" }]);
  const e = await assertRejects(() => chamarPeloPc(b.admin, PEDIDO, { assinante: ASSINANTE, tipo: "t", esperaMs: 12_000 }, { ...relogio(), disponivel: () => Promise.resolve(true) }));
  assertEquals((e as ErroDoPc).classe, "tempo esgotado");
  assertEquals(b.atualizados.length, 1);
  assert("cancel_requested_at" in (b.atualizados[0] as Record<string, unknown>));
  const falhou = banco([{ status: "failed", error_code: "rate_limited" }]);
  const f = await assertRejects(() => chamadorPeloPc(falhou.admin, { assinante: ASSINANTE, tipo: "t" }, { ...relogio(), disponivel: () => Promise.resolve(true) })(PEDIDO));
  assertEquals((f as ErroDoPc).classe, "o PC está no limite de uso");
});

Deno.test("assinanteParaPedir: rotina sai em nome do assinante; pessoa só se for ele; sem assinante, ninguém", async () => {
  const com = (value: unknown) => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: value === undefined ? null : { value }, error: null }) }) }) }),
  });
  assertEquals(await assinanteParaPedir(com(ASSINANTE)), ASSINANTE);
  assertEquals(await assinanteParaPedir(com(ASSINANTE), ASSINANTE.toUpperCase()), ASSINANTE);
  const outro = await assertRejects(() => assinanteParaPedir(com(ASSINANTE), "11111111-2222-3333-4444-555555555555"));
  assertEquals((outro as ErroDoPc).classe, "a IA do PC atende só o assinante");
  // pessoa nula (chamada sem login) não passa
  assertEquals(((await assertRejects(() => assinanteParaPedir(com(ASSINANTE), null))) as ErroDoPc).classe, "a IA do PC atende só o assinante");
  for (const v of [undefined, "", `${ASSINANTE},11111111-2222-3333-4444-555555555555`]) {
    assertEquals(((await assertRejects(() => assinanteParaPedir(com(v)))) as ErroDoPc).classe, "sem assinante para pedir ao PC");
  }
  assertEquals(frasePraTela(new ErroDoPc("a IA do PC atende só o assinante")), "A IA roda no Claude do PC do dono e atende só o dono. Peça a ele, ou faça sem a IA.");
  assertEquals(frasePraTela(new Error("Prezado")), "A IA do PC não respondeu (falha no PC). Tente de novo em instantes.");
});

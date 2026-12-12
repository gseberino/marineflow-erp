// Triagem pelo Claude do PC (12/12/2026). O que se protege: o pedido vai ao claude-local, sem ferramenta e sem reserva,
// em nome do assinante; o que o job grava é conferido antes de usar; a falha nunca lança; a rodada só busca o job inteiro
// do e-mail que ainda espera.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  avisoDoJob, type AvisoDoEmail, emailDoJob, golpeDoJob, lerAssinanteDoPc, linhaDoPedido, pedirTriagemAoPc,
  PRAZO_COMUM_MS, PRAZO_DO_GOLPE_MS, respostasParaAplicar, TIPO_DA_TRIAGEM, triagemDoJob,
} from "./triagem-no-pc.ts";
import { ESQUEMA_DA_TRIAGEM, INSTRUCAO_DA_TRIAGEM, MOTIVO_AGUARDANDO_O_PC, type PedidoDeTriagem, triagemProvisoria } from "./triage.ts";
import { FALHA_NO_PC, SEM_ASSINANTE_PARA_O_PC } from "../ai/classe-do-erro.ts";

const ASSINANTE = "ece63ee6-4036-4167-91ba-80226388b534";
const AGORA = Date.parse("2026-12-12T03:00:00Z");
const PEDIDO: PedidoDeTriagem = { system: "SISTEMA DA TRIAGEM", textoReal: "«INÍCIO DO E-MAIL»\nOlá, quanto custa?\n«FIM DO E-MAIL»", golpe: null };
const AVISO: AvisoDoEmail = {
  conta: "financeiro@hbrmarine.com.br", remetente: "Cliente", assunto: "Orçamento", endereco: "cliente@x.com", recente: true, sempreAvisar: false,
};

Deno.test("linhaDoPedido: claude-local, perfil sem ferramenta, esquema da triagem, sem reserva, em nome do assinante", () => {
  const l = linhaDoPedido({ emailId: "e1", pedido: PEDIDO, assinante: ASSINANTE, aviso: AVISO, agora: AGORA });
  assertEquals(l.source, "marineflow");
  assertEquals(l.requested_by, ASSINANTE);
  assertEquals([l.provider, l.model, l.task_profile, l.response_format], ["claude-local", "haiku", "text", "json_schema"]);
  assertEquals(l.json_schema, ESQUEMA_DA_TRIAGEM);
  assertEquals((ESQUEMA_DA_TRIAGEM as { required: string[] }).required, ["classe", "confianca", "evidencia"]);
  assertEquals([l.system_prompt, l.prompt], ["SISTEMA DA TRIAGEM", INSTRUCAO_DA_TRIAGEM]);
  // o e-mail vai só no input (o gateway o marca como dado), nunca no prompt
  assertEquals(l.input, { email: PEDIDO.textoReal });
  assert(!String(l.prompt).includes("quanto custa"));
  assertEquals(l.allow_fallback, false);
  assertEquals(l.deadline_at, new Date(AGORA + PRAZO_COMUM_MS).toISOString());
  const m = l.metadata as Record<string, unknown>;
  assertEquals([m.tipo, m.email_id, m.effort, m.golpe], [TIPO_DA_TRIAGEM, "e1", "low", null]);
  assertEquals(m.aviso, AVISO);
  // a regra forte do golpe encurta o prazo; a de boleto não
  const forte = linhaDoPedido({ emailId: "e1", pedido: { ...PEDIDO, golpe: { regra: "dado_novo", rotulo: "x", trecho: "y", forte: true } }, assinante: ASSINANTE, aviso: AVISO, agora: AGORA });
  assertEquals(forte.deadline_at, new Date(AGORA + PRAZO_DO_GOLPE_MS).toISOString());
  const boleto = linhaDoPedido({ emailId: "e1", pedido: { ...PEDIDO, golpe: { regra: "boleto_novo", rotulo: "x", trecho: "y", forte: false } }, assinante: ASSINANTE, aviso: AVISO, agora: AGORA });
  assertEquals(boleto.deadline_at, new Date(AGORA + PRAZO_COMUM_MS).toISOString());
  // o que vai na metadata cabe no limite do banco (20 000 bytes) mesmo com assunto e remetente enormes
  const grande = linhaDoPedido({ emailId: "e1", pedido: PEDIDO, assinante: ASSINANTE, aviso: { ...AVISO, assunto: "a".repeat(9000), remetente: "r".repeat(9000) }, agora: AGORA });
  assert(new TextEncoder().encode(JSON.stringify(grande.metadata)).length < 20000);
});

Deno.test("pedirTriagemAoPc: sem assinante não pede; erro do banco ou exceção vira falha, nunca lança", async () => {
  const nada = { from: () => { throw new Error("não deveria gravar"); } };
  assertEquals(await pedirTriagemAoPc(nada, { emailId: "e1", pedido: PEDIDO, assinante: null, aviso: AVISO }), { falha: SEM_ASSINANTE_PARA_O_PC });
  const comErro = { from: () => ({ insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: { message: "violates check" } }) }) }) }) };
  assertEquals(await pedirTriagemAoPc(comErro, { emailId: "e1", pedido: PEDIDO, assinante: ASSINANTE, aviso: AVISO }), { falha: FALHA_NO_PC });
  assertEquals(await pedirTriagemAoPc(nada, { emailId: "e1", pedido: PEDIDO, assinante: ASSINANTE, aviso: AVISO }), { falha: FALHA_NO_PC });
  const gravadas: unknown[] = [];
  const ok = { from: (t: string) => ({ insert: (l: unknown) => { gravadas.push([t, l]); return { select: () => ({ single: () => Promise.resolve({ data: { id: "j9" }, error: null }) }) }; } }) };
  assertEquals(await pedirTriagemAoPc(ok, { emailId: "e1", pedido: PEDIDO, assinante: ASSINANTE, aviso: AVISO }), { jobId: "j9" });
  assertEquals((gravadas[0] as unknown[])[0], "ai_jobs");
});

Deno.test("lerAssinanteDoPc: um id só na lista; lista com dois, vazia, ausente ou erro = ninguém", async () => {
  const com = (value: unknown, error: unknown = null) => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: value === undefined ? null : { key: "ai_max_assinantes", value }, error }) }) }) }),
  });
  assertEquals(await lerAssinanteDoPc(com(ASSINANTE.toUpperCase())), ASSINANTE);
  assertEquals(await lerAssinanteDoPc(com(`${ASSINANTE}, 11111111-2222-3333-4444-555555555555`)), null);
  assertEquals(await lerAssinanteDoPc(com("")), null);
  assertEquals(await lerAssinanteDoPc(com(undefined)), null);
  assertEquals(await lerAssinanteDoPc(com(ASSINANTE, { message: "x" })), null);
  assertEquals(await lerAssinanteDoPc({ from: () => { throw new Error("x"); } }), null);
});

Deno.test("o que o job grava é conferido antes de usar: golpe, aviso e e-mail com forma errada viram null", () => {
  assertEquals(golpeDoJob({ metadata: { golpe: { regra: "dado_novo", rotulo: "conta nova", trecho: "nova conta", forte: true } } }),
    { regra: "dado_novo", rotulo: "conta nova", trecho: "nova conta", forte: true });
  for (const torto of [null, "x", { regra: 1 }, { regra: "a", rotulo: "b", trecho: "c", forte: "sim" }, []]) {
    assertEquals(golpeDoJob({ metadata: { golpe: torto } }), null, JSON.stringify(torto));
  }
  assertEquals(golpeDoJob({ metadata: null }), null);
  assertEquals(avisoDoJob({ metadata: { aviso: AVISO } }), AVISO);
  assertEquals(avisoDoJob({ metadata: { aviso: { conta: "c", remetente: "r", recente: "sim" } } }),
    { conta: "c", remetente: "r", assunto: null, endereco: null, recente: false, sempreAvisar: false });
  assertEquals(avisoDoJob({ metadata: { aviso: { remetente: "r" } } }), null);
  assertEquals(emailDoJob({ metadata: { email_id: "e1" } }), "e1");
  assertEquals(emailDoJob({ metadata: { email_id: 7 } }), null);
});

Deno.test("triagemDoJob: na fila ou rodando = nada ainda; respondido sem o e-mail no input = resposta inválida", () => {
  assertEquals(triagemDoJob({ id: "j", status: "pending" }), null);
  assertEquals(triagemDoJob({ id: "j", status: "processing" }), null);
  const t = triagemDoJob({ id: "j", status: "completed", input: {}, response: { data: { classe: "urgent", confianca: 1, evidencia: "qualquer coisa aqui" } } });
  assertEquals([t?.classe, t?.falha], ["notify", "resposta inválida"]);
  // o provisório: aparece, sem alerta
  assertEquals(triagemProvisoria(), {
    classe: "notify", confianca: 0, evidencia: "", motivo: MOTIVO_AGUARDANDO_O_PC, alertaFraude: false, rebaixada: true, deterministica: false,
  });
});

/** Banco de mentira só para respostasParaAplicar: registra os filtros de cada leitura. */
function bancoDasRespostas(jobs: Array<Record<string, unknown>>, emailsSemTriagem: string[]) {
  const leituras: Array<{ tabela: string; select: string; filtros: unknown[][] }> = [];
  const admin = {
    from(tabela: string) {
      const l = { tabela, select: "", filtros: [] as unknown[][] };
      leituras.push(l);
      const q: Record<string, unknown> = {};
      const anota = (nome: string) => (...a: unknown[]) => { l.filtros.push([nome, ...a]); return q; };
      for (const n of ["eq", "in", "gte", "order", "limit", "is"]) q[n] = anota(n);
      q.select = (s: string) => { l.select = s; return q; };
      q.then = (ok: (v: unknown) => unknown) => {
        if (tabela === "email_messages") {
          const ids = (l.filtros.find((f) => f[0] === "in")?.[2] ?? []) as string[];
          return Promise.resolve({ data: ids.filter((i) => emailsSemTriagem.includes(i)).map((id) => ({ id })), error: null }).then(ok);
        }
        if (l.select.startsWith("id, email_id")) {
          return Promise.resolve({ data: jobs.map((j) => ({ id: j.id, email_id: (j.metadata as Record<string, unknown>)?.email_id ?? null })), error: null }).then(ok);
        }
        const ids = (l.filtros.find((f) => f[0] === "in")?.[2] ?? []) as string[];
        return Promise.resolve({ data: jobs.filter((j) => ids.includes(String(j.id))), error: null }).then(ok);
      };
      return q;
    },
  };
  return { admin, leituras };
}

Deno.test("respostasParaAplicar: só busca inteiro o job do e-mail que ainda espera, e só os prontos ou vencidos da triagem", async () => {
  const jobs = [
    { id: "j1", status: "completed", metadata: { tipo: TIPO_DA_TRIAGEM, email_id: "e1" } },
    { id: "j2", status: "failed", metadata: { tipo: TIPO_DA_TRIAGEM, email_id: "e2" } },
    { id: "j3", status: "completed", metadata: { tipo: TIPO_DA_TRIAGEM } },
  ];
  const { admin, leituras } = bancoDasRespostas(jobs, ["e2"]);
  const r = await respostasParaAplicar(admin, AGORA);
  assertEquals(r.map((j) => j.id), ["j2"]);
  // a primeira leitura é leve (id e email_id), filtrada por origem, tipo, status e janela
  assertEquals(leituras[0].select, "id, email_id:metadata->>email_id");
  assertEquals(leituras[0].filtros.slice(0, 4), [
    ["eq", "source", "marineflow"], ["eq", "metadata->>tipo", TIPO_DA_TRIAGEM],
    ["in", "status", ["completed", "failed", "cancelled"]], ["gte", "created_at", new Date(AGORA - 3 * 86400_000).toISOString()],
  ]);
  // o e-mail que espera é o sem triaged_at
  assertEquals(leituras[1].tabela, "email_messages");
  assert(leituras[1].filtros.some((f) => f[0] === "is" && f[1] === "triaged_at" && f[2] === null));
  // nenhum e-mail esperando: não lê o job inteiro
  const vazio = bancoDasRespostas(jobs, []);
  assertEquals(await respostasParaAplicar(vazio.admin, AGORA), []);
  assertEquals(vazio.leituras.length, 2);
  // erro de leitura = nada, sem lançar
  assertEquals(await respostasParaAplicar({ from: () => { throw new Error("x"); } }, AGORA), []);
});

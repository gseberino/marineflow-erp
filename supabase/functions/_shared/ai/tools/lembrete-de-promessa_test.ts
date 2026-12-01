// O lembrete da PROMESSA de pagamento (cobrança, fatia 4b — dono, 01/12/2026: textos aprovados como estão). O que se protege:
// os dois textos palavra por palavra; só na véspera e no dia; a promessa mais nova vale; dinheiro no Extrato, cobrança paga
// e cliente sem vencido não lembram; o "sim" manda com a chave da promessa e da etapa e registra o aviso na cobrança; nada
// sai se algo mudou; a rodada não pergunta a promessa feita hoje nem a já perguntada, e a leva mista pergunta uma vez.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { toolsByName } from "./index.ts";
import { buildPendingSummary, executarChamadaDeTool, resumoQueRecusa, tituloDaAcao } from "../agent.ts";
import { NEVER_AUTONOMOUS } from "../autonomy-policy.ts";
import { PERFIL_ADMIN, PERFIL_OPERACAO, SO_PELA_REDE } from "../perfil-operacao.ts";
import {
  etapaDaPromessa, lembreteDePromessaRecusado, type LembreteDePromessa, mensagemDoLembreteDePromessa, montarLembreteDePromessa,
  oQueMudouNoLembreteDePromessa, relogioDoLembreteDePromessa, retratoDoLembreteDePromessa,
} from "../../receivables/lembrete-de-promessa.ts";
import { bancoFalso, type Linha } from "../../receivables/lembrete-de-vencimento-banco_test.ts";
import { perguntaDaLeva, proporLembretesDePromessa } from "../../../receivable-reminders/propor.ts";

const PROMESSA = "55555555-5555-4555-8555-555555555001";
const COBRANCA = "66666666-6666-4666-8666-666666666001";
const JORGE = "77777777-7777-4777-8777-777777777001";
const OS136 = "88888888-8888-4888-8888-888888888136";

// 04/12/2026 às 12h em Brasília: a promessa é para 05/12 (véspera).
const VESPERA = new Date("2026-12-04T15:00:00Z");
const NO_DIA = new Date("2026-12-05T15:00:00Z");
relogioDoLembreteDePromessa.agora = () => VESPERA;

const semNbsp = (x: unknown) => String(x ?? "").replace(/ /g, " ");

function banco(extra: Record<string, Linha[]> = {}, falhas: string[] = []) {
  return bancoFalso({
    collection_contacts: [{ id: PROMESSA, collection_id: COBRANCA, contact_type: "payment_promised", promised_date: "2026-12-05", created_at: "2026-12-01T13:00:00Z" }],
    collections: [{ id: COBRANCA, client_id: JORGE, status: "pending" }],
    clients: [{ id: JORGE, name: "Jorge Girardon", display_name: null, whatsapp: "(47) 99999-0002", phone: null, opt_out_whatsapp: false, generico: false }],
    receivables: [
      { id: "r-sinal", client_id: JORGE, service_order_id: OS136, description: "Sinal", due_date: "2026-10-01", balance_amount: 0, status: "paid", is_deposit: true },
      { id: "r-136", client_id: JORGE, service_order_id: OS136, description: "OS-00136 — saldo final", due_date: "2026-11-28", balance_amount: 8085.32, status: "partially_paid", is_deposit: false },
      { id: "r-futura", client_id: JORGE, service_order_id: OS136, description: "Parcela 2", due_date: "2026-12-20", balance_amount: 500, status: "pending", is_deposit: false },
    ],
    service_orders: [{ id: OS136, service_order_number: "OS-00136" }],
    app_settings: [{ key: "company_name", value: "HBR Marine & RV Systems" }, { key: "collection_min_amount", value: "200" }],
    finance_review_queue: [],
    ...extra,
  }, falhas);
}

async function montar(db: unknown, agora = VESPERA) {
  relogioDoLembreteDePromessa.agora = () => agora;
  try {
    return await montarLembreteDePromessa(db, db, { contato_id: PROMESSA });
  } finally {
    relogioDoLembreteDePromessa.agora = () => VESPERA;
  }
}

Deno.test("os dois textos APROVADOS pelo dono, palavra por palavra (véspera e no dia)", async () => {
  const v = await montar(banco()) as LembreteDePromessa;
  assertEquals(v.etapa, "vespera");
  assertEquals(semNbsp(v.texto),
    "Olá Jorge! 👋 Lembrando do pagamento de *R$ 8.085,32* referente a *OS-00136*, combinado para amanhã (*05/12*). Qualquer dúvida, é só chamar. — *HBR Marine & RV Systems*");
  const d = await montar(banco(), NO_DIA) as LembreteDePromessa;
  assertEquals(d.etapa, "dia");
  assertEquals(semNbsp(d.texto),
    "Olá Jorge! 👋 Lembrando do pagamento de *R$ 8.085,32* referente a *OS-00136*, combinado para hoje (*05/12*). Se já pagou, desconsidere esta mensagem. — *HBR Marine & RV Systems*");
  // várias OS: "OS-00131 e OS-00136"
  assertStringIncludes(mensagemDoLembreteDePromessa({ nome: "Ana", valor: 10, descricao: "OS-00131 e OS-00136", prometidoPara: "2026-12-05", etapa: "dia", empresa: "X" }), "referente a *OS-00131 e OS-00136*");
  assertEquals([etapaDaPromessa("2026-12-05", "2026-12-04"), etapaDaPromessa("2026-12-05", "2026-12-05"), etapaDaPromessa("2026-12-07", "2026-12-04")], ["vespera", "dia", null]);
});

Deno.test("não lembra: outro dia, promessa substituída, dinheiro no Extrato, cobrança paga, sem vencido, opt-out", async () => {
  const recusa = async (db: unknown, agora = VESPERA) => {
    const l = await montar(db, agora);
    assert(lembreteDePromessaRecusado(l), JSON.stringify(l));
    return semNbsp((l as { error: string }).error);
  };
  assertStringIncludes(await recusa(banco(), new Date("2026-12-02T15:00:00Z")), "só sai na véspera e no dia");
  assertStringIncludes(await recusa(banco({
    collection_contacts: [
      { id: PROMESSA, collection_id: COBRANCA, contact_type: "payment_promised", promised_date: "2026-12-05", created_at: "2026-12-01T13:00:00Z" },
      { id: "outra", collection_id: COBRANCA, contact_type: "payment_promised", promised_date: "2026-12-10", created_at: "2026-12-03T13:00:00Z" },
    ],
  })), "Há uma promessa mais nova deste cliente (para 10/12): vale ela");
  assertStringIncludes(await recusa(banco({
    finance_review_queue: [{ status: "pending", kind: "create_receivable", suggested_client_id: JORGE, suggested_amount: 8085.32, suggested_date: "2026-12-04", title: "Pix", vinculo_sugerido: null }],
  })), "entrada esperando no Extrato (R$ 8.085,32 de 04/12)");
  assertStringIncludes(await recusa(banco({ collections: [{ id: COBRANCA, client_id: JORGE, status: "paid" }] })), "está paga");
  assertStringIncludes(await recusa(banco({ receivables: [] })), "não tem conta vencida em aberto");
  assertStringIncludes(await recusa(banco({
    clients: [{ id: JORGE, name: "Jorge Girardon", whatsapp: "(47) 99999-0002", opt_out_whatsapp: true, generico: false }],
  })), "opt-out");
});

Deno.test("retrato: o que mudou até o 'sim' (valor, dia, telefone) é dito; nada mudou = null", async () => {
  const l = await montar(banco()) as LembreteDePromessa;
  const r = retratoDoLembreteDePromessa(l);
  assertEquals(oQueMudouNoLembreteDePromessa(r, l), null);
  assertStringIncludes(semNbsp(oQueMudouNoLembreteDePromessa(r, { ...l, valor: 7000 })), "o valor mudou (era R$ 8.085,32, agora R$ 7.000,00)");
  assertStringIncludes(String(oQueMudouNoLembreteDePromessa(r, { ...l, etapa: "dia" })), "o dia mudou");
});

// ── a tool ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const tool = toolsByName["enviar_lembrete_de_promessa"];
// deno-lint-ignore no-explicit-any
const contexto = (db: any, extra: Linha = {}) => ({ sb: db, admin: db, userId: "dono-1", userRole: "admin" as const, jwt: "", appOrigin: "", settings: {}, ...extra });
// deno-lint-ignore no-explicit-any
const amb = (ctx: any) => ({ toolsByName, alcancaveisPelaRede: {}, toolCtx: ctx, sessionId: "s1", channel: "whatsapp" as const });

async function comEnvio<T>(resposta: Linha, corpo: (enviados: Linha[]) => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const enviados: Linha[] = [];
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    enviados.push(JSON.parse(String(init?.body ?? "{}")));
    return Promise.resolve(new Response(JSON.stringify(resposta), { status: 200 }));
  }) as typeof fetch;
  try {
    return await corpo(enviados);
  } finally {
    globalThis.fetch = original;
  }
}

// deno-lint-ignore no-explicit-any
async function pedir(db: any): Promise<Linha> {
  const r = await executarChamadaDeTool({ name: "enviar_lembrete_de_promessa", input: { contato_id: PROMESSA } }, amb(contexto(db)));
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).pending, true, JSON.stringify(r.toolResult));
  // deno-lint-ignore no-explicit-any
  return db.chamadas.insert.filter(([t]: [string]) => t === "ai_operator_pending_actions").map(([, v]: [string, Linha]) => v).at(-1);
}

Deno.test("registrada: risco alto, só admin e financeiro, nunca autônoma, com título; fora dos perfis e da rede", () => {
  assert(tool, "a tool existe");
  assertEquals([tool.risk, tool.roles], ["high", ["admin", "financial"]]);
  assert(NEVER_AUTONOMOUS.has("enviar_lembrete_de_promessa"));
  assert(!SO_PELA_REDE.has("enviar_lembrete_de_promessa"));
  assert(!PERFIL_OPERACAO.has("enviar_lembrete_de_promessa") && !PERFIL_ADMIN.has("enviar_lembrete_de_promessa"));
  assertEquals(tituloDaAcao("enviar_lembrete_de_promessa"), "Lembrete da promessa de pagamento (WhatsApp)");
});

Deno.test("o pedido vira pendência com o cartão; a trava vira recusa '⚠️' sem pendência", async () => {
  const p = await pedir(banco());
  const s = semNbsp(p.summary);
  assertStringIncludes(s, "Lembrete da PROMESSA (véspera) para *Jorge Girardon* — WhatsApp +55 (47) 99999-0002");
  assertStringIncludes(s, "Prometeu pagar amanhã (05/12) · vencido em aberto *R$ 8.085,32* (OS-00136)");
  assertEquals([p.payload._retrato.contato, p.payload._retrato.etapa, p.risk_level], [PROMESSA, "vespera", "high"]);
  const recusa = await buildPendingSummary(banco({ receivables: [] }), "enviar_lembrete_de_promessa", { contato_id: PROMESSA }, { userId: "dono-1" });
  assertStringIncludes(recusa, "⚠️ Jorge Girardon não tem conta vencida em aberto");
  assert(resumoQueRecusa("enviar_lembrete_de_promessa", recusa));
});

Deno.test("o 'sim' manda o texto aprovado com a chave da promessa e da etapa e registra o aviso na cobrança", async () => {
  const db = banco();
  const p = await pedir(db);
  await comEnvio({ success: true, messageId: "m1" }, async (enviados) => {
    // deno-lint-ignore no-explicit-any
    const r = await tool.execute(p.payload, contexto(db)) as any;
    assertEquals(r.ok, true, JSON.stringify(r));
    assertEquals(enviados.length, 1);
    assertEquals(enviados[0].phone, "5547999990002");
    assertEquals(enviados[0].dedupe_key, `lembrete-promessa:${PROMESSA}:vespera`);
    assertEquals(semNbsp(enviados[0].message), semNbsp(p.payload._retrato.texto));
  });
  // deno-lint-ignore no-explicit-any
  const aviso = db.chamadas.insert.find(([t, v]: [string, any]) => t === "collection_contacts" && v.contact_type === "whatsapp_sent");
  assert(aviso, "o aviso entrou no histórico da cobrança");
  assertEquals([aviso[1].collection_id, aviso[1].notes], [COBRANCA, "Lembrete da promessa (véspera) de 05/12"]);
  assertEquals(db.tabelas.collections[0].status, "sent");
});

Deno.test("nada sai: sem retrato, vendedor, o dinheiro entrou depois do pedido", async () => {
  const db = banco();
  const p = await pedir(db);
  await comEnvio({ success: true }, async (enviados) => {
    // deno-lint-ignore no-explicit-any
    const semRetrato = await tool.execute({ contato_id: PROMESSA }, contexto(db)) as any;
    assertStringIncludes(semRetrato.error, "não guardou o que você aprovou");
    // deno-lint-ignore no-explicit-any
    const vendedor = await tool.execute(p.payload, contexto(db, { userRole: "seller" })) as any;
    assertStringIncludes(vendedor.error, "Só administrador ou financeiro");
    db.tabelas.finance_review_queue.push({ status: "pending", kind: "create_receivable", suggested_client_id: JORGE, suggested_amount: 8085.32, suggested_date: "2026-12-04", title: "Pix", vinculo_sugerido: null });
    // deno-lint-ignore no-explicit-any
    const entrou = await tool.execute(p.payload, contexto(db)) as any;
    assertStringIncludes(semNbsp(entrou.error), "Nada foi enviado: Este cliente tem entrada esperando no Extrato");
    assertEquals(enviados, []);
  });
});

// ── a rodada ─────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("rodada: pergunta a de amanhã; a prometida hoje e a já perguntada nesta etapa ficam de fora", async () => {
  const db = banco({
    collection_contacts: [
      { id: PROMESSA, collection_id: COBRANCA, contact_type: "payment_promised", promised_date: "2026-12-05", created_at: "2026-12-01T13:00:00Z" },
    ],
  });
  const r = await proporLembretesDePromessa(db, { hoje: "2026-12-04", agora: VESPERA });
  assertEquals([r.propostas.map((l) => l.contatoId), r.jaPedidas], [[PROMESSA], 0]);
  // prometida hoje (04/12, 10h de Brasília) para amanhã: não se lembra no mesmo dia
  const hoje = banco({
    collection_contacts: [{ id: PROMESSA, collection_id: COBRANCA, contact_type: "payment_promised", promised_date: "2026-12-05", created_at: "2026-12-04T13:00:00Z" }],
  });
  assertEquals((await proporLembretesDePromessa(hoje, { hoje: "2026-12-04", agora: VESPERA })).propostas, []);
  // já perguntada na véspera (esperando resposta): não pergunta de novo; vencida sem resposta: pergunta
  const ja = banco({
    ai_operator_pending_actions: [{ action_name: "enviar_lembrete_de_promessa", payload: { contato_id: PROMESSA, _retrato: { etapa: "vespera" } }, status: "pending", expires_at: "2026-12-05T00:00:00Z" }],
  });
  const rj = await proporLembretesDePromessa(ja, { hoje: "2026-12-04", agora: VESPERA });
  assertEquals([rj.propostas.length, rj.jaPedidas], [0, 1]);
  const venceu = banco({
    ai_operator_pending_actions: [{ action_name: "enviar_lembrete_de_promessa", payload: { contato_id: PROMESSA, _retrato: { etapa: "vespera" } }, status: "expired", expires_at: "2026-12-04T00:00:00Z" }],
  });
  assertEquals((await proporLembretesDePromessa(venceu, { hoje: "2026-12-04", agora: VESPERA })).propostas.length, 1);
});

Deno.test("leva com promessa: a pergunta fala de lembretes a clientes e mostra o cartão da promessa", async () => {
  const l = await montar(banco()) as LembreteDePromessa;
  const p = semNbsp(perguntaDaLeva(l, false, 2));
  assertStringIncludes(p, "Lembretes a clientes para aprovar hoje: 2. O primeiro:");
  assertStringIncludes(p, "Posso mandar este lembrete a Jorge Girardon?");
  assertStringIncludes(p, "Lembrete da PROMESSA (véspera)");
});

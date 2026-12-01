// O lembrete do SINAL (dono, 01/12/2026: "1. opção A … depois de 2 dias úteis aguardando o sinal, só com o meu sim" e "4.
// COM a chave Pix … a que já está cadastrada"). O que se protege: o texto com o valor da condição e a chave Pix; só depois
// de 2 dias úteis desde a última virada para awaiting_deposit; sinal pago, entrada no Extrato e sem chave Pix não lembram;
// o "sim" manda com uma chave por aprovação; a rodada deixa de fora a espera de mais de 30 dias e a já perguntada.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { toolsByName } from "./index.ts";
import { buildPendingSummary, executarChamadaDeTool, resumoQueRecusa, tituloDaAcao } from "../agent.ts";
import { NEVER_AUTONOMOUS } from "../autonomy-policy.ts";
import { PERFIL_ADMIN, PERFIL_OPERACAO, SO_PELA_REDE } from "../perfil-operacao.ts";
import { expectedDepositAmount } from "../../banking/quote-deposit.ts";
import {
  diasUteisDesde, lembreteDoSinalRecusado, type LembreteDoSinal, montarLembreteDoSinal, relogioDoLembreteDoSinal,
} from "../../receivables/lembrete-do-sinal.ts";
import { bancoFalso, type Linha } from "../../receivables/lembrete-de-vencimento-banco_test.ts";
import { perguntaDaLeva, proporLembretesDoSinal } from "../../../receivable-reminders/propor.ts";

const ORC = "99999999-9999-4999-8999-999999999095";
const MP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa001";
// sexta, 04/12/2026, 12h em Brasília; aprovado (aguardando o sinal) na terça, 01/12
const AGORA = new Date("2026-12-04T15:00:00Z");
relogioDoLembreteDoSinal.agora = () => AGORA;

const semNbsp = (x: unknown) => String(x ?? "").replace(/ /g, " ");

const ORCAMENTO: Linha = {
  id: ORC, service_order_number: "ORÇ-00095", quote_status: "awaiting_deposit", status: "draft", client_id: MP, grand_total: 8000,
  labor_cost_total: 5000, parts_cost_total: 3000, operational_cost_total: 0, travel_cost_total: 0, subcontract_cost_total: 0,
  is_travel_billable: false, discount_amount: 0, tax_amount: 0, custom_payment_installments: null, payment_condition_preset_id: null, payment_conditions: null,
};
const SINAL = expectedDepositAmount(ORCAMENTO as never, null, 60)!.amount;
const virada = (changed_at: string, antes = "approved") =>
  ({ table_name: "service_orders", record_id: ORC, changed_at, previous_value: { quote_status: antes }, new_value: { quote_status: "awaiting_deposit" } });

function banco(extra: Record<string, Linha[]> = {}, falhas: string[] = []) {
  return bancoFalso({
    service_orders: [ORCAMENTO],
    receivables: [],
    audit_log: [virada("2026-12-01T18:00:00Z")],
    payment_condition_presets: [],
    clients: [{ id: MP, name: "Marcos Pereira", display_name: "MP Motor Homes", whatsapp: "(47) 99999-0095", phone: null, opt_out_whatsapp: false, generico: false }],
    app_settings: [
      { key: "company_name", value: "HBR Marine & RV Systems" }, { key: "collection_min_amount", value: "200" },
      { key: "quote_deposit_percentage", value: "60" }, { key: "pix_key", value: "50057049000159" },
    ],
    finance_review_queue: [],
    ...extra,
  }, falhas);
}

Deno.test("dias úteis: de terça a sexta são 3; de sexta a segunda, 1", () => {
  assertEquals([diasUteisDesde("2026-12-01", "2026-12-04"), diasUteisDesde("2026-12-04", "2026-12-07"), diasUteisDesde("2026-12-04", "2026-12-04")], [3, 1, 0]);
});

Deno.test("o texto: obrigado por aprovar, o valor do sinal da condição e a linha do Pix com a chave cadastrada", async () => {
  const l = await montarLembreteDoSinal(banco(), banco(), { service_order_id: ORC }) as LembreteDoSinal;
  assert(!lembreteDoSinalRecusado(l), JSON.stringify(l));
  assert(SINAL > 0);
  assertEquals([l.aguardandoDesde, l.diasUteis, l.valor, l.pix], ["2026-12-01", 3, SINAL, "50057049000159"]);
  const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(SINAL).replace(/ /g, " ");
  assertEquals(semNbsp(l.texto),
    `Olá Marcos! 👋 Obrigado por aprovar o orçamento *ORÇ-00095*. Para agendarmos o serviço, falta o sinal de *${reais}*.\n\n` +
    "💠 Para pagar por Pix, use a chave: *50057049000159*\n\n" +
    "Qualquer dúvida, é só chamar. — *HBR Marine & RV Systems*");
});

Deno.test("não lembra: menos de 2 dias úteis, sinal pago, entrada no Extrato, sem chave Pix, não aguarda sinal, sem registro", async () => {
  const recusa = async (db: unknown) => {
    const l = await montarLembreteDoSinal(db, db, { service_order_id: ORC });
    assert(lembreteDoSinalRecusado(l), JSON.stringify(l));
    return semNbsp((l as { error: string }).error);
  };
  assertStringIncludes(await recusa(banco({ audit_log: [virada("2026-12-03T18:00:00Z")] })), "só sai depois de 2 dias úteis");
  // voltou a aguardar depois (a última virada vale); a linha que já vinha de awaiting_deposit não conta
  assertStringIncludes(await recusa(banco({ audit_log: [virada("2026-11-20T18:00:00Z"), virada("2026-12-03T18:00:00Z", "rejected"), virada("2026-12-04T10:00:00Z", "awaiting_deposit")] })), "desde 03/12");
  assertStringIncludes(await recusa(banco({ receivables: [{ id: "s1", service_order_id: ORC, is_deposit: true, status: "paid" }] })), "já está pago");
  assertStringIncludes(await recusa(banco({
    finance_review_queue: [{ status: "pending", kind: "create_receivable", suggested_client_id: MP, suggested_amount: 20000, suggested_date: "2026-10-27", title: "Pix", vinculo_sugerido: null }],
  })), "entrada esperando no Extrato (R$ 20.000,00 de 27/10): pode ser o sinal");
  assertStringIncludes(await recusa(banco({ app_settings: [{ key: "company_name", value: "HBR" }] })), "Não há chave Pix nas Configurações");
  assertStringIncludes(await recusa(banco({ service_orders: [{ ...ORCAMENTO, quote_status: "approved" }] })), "não está aguardando o sinal");
  assertStringIncludes(await recusa(banco({ audit_log: [] })), "sem registro da aprovação");
});

// ── a tool ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const tool = toolsByName["enviar_lembrete_do_sinal"];
// deno-lint-ignore no-explicit-any
const contexto = (db: any, extra: Linha = {}) => ({ sb: db, admin: db, userId: "dono-1", userRole: "admin" as const, jwt: "", appOrigin: "", settings: {}, ...extra });
// deno-lint-ignore no-explicit-any
const amb = (ctx: any) => ({ toolsByName, alcancaveisPelaRede: {}, toolCtx: ctx, sessionId: "s1", channel: "whatsapp" as const });

Deno.test("registrada: risco alto, só admin e financeiro, nunca autônoma, com título; fora dos perfis e da rede", () => {
  assert(tool, "a tool existe");
  assertEquals([tool.risk, tool.roles], ["high", ["admin", "financial"]]);
  assert(NEVER_AUTONOMOUS.has("enviar_lembrete_do_sinal"));
  assert(!SO_PELA_REDE.has("enviar_lembrete_do_sinal"));
  assert(!PERFIL_OPERACAO.has("enviar_lembrete_do_sinal") && !PERFIL_ADMIN.has("enviar_lembrete_do_sinal"));
  assertEquals(tituloDaAcao("enviar_lembrete_do_sinal"), "Lembrete do sinal do orçamento (WhatsApp)");
});

Deno.test("pedido → cartão e retrato; o 'sim' manda com a chave da aprovação; o sinal pago depois do pedido barra", async () => {
  const db = banco();
  const r = await executarChamadaDeTool({ name: "enviar_lembrete_do_sinal", input: { service_order_id: ORC } }, amb(contexto(db)));
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).pending, true, JSON.stringify(r.toolResult));
  // deno-lint-ignore no-explicit-any
  const p = db.chamadas.insert.filter(([t]: [string]) => t === "ai_operator_pending_actions").map(([, v]: [string, Linha]) => v).at(-1);
  const s = semNbsp(p.summary);
  assertStringIncludes(s, "Lembrete do SINAL para *MP Motor Homes* — WhatsApp +55 (47) 99999-0095");
  assertStringIncludes(s, "ORÇ-00095 aprovado, aguardando o sinal desde 01/12 (3 dias úteis)");
  assertEquals([p.payload._retrato.ordem, p.payload._retrato.desde], [ORC, "2026-12-01"]);

  const original = globalThis.fetch;
  const enviados: Linha[] = [];
  globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
    enviados.push(JSON.parse(String(init?.body ?? "{}")));
    return Promise.resolve(new Response(JSON.stringify({ success: true, messageId: "m1" }), { status: 200 }));
  }) as typeof fetch;
  try {
    // deno-lint-ignore no-explicit-any
    const ok = await tool.execute(p.payload, contexto(db)) as any;
    assertEquals(ok.ok, true, JSON.stringify(ok));
    assertEquals([enviados.length, enviados[0].phone, enviados[0].dedupe_key], [1, "5547999990095", `lembrete-sinal:${ORC}:2026-12-01`]);
    db.tabelas.receivables.push({ id: "s1", service_order_id: ORC, is_deposit: true, status: "paid" });
    // deno-lint-ignore no-explicit-any
    const pago = await tool.execute(p.payload, contexto(db)) as any;
    assertStringIncludes(pago.error, "Nada foi enviado: O sinal do ORÇ-00095 já está pago");
    assertEquals(enviados.length, 1);
  } finally {
    globalThis.fetch = original;
  }
  const recusa = await buildPendingSummary(banco({ app_settings: [] }), "enviar_lembrete_do_sinal", { service_order_id: ORC }, { userId: "dono-1" });
  assert(resumoQueRecusa("enviar_lembrete_do_sinal", recusa), recusa);
});

// ── a rodada ─────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("rodada: pergunta o de 3 dias úteis; fora: mais de 30 dias aguardando e o já perguntado para a mesma aprovação", async () => {
  const r = await proporLembretesDoSinal(banco(), { hoje: "2026-12-04", agora: AGORA });
  assertEquals(r.propostas.map((l) => l.ordem.numero), ["ORÇ-00095"]);
  // o ORÇ-00095 de verdade: aguardando desde 26/09 — fica só no aviso da manhã
  const velho = await proporLembretesDoSinal(banco({ audit_log: [virada("2026-09-26T01:06:26Z", "rejected")] }), { hoje: "2026-12-04", agora: AGORA });
  assertEquals([velho.propostas.length, velho.pulados.length], [0, 0]);
  const ja = await proporLembretesDoSinal(banco({
    ai_operator_pending_actions: [{ action_name: "enviar_lembrete_do_sinal", payload: { service_order_id: ORC, _retrato: { desde: "2026-12-01" } }, status: "rejected", expires_at: "2026-12-03T00:00:00Z" }],
  }), { hoje: "2026-12-04", agora: AGORA });
  assertEquals([ja.propostas.length, ja.jaPedidas], [0, 1]);
  const pergunta = semNbsp(perguntaDaLeva(r.propostas[0], false, 1));
  assertStringIncludes(pergunta, "Posso mandar este lembrete a MP Motor Homes?");
  assertStringIncludes(pergunta, "Lembrete do SINAL");
});

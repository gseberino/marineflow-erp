// Item cancelado, F5 (04/12/2026): cancelar_item_do_orcamento pelo assistente (PLANO §5.2) e o guarda do remover (D7).
// O que se fixa aqui: o cartão sai da simulação da porta; pergunta do banco e item em dúvida voltam como needs_choice
// SEM pendência; a execução manda os ids e o hash do retrato (p_conferir); recusa é uma linha "⚠️"; pedido novo na mesma
// OS substitui o cartão; interruptor desligado não cancela (reativar segue); e o remover pergunta "cancelar ou apagar de
// vez?" quando o cliente já viu o documento. Banco falso em memória; dados inventados.
// Rodar com:
//   deno test --allow-all --no-check supabase/functions/_shared/ai/tools/cancelar-item_test.ts
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bancoFalso, ctxDe, type Linha } from "./banco-falso-fakes_test.ts";
import {
  acharParaReativar, CANCELAR_DESLIGADO, cancelarItemTools, pedidoDeCancelar, resumirCancelamentoDeItem, TITULO_DO_CANCELAR, TITULO_DO_REATIVAR,
} from "./cancelar-item.ts";
import { loadSoItems } from "./service-orders.ts";
import { serviceOrderTools } from "./service-orders.ts";
import { executarChamadaDeTool, prepararFerramentasDoTurno, resumoQueRecusa, textoDoSim, tituloDaAcao } from "../agent.ts";
import { buildSystemBlocks } from "../prompt.ts";
import { mesmoAssunto } from "../assunto.ts";
import { NEVER_AUTONOMOUS } from "../autonomy-policy.ts";
import { SOBEM_PARA_SIM } from "../texto-de-fora.ts";
import { PERFIL_ADMIN, PERFIL_OPERACAO } from "../perfil-operacao.ts";
import type { ToolDef } from "./registry.ts";

const tool = cancelarItemTools[0];
// deno-lint-ignore no-explicit-any
const remover = serviceOrderTools.find((t) => t.name === "remove_service_order_item") as any;

const OS = "11111111-1111-4111-8111-111111111111";
const S1 = "aaaaaaaa-0000-4000-8000-000000000001";
const S3 = "aaaaaaaa-0000-4000-8000-000000000003";
const P1 = "bbbbbbbb-0000-4000-8000-000000000001";
const C2 = "cccccccc-0000-4000-8000-000000000002";

function tabelas(muda: (t: Record<string, Linha[]>) => void = () => {}): Record<string, Linha[]> {
  const t: Record<string, Linha[]> = {
    app_settings: [{ key: "item_cancelado", value: "on" }],
    service_orders: [{
      id: OS, service_order_number: "ORÇ-00140", status: "draft", quote_status: "sent", signed_at: null,
      converted_to_os_at: null, orcamento_enviado_em: "2026-12-01T12:00:00Z", grand_total: 10000,
    }],
    documento_revisoes: [{ service_order_id: OS, tipo: "quote", revisao: 2, enviada_em: "2026-12-01T12:00:00Z", aprovada_em: null, assinada_em: null }],
    service_order_services: [
      { id: S1, service_order_id: OS, created_at: "2026-12-01T09:00:00Z", name_snapshot: "Instalação do inversor", quantity: 1, unit_price_snapshot: 1000, line_total: 1000, discount_amount: 0 },
      { id: S3, service_order_id: OS, created_at: "2026-12-01T10:00:00Z", name_snapshot: "Troca da bomba", quantity: 1, unit_price_snapshot: 6000, line_total: 6000, discount_amount: 0 },
    ],
    service_order_parts: [
      { id: P1, service_order_id: OS, created_at: "2026-12-01T09:30:00Z", product_id: "prod-1", quantity: 2, unit_sale_snapshot: 1500, unit_cost_snapshot: 900, line_total_sale: 3000, line_total_cost: 1800, discount_amount: 0, products: { name: "Bateria 100Ah" } },
    ],
    // o serviço 2 da via, cancelado em 26/11: os vivos ficam 1 e 3
    service_order_itens_cancelados: [
      { id: C2, service_order_id: OS, tipo: "servico", ordem_em: "2026-12-01T09:15:00Z", nome: "Pintura do casco", quantidade: 1, total: 2000, cancelado_em: "2026-11-26T15:00:00Z", motivo: null, cancelado_por: null },
    ],
    receivables: [],
    ai_operator_pending_actions: [],
  };
  muda(t);
  return t;
}

/** A porta da F2 de mentira: devolve a simulação (ou o gravado) com a forma do contrato. */
function porta(extra: Record<string, unknown> = {}) {
  // deno-lint-ignore no-explicit-any
  return (acao: "cancelar" | "reativar") => (args: Linha): { data: any; error: null } => ({
    data: {
      acao,
      documento: "ORÇ-00140",
      documento_id: OS,
      itens: acao === "cancelar"
        ? [{ tipo: "peca", id: P1, nome: "Bateria 100Ah", quantidade: 2, valor: 3000 }]
        : [{ tipo: "servico", id: C2, nome: "Pintura do casco", quantidade: 1, valor: 2000 }], // sem o número de propósito: confere o número da vitrine (a F2 final traz)
      motivo: "A pedido do cliente",
      total_antes: 10000,
      total_depois: acao === "cancelar" ? 7000 : 12000,
      ja_pago: 1000,
      desconto: { de: 0, para: 0 },
      imposto: { de: 100, para: 70 },
      comissao: { de: 0, para: 0, derivada: true },
      recebiveis: [{ id: "r1", descricao: "Saldo", de: 9000, para: 6000, status: "pending" }],
      pede_nova_assinatura: false,
      o_que_muda: {},
      avisos: [
        { tipo: "compra", perda_real: true, texto: "a compra ligada a \"Bateria 100Ah\" continua aberta" },
        { tipo: "documento_enviado", perda_real: false, texto: "o cliente já recebeu o documento: mande o novo (o link já mostra a mudança)" },
      ],
      precisa_responder: [],
      interruptor: "on",
      hash: "hash-1",
      simulacao: args.p_simular !== false,
      gravado: args.p_simular === false,
      versao_nova: args.p_simular === false ? 7 : null,
      ...extra,
    },
    error: null,
  });
}

function banco(muda?: (t: Record<string, Linha[]>) => void, extra: Record<string, unknown> = {}, erro: string | null = null) {
  const p = porta(extra);
  return bancoFalso(tabelas(muda), {}, {
    os_item_cancelar: (a) => (erro ? { data: null, error: { message: erro } } : p("cancelar")(a)),
    os_item_reativar: (a) => p("reativar")(a),
  });
}

/** A ferramenta À VISTA, como no perfil. */
function aVista(t: ToolDef, db: unknown, extra: Record<string, unknown> = {}) {
  return { toolsByName: { [t.name]: t }, alcancaveisPelaRede: {}, toolCtx: ctxDe(db, extra), sessionId: "sessao-f5", channel: "whatsapp" as const };
}
const limpo = (t: unknown) => String(t).replace(/\u00a0/g, " ");
const simulacoes = (b: ReturnType<typeof bancoFalso>) => b.chamadas.filter(([fn, a]) => fn.startsWith("os_item_") && a.p_simular !== false);

// ─── registros ──────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("F5 registros: medium, nunca autônoma, sobe para o sim, título em português, à vista nos dois perfis", () => {
  assertEquals(tool.name, "cancelar_item_do_orcamento");
  assertEquals(tool.risk, "medium");
  assertEquals(tool.gravarSolicitante, true);
  assert(!tool.roles?.includes("technician"));
  assert(NEVER_AUTONOMOUS.has(tool.name));
  assert(SOBEM_PARA_SIM.has(tool.name));
  assert(PERFIL_OPERACAO.has(tool.name) && PERFIL_ADMIN.has(tool.name));
  assertEquals(tituloDaAcao(tool.name), "Cancelar ou reativar item do orçamento/OS");
});

Deno.test("F5 pedido: itens obrigatórios, respostas conferidas, reativar ignora o motivo", () => {
  assert("error" in pedidoDeCancelar({ service_order_id: OS, itens: [] }));
  assert("error" in pedidoDeCancelar({ itens: ["x"] }));
  assert("error" in pedidoDeCancelar({ service_order_id: OS, itens: ["x"], respostas: { desconto: "zerar" } }));
  assert("error" in pedidoDeCancelar({ service_order_id: OS, itens: ["x"], reativar: true, respostas: { peca_usada: false } }));
  assert("error" in pedidoDeCancelar({ service_order_id: OS, itens: ["x"], motivo: "ok" }));
  const p = pedidoDeCancelar({ service_order_id: OS, itens: ["Bateria", "Bateria", { item_id: P1 }], respostas: { peca_usada: "não", desconto: "manter_valor" } });
  assert(!("error" in p));
  assertEquals(p.itens, ["Bateria", P1]);
  assertEquals(p.respostas, { peca_usada: false, desconto: "manter_valor" });
  const r = pedidoDeCancelar({ service_order_id: OS, itens: ["2"], reativar: true, motivo: "voltou atrás" });
  assert(!("error" in r));
  assertEquals([r.reativar, r.motivo], [true, null]);
});

// ─── o cartão e a execução ──────────────────────────────────────────────────────────────────────────────────────────

Deno.test("F5 cartão: sai da simulação da porta, vira pendência medium com o retrato (ids + hash) e nada é gravado", async () => {
  const b = banco();
  const r = await executarChamadaDeTool(
    { name: tool.name, input: { service_order_id: OS, itens: ["bateria"], motivo: "vai comprar fora" } },
    aVista(tool, b.db),
  );
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).pending, true, JSON.stringify(r.toolResult));
  assertEquals(r.executou, false);
  const [p] = b.tabelas.ai_operator_pending_actions;
  assertEquals(p.risk_level, "medium");
  assertEquals(p.title, "Cancelar item do orçamento/OS");
  const resumo = limpo(p.summary);
  assertStringIncludes(resumo, "Cancelar a pedido do cliente no *ORÇ-00140* (fica riscado no documento; dá para reativar depois):");
  assertStringIncludes(resumo, "- Peça: Bateria 100Ah (2 un., R$ 3.000,00)");
  assertStringIncludes(resumo, "Motivo: vai comprar fora");
  assertStringIncludes(resumo, "Total: *R$ 10.000,00* → *R$ 7.000,00* (já pago: R$ 1.000,00)");
  assertStringIncludes(resumo, "Imposto: R$ 100,00 → R$ 70,00");
  assert(!resumo.includes("Desconto:"), "desconto que não muda não aparece");
  assertStringIncludes(resumo, "Contas a receber:\n- Saldo: R$ 9.000,00 → R$ 6.000,00");
  assertStringIncludes(resumo, "⚠️ *Atenção:*\n- a compra ligada a \"Bateria 100Ah\" continua aberta");
  assertStringIncludes(resumo, "Também:\n- o cliente já recebeu o documento");
  assertEquals(p.payload._retrato, {
    acao: "cancelar", documento: "ORÇ-00140", documento_id: OS, itens: [P1], hash: "hash-1", respostas: {}, numeros: {}, total_antes: 10000, total_depois: 7000,
  });
  // uma simulação só (gancho, retrato e cartão leem a mesma), pelo assistente e em nome de quem pediu
  const sims = simulacoes(b);
  assertEquals(sims.length, 1);
  assertEquals(sims[0][0], "os_item_cancelar");
  assertEquals(sims[0][1].p_itens, [P1]);
  assertEquals(sims[0][1].p_via, "assistente");
  assertEquals(sims[0][1].p_autor, "dono-1");
  assertEquals(sims[0][1].p_motivo, "vai comprar fora");
  assertEquals(b.chamadas.filter(([, a]) => a.p_simular === false), []);
});

Deno.test("F5 execução: manda os ids e o hash do retrato (p_conferir) e responde 'Cancelei e risquei', nunca 'removi'", async () => {
  const b = banco();
  await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: ["bateria"] } }, aVista(tool, b.db));
  const [p] = b.tabelas.ai_operator_pending_actions;
  // deno-lint-ignore no-explicit-any
  const r = await tool.execute(p.payload, ctxDe(b.db)) as any;
  const [fn, a] = b.chamadas.find(([, x]) => x.p_simular === false)!;
  assertEquals(fn, "os_item_cancelar");
  assertEquals([a.p_itens, a.p_conferir, a.p_via, a.p_autor], [[P1], "hash-1", "assistente", "dono-1"]);
  assertEquals(r.cancelado, true);
  assert(limpo(r.message).startsWith("Cancelei e risquei no ORÇ-00140: Peça: Bateria 100Ah (2 un., R$ 3.000,00)."), r.message);
  assertStringIncludes(limpo(r.message), "Total R$ 10.000,00 → R$ 7.000,00.");
  assertStringIncludes(r.message, "dá para reativar");
  assert(!/removi|apaguei/i.test(r.message));
  assertStringIncludes(r.instruction, "Nunca diga \"removi\"");

  // sem o retrato (pendência montada à mão, ou de versão anterior), não grava às cegas
  const sem = await tool.execute({ service_order_id: OS, itens: ["bateria"] }, ctxDe(b.db)) as { error: string };
  assertStringIncludes(sem.error, "Nada foi alterado: o pedido não guardou a simulação");
  // o documento mudou depois do cartão (G15): a frase do banco, com "Nada foi alterado"
  const mudou = bancoFalso(tabelas(), {}, { os_item_cancelar: () => ({ data: null, error: { message: "O orçamento ORÇ-00140 mudou depois do pedido. Consulte de novo." } }) });
  const g15 = await tool.execute(p.payload, ctxDe(mudou.db)) as { error: string };
  assertEquals(g15.error, "Nada foi alterado: O orçamento ORÇ-00140 mudou depois do pedido. Consulte de novo.");
  // quem confirma tem de poder também (o vendedor não aprova o cancelamento de outro)
  const vendedor = await tool.execute(p.payload, ctxDe(b.db, { userRole: "seller" })) as { error: string };
  assertStringIncludes(vendedor.error, "só para administrador e financeiro");
});

Deno.test("F5 perguntas: precisa_responder vira needs_choice em palavras de gente, sem pendência", async () => {
  const b = banco(undefined, {
    precisa_responder: [{
      chave: "peca_usada",
      pergunta: "A OS está em andamento: a peça já foi usada?",
      opcoes: [{ valor: false, texto: "Não, a peça não foi usada" }, { valor: true, texto: "Sim, já foi usada" }],
    }],
    hash: "hash-sem-resposta",
  });
  const r = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: [P1] } }, aVista(tool, b.db));
  // deno-lint-ignore no-explicit-any
  const t = r.toolResult as any;
  assertEquals(t.needs_choice, true, JSON.stringify(t));
  assertStringIncludes(t.message, "A OS está em andamento: a peça já foi usada? \"Não, a peça não foi usada\" ou \"Sim, já foi usada\"");
  assert(!t.message.includes("peca_usada"), "a chave não vai para a frase do dono");
  assertEquals(t.perguntas[0].chave, "peca_usada");
  assertStringIncludes(t.instruction, "respostas");
  assertEquals(b.tabelas.ai_operator_pending_actions, []);
  assertEquals(r.proposal, undefined);
});

Deno.test("F5 itens em dúvida: número sozinho pergunta antes de simular; item já cancelado recusa com o caminho do reativar", async () => {
  const b = banco();
  const r = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: ["3"] } }, aVista(tool, b.db));
  // deno-lint-ignore no-explicit-any
  const t = r.toolResult as any;
  assertEquals(t.needs_choice, true);
  assertStringIncludes(t.message, "O serviço 3 da via é \"Troca da bomba\"");
  assertStringIncludes(t.instruction, "TODOS os itens");
  assertEquals(simulacoes(b), []);
  assertEquals(b.tabelas.ai_operator_pending_actions, []);

  // já cancelado pelo nome: recusa com o caminho do reativar
  const ja = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: ["pintura do casco"] } }, aVista(tool, b.db));
  // deno-lint-ignore no-explicit-any
  assertStringIncludes((ja.toolResult as any).error, "já está cancelado a pedido do cliente desde 26/11");
  assertEquals(b.tabelas.ai_operator_pending_actions, []);
});

Deno.test("F5 recusa: a frase do banco numa linha ⚠️ — o modelo recebe o erro e a pendência não nasce", async () => {
  const frase = "O serviço \"Troca da bomba\" tem comissão lançada para Alex: apague a comissão antes de cancelar (Contas a Pagar › Comissões).";
  const b = banco(undefined, {}, frase);
  const r = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: [S3] } }, aVista(tool, b.db));
  assertEquals(r.toolResult, { error: `Não dá para cancelar: ${frase.replace(/\.$/, "")}. Nada foi alterado.`, nada_registrado: true });
  assertEquals(b.tabelas.ai_operator_pending_actions, []);
  // o cartão (se chegasse lá) é uma linha "⚠️", que RESUMO_QUE_RESOLVE trata como recusa
  const resumo = await resumirCancelamentoDeItem(b.db, { service_order_id: OS, itens: [S3] }, "dono-1");
  assert(resumo.startsWith("⚠️ Não dá para cancelar:") && !resumo.includes("\n"));
  assert(resumoQueRecusa(tool.name, resumo));
});

// F2 rodada 2 (24aef2da): as recusas novas da porta chegam como UMA frase, sem "nada foi alterado" repetido.
Deno.test("F5 recusas da F2 rodada 2: OS que junta outras e trava de concorrência viram uma linha ⚠️", async () => {
  const casos: Array<[string, string]> = [
    ["A OS-00140 junta outras OS: para cancelar um item, desagrupe antes.", "A OS-00140 junta outras OS: para cancelar um item, desagrupe antes"],
    [
      "Alguém está mexendo nos itens de OS-00140 agora. Tente de novo em instantes (nada foi alterado).",
      "Alguém está mexendo nos itens de OS-00140 agora. Tente de novo em instantes",
    ],
  ];
  for (const [frase, limpa] of casos) {
    const b = banco(undefined, {}, frase);
    const r = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: [P1] } }, aVista(tool, b.db));
    assertEquals(r.toolResult, { error: `Não dá para cancelar: ${limpa}. Nada foi alterado.`, nada_registrado: true });
    assertEquals(b.tabelas.ai_operator_pending_actions, []);
    const resumo = await resumirCancelamentoDeItem(b.db, { service_order_id: OS, itens: [P1] }, "dono-1");
    assertEquals(resumo, `⚠️ Não dá para cancelar: ${limpa}. Nada foi alterado.`);
    assert(resumoQueRecusa(tool.name, resumo));
    // no "sim" (a trava pegou na hora de gravar): a mesma frase, com "nada foi alterado" uma vez só
    const retrato = { acao: "cancelar", itens: [P1], hash: "h" };
    const g = await tool.execute({ service_order_id: OS, itens: [P1], _retrato: retrato }, ctxDe(b.db)) as { error: string };
    assertEquals(g.error, `Nada foi alterado: ${limpa}.`);
  }
});

Deno.test("F5 mesma OS: um pedido novo substitui o cartão que esperava; outra OS fica guardada", () => {
  const a = { action_name: tool.name, payload: { service_order_id: OS, itens: [P1] } };
  const b = { action_name: tool.name, payload: { service_order_id: OS, itens: [P1, S3] } };
  const outra = { action_name: tool.name, payload: { service_order_id: "22222222-2222-4222-8222-222222222222", itens: [P1] } };
  assert(mesmoAssunto(a, b));
  assert(!mesmoAssunto(a, outra));
});

Deno.test("F5 interruptor desligado no banco: cancelar recusa sem simular; reativar segue (pelo item_id)", async () => {
  const desligado = banco((t) => { t.app_settings = []; });
  const r = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: [P1] } }, aVista(tool, desligado.db));
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).error, CANCELAR_DESLIGADO);
  assertEquals(simulacoes(desligado), []);
  assertEquals(desligado.tabelas.ai_operator_pending_actions, []);

  const re = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: [C2], reativar: true } }, aVista(tool, desligado.db));
  // deno-lint-ignore no-explicit-any
  assertEquals((re.toolResult as any).pending, true, JSON.stringify(re.toolResult));
  const [p] = desligado.tabelas.ai_operator_pending_actions;
  assertStringIncludes(limpo(p.summary), "Reativar no *ORÇ-00140* (o item volta ao documento e ao total):\n- Serviço 2 · Pintura do casco (R$ 2.000,00)");
  const [fn, a] = simulacoes(desligado)[0];
  assertEquals([fn, a.p_itens, a.p_motivo], ["os_item_reativar", [C2], undefined]);
  // deno-lint-ignore no-explicit-any
  const feito = await tool.execute(p.payload, ctxDe(desligado.db)) as any;
  assertEquals(feito.reativado, true);
  assert(limpo(feito.message).startsWith("Reativei no ORÇ-00140: Serviço 2 · Pintura do casco"));
});

Deno.test("F5 cargo: o vendedor vê a ferramenta, mas o pedido é recusado antes do cartão e da simulação", async () => {
  const b = banco();
  const r = await executarChamadaDeTool(
    { name: tool.name, input: { service_order_id: OS, itens: [P1] } },
    aVista(tool, b.db, { userRole: "seller" }),
  );
  // deno-lint-ignore no-explicit-any
  assertStringIncludes((r.toolResult as any).error, "só para administrador e financeiro");
  assertEquals(b.tabelas.ai_operator_pending_actions, []);
  assertEquals(simulacoes(b), []);
});

// ─── o guarda do remover (D7) ───────────────────────────────────────────────────────────────────────────────────────

Deno.test("F5 remover: documento que o cliente viu pergunta 'cancelar ou apagar de vez?' e nada é apagado", async () => {
  const b = banco();
  // deno-lint-ignore no-explicit-any
  const r = await remover.execute({ service_order_id: OS, item_id: P1 }, ctxDe(b.db)) as any;
  assertEquals(r.needs_choice, true, JSON.stringify(r));
  assertStringIncludes(r.message, "O ORÇ-00140 já foi ao cliente (Rev. 2)");
  assertStringIncludes(r.message, "Cancelar \"Bateria 100Ah\" (fica riscado e dá para reativar)");
  assertStringIncludes(r.message, "ou apagar de vez?");
  assertEquals(r.options.map((o: { ferramenta: string }) => o.ferramenta), ["cancelar_item_do_orcamento", "remove_service_order_item"]);
  assertEquals(b.chamadas.filter(([fn]) => fn === "os_item_alterar"), []);

  // o dono escolheu apagar de vez: apaga
  await remover.execute({ service_order_id: OS, item_id: P1, apagar_de_vez: true }, ctxDe(b.db));
  assertEquals(b.chamadas.filter(([fn]) => fn === "os_item_alterar").length, 1);
});

Deno.test("F5 remover: rascunho nunca impresso nem enviado apaga direto; desligado, também (inerte)", async () => {
  const rascunho = banco((t) => {
    Object.assign(t.service_orders[0], { quote_status: "draft", orcamento_enviado_em: null });
    t.documento_revisoes = [];
  });
  // deno-lint-ignore no-explicit-any
  const r = await remover.execute({ service_order_id: OS, item_id: P1 }, ctxDe(rascunho.db)) as any;
  assert(!r.needs_choice, JSON.stringify(r));
  assertEquals(rascunho.chamadas.filter(([fn]) => fn === "os_item_alterar").length, 1);

  const desligado = banco((t) => { t.app_settings = []; });
  // deno-lint-ignore no-explicit-any
  const d = await remover.execute({ service_order_id: OS, item_id: P1 }, ctxDe(desligado.db)) as any;
  assert(!d.needs_choice, JSON.stringify(d));
  assertEquals(desligado.chamadas.filter(([fn]) => fn === "os_item_alterar").length, 1);
});

Deno.test("F5 remover: só a revisão emitida (impressa, nunca enviada) já conta como sinal; leitura que falha pergunta", async () => {
  const impresso = banco((t) => {
    Object.assign(t.service_orders[0], { quote_status: "draft", orcamento_enviado_em: null });
    t.documento_revisoes = [{ service_order_id: OS, tipo: "quote", revisao: 1, enviada_em: null, aprovada_em: null, assinada_em: null }];
  });
  // deno-lint-ignore no-explicit-any
  const r = await remover.execute({ service_order_id: OS, item_id: P1 }, ctxDe(impresso.db)) as any;
  assertEquals(r.needs_choice, true);
  assertStringIncludes(r.message, "O ORÇ-00140 pode já ter ido ao cliente (Rev. 1): a Rev. 1 foi emitida (impressa)");

  const falha = bancoFalso(tabelas(), { "select:documento_revisoes": "tabela fora do ar" });
  // deno-lint-ignore no-explicit-any
  const f = await remover.execute({ service_order_id: OS, item_id: P1 }, ctxDe(falha.db)) as any;
  assertEquals(f.needs_choice, true);
  assertStringIncludes(f.message, "Não consegui conferir se o cliente já viu o documento");
  assertEquals(falha.chamadas.filter(([fn]) => fn === "os_item_alterar"), []);
});

// ─── revisão independente da F5 (04/12/2026): os 7 achados ──────────────────────────────────────────────────────────

Deno.test("F5 revisão 1: depois do 'sim' o dono lê o resumo (aviso), não só '✅ … executado.'", async () => {
  const b = banco();
  await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: ["bateria"] } }, aVista(tool, b.db));
  const [p] = b.tabelas.ai_operator_pending_actions;
  const feito = await tool.execute(p.payload, ctxDe(b.db));
  // textoDoSim é o que o WhatsApp (ai-agent), o painel (ai-agent) e o conector (conector-claude) mandam depois do "sim"
  const sim = limpo(textoDoSim(p.title, feito));
  assert(sim.startsWith("✅ Cancelar item do orçamento/OS — executado. Cancelei e risquei no ORÇ-00140: Peça: Bateria 100Ah"), sim);
  assertStringIncludes(sim, "Total R$ 10.000,00 → R$ 7.000,00.");
  assertStringIncludes(sim, "Contas a receber: Saldo: R$ 9.000,00 → R$ 6.000,00.");
  assertStringIncludes(sim, "Atenção: a compra ligada a \"Bateria 100Ah\" continua aberta.");
  assertStringIncludes(sim, "Também: o cliente já recebeu o documento");
  assertStringIncludes(sim, "dá para reativar");

  // com nova assinatura e reativando
  const r = banco(undefined, { pede_nova_assinatura: true });
  await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: [C2], reativar: true } }, aVista(tool, r.db));
  const [pr] = r.tabelas.ai_operator_pending_actions;
  const simR = limpo(textoDoSim(pr.title, await tool.execute(pr.payload, ctxDe(r.db))));
  assert(simR.startsWith("✅ Reativar item do orçamento/OS — executado. Reativei no ORÇ-00140: Serviço 2 · Pintura do casco"), simR);
  assertStringIncludes(simR, "O cliente terá de assinar de novo.");
});

Deno.test("F5 revisão 2: cancelar e reativar na mesma OS não se derrubam; títulos distintos", async () => {
  const cancelar = { action_name: tool.name, payload: { service_order_id: OS, itens: [P1] } };
  const cancelarFalse = { action_name: tool.name, payload: { service_order_id: OS, itens: [S3], reativar: false } };
  const reativar = { action_name: tool.name, payload: { service_order_id: OS, itens: [C2], reativar: true } };
  const reativarDeNovo = { action_name: tool.name, payload: { service_order_id: OS, itens: ["pintura"], reativar: "true" } };
  assert(!mesmoAssunto(cancelar, reativar), "reativar não derruba o cartão de cancelar");
  assert(!mesmoAssunto(reativar, cancelar), "cancelar não derruba o cartão de reativar");
  assert(mesmoAssunto(cancelar, cancelarFalse), "reativar ausente = false: o mesmo pedido de cancelar");
  assert(mesmoAssunto(reativar, reativarDeNovo), "reativar substitui reativar");

  const b = banco();
  await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: ["bateria"] } }, aVista(tool, b.db));
  await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: [C2], reativar: true } }, aVista(tool, b.db));
  assertEquals(b.tabelas.ai_operator_pending_actions.map((p) => p.title), [TITULO_DO_CANCELAR, TITULO_DO_REATIVAR]);
  assertEquals([TITULO_DO_CANCELAR, TITULO_DO_REATIVAR], ["Cancelar item do orçamento/OS", "Reativar item do orçamento/OS"]);
});

/** A porta que pergunta "a peça já foi usada?" enquanto não houver a resposta (a forma do G11 da F2). */
function bancoQuePergunta(dica?: string) {
  const base = porta();
  const pergunta = {
    chave: "peca_usada",
    pergunta: "A OS está em andamento: a peça já foi usada?",
    opcoes: [{ valor: false, texto: "Não, a peça não foi usada" }, { valor: true, texto: "Sim, já foi usada" }],
    ...(dica ? { dica } : {}),
  };
  return bancoFalso(tabelas(), {}, {
    os_item_cancelar: (a) => {
      const r = base("cancelar")(a);
      const resp = (a.p_respostas ?? {}) as Record<string, unknown>;
      r.data = "peca_usada" in resp ? { ...r.data, hash: "hash-com-resposta" } : { ...r.data, precisa_responder: [pergunta], hash: "hash-sem-resposta" };
      return r;
    },
  });
}

Deno.test("F5 revisão 3: resposta que o banco não perguntou é descartada (a simulação vai sem ela) e o cartão diz", async () => {
  const b = banco();
  const r = await executarChamadaDeTool(
    { name: tool.name, input: { service_order_id: OS, itens: ["bateria"], respostas: { peca_usada: true, desconto: "manter_valor" } } },
    aVista(tool, b.db),
  );
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).pending, true, JSON.stringify(r.toolResult));
  for (const [, a] of simulacoes(b)) assertEquals(a.p_respostas, {}, "nenhuma simulação leva a resposta não perguntada");
  const [p] = b.tabelas.ai_operator_pending_actions;
  assertStringIncludes(limpo(p.summary), "O sistema não perguntou se a peça já foi usada, como fica o desconto: essa resposta não vale e ficou de fora.");
  assertEquals(p.payload._retrato.respostas, {});
  await tool.execute(p.payload, ctxDe(b.db));
  const [, gravou] = b.chamadas.find(([, a]) => a.p_simular === false)!;
  assertEquals(gravou.p_respostas, {}, "o execute manda as respostas do retrato, não as do modelo");
});

Deno.test("F5 revisão 3: resposta que o banco perguntou aparece no cartão em palavras de gente e vai ao retrato e ao execute", async () => {
  const b = bancoQuePergunta();
  const r = await executarChamadaDeTool(
    { name: tool.name, input: { service_order_id: OS, itens: ["bateria"], respostas: { peca_usada: false } } },
    aVista(tool, b.db),
  );
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).pending, true, JSON.stringify(r.toolResult));
  // primeiro sem respostas (o banco pergunta), depois com a perguntada
  assertEquals(simulacoes(b).map(([, a]) => a.p_respostas), [{}, { peca_usada: false }]);
  const [p] = b.tabelas.ai_operator_pending_actions;
  const resumo = limpo(p.summary);
  assertStringIncludes(resumo, "Respostas do dono:\n- A OS está em andamento: a peça já foi usada? → Não, a peça não foi usada");
  assert(!resumo.includes("peca_usada"), "a chave não aparece ao dono");
  assert(!resumo.includes("não perguntou"));
  assertEquals(p.payload._retrato.respostas, { peca_usada: false });
  assertEquals(p.payload._retrato.hash, "hash-com-resposta");
  await tool.execute(p.payload, ctxDe(b.db));
  const [, gravou] = b.chamadas.find(([, a]) => a.p_simular === false)!;
  assertEquals([gravou.p_respostas, gravou.p_conferir], [{ peca_usada: false }, "hash-com-resposta"]);

  // sem a resposta: pergunta (com a dica do banco, quando há), sem cartão
  const semResposta = bancoQuePergunta("Só \"não\" deixa cancelar.");
  const q = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: ["bateria"] } }, aVista(tool, semResposta.db));
  // deno-lint-ignore no-explicit-any
  const t = q.toolResult as any;
  assertEquals(t.needs_choice, true);
  assertStringIncludes(t.message, "(Só \"não\" deixa cancelar.)");
  assertEquals(t.perguntas[0].dica, "Só \"não\" deixa cancelar.");
  assertEquals(semResposta.tabelas.ai_operator_pending_actions, []);
});

Deno.test("F5 revisão 4: interruptor desligado (ou sem a chave) esconde a ferramenta e o bloco do prompt; ligado, mostra", async () => {
  const admin = {
    from: () => ({ select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }) }),
  };
  const params = (settings: Record<string, string>) => ({
    system: [{ type: "text" as const, text: "teste" }],
    sessionId: "s1",
    channel: "panel" as const,
    tools: [tool, remover],
    messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "oi" }] }],
    toolCtx: { sb: {}, admin, userId: "u1", userRole: "admin" as const, jwt: "", appOrigin: "", settings },
  });
  for (const settings of [{}, { item_cancelado: "off" }, { item_cancelado: " ON " }] as Array<Record<string, string>>) {
    // deno-lint-ignore no-explicit-any
    const f = await prepararFerramentasDoTurno(params(settings) as any);
    const nomes = [...f.tools.map((t) => t.name), ...Object.keys(f.alcancaveisPelaRede)];
    assert(!nomes.includes(tool.name), JSON.stringify(settings));
    assert(nomes.includes("remove_service_order_item"));
  }
  // deno-lint-ignore no-explicit-any
  const ligado = await prepararFerramentasDoTurno(params({ item_cancelado: "on" }) as any);
  assert([...ligado.tools.map((t) => t.name), ...Object.keys(ligado.alcancaveisPelaRede)].includes(tool.name));

  const prompt = (settings: Record<string, string>) =>
    buildSystemBlocks(settings, { userName: "Teste", userRole: "admin", channel: "whatsapp" }).map((b) => b.text).join("\n");
  assertEquals(prompt({}).includes("cancelar_item_do_orcamento"), false);
  assertStringIncludes(prompt({ item_cancelado: "on" }), "cancelar_item_do_orcamento");
});

Deno.test("F5 revisão 5: a Rev. citada é a do documento de agora (OS), não a do orçamento", async () => {
  const b = banco((t) => {
    Object.assign(t.service_orders[0], {
      service_order_number: "OS-00140", status: "open", quote_status: "approved", converted_to_os_at: "2026-12-02T10:00:00Z", orcamento_enviado_em: null,
    });
    t.documento_revisoes = [
      { service_order_id: OS, tipo: "quote", revisao: 3, enviada_em: "2026-12-01T12:00:00Z", aprovada_em: "2026-12-01T18:00:00Z", assinada_em: null },
      { service_order_id: OS, tipo: "service_order", revisao: 1, enviada_em: null, aprovada_em: null, assinada_em: null },
    ];
  });
  // deno-lint-ignore no-explicit-any
  const r = await remover.execute({ service_order_id: OS, item_id: P1 }, ctxDe(b.db)) as any;
  assertEquals(r.needs_choice, true, JSON.stringify(r));
  assertStringIncludes(r.message, "A OS-00140 já foi ao cliente (Rev. 1)");
  assertStringIncludes(r.message, "a Rev. 1 foi emitida (impressa)");
  assert(!r.message.includes("Rev. 3"), r.message);
});

Deno.test("F5 revisão 6: reativar por número ou ordinal pergunta (regra c-4), nunca resolve direto", async () => {
  const b = banco((t) => {
    t.service_order_itens_cancelados.push(
      { id: "cccccccc-0000-4000-8000-000000000004", service_order_id: OS, tipo: "servico", ordem_em: "2026-12-01T10:30:00Z", nome: "Revisão do gerador", quantidade: 1, total: 800, cancelado_em: "2026-11-27T15:00:00Z", motivo: null, cancelado_por: null },
      { id: "cccccccc-0000-4000-8000-000000000005", service_order_id: OS, tipo: "peca", ordem_em: "2026-12-01T09:25:00Z", nome: "Ar-condicionado do quarto", quantidade: 1, total: 4000, cancelado_em: "2026-11-27T15:00:00Z", motivo: null, cancelado_por: null },
    );
  });
  const items = await loadSoItems(b.db, OS);
  const doDois = acharParaReativar(items, "2");
  assert("resposta" in doDois, "o número sozinho não resolve direto");
  // deno-lint-ignore no-explicit-any
  const r2 = (doDois as any).resposta;
  assertEquals(r2.needs_choice, true);
  assertStringIncludes(r2.message, "\"2\" é só um número. O serviço 2 da via cancelado é \"Pintura do casco\" — é esse que é para reativar?");
  assertEquals(r2.options.map((o: { item_id: string }) => o.item_id), [C2]);

  // "o quarto": o serviço 4 cancelado E o que tem "quarto" no nome
  // deno-lint-ignore no-explicit-any
  const q = (acharParaReativar(items, "o quarto") as any).resposta;
  assertEquals(q.needs_choice, true, JSON.stringify(q));
  assertStringIncludes(q.message, "ou o que tem \"quarto\" no nome: Ar-condicionado do quarto");
  assertEquals(q.options.length, 2);

  // pela ferramenta: pergunta, sem simular nem registrar
  const r = await executarChamadaDeTool({ name: tool.name, input: { service_order_id: OS, itens: ["2"], reativar: true } }, aVista(tool, b.db));
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).needs_choice, true);
  assertEquals(simulacoes(b), []);
  assertEquals(b.tabelas.ai_operator_pending_actions, []);
});

Deno.test("F5 revisão 7: a descrição do editar segue a fronteira (recusou = cancelar; cortesia = preço 0), sem 'remova o item'", () => {
  const editar = serviceOrderTools.find((t) => t.name === "edit_service_order_item")!;
  assert(!editar.description.includes("remova o item"), editar.description);
  assertStringIncludes(editar.description, "o cliente recusou → cancelar_item_do_orcamento");
  assertStringIncludes(editar.description, "cortesia (sai de graça, mas aparece) → unit_price 0");
  assertStringIncludes(editar.description, "lançado errado → remove_service_order_item");
});

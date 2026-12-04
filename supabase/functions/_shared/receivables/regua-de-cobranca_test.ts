// A RÉGUA DE COBRANÇA (dono, 02/12/2026: "OK nos 9 textos e no plano ajustado, pode construir"). O que se protege:
//   · os 9 textos EXATOS aprovados (3 versões por tom; tom natural, sem assinatura), com o valor, a OS, o vencimento e o Pix;
//   · o ritmo "3 por dia" (21h35): 9h, 13h, 17h em dia útil, o tom subindo dentro do dia, 3 horas de intervalo;
//   · as datas: D+1, D+3, D+7 do vencimento, fim de semana no próximo dia útil, nunca dois passos no mesmo dia;
//   · a versão: a menos usada (clientes diferentes recebem estruturas diferentes);
//   · o cartão: os passos que já passaram não vão; a cobrança à mão informada vira o "desde"; as travas recusam;
//   · a rodada: manda o passo do dia uma vez, 1 mensagem por dia, para sozinha (pagou, respondeu, parcial, Extrato,
//     prometeu), avisa o dono de cada envio e parada, vira "ligar" depois do último; dry não grava nem manda;
//   · a tool: risco alto, nunca autônoma, o "sim" grava a régua com as MESMAS versões do cartão;
//   · a lista "a cobrar": o bloco "Régua de cobrança".
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bancoFalso, type Linha } from "./lembrete-de-vencimento-banco_test.ts";
import {
  cartaoDaRegua, datasDaRegua, decidirParada, escolherVersoes, horariosDe3PorDia, type LinhaDaRegua, linhasDaReguaNaLista, montarRegua,
  ORDEM_3_POR_DIA, type PassoDaRegua, type ReguaMontada, reguaRecusada, relogioDaRegua, rodarReguas, trocarSaudacao, VERSOES,
} from "./regua-de-cobranca.ts";
import { listaACobrar, mensagemACobrar } from "./a-cobrar.ts";
import { toolsByName } from "../ai/tools/index.ts";
import { executarChamadaDeTool, tituloDaAcao } from "../ai/agent.ts";
import { NEVER_AUTONOMOUS } from "../ai/autonomy-policy.ts";
import { PERFIL_ADMIN, PERFIL_OPERACAO, SO_PELA_REDE } from "../ai/perfil-operacao.ts";

const CLI = "11111111-1111-4111-8111-111111111136";
const CONTA = "22222222-2222-4222-8222-222222222136";
const OS = "33333333-3333-4333-8333-333333333136";
const FONE = "5547988880136";
// quinta, 03/12/2026, 10h40 em Brasília
const QUINTA = new Date("2026-12-03T13:40:00Z");
relogioDaRegua.agora = () => QUINTA;

const DADOS = { nome: "Jorge", valor: 8085.32, descricao: "OS-00136", vencimento: "2026-11-28", pix: "50057049000159", empresa: "HBR Marine & RV Systems" };

function banco(extra: Record<string, Linha[]> = {}) {
  return bancoFalso({
    clients: [{ id: CLI, name: "Jorge Girardon", display_name: null, whatsapp: "(47) 98888-0136", phone: null, opt_out_whatsapp: false, generico: false }],
    receivables: [{ id: CONTA, client_id: CLI, service_order_id: OS, description: "Saldo", due_date: "2026-11-28", balance_amount: 8085.32, is_deposit: false, status: "partially_paid" }],
    service_orders: [{ id: OS, service_order_number: "OS-00136" }],
    app_settings: [
      { key: "company_name", value: "HBR Marine & RV Systems" }, { key: "collection_min_amount", value: "200" },
      { key: "pix_key", value: "50057049000159" },
    ],
    finance_review_queue: [],
    cobranca_reguas: [],
    whatsapp_messages: [],
    whatsapp_send_queue: [],
    collections: [],
    collection_contacts: [],
    ...extra,
  });
}

// ── os textos ────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("os 9 textos são EXATAMENTE os aprovados em 02/12/2026 (tom natural, sem assinatura nem negrito)", () => {
  const t = (passo: 1 | 2 | 3, v: string) => VERSOES[passo][v](DADOS);
  assertEquals(t(1, "1a"),
    "Oi Jorge, tudo bem? Passando só pra lembrar do pagamento da OS-00136, de R$ 8.085,32, que venceu dia 28/11. Se for mais prático, dá pra fazer por Pix: a chave é 50057049000159. Se já pagou, desconsidera, tá?");
  assertEquals(t(1, "1b"),
    "Bom dia, Jorge! Tudo certo por aí? Só um lembrete rápido: ficou em aberto o pagamento da OS-00136 (R$ 8.085,32), com vencimento em 28/11. Pelo Pix é só usar a chave 50057049000159. Qualquer coisa, me chama.");
  assertEquals(t(1, "1c"),
    "Oi Jorge! Conferindo aqui os pagamentos, vi que o da OS-00136 (R$ 8.085,32, vencido em 28/11) ainda não entrou. Se quiser pagar por Pix, a chave é 50057049000159. Se já fez, me avisa que eu confiro.");
  assertEquals(t(2, "2a"),
    "Oi Jorge, tudo bem? Voltando aqui sobre o pagamento da OS-00136, de R$ 8.085,32, que venceu dia 28/11. Você consegue me dizer uma previsão de quando vai conseguir pagar?");
  assertEquals(t(2, "2b"),
    "Bom dia, Jorge! Ainda está em aberto aqui o valor da OS-00136 (R$ 8.085,32, venceu em 28/11). Me passa uma data que fica boa pra você, que eu deixo anotado.");
  assertEquals(t(2, "2c"),
    "Oi Jorge! Sobre a OS-00136: o pagamento de R$ 8.085,32 (vencido em 28/11) ainda não entrou. Tem alguma previsão? Se tiver qualquer dúvida sobre o valor, me fala.");
  assertEquals(t(3, "3a"),
    "Jorge, preciso de um retorno seu sobre o saldo em aberto da OS-00136 (R$ 8.085,32, vencido em 28/11). Se precisar, a gente ajusta a forma de pagamento: dá pra fazer no cartão de crédito, à vista ou parcelado, ou no boleto. É só me avisar que eu te mando o link ou os boletos por aqui.");
  assertEquals(t(3, "3b"),
    "Bom dia, Jorge. Ainda não tive retorno sobre o saldo da OS-00136, de R$ 8.085,32, vencido em 28/11. Se ficar melhor pra você, podemos fazer no cartão de crédito (à vista ou parcelado) ou no boleto. Me diz qual prefere que eu te envio por aqui.");
  assertEquals(t(3, "3c"),
    "Oi Jorge, tudo bem? Preciso muito de uma posição sua sobre o valor em aberto da OS-00136 (R$ 8.085,32, desde 28/11). Se o problema for a forma de pagamento, a gente resolve: cartão de crédito, à vista ou parcelado, ou boleto. Me responde aqui que eu já te mando o link ou os boletos.");
  assertEquals(Object.values(VERSOES).map((v) => Object.keys(v).length), [3, 3, 3]);
  for (const v of Object.values(VERSOES)) {
    for (const f of Object.values(v)) {
      const x = f(DADOS);
      assert(!x.includes("*") && !x.includes("HBR"), `sem negrito nem assinatura: ${x}`);
    }
  }
});

Deno.test("saudação: 'Bom dia' vira 'Boa tarde' da tarde em diante, só no começo", () => {
  const b = VERSOES[3]["3b"](DADOS);
  assertEquals(trocarSaudacao(b, 10), b);
  assert(trocarSaudacao(b, 15).startsWith("Boa tarde, Jorge."));
  assertEquals(trocarSaudacao(VERSOES[3]["3a"](DADOS), 15), VERSOES[3]["3a"](DADOS));
  assert(trocarSaudacao(b, 18).startsWith("Boa noite, Jorge."));
});

Deno.test("datas: Jorge (venceu sáb 28/11) = seg 30/11, ter 01/12, seg 07/12; sexta empurra o D+3 para não cair no mesmo dia", () => {
  assertEquals(datasDaRegua("2026-11-28"), ["2026-11-30", "2026-12-01", "2026-12-07"]);
  // venceu sex 04/12: D+1 sáb → seg 07; D+3 seg 07 → mesmo dia → ter 08; D+7 sex 11
  assertEquals(datasDaRegua("2026-12-04"), ["2026-12-07", "2026-12-08", "2026-12-11"]);
  assertEquals(datasDaRegua("2026-12-01"), ["2026-12-02", "2026-12-04", "2026-12-08"]);
});

Deno.test("versão: a menos usada; sem uso, o cliente decide (dois clientes não começam todos iguais)", () => {
  const usos = new Map([["3a", 4], ["3b", 1], ["3c", 3], ["1a", 0], ["1b", 2], ["1c", 2]]);
  const v = escolherVersoes(usos, CLI);
  assertEquals([v[1], v[3]], ["1a", "3b"]);
  const primeiras = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((x) => escolherVersoes(new Map(), `cliente-${x}`)[1]));
  assert(primeiras.size >= 2, "sem uso, a escolha varia com o cliente");
});

// ── o cartão ─────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("Jorge em 03/12 com a cobrança à mão de 01/12 15:56: só o passo 3 (seg 07/12) vai; o cartão mostra o texto", async () => {
  const db = banco();
  const r = await montarRegua(db, db, { cliente: "Jorge Girardon", cobrado_a_mao_em: "2026-12-01 15:56" });
  assert(!reguaRecusada(r), JSON.stringify(r));
  const m = r as ReguaMontada;
  assertEquals([m.valor, m.vencimento, m.descricao, m.telefone, m.cobradoAMaoEm], [8085.32, "2026-11-28", "OS-00136", FONE, "2026-12-01T18:56:00.000Z"]);
  assertEquals(m.passos.map((x) => `${x.passo}:${x.data}:${x.estado}`), ["1:2026-11-30:pulado", "2:2026-12-01:pulado", "3:2026-12-07:pendente"]);
  assertEquals(m.passos[2].texto, VERSOES[3][m.passos[2].versao](DADOS));
  const c = cartaoDaRegua(m);
  assertStringIncludes(c, "Régua de cobrança para *Jorge Girardon*");
  assertStringIncludes(c, "Vencido: *R$ 8.085,32* (OS-00136, venceu sáb 28/11)");
  assertStringIncludes(c, "• D+1 seg 30/11 — já passou, não vai");
  assertStringIncludes(c, "• D+3 ter 01/12 — já passou, não vai");
  assertStringIncludes(c, `• D+7 seg 07/12 — vai às 10h40:\n${m.passos[2].texto}`);
  assertStringIncludes(c, "depois da sua cobrança de 01/12 15:56");
  assertStringIncludes(cartaoDaRegua(m, { teste: true }), "Modo de teste ligado");
});

Deno.test("travas: respondeu depois da cobrança à mão, régua já ligada, Extrato, os 3 passos passaram, sem Pix no passo 1, sem vencido", async () => {
  const recusa = async (db: unknown, args: Record<string, unknown> = { cliente: "jorge" }) => {
    const r = await montarRegua(db, db, args);
    assert(reguaRecusada(r), JSON.stringify(r));
    return (r as { error: string }).error;
  };
  const comCobranca = { cliente: "jorge", cobrado_a_mao_em: "2026-12-01 15:56" };
  assertStringIncludes(await recusa(banco({ whatsapp_messages: [{ direction: "inbound", phone_normalized: FONE, created_at: "2026-12-02T12:00:00Z" }] }), comCobranca),
    "já mandou 1 mensagem depois da sua cobrança de 01/12 15:56");
  // a mensagem de ANTES da cobrança à mão não conta
  const dbAntes = banco({ whatsapp_messages: [{ direction: "inbound", phone_normalized: FONE, created_at: "2026-11-27T12:00:00Z" }] });
  const antes = await montarRegua(dbAntes, dbAntes, comCobranca);
  assert(!reguaRecusada(antes), JSON.stringify(antes));
  assertStringIncludes(await recusa(banco({ cobranca_reguas: [{ id: "r1", client_id: CLI, status: "ativa", passos: [{ passo: 3, data: "2026-12-07", estado: "pendente" }] }] })),
    "já tem régua ligada (próximo passo seg 07/12)");
  assertStringIncludes(await recusa(banco({
    finance_review_queue: [{ status: "pending", kind: "create_receivable", suggested_client_id: CLI, suggested_amount: 500, suggested_date: "2026-12-02", title: "Pix", vinculo_sugerido: null }],
  })), "entrada esperando no Extrato");
  const tarde = new Date("2026-12-08T13:40:00Z");
  relogioDaRegua.agora = () => tarde;
  try {
    assertStringIncludes(await recusa(banco()), "Os 3 passos de Jorge Girardon já passaram (venceu em 28/11; o D+7 foi seg 07/12)");
  } finally {
    relogioDaRegua.agora = () => QUINTA;
  }
  const recente = { receivables: [{ id: CONTA, client_id: CLI, service_order_id: OS, description: "Saldo", due_date: "2026-12-02", balance_amount: 900, is_deposit: false, status: "pending" }] };
  assertStringIncludes(await recusa(banco({ ...recente, app_settings: [{ key: "company_name", value: "HBR" }] })), "Não há chave Pix");
  const ok = await montarRegua(banco(recente), banco(recente), { cliente: "jorge" });
  assert(!reguaRecusada(ok), JSON.stringify(ok));
  assertEquals((ok as ReguaMontada).passos.map((x) => x.estado), ["pendente", "pendente", "pendente"]);
  assertStringIncludes(await recusa(banco({ receivables: [] })), "não tem conta vencida em aberto");
  assertStringIncludes(await recusa(banco(), { cliente: "Fulano Inexistente" }), "Não achei o cliente");
});

// ── a tool ───────────────────────────────────────────────────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
const contexto = (db: any) => ({ sb: db, admin: db, userId: "dono-1", userRole: "admin" as const, jwt: "", appOrigin: "", settings: {} });
// deno-lint-ignore no-explicit-any
const amb = (ctx: any) => ({ toolsByName, alcancaveisPelaRede: {}, toolCtx: ctx, sessionId: "s1", channel: "whatsapp" as const });

Deno.test("registradas: ligar é risco alto e nunca autônoma; parar é médio e fica na rede; só admin e financeiro", () => {
  const ligar = toolsByName["ligar_regua_de_cobranca"];
  const parar = toolsByName["parar_regua_de_cobranca"];
  assert(ligar && parar);
  assertEquals([ligar.risk, ligar.roles, parar.risk, parar.roles], ["high", ["admin", "financial"], "medium", ["admin", "financial"]]);
  assert(NEVER_AUTONOMOUS.has("ligar_regua_de_cobranca"));
  assert(SO_PELA_REDE.has("parar_regua_de_cobranca") && !SO_PELA_REDE.has("ligar_regua_de_cobranca"));
  assert(!PERFIL_OPERACAO.has("ligar_regua_de_cobranca") && !PERFIL_ADMIN.has("ligar_regua_de_cobranca"));
  assertEquals(tituloDaAcao("ligar_regua_de_cobranca"), "Ligar a régua de cobrança (WhatsApp)");
});

Deno.test("pedido → cartão e retrato; o 'sim' grava a régua com as mesmas versões; de novo = já ligada; parar encerra", async () => {
  const db = banco();
  const r = await executarChamadaDeTool({ name: "ligar_regua_de_cobranca", input: { cliente: "Jorge Girardon", cobrado_a_mao_em: "2026-12-01 15:56" } }, amb(contexto(db)));
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).pending, true, JSON.stringify(r.toolResult));
  // deno-lint-ignore no-explicit-any
  const p = db.chamadas.insert.filter(([t]: [string]) => t === "ai_operator_pending_actions").map(([, v]: [string, Linha]) => v).at(-1);
  assertStringIncludes(p.summary, "• D+7 seg 07/12 — vai às 10h40:");
  const versao = p.payload._retrato.versoes["3"];
  // outra régua aprovada no meio do caminho mudaria a "menos usada": o "sim" manda a do cartão
  db.tabelas.cobranca_reguas.push({ id: "outra", client_id: "x", status: "concluida", aprovado_em: "2026-12-03T13:00:00Z", passos: [{ passo: 3, versao, estado: "enviado" }, { passo: 3, versao, estado: "enviado" }] });
  // deno-lint-ignore no-explicit-any
  const ok = await toolsByName["ligar_regua_de_cobranca"].execute(p.payload, contexto(db)) as any;
  assertEquals(ok.ok, true, JSON.stringify(ok));
  assertStringIncludes(ok.message, "Régua ligada para Jorge Girardon (R$ 8.085,32). Próximo passo: seg 07/12, às 10h40.");
  const gravada = db.tabelas.cobranca_reguas.find((x: Linha) => x.client_id === CLI);
  assertEquals([gravada.status, gravada.valor, gravada.desde, gravada.cobrado_a_mao_em, gravada.passos[2].versao], ["ativa", 8085.32, "2026-12-01T18:56:00.000Z", "2026-12-01T18:56:00.000Z", versao]);
  // deno-lint-ignore no-explicit-any
  const de_novo = await toolsByName["ligar_regua_de_cobranca"].execute(p.payload, contexto(db)) as any;
  assertStringIncludes(de_novo.error, "já tem régua ligada");
  // deno-lint-ignore no-explicit-any
  const parou = await toolsByName["parar_regua_de_cobranca"].execute({ cliente: "Jorge" }, contexto(db)) as any;
  assertEquals(parou.ok, true, JSON.stringify(parou));
  assertEquals([gravada.status, gravada.motivo], ["parada", "parada por você"]);
});

// ── a rodada ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const SEGUNDA = new Date("2026-12-07T13:40:00Z"); // seg 07/12, 10h40
const DONO = { phone: "5547999990000" };

function reguaDoJorge(extra: Partial<LinhaDaRegua> = {}): LinhaDaRegua {
  return {
    id: "regua-1", client_id: CLI, status: "ativa", nome: "Jorge Girardon", telefone: FONE, descricao: "OS-00136", vencimento: "2026-11-28",
    valor: 8085.32, contas: [{ id: CONTA, saldo: 8085.32, vencimento: "2026-11-28" }],
    passos: [
      { passo: 1, data: "2026-11-30", versao: "1a", texto: "x", estado: "pulado" },
      { passo: 2, data: "2026-12-01", versao: "2a", texto: "x", estado: "pulado" },
      { passo: 3, data: "2026-12-07", versao: "3b", texto: VERSOES[3]["3b"](DADOS), estado: "pendente" },
    ],
    desde: "2026-12-01T18:56:00.000Z", ligar_em: null, motivo: null, encerrada_em: null, aprovado_em: "2026-12-03T13:40:00.000Z",
    ...extra,
  };
}

async function comFetch<T>(f: (enviados: Linha[]) => Promise<T>, resposta: { status: number; corpo: unknown } = { status: 200, corpo: { success: true } }): Promise<T> {
  const original = globalThis.fetch;
  const enviados: Linha[] = [];
  globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
    enviados.push(JSON.parse(String(init?.body ?? "{}")));
    return Promise.resolve(new Response(JSON.stringify(resposta.corpo), { status: resposta.status }));
  }) as typeof fetch;
  try {
    return await f(enviados);
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("rodada: manda o passo 3 do Jorge na seg 07/12 uma vez, vira 'ligar' (ter 08/12) e avisa o dono", async () => {
  const db = banco({ cobranca_reguas: [reguaDoJorge()] });
  await comFetch(async (enviados) => {
    const r = await rodarReguas(db, { agora: SEGUNDA, hoje: "2026-12-07", settings: {}, dono: DONO });
    assertEquals([r.enviados.length, r.paradas.length, r.erros], [1, 0, []]);
    assertEquals([enviados.length, enviados[0].phone, enviados[0].dedupe_key, enviados[0].context], [1, FONE, "regua:regua-1:3", "regua_cobranca"]);
    assertEquals(enviados[0].message, VERSOES[3]["3b"](DADOS));
    assertEquals("origem" in enviados[0], false, "sem origem = automático do sistema (janela, opt-out, chave)");
    const l = db.tabelas.cobranca_reguas[0];
    assertEquals([l.status, l.ligar_em, l.passos[2].estado], ["ligar", "2026-12-08", "enviado"]);
    const aviso = db.chamadas.insert.filter(([t]: [string]) => t === "whatsapp_send_queue").map(([, v]: [string, Linha]) => v)[0];
    assertEquals([aviso.phone_normalized, aviso.source, aviso.dedupe_key], [DONO.phone, "regua_cobranca", "regua_enviou:regua-1:3"]);
    assertStringIncludes(aviso.message, "📨 Régua de cobrança: enviei a *Jorge Girardon* o passo 3/3 (R$ 8.085,32 — OS-00136, venceu 28/11). Se ele não pagar nem responder, entra em \"ligar\" na lista de ter 08/12.");
    // a segunda rodada do dia não manda de novo
    const r2 = await rodarReguas(db, { agora: new Date("2026-12-07T18:40:00Z"), hoje: "2026-12-07", settings: {}, dono: DONO });
    assertEquals([r2.enviados.length, enviados.length], [0, 1]);
  });
});

Deno.test("rodada: 1 por dia (mensagem nossa hoje, até à mão) adia; na tarde vira 'Boa tarde'; dry não grava; teste vai com ':teste'", async () => {
  const hojeJa = banco({ cobranca_reguas: [reguaDoJorge()], whatsapp_messages: [{ direction: "outbound", phone_normalized: FONE, created_at: "2026-12-07T12:10:00Z" }] });
  await comFetch(async (enviados) => {
    const r = await rodarReguas(hojeJa, { agora: SEGUNDA, hoje: "2026-12-07", settings: {}, dono: DONO });
    assertEquals([r.enviados.length, r.adiados.length, enviados.length], [0, 1, 0]);
    assertStringIncludes(r.adiados[0].motivo, "1 por dia");
    const dry = banco({ cobranca_reguas: [reguaDoJorge()] });
    const d = await rodarReguas(dry, { agora: new Date("2026-12-07T18:40:00Z"), hoje: "2026-12-07", settings: {}, dono: DONO, dry: true });
    assert(d.sairia[0].texto.startsWith("Boa tarde, Jorge."), d.sairia[0].texto);
    assertEquals([dry.chamadas.update.length, dry.chamadas.insert.length, enviados.length], [0, 0, 0]);
    const teste = banco({ cobranca_reguas: [reguaDoJorge()] });
    await rodarReguas(teste, { agora: SEGUNDA, hoje: "2026-12-07", settings: { wa_test_mode: "true", wa_test_number: "5547900000000" }, dono: DONO });
    assertEquals(enviados.at(-1)?.dedupe_key, "regua:regua-1:3:teste");
    const aviso = teste.chamadas.insert.filter(([t]: [string]) => t === "whatsapp_send_queue").map(([, v]: [string, Linha]) => v)[0];
    assertStringIncludes(aviso.message, "Modo de teste: foi para o número de TESTE");
  });
});

Deno.test("rodada: recusa do envio (fora do horário/opt-out no whatsapp-send) adia sem marcar; erro vai em erros", async () => {
  const db = banco({ cobranca_reguas: [reguaDoJorge()] });
  await comFetch(async () => {
    const r = await rodarReguas(db, { agora: SEGUNDA, hoje: "2026-12-07", settings: {}, dono: DONO });
    assertEquals([r.enviados.length, r.adiados.length, db.tabelas.cobranca_reguas[0].passos[2].estado], [0, 1, "pendente"]);
  }, { status: 422, corpo: { error: "fora do horário", recusado: true } });
  await comFetch(async () => {
    const r = await rodarReguas(db, { agora: SEGUNDA, hoje: "2026-12-07", settings: {}, dono: DONO });
    assertEquals(r.erros.length, 1);
    assertStringIncludes(r.erros[0], "o envio falhou");
  }, { status: 500, corpo: { error: "provedor fora" } });
});

Deno.test("rodada: para sozinha — respondeu, pagou, parcial, Extrato, prometeu — e avisa o dono uma vez", async () => {
  const caso = async (extra: Record<string, Linha[]>, status: string, trecho: string) => {
    const db = banco({ cobranca_reguas: [reguaDoJorge()], ...extra });
    await comFetch(async (enviados) => {
      const r = await rodarReguas(db, { agora: SEGUNDA, hoje: "2026-12-07", settings: {}, dono: DONO });
      assertEquals([r.paradas.length, enviados.length], [1, 0], JSON.stringify(r));
      const l = db.tabelas.cobranca_reguas[0];
      assertEquals(l.status, status);
      assertStringIncludes(l.motivo, trecho);
      const aviso = db.chamadas.insert.filter(([t]: [string]) => t === "whatsapp_send_queue").map(([, v]: [string, Linha]) => v)[0];
      assertEquals(aviso.dedupe_key, "regua_parou:regua-1");
    });
  };
  await caso({ whatsapp_messages: [{ direction: "inbound", phone_normalized: FONE, created_at: "2026-12-04T14:00:00Z" }] }, "parada", "ele respondeu no WhatsApp (04/12 11:00)");
  await caso({ receivables: [{ id: CONTA, client_id: CLI, status: "paid", balance_amount: 0 }] }, "concluida", "a conta foi paga");
  await caso({ receivables: [{ id: CONTA, client_id: CLI, status: "partially_paid", balance_amount: 7000 }] }, "parada", "o saldo mudou (era R$ 8.085,32, agora R$ 7.000,00)");
  await caso({
    finance_review_queue: [{ status: "pending", kind: "create_receivable", suggested_client_id: CLI, suggested_amount: 8085.32, suggested_date: "2026-12-05", title: "Pix", vinculo_sugerido: null }],
  }, "parada", "entrou dinheiro dele no Extrato");
  await caso({
    collections: [{ id: "c1", client_id: CLI }],
    collection_contacts: [{ collection_id: "c1", contact_type: "payment_promised", promised_date: "2026-12-10", created_at: "2026-12-04T12:00:00Z" }],
  }, "parada", "ele prometeu pagar em 10/12");
});

Deno.test("decidirParada: conta cancelada para; tudo igual segue", () => {
  const e = { contas: [{ id: CONTA, status: "partially_paid", saldo: 8085.32 }], respostas: { n: 0, ultima: null }, promessa: null, esperando: [], cliente: { optOut: false, telefone: FONE } };
  assertEquals(decidirParada(reguaDoJorge(), e), null);
  assertEquals(decidirParada(reguaDoJorge(), { ...e, contas: [{ id: CONTA, status: "cancelled", saldo: 8085.32 }] })?.status, "parada");
  assertStringIncludes(decidirParada(reguaDoJorge(), { ...e, cliente: { optOut: true, telefone: FONE } })!.motivo, "opt-out");
});

// ── a lista "a cobrar" ───────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("lista: 'Ligar' no dia, a ligada com o próximo passo e a que parou ontem; o bloco sai mesmo sem vencido", () => {
  const enviado = { passo: 3 as const, data: "2026-12-07", versao: "3b", texto: "x", estado: "enviado" as const, enviado_em: "2026-12-07T13:40:00Z" };
  const linhas = linhasDaReguaNaLista([
    reguaDoJorge({ status: "ligar", ligar_em: "2026-12-08", passos: [...reguaDoJorge().passos.slice(0, 2), enviado] }),
    reguaDoJorge({ id: "r2", nome: "Ana Souza", valor: 900 }),
    reguaDoJorge({ id: "r3", nome: "Beto Lima", status: "parada", motivo: "ele respondeu no WhatsApp (07/12 11:00). Veja a conversa", encerrada_em: "2026-12-07T14:00:00Z" }),
  ], "2026-12-08");
  assertEquals(linhas, [
    "• *Ligar:* Jorge Girardon — R$ 8.085,32; a régua terminou sem resposta (último envio 07/12)",
    "• Ana Souza — R$ 900,00; ligada; próximo: passo 3/3 seg 07/12",
    "• Beto Lima — parou 07/12: ele respondeu no WhatsApp (07/12 11:00)",
  ]);
  const msg = mensagemACobrar(listaACobrar([], [], [], "2026-12-08", linhas));
  assert(msg);
  assertStringIncludes(msg!, "*Régua de cobrança:*\n• *Ligar:* Jorge Girardon");
  assertEquals(mensagemACobrar(listaACobrar([], [], [], "2026-12-08")), null);
});

// ── o ritmo "3 por dia" (dono, 02/12/2026, 21h28/21h35) ────────────────────────────────────────────────────────────

// quarta, 02/12/2026, 21h40 em Brasília (o dono liga a régua à noite)
const QUARTA_NOITE = new Date("2026-12-03T00:40:00Z");

Deno.test("3 por dia: ligada qua 21h40 → qui, sex e seg às 9h, 13h e 17h; ligada qui 10h → começa às 13h e acaba ter 9h", () => {
  assertEquals(horariosDe3PorDia(QUARTA_NOITE).map((h) => `${h.data} ${h.hora}`), [
    "2026-12-03 09:00", "2026-12-03 13:00", "2026-12-03 17:00",
    "2026-12-04 09:00", "2026-12-04 13:00", "2026-12-04 17:00",
    "2026-12-07 09:00", "2026-12-07 13:00", "2026-12-07 17:00",
  ]);
  const h = horariosDe3PorDia(new Date("2026-12-03T13:00:00Z")).map((x) => `${x.data} ${x.hora}`);
  assertEquals([h[0], h.length, h[8]], ["2026-12-03 13:00", 9, "2026-12-08 09:00"]);
  // exatamente às 9h00 o horário das 9h já passou
  assertEquals(horariosDe3PorDia(new Date("2026-12-03T12:00:00Z"))[0], { data: "2026-12-03", hora: "13:00" });
});

Deno.test("3 por dia: o cartão do Jorge tem as 9 mensagens na ordem aprovada (tom sobe no dia), com dia, hora e texto", async () => {
  relogioDaRegua.agora = () => QUARTA_NOITE;
  try {
    const db = banco();
    const r = await montarRegua(db, db, { cliente: "Jorge Girardon", cobrado_a_mao_em: "2026-12-02 10:59", ritmo: "3_por_dia" });
    assert(!reguaRecusada(r), JSON.stringify(r));
    const m = r as ReguaMontada;
    assertEquals(m.ritmo, "3_por_dia");
    assertEquals(m.passos.map((x) => x.versao), [...ORDEM_3_POR_DIA]);
    assertEquals(m.passos.map((x) => x.estado), Array(9).fill("pendente"));
    assertEquals(m.passos[4].texto, VERSOES[2]["2b"](DADOS));
    const c = cartaoDaRegua(m);
    assertStringIncludes(c, "Ritmo: 3 mensagens por dia útil (9h, 13h e 17h), 9 no total; com 3 horas de intervalo");
    assertStringIncludes(c, `• qui 03/12 9h:\n${VERSOES[1]["1a"](DADOS)}`);
    assertStringIncludes(c, `• qui 03/12 17h:\n${VERSOES[3]["3a"](DADOS)}`);
    assertStringIncludes(c, `• seg 07/12 17h:\n${VERSOES[3]["3c"](DADOS)}`);
    assertStringIncludes(c, "depois da sua cobrança de 02/12 10:59");
    assertStringIncludes(c, "depois da última mensagem: entra em \"ligar\"");
    assert(!c.includes("D+1"), "sem os passos D+n");
    const ruim = await montarRegua(db, db, { cliente: "Jorge Girardon", ritmo: "5 por dia" });
    assertStringIncludes((ruim as { error: string }).error, "Ritmo da régua desconhecido");
  } finally {
    relogioDaRegua.agora = () => QUINTA;
  }
});

Deno.test("3 por dia: pedido → 'sim' grava ritmo e horários; a confirmação diz a primeira (qui 03/12, às 9h)", async () => {
  relogioDaRegua.agora = () => QUARTA_NOITE;
  try {
    const db = banco();
    const r = await executarChamadaDeTool({ name: "ligar_regua_de_cobranca", input: { cliente: "Jorge Girardon", cobrado_a_mao_em: "2026-12-02 10:59", ritmo: "3_por_dia" } }, amb(contexto(db)));
    // deno-lint-ignore no-explicit-any
    assertEquals((r.toolResult as any).pending, true, JSON.stringify(r.toolResult));
    // deno-lint-ignore no-explicit-any
    const p = db.chamadas.insert.filter(([t]: [string]) => t === "ai_operator_pending_actions").map(([, v]: [string, Linha]) => v).at(-1);
    assertStringIncludes(p.summary, "• qui 03/12 9h:");
    // deno-lint-ignore no-explicit-any
    const ok = await toolsByName["ligar_regua_de_cobranca"].execute(p.payload, contexto(db)) as any;
    assertEquals(ok.ok, true, JSON.stringify(ok));
    assertStringIncludes(ok.message, "Régua ligada para Jorge Girardon (R$ 8.085,32). Primeira mensagem: qui 03/12, às 9h. Te aviso a cada envio.");
    const g = db.tabelas.cobranca_reguas.find((x: Linha) => x.client_id === CLI);
    assertEquals([g.ritmo, g.passos.length, g.passos[0].hora, g.passos[8].data, g.passos[8].hora], ["3_por_dia", 9, "09:00", "2026-12-07", "17:00"]);
  } finally {
    relogioDaRegua.agora = () => QUINTA;
  }
});

function reguaDe3PorDia(extra: Partial<LinhaDaRegua> = {}): LinhaDaRegua {
  const horarios = horariosDe3PorDia(QUARTA_NOITE);
  const passos: PassoDaRegua[] = ORDEM_3_POR_DIA.map((v, i) => ({
    passo: i + 1, data: horarios[i].data, hora: horarios[i].hora, versao: v, texto: VERSOES[Number(v[0]) as 1 | 2 | 3][v](DADOS), estado: "pendente",
  }));
  return reguaDoJorge({ ritmo: "3_por_dia", passos, desde: "2026-12-02T13:59:00.000Z", aprovado_em: "2026-12-03T00:40:00.000Z", ...extra });
}

const rodada = (db: unknown, iso: string, o: { so?: boolean; dry?: boolean } = {}) =>
  rodarReguas(db, { agora: new Date(iso), hoje: iso.slice(0, 10), settings: {}, dono: DONO, soComHorario: o.so, dry: o.dry });

Deno.test("3 por dia: 8h50 nada; 9h manda a 1/9 (Pix) e avisa; 10h40 não repete; 13h manda a 2/9; 17h a 3/9", async () => {
  const db = banco({ cobranca_reguas: [reguaDe3PorDia()] });
  await comFetch(async (enviados) => {
    assertEquals((await rodada(db, "2026-12-03T11:50:00Z", { so: true })).enviados.length, 0);
    const r9 = await rodada(db, "2026-12-03T12:00:00Z", { so: true });
    assertEquals([r9.enviados.length, r9.erros], [1, []]);
    assertEquals([enviados[0].message, enviados[0].dedupe_key], [VERSOES[1]["1a"](DADOS), "regua:regua-1:1"]);
    const aviso = db.chamadas.insert.filter(([t]: [string]) => t === "whatsapp_send_queue").map(([, v]: [string, Linha]) => v)[0];
    assertStringIncludes(aviso.message, "📨 Régua de cobrança: enviei a *Jorge Girardon* a mensagem 1/9 (R$ 8.085,32 — OS-00136, venceu 28/11). Próxima: qui 03/12 13h.");
    // a mensagem das 9h fica registrada como saída (o whatsapp-send grava; aqui, à mão)
    db.tabelas.whatsapp_messages.push({ direction: "outbound", phone_normalized: FONE, created_at: "2026-12-03T12:00:05Z" });
    assertEquals((await rodada(db, "2026-12-03T13:40:00Z")).enviados.length, 0, "10h40: a das 13h ainda não está na hora");
    const r13 = await rodada(db, "2026-12-03T16:00:00Z", { so: true });
    assertEquals([r13.enviados.length, enviados.at(-1)?.message], [1, VERSOES[2]["2a"](DADOS)]);
    db.tabelas.whatsapp_messages.push({ direction: "outbound", phone_normalized: FONE, created_at: "2026-12-03T16:00:05Z" });
    await rodada(db, "2026-12-03T20:00:00Z", { so: true });
    assertEquals(enviados.at(-1)?.message, VERSOES[3]["3a"](DADOS));
    assertEquals(db.tabelas.cobranca_reguas[0].passos.map((x: PassoDaRegua) => x.estado).slice(0, 4), ["enviado", "enviado", "enviado", "pendente"]);
  });
});

Deno.test("3 por dia: mensagem nossa nas últimas 3 horas (até à mão) adia para o horário seguinte; sex 13h sai com Boa tarde", async () => {
  const db = banco({ cobranca_reguas: [reguaDe3PorDia()], whatsapp_messages: [{ direction: "outbound", phone_normalized: FONE, created_at: "2026-12-03T10:30:00Z" }] });
  await comFetch(async (enviados) => {
    const r = await rodada(db, "2026-12-03T12:00:00Z", { so: true });
    assertEquals([r.enviados.length, r.adiados.length, enviados.length], [0, 1, 0]);
    assertStringIncludes(r.adiados[0].motivo, "últimas 3 horas");
    // às 13h vai a 1/9 (a da manhã), na mesma ordem
    await rodada(db, "2026-12-03T16:00:00Z", { so: true });
    assertEquals(enviados.at(-1)?.message, VERSOES[1]["1a"](DADOS));
  });
  const sexta = reguaDe3PorDia();
  sexta.passos = sexta.passos.map((x) => (x.passo <= 4 ? { ...x, estado: "enviado" as const, enviado_em: "2026-12-04T12:00:00Z" } : x));
  const d = await rodada(banco({ cobranca_reguas: [sexta] }), "2026-12-04T16:00:00Z", { so: true, dry: true });
  assertEquals(d.sairia[0].texto, VERSOES[2]["2b"](DADOS).replace(/^Bom dia,/, "Boa tarde,"));
});

Deno.test("3 por dia: a última (seg 17h) vira 'ligar' na ter 08/12; a rodada das 9h/13h/17h não mexe na régua padrão", async () => {
  const ultima = reguaDe3PorDia();
  ultima.passos = ultima.passos.map((x) => (x.passo <= 8 ? { ...x, estado: "enviado" as const, enviado_em: "2026-12-07T16:00:00Z" } : x));
  const db = banco({ cobranca_reguas: [ultima] });
  await comFetch(async () => {
    await rodada(db, "2026-12-07T20:00:00Z", { so: true });
    const l = db.tabelas.cobranca_reguas[0];
    assertEquals([l.status, l.ligar_em], ["ligar", "2026-12-08"]);
    const aviso = db.chamadas.insert.filter(([t]: [string]) => t === "whatsapp_send_queue").map(([, v]: [string, Linha]) => v)[0];
    assertStringIncludes(aviso.message, "a mensagem 9/9");
    assertStringIncludes(aviso.message, "entra em \"ligar\" na lista de ter 08/12");
  });
  const padrao = banco({ cobranca_reguas: [reguaDoJorge()] });
  await comFetch(async (enviados) => {
    const r = await rodada(padrao, "2026-12-07T12:00:00Z", { so: true });
    assertEquals([r.enviados.length, r.paradas.length, enviados.length], [0, 0, 0]);
  });
});

Deno.test("3 por dia: a rodada diária (10h40/15h40) não manda fora do horário; a adiada vai no horário seguinte (03/12)", async () => {
  // 03/12: 9h saiu a 1/9; 10h19 mensagem à mão; 13h adiou (3 horas); às 15h40 a rodada diária mandava a 2/9 fora de hora.
  const regua = reguaDe3PorDia();
  regua.passos = regua.passos.map((x) => (x.passo === 1 ? { ...x, estado: "enviado" as const, enviado_em: "2026-12-03T12:00:05Z" } : x));
  const db = banco({
    cobranca_reguas: [regua],
    whatsapp_messages: [
      { direction: "outbound", phone_normalized: FONE, created_at: "2026-12-03T12:00:05Z" },
      { direction: "outbound", phone_normalized: FONE, created_at: "2026-12-03T13:19:30Z" },
    ],
  });
  await comFetch(async (enviados) => {
    const r13 = await rodada(db, "2026-12-03T16:00:00Z", { so: true });
    assertEquals([r13.enviados.length, r13.adiados.length], [0, 1]);
    const r1540 = await rodada(db, "2026-12-03T18:40:00Z");
    assertEquals([r1540.enviados.length, r1540.adiados.length, enviados.length], [0, 0, 0]);
    const r17 = await rodada(db, "2026-12-03T20:00:00Z", { so: true });
    assertEquals([r17.enviados.length, enviados.at(-1)?.message], [1, VERSOES[2]["2a"](DADOS)]);
  });
  // a rodada diária ainda para a "3 por dia" quando o cliente responde
  const respondeu = banco({
    cobranca_reguas: [reguaDe3PorDia()],
    whatsapp_messages: [{ direction: "inbound", phone_normalized: FONE, created_at: "2026-12-03T14:00:00Z" }],
  });
  await comFetch(async (enviados) => {
    const r = await rodada(respondeu, "2026-12-03T18:40:00Z");
    assertEquals([r.paradas.length, enviados.length], [1, 0]);
  });
});

Deno.test("3 por dia: na lista, 'mensagem n/9' com dia e hora da próxima", () => {
  const l = reguaDe3PorDia();
  l.passos = l.passos.map((x) => (x.passo === 1 ? { ...x, estado: "enviado" as const, enviado_em: "2026-12-03T12:00:00Z" } : x));
  assertEquals(linhasDaReguaNaLista([l], "2026-12-03"), ["• Jorge Girardon — R$ 8.085,32; mensagem 1/9 enviada 03/12; próxima: mensagem 2/9 qui 03/12 13h"]);
});

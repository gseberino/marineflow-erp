// Confirmação pela origem (decisão do dono, 08/12/2026, palavras dele: "Eu quero que você envie sem que eu precise colocar
// o pin por aqui" / "Pois se eu estou pedindo, eu já aprovei, entende?" / "Pode tirar de tudo" / "O que deve ser
// verificado é se o envio está sendo feito dos meus dispositivos" / "Ou do meu número pessoal do WhatsApp").
//
// O que se fixa aqui, pela ferramenta de verdade (send_whatsapp_message) e pelo executor do agente, com banco falso, o
// whatsapp-send simulado e dados inventados (nenhum cliente nem dinheiro de verdade):
//   · dono pelo WhatsApp pede mensagem a cliente → sai direto, sem cartão, com o registro em ai_operator_audit;
//   · dono pede, mas leu a conversa do cliente no mesmo turno → cartão só com o "sim" (risco médio), nada sai;
//   · quem não é o dono (técnico, outro número) → o de sempre (PIN);
//   · chave desligada, ausente ou settings que não leram → o de sempre, exato;
//   · as recusas de antes do cartão continuam valendo no direto; o registro não guarda segredo.
// O conector (dinheiro pelo Claude, cartão com a frase) está em erp-mcp/conector_test.ts.
// Rodar com:
//   deno test --allow-all --no-check --node-modules-dir=none supabase/functions/_shared/ai/confirmacao-pela-origem_test.ts
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bancoFalso, ctxDe, type Linha } from "./tools/banco-falso-fakes_test.ts";
import { whatsappTools } from "./tools/whatsapp.ts";
import { allTools, toolsByName } from "./tools/index.ts";
import { FERRAMENTAS_DO_CONECTOR } from "./conector/conector-claude.ts";
import { buildSystemBlocks } from "./prompt.ts";
import { executarChamadaDeTool } from "./agent.ts";
import { LINHA_DO_SIM_DEPOIS_DE_TEXTO_DE_FORA } from "./texto-de-fora.ts";
import {
  argumentosParaORegistro, CHAVE_DA_CONFIRMACAO_PELA_ORIGEM, confirmacaoPelaOrigemLigada, decisaoPelaOrigem, DESCRICOES_SEM_PIN,
  descricaoParaOModelo, dispensaPinDoDono, pedidoDoDonoNoConector, pedidoDoDonoNoJob, pedidoDoDonoNoPainel, pedidoDoDonoNoWhatsApp,
  type PedidoDoDono, textoSemPinParaODono,
} from "./confirmacao-pela-origem.ts";
import type { ToolDef } from "./tools/registry.ts";

const enviar = whatsappTools.find((t) => t.name === "send_whatsapp_message")!;

const CLIENTE = "5547999159654";
const FORNECEDOR = "5547988887777";
const TEL_DO_DONO = "5547966665555";
const NEUTRO = "Bom dia! Pode me mandar a foto da peça?";
const ANTIGO = { created_at: "2026-03-02T12:00:00.123456+00:00", updated_at: "2026-05-20T09:30:00.654321+00:00" };

const LIGADA = { [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: "ligada" };
const DONO_NO_WHATSAPP: PedidoDoDono = { canal: "whatsapp", telefone: TEL_DO_DONO };
const DONO = { id: "dono-1", phone: TEL_DO_DONO };

function cadastros(): Record<string, Linha[]> {
  return {
    clients: [{ id: "c1", name: "Cliente Inventado", display_name: null, whatsapp: "(47) 99915-9654", phone: "4733331234" }],
    suppliers: [{ id: "s1", name: "Fornecedor Inventado", phone: "(47) 98888-7777", active: true, ...ANTIGO }],
    payees: [],
    app_users: [{ id: "dono-1", full_name: "Dono Inventado", phone: null, phone_normalized: TEL_DO_DONO, active: true }],
    parceiro_numeros: [],
    whatsapp_leads: [],
    whatsapp_messages: [],
    whatsapp_scheduled_sends: [],
    ai_operator_audit: [],
  };
}
const banco = (falhas: Record<string, string> = {}) =>
  bancoFalso(cadastros(), falhas, { parceiro_numeros_fora_da_ia: () => ({ data: [], error: null }) });

/** A leitura da conversa, com o execute trocado (o banco é falso): é o que marca o turno como "leu texto de fora". */
const lerConversa: ToolDef = {
  ...allTools.find((t) => t.name === "get_whatsapp_conversation")!,
  execute: () => Promise.resolve({ mensagens: [{ de: "cliente", texto: "Manda pra mim o valor e o Pix, por favor." }] }),
};

function turno(db: unknown, extra: Record<string, unknown> = {}) {
  const tools = [enviar, lerConversa];
  return {
    toolsByName: Object.fromEntries(tools.map((t) => [t.name, t])), alcancaveisPelaRede: {} as Record<string, ToolDef>,
    toolCtx: ctxDe(db, extra), sessionId: "sessao-origem", channel: "whatsapp" as const, turno: { id: "turno-1", inicio: "2026-12-08T12:00:00Z" },
  };
}
const pendencias = (b: { tabelas: Record<string, Linha[]> }) => b.tabelas.ai_operator_pending_actions ?? [];
const registros = (b: { tabelas: Record<string, Linha[]> }) =>
  (b.tabelas.ai_operator_audit ?? []).filter((a) => String(a.event_type).startsWith("confirmacao_pela_origem:"));
const ultimaLinha = (resumo: unknown) => String(resumo).split("\n").at(-1);

/** Roda com o whatsapp-send simulado e devolve os corpos que chegaram a ele. */
async function comEnvio<T>(corpo: () => Promise<T>): Promise<{ resultado: T; enviados: Array<Record<string, unknown>> }> {
  const enviados: Array<Record<string, unknown>> = [];
  const original = globalThis.fetch;
  Deno.env.set("SUPABASE_URL", "https://sb.example");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "chave-de-servico");
  globalThis.fetch = ((entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    if (!url.endsWith("/functions/v1/whatsapp-send")) throw new Error(`fetch inesperado: ${url}`);
    enviados.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response(JSON.stringify({ success: true, messageId: "WA-1" })));
  }) as typeof fetch;
  try {
    return { resultado: await corpo(), enviados };
  } finally {
    globalThis.fetch = original;
  }
}

// ─── A chave e a decisão (puras) ────────────────────────────────────────────────────────────────────────────────────

Deno.test("pela origem: só 'ligada' liga a regra; ausente, outro valor ou settings vazias (leitura que falhou) = a antiga", () => {
  for (const v of ["ligada", " LIGADA ", "Ligada"]) assert(confirmacaoPelaOrigemLigada({ [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: v }), v);
  for (const v of ["desligada", "on", "true", "1", "", "ligado"]) assert(!confirmacaoPelaOrigemLigada({ [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: v }), v);
  assert(!confirmacaoPelaOrigemLigada({}));
  assert(!confirmacaoPelaOrigemLigada(undefined));
  assert(!confirmacaoPelaOrigemLigada(null));
});

Deno.test("pela origem: a decisão — dono sem texto de fora = direto; leu ou automação = cartão sem PIN; o resto = antiga", () => {
  assertEquals(decisaoPelaOrigem(LIGADA, DONO_NO_WHATSAPP, false), "direto");
  assertEquals(decisaoPelaOrigem(LIGADA, { canal: "conector_claude" }, false), "direto");
  assertEquals(decisaoPelaOrigem(LIGADA, { canal: "panel" }, false), "direto");
  assertEquals(decisaoPelaOrigem(LIGADA, DONO_NO_WHATSAPP, true), "cartao_sem_pin");
  assertEquals(decisaoPelaOrigem(LIGADA, { ...DONO_NO_WHATSAPP, automacao: true }, false), "cartao_sem_pin");
  assertEquals(decisaoPelaOrigem(LIGADA, undefined, false), "antiga", "pedido que não é do dono");
  assertEquals(decisaoPelaOrigem(LIGADA, { canal: "outro" } as never, false), "antiga", "canal que não existe não vale");
  assertEquals(decisaoPelaOrigem({}, DONO_NO_WHATSAPP, false), "antiga", "chave ausente");
  assertEquals(decisaoPelaOrigem({ [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: "desligada" }, DONO_NO_WHATSAPP, false), "antiga");
  // o "sim" sem PIN no WhatsApp
  assert(dispensaPinDoDono(LIGADA, DONO_NO_WHATSAPP));
  assert(!dispensaPinDoDono(LIGADA, undefined), "quem não é o dono segue com o PIN");
  assert(!dispensaPinDoDono(LIGADA, { ...DONO_NO_WHATSAPP, automacao: true }), "a automação não aprova nada");
  assert(!dispensaPinDoDono({}, DONO_NO_WHATSAPP), "chave ausente = PIN");
  assert(!dispensaPinDoDono({ [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: "desligada" }, DONO_NO_WHATSAPP));
});

Deno.test("pela origem: quem é o dono — WhatsApp pelo id E pelo telefone; app pelo id; falha ao ler = não é; chave desligada nem lê", async () => {
  let leituras = 0;
  const lerDono = () => { leituras++; return Promise.resolve(DONO); };
  assertEquals(await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "dono-1", telefone: TEL_DO_DONO }, lerDono), DONO_NO_WHATSAPP);
  assertEquals(await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "dono-1", telefone: TEL_DO_DONO, automacao: true }, lerDono),
    { ...DONO_NO_WHATSAPP, automacao: true }, "o vigia na conversa do dono é automação");
  assertEquals(await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "dono-1", telefone: "5547911112222" }, lerDono), undefined, "outro número");
  assertEquals(await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "tecnico-1", telefone: "5547911112222" }, lerDono), undefined, "técnico");
  assertEquals(await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "tecnico-1", telefone: TEL_DO_DONO }, lerDono), undefined, "outro usuário no número do dono");
  assertEquals(await pedidoDoDonoNoPainel(null, LIGADA, "dono-1", lerDono), { canal: "panel" });
  assertEquals(await pedidoDoDonoNoPainel(null, LIGADA, "tecnico-1", lerDono), undefined);
  assertEquals(await pedidoDoDonoNoJob(null, LIGADA, { userId: "dono-1", canal: "panel" }, lerDono), { canal: "panel" });
  assertEquals(await pedidoDoDonoNoJob(null, LIGADA, { userId: "dono-1", canal: "whatsapp", telefone: TEL_DO_DONO, texto: "manda o orçamento" }, lerDono),
    DONO_NO_WHATSAPP);
  assertEquals(await pedidoDoDonoNoJob(null, LIGADA, { userId: "dono-1", canal: "whatsapp", telefone: TEL_DO_DONO, texto: "🤖 Lembrete: …" }, lerDono),
    { ...DONO_NO_WHATSAPP, automacao: true });
  assertEquals(await pedidoDoDonoNoJob(null, LIGADA, { userId: "dono-1", canal: "whatsapp", telefone: undefined }, lerDono), undefined, "job sem telefone");
  const falha = () => Promise.reject(new Error("banco fora"));
  assertEquals(await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "dono-1", telefone: TEL_DO_DONO }, falha), undefined);
  assertEquals(await pedidoDoDonoNoPainel(null, LIGADA, "dono-1", falha), undefined);
  assertEquals(await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "dono-1", telefone: TEL_DO_DONO }, () => Promise.resolve(null)), undefined, "sem dono");
  // desligada: nada é lido (o turno fica exatamente como era)
  const antes = leituras;
  assertEquals(await pedidoDoDonoNoWhatsApp(null, {}, { userId: "dono-1", telefone: TEL_DO_DONO }, lerDono), undefined);
  assertEquals(await pedidoDoDonoNoPainel(null, { [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: "desligada" }, "dono-1", lerDono), undefined);
  assertEquals(leituras, antes);
  assertEquals(pedidoDoDonoNoConector(LIGADA), { canal: "conector_claude" });
  assertEquals(pedidoDoDonoNoConector({}), undefined);
});

// ─── O dono pelo WhatsApp: a mensagem a cliente sai direto ──────────────────────────────────────────────────────────

Deno.test("pela origem: o dono pelo WhatsApp pede mensagem a cliente → sai direto, sem cartão, sem PIN, com o registro", async () => {
  const b = banco();
  const amb = turno(b.db, { settings: LIGADA, pedidoDoDono: DONO_NO_WHATSAPP });
  const { resultado: r, enviados } = await comEnvio(() =>
    executarChamadaDeTool({ name: "send_whatsapp_message", input: { to_phone: CLIENTE, message: NEUTRO } }, amb));
  assertEquals(r.executou, true);
  assertEquals(r.proposal, undefined, "sem cartão");
  assertEquals(pendencias(b), [], "sem pendência");
  assertEquals(enviados.map((e) => [e.phone, e.message ?? e.text]).length, 1);
  assertEquals(enviados[0].phone, CLIENTE, "foi ao número do cliente");
  // deno-lint-ignore no-explicit-any
  assertEquals((r.toolResult as any).error, undefined, JSON.stringify(r.toolResult));

  const [reg] = registros(b);
  assertEquals(registros(b).length, 1);
  assertEquals(reg.event_type, "confirmacao_pela_origem:send_whatsapp_message");
  assertEquals(reg.event_category, "security");
  assertEquals(reg.actor_user_id, "dono-1");
  assertEquals(reg.session_id, "sessao-origem");
  assertEquals(reg.payload.regra, "confirmacao_pela_origem");
  assertEquals(reg.payload.pedido_por, { app_user_id: "dono-1", canal: "whatsapp", telefone: TEL_DO_DONO });
  assertEquals(reg.payload.ferramenta, "send_whatsapp_message");
  assertEquals(reg.payload.risco, "high", "era risco alto (cliente): é o que antes pedia PIN");
  assertEquals(reg.payload.args, { to_phone: CLIENTE, message: NEUTRO });
  assertEquals(reg.payload.resultado, "ok");
  assertEquals(reg.payload.turno, "turno-1");
  // a auditoria de sempre da ferramenta também fica
  assert((b.tabelas.ai_operator_audit ?? []).some((a) => a.event_type === "tool:send_whatsapp_message"));
});

Deno.test("pela origem: no direto, as recusas de antes do cartão continuam valendo (client_id com outro número não sai)", async () => {
  const b = banco();
  const amb = turno(b.db, { settings: LIGADA, pedidoDoDono: DONO_NO_WHATSAPP });
  const { resultado: r, enviados } = await comEnvio(() =>
    executarChamadaDeTool({ name: "send_whatsapp_message", input: { client_id: "c1", to_phone: FORNECEDOR, message: NEUTRO } }, amb));
  assertEquals(r.executou, false);
  assertEquals(enviados, [], "nada saiu");
  // deno-lint-ignore no-explicit-any
  assertStringIncludes(String((r.toolResult as any).error), "apontam números diferentes");
  assertEquals(pendencias(b), []);
  assertEquals(registros(b), [], "o que foi recusado não entra no registro");
});

Deno.test("pela origem: falha da ferramenta no direto entra no registro como erro", async () => {
  const b = banco();
  const quebra: ToolDef = { ...enviar, execute: () => Promise.reject(new Error("whatsapp-send fora do ar")) };
  const amb = { ...turno(b.db, { settings: LIGADA, pedidoDoDono: DONO_NO_WHATSAPP }), toolsByName: { [quebra.name]: quebra } };
  const r = await executarChamadaDeTool({ name: "send_whatsapp_message", input: { to_phone: CLIENTE, message: NEUTRO } }, amb);
  assertEquals(r.executou, true);
  const [reg] = registros(b);
  assertEquals(reg.payload.resultado, "erro");
  assertEquals(reg.payload.erro, "whatsapp-send fora do ar");
});

// ─── A exceção: o dono leu texto de fora no mesmo turno ─────────────────────────────────────────────────────────────

Deno.test("pela origem: o dono leu a conversa do cliente no mesmo turno → cartão só com o sim, sem PIN, e nada sai", async () => {
  const b = banco();
  const amb = turno(b.db, { settings: LIGADA, pedidoDoDono: DONO_NO_WHATSAPP });
  const { resultado: r, enviados } = await comEnvio(async () => {
    const leitura = await executarChamadaDeTool({ name: "get_whatsapp_conversation", input: { phone: CLIENTE } }, amb);
    assertEquals(leitura.executou, true, "a leitura roda direto, como sempre");
    assertEquals(amb.toolCtx.leuTextoDeFora, true);
    return await executarChamadaDeTool({ name: "send_whatsapp_message", input: { to_phone: CLIENTE, message: NEUTRO } }, amb);
  });
  assertEquals(r.executou, false);
  assertEquals(enviados, [], "nada saiu sem o sim");
  assertEquals(r.proposal?.risk_level, "medium", "o cartão pede só o sim");
  const [p] = pendencias(b);
  assertEquals(p.risk_level, "medium", "é o risk_level gravado que decide o PIN no sim do WhatsApp");
  assertEquals(p.risk_reason, "vai a cliente; risco alto sem PIN (pedido do dono)");
  assert(!String(p.summary).includes("PIN"), "o cartão não fala de PIN");
  assertEquals(ultimaLinha(p.summary), LINHA_DO_SIM_DEPOIS_DE_TEXTO_DE_FORA);
  assertStringIncludes(p.summary, "🔒 Risco alto: vai a cliente.");
  assertEquals(p.payload, { to_phone: CLIENTE, message: NEUTRO }, "o pedido gravado não muda");
  assertEquals(registros(b), [], "não executou: nada no registro da regra");
  // e o "sim" do dono, no WhatsApp, não pede PIN
  assert(dispensaPinDoDono(amb.toolCtx.settings, amb.toolCtx.pedidoDoDono));
});

Deno.test("pela origem: o turno aberto pela automação na conversa do dono (vigia) vira cartão com o sim, nunca execução direta", async () => {
  const b = banco();
  const amb = turno(b.db, { settings: LIGADA, pedidoDoDono: { ...DONO_NO_WHATSAPP, automacao: true } });
  const { resultado: r, enviados } = await comEnvio(() =>
    executarChamadaDeTool({ name: "send_whatsapp_message", input: { to_phone: CLIENTE, message: NEUTRO } }, amb));
  assertEquals(r.executou, false);
  assertEquals(enviados, []);
  assertEquals(pendencias(b)[0].risk_level, "medium");
  assertEquals(ultimaLinha(pendencias(b)[0].summary), "Pedido aberto por automação, não por você: por isso pede *sim*.");
});

// ─── Quem não é o dono, e a chave desligada: o comportamento antigo ─────────────────────────────────────────────────

/** O que a regra antiga grava para a mensagem a cliente: risco alto, o motivo e a linha do PIN. */
async function cartaoAntigo(extra: Record<string, unknown>) {
  const b = banco();
  const { resultado: r, enviados } = await comEnvio(() =>
    executarChamadaDeTool({ name: "send_whatsapp_message", input: { to_phone: CLIENTE, message: NEUTRO } }, turno(b.db, extra)));
  assertEquals(r.executou, false);
  assertEquals(enviados, [], "nada saiu sem o sim com PIN");
  assertEquals(r.proposal?.risk_level, "high");
  const [p] = pendencias(b);
  assertEquals(p.risk_level, "high");
  assertEquals(p.risk_reason, "vai a cliente");
  assertEquals(ultimaLinha(p.summary), "🔒 No WhatsApp, pede PIN: vai a cliente.");
  assertEquals(registros(b), []);
  return p;
}

Deno.test("pela origem: quem não é o dono (técnico, outro número) segue com o PIN, com a chave ligada", async () => {
  const lerDono = () => Promise.resolve(DONO);
  // o técnico no número dele, e alguém no número de outro: a porta de entrada não marca o pedido como do dono
  const tecnico = await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "tecnico-1", telefone: "5547977776666" }, lerDono);
  const outroNumero = await pedidoDoDonoNoWhatsApp(null, LIGADA, { userId: "dono-1", telefone: "5547977776666" }, lerDono);
  assertEquals([tecnico, outroNumero], [undefined, undefined]);
  await cartaoAntigo({ settings: LIGADA, userId: "tecnico-1", userRole: "technician" });
  await cartaoAntigo({ settings: LIGADA });
  assert(!dispensaPinDoDono(LIGADA, tecnico), "e o sim dele no WhatsApp continua pedindo o PIN");
});

Deno.test("pela origem: chave desligada, ausente ou settings que não leram → o comportamento antigo exato, mesmo com o pedido do dono", async () => {
  const semPedido = await cartaoAntigo({});
  for (const settings of [{}, { [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: "desligada" }, { [CHAVE_DA_CONFIRMACAO_PELA_ORIGEM]: "ligado" }]) {
    const p = await cartaoAntigo({ settings, pedidoDoDono: DONO_NO_WHATSAPP });
    // o mesmo cartão, linha por linha, que o pedido sem a regra
    assertEquals(p.summary, semPedido.summary, JSON.stringify(settings));
    assertEquals([p.risk_level, p.risk_reason, p.title], [semPedido.risk_level, semPedido.risk_reason, semPedido.title]);
    assert(!dispensaPinDoDono(settings, DONO_NO_WHATSAPP), "o sim do dono volta a pedir o PIN");
  }
  // e depois de ler texto de fora, também como antes (PIN)
  const b = banco();
  const amb = turno(b.db, { settings: {}, pedidoDoDono: DONO_NO_WHATSAPP, leuTextoDeFora: true });
  await comEnvio(() => executarChamadaDeTool({ name: "send_whatsapp_message", input: { to_phone: CLIENTE, message: NEUTRO } }, amb));
  assertEquals(pendencias(b)[0].risk_level, "high");
  assertStringIncludes(String(pendencias(b)[0].summary), "pede PIN");
});

// ─── O registro não guarda segredo ──────────────────────────────────────────────────────────────────────────────────

Deno.test("pela origem: os argumentos do registro saem sem segredo e com teto", () => {
  const r = argumentosParaORegistro({
    pin: "7391", senha: "x", access_token: "t", api_key: "k", ai_whatsapp_pin_hash: "salt:hash",
    message: "a".repeat(500), valor: 350, chave_pix: "pix@exemplo.com", aninhado: { password: "p", nome: "ok" },
    lista: Array.from({ length: 30 }, (_, i) => i),
  }) as Record<string, unknown>;
  for (const k of ["pin", "senha", "access_token", "api_key", "ai_whatsapp_pin_hash"]) assertEquals(r[k], "[omitido]", k);
  assertEquals((r.aninhado as Record<string, unknown>).password, "[omitido]");
  assertEquals((r.aninhado as Record<string, unknown>).nome, "ok");
  assertEquals(String(r.message).length, 201, "texto cortado em 200 + reticências");
  assertEquals(r.valor, 350);
  assertEquals(r.chave_pix, "pix@exemplo.com", "chave Pix não é segredo: o dono confere para onde foi");
  assertEquals((r.lista as unknown[]).length, 21);
  const enorme = argumentosParaORegistro({ itens: Array.from({ length: 20 }, () => ({ d: "x".repeat(199) })) }) as Record<string, unknown>;
  assert(typeof enorme.resumo === "string" && (enorme.resumo as string).length <= 2001);
});

// ─── Os textos que falavam de PIN (seguimento de 081e31dd) ──────────────────────────────────────────────────────────────
// Só texto: com a chave ligada (e, onde depende de quem fala, o pedido do dono) nada fala de PIN; com a chave desligada,
// ausente ou com outro valor, cada texto é o de antes, byte a byte. Os textos de cada camada têm o teste ao lado da fonte
// (whatsapp-channel, whatsapp-resposta, retorno, quote-builder, favorecidos, papelada, acorde, lembretes, conector).

const CHAVE_LIGADA = { ai_confirmacao_pela_origem: "ligada" };
const OUTROS_VALORES: Array<Record<string, string>> = [{}, { ai_confirmacao_pela_origem: "desligada" }, { ai_confirmacao_pela_origem: "sim" }];

Deno.test("textos sem PIN: textoSemPinParaODono = chave ligada E pedido do dono (a automação dele também)", () => {
  assertEquals(textoSemPinParaODono(CHAVE_LIGADA, { canal: "whatsapp", telefone: "5547" }), true);
  assertEquals(textoSemPinParaODono(CHAVE_LIGADA, { canal: "whatsapp", telefone: "5547", automacao: true }), true);
  assertEquals(textoSemPinParaODono(CHAVE_LIGADA, { canal: "panel" }), true);
  assertEquals(textoSemPinParaODono(CHAVE_LIGADA, { canal: "conector_claude" }), true);
  assertEquals(textoSemPinParaODono(CHAVE_LIGADA, undefined), false, "quem não é o dono: o texto de antes");
  assertEquals(textoSemPinParaODono(CHAVE_LIGADA, { canal: "outro" } as never), false);
  for (const s of OUTROS_VALORES) assertEquals(textoSemPinParaODono(s, { canal: "whatsapp" }), false, JSON.stringify(s));
  assertEquals(textoSemPinParaODono(null, { canal: "whatsapp" }), false);
});

Deno.test("textos sem PIN: nenhuma descrição de ferramenta fala de PIN com a chave ligada; desligada, todas como antes", () => {
  const descricoes = [
    ...Object.values(toolsByName).map((t) => ({ nome: t.name, d: t.description })),
    ...FERRAMENTAS_DO_CONECTOR.map((f) => ({ nome: f.name, d: f.description as string })),
  ];
  for (const { nome, d } of descricoes) {
    assert(!descricaoParaOModelo(d, CHAVE_LIGADA).includes("PIN"), `${nome}: ${descricaoParaOModelo(d, CHAVE_LIGADA)}`);
    for (const s of OUTROS_VALORES) assertEquals(descricaoParaOModelo(d, s), d, `${nome} com ${JSON.stringify(s)}`);
  }
  // cada trecho trocado ainda existe numa descrição (senão a troca deixou de valer calada)
  for (const [antes] of DESCRICOES_SEM_PIN) assert(descricoes.some(({ d }) => d.includes(antes)), `trecho sumiu: ${antes}`);
  // a troca é só do trecho: o resto da descrição fica igual
  const fiscal = toolsByName.emit_fiscal_note.description;
  assertEquals(descricaoParaOModelo(fiscal, CHAVE_LIGADA), fiscal.replace("Só admin, exige confirmação e PIN.", "Só admin, exige confirmação."));
});

Deno.test("textos sem PIN: o prompt (os dois blocos, os dois canais) não fala de PIN com a chave ligada; desligada, o de antes", () => {
  for (const channel of ["panel", "whatsapp"] as const) {
    const ctx = { userName: "Teste", userRole: "admin", channel, agora: new Date("2026-12-08T15:00:00Z") };
    const ligado = buildSystemBlocks(CHAVE_LIGADA, ctx);
    for (const b of ligado) assert(!b.text.includes("PIN"), b.text.split("\n").filter((l) => l.includes("PIN")).join("\n"));
    const antes = buildSystemBlocks({}, ctx);
    for (const s of OUTROS_VALORES) assertEquals(buildSystemBlocks(s, ctx), antes, `${channel} ${JSON.stringify(s)}`);
    const texto = antes.map((b) => b.text).join("\n");
    for (const velho of [
      "WhatsApp: o usuário responde *sim*/*não*, ou *sim <PIN>* em alto risco).",
      "É risco alto (confirmação + PIN) e a confirmação mostra o resumo.",
      "Ação sensível → confirmação/PIN.",
      "register_payment (pede sim com PIN)",
      "o sistema vai exigir confirmação + PIN.",
      "*sim* (ou *sim <PIN>* para cliente) ou \"não, muda X\"",
      "É ação forte (confirmação + PIN, só admin)",
      "as linhas; o PIN só manda o PDF.",
      "e o dono confirma com PIN.",
      "não peça confirmação nem PIN.",
    ]) assertStringIncludes(texto, velho);
    if (channel === "whatsapp") assertStringIncludes(antes[1].text, 'rejeitar" (ou *sim <PIN>* em alto risco). Você não escreve essa instrução.');
    // o estável continua o mesmo nos dois canais com a chave ligada (o cache compartilhado)
    assertEquals(ligado[0].text, buildSystemBlocks(CHAVE_LIGADA, { ...ctx, channel: channel === "panel" ? "whatsapp" : "panel" })[0].text);
  }
});

Deno.test("textos sem PIN: as três listas que o modelo lê passam por descricaoParaOModelo (ai-agent, Claude Max, ferramenta_extra)", async () => {
  const agente = await Deno.readTextFile(new URL("./agent.ts", import.meta.url));
  assertStringIncludes(agente, "name: t.name, description: descricaoParaOModelo(t.description, params.toolCtx?.settings), input_schema: t.input_schema,");
  assertStringIncludes(agente, "description: descricaoParaOModelo(alvo.description, amb.toolCtx.settings),");
  // o resumo do cartão recebe semPin só quando a regra nova vale para o pedido (a decisão é a de 081e31dd)
  assertStringIncludes(agente, '...(pelaOrigem !== "antiga" ? { semPin: true } : {}),');
  const max = await Deno.readTextFile(new URL("../../erp-mcp/index.ts", import.meta.url));
  assertStringIncludes(max, "name: t.name, description: descricaoParaOModelo(t.description, settings), input_schema: t.input_schema,");
});

// ── "Me mostra antes de mandar" (11/12/2026) ──────────────────────────────────────────────────────────────────────────
// O pedido "Prepara uma mensagem para o Darlan Mafra (...) e me mostra antes de mandar" saiu direto ao cliente pela regra
// da origem. Quando o próprio pedido diz que quer ver, a ação vira o cartão com o "sim" (nunca PIN).
import { comQuerVerAntes, linhaDoSimDoDono, pedeParaVerAntes } from "./confirmacao-pela-origem.ts";

const PEDIDO_DO_DARLAN = "Prepara uma mensagem para o Darlan Mafra, pelo WhatsApp da HBR, e me mostra antes de mandar: \"Olá Darlan, tudo bem?\"";

Deno.test("pedeParaVerAntes: os jeitos de pedir para ver antes", () => {
  for (const t of [
    PEDIDO_DO_DARLAN,
    "me mostra antes",
    "Me mostre primeiro a mensagem",
    "manda pro Vitor, mas quero ver antes",
    "não manda ainda, só prepara",
    "Prepara a resposta pro Miguel",
    "faz um rascunho pro fornecedor",
    "mostra o texto antes de enviar",
  ]) assertEquals(pedeParaVerAntes(t), true, t);
  for (const t of [
    "manda pro Darlan dizendo que o aparelho chegou",
    "envia o orçamento da ORÇ-00095 pro cliente",
    "responde o Miguel dizendo que amanhã cedo",
    "me mostra a conversa com o Darlan",
    "",
  ]) assertEquals(pedeParaVerAntes(t), false, t);
});

Deno.test("pedido do dono que quer ver antes: cartão só com o sim, e a linha diz por quê", () => {
  const marcado = comQuerVerAntes(DONO_NO_WHATSAPP, PEDIDO_DO_DARLAN)!;
  assertEquals(marcado.querVerAntes, true);
  assertEquals(decisaoPelaOrigem(LIGADA, marcado, false), "cartao_sem_pin");
  assertEquals(dispensaPinDoDono(LIGADA, marcado), true, "o sim do dono continua sem PIN");
  assertStringIncludes(linhaDoSimDoDono(false, true), "pediu para ver antes");
  // o pedido que manda direto continua direto
  assertEquals(decisaoPelaOrigem(LIGADA, comQuerVerAntes(DONO_NO_WHATSAPP, "manda pro Darlan dizendo oi"), false), "direto");
  // sem pedido do dono (chave desligada, outra pessoa): nada é criado
  assertEquals(comQuerVerAntes(undefined, PEDIDO_DO_DARLAN), undefined);
  assertEquals(decisaoPelaOrigem({}, marcado, false), "antiga");
});

Deno.test("pedidoDoDonoNoJob marca o 'quero ver antes' pelo texto do job (WhatsApp e painel)", async () => {
  const lerDono = () => Promise.resolve({ id: "dono-1", phone: TEL_DO_DONO } as never);
  const noZap = await pedidoDoDonoNoJob(null, LIGADA, { userId: "dono-1", canal: "whatsapp", telefone: TEL_DO_DONO, texto: PEDIDO_DO_DARLAN }, lerDono);
  assertEquals(noZap, { ...DONO_NO_WHATSAPP, querVerAntes: true });
  const noPainel = await pedidoDoDonoNoJob(null, LIGADA, { userId: "dono-1", canal: "panel", texto: "me mostra antes de mandar" }, lerDono);
  assertEquals(noPainel, { canal: "panel", querVerAntes: true });
});

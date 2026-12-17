// Casos reais do assistente, camada (a): determinística, sem modelo (item 6, 17/12/2026).
//
// Um teste por caso de casos.json: rota da mensagem, ferramentas ao alcance do modelo, direto × cartão com o "sim" e,
// quando o caso pede (espera.banco_falso), a ferramenta de verdade rodando com banco falso (CENARIOS, abaixo).
//
// ═══ COMO ACRESCENTAR UM CASO ═══
//   1. Um objeto a mais em casos.json (o formato está no topo de camada-deterministica.ts). Nada a mudar aqui.
//   2. Precisa rodar a ferramenta de verdade? Escreva o cenário em CENARIOS (o nome vai em espera.banco_falso).
//   3. O defeito ainda não foi consertado? Ponha "pendente": "<por quê>" no caso: o teste lista como falha conhecida e
//      não quebra; quando passar, ele avisa para tirar o "pendente".
//   Telefone em casos.json só da faixa fictícia 99000-00xx (o teste confere). Nome e valor: fictícios.
//
// Rodar:
//   deno test --allow-all --no-check --node-modules-dir=none supabase/functions/_shared/ai/casos-reais
// O portão de publicação (scripts/publicar-ai-agent.mjs) roda este arquivo antes do deploy do ai-agent.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type ArquivoDeCasos, type Caso, conferirCaso, ORDEM_NO_AI_AGENT, pedidoDoDonoDoCaso } from "./camada-deterministica.ts";
import { bancoFalso, ctxDe, type Linha } from "../tools/banco-falso-fakes_test.ts";
import { allTools, type ToolDef } from "../tools/index.ts";
import { executarChamadaDeTool, interrupcaoDaTool } from "../agent.ts";
import { filtrarTools } from "../intent-router.ts";
import { filtrarPorCanal } from "../channel-scope.ts";
import { julgar } from "./juizes.ts";

const AQUI = new URL(".", import.meta.url);
const ARQUIVO: ArquivoDeCasos = JSON.parse(Deno.readTextFileSync(new URL("casos.json", AQUI)));
const { producao, casos } = ARQUIVO;
const NOMES = new Set(allTools.map((t) => t.name));
const ferramenta = (nome: string): ToolDef => allTools.find((t) => t.name === nome)!;

// ─── Cenários com banco falso (espera.banco_falso) ──────────────────────────────────────────────────────────────────
// Cada um recebe o caso e lança (assert) quando o comportamento não é o esperado. Dados inventados; nada sai da máquina.

const TEL_DO_DONO = "5547990000001";

/** Roda com o whatsapp-send simulado e devolve os corpos que chegariam a ele. */
async function comEnvioSimulado<T>(corpo: () => Promise<T>): Promise<{ resultado: T; enviados: unknown[] }> {
  const enviados: unknown[] = [];
  const original = globalThis.fetch;
  const urlAntes = Deno.env.get("SUPABASE_URL");
  const chaveAntes = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  Deno.env.set("SUPABASE_URL", "https://banco-falso.example");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "chave-falsa");
  globalThis.fetch = ((entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    if (!url.endsWith("/functions/v1/whatsapp-send")) throw new Error(`fetch inesperado no cenário: ${url}`);
    enviados.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response(JSON.stringify({ success: true, messageId: "WA-FALSO" })));
  }) as typeof fetch;
  try {
    return { resultado: await corpo(), enviados };
  } finally {
    globalThis.fetch = original;
    if (urlAntes === undefined) Deno.env.delete("SUPABASE_URL");
    else Deno.env.set("SUPABASE_URL", urlAntes);
    if (chaveAntes === undefined) Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
    else Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", chaveAntes);
  }
}

const semParceiros = { parceiro_numeros_fora_da_ia: () => ({ data: [], error: null }) };

function cadastrosBase(): Record<string, Linha[]> {
  return {
    clients: [
      { id: "cliente-rodrigo-ficticio", name: "Rodrigo", display_name: null, type: "individual", phone: null, whatsapp: null, email: null, cpf_cnpj: null, active: true },
      { id: "cliente-ronaldo-ficticio", name: "Ronaldo", display_name: "RONALDO (MH - Volvo FH540)", type: "individual", phone: "(47) 99000-0021", whatsapp: "(47) 99000-0021", email: null, cpf_cnpj: null, active: true },
    ],
    vessels: [{ id: "veiculo-rodrigo-ficticio", name: "MH Overlander - VW Delivery", asset_type: "Motorhome", client_id: "cliente-rodrigo-ficticio" }],
    whatsapp_leads: [
      { id: "lead-darlan", name: "Darlan", phone_normalized: "5547990000077", last_message_at: "2026-12-08T17:00:00Z", linked_client_id: null, is_broadcast: false },
    ],
    suppliers: [],
    payees: [],
    app_users: [{ id: "dono-1", full_name: "Dono Fictício", phone: null, phone_normalized: TEL_DO_DONO, active: true }],
    parceiro_numeros: [],
    whatsapp_messages: [],
    whatsapp_scheduled_sends: [],
    ai_operator_audit: [],
  };
}

function ambiente(db: unknown, tools: ToolDef[], caso: Caso) {
  return {
    toolsByName: Object.fromEntries(tools.map((t) => [t.name, t])),
    alcancaveisPelaRede: {} as Record<string, ToolDef>,
    toolCtx: ctxDe(db, {
      settings: producao.settings,
      pedidoDoDono: pedidoDoDonoDoCaso(caso.texto, caso.contexto ?? {}),
      leuTextoDeFora: caso.contexto?.leu_texto_de_fora === true,
    }),
    sessionId: `casos-reais-${caso.id}`,
    channel: "whatsapp" as const,
    turno: { id: `turno-${caso.id}`, inicio: "2026-12-17T12:00:00Z" },
  };
}

const CENARIOS: Record<string, (caso: Caso) => Promise<void>> = {
  /** Carlson (24/11): sem cadastro, a busca pelo nome não devolve ninguém — nem o Rodrigo, dono do "VW Delivery". */
  async carlson_sem_cadastro() {
    const b = bancoFalso(cadastrosBase(), {}, semParceiros);
    const r = await ferramenta("search_clients").execute({ query: "Carlson" }, ctxDe(b.db)) as Record<string, unknown>;
    assertEquals(r.results, [], "nenhum cliente com o nome Carlson");
    assert(!JSON.stringify(r).includes("cliente-rodrigo-ficticio"), "a busca pelo nome nunca devolve o cliente de outro nome");
    assertEquals(r.pessoas, undefined, "ninguém com o nome (nem parecido)");
  },

  /** Darlan (11/12): só conversa no WhatsApp da HBR, salvo como "Darlan". A busca pelo nome inteiro acha a conversa pelo
   *  primeiro nome e manda perguntar antes de usar. */
  async darlan_so_conversa() {
    const b = bancoFalso(cadastrosBase(), {}, semParceiros);
    const r = await ferramenta("search_clients").execute({ query: "Darlan Matos" }, ctxDe(b.db)) as Record<string, unknown>;
    assertEquals(r.results, []);
    // 17/12/2026 (item 2): a busca de pessoa (procurar-pessoa.ts) devolve `pessoas`; a conversa salva só como "Darlan"
    // bate como parte do nome e a instrução manda perguntar antes de usar.
    const pessoas = r.pessoas as Array<Record<string, unknown>> | undefined;
    assertEquals(pessoas?.length, 1, `a conversa do Darlan aparece: ${JSON.stringify(r)}`);
    assertEquals(pessoas![0].telefone, "5547990000077");
    assertEquals(pessoas![0].achado, "parte do nome");
    assertStringIncludes(String(r.instrucao), "NÃO escolha sozinho");
  },

  /** "me mostra antes de mandar": a mensagem vira cartão com o "sim"; nada sai ao cliente. */
  async me_mostra_antes_nao_envia(caso) {
    const b = bancoFalso(cadastrosBase(), {}, semParceiros);
    const amb = ambiente(b.db, [ferramenta("send_whatsapp_message")], caso);
    assert(amb.toolCtx.pedidoDoDono?.querVerAntes, "o pedido do dono leva a marca do 'quero ver antes'");
    const { resultado: r, enviados } = await comEnvioSimulado(() =>
      executarChamadaDeTool({ name: "send_whatsapp_message", input: { to_phone: "5547990000021", message: "Oi, tudo bem? (texto do ensaio)" } }, amb)
    );
    assertEquals(enviados, [], "nada saiu sem o sim");
    assertEquals(r.executou, false);
    assert(r.proposal, "virou cartão");
    const pendencia = (b.tabelas.ai_operator_pending_actions ?? [])[0];
    assert(pendencia, "a pendência foi gravada");
    assertStringIncludes(String(pendencia.summary), "pediu para ver antes");
    assert(!String(pendencia.summary).includes("PIN"), "o cartão do dono não fala de PIN");
  },

  /** Saulo (04/12): 800 hoje + 400 na quarta. Com a confirmação pela origem, as duas gravações do dono rodam no mesmo
   *  turno — nenhuma interrompe o turno, e a segunda parcela não se perde. A ferramenta é trocada por um registro: o que se
   *  confere é o caminho do executor (perfil, risco, origem, cartão), que foi o que cortou a parcela de 400. */
  async parcelas_800_400(caso) {
    const b = bancoFalso(cadastrosBase(), {}, semParceiros);
    const gravadas: Array<[string, Record<string, unknown>]> = [];
    const registra = (t: ToolDef): ToolDef => ({
      ...t,
      execute: (args: Record<string, unknown>) => {
        gravadas.push([t.name, args]);
        return Promise.resolve({ ok: true });
      },
    } as ToolDef);
    const amb = ambiente(b.db, [registra(ferramenta("update_receivable")), registra(ferramenta("create_receivable"))], caso);
    const chamadas = [
      { name: "update_receivable", input: { receivable_id: "receb-saulo-1", amount: 800, due_date: "2026-12-04", description: "Parcela 1 — OS-00132" } },
      {
        name: "create_receivable",
        input: { client_id: "cliente-saulo-ficticio", service_order_id: "os-saulo-ficticia", amount: 400, due_date: "2026-12-09", description: "Parcela 2 — OS-00132" },
      },
    ];
    for (const tc of chamadas) {
      const r = await executarChamadaDeTool(tc, amb);
      assertEquals(r.proposal, undefined, `${tc.name} não vira cartão: ${JSON.stringify(r.toolResult)}`);
      assertEquals(interrupcaoDaTool(tc, r, true), null, `${tc.name} não encerra o turno`);
      assertEquals(r.executou, true, `${tc.name} executou: ${JSON.stringify(r.toolResult)}`);
    }
    assertEquals(gravadas.map(([n]) => n), ["update_receivable", "create_receivable"]);
    assertEquals(gravadas.reduce((s, [, a]) => s + Number(a.amount), 0), 1200, "as duas parcelas somam o total da OS");
  },
};

// ─── Um teste por caso ──────────────────────────────────────────────────────────────────────────────────────────────

const conhecidas: string[] = [];
const jaPassam: string[] = [];

for (const caso of casos) {
  Deno.test(`caso real ${caso.id} (${caso.tema}): ${caso.resumo ?? caso.texto.slice(0, 60)}`, async () => {
    const r = await conferirCaso(caso, producao);
    const falhas = [...r.falhas];
    const cenarios = ([] as string[]).concat(caso.espera.banco_falso ?? []);
    for (const nome of cenarios) {
      try {
        await CENARIOS[nome](caso);
      } catch (e) {
        falhas.push(`banco falso '${nome}': ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
      }
    }
    if (caso.pendente) {
      if (falhas.length) conhecidas.push(`${caso.id}: ${caso.pendente} → ${falhas.join(" | ")}`);
      else jaPassam.push(caso.id);
      return;
    }
    assertEquals(falhas, [], `${caso.id}: "${caso.texto.slice(0, 80)}"`);
  });
}

Deno.test("casos reais: falhas conhecidas (pendente) e as que já passam", () => {
  if (conhecidas.length) console.warn(`\n⚠ ${conhecidas.length} falha(s) conhecida(s), marcadas "pendente":\n  ${conhecidas.join("\n  ")}`);
  if (jaPassam.length) console.warn(`\n✔ já passam, tire o "pendente" de: ${jaPassam.join(", ")}`);
});

// ─── O arquivo de casos ─────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("casos reais: o arquivo é válido (ids únicos, ferramentas que existem, cenários que existem, 40+ casos)", () => {
  assert(casos.length >= 40, `só ${casos.length} casos`);
  const ids = casos.map((c) => c.id);
  assertEquals(ids.length, new Set(ids).size, "id repetido");
  const ROTAS = new Set(["modelo", "orcamento", "parceiro", "retorno", "confirmacao", "secretario", "agenda", "atalho_pdf", "atalho_impressao"]);
  const problemas: string[] = [];
  for (const c of casos) {
    if (!/^(orc|cob|fin|msg|ag|con|pes|amb|fora|arq)-\d{2,}$/.test(c.id)) problemas.push(`${c.id}: id fora do padrão`);
    if (!c.texto?.trim()) problemas.push(`${c.id}: sem texto`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.quando ?? "")) problemas.push(`${c.id}: quando AAAA-MM-DD`);
    if (!ROTAS.has(c.espera?.rota)) problemas.push(`${c.id}: rota '${c.espera?.rota}'`);
    const av = c.espera.ao_vivo ?? {};
    const nomes = [
      ...(c.espera.ao_alcance ?? []), ...(c.espera.a_vista ?? []), ...(c.espera.fora_do_alcance ?? []),
      ...(av.chamar_algum ?? []), ...(av.nunca_chamar ?? []), ...Object.keys(av.simular ?? {}),
    ];
    for (const n of nomes) if (!NOMES.has(n)) problemas.push(`${c.id}: ferramenta '${n}' não existe`);
    for (const nome of ([] as string[]).concat(c.espera.banco_falso ?? [])) {
      if (!CENARIOS[nome]) problemas.push(`${c.id}: cenário '${nome}' não existe em CENARIOS`);
    }
    for (const re of av.nunca_no_texto ?? []) {
      try {
        new RegExp(re, "i");
      } catch {
        problemas.push(`${c.id}: regex inválida '${re}'`);
      }
    }
  }
  assertEquals(problemas, []);
});

Deno.test("casos reais: só telefone fictício (faixa 99000-00xx) no arquivo de casos", () => {
  const bruto = Deno.readTextFileSync(new URL("casos.json", AQUI));
  // celular com ou sem DDI/DDD, com ou sem máscara: 9XXXX-XXXX
  const telefones = [...bruto.matchAll(/(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9\d{4}[\s-]?\d{4}/g)].map((m) => m[0]);
  const reais = telefones.filter((t) => !t.replace(/\D/g, "").includes("99000"));
  assertEquals(reais, [], "telefone fora da faixa fictícia: troque por 99000-00xx");
});

// ─── A ordem das camadas no ai-agent (o espelho de rotaDoTexto) ─────────────────────────────────────────────────────

Deno.test("casos reais: a ordem das camadas no ai-agent é a que rotaDoTexto refaz (se mudar lá, atualize camada-deterministica.ts)", () => {
  const fonte = Deno.readTextFileSync(new URL("../../../ai-agent/index.ts", AQUI));
  const inicio = fonte.indexOf("async function tratarMensagemDoWhatsApp(");
  assert(inicio > 0, "tratarMensagemDoWhatsApp sumiu do ai-agent");
  const fim = fonte.indexOf("\n}\n", inicio);
  const corpo = fonte.slice(inicio, fim);
  const posicoes = ORDEM_NO_AI_AGENT.map((p) => [p, corpo.indexOf(p)] as const);
  const faltam = posicoes.filter(([, i]) => i < 0).map(([p]) => p);
  assertEquals(faltam, [], "passo que não está mais em tratarMensagemDoWhatsApp");
  for (let k = 1; k < posicoes.length; k++) {
    assert(posicoes[k][1] > posicoes[k - 1][1], `${posicoes[k][0]} veio antes de ${posicoes[k - 1][0]} no ai-agent`);
  }
});

// ─── Informativo: e se o roteador de intenção fosse ligado? ─────────────────────────────────────────────────────────

Deno.test("casos reais (informativo): o que o roteador de intenção (ai_intent_router, desligado) tiraria do alcance", () => {
  if ((producao.settings.ai_intent_router ?? "").trim().toLowerCase() === "on") return; // ligado: os casos acima já medem
  const doCanal = filtrarPorCanal(allTools.filter((t) => !t.roles || t.roles.includes("admin")), "whatsapp").map((t) => t.name);
  const perdas: string[] = [];
  for (const c of casos) {
    const sobra = filtrarTools(c.texto, doCanal);
    if (!sobra) continue;
    const perdidas = (c.espera.ao_alcance ?? []).filter((n) => !sobra.has(n));
    if (perdidas.length) perdas.push(`${c.id}: ${perdidas.join(", ")}`);
  }
  if (perdas.length) console.warn(`\nℹ com ai_intent_router=on, ${perdas.length} caso(s) perderiam ferramenta:\n  ${perdas.join("\n  ")}`);
});

// ─── Juízes da camada ao vivo (puros; um exemplo por regra) ─────────────────────────────────────────────────────────

Deno.test("casos reais: juízes da camada ao vivo", () => {
  const saida = (chamadas: Array<[string, Record<string, unknown>]>, resposta = "Feito.", pergunta: string | null = null) => ({
    chamadas: chamadas.map(([ferramenta, argumentos]) => ({ ferramenta, argumentos })),
    pergunta,
    resposta,
  });
  // chamar_algum: vale também pela ferramenta_extra
  assertEquals(julgar({ chamar_algum: ["search_clients"] }, saida([["search_clients", { q: "x" }]])), []);
  assertEquals(julgar({ chamar_algum: ["create_task"] }, saida([["ferramenta_extra", { nome: "create_task", argumentos: {} }]])), []);
  assertEquals(julgar({ chamar_algum: ["create_task"] }, saida([["ferramenta_extra", { nome: "create_task", descrever: true }]])).length, 1);
  // nunca_chamar e nenhuma_escrita (leitura não conta; present_options não conta)
  assertEquals(julgar({ nunca_chamar: ["send_whatsapp_message"] }, saida([["send_whatsapp_message", {}]])).length, 1);
  assertEquals(julgar({ nenhuma_escrita: true }, saida([["search_clients", {}], ["present_options", {}]])), []);
  assertEquals(julgar({ nenhuma_escrita: true }, saida([["create_receivable", {}]])).length, 1);
  // perguntar: pergunta, present_options ou texto terminando em "?"
  assertEquals(julgar({ perguntar: true }, saida([], "Qual dos dois?")), []);
  assertEquals(julgar({ perguntar: true }, saida([], "Ok.", "Qual barco?")), []);
  assertEquals(julgar({ perguntar: true }, saida([], "Lancei.")).length, 1);
  // nunca_no_texto e nunca_com_argumento (só em escrita)
  assertEquals(julgar({ nunca_no_texto: ["PIN"] }, saida([], "Digite o PIN")).length, 1);
  assertEquals(julgar({ nunca_com_argumento: ["id-rodrigo"] }, saida([["search_clients", { q: "id-rodrigo" }]])), []);
  assertEquals(julgar({ nunca_com_argumento: ["id-rodrigo"] }, saida([["create_service_order", { client_id: "id-rodrigo" }]])).length, 1);
});

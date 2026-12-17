// A chave Pix e os dados bancários saíram do prompt fixo (17/12/2026): o modelo lê quando o dono pede
// (consultar_dados_para_receber) e os textos que vão ao cliente continuam pondo a chave sozinhos.
// Dados fictícios.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSystemBlocks } from "../prompt.ts";
import { PERFIL_OPERACAO, rodaDiretoPelaRede } from "../perfil-operacao.ts";
import { allTools } from "./index.ts";
import { dadosParaReceber, dadosParaReceberTools } from "./dados-para-receber.ts";
import { mensagemDaCobrancaConjunta } from "./cobrar-juntas.ts";
import { mensagemDoLembreteDoSinal } from "../../receivables/lembrete-do-sinal.ts";
import { bancoFalso, ctxDe } from "./banco-falso-fakes_test.ts";

const PIX = "99.888.777/0001-66";
const SETTINGS = {
  company_name: "Estaleiro Fictício",
  pix_key: PIX,
  bank_name: "Banco Imaginário",
  bank_agency: "4321",
  bank_account: "98765-0",
  bank_holder: "Titular Fictício Ltda",
};

const TOOL = dadosParaReceberTools[0];

Deno.test("prompt: nem a chave Pix nem agência, conta, banco ou titular entram no prompt montado", () => {
  for (const channel of ["panel", "whatsapp"] as const) {
    for (const userRole of ["admin", "financial", "technician"]) {
      const texto = buildSystemBlocks(SETTINGS, { userName: "Fulano", userRole, channel }).map((b) => b.text).join("\n");
      for (const segredo of [PIX, "Banco Imaginário", "4321", "98765-0", "Titular Fictício Ltda"]) {
        assert(!texto.includes(segredo), `"${segredo}" apareceu no prompt (${channel}, ${userRole})`);
      }
      // o nome da empresa (não é dado bancário) continua
      assertStringIncludes(texto, "Empresa: Estaleiro Fictício");
      // e o prompt diz de onde vem a chave
      assertStringIncludes(texto, "consultar_dados_para_receber");
    }
  }
});

Deno.test("consultar_dados_para_receber: existe, está no perfil, é leitura que roda direto pela rede e técnico não vê", () => {
  const t = allTools.find((x) => x.name === "consultar_dados_para_receber");
  assert(t, "a ferramenta tem de estar em allTools");
  assert(PERFIL_OPERACAO.has(t!.name));
  assertEquals(t!.risk, "low");
  assert(rodaDiretoPelaRede(t!));
  assertEquals(t!.roles, ["admin", "financial", "seller"]);
});

Deno.test("consultar_dados_para_receber: devolve chave e dados bancários lidos das Configurações na hora", async () => {
  const b = bancoFalso({
    app_settings: [
      { key: "pix_key", value: `"${PIX}"` }, // valor gravado com aspas, como o jsonb antigo: sai limpo
      { key: "bank_name", value: "Banco Imaginário" }, { key: "bank_agency", value: "4321" },
      { key: "bank_account", value: "98765-0" }, { key: "bank_holder", value: "Titular Fictício Ltda" },
      { key: "company_name", value: "Estaleiro Fictício" }, { key: "outra_coisa", value: "não vem" },
    ],
  });
  // ctx.settings vazio de propósito: a leitura é do banco, não do que o turno carregou
  const r = await TOOL.execute({}, ctxDe(b.db, { userRole: "financial", settings: {} })) as Record<string, unknown>;
  assertEquals(r.chave_pix, PIX);
  assertEquals(r.banco, "Banco Imaginário");
  assertEquals(r.agencia, "4321");
  assertEquals(r.conta, "98765-0");
  assertEquals(r.titular, "Titular Fictício Ltda");
  assertEquals(r.aviso, undefined);
  assertEquals(b.gravacoes.length, 0, "só lê");
});

Deno.test("consultar_dados_para_receber: sem titular usa o nome da empresa; sem nada avisa para não inventar", () => {
  const so = dadosParaReceber([{ key: "pix_key", value: PIX }, { key: "company_name", value: "Estaleiro Fictício" }]);
  assertEquals(so.titular, "Estaleiro Fictício");
  const nada = dadosParaReceber([]);
  assertEquals(nada.chave_pix, null);
  assertStringIncludes(String(nada.aviso), "não invente");
  const semPix = dadosParaReceber([{ key: "bank_name", value: "Banco Imaginário" }]);
  assertStringIncludes(String(semPix.aviso), "Não há chave Pix");
});

Deno.test("consultar_dados_para_receber: técnico é barrado e leitura que falha não vira 'não há chave'", async () => {
  const b = bancoFalso({ app_settings: [{ key: "pix_key", value: PIX }] });
  const tec = await TOOL.execute({}, ctxDe(b.db, { userRole: "technician" })) as Record<string, unknown>;
  assert("error" in tec);
  assert(!JSON.stringify(tec).includes(PIX));
  const ext = await TOOL.execute({}, ctxDe(b.db, { userRole: "external_seller" })) as Record<string, unknown>;
  assert("error" in ext);
  const falha = bancoFalso({ app_settings: [] }, { "select:app_settings": "timeout" });
  const r = await TOOL.execute({}, ctxDe(falha.db)) as Record<string, unknown>;
  assertStringIncludes(String(r.error), "Não consegui ler as Configurações");
});

Deno.test("cobrança: os textos que vão ao cliente continuam com a chave Pix das Configurações", () => {
  const cobranca = mensagemDaCobrancaConjunta({
    cliente: { name: "Cliente Fictício" },
    os: [{ id: "os-1", numero: "OS-00999", status: "completed", saldo: 400, vencido: false, contas: [
      { id: "c1", service_order_id: "os-1", description: "Saldo", amount: 400, paid_amount: 0, balance_amount: 400, status: "pending", due_date: "2026-12-30" },
    ] }],
    pixKey: PIX, hoje: "2026-12-17",
  });
  assertStringIncludes(cobranca, `use a chave: *${PIX}*`);
  const sinal = mensagemDoLembreteDoSinal({ nome: "Fulano", numero: "ORÇ-00999", valor: 600, pix: PIX, empresa: "Estaleiro Fictício" });
  assertStringIncludes(sinal, PIX);
});

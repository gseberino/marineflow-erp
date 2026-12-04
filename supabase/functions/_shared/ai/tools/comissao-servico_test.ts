// A Folha de comissão do técnico pelo assistente (04/12/2026): o que o dono diz → OS, serviço, mês e valor; e as duas
// travas — a folha (interna) nunca vai ao comissionado, e o cartão do SIM mostra o texto inteiro que vai a ele.
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { comissaoServicoTools, destinoRecusado, impressaoDoTexto, lancamentoDito, mesDito, separarCodigo, textoDoCartaoDoResumo } from "./comissao-servico.ts";
import { ASSUNTO_DAS_ACOES } from "../assunto.ts";

const AGORA = new Date("2026-12-04T13:00:00-03:00");

Deno.test("código do papel: 'OS-00129 · 2' num campo só vira a OS e o serviço", () => {
  assertEquals(separarCodigo("OS-00129 · 2", ""), { os: "OS-00129", servico: "2" });
  assertEquals(separarCodigo("OS-00129-2", null), { os: "OS-00129", servico: "2" });
  assertEquals(separarCodigo("129 / 3", undefined), { os: "129", servico: "3" });
  assertEquals(separarCodigo("129 item 2", ""), { os: "129", servico: "2" });
  // o serviço dito à parte manda; OS sozinha fica como veio
  assertEquals(separarCodigo("OS-00129", "baterias"), { os: "OS-00129", servico: "baterias" });
  assertEquals(separarCodigo("OS-00129", ""), { os: "OS-00129", servico: "" });
  assertEquals(separarCodigo("129", ""), { os: "129", servico: "" });
  assertEquals(separarCodigo("OS-00129", ""), { os: "OS-00129", servico: "" });
});

Deno.test("código do papel (revisão): o sufixo sempre sai da OS; serviço diferente = pergunta", () => {
  // código inteiro E serviço preenchido: antes buscava a OS-01292
  assertEquals(separarCodigo("OS-00129 · 2", "2"), { os: "OS-00129", servico: "2" });
  assertEquals(separarCodigo("OS-00129 · 2", "3").conflito !== undefined, true);
  // o nome do serviço dito à parte vence o número do código só se não for número
  assertEquals(separarCodigo("OS-00129 · 2", "baterias"), { os: "OS-00129", servico: "baterias" });
  // como chega transcrito do áudio
  assertEquals(separarCodigo("OS 129 serviço 2", ""), { os: "OS 129", servico: "2" });
  assertEquals(separarCodigo("129, serviço 2", ""), { os: "129", servico: "2" });
  assertEquals(separarCodigo("OS-00129 – 2", ""), { os: "OS-00129", servico: "2" });
  assertEquals(separarCodigo("OS 129 número 2", ""), { os: "OS 129", servico: "2" });
  assertEquals(separarCodigo("OS-00129 . 2", ""), { os: "OS-00129", servico: "2" });
  assertEquals(separarCodigo("129 nº 3", ""), { os: "129", servico: "3" });
});

Deno.test("mês: nome, número, ano e atalhos; sem mês = o corrente", () => {
  assertEquals(mesDito("", AGORA), { de: "2026-12-01", ate: "2026-12-31", rotulo: "dezembro de 2026" });
  assertEquals(mesDito("novembro", AGORA), { de: "2026-11-01", ate: "2026-11-30", rotulo: "novembro de 2026" });
  assertEquals(mesDito("mês passado", AGORA), { de: "2026-11-01", ate: "2026-11-30", rotulo: "novembro de 2026" });
  assertEquals(mesDito("11/2026", AGORA), { de: "2026-11-01", ate: "2026-11-30", rotulo: "novembro de 2026" });
  assertEquals(mesDito("2026-02", AGORA), { de: "2026-02-01", ate: "2026-02-28", rotulo: "fevereiro de 2026" });
  assertEquals(mesDito("março", AGORA), { de: "2026-03-01", ate: "2026-03-31", rotulo: "março de 2026" });
  assertEquals(mesDito("de outubro", AGORA), { de: "2026-10-01", ate: "2026-10-31", rotulo: "outubro de 2026" });
  // em janeiro, "dezembro" e "mês passado" são do ano anterior
  const janeiro = new Date("2027-01-10T12:00:00-03:00");
  assertEquals(mesDito("dezembro", janeiro), { de: "2026-12-01", ate: "2026-12-31", rotulo: "dezembro de 2026" });
  assertEquals(mesDito("mes passado", janeiro), { de: "2026-12-01", ate: "2026-12-31", rotulo: "dezembro de 2026" });
  assertEquals(mesDito("nov/2026", AGORA), { de: "2026-11-01", ate: "2026-11-30", rotulo: "novembro de 2026" });
  assertEquals(mesDito("novembro/2026", AGORA), { de: "2026-11-01", ate: "2026-11-30", rotulo: "novembro de 2026" });
  assertEquals(mesDito("11-2026", AGORA), { de: "2026-11-01", ate: "2026-11-30", rotulo: "novembro de 2026" });
  assertEquals("error" in mesDito("quinzena", AGORA), true);
  assertEquals("error" in mesDito("13/2026", AGORA), true);
});

Deno.test("valor: só o que foi dito — valor OU percentual, nunca os 30% suposto", () => {
  assertEquals(lancamentoDito({ percentual: 25 }), { valor: null, percentual: 25, apagar: false });
  assertEquals(lancamentoDito({ valor: "180,00" }), { valor: 180, percentual: null, apagar: false });
  assertEquals(lancamentoDito({ apagar: true }), { valor: null, percentual: null, apagar: true });
  assertEquals("error" in lancamentoDito({}), true);
  assertEquals("error" in lancamentoDito({ valor: 100, percentual: 10 }), true);
  assertEquals("error" in lancamentoDito({ valor: 0 }), true);
});

Deno.test("a folha (interna) nunca vai ao comissionado; o resumo vai, e a folha a si também", () => {
  assertEquals(typeof destinoRecusado("folha", "comissionado"), "string");
  assertEquals(destinoRecusado("resumo", "comissionado"), null);
  assertEquals(destinoRecusado("folha", "mim"), null);
  const enviar = comissaoServicoTools.find((t) => t.name === "enviar_folha_comissao")!;
  const ctx = { userRole: "admin" } as never;
  assertEquals(typeof enviar.preValidar!({ comissionado: "Alex", documento: "folha", para: "comissionado" }, ctx)?.error, "string");
  assertEquals(enviar.preValidar!({ comissionado: "Alex", documento: "resumo", para: "comissionado" }, ctx), null);
});

Deno.test("risco: ao comissionado pede o SIM; a si mesmo roda direto; lançar sempre pede", () => {
  const enviar = comissaoServicoTools.find((t) => t.name === "enviar_folha_comissao")!;
  assertEquals(enviar.computeRisk!({ para: "comissionado", documento: "resumo" }), "medium");
  assertEquals(enviar.computeRisk!({ documento: "folha" }), "low");
  assertEquals(enviar.risk, "medium"); // o pior caso, o que filtra por cargo
  const lancar = comissaoServicoTools.find((t) => t.name === "lancar_comissao_servico")!;
  assertEquals(lancar.risk, "medium");
  for (const t of comissaoServicoTools) assertEquals(t.roles, ["admin", "financial"]);
});

Deno.test("cartão do SIM do resumo: número inteiro e o texto que vai, sem dado interno", () => {
  const texto = "Oi, Alex! Seus serviços de 01/11 a 30/11/2026:\n• OS-00129 (10/11) — Baterias: R$ 300,00\nTotal: R$ 300,00";
  const cartao = textoDoCartaoDoResumo({ id: "p1", nome: "Alex Gonçalves", telefone: "5547999990001" }, "novembro de 2026",
    { favorecido: { id: "p1", nome: "Alex Gonçalves", telefone: "5547999990001" }, de: "2026-11-01", ate: "2026-11-30",
      linhas: [{ numero: "OS-00129", data: "2026-11-10", servico: "Baterias", valor: 300 }], total: 300, texto });
  assertStringIncludes(cartao, "5547999990001");
  assertStringIncludes(cartao, texto);
  assertStringIncludes(cartao, "sem o preço do serviço");
  const semTelefone = textoDoCartaoDoResumo({ id: "p1", nome: "Alex", telefone: "" }, "novembro de 2026",
    { favorecido: { id: "p1", nome: "Alex", telefone: null }, de: "2026-11-01", ate: "2026-11-30", linhas: [], total: 0, texto: "" });
  assertStringIncludes(semTelefone, "SEM TELEFONE NO CADASTRO");
});

Deno.test("assunto: pedido corrigido só substitui o da mesma pessoa e do mesmo serviço", () => {
  // 04/12/2026: a OS também vem pelo cliente, e o lote é um assunto (comissao-servico-cliente_test.ts)
  assertEquals(ASSUNTO_DAS_ACOES.lancar_comissao_servico, ["comissionado", "os", "cliente", "servico", "lancamentos"]);
  assertEquals(ASSUNTO_DAS_ACOES.enviar_folha_comissao, ["comissionado", "documento", "para", "mes"]);
});

Deno.test("reenvio: o papel corrigido muda a chave do envio (o mesmo papel em 2 min não sai de novo)", () => {
  assertEquals(impressaoDoTexto("Total: R$ 300,00"), impressaoDoTexto("Total: R$ 300,00"));
  assertEquals(impressaoDoTexto("Total: R$ 300,00") === impressaoDoTexto("Total: R$ 250,00"), false);
});

Deno.test("nunca sem o SIM: as duas estão na lista do sempre-com-confirmação", async () => {
  const { NEVER_AUTONOMOUS } = await import("../autonomy-policy.ts");
  assertEquals(NEVER_AUTONOMOUS.has("lancar_comissao_servico"), true);
  assertEquals(NEVER_AUTONOMOUS.has("enviar_folha_comissao"), true);
});

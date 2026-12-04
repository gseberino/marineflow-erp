import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dirname, fromFileUrl, join } from "https://deno.land/std@0.224.0/path/mod.ts";
import { FakeTime } from "https://deno.land/std@0.224.0/testing/time.ts";
import {
  buildOrderHTML,
  buildPDFFilename,
  nomeReduzidoDoCliente,
  tituloParaImpressao,
  DEFAULT_PDF_OPTIONS,
  SELO_CANCELADO,
  opcoesPadraoDoDocumento,
  type PDFData,
  type PDFOptions,
  ultimoDiaDaValidade,
  validadeDoOrcamento,
} from "./documento.ts";
import {
  AGORA,
  ORCAMENTO,
  ORCAMENTO_COM_CANCELADO,
  ORCAMENTO_COM_PARCELAS,
  OS_COM_PAGAMENTO,
  SECAO_INTEIRA_CANCELADA,
  VALIDADE_POR_DATA,
} from "./amostras.ts";

// A metade Deno da paridade (a outra é src/lib/pdf-paridade-fuso.test.ts, no vitest).
//
// O assistente do WhatsApp gera o PDF numa Edge Function. Este teste roda o desenho do
// documento no Deno e compara com as MESMAS referências que o teste do navegador usa: se os
// dois passam, o orçamento que o dono recebe no WhatsApp é o que ele baixaria na tela.
//
// A independência de FUSO é provada do lado do vitest, que troca `process.env.TZ` entre
// quatro fusos (o Node respeita). O Deno no Windows IGNORA a variável TZ — conferido em
// 25/09/2026: `TZ=UTC deno eval` continua em Brasília —, então aqui o que se prova é outra
// coisa: que o motor do Deno (Intl, ICU) formata moeda e data byte a byte como o do Node.
// Num Linux, `TZ=UTC deno test --allow-read supabase/functions/_shared/pdf/` roda no fuso
// da Edge Function de verdade.

// fromFileUrl e não `new URL(...).pathname`: o caminho deste repo tem espaço ("Claude Code").
const REFERENCIA = join(dirname(fromFileUrl(import.meta.url)), "__referencia__");
const ler = (arquivo: string) => Deno.readTextFileSync(join(REFERENCIA, arquivo)).replace(/\r\n/g, "\n");

Deno.test("orçamento no Deno = referência do navegador", () => {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    const html = buildOrderHTML(ORCAMENTO, { ...DEFAULT_PDF_OPTIONS, validity: { mode: "days", days: 7 } });
    assertEquals(html, ler("orcamento.html"));
  } finally {
    tempo.restore();
  }
});

Deno.test("OS com pagamento no Deno = referência do navegador", () => {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    assertEquals(buildOrderHTML(OS_COM_PAGAMENTO, { ...DEFAULT_PDF_OPTIONS }), ler("os-com-pagamento.html"));
  } finally {
    tempo.restore();
  }
});

Deno.test("orçamento com parcelas e validade por data no Deno = referência do navegador", () => {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    const html = buildOrderHTML(ORCAMENTO_COM_PARCELAS, { ...DEFAULT_PDF_OPTIONS, validity: VALIDADE_POR_DATA });
    assertEquals(html, ler("orcamento-parcelas.html"));
  } finally {
    tempo.restore();
  }
});

// A validade tem uma função só (26/09/2026): o envio pela tela e o portal saíam com "Válido
// por 15 dias" fixo porque não passavam validade nenhuma, e o gerador caía no literal.
Deno.test("validadeDoOrcamento: a do orçamento, senão a da empresa, senão 15", () => {
  assertEquals(validadeDoOrcamento(7, { quote_validity_days: "3" }), { mode: "days", days: 7 });
  assertEquals(validadeDoOrcamento(null, { quote_validity_days: "3" }), { mode: "days", days: 3 });
  assertEquals(validadeDoOrcamento(undefined, {}), { mode: "days", days: 15 });
  // sujeira na configuração não vira "Válido por NaN dias"
  assertEquals(validadeDoOrcamento(0, { quote_validity_days: "lixo" }), { mode: "days", days: 15 });
  assertEquals(validadeDoOrcamento(null, null), { mode: "days", days: 15 });
});

Deno.test("o 'até' do PDF é o último dia do aviso de vencimento (R19)", () => {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    // Com a validade vinda da função, o documento é byte a byte a referência ("até 01/10/2026").
    const validity = validadeDoOrcamento(ORCAMENTO.serviceOrder.quote_validity_days, { quote_validity_days: "3" });
    assertEquals(buildOrderHTML(ORCAMENTO, { ...DEFAULT_PDF_OPTIONS, validity }), ler("orcamento.html"));
    // E o último dia que o motor de tarefas usa é o mesmo 01/10 — criado às 23h30 de 24/09.
    assertEquals(ultimoDiaDaValidade(ORCAMENTO.serviceOrder, {}), "2026-10-01");
    assertEquals(ler("orcamento.html").includes("(até 01/10/2026)"), true);
  } finally {
    tempo.restore();
  }
});

/** A linha de validade que o orçamento imprime com esta `validity`. */
const linhaDeValidade = (validity: PDFOptions["validity"], dados = ORCAMENTO) =>
  /Válido[^<]*/.exec(buildOrderHTML(dados, { ...DEFAULT_PDF_OPTIONS, validity }))?.[0];

// A normalização mora DENTRO do gerador (26/09/2026): o diálogo mandava `Number(x) || padrão`
// (-1 e 2.5 passavam), e qualquer caminho novo que esquecesse de normalizar imprimiria lixo.
// ORCAMENTO foi emitido às 23h30 de 24/09 (Brasília).
Deno.test("getValidityText: número inválido nunca vai impresso", () => {
  assertEquals(linhaDeValidade({ mode: "days", days: -1 }), "Válido por 15 dias (até 09/10/2026)");
  assertEquals(linhaDeValidade({ mode: "days", days: 0 }), "Válido por 15 dias (até 09/10/2026)");
  assertEquals(linhaDeValidade({ mode: "days", days: 2.5 }), "Válido por 2 dias (até 26/09/2026)");
  // 1e9 lançava RangeError na soma de datas e derrubava a geração do PDF
  assertEquals(linhaDeValidade({ mode: "days", days: 1e9 }), "Válido por 15 dias (até 09/10/2026)");
  assertEquals(linhaDeValidade({ mode: "days", days: 1 }), "Válido por 1 dia (até 25/09/2026)");
  assertEquals(linhaDeValidade(undefined), "Válido por 15 dias (até 09/10/2026)");
});

Deno.test("getValidityText: data específica vazia ou inexistente usa os dias, não o literal", () => {
  // o diálogo manda {mode:'date', days, date:''} quando se marca "Data específica" e não se
  // escolhe a data: antes saía "Válido por 15 dias." com 7 no campo de dias
  assertEquals(linhaDeValidade({ mode: "date", days: 7, date: "" }), "Válido por 7 dias (até 01/10/2026)");
  assertEquals(linhaDeValidade({ mode: "date", days: 7, date: "2026-02-31" }), "Válido por 7 dias (até 01/10/2026)");
  assertEquals(linhaDeValidade({ mode: "date", date: "2026-10-10" }), "Válido até 10/10/2026");
});

// O PDF ignorava quote_validity_date e a R19 a respeitava: o cliente lia "Válido por 7 dias
// (até 01/10)" e o aviso de vencido saía depois de 10/10. Agora os dois saem de
// validadeDoOrcamento.
Deno.test("data fixa: o PDF imprime a MESMA data que a R19 usa", () => {
  const comDataFixa = {
    ...ORCAMENTO,
    serviceOrder: { ...ORCAMENTO.serviceOrder, quote_validity_days: 7, quote_validity_date: "2026-10-10" },
  };
  const opcoes = opcoesPadraoDoDocumento({ quote_validity_days: "3" }, "quote", comDataFixa.serviceOrder);
  assertEquals(opcoes.validity, { mode: "date", date: "2026-10-10", days: 7 });
  assertEquals(ultimoDiaDaValidade(comDataFixa.serviceOrder, { quote_validity_days: "3" }), "2026-10-10");
  assertEquals(linhaDeValidade(opcoes.validity, comDataFixa), "Válido até 10/10/2026");
});

Deno.test("opcoesPadraoDoDocumento: padrão da EMPRESA (não o de fábrica), via do cliente, validade só no orçamento", () => {
  const ajustes = {
    quote_validity_days: "3",
    pdf_options_quote: JSON.stringify({ showTerms: false, hideFinancials: true }),
    pdf_options_service_order: JSON.stringify({ showTerms: false, hideFinancials: true }),
  };
  const orcamento = opcoesPadraoDoDocumento(ajustes, "quote", { quote_validity_days: 7 });
  assertEquals(orcamento.showTerms, false); // DEFAULT_PDF_OPTIONS diria true
  assertEquals(orcamento.hideFinancials, false); // documento sem diálogo vai para o cliente
  assertEquals(orcamento.validity, { mode: "days", days: 7 });
  // sem a ordem (ou sem validade nela): a da empresa
  assertEquals(opcoesPadraoDoDocumento(ajustes, "quote").validity, { mode: "days", days: 3 });
  const os = opcoesPadraoDoDocumento(ajustes, "service_order", { quote_validity_days: 7 });
  assertEquals(os.showTerms, false);
  assertEquals(os.hideFinancials, false);
  assertEquals(os.validity, undefined);
});

// ─── Retorno F4 (P12.2): a via reduzida do PDF ao parceiro ───────────────────────────────────────────────────────
// Nome e inicial do cliente, sem CPF/CNPJ, telefone, e-mail nem endereço; o nome do arquivo e o título só com tipo e
// número. A opção nunca vem de app_settings: só por argumento. Desligada, nada muda (as referências acima já provam).

Deno.test("via reduzida: o HTML não traz CPF, fone, e-mail nem endereço sintéticos, e o nome sai com a inicial", () => {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    const sintetico = {
      ...ORCAMENTO,
      client: { name: "João Pedro Silva", cpf_cnpj: "123.456.789-09", phone: "(47) 98888-4321", email: "joao.silva@exemplo.com", address: "Rua Inventada, 77, Itajaí" },
    };
    const html = buildOrderHTML(sintetico, { ...DEFAULT_PDF_OPTIONS, validity: { mode: "days", days: 7 }, ocultarDadosDoCliente: true });
    for (const dado of ["123.456.789-09", "98888-4321", "joao.silva@exemplo.com", "Rua Inventada", "João Pedro Silva", "Pedro Silva", "CPF/CNPJ"]) {
      assertEquals(html.includes(dado), false, dado);
    }
    // "Fone:" e "Email:" ainda aparecem no cabeçalho da empresa; no card do cliente, não
    const ini = html.indexOf("Informações do Cliente");
    const card = html.slice(ini, html.indexOf('<div class="card">', ini));
    for (const rotulo of ["Fone:", "Email:", "CPF/CNPJ:"]) assertEquals(card.includes(rotulo), false, rotulo);
    assertEquals(card.includes("João S."), true);
    assertEquals(html.includes("João S."), true);
    // a mesma montagem com a opção desligada traz tudo, como sempre
    const inteiro = buildOrderHTML(sintetico, { ...DEFAULT_PDF_OPTIONS, validity: { mode: "days", days: 7 } });
    for (const dado of ["123.456.789-09", "98888-4321", "joao.silva@exemplo.com", "Rua Inventada", "João Pedro Silva"]) {
      assertEquals(inteiro.includes(dado), true, dado);
    }
  } finally {
    tempo.restore();
  }
});

// Revisão de 10/11 (seguranca-pdf): o card da unidade também é reduzido. O nome da unidade às vezes é a placa (3 dos 44
// motorhomes) ou o nome do dono, e a placa é dado pessoal (P4.1): ficam só o tipo, o fabricante, o modelo e o ano.
Deno.test("via reduzida: o card da unidade só com o tipo, sem o nome da unidade nem a placa sintética", () => {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    const sintetico = { ...ORCAMENTO, vessel: { ...ORCAMENTO.vessel, name: "ABC1D23", registration: "XYZ9K87" } };
    const cardDaUnidade = (html: string) => {
      const ini = html.indexOf("Embarcação ou veículo e local");
      return html.slice(ini, html.indexOf('<div class="card pdf-texto"', ini));
    };
    const html = buildOrderHTML(sintetico, { ...DEFAULT_PDF_OPTIONS, validity: { mode: "days", days: 7 }, ocultarDadosDoCliente: true });
    for (const dado of ["ABC1D23", "XYZ9K87"]) assertEquals(html.includes(dado), false, dado);
    const card = cardDaUnidade(html);
    assertEquals(card.includes(">Lancha</div>"), true, card);
    assertEquals(card.includes("Schaefer V33 (2021)"), true, card);
    assertEquals(card.includes("Inscrição"), false, card);
    // desligada, o nome da unidade e a placa voltam, como sempre
    const inteiro = cardDaUnidade(buildOrderHTML(sintetico, { ...DEFAULT_PDF_OPTIONS, validity: { mode: "days", days: 7 } }));
    for (const dado of ["Lancha: ABC1D23", "Inscrição: XYZ9K87"]) assertEquals(inteiro.includes(dado), true, dado);
  } finally {
    tempo.restore();
  }
});

Deno.test("via reduzida: nome do arquivo e título só com tipo e número; desligada, igual ao de sempre", () => {
  const dados = { ...ORCAMENTO, documentType: "quote" as const, client: { name: "João Pedro Silva" } };
  assertEquals(buildPDFFilename(dados, { ...DEFAULT_PDF_OPTIONS, ocultarDadosDoCliente: true }), `Orcamento_${String(ORCAMENTO.serviceOrder.service_order_number).replace("Ç", "C")}.pdf`);
  assertEquals(tituloParaImpressao(dados, { ...DEFAULT_PDF_OPTIONS, ocultarDadosDoCliente: true }).includes("Joao"), false);
  assertEquals(buildPDFFilename(dados, { ...DEFAULT_PDF_OPTIONS }), buildPDFFilename(dados, { ...DEFAULT_PDF_OPTIONS, ocultarDadosDoCliente: false }));
  assertEquals(buildPDFFilename(dados, { ...DEFAULT_PDF_OPTIONS }).includes("Joao-Pedro-Silva"), true);
});

Deno.test("via reduzida: nome de uma palavra só fica inteiro; nunca vem de app_settings", () => {
  assertEquals(nomeReduzidoDoCliente("João"), "João");
  assertEquals(nomeReduzidoDoCliente("  Ana   maria  souza "), "Ana S.");
  assertEquals(nomeReduzidoDoCliente(""), "Cliente");
  const ajustes = { pdf_options_quote: JSON.stringify({ ocultarDadosDoCliente: true }) };
  assertEquals(opcoesPadraoDoDocumento(ajustes, "quote").ocultarDadosDoCliente, undefined);
  assertEquals("ocultarDadosDoCliente" in DEFAULT_PDF_OPTIONS, false);
});

Deno.test("via reduzida desligada: o HTML é o mesmo, caractere por caractere", () => {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    const base = { ...DEFAULT_PDF_OPTIONS, validity: { mode: "days" as const, days: 7 } };
    assertEquals(buildOrderHTML(ORCAMENTO, { ...base, ocultarDadosDoCliente: false }), ler("orcamento.html"));
    assertEquals(buildOrderHTML(OS_COM_PAGAMENTO, { ...DEFAULT_PDF_OPTIONS, ocultarDadosDoCliente: false }), ler("os-com-pagamento.html"));
  } finally {
    tempo.restore();
  }
});

// ═══ Item cancelado a pedido do cliente (F3, 04/12/2026) ═══════════════════════════════════════════════════════════
// Riscado no lugar (IC-01, A1), fora da soma, com a nota embaixo; na via de execução, "não executar" sem valor (IC-05).
// Sem cancelado, nada muda — as três referências acima são a prova; aqui, o invariante: lista vazia = sem a chave.

function gerar(data: Parameters<typeof buildOrderHTML>[0], opcoes: PDFOptions): string {
  const tempo = new FakeTime(new Date(AGORA));
  try {
    return buildOrderHTML(data, opcoes);
  } finally {
    tempo.restore();
  }
}
const OPCOES_DO_ORCAMENTO: PDFOptions = { ...DEFAULT_PDF_OPTIONS, validity: { mode: "days", days: 7 } };

Deno.test("item cancelado: lista vazia sai byte a byte igual a sem a chave (as referências não mudam)", () => {
  assertEquals(
    gerar({ ...ORCAMENTO, servicosCancelados: [], pecasCanceladas: [] }, OPCOES_DO_ORCAMENTO),
    ler("orcamento.html"),
  );
  assertEquals(gerar({ ...OS_COM_PAGAMENTO, servicosCancelados: [], pecasCanceladas: [] }, { ...DEFAULT_PDF_OPTIONS }), ler("os-com-pagamento.html"));
});

Deno.test("item cancelado: riscado NO LUGAR, com o selo fora do risco, e fora do total", () => {
  const html = gerar(ORCAMENTO_COM_CANCELADO, { ...OPCOES_DO_ORCAMENTO, showDiscount: true });
  const a = html.indexOf("Instalação elétrica");
  const b = html.indexOf("Troca do guincho de âncora");
  const c = html.indexOf("Comissionamento");
  assert(a > 0 && a < b && b < c, "o serviço cancelado sai entre os dois vivos, onde estava");
  assertStringIncludes(html, `<span style="text-decoration:line-through;">Troca do guincho de âncora</span>${SELO_CANCELADO}`);
  // A soma da tabela é só dos vivos: 4.000 + 2.000.
  // O R$ sai com espaço não separável (U+00A0): normaliza antes de procurar.
  const texto = html.replace(/\u00a0/g, " ");
  assert(/Total dos serviços<\/td>[\s\S]*?R\$ 6\.000,00/.test(texto), "Total dos serviços = R$ 6.000,00");
  assert(/Total das peças e materiais<\/td>[\s\S]*?R\$ 13\.000,00/.test(texto), "Total das peças = R$ 13.000,00");
  // O desconto do cancelado não abre a coluna Desconto (os vivos não têm desconto).
  assert(!html.includes(">Desconto</th>"), "desconto só no cancelado não abre coluna");
  // A nota, com a data de Brasília (01h30 UTC do dia 26 = 22h30 do dia 25) e o valor de cada seção.
  assertStringIncludes(texto, "1 item cancelado a pedido do cliente em 25/09/2026 (R$ 4.950,00) não entra no total.");
  assertStringIncludes(texto, "1 item cancelado a pedido do cliente em 25/09/2026 (R$ 7.500,00) não entra no total.");
  assertStringIncludes(html, `<span style="text-decoration:line-through;">Guincho 1000 W</span>${SELO_CANCELADO}`);
});

Deno.test("item cancelado: com desconto e sem a coluna Desconto, o unitário sai líquido (2 × R$ 450 = R$ 900, nunca 2 × R$ 500)", () => {
  // Revisão da F3: a coluna Desconto olha só os vivos. Sem ela, o unitário de tabela com o total líquido não fechava
  // ("2 un. | R$ 500,00 | R$ 900,00") — o mesmo erro que os vivos tiveram em 14/11. Unitário = total ÷ qtd.
  const dado: PDFData = {
    ...ORCAMENTO,
    servicosCancelados: [{
      name: 'Polimento do casco', billing_unit: 'unit', quantity: 2, unit_price: 500, discount_amount: 100, line_total: 900,
      cancelado_em: '2026-09-26T13:00:00.000Z', depoisDe: 1,
    }],
    pecasCanceladas: [{
      name: 'Cera náutica', sku: 'CER-1', quantity: 2, unit_price: 500, discount_amount: 100, line_total: 900,
      cancelado_em: '2026-09-26T13:00:00.000Z', depoisDe: 0,
    }],
  };
  for (const showDiscount of [true, false]) {
    const texto = gerar(dado, { ...OPCOES_DO_ORCAMENTO, showDiscount }).replace(/\u00a0/g, " ");
    assert(!texto.includes(">Desconto</th>"), "os vivos não têm desconto: sem coluna");
    for (const nome of ["Polimento do casco", "Cera náutica"]) {
      const inicio = texto.indexOf(nome);
      assert(inicio > 0, nome);
      const linha = texto.slice(inicio, texto.indexOf("</tr>", inicio));
      assertStringIncludes(linha, "R$ 450,00", `${nome} (showDiscount=${showDiscount})`);
      assertStringIncludes(linha, "R$ 900,00");
      assert(!linha.includes("R$ 500,00"), `${nome}: unitário de tabela sem a coluna que explica a diferença`);
    }
  }
});

Deno.test("item cancelado: seção inteira cancelada mostra a tabela riscada, sem linha de total", () => {
  const html = gerar(SECAO_INTEIRA_CANCELADA, { ...DEFAULT_PDF_OPTIONS });
  assertStringIncludes(html, `<span style="text-decoration:line-through;">Troca de baterias</span>${SELO_CANCELADO}`);
  assert(!html.includes("Total dos serviços"), "sem serviço vivo, não há total da seção");
  assertStringIncludes(html, "1 item cancelado a pedido do cliente em 20/09/2026");
});

Deno.test("item cancelado: na via de execução, sem valor nenhum e \"não executar\"", () => {
  const html = gerar(SECAO_INTEIRA_CANCELADA, { ...DEFAULT_PDF_OPTIONS, hideFinancials: true });
  assertStringIncludes(html, "1 item cancelado a pedido do cliente em 20/09/2026: não executar.");
  const nota = html.slice(html.indexOf("1 item cancelado"), html.indexOf("não executar."));
  assert(!nota.includes("R$"), "a nota da via de execução não tem valor");
});

Deno.test("item cancelado: nenhum style=\"…\" fecha antes da hora (aspas duplas dentro do atributo)", () => {
  // O achado do protótipo: FONTE_DOS_TITULOS tem aspas duplas e, dentro de style="…", fechava o atributo — o resto do
  // estilo virava lixo grudado ("…font-family:"Archivo", …"). Depois do fecha-aspas vem espaço, > ou / — nunca letra.
  for (const html of [
    gerar(ORCAMENTO_COM_CANCELADO, { ...OPCOES_DO_ORCAMENTO, showDiscount: true }),
    gerar(ORCAMENTO_COM_CANCELADO, { ...OPCOES_DO_ORCAMENTO, showProductImages: true }),
    gerar(SECAO_INTEIRA_CANCELADA, { ...DEFAULT_PDF_OPTIONS }),
    gerar(SECAO_INTEIRA_CANCELADA, { ...DEFAULT_PDF_OPTIONS, hideFinancials: true }),
  ]) {
    assertEquals(html.match(/style="[^"]*"[A-Za-z]/g) ?? [], []);
  }
});

Deno.test("item cancelado: o motivo nunca vai ao papel (IC-07)", () => {
  const comMotivo = {
    ...ORCAMENTO_COM_CANCELADO,
    servicosCancelados: ORCAMENTO_COM_CANCELADO.servicosCancelados!.map((s) => ({ ...s, motivo: "MOTIVO-SECRETO" })),
  };
  assert(!gerar(comMotivo, OPCOES_DO_ORCAMENTO).includes("MOTIVO-SECRETO"));
});

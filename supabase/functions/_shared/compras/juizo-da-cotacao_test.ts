// O juízo da cotação (17/12/2026). O que estes testes protegem — as perguntas do Gustavo:
//  1. "Ele sai cobrando todos, sendo que já fechei em um deles?" Não: a conversa mostra a compra fechada ("Pode
//     fazer", comprovante) → ninguém da cotação é cobrado e o dono recebe a frase para registrar o fechamento.
//  2. "Ele sabe que não deve dizer que fechou em outro lugar?" Quem não foi escolhido e pergunta pelo pedido recebe só
//     o agradecimento neutro fixo — sem concorrente, sem preço — e só quando o vencedor está provado.
//  3. A IA só veta: "comprada" com trecho que não está na conversa vira incerto (e incerto não cobra); cobrança só sai
//     com o juízo da conversa como ela está agora dizendo que pode.
//  4. O modo seco não manda nada a ninguém e anota o que faria.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bancoFalso, type Linha } from "./banco-falso.ts";
import {
  type Candidato, type FornecedorDoJuizo, horaDeCobrar, juizoConferido, juizoDoBanco, juizoParaOBanco, quemCobrar,
  TEXTO_NEUTRO, TIPO_DO_JUIZO,
} from "./juizo-da-cotacao.ts";
import { semAsDecididas } from "./resposta-de-cotacao.ts";
import { rodada } from "../../cotacao-sozinha/rodada.ts";

const DONO = "5547999990000";
const ASSINANTE = "11111111-1111-4111-8111-111111111111";
const FA = "5547333300011", FB = "5547333300022", FC = "5547333300033";

const msg = (id: string, phone: string, direction: string, body: string, occurred_at: string, message_type = "text") =>
  ({ id, phone_normalized: phone, direction, body, occurred_at, message_type });

const CONVERSA_ATRIUM = [
  msg("a0", FA, "outbound", "Olá! Preciso de orçamento da placa em acrílico preto (COT-00006)", "2026-12-15T18:11:00Z"),
  msg("a1", FA, "inbound", "aprovando até amanhã deixo pronto pra sexta\nvalor total para duas peças R$50,00", "2026-12-15T21:09:00Z"),
  msg("a2", FA, "outbound", "Pode fazer", "2026-12-15T22:38:00Z"),
  msg("a3", FA, "inbound", "Bom dia, formalizei o pedido", "2026-12-16T11:49:00Z"),
  msg("a4", FA, "outbound", "Está feito!", "2026-12-16T14:17:00Z"),
  msg("a5", FA, "inbound", "Boa Tarde, recebido, obrigado", "2026-12-16T20:00:00Z"),
];
const CONVERSA_ALLASER = [msg("b0", FB, "outbound", "Olá! Preciso de orçamento da placa em acrílico preto (COT-00006)", "2026-12-15T18:11:00Z")];
const CONVERSA_SETPRINT = [
  msg("c0", FC, "outbound", "Olá! Preciso de orçamento da placa em acrílico preto (COT-00006)", "2026-12-15T18:12:00Z"),
  msg("c1", FC, "inbound", "Boa tarde! E aí, vão fechar o pedido?", "2026-12-17T13:00:00Z"),
];

function tabelas(modo: string, conversas = [...CONVERSA_ATRIUM, ...CONVERSA_ALLASER, ...CONVERSA_SETPRINT]): Record<string, Linha[]> {
  return {
    quote_requests: [{ id: "q6", code: "COT-00006", status: "open", notes: "Placa do gerador", closed_at: null }],
    quote_request_sends: [
      { quote_request_id: "q6", supplier_id: "s-a", phone_normalized: FA, created_at: "2026-12-15T18:11:00Z" },
      { quote_request_id: "q6", supplier_id: "s-b", phone_normalized: FB, created_at: "2026-12-15T18:11:00Z" },
      { quote_request_id: "q6", supplier_id: "s-c", phone_normalized: FC, created_at: "2026-12-15T18:12:00Z" },
    ],
    quote_request_items: [{ id: "i1", quote_request_id: "q6", position: 1, description: "Placa em acrílico preto 5 mm, corte e gravação a laser", quantity: 2 }],
    suppliers: [
      { id: "s-a", name: "ATRIUM", trade_name: "Atrium Laser", opt_out_whatsapp: false },
      { id: "s-b", name: "ALLASER", trade_name: "Allaser", opt_out_whatsapp: false },
      { id: "s-c", name: "SETPRINT", trade_name: "Setprint", opt_out_whatsapp: false },
    ],
    whatsapp_messages: conversas,
    app_users: [{ phone_normalized: DONO }],
    payees: [],
    app_settings: [
      { key: "whatsapp_reminder_recipients", value: DONO }, { key: "voz_unica", value: "desligado" },
      { key: "cotacao_sozinha", value: modo }, { key: "ai_max_assinantes", value: ASSINANTE },
    ],
  };
}

/** O que a RPC cotacoes_em_aberto diria: Allaser parada desde o pedido, Setprint escreveu hoje. */
const RPC = (nome: string) =>
  nome === "cotacoes_em_aberto"
    ? [
      { cotacao: "COT-00006", quote_request_id: "q6", supplier_id: "s-b", fornecedor: "Allaser", fone: FB, situacao: "sem_resposta", pedido_em: "2026-12-15T18:11:00Z", parado_desde: "2026-12-15T18:11:00Z" },
      { cotacao: "COT-00006", quote_request_id: "q6", supplier_id: "s-c", fornecedor: "Setprint", fone: FC, situacao: "sem_preco_e_prazo", pedido_em: "2026-12-15T18:12:00Z", parado_desde: "2026-12-17T13:00:00Z" },
    ]
    : null;

function juizoDoPc(b: ReturnType<typeof bancoFalso>, data: unknown) {
  const job = (b.tabelas.ai_jobs ?? []).find((j) => (j.metadata as Linha)?.tipo === TIPO_DO_JUIZO);
  assert(job, "o juízo foi pedido ao PC");
  job.status = "completed";
  job.response = { data };
}

const COMPRADA_COM_ATRIUM = {
  compra: { situacao: "comprada", fornecedor: "F1", prova: "conversa", trecho: "Pode fazer", motivo: "a HBR aprovou e pagou" },
  fornecedores: [
    { ref: "F1", pode_cobrar: false, motivo: "já comprado", espera_ate: null, pergunta_sobre_pedido: false, trecho_pergunta: null, precisa_do_dono: false, motivo_do_dono: null },
    { ref: "F2", pode_cobrar: true, motivo: "nunca respondeu", espera_ate: null, pergunta_sobre_pedido: false, trecho_pergunta: null, precisa_do_dono: false, motivo_do_dono: null },
    { ref: "F3", pode_cobrar: false, motivo: "perguntou pelo pedido", espera_ate: null, pergunta_sobre_pedido: true, trecho_pergunta: "vão fechar o pedido?", precisa_do_dono: false, motivo_do_dono: null },
  ],
};

// ─── O juízo conferido (puro) ───────────────────────────────────────────────────────────────────────────────────────
const FS: FornecedorDoJuizo[] = [
  { ref: "F1", supplier_id: "s-a", nome: "Atrium Laser", conversa: CONVERSA_ATRIUM },
  { ref: "F2", supplier_id: "s-b", nome: "Allaser", conversa: CONVERSA_ALLASER },
  { ref: "F3", supplier_id: "s-c", nome: "Setprint", conversa: CONVERSA_SETPRINT },
];

Deno.test("juizoConferido: comprada só com o trecho da conversa do vencedor (ou registro); senão, incerto", () => {
  const ok = juizoConferido(COMPRADA_COM_ATRIUM, FS, new Set())!;
  assertEquals([ok.situacao, ok.vencedor, ok.prova, ok.trecho], ["comprada", "s-a", "conversa", "Pode fazer"]);
  assertEquals(ok.fornecedores.get("s-c")!.pergunta, "vão fechar o pedido?");

  const inventado = juizoConferido({ ...COMPRADA_COM_ATRIUM, compra: { ...COMPRADA_COM_ATRIUM.compra, trecho: "pagamento confirmado" } }, FS, new Set())!;
  assertEquals([inventado.situacao, inventado.vencedor, inventado.rebaixado], ["incerto", null, "comprada sem prova conferida"]);

  // O trecho existe, mas na conversa de OUTRO fornecedor: não prova a compra com o F2.
  const outro = juizoConferido({ ...COMPRADA_COM_ATRIUM, compra: { ...COMPRADA_COM_ATRIUM.compra, fornecedor: "F2" } }, FS, new Set())!;
  assertEquals(outro.situacao, "incerto");

  const registro = juizoConferido({ ...COMPRADA_COM_ATRIUM, compra: { situacao: "comprada", fornecedor: "F2", prova: "registro", trecho: null, motivo: "OC" } }, FS, new Set(["s-b"]))!;
  assertEquals([registro.situacao, registro.vencedor], ["comprada", "s-b"]);

  // Pergunta "inventada" (não está no que ele escreveu) não vale.
  const pergunta = juizoConferido({ ...COMPRADA_COM_ATRIUM, fornecedores: [{ ...COMPRADA_COM_ATRIUM.fornecedores[2], trecho_pergunta: "posso produzir?" }] }, FS, new Set())!;
  assertEquals(pergunta.fornecedores.get("s-c")!.pergunta, null);

  // Desistiu só com a frase da HBR.
  const desistiu = juizoConferido({ ...COMPRADA_COM_ATRIUM, compra: { situacao: "desistiu", fornecedor: null, prova: "nenhuma", trecho: "não vou mais precisar", motivo: "" } }, FS, new Set())!;
  assertEquals(desistiu.situacao, "incerto");

  assertEquals(juizoConferido({ compra: { situacao: "talvez" }, fornecedores: [] }, FS, new Set()), null);
  // Ida e volta pelo banco.
  assertEquals(juizoDoBanco(JSON.parse(JSON.stringify(juizoParaOBanco(ok))))!.fornecedores.get("s-c")!.pergunta, "vão fechar o pedido?");
});

Deno.test("quemCobrar: a IA só veta — sem juízo, juízo velho, comprada, incerto, data prometida ou 'não' = não cobra", () => {
  const c: Candidato = { quote_request_id: "q6", supplier_id: "s-b", fornecedor: "Allaser", fone: FB, situacao: "sem_resposta", pedido_em: "2026-12-15T18:11:00Z", numero: 0 };
  const agora = Date.parse("2026-12-17T14:00:00Z");
  const andamento = juizoConferido({ ...COMPRADA_COM_ATRIUM, compra: { situacao: "em_andamento", fornecedor: null, prova: "nenhuma", trecho: null, motivo: "" } }, FS, new Set())!;
  assertEquals(quemCobrar([c], null, false, agora)[0].cobrar, false);
  assertEquals(quemCobrar([c], andamento, false, agora)[0].cobrar, false);
  assertEquals(quemCobrar([c], andamento, true, agora)[0].cobrar, true);
  assertEquals(quemCobrar([c], juizoConferido(COMPRADA_COM_ATRIUM, FS, new Set()), true, agora)[0].motivo, "a compra já foi fechada (pela conversa ou pelo sistema)");
  andamento.fornecedores.get("s-b")!.espera_ate = "2026-12-18";
  assertStringIncludes(quemCobrar([c], andamento, true, agora)[0].motivo, "prometeu retornar até 18/12/2026");
  andamento.fornecedores.get("s-b")!.espera_ate = null;
  andamento.fornecedores.get("s-b")!.pode_cobrar = false;
  assertEquals(quemCobrar([c], andamento, true, agora)[0].cobrar, false);
});

Deno.test("horaDeCobrar: dia útil, das 9h às 17h59 de Brasília", () => {
  assertEquals(horaDeCobrar(Date.parse("2026-12-17T14:00:00Z")), true); // qui 11h
  assertEquals(horaDeCobrar(Date.parse("2026-12-17T11:59:00Z")), false); // qui 8h59
  assertEquals(horaDeCobrar(Date.parse("2026-12-17T21:00:00Z")), false); // qui 18h
  assertEquals(horaDeCobrar(Date.parse("2026-12-19T14:00:00Z")), false); // sáb
});

// ─── A rodada com a COT-00006 de verdade (Atrium já comprada) ───────────────────────────────────────────────────────
Deno.test("rodada: compra já fechada pela conversa = ninguém é cobrado, o dono recebe a frase do fechamento e quem perguntou recebe só o neutro", async () => {
  const b = bancoFalso(tabelas("ligado"), RPC);
  let r = await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  assertEquals([r.ok, r.juizos_pedidos, r.cobrancas], [true, 1, 0], JSON.stringify(r));
  // Sem o juízo, a Allaser (parada há 2 dias) não é cobrada.
  assertEquals(b.fila().length, 0);

  juizoDoPc(b, COMPRADA_COM_ATRIUM);
  r = await rodada(b.db, Date.parse("2026-12-17T14:10:00Z"));
  assertEquals([r.ok, r.juizos_aplicados, r.cobrancas, r.neutros, r.decididas], [true, 1, 0, 1, 1], JSON.stringify(r));
  const fila = b.fila();
  const aoDono = fila.filter((f) => f.phone_normalized === DONO);
  assertEquals(aoDono.length, 1);
  assertStringIncludes(String(aoDono[0].message), "a compra já foi fechada com *Atrium Laser*");
  assertStringIncludes(String(aoDono[0].message), "*fecha a COT-00006 com Atrium Laser*");
  // Setprint perguntou: só o neutro. Allaser e Atrium: nada.
  assertEquals(fila.filter((f) => f.phone_normalized === FC).map((f) => f.message), [TEXTO_NEUTRO]);
  assert(!fila.some((f) => f.phone_normalized === FB || f.phone_normalized === FA));
  assert(!/outro|concorr|R\$/.test(TEXTO_NEUTRO));
  // O diário tem o motivo de não cobrar a Allaser.
  const nao = (b.tabelas.cotacao_acoes ?? []).find((a) => a.tipo === "nao_cobra" && a.supplier_id === "s-b");
  assertEquals(nao?.motivo, "a compra já foi fechada (pela conversa ou pelo sistema)");

  // Rodadas seguintes não repetem nada.
  r = await rodada(b.db, Date.parse("2026-12-17T14:15:00Z"));
  assertEquals(b.fila().length, fila.length);
  // E o "Recebido, já retorno" do webhook não vai a cotação decidida.
  assertEquals(await semAsDecididas(b.db, [{ quote_request_id: "q6", codigo: "COT-00006", supplier_id: "s-c", fornecedor: "Setprint" }]), []);
});

Deno.test("rodada: 'comprada' com trecho inventado vira incerto — não cobra, não manda neutro, não avisa fechamento", async () => {
  const b = bancoFalso(tabelas("ligado"), RPC);
  await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  juizoDoPc(b, { ...COMPRADA_COM_ATRIUM, compra: { ...COMPRADA_COM_ATRIUM.compra, trecho: "pagamento confirmado, pode produzir" } });
  const r = await rodada(b.db, Date.parse("2026-12-17T14:10:00Z"));
  assertEquals([r.cobrancas, r.neutros, r.decididas], [0, 0, 0], JSON.stringify(r));
  assertEquals(b.fila().length, 0);
});

Deno.test("rodada: em andamento e o juízo diz que pode = cobra com texto fixo, 1 vez; mensagem nova dele = espera novo juízo", async () => {
  const b = bancoFalso(tabelas("ligado", [...CONVERSA_ALLASER, ...CONVERSA_SETPRINT]), RPC);
  await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  juizoDoPc(b, {
    compra: { situacao: "em_andamento", fornecedor: null, prova: "nenhuma", trecho: null, motivo: "esperando respostas" },
    fornecedores: [
      { ref: "F1", pode_cobrar: false, motivo: "sem conversa", espera_ate: null, pergunta_sobre_pedido: false, trecho_pergunta: null, precisa_do_dono: false, motivo_do_dono: null },
      { ref: "F2", pode_cobrar: true, motivo: "não respondeu o pedido de 15/12", espera_ate: null, pergunta_sobre_pedido: false, trecho_pergunta: null, precisa_do_dono: false, motivo_do_dono: null },
      { ref: "F3", pode_cobrar: false, motivo: "respondeu hoje", espera_ate: null, pergunta_sobre_pedido: true, trecho_pergunta: "vão fechar o pedido?", precisa_do_dono: false, motivo_do_dono: null },
    ],
  });
  const r = await rodada(b.db, Date.parse("2026-12-17T14:10:00Z"));
  assertEquals([r.cobrancas, r.neutros], [1, 0], JSON.stringify(r)); // em andamento: ninguém recebe o neutro
  const aoFornecedor = b.fila().filter((f) => f.phone_normalized === FB);
  assertEquals(aoFornecedor.map((f) => f.message), [
    "Olá! Aqui é o Gustavo, da HBR Systems. Sobre o orçamento que pedi em 15/12 (placa em acrílico preto 5 mm, COT-00006): consegue me passar o valor e o prazo? Obrigado!",
  ]);
  assertEquals((b.tabelas.cotacao_cobrancas ?? []).map((c) => [c.supplier_id, c.numero]), [["s-b", 1]]);
  // Uma mensagem nova da Allaser muda a conversa: o juízo antigo não vale mais para cobrar.
  b.tabelas.whatsapp_messages.push(msg("b1", FB, "inbound", "Oi, vou ver e te passo", "2026-12-18T14:00:00Z"));
  const r2 = await rodada(b.db, Date.parse("2026-12-18T15:00:00Z"));
  assertEquals([r2.cobrancas, r2.juizos_pedidos], [0, 1], JSON.stringify(r2));
});

Deno.test("rodada seca: nada sai para ninguém, nada é gravado em cotação; o diário mostra o que faria", async () => {
  const b = bancoFalso(tabelas("seco"), RPC);
  await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  juizoDoPc(b, COMPRADA_COM_ATRIUM);
  const r = await rodada(b.db, Date.parse("2026-12-17T14:10:00Z"));
  assertEquals([r.ok, r.modo, r.avisos], [true, "seco", 0], JSON.stringify(r));
  assertEquals(b.fila().length, 0);
  assertEquals(b.tabelas.quote_responses ?? [], []);
  const diario = (b.tabelas.cotacao_acoes ?? []).map((a) => [a.tipo, a.supplier_id ?? null]);
  assert(diario.some(([t]) => t === "aviso"), JSON.stringify(diario));
  assert(diario.some(([t, s]) => t === "neutro" && s === "s-c"), JSON.stringify(diario));
  assert(diario.some(([t, s]) => t === "nao_cobra" && s === "s-b"), JSON.stringify(diario));
  assert((b.tabelas.cotacao_acoes ?? []).every((a) => String(a.chave).startsWith("seco:") && a.modo === "seco"));
});

Deno.test("rodada: o que só o dono decide vai numa mensagem por cotação (com o orçamento em PDF sem preço); pagamento acorda à parte", async () => {
  const conversas = [
    msg("a0", FA, "outbound", "Olá! Preciso de orçamento da placa em acrílico preto (COT-00006)", "2026-12-15T18:11:00Z"),
    msg("a1", FA, "inbound", "Só tenho em 4 mm, serve?", "2026-12-16T10:00:00Z"),
    msg("b0", FB, "outbound", "Olá! Preciso de orçamento da placa em acrílico preto (COT-00006)", "2026-12-15T18:11:00Z"),
    msg("b1", FB, "inbound", "orcamento_placa.pdf", "2026-12-16T11:00:00Z", "document"),
    msg("c0", FC, "outbound", "Olá! Preciso de orçamento da placa em acrílico preto (COT-00006)", "2026-12-15T18:12:00Z"),
    msg("c1", FC, "inbound", "Fica R$80. Pode mandar o pix na chave 47999", "2026-12-16T12:00:00Z"),
  ];
  const rpc = (nome: string) =>
    nome === "cotacoes_em_aberto"
      ? [
        { cotacao: "COT-00006", quote_request_id: "q6", supplier_id: "s-b", fornecedor: "Allaser", fone: FB, situacao: "sem_preco", pedido_em: "2026-12-15T18:11:00Z", parado_desde: "2026-12-16T11:00:00Z" },
      ]
      : null;
  const b = bancoFalso(tabelas("ligado", conversas), rpc);
  let r = await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  // Sem o juízo, o PDF não acorda ninguém (pode ser cotação já fechada).
  assertEquals(b.fila().length, 0, JSON.stringify(r));
  const sem = { espera_ate: null, pergunta_sobre_pedido: false, trecho_pergunta: null };
  juizoDoPc(b, {
    compra: { situacao: "em_andamento", fornecedor: null, prova: "nenhuma", trecho: null, motivo: "comparando" },
    fornecedores: [
      { ref: "F1", pode_cobrar: false, motivo: "respondeu", ...sem, precisa_do_dono: true, motivo_do_dono: "só tem em 4 mm, pergunta se serve", pagamento: false },
      { ref: "F2", pode_cobrar: false, motivo: "mandou PDF", ...sem, precisa_do_dono: false, motivo_do_dono: null, pagamento: false },
      { ref: "F3", pode_cobrar: false, motivo: "respondeu", ...sem, precisa_do_dono: true, motivo_do_dono: "pede o pagamento de R$80 por pix", pagamento: true },
    ],
  });
  r = await rodada(b.db, Date.parse("2026-12-17T14:10:00Z"));
  const aoDono = b.fila().filter((f) => f.phone_normalized === DONO).map((f) => String(f.message));
  assertEquals(aoDono.length, 2, JSON.stringify(aoDono));
  const pagar = aoDono.find((m) => m.startsWith("💰"))!;
  assertEquals(pagar, "💰 *Setprint* (COT-00006): pede o pagamento de R$80 por pix");
  const resumo = aoDono.find((m) => m.startsWith("📦"))!;
  assertStringIncludes(resumo, "*COT-00006* (placa em acrílico preto 5 mm");
  assertStringIncludes(resumo, "• Atrium Laser: só tem em 4 mm, pergunta se serve");
  assertStringIncludes(resumo, "• Allaser: mandou o orçamento em foto ou PDF");
  assert(!resumo.includes("Setprint"));
  // Nada vai aos fornecedores e a rodada seguinte não repete.
  assert(!b.fila().some((f) => f.phone_normalized !== DONO));
  await rodada(b.db, Date.parse("2026-12-17T14:15:00Z"));
  assertEquals(b.fila().filter((f) => f.phone_normalized === DONO).length, 2);
});

Deno.test("rodada: incerto dito pela IA vai na próxima fixa uma vez; incerto por trecho inventado não avisa", async () => {
  const b = bancoFalso(tabelas("ligado"), RPC);
  await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  juizoDoPc(b, { ...COMPRADA_COM_ATRIUM, compra: { situacao: "incerto", fornecedor: null, prova: "nenhuma", trecho: null, motivo: "aprovou a Atrium e também pediu à Setprint." } });
  await rodada(b.db, Date.parse("2026-12-17T14:10:00Z"));
  const aoDono = b.fila().filter((f) => f.phone_normalized === DONO).map((f) => String(f.message));
  assertEquals(aoDono.length, 1, JSON.stringify(aoDono));
  assertStringIncludes(aoDono[0], "não está claro como ficou a compra — aprovou a Atrium e também pediu à Setprint.");
  assertEquals(b.fila().filter((f) => f.phone_normalized !== DONO).length, 0);
});

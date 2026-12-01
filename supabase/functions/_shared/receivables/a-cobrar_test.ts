// A lista "a cobrar" de todo dia (cobrança, fatia 4 — 01/12/2026). Casos do dado real de 01/12: Nelson (Pix maior que a
// conta, no Extrato pelo vínculo: fica fora), César (5.000 de 8.574,60 no Extrato), Lírio (132 dias), Rodrigo (vence
// depois de 7 dias: não entra), uma conta sem cliente, promessa e último aviso; vence hoje (Ana), na semana (Beto, 2
// contas; Caio coberto pelo Extrato) e no 8º dia (Davi: fora).
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type ContaAberta, type ContatoDeCobranca, enviarListaACobrar, lerListaACobrar, listaACobrar, MAX_CLIENTES, mensagemACobrar } from "./a-cobrar.ts";
import type { EntradaEsperando } from "./dinheiro-esperando.ts";
import { bancoFalso } from "./lembrete-de-vencimento-banco_test.ts";

const HOJE = "2026-12-01";
const conta = (id: string, client_id: string | null, nome: string | null, due_date: string, saldo: number): ContaAberta =>
  ({ id, client_id, nome, due_date, saldo });
const entrada = (clienteId: string, valor: number, contaId: string | null = null): EntradaEsperando =>
  ({ clienteId, valor, data: "2026-11-13", titulo: "Pix", contaId, pelaConta: !!contaId });

const CONTAS = [
  conta("n1", "nelson", "Nelson", "2026-11-14", 2110.06),
  conta("c1", "cesar", "César – Palazzo", "2026-11-17", 8178.6),
  conta("c2", "cesar", "César – Palazzo", "2026-11-20", 396),
  conta("l1", "lirio", "Lírio", "2026-07-22", 756),
  conta("r1", "rodrigo", "Rodrigo", "2026-12-19", 628.9),
  conta("j1", "jorge", "Jorge Girardon", "2026-11-28", 8085.32),
  conta("s1", null, null, "2026-11-25", 300),
];
const A_VENCER = [
  conta("a1", "ana", "Ana", "2026-12-01", 450),
  conta("b1", "beto", "Beto", "2026-12-04", 1000),
  conta("b2", "beto", "Beto", "2026-12-08", 200),
  conta("k1", "caio", "Caio", "2026-12-03", 700),
  conta("d1", "davi", "Davi", "2026-12-09", 900),
];
const ESPERANDO = [entrada("nelson", 2800, "n1"), entrada("cesar", 5000)];

Deno.test("quem entra, com quanto: o Extrato desconta (pelo vínculo e pelo cliente); a conta a vencer não entra no vencido", () => {
  const l = listaACobrar(CONTAS, ESPERANDO, [], HOJE);
  assertEquals(l.clientes.map((c) => [c.nome, c.aCobrar, c.noExtrato, c.contas, c.maiorAtraso]), [
    ["Jorge Girardon", 8085.32, 0, 1, 3],
    ["César – Palazzo", 3574.6, 5000, 2, 14],
    ["Lírio", 756, 0, 1, 132],
    ["Sem cliente no cadastro", 300, 0, 1, 6],
  ]);
  assertEquals(l.total, 12715.92);
  assertEquals(l.foraPeloExtrato, ["Nelson"]);
  assertEquals([l.venceHoje, l.venceNaSemana, l.ate], [[], [], "2026-12-08"]);
});

Deno.test("vence hoje e nos próximos 7 dias: por cliente, o mais próximo primeiro; o Extrato tira; o 8º dia não entra", () => {
  const l = listaACobrar([...CONTAS, ...A_VENCER], [...ESPERANDO, entrada("caio", 700)], [], HOJE);
  assertEquals(l.venceHoje.map((c) => [c.nome, c.valor]), [["Ana", 450]]);
  assertEquals(l.venceNaSemana.map((c) => [c.nome, c.valor, c.contas, c.vence]), [["Beto", 1200, 2, "2026-12-04"]]);
  assertEquals(l.venceNaSemana[0].ultimo, "2026-12-08");
  assertEquals([l.totalHoje, l.totalSemana, l.total], [450, 1200, 12715.92]);
  assertEquals(l.foraPeloExtrato, ["Caio", "Nelson"]);
  const texto = mensagemACobrar(l)!;
  assertStringIncludes(texto, "*Vence hoje:* R$ 450,00 (1 cliente)\n• Ana — R$ 450,00");
  assertStringIncludes(texto, "*Vence até terça, 08/12:* R$ 1.200,00 (1 cliente)\n• Beto — R$ 1.200,00 (2 contas, a 1ª sexta (04/12))");
  assertStringIncludes(texto, "falta a baixa: Caio e Nelson.");
  assert(!texto.includes("Davi") && !texto.includes("Rodrigo"));
});

Deno.test("sem vencido, mas com conta vencendo: a mensagem sai e diz que não há vencido", () => {
  const texto = mensagemACobrar(listaACobrar([A_VENCER[0], conta("x", "xavier", "Xavier", "2026-12-02", 80)], [], [], HOJE))!;
  assertStringIncludes(texto, "*Vencido:* nada em aberto.");
  assertStringIncludes(texto, "• Xavier — R$ 80,00 (amanhã)");
  assert(!texto.includes("cobra o"));
  // duas contas no mesmo dia: sem "a 1ª"
  const doisNoDia = mensagemACobrar(listaACobrar([conta("y1", "yara", "Yara", "2026-12-05", 10), conta("y2", "yara", "Yara", "2026-12-05", 20)], [], [], HOJE))!;
  assertStringIncludes(doisNoDia, "• Yara — R$ 30,00 (2 contas, sábado (05/12))");
});

Deno.test("promessa e último aviso: o mais novo de cada; promessa de mais de 30 dias some", () => {
  const contatos: ContatoDeCobranca[] = [
    { clienteId: "jorge", tipo: "promised", prometidoPara: "2026-12-05", em: "2026-11-29T12:00:00Z" },
    { clienteId: "jorge", tipo: "whatsapp_sent", prometidoPara: null, em: "2026-11-18T22:56:00Z" },
    { clienteId: "jorge", tipo: "whatsapp_sent", prometidoPara: null, em: "2026-11-10T12:00:00Z" },
    { clienteId: "lirio", tipo: "promised", prometidoPara: "2026-10-01", em: "2026-09-20T12:00:00Z" },
    { clienteId: "cesar", tipo: "promised", prometidoPara: "2026-11-28", em: "2026-11-21T12:00:00Z" },
  ];
  const l = listaACobrar(CONTAS, ESPERANDO, contatos, HOJE);
  const de = (nome: string) => l.clientes.find((c) => c.nome === nome)!;
  assertEquals([de("Jorge Girardon").promessa, de("Jorge Girardon").ultimoAviso], ["2026-12-05", "2026-11-18"]);
  assertEquals(de("Lírio").promessa, null);
  const texto = mensagemACobrar(l)!;
  assertStringIncludes(texto, "• Jorge Girardon — R$ 8.085,32 (venceu há 3 dias) · prometeu para 05/12 · último aviso 18/11");
  assertStringIncludes(texto, "• César – Palazzo — R$ 3.574,60 (2 contas, a mais antiga há 14 dias) · R$ 5.000,00 já no Extrato · prometeu para 28/11 (passou)");
});

Deno.test("o texto: cabeçalho com o dia, total, fora pelo Extrato e o caminho para cobrar", () => {
  const texto = mensagemACobrar(listaACobrar(CONTAS, ESPERANDO, [], HOJE))!;
  const linhas = texto.split("\n");
  assertEquals(linhas[0], "*A cobrar — terça, 01/12*");
  assertEquals(linhas[2], "*Vencido:* R$ 12.715,92 (4 clientes)");
  assertStringIncludes(texto, "• Lírio — R$ 756,00 (venceu há 132 dias)");
  assertStringIncludes(texto, "• Sem cliente no cadastro — R$ 300,00 (venceu há 6 dias)");
  assertStringIncludes(texto, "Fora da lista — o dinheiro já está no Extrato, falta a baixa: Nelson.");
  assertEquals(linhas[linhas.length - 1], "Para cobrar: *cobra o Jorge* — eu mostro a mensagem antes de mandar.");
  assert(!texto.includes("Rodrigo"));
});

Deno.test(`mais de ${MAX_CLIENTES} clientes: os maiores aparecem e o resto vira "e mais"`, () => {
  const muitas = Array.from({ length: MAX_CLIENTES + 2 }, (_, i) => conta(`x${i}`, `k${i}`, `Cliente ${i}`, "2026-11-20", 100 + i));
  const texto = mensagemACobrar(listaACobrar(muitas, [], [], HOJE))!;
  assertStringIncludes(texto, "• e mais 2 (R$ 201,00)");
  assert(texto.includes("Cliente 11") && !texto.includes("Cliente 0 "));
});

Deno.test("nada vencido nem vencendo: sem mensagem; só dinheiro no Extrato: a mensagem diz que falta a baixa", () => {
  assertEquals(mensagemACobrar(listaACobrar([conta("r1", "rodrigo", "Rodrigo", "2026-12-19", 628.9)], [], [], HOJE)), null);
  const so = mensagemACobrar(listaACobrar([CONTAS[0]], ESPERANDO, [], HOJE))!;
  assertStringIncludes(so, "*Vencido:* nada em aberto.");
  assertStringIncludes(so, "falta a baixa: Nelson.");
  assert(!so.includes("cobra o"));
});

// ── a leitura e o envio ──────────────────────────────────────────────────────────────────────────────────────────────

const SEGUNDA = "2026-11-30";
const AGORA = new Date("2026-11-30T10:30:00Z");
function banco(extra: Record<string, unknown[]> = {}, falhas: string[] = []) {
  return bancoFalso({
    receivables: [
      { id: "j1", client_id: "jorge", due_date: "2026-11-27", balance_amount: 8085.32, status: "pending", is_deposit: false, clients: { name: "Jorge Girardon" } },
      { id: "p1", client_id: "jorge", due_date: "2026-11-01", balance_amount: 0, status: "paid", is_deposit: false, clients: { name: "Jorge Girardon" } },
    ],
    finance_review_queue: [],
    collections: [{ id: "col1", client_id: "jorge" }],
    collection_contacts: [{ collection_id: "col1", contact_type: "whatsapp_sent", promised_date: null, created_at: "2026-11-18T22:56:00Z" }],
    app_settings: [],
    whatsapp_send_queue: [],
    ...extra,
  } as never, falhas);
}

Deno.test("a leitura junta contas abertas, nomes e contatos (a paga não entra)", async () => {
  const l = await lerListaACobrar(banco(), SEGUNDA);
  assertEquals(l.clientes.map((c) => [c.nome, c.aCobrar, c.ultimoAviso]), [["Jorge Girardon", 8085.32, "2026-11-18"]]);
});

Deno.test("todo dia: uma mensagem ao dono, 2 min depois da manhã, com a chave do dia", async () => {
  const db = banco();
  const r = await enviarListaACobrar(db, { agora: AGORA, hoje: SEGUNDA, dono: { phone: "5541999990000" } });
  assertEquals(r, { enviada: { vencido: 1, hoje: 0, semana: 0 } });
  const [tabela, linha] = db.chamadas.insert[0] as [string, Record<string, unknown>];
  assertEquals(tabela, "whatsapp_send_queue");
  assertEquals([linha.phone_normalized, linha.source, linha.dedupe_key, linha.scheduled_for], [
    "5541999990000", "cobranca_diaria", "cobranca_diaria:2026-11-30", "2026-11-30T10:32:00.000Z",
  ]);
  assertStringIncludes(String(linha.message), "*A cobrar — segunda, 30/11*");
  // e na terça também (antes só saía na segunda)
  const ter = banco();
  assertEquals(await enviarListaACobrar(ter, { agora: AGORA, hoje: "2026-12-01", dono: { phone: "5541999990000" } }), { enviada: { vencido: 1, hoje: 0, semana: 0 } });
  assertEquals((ter.chamadas.insert[0] as [string, Record<string, unknown>])[1].dedupe_key, "cobranca_diaria:2026-12-01");
});

Deno.test("desligada, sem dono ou sem nada: nada entra na fila", async () => {
  const dono = { phone: "5541999990000" };
  const off = banco({ app_settings: [{ key: "cobranca_lista_diaria", value: "off" }] });
  assertEquals(await enviarListaACobrar(off, { agora: AGORA, hoje: SEGUNDA, dono }), { pulou: "desligada" });
  assertEquals(await enviarListaACobrar(banco(), { agora: AGORA, hoje: SEGUNDA, dono: null }), { pulou: "sem_dono" });
  const vazio = banco({ receivables: [] });
  assertEquals(await enviarListaACobrar(vazio, { agora: AGORA, hoje: SEGUNDA, dono }), { pulou: "sem_nada" });
  for (const db of [off, vazio]) assertEquals(db.chamadas.insert.length, 0);
});

Deno.test("a 2ª vez no mesmo dia (a fila recusa pela chave) e a leitura que falha não lançam", async () => {
  const dono = { phone: "5541999990000" };
  const db = banco();
  const fromOriginal = db.from.bind(db);
  db.from = (t: string) => {
    const q = fromOriginal(t);
    if (t === "whatsapp_send_queue") q.insert = () => Promise.resolve({ data: null, error: { code: "23505", message: "duplicate key" } });
    return q;
  };
  assertEquals(await enviarListaACobrar(db, { agora: AGORA, hoje: SEGUNDA, dono }), { pulou: "ja_foi" });
  const quebrado = banco({}, ["finance_review_queue"]);
  const r = await enviarListaACobrar(quebrado, { agora: AGORA, hoje: SEGUNDA, dono });
  assert("erro" in r && r.erro.includes("Extrato"));
  assertEquals(quebrado.chamadas.insert.length, 0);
});

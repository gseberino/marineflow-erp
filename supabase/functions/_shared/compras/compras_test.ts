// Cotação pronta para a próxima vez (04/12/2026). O que estes testes protegem:
//  1. O TEXTO: um só (tela, tool e cartão do "sim"), igual letra por letra ao que saía antes.
//  2. ONDE COMPRAR: melhor por item, tudo num lugar (só pacote completo), dividindo (paradas com endereço), sem preço.
//  3. O AVISO "fornecedor respondeu": acha a cotação pelo número para onde ela saiu; cotação fechada ou velha não
//     avisa; um aviso por fornecedor por dia (a fila recusa a 2ª); desligável; com a voz única ligada, pelo portão.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildQuoteComparison } from "./comparacao-de-cotacao.ts";
import { enderecoParaBuscar, melhorCompra, nomeDoFornecedor } from "./melhor-compra.ts";
import { mensagemDaCotacao } from "./mensagem-da-cotacao.ts";
import { avisarRespostaDeCotacao, cotacoesQueEsperamEste, textoDoAvisoDeResposta } from "./resposta-de-cotacao.ts";

// ─── 1. O texto ──────────────────────────────────────────────────────────────────────────────
Deno.test("mensagemDaCotacao: o mesmo texto de antes (tela e tool), itens numerados, observação só se explícita", () => {
  const itens = [{ position: 1, quantity: 2, description: "Bateria Lítio 100Ah" }, { position: 2, quantity: 1, description: "Inversor 3000W" }];
  assertEquals(
    mensagemDaCotacao({ empresa: "HBR Marine", codigo: "COT-00005", itens }),
    "Olá, tudo bem? Aqui é da HBR Marine.\nGostaríamos de uma cotação (COT-00005):\n1. 2x Bateria Lítio 100Ah\n2. 1x Inversor 3000W\n\nObrigado!",
  );
  assertEquals(
    mensagemDaCotacao({ empresa: "", codigo: "COT-00006", itens: [{ description: "Tinta emborrachada", quantity: null }], observacao: "Pagamento à vista." }),
    "Olá, tudo bem? Aqui é da nossa empresa.\nGostaríamos de uma cotação (COT-00006):\n1. Tinta emborrachada\n\nPagamento à vista.\n\nObrigado!",
  );
});

// ─── 2. Onde comprar ─────────────────────────────────────────────────────────────────────────
const MARINE = { id: "s-m", name: "MARINE GROUP T1 LTDA", trade_name: "Marine Group T1", phone: "4733330001", address_line_1: "Rua Blumenau", address_number: "100", neighborhood: "Centro", city: "Itajaí", state: "SC" };
const ABT = { id: "s-a", name: "ABT COMERCIAL ELETRICA LTDA", trade_name: null, phone: "4733330002", address_line_1: "Av. Osvaldo Reis", address_number: "2000", address_complement: "loja 3", neighborhood: "Praia Brava", city: "Itajaí", state: "SC" };
const LONGE = { id: "s-l", name: "KAMELL", trade_name: null, phone: "2733330003", address_line_1: null, city: "Vila Velha" };

function cenario() {
  const itens = [
    { id: "i1", position: 1, description: "Fusível MEGA 150 A", quantity: 2, product_id: null },
    { id: "i2", position: 2, description: "Fusível MIDI 100 A", quantity: 4, product_id: null },
    { id: "i3", position: 3, description: "Atuador de trava 12 V", quantity: 1, product_id: null },
  ];
  const r = (id: string, s: string, i: string, p: number, prazo: number | null = null) =>
    ({ id, supplier_id: s, quote_request_item_id: i, unit_price: p, lead_time_days: prazo, confirmed: false, source: "text" });
  const respostas = [
    r("r1", "s-m", "i1", 30, 2), r("r2", "s-m", "i2", 20, 2), r("r3", "s-m", "i3", 90, 5), // completo: 60 + 80 + 90 = 230
    r("r4", "s-a", "i1", 25), r("r5", "s-a", "i2", 22), // parcial: 50 + 88
    r("r6", "s-l", "i3", 70), // parcial: 70
  ];
  const fornecedores = [MARINE, ABT, LONGE].map((s) => ({ id: s.id, name: nomeDoFornecedor(s) }));
  return buildQuoteComparison(itens, respostas, fornecedores);
}

Deno.test("melhorCompra: melhor por item, tudo num lugar só com pacote completo, dividindo com paradas e endereço", () => {
  const m = melhorCompra(cenario(), [MARINE, ABT, LONGE]);
  assertEquals(m.itens.map((i) => [i.n, i.melhor?.fornecedor, i.melhor?.total]), [
    [1, "ABT COMERCIAL ELETRICA LTDA", 50],
    [2, "Marine Group T1", 80],
    [3, "KAMELL", 70],
  ]);
  // Só a Marine cotou tudo: é ela o "tudo num lugar", com o maior prazo entre os itens.
  assertEquals(m.tudo_num_lugar, { fornecedor: "Marine Group T1", total: 230, prazo_max_dias: 5, onde_buscar: "Rua Blumenau, 100 — Centro, Itajaí/SC", telefone: "4733330001" });
  // Dividindo: 50 + 80 + 70 = 200, economia de 30, três paradas.
  assertEquals(m.dividindo?.total, 200);
  assertEquals(m.dividindo?.economia_vs_um_lugar, 30);
  assertEquals(m.dividindo?.paradas.map((p) => [p.fornecedor, p.itens, p.total, p.onde_buscar]), [
    ["KAMELL", [3], 70, null], // endereço não cadastrado: null (o assistente diz isso, não inventa)
    ["ABT COMERCIAL ELETRICA LTDA", [1], 50, "Av. Osvaldo Reis, 2000 (loja 3) — Praia Brava, Itajaí/SC"],
    ["Marine Group T1", [2], 80, "Rua Blumenau, 100 — Centro, Itajaí/SC"],
  ].sort((a, b) => (a[2] as number) - (b[2] as number)));
  assertEquals(m.sem_preco, []);
  assertEquals(m.incompletos.map((i) => i.cotou).sort(), ["1 de 3", "2 de 3"]);
});

Deno.test("melhorCompra: ninguém completo = sem 'tudo num lugar' e sem economia; item sem preço aparece", () => {
  const comp = buildQuoteComparison(
    [{ id: "i1", position: 1, description: "A", quantity: 1, product_id: null }, { id: "i2", position: 2, description: "B", quantity: 1, product_id: null }],
    [{ id: "r1", supplier_id: "s-a", quote_request_item_id: "i1", unit_price: 10, lead_time_days: null, confirmed: false, source: "text" }],
    [{ id: "s-a", name: "ABT" }],
  );
  const m = melhorCompra(comp, [ABT]);
  assertEquals(m.tudo_num_lugar, null);
  assertEquals(m.dividindo?.economia_vs_um_lugar, null);
  assertEquals(m.sem_preco, [2]);
  assertEquals(m.itens[1].melhor, null);
  // Nada respondido: nem paradas.
  assertEquals(melhorCompra(buildQuoteComparison([{ id: "i1", position: 1, description: "A", quantity: 1, product_id: null }], [], []), []).dividindo, null);
});

Deno.test("enderecoParaBuscar: sem rua = null; partes vazias somem", () => {
  assertEquals(enderecoParaBuscar({ id: "x", name: "X", address_line_1: "  ", city: "Itajaí" }), null);
  assertEquals(enderecoParaBuscar({ id: "x", name: "X", address_line_1: "Rua A" }), "Rua A");
  assertEquals(enderecoParaBuscar({ id: "x", name: "X", address_line_1: "Rua A", city: "Itajaí" }), "Rua A — Itajaí");
});

// ─── 3. O aviso "fornecedor respondeu" ──────────────────────────────────────────────────────
type Linha = Record<string, unknown>;
function bancoFalso(tabelas: Record<string, Linha[]>, rpc: (nome: string, args: Linha) => unknown = () => null) {
  const inseridos: Linha[] = [];
  const chaves = new Set<string>();
  const from = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let insercao: Linha | null = null;
    const run = () => {
      if (insercao) {
        const k = String(insercao.dedupe_key ?? "");
        if (tabela === "whatsapp_send_queue" && k && chaves.has(k)) return { data: null, error: { code: "23505", message: "duplicate key" } };
        if (k) chaves.add(k);
        inseridos.push({ tabela, ...insercao });
        return { data: null, error: null };
      }
      return { data: (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l))), error: null };
    };
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      insert: (v: Linha) => { insercao = v; return q; },
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[c])); return q; },
      gte: (c: string, v: string) => { filtros.push((l) => String(l[c]) >= v); return q; },
      limit: () => q,
      order: () => q,
      not: (c: string, _op: string, _v: unknown) => { filtros.push((l) => l[c] != null); return q; },
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, erro),
    };
    return q;
  };
  const rpcs: Array<{ nome: string; args: Linha }> = [];
  return {
    db: { from, rpc: (nome: string, args: Linha) => { rpcs.push({ nome, args }); return Promise.resolve({ data: rpc(nome, args), error: null }); } },
    inseridos, rpcs,
  };
}

const AGORA = new Date("2026-12-04T14:00:00Z"); // 11h em Brasília
const DONO = "5547999990000";
const FORN = "5547333300001";

function tabelasDoAviso(extra: Partial<Record<string, Linha[]>> = {}) {
  return {
    quote_request_sends: [
      { quote_request_id: "q7", supplier_id: "s-m", phone_normalized: FORN, created_at: "2026-12-03T12:00:00Z" },
      { quote_request_id: "q6", supplier_id: "s-m", phone_normalized: FORN, created_at: "2026-12-02T12:00:00Z" },
      { quote_request_id: "q1", supplier_id: "s-m", phone_normalized: FORN, created_at: "2026-09-01T12:00:00Z" }, // velha
    ],
    quote_requests: [
      { id: "q7", code: "COT-00007", status: "open" },
      { id: "q6", code: "COT-00006", status: "cancelled" },
      { id: "q1", code: "COT-00001", status: "open" },
    ],
    suppliers: [MARINE],
    app_settings: [{ key: "whatsapp_reminder_recipients", value: DONO }, { key: "voz_unica", value: "desligado" }],
    ...extra,
  } as Record<string, Linha[]>;
}

Deno.test("cotacoesQueEsperamEste: só as abertas, enviadas a ESTE número nos últimos 30 dias", async () => {
  const b = bancoFalso(tabelasDoAviso());
  assertEquals(await cotacoesQueEsperamEste(b.db, FORN, AGORA), [{ quote_request_id: "q7", codigo: "COT-00007", supplier_id: "s-m", fornecedor: "Marine Group T1" }]);
  assertEquals(await cotacoesQueEsperamEste(b.db, "5547000000000", AGORA), []);
});

Deno.test("avisarRespostaDeCotacao: um aviso por fornecedor por dia, ao dono, com a frase para o assistente ler", async () => {
  const b = bancoFalso(tabelasDoAviso());
  assertEquals(await avisarRespostaDeCotacao(b.db, FORN, "imageMessage", AGORA), 1);
  // O fornecedor manda mais duas mensagens no mesmo dia: a fila recusa (mesma chave) e nada novo sai.
  assertEquals(await avisarRespostaDeCotacao(b.db, FORN, "conversation", AGORA), 0);
  assertEquals(await avisarRespostaDeCotacao(b.db, FORN, "audioMessage", AGORA), 0);
  assertEquals(b.inseridos.length, 1);
  const fila = b.inseridos[0];
  assertEquals(fila.phone_normalized, DONO);
  assertEquals(fila.source, "aviso_cotacao");
  assertStringIncludes(String(fila.message), "*Marine Group T1* respondeu a cotação *COT-00007*. Mandou uma foto.");
  assertStringIncludes(String(fila.message), "lê a resposta da Marine Group T1");
  // Nunca vai ao próprio fornecedor, nem a número que não recebeu cotação.
  assertEquals(await avisarRespostaDeCotacao(b.db, "5547000000000", "conversation", AGORA), 0);
});

Deno.test("avisarRespostaDeCotacao: desligado pela chave, ou sem destinatário, não avisa", async () => {
  const off = bancoFalso(tabelasDoAviso({ app_settings: [{ key: "whatsapp_reminder_recipients", value: DONO }, { key: "whatsapp_aviso_resposta_cotacao", value: "false" }] }));
  assertEquals(await avisarRespostaDeCotacao(off.db, FORN, "conversation", AGORA), 0);
  const sem = bancoFalso(tabelasDoAviso({ app_settings: [] }));
  assertEquals(await avisarRespostaDeCotacao(sem.db, FORN, "conversation", AGORA), 0);
  assertEquals(off.inseridos.length + sem.inseridos.length, 0);
});

Deno.test("avisarRespostaDeCotacao: voz única ligada (como em produção) = pergunta ao portão; acordar sai pela fila do acorde, guardar não sai", async () => {
  const ligada = tabelasDoAviso({
    app_settings: [
      { key: "whatsapp_reminder_recipients", value: DONO },
      { key: "voz_unica", value: "ligado" }, { key: "resumo_formato", value: "novo" }, { key: "fechamento_formato", value: "ligado" },
    ],
    app_users: [{ id: "u-dono", role: "admin", active: true, ai_whatsapp_enabled: true, phone_normalized: DONO }],
  });
  for (const [decisao, esperado] of [["acordar", 1], ["guardar", 0]] as const) {
    const b = bancoFalso(structuredClone(ligada), (nome) => nome === "aviso_registrar" ? { ok: true, decisao, id: "av-1" } : null);
    const n = await avisarRespostaDeCotacao(b.db, FORN, "conversation", AGORA);
    const pediu = b.rpcs.find((r) => r.nome === "aviso_registrar");
    assert(pediu, "o portão tem de ser consultado");
    const p = pediu.args.p as Linha;
    assertEquals([p.modo, p.fonte, p.destino, p.assunto, p.chave], ["ligado", "resposta_cotacao", "acorde", "cotacao:s-m", "resposta_cotacao:s-m:2026-12-04"]);
    assertEquals(n, esperado, decisao);
    assertEquals(b.inseridos.length, esperado, decisao);
    if (esperado) assertEquals([b.inseridos[0].dedupe_key, b.inseridos[0].phone_normalized], ["aviso:av-1", DONO]);
  }
});

Deno.test("textoDoAvisoDeResposta: várias cotações abertas com o mesmo fornecedor", () => {
  const t = textoDoAvisoDeResposta("ABT", ["COT-00007", "COT-00008"], null);
  assert(t.startsWith("📦 *ABT* respondeu (cotações abertas com ele: *COT-00007*, *COT-00008*)."), t);
});

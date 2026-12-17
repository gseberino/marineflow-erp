// Cotação sozinha (17/12/2026). O que estes testes protegem:
//  1. A LEITURA: só passa preço cujo número está no trecho escrito pelo fornecedor (ou o total do item); trecho
//     inventado, cotação que não é dele e item que não existe caem fora; "não tenho nada" só com o trecho dele.
//  2. PRONTA PARA FECHAR: todos completos, ou os que faltam já cobrados 2 vezes e 24 h depois; o texto chama o dono só
//     para fechar.
//  3. O WEBHOOK: com a chave ligada, o fornecedor recebe "Recebido, obrigado! Já retorno." (um por dia), o dono NÃO é
//     chamado; não sai se alguém da HBR falou com ele há pouco ou se ele pediu para não receber; desligada, como antes.
//  4. A RODADA: pede a leitura ao PC depois do silêncio de 3 min, registra o preço conferido como proposta e avisa o
//     dono quando a cotação fica pronta. Foto, PDF ou vídeo (pelo tipo da mensagem): o dono é avisado; a legenda e o
//     texto ao lado ainda são lidos; o nome do arquivo não vira texto.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  assuntoDaCotacao, type CotacaoAberta, ehMidia, leituraDaResposta, linhaDoPedidoDeLeitura, numerosDoTrecho, prazoEscrito, prontaParaFechar,
  TEXTO_DO_RECEBIDO, textoDaLeitura, textoDaProntaParaFechar, textoLegivel,
} from "./cotacao-sozinha.ts";
import { avisarRespostaDeCotacao } from "./resposta-de-cotacao.ts";
import { rodada } from "../../cotacao-sozinha/rodada.ts";

const COT: CotacaoAberta = {
  quote_request_id: "q7",
  codigo: "COT-00007",
  pedido_em: "2026-12-16T12:00:00Z",
  itens: [{ n: 1, descricao: "Cabo 6 mm vermelho", quantidade: 10 }, { n: 2, descricao: "Terminal olhal 6 mm", quantidade: 20 }],
};

// ─── 1. A leitura ────────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test("numerosDoTrecho: jeito brasileiro e não", () => {
  assertEquals(numerosDoTrecho("R$ 1.234,50 cada"), [1234.5]);
  assertEquals(numerosDoTrecho("89,90 e 1234.5"), [89.9, 1234.5]);
  assertEquals(numerosDoTrecho("o metro sai 12, prazo 3 dias."), [12, 3]);
});

Deno.test("prazoEscrito: só o prazo que ele escreveu", () => {
  assertEquals(prazoEscrito(3, "entrego em 3 dias"), true);
  assertEquals(prazoEscrito(4, "entrego em 3 dias"), false);
  assertEquals(prazoEscrito(14, "chega em 2 semanas"), true);
  assertEquals(prazoEscrito(7, "5 dias úteis"), true);
  assertEquals(prazoEscrito(0, "pronta entrega"), true);
  assertEquals(prazoEscrito(1, "Amanhã cedo"), true);
  assertEquals(prazoEscrito(2, "terminal R$ 1,50 cada"), false);
});

Deno.test("leituraDaResposta: preço conferido no trecho dele; total dividido pela quantidade; prazo com palavra", () => {
  const dele = "Bom dia! Cabo 6mm R$ 8,50 o metro\nTerminal 20 unid total R$ 30,00\nentrega amanhã";
  const l = leituraDaResposta({
    itens: [
      { cotacao: "COT-00007", n: 1, preco_unitario: 8.5, prazo_dias: 1, trecho: "Cabo 6mm R$ 8,50 o metro" },
      { cotacao: "cot-00007", n: 2, preco_unitario: 1.5, prazo_dias: 1, trecho: "Terminal 20 unid total R$ 30,00" },
    ],
    precisa_do_dono: false, motivo_do_dono: null, nao_tem_nada: false, trecho_nao_tem: null, resumo: "mandou os dois",
  }, [COT], dele);
  assert(l);
  assertEquals(l.precos.map((p) => [p.n, p.preco_unitario, p.prazo_dias]), [[1, 8.5, 1], [2, 1.5, 1]]);
  assertEquals(l.descartados, []);
  assertEquals(l.precisa_do_dono, false);
});

Deno.test("leituraDaResposta: trecho inventado, número que não está no trecho, cotação alheia e item inexistente caem fora", () => {
  const dele = "Cabo 6mm R$ 8,50 o metro";
  const l = leituraDaResposta({
    itens: [
      { cotacao: "COT-00007", n: 1, preco_unitario: 7.9, prazo_dias: null, trecho: "Cabo 6mm R$ 8,50 o metro" }, // número outro
      { cotacao: "COT-00007", n: 2, preco_unitario: 2, prazo_dias: 3, trecho: "Terminal 2 reais, 3 dias" }, // não escrito por ele
      { cotacao: "COT-00099", n: 1, preco_unitario: 8.5, prazo_dias: null, trecho: "Cabo 6mm R$ 8,50 o metro" },
      { cotacao: "COT-00007", n: 9, preco_unitario: 8.5, prazo_dias: null, trecho: "Cabo 6mm R$ 8,50 o metro" },
    ],
    precisa_do_dono: true, motivo_do_dono: "perguntou se pode ser preto", nao_tem_nada: false, trecho_nao_tem: null, resumo: "",
  }, [COT], dele);
  assert(l);
  assertEquals(l.precos, []);
  assertEquals(l.descartados.map((d) => d.motivo), [
    "sem preço nem prazo conferível no trecho",
    "o trecho não está no que o fornecedor escreveu",
    "cotação que não está aberta com ele",
    "item que não existe na cotação",
  ]);
  assertEquals([l.precisa_do_dono, l.motivo_do_dono], [true, "perguntou se pode ser preto"]);
  assertEquals(leituraDaResposta({ itens: "x" }, [COT], dele), null);
});

Deno.test("leituraDaResposta: 'não tenho nada' só vale com o trecho dele e sem preço", () => {
  const dele = "Infelizmente não trabalhamos com esses itens";
  const sim = leituraDaResposta({ itens: [], precisa_do_dono: false, motivo_do_dono: null, nao_tem_nada: true, trecho_nao_tem: "não trabalhamos com esses itens", resumo: "" }, [COT], dele);
  assertEquals(sim?.nao_tem_nada, "não trabalhamos com esses itens");
  const inventado = leituraDaResposta({ itens: [], precisa_do_dono: false, motivo_do_dono: null, nao_tem_nada: true, trecho_nao_tem: "não temos estoque", resumo: "" }, [COT], dele);
  assertEquals(inventado?.nao_tem_nada, null);
});

Deno.test("linhaDoPedidoDeLeitura: Claude do PC, em nome do assinante, json_schema e a conversa com os itens", () => {
  const p = linhaDoPedidoDeLeitura({
    leituraId: "l1", assinante: "u-dono", fornecedor: "Marine Center", cotacoes: [COT],
    conversa: [
      { direction: "inbound", body: "[document]", occurred_at: "2026-12-16T15:00:00Z" },
      { direction: "outbound", body: "Gostaríamos de uma cotação (COT-00007)", occurred_at: "2026-12-16T12:00:00Z" },
    ],
    agora: Date.parse("2026-12-16T15:10:00Z"),
  });
  assertEquals([p.provider, p.requested_by, p.response_format, p.allow_fallback], ["claude-local", "u-dono", "json_schema", false]);
  const input = p.input as Record<string, string>;
  assertStringIncludes(input.cotacoes_abertas, "COT-00007 (pedida em 16/12 09:00):\n  1. 10x Cabo 6 mm vermelho");
  assertEquals(input.conversa.split("\n"), [
    "[16/12 09:00] HBR: Gostaríamos de uma cotação (COT-00007)",
    "[16/12 12:00] Marine Center: (mandou um PDF/arquivo que não foi lido)",
  ]);
});

// ─── 2. Pronta para fechar ───────────────────────────────────────────────────────────────────────────────────────────
Deno.test("prontaParaFechar: todos completos; ou os que faltam cobrados 2x e 24 h depois; ou disseram que não têm", () => {
  const agora = Date.parse("2026-12-20T15:00:00Z");
  const l = (s: string, situacao: string) => ({ cotacao: "COT-00007", quote_request_id: "q7", supplier_id: s, fornecedor: s, situacao });
  assertEquals(prontaParaFechar([l("a", "completo"), l("b", "completo")], new Map(), agora), true);
  assertEquals(prontaParaFechar([l("a", "sem_resposta")], new Map(), agora), false);
  assertEquals(prontaParaFechar([l("a", "completo"), l("b", "sem_resposta")], new Map(), agora), false);
  assertEquals(prontaParaFechar([l("a", "completo"), l("b", "sem_resposta")], new Map([["b", { n: 2, ultima: "2026-12-20T10:00:00Z" }]]), agora), false);
  assertEquals(prontaParaFechar([l("a", "completo"), l("b", "sem_resposta")], new Map([["b", { n: 2, ultima: "2026-12-19T10:00:00Z" }]]), agora), true);
  assertEquals(prontaParaFechar([l("a", "completo"), l("b", "sem_preco")], new Map(), agora, new Set(["b"])), true);
});

Deno.test("textoDaProntaParaFechar: o mais completo e mais barato primeiro; chama o dono só para fechar", () => {
  const t = textoDaProntaParaFechar({
    codigo: "COT-00007", assunto: assuntoDaCotacao(COT.itens), n_itens: 2,
    totais: [
      { fornecedor: "Caro", itens_com_preco: 2, total: 1300, prazo_max_dias: 5 },
      { fornecedor: "Parcial", itens_com_preco: 1, total: 50, prazo_max_dias: null },
      { fornecedor: "Barato", itens_com_preco: 2, total: 1234.5, prazo_max_dias: 0 },
    ],
    sem_resposta: ["Sumido"], nao_tem: ["Sem Estoque"],
  });
  assertEquals(t.split("\n"), [
    "📦 *COT-00007* pronta para fechar (cabo 6 mm vermelho e mais 1 item).",
    "• Barato: R$ 1.234,50, pronta entrega",
    "• Caro: R$ 1.300,00, 5 dias",
    "• Parcial: R$ 50,00 (1 de 2 itens)",
    "Não tem: Sem Estoque.",
    "Sem resposta (cobrei 2 vezes): Sumido.",
    "Li as respostas, registrei preço e prazo e já respondi os fornecedores. Para fechar, me diga com quem: *fecha a COT-00007 com Barato*",
  ]);
});

// ─── Banco falso (o bastante para o webhook e a rodada) ─────────────────────────────────────────────────────────────
type Linha = Record<string, unknown>;
function bancoFalso(tabelas: Record<string, Linha[]>, rpc: (nome: string, args: Linha) => unknown = () => null) {
  const inseridos: Linha[] = [];
  const atualizados: Linha[] = [];
  const chaves = new Set<string>();
  let seq = 0;
  const from = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let insercao: Linha | null = null;
    let mudanca: Linha | null = null;
    let um = false;
    const run = () => {
      const t = (tabelas[tabela] ??= []);
      if (insercao) {
        const k = String(insercao.dedupe_key ?? "");
        if (k && chaves.has(k)) return { data: null, error: { code: "23505", message: "duplicate key" } };
        if (k) chaves.add(k);
        const linha = { id: insercao.id ?? `${tabela}-${++seq}`, ...insercao };
        t.push(linha);
        inseridos.push({ tabela, ...linha });
        return { data: um ? linha : [linha], error: null };
      }
      const achadas = t.filter((l) => filtros.every((f) => f(l)));
      if (mudanca) {
        for (const l of achadas) { Object.assign(l, mudanca); atualizados.push({ tabela, ...l }); }
        return { data: null, error: null };
      }
      return { data: um ? achadas[0] ?? null : achadas, error: null };
    };
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      insert: (v: Linha) => { insercao = v; return q; },
      upsert: (v: Linha) => { insercao = v; return q; },
      update: (v: Linha) => { mudanca = v; return q; },
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[c])); return q; },
      gte: (c: string, v: string) => { filtros.push((l) => String(l[c]) >= v); return q; },
      limit: () => q,
      order: () => q,
      not: (c: string) => { filtros.push((l) => l[c] != null); return q; },
      maybeSingle: () => { um = true; return q; },
      single: () => { um = true; return q; },
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, erro),
    };
    return q;
  };
  const rpcs: Array<{ nome: string; args: Linha }> = [];
  return {
    db: { from, rpc: (nome: string, args: Linha) => { rpcs.push({ nome, args }); return Promise.resolve({ data: rpc(nome, args), error: null }); } },
    tabelas, inseridos, atualizados, rpcs,
  };
}

const AGORA = new Date("2026-12-17T14:00:00Z"); // 11h em Brasília
const DONO = "5547999990000";
const ASSINANTE = "11111111-1111-4111-8111-111111111111";
const FORN = "5547333300001";
const MARINE = { id: "s-m", name: "MARINE CENTER LTDA", trade_name: "Marine Center", opt_out_whatsapp: false };

function tabelasBase(extra: Partial<Record<string, Linha[]>> = {}): Record<string, Linha[]> {
  return {
    quote_request_sends: [{ quote_request_id: "q7", supplier_id: "s-m", phone_normalized: FORN, created_at: "2026-12-16T12:00:00Z" }],
    quote_requests: [{ id: "q7", code: "COT-00007", status: "open" }],
    quote_request_items: [
      { id: "i1", quote_request_id: "q7", position: 1, description: "Cabo 6 mm vermelho", quantity: 10 },
      { id: "i2", quote_request_id: "q7", position: 2, description: "Terminal olhal 6 mm", quantity: 20 },
    ],
    suppliers: [{ ...MARINE }],
    app_settings: [
      { key: "whatsapp_reminder_recipients", value: DONO }, { key: "voz_unica", value: "desligado" },
      { key: "cotacao_sozinha", value: "ligado" }, { key: "ai_max_assinantes", value: ASSINANTE },
    ],
    ...extra,
  } as Record<string, Linha[]>;
}

// ─── 3. O webhook ────────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test("webhook ligado: o fornecedor recebe 'Recebido, obrigado! Já retorno.' uma vez por dia e o dono não é chamado", async () => {
  const b = bancoFalso(tabelasBase());
  assertEquals(await avisarRespostaDeCotacao(b.db, FORN, "conversation", AGORA), 1);
  assertEquals(await avisarRespostaDeCotacao(b.db, FORN, "imageMessage", AGORA), 0); // mesma chave do dia
  const fila = b.inseridos.filter((i) => i.tabela === "whatsapp_send_queue");
  assertEquals(fila.length, 1);
  assertEquals([fila[0].phone_normalized, fila[0].message, fila[0].source, fila[0].dedupe_key],
    [FORN, TEXTO_DO_RECEBIDO, "recebido_cotacao", `recebido_cotacao:${FORN}:2026-12-17`]);
  assert(!b.inseridos.some((i) => i.phone_normalized === DONO), "o dono não pode ser chamado");
});

Deno.test("webhook ligado: alguém da HBR falou com ele há pouco, ou ele não quer mensagem = não confirma", async () => {
  const humana = bancoFalso(tabelasBase({
    whatsapp_messages: [{ phone_normalized: FORN, direction: "outbound", occurred_at: "2026-12-17T13:50:00Z", sent_by: "u-gustavo", saida_humana: false }],
  }));
  assertEquals(await avisarRespostaDeCotacao(humana.db, FORN, "conversation", AGORA), 0);
  const optOut = bancoFalso(tabelasBase({ suppliers: [{ ...MARINE, opt_out_whatsapp: true }] }));
  assertEquals(await avisarRespostaDeCotacao(optOut.db, FORN, "conversation", AGORA), 0);
  assertEquals(humana.inseridos.length + optOut.inseridos.length, 0);
});

Deno.test("webhook desligado: o aviso de antes ao dono, com a frase para ler", async () => {
  const b = bancoFalso(tabelasBase({
    app_settings: [{ key: "whatsapp_reminder_recipients", value: DONO }, { key: "voz_unica", value: "desligado" }, { key: "cotacao_sozinha", value: "desligado" }],
  }));
  assertEquals(await avisarRespostaDeCotacao(b.db, FORN, "conversation", AGORA), 1);
  assertEquals(b.inseridos[0].phone_normalized, DONO);
  assertStringIncludes(String(b.inseridos[0].message), "lê a resposta da Marine Center");
});

// ─── 4. A rodada ─────────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test("rodada: pede a leitura depois de 3 min de silêncio; registra o preço conferido; avisa o dono quando fica pronta", async () => {
  const msgs = [
    { id: "m0", phone_normalized: FORN, direction: "outbound", body: "Gostaríamos de uma cotação (COT-00007)", occurred_at: "2026-12-16T12:00:00Z" },
    { id: "m1", phone_normalized: FORN, direction: "inbound", body: "Cabo R$ 8,50 o metro, terminal R$ 1,50 cada. Entrega em 2 dias", occurred_at: "2026-12-17T13:58:00Z" },
  ];
  const situacao = { completo: false };
  const b = bancoFalso(tabelasBase({ whatsapp_messages: msgs, app_users: [{ phone_normalized: DONO }], payees: [] }), (nome) =>
    nome === "cotacoes_em_aberto"
      ? [{ cotacao: "COT-00007", quote_request_id: "q7", supplier_id: "s-m", fornecedor: "Marine Center", situacao: situacao.completo ? "completo" : "sem_resposta" }]
      : null);

  // 13:58 + 2 min: ainda dentro do silêncio, nada pedido.
  let r = await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  assertEquals([r.ok, r.pedidas], [true, 0], JSON.stringify(r));

  r = await rodada(b.db, Date.parse("2026-12-17T14:05:00Z"));
  assertEquals([r.ok, r.pedidas, r.prontas], [true, 1, 0], JSON.stringify(r));
  const job = b.tabelas.ai_jobs.find((j) => (j.metadata as Linha)?.tipo === "leitura_de_cotacao")!;
  assertEquals([job.provider, job.requested_by], ["claude-local", ASSINANTE]);
  // Na rodada seguinte, a mesma mensagem não é pedida de novo.
  r = await rodada(b.db, Date.parse("2026-12-17T14:06:00Z"));
  assertEquals(r.pedidas, 0);

  // O PC devolve; o preço errado do item 2 (1,40, ele escreveu 1,50) cai fora, mas o prazo que vale para tudo
  // ("Entrega em 2 dias") fica. O item 1 é registrado inteiro, como proposta.
  job.status = "completed";
  job.response = { data: {
    itens: [
      { cotacao: "COT-00007", n: 1, preco_unitario: 8.5, prazo_dias: 2, trecho: "Cabo R$ 8,50 o metro" },
      { cotacao: "COT-00007", n: 2, preco_unitario: 1.4, prazo_dias: 2, trecho: "terminal R$ 1,50 cada" },
    ],
    precisa_do_dono: false, motivo_do_dono: null, nao_tem_nada: false, trecho_nao_tem: null, resumo: "",
  } };
  r = await rodada(b.db, Date.parse("2026-12-17T14:10:00Z"));
  assertEquals([r.ok, r.aplicadas, r.precos, r.prontas], [true, 1, 2, 0], JSON.stringify(r)); // a RPC ainda diz sem_resposta
  const resp = b.tabelas.quote_responses;
  assertEquals(resp.map((x) => [x.quote_request_item_id, x.unit_price, x.lead_time_days, x.confirmed, x.source]),
    [["i1", 8.5, 2, false, "text"], ["i2", null, 2, false, "text"]]);

  // A RPC passa a dizer completo (preço e prazo): a cotação fica pronta, um aviso ao dono, uma vez.
  resp[0].quote_request_items = { quantity: 10 };
  situacao.completo = true;
  r = await rodada(b.db, Date.parse("2026-12-17T14:15:00Z"));
  assertEquals([r.prontas, r.avisos], [1, 1], JSON.stringify(r));
  r = await rodada(b.db, Date.parse("2026-12-17T14:20:00Z"));
  assertEquals(r.prontas, 0);
  const aviso = b.inseridos.filter((i) => i.tabela === "whatsapp_send_queue");
  assertEquals(aviso.length, 1);
  assertEquals(aviso[0].phone_normalized, DONO);
  assertStringIncludes(String(aviso[0].message), "*COT-00007* pronta para fechar");
  assertStringIncludes(String(aviso[0].message), "• Marine Center: R$ 85,00, 2 dias (1 de 2 itens)");
  // Nada foi ao fornecedor pela rodada.
  assert(!b.inseridos.some((i) => i.tabela === "whatsapp_send_queue" && i.phone_normalized === FORN));
});

Deno.test("rodada: número da equipe nunca é lido; chave desligada não faz nada", async () => {
  const equipe = bancoFalso(tabelasBase({
    whatsapp_messages: [{ id: "m1", phone_normalized: FORN, direction: "inbound", body: "R$ 10", occurred_at: "2026-12-17T13:00:00Z" }],
    app_users: [{ phone_normalized: FORN }], payees: [],
  }), () => []);
  const r = await rodada(equipe.db, Date.parse("2026-12-17T14:00:00Z"));
  assertEquals([r.ok, r.pedidas], [true, 0], JSON.stringify(r));
  const off = bancoFalso(tabelasBase({ app_settings: [{ key: "cotacao_sozinha", value: "desligado" }] }));
  assertEquals((await rodada(off.db)).desligado, true);
});

Deno.test("mídia pelo tipo da mensagem: PDF com nome do arquivo e foto com legenda são mídia; áudio transcrito é texto", () => {
  const pdf = { body: "orcamento_hbr.pdf", message_type: "document" };
  const foto = { body: "segue", message_type: "image" };
  const audio = { body: "🎤 o cabo sai a 8 reais", message_type: "audio" };
  const marcador = { body: "[image]", message_type: null };
  assertEquals([pdf, foto, audio, marcador].map(ehMidia), [true, true, false, true]);
  assertEquals([pdf, foto, audio, marcador].map(textoLegivel), ["", "segue", "🎤 o cabo sai a 8 reais", ""]);
  const t = textoDaLeitura({ fornecedor: "Marine Center", cotacoes: [COT], conversa: [
    { direction: "inbound", occurred_at: "2026-12-17T13:00:00Z", ...pdf },
  ] });
  assertStringIncludes(t.conversa, 'mandou o arquivo "orcamento_hbr.pdf", que não foi lido');
});

Deno.test("rodada: PDF com texto ao lado = o dono é avisado uma vez e o texto ainda é lido; só PDF = não pede leitura", async () => {
  const msgs = [
    { id: "m0", phone_normalized: FORN, direction: "outbound", body: "Gostaríamos de uma cotação (COT-00007)", occurred_at: "2026-12-16T12:00:00Z" },
    { id: "m1", phone_normalized: FORN, direction: "inbound", body: "orcamento.pdf", message_type: "document", occurred_at: "2026-12-17T13:50:00Z" },
    { id: "m2", phone_normalized: FORN, direction: "inbound", body: "Segue o orçamento, entrega em 5 dias", message_type: "text", occurred_at: "2026-12-17T13:51:00Z" },
  ];
  const b = bancoFalso(tabelasBase({ whatsapp_messages: msgs, app_users: [{ phone_normalized: DONO }], payees: [] }), (nome) =>
    nome === "cotacoes_em_aberto"
      ? [{ cotacao: "COT-00007", quote_request_id: "q7", supplier_id: "s-m", fornecedor: "Marine Center", situacao: "sem_preco" }]
      : null);
  const r = await rodada(b.db, Date.parse("2026-12-17T14:00:00Z"));
  assertEquals([r.ok, r.pedidas, r.avisos], [true, 1, 1], JSON.stringify(r));
  const aviso = b.inseridos.filter((i) => i.tabela === "whatsapp_send_queue");
  assertEquals(aviso.map((a) => a.phone_normalized), [DONO]);
  assertStringIncludes(String(aviso[0].message), "foto, PDF ou vídeo, que eu não leio sozinho");
  assertEquals(b.tabelas.cotacao_leituras[0].texto_do_fornecedor, "Segue o orçamento, entrega em 5 dias");

  const soPdf = bancoFalso(tabelasBase({ whatsapp_messages: msgs.slice(0, 2), app_users: [{ phone_normalized: DONO }], payees: [] }), (nome) =>
    nome === "cotacoes_em_aberto"
      ? [{ cotacao: "COT-00007", quote_request_id: "q7", supplier_id: "s-m", fornecedor: "Marine Center", situacao: "sem_resposta" }]
      : null);
  const r2 = await rodada(soPdf.db, Date.parse("2026-12-17T14:00:00Z"));
  assertEquals([r2.ok, r2.pedidas, r2.avisos], [true, 0, 1], JSON.stringify(r2));
  assertEquals(soPdf.tabelas.cotacao_leituras[0].situacao, "sem_texto");
});

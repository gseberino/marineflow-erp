// Ordem de compra e cotação até o fim (07/10/2026). O que estes testes protegem:
//  1. OS DEFEITOS CONFIRMADOS: OC sem po_number; erro dos itens ignorado (OC vazia "criada");
//     pedido de cotação direto, sem fila e sem quote_request_sends; preço corrigido que duplicava;
//     OC gerada da cotação que deixava a cotação aberta.
//  2. O MESMO QUE A TELA: situação da OC sem 'recebida' (isso é o recebimento, com estoque),
//     edição só de rascunho/enviada, exclusão só de rascunho, fechar/cancelar/reabrir cotação,
//     frete e desconto por upsert.
//  3. RECEBER EM PARTE CERTO: "só 2 das 4 baterias" chega à rotina do banco como 2; mais do que
//     falta, item de outra OC e OC cancelada são recusados antes. Item de texto livre recebe desde a
//     Agenda de Produção, Fase 4 (P2): a rotina sobe o recebido sem movimento de estoque.
//  4. LEITURA QUE FALHA não vira "não achei" nem "lista vazia".
//  5. (Fase 4, P2) O VÍNCULO DE LINHA: a OC da cotação copia a linha da OS de quote_request_items; a OC pela
//     OS liga à peça quando a OS tem uma só peça daquele produto (pelo id); sem vínculo, a linha é a de antes.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { FakeTime } from "https://deno.land/std@0.224.0/testing/time.ts";
import { comprasCicloTools, resumirExclusaoDeOC, resumirRecebimento } from "./compras-ciclo.ts";
import { purchasingTools } from "./purchasing.ts";
import { quoteTools } from "./quotes.ts";
import { whatsappTools } from "./whatsapp.ts";

type Linha = Record<string, unknown>;
type Erro = { message: string; code?: string };

/** Banco de mentira que filtra e grava de verdade. `falham`: leitura com erro; `falhaEscrita`: escrita com erro. */
function bancoFalso(tabelas: Record<string, Linha[]>, opcoes: { falham?: string[]; falhaEscrita?: Record<string, Erro> } = {}) {
  const escritas: Array<{ tabela: string; op: string; valores: unknown }> = [];
  const rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
  let seq = 0;
  const from = (tabela: string) => {
    let op = "select";
    let valores: unknown = null;
    let conflito: string[] = [];
    const filtros: Array<(l: Linha) => boolean> = [];
    let ordem: [string, boolean] | null = null;
    let limite: number | null = null;
    let unico = false;
    const run = () => {
      const linhas = (tabelas[tabela] ??= []);
      if (op === "select") {
        if (opcoes.falham?.includes(tabela)) return { data: null, error: { message: `falha em ${tabela}` } };
        let r = linhas.filter((l) => filtros.every((f) => f(l)));
        if (ordem) {
          const [c, asc] = ordem;
          r = [...r].sort((a, b) => String(a[c] ?? "").localeCompare(String(b[c] ?? "")) * (asc ? 1 : -1));
        }
        if (limite != null) r = r.slice(0, limite);
        return { data: unico ? (r[0] ?? null) : r, error: null };
      }
      const erro = opcoes.falhaEscrita?.[`${tabela}:${op}`] ?? opcoes.falhaEscrita?.[tabela];
      if (erro) return { data: null, error: erro };
      escritas.push({ tabela, op, valores });
      if (op === "insert") {
        const arr = ((Array.isArray(valores) ? valores : [valores]) as Linha[]).map((v) => ({
          id: `${tabela}-${++seq}`,
          created_at: new Date(Date.UTC(2026, 9, 7, 12, 0, seq)).toISOString(),
          ...v,
        }));
        linhas.push(...arr);
        return { data: unico ? arr[0] : arr, error: null };
      }
      if (op === "update") {
        const alvo = linhas.filter((l) => filtros.every((f) => f(l)));
        for (const l of alvo) Object.assign(l, valores);
        return { data: alvo, error: null };
      }
      if (op === "delete") {
        const fora = linhas.filter((l) => filtros.every((f) => f(l)));
        tabelas[tabela] = linhas.filter((l) => !fora.includes(l));
        return { data: fora, error: null };
      }
      if (op === "upsert") {
        const v = valores as Linha;
        const existente = linhas.find((l) => conflito.every((c) => l[c] === v[c]));
        if (existente) Object.assign(existente, v);
        else linhas.push({ ...v });
        return { data: null, error: null };
      }
      return { data: null, error: null };
    };
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      insert: (v: unknown) => { op = "insert"; valores = v; return q; },
      update: (v: unknown) => { op = "update"; valores = v; return q; },
      delete: () => { op = "delete"; return q; },
      upsert: (v: unknown, o?: { onConflict?: string }) => { op = "upsert"; valores = v; conflito = String(o?.onConflict ?? "").split(","); return q; },
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      neq: (c: string, v: unknown) => { filtros.push((l) => l[c] !== v); return q; },
      in: (c: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[c])); return q; },
      order: (c: string, o?: { ascending?: boolean }) => { ordem = [c, o?.ascending !== false]; return q; },
      limit: (n: number) => { limite = n; return q; },
      range: () => q,
      single: () => { unico = true; return q; },
      maybeSingle: () => { unico = true; return q; },
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, erro),
    };
    return q;
  };
  const db = {
    from,
    rpc: (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      return Promise.resolve({ data: { status: "partial", payable_id: null, all_received: false }, error: null });
    },
  };
  return { db, escritas, rpcs, tabelas };
}

const VICTRON = { id: "s-victron", name: "VICTRON ENERGY DISTRIBUIDORA LTDA", trade_name: "Victron", phone: "47 99915-9654", opt_out_whatsapp: false };
const LOJA = { id: "s-loja", name: "LOJA DO CABO", trade_name: null, phone: "4733334444", opt_out_whatsapp: false };
const SEM_ZAP = { id: "s-semzap", name: "FORNECEDOR SEM TELEFONE", trade_name: null, phone: null, opt_out_whatsapp: false };

const ORC80 = { id: "33333333-3333-4333-8333-333333333080", service_order_number: "ORÇ-00080", status: "draft", share_token: "t", updated_at: null, client_id: "c1" };

function ambiente(opcoes: { falham?: string[]; falhaEscrita?: Record<string, Erro> } = {}) {
  return bancoFalso({
    suppliers: [VICTRON, LOJA, SEM_ZAP],
    service_orders: [ORC80],
    purchase_orders: [
      { id: "po-12", po_number: "OC-00012", status: "sent", supplier_id: "s-victron", service_order_id: null, expected_date: null, notes: null, total_amount: 4000, payable_id: null, created_at: "2026-10-01T10:00:00Z", suppliers: { name: VICTRON.name, trade_name: "Victron" }, service_orders: null },
      { id: "po-13", po_number: "OC-00013", status: "draft", supplier_id: "s-loja", service_order_id: null, expected_date: null, notes: null, total_amount: 100, payable_id: null, created_at: "2026-10-02T10:00:00Z", suppliers: { name: LOJA.name, trade_name: null }, service_orders: null },
      { id: "po-14", po_number: "OC-00014", status: "partial", supplier_id: "s-loja", service_order_id: null, expected_date: null, notes: null, total_amount: 300, payable_id: null, created_at: "2026-10-03T10:00:00Z", suppliers: { name: LOJA.name, trade_name: null }, service_orders: null },
    ],
    purchase_order_items: [
      { id: "i-bat", purchase_order_id: "po-12", product_id: "p-bat", description: "Bateria Lítio 100Ah", quantity: 4, unit_cost: 900, received_qty: 0, created_at: "2026-10-01T10:00:01Z" },
      { id: "i-inv", purchase_order_id: "po-12", product_id: "p-inv", description: "Inversor 3000W", quantity: 1, unit_cost: 400, received_qty: 0, created_at: "2026-10-01T10:00:02Z" },
      { id: "i-cabo", purchase_order_id: "po-13", product_id: null, description: "Cabo PP 2x2,5", quantity: 10, unit_cost: 10, received_qty: 0, created_at: "2026-10-02T10:00:01Z" },
      { id: "i-parcial", purchase_order_id: "po-14", product_id: "p-x", description: "Terminal", quantity: 30, unit_cost: 10, received_qty: 10, created_at: "2026-10-03T10:00:01Z" },
    ],
    quote_requests: [
      { id: "q-bat", code: "COT-00005", status: "open", service_order_id: ORC80.id, sent_supplier_ids: ["s-victron", "s-semzap"], notes: null, created_at: "2026-10-01T09:00:00Z", closed_at: null },
      { id: "q-cabo", code: "COT-00006", status: "open", service_order_id: null, sent_supplier_ids: ["s-loja"], notes: "interno", created_at: "2026-10-02T09:00:00Z", closed_at: null },
    ],
    quote_request_items: [
      { id: "qi-1", quote_request_id: "q-bat", position: 1, description: "Bateria Lítio 100Ah", quantity: 2, product_id: "p-bat" },
      { id: "qi-2", quote_request_id: "q-bat", position: 2, description: "Inversor 3000W", quantity: 1, product_id: null },
      { id: "qi-3", quote_request_id: "q-cabo", position: 1, description: "Cabo PP 2x2,5", quantity: 50, product_id: null },
    ],
    quote_responses: [
      { id: "r-1", quote_request_id: "q-bat", supplier_id: "s-victron", quote_request_item_id: "qi-1", unit_price: 950, confirmed: false, created_at: "2026-10-02T09:00:00Z" },
      { id: "r-2", quote_request_id: "q-bat", supplier_id: "s-victron", quote_request_item_id: "qi-2", unit_price: 3000, confirmed: true, created_at: "2026-10-02T09:00:00Z" },
    ],
    quote_request_sends: [],
    quote_request_supplier_terms: [],
    whatsapp_send_queue: [],
    ai_comms_log: [],
  }, opcoes);
}

const ONZE_DA_MANHA = new Date("2026-10-07T14:00:00.000Z");
const todas = [...comprasCicloTools, ...purchasingTools, ...quoteTools, ...whatsappTools];

async function rodar(nome: string, args: Record<string, unknown>, amb = ambiente(), role = "admin", settings: Record<string, string> = { company_name: "HBR Marine" }) {
  const relogio = new FakeTime(ONZE_DA_MANHA);
  try {
    const tool = todas.find((t) => t.name === nome)!;
    const ctx = { sb: amb.db, admin: amb.db, userId: "u-admin", userRole: role, jwt: "", appOrigin: "", settings } as never;
    // deno-lint-ignore no-explicit-any
    return await tool.execute(args, ctx) as any;
  } finally {
    relogio.restore();
  }
}

// ─── Defeitos confirmados ──────────────────────────────────────────────────────────────────
Deno.test("create_purchase_order: preenche po_number (o próximo depois do último) e grava os itens", async () => {
  const amb = ambiente();
  const r = await rodar("create_purchase_order", { supplier_id: "s-loja", items: [{ description: "Cabo", quantity: 5, unit_cost: 12 }] }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(r.ordem_de_compra, "OC-00015");
  const po = amb.tabelas.purchase_orders.find((p) => p.po_number === "OC-00015")!;
  assertEquals(po.status, "draft");
  assertEquals(amb.tabelas.purchase_order_items.filter((i) => i.purchase_order_id === po.id).length, 1);
});

Deno.test("create_purchase_order: item que não entra desfaz a OC e diz o erro (antes: OC vazia 'criada')", async () => {
  const amb = ambiente({ falhaEscrita: { "purchase_order_items:insert": { message: "violates check" } } });
  const r = await rodar("create_purchase_order", { supplier_id: "s-loja", items: [{ description: "Cabo", quantity: 5, unit_cost: 12 }] }, amb);
  assertStringIncludes(r.error, "não entraram");
  assertEquals(amb.tabelas.purchase_orders.some((p) => p.po_number === "OC-00015"), false);
});

Deno.test("create_purchase_order_from_so: mesma correção — item que falha não deixa OC nem move a OS", async () => {
  const amb = ambiente({ falhaEscrita: { "purchase_order_items:insert": { message: "fk" } } });
  const r = await rodar("create_purchase_order_from_so", { service_order_id: ORC80.id, product_id: "p-bat", product_name: "Bateria", quantity: 1, unit_cost: 900 }, amb);
  assert(r.error, JSON.stringify(r));
  assertEquals(amb.tabelas.purchase_orders.length, 3);
  assertEquals(amb.escritas.some((e) => e.tabela === "service_orders"), false);
});

// Agenda de Produção, Fase 2 (P4, NOVO-agenda-10): o status da OS vai pela porta única (os_transicionar_status, via
// 'oc'), nunca por UPDATE — a OS em andamento segue em andamento (antes regredia para "aguardando peças").
Deno.test("create_purchase_order_from_so: a OS passa a aguardando peças pela porta (via oc); nenhum UPDATE na OS", async () => {
  for (const status of ["open", "approved", "scheduled", "in_progress"]) {
    const amb = ambiente();
    amb.tabelas.service_orders.push({ id: "os-104", service_order_number: "OS-00104", status });
    const r = await rodar("create_purchase_order_from_so", { service_order_id: "os-104", product_id: "p-bat", product_name: "Bateria", quantity: 1, unit_cost: 900 }, amb);
    assertEquals(r.ok, true, JSON.stringify(r));
    assertEquals(amb.rpcs.filter((c) => c.nome === "os_transicionar_status").map((c) => c.args),
      [{ p_os: "os-104", p_para: "awaiting_parts", p_via: "oc", p_autor: "u-admin" }], status);
    assertEquals(amb.escritas.some((e) => e.tabela === "service_orders"), false, status);
  }
});

Deno.test("create_purchase_order_from_so: aguardando o cliente fica como está (a porta nem é chamada); a frase da porta vai na resposta", async () => {
  const amb = ambiente();
  amb.tabelas.service_orders.push({ id: "os-32", service_order_number: "OS-00032", status: "awaiting_client" });
  const r = await rodar("create_purchase_order_from_so", { service_order_id: "os-32", product_id: "p-bat", product_name: "Bateria", quantity: 1, unit_cost: 900 }, amb);
  assertEquals(r.ok, true);
  assertEquals(amb.rpcs.some((c) => c.nome === "os_transicionar_status"), false);

  const emAndamento = ambiente();
  emAndamento.tabelas.service_orders.push({ id: "os-74", service_order_number: "OS-00074", status: "in_progress" });
  // deno-lint-ignore no-explicit-any
  (emAndamento.db as any).rpc = (nome: string, args: Record<string, unknown>) => {
    emAndamento.rpcs.push({ nome, args });
    return Promise.resolve({ data: { ok: true, mudou: false, de: "in_progress", para: "in_progress", texto: "A OS segue em andamento; a compra foi registrada." }, error: null });
  };
  const r2 = await rodar("create_purchase_order_from_so", { service_order_id: "os-74", product_id: "p-bat", product_name: "Bateria", quantity: 1, unit_cost: 900 }, emAndamento);
  assertEquals(r2.ok, true);
  assertEquals(r2.status_da_os, "A OS segue em andamento; a compra foi registrada.");
  assertEquals(emAndamento.tabelas.service_orders.find((s) => s.id === "os-74")!.status, "in_progress");
});

Deno.test("create_purchase_order_from_so: erro na porta não desfaz a OC — vira aviso_status (repetir duplicaria a OC)", async () => {
  const amb = ambiente();
  amb.tabelas.service_orders.push({ id: "os-104", service_order_number: "OS-00104", status: "open" });
  // deno-lint-ignore no-explicit-any
  (amb.db as any).rpc = (nome: string, args: Record<string, unknown>) => {
    amb.rpcs.push({ nome, args });
    return Promise.resolve({ data: null, error: { message: "Você não pode mudar o status desta OS." } });
  };
  const r = await rodar("create_purchase_order_from_so", { service_order_id: "os-104", product_id: "p-bat", product_name: "Bateria", quantity: 1, unit_cost: 900 }, amb);
  assertEquals(r.ok, true);
  assertEquals(r.aviso_status, "A OC foi criada, mas a OS não mudou de status: Você não pode mudar o status desta OS.");
  assertEquals(amb.tabelas.purchase_orders.length, 4);
});

Deno.test("create_purchase_order_from_quote: gera a OC com os escolhidos e FECHA a cotação", async () => {
  const amb = ambiente();
  const r = await rodar("create_purchase_order_from_quote", { code: "COT-00005", supplier_id: "s-victron" }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(r.ordem_de_compra, "OC-00015");
  assertEquals(r.itens.length, 1); // só o escolhido (confirmed)
  assertEquals(r.cotacao_fechada, true);
  assertEquals(amb.tabelas.quote_requests.find((q) => q.id === "q-bat")!.status, "closed");
});

Deno.test("record_quote_response: corrigir o preço SUBSTITUI (não empilha outra oferta do mesmo fornecedor)", async () => {
  const amb = ambiente();
  const r = await rodar("record_quote_response", { code: "COT-00005", supplier_id: "s-victron", item_position: 1, unit_price: 920, source: "text" }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(r.response_id, "r-1");
  const doItem = amb.tabelas.quote_responses.filter((x) => x.quote_request_item_id === "qi-1" && x.supplier_id === "s-victron");
  assertEquals(doItem.length, 1);
  assertEquals(doItem[0].unit_price, 920);
  // Fornecedor que ainda não respondeu aquele item: insere.
  const novo = await rodar("record_quote_response", { code: "COT-00005", supplier_id: "s-semzap", item_position: 1, unit_price: 990 }, amb);
  assertEquals(novo.ok, true);
  assertEquals(amb.tabelas.quote_responses.length, 3);
});

Deno.test("record_quote_response: leitura que falha não vira 'cotação não encontrada'", async () => {
  const r = await rodar("record_quote_response", { code: "COT-00005", supplier_id: "s-victron", item_position: 1, unit_price: 1 }, ambiente({ falham: ["quote_requests"] }));
  assertStringIncludes(r.error, "consulta da cotação falhou");
});

Deno.test("send_supplier_quote_request: vai pela FILA e grava quote_request_sends, como a tela; sem WhatsApp é pulado", async () => {
  const amb = ambiente();
  const r = await rodar("send_supplier_quote_request", { quote_request_id: "COT-00005" }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(r.enviados, 1);
  assertEquals(amb.tabelas.whatsapp_send_queue.length, 1);
  const fila = amb.tabelas.whatsapp_send_queue[0];
  assertEquals(fila.phone_normalized, "5547999159654");
  assertEquals(fila.source, "quote_request");
  assertEquals(fila.source_ref_id, "q-bat");
  assertEquals(fila.priority, 2);
  // A mensagem da tela, palavra por palavra.
  assertEquals(fila.message, "Olá, tudo bem? Aqui é da HBR Marine.\nGostaríamos de uma cotação (COT-00005):\n1. 2x Bateria Lítio 100Ah\n2. 1x Inversor 3000W\n\nObrigado!");
  assertEquals(amb.tabelas.quote_request_sends.length, 1);
  assertEquals(amb.tabelas.quote_request_sends[0].queue_id, fila.id);
  assertEquals(amb.tabelas.quote_request_sends[0].supplier_id, "s-victron");
  assert(r.resultados.some((x: { status: string }) => x.status === "sem WhatsApp cadastrado"));
});

Deno.test("send_supplier_quote_request: modo de teste desvia para o número de teste; ligado sem número, recusa", async () => {
  const amb = ambiente();
  const r = await rodar("send_supplier_quote_request", { quote_request_id: "COT-00005" }, amb, "admin", { company_name: "HBR", wa_test_mode: "true", wa_test_number: "5547900001111" });
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(amb.tabelas.whatsapp_send_queue[0].phone_normalized, "5547900001111");
  const sem = await rodar("send_supplier_quote_request", { quote_request_id: "COT-00005" }, ambiente(), "admin", { wa_test_mode: "true" });
  assertStringIncludes(sem.error, "sem número de teste");
});

Deno.test("send_supplier_quote_request: sem cotação é recusado antes da pendência; leitura que falha não envia", async () => {
  const tool = whatsappTools.find((t) => t.name === "send_supplier_quote_request")!;
  assertStringIncludes(tool.preValidar!({ supplier_ids: ["s-loja"], items: [{ description: "x" }] }, {} as never)!.error, "create_quote_request");
  assertEquals(tool.preValidar!({ quote_request_id: "COT-00005" }, {} as never), null);
  const amb = ambiente({ falham: ["quote_request_items"] });
  const r = await rodar("send_supplier_quote_request", { quote_request_id: "COT-00005" }, amb);
  assertStringIncludes(r.error, "itens da cotação falhou");
  assertEquals(amb.tabelas.whatsapp_send_queue.length, 0);
  // Repetido no mesmo dia: o índice único da fila (dedupe_key) recusa → "já enviado hoje".
  const repetido = await rodar("send_supplier_quote_request", { quote_request_id: "COT-00005" }, ambiente({ falhaEscrita: { "whatsapp_send_queue:insert": { message: "duplicate key", code: "23505" } } }));
  assertStringIncludes(repetido.error, "já enviado hoje");
});

// ─── Ordem de compra ───────────────────────────────────────────────────────────────────────
Deno.test("situação: 'marca a OC da Victron como enviada' acha pela marca; recebida não se marca aqui", async () => {
  const amb = ambiente();
  const r = await rodar("update_purchase_order_status", { fornecedor: "Loja do Cabo", situacao: "enviada" }, amb);
  // A Loja tem duas OCs em aberto (rascunho e recebida em parte): pergunta.
  assert(r.error && r.opcoes?.length === 2, JSON.stringify(r));
  const ok = await rodar("update_purchase_order_status", { ordem_de_compra: "13", situacao: "enviada" }, amb);
  assertEquals(ok.ok, true, JSON.stringify(ok));
  assertEquals(amb.tabelas.purchase_orders.find((p) => p.id === "po-13")!.status, "sent");
  const ja = await rodar("update_purchase_order_status", { fornecedor: "Victron", situacao: "enviada" }, amb);
  assertStringIncludes(ja.aviso, "já está");
  const recebida = await rodar("update_purchase_order_status", { ordem_de_compra: "OC-00012", situacao: "recebida" }, amb);
  assertStringIncludes(recebida.error, "receive_purchase_order");
});

Deno.test("situação: cancelar anota o motivo; OC recebida em parte não se cancela (ficaria sem conta a pagar)", async () => {
  const amb = ambiente();
  const r = await rodar("update_purchase_order_status", { ordem_de_compra: "OC-00012", situacao: "cancelada", motivo: "comprei direto na loja" }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  const po = amb.tabelas.purchase_orders.find((p) => p.id === "po-12")!;
  assertEquals(po.status, "cancelled");
  assertStringIncludes(String(po.notes), "comprei direto na loja");
  const parcial = await rodar("update_purchase_order_status", { ordem_de_compra: "OC-00014", situacao: "cancelada" }, amb);
  assertStringIncludes(parcial.error, "recebida em parte");
  assertEquals(amb.tabelas.purchase_orders.find((p) => p.id === "po-14")!.status, "partial");
});

Deno.test("editar OC: muda quantidade, acrescenta e remove item; recebida em parte não se edita", async () => {
  const amb = ambiente();
  const r = await rodar("update_purchase_order", {
    ordem_de_compra: "OC-00012",
    previsao: "25/10/2026",
    alterar_itens: [{ descricao: "baterias", quantidade: 6 }],
    adicionar_itens: [{ descricao: "Fusível 200A", quantidade: 2, custo_unitario: 50 }],
    remover_itens: [{ n: 2 }],
  }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(amb.tabelas.purchase_orders.find((p) => p.id === "po-12")!.expected_date, "2026-10-25");
  const itens = amb.tabelas.purchase_order_items.filter((i) => i.purchase_order_id === "po-12");
  assertEquals(itens.map((i) => i.description).sort(), ["Bateria Lítio 100Ah", "Fusível 200A"]);
  assertEquals(itens.find((i) => i.id === "i-bat")!.quantity, 6);
  const parcial = await rodar("update_purchase_order", { ordem_de_compra: "OC-00014", observacoes: "x" }, amb);
  assertStringIncludes(parcial.error, "só rascunho e enviada");
});

Deno.test("excluir OC: só rascunho; enviada é recusada", async () => {
  const amb = ambiente();
  const enviada = await rodar("delete_purchase_order", { ordem_de_compra: "OC-00012" }, amb);
  assertStringIncludes(enviada.error, "só rascunho");
  const ok = await rodar("delete_purchase_order", { ordem_de_compra: "OC-00013" }, amb);
  assertEquals(ok.ok, true, JSON.stringify(ok));
  assertEquals(amb.tabelas.purchase_orders.some((p) => p.id === "po-13"), false);
});

Deno.test("receber em parte: 'a OC-00012 chegou incompleta, recebe só 2 das 4 baterias' chega à rotina como 2", async () => {
  const amb = ambiente();
  const r = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00012", itens: [{ descricao: "baterias", quantidade: 2 }] }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(amb.rpcs.length, 1);
  assertEquals(amb.rpcs[0].nome, "receive_po");
  assertEquals(amb.rpcs[0].args.p_po_id, "po-12");
  assertEquals(amb.rpcs[0].args.p_items, [{ po_item_id: "i-bat", received_qty: 2 }]);
  assertStringIncludes(r.conta_a_pagar, "quando a OC fica completa");
});

Deno.test("receber: mais do que falta, OC cancelada e item de outra OC são recusados ANTES da rotina", async () => {
  const amb = ambiente();
  const demais = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00014", itens: [{ n: 1, quantidade: 25 }] }, amb);
  assertStringIncludes(demais.error, "só faltam 20");
  const deOutra = await rodar("receive_purchase_order", { po_id: "po-12", items: [{ po_item_id: "i-cabo", received_qty: 1 }] }, amb);
  assertStringIncludes(deOutra.error, "não é desta ordem de compra");
  amb.tabelas.purchase_orders.find((p) => p.id === "po-12")!.status = "cancelled";
  const cancelada = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00012", receber_tudo: true }, amb);
  assertStringIncludes(cancelada.error, "cancelada");
  assertEquals(amb.rpcs.length, 0);
  const lida = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00012", receber_tudo: true }, ambiente({ falham: ["purchase_order_items"] }));
  assertStringIncludes(lida.error, "Não consegui ler os itens");
});

// Agenda de Produção, Fase 4 (P2): receive_po (20261027100200) recebe item de texto livre sem movimento de estoque. A
// recusa de antes ("não é produto do catálogo… recusa item sem produto") saiu; o que chega e o resumo dizem que ele fica
// só recebido.
Deno.test("receber: item de texto livre chega à rotina; a resposta e o resumo dizem que fica sem estoque", async () => {
  const amb = ambiente();
  const r = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00013", receber_tudo: true }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(amb.rpcs.map((c) => [c.nome, c.args.p_items]), [["receive_po", [{ po_item_id: "i-cabo", received_qty: 10 }]]]);
  assertStringIncludes(r.estoque, "sem entrada no estoque");
  const resumo = await resumirRecebimento(amb.db, { ordem_de_compra: "OC-00013", receber_tudo: true });
  assertStringIncludes(resumo, "Fica recebido, sem estoque");
  assert(!resumo.includes("Entra no estoque agora"), resumo);
  // Catálogo e texto livre juntos: os dois chegam; o resumo separa.
  amb.tabelas.purchase_order_items.push({ id: "i-term", purchase_order_id: "po-13", product_id: "p-term", description: "Terminal M8", quantity: 5, unit_cost: 2, received_qty: 0, created_at: "2026-10-02T10:00:02Z" });
  const misto = await resumirRecebimento(amb.db, { ordem_de_compra: "OC-00013", receber_tudo: true });
  assertStringIncludes(misto, "O que é do catálogo entra no estoque agora");
  assertStringIncludes(misto, "o de texto livre só fica recebido");
  // Só catálogo: como antes.
  const soCatalogo = await resumirRecebimento(amb.db, { ordem_de_compra: "OC-00012", receber_tudo: true });
  assertStringIncludes(soCatalogo, "Entra no estoque agora (movimento de compra).");
});

// Revisão da Fase 4, C2 (item 2, decisão do coordenador): a OC com item sem cadastro de produto NÃO ganha conta a pagar
// ao completar (o resultado de hoje: antes desta fase ela nem recebia). O banco diz por quê (sem_conta_a_pagar); o resumo
// e a ferramenta dizem ao dono que a conta é decisão dele. A OC só de catálogo continua gerando a conta.
Deno.test("receber a OC com item sem cadastro de produto: o resumo e a ferramenta dizem que não há conta a pagar e que a conta é do dono", async () => {
  const amb = ambiente();
  // deno-lint-ignore no-explicit-any
  (amb.db as any).rpc = (nome: string, args: Record<string, unknown>) => {
    amb.rpcs.push({ nome, args });
    return Promise.resolve({ data: { status: "received", payable_id: null, all_received: true, sem_conta_a_pagar: "item_sem_produto" }, error: null });
  };
  const resumo = await resumirRecebimento(amb.db, { ordem_de_compra: "OC-00013", receber_tudo: true });
  assertStringIncludes(resumo, "Com isso a OC fica COMPLETA. Não gero conta a pagar: a OC tem item sem cadastro de produto, e a conta dela é decisão sua.");
  assert(!resumo.includes("gera conta a pagar de"), resumo);
  const r = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00013", receber_tudo: true }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(r.conta_a_pagar, "Não gerei conta a pagar: a OC tem item sem cadastro de produto, e a conta dela é decisão sua.");

  // Em parte (catálogo + texto livre, chega só o catálogo): nem completa ela gera.
  const misto = ambiente();
  misto.tabelas.purchase_order_items.push({ id: "i-term", purchase_order_id: "po-13", product_id: "p-term", description: "Terminal M8", quantity: 5, unit_cost: 2, received_qty: 0, created_at: "2026-10-02T10:00:02Z" });
  const parte = await resumirRecebimento(misto.db, { ordem_de_compra: "OC-00013", itens: [{ descricao: "terminal", quantidade: 5 }] });
  assertStringIncludes(parte, "A OC fica *recebida em parte*. Nem completa ela gera conta a pagar: a OC tem item sem cadastro de produto, e a conta dela é decisão sua.");
  const rp = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00013", itens: [{ descricao: "terminal", quantidade: 5 }] }, misto);
  assertEquals(rp.conta_a_pagar, "ainda não, e nem completa ela gera: a OC tem item sem cadastro de produto, e a conta dela é decisão sua.");

  // Só catálogo: a conta de antes, no resumo e na ferramenta.
  const cat = ambiente();
  const tudo = await resumirRecebimento(cat.db, { ordem_de_compra: "OC-00012", receber_tudo: true });
  assertStringIncludes(tudo, "Com isso a OC fica COMPLETA: gera conta a pagar de *R$");
  // deno-lint-ignore no-explicit-any
  (cat.db as any).rpc = () => Promise.resolve({ data: { status: "received", payable_id: "pa-1", all_received: true }, error: null });
  const rc = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00012", receber_tudo: true }, cat);
  assertEquals(rc.conta_a_pagar, "gerada (veja em Contas a pagar)");
});

// Revisão da Fase 4, C2 (R4): a função publicada antes da migration 20261027100000 (sem as colunas do vínculo) grava a OC
// sem o vínculo, em vez de desfazê-la; outro erro desfaz como antes.
Deno.test("OC com vínculo e o banco sem as colunas (PGRST204/42703): grava de novo sem o vínculo; outro erro desfaz a OC", async () => {
  const semColunas = (amb: ReturnType<typeof ambiente>, erro: Erro) => {
    // deno-lint-ignore no-explicit-any
    const db: any = amb.db;
    const from = db.from;
    db.from = (t: string) => {
      const q = from(t);
      if (t !== "purchase_order_items") return q;
      const insert = q.insert;
      q.insert = (v: unknown) => {
        const linhas = (Array.isArray(v) ? v : [v]) as Linha[];
        if (linhas.some((l) => "service_order_part_id" in l || "service_order_service_id" in l)) {
          return { then: (ok: (x: unknown) => unknown, e?: (x: unknown) => unknown) => Promise.resolve({ data: null, error: erro }).then(ok, e) };
        }
        return insert(v);
      };
      return q;
    };
    return amb;
  };
  for (const erro of [
    { code: "PGRST204", message: "Could not find the 'service_order_part_id' column of 'purchase_order_items' in the schema cache" },
    { code: "42703", message: 'column "service_order_service_id" of relation "purchase_order_items" does not exist' },
  ]) {
    const amb = semColunas(ambiente(), erro);
    const qi = amb.tabelas.quote_request_items;
    qi.find((i) => i.id === "qi-1")!.service_order_part_id = "sop-bat";
    qi.find((i) => i.id === "qi-2")!.service_order_service_id = "sos-inv";
    const r = await rodar("close_quote_request", { cotacao: "5", acao: "fechar", fornecedor: "Victron", gerar_oc: true }, amb);
    assertEquals(r.ok, true, JSON.stringify(r));
    const po = amb.tabelas.purchase_orders.find((p) => p.po_number === "OC-00015")!;
    const linhas = amb.tabelas.purchase_order_items.filter((i) => i.purchase_order_id === po.id);
    assertEquals(linhas.map((l) => l.description), ["Bateria Lítio 100Ah", "Inversor 3000W"], erro.code);
    for (const l of linhas) assertEquals("service_order_part_id" in l || "service_order_service_id" in l, false, JSON.stringify(l));
  }
  // Outro erro: a OC é desfeita, como antes (não grava de novo).
  const outro = semColunas(ambiente(), { code: "23514", message: 'violates check constraint "poi_um_vinculo_de_linha"' });
  outro.tabelas.quote_request_items.find((i) => i.id === "qi-1")!.service_order_part_id = "sop-bat";
  const ruim = await rodar("close_quote_request", { cotacao: "5", acao: "fechar", fornecedor: "Victron", gerar_oc: true }, outro);
  assertStringIncludes(String(ruim.error ?? ""), "Os itens não entraram na ordem de compra");
  assertEquals(outro.tabelas.purchase_orders.some((p) => p.po_number === "OC-00015"), false);
});

// ─── O vínculo de linha (Agenda de Produção, Fase 4, P2) ──────────────────────────────────────────
Deno.test("OC da cotação: copia a linha da OS de quote_request_items (peça ou texto livre); sem vínculo, a linha de antes", async () => {
  const amb = ambiente();
  const qi = amb.tabelas.quote_request_items;
  qi.find((i) => i.id === "qi-1")!.service_order_part_id = "sop-bat";
  qi.find((i) => i.id === "qi-2")!.service_order_service_id = "sos-inv";
  const r = await rodar("close_quote_request", { cotacao: "5", acao: "fechar", fornecedor: "Victron", gerar_oc: true }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  const po = amb.tabelas.purchase_orders.find((p) => p.po_number === "OC-00015")!;
  const linhas = amb.tabelas.purchase_order_items.filter((i) => i.purchase_order_id === po.id);
  assertEquals(linhas.map((l) => [l.description, l.service_order_part_id ?? null, l.service_order_service_id ?? null]), [
    ["Bateria Lítio 100Ah", "sop-bat", null],
    ["Inversor 3000W", null, "sos-inv"],
  ]);
  // A resposta da ferramenta mostra os itens como antes (sem o vínculo).
  assertEquals(Object.keys(r.itens[0]).includes("service_order_part_id"), false, JSON.stringify(r.itens[0]));
  // Sem vínculo na cotação, a linha da OC nasce sem as chaves (grava também antes da migration).
  const sem = ambiente();
  await rodar("create_purchase_order_from_quote", { code: "COT-00005", supplier_id: "s-victron" }, sem);
  const ins = sem.escritas.find((e) => e.tabela === "purchase_order_items" && e.op === "insert")!;
  for (const l of ins.valores as Linha[]) {
    assertEquals("service_order_part_id" in l || "service_order_service_id" in l, false, JSON.stringify(l));
  }
});

Deno.test("OC pela OS: liga à peça quando a OS tem UMA só peça do produto (pelo id); duas ou nenhuma, sem vínculo", async () => {
  // itensDitos só aceita product_id em uuid.
  const BAT = "aaaaaaaa-0000-4000-8000-0000000000b1";
  const INV = "aaaaaaaa-0000-4000-8000-0000000000b2";
  const comPecas = (pecas: Linha[]) => {
    const amb = ambiente();
    amb.tabelas.service_orders.push({ id: "os-104", service_order_number: "OS-00104", status: "awaiting_client" });
    amb.tabelas.service_order_parts = pecas;
    return amb;
  };
  const args = { service_order_id: "os-104", product_id: BAT, product_name: "Bateria", quantity: 1, unit_cost: 900 };
  const linhaDaOc = (amb: ReturnType<typeof ambiente>) =>
    amb.tabelas.purchase_order_items.find((i) => i.purchase_order_id === amb.tabelas.purchase_orders.at(-1)!.id)!;

  const uma = comPecas([
    { id: "sop-1", service_order_id: "os-104", product_id: BAT },
    { id: "sop-2", service_order_id: "os-104", product_id: INV },
    { id: "sop-3", service_order_id: "os-outra", product_id: BAT },
  ]);
  assertEquals((await rodar("create_purchase_order_from_so", args, uma)).ok, true);
  assertEquals(linhaDaOc(uma).service_order_part_id, "sop-1");

  const duas = comPecas([
    { id: "sop-1", service_order_id: "os-104", product_id: BAT },
    { id: "sop-4", service_order_id: "os-104", product_id: BAT },
  ]);
  assertEquals((await rodar("create_purchase_order_from_so", args, duas)).ok, true);
  assertEquals("service_order_part_id" in linhaDaOc(duas), false);

  const nenhuma = comPecas([{ id: "sop-2", service_order_id: "os-104", product_id: INV }]);
  assertEquals((await rodar("create_purchase_order_from_so", args, nenhuma)).ok, true);
  assertEquals("service_order_part_id" in linhaDaOc(nenhuma), false);

  // A leitura da peça falha: nada é criado (nem a OC sem vínculo às cegas).
  const falha = ambiente({ falham: ["service_order_parts"] });
  const r = await rodar("create_purchase_order_from_so", args, falha);
  assertStringIncludes(r.error, "Não consegui conferir a peça da OS");
  assertEquals(falha.tabelas.purchase_orders.length, 3);
});

Deno.test("resumo do recebimento: o que chega, de quanto faltava, e quando nasce a conta a pagar", async () => {
  const amb = ambiente();
  const parcial = await resumirRecebimento(amb.db, { ordem_de_compra: "OC-00012", itens: [{ descricao: "bateria", quantidade: 2 }] });
  assertStringIncludes(parcial, "2 de 4 que faltavam");
  assertStringIncludes(parcial, "recebida em parte");
  const tudo = await resumirRecebimento(amb.db, { ordem_de_compra: "OC-00012", receber_tudo: true });
  assertStringIncludes(tudo, "COMPLETA");
  assertStringIncludes(tudo, "R$");
  const ruim = await resumirRecebimento(amb.db, { ordem_de_compra: "OC-00099", receber_tudo: true });
  assert(ruim.startsWith("⚠️") && !ruim.includes("\n"));
});

Deno.test("compras é do admin e do financeiro: vendedor é recusado mesmo pelo WhatsApp (sem RLS)", async () => {
  const r = await rodar("update_purchase_order_status", { ordem_de_compra: "OC-00013", situacao: "enviada" }, ambiente(), "seller");
  assertStringIncludes(r.error, "administrador e do financeiro");
  const rec = await rodar("receive_purchase_order", { ordem_de_compra: "OC-00012", receber_tudo: true }, ambiente(), "seller");
  assertStringIncludes(rec.error, "administrador e do financeiro");
});

// ─── Cotação ───────────────────────────────────────────────────────────────────────────────
Deno.test("listar cotações: abertas por item; leitura que falha não vira lista vazia", async () => {
  const r = await rodar("list_quote_requests", { item: "baterias" });
  assertEquals(r.count, 1, JSON.stringify(r));
  assertEquals(r.results[0].codigo, "COT-00005");
  assertEquals(r.results[0].os, "ORÇ-00080");
  assertEquals(r.results[0].responderam, ["Victron"]);
  const falha = await rodar("list_quote_requests", {}, ambiente({ falham: ["quote_responses"] }));
  assertStringIncludes(falha.error, "respostas");
});

Deno.test("'cancela a cotação de baterias, comprei direto na loja' → cancelada com o motivo; reabrir volta a aberta", async () => {
  const amb = ambiente();
  const r = await rodar("close_quote_request", { item: "baterias", acao: "cancelar", motivo: "comprei direto na loja" }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  const q = amb.tabelas.quote_requests.find((x) => x.id === "q-bat")!;
  assertEquals(q.status, "cancelled");
  assert(q.closed_at);
  assertStringIncludes(String(q.notes), "comprei direto na loja");
  const re = await rodar("reopen_quote_request", { cotacao: "COT-00005" }, amb);
  assertEquals(re.ok, true, JSON.stringify(re));
  assertEquals(q.status, "open");
  assertEquals(q.closed_at, null);
});

Deno.test("'fecha a cotação do cabo com o fornecedor X sem gerar OC' → fechada, fornecedor anotado, nenhuma OC", async () => {
  const amb = ambiente();
  const r = await rodar("close_quote_request", { item: "cabo", acao: "fechar", fornecedor: "Loja do Cabo" }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  const q = amb.tabelas.quote_requests.find((x) => x.id === "q-cabo")!;
  assertEquals(q.status, "closed");
  assertStringIncludes(String(q.notes), "interno\nFechada em");
  assertStringIncludes(String(q.notes), "LOJA DO CABO");
  assertEquals(amb.tabelas.purchase_orders.length, 3);
  // Fornecedor que não é da cotação não é aceito por parecença.
  const outro = await rodar("close_quote_request", { cotacao: "COT-00005", acao: "fechar", fornecedor: "Loja" }, amb);
  assertStringIncludes(outro.error, "Nenhum fornecedor desta cotação");
});

Deno.test("fechar com gerar_oc: OC com os preços do fornecedor (escolhido ou não) e cotação fechada", async () => {
  const amb = ambiente();
  const r = await rodar("close_quote_request", { cotacao: "5", acao: "fechar", fornecedor: "Victron", gerar_oc: true }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(r.ordem_de_compra, "OC-00015");
  assertEquals(r.itens.length, 2);
  assertEquals(r.total, 2 * 950 + 3000);
  assertEquals(amb.tabelas.quote_requests.find((x) => x.id === "q-bat")!.status, "closed");
});

Deno.test("frete e desconto: upsert por (cotação, fornecedor); campo não dito fica como estava", async () => {
  const amb = ambiente();
  const r = await rodar("set_quote_supplier_terms", { cotacao: "COT-00005", fornecedor: "Victron", frete: 80, desconto: 50 }, amb);
  assertEquals(r.ok, true, JSON.stringify(r));
  assertEquals(r.pacote, 2 * 950 + 3000 - 50 + 80);
  const so = await rodar("set_quote_supplier_terms", { cotacao: "COT-00005", fornecedor: "Victron", frete: 0 }, amb);
  assertEquals(so.ok, true);
  assertEquals(amb.tabelas.quote_request_supplier_terms.length, 1);
  assertEquals(amb.tabelas.quote_request_supplier_terms[0].freight, 0);
  assertEquals(amb.tabelas.quote_request_supplier_terms[0].discount, 50);
  const neg = await rodar("set_quote_supplier_terms", { cotacao: "COT-00005", fornecedor: "Victron", frete: -1 }, amb);
  assertStringIncludes(neg.error, "zero ou mais");
});

Deno.test("resumo da exclusão: rascunho mostra itens e total; enviada vira uma linha ⚠️ (recusa antes do 'sim')", async () => {
  const amb = ambiente();
  const ok = await resumirExclusaoDeOC(amb.db, { ordem_de_compra: "OC-00013" });
  assertStringIncludes(ok, "EXCLUIR a *OC-00013*");
  assertStringIncludes(ok, "Cabo PP 2x2,5");
  const enviada = await resumirExclusaoDeOC(amb.db, { ordem_de_compra: "OC-00012" });
  assert(enviada.startsWith("⚠️") && !enviada.includes("\n"), enviada);
});

// ─── O ciclo inteiro, da lista ao "onde buscar" (04/12/2026) ───────────────────────────────
// O pedido do dono: "recebo a lista, o assistente monta a cotação pelo WhatsApp da HBR, mostra o texto de cada
// fornecedor para meu OK, lê as respostas, compara e diz onde está o melhor preço e onde buscar". Sem mensagem real:
// banco de mentira e modo de teste (tudo vai para o número de teste).
Deno.test("ciclo da cotação: lista avulsa → cartão com o texto exato → fila em teste → respostas → melhor compra com endereço", async () => {
  const { buildPendingSummary, resumoQueRecusa } = await import("../agent.ts");
  const amb = ambiente();
  amb.tabelas.suppliers.push(
    { id: "s-mg", name: "MARINE GROUP T1 LTDA", trade_name: "Marine Group T1", phone: "4733330001", opt_out_whatsapp: false, address_line_1: "Rua Blumenau", address_number: "100", neighborhood: "Centro", city: "Itajaí", state: "SC" },
    { id: "s-abt", name: "ABT COMERCIAL ELETRICA LTDA", trade_name: null, phone: "(47) 3333-0002", opt_out_whatsapp: false, address_line_1: "Av. Osvaldo Reis", address_number: "2000", neighborhood: "Praia Brava", city: "Itajaí", state: "SC" },
  );
  const teste = { company_name: "HBR Marine & RV Systems", wa_test_mode: "true", wa_test_number: "5547900001111" };

  // 1. A lista avulsa vira COT, sem OS.
  const cot = await rodar("create_quote_request", {
    supplier_ids: ["s-mg", "s-abt", "s-semzap"],
    items: [{ description: "Fusível MEGA 150 A", quantity: 2 }, { description: "Fusível MIDI 100 A", quantity: 4 }, { description: "Atuador de trava elétrica 12 V", quantity: 1 }],
  }, amb, "admin", teste);
  assertEquals(cot.ok, true, JSON.stringify(cot));
  assertEquals(cot.codigo, "COT-00007");

  // 2. O cartão do "sim" (pelo CÓDIGO, como o modelo costuma passar): quem recebe, quem não e por quê, e o texto exato.
  const cartao = await buildPendingSummary(amb.db, "send_supplier_quote_request", { quote_request_id: "COT-00007" }, { settings: teste });
  assertEquals(resumoQueRecusa("send_supplier_quote_request", cartao), null, cartao);
  assertStringIncludes(cartao, "Cotação *COT-00007* pelo WhatsApp da HBR, para 2 fornecedor(es):");
  assertStringIncludes(cartao, "- Marine Group T1 — 4733330001");
  assertStringIncludes(cartao, "- FORNECEDOR SEM TELEFONE — ⚠️ sem WhatsApp cadastrado, não vai");
  assertStringIncludes(cartao, "🧪 Modo de teste ligado");
  const textoDoCartao = cartao.split("———")[1].trim();

  // 3. O envio (depois do "sim"): vai pela fila, ao número de TESTE, com o MESMO texto do cartão.
  const env = await rodar("send_supplier_quote_request", { quote_request_id: "COT-00007" }, amb, "admin", teste);
  assertEquals(env.ok, true, JSON.stringify(env));
  assertEquals(env.enviados, 2);
  assert(amb.tabelas.whatsapp_send_queue.every((f) => f.phone_normalized === "5547900001111"), "em teste nada vai ao fornecedor");
  assertEquals(amb.tabelas.whatsapp_send_queue[0].message, textoDoCartao);
  assertEquals(amb.tabelas.quote_request_sends.length, 2);

  // 4. As respostas lidas viram preço (com o trecho de origem).
  const resp = (supplier_id: string, item_position: number, unit_price: number) =>
    rodar("record_quote_response", { code: "COT-00007", supplier_id, item_position, unit_price, source: "text", source_excerpt: `${item_position} - R$ ${unit_price}` }, amb, "admin", teste);
  for (const [s, n, p] of [["s-mg", 1, 30], ["s-mg", 2, 20], ["s-mg", 3, 90], ["s-abt", 1, 25], ["s-abt", 2, 22]] as const) {
    assertEquals((await resp(s, n, p)).ok, true);
  }

  // 5. "Onde está o melhor preço e onde eu busco": a conta vem pronta do sistema.
  const cmp = await rodar("get_quote_comparison", { code: "COT-00007" }, amb, "admin", teste);
  const m = cmp.melhor_compra;
  assertEquals(m.tudo_num_lugar, { fornecedor: "Marine Group T1", total: 230, prazo_max_dias: null, onde_buscar: "Rua Blumenau, 100 — Centro, Itajaí/SC", telefone: "4733330001" });
  assertEquals(m.dividindo.total, 220); // 50 (ABT) + 80 (Marine) + 90 (Marine)
  assertEquals(m.dividindo.economia_vs_um_lugar, 10);
  assertEquals(m.dividindo.paradas.map((p: { fornecedor: string; itens: number[]; onde_buscar: string }) => [p.fornecedor, p.itens, p.onde_buscar]), [
    ["Marine Group T1", [2, 3], "Rua Blumenau, 100 — Centro, Itajaí/SC"],
    ["ABT COMERCIAL ELETRICA LTDA", [1], "Av. Osvaldo Reis, 2000 — Praia Brava, Itajaí/SC"],
  ]);
  assertEquals(cmp.fornecedores_sem_resposta, ["FORNECEDOR SEM TELEFONE"]);
});

Deno.test("cartão da cotação: fechada, sem fornecedor com WhatsApp ou leitura que falha = recusa numa linha (a pendência não nasce)", async () => {
  const { buildPendingSummary, resumoQueRecusa } = await import("../agent.ts");
  const amb = ambiente();
  amb.tabelas.quote_requests.find((q) => q.id === "q-cabo")!.status = "cancelled";
  const fechada = await buildPendingSummary(amb.db, "send_supplier_quote_request", { quote_request_id: "COT-00006" }, { settings: {} });
  assertStringIncludes(resumoQueRecusa("send_supplier_quote_request", fechada)!.error, "não está aberta");
  amb.tabelas.quote_requests.find((q) => q.id === "q-bat")!.sent_supplier_ids = ["s-semzap"];
  const semZap = await buildPendingSummary(amb.db, "send_supplier_quote_request", { quote_request_id: "COT-00005" }, { settings: {} });
  assertStringIncludes(resumoQueRecusa("send_supplier_quote_request", semZap)!.error, "Nenhum fornecedor da COT-00005 tem WhatsApp válido");
  const falha = await buildPendingSummary(ambiente({ falham: ["quote_request_items"] }).db, "send_supplier_quote_request", { quote_request_id: "COT-00005" }, { settings: {} });
  assertStringIncludes(resumoQueRecusa("send_supplier_quote_request", falha)!.error, "Não consegui conferir a cotação");
});

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { avisoDeItemFisico, fraseDaPorta, resumoDasParcelas, serviceOrderTools } from "./service-orders.ts";

const avisa = (nome: string) => avisoDeItemFisico(nome) !== null;

Deno.test("avisa quando uma peça identificável entra como texto livre", () => {
  // O caso real que originou a regra (orçamento do Rodrigo, 07/08/2026): o conector entrou
  // por add_material_to_order e foi parar na lista de Serviços.
  assertEquals(avisa("Conector para cabo de dados Starlink"), true);
  assertEquals(avisa("Conector de cabo de dados Starlink"), true);
  assertEquals(avisa("Bateria 12V 100Ah"), true);
  assertEquals(avisa("Disjuntor bipolar 40A"), true);
  assertEquals(avisa("Inversor MultiPlus-II 12/3000"), true);
  assertEquals(avisa("Porta fusível MIDI"), true);
});

Deno.test("não avisa em cobrança não-física nem em conjunto estimado", () => {
  assertEquals(avisa("Materiais e Insumos de Instalação"), false);
  assertEquals(avisa("Deslocamento técnico"), false);
  assertEquals(avisa("Frete"), false);
  assertEquals(avisa("Taxa de emergência"), false);
  assertEquals(avisa("Mão de obra de instalação"), false);
  assertEquals(avisa("Materiais elétricos diversos"), false);
});

Deno.test("palavra de conjunto vence a de item físico — evita falso positivo", () => {
  // "cabo" aparece, mas é claramente um conjunto estimado: não deve travar o fluxo.
  assertEquals(avisa("Materiais diversos: cabos, conectores e terminais"), false);
  assertEquals(avisa("Kit de cabos de alimentação"), false);
  assertEquals(avisa("Serviço de passagem de cabo"), false);
});

Deno.test("é indiferente a acento e caixa", () => {
  assertEquals(avisa("FUSÍVEL 50A"), true);
  assertEquals(avisa("fusivel 50a"), true);
  assertEquals(avisa("Lâmpada de farol"), true);
  assertEquals(avisa("lampada de farol"), true);
});

Deno.test("nome sem indício algum não gera aviso", () => {
  assertEquals(avisa("Ajuste combinado com o cliente"), false);
  assertEquals(avisa(""), false);
});

Deno.test("o aviso diz o que fazer, não só que está errado", () => {
  const aviso = avisoDeItemFisico("Conector para cabo de dados Starlink")!;
  // Sem o caminho de correção, o agente sabe que errou e não sabe sair disso.
  assertEquals(aviso.includes("create_product"), true);
  assertEquals(aviso.includes("add_service_order_item"), true);
  assertEquals(aviso.includes("remove_service_order_item"), true);
});

// ═══ Conserto "piso" (item cancelado): remover/editar vão pela porta os_item_alterar; a recusa vira frase ═══════════════
// Banco falso mínimo: lê em memória, registra toda escrita direta (que não pode haver) e responde a porta como o teste
// mandar. A regra de dinheiro é provada em supabase/tests/os_item_alterar_piso.sql. Dado sintético.

// deno-lint-ignore no-explicit-any
type Linha = Record<string, any>;
type Resposta = { data?: unknown; error?: { code?: string; message: string } | null };

function bancoDaPorta(resposta: Resposta) {
  const tabelas: Record<string, Linha[]> = {
    service_orders: [{ id: "os-1", status: "in_progress", grand_total: 7396 }],
    service_order_parts: [],
    service_order_services: [
      { id: "s1", service_order_id: "os-1", created_at: "1", name_snapshot: "Instalação do inversor", quantity: 1, unit_price_snapshot: 7000, line_total: 7000, discount_amount: 0 },
      { id: "s2", service_order_id: "os-1", created_at: "2", name_snapshot: "Teste de carga", quantity: 1, unit_price_snapshot: 396, line_total: 396, discount_amount: 0 },
    ],
    app_settings: [{ key: "stock_model_v2", value: "on" }],
  };
  const escritas: string[] = [];
  const chamadas: Array<{ nome: string; args: Linha }> = [];
  function from(tabela: string) {
    const filtros: Array<(l: Linha) => boolean> = [];
    let unico = false;
    const ler = () => {
      const res = (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l))).map((l) => ({ ...l }));
      return { data: unico ? res[0] ?? null : res, error: null };
    };
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      order: () => q,
      update: () => { escritas.push(`update:${tabela}`); return q; },
      insert: () => { escritas.push(`insert:${tabela}`); return q; },
      delete: () => { escritas.push(`delete:${tabela}`); return q; },
      maybeSingle: () => { unico = true; return Promise.resolve(ler()); },
      single: () => { unico = true; return Promise.resolve(ler()); },
      // deno-lint-ignore no-explicit-any
      then: (ok: any, ko: any) => Promise.resolve(ler()).then(ok, ko),
    };
    return q;
  }
  const rpc = (nome: string, args: Linha) => {
    chamadas.push({ nome, args });
    return Promise.resolve({ data: resposta.data ?? null, error: resposta.error ?? null });
  };
  return { from, rpc, escritas, chamadas };
}

const ctxDa = (db: unknown) => ({ sb: db, admin: db, userId: "dono-1", userRole: "admin", jwt: "", appOrigin: "", settings: {} }) as never;
const toolDa = (nome: string) => serviceOrderTools.find((t) => t.name === nome)!;

Deno.test("piso: remover com MF002 → 'Não apaguei', a frase do banco e nenhum DELETE direto", async () => {
  const db = bancoDaPorta({ error: { code: "MF002", message: "o total ficaria em R$ 975,00, abaixo dos R$ 1.000,00 que o cliente já pagou" } });
  const r = await toolDa("remove_service_order_item").execute({ service_order_id: "os-1", item_id: "s1" }, ctxDa(db)) as Linha;
  assertEquals(r.error, 'Não apaguei "Instalação do inversor": o total ficaria em R$ 975,00, abaixo dos R$ 1.000,00 que o cliente já pagou. Nada foi alterado.');
  assertEquals(r.nada_alterado, true);
  assertEquals(db.chamadas.map((c) => c.args), [{ p_os: "os-1", p_item: "s1", p_acao: "remover" }]);
  assertEquals(db.escritas, []);
});

Deno.test("piso: remover com MF003 → a frase com 'adicione o item novo antes'", async () => {
  const db = bancoDaPorta({ error: { code: "MF003", message: 'o que o cliente já pagou (R$ 7.000,00) cobre o novo total (R$ 7.000,00) e a conta "Saldo" (R$ 396,00) ficaria zerada' } });
  const r = await toolDa("remove_service_order_item").execute({ service_order_id: "os-1", item_id: "s2" }, ctxDa(db)) as Linha;
  assert(String(r.error).startsWith('Não apaguei "Teste de carga": o que o cliente já pagou (R$ 7.000,00)'), r.error);
  assert(String(r.error).includes("Se é uma troca, adicione o item novo antes"), r.error);
  assert(String(r.error).endsWith("Nada foi alterado."), r.error);
  assertEquals(db.escritas, []);
});

Deno.test("piso: editar com 40P01 → 'tente de novo', sem repetir sozinho", async () => {
  const db = bancoDaPorta({ error: { code: "40P01", message: "deadlock detected" } });
  const r = await toolDa("edit_service_order_item").execute({ service_order_id: "os-1", item_id: "s2", unit_price: 100 }, ctxDa(db)) as Linha;
  assertEquals(r.error, "O financeiro desta OS mudou agora; tente de novo. Nada foi alterado.");
  assertEquals(db.chamadas.length, 1);
  assertEquals(db.escritas, []);
});

Deno.test("piso: remover com sucesso → ok, removido, total_atual e o resumo das parcelas", async () => {
  const db = bancoDaPorta({ data: { item: { id: "s2" }, recebiveis: {
    alteradas: [{ id: "r2", descricao: "saldo", de: 396, para: 96, status: "pending" }],
    avisos: ['a cobrança já enviada de "saldo" ainda mostra R$ 486,16; o saldo da conta agora é R$ 96,00'],
  } } });
  const r = await toolDa("remove_service_order_item").execute({ service_order_id: "os-1", item_id: "s2" }, ctxDa(db)) as Linha;
  assert(r.ok, JSON.stringify(r));
  assertEquals(r.removido, { descricao: "Teste de carga", quantidade: 1, total: 396 });
  assertEquals(r.total_atual, 7396); // o banco falso não recalcula: vem de service_orders
  assertEquals(r.parcelas, ["Saldo: R$ 396,00 passou a R$ 96,00"]);
  assertEquals(r.avisos.length, 1);
  assertEquals(db.escritas, []); // estoque v2 ligado: nenhuma escrita direta
});

Deno.test("piso: editar manda quantidade, preço e nome à porta e usa o total que o banco devolveu", async () => {
  const db = bancoDaPorta({ data: { item: { depois: { quantidade: 2, preco_unitario: 150, total: 300, desconto_da_linha: 0, nome: "Teste de carga completo" } },
    recebiveis: { alteradas: [], avisos: ["O total subiu e não há conta em aberto: faltam R$ 204,00 sem cobrança. Crie a cobrança."] } } });
  const r = await toolDa("edit_service_order_item").execute(
    { service_order_id: "os-1", item_id: "s2", quantity: 2, unit_price: 150, new_description: "  Teste de carga completo " }, ctxDa(db)) as Linha;
  assert(r.ok, JSON.stringify(r));
  assertEquals(db.chamadas[0].args, { p_os: "os-1", p_item: "s2", p_acao: "editar", p_quantidade: 2, p_preco: 150, p_nome: "Teste de carga completo" });
  assertEquals(r.depois, { quantidade: 2, preco_unitario: 150, total: 300, descricao: "Teste de carga completo" });
  assertEquals(r.item, "Teste de carga completo");
  assertEquals("parcelas" in r, false);
  assertEquals(r.avisos, ["O total subiu e não há conta em aberto: faltam R$ 204,00 sem cobrança. Crie a cobrança."]);
  assertEquals(db.escritas, []);
});

// Painel do assistente: o sb é o JWT do usuário (authenticated), que NÃO tem EXECUTE na porta (só service_role, P11 do
// teste SQL); o admin é o service_role do turno. A porta tem de ir pelo admin — pelo sb o banco responde 42501.
const ctxDoPainel = (sb: unknown, admin: unknown) =>
  ({ sb, admin, userId: "dono-1", userRole: "admin", jwt: "jwt", appOrigin: "", settings: {}, canal: "panel" }) as never;
const negado = { error: { code: "42501", message: "permission denied for function os_item_alterar" } };
const naPorta = (db: { chamadas: Array<{ nome: string }> }) => db.chamadas.filter((c) => c.nome === "os_item_alterar").length;

Deno.test("piso no painel: remover chama a porta pelo admin, não pelo sb do usuário", async () => {
  const sb = bancoDaPorta(negado);
  const admin = bancoDaPorta({ data: { item: { id: "s2" }, recebiveis: { alteradas: [], avisos: [] } } });
  const r = await toolDa("remove_service_order_item").execute({ service_order_id: "os-1", item_id: "s2" }, ctxDoPainel(sb, admin)) as Linha;
  assert(r.ok, JSON.stringify(r));
  assertEquals(naPorta(admin), 1);
  assertEquals(naPorta(sb), 0);
  assertEquals([...sb.escritas, ...admin.escritas], []);
});

Deno.test("piso no painel: editar chama a porta pelo admin, não pelo sb do usuário", async () => {
  const sb = bancoDaPorta(negado);
  const admin = bancoDaPorta({ data: { item: { depois: { quantidade: 1, preco_unitario: 300, total: 300, desconto_da_linha: 0, nome: "Teste de carga" } },
    recebiveis: { alteradas: [], avisos: [] } } });
  const r = await toolDa("edit_service_order_item").execute({ service_order_id: "os-1", item_id: "s2", unit_price: 300 }, ctxDoPainel(sb, admin)) as Linha;
  assert(r.ok, JSON.stringify(r));
  assertEquals(naPorta(admin), 1);
  assertEquals(naPorta(sb), 0);
  assertEquals(r.depois.total, 300);
});

Deno.test("piso: fraseDaPorta e resumoDasParcelas (unidades)", () => {
  // MF003 sem pagamento: a frase do banco não fala em "já pagou" (P12 do teste SQL); a edge só acrescenta o que fazer.
  assertEquals(fraseDaPorta({ code: "MF003", message: 'o novo total ficaria em R$ 0,00 e a conta "Saldo" (R$ 628,90) ficaria zerada' }, "remover", "Y"),
    'Não apaguei "Y": o novo total ficaria em R$ 0,00 e a conta "Saldo" (R$ 628,90) ficaria zerada. Se é uma troca, adicione o item ' +
      "novo antes; se não, cancele essa conta no Financeiro e tente de novo. Nada foi alterado.");
  assertEquals(fraseDaPorta({ code: "MF002", message: "x" }, "editar", "Y"), 'Não alterei "Y": x. Nada foi alterado.');
  assertEquals(fraseDaPorta({ code: "55P03", message: "lock" }, "remover", "Y"), "O financeiro desta OS mudou agora; tente de novo. Nada foi alterado.");
  assertEquals(fraseDaPorta({ code: "22023", message: "OS cancelada não pode ser editada." }, "remover", "Y"), "Nada foi alterado: OS cancelada não pode ser editada.");
  assertEquals(resumoDasParcelas(null), {});
  assertEquals(resumoDasParcelas({ alteradas: [{ descricao: "Parcela 2", de: 5000, para: 3000, status: "paid" }], avisos: [] }),
    { parcelas: ["Parcela 2: R$ 5.000,00 passou a R$ 3.000,00 (quitada)"] });
});

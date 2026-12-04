// Item cancelado a pedido do cliente (F3, 04/12/2026): o assistente vê o cancelado, o número dos outros não anda
// (IC-05) e o cancelado não se mexe — nem na via, nem no responsável, nem em remover/editar.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { acharServico, fieldOpsTools } from "./field-ops.ts";
import { escolherLinha } from "./via-do-tecnico.ts";
import { serviceOrderTools } from "./service-orders.ts";

/** Banco de mentira com filtro por igualdade; o resto da cadeia só passa. */
function bancoFalso(tabelas: Record<string, Array<Record<string, unknown>>>) {
  const gravacoes: string[] = [];
  return {
    gravacoes,
    from(tabela: string) {
      const filtros: Array<(l: Record<string, unknown>) => boolean> = [];
      let escrita = false;
      const resultado = () => ({ data: (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l))), error: null });
      // deno-lint-ignore no-explicit-any
      const q: any = {};
      for (const m of ["select", "order", "limit", "range", "not", "gte", "or", "is"]) q[m] = () => q;
      q.eq = (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; };
      q.in = (c: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[c])); return q; };
      for (const m of ["update", "insert", "delete", "upsert"]) q[m] = () => { escrita = true; gravacoes.push(`${m}:${tabela}`); return q; };
      q.maybeSingle = () => Promise.resolve({ data: resultado().data[0] ?? null, error: null });
      q.single = q.maybeSingle;
      // deno-lint-ignore no-explicit-any
      q.then = (ok: any, ko: any) => Promise.resolve(escrita ? { data: null, error: null } : resultado()).then(ok, ko);
      return q;
    },
    // deno-lint-ignore no-explicit-any
    rpc: (nome: string) => { gravacoes.push(`rpc:${nome}`); return Promise.resolve({ data: null, error: null }) as any; },
  };
}

const ctx = (db: ReturnType<typeof bancoFalso>, userRole = "admin") =>
  ({ sb: db, admin: db, userId: "u", userRole, jwt: "", appOrigin: "", settings: {} }) as never;
// deno-lint-ignore no-explicit-any
const ferramenta = (lista: Array<{ name: string }>, nome: string) => lista.find((t) => t.name === nome) as any;

const VIVAS = [
  { id: "s1", service_order_id: "os1", created_at: "2026-12-01T09:00:00Z", name_snapshot: "Instalação do inversor", quantity: 1, unit_price_snapshot: 100, line_total: 100, discount_amount: 0 },
  { id: "s3", service_order_id: "os1", created_at: "2026-12-01T11:00:00Z", name_snapshot: "Teste final", quantity: 1, unit_price_snapshot: 100, line_total: 100, discount_amount: 0 },
];
const CANCELADO = {
  id: "c2", service_order_id: "os1", tipo: "servico", ordem_em: "2026-12-01T10:00:00Z", nome: "Troca das baterias",
  quantidade: 1, total: 4950, cancelado_em: "2026-11-26T15:00:00Z", motivo: "cliente desistiu", cancelado_por: "u-1",
};

Deno.test("acharServico: o 3 continua 3; o 2 cancelado devolve o aviso (pelo número e pelo nome), nunca a linha", () => {
  const cancelados = [CANCELADO];
  assertEquals((acharServico(VIVAS, "3", cancelados) as { linha: { id: string }; numero: number }).numero, 3);
  assertEquals((acharServico(VIVAS, "serviço 3", cancelados) as { linha: { id: string } }).linha.id, "s3");
  const peloNumero = acharServico(VIVAS, "2", cancelados) as { erro: string };
  assertStringIncludes(peloNumero.erro, "O serviço 2 (Troca das baterias) foi cancelado pelo cliente em 26/11");
  const peloNome = acharServico(VIVAS, "baterias", cancelados) as { erro: string };
  assertStringIncludes(peloNome.erro, "foi cancelado pelo cliente");
  // Sem cancelado, é o de sempre: o 2 é o "Teste final".
  assertEquals((acharServico(VIVAS, "2") as { linha: { id: string } }).linha.id, "s3");
});

Deno.test("escolherLinha (responsável): número fixo e aviso no cancelado", () => {
  const linhas = VIVAS.map((l) => ({ id: l.id, nome: l.name_snapshot, created_at: l.created_at }));
  assertEquals(escolherLinha("3", linhas, [CANCELADO]), { linha: { id: "s3", nome: "Teste final", n: 3 } });
  const r = escolherLinha("2", linhas, [CANCELADO]);
  assert("erro" in r);
  assertStringIncludes(r.erro, "foi cancelado pelo cliente");
});

Deno.test("update_service_order_via: serviço cancelado é recusado e nada é gravado (IC-05)", async () => {
  // acharOS só aceita o uuid (ou o número): a OS daqui tem um.
  const OS = "11111111-1111-4111-8111-111111111111";
  const db = bancoFalso({
    service_orders: [{ id: OS, service_order_number: "OS-00200", status: "in_progress" }],
    service_order_services: VIVAS.map((l) => ({ ...l, service_order_id: OS })),
    service_order_itens_cancelados: [{ ...CANCELADO, service_order_id: OS }],
  });
  const r = await ferramenta(fieldOpsTools, "update_service_order_via").execute(
    { service_order_id: OS, servicos: [{ servico: "2", situacao: "feito" }] },
    ctx(db),
  );
  assertStringIncludes(String(r.error), "foi cancelado pelo cliente");
  assertEquals(db.gravacoes, []);
});

Deno.test("get_service_order: itens_cancelados só com cancelado, número fixo, motivo e quem; valor não vai ao técnico", async () => {
  const tabelas = {
    service_orders: [{ id: "os1", service_order_number: "OS-00200", status: "in_progress" }],
    service_order_services: VIVAS,
    service_order_parts: [],
    app_users: [{ id: "u-1", full_name: "Gustavo" }],
  };
  const tool = ferramenta(serviceOrderTools, "get_service_order");
  const sem = await tool.execute({ id: "os1" }, ctx(bancoFalso({ ...tabelas })));
  assertEquals("itens_cancelados" in sem, false);
  assertEquals("valor_cancelado" in sem, false);
  assertEquals(sem.services.map((s: { numero: number }) => s.numero), [1, 2]);

  const com = await tool.execute({ id: "os1" }, ctx(bancoFalso({ ...tabelas, service_order_itens_cancelados: [CANCELADO] })));
  assertEquals(com.services.map((s: { numero: number }) => s.numero), [1, 3]);
  assertEquals(com.itens_cancelados, [{
    item_id: "c2", tipo: "service", numero: 2, nome: "Troca das baterias", quantidade: 1, valor: 4950,
    cancelado_em: "2026-11-26T15:00:00Z", motivo: "cliente desistiu", quem: "Gustavo",
  }]);
  assertEquals(com.valor_cancelado, 4950);

  const tecnico = await tool.execute({ id: "os1" }, ctx(bancoFalso({ ...tabelas, service_order_itens_cancelados: [CANCELADO] }), "technician"));
  assertEquals("valor" in tecnico.itens_cancelados[0], false);
  assertEquals("valor_cancelado" in tecnico, false);
  // Revisão da F3: o técnico também não recebe o motivo nem quem cancelou (a regra da tela).
  assertEquals("motivo" in tecnico.itens_cancelados[0], false);
  assertEquals("quem" in tecnico.itens_cancelados[0], false);
  assertEquals(tecnico.itens_cancelados[0].numero, 2);
});

Deno.test("remover/editar item cancelado: a dica de reativar, sem chamar a porta", async () => {
  for (const [nome, args] of [
    ["remove_service_order_item", { service_order_id: "os1", description: "Troca das baterias" }],
    ["remove_service_order_item", { service_order_id: "os1", item_id: "c2" }],
    ["edit_service_order_item", { service_order_id: "os1", description: "baterias", quantity: 2 }],
  ] as const) {
    const db = bancoFalso({
      service_orders: [{ id: "os1", service_order_number: "OS-00200", status: "in_progress" }],
      service_order_services: VIVAS,
      service_order_parts: [],
      service_order_itens_cancelados: [CANCELADO],
    });
    const r = await ferramenta(serviceOrderTools, nome).execute(args, ctx(db));
    assertStringIncludes(String(r.error), "está cancelado a pedido do cliente desde 26/11", `${nome} ${JSON.stringify(args)}`);
    assertEquals(r.nada_alterado, true);
    assertEquals(db.gravacoes, []);
  }
});

// Revisão da F3: número/ordinal que cai no serviço cancelado NÃO atropela a pergunta (o "4" do cartão da proposta
// costuma ser peça; "o quarto" pode ser o cômodo). A pergunta sai com as opções e as peças, e o cancelado vem só como
// informação — nunca como opção, e nada é gravado.
const PECA = { id: "p1", service_order_id: "os1", created_at: "2026-12-01T12:00:00Z", product_id: "prod1", quantity: 1, unit_sale_snapshot: 80, unit_cost_snapshot: 40, line_total_sale: 80, discount_amount: 0, products: { name: "Disjuntor 40A" } };

Deno.test("remover/editar pelo número do serviço cancelado: pergunta com as peças e o cancelado como informação", async () => {
  for (const nome of ["remove_service_order_item", "edit_service_order_item"] as const) {
    const db = bancoFalso({
      service_orders: [{ id: "os1", service_order_number: "OS-00200", status: "in_progress" }],
      service_order_services: VIVAS,
      service_order_parts: [PECA],
      service_order_itens_cancelados: [CANCELADO],
    });
    const args = nome === "edit_service_order_item"
      ? { service_order_id: "os1", description: "2", quantity: 2 }
      : { service_order_id: "os1", description: "2" };
    const r = await ferramenta(serviceOrderTools, nome).execute(args, ctx(db));
    assertEquals(r.needs_choice, true, nome);
    assertEquals(r.nada_alterado, true);
    assertEquals("error" in r, false);
    // a peça do cartão continua oferecida
    assertEquals(r.pecas.map((p: { item_id: string }) => p.item_id), ["p1"]);
    // os vivos são as opções; o cancelado, não
    assertEquals(r.options.map((o: { item_id: string }) => o.item_id), ["s1", "s3"]);
    assertStringIncludes(r.message, "cancelado a pedido do cliente desde 26/11");
    assertEquals(r.item_cancelado, { item_id: "c2", numero: 2, descricao: "Troca das baterias" });
    assertEquals(db.gravacoes, []);
  }
});

Deno.test("remover pelo ordinal do serviço cancelado: o cômodo do nome entra nas opções, o cancelado só informa", async () => {
  const cancelado4 = { ...CANCELADO, id: "c4", ordem_em: "2026-12-01T11:30:00Z", nome: "Troca do guincho" };
  const vivas = [
    ...VIVAS,
    { id: "s5", service_order_id: "os1", created_at: "2026-12-01T12:00:00Z", name_snapshot: "Ar-condicionado do quarto", quantity: 1, unit_price_snapshot: 100, line_total: 100, discount_amount: 0 },
  ];
  const db = bancoFalso({
    service_orders: [{ id: "os1", service_order_number: "OS-00200", status: "in_progress" }],
    service_order_services: vivas,
    service_order_parts: [],
    service_order_itens_cancelados: [CANCELADO, cancelado4],
  });
  const r = await ferramenta(serviceOrderTools, "remove_service_order_item").execute({ service_order_id: "os1", description: "o quarto" }, ctx(db));
  assertEquals(r.needs_choice, true);
  assertEquals("error" in r, false);
  // s1=1, c2=2, s3=3, c4=4, s5=5: "o quarto" é o cancelado 4 OU o cômodo do s5 — a opção é o s5
  assertEquals(r.options.map((o: { item_id: string }) => o.item_id), ["s5"]);
  assertStringIncludes(r.message, "Ar-condicionado do quarto");
  assertStringIncludes(r.message, "cancelado a pedido do cliente");
  assertEquals(r.item_cancelado, { item_id: "c4", numero: 4, descricao: "Troca do guincho" });
  assertEquals(db.gravacoes, []);
});

Deno.test("número do cancelado numa OS sem nenhum item vivo: aí recusa (não há o que perguntar)", async () => {
  const db = bancoFalso({
    service_orders: [{ id: "os1", service_order_number: "OS-00200", status: "in_progress" }],
    service_order_services: [],
    service_order_parts: [],
    service_order_itens_cancelados: [{ ...CANCELADO, ordem_em: "2026-12-01T08:00:00Z" }],
  });
  const r = await ferramenta(serviceOrderTools, "remove_service_order_item").execute({ service_order_id: "os1", description: "1" }, ctx(db));
  assertStringIncludes(String(r.error), "está cancelado a pedido do cliente desde 26/11");
  assertEquals(db.gravacoes, []);
});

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
});

Deno.test("remover/editar item cancelado: a dica de reativar, sem chamar a porta", async () => {
  for (const [nome, args] of [
    ["remove_service_order_item", { service_order_id: "os1", description: "Troca das baterias" }],
    ["remove_service_order_item", { service_order_id: "os1", description: "2" }],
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

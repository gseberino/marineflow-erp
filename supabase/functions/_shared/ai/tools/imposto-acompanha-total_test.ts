// Imposto acompanha o total (item cancelado, conserto "imposto", 27/11/2026): set_service_order_charges grava o % e
// deixa o R$ para o banco (gatilho trg_calcula_imposto_pelo_pct); em R$, grava o valor fixo e solta o %.
// Banco falso que filtra e grava em memória; o "gatilho" é simulado no update. Dado sintético.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { serviceOrderTools } from "./service-orders.ts";

// deno-lint-ignore no-explicit-any
type Linha = Record<string, any>;

function bancoFalso(tabelas: Record<string, Linha[]>, gatilho?: (l: Linha, v: Linha) => void) {
  const gravacoes: Array<{ op: string; tabela: string; valor?: Linha }> = [];
  function consulta(tabela: string) {
    const filtros: Array<(l: Linha) => boolean> = [];
    let op: "select" | "update" = "select";
    let valor: Linha = {};
    let unico = false;
    const executar = () => {
      const todas = (tabelas[tabela] ??= []);
      const alvo = todas.filter((l) => filtros.every((f) => f(l)));
      if (op === "update") {
        alvo.forEach((l) => { Object.assign(l, valor); if (tabela === "service_orders") gatilho?.(l, valor); });
        gravacoes.push({ op, tabela, valor });
      }
      const res = alvo.map((l) => ({ ...l }));
      return unico ? { data: res[0] ?? null, error: null } : { data: res, error: null };
    };
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      neq: (c: string, v: unknown) => { filtros.push((l) => l[c] !== v); return q; },
      in: (c: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[c])); return q; },
      order: () => q,
      limit: () => q,
      update: (v: Linha) => { op = "update"; valor = v; return q; },
      single: () => { unico = true; return Promise.resolve(executar()); },
      maybeSingle: () => { unico = true; return Promise.resolve(executar()); },
      // deno-lint-ignore no-explicit-any
      then: (ok: any, ko: any) => Promise.resolve(executar()).then(ok, ko),
    };
    return q;
  }
  return { from: consulta, rpc: () => Promise.resolve({ data: null, error: null }), gravacoes, tabelas };
}

const ctxCom = (db: unknown) => ({ sb: db, admin: db, userId: "dono-1", userRole: "admin", jwt: "", appOrigin: "", settings: {} }) as never;
const tool = serviceOrderTools.find((t) => t.name === "set_service_order_charges")!;
const OS = "11111111-1111-4111-8111-111111111301";

function orcamento(extra: Linha = {}) {
  return {
    service_orders: [{
      id: OS, service_order_number: "ORÇ-00301", status: "draft", grand_total: 1500, tax_amount: 0, tax_pct: null,
      // totais GRAVADOS velhos de propósito: a base do TS (1.000) não é a do banco (1.500)
      labor_cost_total: 1000, parts_cost_total: 0, operational_cost_total: 0, travel_cost_total: 0,
      is_travel_billable: true, subcontract_cost_total: 0, discount_amount: 0, commission_rate: null, ...extra,
    }],
    receivables: [],
  };
}

// o gatilho do banco: com %, calcula o R$ sobre a base do banco (1.500)
const gatilhoDoBanco = (l: Linha) => { if (l.tax_pct != null) l.tax_amount = Math.round(1500 * l.tax_pct) / 100; };

Deno.test("imposto em %: grava só tax_pct (sem R$ calculado em TS) e responde com o R$ do banco", async () => {
  const db = bancoFalso(orcamento(), gatilhoDoBanco);
  const r = await tool.execute({ service_order_id: OS, tax_percent: 6 }, ctxCom(db)) as Linha;
  assert(r.ok, JSON.stringify(r));
  const patch = db.gravacoes.find((g) => g.tabela === "service_orders" && "tax_pct" in (g.valor ?? {}))?.valor;
  assertEquals(patch, { tax_pct: 6 });
  assertEquals(r.depois.imposto, 90); // 6% de 1.500 (a base do banco), não 60 (a dos totais velhos)
  assertEquals(r.depois.imposto_pct, 6);
  assertEquals(r.antes.imposto_pct, null);
});

Deno.test("imposto em R$: grava o valor fixo e solta o %", async () => {
  const db = bancoFalso(orcamento({ tax_pct: 6, tax_amount: 90 }), gatilhoDoBanco);
  const r = await tool.execute({ service_order_id: OS, tax_amount: 64 }, ctxCom(db)) as Linha;
  assert(r.ok, JSON.stringify(r));
  const patch = db.gravacoes.find((g) => g.tabela === "service_orders" && "tax_amount" in (g.valor ?? {}))?.valor;
  assertEquals(patch, { tax_amount: 64, tax_pct: null });
  assertEquals(r.depois.imposto, 64);
  assertEquals(r.depois.imposto_pct, null);
  assertEquals(r.antes.imposto_pct, 6);
});

// Revisão (01/12/2026): já era valor fixo — a chave tax_pct não vai (a mesma regra da tela).
Deno.test("imposto em R$ numa OS que já era valor fixo: grava só o R$", async () => {
  const db = bancoFalso(orcamento({ tax_pct: null, tax_amount: 30 }), gatilhoDoBanco);
  const r = await tool.execute({ service_order_id: OS, tax_amount: 64 }, ctxCom(db)) as Linha;
  assert(r.ok, JSON.stringify(r));
  const patch = db.gravacoes.find((g) => g.tabela === "service_orders" && "tax_amount" in (g.valor ?? {}))?.valor;
  assertEquals(patch, { tax_amount: 64 });
  assertEquals(r.depois.imposto, 64);
});

Deno.test("imposto em % fora da faixa é recusado antes de gravar", async () => {
  const db = bancoFalso(orcamento());
  const negativo = await tool.execute({ service_order_id: OS, tax_percent: -1 }, ctxCom(db)) as Linha;
  const demais = await tool.execute({ service_order_id: OS, tax_percent: 101 }, ctxCom(db)) as Linha;
  assert(negativo.error && demais.error);
  assertEquals(db.gravacoes.filter((g) => g.op === "update").length, 0);
});

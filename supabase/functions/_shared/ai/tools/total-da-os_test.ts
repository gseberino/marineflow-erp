// Conferência do total da OS contra as contas a receber (17/12/2026, caso Sérgio). Dados fictícios.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { allTools } from "./index.ts";
import { conferirTotalDaOs, type RetratoDoTotal } from "./total-da-os.ts";
import { bancoFalso, ctxDe, type Linha } from "./banco-falso-fakes_test.ts";

const tool = (nome: string) => {
  const t = allTools.find((x) => x.name === nome);
  if (!t) throw new Error(`sem ${nome}`);
  return t;
};

const OS = "os-fict-132";
const retrato = (total: number, soma: number, contas: number, fora: RetratoDoTotal["fora"] = null): RetratoDoTotal =>
  ({ osId: OS, numero: "OS-00132", total: total * 100, soma: soma * 100, contas, fora });

// ── a regra (pura) ───────────────────────────────────────────────────────────────────────────

Deno.test("conferir: caso Sérgio — 1.200 vira 800 e a de 400 não nasce → avisa o que falta", () => {
  assertEquals(
    conferirTotalDaOs(retrato(1200, 1200, 1), retrato(1200, 800, 1)),
    "Atenção: a OS-00132 tem total R$ 1.200,00 e as contas a receber somam R$ 800,00 — faltam R$ 400,00.",
  );
});

Deno.test("conferir: 800 + 400 somam o total → sem aviso", () => {
  assertEquals(conferirTotalDaOs(retrato(1200, 800, 1), retrato(1200, 1200, 2)), null);
  assertEquals(conferirTotalDaOs(retrato(1200, 1200, 1), retrato(1200, 1200, 2)), null);
});

Deno.test("conferir: OS sem conta a receber antes nem depois não avisa; agrupada e cancelada também não", () => {
  assertEquals(conferirTotalDaOs(retrato(1200, 0, 0), retrato(1200, 0, 0)), null);
  assertEquals(conferirTotalDaOs(null, retrato(1200, 0, 0)), null);
  assertEquals(conferirTotalDaOs(retrato(1200, 1200, 1), retrato(1200, 800, 1, "agrupada")), null);
  assertEquals(conferirTotalDaOs(retrato(1200, 1200, 1), retrato(1200, 0, 0, "cancelada")), null);
});

Deno.test("conferir: diferença que já existia e não mudou não é desta mudança; se mudou, avisa", () => {
  // OS antiga com centavos de diferença: mudar o vencimento não deve acusar nada
  assertEquals(conferirTotalDaOs(retrato(1865.47, 1866, 1), retrato(1865.47, 1866, 1)), null);
  assertStringIncludes(conferirTotalDaOs(retrato(1200, 800, 1), retrato(1200, 500, 1))!, "faltam R$ 700,00");
});

Deno.test("conferir: conta a mais que o total diz quanto passa; sem o 'antes' (leitura falhou) avisa se não bate", () => {
  assertStringIncludes(conferirTotalDaOs(retrato(1200, 1200, 1), retrato(1200, 1500, 2))!, "passam R$ 300,00 do total");
  assertStringIncludes(conferirTotalDaOs(null, retrato(1200, 800, 1))!, "faltam R$ 400,00");
  // cancelar a única conta de uma OS que batia: o total fica sem nada a receber
  assertStringIncludes(conferirTotalDaOs(retrato(1200, 1200, 1), retrato(1200, 0, 0))!, "somam R$ 0,00 — faltam R$ 1.200,00");
});

// ── nas ferramentas (banco falso) ────────────────────────────────────────────────────────────

function cenario(falhas: Record<string, string> = {}) {
  const tabelas: Record<string, Linha[]> = {
    service_orders: [{ id: OS, service_order_number: "OS-00132", grand_total: 1200, status: "completed", merged_into_id: null }],
    receivables: [{ id: "rec-1", client_id: "cli-ficticio", service_order_id: OS, amount: 1200, paid_amount: 0, balance_amount: 1200, status: "pending" }],
    payments: [],
  };
  const b = bancoFalso(tabelas, falhas, {
    // A função do banco que corrige o lançamento, no mínimo: aplica os campos na conta.
    corrigir_lancamento: (a) => {
      const conta = tabelas.receivables.find((r) => r.id === a.p_id)!;
      Object.assign(conta, a.p_campos);
      return { data: { ok: true, corrigido: a.p_id }, error: null };
    },
    cancelar_lancamento: (a) => {
      tabelas.receivables.find((r) => r.id === a.p_id)!.status = "cancelled";
      return { data: { ok: true }, error: null };
    },
  });
  return { ...b, tabelas };
}

Deno.test("update_receivable: caso Sérgio — 1.200 → 800 sem a conta dos 400 devolve o aviso e não mexe em mais nada", async () => {
  const c = cenario();
  const r = await tool("update_receivable").execute({ receivable_id: "rec-1", amount: 800 }, ctxDe(c.db)) as Record<string, unknown>;
  assertEquals(r.ok, true);
  assertEquals(r.aviso_do_total, "Atenção: a OS-00132 tem total R$ 1.200,00 e as contas a receber somam R$ 800,00 — faltam R$ 400,00.");
  assertStringIncludes(String(r.o_que_fazer_com_o_aviso), "pergunte se cria a conta do saldo");
  // só conferiu: nenhuma conta nova, nenhuma gravação além da correção pedida
  assertEquals(c.tabelas.receivables.length, 1);
  assertEquals(c.gravacoes.length, 0);
});

Deno.test("update_receivable + create_receivable: 800 hoje e 400 na quarta → a segunda chamada fecha o total, sem aviso", async () => {
  const c = cenario();
  await tool("update_receivable").execute({ receivable_id: "rec-1", amount: 800 }, ctxDe(c.db));
  const r = await tool("create_receivable").execute({
    client_id: "cli-ficticio", description: "Saldo OS-00132", issue_date: "2026-12-17", due_date: "2026-12-23", amount: 400, service_order_id: OS,
  }, ctxDe(c.db)) as Record<string, unknown>;
  assertEquals(r.ok, true);
  assertEquals(r.aviso_do_total, undefined);
  assertEquals(c.tabelas.receivables.reduce((t, x) => t + x.amount, 0), 1200);
});

Deno.test("create_receivable: OS que ainda não tinha conta a receber e conta sem OS", async () => {
  const c = cenario();
  c.tabelas.receivables.length = 0;
  // conta sem OS (avulsa): nada a conferir
  const avulsa = await tool("create_receivable").execute({
    client_id: "cli-ficticio", description: "Avulsa", issue_date: "2026-12-17", due_date: "2026-12-20", amount: 50,
  }, ctxDe(c.db)) as Record<string, unknown>;
  assertEquals(avulsa.aviso_do_total, undefined);
  // a OS inteira de uma vez: bate
  const inteira = await tool("create_receivable").execute({
    client_id: "cli-ficticio", description: "OS-00132", issue_date: "2026-12-17", due_date: "2026-12-20", amount: 1200, service_order_id: OS,
  }, ctxDe(c.db)) as Record<string, unknown>;
  assertEquals(inteira.aviso_do_total, undefined);
});

Deno.test("cancelar_lancamento: cancelar a única conta da OS avisa que o total ficou sem nada a receber", async () => {
  const c = cenario();
  const r = await tool("cancelar_lancamento").execute({ receivable_id: "rec-1", motivo: "lançado em dobro" }, ctxDe(c.db)) as Record<string, unknown>;
  assertEquals(r.ok, true);
  assertStringIncludes(String(r.aviso_do_total), "somam R$ 0,00 — faltam R$ 1.200,00");
});

Deno.test("falha de leitura não derruba a ferramenta: a mudança vale e o resultado diz que não conferiu", async () => {
  const c = cenario({ "select:service_orders": "tempo esgotado" });
  const r = await tool("update_receivable").execute({ receivable_id: "rec-1", due_date: "2026-12-30" }, ctxDe(c.db)) as Record<string, unknown>;
  assertEquals(r.ok, true);
  assertEquals(c.tabelas.receivables[0].due_date, "2026-12-30");
  assertStringIncludes(String(r.aviso_do_total), "Não consegui conferir");
  assert(!("o_que_fazer_com_o_aviso" in r));
});

Deno.test("recusa da ferramenta passa como veio, sem conferência", async () => {
  const c = cenario();
  // nenhum campo para alterar: a ferramenta recusa antes de tudo
  const r = await tool("update_receivable").execute({ receivable_id: "rec-1" }, ctxDe(c.db)) as Record<string, unknown>;
  assert("error" in r);
  assertEquals(r.aviso_do_total, undefined);
});

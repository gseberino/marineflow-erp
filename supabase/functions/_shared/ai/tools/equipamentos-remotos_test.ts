// As ferramentas da conexão remota com um banco de mentira (só o que elas usam do supabase-js).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { equipamentosRemotosTools } from "./equipamentos-remotos.ts";
import { hashDaAcao } from "../../remoto/acoes.ts";
import type { ToolCtx } from "./registry.ts";

const porNome = Object.fromEntries(equipamentosRemotosTools.map((t) => [t.name, t]));
// deno-lint-ignore no-explicit-any
const rodar = (nome: string, args: unknown, c: ToolCtx): Promise<any> => Promise.resolve(porNome[nome].execute(args, c));
const ID_EQ = "37da3ed0-8777-4779-8712-6215f88bc255";

// deno-lint-ignore no-explicit-any
type Linha = Record<string, any>;

class Consulta {
  private filtros: Array<(l: Linha) => boolean> = [];
  private lim = Infinity;
  private ord: { col: string; asc: boolean } | null = null;
  constructor(private banco: BancoFalso, private tabela: string) {}
  select(_c?: string) { return this; }
  eq(c: string, v: unknown) { this.filtros.push((l) => l[c] === v); return this; }
  order(col: string, o?: { ascending?: boolean }) { this.ord = { col, asc: o?.ascending !== false }; return this; }
  limit(n: number) { this.lim = n; return this; }
  private linhas() {
    let r = (this.banco.tabelas[this.tabela] ?? []).filter((l) => this.filtros.every((f) => f(l)));
    if (this.ord) {
      const { col, asc } = this.ord;
      r = [...r].sort((a, b) => (a[col] < b[col] ? -1 : 1) * (asc ? 1 : -1));
    }
    return r.slice(0, this.lim);
  }
  maybeSingle() { return Promise.resolve({ data: this.linhas()[0] ?? null, error: null }); }
  then<T>(ok: (v: { data: Linha[]; error: null }) => T) { return Promise.resolve({ data: this.linhas(), error: null }).then(ok); }
  insert(l: Linha) {
    (this.banco.tabelas[this.tabela] ??= []).push(l);
    return Promise.resolve({ error: null });
  }
}

class BancoFalso {
  tabelas: Record<string, Linha[]> = {
    equipamentos_de_ajuda: [{
      id: ID_EQ, nome: "Pi do Nelson (NelsonSI78)", cliente: "Nelson - motorhome", ativo: true,
      ultimo_contato_em: new Date().toISOString(), status_remoto: { kiosk_aberto: true, erros_recentes: ["a", "b"], disco: { usado_pct: 40 } },
      status_em: new Date().toISOString(), agente_versao: "remoto-1",
    }, {
      id: "00000000-0000-4000-8000-0000000000aa", nome: "Pi antigo", cliente: null, ativo: false,
      ultimo_contato_em: null, status_remoto: null, status_em: null, agente_versao: null,
    }],
    acoes_remotas: [],
  };
  from(t: string) { return new Consulta(this, t); }
}

function ctx(banco: BancoFalso, role = "admin"): ToolCtx {
  return { sb: banco, admin: banco, userId: "u-dono", userRole: role as ToolCtx["userRole"], jwt: "", appOrigin: "", settings: {}, canal: "panel" };
}

Deno.test("só administrador", async () => {
  const b = new BancoFalso();
  for (const t of equipamentosRemotosTools) assertEquals(t.roles, ["admin"]);
  const r = await rodar("listar_equipamentos_remotos", {}, ctx(b, "financial"));
  assertEquals(r, { error: "Apenas administrador." });
  const r2 = await rodar("pedir_acao_ao_equipamento", { equipamento: "Nelson", tipo: "status" }, ctx(b, "technician"));
  assert("error" in r2);
  assertEquals(b.tabelas.acoes_remotas.length, 0);
});

Deno.test("lista só os ativos, com o resumo do estado", async () => {
  const r = await rodar("listar_equipamentos_remotos", {}, ctx(new BancoFalso()));
  assertEquals(r.equipamentos.length, 1);
  assertEquals(r.equipamentos[0].no_ar, true);
  assertEquals(r.equipamentos[0].estado, { painel_aberto: true, disco: { usado_pct: 40 }, erros_recentes: 2 });
});

Deno.test("risco: leituras rodam direto, o resto pede o sim", () => {
  const t = porNome.pedir_acao_ao_equipamento;
  for (const tipo of ["status", "erros", "logs"]) assertEquals(t.computeRisk!({ tipo }), "low");
  for (const tipo of ["recarregar_painel", "reiniciar", "atualizar", "script", "outro"]) assertEquals(t.computeRisk!({ tipo }), "medium");
});

Deno.test("pedir ação: grava pendente com o hash canônico que o Pi confere", async () => {
  const b = new BancoFalso();
  const r = await rodar("pedir_acao_ao_equipamento", 
    { equipamento: "nelson", tipo: "script", parametros: { script: "uptime" }, motivo: "ver se ligou" }, ctx(b));
  assertEquals(r.status, "pendente");
  const l = b.tabelas.acoes_remotas[0];
  assertEquals(l.equipamento_id, ID_EQ);
  assertEquals(l.parametros, { script: "uptime", interprete: "bash", como: "root" });
  assertEquals(l.pedido_por, "assistente:u-dono");
  assertEquals(l.motivo, "ver se ligou");
  const esperado = await hashDaAcao({
    equipamentoId: ID_EQ, acaoId: l.id, tipo: "script", parametros: l.parametros, tempoLimiteS: 120,
    expiraEmS: Math.floor(Date.parse(l.expira_em) / 1000),
  });
  assertEquals(l.conteudo_sha256, esperado);
});

Deno.test("pedir ação: inválida ou equipamento desconhecido não grava nada", async () => {
  const b = new BancoFalso();
  assert("error" in await rodar("pedir_acao_ao_equipamento", { equipamento: "nelson", tipo: "rm" }, ctx(b)));
  assert("error" in await rodar("pedir_acao_ao_equipamento", { equipamento: "Pi antigo", tipo: "status" }, ctx(b)));
  assertEquals(porNome.pedir_acao_ao_equipamento.preValidar!({ tipo: "script", parametros: {} }, ctx(b))?.error,
    "Ação recusada: script: o texto do comando ou do script.");
  assertEquals(b.tabelas.acoes_remotas.length, 0);
});

Deno.test("resultado: mostra o fim da saída quando é longa", async () => {
  const b = new BancoFalso();
  const id = "11111111-2222-4333-8444-555555555555";
  b.tabelas.acoes_remotas.push({
    id, equipamento_id: ID_EQ, tipo: "logs", status: "concluida", saida: "x".repeat(25_000) + "FIM", saida_cortada: false,
    codigo_saida: 0, equipamentos_de_ajuda: { nome: "Pi do Nelson" },
  });
  const r = await rodar("resultado_da_acao_remota", { acao_id: id }, ctx(b));
  assertEquals(r.status, "concluida");
  assert(r.saida.endsWith("FIM") && r.saida.length === 20_000);
  assert(r.saida_cortada);
  assert("error" in await rodar("resultado_da_acao_remota", { acao_id: "x" }, ctx(b)));
});

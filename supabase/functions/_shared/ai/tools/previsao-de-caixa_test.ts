// As três leituras da previsão de caixa com um banco de mentira (só o rpc que elas usam).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { diasDaPrevisao, previsaoDeCaixaTools } from "./previsao-de-caixa.ts";
import { allTools } from "./index.ts";
import type { ToolCtx } from "./registry.ts";

const porNome = Object.fromEntries(previsaoDeCaixaTools.map((t) => [t.name, t]));
// deno-lint-ignore no-explicit-any
const rodar = (nome: string, args: unknown, c: ToolCtx): Promise<any> => Promise.resolve(porNome[nome].execute(args, c));

class BancoFalso {
  chamadas: Array<{ funcao: string; args: Record<string, unknown> }> = [];
  constructor(private resposta: { data?: unknown; error?: { message: string } | null } = {}) {}
  rpc(funcao: string, args: Record<string, unknown>) {
    this.chamadas.push({ funcao, args });
    return Promise.resolve({ data: this.resposta.data ?? { ok: true }, error: this.resposta.error ?? null });
  }
  from(): never { throw new Error("as leituras da previsão não leem tabela direto"); }
}

function ctx(banco: BancoFalso, role = "admin"): ToolCtx {
  return { sb: banco, admin: banco, userId: "u-dono", userRole: role as ToolCtx["userRole"], jwt: "", appOrigin: "", settings: {}, canal: "panel" };
}

Deno.test("as três estão na lista, são só leitura e só de administrador e financeiro", () => {
  for (const nome of ["previsao_de_caixa", "quem_cobrar", "contas_da_semana"]) {
    const t = allTools.find((x) => x.name === nome);
    assert(t, `${nome} fora de allTools`);
    assertEquals(t.risk, "low");
    assertEquals(t.roles, ["admin", "financial"]);
  }
});

Deno.test("técnico e vendedor não leem", async () => {
  for (const role of ["technician", "seller"]) {
    const b = new BancoFalso();
    const r = await rodar("previsao_de_caixa", {}, ctx(b, role));
    assert(r.error, `${role} deveria ser recusado`);
    assertEquals(b.chamadas.length, 0);
  }
});

Deno.test("financeiro lê; cada ferramenta chama a função de mesmo nome, e a nota da sombra vai junto", async () => {
  for (const nome of ["previsao_de_caixa", "quem_cobrar", "contas_da_semana"]) {
    const b = new BancoFalso({ data: { alerta: "amarelo" } });
    const r = await rodar(nome, {}, ctx(b, "financial"));
    assertEquals(b.chamadas[0].funcao, nome);
    assertEquals(r.alerta, "amarelo");
    assert(String(r.nota).includes("sombra"));
  }
});

Deno.test("dias: padrão 30, corta entre 1 e 120, aceita texto", async () => {
  assertEquals(diasDaPrevisao(undefined), 30);
  assertEquals(diasDaPrevisao("abc"), 30);
  assertEquals(diasDaPrevisao(0), 1);
  assertEquals(diasDaPrevisao(500), 120);
  assertEquals(diasDaPrevisao(" 15 "), 15);
  assertEquals(diasDaPrevisao(7.4), 7);
  const b = new BancoFalso();
  await rodar("previsao_de_caixa", { dias: 15 }, ctx(b));
  assertEquals(b.chamadas[0].args, { p_dias: 15 });
});

Deno.test("erro do banco vira frase, sem número inventado", async () => {
  const b = new BancoFalso({ error: { message: "timeout" } });
  const r = await rodar("quem_cobrar", {}, ctx(b));
  assert(String(r.error).includes("Não consegui calcular quem cobrar (timeout)"));
});

Deno.test("pela ferramenta_extra do WhatsApp rodam direto (leitura), sem virar cartão de confirmação", async () => {
  const { rodaDiretoPelaRede, ehLeituraPeloNome } = await import("../perfil-operacao.ts");
  for (const t of previsaoDeCaixaTools) {
    assert(ehLeituraPeloNome(t.name), `${t.name} deveria ser leitura`);
    assert(rodaDiretoPelaRede(t), `${t.name} deveria rodar direto pela rede`);
  }
});

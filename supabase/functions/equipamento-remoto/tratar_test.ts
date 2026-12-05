// O fluxo da edge equipamento-remoto com o banco de mentira (em memória).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { hashDoToken } from "../pedido-de-ajuda/logica.ts";
import type { AcaoEntregue, Equipamento, Repositorio, ResultadoRecebido } from "./tratar.ts";
import { INTERVALO_ATIVO_S, INTERVALO_LOGO_S, INTERVALO_PARADO_S, LIMITE_DA_SAIDA, tratarChamada } from "./tratar.ts";

const TOKEN = "0123456789abcdef".repeat(4);
const T0 = new Date("2026-12-04T20:00:00Z");
const ID_ACAO = "11111111-2222-4333-8444-555555555555";

interface Linha extends AcaoEntregue {
  equipamento_id: string;
  status: string;
  criado_em: string;
  resultado?: ResultadoRecebido;
}

class RepoFalso implements Repositorio {
  equipamentos = new Map<string, Equipamento>();
  contatos: Array<{ id: string; agente: string | null; status: unknown }> = [];
  acoes: Linha[] = [];
  falhar = false;
  equipamentoPorHash(h: string) {
    if (this.falhar) return Promise.reject(new Error("fora"));
    return Promise.resolve(this.equipamentos.get(h) ?? null);
  }
  registrarContato(id: string, _a: Date, agente: string | null, status: unknown) {
    this.contatos.push({ id, agente, status });
    return Promise.resolve();
  }
  entregar(id: string) {
    const l = this.acoes.find((a) => a.equipamento_id === id && a.status === "pendente");
    if (!l) return Promise.resolve([]);
    l.status = "entregue";
    return Promise.resolve([l]);
  }
  movimentoRecente(id: string, desde: Date) {
    return Promise.resolve(this.acoes.some((a) => a.equipamento_id === id && new Date(a.criado_em) >= desde));
  }
  statusDaAcao(eq: string, acao: string) {
    const l = this.acoes.find((a) => a.id === acao && a.equipamento_id === eq);
    return Promise.resolve(l ? l.status : null);
  }
  gravarResultado(acao: string, r: ResultadoRecebido) {
    const l = this.acoes.find((a) => a.id === acao)!;
    l.status = r.status;
    l.resultado = r;
    return Promise.resolve();
  }
}

async function novoRepo() {
  const repo = new RepoFalso();
  repo.equipamentos.set(await hashDoToken(TOKEN), { id: "eq-1", nome: "Pi do Nelson" });
  return repo;
}

const chamar = (repo: Repositorio, corpo: unknown, token: string | null = TOKEN, metodo = "POST") =>
  tratarChamada(
    new Request("https://x/equipamento-remoto", {
      method: metodo,
      headers: token ? { authorization: `Bearer ${token}`, "content-type": "application/json" } : {},
      body: metodo === "POST" ? (typeof corpo === "string" ? corpo : JSON.stringify(corpo)) : undefined,
    }),
    { repo, agora: () => T0, log: () => {} },
  );

function acao(extra: Partial<Linha> = {}): Linha {
  return {
    id: ID_ACAO, equipamento_id: "eq-1", tipo: "status", parametros: {}, tempo_limite_s: 30,
    expira_em: "2026-12-05T20:00:00Z", conteudo_sha256: "c".repeat(64), assinatura: null,
    status: "pendente", criado_em: T0.toISOString(), ...extra,
  };
}

Deno.test("sem chave, chave desconhecida ou método errado", async () => {
  const repo = await novoRepo();
  assertEquals((await chamar(repo, { tipo: "contato" }, null)).status, 401);
  assertEquals((await chamar(repo, { tipo: "contato" }, "f".repeat(64))).status, 401);
  assertEquals((await chamar(repo, null, TOKEN, "GET")).status, 405);
  repo.falhar = true;
  assertEquals((await chamar(repo, { tipo: "contato" })).status, 503);
});

Deno.test("contato sem ações: grava o sinal e manda voltar em 60 s", async () => {
  const repo = await novoRepo();
  const r = await chamar(repo, { tipo: "contato", agente: "remoto-1", status: { disco: 40 } });
  assertEquals(r.status, 200);
  const j = await r.json();
  assertEquals(j.acoes, []);
  assertEquals(typeof j.equipamento_id, "string");
  assertEquals(j.proximo_em_s, INTERVALO_PARADO_S);
  assertEquals(repo.contatos[0], { id: "eq-1", agente: "remoto-1", status: { disco: 40 } });
});

Deno.test("estado grande demais vira aviso", async () => {
  const repo = await novoRepo();
  await chamar(repo, { tipo: "contato", status: { x: "y".repeat(70_000) } });
  assertEquals(repo.contatos[0].status, { aviso: "estado grande demais, descartado" });
});

Deno.test("contato com ação pendente: entrega uma e pede volta logo", async () => {
  const repo = await novoRepo();
  repo.acoes.push(acao({ tipo: "script", parametros: { script: "uptime", interprete: "bash", como: "root" } }));
  const j = await (await chamar(repo, { tipo: "contato" })).json();
  assertEquals(j.acoes.length, 1);
  assertEquals(j.acoes[0].id, ID_ACAO);
  assertEquals(j.acoes[0].expira_em_s, Math.floor(Date.parse("2026-12-05T20:00:00Z") / 1000));
  assertEquals(j.proximo_em_s, INTERVALO_LOGO_S);
  assertEquals(repo.acoes[0].status, "entregue");
  // na volta, sem pendente mas com movimento recente: 10 s
  const j2 = await (await chamar(repo, { tipo: "contato" })).json();
  assertEquals(j2.acoes, []);
  assertEquals(j2.proximo_em_s, INTERVALO_ATIVO_S);
});

Deno.test("resultado: grava uma vez, repetição é 200, ação de outro equipamento é 404", async () => {
  const repo = await novoRepo();
  repo.acoes.push(acao({ status: "entregue" }));
  const corpo = { tipo: "resultado", acao_id: ID_ACAO, status: "concluida", codigo_saida: 0, saida: "ok", duracao_ms: 120 };
  assertEquals((await chamar(repo, corpo)).status, 200);
  assertEquals(repo.acoes[0].status, "concluida");
  assertEquals(repo.acoes[0].resultado?.saida, "ok");
  const rep = await (await chamar(repo, { ...corpo, saida: "outra" })).json();
  assertEquals(rep.repetido, true);
  assertEquals(repo.acoes[0].resultado?.saida, "ok");
  assertEquals((await chamar(repo, { ...corpo, acao_id: "99999999-2222-4333-8444-555555555555" })).status, 404);
});

Deno.test("resultado inválido e ação ainda pendente", async () => {
  const repo = await novoRepo();
  repo.acoes.push(acao());
  assertEquals((await chamar(repo, { tipo: "resultado", acao_id: "x", status: "concluida" })).status, 400);
  assertEquals((await chamar(repo, { tipo: "resultado", acao_id: ID_ACAO, status: "talvez" })).status, 400);
  assertEquals((await chamar(repo, { tipo: "resultado", acao_id: ID_ACAO, status: "concluida" })).status, 409);
});

Deno.test("saída maior que o limite é cortada e marcada", async () => {
  const repo = await novoRepo();
  repo.acoes.push(acao({ status: "entregue" }));
  await chamar(repo, { tipo: "resultado", acao_id: ID_ACAO, status: "falhou", codigo_saida: 1, saida: "z".repeat(LIMITE_DA_SAIDA + 5) });
  const r = repo.acoes[0].resultado!;
  assertEquals(r.saida?.length, LIMITE_DA_SAIDA);
  assert(r.saida_cortada);
  assertEquals(r.codigo_saida, 1);
});

Deno.test("corpo que não é JSON e tipo desconhecido", async () => {
  const repo = await novoRepo();
  assertEquals((await chamar(repo, "{quebrado")).status, 400);
  assertEquals((await chamar(repo, { tipo: "outro" })).status, 400);
});

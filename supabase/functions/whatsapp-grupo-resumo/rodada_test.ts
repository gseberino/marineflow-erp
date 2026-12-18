import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { inicioDaJanela, inicioDoDia, modoDoResumo, rodada } from "./rodada.ts";

const GRUPO = "120363041234567890@g.us";
const ASSINANTE = "0f0e0d0c-0b0a-4908-8706-050403020100";
const DONO = "5544999990000";
const AGORA = new Date("2026-12-18T21:00:00Z"); // 18h00 em Brasília

type Op = { tabela: string; acao: string; valor?: unknown; filtros: Array<[string, string, unknown]> };

/** Um supabase-js de mentira: cada consulta vira um Op; `responder` decide o que volta. */
function bancoFalso(responder: (op: Op) => { data?: unknown; error?: unknown }) {
  const ops: Op[] = [];
  const construtor = (tabela: string, acaoInicial = "") => {
    const op: Op = { tabela, acao: acaoInicial, filtros: [] };
    // deno-lint-ignore no-explicit-any
    const b: any = {
      select() { if (!op.acao) op.acao = "select"; return b; },
      insert(v: unknown) { op.acao = "insert"; op.valor = v; return b; },
      update(v: unknown) { op.acao = "update"; op.valor = v; return b; },
      upsert(v: unknown) { op.acao = "upsert"; op.valor = v; return b; },
      eq(c: string, v: unknown) { op.filtros.push(["eq", c, v]); return b; },
      in(c: string, v: unknown) { op.filtros.push(["in", c, v]); return b; },
      gte(c: string, v: unknown) { op.filtros.push(["gte", c, v]); return b; },
      lt(c: string, v: unknown) { op.filtros.push(["lt", c, v]); return b; },
      not(c: string, _o: string, v: unknown) { op.filtros.push(["not", c, v]); return b; },
      order() { return b; },
      limit() { return b; },
      single() { return b; },
      maybeSingle() { return b; },
      then(ok: (v: unknown) => void, erro: (e: unknown) => void) {
        ops.push(op);
        try {
          const r = responder(op);
          ok({ data: r.data ?? null, error: r.error ?? null });
        } catch (e) {
          erro(e);
        }
      },
    };
    return b;
  };
  return {
    ops,
    admin: {
      from: (t: string) => construtor(t),
      rpc: (nome: string) => construtor(`rpc:${nome}`, "rpc"),
    },
  };
}

function chaves(modo: string | null, lista: string) {
  const s: Array<{ key: string; value: string }> = [{ key: "whatsapp_grupos_permitidos", value: lista }];
  if (modo) s.push({ key: "whatsapp_grupo_resumo", value: modo });
  return s;
}

const MENSAGENS = [
  { ocorreu_em: "2026-12-18T11:12:00Z", do_numero_da_hbr: false, autor_telefone: "5544999991111", autor_nome: "Zé", tipo: "texto", texto: "peguei a furadeira de impacto" },
  { ocorreu_em: "2026-12-18T13:05:00Z", do_numero_da_hbr: false, autor_telefone: "5544999992222", autor_nome: "Marcos", tipo: "foto", texto: "vazamento de óleo no compressor do box 2" },
  { ocorreu_em: "2026-12-18T14:00:00Z", do_numero_da_hbr: false, autor_telefone: "5544999992222", autor_nome: "Marcos", tipo: "texto", texto: "o Sérgio Lima pagou R$ 1.200 da OS 145" },
];

function cenario(o: {
  modo?: string | null; lista?: string; resumo?: Record<string, unknown> | null; mensagens?: unknown[]; job?: Record<string, unknown> | null;
}) {
  return bancoFalso((op) => {
    if (op.tabela === "app_settings") {
      const pedidas = (op.filtros.find((f) => f[1] === "key")?.[2] ?? []) as string[];
      const todas = [...chaves(o.modo === undefined ? "sombra" : o.modo, o.lista ?? `["${GRUPO}"]`), { key: "ai_max_assinantes", value: ASSINANTE }];
      const eq = op.filtros.find((f) => f[0] === "eq" && f[1] === "key");
      if (eq) return { data: todas.find((s) => s.key === eq[2]) ?? null };
      return { data: todas.filter((s) => pedidas.includes(s.key)) };
    }
    if (op.tabela === "whatsapp_grupo_resumos" && op.acao === "select") {
      const ultimo = op.filtros.some((f) => f[0] === "in" && f[1] === "status");
      return { data: ultimo ? null : (o.resumo ?? null) };
    }
    if (op.tabela === "whatsapp_grupo_mensagens") return { data: o.mensagens ?? [] };
    if (op.tabela === "rpc:ai_claude_max_disponivel") return { data: true };
    if (op.tabela === "ai_jobs" && op.acao === "insert") return { data: { id: "job-1" } };
    if (op.tabela === "ai_jobs" && op.acao === "select") return { data: o.job ?? null };
    if (op.tabela === "app_users" && op.filtros.some((f) => f[1] === "role")) return { data: [{ id: "u-dono", phone_normalized: DONO }] };
    if (op.tabela === "app_users") return { data: [{ phone_normalized: "5544999992222", full_name: "Marcos Pereira" }] };
    if (op.tabela === "clients") return { data: [{ name: "Sérgio Augusto Lima", display_name: null }] };
    if (op.tabela === "vessels") return { data: [{ name: "Carlson" }] };
    if (op.tabela === "whatsapp_grupos_vistos") return { data: { nome: "Pátio MP" } };
    return { data: null };
  });
}

const escritas = (ops: Op[]) => ops.filter((o) => ["insert", "update", "upsert"].includes(o.acao)).map((o) => `${o.acao}:${o.tabela}`);

Deno.test("modo: ausente ou estranho = desligado", () => {
  assertEquals(modoDoResumo(undefined), "desligado");
  assertEquals(modoDoResumo("on"), "desligado");
  assertEquals(modoDoResumo(" Sombra "), "sombra");
  assertEquals(modoDoResumo("ligado"), "ligado");
});

Deno.test("janela: desde o último resumo (até 36 h); senão meia-noite de Brasília", () => {
  assertEquals(inicioDoDia("2026-12-18"), "2026-12-18T03:00:00.000Z");
  assertEquals(inicioDaJanela(null, "2026-12-18", AGORA), "2026-12-18T03:00:00.000Z");
  assertEquals(inicioDaJanela("2026-12-17T21:00:00Z", "2026-12-18", AGORA), "2026-12-17T21:00:00.000Z");
  assertEquals(inicioDaJanela("2026-12-15T21:00:00Z", "2026-12-18", AGORA), "2026-12-18T03:00:00.000Z");
});

Deno.test("desligado ou lista vazia: só lê as chaves", async () => {
  for (const c of [{ modo: null }, { modo: "desligado" }, { modo: "ligado", lista: "[]" }]) {
    const b = cenario(c);
    const r = await rodada(b.admin, { agora: () => AGORA });
    assertEquals(r.grupos, []);
    assertEquals(b.ops.map((o) => o.tabela), ["app_settings"]);
  }
});

Deno.test("dia sem mensagem: nada (nem pedido à IA, nem linha, nem aviso)", async () => {
  const b = cenario({ modo: "ligado", mensagens: [] });
  const r = await rodada(b.admin, { agora: () => AGORA, disponivel: () => Promise.resolve(true) });
  assertEquals(r.grupos, [{ jid: GRUPO, acao: "sem_mensagens" }]);
  assertEquals(escritas(b.ops), []);
});

Deno.test("PC fora: não põe pedido na fila (tenta na próxima rodada)", async () => {
  const b = cenario({ mensagens: MENSAGENS });
  const r = await rodada(b.admin, { agora: () => AGORA, disponivel: () => Promise.resolve(false) });
  assertEquals(r.grupos, [{ jid: GRUPO, acao: "pc_fora" }]);
  assertEquals(escritas(b.ops), []);
});

Deno.test("com mensagem: pede ao Claude do PC (sem reserva), já sem cliente, valor e OS; nada sai", async () => {
  const b = cenario({ mensagens: MENSAGENS });
  const r = await rodada(b.admin, { agora: () => AGORA, disponivel: () => Promise.resolve(true) });
  assertEquals(r.grupos, [{ jid: GRUPO, acao: "pedido" }]);
  assertEquals(escritas(b.ops), ["insert:ai_jobs", "upsert:whatsapp_grupo_resumos"]);
  const job = b.ops.find((o) => o.tabela === "ai_jobs")!.valor as Record<string, unknown>;
  assertEquals(job.provider, "claude-local");
  assertEquals(job.allow_fallback, false);
  assertEquals(job.task_profile, "text");
  assertEquals((job.metadata as Record<string, unknown>).tipo, "resumo_grupo");
  const prompt = String(job.prompt);
  assert(prompt.includes("[08:12] Zé: peguei a furadeira de impacto"));
  assert(prompt.includes("[10:05] Marcos: [foto] vazamento de óleo no compressor do box 2"), "o nome da equipe vem do cadastro");
  assert(!/S[ée]rgio|1\.200|OS 145/.test(prompt), "cliente, valor ou OS chegou ao PC");
  const linha = b.ops.find((o) => o.acao === "upsert")!.valor as Record<string, unknown>;
  assertEquals(linha.status, "pedido");
  assertEquals(linha.mensagens, 3);
  assertEquals(linha.job_id, "job-1");
});

const RESPOSTA = {
  status: "completed",
  response: {
    data: {
      ferramentas: [{ hora: "08:12", quem: "Zé", acao: "pegou", ferramenta: "furadeira de impacto" }],
      problemas: [
        { hora: "10:05", quem: "Marcos", oque: "vazamento de óleo no compressor", onde: "box 2" },
        { hora: "11:00", quem: "Marcos", oque: "cliente reclamou do preço", onde: "" },
      ],
      perguntas_sem_resposta: [],
    },
  },
};
const PEDIDO = { dia: "2026-12-18", grupo_jid: GRUPO, status: "pedido", job_id: "job-1", tentativas: 1, mensagens: 3, atualizado_em: "2026-12-18T21:00:00Z" };

Deno.test("resposta em sombra: guarda o texto limpo, não manda nada", async () => {
  const b = cenario({ resumo: PEDIDO, job: RESPOSTA });
  const r = await rodada(b.admin, { agora: () => new Date("2026-12-18T21:10:00Z") });
  assertEquals(r.grupos, [{ jid: GRUPO, acao: "sombra" }]);
  assertEquals(escritas(b.ops), ["update:whatsapp_grupo_resumos"]);
  const v = b.ops.find((o) => o.acao === "update")!.valor as Record<string, unknown>;
  assertEquals(v.status, "sombra");
  assertEquals(v.itens_tirados, 1);
  assert(String(v.texto).startsWith("*Grupo Pátio MP — resumo de 18/12* (3 mensagens)"));
  assert(!String(v.texto).includes("preço"));
});

Deno.test("resposta ligado: vai ao PRIVADO do dono (nunca ao grupo), uma vez por dia", async () => {
  const b = cenario({ modo: "ligado", resumo: PEDIDO, job: RESPOSTA });
  const r = await rodada(b.admin, { agora: () => new Date("2026-12-18T21:10:00Z") });
  assertEquals(r.grupos, [{ jid: GRUPO, acao: "enviado" }]);
  assertEquals(escritas(b.ops), ["insert:whatsapp_send_queue", "update:whatsapp_grupo_resumos"]);
  const fila = b.ops.find((o) => o.tabela === "whatsapp_send_queue")!.valor as Record<string, unknown>;
  assertEquals(fila.phone_normalized, DONO);
  assertEquals(fila.dedupe_key, `grupo-resumo:${GRUPO}:2026-12-18`);
  assert(!String(fila.phone_normalized).includes("@"));
});

Deno.test("já feito hoje: nada", async () => {
  const b = cenario({ modo: "ligado", resumo: { ...PEDIDO, status: "enviado" }, mensagens: MENSAGENS });
  const r = await rodada(b.admin, { agora: () => AGORA, disponivel: () => Promise.resolve(true) });
  assertEquals(r.grupos, [{ jid: GRUPO, acao: "ja_feito" }]);
  assertEquals(escritas(b.ops), []);
});

Deno.test("PC falhou: marca e a rodada seguinte pede de novo (até 3 vezes)", async () => {
  const b = cenario({ resumo: PEDIDO, job: { status: "failed", error_code: "timeout" } });
  assertEquals((await rodada(b.admin, { agora: () => AGORA })).grupos, [{ jid: GRUPO, acao: "falhou" }]);
  const c = cenario({ resumo: { ...PEDIDO, status: "falhou" }, mensagens: MENSAGENS });
  assertEquals((await rodada(c.admin, { agora: () => AGORA, disponivel: () => Promise.resolve(true) })).grupos, [{ jid: GRUPO, acao: "pedido" }]);
  const d = cenario({ resumo: { ...PEDIDO, status: "falhou", tentativas: 3 }, mensagens: MENSAGENS });
  assertEquals((await rodada(d.admin, { agora: () => AGORA, disponivel: () => Promise.resolve(true) })).grupos, [{ jid: GRUPO, acao: "desistiu" }]);
});

Deno.test("pedido ainda na fila do PC: espera", async () => {
  const b = cenario({ resumo: PEDIDO, job: { status: "processing" } });
  assertEquals((await rodada(b.admin, { agora: () => new Date("2026-12-18T21:10:00Z") })).grupos, [{ jid: GRUPO, acao: "esperando" }]);
});

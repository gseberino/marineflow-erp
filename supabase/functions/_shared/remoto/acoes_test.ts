import { assert, assertEquals } from "jsr:@std/assert@1";
import { hashDaAcao, jsonCanonico, noAr, textoCanonico, validarAcao } from "./acoes.ts";

const COMMIT = "a".repeat(40);
const URL_OK = `https://raw.githubusercontent.com/gseberino/marineflow-erp/${COMMIT}/infra/raspberry-ajuda/hbr-ajuda.sh`;

Deno.test("tipos fora da lista fechada são recusados", () => {
  assertEquals(validarAcao("apagar_tudo", {}).ok, false);
  assertEquals(validarAcao(undefined, {}).ok, false);
});

Deno.test("leituras: padrões e limites", () => {
  const e = validarAcao("erros", {});
  assert(e.ok && e.parametros.horas === 24 && e.tempoLimiteS === 30);
  assertEquals(validarAcao("erros", { horas: 0 }).ok, false);
  const l = validarAcao("logs", { fonte: "painel", linhas: "50" });
  assert(l.ok && l.parametros.fonte === "painel" && l.parametros.linhas === 50);
  assertEquals(validarAcao("logs", { fonte: "/etc/shadow" }).ok, false);
  // chaves desconhecidas não passam adiante
  const s = validarAcao("status", { qualquer: "coisa" });
  assert(s.ok && Object.keys(s.parametros).length === 0);
});

Deno.test("atualizar: só o instalador do repositório num commit fixo, com sha256", () => {
  const ok = validarAcao("atualizar", { url: URL_OK, sha256: "B".repeat(64) });
  assert(ok.ok);
  assertEquals(ok.parametros, { url: URL_OK, sha256: "b".repeat(64), argumentos: [], reiniciar: true });
  assertEquals(validarAcao("atualizar", { url: URL_OK.replace(COMMIT, "main"), sha256: "b".repeat(64) }).ok, false);
  assertEquals(validarAcao("atualizar", { url: URL_OK.replace("gseberino", "outro"), sha256: "b".repeat(64) }).ok, false);
  assertEquals(validarAcao("atualizar", { url: URL_OK, sha256: "xyz" }).ok, false);
  assertEquals(validarAcao("atualizar", { url: URL_OK, sha256: "b".repeat(64), argumentos: ["$(rm -rf /)"] }).ok, false);
  assertEquals(validarAcao("atualizar", { url: URL_OK, sha256: "b".repeat(64), reiniciar: "sim" }).ok, false);
  const sem = validarAcao("atualizar", { url: URL_OK, sha256: "b".repeat(64), reiniciar: false });
  assert(sem.ok && sem.parametros.reiniciar === false);
});

Deno.test("script: texto, intérprete, usuário e prazo", () => {
  const s = validarAcao("script", { script: "uptime\r\ndf -h" }, 300);
  assert(s.ok);
  assertEquals(s.parametros, { script: "uptime\ndf -h", interprete: "bash", como: "root" });
  assertEquals(s.tempoLimiteS, 300);
  assertEquals(validarAcao("script", { script: "  " }).ok, false);
  assertEquals(validarAcao("script", { script: "x", interprete: "perl" }).ok, false);
  assertEquals(validarAcao("script", { script: "x", como: "nobody" }).ok, false);
  assertEquals(validarAcao("script", { script: "x" }, 4000).ok, false);
  assertEquals(validarAcao("script", { script: "x".repeat(64_001) }).ok, false);
});

Deno.test("json canônico: chaves em ordem, sem espaço, acentos como estão", () => {
  assertEquals(jsonCanonico({ b: 1, a: ["x", true], c: "ação\n\"q\"" }), '{"a":["x",true],"b":1,"c":"ação\\n\\"q\\""}');
});

Deno.test("texto canônico e hash travados (o Pi calcula igual: hbr-remoto.sh)", async () => {
  const a = {
    equipamentoId: "37da3ed0-8777-4779-8712-6215f88bc255",
    acaoId: "00000000-0000-4000-8000-000000000001",
    tipo: "script" as const,
    parametros: { script: "echo olá\nuptime", interprete: "bash", como: "root" },
    tempoLimiteS: 120,
    expiraEmS: 1796420528,
  };
  assertEquals(
    textoCanonico(a),
    'hbr-acao-v1\n37da3ed0-8777-4779-8712-6215f88bc255\n00000000-0000-4000-8000-000000000001\nscript\n' +
      '{"como":"root","interprete":"bash","script":"echo olá\\nuptime"}\n120\n1796420528',
  );
  assertEquals(await hashDaAcao(a), HASH_DE_REFERENCIA);
});

// Calculado pelo Python do agente (json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False) + sha256).
// Se mudar, as duas pontas deixam de concordar e o Pi recusa toda ação.
const HASH_DE_REFERENCIA = "7b836cb004ac4c2f348e7bf5204b60635f75b66e756ac6f2e8542296ddcb37e2";

Deno.test("no ar: contato nos últimos 3 minutos", () => {
  const agora = new Date("2026-12-04T20:00:00Z");
  assert(noAr("2026-12-04T19:58:00Z", agora));
  assert(!noAr("2026-12-04T19:56:00Z", agora));
  assert(!noAr(null, agora));
});

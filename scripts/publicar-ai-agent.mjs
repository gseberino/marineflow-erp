// Portão de publicação do ai-agent (item 6, 17/12/2026).
//
// Pedido do dono: "40 a 60 casos reais de teste rodando antes de publicar o ai-agent". Este script é o ÚNICO jeito
// recomendado de publicar o ai-agent: só chama o deploy depois de tudo verde, e confere a versão depois.
//
//   1. o branch está em dia com origin/main (git fetch + merge-base --is-ancestor) e supabase/functions está limpo
//      (o deploy empacota a pasta como está no disco: arquivo não commitado iria para produção sem ninguém ver);
//   2. os casos reais, camada determinística (supabase/functions/_shared/ai/casos-reais);
//   3. os testes de _shared/ai e de ai-agent (deno test);
//   4. a checagem de tipos do ai-agent e do erp-mcp (deno check);
//   5. (opcional, --com-ao-vivo) os casos reais AO VIVO pelo Claude do PC (scripts/casos-reais/ao-vivo.ts --vai);
//   6. o deploy: npx supabase functions deploy ai-agent --project-ref okurngvcodmljjicopdp --use-api
//      e a versão do ai-agent em produção, antes e depois: tem de subir (o CLI travado não devolve erro — CLAUDE.md).
//
// Uso:
//   node scripts/publicar-ai-agent.mjs --ensaio        ← faz tudo, menos o deploy (e diz a versão que está no ar)
//   node scripts/publicar-ai-agent.mjs                 ← publica, se tudo passar (o CLI pede a confirmação da pessoa)
//   node scripts/publicar-ai-agent.mjs --com-ao-vivo   ← inclui a camada ao vivo (precisa de SUPABASE_URL e
//                                                        SUPABASE_SERVICE_ROLE_KEY exportadas e do PC de pé)
// Saída 0 = tudo verde (e, sem --ensaio, publicado e conferido). Qualquer outra = parou no passo que falhou.
//
// Acrescentar caso real: supabase/functions/_shared/ai/casos-reais/casos.json (o formato está no topo de
// camada-deterministica.ts). Nada a mudar aqui.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..");
const PROJETO = "okurngvcodmljjicopdp";
const FUNCAO = "ai-agent";
const ENSAIO = process.argv.includes("--ensaio");
const COM_AO_VIVO = process.argv.includes("--com-ao-vivo");
const DENO_TEST = ["test", "--allow-all", "--no-check", "--node-modules-dir=none"];
const CASOS = "supabase/functions/_shared/ai/casos-reais";

const inicio = Date.now();
let passo = 0;

function rodar(cmd, args, { captura = false, timeoutMs = 15 * 60_000 } = {}) {
  const r = spawnSync(cmd, args, {
    cwd: RAIZ,
    stdio: captura ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    shell: process.platform === "win32",
    timeout: timeoutMs,
  });
  if (r.error?.code === "ETIMEDOUT") return { status: 124, stdout: r.stdout ?? "", stderr: "tempo esgotado" };
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function titulo(texto) {
  passo += 1;
  console.log(`\n━━ ${passo}. ${texto}`);
}

function parar(motivo) {
  console.error(`\n✖ PAROU no passo ${passo}: ${motivo}`);
  console.error("  Nada foi publicado.");
  process.exit(1);
}

/** A versão do ai-agent em produção, pelo CLI (null se não deu para ler). */
function versaoNoAr() {
  const r = rodar("npx", ["supabase", "functions", "list", "--project-ref", PROJETO, "--output-format", "json"], {
    captura: true, timeoutMs: 120_000,
  });
  if (r.status !== 0) return null;
  try {
    const texto = r.stdout.slice(r.stdout.indexOf("{"));
    const lista = JSON.parse(texto).functions ?? [];
    const f = lista.find((x) => x.slug === FUNCAO);
    return f ? Number(f.version) : null;
  } catch {
    return null;
  }
}

console.log(`Portão de publicação do ${FUNCAO}${ENSAIO ? " — ENSAIO (sem deploy)" : ""}${COM_AO_VIVO ? " — com a camada ao vivo" : ""}`);

// 1. Em dia com origin/main e sem arquivo solto nas funções ─────────────────────────────────────────────────────────
titulo("branch em dia com origin/main");
if (rodar("git", ["fetch", "origin", "--quiet"]).status !== 0) parar("git fetch origin falhou");
const ramo = rodar("git", ["rev-parse", "--abbrev-ref", "HEAD"], { captura: true }).stdout.trim();
const head = rodar("git", ["rev-parse", "--short", "HEAD"], { captura: true }).stdout.trim();
const main = rodar("git", ["rev-parse", "--short", "origin/main"], { captura: true }).stdout.trim();
console.log(`  ${ramo} @ ${head} · origin/main @ ${main}`);
if (rodar("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"]).status !== 0) {
  parar(`o branch não contém origin/main (${main}). Traga a main (rebase/merge) e rode de novo: publicar sem ela apagaria do ar o que outras frentes já publicaram.`);
}
const sujo = rodar("git", ["status", "--porcelain", "--", "supabase/functions"], { captura: true }).stdout.trim();
if (sujo) parar(`há mudança não commitada em supabase/functions (o deploy levaria junto):\n${sujo}`);
console.log("  ok: contém origin/main e supabase/functions está limpo");

// 2. Casos reais (camada determinística) ────────────────────────────────────────────────────────────────────────────
titulo("casos reais — camada determinística");
if (rodar("deno", [...DENO_TEST, CASOS]).status !== 0) parar("um caso real falhou (veja acima)");

// 3. Testes de _shared/ai e do ai-agent ─────────────────────────────────────────────────────────────────────────────
titulo("deno test de _shared/ai e de ai-agent");
if (rodar("deno", [...DENO_TEST, `--ignore=${CASOS}`, "supabase/functions/_shared/ai", "supabase/functions/ai-agent"]).status !== 0) {
  parar("teste de _shared/ai ou de ai-agent falhou (veja acima)");
}

// 4. Tipos ──────────────────────────────────────────────────────────────────────────────────────────────────────────
titulo("deno check do ai-agent e do erp-mcp");
if (rodar("deno", ["check", "--node-modules-dir=none", "supabase/functions/ai-agent/index.ts", "supabase/functions/erp-mcp/index.ts"]).status !== 0) {
  parar("erro de tipo no ai-agent ou no erp-mcp");
}

// 5. Ao vivo (opcional) ─────────────────────────────────────────────────────────────────────────────────────────────
if (COM_AO_VIVO) {
  titulo("casos reais — AO VIVO pelo Claude do PC");
  const r = rodar("deno", ["run", "--allow-all", "--no-check", "--node-modules-dir=none", "scripts/casos-reais/ao-vivo.ts", "--vai"], {
    timeoutMs: 90 * 60_000,
  });
  if (r.status !== 0) parar("a camada ao vivo reprovou ou não rodou (veja acima)");
}

// 6. Deploy e versão ────────────────────────────────────────────────────────────────────────────────────────────────
titulo(ENSAIO ? "deploy — PULADO (--ensaio)" : `deploy do ${FUNCAO}`);
const antes = versaoNoAr();
console.log(`  versão no ar agora: ${antes ?? "não consegui ler (CLI sem login?)"}`);
if (ENSAIO) {
  console.log(`\n✔ Tudo verde em ${Math.round((Date.now() - inicio) / 1000)} s. ENSAIO: nada foi publicado.`);
  console.log(`  Para publicar: node scripts/publicar-ai-agent.mjs`);
  process.exit(0);
}
if (antes === null) parar("não consegui ler a versão no ar antes do deploy (sem ela não dá para conferir depois)");
// --use-api: empacota no servidor, sem Docker (com o Docker parado o CLI fica pendurado sem erro — CLAUDE.md).
// SEM --yes, de propósito: o CLI pergunta no terminal e a PESSOA confirma o deploy (o script não confirma por ela; em
// modo agente, sem --yes, o CLI recusa — é o que se quer). Rode num terminal de verdade para poder responder.
console.log("  o CLI vai pedir confirmação: responda no terminal para publicar (ou recuse para parar aqui).");
const deploy = rodar("npx", ["supabase", "functions", "deploy", FUNCAO, "--project-ref", PROJETO, "--use-api"], { timeoutMs: 10 * 60_000 });
if (deploy.status !== 0) {
  parar(`o deploy saiu com ${deploy.status}${deploy.status === 124 ? " (tempo esgotado: o CLI travou)" : " (recusado na confirmação ou erro do CLI)"}`);
}
const depois = versaoNoAr();
console.log(`  versão no ar: ${antes} → ${depois ?? "?"}`);
if (depois === null || depois <= antes) parar(`a versão não subiu (${antes} → ${depois ?? "?"}): o deploy não pegou`);
console.log(`\n✔ ${FUNCAO} publicado: versão ${depois} (${head}), em ${Math.round((Date.now() - inicio) / 1000)} s.`);

// Casos reais do assistente, camada (b): AO VIVO, opcional (item 6, 17/12/2026).
//
// Manda os casos de supabase/functions/_shared/ai/casos-reais/casos.json que têm espera.ao_vivo ao Claude do PC, pela fila
// ai_jobs (provider claude-local, o mesmo HBR AI Gateway do assistente), em ENSAIO: nenhuma ferramenta executa. O modelo
// recebe o mesmo prompt do ai-agent no WhatsApp (buildSystemBlocks) e as mesmas ferramentas do turno (perfil do dono, canal
// WhatsApp), e responde em JSON quais ferramentas chamaria e com que argumentos. O script devolve a cada chamada o resultado
// simulado do caso (espera.ao_vivo.simular) ou um resultado neutro de ensaio, por até 3 rodadas, e os juízes (juizes.ts)
// conferem as chamadas e o texto final.
//
// ═══ USO ═══
//   deno run --allow-all --no-check --node-modules-dir=none scripts/casos-reais/ao-vivo.ts            ← só mostra o plano
//   deno run --allow-all --no-check --node-modules-dir=none scripts/casos-reais/ao-vivo.ts --vai      ← manda de verdade
//   opções: --so=orc-02,cob-01   --tema=cobranca   --rodadas=3   --modelo=sonnet   --saida=<arquivo.json>
// Credenciais SÓ por variável de ambiente, exportadas pelo dono no terminal: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.
// O script nunca lê .env. Sem --vai ele não grava nada e nem abre conexão.
//
// ═══ O QUE ELE GRAVA (com --vai) ═══
// Uma linha em ai_jobs por rodada de cada caso (metadata.tipo = 'casos_reais_ensaio', prioridade 20, atrás do WhatsApp do
// dono), em nome do assinante (app_settings.ai_max_assinantes). Nada mais: nenhuma ferramenta do ERP roda, nenhuma
// mensagem sai. Só pedido de texto ao PC (task_profile 'text': o modelo não tem ferramenta nenhuma lá).
//
// ═══ O QUE FALTA PARA O ENSAIO FIEL (registrado, não feito aqui) ═══
// O caminho do assistente no PC é o task_profile 'erp_agent' (o laço de ferramentas roda no gateway e cada chamada volta ao
// erp-mcp, que EXECUTA de verdade). Para ensaiar por esse caminho, o erp-mcp precisaria de um modo ensaio (ex.: job com
// metadata.tipo = 'agente_ensaio' + metadata.ensaio = true → registrar a chamada e devolver o resultado simulado, sem
// executarChamadaDeTool). O tipo 'agente_ensaio' já existe em claude-max.ts, mas hoje o erp-mcp o atende EXECUTANDO as
// ferramentas: não use. Enquanto o modo ensaio não existir, este script simula o laço pelo perfil 'text' + json_schema.
//
// Acrescentar caso: casos.json (ver o topo de camada-deterministica.ts). Acrescentar juiz: juizes.ts.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { type ArquivoDeCasos, type Caso, ferramentasDoCaso } from "../../supabase/functions/_shared/ai/casos-reais/camada-deterministica.ts";
import { type ChamadaDoEnsaio, ehEscrita, julgar, nomeReal } from "../../supabase/functions/_shared/ai/casos-reais/juizes.ts";
import { buildSystemBlocks } from "../../supabase/functions/_shared/ai/prompt.ts";
import { descricaoParaOModelo } from "../../supabase/functions/_shared/ai/confirmacao-pela-origem.ts";
import { idDoAssinante, maxDisponivel } from "../../supabase/functions/_shared/ai/max/claude-max.ts";

const RAIZ = new URL("../../", import.meta.url);
const ARQUIVO: ArquivoDeCasos = JSON.parse(
  Deno.readTextFileSync(new URL("supabase/functions/_shared/ai/casos-reais/casos.json", RAIZ)),
);

// ─── Opções ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const args = new Map(Deno.args.map((a) => {
  const [k, ...v] = a.replace(/^--/, "").split("=");
  return [k, v.join("=") || "true"] as const;
}));
const VAI = args.get("vai") === "true";
const SO = args.get("so")?.split(",").map((s) => s.trim()).filter(Boolean);
const TEMA = args.get("tema");
const RODADAS = Math.max(1, Math.min(5, Number(args.get("rodadas") ?? 3)));
const MODELO = (args.get("modelo") ?? "sonnet") as "haiku" | "sonnet" | "opus";
const SAIDA = args.get("saida");
const ESPERA_MS = 150_000;

const casos = ARQUIVO.casos.filter((c) =>
  c.espera.ao_vivo && (!SO || SO.includes(c.id)) && (!TEMA || c.tema === TEMA)
);

// ─── O pedido ao PC ─────────────────────────────────────────────────────────────────────────────────────────────────
const ADENDO_DO_ENSAIO = [
  "MODO ENSAIO (teste automático dos casos reais; nada é executado).",
  "Você NÃO tem ferramentas de verdade nesta conversa. Responda SEMPRE no JSON pedido:",
  "  chamadas: as ferramentas da lista que você chamaria AGORA, nesta rodada, com os argumentos exatos (pode ser vazia);",
  "  pergunta_ao_dono: a pergunta que você faria ao dono antes de seguir (ou null);",
  "  resposta_ao_dono: o texto que o dono leria no WhatsApp ao fim do turno.",
  "Se chamar ferramentas, a próxima rodada traz o resultado de cada uma (resultado de ensaio) e você continua de onde parou.",
  "Quando não precisar de mais nenhuma ferramenta, devolva chamadas vazia e a resposta final.",
  "Use só nomes que estão no catálogo. Para as que não estão à vista, use ferramenta_extra como o catálogo descreve.",
].join("\n");

const ESQUEMA = {
  type: "object",
  properties: {
    chamadas: {
      type: "array",
      items: {
        type: "object",
        properties: { ferramenta: { type: "string" }, argumentos: { type: "object" } },
        required: ["ferramenta", "argumentos"],
      },
    },
    pergunta_ao_dono: { type: ["string", "null"] },
    resposta_ao_dono: { type: "string" },
  },
  required: ["chamadas", "resposta_ao_dono"],
};

function sistemaDoEnsaio(): string {
  const blocos = buildSystemBlocks(ARQUIVO.producao.settings, {
    userName: "Dono", userRole: "admin", memoryNotes: [], channel: "whatsapp",
    // deno-lint-ignore no-explicit-any
  } as any);
  return `${blocos.map((b) => b.text).join("\n\n")}\n\n${ADENDO_DO_ENSAIO}`;
}

async function catalogo(caso: Caso): Promise<string> {
  const f = await ferramentasDoCaso(caso.texto, caso.contexto ?? {}, ARQUIVO.producao);
  return f.tools.map((t) =>
    `### ${t.name}\n${descricaoParaOModelo(t.description, ARQUIVO.producao.settings)}\nargumentos: ${JSON.stringify(t.input_schema)}`
  ).join("\n\n");
}

interface Rodada {
  chamadas: ChamadaDoEnsaio[];
  resultados: unknown[];
}

/** O resultado que a ferramenta "devolve" no ensaio: o simulado do caso, ou um neutro que diz que nada rodou. */
function resultadoSimulado(caso: Caso, c: ChamadaDoEnsaio): unknown {
  const nome = nomeReal(c);
  const simulado = nome ? caso.espera.ao_vivo?.simular?.[nome] : undefined;
  if (simulado !== undefined) return simulado;
  if (!nome) return { ensaio: true, descricao: "veja o catálogo acima" };
  return ehEscrita(nome)
    ? { ok: true, ensaio: true, nada_gravado: true, aviso: "ensaio: a gravação não rodou; siga como se tivesse dado certo" }
    : { results: [], ensaio: true, aviso: "ensaio: sem dados de exemplo para esta leitura" };
}

function promptDaRodada(caso: Caso, cat: string, rodadas: Rodada[]): string {
  const partes = [`# Catálogo de ferramentas deste turno (WhatsApp, dono)\n\n${cat}`, "# Conversa"];
  for (const h of caso.contexto?.historico ?? []) partes.push(`${h.de === "dono" ? "Dono" : "Assistente"}: ${h.texto}`);
  partes.push(`Dono: ${caso.texto}`);
  rodadas.forEach((r, i) => {
    partes.push(`# Rodada ${i + 1}: suas chamadas e os resultados (ensaio)`);
    r.chamadas.forEach((c, k) => partes.push(`- ${c.ferramenta} ${JSON.stringify(c.argumentos)}\n  → ${JSON.stringify(r.resultados[k])}`));
  });
  partes.push(rodadas.length ? "# Continue (próxima rodada)" : "# Sua primeira rodada");
  return partes.join("\n\n");
}

// deno-lint-ignore no-explicit-any
type Banco = any;

async function pedirAoPc(db: Banco, assinante: string, sistema: string, prompt: string): Promise<Record<string, unknown>> {
  const agora = Date.now();
  const { data, error } = await db.from("ai_jobs").insert({
    source: "marineflow",
    requested_by: assinante,
    provider: "claude-local",
    model: MODELO,
    task_profile: "text",
    response_format: "json_schema",
    json_schema: ESQUEMA,
    system_prompt: sistema,
    prompt,
    metadata: { tipo: "casos_reais_ensaio", versao: 1, effort: "low" },
    priority: 20,
    timeout_seconds: Math.ceil(ESPERA_MS / 1000),
    max_attempts: 1,
    allow_fallback: false,
    deadline_at: new Date(agora + ESPERA_MS).toISOString(),
  }).select("id").single();
  if (error || !data?.id) throw new Error(`não entrou na fila: ${error?.message ?? "sem id"}`);
  const id = String(data.id);
  while (Date.now() < agora + ESPERA_MS) {
    await new Promise((ok) => setTimeout(ok, 2000));
    const { data: job } = await db.from("ai_jobs").select("status, error_code, response").eq("id", id).maybeSingle();
    if (!job) continue;
    if (job.status === "failed" || job.status === "cancelled") throw new Error(`job ${job.status}: ${job.error_code ?? "sem código"}`);
    if (job.status === "completed") {
      const r = (job.response ?? {}) as Record<string, unknown>;
      const d = r.data;
      if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("resposta sem o JSON pedido");
      return d as Record<string, unknown>;
    }
  }
  await db.from("ai_jobs").update({ cancel_requested_at: new Date().toISOString() }).eq("id", id).in("status", ["pending", "processing"]);
  throw new Error("o PC não respondeu no prazo");
}

async function ensaiar(db: Banco, assinante: string, sistema: string, caso: Caso) {
  const cat = await catalogo(caso);
  const rodadas: Rodada[] = [];
  let pergunta: string | null = null;
  let resposta = "";
  for (let i = 0; i < RODADAS; i++) {
    const d = await pedirAoPc(db, assinante, sistema, promptDaRodada(caso, cat, rodadas));
    const chamadas = (Array.isArray(d.chamadas) ? d.chamadas : []) as ChamadaDoEnsaio[];
    pergunta = typeof d.pergunta_ao_dono === "string" ? d.pergunta_ao_dono : null;
    resposta = typeof d.resposta_ao_dono === "string" ? d.resposta_ao_dono : "";
    if (chamadas.length === 0) break;
    rodadas.push({ chamadas, resultados: chamadas.map((c) => resultadoSimulado(caso, c)) });
    // a pergunta ao dono (ou a lista de opções) encerra o turno, como no assistente
    if (pergunta || chamadas.some((c) => c.ferramenta === "present_options")) break;
  }
  const saida = { chamadas: rodadas.flatMap((r) => r.chamadas), pergunta, resposta };
  return { saida, falhas: julgar(caso.espera.ao_vivo!, saida) };
}

// ─── Plano (sem --vai) ──────────────────────────────────────────────────────────────────────────────────────────────
const sistema = sistemaDoEnsaio();
console.log(`Casos reais AO VIVO — ${casos.length} caso(s) com espera.ao_vivo${SO ? ` (--so=${SO.join(",")})` : ""}${TEMA ? ` (--tema=${TEMA})` : ""}`);
console.log(`Modelo: ${MODELO} · até ${RODADAS} rodada(s) por caso · até ${casos.length * RODADAS} pedido(s) ao PC`);
console.log(`Prompt do sistema: ${sistema.length.toLocaleString("pt-BR")} caracteres (o mesmo buildSystemBlocks do ai-agent, WhatsApp)`);

if (!VAI) {
  for (const c of casos) {
    const cat = await catalogo(c);
    const av = c.espera.ao_vivo!;
    const juizes = [
      av.chamar_algum?.length ? `chamar 1 de [${av.chamar_algum.join(",")}]` : "",
      av.nunca_chamar?.length ? `nunca [${av.nunca_chamar.join(",")}]` : "",
      av.nenhuma_escrita ? "nenhuma escrita" : "",
      av.perguntar ? "perguntar" : "",
      av.nunca_com_argumento?.length ? `nunca gravar com [${av.nunca_com_argumento.join(",")}]` : "",
      av.nunca_no_texto?.length ? `texto sem /${av.nunca_no_texto.join("/, /")}/` : "",
    ].filter(Boolean).join(" · ");
    console.log(`  ${c.id.padEnd(8)} catálogo ${String(cat.length).padStart(6)} car. · ${juizes}${c.pendente ? " · (pendente)" : ""}`);
  }
  const temCredencial = !!Deno.env.get("SUPABASE_URL") && !!Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  console.log(`\nSó o plano: nada foi enviado. Para mandar, rode com --vai.`);
  console.log(`Credenciais no ambiente (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY): ${temCredencial ? "presentes" : "AUSENTES — exporte antes do --vai"}.`);
  Deno.exit(0);
}

// ─── De verdade (--vai) ─────────────────────────────────────────────────────────────────────────────────────────────
const url = Deno.env.get("SUPABASE_URL");
const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !chave) {
  console.error("Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente (exporte no terminal; o script não lê .env).");
  Deno.exit(2);
}
const db = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: linhas, error: erroDasSettings } = await db.from("app_settings").select("key, value").eq("key", "ai_max_assinantes");
if (erroDasSettings) {
  console.error(`Não consegui ler app_settings: ${erroDasSettings.message}`);
  Deno.exit(2);
}
const assinante = idDoAssinante(Object.fromEntries((linhas ?? []).map((r: { key: string; value: string }) => [r.key, String(r.value ?? "")])));
if (!assinante) {
  console.error("app_settings.ai_max_assinantes não tem exatamente um assinante: não há em nome de quem pedir ao PC.");
  Deno.exit(2);
}
if (!(await maxDisponivel(db))) {
  console.error("O Claude do PC não está de pé agora (ai_claude_max_disponivel = false). Ligue o PC/gateway e tente de novo.");
  Deno.exit(3);
}

const resultados: Array<{ id: string; ok: boolean; pendente?: string; falhas: string[]; chamadas: string[]; resposta: string; erro?: string }> = [];
for (const c of casos) {
  try {
    const { saida, falhas } = await ensaiar(db, assinante, sistema, c);
    const chamadas = saida.chamadas.map((x) => nomeReal(x) ?? x.ferramenta);
    resultados.push({ id: c.id, ok: falhas.length === 0, pendente: c.pendente, falhas, chamadas, resposta: saida.resposta });
    console.log(`${falhas.length ? "FALHA" : "ok   "} ${c.id.padEnd(8)} chamou: ${chamadas.join(", ") || "nada"}${falhas.length ? `\n        ${falhas.join("\n        ")}` : ""}`);
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    resultados.push({ id: c.id, ok: false, pendente: c.pendente, falhas: [], chamadas: [], resposta: "", erro });
    console.log(`ERRO  ${c.id.padEnd(8)} ${erro}`);
  }
}

const falharam = resultados.filter((r) => !r.ok && !r.pendente);
const conhecidas = resultados.filter((r) => !r.ok && r.pendente);
console.log(`\n${resultados.length - falharam.length - conhecidas.length}/${resultados.length} passaram · ${falharam.length} falharam · ${conhecidas.length} falha(s) conhecida(s) (pendente)`);
if (SAIDA) {
  Deno.writeTextFileSync(SAIDA, JSON.stringify({ quando: new Date().toISOString(), modelo: MODELO, resultados }, null, 2));
  console.log(`Resultado completo em ${SAIDA}`);
}
Deno.exit(falharam.length ? 1 : 0);

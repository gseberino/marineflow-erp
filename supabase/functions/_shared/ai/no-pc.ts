// Pedir ao Claude do PC no lugar da OpenRouter (12/12/2026).
//
// Decisão do dono (11/12/2026): "tudo que for de inteligência artificial deve rodar pelo Claude no PC". As rotinas que
// chamavam callClaude (OpenRouter, sem crédito desde 25/11) com UMA ferramenta de saída, ou sem ferramenta nenhuma,
// passam a pedir pela fila do HBR AI Gateway (ai_jobs, provider claude-local) e ESPERAM a resposta, com a mesma forma
// de CallClaudeResult. Assim quem chama troca só o `chamar`:
//
//   · a ferramenta de saída vira response_format json_schema (o esquema dela); a resposta volta como o tool_use que a
//     rotina já sabia ler. Sem ferramenta, a resposta é texto;
//   · perfil 'text' do gateway: o modelo não recebe ferramenta nenhuma (nem shell, nem arquivo, nem MCP);
//   · allow_fallback false e nenhuma reserva: PC fora do ar ou lento = ErroDoPc com uma frase fixa (classe-do-erro.ts),
//     que a rotina trata como já tratava a falha do modelo;
//   · em nome do assinante (app_settings.ai_max_assinantes com um id só). A assinatura é de uso individual: pedido de uma
//     pessoa só sai se a pessoa for o assinante (assinanteParaPedir); rotina sem pessoa sai em nome dele.
//
// O que NÃO passa por aqui: conversa com várias voltas de ferramenta (o assistente tem o caminho próprio, erp_agent) e
// imagem (o perfil 'text' não lê imagem).

import type { CallClaudeParams, CallClaudeResult, ClaudeToolSchema } from "./anthropic.ts";
import { idDoAssinante, maxDisponivel, type NivelDoModelo } from "./max/claude-max.ts";
import {
  classeDoJobDoPc, FALHA_NO_PC, PC_NAO_PEGOU, PC_RECUSOU, PC_SO_DO_ASSINANTE, RESPOSTA_INVALIDA, SEM_ASSINANTE_PARA_O_PC, TEMPO_ESGOTADO,
} from "./classe-do-erro.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** A falha do pedido ao PC. `classe` é sempre uma frase de classe-do-erro.ts (classeDoErro a devolve como está). */
export class ErroDoPc extends Error {
  classe: string;
  constructor(classe: string) {
    super(classe);
    this.name = "ErroDoPc";
    this.classe = classe;
  }
}

/** O nível do modelo pelo nome que a rotina usava ("anthropic/claude-haiku-4.5" → haiku). */
export function nivelDoModelo(model: string): NivelDoModelo {
  const m = String(model ?? "").toLowerCase();
  if (m.includes("haiku")) return "haiku";
  if (m.includes("opus")) return "opus";
  return "sonnet";
}

export interface OpcoesDoPedido {
  /** metadata.tipo do job (para contar e achar depois). */
  tipo: string;
  /** Quanto a rotina espera (padrão 60 s). É também o prazo para o PC pegar o pedido. */
  esperaMs?: number;
  /** Prioridade na fila do PC (o WhatsApp do assistente é 50). */
  prioridade?: number;
}

const ESPERA_PADRAO_MS = 60_000;
const LIMITE_DO_SISTEMA = 50_000;
const LIMITE_DO_PROMPT = 200_000;

/** O texto dos blocos de uma mensagem (só texto: tool_use e tool_result não cabem num pedido de uma volta). */
function textoDe(p: CallClaudeParams): string {
  const partes: string[] = [];
  for (const m of p.messages ?? []) {
    if (m.role !== "user") throw new ErroDoPc(PC_RECUSOU);
    for (const b of m.content ?? []) {
      if (b.type !== "text") throw new ErroDoPc(PC_RECUSOU);
      partes.push(b.text);
    }
  }
  return partes.join("\n\n").trim();
}

/** A linha de ai_jobs do pedido (pura, para testar). Lança ErroDoPc(PC_RECUSOU) no que não cabe numa volta só. */
export function linhaDoPedidoAoPc(p: CallClaudeParams, o: OpcoesDoPedido & { assinante: string; agora?: number }): Record<string, unknown> {
  const ferramentas = p.tools ?? [];
  if (ferramentas.length > 1) throw new ErroDoPc(PC_RECUSOU);
  const ferramenta: ClaudeToolSchema | undefined = ferramentas[0];
  const prompt = textoDe(p);
  let sistema = (p.system ?? []).map((b) => b.text).join("\n\n").trim();
  if (ferramenta) {
    sistema += `${sistema ? "\n\n" : ""}Responda preenchendo o objeto "${ferramenta.name}": ${ferramenta.description}`;
  }
  if (!prompt || prompt.length > LIMITE_DO_PROMPT || sistema.length > LIMITE_DO_SISTEMA) throw new ErroDoPc(PC_RECUSOU);
  const espera = Math.max(10_000, o.esperaMs ?? ESPERA_PADRAO_MS);
  const agora = o.agora ?? Date.now();
  return {
    source: "marineflow",
    requested_by: o.assinante,
    provider: "claude-local",
    model: nivelDoModelo(p.model),
    task_profile: "text",
    response_format: ferramenta ? "json_schema" : "text",
    json_schema: ferramenta ? ferramenta.input_schema : null,
    system_prompt: sistema || null,
    prompt,
    metadata: { tipo: o.tipo, versao: 1, effort: p.effort ?? "low" },
    priority: o.prioridade ?? 40,
    timeout_seconds: Math.ceil(espera / 1000),
    max_attempts: 1,
    allow_fallback: false,
    deadline_at: new Date(agora + espera).toISOString(),
  };
}

const USO_ZERO = { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };

/**
 * O job terminado virando CallClaudeResult (pura). Concluído com ferramenta: o tool_use com response.data (que tem de ser
 * objeto); sem ferramenta: o texto. Falhou ou cancelado: ErroDoPc com a classe do error_code. null = ainda não acabou.
 */
export function resultadoDoJob(
  job: { status: string; error_code?: string | null; response?: unknown },
  ferramenta?: ClaudeToolSchema,
): CallClaudeResult | null {
  if (job.status === "failed" || job.status === "cancelled") throw new ErroDoPc(classeDoJobDoPc(job.status, job.error_code));
  if (job.status !== "completed") return null;
  const r = job.response && typeof job.response === "object" ? (job.response as Record<string, unknown>) : {};
  if (ferramenta) {
    const data = r.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new ErroDoPc(RESPOSTA_INVALIDA);
    return {
      content: [{ type: "tool_use", id: "pc", name: ferramenta.name, input: data as Record<string, unknown> }],
      stopReason: "tool_use",
      usage: USO_ZERO,
    };
  }
  if (typeof r.text !== "string") throw new ErroDoPc(RESPOSTA_INVALIDA);
  return { content: [{ type: "text", text: r.text }], stopReason: "end_turn", usage: USO_ZERO };
}

export interface DepsDoPedido {
  dormir?: (ms: number) => Promise<void>;
  agora?: () => number;
  /** O PC está de pé? (padrão: maxDisponivel, o aviso do gateway nos últimos 45 s e sem pausa por limite ou login) */
  disponivel?: () => Promise<boolean>;
}

/**
 * Pede ao PC e espera. Lança ErroDoPc (nunca a mensagem de erro do banco ou do job). PC sem sinal: falha na hora
 * (PC_NAO_PEGOU), sem pôr pedido na fila; quem espera não fica parado à toa. Na espera vencida, pede o cancelamento do
 * job (ninguém mais vai ler a resposta) e lança TEMPO_ESGOTADO.
 */
export async function chamarPeloPc(
  admin: Db, p: CallClaudeParams, o: OpcoesDoPedido & { assinante: string | null }, deps: DepsDoPedido = {},
): Promise<CallClaudeResult> {
  if (!o.assinante) throw new ErroDoPc(SEM_ASSINANTE_PARA_O_PC);
  const disponivel = deps.disponivel ?? (() => maxDisponivel(admin));
  if (!(await disponivel())) throw new ErroDoPc(PC_NAO_PEGOU);
  const agora = deps.agora ?? Date.now;
  const dormir = deps.dormir ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const espera = Math.max(10_000, o.esperaMs ?? ESPERA_PADRAO_MS);
  const linha = linhaDoPedidoAoPc(p, { ...o, assinante: o.assinante, agora: agora() });
  const ferramenta = p.tools?.[0];
  let id: string;
  try {
    const { data, error } = await admin.from("ai_jobs").insert(linha).select("id").single();
    if (error || !data?.id) throw new ErroDoPc(FALHA_NO_PC);
    id = String(data.id);
  } catch (e) {
    throw e instanceof ErroDoPc ? e : new ErroDoPc(FALHA_NO_PC);
  }
  const fim = agora() + espera;
  while (agora() < fim) {
    await dormir(1500);
    let job: { status: string; error_code?: string | null; response?: unknown } | null = null;
    try {
      const { data } = await admin.from("ai_jobs").select("status, error_code, response").eq("id", id).maybeSingle();
      job = data ?? null;
    } catch {
      job = null;
    }
    if (!job) continue;
    const r = resultadoDoJob(job, ferramenta);
    if (r) return r;
  }
  try {
    await admin.from("ai_jobs").update({ cancel_requested_at: new Date(agora()).toISOString() }).eq("id", id).in("status", ["pending", "processing"]);
  } catch { /* o prazo do job vence sozinho */ }
  throw new ErroDoPc(TEMPO_ESGOTADO);
}

/** O `chamar` que as rotinas recebem por injeção (mesma forma de callClaude). */
export function chamadorPeloPc(
  admin: Db, o: OpcoesDoPedido & { assinante: string | null }, deps: DepsDoPedido = {},
): (p: CallClaudeParams) => Promise<CallClaudeResult> {
  return (p) => chamarPeloPc(admin, p, o, deps);
}

/**
 * Em nome de quem pedir. Sem `pessoa` (rotina automática): o assinante. Com `pessoa`: só se ela for o assinante; senão
 * ErroDoPc(PC_SO_DO_ASSINANTE). Sem assinante na chave (ausente, vazia ou com dois): ErroDoPc(SEM_ASSINANTE_PARA_O_PC).
 */
export async function assinanteParaPedir(admin: Db, pessoa?: string | null): Promise<string> {
  let id: string | null = null;
  try {
    const { data, error } = await admin.from("app_settings").select("value").eq("key", "ai_max_assinantes").maybeSingle();
    if (!error && data) id = idDoAssinante({ ai_max_assinantes: String(data.value ?? "") });
  } catch {
    id = null;
  }
  if (!id) throw new ErroDoPc(SEM_ASSINANTE_PARA_O_PC);
  if (pessoa !== undefined && String(pessoa ?? "").trim().toLowerCase() !== id) throw new ErroDoPc(PC_SO_DO_ASSINANTE);
  return id;
}

/** A frase para a tela quando o PC não atendeu (a classe já é texto fixo, em português). */
export function frasePraTela(e: unknown): string {
  const classe = e instanceof ErroDoPc ? e.classe : FALHA_NO_PC;
  if (classe === PC_SO_DO_ASSINANTE) return "A IA roda no Claude do PC do dono e atende só o dono. Peça a ele, ou faça sem a IA.";
  return `A IA do PC não respondeu (${classe}). Tente de novo em instantes.`;
}

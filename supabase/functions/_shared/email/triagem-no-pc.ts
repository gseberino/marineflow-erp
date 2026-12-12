// Triagem de e-mail pelo Claude do PC (12/12/2026).
//
// Decisão do dono (11/12/2026): "tudo que for de inteligência artificial deve rodar pelo Claude no PC". A triagem chamava
// a OpenRouter e falhava todo dia desde 25/11 (HTTP 402, sem crédito). Agora o e-mail que o cabeçalho não resolve vira um
// pedido na fila do HBR AI Gateway (ai_jobs), que o Claude Code do PC atende:
//
//   · provider claude-local, perfil 'text' (o modelo não recebe ferramenta nenhuma: só lê e responde), resposta presa ao
//     esquema da triagem (json_schema), modelo haiku. O e-mail vai em `input` (o gateway o marca como dado), com as mesmas
//     marcas «INÍCIO/FIM DO E-MAIL» de antes. A quarentena do triage.ts não muda;
//   · em nome do assinante (app_settings.ai_max_assinantes, com um id só), que é quem o gateway aceita no claude-local:
//     a caixa é do dono e o aviso é para ele;
//   · allow_fallback false e nenhuma reserva da OpenRouter: com o PC fora do ar o pedido vence o prazo
//     (_ai_gateway_reap, a cada minuto) e o e-mail fica como na falha de antes (notify, ou a regra fixa do golpe);
//   · prazo de 6 h (o PC desligado à noite responde de manhã); 30 min quando a regra fixa do golpe forte casou, para o
//     alerta não esperar a noite toda.
//
// Enquanto espera, o e-mail fica `notify` com o motivo MOTIVO_AGUARDANDO_O_PC e sem triaged_at. O email-imap aplica a
// resposta na mesma rodada (espera alguns segundos no fim) ou na seguinte, e só grava se o e-mail ainda estiver sem
// triaged_at (duas rodadas juntas não avisam duas vezes).

import { idDoAssinante } from "../ai/max/claude-max.ts";
import { classeDoJobDoPc, FALHA_NO_PC, RESPOSTA_INVALIDA, SEM_ASSINANTE_PARA_O_PC } from "../ai/classe-do-erro.ts";
import {
  type AchadoDoGolpe, ESQUEMA_DA_TRIAGEM, INSTRUCAO_DA_TRIAGEM, type PedidoDeTriagem, type Triage, triagemDaResposta,
  triagemQueFalhou,
} from "./triage.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** metadata.tipo do pedido (o gatilho de entrega do assistente e o dos comprovantes não olham este tipo). */
export const TIPO_DA_TRIAGEM = "triagem_email";
export const MODELO_DA_TRIAGEM = "haiku";
export const PRAZO_COMUM_MS = 6 * 3600_000;
export const PRAZO_DO_GOLPE_MS = 30 * 60_000;
/** Até onde a rodada procura resposta pronta (os prazos são de horas; 3 dias cobre um fim de semana com o PC fora). */
export const JANELA_DAS_RESPOSTAS_MS = 3 * 24 * 3600_000;

/** O que o aviso de urgente precisa saber do e-mail quando a resposta chega (a rodada que pediu já acabou). */
export interface AvisoDoEmail {
  conta: string;
  remetente: string;
  assunto: string | null;
  endereco: string | null;
  /** Chegou nas últimas 48 h: só o recente vira aviso. */
  recente: boolean;
  /** Regra do remetente "sempre avisar": ignore vira notify. */
  sempreAvisar: boolean;
}

/** A linha de ai_jobs do pedido (pura, para testar). */
export function linhaDoPedido(p: {
  emailId: string;
  pedido: PedidoDeTriagem;
  assinante: string;
  aviso: AvisoDoEmail;
  agora?: number;
}): Record<string, unknown> {
  const agora = p.agora ?? Date.now();
  const prazo = p.pedido.golpe?.forte ? PRAZO_DO_GOLPE_MS : PRAZO_COMUM_MS;
  return {
    source: "marineflow",
    requested_by: p.assinante,
    provider: "claude-local",
    model: MODELO_DA_TRIAGEM,
    task_profile: "text",
    response_format: "json_schema",
    json_schema: ESQUEMA_DA_TRIAGEM,
    system_prompt: p.pedido.system,
    prompt: INSTRUCAO_DA_TRIAGEM,
    input: { email: p.pedido.textoReal },
    metadata: {
      tipo: TIPO_DA_TRIAGEM,
      versao: 1,
      effort: "low",
      email_id: p.emailId,
      golpe: p.pedido.golpe,
      aviso: {
        ...p.aviso,
        remetente: p.aviso.remetente.slice(0, 200),
        assunto: p.aviso.assunto?.slice(0, 500) ?? null,
      },
    },
    priority: 20,
    timeout_seconds: 120,
    max_attempts: 2,
    allow_fallback: false,
    deadline_at: new Date(agora + prazo).toISOString(),
  };
}

/** O id do assinante, lido uma vez por rodada. null = não há em nome de quem pedir (a triagem sai como falha). */
export async function lerAssinanteDoPc(admin: Db): Promise<string | null> {
  try {
    const { data, error } = await admin.from("app_settings").select("key, value").eq("key", "ai_max_assinantes").maybeSingle();
    if (error || !data) return null;
    return idDoAssinante({ ai_max_assinantes: String(data.value ?? "") });
  } catch {
    return null;
  }
}

/** Põe o pedido na fila. Nunca lança: o que não entra volta como a classe da falha. */
export async function pedirTriagemAoPc(
  admin: Db,
  p: { emailId: string; pedido: PedidoDeTriagem; assinante: string | null; aviso: AvisoDoEmail },
): Promise<{ jobId: string } | { falha: string }> {
  if (!p.assinante) return { falha: SEM_ASSINANTE_PARA_O_PC };
  try {
    const linha = linhaDoPedido({ emailId: p.emailId, pedido: p.pedido, assinante: p.assinante, aviso: p.aviso });
    const { data, error } = await admin.from("ai_jobs").insert(linha).select("id").single();
    if (error || !data?.id) return { falha: FALHA_NO_PC };
    return { jobId: String(data.id) };
  } catch {
    return { falha: FALHA_NO_PC };
  }
}

export interface JobDaTriagem {
  id: string;
  status: string;
  error_code?: string | null;
  response?: unknown;
  input?: unknown;
  metadata?: unknown;
}

function objeto(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** A regra fixa gravada no pedido, conferida campo a campo (null se não casou ou se a forma não bate). */
export function golpeDoJob(job: Pick<JobDaTriagem, "metadata">): AchadoDoGolpe | null {
  const g = objeto(objeto(job.metadata)?.golpe);
  if (!g) return null;
  if (typeof g.regra !== "string" || typeof g.rotulo !== "string" || typeof g.trecho !== "string" || typeof g.forte !== "boolean") return null;
  return { regra: g.regra, rotulo: g.rotulo, trecho: g.trecho, forte: g.forte };
}

/** O contexto do aviso gravado no pedido (null se faltar o essencial). */
export function avisoDoJob(job: Pick<JobDaTriagem, "metadata">): AvisoDoEmail | null {
  const a = objeto(objeto(job.metadata)?.aviso);
  if (!a || typeof a.conta !== "string" || typeof a.remetente !== "string") return null;
  return {
    conta: a.conta,
    remetente: a.remetente,
    assunto: typeof a.assunto === "string" ? a.assunto : null,
    endereco: typeof a.endereco === "string" ? a.endereco : null,
    recente: a.recente === true,
    sempreAvisar: a.sempreAvisar === true,
  };
}

export function emailDoJob(job: Pick<JobDaTriagem, "metadata">): string | null {
  const id = objeto(job.metadata)?.email_id;
  return typeof id === "string" && id ? id : null;
}

/**
 * O desfecho do pedido virando triagem (pura). null = ainda na fila ou rodando.
 *   · completed: a resposta passa pela trava de sempre (triagemDaResposta → normalizeTriage), contra o e-mail que foi
 *     ao PC (input.email). Quem decide é o modelo: a regra fixa do golpe não roda, como antes com o modelo de pé;
 *   · failed / cancelled: a falha (classe fixa pelo error_code) com a regra fixa do golpe, como antes na falha do modelo.
 */
export function triagemDoJob(job: JobDaTriagem): Triage | null {
  if (job.status === "completed") {
    const texto = objeto(job.input)?.email;
    if (typeof texto !== "string" || !texto) return triagemQueFalhou(RESPOSTA_INVALIDA, golpeDoJob(job));
    return triagemDaResposta(objeto(job.response)?.data, texto);
  }
  if (job.status === "failed" || job.status === "cancelled") {
    return triagemQueFalhou(classeDoJobDoPc(job.status, job.error_code), golpeDoJob(job));
  }
  return null;
}

const CAMPOS_DO_JOB = "id, status, error_code, response, input, metadata";

/**
 * Os pedidos já respondidos (ou vencidos) cujo e-mail ainda espera, mais antigos primeiro. Leve: primeiro só os ids,
 * depois só os e-mails sem triaged_at, e só então o job inteiro. Erro de leitura = nada (a próxima rodada tenta de novo).
 */
export async function respostasParaAplicar(admin: Db, agora = Date.now(), limite = 40): Promise<JobDaTriagem[]> {
  try {
    const { data: prontos, error } = await admin.from("ai_jobs")
      .select("id, email_id:metadata->>email_id")
      .eq("source", "marineflow").eq("metadata->>tipo", TIPO_DA_TRIAGEM)
      .in("status", ["completed", "failed", "cancelled"])
      .gte("created_at", new Date(agora - JANELA_DAS_RESPOSTAS_MS).toISOString())
      .order("created_at", { ascending: true }).limit(500);
    if (error || !prontos?.length) return [];
    const porEmail = new Map<string, string>();
    for (const j of prontos as { id: string; email_id: string | null }[]) if (j.email_id) porEmail.set(j.email_id, j.id);
    if (!porEmail.size) return [];
    const { data: esperando, error: eErr } = await admin.from("email_messages").select("id")
      .in("id", [...porEmail.keys()]).is("triaged_at", null);
    if (eErr || !esperando?.length) return [];
    const ids = (esperando as { id: string }[]).map((e) => porEmail.get(e.id)!).filter(Boolean).slice(0, limite);
    return await jobsPorId(admin, ids);
  } catch {
    return [];
  }
}

/** Os jobs pedidos, inteiros (para a espera do fim da rodada). */
export async function jobsPorId(admin: Db, ids: string[]): Promise<JobDaTriagem[]> {
  if (!ids.length) return [];
  try {
    const { data, error } = await admin.from("ai_jobs").select(CAMPOS_DO_JOB).in("id", ids);
    if (error) return [];
    return (data ?? []) as JobDaTriagem[];
  } catch {
    return [];
  }
}

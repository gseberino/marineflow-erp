// Tique azul + "digitando…" enquanto o Claude da assinatura trabalha no pedido do dono (01/12/2026).
//
// ═══ POR QUE EXISTE ═══
//
// Medido em 01/12/2026: desde 26/11 nenhuma mensagem do dono se perdeu (24 de 24 com rota, 21 de 21 pedidos ao Claude
// entregues), mas a resposta leva de 15 a 50 s e às vezes passa de 1 min (até ~4 min com o banco lento). Nesse tempo a
// mensagem dele ficava com os dois tiques cinza e o "digitando…" só aparecia nos ≤3 s antes do envio (typingDelayMs do
// provedor). Parecia que não tinha chegado: ele repetia ou perguntava "recebeu?".
//
// ═══ A REGRA DO DONO ═══
//
// "O digitando só pode aparecer quando o assistente for realmente responder aquela mensagem. Se ele não for responder,
// não mostra nada." Por isso o sinal só começa depois que o pedido ENTROU na fila do Claude (todo pedido na fila termina
// numa mensagem ao dono: a resposta, o cartão, a lista ou o aviso da causa — handleEntregaDoMax), só para uma mensagem
// que o dono escreveu (há mensagemId; o turno aberto pelo vigia não tem e pode terminar calado) e, antes de cada bloco de
// "digitando…", o job é relido: terminou, o sinal para.
//
// ═══ COMO ═══
//
// 1) markRead da mensagem dele (tique azul).
// 2) Blocos de 20 s de "composing": a Evolution 2.3.7 manda "composing", espera o `delay` e manda "paused" (conferido no
//    dist do container em 01/12/2026). O WhatsApp apaga o "digitando…" sozinho em ~25 s sem renovação, por isso 20 s.
//    Antes de cada bloco o status do job é lido; fora de pending/processing, para.
// 3) Teto de 135 s: o plano Free do Supabase corta a função em 150 s de relógio (o fundo do waitUntil incluído). Um
//    turno mais longo que isso (7 de 156 em 30 dias) perde o "digitando…" no fim, nunca ganha um falso. Se a função for
//    cortada no meio de um bloco, a Evolution termina o bloco sozinha e manda o "paused".
//
// ═══ NUNCA ═══
//
// Lança, atrasa a resposta do turno (roda no fundo) ou escreve o telefone, o texto ou o id da mensagem no console: só o
// rótulo do que falhou.

import type { WhatsAppProvider } from "../whatsapp/types.ts";

/** Um bloco de "digitando…". O WhatsApp apaga o sinal em ~25 s sem renovação. */
export const BLOCO_DIGITANDO_MS = 20_000;
/** Depois disto não começa bloco novo (a função morre em 150 s no plano Free). */
export const TETO_DIGITANDO_MS = 135_000;
/** Bloco mais curto que isto não vale a chamada. */
const BLOCO_MINIMO_MS = 3_000;
/** O pedido ainda vai virar mensagem: está na fila ou o PC está trabalhando nele (CHECK ai_jobs_status_chk). */
const EM_ANDAMENTO = new Set(["pending", "processing"]);

export type FimDoSinal = "terminou" | "teto" | "sem_job" | "falha_presenca" | "erro";

export interface ResultadoDoSinal {
  lida: boolean;
  blocos: number;
  fim: FimDoSinal;
}

export interface DepsDoSinal {
  /** whatsapp_messages.wa_message_id da mensagem do dono (null se não achou). */
  lerIdNoWhatsApp(mensagemId: string): Promise<string | null>;
  /** ai_jobs.status do pedido (null se não achou). */
  lerStatusDoJob(jobId: string): Promise<string | null>;
  provedor: Pick<WhatsAppProvider, "markRead" | "sendPresence">;
  agora(): number;
}

/** Pura: o tamanho do próximo bloco, ou null se não cabe mais nenhum antes do teto. */
export function proximoBloco(decorridoMs: number): number | null {
  const resta = TETO_DIGITANDO_MS - decorridoMs;
  if (resta < BLOCO_MINIMO_MS) return null;
  return Math.min(BLOCO_DIGITANDO_MS, resta);
}

/** Pura: o pedido ainda vai virar mensagem ao dono? */
export function jobEmAndamento(status: string | null): boolean {
  return status !== null && EM_ANDAMENTO.has(status);
}

/**
 * Tique azul na mensagem do dono e "digitando…" em blocos de 20 s enquanto o pedido dele estiver na fila do Claude ou
 * em andamento. Nunca lança.
 */
export async function sinalizarTrabalho(
  deps: DepsDoSinal,
  p: { telefone: string; mensagemId: string; jobId: string },
): Promise<ResultadoDoSinal> {
  const inicio = deps.agora();
  let lida = false;
  let blocos = 0;
  try {
    const waId = await deps.lerIdNoWhatsApp(p.mensagemId);
    if (waId && deps.provedor.markRead) {
      const r = await deps.provedor.markRead(p.telefone, waId, false);
      lida = r.ok;
      if (!r.ok) console.warn("[sinal] tique azul não foi marcado");
    }
    if (!deps.provedor.sendPresence) return { lida, blocos, fim: "falha_presenca" };
    for (;;) {
      const bloco = proximoBloco(deps.agora() - inicio);
      if (bloco === null) return { lida, blocos, fim: "teto" };
      const status = await deps.lerStatusDoJob(p.jobId);
      if (status === null) return { lida, blocos, fim: "sem_job" };
      if (!jobEmAndamento(status)) return { lida, blocos, fim: "terminou" };
      const r = await deps.provedor.sendPresence(p.telefone, "composing", bloco);
      if (!r.ok) {
        // Evolution fora ou recusando: não insiste a cada 20 s; a resposta sai pela fila de sempre.
        console.warn("[sinal] digitando não foi mostrado; parando");
        return { lida, blocos, fim: "falha_presenca" };
      }
      blocos++;
    }
  } catch (e) {
    console.warn(`[sinal] parou por erro: ${e instanceof Error ? e.name : "erro"}`);
    return { lida, blocos, fim: "erro" };
  }
}

// deno-lint-ignore no-explicit-any
type Db = any;

/** As leituras reais: só as colunas que o sinal usa (nunca o corpo da mensagem, que pode ter o PIN do dono). */
export function depsDoBanco(admin: Db, provedor: DepsDoSinal["provedor"]): DepsDoSinal {
  return {
    async lerIdNoWhatsApp(mensagemId) {
      const { data, error } = await admin.from("whatsapp_messages").select("wa_message_id").eq("id", mensagemId).maybeSingle();
      if (error) return null;
      const id = data?.wa_message_id;
      return typeof id === "string" && id ? id : null;
    },
    async lerStatusDoJob(jobId) {
      const { data, error } = await admin.from("ai_jobs").select("status").eq("id", jobId).maybeSingle();
      if (error) return null;
      return typeof data?.status === "string" ? data.status : null;
    },
    provedor,
    agora: () => Date.now(),
  };
}

/** A chave de emergência: `whatsapp_digitando = 'off'` em app_settings desliga sem publicar. Sem a chave, ligado. */
export function sinalLigado(settings: Record<string, string>): boolean {
  return String(settings.whatsapp_digitando ?? "").trim().toLowerCase() !== "off";
}

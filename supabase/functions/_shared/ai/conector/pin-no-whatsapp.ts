// Conector da HBR no Claude — RISCO ALTO pelo WhatsApp da HBR (04/12/2026, decisão do dono por voz): "quando você pedir
// aqui no Claude uma ação de maior risco, o assistente da HBR te manda um WhatsApp pedindo 'sim + PIN', e você responde
// lá. O PIN nunca passa por aqui." — "Sim, eu quero que você faça isso."
//
// O mesmo mecanismo dos lembretes de revisão e do secretário (secretario/confirmar.ts): a conversa do WhatsApp do dono
// passa a apontar para a pendência (pending_confirm_action_id, PIN zerado), a anterior é cancelada ou guardada
// (cancelarPendenciaSubstituida), o cartão vai pela fila com a pergunta registrada, e quem executa é o "sim <PIN>" pela
// camada de confirmação do ai-agent (resolveWhatsAppConfirmation → approveAndExecutePendingAction). Nada roda aqui.
import { cancelarPendenciaSubstituida, enviarComRegistro, resolveOrCreateWhatsAppSession } from "../whatsapp-channel.ts";
import { donoDoWhatsApp } from "../../whatsapp/dono.ts";
import { conversaDosComprovantesLigada } from "../../comprovantes/modo.ts";

// deno-lint-ignore no-explicit-any
type Banco = any;

export interface PendenciaDeRiscoAlto { id: string; title: string; summary: string }

export interface DepsDoPin {
  dono?: (admin: Banco) => Promise<{ id: string; phone: string } | null>;
  sessao?: (admin: Banco, phone: string, userId: string) => Promise<string>;
  substituir?: typeof cancelarPendenciaSubstituida;
  enviar?: typeof enviarComRegistro;
}

export function textoDoPinNoWhatsApp(p: PendenciaDeRiscoAlto): string {
  return `🔒 *Pedido feito no Claude — risco alto*\n${String(p.summary ?? "").trim()}\n\n` +
    `Para executar, responda: *sim <SEU PIN>*. Para cancelar: *não*.`;
}

/** Leva a pendência ao WhatsApp da HBR do dono. Devolve {enviado:true} ou {enviado:false, motivo}. Nunca lança. */
export async function levarAoWhatsApp(
  admin: Banco,
  userId: string,
  settings: Record<string, string>,
  p: PendenciaDeRiscoAlto,
  agora: Date,
  deps: DepsDoPin = {},
): Promise<{ enviado: true } | { enviado: false; motivo: string }> {
  try {
    const dono = await (deps.dono ?? donoDoWhatsApp)(admin);
    // Só o dono do WhatsApp da HBR (o mesmo admin): o PIN que ele digita lá é o dele.
    if (!dono || dono.id !== userId) return { enviado: false, motivo: "o assistente do WhatsApp da HBR não está ligado para você" };
    const sessaoId = await (deps.sessao ?? resolveOrCreateWhatsAppSession)(admin, dono.phone, dono.id);
    const { data: s } = await admin.from("ai_operator_sessions").select("metadata").eq("id", sessaoId).maybeSingle();
    const metadata = (s?.metadata ?? {}) as Record<string, unknown>;
    const nova = { ...metadata, pending_confirm_action_id: p.id, pin_attempts: 0, pendencia_herdada: false };
    const nota = await (deps.substituir ?? cancelarPendenciaSubstituida)(admin, metadata as never, nova as never, userId);
    const { error: erroDaSessao } = await admin.from("ai_operator_sessions")
      .update({ metadata: nova, last_activity_at: agora.toISOString() }).eq("id", sessaoId);
    if (erroDaSessao) return { enviado: false, motivo: "não consegui preparar a conversa do WhatsApp" };
    await (deps.enviar ?? enviarComRegistro)(admin, dono.phone, `${textoDoPinNoWhatsApp(p)}${nota ?? ""}`,
      { acao: "registrar", tipo: "confirmacao", referencia_id: p.id, titulo: p.title } as never,
      { ligada: conversaDosComprovantesLigada(settings) });
    try {
      await admin.from("ai_operator_audit").insert({
        session_id: sessaoId, pending_action_id: p.id, actor_user_id: userId, actor_kind: "system",
        event_type: "conector_claude:pin_no_whatsapp", event_category: "security", payload: { channel: "conector_claude" },
      });
    } catch { /* best-effort */ }
    return { enviado: true };
  } catch (e) {
    console.warn(JSON.stringify({ fn: "erp-mcp", evento: "pin_no_whatsapp_falhou", codigo: (e as Error)?.name ?? "erro" }));
    return { enviado: false, motivo: "não consegui mandar ao WhatsApp da HBR agora" };
  }
}

// Edge Function: ai-agent
// Adaptador HTTP para o AI Operator (Claude/Anthropic). Toda a lógica de tool-calling
// vive em _shared/ai/ (agnóstica de canal). Este arquivo cuida de CORS/auth, tradução
// entre o formato de mensagens legado do frontend (OpenAI-shape, ChatMessage[]) e o
// formato nativo da Anthropic, e serialização da resposta no contrato existente do
// widget — que não muda nesta fase.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { prepararFerramentasDoTurno, runAgentLoop, textoDoSim, type Proposal } from "../_shared/ai/agent.ts";
import { erroParaODono, respostaDoTurnoNoWhatsApp, textoAcimaDoCartao } from "../_shared/ai/whatsapp-resposta.ts";
import { registrarFalhaDoAssistente } from "../_shared/ai/falhas-do-assistente.ts";
import { logEdgeError } from "../_shared/log-error.ts";
import { cabecalhosDoHistorico, clienteServicoComAtor } from "../_shared/historico-ator.ts";
// aprovação em lote, Fase 1 (29/10/2026): o que o sistema diz do turno — decisão na conversa, desfecho real, conferido
// das gravações diretas e a guarda da reserva do Claude Max.
import {
  anexarAoHistoricoDoTurno,
  avisoDoTurnoInterrompido,
  falhasDaAuditoria,
  falhasDosEventos,
  gravarDecisaoNaConversa,
  jobDeixouTrabalho,
  reciboDasGravacoes,
  textoDoDesfecho,
  trabalhoNaAuditoria,
} from "../_shared/ai/pedido-do-turno.ts";
import {
  desfechoDoPainel,
  enfileirarTurnoNoMax,
  maxDisponivel,
  modeloDoMax,
  naoAssinanteSemReserva,
  provedorDoTurno,
  reservaLigada,
  TIPO_DO_JOB,
  TIPO_DO_PAINEL,
} from "../_shared/ai/max/claude-max.ts";
// C2 (pacote 1, 24/11/2026): a causa da falha do Claude da assinatura, dita ao dono, e a reserva desligada de verdade.
import {
  avisoDeQueOClaudeNaoRespondeu,
  type CausaDaFalha,
  lerCausaDaFalha,
  ondeDoTurnoSemResposta,
  rotuloDaCausaNoLog,
  textoDaFalhaParaODono,
} from "../_shared/ai/max/causa-da-falha.ts";
// Revisão da leva B (25/11/2026): o pedido que o vigia das conversas abre como o dono (🤖), para não responder a ele
// "mande de novo" quando o Claude não atende.
import { turnoAbertoPeloVigia } from "../_shared/ai/acompanhar.ts";
// C4 (pacote 1, 25/11/2026): o rastro por mensagem. Uma linha "rota:<camada>" em ai_operator_audit, sem o texto.
import { detalheComCodigo, detalheDaEntrega, noFundoDaRota, rastrearResposta, registrarRota } from "../_shared/ai/rota-da-mensagem.ts";
// 01/12/2026: tique azul + "digitando…" enquanto o pedido do dono está na fila do Claude.
import { depsDoBanco, sinalizarTrabalho, sinalLigado } from "../_shared/ai/sinal-de-trabalho.ts";
import { createWhatsAppProvider } from "../_shared/whatsapp/factory.ts";
import { verificarCronSecret } from "../_shared/cron-auth.ts";
import { filtrarTools } from "../_shared/ai/intent-router.ts";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";

/** Roteador de intenção (Onda 5A), atrás do flag ai_intent_router=on. Filtra as tools ao
 *  domínio da última mensagem; em qualquer dúvida, filtrarTools devolve null e mandamos tudo. */
function aplicarRoteadorDeIntencao<T extends { name: string }>(
  tools: T[],
  ultimoTextoUsuario: string,
  settings: Record<string, string>,
): T[] {
  if ((settings.ai_intent_router || "").trim().toLowerCase() !== "on") return tools;
  const subset = filtrarTools(ultimoTextoUsuario || "", tools.map((t) => t.name));
  return subset ? tools.filter((t) => subset.has(t.name)) : tools;
}
import { buildSystemBlocks } from "../_shared/ai/prompt.ts";
import { juntarAliquotaDoImposto } from "../_shared/ai/aliquota-do-imposto.ts";
import { callClaude, ClaudeApiError, type ClaudeContentBlock, type ClaudeMessage } from "../_shared/ai/anthropic.ts";
import { MAX_ITERATIONS_WHATSAPP, MODEL_AGENT, MODEL_LITE } from "../_shared/ai/models.ts";
import { allTools, toolsByName, type Role } from "../_shared/ai/tools/index.ts";
import { approveAndExecutePendingAction } from "../_shared/ai/pendencias/aprovar.ts";
import { casoAmarradoDaSessao } from "../_shared/ai/tools/registry.ts";
import {
  checkWhatsAppRateLimit,
  conversaDosComprovantesLigada,
  decidirPendenciaHerdada,
  destinoDoSimComPendencia,
  enviarComRegistro,
  pendenciaQueSegueEsperando,
  cancelarPendenciaSubstituida,
  registroDoTurno,
  textoDaTravaDaAgenda,
  textoDaTravaDoComprovante,
  formatOptionsAsNumberedText,
  notaDeConfirmacao,
  parseConfirmationReply,
  proximaPendenciaGuardada,
  textoDaPendenciaReapresentada,
  textoDoAjusteJuntoDoSim,
  textoDoPinNaMensagem,
  textoDaProximaPendencia,
  parseOptionReply,
  ponteiroEhDoCartao,
  queueWhatsAppReply,
  resolveOptionAsUserText,
  resolveOrCreateWhatsAppSession,
} from "../_shared/ai/whatsapp-channel.ts";
import { pinNoTexto, verifyPin } from "../_shared/ai/whatsapp-pin.ts";
import { camadaDoRetorno, type CartaoVivo, type DependenciasDaCamada, ponteiroDoCartao } from "../_shared/retorno/camada.ts";
import { camadaDoParceiro, type CartaoDoParceiroVivo, type DependenciasDoParceiro } from "../_shared/parceiro/camada.ts";
import { camadaDoOrcamento, type DependenciasDoOrcamento } from "../_shared/orcamento/camada.ts";
import { aplicarCarona, caronaDoTurno, comCarona, juntarCarona, osDoJob, osDoTurno } from "../_shared/agenda/carona.ts";
import { caronaDoRetorno } from "../_shared/whatsapp/retorno-carona.ts";
import { omitirResultadosDoRetorno } from "../_shared/ai/tools/retorno.ts";
import { STATUS_INJETAVEL, colunaDaEntidade } from "../_shared/ai/memory-scope.ts";
import { linhasDoClienteNoContexto } from "../_shared/ai/memoria/resumo-do-cliente.ts";
import { podarHistoricoParaLLM } from "../_shared/ai/context-pruning.ts";
import { filtrarPorCanal } from "../_shared/ai/channel-scope.ts";
import { carregarJanela, marcarResultadosAnteriores } from "../_shared/ai/history-window.ts";
import { lerPedidoDeImpressao, lerPedidoDePdf, textoDoAtalhoPdf } from "../_shared/ai/atalho-pdf.ts";
import { lerComandoDoSecretario } from "../_shared/secretario/comandos.ts";
import { executarComandoDoSecretario } from "../_shared/secretario/executar.ts";
import { abrirConfirmacaoDoSecretario } from "../_shared/secretario/confirmar.ts";
import { lerFormatoDoResumo } from "../_shared/secretario/formato.ts";
import { type Dono, donoDoWhatsApp } from "../_shared/whatsapp/dono.ts";
// Confirmação pela origem (decisão do dono, 08/12/2026): o PIN sai de tudo; o pedido do dono, do número dele ou do app
// logado como ele, executa direto. Chave para religar: app_settings.ai_confirmacao_pela_origem (confirmacao-pela-origem.ts).
import {
  dispensaPinDoDono, pedidoDoDonoNoPainel, pedidoDoDonoNoWhatsApp, type PedidoDoDono, textoSemPinParaODono,
} from "../_shared/ai/confirmacao-pela-origem.ts";
import { MARCA_DO_VIGIA } from "../_shared/ai/texto-de-fora.ts";
import { textoDoTurnoComMidia } from "../_shared/ai/midia/ler-midia.ts";
import {
  camadaDaAgenda,
  executarComandoDaAgenda,
  modoDaDiariaNoBanco,
  modoDaLeituraNoBanco,
  modoDoClienteNoBanco,
  modosDa7gNoBanco,
  modosDaAgendaNoBanco,
  rascunhoAbertoNoBanco,
} from "../_shared/agenda/executar.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGEM_PADRAO,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jr = (b: unknown, s = 200) => {
  console.log(`[AI-AGENT] Returning status ${s}:`, JSON.stringify(b).slice(0, 200));
  return new Response(JSON.stringify(b), {
    status: 200, // Always return 200 to avoid Supabase generic non-2xx error handling
    headers: { ...corsHeaders, "Content-Type": "application/json", "X-Actual-Status": s.toString() },
  });
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

// ---------------- Contrato legado com o frontend (não muda nesta fase) ----------------
type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }> }
  | { role: "tool"; tool_call_id: string; content: string };

/** Traduz o histórico OpenAI-shape (vindo do frontend) para o formato nativo Anthropic. */
function toAnthropicMessages(openaiMessages: ChatMessage[]): ClaudeMessage[] {
  const result: ClaudeMessage[] = [];
  for (const m of openaiMessages) {
    if (m.role === "user") {
      result.push({ role: "user", content: [{ type: "text", text: m.content }] });
    } else if (m.role === "assistant") {
      const blocks: ClaudeContentBlock[] = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const tc of m.tool_calls || []) {
        let input: Record<string, unknown> = {};
        try {
          input = JSON.parse(tc.function?.arguments || "{}");
        } catch {
          input = {};
        }
        blocks.push({ type: "tool_use", id: tc.id, name: tc.function?.name, input });
      }
      result.push({ role: "assistant", content: blocks });
    } else if (m.role === "tool") {
      const block: ClaudeContentBlock = { type: "tool_result", tool_use_id: m.tool_call_id, content: m.content };
      const last = result[result.length - 1];
      if (last && last.role === "user" && last.content.length > 0 && last.content.every((b) => b.type === "tool_result")) {
        last.content.push(block);
      } else {
        result.push({ role: "user", content: [block] });
      }
    }
  }
  return result;
}

/** Traduz o histórico nativo Anthropic de volta para OpenAI-shape (updated_messages do frontend). */
function fromAnthropicMessages(claudeMessages: ClaudeMessage[]): ChatMessage[] {
  const result: ChatMessage[] = [];
  for (const m of claudeMessages) {
    if (m.role === "user") {
      const toolResults = m.content.filter((b) => b.type === "tool_result");
      if (toolResults.length > 0) {
        for (const tr of toolResults) {
          if (tr.type === "tool_result") result.push({ role: "tool", tool_call_id: tr.tool_use_id, content: tr.content });
        }
      } else {
        const text = m.content.filter((b) => b.type === "text").map((b) => (b.type === "text" ? b.text : "")).join("");
        result.push({ role: "user", content: text });
      }
    } else if (m.role === "assistant") {
      const text = m.content.filter((b) => b.type === "text").map((b) => (b.type === "text" ? b.text : "")).join("");
      const toolCalls = m.content
        .filter((b) => b.type === "tool_use")
        .map((b) => (b.type === "tool_use" ? { id: b.id, type: "function" as const, function: { name: b.name, arguments: JSON.stringify(b.input) } } : null))
        .filter((x): x is NonNullable<typeof x> => x !== null);
      result.push({ role: "assistant", content: text, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) });
    }
  }
  return result;
}

// ---------------- Persistência (Fase 2) — supabase/migrations/20260703140000_ai_operator_tables.sql ----------------

type MessageRow = {
  role: "user" | "assistant" | "tool" | "system";
  content: string | null;
  tool_calls: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }> | null;
  tool_call_id: string | null;
};

/** Linha de ai_operator_messages -> ChatMessage (OpenAI-shape), inverso de buildMessageRows. */
function rowToChatMessage(row: MessageRow): ChatMessage {
  if (row.role === "tool") return { role: "tool", tool_call_id: row.tool_call_id || "", content: row.content || "" };
  if (row.role === "assistant") {
    const toolCalls = Array.isArray(row.tool_calls) && row.tool_calls.length > 0 ? row.tool_calls : undefined;
    return { role: "assistant", content: row.content || "", ...(toolCalls ? { tool_calls: toolCalls } : {}) };
  }
  return { role: "user", content: row.content || "" };
}

/**
 * Monta as linhas novas de ai_operator_messages para um turno. `usageLog` tem uma
 * entrada por chamada ao Claude nesse turno, na MESMA ordem em que agent.ts empilha as
 * mensagens assistant — por isso o índice avança só quando encontra role:"assistant".
 */
function buildMessageRows(
  sessionId: string,
  newMessages: ChatMessage[],
  usageLog: Array<{ inputTokens: number; outputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens?: number; generationId?: string }>,
  model: string,
  source: "web" | "whatsapp" = "web",
) {
  let usageIdx = 0;
  return newMessages.map((m) => {
    if (m.role === "tool") {
      return { session_id: sessionId, role: "tool", content: m.content, tool_call_id: m.tool_call_id, source };
    }
    if (m.role === "assistant") {
      const usage = usageLog[usageIdx++];
      return {
        session_id: sessionId,
        role: "assistant",
        content: m.content || null,
        tool_calls: m.tool_calls && m.tool_calls.length > 0 ? m.tool_calls : null,
        source,
        tokens_in: usage?.inputTokens ?? null,
        tokens_out: usage?.outputTokens ?? null,
        cache_read_tokens: usage?.cacheReadInputTokens ?? null,
        // Sem esta coluna não dá para separar GRAVAÇÃO de cache (1,25x no TTL de 5min, 2x no de
        // 1h) de entrada não-cacheada (1x) — e é exatamente essa a variável que o TTL muda.
        cache_creation_tokens: usage?.cacheCreationInputTokens ?? null,
        // Chave para a função ai-cost-reconcile buscar o custo REALMENTE cobrado no OpenRouter,
        // em vez de estimar por tabela de preço (que ignora markup e promoção).
        openrouter_generation_id: usage?.generationId ?? null,
        model,
      };
    }
    return { session_id: sessionId, role: "user", content: m.content, source };
  });
}

// Prompt do modo "sales copy" (usado por AIConsultantDashboard/ProspectingPage) — reaproveitado
// quase literal do original. Chamada única a MODEL_LITE, sem tools, sem prompt caching (turno
// isolado, sem ganho de cache).
// 22/10/2026: o texto vai a CLIENTE, e a HBR atende barco E motorhome/trailer/camper — "seu motorhome",
// "sua lancha" (pedido do dono), nunca "barco" para motorhome; emoji pelo tipo.
const SALES_COPY_PROMPT = `Você é um Copywriter de Vendas especialista do MarineFlow, atuando para um prestador de serviços de elétrica e eletrônica de alto padrão em embarcações e motorhomes.

OBJETIVO:
- Gerar mensagens de WhatsApp persuasivas, humanas e diretas para prospecção e relacionamento com proprietários de embarcações e motorhomes, marinas e estaleiros.

ESTILO:
- Tom profissional, próximo, sem ser bajulador. Cordial, confiante e consultivo.
- Português brasileiro natural, evite anglicismos desnecessários.
- Frases curtas. Quebra de linha entre ideias. Use 1 ou 2 emojis no máximo, com bom gosto (⚡; ⚓ ou 🛥️ só para embarcação, 🚐 para motorhome, trailer ou camper).
- Nunca soe genérico ou robótico. Personalize quando houver contexto (nome, a unidade e o tipo dela, marina, problema).
- Fale da unidade pelo tipo: "sua lancha", "seu motorhome", "seu trailer". Nunca "barco" para motorhome, trailer ou camper; sem o tipo, "sua embarcação ou veículo".
- Foque em benefício concreto (segurança elétrica, autonomia, evitar pane no mar ou na estrada, valorização da unidade).
- CTA claro no final (responder, agendar visita, enviar foto do painel, etc.).

REGRAS:
- Nunca invente dados que não foram fornecidos.
- Nunca inclua links suspeitos ou promessas mirabolantes.
- Não use markdown pesado — WhatsApp aceita *negrito* simples e quebras de linha.
- Tamanho ideal: 4 a 8 linhas. Nunca ultrapasse 12 linhas.
- Não inclua assinatura institucional a menos que solicitado.

Responda APENAS com o texto da mensagem pronta para envio, sem explicações ou comentários adicionais.`;

// Aprova e executa uma pendência respeitando a máquina de estados imposta pelo trigger
// ai_op_protect_pending_action (pending -> approved -> executed|failed; a transição
// direta pending -> executed é REJEITADA pelo trigger). O primeiro update é condicional
// a status='pending' e serve de trava: se outra requisição já moveu a pendência (duplo
// clique / corrida), o update não afeta linha nenhuma e abortamos sem re-executar a tool.
/**
 * A PRÓXIMA pendência ainda aberta da mesma sessão — o que faz a fila andar (NOVO-agente-08).
 *
 * O agente pode disparar várias ações de risco no mesmo turno (o dono pediu SEIS cancelamentos de
 * uma vez). O loop só transforma a PRIMEIRA em proposta visível: as demais eram gravadas como
 * `pending` e ficavam órfãs até expirar em 24h — 8 numa tarde, e os 13 `expired` do histórico são
 * exatamente isso. Pior, o agente respondia "✅ executado", porque a única que passou foi mesmo
 * executada.
 *
 * Encadear resolve sem tocar na máquina de estados nem no contrato da tela: decidida uma ação,
 * a seguinte é devolvida como nova proposta e o card reaparece. Ordem cronológica, para o lote
 * ser confirmado na mesma sequência em que foi pedido.
 */
/** A sessão do widget vive em localStorage e dura dias, acumulando pendências de vários turnos —
 *  há sessão em produção com 8 abertas de dois turnos diferentes. A fila só encadeia o que nasceu
 *  JUNTO da ação decidida (mesmo turno = criadas no mesmo instante, com folga de um minuto para o
 *  lote), senão o card ressuscitaria decisão velha anunciada como "desta rodada". */
const JANELA_DA_RODADA_MS = 60_000;

function limitesDaRodada(criadaEm: string): { de: string; ate: string } {
  const t = new Date(criadaEm).getTime();
  return {
    de: new Date(t - JANELA_DA_RODADA_MS).toISOString(),
    ate: new Date(t + JANELA_DA_RODADA_MS).toISOString(),
  };
}

async function proximaPendenciaDaSessao(
  admin: any,
  sessionId: string | null,
  decidida: { id: string; created_at: string },
): Promise<Proposal | null> {
  if (!sessionId) return null;
  const { de, ate } = limitesDaRodada(decidida.created_at);
  const { data } = await admin
    .from("ai_operator_pending_actions")
    .select("id, title, summary, risk_level")
    .eq("session_id", sessionId)
    .eq("status", "pending")
    .neq("id", decidida.id)
    .gte("created_at", de)
    .lte("created_at", ate)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return {
    pending_action_id: data.id,
    title: data.title,
    summary_markdown: data.summary,
    risk_level: data.risk_level,
  };
}

/** Quantas ações da MESMA rodada continuam abertas — para a mensagem não dizer "executado" quando
 *  ainda falta a maior parte do lote, nem contar pendência de outro dia. */
async function quantasPendenciasAbertas(
  admin: any,
  sessionId: string | null,
  decidida: { id: string; created_at: string },
): Promise<number> {
  if (!sessionId) return 0;
  const { de, ate } = limitesDaRodada(decidida.created_at);
  const { count } = await admin
    .from("ai_operator_pending_actions")
    .select("id", { count: "exact", head: true })
    .eq("session_id", sessionId)
    .eq("status", "pending")
    .neq("id", decidida.id)
    .gte("created_at", de)
    .lte("created_at", ate);
  return Number(count) || 0;
}

// ---------------- Canal WhatsApp interno (Fase 4) ----------------
// Autenticado só por x-internal-secret (chamado pelo whatsapp-webhook, não por um
// usuário logado) — não existe JWT de usuário aqui, então toolCtx.sb === toolCtx.admin
// (service-role faz o papel de RLS pra este canal; a role do app_user já filtra as
// tools e é revalidada em cada execute() restrito).

/** Executa a decisão (aprovar/rejeitar) de uma pendência vinda de "sim"/"não" no WhatsApp. */
async function resolveWhatsAppConfirmation(
  admin: any,
  metadata: Record<string, any>,
  appUser: { id: string; role: string; full_name: string | null; ai_whatsapp_pin_hash: string | null },
  toolCtx: { sb: any; admin: any; userId: string; userRole: Role; jwt: string; appOrigin: string; settings: Record<string, string>; canal?: "panel" | "whatsapp"; pedidoDoDono?: PedidoDoDono },
  confirmation: { decision: "approve"; pin?: string } | { decision: "reject" },
): Promise<{ message: string; metadata: Record<string, any>; titulo?: string | null }> {
  const pendingActionId = metadata.pending_confirm_action_id as string;
  const { data: pending } = await admin.from("ai_operator_pending_actions").select("*").eq("id", pendingActionId).maybeSingle();
  const clearedMetadata = { ...metadata, pending_confirm_action_id: null, pin_attempts: 0, pendencia_herdada: false };
  // Confirmação pela origem (seguimento de 081e31dd): o próximo pedido mostrado ao dono não fala de PIN. Só o texto.
  const textoSemPin = textoSemPinParaODono(toolCtx.settings, toolCtx.pedidoDoDono);

  if (!pending || pending.status !== "pending") {
    // 29/10/2026: o desfecho real (executado, falhou, cancelado, venceu), lido do banco — e a fila segue para o próximo
    // item da mesma leva, se houver. Antes: "não existe mais ou já foi decidida", e o dono não sabia se tinha sido feito.
    if (!pending) return { message: textoDoDesfecho(null), metadata: clearedMetadata };
    return await comAProximaPendencia(admin, pending, textoDoDesfecho(pending), clearedMetadata, textoSemPin);
  }

  if (confirmation.decision === "reject") {
    await admin
      .from("ai_operator_pending_actions")
      .update({ status: "rejected", rejected_by_user_id: appUser.id, rejected_at: new Date().toISOString() })
      .eq("id", pendingActionId);
    await admin.from("ai_operator_audit").insert({
      session_id: pending.session_id,
      pending_action_id: pendingActionId,
      actor_user_id: appUser.id,
      actor_kind: "user",
      event_type: `reject:${pending.action_name}`,
      event_category: "security",
      payload: { channel: "whatsapp", args: pending.payload },
    });
    return await comAProximaPendencia(admin, pending, `❌ Ação rejeitada: ${pending.title}.`, clearedMetadata, textoSemPin);
  }

  // approve — ações high exigem PIN (telefone sozinho é autenticação fraca)
  // Confirmação pela origem (decisão do dono, 08/12/2026: "o que deve ser verificado é se o envio está sendo feito dos meus
  // dispositivos ... ou do meu número pessoal do WhatsApp"): o dono, do número dele, aprova com o "sim" só — em qualquer
  // pendência. toolCtx.pedidoDoDono só existe com a chave ligada e com o id E o telefone do dono (handleWhatsAppTurn).
  const semPinPeloDono = dispensaPinDoDono(toolCtx.settings, toolCtx.pedidoDoDono);
  if (pending.risk_level === "high" && !semPinPeloDono) {
    if (!confirmation.pin) {
      return { message: "Ação de alto risco — para confirmar, responda: *sim <SEU PIN>*.", metadata };
    }
    const pinOk = await verifyPin(confirmation.pin, appUser.ai_whatsapp_pin_hash);
    if (!pinOk) {
      const attempts = (metadata.pin_attempts || 0) + 1;
      if (attempts >= 3) {
        await admin
          .from("ai_operator_pending_actions")
          .update({ status: "rejected", rejected_by_user_id: appUser.id, rejected_at: new Date().toISOString() })
          .eq("id", pendingActionId);
        await admin.from("ai_operator_audit").insert({
          session_id: pending.session_id,
          pending_action_id: pendingActionId,
          actor_user_id: appUser.id,
          actor_kind: "user",
          event_type: `pin_failed_reject:${pending.action_name}`,
          event_category: "security",
          payload: { channel: "whatsapp", attempts },
        });
        await notifyAdminsPinFailure(admin, pending);
        return { message: "❌ PIN incorreto 3 vezes — ação rejeitada por segurança.", metadata: clearedMetadata };
      }
      return { message: `PIN incorreto. Tente de novo: *sim <SEU PIN>* (tentativa ${attempts}/3).`, metadata: { ...metadata, pin_attempts: attempts } };
    }
  }

  const { locked, execError, execResult } = await approveAndExecutePendingAction(admin, toolCtx, pending, appUser.id);
  if (!locked) {
    return { message: "Essa pendência já foi processada.", metadata: clearedMetadata };
  }
  await admin.from("ai_operator_audit").insert({
    session_id: pending.session_id,
    pending_action_id: pendingActionId,
    actor_user_id: appUser.id,
    actor_kind: "user",
    event_type: `approve_execute:${pending.action_name}`,
    event_category: "data",
    payload: {
      channel: "whatsapp", args: pending.payload, risk: pending.risk_level, result_summary: JSON.stringify(execResult ?? null).slice(0, 500),
      ...(semPinPeloDono && pending.risk_level === "high" ? { sem_pin: "confirmacao_pela_origem" } : {}),
    },
  });
  // Erro técnico cru não vai ao dono (15/10/2026): fica no log e em ai_operator_pending_actions.result.
  if (execError && erroParaODono(execError) !== execError) console.warn(`[ai-agent][whatsapp] ${pending.action_name} falhou (cru):`, execError);
  // O rascunho da agenda (so_rascunho) não diz "executado": nada foi marcado ainda (textoDoSim).
  const message = execError ? `⚠️ ${pending.title} — falhou: ${erroParaODono(execError)}` : textoDoSim(pending.title, execResult);
  return await comAProximaPendencia(admin, pending, message, clearedMetadata, textoSemPin);
}

/**
 * Depois de decidir um pedido, apresenta o próximo da mesma leva (06/10/2026) — como o painel já
 * fazia. Sem isto, num lote só o primeiro chegava ao dono e os outros venciam escondidos.
 * Não vale para a rejeição por PIN errado 3 vezes: ali a conversa para, por segurança.
 */
async function comAProximaPendencia(
  admin: any,
  pending: { id: string; session_id: string | null; created_at: string },
  mensagem: string,
  metadataLimpa: Record<string, any>,
  /** Confirmação pela origem (seguimento de 081e31dd): o turno é do dono com a chave ligada; o rodapé sem PIN. */
  semPin = false,
): Promise<{ message: string; metadata: Record<string, any>; titulo?: string | null }> {
  const decidida = { id: pending.id, created_at: pending.created_at };
  const proxima = await proximaPendenciaDaSessao(admin, pending.session_id, decidida);
  if (!proxima) {
    // A guardada de um turno anterior (outro assunto chegou antes do "sim", 27/10/2026) volta agora.
    const guardada = await proximaPendenciaGuardada(admin, metadataLimpa);
    if (!guardada) return { message: mensagem, metadata: { ...metadataLimpa, pendencias_guardadas: [] } };
    return {
      message: `${mensagem}\n\n${textoDaPendenciaReapresentada(guardada.pendencia, semPin)}`,
      metadata: { ...metadataLimpa, pending_confirm_action_id: guardada.pendencia.id, pendencias_guardadas: guardada.restantes },
      titulo: guardada.pendencia.title,
    };
  }
  const restantes = await quantasPendenciasAbertas(admin, pending.session_id, decidida);
  return {
    message: `${mensagem}\n\n${textoDaProximaPendencia(
      { title: proxima.title, summary: proxima.summary_markdown, risk_level: proxima.risk_level },
      Math.max(restantes, 1),
      semPin,
    )}`,
    metadata: { ...metadataLimpa, pending_confirm_action_id: proxima.pending_action_id },
    // O título vai para o registro de pergunta ativa (F2 dos comprovantes): é o que o dono lê no desempate.
    titulo: proxima.title,
  };
}

/** 3 tentativas de PIN erradas: avisa todo admin com telefone cadastrado. */
async function notifyAdminsPinFailure(admin: any, pending: { title: string }): Promise<void> {
  try {
    const { data: admins } = await admin
      .from("app_users")
      .select("phone_normalized")
      .eq("role", "admin")
      .eq("active", true)
      .not("phone_normalized", "is", null);
    const alertMsg = `⚠️ Alerta de segurança: 3 tentativas de PIN incorretas ao tentar aprovar "${pending.title}" via WhatsApp. A ação foi rejeitada automaticamente.`;
    for (const a of admins || []) {
      if (a.phone_normalized) await queueWhatsAppReply(admin, a.phone_normalized, alertMsg);
    }
  } catch (e) {
    console.error("[ai-agent][whatsapp] falha ao notificar admins:", e);
  }
}

/** Retorno F2 (P3): o que a camada do retorno precisa do turno. A camada não grava metadata: quem grava é a confirmação. */
function depsDoRetorno(
  admin: any,
  c: { appUser: any; phone: string; sessionId: string; toolCtx: any; texto: string; settings: Record<string, string> },
): DependenciasDaCamada {
  const metadataAtual = async (): Promise<Record<string, any>> => {
    const { data } = await admin.from("ai_operator_sessions").select("metadata").eq("id", c.sessionId).maybeSingle();
    return (data?.metadata as Record<string, any>) || {};
  };
  return {
    // Confirmação pela origem (seguimento de 081e31dd): os textos da camada ao dono sem PIN. Só o texto.
    semPin: textoSemPinParaODono(c.settings, c.toolCtx?.pedidoDoDono),
    ehDoDono: async () => {
      const dono = await donoDoWhatsApp(admin);
      return !!dono && dono.id === c.appUser.id && dono.phone === c.phone;
    },
    rpc: (fn, args) => admin.rpc(fn, { ...args, p_autor: c.appUser.id }),
    cartaoVivo: async () => {
      const { data, error } = await admin.rpc("retorno_cartao_vivo");
      if (error) throw error;
      return (data as CartaoVivo | null) ?? null;
    },
    ponteiro: async () => ((await metadataAtual()).pending_confirm_action_id as string | null) ?? null,
    tituloDoPonteiro: async () => {
      const id = (await metadataAtual()).pending_confirm_action_id;
      if (!id) return null;
      const { data } = await admin.from("ai_operator_pending_actions").select("title").eq("id", id).maybeSingle();
      return data?.title ?? null;
    },
    // O PIN tem um caminho só: tentativas contadas, 3 erros rejeitam, e a decisão entra na conversa com o PIN mascarado.
    confirmar: async (pin) => {
      const metadata = await metadataAtual();
      const resolved = await resolveWhatsAppConfirmation(admin, metadata, c.appUser, c.toolCtx, { decision: "approve", pin });
      await admin.from("ai_operator_sessions").update({ metadata: resolved.metadata, last_activity_at: new Date().toISOString() }).eq("id", c.sessionId);
      await gravarDecisaoNaConversa(admin, { sessionId: c.sessionId, resposta: c.texto, texto: resolved.message });
      await enviarComRegistro(
        admin, c.phone, resolved.message,
        registroDoTurno(metadata, resolved.metadata, c.sessionId, resolved.titulo),
        { ligada: conversaDosComprovantesLigada(c.settings) },
      );
    },
  };
}

/**
 * Retorno F4 (P11.1): o que a camada do parceiro precisa do turno. O dono, o ponteiro e a confirmação são os da F2: o PIN tem
 * um caminho só. A RPC vai como é, sem acrescentar p_autor: parceiro_cartao_abrir não o tem.
 */
function depsDoParceiro(admin: any, appUser: any, depsRetorno: DependenciasDaCamada): DependenciasDoParceiro {
  return {
    autor: appUser.id,
    semPin: depsRetorno.semPin,
    ehDoDono: depsRetorno.ehDoDono,
    rpc: (fn, args) => admin.rpc(fn, args),
    cartaoVivo: async () => {
      const { data, error } = await admin.rpc("parceiro_cartao_vivo");
      if (error) throw error;
      return (data as CartaoDoParceiroVivo | null) ?? null;
    },
    cartaoDoRetornoVivo: async () => (await depsRetorno.cartaoVivo()) !== null,
    ponteiro: depsRetorno.ponteiro,
    tituloDoPonteiro: depsRetorno.tituloDoPonteiro,
    confirmar: depsRetorno.confirmar,
  };
}

/**
 * Retorno F5 (P10.1): o que a camada do orçamento precisa do turno. O dono é o da F2; a RPC vai como é (orcamento_dito já
 * recebe p_autor, que a camada põe). Nunca há PIN por aqui.
 */
function depsDoOrcamento(admin: any, appUser: any, depsRetorno: DependenciasDaCamada): DependenciasDoOrcamento {
  return {
    autor: appUser.id,
    ehDoDono: depsRetorno.ehDoDono,
    rpc: (fn, args) => admin.rpc(fn, args),
  };
}

/** O par da conversa: só rótulos e contagens, nunca o que o cliente escreveu. */
async function gravarParDoRetorno(admin: any, sessionId: string, par: { user: string; assistant: string }): Promise<void> {
  try {
    const { error } = await admin.from("ai_operator_messages").insert([
      { session_id: sessionId, role: "user", content: par.user, source: "whatsapp" },
      { session_id: sessionId, role: "assistant", content: par.assistant, source: "whatsapp" },
    ]);
    if (error) throw error;
  } catch (e) {
    console.error("[ai-agent][whatsapp] retorno: falha ao gravar o histórico:", e);
  }
}

async function handleWhatsAppTurn(req: Request, internalSecret: string): Promise<Response> {
  const expectedSecret = Deno.env.get("AI_INTERNAL_SECRET");
  if (!expectedSecret || internalSecret !== expectedSecret) return jr({ error: "Não autorizado" }, 401);

  const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const body = await req.json().catch(() => ({}));
  const phoneNormalized: string | undefined = body.phone_normalized;
  const appUserId: string | undefined = body.app_user_id;
  const text = String(body.text || "").trim();
  if (!phoneNormalized || !appUserId || !text) {
    return jr({ error: "phone_normalized, app_user_id e text são obrigatórios" }, 400);
  }
  // F2 dos comprovantes (11/10/2026): o webhook manda também o id da mensagem e o da mensagem que o
  // dono citou (quotedId). Opcionais: quem chama sem eles (acompanhar-conversas) segue como antes.
  const messageId = typeof body.message_id === "string" && body.message_id ? body.message_id : null;
  const citado = typeof body.citado === "string" && body.citado ? body.citado : null;
  // Revisão da leva B (25/11/2026): o vigia das conversas diz que o turno é dele (`origem`) e o texto traz a marca 🤖.
  // Pelo texto como CHEGOU. Só muda o que acontece quando o Claude não atende e a reserva está desligada.
  const doVigia = turnoAbertoPeloVigia(body.origem, text);

  // ---- C4 (pacote 1, 25/11/2026): o rastro da mensagem ----
  // Toda mensagem que chega até aqui deixa UMA linha em ai_operator_audit dizendo em que camada parou ("rota:<camada>"),
  // sem o texto, o telefone nem o PIN (_shared/ai/rota-da-mensagem.ts). Daqui para baixo toda saída passa por comRota,
  // que lê a rota da própria resposta e grava no fundo: a resposta não espera a gravação, e a gravação que falha só vai
  // ao console. O corte é fixo, porque o "um turno por vez" (C1, adiado) vai pedir a vez aqui, antes das camadas: ficam
  // NESTA função o segredo, o corpo do pedido, o limite por minuto, o usuário, a sessão e as configurações; as camadas,
  // da do retorno rápido em diante, são de tratarMensagemDoWhatsApp, que não sabe do rastro.
  const inicioDoTurno = Date.now();
  let sessaoDaRota: string | null = null;
  const comRota = <R extends Response | null>(res: R): R => {
    rastrearResposta(admin, res, {
      sessionId: sessaoDaRota,
      mensagemId: messageId,
      ms: Date.now() - inicioDoTurno,
      // o jr responde sempre HTTP 200: o status de verdade vai no cabeçalho
      status: res ? Number(res.headers.get("X-Actual-Status")) || res.status : undefined,
    });
    return res;
  };
  try {
    // Rate limit — custo $0, nem chega a resolver sessão/usuário.
    const withinLimit = await checkWhatsAppRateLimit(admin, phoneNormalized);
    if (!withinLimit) return comRota(jr({ ok: true, skipped: "rate_limited" }));

    const { data: appUser } = await admin
      .from("app_users")
      .select("id, role, full_name, ai_whatsapp_pin_hash")
      .eq("id", appUserId)
      .eq("ai_whatsapp_enabled", true)
      .eq("active", true)
      .maybeSingle();
    if (!appUser) return comRota(jr({ error: "Usuário não autorizado para o canal WhatsApp" }, 403));

    const sessionId = await resolveOrCreateWhatsAppSession(admin, phoneNormalized, appUserId);
    sessaoDaRota = sessionId;
    const { data: sessionRow } = await admin.from("ai_operator_sessions").select("metadata, client_id, vessel_id").eq("id", sessionId).maybeSingle();
    const metadata: Record<string, any> = (sessionRow?.metadata as any) || {};

    const { data: settingsRows } = await admin.from("app_settings").select("key, value");
    const settings: Record<string, string> = {};
    (settingsRows || []).forEach((r: any) => {
      if (r.key) settings[r.key] = String(r.value ?? "");
    });
    // a alíquota do imposto do prompt é a do botão da tela (os_aliquota_do_imposto), não app_settings.iss_rate_pct
    await juntarAliquotaDoImposto(admin, settings);

    // Sem JWT de usuário neste canal — sb e admin são o mesmo client service-role, que leva quem pediu ao histórico
    // de documentos (o gatilho do banco não tem auth.uid() aqui).
    const adminDoTurno = clienteServicoComAtor(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, appUserId, "assistente_whatsapp");
    // Confirmação pela origem (08/12/2026): o pedido é do dono (o mesmo id E o mesmo telefone)? Só com a chave ligada; o
    // turno do vigia é automação (cartão só com o "sim", nunca execução direta).
    const pedidoDoDono = await pedidoDoDonoNoWhatsApp(admin, settings, { userId: appUserId, telefone: phoneNormalized, automacao: doVigia });
    const toolCtx = { sb: adminDoTurno, admin: adminDoTurno, userId: appUserId, userRole: (appUser.role as Role) || "unknown", jwt: "", appOrigin: settings.app_public_url || "", settings, sessaoId: sessionId, sessaoAmarrada: metadata.retorno_amarrada === true, casoAmarrado: casoAmarradoDaSessao(sessionRow), ...(pedidoDoDono ? { pedidoDoDono } : {}) };

    return comRota(await tratarMensagemDoWhatsApp({
      admin, text, phoneNormalized, appUser, sessionId, metadata, settings, toolCtx, messageId, citado, doVigia,
    }));
  } catch (e) {
    comRota(null); // o turno lançou: a rota fica "erro" e o erro sobe como sempre
    throw e;
  }
}

/**
 * As camadas de uma mensagem do WhatsApp, na ordem de sempre: os comandos do retorno rápido (orçamento, parceiro e
 * retorno), as travas, a confirmação de pendência, o PIN solto na frase, a lista de opções, o secretário, a agenda, o
 * atalho do PDF e, por fim, o modelo.
 *
 * C4 (pacote 1, 25/11/2026): saiu de handleWhatsAppTurn sem mudar de comportamento. Recebe pronto o que o envoltório
 * resolveu (usuário, sessão, configurações) e não grava o rastro: quem grava é o envoltório, lendo o que sai daqui. Por
 * isso toda saída devolve uma chave que diz a camada (orcamento, retorno, travado, confirmacao, pin_na_frase,
 * secretario, agenda, atalho…); saída nova sem chave própria cai na rota "desconhecida".
 */
async function tratarMensagemDoWhatsApp(entrada: {
  admin: any;
  text: string;
  phoneNormalized: string;
  appUser: any;
  sessionId: string;
  metadata: Record<string, any>;
  settings: Record<string, string>;
  toolCtx: any;
  messageId: string | null;
  citado: string | null;
  /** Revisão da leva B: o turno foi aberto pelo vigia das conversas, e não pelo dono (só chega até o turno do modelo). */
  doVigia: boolean;
}): Promise<Response> {
  const { admin, text, phoneNormalized, appUser, sessionId, metadata, settings, toolCtx, messageId, citado } = entrada;
  // Confirmação pela origem (seguimento de 081e31dd): o turno é do dono com a chave ligada? Só escolhe o texto que fala
  // de PIN; quem pede o PIN continua sendo resolveWhatsAppConfirmation (dispensaPinDoDono).
  const textoSemPin = textoSemPinParaODono(settings, toolCtx?.pedidoDoDono);

  // ---- Camada determinística (custo $0): o vocabulário do retorno rápido (F2) ----
  // ANTES da trava e da confirmação: "não 2" rejeitaria o cartão inteiro, e "1 A sim <PIN>" levaria o PIN ao modelo.
  const depsRetorno = depsDoRetorno(admin, { appUser, phone: phoneNormalized, sessionId, toolCtx, texto: text, settings });
  // Retorno F5 (P10.1): a camada do orçamento vem antes das do parceiro e do retorno. *segura 151*, *solta 151*, *segura
  // orcamentos*, *solta orcamentos* e *motivo 151 B* (as três palavras não colidem, matriz 7.2; a ordem só garante que
  // *segura 151* nunca chegue ao modelo). Só o dono; sem PIN; a resposta sai pronta de orcamento_dito.
  const doOrcamento = await camadaDoOrcamento(text, depsDoOrcamento(admin, appUser, depsRetorno));
  if (doOrcamento) {
    await queueWhatsAppReply(admin, phoneNormalized, doOrcamento.texto);
    await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", sessionId);
    return jr({ ok: true, orcamento: doOrcamento.comando });
  }
  // Retorno F4 (P11.1): a camada do parceiro vem antes. *parceiro*, *parceiro 74*, *N tira L*, *N sabe L* e, com o cartão do
  // parceiro vivo (e sem o da F2), as letras do cartão. O *sim <PIN>* segue o caminho único (depsRetorno.confirmar). O texto
  // do cartão não vai à conversa: o SQL grava o par só com a contagem.
  const doParceiro = await camadaDoParceiro(text, depsDoParceiro(admin, appUser, depsRetorno));
  if (doParceiro) {
    if (!doParceiro.jaEnviado) {
      await queueWhatsAppReply(admin, phoneNormalized, doParceiro.texto);
      await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", sessionId);
    }
    return jr({ ok: true, parceiro: doParceiro.comando });
  }
  const doRetorno = await camadaDoRetorno(text, depsRetorno);
  if (doRetorno) {
    if (!doRetorno.jaEnviado) {
      if (doRetorno.noHistorico) await gravarParDoRetorno(admin, sessionId, doRetorno.noHistorico);
      const waId = await queueWhatsAppReply(admin, phoneNormalized, doRetorno.texto);
      if (doRetorno.cartaoId) await admin.rpc("retorno_cartao_enviado", { p_cartao: doRetorno.cartaoId, p_ok: true, p_wa_id: waId });
      // só a atividade: a metadata lida no começo do turno é velha, e o SQL acabou de gravar o ponteiro por merge
      await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", sessionId);
    }
    return jr({ ok: true, retorno: doRetorno.comando });
  }
  const reposto = await ponteiroDoCartao(text, metadata, depsRetorno, (t) => parseConfirmationReply(t) !== null);
  if (reposto) Object.assign(metadata, reposto);

  // ---- Trava dos comprovantes (F2, 11/10/2026) ----
  // "sim"/"1" com uma pendência do assistente esperando, mas a pergunta aberta mais nova é a de um
  // comprovante (ou empata em < 2 min): era a resposta ao menu do CMP. Nada é aprovado e nenhuma
  // opção é consumida; o dono responde de novo citando a mensagem certa. Com a conversa dos
  // comprovantes desligada (app_settings), nenhuma leitura nova: segue como antes.
  const conversaLigada = conversaDosComprovantesLigada(settings);
  const trava = await textoDaTravaDoComprovante(admin, { phone: phoneNormalized, texto: text, citado, metadata, ligada: conversaLigada });
  if (trava) {
    console.log(`[ai-agent][whatsapp] trava do comprovante: sessao=${sessionId} mensagem=${messageId ?? "-"}`);
    await queueWhatsAppReply(admin, phoneNormalized, trava);
    return jr({ ok: true, travado: "comprovante" });
  }

  // ---- Trava do "1" da agenda (Fase 7d, correção R1, 06/11/2026) ----
  // "1" ou "2" sozinhos com um pedido esperando e uma pergunta numerada da agenda mostrada depois dele: pergunta a qual se refere. Nada é
  // executado, rejeitado nem consumido. Sem pendência, ou com outro texto, nenhuma leitura.
  const travaDaAgenda = await textoDaTravaDaAgenda(admin, {
    sessionId, phone: phoneNormalized, texto: text, citado, metadata, ...(textoSemPin ? { semPin: true } : {}),
  });
  if (travaDaAgenda) {
    console.log(`[ai-agent][whatsapp] trava do 1 da agenda: sessao=${sessionId} mensagem=${messageId ?? "-"}`);
    // Na conversa (correção T3): o "está certo" que vier depois tem a que se referir.
    await gravarDecisaoNaConversa(admin, { sessionId, resposta: text, texto: travaDaAgenda });
    await queueWhatsAppReply(admin, phoneNormalized, travaDaAgenda);
    return jr({ ok: true, travado: "agenda" });
  }

  // ---- Camada determinística (custo $0): confirmação de pendência ----
  // Retorno F2 (P3.3): com o cartão no ponteiro, "não entendi" é conversa, não recusa.
  const confirmation = parseConfirmationReply(text, (await ponteiroEhDoCartao(admin, metadata)) ? { naoSoSozinho: true } : undefined);
  if (metadata.pending_confirm_action_id) {
    // "sim + número + texto" (11/10/2026): barrado como ajuste só quando o número É o PIN (o PIN não
    // pode ir ao modelo); "sim 235 reais" com 235 que não é o PIN é conversa e vai ao modelo.
    const pinConfere = confirmation?.decision === "approve" && confirmation.textoAMais && confirmation.pin
      ? await verifyPin(confirmation.pin, appUser.ai_whatsapp_pin_hash)
      : false;
    const destinoDoSim = destinoDoSimComPendencia(confirmation, pinConfere);
    if (destinoDoSim === "recusar_ajuste") {
      // "sim <PIN> mas manda amanhã" (11/10/2026): aprovar executaria o pedido como está e perderia
      // o ajuste; mandar ao modelo levaria o PIN junto. Nada é executado e a pendência segue esperando.
      await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", sessionId);
      const naoExecutei = textoDoAjusteJuntoDoSim(textoSemPin);
      // Na conversa (29/10/2026), com o PIN mascarado: o ajuste que vier depois tem a que se referir.
      await gravarDecisaoNaConversa(admin, { sessionId, resposta: text, texto: naoExecutei });
      await queueWhatsAppReply(admin, phoneNormalized, naoExecutei);
      return jr({ ok: true, confirmacao: "recusar_ajuste" });
    } else if (destinoDoSim === "resolver" && confirmation) {
      // Pendência que veio da conversa anterior (resolveOrCreateWhatsAppSession): aprovar sem
      // PIN a mostra de novo em vez de executar — o "ok" pode ser resposta a outra coisa.
      if (metadata.pendencia_herdada && decidirPendenciaHerdada(confirmation) === "reapresentar") {
        const { data: herdada } = await admin
          .from("ai_operator_pending_actions")
          .select("title, summary, risk_level, created_at, status")
          .eq("id", metadata.pending_confirm_action_id)
          .maybeSingle();
        if (herdada?.status === "pending") {
          await admin.from("ai_operator_sessions")
            .update({ metadata: { ...metadata, pendencia_herdada: false }, last_activity_at: new Date().toISOString() })
            .eq("id", sessionId);
          const reapresentada = textoDaPendenciaReapresentada(herdada, textoSemPin);
          await gravarDecisaoNaConversa(admin, { sessionId, resposta: text, texto: reapresentada });
          await queueWhatsAppReply(admin, phoneNormalized, reapresentada);
          return jr({ ok: true, confirmacao: "reapresentada" });
        }
      }
      const resolved = await resolveWhatsAppConfirmation(admin, metadata, appUser, toolCtx, confirmation);
      await admin.from("ai_operator_sessions").update({ metadata: resolved.metadata, last_activity_at: new Date().toISOString() }).eq("id", sessionId);
      // A decisão e o resultado entram na conversa (29/10/2026), com o PIN mascarado: até aqui 0 das 53 aprovações pelo
      // WhatsApp em 90 dias ficavam registradas, e o modelo respondia "você fez?" sem saber o que tinha sido feito.
      await gravarDecisaoNaConversa(admin, { sessionId, resposta: text, texto: resolved.message });
      // Registro único (F2): a próxima pendência da leva vira a pergunta aberta; sem próxima, as do
      // assistente se encerram (a pergunta de comprovante que esperava volta a poder abrir).
      await enviarComRegistro(
        admin, phoneNormalized, resolved.message,
        registroDoTurno(metadata, resolved.metadata, sessionId, resolved.titulo), { ligada: conversaLigada },
      );
      return jr({ ok: true, confirmacao: "resolvida" });
    }
    // Não pareceu confirmação (ou "sim" com número que não é o PIN e texto junto) — segue pro LLM
    // (usuário pode ter mudado de assunto, ou está conversando sobre o pedido).
  } else if (confirmation?.decision === "approve" && confirmation.pin && await verifyPin(confirmation.pin, appUser.ai_whatsapp_pin_hash)) {
    // "sim <PIN>" sem nada esperando: responde aqui, sem o modelo. Passando adiante, o PIN iria
    // para o modelo e para o histórico da conversa. Só age quando o número É o PIN (conferido no
    // hash): "sim 500" como resposta de conversa segue para o modelo normalmente.
    await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", sessionId);
    const nadaEsperando =
      "Não há nenhuma ação esperando a sua confirmação agora — nada foi executado. Por segurança, o seu PIN não foi repassado ao assistente.";
    await gravarDecisaoNaConversa(admin, { sessionId, resposta: text, texto: nadaEsperando });
    await queueWhatsAppReply(admin, phoneNormalized, nadaEsperando);
    return jr({ ok: true, confirmacao: "nada_esperando" });
  }

  // ---- Última barreira antes do modelo (Retorno, 05/11/2026): PIN solto na frase ("2 B <PIN>", "manda <PIN>") ----
  // Passando adiante, o PIN iria ao modelo e ao histórico. Sem gravar o texto na conversa e sem contar tentativa.
  if (await pinNoTexto(text, appUser.ai_whatsapp_pin_hash)) {
    await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", sessionId);
    await queueWhatsAppReply(admin, phoneNormalized, textoDoPinNaMensagem(textoSemPin));
    return jr({ ok: true, pin_na_frase: true });
  }

  // ---- Camada determinística (custo $0): número de uma lista de opções pendente ----
  let effectiveText = text;
  const pendingOptions = metadata.pending_options as Array<{ label: string; value: string }> | undefined;
  if (pendingOptions && pendingOptions.length > 0) {
    const idx = parseOptionReply(text, pendingOptions.length);
    if (idx !== null) {
      effectiveText = resolveOptionAsUserText(pendingOptions[idx - 1]);
      metadata.pending_options = null;
    }
  }

  // ---- Camada determinística (custo $0): comandos do resumo da manhã (secretário, Passo 2, 15/10/2026) ----
  // Só com app_settings.resumo_formato = 'novo' e só do dono (o mesmo do resumo, donoDoWhatsApp). Nenhum
  // comando é confirmação nem número de lista (_shared/secretario/comandos.ts): "sim"/"1"/"não"/"2" já
  // foram tratados acima e nunca chegam aqui como comando. "lista", "escritório", "tudo", "detalhe A",
  // "por que o A?", "A feito/amanhã/segunda/não/espera", "tira A", "volta A" respondem sem o modelo. A
  // letra sozinha vira o texto do turno (o cartão pronto do item, pelo caminho de sempre: nada sai para
  // cliente sem o "sim") — o rascunho de orçamento passa pelo atalho do PDF logo abaixo.
  const comandoDoResumo = effectiveText === text && lerFormatoDoResumo(settings.resumo_formato) === "novo"
    ? lerComandoDoSecretario(text)
    : null;
  if (comandoDoResumo) {
    let dono: Dono | null = null;
    try {
      dono = await donoDoWhatsApp(admin);
    } catch {
      dono = null; // sem saber quem é o dono, o texto segue como sempre
    }
    if (dono && dono.id === appUser.id && dono.phone === phoneNormalized) {
      const r = await executarComandoDoSecretario(admin, comandoDoResumo, { phone: phoneNormalized, ...(textoSemPin ? { semPin: true } : {}) });
      // Passo 5 (16/10/2026): o *lote* da papelada abre a confirmação de sempre ("sim <PIN>"): pendência, sessão,
      // pergunta ativa — e o "sim" volta pela camada de confirmação acima, que roda antes de qualquer comando
      if (r.tipo === "confirmar") {
        await abrirConfirmacaoDoSecretario(admin, {
          sessionId, metadata, userId: appUser.id, phone: phoneNormalized, pedido: text, texto: r.texto,
          pendencia: r.pendencia, ligada: conversaLigada,
        });
        return jr({ ok: true, secretario: comandoDoResumo.comando });
      }
      if (r.tipo === "resposta") {
        // No histórico como um turno comum: "e o B?" depois de uma lista tem a que se referir.
        try {
          await admin.from("ai_operator_messages").insert([
            { session_id: sessionId, role: "user", content: text, source: "whatsapp" },
            { session_id: sessionId, role: "assistant", content: r.texto, source: "whatsapp" },
          ]);
        } catch (persistErr) {
          console.error("[ai-agent][whatsapp] comando do resumo: falha ao gravar o histórico:", persistErr);
        }
        await admin.from("ai_operator_sessions")
          .update({ metadata, last_activity_at: new Date().toISOString() })
          .eq("id", sessionId);
        await queueWhatsAppReply(admin, phoneNormalized, r.texto);
        return jr({ ok: true, secretario: comandoDoResumo.comando });
      }
      // "seguir" (Passo 3): não era comando (ex.: "pouco" sem a pergunta da sexta) — o texto segue como veio
      if (r.tipo === "pedido") effectiveText = r.texto;
    }
  }

  // ---- Camada determinística (custo $0): palavras da agenda de produção (Fase 1, P6, 24/10/2026) ----
  // "agenda", "agenda amanhã", "livre", "atrasado", "o que eu tenho que fazer", "grava", "descarta" (a tabela de
  // _shared/agenda/comandos.ts: palavras, nunca letra nem número — o "sim"/"1"/"não"/"2" e as letras do secretário já
  // foram tratados acima e nunca chegam aqui). Só do dono (o mesmo do resumo), só com agenda_config.modo_leitura
  // ligada (sombra ou ligado; a chave só é lida quando o texto É comando), e só se nada acima trocou o texto. O texto
  // sai pronto do banco; o *grava* do rascunho só existe aqui (o modelo não tem ferramenta para gravar).
  const doAgenda = effectiveText === text
    ? await camadaDaAgenda(text, {
      ehDoDono: async () => {
        const dono = await donoDoWhatsApp(admin);
        return !!dono && dono.id === appUser.id && dono.phone === phoneNormalized;
      },
      modo: () => modoDaLeituraNoBanco(admin),
      // as palavras da Fase 2 (dia feito, choveu, desfaz…) só com a agenda automática fora de 'desligado'
      modosDaFase2: () => modosDaAgendaNoBanco(admin),
      // a palavra *diária <nome> …* (Fase 3) só com a diária automática fora de 'desligado'
      modoDaDiaria: () => modoDaDiariaNoBanco(admin),
      // *manda cliente*, *segura cliente* e *agenda clientes* (Fase 5) só com a mensagem ao cliente fora de 'desligado'
      modoDoCliente: () => modoDoClienteNoBanco(admin),
      // (consertos da revisão da 7g) "como você pensou", "por que você marcou assim", "placar da semana"… só com o modo da 7g LIGADO
      modosDa7g: () => modosDa7gNoBanco(admin),
      executar: (cmd) => executarComandoDaAgenda(admin, cmd, { autor: appUser.id, log: admin, canal: "whatsapp" }),
      // agenda desligada: o *grava*/*descarta* do rascunho que ficou aberto ainda responde
      rascunhoAberto: () => rascunhoAbertoNoBanco(admin, appUser.id),
    })
    : null;
  if (doAgenda) {
    // No histórico como um turno comum: o "sim" à oferta da rodada no fim da agenda tem a que se referir.
    try {
      const { error: histErr } = await admin.from("ai_operator_messages").insert([
        { session_id: sessionId, role: "user", content: text, source: "whatsapp" },
        { session_id: sessionId, role: "assistant", content: doAgenda.texto, source: "whatsapp" },
      ]);
      if (histErr) throw histErr;
    } catch (persistErr) {
      console.error("[ai-agent][whatsapp] comando da agenda: falha ao gravar o histórico:", persistErr);
    }
    await admin.from("ai_operator_sessions")
      .update({ metadata, last_activity_at: new Date().toISOString() })
      .eq("id", sessionId);
    await queueWhatsAppReply(admin, phoneNormalized, doAgenda.texto);
    return jr({ ok: true, agenda: doAgenda.comando.comando });
  }

  // ---- Camada determinística (custo $0): "me manda o PDF do orçamento N" ----
  // Pedido de PDF para si, e SÓ ele (leitor estrito em _shared/ai/atalho-pdf.ts: qualquer palavra
  // a mais segue para o modelo), vai direto à mesma tool que o modelo chamaria. Decisão do dono,
  // 29/09/2026: o pedido mais comum não precisa de ~17 s nem de uma chamada ao modelo.
  // Interruptor: app_settings.ai_atalho_pdf = 'off'.
  // (17/11/2026) "imprime o orçamento 86" / "imprime as vias de hoje": o mesmo atalho, destino impressora do escritório.
  const pedidoDePdf = (settings.ai_atalho_pdf || "").trim().toLowerCase() === "off"
    ? null
    : (lerPedidoDePdf(effectiveText) ?? lerPedidoDeImpressao(effectiveText));
  const toolDoPdf = pedidoDePdf ? toolsByName["send_document_pdf_to_self"] : undefined;
  if (pedidoDePdf && toolDoPdf && (!toolDoPdf.roles || toolDoPdf.roles.includes(appUser.role as Role))) {
    let resultado: Record<string, unknown>;
    try {
      resultado = (await toolDoPdf.execute(pedidoDePdf, toolCtx)) as Record<string, unknown>;
    } catch (e) {
      resultado = { error: e instanceof Error ? e.message : String(e) };
    }
    const resposta = textoDoAtalhoPdf(resultado, pedidoDePdf);
    // No histórico como um turno comum: a próxima mensagem ao modelo sabe que o PDF já foi.
    try {
      await admin.from("ai_operator_messages").insert([
        { session_id: sessionId, role: "user", content: text, source: "whatsapp" },
        { session_id: sessionId, role: "assistant", content: resposta, source: "whatsapp" },
      ]);
    } catch (persistErr) {
      console.error("[ai-agent][whatsapp] atalho do PDF: falha ao gravar o histórico:", persistErr);
    }
    await admin.from("ai_operator_sessions")
      .update({ metadata, last_activity_at: new Date().toISOString() })
      .eq("id", sessionId);
    await queueWhatsAppReply(admin, phoneNormalized, resposta);
    return jr({ ok: true, atalho: pedidoDePdf.destino === "impressora" ? "impressao" : "pdf" });
  }

  // Item 7 (17/12/2026): a foto/o PDF da mensagem chega ao modelo como texto lido no PC, num bloco marcado abaixo da
  // legenda (que continua sendo o pedido); sem leitura, o bloco diz que o arquivo não foi lido. Áudio sem transcrição
  // vira aviso. Mensagem de texto: nada muda. Chave: app_settings.midia_ao_modelo (_shared/ai/midia/ler-midia.ts).
  const textoDoTurno = await textoDoTurnoComMidia(admin, { mensagemId: messageId, texto: effectiveText, settings, pedidoPor: appUser.id });

  return await turnoDoModeloNoWhatsApp({
    admin, sessionId, phoneNormalized, appUser, settings, toolCtx, metadata, effectiveText: textoDoTurno, permitirMax: true,
    doVigia: entrada.doVigia,
    mensagemId: messageId,
  });
}

interface TurnoDoModelo {
  admin: any;
  sessionId: string;
  phoneNormalized: string;
  appUser: { id: string; role: string; full_name?: string | null };
  settings: Record<string, string>;
  toolCtx: any;
  metadata: Record<string, any>;
  effectiveText: string;
  /** false na reserva: o Max já falhou neste turno, vai direto pelo OpenRouter. */
  permitirMax: boolean;
  /**
   * C2: por que o Claude não atendeu este turno (só quando ele segue pela reserva). Se a reserva também falhar, o dono lê
   * a causa no topo. Vem de handleEntregaDoMax (o pedido falhou depois de entrar na fila) ou é lida aqui, antes do laço
   * (o Claude já estava fora, ou o pedido não entrou na fila). Sem ela, o turno nem passou pelo Claude.
   */
  causaDoMax?: CausaDaFalha;
  /**
   * Revisão da leva B: o turno foi aberto pelo vigia das conversas (ele diz a origem e o texto traz a marca 🤖), e não
   * pelo dono. Se o Claude não puder atender e a reserva estiver desligada, nada é dito a ele (avisarQueOMaxNaoAtende).
   */
  doVigia?: boolean;
  /**
   * whatsapp_messages.id da mensagem que o dono escreveu (01/12/2026). Com ela, o pedido que entra na fila do Claude
   * ganha o tique azul e o "digitando…" (sinal-de-trabalho.ts). Sem ela (vigia, reserva), nenhum sinal.
   */
  mensagemId?: string | null;
}

/**
 * Tique azul + "digitando…" no fundo (01/12/2026), só para o pedido que ENTROU na fila do Claude a partir de uma
 * mensagem do dono: todo pedido na fila termina numa mensagem a ele (resposta, cartão, lista ou o aviso da causa). O
 * turno do vigia fica de fora (sem mensagem dele, e com o Claude fora termina calado). Nunca lança nem atrasa o turno.
 */
function sinalizarNoFundo(turno: TurnoDoModelo, jobId: string): void {
  if (!turno.mensagemId || turno.doVigia || !sinalLigado(turno.settings)) return;
  try {
    const deps = depsDoBanco(turno.admin, createWhatsAppProvider());
    // noFundoDaRota é o waitUntil seguro do rastro: a promessa segue depois da resposta e nunca vira erro solto.
    noFundoDaRota(sinalizarTrabalho(deps, { telefone: turno.phoneNormalized, mensagemId: turno.mensagemId, jobId }));
  } catch (e) {
    // sem as variáveis da Evolution: fica sem sinal, a resposta sai como sempre
    console.warn(`[sinal] não começou: ${e instanceof Error ? e.name : "erro"}`);
  }
}

/**
 * S5 (pacote 1, 24/11/2026): a frase para quem não é o titular da assinatura Claude, nos dois canais. Quem chama já
 * conferiu naoAssinanteSemReserva: o canal está no Claude, quem fala não é assinante e a reserva está desligada, então não
 * há quem responda. Sem isto a pessoa cairia no laço do OpenRouter com a reserva desligada.
 *
 * Não é queda do Claude: não conta para o vigia (nada de registrarFalhaDoAssistente) nem usa o registro que diz ao vigia
 * de queda que o dono já soube. Fica um aviso consultável em app_error_logs, com o id de quem pediu nos detalhes: é por
 * ali que se descobre um id errado na lista que tenha deixado o próprio dono de fora. A conversa não ganha linha: o turno
 * não aconteceu, e o modelo não deve ler esta recusa como fala dele quando a pessoa voltar a ser atendida.
 */
async function fraseParaQuemNaoEOTitular(admin: any, canal: "whatsapp" | "panel", userId: string): Promise<string> {
  const causa = await lerCausaDaFalha(admin, { motivo: "nao_assinante" });
  console.log(`[ai-agent][${canal}] quem pediu não é o titular da assinatura Claude e a reserva está desligada; avisando`);
  await logEdgeError(admin, {
    context: "ai-agent", action: "nao_assinante", level: "warn",
    message: "Turno recusado: quem pediu não é o titular da assinatura Claude e a reserva está desligada",
    details: { canal, user_id: userId },
  });
  return textoDaFalhaParaODono(causa);
}

/**
 * C2 (pacote 1, 24/11/2026): o Claude da assinatura não pode atender ANTES de existir pedido (o PC sem sinal, o Claude em
 * pausa por login ou limite, ou o pedido não entrou na fila) e a reserva está desligada (ai_whatsapp_max_reserva = 'off').
 * O turno fecha aqui, sem o laço do OpenRouter: conta para o vigia (o registro max_fora_sem_reserva diz que o dono já
 * soube), a causa entra na conversa (o turno seguinte sabe que este falhou) e vai ao dono. O estado das camadas acima
 * (lista de opções, pendência) não é gravado: o turno não aconteceu, e o dono manda de novo.
 *
 * Revisão da leva B (25/11/2026): o turno aberto pelo vigia das conversas (`turno.doVigia`: o lembrete de promessa, o
 * lembrete com hora, o acompanhamento) não é pedido do dono. "Confira o PC e mande de novo" não teria a que se referir,
 * e o vigia, lendo a resposta como "aviso dado", encerrava o lembrete. Nesse turno nada sai e nada entra na conversa:
 * fica o registro (com um nome que o vigia de queda NÃO lê como "o dono já soube", porque ele não leu nada) e a
 * resposta leva `calado: true`, que faz o vigia das conversas tentar de novo na rodada seguinte.
 */
async function avisarQueOMaxNaoAtende(turno: TurnoDoModelo, causa: CausaDaFalha, erro?: unknown): Promise<Response> {
  const { admin, sessionId, phoneNormalized, effectiveText } = turno;
  if (turno.doVigia) {
    await registrarFalhaDoAssistente(admin, { onde: "max_fora_turno_do_vigia", mensagem: `Claude Max fora e sem reserva, no turno aberto pelo vigia das conversas (nada enviado): ${rotuloDaCausaNoLog(causa)}`, erro });
    return jr({ ok: true, entregue: "aviso", causa: causa.codigo, calado: true });
  }
  const aviso = textoDaFalhaParaODono(causa);
  await registrarFalhaDoAssistente(admin, { onde: "max_fora_sem_reserva", mensagem: `Claude Max fora e sem reserva: ${rotuloDaCausaNoLog(causa)}`, erro });
  await gravarTurnoDoMax(admin, sessionId, effectiveText, aviso, {}, "whatsapp");
  await queueWhatsAppReply(admin, phoneNormalized, aviso);
  return jr({ ok: true, entregue: "aviso", causa: causa.codigo });
}

/**
 * O turno do modelo no WhatsApp. Com app_settings.ai_provedor_whatsapp = 'claude_max' (só para o
 * assinante — termos da assinatura) e o gateway no ar, o turno vira job para o Claude Max e a resposta
 * sai por handleEntregaDoMax. Em qualquer outro caso — ou se o Max falhar depois — roda o loop do
 * OpenRouter aqui, como sempre rodou; menos com a reserva desligada (C2): aí o Max que não atende
 * vira aviso com a causa (avisarQueOMaxNaoAtende) e nada chega ao OpenRouter.
 * S5 (24/11/2026): o assinante é a pessoa de ai_max_assinantes, não o cargo; quem não é, com a reserva
 * desligada, lê a frase do titular e também não chega ao OpenRouter.
 */
async function turnoDoModeloNoWhatsApp(turno: TurnoDoModelo): Promise<Response> {
  const { admin, sessionId, phoneNormalized, appUser, settings, toolCtx, metadata, effectiveText } = turno;

  // ---- S5: quem não é o titular da assinatura ----
  // O canal está no Claude, quem fala não é assinante e a reserva está desligada: o turno fecha aqui, antes de ler a
  // conversa, com a frase do titular. Nada chega ao laço do OpenRouter. Com a reserva ligada, a pessoa segue por ele,
  // como sempre (provedorDoTurno, abaixo).
  if (naoAssinanteSemReserva(settings, appUser.role, "whatsapp", appUser.id)) {
    await queueWhatsAppReply(admin, phoneNormalized, await fraseParaQuemNaoEOTitular(admin, "whatsapp", appUser.id));
    return jr({ ok: true, entregue: "aviso", causa: "nao_assinante" });
  }

  // ---- Turno normal do LLM ----
  // Janela pelas mensagens MAIS RECENTES (ver history-window.ts). Antes era ascending+limit, que
  // devolvia as mais antigas e congelava — o agente relia o pedido original a cada turno.
  // Resultados de ferramenta do histórico chegam marcados como de um turno anterior: o modelo
  // consulta de novo em vez de repetir o número velho (02/10/2026, ver history-window.ts).
  const rows = marcarResultadosAnteriores(await carregarJanela(admin, sessionId));
  const seedMessages = rows.map(rowToChatMessage);
  const alreadyPersistedCount = toAnthropicMessages(seedMessages).length;
  const historyMessages: ChatMessage[] = [...seedMessages, { role: "user", content: effectiveText }];

  const { data: memoryRows } = await admin
    .from("ai_operator_memory_notes")
    .select("title, body")
    .eq("scope", "global")
    .eq("verification_status", "verified")
    .order("created_at", { ascending: false })
    .limit(10);
  const memoryNotes = (memoryRows || []).map((r: any) => `${r.title}: ${r.body}`);

  const system = buildSystemBlocks(settings, {
    userName: appUser.full_name || "Usuário",
    userRole: appUser.role || "unknown",
    memoryNotes,
    channel: "whatsapp",
  });

  // Cargo e canal, nesta ordem. Os dois filtros são determinísticos, então o conjunto de tools
  // do WhatsApp é sempre o mesmo — é o que permite ao canal ter seu próprio prefixo cacheável.
  const toolsForRole = aplicarRoteadorDeIntencao(
    filtrarPorCanal(
      allTools.filter((t) => !t.roles || t.roles.includes((appUser.role as Role) || ("unknown" as Role))),
      "whatsapp",
    ),
    effectiveText,
    settings,
  );

  const loopParams = {
    system,
    messages: toAnthropicMessages(podarHistoricoParaLLM(historyMessages)),
    tools: toolsForRole,
    toolCtx,
    sessionId,
    channel: "whatsapp" as const,
    effort: "low" as const, // WhatsApp: conversa rápida, prioriza latência baixa
    maxIterations: MAX_ITERATIONS_WHATSAPP, // teto menor que o painel: protege a latência
    timeBudgetMs: 45_000, // WhatsApp é conversa: melhor responder rápido e pedir "continue"
  };

  // ---- Claude Max (assinatura do dono, pelo HBR AI Gateway) ----
  if (turno.permitirMax && provedorDoTurno(settings, appUser.role, "whatsapp", appUser.id) === "claude_max") {
    if (await maxDisponivel(admin)) {
      try {
        const jobId = await enfileirarTurnoNoMax(admin, {
          sessionId,
          appUserId: appUser.id,
          phone: phoneNormalized,
          modelo: modeloDoMax(settings),
          system,
          messages: loopParams.messages,
          ferramentas: await prepararFerramentasDoTurno(loopParams),
          texto: effectiveText,
        });
        // As mensagens do turno são gravadas na entrega; aqui só o estado das camadas determinísticas.
        await admin.from("ai_operator_sessions")
          .update({ metadata, last_activity_at: new Date().toISOString() })
          .eq("id", sessionId);
        sinalizarNoFundo(turno, jobId);
        return jr({ ok: true, session_id: sessionId, claude_max: jobId });
      } catch (e) {
        // C2: reserva desligada = o turno fecha aqui, com a causa dita. Nada vai ao OpenRouter.
        if (!reservaLigada(settings)) {
          console.error("[ai-agent][whatsapp] não consegui enfileirar no Claude Max e a reserva está desligada; avisando o dono:", e);
          return await avisarQueOMaxNaoAtende(turno, await lerCausaDaFalha(admin, { motivo: "enfileirar" }), e);
        }
        console.error("[ai-agent][whatsapp] não consegui enfileirar no Claude Max; turno pelo OpenRouter:", e);
        // Só aviso: a reserva ainda pode responder. Não conta para o aviso do vigia.
        await logEdgeError(admin, { context: "ai-agent", action: "enfileirar_max", level: "warn", message: "Não enfileirou no Claude Max; turno pelo OpenRouter", error: e });
        // Revisão da leva B: a causa segue com o turno. Se a reserva também falhar, o dono lê por que o Claude não atendeu.
        turno.causaDoMax = await lerCausaDaFalha(admin, { motivo: "enfileirar" });
      }
    } else {
      // C2: reserva desligada = o turno fecha aqui, com a causa lida do estado do PC. Nada vai ao OpenRouter.
      if (!reservaLigada(settings)) {
        console.log("[ai-agent][whatsapp] Claude Max fora do ar e a reserva está desligada; avisando o dono");
        return await avisarQueOMaxNaoAtende(turno, await lerCausaDaFalha(admin));
      }
      console.log("[ai-agent][whatsapp] Claude Max fora do ar (gateway sem sinal ou em pausa); turno pelo OpenRouter");
      // Revisão da leva B: a causa é lida AGORA, do estado do PC (o login caiu, o limite acabou, o PC está sem sinal), e
      // segue com o turno. Até aqui só a falha DEPOIS do pedido levava a causa: com o Claude já fora, a reserva falhava
      // e o dono lia só "erro do sistema". Com a reserva respondendo, nada muda (a causa só aparece no erro).
      turno.causaDoMax = await lerCausaDaFalha(admin);
    }
  }

  // ---- OpenRouter (loop aqui na edge) ----
  const result = await runAgentLoop(loopParams);
  // O nome do registro diz se a causa do Claude foi junto na resposta (é o que o vigia de queda conta como "o dono já soube").
  if (result.error) await registrarFalhaDoAssistente(admin, { onde: ondeDoTurnoSemResposta(turno.causaDoMax), mensagem: `Turno do WhatsApp sem resposta: ${result.error}` });
  // (Fase 3, P6) a carona da agenda: no fim da resposta ao dono sobre UMA OS, no máximo uma pergunta aberta dela
  // (agenda_carona decide; nunca com cartão de sim, opções ou fluxo). Entra também no histórico (aplicarCarona).
  if (appUser.role === "admin") {
    const carona = (await caronaDoTurno(admin, appUser.id, osDoTurno(result.toolEvents), result, { canal: "whatsapp" }))
      ?? (await caronaDoRetorno(admin, appUser.id, result));
    if (carona) aplicarCarona(result, carona);
  }
  // Conferido pelo sistema (29/10/2026): as gravações diretas do turno que falharam — na conversa (o modelo lê na
  // próxima vez) e na mensagem ao dono. Em 90 dias, 20 falharam em 17 turnos e o texto do modelo citou uma.
  const conferido = reciboDasGravacoes(falhasDosEventos(result.toolEvents));
  if (conferido) anexarAoHistoricoDoTurno(result.messages, conferido);

  try {
    const newNativeSlice = result.messages.slice(alreadyPersistedCount);
    const newRows = fromAnthropicMessages(newNativeSlice);
    if (newRows.length > 0) {
      const rowsToInsert = omitirResultadosDoRetorno(buildMessageRows(sessionId, newRows, result.usage, MODEL_AGENT, "whatsapp"));
      await admin.from("ai_operator_messages").insert(rowsToInsert);
    }
  } catch (persistErr) {
    console.error("[ai-agent][whatsapp] falha ao persistir mensagens:", persistErr);
  }

  // fluxo (11/10/2026): o fluxo de comprovantes já mandou a pergunta do CMP — o turno não manda mensagem.
  const { replyText, metadata: newMetadata } = respostaDoTurnoNoWhatsApp(
    {
      error: result.error, options: result.options, proposal: result.proposal as Proposal | undefined, fluxo: result.fluxo,
      texto: result.message.content, conferido,
      // C2: o Max falhou, a reserva tentou e também falhou. O dono lê por que o Claude não respondeu, no topo.
      aviso: result.error && turno.causaDoMax ? avisoDeQueOClaudeNaoRespondeu(turno.causaDoMax) : undefined,
    },
    metadata,
    await pendenciaQueSegueEsperando(admin, metadata),
    // Confirmação pela origem (seguimento de 081e31dd): o rodapé do cartão ao dono sem PIN, com a chave ligada.
    textoSemPinParaODono(settings, toolCtx?.pedidoDoDono),
  );
  const avisoDeSubstituicao = await cancelarPendenciaSubstituida(admin, metadata, newMetadata, appUser.id);
  await admin.from("ai_operator_sessions").update({ metadata: newMetadata, last_activity_at: new Date().toISOString() }).eq("id", sessionId);
  // Registro único (F2): pendência ou lista nova vira a pergunta aberta do telefone; nada esperando
  // resposta encerra as do assistente. Conversa dos comprovantes desligada = o envio de sempre.
  await enviarComRegistro(
    admin, phoneNormalized, replyText + avisoDeSubstituicao,
    registroDoTurno(metadata, newMetadata, sessionId, (result.proposal as Proposal | undefined)?.title ?? result.options?.question ?? null),
    { ligada: conversaDosComprovantesLigada(settings) },
  );

  return jr({ ok: true, session_id: sessionId });
}

/**
 * Entrega de um turno do Claude Max (chamada pelo gatilho de ai_jobs via pg_net, x-cron-secret).
 * Concluído: grava o turno, aplica pendência/opções e responde no WhatsApp. Falhou (PC desligado,
 * limite da assinatura, erro): refaz o turno pelo OpenRouter (ai_whatsapp_max_reserva != 'off')
 * ou avisa, com a causa dita e o aviso gravado na conversa (C2). Idempotente: ai_job_marcar_entregue
 * só deixa passar uma vez.
 */
async function handleEntregaDoMax(body: Record<string, any>): Promise<Response> {
  const jobId = String(body.job_id || "");
  const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: job } = await admin
    .from("ai_jobs")
    .select("id, status, requested_by, input, metadata, response, error, error_code, model_used, usage, timeout_seconds")
    .eq("id", jobId)
    .maybeSingle();
  const meta = (job?.metadata ?? {}) as Record<string, any>;
  if (job && meta.tipo === TIPO_DO_PAINEL) return await handleEntregaDoPainel(admin, job);
  if (!job || meta.tipo !== TIPO_DO_JOB) return jr({ error: "Job de turno do WhatsApp não encontrado" }, 404);
  if (!["completed", "failed", "cancelled"].includes(job.status)) return jr({ error: "O job ainda não terminou" }, 409);

  const { data: primeiraVez } = await admin.rpc("ai_job_marcar_entregue", { p_job_id: jobId });
  if (primeiraVez !== true) return jr({ ok: true, ja_entregue: true });

  const input = (job.input ?? {}) as Record<string, any>;
  const sessionId = String(meta.session_id || input.sessao || "");
  const phoneNormalized = String(meta.phone || "");
  const texto = String(input.texto || "");

  const { data: appUser } = await admin
    .from("app_users")
    .select("id, role, full_name")
    .eq("id", job.requested_by)
    .eq("ai_whatsapp_enabled", true)
    .eq("active", true)
    .maybeSingle();
  if (!appUser || !sessionId || !phoneNormalized) return jr({ error: "Turno sem usuário, sessão ou telefone" }, 422);

  const { data: sessionRow } = await admin.from("ai_operator_sessions").select("metadata, client_id, vessel_id").eq("id", sessionId).maybeSingle();
  const metadata: Record<string, any> = (sessionRow?.metadata as any) || {};
  const { data: settingsRows } = await admin.from("app_settings").select("key, value");
  const settings: Record<string, string> = {};
  (settingsRows || []).forEach((r: any) => {
    if (r.key) settings[r.key] = String(r.value ?? "");
  });
  // a alíquota do imposto do prompt é a do botão da tela (os_aliquota_do_imposto), não app_settings.iss_rate_pct
  await juntarAliquotaDoImposto(admin, settings);

  const interrupcao = (meta.interrupcao ?? {}) as Record<string, any>;
  // Guarda da reserva (aprovação em lote, 29/10/2026): o Max caiu DEPOIS de gravar algo ou criar pendência. Refazer pelo
  // OpenRouter repetiria as gravações e duplicaria a pendência; o turno fecha com o que existe e um aviso.
  const parouNoMeio = job.status !== "completed" && !interrupcao.fluxo &&
    (jobDeixouTrabalho(meta) || await trabalhoNaAuditoria(admin, sessionId, jobId));
  // 11/10/2026: o Max caiu DEPOIS de o fluxo de comprovantes falar com o dono (completar_comprovante
  // rodou e a pergunta do CMP já saiu). Refazer pelo OpenRouter chamaria a tool de novo e o dono
  // receberia a pergunta duas vezes: o turno fecha como o concluído, sem mensagem do assistente.
  if (job.status === "completed" || interrupcao.fluxo || parouNoMeio) {
    const respostaDoMax = job.status === "completed" ? String((job.response as any)?.text ?? "") : "";
    // o aviso do turno que caiu no meio vai no topo, também sobre o cartão ou a lista que ficaram
    const aviso = parouNoMeio ? avisoDoTurnoInterrompido(job.error_code) : "";
    // (Fase 3, P6) a carona da agenda, pelas OS que as ferramentas do turno tocaram (o erp-mcp guardou no job)
    const comAgenda = appUser.role === "admin" && job.status === "completed"
      ? await comCarona(admin, appUser.id, osDoJob(job.metadata), respostaDoMax, interrupcao, { canal: "whatsapp" })
      : respostaDoMax;
    // Retorno F2 (P11): a da agenda tem prioridade; só sem ela, a carona do retorno.
    const doRetornoNoMax = appUser.role === "admin" && job.status === "completed" && comAgenda === respostaDoMax
      ? await caronaDoRetorno(admin, appUser.id, interrupcao)
      : null;
    const resposta = doRetornoNoMax ? juntarCarona(comAgenda, doRetornoNoMax) : comAgenda;
    // Conferido pelo sistema (29/10/2026): as falhas das gravações diretas do job, pela auditoria com turno = job.
    const conferido = reciboDasGravacoes(await falhasDaAuditoria(admin, sessionId, jobId));
    await gravarTurnoDoMax(admin, sessionId, texto, [aviso, resposta, conferido].filter(Boolean).join("\n\n"), job, "whatsapp");
    // fluxo (11/10/2026): a frase curta do Max fica só no histórico; a mensagem ao dono é a do fluxo.
    const { replyText, metadata: novo } = respostaDoTurnoNoWhatsApp(
      { proposal: interrupcao.proposal, options: interrupcao.options, fluxo: interrupcao.fluxo, texto: resposta, conferido, aviso },
      metadata,
      await pendenciaQueSegueEsperando(admin, metadata),
      // Confirmação pela origem (seguimento de 081e31dd): o job é do dono, com a chave ligada? Só o rodapé do cartão.
      textoSemPinParaODono(settings, await pedidoDoDonoNoWhatsApp(admin, settings, { userId: appUser.id, telefone: phoneNormalized })),
    );
    const avisoDeSubstituicao = await cancelarPendenciaSubstituida(admin, metadata, novo, appUser.id);
    await admin.from("ai_operator_sessions").update({ metadata: novo, last_activity_at: new Date().toISOString() }).eq("id", sessionId);
    // Registro único (F2): o mesmo do turno pelo OpenRouter.
    await enviarComRegistro(
      admin, phoneNormalized, replyText + avisoDeSubstituicao,
      registroDoTurno(metadata, novo, sessionId, interrupcao.proposal?.title ?? interrupcao.options?.question ?? null),
      { ligada: conversaDosComprovantesLigada(settings) },
    );
    // C4: o rastro da entrega, depois do envio e no fundo. Liga-se à mensagem pelo job: a rota "modelo_max" da chegada
    // guarda o mesmo job_id. O detalhe é rótulo (resposta, cartao, lista, fluxo ou interrompido:<código>).
    noFundoDaRota(registrarRota(admin, {
      sessionId, mensagemId: null, canal: "whatsapp", camada: "entrega", jobId,
      detalhe: detalheDaEntrega({ interrompido: Boolean(parouNoMeio), codigo: job.error_code ?? job.status, interrupcao }),
    }));
    return jr({ ok: true, entregue: "claude_max" });
  }

  console.warn(`[ai-agent][max] turno ${jobId} não veio do Max (${job.error_code ?? job.status}); ${reservaLigada(settings) ? "refazendo pelo OpenRouter" : "avisando o usuário"}`);
  // C2 (pacote 1, 24/11/2026): a causa em frase (login, limite, PC sem sinal, prazo…), no lugar do código cru. O erro do
  // job só escolhe a frase; o estado do PC é lido aqui, uma vez, e serve aos dois caminhos abaixo.
  const causa = await lerCausaDaFalha(admin, { job });
  if (!reservaLigada(settings) || !texto) {
    await registrarFalhaDoAssistente(admin, { onde: "max_sem_reserva", mensagem: `Turno do Claude Max sem resposta e sem reserva: ${job.error_code ?? job.status}` });
    const avisoDaCausa = textoDaFalhaParaODono(causa);
    // O aviso entra na conversa antes de sair: o turno seguinte sabe que este falhou (até 24/11 ele não entrava).
    if (texto) await gravarTurnoDoMax(admin, sessionId, texto, avisoDaCausa, job, "whatsapp");
    await queueWhatsAppReply(admin, phoneNormalized, avisoDaCausa);
    // C4: a entrega foi o aviso da causa (aviso:<código da causa>)
    noFundoDaRota(registrarRota(admin, {
      sessionId, mensagemId: null, canal: "whatsapp", camada: "entrega", jobId, detalhe: detalheComCodigo("aviso", causa.codigo),
    }));
    return jr({ ok: true, entregue: "aviso", causa: causa.codigo });
  }
  // Só aviso: a reserva ainda pode responder. Se ela falhar também, o turno abaixo registra a falha.
  await logEdgeError(admin, { context: "ai-agent", action: "max_falhou", level: "warn", message: `Turno do Claude Max falhou (${job.error_code ?? job.status}); refazendo pelo OpenRouter` });
  const adminDoTurno = clienteServicoComAtor(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, appUser.id, "assistente_whatsapp");
  // Confirmação pela origem (08/12/2026): o turno refeito é o mesmo pedido; o do vigia (🤖) é automação.
  const pedidoDoDono = await pedidoDoDonoNoWhatsApp(admin, settings, {
    userId: appUser.id, telefone: phoneNormalized, automacao: texto.trimStart().startsWith(MARCA_DO_VIGIA),
  });
  const toolCtx = { sb: adminDoTurno, admin: adminDoTurno, userId: appUser.id, userRole: (appUser.role as Role) || "unknown", jwt: "", appOrigin: settings.app_public_url || "", settings, sessaoId: sessionId, sessaoAmarrada: metadata.retorno_amarrada === true, casoAmarrado: casoAmarradoDaSessao(sessionRow), ...(pedidoDoDono ? { pedidoDoDono } : {}) };
  const daReserva = await turnoDoModeloNoWhatsApp({
    admin, sessionId, phoneNormalized, appUser, settings, toolCtx, metadata, effectiveText: texto, permitirMax: false,
    causaDoMax: causa,
  });
  // C4: quem respondeu a este pedido foi o turno refeito
  noFundoDaRota(registrarRota(admin, { sessionId, mensagemId: null, canal: "whatsapp", camada: "entrega", jobId, detalhe: "reserva" }));
  return daReserva;
}


/** Grava o turno do Max (pergunta e resposta) na conversa, com o modelo e o uso informados. */
async function gravarTurnoDoMax(admin: any, sessionId: string, pergunta: string, resposta: string, job: Record<string, any>, source: "whatsapp" | "web") {
  const usage = (job.usage ?? {}) as Record<string, any>;
  try {
    await admin.from("ai_operator_messages").insert([
      { session_id: sessionId, role: "user", content: pergunta, source },
      {
        session_id: sessionId,
        role: "assistant",
        content: resposta || null,
        source,
        tokens_in: usage.input_tokens ?? null,
        tokens_out: usage.output_tokens ?? null,
        cache_read_tokens: usage.cache_read_input_tokens ?? null,
        cache_creation_tokens: usage.cache_creation_input_tokens ?? null,
        // Assinatura, não OpenRouter: sem generation_id, para o ai-cost-reconcile não procurar
        // um custo que não existe; o modelo diz de onde veio.
        openrouter_generation_id: null,
        model: `claude-max/${job.model_used ?? "desconhecido"}`,
      },
    ]);
    await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", sessionId);
  } catch (persistErr) {
    console.error("[ai-agent][max] falha ao gravar o turno:", persistErr);
  }
}

/**
 * Entrega de um turno do painel que a tela deixou de esperar (passou do tempo da edge): grava a
 * resposta na conversa — a tela mostra ao reabrir. Se falhou, deixa o aviso. Se a própria edge já
 * entregou (ou seguiu pelo OpenRouter), ai_job_marcar_entregue barra a duplicata.
 */
async function handleEntregaDoPainel(admin: any, job: Record<string, any>): Promise<Response> {
  if (!["completed", "failed", "cancelled"].includes(job.status)) return jr({ error: "O job ainda não terminou" }, 409);
  const meta = (job.metadata ?? {}) as Record<string, any>;
  // Sem a marca, a tela ainda está esperando e a própria edge entrega.
  if (meta.painel_tarde !== true) return jr({ ok: true, painel_esperando: true });
  const { data: primeiraVez } = await admin.rpc("ai_job_marcar_entregue", { p_job_id: job.id });
  if (primeiraVez !== true) return jr({ ok: true, ja_entregue: true });
  const input = (job.input ?? {}) as Record<string, any>;
  const sessionId = String(meta.session_id || input.sessao || "");
  if (!sessionId) return jr({ error: "Turno sem sessão" }, 422);
  // Aprovação em lote (29/10/2026): a entrega tardia também confere as gravações diretas, e o job que caiu DEPOIS de
  // gravar ou criar pendência não manda "peça de novo" (o pedido refeito duplicaria o que já entrou).
  const conferido = reciboDasGravacoes(await falhasDaAuditoria(admin, sessionId, String(job.id)));
  const deixouTrabalho = job.status !== "completed" &&
    (jobDeixouTrabalho(meta) || await trabalhoNaAuditoria(admin, sessionId, String(job.id)));
  const esperando = (meta.interrupcao as Record<string, any> | undefined)?.proposal?.title;
  const resposta = job.status === "completed"
    ? String(job.response?.text ?? "")
    : deixouTrabalho
    ? `${avisoDoTurnoInterrompido(job.error_code)}${esperando ? `\n\nFicou esperando o seu sim, no sino de aprovações: *${esperando}*.` : ""}`
    : `⚠️ Não consegui terminar este pedido pelo Claude Max (${job.error_code ?? job.status}). Peça de novo.`;
  await gravarTurnoDoMax(admin, sessionId, String(input.texto || ""), [resposta, conferido].filter(Boolean).join("\n\n"), job, "web");
  return jr({ ok: true, entregue: "painel" });
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

type TurnoDoPainel = Parameters<typeof turnoDoPainelPeloMax>[0];

/** C2 (pacote 1, 24/11/2026): a tela recebe a causa em frase e o aviso entra na conversa. Nada vai ao OpenRouter. */
async function avisarNoPainelQueOMaxNaoAtende(p: TurnoDoPainel, causa: CausaDaFalha, job: Record<string, any> = {}): Promise<Response> {
  const aviso = textoDaFalhaParaODono(causa);
  await gravarTurnoDoMax(p.admin, p.loopParams.sessionId, p.texto, aviso, job, "web");
  return jr({ message: { role: "assistant", content: aviso }, tool_events: [], session_id: p.loopParams.sessionId });
}

/**
 * C2: o Max não pôde atender ANTES de existir pedido e a reserva está desligada. Até 24/11 este turno seguia pelo
 * OpenRouter e, falhando lá, contava como turno_painel; continua contando igual, agora com a causa no registro.
 */
async function semOMaxESemReservaNoPainel(p: TurnoDoPainel, causa: CausaDaFalha, erro?: unknown): Promise<Response> {
  await registrarFalhaDoAssistente(p.admin, { onde: "turno_painel", mensagem: `Turno do painel sem resposta: Claude Max fora e sem reserva: ${rotuloDaCausaNoLog(causa)}`, erro });
  return await avisarNoPainelQueOMaxNaoAtende(p, causa);
}

/**
 * Chat do painel pelo Claude Max (03/10/2026): com ai_provedor_painel = 'claude_max' (só o assinante) e
 * o gateway no ar, enfileira e ESPERA o job aqui — a tela recebe a mesma resposta de sempre (texto,
 * card de confirmação ou opções). null = siga pelo OpenRouter nesta mesma requisição (gateway não
 * pegou em 20 s, falhou, ou o Max está desligado). Passou de ~110 s: marca o job "painel_tarde",
 * devolve "ainda trabalhando" e o gatilho de entrega grava a resposta na conversa quando ficar pronta.
 * C2 (24/11/2026): com a reserva desligada (ai_whatsapp_max_reserva = 'off', que vale para os dois
 * canais), o Max que não atende nunca devolve null: a tela recebe a causa dita.
 * S5 (24/11/2026): o assinante é a pessoa de ai_max_assinantes, não o cargo; quem não é, com a reserva
 * desligada, recebe a frase do titular em vez de null.
 */
async function turnoDoPainelPeloMax(p: {
  admin: any;
  userId: string;
  userRole: string;
  settings: Record<string, string>;
  loopParams: Parameters<typeof runAgentLoop>[0];
  texto: string;
}): Promise<Response | null> {
  // S5: quem não é o titular da assinatura e está sem reserva lê a frase do titular na tela. Nada vai ao OpenRouter.
  if (naoAssinanteSemReserva(p.settings, p.userRole, "panel", p.userId)) {
    const aviso = await fraseParaQuemNaoEOTitular(p.admin, "panel", p.userId);
    return jr({ message: { role: "assistant", content: aviso }, tool_events: [], session_id: p.loopParams.sessionId });
  }
  if (provedorDoTurno(p.settings, p.userRole, "panel", p.userId) !== "claude_max") return null;
  if (!(await maxDisponivel(p.admin))) {
    // C2: reserva desligada = a tela recebe a causa lida do estado do PC. Nada vai ao OpenRouter.
    if (!reservaLigada(p.settings)) {
      console.log("[ai-agent][painel] Claude Max fora do ar e a reserva está desligada; avisando na tela");
      return await semOMaxESemReservaNoPainel(p, await lerCausaDaFalha(p.admin));
    }
    console.log("[ai-agent][painel] Claude Max fora do ar; turno pelo OpenRouter");
    return null;
  }
  const inicio = Date.now();
  let jobId: string;
  try {
    jobId = await enfileirarTurnoNoMax(p.admin, {
      sessionId: p.loopParams.sessionId,
      appUserId: p.userId,
      phone: "",
      modelo: modeloDoMax(p.settings, "panel"),
      system: p.loopParams.system,
      messages: p.loopParams.messages,
      ferramentas: await prepararFerramentasDoTurno(p.loopParams),
      texto: p.texto,
      canal: "panel",
    });
  } catch (e) {
    // C2: reserva desligada = a tela recebe a causa. Nada vai ao OpenRouter.
    if (!reservaLigada(p.settings)) {
      console.error("[ai-agent][painel] não consegui enfileirar no Claude Max e a reserva está desligada; avisando na tela:", e);
      return await semOMaxESemReservaNoPainel(p, await lerCausaDaFalha(p.admin, { motivo: "enfileirar" }), e);
    }
    console.error("[ai-agent][painel] não consegui enfileirar no Claude Max; turno pelo OpenRouter:", e);
    return null;
  }

  for (;;) {
    await dormir(1000);
    const { data: job } = await p.admin
      .from("ai_jobs")
      .select("id, status, started_at, error_code, error, timeout_seconds, response, metadata, model_used, usage")
      .eq("id", jobId)
      .maybeSingle();
    const d = desfechoDoPainel(job, Date.now() - inicio);
    if (d.tipo === "esperar") continue;

    if (d.tipo === "reserva") {
      // O gateway não pode pegar depois: cancela o pendente. Se ele pegou neste instante (nenhuma
      // linha cancelada), continua esperando — nunca os dois respondendo o mesmo turno.
      if (job?.status === "pending") {
        const { data: cancelado } = await p.admin.from("ai_jobs")
          .update({ status: "cancelled", completed_at: new Date().toISOString(), error_code: "cancelled", error: "O painel seguiu sem o Claude Max." })
          .eq("id", jobId).eq("status", "pending")
          .select("id");
        if (!cancelado?.length) continue;
      } else if (job && (jobDeixouTrabalho((job as any).metadata) || await trabalhoNaAuditoria(p.admin, p.loopParams.sessionId, jobId))) {
        // Guarda da reserva (aprovação em lote, 29/10/2026): o Max caiu depois de gravar algo ou criar pendência —
        // refazer pelo OpenRouter repetiria tudo. A tela recebe o aviso, o conferido e o cartão que ficou.
        await p.admin.rpc("ai_job_marcar_entregue", { p_job_id: jobId });
        const interrompido = ((job as any).metadata?.interrupcao ?? {}) as Record<string, any>;
        const aviso = avisoDoTurnoInterrompido((job as any).error_code);
        const conferido = reciboDasGravacoes(await falhasDaAuditoria(p.admin, p.loopParams.sessionId, jobId));
        const avisoEConferido = [aviso, conferido].filter(Boolean).join("\n\n");
        await gravarTurnoDoMax(p.admin, p.loopParams.sessionId, p.texto, avisoEConferido, job as any, "web");
        const message = { role: "assistant", content: avisoEConferido };
        // o cartão ou a lista que o Max deixou ainda chegam à tela, com o aviso em cima
        if (interrompido.proposal) return jr({ message, proposal: interrompido.proposal, tool_events: [], session_id: p.loopParams.sessionId });
        if (interrompido.options) return jr({ message, options: interrompido.options, tool_events: [], session_id: p.loopParams.sessionId });
        return jr({ message, tool_events: [], session_id: p.loopParams.sessionId });
      }
      await p.admin.rpc("ai_job_marcar_entregue", { p_job_id: jobId });
      if (!reservaLigada(p.settings)) {
        // C2: a causa em frase, no lugar do motivo cru. O pedido que ninguém pegou em 20 s (cancelado logo acima) é
        // prazo vencido na fila: o estado do PC diz se foi o PC sem sinal, o Claude em pausa ou o PC ocupado.
        const jobDaCausa = job?.status === "pending" ? { ...job, error_code: "deadline_exceeded" } : job;
        console.warn(`[ai-agent][painel] turno ${jobId} sem resposta do Max (${d.motivo}) e a reserva está desligada; avisando na tela`);
        return await avisarNoPainelQueOMaxNaoAtende(p, await lerCausaDaFalha(p.admin, { job: jobDaCausa }), job ?? {});
      }
      console.warn(`[ai-agent][painel] turno ${jobId} vai pelo OpenRouter: ${d.motivo}`);
      return null;
    }

    if (d.tipo === "tarde") {
      // Só desiste se o job ainda não terminou; se terminou agora, a próxima volta entrega.
      const { data: desistiu } = await p.admin.rpc("ai_job_painel_desistir", { p_job_id: jobId });
      if (desistiu !== true) continue;
      return jr({
        message: { role: "assistant", content: "⏳ Ainda estou trabalhando nisso pelo Claude Max. A resposta vai aparecer nesta conversa quando ficar pronta — reabra em instantes." },
        tool_events: [],
        session_id: p.loopParams.sessionId,
      });
    }

    // pronto
    const interrupcao = ((job as any).metadata?.interrupcao ?? {}) as Record<string, any>;
    // (Fase 3, P6) a carona da agenda, pelas OS que as ferramentas do turno tocaram (o erp-mcp guardou no job)
    const respostaDoMax = String((job as any).response?.text ?? "");
    const resposta = p.userRole === "admin"
      ? await comCarona(p.admin, p.userId, osDoJob((job as any).metadata), respostaDoMax, interrupcao, { canal: "painel" })
      : respostaDoMax;
    // Conferido pelo sistema (29/10/2026): as falhas das gravações diretas do job, pela auditoria com turno = job.
    const conferido = reciboDasGravacoes(await falhasDaAuditoria(p.admin, p.loopParams.sessionId, jobId));
    const comConferido = [resposta, conferido].filter(Boolean).join("\n\n");
    const { data: primeiraVez } = await p.admin.rpc("ai_job_marcar_entregue", { p_job_id: jobId });
    if (primeiraVez === true) await gravarTurnoDoMax(p.admin, p.loopParams.sessionId, p.texto, comConferido, job as any, "web");
    const message = { role: "assistant", content: comConferido };
    if (interrupcao.proposal) {
      // A frase do assistente acima do cartão, com a linha fixa (29/10/2026): antes a tela só desenhava o cartão.
      const acima = [textoAcimaDoCartao(resposta, 2000), conferido].filter(Boolean).join("\n\n");
      return jr({ message: { role: "assistant", content: acima }, proposal: interrupcao.proposal, tool_events: [], session_id: p.loopParams.sessionId });
    }
    // com a lista, a tela mostra só o "Conferido pelo sistema", como o WhatsApp
    if (interrupcao.options) {
      return jr({ message: { role: "assistant", content: conferido }, options: interrupcao.options, tool_events: [], session_id: p.loopParams.sessionId });
    }
    return jr({ message, tool_events: [], session_id: p.loopParams.sessionId });
  }
}

/** A exceção que subiu até o handler. Sem o `admin` do turno, e nunca lança: o log não pode trocar o 500 por outro erro. */
async function registrarFalhaDoHandler(e: unknown): Promise<void> {
  try {
    const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await registrarFalhaDoAssistente(admin, { onde: "handler", mensagem: `Falha geral do ai-agent: ${(e as Error)?.message ?? "erro desconhecido"}`, erro: e });
  } catch {
    /* silencioso de propósito */
  }
}

// ---------------- HANDLER ----------------
servirComCors(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (!Deno.env.get("OPENROUTER_API_KEY")) return jr({ error: "OPENROUTER_API_KEY não configurada no Supabase" }, 500);

    // Entrega de turno do Claude Max: chamada pelo gatilho de ai_jobs (pg_net) com o segredo do cron.
    if (req.headers.get("x-cron-secret")) {
      const negado = verificarCronSecret(req, corsHeaders, "ai-agent");
      if (negado) return negado;
      const corpo = await req.json().catch(() => ({}));
      if (corpo?.type === "entregar_turno_max") return await handleEntregaDoMax(corpo);
      return jr({ error: "Tipo desconhecido" }, 400);
    }

    const internalSecret = req.headers.get("x-internal-secret");
    if (internalSecret) return await handleWhatsAppTurn(req, internalSecret);

    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) return jr({ error: "Não autenticado" }, 401);

    // x-mf-origem: o histórico de documentos separa o que o assistente gravou do que a tela gravou (o autor é o JWT).
    const sb = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: `Bearer ${jwt}`, ...cabecalhosDoHistorico(null, "assistente_painel") } },
    });
    const { data: userData, error: userErr } = await sb.auth.getUser(jwt);
    if (userErr || !userData?.user?.id) return jr({ error: "Não autenticado" }, 401);
    const userId = userData.user.id;

    const { data: userProfile } = await sb.from("app_users").select("role, full_name").eq("id", userId).maybeSingle();
    const userRole = userProfile?.role || "unknown";
    const userName = userProfile?.full_name || "Usuário";

    // Algumas ferramentas gravam pelo service-role mesmo no painel (cancelar, reabrir...): o client leva quem pediu
    // ao histórico de documentos.
    const admin = clienteServicoComAtor(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, userId, "assistente_painel");

    // ---- Carrega TODAS as configuracoes do sistema uma unica vez ----
    const { data: settingsRows } = await admin.from("app_settings").select("key, value");
    const settings: Record<string, string> = {};
    (settingsRows || []).forEach((r: any) => {
      if (r.key) settings[r.key] = String(r.value ?? "");
    });
    // a alíquota do imposto do prompt é a do botão da tela (os_aliquota_do_imposto), não app_settings.iss_rate_pct
    await juntarAliquotaDoImposto(admin, settings);

    const body = await req.json().catch(() => ({}));
    const incoming: ChatMessage[] = Array.isArray(body.messages) ? body.messages : [];
    const context = body.context || {};
    const isSalesCopy = body.is_sales_copy === true;
    const requestedSessionId: string | undefined = typeof body.session_id === "string" ? body.session_id : undefined;

    // Tipo que esta versão não conhece (29/10/2026): recusa em vez de cair num turno do modelo — uma tela mais nova que a
    // edge (ex.: decidir um pedido inteiro) faria o modelo receber o histórico sem pergunta e repetir o último pedido.
    if (typeof body.type === "string" && body.type !== "load_history" && body.type !== "confirm_action") {
      return jr({ error: "Tipo de pedido desconhecido para o assistente." }, 400);
    }

    // ---------- Carregar histórico (Fase 2) — usado pelo widget ao reabrir, sem chamar o LLM ----------
    if (body.type === "load_history") {
      if (!requestedSessionId) return jr({ error: "session_id obrigatório" }, 400);
      const { data: sess } = await admin.from("ai_operator_sessions").select("id, owner_user_id").eq("id", requestedSessionId).maybeSingle();
      if (!sess || (sess.owner_user_id && sess.owner_user_id !== userId && userRole !== "admin")) {
        return jr({ session_id: null, messages: [] });
      }
      // A tela mostrava só o COMEÇO de conversas longas, pelo mesmo motivo do turno do LLM.
      const rows = await carregarJanela(admin, requestedSessionId);
      return jr({ session_id: requestedSessionId, messages: rows.map(rowToChatMessage) });
    }

    // ---------- Confirmação determinística de pendência (Fase 3) — SEM chamada de LLM ----------
    if (body.type === "confirm_action") {
      const pendingActionId: string | undefined = body.pending_action_id;
      const decision: string | undefined = body.decision;
      if (!pendingActionId || (decision !== "approve" && decision !== "reject")) {
        return jr({ error: "pending_action_id e decision ('approve'|'reject') são obrigatórios" }, 400);
      }
      // Sinal de aprendizado (diff-capture): correção/motivo que o usuário digitou no card ao
      // aprovar-com-ajuste ou rejeitar. Fica na auditoria para a auto-revisão/constituição depois.
      const userNote = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";

      const { data: pending, error: pendingErr } = await admin
        .from("ai_operator_pending_actions")
        .select("*")
        .eq("id", pendingActionId)
        .maybeSingle();
      if (pendingErr || !pending) return jr({ error: "Pendência não encontrada" }, 404);
      if (pending.status !== "pending") {
        // 29/10/2026: o desfecho real, em português ("já foi rejected" saía em inglês); `resultado` deixa o cartão e o
        // sino mostrarem o status de verdade.
        return jr({ error: textoDoDesfecho(pending), resultado: pending.status }, 409);
      }
      const isOwner = pending.requested_by_user_id === userId;
      if (!isOwner && userRole !== "admin") return jr({ error: "Sem permissão para decidir esta pendência." }, 403);

      const appOriginConfirm = req.headers.get("origin") || req.headers.get("referer")?.replace(/\/$/, "") || "";

      if (decision === "reject") {
        await admin
          .from("ai_operator_pending_actions")
          .update({ status: "rejected", rejected_by_user_id: userId, rejected_at: new Date().toISOString() })
          .eq("id", pendingActionId);
        await admin.from("ai_operator_audit").insert({
          session_id: pending.session_id,
          pending_action_id: pendingActionId,
          actor_user_id: userId,
          actor_kind: "user",
          event_type: `reject:${pending.action_name}`,
          // O comentário do dono é aprendizado, mas a categoria fica a da AÇÃO: 'learning' não existe no
          // CHECK de ai_operator_audit e fazia este insert falhar calado (achado de 03/10/2026).
          event_category: "security",
          payload: { args: pending.payload, user_note: userNote || null, ...(userNote ? { aprendizado: true } : {}) },
        });
        const restantesRej = await quantasPendenciasAbertas(admin, pending.session_id, { id: pendingActionId, created_at: pending.created_at });
        const rejectMsg = restantesRej > 0
          ? `❌ Ação rejeitada: ${pending.title}. ${restantesRej === 1 ? "Falta 1 ação" : `Faltam ${restantesRej} ações`} deste mesmo pedido — segue a próxima.`
          : `❌ Ação rejeitada: ${pending.title}.`;
        if (pending.session_id) {
          await admin.from("ai_operator_messages").insert({ session_id: pending.session_id, role: "assistant", content: rejectMsg, source: "web" });
          await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", pending.session_id);
        }
        const proximaRej = await proximaPendenciaDaSessao(admin, pending.session_id, { id: pendingActionId, created_at: pending.created_at });
        return jr({
          message: { role: "assistant", content: rejectMsg },
          tool_events: [],
          session_id: pending.session_id,
          resultado: "rejected",
          ...(proximaRej ? { proposal: proximaRej } : {}),
        });
      }

      // decision === "approve": executa o payload GRAVADO, sem passar pelo LLM de novo.
      // Transição em dois passos (pending -> approved -> executed) com trava — o trigger
      // ai_op_protect_pending_action rejeita pending -> executed direto.
      const { locked, execError, execResult } = await approveAndExecutePendingAction(
        admin,
        { sb, admin, userId, userRole: userRole as Role, jwt, appOrigin: appOriginConfirm, settings, canal: "panel" as const },
        pending,
        userId,
      );
      if (!locked) return jr({ error: "Esta pendência já foi processada." }, 409);

      await admin.from("ai_operator_audit").insert({
        session_id: pending.session_id,
        pending_action_id: pendingActionId,
        actor_user_id: userId,
        actor_kind: "user",
        event_type: `approve_execute:${pending.action_name}`,
        event_category: "data", // ver a recusa acima: 'learning' estava fora do CHECK
        payload: { args: pending.payload, risk: pending.risk_level, user_note: userNote || null, ...(userNote ? { aprendizado: true } : {}), result_summary: JSON.stringify(execResult ?? null).slice(0, 500) },
      });

      const executedAt = new Date().toISOString();
      // "Executado" sem ressalva era falso quando o turno pedira várias ações: o dono lia a
      // confirmação de UMA e supunha que as seis tinham passado (NOVO-agente-08).
      const restantes = await quantasPendenciasAbertas(admin, pending.session_id, { id: pendingActionId, created_at: pending.created_at });
      const sufixoFila = restantes > 0
        ? ` ${restantes === 1 ? "Falta 1 ação" : `Faltam ${restantes} ações`} deste mesmo pedido — segue a próxima.`
        : "";
      // Erro técnico cru não vai ao dono (15/10/2026): fica no log e em ai_operator_pending_actions.result.
      if (execError && erroParaODono(execError) !== execError) console.warn(`[ai-agent][painel] ${pending.action_name} falhou (cru):`, execError);
      const execMsg = execError
        ? `⚠️ ${pending.title} — falhou: ${erroParaODono(execError)}${sufixoFila}`
        : `${textoDoSim(pending.title, execResult)}${sufixoFila}`;
      // Continuidade: injeta uma mensagem assistant simples no histórico (não um tool_result
      // sintético — o tool_result do momento da interceptação já foi persistido no turno
      // original; inventar outro sem um tool_use pareado quebraria a reconstrução do
      // histórico nativo da Anthropic no próximo turno).
      if (pending.session_id) {
        await admin.from("ai_operator_messages").insert({ session_id: pending.session_id, role: "assistant", content: execMsg, source: "web" });
        await admin.from("ai_operator_sessions").update({ last_activity_at: executedAt }).eq("id", pending.session_id);
      }

      const proxima = await proximaPendenciaDaSessao(admin, pending.session_id, { id: pendingActionId, created_at: pending.created_at });
      return jr({
        message: { role: "assistant", content: execMsg },
        tool_events: [{ name: pending.action_name, args: pending.payload, result: execResult }],
        session_id: pending.session_id,
        // 29/10/2026: o desfecho de verdade. O cartão dizia "✅ Ação executada com sucesso" sempre que o HTTP dava certo, e
        // o sino "Ação confirmada e executada" — também quando a ação tinha falhado.
        resultado: execError ? "failed" : "executed",
        // A fila anda sozinha: a tela recebe a próxima proposta e mostra o card de novo.
        ...(proxima ? { proposal: proxima } : {}),
      });
    }

    // ---------- MODO SALES COPY (sem tools, foco em copy persuasiva para WhatsApp) ----------
    if (isSalesCopy) {
      try {
        const result = await callClaude({
          model: MODEL_LITE,
          system: [{ type: "text", text: SALES_COPY_PROMPT }],
          messages: toAnthropicMessages(podarHistoricoParaLLM(incoming)),
          maxTokens: 1024,
        });
        const content = result.content
          .filter((b): b is { type: "text"; text: string } => b.type === "text")
          .map((b) => b.text)
          .join("");
        return jr({ message: { role: "assistant", content }, tool_events: [] });
      } catch (e: any) {
        const status = e instanceof ClaudeApiError ? e.status : 500;
        console.error("AI gateway sales error:", e);
        return jr({ error: e?.message || "Erro no gateway de IA" }, status);
      }
    }

    const appOrigin = req.headers.get("origin") || req.headers.get("referer")?.replace(/\/$/, "") || "";

    // ---- Resolve a sessão (Fase 2): cria uma nova se ausente/inválida/de outro usuário ----
    let sessionId = requestedSessionId;
    let seedMessages: ChatMessage[] = [];
    let alreadyPersistedCount = 0; // em "unidades nativas" Anthropic (após toAnthropicMessages)

    if (sessionId) {
      const { data: sess } = await admin.from("ai_operator_sessions").select("id, owner_user_id").eq("id", sessionId).maybeSingle();
      if (!sess || (sess.owner_user_id && sess.owner_user_id !== userId && userRole !== "admin")) {
        sessionId = undefined; // sessão inválida ou de outro usuário -> cria uma nova abaixo
      }
    }

    if (!sessionId) {
      const { data: newSession, error: sessErr } = await admin
        .from("ai_operator_sessions")
        .insert({ channel: "web", owner_user_id: userId, status: "open" })
        .select("id")
        .single();
      if (sessErr || !newSession) return jr({ error: `Falha ao criar sessão: ${sessErr?.message || "erro desconhecido"}` }, 500);
      sessionId = newSession.id;
    } else {
      const rows = marcarResultadosAnteriores(await carregarJanela(admin, sessionId));
      seedMessages = rows.map(rowToChatMessage);
      alreadyPersistedCount = toAnthropicMessages(seedMessages).length;
    }
    // Neste ponto sessionId sempre está definido (criado ou validado acima).
    const resolvedSessionId: string = sessionId!;

    // Sessão já tinha histórico no banco -> banco é autoritativo, só a última mensagem
    // de usuário do payload é o input novo deste turno. Sessão nova (ou sem linhas
    // persistidas ainda) -> usa o array inteiro que o frontend mandou, como na Fase 1.
    const newUserMsg = alreadyPersistedCount > 0 ? [...incoming].reverse().find((m) => m.role === "user") : undefined;
    const historyMessages: ChatMessage[] = alreadyPersistedCount > 0 ? (newUserMsg ? [...seedMessages, newUserMsg] : seedMessages) : incoming;

    // ---- Camada determinística (custo $0): palavras da agenda de produção no painel (Fase 1, P6, 24/10/2026) ----
    // A mesma camada do WhatsApp (_shared/agenda/executar.ts), só para o administrador e só com
    // agenda_config.modo_leitura ligada. É por aqui que o *grava* do painel grava o rascunho que as ferramentas
    // montaram (o modelo não tem ferramenta para gravar). Lê só o texto NOVO deste turno (a mensagem do dono que
    // acabou de chegar), nunca uma do histórico. Pelo JWT do dono: o banco confere o login.
    const textoNovoDoTurno = ((): string | null => {
      const m = alreadyPersistedCount > 0 ? newUserMsg : incoming[incoming.length - 1];
      return m && m.role === "user" && typeof m.content === "string" ? m.content : null;
    })();
    const doAgendaNoPainel = textoNovoDoTurno !== null
      ? await camadaDaAgenda(textoNovoDoTurno, {
        ehDoDono: () => userRole === "admin",
        modo: () => modoDaLeituraNoBanco(admin),
        modosDaFase2: () => modosDaAgendaNoBanco(admin),
        modoDaDiaria: () => modoDaDiariaNoBanco(admin),
        modoDoCliente: () => modoDoClienteNoBanco(admin),
        modosDa7g: () => modosDa7gNoBanco(admin),
        executar: (cmd) => executarComandoDaAgenda(sb, cmd, { autor: userId, log: admin, canal: "painel" }),
        rascunhoAberto: () => rascunhoAbertoNoBanco(admin, userId),
      })
      : null;
    if (doAgendaNoPainel) {
      // No histórico como um turno comum (o mesmo que o turno do modelo gravaria: as mensagens novas + a resposta).
      try {
        const novas = alreadyPersistedCount > 0 ? (newUserMsg ? [newUserMsg] : []) : historyMessages;
        const { error: histErr } = await admin.from("ai_operator_messages").insert([
          ...buildMessageRows(resolvedSessionId, novas, [], MODEL_AGENT),
          { session_id: resolvedSessionId, role: "assistant", content: doAgendaNoPainel.texto, source: "web" },
        ]);
        if (histErr) throw histErr;
        await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", resolvedSessionId);
      } catch (persistErr) {
        console.error("[ai-agent] comando da agenda: falha ao gravar o histórico:", persistErr);
      }
      return jr({ message: { role: "assistant", content: doAgendaNoPainel.texto }, tool_events: [], session_id: resolvedSessionId });
    }

    // ---- Notas de memória ativas ----
    // Globais (Fase 2) + as da ENTIDADE em contexto (Fase 3). Só notas 'verified' entram:
    // sugestão pendente não influencia resposta. Tetos separados para o contexto não inchar.
    const { data: memoryRows } = await admin
      .from("ai_operator_memory_notes")
      .select("title, body")
      .eq("scope", "global")
      .eq("verification_status", "verified")
      .order("created_at", { ascending: false })
      .limit(10);
    const memoryNotes = (memoryRows || []).map((r: any) => `${r.title}: ${r.body}`);

    // A tela sabe qual entidade está aberta (context.entityType/entityId) — se for cliente,
    // ativo ou fornecedor, o que já aprendemos sobre ela entra sozinho no contexto.
    const colunaEntidade = colunaDaEntidade(context.entityType);
    // Item 9 (17/12/2026): tela de CLIENTE com memoria_cliente 'on' e cargo que vê o resumo → o resumo (e as notas
    // aprovadas que chegaram depois dele) no lugar das notas soltas. null = o caminho de antes.
    const doResumo = context.entityType === "client" && context.entityId
      ? await linhasDoClienteNoContexto(admin, context.entityId, settings, userRole)
      : null;
    if (doResumo) {
      memoryNotes.push(...doResumo);
    } else if (colunaEntidade && context.entityId) {
      try {
        const { data: entRows } = await admin
          .from("ai_operator_memory_notes")
          .select("title, body")
          .eq(colunaEntidade, context.entityId)
          .eq("verification_status", STATUS_INJETAVEL)
          .order("created_at", { ascending: false })
          .limit(8);
        for (const r of (entRows as any[]) || []) memoryNotes.push(`${r.title}: ${r.body}`);
      } catch (_e) {
        // Memória é enriquecimento — nunca derruba o turno.
      }
    }

    const system = buildSystemBlocks(settings, {
      userName,
      userRole,
      route: context.route,
      entityType: context.entityType,
      entityId: context.entityId,
      memoryNotes,
    });

    // Filtra a lista de tools pelo cargo ANTES do modelo ver — technician não recebe
    // tools financeiras/compras/preço. Defesa em profundidade real fica em cada
    // execute() (blockTechnician), necessária pro canal WhatsApp futuro.
    const ultimoTextoUsuario = ((): string => {
      const m = [...historyMessages].reverse().find((x) => x.role === "user");
      return typeof (m as { content?: unknown } | undefined)?.content === "string" ? (m as { content: string }).content : "";
    })();
    const toolsForRole = aplicarRoteadorDeIntencao(
      allTools.filter((t) => !t.roles || t.roles.includes(userRole as Role)),
      ultimoTextoUsuario,
      settings,
    );

    // Confirmação pela origem (08/12/2026): logado como o dono (só com a chave ligada).
    const pedidoDoDonoNoApp = await pedidoDoDonoNoPainel(admin, settings, userId);
    const loopParams = {
      system,
      messages: toAnthropicMessages(podarHistoricoParaLLM(historyMessages)),
      tools: toolsForRole,
      toolCtx: {
        sb, admin, userId, userRole: userRole as Role, jwt, appOrigin, settings, canal: "panel" as const, sessaoId: resolvedSessionId,
        ...(pedidoDoDonoNoApp ? { pedidoDoDono: pedidoDoDonoNoApp } : {}),
      },
      sessionId: resolvedSessionId,
      channel: "panel" as const,
      effort: "medium" as const, // painel: trabalho complexo de ERP, tolera mais latência
    };

    // Claude Max (ai_provedor_painel, só o assinante): espera aqui; se não der, segue pelo OpenRouter com o
    // tempo que sobrou da janela da edge.
    const inicioDoTurno = Date.now();
    const peloMax = await turnoDoPainelPeloMax({ admin, userId, userRole, settings, loopParams, texto: ultimoTextoUsuario });
    if (peloMax) return peloMax;

    const result = await runAgentLoop({ ...loopParams, timeBudgetMs: Math.max(25_000, 100_000 - (Date.now() - inicioDoTurno)) });
    // (Fase 3, P6) a carona da agenda: no fim da resposta ao dono sobre UMA OS, no máximo uma pergunta aberta dela
    // (agenda_carona decide; nunca com cartão de sim, opções ou fluxo). Entra também no histórico (aplicarCarona).
    if (userRole === "admin") {
      const carona = await caronaDoTurno(admin, userId, osDoTurno(result.toolEvents), result, { canal: "painel" });
      if (carona) aplicarCarona(result, carona);
    }
    // Conferido pelo sistema (29/10/2026): as gravações diretas do turno que falharam — na conversa e na tela.
    const conferido = reciboDasGravacoes(falhasDosEventos(result.toolEvents));
    if (conferido) anexarAoHistoricoDoTurno(result.messages, conferido);

    // ---- Persiste as mensagens novas deste turno (best-effort — não derruba a resposta) ----
    try {
      const newNativeSlice = result.messages.slice(alreadyPersistedCount);
      const newRows = fromAnthropicMessages(newNativeSlice);
      if (newRows.length > 0) {
        const rowsToInsert = buildMessageRows(resolvedSessionId, newRows, result.usage, MODEL_AGENT);
        await admin.from("ai_operator_messages").insert(rowsToInsert);
      }
      await admin.from("ai_operator_sessions").update({ last_activity_at: new Date().toISOString() }).eq("id", resolvedSessionId);
    } catch (persistErr) {
      console.error("[ai-agent] falha ao persistir mensagens/sessão:", persistErr);
    }

    if (result.error) {
      await registrarFalhaDoAssistente(admin, { onde: "turno_painel", mensagem: `Turno do painel sem resposta: ${result.error}` });
      return jr({ error: [result.error, conferido].filter(Boolean).join("\n\n"), session_id: resolvedSessionId }, result.errorStatus ?? 500);
    }

    if (result.options) {
      return jr({
        // Com a lista, a tela mostra só o "Conferido pelo sistema" (29/10/2026), como o WhatsApp; o texto do modelo segue
        // no histórico (updated_messages).
        message: { role: "assistant", content: conferido },
        options: result.options,
        tool_events: result.toolEvents,
        updated_messages: fromAnthropicMessages(result.messages),
        session_id: resolvedSessionId,
      });
    }

    if (result.proposal) {
      // A frase do assistente acima do cartão, com a linha fixa (29/10/2026): antes a tela só desenhava o cartão.
      const acima = [textoAcimaDoCartao(result.message.content, 2000), conferido].filter(Boolean).join("\n\n");
      return jr({
        message: { role: "assistant", content: acima },
        proposal: result.proposal,
        tool_events: result.toolEvents,
        updated_messages: fromAnthropicMessages(result.messages),
        session_id: resolvedSessionId,
      });
    }

    // Resposta final sem tool calls no último giro — igual ao comportamento original,
    // não inclui updated_messages (o frontend só acrescenta esta mensagem ao seu estado local).
    const final = conferido ? { role: "assistant", content: [result.message.content, conferido].filter(Boolean).join("\n\n") } : result.message;
    return jr({ message: final, tool_events: result.toolEvents, session_id: resolvedSessionId });
  } catch (e: any) {
    console.error("ai-agent error", e);
    await registrarFalhaDoHandler(e);
    return jr({ error: e?.message || "internal error" }, 500);
  }
});

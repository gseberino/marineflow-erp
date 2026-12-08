// Peças determinísticas do canal WhatsApp interno (Fase 4) — tudo aqui roda ANTES do
// LLM (custo $0) ou monta o texto que o LLM não precisa formatar. A orquestração do
// turno completo fica em ai-agent/index.ts (que já tem acesso a runAgentLoop,
// buildSystemBlocks etc.) — este módulo só as partes puras/testáveis isoladamente.
import { conversaDosComprovantesLigada, lerModoDoComprovante } from "../comprovantes/modo.ts";
import { donoDoWhatsApp } from "../whatsapp/dono.ts";
import { mesmoAssunto } from "./assunto.ts";
import { normalizarSimComPin } from "./whatsapp-pin.ts";
import {
  encerrarPerguntasExternas,
  lerEstadoDoTelefone,
  marcarPerguntaEnviada,
  type OrigemDaPergunta,
  registrarPerguntaExternaDetalhada,
  telefoneOcupado,
  textoDoDesempate,
  travaDaConfirmacao,
} from "../whatsapp/pergunta-ativa.ts";

const APPROVE_WORDS = ["sim", "s", "ok", "confirmar", "1"];
const REJECT_WORDS = ["não", "nao", "n", "cancelar", "2"];

// Depois do "não", com o cartão no ponteiro, só isto mantém a recusa: o resto é conversa.
const CORTESIA_DO_NAO = new Set([
  "nao", "n", "não", "cancelar", "cancela", "cancele", "por", "favor", "pf", "pfv", "obrigado", "obrigada", "obg", "valeu", "vlw",
  "agora", "manda", "mande", "mandar", "envia", "envie", "enviar", "pode",
]);

// O que pode vir depois do "sim" sem mudar o pedido ("sim por favor", "sim pode mandar").
// Só afirmação pura: "sim pode seguir", "sim tá certo", "sim isso mesmo" aprovavam antes e seguem
// aprovando. Fica de fora o que junta pedido ("e", "tudo", "também"): "sim e manda" é outra coisa.
const CORTESIA_DO_SIM = new Set([
  ...APPROVE_WORDS, "por", "favor", "pf", "pfv", "pode", "mandar", "manda", "mande", "enviar", "envia", "envie",
  "confirmo", "confirmado", "isso", "claro", "obrigado", "obrigada", "obg", "valeu", "vlw", "beleza", "blz",
  "seguir", "segue", "siga", "fazer", "faz", "faça", "faca", "certo", "correto", "exato", "exatamente", "perfeito",
  "mesmo", "é", "está", "esta", "tá", "ta", "fechado", "combinado", "ótimo", "otimo", "show",
]);

export type ConfirmationReply =
  | { decision: "approve"; pin?: string; textoAMais?: true }
  | { decision: "reject" };

/**
 * Reconhece uma resposta de confirmação/rejeição, com PIN opcional depois da palavra
 * ("sim 4321"). Retorna null se o texto não parece uma confirmação (segue pro LLM).
 *
 * Sim com ajuste junto ("sim mas manda amanhã", "Sim ajuste para 2.000,44") NÃO aprova: até
 * 11/10/2026 só a 1ª palavra contava e o pedido era executado como estava, perdendo o ajuste.
 * Sem PIN, devolve null (o modelo refaz o pedido com o ajuste). Com PIN, marca `textoAMais` —
 * o PIN não pode ir ao modelo, então quem chama responde sem executar. ⚠ "sim," (vírgula colada)
 * já não é palavra de aprovação e segue ao modelo; se um dia a pontuação da 1ª palavra for
 * normalizada, esta conferência da sobra tem de ir junto.
 */
export function parseConfirmationReply(text: string, opcoes?: { naoSoSozinho?: boolean }): ConfirmationReply | null {
  // Retorno F2 (P3.3): com o cartão no ponteiro, "não" só recusa sozinho ou com cortesia. O cartão vive 24 h e chega sem
  // o dono pedir: um "não entendi" que era conversa não pode recusá-lo. As outras pendências foram pedidas segundos antes
  // e seguem como sempre. O "2" fica de fora: ele só vale sozinho, pela regra logo abaixo.
  if (opcoes?.naoSoSozinho) {
    const palavras = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
    if (palavras[0] !== "2" && REJECT_WORDS.includes(palavras[0] ?? "")) {
      return palavras.slice(1).every((p) => CORTESIA_DO_NAO.has(p)) ? { decision: "reject" } : null;
    }
  }
  const parts = normalizarSimComPin(text).trim().toLowerCase().split(/\s+/);
  const first = parts[0] || "";
  // Retorno (05/11/2026): "1" e "2" são resposta só sozinhos. Antes valia a 1ª palavra: com uma pendência aberta,
  // "2 baterias" a rejeitava, e o "2 B" do cartão da F2 rejeitaria o cartão inteiro. "1 <PIN>" segue aprovando. Quem sai
  // daqui com número no texto ("2 7391") é barrado em pinNoTexto, no turno, antes do modelo.
  const umComPin = first === "1" && parts.length === 2 && /^\d{3,8}$/.test(parts[1]);
  if ((first === "1" || first === "2") && parts.length > 1 && !umComPin) return null;
  if (APPROVE_WORDS.includes(first)) {
    const pinCandidate = parts[1];
    const pin = pinCandidate && /^\d{3,8}$/.test(pinCandidate) ? pinCandidate : undefined;
    const sobra = parts.slice(pin ? 2 : 1).join(" ")
      .replace(/[^\p{L}\p{N}\s]/gu, " ") // pontuação e emoji ("Sim 👍", "por favor!")
      .split(/\s+/).filter((p) => p && !CORTESIA_DO_SIM.has(p));
    if (sobra.length > 0) return pin ? { decision: "approve", pin, textoAMais: true } : null;
    return { decision: "approve", pin };
  }
  if (REJECT_WORDS.includes(first)) return { decision: "reject" };
  return null;
}

/**
 * O que fazer com a resposta quando há uma pendência esperando (11/10/2026). "sim <número> <texto>"
 * era sempre barrado como "veio um ajuste junto" — também quando o número não era o PIN ("sim 235
 * reais") — e nunca chegava ao modelo. Agora só é barrado quando o número É o PIN (conferido no
 * hash por quem chama): o PIN nunca vai ao modelo. Sem o PIN certo, é conversa, como o "sim mas…" sem
 * número. Risco aceito: um PIN digitado errado junto de texto passa ao modelo.
 */
export function destinoDoSimComPendencia(
  c: ConfirmationReply | null,
  pinConfere: boolean,
): "recusar_ajuste" | "resolver" | "modelo" {
  if (!c) return "modelo";
  if (c.decision === "approve" && c.textoAMais) return pinConfere ? "recusar_ajuste" : "modelo";
  return "resolver";
}

/** Reconhece a escolha de um número (1-indexed) dentro de uma lista de opções pendente. */
export function parseOptionReply(text: string, optionCount: number): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = parseInt(trimmed, 10);
  if (n < 1 || n > optionCount) return null;
  return n;
}

/** Monta o texto de lista numerada que o WhatsApp mostra em vez dos botões do painel. */
export function formatOptionsAsNumberedText(question: string, options: Array<{ label: string; value: string }>): string {
  const lines = options.map((o, i) => `${i + 1}) ${o.label}`);
  return `${question}\n${lines.join("\n")}`;
}

/** Mesma tradução usada pelo painel (use-ai-agent.ts selectOption) — UUID vira "label (id: valor)". */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function resolveOptionAsUserText(option: { label: string; value: string }): string {
  if (option.value === "__refine__") return "Quero refinar a busca — me peça mais detalhes para encontrar o registro correto.";
  if (UUID_RE.test(option.value)) return `${option.label} (id: ${option.value})`;
  return option.label;
}

/**
 * O rodapé que diz como responder a uma pendência — na proposta e na reapresentação. `semPin` (confirmação pela origem,
 * seguimento de 081e31dd): quem responde é o dono, do número dele, com a chave ligada — ali o "sim" não pede PIN em
 * pendência nenhuma (dispensaPinDoDono), e o rodapé é o do "sim" também no risco alto. Ausente = o texto de antes.
 */
export function notaDeConfirmacao(risco: string | null | undefined, semPin = false): string {
  return risco === "high" && !semPin
    ? "\n\nPara aprovar, responda: *sim <SEU PIN>*. Para rejeitar: *não*."
    : "\n\nResponda *sim* para aprovar ou *não* para rejeitar.";
}

/**
 * A pendência da conversa anterior que ainda espera resposta, para ir junto na conversa nova.
 *
 * POR QUE (27/09/2026): a conversa acaba com 4h sem mensagem, e a pendência vale 24h. O dono
 * respondeu "Nao" 18h depois de um pedido de envio ao cliente; a conversa nova nasceu sem a
 * pendência, o "Nao" foi para o modelo como frase solta e voltou "Tudo bem! Fico por aqui" —
 * com a pendência ainda aberta. Um "sim <PIN>" atrasado teria mandado o PIN ao modelo.
 *
 * Só a pendência VIVA (status pending e dentro do prazo) passa, com as tentativas de PIN já
 * gastas (esperar 4h não zera o limite de 3). `pendencia_herdada` avisa o turno de que ela não
 * foi apresentada nesta conversa: aprovação sem PIN a reapresenta em vez de executar
 * (decidirPendenciaHerdada).
 */
export async function pendenciaParaHerdar(
  // deno-lint-ignore no-explicit-any
  admin: any,
  metadataAnterior: Record<string, unknown> | null | undefined,
  agora: Date = new Date(),
): Promise<Record<string, unknown> | null> {
  const viva = async (id: unknown): Promise<boolean> => {
    if (typeof id !== "string" || !id) return false;
    const { data: pendencia } = await admin
      .from("ai_operator_pending_actions")
      .select("id, status, expires_at")
      .eq("id", id)
      .maybeSingle();
    if (!pendencia || pendencia.status !== "pending") return false;
    return !(pendencia.expires_at && new Date(pendencia.expires_at).getTime() <= agora.getTime());
  };
  const id = metadataAnterior?.pending_confirm_action_id;
  // As guardadas (outro assunto chegou antes do "sim", 27/10/2026) vão junto desde 29/10/2026: antes a conversa nova
  // levava só o ponteiro, e as guardadas venciam sem ninguém perguntar delas de novo.
  const guardadas: string[] = [];
  for (const g of Array.isArray(metadataAnterior?.pendencias_guardadas) ? (metadataAnterior!.pendencias_guardadas as unknown[]) : []) {
    if (typeof g === "string" && g !== id && !guardadas.includes(g) && await viva(g)) guardadas.push(g);
  }
  if (await viva(id)) {
    return {
      pending_confirm_action_id: id,
      pin_attempts: Number(metadataAnterior?.pin_attempts) || 0,
      pendencia_herdada: true,
      ...(guardadas.length ? { pendencias_guardadas: guardadas } : {}),
    };
  }
  // O ponteiro já foi decidido ou venceu, mas há guardada viva: ela vira a pendência herdada (as tentativas de PIN eram
  // da outra, não passam).
  if (guardadas.length === 0) return null;
  return {
    pending_confirm_action_id: guardadas[0],
    pin_attempts: 0,
    pendencia_herdada: true,
    ...(guardadas.length > 1 ? { pendencias_guardadas: guardadas.slice(1) } : {}),
  };
}

/**
 * A pendência desta conversa ainda espera resposta (status pending e dentro do prazo)? Devolve o
 * que o lembrete precisa mostrar; null = não há, ou já foi resolvida/expirou.
 *
 * POR QUE (05/10/2026): todo turno que passava pelo modelo e terminava em texto zerava
 * pending_confirm_action_id — mas a pendência continuava viva por 24h. O dono pediu o PDF do
 * ORÇ-00113 ao cliente (pendência criada), mandou "Sem o link, somente o pdf" (turno de texto: a
 * referência sumiu) e depois "Não": o "não" foi para o modelo, que disse que cancelaria — e não
 * havia como; o envio seguiu pendente.
 */
export async function pendenciaQueSegueEsperando(
  // deno-lint-ignore no-explicit-any
  admin: any,
  metadata: Record<string, unknown> | null | undefined,
  agora: Date = new Date(),
): Promise<{ title: string; risk_level: string | null; action_name: string | null } | null> {
  const id = metadata?.pending_confirm_action_id;
  if (typeof id !== "string" || !id) return null;
  const { data: pendencia } = await admin
    .from("ai_operator_pending_actions")
    .select("status, expires_at, title, risk_level, action_name")
    .eq("id", id)
    .maybeSingle();
  if (!pendencia || pendencia.status !== "pending") return null;
  if (pendencia.expires_at && new Date(pendencia.expires_at).getTime() <= agora.getTime()) return null;
  return { title: String(pendencia.title || "ação pendente"), risk_level: pendencia.risk_level ?? null, action_name: pendencia.action_name ?? null };
}

/** Retorno F2 (P3.3): o ponteiro da sessão é o do cartão? Só lê com ponteiro; erro = não. */
export async function ponteiroEhDoCartao(
  // deno-lint-ignore no-explicit-any
  admin: any,
  metadata: Record<string, unknown> | null | undefined,
): Promise<boolean> {
  const id = metadata?.pending_confirm_action_id;
  if (typeof id !== "string" || !id) return false;
  try {
    const { data } = await admin.from("ai_operator_pending_actions").select("action_name").eq("id", id).maybeSingle();
    // Retorno F4 (P12.1): o cartão do parceiro, no mesmo molde, também é cartão
    return data?.action_name === "retorno_executar_cartao" || data?.action_name === "parceiro_executar_cartao";
  } catch {
    return false;
  }
}

/**
 * O que fazer com a resposta a uma pendência que veio da conversa anterior.
 *
 * Recusar é sempre seguro. Aprovar com PIN é intenção explícita. Aprovar SEM PIN ("sim", "ok",
 * "1") pode ser resposta a outra coisa — o resumo das 07:30 chega pelo mesmo número, e um "ok"
 * a ele não pode executar o pedido da noite anterior. Nesse caso a pendência é mostrada de
 * novo, com a hora do pedido, e a PRÓXIMA resposta decide.
 */
export function decidirPendenciaHerdada(resposta: ConfirmationReply): "resolver" | "reapresentar" {
  return resposta.decision === "approve" && !resposta.pin ? "reapresentar" : "resolver";
}

/**
 * A guarda do PIN solto na frase (ai-agent): o PIN digitado não vai ao modelo, e o dono lê como aprovar. Saiu de
 * ai-agent/index.ts (era a constante de lá) para o texto ter teste. `semPin` (confirmação pela origem, seguimento de
 * 081e31dd): o turno é do dono com a chave ligada, e aprovar é só o *sim*. A guarda continua a mesma.
 */
export const PIN_NA_MENSAGEM =
  "Parece que o seu PIN foi junto na mensagem, então não li o resto e nada foi executado. Para aprovar um pedido, mande *sim <PIN>* sozinho. Apague essa mensagem do chat.";
export const PIN_NA_MENSAGEM_SEM_PIN =
  "Parece que o seu PIN foi junto na mensagem, então não li o resto e nada foi executado. Para aprovar um pedido, mande só *sim*. Apague essa mensagem do chat.";
export function textoDoPinNaMensagem(semPin = false): string {
  return semPin ? PIN_NA_MENSAGEM_SEM_PIN : PIN_NA_MENSAGEM;
}

/** "sim <PIN> mas manda amanhã" (ai-agent): nada executado. `semPin` como em textoDoPinNaMensagem. */
export function textoDoAjusteJuntoDoSim(semPin = false): string {
  return semPin
    ? "Não executei: veio um ajuste junto da confirmação. Para aprovar como está, mande só *sim*. Para ajustar, escreva o ajuste sem começar por sim/ok, que eu refaço o pedido."
    : "Não executei: veio um ajuste junto da confirmação. Para aprovar como está, mande só *sim* (ou *sim <SEU PIN>*, se o pedido for de alto risco). Para ajustar, escreva o ajuste sem começar por sim/ok, que eu refaço o pedido.";
}

/** O texto da pendência mostrada de novo na conversa nova. */
export function textoDaPendenciaReapresentada(pendencia: {
  title: string;
  summary?: string | null;
  risk_level?: string | null;
  created_at?: string | null;
}, semPin = false): string {
  const quando = pendencia.created_at
    ? new Date(pendencia.created_at).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
    })
    : null;
  const cabecalho = quando ? `Este pedido de ${quando} ainda espera a sua resposta:` : "Este pedido ainda espera a sua resposta:";
  // Sem ⚠️ (15/10/2026): o ícone fica para erro e risco, não para toda confirmação.
  return `${cabecalho}\n*${pendencia.title}*\n${pendencia.summary ?? ""}${notaDeConfirmacao(pendencia.risk_level, semPin)}`;
}

/**
 * O próximo pedido da mesma leva, mostrado logo depois de decidir o anterior (06/10/2026).
 *
 * POR QUE: pedidos em lote ("registra as diárias da semana", "dá baixa nesses 6") criam várias
 * pendências, mas o WhatsApp só apresentava a primeira; as outras ficavam escondidas e venciam em
 * 24h — 10 de 12 diárias (29/09) e 5 de 6 baixas (21/08). O painel já encadeava.
 */
export function textoDaProximaPendencia(
  pendencia: { title: string; summary?: string | null; risk_level?: string | null },
  restantes: number,
  semPin = false,
): string {
  const cabecalho = restantes > 1 ? `Próximo pedido (faltam ${restantes}):` : "Último pedido que falta:";
  return `${cabecalho}\n*${pendencia.title}*\n${pendencia.summary ?? ""}${notaDeConfirmacao(pendencia.risk_level, semPin)}`;
}

/** Sessão de WhatsApp: reusa se ativa há menos de 4h, senão cria uma nova (levando a pendência viva). */
export async function resolveOrCreateWhatsAppSession(admin: any, phoneNormalized: string, appUserId: string): Promise<string> {
  const fourHoursAgoIso = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
  const { data: existing } = await admin
    .from("ai_operator_sessions")
    .select("id, last_activity_at, metadata")
    .eq("channel", "whatsapp")
    .eq("external_thread_key", phoneNormalized)
    .eq("status", "open")
    .order("last_activity_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing && existing.last_activity_at >= fourHoursAgoIso) return existing.id;

  // Best-effort: sem a herança a conversa nova nasce como sempre nasceu.
  let heranca: Record<string, unknown> | null = null;
  try {
    heranca = existing ? await pendenciaParaHerdar(admin, existing.metadata) : null;
  } catch { /* segue sem herdar */ }

  const { data: created, error } = await admin
    .from("ai_operator_sessions")
    .insert({
      channel: "whatsapp",
      channel_provider: "evolution",
      owner_user_id: appUserId,
      external_thread_key: phoneNormalized,
      status: "open",
      ...(heranca ? { metadata: heranca } : {}),
    })
    .select("id")
    .single();
  if (error || !created) throw new Error(`Falha ao criar sessão WhatsApp: ${error?.message || "erro desconhecido"}`);
  return created.id;
}

/**
 * Só o texto e o áudio do dono contam no limite por minuto? Com o fluxo de comprovantes em "dono"
 * (decisão 8 de 11/10/2026), foto e PDF sem legenda do dono vão para o fluxo, não para o assistente:
 * um lote de 20 cupons não pode calar o assistente para a próxima pergunta. Em "sombra" o assistente
 * continua recebendo TODA foto (rota "ambos"), então tudo conta como hoje; telefone de funcionário
 * também (o fluxo é só do dono). Erro ao ler a chave ou o dono = a contagem de sempre.
 */
async function contaSoTextoEAudio(admin: any, phoneNormalized: string): Promise<boolean> {
  if ((await lerModoDoComprovante(admin)) !== "dono") return false;
  try {
    const dono = await donoDoWhatsApp(admin);
    return dono?.phone === phoneNormalized;
  } catch {
    return false;
  }
}

/**
 * ~10 msgs/min por telefone, contadas em whatsapp_messages (mensagens inbound). Com o fluxo de
 * comprovantes em "dono", no telefone do dono só texto e áudio contam (contaSoTextoEAudio). Com
 * "off" ou "sombra" (ou erro), a contagem é a de sempre.
 */
export async function checkWhatsAppRateLimit(admin: any, phoneNormalized: string, maxPerMinute = 10): Promise<boolean> {
  const oneMinuteAgoIso = new Date(Date.now() - 60_000).toISOString();
  const soTextoEAudio = await contaSoTextoEAudio(admin, phoneNormalized);
  let consulta = admin
    .from("whatsapp_messages")
    .select("*", { count: "exact", head: true })
    .eq("phone_normalized", phoneNormalized)
    .eq("direction", "inbound")
    .gte("occurred_at", oneMinuteAgoIso);
  if (soTextoEAudio) consulta = consulta.in("message_type", ["text", "audio"]);
  const { count } = await consulta;
  return (count ?? 0) < maxPerMinute;
}

/**
 * Entrega a resposta da IA. Tenta ENVIO IMEDIATO via whatsapp-send (que aplica typing
 * delay/presence e test mode); se falhar, cai no whatsapp_send_queue (worker a cada ~1 min)
 * para não perder a mensagem. O envio direto elimina o atraso de até ~60s do tick do worker,
 * que era a maior parte da latência percebida na conversa.
 *
 * Devolve o id do WhatsApp da mensagem enviada (o `messageId` do whatsapp-send), para o registro
 * de pergunta ativa (F2 dos comprovantes, 11/10/2026) saber qual mensagem o dono está citando.
 * null = caiu na fila ou o provedor não informou o id. Quem ignora o retorno não muda.
 */
export async function queueWhatsAppReply(admin: any, phoneNormalized: string, message: string): Promise<string | null> {
  try {
    const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-send`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify({ phone: phoneNormalized, message, kind: "text" }),
    });
    const body = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (res.ok && !body?.["error"]) { // enviado na hora
      const id = body?.["messageId"];
      return typeof id === "string" && id ? id : null;
    }
    // Retorno F0a-2 (05/11/2026): recusa do portão não é falha de entrega. A fila envia direto pelo provedor, sem
    // passar pelo portão do whatsapp-send: mandar a recusa para a fila faria sair o que acabou de ser barrado.
    if (body?.["recusado"] === true) {
      console.warn(`[ai-agent][whatsapp] resposta recusada pelo portão (${String(body?.["codigo"] ?? "sem código")}); fica fora da fila`);
      return null;
    }
  } catch (_e) {
    // rede/timeout — cai para a fila abaixo
  }
  // Fallback: enfileira (o worker reenvia em ~1 min) para garantir entrega.
  await admin.from("whatsapp_send_queue").insert({ phone_normalized: phoneNormalized, message, source: "ai_agent" });
  return null;
}

// A pendência nova é o MESMO pedido corrigido ("sem o link", "não, só até quinta")? Desde 29/10/2026 cada ação declara
// o que identifica o assunto dela (assunto.ts); a lista fixa de campos que morava aqui não conhecia os campos que os
// pedidos de verdade usam, e uma mensagem para uma pessoa cancelava a mensagem para outra (08/10 e 24/10).
export { mesmoAssunto };

/**
 * Pendência nova com a anterior ainda esperando (05/10/2026; revisto 27/10/2026).
 *
 * Mesmo pedido corrigido (mesmoAssunto): a anterior é cancelada — senão ficava órfã por 24h,
 * aprovável pelo sino sem ninguém lembrar dela. Caso real: o ORÇ-00113 "sem o link" depois do
 * pedido com link; o primeiro envio seguia vivo.
 *
 * Outro assunto: a anterior NÃO morre (27/10/2026, revisão das diárias): em 24/10 a semana do
 * Roberto foi cancelada 12 s depois por uma mensagem ao Flávio, e o sábado 24/10 nunca foi gravado.
 * Ela fica em `depois.pendencias_guardadas` e volta a ser apresentada quando a nova for decidida
 * (proximaPendenciaGuardada). Devolve o aviso que vai junto da resposta ("" = nada mudou).
 */
export async function cancelarPendenciaSubstituida(
  // deno-lint-ignore no-explicit-any
  admin: any,
  antes: Record<string, unknown>,
  depois: Record<string, unknown>,
  userId: string,
): Promise<string> {
  const velha = antes?.pending_confirm_action_id;
  const nova = depois?.pending_confirm_action_id;
  if (typeof velha !== "string" || !velha || !nova || velha === nova) return "";
  const { data: anterior } = await admin
    .from("ai_operator_pending_actions")
    .select("title, action_name, session_id, payload, status")
    .eq("id", velha)
    .maybeSingle();
  if (!anterior || anterior.status !== "pending") return "";
  const { data: atual } = await admin
    .from("ai_operator_pending_actions")
    .select("action_name, payload")
    .eq("id", nova)
    .maybeSingle();
  // Na dúvida, guarda (29/10/2026): sem conseguir ler a pendência nova, não dá para dizer que é a mesma — cancelar a
  // anterior ali era o defeito de 08/10 e 24/10 por outro caminho.
  if (!atual || !mesmoAssunto(anterior, atual)) {
    const guardadas = Array.isArray(antes?.pendencias_guardadas) ? (antes.pendencias_guardadas as unknown[]).map(String) : [];
    depois.pendencias_guardadas = [...new Set([...guardadas, velha])].filter((id) => id !== nova);
    await admin.from("ai_operator_audit").insert({
      session_id: anterior.session_id,
      pending_action_id: velha,
      actor_user_id: userId,
      actor_kind: "system",
      event_type: `kept:${anterior.action_name}`,
      event_category: "data",
      payload: { channel: "whatsapp", guardada_por: nova },
    });
    return `

(O pedido anterior — ${anterior.title} — continua esperando: depois deste eu pergunto dele de novo.)`;
  }
  const { data } = await admin
    .from("ai_operator_pending_actions")
    .update({ status: "rejected", rejected_by_user_id: userId, rejected_at: new Date().toISOString() })
    .eq("id", velha)
    .eq("status", "pending")
    .select("title, action_name, session_id");
  // deno-lint-ignore no-explicit-any
  const p = (data as any[] | null)?.[0];
  if (!p) return "";
  await admin.from("ai_operator_audit").insert({
    session_id: p.session_id,
    pending_action_id: velha,
    actor_user_id: userId,
    actor_kind: "system",
    event_type: `superseded:${p.action_name}`,
    event_category: "data",
    payload: { channel: "whatsapp", substituida_por: nova },
  });
  return `

(O pedido anterior — ${p.title} — foi cancelado: vale só este.)`;
}

/**
 * A primeira pendência guardada (cancelarPendenciaSubstituida) que ainda espera resposta, e as que
 * sobram depois dela. As já decididas ou vencidas saem da lista. null = nada guardado vivo.
 */
export async function proximaPendenciaGuardada(
  // deno-lint-ignore no-explicit-any
  admin: any,
  metadata: Record<string, unknown> | null | undefined,
  agora: Date = new Date(),
): Promise<{ pendencia: { id: string; title: string; summary: string | null; risk_level: string | null; created_at: string | null }; restantes: string[] } | null> {
  const ids = Array.isArray(metadata?.pendencias_guardadas) ? (metadata!.pendencias_guardadas as unknown[]).map(String) : [];
  for (let i = 0; i < ids.length; i++) {
    const { data: p } = await admin
      .from("ai_operator_pending_actions")
      .select("id, status, expires_at, title, summary, risk_level, created_at")
      .eq("id", ids[i])
      .maybeSingle();
    if (!p || p.status !== "pending") continue;
    if (p.expires_at && new Date(p.expires_at).getTime() <= agora.getTime()) continue;
    return {
      pendencia: { id: String(p.id), title: String(p.title || "ação pendente"), summary: p.summary ?? null, risk_level: p.risk_level ?? null, created_at: p.created_at ?? null },
      restantes: ids.slice(i + 1),
    };
  }
  return null;
}

// ─── Registro único de pergunta ativa (F2 dos comprovantes, 11/10/2026) ─────────────────────
// O dono recebe no mesmo WhatsApp perguntas que esperam "sim" ou um número: o menu dos
// comprovantes (CMP), a pendência do assistente, o "posso mandar?" dos lembretes de revisão e da
// campanha. O registro (whatsapp_perguntas, _shared/whatsapp/pergunta-ativa.ts) guarda UMA aberta
// por telefone. Aqui ficam as peças do lado do assistente: a trava do "sim"/"1", o registro das
// pendências do turno e o "dono ocupado" dos lembretes e do acompanhar-conversas.
//
// Com a conversa dos comprovantes desligada (o padrão: comprovante_conversa = 'off'), tudo aqui é o
// comportamento de antes, SEM leitura nova: a decisão vem das app_settings que o chamador já leu.

// conversaDosComprovantesLigada mora em comprovantes/modo.ts (as tools usam sem ciclo); reexportada aqui.
export { conversaDosComprovantesLigada };

const temOpcoes = (m: Record<string, unknown> | null | undefined) => Array.isArray(m?.pending_options) && m!.pending_options.length > 0;
const temConfirmacao = (m: Record<string, unknown> | null | undefined) =>
  typeof m?.pending_confirm_action_id === "string" && m.pending_confirm_action_id !== "";

/** O que o turno deixa no registro: uma pergunta nova do assistente, encerrar as dele, ou nada. */
export type RegistroDoTurno =
  | { acao: "registrar"; tipo: "confirmacao" | "opcoes"; referencia_id: string; titulo: string }
  | { acao: "encerrar" }
  | null;

/**
 * Compara a sessão antes e depois do turno. Pendência NOVA → registrar (confirmação, referência =
 * a pendência); lista de opções NOVA → registrar (opções, referência = a sessão); nada esperando
 * resposta → encerrar as perguntas do assistente; a mesma pendência/lista de antes → nada (o
 * registro dela já existe).
 */
export function registroDoTurno(
  antes: Record<string, unknown> | null | undefined,
  depois: Record<string, unknown> | null | undefined,
  sessionId: string,
  titulo: string | null | undefined,
): RegistroDoTurno {
  if (temConfirmacao(depois)) {
    if (depois!.pending_confirm_action_id === antes?.pending_confirm_action_id) return null;
    return { acao: "registrar", tipo: "confirmacao", referencia_id: String(depois!.pending_confirm_action_id), titulo: titulo || "pedido do assistente" };
  }
  if (temOpcoes(depois)) {
    if (JSON.stringify(depois!.pending_options) === JSON.stringify(antes?.pending_options ?? null)) return null;
    return { acao: "registrar", tipo: "opcoes", referencia_id: sessionId, titulo: titulo || "escolha da lista do assistente" };
  }
  return { acao: "encerrar" };
}

/** "(O CMP-00124 ficou para depois: *cmp 124* retoma.)" — a pergunta do CMP que este pedido tirou da vez. */
export function avisoDoCmpSubstituido(codigo: string | null | undefined): string {
  if (!codigo) return "";
  const n = /(\d+)\s*$/.exec(codigo)?.[1];
  return `\n\n(O ${codigo} ficou para depois: ${n ? `*cmp ${Number(n)}*` : "*pendentes*"} retoma.)`;
}

/**
 * Pede à edge comprovantes-whatsapp para reabrir a pergunta do CMP que a pendência do assistente tinha
 * tirado da vez (a pendência acabou de ser respondida). Sem esperar o vigia, que só pergunta em horário
 * comercial. Nunca lança (sem ela, o vigia retoma depois).
 */
export async function retomarPerguntaDoComprovante(phone: string): Promise<void> {
  try {
    const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/comprovantes-whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
      body: JSON.stringify({ acao: "retomar", phone }),
      signal: AbortSignal.timeout(20_000),
    });
    await res.body?.cancel().catch(() => {});
  } catch {
    /* o vigia retoma */
  }
}

/**
 * Envia a mensagem ao dono mantendo o registro em dia: registra a pergunta ANTES de enviar (a
 * pergunta de comprovante aberta volta para a fila, sem perder o que já foi respondido — e o dono é
 * avisado na própria mensagem: "(O CMP-00124 ficou para depois…)") e guarda o id do WhatsApp DEPOIS
 * (é o que a citação do dono acha). Encerrar vem depois do envio (não atrasa a resposta); se fechou
 * alguma pergunta do assistente, a do CMP que ela tinha tirado da vez é retomada. Conversa desligada
 * ou nada a registrar = o queueWhatsAppReply de sempre. Nunca lança por causa do registro (as funções
 * de pergunta-ativa.ts engolem o erro e só registram o código).
 */
export async function enviarComRegistro(
  // deno-lint-ignore no-explicit-any
  admin: any,
  phone: string,
  texto: string,
  registro: RegistroDoTurno,
  p: { ligada: boolean; origem?: Exclude<OrigemDaPergunta, "comprovante">; retomar?: (phone: string) => Promise<void> },
): Promise<string | null> {
  // Texto vazio (11/10/2026): o fluxo de comprovantes já falou com o dono neste turno — nada é
  // enviado; o registro segue o de sempre (encerra as perguntas do assistente e retoma).
  if (!texto.trim()) {
    if (p.ligada && registro?.acao === "encerrar") {
      const fechadas = await encerrarPerguntasExternas(admin, phone, "respondida");
      if (fechadas > 0) {
        try {
          await (p.retomar ?? retomarPerguntaDoComprovante)(phone);
        } catch {
          /* o vigia retoma */
        }
      }
    }
    return null;
  }
  if (!p.ligada || !registro) return await queueWhatsAppReply(admin, phone, texto);
  if (registro.acao === "registrar") {
    const r = await registrarPerguntaExternaDetalhada(admin, {
      phone, origem: p.origem ?? "assistente", tipo: registro.tipo, referencia_id: registro.referencia_id, titulo: registro.titulo,
    });
    const nota = r.substituiu?.origem === "comprovante" ? avisoDoCmpSubstituido(r.substituiu.referencia_codigo) : "";
    const waId = await queueWhatsAppReply(admin, phone, texto + nota);
    await marcarPerguntaEnviada(admin, r.id, waId);
    return waId;
  }
  const waId = await queueWhatsAppReply(admin, phone, texto);
  const fechadas = await encerrarPerguntasExternas(admin, phone, "respondida");
  if (fechadas > 0) {
    try {
      await (p.retomar ?? retomarPerguntaDoComprovante)(phone);
    } catch {
      /* o vigia retoma */
    }
  }
  return waId;
}

/**
 * A trava do "sim"/"1" (spec F2, 5.2): o dono respondeu algo que aprovaria (ou recusaria) a pendência
 * do assistente, mas a pergunta aberta mais nova é a de um comprovante — o "1" era para o menu do
 * CMP. Devolve o texto do desempate (nada é aprovado, nenhuma opção consumida) ou null para seguir
 * como hoje. Só lê o banco quando há pendência na sessão, o texto parece confirmação/número e a
 * conversa está ligada. Citar uma mensagem que não é a pergunta do CMP é apontar outra coisa: segue.
 */
export async function textoDaTravaDoComprovante(
  // deno-lint-ignore no-explicit-any
  admin: any,
  p: { phone: string; texto: string; citado: string | null; metadata: Record<string, unknown>; ligada: boolean },
): Promise<string | null> {
  if (!p.ligada) return null;
  if (!temConfirmacao(p.metadata) && !temOpcoes(p.metadata)) return null;
  if (!parseConfirmationReply(p.texto) && !/^\s*\d+\s*$/.test(p.texto)) return null;
  const estado = await lerEstadoDoTelefone(admin, p.phone, p.citado);
  if (p.citado) {
    // A citação decide (regra 3 da 3.2): citou outra coisa → segue; citou uma pergunta de CMP (aberta
    // ou já fechada) → era para o comprovante, e o "sim" não pode aprovar o pedido do assistente.
    if (estado.citada?.origem !== "comprovante") return null;
    return estado.conversa && estado.dono ? textoDoDesempate(estado) : null;
  }
  const t = travaDaConfirmacao(estado, p.texto, {
    pending_confirm_action_id: p.metadata.pending_confirm_action_id,
    pending_options: p.metadata.pending_options,
  });
  return t.travar ? t.texto : null;
}

// A trava do "1" da agenda (Fase 7d, correção R1, 06/11/2026). Por onde a pergunta numerada chega ao dono: o fechamento e a carona gravam mostrada_em na hora, a cada mostra; o aviso do gestor grava
// no tique seguinte (até 15 min depois de sair), daí a fila; *agenda pendências* e o modelo não gravam nada (agenda_ver só lê), daí a conversa. O resumo da manhã e o monitor não levam pergunta numerada.
const FONTES_DA_AGENDA_NA_FILA = ["agenda-dono", "ai_briefing_tarde"];
// Também em lista (correção T2): o modelo costuma contar as decisões com "1." e "2." em linhas seguidas, e em 30 dias foi assim que ele falou. O falso positivo custa 1 mensagem.
const AGENDA_NUMERADA_NA_CONVERSA = /Decisão \d+:|(^|\s)1\) [^\n]*;\s2\) |(^|\n)[ \t]*1[.)] [^\n]*\n\s*2[.)] /;
const EXEMPLO_MAX = 30;

/** "1" ou "2" sozinhos. "1 <PIN>", "sim", "não", "2 B" e "1." não: seguem como hoje. */
export function numeroSozinho(texto: string): "1" | "2" | null {
  const t = texto.trim();
  return t === "1" || t === "2" ? t : null;
}

/**
 * O exemplo em palavras, da 1ª opção da pergunta: "Está certo (recomendo)" vira "está certo". Sem exemplo quando não cabe
 * (longa, cortada, com nome e peça) e quando ele mesmo decidiria o pedido: "Não gravo, eu te digo como é" rejeitaria a pendência.
 */
export function exemploDaOpcao(opcoes: unknown): string | null {
  const lista = Array.isArray(opcoes) ? opcoes as Array<{ n?: unknown; texto?: unknown }> : [];
  const primeira = lista.find((o) => Number(o?.n) === 1) ?? lista[0];
  const texto = String(primeira?.texto ?? "").replace(/\s*\([^()]*\)\s*$/, "").trim();
  if (!texto || texto.length > EXEMPLO_MAX || /[:…]/.test(texto)) return null;
  const exemplo = texto.charAt(0).toLowerCase() + texto.slice(1);
  return parseConfirmationReply(exemplo) ? null : exemplo;
}

/** A pergunta de volta: nada foi executado nem rejeitado. No "2", o caminho do pedido é recusar; com risco alto, o sim leva o PIN. */
export function textoDaDuvidaDaAgenda(p: { numero: "1" | "2"; titulo: string; risco?: string | null; exemplo: string | null; semPin?: boolean }): string {
  const pedido = p.numero === "2"
    ? "Para recusar o pedido, mande *não*."
    : `Para aprovar o pedido, mande ${p.risco === "high" && p.semPin !== true ? "*sim <SEU PIN>*" : "*sim*"}.`;
  const agenda = p.exemplo ? `Para a agenda, diga com as palavras (por exemplo, "${p.exemplo}").` : "Para a agenda, diga com as palavras.";
  return `Fiquei em dúvida: esse "${p.numero}" é para o pedido "${p.titulo}", que espera o seu sim, ou para a agenda? ${pedido} ${agenda}`;
}

/** Citou a mensagem da agenda (correção T1): não há dúvida, é para a agenda; o número sozinho é que não diz a qual pergunta. O pedido segue esperando. */
export function textoDoNumeroNaAgenda(p: { numero: "1" | "2"; titulo: string; risco?: string | null; exemplo: string | null; semPin?: boolean }): string {
  const agenda = p.exemplo ? `diga com as palavras (por exemplo, "${p.exemplo}").` : "diga com as palavras.";
  return `Esse "${p.numero}" é para a agenda: ${agenda} O pedido "${p.titulo}" continua esperando o seu ${p.risco === "high" && p.semPin !== true ? "*sim <SEU PIN>*" : "*sim*"}.`;
}

/**
 * A trava do "1" da agenda (correção R1): com um pedido do assistente esperando, "1" ou "2" sozinhos depois de uma pergunta numerada
 * da agenda mostrada ao dono DEPOIS de o pedido nascer. Devolve a pergunta de volta (nada é executado, rejeitado nem consumido) ou
 * null para seguir como hoje. Só lê o banco com pendência E o texto sendo "1" ou "2" sozinho. Citando uma mensagem da agenda que a fila
 * conhece (aviso e fechamento; correção T1), a citação decide: trava, com o texto de "é para a agenda". Citação que a fila não conhece
 * (*agenda pendências* e a resposta do assistente saem direto, sem fila; ou citou outra fonte) não diz nada (correção B1): vale a régua
 * sem citação, inteira, com a pergunta de volta. O falso positivo custa 1 mensagem; o falso negativo aprova um pedido. Pedido vencido
 * (correção T9) não espera mais o sim: segue como hoje. Da fila só id, source, status, created_at e zapi_message_id, nunca o corpo. Erro
 * de leitura: segue como hoje, sem travar, e loga.
 */
export async function textoDaTravaDaAgenda(
  // deno-lint-ignore no-explicit-any
  admin: any,
  p: {
    sessionId: string; phone: string; texto: string; citado: string | null; metadata: Record<string, unknown>;
    /** Confirmação pela origem (seguimento de 081e31dd): o dono, com a chave ligada, aprova sem PIN; só muda o texto. */
    semPin?: boolean;
  },
): Promise<string | null> {
  const numero = numeroSozinho(p.texto);
  const pendenciaId = p.metadata.pending_confirm_action_id;
  if (!numero || !pendenciaId) return null;
  try {
    const pend = await admin.from("ai_operator_pending_actions").select("title, status, risk_level, created_at, expires_at").eq("id", pendenciaId).maybeSingle();
    if (pend.error) throw pend.error;
    if (pend.data?.status !== "pending" || !pend.data.created_at) return null;
    const agora = Date.now();
    if (pend.data.expires_at && Date.parse(String(pend.data.expires_at)) <= agora) return null;
    const desde = String(pend.data.created_at);
    let citouAgenda = false;
    if (p.citado) {
      const citada = await admin.from("whatsapp_send_queue").select("id, source").eq("zapi_message_id", p.citado).in("source", FONTES_DA_AGENDA_NA_FILA).limit(1);
      if (citada.error) throw citada.error;
      citouAgenda = Boolean(citada.data?.length);
    }
    const perg = await admin.from("agenda_perguntas").select("opcoes, mostrada_em, expira_em").eq("estado", "aberta").eq("modo", "ligado")
      .order("mostrada_em", { ascending: false, nullsFirst: false });
    if (perg.error) throw perg.error;
    const numeradas = ((perg.data ?? []) as Array<{ opcoes: unknown; mostrada_em: string | null; expira_em: string | null }>)
      .filter((q) => Array.isArray(q.opcoes) && q.opcoes.length > 0 && (!q.expira_em || Date.parse(q.expira_em) > agora));
    if (numeradas.length === 0 && !citouAgenda) return null;
    if (!citouAgenda && !numeradas.some((q) => q.mostrada_em && Date.parse(q.mostrada_em) > Date.parse(desde))) {
      const fila = await admin.from("whatsapp_send_queue").select("id, source, status, created_at").eq("phone_normalized", p.phone)
        .in("source", FONTES_DA_AGENDA_NA_FILA).eq("status", "sent").gt("created_at", desde).limit(1);
      if (fila.error) throw fila.error;
      if (!fila.data?.length) {
        const conversa = await admin.from("ai_operator_messages").select("content").eq("session_id", p.sessionId).eq("role", "assistant")
          .gt("created_at", desde).order("created_at", { ascending: false }).limit(5);
        if (conversa.error) throw conversa.error;
        if (!((conversa.data ?? []) as Array<{ content: string | null }>).some((m) => AGENDA_NUMERADA_NA_CONVERSA.test(m.content ?? ""))) return null;
      }
    }
    const dono = await donoDoWhatsApp(admin);
    if (dono?.phone !== p.phone) return null;
    const texto = citouAgenda ? textoDoNumeroNaAgenda : textoDaDuvidaDaAgenda;
    return texto({
      numero, titulo: String(pend.data.title ?? ""), risco: pend.data.risk_level, exemplo: exemploDaOpcao(numeradas[0]?.opcoes),
      ...(p.semPin === true ? { semPin: true } : {}),
    });
  } catch (e) {
    console.error("[ai-agent][whatsapp] trava do 1 da agenda: leitura falhou, sigo sem travar:", e);
    return null;
  }
}

/**
 * Antes de perguntar algo ao dono por conta própria (lembretes de revisão, campanha,
 * acompanhar-conversas): ele já tem uma pergunta aberta? Com a conversa ligada, o registro
 * responde (pergunta de comprovante, do assistente ou de outro lembrete, e a pendência viva; erro
 * na leitura = ocupado, quem chama adia). Desligada: exatamente a checagem de antes (a pendência
 * viva desta conversa), sem consulta nova.
 */
export async function donoOcupadoParaPerguntar(
  // deno-lint-ignore no-explicit-any
  admin: any,
  p: { phone: string; metadata: Record<string, unknown> | null | undefined; ligada: boolean; agora?: Date },
): Promise<{ ocupado: boolean; por: string | null }> {
  if (!p.ligada) {
    const viva = await pendenciaQueSegueEsperando(admin, p.metadata ?? {}, p.agora ?? new Date());
    return viva ? { ocupado: true, por: "assistente" } : { ocupado: false, por: null };
  }
  const r = await telefoneOcupado(admin, p.phone);
  return { ocupado: r.ocupado, por: r.ocupado ? (r.por?.origem ?? "desconhecida") : null };
}

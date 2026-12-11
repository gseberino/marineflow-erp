// Confirmação pela origem — o PIN sai de tudo e o pedido do dono, dos canais dele, executa direto (08/12/2026).
//
// ═══ A DECISÃO DO DONO (Gustavo, 08/12/2026, palavras dele) ═══
//   "Eu quero que você envie sem que eu precise colocar o pin por aqui" / "Pois se eu estou pedindo, eu já aprovei,
//   entende?" / "Pode tirar de tudo" / "Sai de tudo, até por que o pin fica salvo na conversa do whatsapp, entende? O que
//   deve ser verificado é se o envio está sendo feito dos meus dispositivos" / "Ou do meu número pessoal do WhatsApp".
// Ele foi avisado do risco de mensagem plantada (injeção: texto de terceiro que o assistente lê e que "pede" uma ação) e
// escolheu tirar o PIN de tudo. Registro: plans/marineflow-confirmacao-pela-origem.md.
//
// ═══ A REGRA (com a chave ligada) ═══
//  1. ORIGEM = DONO (ToolCtx.pedidoDoDono, preenchido pela porta de entrada, nunca pelo modelo):
//       · o número pessoal de WhatsApp do dono no assistente (donoDoWhatsApp: o mesmo id E o mesmo telefone);
//       · o conector da HBR no Claude (erp-mcp, modo conector: a pessoa é a do secret, sempre o dono);
//       · o chat do app logado como o dono (o mesmo id de donoDoWhatsApp).
//     Pedido do dono SEM texto de fora no turno: a ação EXECUTA DIRETO — sem cartão, sem "sim", sem PIN. As travas que
//     recusam antes do cartão (preValidar, antesDaPendencia, a recusa do resumo) continuam valendo: o que seria recusado
//     continua recusado. Cada execução assim grava uma linha em ai_operator_audit (registrarExecucaoSemConfirmacao).
//  2. EXCEÇÃO ("o envio está sendo feito dos meus dispositivos"): se no MESMO turno, antes da ação, o assistente leu texto
//     escrito por terceiro (ToolCtx.leuTextoDeFora, texto-de-fora.ts), ou o turno foi aberto por automação (o vigia das
//     conversas, 🤖), a ação vira o cartão normal — mas só com "sim" (WhatsApp) ou "confirmo explicitamente"/botão
//     (conector/app). Nunca PIN: o risco alto do cartão do dono é gravado como médio (riscoDoCartaoSemPin).
//  3. O dono aprovando do número dele no WhatsApp não digita PIN em pendência nenhuma (dispensaPinDoDono, no
//     resolveWhatsAppConfirmation do ai-agent) — nem nas que nasceram por outros caminhos (secretário, retorno, conector).
//  4. Quem não é o dono (técnico, outro cargo, outro número, automação sem dono): nada muda.
//
// ═══ A CHAVE PARA RELIGAR O PIN (sem deploy) ═══
//   app_settings.ai_confirmacao_pela_origem = 'ligada'  → a regra nova.
//   Qualquer outro valor, chave ausente ou leitura das settings que falhou → o comportamento ANTIGO, exato (PIN onde
//   havia PIN, "sim" onde havia "sim"). É o lado seguro: a regra nova só vale com a chave gravada.
//   Ligar:     supabase/migrations/20270308140000_confirmacao_pela_origem.sql (insert da chave = 'ligada').
//   Desligar:  update public.app_settings set value = 'desligada' where key = 'ai_confirmacao_pela_origem';
import { donoDoWhatsApp, type Dono } from "../whatsapp/dono.ts";
import { LINHA_DO_SIM_DEPOIS_DE_TEXTO_DE_FORA, MARCA_DO_VIGIA } from "./texto-de-fora.ts";
import type { PedidoDoDono, RiskLevel } from "./tools/registry.ts";

export type { PedidoDoDono };

/** A chave em app_settings. */
export const CHAVE_DA_CONFIRMACAO_PELA_ORIGEM = "ai_confirmacao_pela_origem";
/** O único valor que liga a regra nova. */
export const VALOR_QUE_LIGA = "ligada";
/** O nome da regra na auditoria (payload.regra e o prefixo do event_type). */
export const REGRA_NA_AUDITORIA = "confirmacao_pela_origem";

/** A regra nova está ligada? Só com o valor exato 'ligada' (sem diferença de maiúscula e espaço). O resto = a antiga. */
export function confirmacaoPelaOrigemLigada(settings: Record<string, string> | null | undefined): boolean {
  try {
    return String(settings?.[CHAVE_DA_CONFIRMACAO_PELA_ORIGEM] ?? "").trim().toLowerCase() === VALOR_QUE_LIGA;
  } catch {
    return false;
  }
}

const CANAIS: ReadonlySet<string> = new Set(["whatsapp", "panel", "conector_claude"]);

function pedidoValido(p: unknown): p is PedidoDoDono {
  return !!p && typeof p === "object" && CANAIS.has(String((p as PedidoDoDono).canal));
}

/**
 * O que a chamada de ferramenta que pediria confirmação faz:
 *  · "antiga"          — a regra de sempre (chave desligada, ou o pedido não é do dono);
 *  · "direto"          — pedido do dono, sem texto de fora no turno: executa sem cartão;
 *  · "cartao_sem_pin"  — pedido do dono depois de ler texto de fora (ou turno da automação dele): cartão só com o "sim".
 */
export type DecisaoPelaOrigem = "antiga" | "direto" | "cartao_sem_pin";

export function decisaoPelaOrigem(
  settings: Record<string, string> | null | undefined,
  pedido: PedidoDoDono | null | undefined,
  leuTextoDeFora: boolean,
): DecisaoPelaOrigem {
  if (!confirmacaoPelaOrigemLigada(settings) || !pedidoValido(pedido)) return "antiga";
  if (pedido.automacao === true || pedido.querVerAntes === true || leuTextoDeFora === true) return "cartao_sem_pin";
  return "direto";
}

// ─── "Me mostra antes de mandar" (11/12/2026) ────────────────────────────────────────────────────────────────────────
// A regra é "se eu estou pedindo, eu já aprovei". Mas em 11/12 o pedido foi "Prepara uma mensagem para o Darlan Mafra
// (...) e me mostra antes de mandar" e a mensagem saiu direto ao cliente: o dono não tinha aprovado o envio, tinha pedido
// para ver. Quando o PRÓPRIO pedido diz isso, a ação vira o cartão (só o "sim", nunca PIN). Na dúvida, o cartão: o texto
// citado no pedido também conta (um "antes de mandar" dentro da mensagem ditada só acrescenta um "sim").

const QUER_VER_ANTES: ReadonlyArray<RegExp> = [
  /\b(me )?(mostra|mostre|mostrar) (pra mim |para mim |a mim )?(antes|primeiro)\b/,
  /\b(mostra|mostre|mostrar)\b.{0,60}\bantes de (mandar|enviar|disparar|responder|agendar)\b/,
  /\bantes de (mandar|enviar|disparar)\b/,
  /\b(quero|deixa eu|deixe eu|preciso|vou) (ver|revisar|conferir|ler|aprovar) (antes|primeiro)\b/,
  /\bnao (manda|mande|envia|envie|dispara|dispare) (ainda|agora|nada)\b/,
  /\b(so|apenas) (prepara|prepare|deixa pronto|deixe pronto|redige|redija|um rascunho|o rascunho)\b/,
  /\b(prepara|prepare|preparar|redige|redija)\b.{0,40}\b(mensagem|msg|resposta|texto|rascunho)\b/,
  /\brascunho\b/,
];

/** O pedido do dono diz que ele quer ver antes de a ação sair? Sem acento e em minúsculas. */
export function pedeParaVerAntes(texto: unknown): boolean {
  const t = String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
  return QUER_VER_ANTES.some((r) => r.test(t));
}

/** O pedido do dono com a marca do "quero ver antes", quando o texto dele pede. Sem pedido do dono, nada muda. */
export function comQuerVerAntes(pedido: PedidoDoDono | undefined, texto: unknown): PedidoDoDono | undefined {
  if (!pedido || pedido.querVerAntes === true || !pedeParaVerAntes(texto)) return pedido;
  return { ...pedido, querVerAntes: true };
}

/** O dono, aprovando uma pendência, fica sem o PIN? Chave ligada e pedido do dono que não é da automação. */
export function dispensaPinDoDono(settings: Record<string, string> | null | undefined, pedido: PedidoDoDono | null | undefined): boolean {
  return confirmacaoPelaOrigemLigada(settings) && pedidoValido(pedido) && pedido.automacao !== true;
}

/** O risco gravado no cartão do dono: o alto vira médio (só o "sim"); os outros ficam como estão. */
export function riscoDoCartaoSemPin(risco: RiskLevel): RiskLevel {
  return risco === "high" ? "medium" : risco;
}

/** No cartão do dono de risco alto, o porquê do risco (no lugar da linha "🔒 No WhatsApp, pede PIN: …"). */
export function linhaDoRiscoAltoSemPin(motivos: string[]): string {
  return `🔒 Risco alto: ${motivos.join("; ")}.`;
}

/** A última linha do cartão do dono: por que este pede o "sim" (ele não executou direto). */
export function linhaDoSimDoDono(leuTextoDeFora: boolean, querVerAntes = false): string {
  if (leuTextoDeFora) return LINHA_DO_SIM_DEPOIS_DE_TEXTO_DE_FORA;
  if (querVerAntes) return "Você pediu para ver antes de mandar: responda *sim* para enviar.";
  return "Pedido aberto por automação, não por você: por isso pede *sim*.";
}

/** O motivo gravado em risk_reason quando o cartão do dono deixou de ser de risco alto. */
export function motivoDoCartaoSemPin(motivo: string): string {
  return motivo ? `${motivo}; risco alto sem PIN (pedido do dono)` : "risco alto sem PIN (pedido do dono)";
}

// ─── Os textos que falavam de PIN (seguimento de 081e31dd, 08/12/2026) ──────────────────────────────────────────────
// Só escolhem a frase. Quem decide se o PIN é pedido continua sendo decisaoPelaOrigem e dispensaPinDoDono; com a chave
// desligada (ou no turno de quem não é o dono) cada texto é o de antes, byte a byte.

/**
 * Os textos deste turno ao dono deixam de falar em PIN? Chave ligada e o turno é do dono (pedidoDoDono). O turno da
 * automação dele (o vigia) também: quem responde ao cartão é ele, do número dele, e ali o "sim" não pede PIN
 * (dispensaPinDoDono). O mesmo que `decisaoPelaOrigem(...) !== "antiga"`.
 */
export function textoSemPinParaODono(settings: Record<string, string> | null | undefined, pedido: PedidoDoDono | null | undefined): boolean {
  return confirmacaoPelaOrigemLigada(settings) && pedidoValido(pedido);
}

/**
 * As descrições de ferramenta que falavam de PIN, com a chave ligada (o que o modelo lê: ai-agent, Claude Max e conector).
 * Cada par é [o trecho de antes, o de agora]. O teste confere que todo trecho de antes ainda existe numa descrição (senão a
 * troca deixou de valer calada) e que, com a chave ligada, nenhuma descrição fala de PIN.
 */
export const DESCRICOES_SEM_PIN: ReadonlyArray<readonly [string, string]> = [
  // set_tool_autonomy
  ["Só admin, e é ação forte: pede confirmação e PIN.", "Só admin, e é ação forte: pede confirmação."],
  // emit_fiscal_note e emit_fiscal_service_note
  ["Só admin, exige confirmação e PIN.", "Só admin, exige confirmação."],
  // approve_quote_full
  ["Ação de dinheiro: confirmação + PIN.", "Ação de dinheiro: pede confirmação."],
  // retorno_orcar_caso
  ["; o PIN só manda o PDF.", "; o *sim* só manda o PDF."],
  // as que só rodam pela confirmação do cartão (fora da lista do modelo no ai-agent; o erp-mcp lista o registro inteiro)
  ["que o dono confirmou com \"sim <PIN>\"", "que o dono confirmou com \"sim\""],
  ["que o dono aprovou com \"sim <PIN>\"", "que o dono aprovou com \"sim\""],
  // confirmar_pendencia (conector)
  ["; risco alto não: esse confirma no WhatsApp da HBR com PIN)", ")"],
];

/** A descrição da ferramenta como o modelo a lê: com a chave ligada, sem a fala do PIN; desligada, a de sempre. */
export function descricaoParaOModelo(descricao: string, settings: Record<string, string> | null | undefined): string {
  if (!confirmacaoPelaOrigemLigada(settings)) return descricao;
  let d = descricao;
  for (const [antes, agora] of DESCRICOES_SEM_PIN) d = d.split(antes).join(agora);
  return d;
}

// ─── Quem é o dono, por canal ───────────────────────────────────────────────────────────────────────────────────────
// Só com a chave ligada: desligada, nada é lido (o turno fica exatamente como era). Erro ao ler o dono = sem pedido do
// dono (a regra antiga, o lado seguro).

// deno-lint-ignore no-explicit-any
type Banco = any;
type LerDono = (admin: Banco) => Promise<Dono | null>;

/** WhatsApp: o mesmo id E o mesmo telefone do dono (donoDoWhatsApp). `automacao` = turno do vigia. */
export async function pedidoDoDonoNoWhatsApp(
  admin: Banco,
  settings: Record<string, string> | null | undefined,
  quem: { userId: string; telefone: string; automacao?: boolean },
  lerDono: LerDono = donoDoWhatsApp,
): Promise<PedidoDoDono | undefined> {
  if (!confirmacaoPelaOrigemLigada(settings)) return undefined;
  try {
    const dono = await lerDono(admin);
    if (!dono || dono.id !== quem.userId || !quem.telefone || dono.phone !== quem.telefone) return undefined;
    return { canal: "whatsapp", telefone: quem.telefone, ...(quem.automacao ? { automacao: true } : {}) };
  } catch {
    return undefined;
  }
}

/** Chat do app: logado como o dono (o mesmo id de donoDoWhatsApp). */
export async function pedidoDoDonoNoPainel(
  admin: Banco,
  settings: Record<string, string> | null | undefined,
  userId: string,
  lerDono: LerDono = donoDoWhatsApp,
): Promise<PedidoDoDono | undefined> {
  if (!confirmacaoPelaOrigemLigada(settings)) return undefined;
  try {
    const dono = await lerDono(admin);
    return dono && dono.id === userId ? { canal: "panel" } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Claude Max (erp-mcp, modo job): o job leva quem pediu, o canal e, no WhatsApp, o telefone. O texto do pedido do vigia
 * começa com 🤖: é automação.
 */
export async function pedidoDoDonoNoJob(
  admin: Banco,
  settings: Record<string, string> | null | undefined,
  job: { userId: string; canal: "panel" | "whatsapp"; telefone?: unknown; texto?: unknown },
  lerDono: LerDono = donoDoWhatsApp,
): Promise<PedidoDoDono | undefined> {
  if (job.canal === "panel") return comQuerVerAntes(await pedidoDoDonoNoPainel(admin, settings, job.userId, lerDono), job.texto);
  const automacao = typeof job.texto === "string" && job.texto.trimStart().startsWith(MARCA_DO_VIGIA);
  // 11/12/2026: "me mostra antes de mandar" no texto do job = cartão com o "sim" (comQuerVerAntes).
  return comQuerVerAntes(
    await pedidoDoDonoNoWhatsApp(admin, settings, { userId: job.userId, telefone: String(job.telefone ?? ""), automacao }, lerDono),
    job.texto,
  );
}

/** Conector da HBR no Claude: a pessoa é sempre a do secret (o dono). Só com a chave ligada. */
export function pedidoDoDonoNoConector(settings: Record<string, string> | null | undefined): PedidoDoDono | undefined {
  return confirmacaoPelaOrigemLigada(settings) ? { canal: "conector_claude" } : undefined;
}

// ─── O registro de cada execução sem confirmação ────────────────────────────────────────────────────────────────────

const CHAVE_DE_SEGREDO = /(^|_)(pin|senha|password|passwd|token|secret|segredo|api_?key|apikey|authorization|cvv)($|_)/i;
const TETO_DO_TEXTO = 200;
const TETO_DA_LISTA = 20;
const TETO_DO_REGISTRO = 2000;

function resumirValor(v: unknown, profundidade: number): unknown {
  if (v === null || v === undefined || typeof v === "number" || typeof v === "boolean") return v ?? null;
  if (typeof v === "string") return v.length > TETO_DO_TEXTO ? `${v.slice(0, TETO_DO_TEXTO)}…` : v;
  if (profundidade >= 4) return "…";
  if (Array.isArray(v)) {
    const itens = v.slice(0, TETO_DA_LISTA).map((x) => resumirValor(x, profundidade + 1));
    return v.length > TETO_DA_LISTA ? [...itens, `… +${v.length - TETO_DA_LISTA}`] : itens;
  }
  if (typeof v === "object") {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [
      k,
      CHAVE_DE_SEGREDO.test(k) ? "[omitido]" : resumirValor(x, profundidade + 1),
    ]));
  }
  return String(v).slice(0, TETO_DO_TEXTO);
}

/** Os argumentos para o registro: sem segredo (pin, senha, token…), texto e listas cortados, o todo com teto. */
export function argumentosParaORegistro(args: unknown): unknown {
  try {
    const resumido = resumirValor(args, 0);
    const texto = JSON.stringify(resumido) ?? "null";
    return texto.length > TETO_DO_REGISTRO ? { resumo: `${texto.slice(0, TETO_DO_REGISTRO)}…` } : resumido;
  } catch {
    return { resumo: "argumentos ilegíveis" };
  }
}

/** Uma ação executada sem confirmação por esta regra. Best-effort: a falha ao gravar nunca derruba a ferramenta. */
export async function registrarExecucaoSemConfirmacao(
  admin: Banco,
  e: {
    sessionId: string | null;
    userId: string;
    pedido: PedidoDoDono;
    ferramenta: string;
    risco: RiskLevel;
    args: unknown;
    resultado: unknown;
    turno?: string;
    agora?: Date;
  },
): Promise<void> {
  const erro = e.resultado && typeof e.resultado === "object" ? (e.resultado as { error?: unknown }).error : undefined;
  try {
    await admin.from("ai_operator_audit").insert({
      session_id: e.sessionId || null,
      actor_user_id: e.userId,
      actor_kind: "ai_model",
      event_type: `${REGRA_NA_AUDITORIA}:${e.ferramenta}`,
      event_category: "security",
      payload: {
        regra: REGRA_NA_AUDITORIA,
        decisao_do_dono: "2026-12-08",
        pedido_por: { app_user_id: e.userId, canal: e.pedido.canal, telefone: e.pedido.telefone ?? null },
        ferramenta: e.ferramenta,
        risco: e.risco,
        args: argumentosParaORegistro(e.args),
        quando: (e.agora ?? new Date()).toISOString(),
        resultado: erro ? "erro" : "ok",
        ...(erro ? { erro: String(erro).slice(0, 300) } : {}),
        ...(e.turno ? { turno: e.turno } : {}),
      },
    });
  } catch (falha) {
    console.error("[agent] falha ao gravar o registro da confirmação pela origem:", falha);
  }
}

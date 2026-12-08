// A rodada do lembrete ANTES do vencimento (dono, 26/11/2026: "2. A" — o lembrete passa a pedir o "sim" dele).
// Nada sai para o cliente aqui:
//  1. as contas que vencem de HOJE até daqui a N dias (receivable_reminder_days_before, padrão 3), abertas, que não são
//     sinal e sem lembrete (reminder_sent_at vazio: a marca de quem já recebeu e de quem nasceu dispensado, como o saldo
//     que nasce do sinal);
//  1b. (27/11/2026, dono: "1. A") menos a conta que NASCEU no dia em que vence (dia de Brasília): é a cobrança da
//     entrega — a parcela que nasce na conclusão da OS, o "saldo na entrega" —, o cliente está pagando ali e o dono só
//     registrou a conclusão. O lembrete chegava minutos depois (Levir, OS-00140: conta às 10:33, pedido às 10:40).
//     A conta a prazo (vence noutro dia, mesmo no seguinte) segue com lembrete. Só a rodada pula: o pedido direto do
//     dono ao assistente ("manda o lembrete pro Fulano") vale para qualquer conta;
//  2. sem pedido já feito ao dono para a mesma conta e o mesmo vencimento — decidido (aprovado, recusado, executado, falhou)
//     ou ainda esperando resposta: um pedido por conta e vencimento; vencimento novo, pedido novo. O pedido que VENCEU sem
//     resposta (24 h) não conta: a rodada do dia seguinte pergunta de novo, enquanto a conta não vence;
//  3. cada uma passa pela conferência de montarLembreteDeVencimento; a que não passa fica de fora, com o motivo no log;
//  4. cada lembrete vira uma pendência da tool enviar_lembrete_de_vencimento na conversa de WhatsApp do dono, com o
//     retrato; a primeira é perguntada agora, as outras encadeiam no "sim"/"não" (comAProximaPendencia, ai-agent).
// A janela [hoje, hoje + N] (antes era o dia exato): o dia em que o dono estava ocupado, o domingo e o feriado não perdem a
// conta — a rodada seguinte a pega ("vence em 2 dias").
//
// (01/12/2026, cobrança fatia 4b) A MESMA rodada pergunta também o lembrete da PROMESSA de pagamento (véspera e dia da data
// prometida — _shared/receivables/lembrete-de-promessa.ts): os dois tipos vão numa leva só (uma pergunta por vez no
// WhatsApp do dono; o "sim"/"não" encadeia o próximo, de qualquer tipo).
import {
  ACAO_DO_LEMBRETE_DE_PROMESSA,
  cartaoDoLembreteDePromessa,
  type LembreteDePromessa,
  lembreteDePromessaRecusado,
  montarLembreteDePromessa,
  referenciaDaPromessa,
  retratoDoLembreteDePromessa,
  tituloDoLembreteDePromessa,
} from "../_shared/receivables/lembrete-de-promessa.ts";
import {
  ACAO_DO_LEMBRETE_DO_SINAL,
  aguardandoSinalDesde,
  cartaoDoLembreteDoSinal,
  DIAS_UTEIS_ANTES_DO_LEMBRETE,
  diasUteisDesde,
  type LembreteDoSinal,
  lembreteDoSinalRecusado,
  montarLembreteDoSinal,
  referenciaDoSinal,
  retratoDoLembreteDoSinal,
  tituloDoLembreteDoSinal,
} from "../_shared/receivables/lembrete-do-sinal.ts";
import {
  ACAO_DO_LEMBRETE_DE_VENCIMENTO,
  cartaoDoLembreteDeVencimento,
  diasEntre,
  type LembreteDeVencimento,
  lembreteRecusado,
  lerPreLeituraDoVencimento,
  montarLembreteDeVencimento,
  type PreLeituraDoVencimento,
  retratoDoLembreteDeVencimento,
  somarDias,
} from "../_shared/receivables/lembrete-de-vencimento.ts";
import { CHAVE_DO_RETRATO } from "../_shared/ai/tools/registry.ts";
import { enviarComRegistro, notaDeConfirmacao } from "../_shared/ai/whatsapp-channel.ts";
import { diaLocal } from "../_shared/whatsapp/idempotencia.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** No máximo 10 pedidos por rodada (o resto fica para a rodada seguinte, que ainda está na janela). */
export const MAX_LEMBRETES_POR_RODADA = 10;

export interface ContaPulada {
  conta: string;
  motivo: string;
}

export interface RodadaDoVencimento {
  propostas: LembreteDeVencimento[];
  pulados: ContaPulada[];
  /** Contas da janela que já tiveram pedido ao dono (não se pergunta de novo). */
  jaPedidas: number;
  /** Contas da janela que nasceram no dia em que vencem (a cobrança da entrega): não se pergunta. */
  nasceramNoDia: number;
}

/** A conta nasceu no dia (de Brasília) em que vence. Sem a data de criação, não se sabe: segue. */
export function nasceuNoDiaEmQueVence(c: { due_date: string; created_at?: string | null }): boolean {
  if (!c.created_at) return false;
  const criada = new Date(c.created_at);
  return !Number.isNaN(criada.getTime()) && diaLocal(criada) === String(c.due_date).slice(0, 10);
}

async function ler<T>(consulta: PromiseLike<{ data: unknown; error: unknown }>, oQue: string): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw new Error(`Não consegui ler ${oQue}: ${(error as { message?: string })?.message ?? error}`);
  return data as T;
}

/** As contas da janela, menos as já pedidas, conferidas. Leitura que falha LANÇA (a rodada não pergunta nada). */
export async function proporLembretesDeVencimento(admin: Db, p: { hoje: string; diasAntes: number; agora?: Date }): Promise<RodadaDoVencimento> {
  const ate = somarDias(p.hoje, Math.max(0, p.diasAntes));
  const lidas = await ler<Array<{ id: string; due_date: string; created_at: string | null }>>(
    admin.from("receivables").select("id, due_date, created_at")
      .in("status", ["pending", "partially_paid"])
      .is("is_deposit", false)
      .is("reminder_sent_at", null)
      .gte("due_date", p.hoje)
      .lte("due_date", ate)
      .order("due_date", { ascending: true })
      .limit(200),
    "as contas que vencem nos próximos dias",
  ) ?? [];
  const contas = lidas.filter((c) => !nasceuNoDiaEmQueVence(c));
  const nasceramNoDia = lidas.length - contas.length;
  if (!contas.length) return { propostas: [], pulados: [], jaPedidas: 0, nasceramNoDia };

  // Os pedidos já feitos para estas contas, pelo vencimento do retrato. O que venceu sem resposta não conta.
  const pedidos = await ler<Array<{ payload: Record<string, unknown> | null; status: string | null; expires_at: string | null }>>(
    admin.from("ai_operator_pending_actions").select("payload, status, expires_at")
      .eq("action_name", ACAO_DO_LEMBRETE_DE_VENCIMENTO)
      .in("payload->>receivable_id", contas.map((c) => c.id)),
    "os pedidos de lembrete já feitos",
  ) ?? [];
  const agora = (p.agora ?? new Date()).toISOString();
  const jaPedido = new Set<string>();
  for (const x of pedidos) {
    if (x.status === "expired" || (x.status === "pending" && !!x.expires_at && x.expires_at < agora)) continue;
    const conta = String(x.payload?.receivable_id ?? "");
    const venc = String((x.payload?.[CHAVE_DO_RETRATO] as Record<string, unknown> | undefined)?.vencimento ?? "");
    if (conta) jaPedido.add(`${conta}:${venc}`);
  }
  const novas = contas.filter((c) => !jaPedido.has(`${c.id}:${String(c.due_date).slice(0, 10)}`));
  if (!novas.length) return { propostas: [], pulados: [], jaPedidas: contas.length, nasceramNoDia };

  const pre = await lerPreLeituraDoVencimento(admin);
  const propostas: LembreteDeVencimento[] = [];
  const pulados: ContaPulada[] = [];
  for (const c of novas) {
    const l = await montarLembreteDeVencimento(admin, admin, { receivable_id: c.id }, pre);
    if (lembreteRecusado(l)) pulados.push({ conta: c.id, motivo: l.error });
    else propostas.push(l);
  }
  return { propostas: propostas.slice(0, MAX_LEMBRETES_POR_RODADA), pulados, jaPedidas: contas.length - novas.length, nasceramNoDia };
}

// ── a rodada da promessa ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RodadaDaPromessa {
  propostas: LembreteDePromessa[];
  pulados: Array<{ contato: string; motivo: string }>;
  jaPedidas: number;
}

/**
 * As promessas para amanhã (véspera) e para hoje (dia), menos: a registrada hoje (o cliente acabou de combinar — não se
 * lembra no mesmo dia em que prometeu) e a que já teve pedido ao dono nesta etapa (decidido ou esperando; o que venceu
 * sem resposta não conta). Cada uma passa por montarLembreteDePromessa. Leitura que falha LANÇA.
 */
export async function proporLembretesDePromessa(admin: Db, p: { hoje: string; agora?: Date; pre?: PreLeituraDoVencimento }): Promise<RodadaDaPromessa> {
  const amanha = somarDias(p.hoje, 1);
  const lidas = await ler<Array<{ id: string; promised_date: string; created_at: string }>>(
    admin.from("collection_contacts").select("id, promised_date, created_at")
      .eq("contact_type", "payment_promised").in("promised_date", [p.hoje, amanha]).order("created_at", { ascending: true }).limit(200),
    "as promessas de hoje e de amanhã",
  ) ?? [];
  const contatos = lidas.filter((c) => diaLocal(new Date(c.created_at)) < p.hoje);
  if (!contatos.length) return { propostas: [], pulados: [], jaPedidas: 0 };

  const pedidos = await ler<Array<{ payload: Record<string, unknown> | null; status: string | null; expires_at: string | null }>>(
    admin.from("ai_operator_pending_actions").select("payload, status, expires_at")
      .eq("action_name", ACAO_DO_LEMBRETE_DE_PROMESSA).in("payload->>contato_id", contatos.map((c) => c.id)),
    "os pedidos de lembrete de promessa já feitos",
  ) ?? [];
  const agora = (p.agora ?? new Date()).toISOString();
  const jaPedido = new Set<string>();
  for (const x of pedidos) {
    if (x.status === "expired" || (x.status === "pending" && !!x.expires_at && x.expires_at < agora)) continue;
    const etapa = String((x.payload?.[CHAVE_DO_RETRATO] as Record<string, unknown> | undefined)?.etapa ?? "");
    jaPedido.add(`${String(x.payload?.contato_id ?? "")}:${etapa}`);
  }
  const novas = contatos.filter((c) => !jaPedido.has(`${c.id}:${String(c.promised_date).slice(0, 10) === p.hoje ? "dia" : "vespera"}`));
  if (!novas.length) return { propostas: [], pulados: [], jaPedidas: contatos.length };

  const pre = p.pre ?? await lerPreLeituraDoVencimento(admin);
  const propostas: LembreteDePromessa[] = [];
  const pulados: Array<{ contato: string; motivo: string }> = [];
  for (const c of novas) {
    const l = await montarLembreteDePromessa(admin, admin, { contato_id: c.id }, pre);
    if (lembreteDePromessaRecusado(l)) pulados.push({ contato: c.id, motivo: l.error });
    else propostas.push(l);
  }
  return { propostas, pulados, jaPedidas: contatos.length - novas.length };
}


// ── a rodada do sinal ────────────────────────────────────────────────────────────────────────────────────────────────

/** Espera mais antiga do que isto não ganha lembrete ("obrigado por aprovar" fora de hora): fica no aviso da manhã. */
export const MAX_DIAS_AGUARDANDO_SINAL = 30;

export interface RodadaDoSinal {
  propostas: LembreteDoSinal[];
  pulados: Array<{ ordem: string; motivo: string }>;
  jaPedidas: number;
}

/**
 * Os orçamentos aguardando o sinal há 2 dias úteis ou mais (e no máximo 30 dias), menos o que já teve pedido ao dono para a
 * mesma aprovação (decidido ou esperando; vencido sem resposta não conta). Leitura que falha LANÇA.
 */
export async function proporLembretesDoSinal(admin: Db, p: { hoje: string; agora?: Date; pre?: PreLeituraDoVencimento }): Promise<RodadaDoSinal> {
  const ordens = (await ler<Array<{ id: string; status: string | null }>>(
    admin.from("service_orders").select("id, status").eq("quote_status", "awaiting_deposit").limit(200),
    "os orçamentos aguardando o sinal",
  ) ?? []).filter((o) => o.status !== "cancelled");
  const elegiveis: Array<{ id: string; desde: string }> = [];
  for (const o of ordens) {
    const desde = await aguardandoSinalDesde(admin, o.id);
    if (!desde) continue;
    if (diasUteisDesde(desde, p.hoje) < DIAS_UTEIS_ANTES_DO_LEMBRETE) continue;
    if (diasEntre(desde, p.hoje) > MAX_DIAS_AGUARDANDO_SINAL) continue;
    elegiveis.push({ id: o.id, desde });
  }
  if (!elegiveis.length) return { propostas: [], pulados: [], jaPedidas: 0 };

  const pedidos = await ler<Array<{ payload: Record<string, unknown> | null; status: string | null; expires_at: string | null }>>(
    admin.from("ai_operator_pending_actions").select("payload, status, expires_at")
      .eq("action_name", ACAO_DO_LEMBRETE_DO_SINAL).in("payload->>service_order_id", elegiveis.map((o) => o.id)),
    "os pedidos de lembrete do sinal já feitos",
  ) ?? [];
  const agora = (p.agora ?? new Date()).toISOString();
  const jaPedido = new Set<string>();
  for (const x of pedidos) {
    if (x.status === "expired" || (x.status === "pending" && !!x.expires_at && x.expires_at < agora)) continue;
    const desde = String((x.payload?.[CHAVE_DO_RETRATO] as Record<string, unknown> | undefined)?.desde ?? "");
    jaPedido.add(`${String(x.payload?.service_order_id ?? "")}:${desde}`);
  }
  const novas = elegiveis.filter((o) => !jaPedido.has(`${o.id}:${o.desde}`));
  if (!novas.length) return { propostas: [], pulados: [], jaPedidas: elegiveis.length };

  const pre = p.pre ?? await lerPreLeituraDoVencimento(admin);
  const propostas: LembreteDoSinal[] = [];
  const pulados: Array<{ ordem: string; motivo: string }> = [];
  for (const o of novas) {
    const l = await montarLembreteDoSinal(admin, admin, { service_order_id: o.id }, pre);
    if (lembreteDoSinalRecusado(l)) pulados.push({ ordem: o.id, motivo: l.error });
    else propostas.push(l);
  }
  return { propostas, pulados, jaPedidas: elegiveis.length - novas.length };
}

/** O título da pendência (o que o sino e o "próximo pedido" mostram). */
export function tituloDoLembreteDeVencimento(l: LembreteDeVencimento): string {
  return `Lembrete de vencimento para ${l.nomeDoCliente}`;
}

/** A pergunta que vai ao dono no WhatsApp (a primeira da leva; as outras encadeiam no "sim"/"não"). */
/** `semPin` (confirmação pela origem, seguimento de 081e31dd): o dono, com a chave ligada, aprova só com o *sim*. */
export function perguntaDoVencimento(l: LembreteDeVencimento, teste: boolean, total: number, semPin = false): string {
  const cabeca = total > 1 ? `Lembretes antes do vencimento para aprovar hoje: ${total}. O primeiro:\n\n` : "";
  // Sem "sim" no exemplo de ajuste: "sim mas troca…" (sem vírgula) é lido como aprovação pelo canal.
  return `${cabeca}Posso mandar este lembrete a ${l.nomeDoCliente}?\n\n${cartaoDoLembreteDeVencimento(l, { teste })}\n\n` +
    `Para mudar a mensagem, diga só o que mudar (ex.: "tira o emoji").${notaDeConfirmacao("high", semPin)}`;
}

/** A referência que fica no histórico da conversa: o assistente precisa do id da conta para refazer o pedido. */
export function referenciaDoVencimento(l: LembreteDeVencimento): string {
  return `[lembrete de vencimento — ${ACAO_DO_LEMBRETE_DE_VENCIMENTO}: receivable_id=${l.conta.id}]`;
}

/** Um pedido da leva, de qualquer tipo: o que vira pendência e pergunta. */
interface PedidoDaLeva {
  acao: string;
  motivoDoRisco: string;
  titulo: string;
  cartao: string;
  payload: Record<string, unknown>;
  referencia: string;
  /** a conta ou a promessa, para o registro */
  alvo: string;
}

/** Um lembrete da leva: vencimento, promessa ou sinal. */
export type LembreteDaLeva = LembreteDeVencimento | LembreteDePromessa | LembreteDoSinal;

const ehPromessa = (l: LembreteDaLeva): l is LembreteDePromessa => "contatoId" in l;
const ehSinal = (l: LembreteDaLeva): l is LembreteDoSinal => "ordem" in l && "pix" in l;
const ehVencimento = (l: LembreteDaLeva): l is LembreteDeVencimento => !ehPromessa(l) && !ehSinal(l);

function pedidoDaLeva(l: LembreteDaLeva, teste: boolean): PedidoDaLeva {
  if (ehSinal(l)) {
    return {
      acao: ACAO_DO_LEMBRETE_DO_SINAL,
      motivoDoRisco: "Mensagem a cliente em nome da empresa, com valor e chave Pix (lembrete do sinal do orçamento).",
      titulo: tituloDoLembreteDoSinal(l),
      cartao: cartaoDoLembreteDoSinal(l, { teste }),
      payload: { service_order_id: l.ordem.id, [CHAVE_DO_RETRATO]: retratoDoLembreteDoSinal(l) },
      referencia: referenciaDoSinal(l),
      alvo: l.ordem.id,
    };
  }
  if (ehPromessa(l)) {
    return {
      acao: ACAO_DO_LEMBRETE_DE_PROMESSA,
      motivoDoRisco: "Mensagem a cliente em nome da empresa, com valor (lembrete da promessa de pagamento).",
      titulo: tituloDoLembreteDePromessa(l),
      cartao: cartaoDoLembreteDePromessa(l, { teste }),
      payload: { contato_id: l.contatoId, [CHAVE_DO_RETRATO]: retratoDoLembreteDePromessa(l) },
      referencia: referenciaDaPromessa(l),
      alvo: l.contatoId,
    };
  }
  return {
    acao: ACAO_DO_LEMBRETE_DE_VENCIMENTO,
    motivoDoRisco: "Mensagem a cliente em nome da empresa, com valor (lembrete antes do vencimento).",
    titulo: tituloDoLembreteDeVencimento(l),
    cartao: cartaoDoLembreteDeVencimento(l, { teste }),
    payload: { receivable_id: l.conta.id, [CHAVE_DO_RETRATO]: retratoDoLembreteDeVencimento(l) },
    referencia: referenciaDoVencimento(l),
    alvo: l.conta.id,
  };
}

/** A pergunta da primeira de uma leva que tem promessa (só vencimento: perguntaDoVencimento, o texto de sempre). */
export function perguntaDaLeva(l: LembreteDaLeva, teste: boolean, total: number, semPin = false): string {
  if (ehVencimento(l) && total === 1) return perguntaDoVencimento(l, teste, total, semPin);
  const cabeca = total > 1 ? `Lembretes a clientes para aprovar hoje: ${total}. O primeiro:\n\n` : "";
  const cartao = ehSinal(l) ? cartaoDoLembreteDoSinal(l, { teste })
    : ehPromessa(l) ? cartaoDoLembreteDePromessa(l, { teste }) : cartaoDoLembreteDeVencimento(l, { teste });
  return `${cabeca}Posso mandar este lembrete a ${l.nomeDoCliente}?\n\n${cartao}\n\n` +
    `Para mudar a mensagem, diga só o que mudar (ex.: "tira o emoji").${notaDeConfirmacao("high", semPin)}`;
}

/** Cria as pendências (na ordem), guarda a primeira na sessão, deixa o histórico e pergunta a primeira ao dono. */
export async function pedirSimAoDono(
  admin: Db,
  dono: { id: string; phone: string },
  sessao: string,
  metadata: Record<string, unknown>,
  propostas: LembreteDaLeva[],
  /** semPin: confirmação pela origem (seguimento de 081e31dd), a chave ligada; quem aprova é o dono, do número dele. */
  p: { teste: boolean; conversaLigada: boolean; agora: Date; semPin?: boolean },
): Promise<string[]> {
  const expira = new Date(p.agora.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const soVencimento = propostas.every(ehVencimento);
  const pedidos = propostas.map((l) => pedidoDaLeva(l, p.teste));
  // Um insert só (tudo ou nada): pendência criada sem a pergunta contaria como "já pedida" e a conta não seria perguntada.
  const { data, error } = await admin.from("ai_operator_pending_actions").insert(pedidos.map((x) => ({
    session_id: sessao,
    requested_by_user_id: dono.id,
    action_name: x.acao,
    risk_level: "high",
    risk_reason: x.motivoDoRisco,
    title: x.titulo,
    summary: x.cartao,
    payload: x.payload,
    status: "pending",
    expires_at: expira,
  }))).select("id");
  const ids = ((data ?? []) as Array<{ id: string }>).map((x) => x.id);
  if (error || ids.length !== propostas.length) throw new Error(`Falha ao criar os pedidos do lembrete: ${error?.message ?? "sem id"}`);

  const primeira = propostas[0];
  const semPin = p.semPin === true;
  const pergunta = soVencimento
    ? perguntaDoVencimento(primeira as LembreteDeVencimento, p.teste, propostas.length, semPin)
    : perguntaDaLeva(primeira, p.teste, propostas.length, semPin);
  const { error: eS } = await admin.from("ai_operator_sessions").update({
    metadata: { ...metadata, pending_confirm_action_id: ids[0], pin_attempts: 0, pendencia_herdada: false },
    last_activity_at: p.agora.toISOString(),
  }).eq("id", sessao);
  if (eS) throw new Error(`Falha ao guardar o pedido na conversa do dono: ${eS.message}`);
  // No histórico, com os ids: se o dono pedir ajuste, o assistente refaz o pedido. Em par (a janela do histórico começa
  // numa fala "user"); a marca 🤖 diz que não foi o dono que escreveu. Horários explícitos para a ordem não empatar.
  const t0 = p.agora.getTime();
  const { error: eH } = await admin.from("ai_operator_messages").insert([
    {
      session_id: sessao, role: "user", source: "whatsapp", created_at: new Date(t0).toISOString(),
      content: soVencimento
        ? `🤖 Lembretes antes do vencimento (aviso automático da rotina receivable-reminders): ${propostas.length} para aprovar.`
        : `🤖 Lembretes a clientes — vencimento, promessa e sinal (aviso automático da rotina receivable-reminders): ${propostas.length} para aprovar.`,
    },
    {
      session_id: sessao, role: "assistant", source: "whatsapp", created_at: new Date(t0 + 1).toISOString(),
      content: `${pergunta}\n\n${pedidos.map((x) => x.referencia).join("\n")}`,
    },
  ]);
  if (eH) console.error("[receivable-reminders] histórico não gravado", eH.message);
  // A pergunta é a confirmação de uma pendência do assistente: entra no registro como tal (o "sim"/"não" vai para ela).
  await enviarComRegistro(
    admin, dono.phone, pergunta,
    { acao: "registrar", tipo: "confirmacao", referencia_id: ids[0], titulo: pedidos[0].titulo },
    { ligada: p.conversaLigada, origem: "assistente" },
  );
  await admin.from("ai_operator_audit").insert({
    session_id: sessao, actor_user_id: dono.id, actor_kind: "system",
    event_type: soVencimento ? "lembretes_de_vencimento:propostos" : "lembretes_a_clientes:propostos",
    event_category: "data",
    payload: soVencimento
      ? { pendencias: ids, contas: propostas.map((l) => (l as LembreteDeVencimento).conta.id) }
      : { pendencias: ids, alvos: pedidos.map((x) => ({ acao: x.acao, id: x.alvo })) },
  });
  return ids;
}

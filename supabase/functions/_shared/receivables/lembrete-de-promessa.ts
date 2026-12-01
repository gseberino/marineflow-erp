// O lembrete da PROMESSA de pagamento (cobrança, fatia 4b — dono, 01/12/2026: "Quero que envie lembrete alguns dias antes ou
// um dia antes da data prometida, e também no dia do vencimento", e os dois textos aprovados como estão).
//
// Quando o cliente prometeu pagar numa data (collection_contacts 'payment_promised' + promised_date), a rodada
// receivable-reminders pergunta ao dono, na VÉSPERA e no DIA da promessa, se manda o lembrete ao cliente — com o "sim"
// dele, como o lembrete antes do vencimento. A promessa não segura a cobrança: é só o lembrete.
//
// Esta parte lê e confere — a rodada, o cartão e a tool (enviar_lembrete_de_promessa) perguntam a MESMA coisa:
//   · a promessa: é 'payment_promised', a data é amanhã (véspera) ou hoje (dia), e é a mais nova do cliente;
//   · a cobrança onde está: aberta;
//   · o cliente: do cadastro, não genérico, sem opt-out, com telefone válido;
//   · o dinheiro: o vencido em aberto do cliente (contas que não são sinal, com saldo, vencimento até hoje) — sem nada, não
//     há o que lembrar; com entrada do cliente esperando no Extrato, não lembra ("só se o dinheiro não entrou"); abaixo do
//     piso (Configurações), não lembra.
// Recusa de negócio = { error } com a frase pronta; leitura que falha LANÇA.
import { telefoneLegivel, telefoneParaEnvio } from "../ai/tools/agendamento.ts";
import { AVISO_DE_FIXO, pareceTelefoneFixo } from "../ai/phone.ts";
import { chaveDeEnvio, diaLocal } from "../whatsapp/idempotencia.ts";
import { emReaisDoLembrete, lerPreLeituraDoVencimento, type PreLeituraDoVencimento, somarDias } from "./lembrete-de-vencimento.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** O nome da tool que o "sim" executa (e da pendência que a rodada cria). */
export const ACAO_DO_LEMBRETE_DE_PROMESSA = "enviar_lembrete_de_promessa";

/** O relógio do lembrete (os testes trocam). */
export const relogioDoLembreteDePromessa = { agora: () => new Date() };

export const SEM_CARGO_DO_LEMBRETE_DE_PROMESSA = "Só administrador ou financeiro manda lembrete de promessa ao cliente.";
export const SEM_RETRATO_DO_LEMBRETE_DE_PROMESSA =
  "Nada foi enviado: este pedido não guardou o que você aprovou (a promessa, o valor, o número e a mensagem). Peça de novo que eu confiro e mostro.";

/** véspera = a promessa é amanhã; dia = é hoje. */
export type EtapaDaPromessa = "vespera" | "dia";

/** O lembrete resolvido: o que o cartão mostra, o retrato guarda e o envio manda. */
export interface LembreteDePromessa {
  contatoId: string;
  cobranca: { id: string; status: string | null };
  clienteId: string;
  nomeDoCliente: string;
  /** aaaa-mm-dd */
  prometidoPara: string;
  etapa: EtapaDaPromessa;
  /** o vencido em aberto do cliente hoje */
  valor: number;
  /** "OS-00131 e OS-00136" */
  descricao: string;
  telefone: string;
  texto: string;
  frasePropria: boolean;
}

const ehUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const centavos = (v: unknown) => Math.round(Number(v ?? 0) * 100);

/** "05/12" a partir de aaaa-mm-dd. */
function ddmm(dia: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dia);
  return m ? `${m[3]}/${m[2]}` : "";
}

function juntar(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  if (xs.length > 3) return `${xs.slice(0, 3).join(", ")} e mais ${xs.length - 3}`;
  return `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;
}

/**
 * Os textos ao cliente APROVADOS pelo dono em 01/12/2026 ("2. Lembrete da promessa: aprovo os dois textos como estão").
 * Não mude nada aqui sem a aprovação dele. Pura.
 */
export function mensagemDoLembreteDePromessa(p: { nome: string; valor: number; descricao: string; prometidoPara: string; etapa: EtapaDaPromessa; empresa: string }): string {
  const inicio = `Olá ${p.nome}! 👋 Lembrando do pagamento de *${emReaisDoLembrete(p.valor)}* referente a *${p.descricao}*, `;
  return p.etapa === "vespera"
    ? `${inicio}combinado para amanhã (*${ddmm(p.prometidoPara)}*). Qualquer dúvida, é só chamar. — *${p.empresa}*`
    : `${inicio}combinado para hoje (*${ddmm(p.prometidoPara)}*). Se já pagou, desconsidere esta mensagem. — *${p.empresa}*`;
}

/** A etapa de hoje para uma promessa; null = a promessa não é nem amanhã nem hoje. */
export function etapaDaPromessa(prometidoPara: string, hoje: string): EtapaDaPromessa | null {
  if (prometidoPara === hoje) return "dia";
  if (prometidoPara === somarDias(hoje, 1)) return "vespera";
  return null;
}

async function ler<T>(consulta: PromiseLike<{ data: unknown; error: unknown }>, oQue: string): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw new Error(`Não consegui ler ${oQue}: ${(error as { message?: string })?.message ?? error}`);
  return data as T;
}

/** Lê e confere tudo. `db`: as leituras (admin no cartão e na rodada, sb na execução); `admin`: piso, empresa e Extrato. */
export async function montarLembreteDePromessa(
  db: Db, admin: Db, args: Record<string, unknown> | undefined, pre?: PreLeituraDoVencimento,
): Promise<LembreteDePromessa | { error: string }> {
  const id = String(args?.contato_id ?? "").trim();
  if (!ehUuid(id)) return { error: "Diga qual promessa (o contato_id do pedido) recebe o lembrete." };
  const contato = await ler<{ id: string; collection_id: string; contact_type: string; promised_date: string | null; created_at: string } | null>(
    db.from("collection_contacts").select("id, collection_id, contact_type, promised_date, created_at").eq("id", id).maybeSingle(),
    "a promessa",
  );
  if (!contato) return { error: "Promessa não encontrada." };
  const prometidoPara = String(contato.promised_date ?? "").slice(0, 10);
  if (contato.contact_type !== "payment_promised" || !/^\d{4}-\d{2}-\d{2}$/.test(prometidoPara)) {
    return { error: "Este contato não é uma promessa de pagamento com data." };
  }
  const hoje = diaLocal(relogioDoLembreteDePromessa.agora());
  const etapa = etapaDaPromessa(prometidoPara, hoje);
  if (!etapa) return { error: `A promessa é para ${ddmm(prometidoPara)}: o lembrete só sai na véspera e no dia.` };

  const cobranca = await ler<{ id: string; client_id: string | null; status: string | null } | null>(
    db.from("collections").select("id, client_id, status").eq("id", contato.collection_id).maybeSingle(), "a cobrança da promessa",
  );
  if (!cobranca) return { error: "A cobrança desta promessa não foi encontrada." };
  if (cobranca.status === "paid" || cobranca.status === "cancelled") {
    return { error: `A cobrança desta promessa está ${cobranca.status === "paid" ? "paga" : "cancelada"}: não há o que lembrar.` };
  }
  if (!cobranca.client_id) return { error: "A cobrança desta promessa não está ligada a um cliente do cadastro." };

  // A promessa mais nova do cliente é a que vale (ele pode ter combinado outra data depois).
  const cobrancasDoCliente = await ler<Array<{ id: string }>>(
    db.from("collections").select("id").eq("client_id", cobranca.client_id).limit(200), "as cobranças do cliente",
  ) ?? [];
  const promessas = await ler<Array<{ id: string; promised_date: string | null; created_at: string }>>(
    db.from("collection_contacts").select("id, promised_date, created_at")
      .in("collection_id", cobrancasDoCliente.map((c) => c.id)).eq("contact_type", "payment_promised").limit(500),
    "as promessas do cliente",
  ) ?? [];
  const maisNova = promessas.filter((p) => p.id !== contato.id && String(p.created_at) > String(contato.created_at))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  if (maisNova) {
    return { error: `Há uma promessa mais nova deste cliente${maisNova.promised_date ? ` (para ${ddmm(String(maisNova.promised_date))})` : ""}: vale ela.` };
  }

  const cliente = await ler<{ id: string; name: string | null; display_name: string | null; whatsapp: string | null; phone: string | null; opt_out_whatsapp: boolean | null; generico: boolean | null } | null>(
    db.from("clients").select("id, name, display_name, whatsapp, phone, opt_out_whatsapp, generico").eq("id", cobranca.client_id).maybeSingle(),
    "o cadastro do cliente",
  );
  if (!cliente) return { error: "O cadastro do cliente desta promessa não foi encontrado." };
  const nomeDoCliente = String(cliente.display_name ?? "").trim() || String(cliente.name ?? "").trim() || "cliente";
  if (cliente.generico) return { error: `O cadastro ${nomeDoCliente} é genérico, sem CPF/CNPJ: não recebe lembrete.` };

  const contas = (await ler<Array<{ id: string; service_order_id: string | null; description: string | null; due_date: string | null; balance_amount: number | string | null; is_deposit: boolean | null }>>(
    db.from("receivables").select("id, service_order_id, description, due_date, balance_amount, is_deposit")
      .eq("client_id", cobranca.client_id).in("status", ["pending", "partially_paid"]).limit(200),
    "as contas a receber do cliente",
  ) ?? []).filter((c) => !c.is_deposit && Number(c.balance_amount ?? 0) > 0 && !!c.due_date && String(c.due_date).slice(0, 10) <= hoje)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
  const valor = contas.reduce((s, c) => s + centavos(c.balance_amount), 0) / 100;
  if (!(valor > 0)) return { error: `${nomeDoCliente} não tem conta vencida em aberto: não há o que lembrar (já pagou?).` };

  const p = pre ?? await lerPreLeituraDoVencimento(admin);
  const esperando = p.esperando.get(cobranca.client_id) ?? [];
  if (esperando.length) {
    const lista = esperando.map((e) => `${emReaisDoLembrete(e.valor)}${e.data ? ` de ${ddmm(e.data)}` : ""}`).join(", ");
    return { error: `Este cliente tem entrada esperando no Extrato (${lista}): pode ser o pagamento prometido. Confira no Extrato antes de lembrar.` };
  }
  if (p.piso > 0 && valor < p.piso) {
    return { error: `${emReaisDoLembrete(valor)} fica abaixo do piso de ${emReaisDoLembrete(p.piso)} (Configurações): sem lembrete por WhatsApp.` };
  }
  if (cliente.opt_out_whatsapp) return { error: "Este cliente pediu para não receber mensagens no WhatsApp (opt-out)." };
  const telefone = telefoneParaEnvio(cliente.whatsapp || cliente.phone || "");
  if (!telefone) return { error: "Sem telefone válido no cadastro do cliente para mandar o lembrete." };

  // "referente a …": os números das OS das contas vencidas (sem OS, a descrição da conta).
  const osIds = [...new Set(contas.map((c) => c.service_order_id).filter((x): x is string => !!x))];
  const numeros = new Map<string, string>();
  if (osIds.length) {
    const lidas = await ler<Array<{ id: string; service_order_number: string | null }>>(
      db.from("service_orders").select("id, service_order_number").in("id", osIds), "as OS das contas",
    ) ?? [];
    for (const o of lidas) if (o.service_order_number) numeros.set(String(o.id), o.service_order_number);
  }
  const itens = [...new Set(contas.map((c) =>
    (c.service_order_id && numeros.get(c.service_order_id)) || String(c.description ?? "").trim() || "cobrança pendente"
  ))];
  const descricao = juntar(itens);
  const frase = String(args?.custom_message ?? "").trim();
  const primeiroNome = String(cliente.name ?? "").trim().split(/\s+/)[0] || "Cliente";
  const texto = frase || mensagemDoLembreteDePromessa({ nome: primeiroNome, valor, descricao, prometidoPara, etapa, empresa: p.empresa });
  return {
    contatoId: contato.id, cobranca: { id: cobranca.id, status: cobranca.status }, clienteId: cobranca.client_id, nomeDoCliente,
    prometidoPara, etapa, valor, descricao, telefone, texto, frasePropria: !!frase,
  };
}

export function lembreteDePromessaRecusado(l: LembreteDePromessa | { error: string }): l is { error: string } {
  return typeof (l as { error?: unknown }).error === "string";
}

const ROTULO_DA_ETAPA: Record<EtapaDaPromessa, string> = { vespera: "véspera", dia: "no dia" };

/** O cartão do "sim": quem recebe, o número inteiro, a promessa, o valor conferido e a mensagem EXATA. */
export function cartaoDoLembreteDePromessa(l: LembreteDePromessa, p: { teste?: boolean } = {}): string {
  const linhas = [
    `Lembrete da PROMESSA (${ROTULO_DA_ETAPA[l.etapa]}) para *${l.nomeDoCliente}* — WhatsApp ${telefoneLegivel(l.telefone)}`,
    `Prometeu pagar ${l.etapa === "dia" ? "hoje" : "amanhã"} (${ddmm(l.prometidoPara)}) · vencido em aberto *${emReaisDoLembrete(l.valor)}* (${l.descricao}) · nada dele esperando no Extrato`,
    `Mensagem que vai ao cliente:\n${l.texto}`,
  ];
  if (l.frasePropria) linhas.push(`- Atenção: a frase é sua — confira se o valor (${emReaisDoLembrete(l.valor)}) e a data (${ddmm(l.prometidoPara)}) estão certos.`);
  if (pareceTelefoneFixo(l.telefone)) linhas.push(`- ${AVISO_DE_FIXO}`);
  if (p.teste) linhas.push("- ⚠️ Modo de teste ligado: vai para o número de teste, não para o cliente.");
  return linhas.join("\n");
}

/** O retrato que o "sim" aprova. */
export function retratoDoLembreteDePromessa(l: LembreteDePromessa): Record<string, unknown> {
  return { contato: l.contatoId, etapa: l.etapa, telefone: l.telefone, valor: l.valor, texto: l.texto };
}

/** O que mudou entre o retrato aprovado e agora, em português; null = nada. */
export function oQueMudouNoLembreteDePromessa(retrato: Record<string, unknown>, agora: LembreteDePromessa): string | null {
  const novo = retratoDoLembreteDePromessa(agora);
  if (retrato.contato !== novo.contato) return "a promessa do pedido não é a mesma";
  if (retrato.etapa !== novo.etapa) return `o dia mudou (o pedido era da ${ROTULO_DA_ETAPA[retrato.etapa as EtapaDaPromessa] ?? "outra etapa"}, agora é ${ROTULO_DA_ETAPA[agora.etapa]})`;
  if (retrato.telefone !== novo.telefone) return "o telefone de destino mudou";
  if (centavos(retrato.valor) !== centavos(novo.valor)) {
    return `o valor mudou (era ${emReaisDoLembrete(Number(retrato.valor))}, agora ${emReaisDoLembrete(agora.valor)})`;
  }
  if (retrato.texto !== novo.texto) return "o texto da mensagem mudou";
  return null;
}

/** A chave do envio: uma por promessa e etapa ("já saiu" não sai de novo), com ":teste" quando desviado. */
export function chaveDoLembreteDePromessa(contatoId: string, etapa: EtapaDaPromessa, desviadoPorTeste: boolean): string {
  return chaveDeEnvio("lembrete-promessa", contatoId, etapa, desviadoPorTeste ? "teste" : null);
}

/** O cartão do "sim" pedido pelo assistente (buildPendingSummary): "⚠️ …" numa linha = recusa, sem pendência. */
export async function resumirLembreteDePromessa(admin: Db, args: Record<string, unknown>, p: { teste?: boolean } = {}): Promise<string> {
  const l = await montarLembreteDePromessa(admin, admin, args);
  if (lembreteDePromessaRecusado(l)) return `⚠️ ${l.error.replace(/\s*\n+\s*/g, " ")}`;
  return cartaoDoLembreteDePromessa(l, p);
}

/** O retrato para a pendência do assistente; null = não deu para conferir (o cartão recusa). */
export async function retratoDaPendenciaDaPromessa(admin: Db, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const l = await montarLembreteDePromessa(admin, admin, args);
    return lembreteDePromessaRecusado(l) ? null : retratoDoLembreteDePromessa(l);
  } catch {
    return null;
  }
}

/** O título da pendência. */
export function tituloDoLembreteDePromessa(l: LembreteDePromessa): string {
  return `Lembrete da promessa para ${l.nomeDoCliente}`;
}

/** A referência que fica no histórico da conversa: o assistente precisa do id para refazer o pedido. */
export function referenciaDaPromessa(l: LembreteDePromessa): string {
  return `[lembrete da promessa — ${ACAO_DO_LEMBRETE_DE_PROMESSA}: contato_id=${l.contatoId}]`;
}

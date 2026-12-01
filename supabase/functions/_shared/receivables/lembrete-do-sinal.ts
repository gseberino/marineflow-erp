// O lembrete do SINAL ao cliente (cobrança — dono, 01/12/2026: "1. Lembrete do sinal: opção A (lembrete ao cliente depois
// de 2 dias úteis aguardando o sinal, só com o meu "sim"). Mas também quero receber um aviso." e "4. Lembrete do sinal: COM
// a chave Pix, para o cliente já receber os dados para pagar. Use a chave Pix que já está cadastrada no sistema").
//
// O sinal não tem conta a receber enquanto não é pago (register_deposit_and_convert cria a conta já paga): o estado é o
// orçamento em quote_status 'awaiting_deposit'. O aviso ao dono já sai na manhã ("aprovado, e o sinal não veio desde…",
// secretario-candidatos.ts); a pendência desta rotina é o segundo aviso, com o "sim" para mandar ao cliente.
//
// Esta parte lê e confere — a rodada receivable-reminders, o cartão e a tool (enviar_lembrete_do_sinal) perguntam a MESMA
// coisa:
//   · o orçamento: aguardando o sinal, não cancelado, sem sinal pago; desde quando (a última virada para awaiting_deposit
//     no audit_log — sem ela não se sabe, não lembra); 2 dias úteis (seg–sex) completos desde então;
//   · o valor: expectedDepositAmount (a MESMA conta do botão "Receber sinal" e da conciliação);
//   · o cliente: do cadastro, não genérico, sem opt-out, com telefone válido; sem entrada dele esperando no Extrato (pode
//     ser o sinal — confere antes);
//   · a chave Pix das Configurações (app_settings.pix_key); sem ela, não lembra.
// Recusa de negócio = { error } com a frase pronta; leitura que falha LANÇA.
import { telefoneLegivel, telefoneParaEnvio } from "../ai/tools/agendamento.ts";
import { AVISO_DE_FIXO, pareceTelefoneFixo } from "../ai/phone.ts";
import { chaveDeEnvio, diaLocal } from "../whatsapp/idempotencia.ts";
import { expectedDepositAmount } from "../banking/quote-deposit.ts";
import { emReaisDoLembrete, lerPreLeituraDoVencimento, type PreLeituraDoVencimento } from "./lembrete-de-vencimento.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export const ACAO_DO_LEMBRETE_DO_SINAL = "enviar_lembrete_do_sinal";
export const relogioDoLembreteDoSinal = { agora: () => new Date() };
export const SEM_CARGO_DO_LEMBRETE_DO_SINAL = "Só administrador ou financeiro manda lembrete de sinal ao cliente.";
export const SEM_RETRATO_DO_LEMBRETE_DO_SINAL =
  "Nada foi enviado: este pedido não guardou o que você aprovou (o orçamento, o valor, o número e a mensagem). Peça de novo que eu confiro e mostro.";

/** Dias úteis (seg–sex) completos aguardando o sinal antes do lembrete. */
export const DIAS_UTEIS_ANTES_DO_LEMBRETE = 2;

export interface LembreteDoSinal {
  ordem: { id: string; numero: string };
  clienteId: string;
  nomeDoCliente: string;
  /** aaaa-mm-dd: o dia (de Brasília) em que passou a aguardar o sinal */
  aguardandoDesde: string;
  diasUteis: number;
  valor: number;
  pix: string;
  telefone: string;
  texto: string;
  frasePropria: boolean;
}

const ehUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const centavos = (v: unknown) => Math.round(Number(v ?? 0) * 100);

function ddmm(dia: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dia);
  return m ? `${m[3]}/${m[2]}` : "";
}

/** Dias de seg a sex DEPOIS de `desde` até `hoje` (inclusive). Pura. */
export function diasUteisDesde(desde: string, hoje: string): number {
  let n = 0;
  const d = new Date(`${desde}T12:00:00Z`);
  const fim = new Date(`${hoje}T12:00:00Z`);
  for (let i = 0; i < 400 && d < fim; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const ds = d.getUTCDay();
    if (ds !== 0 && ds !== 6) n++;
  }
  return n;
}

/**
 * O texto ao cliente: o proposto ao dono em 01/12/2026 ("Olá {nome}! 👋 Obrigado por aprovar o orçamento *ORÇ-xxxxx*. Para
 * agendarmos o serviço, falta o sinal de *R$ X*. Qualquer dúvida, é só chamar.") + a linha do Pix que ele pediu, a MESMA do
 * extrato do cliente (src/lib/client-statement.ts). Não mude sem a aprovação dele. Pura.
 */
export function mensagemDoLembreteDoSinal(p: { nome: string; numero: string; valor: number; pix: string; empresa: string }): string {
  return `Olá ${p.nome}! 👋 Obrigado por aprovar o orçamento *${p.numero}*. Para agendarmos o serviço, falta o sinal de *${emReaisDoLembrete(p.valor)}*.\n\n` +
    `💠 Para pagar por Pix, use a chave: *${p.pix}*\n\n` +
    `Qualquer dúvida, é só chamar. — *${p.empresa}*`;
}

async function ler<T>(consulta: PromiseLike<{ data: unknown; error: unknown }>, oQue: string): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw new Error(`Não consegui ler ${oQue}: ${(error as { message?: string })?.message ?? error}`);
  return data as T;
}

const COLUNAS_DO_ORCAMENTO = "id, service_order_number, quote_status, status, client_id, grand_total, " +
  "labor_cost_total, parts_cost_total, operational_cost_total, travel_cost_total, subcontract_cost_total, is_travel_billable, " +
  "discount_amount, tax_amount, custom_payment_installments, payment_condition_preset_id, payment_conditions";

/** O dia (de Brasília) da última virada para awaiting_deposit; null = sem registro. Lê pelo admin (audit_log tem RLS). */
export async function aguardandoSinalDesde(admin: Db, ordemId: string): Promise<string | null> {
  const linhas = await ler<Array<{ changed_at: string; previous_value: Record<string, unknown> | null; new_value: Record<string, unknown> | null }>>(
    admin.from("audit_log").select("changed_at, previous_value, new_value")
      .eq("table_name", "service_orders").eq("record_id", ordemId).eq("new_value->>quote_status", "awaiting_deposit")
      .order("changed_at", { ascending: false }).limit(50),
    "o histórico do orçamento",
  ) ?? [];
  const virada = linhas
    .filter((l) => (l.previous_value ?? {}).quote_status !== "awaiting_deposit")
    .sort((a, b) => String(b.changed_at).localeCompare(String(a.changed_at)))[0];
  return virada ? diaLocal(new Date(virada.changed_at)) : null;
}

/** Lê e confere tudo. `db`: leituras do orçamento e do cliente; `admin`: histórico, configurações e Extrato. */
export async function montarLembreteDoSinal(
  db: Db, admin: Db, args: Record<string, unknown> | undefined, pre?: PreLeituraDoVencimento,
): Promise<LembreteDoSinal | { error: string }> {
  const id = String(args?.service_order_id ?? "").trim();
  if (!ehUuid(id)) return { error: "Diga qual orçamento (o service_order_id do pedido) recebe o lembrete do sinal." };
  // deno-lint-ignore no-explicit-any
  const q = await ler<any>(db.from("service_orders").select(COLUNAS_DO_ORCAMENTO).eq("id", id).maybeSingle(), "o orçamento");
  if (!q) return { error: "Orçamento não encontrado." };
  const numero = String(q.service_order_number ?? "orçamento");
  if (q.status === "cancelled") return { error: `O ${numero} está cancelado.` };
  if (q.quote_status !== "awaiting_deposit") return { error: `O ${numero} não está aguardando o sinal.` };
  const pagos = await ler<Array<{ id: string }>>(
    db.from("receivables").select("id").eq("service_order_id", id).eq("is_deposit", true).eq("status", "paid").limit(1), "o sinal do orçamento",
  ) ?? [];
  if (pagos.length) return { error: `O sinal do ${numero} já está pago.` };
  if (!q.client_id) return { error: `O ${numero} não tem cliente do cadastro.` };

  const desde = await aguardandoSinalDesde(admin, id);
  if (!desde) return { error: `Não sei desde quando o ${numero} aguarda o sinal (sem registro da aprovação): não lembro.` };
  const hoje = diaLocal(relogioDoLembreteDoSinal.agora());
  const diasUteis = diasUteisDesde(desde, hoje);
  if (diasUteis < DIAS_UTEIS_ANTES_DO_LEMBRETE) {
    return { error: `O ${numero} aguarda o sinal desde ${ddmm(desde)}: o lembrete só sai depois de ${DIAS_UTEIS_ANTES_DO_LEMBRETE} dias úteis.` };
  }

  // A condição do orçamento: a pré-cadastrada (pelo id; sem ele, pelo rótulo); sem ela, a avulsa — a mesma precedência da
  // conciliação (_shared/banking/candidatos.ts) e do botão "Receber sinal".
  const presets = await ler<Array<{ id: string; label: string; installments: unknown }>>(
    admin.from("payment_condition_presets").select("id, label, installments"), "as condições de pagamento",
  ) ?? [];
  const preset = presets.find((p) => p.id === q.payment_condition_preset_id) ?? presets.find((p) => p.label === String(q.payment_conditions ?? ""));
  const installments = Array.isArray(preset?.installments) ? preset!.installments
    : (Array.isArray(q.custom_payment_installments) ? q.custom_payment_installments : null);
  const cfg = await ler<Array<{ key: string; value: unknown }>>(
    admin.from("app_settings").select("key, value").in("key", ["quote_deposit_percentage", "pix_key"]), "as configurações (sinal e Pix)",
  ) ?? [];
  const config = Object.fromEntries(cfg.map((l) => [l.key, String(l.value ?? "").replace(/^"|"$/g, "").trim()]));
  // deno-lint-ignore no-explicit-any
  const esperado = expectedDepositAmount(q, installments as any, Number(config.quote_deposit_percentage) || 30);
  if (!esperado || !(esperado.amount > 0)) return { error: `Não consegui calcular o sinal do ${numero}: confira a condição de pagamento.` };
  const pix = config.pix_key ?? "";
  if (!pix) return { error: "Não há chave Pix nas Configurações: o lembrete do sinal leva a chave. Cadastre a chave e peça de novo." };

  const cliente = await ler<{ id: string; name: string | null; display_name: string | null; whatsapp: string | null; phone: string | null; opt_out_whatsapp: boolean | null; generico: boolean | null } | null>(
    db.from("clients").select("id, name, display_name, whatsapp, phone, opt_out_whatsapp, generico").eq("id", q.client_id).maybeSingle(),
    "o cadastro do cliente",
  );
  if (!cliente) return { error: "O cadastro do cliente do orçamento não foi encontrado." };
  const nomeDoCliente = String(cliente.display_name ?? "").trim() || String(cliente.name ?? "").trim() || "cliente";
  if (cliente.generico) return { error: `O cadastro ${nomeDoCliente} é genérico, sem CPF/CNPJ: não recebe lembrete.` };

  const p = pre ?? await lerPreLeituraDoVencimento(admin);
  const esperando = p.esperando.get(q.client_id) ?? [];
  if (esperando.length) {
    const lista = esperando.map((e) => `${emReaisDoLembrete(e.valor)}${e.data ? ` de ${ddmm(e.data)}` : ""}`).join(", ");
    return { error: `Este cliente tem entrada esperando no Extrato (${lista}): pode ser o sinal. Confira no Extrato antes de lembrar.` };
  }
  if (cliente.opt_out_whatsapp) return { error: "Este cliente pediu para não receber mensagens no WhatsApp (opt-out)." };
  const telefone = telefoneParaEnvio(cliente.whatsapp || cliente.phone || "");
  if (!telefone) return { error: "Sem telefone válido no cadastro do cliente para mandar o lembrete." };

  const frase = String(args?.custom_message ?? "").trim();
  const primeiroNome = String(cliente.name ?? "").trim().split(/\s+/)[0] || "Cliente";
  const texto = frase || mensagemDoLembreteDoSinal({ nome: primeiroNome, numero, valor: esperado.amount, pix, empresa: p.empresa });
  return {
    ordem: { id, numero }, clienteId: q.client_id, nomeDoCliente, aguardandoDesde: desde, diasUteis, valor: esperado.amount, pix,
    telefone, texto, frasePropria: !!frase,
  };
}

export function lembreteDoSinalRecusado(l: LembreteDoSinal | { error: string }): l is { error: string } {
  return typeof (l as { error?: unknown }).error === "string";
}

export function cartaoDoLembreteDoSinal(l: LembreteDoSinal, p: { teste?: boolean } = {}): string {
  const linhas = [
    `Lembrete do SINAL para *${l.nomeDoCliente}* — WhatsApp ${telefoneLegivel(l.telefone)}`,
    `${l.ordem.numero} aprovado, aguardando o sinal desde ${ddmm(l.aguardandoDesde)} (${l.diasUteis} dias úteis) · sinal *${emReaisDoLembrete(l.valor)}* · nada dele esperando no Extrato`,
    `Mensagem que vai ao cliente:\n${l.texto}`,
  ];
  if (l.frasePropria) linhas.push(`- Atenção: a frase é sua — confira o valor (${emReaisDoLembrete(l.valor)}) e a chave Pix.`);
  if (pareceTelefoneFixo(l.telefone)) linhas.push(`- ${AVISO_DE_FIXO}`);
  if (p.teste) linhas.push("- ⚠️ Modo de teste ligado: vai para o número de teste, não para o cliente.");
  return linhas.join("\n");
}

export function retratoDoLembreteDoSinal(l: LembreteDoSinal): Record<string, unknown> {
  return { ordem: l.ordem.id, desde: l.aguardandoDesde, telefone: l.telefone, valor: l.valor, texto: l.texto };
}

export function oQueMudouNoLembreteDoSinal(retrato: Record<string, unknown>, agora: LembreteDoSinal): string | null {
  const novo = retratoDoLembreteDoSinal(agora);
  if (retrato.ordem !== novo.ordem) return "o orçamento do pedido não é o mesmo";
  if (retrato.desde !== novo.desde) return "o orçamento voltou a aguardar o sinal noutra data";
  if (retrato.telefone !== novo.telefone) return "o telefone de destino mudou";
  if (centavos(retrato.valor) !== centavos(novo.valor)) {
    return `o valor do sinal mudou (era ${emReaisDoLembrete(Number(retrato.valor))}, agora ${emReaisDoLembrete(agora.valor)})`;
  }
  if (retrato.texto !== novo.texto) return "o texto da mensagem mudou";
  return null;
}

/** Uma por orçamento e por aprovação (voltou a aguardar noutra data = outra chave), com ":teste" quando desviado. */
export function chaveDoLembreteDoSinal(ordemId: string, desde: string, desviadoPorTeste: boolean): string {
  return chaveDeEnvio("lembrete-sinal", ordemId, desde, desviadoPorTeste ? "teste" : null);
}

export async function resumirLembreteDoSinal(admin: Db, args: Record<string, unknown>, p: { teste?: boolean } = {}): Promise<string> {
  const l = await montarLembreteDoSinal(admin, admin, args);
  if (lembreteDoSinalRecusado(l)) return `⚠️ ${l.error.replace(/\s*\n+\s*/g, " ")}`;
  return cartaoDoLembreteDoSinal(l, p);
}

export async function retratoDaPendenciaDoSinal(admin: Db, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const l = await montarLembreteDoSinal(admin, admin, args);
    return lembreteDoSinalRecusado(l) ? null : retratoDoLembreteDoSinal(l);
  } catch {
    return null;
  }
}

export function tituloDoLembreteDoSinal(l: LembreteDoSinal): string {
  return `Lembrete do sinal para ${l.nomeDoCliente}`;
}

export function referenciaDoSinal(l: LembreteDoSinal): string {
  return `[lembrete do sinal — ${ACAO_DO_LEMBRETE_DO_SINAL}: service_order_id=${l.ordem.id}]`;
}

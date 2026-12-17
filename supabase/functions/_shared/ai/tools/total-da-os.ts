// Conferência do total da OS contra as contas a receber (17/12/2026). SÓ CONFERE E AVISA.
//
// Caso Sérgio (04/12/2026): OS-00132 de R$ 1.200,00. O dono pediu "R$ 800 hoje e o saldo na quarta". O assistente
// alterou a conta a receber de 1.200 para 800 e a de 400 nunca foi criada: a OS ficou com 1.200 de total e só 800 a
// receber, sem ninguém perceber.
//
// A regra do sistema (a mesma da cascata, receivables/cascata.ts, e da tela): a soma das contas a receber NÃO
// canceladas de uma OS é o grand_total dela — sinal e saldo inclusos (o sinal é uma conta, is_deposit), desconto,
// imposto e taxa de cartão já dentro do grand_total. get_os_receivables chama essa soma de total_cobrado.
//
// Cada ferramenta que cria, altera, cancela ou muda o valor de conta a receber lê o retrato da OS ANTES e DEPOIS e,
// se depois a soma não bate com o total — e antes batia, ou a diferença mudou —, devolve um aviso curto para o modelo
// repassar ao dono. Não cria parcela, não muda valor, não mexe em nada já lançado: a leitura é só leitura e a decisão
// é do dono. Falha de leitura não derruba a ferramenta: o resultado diz que não conferiu.
//
// Não avisa à toa:
//   · OS sem conta a receber antes nem depois (orçamento, OS que ainda não concluiu);
//   · OS agrupada em outra (merged_into_id): as contas dela passaram para a OS do agrupamento;
//   · OS cancelada;
//   · diferença que já existia e não mudou (conta antiga de centavos, OS-00001 de antes do sistema).
// Cobrança de várias OS juntas (cobrar_juntas) não muda valor de conta: não passa por aqui.
import type { ToolCtx } from "./registry.ts";

/** O retrato de uma OS para a conferência, em centavos. */
export interface RetratoDoTotal {
  osId: string;
  numero: string;
  /** service_orders.grand_total, em centavos. */
  total: number;
  /** Soma de receivables.amount das contas não canceladas, em centavos. */
  soma: number;
  /** Quantas contas não canceladas. */
  contas: number;
  /** OS que não se confere: agrupada em outra ou cancelada. */
  fora: "agrupada" | "cancelada" | null;
}

const centavos = (v: unknown): number => Math.round((Number(v) || 0) * 100);
const reais = (c: number): string =>
  `R$ ${(c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Pura: o aviso (uma frase) ou null. `antes` ausente = não deu para ler antes: avisa se depois não bate.
 */
export function conferirTotalDaOs(antes: RetratoDoTotal | null | undefined, depois: RetratoDoTotal): string | null {
  if (depois.fora) return null;
  const diferenca = depois.total - depois.soma;
  if (diferenca === 0) return null;
  // OS sem conta a receber ainda (e que não tinha antes): nada a conferir.
  if (depois.contas === 0 && (!antes || antes.contas === 0)) return null;
  // A diferença já existia e a mudança não mexeu nela: não é desta mudança.
  if (antes && !antes.fora && antes.total - antes.soma === diferenca) return null;
  const base = `Atenção: a ${depois.numero} tem total ${reais(depois.total)} e as contas a receber somam ${reais(depois.soma)}`;
  return diferenca > 0 ? `${base} — faltam ${reais(diferenca)}.` : `${base} — passam ${reais(-diferenca)} do total.`;
}

export const O_QUE_FAZER_COM_O_AVISO =
  "Se o pedido do dono já incluía essa conta (ex.: 'o saldo na quarta') e ela ainda vai ser criada agora, siga com o " +
  "pedido. Senão, repasse o aviso ao dono com essas palavras e pergunte se cria a conta do saldo (ou o que ajustar). " +
  "Não corrija por conta própria: não crie conta nem mude valor sem ele pedir.";

// deno-lint-ignore no-explicit-any
type Db = any;

const ids = (lista: unknown[] | undefined): string[] =>
  [...new Set((lista ?? []).filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()))];

/** Os retratos das OS. Leitura que falha LANÇA (quem chama transforma em "não conferi"). */
export async function lerRetratosDoTotal(db: Db, osIds: string[]): Promise<Map<string, RetratoDoTotal>> {
  const mapa = new Map<string, RetratoDoTotal>();
  if (!osIds.length) return mapa;
  const { data: ordens, error: e1 } = await db.from("service_orders")
    .select("id, service_order_number, grand_total, status, merged_into_id").in("id", osIds);
  if (e1) throw new Error(`as OS (${e1.message})`);
  const { data: contas, error: e2 } = await db.from("receivables")
    .select("id, service_order_id, amount, status").in("service_order_id", osIds);
  if (e2) throw new Error(`as contas a receber (${e2.message})`);
  for (const o of (ordens ?? []) as Array<Record<string, unknown>>) {
    // Como o banco (status is distinct from 'cancelled'): conta de situação nula conta.
    const vivas = ((contas ?? []) as Array<Record<string, unknown>>)
      .filter((c) => c.service_order_id === o.id && c.status !== "cancelled");
    mapa.set(String(o.id), {
      osId: String(o.id),
      numero: String(o.service_order_number ?? "OS"),
      total: centavos(o.grand_total),
      soma: vivas.reduce((t, c) => t + centavos(c.amount), 0),
      contas: vivas.length,
      fora: o.merged_into_id ? "agrupada" : o.status === "cancelled" ? "cancelada" : null,
    });
  }
  return mapa;
}

/** As OS das contas e dos pagamentos citados. Leitura que falha LANÇA. */
async function osDasReferencias(db: Db, receivableIds: string[], paymentIds: string[]): Promise<string[]> {
  const contas = [...receivableIds];
  if (paymentIds.length) {
    const { data, error } = await db.from("payments").select("id, receivable_id").in("id", paymentIds);
    if (error) throw new Error(`os pagamentos (${error.message})`);
    for (const p of (data ?? []) as Array<Record<string, unknown>>) if (typeof p.receivable_id === "string") contas.push(p.receivable_id);
  }
  if (!contas.length) return [];
  const { data, error } = await db.from("receivables").select("id, service_order_id").in("id", [...new Set(contas)]);
  if (error) throw new Error(`as contas a receber (${error.message})`);
  return ((data ?? []) as Array<Record<string, unknown>>)
    .map((c) => c.service_order_id).filter((x): x is string => typeof x === "string" && x !== "");
}

export interface AlvosDaConferencia {
  /** OS ditas nos argumentos (service_order_id). */
  osIds?: unknown[];
  /** Contas a receber citadas: a OS de cada uma é lida do banco. */
  receivableIds?: unknown[];
  /** Pagamentos citados: a conta e a OS de cada um são lidas do banco. */
  paymentIds?: unknown[];
}

export interface PreparoDaConferencia {
  alvos: { osIds: string[]; receivableIds: string[]; paymentIds: string[] };
  /** As OS achadas antes da mudança. */
  osIds: string[];
  antes: Map<string, RetratoDoTotal> | null;
  /** O que não deu para ler antes (a conferência segue depois, sem o "antes"). */
  falha: string | null;
}

/** Lê o retrato ANTES da mudança. Nunca lança. */
export async function prepararConferenciaDoTotal(ctx: Pick<ToolCtx, "admin">, alvos: AlvosDaConferencia): Promise<PreparoDaConferencia> {
  const a = { osIds: ids(alvos.osIds), receivableIds: ids(alvos.receivableIds), paymentIds: ids(alvos.paymentIds) };
  try {
    const osIds = [...new Set([...a.osIds, ...(await osDasReferencias(ctx.admin, a.receivableIds, a.paymentIds))])];
    return { alvos: a, osIds, antes: await lerRetratosDoTotal(ctx.admin, osIds), falha: null };
  } catch (e) {
    return { alvos: a, osIds: a.osIds, antes: null, falha: e instanceof Error ? e.message : String(e) };
  }
}

/** O resultado da ferramenta é recusa ou erro: nada mudou, nada a conferir. */
function ehRecusa(r: unknown): boolean {
  if (!r || typeof r !== "object") return false;
  const o = r as Record<string, unknown>;
  return !!o.error || o.ok === false || o.nada_mudou === true;
}

/**
 * Lê o retrato DEPOIS e, se for o caso, junta ao resultado `aviso_do_total` (e o que fazer com ele). Nunca lança e
 * nunca muda o que a ferramenta fez: sem aviso, devolve o resultado como veio.
 */
export async function anexarConferenciaDoTotal<T>(ctx: Pick<ToolCtx, "admin">, preparo: PreparoDaConferencia, resultado: T): Promise<T> {
  if (ehRecusa(resultado)) return resultado;
  let avisos: string[];
  try {
    // A OS das contas é lida de novo: a conta pode ter mudado de OS (update_receivable com service_order_id).
    const depoisIds = [...new Set([
      ...preparo.osIds,
      ...preparo.alvos.osIds,
      ...(await osDasReferencias(ctx.admin, preparo.alvos.receivableIds, preparo.alvos.paymentIds)),
    ])];
    if (!depoisIds.length) {
      // Conta sem OS: nada a conferir. Mas, se nem deu para saber a OS antes, diga.
      return preparo.falha ? juntar(resultado, naoConferi(preparo.falha)) : resultado;
    }
    const depois = await lerRetratosDoTotal(ctx.admin, depoisIds);
    avisos = [...depois.values()]
      .map((d) => conferirTotalDaOs(preparo.antes ? preparo.antes.get(d.osId) ?? vazio(d) : null, d))
      .filter((x): x is string => !!x);
  } catch (e) {
    return juntar(resultado, naoConferi(e instanceof Error ? e.message : String(e)));
  }
  if (!avisos.length) return resultado;
  return juntar(resultado, { aviso_do_total: avisos.join("\n"), o_que_fazer_com_o_aviso: O_QUE_FAZER_COM_O_AVISO });
}

/** A OS que antes não tinha retrato (não estava entre as lidas): antes, sem conta nenhuma. */
const vazio = (d: RetratoDoTotal): RetratoDoTotal => ({ ...d, soma: 0, contas: 0 });

function naoConferi(motivo: string): Record<string, string> {
  return {
    aviso_do_total: `Não consegui conferir se as contas a receber da OS ainda somam o total dela (falhou a leitura de ${motivo}). ` +
      "A mudança foi feita; diga ao dono que a conferência do total não rodou.",
  };
}

function juntar<T>(resultado: T, extra: Record<string, unknown>): T {
  if (resultado && typeof resultado === "object" && !Array.isArray(resultado)) return { ...(resultado as object), ...extra } as T;
  return { resultado, ...extra } as unknown as T;
}

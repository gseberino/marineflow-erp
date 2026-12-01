// A lista "a cobrar" da semana (cobrança, fatia 4 — dono, 01/12/2026: "2. B, uma mensagem à parte na segunda").
//
// No 1º dia útil da semana, logo depois da manhã, o dono recebe UMA mensagem só com quem deve: o vencido em aberto por
// cliente, menos o dinheiro que já está no Extrato esperando baixa (a MESMA leitura da trava da cobrança,
// lerDinheiroEsperando, e a MESMA conta da previsão de caixa, aReceberNaPrevisao: a entrada cobre a conta que aponta e
// depois as do cliente, da mais antiga para a mais nova). Ao lado do nome: a promessa de pagamento registrada e o último
// aviso de cobrança. Quem tem o vencido todo coberto pelo Extrato fica numa linha à parte ("falta a baixa").
//
// Nada vai ao cliente e nada é baixado: a lista termina com o caminho de sempre ("cobra o Fulano" → o cartão com a
// mensagem e o "sim"). Sinal fica de fora (nasce pago). Sem vencido = sem mensagem.
// Interruptor: app_settings.cobranca_lista_semanal = 'off'. Uma por semana: a chave da fila cobranca_semanal:<dia>.

import { aReceberNaPrevisao, type ContaParaAPrevisao } from "./a-receber-na-previsao.ts";
import { type EntradaEsperando, lerDinheiroEsperando } from "./dinheiro-esperando.ts";
import { brl, ddmm, diasEntre, umaLinha } from "../secretario/base.ts";
import { diasUteisDaSemana } from "../secretario/turno.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** No máximo tantas linhas de cliente; o resto vira "e mais N". */
export const MAX_CLIENTES = 10;
export const CHAVE_DO_INTERRUPTOR = "cobranca_lista_semanal";
/** Promessa mais antiga do que isto (dias antes de hoje) não aparece mais. */
const PROMESSA_ATE_DIAS_ATRAS = 30;

export interface ContaAberta extends ContaParaAPrevisao {
  /** só para o nome na lista */
  nome: string | null;
}

export interface ContatoDeCobranca {
  clienteId: string;
  tipo: string;
  /** 'AAAA-MM-DD' (só na promessa) */
  prometidoPara: string | null;
  /** ISO */
  em: string;
}

export interface ClienteACobrar {
  clienteId: string | null;
  nome: string;
  aCobrar: number;
  /** a parte do vencido que já está no Extrato */
  noExtrato: number;
  contas: number;
  /** dias desde o vencimento da conta vencida mais antiga */
  maiorAtraso: number;
  promessa: string | null;
  ultimoAviso: string | null;
}

export interface ListaACobrar {
  hoje: string;
  clientes: ClienteACobrar[];
  total: number;
  /** vencido inteiro já no Extrato: falta só a baixa */
  foraPeloExtrato: string[];
}

const centavos = (v: number) => Math.round((Number(v) || 0) * 100);

/** A regra (pura). `contas`: TODAS as contas abertas (não só as vencidas): a entrada cobre a mais antiga primeiro. */
export function listaACobrar(
  contas: ContaAberta[], esperando: EntradaEsperando[], contatos: ContatoDeCobranca[], hoje: string,
): ListaACobrar {
  const cobertas = new Map(aReceberNaPrevisao(contas, esperando, hoje).contas.map((c) => [c.id, c]));
  const porCliente = new Map<string, { nome: string; clienteId: string | null; resta: number; noExtrato: number; contas: number; maisAntiga: string }>();
  for (const c of contas) {
    if (!(c.due_date < hoje)) continue; // só o vencido
    const coberta = cobertas.get(c.id);
    const noBanco = centavos(coberta?.noBanco ?? 0);
    const resta = Math.max(0, centavos(c.saldo) - noBanco);
    const chave = c.client_id ?? `sem-cliente`;
    const atual = porCliente.get(chave) ?? {
      nome: c.client_id ? (umaLinha(c.nome, 32) || "Cliente sem nome") : "Sem cliente no cadastro",
      clienteId: c.client_id, resta: 0, noExtrato: 0, contas: 0, maisAntiga: c.due_date,
    };
    atual.resta += resta;
    atual.noExtrato += noBanco;
    atual.contas += 1;
    if (c.due_date < atual.maisAntiga) atual.maisAntiga = c.due_date;
    porCliente.set(chave, atual);
  }

  const limitePromessa = somarDiasIso(hoje, -PROMESSA_ATE_DIAS_ATRAS);
  const promessa = new Map<string, string>();
  const aviso = new Map<string, string>();
  for (const k of [...contatos].sort((a, b) => a.em.localeCompare(b.em))) { // o mais novo fica
    if (k.prometidoPara) {
      if (k.prometidoPara >= limitePromessa) promessa.set(k.clienteId, k.prometidoPara);
    } else if (k.tipo === "whatsapp_sent") {
      aviso.set(k.clienteId, k.em.slice(0, 10));
    }
  }

  const clientes: ClienteACobrar[] = [];
  const foraPeloExtrato: string[] = [];
  for (const g of porCliente.values()) {
    if (g.resta <= 0) {
      if (g.noExtrato > 0) foraPeloExtrato.push(g.nome);
      continue;
    }
    clientes.push({
      clienteId: g.clienteId, nome: g.nome, aCobrar: g.resta / 100, noExtrato: g.noExtrato / 100, contas: g.contas,
      maiorAtraso: diasEntre(g.maisAntiga, hoje),
      promessa: g.clienteId ? promessa.get(g.clienteId) ?? null : null,
      ultimoAviso: g.clienteId ? aviso.get(g.clienteId) ?? null : null,
    });
  }
  clientes.sort((a, b) => b.aCobrar - a.aCobrar || a.nome.localeCompare(b.nome));
  const total = clientes.reduce((s, c) => s + centavos(c.aCobrar), 0) / 100;
  return { hoje, clientes, total, foraPeloExtrato: foraPeloExtrato.sort((a, b) => a.localeCompare(b)) };
}

function somarDiasIso(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

function juntar(nomes: string[]): string {
  return nomes.length <= 1 ? nomes.join("") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

function primeiroNome(nome: string): string {
  return nome.split(/[\s–-]+/)[0] || nome;
}

/** O texto da mensagem. Sem ninguém a cobrar e sem ninguém esperando baixa = null (não sai mensagem). */
export function mensagemACobrar(l: ListaACobrar): string | null {
  if (!l.clientes.length && !l.foraPeloExtrato.length) return null;
  const linhas: string[] = [`*A cobrar — semana de ${ddmm(l.hoje)}*`];
  if (l.clientes.length) {
    linhas.push(`Vencido em aberto: ${brl(l.total)} (${plural(l.clientes.length, "cliente", "clientes")}).`);
    for (const c of l.clientes.slice(0, MAX_CLIENTES)) {
      const atraso = c.contas === 1
        ? `venceu há ${plural(c.maiorAtraso, "dia", "dias")}`
        : `${c.contas} contas, a mais antiga há ${plural(c.maiorAtraso, "dia", "dias")}`;
      const extras = [
        c.noExtrato > 0 ? `${brl(c.noExtrato)} já no Extrato` : null,
        c.promessa ? `prometeu para ${ddmm(c.promessa)}${c.promessa < l.hoje ? " (passou)" : ""}` : null,
        c.ultimoAviso ? `último aviso ${ddmm(c.ultimoAviso)}` : null,
      ].filter(Boolean);
      linhas.push(`• ${c.nome} — ${brl(c.aCobrar)} (${atraso})${extras.length ? ` · ${extras.join(" · ")}` : ""}`);
    }
    const resto = l.clientes.slice(MAX_CLIENTES);
    if (resto.length) linhas.push(`• e mais ${resto.length} (${brl(resto.reduce((s, c) => s + centavos(c.aCobrar), 0) / 100)})`);
  } else {
    linhas.push("Ninguém para cobrar: todo o vencido já está no Extrato.");
  }
  if (l.foraPeloExtrato.length) {
    linhas.push(`Fora da lista — o dinheiro já está no Extrato, falta a baixa: ${juntar(l.foraPeloExtrato)}.`);
  }
  const exemplo = l.clientes.find((c) => c.clienteId);
  if (exemplo) linhas.push(`Para cobrar: *cobra o ${primeiroNome(exemplo.nome)}* — eu mostro a mensagem antes de mandar.`);
  return linhas.join("\n");
}

async function lerTudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown; error: unknown }>, oQue: string): Promise<T[]> {
  const saida: T[] = [];
  for (let de = 0; de < 20_000; de += 1000) {
    const { data, error } = await consulta(de, de + 999);
    if (error) throw new Error(`Não consegui ler ${oQue}: ${(error as { message?: string })?.message ?? error}`);
    const lote = (data ?? []) as T[];
    saida.push(...lote);
    if (lote.length < 1000) break;
  }
  return saida;
}

/** Lê o banco e monta. LANÇA em erro de leitura: lista com leitura falha diria "ninguém deve". */
export async function lerListaACobrar(admin: Db, hoje: string): Promise<ListaACobrar> {
  const linhas = await lerTudo<{ id: string; client_id: string | null; due_date: string; balance_amount: number; clients: { name?: string } | null }>(
    (de, ate) => admin.from("receivables").select("id, client_id, due_date, balance_amount, clients(name)")
      .in("status", ["pending", "partially_paid"]).eq("is_deposit", false).gt("balance_amount", 0)
      .order("id").range(de, ate),
    "as contas a receber em aberto",
  );
  const contas: ContaAberta[] = linhas.map((r) => ({
    id: String(r.id), client_id: r.client_id ?? null, due_date: String(r.due_date).slice(0, 10), saldo: Number(r.balance_amount) || 0,
    nome: (Array.isArray(r.clients) ? r.clients[0]?.name : r.clients?.name) ?? null,
  }));
  const esperando = await lerDinheiroEsperando(admin);
  const clientes = [...new Set(contas.filter((c) => c.client_id && c.due_date < hoje).map((c) => c.client_id as string))];
  const contatos: ContatoDeCobranca[] = [];
  for (let i = 0; i < clientes.length; i += 100) {
    const cobrancas = await lerTudo<{ id: string; client_id: string }>(
      (de, ate) => admin.from("collections").select("id, client_id").in("client_id", clientes.slice(i, i + 100)).order("id").range(de, ate),
      "as cobranças dos clientes",
    );
    const doCliente = new Map(cobrancas.map((c) => [String(c.id), String(c.client_id)]));
    const ids = [...doCliente.keys()];
    for (let j = 0; j < ids.length; j += 150) {
      const lidos = await lerTudo<{ collection_id: string; contact_type: string; promised_date: string | null; created_at: string }>(
        (de, ate) => admin.from("collection_contacts").select("collection_id, contact_type, promised_date, created_at")
          .in("collection_id", ids.slice(j, j + 150)).order("created_at").range(de, ate),
        "os contatos de cobrança",
      );
      for (const k of lidos) {
        const clienteId = doCliente.get(String(k.collection_id));
        if (clienteId) {
          contatos.push({ clienteId, tipo: String(k.contact_type), prometidoPara: k.promised_date ? String(k.promised_date).slice(0, 10) : null, em: String(k.created_at) });
        }
      }
    }
  }
  return listaACobrar(contas, esperando, contatos, hoje);
}

/** É o 1º dia útil da semana (seg–sex, sem feriado)? */
export function ehDiaDaLista(hoje: string): boolean {
  return diasUteisDaSemana(hoje)[0] === hoje;
}

export type ResultadoDaLista =
  | { pulou: "nao_e_o_dia" | "desligada" | "sem_dono" | "sem_vencido" | "ja_foi" }
  | { enviada: number }
  | { erro: string };

/**
 * O passo da manhã: no 1º dia útil, enfileira a lista para o dono, 2 minutos depois da manhã (chega depois dela). NUNCA
 * lança: a manhã já saiu e não pode cair por causa da lista. O erro volta no resultado (quem chama registra).
 */
export async function enviarListaACobrar(admin: Db, p: { agora: Date; hoje: string; dono: { phone: string } | null }): Promise<ResultadoDaLista> {
  try {
    if (!ehDiaDaLista(p.hoje)) return { pulou: "nao_e_o_dia" };
    const { data: chave, error: eC } = await admin.from("app_settings").select("value").eq("key", CHAVE_DO_INTERRUPTOR).maybeSingle();
    if (eC) throw new Error(`não consegui ler ${CHAVE_DO_INTERRUPTOR} (${eC.message})`);
    if (String(chave?.value ?? "").trim().toLowerCase() === "off") return { pulou: "desligada" };
    if (!p.dono?.phone) return { pulou: "sem_dono" };
    const lista = await lerListaACobrar(admin, p.hoje);
    const texto = mensagemACobrar(lista);
    if (!texto) return { pulou: "sem_vencido" };
    const { error } = await admin.from("whatsapp_send_queue").insert({
      phone_normalized: p.dono.phone,
      message: texto,
      source: "cobranca_semanal",
      priority: 4,
      max_attempts: 10,
      scheduled_for: new Date(p.agora.getTime() + 2 * 60_000).toISOString(),
      dedupe_key: `cobranca_semanal:${p.hoje}`,
    });
    if (error) {
      if ((error as { code?: string }).code === "23505") return { pulou: "ja_foi" };
      throw new Error(`a fila recusou a lista (${error.message ?? error})`);
    }
    return { enviada: lista.clientes.length };
  } catch (e) {
    return { erro: String((e as { message?: unknown })?.message ?? e).slice(0, 300) };
  }
}

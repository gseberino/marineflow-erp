// A lista "a cobrar" de TODO DIA (cobrança, fatia 4). Dono, 01/12/2026: "2. B, uma mensagem à parte" e depois "Ela tem
// que sair TODOS OS DIAS, não só na segunda, lembrando o que vence hoje e o que vence na semana, além do que já está
// vencido. É importante ser lembrado todo dia."
//
// Logo depois da manhã, o dono recebe UMA mensagem com três blocos, por cliente:
//   • Vencido — menos o dinheiro que já está no Extrato esperando baixa (a MESMA leitura da trava da cobrança,
//     lerDinheiroEsperando, e a MESMA conta da previsão de caixa, aReceberNaPrevisao: a entrada cobre a conta que aponta
//     e depois as do cliente, da mais antiga para a mais nova). Ao lado do nome: a promessa e o último aviso de cobrança.
//   • Vence hoje.
//   • Vence nos próximos 7 dias (de amanhã até hoje + 7).
// Quem tem tudo coberto pelo Extrato fica numa linha à parte ("falta a baixa").
//
// Nada vai ao cliente e nada é baixado: a lista termina com o caminho de sempre ("cobra o Fulano" → o cartão com a
// mensagem e o "sim"). Sinal fica de fora (nasce pago). Sem nada nos três blocos = sem mensagem.
// Interruptor: app_settings.cobranca_lista_diaria = 'off'. Uma por dia: a chave da fila cobranca_diaria:<dia>.

import { aReceberNaPrevisao, type ContaParaAPrevisao } from "./a-receber-na-previsao.ts";
import { type EntradaEsperando, lerDinheiroEsperando } from "./dinheiro-esperando.ts";
import { brl, ddmm, diasEntre, nomeDoDia, quandoEmPalavras, somarDias, umaLinha } from "../secretario/base.ts";
import { lerReguasDaLista, linhasDaReguaNaLista } from "./regua-de-cobranca.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** No máximo tantas linhas de cliente por bloco; o resto vira "e mais N". */
export const MAX_CLIENTES = 10;
export const CHAVE_DO_INTERRUPTOR = "cobranca_lista_diaria";
/** "Vence na semana" = de amanhã até hoje + tantos dias. */
export const DIAS_A_FRENTE = 7;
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

/** Quem tem conta vencendo hoje ou nos próximos dias (o que falta, sem o que já está no Extrato). */
export interface ClienteAVencer {
  clienteId: string | null;
  nome: string;
  valor: number;
  noExtrato: number;
  contas: number;
  /** o vencimento mais próximo */
  vence: string;
  /** o vencimento mais distante (igual a `vence` com uma conta só) */
  ultimo: string;
}

export interface ListaACobrar {
  hoje: string;
  /** o vencido, por cliente */
  clientes: ClienteACobrar[];
  total: number;
  venceHoje: ClienteAVencer[];
  totalHoje: number;
  /** vence de amanhã até `ate` */
  venceNaSemana: ClienteAVencer[];
  totalSemana: number;
  ate: string;
  /** tudo (vencido ou vencendo) já no Extrato: falta só a baixa */
  foraPeloExtrato: string[];
  /** o bloco da régua de cobrança (02/12/2026): "ligar", as ligadas e as que pararam desde ontem */
  regua?: string[];
}

const centavos = (v: number) => Math.round((Number(v) || 0) * 100);

interface Grupo { nome: string; clienteId: string | null; resta: number; noExtrato: number; contas: number; maisAntiga: string; maisNova: string }

function agrupar(contas: ContaAberta[], noBancoDe: (id: string) => number, entra: (dia: string) => boolean): Map<string, Grupo> {
  const porCliente = new Map<string, Grupo>();
  for (const c of contas) {
    if (!entra(c.due_date)) continue;
    const noBanco = noBancoDe(c.id);
    const resta = Math.max(0, centavos(c.saldo) - noBanco);
    const chave = c.client_id ?? `sem-cliente`;
    const atual = porCliente.get(chave) ?? {
      nome: c.client_id ? (umaLinha(c.nome, 32) || "Cliente sem nome") : "Sem cliente no cadastro",
      clienteId: c.client_id, resta: 0, noExtrato: 0, contas: 0, maisAntiga: c.due_date, maisNova: c.due_date,
    };
    atual.resta += resta;
    atual.noExtrato += noBanco;
    atual.contas += 1;
    if (c.due_date < atual.maisAntiga) atual.maisAntiga = c.due_date;
    if (c.due_date > atual.maisNova) atual.maisNova = c.due_date;
    porCliente.set(chave, atual);
  }
  return porCliente;
}

function aVencer(grupos: Map<string, Grupo>, fora: Set<string>): ClienteAVencer[] {
  const saida: ClienteAVencer[] = [];
  for (const g of grupos.values()) {
    if (g.resta <= 0) {
      if (g.noExtrato > 0) fora.add(g.nome);
      continue;
    }
    saida.push({ clienteId: g.clienteId, nome: g.nome, valor: g.resta / 100, noExtrato: g.noExtrato / 100, contas: g.contas, vence: g.maisAntiga, ultimo: g.maisNova });
  }
  return saida.sort((a, b) => a.vence.localeCompare(b.vence) || b.valor - a.valor || a.nome.localeCompare(b.nome));
}

const somar = (xs: Array<{ valor?: number; aCobrar?: number }>) => xs.reduce((s, c) => s + centavos(c.aCobrar ?? c.valor ?? 0), 0) / 100;

/** A regra (pura). `contas`: TODAS as contas abertas: a entrada do Extrato cobre a mais antiga primeiro. */
export function listaACobrar(
  contas: ContaAberta[], esperando: EntradaEsperando[], contatos: ContatoDeCobranca[], hoje: string, regua: string[] = [],
): ListaACobrar {
  const cobertas = new Map(aReceberNaPrevisao(contas, esperando, hoje).contas.map((c) => [c.id, c]));
  const noBancoDe = (id: string) => centavos(cobertas.get(id)?.noBanco ?? 0);
  const ate = somarDias(hoje, DIAS_A_FRENTE);

  const limitePromessa = somarDias(hoje, -PROMESSA_ATE_DIAS_ATRAS);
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
  const fora = new Set<string>();
  for (const g of agrupar(contas, noBancoDe, (d) => d < hoje).values()) {
    if (g.resta <= 0) {
      if (g.noExtrato > 0) fora.add(g.nome);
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
  const venceHoje = aVencer(agrupar(contas, noBancoDe, (d) => d === hoje), fora);
  const venceNaSemana = aVencer(agrupar(contas, noBancoDe, (d) => d > hoje && d <= ate), fora);
  return {
    hoje, clientes, total: somar(clientes), venceHoje, totalHoje: somar(venceHoje), venceNaSemana, totalSemana: somar(venceNaSemana), ate,
    foraPeloExtrato: [...fora].sort((a, b) => a.localeCompare(b)),
    regua,
  };
}

const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

function juntar(nomes: string[]): string {
  return nomes.length <= 1 ? nomes.join("") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

function primeiroNome(nome: string): string {
  return nome.split(/[\s–-]+/)[0] || nome;
}

const minusculo = (dia: string) => nomeDoDia(dia).toLowerCase();

function linhasAVencer(xs: ClienteAVencer[], hoje: string, comDia: boolean): string[] {
  const linhas = xs.slice(0, MAX_CLIENTES).map((c) => {
    const quando = comDia ? quandoEmPalavras(c.vence, hoje) : "";
    const detalhe = [
      c.contas > 1 ? `${c.contas} contas${comDia ? `, ${c.ultimo === c.vence ? "" : "a 1ª "}${quando}` : ""}` : quando,
      c.noExtrato > 0 ? `${brl(c.noExtrato)} já no Extrato` : "",
    ].filter(Boolean);
    return `• ${c.nome} — ${brl(c.valor)}${detalhe.length ? ` (${detalhe.join(" · ")})` : ""}`;
  });
  const resto = xs.slice(MAX_CLIENTES);
  if (resto.length) linhas.push(`• e mais ${resto.length} (${brl(somar(resto))})`);
  return linhas;
}

/** O texto da mensagem. Nada vencido, nada vencendo e ninguém esperando baixa = null (não sai mensagem). */
export function mensagemACobrar(l: ListaACobrar): string | null {
  const regua = l.regua ?? [];
  if (!l.clientes.length && !l.venceHoje.length && !l.venceNaSemana.length && !l.foraPeloExtrato.length && !regua.length) return null;
  const linhas: string[] = [`*A cobrar — ${minusculo(l.hoje)}, ${ddmm(l.hoje)}*`];
  if (l.clientes.length) {
    linhas.push("", `*Vencido:* ${brl(l.total)} (${plural(l.clientes.length, "cliente", "clientes")})`);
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
    if (resto.length) linhas.push(`• e mais ${resto.length} (${brl(somar(resto))})`);
  } else {
    linhas.push("", "*Vencido:* nada em aberto.");
  }
  if (l.venceHoje.length) {
    linhas.push("", `*Vence hoje:* ${brl(l.totalHoje)} (${plural(l.venceHoje.length, "cliente", "clientes")})`, ...linhasAVencer(l.venceHoje, l.hoje, false));
  }
  if (l.venceNaSemana.length) {
    linhas.push(
      "", `*Vence até ${minusculo(l.ate)}, ${ddmm(l.ate)}:* ${brl(l.totalSemana)} (${plural(l.venceNaSemana.length, "cliente", "clientes")})`,
      ...linhasAVencer(l.venceNaSemana, l.hoje, true),
    );
  }
  if (regua.length) linhas.push("", "*Régua de cobrança:*", ...regua);
  if (l.foraPeloExtrato.length) {
    linhas.push("", `Fora da lista — o dinheiro já está no Extrato, falta a baixa: ${juntar(l.foraPeloExtrato)}.`);
  }
  const exemplo = l.clientes.find((c) => c.clienteId);
  if (exemplo) linhas.push("", `Para cobrar: *cobra o ${primeiroNome(exemplo.nome)}* — eu mostro a mensagem antes de mandar.`);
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
  // A régua (02/12/2026) não derruba a lista: sem a leitura dela, a lista sai e diz que o bloco faltou.
  let regua: string[];
  try {
    regua = linhasDaReguaNaLista(await lerReguasDaLista(admin, hoje), hoje);
  } catch {
    regua = ["• não consegui ler as réguas agora (veja de novo mais tarde)"];
  }
  return listaACobrar(contas, esperando, contatos, hoje, regua);
}

export type ResultadoDaLista =
  | { pulou: "desligada" | "sem_dono" | "sem_nada" | "ja_foi" }
  | { enviada: { vencido: number; hoje: number; semana: number } }
  | { erro: string };

/**
 * O passo da manhã: todo dia, enfileira a lista para o dono, 2 minutos depois da manhã (chega depois dela). NUNCA
 * lança: a manhã já saiu e não pode cair por causa da lista. O erro volta no resultado (quem chama registra).
 */
export async function enviarListaACobrar(admin: Db, p: { agora: Date; hoje: string; dono: { phone: string } | null }): Promise<ResultadoDaLista> {
  try {
    const { data: chave, error: eC } = await admin.from("app_settings").select("value").eq("key", CHAVE_DO_INTERRUPTOR).maybeSingle();
    if (eC) throw new Error(`não consegui ler ${CHAVE_DO_INTERRUPTOR} (${eC.message})`);
    if (String(chave?.value ?? "").trim().toLowerCase() === "off") return { pulou: "desligada" };
    if (!p.dono?.phone) return { pulou: "sem_dono" };
    const lista = await lerListaACobrar(admin, p.hoje);
    const texto = mensagemACobrar(lista);
    if (!texto) return { pulou: "sem_nada" };
    const { error } = await admin.from("whatsapp_send_queue").insert({
      phone_normalized: p.dono.phone,
      message: texto,
      source: "cobranca_diaria",
      priority: 4,
      max_attempts: 10,
      scheduled_for: new Date(p.agora.getTime() + 2 * 60_000).toISOString(),
      dedupe_key: `cobranca_diaria:${p.hoje}`,
    });
    if (error) {
      if ((error as { code?: string }).code === "23505") return { pulou: "ja_foi" };
      throw new Error(`a fila recusou a lista (${error.message ?? error})`);
    }
    return { enviada: { vencido: lista.clientes.length, hoje: lista.venceHoje.length, semana: lista.venceNaSemana.length } };
  } catch (e) {
    return { erro: String((e as { message?: unknown })?.message ?? e).slice(0, 300) };
  }
}

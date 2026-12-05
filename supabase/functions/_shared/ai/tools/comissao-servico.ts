// Folha de comissão do técnico pelo assistente (04/12/2026, pedido do dono: "pode seguir").
//
// Duas ferramentas, as duas só para administrador e financeiro:
//  · lancar_comissao_servico: lança (ou corrige, ou apaga) a comissão de um comissionado num SERVIÇO da OS, pelo código do
//    papel ("OS-00129 · 2") ou pelo nome do serviço. Desde 04/12/2026 (aprovado pelo dono) a OS também sai do CLIENTE
//    ("OS do Jorge, serviço do ar condicionado"; mais de uma = pergunta) e várias vêm num LOTE com um SIM só. Quem calcula e recusa é o banco (registrar_comissao_servico, migration
//    20270305100000): teto de 30% do serviço para a soma de quem fez. Pede o SIM, e o cartão é a frase do banco simulando.
//  · enviar_folha_comissao: a Folha de comissão do técnico (interna) ou o resumo dos serviços, em PDF. A folha vai só a
//    quem pediu. O resumo vai a quem pediu, ou ao comissionado SÓ quando o dono pede, com o SIM: a régua "técnico só
//    recebe o que é urgente de campo" vale para o que o sistema manda SOZINHO; o que o dono pede e confirma vai, como o
//    recibo das diárias (enviar_acerto_ao_freelancer).
//
// Nomes (decisão do dono, 04/12/2026): "Folha de comissão do técnico" é esta, de dinheiro. O "Checklist de entrega técnica"
// (o antigo "Folha de comissionamento", teste dos equipamentos) é outra coisa e não passa por aqui.
import { blockTechnician, type Role, type ToolCtx, type ToolDef } from "./registry.ts";
import { buscarCadastro } from "../busca-cadastro.ts";
import { localizarOrdem } from "./documentos-pdf.ts";
import { escolherLinha, escolherPessoa } from "./via-do-tecnico.ts";
import { mandarPdf, numeroDito, telefoneDeQuemPediu, type DocumentoPronto } from "./diarias.ts";
import { chaveDeEnvio } from "../../whatsapp/idempotencia.ts";
import { limitarNomeDoArquivo } from "../../pdf/gerar-e-guardar.ts";
import type { ServicoCanceladoParaAchar } from "../../linhas-da-os.ts";
import {
  codigoDaLinha, montarFolhaConferenciaHtml, montarResumoComissaoHtml, nomeDoArquivoDaFolha, reais,
  type FolhaComissao, type ResumoComissao,
} from "../../comissao/conferencia.ts";

const CARGOS: Role[] = ["admin", "financial"];
/** Quem pode ter comissão por serviço (o mesmo filtro da tela e do banco). */
const TIPOS_COM_COMISSAO = ["prestador", "comissionado", "diarista"] as const;
/** Contexto do envio ao comissionado (não é cliente nem o dono; nunca 'quote'). */
const CONTEXTO_AO_COMISSIONADO = "comissao_ao_tecnico";
/** Contexto do PDF que vai a quem pediu. */
const CONTEXTO_PARA_SI = "comissao_para_si";

function semAcesso(ctx: ToolCtx): { error: string } | null {
  const b = blockTechnician(ctx);
  if (b) return b;
  if (!CARGOS.includes(ctx.userRole as Role)) return { error: "Apenas administrador ou financeiro." };
  return null;
}

/** A função do banco com quem pediu de autor; o erro sem o código do Postgres. */
async function chamar(ctx: ToolCtx, fn: string, params: Record<string, unknown>) {
  const { data, error } = await ctx.sb.rpc(fn, { ...params, p_autor: ctx.userId || null });
  if (error) return { error: String(error.message).replace(/^(P0001|42501|23514|23505):\s*/, "") };
  return data;
}

// ═══ O que o dono disse ══════════════════════════════════════════════════════════════════════════

/**
 * "OS-00129 · 2" (o código do papel) num campo só → a OS e o serviço. O sufixo SEMPRE sai do campo da OS (senão
 * "OS-00129 · 2" viraria a OS-01292); se o serviço também veio e é outro número, é conflito e o assistente pergunta.
 * Aceita "OS-00129 · 2", "OS-00129-2", "OS-00129 – 2", "129 / 2", "129, serviço 2", "OS 129 item 2", "129 nº 2".
 */
export function separarCodigo(os: unknown, servico: unknown): { os: string; servico: string; conflito?: string } {
  const o = String(os ?? "").trim();
  const s = String(servico ?? "").trim();
  const m = o.match(/^(.*?\d)\s*(?:[·•/\-–—.,]\s*)?(?:\b(?:item|servi[cç]o|linha|n[uú]mero|n[º°o]\.?)\s*)?[·•/\-–—.]?\s*(\d{1,3})$/i);
  // só é código se houver separador ou palavra entre a OS e o nº (senão "129" viraria OS "1" + serviço "29")
  const temSeparador = m ? /[·•/\-–—.,]|item|servi|linha|n[uú]mero|n[º°o]/i.test(o.slice(m[1].length, o.length - m[2].length)) : false;
  if (!m || !temSeparador || !/\d/.test(m[1])) return { os: o, servico: s };
  const doCodigo = m[2];
  if (s && /^\d+$/.test(s) && Number(s) !== Number(doCodigo)) {
    return { os: m[1].trim(), servico: s, conflito: `O código diz serviço ${doCodigo} e o pedido diz ${s}: qual dos dois?` };
  }
  return { os: m[1].trim(), servico: s || doCodigo };
}

const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const semAcentoMin = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const isoDoDia = (ano: number, mes: number, dia: number) => `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/**
 * O mês da conclusão das OS, como o dono diz: "novembro", "11", "11/2026", "2026-11", "este mês", "mês passado".
 * Sem mês = o mês corrente (Brasília). O ano, quando não dito, é o do mês mais recente com esse nome que já começou.
 */
export function mesDito(v: unknown, agora: Date = new Date()): { de: string; ate: string; rotulo: string } | { error: string } {
  const hoje = new Date(agora.getTime() - 3 * 3600_000); // Brasília
  const anoHoje = hoje.getUTCFullYear();
  const mesHoje = hoje.getUTCMonth() + 1;
  const bruto = semAcentoMin(String(v ?? "")).replace(/^(de|do|em)\s+/, "")
    .replace(/^(\d{1,2})-(\d{4})$/, "$1/$2") // "11-2026"
    .replace(/^([a-z]+)\s*\/\s*(\d{4})$/, "$1 $2"); // "nov/2026", "novembro/2026"
  let ano = anoHoje;
  let mes = mesHoje;
  if (!bruto || /^(este|esse)[ _]mes$/.test(bruto) || bruto === "este_mes" || bruto === "mes atual") {
    // o corrente
  } else if (/^mes[ _](passado|anterior)$/.test(bruto)) {
    mes = mesHoje === 1 ? 12 : mesHoje - 1;
    ano = mesHoje === 1 ? anoHoje - 1 : anoHoje;
  } else {
    let m = bruto.match(/^(\d{4})-(\d{1,2})$/);
    let ditoAno: number | null = null;
    let ditoMes: number | null = null;
    if (m) { ditoAno = Number(m[1]); ditoMes = Number(m[2]); }
    m = m ? m : bruto.match(/^(\d{1,2})(?:\/(\d{2,4}))?$/);
    if (m && ditoMes == null) { ditoMes = Number(m[1]); ditoAno = m[2] ? (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) : null; }
    if (ditoMes == null) {
      const n = bruto.match(/^([a-z]+)(?:\s+(?:de\s+)?(\d{4}))?$/);
      const i = n ? MESES.findIndex((x) => x === n[1] || (n[1].length >= 3 && x.startsWith(n[1]))) : -1;
      if (i < 0) return { error: `Não entendi o mês "${String(v)}". Diga como "novembro" ou "11/2026".` };
      ditoMes = i + 1;
      ditoAno = n?.[2] ? Number(n[2]) : null;
    }
    if (!(ditoMes >= 1 && ditoMes <= 12)) return { error: `Não entendi o mês "${String(v)}". Diga como "novembro" ou "11/2026".` };
    mes = ditoMes;
    ano = ditoAno ?? (mes > mesHoje ? anoHoje - 1 : anoHoje);
  }
  const nome = MESES[mes - 1].replace("marco", "março");
  return { de: isoDoDia(ano, mes, 1), ate: isoDoDia(ano, mes, ultimoDia(ano, mes)), rotulo: `${nome} de ${ano}` };
}

export interface LancamentoDito { valor: number | null; percentual: number | null; apagar: boolean }

/** Só o que foi DITO: o valor combinado OU o percentual do serviço (o banco confere o teto). Nada é suposto. */
export function lancamentoDito(args: Record<string, unknown>): LancamentoDito | { error: string } {
  if (args.apagar === true) return { valor: null, percentual: null, apagar: true };
  const valor = numeroDito(args.valor);
  const pct = numeroDito(args.percentual);
  if (valor != null && pct != null) return { error: "Diga só um: o valor combinado OU o percentual do serviço." };
  if (valor == null && pct == null) {
    return { error: "Falta o valor: quanto (em reais) ou qual percentual do serviço? Sem nada dito, a folha sugere o teto de 30%, mas o lançamento precisa do número." };
  }
  if ((valor ?? pct ?? 0) <= 0) return { error: "O valor tem de ser maior que zero. Para tirar a comissão, use apagar." };
  return { valor, percentual: pct, apagar: false };
}

// ═══ Achar o comissionado, a OS e o serviço ══════════════════════════════════════════════════════

type Pessoa = { id: string; nome: string; telefone: string };

async function comissionados(ctx: ToolCtx): Promise<Pessoa[]> {
  const { data, error } = await ctx.admin.from("payees").select("id, name, phone, kind")
    .eq("active", true).in("kind", [...TIPOS_COM_COMISSAO]);
  if (error) throw new Error(`não consegui ler os comissionados: ${error.message}`);
  return ((data ?? []) as Array<{ id: string; name: string; phone: string | null }>)
    .map((p) => ({ id: p.id, nome: p.name, telefone: String(p.phone ?? "").replace(/\D/g, "") }));
}

async function acharComissionado(ctx: ToolCtx, nome: unknown): Promise<Pessoa | { error: string }> {
  const dito = String(nome ?? "").trim();
  if (!dito) return { error: "Diga de quem é a comissão (o nome)." };
  const achada = escolherPessoa(dito, await comissionados(ctx));
  if (!achada) return { error: `Não achei "${dito}" entre os comissionados ativos (prestador, comissionado ou diarista). Ele está cadastrado em Financeiro › Favorecidos com esse tipo?` };
  if ("opcoes" in achada) return { error: `Mais de uma pessoa com esse nome: ${achada.opcoes.join(" e ")}. Pergunte qual.` };
  return achada.pessoa;
}

type Alvo = { pessoa: Pessoa; os: { id: string; numero: string }; linha: { id: string; n: number; nome: string } };

/** Comissionado + OS + serviço (número do papel ou parte do nome; o cancelado avisa). Só leitura. */
async function resolverAlvo(ctx: ToolCtx, args: Record<string, unknown>): Promise<Alvo | { error: string }> {
  const pessoa = await acharComissionado(ctx, args.comissionado);
  if ("error" in pessoa) return pessoa;
  const separado = separarCodigo(args.os, args.servico);
  if (separado.conflito) return { error: separado.conflito };
  let { os } = separado;
  const { servico } = separado;
  const cliente = String(args.cliente ?? "").trim();
  if (!os && !cliente) return { error: "Diga a OS (o número, como no papel: OS-00129) ou de que cliente ela é." };
  if (!servico) return { error: `Diga qual serviço da ${os || `OS do ${cliente}`}: o número da linha (o da folha, "OS-00129 · 2") ou parte do nome.` };
  if (!os) {
    // "OS do Jorge, serviço do ar condicionado" (04/12/2026): a OS sai do cliente e do serviço; mais de uma = pergunta
    const candidatas = await osDoCliente(ctx, cliente);
    if ("error" in candidatas) return candidatas;
    const escolhida = escolherOsDoCliente(cliente, servico, candidatas);
    if ("error" in escolhida) return escolhida;
    os = escolhida.os.id; // o id: o número sozinho podia achar também o orçamento de mesmo número
  }
  const achado = await localizarOrdem(ctx.admin, os, "os");
  if ("erro" in achado) return { error: achado.erro };
  if ("opcoes" in achado) return { error: `Há mais de um documento com esse número: ${achado.opcoes.join(" e ")}. Pergunte qual.` };
  const { data: ls, error } = await ctx.admin.from("service_order_services")
    .select("id, created_at, name_snapshot, services(name)")
    .eq("service_order_id", achado.ordem.id).order("created_at", { ascending: true }).order("id", { ascending: true });
  if (error) return { error: `Não consegui ler os serviços da OS: ${error.message}` };
  const linhas = ((ls ?? []) as Array<{ id: string; created_at?: string | null; name_snapshot: string | null; services?: { name?: string | null } | null }>)
    .map((l) => ({ id: l.id, created_at: l.created_at ?? null, nome: l.name_snapshot || l.services?.name || "Serviço" }));
  const { data: cl, error: erroCancelados } = await ctx.admin.from("service_order_itens_cancelados")
    .select("id, ordem_em, nome, cancelado_em")
    .eq("service_order_id", achado.ordem.id).eq("tipo", "servico")
    .order("ordem_em", { ascending: true }).order("id", { ascending: true });
  if (erroCancelados) return { error: `Não consegui ler os itens cancelados da OS: ${erroCancelados.message}` };
  if (!linhas.length) return { error: `A ${achado.ordem.service_order_number} não tem serviço lançado.` };
  const l = escolherLinha(servico, linhas, (cl ?? []) as ServicoCanceladoParaAchar[]);
  if ("erro" in l) return { error: l.erro };
  return { pessoa, os: { id: achado.ordem.id, numero: achado.ordem.service_order_number }, linha: l.linha };
}

// ═══ A OS pelo nome do cliente (04/12/2026, aprovado pelo dono) ═══════════════════════════════════════

/** Uma OS do cliente que pode ser a dita: não é orçamento nem cancelada. */
export interface OsCandidata {
  id: string;
  numero: string;
  cliente: string | null;
  barco: string | null;
  status: string;
  /** A saída (check_out_at): a data da conclusão. */
  saida: string | null;
  aberta: string | null;
  linhas: Array<{ id: string; nome: string; created_at?: string | null }>;
}

const SITUACAO_DA_OS: Record<string, string> = {
  in_progress: "em andamento", scheduled: "agendada", approved: "aprovada", waiting_parts: "aguardando peças",
  completed: "concluída", invoiced: "faturada",
};
const dataCurta = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

/** "OS-00129 (concluída 10/11/2026, Lancha Azul, Jorge Silva)": o que a pergunta mostra. */
export function rotuloDaCandidata(o: OsCandidata): string {
  const quando = o.saida
    ? `concluída ${dataCurta(o.saida)}`
    : [SITUACAO_DA_OS[o.status] ?? o.status, o.aberta ? `aberta ${dataCurta(o.aberta)}` : ""].filter(Boolean).join(", ");
  return `${o.numero} (${[quando, o.barco, o.cliente].filter(Boolean).join(", ")})`;
}

/**
 * Das OS do cliente, a do serviço dito. Com o serviço por NOME, ficam só as OS que têm esse serviço (o "ar condicionado"
 * do Jorge acha a OS certa mesmo com outras dele); com o serviço por número, todas valem. Uma → ela. Várias → pergunta,
 * com número, data e barco. Nenhuma → diz quais OS o cliente tem. Nunca escolhe sozinho entre duas.
 */
export function escolherOsDoCliente(cliente: string, servico: string, candidatas: OsCandidata[]): { os: OsCandidata } | { error: string } {
  if (!candidatas.length) {
    return { error: `Não achei OS do cliente "${cliente}" (orçamento e OS cancelada não contam). Diga o número da OS.` };
  }
  const porNumero = /^\d+$/.test(servico.trim());
  const comOServico = porNumero ? candidatas : candidatas.filter((o) => "linha" in escolherLinha(servico, o.linhas));
  if (comOServico.length === 1) return { os: comOServico[0] };
  const lista = (xs: OsCandidata[]) => xs.slice(0, 6).map(rotuloDaCandidata).join("; ") + (xs.length > 6 ? ` e mais ${xs.length - 6}` : "");
  if (!comOServico.length) {
    return { error: `Nenhuma OS de "${cliente}" tem o serviço "${servico}". As OS: ${lista(candidatas)}. Qual é a OS e qual o serviço?` };
  }
  return {
    error: `"${cliente}" tem ${comOServico.length} OS${porNumero ? "" : ` com "${servico}"`}: ${lista(comOServico)}. Pergunte qual (pelo número) — não escolha.`,
  };
}

/** As OS (fora orçamento e cancelada) dos clientes com esse nome e das embarcações com esse nome, as mais recentes primeiro. */
async function osDoCliente(ctx: ToolCtx, cliente: string): Promise<OsCandidata[] | { error: string }> {
  if (cliente.length < 2) return { error: "Diga o nome do cliente (ou o número da OS)." };
  const [clientes, barcos] = await Promise.all([
    buscarCadastro(ctx.admin, "clients", "id, name, display_name", cliente, { texto: ["name", "display_name"] }, { limite: 10 }),
    buscarCadastro(ctx.admin, "vessels", "id, name", cliente, { texto: ["name"] }, { limite: 10 }),
  ]);
  const idsClientes = clientes.map((c) => String(c.id));
  const idsBarcos = barcos.map((b) => String(b.id));
  if (!idsClientes.length && !idsBarcos.length) {
    return { error: `Não achei cliente nem embarcação com o nome "${cliente}". Diga o número da OS.` };
  }
  type Linha = {
    id: string; service_order_number: string; status: string; check_out_at: string | null; created_at: string | null;
    clients?: { name?: string | null } | null; vessels?: { name?: string | null } | null;
  };
  // uma consulta pelo cliente e outra pelo barco (sem .or() montado em texto); juntas sem repetir
  const ler = (coluna: string, ids: string[]) => ids.length
    ? ctx.admin.from("service_orders")
      .select("id, service_order_number, status, check_out_at, created_at, clients(name), vessels(name)")
      .in(coluna, ids).not("status", "in", "(draft,cancelled)")
      .order("created_at", { ascending: false }).limit(30)
    : Promise.resolve({ data: [], error: null });
  const [porCliente, porBarco] = await Promise.all([ler("client_id", idsClientes), ler("vessel_id", idsBarcos)]);
  const erro = porCliente.error ?? porBarco.error;
  if (erro) return { error: `Não consegui ler as OS do cliente: ${erro.message}` };
  const vistas = new Set<string>();
  const oss = ([...(porCliente.data ?? []), ...(porBarco.data ?? [])] as Linha[])
    .filter((o) => o.status !== "draft" && o.status !== "cancelled" && !vistas.has(o.id) && vistas.add(o.id))
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
    .slice(0, 30);
  if (!oss.length) return [];
  const { data: ls, error: erroLinhas } = await ctx.admin.from("service_order_services")
    .select("id, service_order_id, created_at, name_snapshot, services(name)")
    .in("service_order_id", oss.map((o) => o.id)).order("created_at", { ascending: true }).order("id", { ascending: true });
  if (erroLinhas) return { error: `Não consegui ler os serviços das OS do cliente: ${erroLinhas.message}` };
  const linhas = (ls ?? []) as Array<{ id: string; service_order_id: string; created_at?: string | null; name_snapshot: string | null; services?: { name?: string | null } | null }>;
  return oss.map((o) => ({
    id: o.id, numero: o.service_order_number, cliente: o.clients?.name ?? null, barco: o.vessels?.name ?? null, status: o.status,
    saida: o.check_out_at, aberta: o.created_at,
    linhas: linhas.filter((l) => l.service_order_id === o.id)
      .map((l) => ({ id: l.id, created_at: l.created_at ?? null, nome: l.name_snapshot || l.services?.name || "Serviço" })),
  }));
}

/** A comissão viva dele nesse serviço, se houver. Falha de leitura é erro (nunca "não há comissão"). */
async function comissaoNaLinha(ctx: ToolCtx, alvo: Alvo): Promise<{ id: string; amount: number; paga: boolean } | null | { error: string }> {
  const { data, error } = await ctx.admin.from("commissions").select("id, amount, status, paid_at")
    .eq("service_order_service_id", alvo.linha.id).eq("payee_id", alvo.pessoa.id).neq("status", "cancelled").maybeSingle();
  if (error) return { error: `Não consegui ler a comissão desse serviço: ${error.message}` };
  // a mesma regra do banco (revisão 04/12/2026): paga, ou aprovada para Contas a Pagar, não muda nem sai
  const paga = data?.status === "paid" || data?.status === "approved" || data?.paid_at != null;
  return data ? { id: String(data.id), amount: Number(data.amount ?? 0), paga } : null;
}

const MSG_JA_PAGA = (a: Alvo) =>
  `A comissão de ${a.pessoa.nome} no serviço ${codigoDaLinha(a.os.numero, a.linha.n)} já foi PAGA (ou aprovada em Contas a Pagar): não muda nem sai por aqui.`;

const titulo = (a: Alvo) => `Comissão de *${a.pessoa.nome}* no serviço ${codigoDaLinha(a.os.numero, a.linha.n)} (${a.linha.nome})`;

const paramsDoLancamento = (a: Alvo, d: LancamentoDito, args: Record<string, unknown>) => ({
  p_linha_id: a.linha.id, p_favorecido_id: a.pessoa.id, p_valor: d.valor, p_percentual: d.percentual,
  p_descricao: String(args.descricao ?? "").trim() || null,
});

// ═══ Vários de uma vez (04/12/2026, aprovado pelo dono): um SIM só para o lote ═══════════════════════════

export const MAX_DO_LOTE = 10;

/** Os lançamentos do pedido: os do lote (o comissionado dito fora vale para o item que não diz o seu) ou o pedido único. */
export function lancamentosDoPedido(args: Record<string, unknown>): Array<Record<string, unknown>> {
  if (!Array.isArray(args.lancamentos)) return [args];
  return (args.lancamentos as unknown[]).slice(0, MAX_DO_LOTE).map((x) => {
    const item = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return { ...item, comissionado: String(item.comissionado ?? "").trim() || args.comissionado };
  });
}

/** O lote, sem banco: de 1 a 10 itens, cada um com valor OU percentual dito; apagar fica fora do lote (um por vez). */
export function loteDito(args: Record<string, unknown>): { error: string } | null {
  if (!Array.isArray(args.lancamentos)) return null;
  const lote = args.lancamentos as unknown[];
  if (!lote.length) return { error: "O lote veio vazio: diga as comissões (OS ou cliente, serviço, quem fez e o valor ou %)." };
  if (lote.length > MAX_DO_LOTE) return { error: `No máximo ${MAX_DO_LOTE} comissões por vez: mande o resto em seguida.` };
  const itens = lancamentosDoPedido(args);
  for (let i = 0; i < itens.length; i++) {
    if (itens[i].apagar === true) return { error: "Apagar comissão é um pedido por vez, fora do lote." };
    if (!String(itens[i].comissionado ?? "").trim()) return { error: `Comissão ${i + 1} do lote: falta quem fez (o comissionado). Pergunte.` };
    const d = lancamentoDito(itens[i]);
    if ("error" in d) return { error: `Comissão ${i + 1} do lote: ${d.error}` };
  }
  return null;
}

/** O cartão do SIM: a frase do banco simulando (o valor de hoje, o teto, se entra na conta) ou o porquê de recusar.
 *  No lote, uma linha numerada por comissão; o ⚠️ marca a que o sistema vai recusar (as outras entram). */
export async function resumirLancamentoDaComissao(ctx: ToolCtx, args: Record<string, unknown>): Promise<string | null> {
  if (!Array.isArray(args.lancamentos)) return await resumirUmLancamento(ctx, args);
  if (loteDito(args)) return null;
  const itens = lancamentosDoPedido(args);
  const partes: string[] = [];
  let comAviso = 0;
  for (let i = 0; i < itens.length; i++) {
    const r = (await resumirUmLancamento(ctx, itens[i])) ?? "Lançar comissão";
    if (r.includes("⚠️")) comAviso++;
    partes.push(`${i + 1}. ${r.replace(/\n/g, "\n   ")}`);
  }
  const pe = comAviso ? `\n\n⚠️ ${comAviso} com aviso: o sistema recusa essa(s) e lança as outras.` : "";
  return `Lançar ${itens.length} comissões — um SIM para todas:\n\n${partes.join("\n\n")}${pe}`;
}

async function resumirUmLancamento(ctx: ToolCtx, args: Record<string, unknown>): Promise<string | null> {
  const d = lancamentoDito(args);
  if ("error" in d) return null;
  const alvo = await resolverAlvo(ctx, args);
  if ("error" in alvo) return `Lançar comissão\n⚠️ ${alvo.error}`;
  const atual = await comissaoNaLinha(ctx, alvo);
  if (atual && "error" in atual) return `${titulo(alvo)}\n⚠️ ${atual.error}`;
  if (atual?.paga) return `${titulo(alvo)}\n⚠️ ${MSG_JA_PAGA(alvo)} — o sistema vai recusar.`;
  if (d.apagar) {
    return atual
      ? `Apagar a ${titulo(alvo).charAt(0).toLowerCase()}${titulo(alvo).slice(1)}: ${reais(atual.amount)}. O serviço volta a sair em branco na folha.`
      : `${titulo(alvo)}\n⚠️ Não há comissão dele nesse serviço — nada a apagar.`;
  }
  const { data, error } = await ctx.admin.rpc("registrar_comissao_servico", { ...paramsDoLancamento(alvo, d, args), p_autor: null, p_simular: true });
  if (error) return `${titulo(alvo)}\n⚠️ ${String(error.message).replace(/^(P0001|42501|23514|23505):\s*/, "")} — o sistema vai recusar.`;
  return String((data as Record<string, unknown> | null)?.message ?? "") || null;
}

// ═══ O PDF: folha (interna) ou resumo ═════════════════════════════════════════════════════════════

export type DocumentoDaComissao = "folha" | "resumo";
export type Destino = "mim" | "comissionado";

/** A folha é interna (preço do serviço, %, pagamento do cliente): nunca vai ao comissionado. */
export function destinoRecusado(documento: DocumentoDaComissao, para: Destino): string | null {
  return documento === "folha" && para === "comissionado"
    ? "A Folha de comissão do técnico é interna (tem o preço do serviço, o percentual e o pagamento do cliente): ela não vai ao comissionado. A ele vai o resumo (documento=resumo)."
    : null;
}

/** Impressão curta de um texto (djb2): entra na chave do envio, para que o papel corrigido não pareça repetido. */
export function impressaoDoTexto(t: string): string {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** O que muda na folha quando algo é lançado, corrigido ou apagado. */
export function impressaoDaFolha(f: FolhaComissao): string {
  return impressaoDoTexto(JSON.stringify(f.os.map((o) => [o.numero, o.linhas.map((l) => [l.n, l.dele?.valor ?? null, l.outros]), o.os_inteira.map((c) => c.valor)])));
}

const documentoDito = (v: unknown): DocumentoDaComissao => (String(v ?? "") === "resumo" ? "resumo" : "folha");
const destinoDito = (v: unknown): Destino => (String(v ?? "") === "comissionado" ? "comissionado" : "mim");
const empresaDe = (s: Record<string, string>) => ({ nome: s.company_name || "HBR", logoUrl: s.company_logo_url || null });

async function lerFolha(ctx: ToolCtx, pessoa: Pessoa, de: string, ate: string): Promise<FolhaComissao | { error: string }> {
  const r = await chamar(ctx, "folha_comissao", { p_favorecido_id: pessoa.id, p_de: de, p_ate: ate });
  if (r && typeof r === "object" && "error" in (r as Record<string, unknown>)) return r as { error: string };
  return r as FolhaComissao;
}

async function lerResumo(ctx: ToolCtx, pessoa: Pessoa, de: string, ate: string): Promise<ResumoComissao | { error: string }> {
  const r = await chamar(ctx, "resumo_comissao_comissionado", { p_favorecido_id: pessoa.id, p_de: de, p_ate: ate });
  if (r && typeof r === "object" && "error" in (r as Record<string, unknown>)) return r as { error: string };
  return r as ResumoComissao;
}

/** O cartão do SIM do resumo ao comissionado: para quem, que número e o texto inteiro que vai. */
export function textoDoCartaoDoResumo(pessoa: Pessoa, rotulo: string, resumo: ResumoComissao): string {
  return [
    `Mandar a *${pessoa.nome}* (WhatsApp ${pessoa.telefone || "SEM TELEFONE NO CADASTRO"}) o resumo dos serviços de ${rotulo}, em PDF, com este texto:`,
    "",
    resumo.texto,
    "",
    "Vai só OS, data, serviço e o valor dele — sem o preço do serviço, o percentual ou o pagamento do cliente.",
  ].join("\n");
}

export async function resumirEnvioDaFolhaDeComissao(ctx: ToolCtx, args: Record<string, unknown>): Promise<string | null> {
  const documento = documentoDito(args.documento);
  const para = destinoDito(args.para);
  const recusa = destinoRecusado(documento, para);
  if (recusa) return `Mandar ao comissionado\n⚠️ ${recusa}`;
  const pessoa = await acharComissionado(ctx, args.comissionado);
  if (para !== "comissionado") {
    // a si mesmo (no admin enxuto chega pela rede e vira cartão): diz que vai para quem pediu, não ao técnico
    if ("error" in pessoa) return `Mandar a você a ${documento === "folha" ? "folha de comissão" : "o resumo"}\n⚠️ ${pessoa.error}`;
    const m = mesDito(args.mes);
    const quando = "error" in m ? "" : `, ${m.rotulo}`;
    return `Mandar a VOCÊ (no seu WhatsApp) ${documento === "folha" ? "a Folha de comissão do técnico" : "o resumo dos serviços"} de *${pessoa.nome}*${quando}, em PDF. Nada vai a ele.`;
  }
  if ("error" in pessoa) return `Mandar o resumo ao comissionado\n⚠️ ${pessoa.error}`;
  const mes = mesDito(args.mes);
  if ("error" in mes) return `Mandar o resumo a ${pessoa.nome}\n⚠️ ${mes.error}`;
  const { data, error } = await ctx.admin.rpc("resumo_comissao_comissionado", { p_favorecido_id: pessoa.id, p_de: mes.de, p_ate: mes.ate, p_autor: null });
  if (error) return `Mandar o resumo a ${pessoa.nome}\n⚠️ ${error.message}`;
  const resumo = data as ResumoComissao;
  if (!resumo?.linhas?.length) return `Mandar o resumo a ${pessoa.nome}\n⚠️ Nenhum serviço com valor lançado em ${mes.rotulo} — não há o que mandar.`;
  return textoDoCartaoDoResumo(pessoa, mes.rotulo, resumo);
}

/** Um lançamento (ou apagar): resolve a pessoa, a OS e o serviço, confere se já foi paga e chama o banco. */
async function executarUmLancamento(ctx: ToolCtx, args: Record<string, unknown>): Promise<{ error: string } | { ok: true; valor?: unknown; teto?: unknown; aviso: string }> {
  const d = lancamentoDito(args);
  if ("error" in d) return d;
  const alvo = await resolverAlvo(ctx, args);
  if ("error" in alvo) return alvo;
  const atual = await comissaoNaLinha(ctx, alvo);
  if (atual && "error" in atual) return atual;
  if (atual?.paga) return { error: MSG_JA_PAGA(alvo) };
  if (d.apagar) {
    if (!atual) return { error: `Não há comissão de ${alvo.pessoa.nome} no serviço ${codigoDaLinha(alvo.os.numero, alvo.linha.n)}.` };
    const r = await chamar(ctx, "apagar_servico_prestador", { p_servico_id: atual.id }) as Record<string, unknown>;
    if (r && "error" in r) return { error: String(r.error) };
    return { ok: true, aviso: String(r?.message ?? "Comissão apagada.") };
  }
  const r = await chamar(ctx, "registrar_comissao_servico", paramsDoLancamento(alvo, d, args)) as Record<string, unknown>;
  if (r && "error" in r) return { error: String(r.error) };
  return { ok: true, valor: r?.valor, teto: r?.teto, aviso: String(r?.message ?? "") };
}

// ═══ As ferramentas ══════════════════════════════════════════════════════════════════════════════

export const comissaoServicoTools: ToolDef[] = [
  {
    name: "lancar_comissao_servico",
    description:
      "Lança a COMISSÃO de um comissionado num SERVIÇO da OS (a Folha de comissão do técnico, em Comissões): 'OS-00129 · 2 do " +
      "Alex, 25%', 'lança 180 pro Roberto no serviço 1 da OS 131', 'o Alex fez a instalação das baterias da 129: 30%'. O código " +
      "do papel 'OS-00129 · 2' = os 'OS-00129' e servico '2'; o serviço também pode ser parte do nome. Valor combinado em reais " +
      "OU percentual do serviço (o banco recusa se a soma de quem fez passar de 30% do serviço e diz quanto sobra). Lançar de " +
      "novo corrige; dois técnicos no mesmo serviço = um lançamento para cada. Entra no saldo quando o cliente pagar a OS. " +
      "Se faltar o valor, PERGUNTE (nunca suponha os 30%). apagar=true tira a comissão dele desse serviço. Não confundir com " +
      "registrar_servico_prestador (comissão da OS inteira) nem com o Checklist de entrega técnica (teste de equipamento). " +
      "SEM o número da OS: 'OS do Jorge, serviço do ar condicionado, feito pelo Alex, 20%' → cliente='Jorge', " +
      "servico='ar condicionado' (o sistema acha a OS do cliente que tem esse serviço; se houver mais de uma, devolve a lista " +
      "com número, data e barco — PERGUNTE qual, nunca escolha). VÁRIAS comissões na mesma mensagem → UMA chamada com " +
      "lancamentos=[{comissionado, os ou cliente, servico, valor ou percentual}, …] (até 10): um SIM só para todas. Item sem " +
      "quem fez ou sem valor dito: PERGUNTE antes de chamar. Pede confirmação.",
    input_schema: {
      type: "object",
      properties: {
        comissionado: { type: "string", description: "Nome como a pessoa falou ('Alex'). No lote, vale para o item que não diz o seu." },
        os: { type: "string", description: "Número da OS ('129', 'OS-00129') ou o código inteiro do papel ('OS-00129 · 2')." },
        cliente: { type: "string", description: "Sem o número da OS: o nome do cliente (ou do barco) como a pessoa falou ('Jorge')." },
        servico: { type: "string", description: "Número da linha na folha/OS (2) ou parte do nome do serviço. Vazio se veio no código." },
        valor: { type: "number", description: "Valor combinado em reais. Só se a pessoa DISSER. Sem percentual." },
        percentual: { type: "number", description: "Percentual do valor do serviço (25 = 25%). Só se a pessoa DISSER. Sem valor." },
        descricao: { type: "string", description: "O que ele fez, se a pessoa disser." },
        apagar: { type: "boolean", description: "Tirar a comissão dele desse serviço (lançada por engano). Fora do lote." },
        lancamentos: {
          type: "array",
          description: "Várias comissões de uma vez (um SIM para todas). Cada item com os mesmos campos acima (sem apagar).",
          items: {
            type: "object",
            properties: {
              comissionado: { type: "string" },
              os: { type: "string" },
              cliente: { type: "string" },
              servico: { type: "string" },
              valor: { type: "number" },
              percentual: { type: "number" },
              descricao: { type: "string" },
            },
          },
        },
      },
      required: [],
    },
    risk: "medium",
    roles: CARGOS,
    preValidar(args) {
      const a = (args ?? {}) as Record<string, unknown>;
      if (Array.isArray(a.lancamentos)) return loteDito(a);
      const d = lancamentoDito(a);
      return "error" in d ? d : null;
    },
    async execute(args, ctx) {
      const b = semAcesso(ctx);
      if (b) return b;
      const a = (args ?? {}) as Record<string, unknown>;
      if (!Array.isArray(a.lancamentos)) return await executarUmLancamento(ctx, a);
      const recusa = loteDito(a);
      if (recusa) return recusa;
      // um por um, na ordem: cada um passa pelas travas do banco; o que for recusado não segura os outros
      const feitos: string[] = [];
      const falhas: string[] = [];
      const itens = lancamentosDoPedido(a);
      for (let i = 0; i < itens.length; i++) {
        const r = await executarUmLancamento(ctx, itens[i]);
        if ("error" in r) falhas.push(`${i + 1}. ${r.error}`);
        else feitos.push(`${i + 1}. ${r.aviso || "lançada"}`);
      }
      return {
        ok: falhas.length === 0,
        lancadas: feitos.length,
        recusadas: falhas.length,
        aviso: [
          feitos.length ? `Lançadas (${feitos.length}):\n${feitos.join("\n")}` : "",
          falhas.length ? `Recusadas (${falhas.length}):\n${falhas.join("\n")}` : "",
        ].filter(Boolean).join("\n\n"),
      };
    },
  },
  {
    name: "enviar_folha_comissao",
    description:
      "Manda em PDF a FOLHA DE COMISSÃO DO TÉCNICO de um comissionado no mês (cada serviço das OS concluídas no mês: o lançado " +
      "preenchido e o resto em branco, com a sugestão de 30%) ou o RESUMO dos serviços dele (só OS, data, serviço e o valor " +
      "dele, com o total). 'me manda a folha de comissão do Alex de novembro' → documento=folha (vai a você). 'manda o resumo " +
      "de novembro pro Alex' → documento=resumo, para=comissionado (vai ao WhatsApp dele, só porque você pediu, com o SIM). " +
      "A folha é interna e NUNCA vai ao comissionado. Sem mês dito = o mês corrente. Não é o Checklist de entrega técnica.",
    input_schema: {
      type: "object",
      properties: {
        comissionado: { type: "string", description: "Nome como a pessoa falou ('Alex')." },
        documento: { type: "string", enum: ["folha", "resumo"], description: "folha (padrão; interna) ou resumo (o que pode ir ao comissionado)." },
        para: { type: "string", enum: ["mim", "comissionado"], description: "mim (padrão: quem pediu) ou comissionado (só o resumo, só quando pedirem)." },
        mes: { type: "string", description: "Mês da conclusão das OS: 'novembro', '11/2026', 'mês passado'. Vazio = o corrente." },
      },
      required: ["comissionado"],
    },
    risk: "medium",
    computeRisk: (args) => (destinoDito(args?.para) === "comissionado" ? "medium" : "low"),
    roles: CARGOS,
    preValidar(args) {
      const recusa = destinoRecusado(documentoDito(args?.documento), destinoDito(args?.para));
      return recusa ? { error: recusa } : null;
    },
    async execute(args, ctx) {
      const b = semAcesso(ctx);
      if (b) return b;
      const documento = documentoDito(args?.documento);
      const para = destinoDito(args?.para);
      const recusa = destinoRecusado(documento, para);
      if (recusa) return { error: recusa };
      const pessoa = await acharComissionado(ctx, args?.comissionado);
      if ("error" in pessoa) return pessoa;
      const mes = mesDito(args?.mes);
      if ("error" in mes) return mes;
      const empresa = empresaDe(ctx.settings);
      let doc: DocumentoPronto;
      if (documento === "folha") {
        const folha = await lerFolha(ctx, pessoa, mes.de, mes.ate);
        if ("error" in folha) return folha;
        const servicos = folha.os.reduce((n, o) => n + o.linhas.length + o.os_inteira.length, 0);
        doc = {
          html: montarFolhaConferenciaHtml({ folha, empresa, geradoEm: new Date() }),
          arquivo: limitarNomeDoArquivo(nomeDoArquivoDaFolha("folha-comissao", pessoa.nome, mes.de, mes.ate)),
          legenda: `Folha de comissão do técnico — ${pessoa.nome}, OS concluídas em ${mes.rotulo}` +
            (folha.os.length ? ` (${folha.os.length} OS, ${servicos} serviço(s)).` : ": nenhuma OS concluída no mês."),
          // o que está na folha entra na chave: corrigiu e pediu de novo = papel novo, vai (o mesmo papel em 2 min não)
          chave: chaveDeEnvio("agente-folha-comissao", pessoa.id, mes.de, mes.ate, impressaoDaFolha(folha)),
        };
      } else {
        const resumo = await lerResumo(ctx, pessoa, mes.de, mes.ate);
        if ("error" in resumo) return resumo;
        if (!resumo.linhas?.length) return { error: `${pessoa.nome} não tem serviço com valor lançado em ${mes.rotulo}: não há resumo a mandar.` };
        doc = {
          html: montarResumoComissaoHtml({ resumo, empresa, geradoEm: new Date() }),
          arquivo: limitarNomeDoArquivo(nomeDoArquivoDaFolha("resumo-servicos", pessoa.nome, mes.de, mes.ate)),
          legenda: para === "comissionado" ? resumo.texto : `Resumo de ${pessoa.nome} (o que iria a ele):\n${resumo.texto}`,
          chave: chaveDeEnvio("agente-resumo-comissao", pessoa.id, mes.de, mes.ate, para, impressaoDoTexto(resumo.texto)),
        };
      }
      let telefone: string;
      if (para === "comissionado") {
        if (!pessoa.telefone) return { error: `${pessoa.nome} não tem telefone no cadastro. Cadastre o WhatsApp dele em Financeiro › Favorecidos e peça de novo.` };
        telefone = pessoa.telefone;
      } else {
        const t = await telefoneDeQuemPediu(ctx);
        if (typeof t !== "string") return t;
        telefone = t;
      }
      const envio = await mandarPdf(ctx, telefone, doc, para === "comissionado" ? CONTEXTO_AO_COMISSIONADO : CONTEXTO_PARA_SI,
        `${documento === "folha" ? "folha de comissão" : "resumo de comissão"} de ${pessoa.nome}`);
      if (!envio.ok) {
        return { error: `Não consegui mandar o PDF (${envio.motivo}). A folha e o resumo também saem pela tela, em Financeiro › Contas a Pagar › Comissões.` };
      }
      if (envio.deduplicated) return { ok: true, deduplicated: true, aviso: "Esse PDF já foi mandado há instantes; não reenviei." };
      return {
        ok: true,
        aviso: envio.modoTeste
          ? `Modo de teste do WhatsApp ligado: o PDF foi para o número de TESTE${para === "comissionado" ? `, não para ${pessoa.nome}` : ""}.`
          : para === "comissionado"
            ? `Resumo de ${mes.rotulo} mandado a ${pessoa.nome}.`
            : `${documento === "folha" ? "Folha de comissão" : "Resumo"} de ${pessoa.nome} (${mes.rotulo}) mandado a você.`,
      };
    },
  },
];

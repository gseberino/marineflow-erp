// A RÉGUA DE COBRANÇA aprovada uma vez por cliente (dono, 02/12/2026).
//
// Decisões do dono:
//   1A — qualquer mensagem do cliente para a régua;
//   2B — os passos contam do VENCIMENTO: D+1, D+3, D+7 (fim de semana → próximo dia útil); os que já passaram são pulados;
//   3A — pagamento parcial para a régua e pede novo "sim";
//   4  — 3 versões aprovadas por passo ("OK nos 9 textos"), escolhidas para não parecer copia e cola;
//   5  — aviso ao dono a cada envio E o bloco "Régua" na lista "a cobrar" do dia seguinte;
//   6  — exceção liberada: o "sim" no cartão da régua vale para os 3 passos ("quero começar a trabalhar com cobrança
//        automática"). O cartão de LIGAR sempre pede o "sim" (ligar_regua_de_cobranca está em NEVER_AUTONOMOUS).
//   + no máximo 1 mensagem por dia ao cliente: qualquer mensagem nossa a ele no dia (do sistema, da fila ou à mão pelo
//     celular) passa o passo para o dia útil seguinte.
//   (02/12, 21h35, por voz) textos em tom natural, sem assinatura (o cliente não pode sentir robô), e o RITMO "3 por dia",
//     escolhido para o Jorge ciente do risco de denúncia na Meta: 9 mensagens em 3 dias úteis, às 9h, 13h e 17h, o tom
//     subindo DENTRO de cada dia (Pix de manhã → pede data à tarde → cartão/boleto no fim do dia; versões a, b, c por
//     dia). Com 3 horas de intervalo de qualquer mensagem nossa a ele (sistema, fila ou celular): se houver, aquela vai no
//     horário seguinte, sem mudar a ordem. O ritmo "padrao" (D+1/D+3/D+7) continua o de todo cliente que não pedir outro.
//
// Esta parte: as datas, os textos, a escolha da versão, a montagem do cartão (com as travas), a decisão de parar e a rodada
// que manda (chamada pela receivable-reminders). O envio ao cliente sai pelo whatsapp-send como AUTOMÁTICO (service role,
// origem "sistema"): lá valem a janela das 8h às 20h, o bloqueio do canal (opt-out), a chave anti-duplicado e o desvio do
// modo de teste. Recusa de negócio = { error } com a frase pronta; leitura que falha LANÇA.
import { telefoneLegivel, telefoneParaEnvio } from "../ai/tools/agendamento.ts";
import { AVISO_DE_FIXO, chaveTelefone, pareceTelefoneFixo } from "../ai/phone.ts";
import { chaveDeEnvio, diaLocal } from "../whatsapp/idempotencia.ts";
import { desviadoPorTeste } from "../whatsapp/marcar-enviado.ts";
import { brl, ddmm, diaDaSemana, somarDias } from "../secretario/base.ts";
import { horaEmBrasilia } from "./cobrar-juntas.ts";
import { lerPreLeituraDoVencimento, type PreLeituraDoVencimento } from "./lembrete-de-vencimento.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export const ACAO_LIGAR_REGUA = "ligar_regua_de_cobranca";
export const ACAO_PARAR_REGUA = "parar_regua_de_cobranca";
/** 'off' desliga a régua de TODOS os clientes (ausente = ligada). */
export const CHAVE_DO_INTERRUPTOR_DA_REGUA = "regua_cobranca_ativa";
export const DIAS_DOS_PASSOS = [1, 3, 7] as const;
/** O tom da mensagem (1 = lembrete com Pix, 2 = pede data, 3 = cartão/boleto); no ritmo padrão, é o próprio passo. */
export type NumeroDoPasso = 1 | 2 | 3;
export type Ritmo = "padrao" | "3_por_dia";
/** Os horários do ritmo "3 por dia" (Brasília), em dia útil. */
export const HORARIOS_3_POR_DIA = ["09:00", "13:00", "17:00"] as const;
/** As 9 mensagens do ritmo "3 por dia", em ordem: o tom sobe dentro de cada dia; um dia por letra. */
export const ORDEM_3_POR_DIA = ["1a", "2a", "3a", "1b", "2b", "3b", "1c", "2c", "3c"] as const;
/** Intervalo mínimo, no ritmo "3 por dia", entre qualquer mensagem nossa ao cliente e a próxima da régua. */
export const INTERVALO_MINIMO_HORAS = 3;

/** O relógio da régua (os testes trocam). */
export const relogioDaRegua = { agora: () => new Date() };

export const SEM_CARGO_DA_REGUA = "Só administrador ou financeiro liga ou para a régua de cobrança.";
export const SEM_RETRATO_DA_REGUA =
  "Nada foi ligado: este pedido não guardou o que você aprovou (o valor, as datas e os textos). Peça de novo que eu confiro e mostro.";

const ehUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const centavos = (v: unknown) => Math.round(Number(v ?? 0) * 100);
const DIAS_CURTOS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "seg 07/12" */
export function diaCurto(dia: string): string {
  return `${DIAS_CURTOS[diaDaSemana(dia)]} ${ddmm(dia)}`;
}

/** "01/12 15:56" em Brasília. */
export function quandoEmBrasilia(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

/** Minutos desde a meia-noite, em Brasília. */
export function minutosEmBrasilia(d: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", hour: "numeric", minute: "numeric", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return (Number(p.hour) % 24) * 60 + Number(p.minute);
}

/** "09:00" → 540 */
function minutosDoHorario(h: string): number {
  const [a, b] = h.split(":").map(Number);
  return a * 60 + (b || 0);
}

/** "09:00" → "9h"; "13:30" → "13h30" */
export function horaCurta(h: string): string {
  const [a, b] = h.split(":");
  return `${Number(a)}h${b && b !== "00" ? b : ""}`;
}

// ── as datas ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** O próprio dia, se for de segunda a sexta; senão a segunda seguinte. */
export function proximoDiaUtil(dia: string): string {
  let d = dia;
  while (diaDaSemana(d) === 0 || diaDaSemana(d) === 6) d = somarDias(d, 1);
  return d;
}

/** D+1, D+3 e D+7 do vencimento, no dia útil; dois passos nunca no mesmo dia (1 por dia: o seguinte vai ao próximo útil). */
export function datasDaRegua(vencimento: string): [string, string, string] {
  const saida: string[] = [];
  for (const n of DIAS_DOS_PASSOS) {
    let d = proximoDiaUtil(somarDias(vencimento, n));
    const anterior = saida[saida.length - 1];
    if (anterior && d <= anterior) d = proximoDiaUtil(somarDias(anterior, 1));
    saida.push(d);
  }
  return saida as [string, string, string];
}

/**
 * Os 9 horários do ritmo "3 por dia": os próximos horários (9h, 13h, 17h) em dia útil DEPOIS de `agora` — ligada à noite,
 * começa no dia útil seguinte às 9h; ligada às 10h, começa às 13h. Feriado não entra aqui: a rotina não roda no feriado e
 * a mensagem daquele horário vai no seguinte (a ordem não muda).
 */
export function horariosDe3PorDia(agora: Date): Array<{ data: string; hora: string }> {
  const hoje = diaLocal(agora);
  const minuto = minutosEmBrasilia(agora);
  const saida: Array<{ data: string; hora: string }> = [];
  for (let d = hoje; saida.length < ORDEM_3_POR_DIA.length; d = somarDias(d, 1)) {
    if (diaDaSemana(d) === 0 || diaDaSemana(d) === 6) continue;
    for (const hora of HORARIOS_3_POR_DIA) {
      if (saida.length >= ORDEM_3_POR_DIA.length) break;
      if (d > hoje || minutosDoHorario(hora) > minuto) saida.push({ data: d, hora });
    }
  }
  return saida;
}

// ── os textos ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface DadosDoTexto { nome: string; valor: number; descricao: string; vencimento: string; pix: string; empresa: string }

/**
 * Os 9 textos APROVADOS pelo dono em 02/12/2026 — reescritos em tom natural, de pessoa, sem assinatura nem negrito, no
 * estilo da mensagem que ele mesmo mandou ao Jorge (pedido do dono: "o cliente vê que não é uma cobrança automática por
 * robô"; aprovados às 21h35: "pode seguir em frente"). 3 versões por tom. Não mude nada aqui sem a aprovação dele. Os "b"
 * começam com "Bom dia"; à tarde o sistema troca por "Boa tarde" (trocarSaudacao).
 */
export const VERSOES: Record<NumeroDoPasso, Record<string, (d: DadosDoTexto) => string>> = {
  1: {
    "1a": (d) =>
      `Oi ${d.nome}, tudo bem? Passando só pra lembrar do pagamento da ${d.descricao}, de ${brl(d.valor)}, que venceu dia ${ddmm(d.vencimento)}. ` +
      `Se for mais prático, dá pra fazer por Pix: a chave é ${d.pix}. Se já pagou, desconsidera, tá?`,
    "1b": (d) =>
      `Bom dia, ${d.nome}! Tudo certo por aí? Só um lembrete rápido: ficou em aberto o pagamento da ${d.descricao} (${brl(d.valor)}), ` +
      `com vencimento em ${ddmm(d.vencimento)}. Pelo Pix é só usar a chave ${d.pix}. Qualquer coisa, me chama.`,
    "1c": (d) =>
      `Oi ${d.nome}! Conferindo aqui os pagamentos, vi que o da ${d.descricao} (${brl(d.valor)}, vencido em ${ddmm(d.vencimento)}) ainda não entrou. ` +
      `Se quiser pagar por Pix, a chave é ${d.pix}. Se já fez, me avisa que eu confiro.`,
  },
  2: {
    "2a": (d) =>
      `Oi ${d.nome}, tudo bem? Voltando aqui sobre o pagamento da ${d.descricao}, de ${brl(d.valor)}, que venceu dia ${ddmm(d.vencimento)}. ` +
      `Você consegue me dizer uma previsão de quando vai conseguir pagar?`,
    "2b": (d) =>
      `Bom dia, ${d.nome}! Ainda está em aberto aqui o valor da ${d.descricao} (${brl(d.valor)}, venceu em ${ddmm(d.vencimento)}). ` +
      `Me passa uma data que fica boa pra você, que eu deixo anotado.`,
    "2c": (d) =>
      `Oi ${d.nome}! Sobre a ${d.descricao}: o pagamento de ${brl(d.valor)} (vencido em ${ddmm(d.vencimento)}) ainda não entrou. ` +
      `Tem alguma previsão? Se tiver qualquer dúvida sobre o valor, me fala.`,
  },
  3: {
    "3a": (d) =>
      `${d.nome}, preciso de um retorno seu sobre o saldo em aberto da ${d.descricao} (${brl(d.valor)}, vencido em ${ddmm(d.vencimento)}). ` +
      `Se precisar, a gente ajusta a forma de pagamento: dá pra fazer no cartão de crédito, à vista ou parcelado, ou no boleto. ` +
      `É só me avisar que eu te mando o link ou os boletos por aqui.`,
    "3b": (d) =>
      `Bom dia, ${d.nome}. Ainda não tive retorno sobre o saldo da ${d.descricao}, de ${brl(d.valor)}, vencido em ${ddmm(d.vencimento)}. ` +
      `Se ficar melhor pra você, podemos fazer no cartão de crédito (à vista ou parcelado) ou no boleto. Me diz qual prefere que eu te envio por aqui.`,
    "3c": (d) =>
      `Oi ${d.nome}, tudo bem? Preciso muito de uma posição sua sobre o valor em aberto da ${d.descricao} (${brl(d.valor)}, desde ${ddmm(d.vencimento)}). ` +
      `Se o problema for a forma de pagamento, a gente resolve: cartão de crédito, à vista ou parcelado, ou boleto. Me responde aqui que eu já te mando o link ou os boletos.`,
  },
};

/** "Bom dia" vira "Boa tarde" a partir do meio-dia e "Boa noite" a partir das 18h (só no começo do texto). */
export function trocarSaudacao(texto: string, hora: number): string {
  if (hora >= 18) return texto.replace(/^Bom dia,/, "Boa noite,");
  return hora >= 12 ? texto.replace(/^Bom dia,/, "Boa tarde,") : texto;
}

function semente(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * A versão de cada passo: a MENOS usada nas réguas recentes (clientes do mesmo dia recebem estruturas diferentes); no
 * empate, a ordem sai do cliente (dois clientes novos não começam pela mesma). Pura.
 */
export function escolherVersoes(usos: Map<string, number>, clienteId: string): Record<NumeroDoPasso, string> {
  const saida = {} as Record<NumeroDoPasso, string>;
  for (const passo of [1, 2, 3] as NumeroDoPasso[]) {
    const ids = Object.keys(VERSOES[passo]);
    const giro = semente(`${clienteId}:${passo}`) % ids.length;
    const ordem = [...ids.slice(giro), ...ids.slice(0, giro)];
    saida[passo] = ordem.reduce((melhor, v) => ((usos.get(v) ?? 0) < (usos.get(melhor) ?? 0) ? v : melhor), ordem[0]);
  }
  return saida;
}

// ── a régua montada (o cartão do "sim") ─────────────────────────────────────────────────────────────────────────────

export type EstadoDoPasso = "pendente" | "pulado" | "enviado";

export interface PassoDaRegua {
  /** 1..3 no ritmo padrão; 1..9 no "3 por dia" */
  passo: number;
  data: string;
  /** "09:00": o horário (ritmo "3 por dia"); sem horário = sai na rodada do dia (10h40) */
  hora?: string;
  versao: string;
  texto: string;
  estado: EstadoDoPasso;
  enviado_em?: string | null;
  teste?: boolean;
}

export interface ContaDaRegua { id: string; saldo: number; vencimento: string }

export interface ReguaMontada {
  clienteId: string;
  nomeDoCliente: string;
  telefone: string;
  valor: number;
  vencimento: string;
  descricao: string;
  contas: ContaDaRegua[];
  passos: PassoDaRegua[];
  ritmo: Ritmo;
  /** ISO: a cobrança à mão informada; null = a régua conta da aprovação */
  cobradoAMaoEm: string | null;
  hoje: string;
}

function lerRitmo(bruto: unknown): Ritmo | { error: string } {
  const s = normal(String(bruto ?? "")).replace(/ /g, "_");
  if (!s || s === "padrao") return "padrao";
  if (s === "3_por_dia" || s === "tres_por_dia") return "3_por_dia";
  return { error: `Ritmo da régua desconhecido ("${String(bruto)}"): use "padrao" (D+1, D+3, D+7) ou "3_por_dia".` };
}

async function ler<T>(consulta: PromiseLike<{ data: unknown; error: unknown }>, oQue: string): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw new Error(`Não consegui ler ${oQue}: ${(error as { message?: string })?.message ?? error}`);
  return data as T;
}

function juntar(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  if (xs.length > 3) return `${xs.slice(0, 3).join(", ")} e mais ${xs.length - 3}`;
  return `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;
}

function normal(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** O cliente pelo id ou pelo nome dito (igual primeiro; senão todas as palavras ditas). */
async function acharCliente(db: Db, args: Record<string, unknown> | undefined): Promise<{ id: string } | { error: string }> {
  const id = String(args?.client_id ?? "").trim();
  if (ehUuid(id)) return { id };
  const dito = String(args?.cliente ?? "").trim();
  if (!dito) return { error: "Diga de qual cliente é a régua (o nome como está no cadastro)." };
  const primeira = normal(dito).split(" ").find((p) => p.length >= 2) ?? dito;
  const achados = await ler<Array<{ id: string; name: string | null }>>(
    db.from("clients").select("id, name").ilike("name", `%${primeira}%`).limit(200), "os clientes",
  ) ?? [];
  const d = normal(dito);
  const iguais = achados.filter((c) => normal(String(c.name ?? "")) === d);
  const palavras = d.split(" ").filter((p) => p.length >= 2);
  const lista = iguais.length ? iguais : achados.filter((c) => {
    const n = ` ${normal(String(c.name ?? ""))} `;
    return palavras.every((p) => n.includes(` ${p}`));
  });
  if (lista.length === 1) return { id: lista[0].id };
  if (lista.length > 1) return { error: `Qual cliente: ${lista.slice(0, 5).map((c) => c.name).join(" ou ")}?` };
  return { error: `Não achei o cliente "${dito}". Diga o nome como está no cadastro.` };
}

/** Quantas mensagens o cliente mandou depois de `desde` (só a contagem — nunca o conteúdo). */
export async function respostasDoCliente(db: Db, telefone: string, desde: string): Promise<{ n: number; ultima: string | null }> {
  const chave = chaveTelefone(telefone);
  if (!chave) return { n: 0, ultima: null };
  const linhas = await ler<Array<{ created_at: string }>>(
    db.from("whatsapp_messages").select("created_at").eq("direction", "inbound").like("phone_normalized", `%${chave}`)
      .gt("created_at", desde).order("created_at", { ascending: false }).limit(50),
    "as mensagens do cliente",
  ) ?? [];
  return { n: linhas.length, ultima: linhas[0]?.created_at ?? null };
}

/** Já saiu (ou está na fila) mensagem nossa ao cliente hoje? Conta o sistema, a fila e o celular (só contagem). */
export function jaFalamosHoje(db: Db, telefone: string, hoje: string): Promise<boolean> {
  return jaFalamosDesde(db, telefone, `${hoje}T03:00:00.000Z`); // 00:00 de Brasília
}

/** Saiu (ou está na fila) mensagem nossa ao cliente desde `inicio` (ISO)? Sistema, fila e celular (só contagem). */
export async function jaFalamosDesde(db: Db, telefone: string, inicio: string): Promise<boolean> {
  const chave = chaveTelefone(telefone);
  if (!chave) return false;
  const saidas = await ler<Array<{ id: string }>>(
    db.from("whatsapp_messages").select("id").eq("direction", "outbound").like("phone_normalized", `%${chave}`)
      .gte("created_at", inicio).limit(1),
    "as mensagens de hoje ao cliente",
  ) ?? [];
  if (saidas.length) return true;
  const fila = await ler<Array<{ id: string }>>(
    db.from("whatsapp_send_queue").select("id").like("phone_normalized", `%${chave}`).gte("created_at", inicio)
      .in("status", ["pending", "sending", "sent"]).limit(1),
    "a fila de hoje ao cliente",
  ) ?? [];
  return fila.length > 0;
}

async function lerUsosDasVersoes(admin: Db, hoje: string): Promise<Map<string, number>> {
  const linhas = await ler<Array<{ passos: PassoDaRegua[] | null }>>(
    admin.from("cobranca_reguas").select("passos").gte("aprovado_em", `${somarDias(hoje, -90)}T03:00:00.000Z`).limit(500),
    "as réguas recentes",
  ) ?? [];
  const usos = new Map<string, number>();
  for (const l of linhas) for (const p of l.passos ?? []) if (p.estado !== "pulado") usos.set(p.versao, (usos.get(p.versao) ?? 0) + 1);
  return usos;
}

function lerQuando(bruto: unknown): string | null | { error: string } {
  const s = String(bruto ?? "").trim();
  if (!s) return null;
  // "2026-12-01 15:56" ou "2026-12-01T15:56" sem fuso = Brasília
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(s);
  const d = m ? new Date(`${m[1]}T${m[2] ?? "12"}:${m[3] ?? "00"}:00-03:00`) : new Date(s);
  if (Number.isNaN(d.getTime())) return { error: `Não entendi quando foi a cobrança à mão ("${s}"). Diga dia e hora, como 2026-12-01 15:56.` };
  return d.toISOString();
}

export interface OpcoesDaMontagem {
  pre?: PreLeituraDoVencimento;
  /** as versões do retrato aprovado (o "sim" manda exatamente o que o cartão mostrou) */
  versoes?: Record<number, string>;
}

/**
 * Lê e confere tudo; devolve a régua do cartão. `db`: as leituras do cliente e das contas; `admin`: configurações, Extrato,
 * réguas e mensagens (service role).
 */
export async function montarRegua(db: Db, admin: Db, args: Record<string, unknown> | undefined, o: OpcoesDaMontagem = {}): Promise<ReguaMontada | { error: string }> {
  const agora = relogioDaRegua.agora();
  const hoje = diaLocal(agora);
  const achado = await acharCliente(db, args);
  if ("error" in achado) return achado;

  const cliente = await ler<{ id: string; name: string | null; display_name: string | null; whatsapp: string | null; phone: string | null; opt_out_whatsapp: boolean | null; generico: boolean | null } | null>(
    db.from("clients").select("id, name, display_name, whatsapp, phone, opt_out_whatsapp, generico").eq("id", achado.id).maybeSingle(),
    "o cadastro do cliente",
  );
  if (!cliente) return { error: "Cliente não encontrado no cadastro." };
  const nomeDoCliente = String(cliente.display_name ?? "").trim() || String(cliente.name ?? "").trim() || "cliente";

  const viva = await ler<Array<{ id: string; status: string; passos: PassoDaRegua[] | null }>>(
    admin.from("cobranca_reguas").select("id, status, passos").eq("client_id", cliente.id).in("status", ["ativa", "ligar"]).limit(1),
    "as réguas do cliente",
  ) ?? [];
  if (viva.length) {
    const prox = (viva[0].passos ?? []).find((p) => p.estado === "pendente");
    return {
      error: `${nomeDoCliente} já tem régua ligada (${viva[0].status === "ligar" ? "terminou: está em \"ligar\"" : prox ? `próximo passo ${diaCurto(prox.data)}` : "sem passo por mandar"}). ` +
        `Para trocar, peça "para a régua de ${nomeDoCliente}" antes.`,
    };
  }
  if (cliente.generico) return { error: `O cadastro ${nomeDoCliente} é genérico, sem CPF/CNPJ: não recebe cobrança automática.` };
  if (cliente.opt_out_whatsapp) return { error: `${nomeDoCliente} pediu para não receber mensagens no WhatsApp (opt-out).` };
  const telefone = telefoneParaEnvio(cliente.whatsapp || cliente.phone || "");
  if (!telefone) return { error: `Sem telefone válido no cadastro de ${nomeDoCliente} para a régua.` };

  const lidas = await ler<Array<{ id: string; service_order_id: string | null; description: string | null; due_date: string | null; balance_amount: number | string | null; is_deposit: boolean | null }>>(
    db.from("receivables").select("id, service_order_id, description, due_date, balance_amount, is_deposit")
      .eq("client_id", cliente.id).in("status", ["pending", "partially_paid"]).limit(200),
    "as contas a receber do cliente",
  ) ?? [];
  const vencidas = lidas.filter((c) => !c.is_deposit && centavos(c.balance_amount) > 0 && !!c.due_date && String(c.due_date).slice(0, 10) < hoje)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || a.id.localeCompare(b.id));
  if (!vencidas.length) return { error: `${nomeDoCliente} não tem conta vencida em aberto: não há o que cobrar.` };
  const contas: ContaDaRegua[] = vencidas.map((c) => ({ id: c.id, saldo: centavos(c.balance_amount) / 100, vencimento: String(c.due_date).slice(0, 10) }));
  const valor = contas.reduce((s, c) => s + centavos(c.saldo), 0) / 100;
  const vencimento = contas[0].vencimento;

  const pre = o.pre ?? await lerPreLeituraDoVencimento(admin);
  const esperando = pre.esperando.get(cliente.id) ?? [];
  if (esperando.length) {
    const lista = esperando.map((e) => `${brl(e.valor)}${e.data ? ` de ${ddmm(e.data)}` : ""}`).join(", ");
    return { error: `${nomeDoCliente} tem entrada esperando no Extrato (${lista}): pode já ter pago. Confira no Extrato antes de ligar a régua.` };
  }
  if (pre.piso > 0 && valor < pre.piso) return { error: `${brl(valor)} fica abaixo do piso de ${brl(pre.piso)} (Configurações): sem cobrança por WhatsApp.` };

  const ritmo = lerRitmo(args?.ritmo);
  if (typeof ritmo === "object") return ritmo;
  const datas = datasDaRegua(vencimento);
  if (ritmo === "padrao" && datas[2] < hoje) {
    return {
      error: `Os 3 passos de ${nomeDoCliente} já passaram (venceu em ${ddmm(vencimento)}; o D+7 foi ${diaCurto(datas[2])}): a régua não tem o que mandar. ` +
        "Cobre à mão (\"cobra o …\") ou ligue para ele.",
    };
  }

  const quando = lerQuando(args?.cobrado_a_mao_em);
  if (quando && typeof quando === "object") return quando;
  const cobradoAMaoEm = quando as string | null;
  if (cobradoAMaoEm && cobradoAMaoEm > agora.toISOString()) return { error: "A cobrança à mão informada está no futuro. Diga quando ela saiu." };
  if (cobradoAMaoEm) {
    const r = await respostasDoCliente(admin, telefone, cobradoAMaoEm);
    if (r.n > 0) {
      return {
        error: `${nomeDoCliente} já mandou ${r.n === 1 ? "1 mensagem" : `${r.n} mensagens`} depois da sua cobrança de ${quandoEmBrasilia(cobradoAMaoEm)} ` +
          `(a última ${quandoEmBrasilia(String(r.ultima))}): pela regra, a régua não começa. Veja a conversa.`,
      };
    }
  }

  const precisaDoPix = ritmo === "3_por_dia" || datas[0] >= hoje;
  const pixLido = await ler<{ value: unknown } | null>(admin.from("app_settings").select("value").eq("key", "pix_key").maybeSingle(), "a chave Pix");
  const pix = String(pixLido?.value ?? "").replace(/"/g, "").trim();
  if (precisaDoPix && !pix) return { error: "Não há chave Pix nas Configurações: o passo 1 da régua leva a chave. Cadastre a chave e peça de novo." };

  // "da *OS-00136*": os números das OS das contas (sem OS, a descrição da conta).
  const osIds = [...new Set(vencidas.map((c) => c.service_order_id).filter((x): x is string => !!x))];
  const numeros = new Map<string, string>();
  if (osIds.length) {
    const os = await ler<Array<{ id: string; service_order_number: string | null }>>(
      db.from("service_orders").select("id, service_order_number").in("id", osIds), "as OS das contas",
    ) ?? [];
    for (const x of os) if (x.service_order_number) numeros.set(String(x.id), x.service_order_number);
  }
  const descricao = juntar([...new Set(vencidas.map((c) =>
    (c.service_order_id && numeros.get(c.service_order_id)) || String(c.description ?? "").trim() || "cobrança pendente"
  ))]);

  const dados: DadosDoTexto = {
    nome: String(cliente.name ?? "").trim().split(/\s+/)[0] || "Cliente", valor, descricao, vencimento, pix, empresa: pre.empresa,
  };
  let passos: PassoDaRegua[];
  if (ritmo === "3_por_dia") {
    // ordem fixa (aprovada): o tom sobe dentro do dia; as versões a, b, c, uma por dia
    const horarios = horariosDe3PorDia(agora);
    passos = ORDEM_3_POR_DIA.map((versao, i) => {
      const tom = Number(versao[0]) as NumeroDoPasso;
      return { passo: i + 1, data: horarios[i].data, hora: horarios[i].hora, versao, texto: VERSOES[tom][versao](dados), estado: "pendente" };
    });
  } else {
    const versoes = o.versoes ?? escolherVersoes(await lerUsosDasVersoes(admin, hoje), cliente.id);
    passos = ([1, 2, 3] as NumeroDoPasso[]).map((n, i) => {
      const versao = VERSOES[n][versoes[n]] ? versoes[n] : Object.keys(VERSOES[n])[0];
      return { passo: n, data: datas[i], versao, texto: VERSOES[n][versao](dados), estado: datas[i] < hoje ? "pulado" : "pendente" };
    });
  }
  return { clienteId: cliente.id, nomeDoCliente, telefone, valor, vencimento, descricao, contas, passos, ritmo, cobradoAMaoEm, hoje };
}

/** "seg 07/12" ou "qui 03/12 9h" */
function quandoDoPasso(p: PassoDaRegua): string {
  return p.hora ? `${diaCurto(p.data)} ${horaCurta(p.hora)}` : diaCurto(p.data);
}

export function reguaRecusada(r: ReguaMontada | { error: string }): r is { error: string } {
  return typeof (r as { error?: unknown }).error === "string";
}

/** O cartão do "sim": quem, o valor, as 3 datas, o texto EXATO de cada passo que vai sair e quando a régua para. */
export function cartaoDaRegua(r: ReguaMontada, p: { teste?: boolean } = {}): string {
  const desde = r.cobradoAMaoEm ? `depois da sua cobrança de ${quandoEmBrasilia(r.cobradoAMaoEm)}` : "depois de ligada";
  const linhas = [
    `Régua de cobrança para *${r.nomeDoCliente}* — WhatsApp ${telefoneLegivel(r.telefone)}`,
    `Vencido: *${brl(r.valor)}* (${r.descricao}, venceu ${diaCurto(r.vencimento)}) · nada dele esperando no Extrato`,
  ];
  if (r.ritmo === "3_por_dia") {
    linhas.push(
      `Ritmo: 3 mensagens por dia útil (9h, 13h e 17h), ${r.passos.length} no total; com ${INTERVALO_MINIMO_HORAS} horas de intervalo de ` +
        "qualquer mensagem nossa a ele (sistema ou celular) — se houver, aquela vai no horário seguinte, na mesma ordem:",
    );
    for (const x of r.passos) linhas.push(`• ${quandoDoPasso(x)}:\n${x.texto}`);
  } else {
    linhas.push("Passos (D+1, D+3, D+7 do vencimento; fim de semana → próximo dia útil; no máximo 1 mensagem por dia):");
    for (const x of r.passos) {
      const rotulo = `D+${DIAS_DOS_PASSOS[x.passo - 1]} ${diaCurto(x.data)}`;
      linhas.push(x.estado === "pulado" ? `• ${rotulo} — já passou, não vai` : `• ${rotulo} — vai às 10h40:\n${x.texto}`);
    }
  }
  linhas.push(
    `Para sozinha se ele pagar, mandar qualquer mensagem (${desde}), prometer uma data, entrar dinheiro dele no Extrato, ` +
      "pagar só parte (aí peço novo sim) ou se você disser \"para a régua\".",
    `Sem pagamento nem resposta depois ${r.ritmo === "3_por_dia" ? "da última mensagem" : "do último passo"}: entra em "ligar" na lista a cobrar. Te aviso aqui a cada envio.`,
  );
  if (pareceTelefoneFixo(r.telefone)) linhas.push(`- ${AVISO_DE_FIXO}`);
  if (p.teste) linhas.push("- ⚠️ Modo de teste ligado: cada passo vai para o número de teste, não para o cliente.");
  return linhas.join("\n");
}

/** O retrato que o "sim" aprova (as versões entram: o "sim" manda os mesmos textos). */
export function retratoDaRegua(r: ReguaMontada): Record<string, unknown> {
  return {
    cliente: r.clienteId, telefone: r.telefone, valor: r.valor, contas: r.contas.map((c) => c.id).join(","),
    passos: r.passos.map((x) => `${x.passo}:${x.data}${x.hora ? `:${x.hora}` : ""}:${x.estado}`).join("|"),
    versoes: Object.fromEntries(r.passos.map((x) => [x.passo, x.versao])),
    textos: r.passos.filter((x) => x.estado !== "pulado").map((x) => x.texto),
    cobrado: r.cobradoAMaoEm,
    ritmo: r.ritmo,
  };
}

/** O que mudou entre o retrato aprovado e agora, em português; null = nada. */
export function oQueMudouNaRegua(retrato: Record<string, unknown>, agora: ReguaMontada): string | null {
  const novo = retratoDaRegua(agora);
  if (retrato.cliente !== novo.cliente) return "o cliente do pedido não é o mesmo";
  if (retrato.telefone !== novo.telefone) return "o telefone de destino mudou";
  if (centavos(retrato.valor) !== centavos(novo.valor)) return `o valor mudou (era ${brl(Number(retrato.valor))}, agora ${brl(agora.valor)})`;
  if (retrato.contas !== novo.contas) return "as contas vencidas mudaram";
  if ((retrato.ritmo ?? "padrao") !== novo.ritmo) return "o ritmo da régua mudou";
  if (retrato.passos !== novo.passos) return "as datas dos passos mudaram (virou o dia ou passou um horário?)";
  if (JSON.stringify(retrato.textos) !== JSON.stringify(novo.textos)) return "o texto de um passo mudou";
  if ((retrato.cobrado ?? null) !== novo.cobrado) return "a cobrança à mão informada mudou";
  return null;
}

/** O cartão pedido pelo assistente (buildPendingSummary): "⚠️ …" numa linha = recusa, sem pendência. */
export async function resumirRegua(admin: Db, args: Record<string, unknown>, p: { teste?: boolean } = {}): Promise<string> {
  const r = await montarRegua(admin, admin, args);
  if (reguaRecusada(r)) return `⚠️ ${r.error.replace(/\s*\n+\s*/g, " ")}`;
  return cartaoDaRegua(r, p);
}

/** O retrato para a pendência; null = não deu para conferir (o cartão recusa). */
export async function retratoDaPendenciaDaRegua(admin: Db, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const r = await montarRegua(admin, admin, args);
    return reguaRecusada(r) ? null : retratoDaRegua(r);
  } catch {
    return null;
  }
}

/** Grava a régua aprovada (a linha que a rotina segue). Erro LANÇA; outra régua viva do cliente = recusa. */
export async function gravarRegua(admin: Db, r: ReguaMontada, aprovadoPor: string | null): Promise<{ id: string } | { error: string }> {
  const agora = relogioDaRegua.agora().toISOString();
  const { data, error } = await admin.from("cobranca_reguas").insert({
    client_id: r.clienteId, status: "ativa", nome: r.nomeDoCliente, telefone: r.telefone, descricao: r.descricao,
    vencimento: r.vencimento, valor: r.valor, contas: r.contas, passos: r.passos, ritmo: r.ritmo,
    desde: r.cobradoAMaoEm ?? agora, cobrado_a_mao_em: r.cobradoAMaoEm, aprovado_por: aprovadoPor, aprovado_em: agora,
  }).select("id").single();
  if (error) {
    if ((error as { code?: string }).code === "23505") return { error: `${r.nomeDoCliente} já tem régua ligada.` };
    throw new Error(`Não consegui gravar a régua: ${(error as { message?: string }).message ?? error}`);
  }
  return { id: String((data as { id: string }).id) };
}

/** O resumo depois do "sim". */
export function confirmacaoDaRegua(r: ReguaMontada): string {
  const prox = r.passos.find((x) => x.estado === "pendente");
  const quando = prox ? (prox.hora ? `Primeira mensagem: ${diaCurto(prox.data)}, às ${horaCurta(prox.hora)}.` : `Próximo passo: ${diaCurto(prox.data)}, às 10h40.`) : "";
  return `Régua ligada para ${r.nomeDoCliente} (${brl(r.valor)}). ${quando} Te aviso a cada envio.`.replace(/\s+/g, " ").trim();
}

/** Para a régua viva do cliente (o dono pediu). */
export async function pararRegua(admin: Db, args: Record<string, unknown> | undefined): Promise<{ ok: true; mensagem: string } | { error: string }> {
  const achado = await acharCliente(admin, args);
  if ("error" in achado) return achado;
  const vivas = await ler<Array<{ id: string; nome: string }>>(
    admin.from("cobranca_reguas").select("id, nome").eq("client_id", achado.id).in("status", ["ativa", "ligar"]).limit(1),
    "a régua do cliente",
  ) ?? [];
  if (!vivas.length) return { error: "Este cliente não tem régua de cobrança ligada." };
  const motivo = String(args?.motivo ?? "").trim();
  const { error } = await admin.from("cobranca_reguas").update({
    status: "parada", motivo: motivo ? `parada por você: ${motivo}` : "parada por você",
    encerrada_em: relogioDaRegua.agora().toISOString(), updated_at: relogioDaRegua.agora().toISOString(),
  }).eq("id", vivas[0].id).in("status", ["ativa", "ligar"]);
  if (error) throw new Error(`Não consegui parar a régua: ${(error as { message?: string }).message ?? error}`);
  return { ok: true, mensagem: `Régua de ${vivas[0].nome} parada. Nada mais sai para ele por ela.` };
}

// ── a rodada (receivable-reminders) ──────────────────────────────────────────────────────────────────────────────────

export interface LinhaDaRegua {
  id: string;
  client_id: string;
  status: "ativa" | "ligar" | "concluida" | "parada";
  nome: string;
  telefone: string;
  descricao: string;
  vencimento: string;
  valor: number | string;
  contas: ContaDaRegua[];
  passos: PassoDaRegua[];
  /** ausente (linha antiga) = padrão */
  ritmo?: Ritmo | null;
  desde: string;
  ligar_em: string | null;
  motivo: string | null;
  encerrada_em: string | null;
  aprovado_em: string;
}

export interface EstadoParaParar {
  /** as contas aprovadas como estão agora (a que sumiu não vem) */
  contas: Array<{ id: string; status: string | null; saldo: number }>;
  respostas: { n: number; ultima: string | null };
  /** a data da promessa registrada depois da aprovação; null = nenhuma */
  promessa: string | null;
  esperando: Array<{ valor: number; data: string | null }>;
  cliente: { optOut: boolean; telefone: string | null } | null;
}

/** Para a régua? Pura. concluida = pagou; parada = o motivo (que vai ao dono). null = segue. */
export function decidirParada(l: LinhaDaRegua, e: EstadoParaParar): { status: "concluida" | "parada"; motivo: string } | null {
  const porId = new Map(e.contas.map((c) => [c.id, c]));
  const agora = l.contas.reduce((s, c) => {
    const x = porId.get(c.id);
    return s + (x && x.status !== "paid" && x.status !== "cancelled" ? centavos(x.saldo) : 0);
  }, 0);
  if (l.contas.some((c) => porId.get(c.id)?.status === "cancelled" || !porId.has(c.id))) {
    return { status: "parada", motivo: "uma conta da régua foi cancelada ou apagada" };
  }
  if (agora === 0) return { status: "concluida", motivo: "a conta foi paga" };
  if (agora !== centavos(l.valor)) {
    return { status: "parada", motivo: `o saldo mudou (era ${brl(Number(l.valor))}, agora ${brl(agora / 100)}) — pagamento parcial? Se quiser, peça para ligar a régua de novo com o saldo novo` };
  }
  if (e.respostas.n > 0) return { status: "parada", motivo: `ele respondeu no WhatsApp (${quandoEmBrasilia(String(e.respostas.ultima))}). Veja a conversa` };
  if (e.promessa) return { status: "parada", motivo: `ele prometeu pagar em ${ddmm(e.promessa)} (a promessa tem lembrete próprio)` };
  if (e.esperando.length) {
    return { status: "parada", motivo: `entrou dinheiro dele no Extrato (${e.esperando.map((x) => `${brl(x.valor)}${x.data ? ` de ${ddmm(x.data)}` : ""}`).join(", ")}): pode já ter pago` };
  }
  if (!e.cliente) return { status: "parada", motivo: "o cadastro do cliente não foi encontrado" };
  if (e.cliente.optOut) return { status: "parada", motivo: "ele pediu para não receber mensagens (opt-out)" };
  if (e.cliente.telefone !== l.telefone) return { status: "parada", motivo: "o telefone do cadastro mudou" };
  return null;
}

/** O aviso ao dono de um envio. */
export function avisoDoEnvio(l: LinhaDaRegua, passo: PassoDaRegua, p: { teste: boolean; ligarEm: string | null }): string {
  const prox = l.passos.find((x) => x.passo > passo.passo && x.estado === "pendente");
  const qual = passo.hora ? `a mensagem ${passo.passo}/${l.passos.length}` : `o passo ${passo.passo}/${l.passos.length}`;
  const depois = prox
    ? ` ${passo.hora ? "Próxima" : "Próximo passo"}: ${quandoDoPasso(prox)}.`
    : ` Se ele não pagar nem responder, entra em "ligar" na lista de ${p.ligarEm ? diaCurto(p.ligarEm) : "amanhã"}.`;
  return `📨 Régua de cobrança: enviei a *${l.nome}* ${qual} (${brl(Number(l.valor))} — ${l.descricao}, venceu ${ddmm(l.vencimento)}).${depois}` +
    (p.teste ? " (Modo de teste: foi para o número de TESTE, não para o cliente.)" : "");
}

/** O aviso ao dono de uma parada. */
export function avisoDaParada(l: LinhaDaRegua, d: { status: "concluida" | "parada"; motivo: string }): string {
  return d.status === "concluida"
    ? `✅ Régua de cobrança de *${l.nome}*: concluída — ${d.motivo} (${l.descricao}).`
    : `⏹️ Régua de cobrança de *${l.nome}* parou: ${d.motivo}.`;
}

export interface ResultadoDaRodadaDaRegua {
  enviados: Array<{ regua: string; nome: string; passo: number; teste: boolean }>;
  paradas: Array<{ regua: string; nome: string; status: string; motivo: string }>;
  adiados: Array<{ regua: string; nome: string; motivo: string }>;
  /** dry: o que sairia */
  sairia: Array<{ regua: string; nome: string; passo: number; texto: string }>;
  erros: string[];
}

type Envio = { ok: true; deduplicado?: boolean } | { recusado: string } | { erro: string };

/** Manda ao cliente pelo whatsapp-send como AUTOMÁTICO (service role, origem "sistema": janela, opt-out, chave, teste). */
export async function enviarPeloSistema(telefone: string, texto: string, chave: string, receivableId: string | null): Promise<Envio> {
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
      body: JSON.stringify({
        phone: telefone, message: texto, kind: "text", dedupe_key: chave, context: "regua_cobranca",
        ...(receivableId ? { receivable_id: receivableId } : {}),
      }),
    });
    const data = await r.json().catch(() => ({})) as { error?: unknown; recusado?: boolean; deduplicated?: boolean; em_andamento?: boolean };
    if (r.ok) return { ok: true, deduplicado: data.deduplicated === true };
    const erro = typeof data.error === "string" ? data.error : `HTTP ${r.status}`;
    // recusado (janela, opt-out) ou a mesma chave ainda sem desfecho (409): tenta na próxima rodada, sem marcar o passo
    return data.recusado || data.em_andamento ? { recusado: erro } : { erro };
  } catch (e) {
    return { erro: String((e as Error)?.message ?? e) };
  }
}

/** A chave do envio: uma por régua e passo ("já saiu" não sai de novo), com ":teste" quando desviado. */
export function chaveDoPasso(reguaId: string, passo: number, teste: boolean): string {
  return chaveDeEnvio("regua", reguaId, passo, teste ? "teste" : null);
}

async function avisarDono(admin: Db, dono: { phone: string } | null, texto: string, chave: string, agora: Date): Promise<void> {
  if (!dono?.phone) return;
  const { error } = await admin.from("whatsapp_send_queue").insert({
    phone_normalized: dono.phone, message: texto, source: "regua_cobranca", priority: 4, max_attempts: 10,
    scheduled_for: agora.toISOString(), dedupe_key: chave,
  });
  if (error && (error as { code?: string }).code !== "23505") throw new Error(`a fila recusou o aviso ao dono (${(error as { message?: string }).message ?? error})`);
}

async function lerEstado(admin: Db, l: LinhaDaRegua, pre: PreLeituraDoVencimento): Promise<EstadoParaParar> {
  const contas = await ler<Array<{ id: string; status: string | null; balance_amount: number | string | null }>>(
    admin.from("receivables").select("id, status, balance_amount").in("id", l.contas.map((c) => c.id)), "as contas da régua",
  ) ?? [];
  const cli = await ler<{ whatsapp: string | null; phone: string | null; opt_out_whatsapp: boolean | null } | null>(
    admin.from("clients").select("whatsapp, phone, opt_out_whatsapp").eq("id", l.client_id).maybeSingle(), "o cadastro do cliente",
  );
  const cobrancas = await ler<Array<{ id: string }>>(admin.from("collections").select("id").eq("client_id", l.client_id).limit(200), "as cobranças do cliente") ?? [];
  let promessa: string | null = null;
  if (cobrancas.length) {
    const ps = await ler<Array<{ promised_date: string | null; created_at: string }>>(
      admin.from("collection_contacts").select("promised_date, created_at").in("collection_id", cobrancas.map((c) => c.id))
        .eq("contact_type", "payment_promised").gt("created_at", l.aprovado_em).order("created_at", { ascending: false }).limit(1),
      "as promessas do cliente",
    ) ?? [];
    promessa = ps[0] ? String(ps[0].promised_date ?? ps[0].created_at).slice(0, 10) : null;
  }
  return {
    contas: contas.map((c) => ({ id: String(c.id), status: c.status, saldo: centavos(c.balance_amount) / 100 })),
    respostas: await respostasDoCliente(admin, l.telefone, l.desde),
    promessa,
    esperando: pre.esperando.get(l.client_id) ?? [],
    cliente: cli ? { optOut: !!cli.opt_out_whatsapp, telefone: telefoneParaEnvio(cli.whatsapp || cli.phone || "") } : null,
  };
}

/** O passo já está na hora? Sem horário: no dia. Com horário: no dia, a partir do horário (atrasado = vai já). */
export function passoNaHora(x: PassoDaRegua, hoje: string, minutoAgora: number): boolean {
  if (x.data < hoje) return true;
  if (x.data > hoje) return false;
  return !x.hora || minutoAgora >= minutosDoHorario(x.hora);
}

const COLUNAS_DA_REGUA = "id, client_id, status, nome, telefone, descricao, vencimento, valor, contas, passos, ritmo, desde, ligar_em, motivo, encerrada_em, aprovado_em";

/**
 * A rodada: para cada régua viva, confere se para; se segue, manda o passo que está na hora (um por régua por rodada).
 * Ritmo padrão: no máximo 1 mensagem nossa por dia ao cliente. "3 por dia": 3 horas de intervalo de qualquer mensagem nossa.
 * `soComHorario` (as rodadas das 9h, 13h e 17h): só as réguas "3 por dia". Sem ele (a rodada diária), as "3 por dia" só
 * conferem se param: o passo delas nunca sai fora dos horários. `dry` não grava nem manda (devolve o que
 * sairia). Um erro numa régua não derruba as outras (vai em `erros`). Leitura geral que falha LANÇA.
 */
export async function rodarReguas(admin: Db, p: {
  agora: Date; hoje: string; settings: Record<string, string>; dono: { phone: string } | null; dry?: boolean; pre?: PreLeituraDoVencimento;
  soComHorario?: boolean;
}): Promise<ResultadoDaRodadaDaRegua> {
  const res: ResultadoDaRodadaDaRegua = { enviados: [], paradas: [], adiados: [], sairia: [], erros: [] };
  const todas = await ler<LinhaDaRegua[]>(
    admin.from("cobranca_reguas").select(COLUNAS_DA_REGUA)
      .in("status", ["ativa", "ligar"]).order("aprovado_em", { ascending: true }).limit(100),
    "as réguas ligadas",
  ) ?? [];
  const linhas = p.soComHorario ? todas.filter((l) => l.ritmo === "3_por_dia") : todas;
  if (!linhas.length) return res;
  const pre = p.pre ?? await lerPreLeituraDoVencimento(admin);
  const teste = desviadoPorTeste(p.settings);
  const hora = horaEmBrasilia(p.agora);
  const minuto = minutosEmBrasilia(p.agora);

  for (const l of linhas) {
    try {
      const estado = await lerEstado(admin, l, pre);
      const parada = decidirParada(l, estado);
      if (parada) {
        res.paradas.push({ regua: l.id, nome: l.nome, status: parada.status, motivo: parada.motivo });
        if (p.dry) continue;
        const { error } = await admin.from("cobranca_reguas").update({
          status: parada.status, motivo: parada.motivo, encerrada_em: p.agora.toISOString(), updated_at: p.agora.toISOString(),
        }).eq("id", l.id).in("status", ["ativa", "ligar"]);
        if (error) throw new Error(`não consegui encerrar (${(error as { message?: string }).message ?? error})`);
        await avisarDono(admin, p.dono, avisoDaParada(l, parada), `regua_parou:${l.id}`, p.agora);
        continue;
      }
      if (l.status !== "ativa") continue;
      // "3 por dia" só manda nas rodadas das 9h, 13h e 17h. A rodada diária (10h40/15h40) só confere se para: em 03/12 ela
      // mandou a 2/9 do Jorge às 15h40 (a das 13h tinha sido adiada pelo intervalo de 3 horas) e empurrou a das 17h.
      if (l.ritmo === "3_por_dia" && !p.soComHorario) continue;
      const passo = (l.passos ?? []).find((x) => x.estado === "pendente");
      if (!passo || !passoNaHora(passo, p.hoje, minuto)) continue;
      if (passo.hora) {
        const desde = new Date(p.agora.getTime() - INTERVALO_MINIMO_HORAS * 3600_000).toISOString();
        if (await jaFalamosDesde(admin, l.telefone, desde)) {
          res.adiados.push({ regua: l.id, nome: l.nome, motivo: `já houve mensagem nossa a ele nas últimas ${INTERVALO_MINIMO_HORAS} horas: vai no próximo horário` });
          continue;
        }
      } else if (await jaFalamosHoje(admin, l.telefone, p.hoje)) {
        res.adiados.push({ regua: l.id, nome: l.nome, motivo: "já houve mensagem nossa a ele hoje (1 por dia): vai no próximo dia útil" });
        continue;
      }
      const texto = trocarSaudacao(passo.texto, hora);
      if (p.dry) {
        res.sairia.push({ regua: l.id, nome: l.nome, passo: passo.passo, texto });
        continue;
      }
      const envio = await enviarPeloSistema(l.telefone, texto, chaveDoPasso(l.id, passo.passo, teste), l.contas[0]?.id ?? null);
      if ("recusado" in envio) {
        res.adiados.push({ regua: l.id, nome: l.nome, motivo: `o envio recusou: ${envio.recusado}` });
        continue;
      }
      if ("erro" in envio) throw new Error(`o envio falhou: ${envio.erro}`);
      const ultimo = !l.passos.some((x) => x.passo > passo.passo && x.estado === "pendente");
      const ligarEm = ultimo ? proximoDiaUtil(somarDias(p.hoje, 1)) : null;
      const passos = l.passos.map((x) => x.passo === passo.passo ? { ...x, estado: "enviado" as const, enviado_em: p.agora.toISOString(), teste, texto } : x);
      const { error } = await admin.from("cobranca_reguas").update({
        passos, ...(ultimo ? { status: "ligar", ligar_em: ligarEm } : {}), updated_at: p.agora.toISOString(),
      }).eq("id", l.id).eq("status", "ativa");
      if (error) throw new Error(`enviado, mas não consegui marcar o passo (${(error as { message?: string }).message ?? error})`);
      res.enviados.push({ regua: l.id, nome: l.nome, passo: passo.passo, teste });
      await avisarDono(admin, p.dono, avisoDoEnvio({ ...l, passos }, passo, { teste, ligarEm }), `regua_enviou:${l.id}:${passo.passo}`, p.agora);
    } catch (e) {
      res.erros.push(`${l.nome}: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
    }
  }
  return res;
}

// ── na lista "a cobrar" ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * As linhas do bloco "Régua" da lista do dia (pura): as vivas e as que pararam desde ontem. `hoje` = o dia da lista.
 */
export function linhasDaReguaNaLista(reguas: LinhaDaRegua[], hoje: string): string[] {
  const ontem = somarDias(hoje, -1);
  const linhas: string[] = [];
  const ordem = [...reguas].sort((a, b) => a.nome.localeCompare(b.nome));
  for (const l of ordem.filter((x) => x.status === "ligar" && (x.ligar_em ?? hoje) <= hoje)) {
    const ultimo = [...l.passos].reverse().find((x) => x.estado === "enviado");
    linhas.push(`• *Ligar:* ${l.nome} — ${brl(Number(l.valor))}; a régua terminou sem resposta${ultimo?.enviado_em ? ` (último envio ${ddmm(diaLocal(new Date(ultimo.enviado_em)))})` : ""}`);
  }
  for (const l of ordem.filter((x) => x.status === "ativa" || (x.status === "ligar" && (x.ligar_em ?? hoje) > hoje))) {
    const enviados = l.passos.filter((x) => x.estado === "enviado" && x.enviado_em);
    const ultimo = enviados[enviados.length - 1];
    const prox = l.passos.find((x) => x.estado === "pendente");
    const nome = (x: PassoDaRegua) => `${x.hora ? "mensagem" : "passo"} ${x.passo}/${l.passos.length}`;
    const feito = ultimo ? `${nome(ultimo)} enviad${ultimo.hora ? "a" : "o"} ${ddmm(diaLocal(new Date(String(ultimo.enviado_em))))}` : "ligada";
    const depois = prox ? `próxim${prox.hora ? "a" : "o"}: ${nome(prox)} ${quandoDoPasso(prox)}` : `"ligar" ${l.ligar_em ? diaCurto(l.ligar_em) : "amanhã"}`;
    linhas.push(`• ${l.nome} — ${brl(Number(l.valor))}; ${feito}; ${depois}`);
  }
  for (const l of ordem.filter((x) => (x.status === "parada" || x.status === "concluida") && !!x.encerrada_em && diaLocal(new Date(String(x.encerrada_em))) >= ontem)) {
    linhas.push(`• ${l.nome} — ${l.status === "concluida" ? "concluída" : "parou"} ${ddmm(diaLocal(new Date(String(l.encerrada_em))))}: ${String(l.motivo ?? "").split(". ")[0].split(" — ")[0]}`);
  }
  return linhas;
}

/** Lê as réguas da lista (vivas + encerradas desde ontem). LANÇA em erro. */
export async function lerReguasDaLista(admin: Db, hoje: string): Promise<LinhaDaRegua[]> {
  const desde = `${somarDias(hoje, -1)}T03:00:00.000Z`;
  const vivas = await ler<LinhaDaRegua[]>(
    admin.from("cobranca_reguas").select(COLUNAS_DA_REGUA)
      .in("status", ["ativa", "ligar"]).limit(100),
    "as réguas ligadas",
  ) ?? [];
  const encerradas = await ler<LinhaDaRegua[]>(
    admin.from("cobranca_reguas").select(COLUNAS_DA_REGUA)
      .in("status", ["parada", "concluida"]).gte("encerrada_em", desde).limit(100),
    "as réguas encerradas",
  ) ?? [];
  return [...vivas, ...encerradas];
}

// A rodada do comprador (17/12/2026), a cada 5 min:
//  1. aplica o que o Claude do PC devolveu: leituras (preço e prazo → quote_responses) e juízos (o contexto da cotação);
//  2. pede o juízo de cada cotação cuja conversa mudou, e a leitura de cada resposta nova de fornecedor;
//  3. age, sempre olhando o juízo: avisa o dono do que só ele resolve e da compra já fechada fora do sistema, responde
//     com o agradecimento neutro quem não foi escolhido e perguntou pelo pedido, cobra quem está parado e avisa o
//     dono da cotação pronta para fechar.
//
// Modos (app_settings.cotacao_sozinha): 'desligado' não faz nada; 'seco' faz tudo menos agir — não grava preço, não
// manda nada a ninguém e anota em cotacao_acoes o que faria (a simulação com os dados reais); 'ligado' age.
// Todo texto que vai ao fornecedor é fixo (juizo-da-cotacao.ts e cotacao-sozinha.ts). Dinheiro fica com o dono.
import { lerAssinanteDoPc } from "../_shared/email/triagem-no-pc.ts";
import { classeDoJobDoPc, FALHA_NO_PC, RESPOSTA_INVALIDA } from "../_shared/ai/classe-do-erro.ts";
import { type AvisoDaFonte, CHAVE_FREIO, CHAVE_REGRAS, CHAVE_VOZ_UNICA, CHAVES_DOS_CONSUMIDORES } from "../_shared/uma-voz/portao.ts";
import {
  enfileirarAcorde, falaPeloPortao, lerDonoDaVoz, perguntarAoPortao, portaoDasConfiguracoes, registrarParaTodos,
} from "../_shared/uma-voz/registrar.ts";
import { destinatariosDoAviso } from "../_shared/whatsapp/lead-do-site.ts";
import { nomeDoFornecedor } from "../_shared/compras/melhor-compra.ts";
import { chaveTelefone } from "../_shared/ai/phone.ts";
import {
  assuntoDaCotacao, CHAVE_COTACAO_SOZINHA, type Cobrancas, CONVERSA_HUMANA_MS, type CotacaoAberta, ehMidia,
  type ItemDaCotacao, leituraDaResposta, linhaDoPedidoDeLeitura, type MensagemDaConversa, type ModoDaCotacao,
  modoDaCotacaoSozinha, prontaParaFechar, SILENCIO_ANTES_DE_LER_MS, type SituacaoDoFornecedor,
  textoDaProntaParaFechar, textoLegivel, type TotalDoFornecedor,
} from "../_shared/compras/cotacao-sozinha.ts";
import {
  type Candidato, COBRANCAS_MAXIMAS_DO_COMPRADOR, comNomes, compraDecidida, type FornecedorDoJuizo, horaDeCobrar, type Juizo,
  juizoConferido, juizoDoBanco, juizoParaOBanco, linhaDoPedidoDeJuizo, NOVA_TENTATIVA_DO_JUIZO_MS, quemCobrar,
  TENTATIVAS_DO_JUIZO, TEXTO_NEUTRO, textoDaCobranca, textoDaCompraDecidida, textoDaCompraIncerta, textoDasCobrancas,
  textoDoPagamento, textoDoQuePrecisaDoDono,
} from "../_shared/compras/juizo-da-cotacao.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
/** Uma linha lida do banco (formato livre, como no resto das funções). */
type Linha = Db;

export interface Resultado {
  ok: boolean;
  modo: ModoDaCotacao;
  aplicadas: number;
  precos: number;
  falhas: number;
  pedidas: number;
  juizos_pedidos: number;
  juizos_aplicados: number;
  cobrancas: number;
  neutros: number;
  decididas: number;
  prontas: number;
  avisos: number;
  /** No modo seco: quantas ações foram só anotadas. */
  simuladas: number;
  desligado?: boolean;
  sem_assinante?: boolean;
  erros: string[];
}

/** Cotação enviada há mais que isso sai do acompanhamento. */
const DIAS_DA_COTACAO = 30;
/** Cotação fechada ou cancelada há menos que isso ainda é olhada (quem não foi escolhido pode perguntar). */
const DIAS_DEPOIS_DE_FECHADA = 15;
const PARADO_PARA_COBRAR_MS = 24 * 3600_000;
const ESPERA_ENTRE_COBRANCAS_MS = 24 * 3600_000;

/** Os números da equipe (app_users e favorecidos), pela chave de 8 dígitos. Sem a lista, ninguém é lido. */
export async function chavesDaEquipe(admin: Db): Promise<Set<string>> {
  const [{ data: usuarios, error: e1 }, { data: favorecidos, error: e2 }] = await Promise.all([
    admin.from("app_users").select("phone_normalized"),
    admin.from("payees").select("phone"),
  ]);
  if (e1 || e2) throw new Error("não consegui ler os números da equipe");
  const s = new Set<string>();
  for (const u of (usuarios ?? []) as Linha[]) { const k = chaveTelefone(u.phone_normalized); if (k) s.add(k); }
  for (const f of (favorecidos ?? []) as Linha[]) { const k = chaveTelefone(f.phone); if (k) s.add(k); }
  return s;
}

// ─── Avisar e agir (o modo seco só anota) ───────────────────────────────────────────────────────────────────────────

async function lerConfiguracoes(admin: Db): Promise<Record<string, unknown>> {
  const { data } = await admin.from("app_settings").select("key, value")
    .in("key", ["whatsapp_reminder_recipients", CHAVE_COTACAO_SOZINHA, CHAVE_VOZ_UNICA, CHAVE_REGRAS, CHAVE_FREIO, ...CHAVES_DOS_CONSUMIDORES]);
  return Object.fromEntries(((data ?? []) as Array<{ key: string; value: unknown }>).map((s) => [s.key, s.value]));
}

/** Manda o aviso ao dono (portão da voz única ou fila). Devolve quantos entraram na fila. Nunca lança. */
export async function avisarDono(
  admin: Db, sMap: Record<string, unknown>, p: { aviso: AvisoDaFonte & { texto: string }; refId: string; source: string }, agora: Date,
): Promise<number> {
  let n = 0;
  try {
    const recipients = destinatariosDoAviso(sMap.whatsapp_reminder_recipients, "");
    if (!recipients.length) return 0;
    const portao = portaoDasConfiguracoes(sMap);
    const dono = portao.modo === "ligado" ? await lerDonoDaVoz(admin) : null;
    for (const to of recipients) {
      if (falaPeloPortao(portao, dono, to)) {
        const fala = await perguntarAoPortao(admin, to, p.aviso, agora);
        if (!fala.manda) continue;
        if (fala.acordou) {
          if (await enfileirarAcorde(admin, { phone: to, texto: p.aviso.texto, avisoId: fala.acordou, agora, source: p.source })) n++;
          continue;
        }
      }
      const { error } = await admin.from("whatsapp_send_queue").insert({
        phone_normalized: to, message: p.aviso.texto, source: p.source, source_ref_id: p.refId, priority: 1,
        dedupe_key: `${p.aviso.chave}:${to}`,
      });
      if (!error) n++;
      else if (error.code !== "23505") console.warn("cotacao-sozinha: aviso fora da fila", error.message ?? error);
    }
    if (portao.modo === "sombra") await registrarParaTodos(admin, portao.modo, recipients, [p.aviso], agora);
  } catch (e) {
    console.error("cotacao-sozinha: aviso ao dono falhou", e);
  }
  return n;
}

interface Acao {
  chave: string;
  tipo: "cobranca" | "nao_cobra" | "neutro" | "aviso" | "preco";
  quote_request_id?: string | null;
  supplier_id?: string | null;
  phone_normalized?: string | null;
  texto?: string | null;
  motivo?: string | null;
}

/** Anota a ação (uma vez por chave e modo). Devolve false se já estava anotada. Nunca lança. */
async function anotar(admin: Db, modo: ModoDaCotacao, a: Acao, agora: number): Promise<boolean> {
  try {
    const { data, error } = await admin.from("cotacao_acoes").upsert(
      { ...a, chave: `${modo}:${a.chave}`, modo, criado_em: new Date(agora).toISOString() },
      { onConflict: "chave", ignoreDuplicates: true },
    ).select("id");
    if (error) return error.code !== "23505" ? (console.warn("cotacao-sozinha: anotar", error.message), false) : false;
    return Array.isArray(data) ? data.length > 0 : !!data;
  } catch {
    return false;
  }
}

/** O aviso ao dono: no ligado, manda; no seco, só anota. */
async function avisar(
  admin: Db, r: Resultado, modo: ModoDaCotacao, sMap: Record<string, unknown>,
  p: { aviso: AvisoDaFonte & { texto: string }; refId: string; source: string; supplierId?: string | null }, agora: number,
): Promise<number> {
  if (modo !== "ligado") {
    if (await anotar(admin, modo, { chave: `aviso:${p.aviso.chave}`, tipo: "aviso", quote_request_id: p.refId, supplier_id: p.supplierId ?? null, texto: p.aviso.texto, motivo: String(p.aviso.fonte) }, agora)) r.simuladas++;
    return 0;
  }
  const n = await avisarDono(admin, sMap, p, new Date(agora));
  r.avisos += n;
  return n;
}

/** Mensagem a fornecedor: no ligado, entra na fila (uma vez pela chave); no seco, só anota. */
async function mandarAoFornecedor(
  admin: Db, r: Resultado, modo: ModoDaCotacao, a: Acao & { phone_normalized: string; texto: string; source: string }, agora: number,
): Promise<boolean> {
  if (modo !== "ligado") {
    const novo = await anotar(admin, modo, a, agora);
    if (novo) r.simuladas++;
    return novo;
  }
  const { error } = await admin.from("whatsapp_send_queue").insert({
    phone_normalized: a.phone_normalized, message: a.texto, source: a.source, source_ref_id: a.quote_request_id ?? null,
    priority: 2, dedupe_key: a.chave,
  });
  if (error) {
    if (error.code !== "23505") r.erros.push(`fila (${a.tipo}): ${error.message}`);
    return false;
  }
  await anotar(admin, modo, a, agora);
  return true;
}

// ─── O contexto da rodada ───────────────────────────────────────────────────────────────────────────────────────────

interface Envio {
  quote_request_id: string;
  supplier_id: string;
  phone_normalized: string;
  created_at: string;
}

type Mensagem = MensagemDaConversa & { id: string; sent_by?: string | null; saida_humana?: boolean | null };

export interface CotacaoDaRodada extends CotacaoAberta {
  status: string;
  notes: string | null;
  closed_at: string | null;
  envios: Envio[];
}

interface Contexto {
  cotacoes: Map<string, CotacaoDaRodada>;
  fornecedores: Map<string, Linha>;
  equipe: Set<string>;
  conversas: Map<string, Mensagem[]>;
  registros: Map<string, Array<{ supplier_id: string; quando: string; texto: string }>>;
}

/** As cotações abertas (envios dos últimos 30 dias) e as fechadas há pouco, com itens, envios e fornecedores. */
export async function cotacoesAbertas(admin: Db, agora: number): Promise<{ envios: Envio[]; cotacoes: Map<string, CotacaoDaRodada> }> {
  const desde = new Date(agora - DIAS_DA_COTACAO * 86_400_000).toISOString();
  const fechadaDesde = new Date(agora - DIAS_DEPOIS_DE_FECHADA * 86_400_000).toISOString();
  const [{ data: abertas, error }, { data: fechadas, error: eF }] = await Promise.all([
    admin.from("quote_requests").select("id, code, status, notes, closed_at").eq("status", "open").limit(200),
    admin.from("quote_requests").select("id, code, status, notes, closed_at").in("status", ["closed", "cancelled"]).gte("closed_at", fechadaDesde).limit(100),
  ]);
  if (error || eF) throw new Error(`ler cotações: ${(error ?? eF).message}`);
  const todas = [...((abertas ?? []) as Linha[]), ...((fechadas ?? []) as Linha[])];
  const ids = todas.map((q) => q.id as string);
  if (!ids.length) return { envios: [], cotacoes: new Map() };
  const [{ data: env, error: e1 }, { data: its, error: e2 }] = await Promise.all([
    admin.from("quote_request_sends").select("quote_request_id, supplier_id, phone_normalized, created_at")
      .in("quote_request_id", ids).gte("created_at", desde).limit(2000),
    admin.from("quote_request_items").select("quote_request_id, position, description, quantity").in("quote_request_id", ids).limit(4000),
  ]);
  if (e1 || e2) throw new Error(`ler envios e itens: ${(e1 ?? e2).message}`);
  const envios = ((env ?? []) as Envio[]).filter((e) => e.phone_normalized);
  const cotacoes = new Map<string, CotacaoDaRodada>();
  for (const q of todas) {
    const daCot = envios.filter((e) => e.quote_request_id === q.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (!daCot.length) continue;
    const itens = ((its ?? []) as Array<{ quote_request_id: string; position: number; description: string; quantity: number }>)
      .filter((i) => i.quote_request_id === q.id)
      .sort((a, b) => a.position - b.position)
      .map((i): ItemDaCotacao => ({ n: i.position, descricao: i.description, quantidade: Number(i.quantity) || 1 }));
    cotacoes.set(q.id, {
      quote_request_id: q.id, codigo: q.code, pedido_em: daCot[0].created_at, itens,
      status: q.status, notes: q.notes ?? null, closed_at: q.closed_at ?? null, envios: daCot,
    });
  }
  return { envios: envios.filter((e) => cotacoes.has(e.quote_request_id)), cotacoes };
}

function semCancelamento(s: unknown): boolean {
  return !/cancel/i.test(String(s ?? ""));
}

function brl(v: unknown): string {
  const n = Number(v);
  return Number.isFinite(n) ? `R$ ${n.toFixed(2).replace(".", ",")}` : "valor não informado";
}

async function lerContexto(admin: Db, agora: number): Promise<Contexto> {
  const { cotacoes } = await cotacoesAbertas(admin, agora);
  const ctx: Contexto = { cotacoes, fornecedores: new Map(), equipe: new Set(), conversas: new Map(), registros: new Map() };
  if (!cotacoes.size) return ctx;
  const todos = [...cotacoes.values()].flatMap((c) => c.envios);
  const sids = [...new Set(todos.map((e) => e.supplier_id))];
  const maisAntigo = new Date(Date.parse(todos.map((e) => e.created_at).sort()[0]) - 5 * 60_000).toISOString();
  const [{ data: sups }, equipe, { data: ocs }, { data: contas }, { data: comps }] = await Promise.all([
    admin.from("suppliers").select("id, name, trade_name, display_name, opt_out_whatsapp").in("id", sids),
    chavesDaEquipe(admin),
    admin.from("purchase_orders").select("supplier_id, po_number, status, total_amount, created_at").in("supplier_id", sids).gte("created_at", maisAntigo),
    admin.from("payables").select("supplier_id, description, amount, status, created_at").in("supplier_id", sids).gte("created_at", maisAntigo),
    admin.from("comprovantes").select("supplier_id, valor, situacao, recebido_em").in("supplier_id", sids).gte("recebido_em", maisAntigo),
  ]);
  for (const s of (sups ?? []) as Linha[]) ctx.fornecedores.set(s.id, s);
  ctx.equipe = equipe;
  const regs: Array<{ supplier_id: string; quando: string; texto: string }> = [];
  for (const o of ((ocs ?? []) as Linha[]).filter((o) => semCancelamento(o.status))) {
    regs.push({ supplier_id: o.supplier_id, quando: o.created_at, texto: `ordem de compra ${o.po_number} (${o.status}, ${brl(o.total_amount)})` });
  }
  for (const p of ((contas ?? []) as Linha[]).filter((p) => semCancelamento(p.status))) {
    regs.push({ supplier_id: p.supplier_id, quando: p.created_at, texto: `conta a pagar "${String(p.description ?? "").slice(0, 60)}" (${p.status}, ${brl(p.amount)})` });
  }
  for (const c of ((comps ?? []) as Linha[]).filter((c) => semCancelamento(c.situacao))) {
    regs.push({ supplier_id: c.supplier_id, quando: c.recebido_em, texto: `comprovante de pagamento (${brl(c.valor)})` });
  }
  for (const reg of regs) ctx.registros.set(reg.supplier_id, [...(ctx.registros.get(reg.supplier_id) ?? []), reg]);

  // As conversas: uma leitura por número, desde o pedido mais antigo. Número da equipe nunca é lido.
  const fones = [...new Set(todos.map((e) => e.phone_normalized))];
  for (const fone of fones) {
    const k = chaveTelefone(fone);
    if (!k || equipe.has(k)) continue;
    const { data: msgs, error } = await admin.from("whatsapp_messages")
      .select("id, direction, body, message_type, occurred_at, sent_by, saida_humana")
      .eq("phone_normalized", fone).gte("occurred_at", maisAntigo)
      .order("occurred_at", { ascending: false }).limit(80);
    if (error) throw new Error(`conversa: ${error.message}`);
    ctx.conversas.set(fone, ((msgs ?? []) as Mensagem[]).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)));
  }
  return ctx;
}

/** Os fornecedores da cotação como vão ao juízo (F1, F2… pela ordem do envio), sem os números da equipe. */
function fornecedoresDaCotacao(ctx: Contexto, q: CotacaoDaRodada): Array<FornecedorDoJuizo & { fone: string; ultima_recebida_id: string | null }> {
  const vistos = new Set<string>();
  const out: Array<FornecedorDoJuizo & { fone: string; ultima_recebida_id: string | null }> = [];
  const desde = Date.parse(q.pedido_em) - 5 * 60_000;
  for (const e of q.envios) {
    if (vistos.has(e.supplier_id)) continue;
    vistos.add(e.supplier_id);
    const conversa = (ctx.conversas.get(e.phone_normalized) ?? []).filter((m) => Date.parse(m.occurred_at) >= desde);
    if (!ctx.conversas.has(e.phone_normalized)) continue; // equipe (ou número sem chave): nunca lido
    const recebidas = conversa.filter((m) => m.direction === "inbound");
    out.push({
      ref: `F${out.length + 1}`, supplier_id: e.supplier_id, nome: nomeDoFornecedor(ctx.fornecedores.get(e.supplier_id) ?? null),
      conversa: conversa.map((m) => ({ direction: m.direction, body: m.body, message_type: m.message_type, occurred_at: m.occurred_at })),
      fone: e.phone_normalized, ultima_recebida_id: recebidas.length ? (conversa.filter((m) => m.direction === "inbound").at(-1) as Mensagem).id : null,
    });
  }
  return out;
}

function registrosDaCotacao(ctx: Contexto, q: CotacaoDaRodada, fs: FornecedorDoJuizo[]): { linhas: string[]; com: Set<string> } {
  const linhas: string[] = [];
  const com = new Set<string>();
  for (const f of fs) {
    for (const reg of (ctx.registros.get(f.supplier_id) ?? []).filter((x) => x.quando >= q.pedido_em)) {
      linhas.push(`${f.ref} (${f.nome}): ${reg.texto}`);
      com.add(f.supplier_id);
    }
  }
  return { linhas, com };
}

/** A assinatura da conversa como ela está agora: muda com mensagem nova, situação da cotação ou registro novo. */
function baseDaCotacao(ctx: Contexto, q: CotacaoDaRodada): { base: string; ultima: Mensagem | null } {
  const fs = fornecedoresDaCotacao(ctx, q);
  const desde = Date.parse(q.pedido_em) - 5 * 60_000;
  let ultima: Mensagem | null = null;
  for (const f of fs) {
    for (const m of ctx.conversas.get(f.fone) ?? []) {
      if (Date.parse(m.occurred_at) >= desde && (!ultima || m.occurred_at > ultima.occurred_at)) ultima = m;
    }
  }
  const regs = registrosDaCotacao(ctx, q, fs).linhas.length;
  return { base: `${ultima?.id ?? "-"}|${q.status}|${regs}`, ultima };
}

/** A situação no sistema, em texto para o juízo. */
function situacaoNoSistema(q: CotacaoDaRodada): string {
  const s = q.status === "open" ? "aberta" : q.status === "closed" ? "FECHADA no sistema" : "CANCELADA no sistema";
  return `${s}${q.notes ? `. Observações da HBR: ${q.notes.slice(0, 800)}` : ""}`;
}

// ─── 1. O que o PC devolveu ─────────────────────────────────────────────────────────────────────────────────────────

/** Registra um preço lido, com a regra de record_quote_response: corrige a resposta do mesmo item, nunca empilha. */
async function registrarPreco(
  admin: Db, supplierId: string, p: { quote_request_id: string; n: number; preco_unitario: number | null; prazo_dias: number | null; trecho: string },
): Promise<boolean> {
  const { data: item } = await admin.from("quote_request_items").select("id")
    .eq("quote_request_id", p.quote_request_id).eq("position", p.n).maybeSingle();
  if (!item?.id) return false;
  const { data: antes } = await admin.from("quote_responses").select("id, source, unit_price, lead_time_days, created_at")
    .eq("quote_request_id", p.quote_request_id).eq("supplier_id", supplierId).eq("quote_request_item_id", item.id)
    .order("created_at", { ascending: false }).limit(1);
  const existente = ((antes ?? []) as Array<{ id: string; source: string | null; unit_price: number | null; lead_time_days: number | null }>)[0];
  // O que alguém digitou à mão (tela ou "o preço é X") vale mais que a leitura automática.
  if (existente?.source === "manual") return false;
  const campos: Record<string, unknown> = {
    unit_price: p.preco_unitario ?? existente?.unit_price ?? null,
    lead_time_days: p.prazo_dias ?? existente?.lead_time_days ?? null,
    source: "text",
    source_excerpt: p.trecho,
  };
  if (existente) {
    const { error } = await admin.from("quote_responses").update(campos).eq("id", existente.id);
    return !error;
  }
  const { error } = await admin.from("quote_responses").insert({
    quote_request_id: p.quote_request_id, supplier_id: supplierId, quote_request_item_id: item.id, confirmed: false, ...campos,
  });
  return !error;
}

async function jobsDe(admin: Db, ids: string[]): Promise<Map<string, Linha>> {
  if (!ids.length) return new Map();
  const { data, error } = await admin.from("ai_jobs").select("id, status, error_code, response").in("id", ids);
  if (error) throw new Error(`ler jobs: ${error.message}`);
  return new Map(((data ?? []) as Linha[]).map((j) => [j.id, j]));
}

export async function aplicarLeituras(admin: Db, r: Resultado, modo: ModoDaCotacao, agora: number): Promise<void> {
  const { data: pend, error } = await admin.from("cotacao_leituras")
    .select("id, job_id, supplier_id, fornecedor, cotacoes, texto_do_fornecedor, criado_em").eq("situacao", "pedido").limit(50);
  if (error) { r.erros.push(`ler leituras: ${error.message}`); return; }
  const quando = new Date(agora).toISOString();
  for (const p of ((pend ?? []) as Linha[]).filter((p) => !p.job_id && agora - Date.parse(p.criado_em) > 10 * 60_000)) {
    await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: FALHA_NO_PC, atualizado_em: quando }).eq("id", p.id);
    r.falhas++;
  }
  const comJob = ((pend ?? []) as Linha[]).filter((p) => p.job_id);
  const porJob = await jobsDe(admin, comJob.map((p) => p.job_id));
  for (const p of comJob) {
    const job = porJob.get(p.job_id);
    if (!job) continue;
    if (job.status === "failed" || job.status === "cancelled") {
      await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: classeDoJobDoPc(job.status, job.error_code), atualizado_em: quando }).eq("id", p.id);
      r.falhas++;
      continue;
    }
    if (job.status !== "completed") continue;
    const cotacoes = (Array.isArray(p.cotacoes) ? p.cotacoes : []) as CotacaoAberta[];
    const dado = job.response && typeof job.response === "object" ? (job.response as Record<string, unknown>).data : null;
    const lida = leituraDaResposta(dado, cotacoes, String(p.texto_do_fornecedor ?? ""));
    if (!lida) {
      await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: RESPOSTA_INVALIDA, atualizado_em: quando }).eq("id", p.id);
      r.falhas++;
      continue;
    }
    let gravados = 0;
    if (modo === "ligado") {
      for (const preco of lida.precos) {
        // Só registra em cotação que continua aberta (alguém pode ter fechado enquanto o PC lia).
        const { data: q } = await admin.from("quote_requests").select("status").eq("id", preco.quote_request_id).maybeSingle();
        if (q?.status !== "open") continue;
        if (await registrarPreco(admin, p.supplier_id, preco)) gravados++;
      }
      if (lida.nao_tem_nada) {
        // "Não tenho nenhum desses": sai da cobrança e não trava o "pronta para fechar".
        for (const c of cotacoes) {
          await admin.from("cotacao_declinadas").upsert(
            { quote_request_id: c.quote_request_id, supplier_id: p.supplier_id, trecho: lida.nao_tem_nada },
            { onConflict: "quote_request_id,supplier_id", ignoreDuplicates: true },
          );
        }
      }
    } else if (lida.precos.length || lida.nao_tem_nada) {
      const texto = lida.precos.map((x) => `${x.codigo} item ${x.n}: ${x.preco_unitario ?? "sem preço"} / ${x.prazo_dias ?? "sem prazo"} dias ("${x.trecho}")`).join("; ") ||
        `não tem nada ("${lida.nao_tem_nada}")`;
      if (await anotar(admin, modo, { chave: `preco:${p.id}`, tipo: "preco", quote_request_id: cotacoes[0]?.quote_request_id ?? null, supplier_id: p.supplier_id, texto }, agora)) r.simuladas++;
    }
    r.precos += gravados;
    await admin.from("cotacao_leituras").update({ situacao: "pronto", registrados: gravados, resultado: lida, atualizado_em: quando }).eq("id", p.id);
    r.aplicadas++;
  }
}

export async function aplicarJuizos(admin: Db, r: Resultado, agora: number): Promise<void> {
  const { data: pend, error } = await admin.from("cotacao_juizos")
    .select("id, job_id, contexto, registros, criado_em").eq("situacao", "pedido").limit(50);
  if (error) { r.erros.push(`ler juízos: ${error.message}`); return; }
  const quando = new Date(agora).toISOString();
  for (const p of ((pend ?? []) as Linha[]).filter((p) => !p.job_id && agora - Date.parse(p.criado_em) > 10 * 60_000)) {
    await admin.from("cotacao_juizos").update({ situacao: "falhou", falha: FALHA_NO_PC, atualizado_em: quando }).eq("id", p.id);
    r.falhas++;
  }
  const comJob = ((pend ?? []) as Linha[]).filter((p) => p.job_id);
  const porJob = await jobsDe(admin, comJob.map((p) => p.job_id));
  for (const p of comJob) {
    const job = porJob.get(p.job_id);
    if (!job) continue;
    if (job.status === "failed" || job.status === "cancelled") {
      await admin.from("cotacao_juizos").update({ situacao: "falhou", falha: classeDoJobDoPc(job.status, job.error_code), atualizado_em: quando }).eq("id", p.id);
      r.falhas++;
      continue;
    }
    if (job.status !== "completed") continue;
    const fs = (Array.isArray(p.contexto?.fornecedores) ? p.contexto.fornecedores : []) as FornecedorDoJuizo[];
    const dado = job.response && typeof job.response === "object" ? (job.response as Record<string, unknown>).data : null;
    const j = juizoConferido(dado, fs, new Set((Array.isArray(p.registros) ? p.registros : []) as string[]));
    await admin.from("cotacao_juizos").update(j
      ? { situacao: "pronto", resultado: juizoParaOBanco(j), atualizado_em: quando }
      : { situacao: "falhou", falha: RESPOSTA_INVALIDA, atualizado_em: quando }).eq("id", p.id);
    if (j) r.juizos_aplicados++; else r.falhas++;
  }
}

// ─── 2. Os pedidos ao PC ────────────────────────────────────────────────────────────────────────────────────────────

interface JuizoNoBanco {
  id: string;
  quote_request_id: string;
  base: string;
  situacao: string;
  criado_em: string;
  refs: Array<{ ref?: string; supplier_id: string; ultima_recebida_id: string | null }>;
  juizo: Juizo | null;
}

async function juizosDasCotacoes(admin: Db, ids: string[]): Promise<Map<string, JuizoNoBanco[]>> {
  const out = new Map<string, JuizoNoBanco[]>();
  if (!ids.length) return out;
  const { data, error } = await admin.from("cotacao_juizos")
    .select("id, quote_request_id, base, situacao, criado_em, refs, resultado").in("quote_request_id", ids).limit(2000);
  if (error) throw new Error(`ler juízos: ${error.message}`);
  for (const l of (data ?? []) as Linha[]) {
    const v: JuizoNoBanco = {
      id: l.id, quote_request_id: l.quote_request_id, base: l.base, situacao: l.situacao, criado_em: l.criado_em,
      refs: Array.isArray(l.refs) ? l.refs : [], juizo: l.situacao === "pronto" ? juizoDoBanco(l.resultado) : null,
    };
    out.set(v.quote_request_id, [...(out.get(v.quote_request_id) ?? []), v]);
  }
  for (const [, v] of out) v.sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  return out;
}

export async function pedirJuizos(admin: Db, r: Resultado, ctx: Contexto, assinante: string, agora: number): Promise<void> {
  const juizos = await juizosDasCotacoes(admin, [...ctx.cotacoes.keys()]);
  for (const q of ctx.cotacoes.values()) {
    try {
      const fs = fornecedoresDaCotacao(ctx, q);
      if (!fs.length) continue;
      const { base, ultima } = baseDaCotacao(ctx, q);
      if (!ultima) continue;
      if (agora - Date.parse(ultima.occurred_at) < SILENCIO_ANTES_DE_LER_MS) continue; // ainda conversando
      if (q.status !== "open") {
        // Fechada ou cancelada: só interessa se alguém escreveu depois (pergunta pelo pedido, recado ao dono).
        const depois = fs.some((f) => f.conversa.some((m) => m.direction === "inbound" && q.closed_at && m.occurred_at > q.closed_at));
        if (!depois) continue;
      }
      const lista = juizos.get(q.quote_request_id) ?? [];
      const mesmos = lista.filter((x) => x.base === base);
      const ultimo = mesmos[0];
      let assinatura = base;
      if (ultimo) {
        if (ultimo.situacao !== "falhou") continue;
        if (mesmos.length >= TENTATIVAS_DO_JUIZO || agora - Date.parse(ultimo.criado_em) < NOVA_TENTATIVA_DO_JUIZO_MS) continue;
        assinatura = `${base}#${mesmos.length}`;
      }
      const regs = registrosDaCotacao(ctx, q, fs);
      const contexto = { fornecedores: fs.map(({ ref, supplier_id, nome, conversa }) => ({ ref, supplier_id, nome, conversa })) };
      const { data: linha, error: iErr } = await admin.from("cotacao_juizos").insert({
        quote_request_id: q.quote_request_id, base, assinatura, situacao: "pedido", contexto, registros: [...regs.com],
        refs: fs.map((f) => ({ ref: f.ref, supplier_id: f.supplier_id, ultima_recebida_id: f.ultima_recebida_id })),
      }).select("id").maybeSingle();
      if (iErr) { if (iErr.code !== "23505") r.erros.push(`gravar juízo: ${iErr.message}`); continue; }
      if (!linha?.id) continue;
      const pedido = linhaDoPedidoDeJuizo({
        juizoId: linha.id, assinante, cotacao: q, situacaoNoSistema: situacaoNoSistema(q), registros: regs.linhas, fornecedores: fs, agora,
      });
      const { data: job, error: jErr } = await admin.from("ai_jobs").insert(pedido).select("id").single();
      if (jErr || !job?.id) {
        await admin.from("cotacao_juizos").update({ situacao: "falhou", falha: FALHA_NO_PC }).eq("id", linha.id);
        r.falhas++;
        continue;
      }
      await admin.from("cotacao_juizos").update({ job_id: job.id }).eq("id", linha.id);
      r.juizos_pedidos++;
    } catch (err) {
      r.erros.push(`juízo ${q.codigo}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** A última leitura que valeu, a decisão que ela implica e se é da conversa como ela está agora. */
interface Estado {
  q: CotacaoDaRodada;
  j: JuizoNoBanco | null;
  atual: boolean;
  /** Ninguém mais é cobrado nem recebe "recebido" (fechada/cancelada no sistema ou pela conversa). */
  decidida: boolean;
  /** O vencedor provado (quem nunca recebe o neutro). */
  vencedor: string | null;
  /** Desistiu ou cancelou: todos podem receber o neutro. */
  todosPerdem: boolean;
}

function estados(ctx: Contexto, juizos: Map<string, JuizoNoBanco[]>): Estado[] {
  return [...ctx.cotacoes.values()].map((q) => {
    const lista = juizos.get(q.quote_request_id) ?? [];
    const j = lista.find((x) => x.situacao === "pronto" && x.juizo) ?? null;
    const atual = !!j && j.base === baseDaCotacao(ctx, q).base;
    const jz = j?.juizo ?? null;
    if (q.status === "cancelled") return { q, j, atual, decidida: true, vencedor: null, todosPerdem: true };
    if (q.status === "closed") return { q, j, atual, decidida: true, vencedor: jz?.situacao === "comprada" ? jz.vencedor : null, todosPerdem: false };
    return { q, j, atual, decidida: compraDecidida(jz), vencedor: jz?.situacao === "comprada" ? jz.vencedor : null, todosPerdem: jz?.situacao === "desistiu" };
  });
}

export async function pedirLeituras(
  admin: Db, r: Resultado, ctx: Contexto, est: Estado[], assinante: string, agora: number,
): Promise<void> {
  // Um pedido por fornecedor (o número para onde a cotação saiu), com as cotações abertas e ainda não decididas.
  const vivas = new Set(est.filter((e) => e.q.status === "open" && !e.decidida).map((e) => e.q.quote_request_id));
  const porFornecedor = new Map<string, { phone: string; supplier_id: string; envios: Envio[] }>();
  for (const q of ctx.cotacoes.values()) {
    if (!vivas.has(q.quote_request_id)) continue;
    for (const e of q.envios) {
      const k = `${e.supplier_id}:${e.phone_normalized}`;
      const v = porFornecedor.get(k) ?? { phone: e.phone_normalized, supplier_id: e.supplier_id, envios: [] };
      v.envios.push(e);
      porFornecedor.set(k, v);
    }
  }
  for (const [, f] of porFornecedor) {
    try {
      const conversa = ctx.conversas.get(f.phone);
      if (!conversa) continue; // equipe: nunca lido
      const desde = f.envios.map((e) => e.created_at).sort()[0];
      const recebidas = conversa.filter((m) => m.direction === "inbound" && m.occurred_at >= desde).reverse();
      if (!recebidas.length) continue;
      const ultima = recebidas[0];
      if (agora - Date.parse(ultima.occurred_at) < SILENCIO_ANTES_DE_LER_MS) continue; // ainda digitando
      const { data: ja } = await admin.from("cotacao_leituras").select("id").eq("supplier_id", f.supplier_id).eq("ultima_recebida_id", ultima.id).limit(1);
      if ((ja ?? []).length) continue;

      const cotacoes: CotacaoAberta[] = [...new Set(f.envios.map((e) => e.quote_request_id))].map((id) => ctx.cotacoes.get(id)!)
        .filter(Boolean).map(({ quote_request_id, codigo, pedido_em, itens }) => ({ quote_request_id, codigo, pedido_em, itens }));
      const fornecedor = nomeDoFornecedor(ctx.fornecedores.get(f.supplier_id) ?? null);
      const textoDoFornecedor = recebidas.map(textoLegivel).filter(Boolean).reverse().join("\n");
      const soMidia = !textoDoFornecedor.trim();
      const { data: linha, error: iErr } = await admin.from("cotacao_leituras").insert({
        supplier_id: f.supplier_id, phone_normalized: f.phone, fornecedor, ultima_recebida_id: ultima.id,
        ultima_recebida_em: ultima.occurred_at, cotacoes, texto_do_fornecedor: textoDoFornecedor,
        situacao: soMidia ? "sem_texto" : "pedido",
      }).select("id").maybeSingle();
      if (iErr) { if (iErr.code !== "23505") r.erros.push(`gravar leitura: ${iErr.message}`); continue; }
      if (!linha?.id) continue;
      // Só foto/PDF/vídeo: a leitura não abre. O dono fica sabendo no resumo da cotação (se ainda faltar o preço).
      if (soMidia) continue;
      const pedido = linhaDoPedidoDeLeitura({ leituraId: linha.id, assinante, fornecedor, cotacoes, conversa: conversa.filter((m) => m.occurred_at >= desde), agora });
      const { data: job, error: jErr } = await admin.from("ai_jobs").insert(pedido).select("id").single();
      if (jErr || !job?.id) {
        await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: FALHA_NO_PC }).eq("id", linha.id);
        r.falhas++;
        continue;
      }
      await admin.from("cotacao_leituras").update({ job_id: job.id }).eq("id", linha.id);
      r.pedidas++;
    } catch (err) {
      r.erros.push(`fornecedor: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

// ─── 3. Agir ────────────────────────────────────────────────────────────────────────────────────────────────────────

function humanaHaPouco(conversa: Mensagem[], agora: number): boolean {
  return conversa.some((m) => m.direction === "outbound" && agora - Date.parse(m.occurred_at) < CONVERSA_HUMANA_MS && (m.saida_humana === true || !!m.sent_by));
}

/**
 * Avisos ao dono que o juízo pede, sem espalhar: pagamento acorda (um por pedido do fornecedor); o que só ele decide
 * (alternativa, dado técnico, orçamento em foto/PDF sem preço registrado) vai numa mensagem por cotação; compra já
 * fechada fora do sistema e situação incerta vão na próxima mensagem fixa.
 */
async function avisosDoJuizo(
  admin: Db, r: Resultado, modo: ModoDaCotacao, sMap: Record<string, unknown>, ctx: Contexto, est: Estado[], sit: Linha[], agora: number,
) {
  for (const e of est) {
    const jz = e.j?.juizo;
    if (!e.j || !jz) continue;
    const qid = e.q.quote_request_id;
    const assunto = assuntoDaCotacao(e.q.itens);
    const nome = (sid: string) => nomeDoFornecedor(ctx.fornecedores.get(sid) ?? null);
    const ultima = (sid: string) => e.j!.refs.find((x) => x.supplier_id === sid)?.ultima_recebida_id ?? "-";
    const nomes = new Map(e.j.refs.filter((x) => x.ref).map((x) => [x.ref as string, nome(x.supplier_id)]));
    const legivel = (t: string) => comNomes(t, nomes);
    if (e.q.status === "open" && compraDecidida(jz)) {
      const n = await avisar(admin, r, modo, sMap, {
        aviso: {
          fonte: "cotacao_decidida", chave: `cotacao_decidida:${qid}:${jz.situacao}:${jz.vencedor ?? "-"}`,
          assunto: `cotacao:${e.q.codigo}`, destino: "proxima_fixa",
          texto: textoDaCompraDecidida({ codigo: e.q.codigo, assunto, situacao: jz.situacao, vencedor: jz.vencedor ? nome(jz.vencedor) : null, trecho: jz.trecho }),
          dados: { cotacao: e.q.codigo, quote_request_id: qid, situacao: jz.situacao, vencedor: jz.vencedor },
        },
        refId: qid, source: "aviso_cotacao",
      }, agora);
      if (n || modo !== "ligado") r.decididas++;
    } else if (e.q.status === "open" && jz.situacao === "incerto" && !jz.rebaixado && e.atual && jz.motivo) {
      await avisar(admin, r, modo, sMap, {
        aviso: {
          fonte: "cotacao_incerta", chave: `cotacao_incerta:${qid}`, assunto: `cotacao:${e.q.codigo}`, destino: "proxima_fixa",
          texto: textoDaCompraIncerta(e.q.codigo, assunto, legivel(jz.motivo)), dados: { cotacao: e.q.codigo, quote_request_id: qid },
        },
        refId: qid, source: "aviso_cotacao",
      }, agora);
    }
    const linhas: string[] = [];
    const marcas: string[] = [];
    for (const [sid, f] of jz.fornecedores) {
      if (!f.motivo_do_dono) continue;
      // Na compra decidida, só o vencedor fala com o dono (quem perdeu e perguntou recebe o neutro).
      if (e.decidida && sid !== e.vencedor) continue;
      if (f.pagamento) {
        await avisar(admin, r, modo, sMap, {
          aviso: {
            fonte: "cotacao_pagamento", chave: `cotacao_pagar:${qid}:${sid}:${ultima(sid)}`, assunto: `cotacao:${sid}`, destino: "acorde",
            texto: textoDoPagamento(nome(sid), e.q.codigo, legivel(f.motivo_do_dono)), dados: { cotacao: e.q.codigo, supplier_id: sid },
          },
          refId: qid, source: "aviso_cotacao", supplierId: sid,
        }, agora);
        continue;
      }
      linhas.push(`${nome(sid)}: ${legivel(f.motivo_do_dono)}`);
      marcas.push(`${sid}:${ultima(sid)}`);
    }
    if (e.q.status === "open" && !e.decidida) {
      // Orçamento em foto/PDF e nenhum preço registrado dele: o preço pode estar ali.
      for (const l of sit.filter((x) => x.quote_request_id === qid && (x.situacao === "sem_preco" || x.situacao === "sem_preco_e_prazo"))) {
        const conversa = l.fone ? ctx.conversas.get(l.fone) : undefined;
        if (!conversa?.some((m) => m.direction === "inbound" && m.occurred_at >= l.pedido_em && ehMidia(m))) continue;
        if (marcas.some((m) => m.startsWith(`${l.supplier_id}:`))) continue;
        linhas.push(`${nome(l.supplier_id)}: mandou o orçamento em foto ou PDF, que eu não leio — me passe o valor (não vou cobrar ele)`);
        marcas.push(`${l.supplier_id}:midia`);
      }
    }
    if (!linhas.length) continue;
    await avisar(admin, r, modo, sMap, {
      aviso: {
        fonte: "cotacao_duvida", chave: `cotacao_dono:${qid}:${marcas.sort().join(",")}`, assunto: `cotacao:${e.q.codigo}`, destino: "acorde",
        texto: textoDoQuePrecisaDoDono(e.q.codigo, assunto, linhas), dados: { cotacao: e.q.codigo, quote_request_id: qid },
      },
      refId: qid, source: "aviso_cotacao",
    }, agora);
  }
}

/** O agradecimento neutro a quem não foi escolhido e perguntou pelo pedido (uma vez por cotação e fornecedor). */
async function neutros(admin: Db, r: Resultado, modo: ModoDaCotacao, ctx: Contexto, est: Estado[], agora: number) {
  for (const e of est) {
    const jz = e.j?.juizo;
    if (!e.decidida || !jz || !e.atual) continue;
    if (!e.todosPerdem && !e.vencedor) continue; // sem o vencedor provado, o neutro poderia ir a ele: não manda
    for (const [sid, f] of jz.fornecedores) {
      if (!f.pergunta || sid === e.vencedor) continue;
      const sup = ctx.fornecedores.get(sid);
      if (sup?.opt_out_whatsapp === true) continue;
      const fone = e.q.envios.find((x) => x.supplier_id === sid)?.phone_normalized;
      const conversa = fone ? ctx.conversas.get(fone) : undefined;
      if (!fone || !conversa || humanaHaPouco(conversa, agora)) continue;
      if (await mandarAoFornecedor(admin, r, modo, {
        chave: `neutro_cotacao:${e.q.quote_request_id}:${sid}`, tipo: "neutro", quote_request_id: e.q.quote_request_id, supplier_id: sid,
        phone_normalized: fone, texto: TEXTO_NEUTRO, source: "neutro_cotacao", motivo: `perguntou: "${f.pergunta}"`,
      }, agora)) r.neutros++;
    }
  }
}

/** A cobrança: a regra fixa escolhe os candidatos; o juízo atual da conversa pode vetar; texto fixo. */
async function cobrancas(admin: Db, r: Resultado, modo: ModoDaCotacao, sMap: Record<string, unknown>, ctx: Contexto, est: Estado[], sit: Linha[], agora: number) {
  const abertas = est.filter((e) => e.q.status === "open");
  if (!abertas.length) return;
  const ids = abertas.map((e) => e.q.quote_request_id);
  const [{ data: cob }, { data: decl }] = await Promise.all([
    admin.from("cotacao_cobrancas").select("quote_request_id, supplier_id, numero, enviada_em").in("quote_request_id", ids),
    admin.from("cotacao_declinadas").select("quote_request_id, supplier_id").in("quote_request_id", ids),
  ]);
  for (const e of abertas) {
    const linhas = sit.filter((l) => l.quote_request_id === e.q.quote_request_id);
    const candidatos: Candidato[] = [];
    for (const l of linhas) {
      if (l.situacao === "completo" || !l.fone || !l.parado_desde) continue;
      if (agora - Date.parse(l.parado_desde) < PARADO_PARA_COBRAR_MS) continue;
      if (ctx.fornecedores.get(l.supplier_id)?.opt_out_whatsapp === true) continue;
      if (((decl ?? []) as Linha[]).some((d) => d.quote_request_id === l.quote_request_id && d.supplier_id === l.supplier_id)) continue;
      const conversa = ctx.conversas.get(l.fone);
      if (!conversa) continue; // equipe ou sem conversa lida
      // Sem a mensagem do pedido na conversa lida, o contexto está incompleto: não cobra.
      if (!conversa.some((m) => m.direction === "outbound" && Date.parse(m.occurred_at) >= Date.parse(l.pedido_em) - 5 * 60_000)) continue;
      // Mandou foto, PDF ou vídeo depois do pedido: o preço pode estar ali (a leitura não abre). Não cobra.
      if (conversa.some((m) => m.direction === "inbound" && m.occurred_at >= l.pedido_em && ehMidia(m))) continue;
      const feitas = ((cob ?? []) as Linha[]).filter((c) => c.quote_request_id === l.quote_request_id && c.supplier_id === l.supplier_id);
      const n = feitas.reduce((m, c) => Math.max(m, Number(c.numero) || 0), 0);
      const ultima = feitas.map((c) => String(c.enviada_em)).sort().at(-1);
      if (n >= COBRANCAS_MAXIMAS_DO_COMPRADOR || (ultima && agora - Date.parse(ultima) < ESPERA_ENTRE_COBRANCAS_MS)) continue;
      candidatos.push({ quote_request_id: l.quote_request_id, supplier_id: l.supplier_id, fornecedor: l.fornecedor, fone: l.fone, situacao: l.situacao, pedido_em: l.pedido_em, numero: n });
    }
    if (!candidatos.length) continue;
    const assunto = assuntoDaCotacao(e.q.itens);
    const nomes: string[] = [];
    for (const d of quemCobrar(candidatos, e.j?.juizo ?? null, e.atual, agora)) {
      const c = d.candidato;
      if (!d.cobrar) {
        if (e.j) await anotar(admin, modo, { chave: `nao_cobra:${c.quote_request_id}:${c.supplier_id}:${e.j.id}`, tipo: "nao_cobra", quote_request_id: c.quote_request_id, supplier_id: c.supplier_id, phone_normalized: c.fone, motivo: d.motivo }, agora);
        continue;
      }
      if (modo === "ligado" && !horaDeCobrar(agora)) continue;
      const texto = textoDaCobranca({ numero: c.numero, pedido_em: e.q.pedido_em, assunto, codigo: e.q.codigo, situacao: c.situacao });
      if (modo === "ligado") {
        const { error: cErr } = await admin.from("cotacao_cobrancas").insert({
          quote_request_id: c.quote_request_id, supplier_id: c.supplier_id, phone_normalized: c.fone, numero: c.numero + 1, mensagem: texto,
          enviada_em: new Date(agora).toISOString(),
        });
        if (cErr) { if (cErr.code !== "23505") r.erros.push(`cobrança: ${cErr.message}`); continue; }
      }
      if (await mandarAoFornecedor(admin, r, modo, {
        chave: `cobranca_cotacao:${c.quote_request_id}:${c.supplier_id}:${c.numero + 1}`, tipo: "cobranca", quote_request_id: c.quote_request_id,
        supplier_id: c.supplier_id, phone_normalized: c.fone, texto, source: "cobranca_cotacao", motivo: d.motivo,
      }, agora)) {
        r.cobrancas++;
        nomes.push(c.fornecedor + (c.numero === 1 ? " (2ª vez)" : ""));
      }
    }
    if (nomes.length) {
      // Ao dono, só na próxima mensagem fixa: não interrompe.
      await avisar(admin, r, modo, sMap, {
        aviso: {
          fonte: "cotacoes", chave: `cotacao:${e.q.codigo}:${new Date(agora - 3 * 3600_000).toISOString().slice(0, 10)}:cobrancas`,
          assunto: `cotacao:${e.q.codigo}`, destino: "proxima_fixa", texto: textoDasCobrancas(e.q.codigo, assunto, nomes),
          dados: { cotacao: e.q.codigo, quote_request_id: e.q.quote_request_id, cobrados: nomes },
        },
        refId: e.q.quote_request_id, source: "aviso_cotacao",
      }, agora);
    }
  }
}

export async function avisarProntas(admin: Db, r: Resultado, modo: ModoDaCotacao, sMap: Record<string, unknown>, est: Estado[], sit: Linha[], agora: number): Promise<void> {
  const vivas = est.filter((e) => e.q.status === "open" && !e.decidida);
  if (!vivas.length) return;
  const ids = vivas.map((e) => e.q.quote_request_id);
  const [{ data: cob }, { data: resp }, { data: decl }] = await Promise.all([
    admin.from("cotacao_cobrancas").select("quote_request_id, supplier_id, numero, enviada_em").in("quote_request_id", ids),
    admin.from("quote_responses").select("quote_request_id, supplier_id, quote_request_item_id, unit_price, lead_time_days, quote_request_items(quantity)")
      .in("quote_request_id", ids),
    admin.from("cotacao_declinadas").select("quote_request_id, supplier_id").in("quote_request_id", ids),
  ]);
  for (const e of vivas) {
    const id = e.q.quote_request_id;
    const daCot = (sit as SituacaoDoFornecedor[]).filter((l) => l.quote_request_id === id);
    if (!daCot.length) continue;
    const naoTem = new Set(((decl ?? []) as Linha[]).filter((d) => d.quote_request_id === id).map((d) => d.supplier_id as string));
    const cobs = new Map<string, Cobrancas>();
    for (const c of ((cob ?? []) as Linha[]).filter((c) => c.quote_request_id === id)) {
      const v = cobs.get(c.supplier_id) ?? { n: 0, ultima: null };
      v.n = Math.max(v.n, Number(c.numero) || 0);
      if (!v.ultima || c.enviada_em > v.ultima) v.ultima = c.enviada_em;
      cobs.set(c.supplier_id, v);
    }
    if (!prontaParaFechar(daCot, cobs, agora, naoTem)) continue;
    const totais: TotalDoFornecedor[] = [];
    for (const l of daCot.filter((x) => x.situacao !== "sem_resposta" && !naoTem.has(x.supplier_id))) {
      const rs = ((resp ?? []) as Linha[]).filter((x) => x.quote_request_id === id && x.supplier_id === l.supplier_id && x.unit_price != null);
      if (!rs.length) continue;
      const itens = new Set(rs.map((x) => x.quote_request_item_id));
      const total = rs.reduce((s, x) => s + Number(x.unit_price) * (Number(x.quote_request_items?.quantity) || 1), 0);
      const prazos = rs.map((x) => x.lead_time_days).filter((x) => x != null).map(Number);
      totais.push({ fornecedor: l.fornecedor, itens_com_preco: itens.size, total, prazo_max_dias: prazos.length ? Math.max(...prazos) : null });
    }
    if (!totais.length) continue;
    const texto = textoDaProntaParaFechar({
      codigo: e.q.codigo, assunto: assuntoDaCotacao(e.q.itens), n_itens: e.q.itens.length, totais,
      sem_resposta: daCot.filter((l) => l.situacao !== "completo" && !naoTem.has(l.supplier_id)).map((l) => l.fornecedor),
      nao_tem: daCot.filter((l) => naoTem.has(l.supplier_id)).map((l) => l.fornecedor),
    });
    const n = await avisar(admin, r, modo, sMap, {
      aviso: {
        fonte: "cotacao_pronta", chave: `cotacao_pronta:${id}`, assunto: `cotacao_pronta:${id}`, destino: "acorde", texto,
        dados: { cotacao: e.q.codigo, quote_request_id: id },
      },
      refId: id, source: "aviso_cotacao",
    }, agora);
    if (n) r.prontas++;
  }
}

export async function rodada(admin: Db, agora = Date.now()): Promise<Resultado> {
  const r: Resultado = {
    ok: true, modo: "desligado", aplicadas: 0, precos: 0, falhas: 0, pedidas: 0, juizos_pedidos: 0, juizos_aplicados: 0,
    cobrancas: 0, neutros: 0, decididas: 0, prontas: 0, avisos: 0, simuladas: 0, erros: [],
  };
  try {
    const sMap = await lerConfiguracoes(admin);
    r.modo = modoDaCotacaoSozinha(sMap[CHAVE_COTACAO_SOZINHA]);
    if (r.modo === "desligado") {
      r.desligado = true;
      return r;
    }
    await aplicarLeituras(admin, r, r.modo, agora);
    await aplicarJuizos(admin, r, agora);
    const ctx = await lerContexto(admin, agora);
    const assinante = await lerAssinanteDoPc(admin);
    if (!assinante) r.sem_assinante = true;
    else await pedirJuizos(admin, r, ctx, assinante, agora);
    const est = estados(ctx, await juizosDasCotacoes(admin, [...ctx.cotacoes.keys()]));
    if (assinante) await pedirLeituras(admin, r, ctx, est, assinante, agora);
    let sit: Linha[] = [];
    if (ctx.cotacoes.size) {
      const { data, error } = await admin.rpc("cotacoes_em_aberto", { p_agora: new Date(agora).toISOString() });
      if (error) r.erros.push(`situação das cotações: ${error.message}`);
      else sit = (data ?? []) as Linha[];
    }
    await avisosDoJuizo(admin, r, r.modo, sMap, ctx, est, sit, agora);
    await neutros(admin, r, r.modo, ctx, est, agora);
    await cobrancas(admin, r, r.modo, sMap, ctx, est, sit, agora);
    await avisarProntas(admin, r, r.modo, sMap, est, sit, agora);
  } catch (err) {
    r.ok = false;
    r.erros.push(err instanceof Error ? err.message : String(err));
  }
  return r;
}

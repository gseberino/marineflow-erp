// Notas para aprovar (item 9, 17/12/2026): o dono aprova ou recusa VÁRIAS notas de uma vez pelo WhatsApp.
//
// Toda nota sobre cliente, barco ou fornecedor nasce PENDENTE (verification_status 'candidate'), seja correção do dono,
// algo que ele contou, algo que o assistente observou ou algo tirado de mensagem de terceiro. Só a aprovada entra no
// contexto e no resumo do cliente (resumo-do-cliente.ts). Para não encher o dono de mensagens:
//   · a manhã diz numa linha quantas esperam ("responda *notas para aprovar*") — só com a chave 'on';
//   · listar_notas_para_aprovar mostra a lista numerada pelo NÚMERO da nota (coluna numero, estável: não muda quando
//     outra é decidida ou chega, ao contrário de uma posição na lista);
//   · revisar_notas decide todas numa chamada ("aprova 12 e 15, recusa 13"). Aprovar pede o "sim" (é o portão humano da
//     memória: o cartão mostra o texto de cada nota); só recusar segue direto.

import type { RiskLevel } from "../tools/registry.ts";
import { clienteDaNota, manterResumoDoCliente, memoriaLigada } from "./resumo-do-cliente.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export interface NotaPendente {
  id: string;
  numero: number;
  title: string;
  body: string;
  scope: string;
  client_id?: string | null;
  vessel_id?: string | null;
  supplier_id?: string | null;
  source?: string | null;
  source_reference?: string | null;
  verification_status: string;
  created_at?: string | null;
}

const CAMPOS = "id, numero, title, body, topic, scope, client_id, vessel_id, supplier_id, source, source_reference, verification_status, created_at";

/** De onde veio a nota, em português. */
export function origemDaNota(n: { source?: string | null; source_reference?: string | null }): string {
  const ref = String(n.source_reference ?? "");
  if (ref === "correcao_do_dono") return "você me corrigiu";
  if (ref === "texto_de_terceiro") return "tirei de mensagem de terceiro — confira";
  if (ref === "dito_pelo_dono" || n.source === "human") return "você me disse";
  return "eu observei";
}

/** Os números pedidos: inteiros positivos, sem repetir (ordem de chegada). Descarta o resto. */
export function numerosDe(v: unknown): number[] {
  const lista = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  const r: number[] = [];
  for (const x of lista) {
    const n = typeof x === "number" ? x : Number(String(x).replace(/^#/, "").trim());
    if (Number.isInteger(n) && n > 0 && !r.includes(n)) r.push(n);
  }
  return r;
}

/** O pedido de revisar_notas, conferido só pelos argumentos. `erro` = recusa antes de qualquer coisa. */
export function pedidoDeRevisao(args: unknown): { aprovar: number[]; recusar: number[]; erro: string | null } {
  try {
    const a = (args && typeof args === "object" && !Array.isArray(args) ? args : {}) as Record<string, unknown>;
    const aprovar = numerosDe(a.aprovar);
    const recusar = numerosDe(a.recusar);
    if (!aprovar.length && !recusar.length) return { aprovar, recusar, erro: "Diga os números das notas a aprovar e/ou recusar." };
    const nosDois = aprovar.filter((n) => recusar.includes(n));
    if (nosDois.length) return { aprovar, recusar, erro: `A nota #${nosDois.join(", #")} está para aprovar e recusar ao mesmo tempo: pergunte ao dono qual vale.` };
    return { aprovar, recusar, erro: null };
  } catch {
    return { aprovar: [], recusar: [], erro: "Diga os números das notas a aprovar e/ou recusar." };
  }
}

/** Aprovar pede o "sim" (medium); só recusar segue direto (low). Total: argumento torto = medium. */
export function riscoDeRevisarNotas(args: unknown): RiskLevel {
  try {
    const p = pedidoDeRevisao(args);
    return p.aprovar.length === 0 && p.recusar.length > 0 && !p.erro ? "low" : "medium";
  } catch {
    return "medium";
  }
}

/** Os nomes de quem as notas falam: "Sérgio (cliente)", "Phantom 500 (barco)", "Rente (fornecedor)". */
async function nomesDasEntidades(admin: Db, notas: NotaPendente[]): Promise<(n: NotaPendente) => string> {
  const ler = async (tabela: string, ids: string[]) => {
    if (!ids.length) return new Map<string, string>();
    const { data } = await admin.from(tabela).select("id, name").in("id", ids);
    return new Map(((data as Array<{ id: string; name: string }>) ?? []).map((r) => [r.id, String(r.name ?? "")]));
  };
  const unicos = (k: "client_id" | "vessel_id" | "supplier_id") => [...new Set(notas.map((n) => n[k]).filter(Boolean) as string[])];
  const [clientes, barcos, fornecedores] = await Promise.all([
    ler("clients", unicos("client_id")), ler("vessels", unicos("vessel_id")), ler("suppliers", unicos("supplier_id")),
  ]);
  return (n) => {
    if (n.client_id) return `${clientes.get(n.client_id) || "cliente"} (cliente)`;
    if (n.vessel_id) return `${barcos.get(n.vessel_id) || "barco"} (barco/veículo)`;
    if (n.supplier_id) return `${fornecedores.get(n.supplier_id) || "fornecedor"} (fornecedor)`;
    return "geral";
  };
}

/** As notas pendentes, pelo número (mais antigas primeiro). Leitura que falha lança. */
export async function listarPendentes(admin: Db, limite = 15): Promise<{ total: number; linhas: Array<Record<string, unknown>> }> {
  const { data, error } = await admin.from("ai_operator_memory_notes").select(CAMPOS)
    .eq("verification_status", "candidate").in("scope", ["client", "vessel", "supplier"])
    .order("numero", { ascending: true }).limit(200);
  if (error) throw new Error(`Não consegui ler as notas pendentes: ${error.message}`);
  const todas = ((data as NotaPendente[]) ?? []).sort((a, b) => Number(a.numero) - Number(b.numero));
  const mostradas = todas.slice(0, Math.min(Math.max(limite, 1), 30));
  const nome = await nomesDasEntidades(admin, mostradas);
  return {
    total: todas.length,
    linhas: mostradas.map((n) => ({
      numero: n.numero, sobre: nome(n), nota: `${n.title}: ${n.body}`.slice(0, 300), origem: origemDaNota(n), quando: n.created_at ?? null,
    })),
  };
}

/** As notas dos números pedidos (as que existem), lidas para o cartão e para a execução. */
async function notasPorNumero(admin: Db, numeros: number[]): Promise<NotaPendente[]> {
  if (!numeros.length) return [];
  const { data, error } = await admin.from("ai_operator_memory_notes").select(CAMPOS).in("numero", numeros);
  if (error) throw new Error(error.message);
  return (data as NotaPendente[]) ?? [];
}

/**
 * O cartão do "sim" de revisar_notas: o texto de cada nota a aprovar (é o que passa a valer) e a recusar. Número que não
 * está esperando aprovação vira a linha "⚠️" (recusa: nada é registrado). Nunca lança.
 */
export async function resumirRevisaoDeNotas(admin: Db, args: unknown): Promise<string> {
  const p = pedidoDeRevisao(args);
  if (p.erro) return `⚠️ ${p.erro}`;
  try {
    const notas = await notasPorNumero(admin, [...p.aprovar, ...p.recusar]);
    const porNumero = new Map(notas.map((n) => [Number(n.numero), n]));
    const fora = [...p.aprovar, ...p.recusar].filter((n) => porNumero.get(n)?.verification_status !== "candidate");
    if (fora.length) return `⚠️ Não há nota esperando aprovação com o número #${fora.join(", #")}. Nada foi registrado; confira em listar_notas_para_aprovar.`;
    const nome = await nomesDasEntidades(admin, notas);
    const linha = (num: number) => {
      const n = porNumero.get(num)!;
      return `  #${num} · ${nome(n)}: ${n.title} — ${n.body}`;
    };
    const partes: string[] = [];
    if (p.aprovar.length) partes.push("Aprovar (passa a valer nas conversas e no resumo do cliente):", ...p.aprovar.map(linha));
    if (p.recusar.length) partes.push("Recusar (descartada):", ...p.recusar.map(linha));
    return partes.join("\n");
  } catch (e) {
    const motivo = String((e as { message?: string })?.message ?? e).replace(/\s+/g, " ").trim();
    return `⚠️ Não consegui conferir as notas agora (${motivo}). Nada foi registrado; tente de novo.`;
  }
}

/**
 * Aprova e recusa as notas pedidas (só as que ainda estão pendentes) e manda refazer o resumo de cada cliente tocado.
 * Leitura ou gravação que falha lança.
 */
export async function revisarNotas(
  admin: Db, args: unknown, quem: { userId: string | null; settings: Record<string, string> },
): Promise<Record<string, unknown>> {
  const p = pedidoDeRevisao(args);
  if (p.erro) return { error: p.erro };
  const notas = await notasPorNumero(admin, [...p.aprovar, ...p.recusar]);
  const porNumero = new Map(notas.map((n) => [Number(n.numero), n]));
  const naoAchei = [...p.aprovar, ...p.recusar].filter((n) => !porNumero.has(n));
  const jaDecididas = [...p.aprovar, ...p.recusar].filter((n) => porNumero.has(n) && porNumero.get(n)!.verification_status !== "candidate");
  const pendentes = (lista: number[]) => lista.map((n) => porNumero.get(n)).filter((n): n is NotaPendente => n?.verification_status === "candidate");
  const aAprovar = pendentes(p.aprovar);
  const aRecusar = pendentes(p.recusar);
  const agora = new Date().toISOString();

  const aplicar = async (lista: NotaPendente[], patch: Record<string, unknown>) => {
    if (!lista.length) return [] as NotaPendente[];
    const { data, error } = await admin.from("ai_operator_memory_notes").update(patch)
      .in("id", lista.map((n) => n.id)).eq("verification_status", "candidate").select("id");
    if (error) throw new Error(`Não consegui gravar a decisão: ${error.message}`);
    const feitos = new Set(((data as Array<{ id: string }>) ?? []).map((r) => r.id));
    return lista.filter((n) => feitos.has(n.id));
  };
  const aprovadas = await aplicar(aAprovar, { verification_status: "verified", verified_by: quem.userId, verified_at: agora });
  const recusadas = await aplicar(aRecusar, { verification_status: "rejected", rejected_by: quem.userId, rejected_at: agora });

  // O resumo de cada cliente tocado é refeito pelo PC (assíncrono; nunca lança).
  const clientes = new Set<string>();
  for (const n of [...aprovadas, ...recusadas]) {
    const c = await clienteDaNota(admin, n);
    if (c) clientes.add(c);
  }
  for (const c of clientes) await manterResumoDoCliente(admin, c, quem.settings);

  return {
    ok: true,
    aprovadas: aprovadas.map((n) => `#${n.numero} ${n.title}`),
    recusadas: recusadas.map((n) => `#${n.numero} ${n.title}`),
    ...(naoAchei.length ? { nao_achei: naoAchei.map((n) => `#${n}`) } : {}),
    ...(jaDecididas.length ? { ja_estavam_decididas: jaDecididas.map((n) => `#${n}`) } : {}),
    ...(clientes.size ? { resumo: "O resumo dos clientes tocados vai ser refeito; até lá vale o anterior com as notas novas." } : {}),
  };
}

/** Quantas notas esperam o OK (para a manhã), só com a chave 'on'. Nunca lança: erro = 0 (a manhã sai sem a linha). */
export async function contarNotasParaAprovar(admin: Db): Promise<number> {
  try {
    const { data: chave } = await admin.from("app_settings").select("key, value").eq("key", "memoria_cliente").maybeSingle();
    if (!memoriaLigada({ memoria_cliente: String(chave?.value ?? "") })) return 0;
    const { count, error } = await admin.from("ai_operator_memory_notes").select("id", { count: "exact", head: true })
      .eq("verification_status", "candidate").in("scope", ["client", "vessel", "supplier"]);
    return error ? 0 : Number(count ?? 0);
  } catch {
    return 0;
  }
}

/** A linha da manhã (só com nota esperando). Sem nota = o texto de antes, byte a byte. */
export function comNotasParaAprovar(texto: string, n: number): string {
  if (!(n > 0)) return texto;
  const quantas = n === 1 ? "1 nota sobre cliente espera" : `${n} notas sobre clientes esperam`;
  return `${texto}\n🧠 ${quantas} seu OK. Responda: *notas para aprovar*`;
}

// A proposta de custo do anexo do fornecedor (item 8, 17/12/2026): o documento lido (anexo-custo.ts) casado com o
// cadastro. Só LÊ o banco; quem grava a linha da proposta é email-imap/custo.ts, e quem grava custo e despesa é a
// aprovação do dono (ai/tools/custo-do-email.ts).
//
// Casamento de cada item, nesta ordem (o primeiro que acha vence):
//   1. código do fornecedor (product_suppliers.supplier_sku deste fornecedor);
//   2. SKU do produto igual ao código;
//   3. apelido aprendido (product_aliases, o mesmo do orçamento por palavra-chave);
//   4. nome: a busca por trigrama do catálogo (search_products_trgm) e a mesma pontuação e o mesmo "match fraco" do
//      keyword-resolver. Casar pelo nome PEDE CONFIRMAÇÃO: o item não entra na aprovação por padrão.
// O item entra na aprovação por padrão (aplicar) só quando casou por código ou apelido, tem preço, a unidade bate com a
// do cadastro e o custo muda menos que o dobro (nem cai mais de 60%): unidade trocada (caixa × peça) é o erro que
// multiplica o custo por dez.
//
// A OS provável: a citada no documento (OS-/ORÇ- com número), o pedido de compra em aberto deste fornecedor com OS, ou a
// OS em andamento que tem mais itens casados. Sempre só sugestão: a despesa na OS só é lançada se o dono pedir.

import { matchFraco, normalizarTermo, pontuaCandidato } from "../ai/keyword-resolver.ts";
import {
  alertasDoDocumento, type DocumentoDoFornecedor, fatorDeRateio, type ItemDoDocumento, numerosDeOsDaReferencia,
} from "./anexo-custo.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export type CasouPor = "codigo_do_fornecedor" | "codigo" | "apelido" | "nome";

export interface ProdutoAchado {
  id: string;
  nome: string;
  unidade: string | null;
  custo: number | null;
  casou_por: CasouPor;
}

export interface UltimaCompra {
  valor: number | null;
  data: string | null;
}

export interface ItemDaProposta extends ItemDoDocumento {
  n: number;
  produto_id: string | null;
  produto_nome: string | null;
  produto_unidade: string | null;
  casou_por: CasouPor | null;
  /** O produto mais perto quando não casou (só para o dono procurar). */
  mais_perto: string | null;
  custo_atual: number | null;
  ultima_compra: UltimaCompra | null;
  /** O valor unitário do documento. */
  custo_proposto: number | null;
  /** O unitário com frete e impostos rateados pelo valor (o dono escolhe na aprovação). */
  custo_com_rateio: number | null;
  /** Variação do custo proposto sobre o de hoje, em % (uma casa). */
  variacao_pct: number | null;
  /** Entra na aprovação sem o dono escolher o item. */
  aplicar: boolean;
  alerta: string | null;
}

export interface PropostaMontada {
  itens: ItemDaProposta[];
  total: number | null;
  alertas: string[];
  os_sugerida_id: string | null;
  os_motivo: string | null;
}

// ─── Unidade ──────────────────────────────────────────────────────────────────────────────────────────────────────

const UNIDADES: Record<string, string> = {
  un: "un", und: "un", unid: "un", unidade: "un", pc: "un", pca: "un", peca: "un", pcs: "un", u: "un",
  m: "m", mt: "m", mts: "m", metro: "m", metros: "m",
  cx: "cx", caixa: "cx", kg: "kg", g: "g", l: "l", lt: "l", litro: "l", ml: "ml",
  rl: "rl", rolo: "rl", par: "par", pr: "par", jg: "jg", jogo: "jg", kit: "kit", kt: "kit", gl: "gl", galao: "gl",
};

/** "PÇ", "Und.", "unidade" → "un"; o que não conhece fica como veio (minúsculo, sem acento nem ponto). */
export function unidadeNormal(u: string | null | undefined): string | null {
  const t = normalizarTermo(String(u ?? "")).replace(/[^a-z]/g, "");
  if (!t) return null;
  return UNIDADES[t] ?? t;
}

/** As unidades batem? Sem uma das duas, não dá para dizer que não: bate. */
export function unidadesBatem(doDocumento: string | null | undefined, doCadastro: string | null | undefined): boolean {
  const a = unidadeNormal(doDocumento);
  const b = unidadeNormal(doCadastro);
  return !a || !b || a === b;
}

// ─── O item (puro) ────────────────────────────────────────────────────────────────────────────────────────────────

const arred = (n: number, casas = 2) => Math.round(n * 10 ** casas) / 10 ** casas;

/** Um item do documento com o que o cadastro sabe dele (pura). */
export function itemDaProposta(
  item: ItemDoDocumento,
  n: number,
  achado: ProdutoAchado | null,
  compra: UltimaCompra | null,
  fator: number,
  maisPerto: string | null = null,
): ItemDaProposta {
  const proposto = item.valor_unitario != null && item.valor_unitario > 0 ? item.valor_unitario : null;
  const atual = achado?.custo != null && achado.custo > 0 ? achado.custo : null;
  const variacao = proposto != null && atual != null ? arred(((proposto - atual) / atual) * 100, 1) : null;
  let alerta: string | null = null;
  let aplicar = !!achado && achado.casou_por !== "nome" && proposto != null;
  if (achado && !unidadesBatem(item.unidade, achado.unidade)) {
    alerta = `unidade diferente: o documento diz ${item.unidade} e o cadastro ${achado.unidade}`;
    aplicar = false;
  } else if (variacao != null && (variacao >= 100 || variacao <= -60)) {
    alerta = `o custo muda ${variacao > 0 ? "+" : ""}${variacao}%: confira a unidade e o item`;
    aplicar = false;
  } else if (achado?.casou_por === "nome") {
    alerta = "casou pelo nome: confirme se é este produto";
  } else if (!achado) {
    alerta = maisPerto ? `não achei no cadastro (mais perto: ${maisPerto})` : "não achei no cadastro";
  } else if (proposto == null) {
    alerta = "o documento não traz o preço deste item";
  }
  // custo igual ao de hoje: nada a gravar
  if (aplicar && atual != null && proposto != null && Math.abs(proposto - atual) < 0.005) aplicar = false;
  return {
    ...item,
    n,
    produto_id: achado?.id ?? null,
    produto_nome: achado?.nome ?? null,
    produto_unidade: achado?.unidade ?? null,
    casou_por: achado?.casou_por ?? null,
    mais_perto: achado ? null : maisPerto,
    custo_atual: atual,
    ultima_compra: compra,
    custo_proposto: proposto,
    custo_com_rateio: proposto != null && fator !== 0 ? arred(proposto * (1 + fator), 4) : proposto,
    variacao_pct: variacao,
    aplicar,
    alerta,
  };
}

// ─── O casamento (banco) ──────────────────────────────────────────────────────────────────────────────────────────

interface LinhaDoProduto {
  id: string;
  name: string;
  sku: string | null;
  unit: string | null;
  cost_price: number | null;
}

const CAMPOS_DO_PRODUTO = "id, name, sku, unit, cost_price";

function produtoAchado(p: LinhaDoProduto, casou_por: CasouPor): ProdutoAchado {
  return { id: p.id, nome: p.name, unidade: p.unit ?? null, custo: p.cost_price != null ? Number(p.cost_price) : null, casou_por };
}

/** Um item contra o cadastro. Leitura que falha lança (quem chama decide). */
export async function casarItem(
  admin: Db,
  item: ItemDoDocumento,
  porCodigoDoFornecedor: Map<string, string>,
): Promise<{ achado: ProdutoAchado | null; maisPerto: string | null }> {
  const codigo = (item.codigo ?? "").trim();
  const lerProduto = async (id: string) => {
    const { data, error } = await admin.from("products").select(CAMPOS_DO_PRODUTO).eq("id", id).eq("active", true).maybeSingle();
    if (error) throw new Error(error.message);
    return (data ?? null) as LinhaDoProduto | null;
  };
  if (codigo) {
    const id = porCodigoDoFornecedor.get(codigo.toLowerCase());
    if (id) {
      const p = await lerProduto(id);
      if (p) return { achado: produtoAchado(p, "codigo_do_fornecedor"), maisPerto: null };
    }
    const { data, error } = await admin.from("products").select(CAMPOS_DO_PRODUTO).eq("active", true).ilike("sku", codigo.replace(/[%_]/g, "")).limit(2);
    if (error) throw new Error(error.message);
    const porSku = (data ?? []) as LinhaDoProduto[];
    if (porSku.length === 1) return { achado: produtoAchado(porSku[0], "codigo"), maisPerto: null };
  }
  const { data: alias, error: aErr } = await admin.from("product_aliases").select("product_id").eq("alias_normalized", normalizarTermo(item.descricao)).maybeSingle();
  if (aErr) throw new Error(aErr.message);
  if (alias?.product_id) {
    const p = await lerProduto(String(alias.product_id));
    if (p) return { achado: produtoAchado(p, "apelido"), maisPerto: null };
  }
  const { data: cands, error: cErr } = await admin.rpc("search_products_trgm", { _term: item.descricao, _lim: 10 });
  if (cErr) throw new Error(cErr.message);
  const lista = ((cands ?? []) as LinhaDoProduto[]).filter((c) => c && c.id && c.name);
  if (!lista.length) return { achado: null, maisPerto: null };
  lista.sort((a, b) => pontuaCandidato(item.descricao, b.name, b.sku) - pontuaCandidato(item.descricao, a.name, a.sku));
  const melhor = lista[0];
  if (matchFraco(item.descricao, melhor.name, melhor.sku).fraco) return { achado: null, maisPerto: melhor.name };
  // a busca por trigrama não devolve o custo nem a unidade: relê o produto
  const p = await lerProduto(melhor.id);
  return p ? { achado: produtoAchado(p, "nome"), maisPerto: null } : { achado: null, maisPerto: melhor.name };
}

/** A OS sugerida e o porquê. null quando nada aponta para uma OS só. Leitura que falha = sem sugestão. */
export async function osProvavel(
  admin: Db,
  p: { referencia: string | null; supplierId: string | null; produtoIds: string[]; agora?: number },
): Promise<{ id: string; motivo: string } | null> {
  const agora = p.agora ?? Date.now();
  try {
    const numeros = numerosDeOsDaReferencia(p.referencia);
    if (numeros.length) {
      const { data } = await admin.from("service_orders").select("id, service_order_number").in("service_order_number", numeros).limit(2);
      const achadas = (data ?? []) as Array<{ id: string; service_order_number: string }>;
      if (achadas.length === 1) return { id: achadas[0].id, motivo: `o documento cita ${achadas[0].service_order_number}` };
    }
    if (p.supplierId) {
      const { data } = await admin.from("purchase_orders").select("po_number, service_order_id")
        .eq("supplier_id", p.supplierId).not("service_order_id", "is", null).not("status", "in", "(received,cancelled)")
        .gte("created_at", new Date(agora - 90 * 86400_000).toISOString()).limit(5);
      const ocs = (data ?? []) as Array<{ po_number: string | null; service_order_id: string }>;
      const oss = [...new Set(ocs.map((o) => o.service_order_id))];
      if (oss.length === 1) return { id: oss[0], motivo: `pedido de compra ${ocs[0].po_number ?? ""} em aberto com este fornecedor`.replace(/\s+/g, " ") };
    }
    if (p.produtoIds.length) {
      const { data } = await admin.from("service_order_parts").select("product_id, service_order_id, service_orders!inner(service_order_number, status)")
        .in("product_id", p.produtoIds.slice(0, 40))
        .in("service_orders.status", ["draft", "approved", "scheduled", "open", "in_progress", "awaiting_parts", "awaiting_client"])
        .gte("created_at", new Date(agora - 120 * 86400_000).toISOString()).limit(200);
      const porOs = new Map<string, { n: Set<string>; numero: string }>();
      for (const l of (data ?? []) as Array<{ product_id: string; service_order_id: string; service_orders: { service_order_number: string } | Array<{ service_order_number: string }> }>) {
        const so = Array.isArray(l.service_orders) ? l.service_orders[0] : l.service_orders;
        const e = porOs.get(l.service_order_id) ?? { n: new Set<string>(), numero: so?.service_order_number ?? "" };
        e.n.add(l.product_id);
        porOs.set(l.service_order_id, e);
      }
      const ordem = [...porOs.entries()].sort((a, b) => b[1].n.size - a[1].n.size);
      if (ordem.length && (ordem.length === 1 || ordem[0][1].n.size > ordem[1][1].n.size)) {
        const [id, e] = ordem[0];
        return { id, motivo: `${e.numero} tem ${e.n.size} ${e.n.size === 1 ? "item" : "itens"} deste documento` };
      }
    }
  } catch { /* sem sugestão */ }
  return null;
}

/**
 * O documento virando proposta: cada item casado, a última compra do fornecedor, o rateio, os alertas e a OS provável.
 * Leitura do cadastro que falha lança (a proposta fica para a próxima rodada).
 */
export async function montarProposta(
  admin: Db,
  p: { supplierId: string | null; doc: DocumentoDoFornecedor; agora?: number },
): Promise<PropostaMontada> {
  const porCodigo = new Map<string, string>();
  const compraPorProduto = new Map<string, UltimaCompra>();
  if (p.supplierId) {
    const { data, error } = await admin.from("product_suppliers").select("product_id, supplier_sku, last_purchase_price, last_purchase_date, cost_price")
      .eq("supplier_id", p.supplierId).limit(2000);
    if (error) throw new Error(error.message);
    for (const l of (data ?? []) as Array<{ product_id: string; supplier_sku: string | null; last_purchase_price: number | null; last_purchase_date: string | null; cost_price: number | null }>) {
      if (l.supplier_sku) porCodigo.set(String(l.supplier_sku).trim().toLowerCase(), l.product_id);
      const valor = l.last_purchase_price ?? l.cost_price;
      compraPorProduto.set(l.product_id, { valor: valor != null ? Number(valor) : null, data: l.last_purchase_date ?? null });
    }
  }
  const fator = fatorDeRateio(p.doc);
  const itens: ItemDaProposta[] = [];
  for (const [k, item] of p.doc.itens.entries()) {
    const { achado, maisPerto } = await casarItem(admin, item, porCodigo);
    itens.push(itemDaProposta(item, k + 1, achado, achado ? compraPorProduto.get(achado.id) ?? null : null, fator, maisPerto));
  }
  const os = await osProvavel(admin, {
    referencia: p.doc.referencia_os, supplierId: p.supplierId, produtoIds: itens.map((i) => i.produto_id).filter((x): x is string => !!x), agora: p.agora,
  });
  return {
    itens,
    total: p.doc.total,
    alertas: alertasDoDocumento(p.doc),
    os_sugerida_id: os?.id ?? null,
    os_motivo: os?.motivo ?? null,
  };
}

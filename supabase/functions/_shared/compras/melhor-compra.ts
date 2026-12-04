// Onde comprar (04/12/2026): a resposta que o dono quer no fim da cotação — o melhor preço de cada item,
// quanto sai comprar tudo num lugar só e quanto sai dividindo, e o ENDEREÇO de cada parada para ir buscar.
// Puro (sem banco): a conta é a da tela (comparacao-de-cotacao.ts); aqui só se arruma para a conversa.
// O que este arquivo NÃO faz: escolher. Ele mostra as duas contas; quem decide é o dono.
import { type QuoteComparison, suggestBestBasket } from "./comparacao-de-cotacao.ts";

export interface FornecedorParaBuscar {
  id: string;
  name: string | null;
  trade_name?: string | null;
  phone?: string | null;
  address_line_1?: string | null;
  address_number?: string | null;
  address_complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
}

const limpo = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** O nome que o dono reconhece: o fantasia, senão a razão social. */
export function nomeDoFornecedor(s: Pick<FornecedorParaBuscar, "name" | "trade_name"> | null | undefined): string {
  return limpo(s?.trade_name) || limpo(s?.name) || "fornecedor sem nome";
}

/** "Rua X, 123 (sala 2) — Centro, Itajaí/SC". null = endereço não cadastrado (o assistente diz isso, não inventa). */
export function enderecoParaBuscar(s: FornecedorParaBuscar | null | undefined): string | null {
  if (!s) return null;
  const rua = limpo(s.address_line_1);
  if (!rua) return null;
  const numero = limpo(s.address_number);
  const compl = limpo(s.address_complement);
  const linha = [rua + (numero ? `, ${numero}` : ""), compl ? `(${compl})` : ""].filter(Boolean).join(" ");
  const cidade = [limpo(s.city), limpo(s.state)].filter(Boolean).join("/");
  const lugar = [limpo(s.neighborhood), cidade].filter(Boolean).join(", ");
  return lugar ? `${linha} — ${lugar}` : linha;
}

const centavos = (v: number) => Math.round(v * 100) / 100;

export interface ParadaDaCompra {
  fornecedor: string;
  itens: number[];
  total: number;
  onde_buscar: string | null;
  telefone: string | null;
}

export interface MelhorCompra {
  /** menor preço de cada item (null = ninguém cotou o item) */
  itens: Array<{ n: number; descricao: string; quantidade: number; melhor: { fornecedor: string; preco_unitario: number; total: number } | null; ofertas: number }>;
  /** o pacote completo mais barato (frete e desconto informados já contam); null = ninguém cotou tudo */
  tudo_num_lugar: { fornecedor: string; total: number; prazo_max_dias: number | null; onde_buscar: string | null; telefone: string | null } | null;
  /** o menor preço de cada item, onde estiver: as paradas e o total (sem frete: é para buscar) */
  dividindo: { total: number; paradas: ParadaDaCompra[]; economia_vs_um_lugar: number | null } | null;
  /** itens que ninguém cotou ainda */
  sem_preco: number[];
  /** quem cotou só parte: não entra em "tudo num lugar" */
  incompletos: Array<{ fornecedor: string; cotou: string }>;
}

export function melhorCompra(comp: QuoteComparison, fornecedores: FornecedorParaBuscar[]): MelhorCompra {
  const porId = new Map(fornecedores.map((f) => [f.id, f]));
  const nome = (id: string) => nomeDoFornecedor(porId.get(id) ?? { name: id });

  const itens = comp.rows.map((r) => {
    const vencedor = Object.values(r.offers).find((o) => o.isBestPrice) ?? null;
    return {
      n: r.position,
      descricao: r.description,
      quantidade: r.quantity,
      melhor: vencedor ? { fornecedor: nome(vencedor.supplierId), preco_unitario: vencedor.unitPrice, total: centavos(vencedor.lineTotal) } : null,
      ofertas: r.offerCount,
    };
  });

  const pacote = comp.packages.find((p) => p.isBestPackage) ?? null;
  const tudo_num_lugar = pacote
    ? {
      fornecedor: nome(pacote.supplierId),
      total: centavos(pacote.packageTotal),
      prazo_max_dias: pacote.maxLeadTimeDays,
      onde_buscar: enderecoParaBuscar(porId.get(pacote.supplierId)),
      telefone: limpo(porId.get(pacote.supplierId)?.phone) || null,
    }
    : null;

  const cesta = suggestBestBasket(comp);
  const porFornecedor = new Map<string, { itens: number[]; total: number }>();
  for (const r of comp.rows) {
    const sid = cesta[r.itemId];
    if (!sid) continue;
    const p = porFornecedor.get(sid) ?? { itens: [], total: 0 };
    p.itens.push(r.position);
    p.total += r.offers[sid].lineTotal;
    porFornecedor.set(sid, p);
  }
  const paradas: ParadaDaCompra[] = [...porFornecedor.entries()]
    .map(([sid, p]) => ({
      fornecedor: nome(sid),
      itens: p.itens,
      total: centavos(p.total),
      onde_buscar: enderecoParaBuscar(porId.get(sid)),
      telefone: limpo(porId.get(sid)?.phone) || null,
    }))
    .sort((a, b) => b.itens.length - a.itens.length || a.total - b.total);
  const totalDividindo = centavos(paradas.reduce((s, p) => s + p.total, 0));

  return {
    itens,
    tudo_num_lugar,
    dividindo: paradas.length
      ? { total: totalDividindo, paradas, economia_vs_um_lugar: tudo_num_lugar ? centavos(Math.max(0, tudo_num_lugar.total - totalDividindo)) : null }
      : null,
    sem_preco: comp.rows.filter((r) => r.unquoted).map((r) => r.position),
    // itemsTotal do pacote é DINHEIRO (soma das linhas), não contagem: o total de itens é comp.itemCount.
    incompletos: comp.packages.filter((p) => !p.isComplete).map((p) => ({ fornecedor: nome(p.supplierId), cotou: `${p.quotedItems} de ${comp.itemCount}` })),
  };
}

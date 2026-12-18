// Testes das regras do item da proposta de custo (item 8, 17/12/2026). Dados fictícios.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { itemDaProposta, unidadesBatem } from "./proposta-de-custo.ts";
import type { ItemDoDocumento } from "./anexo-custo.ts";

const doc = (p: Partial<ItemDoDocumento> = {}): ItemDoDocumento => ({
  codigo: "AB-100", descricao: "Bomba de porão 12V", quantidade: 2, unidade: "UN", valor_unitario: 150, valor_total: 300, ...p,
});
const achado = (p: Record<string, unknown> = {}) =>
  ({ id: "p1", nome: "Bomba de porão 12V Rule", unidade: "un", custo: 120, casou_por: "codigo_do_fornecedor", ...p }) as never;

Deno.test("item: entra por padrão só casado por código ou apelido, com preço, unidade igual e variação razoável", () => {
  const ok = itemDaProposta(doc(), 1, achado(), null, 0.1);
  assertEquals([ok.aplicar, ok.variacao_pct, ok.custo_com_rateio, ok.alerta], [true, 25, 165, null]);
  assertEquals(itemDaProposta(doc(), 1, achado({ casou_por: "nome" }), null, 0).aplicar, false);
  assertEquals(itemDaProposta(doc({ unidade: "CX" }), 1, achado(), null, 0).aplicar, false);
  assertEquals(itemDaProposta(doc({ valor_unitario: 300 }), 1, achado(), null, 0).aplicar, false); // +150%: confira
  assertEquals(itemDaProposta(doc({ valor_unitario: 40 }), 1, achado(), null, 0).aplicar, false); // −66%: confira
  assertEquals(itemDaProposta(doc({ valor_unitario: 120 }), 1, achado(), null, 0).aplicar, false); // custo igual: nada a gravar
  assertEquals(itemDaProposta(doc({ valor_unitario: null }), 1, achado(), null, 0).aplicar, false);
  const sem = itemDaProposta(doc(), 1, null, null, 0, "Bomba Rule 500");
  assertEquals([sem.aplicar, sem.mais_perto, sem.alerta], [false, "Bomba Rule 500", "não achei no cadastro (mais perto: Bomba Rule 500)"]);
});

Deno.test("unidades: 'PÇ', 'Und.' e 'unidade' são a mesma; sem uma delas, não dá para dizer que não bate", () => {
  assertEquals(unidadesBatem("PÇ", "un"), true);
  assertEquals(unidadesBatem("Und.", "UNIDADE"), true);
  assertEquals(unidadesBatem("M", "un"), false);
  assertEquals(unidadesBatem(null, "un"), true);
});

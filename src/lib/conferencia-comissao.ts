// A folha de conferência da comissão por serviço e o resumo do comissionado moram em
// supabase/functions/_shared/comissao/conferencia.ts (04/12/2026): a tela e o assistente montam o mesmo papel.
// Folha de comissão do técnico (dinheiro). Não confundir com o Checklist de entrega técnica (folha-comissionamento.ts),
// que é o teste dos equipamentos instalados — nomes decididos pelo dono em 04/12/2026.
export * from '../../supabase/functions/_shared/comissao/conferencia';
export { linkDaComissaoDaOs, mesEmBrasilia } from './link-da-comissao';

/** O campo de lançamento: "1.234,56" e "80,5" → número; sem vírgula, o ponto é decimal ("80.50" = 80,5; "2.5" = 2,5),
 *  como o assistente lê (numeroDito). Revisão 04/12/2026: antes "80.50" virava 8050. */
export function numeroDoCampo(texto: string): number {
  const t = texto.trim().replace(/R\$|\s|%/g, '');
  if (!t) return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
}


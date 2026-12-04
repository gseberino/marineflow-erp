// O texto que o fornecedor recebe no pedido de cotação (04/12/2026). Antes eram duas cópias (o botão
// Enviar da tela e a tool send_supplier_quote_request) e a confirmação ao dono não mostrava texto nenhum.
// Agora as três leem daqui: o que o dono confere no "sim" é, letra por letra, o que sai.
// Puro (sem import): a tela importa por src/lib/quote-message.ts.
//
// ENXUTO de propósito: saudação + itens NUMERADOS (é o que faz o fornecedor responder "1 - R$ 850").
// Sem descrever a aplicação, sem estipular prazo, sem ensinar a responder. Só uma observação EXPLÍCITA
// (ex.: condição de pagamento) vai junto; a observação interna da cotação fica de fora.

export interface ItemDaMensagem {
  position?: number | null;
  quantity?: number | string | null;
  description?: string | null;
}

export function mensagemDaCotacao(p: { empresa?: string | null; codigo: string; itens: ItemDaMensagem[]; observacao?: string | null }): string {
  const empresa = String(p.empresa ?? "").trim() || "nossa empresa";
  const linhas = p.itens
    .map((it, i) => {
      const qtd = Number(it.quantity);
      return `${it.position ?? i + 1}. ${qtd ? `${qtd}x ` : ""}${it.description ?? ""}`.trimEnd();
    })
    .join("\n");
  const obs = String(p.observacao ?? "").trim();
  return `Olá, tudo bem? Aqui é da ${empresa}.\n` +
    `Gostaríamos de uma cotação (${p.codigo}):\n${linhas}` +
    `${obs ? `\n\n${obs}` : ""}\n\n` +
    `Obrigado!`;
}

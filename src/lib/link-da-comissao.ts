// Atalho da OS para a comissão (04/12/2026). Arquivo à parte para a tela da OS não carregar o montador da folha.
/** Mês de Brasília ('AAAA-MM') de um instante: a folha conta pela saída da OS (check_out_at em Brasília). */
export function mesEmBrasilia(instante: string): string | null {
  const d = new Date(instante);
  if (Number.isNaN(d.getTime())) return null;
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' })
    .formatToParts(d);
  const ano = partes.find((p) => p.type === 'year')?.value;
  const mes = partes.find((p) => p.type === 'month')?.value;
  return ano && mes ? `${ano}-${mes}` : null;
}

/** Botão "Comissão" da OS (04/12/2026, pedido do dono): abre Contas a Pagar › Comissões com a lista filtrada pela
 *  OS, a folha no mês da saída e, quando os serviços têm um responsável só, ele já escolhido. */
export function linkDaComissaoDaOs({ numero, saidaEm, responsaveis }: {
  numero: string | null | undefined; saidaEm: string | null | undefined; responsaveis: Array<string | null | undefined>;
}): string {
  const q = new URLSearchParams();
  if (numero) q.set('os', numero);
  const mes = saidaEm ? mesEmBrasilia(saidaEm) : null;
  if (mes) q.set('mes', mes);
  const quem = [...new Set(responsaveis.filter((r): r is string => !!r))];
  if (quem.length === 1) q.set('quem', quem[0]);
  const s = q.toString();
  return `/v2/financial/payables/comissoes${s ? `?${s}` : ''}`;
}

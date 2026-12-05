/**
 * A linha cancelada a pedido do cliente, na tela da OS (F3 do item cancelado, 04/12/2026).
 *
 * Sem lápis e sem desconto: a linha não se edita. Os botões (F4) chegam por `acoes` — "Reativar" à vista e, no menu,
 * "Dizer o motivo" e "Excluir de vez"; sem `acoes` (técnico, OS travada) a linha é só leitura. Fica no lugar em que
 * estava (a lista intercala pela ordem `created_at`/`ordem_em`), com o número fixo quando é serviço (IC-05): nome,
 * quantidade e valores riscados; o selo "cancelado" fora do trecho riscado e fora do truncate (shrink-0), para o
 * nome longo não o esconder. Embaixo, "Cancelado em dd/mm/aaaa · motivo" — o motivo só aqui, na tela do escritório
 * (IC-07: nunca no papel, no link nem para o anônimo). No celular (abaixo de sm) a linha quebra em duas — nome
 * inteiro em cima, "Cancelado em" + valor + botões embaixo —, porque na fila única o nome encolhia a "2…".
 *
 * Técnico (`semValores`, revisão da F3): nem R$ nem motivo — as linhas vivas dele vêm das views sem valor
 * (NOVO-006/008), e a cancelada não pode ser a porta dos fundos. As células de valor ficam vazias, só para alinhar.
 */
import type { ReactNode } from 'react';
import { dataBR } from '../../../supabase/functions/_shared/pdf/datas';
import type { ItemCancelado } from '@/hooks/use-itens-cancelados';

/** "Cancelado em 26/11/2026 · cliente desistiu da troca" (sem o motivo: "Cancelado em 26/11/2026"). */
export function rotuloDoCancelamento(
  item: Pick<ItemCancelado, 'cancelado_em'> & { motivo?: string | null },
  opcoes: { semMotivo?: boolean } = {},
): string {
  const motivo = opcoes.semMotivo ? '' : String(item.motivo ?? '').trim();
  return `Cancelado em ${dataBR(item.cancelado_em)}${motivo ? ` · ${motivo}` : ''}`;
}

/** O selo, em texto (não só cor). */
export function SeloCancelado() {
  return (
    <span className="ml-2 inline-flex shrink-0 items-center rounded border border-current px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground no-underline">
      cancelado
    </span>
  );
}

export function LinhaCancelada({
  item, numero, formatCurrency, unidade, larguraDaUnidade = 'w-20', colunaDeAcoes = true, semValores = false, acoes,
}: {
  item: ItemCancelado;
  /** O número fixo do serviço (só serviço). */
  numero?: number;
  formatCurrency: (v: number) => string;
  /** O rótulo da unidade; sem ele, a coluna não sai. */
  unidade?: ReactNode;
  /** A largura da coluna da unidade, a mesma das linhas vivas da seção (serviço w-20, peça w-16). */
  larguraDaUnidade?: string;
  /** Reserva o espaço dos botões das linhas vivas, para as colunas alinharem. */
  colunaDeAcoes?: boolean;
  /** Técnico: sem R$ e sem motivo. */
  semValores?: boolean;
  /** Os botões da linha cancelada (F4): Reativar e o menu. Sem eles, só leitura. */
  acoes?: ReactNode;
}) {
  // Abaixo de sm (iPhone, 04/12/2026) a linha quebra em duas: em cima o nome riscado (quebra texto, nunca encolhe a
  // zero) + o selo; embaixo "Cancelado em …" à esquerda e valor + botões à direita. O bloco do nome vira `contents` no
  // celular — os dois filhos (nome e rótulo) entram direto no flex-wrap da linha —, e `sm:block` no desktop, onde a
  // linha volta a ser uma fila só, alinhada às colunas das vivas. Um só conjunto de botões no DOM (nada duplicado).
  return (
    <div className="border-b last:border-0 bg-muted/20" data-item-cancelado={item.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-muted-foreground sm:flex-nowrap">
        <div className="contents sm:block sm:min-w-0 sm:flex-1">
          <div className="flex w-full min-w-0 items-start font-medium sm:items-center" data-nome-cancelado>
            <span className="min-w-0 break-words line-through sm:truncate">
              {numero != null && <span className="mr-1.5 tabular-nums">{numero} ·</span>}
              {item.nome}
            </span>
            <SeloCancelado />
          </div>
          <div className="min-w-0 flex-1 text-xs sm:truncate">{rotuloDoCancelamento(item, { semMotivo: semValores })}</div>
        </div>
        {unidade !== undefined && (
          <div className={`hidden sm:block ${larguraDaUnidade} text-center text-xs`}>{unidade}</div>
        )}
        <div className="hidden sm:block w-16 text-center text-sm line-through">{Number(item.quantidade)}</div>
        {semValores ? (
          <>
            <div className="hidden md:block w-28" aria-hidden />
            <div className="hidden sm:block w-28" aria-hidden />
          </>
        ) : (
          <>
            <div className="hidden md:block w-28 text-right text-sm line-through">{formatCurrency(Number(item.preco_unitario) || 0)}</div>
            <div className="shrink-0 text-right font-semibold line-through sm:w-28">{formatCurrency(Number(item.total) || 0)}</div>
          </>
        )}
        {acoes
          ? <div className="shrink-0">{acoes}</div>
          : colunaDeAcoes && <div className="hidden w-16 shrink-0 sm:block" aria-hidden />}
      </div>
    </div>
  );
}

/**
 * "1 cancelado · R$ 4.950,00 fora do total" — a barra de subtotal da seção. Vazio sem cancelado.
 * Técnico (`semValores`): só "1 cancelado".
 */
export function resumoDosCancelados(
  itens: readonly ItemCancelado[],
  formatCurrency: (v: number) => string,
  opcoes: { semValores?: boolean } = {},
): string {
  if (!itens.length) return '';
  const quantos = `${itens.length} ${itens.length === 1 ? 'cancelado' : 'cancelados'}`;
  if (opcoes.semValores) return quantos;
  const soma = Math.round(itens.reduce((s, i) => s + (Number(i.total) || 0), 0) * 100) / 100;
  return `${quantos} · ${formatCurrency(soma)} fora do total`;
}

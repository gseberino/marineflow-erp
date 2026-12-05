// Item cancelado F4 (04/12/2026): no iPhone (375 px) a linha cancelada mostrava só "2…" — o nome truncado a zero
// pelo valor e pelos botões na mesma fila. Agora, abaixo de sm, ela quebra em duas: em cima o nome riscado (quebra
// texto, sem truncar) + o selo; embaixo "Cancelado em …" à esquerda e valor + botões à direita.
//
// jsdom não calcula layout (largura é sempre 0), então aqui vai a ESTRUTURA que garante a largura: o nome não tem
// `truncate` sem prefixo (só `sm:truncate`), quebra palavra, ocupa a fila inteira no celular e não divide a fila com o
// valor nem com os botões. A largura de verdade (> 0 em 375 px) é medida no navegador pela vitrine (Playwright).
// Dado sintético.
import { describe, it, expect, beforeAll } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { LinhaCancelada } from './linha-cancelada';

const NOME = 'Troca do guincho de âncora com nome bem comprido para ver o corte no celular';
const ITEM = {
  id: 'c2', service_order_id: 'os1', tipo: 'servico', ordem_em: '2026-11-20T10:30:00Z', nome: NOME,
  descricao: null, sku: null, imagem_url: null, unidade: 'unit', quantidade: 1, preco_unitario: 1850, desconto_pct: 0,
  desconto_valor: 0, total: 1850, product_id: null, service_id: null, motivo: 'Cliente achou caro',
  cancelado_em: '2026-11-26T13:00:00Z', cancelado_por: 'u9', cancelado_via: 'tela',
} as any;
const brl = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;

/** As classes SEM prefixo de tela (as que valem no celular). */
const classesDoCelular = (el: Element) => el.className.split(/\s+/).filter((c) => c && !c.includes(':'));

beforeAll(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });
});

function montar(semValores = false) {
  render(
    <LinhaCancelada
      item={ITEM} numero={2} formatCurrency={brl} unidade="un." semValores={semValores}
      acoes={<><button type="button">Reativar</button><button type="button" aria-label="Mais ações">⋯</button></>}
    />,
  );
  const linha = document.querySelector('[data-item-cancelado="c2"]') as HTMLElement;
  const filaDoNome = linha.querySelector('[data-nome-cancelado]') as HTMLElement;
  const nome = within(filaDoNome).getByText(NOME, { exact: false }).closest('span.line-through') as HTMLElement;
  return { linha, filaDoNome, nome };
}

describe('LinhaCancelada em 375 px — o nome legível no iPhone', () => {
  it('o texto do nome e o número estão lá, inteiros', () => {
    const { nome } = montar();
    expect(nome.textContent).toContain('2 ·');
    expect(nome.textContent).toContain(NOME);
  });

  it('no celular o nome quebra texto e NÃO trunca (truncate só a partir de sm)', () => {
    const { nome } = montar();
    const cel = classesDoCelular(nome);
    expect(cel).not.toContain('truncate');
    expect(cel).toContain('break-words');
    expect(cel).toContain('min-w-0');
    expect(nome.className).toContain('sm:truncate');
  });

  it('a fila do nome ocupa a largura toda no celular (a linha quebra em duas)', () => {
    const { linha, filaDoNome } = montar();
    const fila = linha.firstElementChild as HTMLElement;
    expect(classesDoCelular(fila)).toContain('flex-wrap');
    expect(fila.className).toContain('sm:flex-nowrap');
    expect(classesDoCelular(filaDoNome)).toContain('w-full');
    // o bloco do nome some como caixa no celular: os filhos entram direto no flex-wrap
    expect(classesDoCelular(filaDoNome.parentElement!)).toContain('contents');
  });

  it('o selo fica na fila do nome, fora do trecho riscado, e não encolhe', () => {
    const { filaDoNome, nome } = montar();
    const selo = within(filaDoNome).getByText('cancelado');
    expect(nome.contains(selo)).toBe(false);
    expect(selo.className).toMatch(/shrink-0/);
  });

  it('valor e botões NÃO dividem a fila com o nome: vão para a de baixo, com o "Cancelado em"', () => {
    const { filaDoNome } = montar();
    expect(filaDoNome.textContent).not.toMatch(/R\$/);
    expect(within(filaDoNome).queryAllByRole('button')).toHaveLength(0);
    expect(filaDoNome.textContent).not.toContain('Cancelado em');
    expect(screen.getByText('Cancelado em 26/11/2026 · Cliente achou caro')).toBeTruthy();
  });

  it('um só conjunto de botões no DOM (nada duplicado entre celular e desktop)', () => {
    const { linha } = montar();
    expect(within(linha).getAllByRole('button', { name: 'Reativar' })).toHaveLength(1);
    expect(within(linha).getAllByRole('button', { name: 'Mais ações' })).toHaveLength(1);
  });

  it('técnico: sem valor, e as células vazias de alinhamento não ocupam a fila no celular', () => {
    const { linha } = montar(true);
    expect(linha.textContent).not.toMatch(/R\$/);
    for (const vazia of Array.from(linha.querySelectorAll('[aria-hidden]'))) {
      expect(classesDoCelular(vazia)).toContain('hidden');
    }
  });
});

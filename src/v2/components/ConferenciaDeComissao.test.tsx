// Folha de comissão do técnico (04/12/2026): a tela precisa ficar de pé na passagem carregando → carregado (é onde mora o
// erro de hook depois de return, que tsc e build não pegam) e o lançamento manda a linha certa ao banco.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { FolhaComissao } from '@/lib/conferencia-comissao';
import { nomeDoMes, somarMes } from '@/lib/diarias';
import { hojeLocal } from '@/lib/dia';

const ctrl = vi.hoisted(() => ({
  carregando: true,
  folha: null as unknown,
  lancados: [] as Array<Record<string, unknown>>,
  impressas: [] as unknown[][],
  buscas: [] as string[],
}));

vi.mock('@/hooks/use-payees', () => ({
  usePayees: () => ({
    data: [
      { id: 'p1', name: 'Alex Gonçalves', kind: 'prestador', phone: '47999990000' },
      { id: 'f1', name: 'Loja de Tintas', kind: 'fornecedor', phone: null },
    ],
  }),
}));
// Os hooks de mentira chamam um hook de verdade, como os reais (useQuery/useState): sem isso, um return antes de hook
// passaria no teste (o React 18 trata como primeira renderização o componente que ainda não tinha chamado hook nenhum).
vi.mock('@/hooks/use-conferencia-comissao', async () => {
  const { useState } = await import('react');
  return {
    lerResumo: vi.fn(),
    useDocumentosDaConferencia: () => {
      useState(0);
      return { gerando: null, folhaEmPdf: (...a: unknown[]) => { ctrl.impressas.push(a); }, resumoEmPdf: vi.fn() };
    },
    useBuscaDeOsParaFolha: (termo: string, ativa: boolean) => {
      useState(0);
      if (ativa) ctrl.buscas.push(termo);
      return {
        data: ativa ? [
          { os_id: 'e', numero: 'OS-00140', cliente: 'Jorge', barco: 'Lancha Azul', status: 'in_progress', concluida_em: null, aberta_em: '2026-11-15' },
          { os_id: 'f', numero: 'OS-00101', cliente: 'Robson', barco: null, status: 'completed', concluida_em: '2026-10-28', aberta_em: '2026-10-01' },
        ] : undefined,
        isLoading: false, error: null,
      };
    },
    useFolhaComissao: () => { useState(0); return { data: ctrl.carregando ? undefined : ctrl.folha, isLoading: ctrl.carregando, error: null }; },
    useLancarComissaoDoServico: () => ({ isPending: false, mutate: (p: Record<string, unknown>) => ctrl.lancados.push(p) }),
    useApagarComissaoDoServico: () => ({ isPending: false, mutate: vi.fn() }),
  };
});
vi.mock('sonner', () => ({ toast: { success: () => {}, error: () => {} } }));

import { ConferenciaDeComissao, LancarDialog } from './ConferenciaDeComissao';
import { numeroDoCampo } from '@/lib/conferencia-comissao';

const FOLHA: FolhaComissao = {
  favorecido: { id: 'p1', nome: 'Alex Gonçalves', tipo: 'prestador', conta_corrente_desde: '2026-10-23' },
  de: '2026-11-01', ate: '2026-11-30', teto_pct: 30, saldo_conta: 0,
  os: [{
    os_id: 'a', numero: 'OS-00129', cliente: 'João', barco: 'Iveco Daily', concluida_em: '2026-11-10',
    pagamento_os: 'paid', cliente_pagou_em: '2026-11-12',
    linhas: [
      { linha_id: 'l1', n: 1, servico: 'Instalação das baterias', base: 1000, responsavel: 'Alex Gonçalves', teto: 300, outros: 0,
        dele: { id: 'c1', modo: 'percentual', percentual: 25, valor: 250, descricao: null, situacao: 'na_conta' }, divisao: [] },
      { linha_id: 'l2', n: 2, servico: 'Revisão do quadro', base: 500, responsavel: null, teto: 150, outros: 0, dele: null, divisao: [] },
    ],
    os_inteira: [],
  }],
};

const props = { aberto: true, aoFechar: () => {}, favorecidoId: 'p1', nome: 'Alex Gonçalves', de: '2026-11-01', ate: '2026-11-30', mes: 'Novembro de 2026' };

beforeEach(() => {
  ctrl.carregando = true;
  ctrl.folha = FOLHA;
  ctrl.lancados = [];
  ctrl.impressas = [];
  ctrl.buscas = [];
});

describe('ConferenciaDeComissao', () => {
  it('incluir OS e linhas em branco: fechado não busca; incluída vira etiqueta e vai junto na impressão', () => {
    const mes = somarMes(hojeLocal().slice(0, 7), -1);
    render(<MemoryRouter initialEntries={[`/x?mes=${mes}&quem=p1`]}><ConferenciaDeComissao /></MemoryRouter>);
    expect(ctrl.buscas).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /Incluir OS ou linhas em branco/ }));
    const lista = screen.getByRole('list', { name: 'OS para incluir' });
    expect(lista.textContent).toContain('OS-00140 · Jorge – Lancha Azul');
    expect(lista.textContent).toContain('em andamento');
    expect(lista.textContent).toContain('concluída em 28/10/2026');
    fireEvent.click(screen.getByRole('button', { name: /OS-00140/ }));
    expect(screen.getByRole('list', { name: 'OS incluídas' }).textContent).toContain('OS-00140');
    expect((screen.getByRole('button', { name: /OS-00140.*incluída/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Linhas em branco no fim'), { target: { value: '50' } });
    expect((screen.getByLabelText('Linhas em branco no fim') as HTMLInputElement).value).toBe('20');
    fireEvent.click(screen.getByRole('button', { name: /Imprimir folha/ }));
    expect(ctrl.impressas).toHaveLength(1);
    expect(ctrl.impressas[0][0]).toBe('p1');
    expect(ctrl.impressas[0][3]).toEqual({ osIds: ['e'], linhasEmBranco: 20 });
    // tirar a etiqueta
    fireEvent.click(screen.getByRole('button', { name: 'Tirar OS-00140' }));
    expect(screen.queryByRole('list', { name: 'OS incluídas' })).toBeNull();
  });

  it('vindo do botão Comissão da OS: abre no mês da saída e no responsável', () => {
    const mes = somarMes(hojeLocal().slice(0, 7), -1);
    render(<MemoryRouter initialEntries={[`/v2/financial/payables/comissoes?os=OS-00129&mes=${mes}&quem=p1`]}><ConferenciaDeComissao /></MemoryRouter>);
    expect(screen.getByRole('combobox', { name: 'Comissionado' }).textContent).toContain('Alex Gonçalves');
    expect(screen.getByRole('combobox', { name: 'Mês da conclusão' }).textContent).toContain(nomeDoMes(mes));
    expect((screen.getByRole('button', { name: /Lançar comissões/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('responsável que não recebe comissão (fornecedor) ou mês fora da lista não ficam escolhidos', () => {
    render(<MemoryRouter initialEntries={['/v2/financial/payables/comissoes?mes=1999-01&quem=f1']}><ConferenciaDeComissao /></MemoryRouter>);
    expect(screen.getByRole('combobox', { name: 'Comissionado' }).textContent).not.toContain('Loja de Tintas');
    expect(screen.getByRole('combobox', { name: 'Mês da conclusão' }).textContent).toContain(nomeDoMes(hojeLocal().slice(0, 7)));
    expect((screen.getByRole('button', { name: /Lançar comissões/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('abre com os botões travados até escolher o comissionado', () => {
    render(<MemoryRouter><ConferenciaDeComissao /></MemoryRouter>);
    expect(screen.getByText('Folha de comissão do técnico')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Imprimir folha/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Lançar comissões/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('lançar: fica de pé de carregando para carregado e manda a linha certa', () => {
    const { rerender } = render(<LancarDialog {...props} />);
    expect(screen.getByText('Carregando…')).toBeTruthy();

    ctrl.carregando = false;
    rerender(<LancarDialog {...props} />);
    expect(screen.getByText('OS-00129 · 1')).toBeTruthy();
    expect(screen.getByText('OS-00129 · 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Corrigir' })).toBeTruthy();

    const campo = document.getElementById('lancar-l2') as HTMLInputElement;
    fireEvent.change(campo, { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(ctrl.lancados).toEqual([{ linhaId: 'l2', favorecidoId: 'p1', valor: null, percentual: 20 }]);
  });

  it('sem OS no mês diz isso', () => {
    ctrl.carregando = false;
    ctrl.folha = { ...FOLHA, os: [] };
    render(<LancarDialog {...props} />);
    expect(screen.getByText(/Nenhuma OS concluída no mês/)).toBeTruthy();
  });
});

describe('revisão 04/12', () => {
  it('número do campo: ponto sem vírgula é decimal (antes "80.50" virava 8050)', () => {
    expect(numeroDoCampo('80.50')).toBe(80.5);
    expect(numeroDoCampo('2.5')).toBe(2.5);
    expect(numeroDoCampo('1.234,56')).toBe(1234.56);
    expect(numeroDoCampo('80,5')).toBe(80.5);
    expect(numeroDoCampo('R$ 300')).toBe(300);
    expect(numeroDoCampo('25%')).toBe(25);
    expect(Number.isNaN(numeroDoCampo(''))).toBe(true);
  });

  it('comissão já paga não muda pela tela (sem Corrigir nem Apagar)', () => {
    ctrl.carregando = false;
    const paga = structuredClone(FOLHA);
    paga.os[0].linhas[0].dele!.situacao = 'paga';
    ctrl.folha = paga;
    render(<LancarDialog {...props} />);
    expect(screen.getByText(/Comissão já paga/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Corrigir' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Apagar/ })).toBeNull();
  });
});

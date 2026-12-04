// Smoke da tela "Lançar a via": o escritório passa o papel para o sistema.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ViaEntryDialog } from './ViaEntryDialog';

const { chamadas, vitrine } = vi.hoisted(() => ({
  chamadas: [] as any[],
  // A leitura da vitrine dos cancelados (F3): por padrão, deu certo e veio vazia.
  vitrine: { data: [] as any[] | undefined, isError: false, isLoading: false },
}));

vi.mock('@/hooks/use-itens-cancelados', async (orig) => ({
  ...(await orig<any>()),
  useItensCancelados: () => vitrine,
}));

vi.mock('@/hooks/use-lancar-via', () => ({
  useLancarVia: () => ({
    mutateAsync: async (args: any) => { chamadas.push(args); return { servicos: 1, technicianNotes: 'notas novas', internalNotes: undefined }; },
    isPending: false,
  }),
}));

const SERVICOS = [
  { id: 'l1', name_snapshot: 'Conversão da geladeira para 12V', field_status: 'a_fazer' },
  { id: 'l2', name_snapshot: 'Tampa da boia', field_status: 'so_levantar' },
];

function renderDialog(onSaved = vi.fn(), services: Array<{ id: string; name_snapshot: string; field_status?: string }> = SERVICOS) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ViaEntryDialog
        open
        onOpenChange={() => {}}
        orderId="os1"
        orderNumber="OS-00104"
        services={services}
        notasAtuais="antes"
        onSaved={onSaved}
      />
    </QueryClientProvider>,
  );
  return onSaved;
}

describe('ViaEntryDialog — Lançar a via', () => {
  beforeEach(() => {
    chamadas.length = 0;
    vitrine.data = []; vitrine.isError = false; vitrine.isLoading = false;
  });

  it('cancelado a pedido do cliente: cartão riscado "não fazer" e o número dos outros não anda (IC-05)', () => {
    vitrine.data = [{ id: 'c1', tipo: 'servico', ordem_em: '2026-11-20T10:00:00Z', nome: 'Troca do guincho' }];
    renderDialog(vi.fn(), [
      { id: 'l1', name_snapshot: 'Conversão da geladeira para 12V', created_at: '2026-11-20T09:00:00Z' } as any,
      { id: 'l2', name_snapshot: 'Tampa da boia', created_at: '2026-11-20T11:00:00Z' } as any,
    ]);
    expect(screen.getByText('1 · Conversão da geladeira para 12V')).toBeTruthy();
    expect(screen.getByText('2 · Troca do guincho')).toBeTruthy();
    expect(screen.getByText(/Cancelado pelo cliente: não fazer/)).toBeTruthy();
    expect(screen.getByText('3 · Tampa da boia')).toBeTruthy();
  });

  it('revisão da F3: vitrine que falhou não numera nem lança — aviso visível, sem cartões, Lançar travado', async () => {
    const user = userEvent.setup();
    vitrine.data = undefined; vitrine.isError = true;
    renderDialog();
    expect(screen.getByRole('alert').textContent).toMatch(/Não deu para ler os itens cancelados/);
    // sem a vitrine, o "2" poderia ser o 3 do papel: os cartões numerados saem
    expect(screen.queryByText(/^1 · /)).toBeNull();
    expect(screen.queryByText(/^2 · /)).toBeNull();
    // mesmo com algo para lançar, o botão não acende
    await user.type(screen.getByLabelText(/O que encontrei/), 'relato do papel');
    expect((screen.getByRole('button', { name: 'Lançar' }) as HTMLButtonElement).disabled).toBe(true);
    expect(chamadas.length).toBe(0);
  });

  it('revisão da F3: vitrine que deu certo e veio vazia não trava (OS sem cancelado lança normal)', async () => {
    const user = userEvent.setup();
    renderDialog();
    expect(screen.queryByRole('alert')).toBeNull();
    await user.type(screen.getByLabelText(/O que encontrei/), 'relato do papel');
    expect((screen.getByRole('button', { name: 'Lançar' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('enquanto a vitrine carrega, o Lançar espera', async () => {
    const user = userEvent.setup();
    vitrine.data = undefined; vitrine.isLoading = true;
    renderDialog();
    await user.type(screen.getByLabelText(/O que encontrei/), 'relato do papel');
    expect((screen.getByRole('button', { name: 'Lançar' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('mostra os serviços da OS na ordem da folha', () => {
    renderDialog();
    expect(screen.getByText(/Lançar a via · OS-00104/)).toBeTruthy();
    expect(screen.getByText('1 · Conversão da geladeira para 12V')).toBeTruthy();
    expect(screen.getByText('2 · Tampa da boia')).toBeTruthy();
  });

  it('a linha de cobrança (frete, deslocamento, insumos) não aparece, e o próximo mantém o número da via', () => {
    renderDialog(vi.fn(), [
      { id: 'l1', name_snapshot: 'Conversão da geladeira para 12V' },
      { id: 'l2', name_snapshot: 'Frete do equipamento' },
      { id: 'l3', name_snapshot: 'Tampa da boia' },
      { id: 'l4', name_snapshot: 'Retirada do carregador — inclui frete de ida e volta' },
    ]);
    expect(screen.getByText('1 · Conversão da geladeira para 12V')).toBeTruthy();
    expect(screen.getByText('3 · Tampa da boia')).toBeTruthy();
    // frete depois do travessão é detalhe do serviço: fica
    expect(screen.getByText('4 · Retirada do carregador — inclui frete de ida e volta')).toBeTruthy();
    expect(screen.queryByText(/Frete do equipamento/)).toBeNull();
    expect(screen.queryByText(/^2 · /)).toBeNull();
  });

  it('linha de cobrança com situação gravada não acende o Lançar nem vai no lançamento (revisão da F1, consumidores-1)', async () => {
    const user = userEvent.setup();
    renderDialog(vi.fn(), [
      { id: 'l1', name_snapshot: 'Conversão da geladeira para 12V', field_status: 'a_fazer' },
      { id: 'l2', name_snapshot: 'Frete do equipamento', field_status: 'feito' },
    ]);
    // nada visível marcado e a OS sem chegada nem saída: o botão fica apagado
    expect((screen.getByRole('button', { name: 'Lançar' }) as HTMLButtonElement).disabled).toBe(true);
    // marcando o serviço do papel, o lançamento leva só ele (o frete escondido nunca é regravado)
    const grupo = screen.getByRole('group', { name: /Conversão da geladeira/ });
    await user.click(grupo.querySelectorAll('button')[0]); // Feito
    await user.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(chamadas[chamadas.length - 1].lancamento.servicos).toEqual({ l1: { situacao: 'feito', motivo: '' } });
  });

  it('sem nada preenchido, o botão Lançar fica apagado', () => {
    renderDialog();
    expect((screen.getByRole('button', { name: 'Lançar' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('não feito pede o motivo e grava a situação da linha', async () => {
    const user = userEvent.setup();
    const onSaved = renderDialog();
    const grupo = screen.getByRole('group', { name: /Conversão da geladeira/ });
    await user.click(grupo.querySelectorAll('button')[2]); // Não feito
    await user.type(screen.getByLabelText(/Motivo — Conversão/), 'faltou o filtro secador');
    await user.click(screen.getByRole('button', { name: 'Lançar' }));
    expect(chamadas.length).toBe(1);
    expect(chamadas[0].orderId).toBe('os1');
    expect(chamadas[0].notasAtuais).toBe('antes');
    expect(chamadas[0].lancamento.servicos.l1).toEqual({ situacao: 'nao_feito', motivo: 'faltou o filtro secador' });
    // A tela da OS recebe as notas novas, para o salvamento automático não desfazê-las.
    expect(onSaved).toHaveBeenCalledWith({ technicianNotes: 'notas novas', internalNotes: undefined });
  });
});

// Item cancelado F4 (04/12/2026): os botões na tela da OS (PLANO §5.1).
//  - "Cancelar este serviço/item" no menu ⋯, antes do separador; "Excluir" por último. Some com o interruptor desligado,
//    na OS travada/concluída, na origem de agrupamento e para o técnico.
//  - O clique simula. Sem perda real: grava logo (com o hash da simulação) e avisa com [Desfazer]. Com perda real ou
//    pergunta: UM diálogo neutro; o botão só grava depois de responder, com o hash da simulação DAS respostas.
//  - Recusa do banco: aviso com a frase dele, nada gravado.
//  - Linha cancelada: "Reativar" à vista, "Dizer o motivo" e "Excluir de vez" no menu; o selo fora do truncate.
// Dado sintético.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '@/i18n';
import { ServicesSection } from './services-section';
import { PartsSection } from './parts-section';
import { FRASE_EXCLUIR_JA_VISTO } from '@/lib/item-cancelado';

const h = vi.hoisted(() => ({
  cargo: 'admin' as string | undefined,
  ajustes: { item_cancelado: 'on' } as Record<string, string>,
  vitrine: { data: [] as any[] | undefined, isError: false, isLoading: false },
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/hooks/use-app-settings', () => ({ useAppSettings: () => ({ data: h.ajustes }) }));
vi.mock('@/hooks/use-auth', async (orig) => ({
  ...(await orig<any>()),
  useOptionalAuth: () => (h.cargo ? { user: { id: 'u1', role: h.cargo } } : null),
}));
vi.mock('@/hooks/use-itens-cancelados', async (orig) => ({
  ...(await orig<any>()),
  useItensCancelados: () => h.vitrine,
}));
vi.mock('@/hooks/use-instrucoes-sugeridas', () => ({
  useInstrucoesSugeridas: () => ({ data: undefined }),
  usePedirInstrucoes: () => ({ mutate: () => {}, isPending: false }),
  useDecidirInstrucoes: () => ({ mutate: () => {}, isPending: false }),
  useCancelarPedidoDeInstrucoes: () => ({ mutate: () => {}, isPending: false }),
}));
vi.mock('@/hooks/use-service-steps', async (orig) => ({
  ...(await orig<any>()),
  useServiceOrderSteps: () => ({ data: [], isLoading: false }),
}));
vi.mock('@/hooks/use-service-systems', async (orig) => ({
  ...(await orig<any>()),
  useLinesMissingSystem: () => ({ data: [], isLoading: false }),
  useServiceSystems: () => ({ data: [] }),
  useServiceVerbs: () => ({ data: [] }),
  useSetLineClassification: () => ({ mutate: () => {}, isPending: false }),
}));
vi.mock('@/components/ServiceTimer', () => ({ ServiceTimer: () => <span>timer</span> }));
vi.mock('./line-via-tecnico', () => ({ LineViaTecnico: () => null }));

const noop = () => {};

const SERVICO_CANCELADO = {
  id: 'c2', service_order_id: 'os1', tipo: 'servico', ordem_em: '2026-11-20T10:00:00Z', nome: 'Troca do guincho de âncora com nome bem comprido para cortar',
  descricao: null, sku: null, imagem_url: null, unidade: 'unit', quantidade: 1, preco_unitario: 5000, desconto_pct: 0,
  desconto_valor: 0, total: 5000, product_id: null, service_id: null, motivo: 'A pedido do cliente',
  cancelado_em: '2026-11-26T13:00:00Z', cancelado_por: 'u9', cancelado_via: 'tela',
};

const linha = (id: string, nome: string, criado: string) => ({
  id, created_at: criado, name_snapshot: nome, description_snapshot: null, billing_unit_snapshot: 'unit', quantity: 1,
  unit_price_snapshot: 100, line_total: 100, discount_pct: 0, discount_amount: 0, started_at: null, finished_at: null,
  elapsed_minutes: 0,
});

function comProvedores(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><I18nProvider>{ui}</I18nProvider></QueryClientProvider>);
}

function renderServicos(extra: Record<string, unknown> = {}) {
  return comProvedores(
    <ServicesSection
      isNew={false}
      orderId="os1"
      statusDaOS="draft"
      isLocked={false}
      services={[]}
      soServices={[linha('l1', 'Instalação do inversor', '2026-11-20T09:00:00Z'), linha('l3', 'Tampa da boia', '2026-11-20T11:00:00Z')]}
      appUsers={[]}
      servicesItemCount={2}
      laborCost={200}
      billableHours={0}
      draftServices={[]}
      setDraftServices={noop}
      editingSvc={{}}
      setEditingSvc={noop}
      openNewSvcCards={[]}
      setOpenNewSvcCards={noop}
      setShowNewServiceDialog={noop}
      addNewSvcCard={noop}
      cancelSvcCard={noop}
      handleConfirmNewSvcCard={noop}
      handleConfirmEditSvc={noop}
      startEditPersisted={noop}
      applyQuickDiscountToService={noop}
      updateSvcLine={{ isPending: false }}
      removeService={{ mutate: noop }}
      addService={{ mutate: noop }}
      {...extra}
    />,
  );
}

function renderPecas(extra: Record<string, unknown> = {}) {
  return comProvedores(
    <PartsSection
      isNew={false}
      orderId="os1"
      statusDaOS="in_progress"
      orderData={{}}
      parts={[{ id: 'p1', created_at: '2026-11-20T09:00:00Z', products: { name: 'Bomba de porão', unit: 'un' }, quantity: 1, unit_sale_snapshot: 10, line_total_sale: 10, discount_pct: 0, discount_amount: 0 }]}
      products={[]}
      partsItemCount={1}
      partsRevenue={10}
      partsProfit={0}
      partsMarginPct={0}
      draftParts={[]}
      setDraftParts={noop}
      editingPart={{}}
      setEditingPart={noop}
      openNewPartCards={[]}
      setOpenNewPartCards={noop}
      setPriceCalcCardKey={noop}
      addNewPartCard={noop}
      cancelPartCard={noop}
      handleConfirmNewPartCard={noop}
      handleConfirmEditPart={noop}
      startEditPersistedPart={noop}
      applyQuickDiscountToPart={noop}
      updatePartLine={{ isPending: false }}
      removePart={{ mutate: noop }}
      addPart={{ mutate: noop }}
      {...extra}
    />,
  );
}

/** Abre o menu ⋯ da linha e devolve os textos dos itens, na ordem. */
async function itensDoMenu(user: ReturnType<typeof userEvent.setup>, nomeDaLinha: string) {
  await user.click(screen.getByRole('button', { name: `Mais ações para ${nomeDaLinha}` }));
  const menu = await screen.findByRole('menu');
  return within(menu).getAllByRole('menuitem').map((i) => i.textContent?.trim());
}

const resposta = (extra: Record<string, unknown> = {}) => ({
  acao: 'cancelar', simulacao: true, gravado: false, documento: 'ORÇ-00140', documento_id: 'os1',
  itens: [{ tipo: 'servico', id: 'l1', nome: 'Instalação do inversor', quantidade: 1, valor: 100, numero: 1 }],
  total_antes: 200, total_depois: 100, ja_pago: 0, desconto: null, imposto: null, comissao: null, recebiveis: [],
  pede_nova_assinatura: false, avisos: [], perda_real: false, precisa_responder: [], hash: 'h-sim',
  ...extra,
});

beforeEach(() => {
  h.cargo = 'admin';
  h.ajustes = { item_cancelado: 'on' };
  h.vitrine = { data: [], isError: false, isLoading: false };
  h.rpc.mockReset();
  h.toast.success.mockReset();
  h.toast.error.mockReset();
});

describe('o Cancelar no menu da linha', () => {
  it('serviço: "Cancelar este serviço" antes de "Excluir este serviço" (o destrutivo por último)', async () => {
    const user = userEvent.setup();
    renderServicos();
    expect(await itensDoMenu(user, 'Instalação do inversor')).toEqual(['Cancelar este serviço', 'Excluir este serviço']);
  });

  it('peça: "Cancelar este item" antes de "Excluir este item"', async () => {
    const user = userEvent.setup();
    renderPecas();
    expect(await itensDoMenu(user, 'Bomba de porão')).toEqual(['Cancelar este item', 'Excluir este item']);
  });

  it.each([
    ['interruptor desligado', () => { h.ajustes = { item_cancelado: 'off' }; }, {}],
    ['interruptor ausente', () => { h.ajustes = {}; }, {}],
    ['técnico', () => { h.cargo = 'technician'; }, {}],
    ['OS travada', noop, { isLocked: true }],
    ['OS concluída', noop, { statusDaOS: 'completed' }],
    ['origem de agrupamento', noop, { mergedIntoId: 'os-agrupada' }],
  ])('%s: só o Excluir', async (_nome, preparar, extra) => {
    preparar();
    const user = userEvent.setup();
    renderServicos(extra as Record<string, unknown>);
    expect(await itensDoMenu(user, 'Instalação do inversor')).toEqual(['Excluir este serviço']);
  });

  it('nada novo à vista na linha ativa: o Cancelar mora no menu (a linha de serviço no iPhone já está no limite)', () => {
    const ligado = renderServicos();
    const botoesLigado = ligado.container.querySelectorAll('button').length;
    ligado.unmount();
    h.ajustes = { item_cancelado: 'off' };
    const desligado = renderServicos();
    expect(desligado.container.querySelectorAll('button').length).toBe(botoesLigado);
    expect(screen.queryByText('Cancelar este serviço')).toBeNull();
  });
});

describe('o clique simula', () => {
  it('sem perda real: grava logo com o hash da simulação e avisa com Desfazer — sem diálogo', async () => {
    h.rpc
      .mockResolvedValueOnce({ data: resposta(), error: null })
      .mockResolvedValueOnce({ data: resposta({ simulacao: false, gravado: true }), error: null });
    const user = userEvent.setup();
    renderServicos();
    await itensDoMenu(user, 'Instalação do inversor');
    await user.click(screen.getByRole('menuitem', { name: /Cancelar este serviço/ }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(2));
    expect(h.rpc.mock.calls[0]).toEqual(['os_item_cancelar', expect.objectContaining({ p_itens: ['l1'], p_simular: true, p_via: 'tela' })]);
    expect(h.rpc.mock.calls[1]).toEqual(['os_item_cancelar', expect.objectContaining({ p_itens: ['l1'], p_simular: false, p_conferir: 'h-sim' })]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(h.toast.success).toHaveBeenCalledWith('Serviço cancelado: saiu do total.', expect.objectContaining({
      action: expect.objectContaining({ label: 'Desfazer' }),
    }));
  });

  it('o Desfazer reativa (simula e grava pela porta do reativar)', async () => {
    h.rpc
      .mockResolvedValueOnce({ data: resposta(), error: null })
      .mockResolvedValueOnce({ data: resposta({ simulacao: false, gravado: true }), error: null })
      .mockResolvedValueOnce({ data: resposta({ acao: 'reativar', hash: 'h-r' }), error: null })
      .mockResolvedValueOnce({ data: resposta({ acao: 'reativar', simulacao: false, gravado: true }), error: null });
    const user = userEvent.setup();
    renderServicos();
    await itensDoMenu(user, 'Instalação do inversor');
    await user.click(screen.getByRole('menuitem', { name: /Cancelar este serviço/ }));
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    h.toast.success.mock.calls[0][1].action.onClick();
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(4));
    expect(h.rpc.mock.calls[2]).toEqual(['os_item_reativar', expect.objectContaining({ p_itens: ['l1'], p_simular: true })]);
    expect(h.rpc.mock.calls[3]).toEqual(['os_item_reativar', expect.objectContaining({ p_simular: false, p_conferir: 'h-r' })]);
  });

  it('com perda real: o diálogo neutro mostra o de/para e os avisos; "Cancelar o item" grava com o hash', async () => {
    h.rpc
      .mockResolvedValueOnce({ data: resposta({
        perda_real: true, total_antes: 12400, total_depois: 8790, ja_pago: 5000,
        recebiveis: [{ id: 'r1', descricao: 'Saldo', de: 7400, para: 3790, status: 'pending' }],
        avisos: [{ tipo: 'servico_comecado', perda_real: true, texto: 'o serviço "Instalação do inversor" já começou' }],
      }), error: null })
      .mockResolvedValueOnce({ data: resposta({ simulacao: false, gravado: true }), error: null });
    const user = userEvent.setup();
    renderServicos();
    await itensDoMenu(user, 'Instalação do inversor');
    await user.click(screen.getByRole('menuitem', { name: /Cancelar este serviço/ }));
    const dialogo = await screen.findByRole('dialog');
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(dialogo.textContent).toMatch(/Saldo/);
    expect(dialogo.textContent).toMatch(/já começou/);
    expect(dialogo.textContent).toMatch(/Já pago/);
    // neutro: o botão não é o destrutivo vermelho
    const botao = within(dialogo).getByRole('button', { name: 'Cancelar o item' });
    expect(botao.className).not.toMatch(/destructive/);
    await user.click(botao);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(2));
    expect(h.rpc.mock.calls[1]).toEqual(['os_item_cancelar', expect.objectContaining({ p_simular: false, p_conferir: 'h-sim', p_respostas: {} })]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(h.toast.success).toHaveBeenCalled();
  });

  it('com pergunta: o botão espera a resposta; respondeu → simula com ela e grava com o hash NOVO', async () => {
    const pergunta = {
      chave: 'desconto', pergunta: 'O documento tem desconto fixo de R$ 200,00. Como fica?',
      opcoes: [
        { valor: 'manter_valor', valor_em_reais: 200, texto: 'Manter R$ 200,00' },
        { valor: 'manter_percentual', valor_em_reais: 95.38, texto: 'Manter o mesmo % (R$ 95,38)' },
      ],
    };
    h.rpc
      .mockResolvedValueOnce({ data: resposta({ perda_real: true, precisa_responder: [pergunta], hash: 'h0' }), error: null })
      .mockResolvedValueOnce({ data: resposta({ perda_real: false, precisa_responder: [], hash: 'h1', desconto: { de: 200, para: 95.38 } }), error: null })
      .mockResolvedValueOnce({ data: resposta({ simulacao: false, gravado: true }), error: null });
    const user = userEvent.setup();
    renderServicos();
    await itensDoMenu(user, 'Instalação do inversor');
    await user.click(screen.getByRole('menuitem', { name: /Cancelar este serviço/ }));
    const dialogo = await screen.findByRole('dialog');
    const botao = within(dialogo).getByRole('button', { name: 'Cancelar o item' });
    expect(botao).toBeDisabled();
    await user.click(within(dialogo).getByLabelText('Manter o mesmo % (R$ 95,38)'));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(2));
    expect(h.rpc.mock.calls[1]).toEqual(['os_item_cancelar', expect.objectContaining({ p_simular: true, p_respostas: { desconto: 'manter_percentual' } })]);
    await waitFor(() => expect(botao).toBeEnabled());
    await user.click(botao);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(3));
    expect(h.rpc.mock.calls[2]).toEqual(['os_item_cancelar', expect.objectContaining({
      p_simular: false, p_conferir: 'h1', p_respostas: { desconto: 'manter_percentual' },
    })]);
  });

  it('recusa do banco: aviso com a frase dele, sem diálogo e sem gravar', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'A OS-00140 tem a NF-e nº 12 autorizada: cancele a nota antes.' } });
    const user = userEvent.setup();
    renderServicos();
    await itensDoMenu(user, 'Instalação do inversor');
    await user.click(screen.getByRole('menuitem', { name: /Cancelar este serviço/ }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith('A OS-00140 tem a NF-e nº 12 autorizada: cancele a nota antes.'));
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('a linha cancelada', () => {
  beforeEach(() => { h.vitrine = { data: [SERVICO_CANCELADO], isError: false, isLoading: false }; });

  it('"Reativar" à vista; "Dizer o motivo" e "Excluir de vez" no menu (o destrutivo por último)', async () => {
    const user = userEvent.setup();
    renderServicos();
    const linhaCancelada = document.querySelector('[data-item-cancelado="c2"]') as HTMLElement;
    expect(within(linhaCancelada).getByRole('button', { name: /Reativar/ })).toBeInTheDocument();
    expect(await itensDoMenu(user, SERVICO_CANCELADO.nome)).toEqual(['Dizer o motivo', 'Excluir de vez']);
  });

  it('o selo "cancelado" fica fora do truncate (o nome longo não o esconde)', () => {
    renderServicos();
    const linhaCancelada = document.querySelector('[data-item-cancelado="c2"]') as HTMLElement;
    const selo = within(linhaCancelada).getByText('cancelado');
    expect(selo.closest('.truncate')).toBeNull();
    expect(selo.className).toMatch(/shrink-0/);
  });

  it('com o interruptor DESLIGADO o Reativar continua (desligar não prende item)', () => {
    h.ajustes = { item_cancelado: 'off' };
    renderServicos();
    const linhaCancelada = document.querySelector('[data-item-cancelado="c2"]') as HTMLElement;
    expect(within(linhaCancelada).getByRole('button', { name: /Reativar/ })).toBeInTheDocument();
  });

  it.each([
    ['técnico', () => { h.cargo = 'technician'; }, {}],
    ['OS travada', noop, { isLocked: true }],
  ])('%s: linha só leitura, sem botões', (_n, preparar, extra) => {
    preparar();
    renderServicos(extra as Record<string, unknown>);
    const linhaCancelada = document.querySelector('[data-item-cancelado="c2"]') as HTMLElement;
    expect(within(linhaCancelada).queryAllByRole('button')).toHaveLength(0);
  });

  it('Reativar sem perda real: um clique, sem confirmação', async () => {
    h.rpc
      .mockResolvedValueOnce({ data: resposta({ acao: 'reativar', hash: 'h-r' }), error: null })
      .mockResolvedValueOnce({ data: resposta({ acao: 'reativar', simulacao: false, gravado: true }), error: null });
    const user = userEvent.setup();
    renderServicos();
    const linhaCancelada = document.querySelector('[data-item-cancelado="c2"]') as HTMLElement;
    await user.click(within(linhaCancelada).getByRole('button', { name: /Reativar/ }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(2));
    expect(h.rpc.mock.calls[0]).toEqual(['os_item_reativar', expect.objectContaining({ p_itens: ['c2'], p_simular: true })]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(h.toast.success).toHaveBeenCalledWith('Serviço reativado: voltou ao total.');
  });

  it('Excluir de vez pede confirmação e só então chama a porta', async () => {
    h.rpc.mockResolvedValue({ data: { gravado: true }, error: null });
    const user = userEvent.setup();
    renderServicos();
    await itensDoMenu(user, SERVICO_CANCELADO.nome);
    await user.click(screen.getByRole('menuitem', { name: /Excluir de vez/ }));
    const alerta = await screen.findByRole('alertdialog');
    expect(h.rpc).not.toHaveBeenCalled();
    await user.click(within(alerta).getByRole('button', { name: 'Excluir de vez' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('os_item_apagar_cancelado', { p_item: 'c2', p_simular: false, p_via: 'tela' }));
  });

  it('Dizer o motivo: campo com rótulo em cima, de 3 a 300 letras', async () => {
    h.rpc.mockResolvedValue({ data: { mudou: true }, error: null });
    const user = userEvent.setup();
    renderServicos();
    await itensDoMenu(user, SERVICO_CANCELADO.nome);
    await user.click(screen.getByRole('menuitem', { name: /Dizer o motivo/ }));
    const dialogo = await screen.findByRole('dialog');
    const guardar = within(dialogo).getByRole('button', { name: 'Guardar o motivo' });
    expect(guardar).toBeDisabled();
    await user.type(within(dialogo).getByLabelText('Por que o cliente recusou'), 'achou caro');
    await user.click(guardar);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('os_item_motivo', { p_item: 'c2', p_motivo: 'achou caro', p_via: 'tela' }));
  });
});

describe('o Excluir num documento que o cliente já viu', () => {
  it('ganha a frase "se ele recusou, use Cancelar"', async () => {
    const user = userEvent.setup();
    renderServicos({ clienteViuODocumento: true });
    await itensDoMenu(user, 'Instalação do inversor');
    await user.click(screen.getByRole('menuitem', { name: /Excluir este serviço/ }));
    const alerta = await screen.findByRole('alertdialog');
    expect(alerta.textContent).toContain(FRASE_EXCLUIR_JA_VISTO);
  });

  it('rascunho nunca enviado: sem a frase', async () => {
    const user = userEvent.setup();
    renderServicos({ clienteViuODocumento: false });
    await itensDoMenu(user, 'Instalação do inversor');
    await user.click(screen.getByRole('menuitem', { name: /Excluir este serviço/ }));
    const alerta = await screen.findByRole('alertdialog');
    expect(alerta.textContent).not.toContain(FRASE_EXCLUIR_JA_VISTO);
  });
});

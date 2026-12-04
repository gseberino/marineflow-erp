// Revisão da F3 do item cancelado (04/12/2026): as seções de serviços e peças da tela da OS.
//  - O técnico não vê R$ nem motivo do cancelado (as linhas vivas dele vêm das views sem valor, NOVO-006/008).
//  - Vitrine que falhou: aviso visível e sem número (sem ela o 3 sairia "2"); leitura certa e vazia não muda nada.
//  - Peças: as vivas vão na ordem canônica (created_at, id) antes de intercalar a cancelada — a do PDF e do link.
// Dado sintético.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '@/i18n';
import { ServicesSection } from './services-section';
import { PartsSection } from './parts-section';
import { LinhaCancelada, resumoDosCancelados, rotuloDoCancelamento } from './linha-cancelada';

const h = vi.hoisted(() => ({
  cargo: 'admin' as string | undefined,
  vitrine: { data: [] as any[] | undefined, isError: false, isLoading: false },
}));

vi.mock('@/hooks/use-auth', async (orig) => ({
  ...(await orig<any>()),
  useOptionalAuth: () => (h.cargo ? { user: { id: 'u1', role: h.cargo } } : null),
}));
vi.mock('@/hooks/use-itens-cancelados', async (orig) => ({
  ...(await orig<any>()),
  useItensCancelados: () => h.vitrine,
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
// Item cancelado F4: as seções leem o interruptor em app_settings; sem rede no teste (ausente = desligado).
vi.mock('@/hooks/use-app-settings', () => ({ useAppSettings: () => ({ data: {} }) }));

const noop = () => {};
const MOTIVO = 'cliente desistiu da troca';

const SERVICO_CANCELADO = {
  id: 'c2', service_order_id: 'os1', tipo: 'servico', ordem_em: '2026-11-20T10:00:00Z', nome: 'Troca do guincho de âncora',
  descricao: null, sku: null, imagem_url: null, unidade: 'unit', quantidade: 1, preco_unitario: 5000, desconto_pct: 1,
  desconto_valor: 50, total: 4950, product_id: null, service_id: null, motivo: MOTIVO,
  cancelado_em: '2026-11-26T13:00:00Z', cancelado_por: 'u9', cancelado_via: 'tela',
};
const PECA_CANCELADA = {
  ...SERVICO_CANCELADO, id: 'p-c', tipo: 'peca', nome: 'Guincho 1000 W', unidade: 'un', preco_unitario: 7500, total: 7500,
  desconto_pct: 0, desconto_valor: 0,
};

const linhaDeServico = (id: string, nome: string, criado: string) => ({
  id, created_at: criado, name_snapshot: nome, description_snapshot: null, billing_unit_snapshot: 'unit', quantity: 1,
  unit_price_snapshot: 100, line_total: 100, discount_pct: 0, discount_amount: 0, started_at: null, finished_at: null,
  elapsed_minutes: 0,
});

function comProvedores(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><I18nProvider>{ui}</I18nProvider></QueryClientProvider>);
}

function renderServicos() {
  return comProvedores(
    <ServicesSection
      isNew={false}
      orderId="os1"
      services={[]}
      soServices={[
        linhaDeServico('l1', 'Instalação do inversor', '2026-11-20T09:00:00Z'),
        linhaDeServico('l3', 'Tampa da boia', '2026-11-20T11:00:00Z'),
      ]}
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
    />,
  );
}

function renderPecas(parts: any[]) {
  return comProvedores(
    <PartsSection
      isNew={false}
      orderId="os1"
      orderData={{}}
      parts={parts}
      products={[]}
      partsItemCount={parts.length}
      partsRevenue={0}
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
    />,
  );
}

const peca = (id: string, nome: string, criado: string) => ({
  id, created_at: criado, products: { name: nome, unit: 'un' }, quantity: 1, unit_sale_snapshot: 10, line_total_sale: 10,
  discount_pct: 0, discount_amount: 0,
});

beforeEach(() => {
  h.cargo = 'admin';
  h.vitrine = { data: [], isError: false, isLoading: false };
});

describe('LinhaCancelada e o resumo — técnico sem R$ e sem motivo', () => {
  it('escritório: valores riscados e o motivo', () => {
    const { container } = render(<LinhaCancelada item={SERVICO_CANCELADO as any} numero={2} formatCurrency={(v) => `R$ ${v}`} />);
    expect(container.textContent).toContain('R$ 4950');
    expect(container.textContent).toContain(MOTIVO);
  });

  it('técnico (semValores): nem R$ nem motivo, mas o nome, o número e a data ficam', () => {
    const { container } = render(
      <LinhaCancelada item={SERVICO_CANCELADO as any} numero={2} formatCurrency={(v) => `R$ ${v}`} semValores />,
    );
    expect(container.textContent).not.toMatch(/R\$/);
    expect(container.textContent).not.toContain(MOTIVO);
    expect(container.textContent).toContain('Troca do guincho de âncora');
    expect(container.textContent).toContain('2 ·');
    expect(container.textContent).toContain('Cancelado em 26/11/2026');
  });

  it('rótulo e resumo sem valores', () => {
    expect(rotuloDoCancelamento(SERVICO_CANCELADO as any, { semMotivo: true })).toBe('Cancelado em 26/11/2026');
    expect(resumoDosCancelados([SERVICO_CANCELADO as any], (v) => `R$ ${v}`, { semValores: true })).toBe('1 cancelado');
    expect(resumoDosCancelados([SERVICO_CANCELADO as any], (v) => `R$ ${v}`)).toBe('1 cancelado · R$ 4950 fora do total');
  });
});

describe('ServicesSection — o cancelado por cargo e com a vitrine falhando', () => {
  it('técnico: a linha riscada e a barra de subtotal não mostram o valor nem o motivo do cancelado', () => {
    h.cargo = 'technician';
    h.vitrine.data = [SERVICO_CANCELADO];
    const { container } = renderServicos();
    const linha = container.querySelector('[data-item-cancelado="c2"]')!;
    expect(linha).toBeTruthy();
    expect(linha.textContent).not.toMatch(/4\.?950/);
    expect(linha.textContent).not.toContain(MOTIVO);
    expect(container.textContent).not.toMatch(/4\.?950/);
    expect(container.textContent).not.toContain('fora do total');
    expect(container.textContent).toContain('1 cancelado');
  });

  it('escritório: valor e motivo continuam na tela', () => {
    h.vitrine.data = [SERVICO_CANCELADO];
    const { container } = renderServicos();
    const linha = container.querySelector('[data-item-cancelado="c2"]')!;
    expect(linha.textContent).toMatch(/4\.?950/);
    expect(linha.textContent).toContain(MOTIVO);
  });

  it('com o 2 cancelado, o 3 continua "3" (IC-05)', () => {
    h.vitrine.data = [SERVICO_CANCELADO];
    const { container } = renderServicos();
    expect(container.textContent).toMatch(/1 ·\s*Instalação do inversor/);
    expect(container.textContent).toMatch(/2 ·\s*Troca do guincho/);
    expect(container.textContent).toMatch(/3 ·\s*Tampa da boia/);
  });

  it('vitrine que falhou: aviso visível e nenhum número (o 3 não vira "2" em silêncio)', () => {
    h.vitrine = { data: undefined, isError: true, isLoading: false };
    const { container } = renderServicos();
    expect(screen.getByRole('alert').textContent).toMatch(/Não deu para ler os itens cancelados/);
    expect(container.textContent).toContain('Tampa da boia');
    expect(container.textContent).not.toMatch(/\d ·\s*Tampa da boia/);
    expect(container.textContent).not.toMatch(/\d ·\s*Instalação do inversor/);
  });

  it('vitrine certa e vazia: sem aviso, numeração de sempre', () => {
    const { container } = renderServicos();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.textContent).toMatch(/1 ·\s*Instalação do inversor/);
    expect(container.textContent).toMatch(/2 ·\s*Tampa da boia/);
  });
});

describe('PartsSection — cargo, falha e a ordem com a peça cancelada', () => {
  it('as vivas vão na ordem created_at,id antes de intercalar — a mesma do PDF e do link', () => {
    h.vitrine.data = [PECA_CANCELADA];
    // chegam fora de ordem (o embutido do PostgREST não tem ORDER BY)
    const { container } = renderPecas([peca('pb', 'Bomba de porão', '2026-11-20T11:00:00Z'), peca('pa', 'Alarme', '2026-11-20T09:00:00Z')]);
    const texto = container.textContent!;
    const ia = texto.indexOf('Alarme'); const ic = texto.indexOf('Guincho 1000 W'); const ib = texto.indexOf('Bomba de porão');
    expect(ia).toBeGreaterThan(-1);
    expect(ia).toBeLessThan(ic);
    expect(ic).toBeLessThan(ib);
  });

  it('sem peça cancelada, a ordem recebida fica como estava', () => {
    const { container } = renderPecas([peca('pb', 'Bomba de porão', '2026-11-20T11:00:00Z'), peca('pa', 'Alarme', '2026-11-20T09:00:00Z')]);
    const texto = container.textContent!;
    expect(texto.indexOf('Bomba de porão')).toBeLessThan(texto.indexOf('Alarme'));
  });

  it('técnico: a peça cancelada sem R$ e sem motivo', () => {
    h.cargo = 'technician';
    h.vitrine.data = [PECA_CANCELADA];
    const { container } = renderPecas([peca('pa', 'Alarme', '2026-11-20T09:00:00Z')]);
    const linha = container.querySelector('[data-item-cancelado="p-c"]')!;
    expect(linha.textContent).not.toMatch(/7\.?500/);
    expect(linha.textContent).not.toContain(MOTIVO);
    expect(container.textContent).not.toContain('fora do total');
  });

  it('vitrine que falhou: aviso visível', () => {
    h.vitrine = { data: undefined, isError: true, isLoading: false };
    renderPecas([peca('pa', 'Alarme', '2026-11-20T09:00:00Z')]);
    expect(screen.getByRole('alert').textContent).toMatch(/Não deu para ler os itens cancelados/);
  });
});

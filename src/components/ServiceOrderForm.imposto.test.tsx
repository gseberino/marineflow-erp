// Imposto em % (item cancelado, conserto "imposto", 27/11/2026): o Salvar (handleSave) e o salvamento automático
// (montarPayload) só mandam o imposto quando a pessoa mexeu nele nesta visita. Mandar o R$ lido — que o recálculo
// pode ter mudado no meio tempo — faria o banco soltar o % ("outro R$" = valor fixo).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '@/i18n';

const h = vi.hoisted(() => ({ gravar: vi.fn() }));

vi.mock('@/hooks/use-app-settings', () => ({
  useAppSettings: () => ({ data: {} }),
  useAppSetting: (_key: string, fallback = '') => fallback,
}));
vi.mock('@/hooks/use-aliquota-do-imposto', () => ({
  useAliquotaDoImposto: () => ({ data: 6 }),
}));
vi.mock('@/hooks/use-service-orders', async (original) => ({
  ...(await original<typeof import('@/hooks/use-service-orders')>()),
  useUpdateServiceOrder: () => ({ mutateAsync: h.gravar, mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/integrations/supabase/client', () => {
  const vazio = { data: [], error: null, count: 0 };
  const cadeia: unknown = new Proxy(function () {}, {
    get(_alvo, prop) {
      if (prop === 'then') return (ok: (v: unknown) => unknown, falha: (e: unknown) => unknown) => Promise.resolve(vazio).then(ok, falha);
      if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: null, error: null });
      return cadeia;
    },
    apply() { return cadeia; },
  });
  return { supabase: cadeia };
});

import { ServiceOrderForm } from './ServiceOrderForm';

if (!('IntersectionObserver' in globalThis)) {
  (globalThis as Record<string, unknown>).IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };
}

const os = {
  id: 'os1', service_order_number: 'ORÇ-00143', status: 'draft', priority: 'normal', service_type: 'repair',
  client_id: 'c1', vessel_id: 'v1', problem_description: 'Bomba de porão não liga',
  technician_instructions: '', site_access: '', service_order_services: [], service_order_parts: [],
  service_order_technicians: [], updated_at: '2026-11-27T10:00:00Z',
  tax_amount: 90, tax_pct: 6,
};

function tela(orderData: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <MemoryRouter>
          <ServiceOrderForm orderId="os1" orderData={orderData as never} isLoading={false} />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>
  );
}

async function salvar() {
  await screen.findByDisplayValue(/Bomba de porão/);
  fireEvent.change(screen.getByDisplayValue(/Bomba de porão/), { target: { value: 'Bomba de porão não liga, fusível' } });
  fireEvent.click(screen.getAllByRole('button', { name: /Salvar/ })[0]);
  await vi.waitFor(() => expect(h.gravar).toHaveBeenCalled());
  return h.gravar.mock.calls.at(-1)![0] as Record<string, unknown>;
}

beforeEach(() => h.gravar.mockReset().mockResolvedValue({}));

describe('ServiceOrderForm — o imposto no payload', () => {
  it('OS com %: salvar outro campo não manda nem o % nem o R$ (o banco segue calculando)', async () => {
    render(tela(os));
    const payload = await salvar();
    expect(payload.problem_description).toBe('Bomba de porão não liga, fusível');
    expect(payload).not.toHaveProperty('tax_pct');
    expect(payload).not.toHaveProperty('tax_amount');
  });

  it('OS com valor fixo: salvar outro campo também não regrava o R$', async () => {
    render(tela({ ...os, tax_pct: null, tax_amount: 64 }));
    const payload = await salvar();
    expect(payload).not.toHaveProperty('tax_pct');
    expect(payload).not.toHaveProperty('tax_amount');
  });

  it('"Aplicar imposto 6%" (a alíquota da comissão): o salvar manda só o %, sem o R$', async () => {
    render(tela({ ...os, tax_pct: null, tax_amount: 0 }));
    await screen.findByDisplayValue(/Bomba de porão/);
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar imposto 6%' }));
    fireEvent.click(screen.getAllByRole('button', { name: /Salvar/ })[0]);
    await vi.waitFor(() => expect(h.gravar).toHaveBeenCalled());
    const payload = h.gravar.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(payload.tax_pct).toBe(6);
    expect(payload).not.toHaveProperty('tax_amount');
  });

  it('o % que o assistente gravou chega pela releitura e o salvar não o desfaz', async () => {
    const { rerender } = render(tela({ ...os, tax_pct: null, tax_amount: 0 }));
    await screen.findByDisplayValue(/Bomba de porão/);
    rerender(tela({ ...os, tax_pct: 6, tax_amount: 90, updated_at: '2026-11-27T10:00:05Z' }));
    const payload = await salvar();
    expect(payload).not.toHaveProperty('tax_pct');
    expect(payload).not.toHaveProperty('tax_amount');
  });
});

// Revisão (01/12/2026): o salvamento automático (montarPayload, 1,5 s depois da última mexida) não tinha teste. E a
// assinatura do "já está gravado" era o JSON do payload: depois de gravar o %, a releitura tirava as chaves do imposto
// do payload, a assinatura mudava sem mudança nenhuma e a tela gravava a OS de novo (com recálculo).
describe('ServiceOrderForm — o imposto no salvamento automático', () => {
  it('aplicar 6% grava só o % UMA vez; a releitura com o R$ do banco não grava de novo; outro campo vai sem o imposto', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { rerender } = render(tela({ ...os, tax_pct: null, tax_amount: 0 }));
      // o que a tela grava ao abrir (se gravar) não conta: a conta começa depois
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      const antes = h.gravar.mock.calls.length;

      fireEvent.click(screen.getByRole('button', { name: 'Aplicar imposto 6%' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(h.gravar).toHaveBeenCalledTimes(antes + 1);
      const doPct = h.gravar.mock.calls.at(-1)![0] as Record<string, unknown>;
      expect(doPct.tax_pct).toBe(6);
      expect(doPct).not.toHaveProperty('tax_amount');

      // a releitura traz o % e o R$ que o banco calculou
      rerender(tela({ ...os, tax_pct: 6, tax_amount: 90, updated_at: '2026-11-27T10:00:05Z' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(h.gravar, 'gravou de novo sem mudança nenhuma').toHaveBeenCalledTimes(antes + 1);

      // mexer em outro campo: o salvamento automático vai sem as chaves do imposto
      fireEvent.change(screen.getByDisplayValue(/Bomba de porão/), { target: { value: 'Bomba de porão não liga, fusível' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(h.gravar).toHaveBeenCalledTimes(antes + 2);
      const doCampo = h.gravar.mock.calls.at(-1)![0] as Record<string, unknown>;
      expect(doCampo.problem_description).toBe('Bomba de porão não liga, fusível');
      expect(doCampo).not.toHaveProperty('tax_pct');
      expect(doCampo).not.toHaveProperty('tax_amount');
    } finally {
      vi.useRealTimers();
    }
  });
});

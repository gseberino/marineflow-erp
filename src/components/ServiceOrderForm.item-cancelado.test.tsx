// Item cancelado F4 — revisão independente (04/12/2026), achado de dinheiro: depois da porta, a releitura da OS traz a
// comissão, o desconto fixo e o imposto em R$ que o BANCO refez. Sem cuidado, o formulário via isso como mexida da
// pessoa e, 1,5 s depois, o salvamento automático regravava a OS (updateSO → recalcTotals → updateReceivableFromSO):
// a cascata do navegador por cima das parcelas que a porta acabou de acertar, com um audit_log por parcela.
// Aqui: a releitura que a porta gravou vira "o que está gravado"; edição pendente da pessoa continua indo.
// O teste de controle (sem a marca da porta) prova que o cenário de fato disparava a gravação.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '@/i18n';

const h = vi.hoisted(() => ({ gravar: vi.fn(), cascata: vi.fn() }));

vi.mock('@/hooks/use-app-settings', () => ({
  useAppSettings: () => ({ data: {} }),
  useAppSetting: (_key: string, fallback = '') => fallback,
}));
vi.mock('@/hooks/use-aliquota-do-imposto', () => ({ useAliquotaDoImposto: () => ({ data: 6 }) }));
vi.mock('@/hooks/use-service-orders', async (original) => ({
  ...(await original<typeof import('@/hooks/use-service-orders')>()),
  useUpdateServiceOrder: () => ({ mutateAsync: h.gravar, mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/cascade-updates', async (original) => ({
  ...(await original<typeof import('@/lib/cascade-updates')>()),
  updateReceivableFromSO: h.cascata,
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
import { marcarGravacaoDaPorta } from '@/hooks/use-item-cancelado';

if (!('IntersectionObserver' in globalThis)) {
  (globalThis as Record<string, unknown>).IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };
}

const osBase = (id: string) => ({
  id, service_order_number: 'OS-00140', status: 'in_progress', priority: 'normal', service_type: 'repair',
  client_id: 'c1', vessel_id: 'v1', problem_description: 'Inversor não carrega',
  technician_instructions: '', site_access: '', service_order_services: [], service_order_parts: [],
  service_order_technicians: [], updated_at: '2026-12-04T10:00:00Z',
  // o que a porta refaz no cabeçalho: comissão derivada, desconto fixo e imposto em R$
  commission_rate: 10, commission_amount: 500, discount_amount: 200, tax_amount: 300, tax_pct: null,
});
// a OS relida depois que a porta cancelou um serviço
const depoisDaPorta = (id: string) => ({
  ...osBase(id), updated_at: '2026-12-04T10:00:07Z', commission_amount: 300, discount_amount: 120, tax_amount: 180,
});

function tela(id: string, orderData: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <MemoryRouter>
          <ServiceOrderForm orderId={id} orderData={orderData as never} isLoading={false} />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>
  );
}

const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  h.gravar.mockReset().mockResolvedValue({});
  h.cascata.mockReset().mockResolvedValue(undefined);
});

describe('ServiceOrderForm — a releitura depois da porta do item cancelado', () => {
  it('controle: a mesma releitura SEM a marca da porta dispara o salvamento automático (o defeito que existia)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { rerender } = render(tela('os-controle', osBase('os-controle')));
      await passar(2000);   // o que a tela grava ao abrir (se gravar) não conta
      const antes = h.gravar.mock.calls.length;
      rerender(tela('os-controle', depoisDaPorta('os-controle')));
      await passar(5000);
      expect(h.gravar.mock.calls.length).toBe(antes + 1);
      expect(h.gravar.mock.calls.at(-1)![0]).toMatchObject({ commission_amount: 300, discount_amount: 120 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('com a marca da porta: nada é regravado — nem updateSO nem a cascata das parcelas', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { rerender } = render(tela('os-porta', osBase('os-porta')));
      await passar(2000);
      const antes = h.gravar.mock.calls.length;
      const cascataAntes = h.cascata.mock.calls.length;
      marcarGravacaoDaPorta('os-porta');   // o que invalidarDepoisDaPorta faz quando a porta grava
      rerender(tela('os-porta', depoisDaPorta('os-porta')));
      await passar(5000);
      expect(h.gravar, 'o salvamento automático regravou a OS depois da porta').toHaveBeenCalledTimes(antes);
      expect(h.cascata, 'a cascata do navegador rodou sobre as parcelas da porta').toHaveBeenCalledTimes(cascataAntes);

      // e a tela continua salvando o que a PESSOA mexe depois (com os valores da porta, não os velhos)
      fireEvent.change(screen.getByDisplayValue('Inversor não carrega'), { target: { value: 'Inversor não carrega, fusível' } });
      await passar(2000);
      expect(h.gravar).toHaveBeenCalledTimes(antes + 1);
      expect(h.gravar.mock.calls.at(-1)![0]).toMatchObject({
        problem_description: 'Inversor não carrega, fusível', commission_amount: 300, discount_amount: 120,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('edição pendente da pessoa ANTES da porta não se perde: ela segue para o salvamento automático', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { rerender } = render(tela('os-pendente', osBase('os-pendente')));
      await passar(2000);
      const antes = h.gravar.mock.calls.length;
      fireEvent.change(screen.getByDisplayValue('Inversor não carrega'), { target: { value: 'Inversor não carrega, cabo solto' } });
      marcarGravacaoDaPorta('os-pendente');
      rerender(tela('os-pendente', depoisDaPorta('os-pendente')));
      await passar(5000);
      expect(h.gravar).toHaveBeenCalledTimes(antes + 1);
      expect(h.gravar.mock.calls.at(-1)![0]).toMatchObject({ problem_description: 'Inversor não carrega, cabo solto' });
    } finally {
      vi.useRealTimers();
    }
  });
});

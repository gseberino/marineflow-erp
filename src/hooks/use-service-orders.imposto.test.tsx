// Imposto em % (item cancelado, conserto "imposto", 27/11/2026): quando o recálculo recusa (o total ficaria abaixo do
// que o cliente já pagou), useUpdateServiceOrder desfaz as chaves que gravou. Com tax_pct no payload, o banco calculou
// o R$ no mesmo UPDATE: desfazer só o % deixaria o R$ calculado como valor fixo. Banco falso; dado sintético.
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => {
  const updates: Array<Record<string, unknown>> = [];
  const anterior = { id: 'os1', tax_pct: null, tax_amount: 0, grand_total: 1500 };
  const from = (_tabela: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = {};
    q.select = () => q;
    q.eq = () => q;
    q.single = async () => ({ data: anterior, error: null });
    q.update = (v: Record<string, unknown>) => {
      updates.push(v);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const u: any = {};
      u.eq = () => u;
      u.select = () => u;
      u.single = async () => ({ data: { ...anterior, ...v }, error: null });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      u.then = (ok: any, ko: any) => Promise.resolve({ data: null, error: null }).then(ok, ko);
      return u;
    };
    return q;
  };
  return { updates, from, bloqueia: { vez: true } };
});

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (t: string) => h.from(t),
    rpc: async (nome: string) => (nome === 'calc_so_totals' ? { data: [{ grand_total: 1590 }], error: null } : { data: null, error: null }),
  },
}));
vi.mock('@/lib/cascade-updates', () => ({
  cancelServiceOrderCascade: vi.fn(),
  reopenServiceOrder: vi.fn(),
  updateReceivableFromSO: vi.fn(async () => {
    if (h.bloqueia.vez) { h.bloqueia.vez = false; throw new Error('O novo total fica abaixo do já pago'); }
  }),
}));
vi.mock('@/hooks/use-audit-log', () => ({ writeAuditLog: vi.fn(async () => {}) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));

import { useUpdateServiceOrder } from './use-service-orders';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>
);

describe('useUpdateServiceOrder — desfazer com o imposto em %', () => {
  it('o recálculo recusou depois de aplicar o %: volta o % E o R$ de antes', async () => {
    const { result } = renderHook(() => useUpdateServiceOrder(), { wrapper });
    await expect(result.current.mutateAsync({ id: 'os1', tax_pct: 6 })).rejects.toThrow(/abaixo do já pago/);
    await waitFor(() => expect(h.updates.length).toBe(2));
    expect(h.updates[0]).toEqual({ tax_pct: 6 });
    expect(h.updates[1]).toEqual({ tax_pct: null, tax_amount: 0 });
  });
});

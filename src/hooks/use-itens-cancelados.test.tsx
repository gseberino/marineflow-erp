// Revisão da F3 do item cancelado (04/12/2026): o técnico não recebe do banco o dinheiro nem o motivo do cancelado.
// As linhas vivas dele vêm das views sem valor (NOVO-006/008); a vitrine não pode ser a porta dos fundos. Dado sintético.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({
  cargo: 'technician' as string | undefined,
  selects: [] as string[],
  erro: null as null | { message: string },
}));

vi.mock('@/hooks/use-auth', () => ({
  useOptionalAuth: () => (h.cargo ? { user: { id: 'u1', role: h.cargo } } : null),
}));
vi.mock('@/integrations/supabase/client', () => {
  const consulta: any = {
    eq: () => consulta,
    order: () => consulta,
    then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
      Promise.resolve({ data: h.erro ? null : [], error: h.erro }).then(ok, falha),
  };
  return { supabase: { from: () => ({ select: (c: string) => { h.selects.push(c); return consulta; } }) } };
});

import {
  useItensCancelados, colunasDoCanceladoParaCargo, veValoresDoCancelado, COLUNAS_DO_CANCELADO_PARA_O_TECNICO,
} from './use-itens-cancelados';

function embrulho({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const PROIBIDAS = ['preco_unitario', 'desconto_pct', 'desconto_valor', 'total', 'motivo', 'cancelado_por', 'cancelado_via', '*'];

describe('useItensCancelados — o que cada cargo lê da vitrine', () => {
  beforeEach(() => { h.selects = []; h.erro = null; });

  it('a lista do técnico não tem dinheiro, motivo nem quem cancelou', () => {
    const colunas = COLUNAS_DO_CANCELADO_PARA_O_TECNICO.split(',').map((c) => c.trim());
    for (const p of PROIBIDAS) expect(colunas).not.toContain(p);
    // e tem o que a tela, a via e o lançamento usam para riscar e numerar
    for (const c of ['id', 'tipo', 'ordem_em', 'nome', 'quantidade', 'unidade', 'cancelado_em']) expect(colunas).toContain(c);
  });

  it('técnico pede só as colunas sem valor; escritório e cargo ainda não carregado pedem tudo (regra de fonteDeLeituraDaOS)', () => {
    expect(colunasDoCanceladoParaCargo('technician')).toBe(COLUNAS_DO_CANCELADO_PARA_O_TECNICO);
    expect(colunasDoCanceladoParaCargo('admin')).toBe('*');
    expect(colunasDoCanceladoParaCargo('financial')).toBe('*');
    expect(colunasDoCanceladoParaCargo(undefined)).toBe('*');
    expect(veValoresDoCancelado('technician')).toBe(false);
    expect(veValoresDoCancelado('admin')).toBe(true);
  });

  it('o hook, logado como técnico, manda ao banco a lista sem valor', async () => {
    h.cargo = 'technician';
    const { result } = renderHook(() => useItensCancelados('os1'), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(h.selects).toEqual([COLUNAS_DO_CANCELADO_PARA_O_TECNICO]);
  });

  it('o hook, logado como escritório, lê tudo (o motivo é da tela do escritório)', async () => {
    h.cargo = 'admin';
    const { result } = renderHook(() => useItensCancelados('os1'), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(h.selects).toEqual(['*']);
  });

  it('erro da leitura vira isError (quem numera olha e recusa) — não vira lista vazia', async () => {
    h.cargo = 'admin';
    h.erro = { message: 'falhou' };
    const { result } = renderHook(() => useItensCancelados('os1'), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

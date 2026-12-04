// O hook da via do técnico na tela (porte da via v2, F1): só deixa imprimir com serviços, material e cabeçalho
// carregados (o menu fica desabilitado com "carregando…"), não lê mais a RPC seguranca_da_via (E14) e o aviso antes de
// imprimir não fala de local nem de segurança (E19). Dado sintético.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({
  servicos: { data: undefined as unknown[] | undefined, isLoading: true },
  materiais: { data: undefined as unknown[] | undefined, isLoading: true },
  passos: { data: undefined as unknown[] | undefined, isLoading: false },
  rpc: vi.fn(),
  // A vitrine dos cancelados (F3): por padrão, leitura certa e vazia.
  cancelados: { data: [] as unknown[] | undefined, isLoading: false, isError: false },
  impressas: [] as unknown[][],
}));

vi.mock('@/hooks/use-service-steps', () => ({
  useServiceOrderSteps: () => h.passos,
  useRouteMaterials: () => h.materiais,
}));
vi.mock('@/hooks/use-service-orders', () => ({ useServiceOrderServices: () => h.servicos }));
vi.mock('@/hooks/use-service-survey', () => ({ useServiceOrderSurvey: () => ({ data: null }) }));
vi.mock('@/hooks/use-app-settings', () => ({ useAppSettings: () => ({ data: {} }) }));
vi.mock('@/lib/fotos-da-os', () => ({ useLinksDasFotos: () => ({ data: {} }) }));
// Item cancelado (F3): a via lê a vitrine pelo hook; o estado da leitura vem de `h.cancelados`.
vi.mock('@/hooks/use-itens-cancelados', async (orig) => ({
  ...(await orig<any>()),
  useItensCancelados: () => h.cancelados,
}));
// A impressão de verdade abre janela: aqui só se anota o que iria ao papel.
vi.mock('@/lib/route-sheet', async (orig) => ({
  ...(await orig<any>()),
  printRouteSheet: (...args: unknown[]) => { h.impressas.push(args); return true; },
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: h.rpc, from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) },
}));

import { useViaDoTecnico } from './use-via-do-tecnico';

function embrulho({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const CABECALHO = { orderNumber: 'OS-00999', clientName: 'Cliente Sintético', clientPhone: '(47) 99999-0000', scheduledAt: '2026-11-26T11:00:00Z' };

describe('useViaDoTecnico — carregando, faltas e a leitura sem a RPC', () => {
  beforeEach(() => {
    h.servicos = { data: undefined, isLoading: true };
    h.materiais = { data: undefined, isLoading: true };
    h.passos = { data: [], isLoading: false };
    h.rpc.mockReset();
    h.cancelados = { data: [], isLoading: false, isError: false };
    h.impressas = [];
  });

  it('carregando → carregado: espera serviços, material e o cabeçalho da OS', () => {
    const { result, rerender } = renderHook(({ cab }) => useViaDoTecnico('os1', cab), {
      wrapper: embrulho, initialProps: { cab: CABECALHO as Record<string, unknown> },
    });
    expect(result.current.carregando).toBe(true);
    // serviços chegaram, material ainda não
    h.servicos = { data: [{ id: 'l1', name_snapshot: 'Instalação do inversor' }], isLoading: false };
    rerender({ cab: CABECALHO });
    expect(result.current.carregando).toBe(true);
    // material chegou
    h.materiais = { data: [{ id: 'm1', quantity: 1, notes: null, service_order_service_id: null }], isLoading: false };
    rerender({ cab: CABECALHO });
    expect(result.current.carregando).toBe(false);
    // sem o cabeçalho (a OS ainda carregando na tela), não imprime
    rerender({ cab: {} });
    expect(result.current.carregando).toBe(true);
  });

  it('não lê mais seguranca_da_via (E14)', () => {
    h.servicos = { data: [{ id: 'l1', name_snapshot: 'Instalação do inversor' }], isLoading: false };
    h.materiais = { data: [], isLoading: false };
    renderHook(() => useViaDoTecnico('os1', CABECALHO), { wrapper: embrulho });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('faltas: sem "local e acesso" nem "segurança"; serviços contam sem a cobrança (4A)', () => {
    h.servicos = { data: [{ id: 'l1', name_snapshot: 'Frete do equipamento' }], isLoading: false };
    h.materiais = { data: [{ id: 'm1', quantity: 1, notes: null, service_order_service_id: null }], isLoading: false };
    const { result } = renderHook(() => useViaDoTecnico('os1', CABECALHO), { wrapper: embrulho });
    expect(result.current.faltas).toEqual(['serviços']);
    h.servicos = { data: [{ id: 'l1', name_snapshot: 'Instalação do inversor' }], isLoading: false };
    const { result: completo } = renderHook(() => useViaDoTecnico('os1', CABECALHO), { wrapper: embrulho });
    expect(completo.current.faltas).toEqual([]);
  });

  it('revisão da F3: vitrine que falhou não imprime — erro visível, nada vai ao papel (a edge e o PDF também recusam)', () => {
    h.servicos = { data: [{ id: 'l1', name_snapshot: 'Instalação do inversor' }, { id: 'l3', name_snapshot: 'Tampa da boia' }], isLoading: false };
    h.materiais = { data: [], isLoading: false };
    h.cancelados = { data: undefined, isLoading: false, isError: true };
    const { result } = renderHook(() => useViaDoTecnico('os1', CABECALHO), { wrapper: embrulho });
    expect(result.current.erro).toMatch(/Não deu para ler os itens cancelados/);
    expect(result.current.imprimir()).toBe(false);
    expect(h.impressas).toHaveLength(0);
  });

  it('revisão da F3: vitrine que deu certo e veio vazia não trava a OS sem cancelado', () => {
    h.servicos = { data: [{ id: 'l1', name_snapshot: 'Instalação do inversor' }], isLoading: false };
    h.materiais = { data: [], isLoading: false };
    const { result } = renderHook(() => useViaDoTecnico('os1', CABECALHO), { wrapper: embrulho });
    expect(result.current.erro).toBeNull();
    expect(result.current.carregando).toBe(false);
    expect(result.current.imprimir()).toBe(true);
    expect(h.impressas).toHaveLength(1);
  });

  it('com o serviço 2 cancelado, a via sai com o 3 como "3" e o 2 riscado (IC-05)', () => {
    h.servicos = {
      data: [
        { id: 'l1', name_snapshot: 'Instalação do inversor', created_at: '2026-11-20T09:00:00Z' },
        { id: 'l3', name_snapshot: 'Tampa da boia', created_at: '2026-11-20T11:00:00Z' },
      ],
      isLoading: false,
    };
    h.materiais = { data: [], isLoading: false };
    h.cancelados = { data: [{ id: 'c2', tipo: 'servico', ordem_em: '2026-11-20T10:00:00Z', nome: 'Troca do guincho' }], isLoading: false, isError: false };
    const { result } = renderHook(() => useViaDoTecnico('os1', CABECALHO), { wrapper: embrulho });
    expect(result.current.imprimir()).toBe(true);
    const extras = h.impressas[0][3] as { cancelados?: Array<{ numero: number; name: string }> };
    expect(extras.cancelados).toEqual([{ numero: 2, name: 'Troca do guincho' }]);
  });

  it('sem OS (formulário novo), nada a carregar', () => {
    const { result } = renderHook(() => useViaDoTecnico(undefined, {}), { wrapper: embrulho });
    expect(result.current.carregando).toBe(false);
  });
});

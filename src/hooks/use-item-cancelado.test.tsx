// Item cancelado F4 (04/12/2026): os hooks dos botões chamam SÓ a porta do banco, com p_via 'tela', e relêem o que ela
// muda. A cascata do navegador (updateReceivableFromSO / recalcularOSComCascata) NÃO entra: a porta já acertou as
// parcelas na mesma transação, e a cascata refaria por cima.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/hooks/use-app-settings', () => ({ useAppSettings: () => ({ data: { item_cancelado: 'on' } }) }));

import {
  chavesQueAPortaMuda, useApagarCancelado, useCancelarItem, useInterruptorDoItemCancelado, useMotivoDoItem, useReativarItem,
} from './use-item-cancelado';

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidar = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, invalidar, wrapper };
}

const chavesInvalidadas = (spy: ReturnType<typeof vi.spyOn>) =>
  spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));

beforeEach(() => h.rpc.mockReset());

describe('a porta, pela tela', () => {
  it('cancelar simulando: os_item_cancelar com p_simular e p_via tela; simulação não relê nada', async () => {
    h.rpc.mockResolvedValue({ data: { gravado: false, simulacao: true }, error: null });
    const { wrapper, invalidar } = montar();
    const { result } = renderHook(() => useCancelarItem('os1'), { wrapper });
    await result.current.mutateAsync({ itens: ['l1'], simular: true });
    expect(h.rpc).toHaveBeenCalledWith('os_item_cancelar', expect.objectContaining({
      p_itens: ['l1'], p_simular: true, p_via: 'tela', p_respostas: {},
    }));
    expect(invalidar).not.toHaveBeenCalled();
  });

  it('cancelar gravando: manda o hash (p_conferir) e as respostas, e relê linhas, vitrine, OS, contas, estoque, PDF e revisão', async () => {
    h.rpc.mockResolvedValue({ data: { gravado: true, simulacao: false }, error: null });
    const { wrapper, invalidar } = montar();
    const { result } = renderHook(() => useCancelarItem('os1'), { wrapper });
    await result.current.mutateAsync({ itens: ['l1'], simular: false, conferir: 'h1', respostas: { desconto: 'manter_valor' } });
    expect(h.rpc).toHaveBeenCalledWith('os_item_cancelar', expect.objectContaining({
      p_simular: false, p_conferir: 'h1', p_respostas: { desconto: 'manter_valor' },
    }));
    await waitFor(() => expect(invalidar).toHaveBeenCalled());
    const chaves = chavesInvalidadas(invalidar);
    for (const k of [
      ['so-services', 'os1'], ['so-parts', 'os1'], ['itens-cancelados', 'os1'], ['service-orders'], ['receivables'],
      ['products'], ['pdf-data'], ['documento-revisao', 'os1'],
    ]) expect(chaves).toContain(JSON.stringify(k));
    expect(chavesQueAPortaMuda('os1').length).toBe(chaves.length);
  });

  it('reativar: os_item_reativar (sem motivo)', async () => {
    h.rpc.mockResolvedValue({ data: { gravado: true }, error: null });
    const { wrapper } = montar();
    const { result } = renderHook(() => useReativarItem('os1'), { wrapper });
    await result.current.mutateAsync({ itens: ['c1'], simular: false, conferir: 'h2' });
    const [nome, args] = h.rpc.mock.calls[0];
    expect(nome).toBe('os_item_reativar');
    expect(args).toMatchObject({ p_itens: ['c1'], p_simular: false, p_conferir: 'h2', p_via: 'tela' });
    expect(args).not.toHaveProperty('p_motivo');
  });

  it('motivo e excluir de vez: as RPCs certas', async () => {
    h.rpc.mockResolvedValue({ data: { gravado: true, mudou: true }, error: null });
    const { wrapper } = montar();
    const m = renderHook(() => useMotivoDoItem('os1'), { wrapper });
    await m.result.current.mutateAsync({ item: 'c1', motivo: 'achou caro' });
    expect(h.rpc).toHaveBeenLastCalledWith('os_item_motivo', { p_item: 'c1', p_motivo: 'achou caro', p_via: 'tela' });
    const a = renderHook(() => useApagarCancelado('os1'), { wrapper });
    await a.result.current.mutateAsync({ item: 'c1', simular: false });
    expect(h.rpc).toHaveBeenLastCalledWith('os_item_apagar_cancelado', { p_item: 'c1', p_simular: false, p_via: 'tela' });
  });

  it('a recusa do banco sobe como erro (a tela mostra a frase)', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'A OS-00140 já foi concluída e a peça baixada. Para tirar o item, reabra a OS.' } });
    const { wrapper } = montar();
    const { result } = renderHook(() => useCancelarItem('os1'), { wrapper });
    await expect(result.current.mutateAsync({ itens: ['l1'], simular: true })).rejects.toMatchObject({ message: expect.stringMatching(/reabra a OS/) });
  });

  it('o interruptor vem de app_settings', () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useInterruptorDoItemCancelado(), { wrapper });
    expect(result.current).toBe(true);
  });
});

describe('sem a cascata do navegador', () => {
  it('os botões do item cancelado não chamam updateReceivableFromSO nem recalcularOSComCascata', () => {
    for (const arquivo of [
      'src/hooks/use-item-cancelado.ts',
      'src/components/service-order/item-cancelado-fluxo.tsx',
    ]) {
      const fonte = fs.readFileSync(path.join(process.cwd(), arquivo), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(fonte, arquivo).not.toMatch(/updateReceivableFromSO|recalcularOSComCascata|cascade-updates/);
    }
  });
});

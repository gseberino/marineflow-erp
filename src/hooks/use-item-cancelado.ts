/**
 * Os botões do item cancelado (F4, 04/12/2026; PLANO §5.1): cancelar, reativar, dizer o motivo e excluir de vez.
 *
 * Cada um chama SÓ a porta do banco (F2). A porta já refaz desconto, imposto, comissão, total e as contas a receber na
 * mesma transação — por isso aqui NÃO entra updateReceivableFromSO nem recalcularOSComCascata (a cascata do navegador
 * refaria as parcelas por cima do que o banco acabou de acertar). Depois de gravar, só relê o que a porta mudou.
 */
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAppSettings } from '@/hooks/use-app-settings';
import { chaveDosItensCancelados } from '@/hooks/use-itens-cancelados';
import { interruptorLigado, type RespostaDaPorta, type RespostasDaPorta } from '@/lib/item-cancelado';

/** O interruptor `item_cancelado` (ausente ou com falha na leitura = desligado). */
export function useInterruptorDoItemCancelado(): boolean {
  const { data } = useAppSettings();
  return interruptorLigado(data);
}

/**
 * O que a porta pode ter mudado: as linhas, a vitrine, a OS, as contas, as cobranças da OS (a porta cancela a cobrança
 * aberta da conta que zerou ou ficou quitada), a reserva, o PDF, a revisão, o histórico (a porta versiona o documento e
 * grava os eventos: o contador da aba Histórico) e o roteiro.
 */
export function chavesQueAPortaMuda(osId: string): ReadonlyArray<readonly unknown[]> {
  return [
    ['so-services', osId],
    ['so-parts', osId],
    chaveDosItensCancelados(osId),
    ['service-orders'],
    ['receivables'],
    ['collections-by-os', osId],
    ['products'],
    ['pdf-data'],
    ['documento-revisao', osId],
    // CHAVE_DO_HISTORICO (use-historico-documento.ts) — literal para não puxar aquele módulo (o teste confere o nome)
    ['historico-documento'],
    ['service-order-steps', osId],
  ];
}

/**
 * A porta acabou de gravar esta OS? A releitura que vem depois traz comissão, desconto e imposto que a PORTA refez; o
 * formulário da OS não pode contar isso como edição da pessoa — senão o salvamento automático regravaria a OS e
 * rodaria a cascata do navegador (recalcTotals → updateReceivableFromSO) por cima das parcelas que a porta acertou.
 * A janela cobre as releituras da mesma gravação (a OS volta junto com as linhas).
 */
export const JANELA_DA_RELEITURA_DA_PORTA_MS = 15_000;
const gravacoesDaPorta = new Map<string, number>();

export function marcarGravacaoDaPorta(osId: string, agora = Date.now()) {
  gravacoesDaPorta.set(osId, agora);
}

export function releituraVemDaPorta(osId: string | null | undefined, agora = Date.now()): boolean {
  if (!osId) return false;
  const quando = gravacoesDaPorta.get(osId);
  if (quando == null) return false;
  if (agora - quando > JANELA_DA_RELEITURA_DA_PORTA_MS) {
    gravacoesDaPorta.delete(osId);
    return false;
  }
  return true;
}

export function invalidarDepoisDaPorta(qc: QueryClient, osId: string) {
  // A marca vem ANTES da releitura: o formulário a lê quando a OS relida chega.
  marcarGravacaoDaPorta(osId);
  for (const queryKey of chavesQueAPortaMuda(osId)) void qc.invalidateQueries({ queryKey });
}

export type PedidoDaPorta = {
  itens: string[];
  simular: boolean;
  respostas?: RespostasDaPorta;
  conferir?: string | null;
  motivo?: string | null;
};

/** os_item_cancelar. `simular` é o padrão do banco; a tela sempre simula antes. */
export function useCancelarItem(osId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PedidoDaPorta): Promise<RespostaDaPorta> => {
      const { data, error } = await supabase.rpc('os_item_cancelar', {
        p_itens: p.itens,
        p_motivo: p.motivo ?? undefined,
        p_respostas: (p.respostas ?? {}) as never,
        p_simular: p.simular,
        p_conferir: p.conferir ?? undefined,
        p_via: 'tela',
      });
      if (error) throw error;
      return data as unknown as RespostaDaPorta;
    },
    onSuccess: (r) => {
      if (r?.gravado && osId) invalidarDepoisDaPorta(qc, osId);
    },
  });
}

/** os_item_reativar (o espelho; também o "Desfazer" do aviso). */
export function useReativarItem(osId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PedidoDaPorta): Promise<RespostaDaPorta> => {
      const { data, error } = await supabase.rpc('os_item_reativar', {
        p_itens: p.itens,
        p_respostas: (p.respostas ?? {}) as never,
        p_simular: p.simular,
        p_conferir: p.conferir ?? undefined,
        p_via: 'tela',
      });
      if (error) throw error;
      return data as unknown as RespostaDaPorta;
    },
    onSuccess: (r) => {
      if (r?.gravado && osId) invalidarDepoisDaPorta(qc, osId);
    },
  });
}

/** os_item_motivo ("Dizer o motivo" depois). Não muda dinheiro nem papel: só relê a vitrine. */
export function useMotivoDoItem(osId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { item: string; motivo: string }) => {
      const { data, error } = await supabase.rpc('os_item_motivo', { p_item: p.item, p_motivo: p.motivo, p_via: 'tela' });
      if (error) throw error;
      return data as unknown as { mudou: boolean; motivo: string };
    },
    onSuccess: () => {
      if (osId) void qc.invalidateQueries({ queryKey: chaveDosItensCancelados(osId) });
    },
  });
}

/** os_item_apagar_cancelado ("Excluir de vez" o cancelamento lançado por engano). */
export function useApagarCancelado(osId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { item: string; simular: boolean }) => {
      const { data, error } = await supabase.rpc('os_item_apagar_cancelado', {
        p_item: p.item, p_simular: p.simular, p_via: 'tela',
      });
      if (error) throw error;
      return data as unknown as { gravado: boolean };
    },
    onSuccess: (r) => {
      if (r?.gravado && osId) invalidarDepoisDaPorta(qc, osId);
    },
  });
}

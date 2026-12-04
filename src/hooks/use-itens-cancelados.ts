/**
 * Os itens cancelados a pedido do cliente de uma OS (F3 do item cancelado, 04/12/2026).
 *
 * A linha cancelada SAI de service_order_services/service_order_parts e vai para a vitrine
 * `service_order_itens_cancelados` (F1), com o `created_at` original em `ordem_em`. Quem mostra a OS lê a vitrine
 * também: a linha aparece riscada no lugar e conta no número dos outros serviços (IC-05) — cancelar o 2 não faz o 3
 * virar 2. Só leitura: cancelar e reativar são da porta (F2) e dos botões (F4), que invalidam esta chave.
 *
 * A tela do escritório lê tudo, motivo inclusive (só o papel, o link e o anônimo não veem o motivo — IC-07).
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

export type ItemCancelado = Tables<'service_order_itens_cancelados'>;

/** A chave do cache: quem cancela ou reativa invalida por ela. */
export const chaveDosItensCancelados = (serviceOrderId: string | undefined) => ['itens-cancelados', serviceOrderId] as const;

export function useItensCancelados(serviceOrderId: string | undefined) {
  return useQuery({
    queryKey: chaveDosItensCancelados(serviceOrderId),
    enabled: !!serviceOrderId,
    queryFn: async (): Promise<ItemCancelado[]> => {
      const { data, error } = await supabase
        .from('service_order_itens_cancelados')
        .select('*')
        .eq('service_order_id', serviceOrderId!)
        .order('ordem_em', { ascending: true })
        .order('id', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ItemCancelado[];
    },
  });
}

/** Só os serviços / só as peças, na ordem da vitrine (`ordem_em, id`). */
export const servicosCancelados = (itens: readonly ItemCancelado[] | undefined) => (itens ?? []).filter((i) => i.tipo === 'servico');
export const pecasCanceladas = (itens: readonly ItemCancelado[] | undefined) => (itens ?? []).filter((i) => i.tipo === 'peca');

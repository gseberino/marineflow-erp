/**
 * Os itens cancelados a pedido do cliente de uma OS (F3 do item cancelado, 04/12/2026).
 *
 * A linha cancelada SAI de service_order_services/service_order_parts e vai para a vitrine
 * `service_order_itens_cancelados` (F1), com o `created_at` original em `ordem_em`. Quem mostra a OS lê a vitrine
 * também: a linha aparece riscada no lugar e conta no número dos outros serviços (IC-05) — cancelar o 2 não faz o 3
 * virar 2. Só leitura: cancelar e reativar são da porta (F2) e dos botões (F4), que invalidam esta chave.
 *
 * A tela do escritório lê tudo, motivo inclusive (só o papel, o link e o anônimo não veem o motivo — IC-07).
 * O técnico NÃO (revisão da F3, 04/12): ele lê a OS pelas views sem valor (NOVO-006/008) e, aqui, pede só as colunas
 * sem dinheiro e sem motivo — a mesma regra de cargo de `leDaViewDoTecnico`, um lugar só decide.
 *
 * Falha da leitura (revisão da F3): quem numera NÃO pode seguir sem a vitrine — sem ela o 3 sairia "2" e o cancelado
 * sumiria do papel, em silêncio. Quem usa o hook olha `isError` e mostra `AVISO_FALHA_DOS_CANCELADOS` no lugar de
 * numerar, imprimir ou lançar (como a edge e o PDF, que recusam). Leitura que deu certo e voltou [] não trava nada.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { useOptionalAuth } from '@/hooks/use-auth';
import { leDaViewDoTecnico } from '@/lib/service-orders-source';

export type ItemCancelado = Tables<'service_order_itens_cancelados'>;

/** A chave do cache: quem cancela ou reativa invalida por ela (o prefixo pega as duas leituras, a do técnico e a cheia). */
export const chaveDosItensCancelados = (serviceOrderId: string | undefined) => ['itens-cancelados', serviceOrderId] as const;

/**
 * O que o técnico lê da vitrine: sem preço, desconto, total, motivo nem quem cancelou. Basta para riscar a linha no
 * lugar e dar o número fixo (ordem_em, nome, quantidade, unidade).
 */
export const COLUNAS_DO_CANCELADO_PARA_O_TECNICO =
  'id, service_order_id, tipo, ordem_em, nome, descricao, sku, imagem_url, unidade, quantidade, cancelado_em';

/** As colunas que o cargo lê da vitrine. Cargo desconhecido lê tudo, como em `fonteDeLeituraDaOS`. */
export function colunasDoCanceladoParaCargo(cargo: string | null | undefined): string {
  return leDaViewDoTecnico(cargo) ? COLUNAS_DO_CANCELADO_PARA_O_TECNICO : '*';
}

/** O cargo vê o dinheiro e o motivo do cancelado? (o técnico não — a mesma regra das views dele) */
export function veValoresDoCancelado(cargo: string | null | undefined): boolean {
  return !leDaViewDoTecnico(cargo);
}

/** O aviso no lugar da numeração, da via e do lançamento quando a vitrine não pôde ser lida. */
export const AVISO_FALHA_DOS_CANCELADOS =
  'Não deu para ler os itens cancelados desta OS. Sem eles a numeração dos serviços sairia errada — recarregue a página e tente de novo.';

export function useItensCancelados(serviceOrderId: string | undefined) {
  const cargo = useOptionalAuth()?.user?.role;
  const colunas = colunasDoCanceladoParaCargo(cargo);
  return useQuery({
    queryKey: [...chaveDosItensCancelados(serviceOrderId), colunas === '*' ? 'cheio' : 'tecnico'],
    enabled: !!serviceOrderId,
    queryFn: async (): Promise<ItemCancelado[]> => {
      const { data, error } = await supabase
        .from('service_order_itens_cancelados')
        .select(colunas)
        .eq('service_order_id', serviceOrderId!)
        .order('ordem_em', { ascending: true })
        .order('id', { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as ItemCancelado[];
    },
  });
}

/** Só os serviços / só as peças, na ordem da vitrine (`ordem_em, id`). */
export const servicosCancelados = (itens: readonly ItemCancelado[] | undefined) => (itens ?? []).filter((i) => i.tipo === 'servico');
export const pecasCanceladas = (itens: readonly ItemCancelado[] | undefined) => (itens ?? []).filter((i) => i.tipo === 'peca');

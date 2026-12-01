import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * A alíquota do botão "Aplicar imposto x%" da OS (IMP-4 A, 27/11/2026): a MESMA que a comissão usa
 * (company_fiscal_settings.nfse_total_tax_rate_sn, com app_settings.simples_aliquota de reserva).
 * Vem pela RPC os_aliquota_do_imposto porque o cadastro fiscal só abre para administrador.
 * Nulo = sem alíquota cadastrada (o botão some). Trocar a fonte é mexer só na RPC.
 */
export function useAliquotaDoImposto() {
  return useQuery({
    queryKey: ['os-aliquota-do-imposto'],
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await supabase.rpc('os_aliquota_do_imposto');
      if (error) throw error;
      return data == null ? null : Number(data);
    },
    staleTime: 10 * 60 * 1000,
  });
}

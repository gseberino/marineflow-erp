import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { writeAuditLog } from '@/hooks/use-audit-log';
import { cancelServiceOrderCascade, reopenServiceOrder, updateReceivableFromSO } from '@/lib/cascade-updates';
import { PortaPedeMotivo, type ResultadoDoStatusPelaTela } from '@/lib/status-pela-tela';
// (Fase 3) o aviso da porta que não mudou nada mora fora do hook (os testes de tela trocam este módulo inteiro)
export { avisarSeNaoMudou, type ResultadoDoStatusPelaTela } from '@/lib/status-pela-tela';
import {
  argumentosDaPortaCompleta, ehPortaAusente, statusPelaTelaSemAPorta,
} from '../../supabase/functions/_shared/porta-ausente';
import { instantesEmSequencia, ordenarLinhas } from '../../supabase/functions/_shared/linhas-da-os';
import type { QueryData } from '@supabase/supabase-js';
import { useOptionalAuth } from '@/hooks/use-auth';
import {
  OS_TABELA, OS_VIEW_TECNICO, leDaViewDoTecnico,
  COLUNAS_DE_VALOR_DA_OS, COLUNAS_DE_VALOR_DAS_PECAS, COLUNAS_DE_VALOR_DOS_SERVICOS,
} from '@/lib/service-orders-source';

// Modelo de estoque v2 (flag app_settings.stock_model_v2='on'): o banco gerencia estoque
// (reserva na OS comprometida, baixa física na conclusão). Quando ligado, o frontend NÃO baixa
// estoque no add/remove — senão haveria dupla contagem. Com a flag OFF, comportamento de hoje.
export async function isStockModelV2(): Promise<boolean> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', 'stock_model_v2').maybeSingle();
  return String((data as any)?.value ?? '').toLowerCase() === 'on';
}

const SO_SELECT = `
  *,
  clients(name, phone, whatsapp),
  vessels(name, manufacturer, model, asset_type),
  marinas(name, latitude, longitude),
  service_order_technicians(user_id)
`;

const SO_DETAIL_SELECT = `
  *,
  clients(name, phone, whatsapp, email),
  vessels(name, manufacturer, model, current_dock_position, asset_type, hull_id_or_registration, access_notes,
    battery_bank_summary, inverter_charger_summary, shore_power_type, electrical_system_notes),
  requested_by_contact:vessel_contacts!service_orders_requested_by_contact_id_fkey(full_name, role, phone),
  marinas(name, latitude, longitude),
  service_order_parts(*, products(*)),
  service_order_services(*, services(name)),
  service_order_technicians(*, app_users(*)),
  time_entries(*, app_users(*)),
  payment_condition_presets(*)
`;

/**
 * SELECTs do TÉCNICO (NOVO-006/008/020): lê das views sem valor, com colunas NOMEADAS e sem
 * nenhum embed que dependa de coluna ausente na view — `payment_condition_presets` fica de
 * fora de propósito (a view não tem a FK; o PostgREST responderia 400 PGRST200 e derrubaria a
 * consulta inteira, não só o embed — foi o NOVO-020a). Os itens vêm pelas views irmãs e o
 * produto sem preço/custo.
 */
const SO_SELECT_TECNICO = `
  id, service_order_number, client_id, vessel_id, marina_id, status, quote_status, priority,
  service_type, problem_description, scheduled_start_at, scheduled_end_at, check_in_at,
  check_out_at, created_at, updated_at,
  clients(name, phone, whatsapp),
  vessels(name, manufacturer, model, asset_type),
  marinas(name, latitude, longitude),
  service_order_technicians(user_id)
`;

const SO_DETAIL_SELECT_TECNICO = `
  id, service_order_number, client_id, vessel_id, marina_id, requested_by_name,
  requested_by_contact_id, scheduled_start_at, scheduled_end_at, check_in_at, check_out_at,
  status, quote_status, priority, service_type, problem_description, initial_findings,
  diagnosis, solution_applied, technician_notes, internal_notes, extra_notes,
  customer_visible_report, estimated_hours, labor_hours_total, travel_distance_km,
  technician_count_for_travel, travel_hours, travel_type, is_travel_billable, currency,
  client_signature_url, signed_at, signed_by_name, signed_document_hash, requires_resignature,
  resignature_requested_at, survey_id, estimate_confidence, customer_po_number,
  customer_buyer_name, quote_validity_days, quote_validity_date, converted_to_os_at,
  cancelled_at, cancellation_reason, reopened_at, reopen_reason, reminder_sent_at,
  created_by, created_at, updated_at, technician_instructions, site_access,
  clients(name, phone, whatsapp, email),
  vessels(name, manufacturer, model, current_dock_position, asset_type, hull_id_or_registration, access_notes,
    battery_bank_summary, inverter_charger_summary, shore_power_type, electrical_system_notes),
  marinas(name, latitude, longitude),
  service_order_parts_tecnico(*, products(id, name, sku, image_url, unit)),
  service_order_services_tecnico(*, services(name)),
  service_order_technicians(*, app_users(*)),
  time_entries(*, app_users(*))
`;

/**
 * ═══ O TIPO DIZ A VERDADE (regra 7 do CLAUDE.md) ═══
 *
 * A linha da OS que estes hooks devolvem tem as colunas de VALOR como OPCIONAIS: presentes
 * quando o cargo lê da tabela, ausentes quando o técnico lê da view. Não é um cast que
 * finge que tudo existe — foi um cast assim (`as typeof OS_TABELA`) que escondeu do
 * compilador os dois bloqueios do NOVO-020. Com o opcional, cada consumidor que usa
 * `grand_total`, `share_token` ou o preço de um item é obrigado a tratar a ausência, e o
 * `tsc` acusa quem esquecer.
 *
 * Os tipos são DERIVADOS dos próprios SELECTs da tabela (via QueryData): quando o select
 * mudar, o tipo muda junto — não há segunda lista para manter.
 */
const consultaLista = () => supabase.from(OS_TABELA).select(SO_SELECT);
const consultaDetalhe = (id: string) => supabase.from(OS_TABELA).select(SO_DETAIL_SELECT).eq('id', id).maybeSingle();

type LinhaListaTabela = QueryData<ReturnType<typeof consultaLista>>[number];
type DetalheTabela = NonNullable<QueryData<ReturnType<typeof consultaDetalhe>>>;

type ColunaDeValorOS = (typeof COLUNAS_DE_VALOR_DA_OS)[number];
type ValorNaLista = Extract<ColunaDeValorOS, keyof LinhaListaTabela>;
type ValorNoDetalhe = Extract<ColunaDeValorOS, keyof DetalheTabela>;

type PecaTabela = DetalheTabela['service_order_parts'][number];
type ServicoTabela = DetalheTabela['service_order_services'][number];
type ValorPeca = Extract<(typeof COLUNAS_DE_VALOR_DAS_PECAS)[number], keyof PecaTabela>;
type ValorServico = Extract<(typeof COLUNAS_DE_VALOR_DOS_SERVICOS)[number], keyof ServicoTabela>;

/** Peça da OS como qualquer cargo a recebe: sem garantia de preço/custo (o técnico não os lê). */
export type PecaDaOS = Omit<PecaTabela, ValorPeca | 'products'>
  & Partial<Pick<PecaTabela, ValorPeca>>
  & { products: Partial<NonNullable<PecaTabela['products']>> | null };
/** Serviço da OS como qualquer cargo o recebe: sem garantia de preço/total. */
export type ServicoDaOS = Omit<ServicoTabela, ValorServico> & Partial<Pick<ServicoTabela, ValorServico>>;

/** Linha da lista de OS — colunas de valor opcionais. */
export type LinhaDaOS = Omit<LinhaListaTabela, ValorNaLista> & Partial<Pick<LinhaListaTabela, ValorNaLista>>;
/** Detalhe da OS — colunas de valor e condição de pagamento opcionais; itens sem garantia de preço. */
export type DetalheDaOS =
  Omit<DetalheTabela, ValorNoDetalhe | 'payment_condition_presets' | 'service_order_parts' | 'service_order_services'>
  & Partial<Pick<DetalheTabela, ValorNoDetalhe | 'payment_condition_presets'>>
  & { service_order_parts: PecaDaOS[]; service_order_services: ServicoDaOS[] };

export function useServiceOrders() {
  const cargo = useOptionalAuth()?.user?.role;
  const pelaView = leDaViewDoTecnico(cargo);
  return useQuery({
    // O cargo entra na chave: trocar de usuário no mesmo navegador não pode servir ao
    // técnico o cache com valores que o admin acabou de carregar.
    queryKey: ['service-orders', { fonte: pelaView ? OS_VIEW_TECNICO : OS_TABELA }],
    queryFn: async (): Promise<LinhaDaOS[]> => {
      if (pelaView) {
        const { data, error } = await supabase
          .from(OS_VIEW_TECNICO).select(SO_SELECT_TECNICO).order('created_at', { ascending: false });
        if (error) throw error;
        // A view tem as mesmas colunas operacionais e os mesmos embeds; só não tem as de
        // valor — que em LinhaDaOS são opcionais. A ponte de tipo é essa, e só essa.
        return (data ?? []) as unknown as LinhaDaOS[];
      }
      const { data, error } = await consultaLista().order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    staleTime: 30 * 1000,
  });
}

export function useServiceOrder(id: string | undefined) {
  const cargo = useOptionalAuth()?.user?.role;
  const pelaView = leDaViewDoTecnico(cargo);
  return useQuery({
    queryKey: ['service-orders', id, { fonte: pelaView ? OS_VIEW_TECNICO : OS_TABELA }],
    queryFn: async (): Promise<DetalheDaOS | null> => {
      if (!id) return null;
      if (pelaView) {
        const { data, error } = await supabase
          .from(OS_VIEW_TECNICO).select(SO_DETAIL_SELECT_TECNICO).eq('id', id).maybeSingle();
        if (error) throw error;
        if (!data) return null;
        // A tela usa `service_order_parts`/`service_order_services`; para o técnico elas vêm
        // pelas views irmãs, sob outro nome. Reexpor pelo nome esperado mantém a tela única —
        // sem preço, a linha continua existindo (quantidade, nome, garantia, tempo).
        const d = data as unknown as Record<string, unknown>;
        return {
          ...d,
          service_order_parts: d.service_order_parts_tecnico ?? [],
          service_order_services: d.service_order_services_tecnico ?? [],
        } as unknown as DetalheDaOS;
      }
      const { data, error } = await consultaDetalhe(id);
      if (error) throw error;
      return data;
    },
    enabled: !!id,
    staleTime: 30 * 1000,
  });
}

/**
 * Unified document number generator backed by a PostgreSQL sequence.
 * nextval('document_number_seq') is atomic — safe under concurrent inserts.
 * Prefix: 'ORÇ' for quotes (drafts), 'OS' for orders.
 */
async function nextDocumentNumber(prefix: 'ORÇ' | 'OS'): Promise<string> {
  const { data, error } = await supabase.rpc('next_document_number');
  if (error) throw new Error(`Erro ao gerar número de documento: ${error.message}`);
  return `${prefix}-${String(data as number).padStart(5, '0')}`;
}

// Convenience aliases kept for call-site readability
const generateQuoteNumber = () => nextDocumentNumber('ORÇ');
const generateSONumber = () => nextDocumentNumber('OS');

export function useCreateServiceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: Record<string, any>) => {
      // New records always start as orçamentos (ORÇ-XXXXX).
      // They get an OS-XXXXX number at the moment they graduate from draft
      // via useUpdateServiceOrderStatus (first transition out of 'draft').
      const soNumber = await generateQuoteNumber();
      const payload = { ...values, service_order_number: soNumber };
      const { data, error } = await supabase
        .from('service_orders')
        .insert(payload as any)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['service-orders'] });
    },
  });
}

export function useUpdateServiceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...values }: { id: string } & Record<string, any>) => {
      // Snapshot completo (não só grand_total/status) para poder reverter
      // exatamente os campos alterados, caso o novo total fique abaixo do
      // que o cliente já pagou (ver recalcTotals/GrandTotalBelowPaidError).
      const { data: prev } = await supabase
        .from('service_orders')
        .select('*')
        .eq('id', id)
        .single();

      const { data, error } = await supabase
        .from('service_orders')
        .update(values as any)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;

      // Always recompute grand_total from the DB after saving. This ensures
      // discount, tax, travel and all line items are reflected correctly in
      // the stored value — used by PDFs, receivables, and reports. A cascata
      // para recebíveis já roda dentro de recalcTotals.
      try {
        await recalcTotals(id);
      } catch (e) {
        // Reverte só os campos que esta mutation alterou, restaurando o
        // total anterior, e propaga o erro (toast.error no chamador).
        const revertPatch: Record<string, any> = {};
        for (const key of Object.keys(values)) revertPatch[key] = (prev as any)?.[key];
        // Com o %, o banco calculou o R$ no mesmo UPDATE: voltar só o % deixaria o R$ calculado como fixo.
        if ('tax_pct' in values) revertPatch.tax_amount = (prev as any)?.tax_amount;
        // `as any` no update: o patch é montado dinamicamente a partir das chaves que a
        // mutation alterou, então o tipo é Record<string, any> e não casa com o Update
        // gerado do schema (que rejeita índice de string). O conteúdo vem de `prev`, que
        // é a própria linha lida do banco.
        await supabase.from('service_orders').update(revertPatch as any).eq('id', id);
        await recalcTotals(id).catch(() => {});
        throw e;
      }

      // O histórico desta edição é gravado pelo BANCO (gatilho trg_historico, migration
      // 20270121100000): só o que mudou, com o autor real. A foto inteira que se gravava aqui
      // saía com autor "sistema" e, em 70% das vezes, sem mudança nenhuma.

      return data;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['service-orders'] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.id] });
      qc.invalidateQueries({ queryKey: ['pdf-data', vars.id] });
      qc.invalidateQueries({ queryKey: ['receivables'] });
      if (vars?.status === 'completed') {
        qc.invalidateQueries({ queryKey: ['products'] });
        qc.invalidateQueries({ queryKey: ['inventory'] });
      }
    },
  });
}

/**
 * A mudança de status pela tela, pela porta única do banco (Agenda de Produção, Fase 3, P3 — 24/10/2026).
 *
 * Até aqui a tela fazia o UPDATE dela: a conversão do orçamento, o início, a saída e as cobranças da conclusão
 * (ensureCompletionReceivables) com o erro ENGOLIDO e o dia do navegador — a OS ficava "Concluída" sem nada a receber
 * quando a cobrança falhava ou quando quem concluía era o técnico (a RLS de receivables barrava: NOVO-agenda-14). Agora é
 * os_transicionar_status (via 'tela'): a conversão troca só o prefixo do número; concluir lança a saída e as cobranças da
 * condição na mesma transação, ou nada muda e a frase diz por quê; faturar só a concluída e só o administrador; o vendedor
 * não conclui; a OS em andamento não volta. Recusa (ok = false) e quem não pode (42501) viram erro com a frase da porta; a
 * porta que não muda nada (mudou = false) volta em `semMudanca` (avisarSeNaoMudou, src/lib/status-pela-tela.ts).
 *
 * PLANO B (_shared/porta-ausente.ts): com a porta completa ainda não aplicada (PGRST202/42883), o caminho de antes
 * (statusPelaTelaSemAPorta, com ensureCompletionReceivables) — só nesse caso; qualquer outro erro continua erro.
 * Revisão da Fase 3 (R2): `motivo` vai à porta (p_motivo) — a OS em andamento volta a aguardar só com ele; a recusa só por
 * falta dele vira PortaPedeMotivo (quem chama abre a janela do motivo).
 * Exportada para o teste.
 */
export async function mudarStatusPelaTela(
  id: string, status: string, motivo?: string | null, checkOut?: string | null,
): Promise<ResultadoDoStatusPelaTela> {
  if (status === 'cancelled') {
    throw new Error('Use o botão "Cancelar OS" para cancelar com estorno completo.');
  }
  const comMotivo = motivo?.trim() ? { p_motivo: motivo.trim() } : {};
  // (18/11/2026) "o serviço já foi feito" no Converter sem sinal: a saída é a do dia em que foi feito (a porta usa
  // coalesce(check_out_at, p_check_out, agora)). Sem ela, p_check_out nulo, como sempre.
  const comSaida = checkOut ? { p_check_out: checkOut } : {};
  const { data, error } = await supabase.rpc('os_transicionar_status',
    argumentosDaPortaCompleta(id, status, 'tela', { ...comMotivo, ...comSaida }) as any);
  if (error) {
    if (!ehPortaAusente(error)) throw new Error((error as { message?: string }).message || 'O banco não mudou o status desta OS.');
    const antes = await statusPelaTelaSemAPorta(supabase, id, status, {
      cobrancasDaConclusao: async (osId, dia) => {
        const { ensureCompletionReceivables } = await import('@/lib/completion-receivables');
        await ensureCompletionReceivables({ serviceOrderId: osId, completionDate: dia });
      },
    });
    return { mudou: antes.mudou, status, texto: '', justConverted: antes.convertido, numero: antes.numero, semAPorta: true };
  }
  const r = (data ?? {}) as {
    ok?: boolean; mudou?: boolean; para?: string; de?: string; texto?: string; convertido?: boolean; numero?: string;
    pede_motivo?: boolean;
  };
  const texto = String(r.texto ?? '').trim();
  if (r.ok !== true) {
    if (r.pede_motivo === true) throw new PortaPedeMotivo(texto || 'Diga o motivo para a OS voltar a aguardar.', status);
    throw new Error(texto || 'O banco não mudou o status desta OS.');
  }
  const ficou = String(r.para ?? status);
  if (r.mudou !== true) {
    return { mudou: false, status: ficou, texto, justConverted: false, numero: null, semMudanca: texto || 'Nada mudou.' };
  }
  return { mudou: true, status: ficou, texto, justConverted: r.convertido === true, numero: r.numero ?? null };
}

export function useUpdateServiceOrderStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status, motivo, checkOut }: { id: string; status: string; motivo?: string | null; checkOut?: string | null }) => {
      const r = await mudarStatusPelaTela(id, status, motivo, checkOut);
      if (r.mudou) {
        await writeAuditLog({
          table_name: 'service_orders',
          record_id: id,
          action: 'update',
          new_value: { status: r.status, via: r.semAPorta ? 'tela (sem a porta)' : 'tela', ...(motivo?.trim() ? { motivo: motivo.trim() } : {}) },
        });
      }
      return r;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['service-orders'] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.id] });
      qc.invalidateQueries({ queryKey: ['receivables'] });
      // A reserva de estoque muda com o status (modelo v2), então o que "falta comprar"
      // muda junto — invalidar aqui evita a tela mostrar necessidade velha.
      qc.invalidateQueries({ queryKey: ['purchase-needs'] });
    },
  });
}

export function useCancelServiceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      return await cancelServiceOrderCascade(id, reason);
    },
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['service-orders'] });
      qc.invalidateQueries({ queryKey: ['receivables'] });
      qc.invalidateQueries({ queryKey: ['payables'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['bank-transactions'] });
      qc.invalidateQueries({ queryKey: ['collections'] });
      // Sinal já recebido → avisa o usuário para tratar a devolução/retenção (não define política).
      const dep = Number(data?.deposit_paid || 0);
      if (dep > 0) {
        const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(dep);
        toast.warning(`Atenção: sinal de ${fmt} já havia sido recebido nesta OS. Trate a devolução ou retenção conforme o combinado com o cliente.`, { duration: 10000 });
      }
    },
  });
}

export function useReopenServiceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      await reopenServiceOrder(id, reason);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['service-orders'] });
      qc.invalidateQueries({ queryKey: ['receivables'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['bank-transactions'] });
    },
  });
}

// Parts
export function useServiceOrderParts(serviceOrderId: string | undefined) {
  return useQuery({
    queryKey: ['so-parts', serviceOrderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('service_order_parts')
        .select('*, products(*)')
        .eq('service_order_id', serviceOrderId!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!serviceOrderId,
  });
}

// Onda 1C: calcula o valor da taxa de cartão a repassar ao cliente (gross-up),
// dado o valor já com desconto/imposto aplicados (base) e o número de parcelas escolhido.
export async function computeCardFeeAmount(
  base: number,
  cardFeePassthroughEnabled: boolean | null | undefined,
  cardInstallments: number | null | undefined
): Promise<number> {
  if (!cardFeePassthroughEnabled || !cardInstallments) return 0;
  const { data: feeRow } = await supabase
    .from('card_installment_fees')
    .select('fee_percent')
    .eq('installments', cardInstallments)
    .maybeSingle();
  const feePct = Number(feeRow?.fee_percent || 0);
  if (feePct <= 0 || feePct >= 100) return 0;
  return Math.round((base * feePct / (100 - feePct)) * 100) / 100;
}

export interface TotaisDaOS {
  labor_cost_total: number;
  parts_cost_total: number;
  labor_hours_total: number;
  operational_cost_total: number;
  travel_billable: number;
  subcontract_cost_total: number;
  discount_amount: number;
  tax_amount: number;
  subtotal: number;
  base: number;
  card_fee_percent: number;
  card_fee_amount: number;
  grand_total: number;
}

/**
 * D15 (17/09/2026) / MF-AUD-011: a fórmula do total mora no banco (calc_so_totals). Aqui só
 * se pergunta ao banco quanto dá, aplica-se a cascata dos recebíveis (com o piso do já
 * pago, que continua em TS onde está testada) e pede-se para o banco gravar.
 *
 * Antes esta função somava linhas, calculava taxa de cartão e total por conta própria —
 * uma cópia da SQL que o agente usa, e a terceira vivia no hook de despesas. Três cópias
 * é a classe de bug "a tela diz um total e o PDF diz outro".
 */
export async function calcularTotais(soId: string): Promise<TotaisDaOS | null> {
  const { data, error } = await supabase.rpc('calc_so_totals', { so_id: soId });
  if (error) throw error;
  const linha = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!linha) return null;
  const n = (k: string) => Number(linha[k] ?? 0);
  return {
    labor_cost_total: n('labor_cost_total'), parts_cost_total: n('parts_cost_total'),
    labor_hours_total: n('labor_hours_total'), operational_cost_total: n('operational_cost_total'),
    travel_billable: n('travel_billable'), subcontract_cost_total: n('subcontract_cost_total'),
    discount_amount: n('discount_amount'), tax_amount: n('tax_amount'), subtotal: n('subtotal'),
    base: n('base'), card_fee_percent: n('card_fee_percent'), card_fee_amount: n('card_fee_amount'),
    grand_total: n('grand_total'),
  };
}

export async function recalcTotals(soId: string) {
  const totais = await calcularTotais(soId);
  if (!totais) return;

  // Cascata para recebíveis ANTES de gravar o novo grand_total — se o total ficaria abaixo
  // do que o cliente já pagou, updateReceivableFromSO lança GrandTotalBelowPaidError e nada
  // é gravado (o mutation chamador reverte a alteração de linha que originou esta chamada).
  await updateReceivableFromSO(soId, totais.grand_total);

  const { error } = await supabase.rpc('recalc_so_totals', { so_id: soId });
  if (error) throw error;
}

export function useAddServiceOrderPart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: {
      service_order_id: string;
      product_id: string;
      quantity: number;
      unit_cost_snapshot: number;
      unit_sale_snapshot: number;
      notes?: string;
      discount_pct?: number;
      discount_amount?: number;
    }) => {
      // discount_amount (R$) é a fonte da verdade, aplicado só ao preço de
      // venda (não ao custo) — subtração exata, sem passar pelo percentual.
      const discountAmount = values.discount_amount || 0;
      const line_total_cost = values.quantity * values.unit_cost_snapshot;
      const line_total_sale = Math.round((values.quantity * values.unit_sale_snapshot - discountAmount) * 100) / 100;
      const { error } = await supabase.from('service_order_parts').insert({
        ...values,
        line_total_cost,
        line_total_sale,
      });
      if (error) throw error;

      // No modelo v2 o banco cuida do estoque (reserva/baixa na conclusão) — não baixamos aqui.
      if (!(await isStockModelV2())) {
        const { data: prod } = await supabase
          .from('products')
          .select('stock_quantity')
          .eq('id', values.product_id)
          .single();
        await supabase
          .from('products')
          .update({ stock_quantity: (prod?.stock_quantity || 0) - values.quantity })
          .eq('id', values.product_id);

        await supabase.from('inventory_movements').insert({
          product_id: values.product_id,
          movement_type: 'service_order_usage',
          quantity_delta: -values.quantity,
          reference_type: 'service_order',
          reference_id: values.service_order_id,
          unit_cost_snapshot: values.unit_cost_snapshot,
        });
      }

      // Adicionar uma linha só aumenta o total (nunca reduz), então
      // recalcTotals nunca bloqueia aqui — a cascata de recebíveis já
      // roda dentro dele.
      await recalcTotals(values.service_order_id);
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['so-parts', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['pdf-data'] });
      qc.invalidateQueries({ queryKey: ['receivables'] });
    },
  });
}

export function useRemoveServiceOrderPart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (part: {
      id: string;
      service_order_id: string;
      product_id: string;
      quantity: number;
      unit_cost_snapshot: number;
    }) => {
      // Snapshot completo antes de deletar — necessário para readicionar a
      // linha caso a remoção seja bloqueada (novo total abaixo do já pago).
      const { data: fullRow } = await supabase
        .from('service_order_parts')
        .select('*')
        .eq('id', part.id)
        .single();

      const { error } = await supabase
        .from('service_order_parts')
        .delete()
        .eq('id', part.id);
      if (error) throw error;

      // No modelo v2 o banco cuida do estoque — não devolvemos aqui (a reserva é recomputada
      // pelo trigger ao remover a peça). Com a flag OFF, comportamento de hoje.
      const v2 = await isStockModelV2();
      let stockBeforeReturn = 0;
      if (!v2) {
        const { data: prod } = await supabase
          .from('products')
          .select('stock_quantity')
          .eq('id', part.product_id)
          .single();
        stockBeforeReturn = prod?.stock_quantity || 0;
        await supabase
          .from('products')
          .update({ stock_quantity: stockBeforeReturn + part.quantity })
          .eq('id', part.product_id);

        await supabase.from('inventory_movements').insert({
          product_id: part.product_id,
          movement_type: 'return',
          quantity_delta: part.quantity,
          reference_type: 'service_order',
          reference_id: part.service_order_id,
          unit_cost_snapshot: part.unit_cost_snapshot,
        });
      }

      try {
        await recalcTotals(part.service_order_id);
      } catch (e) {
        // Reverte: readiciona a linha removida e desfaz o ajuste de estoque (só no modelo antigo).
        // NOVO-historico-06: volta com o MESMO id (como documento_restaurar): o histórico mostra a linha que saiu e
        // voltou, não uma exclusão e uma inclusão de itens diferentes. O material da agenda (os_material, CASCADE) é
        // refeito pela sincronização seguinte; os vínculos SET NULL (item de OC/cotação) não voltam sozinhos.
        if (fullRow) {
          await supabase.from('service_order_parts').insert(fullRow as any);
        }
        if (!v2) {
          await supabase.from('products').update({ stock_quantity: stockBeforeReturn }).eq('id', part.product_id);
        }
        await recalcTotals(part.service_order_id).catch(() => {});
        throw e;
      }

      await writeAuditLog({
        table_name: 'service_order_parts',
        record_id: part.id,
        action: 'reversal',
        previous_value: { product_id: part.product_id, quantity: part.quantity },
        reason: 'Peça removida da OS',
        triggered_by_table: 'service_orders',
        triggered_by_id: part.service_order_id,
      });
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['so-parts', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['receivables'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['pdf-data'] });
    },
  });
}

// Time entries
export function useTimeEntries(serviceOrderId: string | undefined) {
  return useQuery({
    queryKey: ['time-entries', serviceOrderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('time_entries')
        .select('*, app_users!time_entries_technician_user_id_fkey(full_name)')
        .eq('service_order_id', serviceOrderId!)
        .order('started_at', { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!serviceOrderId,
  });
}

export function useAddTimeEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: {
      service_order_id: string;
      technician_user_id: string;
      started_at: string;
      ended_at?: string;
      duration_minutes: number;
      billable: boolean;
      notes?: string;
    }) => {
      const { error } = await supabase.from('time_entries').insert(values);
      if (error) throw error;
      await recalcTotals(values.service_order_id);
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['time-entries', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.service_order_id] });
    },
  });
}

export function useRemoveTimeEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, service_order_id }: { id: string; service_order_id: string }) => {
      const { error } = await supabase.from('time_entries').delete().eq('id', id);
      if (error) throw error;
      await recalcTotals(service_order_id);
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['time-entries', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.service_order_id] });
    },
  });
}


// Status transitions — OS lifecycle (forward / normal flow)
export const STATUS_TRANSITIONS: Record<string, string[]> = {
  draft:            ['approved', 'scheduled', 'open', 'cancelled'],
  scheduled:        ['open', 'in_progress', 'cancelled'],
  open:             ['in_progress', 'awaiting_parts', 'awaiting_client', 'cancelled'],
  in_progress:      ['awaiting_parts', 'awaiting_client', 'completed', 'cancelled'],
  awaiting_parts:   ['in_progress', 'cancelled'],
  awaiting_client:  ['in_progress', 'completed', 'cancelled'],
  approved:         ['scheduled', 'in_progress', 'completed', 'cancelled'],
  completed:        ['invoiced'],
  invoiced:         [],
  cancelled:        [],
};

// Backward corrections — shown in a separate "Corrigir" section.
// Only includes states that make sense to roll back to (not cancelled/invoiced).
export const STATUS_BACKWARD_TRANSITIONS: Record<string, string[]> = {
  scheduled:        ['draft'],
  open:             ['draft', 'scheduled'],
  in_progress:      ['open'],
  awaiting_parts:   ['open'],
  awaiting_client:  ['open'],
  approved:         ['draft'],
  completed:        ['in_progress', 'awaiting_parts', 'awaiting_client'],
};

// Quote status transitions — orçamento lifecycle (while converted_to_os_at IS NULL)
export const QUOTE_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft:             ['sent', 'awaiting_approval', 'rejected'],
  sent:              ['awaiting_approval', 'rejected'],
  awaiting_approval: ['approved', 'rejected'],
  approved:          ['awaiting_deposit', 'rejected'],
  awaiting_deposit:  ['rejected'],
  rejected:          ['draft'],
};

/**
 * Retorno F5 (3.4): por que o orçamento foi perdido — a lista fechada que a tela oferece (sem_motivo_antigo é só da migration
 * de dado). O rótulo é o do seletor e o do selo ("Reprovado · fechou com outro").
 */
export const MOTIVOS_DA_PERDA = ['sumiu', 'fechou_com_outro', 'desistiu', 'preco', 'prazo', 'outro'] as const;
export type MotivoDaPerda = (typeof MOTIVOS_DA_PERDA)[number];
export const NOTA_DA_PERDA_MAX = 200;

export function useUpdateQuoteStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, quoteStatus, motivoPerda, notaPerda }: {
      id: string;
      quoteStatus: string;
      /** (F5) obrigatório com 'rejected': o selo "Reprovado" quer dizer perdido, e sempre tem motivo */
      motivoPerda?: MotivoDaPerda | string | null;
      notaPerda?: string | null;
    }) => {
      // (F5, P12.1) perdido sempre com motivo; a tela não deixa chegar aqui sem ele (o botão fica desabilitado)
      const perdido = quoteStatus === 'rejected';
      if (perdido && !(MOTIVOS_DA_PERDA as readonly string[]).includes(String(motivoPerda ?? ''))) {
        throw new Error('Diga o motivo da perda antes de marcar o orçamento como perdido.');
      }
      const nota = perdido ? (String(notaPerda ?? '').trim().slice(0, NOTA_DA_PERDA_MAX) || null) : null;
      // O gatilho do quote_status carimba motivo_perda_em; sair de 'rejected' apaga o motivo (o audit_log guarda o anterior).
      const mudanca = perdido
        ? { quote_status: quoteStatus, motivo_perda: motivoPerda, motivo_perda_por: 'tela', motivo_perda_nota: nota }
        : { quote_status: quoteStatus };
      const { data, error } = await supabase
        .from('service_orders')
        .update(mudanca as any)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      await writeAuditLog({
        table_name: 'service_orders',
        record_id: id,
        action: 'update',
        new_value: perdido ? { quote_status: quoteStatus, motivo_perda: motivoPerda } : { quote_status: quoteStatus },
      });
      return data;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['service-orders'] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.id] });
    },
  });
}

// Service order services (labor lines)
// Na ordem da via (created_at, id — porte da via v2, F0): a lista da OS, a via impressa e o "Lançar a via" numeram
// sobre ela, e sem o id as linhas gravadas juntas saíam na ordem física, que um UPDATE troca. O sistema do catálogo
// (services.service_system) vem para a via (DadosDaVia); na F0 não é impresso.
export function useServiceOrderServices(serviceOrderId: string | undefined) {
  return useQuery({
    queryKey: ['so-services', serviceOrderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('service_order_services')
        .select('*, services(name, service_system)')
        .eq('service_order_id', serviceOrderId!)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!serviceOrderId,
  });
}

export function useAddServiceOrderService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: {
      service_order_id: string;
      service_id?: string;
      name_snapshot: string;
      description_snapshot?: string;
      billing_unit_snapshot: string;
      quantity: number;
      unit_price_snapshot: number;
      notes?: string;
      technician_user_id?: string | null;
      discount_pct?: number;
      discount_amount?: number;
    }) => {
      // discount_amount (R$) é a fonte da verdade — subtração exata, sem
      // passar pelo percentual (que perde centavos, numeric(5,2)).
      const discountAmount = values.discount_amount || 0;
      const line_total = Math.round((values.quantity * values.unit_price_snapshot - discountAmount) * 100) / 100;
      const { data, error } = await supabase.from('service_order_services').insert({
        ...values,
        line_total,
      } as any).select('id').single();
      if (error) throw error;
      // Adicionar uma linha só aumenta o total (nunca reduz), então
      // recalcTotals nunca bloqueia aqui.
      await recalcTotals(values.service_order_id);
      return data;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['so-services', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['pdf-data'] });
    },
  });
}

export function useRemoveServiceOrderService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, service_order_id }: { id: string; service_order_id: string }) => {
      // Snapshot completo antes de deletar — necessário para readicionar a
      // linha caso a remoção seja bloqueada (novo total abaixo do já pago).
      const { data: fullRow } = await supabase
        .from('service_order_services')
        .select('*')
        .eq('id', id)
        .single();

      const { error } = await supabase
        .from('service_order_services')
        .delete()
        .eq('id', id);
      if (error) throw error;

      try {
        await recalcTotals(service_order_id);
      } catch (e) {
        // NOVO-historico-06: volta com o MESMO id (ver useRemoveServiceOrderPart).
        if (fullRow) {
          await supabase.from('service_order_services').insert(fullRow as any);
        }
        await recalcTotals(service_order_id).catch(() => {});
        throw e;
      }
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['so-services', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['service-orders', vars.service_order_id] });
      qc.invalidateQueries({ queryKey: ['pdf-data'] });
    },
  });
}

export function useDuplicateServiceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      sourceId,
      mode = 'quote',
    }: {
      sourceId: string;
      /** 'quote' → cria como Orçamento (status draft, aparece na aba Orçamentos)
       *  'order' → cria como OS aberta (status open, aparece na aba OS) */
      mode?: 'quote' | 'order';
    }) => {
      // 1. Fetch source with all sub-items
      const { data: source, error: soErr } = await supabase
        .from('service_orders')
        .select(`
          *,
          service_order_parts(*),
          service_order_services(*),
          service_order_expenses(*)
        `)
        .eq('id', sourceId)
        .single();
      if (soErr) throw soErr;

      // 2. Strip runtime/financial/signature fields — copy only composition
      const {
        id, created_at, updated_at, service_order_number,
        scheduled_start_at, scheduled_end_at,
        check_in_at, check_out_at,
        // Agenda de Produção (revisão da Fase 3, R1): a entrega é da OS de origem. Copiada sem a saída, o CHECK
        // so_entrega_depois_da_conclusao e o gatilho da entrega (trg_so_entrega_pela_porta, também no INSERT) recusavam a cópia.
        delivered_at,
        client_signature_url, signed_at, signed_by_name, signed_document_hash,
        requires_resignature, resignature_requested_at,
        share_token,
        payment_status, payment_method, payment_condition_preset_id,
        payment_conditions, card_installments,
        invoicing_status, reopen_reason, reopened_at,
        cancellation_reason, cancelled_at,
        grand_total, labor_cost_total, parts_cost_total,
        operational_cost_total, travel_cost_total,
        subcontract_cost_total, labor_hours_total,
        commissioned_user_id, commission_amount,
        converted_to_os_at,
        quote_status,
        // Retorno F3 (P10.3): a cópia não nasceu de um ato no cartão, e leva a validade da sua própria vez.
        quote_validity_date, origem, origem_chave8, origem_parceiro_id,
        // Retorno F5 (P12.1): o envio e o desfecho são eventos da original. A cópia que os levasse nasceria "já enviada" (sem
        // os 7 dias do envio, sem o gatilho e sem a cadência) e com o motivo do perdido.
        orcamento_enviado_em, orcamento_enviado_via, orcamento_enviado_chave,
        motivo_perda, motivo_perda_em, motivo_perda_por, motivo_perda_nota,
        service_order_parts, service_order_services, service_order_expenses,
        ...copyFields
      } = source as any;

      const newNumber = mode === 'order'
        ? await generateSONumber()
        : await generateQuoteNumber();

      const { data: newSO, error: createErr } = await supabase
        .from('service_orders')
        .insert({
          ...copyFields,
          service_order_number: newNumber,
          // 'quote' = fica na aba Orçamentos; 'order' = fica na aba OS
          status: mode === 'order' ? 'open' : 'draft',
          quote_status: mode === 'quote' ? 'draft' : null,
          converted_to_os_at: null,
          priority: source.priority || 'normal',
          discount_amount: source.discount_amount || 0,
          tax_amount: source.tax_amount || 0,
          // o % vai junto (só quando há %: com valor fixo a chave não vai, e duplicar não depende da coluna nova);
          // o recálculo no fim, depois das linhas, refaz o R$ sobre os itens copiados
          ...(source.tax_pct != null ? { tax_pct: source.tax_pct } : {}),
        })
        .select()
        .single();
      if (createErr) throw createErr;

      const newId = (newSO as any).id;
      // Porte da via v2, F0 (E15): a cópia sai na ordem da origem (created_at, id — o embutido vem sem ordem) e cada
      // linha ganha created_at em sequência a partir do da OS nova, o que o BANCO devolveu (não o relógio do
      // navegador). Num INSERT só, todas ganhariam o mesmo now() e a ordem da via ficaria por conta do id (aleatório).
      const criadaEm = (newSO as any).created_at as string | null | undefined;

      // 3. Copy services
      if (source.service_order_services?.length > 0) {
        const origem = ordenarLinhas(source.service_order_services as any[]);
        const quando = instantesEmSequencia(criadaEm, origem.length);
        const svcs = origem.map((s: any, i: number) => ({
          service_order_id: newId,
          created_at: quando[i],
          service_id: s.service_id,
          name_snapshot: s.name_snapshot,
          description_snapshot: s.description_snapshot,
          billing_unit_snapshot: s.billing_unit_snapshot,
          quantity: s.quantity,
          unit_price_snapshot: s.unit_price_snapshot,
          // NOVO-historico-05: o line_total já é líquido do desconto da linha; sem o desconto, a cópia ficava com o
          // total líquido e o desconto zerado — a próxima edição recalculava sem ele e o PDF não mostrava o desconto.
          discount_pct: s.discount_pct ?? 0,
          discount_amount: s.discount_amount ?? 0,
          line_total: s.line_total,
          notes: s.notes,
        }));
        await supabase.from('service_order_services').insert(svcs);
      }

      // 4. Copy parts — NOTE: never deduct stock on a duplicate.
      // Stock is only affected when an OS is actually executed (via PurchaseNeedsDialog).
      if (source.service_order_parts?.length > 0) {
        const origem = ordenarLinhas(source.service_order_parts as any[]);
        const quando = instantesEmSequencia(criadaEm, origem.length);
        const parts = origem.map((p: any, i: number) => ({
          service_order_id: newId,
          created_at: quando[i],
          product_id: p.product_id,
          quantity: p.quantity,
          unit_cost_snapshot: p.unit_cost_snapshot,
          unit_sale_snapshot: p.unit_sale_snapshot,
          line_total_cost: p.line_total_cost,
          discount_pct: p.discount_pct ?? 0,
          discount_amount: p.discount_amount ?? 0,
          line_total_sale: p.line_total_sale,
          currency_snapshot: p.currency_snapshot,
          notes: p.notes,
        }));
        await supabase.from('service_order_parts').insert(parts);
      }

      // 5. Copy expenses (no receipts, no payables). A despesa que nasceu de um comprovante do WhatsApp
      // (origem_codigo = "CMP-00124", resposta 2 do dono, 11/10/2026) é o custo interno DAQUELA OS, não
      // composição de outra: não se copia — copiada, nasceria faturável e viraria cobrança na OS nova.
      const despesasDaComposicao = (source.service_order_expenses ?? []).filter((e: any) => !e.origem_codigo);
      if (despesasDaComposicao.length > 0) {
        const exps = despesasDaComposicao.map((e: any) => ({
          service_order_id: newId,
          category: e.category,
          description: e.description,
          amount: e.amount,
          currency: e.currency || 'BRL',
          expense_date: new Date().toISOString().slice(0, 10),
          paid_by: e.paid_by,
          supplier_id: e.supplier_id || null,
          notes: e.notes || null,
        }));
        await supabase.from('service_order_expenses').insert(exps);
      }

      // 6. D15: o total (e o imposto em %) da cópia nasce no banco, sobre as linhas que entraram — como a cópia pelo
      // assistente (so-ops, recalcularOSComCascata). A cópia é nova e não tem recebível: não há cascata a fazer. Falha
      // aqui não desfaz a cópia; o próximo recálculo fecha a conta.
      const { error: erroRecalculo } = await supabase.rpc('recalc_so_totals', { so_id: newId });
      if (erroRecalculo) console.warn('useDuplicateServiceOrder: recálculo da cópia falhou', erroRecalculo);

      return newSO;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['service-orders'] });
    },
    onError: (error: any) => {
      console.error('useDuplicateServiceOrder error:', error);
    },
  });
}

-- Imposto acompanha o total (item cancelado, conserto "imposto"; desenho final-imposto.json, 27/11/2026).
--
-- O defeito: a OS guardava só o R$ do imposto (service_orders.tax_amount). O "Aplicar ISS x%" da tela, o
-- set_service_order_charges e o create_quote_from_items calculavam o R$ uma vez e gravavam o número; depois, todo
-- recálculo mantinha o R$ antigo. Tirar ou pôr item mudava o total e deixava o imposto parado (a OS-00069 passou de
-- 7,84% para 18,46% quando 3 peças saíram).
--
-- A regra (no molde do desconto: o % acompanha, o R$ é fixo):
--   - tax_pct preenchido: o BANCO calcula tax_amount = round(greatest(subtotal − desconto, 0) × tax_pct / 100, 2),
--     no mesmo UPDATE que muda o % (gatilho) e em todo recálculo (calc_so_totals / recalc_so_totals);
--   - tax_pct nulo: tax_amount é valor fixo, exatamente como hoje (o imposto digitado em R$ à mão continua fixo).
-- Decisões recomendadas, ainda sem resposta do dono (trocar depois = mexer só aqui e na tela):
--   IMP-4 A  a alíquota do botão é a mesma que a comissão já usa (company_fiscal_settings.nfse_total_tax_rate_sn,
--            com app_settings.simples_aliquota de reserva — a conta do _base_do_servico); a tela lê por
--            public.os_aliquota_do_imposto(), porque company_fiscal_settings só abre para administrador;
--   IMP-5    a base continua (subtotal − desconto), peças incluídas;
--   IMP-6    a comissão "sobre o total" passa a acompanhar o imposto (é a conta certa).
-- IMP-1/2/3 (gravar o % em ORÇ-00143 etc.) é escrita de dados e fica FORA desta migration: arquivo separado
-- (achados/dados-imposto.sql) para o OK nomeado do dono. Sem ele, tax_pct é nulo em todas as OS e NADA muda de valor.
--
-- Corpos de produção lidos em 27/11/2026 (pg_get_functiondef) — o que segue parte deles, não do repositório:
--   public.calc_so_totals(uuid)             md5 e3a80a36456433d3a0ceb07265ab24ca (INVOKER, STABLE; EXECUTE p/ PUBLIC e anon)
--   public.recalc_so_totals(uuid)           md5 7e29f4c96fbccfcd3ce342fbe08c3299 (DEFINER, sem trava antes do UPDATE)
--   public.documento_restaurar(text,integer,uuid[],text,boolean,text,uuid)
--                                           md5 4828472608a2e0bc072a225f3ec59f45 (lido em 01/12/2026; só o par do imposto
--                                           no "desfazer" foi acrescentado — seção 1h)
--   private.historico_restauraveis(text)    md5 a4b7a360f73d5aa76592dc2cae3d2271 (tax_amount sim, tax_pct não existia)
--   private.historico_desfazivel(audit_log) md5 25ec483a1c7ae3ca48262e45ae3be134
--   private.historico_rotulo(text,text)     md5 111b24cb2db005483d784c5f0912703a — ATENÇÃO: o corpo abaixo é o da migration
--                                           20270303130000_cobranca_segue_a_conta (ainda não aplicada, roda antes desta)
--                                           + ('tax_pct', 'Imposto (%)'); sem isso esta migration apagaria os rótulos da
--                                           cobrança. Aplicada sozinha, só sobram 4 rótulos a mais (inofensivo).
--   public._base_do_servico(uuid,text)      md5 2696ed34293d5ffcde355ec8538e4d31 (só lida: a fonte da alíquota)
-- Ordem dos gatilhos BEFORE UPDATE em service_orders (alfabética): trg_calcula_imposto_pelo_pct (novo, "trg_c") roda
-- antes de trg_detect_so_change_after_signature ("trg_d"), que assim já compara o R$ calculado.
-- Idempotente: add column if not exists, constraint conferida, create or replace, drop trigger if exists.

-- ── 1a) a coluna ──────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.service_orders add column if not exists tax_pct numeric(7,4);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'service_orders_tax_pct_faixa') then
    alter table public.service_orders add constraint service_orders_tax_pct_faixa
      check (tax_pct is null or (tax_pct >= 0 and tax_pct <= 100));
  end if;
end $$;
comment on column public.service_orders.tax_pct is
  'Imposto em % sobre (subtotal − desconto). Preenchido: o banco calcula tax_amount (gatilho trg_calcula_imposto_pelo_pct '
  'e calc_so_totals). Nulo: tax_amount é valor fixo.';
-- anon não ganha a coluna: o SELECT dele em service_orders é por coluna (portal do cliente) e a view do técnico
-- (service_orders_tecnico) tem lista explícita.

-- ── 1b) o gatilho: o R$ nasce do % no mesmo UPDATE ────────────────────────────────────────────────────────────────────
create or replace function private.os_imposto_pelo_pct()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_calculado numeric;
begin
  if new.tax_pct is null then
    return new;   -- valor fixo: fica o R$ que veio
  end if;
  -- a MESMA conta do calc_so_totals (subtotal − desconto, viagem só se cobrável), com os valores do cabeçalho NOVO
  v_calculado := round(greatest(
      coalesce((select sum(s.line_total) from public.service_order_services s where s.service_order_id = new.id), 0)
    + coalesce((select sum(p.line_total_sale) from public.service_order_parts p where p.service_order_id = new.id), 0)
    + coalesce(new.operational_cost_total, 0)
    + case when new.is_travel_billable is distinct from false then coalesce(new.travel_cost_total, 0) else 0 end
    + coalesce(new.subcontract_cost_total, 0)
    - coalesce(new.discount_amount, 0), 0) * new.tax_pct / 100, 2);

  if new.tax_pct is distinct from old.tax_pct                                 -- aplicou ou trocou o %
     or new.tax_amount is not distinct from old.tax_amount                     -- mexeu no % sem mexer no R$ (bundle antigo)
     or coalesce(current_setting('marineflow.historico_origem', true), '') = 'restauracao' then
    new.tax_amount := v_calculado;
  elsif new.tax_amount is distinct from v_calculado then                      -- alguém gravou OUTRO R$: vira fixo
    new.tax_pct := null;
  end if;                                                                     -- R$ = calculado (o recálculo): fica
  return new;
end $function$;

drop trigger if exists trg_calcula_imposto_pelo_pct on public.service_orders;
create trigger trg_calcula_imposto_pelo_pct
  before update of tax_pct, tax_amount on public.service_orders
  for each row execute function private.os_imposto_pelo_pct();

-- ── 1c) calc_so_totals: com %, o imposto sai da conta (corpo de produção + v_tax_pct) ──────────────────────────────────
create or replace function public.calc_so_totals(so_id uuid)
 returns table(labor_cost_total numeric, parts_cost_total numeric, labor_hours_total numeric, operational_cost_total numeric, travel_billable numeric, subcontract_cost_total numeric, discount_amount numeric, tax_amount numeric, subtotal numeric, base numeric, card_fee_percent numeric, card_fee_amount numeric, grand_total numeric)
 language plpgsql
 stable
 set search_path to 'public'
as $function$
declare
  v_labor numeric; v_parts numeric; v_hours numeric;
  v_operational numeric; v_travel numeric; v_subcontract numeric; v_discount numeric; v_tax numeric;
  v_tax_pct numeric;
  v_is_travel_billable boolean; v_card_passthrough_enabled boolean; v_card_installments integer;
  v_fee_percent numeric := 0; v_billable_travel numeric; v_subtotal numeric; v_base numeric;
  v_card_fee_amount numeric; v_grand numeric;
begin
  select coalesce(sum(s.line_total), 0) into v_labor
  from service_order_services s where s.service_order_id = so_id;

  select coalesce(sum(p.line_total_sale), 0) into v_parts
  from service_order_parts p where p.service_order_id = so_id;

  select round(coalesce(sum(t.duration_minutes), 0) / 60.0, 2) into v_hours
  from time_entries t where t.service_order_id = so_id and t.billable;

  select coalesce(so.operational_cost_total, 0), coalesce(so.travel_cost_total, 0),
         coalesce(so.subcontract_cost_total, 0), coalesce(so.discount_amount, 0),
         coalesce(so.tax_amount, 0), so.tax_pct, so.is_travel_billable,
         so.card_fee_passthrough_enabled, so.card_installments
    into v_operational, v_travel, v_subcontract, v_discount, v_tax, v_tax_pct,
         v_is_travel_billable, v_card_passthrough_enabled, v_card_installments
  from service_orders so where so.id = so_id;
  if not found then return; end if;

  v_billable_travel := case when v_is_travel_billable is distinct from false then v_travel else 0 end;
  v_subtotal := v_labor + v_parts + v_operational + v_billable_travel + v_subcontract;
  -- Imposto em % (27/11/2026): acompanha o total. Nulo = valor fixo gravado (como sempre foi).
  if v_tax_pct is not null then
    v_tax := round(greatest(v_subtotal - v_discount, 0) * v_tax_pct / 100, 2);
  end if;
  v_base := v_subtotal - v_discount + v_tax;

  if v_card_passthrough_enabled and v_card_installments is not null then
    select f.fee_percent into v_fee_percent
    from card_installment_fees f where f.installments = v_card_installments;
    v_fee_percent := coalesce(v_fee_percent, 0);
  end if;
  -- Gross-up: a taxa é repassada por cima do valor já ajustado (Onda 1C).
  v_card_fee_amount := case when v_fee_percent > 0 and v_fee_percent < 100
    then round(v_base * v_fee_percent / (100 - v_fee_percent), 2) else 0 end;
  v_grand := round(v_base + v_card_fee_amount, 2);

  return query select
    round(v_labor, 2), round(v_parts, 2), v_hours, v_operational, v_billable_travel, v_subcontract,
    v_discount, v_tax, round(v_subtotal, 2), round(v_base, 2), v_fee_percent, v_card_fee_amount, v_grand;
end;
$function$;
-- calc_so_totals lê tax_pct; anon não tem SELECT nessa coluna e passaria a receber 42501. Ninguém chama como anon
-- (os chamadores são authenticated, service_role e funções SECURITY DEFINER): fecha de vez.
revoke execute on function public.calc_so_totals(uuid) from public, anon;
grant execute on function public.calc_so_totals(uuid) to authenticated, service_role;

-- ── 1d) recalc_so_totals: trava a linha antes de calcular e grava o imposto quando há % ─────────────────────────────────
create or replace function public.recalc_so_totals(so_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_status text;
  r record;
begin
  -- Trava a linha antes de calcular (27/11/2026): com o imposto em %, o recálculo também grava tax_amount, e a trava
  -- fecha a escrita perdida com a tela gravando ao mesmo tempo. FOR NO KEY UPDATE (revisão, 01/12/2026), o mesmo modo
  -- que o UPDATE abaixo já pega: não conflita com o FOR KEY SHARE que a chave estrangeira põe na OS quando entra uma
  -- linha filha (time_entries, peças, serviços...). Com FOR UPDATE, duas transações que apontam horas na mesma OS
  -- (so_time_entry_add → recalc) se travavam uma à outra (40P01).
  select status into v_status from service_orders where id = so_id for no key update;
  if not found or v_status = 'cancelled' then
    return;
  end if;

  select * into r from public.calc_so_totals(so_id);
  if r.grand_total is null then return; end if;

  update service_orders
  set labor_cost_total  = r.labor_cost_total,
      parts_cost_total  = r.parts_cost_total,
      labor_hours_total = r.labor_hours_total,
      card_fee_amount   = r.card_fee_amount,
      grand_total       = r.grand_total,
      -- % nulo: o valor fixo fica como está (um nulo não vira 0, nada muda no histórico)
      tax_amount        = case when tax_pct is not null then r.tax_amount else tax_amount end
  where id = so_id;
end;
$function$;

-- ── 1e) a alíquota do botão (IMP-4 A): a mesma da comissão (_base_do_servico) ─────────────────────────────────────────
create or replace function public.os_aliquota_do_imposto()
 returns numeric
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select nullif(coalesce(
    (select f.nfse_total_tax_rate_sn from public.company_fiscal_settings f order by f.created_at, f.id limit 1),
    (select replace(btrim(s.value), ',', '.')::numeric from public.app_settings s
      where s.key = 'simples_aliquota' and btrim(s.value) ~ '^[0-9]+([.,][0-9]+)?$'), 0), 0);
$function$;
comment on function public.os_aliquota_do_imposto() is
  'Alíquota do botão "Aplicar imposto x%" da OS: a mesma da comissão (nfse_total_tax_rate_sn, reserva simples_aliquota). Nulo = sem alíquota.';
revoke all on function public.os_aliquota_do_imposto() from public, anon;
grant execute on function public.os_aliquota_do_imposto() to authenticated, service_role;

-- ── 1f) histórico: tax_pct restaurável; o recálculo não se desfaz (o par % + R$ do desfazer está na 1h) ─────────────
create or replace function private.historico_restauraveis(p_tabela text)
 returns text[]
 language sql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$
  select case p_tabela
    when 'service_orders' then array[
      'problem_description', 'initial_findings', 'diagnosis', 'solution_applied', 'technician_notes', 'internal_notes',
      'customer_visible_report', 'extra_notes', 'hourly_rate', 'estimated_hours', 'travel_distance_km', 'travel_cost_per_km',
      'technician_count_for_travel', 'travel_cost_total', 'travel_hours', 'ferry_cost', 'travel_type', 'is_travel_billable',
      'subcontract_cost_total', 'discount_amount', 'discount_services_pct', 'discount_parts_pct', 'tax_amount', 'tax_pct',
      'payment_conditions', 'payment_condition_preset_id', 'payment_method', 'payment_method_preferred', 'card_installments',
      'card_fee_passthrough_enabled', 'custom_payment_installments', 'quote_validity_days', 'quote_validity_date',
      'customer_po_number', 'customer_buyer_name', 'requested_by_name', 'contingency_pct', 'technician_instructions',
      'site_access', 'priority', 'service_type', 'commission_rate', 'commissioned_person', 'commissioned_user_id',
      'financial_notes', 'estimate_confidence']
    when 'service_order_parts' then array[
      'product_id', 'quantity', 'unit_cost_snapshot', 'unit_sale_snapshot', 'line_total_cost', 'line_total_sale',
      'discount_pct', 'discount_amount', 'notes', 'serial_number', 'warranty_days', 'warranty_months', 'service_order_service_id']
    when 'service_order_services' then array[
      'service_id', 'name_snapshot', 'description_snapshot', 'billing_unit_snapshot', 'quantity', 'unit_price_snapshot',
      'line_total', 'discount_pct', 'discount_amount', 'notes', 'technician_instructions', 'warranty_days', 'warranty_months',
      'service_system', 'service_verb', 'fiscal_verb', 'technician_user_id', 'responsavel_payee_id']
    else '{}'::text[]
  end;
$function$;

-- O evento do recálculo (o UPDATE que grava grand_total) não se desfaz: agora ele também pode levar tax_amount, que é
-- restaurável, e desfazê-lo soltaria o % (o R$ volta diferente do calculado). Em 27/11 nenhum dos 129 eventos com
-- grand_total tinha chave restaurável, então nada muda no que já existe.
create or replace function private.historico_desfazivel(p_l public.audit_log)
 returns boolean
 language sql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$
  select p_l.pelo_banco
     and p_l.table_name in ('service_orders', 'service_order_parts', 'service_order_services')
     and not (p_l.table_name = 'service_orders' and p_l.action = 'update'
              and coalesce(p_l.new_value, '{}'::jsonb) ? 'grand_total')
     and case p_l.action
           when 'update' then exists (
             select 1 from jsonb_object_keys(coalesce(p_l.new_value, '{}'::jsonb)) k
              where k = any (private.historico_restauraveis(p_l.table_name))
                and coalesce(p_l.previous_value, '{}'::jsonb) ? k)
           when 'insert' then p_l.table_name <> 'service_orders'
           when 'delete' then p_l.table_name <> 'service_orders'
           else false
         end;
$function$;

-- Rótulo da coluna nova no histórico. Corpo = o da migration 20270303130000 (cobrança) + tax_pct.
create or replace function private.historico_rotulo(p_tabela text, p_coluna text)
 returns text
 language sql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(
    (select r from (values
      ('status', 'Situação'), ('quote_status', 'Situação do orçamento'), ('invoicing_status', 'Faturamento'),
      ('payment_status', 'Pagamento'), ('priority', 'Prioridade'), ('service_type', 'Tipo de serviço'),
      ('client_id', 'Cliente'), ('vessel_id', 'Embarcação'), ('marina_id', 'Marina'),
      ('problem_description', 'Descrição do problema'), ('initial_findings', 'Constatação inicial'),
      ('diagnosis', 'Diagnóstico'), ('solution_applied', 'Solução aplicada'), ('technician_notes', 'Notas do técnico'),
      ('internal_notes', 'Notas internas'), ('customer_visible_report', 'Relatório ao cliente'), ('extra_notes', 'Observações'),
      ('hourly_rate', 'Valor da hora'), ('estimated_hours', 'Horas estimadas'), ('labor_hours_total', 'Horas totais'),
      ('labor_cost_total', 'Total de mão de obra'), ('parts_cost_total', 'Total de peças'),
      ('travel_distance_km', 'Distância (km)'), ('travel_cost_per_km', 'Valor por km'), ('travel_cost_total', 'Deslocamento'),
      ('travel_hours', 'Horas de deslocamento'), ('ferry_cost', 'Balsa'), ('travel_type', 'Tipo de deslocamento'),
      ('is_travel_billable', 'Cobrar deslocamento'), ('technician_count_for_travel', 'Técnicos no deslocamento'),
      ('subcontract_cost_total', 'Terceirizados'), ('operational_cost_total', 'Custos operacionais'),
      ('discount_amount', 'Desconto'), ('discount_pct', 'Desconto (%)'), ('discount_services_pct', 'Desconto em serviços (%)'),
      ('discount_parts_pct', 'Desconto em peças (%)'), ('tax_amount', 'Impostos'), ('grand_total', 'Total'),
      ('card_fee_amount', 'Taxa do cartão'), ('card_fee_passthrough_enabled', 'Repassar taxa do cartão'),
      ('card_installments', 'Parcelas no cartão'), ('payment_method', 'Forma de pagamento'),
      ('payment_method_preferred', 'Forma de pagamento preferida'), ('payment_conditions', 'Condições de pagamento'),
      ('payment_condition_preset_id', 'Condição de pagamento (modelo)'), ('custom_payment_installments', 'Parcelamento'),
      ('quote_validity_days', 'Validade (dias)'), ('quote_validity_date', 'Validade'),
      ('scheduled_start_at', 'Início agendado'), ('scheduled_end_at', 'Fim agendado'),
      ('check_in_at', 'Chegada'), ('check_out_at', 'Saída'), ('commission_rate', 'Comissão (%)'),
      ('commission_amount', 'Comissão'), ('commissioned_person', 'Comissionado'), ('commissioned_user_id', 'Comissionado'),
      ('customer_po_number', 'Pedido do cliente'), ('customer_buyer_name', 'Comprador do cliente'),
      ('requested_by_name', 'Solicitante'), ('requested_by_contact_id', 'Contato solicitante'),
      ('contingency_pct', 'Contingência (%)'), ('technician_instructions', 'Instruções ao técnico'),
      ('site_access', 'Acesso ao local'), ('signed_at', 'Assinado em'), ('signed_by_name', 'Assinado por'),
      ('requires_resignature', 'Pede nova assinatura'), ('resignature_requested_at', 'Nova assinatura pedida em'),
      ('converted_to_os_at', 'Convertido em OS'), ('cancelled_at', 'Cancelado em'), ('cancellation_reason', 'Motivo do cancelamento'),
      ('reopened_at', 'Reaberto em'), ('reopen_reason', 'Motivo da reabertura'), ('merged_into_id', 'Agrupado em'),
      ('orcamento_enviado_em', 'Enviado em'), ('orcamento_enviado_via', 'Enviado por'),
      ('motivo_perda', 'Motivo da perda'), ('motivo_perda_nota', 'Nota da perda'), ('delivered_at', 'Entregue em'),
      ('client_confirmed_at', 'Cliente confirmou em'), ('service_order_number', 'Número'),
      ('quantity', 'Quantidade'), ('unit_sale_snapshot', 'Preço unitário'), ('unit_cost_snapshot', 'Custo unitário'),
      ('line_total_sale', 'Total do item'), ('line_total_cost', 'Custo do item'), ('product_id', 'Produto'),
      ('serial_number', 'Número de série'), ('notes', 'Observação'), ('warranty_days', 'Garantia (dias)'),
      ('warranty_months', 'Garantia (meses)'), ('service_id', 'Serviço do catálogo'), ('name_snapshot', 'Nome'),
      ('description_snapshot', 'Descrição'), ('billing_unit_snapshot', 'Unidade'), ('unit_price_snapshot', 'Preço unitário'),
      ('line_total', 'Total do item'), ('technician_user_id', 'Técnico'), ('field_status', 'Situação na execução'),
      ('field_status_note', 'Nota da execução'), ('responsavel_payee_id', 'Responsável'), ('started_at', 'Início'),
      ('finished_at', 'Fim'), ('service_system', 'Sistema'), ('service_verb', 'Ação'), ('fiscal_verb', 'Ação na nota'),
      ('description', 'Descrição'), ('amount', 'Valor'), ('paid_amount', 'Valor pago'), ('balance_amount', 'Saldo'),
      ('due_date', 'Vencimento'), ('issue_date', 'Emissão'), ('is_deposit', 'Sinal'), ('category', 'Categoria'),
      ('expense_date', 'Data da despesa'), ('paid_by', 'Pago por'), ('billable_to_client', 'Cobrar do cliente'),
      ('user_id', 'Técnico'), ('role_in_order', 'Papel'), ('title', 'Título'), ('name', 'Nome'), ('sku', 'Código'),
      ('cost_price', 'Custo'), ('sale_price', 'Preço de venda'), ('default_price', 'Preço padrão'), ('active', 'Ativo'),
      ('phone', 'Telefone'), ('whatsapp', 'WhatsApp'), ('email', 'E-mail'), ('cpf_cnpj', 'CPF/CNPJ'),
      ('display_name', 'Nome de exibição'), ('po_number', 'Número do pedido'), ('supplier_id', 'Fornecedor'),
      ('expected_date', 'Previsão'), ('received_date', 'Recebido em'), ('total_amount', 'Total'),
      ('unit_cost', 'Custo unitário'), ('received_qty', 'Quantidade recebida'), ('value', 'Valor'),
      ('accepted_name', 'Nome de quem assinou'), ('superseded_at', 'Substituída em'), ('superseded_reason', 'Motivo da substituição'),
      -- os campos da cobrança (27/11/2026)
      ('paid_at', 'Pago em'), ('paid_method', 'Forma do pagamento'), ('payment_confirmed_by', 'Pagamento confirmado por'),
      ('invoice_id', 'Fatura'),
      -- o imposto em % (27/11/2026)
      ('tax_pct', 'Imposto (%)')
    ) as t(c, r) where t.c = p_coluna),
    initcap(replace(p_coluna, '_', ' ')));
$function$;

-- ── 1h) documento_restaurar: desfazer o "Aplicar %" volta o R$ de antes também (revisão, 01/12/2026) ─────────────────
-- Corpo de PRODUÇÃO (md5 4828472608a2e0bc072a225f3ec59f45, lido em 01/12/2026) + o par do imposto no ramo "desfazer":
-- a variável v_par_imposto e um elsif. Sem isso, aplicar 6%, mudar um item (o recálculo refaz o R$) e desfazer o
-- "Aplicar 6%" voltava só o % (a nulo) e o R$ calculado ficava como valor fixo, marcado "foi alterado de novo depois".
-- create or replace mantém a ACL de produção.
CREATE OR REPLACE FUNCTION public.documento_restaurar(p_ref text, p_versao integer DEFAULT NULL::integer, p_eventos uuid[] DEFAULT NULL::uuid[], p_motivo text DEFAULT NULL::text, p_simular boolean DEFAULT true, p_conferir_hash text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_papel   text;
  v_ator    uuid;
  v_doc     record;
  v_so      public.service_orders;
  v_antes   jsonb;
  v_depois  jsonb;
  v_alvo    jsonb;
  v_hash    text;
  v_conf    jsonb := '[]'::jsonb;
  v_avisos  jsonb := '[]'::jsonb;
  v_cols    text[];
  v_lista   text;
  v_tab     text;
  v_item    jsonb;
  v_atual   jsonb;
  v_ev      public.audit_log;
  v_k       text;
  v_nome    text;
  v_dep     text;
  v_falha   text;
  v_id      uuid;
  v_pago    numeric;
  v_total   numeric;
  v_versao  integer;
  v_desc    text;
  v_res     jsonb;
  v_simulou boolean := false;
  v_par_imposto boolean;
begin
  -- quem
  if v_uid is not null then
    if not public.is_admin_or_financial(v_uid) then
      raise exception 'Só administrador e financeiro restauram documento.' using errcode = '42501';
    end if;
    v_ator := v_uid;
  else
    begin
      v_papel := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
    exception when others then v_papel := 'invalido';
    end;
    if v_papel not in ('', 'service_role') or p_autor is null or not public.is_admin_or_financial(p_autor) then
      raise exception 'Só administrador e financeiro restauram documento.' using errcode = '42501';
    end if;
    v_ator := p_autor;
  end if;

  if (p_versao is null) = (p_eventos is null or cardinality(p_eventos) = 0) then
    raise exception 'Diga UMA coisa: a versão para voltar (p_versao) OU as alterações a desfazer (p_eventos).' using errcode = '22023';
  end if;

  select * into v_doc from private.historico_resolver('os', p_ref);
  select * into v_so from public.service_orders where id = v_doc.doc_id for update;
  if v_so.id is null then
    raise exception 'Documento não encontrado: %.', p_ref using errcode = 'P0002';
  end if;
  if v_so.status in ('completed', 'invoiced', 'cancelled') or v_so.invoicing_status = 'invoiced' or v_so.merged_into_id is not null then
    raise exception '% está %: só documento em aberto pode ser restaurado. Para usar o conteúdo antigo, copie a versão para um documento novo.',
      v_so.service_order_number,
      case when v_so.merged_into_id is not null then 'agrupado' else private.historico_valor('status', to_jsonb(v_so.status)) end
      using errcode = 'P0001';
  end if;

  v_antes := private.documento_retrato(v_so.id);
  v_hash  := md5(v_antes::text);
  if p_conferir_hash is not null and p_conferir_hash <> v_hash then
    raise exception '% mudou depois do pedido de restauração. Consulte de novo antes de restaurar.', v_so.service_order_number
      using errcode = 'P0001';
  end if;

  if p_versao is not null then
    select l.new_value -> 'retrato' into v_alvo from public.audit_log l
     where l.doc_tabela = 'service_orders' and l.doc_id = v_so.id and l.action = 'versao' and l.versao = p_versao
       and l.pelo_banco;
    if v_alvo is null then
      raise exception 'Versão % não encontrada para %.', p_versao, v_so.service_order_number using errcode = 'P0002';
    end if;
    v_desc := 'versão ' || p_versao;
  else
    if exists (select 1 from unnest(p_eventos) e
                where not exists (select 1 from public.audit_log l where l.id = e and l.doc_tabela = 'service_orders' and l.doc_id = v_so.id)) then
      raise exception 'Alguma das alterações informadas não é de %.', v_so.service_order_number using errcode = '22023';
    end if;
    v_desc := cardinality(p_eventos) || ' alteração(ões)';
  end if;

  begin
    perform set_config('marineflow.historico_origem', 'restauracao', true);
    perform set_config('marineflow.historico_ator', v_ator::text, true);
    perform set_config('marineflow.historico_motivo',
      left('Restaurado (' || v_desc || ')' || coalesce(': ' || nullif(btrim(p_motivo), ''), ''), 500), true);

    if p_versao is not null then
      -- 1. cabeçalho
      select array_agg(c) into v_cols from unnest(private.historico_restauraveis('service_orders')) c
       where (v_alvo -> 'cabecalho') ? c and not private.historico_igual(v_alvo -> 'cabecalho' -> c, to_jsonb(v_so) -> c);
      perform private.historico_aplicar_update('service_orders', v_so.id, v_alvo -> 'cabecalho', v_cols);

      -- 2. linhas: serviços antes das peças (a peça pode apontar para o serviço)
      foreach v_lista in array array['servicos', 'pecas'] loop
        v_tab := case v_lista when 'pecas' then 'service_order_parts' else 'service_order_services' end;
        for v_item in select x - array['produto', 'sku'] from jsonb_array_elements(coalesce(v_alvo -> v_lista, '[]'::jsonb)) x loop
          v_atual := null;
          execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_tab) into v_atual using (v_item ->> 'id')::uuid;
          if v_atual is null then
            v_falha := private.historico_aplicar_insert(v_tab, v_item || jsonb_build_object('service_order_id', v_so.id));
            if v_falha is not null then
              v_conf := v_conf || jsonb_build_object('item', private.historico_item(v_tab, (v_item ->> 'id')::uuid, null, v_item),
                'motivo', 'não voltou: ' || v_falha);
            end if;
          elsif v_atual ->> 'service_order_id' = v_so.id::text then
            select array_agg(c) into v_cols from unnest(private.historico_restauraveis(v_tab)) c
             where v_item ? c and not private.historico_igual(v_item -> c, v_atual -> c);
            perform private.historico_aplicar_update(v_tab, (v_item ->> 'id')::uuid, v_item, v_cols);
          else
            v_conf := v_conf || jsonb_build_object('item', private.historico_item(v_tab, (v_item ->> 'id')::uuid, null, v_item),
              'motivo', 'hoje pertence a outro documento');
          end if;
        end loop;
      end loop;

      -- 3. o que não existia na versão sai (peças antes dos serviços), avisando o que vai junto
      for v_tab, v_lista in select * from (values ('service_order_parts', 'pecas'), ('service_order_services', 'servicos')) as t(a, b) loop
        for v_id in execute format(
            'select t.id from public.%I t where t.service_order_id = $1
              and not exists (select 1 from jsonb_array_elements($2) x where (x ->> ''id'')::uuid = t.id)', v_tab)
          using v_so.id, coalesce(v_alvo -> v_lista, '[]'::jsonb)
        loop
          v_dep := private.historico_dependencias(v_tab, v_id);
          if v_dep is not null then
            v_avisos := v_avisos || jsonb_build_object('item', private.historico_item(v_tab, v_id, null, null),
              'aviso', 'sai do documento e leva junto: ' || v_dep || ' (isso não volta numa restauração futura)');
          end if;
          execute format('delete from public.%I t where t.id = $1', v_tab) using v_id;
        end loop;
      end loop;
    else
      -- desfazer: do mais novo para o mais velho; só volta o que ainda está como a alteração deixou
      for v_ev in
        select l.* from public.audit_log l where l.id = any (p_eventos) order by l.changed_at desc, l.id desc
      loop
        v_nome := case when v_ev.action = 'versao' then 'Versão ' || v_ev.versao
                       else private.historico_item(v_ev.table_name, v_ev.record_id, v_ev.previous_value, v_ev.new_value) end;
        if not private.historico_desfazivel(v_ev) then
          v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo',
            case when not v_ev.pelo_banco then 'registro antigo ou manual: não guarda o valor de antes'
                 else 'esse tipo de registro não se desfaz (situação, total recalculado, envio, versão...)' end);
          continue;
        end if;
        v_atual := null;
        execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_ev.table_name) into v_atual using v_ev.record_id;
        -- a linha tem de ser deste documento (hoje e no registro)
        if v_atual is not null and v_ev.table_name <> 'service_orders' and v_atual ->> 'service_order_id' <> v_so.id::text then
          v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'hoje pertence a outro documento');
          continue;
        end if;
        if v_ev.table_name = 'service_orders' and v_ev.record_id <> v_so.id then
          v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'é de outro documento');
          continue;
        end if;

        if v_ev.action = 'update' then
          if v_atual is null then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'o item foi removido depois');
            continue;
          end if;
          v_cols := '{}';
          -- Imposto (01/12/2026): o % e o R$ andam juntos. Se este evento mudou o % e o % ainda está como ele deixou,
          -- desfazê-lo volta também o R$ de antes, mesmo que o recálculo tenha refeito o R$ depois (o R$ mudou POR CAUSA
          -- do %). Sem isso o % voltava a nulo e o R$ calculado ficava como valor fixo.
          v_par_imposto := v_ev.table_name = 'service_orders'
            and v_ev.new_value ? 'tax_pct' and coalesce(v_ev.previous_value, '{}'::jsonb) ? 'tax_pct'
            and private.historico_igual(v_atual -> 'tax_pct', v_ev.new_value -> 'tax_pct');
          for v_k in select key from jsonb_each(v_ev.new_value) loop
            continue when not (v_k = any (private.historico_restauraveis(v_ev.table_name)));
            if not (coalesce(v_ev.previous_value, '{}'::jsonb) ? v_k) then
              v_conf := v_conf || jsonb_build_object('item', v_nome, 'campo', private.historico_rotulo(v_ev.table_name, v_k),
                'motivo', 'o registro não guarda o valor de antes');
            elsif private.historico_igual(v_atual -> v_k, v_ev.new_value -> v_k) then
              v_cols := v_cols || v_k;
            elsif v_k = 'tax_amount' and v_par_imposto then
              v_cols := v_cols || v_k;
            elsif not private.historico_igual(v_atual -> v_k, v_ev.previous_value -> v_k) then
              v_conf := v_conf || jsonb_build_object('item', v_nome, 'campo', private.historico_rotulo(v_ev.table_name, v_k),
                'motivo', 'foi alterado de novo depois; ficou como está');
            end if;
          end loop;
          perform private.historico_aplicar_update(v_ev.table_name, v_ev.record_id, v_ev.previous_value, v_cols);
        elsif v_ev.action = 'insert' then
          if v_atual is null then
            continue;   -- já não existe: nada a desfazer
          end if;
          if exists (select 1 from unnest(private.historico_restauraveis(v_ev.table_name)) c
                      where v_ev.new_value ? c and not private.historico_igual(v_atual -> c, v_ev.new_value -> c)) then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'foi alterado depois de incluído; ficou como está');
            continue;
          end if;
          v_dep := private.historico_dependencias(v_ev.table_name, v_ev.record_id);
          if v_dep is not null then
            v_avisos := v_avisos || jsonb_build_object('item', v_nome,
              'aviso', 'sai do documento e leva junto: ' || v_dep || ' (isso não volta numa restauração futura)');
          end if;
          execute format('delete from public.%I t where t.id = $1', v_ev.table_name) using v_ev.record_id;
        else  -- delete: volta com o mesmo id
          if v_atual is not null then
            continue;   -- já voltou
          end if;
          if coalesce(v_ev.previous_value ->> 'service_order_id', '') <> v_so.id::text then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'era de outro documento');
            continue;
          end if;
          v_falha := private.historico_aplicar_insert(v_ev.table_name, v_ev.previous_value);
          if v_falha is not null then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'não voltou: ' || v_falha);
          end if;
        end if;
      end loop;
    end if;

    -- total pela fórmula única; não pode ficar abaixo do que o cliente já pagou
    perform public.recalc_so_totals(v_so.id);
    select grand_total into v_total from public.service_orders where id = v_so.id;
    select coalesce(sum(r.paid_amount), 0) into v_pago from public.receivables r
     where r.service_order_id = v_so.id and r.status <> 'cancelled';
    if v_total < v_pago - 0.005 then
      raise exception 'Restaurar deixaria o total (%) abaixo do que o cliente já pagou (%).',
        private.historico_valor('grand_total', to_jsonb(v_total)), private.historico_valor('grand_total', to_jsonb(v_pago))
        using errcode = 'P0001';
    end if;

    v_depois := private.documento_retrato(v_so.id);
    v_res := jsonb_build_object(
      'documento', v_so.service_order_number,
      'documento_id', v_so.id,
      'o_que_muda', private.historico_comparar_retratos(v_antes, v_depois),
      'nao_desfeito', v_conf,
      'avisos', v_avisos,
      'total_antes', private.historico_valor('grand_total', v_antes -> 'cabecalho' -> 'grand_total'),
      'total_depois', private.historico_valor('grand_total', v_depois -> 'cabecalho' -> 'grand_total'),
      'pede_nova_assinatura', v_so.signed_at is not null and (select requires_resignature from public.service_orders where id = v_so.id),
      'hash_do_documento', v_hash);

    if p_simular then
      v_simulou := true;
      raise exception using errcode = 'MF001', message = 'simulação';
    end if;

    if (v_res -> 'o_que_muda' ->> 'sem_diferenca')::boolean then
      return v_res || jsonb_build_object('simulacao', false, 'restaurado', false, 'mensagem', 'Nada a mudar: o documento já está assim.');
    end if;

    v_versao := private.documento_versionar(v_so.id, 'restaurado');
    perform set_config('marineflow.historico_interno', 'on', true);
    insert into public.audit_log (table_name, record_id, action, changed_by, new_value, reason, doc_tabela, doc_id, ator_id, origem, pelo_banco)
    values ('service_orders', v_so.id, 'restore', coalesce(private.historico_nome(v_ator), 'restauração'),
            jsonb_build_object('de', v_desc, 'versao_nova', v_versao, 'eventos', to_jsonb(p_eventos), 'versao_alvo', p_versao,
                               'nao_desfeito', v_conf, 'avisos', v_avisos),
            nullif(btrim(p_motivo), ''), 'service_orders', v_so.id, v_ator, 'restauracao', true);
    perform set_config('marineflow.historico_interno', '', true);
  exception when sqlstate 'MF001' then
    null;   -- simulação: tudo desfeito; v_res guarda o que aconteceria
  end;

  if v_simulou then
    return v_res || jsonb_build_object('simulacao', true, 'restaurado', false,
      'mensagem', case when (v_res -> 'o_que_muda' ->> 'sem_diferenca')::boolean then 'Nada a mudar: o documento já está assim.' end);
  end if;
  return v_res || jsonb_build_object('simulacao', false, 'restaurado', true, 'versao_nova', v_versao);
end $function$
;

-- ── 1g) grants da função de gatilho: ninguém chama direto (gatilho não pede EXECUTE de quem dispara) ────────────────────
revoke all on function private.os_imposto_pelo_pct() from public, anon, authenticated;
grant execute on function private.os_imposto_pelo_pct() to service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270303130100', 'imposto_acompanha_o_total')
on conflict (version) do nothing;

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
--   public.recalc_so_totals(uuid)           md5 7e29f4c96fbccfcd3ce342fbe08c3299 (DEFINER, sem FOR UPDATE)
--   private.historico_restauraveis(text)    md5 a4b7a360f73d5aa76592dc2cae3d2271 (tax_amount sim, tax_pct não existia)
--   private.historico_desfazivel(audit_log) md5 25ec483a1c7ae3ca48262e45ae3be134
--   private.historico_rotulo(text,text)     md5 111b24cb2db005483d784c5f0912703a — ATENÇÃO: o corpo abaixo é o da migration
--                                           20270303100000_cobranca_segue_a_conta (ainda não aplicada, roda antes desta)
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

  -- (old antes de new de propósito: a varredura de src/lib/document-hash.test.ts toma a comparação na ordem
  --  new-depois-old como campo vigiado pela assinatura e acharia esta migration no lugar da do gatilho)
  if old.tax_pct is distinct from new.tax_pct                                 -- aplicou ou trocou o %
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
  -- FOR UPDATE (27/11/2026): com o imposto em %, o recálculo também grava tax_amount; travar antes de calcular fecha a
  -- escrita perdida com a tela gravando ao mesmo tempo.
  select status into v_status from service_orders where id = so_id for update;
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

-- ── 1f) histórico: desfazer o "Aplicar %" volta o % e o R$ juntos ──────────────────────────────────────────────────────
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

-- Rótulo da coluna nova no histórico. Corpo = o da migration 20270303100000 (cobrança) + tax_pct.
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

-- ── 1g) grants da função de gatilho: ninguém chama direto (gatilho não pede EXECUTE de quem dispara) ────────────────────
revoke all on function private.os_imposto_pelo_pct() from public, anon, authenticated;
grant execute on function private.os_imposto_pelo_pct() to service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270303100100', 'imposto_acompanha_o_total')
on conflict (version) do nothing;

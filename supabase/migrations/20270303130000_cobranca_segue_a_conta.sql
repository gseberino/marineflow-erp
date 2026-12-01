-- Cobrança segue a conta a receber (item cancelado, conserto "cobranca"; desenho final-cobranca.json, 27/11/2026).
--
-- O defeito: a cobrança ligada a uma conta (collections.receivable_id) guardava o valor e o vencimento do dia em que
-- nasceu. O gatilho trg_sync_collection_from_receivable só disparava em UPDATE OF status e só agia quando a conta ficava
-- paga — mudança de valor, de pagamento parcial ou de vencimento da conta nunca chegava à cobrança. Em 27/11 havia 5
-- cobranças abertas desatualizadas (3 valores, 2 vencimentos); o acerto delas é escrita de dados e fica FORA desta
-- migration (arquivo separado, com o OK nomeado do dono).
--
-- A regra (decisões recomendadas, ainda sem resposta do dono — trocar depois é mexer só aqui):
--   CB-1 o valor da cobrança aberta é o SALDO da conta (amount − paid_amount);
--   CB-2 A a cobrança ligada a conta segue SEMPRE a conta (valor e vencimento), também ao nascer;
--   CB-4 'vencida' cujo vencimento novo é hoje ou depois volta a 'enviada' (já saiu mensagem) ou 'pendente';
--   CB-6 pagamento desfeito (conta paga volta a dever): a última cobrança paga da conta reabre com o saldo.
--   CB-3 (conta cancelada cancela a cobrança) NÃO entra: fica para a F2 do item cancelado.
--
-- Corpo de produção lido em 27/11/2026 (pg_get_functiondef):
--   public.sync_collection_from_receivable  md5 83d938aa6fae4df128eeccc93fab4332 (search_path 'public'; só o ramo 'paid')
--   gatilho: AFTER UPDATE OF status ON public.receivables
--   private.historico_item                  md5 325b8a9a83f0e40bdcbfa80b0d02822b (sem ramo 'collections': devolvia o nome cru)
--   private.historico_rotulo                md5 111b24cb2db005483d784c5f0912703a (sem paid_at, paid_method,
--                                           payment_confirmed_by, invoice_id: caíam no initcap)
-- Ordem dos gatilhos BEFORE em collections (alfabética): collections_updated_at, trg_collections_nasce_com_a_conta (novo),
-- trg_collections_trava_fatura — a trava da fatura vê o valor já copiado da conta.
-- Fatura: a conta de uma fatura só muda dentro de fatura_* (marca marineflow.fatura acesa); o UPDATE em cascata herda a
-- marca e passa pela _fatura_trava_cobranca. Sem laço: nada em collections escreve em receivables.
-- Idempotente: create or replace + drop trigger if exists.

-- ── 1a) a conta muda → a cobrança aberta acompanha ────────────────────────────────────────────────────────────────────
create or replace function public.sync_collection_from_receivable()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_abertas constant text[] := array['pending', 'sent', 'viewed', 'overdue', 'disputed'];
  v_hoje   date    := (now() at time zone 'America/Sao_Paulo')::date;
  v_saldo  numeric := round(greatest(new.amount - coalesce(new.paid_amount, 0), 0), 2);
  -- o que faltava antes deste pagamento: o valor da última parcela que quitou a conta
  v_ultima numeric := round(greatest(new.amount - coalesce(old.paid_amount, 0), 0), 2);
  -- a conta ficou paga sem entrar pagamento (o valor dela caiu até o que já tinha sido pago — o item cancelado)
  v_sem_pagamento boolean := coalesce(new.paid_amount, 0) = coalesce(old.paid_amount, 0);
begin
  -- a) a conta ficou paga: fecha a cobrança aberta (como antes).
  --    - Entrou pagamento: grava nela o valor da última parcela, o que faltava antes dele (antes ficava o valor velho;
  --      ajustar_ao_valor_do_banco deixava 2.869,50 com 2.800 pagos).
  --    - NÃO entrou pagamento (revisão de 27/11/2026): não houve parcela; o valor fica e a cobrança ganha a nota de
  --      que fechou sem pagamento novo. Situação e paid_at desse fechamento (hoje 'paid'/agora, como antes) são da F2
  --      do item cancelado, junto do ramo "conta cancelada".
  if new.status = 'paid' and old.status is distinct from 'paid' then
    update public.collections c
       set status = 'paid', paid_at = now(), paid_amount = new.paid_amount, payment_confirmed_by = 'auto',
           amount = case when not v_sem_pagamento and v_ultima > 0 then v_ultima else c.amount end,
           notes = case when v_sem_pagamento
                        then concat_ws(E'\n', nullif(btrim(c.notes), ''),
                                       '[' || to_char(v_hoje, 'DD/MM') || '] Fechada sem pagamento novo: a conta ficou paga '
                                       || 'com o que já tinha entrado (o valor dela caiu).')
                        else c.notes end
     where c.receivable_id = new.id and c.status = any(v_abertas);
    return new;
  end if;

  -- d) [CB-6] a conta deixou de ser paga e voltou a dever (estorno, desfazer Pix, reabrir OS): reabre a última cobrança
  --    paga dela, com o saldo — a não ser que a conta já tenha outra cobrança aberta.
  if old.status = 'paid' and new.status not in ('paid', 'cancelled') and v_saldo > 0
     and not exists (select 1 from public.collections o where o.receivable_id = new.id and o.status = any(v_abertas)) then
    update public.collections c
       set status = case when c.last_auto_sent_at is not null
                          or exists (select 1 from public.collection_contacts k
                                      where k.collection_id = c.id and k.contact_type = 'whatsapp_sent')
                         then 'sent' else 'pending' end,
           amount = v_saldo, due_date = new.due_date,
           paid_at = null, paid_amount = null, paid_method = null, payment_confirmed_by = null,
           notes = concat_ws(E'\n', nullif(btrim(c.notes), ''),
                             '[' || to_char(v_hoje, 'DD/MM') || '] Reaberta: o pagamento da conta foi desfeito.')
     where c.id = (select x.id from public.collections x
                    where x.receivable_id = new.id and x.status = 'paid'
                    order by x.paid_at desc nulls last, x.created_at desc
                    limit 1);
    return new;
  end if;

  -- Conta fechada ou sem saldo: nada a copiar. Saldo 0 sem 'paid' não deve existir (PLANO 3.5: a redistribuição grava o
  -- status pelo _situacao_do_saldo); a cobrança não vai a R$ 0.
  if new.status in ('paid', 'cancelled') or v_saldo <= 0 then
    return new;
  end if;

  -- c) a cobrança aberta copia o saldo e o vencimento da conta. [CB-4] vencida com vencimento novo hoje ou depois
  --    volta a 'enviada' (já saiu mensagem) ou 'pendente'. Só grava o que mudou.
  update public.collections c
     set amount = v_saldo,
         due_date = new.due_date,
         status = case when c.status = 'overdue' and new.due_date >= v_hoje
                       then case when c.last_auto_sent_at is not null
                                   or exists (select 1 from public.collection_contacts k
                                               where k.collection_id = c.id and k.contact_type = 'whatsapp_sent')
                                  then 'sent' else 'pending' end
                       else c.status end
   where c.receivable_id = new.id
     and c.status = any(v_abertas)
     and (c.amount, c.due_date) is distinct from (v_saldo, new.due_date);
  return new;
end $function$;

drop trigger if exists trg_sync_collection_from_receivable on public.receivables;
create trigger trg_sync_collection_from_receivable
  after update of status, amount, paid_amount, due_date on public.receivables
  for each row execute function public.sync_collection_from_receivable();

-- ── 1b) a cobrança nasce (ou é religada) com o saldo e o vencimento da conta ─────────────────────────────────────────
-- [CB-2 A] o valor digitado numa cobrança ligada a conta não fica: vale o da conta. A tela "Nova cobrança" e o
-- criar_cobranca do assistente mostram isso antes de gravar (não ignoram calados).
create or replace function public._cobranca_nasce_com_a_conta()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  r record;
  v_saldo numeric;
begin
  if new.receivable_id is null or new.status not in ('pending', 'sent', 'viewed', 'overdue', 'disputed') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.receivable_id is not distinct from old.receivable_id then
    return new;
  end if;
  select x.amount, x.paid_amount, x.due_date, x.status into r from public.receivables x where x.id = new.receivable_id;
  if not found or r.status in ('paid', 'cancelled') then
    return new;
  end if;
  v_saldo := round(greatest(r.amount - coalesce(r.paid_amount, 0), 0), 2);
  if v_saldo > 0 then
    new.amount := v_saldo;
  end if;
  new.due_date := r.due_date;
  return new;
end $function$;

drop trigger if exists trg_collections_nasce_com_a_conta on public.collections;
create trigger trg_collections_nasce_com_a_conta
  before insert or update of receivable_id on public.collections
  for each row execute function public._cobranca_nasce_com_a_conta();

-- ── 1c) trilha: o histórico padrão também em collections (o valor que o cliente viu fica no audit_log) ───────────────
drop trigger if exists trg_historico on public.collections;
create trigger trg_historico
  after insert or update or delete on public.collections
  for each row execute function private.historico_registrar('service_order_id', 'service_orders', 'last_auto_sent_at');

-- ── 1d) o histórico da OS diz "Cobrança", não "collections" (revisão de 27/11/2026) ──────────────────────────────────
-- O rótulo da linha vem do banco (private.historico_item / historico_rotulo), não do i18n da tela. Corpos de produção
-- (md5 no cabeçalho), com só o ramo 'collections' e os 4 rótulos novos. Os grants ficam (create or replace).
create or replace function private.historico_item(p_tabela text, p_registro uuid, p_antes jsonb, p_depois jsonb)
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v jsonb := coalesce(p_depois, '{}'::jsonb) || coalesce(p_antes, '{}'::jsonb);
  v_nome text;
  v_prod uuid;
begin
  if p_tabela in ('service_orders', 'purchase_orders', 'quote_requests', 'external_quotes', 'clients', 'vessels',
                  'products', 'services') then
    return 'Documento';
  end if;
  if p_tabela in ('service_order_parts', 'external_quote_parts', 'purchase_order_items', 'quote_request_items') then
    v_prod := nullif(v ->> 'product_id', '')::uuid;
    if v_prod is null and p_tabela = 'service_order_parts' then
      select product_id into v_prod from public.service_order_parts where id = p_registro;
      if v_prod is null then   -- linha já apagada: o produto está no registro de inclusão
        select nullif(l.new_value ->> 'product_id', '')::uuid into v_prod
          from public.audit_log l where l.table_name = p_tabela and l.record_id = p_registro and l.action = 'insert' limit 1;
      end if;
    end if;
    v_nome := coalesce((select name from public.products where id = v_prod), v ->> 'description', v ->> 'name');
    return 'Peça: ' || coalesce(v_nome, 'item');
  end if;
  if p_tabela in ('service_order_services', 'external_quote_services') then
    v_nome := coalesce(v ->> 'name_snapshot', v ->> 'name',
      (select name_snapshot from public.service_order_services where id = p_registro),
      (select l.new_value ->> 'name_snapshot' from public.audit_log l
        where l.table_name = p_tabela and l.record_id = p_registro and l.action = 'insert' limit 1));
    return 'Serviço: ' || coalesce(v_nome, 'item');
  end if;
  return case p_tabela
    when 'service_order_expenses'    then 'Despesa: ' || coalesce(v ->> 'description', (select description from public.service_order_expenses where id = p_registro), 'item')
    when 'service_order_technicians' then 'Técnico: ' || coalesce((select full_name from public.app_users where id = nullif(v ->> 'user_id', '')::uuid), 'técnico')
    when 'service_order_steps'       then 'Etapa: ' || coalesce(v ->> 'title', (select title from public.service_order_steps where id = p_registro), 'etapa')
    when 'service_order_signatures'  then 'Assinatura do cliente'
    when 'service_order_photos'      then 'Foto'
    when 'receivables'               then 'Parcela: ' || coalesce(v ->> 'description', (select description from public.receivables where id = p_registro), 'parcela')
    -- a cobrança leva o nome dela ou o da conta (a parcela) a que está ligada; a linha de alteração só traz as colunas
    -- que mudaram, então o nome e a conta vêm também da própria cobrança
    when 'collections'               then coalesce('Cobrança: ' || coalesce(nullif(v ->> 'description', ''),
                                                    (select nullif(c.description, '') from public.collections c where c.id = p_registro),
                                                    (select r.description from public.receivables r
                                                      where r.id = coalesce(nullif(v ->> 'receivable_id', '')::uuid,
                                                                            (select c.receivable_id from public.collections c
                                                                              where c.id = p_registro)))), 'Cobrança')
    when 'app_settings'              then 'Configuração: ' || coalesce(v ->> 'key', '?')
    else p_tabela
  end;
end $function$;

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
      ('invoice_id', 'Fatura')
    ) as t(c, r) where t.c = p_coluna),
    initcap(replace(p_coluna, '_', ' ')));
$function$;

-- ── 1e) grants: funções de gatilho, ninguém chama direto (gatilho não pede EXECUTE de quem dispara) ──────────────────
revoke all on function public.sync_collection_from_receivable() from public, anon, authenticated;
revoke all on function public._cobranca_nasce_com_a_conta() from public, anon, authenticated;
grant execute on function public.sync_collection_from_receivable() to service_role;
grant execute on function public._cobranca_nasce_com_a_conta() to service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270303130000', 'cobranca_segue_a_conta')
on conflict (version) do nothing;

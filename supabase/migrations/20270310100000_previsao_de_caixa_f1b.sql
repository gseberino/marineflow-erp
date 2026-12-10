-- Previsão de caixa, fase 1, complemento (10/12/2026). Pedido do dono: "Manda a fase 1 ao PC", com o plano completo
-- da tarefa da previsão. A fase 1 já estava no ar desde 09/12 (20270309110000); isto acrescenta o que o plano pedia e
-- faltava. Continua EM SOMBRA: só lê, não manda nada a ninguém, não mexe em dinheiro lançado, não apaga nada.
--
-- O que muda:
--   1. Saídas: as contas "Pago por <sócio>" (notes 'Reembolso ao sócio…') saem da previsão e vão para uma linha à parte
--      ('reembolsos_ao_socio'), como já faz pagamentos_da_semana (decisão do dono de 23/11: a empresa deve ao sócio,
--      fica fora da fila). Entram também as contas 'partially_paid' e 'overdue' (antes só 'pending'), pelo saldo.
--   2. Meta do mês pela regra do plano: contas fixas do mês (com pró-labore) + contas a pagar do mês (vencidas
--      inclusive) + material das OS em andamento − o que já entrou. A conta anterior (quanto falta para fechar o mês
--      no limite) continua, como 'para_fechar_no_limite'.
--   3. Placar: dias de caixa (saldo ÷ gasto fixo por dia), reserva (meta = 3 meses de fixas, guardada, falta),
--      conversão de orçamentos em 180 dias e prazo médio de recebimento (emissão → pagamento) em 180 dias.
--   4. contas_da_semana: a lista em ordem de prioridade (grupos de pagamento_prioridades, pela mesma função
--      pagamentos_da_semana) e os reembolsos ao sócio à parte.
--   5. Chave nova: previsao_caixa_reserva_meses (3).
--
-- Aplicar (dois passos, a versão se registra à mão):
--   npx supabase db query --linked -f supabase/migrations/20270310100000_previsao_de_caixa_f1b.sql
--   npx supabase db query --linked "insert into supabase_migrations.schema_migrations (version, name) values ('20270310100000', 'previsao_de_caixa_f1b');"

insert into public.app_settings (key, value, description) values
  ('previsao_caixa_reserva_meses', '3', 'Previsão de caixa: meta da reserva de emergência, em meses de contas fixas (decisão do dono de 09/12/2026: pelo menos 3).')
on conflict (key) do nothing;

-- 1. Conta "Pago por <sócio>": a empresa deve ao sócio; fica fora da fila e da previsão (linha à parte).
create or replace function public._previsao_eh_reembolso(p_notes text)
returns boolean
language sql
immutable
as $$ select coalesce(p_notes, '') like 'Reembolso ao sócio%' $$;

-- 2. Os itens: igual a 20270309110000, mudando só as contas a pagar (status e reembolso).
create or replace function public._previsao_itens(p_hoje date, p_ate date)
returns table (dia date, tipo text, valor numeric, valor_cheio numeric, chance numeric, descricao text, origem text,
               client_id uuid, ref text)
language sql
stable
security definer
set search_path = public
as $$
  with rec as (
    select r.id, r.client_id, r.due_date, r.balance_amount saldo, coalesce(c.name, 'cliente sem nome') cliente,
           so.service_order_number os
    from public.receivables r
    left join public.clients c on c.id = r.client_id
    left join public.service_orders so on so.id = r.service_order_id
    where r.status in ('pending', 'partially_paid') and coalesce(r.balance_amount, 0) > 0.005
      and (so.service_order_number is null or upper(so.service_order_number) <> all(public._previsao_os_excluidas()))
  ),
  prom as (
    select distinct on (col.receivable_id) col.receivable_id, cc.promised_date
    from public.collection_contacts cc
    join public.collections col on col.id = cc.collection_id
    where cc.contact_type = 'payment_promised' and col.receivable_id is not null and cc.promised_date is not null
    order by col.receivable_id, cc.created_at desc
  ),
  rec2 as (
    select rec.*, prom.promised_date,
           (prom.promised_date is not null and prom.promised_date >= p_hoje) prometida,
           greatest(p_hoje - rec.due_date, 0) atraso
    from rec left join prom on prom.receivable_id = rec.id
  ),
  os_andamento as (
    select so.id, so.service_order_number os, so.client_id, coalesce(c.name, 'cliente sem nome') cliente,
           so.grand_total - coalesce((select sum(r.amount) from public.receivables r
                                      where r.service_order_id = so.id and r.status <> 'cancelled'), 0) saldo,
           (so.scheduled_end_at at time zone 'America/Sao_Paulo')::date entrega
    from public.service_orders so
    left join public.clients c on c.id = so.client_id
    where so.status = 'in_progress' and so.merged_into_id is null
      and upper(so.service_order_number) <> all(public._previsao_os_excluidas())
  ),
  pag as (
    select p.id, p.due_date, p.supplier_name, p.description,
           round(coalesce(p.balance_amount, p.amount - coalesce(p.paid_amount, 0)), 2) saldo
    from public.payables p
    where p.status in ('pending', 'partially_paid', 'overdue') and not public._previsao_eh_reembolso(p.notes)
      and p.due_date <= p_ate
  )
  -- saídas: contas a pagar (sem as "Pago por <sócio>")
  select p.due_date, 'saida', p.saldo, p.saldo, 1.0::numeric,
         coalesce(nullif(btrim(p.supplier_name), ''), nullif(btrim(p.description), ''), 'conta a pagar'),
         case when p.due_date < p_hoje then 'conta a pagar vencida' else 'conta a pagar' end, null::uuid, 'payable:' || p.id
  from pag p
  where p.saldo > 0.005
  union all
  -- saídas: faturas de cartão
  select f.vencimento, 'saida', f.valor, f.valor, 1.0, 'fatura do cartão ' || f.cartao, f.origem, null, 'cartao:' || f.cartao || ':' || f.vencimento
  from public._previsao_faturas_do_cartao(p_hoje, p_ate) f
  union all
  -- entradas certas: promessa com data
  select r.promised_date, 'certa', round(r.saldo, 2), round(r.saldo, 2), 1.0,
         r.cliente || coalesce(' (' || r.os || ')', ''), 'promessa de pagamento', r.client_id, 'receivable:' || r.id
  from rec2 r where r.prometida and r.promised_date <= p_ate
  union all
  -- entradas prováveis: a receber pela faixa
  select case when r.due_date >= p_hoje then r.due_date else p_hoje + 7 end, 'provavel',
         round(r.saldo * public._previsao_chance(r.atraso), 2), round(r.saldo, 2), public._previsao_chance(r.atraso),
         r.cliente || coalesce(' (' || r.os || ')', ''),
         case when r.due_date >= p_hoje then 'a receber, a vencer'
              else 'a receber, vencida há ' || r.atraso || ' dia(s)' end,
         r.client_id, 'receivable:' || r.id
  from rec2 r
  where not r.prometida and (case when r.due_date >= p_hoje then r.due_date else p_hoje + 7 end) <= p_ate
  union all
  -- entradas prováveis: saldo de OS em andamento na entrega
  select case when o.entrega is null or o.entrega < p_hoje then p_hoje + 7 else o.entrega end, 'provavel',
         round(o.saldo * 0.90, 2), round(o.saldo, 2), 0.90, o.cliente || ' (' || o.os || ')',
         case when o.entrega is null then 'OS em andamento, sem data de entrega'
              when o.entrega < p_hoje then 'OS em andamento, entrega prevista já passou'
              else 'OS em andamento, na entrega' end,
         o.client_id, 'os:' || o.id
  from os_andamento o
  where o.saldo > 0.005
    and (case when o.entrega is null or o.entrega < p_hoje then p_hoje + 7 else o.entrega end) <= p_ate
$$;

-- 3. A previsão: o mesmo de 20270309110000, mais a meta do mês pelo plano, o placar e os reembolsos à parte.
create or replace function public.previsao_de_caixa(p_dias integer default 30, p_hoje date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hoje date := coalesce(p_hoje, (now() at time zone 'America/Sao_Paulo')::date);
  v_dias integer := least(greatest(coalesce(p_dias, 30), 1), 120);
  v_fim_mes date;
  v_ate date;
  v_saldo numeric;
  v_contas jsonb;
  v_fixas numeric := public._previsao_cfg('previsao_caixa_fixas_mensais', 14000);
  v_reserva numeric := public._previsao_cfg('previsao_caixa_reserva', 0);
  v_reserva_meses numeric := public._previsao_cfg('previsao_caixa_reserva_meses', 3);
  v_horizonte integer := public._previsao_cfg('previsao_caixa_horizonte_alerta', 14)::integer;
  v_limite numeric;
  v_itens jsonb;
  v_out jsonb;
  v_recebido numeric;
  v_ate_fim_mes numeric;
  v_falta_limite numeric;
  v_a_pagar_mes numeric;
  v_material numeric;
  v_meta numeric;
  v_avisos jsonb := '[]'::jsonb;
  v_velho text;
  v_reemb jsonb;
  v_conv jsonb;
  v_prazo jsonb;
begin
  v_fim_mes := (date_trunc('month', v_hoje) + interval '1 month - 1 day')::date;
  v_ate := greatest(v_hoje + v_dias, v_fim_mes);
  v_limite := round(v_fixas * 7 / 30 + v_reserva, 2);

  -- Saldo de partida: o último saldo que cada banco informou.
  with ult as (
    select distinct on (k.bank_connection_id) k.bank_connection_id, k.saldo_do_provedor, k.conferido_em
    from public.bank_balance_checks k
    where k.saldo_do_provedor is not null
    order by k.bank_connection_id, k.conferido_em desc
  )
  select coalesce(sum(u.saldo_do_provedor), 0),
         coalesce(jsonb_agg(jsonb_build_object('conta', bc.label, 'saldo', u.saldo_do_provedor,
                  'informado_em', u.conferido_em) order by bc.label) filter (where u.bank_connection_id is not null), '[]'),
         string_agg(bc.label, ', ') filter (where u.conferido_em < now() - interval '36 hours' or u.conferido_em is null)
    into v_saldo, v_contas, v_velho
  from public.bank_connections bc
  left join ult u on u.bank_connection_id = bc.id
  where bc.active and bc.provider <> 'caixa';
  if v_velho is not null then
    v_avisos := v_avisos || to_jsonb('Saldo velho ou sem saldo do banco (mais de 36 h): ' || v_velho || '.');
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.dia, x.tipo, x.descricao), '[]') into v_itens
  from public._previsao_itens(v_hoje, v_ate) x;

  v_out := public._previsao_montar(v_saldo, v_itens, v_hoje, v_dias, v_limite, v_horizonte);

  -- O que já entrou no mês (pagamentos confirmados de contas a receber).
  select coalesce(sum(p.amount), 0) into v_recebido
  from public.payments p
  where p.receivable_id is not null and p.status = 'confirmed'
    and p.payment_date >= date_trunc('month', v_hoje)::date and p.payment_date <= v_hoje;

  -- Quanto falta para fechar o mês no limite, contando só saídas e certas (a conta de 09/12).
  select v_saldo + coalesce(sum(case when (x ->> 'tipo') = 'certa' then (x ->> 'valor')::numeric
                                     when (x ->> 'tipo') = 'saida' then -(x ->> 'valor')::numeric else 0 end), 0)
    into v_ate_fim_mes
  from jsonb_array_elements(v_itens) x
  where greatest((x ->> 'dia')::date, v_hoje) <= v_fim_mes;
  v_falta_limite := greatest(v_limite - v_ate_fim_mes, 0);

  -- Meta do mês pelo plano: fixas + contas a pagar do mês (vencidas inclusive, sem reembolsos) + material das OS em
  -- andamento − o que já entrou.
  select coalesce(sum((x ->> 'valor')::numeric), 0) into v_a_pagar_mes
  from jsonb_array_elements(v_itens) x
  where x ->> 'tipo' = 'saida' and x ->> 'ref' like 'payable:%' and (x ->> 'dia')::date <= v_fim_mes;
  select coalesce(sum(so.parts_cost_total), 0) into v_material
  from public.service_orders so
  where so.status = 'in_progress' and so.merged_into_id is null
    and upper(so.service_order_number) <> all(public._previsao_os_excluidas());
  v_meta := round(v_fixas + v_a_pagar_mes + v_material, 2);

  -- Reembolsos ao sócio: em aberto, fora da previsão.
  select jsonb_build_object('n', count(*),
           'total', coalesce(round(sum(coalesce(p.balance_amount, p.amount - coalesce(p.paid_amount, 0))), 2), 0))
    into v_reemb
  from public.payables p
  where p.status in ('pending', 'partially_paid', 'overdue') and public._previsao_eh_reembolso(p.notes);

  -- Placar: conversão de orçamentos (criados em 180 dias; orçamento = OS em 'draft') e prazo médio de recebimento.
  select jsonb_build_object('criados', count(*),
           'aprovados', count(*) filter (where so.status not in ('draft', 'cancelled')),
           'em_aberto', count(*) filter (where so.status = 'draft'),
           'cancelados', count(*) filter (where so.status = 'cancelled'),
           'pct', case when count(*) > 0
                       then round(100.0 * count(*) filter (where so.status not in ('draft', 'cancelled')) / count(*), 1) end)
    into v_conv
  from public.service_orders so
  where so.merged_into_id is null and so.created_at >= (v_hoje - 180);
  select jsonb_build_object('pagamentos', count(*),
           'dias_da_emissao', round(avg(p.payment_date - r.issue_date), 1),
           'dias_depois_do_vencimento', round(avg(p.payment_date - r.due_date), 1))
    into v_prazo
  from public.payments p
  join public.receivables r on r.id = p.receivable_id
  where p.status = 'confirmed' and p.payment_date between v_hoje - 180 and v_hoje and r.issue_date is not null;

  v_avisos := v_avisos || to_jsonb('Não desconta o dinheiro de cliente que já entrou no banco e espera baixa no Extrato: essa entrada pode contar duas vezes.'::text);
  if exists (select 1 from jsonb_array_elements(v_itens) x where x ->> 'origem' like 'estimada%') then
    v_avisos := v_avisos || to_jsonb('Fatura de cartão estimada pelo extrato do cartão (o banco ainda não informou o valor).'::text);
  end if;
  if v_material > 0 then
    v_avisos := v_avisos || to_jsonb('Meta do mês: o material das OS em andamento é o custo da peça na OS; se já foi comprado e virou conta a pagar, conta duas vezes.'::text);
  end if;

  return v_out || jsonb_build_object(
    'hoje', v_hoje,
    'dias_pedidos', v_dias,
    'modo', coalesce((select value from public.app_settings where key = 'previsao_caixa_modo'), 'sombra'),
    'contas', v_contas,
    'regra', jsonb_build_object('fixas_mensais', v_fixas, 'reserva', v_reserva,
                                'limite', 'uma semana de fixas (fixas × 7 / 30) + reserva'),
    'meta_do_mes', jsonb_build_object(
      'mes', to_char(v_hoje, 'YYYY-MM'),
      'regra', 'fixas + contas a pagar do mês + material das OS em andamento − o que já entrou',
      'meta', v_meta,
      'fixas', v_fixas,
      'a_pagar_no_mes', round(v_a_pagar_mes, 2),
      'material_das_os', round(v_material, 2),
      'recebido', round(v_recebido, 2),
      'falta', round(greatest(v_meta - v_recebido, 0), 2),
      'para_fechar_no_limite', round(v_falta_limite, 2),
      'provaveis_ate_o_fim', (select coalesce(sum((x ->> 'valor')::numeric), 0) from jsonb_array_elements(v_itens) x
                               where x ->> 'tipo' = 'provavel' and (x ->> 'dia')::date <= v_fim_mes)),
    'placar', jsonb_build_object(
      'dias_de_caixa', case when v_fixas > 0 then floor(greatest(v_saldo, 0) / (v_fixas / 30))::int end,
      'reserva', jsonb_build_object('meses', v_reserva_meses, 'meta', round(v_fixas * v_reserva_meses, 2),
                                    'guardada', v_reserva,
                                    'falta', round(greatest(v_fixas * v_reserva_meses - v_reserva, 0), 2)),
      'conversao_orcamentos_180d', v_conv,
      'prazo_medio_recebimento_180d', v_prazo),
    'reembolsos_ao_socio', v_reemb,
    'itens', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(v_itens) x
              where greatest((x ->> 'dia')::date, v_hoje) <= v_hoje + v_dias),
    'avisos', v_avisos
  );
end
$$;

-- 4. Contas da semana: as mesmas saídas, mais a fila por prioridade (grupos do dono) e os reembolsos à parte.
create or replace function public.contas_da_semana(p_hoje date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hoje date := coalesce(p_hoje, (now() at time zone 'America/Sao_Paulo')::date);
  v_prev jsonb;
  v_contas jsonb;
  v_fila jsonb;
begin
  v_prev := public.previsao_de_caixa(7, v_hoje);
  select coalesce(jsonb_agg(jsonb_build_object('dia', x ->> 'dia', 'descricao', x ->> 'descricao', 'valor', (x ->> 'valor')::numeric,
                                               'origem', x ->> 'origem', 'vencida', (x ->> 'dia')::date < v_hoje)
                            order by (x ->> 'dia')::date, x ->> 'descricao'), '[]')
    into v_contas
  from jsonb_array_elements(v_prev -> 'itens') x
  where x ->> 'tipo' = 'saida';
  v_fila := public.pagamentos_da_semana(v_hoje, v_hoje + 7);
  return jsonb_build_object(
    'de', v_hoje, 'ate', v_hoje + 7,
    'contas', v_contas,
    'total', (select coalesce(sum((c ->> 'valor')::numeric), 0) from jsonb_array_elements(v_contas) c),
    'por_prioridade', jsonb_build_object(
      'grupos', '{"1": "pessoas e impostos", "2": "o que corta serviço", "3": "fornecedor com boleto, cartão, empréstimo", "4": "o resto"}'::jsonb,
      'contas', v_fila -> 'contas'),
    'reembolsos_ao_socio', v_fila -> 'reembolsos',
    'saldo_hoje', v_prev -> 'saldo_inicial',
    'saldo_previsto_em_7_dias', v_prev -> 'saldo_em' -> '7',
    'primeiro_vermelho', v_prev -> 'primeiro_vermelho',
    'fecha', not exists (select 1 from jsonb_array_elements(v_prev -> 'dias') d where (d ->> 'saldo')::numeric < 0),
    'avisos', v_prev -> 'avisos'
  );
end
$$;

-- 5. Só o servidor chama.
revoke all on function public._previsao_eh_reembolso(text) from public, anon, authenticated;
revoke all on function public._previsao_itens(date, date) from public, anon, authenticated;
revoke all on function public.previsao_de_caixa(integer, date) from public, anon, authenticated;
revoke all on function public.contas_da_semana(date) from public, anon, authenticated;
grant execute on function public._previsao_eh_reembolso(text) to service_role;
grant execute on function public._previsao_itens(date, date) to service_role;
grant execute on function public.previsao_de_caixa(integer, date) to service_role;
grant execute on function public.contas_da_semana(date) to service_role;

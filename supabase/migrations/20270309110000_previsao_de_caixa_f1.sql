-- Previsão de caixa, fase 1, EM SOMBRA (plano da sessão de 09/12/2026, repassado com o pedido do dono: "Finalize o que dá
-- para finalizar, ande com o que dá para andar, revise o que dá para revisar").
--
-- O que cria (nada grava em dinheiro lançado, nada apaga, nada manda mensagem a ninguém):
--   · 5 chaves em app_settings (limite, reserva, horizonte, exclusões e o modo 'sombra');
--   · public.previsao_de_caixa(dias)      → saldo de hoje, dia a dia, primeiro dia vermelho e amarelo, meta do mês e placar;
--   · public.quem_cobrar()                → quem tem vencido para cobrar (fora: régua ativa, cobrado há 3 dias, em conversa);
--   · public.contas_da_semana()           → as contas e faturas de cartão dos próximos 7 dias e se o caixa fecha;
--   · public.previsao_caixa_retratos      → um retrato por dia (cron 07:05 de Brasília), para comparar com o que aconteceu.
-- As três leituras são só do servidor (service_role): o assistente e o conector as chamam pelas ferramentas de mesmo nome,
-- que conferem o cargo (administrador ou financeiro).
--
-- As regras (do plano):
--   · saldo inicial = o último saldo que cada banco informou (bank_balance_checks: C6, Nubank, InfinitePay; o Caixa em
--     dinheiro fica fora);
--   · saídas = contas a pagar em aberto no vencimento (vencida = hoje) + fatura de cada cartão: a última que o banco informou,
--     se ainda vence e falta pagar, e as seguintes ESTIMADAS pelo extrato do cartão (compras do ciclo menos estornos, menos o
--     que já foi pago a mais), porque o banco só informa a fatura depois de emitida;
--   · entradas certas = promessa de pagamento com data (collection_contacts 'payment_promised', a mais nova da cobrança, de
--     hoje em diante), 100% na data. "Agendado": o sistema ainda não tem onde guardar pagamento agendado; entra quando tiver;
--   · entradas prováveis = contas a receber em aberto × chance pela faixa: a vencer 90% no vencimento; vencida há 1–30 dias
--     70%, 31–60 50%, mais de 60 25%, todas na semana que vem (hoje + 7); saldo de OS em andamento (total menos o que já virou
--     conta a receber) a 90% na data de entrega (scheduled_end_at; sem data ou já passada, hoje + 7). Orçamento não aprovado
--     fica fora;
--   · fora da previsão e do quem_cobrar: as contas das OS em previsao_caixa_excluir_os (OS-00045 e OS-00046 da MP Motor
--     Homes, já pagas em dinheiro; o dono não quer registrar). Os lançamentos não mudam;
--   · limite = 1 semana de fixas (previsao_caixa_fixas_mensais × 7 / 30) + previsao_caixa_reserva. Vermelho = saldo previsto
--     negativo em algum dia; amarelo = abaixo do limite, mas positivo. O alerta olha os próximos previsao_caixa_horizonte_alerta
--     dias (14);
--   · meta do mês = o que precisa entrar no mês para terminar o mês no limite, contando só saídas e entradas certas; placar =
--     o que já entrou no mês (payments confirmados de contas a receber).
-- Limitação conhecida (aparece em "avisos"): não desconta o dinheiro de cliente que já entrou no banco e espera baixa no
-- Extrato (a tela desconta, pelo TypeScript); nesses casos a entrada conta duas vezes. Os 7 dias em sombra servem para medir.
--
-- Aplicar (CLAUDE.md do repositório, regra 1: dois passos, e a versão se registra à mão):
--   npx supabase db query --linked -f supabase/migrations/20270309110000_previsao_de_caixa_f1.sql
--   npx supabase db query --linked "insert into supabase_migrations.schema_migrations (version, name) values ('20270309110000', 'previsao_de_caixa_f1');"
-- Desligar o retrato diário: select cron.unschedule('previsao-caixa-retrato');

-- 1. As chaves (não regrava se já existirem: quem mudou o valor na tela fica com o seu).
insert into public.app_settings (key, value, description) values
  ('previsao_caixa_fixas_mensais', '14000', 'Previsão de caixa: gasto fixo do mês, em reais. O limite do alerta é 1 semana disso (× 7 / 30) mais a reserva.'),
  ('previsao_caixa_reserva', '0', 'Previsão de caixa: reserva guardada que o saldo não deve furar, em reais. Soma ao limite do alerta.'),
  ('previsao_caixa_horizonte_alerta', '14', 'Previsão de caixa: quantos dias à frente o alerta vermelho/amarelo olha.'),
  ('previsao_caixa_excluir_os', 'OS-00045,OS-00046', 'Previsão de caixa e quem_cobrar: OS cujas contas a receber ficam fora (separadas por vírgula). OS-00045 e OS-00046 (MP Motor Homes): pagas em dinheiro, o dono não quer registrar (09/12/2026).'),
  ('previsao_caixa_modo', 'sombra', 'Previsão de caixa: ''sombra'' = só calcula e guarda o retrato do dia (previsao_caixa_retratos); nada é mandado a ninguém.')
on conflict (key) do nothing;

-- 2. Leitura de uma chave numérica (texto ilegível = o padrão).
create or replace function public._previsao_cfg(p_chave text, p_padrao numeric)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v text;
begin
  select value into v from public.app_settings where key = p_chave;
  if v is null or btrim(v) !~ '^-?[0-9]+([.,][0-9]+)?$' then
    return p_padrao;
  end if;
  return replace(btrim(v), ',', '.')::numeric;
end
$$;

-- 3. As OS fora da previsão.
create or replace function public._previsao_os_excluidas()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(upper(btrim(x))) filter (where btrim(x) <> ''), '{}')
  from public.app_settings s, unnest(string_to_array(s.value, ',')) x
  where s.key = 'previsao_caixa_excluir_os'
$$;

-- 4. Chance de receber pela faixa de atraso (dias depois do vencimento; <= 0 = a vencer).
create or replace function public._previsao_chance(p_dias_de_atraso integer)
returns numeric
language sql
immutable
as $$
  select case
    when p_dias_de_atraso <= 0 then 0.90
    when p_dias_de_atraso <= 30 then 0.70
    when p_dias_de_atraso <= 60 then 0.50
    else 0.25
  end
$$;

-- 5. Faturas de cartão: a informada pelo banco que ainda falta pagar e as próximas, estimadas pelo extrato do cartão.
create or replace function public._previsao_faturas_do_cartao(p_hoje date, p_ate date)
returns table (cartao text, fechamento date, vencimento date, valor numeric, origem text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  u record;
  k integer;
  v_de date;
  v_fecha date;
  v_vence date;
  v_compras numeric;
  v_pagos numeric;
  v_sobra numeric;
  v_valor numeric;
begin
  for u in
    select distinct on (f.bank_connection_id)
      f.bank_connection_id, f.fechamento, f.vencimento, coalesce(f.total, 0) total, coalesce(f.pago, 0) pago,
      split_part(coalesce(bc.label, 'Cartão'), ' ', 1) nome
    from public.cartao_faturas_do_banco f
    join public.bank_connections bc on bc.id = f.bank_connection_id and bc.active
    where f.fechamento is not null and f.vencimento is not null
    order by f.bank_connection_id, f.vencimento desc
  loop
    -- A última que o banco informou, se ainda vence e falta pagar.
    if u.vencimento >= p_hoje and u.vencimento <= p_ate and u.total - u.pago > 0.005 then
      cartao := u.nome; fechamento := u.fechamento; vencimento := u.vencimento; valor := round(u.total - u.pago, 2);
      origem := 'informada pelo banco';
      return next;
    end if;
    -- O que entrou de pagamento no cartão depois do fechamento e passou do que o banco contou como pago: adiantamento.
    select coalesce(sum(t.amount), 0) into v_pagos
    from public.bank_transactions t
    where t.bank_connection_id = u.bank_connection_id and t.source_type = 'credit_card' and t.transaction_type = 'credit'
      and t.transaction_date > u.fechamento and t.transaction_date <= p_hoje
      and coalesce(t.dismissed_kind, '') not in ('duplicata', 'estornada')
      and (t.dismissed_kind = 'mecanica_cartao' or t.description ~* 'pagamento|pgto');
    v_sobra := greatest(v_pagos - u.pago, 0);
    for k in 1..3 loop
      v_de := (u.fechamento + make_interval(months => k - 1))::date;
      v_fecha := (u.fechamento + make_interval(months => k))::date;
      v_vence := (u.vencimento + make_interval(months => k))::date;
      select coalesce(sum(case when t.transaction_type = 'debit' then t.amount else -t.amount end), 0) into v_compras
      from public.bank_transactions t
      where t.bank_connection_id = u.bank_connection_id and t.source_type = 'credit_card'
        and t.transaction_date > v_de and t.transaction_date <= v_fecha
        and coalesce(t.dismissed_kind, '') not in ('duplicata', 'estornada')
        and not (t.transaction_type = 'credit' and (t.dismissed_kind = 'mecanica_cartao' or t.description ~* 'pagamento|pgto'));
      v_compras := greatest(v_compras, 0);
      v_valor := greatest(v_compras - v_sobra, 0);
      v_sobra := greatest(v_sobra - v_compras, 0);
      if v_vence >= p_hoje and v_vence <= p_ate and v_valor > 0.005 then
        cartao := u.nome; fechamento := v_fecha; vencimento := v_vence; valor := round(v_valor, 2);
        origem := case when v_fecha < p_hoje then 'estimada pelo extrato (fechou; o banco ainda não informou)'
                       else 'estimada pelo extrato (ciclo aberto: compras até hoje)' end;
        return next;
      end if;
    end loop;
  end loop;
end
$$;

-- 6. Os itens da previsão (um por conta, fatura, promessa ou OS), de hoje até p_ate. Vencido aparece com o dia real; quem
--    monta o dia a dia o põe em hoje (saída) ou na semana que vem (entrada provável, já com o dia aqui).
create or replace function public._previsao_itens(p_hoje date, p_ate date)
returns table (dia date, tipo text, valor numeric, valor_cheio numeric, chance numeric, descricao text, origem text,
               client_id uuid, ref text)
language sql
stable
security definer
set search_path = public
as $$
  with excl as (select public._previsao_os_excluidas() os),
  rec as (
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
  )
  -- saídas: contas a pagar
  select p.due_date, 'saida', round(p.balance_amount, 2), round(p.balance_amount, 2), 1.0::numeric,
         coalesce(nullif(btrim(p.supplier_name), ''), nullif(btrim(p.description), ''), 'conta a pagar'),
         case when p.due_date < p_hoje then 'conta a pagar vencida' else 'conta a pagar' end, null::uuid, 'payable:' || p.id
  from public.payables p
  where p.status = 'pending' and coalesce(p.balance_amount, 0) > 0.005 and p.due_date <= p_ate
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

-- 7. O dia a dia, a partir do saldo e dos itens. Pura (só os parâmetros): é o que o teste exercita com números inventados.
create or replace function public._previsao_montar(p_saldo numeric, p_itens jsonb, p_hoje date, p_dias integer,
                                                   p_limite numeric, p_horizonte integer)
returns jsonb
language sql
immutable
as $$
  with d as (
    select (p_hoje + g)::date dia, g from generate_series(0, greatest(p_dias, 0)) g
  ),
  i as (
    select greatest((x ->> 'dia')::date, p_hoje) dia, x ->> 'tipo' tipo, coalesce((x ->> 'valor')::numeric, 0) valor
    from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) x
  ),
  por_dia as (
    select d.dia, d.g,
           coalesce(sum(i.valor) filter (where i.tipo = 'certa'), 0) certas,
           coalesce(sum(i.valor) filter (where i.tipo = 'provavel'), 0) provaveis,
           coalesce(sum(i.valor) filter (where i.tipo = 'saida'), 0) saidas
    from d left join i on i.dia = d.dia
    group by d.dia, d.g
  ),
  corrido as (
    select p.*,
           round(p_saldo + sum(p.certas + p.provaveis - p.saidas) over (order by p.g), 2) saldo,
           round(p_saldo + sum(p.certas - p.saidas) over (order by p.g), 2) saldo_conservador
    from por_dia p
  ),
  dc as (
    select c.*, case when c.saldo < 0 then 'vermelho' when c.saldo < p_limite then 'amarelo' else 'verde' end cor
    from corrido c
  )
  select jsonb_build_object(
    'saldo_inicial', round(p_saldo, 2),
    'limite', round(p_limite, 2),
    'horizonte_alerta', p_horizonte,
    'alerta', case
      when exists (select 1 from dc where cor = 'vermelho' and g <= p_horizonte) then 'vermelho'
      when exists (select 1 from dc where cor = 'amarelo' and g <= p_horizonte) then 'amarelo'
      else 'verde' end,
    'primeiro_vermelho', (select min(dia) from dc where cor = 'vermelho'),
    'primeiro_amarelo', (select min(dia) from dc where cor = 'amarelo'),
    'saldo_em', jsonb_build_object(
      '7', (select saldo from dc where g = 7),
      '15', (select saldo from dc where g = 15),
      '30', (select saldo from dc where g = 30),
      'fim', (select saldo from dc order by g desc limit 1)),
    'totais', jsonb_build_object(
      'entradas_certas', (select coalesce(sum(certas), 0) from dc),
      'entradas_provaveis', (select coalesce(sum(provaveis), 0) from dc),
      'saidas', (select coalesce(sum(saidas), 0) from dc)),
    'dias', (select jsonb_agg(jsonb_build_object(
               'dia', dia, 'entradas_certas', certas, 'entradas_provaveis', provaveis, 'saidas', saidas,
               'saldo', saldo, 'saldo_conservador', saldo_conservador, 'cor', cor) order by g) from dc)
  )
$$;

-- 8. A previsão.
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
  v_horizonte integer := public._previsao_cfg('previsao_caixa_horizonte_alerta', 14)::integer;
  v_limite numeric;
  v_itens jsonb;
  v_out jsonb;
  v_recebido numeric;
  v_ate_fim_mes numeric;
  v_falta numeric;
  v_avisos jsonb := '[]'::jsonb;
  v_velho text;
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

  -- Meta do mês: quanto precisa entrar no mês para terminar no limite, contando só saídas e certas; placar = o que entrou.
  select coalesce(sum(p.amount), 0) into v_recebido
  from public.payments p
  where p.receivable_id is not null and p.status = 'confirmed'
    and p.payment_date >= date_trunc('month', v_hoje)::date and p.payment_date <= v_hoje;
  select v_saldo + coalesce(sum(case when (x ->> 'tipo') = 'certa' then (x ->> 'valor')::numeric
                                     when (x ->> 'tipo') = 'saida' then -(x ->> 'valor')::numeric else 0 end), 0)
    into v_ate_fim_mes
  from jsonb_array_elements(v_itens) x
  where greatest((x ->> 'dia')::date, v_hoje) <= v_fim_mes;
  v_falta := greatest(v_limite - v_ate_fim_mes, 0);

  v_avisos := v_avisos || to_jsonb('Não desconta o dinheiro de cliente que já entrou no banco e espera baixa no Extrato: essa entrada pode contar duas vezes.'::text);
  if exists (select 1 from jsonb_array_elements(v_itens) x where x ->> 'origem' like 'estimada%') then
    v_avisos := v_avisos || to_jsonb('Fatura de cartão estimada pelo extrato do cartão (o banco ainda não informou o valor).'::text);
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
      'meta', round(v_recebido + v_falta, 2),
      'recebido', round(v_recebido, 2),
      'falta', round(v_falta, 2),
      'provaveis_ate_o_fim', (select coalesce(sum((x ->> 'valor')::numeric), 0) from jsonb_array_elements(v_itens) x
                               where x ->> 'tipo' = 'provavel' and (x ->> 'dia')::date <= v_fim_mes)),
    'itens', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(v_itens) x
              where greatest((x ->> 'dia')::date, v_hoje) <= v_hoje + v_dias),
    'avisos', v_avisos
  );
end
$$;

-- 9. Quem cobrar: clientes com conta vencida, fora quem já está sendo cuidado.
create or replace function public.quem_cobrar(p_hoje date default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with h as (select coalesce(p_hoje, (now() at time zone 'America/Sao_Paulo')::date) hoje,
                    now() - interval '3 days' desde),
  excl as (select public._previsao_os_excluidas() os),
  venc as (
    select r.client_id, coalesce(c.name, 'cliente sem nome') cliente, r.id, r.balance_amount saldo,
           (select hoje from h) - r.due_date atraso
    from public.receivables r
    left join public.clients c on c.id = r.client_id
    left join public.service_orders so on so.id = r.service_order_id
    where r.status in ('pending', 'partially_paid') and coalesce(r.balance_amount, 0) > 0.005
      and r.due_date < (select hoje from h) and r.client_id is not null
      and (so.service_order_number is null or upper(so.service_order_number) <> all(public._previsao_os_excluidas()))
  ),
  por_cliente as (
    select client_id, min(cliente) cliente, count(*) contas, round(sum(saldo), 2) total, max(atraso) maior_atraso,
           round(sum(saldo * public._previsao_chance(atraso)), 2) provavel
    from venc group by client_id
  ),
  motivo as (
    select p.*,
      case
        when exists (select 1 from public.cobranca_reguas g
                     where g.client_id = p.client_id and g.encerrada_em is null and g.status not in ('parada', 'encerrada'))
          then 'régua de cobrança ativa'
        when exists (select 1 from public.cobranca_reguas g where g.client_id = p.client_id and g.cobrado_a_mao_em >= (select desde from h))
          or exists (select 1 from public.collections col where col.client_id = p.client_id and col.last_auto_sent_at >= (select desde from h))
          or exists (select 1 from public.collection_contacts cc join public.collections col on col.id = cc.collection_id
                     where col.client_id = p.client_id and cc.created_at >= (select desde from h))
          or exists (select 1 from public.receivables r where r.client_id = p.client_id and r.reminder_sent_at >= (select desde from h))
          then 'cobrado nos últimos 3 dias'
        when exists (select 1 from public.whatsapp_messages m where m.client_id = p.client_id and m.occurred_at >= (select desde from h))
          then 'em conversa no WhatsApp (últimos 3 dias)'
      end motivo
    from por_cliente p
  )
  select jsonb_build_object(
    'hoje', (select hoje from h),
    'cobrar', coalesce((select jsonb_agg(jsonb_build_object('cliente', cliente, 'client_id', client_id, 'contas', contas,
                         'total_vencido', total, 'maior_atraso_dias', maior_atraso, 'provavel_de_entrar', provavel)
                         order by provavel desc, total desc) from motivo where motivo is null), '[]'),
    'fora', coalesce((select jsonb_agg(jsonb_build_object('cliente', cliente, 'total_vencido', total, 'motivo', motivo)
                       order by total desc) from motivo where motivo is not null), '[]'),
    'excluidas', to_jsonb((select os from excl))
  )
$$;

-- 10. As contas da semana: o que vence nos próximos 7 dias (e o vencido) e se o caixa fecha.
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
begin
  v_prev := public.previsao_de_caixa(7, v_hoje);
  select coalesce(jsonb_agg(jsonb_build_object('dia', x ->> 'dia', 'descricao', x ->> 'descricao', 'valor', (x ->> 'valor')::numeric,
                                               'origem', x ->> 'origem', 'vencida', (x ->> 'dia')::date < v_hoje)
                            order by (x ->> 'dia')::date, x ->> 'descricao'), '[]')
    into v_contas
  from jsonb_array_elements(v_prev -> 'itens') x
  where x ->> 'tipo' = 'saida';
  return jsonb_build_object(
    'de', v_hoje, 'ate', v_hoje + 7,
    'contas', v_contas,
    'total', (select coalesce(sum((c ->> 'valor')::numeric), 0) from jsonb_array_elements(v_contas) c),
    'saldo_hoje', v_prev -> 'saldo_inicial',
    'saldo_previsto_em_7_dias', v_prev -> 'saldo_em' -> '7',
    'primeiro_vermelho', v_prev -> 'primeiro_vermelho',
    'fecha', not exists (select 1 from jsonb_array_elements(v_prev -> 'dias') d where (d ->> 'saldo')::numeric < 0),
    'avisos', v_prev -> 'avisos'
  );
end
$$;

-- 11. O retrato do dia (sombra).
create table if not exists public.previsao_caixa_retratos (
  dia date primary key,
  gerado_em timestamptz not null default now(),
  saldo_inicial numeric,
  alerta text,
  primeiro_vermelho date,
  primeiro_amarelo date,
  saldo_7 numeric,
  saldo_15 numeric,
  saldo_30 numeric,
  previsao jsonb not null,
  quem_cobrar jsonb
);
alter table public.previsao_caixa_retratos enable row level security;
drop policy if exists "financeiro le os retratos da previsao" on public.previsao_caixa_retratos;
create policy "financeiro le os retratos da previsao" on public.previsao_caixa_retratos
  for select to authenticated using (public.is_admin_or_financial((select auth.uid())));
revoke all on table public.previsao_caixa_retratos from anon;
revoke insert, update, delete, truncate on table public.previsao_caixa_retratos from authenticated;
comment on table public.previsao_caixa_retratos is
  'Previsão de caixa em sombra (09/12/2026): um retrato por dia de previsao_de_caixa(30) e quem_cobrar(), para comparar depois com o que aconteceu. Só o servidor grava.';

create or replace function public.previsao_caixa_retratar()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v jsonb;
begin
  if exists (select 1 from public.previsao_caixa_retratos where dia = v_hoje) then
    return 'já retratado hoje';
  end if;
  v := public.previsao_de_caixa(30, v_hoje);
  insert into public.previsao_caixa_retratos (dia, saldo_inicial, alerta, primeiro_vermelho, primeiro_amarelo,
                                              saldo_7, saldo_15, saldo_30, previsao, quem_cobrar)
  values (v_hoje, (v ->> 'saldo_inicial')::numeric, v ->> 'alerta', (v ->> 'primeiro_vermelho')::date,
          (v ->> 'primeiro_amarelo')::date, (v -> 'saldo_em' ->> '7')::numeric, (v -> 'saldo_em' ->> '15')::numeric,
          (v -> 'saldo_em' ->> '30')::numeric, v, public.quem_cobrar(v_hoje))
  on conflict (dia) do nothing;
  return 'retratado ' || v_hoje;
end
$$;

-- 12. Só o servidor chama.
revoke all on function public._previsao_cfg(text, numeric) from public, anon, authenticated;
revoke all on function public._previsao_os_excluidas() from public, anon, authenticated;
revoke all on function public._previsao_chance(integer) from public, anon, authenticated;
revoke all on function public._previsao_faturas_do_cartao(date, date) from public, anon, authenticated;
revoke all on function public._previsao_itens(date, date) from public, anon, authenticated;
revoke all on function public._previsao_montar(numeric, jsonb, date, integer, numeric, integer) from public, anon, authenticated;
revoke all on function public.previsao_de_caixa(integer, date) from public, anon, authenticated;
revoke all on function public.quem_cobrar(date) from public, anon, authenticated;
revoke all on function public.contas_da_semana(date) from public, anon, authenticated;
revoke all on function public.previsao_caixa_retratar() from public, anon, authenticated;
grant execute on function public.previsao_de_caixa(integer, date) to service_role;
grant execute on function public.quem_cobrar(date) to service_role;
grant execute on function public.contas_da_semana(date) to service_role;
grant execute on function public.previsao_caixa_retratar() to service_role;

-- 13. O retrato diário, 07:05 de Brasília (depois da busca das 6h nos bancos).
select cron.schedule('previsao-caixa-retrato', '5 10 * * *', $c$select public.previsao_caixa_retratar()$c$);

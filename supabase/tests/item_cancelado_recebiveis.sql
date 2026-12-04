-- Prova: item cancelado, F2 — contas a receber em SQL (PLANO §3.5; migration 20270305110000_item_cancelado_f2_porta).
--
-- A porta chama private.os_recebiveis_redistribuir (a mesma do os_item_alterar) com marineflow.recebivel_zerado =
-- 'cancelar' só em volta dela: a conta pendente sem pagamento que ficaria em R$ 0 vai a 'cancelled' (com a cobrança
-- aberta dela) em vez da recusa MF003, que segue valendo fora da porta.
--
--   C1  cobertura completa: o quitado não muda; o pendente fica com o resto; Σ das contas vivas = total; a cobrança aberta
--       acompanha o saldo
--   C2  pendente sem pagamento que ficaria em R$ 0: vai a 'cancelled' (valor guardado), a cobrança enviada também (com
--       nota), aviso de perda real; Σ das não canceladas = total
--   C3  a chave é só da porta: sem ela a mesma redistribuição recusa com MF003; com ela cancela
--   C4  cobertura parcial (só o sinal): o sinal encolhe na proporção do total
--   C5  piso individual: o pendente com pagamento não desce abaixo do pago; Σ das contas não passa do total
--   C6  reativar: o pendente cresce de volta (Σ = total)
--   C7  reativar sem conta em aberto: aviso "Crie a cobrança" (perda real) e nada inventado
--   C8  item 6 ponta a ponta: sinal pago, desconto e imposto em R$, cancelar 1 peça e 1 serviço: Σ das contas não
--       canceladas = grand_total = Σ das linhas vivas − desconto + imposto
--   C10 revisão F2 (5): o cancelar cancelou a única conta; reativar avisa "Crie a cobrança" (perda real)
--   C11 revisão F2 (6): conta quitada sem pagamento novo — a cobrança aberta vai a cancelada com nota, sem paid_at falso
--   C12 revisão F2 (11): cobertura parcial que vira completa — aviso de que a conclusão entrou nas contas
--   C13 rodada 2 (4): todas as contas canceladas e o total DESCE: sem o "O total subiu… Crie a cobrança" (frase falsa)
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; a partir do repositório principal, que é o linkado)
--   npx supabase@2.111.0 db query --linked -f supabase/tests/item_cancelado_recebiveis.sql --output json
-- Seguro em produção: tudo nasce aqui; termina em ROLLBACK. Todas as linhas têm de dar ok = true.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '120s';

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;
create temp table _ids (nome text primary key, id uuid) on commit drop;

-- ── helpers da transação (somem no rollback) ────────────────────────────────────────────────
create function pg_temp._letras(n integer) returns text language sql volatile as $$
  select translate(substr(md5(random()::text || clock_timestamp()::text), 1, n), '0123456789', 'ghijklmnop')
$$;

create function pg_temp._id(p_nome text) returns uuid language sql stable as $$
  select id from _ids where nome = p_nome
$$;

create function pg_temp._usuario(p_role text) returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.app_users (id, full_name, email, role, active)
  values (v_id, 'Teste porta item cancelado (' || p_role || ')', 'teste-porta-item-' || v_id || '@teste.invalido', p_role, true);
  return v_id;
end $$;

create function pg_temp._numero_livre() returns text language plpgsql as $$
declare
  v_num integer := 900000 + floor(random() * 99000)::integer;
begin
  while exists (select 1 from public.service_orders where service_order_number = 'OS-' || v_num) loop
    v_num := v_num + 1;
  end loop;
  return 'OS-' || v_num;
end $$;

create function pg_temp._os(p_status text default 'approved') returns uuid language plpgsql as $$
declare
  v_os uuid;
begin
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at)
  values (pg_temp._numero_livre(), pg_temp._id('cliente'), pg_temp._id('barco'), p_status,
          case when p_status = 'draft' then 'draft' else 'approved' end,
          case when p_status = 'draft' then null else now() end)
  returning id into v_os;
  return v_os;
end $$;

create function pg_temp._servico(p_os uuid, p_nome text, p_qtd numeric, p_preco numeric) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.service_order_services (service_order_id, name_snapshot, billing_unit_snapshot, quantity,
                                             unit_price_snapshot, line_total, discount_pct, discount_amount,
                                             created_at, updated_at)
  values (p_os, p_nome, 'hour', p_qtd, p_preco, round(p_qtd * p_preco, 2), 0, 0, clock_timestamp(), clock_timestamp())
  returning id into v_id;
  perform public.recalc_so_totals(p_os);
  return v_id;
end $$;

create function pg_temp._peca(p_os uuid, p_qtd numeric, p_preco numeric, p_servico uuid default null,
                              p_produto uuid default null) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.service_order_parts (service_order_id, product_id, quantity, unit_cost_snapshot, line_total_cost,
                                          unit_sale_snapshot, line_total_sale, service_order_service_id, created_at)
  values (p_os, coalesce(p_produto, pg_temp._id('produto')), p_qtd, 10, p_qtd * 10, p_preco, round(p_qtd * p_preco, 2),
          p_servico, clock_timestamp())
  returning id into v_id;
  perform public.recalc_so_totals(p_os);
  return v_id;
end $$;

-- executa uma chamada como alguém ('' = sem login); erro vira {erro, frase}
create function pg_temp._p(p_sql text, p_quem text default 'fin') returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(pg_temp._id(p_quem)::text, ''), true);
  execute p_sql into v;
  perform set_config('request.jwt.claim.sub', '', true);
  return v;
exception when others then
  perform set_config('request.jwt.claim.sub', '', true);
  return jsonb_build_object('erro', sqlstate, 'frase', sqlerrm);
end $$;

create function pg_temp._canc(p_itens uuid[], p_resp jsonb default '{}', p_simular boolean default false,
                              p_conferir text default null, p_quem text default 'fin', p_motivo text default null)
returns jsonb language sql as $$
  select pg_temp._p(format('select public.os_item_cancelar(%L::uuid[], %L, %L::jsonb, %L::boolean, %L)',
                           p_itens, p_motivo, p_resp, p_simular, p_conferir), p_quem)
$$;

create function pg_temp._reat(p_itens uuid[], p_resp jsonb default '{}', p_simular boolean default false,
                              p_conferir text default null, p_quem text default 'fin')
returns jsonb language sql as $$
  select pg_temp._p(format('select public.os_item_reativar(%L::uuid[], %L::jsonb, %L::boolean, %L)',
                           p_itens, p_resp, p_simular, p_conferir), p_quem)
$$;

-- o interruptor (só o administrador mexe): 'on', 'off' ou null (apaga a chave)
create function pg_temp._interruptor(p_valor text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', pg_temp._id('admin')::text, true);
  if p_valor is null then
    delete from public.app_settings where key = 'item_cancelado';
  else
    insert into public.app_settings (key, value) values ('item_cancelado', p_valor)
    on conflict (key) do update set value = excluded.value;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- o que um cancelar/reativar deixaria de rastro numa OS
create function pg_temp._rastro(p_os uuid) returns text language sql volatile as $$
  select concat_ws(' | ',
    'vitrine ' || (select count(*) from public.service_order_itens_cancelados where service_order_id = p_os),
    'retrato ' || (select count(*) || '/' || count(reativado_em) || '/' || count(apagado_em) from private.itens_cancelados_retrato where service_order_id = p_os),
    'audit ' || (select count(*) from public.audit_log where doc_id = p_os or record_id = p_os or triggered_by_id = p_os),
    'contas ' || (select md5(coalesce(string_agg(to_jsonb(r)::text, '' order by r.id), '')) from public.receivables r where r.service_order_id = p_os),
    'cobrancas ' || (select md5(coalesce(string_agg(to_jsonb(c)::text, '' order by c.id), '')) from public.collections c where c.service_order_id = p_os),
    'os ' || (select md5(to_jsonb(so)::text) from public.service_orders so where so.id = p_os),
    'servicos ' || (select md5(coalesce(string_agg(to_jsonb(s)::text, '' order by s.id), '')) from public.service_order_services s where s.service_order_id = p_os),
    'pecas ' || (select md5(coalesce(string_agg(to_jsonb(s)::text, '' order by s.id), '')) from public.service_order_parts s where s.service_order_id = p_os))
$$;

create function pg_temp._conta(p_os uuid, p_valor numeric, p_pago numeric default 0, p_desc text default 'Parcela')
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.receivables (client_id, service_order_id, description, issue_date, due_date, amount, paid_amount,
                                  balance_amount, status)
  values (pg_temp._id('cliente'), p_os, p_desc, current_date, current_date + 10, p_valor, p_pago, p_valor - p_pago,
          case when p_pago >= p_valor then 'paid' when p_pago > 0 then 'partially_paid' else 'pending' end)
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp._erro_sql(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp._erro_sql_desfeito(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  raise exception using errcode = 'MF001', message = 'desfaz';
exception
  when sqlstate 'MF001' then return 'passou';
  when others then return sqlstate || ' ' || sqlerrm;
end $$;

-- erro esperado: {erro, frase} com o código e a frase (like)
create function pg_temp._recusou(r jsonb, p_cod text, p_frase text default '%') returns boolean language sql immutable as $$
  select coalesce(r ->> 'erro' = p_cod and r ->> 'frase' like p_frase, false)
$$;
create function pg_temp._gravou(r jsonb) returns boolean language sql immutable as $$
  select coalesce(r ->> 'erro' is null and (r ->> 'gravado')::boolean, false)
$$;

insert into _ids values ('admin', pg_temp._usuario('admin')), ('fin', pg_temp._usuario('financial')),
                        ('tec', pg_temp._usuario('technician'));
do $$
declare
  v_cli uuid;
  v_ves uuid;
  v_prod uuid;
begin
  insert into public.clients (type, name) values ('individual', 'Cliente Teste Porta ' || pg_temp._letras(6)) returning id into v_cli;
  insert into public.vessels (client_id, name) values (v_cli, 'Barco' || pg_temp._letras(8)) returning id into v_ves;
  insert into public.products (name, sku, cost_price, sale_price, unit)
  values ('Peça teste porta ' || pg_temp._letras(6), 'SKU-' || upper(pg_temp._letras(6)), 10, 75, 'un') returning id into v_prod;
  insert into _ids values ('cliente', v_cli), ('barco', v_ves), ('produto', v_prod);
end $$;
select pg_temp._interruptor('on');

create function pg_temp._vivas(p_os uuid) returns numeric language sql stable as $$
  select coalesce(sum(amount), 0) from public.receivables where service_order_id = p_os and status is distinct from 'cancelled'
$$;
create function pg_temp._total(p_os uuid) returns numeric language sql stable as $$
  select grand_total from public.service_orders where id = p_os
$$;

-- ═══ C1 cobertura completa ══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_sinal uuid; v_saldo uuid; v_cob uuid;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  v_sinal := pg_temp._conta(v_os, 300, 300, 'Sinal');
  v_saldo := pg_temp._conta(v_os, 700, 0, 'Saldo');
  insert into public.collections (client_id, service_order_id, receivable_id, amount, due_date, status)
  values (pg_temp._id('cliente'), v_os, v_saldo, 700, current_date + 10, 'pending') returning id into v_cob;
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('C1 cobertura completa: sinal quitado fica 300; saldo 700 → 300; Σ = total 600; cobrança acompanha',
    pg_temp._gravou(r1)
    and (select amount from public.receivables where id = v_sinal) = 300
    and (select (amount, status) from public.receivables where id = v_saldo) = (300::numeric, 'pending'::text)
    and pg_temp._vivas(v_os) = pg_temp._total(v_os) and pg_temp._total(v_os) = 600
    and (select amount from public.collections where id = v_cob) = 300
    and jsonb_array_length(r1 -> 'recebiveis') = 1 and (r1 -> 'recebiveis' -> 0 ->> 'para')::numeric = 300,
    left(r1::text, 900));
exception when others then
  insert into _resultado values ('C1', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C2 pendente zerado vai a cancelled ═════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_sinal uuid; v_saldo uuid; v_cob uuid;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  v_sinal := pg_temp._conta(v_os, 600, 600, 'Sinal');
  v_saldo := pg_temp._conta(v_os, 400, 0, 'Saldo');
  insert into public.collections (client_id, service_order_id, receivable_id, amount, due_date, status)
  values (pg_temp._id('cliente'), v_os, v_saldo, 400, current_date + 10, 'sent') returning id into v_cob;
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('C2 pendente zerado: conta "cancelled" (valor 400 guardado), cobrança enviada cancelada com nota, aviso de perda real; Σ = 600',
    pg_temp._gravou(r1) and (r1 ->> 'perda_real')::boolean
    and (select (amount, status, balance_amount) from public.receivables where id = v_saldo) = (400::numeric, 'cancelled'::text, 0::numeric)
    and (select amount from public.receivables where id = v_sinal) = 600
    and (select status from public.collections where id = v_cob) = 'cancelled'
    and (select notes from public.collections where id = v_cob) like '%Cancelada: a conta foi cancelada junto com o item cancelado.'
    and pg_temp._vivas(v_os) = pg_temp._total(v_os) and pg_temp._total(v_os) = 600
    and exists (select 1 from jsonb_array_elements(r1 -> 'avisos') a
                 where a ->> 'texto' = 'a conta "Saldo" foi cancelada: o que o cliente já pagou cobre o novo total' and (a ->> 'perda_real')::boolean)
    and exists (select 1 from jsonb_array_elements(r1 -> 'recebiveis') x where x ->> 'status' = 'cancelled' and (x ->> 'para')::numeric = 0)
    and exists (select 1 from public.audit_log where record_id = v_saldo and action = 'cascade_update'
                   and new_value ->> 'status' = 'cancelled'),
    left(r1::text, 900));
exception when others then
  insert into _resultado values ('C2', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C3 a chave é só da porta ═══════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_saldo uuid;
  v_sem text; v_com text;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  perform pg_temp._conta(v_os, 600, 600, 'Sinal');
  v_saldo := pg_temp._conta(v_os, 400, 0, 'Saldo');
  delete from public.service_order_services where id = v_s;
  perform public.recalc_so_totals(v_os);
  v_sem := pg_temp._erro_sql_desfeito(format('select private.os_recebiveis_redistribuir(%L, 1000, null)', v_os));
  perform set_config('marineflow.recebivel_zerado', 'cancelar', true);
  v_com := pg_temp._erro_sql(format('select private.os_recebiveis_redistribuir(%L, 1000, null)', v_os));
  perform set_config('marineflow.recebivel_zerado', '', true);
  insert into _resultado values ('C3 sem a chave da porta a redistribuição recusa (MF003) como antes; com ela, cancela a conta',
    v_sem like 'MF003 %ficaria zerada' and v_com is null
    and (select status from public.receivables where id = v_saldo) = 'cancelled',
    concat_ws(' || ', v_sem, coalesce(v_com, 'passou')));
exception when others then
  perform set_config('marineflow.recebivel_zerado', '', true);
  insert into _resultado values ('C3', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C4 cobertura parcial ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_sinal uuid;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  v_sinal := pg_temp._conta(v_os, 500, 0, 'Sinal');
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('C4 cobertura parcial: o sinal de 500 encolhe na proporção (300), não vira 100% do total',
    pg_temp._gravou(r1) and (select amount from public.receivables where id = v_sinal) = 300 and pg_temp._total(v_os) = 600,
    left(r1::text, 600));
exception when others then
  insert into _resultado values ('C4', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C5 piso individual ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_a uuid; v_b uuid; v_c uuid;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  v_a := pg_temp._conta(v_os, 400, 350, 'Parcela 1');
  v_b := pg_temp._conta(v_os, 300, 0, 'Parcela 2');
  v_c := pg_temp._conta(v_os, 300, 0, 'Parcela 3');
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('C5 piso individual: a parcela com 350 pagos fica 350; as outras 125 + 125; Σ = 600 (não passa do total)',
    pg_temp._gravou(r1)
    and (select amount from public.receivables where id = v_a) = 350
    and (select amount from public.receivables where id = v_b) + (select amount from public.receivables where id = v_c) = 250
    and pg_temp._vivas(v_os) = 600 and pg_temp._total(v_os) = 600,
    left(r1::text, 900));
exception when others then
  insert into _resultado values ('C5', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C6 e C7 reativar ═══════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os('approved'); v_b uuid := pg_temp._os('approved');
  v_sa uuid; v_sb uuid; v_saldo uuid;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
begin
  perform pg_temp._servico(v_a, 'Fica', 1, 600);
  v_sa := pg_temp._servico(v_a, 'Vai e volta', 1, 400);
  perform pg_temp._conta(v_a, 300, 300, 'Sinal');
  v_saldo := pg_temp._conta(v_a, 700, 0, 'Saldo');
  r1 := pg_temp._canc(array[v_sa]);
  r2 := pg_temp._reat(array[v_sa]);
  insert into _resultado values ('C6 reativar: o saldo volta a 700 e Σ = total 1000',
    pg_temp._gravou(r1) and pg_temp._gravou(r2)
    and (select amount from public.receivables where id = v_saldo) = 700 and pg_temp._vivas(v_a) = 1000 and pg_temp._total(v_a) = 1000,
    left(r2::text, 600));

  perform pg_temp._servico(v_b, 'Fica', 1, 600);
  v_sb := pg_temp._servico(v_b, 'Vai e volta', 1, 400);
  perform pg_temp._conta(v_b, 600, 600, 'Sinal');
  perform pg_temp._conta(v_b, 400, 0, 'Saldo');
  r3 := pg_temp._canc(array[v_sb]);
  r4 := pg_temp._reat(array[v_sb]);
  insert into _resultado values ('C7 reativar sem conta em aberto: aviso "Crie a cobrança" (perda real); nenhuma conta inventada',
    pg_temp._gravou(r3) and pg_temp._gravou(r4) and (r4 ->> 'perda_real')::boolean
    and exists (select 1 from jsonb_array_elements(r4 -> 'avisos') a
                 where a ->> 'texto' like 'O total subiu e não há conta em aberto: faltam R$ 400,00 sem cobrança. Crie a cobrança.'
                   and (a ->> 'perda_real')::boolean)
    and pg_temp._vivas(v_b) = 600 and pg_temp._total(v_b) = 1000
    and (select count(*) from public.receivables where service_order_id = v_b) = 2,
    left(r4::text, 900));
exception when others then
  insert into _resultado values ('C6/C7', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C8 item 6 ponta a ponta ════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s2 uuid; v_p uuid; v_sinal uuid; v_saldo uuid;
  v_linhas numeric;
  r0 jsonb; r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 1000);
  v_s2 := pg_temp._servico(v_os, 'Sai serviço', 1, 500);
  v_p := pg_temp._peca(v_os, 2, 250);
  update public.service_orders set discount_amount = 200, tax_pct = null, tax_amount = 90 where id = v_os;
  perform public.recalc_so_totals(v_os);
  v_sinal := pg_temp._conta(v_os, 945, 945, 'Sinal');
  v_saldo := pg_temp._conta(v_os, 945, 0, 'Saldo');
  r0 := pg_temp._canc(array[v_s2, v_p]);
  r1 := pg_temp._canc(array[v_s2, v_p], '{"desconto": "manter_percentual", "imposto": "proporcional"}');
  select coalesce((select sum(line_total) from public.service_order_services where service_order_id = v_os), 0)
       + coalesce((select sum(line_total_sale) from public.service_order_parts where service_order_id = v_os), 0)
    into v_linhas;
  insert into _resultado values ('C8 ponta a ponta: total 1.890 → 945 (desconto 100, imposto 45); saldo cancelado; Σ contas = total = linhas − desconto + imposto',
    pg_temp._total(v_os) = 945 and pg_temp._gravou(r1)
    and jsonb_array_length(r0 -> 'precisa_responder') = 2 and not (r0 ->> 'gravado')::boolean
    and (select discount_amount from public.service_orders where id = v_os) = 100
    and (select tax_amount from public.service_orders where id = v_os) = 45
    and (select status from public.receivables where id = v_saldo) = 'cancelled'
    and pg_temp._vivas(v_os) = pg_temp._total(v_os)
    and v_linhas - 100 + 45 = pg_temp._total(v_os),
    left(concat_ws(' || ', r0 -> 'precisa_responder', r1), 900));
exception when others then
  insert into _resultado values ('C8', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C10 revisão F2 (5): o cancelar levou a única conta; o reativar pede a cobrança ══════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_p uuid; v_r uuid;
  r1 jsonb; r2 jsonb;
begin
  perform pg_temp._servico(v_os, 'Cortesia', 1, 0);
  v_p := pg_temp._peca(v_os, 1, 1000);
  v_r := pg_temp._conta(v_os, 1000, 0, 'Sinal');
  r1 := pg_temp._canc(array[v_p]);
  r2 := pg_temp._reat(array[v_p]);
  insert into _resultado values ('C10 revisão (5) o cancelar cancelou a única conta; reativar avisa "Crie a cobrança" (perda real) e não inventa conta',
    pg_temp._gravou(r1) and (select status from public.receivables where id = v_r) = 'cancelled'
    and pg_temp._gravou(r2) and (r2 ->> 'perda_real')::boolean
    and exists (select 1 from jsonb_array_elements(r2 -> 'avisos') a
                 where (a ->> 'perda_real')::boolean and a ->> 'texto' like 'O total subiu e não há conta em aberto: faltam R$ 1.000,00 sem cobrança. Crie a cobrança.')
    and (select count(*) from public.receivables where service_order_id = v_os) = 1,
    left(concat_ws(' || ', r1 -> 'recebiveis', r2 -> 'avisos', r2 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('C10', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C11 revisão F2 (6): conta que fica paga sem pagamento novo — a cobrança aberta é cancelada, sem paid_at ═
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_r uuid; v_cob uuid; v_pag uuid;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 350);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 50);
  v_r := pg_temp._conta(v_os, 400, 350, 'Parcela');
  insert into public.collections (client_id, service_order_id, receivable_id, amount, due_date, status)
  values (pg_temp._id('cliente'), v_os, v_r, 50, current_date + 10, 'sent') returning id into v_cob;
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('C11 revisão (6) a conta fica quitada com o já pago (350): a cobrança aberta vai a cancelada, com nota, sem paid_at/paid_amount; aviso de perda real',
    pg_temp._gravou(r1)
    and (select (amount, status, paid_amount) from public.receivables where id = v_r) = (350::numeric, 'paid'::text, 350::numeric)
    and (select status = 'cancelled' and paid_at is null and paid_amount is null and amount = 50
                and notes like '%Cancelada sem pagamento: a conta ficou quitada com o que o cliente já tinha pago (o valor dela caiu).'
           from public.collections where id = v_cob)
    and exists (select 1 from jsonb_array_elements(r1 -> 'avisos') a
                 where (a ->> 'perda_real')::boolean
                   and a ->> 'texto' = 'a cobrança aberta de "Parcela" foi cancelada: a conta ficou quitada com o que o cliente já pagou'),
    left(concat_ws(' || ', (select to_jsonb(c) from public.collections c where c.id = v_cob), r1 -> 'avisos'), 900));
exception when others then
  insert into _resultado values ('C11', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C12 revisão F2 (11): cobertura parcial que vira completa — o aviso diz que a conclusão entrou nas contas ═
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_sinal uuid; v_parc uuid;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 500);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 500);
  v_sinal := pg_temp._conta(v_os, 400, 400, 'Sinal');
  v_parc := pg_temp._conta(v_os, 500, 0, 'Parcela');
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('C12 revisão (11) contas cobriam 900 de 1.000: cancelar diz que agora cobrem o total inteiro e que a volta não separa a conclusão',
    pg_temp._gravou(r1)
    and (select amount from public.receivables where id = v_parc) = 100
    and exists (select 1 from jsonb_array_elements(r1 -> 'avisos') a
                 where a ->> 'texto' = 'as contas cobriam R$ 900,00 de R$ 1.000,00 (o resto vencia na conclusão); agora cobrem o novo total inteiro: se o total voltar a subir, a diferença entra nas contas em aberto, não na conclusão'),
    left((r1 -> 'avisos')::text, 900));
exception when others then
  insert into _resultado values ('C12', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C13 rodada 2 (4): contas todas canceladas e o total desce — sem "O total subiu" ═══════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_p1 uuid; v_p2 uuid; v_r uuid;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Cortesia', 1, 0);
  v_p1 := pg_temp._peca(v_os, 1, 1000);
  v_p2 := pg_temp._peca(v_os, 1, 500);
  v_r := pg_temp._conta(v_os, 1500, 0, 'Sinal');
  r1 := pg_temp._canc(array[v_p1, v_p2]);
  r2 := pg_temp._reat(array[v_p1, v_p2]);
  r3 := pg_temp._canc(array[v_p2]);
  insert into _resultado values ('C13 rodada 2 (4) contas canceladas: a subida pede a cobrança; a descida (1.500 → 1.000) não diz "O total subiu"',
    pg_temp._gravou(r1) and (select status from public.receivables where id = v_r) = 'cancelled'
    and pg_temp._gravou(r2)
    and exists (select 1 from jsonb_array_elements(r2 -> 'avisos') a
                 where a ->> 'texto' = 'O total subiu e não há conta em aberto: faltam R$ 1.500,00 sem cobrança. Crie a cobrança.')
    and pg_temp._gravou(r3) and pg_temp._total(v_os) = 1000
    and not exists (select 1 from jsonb_array_elements(r3 -> 'avisos') a where a ->> 'texto' like '%O total subiu%'),
    left(concat_ws(' || ', r2 -> 'avisos', r3 -> 'avisos', r3 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('C13', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ C9 paridade (PLANO item 11): os casos de src/test/fixtures/item-cancelado-redistribuicao.json ═════════════════

create function pg_temp._paridade(p_caso jsonb) returns jsonb language plpgsql as $f$
declare
  v_os uuid := pg_temp._os('approved');
  c jsonb;
  i integer := 0;
  v_ids uuid[] := '{}';
  v_id uuid;
  v_res jsonb;
begin
  perform pg_temp._servico(v_os, 'Base', 1, (p_caso ->> 'antes')::numeric);
  for c in select x from jsonb_array_elements(p_caso -> 'contas') x loop
    i := i + 1;
    insert into public.receivables (client_id, service_order_id, description, issue_date, due_date, amount, paid_amount,
                                    balance_amount, status)
    values (pg_temp._id('cliente'), v_os, 'Parcela ' || i, current_date, current_date + i, (c ->> 'amount')::numeric,
            (c ->> 'paid')::numeric, (c ->> 'amount')::numeric - (c ->> 'paid')::numeric,
            case when (c ->> 'paid')::numeric >= (c ->> 'amount')::numeric then 'paid'
                 when (c ->> 'paid')::numeric > 0 then 'partially_paid' else 'pending' end)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  update public.service_order_services set unit_price_snapshot = (p_caso ->> 'novo')::numeric,
         line_total = (p_caso ->> 'novo')::numeric where service_order_id = v_os;
  perform public.recalc_so_totals(v_os);
  perform set_config('marineflow.recebivel_zerado', 'cancelar', true);
  begin
    perform private.os_recebiveis_redistribuir(v_os, (p_caso ->> 'antes')::numeric, null);
    v_res := jsonb_build_object('bloqueado', false);
  exception when sqlstate 'MF002' then
    v_res := jsonb_build_object('bloqueado', true);
  end;
  perform set_config('marineflow.recebivel_zerado', '', true);
  return v_res || jsonb_build_object('contas', (select jsonb_agg(jsonb_build_object('amount', r.amount, 'status', r.status)
                                                                 order by array_position(v_ids, r.id))
                                                  from public.receivables r where r.id = any (v_ids)));
end $f$;

insert into _resultado
select 'C9 paridade: a redistribuição SQL dá os números da fixture comum (' || count(*) || ' casos)',
       bool_and(pg_temp._paridade(x.caso) = x.caso -> 'sql') and count(*) = 8,
       coalesce(string_agg(x.caso ->> 'nome', '; ') filter (where pg_temp._paridade(x.caso) <> x.caso -> 'sql'), 'iguais')
  from jsonb_array_elements('[{"nome":"cobertura completa: o quitado fica e o pendente leva o resto","antes":1000,"novo":600,"contas":[{"amount":300,"paid":300},{"amount":700,"paid":0}],"sql":{"bloqueado":false,"contas":[{"amount":300,"status":"paid"},{"amount":300,"status":"pending"}]}},{"nome":"reativar: o pendente cresce de volta","antes":600,"novo":1000,"contas":[{"amount":300,"paid":300},{"amount":300,"paid":0}],"sql":{"bloqueado":false,"contas":[{"amount":300,"status":"paid"},{"amount":700,"status":"pending"}]}},{"nome":"três pendentes sem pagamento encolhem por igual","antes":900,"novo":600,"contas":[{"amount":300,"paid":0},{"amount":300,"paid":0},{"amount":300,"paid":0}],"sql":{"bloqueado":false,"contas":[{"amount":200,"status":"pending"},{"amount":200,"status":"pending"},{"amount":200,"status":"pending"}]}},{"nome":"piso agregado: abaixo do já pago bloqueia","antes":1000,"novo":300,"contas":[{"amount":500,"paid":500},{"amount":500,"paid":0}],"sql":{"bloqueado":true,"contas":[{"amount":500,"status":"paid"},{"amount":500,"status":"pending"}]}},{"nome":"pendente sem pagamento que zeraria","antes":1000,"novo":600,"contas":[{"amount":600,"paid":600},{"amount":400,"paid":0}],"sql":{"bloqueado":false,"contas":[{"amount":600,"status":"paid"},{"amount":400,"status":"cancelled"}]}},{"nome":"cobertura parcial: só o sinal","antes":1000,"novo":600,"contas":[{"amount":500,"paid":0}],"sql":{"bloqueado":false,"contas":[{"amount":300,"status":"pending"}]}},{"nome":"piso individual","antes":1000,"novo":600,"contas":[{"amount":400,"paid":350},{"amount":300,"paid":0},{"amount":300,"paid":0}],"sql":{"bloqueado":false,"contas":[{"amount":350,"status":"paid"},{"amount":125,"status":"pending"},{"amount":125,"status":"pending"}]}},{"nome":"arredondamento de centavo","antes":1000,"novo":999.99,"contas":[{"amount":333.33,"paid":0},{"amount":333.33,"paid":0},{"amount":333.34,"paid":0}],"sql":{"bloqueado":false,"contas":[{"amount":333.33,"status":"pending"},{"amount":333.33,"status":"pending"},{"amount":333.33,"status":"pending"}]}}]'::jsonb) x(caso);

select teste, ok is true as ok, detalhe from _resultado order by teste;
rollback;

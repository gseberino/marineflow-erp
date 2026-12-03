-- Prova: pagamento confirmado acima do saldo da conta a receber é recusado com a régua da fatura (migration
-- 20270303140000_pagamento_acima_do_saldo, CD-08).
--
--   P1  conta de 1.000: Pix de 1.000 → paga; Pix de 1.005 (R$ 5 a mais, receita) → paga com 1.005
--   P2  Pix de 1.010,01 (R$ 10,01 a mais) → recusa 22023 com "decisão do dono"; nada gravado (0 pagamentos)
--   P3  Pix de 1.200 → recusa 22023 com "Acima de R$ 100"; nada gravado
--   P4  dinheiro (cash) de 1.000,50 → recusa com "troco"; dinheiro de 1.000 → paga
--   P5  parcial: 300 entra; depois 710 (saldo 700 + 10) entra; conta paga com 1.010
--   P6  conta já quitada: qualquer valor (até R$ 1) → recusa com "já está quitada"
--   P7  conta a PAGAR: 1.500 numa conta de 1.000 continua entrando (fora do CD-08)
--   P8  o valor velho da cobrança 8afdd35f (10.498,60 numa conta de 8.178,60) → recusa
--   P9  grants: anon sem EXECUTE; authenticated e service_role com EXECUTE; SECURITY DEFINER; search_path=public
--   P10 limites da faixa do dono: R$ 100,00 a mais → 'decisão do dono'; R$ 100,01 → 'Acima de R$ 100'
--   P11 conta CANCELADA (com pagamento cancelado de 1.000): o pagamento de 1.000 recusa e a conta segue 'cancelled'
--   P12 técnico (sem financeiro): 42501 antes de qualquer leitura, e a frase não revela o saldo
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; caminho ABSOLUTO no -f)
--   npx supabase@2.111.0 db query --linked -f <repo>/supabase/tests/pagamento_acima_do_saldo.sql --output json
-- Seguro em produção: usuário, cliente, barco, OS, contas e fornecedor de teste criados aqui. Termina em ROLLBACK.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;

create function pg_temp._letras(n integer) returns text language sql volatile as $$
  select translate(substr(md5(random()::text || clock_timestamp()::text), 1, n), '0123456789', 'ghijklmnop')
$$;

create function pg_temp._usuario(p_role text) returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.app_users (id, full_name, email, role, active)
  values (v_id, 'Teste pagamento acima do saldo (' || p_role || ')', 'teste-pag-acima-' || v_id || '@teste.invalido', p_role, true);
  return v_id;
end $$;

create function pg_temp._cliente() returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.clients (type, name, phone, whatsapp)
  values ('individual', 'Cliente Teste Pag Acima ' || pg_temp._letras(6), '(48) 3333-0000', '(48) 99999-0000')
  returning id into v_id;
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

create function pg_temp._os(p_cli uuid) returns uuid language plpgsql as $$
declare
  v_ves uuid;
  v_os uuid;
begin
  insert into public.vessels (client_id, name) values (p_cli, 'Barco' || pg_temp._letras(8)) returning id into v_ves;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at, created_at)
  values (pg_temp._numero_livre(), p_cli, v_ves, 'invoiced', 'approved', now(), clock_timestamp())
  returning id into v_os;
  return v_os;
end $$;

create function pg_temp._conta(p_cli uuid, p_os uuid, p_valor numeric) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.receivables (client_id, service_order_id, description, issue_date, due_date, amount, paid_amount,
                                  balance_amount, status)
  values (p_cli, p_os, 'Teste pagamento acima do saldo', current_date, current_date + 10, p_valor, 0, p_valor, 'pending')
  returning id into v_id;
  return v_id;
end $$;

-- devolve 'ok' ou 'SQLSTATE: mensagem'
create function pg_temp._tenta(p_conta uuid, p_valor numeric, p_forma text, p_autor uuid) returns text language plpgsql as $$
begin
  perform public.register_payment_and_update_balance(p_conta, null, p_valor, current_date, p_forma, 1, 0, p_valor, 'teste', p_autor);
  return 'ok';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;

create function pg_temp._pagos(p_conta uuid) returns integer language sql as $$
  select count(*)::integer from public.payments where receivable_id = p_conta
$$;

do $$
declare
  v_fin uuid := pg_temp._usuario('financial');
  v_cli uuid := pg_temp._cliente();
  v_os uuid := pg_temp._os(v_cli);
  a uuid; e text; r public.receivables%rowtype;
begin
  -- P1
  a := pg_temp._conta(v_cli, v_os, 1000);
  e := pg_temp._tenta(a, 1000, 'pix', v_fin);
  select * into r from public.receivables where id = a;
  insert into _resultado values ('P1a Pix igual ao saldo entra e quita', e = 'ok' and r.status = 'paid', e || ' / ' || r.status);
  a := pg_temp._conta(v_cli, v_os, 1000);
  e := pg_temp._tenta(a, 1005, 'pix', v_fin);
  select * into r from public.receivables where id = a;
  insert into _resultado values ('P1b Pix R$ 5 a mais entra (receita) e quita com 1.005',
    e = 'ok' and r.status = 'paid' and r.paid_amount = 1005 and r.balance_amount = 0, e || format(' / %s %s %s', r.status, r.paid_amount, r.balance_amount));
  a := pg_temp._conta(v_cli, v_os, 1000);
  e := pg_temp._tenta(a, 1010, 'bank_transfer', v_fin);
  insert into _resultado values ('P1c transferência R$ 10,00 a mais (no limite) entra', e = 'ok', e);

  -- P2
  a := pg_temp._conta(v_cli, v_os, 1000);
  e := pg_temp._tenta(a, 1010.01, 'pix', v_fin);
  select * into r from public.receivables where id = a;
  insert into _resultado values ('P2 Pix R$ 10,01 a mais: recusa "decisão do dono", nada gravado',
    e like '22023:%decisão do dono%' and pg_temp._pagos(a) = 0 and r.status = 'pending' and r.paid_amount = 0, e);

  -- P3
  e := pg_temp._tenta(a, 1200, 'pix', v_fin);
  insert into _resultado values ('P3 Pix R$ 200 a mais: recusa "Acima de R$ 100", nada gravado',
    e like '22023:%Acima de R$ 100%' and pg_temp._pagos(a) = 0, e);

  -- P4
  e := pg_temp._tenta(a, 1000.50, 'cash', v_fin);
  insert into _resultado values ('P4a dinheiro R$ 0,50 a mais: recusa "troco"', e like '22023:%troco%' and pg_temp._pagos(a) = 0, e);
  e := pg_temp._tenta(a, 1000, 'cash', v_fin);
  select * into r from public.receivables where id = a;
  insert into _resultado values ('P4b dinheiro igual ao saldo entra e quita', e = 'ok' and r.status = 'paid', e || ' / ' || r.status);

  -- P5
  a := pg_temp._conta(v_cli, v_os, 1000);
  e := pg_temp._tenta(a, 300, 'pix', v_fin);
  select * into r from public.receivables where id = a;
  insert into _resultado values ('P5a parcial de 300 entra', e = 'ok' and r.status = 'partially_paid' and r.balance_amount = 700, e || ' / ' || r.status);
  e := pg_temp._tenta(a, 710.01, 'pix', v_fin);
  insert into _resultado values ('P5b depois do parcial, 710,01 (saldo 700 + 10,01) recusa', e like '22023:%' and pg_temp._pagos(a) = 1, e);
  e := pg_temp._tenta(a, 710, 'pix', v_fin);
  select * into r from public.receivables where id = a;
  insert into _resultado values ('P5c 710 (saldo 700 + 10) entra e quita com 1.010',
    e = 'ok' and r.status = 'paid' and r.paid_amount = 1010, e || format(' / %s %s', r.status, r.paid_amount));

  -- P6
  e := pg_temp._tenta(a, 1, 'pix', v_fin);
  insert into _resultado values ('P6 conta quitada: R$ 1 recusa "já está quitada"', e like '22023:%já está quitada%' and pg_temp._pagos(a) = 2, e);

  -- P10
  a := pg_temp._conta(v_cli, v_os, 1000);
  e := pg_temp._tenta(a, 1100, 'pix', v_fin);
  insert into _resultado values ('P10a R$ 100,00 a mais: "decisão do dono"', e like '22023:%decisão do dono%' and pg_temp._pagos(a) = 0, e);
  e := pg_temp._tenta(a, 1100.01, 'pix', v_fin);
  insert into _resultado values ('P10b R$ 100,01 a mais: "Acima de R$ 100"', e like '22023:%Acima de R$ 100%' and pg_temp._pagos(a) = 0, e);

  -- P11
  a := pg_temp._conta(v_cli, v_os, 1000);
  insert into public.payments (receivable_id, amount, payment_date, payment_method, installments, card_fee_percent, net_amount, notes, status)
  values (a, 1000, current_date, 'pix', 1, 0, 1000, 'teste cancelado', 'cancelled');
  update public.receivables set status = 'cancelled', paid_amount = 1000 where id = a;
  e := pg_temp._tenta(a, 1000, 'pix', v_fin);
  select * into r from public.receivables where id = a;
  insert into _resultado values ('P11 conta cancelada: pagamento recusa e ela segue cancelada',
    e like '22023:%está cancelada%' and r.status = 'cancelled'
      and (select count(*) from public.payments where receivable_id = a and status = 'confirmed') = 0, e || ' / ' || r.status);

  -- P12
  a := pg_temp._conta(v_cli, v_os, 1000);
  e := pg_temp._tenta(a, 1200, 'pix', pg_temp._usuario('technician'));
  insert into _resultado values ('P12 técnico: 42501 e a frase não fala de saldo', e like '42501:%' and e not ilike '%saldo%' and pg_temp._pagos(a) = 0, e);

  -- P8
  a := pg_temp._conta(v_cli, v_os, 8178.60);
  e := pg_temp._tenta(a, 10498.60, 'pix', v_fin);
  insert into _resultado values ('P8 o valor velho da 8afdd35f (10.498,60 em 8.178,60) recusa', e like '22023:%Acima de R$ 100%' and pg_temp._pagos(a) = 0, e);
exception when others then
  insert into _resultado values ('P1-P8', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- P7 conta a pagar fica como estava
do $$
declare
  v_fin uuid := pg_temp._usuario('financial');
  v_sup uuid;
  v_pay uuid;
  j jsonb;
begin
  insert into public.suppliers (name) values ('Fornecedor Teste Pag Acima ' || pg_temp._letras(6)) returning id into v_sup;
  insert into public.payables (supplier_id, description, issue_date, due_date, amount, paid_amount, balance_amount, status)
  values (v_sup, 'Teste pagamento acima do saldo', current_date, current_date + 10, 1000, 0, 1000, 'pending')
  returning id into v_pay;
  j := public.register_payment_and_update_balance(null, v_pay, 1500, current_date, 'pix', 1, 0, 1500, 'teste a pagar', v_fin)::jsonb;
  insert into _resultado values ('P7 conta a PAGAR: 1.500 em 1.000 continua entrando', j ->> 'status' = 'paid', j::text);
exception when others then
  insert into _resultado values ('P7', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- P9
do $$
declare
  v_f constant text := 'public.register_payment_and_update_balance(uuid, uuid, numeric, date, text, integer, numeric, numeric, text, uuid)';
begin
  insert into _resultado values ('P9 grants: anon sem EXECUTE; authenticated e service_role com; SECURITY DEFINER',
    not has_function_privilege('anon', v_f, 'execute') and has_function_privilege('authenticated', v_f, 'execute')
    and has_function_privilege('service_role', v_f, 'execute')
    and (select p.prosecdef and p.proconfig = array['search_path=public'] from pg_proc p where p.oid = v_f::regprocedure), 'ok se true');
exception when others then
  insert into _resultado values ('P9', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ok nulo (asserção que deu NULL) conta como falha
select teste, ok is true as ok, detalhe from _resultado order by teste;

rollback;

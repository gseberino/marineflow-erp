-- Prova: trocar a embarcação/veículo ou o cliente de uma OS/orçamento PELA TELA (usuário logado) volta a funcionar
-- (migration 20270303100000_conjunto_guarda_security_definer).
--
-- O defeito: o gatilho _conjunto_guarda_documento (before update of vessel_id/client_id/merged_into_id em
-- service_orders) rodava com o usuário logado e chamava _conjunto_nome, que é fechada para authenticated. Toda troca
-- de embarcação ou cliente pela tela morria em "permission denied for function _conjunto_nome" — inclusive para o
-- administrador. O teste do agrupar_para_cliente.sql não pegou porque roda como superusuário.
--
--   G1  admin logado troca a embarcação de um documento FORA de conjunto: grava
--   G2  admin logado troca o cliente de um documento FORA de conjunto: grava
--   G3  admin logado troca a embarcação de um documento DENTRO de conjunto: recusa 22023 com a mensagem do conjunto
--   P1  privilégios: o gatilho é security definer; _conjunto_nome continua fechada para anon e authenticated
--
-- ═══ COMO RODAR ═══
--   npx supabase@2.111.0 db query --linked -f supabase/tests/conjunto_guarda_usuario_logado.sql --output json
--
-- Seguro em produção: tudo nasce e morre na transação (números OS-9xxxxx livres, nada de WhatsApp). Termina em ROLLBACK.
-- A tabela final tem de mostrar ok = true em todas as linhas.
begin;

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;
create temp table _ids (nome text primary key, id uuid) on commit drop;
grant all on _resultado, _ids to authenticated;

create function pg_temp._id(p_nome text) returns uuid language sql stable as $$
  select id from _ids where nome = p_nome
$$;

-- Cenário (como superusuário): um cliente com duas embarcações; A e B num conjunto; C sozinho.
do $$
declare
  v_admin uuid; v_cli uuid; v_cli2 uuid; v_ves1 uuid; v_ves2 uuid; a uuid; b uuid; c uuid; v_n integer;
begin
  -- O admin que existe no login e está ativo (admin só em app_users, sem auth, não passa nas funções de cargo).
  select a.id into v_admin
    from public.app_users a join auth.users u on u.id = a.id
   where a.role = 'admin' and a.active
   order by a.created_at
   limit 1;

  insert into public.clients (type, name) values ('individual', 'Cliente Teste Guarda ' || md5(random()::text)) returning id into v_cli;
  insert into public.clients (type, name) values ('individual', 'Cliente Teste Guarda 2 ' || md5(random()::text)) returning id into v_cli2;
  insert into public.vessels (client_id, name) values (v_cli, 'BarcoGuardaUm') returning id into v_ves1;
  insert into public.vessels (client_id, name) values (v_cli, 'BarcoGuardaDois') returning id into v_ves2;

  v_n := 900000 + floor(random() * 90000)::integer;
  while exists (select 1 from public.service_orders
                 where service_order_number in ('OS-' || v_n, 'OS-' || (v_n + 1), 'OS-' || (v_n + 2))) loop
    v_n := v_n + 3;
  end loop;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at, grand_total)
  values ('OS-' || v_n, v_cli, v_ves1, 'approved', 'approved', now(), 1000) returning id into a;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at, grand_total)
  values ('OS-' || (v_n + 1), v_cli, v_ves1, 'approved', 'approved', now(), 1000) returning id into b;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at, grand_total)
  values ('OS-' || (v_n + 2), v_cli, v_ves1, 'approved', 'approved', now(), 1000) returning id into c;

  perform public._conjunto_montar(array[a, b], a, v_admin);

  insert into _ids values ('admin', v_admin), ('cli2', v_cli2), ('ves2', v_ves2), ('a', a), ('c', c);
end $$;

-- Como o administrador logado, do jeito que a tela grava.
do $$
declare v_m text; v_ok boolean;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp._id('admin')::text, 'role', 'authenticated')::text, true);

  -- G1
  begin
    set local role authenticated;
    update public.service_orders set vessel_id = pg_temp._id('ves2') where id = pg_temp._id('c');
    reset role;
    select vessel_id = pg_temp._id('ves2') into v_ok from public.service_orders where id = pg_temp._id('c');
    v_m := case when v_ok then 'gravou' else 'não gravou (RLS?)' end;
  exception when others then
    reset role; v_ok := false; v_m := sqlstate || ' ' || sqlerrm;
  end;
  insert into _resultado values ('G1 admin logado troca a embarcação fora de conjunto', coalesce(v_ok, false), v_m);

  -- G2
  begin
    set local role authenticated;
    update public.service_orders set client_id = pg_temp._id('cli2') where id = pg_temp._id('c');
    reset role;
    select client_id = pg_temp._id('cli2') into v_ok from public.service_orders where id = pg_temp._id('c');
    v_m := case when v_ok then 'gravou' else 'não gravou (RLS?)' end;
  exception when others then
    reset role; v_ok := false; v_m := sqlstate || ' ' || sqlerrm;
  end;
  insert into _resultado values ('G2 admin logado troca o cliente fora de conjunto', coalesce(v_ok, false), v_m);

  -- G3
  begin
    set local role authenticated;
    update public.service_orders set vessel_id = pg_temp._id('ves2') where id = pg_temp._id('a');
    reset role;
    v_m := 'SEM ERRO';
  exception when others then
    reset role; v_m := sqlstate || ' ' || sqlerrm;
  end;
  insert into _resultado values ('G3 admin logado troca a embarcação dentro de conjunto: recusa',
    v_m like '22023 %Desfaça o conjunto antes de trocar o cliente ou a embarcação%', v_m);
end $$;

insert into _resultado
select 'P1 privilégios',
  (select p.prosecdef from pg_proc p where p.oid = 'public._conjunto_guarda_documento()'::regprocedure)
  and not has_function_privilege('authenticated', 'public._conjunto_nome(uuid)', 'execute')
  and not has_function_privilege('anon', 'public._conjunto_nome(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public._conjunto_guarda_documento()', 'execute')
  and not has_function_privilege('anon', 'public._conjunto_guarda_documento()', 'execute'),
  'gatilho security definer; _conjunto_nome e o gatilho fechados para anon/authenticated';

select teste, ok, detalhe from _resultado order by teste;

rollback;

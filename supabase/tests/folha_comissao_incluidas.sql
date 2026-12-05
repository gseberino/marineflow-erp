-- Prova: OS incluídas à mão na Folha de comissão do técnico (migration 20270305120000_folha_comissao_incluidas).
--
-- ═══ COMO RODAR ═══
--
--   produção:  npx supabase@2.111.0 db query --linked -f supabase/tests/folha_comissao_incluidas.sql --output json
--   bancada:   node D:/IA-HBR/Trabalho/folha-comissao/bancada-inc.mjs
--
-- Seguro em produção: termina em ROLLBACK. Cliente, barco, 4 OS, serviços e dois prestadores de teste só existem
-- dentro da transação. A tabela final tem de mostrar ok = true em todas as linhas.
begin;

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;

do $$
declare
  v_dono uuid;
  v_tec uuid;
  v_cli uuid;
  v_ves uuid;
  v_p1 uuid;
  v_p2 uuid;
  v_e uuid; v_f uuid; v_g uuid; v_h uuid;
  e1 uuid; e2 uuid; f1 uuid;
  v_sufixo text := substr(md5(random()::text), 1, 6);
  v_num text := (900000000 + floor(random() * 99999999))::bigint::text;
  b jsonb;
  r jsonb;
  o jsonb;
  v_msg text;
begin
  select id into v_dono from public.app_users where role = 'admin' and active order by created_at limit 1;
  if v_dono is null then
    v_dono := gen_random_uuid();
    insert into public.app_users (id, full_name, email, role, active) values (v_dono, 'Dono Teste', 'dono@teste.invalid', 'admin', true);
  end if;
  v_tec := gen_random_uuid();
  begin
    insert into public.app_users (id, full_name, email, role, active) values (v_tec, 'Técnico Teste', 'tec-' || v_sufixo || '@teste.invalid', 'technician', true);
  exception when others then
    v_tec := null;   -- em produção app_users.id aponta para auth.users: a recusa vem pela ausência de cadastro
  end;

  insert into public.clients (type, name) values ('individual', 'Cliente Inclusão ' || v_sufixo) returning id into v_cli;
  insert into public.vessels (client_id, name) values (v_cli, 'Barco Ação ' || v_sufixo) returning id into v_ves;
  insert into public.payees (name, kind, active) values ('Prestador Um ' || v_sufixo, 'prestador', true) returning id into v_p1;
  insert into public.payees (name, kind, active) values ('Prestador Dois ' || v_sufixo, 'prestador', true) returning id into v_p2;

  -- E: em andamento (sem saída; aberta em 15/11, mais recente que a saída da F). F: concluída em outubro. G: orçamento. H: cancelada.
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status, created_at)
  values ('OS-' || v_num, v_cli, v_ves, 'in_progress', 'unpaid', '2026-11-15 09:00-03') returning id into v_e;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status, check_out_at)
  values ('OS-T' || v_sufixo || 'F', v_cli, v_ves, 'completed', 'unpaid', '2026-10-28 10:00-03') returning id into v_f;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status)
  values ('ORC-T' || v_sufixo || 'G', v_cli, v_ves, 'draft', 'unpaid') returning id into v_g;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status)
  values ('OS-T' || v_sufixo || 'H', v_cli, v_ves, 'cancelled', 'unpaid') returning id into v_h;

  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at, responsavel_payee_id)
  values (v_e, 'Instalação do ar condicionado', 1, 1000, 1000, now() - interval '2 min', v_p2) returning id into e1;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at)
  values (v_e, 'Troca das baterias', 1, 500, 500, now() - interval '1 min') returning id into e2;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (v_f, 'Serviço de outubro', 1, 400, 400) returning id into f1;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (v_g, 'Serviço do orçamento', 1, 400, 400);
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (v_h, 'Serviço cancelado', 1, 400, 400);
  perform public.recalc_so_totals(v_e); perform public.recalc_so_totals(v_f);

  -- a comissão do outro técnico no serviço dele e a do Prestador Um no outro serviço (OS em andamento aceita)
  perform public.registrar_comissao_servico(e1, v_p2, 100, null, null, v_dono);
  perform public.registrar_comissao_servico(e2, v_p1, null, 20, null, v_dono);

  -- I01. A busca pelo cliente acha a em andamento e a concluída; orçamento e cancelada ficam fora; a mais recente primeiro.
  b := public.buscar_os_para_folha('cliente inclusao ' || v_sufixo, v_dono);
  insert into _resultado values ('I01 busca pelo cliente sem acento',
    jsonb_array_length(b) = 2 and b -> 0 ->> 'os_id' = v_e::text and b -> 1 ->> 'os_id' = v_f::text
      and b -> 0 ->> 'status' = 'in_progress' and b -> 0 ->> 'concluida_em' is null
      and b -> 1 ->> 'concluida_em' = '2026-10-28' and b -> 0 ->> 'barco' = 'Barco Ação ' || v_sufixo,
    b::text);

  -- I02. Pelo número (só os dígitos, como a pessoa fala).
  b := public.buscar_os_para_folha(v_num, v_dono);
  insert into _resultado values ('I02 busca pelo numero',
    jsonb_array_length(b) = 1 and b -> 0 ->> 'numero' = 'OS-' || v_num, b::text);

  -- I03. Pelo barco, sem acento.
  b := public.buscar_os_para_folha('barco acao ' || v_sufixo, v_dono);
  insert into _resultado values ('I03 busca pelo barco', jsonb_array_length(b) = 2, b::text);

  -- I04. Sem termo: no máximo 15, nunca orçamento nem cancelada.
  b := public.buscar_os_para_folha(null, v_dono);
  insert into _resultado values ('I04 sem termo ate 15 sem orcamento nem cancelada',
    jsonb_array_length(b) between 1 and 15
      and not exists (select 1 from jsonb_array_elements(b) x where x ->> 'status' in ('draft', 'cancelled')),
    jsonb_array_length(b)::text);

  -- I05. As incluídas: em andamento e concluída entram, orçamento e cancelada não; TODOS os serviços, inclusive o do
  --      outro técnico; o que é dele sai preenchido; o teto é o de sempre.
  r := public.folha_comissao_incluidas(v_p1, array[v_e, v_f, v_g, v_h], v_dono);
  select x into o from jsonb_array_elements(r) x where x ->> 'os_id' = v_e::text;
  insert into _resultado values ('I05 incluidas com todos os servicos',
    jsonb_array_length(r) = 2
      and o ->> 'status' = 'in_progress' and o ->> 'concluida_em' is null
      and jsonb_array_length(o -> 'linhas') = 2
      and o -> 'linhas' -> 0 ->> 'servico' = 'Instalação do ar condicionado'
      and o -> 'linhas' -> 0 ->> 'responsavel' = 'Prestador Dois ' || v_sufixo
      and o -> 'linhas' -> 0 -> 'dele' = 'null'::jsonb
      and (o -> 'linhas' -> 0 ->> 'outros')::numeric = 100
      and (o -> 'linhas' -> 0 ->> 'teto')::numeric = 300
      and (o -> 'linhas' -> 1 -> 'dele' ->> 'percentual')::numeric = 20
      and (o -> 'linhas' -> 1 -> 'dele' ->> 'valor')::numeric = 100
      and (o -> 'linhas' -> 1 ->> 'teto')::numeric = 150,
    r::text);

  -- I06. A folha do mês não muda: a OS em andamento continua fora de folha_comissao.
  r := public.folha_comissao(v_p1, date '2026-10-01', date '2026-12-31', v_dono);
  insert into _resultado values ('I06 folha do mes intacta',
    not exists (select 1 from jsonb_array_elements(r -> 'os') x where x ->> 'os_id' = v_e::text),
    null);

  -- I07. Lista vazia devolve vazio; mais de 30 recusa.
  r := public.folha_comissao_incluidas(v_p1, array[]::uuid[], v_dono);
  begin
    perform public.folha_comissao_incluidas(v_p1, array(select gen_random_uuid() from generate_series(1, 31)), v_dono);
    v_msg := 'passou';
  exception when others then v_msg := sqlerrm;
  end;
  insert into _resultado values ('I07 vazio e limite de 30',
    r = '[]'::jsonb and v_msg = 'No máximo 30 OS incluídas numa folha.', v_msg);

  -- I08. Quem não é admin nem financeiro não busca nem lê.
  begin
    perform public.buscar_os_para_folha('x', coalesce(v_tec, gen_random_uuid()));
    v_msg := 'leu';
  exception when others then v_msg := sqlstate;
  end;
  begin
    perform public.folha_comissao_incluidas(v_p1, array[v_e], coalesce(v_tec, gen_random_uuid()));
    v_msg := v_msg || ' leu';
  exception when others then v_msg := v_msg || ' ' || sqlstate;
  end;
  insert into _resultado values ('I08 so admin ou financeiro', v_msg = '42501 42501', v_msg);
end
$$;

select teste, ok, detalhe from _resultado order by teste;

rollback;

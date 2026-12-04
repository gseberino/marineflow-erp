-- Prova: comissão por serviço e a folha de conferência (migration 20270305100000_comissao_por_servico).
--
-- ═══ COMO RODAR ═══
--
--   produção:  npx supabase@2.111.0 db query --linked -f supabase/tests/comissao_por_servico.sql --output json
--   bancada:   node D:/IA-HBR/Trabalho/folha-comissao/bancada.mjs
--
-- Seguro em produção: termina em ROLLBACK. Cria cliente, embarcação, 4 OS, as linhas e dois prestadores de teste só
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
  v_a uuid; v_b uuid; v_c uuid; v_d uuid;
  l1 uuid; l2 uuid; l3 uuid; l4 uuid; lb1 uuid; lb2 uuid; lc1 uuid; ld1 uuid;
  v_sufixo text := substr(md5(random()::text), 1, 6);
  r jsonb;
  f jsonb;
  v_msg text;
  v_ok boolean;
  v_n integer;
  v_val numeric;
begin
  select id into v_dono from public.app_users where role = 'admin' and active order by created_at limit 1;
  if v_dono is null then
    v_dono := gen_random_uuid();
    insert into public.app_users (id, full_name, email, role, active) values (v_dono, 'Dono Teste', 'dono@teste.invalid', 'admin', true);
  end if;
  -- um usuário que não é admin nem financeiro (T17)
  v_tec := gen_random_uuid();
  begin
    insert into public.app_users (id, full_name, email, role, active) values (v_tec, 'Técnico Teste', 'tec-' || v_sufixo || '@teste.invalid', 'technician', true);
  exception when others then
    v_tec := null;   -- em produção app_users.id aponta para auth.users: o T17 fica pela ausência de cadastro
  end;

  insert into public.clients (type, name) values ('individual', 'Cliente Teste ' || v_sufixo) returning id into v_cli;
  insert into public.vessels (client_id, name) values (v_cli, 'Barco Teste ' || v_sufixo) returning id into v_ves;
  insert into public.payees (name, kind, active) values ('Prestador Um ' || v_sufixo, 'prestador', true) returning id into v_p1;
  insert into public.payees (name, kind, active) values ('Prestador Dois ' || v_sufixo, 'prestador', true) returning id into v_p2;

  -- A: concluída em 10/11, não paga. B: faturada em 20/11, paga, 10% de desconto. C: concluída em outubro. D: rascunho.
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status, check_out_at)
  values ('OS-T' || v_sufixo || 'A', v_cli, v_ves, 'completed', 'unpaid', '2026-11-10 15:00-03') returning id into v_a;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status, check_out_at)
  values ('OS-T' || v_sufixo || 'B', v_cli, v_ves, 'invoiced', 'unpaid', '2026-11-20 10:00-03') returning id into v_b;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status, check_out_at)
  values ('OS-T' || v_sufixo || 'C', v_cli, v_ves, 'completed', 'unpaid', '2026-10-28 10:00-03') returning id into v_c;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, payment_status, check_out_at)
  values ('OS-T' || v_sufixo || 'D', v_cli, v_ves, 'draft', 'unpaid', '2026-11-12 10:00-03') returning id into v_d;

  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at)
  values (v_a, 'Instalação das baterias de lítio', 1, 1000, 1000, now() - interval '4 min') returning id into l1;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at)
  values (v_a, 'Revisão do quadro', 1, 500, 500, now() - interval '3 min') returning id into l2;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at, responsavel_payee_id)
  values (v_a, 'Troca do inversor', 1, 200, 200, now() - interval '2 min', v_p2) returning id into l3;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at)
  values (v_a, 'Serviço que vai sair', 1, 300, 300, now() - interval '1 min') returning id into l4;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at)
  values (v_b, 'Carregador DC-DC', 1, 1000, 1000, now() - interval '2 min') returning id into lb1;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, created_at)
  values (v_b, 'Painel solar', 1, 1000, 1000, now() - interval '1 min') returning id into lb2;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (v_c, 'Serviço de outubro', 1, 400, 400) returning id into lc1;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (v_d, 'Serviço do rascunho', 1, 400, 400) returning id into ld1;
  -- o desconto da B (10% do subtotal) e os totais das quatro
  update public.service_orders set discount_amount = 200 where id = v_b;
  perform public.recalc_so_totals(v_a); perform public.recalc_so_totals(v_b);

  -- T01. Simular não grava e devolve valor, teto e base.
  r := public.registrar_comissao_servico(l1, v_p1, null, 20, null, v_dono, true);
  insert into _resultado values ('T01 simular nao grava',
    (r ->> 'valor')::numeric = 200 and (r ->> 'teto')::numeric = 300 and (r ->> 'base')::numeric = 1000
      and not exists (select 1 from public.commissions where service_order_service_id = l1),
    r::text);

  -- T02. Lançar 20%: linha, OS, base 'servico', aguardando o cliente; a conta corrente começa na conclusão.
  r := public.registrar_comissao_servico(l1, v_p1, null, 20, null, v_dono);
  insert into _resultado values ('T02 lanca por servico',
    exists (select 1 from public.commissions c where c.id = (r ->> 'id')::uuid and c.service_order_service_id = l1
              and c.service_order_id = v_a and c.base = 'servico' and c.modo = 'percentual' and c.amount = 200
              and c.cliente_pagou_em is null and c.descricao = 'Instalação das baterias de lítio'
              and c.data_servico = date '2026-11-10')
      and (select conta_corrente_desde from public.payees where id = v_p1) = date '2026-11-10',
    r ->> 'message');

  -- T03. Lançar de novo corrige (uma comissão viva só).
  r := public.registrar_comissao_servico(l1, v_p1, null, 25, 'Instalou e testou', v_dono);
  insert into _resultado values ('T03 lancar de novo corrige',
    (r ->> 'substituiu')::boolean and (r ->> 'valor')::numeric = 250
      and (select count(*) from public.commissions where service_order_service_id = l1 and status is distinct from 'cancelled') = 1,
    r ->> 'message');

  -- T04. O teto é da SOMA: 250 + 100 > 300 recusa; 250 + 50 = 300 passa.
  begin
    perform public.registrar_comissao_servico(l1, v_p2, 100, null, null, v_dono);
    v_msg := 'passou';
  exception when others then v_msg := sqlerrm;
  end;
  r := public.registrar_comissao_servico(l1, v_p2, 50, null, null, v_dono);
  insert into _resultado values ('T04 teto da soma',
    v_msg like 'Passa do teto de 30% do serviço%' and v_msg like '%sobra R$ 50,00%' and (r ->> 'outros')::numeric = 250,
    v_msg);

  -- T05. Percentual sozinho acima do teto recusa.
  begin
    perform public.registrar_comissao_servico(l2, v_p1, null, 40, null, v_dono);
    v_msg := 'passou';
  exception when others then v_msg := sqlerrm;
  end;
  insert into _resultado values ('T05 percentual acima do teto', v_msg like 'Passa do teto%', v_msg);

  -- T06. OS inteira OU por serviço, nunca os dois para a mesma pessoa na mesma OS.
  begin
    perform public.registrar_servico_prestador(v_p1, v_a, 100, null, null, null, null, v_dono);
    v_msg := 'passou';
  exception when others then v_msg := sqlerrm;
  end;
  perform public.registrar_servico_prestador(v_p2, v_b, 80, null, null, 'OS inteira', null, v_dono);
  begin
    perform public.registrar_comissao_servico(lb1, v_p2, 10, null, null, v_dono);
    r := '{"x":"passou"}';
  exception when others then r := jsonb_build_object('x', sqlerrm);
  end;
  insert into _resultado values ('T06 os inteira ou por servico',
    v_msg like '%já tem comissão lançada por serviço%' and r ->> 'x' like '%já tem a comissão da OS-T% inteira%',
    v_msg || ' | ' || (r ->> 'x'));

  -- T07. Serviço com comissão viva não sai; sem comissão sai.
  begin
    delete from public.service_order_services where id = l1;
    v_msg := 'apagou';
  exception when others then v_msg := sqlerrm;
  end;
  delete from public.service_order_services where id = l4;
  insert into _resultado values ('T07 servico com comissao nao sai',
    v_msg like 'O serviço "Instalação das baterias de lítio" tem comissão lançada para %'
      and exists (select 1 from public.service_order_services where id = l1)
      and not exists (select 1 from public.service_order_services where id = l4),
    v_msg);

  -- T08. A base leva o desconto da OS: B tem 10% → o serviço de 1000 vale 900, teto 270.
  v_val := public._base_da_linha(lb1);
  begin
    perform public.registrar_comissao_servico(lb1, v_p1, 271, null, null, v_dono);
    v_msg := 'passou';
  exception when others then v_msg := sqlerrm;
  end;
  r := public.registrar_comissao_servico(lb1, v_p1, 270, null, null, v_dono);
  insert into _resultado values ('T08 base com desconto da OS',
    v_val = 900 and v_msg like 'Passa do teto%' and (r ->> 'teto')::numeric = 270,
    format('base=%s msg=%s', v_val, v_msg));

  -- T09. Antes de pagar acompanha o serviço; pago, congela.
  update public.service_order_services set unit_price_snapshot = 1200, line_total = 1200 where id = l1;
  perform public.recalc_so_totals(v_a);
  select public._valor_da_comissao(c.id) into v_val from public.commissions c
   where c.service_order_service_id = l1 and c.payee_id = v_p1 and c.status is distinct from 'cancelled';
  update public.service_orders set payment_status = 'paid' where id = v_a;
  update public.service_order_services set unit_price_snapshot = 2000, line_total = 2000 where id = l1;
  perform public.recalc_so_totals(v_a);
  insert into _resultado values ('T09 acompanha e congela',
    v_val = 300
      and (select public._valor_da_comissao(c.id) from public.commissions c
            where c.service_order_service_id = l1 and c.payee_id = v_p1 and c.status is distinct from 'cancelled') = 300
      and (select c.cliente_pagou_em is not null from public.commissions c
            where c.service_order_service_id = l1 and c.payee_id = v_p1 and c.status is distinct from 'cancelled'),
    format('antes de pagar=%s', v_val));

  -- T10. A folha do P1 em novembro: A e B; não C (outubro) nem D (rascunho). Em A: L1 (dele, com a divisão do P2) e L2
  -- (sem dono, em branco, sugestão 30%); não L3 (do P2). Numeração da via: L1 = 1, L2 = 2.
  f := public.folha_comissao(v_p1, date '2026-11-01', date '2026-11-30', v_dono);
  insert into _resultado values ('T10 folha do comissionado',
    (select array_agg(o ->> 'numero' order by o ->> 'numero') from jsonb_array_elements(f -> 'os') o
      where o ->> 'numero' like 'OS-T' || v_sufixo || '%') = array['OS-T' || v_sufixo || 'A', 'OS-T' || v_sufixo || 'B']
      and (select jsonb_agg(l ->> 'servico' order by (l ->> 'n')::int) from jsonb_array_elements(f -> 'os') o,
             jsonb_array_elements(o -> 'linhas') l where o ->> 'numero' = 'OS-T' || v_sufixo || 'A')
          = '["Instalação das baterias de lítio", "Revisão do quadro"]'::jsonb
      and (select (l ->> 'n')::int = 2 and l -> 'dele' = 'null'::jsonb and (l ->> 'teto')::numeric = 150
             from jsonb_array_elements(f -> 'os') o, jsonb_array_elements(o -> 'linhas') l
            where o ->> 'numero' = 'OS-T' || v_sufixo || 'A' and l ->> 'servico' = 'Revisão do quadro')
      and (select (l -> 'dele' ->> 'valor')::numeric = 300 and (l ->> 'outros')::numeric = 50
                  and l -> 'dele' ->> 'situacao' = 'na_conta' and jsonb_array_length(l -> 'divisao') = 1
             from jsonb_array_elements(f -> 'os') o, jsonb_array_elements(o -> 'linhas') l
            where o ->> 'numero' = 'OS-T' || v_sufixo || 'A' and (l ->> 'n')::int = 1)
      and (f ->> 'teto_pct')::numeric = 30,
    left((f -> 'os')::text, 900));

  -- T11. A folha do P2: L3 (responsável), L1 (comissão dele) e a OS inteira da B.
  f := public.folha_comissao(v_p2, date '2026-11-01', date '2026-11-30', v_dono);
  insert into _resultado values ('T11 folha do outro comissionado',
    (select count(*) from jsonb_array_elements(f -> 'os') o, jsonb_array_elements(o -> 'linhas') l
      where o ->> 'numero' = 'OS-T' || v_sufixo || 'A' and l ->> 'servico' in ('Troca do inversor', 'Instalação das baterias de lítio')) = 2
      and (select jsonb_array_length(o -> 'os_inteira') from jsonb_array_elements(f -> 'os') o
            where o ->> 'numero' = 'OS-T' || v_sufixo || 'B') = 1,
    left((f -> 'os')::text, 900));

  -- T12. O resumo do P1: só o que é dele, sem preço do serviço nem percentual.
  r := public.resumo_comissao_comissionado(v_p1, date '2026-11-01', date '2026-11-30', v_dono);
  insert into _resultado values ('T12 resumo sem dado interno',
    (r ->> 'total')::numeric = 570 and jsonb_array_length(r -> 'linhas') = 2
      and r ->> 'texto' like 'Oi, Prestador! Seus serviços de 01/11 a 30/11/2026:%'
      and r ->> 'texto' like '%Total: R$ 570,00'
      and r ->> 'texto' not like '%\%%' and r ->> 'texto' not like '%2.000%' and r ->> 'texto' not like '%900%'
      and not (r -> 'linhas' -> 0 ? 'base') and not (r -> 'linhas' -> 0 ? 'percentual'),
    r ->> 'texto');

  -- T13. Quem chama: só autenticado nas três; ninguém de fora nos ajudantes.
  insert into _resultado values ('T13 privilegios',
    not has_function_privilege('anon', 'public.folha_comissao(uuid,date,date,uuid)', 'execute')
      and has_function_privilege('authenticated', 'public.folha_comissao(uuid,date,date,uuid)', 'execute')
      and not has_function_privilege('anon', 'public.registrar_comissao_servico(uuid,uuid,numeric,numeric,text,uuid,boolean)', 'execute')
      and not has_function_privilege('anon', 'public.resumo_comissao_comissionado(uuid,date,date,uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public._base_da_linha(uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public._valor_da_comissao(uuid)', 'execute')
      and not has_function_privilege('anon', 'public._trg_servico_com_comissao_nao_sai()', 'execute'),
    null);

  -- T14. O rótulo.
  insert into _resultado values ('T14 rotulo do servico',
    public._rotulo_do_servico('percentual', 25, 'servico') = '25% do serviço'
      and public._rotulo_do_servico('percentual', 30, 'mao_de_obra') = '30% da mão de obra',
    public._rotulo_do_servico('percentual', 25, 'servico'));

  -- T15. A conta corrente vê a comissão por serviço paga.
  if to_regprocedure('public._conta_corrente_linhas(uuid)') is null then
    insert into _resultado values ('T15 conta corrente ve o servico', false, 'PULADO bancada (sem a conta corrente das diárias)');
  else
    insert into _resultado values ('T15 conta corrente ve o servico',
      exists (select 1 from public._conta_corrente_linhas(v_p1) x where x::text like '%25\% do serviço%'),
      null);
  end if;

  -- ── Revisão de 04/12/2026 (migration 20270305110000_comissao_por_servico_revisao) ──
  -- T18. A descrição guarda o nome do serviço antes do "o que fez" (o extrato da conta corrente só mostra ela).
  insert into _resultado values ('T18 descricao leva o nome do servico',
    (select c.descricao from public.commissions c
      where c.service_order_service_id = l1 and c.payee_id = v_p1 and c.status is distinct from 'cancelled')
      = 'Instalação das baterias de lítio: Instalou e testou',
    (select c.descricao from public.commissions c
      where c.service_order_service_id = l1 and c.payee_id = v_p1 and c.status is distinct from 'cancelled'));

  -- T19. A lista do prestador mostra o valor vivo (o serviço mudou de preço antes de o cliente pagar).
  r := public.registrar_comissao_servico(lb2, v_p1, null, 20, null, v_dono);
  update public.service_order_services set unit_price_snapshot = 2000, line_total = 2000 where id = lb2;
  perform public.recalc_so_totals(v_b);
  select (x ->> 'valor')::numeric into v_val from jsonb_array_elements(public.servicos_do_prestador(v_p1, v_dono)) x
   where x ->> 'id' = r ->> 'id';
  insert into _resultado values ('T19 lista do prestador com valor vivo',
    v_val = public._valor_da_comissao((r ->> 'id')::uuid) and v_val <> (r ->> 'valor')::numeric,
    format('lista=%s vivo=%s lancado=%s', v_val, public._valor_da_comissao((r ->> 'id')::uuid), r ->> 'valor'));

  -- T20. O resumo leva o título curto (sem preço nem ruído) e a OS inteira sem a observação interna.
  update public.service_order_services set name_snapshot = 'Instalação do painel solar (R$ 1.000,00) — CORTESIA' where id = lb2;
  r := public.resumo_comissao_comissionado(v_p1, date '2026-11-01', date '2026-11-30', v_dono);
  f := public.resumo_comissao_comissionado(v_p2, date '2026-11-01', date '2026-11-30', v_dono);
  insert into _resultado values ('T20 resumo com titulo curto e sem observacao',
    r ->> 'texto' like '%— Instalação do painel solar: R$%' and r ->> 'texto' not like '%1.000,00%'
      and r ->> 'texto' not like '%CORTESIA%'
      and exists (select 1 from jsonb_array_elements(f -> 'linhas') x where x ->> 'servico' = 'Serviços da OS')
      and f ->> 'texto' not like '%OS inteira%',
    (r ->> 'texto') || ' | ' || (f ->> 'texto'));

  -- T21. Comissão paga (ou aprovada para Contas a Pagar) não muda nem se apaga por aqui.
  update public.commissions set status = 'paid', paid_at = now()
   where service_order_service_id = l1 and payee_id = v_p2 and status is distinct from 'cancelled';
  begin
    perform public.registrar_comissao_servico(l1, v_p2, 40, null, null, v_dono);
    v_msg := 'mudou';
  exception when others then v_msg := sqlerrm;
  end;
  begin
    perform public.apagar_servico_prestador(c.id, v_dono) from public.commissions c
      where c.service_order_service_id = l1 and c.payee_id = v_p2 and c.status = 'paid';
    r := '{"x":"apagou"}';
  exception when others then r := jsonb_build_object('x', sqlerrm);
  end;
  insert into _resultado values ('T21 paga nao muda nem se apaga',
    v_msg like 'A comissão de Prestador Dois % no serviço 1 da OS-T% já foi paga: não muda mais por aqui.'
      and r ->> 'x' like '%já foi paga: não se apaga por aqui.'
      and (select c.amount from public.commissions c where c.service_order_service_id = l1 and c.payee_id = v_p2
             and c.status = 'paid') = 50,
    v_msg || ' | ' || (r ->> 'x'));
  -- volta a pendente para o T16 apagar as duas
  update public.commissions set status = 'pending', paid_at = null
   where service_order_service_id = l1 and payee_id = v_p2 and status = 'paid';

  -- T22. Valor que arredonda para R$ 0,00 recusa como o zero.
  begin
    perform public.registrar_comissao_servico(l2, v_p1, 0.004, null, null, v_dono);
    v_msg := 'passou';
  exception when others then v_msg := sqlerrm;
  end;
  insert into _resultado values ('T22 valor que arredonda para zero', v_msg = 'O valor da comissão tem de ser maior que zero.', v_msg);

  -- T16. Apagar a comissão libera o serviço.
  perform public.apagar_servico_prestador(c.id, v_dono) from public.commissions c
    where c.service_order_service_id = l1 and c.status is distinct from 'cancelled';
  delete from public.service_order_services where id = l1;
  insert into _resultado values ('T16 apagar a comissao libera o servico',
    not exists (select 1 from public.service_order_services where id = l1)
      and (select count(*) from public.commissions where service_order_id = v_a and service_order_service_id is null
             and base = 'servico' and status = 'cancelled') = 2,
    null);

  -- T17. Quem não é admin nem financeiro não lê a folha.
  begin
    perform public.folha_comissao(v_p1, date '2026-11-01', date '2026-11-30', coalesce(v_tec, gen_random_uuid()));
    v_msg := 'leu';
  exception when others then v_msg := sqlstate || ' ' || sqlerrm;
  end;
  insert into _resultado values ('T17 so admin ou financeiro', v_msg like '42501%', v_msg);
end
$$;

select teste, ok, detalhe from _resultado order by teste;

rollback;

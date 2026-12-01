-- Prova: o imposto em % acompanha o total (migration 20270303100100_imposto_acompanha_o_total).
--
--   I1  aplicar 6% (só tax_pct no UPDATE) → na mesma linha tax_amount = 90,00 sobre 1.500 (gatilho), sem recálculo
--   I2  recálculo → grand_total 1.590,00
--   I3  a peça sai + recálculo → imposto 60,00 e grand 1.060,00; tax_pct continua 6
--   I4  gravar OUTRO R$ (tax_amount = 100 sem mexer no %) → vira fixo (tax_pct nulo); recálculo mantém 100
--   I5  tax_pct = 6 e tax_amount = 999 no mesmo UPDATE → o % mudou, vale o calculado (60)
--   I6  tax_amount igual ao gravado com % 6 (o bundle antigo que manda tudo) → o % fica
--   I7  desconto maior que o subtotal → imposto 0, nunca negativo
--   I8  % com 4 casas (5,4321% de 1.000 = 54,32) e a faixa 0–100 (101 é recusado)
--   H1  desfazer o "Aplicar 6%": o evento tem tax_pct E tax_amount; documento_restaurar volta % nulo e R$ anterior, total
--       recalculado
--   H1b aplicar 6%, a peça sai e o recálculo refaz o R$, depois desfazer o "Aplicar 6%": volta o % nulo E o R$ de antes
--       (o par do imposto no documento_restaurar), sem "foi alterado de novo depois" para o imposto
--   H2  o evento do recálculo (leva grand_total e tax_amount) não se desfaz
--   H3  restaurar uma versão com o mesmo % e outros itens → % 6 e o R$ calculado sobre os itens restaurados
--   H4  rótulo do histórico: tax_pct = "Imposto (%)"
--   P1  % nulo (o caso de hoje): o recálculo não muda o R$ fixo nem grava evento novo; nulo não vira 0
--   P2  gatilho e calc_so_totals dão o mesmo número: até 20 OS reais abertas simulam 6% e comparam
--   S1  OS assinada com % + item novo + recálculo → pede nova assinatura (como qualquer mudança de total)
--   G1  permissões: calc_so_totals sem anon/PUBLIC e com authenticated; gatilho sem EXECUTE para anon/authenticated;
--       recalc_so_totals com a ACL de antes; os_aliquota_do_imposto aberta a authenticated, fechada a anon, e igual à
--       alíquota da comissão
--   G2  estrutura: gatilho BEFORE UPDATE OF tax_amount, tax_pct, com nome antes de trg_detect_so_change_after_signature;
--       recalc_so_totals trava a linha com FOR NO KEY UPDATE (FOR UPDATE conflita com o KEY SHARE das linhas filhas:
--       duas pessoas apontando horas na mesma OS se travavam — 40P01)
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; a partir do repositório principal, que é o linkado)
--
--   npx supabase@2.111.0 db query --linked -f supabase/tests/imposto_acompanha_total.sql --output json
--
-- Seguro em produção: usuário, cliente, barco, produto e orçamentos de teste nascem aqui; o P2 mexe em OS reais só
-- dentro da transação. Termina em ROLLBACK. A tabela final tem de mostrar ok = true em todas as linhas.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;

-- ── helpers da transação (somem no rollback) ────────────────────────────────────────────────
create function pg_temp._letras(n integer) returns text language sql volatile as $$
  select translate(substr(md5(random()::text || clock_timestamp()::text), 1, n), '0123456789', 'ghijklmnop')
$$;

create function pg_temp._usuario(p_role text) returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.app_users (id, full_name, email, role, active)
  values (v_id, 'Teste imposto (' || p_role || ')', 'teste-imposto-' || v_id || '@teste.invalido', p_role, true);
  return v_id;
end $$;

-- quem está "logado" e o contexto do histórico (a restauração deixa a origem 'restauracao' acesa até o fim da transação)
create function pg_temp._req(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_sub is null then '' else json_build_object('sub', p_sub, 'role', 'authenticated')::text end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
  perform set_config('request.headers', '', true);
  perform set_config('marineflow.historico_interno', '', true);
  perform set_config('marineflow.historico_origem', '', true);
  perform set_config('marineflow.historico_ator', '', true);
  perform set_config('marineflow.historico_motivo', '', true);
end $$;

create function pg_temp._produto() returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.products (name, cost_price, sale_price)
  values ('Peça teste imposto ' || pg_temp._letras(6), 300, 500) returning id into v_id;
  return v_id;
end $$;

-- orçamento aberto com 1 serviço de R$ 1.000 (e, se pedido, 1 peça de R$ 500); devolve o id da OS
create function pg_temp._orcamento(p_com_peca boolean default true) returns uuid language plpgsql as $$
declare
  v_cli uuid; v_ves uuid; v_os uuid;
begin
  insert into public.clients (type, name, phone, whatsapp)
  values ('individual', 'Cliente Teste Imposto ' || pg_temp._letras(6), '(48) 3333-0000', '(48) 99999-0000')
  returning id into v_cli;
  insert into public.vessels (client_id, name) values (v_cli, 'Barco' || pg_temp._letras(8)) returning id into v_ves;
  insert into public.service_orders (service_order_number, client_id, vessel_id, problem_description, status, quote_status)
  values ('ORÇ-TESTE' || pg_temp._letras(6), v_cli, v_ves, 'teste do imposto', 'draft', 'draft')
  returning id into v_os;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (v_os, 'Instalação teste', 1, 1000, 1000);
  if p_com_peca then
    insert into public.service_order_parts (service_order_id, product_id, quantity, unit_cost_snapshot, line_total_cost,
                                            unit_sale_snapshot, line_total_sale)
    values (v_os, pg_temp._produto(), 1, 300, 300, 500, 500);
  end if;
  perform public.recalc_so_totals(v_os);
  return v_os;
end $$;

-- ═══ I1–I8 ═════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_adm uuid := pg_temp._usuario('admin');
  v_os uuid;
  s public.service_orders%rowtype;
  v_msg text;
begin
  perform pg_temp._req(v_adm);
  v_os := pg_temp._orcamento();

  -- I1
  update public.service_orders set tax_pct = 6 where id = v_os;
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('I1 aplicar 6% calcula o R$ no mesmo UPDATE', s.tax_pct = 6 and s.tax_amount = 90.00,
    format('pct=%s R$=%s', s.tax_pct, s.tax_amount));

  -- I2
  perform public.recalc_so_totals(v_os);
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('I2 recálculo: total 1.590', s.grand_total = 1590.00 and s.tax_amount = 90.00,
    format('grand=%s R$=%s', s.grand_total, s.tax_amount));

  -- I3
  delete from public.service_order_parts where service_order_id = v_os;
  perform public.recalc_so_totals(v_os);
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('I3 a peça sai: imposto 60 e total 1.060, % fica',
    s.tax_pct = 6 and s.tax_amount = 60.00 and s.grand_total = 1060.00,
    format('pct=%s R$=%s grand=%s', s.tax_pct, s.tax_amount, s.grand_total));

  -- I6 (antes do I4: com o % ainda em 6) — o salvamento que manda o mesmo R$ não solta o %
  update public.service_orders set tax_amount = 60.00, problem_description = 'salvei outro campo' where id = v_os;
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('I6 mesmo R$ com % 6: o % fica', s.tax_pct = 6 and s.tax_amount = 60.00,
    format('pct=%s R$=%s', s.tax_pct, s.tax_amount));

  -- I4
  update public.service_orders set tax_amount = 100 where id = v_os;
  select * into s from public.service_orders where id = v_os;
  perform public.recalc_so_totals(v_os);
  insert into _resultado values ('I4 outro R$ vira fixo e o recálculo mantém',
    s.tax_pct is null and s.tax_amount = 100
    and (select tax_amount = 100 and tax_pct is null and grand_total = 1100 from public.service_orders where id = v_os),
    format('pct=%s R$=%s', s.tax_pct, s.tax_amount));

  -- I5
  update public.service_orders set tax_pct = 6, tax_amount = 999 where id = v_os;
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('I5 % novo + R$ qualquer: vale o calculado', s.tax_pct = 6 and s.tax_amount = 60.00,
    format('pct=%s R$=%s', s.tax_pct, s.tax_amount));

  -- I7
  update public.service_orders set discount_amount = 5000 where id = v_os;
  perform public.recalc_so_totals(v_os);
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('I7 desconto maior que o subtotal: imposto 0',
    s.tax_amount = 0 and (select c.tax_amount from public.calc_so_totals(v_os) c) = 0,
    format('R$=%s grand=%s', s.tax_amount, s.grand_total));
  update public.service_orders set discount_amount = 0 where id = v_os;

  -- I8
  update public.service_orders set tax_pct = 5.4321 where id = v_os;
  perform public.recalc_so_totals(v_os);
  select * into s from public.service_orders where id = v_os;
  begin
    update public.service_orders set tax_pct = 101 where id = v_os;
    v_msg := 'aceitou 101';
  exception when check_violation then v_msg := 'recusou';
  end;
  insert into _resultado values ('I8 % com 4 casas e faixa 0–100',
    s.tax_pct = 5.4321 and s.tax_amount = 54.32 and s.grand_total = 1054.32 and v_msg = 'recusou',
    format('pct=%s R$=%s grand=%s %s', s.tax_pct, s.tax_amount, s.grand_total, v_msg));
exception when others then
  insert into _resultado values ('I', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ H1–H4 ═════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_adm uuid := pg_temp._usuario('admin');
  v_os uuid; v_ev uuid; v_ev_recalc uuid;
  s public.service_orders%rowtype;
  e public.audit_log%rowtype;
  r jsonb;
begin
  perform pg_temp._req(v_adm);
  v_os := pg_temp._orcamento();

  -- H1
  update public.service_orders set tax_pct = 6 where id = v_os;
  perform public.recalc_so_totals(v_os);
  select * into e from public.audit_log
   where doc_id = v_os and table_name = 'service_orders' and action = 'update' and new_value ? 'tax_pct'
   order by changed_at desc, id desc limit 1;
  v_ev := e.id;
  r := public.documento_restaurar(v_os::text, null, array[v_ev], 'teste do imposto', false);
  perform pg_temp._req(v_adm);
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('H1 desfazer o "Aplicar 6%" volta o % e o R$',
    e.new_value ? 'tax_amount' and (e.previous_value -> 'tax_pct') = 'null'::jsonb
    and (r ->> 'restaurado')::boolean
    and s.tax_pct is null and s.tax_amount = 0 and s.grand_total = 1500,
    format('evento=%s; pct=%s R$=%s grand=%s', e.new_value, s.tax_pct, s.tax_amount, s.grand_total));

  -- H1b: o R$ mudou DEPOIS (a peça saiu e o recálculo refez o imposto); desfazer o "Aplicar 6%" volta os dois
  declare
    v_os2 uuid; e2 public.audit_log%rowtype; s2 public.service_orders%rowtype; r2 jsonb;
  begin
    v_os2 := pg_temp._orcamento();
    update public.service_orders set tax_pct = 6 where id = v_os2;
    perform public.recalc_so_totals(v_os2);
    select * into e2 from public.audit_log
     where doc_id = v_os2 and table_name = 'service_orders' and action = 'update' and new_value ? 'tax_pct'
     order by changed_at desc, id desc limit 1;
    delete from public.service_order_parts where service_order_id = v_os2;
    perform public.recalc_so_totals(v_os2);
    r2 := public.documento_restaurar(v_os2::text, null, array[e2.id], 'teste do imposto', false);
    perform pg_temp._req(v_adm);
    select * into s2 from public.service_orders where id = v_os2;
    insert into _resultado values ('H1b desfazer o "Aplicar 6%" depois de um recálculo: volta o % E o R$ de antes',
      e2.new_value ? 'tax_amount'
      and (r2 ->> 'restaurado')::boolean
      and s2.tax_pct is null and s2.tax_amount = 0 and s2.grand_total = 1000
      and not exists (select 1 from jsonb_array_elements(r2 -> 'nao_desfeito') x
                       where x ->> 'campo' = private.historico_rotulo('service_orders', 'tax_amount')),
      format('evento=%s; pct=%s R$=%s grand=%s; nao_desfeito=%s', e2.new_value, s2.tax_pct, s2.tax_amount, s2.grand_total,
             r2 -> 'nao_desfeito'));
  end;
  perform pg_temp._req(v_adm);

  -- H2: com %, mudar item e recalcular: o evento do recálculo leva tax_amount e grand_total e não se desfaz
  update public.service_orders set tax_pct = 6 where id = v_os;
  perform public.recalc_so_totals(v_os);
  delete from public.service_order_parts where service_order_id = v_os;
  perform public.recalc_so_totals(v_os);
  select * into e from public.audit_log
   where doc_id = v_os and table_name = 'service_orders' and action = 'update'
     and new_value ? 'grand_total' and new_value ? 'tax_amount'   -- só o recálculo depois de a peça sair muda os dois
   order by changed_at desc, id desc limit 1;
  insert into _resultado values ('H2 o recálculo não se desfaz',
    e.new_value ? 'tax_amount' and not private.historico_desfazivel(e),
    coalesce(e.new_value::text, 'sem evento'));

  -- H4
  insert into _resultado values ('H4 rótulo "Imposto (%)"', private.historico_rotulo('service_orders', 'tax_pct') = 'Imposto (%)',
    private.historico_rotulo('service_orders', 'tax_pct'));
exception when others then
  insert into _resultado values ('H1-H2', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

do $$
declare
  v_adm uuid := pg_temp._usuario('admin');
  v_os uuid; v_versao integer;
  s public.service_orders%rowtype;
  r jsonb;
begin
  perform pg_temp._req(v_adm);
  -- H3: v1 = só o serviço de 1.000 com 6% (60); depois entra a peça (90); restaurar a v1 → 60 de novo, % 6
  v_os := pg_temp._orcamento(false);
  update public.service_orders set tax_pct = 6 where id = v_os;
  perform public.recalc_so_totals(v_os);
  update public.service_orders set quote_status = 'sent' where id = v_os;
  select max(versao) into v_versao from public.audit_log where doc_id = v_os and action = 'versao';
  insert into public.service_order_parts (service_order_id, product_id, quantity, unit_cost_snapshot, line_total_cost,
                                          unit_sale_snapshot, line_total_sale)
  values (v_os, pg_temp._produto(), 1, 300, 300, 500, 500);
  perform public.recalc_so_totals(v_os);
  r := public.documento_restaurar(v_os::text, v_versao, null, 'teste do imposto', false);
  perform pg_temp._req(v_adm);
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('H3 restaurar versão com o mesmo %: R$ sobre os itens restaurados',
    v_versao is not null and (r ->> 'restaurado')::boolean
    and s.tax_pct = 6 and s.tax_amount = 60.00 and s.grand_total = 1060.00
    and not exists (select 1 from public.service_order_parts where service_order_id = v_os),
    format('versao=%s pct=%s R$=%s grand=%s', v_versao, s.tax_pct, s.tax_amount, s.grand_total));
exception when others then
  insert into _resultado values ('H3', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ P1, P2, S1 ════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_adm uuid := pg_temp._usuario('admin');
  v_os uuid; v_n integer;
  s public.service_orders%rowtype;
begin
  perform pg_temp._req(v_adm);
  -- P1: valor fixo digitado (como as OS de hoje); o recálculo não mexe nele e não grava evento
  v_os := pg_temp._orcamento();
  update public.service_orders set tax_amount = 64 where id = v_os;
  perform public.recalc_so_totals(v_os);
  select count(*) into v_n from public.audit_log where doc_id = v_os;
  perform public.recalc_so_totals(v_os);
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('P1 % nulo: R$ fixo, recálculo sem evento novo',
    s.tax_pct is null and s.tax_amount = 64 and s.grand_total = 1564
    and (select count(*) from public.audit_log where doc_id = v_os) = v_n,
    format('R$=%s grand=%s', s.tax_amount, s.grand_total));
  update public.service_orders set tax_amount = null where id = v_os;
  perform public.recalc_so_totals(v_os);
  insert into _resultado values ('P1b nulo continua nulo no recálculo',
    (select tax_amount is null and grand_total = 1500 from public.service_orders where id = v_os), '');

  -- S1
  update public.service_orders set tax_amount = 0, tax_pct = 6 where id = v_os;
  perform public.recalc_so_totals(v_os);
  update public.service_orders set signed_at = now(), signed_by_name = 'Cliente teste', requires_resignature = false where id = v_os;
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (v_os, 'Serviço depois da assinatura', 1, 200, 200);
  perform public.recalc_so_totals(v_os);
  select * into s from public.service_orders where id = v_os;
  insert into _resultado values ('S1 assinada + item novo: pede nova assinatura e o imposto acompanha',
    s.requires_resignature and s.tax_amount = 102.00 and s.grand_total = 1802.00,
    format('resign=%s R$=%s grand=%s', s.requires_resignature, s.tax_amount, s.grand_total));
exception when others then
  insert into _resultado values ('P1-S1', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

do $$
declare
  o record;
  v_gat numeric; v_calc numeric;
  v_n integer := 0; v_dif integer := 0; v_falhas integer := 0; v_det text := '';
begin
  -- P2: até 20 OS reais abertas (sem agrupamento); dentro da transação, que termina em rollback
  for o in
    select so.id, so.service_order_number from public.service_orders so
     where so.status not in ('cancelled', 'completed', 'invoiced') and so.merged_into_id is null and so.tax_pct is null
     order by so.created_at desc limit 20
  loop
    begin
      update public.service_orders set tax_pct = 6 where id = o.id returning tax_amount into v_gat;
      select c.tax_amount into v_calc from public.calc_so_totals(o.id) c;
      v_n := v_n + 1;
      if v_gat is distinct from v_calc then
        v_dif := v_dif + 1;
        v_det := v_det || format('%s gatilho=%s calc=%s; ', o.service_order_number, v_gat, v_calc);
      end if;
    exception when others then
      v_falhas := v_falhas + 1;
      v_det := v_det || format('%s erro %s; ', o.service_order_number, sqlerrm);
    end;
  end loop;
  insert into _resultado values ('P2 gatilho = calc_so_totals em OS reais', v_n > 0 and v_dif = 0 and v_falhas = 0,
    format('%s OS, %s diferenças, %s falhas %s', v_n, v_dif, v_falhas, v_det));
end $$;

-- ═══ G1, G2 ════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_cols text[];
  v_aliq numeric;
begin
  insert into _resultado values ('G1a calc_so_totals: anon e PUBLIC fora, authenticated e service_role dentro',
    not has_function_privilege('anon', 'public.calc_so_totals(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.calc_so_totals(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.calc_so_totals(uuid)', 'execute')
    and not exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                     where p.oid = 'public.calc_so_totals(uuid)'::regprocedure and a.grantee = 0),
    (select proacl::text from pg_proc where oid = 'public.calc_so_totals(uuid)'::regprocedure));
  insert into _resultado values ('G1b gatilho sem EXECUTE para anon e authenticated; search_path vazio',
    not has_function_privilege('anon', 'private.os_imposto_pelo_pct()', 'execute')
    and not has_function_privilege('authenticated', 'private.os_imposto_pelo_pct()', 'execute')
    and (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
          where p.oid = 'private.os_imposto_pelo_pct()'::regprocedure),
    'ok se true');
  insert into _resultado values ('G1c recalc_so_totals com a ACL de antes',
    (select proacl::text from pg_proc where oid = 'public.recalc_so_totals(uuid)'::regprocedure)
      = '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',
    (select proacl::text from pg_proc where oid = 'public.recalc_so_totals(uuid)'::regprocedure));
  v_aliq := public.os_aliquota_do_imposto();
  insert into _resultado values ('G1d alíquota do botão = a da comissão; anon fora, authenticated dentro',
    not has_function_privilege('anon', 'public.os_aliquota_do_imposto()', 'execute')
    and has_function_privilege('authenticated', 'public.os_aliquota_do_imposto()', 'execute')
    and v_aliq is not distinct from nullif(coalesce(
      (select f.nfse_total_tax_rate_sn from public.company_fiscal_settings f order by f.created_at, f.id limit 1),
      (select replace(btrim(s.value), ',', '.')::numeric from public.app_settings s
        where s.key = 'simples_aliquota' and btrim(s.value) ~ '^[0-9]+([.,][0-9]+)?$'), 0), 0),
    coalesce(v_aliq::text, 'nula'));

  select array_agg(a.attname::text order by a.attname) into v_cols
    from pg_trigger t join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = any(t.tgattr)
   where t.tgrelid = 'public.service_orders'::regclass and t.tgname = 'trg_calcula_imposto_pelo_pct';
  insert into _resultado values ('G2a gatilho BEFORE UPDATE OF tax_amount, tax_pct, antes do da assinatura',
    v_cols = array['tax_amount', 'tax_pct']
    and 'trg_calcula_imposto_pelo_pct' < 'trg_detect_so_change_after_signature'
    and exists (select 1 from pg_trigger t where t.tgrelid = 'public.service_orders'::regclass
                  and t.tgname = 'trg_detect_so_change_after_signature'),
    coalesce(v_cols::text, 'sem gatilho'));
  insert into _resultado values ('G2b recalc_so_totals trava a linha com FOR NO KEY UPDATE (e não com FOR UPDATE)',
    pg_get_functiondef('public.recalc_so_totals(uuid)'::regprocedure) ilike '%for no key update;%'
    and pg_get_functiondef('public.recalc_so_totals(uuid)'::regprocedure) not ilike '%so_id for update%', '');
exception when others then
  insert into _resultado values ('G', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

select teste, ok, detalhe from _resultado order by teste;
rollback;

-- Prova: tirar/editar item pela porta public.os_item_alterar respeita o piso do já pago ANTES de gravar, e as contas a
-- receber seguem o total na mesma transação (migration 20270303130200_os_item_alterar_com_piso; conserto "piso").
--
--   P1  MF002: sinal pago 1.000, total 1.975; tirar o item de 1.000 → recusa "abaixo dos R$ 1.000,00"; a linha fica, o
--       total fica 1.975, as contas iguais e nenhuma trilha cascade_update nova
--   P2  forma da OS-00119: sinal 7.000 pago + saldo 396 com cobrança 'sent' de 486,16; tirar 300 → saldo 96 (balance 96),
--       Σ contas = total, 1 trilha cascade_update, aviso da cobrança (ou a cobrança já seguiu o saldo, com a 100000)
--   P3  MF003 (decisão 1-A): sinal 7.000 + saldo 396; tirar o item de 396 → recusa; nada muda (linha, total, conta)
--   P12 MF003 sem nada pago (forma da OS-00096): 1 serviço de 628,90 e 1 conta pendente sem pagamento; tirar o item ou
--       zerar o preço → recusa com "o novo total ficaria em R$ 0,00…", sem falar em pagamento; nada muda
--   P4  achado 5: quitada 2.000, P1 5.000 com 3.000 pagos, P2 5.000 pendente; total 12.000 → 5.500 → P1 = 3.000 'paid',
--       P2 = 500 'pending', Σ 5.500; payment_status não vira 'paid'; a cobrança da P1 vai a 'paid' pelo gatilho
--   P5  cobertura parcial: A 1.000 com 800 pagos, B 1.000 sem pagamento, total 4.000 → 1.500 → A = 800, B = 375
--   P6  editar SUBINDO com saldo pendente: o saldo cresce pela diferença; OS concluída e quitada: nenhuma conta muda e
--       volta o aviso "não há conta em aberto"
--   P7  piso só na descida: OS com pago > total (forma da OS-00105): renomear e subir passam, contas intactas; baixar é
--       recusado; descer 1 centavo dentro da tolerância de 0,01 passa
--   P8  guardas: OS cancelada, faturada, invoicing_status 'invoiced', NFS-e autorizada; item de outra OS; ação inválida
--   P9  linha: peça 2 × 100 − 30 → qtd 3 = 270 e custo 3 × 60; serviço 800 − 80 → 899,99 = 819,99; desconto maior que o
--       bruto recusado; nome em peça recusado
--   P10 arredondamento: 3 pendentes iguais e novo total 2.000 → 666,67 + 666,67 + 666,66 (o último absorve)
--   P11 permissões: anon e authenticated sem EXECUTE em os_item_alterar, service_role com; ninguém (anon, authenticated,
--       service_role) com EXECUTE em private.os_recebiveis_redistribuir
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; a partir do repositório principal, que é o linkado)
--
--   npx supabase@2.111.0 db query --linked -f supabase/tests/os_item_alterar_piso.sql --output json
--
-- Seguro em produção: cliente, barco, OS, linhas, produto, contas, cobranças e nota de teste criados aqui; nada é
-- enviado. Termina em ROLLBACK. A tabela final tem de mostrar ok = true em todas as linhas. Uma linha false é defeito.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;

-- ── helpers da transação (somem no rollback) ────────────────────────────────────────────────
create function pg_temp._ok(p_teste text, p_cond boolean, p_detalhe text default null) returns void language sql as $$
  insert into _resultado values (p_teste, coalesce(p_cond, false), p_detalhe);   -- NULL conta como falha
$$;

create function pg_temp._letras(n integer) returns text language sql volatile as $$
  select translate(substr(md5(random()::text || clock_timestamp()::text), 1, n), '0123456789', 'ghijklmnop')
$$;

create function pg_temp._cliente() returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.clients (type, name, phone, whatsapp)
  values ('individual', 'Cliente Teste Piso ' || pg_temp._letras(6), '(48) 3333-0000', '(48) 99999-0000')
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp._numero_livre() returns text language plpgsql as $$
declare v_num integer := 900000 + floor(random() * 99000)::integer;
begin
  while exists (select 1 from public.service_orders where service_order_number = 'OS-' || v_num) loop
    v_num := v_num + 1;
  end loop;
  return 'OS-' || v_num;
end $$;

create function pg_temp._os(p_cli uuid, p_status text default 'in_progress') returns uuid language plpgsql as $$
declare v_ves uuid; v_os uuid;
begin
  insert into public.vessels (client_id, name) values (p_cli, 'Barco' || pg_temp._letras(8)) returning id into v_ves;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at, created_at)
  values (pg_temp._numero_livre(), p_cli, v_ves, p_status, 'approved', now(), clock_timestamp())
  returning id into v_os;
  return v_os;
end $$;

create function pg_temp._serv(p_os uuid, p_nome text, p_valor numeric, p_desc numeric default 0) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.service_order_services (service_order_id, name_snapshot, billing_unit_snapshot, quantity,
                                             unit_price_snapshot, line_total, discount_amount, created_at)
  values (p_os, p_nome, 'unit', 1, p_valor, p_valor - p_desc, p_desc, clock_timestamp())
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp._conta(p_cli uuid, p_os uuid, p_valor numeric, p_pago numeric, p_desc text,
                               p_venc date) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.receivables (client_id, service_order_id, description, issue_date, due_date, amount, paid_amount,
                                  balance_amount, status)
  values (p_cli, p_os, p_desc, least(current_date, p_venc), p_venc, p_valor, p_pago, p_valor - p_pago,
          case when p_pago >= p_valor then 'paid' when p_pago > 0 then 'partially_paid' else 'pending' end)
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp._cobranca(p_cli uuid, p_os uuid, p_conta uuid, p_valor numeric, p_status text)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.collections (client_id, service_order_id, receivable_id, amount, due_date, status)
  values (p_cli, p_os, p_conta, p_valor, date '2030-01-01', p_status)
  returning id into v_id;
  return v_id;
end $$;

-- Chama a porta e devolve o estado: '00000' + o retorno, ou o SQLSTATE + a mensagem (a subtransação é desfeita).
create function pg_temp._porta(p_os uuid, p_item uuid, p_acao text, p_q numeric default null, p_p numeric default null,
                               p_n text default null, out estado text, out msg text, out res jsonb)
language plpgsql as $$
begin
  res := public.os_item_alterar(p_os, p_item, p_acao, p_q, p_p, p_n);
  estado := '00000';
exception when others then
  get stacked diagnostics estado = returned_sqlstate, msg = message_text;
end $$;

-- Os avisos da redistribuição como texto corrido (o #>> do jsonb devolveria as aspas escapadas).
create function pg_temp._avisos(p_res jsonb) returns text language sql as $$
  select coalesce(string_agg(x, ' | '), '') from jsonb_array_elements_text(coalesce(p_res #> '{recebiveis,avisos}', '[]')) x
$$;
create function pg_temp._total(p_os uuid) returns numeric language sql as $$
  select grand_total from public.service_orders where id = p_os
$$;
create function pg_temp._soma(p_os uuid) returns numeric language sql as $$
  select coalesce(sum(amount), 0) from public.receivables where service_order_id = p_os and status <> 'cancelled'
$$;
create function pg_temp._trilhas(p_os uuid) returns bigint language sql as $$
  select count(*) from public.audit_log where triggered_by_id = p_os and action = 'cascade_update'
$$;

-- ═══ P1 MF002 ════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_s1 uuid := pg_temp._serv(v_os, 'Instalação do inversor', 1000);
  v_s2 uuid := pg_temp._serv(v_os, 'Fiação', 975);
  v_sinal uuid; v_saldo uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  v_sinal := pg_temp._conta(v_cli, v_os, 1000, 1000, 'Sinal', current_date);
  v_saldo := pg_temp._conta(v_cli, v_os, 975, 0, 'Saldo', current_date + 10);
  r := pg_temp._porta(v_os, v_s1, 'remover');
  perform pg_temp._ok('P1 MF002', r.estado = 'MF002' and r.msg like '%abaixo dos R$ 1.000,00 que o cliente já pagou%', r.estado || ' ' || coalesce(r.msg, ''));
  perform pg_temp._ok('P1 a linha ficou', exists (select 1 from public.service_order_services where id = v_s1));
  perform pg_temp._ok('P1 o total ficou 1.975', pg_temp._total(v_os) = 1975, pg_temp._total(v_os)::text);
  perform pg_temp._ok('P1 as contas iguais', (select amount from public.receivables where id = v_saldo) = 975
                                         and (select status from public.receivables where id = v_saldo) = 'pending');
  perform pg_temp._ok('P1 nenhuma trilha nova', pg_temp._trilhas(v_os) = 0);
end $$;

-- ═══ P2 forma da OS-00119 ═══════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_a uuid := pg_temp._serv(v_os, 'Instalação', 7000);
  v_b uuid := pg_temp._serv(v_os, 'Teste de carga', 300);
  v_c uuid := pg_temp._serv(v_os, 'Deslocamento', 96);
  v_saldo uuid; v_cob uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  perform pg_temp._conta(v_cli, v_os, 7000, 7000, 'Sinal', current_date);
  v_saldo := pg_temp._conta(v_cli, v_os, 396, 0, 'Saldo', current_date + 10);
  v_cob := pg_temp._cobranca(v_cli, v_os, v_saldo, 486.16, 'sent');
  r := pg_temp._porta(v_os, v_b, 'remover');
  perform pg_temp._ok('P2 passou', r.estado = '00000', coalesce(r.msg, ''));
  perform pg_temp._ok('P2 a linha saiu', not exists (select 1 from public.service_order_services where id = v_b));
  perform pg_temp._ok('P2 total 7.096', pg_temp._total(v_os) = 7096, pg_temp._total(v_os)::text);
  perform pg_temp._ok('P2 saldo 96 pendente', (select amount = 96 and balance_amount = 96 and status = 'pending'
                                                 from public.receivables where id = v_saldo));
  perform pg_temp._ok('P2 Σ contas = total', pg_temp._soma(v_os) = pg_temp._total(v_os));
  perform pg_temp._ok('P2 1 trilha', pg_temp._trilhas(v_os) = 1, pg_temp._trilhas(v_os)::text);
  perform pg_temp._ok('P2 alteradas', r.res #> '{recebiveis,alteradas}' @> jsonb_build_array(jsonb_build_object('de', 396, 'para', 96)),
                      (r.res -> 'recebiveis')::text);
  perform pg_temp._ok('P2 cobrança: segue o saldo ou vem o aviso',
    (select amount from public.collections where id = v_cob) = 96
    or pg_temp._avisos(r.res) like '%já enviada de "Saldo" ainda mostra R$ 486,16; o saldo da conta agora é R$ 96,00%',
    (r.res -> 'recebiveis' -> 'avisos')::text);
end $$;

-- ═══ P3 MF003 ═══════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_a uuid := pg_temp._serv(v_os, 'Instalação', 7000);
  v_b uuid := pg_temp._serv(v_os, 'Teste de carga', 396);
  v_saldo uuid; v_cob uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  perform pg_temp._conta(v_cli, v_os, 7000, 7000, 'Sinal', current_date);
  v_saldo := pg_temp._conta(v_cli, v_os, 396, 0, 'Saldo', current_date + 10);
  v_cob := pg_temp._cobranca(v_cli, v_os, v_saldo, 396, 'sent');
  r := pg_temp._porta(v_os, v_b, 'remover');
  perform pg_temp._ok('P3 MF003', r.estado = 'MF003' and r.msg like '%cobre o novo total%"Saldo"%ficaria zerada%', r.estado || ' ' || coalesce(r.msg, ''));
  perform pg_temp._ok('P3 nada mudou', exists (select 1 from public.service_order_services where id = v_b)
    and pg_temp._total(v_os) = 7396
    and (select amount = 396 and status = 'pending' from public.receivables where id = v_saldo)
    and (select amount = 396 and status = 'sent' from public.collections where id = v_cob)
    and pg_temp._trilhas(v_os) = 0);
end $$;

-- ═══ P12 MF003 sem nada pago (forma da OS-00096) ═══════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli, 'completed');
  v_a uuid := pg_temp._serv(v_os, 'Revisão do motor', 628.90);
  v_saldo uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  v_saldo := pg_temp._conta(v_cli, v_os, 628.90, 0, 'Saldo', current_date + 10);
  r := pg_temp._porta(v_os, v_a, 'remover');
  perform pg_temp._ok('P12 MF003 sem falar em pagamento', r.estado = 'MF003'
    and r.msg like 'o novo total ficaria em R$ 0,00 e a conta "Saldo" (R$ 628,90) ficaria zerada%'
    and r.msg not like '%pag%', r.estado || ' ' || coalesce(r.msg, ''));
  perform pg_temp._ok('P12 nada mudou', exists (select 1 from public.service_order_services where id = v_a)
    and pg_temp._total(v_os) = 628.90
    and (select amount = 628.90 and status = 'pending' from public.receivables where id = v_saldo)
    and pg_temp._trilhas(v_os) = 0);
  r := pg_temp._porta(v_os, v_a, 'editar', null, 0);
  perform pg_temp._ok('P12 preço 0 no único item: a mesma frase', r.estado = 'MF003'
    and r.msg like 'o novo total ficaria em R$ 0,00%' and r.msg not like '%pag%', r.estado || ' ' || coalesce(r.msg, ''));
end $$;

-- ═══ P4 achado 5 ════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_a uuid := pg_temp._serv(v_os, 'Projeto', 5500);
  v_b uuid := pg_temp._serv(v_os, 'Banco de baterias', 6500);
  v_p1 uuid; v_p2 uuid; v_cob1 uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  perform pg_temp._conta(v_cli, v_os, 2000, 2000, 'Sinal', current_date);
  v_p1 := pg_temp._conta(v_cli, v_os, 5000, 3000, 'Parcela 1', current_date + 10);
  v_p2 := pg_temp._conta(v_cli, v_os, 5000, 0, 'Parcela 2', current_date + 20);
  v_cob1 := pg_temp._cobranca(v_cli, v_os, v_p1, 2000, 'sent');
  r := pg_temp._porta(v_os, v_b, 'remover');
  perform pg_temp._ok('P4 passou', r.estado = '00000', coalesce(r.msg, ''));
  perform pg_temp._ok('P4 P1 = 3.000 paid', (select amount = 3000 and balance_amount = 0 and status = 'paid' from public.receivables where id = v_p1),
                      (select amount || ' ' || status from public.receivables where id = v_p1));
  perform pg_temp._ok('P4 P2 = 500 pending', (select amount = 500 and status = 'pending' from public.receivables where id = v_p2),
                      (select amount || ' ' || status from public.receivables where id = v_p2));
  perform pg_temp._ok('P4 Σ 5.500', pg_temp._soma(v_os) = 5500 and pg_temp._total(v_os) = 5500);
  perform pg_temp._ok('P4 payment_status não é paid', (select payment_status from public.service_orders where id = v_os) <> 'paid',
                      (select payment_status from public.service_orders where id = v_os));
  perform pg_temp._ok('P4 cobrança da P1 paga pelo gatilho', (select status from public.collections where id = v_cob1) = 'paid',
                      (select status from public.collections where id = v_cob1));
  perform pg_temp._ok('P4 aviso de quitada', pg_temp._avisos(r.res) like '%"Parcela 1" ficou quitada%');
end $$;

-- ═══ P5 cobertura parcial ═══════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_a uuid := pg_temp._serv(v_os, 'Instalação', 1500);
  v_b uuid := pg_temp._serv(v_os, 'Banco de baterias', 2500);
  v_ra uuid; v_rb uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  v_ra := pg_temp._conta(v_cli, v_os, 1000, 800, 'A', current_date);
  v_rb := pg_temp._conta(v_cli, v_os, 1000, 0, 'B', current_date + 10);
  r := pg_temp._porta(v_os, v_b, 'remover');
  perform pg_temp._ok('P5 passou', r.estado = '00000', coalesce(r.msg, ''));
  perform pg_temp._ok('P5 A >= 800', (select amount from public.receivables where id = v_ra) >= 800);
  perform pg_temp._ok('P5 B = 375', (select amount from public.receivables where id = v_rb) = 375,
                      (select amount::text from public.receivables where id = v_rb));
  perform pg_temp._ok('P5 nenhuma negativa e Σ <= 1.500', pg_temp._soma(v_os) <= 1500
    and not exists (select 1 from public.receivables where service_order_id = v_os and (amount <= 0 or balance_amount < 0)));
end $$;

-- ═══ P6 editar subindo ══════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_a uuid := pg_temp._serv(v_os, 'Instalação', 2000);
  v_saldo uuid; v_os2 uuid; v_b uuid; v_q uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  perform pg_temp._conta(v_cli, v_os, 1000, 1000, 'Sinal', current_date);
  v_saldo := pg_temp._conta(v_cli, v_os, 1000, 0, 'Saldo', current_date + 10);
  r := pg_temp._porta(v_os, v_a, 'editar', null, 2500);
  perform pg_temp._ok('P6 subir com saldo: saldo 1.500', r.estado = '00000'
    and (select amount from public.receivables where id = v_saldo) = 1500 and pg_temp._soma(v_os) = 2500, coalesce(r.msg, ''));

  v_os2 := pg_temp._os(v_cli, 'completed');
  v_b := pg_temp._serv(v_os2, 'Revisão', 2000);
  perform public.recalc_so_totals(v_os2);
  v_q := pg_temp._conta(v_cli, v_os2, 2000, 2000, 'Total', current_date);
  r := pg_temp._porta(v_os2, v_b, 'editar', null, 2300);
  perform pg_temp._ok('P6 concluída e quitada: conta igual', r.estado = '00000'
    and (select amount = 2000 and status = 'paid' from public.receivables where id = v_q) and pg_temp._total(v_os2) = 2300, coalesce(r.msg, ''));
  perform pg_temp._ok('P6 aviso "não há conta em aberto"',
    pg_temp._avisos(r.res) like '%não há conta em aberto: faltam R$ 300,00 sem cobrança%', (r.res -> 'recebiveis')::text);
end $$;

-- ═══ P7 piso só na descida ══════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_a uuid := pg_temp._serv(v_os, 'Serviço semente', 100);
  v_c uuid; v_os2 uuid; v_b uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  v_c := pg_temp._conta(v_cli, v_os, 3035, 3035, 'Pago antes', current_date);
  r := pg_temp._porta(v_os, v_a, 'editar', null, null, 'Serviço semente renomeado');
  perform pg_temp._ok('P7 renomear passa', r.estado = '00000'
    and (select name_snapshot from public.service_order_services where id = v_a) = 'Serviço semente renomeado', coalesce(r.msg, ''));
  r := pg_temp._porta(v_os, v_a, 'editar', null, 200);
  perform pg_temp._ok('P7 subir passa, contas intactas', r.estado = '00000' and pg_temp._total(v_os) = 200
    and (select amount = 3035 and status = 'paid' from public.receivables where id = v_c)
    and pg_temp._avisos(r.res) like '%continua abaixo do já pago%', coalesce(r.msg, (r.res -> 'recebiveis')::text));
  r := pg_temp._porta(v_os, v_a, 'editar', null, 150);
  perform pg_temp._ok('P7 baixar é recusado', r.estado = 'MF002' and pg_temp._total(v_os) = 200, r.estado || ' ' || coalesce(r.msg, ''));

  v_os2 := pg_temp._os(v_cli);
  v_b := pg_temp._serv(v_os2, 'Instalação', 1000);
  perform public.recalc_so_totals(v_os2);
  perform pg_temp._conta(v_cli, v_os2, 1000, 1000, 'Total', current_date);
  r := pg_temp._porta(v_os2, v_b, 'editar', null, 999.99);
  perform pg_temp._ok('P7 1 centavo dentro da tolerância passa', r.estado = '00000' and pg_temp._total(v_os2) = 999.99,
                      r.estado || ' ' || coalesce(r.msg, ''));
end $$;

-- ═══ P8 guardas ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente();
  v_canc uuid := pg_temp._os(v_cli, 'cancelled');
  v_fat uuid := pg_temp._os(v_cli, 'invoiced');
  v_inv uuid := pg_temp._os(v_cli);
  v_nf uuid := pg_temp._os(v_cli);
  v_outra uuid := pg_temp._os(v_cli);
  v_s uuid; v_x uuid; r record;
begin
  v_s := pg_temp._serv(v_canc, 'Item', 100);
  r := pg_temp._porta(v_canc, v_s, 'remover');
  perform pg_temp._ok('P8 cancelada', r.estado = '22023' and r.msg = 'OS cancelada não pode ser editada.', coalesce(r.msg, ''));
  v_s := pg_temp._serv(v_fat, 'Item', 100);
  r := pg_temp._porta(v_fat, v_s, 'remover');
  perform pg_temp._ok('P8 faturada', r.estado = '22023' and r.msg = 'OS já faturada não pode ter itens alterados.', coalesce(r.msg, ''));
  update public.service_orders set invoicing_status = 'invoiced' where id = v_inv;
  v_s := pg_temp._serv(v_inv, 'Item', 100);
  r := pg_temp._porta(v_inv, v_s, 'editar', 2);
  perform pg_temp._ok('P8 invoicing_status invoiced', r.estado = '22023' and r.msg like '%tem o faturamento registrado: alterar itens deixaria o faturamento diferente da OS.',
                      coalesce(r.msg, ''));
  insert into public.issued_fiscal_documents (document_type, origin_type, origin_id, client_id, status, number)
  values ('nfse', 'service_order', v_nf, v_cli, 'authorized', 987654);
  v_s := pg_temp._serv(v_nf, 'Item', 100);
  r := pg_temp._porta(v_nf, v_s, 'remover');
  perform pg_temp._ok('P8 NFS-e autorizada', r.estado = '22023' and r.msg like '%tem a NFS-e nº 987654 autorizada: alterar itens deixaria a nota diferente da OS.',
                      coalesce(r.msg, ''));
  perform pg_temp._ok('P8 a linha da OS com nota ficou', exists (select 1 from public.service_order_services where id = v_s));
  -- item de outra OS: a OS pedida passa nas guardas, o item é de outra
  v_x := pg_temp._serv(v_outra, 'Item de outra OS', 100);
  r := pg_temp._porta(pg_temp._os(v_cli), v_x, 'remover');
  perform pg_temp._ok('P8 item de outra OS', r.estado = '22023' and r.msg = 'Item não encontrado neste orçamento/OS.'
    and exists (select 1 from public.service_order_services where id = v_x), coalesce(r.msg, ''));
  r := pg_temp._porta(v_outra, v_x, 'apagar');
  perform pg_temp._ok('P8 ação inválida', r.estado = '22023' and r.msg like 'Ação desconhecida%', coalesce(r.msg, ''));
end $$;

-- ═══ P9 a linha ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_prod uuid; v_p uuid; v_s uuid; r record;
begin
  insert into public.products (name, active) values ('Disjuntor Teste Piso ' || pg_temp._letras(6), true) returning id into v_prod;
  insert into public.service_order_parts (service_order_id, product_id, quantity, unit_cost_snapshot, unit_sale_snapshot,
                                          line_total_cost, line_total_sale, discount_amount)
  values (v_os, v_prod, 2, 60, 100, 120, 170, 30) returning id into v_p;
  v_s := pg_temp._serv(v_os, 'Instalação do inversor', 800, 80);
  perform public.recalc_so_totals(v_os);
  r := pg_temp._porta(v_os, v_p, 'editar', 3);
  perform pg_temp._ok('P9 peça 3 × 100 − 30 = 270, custo 180', r.estado = '00000'
    and (select line_total_sale = 270 and line_total_cost = 180 and discount_amount = 30 from public.service_order_parts where id = v_p)
    and (r.res #>> '{item,depois,total}')::numeric = 270, coalesce(r.msg, r.res::text));
  r := pg_temp._porta(v_os, v_s, 'editar', null, 899.99);
  perform pg_temp._ok('P9 serviço 899,99 − 80 = 819,99', r.estado = '00000'
    and (select line_total from public.service_order_services where id = v_s) = 819.99
    and pg_temp._total(v_os) = 270 + 819.99, coalesce(r.msg, ''));
  r := pg_temp._porta(v_os, v_s, 'editar', null, 50);
  perform pg_temp._ok('P9 desconto maior que o bruto', r.estado = '22023'
    and r.msg like 'A linha "Instalação do inversor" tem desconto de R$ 80,00, maior que o novo valor bruto (R$ 50,00).%'
    and (select line_total from public.service_order_services where id = v_s) = 819.99, coalesce(r.msg, ''));
  r := pg_temp._porta(v_os, v_p, 'editar', null, null, 'Outro nome');
  perform pg_temp._ok('P9 nome em peça recusado', r.estado = '22023' and r.msg like '%é um produto do catálogo%', coalesce(r.msg, ''));
  r := pg_temp._porta(v_os, v_s, 'editar', 0);
  perform pg_temp._ok('P9 quantidade 0 recusada', r.estado = '22023', coalesce(r.msg, ''));
end $$;

-- ═══ P10 arredondamento ═════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente(); v_os uuid := pg_temp._os(v_cli);
  v_a uuid := pg_temp._serv(v_os, 'Instalação', 2000);
  v_b uuid := pg_temp._serv(v_os, 'Extra', 1000);
  v_1 uuid; v_2 uuid; v_3 uuid; r record;
begin
  perform public.recalc_so_totals(v_os);
  v_1 := pg_temp._conta(v_cli, v_os, 1000, 0, 'Parcela 1', current_date + 10);
  v_2 := pg_temp._conta(v_cli, v_os, 1000, 0, 'Parcela 2', current_date + 20);
  v_3 := pg_temp._conta(v_cli, v_os, 1000, 0, 'Parcela 3', current_date + 30);
  r := pg_temp._porta(v_os, v_b, 'remover');
  perform pg_temp._ok('P10 666,67 + 666,67 + 666,66', r.estado = '00000'
    and (select amount from public.receivables where id = v_1) = 666.67
    and (select amount from public.receivables where id = v_2) = 666.67
    and (select amount from public.receivables where id = v_3) = 666.66
    and pg_temp._soma(v_os) = 2000, coalesce(r.msg, (r.res -> 'recebiveis')::text));
end $$;

-- ═══ P11 permissões ═════════════════════════════════════════════════════════════════════════
select pg_temp._ok('P11 anon sem EXECUTE na porta',
  not has_function_privilege('anon', 'public.os_item_alterar(uuid, uuid, text, numeric, numeric, text)', 'execute'));
select pg_temp._ok('P11 authenticated sem EXECUTE na porta',
  not has_function_privilege('authenticated', 'public.os_item_alterar(uuid, uuid, text, numeric, numeric, text)', 'execute'));
select pg_temp._ok('P11 service_role com EXECUTE na porta',
  has_function_privilege('service_role', 'public.os_item_alterar(uuid, uuid, text, numeric, numeric, text)', 'execute'));
select pg_temp._ok('P11 redistribuir fechada para anon, authenticated e service_role',
  not has_function_privilege('anon', 'private.os_recebiveis_redistribuir(uuid, numeric, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.os_recebiveis_redistribuir(uuid, numeric, uuid)', 'execute')
  and not has_function_privilege('service_role', 'private.os_recebiveis_redistribuir(uuid, numeric, uuid)', 'execute'));

select teste, ok, detalhe from _resultado order by ok, teste;

rollback;

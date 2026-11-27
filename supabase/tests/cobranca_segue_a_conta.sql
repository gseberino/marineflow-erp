-- Prova: a cobrança aberta ligada a uma conta segue o saldo e o vencimento da conta (migration
-- 20270303100000_cobranca_segue_a_conta).
--
--   S1  valor: conta de 1.000 com cobrança 'sent' → conta vai a 800, a cobrança vai a 800 e segue 'sent'; conta a 1.200
--       → 1.200 (CB-2 A: segue sempre). O histórico (trg_historico) grava a mudança da cobrança no audit_log
--   S2  pagamento parcial pela RPC: 300 de 1.000 → conta parcial, cobrança aberta com 700; mais 700 → conta paga,
--       cobrança 'paid' com amount 700 (a última parcela), paid_amount 1.000 e confirmada 'auto'
--   S2c amount = paid = 2.800 com 'paid' numa conta de 2.869,50 (o ajustar_ao_valor_do_banco) → a cobrança paga fica 2.800
--   S2d conta paga SEM pagamento novo (1.000 com 800 pagos cai para 800, 'paid', o item cancelado): a cobrança fecha com
--       o valor que tinha (200, sem "última parcela") e a nota "Fechada sem pagamento novo"
--   S3  nasce velha: cobrança de 3.000 com vencimento qualquer para uma conta de saldo 3.300 → grava 3.300 e o vencimento
--       da conta; para conta paga → fica como veio; trocar o receivable_id para outra conta → copia a nova
--   S4  vencimento (o UPDATE de receivables.due_date que sync_balance_due_on_completion e _agenda_desfazer_marco fazem):
--       'sent' e 'overdue' seguem; 'overdue' com vencimento novo ≥ hoje volta a 'sent' (houve whatsapp_sent) ou
--       'pending' (sem envio nenhum)
--   S5  conclusão real da OS (UPDATE de status para 'completed' → trg_sync_balance_due_on_completion): a conta "vence na
--       conclusão" passa a vencer no dia da saída, e a cobrança 'sent' dela também (o gatilho antigo só mexia na 'pending')
--   S6  [CB-6] estornar_pagamento de conta paga: a cobrança paga reabre ('sent', com o SALDO — 700 de 1.000 pagos em 700 +
--       300 com o 700 estornado, nem o cheio nem a última parcela —, paid_* nulos, nota 'Reaberta'); com outra cobrança
--       aberta na conta (nascida com 550), a paga não reabre e a aberta vai ao saldo (600)
--   S6c conta paga → 'overdue' (desvio declarado: o ramo d vale para qualquer situação aberta): a cobrança paga reabre
--   S6d conta paga → 'cancelled': a cobrança paga continua paga
--   S7  saldo 0 sem 'paid' (amount = paid_amount mantendo partially_paid): a cobrança não vai a R$ 0 nem muda
--   S8  fatura: mudar a conta por fora → 55000 e nada muda; com a marca da fatura acesa, pagamento parcial → a cobrança
--       segue o saldo sem erro da _fatura_trava_cobranca
--   S9  grants e estrutura: anon e authenticated sem EXECUTE nas duas funções; gatilho em UPDATE OF status, amount,
--       paid_amount, due_date; trg_historico e trg_collections_nasce_com_a_conta existem em collections
--   S9d histórico da OS: a linha de uma cobrança sai como "Cobrança: <parcela>", não "collections"; paid_method tem rótulo
--   S10 cobrança SEM conta e cobrança 'cancelled' da mesma conta não são tocadas
--   S11 conta cancelada: a cobrança aberta NÃO muda (CB-3 é da F2); cancel_service_order_cascade devolve
--       collections_cancelled com a contagem de antes
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; a partir do repositório principal, que é o linkado)
--
--   npx supabase@2.111.0 db query --linked -f supabase/tests/cobranca_segue_a_conta.sql --output json
--
-- Seguro em produção: usuário, cliente, barco, OS, contas, fatura e cobranças de teste criados aqui; nada é enviado.
-- Termina em ROLLBACK. A tabela final tem de mostrar ok = true em todas as linhas. Uma linha false é defeito.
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
  values (v_id, 'Teste cobrança segue a conta (' || p_role || ')', 'teste-cobranca-conta-' || v_id || '@teste.invalido', p_role, true);
  return v_id;
end $$;

create function pg_temp._cliente() returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.clients (type, name, phone, whatsapp)
  values ('individual', 'Cliente Teste Cobrança Conta ' || pg_temp._letras(6), '(48) 3333-0000', '(48) 99999-0000')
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

create function pg_temp._conta(p_cli uuid, p_os uuid, p_valor numeric, p_pago numeric default 0,
                               p_venc date default current_date + 10) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.receivables (client_id, service_order_id, description, issue_date, due_date, amount, paid_amount,
                                  balance_amount, status)
  values (p_cli, p_os, 'Teste cobrança segue a conta', least(current_date, p_venc), p_venc, p_valor, p_pago, p_valor - p_pago,
          case when p_pago >= p_valor then 'paid' when p_pago > 0 then 'partially_paid' else 'pending' end)
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp._cobranca(p_cli uuid, p_os uuid, p_conta uuid, p_valor numeric, p_status text default 'pending',
                                  p_venc date default date '2030-01-01') returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.collections (client_id, service_order_id, receivable_id, amount, due_date, status)
  values (p_cli, p_os, p_conta, p_valor, p_venc, p_status)
  returning id into v_id;
  return v_id;
end $$;

-- ═══ S1–S7, S10 ══════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_adm uuid := pg_temp._usuario('admin');
  v_cli uuid := pg_temp._cliente();
  v_os uuid := pg_temp._os(v_cli);
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  a uuid; b uuid; k uuid; k2 uuid; k3 uuid; r jsonb; v_pag uuid;
  c public.collections%rowtype;
  v_hist integer;
begin
  -- S1
  a := pg_temp._conta(v_cli, v_os, 1000);
  k := pg_temp._cobranca(v_cli, v_os, a, 1000, 'sent');
  update public.receivables set amount = 800, balance_amount = 800 where id = a;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S1a conta a 800: a cobrança vai a 800 e segue enviada',
    c.amount = 800 and c.status = 'sent', format('amount %s status %s', c.amount, c.status));
  update public.receivables set amount = 1200, balance_amount = 1200 where id = a;
  select * into c from public.collections where id = k;
  select count(*) into v_hist from public.audit_log l
   where l.table_name = 'collections' and l.record_id = k and l.action = 'update' and l.new_value ? 'amount';
  insert into _resultado values ('S1b conta a 1.200: a cobrança vai a 1.200; histórico grava as 2 mudanças',
    c.amount = 1200 and v_hist = 2, format('amount %s, linhas de histórico %s', c.amount, v_hist));

  -- S2
  a := pg_temp._conta(v_cli, v_os, 1000);
  k := pg_temp._cobranca(v_cli, v_os, a, 1000);
  r := public.register_payment_and_update_balance(a, null, 300, current_date, 'pix', 1, 0, 300, 'teste parcial', v_adm)::jsonb;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S2a pagamento parcial de 300: conta parcial, cobrança aberta com 700',
    r ->> 'status' = 'partially_paid' and c.amount = 700 and c.status = 'pending', format('rpc %s; cobrança %s %s', r, c.amount, c.status));
  r := public.register_payment_and_update_balance(a, null, 700, current_date, 'pix', 1, 0, 700, 'teste resto', v_adm)::jsonb;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S2b o resto de 700: cobrança paga com amount 700, paid 1.000, auto',
    r ->> 'status' = 'paid' and c.status = 'paid' and c.amount = 700 and c.paid_amount = 1000 and c.payment_confirmed_by = 'auto',
    format('rpc %s; cobrança %s amount %s paid %s por %s', r ->> 'status', c.status, c.amount, c.paid_amount, c.payment_confirmed_by));

  -- S2c
  a := pg_temp._conta(v_cli, v_os, 2869.50);
  k := pg_temp._cobranca(v_cli, v_os, a, 2869.50, 'sent');
  update public.receivables set amount = 2800, paid_amount = 2800, balance_amount = 0, status = 'paid' where id = a;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S2c ajuste ao valor do banco (2.869,50 → 2.800 pagos): cobrança paga com 2.800',
    c.status = 'paid' and c.amount = 2800 and c.paid_amount = 2800, format('%s amount %s paid %s', c.status, c.amount, c.paid_amount));

  -- S2d (revisão de 27/11/2026)
  a := pg_temp._conta(v_cli, v_os, 1000, 800);
  k := pg_temp._cobranca(v_cli, v_os, a, 1000, 'sent');   -- nasce com o saldo: 200
  update public.receivables set amount = 800, balance_amount = 0, status = 'paid' where id = a;   -- paid_amount fica 800
  select * into c from public.collections where id = k;
  insert into _resultado values ('S2d conta paga sem pagamento novo: cobrança fecha com o valor que tinha (200) e a nota',
    c.status = 'paid' and c.amount = 200 and c.paid_amount = 800
      and coalesce(c.notes, '') like '%Fechada sem pagamento novo: a conta ficou paga com o que já tinha entrado%',
    format('%s amount %s paid %s notes %s', c.status, c.amount, c.paid_amount, c.notes));
  a := pg_temp._conta(v_cli, v_os, 500);
  k := pg_temp._cobranca(v_cli, v_os, a, 500);
  r := public.register_payment_and_update_balance(a, null, 500, current_date, 'pix', 1, 0, 500, 'teste quita', v_adm)::jsonb;
  insert into _resultado values ('S2e conta paga POR pagamento: a cobrança fecha sem a nota de "sem pagamento novo"',
    (select status = 'paid' and coalesce(notes, '') not like '%sem pagamento novo%' from public.collections where id = k),
    (select coalesce(notes, '(sem nota)') from public.collections where id = k));

  -- S3
  a := pg_temp._conta(v_cli, v_os, 3300, 0, current_date + 7);
  k := pg_temp._cobranca(v_cli, v_os, a, 3000, 'pending', date '2030-05-05');
  select * into c from public.collections where id = k;
  insert into _resultado values ('S3a cobrança nasce com 3.000 para conta de 3.300: grava 3.300 e o vencimento da conta',
    c.amount = 3300 and c.due_date = current_date + 7, format('amount %s due %s', c.amount, c.due_date));
  b := pg_temp._conta(v_cli, v_os, 50, 50);
  k2 := pg_temp._cobranca(v_cli, v_os, b, 45, 'pending', date '2030-05-05');
  select * into c from public.collections where id = k2;
  insert into _resultado values ('S3b cobrança para conta paga: fica como veio',
    c.amount = 45 and c.due_date = date '2030-05-05', format('amount %s due %s', c.amount, c.due_date));
  b := pg_temp._conta(v_cli, v_os, 500, 0, current_date + 3);
  update public.collections set receivable_id = b where id = k;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S3c trocar a conta da cobrança: copia o saldo e o vencimento da nova',
    c.amount = 500 and c.due_date = current_date + 3, format('amount %s due %s', c.amount, c.due_date));

  -- S4 (vencidas: conta com vencimento passado; o UPDATE de due_date é o que a conclusão e o desfazer fazem)
  a := pg_temp._conta(v_cli, v_os, 1000, 0, current_date - 20);
  k := pg_temp._cobranca(v_cli, v_os, a, 1000, 'overdue');
  insert into public.collection_contacts (collection_id, contact_type, notes) values (k, 'whatsapp_sent', 'teste');
  b := pg_temp._conta(v_cli, v_os, 400, 0, current_date - 20);
  k2 := pg_temp._cobranca(v_cli, v_os, b, 400, 'overdue');
  update public.receivables set due_date = v_hoje + 5 where id in (a, b);
  select * into c from public.collections where id = k;
  insert into _resultado values ('S4a vencida com envio, vencimento novo no futuro: volta a enviada com o vencimento novo',
    c.status = 'sent' and c.due_date = v_hoje + 5, format('%s %s', c.status, c.due_date));
  select * into c from public.collections where id = k2;
  insert into _resultado values ('S4b vencida sem envio, vencimento novo no futuro: volta a pendente',
    c.status = 'pending' and c.due_date = v_hoje + 5, format('%s %s', c.status, c.due_date));
  a := pg_temp._conta(v_cli, v_os, 700, 0, current_date - 20);   -- emissão no passado: o vencimento pode voltar
  k := pg_temp._cobranca(v_cli, v_os, a, 700, 'sent');
  update public.receivables set due_date = current_date + 2 where id = a;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S4c enviada segue o vencimento da conta (não só a pendente)',
    c.status = 'sent' and c.due_date = current_date + 2, format('%s %s', c.status, c.due_date));
  update public.receivables set due_date = current_date - 1 where id = a;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S4d enviada com vencimento novo no passado: segue a data, situação fica',
    c.status = 'sent' and c.due_date = current_date - 1, format('%s %s', c.status, c.due_date));

  -- S6 (revisão de 27/11/2026: os valores provam o SALDO — diferente do cheio e da última parcela)
  a := pg_temp._conta(v_cli, v_os, 1000);
  k := pg_temp._cobranca(v_cli, v_os, a, 1000, 'sent');
  insert into public.collection_contacts (collection_id, contact_type, notes) values (k, 'whatsapp_sent', 'teste');
  r := public.register_payment_and_update_balance(a, null, 700, current_date, 'cash', 1, 0, 700, 'teste parte 1', v_adm)::jsonb;
  v_pag := (r ->> 'payment_id')::uuid;
  r := public.register_payment_and_update_balance(a, null, 300, current_date, 'cash', 1, 0, 300, 'teste parte 2', v_adm)::jsonb;
  -- a cobrança fechou com a última parcela (300); estornar os 700 deixa a conta com 300 pagos e saldo 700
  r := public.estornar_pagamento(v_pag, 'teste estorno', v_adm);
  select * into c from public.collections where id = k;
  insert into _resultado values ('S6a estorno de 700 (de 700 + 300): a cobrança paga reabre como enviada, com o saldo 700, sem paid_* e com a nota',
    r ->> 'situacao_da_conta' = 'partially_paid' and c.status = 'sent' and c.amount = 700 and c.paid_at is null
      and c.paid_amount is null and c.payment_confirmed_by is null and coalesce(c.notes, '') like '%Reaberta: o pagamento da conta foi desfeito.%',
    format('conta %s; cobrança %s %s paid_at %s notes %s', r ->> 'situacao_da_conta', c.status, c.amount, c.paid_at, c.notes));
  a := pg_temp._conta(v_cli, v_os, 600);
  k := pg_temp._cobranca(v_cli, v_os, a, 600);
  r := public.register_payment_and_update_balance(a, null, 600, current_date, 'cash', 1, 0, 600, 'teste quita', v_adm)::jsonb;
  v_pag := (r ->> 'payment_id')::uuid;
  k2 := pg_temp._cobranca(v_cli, v_os, a, 550, 'pending');   -- nasce depois de a conta ficar paga: fica com os 550
  r := public.estornar_pagamento(v_pag, 'teste estorno', v_adm);
  insert into _resultado values ('S6b conta com outra cobrança aberta (550): a paga não reabre; a aberta vai ao saldo (600)',
    (select status from public.collections where id = k) = 'paid'
      and (select amount from public.collections where id = k2) = 600
      and (select count(*) from public.collections where receivable_id = a and status in ('pending','sent','viewed','overdue','disputed')) = 1,
    format('paga %s; aberta %s', (select status from public.collections where id = k), (select amount from public.collections where id = k2)));

  -- S6c / S6d: a conta paga muda de situação por UPDATE direto (como o desfazer e a reabertura da OS fazem)
  a := pg_temp._conta(v_cli, v_os, 450, 450, current_date - 5);
  k := pg_temp._cobranca(v_cli, v_os, a, 450, 'paid');
  update public.receivables set status = 'overdue', paid_amount = 0, balance_amount = 450 where id = a;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S6c conta paga → vencida: a cobrança paga reabre (pendente, sem envio) com o saldo',
    c.status = 'pending' and c.amount = 450 and c.due_date = current_date - 5 and c.paid_amount is null
      and coalesce(c.notes, '') like '%Reaberta%', format('%s %s %s', c.status, c.amount, c.due_date));
  a := pg_temp._conta(v_cli, v_os, 350, 350);
  k := pg_temp._cobranca(v_cli, v_os, a, 350, 'paid');
  update public.receivables set status = 'cancelled', paid_amount = 0, balance_amount = 0 where id = a;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S6d conta paga → cancelada: a cobrança paga continua paga',
    c.status = 'paid' and c.amount = 350 and coalesce(c.notes, '') not like '%Reaberta%', format('%s %s', c.status, c.amount));

  -- S7
  a := pg_temp._conta(v_cli, v_os, 1000, 400);
  k := pg_temp._cobranca(v_cli, v_os, a, 600);
  update public.receivables set amount = 400, balance_amount = 0 where id = a;   -- fica 'partially_paid'
  select * into c from public.collections where id = k;
  insert into _resultado values ('S7 saldo 0 sem paga: a cobrança não vai a R$ 0 nem muda',
    c.amount = 600 and c.status = 'pending', format('amount %s %s', c.amount, c.status));

  -- S10
  a := pg_temp._conta(v_cli, v_os, 1000);
  k := pg_temp._cobranca(v_cli, v_os, a, 999, 'cancelled');
  k3 := pg_temp._cobranca(v_cli, v_os, null, 777);
  update public.receivables set amount = 900, balance_amount = 900 where id = a;
  insert into _resultado values ('S10 cobrança cancelada da conta e cobrança sem conta não são tocadas',
    (select amount from public.collections where id = k) = 999 and (select amount from public.collections where id = k3) = 777,
    format('cancelada %s; sem conta %s', (select amount from public.collections where id = k), (select amount from public.collections where id = k3)));
exception when others then
  insert into _resultado values ('S1–S10', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ S8 fatura ════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_adm uuid := pg_temp._usuario('admin');
  v_cli uuid := pg_temp._cliente();
  v_os uuid := pg_temp._os(v_cli);
  v_fat uuid;
  a uuid; k uuid;
  c public.collections%rowtype;
  v_erro text;
begin
  a := pg_temp._conta(v_cli, v_os, 1000);
  k := pg_temp._cobranca(v_cli, v_os, a, 1000, 'sent');
  insert into public.invoices (invoice_number, client_id, issue_date, due_date)
  values ('FAT-TESTE-' || pg_temp._letras(6), v_cli, current_date, current_date + 10) returning id into v_fat;
  perform set_config('marineflow.fatura', v_fat::text, true);
  update public.receivables set invoice_id = v_fat where id = a;
  update public.collections set invoice_id = v_fat where id = k;
  perform set_config('marineflow.fatura', '', true);

  begin
    update public.receivables set amount = 900, balance_amount = 900 where id = a;
    v_erro := 'passou';
  exception when others then
    v_erro := sqlstate;
  end;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S8a conta da fatura mudada por fora: 55000 e a cobrança não muda',
    v_erro = '55000' and c.amount = 1000, format('erro %s, cobrança %s', v_erro, c.amount));

  perform set_config('marineflow.fatura', v_fat::text, true);
  perform public.register_payment_and_update_balance(a, null, 250, current_date, 'cash', 1, 0, 250, 'teste fatura', v_adm);
  perform set_config('marineflow.fatura', '', true);
  select * into c from public.collections where id = k;
  insert into _resultado values ('S8b com a marca da fatura: pagamento parcial, a cobrança segue o saldo (750) sem erro da trava',
    c.amount = 750 and c.status = 'sent', format('%s %s', c.amount, c.status));
exception when others then
  insert into _resultado values ('S8 fatura', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ S11 conta cancelada ══════════════════════════════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente();
  v_os uuid := pg_temp._os(v_cli);
  v_os2 uuid := pg_temp._os(v_cli);
  a uuid; k uuid; r json;
  c public.collections%rowtype;
begin
  a := pg_temp._conta(v_cli, v_os, 1000);
  k := pg_temp._cobranca(v_cli, v_os, a, 1000, 'sent');
  update public.receivables set status = 'cancelled' where id = a;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S11a conta cancelada: a cobrança aberta NÃO muda (CB-3 é da F2)',
    c.status = 'sent' and c.amount = 1000, format('%s %s', c.status, c.amount));

  a := pg_temp._conta(v_cli, v_os2, 1000);
  perform pg_temp._cobranca(v_cli, v_os2, a, 1000, 'sent');
  perform pg_temp._cobranca(v_cli, v_os2, null, 300, 'pending');
  r := public.cancel_service_order_cascade(v_os2, 'teste cobrança segue a conta');
  insert into _resultado values ('S11b cancel_service_order_cascade: collections_cancelled = 2, como antes',
    (r ->> 'collections_cancelled')::int = 2
      and (select count(*) from public.collections where service_order_id = v_os2 and status <> 'cancelled') = 0,
    r::text);
exception when others then
  insert into _resultado values ('S11', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ S5 conclusão real da OS (revisão de 27/11/2026) ═════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ves uuid;
  v_os uuid;
  a uuid; k uuid;
  c public.collections%rowtype;
begin
  insert into public.vessels (client_id, name) values (v_cli, 'Barco' || pg_temp._letras(8)) returning id into v_ves;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at, created_at)
  values (pg_temp._numero_livre(), v_cli, v_ves, 'in_progress', 'approved', now(), clock_timestamp())
  returning id into v_os;
  a := pg_temp._conta(v_cli, v_os, 900, 0, v_hoje + 10);   -- o vencimento provisório "na conclusão"
  update public.receivables set due_on_completion = true where id = a;
  k := pg_temp._cobranca(v_cli, v_os, a, 900, 'sent');
  -- saída hoje ao meio-dia de Brasília: o gatilho usa check_out_at::date na sessão em UTC (15h UTC, o mesmo dia)
  update public.service_orders set status = 'completed', check_out_at = (v_hoje + time '12:00') at time zone 'America/Sao_Paulo'
   where id = v_os;
  select * into c from public.collections where id = k;
  insert into _resultado values ('S5 conclusão real: a conta "na conclusão" vence no dia da saída, e a cobrança ENVIADA dela também',
    (select due_date from public.receivables where id = a) = v_hoje and c.due_date = v_hoje and c.status = 'sent',
    format('conta %s; cobrança %s %s', (select due_date from public.receivables where id = a), c.status, c.due_date));
exception when others then
  insert into _resultado values ('S5', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ S9d histórico da OS (revisão de 27/11/2026) ══════════════════════════════════════════════
do $$
declare
  v_cli uuid := pg_temp._cliente();
  v_os uuid := pg_temp._os(v_cli);
  a uuid; k uuid;
  v_itens text[];
  v_campos text[];
begin
  a := pg_temp._conta(v_cli, v_os, 1000);   -- descrição 'Teste cobrança segue a conta'
  k := pg_temp._cobranca(v_cli, v_os, a, 1000, 'sent');
  update public.collections set paid_method = 'pix' where id = k;
  select array_agg(distinct private.historico_linha(l) ->> 'item'),
         array_agg(m ->> 'campo') filter (where m is not null)
    into v_itens, v_campos
    from public.audit_log l
    left join lateral jsonb_array_elements(private.historico_linha(l) -> 'mudancas') m on true
   where l.table_name = 'collections' and l.record_id = k;
  insert into _resultado values ('S9d histórico: a linha da cobrança é "Cobrança: <parcela>" e paid_method tem rótulo',
    v_itens = array['Cobrança: Teste cobrança segue a conta'] and 'Forma do pagamento' = any(v_campos)
      and not ('Paid Method' = any(v_campos)),
    format('itens %s; campos %s', v_itens, v_campos));
exception when others then
  insert into _resultado values ('S9d', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ S9 grants e estrutura ════════════════════════════════════════════════════════════════════
do $$
declare
  v_f1 constant text := 'public.sync_collection_from_receivable()';
  v_f2 constant text := 'public._cobranca_nasce_com_a_conta()';
  v_cols text[];
begin
  select array_agg(a.attname::text order by a.attname) into v_cols
    from pg_trigger t join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = any(t.tgattr)
   where t.tgrelid = 'public.receivables'::regclass and t.tgname = 'trg_sync_collection_from_receivable';
  insert into _resultado values ('S9a anon e logado sem EXECUTE nas duas funções; search_path vazio',
    not has_function_privilege('anon', v_f1, 'execute') and not has_function_privilege('authenticated', v_f1, 'execute')
    and not has_function_privilege('anon', v_f2, 'execute') and not has_function_privilege('authenticated', v_f2, 'execute')
    and (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
          where p.oid in (v_f1::regprocedure, v_f2::regprocedure)),
    'ok se true');
  insert into _resultado values ('S9b gatilho da conta em UPDATE OF amount, due_date, paid_amount, status',
    v_cols = array['amount', 'due_date', 'paid_amount', 'status'], coalesce(v_cols::text, 'sem gatilho'));
  insert into _resultado values ('S9c trg_historico e trg_collections_nasce_com_a_conta em collections',
    (select count(*) from pg_trigger t where t.tgrelid = 'public.collections'::regclass
       and t.tgname in ('trg_historico', 'trg_collections_nasce_com_a_conta')) = 2, 'ok se true');
exception when others then
  insert into _resultado values ('S9', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ok nulo (asserção que deu NULL) conta como falha
select teste, ok is true as ok, detalhe from _resultado order by teste;

rollback;

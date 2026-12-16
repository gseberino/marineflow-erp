-- Teste do vencimento "na entrega" no dia de Brasília (16/12/2026). Roda dentro de um DO que termina em exceção:
-- tudo é desfeito. Espera: PASSOU. Uma OS de teste concluída às 23:59 de Brasília (02:59 UTC do dia seguinte)
-- põe a parcela "na entrega" no próprio dia de Brasília; uma parcela já paga não muda.
do $$
declare
  v_cli uuid; v_ves uuid; v_os uuid; d1 date; d2 date;
begin
  select v.id, v.client_id into v_ves, v_cli from public.vessels v join public.clients c on c.id = v.client_id where c.active limit 1;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status)
    values ('OS-T0600', v_cli, v_ves, 'scheduled') returning id into v_os;
  insert into public.receivables (service_order_id, client_id, description, issue_date, due_date, amount, balance_amount,
                                  paid_amount, status, is_deposit, due_on_completion) values
    (v_os, v_cli, 'Parcela teste', date '2020-01-01', date '2020-02-01', 10, 10, 0, 'pending', false, true),
    (v_os, v_cli, 'Parcela paga',  date '2020-01-01', date '2020-02-01', 10, 0, 10, 'paid',    false, true);

  update public.service_orders
     set status = 'completed', check_out_at = timestamptz '2020-01-14 23:59:00-03'
   where id = v_os;

  select due_date into d1 from public.receivables where service_order_id = v_os and description = 'Parcela teste';
  select due_date into d2 from public.receivables where service_order_id = v_os and description = 'Parcela paga';

  if d1 is distinct from date '2020-01-14' then
    raise exception 'FALHOU: parcela na entrega venceu em %, esperado 2020-01-14', d1;
  end if;
  if d2 is distinct from date '2020-02-01' then
    raise exception 'FALHOU: parcela paga mudou para %', d2;
  end if;
  raise exception 'PASSOU';
end $$;

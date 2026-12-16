-- Vencimento "na entrega" no dia de Brasília (16/12/2026). Resolve o NOVO-agenda-21.
-- O gatilho sync_balance_due_on_completion punha a parcela "na entrega" em check_out_at::date, que usa o fuso
-- da sessão (UTC). Quem concluía depois das 21h de Brasília ganhava o vencimento no dia seguinte. Foi o que
-- aconteceu com a OS-00150 e a OS-00151, concluídas às 23:59 de 15/12, que saíram vencendo em 16/12.
-- Agora usa o dia de Brasília da saída e, sem saída, _hoje_brt(). A assinatura, o SECURITY DEFINER, o
-- search_path e o gatilho (trg_sync_balance_due_on_completion) ficam como estão.
create or replace function public.sync_balance_due_on_completion()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_due date := coalesce((new.check_out_at at time zone 'America/Sao_Paulo')::date, public._hoje_brt());
begin
  update public.receivables
     set due_date = v_due
   where service_order_id = new.id
     and due_on_completion = true
     and status not in ('paid', 'cancelled');

  update public.collections c
     set due_date = v_due
    from public.receivables r
   where c.receivable_id = r.id
     and r.service_order_id = new.id
     and r.due_on_completion = true
     and c.status = 'pending';

  return new;
end;
$function$;

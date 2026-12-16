-- Teste do agenda_rascunho_gravar_estes (16/12/2026). Roda dentro de um DO que termina em exceção: tudo é desfeito.
-- Espera: PASSOU. Dois rascunhos de entrega (OS de teste); gravar_estes com o 1º grava só ele: a OS 1 conclui, a OS 2
-- segue aberta e o rascunho dela também; lista vazia não grava nada; a configuração não sobra na transação.
do $$
declare
  v_dono uuid := (select id from public.app_users where id = 'ece63ee6-4036-4167-91ba-80226388b534');
  v_cli uuid; v_ves uuid; v_os1 uuid; v_os2 uuid; v_ids1 uuid[]; r jsonb; r0 jsonb; s1 text; s2 text; n2 int;
begin
  select v.id, v.client_id into v_ves, v_cli from public.vessels v join public.clients c on c.id = v.client_id where c.active limit 1;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, scheduled_start_at, scheduled_end_at)
    values ('OS-90701', v_cli, v_ves, 'scheduled', now() - interval '3 hours', now() - interval '1 hour') returning id into v_os1;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, scheduled_start_at, scheduled_end_at)
    values ('OS-90702', v_cli, v_ves, 'scheduled', now() - interval '3 hours', now() - interval '1 hour') returning id into v_os2;

  perform public.agenda_rascunho_andamento(v_dono, 'painel', 'OS-90701', 'entregou', p_trecho => 'entreguei a OS-90701 hoje');
  perform public.agenda_rascunho_andamento(v_dono, 'painel', 'OS-90702', 'entregou', p_trecho => 'entreguei a OS-90702 hoje');
  select array_agg(id) into v_ids1 from public.agenda_rascunho where service_order_id = v_os1 and estado = 'aberto';
  if v_ids1 is null then raise exception 'FALHOU: o rascunho da OS-90701 não nasceu'; end if;

  r0 := public.agenda_rascunho_gravar_estes(v_dono, '{}'::uuid[]);
  if (r0 ->> 'gravados')::int <> 0 then raise exception 'FALHOU: lista vazia gravou: %', r0; end if;

  r := public.agenda_rascunho_gravar_estes(v_dono, v_ids1);
  select status into s1 from public.service_orders where id = v_os1;
  select status into s2 from public.service_orders where id = v_os2;
  select count(*) into n2 from public.agenda_rascunho where service_order_id = v_os2 and estado = 'aberto';

  if (r ->> 'ok')::boolean is not true then raise exception 'FALHOU: não gravou: %', r; end if;
  if s1 <> 'completed' then raise exception 'FALHOU: OS-90701 ficou %', s1; end if;
  if s2 = 'completed' or n2 = 0 then raise exception 'FALHOU: a OS-90702 foi junto (status %, abertos %)', s2, n2; end if;
  if exists (select 1 from public.agenda_rascunho where id = any (v_ids1) and estado <> 'gravado') then
    raise exception 'FALHOU: rascunho da OS-90701 não ficou gravado';
  end if;
  if coalesce(current_setting('agenda.somente_rascunhos', true), '') <> '' then
    raise exception 'FALHOU: a configuração sobrou';
  end if;
  raise exception 'PASSOU';
end $$;

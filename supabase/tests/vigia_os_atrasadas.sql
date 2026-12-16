-- Teste do vigia de OS atrasadas (15/12/2026). Roda dentro de um DO que termina em exceção: tudo é desfeito.
-- Espera: PASSOU. Cobre: desligado não faz nada; OS concluída, orçamento (draft) e OS com fim no futuro não
-- entram; as atrasadas vão por ordem de fim; a 1ª frase (a linha do fechamento) cabe em 90 caracteres e
-- leva só os números; rodar de novo no mesmo dia não repete. Roda numa terça de 2020, antes de qualquer OS
-- de verdade: não mexe nas OS reais.
do $$
declare
  r0 jsonb; r1 jsonb; r2 jsonb; t text; n int;
  v_agora timestamptz := timestamptz '2020-01-14 17:15:00-03';
  v_cli uuid; v_ves uuid;
begin
  insert into public.app_settings (key, value) values ('vigia_os_atrasadas', 'desligado')
    on conflict (key) do update set value = 'desligado';
  r0 := public.vigia_os_atrasadas(v_agora);
  update public.app_settings set value = 'ligado' where key = 'vigia_os_atrasadas';

  select v.id, v.client_id into v_ves, v_cli from public.vessels v join public.clients c on c.id = v.client_id where c.active limit 1;
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, scheduled_end_at) values
    ('OS-T0002', v_cli, v_ves, 'scheduled', v_agora - interval '5 hours'),
    ('OS-T0001', v_cli, v_ves, 'scheduled', v_agora - interval '2 days'),
    ('OS-T0003', v_cli, v_ves, 'completed', v_agora - interval '1 day'),
    ('ORC-T0004', v_cli, v_ves, 'draft', v_agora - interval '1 day'),
    ('OS-T0005', v_cli, v_ves, 'scheduled', v_agora + interval '1 hour');

  r1 := public.vigia_os_atrasadas(v_agora);
  r2 := public.vigia_os_atrasadas(v_agora + interval '10 minutes');
  select string_agg(texto, ' || '), count(*) into t, n
    from public.avisos_do_dono where chave like 'os_atrasadas:%' and dia = date '2020-01-14';

  if r0 ->> 'motivo' = 'desligado'
     and (r1 ->> 'atrasadas')::int = 2 and (r1 ->> 'avisos')::int = 1
     and (r2 ->> 'avisos')::int = 0
     and n = 1
     and t like '2 OS passaram do fim e seguem abertas: OS-T0001, OS-T0002. OS-T0001%, fim 12/01 17h; OS-T0002%, fim hoje 12h. Se já terminou, marque como concluída; se não, me diga a nova data.'
     and length(split_part(t, '. ', 1)) <= 90
     and t not like '%OS-T0003%' and t not like '%T0004%' and t not like '%OS-T0005%' then
    raise exception 'PASSOU: %', t;
  end if;
  raise exception 'FALHOU: r0=% r1=% r2=% n=% t=%', r0, r1, r2, n, t;
end $$;

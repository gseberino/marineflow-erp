-- Vigia de OS atrasadas (15/12/2026).
--
-- O pedido do Gustavo: no fim do dia, as OS atrasadas e as pendências. O fechamento das 17:30 já leva as
-- pendências (cobranças, contatos sem resposta, agenda, escritório), mas não dizia quando uma OS passou do
-- fim marcado e continua aberta: em 15/12 a OS-00150 e a OS-00151 terminavam no dia e seguiam "agendada".
--
-- os_atrasadas(p_agora): OS (número OS-…) nem concluída, nem faturada, nem cancelada, nem entregue, com o
-- fim marcado (scheduled_end_at) já passado.
--
-- vigia_os_atrasadas(p_agora): às 17:15 dos dias úteis, um aviso por dia ao dono (aviso_registrar,
-- próxima mensagem fixa = o fechamento das 17:30). A 1ª frase é a linha que o fechamento mostra (o guardado
-- corta na 1ª frase, 90 caracteres), por isso ela leva só os números; o resto fica no aviso. Não muda a OS
-- nem fala com cliente. Liga por app_settings.vigia_os_atrasadas ('ligado' ou 'desligado').

create or replace function public.os_atrasadas(p_agora timestamptz default now())
returns table (
  os               text,
  service_order_id uuid,
  cliente          text,
  veiculo          text,
  fim              timestamptz,
  status           text
)
language sql
stable
security definer
set search_path = public
as $$
  select o.service_order_number,
         o.id,
         public._agenda_nome_legivel(coalesce(nullif(btrim(c.display_name), ''), c.name)),
         nullif(btrim(v.name), ''),
         o.scheduled_end_at,
         o.status
    from public.service_orders o
    left join public.clients c on c.id = o.client_id
    left join public.vessels v on v.id = o.vessel_id
   where o.service_order_number like 'OS-%'
     and o.status not in ('draft', 'completed', 'invoiced', 'cancelled')
     and o.cancelled_at is null
     and o.delivered_at is null
     and o.scheduled_end_at is not null
     and o.scheduled_end_at < p_agora
   order by o.scheduled_end_at, o.service_order_number;
$$;

comment on function public.os_atrasadas(timestamptz) is
  'Vigia de OS atrasadas (15/12/2026): OS abertas (não concluída, faturada, cancelada nem entregue) com o fim marcado já passado.';

create or replace function public.vigia_os_atrasadas(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_fuso   constant text := 'America/Sao_Paulo';
  v_ligado text;
  v_dono   text;
  v_dia    date := (p_agora at time zone c_fuso)::date;
  v_n      integer;
  v_nums   text[];
  v_linhas text[];
  v_abre   text;
  v_texto  text;
  v_r      jsonb;
begin
  select lower(trim(both '"' from s.value)) into v_ligado from public.app_settings s where s.key = 'vigia_os_atrasadas';
  if coalesce(v_ligado, 'desligado') <> 'ligado' then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  select d.phone into v_dono from public._comprovante_dono() d;
  if v_dono is null then
    return jsonb_build_object('rodou', false, 'motivo', 'sem_dono');
  end if;

  select count(*),
         array_agg(a.os order by a.fim, a.os),
         array_agg(a.os || coalesce(', ' || a.veiculo, '') || coalesce(' (' || a.cliente || ')', '')
                   || ', fim ' || case when (a.fim at time zone c_fuso)::date = v_dia then 'hoje'
                                       else to_char(a.fim at time zone c_fuso, 'DD/MM') end
                   || ' ' || to_char(a.fim at time zone c_fuso, 'HH24') || 'h'
                   order by a.fim, a.os)
    into v_n, v_nums, v_linhas
    from public.os_atrasadas(p_agora) a;
  if v_n = 0 then
    return jsonb_build_object('rodou', true, 'atrasadas', 0, 'avisos', 0);
  end if;

  v_abre := case
    when v_n = 1 then v_nums[1] || ' passou do fim e segue aberta'
    when v_n <= 3 then v_n || ' OS passaram do fim e seguem abertas: ' || array_to_string(v_nums, ', ')
    else v_n || ' OS passaram do fim e seguem abertas: ' || array_to_string(v_nums[1:3], ', ') || ' e mais ' || (v_n - 3)
  end;
  v_texto := v_abre || '. ' || array_to_string(v_linhas[1:5], '; ')
             || case when v_n > 5 then '; e mais ' || (v_n - 5) else '' end
             || '. Se já terminou, marque como concluída; se não, me diga a nova data.';
  if length(v_texto) > 600 then
    v_texto := v_abre || '. Se já terminou, marque como concluída; se não, me diga a nova data.';
  end if;

  v_r := public.aviso_registrar(jsonb_build_object(
    'phone', v_dono,
    'modo', public._retorno_modo_da_voz(),
    'fonte', 'os_atrasadas',
    'chave', 'os_atrasadas:' || v_dia,
    'assunto', 'os_atrasadas',
    'destino', 'proxima_fixa',
    'texto', v_texto,
    'dados', jsonb_build_object('os', to_jsonb(v_nums)),
    'agora', p_agora));

  return jsonb_build_object('rodou', true, 'atrasadas', v_n,
                            'avisos', case when v_r ->> 'decisao' = 'repetido' then 0 else 1 end);
end;
$$;

comment on function public.vigia_os_atrasadas(timestamptz) is
  'Vigia de OS atrasadas (15/12/2026): um aviso por dia ao dono, no fechamento das 17:30, com as OS abertas que passaram do fim marcado. Não muda a OS nem fala com cliente. Liga por app_settings.vigia_os_atrasadas.';

revoke all on function public.os_atrasadas(timestamptz) from public, anon, authenticated;
revoke all on function public.vigia_os_atrasadas(timestamptz) from public, anon, authenticated;
grant execute on function public.os_atrasadas(timestamptz) to service_role;
grant execute on function public.vigia_os_atrasadas(timestamptz) to service_role;

insert into public.app_settings (key, value) values ('vigia_os_atrasadas', 'ligado') on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'vigia-os-atrasadas') then
    perform cron.schedule('vigia-os-atrasadas', '15 20 * * 1-5', $c$select public.vigia_os_atrasadas(now())$c$);
  end if;
end $$;

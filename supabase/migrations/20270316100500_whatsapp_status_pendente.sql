-- Status de entrega que chega antes da mensagem (16/12/2026).
--
-- O que estava errado: no teste real de 16/12 (envio pela Evolution ao dono), o "entregue" (DELIVERY_ACK)
-- chegou ao webhook 1 a 2 s depois do envio, mas a linha da mensagem só é gravada ~12 s depois (o webhook
-- espera a fila gravar a dela primeiro, para não duplicar). O update não achava a linha e o status se perdia:
-- a mensagem ficava "sent" para sempre, e o vigia de entregas a acusaria de não entregue.
--
-- O que faz: whatsapp_status_aplicar(id, status) aplica o status na saída (só se for um avanço: sent →
-- delivered → read; failed só troca sent). Se ainda não existe saída com esse id, guarda o status em
-- whatsapp_status_pendente (fica o mais adiantado). Quando a saída é gravada, o gatilho aplica o guardado.
-- Guardados com mais de 3 dias são limpos todo dia.

create table if not exists public.whatsapp_status_pendente (
  wa_message_id text primary key,
  status        text not null check (status in ('sent', 'delivered', 'read', 'failed')),
  recebido_em   timestamptz not null default now()
);

alter table public.whatsapp_status_pendente enable row level security;
revoke all on table public.whatsapp_status_pendente from public, anon, authenticated;

comment on table public.whatsapp_status_pendente is
  'Status de entrega que chegou antes da linha da mensagem (16/12/2026). O gatilho de whatsapp_messages aplica ao gravar a saída.';

-- Quais status atuais o novo pode trocar (o mesmo que statusQuePodemSerTrocados, no webhook).
create or replace function public._whatsapp_status_trocaveis(p_novo text)
returns text[]
language sql
immutable
as $$
  select case p_novo
    when 'delivered' then array['sent', 'failed']
    when 'read'      then array['sent', 'delivered', 'failed']
    when 'failed'    then array['sent']
    else array[]::text[]
  end;
$$;

create or replace function public._whatsapp_status_ordem(p_status text)
returns integer
language sql
immutable
as $$
  select case p_status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end;
$$;

create or replace function public.whatsapp_status_aplicar(p_wa_message_id text, p_status text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if p_wa_message_id is null or btrim(p_wa_message_id) = '' or p_status not in ('sent', 'delivered', 'read', 'failed') then
    return 'ignorado';
  end if;

  update public.whatsapp_messages
     set delivery_status = p_status
   where wa_message_id = p_wa_message_id
     and direction = 'outbound'
     and delivery_status = any (public._whatsapp_status_trocaveis(p_status));
  get diagnostics v_n = row_count;
  if v_n > 0 then
    return 'aplicado';
  end if;

  if exists (select 1 from public.whatsapp_messages
              where wa_message_id = p_wa_message_id and direction = 'outbound') then
    return 'sem_mudanca';
  end if;

  insert into public.whatsapp_status_pendente as p (wa_message_id, status, recebido_em)
  values (p_wa_message_id, p_status, now())
  on conflict (wa_message_id) do update
    set status = case when public._whatsapp_status_ordem(excluded.status) > public._whatsapp_status_ordem(p.status)
                      then excluded.status else p.status end,
        recebido_em = now();
  return 'guardado';
end;
$$;

comment on function public.whatsapp_status_aplicar(text, text) is
  'Status de entrega do WhatsApp (16/12/2026): aplica na saída se for avanço; sem a saída ainda, guarda em whatsapp_status_pendente para o gatilho aplicar.';

create or replace function public._whatsapp_status_guardado_na_saida()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if new.direction = 'outbound' and new.wa_message_id is not null then
    select p.status into v_status from public.whatsapp_status_pendente p where p.wa_message_id = new.wa_message_id;
    if v_status is not null and coalesce(new.delivery_status, 'sent') = any (public._whatsapp_status_trocaveis(v_status)) then
      new.delivery_status := v_status;
    end if;
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_whatsapp_status_guardado'
                   and tgrelid = 'public.whatsapp_messages'::regclass) then
    create trigger trg_whatsapp_status_guardado
      before insert on public.whatsapp_messages
      for each row execute function public._whatsapp_status_guardado_na_saida();
  end if;
end $$;

revoke all on function public.whatsapp_status_aplicar(text, text) from public, anon, authenticated;
grant execute on function public.whatsapp_status_aplicar(text, text) to service_role;
revoke all on function public._whatsapp_status_guardado_na_saida() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'whatsapp-status-pendente-limpar') then
    perform cron.schedule('whatsapp-status-pendente-limpar', '17 7 * * *',
      $c$delete from public.whatsapp_status_pendente where recebido_em < now() - interval '3 days'$c$);
  end if;
end $$;

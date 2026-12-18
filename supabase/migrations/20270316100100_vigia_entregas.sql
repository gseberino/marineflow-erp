-- Vigia de entregas do WhatsApp (15/12/2026).
--
-- O que estava errado: o webhook só entendia o aviso de status no formato antigo da Evolution (lista,
-- status numérico). A v2 manda um objeto com status em texto ("DELIVERY_ACK", "READ"), e nada passava
-- de "sent": 287 saídas em 7 dias pareciam não entregues, e 283 delas estavam entregues ou lidas (as
-- outras 4 a Evolution não sabia dizer). O webhook foi corrigido (lerAtualizacoesDeStatus); este vigia
-- confere, a cada 15 min, o que saiu da HBR há mais de 30 min e ainda não chegou ao aparelho do contato.
--
-- O que faz: um aviso por contato por dia, pelo portão de avisos do dono (aviso_registrar, destino
-- proxima_fixa: vai na próxima mensagem fixa, não acorda ninguém). Não lê nem mostra o texto da
-- mensagem, só nome, papel, quantas e desde quando. Não reenvia nada sozinho.
--
-- Chave app_settings.vigia_entregas: 'ligado' ou 'desligado'. Entra 'desligado': só liga depois que o
-- whatsapp-webhook com a correção estiver publicado, senão todo envio pareceria não entregue.

create or replace function public._vigia_nome_do_contato(p_fone text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with q as (select public.quem_escreve(p_fone) j)
  select coalesce(
    (select coalesce(nullif(s.display_name, ''), nullif(s.trade_name, ''), s.name)
       from q, public.suppliers s
      where s.id::text = (q.j -> 'fornecedores' ->> 0)),
    (select p.name from public.payees p
      where p.active and p.phone is not null
        and public._agenda_chave_telefone(regexp_replace(p.phone, '\D', '', 'g')) = public._agenda_chave_telefone(p_fone)
      limit 1),
    (select nullif(l.name, '') from public.whatsapp_leads l where l.phone_normalized = p_fone
      order by l.id limit 1),
    p_fone);
$$;

comment on function public._vigia_nome_do_contato(text) is
  'Vigia de entregas: nome legível do contato (fornecedor, equipe, lead) ou o próprio número.';

create or replace function public.vigia_entregas(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_fuso    constant text := 'America/Sao_Paulo';
  v_ligado  text;
  v_dono    text;
  v_dia     date := (p_agora at time zone c_fuso)::date;
  v_avisos  integer := 0;
  v_casos   integer := 0;
  v_papel   text;
  v_nome    text;
  v_r       jsonb;
  r         record;
begin
  select lower(trim(both '"' from s.value)) into v_ligado from public.app_settings s where s.key = 'vigia_entregas';
  if coalesce(v_ligado, 'desligado') <> 'ligado' then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  select d.phone into v_dono from public._comprovante_dono() d;
  if v_dono is null then
    return jsonb_build_object('rodou', false, 'motivo', 'sem_dono');
  end if;

  for r in
    select m.phone_normalized fone,
           count(*) n,
           count(*) filter (where m.delivery_status = 'failed') falhas,
           min(m.occurred_at) desde
      from public.whatsapp_messages m
     where m.direction = 'outbound'
       and m.delivery_status in ('sent', 'failed')
       and m.wa_message_id is not null
       and m.occurred_at >= p_agora - interval '24 hours'
       and m.occurred_at <  p_agora - interval '30 minutes'
       and m.phone_normalized ~ '^[0-9]{10,13}$'
       and public._agenda_chave_telefone(m.phone_normalized) <> public._agenda_chave_telefone(v_dono)
     group by m.phone_normalized
  loop
    v_casos := v_casos + 1;
    v_papel := coalesce(public.quem_escreve(r.fone) ->> 'papel', 'novo');
    v_papel := case v_papel when 'novo' then 'contato novo' else v_papel end;
    v_nome  := public._vigia_nome_do_contato(r.fone);
    v_r := public.aviso_registrar(jsonb_build_object(
      'phone', v_dono,
      'modo', public._retorno_modo_da_voz(),
      'fonte', 'whatsapp',
      'chave', 'entrega:' || r.fone || ':' || v_dia,
      'assunto', 'contato:' || r.fone,
      'destino', 'proxima_fixa',
      'texto', format('WhatsApp: %s para %s %s desde %s. Confira o número ou mande pelo celular.',
                      case when r.n = 1 then '1 mensagem' else r.n || ' mensagens' end,
                      case when v_nome = r.fone then r.fone || ' (' || v_papel || ')'
                           else v_nome || ' (' || v_papel || ', ' || r.fone || ')' end,
                      case when r.falhas > 0 then 'deu erro no envio' else 'sem confirmação de entrega' end,
                      to_char(r.desde at time zone c_fuso, 'DD/MM HH24:MI')),
      'dados', jsonb_build_object('fone', r.fone, 'mensagens', r.n, 'falhas', r.falhas),
      'agora', p_agora));
    if v_r ->> 'decisao' <> 'repetido' then
      v_avisos := v_avisos + 1;
    end if;
  end loop;

  return jsonb_build_object('rodou', true, 'contatos', v_casos, 'avisos', v_avisos);
end;
$$;

comment on function public.vigia_entregas(timestamptz) is
  'Vigia de entregas (15/12/2026): saídas da HBR há mais de 30 min (até 24 h) sem entrega confirmada viram um aviso por contato por dia na próxima mensagem fixa do dono. Não lê o texto, não reenvia. Liga por app_settings.vigia_entregas.';

revoke all on function public._vigia_nome_do_contato(text) from public, anon, authenticated;
revoke all on function public.vigia_entregas(timestamptz) from public, anon, authenticated;
grant execute on function public.vigia_entregas(timestamptz) to service_role;

insert into public.app_settings (key, value) values ('vigia_entregas', 'desligado') on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'vigia-entregas') then
    perform cron.schedule('vigia-entregas', '*/15 11-23 * * *', $c$select public.vigia_entregas(now())$c$);
  end if;
end $$;

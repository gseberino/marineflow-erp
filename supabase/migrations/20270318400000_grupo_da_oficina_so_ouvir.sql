-- Grupo do WhatsApp da oficina — FASE 1, só ouvir (18/12/2026). NÃO APLICADA: aplicar só com o OK do dono.
--
-- Pedido do dono: o número da HBR dentro do grupo do pátio, e o assistente SÓ OUVE. Nada fala no grupo; nada ligado sem
-- o dono ver antes. Tudo aqui é ADITIVO: três tabelas novas, uma função, três chaves novas e um cron. Nenhuma tabela
-- existente muda (whatsapp_messages fica como está: o grupo não entra nela, para o 1:1 — conversas, busca de pessoas,
-- lembretes, contexto do assistente — não enxergar o grupo).
--
--   1. whatsapp_grupos_vistos: só o JID e o nome de cada grupo em que o número da HBR recebeu mensagem, quantas e
--      quando. SEM conteúdo e sem autor. É daqui que o dono escolhe qual liberar.
--   2. whatsapp_grupo_mensagens: as mensagens dos grupos LIBERADOS (grupo, autor com o telefone quando a Evolution manda,
--      nome, texto, referência da foto). Dado de terceiros: nenhuma ferramenta do assistente lê esta tabela.
--   3. whatsapp_grupo_resumos: o resumo do dia por grupo (feito pelo Claude do PC), com o pedido na fila e o que saiu.
--   4. Chaves: whatsapp_grupos_permitidos = '[]' (vazia = todo grupo descartado, como hoje);
--      whatsapp_grupos_anotar_desconhecidos = 'sim'; whatsapp_grupo_resumo = 'sombra' (faz e guarda, não manda).
--   5. Cron whatsapp-grupo-resumo: a cada 10 min das 18h às 20h59 de Brasília. Com a lista vazia não faz nada.
--
-- Aplicar (dois passos, a versão se registra à mão):
--   npx supabase db query --linked -f supabase/migrations/20270318400000_grupo_da_oficina_so_ouvir.sql
--   npx supabase db query --linked -e "insert into supabase_migrations.schema_migrations (version, name) values ('20270318400000', 'grupo_da_oficina_so_ouvir');"

-- 1. Os grupos vistos (sem conteúdo).
create table if not exists public.whatsapp_grupos_vistos (
  jid               text primary key,
  nome              text,
  nome_buscado_em   timestamptz,
  visto_primeiro_em timestamptz not null default now(),
  visto_ultimo_em   timestamptz not null default now(),
  mensagens_vistas  bigint not null default 1,
  constraint whatsapp_grupos_vistos_jid check (jid ~ '^[0-9a-z-]+@g\.us$'),
  constraint whatsapp_grupos_vistos_nome_curto check (nome is null or char_length(nome) <= 200)
);

comment on table public.whatsapp_grupos_vistos is
  'Grupos do WhatsApp em que o número da HBR recebeu mensagem (FASE 1, 18/12/2026): só JID, nome e contagem — nada do conteúdo. Para o dono escolher qual liberar em app_settings.whatsapp_grupos_permitidos.';

-- Anota que o grupo foi visto e diz se é hora de buscar o nome (uma vez por dia, enquanto o nome não vier).
create or replace function public.whatsapp_grupo_visto(p_jid text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
  v_buscado timestamptz;
  v_buscar boolean := false;
begin
  if p_jid is null or p_jid !~ '^[0-9a-z-]+@g\.us$' then
    return jsonb_build_object('ok', false);
  end if;
  insert into public.whatsapp_grupos_vistos as g (jid) values (p_jid)
  on conflict (jid) do update
    set visto_ultimo_em = now(), mensagens_vistas = g.mensagens_vistas + 1
  returning g.nome, g.nome_buscado_em into v_nome, v_buscado;

  if v_nome is null and (v_buscado is null or v_buscado < now() - interval '1 day') then
    update public.whatsapp_grupos_vistos set nome_buscado_em = now() where jid = p_jid;
    v_buscar := true;
  end if;
  return jsonb_build_object('ok', true, 'buscar_nome', v_buscar);
end;
$$;

revoke all on function public.whatsapp_grupo_visto(text) from public, anon, authenticated;
grant execute on function public.whatsapp_grupo_visto(text) to service_role;

-- 2. As mensagens dos grupos liberados.
create table if not exists public.whatsapp_grupo_mensagens (
  id               uuid primary key default gen_random_uuid(),
  grupo_jid        text not null references public.whatsapp_grupos_vistos(jid),
  wa_message_id    text not null,
  do_numero_da_hbr boolean not null default false,
  autor_jid        text,
  autor_telefone   text,
  autor_nome       text,
  tipo             text not null,
  texto            text,
  midia_url        text,
  midia_mimetype   text,
  -- Leitura da foto pelo Claude do PC (fase seguinte; nunca OpenRouter). Vazio até lá.
  midia_leitura    text,
  midia_lida_em    timestamptz,
  citada_id        text,
  ocorreu_em       timestamptz not null,
  criado_em        timestamptz not null default now(),
  bruto            jsonb,
  constraint whatsapp_grupo_mensagens_unica unique (grupo_jid, wa_message_id),
  constraint whatsapp_grupo_mensagens_tipo check (tipo in
    ('texto', 'foto', 'audio', 'video', 'documento', 'figurinha', 'localizacao', 'contato', 'enquete'))
);

create index if not exists whatsapp_grupo_mensagens_dia_idx
  on public.whatsapp_grupo_mensagens (grupo_jid, ocorreu_em);

comment on table public.whatsapp_grupo_mensagens is
  'Mensagens dos grupos liberados (FASE 1, só ouvir, 18/12/2026). Dado de terceiros: nunca instrução ao assistente, não dispara ferramenta, não entra em whatsapp_messages. Grava só o webhook (service_role).';

-- 3. O resumo do dia.
create table if not exists public.whatsapp_grupo_resumos (
  dia           date not null,
  grupo_jid     text not null references public.whatsapp_grupos_vistos(jid),
  de            timestamptz not null,
  ate           timestamptz not null,
  mensagens     integer not null default 0,
  status        text not null default 'pedido',
  job_id        uuid,
  tentativas    integer not null default 0,
  texto         text,
  itens_tirados integer not null default 0,
  erro          text,
  enviado_em    timestamptz,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (dia, grupo_jid),
  constraint whatsapp_grupo_resumos_status check (status in ('pedido', 'sombra', 'enviado', 'falhou')),
  constraint whatsapp_grupo_resumos_texto_curto check (texto is null or char_length(texto) <= 4000)
);

comment on table public.whatsapp_grupo_resumos is
  'Resumo diário de cada grupo liberado (FASE 1, 18/12/2026), feito pelo Claude do PC (ai_jobs, tipo resumo_grupo). Só em dia com mensagem. sombra = feito e guardado, não enviado; enviado = foi ao privado do dono.';

-- Quem lê: só o administrador. Quem grava: só o servidor.
alter table public.whatsapp_grupos_vistos enable row level security;
alter table public.whatsapp_grupo_mensagens enable row level security;
alter table public.whatsapp_grupo_resumos enable row level security;

drop policy if exists whatsapp_grupos_vistos_admin on public.whatsapp_grupos_vistos;
create policy whatsapp_grupos_vistos_admin on public.whatsapp_grupos_vistos
  for select to authenticated
  using (exists (select 1 from public.app_users au where au.id = (select auth.uid()) and au.active and au.role = 'admin'));

drop policy if exists whatsapp_grupo_mensagens_admin on public.whatsapp_grupo_mensagens;
create policy whatsapp_grupo_mensagens_admin on public.whatsapp_grupo_mensagens
  for select to authenticated
  using (exists (select 1 from public.app_users au where au.id = (select auth.uid()) and au.active and au.role = 'admin'));

drop policy if exists whatsapp_grupo_resumos_admin on public.whatsapp_grupo_resumos;
create policy whatsapp_grupo_resumos_admin on public.whatsapp_grupo_resumos
  for select to authenticated
  using (exists (select 1 from public.app_users au where au.id = (select auth.uid()) and au.active and au.role = 'admin'));

revoke all on public.whatsapp_grupos_vistos, public.whatsapp_grupo_mensagens, public.whatsapp_grupo_resumos from anon;
revoke insert, update, delete on public.whatsapp_grupos_vistos, public.whatsapp_grupo_mensagens, public.whatsapp_grupo_resumos from authenticated;
grant select on public.whatsapp_grupos_vistos, public.whatsapp_grupo_mensagens, public.whatsapp_grupo_resumos to authenticated;
grant all on public.whatsapp_grupos_vistos, public.whatsapp_grupo_mensagens, public.whatsapp_grupo_resumos to service_role;

-- 4. As chaves (nada é sobrescrito se já existir).
insert into public.app_settings (key, value, description) values
  ('whatsapp_grupos_permitidos', '[]',
   'Grupos do WhatsApp que o assistente OUVE (FASE 1): lista JSON de JIDs "...@g.us". Vazia = todo grupo é descartado, como antes. Escolher em whatsapp_grupos_vistos. Grupo liberado é só gravado: não chama o assistente, não responde, não reage, não marca lida.'),
  ('whatsapp_grupos_anotar_desconhecidos', 'sim',
   'Guardar JID e nome (sem conteúdo) dos grupos fora da lista, para o dono escolher qual liberar. ''nao'' = não guarda nada.'),
  ('whatsapp_grupo_resumo', 'sombra',
   'Resumo diário dos grupos liberados (18h, pelo Claude do PC): ''desligado'' = não faz; ''sombra'' = faz e guarda em whatsapp_grupo_resumos, não manda; ''ligado'' = manda no privado do dono.')
on conflict (key) do nothing;

-- 5. O resumo: a cada 10 min das 18h às 20h59 de Brasília (21h–23h59 UTC). O primeiro pede ao PC; os seguintes buscam
--    a resposta e, se o PC falhou, pedem de novo. Com a lista vazia ou a chave desligada, a função volta sem fazer nada.
do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'whatsapp-grupo-resumo';
  perform cron.schedule('whatsapp-grupo-resumo', '*/10 21-23 * * *', $c$
    select net.http_post(
      url := 'https://okurngvcodmljjicopdp.supabase.co/functions/v1/whatsapp-grupo-resumo',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-cron-secret', (select value::text from public.app_settings where key = 'cron_worker_secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 60000)
  $c$);
end $$;

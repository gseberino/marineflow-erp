-- Vigia das rotinas: avisar o dono quando uma rotina falhar 2 vezes seguidas (17/12/2026).
--
-- NÃO APLICADA. Este arquivo existe para revisão.
--
-- ═══ POR QUE EXISTE ═══
--
-- A triagem de e-mail falhou TODO DIA de 25/11 a 11/12 (HTTP 402 do provedor) e ninguém percebeu por duas semanas: a
-- função rodava, respondia 200, e o trabalho dela falhava por dentro. O pg_cron também não ajuda: quase todo job chama
-- uma edge por net.http_post (assíncrono), e o cron marca 'succeeded' mesmo se a função devolver 500. E em 16 e 17/12 o
-- agendador do banco engasgou ("job startup timeout" em ~20 jobs por 2,5 h): isso é UM problema, não 20 rotinas
-- quebradas, e não pode virar 20 mensagens nem repetir a cada minuto.
--
-- ═══ O QUE CRIA ═══
--
--   1. rotinas_execucoes: uma linha por rodada de uma rotina instrumentada, gravada por rotina_registrar(rotina, ok,
--      detalhe) no fim da rodada. ok = true (fez o que devia), false (falhou), null (rodou e não havia nada a fazer:
--      não conta para "2 seguidas", só prova que rodou). O detalhe é limpo aqui (_rotina_erro_limpo): sem URL, e-mail,
--      token ou id comprido; no máximo 160 caracteres. Guarda 30 dias.
--   2. rotinas_vigiadas: o catálogo (rótulo em português, se acorda o dono, e o "sem notícia" de quem tem cadência).
--      Rotina fora do catálogo vale com o próprio nome e não acorda (vai na mensagem fixa).
--   3. rotinas_episodios: um episódio por falha seguida de uma rotina (chave origem:rotina), do primeiro erro até
--      voltar ao normal. No máximo um aberto por chave. É ele que garante "uma vez por episódio".
--   4. _vigia_rotinas_estado(agora): o retrato de agora, de quatro fontes:
--        cron        → por job ativo, as duas últimas execuções terminadas em cron.job_run_details, tirando o
--                      "job startup timeout" (que é do agendador, não do job). As duas 'failed' = falhando.
--        registro    → por rotina, os dois últimos registros com ok não nulo em rotinas_execucoes. Os dois false =
--                      falhando.
--        sem_noticia → rotina do catálogo com cadência (sem_noticia_apos): já registrou nos últimos 7 dias e não
--                      registra há mais que isso (a função caiu antes de registrar: tempo esgotado, erro de boot).
--                      Só vale com o job do cron dela ativo (job desligado de propósito não é falha).
--        agendador   → "job startup timeout" em 2 ou mais jobs diferentes nos últimos 10 minutos = engasgado.
--      Só lê dados até `agora` e dos 7 dias antes (o que cron.job_run_details guarda): rodar com um `agora` antigo
--      (o teste) não enxerga o presente.
--   5. vigia_rotinas(agora): aplica a regra a cada 10 minutos (cron vigia-rotinas, criado aqui):
--        · abre o episódio quando a rotina está falhando; atualiza enquanto continua; fecha no primeiro sinal de
--          normalidade (execução ok, registro voltou, janela do agendador limpa);
--        · avisa UMA VEZ por episódio, num aviso só por rodada (todas as rotinas que ficaram prontas para aviso na mesma
--          rodada vão juntas). Quando avisa:
--            registro    → na hora em que abre (a própria função disse que falhou duas vezes);
--            cron e sem_noticia → só com o agendador normal há 30 min (o job que falhou durante o engasgo é sintoma
--                          do agendador, e a falta de notícia também);
--            agendador   → só se o engasgo persistir 20 min (três rodadas do vigia): rajada que some sozinha em
--                          minutos não acorda ninguém e fecha calada;
--        · acorda (destino 'acorde' no portão) se alguma rotina do aviso for de dinheiro ou cliente (rotinas_vigiadas.
--          acorda); senão vai guardado para a próxima mensagem fixa (manhã 07:30 / fechamento 17:30). Assunto único
--          'rotinas_falharam': o portão acorda no máximo uma vez por dia por isso (o resto do dia vai guardado), e o
--          teto de 2 acordes por dia continua valendo;
--        · "voltou": 30 min depois de fechado (e ainda fechado), um aviso guardado para a próxima mensagem fixa
--          ("voltou ao normal (falhou de 19:46 a 22:14)"), nunca acorda. Se o aviso de falha ainda estava guardado (o
--          dono nem leu), ele é resolvido (aviso_resolver: o "está falhando" no presente some da mensagem fixa); se o
--          episódio durou menos de 1 h, não há aviso de volta (nada a dizer); se durou 1 h ou mais, fica só o
--          "voltou", que conta o período (o engasgo de 16/12, 19:46–22:14, chegaria assim na manhã seguinte);
--        · histerese contra o pisca-pisca: falhou de novo até 6 h depois de fechar, ANTES do aviso de volta, reabre o
--          mesmo episódio calado (o dono já sabe). Depois do aviso de volta, é episódio novo (e aviso novo). O
--          episódio que fechou sem nunca ter avisado (a rajada que sumiu) não reabre: o próximo começa do zero.
--   6. A chave app_settings.vigia_rotinas: 'sombra' (nasce assim) = abre, fecha e grava em rotinas_episodios o texto e o
--      destino que avisaria, sem chamar o portão e sem mandar nada; 'ligado' = avisa pelo portão (aviso_registrar,
--      fonte 'vigia_rotinas'; o acorde vai pela fila com a chave aviso:<id>, como os outros vigias); 'desligado' (ou
--      ausente/ilegível) = não roda. rotina_registrar grava em qualquer modo (é barato e é o histórico).
--      Por que a sombra não usa o modo 'sombra' do portão: _retorno_acorde_simulado conta os 'acordou' de avisos_do_dono
--      de QUALQUER modo, e um acorde-sombra daqui tiraria vaga do retorno ao cliente. A sombra fica só aqui.
--      Ligado com o episódio já "avisado em sombra": avisa de novo, agora de verdade.
--
-- ═══ O QUE FICOU DE FORA, DE PROPÓSITO ═══
--
--   · net._http_response (a resposta das chamadas http do cron): não tem a URL nem o job, o cron não guarda o id do
--     pedido (o comando descarta o retorno de net.http_post) e quase todos os jobs disparam nos mesmos minutos; ligar
--     resposta a job por horário seria chute. Guardar o id exigiria reescrever o comando dos ~30 jobs (inclusive os que
--     esta frente não pode tocar). O caminho honesto é a própria função dizer como foi (rotina_registrar) e o
--     "sem notícia" pegar a que nem chegou a registrar.
--   · ai_jobs: a falha da IA aparece no registro da rotina que dependia dela (a triagem conta o pedido ao PC que falhou
--     ou venceu). A queda do PC inteiro já tem o vigia do assistente (assistente_quedas); vigiar ai_jobs aqui avisaria
--     a mesma queda duas vezes.
--
-- ═══ O QUE MUDA AO APLICAR ═══
--
-- Nada para o dono: a chave nasce 'sombra'. As edges instrumentadas (email-imap, banking-sync, receivable-reminders)
-- passam a chamar rotina_registrar; publicadas ANTES desta migration, a chamada falha calada (registrarRotina nunca
-- lança) e nada muda. Tabelas novas e vazias: não trava tabela quente. app_settings recebe uma linha; o cron, um job.
-- Leitura do vigia: um passe em cron.job_run_details (~55 mil linhas, 35 MB, sem índice por job: um scan a cada 10 min).
--
-- Ligar (é do dono, depois de uma semana de sombra conferindo rotinas_episodios):
--   update public.app_settings set value = 'ligado' where key = 'vigia_rotinas';
-- Desfazer:
--   select cron.unschedule('vigia-rotinas');
--   delete from public.app_settings where key = 'vigia_rotinas';
--   drop function public.vigia_rotinas(timestamptz), public._vigia_rotinas_estado(timestamptz),
--     public._vigia_rotinas_texto(uuid[], text), public._vigia_rotinas_quando(timestamptz), public._vigia_rotinas_ate(timestamptz, timestamptz),
--     public.rotina_registrar(text, boolean, text, jsonb, timestamptz), public._rotina_erro_limpo(text);
--   drop table public.rotinas_episodios, public.rotinas_vigiadas, public.rotinas_execucoes;
--
-- Aplicar (CLAUDE.md, regra 1), dois passos:
--   npx supabase db query --linked -f supabase/migrations/20270318100000_vigia_rotinas.sql
--   npx supabase db query --linked -e "insert into supabase_migrations.schema_migrations (version, name) values ('20270318100000', 'vigia_rotinas');"
-- Prova: supabase/tests/vigia_rotinas.sql (termina em ROLLBACK).

-- ---------------------------------------------------------------------------------------------
-- 1. rotinas_execucoes
-- ---------------------------------------------------------------------------------------------
create table if not exists public.rotinas_execucoes (
  id            bigint generated always as identity primary key,
  rotina        text not null,
  -- true = fez o que devia; false = falhou; null = rodou sem nada a fazer (não conta para "2 seguidas")
  ok            boolean,
  detalhe       text,
  dados         jsonb not null default '{}'::jsonb,
  registrado_em timestamptz not null default now(),
  constraint rotinas_execucoes_rotina_chk check (rotina ~ '^[a-z][a-z0-9_-]{2,59}$'),
  constraint rotinas_execucoes_detalhe_chk check (detalhe is null or char_length(detalhe) <= 300),
  constraint rotinas_execucoes_dados_chk check (jsonb_typeof(dados) = 'object' and octet_length(dados::text) <= 4096)
);

comment on table public.rotinas_execucoes is
  'Vigia das rotinas (17/12/2026): uma linha por rodada de uma rotina instrumentada (rotina_registrar). ok: true fez, false falhou, null nada a fazer. Guarda 30 dias. Só o servidor grava; o admin lê.';

create index if not exists rotinas_execucoes_por_rotina on public.rotinas_execucoes (rotina, registrado_em desc);
create index if not exists rotinas_execucoes_por_data on public.rotinas_execucoes (registrado_em);

-- ---------------------------------------------------------------------------------------------
-- 2. rotinas_vigiadas (o catálogo)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.rotinas_vigiadas (
  -- o nome do registro (rotina_registrar) ou do job do cron
  rotina           text primary key,
  -- o nome que o dono lê
  rotulo           text not null,
  -- dinheiro ou cliente: a falha acorda o dono (o resto vai na mensagem fixa)
  acorda           boolean not null default false,
  -- cadência: sem nenhum registro há mais que isso = "sem notícia" (só rotinas instrumentadas)
  sem_noticia_apos interval,
  -- o job do cron que chama a rotina: desligado = o "sem notícia" não vale
  cron_job         text,
  constraint rotinas_vigiadas_rotina_chk check (rotina ~ '^[a-z][a-z0-9_-]{2,59}$'),
  constraint rotinas_vigiadas_rotulo_chk check (char_length(rotulo) between 3 and 60),
  constraint rotinas_vigiadas_sem_noticia_chk check (sem_noticia_apos is null or sem_noticia_apos >= interval '10 minutes')
);

comment on table public.rotinas_vigiadas is
  'Vigia das rotinas (17/12/2026): o rótulo que o dono lê, se a falha acorda (dinheiro/cliente) e a cadência do "sem notícia". Rotina fora daqui vale pelo nome e não acorda.';

insert into public.rotinas_vigiadas (rotina, rotulo, acorda, sem_noticia_apos, cron_job) values
  -- instrumentadas (rotina_registrar)
  ('email-imap',                 'leitura dos e-mails',          false, interval '40 minutes', 'email-imap'),
  ('triagem-email',              'triagem dos e-mails',          false, null, null),
  ('banking-sync',               'extrato do banco',             true,  interval '26 hours',   'banking-sync-daily'),
  ('receivable-reminders',       'lembretes de vencimento',      true,  null, null),
  ('regua-cobranca',             'régua de cobrança',            true,  null, null),
  -- jobs do cron (pelo nome do job)
  ('whatsapp-queue-worker',      'fila de envio do WhatsApp',    true,  null, null),
  ('retorno-minuto',             'retorno ao cliente',           true,  null, null),
  ('banking-sync-daily',         'extrato do banco',             true,  null, null),
  ('receivable-reminders-daily', 'lembretes de vencimento',      true,  null, null),
  ('regua-cobranca-horarios',    'régua de cobrança',            true,  null, null),
  ('comprovantes-vigia',         'leitura dos comprovantes',     false, null, null),
  ('ai-daily-briefing',          'mensagem da manhã',            false, null, null),
  ('ai-daily-briefing-tarde',    'fechamento da tarde',          false, null, null),
  -- o engasgo do agendador do banco (não é job: é a fonte 'agendador')
  ('agendador',                  'agendador do banco',           true,  null, null)
on conflict (rotina) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 3. rotinas_episodios
-- ---------------------------------------------------------------------------------------------
create table if not exists public.rotinas_episodios (
  id             uuid primary key default gen_random_uuid(),
  -- origem:rotina (uma rotina pode falhar por mais de uma fonte)
  chave          text not null,
  origem         text not null,
  rotina         text not null,
  -- a primeira falha da sequência (no agendador: o primeiro "startup timeout" visto)
  desde          timestamptz not null,
  falhas         integer not null default 0,
  ultimo_erro    text,
  aberto_em      timestamptz not null,
  visto_em       timestamptz not null,
  fechado_em     timestamptz,
  -- o aviso de falha (uma vez por episódio)
  avisado_em     timestamptz,
  aviso_modo     text,
  aviso_destino  text,
  aviso_decisao  text,
  aviso_id       uuid,
  aviso_texto    text,
  -- a volta ao normal
  volta_em       timestamptz,
  volta_como     text,
  volta_aviso_id uuid,
  volta_texto    text,
  reaberto       smallint not null default 0,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint rotinas_episodios_origem_chk check (origem in ('cron', 'registro', 'sem_noticia', 'agendador')),
  constraint rotinas_episodios_chave_chk check (chave = origem || ':' || rotina),
  constraint rotinas_episodios_aviso_modo_chk check (aviso_modo is null or aviso_modo in ('sombra', 'ligado')),
  constraint rotinas_episodios_aviso_destino_chk check (aviso_destino is null or aviso_destino in ('acorde', 'proxima_fixa')),
  constraint rotinas_episodios_volta_como_chk check (volta_como is null or volta_como in ('aviso', 'resolvido', 'sem_aviso', 'sombra')),
  constraint rotinas_episodios_volta_chk check (volta_em is null or fechado_em is not null),
  constraint rotinas_episodios_textos_chk check (
    (aviso_texto is null or char_length(aviso_texto) <= 600) and (volta_texto is null or char_length(volta_texto) <= 600)
    and (ultimo_erro is null or char_length(ultimo_erro) <= 300))
);

comment on table public.rotinas_episodios is
  'Vigia das rotinas (17/12/2026): uma falha seguida de uma rotina, do primeiro erro até voltar ao normal. Um aberto por chave (origem:rotina). Guarda o aviso dado (ou, na sombra, o que seria dado) e a volta. Só o servidor grava; o admin lê.';

create unique index if not exists rotinas_episodios_um_aberto on public.rotinas_episodios (chave) where fechado_em is null;
create index if not exists rotinas_episodios_por_chave on public.rotinas_episodios (chave, fechado_em desc);
create index if not exists rotinas_episodios_aviso on public.rotinas_episodios (aviso_id) where aviso_id is not null;

-- ---------------------------------------------------------------------------------------------
-- 4. RLS e privilégios (revogar de anon/authenticated POR NOME)
-- ---------------------------------------------------------------------------------------------
alter table public.rotinas_execucoes enable row level security;
alter table public.rotinas_vigiadas enable row level security;
alter table public.rotinas_episodios enable row level security;

revoke all on table public.rotinas_execucoes from public, anon, authenticated;
revoke all on table public.rotinas_vigiadas from public, anon, authenticated;
revoke all on table public.rotinas_episodios from public, anon, authenticated;
grant select on table public.rotinas_execucoes, public.rotinas_vigiadas, public.rotinas_episodios to authenticated;
grant all on table public.rotinas_execucoes, public.rotinas_vigiadas, public.rotinas_episodios to service_role;

drop policy if exists rotinas_execucoes_admin_le on public.rotinas_execucoes;
create policy rotinas_execucoes_admin_le on public.rotinas_execucoes
  for select to authenticated using (public.is_admin((select auth.uid())));
drop policy if exists rotinas_vigiadas_admin_le on public.rotinas_vigiadas;
create policy rotinas_vigiadas_admin_le on public.rotinas_vigiadas
  for select to authenticated using (public.is_admin((select auth.uid())));
drop policy if exists rotinas_episodios_admin_le on public.rotinas_episodios;
create policy rotinas_episodios_admin_le on public.rotinas_episodios
  for select to authenticated using (public.is_admin((select auth.uid())));

-- ---------------------------------------------------------------------------------------------
-- 5. _rotina_erro_limpo: a 1ª linha do erro, sem URL, e-mail, token ou id comprido; 160 caracteres
-- ---------------------------------------------------------------------------------------------
create or replace function public._rotina_erro_limpo(p text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(split_part(coalesce(p, ''), E'\n', 1));
begin
  v := regexp_replace(v, '^(ERROR|ERRO|FATAL):\s*', '', 'i');
  v := regexp_replace(v, '[a-z][a-z0-9+.-]*://\S+', '<endereço>', 'gi');
  v := regexp_replace(v, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '<e-mail>', 'g');
  v := regexp_replace(v, '(bearer|token|apikey|api_key|api-key|secret|segredo|senha|password|authorization)(\s*[:=]\s*|\s+)\S+',
                      '\1 <omitido>', 'gi');
  -- id, chave ou token comprido (uuid incluído)
  v := regexp_replace(v, '[A-Za-z0-9_\-]{24,}', '<omitido>', 'g');
  v := btrim(regexp_replace(v, '\s+', ' ', 'g'));
  if char_length(v) > 160 then
    v := left(v, 159) || '…';
  end if;
  return nullif(v, '');
end $$;

comment on function public._rotina_erro_limpo(text) is
  'Vigia das rotinas: a 1ª linha de um erro, sem URL, e-mail, token/senha nem id comprido, até 160 caracteres. É o que pode ir ao dono.';

-- ---------------------------------------------------------------------------------------------
-- 6. rotina_registrar: a entrada das edges (nunca lança)
-- ---------------------------------------------------------------------------------------------
create or replace function public.rotina_registrar(
  p_rotina text, p_ok boolean, p_detalhe text default null, p_dados jsonb default '{}'::jsonb, p_agora timestamptz default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if p_rotina is null or p_rotina !~ '^[a-z][a-z0-9_-]{2,59}$' then
    return jsonb_build_object('ok', false, 'erro', 'rotina inválida');
  end if;
  insert into public.rotinas_execucoes (rotina, ok, detalhe, dados, registrado_em)
  values (p_rotina, p_ok, public._rotina_erro_limpo(p_detalhe),
          case when jsonb_typeof(p_dados) = 'object' and octet_length(p_dados::text) <= 4096 then p_dados else '{}'::jsonb end,
          coalesce(p_agora, now()))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when others then
  return jsonb_build_object('ok', false, 'erro', left(sqlerrm, 200));
end $$;

comment on function public.rotina_registrar(text, boolean, text, jsonb, timestamptz) is
  'Vigia das rotinas: a edge diz como foi a rodada (ok true/false; null = nada a fazer) com um detalhe curto (limpo aqui). Nunca lança. Só service_role.';

-- ---------------------------------------------------------------------------------------------
-- 7. _vigia_rotinas_estado: o retrato de agora (só lê)
-- ---------------------------------------------------------------------------------------------
create or replace function public._vigia_rotinas_estado(p_agora timestamptz)
returns table (chave text, origem text, rotina text, falhando boolean, desde timestamptz, falhas integer, erro text)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  c_janela constant interval := interval '7 days';
  v_jobs   integer;
  v_desde  timestamptz;
begin
  -- (a) cron: as duas últimas execuções terminadas de cada job ativo, sem o "job startup timeout" (é do agendador)
  return query
  with runs as (
    select d.jobid, d.status, d.return_message, d.start_time,
           row_number() over (partition by d.jobid order by d.start_time desc, d.runid desc) as n
      from cron.job_run_details d
     where d.start_time <= p_agora and d.start_time > p_agora - c_janela
       and d.status in ('succeeded', 'failed')
       and not (d.status = 'failed' and d.return_message = 'job startup timeout')
  ), ult_ok as (
    select r.jobid, max(r.start_time) as t from runs r where r.status = 'succeeded' group by r.jobid
  )
  select 'cron:' || j.jobname, 'cron'::text, j.jobname::text,
         count(*) filter (where r.n <= 2) = 2 and bool_and(r.status = 'failed') filter (where r.n <= 2),
         min(r.start_time) filter (where r.status = 'failed' and r.start_time > coalesce(o.t, '-infinity'::timestamptz)),
         (count(*) filter (where r.status = 'failed' and r.start_time > coalesce(o.t, '-infinity'::timestamptz)))::integer,
         public._rotina_erro_limpo((array_agg(r.return_message order by r.start_time desc) filter (where r.status = 'failed'))[1])
    from cron.job j
    join runs r on r.jobid = j.jobid
    left join ult_ok o on o.jobid = j.jobid
   where j.active and j.jobname ~ '^[a-z][a-z0-9_-]{2,59}$'
   group by j.jobname, o.t;

  -- (b) registro: os dois últimos registros com ok não nulo de cada rotina
  return query
  with regs as (
    select e.rotina, e.ok, e.detalhe, e.registrado_em,
           row_number() over (partition by e.rotina order by e.registrado_em desc, e.id desc) as n
      from public.rotinas_execucoes e
     where e.registrado_em <= p_agora and e.registrado_em > p_agora - c_janela and e.ok is not null
  ), ult_ok as (
    select g.rotina, max(g.registrado_em) as t from regs g where g.ok group by g.rotina
  )
  select 'registro:' || g.rotina, 'registro'::text, g.rotina,
         count(*) filter (where g.n <= 2) = 2 and bool_and(not g.ok) filter (where g.n <= 2),
         min(g.registrado_em) filter (where not g.ok and g.registrado_em > coalesce(o.t, '-infinity'::timestamptz)),
         (count(*) filter (where not g.ok and g.registrado_em > coalesce(o.t, '-infinity'::timestamptz)))::integer,
         (array_agg(g.detalhe order by g.registrado_em desc) filter (where not g.ok))[1]
    from regs g
    left join ult_ok o on o.rotina = g.rotina
   group by g.rotina, o.t;

  -- (c) sem notícia: a rotina com cadência que registrou nos últimos 7 dias e se calou (com o job dela ativo)
  return query
  select 'sem_noticia:' || c.rotina, 'sem_noticia'::text, c.rotina,
         u.ultimo < p_agora - c.sem_noticia_apos, u.ultimo, 0, null::text
    from public.rotinas_vigiadas c
    cross join lateral (
      select max(e.registrado_em) as ultimo from public.rotinas_execucoes e
       where e.rotina = c.rotina and e.registrado_em <= p_agora and e.registrado_em > p_agora - c_janela) u
   where c.sem_noticia_apos is not null
     and u.ultimo is not null
     and (c.cron_job is null or exists (select 1 from cron.job j where j.jobname = c.cron_job and j.active));

  -- (d) o agendador: "job startup timeout" em 2+ jobs diferentes nos últimos 10 minutos
  select count(distinct d.jobid), min(d.start_time) into v_jobs, v_desde
    from cron.job_run_details d
   where d.start_time <= p_agora and d.start_time > p_agora - interval '10 minutes'
     and d.status = 'failed' and d.return_message = 'job startup timeout';
  chave := 'agendador:agendador';
  origem := 'agendador';
  rotina := 'agendador';
  falhando := v_jobs >= 2;
  desde := v_desde;
  falhas := v_jobs;
  erro := case when v_jobs >= 2 then v_jobs || ' rotinas não conseguiram começar nos últimos 10 min' end;
  return next;
end $$;

comment on function public._vigia_rotinas_estado(timestamptz) is
  'Vigia das rotinas: por chave (origem:rotina), se está falhando agora, desde quando, quantas vezes seguidas e o último erro (limpo). Fontes: cron (2 últimas execuções sem o startup timeout), registro (2 últimos ok não nulos), sem_noticia (cadência do catálogo) e agendador (startup timeout em 2+ jobs em 10 min). Só lê até p_agora (e 7 dias antes).';

-- ---------------------------------------------------------------------------------------------
-- 8. Os textos (curtos; a 1ª frase é a linha que a mensagem fixa mostra, cortada em 90 caracteres)
-- ---------------------------------------------------------------------------------------------
create or replace function public._vigia_rotinas_quando(p timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI');
$$;

-- o fim de um período: só a hora se for no mesmo dia do começo
create or replace function public._vigia_rotinas_ate(p_de timestamptz, p_ate timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case when (p_de at time zone 'America/Sao_Paulo')::date = (p_ate at time zone 'America/Sao_Paulo')::date
              then to_char(p_ate at time zone 'America/Sao_Paulo', 'HH24:MI')
              else to_char(p_ate at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') end;
$$;

-- p_tipo: 'falha' | 'volta'
create or replace function public._vigia_rotinas_texto(p_ids uuid[], p_tipo text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_n      integer;
  v_nomes  text;
  v_linhas text[];
  v_texto  text;
begin
  select count(*),
         string_agg('"' || coalesce(c.rotulo, e.rotina) || '"', ', ' order by e.desde, e.chave),
         array_agg(
           case
             when p_tipo = 'volta' and e.origem = 'agendador' then
               format('O agendador do banco voltou ao normal (travou de %s a %s).', public._vigia_rotinas_quando(e.desde),
                      public._vigia_rotinas_ate(e.desde, e.fechado_em))
             when p_tipo = 'volta' then
               format('A rotina "%s" voltou ao normal (falhou de %s a %s).', coalesce(c.rotulo, e.rotina),
                      public._vigia_rotinas_quando(e.desde), public._vigia_rotinas_ate(e.desde, e.fechado_em))
             when e.origem = 'agendador' then
               format('O agendador do banco está travando desde %s: rotinas automáticas (como o envio do WhatsApp) não começam na hora.',
                      public._vigia_rotinas_quando(e.desde))
               || coalesce(' Agora: ' || e.ultimo_erro || '.', '')
             when e.origem = 'sem_noticia' then
               format('A rotina "%s" não registra nenhuma execução desde %s.', coalesce(c.rotulo, e.rotina), public._vigia_rotinas_quando(e.desde))
             else
               format('A rotina "%s" falhou %s vezes seguidas desde %s.', coalesce(c.rotulo, e.rotina), greatest(e.falhas, 2),
                      public._vigia_rotinas_quando(e.desde))
               || coalesce(' Último erro: ' || rtrim(e.ultimo_erro, '.') || '.', '')
           end
           order by e.desde, e.chave)
    into v_n, v_nomes, v_linhas
    from public.rotinas_episodios e
    left join public.rotinas_vigiadas c on c.rotina = e.rotina
   where e.id = any (p_ids);

  if coalesce(v_n, 0) = 0 then
    return null;
  end if;
  if v_n = 1 then
    v_texto := v_linhas[1];
  elsif p_tipo = 'volta' then
    v_texto := format('%s rotinas voltaram ao normal: %s.', v_n, v_nomes);
  else
    v_texto := format('%s rotinas com falha: %s.', v_n, v_nomes) || ' ' || array_to_string(v_linhas, ' ');
    if char_length(v_texto) > 600 then
      v_texto := format('%s rotinas com falha: %s.', v_n, v_nomes);
    end if;
  end if;
  return left(v_texto, 600);
end $$;

comment on function public._vigia_rotinas_texto(uuid[], text) is
  'Vigia das rotinas: o texto do aviso de falha (ou de volta) dos episódios, em português curto, sem segredo (o erro já vem limpo).';

-- ---------------------------------------------------------------------------------------------
-- 9. vigia_rotinas: a rodada (cron vigia-rotinas, a cada 10 minutos)
-- ---------------------------------------------------------------------------------------------
create or replace function public.vigia_rotinas(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_fuso       constant text := 'America/Sao_Paulo';
  v_modo       text;
  v_voz        text;
  v_dono       text;
  e            record;
  ep           public.rotinas_episodios;
  v_tem        boolean;
  v_abertos    integer := 0;
  v_reabertos  integer := 0;
  v_fechados   integer := 0;
  v_ag_recente boolean;
  v_ids        uuid[];
  v_destino    text;
  v_texto      text;
  v_r          jsonb;
  v_aviso      public.avisos_do_dono;
  v_minutos    numeric;
  v_falha      jsonb := null;
  v_voltas     uuid[];
  v_volta      jsonb := null;
  v_resolvidos integer := 0;
  v_achou      boolean;
begin
  select lower(btrim(s.value, '" ')) into v_modo from public.app_settings s where s.key = 'vigia_rotinas';
  v_modo := case when v_modo in ('sombra', 'ligado') then v_modo else 'desligado' end;
  if v_modo = 'desligado' then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  -- duas rodadas ao mesmo tempo (o cron atrasado + a do minuto) não abrem nem avisam duas vezes
  perform pg_advisory_xact_lock(hashtext('vigia_rotinas'));

  -- 1. Abrir, manter, reabrir e fechar.
  for e in select * from public._vigia_rotinas_estado(p_agora) loop
    select * into ep from public.rotinas_episodios x where x.chave = e.chave and x.fechado_em is null;
    v_tem := found;
    if e.falhando then
      if v_tem then
        update public.rotinas_episodios x
           set visto_em = p_agora, falhas = greatest(x.falhas, e.falhas), ultimo_erro = coalesce(e.erro, x.ultimo_erro),
               atualizado_em = now()
         where x.id = ep.id;
      else
        -- histerese: fechou há menos de 6 h e o dono ainda não leu "voltou" → o mesmo episódio, calado
        select * into ep from public.rotinas_episodios x
         where x.chave = e.chave and x.fechado_em > p_agora - interval '6 hours' and x.volta_em is null
         order by x.fechado_em desc limit 1;
        if found then
          update public.rotinas_episodios x
             set fechado_em = null, visto_em = p_agora, falhas = greatest(x.falhas, e.falhas),
                 ultimo_erro = coalesce(e.erro, x.ultimo_erro), reaberto = least(x.reaberto + 1, 1000), atualizado_em = now()
           where x.id = ep.id;
          v_reabertos := v_reabertos + 1;
        else
          insert into public.rotinas_episodios (chave, origem, rotina, desde, falhas, ultimo_erro, aberto_em, visto_em)
          values (e.chave, e.origem, e.rotina, coalesce(e.desde, p_agora), coalesce(e.falhas, 0), e.erro, p_agora, p_agora);
          v_abertos := v_abertos + 1;
        end if;
      end if;
    elsif v_tem then
      -- o que fecha sem nunca ter avisado (a rajada que sumiu) já fecha com a volta: não reabre, o próximo começa do zero
      update public.rotinas_episodios x
         set fechado_em = p_agora,
             volta_em = case when x.avisado_em is null then p_agora end,
             volta_como = case when x.avisado_em is null then 'sem_aviso' end,
             atualizado_em = now()
       where x.id = ep.id;
      v_fechados := v_fechados + 1;
    end if;
  end loop;

  -- 2. O aviso de falha: um só para tudo o que ficou pronto nesta rodada.
  v_ag_recente := exists (select 1 from public.rotinas_episodios x
                           where x.chave = 'agendador:agendador'
                             and (x.fechado_em is null or x.fechado_em > p_agora - interval '30 minutes'));
  select array_agg(x.id order by x.desde, x.chave),
         case when bool_or(coalesce(c.acorda, false)) then 'acorde' else 'proxima_fixa' end
    into v_ids, v_destino
    from public.rotinas_episodios x
    left join public.rotinas_vigiadas c on c.rotina = x.rotina
   where x.fechado_em is null
     and (x.avisado_em is null or (v_modo = 'ligado' and x.aviso_modo = 'sombra'))
     and case x.origem
           when 'registro' then true
           when 'agendador' then x.desde <= p_agora - interval '20 minutes'
           else not v_ag_recente
         end;

  if v_ids is not null then
    v_texto := public._vigia_rotinas_texto(v_ids, 'falha');
    if v_modo = 'sombra' then
      update public.rotinas_episodios x
         set avisado_em = p_agora, aviso_modo = 'sombra', aviso_destino = v_destino, aviso_decisao = 'sombra',
             aviso_texto = v_texto, atualizado_em = now()
       where x.id = any (v_ids);
      v_falha := jsonb_build_object('modo', 'sombra', 'episodios', cardinality(v_ids), 'destino', v_destino, 'texto', v_texto);
    else
      select d.phone into v_dono from public._comprovante_dono() d;
      if v_dono is null then
        v_falha := jsonb_build_object('modo', 'ligado', 'erro', 'sem_dono');
      else
        v_voz := public._retorno_modo_da_voz();
        v_r := public.aviso_registrar(jsonb_build_object(
          'phone', v_dono,
          'modo', v_voz,
          'fonte', 'vigia_rotinas',
          'chave', 'rotinas:' || md5(array_to_string(v_ids, ',')),
          'assunto', 'rotinas_falharam',
          'destino', v_destino,
          'texto', v_texto,
          'dados', jsonb_build_object('episodios', to_jsonb(v_ids)),
          'agora', p_agora));
        if coalesce((v_r ->> 'ok')::boolean, false) then
          update public.rotinas_episodios x
             set avisado_em = p_agora, aviso_modo = 'ligado', aviso_destino = v_destino,
                 aviso_decisao = v_r ->> 'decisao', aviso_id = (v_r ->> 'id')::uuid, aviso_texto = v_texto,
                 atualizado_em = now()
           where x.id = any (v_ids);
          -- o acorde sai pela fila (o molde de linhaDoAcordeNaFila: prioridade 1, tentativas até as 20h, aviso:<id>)
          if v_r ->> 'decisao' = 'acordar' and v_voz = 'ligado' then
            v_minutos := extract(epoch from ((((p_agora at time zone c_fuso)::date + time '20:00') at time zone c_fuso) - p_agora)) / 60;
            begin
              insert into public.whatsapp_send_queue (phone_normalized, message, source, priority, max_attempts, dedupe_key, source_ref_id)
              values (v_dono, v_texto, 'vigia_rotinas', 1, greatest(1, floor((v_minutos - 5) / 10)::integer + 1),
                      'aviso:' || (v_r ->> 'id'), (v_r ->> 'id')::uuid)
              on conflict (dedupe_key) do nothing;
            exception when others then
              perform public.aviso_reabrir(jsonb_build_object('id', v_r ->> 'id', 'agora', p_agora));
            end;
          end if;
          v_falha := jsonb_build_object('modo', 'ligado', 'episodios', cardinality(v_ids), 'destino', v_destino,
                                        'decisao', v_r ->> 'decisao');
        else
          -- portão ilegível: fica para a próxima rodada (nada marcado como avisado)
          v_falha := jsonb_build_object('modo', 'ligado', 'erro', coalesce(v_r ->> 'erro', 'portao'));
        end if;
      end if;
    end if;
  end if;

  -- 3. A volta: 30 min depois de fechado (e ainda fechado). Aviso de falha ainda guardado = resolvido (some da mensagem
  --    fixa, nada a dizer); senão um "voltou" guardado para a próxima mensagem fixa (nunca acorda).
  for ep in
    select * from public.rotinas_episodios x
     where x.fechado_em is not null and x.volta_em is null and x.fechado_em <= p_agora - interval '30 minutes'
     order by x.desde
  loop
    if ep.aviso_modo = 'sombra' or v_modo = 'sombra' then
      update public.rotinas_episodios x
         set volta_em = p_agora, volta_como = 'sombra', volta_texto = public._vigia_rotinas_texto(array[ep.id], 'volta'),
             atualizado_em = now()
       where x.id = ep.id;
      continue;
    end if;
    select * into v_aviso from public.avisos_do_dono a where a.id = ep.aviso_id;
    v_achou := found;
    if v_achou and v_aviso.situacao = 'guardado'
       and not exists (select 1 from public.rotinas_episodios y where y.aviso_id = ep.aviso_id and y.fechado_em is null) then
      -- o aviso de falha (no presente) não vai mais: deixou de ser verdade
      perform public.aviso_resolver(jsonb_build_object('phone', v_aviso.phone_normalized, 'modo', v_aviso.modo,
                                                       'ids', jsonb_build_array(v_aviso.id), 'motivo', 'rotina_voltou'));
      v_resolvidos := v_resolvidos + 1;
    end if;
    if v_achou and v_aviso.situacao in ('guardado', 'resolvido') and ep.fechado_em - ep.desde < interval '1 hour' then
      -- curto e o dono nem leu: nada a dizer
      update public.rotinas_episodios x set volta_em = p_agora, volta_como = 'resolvido', atualizado_em = now() where x.id = ep.id;
    else
      -- já leu (acordou, entregue) ou durou 1 h ou mais (o resumo vai na mensagem fixa, no passado)
      v_voltas := array_append(v_voltas, ep.id);
    end if;
  end loop;

  if v_voltas is not null then
    v_texto := public._vigia_rotinas_texto(v_voltas, 'volta');
    select d.phone into v_dono from public._comprovante_dono() d;
    if v_dono is not null then
      v_r := public.aviso_registrar(jsonb_build_object(
        'phone', v_dono,
        'modo', public._retorno_modo_da_voz(),
        'fonte', 'vigia_rotinas',
        'chave', 'rotinas_voltaram:' || md5(array_to_string(v_voltas, ',')),
        'assunto', 'rotinas_voltaram',
        'destino', 'proxima_fixa',
        'texto', v_texto,
        'dados', jsonb_build_object('episodios', to_jsonb(v_voltas)),
        'agora', p_agora));
    end if;
    if v_dono is not null and coalesce((v_r ->> 'ok')::boolean, false) then
      update public.rotinas_episodios x
         set volta_em = p_agora, volta_como = 'aviso', volta_aviso_id = (v_r ->> 'id')::uuid, volta_texto = v_texto,
             atualizado_em = now()
       where x.id = any (v_voltas);
      v_volta := jsonb_build_object('episodios', cardinality(v_voltas), 'decisao', v_r ->> 'decisao');
    else
      v_volta := jsonb_build_object('episodios', cardinality(v_voltas), 'erro', coalesce(v_r ->> 'erro', 'sem_dono'));
    end if;
  end if;

  -- 4. Limpeza: registros de 30 dias; episódios fechados há 180 dias.
  delete from public.rotinas_execucoes x where x.registrado_em < p_agora - interval '30 days';
  delete from public.rotinas_episodios x where x.fechado_em < p_agora - interval '180 days' and x.volta_em is not null;

  return jsonb_build_object('rodou', true, 'modo', v_modo, 'abertos', v_abertos, 'reabertos', v_reabertos,
                            'fechados', v_fechados, 'falha', v_falha, 'volta', v_volta, 'resolvidos', v_resolvidos,
                            'em_aberto', (select count(*) from public.rotinas_episodios x where x.fechado_em is null));
end $$;

comment on function public.vigia_rotinas(timestamptz) is
  'Vigia das rotinas (17/12/2026): abre/fecha episódios de falha (cron, registro, sem notícia, agendador) e avisa o dono uma vez por episódio pelo portão (fonte vigia_rotinas): acorda se for dinheiro/cliente, senão guarda para a mensagem fixa; o agendador só depois de 20 min de engasgo; a volta vai guardada. app_settings.vigia_rotinas: sombra (só registra) | ligado | desligado.';

revoke all on function public._rotina_erro_limpo(text) from public, anon, authenticated;
revoke all on function public.rotina_registrar(text, boolean, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public._vigia_rotinas_estado(timestamptz) from public, anon, authenticated;
revoke all on function public._vigia_rotinas_quando(timestamptz) from public, anon, authenticated;
revoke all on function public._vigia_rotinas_ate(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public._vigia_rotinas_texto(uuid[], text) from public, anon, authenticated;
revoke all on function public.vigia_rotinas(timestamptz) from public, anon, authenticated;
grant execute on function public._rotina_erro_limpo(text) to service_role;
grant execute on function public.rotina_registrar(text, boolean, text, jsonb, timestamptz) to service_role;
grant execute on function public.vigia_rotinas(timestamptz) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 10. A chave (nasce 'sombra') e o cron (a cada 10 minutos)
-- ---------------------------------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('vigia_rotinas', 'sombra',
   'Vigia das rotinas (17/12/2026): sombra = grava em rotinas_episodios o que avisaria, sem mandar nada; ligado = avisa o dono pelo portão quando uma rotina falha 2 vezes seguidas (uma vez por episódio) e quando volta; desligado = não roda.')
on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'vigia-rotinas') then
    perform cron.schedule('vigia-rotinas', '3,13,23,33,43,53 * * * *', $c$select public.vigia_rotinas(now())$c$);
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Prova: a migration falha se alguma porta ficou aberta.
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_t text;
begin
  foreach v_t in array array['public.rotinas_execucoes', 'public.rotinas_vigiadas', 'public.rotinas_episodios'] loop
    if not (select relrowsecurity from pg_class where oid = v_t::regclass) then
      raise exception 'RLS desligada em %', v_t;
    end if;
    if has_table_privilege('anon', v_t, 'select') or has_table_privilege('anon', v_t, 'insert')
       or has_table_privilege('authenticated', v_t, 'insert') or has_table_privilege('authenticated', v_t, 'update')
       or has_table_privilege('authenticated', v_t, 'delete') then
      raise exception 'anon/authenticated alcançam %', v_t;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.rotina_registrar(text, boolean, text, jsonb, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.rotina_registrar(text, boolean, text, jsonb, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.vigia_rotinas(timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.vigia_rotinas(timestamptz)', 'execute') then
    raise exception 'função do vigia das rotinas exposta';
  end if;
  if not has_function_privilege('service_role', 'public.rotina_registrar(text, boolean, text, jsonb, timestamptz)', 'execute') then
    raise exception 'a edge (service_role) não alcança rotina_registrar';
  end if;
  if not exists (select 1 from public.app_settings where key = 'vigia_rotinas') then
    raise exception 'a chave vigia_rotinas não foi criada';
  end if;
  if not exists (select 1 from cron.job where jobname = 'vigia-rotinas') then
    raise exception 'o cron vigia-rotinas não foi criado';
  end if;
end $$;

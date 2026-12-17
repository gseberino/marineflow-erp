-- Prova: o vigia das rotinas (migration 20270318100000_vigia_rotinas).
--
--   V1  o erro que vai ao dono sai limpo: sem URL, e-mail, token nem id comprido; 1ª linha; até 160 caracteres
--   V2  rotina_registrar só para o servidor (anon e authenticated sem execute); rotina com nome inválido não grava
--   V3  UMA falha só não abre episódio nem avisa
--   V4  DUAS falhas seguidas abrem um episódio e avisam uma vez (sombra: grava o texto e o destino, nada no portão)
--   V5  a 3ª falha seguida não avisa de novo (o mesmo episódio, o mesmo aviso)
--   V6  "nada a fazer" (ok nulo) entre duas falhas não quebra a sequência
--   V7  volta ao normal fecha o episódio; o "voltou" só 30 min depois (sombra: grava o texto da volta)
--   V8  rajada de "job startup timeout" em vários jobs no mesmo minuto que some sozinha: episódio do agendador abre e
--       fecha calado (nunca avisado), e nenhum job vira episódio próprio
--   V9  rajada que persiste: UM aviso do agendador (não um por job), só depois de 20 min, e não repete
--   V10 job do cron com duas execuções 'failed' seguidas vira episódio, com o erro limpo; enquanto o agendador está
--       engasgado (ou voltou há menos de 30 min) não avisa
--   V11 sem notícia: a rotina com cadência que parou de registrar abre episódio; com o job do cron desligado, não
--   V12 ligado: rotina de dinheiro acorda pelo portão (fonte vigia_rotinas) e o acorde entra na fila (aviso:<id>); a
--       volta vai guardada para a próxima mensagem fixa (não acorda)
--   V13 ligado: rotina que não acorda vai guardada; voltou antes de a mensagem fixa sair = o aviso é resolvido (some) e
--       não há "voltou"
--   V13c guardado e longo (1 h ou mais): o aviso de falha some e fica só o "voltou", com o período
--   V14 falhou de novo logo depois de fechar (antes do "voltou"): reabre o mesmo episódio, calado
--   V15 desligado: não roda
--
-- ═══ COMO RODAR ═══
--
--   npx supabase db query --linked -f supabase/tests/vigia_rotinas.sql --output json
--
-- Seguro em produção: termina em ROLLBACK. O relógio de cada rodada vem no "agora" (janeiro de 2020): o vigia só lê
-- dados até esse agora e dos 7 dias antes, e o cron.job_run_details de verdade não guarda nada de 2020. Dentro da
-- transação: fecha os episódios de verdade que estiverem abertos (para não entrarem no aviso do teste), cria jobs de
-- mentira 'teste-…' com cron.schedule (o pg_cron só os veria depois do commit, que não há), grava execuções de mentira
-- (runid negativo) e, no ligado, chama o portão e põe uma linha na fila (a fila só vê depois do commit). Nada fica.
-- ANTES de a migration estar aplicada: rodar o ensaio (a migration + este corpo na mesma transação).
--
-- A tabela final tem de mostrar ok = true em todas as linhas. Uma linha false é defeito.
begin;

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;
-- runid negativo: as execuções de mentira nunca colidem com as de verdade (a sequência do pg_cron é só do dono dele)
create temp sequence _runid;

-- os episódios de verdade saem do caminho (volta tudo no rollback)
update public.rotinas_episodios
   set fechado_em = coalesce(fechado_em, now()), volta_em = coalesce(volta_em, now()),
       volta_como = coalesce(volta_como, 'sem_aviso')
 where fechado_em is null or volta_em is null;

insert into public.app_settings (key, value) values ('vigia_rotinas', 'sombra')
  on conflict (key) do update set value = 'sombra';

-- V1. O erro limpo -------------------------------------------------------------------------------------------------
insert into _resultado
select 'V1 erro limpo (sem URL, e-mail, token, id; 1ª linha; 160)',
       v not like '%https%' and v not like '%abc.example%' and v not like '%fulano@%' and v not like '%s3cr3t%'
       and v not like '%0f8fad5b-d9cb-469f-a165-70867728950e%' and v not like '%segunda linha%'
       and v like 'HTTP 402 em <endereço>%' and char_length(public._rotina_erro_limpo(repeat('x ', 200))) <= 160
       and public._rotina_erro_limpo('   ') is null,
       v
  from (select public._rotina_erro_limpo(
          'ERROR: HTTP 402 em https://abc.example/v1/x?k=1 para fulano@hbr.com token=s3cr3t id 0f8fad5b-d9cb-469f-a165-70867728950e' ||
          E'\nsegunda linha') as v) x;

-- V2. Privilégios e nome inválido ----------------------------------------------------------------------------------
insert into _resultado
select 'V2 rotina_registrar só do servidor; nome inválido não grava',
       not has_function_privilege('anon', 'public.rotina_registrar(text, boolean, text, jsonb, timestamptz)', 'execute')
       and not has_function_privilege('authenticated', 'public.rotina_registrar(text, boolean, text, jsonb, timestamptz)', 'execute')
       and not has_function_privilege('authenticated', 'public.vigia_rotinas(timestamptz)', 'execute')
       and has_function_privilege('service_role', 'public.rotina_registrar(text, boolean, text, jsonb, timestamptz)', 'execute')
       and (public.rotina_registrar('Nome Ruim!', false, 'x') ->> 'ok')::boolean = false,
       public.rotina_registrar('Nome Ruim!', false, 'x')::text;

-- V3–V7. Registro, em sombra (terça 14/01/2020, 14:00 de Brasília) ------------------------------------------------
do $$
declare
  t0 constant timestamptz := timestamptz '2020-01-14 14:00:00-03';
  r jsonb;
  n integer;
  ep public.rotinas_episodios;
begin
  -- V3: ok, depois UMA falha
  perform public.rotina_registrar('teste-uma-falha', true, null, '{}', t0 - interval '30 minutes');
  perform public.rotina_registrar('teste-uma-falha', false, 'boom', '{}', t0 - interval '20 minutes');
  -- V4/V5: ok, depois DUAS falhas
  perform public.rotina_registrar('teste-duas', true, null, '{}', t0 - interval '40 minutes');
  perform public.rotina_registrar('teste-duas', false, 'HTTP 402 (sem crédito)', '{}', t0 - interval '30 minutes');
  perform public.rotina_registrar('teste-duas', false, 'HTTP 402 (sem crédito)', '{}', t0 - interval '20 minutes');
  -- V6: falha, nada a fazer, falha
  perform public.rotina_registrar('teste-com-nulo', false, 'pedido ao PC venceu', '{}', t0 - interval '30 minutes');
  perform public.rotina_registrar('teste-com-nulo', null, null, '{}', t0 - interval '20 minutes');
  perform public.rotina_registrar('teste-com-nulo', false, 'pedido ao PC venceu', '{}', t0 - interval '10 minutes');

  r := public.vigia_rotinas(t0);

  insert into _resultado
  select 'V3 uma falha só não abre nem avisa',
         not exists (select 1 from public.rotinas_episodios where chave = 'registro:teste-uma-falha'), r::text;

  select * into ep from public.rotinas_episodios where chave = 'registro:teste-duas';
  insert into _resultado
  select 'V4 duas falhas seguidas: um episódio, avisado uma vez em sombra (nada no portão)',
         ep.id is not null and ep.fechado_em is null and ep.avisado_em = t0 and ep.aviso_modo = 'sombra'
         and ep.aviso_destino = 'proxima_fixa' and ep.desde = t0 - interval '30 minutes' and ep.falhas = 2
         and ep.aviso_texto like '%"teste-duas" falhou 2 vezes seguidas desde 14/01 13:30%HTTP 402 (sem crédito)%'
         and not exists (select 1 from public.avisos_do_dono where fonte = 'vigia_rotinas' and dia = date '2020-01-14'),
         coalesce(ep.aviso_texto, 'sem episódio') || ' | ' || r::text;

  insert into _resultado
  select 'V6 "nada a fazer" entre duas falhas não quebra a sequência',
         exists (select 1 from public.rotinas_episodios where chave = 'registro:teste-com-nulo' and fechado_em is null
                    and falhas = 2 and avisado_em = t0),
         (select string_agg(chave || ' falhas=' || falhas, ', ') from public.rotinas_episodios where chave like 'registro:teste-%');

  -- V5: a 3ª falha, 10 min depois
  perform public.rotina_registrar('teste-duas', false, 'HTTP 402 (sem crédito)', '{}', t0 + interval '5 minutes');
  r := public.vigia_rotinas(t0 + interval '10 minutes');
  select count(*) into n from public.rotinas_episodios where chave = 'registro:teste-duas';
  insert into _resultado
  select 'V5 a 3ª falha não avisa de novo',
         n = 1 and (select avisado_em = t0 and falhas = 3 and fechado_em is null
                      from public.rotinas_episodios where chave = 'registro:teste-duas'),
         'episódios=' || n || ' ' || r::text;

  -- V7: volta ao normal
  perform public.rotina_registrar('teste-duas', true, null, '{}', t0 + interval '15 minutes');
  r := public.vigia_rotinas(t0 + interval '20 minutes');
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-duas';
  insert into _resultado
  select 'V7a volta ao normal fecha o episódio (o "voltou" ainda não)',
         ep.fechado_em = t0 + interval '20 minutes' and ep.volta_em is null, r::text;
  r := public.vigia_rotinas(t0 + interval '50 minutes');
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-duas';
  insert into _resultado
  select 'V7b 30 min depois: a volta registrada (sombra), com o texto',
         ep.volta_em = t0 + interval '50 minutes' and ep.volta_como = 'sombra'
         and ep.volta_texto like 'A rotina "teste-duas" voltou ao normal (falhou de 14/01 13:30 a 14:20).',
         coalesce(ep.volta_texto, '-') || ' | ' || r::text;
end $$;

-- V8–V9. O agendador (quarta 15/01/2020) --------------------------------------------------------------------------
do $$
declare
  t0 constant timestamptz := timestamptz '2020-01-15 14:03:00-03';
  j1 bigint; j2 bigint; j3 bigint;
  r jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
  ep public.rotinas_episodios;
  n integer;
begin
  j1 := cron.schedule('teste-minuto-a', '* * * * *', 'select 1');
  j2 := cron.schedule('teste-minuto-b', '* * * * *', 'select 1');
  j3 := cron.schedule('teste-cinco', '*/5 * * * *', 'select 1');

  -- V8: rajada de 2 minutos (13:57 e 13:58), três jobs, depois tudo normal
  insert into cron.job_run_details (runid, jobid, status, return_message, start_time, end_time)
  select -nextval('_runid'), j, 'failed', 'job startup timeout', m, m
    from unnest(array[j1, j2, j3]) j, (values (t0 - interval '6 minutes'), (t0 - interval '5 minutes')) v(m);
  insert into cron.job_run_details (runid, jobid, status, return_message, start_time, end_time)
  select -nextval('_runid'), j, 'succeeded', '1 row', m, m + interval '1 second'
    from unnest(array[j1, j2]) j, generate_series(t0 - interval '4 minutes', t0 + interval '12 minutes', interval '1 minute') m;

  r := public.vigia_rotinas(t0);
  select * into ep from public.rotinas_episodios where chave = 'agendador:agendador' and fechado_em is null;
  insert into _resultado
  select 'V8a rajada vista: um episódio do agendador, não avisado; nenhum job vira episódio',
         ep.id is not null and ep.avisado_em is null and ep.falhas = 3
         and not exists (select 1 from public.rotinas_episodios where chave like 'cron:teste-%'),
         r::text;
  r := public.vigia_rotinas(t0 + interval '10 minutes');
  select * into ep from public.rotinas_episodios where chave = 'agendador:agendador' order by aberto_em desc limit 1;
  insert into _resultado
  select 'V8b a rajada sumiu: fecha calado (sem aviso, com a volta "sem_aviso")',
         ep.fechado_em = t0 + interval '10 minutes' and ep.avisado_em is null and ep.volta_como = 'sem_aviso', r::text;

  -- V9: rajada que persiste de 15:00 a 15:40, todo minuto, nos três jobs
  delete from cron.job_run_details where jobid in (j1, j2, j3);
  insert into cron.job_run_details (runid, jobid, status, return_message, start_time, end_time)
  select -nextval('_runid'), j, 'failed', 'job startup timeout', m, m
    from unnest(array[j1, j2, j3]) j,
         generate_series(timestamptz '2020-01-15 15:00:00-03', timestamptz '2020-01-15 15:40:00-03', interval '1 minute') m;

  r := public.vigia_rotinas(timestamptz '2020-01-15 15:03:00-03');
  r2 := public.vigia_rotinas(timestamptz '2020-01-15 15:13:00-03');
  select * into ep from public.rotinas_episodios where chave = 'agendador:agendador' and fechado_em is null;
  insert into _resultado
  select 'V9a antes de 20 min de engasgo: não avisa',
         ep.id is not null and ep.avisado_em is null and ep.desde = timestamptz '2020-01-15 15:00:00-03',
         r::text || ' | ' || r2::text;
  r3 := public.vigia_rotinas(timestamptz '2020-01-15 15:23:00-03');
  r4 := public.vigia_rotinas(timestamptz '2020-01-15 15:33:00-03');
  select * into ep from public.rotinas_episodios where chave = 'agendador:agendador' and fechado_em is null;
  select count(*) into n from public.rotinas_episodios where chave like 'cron:teste-%' or (chave like 'agendador:%' and avisado_em is not null and avisado_em >= timestamptz '2020-01-15 15:00:00-03');
  insert into _resultado
  select 'V9b engasgo de 20 min: UM aviso do agendador (acorda), não um por job, e não repete',
         ep.avisado_em = timestamptz '2020-01-15 15:23:00-03' and ep.aviso_destino = 'acorde' and n = 1
         and ep.aviso_texto like 'O agendador do banco está travando desde 15/01 15:%: rotinas automáticas%'
         and coalesce(jsonb_typeof(r4 -> 'falha'), 'null') = 'null',
         'n=' || n || ' ' || coalesce(ep.aviso_texto, '-') || ' | ' || r3::text || ' | ' || r4::text;
  -- fecha o engasgo para os blocos seguintes
  r := public.vigia_rotinas(timestamptz '2020-01-15 15:53:00-03');
  r := public.vigia_rotinas(timestamptz '2020-01-15 16:30:00-03');
  perform cron.unschedule(j) from unnest(array[j1, j2, j3]) j;
end $$;

-- V10–V11. Job do cron e sem notícia (quinta 16/01/2020) ---------------------------------------------------------
do $$
declare
  t0 constant timestamptz := timestamptz '2020-01-16 14:03:00-03';
  j1 bigint; j2 bigint; j3 bigint; j4 bigint;
  r jsonb;
  ep public.rotinas_episodios;
begin
  j1 := cron.schedule('teste-sql-quebrado', '*/15 * * * *', 'select 1');
  j2 := cron.schedule('teste-ruido-a', '* * * * *', 'select 1');
  j3 := cron.schedule('teste-ruido-b', '* * * * *', 'select 1');
  insert into cron.job_run_details (runid, jobid, status, return_message, start_time, end_time) values
    (-nextval('_runid'), j1, 'succeeded', '1 row', t0 - interval '50 minutes', t0 - interval '50 minutes'),
    (-nextval('_runid'), j1, 'failed', 'ERROR:  canceling statement due to statement timeout' || E'\nCONTEXT: https://x.example/a', t0 - interval '35 minutes', t0 - interval '35 minutes'),
    (-nextval('_runid'), j1, 'failed', 'job startup timeout', t0 - interval '27 minutes', t0 - interval '27 minutes'),
    (-nextval('_runid'), j1, 'failed', 'ERROR:  canceling statement due to statement timeout' || E'\nCONTEXT: https://x.example/a', t0 - interval '20 minutes', t0 - interval '20 minutes');
  -- o agendador engasgado agora (dois jobs de ruído)
  insert into cron.job_run_details (runid, jobid, status, return_message, start_time, end_time) values
    (-nextval('_runid'), j2, 'failed', 'job startup timeout', t0 - interval '2 minutes', t0 - interval '2 minutes'),
    (-nextval('_runid'), j3, 'failed', 'job startup timeout', t0 - interval '2 minutes', t0 - interval '2 minutes');

  r := public.vigia_rotinas(t0);
  select * into ep from public.rotinas_episodios where chave = 'cron:teste-sql-quebrado' and fechado_em is null;
  insert into _resultado
  select 'V10a job com 2 falhas seguidas vira episódio (o startup timeout no meio não conta); erro limpo',
         ep.id is not null and ep.falhas = 2 and ep.desde = t0 - interval '35 minutes'
         and ep.ultimo_erro = 'canceling statement due to statement timeout',
         coalesce(ep.ultimo_erro, '-') || ' | ' || r::text;
  insert into _resultado
  select 'V10b com o agendador engasgado o job não avisa', ep.avisado_em is null, r::text;

  -- o agendador volta; 30 min depois do fechamento dele o job avisa
  r := public.vigia_rotinas(t0 + interval '10 minutes');
  r := public.vigia_rotinas(t0 + interval '20 minutes');
  select * into ep from public.rotinas_episodios where chave = 'cron:teste-sql-quebrado';
  insert into _resultado
  select 'V10c agendador normal há menos de 30 min: ainda não avisa', ep.avisado_em is null, r::text;
  r := public.vigia_rotinas(t0 + interval '45 minutes');
  select * into ep from public.rotinas_episodios where chave = 'cron:teste-sql-quebrado';
  insert into _resultado
  select 'V10d agendador normal há 30 min: avisa o job (fora do catálogo: guardado)',
         ep.avisado_em = t0 + interval '45 minutes' and ep.aviso_destino = 'proxima_fixa'
         and ep.aviso_texto like 'A rotina "teste-sql-quebrado" falhou 2 vezes seguidas desde 16/01 13:28. Último erro: canceling statement due to statement timeout.',
         coalesce(ep.aviso_texto, '-') || ' | ' || r::text;

  -- V11: sem notícia
  j4 := cron.schedule('teste-cad-job', '*/10 * * * *', 'select 1');
  insert into public.rotinas_vigiadas (rotina, rotulo, acorda, sem_noticia_apos, cron_job) values
    ('teste-cadencia', 'rotina de teste', false, interval '40 minutes', 'teste-cad-job'),
    ('teste-cad-desligada', 'rotina desligada', false, interval '40 minutes', 'teste-cad-off');
  perform cron.alter_job(cron.schedule('teste-cad-off', '*/10 * * * *', 'select 1'), active := false);
  perform public.rotina_registrar('teste-cadencia', true, null, '{}', t0 - interval '2 hours');
  perform public.rotina_registrar('teste-cad-desligada', true, null, '{}', t0 - interval '2 hours');
  r := public.vigia_rotinas(t0 + interval '50 minutes');
  insert into _resultado
  select 'V11 sem notícia: abre com o job ativo; com o job desligado, não',
         exists (select 1 from public.rotinas_episodios where chave = 'sem_noticia:teste-cadencia' and fechado_em is null
                    and desde = t0 - interval '2 hours')
         and not exists (select 1 from public.rotinas_episodios where chave = 'sem_noticia:teste-cad-desligada'),
         r::text;
  perform cron.unschedule(jobid) from cron.job where jobname like 'teste-%';
end $$;

-- V12–V14. Ligado, pelo portão (sexta 17/01/2020) ----------------------------------------------------------------
update public.app_settings set value = 'ligado' where key = 'vigia_rotinas';
do $$
declare
  t0 constant timestamptz := timestamptz '2020-01-17 14:03:00-03';
  r jsonb;
  ep public.rotinas_episodios;
  ep2 public.rotinas_episodios;
  av public.avisos_do_dono;
  fila integer;
  v_voz text := public._retorno_modo_da_voz();
begin
  -- os episódios dos blocos anteriores saem do caminho (senão o ligado avisaria de novo o que a sombra já avisou)
  update public.rotinas_episodios
     set fechado_em = coalesce(fechado_em, t0 - interval '1 day'), volta_em = coalesce(volta_em, t0 - interval '1 day'),
         volta_como = coalesce(volta_como, 'sem_aviso')
   where chave like '%:teste-%' or chave = 'agendador:agendador';

  insert into public.rotinas_vigiadas (rotina, rotulo, acorda) values ('teste-dinheiro', 'rotina de dinheiro', true),
                                                                     ('teste-guardada', 'rotina guardada', false);
  perform public.rotina_registrar('teste-dinheiro', false, 'conexão com erro', '{}', t0 - interval '20 minutes');
  perform public.rotina_registrar('teste-dinheiro', false, 'conexão com erro', '{}', t0 - interval '10 minutes');
  r := public.vigia_rotinas(t0);
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-dinheiro' and fechado_em is null;
  select * into av from public.avisos_do_dono where id = ep.aviso_id;
  select count(*) into fila from public.whatsapp_send_queue where dedupe_key = 'aviso:' || ep.aviso_id and source = 'vigia_rotinas';
  insert into _resultado
  select 'V12a ligado: dinheiro acorda pelo portão (fonte vigia_rotinas) e o acorde entra na fila',
         ep.aviso_modo = 'ligado' and av.fonte = 'vigia_rotinas' and av.destino = 'acorde' and av.assunto = 'rotinas_falharam'
         and (v_voz <> 'ligado' or (av.decisao = 'acordar' and fila = 1))
         and av.texto = ep.aviso_texto,
         'voz=' || v_voz || ' decisao=' || coalesce(av.decisao, '-') || ' fila=' || fila || ' ' || r::text;

  perform public.rotina_registrar('teste-dinheiro', true, null, '{}', t0 + interval '5 minutes');
  r := public.vigia_rotinas(t0 + interval '10 minutes');
  r := public.vigia_rotinas(t0 + interval '40 minutes');
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-dinheiro';
  select * into av from public.avisos_do_dono where id = ep.volta_aviso_id;
  insert into _resultado
  select 'V12b a volta: guardada para a próxima mensagem fixa (não acorda)',
         ep.volta_como = 'aviso' and av.destino = 'proxima_fixa' and av.assunto = 'rotinas_voltaram'
         and av.decisao = 'guardar' and av.texto like 'A rotina "rotina de dinheiro" voltou ao normal%',
         coalesce(av.texto, '-') || ' | ' || r::text;

  -- V13: guardada, e volta antes da mensagem fixa → resolvido, sem "voltou"
  perform public.rotina_registrar('teste-guardada', false, 'x', '{}', t0 + interval '1 hour');
  perform public.rotina_registrar('teste-guardada', false, 'x', '{}', t0 + interval '1 hour 5 minutes');
  r := public.vigia_rotinas(t0 + interval '1 hour 10 minutes');
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-guardada' and fechado_em is null;
  select * into av from public.avisos_do_dono where id = ep.aviso_id;
  insert into _resultado
  select 'V13a ligado: rotina que não acorda vai guardada',
         av.destino = 'proxima_fixa' and av.situacao = 'guardado', coalesce(av.situacao, '-') || ' ' || r::text;
  perform public.rotina_registrar('teste-guardada', true, null, '{}', t0 + interval '1 hour 15 minutes');
  r := public.vigia_rotinas(t0 + interval '1 hour 20 minutes');
  r := public.vigia_rotinas(t0 + interval '1 hour 50 minutes');
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-guardada';
  select * into av from public.avisos_do_dono where id = ep.aviso_id;
  insert into _resultado
  select 'V13b voltou (em menos de 1 h) antes da mensagem fixa: o aviso é resolvido e não há "voltou"',
         ep.volta_como = 'resolvido' and av.situacao = 'resolvido' and ep.volta_aviso_id is null,
         coalesce(ep.volta_como, '-') || ' ' || coalesce(av.situacao, '-');

  -- V13c: guardada e longa (1 h 20 min): o aviso de falha some e fica só o "voltou", com o período
  perform public.rotina_registrar('teste-longa', false, 'z', '{}', t0 + interval '5 hours');
  perform public.rotina_registrar('teste-longa', false, 'z', '{}', t0 + interval '5 hours 5 minutes');
  r := public.vigia_rotinas(t0 + interval '5 hours 10 minutes');
  perform public.rotina_registrar('teste-longa', true, null, '{}', t0 + interval '6 hours 15 minutes');
  r := public.vigia_rotinas(t0 + interval '6 hours 20 minutes');
  r := public.vigia_rotinas(t0 + interval '6 hours 50 minutes');
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-longa';
  select * into av from public.avisos_do_dono where id = ep.volta_aviso_id;
  insert into _resultado
  select 'V13c guardada e longa: o aviso de falha some, fica o "voltou" com o período (guardado)',
         (select situacao from public.avisos_do_dono where id = ep.aviso_id) = 'resolvido'
         and ep.volta_como = 'aviso' and av.decisao = 'guardar'
         and av.texto = 'A rotina "teste-longa" voltou ao normal (falhou de 17/01 19:03 a 20:23).',
         coalesce(av.texto, '-') || ' | ' || r::text;

  -- V14: falhou de novo logo depois de fechar, antes do "voltou" → reabre calado
  perform public.rotina_registrar('teste-reabre', false, 'y', '{}', t0 + interval '2 hours');
  perform public.rotina_registrar('teste-reabre', false, 'y', '{}', t0 + interval '2 hours 5 minutes');
  r := public.vigia_rotinas(t0 + interval '2 hours 10 minutes');
  select * into ep from public.rotinas_episodios where chave = 'registro:teste-reabre' and fechado_em is null;
  perform public.rotina_registrar('teste-reabre', true, null, '{}', t0 + interval '2 hours 12 minutes');
  r := public.vigia_rotinas(t0 + interval '2 hours 15 minutes');
  perform public.rotina_registrar('teste-reabre', false, 'y', '{}', t0 + interval '2 hours 16 minutes');
  perform public.rotina_registrar('teste-reabre', false, 'y', '{}', t0 + interval '2 hours 18 minutes');
  r := public.vigia_rotinas(t0 + interval '2 hours 20 minutes');
  select * into ep2 from public.rotinas_episodios where chave = 'registro:teste-reabre' and fechado_em is null;
  insert into _resultado
  select 'V14 falhou de novo antes do "voltou": o mesmo episódio, reaberto, sem aviso novo',
         ep2.id = ep.id and ep2.reaberto = 1 and ep2.avisado_em = t0 + interval '2 hours 10 minutes'
         and (select count(*) from public.rotinas_episodios where chave = 'registro:teste-reabre') = 1
         and (select count(*) from public.avisos_do_dono where fonte = 'vigia_rotinas' and dados -> 'episodios' ? ep.id::text) = 1,
         r::text;
end $$;

-- V15. Desligado ---------------------------------------------------------------------------------------------------
update public.app_settings set value = 'desligado' where key = 'vigia_rotinas';
insert into _resultado
select 'V15 desligado: não roda', (r ->> 'motivo') = 'desligado', r::text
  from (select public.vigia_rotinas(timestamptz '2020-01-18 14:00:00-03') as r) x;

select teste, ok, detalhe from _resultado order by teste;

rollback;

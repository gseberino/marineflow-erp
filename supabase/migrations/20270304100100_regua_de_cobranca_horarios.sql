-- CRON — OK NOMEADO. Régua de cobrança, ritmo "3 por dia" (dono, 02/12/2026, 21h28 e 21h35, por voz: "Três por dia… pode
-- começar a partir de amanhã" / "pode seguir em frente"). As réguas com ritmo '3_por_dia' mandam às 9h, 13h e 17h de
-- Brasília (12:00, 16:00 e 20:00 UTC), de segunda a sexta (o feriado a edge recusa por agenda_dia_util). A rotina de
-- sempre (receivable-reminders-daily, 10:40 e 15:40) continua rodando a régua padrão e pega o "3 por dia" atrasado.
--
-- O job chama a edge receivable-reminders com ?so_regua=1 (só a régua "3 por dia": não pergunta nada ao dono, por isso
-- vale às 9h, dentro da janela da manhã). Mesmo molde do receivable-reminders-daily: cabeçalho x-cron-secret lido de
-- app_settings.cron_worker_secret (verificarCronSecret na edge, que falha fechado). A guarda no SQL só chama a edge
-- quando há régua "3 por dia" ativa: sem ela, nenhuma chamada e nenhuma linha em net._http_response.
--
-- ORDEM: depois de 20270304100000 (a tabela e a coluna ritmo) e com a edge receivable-reminders nova publicada (a antiga
-- não conhece ?so_regua=1 e, às 9h, responderia "fora da janela"; às 13h e 17h rodaria a rotina inteira).
-- Reverter: select cron.unschedule(jobid) from cron.job where jobname = 'regua-cobranca-horarios';
-- (as réguas "3 por dia" passam a sair só às 10:40 e 15:40). Sem deploy, parar todas: app_settings.regua_cobranca_ativa = 'off'.

do $$
begin
  if to_regclass('public.cobranca_reguas') is null then
    raise exception 'regua-cobranca-horarios: a tabela cobranca_reguas não existe (sobe depois de 20270304100000)';
  end if;
  if not exists (select 1 from pg_namespace where nspname = 'cron')
     or not exists (select 1 from pg_namespace where nspname = 'net') then
    raise notice 'sem pg_cron ou pg_net neste banco: nada a agendar';
    return;
  end if;

  perform cron.unschedule(jobid) from cron.job where jobname = 'regua-cobranca-horarios';
  perform cron.schedule('regua-cobranca-horarios', '0 12,16,20 * * 1-5', $c$
    select net.http_post(
      url := 'https://okurngvcodmljjicopdp.supabase.co/functions/v1/receivable-reminders?so_regua=1',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-cron-secret', (select value::text from public.app_settings where key = 'cron_worker_secret' limit 1)),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000)
    where exists (select 1 from public.cobranca_reguas where status = 'ativa' and ritmo = '3_por_dia');
  $c$);

  -- Prova: um job só, ativo, nos três horários, com a guarda e a chamada certa.
  if (select count(*) from cron.job
       where jobname = 'regua-cobranca-horarios'
         and schedule = '0 12,16,20 * * 1-5'
         and active
         and command like '%receivable-reminders?so_regua=1%'
         and command like '%ritmo = ''3_por_dia''%') <> 1 then
    raise exception 'regua-cobranca-horarios: o cron não ficou como esperado';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270304100100', 'regua_de_cobranca_horarios')
on conflict (version) do nothing;

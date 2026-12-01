-- CRON — OK do dono (01/12/2026: "pode (fila de envio a cada 1 minuto em vez de 5)").
-- A fila do WhatsApp (whatsapp-queue-worker) passa de */5 para a cada minuto. Medido nos 7 dias até 01/12/2026: 36 envios,
-- espera média de 4 min 10 s entre a hora marcada (scheduled_for) e o envio, máx. 5 min 26 s — o resumo da manhã e os
-- avisos da agenda chegavam até 5 min depois da hora. Com 1 min, a espera cai para menos de 1 min.
--
-- Só este job: o worker trava o lote antes de mandar (travarLote: 'sending' otimista; manda só as linhas que travou), então
-- duas rodadas sobrepostas não mandam a mesma linha duas vezes. Ficam em */5, de propósito:
--   whatsapp-process-scheduled — marca 'processing' item a item sem conferir o status anterior (duas rodadas podem pegar o
--     mesmo agendamento); 0 agendamentos previstos para os 7 dias seguintes em 01/12/2026.
--   whatsapp-status-worker — a mesma marca sem trava; whatsapp_status_scheduled vazia (nunca usado).
--
-- Só o horário muda (cron.alter_job); o comando do job (URL e cabeçalho) fica igual. O cron não nasceu numa migration com
-- este nome (jobname 'whatsapp-queue-worker', '*/5 * * * *', jobid 4, conferido em produção em 01/12/2026).
-- Idempotente: já em '* * * * *' = nada; horário diferente de '*/5 * * * *' = para e avisa. Banco sem pg_cron ou sem o job
-- (ambiente local) = nada.
-- Voltar: select cron.alter_job(job_id := jobid, schedule := '*/5 * * * *') from cron.job where jobname = 'whatsapp-queue-worker';

do $$
declare
  v_job   bigint;
  v_hora  text;
begin
  if not exists (select 1 from pg_namespace where nspname = 'cron') then
    raise notice 'sem pg_cron neste banco: nada a mudar';
    return;
  end if;
  select j.jobid, j.schedule into v_job, v_hora from cron.job j where j.jobname = 'whatsapp-queue-worker';
  if v_job is null then
    raise notice 'o cron whatsapp-queue-worker não existe neste banco: nada a mudar';
    return;
  end if;
  if v_hora = '* * * * *' then
    return;
  end if;
  if v_hora <> '*/5 * * * *' then
    raise exception 'o cron whatsapp-queue-worker está em "%", não em "*/5 * * * *": confira antes de mudar', v_hora;
  end if;
  perform cron.alter_job(job_id := v_job, schedule := '* * * * *');
end $$;

-- Prova: se o job existe, roda a cada minuto, ativo como antes; os outros dois seguem em */5.
do $$
declare
  v_hora  text;
  v_ativo boolean;
  v_outro record;
begin
  if not exists (select 1 from pg_namespace where nspname = 'cron') then
    return;
  end if;
  select j.schedule, j.active into v_hora, v_ativo from cron.job j where j.jobname = 'whatsapp-queue-worker';
  if v_hora is null then
    return;
  end if;
  if v_hora <> '* * * * *' or v_ativo is not true then
    raise exception 'prova: whatsapp-queue-worker ficou em "%" (ativo=%)', v_hora, v_ativo;
  end if;
  for v_outro in select j.jobname, j.schedule from cron.job j
                  where j.jobname in ('whatsapp-process-scheduled', 'whatsapp-status-worker') loop
    if v_outro.schedule = '* * * * *' then
      raise exception 'prova: % não devia rodar a cada minuto (não tem trava contra rodada sobreposta)', v_outro.jobname;
    end if;
  end loop;
end $$;

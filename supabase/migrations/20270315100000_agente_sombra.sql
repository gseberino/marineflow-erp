-- Agente do WhatsApp HBR em sombra, etapa 1 (15/12/2026).
--
-- Pedido do dono: o WhatsApp da HBR atendido por um agente autônomo (clientes, fornecedores, orçamentos, cobranças, OS).
-- Resposta dele à pergunta da chave paga: "Começa pela Max". Então a etapa 1 roda em SOMBRA, pela IA do PC (claude-local,
-- assinatura Max, em nome do assinante): para cada conversa de cliente, fornecedor ou contato novo que recebeu mensagem e
-- ainda não teve resposta, o agente monta a resposta e as ações que tomaria e grava aqui. NADA é enviado a ninguém: o dono
-- lê pelo assistente (listar_rascunhos_do_agente), avalia (avaliar_rascunho_do_agente) e o placar diz quando dá para
-- soltar a etapa seguinte.
--
-- Fora sempre: números da equipe (app_users e favorecidos; o texto deles nem é lido), grupos e listas de transmissão.
-- O vigia é a edge agente-sombra (cron a cada 5 min, de 07h a 21h59 de Brasília). Desliga com
-- app_settings.agente_sombra = 'desligado'.

create table if not exists public.agente_sombra (
  id uuid primary key default gen_random_uuid(),
  phone_normalized text not null,
  ultima_recebida_id uuid not null unique references public.whatsapp_messages(id) on delete cascade,
  ultima_recebida_em timestamptz not null,
  client_id uuid references public.clients(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  lead_id uuid references public.whatsapp_leads(id) on delete set null,
  contato_nome text,
  contato_tipo text not null default 'desconhecido'
    check (contato_tipo in ('cliente', 'fornecedor', 'contato_novo', 'desconhecido')),
  job_id uuid references public.ai_jobs(id) on delete set null,
  situacao text not null default 'pedido' check (situacao in ('pedido', 'pronto', 'falhou')),
  falha text,
  intencao text,
  resumo text,
  resposta_sugerida text,
  acoes jsonb not null default '[]'::jsonb,
  precisa_do_dono boolean,
  motivo_do_dono text,
  urgencia text check (urgencia is null or urgencia in ('baixa', 'media', 'alta')),
  confianca numeric check (confianca is null or (confianca >= 0 and confianca <= 1)),
  avaliacao text check (avaliacao is null or avaliacao in ('boa', 'editaria', 'ruim')),
  avaliacao_nota text,
  avaliado_em timestamptz,
  avaliado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

comment on table public.agente_sombra is
  'Agente do WhatsApp HBR em sombra (15/12/2026): a resposta e as ações que o agente tomaria em cada conversa de cliente/fornecedor que esperava resposta. Nada daqui é enviado; o dono avalia. Vigia: edge agente-sombra.';

create index if not exists agente_sombra_phone_idx on public.agente_sombra (phone_normalized, ultima_recebida_em desc);
create index if not exists agente_sombra_pedido_idx on public.agente_sombra (situacao) where situacao = 'pedido';
create index if not exists agente_sombra_criado_idx on public.agente_sombra (criado_em desc);

alter table public.agente_sombra enable row level security;

drop policy if exists agente_sombra_admin_le on public.agente_sombra;
create policy agente_sombra_admin_le on public.agente_sombra for select to authenticated using (public.is_admin((select auth.uid())));
-- Escrita só pelo service role (a edge e as ferramentas do assistente, que rodam com ele).
revoke insert, update, delete on public.agente_sombra from anon, authenticated;

-- Liga/desliga (a etapa 1 nasce ligada: só grava rascunho).
insert into public.app_settings (key, value, description)
values ('agente_sombra', 'ligado',
  'Agente do WhatsApp HBR em sombra: ligado = monta rascunhos de resposta pela IA do PC (nada é enviado); desligado = para.')
on conflict (key) do nothing;

-- O vigia: a cada 5 min, das 07h às 21h59 de Brasília (10h–00h59 UTC).
do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'agente-sombra';
  perform cron.schedule('agente-sombra', '*/5 0,10-23 * * *', $c$
    select net.http_post(
      url := 'https://okurngvcodmljjicopdp.supabase.co/functions/v1/agente-sombra',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-cron-secret', (select value::text from public.app_settings where key = 'cron_worker_secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 60000)
  $c$);
end $$;

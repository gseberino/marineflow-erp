-- Régua de cobrança aprovada uma vez por cliente (dono, 02/12/2026: "6: Sim, libera a exceção; quero começar a trabalhar
-- com cobrança automática" e "OK nos 9 textos e no plano ajustado"; às 21h35, por voz, os textos em tom natural e o ritmo
-- "3 por dia" para o Jorge: "pode seguir em frente").
--
-- Uma linha por régua ligada. O "sim" do dono no cartão (tool ligar_regua_de_cobranca) grava a linha com o valor vencido,
-- as contas, o telefone e os 3 passos (D+1, D+3, D+7 do vencimento mais antigo; fim de semana → próximo dia útil) com o
-- TEXTO EXATO de cada um. A rotina receivable-reminders manda cada passo no dia, sem pedir de novo, e para a régua sozinha
-- (pagou, respondeu, prometeu, entrou no Extrato, pagamento parcial, opt-out). Quem lê e grava: só o servidor (as edge
-- functions com service role) — RLS ligada sem policy e nenhum privilégio para anon/authenticated, como as tabelas recentes.
--
-- Reverter: drop table public.cobranca_reguas; (nada mais depende dela no banco).

create table if not exists public.cobranca_reguas (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  -- ativa = passos por mandar; ligar = os 3 passos acabaram sem resposta (vai à lista como "ligar");
  -- concluida = pagou; parada = parou por um motivo (respondeu, prometeu, Extrato, parcial, o dono mandou parar…)
  status text not null default 'ativa' check (status in ('ativa', 'ligar', 'concluida', 'parada')),
  nome text not null,
  telefone text not null,
  -- "OS-00136" ou "OS-00131 e OS-00136": o que os textos citam
  descricao text not null,
  -- a base do D+1/D+3/D+7: o vencimento da conta vencida mais antiga
  vencimento date not null,
  -- o saldo vencido aprovado; pagamento parcial (o saldo das contas muda) para a régua e pede novo "sim"
  valor numeric(12, 2) not null check (valor > 0),
  -- [{id, saldo, vencimento}] as contas aprovadas
  contas jsonb not null,
  -- [{passo, data, hora?, versao, texto, estado: pendente|pulado|enviado, enviado_em, teste}]
  passos jsonb not null,
  -- padrao = D+1, D+3, D+7 (um passo por dia, às 10h40); 3_por_dia = 9 mensagens em 3 dias úteis, às 9h, 13h e 17h
  -- (cron regua-cobranca-horarios, migration 20270304100100)
  ritmo text not null default 'padrao' check (ritmo in ('padrao', '3_por_dia')),
  -- a partir de quando "qualquer mensagem do cliente" para a régua: a cobrança à mão que o dono informou, ou a aprovação
  desde timestamptz not null,
  cobrado_a_mao_em timestamptz,
  ligar_em date,
  motivo text,
  encerrada_em timestamptz,
  aprovado_por uuid,
  aprovado_em timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.cobranca_reguas is
  'Régua de cobrança aprovada uma vez por cliente (02/12/2026): D+1, D+3, D+7 (ou 3 por dia, 9h/13h/17h) com textos aprovados; a rotina receivable-reminders manda e para sozinha.';

-- Uma régua viva por cliente (ativa ou em "ligar"); a encerrada não conta.
create unique index if not exists cobranca_reguas_uma_viva_por_cliente
  on public.cobranca_reguas (client_id) where status in ('ativa', 'ligar');
create index if not exists cobranca_reguas_status on public.cobranca_reguas (status, encerrada_em);

-- Só o servidor: RLS ligada e nenhuma policy fecha para todos os outros; revogar dos três (revogar de public não tira de
-- anon/authenticated, que têm grant próprio por padrão).
alter table public.cobranca_reguas enable row level security;
revoke all on table public.cobranca_reguas from public, anon, authenticated;
grant select, insert, update, delete on table public.cobranca_reguas to service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270304100000', 'regua_de_cobranca')
on conflict (version) do nothing;

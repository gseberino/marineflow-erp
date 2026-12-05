-- Conexão remota dos equipamentos (Raspberry Pi do painel Victron) com o MarineFlow — 04/12/2026.
--
-- POR QUE: o dono pediu (04/12/2026) poder ver o estado e os erros do Pi do cliente e mandar ações e scripts para ele sem
-- console remoto, "primeiro o mais fácil, sem PIN nem Face ID". O Pi roda um agente (hbr-remoto) que, de minuto em minuto,
-- chama a edge `equipamento-remoto` com a MESMA chave do botão de ajuda (equipamentos_de_ajuda.token_sha256). Nenhuma
-- porta aberta no Pi: é sempre ele que chama (funciona atrás de 4G).
--
-- O QUE CRIA:
--   1. Colunas de contato em equipamentos_de_ajuda: último contato, último estado completo (jsonb) e a versão do agente.
--   2. public.acoes_remotas: a fila E o registro. Uma linha por pedido (quem pediu, quando, o quê, o motivo), com a
--      entrega ao Pi e o resultado (código de saída, saída cortada, duração). Nada é apagado.
--   3. public.entregar_acoes_remotas(equipamento, limite): entrega as pendentes em ordem, com trava (SKIP LOCKED), e
--      marca as vencidas. Só a service role chama.
--
-- ASSINATURA (DEPOIS): cada ação tem conteudo_sha256, o hash do texto canônico (tipo, parâmetros, prazo, validade). Hoje o
-- Pi só confere que o que recebeu bate com esse hash. Quando a confirmação por passkey (Face ID) entrar, a assinatura do
-- dono sobre esse mesmo hash vai na coluna `assinatura` e o Pi passa a exigi-la para reiniciar/atualizar/script. Ver
-- docs/conexao-remota-dos-equipamentos.md.
--
-- QUEM LÊ E GRAVA: a edge e o assistente com a service role. O administrador logado só LÊ. anon/authenticated sem escrita.
--
-- O QUE MUDA PARA QUEM USA AO APLICAR: nada. Colunas novas nulas, tabela vazia; sem agente instalado no Pi, nada chama.
--
-- Desfazer:
--   drop function public.entregar_acoes_remotas(uuid, integer);
--   drop table public.acoes_remotas;
--   alter table public.equipamentos_de_ajuda drop column ultimo_contato_em, drop column status_remoto,
--     drop column status_em, drop column agente_versao;
--
-- Aplicar (CLAUDE.md, regra 1): a versão é registrada pela ÚLTIMA LINHA deste arquivo, sem "on conflict".

set lock_timeout = '3s';

-- ── 1) Contato do equipamento ────────────────────────────────────────────────────────────────────────────────────────────
alter table public.equipamentos_de_ajuda
  add column ultimo_contato_em timestamptz,
  add column status_remoto     jsonb check (status_remoto is null or pg_column_size(status_remoto) <= 65536),
  add column status_em         timestamptz,
  add column agente_versao     text check (agente_versao is null or char_length(agente_versao) <= 40);

comment on column public.equipamentos_de_ajuda.ultimo_contato_em is
  'Última vez que o agente remoto do Pi chamou a edge equipamento-remoto (de minuto em minuto quando está ligado e com internet).';
comment on column public.equipamentos_de_ajuda.status_remoto is
  'O último estado completo que o Pi mandou (versões, disco, memória, temperatura, painel, Cerbo, Wi-Fi, erros recentes). Dado relatado pelo Pi.';
comment on column public.equipamentos_de_ajuda.status_em is 'Quando status_remoto chegou.';

-- ── 2) As ações ──────────────────────────────────────────────────────────────────────────────────────────────────────────
create table public.acoes_remotas (
  id              uuid primary key default gen_random_uuid(),
  equipamento_id  uuid not null references public.equipamentos_de_ajuda(id) on delete cascade,
  tipo            text not null check (tipo in
                    ('status', 'erros', 'logs', 'recarregar_painel', 'reiniciar', 'atualizar', 'script')),
  parametros      jsonb not null default '{}'::jsonb
                    check (jsonb_typeof(parametros) = 'object' and pg_column_size(parametros) <= 131072),
  tempo_limite_s  integer not null default 120 check (tempo_limite_s between 5 and 1800),
  motivo          text check (motivo is null or char_length(motivo) <= 500),
  pedido_por      text not null check (char_length(pedido_por) between 1 and 200),
  canal           text check (canal is null or char_length(canal) <= 40),
  criado_em       timestamptz not null default now(),
  expira_em       timestamptz not null default now() + interval '24 hours',
  conteudo_sha256 text not null check (conteudo_sha256 ~ '^[0-9a-f]{64}$'),
  assinatura      jsonb,
  status          text not null default 'pendente' check (status in
                    ('pendente', 'entregue', 'concluida', 'falhou', 'recusada', 'expirada', 'cancelada', 'sem_resposta')),
  entregue_em     timestamptz,
  iniciado_em     timestamptz,
  concluido_em    timestamptz,
  codigo_saida    integer,
  saida           text check (saida is null or char_length(saida) <= 200000),
  saida_cortada   boolean not null default false,
  duracao_ms      integer check (duracao_ms is null or duracao_ms >= 0),
  erro            text check (erro is null or char_length(erro) <= 1000),
  constraint acoes_remotas_entrega_coerente check (status = 'pendente' or status in ('expirada', 'cancelada') or entregue_em is not null)
);

comment on table public.acoes_remotas is
  'Fila e registro das ações mandadas ao equipamento (Pi) pela edge equipamento-remoto: quem pediu, quando, o quê, a entrega e o resultado. Leitura: administrador; escrita: só o servidor.';
comment on column public.acoes_remotas.tipo is
  'Lista fechada: status, erros, logs, recarregar_painel, reiniciar, atualizar (instalador num commit fixo, conferido por sha256), script (comando livre, roda uma vez com prazo).';
comment on column public.acoes_remotas.parametros is
  'Os parâmetros do tipo (ex.: script e interprete; url e sha256 do instalador). Só texto, inteiros e verdadeiro/falso: entram no hash canônico.';
comment on column public.acoes_remotas.pedido_por is 'Quem pediu (ex.: "assistente:<user id>" ou o nome). Para o registro.';
comment on column public.acoes_remotas.conteudo_sha256 is
  'sha256 do texto canônico da ação (_shared/remoto/acoes.ts, textoCanonico): o Pi recalcula e recusa se não bater. Será o desafio assinado pela passkey do dono.';
comment on column public.acoes_remotas.assinatura is
  'Reservado: assinatura do dono (passkey/WebAuthn) sobre conteudo_sha256. Nula nesta versão; o Pi ainda não exige.';
comment on column public.acoes_remotas.status is
  'pendente → entregue (o Pi pegou) → concluida (saída 0) | falhou (saída ≠ 0, prazo estourado) | recusada (o Pi não aceitou). expirada = não foi pega até expira_em. sem_resposta = entregue e nunca voltou resultado. cancelada = desistiu antes da entrega.';

create index acoes_remotas_fila on public.acoes_remotas (equipamento_id, status, criado_em);
create index acoes_remotas_recentes on public.acoes_remotas (equipamento_id, criado_em desc);

-- ── 3) A entrega (só a service role) ─────────────────────────────────────────────────────────────────────────────────────
create or replace function public.entregar_acoes_remotas(p_equipamento uuid, p_limite integer default 1)
returns setof public.acoes_remotas
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  -- vencidas antes da entrega
  update public.acoes_remotas
     set status = 'expirada'
   where equipamento_id = p_equipamento and status = 'pendente' and expira_em <= now();
  -- entregues que nunca voltaram (o prazo da ação + 15 min de folga)
  update public.acoes_remotas
     set status = 'sem_resposta'
   where equipamento_id = p_equipamento and status = 'entregue'
     and entregue_em + make_interval(secs => tempo_limite_s) + interval '15 minutes' <= now();

  return query
  update public.acoes_remotas a
     set status = 'entregue', entregue_em = now()
   where a.id in (
     select id from public.acoes_remotas
      where equipamento_id = p_equipamento and status = 'pendente' and expira_em > now()
      order by criado_em
      limit greatest(1, least(coalesce(p_limite, 1), 5))
      for update skip locked)
  returning a.*;
end $$;

comment on function public.entregar_acoes_remotas(uuid, integer) is
  'Entrega ao Pi as ações pendentes do equipamento, mais antigas primeiro (até 5), com trava; marca as vencidas (expirada) e as entregues sem resultado (sem_resposta). Só service role.';

revoke all on function public.entregar_acoes_remotas(uuid, integer) from public, anon, authenticated;
grant execute on function public.entregar_acoes_remotas(uuid, integer) to service_role;

-- ── 4) RLS: o administrador lê; só o servidor escreve ───────────────────────────────────────────────────────────────────
alter table public.acoes_remotas enable row level security;
create policy acoes_remotas_admin_le on public.acoes_remotas
  for select to authenticated using (public.is_admin((select auth.uid())));
revoke all on table public.acoes_remotas from public, anon, authenticated;
grant select on table public.acoes_remotas to authenticated;
grant all on table public.acoes_remotas to service_role;

-- ── 5) Prova ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  v_priv text;
begin
  foreach v_priv in array array['insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
    if has_table_privilege('anon', 'public.acoes_remotas', v_priv) then
      raise exception 'anon ficou com % em acoes_remotas', v_priv;
    end if;
    if has_table_privilege('authenticated', 'public.acoes_remotas', v_priv) then
      raise exception 'authenticated ficou com % em acoes_remotas', v_priv;
    end if;
    -- as colunas novas não podem abrir escrita em equipamentos_de_ajuda
    if has_table_privilege('authenticated', 'public.equipamentos_de_ajuda', v_priv) then
      raise exception 'authenticated ficou com % em equipamentos_de_ajuda', v_priv;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.acoes_remotas', 'select') then
    raise exception 'anon ficou com select em acoes_remotas';
  end if;
  if has_function_privilege('authenticated', 'public.entregar_acoes_remotas(uuid, integer)', 'execute')
     or has_function_privilege('anon', 'public.entregar_acoes_remotas(uuid, integer)', 'execute') then
    raise exception 'entregar_acoes_remotas ficou executável fora da service role';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'acoes_remotas' and cmd <> 'SELECT') then
    raise exception 'há policy de escrita em acoes_remotas';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name) values ('20270306110000', 'conexao_remota_dos_equipamentos');

-- Pedido de ajuda do equipamento (Raspberry Pi com painel Victron no motorhome do cliente) — 04/12/2026.
--
-- APLICADA em 04/12/2026 em okurngvcodmljjicopdp (OK do dono: "Pode criar"), com este mesmo conteúdo.
--
-- POR QUE: o Pi que a HBR instala no motorhome ganhou um botão "?" com "Pedir ajuda". O Pi manda o relatório (texto e,
-- se houver, a tela em PNG) para a edge `pedido-de-ajuda`, que entrega ao WhatsApp do dono. O dono aprovou criar a função
-- (04/12/2026).
--
-- O QUE CRIA:
--   1. public.equipamentos_de_ajuda: um equipamento por linha, com o sha256 (hex minúsculo) do token que o Pi manda em
--      Authorization: Bearer. O token em si nunca é gravado. Nenhuma linha é inserida aqui: o equipamento de verdade é
--      cadastrado depois, à parte, só com o hash.
--   2. public.pedidos_de_ajuda: um pedido por (equipamento, pedido_id do Pi) — é a idempotência: o Pi repete o mesmo
--      pedido_id até receber 2xx. status: recebido (entrou, o envio está em curso ou não terminou) | enviado | falhou
--      (o Pi vai repetir e a função tenta de novo). O índice (equipamento_id, recebido_em) serve ao limite por equipamento
--      (1 a cada 2 min, 20 por 24 h), que conta só os pedidos aceitos — as linhas desta tabela.
--   3. O bucket PRIVADO 'pedidos-de-ajuda' para a tela (caminho <equipamento_id>/<pedido_id>.png), até 5 MB, só PNG. Sem
--      policy nenhuma em storage.objects para ele: só a service role mexe; o dono recebe a imagem por URL assinada.
--
-- QUEM LÊ E GRAVA: a edge, com a service role (que ignora RLS). RLS ligada nas duas tabelas; o administrador logado só
-- LÊ (public.is_admin); anon e authenticated sem escrita nenhuma (provado no bloco 4).
--
-- O QUE MUDA PARA QUEM USA AO APLICAR: nada. Tabelas novas e vazias; nenhum gatilho, nenhuma função, nenhum dado.
-- Sem equipamento cadastrado, a edge responde 401 a qualquer chamada.
--
-- Desfazer:
--   drop table public.pedidos_de_ajuda;
--   drop table public.equipamentos_de_ajuda;
--   delete from storage.buckets where id = 'pedidos-de-ajuda';   -- só com o bucket vazio
--
-- Aplicar (CLAUDE.md do repositório, regra 1). A versão é registrada pela ÚLTIMA LINHA deste arquivo, sem "on conflict":
-- versão repetida TEM de dar erro. NÃO rodar um segundo insert do registro.
--   npx supabase db query --linked -f supabase/migrations/20270306100000_pedidos_de_ajuda.sql

set lock_timeout = '3s';

-- ── 1) Os equipamentos ───────────────────────────────────────────────────────────────────────────────────────────────────
create table public.equipamentos_de_ajuda (
  id           uuid primary key default gen_random_uuid(),
  nome         text not null check (char_length(btrim(nome)) between 1 and 120),
  cliente      text check (cliente is null or char_length(cliente) <= 200),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  ativo        boolean not null default true,
  observacao   text,
  created_at   timestamptz not null default now()
);

comment on table public.equipamentos_de_ajuda is
  'Equipamentos (Raspberry Pi no motorhome do cliente) que podem mandar pedido de ajuda à edge pedido-de-ajuda. Guarda só o sha256 do token. Leitura: administrador; escrita: só o servidor.';
comment on column public.equipamentos_de_ajuda.nome is
  'Como o equipamento aparece no WhatsApp do dono (o cabeçalho usa este nome, não o que o Pi informa).';
comment on column public.equipamentos_de_ajuda.cliente is
  'O cliente do equipamento, como aparece no WhatsApp do dono (não o que o Pi informa).';
comment on column public.equipamentos_de_ajuda.token_sha256 is
  'sha256 do token do Bearer, em hex minúsculo (64 caracteres), calculado sobre o texto do token sem quebra de linha. O token nunca é gravado.';
comment on column public.equipamentos_de_ajuda.ativo is
  'false = o token deixa de valer (a edge responde 401).';

-- ── 2) Os pedidos ────────────────────────────────────────────────────────────────────────────────────────────────────────
create table public.pedidos_de_ajuda (
  id                    uuid primary key default gen_random_uuid(),
  equipamento_id        uuid not null references public.equipamentos_de_ajuda(id) on delete cascade,
  pedido_id             text not null check (pedido_id ~ '^[0-9A-Za-z_-]{1,64}$'),
  recebido_em           timestamptz not null default now(),
  cliente_informado     text check (cliente_informado is null or char_length(cliente_informado) <= 200),
  equipamento_informado text check (equipamento_informado is null or char_length(equipamento_informado) <= 200),
  texto                 text check (texto is null or char_length(texto) <= 21000),
  foto_path             text,
  status                text not null default 'recebido' check (status in ('recebido', 'enviado', 'falhou')),
  erro                  text check (erro is null or char_length(erro) <= 500),
  enviado_em            timestamptz,
  tentativas            integer not null default 0 check (tentativas >= 0),
  ultima_tentativa_em   timestamptz,
  unique (equipamento_id, pedido_id),
  constraint pedidos_de_ajuda_enviado_coerente check ((status = 'enviado') = (enviado_em is not null))
);

comment on table public.pedidos_de_ajuda is
  'Pedidos de ajuda recebidos dos equipamentos (edge pedido-de-ajuda). Um por (equipamento, pedido_id): o Pi repete o mesmo pedido até receber 2xx. Leitura: administrador; escrita: só o servidor.';
comment on column public.pedidos_de_ajuda.pedido_id is
  'O id que o Pi dá ao pedido (ex.: 20261204-162208-c05cbf). Com equipamento_id, a idempotência.';
comment on column public.pedidos_de_ajuda.cliente_informado is
  'O cliente que o Pi informou no formulário (dado relatado; o cabeçalho da mensagem usa equipamentos_de_ajuda.cliente).';
comment on column public.pedidos_de_ajuda.equipamento_informado is
  'O hostname que o Pi informou no formulário (dado relatado).';
comment on column public.pedidos_de_ajuda.texto is
  'O relatório em texto que o Pi mandou, cortado em cerca de 20 mil caracteres.';
comment on column public.pedidos_de_ajuda.foto_path is
  'Caminho da tela no bucket privado pedidos-de-ajuda (<equipamento_id>/<pedido_id>.png). Nulo = sem foto.';
comment on column public.pedidos_de_ajuda.status is
  'recebido = entrou e o envio está em curso (ou não terminou); enviado = o texto chegou ao WhatsApp do dono; falhou = o envio falhou (o Pi repete e a edge tenta de novo).';
comment on column public.pedidos_de_ajuda.erro is
  'O motivo da última falha, ou a nota do que não foi junto (a foto) num envio que deu certo. Nunca token.';
comment on column public.pedidos_de_ajuda.ultima_tentativa_em is
  'Quando a última tentativa de envio começou: uma repetição do Pi enquanto outra tentativa está em curso espera (503).';

-- o limite por equipamento: o último aceito e os aceitos em 24 h
create index pedidos_de_ajuda_limite on public.pedidos_de_ajuda (equipamento_id, recebido_em desc);

-- ── 3) RLS: o administrador lê; ninguém além do servidor escreve ───────────────────────────────────────────────────────────
alter table public.equipamentos_de_ajuda enable row level security;
alter table public.pedidos_de_ajuda enable row level security;

create policy equipamentos_de_ajuda_admin_le on public.equipamentos_de_ajuda
  for select to authenticated using (public.is_admin((select auth.uid())));
create policy pedidos_de_ajuda_admin_le on public.pedidos_de_ajuda
  for select to authenticated using (public.is_admin((select auth.uid())));

-- revogar de public não fecha anon nem authenticated: o Supabase dá privilégio direto aos dois em toda tabela nova
revoke all on table public.equipamentos_de_ajuda from public, anon, authenticated;
revoke all on table public.pedidos_de_ajuda from public, anon, authenticated;
grant select on table public.equipamentos_de_ajuda to authenticated;
grant select on table public.pedidos_de_ajuda to authenticated;
grant all on table public.equipamentos_de_ajuda to service_role;
grant all on table public.pedidos_de_ajuda to service_role;

-- ── 4) O bucket privado da tela ──────────────────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pedidos-de-ajuda', 'pedidos-de-ajuda', false, 5242880, array['image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ── 5) Prova ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Cada expressão de cada policy de storage.objects tem de começar por um filtro de IGUALDADE com um bucket literal (o
-- mesmo teste de 20261011101000_comprovantes_bucket): senão alguma policy alcançaria o bucket novo.
do $$
declare
  v_filtro constant text := '^\((\(bucket_id = ''[^'']+''::text\) AND .+|bucket_id = ''[^'']+''::text)\)$';
  v_tabela text;
  v_priv text;
  v_nome text;
begin
  foreach v_tabela in array array['public.equipamentos_de_ajuda', 'public.pedidos_de_ajuda'] loop
    foreach v_priv in array array['insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
      if has_table_privilege('anon', v_tabela, v_priv) then
        raise exception 'anon ficou com % em %', v_priv, v_tabela;
      end if;
      if has_table_privilege('authenticated', v_tabela, v_priv) then
        raise exception 'authenticated ficou com % em %', v_priv, v_tabela;
      end if;
    end loop;
    if has_table_privilege('anon', v_tabela, 'select') then
      raise exception 'anon ficou com select em %', v_tabela;
    end if;
    if not (select c.relrowsecurity from pg_class c where c.oid = v_tabela::regclass) then
      raise exception 'RLS desligada em %', v_tabela;
    end if;
  end loop;

  if exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename in ('equipamentos_de_ajuda', 'pedidos_de_ajuda') and cmd <> 'SELECT'
  ) then
    raise exception 'há policy de escrita em equipamentos_de_ajuda/pedidos_de_ajuda: só o servidor escreve';
  end if;

  if not exists (select 1 from storage.buckets where id = 'pedidos-de-ajuda' and public = false) then
    raise exception 'bucket pedidos-de-ajuda não ficou privado';
  end if;
  select p.policyname into v_nome
    from pg_policies p
   where p.schemaname = 'storage' and p.tablename = 'objects'
     and ((p.qual is null and p.with_check is null)
          or (p.qual is not null and p.qual !~ v_filtro)
          or (p.with_check is not null and p.with_check !~ v_filtro))
   limit 1;
  if v_nome is not null then
    raise exception 'policy % em storage.objects sem filtro de igualdade de bucket: o bucket pedidos-de-ajuda ficaria exposto', v_nome;
  end if;
  if exists (
    select 1 from pg_policies
     where schemaname = 'storage'
       and position('''pedidos-de-ajuda''' in coalesce(qual, '') || coalesce(with_check, '')) > 0
  ) then
    raise exception 'alguma policy de storage cita o bucket pedidos-de-ajuda: ele é só da service role';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name) values ('20270306100000', 'pedidos_de_ajuda');

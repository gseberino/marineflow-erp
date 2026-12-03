-- Item cancelado no orçamento/OS — F1 "banco inerte" (PLANO.md §2 inteira menos 2.7; ramo session/item-cancelado).
--
-- O que é: o item que o cliente recusou sai da tabela viva (como o apagar de hoje, que já deixa certos estoque, compras,
-- agenda, via, nota, comissão e relatórios) e fica numa VITRINE (public.service_order_itens_cancelados, o que tela, PDF e
-- link leem para mostrar o riscado) e num RETRATO privado (private.itens_cancelados_retrato, a fonte do Reativar e o
-- rastro). Esta migration só cria o lugar e ensina as funções genéricas a enxergá-lo. NADA cria cancelado: a porta
-- (os_item_cancelar etc.) é a F2, e o interruptor nasce 'off'.
--
-- Inércia (provada no ensaio de 02/12/2026 com begin/rollback em produção): com a vitrine vazia nenhuma função muda de
-- resultado — mesmo md5 de documento_retrato e de documento_conteudo_impresso (quote/service_order/invoice) em toda OS,
-- mesma numeração da via, mesmos totais e reservas. Por isso as chaves novas ('cancelados', 'itens_cancelados',
-- 'itens_reativados') só aparecem quando HÁ cancelado: chave vazia mudaria o md5 de todo documento (versão e Rev. N em
-- massa). As chaves marineflow.* (item_porta, historico_acao, reinsercao) só são lidas com current_setting(..., true) e só
-- a porta (F2) as liga, com set_config local.
--
-- Decisões do dono (respostas de 27/11): D1=A1 riscado no lugar; D2 frase com data (o impresso leva id, nome, quantidade,
-- total e o dia do cancelamento); D3=a a assinatura cai (Rev. N e nova assinatura sobem sozinhas: a linha sai da tabela
-- viva e linha_pede_nova_assinatura já reage ao DELETE/INSERT — não mexido); D6=a número fixo; D8 motivo opcional e fora
-- do papel (default 'A pedido do cliente'; o impresso e o anon NÃO levam motivo).
--
-- Listas fechadas conferidas e NÃO mexidas: historico_restauraveis (a vitrine não entra), linha_pede_nova_assinatura,
-- audit_log_action_check (cancel e reopen já existem). Também não mexidas: documento_restaurar (a guarda 2.7 é da F2),
-- calc_so_totals, recalc_so_totals e _os_impedimento_para_desagrupar: a recusa "item cancelado depois de agrupar" da OS
-- fica em _desagrupar_os_desfazer, porque o gatilho _os_agrupada_guarda_destino deixa cancelar a agrupada direto quando o
-- impedimento existe (todo impedimento de hoje é definitivo; este se desfaz ao reativar o item).
--
-- Corpos de PRODUÇÃO lidos em 02/12/2026 (pg_get_functiondef; iguais aos de 27/11 da sombra; _desagrupar_os_desfazer lido em
-- 03/12/2026, e os outros 10 conferidos de novo no mesmo dia, md5 iguais). Cada função abaixo é o corpo
-- de produção + os blocos marcados "Item cancelado (F1)"; a guarda do começo recusa se o md5 de hoje não for o de
-- produção nem o novo (o novo deixa rodar 2x):
--   private.historico_registrar()
--     produção bb64d1f3e934ff833a23dffc152fef5e → novo f4b4dcf9da9038331539b5af7447b83f
--     DELETE/INSERT de item pela porta viram cancel/reopen
--   private.historico_linha(public.audit_log)
--     produção 07e860c53ac208de67cadb2c80aa3ad7 → novo 05fc8d8439c30dda65953a2e95294009
--     cancel/reopen de item com resumo; reopen de item = "reativado"
--   private.historico_aplicar_insert(text,jsonb)
--     produção dcf3fa2d4b25885b17bdccfd2abbe728 → novo 2af4608a6246d6b0ddcf80e322072004
--     id cancelado recusa com frase; reinserção da porta guarda a garantia
--   private.documento_retrato(uuid)
--     produção 88dae02ea398fc26618672d0b511a37e → novo 179e733c25ec2f78f90584653e36fb37
--     chave 'cancelados' só com cancelado
--   private.documento_conteudo_impresso(uuid,text)
--     produção 2419f9048c8b72ad83dcdd1d89f28143 → novo 679c3e5776b5aa2e52182570402a2468
--     chave 'cancelados' (id, nome, quantidade, total, dia) só com cancelado; não na fatura
--   private.historico_comparar_retratos(jsonb,jsonb)
--     produção c2793a897a06b38b4b5325c810458023 → novo 68cddb78f71267438720f8ea67b7c3cf
--     itens_cancelados / itens_reativados (só quando houver), no sem_diferenca
--   public.calc_warranty_expiry()
--     produção 59b79b95a8dc9d013aeaf1bfa4b60f9d → novo 90fcb0b3fa29ba7176c5b4ac82deee25
--     reinserção mantém a data da garantia
--   public._agenda_gestor_perguntas_da_revisao(uuid,date,timestamp with time zone,boolean)
--     produção 93e1601a1cf3ee079ea1a3ab18333b3e (tem CRLF; sem os \r: b062903165e508d097c2b96b4349fdae) → novo ac3d30c3a5b85556e133fcaa7e015b5f
--     cancelado depois da estimativa dispara reestimar
--   public._desagrupar_os_desfazer(uuid,uuid)
--     produção 41193e0fb291b97446c9ae20f0381898 (tem CRLF; sem os \r: c14fba7ca96ba08f1b477e1a81f4584c) → novo 7dc7bad0b9c03c34155cab3960845732
--     cancelado depois de agrupar recusa o desagrupar da OS (fora do impedimento: o cancelar da agrupada segue barrado)
--   public._desagrupar_orcamentos_desfazer(uuid,uuid)
--     produção adcdedc29aa6c1d064800d514fa76dfb → novo 42c03820178bac432b3973b6fb0492c0
--     cancelado depois de agrupar recusa o desagrupar de orçamentos
--   public._app_settings_chaves_do_dono()
--     produção 29e20ce113014022697285ef1eb5111f → novo 3801c9788e636670ffc69502301f8ef2
--     só o administrador liga ou desliga app_settings.item_cancelado (o financeiro escreve em app_settings pela RLS)
--   private._via_linhas_numeradas(uuid)
--     produção 65f422915d18be814542d66d49e3d7a5 (tem CRLF; sem os \r: d244478166ae34d36c2053a41cc1570d) → novo c5f15e18aeb2c39480ebf96478e3b36c
--     numeração conta o cancelado; devolve só os vivos
--
-- FKs que apontam para service_order_services/parts em produção (02/12/2026): 11 — 3 CASCADE (os_material x2,
-- via_instrucao_rascunhos) e 8 SET NULL (comprovantes, purchase_order_items x2, quote_request_items x2, os_tarefas,
-- service_order_parts.service_order_service_id, service_order_steps). Congeladas em supabase/tests/item_cancelado_fks.sql.
--
-- Desfazer (ensaiado): voltar os 12 corpos de produção, drop dos gatilhos, das 2 tabelas (vazias) e das 3 funções
-- novas, delete de app_settings.item_cancelado e da linha em schema_migrations. O desfazer recusa se algum corpo não for
-- nem o da F1 nem o de produção (mudou depois da F1) ou se outra função citar a vitrine, o retrato ou a trava.
-- Idempotente: create ... if not exists, create or replace (função, gatilho), on conflict do nothing.
--
-- Travas: nas duas tabelas vivas o gatilho entra por CREATE OR REPLACE TRIGGER (PG 17: ShareRowExclusive, não bloqueia
-- leitura; DROP TRIGGER pegaria ACCESS EXCLUSIVE e pararia até o SELECT da tela, do PDF e do link). As FKs da vitrine e
-- do retrato pedem ShareRowExclusive em service_orders, products e services. Por isso lock_timeout = 3s: se alguma
-- consulta longa segurar essas tabelas, a migration desiste em 3 s com "lock timeout" (nada fica gravado) em vez de
-- enfileirar a leitura de todo mundo atrás dela. Recusou? Rode de novo num horário calmo.

set lock_timeout = '3s';

-- ── 0) guarda: os corpos de hoje são os de produção (ou os desta migration, numa 2ª rodada) ─────────────────────────────
do $guarda$
declare
  r record;
  v_md5 text;
begin
  for r in select * from (values
    ('private.historico_registrar()', 'bb64d1f3e934ff833a23dffc152fef5e', 'f4b4dcf9da9038331539b5af7447b83f'),
    ('private.historico_linha(public.audit_log)', '07e860c53ac208de67cadb2c80aa3ad7', '05fc8d8439c30dda65953a2e95294009'),
    ('private.historico_aplicar_insert(text,jsonb)', 'dcf3fa2d4b25885b17bdccfd2abbe728', '2af4608a6246d6b0ddcf80e322072004'),
    ('private.documento_retrato(uuid)', '88dae02ea398fc26618672d0b511a37e', '179e733c25ec2f78f90584653e36fb37'),
    ('private.documento_conteudo_impresso(uuid,text)', '2419f9048c8b72ad83dcdd1d89f28143', '679c3e5776b5aa2e52182570402a2468'),
    ('private.historico_comparar_retratos(jsonb,jsonb)', 'c2793a897a06b38b4b5325c810458023', '68cddb78f71267438720f8ea67b7c3cf'),
    ('public.calc_warranty_expiry()', '59b79b95a8dc9d013aeaf1bfa4b60f9d', '90fcb0b3fa29ba7176c5b4ac82deee25'),
    ('public._agenda_gestor_perguntas_da_revisao(uuid,date,timestamp with time zone,boolean)', 'b062903165e508d097c2b96b4349fdae', 'ac3d30c3a5b85556e133fcaa7e015b5f'),
    ('public._desagrupar_os_desfazer(uuid,uuid)', 'c14fba7ca96ba08f1b477e1a81f4584c', '7dc7bad0b9c03c34155cab3960845732'),
    ('public._desagrupar_orcamentos_desfazer(uuid,uuid)', 'adcdedc29aa6c1d064800d514fa76dfb', '42c03820178bac432b3973b6fb0492c0'),
    ('private._via_linhas_numeradas(uuid)', 'd244478166ae34d36c2053a41cc1570d', 'c5f15e18aeb2c39480ebf96478e3b36c'),
    ('public._app_settings_chaves_do_dono()', '29e20ce113014022697285ef1eb5111f', '3801c9788e636670ffc69502301f8ef2')
  ) as t(f, prod, novo) loop
    v_md5 := md5(replace(pg_get_functiondef(r.f::regprocedure), E'\r', ''));   -- sem os \r: checkout LF ou CRLF
    if v_md5 is distinct from r.prod and v_md5 is distinct from r.novo then
      raise exception 'item_cancelado_f1: % mudou em produção (md5 %, esperava % ou %). Releia o corpo antes de aplicar.',
        r.f, v_md5, r.prod, r.novo;
    end if;
  end loop;
end $guarda$;

-- ── 2.1) a vitrine: o que tela, PDF e link leem ──────────────────────────────────────────────────────────────────────
create table if not exists public.service_order_itens_cancelados (
  id               uuid primary key,          -- o MESMO id da linha que saiu da tabela viva
  service_order_id uuid not null references public.service_orders(id) on delete cascade,
  tipo             text not null check (tipo in ('servico', 'peca')),
  ordem_em         timestamptz not null,      -- created_at original: o lugar do riscado e o número
  nome             text not null,             -- o que o cliente viu (name_snapshot / nome do produto no ato)
  descricao        text,
  sku              text,                      -- peça: retrato do produto (o anon não lê products de peça que saiu)
  imagem_url       text,
  unidade          text,
  quantidade       numeric not null,
  preco_unitario   numeric not null,
  desconto_pct     numeric not null default 0,
  desconto_valor   numeric not null default 0,
  total            numeric not null,          -- line_total / line_total_sale como estava (o valor riscado)
  product_id       uuid references public.products(id) on delete restrict,   -- segura o produto para o reativar
  service_id       uuid references public.services(id) on delete restrict,
  motivo           text not null default 'A pedido do cliente'
                   check (char_length(btrim(motivo)) between 3 and 300),
  cancelado_em     timestamptz not null default now(),
  cancelado_por    uuid,                      -- SEM FK: apagar usuário não pode esbarrar na guarda
  cancelado_via    text not null check (cancelado_via in ('tela', 'assistente', 'restauracao')),
  constraint itens_cancelados_peca_tem_produto check ((tipo = 'peca') = (product_id is not null))
);
create index if not exists itens_cancelados_por_os
  on public.service_order_itens_cancelados (service_order_id, ordem_em, id);
comment on table public.service_order_itens_cancelados is
  'Item cancelado a pedido do cliente (riscado no orçamento/OS). Mesmo id da linha que saiu de service_order_services/parts. '
  'Escrita só pela porta (os_item_*; gatilho trg_itens_cancelados_guarda). O retrato completo fica em private.itens_cancelados_retrato.';

-- ── 2.2) o retrato privado: a fonte do reativar e o rastro (nunca apagado; só a OS apagada leva junto) ──────────────
create table if not exists private.itens_cancelados_retrato (
  id               uuid primary key default gen_random_uuid(),
  item_id          uuid not null,             -- o id da linha (= vitrine.id enquanto cancelado)
  service_order_id uuid not null references public.service_orders(id) on delete cascade,
  tipo             text not null check (tipo in ('servico', 'peca')),
  linha            jsonb not null,            -- to_jsonb da linha inteira, tirado ANTES de mexer em qualquer dependente
  dependentes      jsonb not null,            -- os_material (+ medidas), rascunhos da via, passos com o status de antes,
                                              -- ids a religar, o que não volta
  recebiveis       jsonb,                     -- de/para gravado pela porta
  motivo           text not null,
  cancelado_em     timestamptz not null,
  cancelado_por    uuid,
  reativado_em     timestamptz,
  reativado_por    uuid,
  apagado_em       timestamptz,
  apagado_por      uuid
);
create unique index if not exists itens_cancelados_retrato_vivo
  on private.itens_cancelados_retrato (item_id) where reativado_em is null and apagado_em is null;
create index if not exists itens_cancelados_retrato_por_os
  on private.itens_cancelados_retrato (service_order_id);
alter table private.itens_cancelados_retrato enable row level security;   -- sem policy: só o dono (funções definer)
revoke all on private.itens_cancelados_retrato from public, anon, authenticated;

-- ── 2.3) gatilhos ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- A trava por item: a MESMA chave na porta (F2) e no gatilho da tabela viva, para fechar a corrida "cancelar x reinserir".
create or replace function private._item_cancelado_trava(p_item uuid)
 returns void
 language sql
 security definer
 set search_path to ''
as $function$
  select pg_advisory_xact_lock(hashtextextended('item_cancelado:' || p_item::text, 0));
$function$;

-- Guarda da vitrine: INSERT só pela porta; UPDATE só do motivo e só pela porta; DELETE só pela porta ou pela cascata da
-- OS apagada.
create or replace function private._itens_cancelados_guarda()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_porta boolean := coalesce(current_setting('marineflow.item_porta', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_porta then
      raise exception 'Item cancelado só entra pela porta (Cancelar item).' using errcode = '42501';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'motivo') is distinct from (to_jsonb(old) - 'motivo') then
      raise exception 'Do item cancelado só o motivo muda.' using errcode = '23514';
    end if;
    if not v_porta then
      raise exception 'O motivo do item cancelado só muda pela porta (Dizer o motivo).' using errcode = '42501';
    end if;
    return new;
  end if;
  -- DELETE
  if v_porta then
    return old;
  end if;
  -- a cascata da OS apagada: vem de dentro do gatilho da FK, e a OS já não existe
  if pg_trigger_depth() > 1 and not exists (select 1 from public.service_orders so where so.id = old.service_order_id) then
    return old;
  end if;
  raise exception 'Item cancelado só sai por "Excluir de vez" (ou com a OS apagada).' using errcode = '42501';
end $function$;

drop trigger if exists trg_itens_cancelados_guarda on public.service_order_itens_cancelados;
create trigger trg_itens_cancelados_guarda
  before insert or update or delete on public.service_order_itens_cancelados
  for each row execute function private._itens_cancelados_guarda();

-- Na tabela viva: fora da porta, o id que está na vitrine não volta (23505, com a frase), nem por INSERT nem trocando o
-- id de uma linha viva por UPDATE (o authenticated tem UPDATE na tabela viva; um PATCH com {id: <id cancelado>} deixaria
-- o mesmo item vivo e cancelado). "aa" para rodar antes dos outros BEFORE (trg_warranty_*, updated_at).
-- O anon (o link do cliente) tem INSERT na tabela viva pelo GRANT, mas nenhuma policy o deixa escrever: a RLS recusa com
-- 42501. Este gatilho (definer) roda ANTES da RLS, então para o anon ele sai logo, sem trava e sem consulta: senão o anon
-- descobriria se um id está cancelado (23505 × 42501) e pegaria a trava do item. Nenhuma função definer que o anon
-- executa escreve nessas tabelas (congelado no G11 de item_cancelado_tabela.sql): a saída não abre caminho por RPC.
-- O nome do item só vai na frase para quem está logado (auth.uid()).
create or replace function private._item_cancelado_nao_volta()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_nome text;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'anon' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.id is not distinct from old.id then
    return new;
  end if;
  perform private._item_cancelado_trava(new.id);
  if coalesce(current_setting('marineflow.item_porta', true), '') = 'on' then
    return new;
  end if;
  select c.nome into v_nome from public.service_order_itens_cancelados c where c.id = new.id;
  if found then
    if (select auth.uid()) is null then
      raise exception 'Este item está cancelado neste documento: para trazer de volta, use Reativar.'
        using errcode = '23505';
    end if;
    raise exception 'O item % está cancelado neste documento: para trazer de volta, use Reativar.', v_nome
      using errcode = '23505';
  end if;
  return new;
end $function$;

-- CREATE OR REPLACE TRIGGER (não drop + create): ShareRowExclusive em vez de ACCESS EXCLUSIVE; a 2ª rodada é igual.
create or replace trigger trg_aa_item_cancelado_nao_volta
  before insert or update of id on public.service_order_services
  for each row execute function private._item_cancelado_nao_volta();
create or replace trigger trg_aa_item_cancelado_nao_volta
  before insert or update of id on public.service_order_parts
  for each row execute function private._item_cancelado_nao_volta();

-- Funções novas: ninguém chama direto (gatilho não pede EXECUTE de quem dispara; a trava é da porta, definer)
revoke all on function private._item_cancelado_trava(uuid) from public, anon, authenticated;
revoke all on function private._itens_cancelados_guarda() from public, anon, authenticated;
revoke all on function private._item_cancelado_nao_volta() from public, anon, authenticated;
grant execute on function private._item_cancelado_trava(uuid) to service_role;
grant execute on function private._itens_cancelados_guarda() to service_role;
grant execute on function private._item_cancelado_nao_volta() to service_role;

-- ── 2.4) GRANT e RLS da vitrine (a tabela nova nasce com anon=arwd e authenticated=arwd pelo padrão do projeto) ──────
alter table public.service_order_itens_cancelados enable row level security;
revoke all on public.service_order_itens_cancelados from public, anon, authenticated;
-- service_role também só lê: a escrita é da porta (definer). TRUNCATE nem passaria pela guarda, que é por linha.
revoke all on public.service_order_itens_cancelados from service_role;   -- "all" leva também o MAINTAIN do padrão (PG 17)
grant select on public.service_order_itens_cancelados to service_role;
grant select on public.service_order_itens_cancelados to authenticated;          -- escrita só pela porta
grant select (id, service_order_id, tipo, ordem_em, nome, descricao, sku, imagem_url, unidade, quantidade, preco_unitario, desconto_pct, desconto_valor, total, cancelado_em)
  on public.service_order_itens_cancelados to anon;                               -- NUNCA motivo, cancelado_por, _via, ids
drop policy if exists itens_cancelados_ler on public.service_order_itens_cancelados;
create policy itens_cancelados_ler on public.service_order_itens_cancelados
  for select to authenticated using ((select auth.uid()) is not null);
drop policy if exists anon_itens_cancelados_via_share_token on public.service_order_itens_cancelados;
create policy anon_itens_cancelados_via_share_token on public.service_order_itens_cancelados
  for select to anon using (exists (select 1 from public.service_orders so
     where so.id = service_order_itens_cancelados.service_order_id
       and so.share_token is not null and so.share_token::text = public.share_token_da_requisicao()));

-- ── 2.5) o interruptor: nasce desligado ──────────────────────────────────────────────────────────────────────────────
insert into public.app_settings (key, value, description)
values ('item_cancelado', 'off',
        'Cancelar item do orçamento/OS (o item fica riscado no documento). on = a tela e o assistente mostram "Cancelar" e a '
        'porta grava; off = ninguém cancela (simular, reativar, dizer o motivo e excluir de vez continuam). Ligar pede o OK do dono.')
on conflict (key) do nothing;

-- ── 2.5b) só o administrador liga ou desliga o interruptor (a policy de app_settings deixa o financeiro escrever) ──
-- public._app_settings_chaves_do_dono(): corpo de produção (29e20ce113014022697285ef1eb5111f) + o bloco item_cancelado
CREATE OR REPLACE FUNCTION public._app_settings_chaves_do_dono()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is not null and not public.is_admin(v_uid) then
    if (tg_op <> 'INSERT' and old.key in ('salario_minimo', 'pro_labore_pelo_salario_minimo'))
       or (tg_op <> 'DELETE' and new.key in ('salario_minimo', 'pro_labore_pelo_salario_minimo')) then
      raise exception 'Só o administrador muda o salário mínimo e a regra do pró-labore.' using errcode = '42501';
    end if;
    if (tg_op <> 'INSERT' and old.key = 'comprovante_fluxo')
       or (tg_op <> 'DELETE' and new.key = 'comprovante_fluxo') then
      raise exception 'Só o administrador liga ou desliga o fluxo de comprovantes.' using errcode = '42501';
    end if;
    if (tg_op <> 'INSERT' and old.key = 'comprovante_conversa')
       or (tg_op <> 'DELETE' and new.key = 'comprovante_conversa') then
      raise exception 'Só o administrador liga ou desliga a conversa dos comprovantes.' using errcode = '42501';
    end if;
    if (tg_op <> 'INSERT' and old.key = 'resumo_formato')
       or (tg_op <> 'DELETE' and new.key = 'resumo_formato') then
      raise exception 'Só o administrador muda o formato do resumo da manhã.' using errcode = '42501';
    end if;
    if (tg_op <> 'INSERT' and old.key = 'fechamento_formato')
       or (tg_op <> 'DELETE' and new.key = 'fechamento_formato') then
      raise exception 'Só o administrador liga ou desliga o fechamento da tarde.' using errcode = '42501';
    end if;
    if (tg_op <> 'INSERT' and old.key in ('voz_unica', 'voz_unica_regras'))
       or (tg_op <> 'DELETE' and new.key in ('voz_unica', 'voz_unica_regras')) then
      raise exception 'Só o administrador liga a voz única do secretário ou muda as regras dela.' using errcode = '42501';
    end if;
    if (tg_op <> 'INSERT' and old.key = 'acompanhar_freio')
       or (tg_op <> 'DELETE' and new.key = 'acompanhar_freio') then
      raise exception 'Só o administrador liga ou desliga o freio do acompanhamento.' using errcode = '42501';
    end if;
    if (tg_op <> 'INSERT' and old.key = 'papelada_lote')
       or (tg_op <> 'DELETE' and new.key = 'papelada_lote') then
      raise exception 'Só o administrador liga ou desliga o lote semanal da papelada.' using errcode = '42501';
    end if;
    -- Item cancelado (F1): ligar o cancelar item é decisão do dono (F6 só com OK)
    if (tg_op <> 'INSERT' and old.key = 'item_cancelado')
       or (tg_op <> 'DELETE' and new.key = 'item_cancelado') then
      raise exception 'Só o administrador liga ou desliga o cancelar item do orçamento.' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end $function$
;

-- ── 2.3, 2.6, 2.8, 2.9) as 11 funções de produção, cada uma com o bloco "Item cancelado (F1)" ──────────────────────
-- (create or replace mantém dono, grants, security definer e search_path de produção)

-- private.historico_registrar(): DELETE/INSERT de item pela porta viram cancel/reopen
CREATE OR REPLACE FUNCTION private.historico_registrar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_doc_col text   := nullif(tg_argv[0], '');
  v_doc_tab text   := nullif(tg_argv[1], '');
  v_ignorar text[] := array['updated_at'] || coalesce(string_to_array(nullif(tg_argv[2], ''), ','), '{}'::text[]);
  v_old     jsonb;
  v_new     jsonb;
  v_antes   jsonb := '{}'::jsonb;
  v_depois  jsonb := '{}'::jsonb;
  v_k       text;
  v_a       jsonb;
  v_d       jsonb;
  v_reg     uuid;
  v_doc     uuid;
  v_acao    text;
  v_chave   text;
  v_ctx     record;
  v_porta   text;
begin
  if coalesce(current_setting('marineflow.historico_desligado', true), '') = 'on' then
    return null;
  end if;

  if tg_op <> 'INSERT' then v_old := to_jsonb(old) - v_ignorar; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new) - v_ignorar; end if;

  if tg_table_name = 'app_settings' then
    v_chave := coalesce(v_new ->> 'key', v_old ->> 'key');
    if not private.historico_config_relevante(v_chave) then
      return null;
    end if;
    v_reg := md5('app_settings:' || v_chave)::uuid;   -- a chave é texto; o record_id é uuid estável por chave
  else
    v_reg := (coalesce(v_new ->> 'id', v_old ->> 'id'))::uuid;
  end if;

  if tg_op = 'UPDATE' then
    for v_k, v_d in select e.key, e.value from jsonb_each(v_new) e loop
      v_a := v_old -> v_k;
      -- null e "" contam como iguais: o formulário troca um pelo outro sem o usuário mexer.
      if v_a is distinct from v_d
         and not (coalesce(v_a, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb)
                  and coalesce(v_d, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb)) then
        v_antes  := v_antes  || jsonb_build_object(v_k, v_a);
        v_depois := v_depois || jsonb_build_object(v_k, v_d);
      end if;
    end loop;
    if v_depois = '{}'::jsonb then
      return null;   -- salvar sem mudar nada não vira histórico (eram 70% das linhas antigas)
    end if;
    v_acao := 'update';
  elsif tg_op = 'INSERT' then
    v_antes := null; v_depois := v_new; v_acao := 'insert';
  else
    v_antes := v_old; v_depois := null; v_acao := 'delete';
  end if;

  -- Item cancelado (F1): nas duas tabelas de item, a porta (cancelar/reativar) liga marineflow.historico_acao; aí o
  -- DELETE vira 'cancel' e o INSERT vira 'reopen' (as duas ações já existem no CHECK do audit_log). Sem a chave, nada muda.
  if tg_table_name in ('service_order_services', 'service_order_parts') then
    v_porta := coalesce(current_setting('marineflow.historico_acao', true), '');
    if tg_op = 'DELETE' and v_porta = 'cancel' then
      v_acao := 'cancel';
    elsif tg_op = 'INSERT' and v_porta = 'reopen' then
      v_acao := 'reopen';
    end if;
  end if;

  if v_chave is not null and v_depois is not null then
    v_depois := v_depois || jsonb_build_object('key', v_chave);
  end if;

  if v_doc_col is not null then
    v_doc := nullif(coalesce(v_new ->> v_doc_col, v_old ->> v_doc_col), '')::uuid;
  end if;

  select * into v_ctx from private.historico_contexto();
  perform set_config('marineflow.historico_interno', 'on', true);
  insert into public.audit_log
    (table_name, record_id, action, changed_by, previous_value, new_value, reason,
     doc_tabela, doc_id, ator_id, origem, pelo_banco)
  values
    (tg_table_name, v_reg, v_acao, coalesce(private.historico_nome(v_ctx.ator_id), v_ctx.origem),
     v_antes, v_depois, nullif(current_setting('marineflow.historico_motivo', true), ''),
     case when v_doc is not null then v_doc_tab end, v_doc, v_ctx.ator_id, v_ctx.origem, true);
  -- desliga logo: a licença vale só para ESTE insert, não para o resto da transação
  perform set_config('marineflow.historico_interno', '', true);
  return null;
end $function$
;

-- private.historico_linha(public.audit_log): cancel/reopen de item com resumo; reopen de item = "reativado"
CREATE OR REPLACE FUNCTION private.historico_linha(p_l audit_log)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_mud  jsonb := '[]'::jsonb;
  v_k    text;
  v_a    jsonb;
  v_d    jsonb;
  v_base jsonb;
  v_resumo text[] := array['quantity', 'unit_sale_snapshot', 'line_total_sale', 'unit_price_snapshot', 'line_total',
                           'discount_amount', 'amount', 'due_date', 'name', 'description', 'title', 'value', 'status'];
  v_acao text;
begin
  v_acao := case p_l.action
    when 'insert' then 'incluído' when 'delete' then 'removido' when 'update' then 'alterado'
    when 'versao' then 'versão guardada' when 'restore' then 'restaurado'
    when 'cancel' then 'cancelado'
    when 'reopen' then case when p_l.table_name in ('service_order_services', 'service_order_parts') then 'reativado' else 'reaberto' end when 'reversal' then 'peça retirada (estorno)'
    when 'cascade_update' then 'ajustado pelo sistema' when 'client_signature' then 'assinado pelo cliente'
    when 'whatsapp_send' then 'enviado pelo WhatsApp' when 'whatsapp_send_api' then 'enviado pelo WhatsApp'
    else replace(p_l.action, '_', ' ') end;

  if p_l.action = 'update' and p_l.previous_value is not null and p_l.new_value ? 'financial_changes' then
    -- formato antigo da tela (campos financeiros {before, after})
    for v_k, v_d in select key, value from jsonb_each(p_l.new_value -> 'financial_changes') loop
      v_mud := v_mud || jsonb_build_object('campo', private.historico_rotulo(p_l.table_name, v_k),
        'antes', private.historico_valor(v_k, v_d -> 'before'), 'depois', private.historico_valor(v_k, v_d -> 'after'),
        'calculado', private.historico_calculada(v_k));
    end loop;
  elsif p_l.action in ('update', 'cascade_update') and jsonb_typeof(p_l.new_value) = 'object' then
    for v_k, v_d in select key, value from jsonb_each(p_l.new_value) loop
      continue when private.historico_oculta(v_k) or v_k in ('via', 'motivo', 'key');
      v_a := p_l.previous_value -> v_k;
      -- só o formato mudou (data com T x espaço, 10 x 10.00): não é alteração
      continue when p_l.previous_value ? v_k and private.historico_valor(v_k, v_a) = private.historico_valor(v_k, v_d);
      -- linhas antigas (antes do gatilho) gravavam o formulário inteiro: só conta o que mudou de fato
      continue when p_l.previous_value is not null and (p_l.previous_value ? v_k)
        and (v_a is not distinct from v_d
             or (coalesce(v_a, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb) and coalesce(v_d, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb))
             or (jsonb_typeof(v_a) = 'number' and jsonb_typeof(v_d) in ('number', 'string') and v_d #>> '{}' ~ '^-?[0-9.]+$'
                 and (v_a #>> '{}')::numeric = (v_d #>> '{}')::numeric));
      v_mud := v_mud || jsonb_build_object('campo', private.historico_rotulo(p_l.table_name, v_k),
        'antes', case when p_l.previous_value ? v_k then private.historico_valor(v_k, v_a) end,
        'depois', private.historico_valor(v_k, v_d), 'calculado', private.historico_calculada(v_k));
    end loop;
    if p_l.new_value ? 'motivo' then
      v_mud := v_mud || jsonb_build_object('campo', 'Motivo', 'antes', null, 'depois', p_l.new_value ->> 'motivo', 'calculado', false);
    end if;
  elsif p_l.action in ('insert', 'delete', 'reversal')
        -- Item cancelado (F1): cancelar/reativar um item resume a linha como o apagar/incluir (quantidade e valor)
        or (p_l.action in ('cancel', 'reopen') and p_l.table_name in ('service_order_services', 'service_order_parts')) then
    v_base := coalesce(p_l.new_value, p_l.previous_value);
    if p_l.table_name not in ('service_orders', 'purchase_orders', 'quote_requests', 'external_quotes') then
      foreach v_k in array v_resumo loop
        continue when not (v_base ? v_k) or v_base -> v_k in ('null'::jsonb, '""'::jsonb);
        v_mud := v_mud || jsonb_build_object('campo', private.historico_rotulo(p_l.table_name, v_k),
          'antes', case when p_l.action not in ('insert', 'reopen') then private.historico_valor(v_k, v_base -> v_k) end,
          'depois', case when p_l.action in ('insert', 'reopen') then private.historico_valor(v_k, v_base -> v_k) end,
          'calculado', false);
      end loop;
    end if;
  elsif p_l.action like 'whatsapp_send%' then
    v_mud := jsonb_build_array(jsonb_build_object('campo', 'Envio', 'antes', null,
      'depois', concat_ws(' · ', case p_l.new_value ->> 'kind' when 'document' then 'PDF' when 'link' then 'link' else p_l.new_value ->> 'kind' end,
                          case p_l.new_value ->> 'context' when 'quote' then 'orçamento' when 'service_order' then 'OS' else p_l.new_value ->> 'context' end),
      'calculado', false));
  end if;

  return jsonb_build_object(
    'item', case when p_l.action = 'versao' then 'Versão ' || p_l.versao || coalesce(' (' || p_l.reason || ')', '')
                 else private.historico_item(p_l.table_name, p_l.record_id, p_l.previous_value, p_l.new_value) end,
    'acao', v_acao,
    'mudancas', v_mud,
    'motivo', case when p_l.action <> 'versao' then p_l.reason end,
    'desfazivel', private.historico_desfazivel(p_l),
    'registro_id', p_l.id);
end $function$
;

-- private.historico_aplicar_insert(text,jsonb): id cancelado recusa com frase; reinserção da porta guarda a garantia
CREATE OR REPLACE FUNCTION private.historico_aplicar_insert(p_tabela text, p_linha jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_cols  text[];
  v_porta boolean := coalesce(current_setting('marineflow.item_porta', true), '') = 'on';
  v_reins text    := coalesce(current_setting('marineflow.reinsercao', true), '');
begin
  -- Item cancelado (F1): fora da porta, o id que está na vitrine não volta por aqui (o gatilho
  -- trg_aa_item_cancelado_nao_volta recusaria com 23505, que viraria "já existe de novo"): a frase manda ao Reativar.
  if p_tabela in ('service_order_services', 'service_order_parts') and not v_porta
     and exists (select 1 from public.service_order_itens_cancelados c where c.id = nullif(p_linha ->> 'id', '')::uuid) then
    return 'está cancelado: use Reativar';
  end if;
  select array_agg(c) into v_cols
    from unnest(private.historico_colunas(p_tabela)) c
   where p_linha ? c and c not in ('updated_at');
  begin
    -- Item cancelado (F1): a reinserção pela porta (Reativar) mantém a garantia guardada (calc_warranty_expiry lê
    -- marineflow.reinsercao). Só com a porta: o restaurar de hoje continua igual. Erro desfaz o set_config junto.
    if v_porta then
      perform set_config('marineflow.reinsercao', 'on', true);
    end if;
    execute format(
      'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) r',
      p_tabela,
      (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c),
      (select string_agg('r.' || quote_ident(c), ', ') from unnest(v_cols) c),
      p_tabela)
    using p_linha;
    if v_porta then
      perform set_config('marineflow.reinsercao', v_reins, true);
    end if;
  exception
    when foreign_key_violation then
      return 'o produto, serviço ou item a que ela se ligava não existe mais';
    when unique_violation then
      return 'já existe de novo';
  end;
  return null;
end $function$
;

-- private.documento_retrato(uuid): chave 'cancelados' só com cancelado
CREATE OR REPLACE FUNCTION private.documento_retrato(p_os uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'numero',     so.service_order_number,
    'cabecalho',  to_jsonb(so) - array['share_token', 'updated_at', 'reminder_sent_at'],
    'cliente',    (select jsonb_build_object('id', c.id, 'nome', c.name) from public.clients c where c.id = so.client_id),
    'embarcacao', (select jsonb_build_object('id', v.id, 'nome', v.name) from public.vessels v where v.id = so.vessel_id),
    'pecas', coalesce((
      select jsonb_agg((to_jsonb(p) - array['updated_at']) || jsonb_build_object('produto', pr.name, 'sku', pr.sku)
                       order by p.created_at, p.id)
        from public.service_order_parts p
        left join public.products pr on pr.id = p.product_id
       where p.service_order_id = so.id), '[]'::jsonb),
    'servicos', coalesce((
      select jsonb_agg(to_jsonb(s) - array['updated_at', 'elapsed_minutes'] order by s.created_at, s.id)
        from public.service_order_services s
       where s.service_order_id = so.id), '[]'::jsonb),
    'despesas', coalesce((
      select jsonb_agg(to_jsonb(e) - array['updated_at'] order by e.created_at, e.id)
        from public.service_order_expenses e
       where e.service_order_id = so.id), '[]'::jsonb),
    'tecnicos', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', t.user_id, 'nome', u.full_name, 'papel', t.role_in_order)
                       order by u.full_name, t.user_id)
        from public.service_order_technicians t
        left join public.app_users u on u.id = t.user_id
       where t.service_order_id = so.id), '[]'::jsonb),
    'parcelas', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'descricao', r.description, 'vencimento', r.due_date,
                                          'valor', r.amount, 'situacao', r.status, 'sinal', r.is_deposit)
                       order by r.due_date, r.id)
        from public.receivables r
       where r.service_order_id = so.id), '[]'::jsonb),
    'termos', (
      select jsonb_object_agg(a.key, a.value)
        from public.app_settings a
       where a.key like 'terms\_%'
          or a.key in ('quote_validity_days', 'quote_deposit_percentage', 'card_fee_percent', 'payment_link_url'))
  )
  -- Item cancelado (F1): a chave 'cancelados' (a vitrine, na ordem do documento) entra SÓ quando houver cancelado;
  -- vazia, ela mudaria o hash de todo documento e geraria versão nova em massa. Sem motivo, quem e por onde: trocar só
  -- o motivo não é mudança do documento (o motivo fica no retrato privado e no histórico da porta).
  || coalesce((
      select jsonb_build_object('cancelados', jsonb_agg(to_jsonb(c) - array['motivo', 'cancelado_por', 'cancelado_via']
                                                        order by c.ordem_em, c.id))
        from public.service_order_itens_cancelados c
       where c.service_order_id = so.id
      having count(*) > 0), '{}'::jsonb)
  from public.service_orders so
  where so.id = p_os;
$function$
;

-- private.documento_conteudo_impresso(uuid,text): chave 'cancelados' (id, nome, quantidade, total, dia) só com cancelado; não na fatura
CREATE OR REPLACE FUNCTION private.documento_conteudo_impresso(p_os uuid, p_tipo text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'cabecalho', private.revisao_campos(to_jsonb(so), array[
      'service_order_number', 'client_id', 'vessel_id', 'marina_id', 'created_at', 'problem_description',
      'extra_notes', 'grand_total', 'labor_cost_total', 'parts_cost_total', 'travel_cost_total',
      'is_travel_billable', 'travel_hours', 'ferry_cost', 'travel_type', 'discount_amount',
      'discount_services_pct', 'discount_parts_pct', 'tax_amount', 'operational_cost_total',
      'subcontract_cost_total', 'card_fee_amount', 'card_installments', 'payment_conditions',
      'payment_condition_preset_id', 'custom_payment_installments', 'payment_method_preferred',
      'quote_validity_days', 'quote_validity_date']
      -- Só a OS e a fatura imprimem a data agendada e as notas do técnico: reagendar não muda o orçamento.
      || case when p_tipo <> 'quote' then array['scheduled_start_at', 'technician_notes'] else array[]::text[] end
      -- E só a fatura imprime as observações financeiras.
      || case when p_tipo = 'invoice' then array['financial_notes'] else array[]::text[] end),
    'cliente', (select private.revisao_campos(to_jsonb(c), array['name', 'cpf_cnpj', 'phone', 'email',
                                                                  'address_line_1', 'city', 'state'])
                  from public.clients c where c.id = so.client_id),
    'unidade', (select private.revisao_campos(to_jsonb(v), array['name', 'asset_type', 'manufacturer', 'model',
                                                                  'year', 'hull_id_or_registration'])
                  from public.vessels v where v.id = so.vessel_id),
    'local', (select private.revisao_campos(to_jsonb(m), array['name', 'city'])
                from public.marinas m where m.id = so.marina_id),
    'servicos', coalesce((
      select jsonb_agg(private.revisao_campos(to_jsonb(s), array['service_id', 'name_snapshot', 'description_snapshot',
                         'billing_unit_snapshot', 'quantity', 'unit_price_snapshot', 'line_total', 'discount_amount'])
                       order by s.created_at, s.id)
        from public.service_order_services s where s.service_order_id = so.id), '[]'::jsonb),
    'pecas', coalesce((
      select jsonb_agg(private.revisao_campos(to_jsonb(p), array['product_id', 'quantity', 'unit_sale_snapshot',
                         'line_total_sale', 'discount_amount'])
                       || private.revisao_campos(to_jsonb(pr), array['name', 'sku'])
                       order by p.created_at, p.id)
        from public.service_order_parts p
        left join public.products pr on pr.id = p.product_id
       where p.service_order_id = so.id), '[]'::jsonb),
    -- As despesas que o documento mostra: pagas pela empresa e não nascidas de comprovante (despesasDoCliente).
    'despesas', coalesce((
      select jsonb_agg(private.revisao_campos(to_jsonb(e), array['category', 'description', 'amount'])
                       order by e.created_at, e.id)
        from public.service_order_expenses e
       where e.service_order_id = so.id and e.paid_by = 'company' and nullif(to_jsonb(e) ->> 'origem_codigo', '') is null),
      '[]'::jsonb),
    'condicao', (select private.revisao_campos(to_jsonb(pc), array['label', 'installments'])
                   from public.payment_condition_presets pc where pc.id = so.payment_condition_preset_id),
    -- O levantamento que vai ao documento: o fechado mais recente (buildSurveyForPdf).
    'levantamento', (
      select jsonb_build_object(
               'em', sv.answered_at, 'porque', sv.confidence_rationale,
               'respostas', (select jsonb_agg(jsonb_build_object('q', a.question_snapshot, 'r', nullif(a.answer_value, ''),
                                                                 'pulou', nullif(a.skipped_reason, ''),
                                                                 'foto', a.photo_path is not null) order by a.seq, a.id)
                               from public.service_survey_answers a where a.survey_id = sv.id))
        from public.service_surveys sv
       where sv.service_order_id = so.id and sv.status = 'closed'
       order by sv.answered_at desc nulls last
       limit 1),
    'fotos', coalesce((select jsonb_agg(ph.storage_path order by ph.created_at, ph.id)
                         from public.service_order_photos ph where ph.service_order_id = so.id), '[]'::jsonb),
    'empresa', (select coalesce(jsonb_object_agg(a.key, nullif(a.value, '')), '{}'::jsonb)
                  from public.app_settings a
                 where a.key in ('terms_general', 'terms_warranty', 'terms_cancellation', 'terms_delivery',
                                 'terms_responsibilities', 'bank_name', 'bank_agency', 'bank_account', 'pix_key'))
  )
  -- Item cancelado (F1; D1 riscado no lugar, D2 frase com data, D8 motivo fora do papel): orçamento e OS imprimem o
  -- cancelado, e o que o papel mostra entra na Rev.: nome, quantidade, total e o dia do cancelamento (fuso de Brasília,
  -- o da frase). A chave entra SÓ quando houver cancelado: vazia, mudaria o hash e geraria Rev. N em massa.
  || coalesce((
      select jsonb_build_object('cancelados', jsonb_agg(
               private.revisao_campos(to_jsonb(c) || jsonb_build_object(
                                        'cancelado_em', (c.cancelado_em at time zone 'America/Sao_Paulo')::date),
                                      array['id', 'nome', 'quantidade', 'total', 'cancelado_em'])
               order by c.ordem_em, c.id))
        from public.service_order_itens_cancelados c
       where c.service_order_id = so.id and p_tipo in ('quote', 'service_order')
      having count(*) > 0), '{}'::jsonb)
  from public.service_orders so
  where so.id = p_os;
$function$
;

-- private.historico_comparar_retratos(jsonb,jsonb): itens_cancelados / itens_reativados (só quando houver), no sem_diferenca
CREATE OR REPLACE FUNCTION private.historico_comparar_retratos(p_a jsonb, p_b jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_cab   jsonb := '[]'::jsonb;
  v_inc   jsonb := '[]'::jsonb;
  v_rem   jsonb := '[]'::jsonb;
  v_alt   jsonb := '[]'::jsonb;
  v_k     text;
  v_lista text;
  v_tab   text;
  v_ia    jsonb;
  v_ib    jsonb;
  v_mud   jsonb;
  v_nome  text;
  -- Item cancelado (F1)
  v_canc  jsonb := '[]'::jsonb;
  v_reat  jsonb := '[]'::jsonb;
  v_ca    jsonb := coalesce(p_a -> 'cancelados', '[]'::jsonb);
  v_cb    jsonb := coalesce(p_b -> 'cancelados', '[]'::jsonb);
  v_x     jsonb;
begin
  for v_k in select key from jsonb_each(coalesce(p_b -> 'cabecalho', '{}'::jsonb)) loop
    continue when private.historico_oculta(v_k) or v_k in ('reminder_sent_at');
    continue when (p_a -> 'cabecalho' -> v_k) is not distinct from (p_b -> 'cabecalho' -> v_k)
      or (coalesce(p_a -> 'cabecalho' -> v_k, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb)
          and coalesce(p_b -> 'cabecalho' -> v_k, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb));
    v_cab := v_cab || jsonb_build_object('campo', private.historico_rotulo('service_orders', v_k),
      'antes', private.historico_valor(v_k, p_a -> 'cabecalho' -> v_k),
      'depois', private.historico_valor(v_k, p_b -> 'cabecalho' -> v_k), 'calculado', private.historico_calculada(v_k));
  end loop;

  foreach v_lista in array array['pecas', 'servicos'] loop
    v_tab := case v_lista when 'pecas' then 'service_order_parts' else 'service_order_services' end;
    for v_ib in select x from jsonb_array_elements(coalesce(p_b -> v_lista, '[]'::jsonb)) x loop
      select y into v_ia from jsonb_array_elements(coalesce(p_a -> v_lista, '[]'::jsonb)) y where y ->> 'id' = v_ib ->> 'id';
      v_nome := case v_lista when 'pecas' then 'Peça: ' || coalesce(v_ib ->> 'produto', 'item') else 'Serviço: ' || coalesce(v_ib ->> 'name_snapshot', 'item') end;
      if v_ia is null and exists (select 1 from jsonb_array_elements(v_ca) c where c ->> 'id' = v_ib ->> 'id') then
        -- Item cancelado (F1): estava entre os cancelados de A e está vivo em B = reativado, não "incluído"
        v_reat := v_reat || jsonb_build_object('item', v_nome, 'quantidade', v_ib -> 'quantity',
          'total', private.historico_valor('line_total', coalesce(v_ib -> 'line_total_sale', v_ib -> 'line_total')));
      elsif v_ia is null then
        v_inc := v_inc || jsonb_build_object('item', v_nome, 'quantidade', v_ib -> 'quantity',
          'total', private.historico_valor('line_total', coalesce(v_ib -> 'line_total_sale', v_ib -> 'line_total')));
      else
        v_mud := '[]'::jsonb;
        for v_k in select key from jsonb_each(v_ib) loop
          continue when private.historico_oculta(v_k) or v_k in ('produto', 'sku', 'elapsed_minutes', 'started_at', 'finished_at');
          continue when (v_ia -> v_k) is not distinct from (v_ib -> v_k)
            or (coalesce(v_ia -> v_k, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb) and coalesce(v_ib -> v_k, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb));
          v_mud := v_mud || jsonb_build_object('campo', private.historico_rotulo(v_tab, v_k),
            'antes', private.historico_valor(v_k, v_ia -> v_k), 'depois', private.historico_valor(v_k, v_ib -> v_k),
            'calculado', private.historico_calculada(v_k));
        end loop;
        if jsonb_array_length(v_mud) > 0 then
          v_alt := v_alt || jsonb_build_object('item', v_nome, 'mudancas', v_mud);
        end if;
      end if;
      v_ia := null;
    end loop;
    for v_ia in select x from jsonb_array_elements(coalesce(p_a -> v_lista, '[]'::jsonb)) x loop
      if not exists (select 1 from jsonb_array_elements(coalesce(p_b -> v_lista, '[]'::jsonb)) y where y ->> 'id' = v_ia ->> 'id') then
        v_x := jsonb_build_object(
          'item', case v_lista when 'pecas' then 'Peça: ' || coalesce(v_ia ->> 'produto', 'item') else 'Serviço: ' || coalesce(v_ia ->> 'name_snapshot', 'item') end,
          'quantidade', v_ia -> 'quantity',
          'total', private.historico_valor('line_total', coalesce(v_ia -> 'line_total_sale', v_ia -> 'line_total')));
        -- Item cancelado (F1): saiu da lista viva e está entre os cancelados de B = cancelado, não "removido"
        if exists (select 1 from jsonb_array_elements(v_cb) c where c ->> 'id' = v_ia ->> 'id') then
          v_canc := v_canc || v_x;
        else
          v_rem := v_rem || v_x;
        end if;
      end if;
    end loop;
  end loop;

  -- Item cancelado (F1), as bordas: incluído e já cancelado entre A e B (só nos cancelados de B) = cancelado;
  -- cancelado em A e sem rastro em B (nem vivo nem cancelado: "Excluir de vez") = removido.
  for v_x in select x from jsonb_array_elements(v_cb) x loop
    continue when exists (select 1 from jsonb_array_elements(v_ca) c where c ->> 'id' = v_x ->> 'id')
               or exists (select 1 from jsonb_array_elements(coalesce(p_a -> 'pecas', '[]'::jsonb) || coalesce(p_a -> 'servicos', '[]'::jsonb)) y
                           where y ->> 'id' = v_x ->> 'id');
    v_canc := v_canc || jsonb_build_object('item', case v_x ->> 'tipo' when 'peca' then 'Peça: ' else 'Serviço: ' end || coalesce(v_x ->> 'nome', 'item'),
      'quantidade', v_x -> 'quantidade', 'total', private.historico_valor('line_total', v_x -> 'total'));
  end loop;
  for v_x in select x from jsonb_array_elements(v_ca) x loop
    continue when exists (select 1 from jsonb_array_elements(v_cb) c where c ->> 'id' = v_x ->> 'id')
               or exists (select 1 from jsonb_array_elements(coalesce(p_b -> 'pecas', '[]'::jsonb) || coalesce(p_b -> 'servicos', '[]'::jsonb)) y
                           where y ->> 'id' = v_x ->> 'id');
    v_rem := v_rem || jsonb_build_object('item', case v_x ->> 'tipo' when 'peca' then 'Peça: ' else 'Serviço: ' end || coalesce(v_x ->> 'nome', 'item'),
      'quantidade', v_x -> 'quantidade', 'total', private.historico_valor('line_total', v_x -> 'total'));
  end loop;

  return jsonb_build_object('cabecalho', v_cab, 'itens_incluidos', v_inc, 'itens_removidos', v_rem, 'itens_alterados', v_alt,
    'sem_diferenca', jsonb_array_length(v_cab) + jsonb_array_length(v_inc) + jsonb_array_length(v_rem) + jsonb_array_length(v_alt)
                     + jsonb_array_length(v_canc) + jsonb_array_length(v_reat) = 0)
    -- Item cancelado (F1): as duas listas novas só aparecem quando há o que mostrar (sem cancelado, a resposta é a de hoje)
    || case when jsonb_array_length(v_canc) > 0 then jsonb_build_object('itens_cancelados', v_canc) else '{}'::jsonb end
    || case when jsonb_array_length(v_reat) > 0 then jsonb_build_object('itens_reativados', v_reat) else '{}'::jsonb end;
end $function$
;

-- public.calc_warranty_expiry(): reinserção mantém a data da garantia
CREATE OR REPLACE FUNCTION public.calc_warranty_expiry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.warranty_months is null or new.warranty_months <= 0 then
    return new;
  end if;

  -- Item cancelado (F1): na reinserção pela porta (Reativar), a data guardada fica; a garantia não vira "hoje + meses".
  if tg_op = 'INSERT' and new.warranty_expires_at is not null
     and coalesce(current_setting('marineflow.reinsercao', true), '') = 'on' then
    return new;
  end if;

  -- INSERT: sempre calcula. UPDATE: só quando o prazo mudou, ou quando a data
  -- ainda não existe (linha antiga que nunca teve o cálculo aplicado).
  if tg_op = 'INSERT'
     or new.warranty_months is distinct from old.warranty_months
     or new.warranty_expires_at is null then
    new.warranty_expires_at := current_date + (new.warranty_months || ' months')::interval;
  end if;

  return new;
end;
$function$
;

-- public._agenda_gestor_perguntas_da_revisao(uuid,date,timestamp with time zone,boolean): cancelado depois da estimativa dispara reestimar
CREATE OR REPLACE FUNCTION public._agenda_gestor_perguntas_da_revisao(p_os uuid, p_hoje date, p_agora timestamp with time zone, p_seco boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
#variable_conflict use_variable
declare
  v_seco boolean := coalesce(p_seco, false);
  v_modo text;
  v_out  jsonb;
  pl     public.os_planejamento%rowtype;
  v_sug  jsonb;
  v_e    numeric;
  v_mo   numeric;
  v_fp   text;
  v_veto timestamptz;
  v_ate  text;
  v_rot  text;
  v_nome text;
  v_perg text;
  v_ops  jsonb;
  v_rec  smallint;
  v_txt  text;
  v_diag boolean;
  v_n    int;
  v_pend int;
  v_dia  date;
  v_tipo text;
  v_q    jsonb;
  v_id   uuid;
begin
  if p_os is null or p_hoje is null or p_agora is null then
    raise exception '_agenda_gestor_perguntas_da_revisao: faltam a OS, o dia ou a hora' using errcode = '22004';
  end if;
  v_out := jsonb_build_object('os', p_os, 'reestimar', null, 'reavaliar', null);
  if not v_seco then
    v_modo := public._agenda_gestor_modo('revisao');
    if v_modo = 'desligado' then
      return v_out || jsonb_build_object('por', 'desligado');
    end if;
  end if;
  select coalesce(public._agenda_nome_curto(cl.name), so.service_order_number) into v_nome
    from public.service_orders so left join public.clients cl on cl.id = so.client_id
   where so.id = p_os;
  if v_nome is null then
    return v_out || jsonb_build_object('por', 'sem_os');
  end if;
  v_rot := public._agenda_rotulo_da_os(p_os);

  -- reestimar: os dias do dono e o orçamento mudou depois
  select * into pl from public.os_planejamento x where x.service_order_id = p_os;
  if pl.dias is not null and pl.estimativa_fonte in ('dono', 'aceita') and pl.estimativa_em is not null
     and (exists (select 1 from public.service_order_services s
                  where s.service_order_id = p_os
                    and greatest(coalesce(s.created_at, '-infinity'::timestamptz), coalesce(s.updated_at, '-infinity'::timestamptz))
                        > pl.estimativa_em)
          -- Item cancelado (F1): serviço cancelado depois da estimativa também mudou o orçamento (a conta é de serviços)
          or exists (select 1 from public.service_order_itens_cancelados c
                      where c.service_order_id = p_os and c.tipo = 'servico' and c.cancelado_em > pl.estimativa_em)) then
    v_sug := public.os_duracao_sugerida(p_os);
    if coalesce((v_sug ->> 'ok')::boolean, false) and not coalesce((v_sug ->> 'sem_base')::boolean, false) then
      v_e := (v_sug ->> 'dias_realista')::numeric;
      v_mo := (v_sug ->> 'mo')::numeric;
      if v_e is not null and v_e <> pl.dias then
        v_fp := left(md5(coalesce((select string_agg(concat_ws('|', s.id, s.name_snapshot, s.quantity, s.unit_price_snapshot,
                                                               s.line_total), ',' order by s.id)
                                     from public.service_order_services s where s.service_order_id = p_os), '')), 12);
        v_veto := public._agenda_veto_ate(p_agora);
        v_ate := public._dia_curto((v_veto at time zone 'America/Sao_Paulo')::date) || ' às '
                 || to_char(v_veto at time zone 'America/Sao_Paulo', 'HH24:MI');
        v_perg := format('%s: o orçamento mudou depois que você disse %s (agora são %s de mão de obra). Pela minha conta seriam %s. Se você não me disser nada até %s, fico com %s.',
                         v_rot, public._agenda_dias(pl.dias),
                         'R$ ' || translate(to_char(round(coalesce(v_mo, 0)), 'FM999,999,990'), ',', '.'),
                         public._agenda_dias(v_e), v_ate,
                         case when pl.dias >= 2 then 'os ' else '' end || public._agenda_dias(pl.dias));
        v_ops := jsonb_build_array(
          jsonb_build_object('n', 1, 'texto', 'Fique com ' || public._agenda_dias(pl.dias),
                             'efeito', jsonb_build_object('manter', true, 'dias_ditos', trim_scale(pl.dias))),
          jsonb_build_object('n', 2, 'texto', 'Use ' || public._agenda_dias(v_e),
                             'efeito', jsonb_build_object('dias', trim_scale(v_e))));
        v_rec := 1;
        select v_perg || ' ' || string_agg(format('%s) %s%s', o ->> 'n', o ->> 'texto',
                                                  case when (o ->> 'n')::int = v_rec then ' (recomendo)' else '' end),
                                           '; ' order by (o ->> 'n')::int) || '.'
          into v_txt from jsonb_array_elements(v_ops) o;
        v_out := v_out || jsonb_build_object('reestimar', jsonb_build_object(
          'tipo', 'reestimar', 'chave', format('reestimar:%s:%s', p_os, v_fp), 'texto', v_txt, 'opcoes', v_ops,
          'recomendacao', v_rec, 'opcao_padrao', 1, 'veto_ate', v_veto, 'dias_ditos', trim_scale(pl.dias),
          'dias_conta', trim_scale(v_e), 'mo', v_mo));
      end if;
    end if;
  end if;

  -- reavaliar: o diagnóstico foi feito
  v_diag := exists (select 1 from public.service_orders so where so.id = p_os and so.service_type = 'diagnosis')
            or coalesce((select public._agenda_normal(s.name_snapshot) from public.service_order_services s
                          where s.service_order_id = p_os
                          order by s.line_total desc nulls last, s.created_at, s.id limit 1), '') ~ 'diagnost';
  if v_diag then
    select count(*)::int, count(*) filter (where a.resultado is null)::int,
           max(a.dia) filter (where a.resultado in ('cumprido', 'parcial'))
      into v_n, v_pend, v_dia
      from public.agenda_alocacoes a
     where a.service_order_id = p_os and a.estado in ('publicada', 'fixada') and a.tipo <> 'reserva';
    if v_n > 0 and v_pend = 0 and v_dia is not null and public.agenda_somar_du(v_dia, 1) <= p_hoje then
      v_ops := jsonb_build_array(
        jsonb_build_object('n', 1, 'texto', format('Terminou: use *concluiu %s*', v_nome), 'efeito', jsonb_build_object('terminou', true)),
        jsonb_build_object('n', 2, 'texto', 'Achou mais serviço: me diga o que é e quantos dias',
                           'efeito', jsonb_build_object('dizer', true)));
      select format('O diagnóstico de %s foi feito %s. ', v_rot, public._dia_curto(v_dia))
             || string_agg(format('%s) %s', o ->> 'n', o ->> 'texto'), '; ' order by (o ->> 'n')::int) || '.'
        into v_txt from jsonb_array_elements(v_ops) o;
      v_out := v_out || jsonb_build_object('reavaliar', jsonb_build_object(
        'tipo', 'reavaliar', 'chave', format('reavaliar:%s:%s', p_os, v_dia), 'texto', v_txt, 'opcoes', v_ops,
        'recomendacao', null, 'opcao_padrao', null, 'veto_ate', null, 'dia', v_dia));
    end if;
  end if;
  if v_seco then
    return v_out;
  end if;

  -- grava (pelo modo da revisão): a de antes da mesma OS e tipo com outra chave sai; a que não vale mais, também
  foreach v_tipo in array array['reestimar', 'reavaliar'] loop
    v_q := v_out -> v_tipo;
    if v_q is null or jsonb_typeof(v_q) = 'null' then
      update public.agenda_perguntas q
         set estado = 'resolvida', resolvida_motivo = 'não precisa mais: mudou o que falta saber'
       where q.estado = 'aberta' and q.modo = v_modo and q.service_order_id = p_os and q.tipo = v_tipo;
      continue;
    end if;
    update public.agenda_perguntas q
       set estado = 'resolvida',
           resolvida_motivo = case when v_tipo = 'reestimar' then 'o orçamento mudou de novo: perguntei de novo'
                                   else 'mudou o que falta saber: perguntei de novo' end
     where q.estado = 'aberta' and q.modo = v_modo and q.service_order_id = p_os and q.tipo = v_tipo
       and q.chave <> v_q ->> 'chave';
    v_id := public._agenda_gestor_perguntar(v_tipo, v_q ->> 'chave', p_os, v_q ->> 'texto', v_q -> 'opcoes',
                                            (v_q ->> 'recomendacao')::smallint, (v_q ->> 'veto_ate')::timestamptz,
                                            (v_q ->> 'opcao_padrao')::smallint, v_modo, p_agora);
    v_out := jsonb_set(v_out, array[v_tipo], v_q || jsonb_build_object('pergunta_id', v_id, 'modo', v_modo));
  end loop;
  return v_out;
end;
$function$
;

-- public._desagrupar_os_desfazer(uuid,uuid): cancelado depois de agrupar recusa o desagrupar da OS (fora do impedimento: o cancelar da agrupada segue barrado)
CREATE OR REPLACE FUNCTION public._desagrupar_os_desfazer(p_agrupado uuid, p_autor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ag public.service_orders;
  v_grupo public.orcamento_agrupamentos;
  v_bloqueio text;
  v_quem text;
  v_numeros text[];
  v_ids uuid[];
  v_qtd integer;
  v_motivo text;
  n_envios integer := 0;
  n_reativados integer := 0;
  n_devolvidos integer := 0;
  n_x integer;
  o record;
  m record;
  v_produto uuid;
  -- PÓS-MERGE: (C) a resposta da porta (o status de cada origem volta por ela).
  v_porta jsonb;
  -- PÓS-MERGE: fim
begin
  if p_autor is null then
    raise exception 'Faça login para desagrupar OS.' using errcode = '42501';
  end if;
  if not public.is_admin_or_financial(p_autor) then
    raise exception 'Só administrador ou financeiro pode desagrupar OS.' using errcode = '42501';
  end if;
  if p_agrupado is null then
    raise exception 'Escolha a OS agrupada.' using errcode = '22023';
  end if;

  select so.* into v_ag from public.service_orders so where so.id = p_agrupado for update;
  if v_ag.id is null then
    raise exception 'OS não encontrada. Recarregue a tela.' using errcode = 'P0002';
  end if;

  select g.* into v_grupo from public.orcamento_agrupamentos g
   where g.agrupado_id = p_agrupado and g.desfeito_em is null and g.tipo = 'os'
   for update;
  if v_grupo.id is null then
    raise exception '% não é uma OS agrupada (ou já foi desagrupada).', v_ag.service_order_number
      using errcode = '22023';
  end if;

  v_bloqueio := public._os_impedimento_para_desagrupar(p_agrupado);
  if v_bloqueio is not null then
    raise exception '%', v_bloqueio using errcode = '22023';
  end if;

  -- Item cancelado (F1): o cancelado na agrupada ficaria para trás, e desagrupar ressuscitaria o item vivo na original.
  -- A recusa fica aqui, no desagrupar de verdade, e não em _os_impedimento_para_desagrupar: o gatilho
  -- _os_agrupada_guarda_destino usa o impedimento para deixar cancelar a agrupada direto, e esta recusa se desfaz (reativar).
  select string_agg(c.nome, ', ' order by c.ordem_em, c.id) into v_bloqueio
    from public.service_order_itens_cancelados c
   where c.service_order_id = p_agrupado and c.cancelado_em > v_grupo.criado_em;
  if v_bloqueio is not null then
    raise exception '% tem item cancelado depois de agrupar (%): reative o item antes de desagrupar.',
      v_ag.service_order_number, v_bloqueio using errcode = '22023';
  end if;

  -- Trava as origens (mesma ordem do agrupar) e confere que seguem presas a esta agrupada
  select array_agg(t.id) into v_ids
    from (select so.id from public.service_orders so
            join public.orcamento_agrupamento_origens x on x.origem_id = so.id and x.agrupamento_id = v_grupo.id
           order by so.id for update of so) t;
  select count(*) into v_qtd from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  if coalesce(cardinality(v_ids), 0) <> v_qtd or v_qtd = 0 then
    raise exception 'Alguma OS original deste agrupamento não existe mais. Nada foi desfeito.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.service_orders so where so.id = any(v_ids)
              and (so.merged_into_id is distinct from v_ag.id or so.status <> 'cancelled')) then
    raise exception 'As originais de % não estão mais como o agrupamento deixou. Nada foi desfeito.',
      v_ag.service_order_number using errcode = '22023';
  end if;

  select array_agg(x.numero order by x.ordem) into v_numeros
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  select u.full_name into v_quem from public.app_users u where u.id = p_autor;
  v_motivo := 'Desagrupada em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
           || ' por ' || coalesce(v_quem, 'sistema') || ': voltaram a valer ' || array_to_string(v_numeros, ', ');

  -- Auditoria antes de mexer (guarda o "antes")
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason,
                                triggered_by_table, triggered_by_id)
  select 'service_orders', x.origem_id, 'reopen', coalesce(v_quem, 'sistema'),
         jsonb_build_object('status', 'cancelled', 'merged_into_id', v_ag.id, 'merged_into_number', v_ag.service_order_number),
         jsonb_build_object('status', x.status_antes, 'quote_status', x.quote_status_antes, 'link_publico', 'religado'),
         'Desagrupada de ' || v_ag.service_order_number, 'service_orders', v_ag.id
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason)
  values ('service_orders', v_ag.id, 'cancel', coalesce(v_quem, 'sistema'),
          jsonb_build_object('status', v_ag.status, 'quote_status', v_ag.quote_status, 'grand_total', v_ag.grand_total),
          jsonb_build_object('status', 'cancelled', 'desagrupado', to_jsonb(v_numeros), 'link_publico', 'desligado'),
          v_motivo);

  perform set_config('marineflow.agrupar_orcamentos', 'on', true);
  -- Origens PRIMEIRO (limpar merged_into_id): a guarda do recebível recusa recebível em origem agrupada
  for o in select x.* from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id order by x.ordem loop
    update public.service_orders so
       set
           -- PÓS-MERGE: (C) o status não muda aqui: volta pela porta única (os_transicionar_status, via desagrupar), logo depois
           -- deste laço, com a OS já fora do agrupamento.
           -- PÓS-MERGE: fim
           quote_status = o.quote_status_antes,
           cancelled_at = o.cancelled_at_antes,
           cancellation_reason = o.cancellation_reason_antes,
           share_token = coalesce(o.share_token_antes, gen_random_uuid()),
           merged_into_id = null
     where so.id = o.origem_id;
  end loop;
  -- PÓS-MERGE: (C) o status de antes de cada origem volta pela porta única (via desagrupar, só com a chave desta OS); a porta
  -- recusar = nada é desfeito.
  for o in select x.* from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id order by x.ordem loop
    perform set_config('marineflow.desagrupar_os', o.origem_id::text, true);
    v_porta := public.os_transicionar_status(o.origem_id, coalesce(o.status_antes, 'approved'), 'desagrupar', null, p_autor);
    perform set_config('marineflow.desagrupar_os', '', true);
    if not coalesce((v_porta ->> 'ok')::boolean, false) then
      raise exception 'A porta do status não devolveu a % (%). Nada foi desfeito.', o.numero, coalesce(v_porta ->> 'texto', '?')
        using errcode = '22023';
    end if;
  end loop;
  -- PÓS-MERGE: fim

  -- Cada registro movido volta à sua OS (só se ainda está na agrupada; vínculo a linha volta à linha original)
  for m in select x.* from public.os_agrupamento_movidos x where x.agrupamento_id = v_grupo.id
            order by x.tabela, x.coluna, x.registro_id loop
    if m.valor_antes is not null then
      execute format('update public.%I x set %I = $1 where x.id = $2', m.tabela, m.coluna)
        using m.valor_antes, m.registro_id;
    else
      execute format('update public.%I x set %I = $1 where x.id = $2 and x.%I = $3', m.tabela, m.coluna, m.coluna)
        using m.origem_id, m.registro_id, v_ag.id;
    end if;
    get diagnostics n_x = row_count;
    n_devolvidos := n_devolvidos + n_x;
  end loop;

  -- Lançamento do extrato conciliado na agrupada DEPOIS de agrupar, pagando um recebível que acabou de voltar
  -- (o Pix do saldo conciliado na OS-N): segue o recebível — senão o extrato diria "conciliado com a OS-N
  -- (cancelada)". O impedimento já garantiu que os demais lançamentos conciliados na agrupada vieram das origens.
  update public.bank_transactions t
     set reconciled_service_order_id = r.service_order_id
    from public.payments p
    join public.receivables r on r.id = p.receivable_id
   where (t.reconciled_payment_id = p.id or p.bank_transaction_id = t.id)
     and t.reconciled_service_order_id = v_ag.id
     and r.service_order_id is not null and r.service_order_id <> v_ag.id;
  get diagnostics n_x = row_count;
  n_devolvidos := n_devolvidos + n_x;

  -- Origem que esperava o sinal (awaiting_deposit) e cujo sinal, movido, foi pago na agrupada: o gatilho
  -- handle_quote_deposit_payment só age quando o recebível MUDA de situação, então quem acerta é aqui.
  update public.service_orders so
     set quote_status = 'approved'
   where so.id = any(v_ids) and so.quote_status = 'awaiting_deposit'
     and exists (select 1 from public.receivables x where x.service_order_id = so.id and x.is_deposit
                   and x.status in ('paid', 'partially_paid'));

  -- O saldo que o agrupar lançou não tem original: cancelado (o impedimento garantiu que nada foi pago nele)
  if v_grupo.saldo_criado_id is not null then
    update public.receivables x
       set status = 'cancelled',
           notes = concat_ws(E'\n', x.notes, 'Cancelado: ' || v_ag.service_order_number || ' desagrupada.')
     where x.id = v_grupo.saldo_criado_id and x.status is distinct from 'cancelled';
  end if;

  -- Agrupada: cancelada como histórico, link desligado (a guarda da agrupada deixa passar só aqui)
  update public.service_orders so
     set status = 'cancelled',
         cancelled_at = now(),
         cancellation_reason = v_motivo,
         share_token = null
   where so.id = v_ag.id;
  -- PÓS-MERGE: (C) a agenda: a agrupada sai do plano como as originais saíram no agrupar (os_saiu); o material volta com os
  -- outros registros movidos (o laço acima) e as originais entram no próximo planejamento.
  perform public._agenda_os_saiu_por_agrupar(v_ag.id, null,
    format('Tirei do plano a %s, desagrupada (voltaram a valer %s): saíram {dias}. As originais entram no próximo planejamento.',
           v_ag.service_order_number, array_to_string(v_numeros, ', ')), p_autor);
  -- PÓS-MERGE: fim
  perform set_config('marineflow.agrupar_orcamentos', '', true);

  -- Totais das origens pelo banco (alguém pode ter mexido numa linha enquanto estavam canceladas; numa
  -- original assinada, só um total que MUDOU de fato supera a assinatura — e aí ela tem mesmo de ser refeita)
  for o in select x.origem_id from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id loop
    perform public.recalc_so_totals(o.origem_id);
    perform public._os_recalcular_payment_status(o.origem_id);
  end loop;
  perform public._os_recalcular_payment_status(v_ag.id);

  if public.stock_model_v2_on() then
    for v_produto in
      select distinct p.product_id from public.service_order_parts p
       where p.service_order_id = any(v_ids || v_ag.id) and p.product_id is not null
    loop
      perform public.recompute_product_reservations(v_produto);
    end loop;
  end if;

  -- Envios agendados das origens que o agrupar cancelou voltam (o link voltou), se a hora ainda não passou
  update public.whatsapp_scheduled_sends w
     set status = 'pending', last_error = null, updated_at = now()
   where w.service_order_id = any(v_ids) and w.status = 'cancelled'
     and w.last_error = 'Cancelado: OS agrupada em ' || v_ag.service_order_number
     and w.next_run_at > now();
  get diagnostics n_reativados = row_count;

  -- Lembrete de cobrança criado na agrupada DEPOIS de agrupar para um recebível que voltou: acompanha o
  -- recebível (o cliente continua sendo cobrado). Os de link da agrupada, e os do saldo cancelado, morrem.
  update public.whatsapp_scheduled_sends w
     set service_order_id = r.service_order_id, updated_at = now()
    from public.receivables r
   where w.receivable_id = r.id and w.service_order_id = v_ag.id
     and w.status in ('pending', 'processing')
     and r.service_order_id is not null and r.service_order_id <> v_ag.id
     and r.status is distinct from 'cancelled';
  get diagnostics n_x = row_count;
  n_devolvidos := n_devolvidos + n_x;

  update public.whatsapp_scheduled_sends w
     set status = 'cancelled', last_error = 'Cancelado: OS desagrupada', updated_at = now()
   where w.service_order_id = v_ag.id and w.status in ('pending', 'processing');
  get diagnostics n_envios = row_count;

  update public.orcamento_agrupamentos g
     set desfeito_em = now(), desfeito_por = p_autor
   where g.id = v_grupo.id;

  return jsonb_build_object(
    'agrupado_id', v_ag.id, 'agrupado', v_ag.service_order_number,
    'origens', to_jsonb(v_numeros), 'origens_ids', (select to_jsonb(array_agg(x.origem_id order by x.ordem))
                                                      from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id),
    'registros_devolvidos', n_devolvidos,
    'envios_cancelados', n_envios, 'envios_reativados', n_reativados);
end $function$
;

-- public._desagrupar_orcamentos_desfazer(uuid,uuid): cancelado depois de agrupar recusa o desagrupar de orçamentos
CREATE OR REPLACE FUNCTION public._desagrupar_orcamentos_desfazer(p_agrupado uuid, p_autor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ag public.service_orders;
  v_grupo public.orcamento_agrupamentos;
  v_destino text;
  v_bloqueios text;
  v_quem text;
  v_numeros text[];
  v_ids uuid[];
  v_qtd integer;
  v_motivo text;
  n_envios integer := 0;
  n_reativados integer := 0;
  o record;
begin
  if p_autor is null then
    raise exception 'Faça login para desagrupar orçamentos.' using errcode = '42501';
  end if;
  if not public.is_admin_or_financial(p_autor) then
    raise exception 'Só administrador ou financeiro pode desagrupar orçamentos.' using errcode = '42501';
  end if;
  if p_agrupado is null then
    raise exception 'Escolha o orçamento agrupado.' using errcode = '22023';
  end if;

  select so.* into v_ag from public.service_orders so where so.id = p_agrupado for update;
  if v_ag.id is null then
    raise exception 'Orçamento não encontrado. Recarregue a tela.' using errcode = 'P0002';
  end if;

  select g.* into v_grupo from public.orcamento_agrupamentos g
   where g.agrupado_id = p_agrupado and g.desfeito_em is null
   for update;
  if v_grupo.id is null then
    raise exception '% não é um orçamento agrupado (ou já foi desagrupado).', v_ag.service_order_number
      using errcode = '22023';
  end if;

  -- O agrupado precisa ainda ser um orçamento em aberto, sem nada preso a ele
  if v_ag.merged_into_id is not null then
    select d.service_order_number into v_destino from public.service_orders d where d.id = v_ag.merged_into_id;
    raise exception '% foi agrupado de novo em %. Desagrupe % primeiro.',
      v_ag.service_order_number, coalesce(v_destino, 'outro orçamento'), coalesce(v_destino, 'esse')
      using errcode = '22023';
  end if;
  if v_ag.status <> 'draft' or v_ag.converted_to_os_at is not null then
    raise exception '% não é mais um orçamento em aberto (já virou OS ou foi cancelado): não dá mais para desagrupar.',
      v_ag.service_order_number using errcode = '22023';
  end if;
  if v_ag.signed_at is not null
     or exists (select 1 from public.service_order_signatures g where g.service_order_id = v_ag.id) then
    raise exception '% já foi assinado pelo cliente: não dá para desagrupar.', v_ag.service_order_number
      using errcode = '22023';
  end if;
  v_bloqueios := public._orcamento_vinculos_que_prendem(v_ag.id);
  if v_bloqueios <> '' then
    raise exception '% está ligado a: %. Resolva isso antes de desagrupar.', v_ag.service_order_number, v_bloqueios
      using errcode = '22023';
  end if;
  -- Item cancelado (F1): o cancelado no agrupado ficaria para trás, e desagrupar devolveria a original com o item
  -- recusado vivo (cobrando no total e com o envio reagendado). Recusa antes de mexer em qualquer coisa.
  select string_agg(c.nome, ', ' order by c.ordem_em, c.id) into v_motivo
    from public.service_order_itens_cancelados c
   where c.service_order_id = p_agrupado and c.cancelado_em > v_grupo.criado_em;
  if v_motivo is not null then
    raise exception '% tem item cancelado depois de agrupar (%): reative o item antes de desagrupar.',
      v_ag.service_order_number, v_motivo using errcode = '22023';
  end if;

  -- Trava as origens (mesma ordem do agrupar) e confere que seguem presas a este agrupado
  select array_agg(t.id) into v_ids
    from (select so.id from public.service_orders so
            join public.orcamento_agrupamento_origens x on x.origem_id = so.id and x.agrupamento_id = v_grupo.id
           order by so.id for update of so) t;
  select count(*) into v_qtd from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  if coalesce(cardinality(v_ids), 0) <> v_qtd or v_qtd = 0 then
    raise exception 'Algum orçamento original deste agrupamento não existe mais. Nada foi desfeito.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.service_orders so where so.id = any(v_ids)
              and (so.merged_into_id is distinct from v_ag.id or so.status <> 'cancelled')) then
    raise exception 'Os originais de % não estão mais como o agrupamento deixou. Nada foi desfeito.',
      v_ag.service_order_number using errcode = '22023';
  end if;

  select array_agg(x.numero order by x.ordem) into v_numeros
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  select u.full_name into v_quem from public.app_users u where u.id = p_autor;
  v_motivo := 'Desagrupado em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
           || ' por ' || coalesce(v_quem, 'sistema') || ': voltou a ser ' || array_to_string(v_numeros, ', ');

  -- Auditoria antes de mexer (guarda o "antes")
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason,
                                triggered_by_table, triggered_by_id)
  select 'service_orders', x.origem_id, 'reopen', coalesce(v_quem, 'sistema'),
         jsonb_build_object('status', 'cancelled', 'merged_into_id', v_ag.id, 'merged_into_number', v_ag.service_order_number),
         jsonb_build_object('status', 'draft', 'quote_status', x.quote_status_antes, 'link_publico', 'religado'),
         'Desagrupado de ' || v_ag.service_order_number, 'service_orders', v_ag.id
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason)
  values ('service_orders', v_ag.id, 'cancel', coalesce(v_quem, 'sistema'),
          jsonb_build_object('status', v_ag.status, 'quote_status', v_ag.quote_status, 'grand_total', v_ag.grand_total),
          jsonb_build_object('status', 'cancelled', 'desagrupado', to_jsonb(v_numeros), 'link_publico', 'desligado'),
          v_motivo);

  -- Origens: voltam como estavam (situação, link, cancelamento)
  perform set_config('marineflow.agrupar_orcamentos', 'on', true);
  for o in select x.* from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id order by x.ordem loop
    update public.service_orders so
       set status = 'draft',
           quote_status = o.quote_status_antes,
           -- F5 (P9): o Reprovado volta com o motivo de antes do reabrir (motivo_perda_antes, que _agrupar_orcamentos_reabrindo
           -- guarda); sem ele (reaberto antes da P9), como os antigos: 'sem_motivo_antigo', por 'migracao'. O CHECK
           -- service_orders_rejeitado_tem_motivo exige o motivo, e o gatilho da P2 só carimba a hora que vier nula.
           motivo_perda = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                then coalesce(o.motivo_perda_antes ->> 'motivo_perda', 'sem_motivo_antigo')
                                else so.motivo_perda end),
           motivo_perda_por = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                    then (case when o.motivo_perda_antes ->> 'motivo_perda' is null then 'migracao'
                                               else o.motivo_perda_antes ->> 'motivo_perda_por' end)
                                    else so.motivo_perda_por end),
           motivo_perda_em = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                   then (o.motivo_perda_antes ->> 'motivo_perda_em')::timestamptz
                                   else so.motivo_perda_em end),
           motivo_perda_nota = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                     then o.motivo_perda_antes ->> 'motivo_perda_nota'
                                     else so.motivo_perda_nota end),
           cancelled_at = o.cancelled_at_antes,
           cancellation_reason = o.cancellation_reason_antes,
           share_token = coalesce(o.share_token_antes, gen_random_uuid()),
           merged_into_id = null
     where so.id = o.origem_id;
  end loop;
  -- Agrupado: cancelado como histórico, link desligado (a guarda do agrupado deixa passar só aqui)
  update public.service_orders so
     set status = 'cancelled',
         cancelled_at = now(),
         cancellation_reason = v_motivo,
         share_token = null
   where so.id = v_ag.id;
  perform set_config('marineflow.agrupar_orcamentos', '', true);

  -- Totais das origens pelo banco (alguém pode ter mexido numa linha enquanto estavam canceladas)
  for o in select x.origem_id from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id loop
    perform public.recalc_so_totals(o.origem_id);
  end loop;

  -- Envios agendados das origens que o agrupar cancelou voltam (o link deles voltou), se a hora ainda não
  -- passou. O número do agrupado não muda enquanto o desagrupar é possível: o texto casa exatamente.
  update public.whatsapp_scheduled_sends w
     set status = 'pending', last_error = null, updated_at = now()
   where w.service_order_id = any(v_ids) and w.status = 'cancelled'
     and w.last_error = 'Cancelado: orçamento agrupado em ' || v_ag.service_order_number
     and w.next_run_at > now();
  get diagnostics n_reativados = row_count;

  update public.whatsapp_scheduled_sends w
     set status = 'cancelled', last_error = 'Cancelado: orçamento desagrupado', updated_at = now()
   where w.service_order_id = v_ag.id and w.status in ('pending', 'processing');
  get diagnostics n_envios = row_count;

  update public.orcamento_agrupamentos g
     set desfeito_em = now(), desfeito_por = p_autor
   where g.id = v_grupo.id;

  return jsonb_build_object(
    'agrupado_id', v_ag.id, 'agrupado', v_ag.service_order_number,
    'origens', to_jsonb(v_numeros), 'origens_ids', (select to_jsonb(array_agg(x.origem_id order by x.ordem))
                                                      from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id),
    'envios_cancelados', n_envios, 'envios_reativados', n_reativados);
end $function$
;

-- private._via_linhas_numeradas(uuid): numeração conta o cancelado; devolve só os vivos
CREATE OR REPLACE FUNCTION private._via_linhas_numeradas(p_os uuid)
 RETURNS TABLE(linha_id uuid, numero integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Item cancelado (F1, D6-a): o número é a posição entre vivos + cancelados, na ordem created_at/ordem_em, id. O
  -- cancelado guarda o dele e os outros não andam. Devolve só os vivos, como antes.
  select n.id, n.numero
    from (select u.id, u.vivo, (row_number() over (order by u.ordem, u.id))::integer as numero
            from (select s.id, s.created_at as ordem, true as vivo
                    from public.service_order_services s
                   where s.service_order_id = p_os
                  union all
                  select c.id, c.ordem_em, false
                    from public.service_order_itens_cancelados c
                   where c.service_order_id = p_os and c.tipo = 'servico') u) n
   where n.vivo
$function$
;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270304120000', 'item_cancelado_f1_banco')
on conflict do nothing;

reset lock_timeout;

-- Prova: item cancelado, F1 "banco inerte" (migration 20270304120000_item_cancelado_f1_banco).
--
-- A porta (os_item_cancelar/os_item_reativar) é da F2. Aqui o teste FAZ o que a porta faria, como postgres:
-- liga marineflow.item_porta e marineflow.historico_acao com set_config local, apaga a linha viva, grava a vitrine e o
-- retrato (pg_temp._cancelar), e o inverso (pg_temp._reativar, pela private.historico_aplicar_insert de produção).
-- Contrato das chaves (PLANO §3.4): elas valem para a transação, então a porta as desliga logo depois de cada DELETE e
-- INSERT (os helpers fazem igual); o H1 apaga outro item na mesma transação depois do cancelar e espera 'delete'.
--
--   P1  anon: nada na tabela inteira; SELECT só nas 15 colunas públicas (nunca motivo, cancelado_por, cancelado_via,
--       product_id, service_id); nenhuma escrita por coluna, nem nas internas (F2 8c)
--   P2  authenticated: SELECT sim; INSERT/UPDATE/DELETE não (escrita só pela porta); service_role: só SELECT (nem TRUNCATE nem MAINTAIN)
--   P3  retrato privado fechado: anon e authenticated sem nada (tabela e coluna, leitura e escrita — F2 8c); RLS ligada
--   P4  funções novas: sem EXECUTE para public/anon/authenticated; security definer e search_path vazio
--   P5  as 12 funções recriadas continuam sem EXECUTE para anon (create or replace manteve a ACL)
--   P6  estrutura: trg_aa_item_cancelado_nao_volta BEFORE INSERT OR UPDATE OF id nas duas tabelas vivas (e antes do
--       trg_warranty_*); trg_itens_cancelados_guarda na vitrine; as 2 policies
--   P7  interruptor app_settings.item_cancelado = 'off'
--   P7b só o administrador liga ou desliga o interruptor: financeiro ativo (não-admin) recebe 42501 no UPDATE e no DELETE;
--       o administrador passa (desfeito); outra chave do financeiro continua livre para ele
--   P8  listas fechadas: audit_log_action_check tem cancel e reopen; historico_restauraveis não conhece a vitrine
--   G1  INSERT na vitrine fora da porta: 42501
--   G2  UPDATE de outra coluna (mesmo com a porta): 23514
--   G3  UPDATE do motivo fora da porta: 42501; pela porta: muda
--   G4  DELETE fora da porta: 42501 (e a linha fica); também de dentro de um gatilho (pg_trigger_depth() > 1) com a OS viva
--       (só a cascata da OS apagada passa) — F2 8c
--   G5  INSERT na tabela viva de um id que está na vitrine (serviço e peça): 23505 com a frase do Reativar; o nome do
--       item só vai na frase para quem está logado (auth.uid())
--   G6  historico_aplicar_insert de um id cancelado: "está cancelado: use Reativar" e nada entra
--   G7  CHECKs: motivo curto, peça sem produto, tipo fora da lista
--   G8  a OS apagada leva a vitrine e o retrato em cascata, sem erro (como postgres e como service_role)
--   G9  UPDATE que troca o id de uma linha viva por um id da vitrine (serviço e peça): 23505; UPDATE comum passa
--   G10 anon sem token, INSERT com o id cancelado: o gatilho sai logo para o anon e a recusa (42501, do GRANT ou da RLS) é a
--       MESMA frase de um id qualquer (o anon não descobre se o id está cancelado nem o nome) — F2 8c: não exige o GRANT
--   G11 a saída do anon não abre caminho: nenhuma função definer que o anon executa escreve nas tabelas de item (nem por
--       SQL dinâmico: %I, historico_aplicar_insert/update, documento_restaurar, a porta), e nenhuma policy deixa o anon
--       escrever nelas (lista congelada vazia) — F2 8c
--   G12 a trava advisory do gatilho (hashtextextended('item_cancelado:' || id, 0)): INSERT trava o id; UPDATE que troca o
--       id trava o novo; UPDATE comum não trava; o anon não trava
--   W1  garantia: INSERT comum recalcula (hoje + meses); com marineflow.reinsercao a data guardada fica
--   W2  reativar (aplicar_insert pela porta) devolve a linha com a garantia guardada, não "hoje + meses"
--   W3  restaurar comum (sem a porta) de item apagado também mantém a garantia; sem data guardada = hoje + meses
--   H1  historico_registrar: DELETE pela porta vira 'cancel'; DELETE sem a chave continua 'delete'; com a chave ligada,
--       outra tabela auditada da OS (service_order_steps) continua 'delete'/'insert' (cancel/reopen só nas de item)
--   H2  INSERT pela porta (reativar) vira 'reopen'; INSERT sem a chave continua 'insert'
--   H3  historico_linha: cancel = "cancelado" com o resumo (antes); reopen de item = "reativado" (depois); nenhum desfazível
--   R1  documento_retrato: sem cancelado, sem a chave 'cancelados'; com cancelado, a chave com a linha da vitrine
--       (sem motivo, cancelado_por e cancelado_via)
--   R2  documento_conteudo_impresso: quote e service_order ganham 'cancelados' (id, nome, quantidade, total e o DIA em
--       Brasília; sem motivo); invoice não; é a chave que muda o md5 (o mesmo item apagado de verdade dá o impresso SEM a
--       chave, igual ao resto); a revisão emitida sobe para Rev. 2
--   R3  historico_comparar_retratos: vivo → cancelado vai a itens_cancelados (não removidos); cancelado → vivo vai a
--       itens_reativados (não incluídos); sem cancelado as chaves novas não aparecem
--   R4  a assinatura cai (D3=a): cancelar item de OS assinada pede nova assinatura
--   R5  trocar só o motivo não muda o retrato nem o impresso (nem versão nova "sem diferença")
--   N1  numeração fixa (D6-a): 3 serviços, o do meio cancelado → 1 e 3; reativado → 1, 2, 3
--   A1  agrupar com um cancelado na origem: a conferência dura fecha (total = só os vivos); o cancelado fica na origem
--   A2  desagrupar OS com item cancelado na agrupada depois do agrupamento: _desagrupar_os_desfazer recusa com "reative o
--       item" (22023); _os_impedimento_para_desagrupar NÃO muda (segue null)
--   A2b cancelar a agrupada direto (UPDATE status = 'cancelled') segue barrado pelo gatilho _os_agrupada_guarda_destino
--       (42501), sem e com o item cancelado depois de agrupar
--   A3  desagrupar ORÇAMENTOS com item cancelado no agrupado: recusa com "reative o item" e nada muda (sem o cancelado,
--       o mesmo desagrupar passaria)
--   E1  agenda: serviço cancelado depois da estimativa do dono dispara "reestimar"; peça cancelada não (a conta é de serviços)
--   E1b agenda: serviço cancelado ANTES da estimativa não pede reestimar (o filtro de tempo segura)
--   L1  anon com o share_token da OS lê a linha (colunas públicas); motivo dá 42501; token errado não lê nada
--   S1  restaurar (documento_restaurar, que a F1 NÃO mexe) uma versão em que o item hoje cancelado estava vivo: ele não
--       volta ("não voltou: está cancelado: use Reativar" em nao_desfeito) e segue na vitrine
--   S3  comparar: item incluído E cancelado entre A e B vai só a itens_cancelados (não incluídos nem removidos)
--   S4  historico_aplicar_insert pela porta devolve marineflow.reinsercao como estava (no sucesso e na falha)
--   S5  garantia: com marineflow.reinsercao, o UPDATE que muda o prazo recalcula como hoje (só o INSERT guarda a data)
--   S7  peça cancelada não mexe na numeração dos serviços; instrução com cancelado no meio; audit da peça vira cancel/reopen
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; a partir do repositório principal, que é o linkado)
--   npx supabase@2.111.0 db query --linked -f supabase/tests/item_cancelado_tabela.sql --output json
-- Seguro em produção: usuários, cliente, barco, produto e OS de teste nascem aqui; termina em ROLLBACK.
-- A tabela final tem de mostrar ok = true em todas as linhas. Uma linha false é defeito.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;
create temp table _ids (nome text primary key, id uuid) on commit drop;

-- ── helpers da transação (somem no rollback) ────────────────────────────────────────────────
create function pg_temp._letras(n integer) returns text language sql volatile as $$
  select translate(substr(md5(random()::text || clock_timestamp()::text), 1, n), '0123456789', 'ghijklmnop')
$$;

create function pg_temp._id(p_nome text) returns uuid language sql stable as $$
  select id from _ids where nome = p_nome
$$;

create function pg_temp._usuario(p_role text) returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.app_users (id, full_name, email, role, active)
  values (v_id, 'Teste item cancelado (' || p_role || ')', 'teste-item-cancelado-' || v_id || '@teste.invalido', p_role, true);
  return v_id;
end $$;

create function pg_temp._numero_livre() returns text language plpgsql as $$
declare
  v_num integer := 900000 + floor(random() * 99000)::integer;
begin
  while exists (select 1 from public.service_orders where service_order_number = 'OS-' || v_num) loop
    v_num := v_num + 1;
  end loop;
  return 'OS-' || v_num;
end $$;

create function pg_temp._os(p_status text default 'approved') returns uuid language plpgsql as $$
declare
  v_os uuid;
begin
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at)
  values (pg_temp._numero_livre(), pg_temp._id('cliente'), pg_temp._id('barco'), p_status,
          case when p_status = 'draft' then 'draft' else 'approved' end,
          case when p_status = 'draft' then null else now() end)
  returning id into v_os;
  return v_os;
end $$;

create function pg_temp._servico(p_os uuid, p_nome text, p_qtd numeric, p_preco numeric, p_criado_em timestamptz default null)
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.service_order_services (service_order_id, name_snapshot, billing_unit_snapshot, quantity,
                                             unit_price_snapshot, line_total, discount_pct, discount_amount,
                                             created_at, updated_at)
  values (p_os, p_nome, 'hour', p_qtd, p_preco, round(p_qtd * p_preco, 2), 0, 0,
          coalesce(p_criado_em, clock_timestamp()), coalesce(p_criado_em, clock_timestamp()))
  returning id into v_id;
  perform public.recalc_so_totals(p_os);
  return v_id;
end $$;

create function pg_temp._peca(p_os uuid, p_qtd numeric, p_preco numeric) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.service_order_parts (service_order_id, product_id, quantity, unit_cost_snapshot, line_total_cost,
                                          unit_sale_snapshot, line_total_sale)
  values (p_os, pg_temp._id('produto'), p_qtd, 10, p_qtd * 10, p_preco, round(p_qtd * p_preco, 2))
  returning id into v_id;
  perform public.recalc_so_totals(p_os);
  return v_id;
end $$;

-- O que a porta (F2) fará, no mínimo: chave ligada, linha viva sai, vitrine e retrato entram, totais refeitos.
create function pg_temp._cancelar(p_id uuid, p_quando timestamptz default null) returns void language plpgsql as $$
declare
  v jsonb;
  v_tipo text;
  v_os uuid;
  v_quando timestamptz := coalesce(p_quando, now());
begin
  perform set_config('marineflow.item_porta', 'on', true);
  perform set_config('marineflow.historico_acao', 'cancel', true);
  select to_jsonb(s) into v from public.service_order_services s where s.id = p_id;
  if v is not null then
    v_tipo := 'servico';
    v_os := (v ->> 'service_order_id')::uuid;
    delete from public.service_order_services where id = p_id;
    insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em, nome, descricao, unidade,
      quantidade, preco_unitario, desconto_pct, desconto_valor, total, service_id, cancelado_em, cancelado_via)
    values (p_id, v_os, 'servico', coalesce((v ->> 'created_at')::timestamptz, now()), v ->> 'name_snapshot',
      v ->> 'description_snapshot', v ->> 'billing_unit_snapshot', (v ->> 'quantity')::numeric,
      (v ->> 'unit_price_snapshot')::numeric, coalesce((v ->> 'discount_pct')::numeric, 0),
      coalesce((v ->> 'discount_amount')::numeric, 0), coalesce((v ->> 'line_total')::numeric, 0),
      nullif(v ->> 'service_id', '')::uuid, v_quando, 'tela');
  else
    select to_jsonb(p) into v from public.service_order_parts p where p.id = p_id;
    v_tipo := 'peca';
    v_os := (v ->> 'service_order_id')::uuid;
    delete from public.service_order_parts where id = p_id;
    insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em, nome, sku, quantidade,
      preco_unitario, desconto_pct, desconto_valor, total, product_id, cancelado_em, cancelado_via)
    select p_id, v_os, 'peca', (v ->> 'created_at')::timestamptz, pr.name, pr.sku, (v ->> 'quantity')::numeric,
           (v ->> 'unit_sale_snapshot')::numeric, coalesce((v ->> 'discount_pct')::numeric, 0),
           coalesce((v ->> 'discount_amount')::numeric, 0), coalesce((v ->> 'line_total_sale')::numeric, 0),
           pr.id, v_quando, 'tela'
      from public.products pr where pr.id = (v ->> 'product_id')::uuid;
  end if;
  insert into private.itens_cancelados_retrato (item_id, service_order_id, tipo, linha, dependentes, motivo, cancelado_em)
  values (p_id, v_os, v_tipo, v, '{}'::jsonb, 'A pedido do cliente', v_quando);
  perform public.recalc_so_totals(v_os);
  perform set_config('marineflow.item_porta', '', true);
  perform set_config('marineflow.historico_acao', '', true);
end $$;

create function pg_temp._reativar(p_id uuid) returns text language plpgsql as $$
declare
  r record;
  v_res text;
begin
  select * into r from private.itens_cancelados_retrato x
   where x.item_id = p_id and x.reativado_em is null and x.apagado_em is null;
  perform set_config('marineflow.item_porta', 'on', true);
  perform set_config('marineflow.historico_acao', 'reopen', true);
  delete from public.service_order_itens_cancelados where id = p_id;
  v_res := private.historico_aplicar_insert(
             case r.tipo when 'servico' then 'service_order_services' else 'service_order_parts' end, r.linha);
  update private.itens_cancelados_retrato set reativado_em = now() where id = r.id;
  perform public.recalc_so_totals(r.service_order_id);
  perform set_config('marineflow.item_porta', '', true);
  perform set_config('marineflow.historico_acao', '', true);
  return v_res;
end $$;

create function pg_temp._erro_sql(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

-- Como _erro_sql, mas SEMPRE desfeito (subtransação): 'passou' quando o comando passaria.
create function pg_temp._erro_sql_desfeito(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  raise exception using errcode = 'MF001', message = 'desfaz';
exception
  when sqlstate 'MF001' then return 'passou';
  when others then return sqlstate || ' ' || sqlerrm;
end $$;

-- A trava advisory que o gatilho pega para o id (a mesma chave da porta), entre as desta sessão
create function pg_temp._travado(p_id uuid) returns boolean language sql volatile as $$
  select exists (select 1 from pg_locks l
                  where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1 and l.granted
                    and l.classid::bigint = ((hashtextextended('item_cancelado:' || p_id::text, 0) >> 32) & 4294967295)
                    and l.objid::bigint = (hashtextextended('item_cancelado:' || p_id::text, 0) & 4294967295))
$$;

insert into _ids values ('admin', pg_temp._usuario('admin'));
do $$
declare
  v_cli uuid;
  v_ves uuid;
  v_prod uuid;
begin
  insert into public.clients (type, name) values ('individual', 'Cliente Teste Item Cancelado ' || pg_temp._letras(6))
  returning id into v_cli;
  insert into public.vessels (client_id, name) values (v_cli, 'Barco' || pg_temp._letras(8)) returning id into v_ves;
  insert into public.products (name, sku, cost_price, sale_price)
  values ('Peça teste item cancelado ' || pg_temp._letras(6), 'SKU-' || upper(pg_temp._letras(6)), 10, 75)
  returning id into v_prod;
  insert into _ids values ('cliente', v_cli), ('barco', v_ves), ('produto', v_prod);
end $$;

-- ═══ P1–P8 privilégios e estrutura ═══════════════════════════════════════════════════════════════════════
do $$
declare
  v_t constant text := 'public.service_order_itens_cancelados';
  v_publicas constant text[] := array['id', 'service_order_id', 'tipo', 'ordem_em', 'nome', 'descricao', 'sku', 'imagem_url',
    'unidade', 'quantidade', 'preco_unitario', 'desconto_pct', 'desconto_valor', 'total', 'cancelado_em'];
  v_internas constant text[] := array['motivo', 'cancelado_por', 'cancelado_via', 'product_id', 'service_id'];
  v_c text;
  v_falhas text := '';
begin
  foreach v_c in array array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
    if has_table_privilege('anon', v_t, v_c) then v_falhas := v_falhas || ' anon:' || v_c; end if;
  end loop;
  foreach v_c in array v_publicas loop
    if not has_column_privilege('anon', v_t, v_c, 'select') then v_falhas := v_falhas || ' anon sem ' || v_c; end if;
    if has_column_privilege('anon', v_t, v_c, 'update') or has_column_privilege('anon', v_t, v_c, 'insert') then
      v_falhas := v_falhas || ' anon escreve ' || v_c;
    end if;
  end loop;
  foreach v_c in array v_internas loop
    if has_column_privilege('anon', v_t, v_c, 'select') then v_falhas := v_falhas || ' anon lê ' || v_c; end if;
    if has_column_privilege('anon', v_t, v_c, 'update') or has_column_privilege('anon', v_t, v_c, 'insert') then
      v_falhas := v_falhas || ' anon escreve ' || v_c;
    end if;
  end loop;
  -- toda coluna da tabela está numa das duas listas (coluna nova tem de ser decidida aqui)
  select v_falhas || coalesce(' coluna sem decisão: ' || string_agg(a.attname, ','), '') into v_falhas
    from pg_attribute a
   where a.attrelid = v_t::regclass and a.attnum > 0 and not a.attisdropped
     and not (a.attname = any (v_publicas || v_internas));
  insert into _resultado values ('P1 anon: tabela fechada; SELECT só nas 15 colunas públicas', v_falhas = '',
    coalesce(nullif(v_falhas, ''), 'ok'));

  v_falhas := '';
  if not has_table_privilege('authenticated', v_t, 'select') then v_falhas := v_falhas || ' sem select'; end if;
  foreach v_c in array array['insert', 'update', 'delete', 'truncate'] loop
    if has_table_privilege('authenticated', v_t, v_c) then v_falhas := v_falhas || ' ' || v_c; end if;
  end loop;
  if exists (select 1 from unnest(v_publicas || v_internas) c where has_column_privilege('authenticated', v_t, c, 'update')
                                                                  or has_column_privilege('authenticated', v_t, c, 'insert')) then
    v_falhas := v_falhas || ' escrita por coluna';
  end if;
  if not has_table_privilege('service_role', v_t, 'select') then v_falhas := v_falhas || ' service_role sem select'; end if;
  foreach v_c in array array['insert', 'update', 'delete', 'truncate', 'references', 'trigger', 'maintain'] loop
    if has_table_privilege('service_role', v_t, v_c) then v_falhas := v_falhas || ' service_role:' || v_c; end if;
  end loop;
  insert into _resultado values ('P2 authenticated e service_role: só SELECT (nem TRUNCATE)', v_falhas = '', coalesce(nullif(v_falhas, ''), 'ok'));

  insert into _resultado values ('P3 retrato privado fechado (anon e authenticated; tabela e coluna; leitura e escrita) e com RLS',
    not has_table_privilege('anon', 'private.itens_cancelados_retrato', 'select')
    and not has_table_privilege('anon', 'private.itens_cancelados_retrato', 'insert')
    and not has_table_privilege('anon', 'private.itens_cancelados_retrato', 'update')
    and not has_table_privilege('anon', 'private.itens_cancelados_retrato', 'delete')
    and not exists (select 1 from information_schema.column_privileges
                     where table_schema = 'private' and table_name = 'itens_cancelados_retrato'
                       and grantee in ('anon', 'authenticated', 'PUBLIC'))
    and not exists (select 1 from pg_attribute a
                     where a.attrelid = 'private.itens_cancelados_retrato'::regclass and a.attnum > 0 and not a.attisdropped
                       and (has_column_privilege('anon', a.attrelid, a.attnum, 'select')
                            or has_column_privilege('anon', a.attrelid, a.attnum, 'update')
                            or has_column_privilege('authenticated', a.attrelid, a.attnum, 'select')
                            or has_column_privilege('authenticated', a.attrelid, a.attnum, 'update')))
    and not has_table_privilege('authenticated', 'private.itens_cancelados_retrato', 'select')
    and not has_table_privilege('authenticated', 'private.itens_cancelados_retrato', 'insert')
    and not has_table_privilege('authenticated', 'private.itens_cancelados_retrato', 'update')
    and not has_table_privilege('authenticated', 'private.itens_cancelados_retrato', 'delete')
    and (select relrowsecurity from pg_class where oid = 'private.itens_cancelados_retrato'::regclass)
    and (select relrowsecurity from pg_class where oid = v_t::regclass), 'ok se true');

  insert into _resultado values ('P4 funções novas: sem EXECUTE para public/anon/authenticated; definer; search_path vazio',
    (select bool_and(not has_function_privilege('anon', p.oid, 'execute')
                     and not has_function_privilege('authenticated', p.oid, 'execute')
                     and p.proacl is not null and not (p.proacl::text ~ '[{,]=X')   -- "=X/..." é o PUBLIC
                     and p.prosecdef and p.proconfig @> array['search_path=""'])
          and count(*) = 3
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname in ('_item_cancelado_trava', '_itens_cancelados_guarda', '_item_cancelado_nao_volta')),
    (select string_agg(p.proname || '=' || coalesce(p.proacl::text, 'padrão'), ' ; ')
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname in ('_item_cancelado_trava', '_itens_cancelados_guarda', '_item_cancelado_nao_volta')));

  insert into _resultado values ('P5 as 12 funções recriadas continuam sem EXECUTE para anon',
    (select bool_and(not has_function_privilege('anon', f::regprocedure, 'execute')) from unnest(array[
      'private.historico_registrar()', 'private.historico_linha(public.audit_log)', 'private.historico_aplicar_insert(text,jsonb)',
      'private.documento_retrato(uuid)', 'private.documento_conteudo_impresso(uuid,text)',
      'private.historico_comparar_retratos(jsonb,jsonb)', 'public.calc_warranty_expiry()',
      'public._agenda_gestor_perguntas_da_revisao(uuid,date,timestamp with time zone,boolean)',
      'public._desagrupar_os_desfazer(uuid,uuid)', 'public._desagrupar_orcamentos_desfazer(uuid,uuid)',
      'private._via_linhas_numeradas(uuid)', 'public._app_settings_chaves_do_dono()']) f), 'ok se true');

  insert into _resultado values ('P6 gatilhos e policies no lugar',
    (select count(*) from pg_trigger t where t.tgname = 'trg_aa_item_cancelado_nao_volta' and not t.tgisinternal
        and t.tgrelid in ('public.service_order_services'::regclass, 'public.service_order_parts'::regclass)
        and t.tgtype & 2 = 2 and t.tgtype & 4 = 4 and t.tgtype & 8 = 0 and t.tgtype & 16 = 16   -- BEFORE INSERT OR UPDATE
        and pg_get_triggerdef(t.oid) like '%BEFORE INSERT OR UPDATE OF id ON %') = 2              -- ... OF id (só a troca do id)
    and (select min(t.tgname) from pg_trigger t where not t.tgisinternal and t.tgtype & 2 = 2 and t.tgtype & 4 = 4
          and t.tgrelid = 'public.service_order_services'::regclass) = 'trg_aa_item_cancelado_nao_volta'
    and (select min(t.tgname) from pg_trigger t where not t.tgisinternal and t.tgtype & 2 = 2 and t.tgtype & 4 = 4
          and t.tgrelid = 'public.service_order_parts'::regclass) = 'trg_aa_item_cancelado_nao_volta'
    and exists (select 1 from pg_trigger t where t.tgname = 'trg_itens_cancelados_guarda' and t.tgrelid = v_t::regclass)
    and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'service_order_itens_cancelados'
          and policyname in ('itens_cancelados_ler', 'anon_itens_cancelados_via_share_token')) = 2
    and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'service_order_itens_cancelados') = 2,
    'ok se true');

  insert into _resultado values ('P7 interruptor item_cancelado nasce off',
    (select value from public.app_settings where key = 'item_cancelado') = 'off',
    coalesce((select value from public.app_settings where key = 'item_cancelado'), 'sem a chave'));

  insert into _resultado values ('P8 listas fechadas: CHECK do audit_log tem cancel/reopen; historico_restauraveis sem a vitrine',
    (select pg_get_constraintdef(oid) from pg_constraint where conname = 'audit_log_action_check') like '%''cancel''%'
    and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'audit_log_action_check') like '%''reopen''%'
    and private.historico_restauraveis('service_order_itens_cancelados') = '{}'::text[], 'ok se true');
exception when others then
  insert into _resultado values ('P', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;


-- ═══ P7b o interruptor é do dono ════════════════════════════════════════════════════════════════════════
do $$
declare
  v_fin uuid := pg_temp._usuario('financial');
  v_up text;
  v_del text;
  v_outra text;
  v_adm text;
  v_ins text;
  v_ren text;
  c_frase constant text := '42501 Só o administrador liga ou desliga o cancelar item do orçamento.';
begin
  -- chave de apoio (como postgres, sem uid) para o caso "renomear outra chave para item_cancelado"
  insert into public.app_settings (key, value) values ('teste_item_cancelado_p7b_r', 'x');
  perform set_config('request.jwt.claim.sub', v_fin::text, true);
  v_up := pg_temp._erro_sql_desfeito('update public.app_settings set value = ''on'' where key = ''item_cancelado''');
  v_del := pg_temp._erro_sql_desfeito('delete from public.app_settings where key = ''item_cancelado''');
  v_outra := pg_temp._erro_sql_desfeito('insert into public.app_settings (key, value) values (''teste_item_cancelado_p7b'', ''x'')');
  -- o ramo new.key: criar a chave e renomear outra para ela também recusam no gatilho (42501, antes do 23505 da PK)
  v_ins := pg_temp._erro_sql_desfeito('insert into public.app_settings (key, value) values (''item_cancelado'', ''on'')');
  v_ren := pg_temp._erro_sql_desfeito('update public.app_settings set key = ''item_cancelado'' where key = ''teste_item_cancelado_p7b_r''');
  perform set_config('request.jwt.claim.sub', pg_temp._id('admin')::text, true);
  v_adm := pg_temp._erro_sql_desfeito('update public.app_settings set value = ''on'' where key = ''item_cancelado''');
  perform set_config('request.jwt.claim.sub', '', true);
  insert into _resultado values ('P7b só o administrador liga ou desliga o interruptor item_cancelado',
    v_up = c_frase and v_del = c_frase and v_ins = c_frase and v_ren = c_frase
    and v_outra = 'passou' and v_adm = 'passou'
    and (select value from public.app_settings where key = 'item_cancelado') = 'off',
    format('financeiro update: %s | delete: %s | criar: %s | renomear: %s | outra chave: %s | admin: %s',
           v_up, v_del, v_ins, v_ren, v_outra, v_adm));
exception when others then
  perform set_config('request.jwt.claim.sub', '', true);
  insert into _resultado values ('P7b', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ G guardas ═══════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os();
  v_s uuid;
  v_p uuid;
  v_s2 uuid;
  v_p2 uuid;
  v_os2 uuid;
  v_e text;
  v_e2 text;
  v_n int;
  v_linha jsonb;
  v_res text;
begin
  -- G1
  v_e := pg_temp._erro_sql(format($q$insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em,
      nome, quantidade, preco_unitario, total, cancelado_via) values (gen_random_uuid(), %L, 'servico', now(), 'X', 1, 10, 10, 'tela')$q$, v_os));
  insert into _resultado values ('G1 INSERT na vitrine fora da porta: 42501', v_e like '42501%', coalesce(v_e, 'entrou'));

  v_s := pg_temp._servico(v_os, 'Serviço que o cliente recusou', 2, 100);
  v_p := pg_temp._peca(v_os, 1, 75);
  perform pg_temp._servico(v_os, 'Serviço que fica', 1, 100);
  v_linha := (select to_jsonb(s) from public.service_order_services s where s.id = v_s);
  perform pg_temp._cancelar(v_s);
  perform pg_temp._cancelar(v_p);

  -- G2
  perform set_config('marineflow.item_porta', 'on', true);
  v_e := pg_temp._erro_sql(format('update public.service_order_itens_cancelados set nome = %L where id = %L', 'outro', v_s));
  perform set_config('marineflow.item_porta', '', true);
  insert into _resultado values ('G2 UPDATE de outra coluna (mesmo pela porta): 23514', v_e like '23514%', coalesce(v_e, 'mudou'));

  -- G3
  v_e := pg_temp._erro_sql(format('update public.service_order_itens_cancelados set motivo = %L where id = %L', 'achou caro', v_s));
  perform set_config('marineflow.item_porta', 'on', true);
  update public.service_order_itens_cancelados set motivo = 'achou caro' where id = v_s;
  perform set_config('marineflow.item_porta', '', true);
  insert into _resultado values ('G3 motivo: fora da porta 42501; pela porta muda',
    v_e like '42501%' and (select motivo from public.service_order_itens_cancelados where id = v_s) = 'achou caro',
    coalesce(v_e, 'mudou fora da porta'));

  -- G4 (e F2 8c: o mesmo DELETE de dentro de um gatilho, pg_trigger_depth() > 1, com a OS viva)
  v_e := pg_temp._erro_sql(format('delete from public.service_order_itens_cancelados where id = %L', v_s));
  create temp table _g4_gatilho (id uuid) on commit drop;
  create function pg_temp._g4_apaga() returns trigger language plpgsql as $g$
  begin
    delete from public.service_order_itens_cancelados where id = new.id;
    return new;
  end $g$;
  create trigger g4_apaga after insert on _g4_gatilho for each row execute function pg_temp._g4_apaga();
  v_e2 := pg_temp._erro_sql(format('insert into _g4_gatilho values (%L)', v_s));
  insert into _resultado values ('G4 DELETE fora da porta: 42501 e a linha fica (direto e de dentro de um gatilho com a OS viva)',
    v_e like '42501%' and v_e2 like '42501%'
    and exists (select 1 from public.service_order_itens_cancelados where id = v_s),
    coalesce(v_e, 'apagou') || ' | gatilho: ' || coalesce(v_e2, 'apagou'));

  -- G5
  v_e := pg_temp._erro_sql(format($q$insert into public.service_order_services (id, service_order_id, name_snapshot, quantity,
      unit_price_snapshot, line_total) values (%L, %L, 'De volta por fora', 1, 10, 10)$q$, v_s, v_os));
  v_res := pg_temp._erro_sql(format($q$insert into public.service_order_parts (id, service_order_id, product_id, quantity,
      unit_cost_snapshot, line_total_cost, unit_sale_snapshot, line_total_sale) values (%L, %L, %L, 1, 10, 10, 75, 75)$q$,
      v_p, v_os, pg_temp._id('produto')));
  -- logado (auth.uid() do admin): a frase leva o nome
  perform set_config('request.jwt.claim.sub', pg_temp._id('admin')::text, true);
  v_e2 := pg_temp._erro_sql(format($q$insert into public.service_order_services (id, service_order_id, name_snapshot, quantity,
      unit_price_snapshot, line_total) values (%L, %L, 'De volta por fora', 1, 10, 10)$q$, v_s, v_os));
  perform set_config('request.jwt.claim.sub', '', true);
  insert into _resultado values ('G5 INSERT na viva de um id cancelado (serviço e peça): 23505 com a frase do Reativar; nome só logado',
    v_e like '23505%' and v_e like '%Este item está cancelado neste documento: para trazer de volta, use Reativar%'
    and v_e not like '%recusou%'
    and v_res like '23505%' and v_res like '%está cancelado neste documento%'
    and v_e2 like '23505%' and v_e2 like '%O item Serviço que o cliente recusou está cancelado neste documento: para trazer de volta, use Reativar%',
    coalesce(v_e, 'entrou') || ' | ' || coalesce(v_res, 'entrou') || ' | logado: ' || coalesce(v_e2, 'entrou'));

  -- G6
  v_res := private.historico_aplicar_insert('service_order_services', v_linha);
  select count(*) into v_n from public.service_order_services where id = v_s;
  insert into _resultado values ('G6 historico_aplicar_insert de id cancelado: "está cancelado: use Reativar" e nada entra',
    v_res = 'está cancelado: use Reativar' and v_n = 0, coalesce(v_res, 'null') || ' / linhas ' || v_n);

  -- G9: trocar o id de uma linha viva pelo id cancelado (o PATCH do PostgREST com {id: ...}) não passa
  v_s2 := pg_temp._servico(v_os, 'Serviço vivo qualquer', 1, 10);
  v_p2 := pg_temp._peca(v_os, 1, 75);
  v_e := pg_temp._erro_sql(format('update public.service_order_services set id = %L where id = %L', v_s, v_s2));
  v_res := pg_temp._erro_sql(format('update public.service_order_parts set id = %L where id = %L', v_p, v_p2));
  v_e2 := pg_temp._erro_sql(format('update public.service_order_services set id = id, quantity = 2, line_total = 20 where id = %L', v_s2));
  insert into _resultado values ('G9 UPDATE que troca o id da linha viva por um id cancelado: 23505 (serviço e peça); UPDATE comum passa',
    v_e like '23505%' and v_res like '23505%' and v_e2 is null
    and (select count(*) from public.service_order_services where id = v_s) = 0
    and (select count(*) from public.service_order_parts where id = v_p) = 0
    and (select quantity from public.service_order_services where id = v_s2) = 2,
    coalesce(v_e, 'trocou') || ' | ' || coalesce(v_res, 'trocou') || ' | comum: ' || coalesce(v_e2, 'ok'));

  -- G10: o anon (sem token) com o id cancelado e com um id qualquer: o gatilho (definer, roda antes da RLS) sai logo para o
  -- anon, e a recusa é a da RLS, a mesma frase nos dois casos (não dá para saber se o id está cancelado, nem o nome)
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    set local role anon;
    insert into public.service_order_services (id, service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
    values (v_s, v_os, 'Tentativa do anon', 1, 10, 10);
    v_e := 'entrou';
  exception when others then
    v_e := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  begin
    set local role anon;
    insert into public.service_order_services (id, service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
    values (gen_random_uuid(), v_os, 'Tentativa do anon', 1, 10, 10);
    v_e2 := 'entrou';
  exception when others then
    v_e2 := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  insert into _resultado values ('G10 anon com o id cancelado: 42501, a mesma frase de um id qualquer (sem o nome, sem "cancelado")',
    v_e like '42501%'   -- do GRANT ou da RLS: tanto faz, desde que igual para os dois ids
    and v_e = v_e2 and v_e not like '%cancelado%' and v_e not like '%recusou%',
    v_e || ' | id qualquer: ' || v_e2);

  -- G7
  perform set_config('marineflow.item_porta', 'on', true);
  v_e := pg_temp._erro_sql(format($q$insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em,
      nome, quantidade, preco_unitario, total, cancelado_via, motivo) values (gen_random_uuid(), %L, 'servico', now(), 'X', 1, 10, 10, 'tela', ' ab ')$q$, v_os));
  v_res := pg_temp._erro_sql(format($q$insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em,
      nome, quantidade, preco_unitario, total, cancelado_via) values (gen_random_uuid(), %L, 'peca', now(), 'X', 1, 10, 10, 'tela')$q$, v_os));
  insert into _resultado values ('G7 CHECKs: motivo de 2 letras e peça sem produto recusam (23514)',
    v_e like '23514%' and v_res like '23514%'
    and pg_temp._erro_sql(format($q$insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em,
      nome, quantidade, preco_unitario, total, cancelado_via) values (gen_random_uuid(), %L, 'servico', now(), 'X', 1, 10, 10, 'whatsapp')$q$, v_os)) like '23514%',
    coalesce(v_e, 'entrou') || ' | ' || coalesce(v_res, 'entrou'));
  perform set_config('marineflow.item_porta', '', true);

  -- G8 (e como service_role, que não escreve na vitrine: a cascata roda com o dono da tabela)
  v_os2 := pg_temp._os();
  v_s2 := pg_temp._servico(v_os2, 'Serviço da OS que o service_role apaga', 1, 10);
  perform pg_temp._cancelar(v_s2);
  v_e := pg_temp._erro_sql(format('delete from public.service_orders where id = %L', v_os));
  begin
    set local role service_role;
    delete from public.service_orders where id = v_os2;
    v_e2 := null;
  exception when others then
    v_e2 := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  insert into _resultado values ('G8 OS apagada leva vitrine e retrato em cascata, sem erro (postgres e service_role)',
    v_e is null and not exists (select 1 from public.service_order_itens_cancelados where service_order_id = v_os)
    and not exists (select 1 from private.itens_cancelados_retrato where service_order_id = v_os)
    and v_e2 is null and not exists (select 1 from public.service_order_itens_cancelados where service_order_id = v_os2)
    and not exists (select 1 from private.itens_cancelados_retrato where service_order_id = v_os2),
    coalesce(v_e, 'ok') || ' | service_role: ' || coalesce(v_e2, 'ok'));
exception when others then
  reset role;
  insert into _resultado values ('G', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- G11: a saída do anon no gatilho não abre caminho por RPC nem por policy (listas congeladas vazias)
do $$
declare
  v_rpc text;
  v_pol text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into v_rpc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.prosecdef and n.nspname not like 'pg\_%' and n.nspname <> 'information_schema'
     and has_function_privilege('anon', p.oid, 'execute')
     and (p.prosrc ~* '(insert\s+into|update|delete\s+from|merge\s+into)\s+(public\.)?service_order_(services|parts)\M'
          -- F2 8c: SQL dinâmico que pode escrever nelas (tabela por %I, os aplicadores do histórico, o restaurar e a porta)
          or p.prosrc ~* '(insert\s+into|update|delete\s+from|merge\s+into)\s+(public\.)?%I'
          or p.prosrc ~* 'historico_aplicar_(insert|update)|documento_restaurar|os_item_(cancelar|reativar|apagar_cancelado)|_os_item_(cancelar|reativar)_um');
  select string_agg(tablename || '.' || policyname || ' ' || cmd, ', ') into v_pol
    from pg_policies
   where schemaname = 'public' and tablename in ('service_order_services', 'service_order_parts')
     and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and ('anon' = any (roles) or 'public' = any (roles));
  insert into _resultado values ('G11 nenhuma função definer do anon escreve nas tabelas de item; nenhuma policy deixa o anon escrever',
    v_rpc is null and v_pol is null,
    coalesce(nullif(coalesce('RPC: ' || v_rpc || ' ', '') || coalesce('policy: ' || v_pol, ''), ''), 'nenhuma'));
exception when others then
  insert into _resultado values ('G11', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- G12: a trava do gatilho trg_aa_item_cancelado_nao_volta (a mesma chave que a porta da F2 pega)
do $$
declare
  v_os uuid := pg_temp._os();
  a uuid := gen_random_uuid();   -- a linha que o "anon" grava (sem trava)
  b uuid := gen_random_uuid();   -- o id novo quando a linha troca de id
  c uuid := gen_random_uuid();   -- um INSERT comum
  t_anon boolean;
  t_comum_upd boolean;
  t_troca boolean;
  t_insert boolean;
  t_antes boolean;
begin
  t_antes := pg_temp._travado(a) or pg_temp._travado(b) or pg_temp._travado(c);
  -- como postgres (passa da RLS), mas com o claim do anon: o gatilho sai logo, sem trava
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  insert into public.service_order_services (id, service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (a, v_os, 'Linha da trava', 1, 10, 10);
  perform set_config('request.jwt.claims', '', true);
  t_anon := pg_temp._travado(a);
  update public.service_order_services set quantity = 2, line_total = 20 where id = a;   -- UPDATE comum: não trava
  t_comum_upd := pg_temp._travado(a);
  update public.service_order_services set id = b where id = a;                          -- troca de id: trava o novo
  t_troca := pg_temp._travado(b);
  insert into public.service_order_services (id, service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total)
  values (c, v_os, 'Linha comum', 1, 10, 10);                                             -- INSERT comum: trava
  t_insert := pg_temp._travado(c);
  insert into _resultado values ('G12 trava advisory: INSERT trava o id; troca de id trava o novo; UPDATE comum e o anon não travam',
    not t_antes and not t_anon and not t_comum_upd and t_troca and t_insert,
    format('antes %s | anon %s | update comum %s | troca de id %s | insert %s', t_antes, t_anon, t_comum_upd, t_troca, t_insert));
exception when others then
  perform set_config('request.jwt.claims', '', true);
  insert into _resultado values ('G12', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ W garantia ══════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os();
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_res text;
  v_d1 date;
  v_d2 date;
  v_d3 date;
begin
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total,
                                             warranty_months, warranty_expires_at)
  values (v_os, 'Garantia comum', 1, 10, 10, 6, date '2025-01-15') returning id, warranty_expires_at into v_a, v_d1;
  perform set_config('marineflow.reinsercao', 'on', true);
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total,
                                             warranty_months, warranty_expires_at)
  values (v_os, 'Garantia reinserida', 1, 10, 10, 6, date '2025-01-15') returning id, warranty_expires_at into v_b, v_d2;
  perform set_config('marineflow.reinsercao', '', true);
  insert into _resultado values ('W1 garantia: INSERT comum = hoje + meses; com marineflow.reinsercao a data fica',
    v_d1 = (current_date + interval '6 months')::date and v_d2 = date '2025-01-15', format('comum %s, reinserção %s', v_d1, v_d2));

  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, warranty_months)
  values (v_os, 'Garantia que volta', 1, 10, 10, 6) returning id into v_c;
  update public.service_order_services set warranty_expires_at = date '2025-03-01' where id = v_c;   -- a data de quando foi feito
  perform pg_temp._cancelar(v_c);
  v_res := pg_temp._reativar(v_c);
  select warranty_expires_at into v_d3 from public.service_order_services where id = v_c;
  insert into _resultado values ('W2 reativar (aplicar_insert pela porta) devolve a garantia guardada',
    v_res is null and v_d3 = date '2025-03-01'
    and coalesce(current_setting('marineflow.reinsercao', true), '') = '',
    format('aplicar=%s data=%s chave depois=%s', coalesce(v_res, 'ok'), v_d3, coalesce(current_setting('marineflow.reinsercao', true), '')));
exception when others then
  insert into _resultado values ('W', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- W3 restaurar comum (sem a porta) de item apagado mantém a garantia guardada (decisão do dono 04/12/2026); linha guardada
-- sem data recebe "hoje + meses"; a chave marineflow.reinsercao volta ao valor de antes
do $$
declare
  v_os uuid := pg_temp._os();
  v_s uuid;
  v_p uuid;
  v_n uuid;
  l_s jsonb;
  l_p jsonb;
  l_n jsonb;
  r_s text;
  r_p text;
  r_n text;
  d_s date;
  d_p date;
  d_n date;
  v_k text;
begin
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, warranty_months)
  values (v_os, 'Serviço apagado e restaurado', 1, 10, 10, 6) returning id into v_s;
  update public.service_order_services set warranty_expires_at = date '2025-03-01' where id = v_s;
  select to_jsonb(s) into l_s from public.service_order_services s where s.id = v_s;

  v_p := pg_temp._peca(v_os, 1, 10);
  update public.service_order_parts set warranty_months = 3 where id = v_p;
  update public.service_order_parts set warranty_expires_at = date '2025-04-10' where id = v_p;
  select to_jsonb(p) into l_p from public.service_order_parts p where p.id = v_p;

  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, warranty_months)
  values (v_os, 'Serviço antigo sem data', 1, 10, 10, 6) returning id into v_n;
  select to_jsonb(s) - 'warranty_expires_at' into l_n from public.service_order_services s where s.id = v_n;

  delete from public.service_order_services where id in (v_s, v_n);
  delete from public.service_order_parts where id = v_p;

  perform set_config('marineflow.item_porta', '', true);
  perform set_config('marineflow.reinsercao', 'valor-de-antes', true);
  r_s := private.historico_aplicar_insert('service_order_services', l_s);
  r_p := private.historico_aplicar_insert('service_order_parts', l_p);
  r_n := private.historico_aplicar_insert('service_order_services', l_n);
  v_k := current_setting('marineflow.reinsercao', true);
  perform set_config('marineflow.reinsercao', '', true);

  select warranty_expires_at into d_s from public.service_order_services where id = v_s;
  select warranty_expires_at into d_p from public.service_order_parts where id = v_p;
  select warranty_expires_at into d_n from public.service_order_services where id = v_n;
  insert into _resultado values ('W3 restaurar comum de item apagado mantém a garantia; sem data = hoje + meses; chave volta',
    r_s is null and r_p is null and r_n is null
    and d_s = date '2025-03-01' and d_p = date '2025-04-10' and d_n = (current_date + interval '6 months')::date
    and v_k = 'valor-de-antes',
    format('serviço %s=%s | peça %s=%s | sem data %s=%s | chave=%s', coalesce(r_s, 'ok'), d_s, coalesce(r_p, 'ok'), d_p,
           coalesce(r_n, 'ok'), d_n, v_k));
exception when others then
  insert into _resultado values ('W3', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ H histórico ═════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os();
  v_s uuid;
  v_x uuid;
  v_y uuid;
  v_passo uuid;
  v_passo_acoes text;
  l_c public.audit_log;
  l_r public.audit_log;
  j_c jsonb;
  j_r jsonb;
begin
  v_s := pg_temp._servico(v_os, 'Serviço do histórico', 3, 100);
  v_x := pg_temp._servico(v_os, 'Serviço apagado de verdade', 1, 50);
  perform pg_temp._cancelar(v_s);
  delete from public.service_order_services where id = v_x;
  -- a chave ligada (como a porta deixa durante o DELETE/INSERT do item) não vale para outra tabela auditada da mesma OS
  perform set_config('marineflow.item_porta', 'on', true);
  perform set_config('marineflow.historico_acao', 'reopen', true);
  insert into public.service_order_steps (service_order_id, seq, title) values (v_os, 1, 'Passo do teste H1')
  returning id into v_passo;
  perform set_config('marineflow.historico_acao', 'cancel', true);
  delete from public.service_order_steps where id = v_passo;
  perform set_config('marineflow.historico_acao', '', true);
  perform set_config('marineflow.item_porta', '', true);
  select string_agg(a.action, ',' order by a.action) into v_passo_acoes from public.audit_log a where a.record_id = v_passo;
  select * into l_c from public.audit_log where record_id = v_s and action = 'cancel';
  insert into _resultado values ('H1 DELETE pela porta vira cancel; sem a chave continua delete; outra tabela da OS com a chave: delete/insert',
    l_c.id is not null and l_c.doc_id = v_os and (l_c.previous_value ->> 'name_snapshot') = 'Serviço do histórico'
    and l_c.new_value is null
    and not exists (select 1 from public.audit_log where record_id = v_s and action = 'delete')
    and exists (select 1 from public.audit_log where record_id = v_x and action = 'delete')
    and not exists (select 1 from public.audit_log where record_id = v_x and action = 'cancel')
    and v_passo_acoes = 'delete,insert',
    format('cancel=%s | passo (service_order_steps) com a chave: %s', l_c.id is not null, coalesce(v_passo_acoes, 'sem audit')));

  perform pg_temp._reativar(v_s);
  v_y := pg_temp._servico(v_os, 'Serviço novo comum', 1, 20);
  select * into l_r from public.audit_log where record_id = v_s and action = 'reopen';
  insert into _resultado values ('H2 INSERT pela porta vira reopen; sem a chave continua insert',
    l_r.id is not null and (l_r.new_value ->> 'name_snapshot') = 'Serviço do histórico' and l_r.previous_value is null
    and exists (select 1 from public.audit_log where record_id = v_y and action = 'insert')
    and not exists (select 1 from public.audit_log where record_id = v_y and action = 'reopen')
    and (select count(*) from public.audit_log where record_id = v_s and action = 'insert') = 1,   -- só o insert original
    format('reopen=%s', l_r.id is not null));

  j_c := private.historico_linha(l_c);
  j_r := private.historico_linha(l_r);
  insert into _resultado values ('H3 historico_linha: "cancelado" com o resumo antes; "reativado" com o depois; nada desfazível',
    j_c ->> 'acao' = 'cancelado' and j_r ->> 'acao' = 'reativado'
    and j_c ->> 'item' = 'Serviço: Serviço do histórico'
    and exists (select 1 from jsonb_array_elements(j_c -> 'mudancas') m where m ->> 'antes' is not null and m -> 'depois' = 'null'::jsonb)
    and jsonb_array_length(j_c -> 'mudancas') >= 2
    and exists (select 1 from jsonb_array_elements(j_r -> 'mudancas') m where m ->> 'depois' is not null and m -> 'antes' = 'null'::jsonb)
    and not (j_c ->> 'desfazivel')::boolean and not (j_r ->> 'desfazivel')::boolean
    and (select (private.historico_linha(a) ->> 'acao') from public.audit_log a
          where a.table_name = 'service_orders' and a.action = 'cancel' order by a.changed_at desc limit 1)
        is not distinct from (select case when exists (select 1 from public.audit_log a where a.table_name = 'service_orders' and a.action = 'cancel')
                                          then 'cancelado' end),
    j_c::text || ' || ' || j_r::text);
exception when others then
  insert into _resultado values ('H', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ R retrato, impresso, comparar, assinatura ═══════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os();
  v_s uuid;
  v_p uuid;
  r0 jsonb;
  r1 jsonb;
  r2 jsonb;
  i0q text;
  i1 jsonb;
  i1s jsonb;
  i1i jsonb;
  c01 jsonb;
  c12 jsonb;
  c00 jsonb;
  i_del jsonb;
  v_rev1 integer;
  v_rev2 integer;
  v_vazia uuid := pg_temp._os();   -- OS sem cancelado (criada antes: função STABLE não vê o que nasce no mesmo comando)
begin
  v_s := pg_temp._servico(v_os, 'Substituição de lona do toldo externo', 1, 4950);
  perform pg_temp._servico(v_os, 'Serviço que fica', 2, 100);
  v_p := pg_temp._peca(v_os, 1, 75);
  r0 := private.documento_retrato(v_os);
  i0q := md5(private.documento_conteudo_impresso(v_os, 'quote')::text);
  v_rev1 := (private.documento_revisao_emitir(v_os, 'quote')).revisao;
  -- 27/11 01:30 UTC = 26/11 22:30 em Brasília: o papel diz 26/11
  perform pg_temp._cancelar(v_s, timestamptz '2026-11-27 01:30:00+00');
  r1 := private.documento_retrato(v_os);
  i1 := private.documento_conteudo_impresso(v_os, 'quote');
  i1s := private.documento_conteudo_impresso(v_os, 'service_order');
  i1i := private.documento_conteudo_impresso(v_os, 'invoice');
  -- o MESMO estado, mas com o item apagado de verdade (some da vitrine): numa subtransação desfeita
  begin
    perform set_config('marineflow.item_porta', 'on', true);
    delete from public.service_order_itens_cancelados where id = v_s;
    perform set_config('marineflow.item_porta', '', true);
    i_del := private.documento_conteudo_impresso(v_os, 'quote');
    raise exception using errcode = 'MF001', message = 'desfaz';
  exception when sqlstate 'MF001' then
    null;
  end;
  v_rev2 := (private.documento_revisao_emitir(v_os, 'quote')).revisao;

  insert into _resultado values ('R1 retrato: sem cancelado, sem a chave; com cancelado, a linha da vitrine (e fora de servicos)',
    not (r0 ? 'cancelados')
    and jsonb_array_length(r1 -> 'cancelados') = 1 and r1 -> 'cancelados' -> 0 ->> 'id' = v_s::text
    and r1 -> 'cancelados' -> 0 ->> 'nome' = 'Substituição de lona do toldo externo'
    and not (r1 -> 'cancelados' -> 0 ?| array['motivo', 'cancelado_por', 'cancelado_via'])
    and not exists (select 1 from jsonb_array_elements(r1 -> 'servicos') s where s ->> 'id' = v_s::text)
    and not (private.documento_conteudo_impresso(v_vazia, 'quote') ? 'cancelados')
    and not (private.documento_retrato(v_vazia) ? 'cancelados'),
    coalesce((r1 -> 'cancelados')::text, 'sem a chave'));

  insert into _resultado values ('R2 impresso: quote e OS com id, nome, quantidade, total e o dia em Brasília (sem motivo); fatura não; a chave muda o md5; Rev. 2',
    (select array_agg(k order by k) from jsonb_object_keys(i1 -> 'cancelados' -> 0) k) = array['cancelado_em', 'id', 'nome', 'quantidade', 'total']
    and i1 -> 'cancelados' -> 0 ->> 'cancelado_em' = '2026-11-26'
    and i1 -> 'cancelados' -> 0 ->> 'id' = v_s::text
    and (i1 -> 'cancelados' -> 0 ->> 'total')::numeric = 4950
    and (i1 -> 'cancelados' -> 0 ->> 'quantidade')::numeric = 1
    and (i1s -> 'cancelados') = (i1 -> 'cancelados')
    and not (i1i ? 'cancelados')
    and md5(i1::text) <> i0q
    -- a chave é o que muda: o mesmo item apagado de verdade dá o impresso SEM a chave e igual no resto
    and i_del is not null and not (i_del ? 'cancelados') and (i1 - 'cancelados') = i_del and md5(i1::text) <> md5(i_del::text)
    and v_rev1 = 1 and v_rev2 = 2,
    coalesce((i1 -> 'cancelados')::text, 'sem a chave') || ' | fatura: ' || (i1i ? 'cancelados')::text
      || format(' | rev %s -> %s | apagado igual sem a chave: %s', v_rev1, v_rev2, (i1 - 'cancelados') = i_del));

  perform pg_temp._reativar(v_s);
  r2 := private.documento_retrato(v_os);
  c01 := private.historico_comparar_retratos(r0, r1);
  c12 := private.historico_comparar_retratos(r1, r2);
  c00 := private.historico_comparar_retratos(r0, r0);
  insert into _resultado values ('R3 comparar: cancelado vai a itens_cancelados; reativado a itens_reativados; sem cancelado nada novo',
    jsonb_array_length(c01 -> 'itens_cancelados') = 1 and c01 -> 'itens_cancelados' -> 0 ->> 'item' = 'Serviço: Substituição de lona do toldo externo'
    and jsonb_array_length(c01 -> 'itens_removidos') = 0 and not (c01 ? 'itens_reativados')
    and not (c01 ->> 'sem_diferenca')::boolean
    and jsonb_array_length(c12 -> 'itens_reativados') = 1 and jsonb_array_length(c12 -> 'itens_incluidos') = 0
    and not (c12 ? 'itens_cancelados')
    and (c00 ->> 'sem_diferenca')::boolean and not (c00 ? 'itens_cancelados') and not (c00 ? 'itens_reativados')
    and (select array_agg(k order by k) from jsonb_object_keys(c00) k)
        = array['cabecalho', 'itens_alterados', 'itens_incluidos', 'itens_removidos', 'sem_diferenca']
    -- cancelado e depois "excluído de vez" (sem rastro no B): removido
    and jsonb_array_length(private.historico_comparar_retratos(r1, r1 - 'cancelados') -> 'itens_removidos') = 1,
    c01::text || ' || ' || c12::text);

  -- R4 (D3=a): OS assinada perde a assinatura ao cancelar item
  update public.service_orders set signed_at = now(), requires_resignature = false where id = v_os;
  perform pg_temp._cancelar(v_p);
  insert into _resultado values ('R4 cancelar item de OS assinada pede nova assinatura (D3=a)',
    (select requires_resignature from public.service_orders where id = v_os),
    (select requires_resignature::text from public.service_orders where id = v_os));

  -- R5: trocar só o motivo (pela porta) não é mudança do documento
  r1 := private.documento_retrato(v_os);
  i0q := md5(private.documento_conteudo_impresso(v_os, 'quote')::text);
  perform set_config('marineflow.item_porta', 'on', true);
  update public.service_order_itens_cancelados set motivo = 'achou caro demais' where id = v_p;
  perform set_config('marineflow.item_porta', '', true);
  r2 := private.documento_retrato(v_os);
  insert into _resultado values ('R5 trocar só o motivo não muda o retrato nem o impresso',
    md5(r1::text) = md5(r2::text)
    and i0q = md5(private.documento_conteudo_impresso(v_os, 'quote')::text)
    and private.documento_conteudo_impresso(v_os, 'quote') ? 'cancelados'   -- o impresso tem o cancelado (a peça)
    and (private.historico_comparar_retratos(r1, r2) ->> 'sem_diferenca')::boolean
    and (select motivo from public.service_order_itens_cancelados where id = v_p) = 'achou caro demais',
    format('retrato igual: %s | impresso igual: %s', md5(r1::text) = md5(r2::text),
           i0q = md5(private.documento_conteudo_impresso(v_os, 'quote')::text)));
exception when others then
  insert into _resultado values ('R', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ N numeração fixa ════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os();
  s1 uuid; s2 uuid; s3 uuid;
  v_antes text;
  v_cancelado text;
  v_volta text;
begin
  s1 := pg_temp._servico(v_os, 'Um', 1, 10, now() - interval '3 hours');
  s2 := pg_temp._servico(v_os, 'Dois', 1, 10, now() - interval '2 hours');
  s3 := pg_temp._servico(v_os, 'Três', 1, 10, now() - interval '1 hour');
  select string_agg(case n.linha_id when s1 then 'um' when s2 then 'dois' when s3 then 'tres' end || '=' || n.numero, ',' order by n.numero)
    into v_antes from private._via_linhas_numeradas(v_os) n;
  perform pg_temp._cancelar(s2);
  select string_agg(case n.linha_id when s1 then 'um' when s2 then 'dois' when s3 then 'tres' end || '=' || n.numero, ',' order by n.numero)
    into v_cancelado from private._via_linhas_numeradas(v_os) n;
  perform pg_temp._reativar(s2);
  select string_agg(case n.linha_id when s1 then 'um' when s2 then 'dois' when s3 then 'tres' end || '=' || n.numero, ',' order by n.numero)
    into v_volta from private._via_linhas_numeradas(v_os) n;
  insert into _resultado values ('N1 numeração fixa: o do meio cancelado → 1 e 3; reativado → 1, 2, 3',
    v_antes = 'um=1,dois=2,tres=3' and v_cancelado = 'um=1,tres=3' and v_volta = 'um=1,dois=2,tres=3'
    and (select string_agg(n.numero::text, ',' order by n.numero) from private._via_instrucao_linhas(v_os) n) = '1,2,3',
    format('antes %s | cancelado %s | reativado %s', v_antes, v_cancelado, v_volta));
exception when others then
  insert into _resultado values ('N', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ A agrupar e desagrupar ══════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os();
  v_b uuid := pg_temp._os();
  v_x uuid;
  v_g uuid;
  v_sg uuid;
  r jsonb;
  v_imp text;
  v_e text;
  v_canc0 text;
  v_canc1 text;
begin
  perform pg_temp._servico(v_a, 'Serviço A', 2, 150);
  v_x := pg_temp._servico(v_a, 'Serviço A recusado', 1, 990);
  perform pg_temp._servico(v_b, 'Serviço B', 2, 150);
  perform pg_temp._cancelar(v_x);
  r := public._agrupar_os_montar(array[v_a, v_b], null, 'OS-T' || upper(pg_temp._letras(6)), pg_temp._id('admin'), null);
  v_g := (r ->> 'service_order_id')::uuid;
  insert into _resultado values ('A1 agrupar com um cancelado na origem: a conferência dura fecha; o cancelado fica na origem',
    v_g is not null and (select grand_total from public.service_orders where id = v_g) = 600
    and (select count(*) from public.service_order_services where service_order_id = v_g) = 2
    and exists (select 1 from public.service_order_itens_cancelados where id = v_x and service_order_id = v_a)
    and not exists (select 1 from public.service_order_itens_cancelados where service_order_id = v_g),
    coalesce(r::text, 'sem resposta'));

  v_imp := public._os_impedimento_para_desagrupar(v_g);   -- antes de cancelar na agrupada: pode desagrupar
  -- A2b (sem cancelado): cancelar a agrupada direto é barrado pelo gatilho (o desagrupar é possível)
  v_canc0 := pg_temp._erro_sql_desfeito(format('update public.service_orders set status = %L where id = %L', 'cancelled', v_g));
  select id into v_sg from public.service_order_services where service_order_id = v_g order by created_at, id limit 1;
  -- clock_timestamp(): o agrupamento nasceu nesta mesma transação (now() igual); na vida real é outra transação
  perform pg_temp._cancelar(v_sg, clock_timestamp());
  v_e := pg_temp._erro_sql(format('select public._desagrupar_os_desfazer(%L, %L)', v_g, pg_temp._id('admin')));
  v_canc1 := pg_temp._erro_sql_desfeito(format('update public.service_orders set status = %L where id = %L', 'cancelled', v_g));
  insert into _resultado values ('A2 desagrupar com item cancelado depois do agrupamento: _desagrupar_os_desfazer recusa (22023); o impedimento não muda',
    v_imp is null
    and public._os_impedimento_para_desagrupar(v_g) is null   -- o impedimento não conhece o cancelado (ver A2b)
    and v_e like '22023 % tem item cancelado depois de agrupar (Serviço _): reative o item antes de desagrupar.'
    and exists (select 1 from public.service_order_itens_cancelados where id = v_sg)
    and exists (select 1 from public.orcamento_agrupamentos g where g.agrupado_id = v_g and g.desfeito_em is null),
    format('antes: %s | depois: %s | desfazer: %s', coalesce(v_imp, 'livre'),
           coalesce(public._os_impedimento_para_desagrupar(v_g), 'livre'), coalesce(v_e, 'desagrupou')));
  insert into _resultado values ('A2b cancelar a agrupada direto segue barrado (42501), sem e com item cancelado depois de agrupar',
    (select converted_to_os_at is not null and status <> 'cancelled' from public.service_orders where id = v_g)
    and v_canc0 like '42501 Esta OS reúne %' and v_canc1 like '42501 Esta OS reúne %'
    and position('service_order_itens_cancelados' in (select p.prosrc from pg_proc p
          where p.oid = 'public._os_impedimento_para_desagrupar(uuid)'::regprocedure)) = 0,
    format('sem cancelado: %s | com cancelado: %s', v_canc0, v_canc1));
exception when others then
  insert into _resultado values ('A', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- A3: desagrupar ORÇAMENTOS (o agrupado é um draft vivo: a F2 deixa cancelar item nele)
do $$
declare
  v_a uuid := pg_temp._os('draft');
  v_b uuid := pg_temp._os('draft');
  v_g uuid;
  v_sg uuid;
  r jsonb;
  v_livre text;
  v_e text;
  v_antes text;
  v_depois text;
begin
  perform pg_temp._servico(v_a, 'Serviço orçamento A', 2, 150);
  perform pg_temp._servico(v_b, 'Serviço orçamento B', 1, 300);
  r := public._agrupar_orcamentos_montar(array[v_a, v_b], null, 'ORÇ-T' || upper(pg_temp._letras(6)), pg_temp._id('admin'), null);
  v_g := (r ->> 'service_order_id')::uuid;
  -- sem cancelado, o mesmo desagrupar passaria (numa subtransação desfeita)
  begin
    perform public._desagrupar_orcamentos_desfazer(v_g, pg_temp._id('admin'));
    raise exception using errcode = 'MF001', message = 'desfaz';
  exception
    when sqlstate 'MF001' then v_livre := 'passaria';
    when others then v_livre := sqlstate || ' ' || sqlerrm;
  end;
  select id into v_sg from public.service_order_services where service_order_id = v_g order by created_at, id limit 1;
  perform pg_temp._cancelar(v_sg, clock_timestamp());   -- o agrupamento nasceu nesta transação (now() igual)
  select string_agg(so.id || ':' || so.status || ':' || coalesce(so.merged_into_id::text, '-'), ',' order by so.id) into v_antes
    from public.service_orders so where so.id in (v_a, v_b, v_g);
  v_e := pg_temp._erro_sql(format('select public._desagrupar_orcamentos_desfazer(%L, %L)', v_g, pg_temp._id('admin')));
  select string_agg(so.id || ':' || so.status || ':' || coalesce(so.merged_into_id::text, '-'), ',' order by so.id) into v_depois
    from public.service_orders so where so.id in (v_a, v_b, v_g);
  insert into _resultado values ('A3 desagrupar orçamentos com item cancelado no agrupado: recusa com "reative o item" e nada muda',
    v_g is not null and v_livre = 'passaria'
    and v_e like '22023%tem item cancelado depois de agrupar (Serviço orçamento _): reative o item antes de desagrupar.'
    and v_antes = v_depois
    and exists (select 1 from public.orcamento_agrupamentos g where g.agrupado_id = v_g and g.desfeito_em is null)
    and exists (select 1 from public.service_order_itens_cancelados where id = v_sg),
    format('sem cancelado: %s | com cancelado: %s', v_livre, coalesce(v_e, 'desagrupou')));
exception when others then
  insert into _resultado values ('A3', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ E agenda: reestimar ═════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os();
  v_os2 uuid := pg_temp._os();
  v_c uuid;
  v_p uuid;
  r0 jsonb;
  r1 jsonb;
  p0 jsonb;
  p1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Instalação de teste', 16, 150, now() - interval '2 days');
  v_c := pg_temp._servico(v_os, 'Outra instalação de teste', 8, 150, now() - interval '2 days');
  insert into public.os_planejamento (service_order_id, dias, estimativa_fonte, estimativa_em)
  values (v_os, 10, 'dono', now() - interval '1 day')
  on conflict (service_order_id) do update set dias = 10, estimativa_fonte = 'dono', estimativa_em = now() - interval '1 day';
  r0 := public._agenda_gestor_perguntas_da_revisao(v_os, current_date, now(), true);
  perform pg_temp._cancelar(v_c);
  r1 := public._agenda_gestor_perguntas_da_revisao(v_os, current_date, now(), true);

  perform pg_temp._servico(v_os2, 'Instalação de teste', 16, 150, now() - interval '2 days');
  insert into public.service_order_parts (service_order_id, product_id, quantity, unit_cost_snapshot, line_total_cost,
                                          unit_sale_snapshot, line_total_sale, created_at, updated_at)
  values (v_os2, pg_temp._id('produto'), 1, 10, 10, 75, 75, now() - interval '2 days', now() - interval '2 days') returning id into v_p;
  insert into public.os_planejamento (service_order_id, dias, estimativa_fonte, estimativa_em)
  values (v_os2, 10, 'dono', now() - interval '1 day')
  on conflict (service_order_id) do update set dias = 10, estimativa_fonte = 'dono', estimativa_em = now() - interval '1 day';
  p0 := public._agenda_gestor_perguntas_da_revisao(v_os2, current_date, now(), true);
  perform pg_temp._cancelar(v_p);
  p1 := public._agenda_gestor_perguntas_da_revisao(v_os2, current_date, now(), true);

  insert into _resultado values ('E1 agenda: serviço cancelado depois da estimativa pede reestimar; peça cancelada não',
    jsonb_typeof(r0 -> 'reestimar') = 'null' and jsonb_typeof(r1 -> 'reestimar') = 'object'
    and r1 -> 'reestimar' ->> 'tipo' = 'reestimar'
    and jsonb_typeof(p0 -> 'reestimar') = 'null' and jsonb_typeof(p1 -> 'reestimar') = 'null',
    format('serviço antes %s depois %s | peça antes %s depois %s', r0 -> 'reestimar', left((r1 -> 'reestimar')::text, 160),
           p0 -> 'reestimar', p1 -> 'reestimar'));
exception when others then
  insert into _resultado values ('E', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- E1b: cancelado ANTES da estimativa já estava na conta do dono: não pede reestimar
do $$
declare
  v_os uuid := pg_temp._os();
  v_c uuid;
  r jsonb;
begin
  perform pg_temp._servico(v_os, 'Instalação de teste', 16, 150, now() - interval '3 days');
  v_c := pg_temp._servico(v_os, 'Outra instalação de teste', 8, 150, now() - interval '3 days');
  perform pg_temp._cancelar(v_c, now() - interval '2 days');
  insert into public.os_planejamento (service_order_id, dias, estimativa_fonte, estimativa_em)
  values (v_os, 10, 'dono', now() - interval '1 day')
  on conflict (service_order_id) do update set dias = 10, estimativa_fonte = 'dono', estimativa_em = now() - interval '1 day';
  r := public._agenda_gestor_perguntas_da_revisao(v_os, current_date, now(), true);
  insert into _resultado values ('E1b agenda: serviço cancelado ANTES da estimativa não pede reestimar',
    jsonb_typeof(r -> 'reestimar') = 'null' and exists (select 1 from public.service_order_itens_cancelados where id = v_c),
    format('reestimar: %s', coalesce(left((r -> 'reestimar')::text, 160), 'ausente')));
exception when others then
  insert into _resultado values ('E1b', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ L o link do cliente (anon com o share_token) ═══════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os();
  v_s uuid;
  v_tok text;
  v_n_certo int;
  v_n_errado int;
  v_nome text;
  v_e text;
begin
  v_s := pg_temp._servico(v_os, 'Serviço do link', 1, 10);
  perform pg_temp._servico(v_os, 'Serviço que fica no link', 1, 10);
  perform pg_temp._cancelar(v_s);
  select share_token::text into v_tok from public.service_orders where id = v_os;
  if v_tok is null then
    update public.service_orders set share_token = gen_random_uuid() where id = v_os returning share_token::text into v_tok;
  end if;

  perform set_config('request.headers', json_build_object('x-share-token', v_tok)::text, true);
  set local role anon;
  select count(*), max(nome) into v_n_certo, v_nome
    from (select id, service_order_id, tipo, ordem_em, nome, total, cancelado_em
            from public.service_order_itens_cancelados where service_order_id = v_os) x;
  reset role;
  begin
    set local role anon;
    perform motivo from public.service_order_itens_cancelados where service_order_id = v_os;
    v_e := 'leu o motivo';
  exception when others then
    v_e := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.headers', json_build_object('x-share-token', gen_random_uuid())::text, true);
  set local role anon;
  select count(*) into v_n_errado from (select id from public.service_order_itens_cancelados) x;
  reset role;
  perform set_config('request.headers', '', true);
  insert into _resultado values ('L1 link: anon com o token lê a linha pública; motivo 42501; token errado não lê nada',
    v_n_certo = 1 and v_nome = 'Serviço do link' and v_e like '42501%' and v_n_errado = 0,
    format('com token %s (%s) | motivo: %s | token errado %s', v_n_certo, v_nome, coalesce(v_e, 'leu'), v_n_errado));
exception when others then
  reset role;
  insert into _resultado values ('L', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ S decisões técnicas da F1 que o PLANO não descreve linha a linha (congeladas aqui) ═══════════════════

-- S1 restaurar: a F1 deixou documento_restaurar como está (a guarda 2.7 é da F2). Uma versão em que o item hoje cancelado
-- estava vivo NÃO o ressuscita: historico_aplicar_insert devolve "está cancelado: use Reativar" e ele vai a nao_desfeito.
do $$
declare
  v_os uuid := pg_temp._os();
  v_x uuid;
  v_v integer;
  r jsonb;
begin
  perform pg_temp._servico(v_os, 'Serviço que fica no restaurar', 1, 100);
  v_x := pg_temp._servico(v_os, 'Serviço cancelado depois da versão', 1, 200);
  v_v := private.documento_versionar(v_os, 'teste item cancelado S1');
  perform pg_temp._cancelar(v_x);
  r := public.documento_restaurar(v_os::text, v_v, null, 'teste S1', false, null, pg_temp._id('admin'));
  insert into _resultado values ('S1 restaurar versão com o item hoje cancelado: não volta (nao_desfeito "está cancelado") e segue na vitrine',
    v_v is not null
    and exists (select 1 from jsonb_array_elements(r -> 'nao_desfeito') n where n ->> 'motivo' = 'não voltou: está cancelado: use Reativar')
    and not exists (select 1 from public.service_order_services where id = v_x)
    and exists (select 1 from public.service_order_itens_cancelados where id = v_x)
    and (select count(*) from public.service_order_services where service_order_id = v_os) = 1,
    left(coalesce(r::text, 'sem resposta'), 400));
exception when others then
  insert into _resultado values ('S1', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- S3 comparar, a borda: incluído E cancelado entre A e B só aparece em itens_cancelados
do $$
declare
  v_os uuid := pg_temp._os();
  v_x uuid;
  a jsonb;
  b jsonb;
  c jsonb;
begin
  perform pg_temp._servico(v_os, 'Serviço de sempre', 1, 100);
  a := private.documento_retrato(v_os);
  v_x := pg_temp._servico(v_os, 'Serviço incluído e já cancelado', 1, 50);
  perform pg_temp._cancelar(v_x);
  b := private.documento_retrato(v_os);
  c := private.historico_comparar_retratos(a, b);
  insert into _resultado values ('S3 comparar: incluído e cancelado entre A e B = só itens_cancelados',
    jsonb_array_length(c -> 'itens_cancelados') = 1 and c -> 'itens_cancelados' -> 0 ->> 'item' = 'Serviço: Serviço incluído e já cancelado'
    and jsonb_array_length(c -> 'itens_incluidos') = 0 and jsonb_array_length(c -> 'itens_removidos') = 0
    and not (c ? 'itens_reativados') and not (c ->> 'sem_diferenca')::boolean,
    c::text);
exception when others then
  insert into _resultado values ('S3', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- S4 historico_aplicar_insert pela porta liga marineflow.reinsercao só em volta do INSERT e devolve o valor de antes
do $$
declare
  v_os uuid := pg_temp._os();
  v_ok text;
  v_falha text;
  v_k1 text;
  v_k2 text;
begin
  perform set_config('marineflow.reinsercao', 'valor-de-antes', true);
  perform set_config('marineflow.item_porta', 'on', true);
  v_ok := private.historico_aplicar_insert('service_order_services', jsonb_build_object('id', gen_random_uuid(),
            'service_order_id', v_os, 'name_snapshot', 'Reinserido pela porta', 'quantity', 1, 'unit_price_snapshot', 10, 'line_total', 10));
  v_k1 := current_setting('marineflow.reinsercao', true);
  v_falha := private.historico_aplicar_insert('service_order_services', jsonb_build_object('id', gen_random_uuid(),
            'service_order_id', gen_random_uuid(), 'name_snapshot', 'OS que não existe', 'quantity', 1, 'unit_price_snapshot', 10, 'line_total', 10));
  v_k2 := current_setting('marineflow.reinsercao', true);
  perform set_config('marineflow.item_porta', '', true);
  perform set_config('marineflow.reinsercao', '', true);
  insert into _resultado values ('S4 aplicar_insert pela porta devolve marineflow.reinsercao como estava (sucesso e falha)',
    v_ok is null and v_falha is not null and v_k1 = 'valor-de-antes' and v_k2 = 'valor-de-antes'
    and exists (select 1 from public.service_order_services where service_order_id = v_os and name_snapshot = 'Reinserido pela porta'),
    format('sucesso=%s chave=%s | falha=%s chave=%s', coalesce(v_ok, 'ok'), v_k1, v_falha, v_k2));
exception when others then
  insert into _resultado values ('S4', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- S5 garantia: a chave da reinserção só vale no INSERT; o UPDATE que muda o prazo recalcula como hoje
do $$
declare
  v_os uuid := pg_temp._os();
  v_a uuid;
  v_d date;
begin
  insert into public.service_order_services (service_order_id, name_snapshot, quantity, unit_price_snapshot, line_total, warranty_months)
  values (v_os, 'Garantia que muda de prazo', 1, 10, 10, 6) returning id into v_a;
  perform set_config('marineflow.reinsercao', 'on', true);
  update public.service_order_services set warranty_months = 12, warranty_expires_at = date '2025-01-15' where id = v_a
  returning warranty_expires_at into v_d;
  perform set_config('marineflow.reinsercao', '', true);
  insert into _resultado values ('S5 garantia: com a chave ligada, o UPDATE do prazo recalcula (hoje + meses)',
    v_d = (current_date + interval '12 months')::date, format('data %s', v_d));
exception when others then
  insert into _resultado values ('S5', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- S7 peça cancelada não mexe na numeração dos serviços; instrução com cancelado no meio; audit da peça vira cancel/reopen
do $$
declare
  v_os uuid := pg_temp._os();
  s1 uuid; s2 uuid; s3 uuid; p uuid;
  a text; b text; c text;
  n_c int; n_r int;
begin
  s1 := pg_temp._servico(v_os, 'Um', 1, 10, now() - interval '3 hours');
  p  := pg_temp._peca(v_os, 1, 75);
  s2 := pg_temp._servico(v_os, 'Dois', 1, 10, now() - interval '2 hours');
  s3 := pg_temp._servico(v_os, 'Tres', 1, 10, now() - interval '1 hour');
  update public.service_order_parts set created_at = now() - interval '150 minutes' where id = p;
  perform pg_temp._cancelar(p);
  select string_agg(n.numero::text, ',' order by n.numero) into a from private._via_linhas_numeradas(v_os) n;
  perform pg_temp._cancelar(s2);
  select string_agg(n.numero::text, ',' order by n.numero) into b from private._via_linhas_numeradas(v_os) n;
  select string_agg(n.numero::text, ',' order by n.numero) into c from private._via_instrucao_linhas(v_os) n;
  perform pg_temp._reativar(p);
  select count(*) into n_c from public.audit_log where record_id = p and action = 'cancel';
  select count(*) into n_r from public.audit_log where record_id = p and action = 'reopen';
  insert into _resultado values ('S7 peça cancelada não mexe na numeração; instrução com cancelado no meio; audit da peça cancel/reopen',
    a = '1,2,3' and b = '1,3' and c = '1,3' and n_c = 1 and n_r = 1,
    format('peça cancelada: %s | s2 cancelado: %s | instrução: %s | audit peça cancel=%s reopen=%s', a, b, c, n_c, n_r));
exception when others then
  insert into _resultado values ('S7', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ok nulo (asserção que deu NULL) conta como falha
select teste, ok is true as ok, detalhe from _resultado order by teste;

rollback;

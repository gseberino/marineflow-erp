-- Prova: as FKs em volta do item cancelado estão CONGELADAS (migration 20270304120000_item_cancelado_f1_banco).
--
-- Cancelar um item apaga a linha de service_order_services/parts e guarda o resto no retrato privado. Quem aponta para a
-- linha sofre o ON DELETE da FK: CASCADE some junto (o retrato guarda), SET NULL perde o vínculo (o retrato guarda o id
-- para religar no Reativar). Uma FK NOVA para essas tabelas é um vínculo que a porta (F2) ainda não sabe guardar: este
-- teste fica vermelho e obriga a ensinar a porta (e a trava viva G4 da F2) antes.
--
-- Lista conferida em produção em 02/12/2026: 11 FKs para as duas tabelas vivas — 3 CASCADE e 8 SET NULL:
--   service_order_parts    ← comprovantes.so_part_id                                  SET NULL
--                          ← os_material.service_order_part_id                        CASCADE
--                          ← purchase_order_items.service_order_part_id               SET NULL
--                          ← quote_request_items.service_order_part_id                SET NULL
--   service_order_services ← os_material.service_order_service_id                     CASCADE
--                          ← os_tarefas.service_order_service_id                      SET NULL
--                          ← purchase_order_items.service_order_service_id            SET NULL
--                          ← quote_request_items.service_order_service_id             SET NULL
--                          ← service_order_parts.service_order_service_id             SET NULL
--                          ← service_order_steps.service_order_service_id             SET NULL
--                          ← via_instrucao_rascunhos.linha_id                         CASCADE
-- E as da própria F1, nos dois sentidos:
--   vitrine (public.service_order_itens_cancelados) → service_orders CASCADE, products RESTRICT, services RESTRICT;
--   ninguém aponta para a vitrine;
--   retrato (private.itens_cancelados_retrato) → service_orders CASCADE; ninguém aponta para o retrato;
--   cancelado_por e item_id SEM FK (apagar usuário não esbarra; o item_id sobrevive à linha).
--
--   K1  as 11 FKs que apontam para as tabelas de item: exatamente estas (nome, origem, colunas, ON DELETE)
--   K2  contagem: 3 CASCADE + 8 SET NULL; nenhuma RESTRICT/NO ACTION (apagar a linha viva nunca é barrado por FK)
--   K3  vitrine → fora: exatamente service_orders (CASCADE), products (RESTRICT), services (RESTRICT)
--   K4  ninguém aponta para a vitrine
--   K5  retrato → fora: só service_orders (CASCADE); ninguém aponta para o retrato
--   K6  as FKs que SAEM das tabelas vivas (não mudaram com a F1): 9, como em 02/12/2026
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; a partir do repositório principal, que é o linkado)
--   npx supabase@2.111.0 db query --linked -f supabase/tests/item_cancelado_fks.sql --output json
-- Só lê o catálogo. Termina em ROLLBACK. A tabela final tem de mostrar ok = true em todas as linhas.
begin;

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;

create function pg_temp._fks(p_filtro text) returns table (linha text) language sql stable as $$
  select format('%s ← %s(%s) %s', c.confrelid::regclass, c.conrelid::regclass,
                (select string_agg(a.attname, ',' order by k.o) from unnest(c.conkey) with ordinality k(n, o)
                   join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n),
                case c.confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL' when 'r' then 'RESTRICT'
                                   when 'a' then 'NO ACTION' when 'd' then 'SET DEFAULT' end)
    from pg_constraint c
   where c.contype = 'f'
     and case p_filtro
           when 'para_itens' then c.confrelid in ('public.service_order_services'::regclass, 'public.service_order_parts'::regclass)
           when 'das_itens' then c.conrelid in ('public.service_order_services'::regclass, 'public.service_order_parts'::regclass)
           when 'da_vitrine' then c.conrelid = 'public.service_order_itens_cancelados'::regclass
           when 'para_vitrine' then c.confrelid = 'public.service_order_itens_cancelados'::regclass
           when 'do_retrato' then c.conrelid = 'private.itens_cancelados_retrato'::regclass
           when 'para_retrato' then c.confrelid = 'private.itens_cancelados_retrato'::regclass
         end
$$;

create function pg_temp._compara(p_teste text, p_filtro text, p_esperado text[]) returns void language plpgsql as $$
declare
  v_tem text[];
  v_falta text;
  v_sobra text;
begin
  select coalesce(array_agg(linha order by linha), '{}') into v_tem from pg_temp._fks(p_filtro);
  select string_agg(e, '; ') into v_falta from unnest(p_esperado) e where not (e = any (v_tem));
  select string_agg(t, '; ') into v_sobra from unnest(v_tem) t where not (t = any (p_esperado));
  insert into _resultado values (p_teste, v_falta is null and v_sobra is null,
    coalesce('FALTA: ' || v_falta || ' ', '') || coalesce('NOVA (ensinar a porta antes): ' || v_sobra, '')
    || case when v_falta is null and v_sobra is null then cardinality(v_tem) || ' FKs, como congelado' else '' end);
end $$;

do $$
begin
  perform pg_temp._compara('K1 as 11 FKs que apontam para service_order_services/parts', 'para_itens', array[
    'service_order_parts ← comprovantes(so_part_id) SET NULL',
    'service_order_parts ← os_material(service_order_part_id) CASCADE',
    'service_order_parts ← purchase_order_items(service_order_part_id) SET NULL',
    'service_order_parts ← quote_request_items(service_order_part_id) SET NULL',
    'service_order_services ← os_material(service_order_service_id) CASCADE',
    'service_order_services ← os_tarefas(service_order_service_id) SET NULL',
    'service_order_services ← purchase_order_items(service_order_service_id) SET NULL',
    'service_order_services ← quote_request_items(service_order_service_id) SET NULL',
    'service_order_services ← service_order_parts(service_order_service_id) SET NULL',
    'service_order_services ← service_order_steps(service_order_service_id) SET NULL',
    'service_order_services ← via_instrucao_rascunhos(linha_id) CASCADE']);

  insert into _resultado
  select 'K2 3 CASCADE + 8 SET NULL; nenhuma que barre o apagar da linha viva',
         count(*) filter (where confdeltype = 'c') = 3 and count(*) filter (where confdeltype = 'n') = 8 and count(*) = 11,
         format('CASCADE %s, SET NULL %s, outras %s', count(*) filter (where confdeltype = 'c'),
                count(*) filter (where confdeltype = 'n'), count(*) filter (where confdeltype not in ('c', 'n')))
    from pg_constraint
   where contype = 'f' and confrelid in ('public.service_order_services'::regclass, 'public.service_order_parts'::regclass);

  perform pg_temp._compara('K3 vitrine → service_orders CASCADE, products e services RESTRICT', 'da_vitrine', array[
    'products ← service_order_itens_cancelados(product_id) RESTRICT',
    'service_orders ← service_order_itens_cancelados(service_order_id) CASCADE',
    'services ← service_order_itens_cancelados(service_id) RESTRICT']);
  perform pg_temp._compara('K4 ninguém aponta para a vitrine', 'para_vitrine', array[]::text[]);
  perform pg_temp._compara('K5a retrato → só service_orders CASCADE', 'do_retrato', array[
    'service_orders ← private.itens_cancelados_retrato(service_order_id) CASCADE']);
  perform pg_temp._compara('K5b ninguém aponta para o retrato', 'para_retrato', array[]::text[]);

  perform pg_temp._compara('K6 as 9 FKs que saem das tabelas vivas (iguais a 02/12/2026)', 'das_itens', array[
    'payees ← service_order_services(responsavel_payee_id) SET NULL',
    'products ← service_order_parts(product_id) RESTRICT',
    'service_fiscal_verbs ← service_order_services(fiscal_verb) SET NULL',
    'service_order_services ← service_order_parts(service_order_service_id) SET NULL',
    'service_orders ← service_order_parts(service_order_id) CASCADE',
    'service_orders ← service_order_services(service_order_id) CASCADE',
    'service_systems ← service_order_services(service_system) NO ACTION',
    'service_verbs ← service_order_services(service_verb) NO ACTION',
    'services ← service_order_services(service_id) NO ACTION']);
exception when others then
  insert into _resultado values ('K', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ok nulo (asserção que deu NULL) conta como falha
select teste, ok is true as ok, detalhe from _resultado order by teste;

rollback;

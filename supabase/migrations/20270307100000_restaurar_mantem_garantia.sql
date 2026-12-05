-- Restaurar pelo histórico não recomeça a garantia (decisão do dono, 04/12/2026: "restaurar ou reativar não reinicia a
-- garantia").
--
-- Antes: o Reativar de item cancelado (porta da F2) já mantinha a data guardada, porque private.historico_aplicar_insert
-- liga marineflow.reinsercao em volta do INSERT e public.calc_warranty_expiry respeita a data já preenchida. Mas o
-- restaurar COMUM (documento_restaurar / desfazer pelo histórico de um item apagado) passava sem a chave, e a garantia
-- virava "hoje + meses".
--
-- Agora: a chave também é ligada no restaurar comum, só para as duas tabelas de item (as únicas com trg_warranty_*), e
-- devolvida ao valor de antes no fim, como já era na porta. Linha guardada sem data (item antigo, de antes do cálculo)
-- continua recebendo "hoje + meses" — calc_warranty_expiry só mantém data já preenchida.
--
-- Corpo de PRODUÇÃO lido em 04/12/2026 (md5 2af4608a6246d6b0ddcf80e322072004, o da F1) + o bloco "Restaurar mantém a
-- garantia". A guarda recusa se o md5 de hoje não for o de produção nem o novo (o novo deixa rodar 2x).
-- Desfazer: reaplicar o corpo da F1 (supabase/migrations/20270304120000_item_cancelado_f1_banco.sql).

do $$
declare
  v_md5 text := md5(replace(pg_get_functiondef('private.historico_aplicar_insert(text,jsonb)'::regprocedure), E'\r', ''));
begin
  if v_md5 is distinct from '2af4608a6246d6b0ddcf80e322072004' and v_md5 is distinct from '724a70fa2e9cae6d3b7c5d16dad2b256' then
    raise exception 'restaurar_mantem_garantia: private.historico_aplicar_insert mudou em produção (md5 %). Releia o corpo antes de aplicar.', v_md5;
  end if;
end $$;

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
  -- Restaurar mantém a garantia: a chave vale na porta (Reativar) e no restaurar comum das duas tabelas de item.
  v_chave boolean := v_porta or p_tabela in ('service_order_services', 'service_order_parts');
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
    -- A reinserção (Reativar pela porta, ou restaurar comum de item) mantém a garantia guardada: calc_warranty_expiry lê
    -- marineflow.reinsercao. Erro desfaz o set_config junto.
    if v_chave then
      perform set_config('marineflow.reinsercao', 'on', true);
    end if;
    execute format(
      'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) r',
      p_tabela,
      (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c),
      (select string_agg('r.' || quote_ident(c), ', ') from unnest(v_cols) c),
      p_tabela)
    using p_linha;
    if v_chave then
      perform set_config('marineflow.reinsercao', v_reins, true);
    end if;
  exception
    when foreign_key_violation then
      return 'o produto, serviço ou item a que ela se ligava não existe mais';
    when unique_violation then
      return 'já existe de novo';
  end;
  return null;
end $function$;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270307100000', 'restaurar_mantem_garantia') on conflict do nothing;

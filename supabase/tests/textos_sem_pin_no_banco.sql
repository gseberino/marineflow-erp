-- Textos do banco sem PIN (20270309100000): o helper segue a chave e as 8 funções não têm mais *sim <PIN>* fixo em string.
-- Roda em produção sem gravar nada: termina em ROLLBACK e só mexe na linha da chave dentro da transação.
--   npx supabase db query --linked -f supabase/tests/textos_sem_pin_no_banco.sql
begin;

do $t$
declare
  v_fixos integer;
  v_chamam integer;
begin
  -- 1. Chave ligada: *sim*.
  update public.app_settings set value = 'ligada' where key = 'ai_confirmacao_pela_origem';
  if public._sim_do_dono() <> '*sim*' then raise exception 'ligada deveria dar *sim*, deu %', public._sim_do_dono(); end if;

  -- 2. Chave com outro valor: o texto de antes.
  update public.app_settings set value = 'desligada' where key = 'ai_confirmacao_pela_origem';
  if public._sim_do_dono() <> '*sim <PIN>*' then raise exception 'desligada deveria dar *sim <PIN>*, deu %', public._sim_do_dono(); end if;

  -- 3. Sem a chave: o texto de antes.
  delete from public.app_settings where key = 'ai_confirmacao_pela_origem';
  if public._sim_do_dono() <> '*sim <PIN>*' then raise exception 'sem chave deveria dar *sim <PIN>*, deu %', public._sim_do_dono(); end if;

  -- 4. Nenhuma linha fora de comentário das 8 funções tem o literal; todas chamam o helper.
  select count(*) into v_fixos
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
       lateral regexp_split_to_table(p.prosrc, E'\n') l
  where n.nspname = 'public'
    and p.proname in ('_orcamento_decidir_letra', '_orcamento_item_montar_passo', '_parceiro_cartao_texto', '_retorno_cartao_texto',
                      '_retorno_decidir_letra', 'orcamento_resumo_fechamento', 'parceiro_decidir_dito', 'retorno_decidir_dito')
    and l like '%*sim <PIN>*%' and ltrim(l) not like '--%';
  if v_fixos <> 0 then raise exception '% linha(s) ainda com *sim <PIN>* fixo', v_fixos; end if;

  select count(*) into v_chamam
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosrc like '%public._sim_do_dono()%';
  if v_chamam <> 8 then raise exception 'esperava 8 funções chamando o helper, achei %', v_chamam; end if;

  -- 5. Ninguém de fora chama o helper.
  if has_function_privilege('anon', 'public._sim_do_dono()', 'execute')
     or has_function_privilege('authenticated', 'public._sim_do_dono()', 'execute') then
    raise exception 'anon/authenticated não deveriam executar _sim_do_dono';
  end if;

  raise notice 'textos_sem_pin_no_banco: OK (5 conferências)';
end
$t$;

select 'textos_sem_pin_no_banco: OK' as resultado;
rollback;

-- Textos do banco sem PIN quando a confirmação pela origem está ligada (pedido do dono, 09/12/2026: "Arruma os textos do
-- assistente HBR ... que ainda falam "sim + PIN" ou pedem PIN ... Muda só os textos, não o comportamento"). Continuação do
-- commit 80cdb0a2, que fez o mesmo nos textos do TypeScript e deixou de fora os que o SQL monta.
--
-- O que muda: só TEXTO. Os cartões e respostas montados no banco (retorno, orçamento, parceiro, resumo do fechamento) diziam
-- *sim <PIN>* em 23 lugares de 8 funções. Agora o literal sai de public._sim_do_dono(): '*sim*' com a chave
-- app_settings.ai_confirmacao_pela_origem = 'ligada'; '*sim <PIN>*' com qualquer outro valor, sem a chave ou sem a tabela
-- legível — exatamente o texto de antes. Quem confere a resposta do dono (sim, PIN, origem) continua no TypeScript e não muda.
--
-- Como foi feito: os corpos são os de PRODUÇÃO em 09/12/2026 (pg_get_functiondef), com cada '*sim <PIN>*' que está DENTRO de
-- string trocado por "' || public._sim_do_dono() || '". Comentários ficam como estavam. Prova mecânica: trocar de volta a
-- chamada pelo literal devolve o corpo de produção byte a byte (feito ao gerar). Fica de fora parceiro_vinculo_do_pedido: lá o
-- "*sim <PIN>*" é a nota gravada no audit_log, não texto ao dono.
--
-- Guarda: se alguma das 8 funções mudou em produção desde a geração (md5 de pg_get_functiondef) e ainda não chama o helper, a
-- migration para sem trocar nada. Rodar de novo (já aplicada) passa.
--
-- Desfazer só o texto, sem deploy: update public.app_settings set value = 'desligada' where key = 'ai_confirmacao_pela_origem';
-- (religa também o PIN do TypeScript, como antes).
--
-- Aplicar (CLAUDE.md do repositório, regra 1: dois passos, e a versão se registra à mão):
--   npx supabase db query --linked -f supabase/migrations/20270309100000_textos_sem_pin_no_banco.sql
--   npx supabase db query --linked "insert into supabase_migrations.schema_migrations (version, name) values ('20270309100000', 'textos_sem_pin_no_banco');"

do $guarda$
declare
  v record;
  v_atual text;
begin
  for v in select * from (values
    ('public._orcamento_decidir_letra(retorno_cartao_itens,jsonb,uuid,timestamp with time zone)', 'e560ce82b4b18b242d4a8fc1dc045b0e'),
    ('public._orcamento_item_montar_passo(uuid,smallint,timestamp with time zone)', '4d261d24e900a5fb0f850022815a74a9'),
    ('public._parceiro_cartao_texto(uuid,text)', '74b856086435e172d4502e34111d6a6f'),
    ('public._retorno_cartao_texto(uuid,text)', '1d5fdb5f9afe7563753f2cbb7a5615ce'),
    ('public._retorno_decidir_letra(retorno_cartao_itens,jsonb,uuid,timestamp with time zone)', '9ebfd1af548582c3a5239829304f7e57'),
    ('public.orcamento_resumo_fechamento(timestamp with time zone)', '6d077973928a701c4c0ba43e7587fe86'),
    ('public.parceiro_decidir_dito(jsonb,uuid,timestamp with time zone)', '5060382a5f5c6ddfd1bbecb3ffc39996'),
    ('public.retorno_decidir_dito(jsonb,uuid,timestamp with time zone)', '75ae701653204631ba1a306775a738de')
  ) t(sig, md5) loop
    select md5(pg_get_functiondef(to_regprocedure(v.sig)::oid)) into v_atual;
    if v_atual is null then
      raise exception 'textos_sem_pin_no_banco: % não existe', v.sig;
    end if;
    if v_atual <> v.md5 and position('public._sim_do_dono()' in pg_get_functiondef(to_regprocedure(v.sig)::oid)) = 0 then
      raise exception 'textos_sem_pin_no_banco: % mudou desde 09/12 (md5 %, esperado %); gere de novo a partir do corpo atual', v.sig, v_atual, v.md5;
    end if;
  end loop;
end
$guarda$;

create or replace function public._sim_do_dono()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.app_settings where key = 'ai_confirmacao_pela_origem' and value = 'ligada') then '*sim*'
    else '*sim <PIN>*'
  end
$$;

comment on function public._sim_do_dono() is
  'Texto da confirmação do dono nos cartões montados no SQL: *sim* com ai_confirmacao_pela_origem = ligada, senão *sim <PIN>* (o de antes). Só texto.';

revoke all on function public._sim_do_dono() from public, anon, authenticated;
grant execute on function public._sim_do_dono() to service_role;


-- _orcamento_decidir_letra(retorno_cartao_itens,jsonb,uuid,timestamp with time zone): 5 troca(s). md5 do corpo de produção antes: e560ce82b4b18b242d4a8fc1dc045b0e
CREATE OR REPLACE FUNCTION public._orcamento_decidir_letra(p_item retorno_cartao_itens, p_comando jsonb, p_dono uuid, p_agora timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_letra text := upper(coalesce(p_comando ->> 'letra', ''));
  v_resto text := nullif(btrim(coalesce(p_comando ->> 'resto', '')), '');
  v_op jsonb;
  v_a public.orcamento_aceites;
  v_numero text;
  v_nome text;
  v_faltas text[];
  v_doc boolean;
  v_end boolean;
  v_empresa boolean;
  v_pede text;
  v_texto text;
begin
  select o into v_op from jsonb_array_elements(p_item.opcoes) o where o ->> 'letra' = v_letra limit 1;
  if v_op is null then
    return jsonb_build_object('ok', true, 'texto', format('O %s não tem a opção %s, e nada foi feito.', p_item.n, v_letra));
  end if;
  if v_resto is not null then
    return jsonb_build_object('ok', true, 'texto', format('A letra do %s vai sozinha: *%s %s*.', p_item.n, p_item.n, v_letra));
  end if;

  update public.retorno_cartao_itens i
     set escolha = v_letra, selecionado = true, texto_ditado = null, ditado_via = null
   where i.id = p_item.id;
  update public.retorno_cartoes c set texto = public._retorno_cartao_texto(c.id, null) where c.id = p_item.cartao_id;

  select * into v_a from public.orcamento_aceites a where a.id = p_item.aceite_id;
  v_nome := coalesce(public._retorno_nome(v_a.client_id), 'o cliente');
  select so.service_order_number into v_numero from public.service_orders so
   where so.id = coalesce(p_item.service_order_id, v_a.service_order_id);
  v_numero := coalesce(v_numero, 'orçamento');

  if p_item.tipo_item = 'dados_nota' then
    v_texto := format('Anotei *%s A*: gravo na ficha de %s só o que está vazio. ' || public._sim_do_dono() || ' faz.', p_item.n, v_nome);
  else
    -- O que pedir com C e D: as mesmas faltas do O17–O20 ("o CNPJ" na empresa; só o documento ou só o endereço).
    v_faltas := coalesce(public._orcamento_faltas_para_nota(v_a.client_id), '{}'::text[]);
    v_doc := v_faltas && array['CPF/CNPJ', 'CPF/CNPJ incompleto'];
    v_end := v_faltas && array['rua', 'bairro', 'cidade', 'UF', 'CEP', 'CEP incompleto'];
    select c.type = 'company' into v_empresa from public.clients c where c.id = v_a.client_id;
    v_pede := (case when v_doc and v_end then (case when coalesce(v_empresa, false) then 'o CNPJ e o endereço' else 'o CPF e o endereço' end)
                    when v_doc then (case when coalesce(v_empresa, false) then 'o CNPJ' else 'o CPF' end)
                    when v_end then 'o endereço'
                    else 'os dados da nota' end);
    v_texto := (case v_letra
      when 'A' then format('Anotei *%s A*: o %s fica aprovado, aguardando o sinal. ' || public._sim_do_dono() || ' faz.', p_item.n, v_numero)
      when 'B' then format('Anotei *%s B*: converto o %s em OS sem sinal e mando o ''Fechado'' a %s. ' || public._sim_do_dono() || ' faz.', p_item.n, v_numero, v_nome)
      when 'C' then format('Anotei *%s C*: o %s fica aprovado, aguardando o sinal, e peço a %s %s. ' || public._sim_do_dono() || ' faz.', p_item.n, v_numero, v_nome, v_pede)
      else format('Anotei *%s D*: converto o %s em OS sem sinal, mando o ''Fechado'' e peço a %s %s. ' || public._sim_do_dono() || ' faz.', p_item.n, v_numero, v_nome, v_pede)
    end);
  end if;
  if p_item.texto_ditado is not null then
    v_texto := v_texto || ' O texto que você ditou saiu do item.';
  end if;
  return jsonb_build_object('ok', true, 'precisa_pin', true, 'texto', v_texto);
end;
$function$;

-- _orcamento_item_montar_passo(uuid,smallint,timestamp with time zone): 1 troca(s). md5 do corpo de produção antes: 4d261d24e900a5fb0f850022815a74a9
CREATE OR REPLACE FUNCTION public._orcamento_item_montar_passo(p_passo uuid, p_n smallint, p_agora timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c_fuso constant text := 'America/Sao_Paulo';
  v_cfg public.retorno_config := public._retorno_cfg();
  v_p public.orcamento_passos;
  v_a public.orcamento_acompanhamentos;
  v_numero text;
  v_assunto text;
  v_texto text;
begin
  select * into v_p from public.orcamento_passos p where p.id = p_passo;
  select * into v_a from public.orcamento_acompanhamentos a where a.id = v_p.acompanhamento_id;
  select so.service_order_number into v_numero from public.service_orders so where so.id = v_a.service_order_id;
  v_assunto := public._orcamento_assunto(v_a.service_order_id);
  v_texto := public._orcamento_texto_do_passo(p_passo, p_agora) ->> 'texto';
  return jsonb_build_object(
    'tipo_item', 'cadencia',
    'modelo_tipo', v_p.tipo,
    'service_order_id', v_a.service_order_id,
    'texto_mostrado', v_texto,
    'opcoes', '[]'::jsonb,
    'fatos', jsonb_build_object('passo', v_p.passo, 'dia', v_p.dia, 'ate', v_p.ate),
    'linhas', jsonb_build_array(
      format('%s. %s do %s · %s%s · enviado %s · sem resposta do cliente desde então · espera até %s', p_n,
             (case v_p.passo when 'vespera' then 'Véspera' when 'encerramento' then 'Encerramento' else 'Lembrete' end),
             coalesce(v_numero, 'orçamento'), coalesce(public._retorno_nome(v_a.client_id), 'cliente sem nome'),
             (case when v_assunto is not null then ' · ' || v_assunto else '' end),
             coalesce(public._dia_curto((v_a.enviado_em at time zone c_fuso)::date), '?'), public._dia_curto(v_p.ate)),
      format('   ''%s''', coalesce(v_texto, '(o texto não se montou)')),
      format('   ' || public._sim_do_dono() || ' manda hoje às %s (ou agora; depois das %s, no próximo dia útil) · *não %s* não manda',
             public._retorno_hora(v_cfg.cadencia_hora), public._retorno_hora(v_cfg.cadencia_fim), p_n)),
    'passo_id', v_p.id,
    'rotulo', public._orcamento_item_rotulo('cadencia', null, v_p.id, 'lista'),
    'hash', md5(concat_ws('|', v_p.id, v_p.estado, v_texto)));
end;
$function$;

-- _parceiro_cartao_texto(uuid,text): 2 troca(s). md5 do corpo de produção antes: 74b856086435e172d4502e34111d6a6f
CREATE OR REPLACE FUNCTION public._parceiro_cartao_texto(p_cartao uuid, p_cabeca text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.parceiro_cartoes;
  v_vivos integer;
  v_primeiro smallint;
  v_corpo text;
  v_faz smallint[];
  v_rodape text;
  v_final text;
  v_lim integer;
  v_tipo text;
  v_letra text;
begin
  select * into v_c from public.parceiro_cartoes c where c.id = p_cartao;
  select count(*), min(i.n) into v_vivos, v_primeiro
    from public.parceiro_cartao_itens i where i.cartao_id = p_cartao and i.estado = 'vivo';

  select string_agg(coalesce(i.texto_mostrado, format('%s. (item sem texto)', i.n))
                    || (case when i.escolha is not null then format(' → *%s %s*', i.n, i.escolha) else '' end),
                    E'\n' order by i.n)
    into v_corpo
    from public.parceiro_cartao_itens i where i.cartao_id = p_cartao and i.estado = 'vivo';

  if v_c.estado = 'vivo' then
    select array_agg(i.n order by i.n) into v_faz
      from public.parceiro_cartao_itens i
     where i.cartao_id = p_cartao and i.estado = 'vivo' and i.selecionado
       and (not coalesce((i.retrato ->> 'exige_letra')::boolean, false) or i.escolha is not null);
    if v_primeiro is null then
      v_rodape := 'Nada mais neste cartão. *parceiro* abre de novo.';
    elsif cardinality(v_faz) > 0 then
      v_rodape := format('' || public._sim_do_dono() || ' faz %s · *não N* tira · *ver %s* mostra',
                         case when cardinality(v_faz) = 1 then format('o %s', v_faz[1])
                              when cardinality(v_faz) = 2 then format('o %s e o %s', v_faz[1], v_faz[2])
                              else 'os 3' end, v_primeiro);
    else
      -- revisão de 10/11 (banco-3): a letra do exemplo é a 1ª que existe no 1º item vivo (C não existe no corte, no retido,
      -- no aviso nem no pedido); sem letra, *resolvido N* na pergunta e no pedido, e só *não N* nos outros
      select i.tipo,
             (select t.o ->> 'letra'
                from jsonb_array_elements(case when jsonb_typeof(i.opcoes) = 'array' then i.opcoes else '[]'::jsonb end)
                     with ordinality t(o, k)
               where coalesce(t.o ->> 'letra', '') <> ''
               order by t.k
               limit 1)
        into v_tipo, v_letra
        from public.parceiro_cartao_itens i
       where i.cartao_id = p_cartao and i.estado = 'vivo' and i.n = v_primeiro;
      if v_letra is not null then
        v_rodape := format('Escolha a letra (*%s %s*) e mande ' || public._sim_do_dono() || ' · *não N* tira · *ver %s* mostra', v_primeiro, v_letra, v_primeiro);
      elsif v_tipo in ('pergunta', 'pedido') then
        v_rodape := format('*resolvido %s* fecha a conversa · *não N* tira · *ver %s* mostra', v_primeiro, v_primeiro);
      else
        v_rodape := format('*não N* tira · *ver %s* mostra', v_primeiro);
      end if;
    end if;
  else
    v_rodape := v_c.dados ->> 'rodape';
  end if;

  v_final := concat_ws(E'\n', coalesce(p_cabeca, format('Parceiro · %s esperando', coalesce(v_vivos, 0) + v_c.mais)), v_corpo,
                       case when v_c.mais > 0 then format('e mais %s: *parceiro*', v_c.mais) end, v_rodape);
  -- o CHECK é de 3.500: o item longo encolhe, e o resto fica no *ver N*
  if char_length(v_final) > 3500 then
    foreach v_lim in array array[900, 500, 200] loop
      select string_agg(case when char_length(coalesce(i.texto_mostrado, '')) > v_lim
                             then left(i.texto_mostrado, v_lim) || format('… *ver %s*', i.n)
                             else coalesce(i.texto_mostrado, '') end
                        || (case when i.escolha is not null then format(' → *%s %s*', i.n, i.escolha) else '' end),
                        E'\n' order by i.n)
        into v_corpo
        from public.parceiro_cartao_itens i where i.cartao_id = p_cartao and i.estado = 'vivo';
      v_final := concat_ws(E'\n', coalesce(p_cabeca, format('Parceiro · %s esperando', coalesce(v_vivos, 0) + v_c.mais)), v_corpo,
                           case when v_c.mais > 0 then format('e mais %s: *parceiro*', v_c.mais) end, v_rodape);
      exit when char_length(v_final) <= 3500;
    end loop;
  end if;
  return left(v_final, 3500);
end;
$function$;

-- _retorno_cartao_texto(uuid,text): 1 troca(s). md5 do corpo de produção antes: 1d5fdb5f9afe7563753f2cbb7a5615ce
CREATE OR REPLACE FUNCTION public._retorno_cartao_texto(p_cartao uuid, p_cabeca text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.retorno_cartoes;
  v_vivos integer;
  v_cabeca text;
  v_corpo text;
  v_primeiro smallint;
  v_mandam smallint[];
  v_faz text;
  v_rodape text;
  v_max boolean;
  -- F3 (P5)
  v_orc smallint[];
  v_orc_acao text;
  v_tem_proposta boolean;
  v_final text;
  v_lim integer;
  v_f5_mandam smallint[];   -- F5 (P7)
  v_f5_espera text;         -- F5 (P7)
begin
  select * into v_c from public.retorno_cartoes c where c.id = p_cartao;
  select count(*), min(i.n) into v_vivos, v_primeiro
    from public.retorno_cartao_itens i where i.cartao_id = p_cartao and i.estado = 'vivo';

  v_cabeca := coalesce(p_cabeca, case when v_c.gatilho = 'meio_dia' then format('Retorno · meio-dia · %s esperando', v_vivos + v_c.mais)
                                      else format('Retorno · %s esperando', v_vivos + v_c.mais) end);

  select string_agg(l.linha, E'\n' order by i.n, l.ord)
    into v_corpo
    from public.retorno_cartao_itens i
    cross join lateral jsonb_array_elements_text(coalesce(v_c.dados -> 'linhas' -> i.n::text, '[]'::jsonb))
         with ordinality as l(linha, ord)
   where i.cartao_id = p_cartao and i.estado = 'vivo';

  if v_c.estado = 'vivo' then
    select array_agg(i.n order by i.n) into v_mandam
      from public.retorno_cartao_itens i
     where i.cartao_id = p_cartao and i.estado = 'vivo' and (i.modelo_tipo is not null or i.texto_ditado is not null);
    -- F3 (P5): item com acao_sim, sem ditado e sem provisório entra no que o *sim <PIN>* faz. Item com provisório e item com texto_ditado, não.
    select array_agg(i.n order by i.n), min(i.acao_sim)
      into v_orc, v_orc_acao
      from public.retorno_cartao_itens i
      left join public.retorno_previa p on p.id = i.previa_id
     where i.cartao_id = p_cartao and i.estado = 'vivo' and i.acao_sim is not null and i.texto_ditado is null
       and (i.acao_sim = 'pdf' or coalesce(p.provisorios_n, 0) = 0);
    if v_orc is not null then
      select array_agg(x order by x) into v_mandam
        from (select unnest(v_mandam) as x union select unnest(v_orc)) t;
    end if;
    -- F5 (P7): o item de aceite ou de dados da nota com letra escolhida entra no que o *sim <PIN>* faz (o de cadência já entra
    -- pelo modelo_tipo).
    select array_agg(i.n order by i.n) into v_f5_mandam
      from public.retorno_cartao_itens i
     where i.cartao_id = p_cartao and i.estado = 'vivo' and i.tipo_item in ('aceite', 'dados_nota')
       and i.escolha is not null and i.texto_ditado is null;
    if v_f5_mandam is not null then
      select array_agg(x order by x) into v_mandam
        from (select unnest(v_mandam) as x union select unnest(v_f5_mandam)) t;
    end if;
    select exists (select 1 from public.retorno_cartao_itens i where i.cartao_id = p_cartao and i.estado = 'vivo' and i.previa_id is not null)
      into v_tem_proposta;
    if cardinality(v_mandam) > 0 then
      v_faz := case when cardinality(v_mandam) = 1 then format('o %s', v_mandam[1])
                    when cardinality(v_mandam) = 2 then format('o %s e o %s', v_mandam[1], v_mandam[2])
                    else 'os 3' end;
      -- F3 (P5): um item só de orçamento diz o que o *sim <PIN>* faz.
      if cardinality(v_mandam) = 1 and v_orc is not null then
        v_faz := v_faz || case when v_orc_acao = 'pdf' then ' (manda o PDF)' else ' (cria o orçamento e manda o PDF)' end;
      end if;
      -- F5 (P7): um item só, de aceite ou de dados, diz o que a letra faz.
      if cardinality(v_mandam) = 1 and v_f5_mandam is not null then
        v_faz := v_faz || coalesce((select (case i.escolha
                                              when 'A' then (case when i.tipo_item = 'dados_nota' then ' (grava na ficha)'
                                                                  else format(' (aprova o %s e fica aguardando o sinal)', so.service_order_number) end)
                                              when 'B' then format(' (converte o %s em OS sem sinal)', so.service_order_number)
                                              when 'C' then format(' (aprova o %s, aguarda o sinal e pede os dados)', so.service_order_number)
                                              when 'D' then format(' (converte o %s em OS sem sinal e pede os dados)', so.service_order_number)
                                            end)
                                      from public.retorno_cartao_itens i
                                      left join public.service_orders so on so.id = i.service_order_id
                                     where i.cartao_id = p_cartao and i.n = v_mandam[1] and i.estado = 'vivo'), '');
      end if;
      v_rodape := format('' || public._sim_do_dono() || ' faz %s · *só %s* · *ver %s* · *não* · ou dite por áudio', v_faz, v_mandam[1], v_primeiro);
    elsif v_primeiro is null then
      v_rodape := 'Nada mais neste cartão. *retorno* abre de novo.';
    else
      v_rodape := format('*ver %1$s* · *dita %1$s …* · *não* · ou dite por áudio', v_primeiro);
    end if;
    -- F5 (P7): sem nada para o *sim* fazer e com o 1º item sem conversa (aceite ou passo sem caso), o rodapé não ensina *dita*.
    if coalesce(cardinality(v_mandam), 0) = 0 and v_primeiro is not null
       and exists (select 1 from public.retorno_cartao_itens i
                    where i.cartao_id = p_cartao and i.estado = 'vivo' and i.n = v_primeiro and i.abertura_id is null) then
      v_rodape := format('*ver %1$s* · *não* · ou responda pelo assistente', v_primeiro);
    end if;
    -- F5 (P7): o item de aceite ou de dados da nota que ainda espera a letra diz quais são.
    select string_agg(format('O %s espera a sua letra (%s) antes do *sim*.', x.n, x.letras), ' ' order by x.n)
      into v_f5_espera
      from (select i.n, (select string_agg(format('*%s %s*', i.n, o ->> 'letra'), ' · ' order by o ->> 'letra')
                           from jsonb_array_elements(i.opcoes) o) as letras
              from public.retorno_cartao_itens i
             where i.cartao_id = p_cartao and i.estado = 'vivo' and i.tipo_item in ('aceite', 'dados_nota')
               and i.escolha is null and i.texto_ditado is null and jsonb_array_length(i.opcoes) > 0) x;
    if v_f5_espera is not null then
      v_rodape := v_rodape || E'\n' || v_f5_espera;
    end if;
    -- F3 (P5): com proposta, o áudio dita o que mudar nela.
    if v_tem_proposta then
      v_rodape := replace(v_rodape, 'ou dite por áudio', 'ou dite o que mudar');
    end if;
    begin
      v_max := public.ai_claude_max_disponivel();
      if v_max is false then
        v_rodape := v_rodape || E'\n' || '(Seu assistente está fora: responda com as letras ou pelo celular.)';
      end if;
    exception when others then
      null;   -- erro ao ler: a linha não aparece
    end;
  else
    v_rodape := v_c.dados ->> 'rodape';
  end if;

  v_final := concat_ws(E'\n', v_cabeca, v_corpo,
                       case when v_c.mais > 0 then format('e mais %s: *retorno*', v_c.mais) end,
                       v_rodape);
  -- F3 (P5): retorno_cartoes.texto tem CHECK de 3.500 (estourar derruba o *retorno* inteiro). As linhas C30 (as que começam com "   · ") são as primeiras a sair.
  if char_length(v_final) > 3500 then
    foreach v_lim in array array[8, 6, 4, 2, 0] loop
      select string_agg(case when not x.c30 or x.k30 <= v_lim then x.linha
                             else format('   · e mais %s: *ver %s*', x.total30 - v_lim, x.n) end,
                        E'\n' order by x.n, x.ord)
        into v_corpo
        from (select i.n, l.ord, l.linha, l.linha like '   · %' as c30,
                     count(*) filter (where l.linha like '   · %') over (partition by i.n order by l.ord) as k30,
                     count(*) filter (where l.linha like '   · %') over (partition by i.n) as total30
                from public.retorno_cartao_itens i
                cross join lateral jsonb_array_elements_text(coalesce(v_c.dados -> 'linhas' -> i.n::text, '[]'::jsonb))
                     with ordinality as l(linha, ord)
               where i.cartao_id = p_cartao and i.estado = 'vivo') x
       where not x.c30 or x.k30 <= v_lim + 1;
      v_final := concat_ws(E'\n', v_cabeca, v_corpo,
                           case when v_c.mais > 0 then format('e mais %s: *retorno*', v_c.mais) end,
                           v_rodape);
      exit when char_length(v_final) <= 3500;
    end loop;
  end if;
  return v_final;
end;
$function$;

-- _retorno_decidir_letra(retorno_cartao_itens,jsonb,uuid,timestamp with time zone): 2 troca(s). md5 do corpo de produção antes: 9ebfd1af548582c3a5239829304f7e57
CREATE OR REPLACE FUNCTION public._retorno_decidir_letra(p_item retorno_cartao_itens, p_comando jsonb, p_dono uuid, p_agora timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c_fuso constant text := 'America/Sao_Paulo';
  v_hoje date := (p_agora at time zone c_fuso)::date;
  v_letra text := upper(coalesce(p_comando ->> 'letra', ''));
  v_resto text := nullif(btrim(p_comando ->> 'resto'), '');
  v_op jsonb;
  v_rotulo text := public._retorno_rotulo(p_item.abertura_id, p_agora);
  v_r jsonb;
  v_item jsonb;
  v_m jsonb;
  v_nivel text;
  v_texto text;
  v_dia date;
  v_prov uuid;
  v_ves uuid;
  v_cli uuid;   -- F3 (P6)
begin
  -- F5 (P7): a letra do item de aceite e de dados da nota é do executor da F5 (não tem caso nem ação da F2/F3).
  if p_item.tipo_item in ('aceite', 'dados_nota') then
    return public._orcamento_decidir_letra(p_item, p_comando, p_dono, p_agora);
  end if;
  select o into v_op from jsonb_array_elements(p_item.opcoes) o where o ->> 'letra' = v_letra limit 1;
  if v_op is null then
    return jsonb_build_object('ok', true, 'texto', format('O caso %s não tem a opção %s, e nada foi feito.', p_item.n, v_letra));
  end if;

  case v_op ->> 'acao'
    when 'chegou', 'previsao' then
      if v_op ->> 'acao' = 'previsao' and v_resto is null then
        return jsonb_build_object('ok', true, 'texto', format('Diga a previsão: *%s C dia 14*.', p_item.n));
      end if;
      if exists (select 1 from public.agenda_rascunho r where r.autor = p_dono and r.estado = 'aberto' and r.expira_em > p_agora) then
        return jsonb_build_object('ok', true, 'texto', 'Tem um rascunho aberto: mande *grava* ou *descarta* antes.');
      end if;
      if v_op ->> 'acao' = 'chegou' then
        v_r := public._retorno_material(p_dono, v_op ->> 'os', 'na_mao', null, format('cartão do retorno: %s B', p_item.n), v_hoje);
      else
        v_r := public._retorno_material(p_dono, v_op ->> 'os', 'a_caminho', v_resto,
                                        format('cartão do retorno: %s C %s', p_item.n, v_resto), v_hoje);
      end if;
      if not (v_r ->> 'ok')::boolean then
        return jsonb_build_object('ok', true, 'texto', v_r ->> 'texto');
      end if;

      if v_op ->> 'acao' = 'previsao' then
        select max(m.previsao_ate) into v_dia from public.os_material m
         where m.service_order_id = p_item.service_order_id and m.critico and m.situacao = 'a_caminho';
        perform public._retorno_item_remontar(p_item.id, p_agora);
        return jsonb_build_object('ok', true,
          'texto', format('Anotei: previsão %s. Só você vê: ao cliente não vai data.', coalesce(to_char(v_dia, 'DD/MM'), 'anotada')));
      end if;

      v_item := public._retorno_item_remontar(p_item.id, p_agora);
      v_m := public._retorno_modelo_do_caso(p_item.abertura_id, p_agora);
      select t.nivel into v_nivel from public.retorno_modelo_tipos t where t.tipo = 'modelo_peca_chegou';
      if v_m ->> 'modelo' = 'modelo_peca_chegou' and v_nivel = 'cartao' then
        return jsonb_build_object('ok', true, 'precisa_pin', true,
          'texto', format('Anotei: chegou hoje. Mando a %s: ''%s''? ' || public._sim_do_dono() || '', v_rotulo, v_item ->> 'texto_mostrado'));
      elsif v_m ->> 'modelo' = 'modelo_peca_chegou' and v_nivel = 'sozinho' then
        perform public._retorno_agendar_modelo(p_item.abertura_id, v_m, p_agora);
        return jsonb_build_object('ok', true, 'texto', format('Anotei: chegou hoje. Vai sair a %s.', v_rotulo));
      end if;
      return jsonb_build_object('ok', true, 'texto', 'Anotei: chegou hoje. A agenda avisa o cliente quando marcar o dia.');

    when 'responder' then
      -- F3 (P6): a letra L com o ditado desligado não vale: M07 não sai sem as letras ligadas.
      if v_op ->> 'modelo' = 'modelo_ver_no_local' and not coalesce((public._retorno_cfg()).previa_ditado_ligado, false) then
        return jsonb_build_object('ok', true, 'pin_nao_vale', true, 'texto', 'O orçamento pelo cartão está desligado: nada mudou.');
      end if;
      v_texto := public._retorno_texto_do_modelo(p_item.abertura_id,
        jsonb_build_object('modelo', v_op ->> 'modelo', 'os_id', v_op ->> 'os_id'), null, p_agora);
      -- F3 (P6): acao_sim = null, com previa_id intacto. Sem isso, *L* + *sim <PIN>* criaria o orçamento e mandaria o PDF.
      update public.retorno_cartao_itens i
         set texto_mostrado = v_texto, modelo_tipo = v_op ->> 'modelo', escolha = v_letra, selecionado = true, acao_sim = null
       where i.id = p_item.id;
      update public.retorno_cartoes c set texto = public._retorno_cartao_texto(c.id, null) where c.id = p_item.cartao_id;
      return jsonb_build_object('ok', true, 'precisa_pin', true,
        'texto', format('Vou mandar a %s: ''%s''. ' || public._sim_do_dono() || ' manda.', v_rotulo, v_texto));

    when 'parecido' then
      -- F3 (P6): *B* troca pelo outro parecido. p_fonte só vale com previa_modo = 'ligado' (retorno_previa_montar também barra).
      -- pin_nao_vale (revisão da F3): o PIN mandado junto da letra não vale. O dono lê as linhas novas e manda *sim <PIN>* sozinho, inclusive quando nada mudou.
      if (public._retorno_cfg()).previa_modo is distinct from 'ligado' then
        return jsonb_build_object('ok', true, 'pin_nao_vale', true, 'texto', 'O orçamento pelo cartão está desligado: nada mudou.');
      end if;
      v_r := public.retorno_previa_montar(p_item.abertura_id, p_agora, (v_op ->> 'os_id')::uuid);
      if v_r ->> 'acao' = 'nada' then
        return jsonb_build_object('ok', true, 'pin_nao_vale', true, 'texto', 'Não consegui usar esse orçamento: nada mudou.');
      end if;
      v_item := public._retorno_item_remontar(p_item.id, p_agora);
      return jsonb_build_object('ok', true, 'pin_nao_vale', true, 'texto', (select string_agg(l, E'\n') from jsonb_array_elements_text(v_item -> 'linhas') l));

    when 'unidade' then
      -- F3 (P6): a escolha do dono vale mais que a busca por nome; a proposta fica travada e o hash é recalculado (a rodada a mantém).
      v_cli := (public._retorno_cadastro_do_caso(p_item.abertura_id) ->> 'client_id')::uuid;
      v_ves := (v_op ->> 'vessel_id')::uuid;
      if v_cli is null or not exists (select 1 from public.vessels v where v.id = v_ves and v.active and v.client_id = v_cli) then
        return jsonb_build_object('ok', true, 'pin_nao_vale', true, 'texto', format('A unidade da opção %s já não vale para este cliente, e nada foi feito. Mande *retorno*.', v_letra));
      end if;
      update public.retorno_aberturas a set unidade_escolhida_id = v_ves, atualizada_em = now() where a.id = p_item.abertura_id;
      update public.retorno_previa p
         set vessel_id = v_ves,
             hash = public._retorno_previa_hash(v_ves, p.titulo, public._retorno_previa_linhas_json(p.id)),
             dados = p.dados || '{"travada": true}'::jsonb,
             atualizada_em = p_agora
       where p.abertura_id = p_item.abertura_id and p.estado in ('proposta', 'sombra');
      v_item := public._retorno_item_remontar(p_item.id, p_agora);
      return jsonb_build_object('ok', true, 'pin_nao_vale', true, 'texto', (select string_agg(l, E'\n') from jsonb_array_elements_text(v_item -> 'linhas') l));

    when 'cliente' then
      -- Vale só para este caso: não vincula o número nem regrava mensagem.
      update public.retorno_aberturas a
         set client_id = (v_op ->> 'client_id')::uuid, papel = 'cliente', atualizada_em = now()
       where a.id = p_item.abertura_id;
      v_item := public._retorno_item_remontar(p_item.id, p_agora);
      -- Revisão da F3: definido o cliente, o item pode nascer com um rascunho dele a mandar, que o dono ainda não leu.
      return jsonb_build_object('ok', true, 'pin_nao_vale', (v_item ->> 'acao_sim') is not null, 'texto', (select string_agg(l, E'\n') from jsonb_array_elements_text(v_item -> 'linhas') l));

    when 'desfaz_cadastro' then
      v_prov := (v_op ->> 'client_id')::uuid;
      select (a.new_value ->> 'vessel_id')::uuid into v_ves
        from public.audit_log a
       where a.table_name = 'clients' and a.record_id = v_prov and a.new_value ->> 'caso' = p_item.abertura_id::text
       limit 1;
      update public.clients c set active = false where c.id = v_prov;
      update public.vessels v set active = false where v.id = v_ves;
      insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason)
      values ('clients', v_prov, 'update', 'dono', jsonb_build_object('active', true), jsonb_build_object('active', false),
              'Cadastro provisório desfeito pelo dono no cartão do retorno');
      -- F3 (P6): sem cadastro não há proposta: as vivas caem, e _retorno_cadastro_do_caso já devolve nulo (o *sim <PIN>* não cria nada nele).
      update public.retorno_previa p set estado = 'descartada', atualizada_em = p_agora
       where p.abertura_id = p_item.abertura_id and p.estado in ('proposta', 'sombra');
      if (public._retorno_cfg()).previa_ditado_ligado or (public._retorno_cfg()).previa_modo = 'ligado' then
        perform public._retorno_item_remontar(p_item.id, p_agora);
      end if;
      return jsonb_build_object('ok', true, 'texto', 'Cadastro provisório desfeito. Nada foi apagado.');

    else
      return jsonb_build_object('ok', true, 'texto', format('O caso %s não tem a opção %s, e nada foi feito.', p_item.n, v_letra));
  end case;
end;
$function$;

-- orcamento_resumo_fechamento(timestamp with time zone): 3 troca(s). md5 do corpo de produção antes: 6d077973928a701c4c0ba43e7587fe86
CREATE OR REPLACE FUNCTION public.orcamento_resumo_fechamento(p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c_fuso constant text := 'America/Sao_Paulo';
  c_dias constant text[] := array['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
  c_legenda constant text := '(B fechou com outro · C desistiu · D preço · F prazo · G outro)';
  v_agora timestamptz := coalesce(p_agora, now());
  v_hoje date := (coalesce(p_agora, now()) at time zone 'America/Sao_Paulo')::date;
  v_cfg public.retorno_config := public._retorno_cfg();
  v_amanha date;
  v_desde timestamptz;
  v_fixas text[] := '{}'::text[];
  v_avisar uuid[] := '{}'::uuid[];
  v_itens text[] := '{}'::text[];
  v_meio text[] := '{}'::text[];
  v_meio_aceite uuid[] := '{}'::uuid[];
  v_linhas text[] := '{}'::text[];
  v_linha2 text;
  v_linha4 text;
  v_linha text;
  v_nao_saiu jsonb := '[]'::jsonb;
  v_desde_enc timestamptz;
  v_quando text;
  v_n integer := 0;
  v_k integer := 0;
  v_m integer := 0;
  v_ate date;
  v_r record;
  v_cauda text;
  v_lugar integer;
  v_venc text[];
  v_venc_n integer;
begin
  if v_cfg.id is null then
    return jsonb_build_object('fixas', '[]'::jsonb, 'linhas', '[]'::jsonb, 'avisar', '[]'::jsonb, 'nao_saiu', '[]'::jsonb);
  end if;
  v_desde := public._retorno_fechamento_anterior(v_agora);
  -- Os encerramentos: desde a última tarde de turno 'fechamento' que foi à fila (resumo_tarde.enviado) nos últimos 10 dias. A
  -- revisão (da semana, do mês) e a tarde calada não mostram as linhas do orçamento; sem nenhum fechamento enviado, o anterior
  -- de sempre. Num dia comum, é o mesmo instante de v_desde.
  v_desde_enc := least(v_desde, coalesce((select (max(t.dia) + v_cfg.ponto_fechamento) at time zone c_fuso
                                            from public.resumo_tarde t
                                           where t.turno = 'fechamento' and t.enviado and t.dia < v_hoje
                                             and t.dia >= v_hoje - 10), v_desde));

  if v_cfg.orcamento_modo is distinct from 'desligado' then
    v_amanha := public._orcamento_dia_util_mais(v_hoje, 1);

    -- 1 e 2. Amanhã: o que sai sozinho (fixa, até 3) e o que espera o *sim* no cartão. Com *segura orcamentos*, nada anda.
    if not coalesce(v_cfg.orcamento_segura, false) then
      for v_r in
        select p.id, p.passo, so.service_order_number as numero, public._retorno_nome(a.client_id) as nome
          from public.orcamento_passos p
          join public.orcamento_acompanhamentos a on a.id = p.acompanhamento_id
          join public.retorno_modelo_tipos t on t.tipo = p.tipo
          join public.service_orders so on so.id = a.service_order_id
         where p.estado = 'previsto' and p.dia = v_amanha and a.estado = 'ativo' and a.modo = 'ligado' and t.nivel = 'sozinho'
         order by so.service_order_number, p.id
      loop
        v_n := v_n + 1;
        if v_n <= 3 then
          v_itens := v_itens || format('%s do %s (%s) · *segura %s*',
                                       (case v_r.passo when 'lembrete' then 'o lembrete' when 'vespera' then 'o aviso de véspera'
                                                       else 'o encerramento' end),
                                       v_r.numero, coalesce(v_r.nome, 'sem nome'),
                                       coalesce(nullif(ltrim(substring(v_r.numero from '[0-9]+$'), '0'), ''), '0'));
          v_avisar := v_avisar || v_r.id;
        end if;
      end loop;
      if v_n > 0 then
        v_fixas := array[format('Orçamentos: amanhã %s %s%s', (case when v_n = 1 then 'sai sozinho' else 'saem sozinhos' end),
                                array_to_string(v_itens, '; '),
                                (case when v_n > 3 then format(' e mais %s', v_n - 3) else '' end))];
      end if;

      select count(*) into v_k
        from public.orcamento_passos p
        join public.orcamento_acompanhamentos a on a.id = p.acompanhamento_id
        join public.retorno_modelo_tipos t on t.tipo = p.tipo
       where p.estado = 'previsto' and p.dia = v_amanha and a.estado = 'ativo' and a.modo = 'ligado' and t.nivel = 'cartao';
      v_k := v_k + greatest(v_n - 3, 0);
      select count(*), min(p.ate) into v_m, v_ate
        from public.orcamento_passos p
        join public.orcamento_acompanhamentos a on a.id = p.acompanhamento_id
       where p.estado = 'aguarda_sim' and a.estado = 'ativo' and p.ate > v_hoje;
      if v_k > 0 then
        v_linha2 := format('Orçamentos: amanhã %s', (case when v_k = 1 then '1 lembrete espera o seu ' || public._sim_do_dono() || ' no *retorno*'
                                                          else v_k || ' lembretes esperam o seu ' || public._sim_do_dono() || ' no *retorno*' end))
                    || (case when v_m > 0
                             then format(' · %s de hoje ainda %s, até %s %s', v_m, (case when v_m = 1 then 'espera' else 'esperam' end),
                                         c_dias[extract(isodow from v_ate)::integer], to_char(v_ate, 'DD/MM'))
                             else '' end);
      elsif v_m > 0 then
        v_linha2 := format('Orçamentos: %s de hoje ainda %s o seu ' || public._sim_do_dono() || ' no *retorno*, até %s %s', v_m,
                           (case when v_m = 1 then 'espera' else 'esperam' end),
                           c_dias[extract(isodow from v_ate)::integer], to_char(v_ate, 'DD/MM'));
      end if;
    end if;

    -- 3. Os encerramentos desde o último fechamento que podia mostrá-los (v_desde_enc; só do acompanhamento ligado: a sombra não
    --    fala com o dono). A hora do encerramento é a da saída dele; sem saída, o fim do prazo do passo (sem o *sim*) ou o dia
    --    seguinte ao prazo. O de outro dia diz o dia no lugar do "hoje".
    for v_r in
      select x.*
        from (select a.encerramento, so.service_order_number as numero, so.status, so.converted_to_os_at, so.quote_status,
                     so.motivo_perda, public._retorno_nome(a.client_id) as nome, e.motivo as passo_motivo,
                     coalesce(es.enviada_em, es.decidida_em,
                              (case when e.motivo = 'sem_sim' then (e.ate + v_cfg.cadencia_fim) at time zone c_fuso
                                    when e.motivo is not null then (e.ate + 1)::timestamp at time zone c_fuso end),
                              a.atualizado_em) as quando
                from public.orcamento_acompanhamentos a
                join public.service_orders so on so.id = a.service_order_id
                left join public.orcamento_passos e on e.acompanhamento_id = a.id and e.passo = 'encerramento'
                left join public.retorno_saidas es on es.id = e.saida_id
               where a.estado = 'encerrado' and a.modo = 'ligado' and a.encerramento in ('enviado', 'sem_mensagem')) x
       where x.quando > v_desde_enc and x.quando <= v_agora
         and x.status = 'draft' and x.converted_to_os_at is null
       order by x.quando, x.numero
    loop
      v_cauda := (case when coalesce(v_cfg.motivo_marca_aberto, false)
                       then format(' · *motivo %s A* marca como perdido (sumiu)',
                                   coalesce(nullif(ltrim(substring(v_r.numero from '[0-9]+$'), '0'), ''), '0'))
                       else ' · para marcar como perdido, use a tela ou o assistente' end);
      v_quando := (case when (v_r.quando at time zone c_fuso)::date = v_hoje then 'hoje'
                        else c_dias[extract(isodow from (v_r.quando at time zone c_fuso))::integer] || ' '
                             || to_char(v_r.quando at time zone c_fuso, 'DD/MM') end);
      if v_r.quote_status = 'rejected' then
        v_meio := v_meio || format('Encerrado %s: %s (%s), perdido (%s) · troque com *motivo %s B* %s', v_quando, v_r.numero,
                                   coalesce(v_r.nome, 'sem nome'),
                                   (case v_r.motivo_perda when 'fechou_com_outro' then 'fechou com outro' when 'preco' then 'preço'
                                                          else coalesce(v_r.motivo_perda, 'sem motivo') end),
                                   coalesce(nullif(ltrim(substring(v_r.numero from '[0-9]+$'), '0'), ''), '0'), c_legenda);
      elsif v_r.encerramento = 'enviado' then
        v_meio := v_meio || (format('Encerrado %s sem resposta: %s (%s)', v_quando, v_r.numero, coalesce(v_r.nome, 'sem nome'))
                             || v_cauda);
      else
        v_meio := v_meio || (format('Encerrado sem mensagem (não saiu: %s): %s (%s)',
                                    (case v_r.passo_motivo when 'sem_sim' then 'sem o seu sim'
                                                           when 'agenda_hoje' then 'a agenda falou com o cliente no dia'
                                                           when 'outra_voz_hoje' then 'outra mensagem ao cliente no dia'
                                                           when 'comercial_hoje' then 'outro lembrete ao cliente no dia'
                                                           when 'teto_iniciadas' then 'o teto do dia'
                                                           when 'fora_da_janela' then 'fora do horário'
                                                           when 'segurado' then 'segurado'
                                                           when 'validador' then 'o conferidor barrou o texto'
                                                           when 'sem_conversa' then 'o cliente nunca escreveu'
                                                           else 'o canal barrou' end),
                                    v_r.numero, coalesce(v_r.nome, 'sem nome')) || v_cauda);
      end if;
      v_meio_aceite := array_append(v_meio_aceite, null::uuid);
    end loop;

    -- 3b. O "Fechado" ou o pedido de dados que não saiu (P5.1), uma vez.
    for v_r in
      select a.id, a.resultado, so.service_order_number as numero, public._retorno_nome(a.client_id) as nome
        from public.orcamento_aceites a
        left join public.service_orders so on so.id = a.service_order_id
       where a.estado in ('com_sinal', 'sem_sinal')
         and a.resultado ? 'saida_nao_saiu' and not (a.resultado ? 'nao_saiu_fechado_em')
         and a.criado_em <= v_agora
       order by coalesce(a.decidido_em, a.criado_em), so.service_order_number, a.id
    loop
      v_meio := v_meio || (case
        when v_r.resultado ->> 'saida_nao_saiu' = 'incerta'
          then format('O ''Fechado'' do %s (%s) pode não ter saído: confira a conversa', coalesce(v_r.numero, 'orçamento'),
                      coalesce(v_r.nome, 'sem nome'))
        when v_r.resultado ->> 'saida_nao_saiu_tipo' = 'orc_dados_nota'
          then format('O pedido de dados da nota do %s (%s) não saiu: responda você', coalesce(v_r.numero, 'orçamento'),
                      coalesce(v_r.nome, 'sem nome'))
        else format('O ''Fechado'' do %s (%s) não saiu: responda você', coalesce(v_r.numero, 'orçamento'), coalesce(v_r.nome, 'sem nome'))
      end);
      v_meio_aceite := array_append(v_meio_aceite, v_r.id);
    end loop;
  end if;

  -- 4. Enviados vencidos sem desfecho (vale mesmo com a F5 desligada: é o desfecho). Enviado = ao menos um envio em
  --    orcamento_envios, a qualquer número, menos o do parceiro; vencido = o último dia da validade há mais de 1 dia útil.
  select coalesce(array_agg(y.numero order by y.numero), '{}'::text[]), count(*)
    into v_venc, v_venc_n
    from (select so.service_order_number as numero
            from public.service_orders so
           where exists (select 1 from public.orcamento_envios e where e.service_order_id = so.id and e.em <= v_agora)
             and so.status = 'draft' and so.converted_to_os_at is null and so.merged_into_id is null
             and (so.quote_status is null or so.quote_status not in ('awaiting_deposit', 'approved', 'rejected'))
             and not coalesce(so.client_id = any (coalesce(v_cfg.clientes_parceiros, '{}'::uuid[])), false)
             and not exists (select 1 from public.orcamento_aceites ac
                              where ac.service_order_id = so.id and ac.estado in ('com_sinal', 'sem_sinal'))
             and not exists (select 1 from public.orcamento_acompanhamentos a
                              where a.service_order_id = so.id and a.estado = 'ativo')
             and public._orcamento_dia_util_mais(public._orcamento_ultimo_dia(so.id), 1) < v_hoje) y;
  if v_venc_n > 0 then
    v_linha4 := format('Enviados vencidos sem desfecho: %s (%s%s)', v_venc_n, array_to_string(v_venc[1:5], ', '),
                       (case when v_venc_n > 5 then format(' e mais %s', v_venc_n - 5) else '' end))
                || (case when coalesce(v_cfg.motivo_marca_aberto, false)
                         then format(' · *motivo %s A* marca como perdido (sumiu)',
                                     (case when v_venc_n = 1
                                           then coalesce(nullif(ltrim(substring(v_venc[1] from '[0-9]+$'), '0'), ''), '0')
                                           else '<número>' end))
                         else ' · para marcar como perdido, use a tela ou o assistente' end);
  end if;

  -- No máximo 4 linhas: a de amanhã, os encerramentos e os avisos (o que não couber vira "e mais N" e fica para o próximo)
  -- e a dos vencidos, que sempre entra.
  v_lugar := 4 - (case when v_linha2 is null then 0 else 1 end) - (case when v_linha4 is null then 0 else 1 end);
  if v_linha2 is not null then
    v_linhas := v_linhas || v_linha2;
  end if;
  for v_i in 1 .. least(coalesce(cardinality(v_meio), 0), v_lugar) loop
    v_linha := v_meio[v_i]
               || (case when v_i = v_lugar and cardinality(v_meio) > v_lugar
                        then format(' (e mais %s)', cardinality(v_meio) - v_lugar) else '' end);
    v_linhas := v_linhas || v_linha;
    -- O aviso do que não saiu: o aceite e a linha exata. A marca é de orcamento_nao_saiu_avisados, depois de a tarde com
    -- esta linha ir à fila; até lá, o aviso fica na lista do cartão (_orcamento_cartao_aceites) e volta no próximo fechamento.
    if v_meio_aceite[v_i] is not null then
      v_nao_saiu := v_nao_saiu || jsonb_build_array(jsonb_build_object('aceite', v_meio_aceite[v_i], 'linha', v_linha));
    end if;
  end loop;
  if v_linha4 is not null then
    v_linhas := v_linhas || v_linha4;
  end if;

  return jsonb_build_object('fixas', to_jsonb(v_fixas), 'linhas', to_jsonb(v_linhas), 'avisar', to_jsonb(v_avisar),
                            'nao_saiu', v_nao_saiu);
end;
$function$;

-- parceiro_decidir_dito(jsonb,uuid,timestamp with time zone): 4 troca(s). md5 do corpo de produção antes: 5060382a5f5c6ddfd1bbecb3ffc39996
CREATE OR REPLACE FUNCTION public.parceiro_decidir_dito(p_comando jsonb, p_autor uuid, p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_agora timestamptz := coalesce(p_agora, now());
  v_cmd text := p_comando ->> 'comando';
  v_n integer;
  v_ns integer[];
  v_linha integer;
  v_letra text := upper(btrim(coalesce(p_comando ->> 'letra', '')));
  v_vivo jsonb;
  v_cartao uuid;
  v_k integer;
  v_item public.parceiro_cartao_itens;
  v_sel integer[];
  v_op jsonb;
  v_texto text;
  v_l jsonb;
  v_pp public.parceiro_paineis;
  v_x integer;
  v_y record;
begin
  if p_autor is null or p_autor is distinct from (select d.id from public._comprovante_dono() d) then
    return jsonb_build_object('ok', false, 'motivo', 'nao_e_o_dono');
  end if;
  if jsonb_typeof(p_comando) is distinct from 'object' then
    return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
  end if;
  begin
    v_n := (p_comando ->> 'n')::integer;
    v_linha := (p_comando ->> 'linha')::integer;
    v_ns := case when jsonb_typeof(p_comando -> 'ns') = 'array'
                 then array(select (x)::integer from jsonb_array_elements_text(p_comando -> 'ns') x) end;
  exception when others then
    return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
  end;
  v_vivo := public.parceiro_cartao_vivo(v_agora);
  if v_vivo is null then
    return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
  end if;
  v_cartao := (v_vivo ->> 'id')::uuid;

  select count(*) into v_k from public.parceiro_cartao_itens i where i.cartao_id = v_cartao and i.estado = 'vivo';
  if (v_n is not null and not exists (select 1 from public.parceiro_cartao_itens i where i.cartao_id = v_cartao and i.n = v_n and i.estado = 'vivo'))
     or (v_ns is not null and exists (select 1 from unnest(v_ns) x
                                       where not exists (select 1 from public.parceiro_cartao_itens i
                                                          where i.cartao_id = v_cartao and i.n = x and i.estado = 'vivo'))) then
    return jsonb_build_object('ok', true, 'texto', format('O cartão do parceiro tem %s itens.', v_k));
  end if;
  if v_n is not null then
    select * into v_item from public.parceiro_cartao_itens i where i.cartao_id = v_cartao and i.n = v_n;
  end if;

  if v_cmd = 'escolher' then
    if v_n is null then
      return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
    end if;
    select o into v_op from jsonb_array_elements(v_item.opcoes) o where o ->> 'letra' = v_letra limit 1;
    if v_op is null then
      return jsonb_build_object('ok', true, 'texto',
        case when jsonb_array_length(v_item.opcoes) = 0 then format('O %s não tem letra: ' || public._sim_do_dono() || ' faz ou *não %s* tira.', v_n, v_n)
             else format('O %s não tem a letra %s. Letras: %s.', v_n, v_letra,
                         (select string_agg(o ->> 'letra', ', ' order by ord) from jsonb_array_elements(v_item.opcoes) with ordinality t(o, ord))) end);
    end if;
    update public.parceiro_cartao_itens i set escolha = v_letra, selecionado = true where i.id = v_item.id;
    update public.parceiro_cartoes c set texto = public._parceiro_cartao_texto(c.id, null) where c.id = v_cartao;
    v_texto := format('Anotei *%s %s* (%s). ' || public._sim_do_dono() || ' faz.', v_n, v_letra, v_op ->> 'rotulo');
    return jsonb_build_object('ok', true, 'precisa_pin', true, 'texto', v_texto, 'cartao_id', v_cartao);

  elsif v_cmd in ('so', 'sem') then
    if v_ns is null then
      return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
    end if;
    update public.parceiro_cartao_itens i
       set selecionado = case when v_cmd = 'so' then i.n = any (v_ns) else not (i.n = any (v_ns)) end
     where i.cartao_id = v_cartao and i.estado = 'vivo';
    select array_agg(i.n::integer order by i.n) into v_sel
      from public.parceiro_cartao_itens i where i.cartao_id = v_cartao and i.estado = 'vivo' and i.selecionado;
    update public.parceiro_cartoes c set texto = public._parceiro_cartao_texto(c.id, null) where c.id = v_cartao;
    if v_sel is null then
      return jsonb_build_object('ok', true, 'texto', 'Nada ficou selecionado. *parceiro* volta ao cartão inteiro.', 'cartao_id', v_cartao);
    end if;
    return jsonb_build_object('ok', true, 'precisa_pin', true, 'cartao_id', v_cartao,
      'texto', format('Fica %s. ' || public._sim_do_dono() || ' faz. *parceiro* volta ao cartão inteiro.',
                      case when cardinality(v_sel) = 1 then format('o %s', v_sel[1]) else 'o ' || array_to_string(v_sel, ' e o ') end));

  elsif v_cmd = 'tirar' then
    v_ns := coalesce(v_ns, case when v_n is not null then array[v_n] end);
    if v_ns is null then
      return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
    end if;
    for v_y in select i.* from public.parceiro_cartao_itens i where i.cartao_id = v_cartao and i.estado = 'vivo' and i.n = any (v_ns) loop
      update public.parceiro_cartao_itens i set estado = 'fora', decidido_em = v_agora where i.id = v_y.id;
      perform public._parceiro_fila_tirar(v_y.fila_id, v_y.tipo, v_agora);
    end loop;
    if public._parceiro_cartao_fechar_se_vazio(v_cartao, v_agora) then
      return jsonb_build_object('ok', true, 'texto', 'Cartão do parceiro fechado: nada foi feito.');
    end if;
    update public.parceiro_cartoes c set texto = public._parceiro_cartao_texto(c.id, null) where c.id = v_cartao;
    return jsonb_build_object('ok', true, 'cartao_id', v_cartao,
      'texto', case when cardinality(v_ns) = 1 then format('Tirei o %s do cartão.', v_ns[1])
                    else format('Tirei o %s do cartão.', array_to_string(v_ns, ' e o ')) end);

  elsif v_cmd = 'ver' then
    if v_n is null then
      return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
    end if;
    v_texto := concat_ws(E'\n', v_item.texto_mostrado,
                         (select string_agg(x, E'\n' order by o) from jsonb_array_elements_text(
                            case when jsonb_typeof(v_item.retrato -> 'ver') = 'array' then v_item.retrato -> 'ver' else '[]'::jsonb end)
                            with ordinality t(x, o)));
    return jsonb_build_object('ok', true, 'texto', left(v_texto, 3500));

  elsif v_cmd = 'resolvido' then
    return public._parceiro_dito_resolvido(v_n, p_autor, v_agora);

  elsif v_cmd in ('tira_linha', 'sabe') then
    if v_n is null or v_linha is null then
      return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
    end if;
    if v_item.tipo is distinct from 'painel' then
      return jsonb_build_object('ok', true, 'texto', format('O %s não é o painel: *%s tira L* e *%s sabe L* só valem no painel.', v_n, v_n, v_n));
    end if;
    select * into v_pp from public.parceiro_paineis pp where pp.id = v_item.painel_id for update;
    select l into v_l from jsonb_array_elements(v_pp.linhas) l
     where coalesce(l ->> 'n', '') ~ '^[0-9]{1,3}$' and (l ->> 'n')::integer = v_linha limit 1;
    if v_l is null or v_l ->> 'fora_por' is not null then
      return jsonb_build_object('ok', true, 'texto', format('O painel não tem a linha %s.', v_linha));
    end if;
    if v_cmd = 'tira_linha' then
      perform public._parceiro_painel_marcar(v_pp.id, jsonb_build_array(jsonb_build_object('interessado_id', v_l ->> 'interessado_id',
                                                                                             'fora_por', 'tirada')));
      update public.parceiro_paineis pp set editado = true, impressao = public._parceiro_impressao(pp.linhas) where pp.id = v_pp.id;
      -- o item mostra o painel de novo, com o mesmo n (revisão de 10/11, banco-4: "1 veículo" no singular)
      select count(*) into v_x from jsonb_array_elements((select pp.linhas from public.parceiro_paineis pp where pp.id = v_pp.id)) l
       where l ->> 'fora_por' is null and coalesce(l ->> 'n', '') ~ '^[0-9]{1,3}$';
      update public.parceiro_cartao_itens i
         set texto_mostrado = regexp_replace(i.texto_mostrado, ': [0-9]+ veículos?,',
                                             ': ' || (case when v_x = 1 then '1 veículo' else v_x || ' veículos' end) || ','),
             retrato = jsonb_set(i.retrato, '{ver}', coalesce((select jsonb_agg(case when x like v_linha || '. %' then x || ' [tirada]' else x end order by o)
                                                                 from jsonb_array_elements_text(i.retrato -> 'ver') with ordinality t(x, o)), '[]'::jsonb))
       where i.id = v_item.id;
      update public.parceiro_cartoes c set texto = public._parceiro_cartao_texto(c.id, null) where c.id = v_cartao;
      return jsonb_build_object('ok', true, 'cartao_id', v_cartao, 'texto', format('Tirei a linha %s do painel de hoje.', v_linha));
    end if;
    -- sabe: anotado agora, gravado no *sim <PIN>*
    if v_l ->> 'retida_por' is null then
      return jsonb_build_object('ok', true, 'texto', format('A linha %s não tem novidade esperando o cliente.', v_linha));
    end if;
    update public.parceiro_cartao_itens i
       set retrato = jsonb_set(i.retrato, '{sabe}',
                               (select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
                                  from (select (e #>> '{}')::integer as x from jsonb_array_elements(coalesce(i.retrato -> 'sabe', '[]'::jsonb)) e
                                        union select v_linha) s)),
           selecionado = true
     where i.id = v_item.id;
    return jsonb_build_object('ok', true, 'precisa_pin', true, 'cartao_id', v_cartao,
      'texto', format('Anotado: no ' || public._sim_do_dono() || ', a linha %s sai como o cliente já sabe (%s).', v_linha,
                      replace(v_l ->> 'retida_por', '_', ' ')));
  end if;

  return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
end;
$function$;

-- retorno_decidir_dito(jsonb,uuid,timestamp with time zone): 5 troca(s). md5 do corpo de produção antes: 75ae701653204631ba1a306775a738de
CREATE OR REPLACE FUNCTION public.retorno_decidir_dito(p_comando jsonb, p_autor uuid, p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_agora timestamptz := coalesce(p_agora, now());
  v_cmd text := p_comando ->> 'comando';
  v_n integer := (p_comando ->> 'n')::integer;
  v_ns integer[] := case when jsonb_typeof(p_comando -> 'ns') = 'array'
                         then array(select (x)::integer from jsonb_array_elements_text(p_comando -> 'ns') x) end;
  v_vivo jsonb;
  v_cartao uuid;
  v_k integer;
  v_item public.retorno_cartao_itens;
  v_r jsonb;
  v_sel integer[];
  v_texto text;
  v_ditado text;
  v_aviso text;
  v_palavra text;
begin
  if p_autor is null or p_autor is distinct from (select d.id from public._comprovante_dono() d) then
    return jsonb_build_object('ok', false, 'motivo', 'nao_e_o_dono');
  end if;
  v_vivo := public.retorno_cartao_vivo(v_agora);
  if v_vivo is null then
    return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
  end if;
  if v_vivo ->> 'estado' = 'lista' then
    return jsonb_build_object('ok', true, 'texto', 'Esta lista é só para consulta. Mande *retorno* quando o pedido aberto terminar.');
  end if;
  v_cartao := (v_vivo ->> 'id')::uuid;

  select count(*) into v_k from public.retorno_cartao_itens i where i.cartao_id = v_cartao and i.estado = 'vivo';
  if (v_n is not null and not exists (select 1 from public.retorno_cartao_itens i where i.cartao_id = v_cartao and i.n = v_n and i.estado = 'vivo'))
     or (v_ns is not null and exists (select 1 from unnest(v_ns) x
                                       where not exists (select 1 from public.retorno_cartao_itens i
                                                          where i.cartao_id = v_cartao and i.n = x and i.estado = 'vivo'))) then
    return jsonb_build_object('ok', true, 'texto', format('O cartão tem %s casos.', v_k));
  end if;
  if v_n is not null then
    select * into v_item from public.retorno_cartao_itens i where i.cartao_id = v_cartao and i.n = v_n;
  end if;

  case v_cmd
    when 'escolher' then
      v_palavra := 'letra';
      v_r := public._retorno_decidir_letra(v_item, p_comando, p_autor, v_agora);
      perform public._retorno_toque(v_palavra, v_cartao, v_item.abertura_id, v_agora);
      return v_r || jsonb_build_object('historico', jsonb_build_object('user', format('(escolheu %s no caso %s)', upper(p_comando ->> 'letra'), v_n),
                                                                       'assistant', format('(anotei a escolha do caso %s)', v_n)));

    when 'so', 'sem' then
      update public.retorno_cartao_itens i
         set selecionado = case when v_cmd = 'so' then i.n = any (v_ns) else not (i.n = any (v_ns)) end
       where i.cartao_id = v_cartao and i.estado = 'vivo';
      select array_agg(i.n::integer order by i.n) into v_sel
        from public.retorno_cartao_itens i where i.cartao_id = v_cartao and i.estado = 'vivo' and i.selecionado;
      -- F5 (P7): *só* e *sem* refazem a seleção do cartão inteiro; o "não era" fica só com o *não N* explícito.
      update public.retorno_cartao_itens i set tirado_em = null
       where i.cartao_id = v_cartao and i.estado = 'vivo' and i.tirado_em is not null;
      perform public._retorno_toque(v_cmd, v_cartao, null, v_agora);
      if v_sel is null then
        return jsonb_build_object('ok', true, 'texto', 'Nada ficou selecionado. *retorno* volta ao cartão inteiro.',
          'historico', jsonb_build_object('user', format('(%s)', v_cmd), 'assistant', '(nada selecionado no cartão)'));
      end if;
      v_texto := format('Fica %s. ' || public._sim_do_dono() || ' manda. *retorno* volta ao cartão inteiro.', public._retorno_lista_de_casos(v_sel));
      return jsonb_build_object('ok', true, 'precisa_pin', true, 'texto', v_texto,
        'historico', jsonb_build_object('user', format('(%s %s)', v_cmd, array_to_string(v_ns, ' ')), 'assistant', v_texto));

    when 'tirar' then
      update public.retorno_cartao_itens i set selecionado = false where i.cartao_id = v_cartao and i.estado = 'vivo' and i.n = any (v_ns);
      -- F5 (P7): o *não N* explícito num item do orçamento fica marcado; só ele dá desfecho (não era, dados nada, passo tirado).
      update public.retorno_cartao_itens i set tirado_em = v_agora
       where i.cartao_id = v_cartao and i.estado = 'vivo' and i.n = any (v_ns) and i.tipo_item in ('aceite', 'dados_nota', 'cadencia');
      perform public._retorno_toque('tirar', v_cartao, null, v_agora);
      if not exists (select 1 from public.retorno_cartao_itens i where i.cartao_id = v_cartao and i.estado = 'vivo' and i.selecionado) then
        perform public._orcamento_cartao_tirados(v_cartao, v_agora);   -- F5 (P7): nada ficou selecionado; os itens do orçamento tirados têm desfecho
        perform public._retorno_cartao_recusar(v_cartao, v_agora);
        return jsonb_build_object('ok', true, 'texto', 'Cartão fechado: nada foi mandado.',
          'historico', jsonb_build_object('user', '(tirou os casos do cartão)', 'assistant', 'Cartão fechado: nada foi mandado.'));
      end if;
      v_texto := case when cardinality(v_ns) = 1 then format('Tirei o %s. O relógio dele continua.', v_ns[1])
                      else format('Tirei o %s. O relógio deles continua.', array_to_string(v_ns, ' e o ')) end;
      -- F5 (P7): o item do orçamento não tem relógio; a frase diz o que o *sim <PIN>* fará com ele (os da F2 seguem com a frase deles).
      if exists (select 1 from public.retorno_cartao_itens i
                  where i.cartao_id = v_cartao and i.estado = 'vivo' and i.n = any (v_ns) and i.tirado_em is not null) then
        select string_agg((case i.tipo_item
                             when 'aceite' then (case when exists (select 1 from public.orcamento_aceites a
                                                                    where a.id = i.aceite_id and a.estado in ('com_sinal', 'sem_sinal'))
                                                      then format('Tirei o %s: o aviso sai da lista.', i.n)
                                                      else format('Tirei o %s: com o ' || public._sim_do_dono() || ', anoto que não era aprovação.', i.n) end)
                             when 'dados_nota' then format('Tirei o %s: com o ' || public._sim_do_dono() || ', não gravo os dados.', i.n)
                             when 'cadencia' then format('Tirei o %s: com o ' || public._sim_do_dono() || ', essa mensagem do orçamento não sai.', i.n)
                             else format('Tirei o %s. O relógio dele continua.', i.n) end), ' ' order by i.n)
          into v_texto
          from public.retorno_cartao_itens i
         where i.cartao_id = v_cartao and i.estado = 'vivo' and i.n = any (v_ns);
      end if;
      return jsonb_build_object('ok', true, 'texto', v_texto,
        'historico', jsonb_build_object('user', format('(não %s)', array_to_string(v_ns, ' ')), 'assistant', v_texto));

    when 'ditar' then
      v_ditado := btrim(coalesce(p_comando ->> 'texto', ''));
      if v_ditado = '' then
        return jsonb_build_object('ok', true, 'texto', format('Diga o texto: *dita %s pode buscar amanhã*.', v_n));
      end if;
      -- F5 (P7): item sem conversa aberta (cadência, aceite ou dados da nota sem caso) não tem para quem ditar. No item de aceite
      -- ou de dados com caso, o ditado vale (rr-f2-4) e tira a letra: com o ditado, o orçamento fica com o dono.
      if v_item.abertura_id is null then
        return jsonb_build_object('ok', true, 'texto', 'Este item não tem conversa aberta: responda pelo assistente.',
          'historico', jsonb_build_object('user', format('(ditou o item %s)', v_n), 'assistant', '(recusei o ditado: item sem conversa)'));
      end if;
      if v_item.tipo_item in ('aceite', 'dados_nota') then
        update public.retorno_cartao_itens i set escolha = null where i.id = v_item.id;
      end if;
      -- F3 (P6, 7.3): com proposta viva, *dita* com cara de ajuste é ajuste da proposta, e *dita* mandaria o texto ao cliente.
      if v_item.previa_id is not null
         and exists (select 1 from public.retorno_previa p where p.id = v_item.previa_id and p.estado = 'proposta')
         and v_ditado ~* '^\s*(troca|tira|muda|poe|põe|coloca|aumenta|diminui|acrescenta|fica)\y' then
        return jsonb_build_object('ok', true,
          'texto', format('Isso parece ajuste da proposta, e *dita* manda o texto ao cliente. Diga sem o *dita*: ou mande *dita %s* com o texto completo ao cliente.', v_n),
          'historico', jsonb_build_object('user', format('(ditou o caso %s)', v_n), 'assistant', '(recusei o ditado: parecia ajuste da proposta)'));
      end if;
      update public.retorno_cartao_itens i
         set texto_ditado = v_ditado, ditado_via = 'dita', selecionado = true
       where i.id = v_item.id;
      update public.retorno_cartoes c set texto = public._retorno_cartao_texto(c.id, null) where c.id = v_cartao;
      perform public._retorno_toque('dita', v_cartao, v_item.abertura_id, v_agora);
      v_aviso := case when v_ditado ~* '(R\$|\yreais\y|[0-9]+[[:space:]]*mil\y)' then ' (tem valor no texto)' else '' end;
      return jsonb_build_object('ok', true, 'precisa_pin', true,
        'texto', format('Vou mandar a %s, exatamente: ''%s''.%s', public._retorno_rotulo(v_item.abertura_id, v_agora), v_ditado, v_aviso)
                 || E'\n' || format('' || public._sim_do_dono() || ' manda o que está no cartão · *dita %1$s …* troca · *não %1$s* tira.', v_n),
        'historico', jsonb_build_object('user', format('(ditou a resposta do caso %s)', v_n),
                                        'assistant', format('(anotei o ditado do caso %s)', v_n)));

    else
      return jsonb_build_object('ok', false, 'seguir_ao_modelo', true);
  end case;
end;
$function$;

-- Agenda de Produção — pacote 1 do assistente, RT-01 (decisão do dono de 01/12/2026, RT-01 = A; achado NOVO-agenda-p1-19): o acorde do
-- silêncio que manteve o dia (a ação equipe de motivo silencio_manteve) não gasta a cota acordes_dia_max do dia em nenhum dos 3 contadores que
-- ainda o contavam.
--
-- Por quê:
--   · Com agenda_config.equipe_silencio_acao = 'manter' (em produção desde 27/11/2026), o silêncio do técnico às 9h cria a ação tipo equipe de
--     depois->>'motivo' = 'silencio_manteve' e dia = hoje, que leva ao dono o "Mantive o dia dele" como acorde. Depois do envio,
--     agenda_acorde_registrado a marca com contada_via = 'acorde'.
--   · O conserto A da 20270301120310 a tirou da cota só em agenda_rotina_rodar (e _agenda_rotina_acordes_da_equipe já a trata à parte). Três
--     contadores da cota do dia (acordes_dia_max, que é 1 em produção) não a excluíam, e o aviso das 9h gastava a única vaga de urgente do dia:
--       · _agenda_lote_cota: a exceção do aviso do gestor (por exemplo o "Não mandei a ficha…" do NOVO-agenda-p1-18) ficava presa (motivo
--         cota) até o bloco do fechamento seguinte. Lido em produção em 27/11: cota 0 em 24/11 e 26/11, com 1 acorde do silêncio contado às
--         09:00 em cada;
--       · agenda_vigiar: o acorde da vigia (o replano de uma perda de hoje ou do próximo dia útil) era cortado no dia;
--       · agenda_cliente_vigiar: o acorde da rodada do cliente (por exemplo "Flávio esperava a equipe amanhã: a decisão está com você;
--         recomendo ligar.") também.
--     Não é regressão frente ao 'tirar': com 'tirar', o acorde do silêncio (o replano) também era contado nos três.
--   · Decisão do dono: o aviso das 9h fica fora da cota nos três. Nesses dias o dono pode receber 2 mensagens urgentes (a das 9h e a outra).
--
-- O que muda: só as 3 funções, recriadas dos corpos em vigor em produção (pg_get_functiondef conferido em 01/12/2026; md5 sem CR:
-- _agenda_lote_cota 9939ffb3…, o de 20261109100300; agenda_vigiar 111675e8…, o de 20261030100500; agenda_cliente_vigiar 801f7bea…, o de
-- 20261109101100), cada uma com 1 bloco "-- P1 AGENDA: (RT-01, 01/12/2026) … -- P1 AGENDA: fim", igual ao conserto A da 20270301120310: a
-- contagem de hoje (a.dia = p_hoje and a.contada_via = 'acorde') ganha "and a.depois ->> 'motivo' is distinct from 'silencio_manteve'" (com
-- "is distinct from", os acordes sem motivo continuam contando). Tirados os blocos e devolvidas as linhas "--antes:", cada corpo é o de
-- antes, byte a byte, sem CR. Nada mais muda: o corte dos acordes da vigia e da rodada do cliente (ord <= v_cota) fica como está, e os avisos
-- de exceção já enviados continuam contando em _agenda_lote_cota. Sem 'manter' não existe ação silencio_manteve: nada muda.
-- Os outros que leem contada_via (conferido em produção em 01/12/2026) não contam a cota de acordes: agenda_aviso_conferir,
-- agenda_aviso_enfileirar, agenda_fechamento_registrar, agenda_saude e _agenda_acoes_so_desfaz; agenda_acorde_registrado é quem grava a
-- marca; agenda_rotina_rodar e _agenda_rotina_acordes_da_equipe já excluem silencio_manteve.
--
-- Nenhuma tabela, coluna, CHECK, índice, modo, teto, cron ou edge function; nenhuma mensagem nova.
-- Portas: create or replace não mexe na ACL nem no dono (_agenda_lote_cota: invoker, stable, ninguém de fora; agenda_vigiar e
-- agenda_cliente_vigiar: security definer, voláteis, só service_role; o dono, postgres).
-- PROVA: supabase/tests/agenda_p1_cota_manda.sql.
-- DESFAZER: reaplicar os corpos e os comentários de antes (D:/IA-HBR/Trabalho/avaliacao-assistente-20261124/pacote1/agenda-lote3/voltar.sql,
-- que também desfaz a 20270301120610). Não há chave: equipe_silencio_acao = 'tirar' apaga o efeito (não nasce mais ação silencio_manteve).
-- IDEMPOTENTE: create or replace; o comentário só ganha o trecho uma vez.

CREATE OR REPLACE FUNCTION public._agenda_lote_cota(p_hoje date)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  cf public.agenda_config := public._agenda_cfg();
begin
  if p_hoje is null then
    raise exception '_agenda_lote_cota: sem o dia.' using errcode = '22004';
  end if;
  return cf.acordes_dia_max
  -- P1 AGENDA: (RT-01, 01/12/2026) o acorde do silêncio que manteve o dia (a ação equipe silencio_manteve, que só nasce com
  -- agenda_config.equipe_silencio_acao = 'manter') não gasta a vaga do dia: a exceção do aviso do gestor sai no mesmo dia (o conserto A
  -- da 20270301120310, aqui). Os outros acordes contados e os avisos de exceção já enviados, como antes.
--antes:         - (select count(*)::int from public.agenda_acoes a where a.dia = p_hoje and a.contada_via = 'acorde')
         - (select count(*)::int from public.agenda_acoes a where a.dia = p_hoje and a.contada_via = 'acorde'
                                                             and a.depois ->> 'motivo' is distinct from 'silencio_manteve')
  -- P1 AGENDA: fim
         - (select count(*)::int from public.agenda_dono_avisos v
             where v.dia = p_hoje and v.fila_id is not null and v.dedupe_key like 'agenda-dono:excecao:%');
end;
$function$;

CREATE OR REPLACE FUNCTION public.agenda_vigiar(p_hoje date DEFAULT _hoje_brt(), p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_variable
declare
  c_passos      constant text[] := array['limpeza', 'sem_registro', 'violacoes', 'reservas', 'material', 'dia_nao_cumprido',
                                         'publicacao', 'conferencia', 'chegou', 'parada', 'estouro', 'duracao_material',
                                         'padrao_do_dono', 'backlog', 'poda'];
  c_da_proposta constant text[] := array['sem_registro', 'violacoes', 'reservas', 'material', 'dia_nao_cumprido', 'publicacao'];
  c_da_vigia    constant text[] := array['conferencia', 'chegou', 'parada', 'estouro', 'duracao_material', 'padrao_do_dono',
                                         'backlog'];
  cf        public.agenda_config;
  v_t0      timestamptz := clock_timestamp();
  v_passo   text;
  v_r       jsonb;
  v_cont    jsonb := '{}'::jsonb;
  v_erros   int := 0;
  v_falhas  jsonb := '[]'::jsonb;
  v_acordes jsonb := '[]'::jsonb;
  v_estado  text;
  v_msg     text;
  v_cota    int;
  -- CORREÇÃO 29/10 (P5): o tempo de cada passo e a memória da rodada
  v_tp      timestamptz;
  v_ms      jsonb := '{}'::jsonb;
  v_extra   jsonb;
  -- CORREÇÃO 29/10 (P5): fim
begin
  if p_hoje is null or p_agora is null then
    raise exception 'Faltam o dia e a hora da vigia.' using errcode = '22023';
  end if;
  perform set_config('agenda.hoje', p_hoje::text, true);
  cf := public._agenda_cfg();
  if cf.modo_proposta = 'desligado' and cf.modo_vigia = 'desligado' then
    return jsonb_build_object('rodou', false, 'modos', jsonb_build_object('proposta', cf.modo_proposta, 'vigia', cf.modo_vigia),
                              'acordes', '[]'::jsonb);
  end if;
  -- CORREÇÃO 29/10 (P5): abre a memória da rodada (a prontidão de cada OS calculada uma vez enquanto nada do que ela lê é
  -- gravado), a não ser que agenda_config.vigia_memoria esteja desligada.
  perform public._agenda_rodada_abrir(case when coalesce(cf.vigia_memoria, true) then p_hoje end);
  -- CORREÇÃO 29/10 (P5): fim

  foreach v_passo in array c_passos loop
    continue when v_passo = any (c_da_proposta) and cf.modo_proposta = 'desligado';
    continue when v_passo = any (c_da_vigia) and cf.modo_vigia = 'desligado';
    -- CORREÇÃO 29/10 (P5): o tempo do passo
    v_tp := clock_timestamp();
    -- CORREÇÃO 29/10 (P5): fim
    begin
      execute format('select public.%I($1, $2)', '_agenda_vigia_' || v_passo) into v_r using p_hoje, p_agora;
      v_acordes := v_acordes || coalesce(v_r -> 'acordes', '[]'::jsonb);
      v_cont := v_cont || jsonb_build_object(v_passo, coalesce(v_r, '{}'::jsonb) - 'acordes');
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
      v_erros := v_erros + 1;
      v_falhas := v_falhas || jsonb_build_object('passo', v_passo, 'sqlstate', v_estado, 'erro', left(v_msg, 300));
      perform public.log_app_error('db', format('vigia da agenda, passo %s: %s', v_passo, v_msg), 'agenda', 'vigia:' || v_passo,
                                   'error', jsonb_build_object('passo', v_passo, 'sqlstate', v_estado, 'p_hoje', p_hoje,
                                                               'p_agora', p_agora));
    end;
    -- CORREÇÃO 29/10 (P5): o tempo do passo (ms), para medir em produção qual passo pesa
    v_ms := v_ms || jsonb_build_object(v_passo, greatest(0, (extract(epoch from clock_timestamp() - v_tp) * 1000)::int));
    -- CORREÇÃO 29/10 (P5): fim
  end loop;
  -- CORREÇÃO 29/10 (revisão): mais um passo da vigia, depois dos outros: a equipe sem dias
  -- (_agenda_vigia_equipe_sem_dias). Como os outros, com a vigia fora de desligado; o erro vai para app_error_logs e a rodada
  -- segue; o tempo dele entra em contagens.ms.
  if cf.modo_vigia <> 'desligado' then
    v_tp := clock_timestamp();
    begin
      v_r := public._agenda_vigia_equipe_sem_dias(p_hoje, p_agora);
      v_cont := v_cont || jsonb_build_object('equipe_sem_dias', coalesce(v_r, '{}'::jsonb));
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
      v_erros := v_erros + 1;
      v_falhas := v_falhas || jsonb_build_object('passo', 'equipe_sem_dias', 'sqlstate', v_estado, 'erro', left(v_msg, 300));
      perform public.log_app_error('db', format('vigia da agenda, passo equipe_sem_dias: %s', v_msg), 'agenda',
                                   'vigia:equipe_sem_dias', 'error',
                                   jsonb_build_object('passo', 'equipe_sem_dias', 'sqlstate', v_estado, 'p_hoje', p_hoje,
                                                      'p_agora', p_agora));
    end;
    v_ms := v_ms || jsonb_build_object('equipe_sem_dias', greatest(0, (extract(epoch from clock_timestamp() - v_tp) * 1000)::int));
  end if;
  -- CORREÇÃO 29/10 (revisão): fim

  -- Os acordes: só com a vigia ligada e a ação executada; no máximo acordes_dia_max por dia; a perda mais cedo primeiro.
  if cf.modo_vigia = 'ligado' and jsonb_array_length(v_acordes) > 0 then
    v_cota := greatest(cf.acordes_dia_max - (select count(*)::int from public.agenda_acoes a
    -- P1 AGENDA: (RT-01, 01/12/2026) o acorde do silêncio que manteve o dia (a ação equipe silencio_manteve, que só nasce com
    -- agenda_config.equipe_silencio_acao = 'manter') não gasta a cota do dia: o acorde da vigia sai no mesmo dia (o conserto A da
    -- 20270301120310, aqui). Os outros acordes contados, como antes; o corte (ord <= v_cota) não muda.
--antes:                                              where a.dia = p_hoje and a.contada_via = 'acorde'), 0);
                                              where a.dia = p_hoje and a.contada_via = 'acorde'
                                                and a.depois ->> 'motivo' is distinct from 'silencio_manteve'), 0);
    -- P1 AGENDA: fim
    select coalesce(jsonb_agg(q.e order by q.ord), '[]'::jsonb) into v_acordes
      from (select e, row_number() over (order by (e ->> 'perda_em')::date nulls last, e ->> 'chave') as ord
              from jsonb_array_elements(v_acordes) e
             where exists (select 1 from public.agenda_acoes a where a.id = (e ->> 'acao_id')::uuid and a.executada)) q
     where q.ord <= v_cota;
  else
    v_acordes := '[]'::jsonb;
  end if;
  -- CORREÇÃO 29/10 (P5): fecha a memória (nada dela sobra para o resto da transação) e guarda na linha da rodada o tempo de
  -- cada passo (ms) e quantas contas a memória fez e poupou (memoria); o que a vigia devolve não muda.
  v_extra := jsonb_build_object('ms', v_ms, 'memoria', public._agenda_rodada_fechar());
  v_cont := v_cont || v_extra;
  -- CORREÇÃO 29/10 (P5): fim

  insert into public.agenda_vigia_rodadas (rodou_em, p_hoje, p_agora, modo_proposta, modo_vigia, contagens, erros, duracao_ms)
  values (clock_timestamp(), p_hoje, p_agora, cf.modo_proposta, cf.modo_vigia,
          v_cont || jsonb_build_object('acordes', jsonb_array_length(v_acordes), 'falhas', v_falhas),
          least(v_erros, 32767), greatest(0, (extract(epoch from clock_timestamp() - v_t0) * 1000)::int));
  -- CORREÇÃO 29/10 (P5): o tempo e a memória ficam só na linha da rodada
  v_cont := v_cont - 'ms' - 'memoria';
  -- CORREÇÃO 29/10 (P5): fim

  return jsonb_build_object('rodou', true, 'modos', jsonb_build_object('proposta', cf.modo_proposta, 'vigia', cf.modo_vigia),
                            'contagens', v_cont, 'erros', v_erros, 'falhas', v_falhas, 'acordes', v_acordes);
end;
$function$;

CREATE OR REPLACE FUNCTION public.agenda_cliente_vigiar(p_hoje date, p_agora timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_variable
declare
  c_passos  constant text[] := array['material', 'mudanca_no_dia', 'confirmar', 'atraso', 'andamento', 'pronto',
                                     -- FASE 7d: (7d P6, §5.6) o M11, DEPOIS da confirmação: o teto de 1 por dia recusa de vez quem chega por último, e quem cede é o M11
                                     'onde_fica',
                                     -- FASE 7d: fim
                                     -- FASE 7f: (7f P6, R8.5-22) a semana prevista (M12), DEPOIS do M11 e antes do pós-serviço: o teto de 1 por dia recusa quem chega
                                     -- por último, e a semana cede (ela tenta de novo no dia seguinte)
                                     'semana',
                                     -- FASE 7f: fim
                                     'pos_servico', 'sem_resposta'];
  cf        public.agenda_config;
  v_t0      timestamptz := clock_timestamp();
  v_passo   text;
  v_r       jsonb;
  v_cont    jsonb := '{}'::jsonb;
  v_erros   int := 0;
  v_falhas  jsonb := '[]'::jsonb;
  v_acordes jsonb := '[]'::jsonb;
  v_cota    int;
  v_estado  text;
  v_msg     text;
begin
  if p_hoje is null or p_agora is null then
    raise exception 'Faltam o dia e a hora da rodada do cliente.' using errcode = '22023';
  end if;
  perform set_config('agenda.hoje', p_hoje::text, true);
  cf := public._agenda_cfg();
  -- A fila do cliente roda SEMPRE, em qualquer modo (até desligado): o que ficou fora da janela, com o modo ou o tipo fora
  -- de ligado, ou que a revalidação recusa, não sai; o que é hora de mandar vai à fila; o que venceu sem o dono vence.
  begin
    v_cont := jsonb_build_object('fila', public._agenda_cliente_fila(p_hoje, p_agora));
  exception when others then
    get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
    v_erros := v_erros + 1;
    v_falhas := v_falhas || jsonb_build_object('passo', 'fila', 'sqlstate', v_estado, 'erro', left(v_msg, 300));
    perform public.log_app_error('db', 'mensagem ao cliente, passo fila: ' || v_msg, 'agenda', 'cliente:fila', 'error',
                                 jsonb_build_object('passo', 'fila', 'sqlstate', v_estado, 'p_hoje', p_hoje, 'p_agora', p_agora));
  end;
  if cf.modo_cliente = 'desligado' then
    return jsonb_build_object('rodou', false, 'modo', cf.modo_cliente, 'fila', v_cont -> 'fila', 'erros', v_erros,
                              'falhas', v_falhas, 'acordes', '[]'::jsonb);
  end if;

  foreach v_passo in array c_passos loop
    -- FASE 7f: (7f P6, R8.8, R8.12-10) com as camadas desligadas, o passo semana nem é chamado: nada se lê e a chave não aparece (o de antes, byte a byte)
    -- (o cf que a rodada já leu: o freio só leva o ligado a teste, então desligado no cru é desligado no _agenda_fala_modo; nenhuma leitura nova)
    continue when v_passo = 'semana' and cf.modo_cliente_camadas = 'desligado';
    -- FASE 7f: fim
    begin
      execute format('select public.%I($1, $2)', '_agenda_cliente_' || v_passo) into v_r using p_hoje, p_agora;
      v_cont := v_cont || jsonb_build_object(v_passo, coalesce(v_r, '{}'::jsonb));
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
      v_erros := v_erros + 1;
      v_falhas := v_falhas || jsonb_build_object('passo', v_passo, 'sqlstate', v_estado, 'erro', left(v_msg, 300));
      perform public.log_app_error('db', format('mensagem ao cliente, passo %s: %s', v_passo, v_msg), 'agenda',
                                   'cliente:' || v_passo, 'error',
                                   jsonb_build_object('passo', v_passo, 'sqlstate', v_estado, 'p_hoje', p_hoje,
                                                      'p_agora', p_agora));
    end;
  end loop;

  -- Os acordes: como os da rotina — só com a vigia ligada e a ação executada, na cota acordes_dia_max do dia.
  if cf.modo_vigia = 'ligado' then
    v_cota := greatest(cf.acordes_dia_max - (select count(*)::int from public.agenda_acoes a
    -- P1 AGENDA: (RT-01, 01/12/2026) o acorde do silêncio que manteve o dia (a ação equipe silencio_manteve, que só nasce com
    -- agenda_config.equipe_silencio_acao = 'manter') não gasta a cota do dia: o acorde da rodada do cliente sai no mesmo dia (o conserto A da
    -- 20270301120310, aqui). Os outros acordes contados, como antes; o corte (ord <= v_cota) não muda.
--antes:                                              where a.dia = p_hoje and a.contada_via = 'acorde'), 0);
                                              where a.dia = p_hoje and a.contada_via = 'acorde'
                                                and a.depois ->> 'motivo' is distinct from 'silencio_manteve'), 0);
    -- P1 AGENDA: fim
    select coalesce(jsonb_agg(q.e order by q.ord), '[]'::jsonb) into v_acordes
      from (select jsonb_build_object('chave', 'agenda:' || a.id, 'assunto', 'cliente:' || a.service_order_id,
                                      'acao_id', a.id, 'os', a.service_order_id, 'perda_em', a.depois ->> 'perda_em',
                                      'texto', a.texto) as e,
                   row_number() over (order by (a.depois ->> 'perda_em')::date nulls last, a.criada_em, a.id) as ord
              from public.agenda_acoes a
             where a.tipo = 'cliente' and a.executada and a.contada_em is null
               and coalesce((a.depois ->> 'acorde')::boolean, false) and a.dia >= p_hoje - 1) q
     where q.ord <= v_cota;
  end if;

  insert into public.agenda_vigia_rodadas (rodou_em, p_hoje, p_agora, modo_proposta, modo_vigia, contagens, erros, duracao_ms,
                                           rotina, modo_equipe, modo_diaria)
  values (clock_timestamp(), p_hoje, p_agora, cf.modo_proposta, cf.modo_vigia,
          v_cont || jsonb_build_object('modo_cliente', cf.modo_cliente, 'tipos_ligados', to_jsonb(cf.cliente_tipos_ligados),
                                       'acordes', jsonb_array_length(v_acordes), 'falhas', v_falhas),
          least(v_erros, 32767), greatest(0, (extract(epoch from clock_timestamp() - v_t0) * 1000)::int),
          'cliente', cf.modo_equipe, cf.modo_diaria);

  return jsonb_build_object('rodou', true, 'modo', cf.modo_cliente, 'tipos_ligados', to_jsonb(cf.cliente_tipos_ligados),
                            'contagens', v_cont, 'erros', v_erros, 'falhas', v_falhas, 'acordes', v_acordes);
end;
$function$;

-- ── Os comentários das recriadas (o de antes + o que mudou; uma vez só) ──────────────────────────────────────────────────────────────
do $c$
declare
  c_l constant text := 'public._agenda_lote_cota(date)';
  c_v constant text := 'public.agenda_vigiar(date,timestamptz)';
  c_c constant text := 'public.agenda_cliente_vigiar(date,timestamptz)';
begin
  if coalesce(obj_description(to_regprocedure(c_l), 'pg_proc'), '') not like '%P1 AGENDA (RT-01%' then
    execute format('comment on function %s is %L', c_l, ltrim(coalesce(obj_description(to_regprocedure(c_l), 'pg_proc'), '')
      || ' P1 AGENDA (RT-01, 01/12/2026, 20270301120600): o acorde da ação equipe silencio_manteve (só com equipe_silencio_acao = ''manter'') não entra nos acordes contados hoje: o "Mantive o dia dele" das 9h não gasta a vaga da exceção do aviso do gestor.'));
  end if;
  if coalesce(obj_description(to_regprocedure(c_v), 'pg_proc'), '') not like '%P1 AGENDA (RT-01%' then
    execute format('comment on function %s is %L', c_v, ltrim(coalesce(obj_description(to_regprocedure(c_v), 'pg_proc'), '')
      || ' P1 AGENDA (RT-01, 01/12/2026, 20270301120600): o acorde da ação equipe silencio_manteve (só com equipe_silencio_acao = ''manter'') não gasta a cota acordes_dia_max: o acorde da vigia sai no mesmo dia; os outros acordes contados, como antes.'));
  end if;
  if coalesce(obj_description(to_regprocedure(c_c), 'pg_proc'), '') not like '%P1 AGENDA (RT-01%' then
    execute format('comment on function %s is %L', c_c, ltrim(coalesce(obj_description(to_regprocedure(c_c), 'pg_proc'), '')
      || ' P1 AGENDA (RT-01, 01/12/2026, 20270301120600): o acorde da ação equipe silencio_manteve (só com equipe_silencio_acao = ''manter'') não gasta a cota acordes_dia_max: o acorde da rodada do cliente sai no mesmo dia; os outros acordes contados, como antes.'));
  end if;
end
$c$;

insert into supabase_migrations.schema_migrations (version, name) values ('20270301120600','agenda_p1_cota_silencio');

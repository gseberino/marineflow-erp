-- Agenda de Produção — pacote 1 do assistente, NOVO-agenda-p1-20 (decisão do dono de 01/12/2026): o aviso de exceção do gestor (o aviso
-- urgente que sai fora do bloco, com o lote ligado; por exemplo o "Não mandei a ficha…" da 20270301120510) passa a contar também na cota
-- acordes_dia_max dos acordes da vigia, da rotina da equipe e da rodada do cliente — além da vaga do lote (_agenda_lote_cota), onde já contava.
--
-- Por quê:
--   · A cota do dia é uma só (acordes_dia_max, 1 em produção): no máximo 1 mensagem urgente por dia fora do bloco. _agenda_lote_cota (a vaga
--     da exceção do aviso do gestor) já descontava os acordes contados hoje E os avisos de exceção que entraram na fila hoje; os 3 contadores
--     dos acordes (agenda_vigiar, agenda_cliente_vigiar, agenda_rotina_rodar) só descontavam os acordes. Se a exceção saísse primeiro, um
--     acorde ainda saía depois, no mesmo dia: 2 urgentes. Achado da pc-8b (lote 3), só de leitura.
--   · O portão da voz única não segura o 2º: o aviso de exceção vai direto à fila (agenda_aviso_enfileirar, source agenda-dono), sem passar
--     por aviso_registrar; o portão só vê os acordes (voz_unica_regras.acordes_por_dia = 2 em produção, outra conta).
--   · Decisão do dono (01/12/2026): o aviso de exceção conta também nos 3.
--
-- O que muda: só as 3 funções, recriadas dos corpos em vigor em produção (pg_get_functiondef sem CR, lido em 01/12/2026: agenda_vigiar
-- bb40cbc6…, agenda_cliente_vigiar db35119e…, agenda_rotina_rodar 2eac014f…; os 2 primeiros são os da 20270301120600, o 3º o da
-- 20270301120310), cada uma com 1 bloco "-- P1 AGENDA: (P1-20, 01/12/2026) … -- P1 AGENDA: fim" logo depois da conta de hoje (o fim do
-- bloco RT-01/A2), SÓ ACRÉSCIMO (nenhuma linha "--antes:"): v_cota := greatest(v_cota - <os avisos de exceção na fila hoje>, 0), a
-- subconsulta de _agenda_lote_cota (agenda_dono_avisos, dia = hoje, fila_id não nulo, chave agenda-dono:excecao:%) MENOS o recusado
-- (estado 'recusada': a fila desistiu e agenda_aviso_conferir o marca sem apagar o fila_id; o dono não o recebeu e as ações dele voltam
-- ao fechamento: contá-lo deixaria o dia sem nenhum urgente; achado da revisão de 01/12/2026). Tirado o bloco, cada corpo
-- é o de antes, byte a byte, sem CR. Nada mais muda: o "Mantive o dia dele" continua fora da cota (e, na rotina, fora do corte: fora_da_cota);
-- a ordem e o corte (ord <= v_cota) como estão; o acorde cortado fica executado e por contar, e vai no fechamento, como o cortado de sempre.
-- Sem o lote ligado não existe chave agenda-dono:excecao: nada muda. _agenda_lote_cota não muda (já contava, em qualquer estado).
--
-- Nenhuma tabela, coluna, CHECK, índice, modo, teto, cron ou edge function; nenhuma mensagem nova; nada vai ao técnico.
-- Portas: create or replace não mexe na ACL nem no dono (as 3: security definer, voláteis, só service_role; o dono, postgres).
-- PROVA: supabase/tests/agenda_p1_excecao_conta.sql.
-- DESFAZER: reaplicar os 3 corpos e comentários de antes (D:/IA-HBR/Trabalho/rotina-do-time/aviso-conta/voltar.sql).
-- IDEMPOTENTE: create or replace; o comentário só ganha o trecho uma vez.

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
    -- P1 AGENDA: (P1-20, 01/12/2026) o aviso de exceção do gestor que já entrou na fila hoje (agenda_dono_avisos, chave agenda-dono:excecao,
    -- a conta de _agenda_lote_cota) também gasta a vaga do dia: depois dele, o acorde da vigia espera o fechamento. Menos o recusado (a fila
    -- desistiu: o dono não o recebeu, e as ações dele voltam ao fechamento). O "Mantive o dia dele" continua fora da conta; a ordem e o
    -- corte, como antes.
    v_cota := greatest(v_cota - (select count(*)::int from public.agenda_dono_avisos v
                                  where v.dia = p_hoje and v.fila_id is not null and v.dedupe_key like 'agenda-dono:excecao:%'
                                    and v.estado <> 'recusada'), 0);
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
    -- P1 AGENDA: (P1-20, 01/12/2026) o aviso de exceção do gestor que já entrou na fila hoje (agenda_dono_avisos, chave agenda-dono:excecao,
    -- a conta de _agenda_lote_cota) também gasta a vaga do dia: depois dele, o acorde da rodada do cliente espera o fechamento. Menos o recusado (a fila
    -- desistiu: o dono não o recebeu, e as ações dele voltam ao fechamento). O "Mantive o dia dele" continua fora da conta; a ordem e o
    -- corte, como antes.
    v_cota := greatest(v_cota - (select count(*)::int from public.agenda_dono_avisos v
                                  where v.dia = p_hoje and v.fila_id is not null and v.dedupe_key like 'agenda-dono:excecao:%'
                                    and v.estado <> 'recusada'), 0);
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

CREATE OR REPLACE FUNCTION public.agenda_rotina_rodar(p_hoje date, p_agora timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_variable
declare
  c_passos      constant text[] := array['ficha', 'confirmar', 'silencio', 'como_foi', 'sem_resposta',
                                         'acordes_da_equipe', 'diarias', 'resultado_pela_diaria', 'conclusao', 'entrega'];
  c_da_equipe   constant text[] := array['ficha', 'confirmar', 'silencio', 'como_foi', 'sem_resposta', 'acordes_da_equipe'];
  c_do_dia_util constant text[] := array['ficha', 'confirmar', 'silencio', 'como_foi'];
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
    raise exception 'Faltam o dia e a hora da rotina.' using errcode = '22023';
  end if;
  perform set_config('agenda.hoje', p_hoje::text, true);
  cf := public._agenda_cfg();
  -- A fila velha roda SEMPRE, em qualquer modo (até desligado): o que não saiu na janela, ou ficou na fila quando o dono
  -- desligou a equipe, não sai mais. Só mexe em linha source agenda-equipe; não grava a rodada.
  begin
    v_cont := jsonb_build_object('fila', public._agenda_rotina_fila(p_hoje, p_agora));
  exception when others then
    get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
    v_erros := v_erros + 1;
    v_falhas := v_falhas || jsonb_build_object('passo', 'fila', 'sqlstate', v_estado, 'erro', left(v_msg, 300));
    perform public.log_app_error('db', 'rotina da agenda, passo fila: ' || v_msg, 'agenda', 'rotina:fila', 'error',
                                 jsonb_build_object('passo', 'fila', 'sqlstate', v_estado, 'p_hoje', p_hoje, 'p_agora', p_agora));
  end;
  if cf.modo_equipe = 'desligado' and cf.modo_diaria = 'desligado' then
    return jsonb_build_object('rodou', false, 'modos', jsonb_build_object('equipe', cf.modo_equipe, 'diaria', cf.modo_diaria),
                              'acordes', '[]'::jsonb, 'fila', v_cont -> 'fila');
  end if;

  foreach v_passo in array c_passos loop
    continue when v_passo = any (c_da_equipe) and cf.modo_equipe = 'desligado';
    -- domingo: nada à equipe
    continue when v_passo = any (c_do_dia_util) and extract(isodow from p_hoje) = 7;
    continue when v_passo = 'diarias' and cf.modo_diaria = 'desligado';
    continue when v_passo = 'resultado_pela_diaria' and cf.modo_proposta <> 'ligado';
    continue when v_passo = 'conclusao' and (cf.modo_equipe <> 'ligado' or cf.modo_proposta = 'desligado');
    continue when v_passo = 'entrega' and cf.modo_vigia = 'desligado';
    begin
      execute format('select public.%I($1, $2)', '_agenda_rotina_' || v_passo) into v_r using p_hoje, p_agora;
      v_acordes := v_acordes || coalesce(v_r -> 'acordes', '[]'::jsonb);
      v_cont := v_cont || jsonb_build_object(v_passo, coalesce(v_r, '{}'::jsonb) - 'acordes');
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
      v_erros := v_erros + 1;
      v_falhas := v_falhas || jsonb_build_object('passo', v_passo, 'sqlstate', v_estado, 'erro', left(v_msg, 300));
      perform public.log_app_error('db', format('rotina da agenda, passo %s: %s', v_passo, v_msg), 'agenda', 'rotina:' || v_passo,
                                   'error', jsonb_build_object('passo', v_passo, 'sqlstate', v_estado, 'p_hoje', p_hoje,
                                                               'p_agora', p_agora));
    end;
  end loop;

  -- Os acordes: como os da vigia — só com a vigia ligada e a ação executada, na cota acordes_dia_max do dia.
  if cf.modo_vigia = 'ligado' and jsonb_array_length(v_acordes) > 0 then
    v_cota := greatest(cf.acordes_dia_max - (select count(*)::int from public.agenda_acoes a
    -- P1 AGENDA: (A2, 26/11/2026, conserto A) o acorde do silêncio que manteve o dia (a ação equipe silencio_manteve, que só nasce com
    -- agenda_config.equipe_silencio_acao = 'manter') não gasta a cota do dia: o acorde do "não vou" das 10h sai no mesmo dia
--antes:                                              where a.dia = p_hoje and a.contada_via = 'acorde'), 0);
                                              where a.dia = p_hoje and a.contada_via = 'acorde'
                                                and a.depois ->> 'motivo' is distinct from 'silencio_manteve'), 0);
    -- P1 AGENDA: fim
    -- P1 AGENDA: (P1-20, 01/12/2026) o aviso de exceção do gestor que já entrou na fila hoje (agenda_dono_avisos, chave agenda-dono:excecao,
    -- a conta de _agenda_lote_cota) também gasta a vaga do dia: depois dele, o acorde da rotina da equipe espera o fechamento. Menos o recusado (a fila
    -- desistiu: o dono não o recebeu, e as ações dele voltam ao fechamento). O "Mantive o dia dele" continua fora da conta; a ordem e o
    -- corte, como antes.
    v_cota := greatest(v_cota - (select count(*)::int from public.agenda_dono_avisos v
                                  where v.dia = p_hoje and v.fila_id is not null and v.dedupe_key like 'agenda-dono:excecao:%'
                                    and v.estado <> 'recusada'), 0);
    -- P1 AGENDA: fim
    -- P1 AGENDA: (A2, 26/11/2026, conserto A) e não é cortado por ela: um acorde que saiu antes das 9h não impede o "Mantive o dia dele"
    -- (a decisão do dono é avisá-lo). Os outros acordes, na cota de sempre e na ordem de sempre (a perda mais cedo primeiro); o do
    -- silêncio vem à frente. Continua: só com a vigia ligada e a ação executada.
--antes:    select coalesce(jsonb_agg(q.e order by q.ord), '[]'::jsonb) into v_acordes
--antes:      from (select e, row_number() over (order by (e ->> 'perda_em')::date nulls last, e ->> 'chave') as ord
--antes:              from jsonb_array_elements(v_acordes) e
--antes:             where exists (select 1 from public.agenda_acoes a where a.id = (e ->> 'acao_id')::uuid and a.executada)) q
--antes:     where q.ord <= v_cota;
    select coalesce(jsonb_agg(q.e order by q.fora_da_cota desc, q.ord), '[]'::jsonb) into v_acordes
      from (select e, x.fora_da_cota,
                   row_number() over (partition by x.fora_da_cota order by (e ->> 'perda_em')::date nulls last, e ->> 'chave') as ord
              from jsonb_array_elements(v_acordes) e
             cross join lateral (select exists (select 1 from public.agenda_acoes s
                                                 where s.id = (e ->> 'acao_id')::uuid and s.depois ->> 'motivo' = 'silencio_manteve')
                                        as fora_da_cota) x
             where exists (select 1 from public.agenda_acoes a where a.id = (e ->> 'acao_id')::uuid and a.executada)) q
     where q.ord <= v_cota or q.fora_da_cota;
    -- P1 AGENDA: fim
  else
    v_acordes := '[]'::jsonb;
  end if;

  insert into public.agenda_vigia_rodadas (rodou_em, p_hoje, p_agora, modo_proposta, modo_vigia, contagens, erros, duracao_ms,
                                           rotina, modo_equipe, modo_diaria)
  values (clock_timestamp(), p_hoje, p_agora, cf.modo_proposta, cf.modo_vigia,
          v_cont || jsonb_build_object('acordes', jsonb_array_length(v_acordes), 'falhas', v_falhas),
          least(v_erros, 32767), greatest(0, (extract(epoch from clock_timestamp() - v_t0) * 1000)::int),
          'rotina', cf.modo_equipe, cf.modo_diaria);

  return jsonb_build_object('rodou', true,
                            'modos', jsonb_build_object('proposta', cf.modo_proposta, 'vigia', cf.modo_vigia,
                                                        'equipe', cf.modo_equipe, 'diaria', cf.modo_diaria),
                            'contagens', v_cont, 'erros', v_erros, 'falhas', v_falhas, 'acordes', v_acordes);
end;
$function$;

-- ── Os comentários das recriadas (o de antes + o que mudou; uma vez só) ──────────────────────────────────────────────────────────────
do $c$
declare
  r record;
begin
  for r in select * from (values
      ('public.agenda_vigiar(date,timestamptz)', 'o acorde da vigia'),
      ('public.agenda_cliente_vigiar(date,timestamptz)', 'o acorde da rodada do cliente'),
      ('public.agenda_rotina_rodar(date,timestamptz)', 'o acorde da rotina da equipe')) x(f, quem)
  loop
    if coalesce(obj_description(to_regprocedure(r.f), 'pg_proc'), '') not like '%P1 AGENDA (P1-20%' then
      execute format('comment on function %s is %L', r.f, ltrim(coalesce(obj_description(to_regprocedure(r.f), 'pg_proc'), '')
        || format(' P1 AGENDA (P1-20, 01/12/2026, 20270301120700): o aviso de exceção do gestor que entrou na fila hoje (agenda_dono_avisos, chave agenda-dono:excecao; menos o recusado) também gasta a cota acordes_dia_max: depois dele, %s espera o fechamento.', r.quem)));
    end if;
  end loop;
end
$c$;

insert into supabase_migrations.schema_migrations (version, name) values ('20270301120700','agenda_p1_excecao_conta');

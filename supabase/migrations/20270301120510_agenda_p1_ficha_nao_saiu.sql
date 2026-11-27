-- Agenda de Produção — pacote 1 do assistente (27/11/2026): a ficha de amanhã que não saiu, parte 2 (o aviso ao dono). Achado NOVO-agenda-p1-18.
--
-- Por quê: quando a ficha do próximo dia útil (ou o "como foi" das 17:00 que a levava) nasce recusada pelo limite de mensagens do dia, pelo
--   horário de mandar ou por falta de telefone, ninguém avisa o dono. Na qui 26/11/2026 a ficha de sex 27/11 foi recusada por teto às 19:30
--   e nenhum aviso saiu: o técnico ficou sem a ficha e sem a via em PDF, e o dono só saberia perguntando *agenda equipe*. Só a ficha
--   segurada por veto tinha aviso ("Não mandei a ficha…"). A parte 1 (20270301120500, a conta) fechou a causa de 26/11; as rotas que ela não
--   fecha continuam podendo recusar a ficha (o plano de amanhã que nasce depois do "como foi", o "mande" tardio, os tiques perdidos).
--
-- O que muda: só 1 função, recriada do corpo em vigor (o da 20270126100000, igual ao de produção: md5 do corpo sem CR 6c309431…), mais 2
--   blocos "-- P1 AGENDA: (FICHA NÃO SAIU, 27/11/2026) … -- P1 AGENDA: fim", só de acréscimo (nenhuma linha de antes é trocada: tirados os
--   blocos, o corpo é o de antes, byte a byte, sem CR):
--   · _agenda_rotina_ficha: (1) as variáveis do aviso, depois das declarações de antes; (2) no fim do passo, depois do laço das fichas e
--     antes do retorno, com a equipe ligada de verdade: para cada pessoa que tem a ficha do próximo dia útil — ou o "como foi" que a
--     levava — recusada por motivo que não é o veto (esse já tem o aviso dele) nem o modo (foi o dono que desligou), que ainda tem plano
--     vivo nesse dia, que não recebeu a ficha desse dia por outra mensagem e que ainda não tem ação de ficha segurada para esse dia, grava
--     UMA ação no molde da ficha segurada (tipo equipe, origem vigia, executada; depois.motivo = ficha_segurada, depois.dia = o dia da
--     ficha, depois.mensagem = a mensagem recusada, depois.por = recusa_<motivo>: recusa_teto, recusa_janela, recusa_sem_telefone…) e liga
--     a mensagem recusada a ela (acao_id), como o ramo do veto faz. O texto ao dono, no molde que ele já conhece e sem "hoje" nem "amanhã"
--     (o aviso costuma ser lido no dia seguinte):
--       "Não mandei a ficha de sex 04/12 a Alex (OS-00000 Cliente): em qui 03/12 Alex já tinha as 2 mensagens do dia. Fale com Alex."
--       "…: Alex não tem telefone no cadastro. Fale com Alex."     "…: ela não saiu dentro do horário de mandar. Fale com Alex."
--       "…: o envio foi recusado. Fale com Alex." (qualquer outro motivo)
--     O número vem de agenda_config.equipe_proativas_dia_max; os dias, de _dia_curto. Sem OS para citar, o parêntese some.
--     Pega a recusa deste tique, a do "como foi" das 17:00 que levava a ficha e a da fila velha (a ficha que entrou na fila e não saiu até
--     o fim do horário: o tique seguinte a derruba por janela e este bloco, no mesmo tique, a conta).
--     O bloco inteiro roda dentro de begin … exception: uma falha do aviso vai para app_error_logs (context agenda, action
--     rotina:ficha:aviso) e NÃO desfaz as fichas registradas no mesmo tique nem derruba o passo.
--   Quem lê a ação já existe e não muda: _agenda_aviso_mudancas (a leva ao aviso do gestor) e _agenda_e_excecao (a trata como exceção
--   quando o dia da ficha é hoje ou o próximo dia útil). Nenhum dos dois lê depois.por (conferido em produção em 27/11/2026).
--
-- Nada mais muda: nenhuma tabela, coluna, CHECK, índice, modo, teto, hora, cron ou edge function; nada vai ao técnico (o bloco não registra
--   mensagem, não toca a fila do WhatsApp nem os avisos ao dono: só insere em agenda_acoes e grava o acao_id da mensagem recusada); a ficha
--   recusada não é reenviada; o retorno do passo é o de antes; a ficha segurada por veto, a recusa por modo e a equipe em teste ficam como
--   estavam. _agenda_equipe_previstas_hoje (a parte 1), _agenda_rotina_como_foi, agenda_equipe_semana, o teto e as duas travas não mudam.
-- Portas: create or replace não mexe na ACL nem no dono (volátil, invoker, search_path = public, ninguém de fora executa). A volatilidade e
--   o search_path vêm do texto da função e são os de antes.
-- LIGAR: nada a ligar. Vale ao aplicar, com a equipe ligada (modo_equipe = ligado); com a equipe em teste (sombra), nada.
-- DESFAZER: D:/IA-HBR/Trabalho/rotina-do-time/publicar-aviso/voltar.sql (o corpo e o comentário de antes, byte a byte). Não há chave nem
--   dado a reverter: as ações já gravadas ficam como histórico. Não mexe em supabase_migrations.schema_migrations (registrar a volta no
--   repositório).
-- IDEMPOTENTE: create or replace; o comentário só ganha o trecho uma vez; uma ação por pessoa e dia (o tique seguinte não cria a 2ª).
-- LIMITE:
--   · QUANDO o aviso chega ao dono (provado na bancada, caso N7 de supabase/tests/agenda_p1_ficha_nao_saiu.sql, com o aviso do gestor como
--     em produção em 27/11/2026: o lote ligado, 1 exceção por dia, a janela 09:30–19:30 e a pausa do fechamento 17:25–18:00). A ação nasce
--     no tique da hora da ficha (equipe_hora_ficha), nunca antes, e vai pelo aviso do gestor, como exceção ("Agenda — o que eu mudei
--     sozinho:", a linha "• Não mandei a ficha…" e "*agenda plano* mostra tudo."):
--       - com a ficha às 17:45: no tique das 17:45 o aviso espera o fechamento (a pausa) e sai no tique das 18:00 do mesmo dia;
--       - com a ficha às 19:30: quando a ação nasce a janela do aviso já fechou (gestor_aviso_fim 19:30); sai no primeiro tique da janela
--         do dia seguinte, às 09:30, com o serviço já começado.
--     ISSO SÓ VALE COM A COTA DE EXCEÇÃO DO DIA LIVRE. A cota é de 1 por dia (acordes_dia_max) e qualquer acorde do dia a gasta, inclusive
--     o "Mantive o dia dele" das 09:00 (achado NOVO-agenda-p1-19: _agenda_lote_cota não o exclui). Com a cota gasta o aviso NÃO sai
--     (motivo cota), nem às 18:00 nem às 09:30 do dia seguinte se o técnico ficar calado de novo, e a ação só é contada no bloco do
--     fechamento das 17:30 do próprio dia do serviço: como a linha "Mudou: Não mandei a ficha…" quando o bloco cabe sem resumir, ou dentro
--     de "Mudou: mudei 1 coisa (*o que mudou*)." quando ele é resumido. No dia em que o técnico não responde de manhã (até 27/11/2026,
--     todos) é esse o caminho. Mudar isso é a decisão do dono registrada no p1-19, da frente da agenda; esta migration não mexe na cota.
--   · o "como foi" das 17:00 que levava a ficha e nasceu recusado só vira aviso na hora da ficha (45 min depois, com a ficha às 17:45).
--   · se nenhum tique da rotina rodar entre a hora da ficha e a meia-noite, o aviso desse dia não nasce (o passo olha o próximo dia útil).
--   · a ficha recusada continua sem nova tentativa: o aviso serve para o dono falar com a pessoa.
--   · pessoa na rotina sem telefone vira um aviso por dia útil com plano, na mesma cota (em 27/11/2026: 1 pessoa na rotina, com telefone).
--   · uma falha no meio do bloco desfaz os avisos daquele tique (todos); eles são tentados de novo no tique seguinte.

CREATE OR REPLACE FUNCTION public._agenda_rotina_ficha(p_hoje date, p_agora timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  cf      public.agenda_config := public._agenda_cfg();
  v_local timestamp := p_agora at time zone 'America/Sao_Paulo';
  v_modo  text := public._agenda_modo_da_equipe();
  v_d     date;
  v_p     uuid;
  v_f     jsonb;
  v_r     jsonb;
  v_cont  jsonb := '{}'::jsonb;
  -- FASE 7: (7a P11) a ficha de um dia pela estimativa, na janela de veto
  v_f11_q   public.agenda_perguntas%rowtype;
  v_f11_m   uuid;
  v_f11_a   uuid;
  v_f11_os  uuid[];
  v_f11_cli text;
  v_f11_nom text;
  v_f72_fecha boolean := false;  -- (7a correção 2) a pergunta da ficha fecha depois do registro, com o que houve
  -- FICHA PAGA: (18/11/2026) as OS pagas por inteiro da pessoa no dia (_agenda_ficha_os_pagas)
  v_fp_os   uuid[];
  -- FICHA PAGA: fim
  -- FICHA PAGA B: (18/11/2026) as OS concluídas, faturadas ou canceladas da pessoa no dia, todas as OS do dia e o porquê
  v_fc_os   uuid[];
  v_fb_os   uuid[];
  v_fb_cli  text;
  v_fb_txt  text;
  -- FICHA PAGA B: fim
  -- FASE 7: fim
  -- FASE 7f: (7f P5) o previsto e a mudança junto da ficha
  v_7f_s    jsonb;
  v_7f_prev boolean;
  v_7f_mud  boolean;
  v_7f_txt  text;
  v_7f_dias date[];
  -- FASE 7f: fim
  -- P1 AGENDA: (FICHA NÃO SAIU, 27/11/2026) o aviso ao dono da ficha do próximo dia útil que não saiu (o bloco fica no fim do passo)
  v_ns     record;
  v_ns_os  uuid[];
  v_ns_nom text;
  v_ns_qtd text;
  v_ns_a   uuid;
  v_ns_est text;
  v_ns_msg text;
  -- P1 AGENDA: fim
begin
  if v_local::time < cf.equipe_hora_ficha or not public.agenda_dia_util(p_hoje) then
    return jsonb_build_object('fichas', 0);
  end if;
  v_d := public.agenda_somar_du(p_hoje, 1);
  for v_p in select x from public._agenda_contatos_com_plano(v_d) x loop
    continue when exists (select 1 from public.agenda_equipe_mensagens m
                           where m.payee_id = v_p and m.modo = v_modo
                             and ((m.tipo = 'ficha' and m.dia = v_d) or (m.tipo = 'como_foi' and m.leva_ficha_de = v_d)));
    -- FASE 7f: (7f P5, §5.5 (1), AG7-23 "Sim, só vira dia dele com o sim") quem tem o convite de amanhã enviado e ainda sem o SIM não recebe a ficha:
    -- o dia ainda não é dele. Só com o convite ligado de verdade (com o freio, o de antes: a ficha sai).
    continue when public._agenda_fala_modo('convite') = 'ligado'
                  and exists (select 1 from public.agenda_equipe_mensagens m
                               where m.payee_id = v_p and m.tipo = 'convite' and m.dia = v_d and m.modo = 'ligado'
                                 and m.estado in ('enfileirada', 'sem_resposta', 'respondida')
                                 and m.leitura ->> 'convite' is distinct from 'sim');
    -- FASE 7f: fim
    v_f := public.agenda_equipe_ficha(v_p, v_d, p_hoje);
    continue when not coalesce((v_f ->> 'tem_plano')::boolean, false);
    -- FASE 7: (7a P11, spec §3.2 "Equipe" e §5.11; AG7-15) nas primeiras ficha_veto_dias a partir do ligar do gestor, a ficha de
    -- um dia marcado pela estimativa (a alocação da pessoa no dia com duracao_fonte orcamento) só sai com a pergunta
    -- ficha_estimativa daquele dia mostrada ao dono e não segurada (_agenda_ficha_liberada). Senão ela fica registrada como
    -- recusada (veto): nada vai à fila nem conta no teto da pessoa. Se o dono não soube (não viu a pergunta a tempo, ou ela nem
    -- nasceu), o que mudou conta para ele (a ação equipe da vigia: o fechamento e o *o que mudou* do dia seguinte). A pergunta do
    -- dia fecha aqui: a hora da ficha chegou. Só com a mensagem de verdade (em teste nada sai de todo jeito).
    if v_modo = 'ligado' then
      v_f11_q := null;
      select q.* into v_f11_q from public.agenda_perguntas q
       where q.chave = format('ficha_estimativa:%s:%s', v_p, v_d) and q.modo = 'ligado'
       order by q.criada_em desc, q.id desc limit 1;
      if not public._agenda_ficha_liberada(v_p, v_d, p_agora) then
        insert into public.agenda_equipe_mensagens (payee_id, dia, tipo, modo, texto, enviar_em, estado, recusa_motivo, dedupe_key,
                                                    criada_em)
        values (v_p, v_d, 'ficha', 'ligado', left(v_f ->> 'texto_ficha', 600), p_agora, 'recusada', 'veto',
                format('agenda-equipe:ficha:%s:%s', v_p, v_d), p_agora)
        returning id into v_f11_m;
        -- FICHA PAGA: (18/11/2026) a ficha presa por OS paga por inteiro diz o porquê ao dono (por = paga)
        v_fp_os := public._agenda_ficha_os_pagas(v_p, v_d);
        -- FICHA PAGA: fim
        -- FICHA PAGA B: (18/11/2026) as OS concluídas, faturadas ou canceladas (qualquer alocação) e TODAS as OS da pessoa no dia, para o aviso
        v_fc_os := public._agenda_ficha_os_concluidas(v_p, v_d);
        v_fb_os := array(select a.service_order_id from public.agenda_alocacoes a
                          where a.payee_id = v_p and a.dia = v_d and a.estado in ('publicada', 'fixada') and a.tipo <> 'reserva'
                          group by a.service_order_id order by min(lower(a.periodo)), a.service_order_id);
        v_fb_cli := public._agenda_lista(array(
                      select concat_ws(' ', so.service_order_number, public._agenda_nome_curto(cl.name))
                        from unnest(v_fb_os) with ordinality u(os, o)
                        join public.service_orders so on so.id = u.os left join public.clients cl on cl.id = so.client_id
                       order by u.o), null);
        -- "concluída", "faturada", "cancelada" (ou os que houver, por " ou "), no plural com mais de uma
        v_fb_txt := public._agenda_ficha_os_concluidas_texto(v_fc_os);
        -- FICHA PAGA B: fim
        if v_f11_q.id is null or v_f11_q.opcao_escolhida is distinct from 2 then
          v_f11_os := array(select a.service_order_id from public.agenda_alocacoes a
                             where a.payee_id = v_p and a.dia = v_d and a.estado in ('publicada', 'fixada') and a.tipo <> 'reserva'
                               and a.duracao_fonte = 'orcamento'
                             group by a.service_order_id order by min(lower(a.periodo)), a.service_order_id);
          v_f11_cli := public._agenda_lista(array(
                         select coalesce(public._agenda_nome_curto(cl.name), so.service_order_number)
                           from unnest(v_f11_os) with ordinality u(os, o)
                           join public.service_orders so on so.id = u.os left join public.clients cl on cl.id = so.client_id
                          order by u.o), null);
          v_f11_nom := (select public._agenda_nome_curto(py.name) from public.payees py where py.id = v_p);
          -- FICHA PAGA B: (18/11/2026) OS concluída, faturada ou cancelada: a ficha nunca sai ("Não mandei a ficha de qui 05/11 a Roberto (OS-00074
          -- Lenine): a OS já está concluída. Fale com Roberto.", por concluida). E a OS paga (o porquê da F2) com o dia misto: TODAS as OS do
          -- dia no parêntese e a paga nomeada no porquê. O ramo da OS paga da F2, logo abaixo, fica sem uso (mantido para a cópia sem os
          -- blocos B ser a da F2).
          if cardinality(v_fc_os) > 0 then
            insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
            values (clock_timestamp(), p_hoje, true, 'vigia', 'equipe', v_fb_os[1], v_fb_os, v_p,
                    jsonb_build_object('motivo', 'ficha_segurada', 'dia', v_d, 'mensagem', v_f11_m, 'pergunta', v_f11_q.id, 'por', 'concluida'),
                    left(format('Não mandei a ficha de %s a %s (%s): %s. Fale com %s.',
                                public._dia_curto(v_d), v_f11_nom, v_fb_cli,
                                -- todas as OS do dia concluídas: "a OS" / "as OS"; o dia misto nomeia as concluídas ("a OS-00074 já está …")
                                case when cardinality(v_fb_os) <= cardinality(v_fc_os)
                                       then case when cardinality(v_fc_os) = 1 then 'a OS já está ' else 'as OS já estão ' end || v_fb_txt
                                     else case when cardinality(v_fc_os) = 1 then 'a ' else 'as ' end
                                          || public._agenda_lista(array(select so.service_order_number from unnest(v_fc_os) with ordinality u(os, o)
                                                                         join public.service_orders so on so.id = u.os order by u.o), null)
                                          || case when cardinality(v_fc_os) = 1 then ' já está ' else ' já estão ' end || v_fb_txt end,
                                v_f11_nom), 400))
            returning id into v_f11_a;
          elsif cardinality(v_fp_os) > 0 and not (v_f11_q.id is null and not public._agenda_equipe_tem_telefone(v_p)) then
            insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
            values (clock_timestamp(), p_hoje, true, 'vigia', 'equipe', v_fb_os[1], v_fb_os, v_p,
                    jsonb_build_object('motivo', 'ficha_segurada', 'dia', v_d, 'mensagem', v_f11_m, 'pergunta', v_f11_q.id,
                                       'por', case when v_f11_q.id is null then 'paga_sem_pergunta'
                                                   when coalesce(v_f11_q.mostrada_vezes, 0) = 0 then 'paga_nao_vista'
                                                   else 'paga' end),
                    left(format('Não mandei a ficha de %s a %s (%s): %s %s. Fale com %s.',
                                public._dia_curto(v_d), v_f11_nom, v_fb_cli,
                                -- todas as OS do dia pagas: o texto da F2; o dia misto nomeia as pagas ("a OS-00129 já está paga por inteiro")
                                case when cardinality(v_fb_os) <= cardinality(v_fp_os)
                                       then case when cardinality(v_fp_os) = 1 then 'a OS já está paga por inteiro' else 'as OS já estão pagas por inteiro' end
                                     else case when cardinality(v_fp_os) = 1 then 'a ' else 'as ' end
                                          || public._agenda_lista(array(select so.service_order_number from unnest(v_fp_os) with ordinality u(os, o)
                                                                         join public.service_orders so on so.id = u.os order by u.o), null)
                                          || case when cardinality(v_fp_os) = 1 then ' já está paga por inteiro' else ' já estão pagas por inteiro' end end,
                                case when v_f11_q.id is null
                                       then 'e não consegui te perguntar antes das ' || to_char(cf.equipe_hora_ficha, 'HH24:MI')
                                     when coalesce(v_f11_q.mostrada_vezes, 0) = 0 then 'e você não viu a pergunta'
                                     else 'e você não disse *mande*' end,
                                v_f11_nom), 400))
            returning id into v_f11_a;
          else
          -- FICHA PAGA B: fim
          -- FICHA PAGA: (18/11/2026) a ficha presa por OS paga por inteiro: o porquê é esse ("Não mandei a ficha de qua 18/11 a Alex
          -- (OS-00129 Fulano): a OS já está paga por inteiro e <porquê>. Fale com Alex."), dito pelo que houve com a pergunta: sem pergunta,
          -- "e não consegui te perguntar antes das 19:30" (por paga_sem_pergunta); não mostrada, "e você não viu a pergunta" (paga_nao_vista);
          -- mostrada e sem resposta, "e você não disse *mande*" (paga). O texto é o do insert: a ação não muda depois de gravada (o gatilho
          -- _agenda_acoes_so_desfaz). Sem telefone, o de antes (ela não sairia de todo jeito).
          if cardinality(v_fp_os) > 0 and not (v_f11_q.id is null and not public._agenda_equipe_tem_telefone(v_p)) then
            insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
            values (clock_timestamp(), p_hoje, true, 'vigia', 'equipe', v_f11_os[1], v_f11_os, v_p,
                    jsonb_build_object('motivo', 'ficha_segurada', 'dia', v_d, 'mensagem', v_f11_m, 'pergunta', v_f11_q.id,
                                       'por', case when v_f11_q.id is null then 'paga_sem_pergunta'
                                                   when coalesce(v_f11_q.mostrada_vezes, 0) = 0 then 'paga_nao_vista'
                                                   else 'paga' end),
                    left(format('Não mandei a ficha de %s a %s (%s): %s %s. Fale com %s.',
                                public._dia_curto(v_d), v_f11_nom,
                                public._agenda_lista(array(
                                  select concat_ws(' ', so.service_order_number, public._agenda_nome_curto(cl.name))
                                    from unnest(v_fp_os) with ordinality u(os, o)
                                    join public.service_orders so on so.id = u.os left join public.clients cl on cl.id = so.client_id
                                   order by u.o), null),
                                case when cardinality(v_fp_os) = 1 then 'a OS já está paga por inteiro'
                                     else 'as OS já estão pagas por inteiro' end,
                                case when v_f11_q.id is null
                                       then 'e não consegui te perguntar antes das ' || to_char(cf.equipe_hora_ficha, 'HH24:MI')
                                     when coalesce(v_f11_q.mostrada_vezes, 0) = 0 then 'e você não viu a pergunta'
                                     else 'e você não disse *mande*' end,
                                v_f11_nom), 400))
            returning id into v_f11_a;
          else
          -- FICHA PAGA: fim
          insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
          values (clock_timestamp(), p_hoje, true, 'vigia', 'equipe', v_f11_os[1], v_f11_os, v_p,
                  jsonb_build_object('motivo', 'ficha_segurada', 'dia', v_d, 'mensagem', v_f11_m, 'pergunta', v_f11_q.id,
                                     -- (7a correção 2) quem não tem telefone não ganha a pergunta: o porquê é esse
                                     'por', case when v_f11_q.id is null and not public._agenda_equipe_tem_telefone(v_p) then 'sem_telefone'
                                                 when v_f11_q.id is null then 'sem_pergunta' else 'nao_vista' end),
                  left(format('Não mandei a ficha de %s a %s (%s): o dia é pela minha estimativa e %s. Fale com %s.',
                              public._dia_curto(v_d), v_f11_nom, v_f11_cli,
                              -- (7a correção 2) sem telefone no cadastro: o gestor não pergunta a ficha (ela não sairia), e o
                              -- dono fica sabendo que tem de avisar de boca
                              case when v_f11_q.id is null and not public._agenda_equipe_tem_telefone(v_p)
                                     then format('%s não tem telefone no cadastro', v_f11_nom)
                                   when v_f11_q.id is null then 'não consegui te perguntar antes'
                                   else 'você não viu a pergunta antes das ' || to_char(cf.equipe_hora_ficha, 'HH24:MI') end,
                              v_f11_nom), 400))
          returning id into v_f11_a;
          -- FICHA PAGA: (fecha o "se a OS está paga")
          end if;
          -- FICHA PAGA: fim
          -- FICHA PAGA B: (fecha o "se a OS está encerrada ou paga")
          end if;
          -- FICHA PAGA B: fim
          update public.agenda_equipe_mensagens set acao_id = v_f11_a where id = v_f11_m;
        end if;
        -- FICHA PAGA B: (18/11/2026) a pergunta aberta de quem tem OS concluída, faturada ou cancelada fecha com o motivo dela
        if cardinality(v_fc_os) > 0 then
          update public.agenda_perguntas
             set estado = 'resolvida', resolvida_motivo = 'a OS já estava concluída, faturada ou cancelada: a ficha não saiu'
           where chave = format('ficha_estimativa:%s:%s', v_p, v_d) and modo = 'ligado' and estado = 'aberta';
        end if;
        -- FICHA PAGA B: fim
        -- FICHA PAGA: (18/11/2026) a pergunta da OS paga fecha com o motivo dela (o update de baixo não acha mais a aberta)
        if cardinality(v_fp_os) > 0 then
          update public.agenda_perguntas
             set estado = 'resolvida',
                 resolvida_motivo = case when coalesce(v_f11_q.mostrada_vezes, 0) = 0
                                         then 'a OS estava paga por inteiro e você não viu a pergunta: a ficha não saiu'
                                         else 'a OS estava paga por inteiro e você não disse mande: a ficha não saiu' end
           where chave = format('ficha_estimativa:%s:%s', v_p, v_d) and modo = 'ligado' and estado = 'aberta';
        end if;
        -- FICHA PAGA: fim
        update public.agenda_perguntas
           set estado = 'resolvida', resolvida_motivo = 'na hora da ficha você não tinha visto a pergunta: a ficha não saiu'
         where chave = format('ficha_estimativa:%s:%s', v_p, v_d) and modo = 'ligado' and estado = 'aberta';
        v_cont := v_cont || jsonb_build_object('recusada', coalesce((v_cont ->> 'recusada')::int, 0) + 1);
        continue;
      end if;
      -- (7a correção 2) a pergunta fecha logo abaixo, depois do registro: antes ela fechava aqui "ela foi como eu disse" e o
      -- registro recusava em seguida (sem telefone, teto, janela) — o dono lia que a ficha tinha ido
      v_f72_fecha := true;
    end if;
    -- FASE 7: fim
    -- FASE 7f: (7f P5, §5.5 (2) e (3), §6.4, R8.5-17) com o previsto ligado de verdade (o freio = teste) e a equipe ligada, a ficha leva o que a
    -- semana da pessoa tem a dizer, numa mensagem só: a mudança dos dias que ela já ouviu ("Na semana: sai …; entra …") e, na quinta, o previsto da
    -- semana que vem. A ficha grava em dias o que a pessoa passa a ter ouvido. Sem nada a dizer, ou passando de 600 letras, a ficha de antes (e os
    -- passos previsto e mudancas_equipe da rodada comunicar mandam o que ficou de fora, sozinho). Fora disso, byte a byte a de antes.
    v_7f_txt := null;
    v_7f_dias := null;
    if v_modo = 'ligado' and public._agenda_fala_modo('previsto') = 'ligado' then
      v_7f_s := public._agenda_equipe_semana_da_pessoa(v_p, p_hoje, p_agora);
      v_7f_prev := jsonb_array_length(coalesce(v_7f_s -> 'previsto', '[]'::jsonb)) > 0
                   and not exists (select 1 from public.agenda_equipe_mensagens m
                                    where m.payee_id = v_p and m.tipo = 'previsto' and m.dia = (v_7f_s ->> 'seg')::date and m.modo = 'ligado');
      v_7f_mud := jsonb_typeof(v_7f_s -> 'mudanca') = 'object'
                  and not exists (select 1 from public.agenda_equipe_mensagens m
                                   where m.dedupe_key = format('agenda-equipe:mudanca:%s:%s:19h', v_p, p_hoje));
      if v_7f_prev or v_7f_mud then
        v_7f_txt := case when v_7f_mud then v_7f_s ->> 'texto_mudanca_junto' else '' end
                    || case when v_7f_prev then v_7f_s ->> 'texto_previsto_junto' else '' end;
        v_7f_dias := array(select x::date from jsonb_array_elements_text(v_7f_s -> case when v_7f_prev and v_7f_mud then 'estado_ambos'
                                                                                   when v_7f_prev then 'estado_previsto'
                                                                                   else 'estado_mudanca' end) x order by 1);
        if char_length(coalesce(v_f ->> 'texto_ficha', '')) + char_length(v_7f_txt) > 600 then
          v_7f_txt := null;
          v_7f_dias := null;
        end if;
      end if;
    end if;
    if v_7f_txt is not null then
      v_r := public._agenda_equipe_registrar(v_p, v_d, 'ficha', (v_f ->> 'texto_ficha') || v_7f_txt, p_agora, null, null, v_7f_dias);
    else
    -- FASE 7f: fim
    v_r := public._agenda_equipe_registrar(v_p, v_d, 'ficha', v_f ->> 'texto_ficha', p_agora);
    -- FASE 7f: (7f P5) o fim do if de cima
    end if;
    -- FASE 7f: fim
    -- FASE 7: (7a correção 2, a ficha prometida a quem não tem telefone) a pergunta da ficha liberada fecha com o que aconteceu
    -- no registro: enfileirada = "ela foi como eu disse"; recusada (o teto, a janela, o telefone que sumiu) = o porquê
    if v_f72_fecha then
      update public.agenda_perguntas
         set estado = 'resolvida',
             resolvida_motivo = case when v_r ->> 'estado' = 'recusada'
                                     then format('na hora da ficha você não a segurou, mas ela não saiu (%s)',
                                                 case v_r ->> 'motivo' when 'sem_telefone' then 'sem telefone no cadastro'
                                                                       when 'teto' then 'o limite de mensagens do dia'
                                                                       when 'janela' then 'fora do horário de mandar'
                                                                       when 'parou' then 'a pessoa não recebe mais a rotina'
                                                                       else coalesce(v_r ->> 'motivo', 'recusada') end)
                                     else 'na hora da ficha você não a segurou: ela foi como eu disse' end
       where chave = format('ficha_estimativa:%s:%s', v_p, v_d) and modo = 'ligado' and estado = 'aberta';
      v_f72_fecha := false;
    end if;
    -- FASE 7: fim
    v_cont := v_cont || jsonb_build_object(coalesce(v_r ->> 'estado', 'nada'),
                                           coalesce((v_cont ->> coalesce(v_r ->> 'estado', 'nada'))::int, 0) + 1);
  end loop;
  -- P1 AGENDA: (FICHA NÃO SAIU, 27/11/2026) o dono fica sabendo quando a ficha de v_d (o próximo dia útil) não sai. A ficha de v_d — ou o
  -- "como foi" que a levava (leva_ficha_de) — recusada por motivo que não é o veto (esse tem o aviso dele, no laço de cima) nem o modo (foi
  -- o dono que desligou), de quem ainda tem plano vivo em v_d, não recebeu a ficha desse dia por outra mensagem e ainda não tem ação de
  -- ficha segurada para esse dia, vira UMA ação equipe da vigia no molde da ficha segurada do ramo do veto (depois.motivo ficha_segurada: o
  -- aviso do gestor e a exceção já a leem), com o porquê em depois.por = recusa_<motivo> (o prefixo separa do sem_telefone que o veto
  -- grava com outro sentido) e a mensagem recusada ligada a ela (acao_id). Uma por pessoa e dia. Pega a recusa deste tique (o limite do
  -- dia, o horário, o telefone), a do "como foi" que levava a ficha e a da fila velha (janela). O texto não diz o dia pelo relógio de quem
  -- lê: o aviso costuma ser lido no dia seguinte, então os dois dias vão por extenso. O número de mensagens vem da configuração. Só com a
  -- mensagem de verdade (em teste, nada). Nada vai ao técnico e a ficha não é reenviada; o retorno do passo é o de antes. Tudo dentro de
  -- begin … exception: a falha do aviso é registrada e nunca desfaz as fichas deste tique nem derruba o passo.
  if v_modo = 'ligado' then
    begin
      v_ns_qtd := public._agenda_plural(cf.equipe_proativas_dia_max, 'mensagem', 'mensagens');
      for v_ns in
        select distinct on (m.payee_id) m.id, m.payee_id, m.recusa_motivo
          from public.agenda_equipe_mensagens m
         where m.modo = 'ligado' and m.estado = 'recusada' and m.recusa_motivo not in ('veto', 'modo')
           and ((m.tipo = 'ficha' and m.dia = v_d) or (m.tipo = 'como_foi' and m.leva_ficha_de = v_d))
           and exists (select 1 from public.agenda_alocacoes a
                        where a.payee_id = m.payee_id and a.dia = v_d and a.estado in ('publicada', 'fixada') and a.tipo <> 'reserva')
           and not exists (select 1 from public.agenda_equipe_mensagens x
                            where x.payee_id = m.payee_id and x.modo = 'ligado' and x.estado <> 'recusada'
                              and ((x.tipo = 'ficha' and x.dia = v_d) or (x.tipo = 'como_foi' and x.leva_ficha_de = v_d)))
           and not exists (select 1 from public.agenda_acoes a
                            where a.tipo = 'equipe' and a.payee_id = m.payee_id and a.depois ->> 'motivo' = 'ficha_segurada'
                              and a.depois ->> 'dia' = to_char(v_d, 'YYYY-MM-DD'))
         order by m.payee_id, m.criada_em, m.id
      loop
        v_ns_os := array(select a.service_order_id from public.agenda_alocacoes a
                          where a.payee_id = v_ns.payee_id and a.dia = v_d and a.estado in ('publicada', 'fixada') and a.tipo <> 'reserva'
                          group by a.service_order_id order by min(lower(a.periodo)), a.service_order_id);
        v_ns_nom := (select public._agenda_nome_curto(py.name) from public.payees py where py.id = v_ns.payee_id);
        insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
        values (clock_timestamp(), p_hoje, true, 'vigia', 'equipe', v_ns_os[1], v_ns_os, v_ns.payee_id,
                jsonb_build_object('motivo', 'ficha_segurada', 'dia', v_d, 'mensagem', v_ns.id, 'por', 'recusa_' || v_ns.recusa_motivo),
                left(format('Não mandei a ficha de %s a %s%s: %s. Fale com %s.',
                            public._dia_curto(v_d), v_ns_nom,
                            -- as OS do dia no parêntese; sem nenhuma para citar, o parêntese some
                            coalesce(' (' || nullif(public._agenda_lista(array(
                                                      select concat_ws(' ', so.service_order_number, public._agenda_nome_curto(cl.name))
                                                        from unnest(v_ns_os) with ordinality u(os, o)
                                                        join public.service_orders so on so.id = u.os left join public.clients cl on cl.id = so.client_id
                                                       order by u.o), null), '') || ')', ''),
                            case v_ns.recusa_motivo
                              -- "em qui 03/12 Alex já tinha as 2 mensagens do dia" (com o limite em uma: "a 1 mensagem do dia")
                              when 'teto' then format('em %s %s já tinha %s %s do dia', public._dia_curto(p_hoje), v_ns_nom,
                                                      case when v_ns_qtd like '% mensagens' then 'as' else 'a' end, v_ns_qtd)
                              when 'sem_telefone' then format('%s não tem telefone no cadastro', v_ns_nom)
                              when 'janela' then 'ela não saiu dentro do horário de mandar'
                              else 'o envio foi recusado' end,
                            v_ns_nom), 400))
        returning id into v_ns_a;
        update public.agenda_equipe_mensagens set acao_id = v_ns_a where id = v_ns.id;
      end loop;
    exception when others then
      get stacked diagnostics v_ns_est = returned_sqlstate, v_ns_msg = message_text;
      perform public.log_app_error('db', 'rotina da agenda, passo ficha, aviso da ficha que não saiu: ' || v_ns_msg, 'agenda',
                                   'rotina:ficha:aviso', 'error',
                                   jsonb_build_object('passo', 'ficha', 'sqlstate', v_ns_est, 'p_hoje', p_hoje, 'p_agora', p_agora));
    end;
  end if;
  -- P1 AGENDA: fim
  return jsonb_build_object('dia', v_d, 'por_estado', v_cont);
end;
$function$;

-- ── O comentário da recriada (o de antes + o que mudou; uma vez só, no fim) ───────────────────────────────────────────────────────────
do $c$
declare
  c_f constant text := 'public._agenda_rotina_ficha(date,timestamptz)';
begin
  if coalesce(obj_description(to_regprocedure(c_f), 'pg_proc'), '') not like '%P1 AGENDA (FICHA NÃO SAIU, 27/11/2026%' then
    execute format('comment on function %s is %L', c_f, ltrim(coalesce(obj_description(to_regprocedure(c_f), 'pg_proc'), '')
      || ' P1 AGENDA (FICHA NÃO SAIU, 27/11/2026, 20270301120510): no fim do passo, com a equipe ligada de verdade, a ficha do próximo dia útil (ou o "como foi" que a levava) recusada por motivo que não é o veto nem o modo, de quem ainda tem plano nesse dia, não recebeu a ficha por outra mensagem e ainda não tem ação de ficha segurada do dia, vira UMA ação equipe da vigia com depois.motivo ficha_segurada e depois.por = recusa_<motivo> (recusa_teto, recusa_janela, recusa_sem_telefone), e a mensagem recusada ganha o acao_id: "Não mandei a ficha de sex 04/12 a Alex (OS-00000 Cliente): em qui 03/12 Alex já tinha as 2 mensagens do dia. Fale com Alex." (ou "Alex não tem telefone no cadastro"; "ela não saiu dentro do horário de mandar"; "o envio foi recusado"). Uma por pessoa e dia. Nada vai ao técnico e a ficha não é reenviada. A falha do aviso vai para app_error_logs (rotina:ficha:aviso) e não desfaz o passo. O dono recebe pelo aviso do gestor, como exceção, na cota de exceção do dia.'));
  end if;
end
$c$;

insert into supabase_migrations.schema_migrations (version, name) values ('20270301120510','agenda_p1_ficha_nao_saiu');

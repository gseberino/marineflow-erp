-- Agenda de Produção — pacote 1 do assistente, AS-01 (decisão do dono de 01/12/2026, AS-01 = A; achado NOVO-agenda-p1-11): o bloco da mensagem
-- ao cliente na manhã das 07:30 não pergunta mais "Mando?".
--
-- Por quê: a linha "Rodrigo: a véspera com a pergunta do acesso (qua 25/11). Mando? (vence 19h)" convidava o dono a responder "sim"; com um
-- cartão do assistente esperando, o "sim" aprova o cartão, não o envio ao cliente (o furo do ponto 4 da crítica de risco do pacote 1). A
-- palavra que manda já está no rodapé (*manda cliente <nome>*).
-- A escolha do dono, palavra por palavra: «tirar o "Mando?" e trocar o título por "Mensagem ao cliente esperando o seu *manda*". A linha fica:
-- • Rodrigo: Aviso ao Rodrigo sobre o dia 25 (vence 14h). O comando continua o mesmo».
--
-- O que muda: só agenda_aprovacoes_da_manha, recriada do corpo em vigor em produção (o da 20270301120400; md5 de pg_get_functiondef
-- f3ab7000…, conferido em 01/12/2026; produção não tem CR nela), com 2 blocos "-- P1 AGENDA: (AS-01, 01/12/2026) … -- P1 AGENDA: fim":
--   1. a linha de cada mensagem: format('%s%s: %s. Mando? (%s)', …) vira format('%s%s: %s (%s)', …), por exemplo
--        "• Rodrigo: a véspera com a pergunta do acesso (qua 25/11) (vence 19h)"
--      (a mesma linha vai em linhas[].texto);
--   2. o título: "📨 Mensagem ao cliente esperando o seu sim:" vira "📨 Mensagem ao cliente esperando o seu *manda*:", e o plural
--      "📨 Mensagens ao cliente esperando o seu sim:" vira "📨 Mensagens ao cliente esperando o seu *manda*:".
-- Fica igual: o rodapé ("Para mandar: *manda cliente %s*. Para não mandar: *segura cliente %s*." e a variante com várias), o "e mais N",
-- o prazo, a ordem, as 5 linhas, linhas[] (salvo o texto da linha) e as 3 saídas (o "terminou?" e o "ficou de ontem"). Não há outro
-- "Mando?" no corpo. Tirados os blocos e devolvidas as linhas "--antes:", o corpo é o de antes, byte a byte. Nenhum TypeScript muda: o
-- ai-daily-briefing cola o texto pronto do banco.
-- Portas: continua SECURITY DEFINER, stable, search_path = public e só do service_role (create or replace não mexe na ACL nem no dono).
-- Nenhuma tabela, coluna, CHECK, modo, cron ou edge function.
-- PROVA: supabase/tests/agenda_p1_cota_manda.sql (e agenda_aprovacao_na_manha.sql A1 e agenda_p1_manha.sql M1, ajustados).
-- DESFAZER: recriar o corpo e o comentário de antes (D:/IA-HBR/Trabalho/avaliacao-assistente-20261124/pacote1/agenda-lote3/voltar.sql, que
-- também desfaz a 20270301120600). Não há chave.
-- IDEMPOTENTE: create or replace; o comentário só ganha o trecho uma vez.

CREATE OR REPLACE FUNCTION public.agenda_aprovacoes_da_manha(p_hoje date DEFAULT _hoje_brt(), p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  cf       public.agenda_config := public._agenda_cfg();
  c_max    constant int := 5;
  r        record;
  v_linhas jsonb := '[]'::jsonb;
  v_txt    text[] := '{}';
  v_total  int := 0;
  v_nomes  text[] := '{}';
  v_nome   text;
  v_dia    date;
  v_hora   text;
  v_vence  text;
  v_oque   text;
  v_linha  text;
  v_bloco  text;
begin
  if p_hoje is null or p_agora is null then
    raise exception 'agenda_aprovacoes_da_manha: sem o dia ou a hora.' using errcode = '22004';
  end if;
  if cf.modo_cliente is distinct from 'ligado' then
    -- TERMINOU: (23/11/2026) sem o bloco do cliente, o "terminou ou falta dia?" ainda entra (_agenda_terminou_da_manha). A linha de antes, em "--antes:".
--antes:    return jsonb_build_object('total', 0, 'linhas', '[]'::jsonb, 'texto', null);
    -- P1 AGENDA: (A5/A4, 26/11/2026) sem o bloco do cliente, depois do "terminou ou falta dia?": a conferência de ontem e as perguntas que sobraram do fechamento (_agenda_ontem_da_manha; agenda_config.manha_sobras_max = 0: nada muda). A linha de antes, em "--antes:".
--antes:    return public._agenda_terminou_da_manha(jsonb_build_object('total', 0, 'linhas', '[]'::jsonb, 'texto', null), p_hoje, p_agora);
    return public._agenda_ontem_da_manha(public._agenda_terminou_da_manha(jsonb_build_object('total', 0, 'linhas', '[]'::jsonb, 'texto', null), p_hoje, p_agora), p_hoje, p_agora);
    -- P1 AGENDA: fim
    -- TERMINOU: fim
  end if;
  for r in
    with base as (
      select m.id as msg, q.id as pergunta_id, m.client_id, m.tipo, m.enviar_em,
             coalesce((m.base ->> 'dia_alvo')::date, m.dia_alvo) as dia,
             least(m.valida_ate, coalesce(q.expira_em, m.valida_ate)) as vence,
             public._agenda_nome_curto(coalesce(nullif(btrim(coalesce(cl.display_name, '')), ''), cl.name)) as curto,
             coalesce(nullif(btrim(coalesce(cl.display_name, '')), ''), cl.name) as completo,
             cl.name as ordem_nome, so.service_order_number as os_num
        from public.agenda_cliente_mensagens m
        join public.agenda_perguntas q on q.id = m.pergunta_id
        join public.clients cl on cl.id = m.client_id
        left join public.service_orders so on so.id = m.service_order_id
       where m.modo = 'ligado' and m.estado = 'aguardando_dono' and m.aprovacao = 'pedida'
         and q.tipo = 'cliente_aprovar' and q.estado = 'aberta' and q.modo = 'ligado'
         and m.valida_ate > p_agora and (q.expira_em is null or q.expira_em > p_agora)
    ), mesmo_nome as (
      select public._agenda_normal(b.curto) as chave from base b group by 1 having count(distinct b.client_id) > 1
    )
    select b.*, (public._agenda_normal(b.curto) in (select x.chave from mesmo_nome x)) as ambiguo, count(*) over () as n,
           count(*) over (partition by b.client_id) as do_cliente
      from base b
     order by b.vence, b.enviar_em, b.ordem_nome, b.msg
  loop
    v_total := r.n;
    exit when cardinality(v_txt) >= c_max;
    v_nome := case when r.ambiguo then r.completo else r.curto end;
    v_dia := (r.vence at time zone 'America/Sao_Paulo')::date;
    v_hora := to_char(r.vence at time zone 'America/Sao_Paulo', 'FMHH24') || 'h'
              || case when extract(minute from r.vence at time zone 'America/Sao_Paulo') <> 0
                      then to_char(r.vence at time zone 'America/Sao_Paulo', 'MI') else '' end;
    v_vence := 'vence ' || case when v_dia = p_hoje then v_hora
                                when v_dia = p_hoje + 1 then 'amanhã ' || v_hora
                                else public._dia_curto(v_dia) || ' ' || v_hora end;
    v_oque := coalesce(public._agenda_cliente_o_que(r.tipo, r.dia),
                       'a mensagem' || coalesce(' (' || public._agenda_cliente_tipo_texto(r.tipo) || ')', ''));
    -- o mesmo cliente com mais de uma mensagem: a OS diz qual é qual (o *manda cliente <nome>* manda as dele)
    -- P1 AGENDA: (AS-01, 01/12/2026) sem o "Mando?": a pergunta convidava um "sim", e com um cartão do assistente esperando o "sim" aprova o
    -- cartão, não o envio ao cliente (NOVO-agenda-p1-11). A palavra que manda está no rodapé. As linhas de antes, em "--antes:".
--antes:    v_linha := format('%s%s: %s. Mando? (%s)', v_nome, case when r.do_cliente > 1 and r.os_num is not null then ' (' || r.os_num || ')' else '' end,
--antes:                      v_oque, v_vence);
    v_linha := format('%s%s: %s (%s)', v_nome, case when r.do_cliente > 1 and r.os_num is not null then ' (' || r.os_num || ')' else '' end,
                      v_oque, v_vence);
    -- P1 AGENDA: fim
    v_txt := v_txt || v_linha;
    if not v_nome = any (v_nomes) then
      v_nomes := v_nomes || v_nome;
    end if;
    v_linhas := v_linhas || jsonb_build_object('pergunta_id', r.pergunta_id, 'mensagem_id', r.msg, 'nome', v_nome,
                                               'texto', v_linha, 'vence_em', r.vence);
  end loop;
  if v_total = 0 then
    -- TERMINOU: (23/11/2026) nenhuma mensagem ao cliente esperando: o "terminou ou falta dia?" ainda entra. A linha de antes, em "--antes:".
--antes:    return jsonb_build_object('total', 0, 'linhas', '[]'::jsonb, 'texto', null);
    -- P1 AGENDA: (A5/A4, 26/11/2026) nenhuma mensagem ao cliente esperando: o mesmo. A linha de antes, em "--antes:".
--antes:    return public._agenda_terminou_da_manha(jsonb_build_object('total', 0, 'linhas', '[]'::jsonb, 'texto', null), p_hoje, p_agora);
    return public._agenda_ontem_da_manha(public._agenda_terminou_da_manha(jsonb_build_object('total', 0, 'linhas', '[]'::jsonb, 'texto', null), p_hoje, p_agora), p_hoje, p_agora);
    -- P1 AGENDA: fim
    -- TERMINOU: fim
  end if;
  -- P1 AGENDA: (AS-01, 01/12/2026) o título pede o *manda* (a palavra do rodapé), não o "sim". A linha de antes, em "--antes:".
--antes:  v_bloco := case when v_total = 1 then '📨 Mensagem ao cliente esperando o seu sim:' else '📨 Mensagens ao cliente esperando o seu sim:' end
  v_bloco := case when v_total = 1 then '📨 Mensagem ao cliente esperando o seu *manda*:' else '📨 Mensagens ao cliente esperando o seu *manda*:' end
  -- P1 AGENDA: fim
             || E'\n' || array_to_string(array(select '• ' || t from unnest(v_txt) t), E'\n')
             || case when v_total > cardinality(v_txt)
                     then format(E'\n• e mais %s (*agenda clientes* mostra)', v_total - cardinality(v_txt)) else '' end
             || E'\n'
             || case when cardinality(v_nomes) = 1 and v_total = cardinality(v_txt)
                     then format('Para mandar: *manda cliente %s*. Para não mandar: *segura cliente %s*.', v_nomes[1], v_nomes[1])
                     else format('Para mandar: *manda cliente %s* (ou *manda cliente*: as %s). Para não mandar: *segura cliente %s*.',
                                 v_nomes[1], v_total, v_nomes[1]) end
             || ' O texto: *agenda clientes*.';
  -- TERMINOU: (23/11/2026) depois do bloco do cliente (uma linha em branco), o "terminou ou falta dia?". A linha de antes, em "--antes:".
--antes:  return jsonb_build_object('total', v_total, 'linhas', v_linhas, 'texto', v_bloco);
  -- P1 AGENDA: (A5/A4, 26/11/2026) depois do bloco do cliente e do "terminou ou falta dia?", o mesmo. A linha de antes, em "--antes:".
--antes:  return public._agenda_terminou_da_manha(jsonb_build_object('total', v_total, 'linhas', v_linhas, 'texto', v_bloco), p_hoje, p_agora);
  return public._agenda_ontem_da_manha(public._agenda_terminou_da_manha(jsonb_build_object('total', v_total, 'linhas', v_linhas, 'texto', v_bloco), p_hoje, p_agora), p_hoje, p_agora);
  -- P1 AGENDA: fim
  -- TERMINOU: fim
end;
$function$;

-- ── O comentário da recriada (o de antes + o que mudou; uma vez só) ──────────────────────────────────────────────────────────────────
do $c$
declare
  c_f constant text := 'public.agenda_aprovacoes_da_manha(date,timestamptz)';
begin
  if coalesce(obj_description(to_regprocedure(c_f), 'pg_proc'), '') not like '%P1 AGENDA (AS-01%' then
    execute format('comment on function %s is %L', c_f, ltrim(coalesce(obj_description(to_regprocedure(c_f), 'pg_proc'), '')
      || ' P1 AGENDA (AS-01, 01/12/2026, 20270301120610): o bloco do cliente sem o "Mando?": o título é "📨 Mensagem ao cliente esperando o seu *manda*:" (no plural "📨 Mensagens ao cliente esperando o seu *manda*:") e cada linha "<nome>: <o que> (vence …)"; o rodapé (*manda cliente* / *segura cliente*) fica igual.'));
  end if;
end
$c$;

insert into supabase_migrations.schema_migrations (version, name) values ('20270301120610','agenda_p1_manha_manda');

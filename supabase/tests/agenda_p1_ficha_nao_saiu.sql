-- Prova da ficha de amanhã que não saiu, parte 2: o aviso ao dono (pacote 1 do assistente, 27/11/2026; migration
-- 20270301120510_agenda_p1_ficha_nao_saiu.sql; achado NOVO-agenda-p1-18). Na qui 26/11/2026 a ficha de sex 27/11 nasceu recusada por teto
-- e ninguém avisou o dono: só a ficha segurada por veto tinha aviso. Agora, no fim do passo da ficha e com a equipe ligada de verdade, a
-- ficha do próximo dia útil (ou o "como foi" que a levava) recusada por motivo que não é o veto nem o modo vira UMA ação no molde da ficha
-- segurada ("Não mandei a ficha de … a … (…): <porquê>. Fale com ….", depois.por = recusa_<motivo>), que o aviso do gestor leva ao dono
-- como exceção. Nada vai ao técnico; a falha do aviso não desfaz o passo.
-- bancada: depende de 20270301120510
--
--   P0  a forma (vale em produção, nada grava): P0a a porta de antes (invoker, volátil, ninguém de fora executa, search_path=public); P0b
--       nenhum UPDATE/DELETE sem WHERE; P0c tirados os 2 blocos "-- P1 AGENDA: (FICHA NÃO SAIU," o corpo é o de antes (md5 sem CR
--       6c309431…, o da 20270126100000 e o de produção), o vivo é outro, exatamente 2 blocos e nenhuma linha "--antes:"; P0d onde os blocos
--       ficam (fora de qualquer bloco antigo) e o 1º só declara variáveis; P0e a forma do bloco do aviso: tudo dentro de begin … exception
--       com log_app_error (context agenda), só insere em agenda_acoes (no molde do ramo do veto) e grava o acao_id, não registra mensagem,
--       não toca a fila do WhatsApp nem os avisos ao dono; P0f sem número nem hora literal (o limite vem da configuração; só o "select 1"
--       dos exists, o [1] da 1ª OS e o 400 do CHECK do texto, que o molde já tem) e nenhum texto ao dono com "hoje" ou "amanhã"; P0g o
--       parêntese some sem OS para citar; P0h o comentário ganhou o trecho uma vez, no fim; P0i quem lê a ação (o aviso do gestor e a
--       exceção) lê depois.motivo e nenhum leitor lê depois.por
--   Sobre a fixture-fase3 (o Roberto, telefone sintético 5547900000001, na rotina; qui 05/11/2026 o dia todo no Vanderlei, OS-00069; a
--   pergunta dos dias ligada). Cada tique é a rotina (agenda_rotina_rodar), o acorde dela contado (o que a edge function faz depois de
--   mandar) e a semana da equipe (agenda_equipe_semana), na ordem do task-automations. Cada cena roda com o corpo novo e com o de antes:
--   N0  o ponto de partida
--   N1  o aviso por teto, com as duas ações do silêncio e as duas horas da ficha: duas proativas na fila do dia antes da hora da ficha
--       ('manter': a confirmação e o "como foi"; 'tirar': a confirmação e a pergunta dos dias); o plano de amanhã nasce às 17:20; no tique da
--       ficha ela nasce recusada por teto e nasce 1 ação (tipo equipe, origem vigia, executada, depois = motivo ficha_segurada, dia, mensagem
--       e por recusa_teto) com o TEXTO EXATO; a mensagem recusada fica com o acao_id; _agenda_aviso_mudancas a traz e _agenda_e_excecao
--       devolve true; o tique seguinte não cria a 2ª
--   N1c o controle: o mesmo cenário com o corpo de antes (o vivo sem os blocos, recriado só dentro da subtransação) não cria ação nenhuma
--   N2  o aviso pelo "como foi": N2a o "como foi" das 17:00 que levava a ficha nasce recusado por falta de telefone; N2b por teto (duas
--       proativas antes); N2c com o limite em 1 ("a 1 mensagem do dia"); N2d com o limite em 3 e a ficha como a 4ª ("as 3 mensagens"); N2e
--       outro motivo qualquer ("o envio foi recusado"). Na hora da ficha nasce 1 ação com o depois.por certo e o texto exato; nenhuma linha
--       'ficha' é registrada pela rotina (o fluxo é o de antes)
--   N3  o aviso pela fila velha: a ficha entra na fila, não sai até o fim do horário (20:00) e vira recusada por janela; no MESMO tique das
--       20:00 nasce a ação por recusa_janela
--   N4  o dia sem pergunta dos dias (qua 04/11): o plano de amanhã nasce depois do "como foi"; a ficha é a 3ª, recusada por teto; nasce a ação
--   N5  NÃO avisa: N5a a ficha recusada por veto (só a ação de antes); N5b a recusa por modo; N5c a equipe em teste (e avisa quando volta a
--       ligado); N5d o plano de amanhã cancelado depois da recusa; N5e outra mensagem não recusada leva a ficha do mesmo dia; N5f a pessoa
--       já tem a ação daquele dia; N5g a recusa por veto sem ação nenhuma (o dono segurou)
--   N6  a falha do aviso não desfaz o passo: com o insert da ação forçado a falhar, as fichas do MESMO tique ficam de pé (a do João
--       enfileirada, a do Roberto recusada), o passo devolve o retorno de antes, a rotina não conta erro e nasce 1 linha em app_error_logs;
--       sem a falha, o tique seguinte grava o aviso
--   N7  a hora em que o dono recebe (agenda_aviso_pecas, o aviso do gestor com o lote ligado como em produção): com a ficha às 17:45 e às
--       19:30, com a cota de exceção livre (ele respondeu ok) e gasta (o "Mantive o dia dele" das 09:00 contado): N7b no dia (17:45, 18:00,
--       19:15, 19:30); N7c na manhã do dia da ficha (09:15, 09:30); N7d o tique das 18:00 mandando de verdade (a mensagem inteira na fila do
--       dono, ou nada, por cota); N7e o bloco do fechamento das 17:30 do dia da ficha conta a ação que ninguém mandou.
--       (RT-01, 01/12/2026, 20270301120600, o NOVO-agenda-p1-19 corrigido: _agenda_lote_cota não conta mais o acorde do silêncio que manteve o
--       dia. Com o bloco RT-01 no corpo vivo, a manhã calada continua com o "Mantive o dia dele" contado, mas a cota de exceção fica livre e o
--       aviso SAI como na manhã do "ok"; sem ele (a bancada cortada antes da 20270301120600), a cota gasta e o aviso preso, como antes. Cada
--       lado, com o texto exato; o RT-01 é provado de novo, sem condição, em agenda_p1_cota_manda.sql.)
--   N8  nada vai ao técnico: em todas as cenas acima, as mensagens à equipe (texto, hora, estado, motivo, chave), a fila do WhatsApp e os
--       avisos ao dono são IGUAIS aos do corpo de antes; a única diferença é a ação nova e o acao_id da mensagem recusada
--
-- ═══ COMO RODAR ═══
--   Na bancada (sempre):  node scripts/bancada-agenda/rodar.mjs
--   Em produção, só DEPOIS de aplicar a migration:  npx supabase@2.111.0 db query --linked -f supabase/tests/agenda_p1_ficha_nao_saiu.sql
--   Sem a fixture (produção) os N saem PULADO; P0 roda e não grava nada. Termina em ROLLBACK: nada fica gravado e nenhuma mensagem sai.
--
-- A tabela final tem de mostrar ok = true em todas as linhas. Uma linha false é defeito.
begin;

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;

set local timezone = 'UTC';

create function pg_temp.ok(p_res jsonb, p_nome text, p_ok boolean, p_detalhe text default null) returns jsonb
language sql immutable as $f$
  select p_res || jsonb_build_array(jsonb_build_array(p_nome, coalesce(p_ok, false), p_detalhe))
$f$;
create function pg_temp.gravar(p_res jsonb) returns void language sql as $f$
  insert into _resultado select e ->> 0, (e ->> 1)::boolean, e ->> 2 from jsonb_array_elements(p_res) e
$f$;
create function pg_temp.em(p_dia date, p_hora text) returns timestamptz language sql immutable as $f$
  select (p_dia + p_hora::time) at time zone 'America/Sao_Paulo'
$f$;
-- O corpo (prosrc, sem CR) de uma função pela assinatura.
create function pg_temp.src(p_assinatura text) returns text language sql stable as $f$
  select replace(p.prosrc, chr(13), '') from pg_proc p where p.oid = to_regprocedure(p_assinatura)
$f$;
-- Tira os blocos "-- <marca>: … -- <marca>: fim" (p_marca é uma alternância de regex), devolvendo as linhas "--antes:" de dentro deles: o
-- corpo de antes (o mesmo removedor de agenda_p1_silencio.sql e de agenda_p1_vaga_da_ficha.sql).
create function pg_temp.sem_blocos(p text, p_marca text) returns text language sql immutable as $st$
  select array_to_string(array(
           select case when dentro > 0 and l ~ '^--antes:' then substr(l, 9) else l end
             from (select l, o, sum(case when l ~ ('^\s*-- (' || p_marca || '):') and l !~ ('^\s*-- (' || p_marca || '): fim') then 1
                                         when l ~ ('^\s*-- (' || p_marca || '): fim') then -1 else 0 end)
                                over (order by o rows between unbounded preceding and current row) as dentro,
                          l ~ ('^\s*-- (' || p_marca || '): fim') as fecha
                     from unnest(string_to_array(replace(p, chr(13), ''), E'\n')) with ordinality u(l, o)) x
            where (dentro = 0 and not fecha) or (dentro > 0 and l ~ '^--antes:')
            order by o), E'\n')
$st$;
-- Só o CÓDIGO (sem as linhas de comentário: a de abrir, a de fechar e as do texto) do bloco "-- P1 AGENDA: (FICHA NÃO SAIU, …" de número
-- p_qual: 1 = as variáveis, 2 = o aviso.
create function pg_temp.codigo_do_bloco(p text, p_qual int) returns text language plpgsql immutable as $st$
declare
  l      text;
  fora   text[] := '{}';
  dentro boolean := false;
  n      int := 0;
begin
  foreach l in array string_to_array(replace(p, chr(13), ''), E'\n') loop
    if not dentro and l ~ '^\s*-- P1 AGENDA: \(FICHA NÃO SAIU,' then dentro := true; n := n + 1; continue; end if;
    if dentro and l ~ '^\s*-- P1 AGENDA: fim' then dentro := false; continue; end if;
    if dentro and n = p_qual and l !~ '^\s*--' then fora := fora || l; end if;
  end loop;
  return array_to_string(fora, E'\n');
end $st$;
-- A porta de uma função: "definer volatilidade | anon authenticated service_role public" (EXECUTE; t ou f).
create function pg_temp.porta(p_assinatura text) returns text language sql stable as $f$
  select format('%s %s | %s %s %s %s', p.prosecdef, p.provolatile, has_function_privilege('anon', p.oid, 'execute'),
                has_function_privilege('authenticated', p.oid, 'execute'), has_function_privilege('service_role', p.oid, 'execute'),
                coalesce((select bool_or(a.grantee = 0) from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.privilege_type = 'EXECUTE'), false))
    from pg_proc p where p.oid = to_regprocedure(p_assinatura)
$f$;
-- UPDATE/DELETE sem WHERE no nível de cima (o detector da 20261112300000, resumido: sem comentários nem strings).
create function pg_temp.sem_where(p_corpo text) returns setof text language sql immutable as $f$
  with c as (
    select regexp_replace(regexp_replace(p_corpo, '--[^\n]*', '', 'g'), '''(?:[^'']|'''')*''', '''''', 'g') as corpo
  )
  select btrim(regexp_replace(m[1], '\s+', ' ', 'g'))
    from c, regexp_matches(c.corpo, '(?<![a-z0-9_.])((?:update|delete\s+from)\s+(?:only\s+)?(?!(?:set|of|on|or|loop|skip|nowait)\M)(?:[a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*\M[^;]*)', 'gi') as m
   where m[1] !~* '\mwhere\M'
$f$;
-- Quantas vezes um trecho exato aparece num texto.
create function pg_temp.vezes(p text, p_trecho text) returns int language sql immutable as $f$
  select ((length(p) - length(replace(p, p_trecho, ''))) / greatest(length(p_trecho), 1))::int
$f$;
-- Um tique, na ordem do task-automations: a rotina da equipe e, depois, a semana da equipe. Os acordes que a rotina devolve são contados
-- (agenda_acorde_registrado: é o que a edge function faz depois de mandá-los ao dono; é isso que gasta a cota de exceção do dia).
create function pg_temp.tique(p_dia date, p_hora text) returns jsonb language plpgsql as $f$
declare
  a jsonb;
  b jsonb;
  e jsonb;
begin
  a := public.agenda_rotina_rodar(p_dia, pg_temp.em(p_dia, p_hora));
  for e in select x from jsonb_array_elements(coalesce(a -> 'acordes', '[]'::jsonb)) x loop
    perform public.agenda_acorde_registrado((e ->> 'acao_id')::uuid, null, true, pg_temp.em(p_dia, p_hora) + interval '1 minute');
  end loop;
  b := public.agenda_equipe_semana(p_dia, pg_temp.em(p_dia, p_hora));
  return jsonb_build_object('rotina', a, 'semana', b, 'erros', coalesce((a ->> 'erros')::int, 0) + coalesce((b ->> 'erros')::int, 0));
end $f$;
create function pg_temp.resp(p_texto text, p_dia date, p_hora text) returns jsonb language sql as $f$
  select public.agenda_resposta_da_equipe('5547900000001', p_texto, md5(p_texto || p_dia || p_hora), pg_temp.em(p_dia, p_hora))
$f$;
-- O worker manda o que está na fila da equipe (na bancada ninguém manda).
create function pg_temp.saiu(p_dia date, p_hora text) returns void language sql as $f$
  update public.whatsapp_send_queue set status = 'sent', sent_at = pg_temp.em(p_dia, p_hora)
   where source = 'agenda-equipe' and status = 'pending' and scheduled_for <= pg_temp.em(p_dia, p_hora)
$f$;
-- As mensagens à pessoa, na ordem em que saem: "HH:MI tipo estado[/motivo][ (leva a ficha de DD/MM)][ [modo]]" com o dia quando não é p_dia.
create function pg_temp.linha(p_payee uuid, p_dia date) returns text language sql stable as $f$
  select coalesce(string_agg(format('%s %s %s%s%s%s',
           to_char(m.enviar_em at time zone 'America/Sao_Paulo', case when (m.enviar_em at time zone 'America/Sao_Paulo')::date = p_dia then 'HH24:MI' else 'DD/MM HH24:MI' end),
           m.tipo, m.estado, coalesce('/' || m.recusa_motivo, ''),
           case when m.leva_ficha_de is not null then ' (leva a ficha de ' || to_char(m.leva_ficha_de, 'DD/MM') || ')' else '' end,
           case when m.modo <> 'ligado' then ' [' || m.modo || ']' else '' end),
           '; ' order by m.enviar_em, m.criada_em, m.tipo), '(nenhuma)')
    from public.agenda_equipe_mensagens m where m.payee_id = p_payee
$f$;
-- O retrato do que vai (ou iria) à equipe e ao dono, sem os ids e sem o acao_id: TODAS as mensagens à equipe, a fila do WhatsApp inteira
-- e os avisos ao dono. É o que se compara, byte a byte, entre o corpo novo e o de antes (N8).
create function pg_temp.retrato() returns jsonb language sql stable as $f$
  select jsonb_build_object(
    'mensagens', (select coalesce(jsonb_agg(jsonb_build_object('pessoa', m.payee_id, 'tipo', m.tipo, 'dia', m.dia, 'modo', m.modo, 'estado', m.estado,
                                                               'motivo', m.recusa_motivo, 'leva', m.leva_ficha_de, 'texto', m.texto, 'enviar_em', m.enviar_em,
                                                               'chave', m.dedupe_key, 'na_fila', m.fila_id is not null, 'resposta', m.resposta_texto)
                                            order by m.enviar_em, m.criada_em, m.tipo, m.dedupe_key), '[]'::jsonb)
                    from public.agenda_equipe_mensagens m),
    'fila', (select coalesce(jsonb_agg(jsonb_build_object('origem', q.source, 'chave', q.dedupe_key, 'quando', q.scheduled_for, 'texto', md5(q.message),
                                                          'status', q.status, 'para', q.phone_normalized)
                                       order by q.source, q.scheduled_for, q.dedupe_key), '[]'::jsonb)
               from public.whatsapp_send_queue q),
    'avisos_ao_dono', (select count(*) from public.agenda_dono_avisos))
$f$;
-- As ações "ficha segurada" (a de antes, do veto, e a nova, da recusa), com o que a prova lê de cada uma.
create function pg_temp.acoes(p_dia date) returns jsonb language sql stable as $f$
  select coalesce(jsonb_agg(jsonb_build_object(
           'texto', a.texto, 'letras', char_length(a.texto), 'tipo', a.tipo, 'origem', a.origem, 'executada', a.executada, 'dia', a.dia,
           'pessoa', (select py.name from public.payees py where py.id = a.payee_id),
           'os', (select so.service_order_number from public.service_orders so where so.id = a.service_order_id),
           'os_ids', (select string_agg(so.service_order_number, ',' order by u.o) from unnest(a.os_ids) with ordinality u(os, o)
                        join public.service_orders so on so.id = u.os),
           'chaves', (select string_agg(k, ',' order by k) from jsonb_object_keys(a.depois) k),
           'motivo', a.depois ->> 'motivo', 'por', a.depois ->> 'por', 'dia_da_ficha', a.depois ->> 'dia',
           'mensagem', (select format('%s %s/%s', m.tipo, m.estado, coalesce(m.recusa_motivo, '-')) from public.agenda_equipe_mensagens m
                         where m.id = (a.depois ->> 'mensagem')::uuid),
           'ligada', (select m.acao_id = a.id from public.agenda_equipe_mensagens m where m.id = (a.depois ->> 'mensagem')::uuid),
           'contada', a.contada_via, 'desfazivel', a.desfazivel_ate is not null,
           'no_aviso', exists (select 1 from jsonb_array_elements(public._agenda_aviso_mudancas(p_dia)) g
                                where g -> 'acao_ids' ? a.id::text and g ->> 'texto' = a.texto and jsonb_array_length(g -> 'acao_ids') = 1),
           'excecao_no_dia', public._agenda_e_excecao(jsonb_build_object('acao_ids', jsonb_build_array(a.id)), p_dia, pg_temp.em(p_dia, '18:00')),
           'excecao_no_dia_da_ficha', public._agenda_e_excecao(jsonb_build_object('acao_ids', jsonb_build_array(a.id)), (a.depois ->> 'dia')::date,
                                                              pg_temp.em((a.depois ->> 'dia')::date, '09:30')))
           order by a.criada_em, a.id), '[]'::jsonb)
    from public.agenda_acoes a where a.tipo = 'equipe' and a.depois ->> 'motivo' = 'ficha_segurada'
$f$;
-- O corpo de ANTES no lugar do vivo (o vivo sem os 2 blocos), com o cabeçalho de sempre. Só dentro de uma subtransação desfeita: é o
-- controle (N1c) e a régua do "igual ao de antes" (N8). Devolve o md5 do corpo recriado.
create function pg_temp.corpo_de_antes() returns text language plpgsql as $f$
declare
  v_antes text := pg_temp.sem_blocos(pg_temp.src('public._agenda_rotina_ficha(date,timestamptz)'), 'P1 AGENDA');
begin
  execute format('create or replace function public._agenda_rotina_ficha(p_hoje date, p_agora timestamp with time zone) '
                 'returns jsonb language plpgsql set search_path to ''public'' as %L', v_antes);
  return md5(pg_temp.src('public._agenda_rotina_ficha(date,timestamptz)'));
end $f$;
-- A falha forçada do aviso (N6): o insert da ação nova (depois.por recusa_…) levanta erro.
create function pg_temp.falha_o_aviso() returns trigger language plpgsql as $f$
begin
  if new.tipo = 'equipe' and new.depois ->> 'por' like 'recusa\_%' then
    raise exception 'falha forçada do aviso (N6)' using errcode = 'P0077';
  end if;
  return new;
end $f$;
-- O que acontece no meio do dia de uma cena. p_h é o tique que vem logo depois (o evento é de 10 minutos antes dele).
create function pg_temp.evento(p_ev text, d date, am date, p_os uuid, p_h text) returns void language plpgsql as $f$
declare
  c_rob  constant uuid := 'bb000000-0000-4000-8000-000000000002';
  c_joao constant uuid := 'bb000000-0000-4000-8000-000000000003';
  v_q    constant timestamptz := pg_temp.em(d, coalesce(p_h, '07:10')) - interval '10 minutes';
begin
  case p_ev
    when 'plano_amanha' then
      -- o dono fixa o Roberto num serviço do próximo dia útil, de manhã (fixada: o replano do silêncio não a move)
      insert into public.agenda_alocacoes (service_order_id, payee_id, dia, turno, presenca, tipo, estado, origem, fixado_por, publicada_em)
      values (p_os, c_rob, am, 'manha', 'turno', 'execucao', 'fixada', 'dono', 'dono', v_q);
    when 'tira_hoje', 'tira_amanha' then
      -- o dono tira o dia dele (o de hoje ou o próximo dia útil), inclusive o que ele mesmo fixou: é a decisão de mexer no fixado
      perform set_config('agenda.mexe_fixado', 'on', true);
      update public.agenda_alocacoes set estado = 'cancelada', cancelada_motivo = 'dono'
       where payee_id = c_rob and dia = case when p_ev = 'tira_hoje' then d else am end and estado in ('publicada', 'fixada');
      perform set_config('agenda.mexe_fixado', '', true);
    when 'ok' then
      perform pg_temp.resp('ok', d, to_char(v_q at time zone 'America/Sao_Paulo', 'HH24:MI'));
    when 'tira_telefone' then
      update public.payees set phone = null where id = c_rob;
    when 'dias_a_mao' then
      -- uma 2ª proativa antes das 17:00: a pergunta dos dias registrada pela porta de sempre (a conta da parte 1 a adiaria)
      perform public._agenda_equipe_registrar(c_rob, (public._agenda_semana_perguntada(d) ->> 'seg')::date, 'dias',
                                              'A pergunta dos dias registrada antes da hora (preparo do caso).', v_q);
    when 'sombra' then
      update public.agenda_config set modo_equipe = 'sombra' where id;
    when 'ligado' then
      update public.agenda_config set modo_equipe = 'ligado' where id;
    when 'ficha_a_mao_teto', 'ficha_a_mao_parou', 'ficha_a_mao_veto' then
      insert into public.agenda_equipe_mensagens (payee_id, dia, tipo, modo, texto, enviar_em, estado, recusa_motivo, dedupe_key, criada_em)
      values (c_rob, am, 'ficha', 'ligado', 'A ficha registrada à mão (preparo do caso).', v_q, 'recusada', split_part(p_ev, '_', 4),
              format('agenda-equipe:ficha:%s:%s', c_rob, am), v_q);
    when 'acao_a_mao' then
      insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
      values (v_q, d, true, 'vigia', 'equipe', p_os, array[p_os], c_rob, jsonb_build_object('motivo', 'ficha_segurada', 'dia', am, 'por', 'paga'),
              'A ficha segurada registrada à mão (preparo do caso).');
    when 'veta_amanha' then
      -- a ficha do próximo dia útil segurada (a regra trocada só aqui, dentro da subtransação, como o S8c de agenda_p1_silencio.sql)
      execute format('create or replace function public._agenda_ficha_liberada(p_payee uuid, p_dia date, p_agora timestamptz) returns boolean '
                     'language sql stable set search_path to ''public'' as %L', format('select p_dia is distinct from date %L', am));
    when 'joao_na_rotina' then
      update public.payees set phone = '5547900000004' where id = c_joao;
      insert into public.agenda_equipe_contato (payee_id, recebe_rotina, incluido_por, incluido_em)
      values (c_joao, true, 'dono', timestamptz '2026-10-20 10:00-03')
      on conflict (payee_id) do update set recebe_rotina = true, parou_em = null, parou_motivo = null;
    when 'falha_liga' then
      create trigger aa_teste_falha_o_aviso before insert on public.agenda_acoes for each row execute function pg_temp.falha_o_aviso();
    when 'falha_desliga' then
      drop trigger aa_teste_falha_o_aviso on public.agenda_acoes;
    when 'aviso_de_producao' then
      -- o aviso do gestor como em produção em 27/11/2026: o lote e o bloco ligados, 1 exceção por dia, a janela 09:30–19:30 com a pausa do
      -- fechamento 17:25–18:00, o dono no WhatsApp; e o que a fixture deixou por contar fica contado (só o dia da cena está por contar)
      update public.agenda_config
         set modo_lote_dono = 'ligado', modo_bloco_agenda = 'ligado', acordes_dia_max = 1, gestor_aviso_dia_max = 3,
             gestor_aviso_inicio = time '09:30', gestor_aviso_fim = time '19:30', gestor_aviso_pausa_inicio = time '17:25',
             gestor_aviso_pausa_fim = time '18:00'
       where id;
      update public.app_users set ai_whatsapp_enabled = true, phone_normalized = '5547900000210'
       where id = (select u.id from public.app_users u where u.role = 'admin' and u.active order by u.created_at, u.id limit 1);
      update public.agenda_acoes set contada_em = pg_temp.em(d - 1, '17:30'), contada_via = 'fechamento' where contada_em is null and executada;
    else
      raise exception 'evento desconhecido: %', p_ev;
  end case;
end $f$;
-- Um dia do Roberto, tique a tique. p traz: hora_ficha ('19:30' ou '17:45'); acao (a chave do silêncio: 'manter', o padrão da cena, ou
-- 'tirar'); dia (o padrão é a qui 05/11; "amanhã" é sempre o próximo dia útil dele); teto (equipe_proativas_dia_max); os_amanha (a OS do
-- plano de amanhã que a cena cria; o padrão é o Lenine, OS-00074); eventos {"antes": […], "<HH:MI>": […]} (o que acontece antes do dia e
-- 10 minutos antes de cada tique); mais_tiques […]; zap_fora_desde (a partir desse tique o WhatsApp não manda mais nada); pecas […] (os
-- tiques depois dos quais se lê o aviso do gestor); manda […] (os tiques em que o aviso é mandado de verdade, numa subtransação desfeita);
-- manha_seguinte ('ok' ou 'calado': a manhã do dia da ficha, com o aviso lido às 09:15 e às 09:30 e o bloco do fechamento das 17:30 desse
-- dia). Devolve o que se observou. Não desfaz nada: quem chama desfaz (pg_temp.roda).
create function pg_temp.cena(p jsonb) returns jsonb language plpgsql as $f$
declare
  c_rob   constant uuid := 'bb000000-0000-4000-8000-000000000002';
  c_joao  constant uuid := 'bb000000-0000-4000-8000-000000000003';
  d       constant date := coalesce((p ->> 'dia')::date, date '2026-11-05');
  am      constant date := public.agenda_somar_du(d, 1);
  c_hf    constant time := (p ->> 'hora_ficha')::time;
  c_os    constant uuid := coalesce((p ->> 'os_amanha')::uuid, '05000000-0000-4000-8000-000000000074');
  v_horas text[];
  v_h     text;
  v_ev    text;
  t       jsonb;
  v_erros int := 0;
  v_tiq   jsonb := '{}'::jsonb;
  v_pecas jsonb := '{}'::jsonb;
  v_seg   jsonb := '{}'::jsonb;
  v_man   jsonb := '{}'::jsonb;
  v_p     jsonb;
  v_x     jsonb;
  v_ret   jsonb;
  v_antes int;
begin
  -- a chave do silêncio e a hora da ficha da cena (com a ficha às 17:45 a janela do veto do dono fecha às 17:30, como em produção: o CHECK
  -- de agenda_config pede veto_hora < equipe_hora_ficha)
  update public.agenda_config
     set equipe_silencio_acao = coalesce(p ->> 'acao', 'manter'), equipe_hora_ficha = c_hf,
         veto_hora = case when veto_hora < c_hf then veto_hora else c_hf - interval '15 minutes' end
   where id;
  if p ? 'teto' then
    update public.agenda_config set equipe_proativas_dia_max = (p ->> 'teto')::int where id;
  end if;
  v_horas := array(select distinct h
                     from unnest(array['07:45', '09:00', '16:45', '17:00', '17:15', '17:30', to_char(c_hf - interval '15 minutes', 'HH24:MI'),
                                       to_char(c_hf, 'HH24:MI'), to_char(c_hf + interval '15 minutes', 'HH24:MI')]
                                 || array(select jsonb_array_elements_text(coalesce(p -> 'mais_tiques', '[]'::jsonb)))) h
                    order by h);
  for v_ev in select jsonb_array_elements_text(coalesce(p #> '{eventos,antes}', '[]'::jsonb)) loop
    perform pg_temp.evento(v_ev, d, am, c_os, null);
  end loop;
  foreach v_h in array v_horas loop
    for v_ev in select jsonb_array_elements_text(coalesce(p -> 'eventos' -> v_h, '[]'::jsonb)) loop
      perform pg_temp.evento(v_ev, d, am, c_os, v_h);
    end loop;
    v_antes := (select count(*) from public.agenda_acoes a where a.tipo = 'equipe' and a.depois ->> 'motivo' = 'ficha_segurada');
    t := pg_temp.tique(d, v_h);
    v_erros := v_erros + (t ->> 'erros')::int;
    if p ->> 'zap_fora_desde' is null or v_h < p ->> 'zap_fora_desde' then
      perform pg_temp.saiu(d, to_char(v_h::time + interval '1 minute', 'HH24:MI'));
    end if;
    v_tiq := v_tiq || jsonb_build_object(v_h, jsonb_build_object(
      'ficha', coalesce(t #> '{rotina,contagens,ficha}', 'null'::jsonb),
      'fila_velha', coalesce(t #> '{rotina,contagens,fila}', t #> '{rotina,fila}', 'null'::jsonb),
      'falhas', coalesce(t #> '{rotina,falhas}', '[]'::jsonb), 'erros', (t ->> 'erros')::int,
      'acoes_antes', v_antes,
      'acoes', (select count(*) from public.agenda_acoes a where a.tipo = 'equipe' and a.depois ->> 'motivo' = 'ficha_segurada'),
      'registros_de_erro', (select coalesce(sum(e.occurrences), 0)::int from public.app_error_logs e
                             where e.context = 'agenda' and e.action = 'rotina:ficha:aviso'),
      'proativas_na_fila', public._agenda_equipe_no_dia(c_rob, d, false, null),
      'ficha_do_roberto', coalesce((select m.estado || coalesce('/' || m.recusa_motivo, '') || case when m.acao_id is not null then ' +ação' else '' end
                                      from public.agenda_equipe_mensagens m
                                     where m.payee_id = c_rob and m.tipo = 'ficha' and m.dia = am and m.modo = 'ligado'), '-'),
      'ficha_do_joao', coalesce((select m.estado || coalesce('/' || m.recusa_motivo, '') || case when m.fila_id is not null then ' na fila' else '' end
                                   from public.agenda_equipe_mensagens m
                                  where m.payee_id = c_joao and m.tipo = 'ficha' and m.dia = am and m.modo = 'ligado'), '-')));
    if coalesce(p -> 'pecas', '[]'::jsonb) ? v_h then
      v_pecas := v_pecas || jsonb_build_object(v_h, public.agenda_aviso_pecas(d, pg_temp.em(d, v_h)) - 'rodada');
    end if;
    -- o task-automations manda o aviso do gestor deste tique (as peças, o texto montado e o enfileirar), numa subtransação desfeita: fica
    -- só o que se observou (o resto da cena segue como se ninguém tivesse mandado)
    if coalesce(p -> 'manda', '[]'::jsonb) ? v_h then
      begin
        v_p := public.agenda_aviso_pecas(d, pg_temp.em(d, v_h));
        if coalesce((v_p ->> 'avisar')::boolean, false) then
          v_x := public.agenda_aviso_enfileirar(public._agenda_lote_texto(v_p),
                   array(select y::uuid from jsonb_array_elements(v_p -> 'mudancas') m, jsonb_array_elements_text(m -> 'acao_ids') y),
                   '{}'::uuid[], false, d, pg_temp.em(d, v_h));
        else
          v_x := v_p;
        end if;
        v_man := v_man || jsonb_build_object(v_h, jsonb_build_object(
          'retorno', v_x,
          'avisos', (select coalesce(jsonb_agg(jsonb_build_object('texto', v.texto, 'chave', split_part(v.dedupe_key, ':', 2), 'estado', v.estado,
                                                                  'na_fila', v.fila_id is not null, 'telefone', v.telefone,
                                                                  'hora', to_char(v.enviar_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'))), '[]'::jsonb)
                       from public.agenda_dono_avisos v),
          'fila_do_dono', (select coalesce(jsonb_agg(jsonb_build_object('para', q.phone_normalized, 'mensagem', q.message, 'status', q.status)), '[]'::jsonb)
                             from public.whatsapp_send_queue q where q.source = 'agenda-dono'),
          'acoes_contadas', (select coalesce(string_agg(coalesce(a.contada_via, '-'), ',' order by a.criada_em), '')
                               from public.agenda_acoes a where a.tipo = 'equipe' and a.depois ->> 'motivo' = 'ficha_segurada'),
          'cota_depois', public._agenda_lote_cota(d)));
        raise exception 'desfaz' using errcode = 'P0098';
      exception when sqlstate 'P0098' then null;
      end;
    end if;
  end loop;
  -- a manhã seguinte (o dia da ficha): a confirmação das 07:45, a resposta dele ou o silêncio das 09:00, e o aviso às 09:15 e às 09:30
  if p ? 'manha_seguinte' then
    t := pg_temp.tique(am, '07:45');
    v_erros := v_erros + (t ->> 'erros')::int;
    perform pg_temp.saiu(am, '07:46');
    if p ->> 'manha_seguinte' = 'ok' then
      perform pg_temp.resp('ok', am, '08:10');
    end if;
    t := pg_temp.tique(am, '09:00');
    v_erros := v_erros + (t ->> 'erros')::int;
    perform pg_temp.saiu(am, '09:01');
    v_seg := jsonb_build_object(
      'confirmar', coalesce((select m.estado from public.agenda_equipe_mensagens m where m.payee_id = c_rob and m.tipo = 'confirmar' and m.dia = am), '-'),
      'acordes_contados', (select count(*) from public.agenda_acoes a where a.dia = am and a.contada_via = 'acorde'),
      'cota', public._agenda_lote_cota(am),
      '09:15', public.agenda_aviso_pecas(am, pg_temp.em(am, '09:15')) - 'rodada',
      '09:30', public.agenda_aviso_pecas(am, pg_temp.em(am, '09:30')) - 'rodada');
  end if;
  v_ret := jsonb_build_object(
    'erros', v_erros, 'tiques', v_tiq, 'pecas', v_pecas, 'seguinte', v_seg, 'manda', v_man,
    'dia', d, 'amanha', am, 'horas', to_jsonb(v_horas),
    'linha', pg_temp.linha(c_rob, d), 'linha_do_joao', pg_temp.linha(c_joao, d),
    'acoes', pg_temp.acoes(d),
    'acordes_contados', (select count(*) from public.agenda_acoes a where a.dia = d and a.contada_via = 'acorde'),
    'cota', public._agenda_lote_cota(d),
    'retrato', pg_temp.retrato());
  -- por último (a hora da leitura fica mudada daqui em diante): o bloco do fechamento das 17:30 do dia da ficha, se ninguém mandou o aviso
  -- até lá — o nível em que ele coube e as linhas "Mudou" (cada uma com o nível em que entra, o nível em que é cortada e as ações que conta)
  if p ? 'manha_seguinte' then
    perform set_config('agenda.agora', pg_temp.em(am, '17:30')::text, true);
    v_x := public.agenda_textos_do_fechamento(am, public.agenda_somar_du(am, 1)) -> 'bloco';
    v_ret := v_ret || jsonb_build_object('bloco', jsonb_build_object(
      'nivel', v_x -> 'nivel', 'modo', v_x -> 'modo',
      'mudou', (select coalesce(jsonb_agg(jsonb_build_object('texto', l ->> 'texto', 'entra', l -> 'nivel_entra', 'corte', l -> 'nivel_de_corte',
                                                             'acoes', l -> 'acao_ids') order by o), '[]'::jsonb)
                  from jsonb_array_elements(v_x -> 'linhas') with ordinality t(l, o) where l ->> 'parte' = 'mudou')));
  end if;
  return v_ret;
end $f$;
-- Roda a cena com o corpo novo ('novo') ou com o de antes ('antes') e desfaz tudo (a subtransação): só o que se observou fica.
create function pg_temp.roda(p_corpo text, p jsonb) returns jsonb language plpgsql as $f$
declare
  r jsonb;
begin
  begin
    if p_corpo = 'antes' then
      r := jsonb_build_object('md5_do_corpo', pg_temp.corpo_de_antes());
    else
      r := jsonb_build_object('md5_do_corpo', md5(pg_temp.src('public._agenda_rotina_ficha(date,timestamptz)')));
    end if;
    r := r || pg_temp.cena(p);
    raise exception 'desfaz' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  return r;
end $f$;
-- A cena é IGUAL com o corpo novo e com o de antes em tudo o que vai ao técnico e ao dono (N8)? As mesmas mensagens à equipe, a mesma fila
-- do WhatsApp, os mesmos avisos ao dono, a mesma linha do dia, o mesmo retorno do passo da ficha e a mesma fila velha em cada tique, as
-- mesmas ações de antes (as do veto). Só pode sobrar, no novo, a ação nova (depois.por recusa_…).
create function pg_temp.igual(n jsonb, a jsonb) returns boolean language sql immutable as $f$
  select n -> 'retrato' = a -> 'retrato' and n ->> 'linha' = a ->> 'linha' and n ->> 'linha_do_joao' = a ->> 'linha_do_joao'
     and (select jsonb_object_agg(k, jsonb_build_array(v -> 'ficha', v -> 'fila_velha', v -> 'proativas_na_fila', v -> 'ficha_do_joao', v -> 'erros'))
            from jsonb_each(n -> 'tiques') e(k, v))
       = (select jsonb_object_agg(k, jsonb_build_array(v -> 'ficha', v -> 'fila_velha', v -> 'proativas_na_fila', v -> 'ficha_do_joao', v -> 'erros'))
            from jsonb_each(a -> 'tiques') e(k, v))
     and (select coalesce(jsonb_agg(x - 'ligada' order by o), '[]'::jsonb) from jsonb_array_elements(n -> 'acoes') with ordinality t(x, o)
           where x ->> 'por' not like 'recusa\_%')
       = (select coalesce(jsonb_agg(x - 'ligada' order by o), '[]'::jsonb) from jsonb_array_elements(a -> 'acoes') with ordinality t(x, o))
     and not exists (select 1 from jsonb_array_elements(a -> 'acoes') x where x ->> 'por' like 'recusa\_%')
     and (a ->> 'erros')::int = (n ->> 'erros')::int
$f$;
-- As ações novas (depois.por recusa_…) de uma cena.
create function pg_temp.novas(n jsonb) returns jsonb language sql immutable as $f$
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from jsonb_array_elements(n -> 'acoes') with ordinality t(x, o)
   where x ->> 'por' like 'recusa\_%'
$f$;

-- ── P0. A forma (vale em produção; nada grava) ───────────────────────────────────────────────────────────────────────────────────────
do $p0$
declare
  v_res   jsonb := '[]'::jsonb;
  c_f     constant text := 'public._agenda_rotina_ficha(date,timestamptz)';
  c_antes constant text := '6c3094310bec43147c31996b322a2a6a';
  c_cols  constant text := 'insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)';
  v_s     text := coalesce(pg_temp.src(c_f), '');
  v_b1    text;
  v_b2    text;
  v_cod   text;
  v_sem   text;
  v_strs  text[];
  v_com   text := coalesce(obj_description(to_regprocedure(c_f), 'pg_proc'), '');
  v_quem  text;
begin
  v_res := pg_temp.ok(v_res, 'P0a _agenda_rotina_ficha: a porta de antes (invoker, volátil | anon authenticated service_role public = ninguém de fora), search_path=public, 1 assinatura, devolve jsonb',
    pg_temp.porta(c_f) = 'f v | f f f f'
    and exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = to_regprocedure(c_f) and replace(c, '"', '') = 'search_path=public')
    and (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = '_agenda_rotina_ficha') = 1
    and (select pg_get_function_result(p.oid) from pg_proc p where p.oid = to_regprocedure(c_f)) = 'jsonb'
    and (select pg_get_function_identity_arguments(p.oid) from pg_proc p where p.oid = to_regprocedure(c_f)) = 'p_hoje date, p_agora timestamp with time zone',
    coalesce(pg_temp.porta(c_f), 'NÃO EXISTE') || ' config '
    || coalesce((select array_to_string(p.proconfig, ',') from pg_proc p where p.oid = to_regprocedure(c_f)), '-'));
  v_res := pg_temp.ok(v_res, 'P0b _agenda_rotina_ficha: nenhum UPDATE/DELETE sem WHERE (pg_safeupdate), na função inteira',
    not exists (select 1 from pg_temp.sem_where(v_s)) and length(v_s) > 0,
    (select string_agg(x, ' | ') from pg_temp.sem_where(v_s) x));
  v_res := pg_temp.ok(v_res, 'P0c sem os 2 blocos "-- P1 AGENDA: (FICHA NÃO SAIU, 27/11/2026)" o corpo é o de antes (md5 sem CR 6c309431…, o da 20270126100000 e o de produção); o corpo vivo é outro; exatamente 2 blocos com a etiqueta e nenhuma linha "--antes:" (só acréscimo)',
    md5(pg_temp.sem_blocos(v_s, 'P1 AGENDA')) = c_antes and md5(v_s) <> c_antes
    and (select count(*) from regexp_matches(v_s, '^\s*-- P1 AGENDA: \(FICHA NÃO SAIU, 27/11/2026\)', 'gn')) = 2
    and (select count(*) from regexp_matches(v_s, '^\s*-- P1 AGENDA:', 'gn')) = 4
    and (select count(*) from regexp_matches(v_s, '^\s*-- P1 AGENDA: fim', 'gn')) = 2
    and (select count(*) from regexp_matches(v_s, '^--antes:', 'gn')) = 0,
    format('sem os blocos %s; vivo %s; blocos com a etiqueta %s; linhas --antes: %s', md5(pg_temp.sem_blocos(v_s, 'P1 AGENDA')), md5(v_s),
           (select count(*) from regexp_matches(v_s, '^\s*-- P1 AGENDA: \(FICHA NÃO SAIU, 27/11/2026\)', 'gn')),
           (select count(*) from regexp_matches(v_s, '^--antes:', 'gn'))));
  v_b1 := pg_temp.codigo_do_bloco(v_s, 1);
  v_b2 := pg_temp.codigo_do_bloco(v_s, 2);
  v_res := pg_temp.ok(v_res, 'P0d onde os blocos ficam, fora de qualquer bloco antigo: o 1º logo depois do "-- FASE 7f: fim" das declarações e antes do "begin", só com declarações de variável (v_ns…); o 2º logo depois do "end loop;" do laço das fichas e antes do "return" de antes, que fecha a função',
    position(E'  v_7f_dias date[];\n  -- FASE 7f: fim\n  -- P1 AGENDA: (FICHA NÃO SAIU, 27/11/2026)' in v_s) > 0
    and position(E'  -- P1 AGENDA: fim\nbegin\n' in v_s) > position(E'  -- FASE 7f: fim\n  -- P1 AGENDA: (FICHA NÃO SAIU, 27/11/2026)' in v_s)
    and position(E'\n  end loop;\n  -- P1 AGENDA: (FICHA NÃO SAIU, 27/11/2026)' in v_s) > position(E'  -- P1 AGENDA: fim\nbegin\n' in v_s)
    and right(v_s, length(E'  -- P1 AGENDA: fim\n  return jsonb_build_object(''dia'', v_d, ''por_estado'', v_cont);\nend;\n'))
        = E'  -- P1 AGENDA: fim\n  return jsonb_build_object(''dia'', v_d, ''por_estado'', v_cont);\nend;\n'
    and length(v_b1) > 0
    and not exists (select 1 from unnest(string_to_array(v_b1, E'\n')) l where l !~ '^\s*v_ns(_[a-z]+)?\s+(record|uuid\[\]|uuid|text);$'),
    regexp_replace(v_b1, '\s+', ' ', 'g'));
  v_cod := btrim(regexp_replace(v_b2, '\s+', ' ', 'g'));
  v_sem := regexp_replace(v_cod, '''(?:[^'']|'''')*''', '''''', 'g');
  v_strs := array(select m[1] from regexp_matches(v_cod, '''((?:[^'']|'''')*)''', 'g') m);
  v_res := pg_temp.ok(v_res, 'P0e a forma do bloco do aviso: só com a equipe ligada de verdade; TUDO dentro de um begin … exception when others, que registra em log_app_error (db, agenda, rotina:ficha:aviso, error) na forma de agenda_rotina_rodar; 1 insert, em agenda_acoes, com as colunas e os valores fixos do ramo do veto (vigia, equipe, executada, ficha_segurada) e o por com o prefixo recusa_; 1 update, o do acao_id, com WHERE; nenhum delete; não registra mensagem, não toca a fila do WhatsApp nem os avisos ao dono; pula o veto e o modo; uma por pessoa e dia',
    v_cod ~ ('^if v_modo = ''ligado'' then begin .* exception when others then get stacked diagnostics v_ns_est = returned_sqlstate, v_ns_msg = message_text; '
             || 'perform public\.log_app_error\(''db'', ''rotina da agenda, passo ficha, aviso da ficha que não saiu: '' \|\| v_ns_msg, ''agenda'', ''rotina:ficha:aviso'', ''error'', '
             || 'jsonb_build_object\(''passo'', ''ficha'', ''sqlstate'', v_ns_est, ''p_hoje'', p_hoje, ''p_agora'', p_agora\)\); end; end if;$')
    and (select count(*) from regexp_matches(v_sem, '\mbegin\M', 'g')) = 1 and (select count(*) from regexp_matches(v_sem, '\mexception\M', 'g')) = 1
    and pg_temp.vezes(v_cod, 'insert into') = 1 and (select count(*) from regexp_matches(v_sem, '\mupdate\M', 'g')) = 1
    and position(' begin ' in v_cod) < position('insert into' in v_cod)
    and position('update public.agenda_equipe_mensagens set acao_id = v_ns_a where id = v_ns.id; end loop; exception when others then' in v_cod) > position('insert into' in v_cod)
    and position(c_cols || ' values (clock_timestamp(), p_hoje, true, ''vigia'', ''equipe'', v_ns_os[1], v_ns_os, v_ns.payee_id, '
                 || 'jsonb_build_object(''motivo'', ''ficha_segurada'', ''dia'', v_d, ''mensagem'', v_ns.id, ''por'', ''recusa_'' || v_ns.recusa_motivo), '
                 || 'left(format(''Não mandei a ficha de %s a %s%s: %s. Fale com %s.'', public._dia_curto(v_d), v_ns_nom,' in v_cod) > 0
    and pg_temp.vezes(regexp_replace(v_s, '\s+', ' ', 'g'), c_cols) = 5
    and v_sem !~* '\mdelete\M|_agenda_equipe_registrar|_agenda_equipe_enfileirar|whatsapp_send_queue|agenda_dono_avisos|agenda_perguntas|\mexecute\M'
    and not exists (select 1 from unnest(v_strs) s where s ~* 'whatsapp|agenda_dono_avisos')
    and position('where m.modo = ''ligado'' and m.estado = ''recusada'' and m.recusa_motivo not in (''veto'', ''modo'') '
                 || 'and ((m.tipo = ''ficha'' and m.dia = v_d) or (m.tipo = ''como_foi'' and m.leva_ficha_de = v_d)) '
                 || 'and exists (select 1 from public.agenda_alocacoes a where a.payee_id = m.payee_id and a.dia = v_d and a.estado in (''publicada'', ''fixada'') and a.tipo <> ''reserva'') '
                 || 'and not exists (select 1 from public.agenda_equipe_mensagens x where x.payee_id = m.payee_id and x.modo = ''ligado'' and x.estado <> ''recusada'' '
                 || 'and ((x.tipo = ''ficha'' and x.dia = v_d) or (x.tipo = ''como_foi'' and x.leva_ficha_de = v_d))) '
                 || 'and not exists (select 1 from public.agenda_acoes a where a.tipo = ''equipe'' and a.payee_id = m.payee_id and a.depois ->> ''motivo'' = ''ficha_segurada'' '
                 || 'and a.depois ->> ''dia'' = to_char(v_d, ''YYYY-MM-DD'')) order by m.payee_id, m.criada_em, m.id loop' in v_cod) > 0
    and position('select distinct on (m.payee_id) m.id, m.payee_id, m.recusa_motivo from public.agenda_equipe_mensagens m' in v_cod) > 0,
    format('%s letras de código; %s inserts, %s updates; as colunas do molde aparecem %s vezes na função (4 do ramo do veto + 1)', length(v_cod),
           pg_temp.vezes(v_cod, 'insert into'), (select count(*) from regexp_matches(v_sem, '\mupdate\M', 'g')),
           pg_temp.vezes(regexp_replace(v_s, '\s+', ' ', 'g'), c_cols)));
  v_res := pg_temp.ok(v_res, 'P0f sem número nem hora literal no bloco do aviso: o limite vem de cf.equipe_proativas_dia_max e os dias de _dia_curto; fora das strings só sobram o "select 1" dos exists, o [1] da 1ª OS e o 400 do CHECK do texto (os três já estão no molde do ramo do veto); nenhuma string traz algarismo; o relógio só no criada_em do molde (clock_timestamp(), uma vez); e nenhum texto ao dono diz "hoje", "amanhã" nem "ontem"',
    length(v_sem) > 0
    and replace(replace(replace(v_sem, 'select 1 from', 'select from'), 'v_ns_os[1]', 'v_ns_os[]'), ', 400))', ', ))') !~ '[0-9]'
    and pg_temp.vezes(v_sem, 'select 1 from') = 3 and pg_temp.vezes(v_sem, 'v_ns_os[1]') = 1 and pg_temp.vezes(v_sem, ', 400))') = 1
    and not exists (select 1 from unnest(v_strs) s where s ~ '[0-9]')
    and v_sem !~* '\m(now|current_date|current_timestamp|current_time|localtimestamp|localtime|statement_timestamp|transaction_timestamp)\M'
    and pg_temp.vezes(v_sem, 'clock_timestamp()') = 1 and position('values (clock_timestamp(), p_hoje, true,' in v_sem) > 0
    and not exists (select 1 from unnest(v_strs) s where s ~* '\m(hoje|amanhã|amanha|ontem)\M')
    and position('v_ns_qtd := public._agenda_plural(cf.equipe_proativas_dia_max, ''mensagem'', ''mensagens'');' in v_cod) > 0
    and position('when ''teto'' then format(''em %s %s já tinha %s %s do dia'', public._dia_curto(p_hoje), v_ns_nom, '
                 || 'case when v_ns_qtd like ''% mensagens'' then ''as'' else ''a'' end, v_ns_qtd) '
                 || 'when ''sem_telefone'' then format(''%s não tem telefone no cadastro'', v_ns_nom) '
                 || 'when ''janela'' then ''ela não saiu dentro do horário de mandar'' else ''o envio foi recusado'' end, v_ns_nom), 400))' in v_cod) > 0
    and v_sem !~* 'equipe_hora_ficha|equipe_silencio_acao|veto_hora|gestor_aviso|acordes_dia_max',
    (select string_agg(s, ' ¦ ') from unnest(v_strs) s where length(s) > 12));
  v_res := pg_temp.ok(v_res, 'P0g sem OS para citar, o parêntese some (nada de "()"): a lista vazia de _agenda_lista é '''' e a expressão do bloco — coalesce('' ('' || nullif(lista, '''') || '')'', '''') — dá ''''; com uma OS, " (OS-00000 Cliente)". (Toda alocação tem OS: o caso não nasce de dado; a prova é da expressão.)',
    position('coalesce('' ('' || nullif(public._agenda_lista(array( select concat_ws('' '', so.service_order_number, public._agenda_nome_curto(cl.name)) '
             || 'from unnest(v_ns_os) with ordinality u(os, o) join public.service_orders so on so.id = u.os left join public.clients cl on cl.id = so.client_id '
             || 'order by u.o), null), '''') || '')'', ''''),' in v_cod) > 0
    and coalesce(' (' || nullif(public._agenda_lista('{}'::text[], null), '') || ')', '') = ''
    and coalesce(' (' || nullif(public._agenda_lista(array['OS-00000 Cliente'], null), '') || ')', '') = ' (OS-00000 Cliente)'
    and format('Não mandei a ficha de %s a %s%s: %s. Fale com %s.', 'sex 04/12', 'Alex', coalesce(' (' || nullif(public._agenda_lista('{}'::text[], null), '') || ')', ''),
               'o envio foi recusado', 'Alex') = 'Não mandei a ficha de sex 04/12 a Alex: o envio foi recusado. Fale com Alex.',
    format('lista vazia: [%s]; com uma OS: [%s]', coalesce(' (' || nullif(public._agenda_lista('{}'::text[], null), '') || ')', ''),
           coalesce(' (' || nullif(public._agenda_lista(array['OS-00000 Cliente'], null), '') || ')', '')));
  v_res := pg_temp.ok(v_res, 'P0h o comentário da função ganhou o trecho "P1 AGENDA (FICHA NÃO SAIU, 27/11/2026, 20270301120510)" uma vez, no fim; o de antes fica à frente, inteiro (md5 00823422…, o de produção em 27/11/2026)',
    (select count(*) from regexp_matches(v_com, 'P1 AGENDA \(FICHA NÃO SAIU, 27/11/2026', 'g')) = 1
    and md5(split_part(v_com, ' P1 AGENDA (FICHA NÃO SAIU, 27/11/2026', 1)) = '00823422810489ad0c95778a1b4ccb21'
    and v_com like 'Agenda de Produção (Fase 3, P4): a ficha da véspera%'
    and v_com like '%A concluída vence a paga. P1 AGENDA (FICHA NÃO SAIU, 27/11/2026, 20270301120510): no fim do passo, com a equipe ligada de verdade,%'
    and v_com like '%O dono recebe pelo aviso do gestor, como exceção, na cota de exceção do dia.',
    format('%s letras; o de antes %s; fim: …%s', length(v_com), md5(split_part(v_com, ' P1 AGENDA (FICHA NÃO SAIU, 27/11/2026', 1)), right(v_com, 120)));
  v_quem := (select string_agg(p.proname, ',' order by p.proname) from pg_proc p
              where p.pronamespace = 'public'::regnamespace and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') like '%ficha_segurada%');
  v_res := pg_temp.ok(v_res, 'P0i quem lê a ação já existe e a trata como a ficha segurada: _agenda_aviso_mudancas a leva ao aviso do gestor e _agenda_e_excecao a faz exceção quando o dia da ficha é hoje ou o próximo dia útil, as duas por depois.motivo = ficha_segurada; das funções que citam ficha_segurada, nenhuma outra lê depois.por (só a própria rotina da ficha o grava)',
    v_quem = '_agenda_aviso_mudancas,_agenda_e_excecao,_agenda_rotina_ficha,_agenda_rotina_silencio,agenda_resposta_da_equipe'
    and not exists (select 1 from pg_proc p
                     where p.pronamespace = 'public'::regnamespace and p.proname <> '_agenda_rotina_ficha'
                       and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') like '%ficha_segurada%'
                       and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '(->>|->)\s*''por''')
    and regexp_replace(pg_temp.src('public._agenda_aviso_mudancas(date)'), '\s+', ' ', 'g')
        like '%a.executada and a.origem in (''motor'', ''vigia'')%or (a.tipo = ''equipe'' and a.depois ->> ''motivo'' = ''ficha_segurada'')%'
    and regexp_replace(pg_temp.src('public._agenda_e_excecao(jsonb,date,timestamptz)'), '\s+', ' ', 'g')
        like '%if v_c ->> ''classe'' = ''mudanca'' and (v_c ->> ''dia'')::date <= public.agenda_somar_du(p_hoje, 1) and exists (select 1 from public.agenda_acoes a where a.id = v_id and a.tipo = ''equipe'' and a.depois ->> ''motivo'' = ''ficha_segurada'') then return true;%',
    v_quem);
  perform pg_temp.gravar(v_res);
end
$p0$;

-- ── N. O Roberto na fixture-fase3 ────────────────────────────────────────────────────────────────────────────────────────────────────
do $n$
declare
  v_res     jsonb := '[]'::jsonb;
  c_roberto constant uuid := 'bb000000-0000-4000-8000-000000000002';
  c_joao    constant uuid := 'bb000000-0000-4000-8000-000000000003';
  c_vand    constant uuid := '05000000-0000-4000-8000-000000000069';
  c_lenine  constant uuid := '05000000-0000-4000-8000-000000000074';
  c_f       constant text := 'public._agenda_rotina_ficha(date,timestamptz)';
  c_antes   constant text := '6c3094310bec43147c31996b322a2a6a';
  d04       constant date := date '2026-11-04';   -- a quarta (fora da janela da pergunta dos dias)
  d05       constant date := date '2026-11-05';   -- a quinta (hoje, nas cenas)
  d06       constant date := date '2026-11-06';   -- a sexta (o dia da ficha)
  -- os textos exatos que o dono lê
  c_teto    constant text := 'Não mandei a ficha de sex 06/11 a Roberto (OS-00074 Lenine): em qui 05/11 Roberto já tinha as 2 mensagens do dia. Fale com Roberto.';
  c_teto_1  constant text := 'Não mandei a ficha de sex 06/11 a Roberto (OS-00074 Lenine): em qui 05/11 Roberto já tinha a 1 mensagem do dia. Fale com Roberto.';
  c_teto_3  constant text := 'Não mandei a ficha de sex 06/11 a Roberto (OS-00074 Lenine): em qui 05/11 Roberto já tinha as 3 mensagens do dia. Fale com Roberto.';
  c_teto_qua constant text := 'Não mandei a ficha de qui 05/11 a Roberto (OS-00069 Vanderlei): em qua 04/11 Roberto já tinha as 2 mensagens do dia. Fale com Roberto.';
  c_fone    constant text := 'Não mandei a ficha de sex 06/11 a Roberto (OS-00074 Lenine): Roberto não tem telefone no cadastro. Fale com Roberto.';
  c_janela  constant text := 'Não mandei a ficha de sex 06/11 a Roberto (OS-00074 Lenine): ela não saiu dentro do horário de mandar. Fale com Roberto.';
  c_outro   constant text := 'Não mandei a ficha de sex 06/11 a Roberto (OS-00074 Lenine): o envio foi recusado. Fale com Roberto.';
  -- a mensagem inteira que chega ao WhatsApp do dono (o aviso do gestor: o cabeçalho, a linha e o rodapé)
  c_dono    constant text := E'Agenda — o que eu mudei sozinho:\n• ' || c_teto || E'\n*agenda plano* mostra tudo.';
  -- o plano de amanhã que nasce às 17:20, depois do "como foi" das 17:00 (10 minutos antes do tique das 17:30)
  c_tarde   constant jsonb := '{"17:30": ["plano_amanha"]}';
  -- o plano de amanhã de pé desde antes do dia
  c_cedo    constant jsonb := '{"antes": ["plano_amanha"]}';
  v_h       text;
  v_m       text;
  v_hd      text;   -- o tique seguinte ao da ficha
  v_ha      text;   -- o tique anterior ao da ficha
  p         jsonb;
  n         jsonb;  -- com o corpo novo
  a         jsonb;  -- com o corpo de antes
  x         jsonb;
  y         jsonb;
  v_ig      jsonb := '{}'::jsonb;   -- por cena: o que vai ao técnico e ao dono é igual ao do corpo de antes? (N8)
  v_nov     jsonb := '{}'::jsonb;   -- por cena: quantas ações novas nasceram
  v_txt     text;
  -- (RT-01, 01/12/2026) _agenda_lote_cota tem o bloco da 20270301120600 (o acorde do silêncio que manteve o dia não gasta a vaga da exceção)?
  v_rt01    constant boolean := coalesce((select pp.prosrc like '%-- P1 AGENDA: (RT-01,%' from pg_proc pp
                                           where pp.oid = to_regprocedure('public._agenda_lote_cota(date)')), false);
  v_livre   boolean;   -- N7: a cota de exceção do dia livre (ele respondeu ok; ou, com o RT-01, também calado)
begin
  if coalesce(current_setting('agenda_teste.fase3', true), '') = '' then
    insert into _resultado values ('N0–N8 (fixture-fase3)', true, 'PULADO: sem agenda_teste.fase3 (rode pela bancada)');
    return;
  end if;
  begin
  execute current_setting('agenda_teste.fase3');
  update public.agenda_config set modo_equipe = 'ligado', modo_dias = 'ligado' where id;

  v_txt := (select string_agg(format('%s %s %s %s', py.name, al.dia, al.turno, so.service_order_number), ', ' order by py.name, al.dia, al.turno)
              from public.agenda_alocacoes al join public.service_orders so on so.id = al.service_order_id join public.payees py on py.id = al.payee_id
             where al.payee_id in (c_roberto, c_joao) and al.dia in (d04, d05, d06) and al.estado in ('publicada', 'fixada') and al.tipo <> 'reserva');
  v_res := pg_temp.ok(v_res, 'N0 o ponto de partida: o teto de proativas 2, o "como foi" às 17:00, a pergunta dos dias às 16:45, a ficha às 19:30, a equipe e a pergunta dos dias ligadas, a vigia ligada; o Roberto na rotina, com telefone, na qua 04 e na qui 05/11 o dia todo no Vanderlei (OS-00069) e SEM plano na sex 06/11 (as cenas o criam); o João fora da rotina e sem telefone, com plano na sex 06/11 no Lenine (OS-00074); nenhuma ação de ficha segurada e nenhuma mensagem à equipe; a função viva é a nova',
    (select cfg.equipe_proativas_dia_max = 2 and cfg.equipe_hora_como_foi = time '17:00' and cfg.equipe_hora_dias = time '16:45'
            and cfg.equipe_hora_ficha = time '19:30' and cfg.equipe_janela_fim = time '20:00' and cfg.modo_equipe = 'ligado' and cfg.modo_dias = 'ligado'
            and cfg.modo_vigia = 'ligado' and cfg.equipe_silencio_acao = 'tirar'
       from public.agenda_config cfg)
    and v_txt = 'João 2026-11-04 manha OS-00104, João 2026-11-06 manha OS-00074, '
                || 'Roberto 2026-11-04 manha OS-00069, Roberto 2026-11-04 tarde OS-00069, Roberto 2026-11-05 manha OS-00069, Roberto 2026-11-05 tarde OS-00069'
    and exists (select 1 from public.agenda_equipe_contato c where c.payee_id = c_roberto and c.recebe_rotina and c.parou_em is null)
    and not exists (select 1 from public.agenda_equipe_contato c where c.payee_id = c_joao)
    and public._agenda_equipe_tem_telefone(c_roberto) and not public._agenda_equipe_tem_telefone(c_joao)
    and public.agenda_somar_du(d05, 1) = d06 and public.agenda_somar_du(d04, 1) = d05 and extract(isodow from d05)::int = 4
    and not exists (select 1 from public.agenda_acoes ac where ac.tipo = 'equipe' and ac.depois ->> 'motivo' = 'ficha_segurada')
    and not exists (select 1 from public.agenda_equipe_mensagens)
    and md5(pg_temp.src(c_f)) <> c_antes and md5(pg_temp.sem_blocos(pg_temp.src(c_f), 'P1 AGENDA')) = c_antes,
    v_txt);

  -- ── N1 e N1c. O aviso por teto: duas proativas na fila antes da hora da ficha; o plano de amanhã nasce às 17:20 ──
  foreach v_m in array array['manter', 'tirar'] loop foreach v_h in array array['19:30', '17:45'] loop
    v_ha := to_char(v_h::time - interval '15 minutes', 'HH24:MI');
    v_hd := to_char(v_h::time + interval '15 minutes', 'HH24:MI');
    p := jsonb_build_object('acao', v_m, 'hora_ficha', v_h, 'eventos', c_tarde);
    n := pg_temp.roda('novo', p);
    a := pg_temp.roda('antes', p);
    v_ig := v_ig || jsonb_build_object(format('N1 %s %s', v_m, v_h), pg_temp.igual(n, a));
    v_nov := v_nov || jsonb_build_object(format('N1 %s %s', v_m, v_h), jsonb_array_length(pg_temp.novas(n)));
    x := pg_temp.novas(n) -> 0;
    v_res := pg_temp.ok(v_res, format('N1a (silêncio %s, ficha às %s) antes da hora da ficha o Roberto já tem 2 proativas na fila do dia (%s) e o plano de sex 06/11 nasceu às 17:20; no tique das %s não há ficha nem ação; no tique da ficha ela nasce RECUSADA por teto (a 3ª do dia) e o passo devolve o de sempre',
                                      v_m, v_h, case when v_m = 'manter' then 'a confirmação das 07:45 e o "como foi" das 17:00, sem a ficha' else 'a confirmação das 07:45 e a pergunta dos dias das 16:45' end, v_ha),
      (n #>> array['tiques', v_ha, 'proativas_na_fila'])::int = 2 and n #>> array['tiques', v_ha, 'ficha_do_roberto'] = '-'
      and (n #>> array['tiques', v_ha, 'acoes'])::int = 0
      and n #> array['tiques', v_h, 'ficha'] = jsonb_build_object('dia', d06, 'por_estado', jsonb_build_object('recusada', 1))
      and n #>> array['tiques', v_h, 'ficha_do_roberto'] = 'recusada/teto +ação' and (n #>> array['tiques', v_h, 'proativas_na_fila'])::int = 2
      and n ->> 'linha' = case when v_m = 'manter'
                               then format('07:45 confirmar enfileirada; 09:00 resposta enfileirada; 17:00 como_foi enfileirada; %s ficha recusada/teto', v_h)
                               else format('07:45 confirmar sem_resposta; 16:45 dias enfileirada; %s ficha recusada/teto', v_h) end
      and (n ->> 'erros')::int = 0,
      format('%s | no tique da ficha: %s', n ->> 'linha', n #>> array['tiques', v_h]));
    v_res := pg_temp.ok(v_res, format('N1b (silêncio %s, ficha às %s) no tique da ficha nasce 1 ação: tipo equipe, origem vigia, executada, no dia de hoje, do Roberto, com a OS do dia da ficha (OS-00074) em service_order_id e os_ids; depois com 4 chaves — motivo ficha_segurada, dia 2026-11-06, mensagem (a ficha recusada por teto) e por recusa_teto; sem desfazer e ainda não contada; o TEXTO EXATO, sem "hoje" nem "amanhã"; e a ficha recusada fica ligada a ela (acao_id)', v_m, v_h),
      jsonb_array_length(n -> 'acoes') = 1 and (n #>> array['tiques', v_h, 'acoes_antes'])::int = 0 and (n #>> array['tiques', v_h, 'acoes'])::int = 1
      and x ->> 'texto' = c_teto and x ->> 'tipo' = 'equipe' and x ->> 'origem' = 'vigia' and (x ->> 'executada')::boolean
      and x ->> 'dia' = '2026-11-05' and x ->> 'pessoa' = 'Roberto' and x ->> 'os' = 'OS-00074' and x ->> 'os_ids' = 'OS-00074'
      and x ->> 'chaves' = 'dia,mensagem,motivo,por' and x ->> 'motivo' = 'ficha_segurada' and x ->> 'dia_da_ficha' = '2026-11-06'
      and x ->> 'por' = 'recusa_teto' and x ->> 'mensagem' = 'ficha recusada/teto' and (x ->> 'ligada')::boolean
      and x ->> 'contada' is null and not (x ->> 'desfazivel')::boolean and (x ->> 'letras')::int <= 400
      and x ->> 'texto' !~* '\m(hoje|amanhã|ontem)\M',
      x::text);
    v_res := pg_temp.ok(v_res, format('N1d (silêncio %s, ficha às %s) quem leva ao dono a enxerga: _agenda_aviso_mudancas traz a ação, sozinha no grupo dela, com o texto como foi gravado; _agenda_e_excecao devolve true no dia e no dia da ficha; o tique seguinte (%s) NÃO cria a 2ª (1 ação, o passo devolve vazio)', v_m, v_h, v_hd),
      (x ->> 'no_aviso')::boolean and (x ->> 'excecao_no_dia')::boolean and (x ->> 'excecao_no_dia_da_ficha')::boolean
      and (n #>> array['tiques', v_hd, 'acoes'])::int = 1 and (n #>> array['tiques', v_hd, 'acoes_antes'])::int = 1
      and n #> array['tiques', v_hd, 'ficha'] = jsonb_build_object('dia', d06, 'por_estado', '{}'::jsonb)
      and (n #>> array['tiques', v_hd, 'registros_de_erro'])::int = 0,
      format('no aviso %s | exceção no dia %s, no dia da ficha %s | tique seguinte: %s', x ->> 'no_aviso', x ->> 'excecao_no_dia', x ->> 'excecao_no_dia_da_ficha',
             n #>> array['tiques', v_hd]));
    v_res := pg_temp.ok(v_res, format('N1c (silêncio %s, ficha às %s) o CONTROLE: o mesmo cenário com o corpo de antes (o vivo sem os 2 blocos, md5 6c309431…) — a ficha nasce recusada por teto do mesmo jeito e NENHUMA ação nasce (a recusa calada de 26/11); a ficha fica sem acao_id', v_m, v_h),
      a ->> 'md5_do_corpo' = c_antes and n ->> 'md5_do_corpo' <> c_antes
      and jsonb_array_length(a -> 'acoes') = 0 and (a #>> array['tiques', v_h, 'acoes'])::int = 0 and (a #>> array['tiques', v_hd, 'acoes'])::int = 0
      and a #> array['tiques', v_h, 'ficha'] = jsonb_build_object('dia', d06, 'por_estado', jsonb_build_object('recusada', 1))
      and a #>> array['tiques', v_h, 'ficha_do_roberto'] = 'recusada/teto' and a ->> 'linha' = n ->> 'linha' and (a ->> 'erros')::int = 0,
      format('corpo %s | %s | ações %s | ficha %s', a ->> 'md5_do_corpo', a ->> 'linha', jsonb_array_length(a -> 'acoes'), a #>> array['tiques', v_h, 'ficha_do_roberto']));
  end loop; end loop;

  -- ── N2. O aviso pelo "como foi" das 17:00 que levava a ficha e nasceu recusado ──
  foreach v_h in array array['19:30', '17:45'] loop
    v_hd := to_char(v_h::time + interval '15 minutes', 'HH24:MI');
    -- N2a: o telefone some do cadastro às 12:00 (10 minutos antes do tique das 16:45, o primeiro da tarde), com o plano de amanhã de pé
    p := jsonb_build_object('hora_ficha', v_h, 'eventos', c_cedo || '{"16:45": ["tira_telefone"]}'::jsonb);
    n := pg_temp.roda('novo', p);
    a := pg_temp.roda('antes', p);
    v_ig := v_ig || jsonb_build_object(format('N2a %s', v_h), pg_temp.igual(n, a));
    v_nov := v_nov || jsonb_build_object(format('N2a %s', v_h), jsonb_array_length(pg_temp.novas(n)));
    x := pg_temp.novas(n) -> 0;
    v_res := pg_temp.ok(v_res, format('N2a (ficha às %s) o "como foi" das 17:00 levava a ficha de sex 06/11 e nasceu RECUSADO por falta de telefone: às 17:00 nenhuma ação (o aviso só nasce na hora da ficha); na hora da ficha a rotina não registra linha ''ficha'' (o fluxo de antes) e nasce 1 ação com por recusa_sem_telefone, ligada ao "como foi", com o texto exato; o tique seguinte não cria a 2ª. Com o corpo de antes: nenhuma ação', v_h),
      n ->> 'linha' = '07:45 confirmar enfileirada; 09:00 resposta enfileirada; 17:00 como_foi recusada/sem_telefone (leva a ficha de 06/11)'
      and (n #>> '{tiques,17:00,acoes}')::int = 0 and (n #>> '{tiques,17:15,acoes}')::int = 0
      and n #> array['tiques', v_h, 'ficha'] = jsonb_build_object('dia', d06, 'por_estado', '{}'::jsonb)
      and n #>> array['tiques', v_h, 'ficha_do_roberto'] = '-' and (n #>> array['tiques', v_h, 'acoes'])::int = 1 and (n #>> array['tiques', v_hd, 'acoes'])::int = 1
      and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_fone and x ->> 'por' = 'recusa_sem_telefone'
      and x ->> 'mensagem' = 'como_foi recusada/sem_telefone' and (x ->> 'ligada')::boolean and x ->> 'dia_da_ficha' = '2026-11-06'
      and x ->> 'chaves' = 'dia,mensagem,motivo,por' and x ->> 'os' = 'OS-00074' and (x ->> 'no_aviso')::boolean and (x ->> 'excecao_no_dia')::boolean
      and (n ->> 'erros')::int = 0 and jsonb_array_length(a -> 'acoes') = 0 and a ->> 'linha' = n ->> 'linha',
      format('%s | %s', n ->> 'linha', x::text));
  end loop;
  -- N2b: por teto, com duas proativas antes das 17:00 (a confirmação e a pergunta dos dias registrada às 16:50)
  p := jsonb_build_object('hora_ficha', '17:45', 'eventos', c_cedo || '{"17:00": ["dias_a_mao"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N2b', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N2b', jsonb_array_length(pg_temp.novas(n)));
  x := pg_temp.novas(n) -> 0;
  v_res := pg_temp.ok(v_res, 'N2b (ficha às 17:45) o "como foi" das 17:00 que levava a ficha é a 3ª proativa do dia (a confirmação e a pergunta dos dias antes) e nasce RECUSADO por teto: na hora da ficha, nenhuma linha ''ficha'' e 1 ação com por recusa_teto, ligada ao "como foi", com o texto exato. Com o corpo de antes: nenhuma ação',
    n ->> 'linha' = '07:45 confirmar enfileirada; 09:00 resposta enfileirada; 16:50 dias enfileirada; 17:00 como_foi recusada/teto (leva a ficha de 06/11)'
    and (n #>> '{tiques,17:30,acoes}')::int = 0 and n #>> '{tiques,17:45,ficha_do_roberto}' = '-' and (n #>> '{tiques,17:45,acoes}')::int = 1
    and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_teto and x ->> 'por' = 'recusa_teto' and x ->> 'mensagem' = 'como_foi recusada/teto'
    and (x ->> 'ligada')::boolean and (x ->> 'no_aviso')::boolean and (n ->> 'erros')::int = 0 and jsonb_array_length(a -> 'acoes') = 0,
    format('%s | %s', n ->> 'linha', x ->> 'texto'));
  -- N2c: o limite em 1 (o CHECK aceita de 1 a 3): a confirmação gasta a única vaga
  p := jsonb_build_object('hora_ficha', '17:45', 'teto', 1, 'eventos', c_cedo);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N2c', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N2c', jsonb_array_length(pg_temp.novas(n)));
  x := pg_temp.novas(n) -> 0;
  v_res := pg_temp.ok(v_res, 'N2c (ficha às 17:45, o limite do dia em 1) a confirmação das 07:45 gasta a única vaga e o "como foi" das 17:00 com a ficha nasce recusado por teto: o texto lê o número da configuração e fica no singular — "já tinha a 1 mensagem do dia"',
    n ->> 'linha' = '07:45 confirmar enfileirada; 09:00 resposta enfileirada; 17:00 como_foi recusada/teto (leva a ficha de 06/11)'
    and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_teto_1 and x ->> 'por' = 'recusa_teto' and (n ->> 'erros')::int = 0
    and jsonb_array_length(a -> 'acoes') = 0,
    format('%s | %s', n ->> 'linha', x ->> 'texto'));
  -- N2d: o limite em 3: a confirmação, a pergunta dos dias (às 16:45 ela cabe: 1 na fila + 1 prevista < 3) e o "como foi" sem a ficha; o
  -- plano de amanhã nasce às 17:20 e a ficha é a 4ª
  p := jsonb_build_object('hora_ficha', '17:45', 'teto', 3, 'eventos', c_tarde);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N2d', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N2d', jsonb_array_length(pg_temp.novas(n)));
  x := pg_temp.novas(n) -> 0;
  v_res := pg_temp.ok(v_res, 'N2d (ficha às 17:45, o limite do dia em 3) com 3 proativas antes (a confirmação, a pergunta dos dias e o "como foi" sem a ficha), a ficha de sex 06/11 é a 4ª e nasce recusada por teto: "já tinha as 3 mensagens do dia"',
    n ->> 'linha' = '07:45 confirmar enfileirada; 09:00 resposta enfileirada; 16:45 dias enfileirada; 17:00 como_foi enfileirada; 17:45 ficha recusada/teto'
    and (n #>> '{tiques,17:30,proativas_na_fila}')::int = 3
    and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_teto_3 and x ->> 'por' = 'recusa_teto' and x ->> 'mensagem' = 'ficha recusada/teto'
    and (n ->> 'erros')::int = 0 and jsonb_array_length(a -> 'acoes') = 0,
    format('%s | %s', n ->> 'linha', x ->> 'texto'));
  -- N2e: outro motivo qualquer (a rotina não cria essa linha: quem saiu da rotina nem tem a ficha registrada; aqui a linha é posta à mão)
  p := jsonb_build_object('hora_ficha', '17:45', 'eventos', '{"antes": ["plano_amanha", "tira_hoje"], "17:45": ["ficha_a_mao_parou"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N2e', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N2e', jsonb_array_length(pg_temp.novas(n)));
  x := pg_temp.novas(n) -> 0;
  v_res := pg_temp.ok(v_res, 'N2e qualquer outro motivo de recusa (uma ficha de sex 06/11 registrada à mão como recusada por "parou": pela rotina esse caso não nasce) cai na frase geral, sem ramo próprio: "o envio foi recusado", com por recusa_parou',
    jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_outro and x ->> 'por' = 'recusa_parou' and x ->> 'mensagem' = 'ficha recusada/parou'
    and (x ->> 'ligada')::boolean and (n ->> 'erros')::int = 0 and jsonb_array_length(a -> 'acoes') = 0,
    format('%s | %s', n ->> 'linha', x ->> 'texto'));

  -- ── N3. O aviso pela fila velha: a ficha entra na fila e não sai até o fim do horário ──
  foreach v_h in array array['19:30', '17:45'] loop
    p := jsonb_build_object('hora_ficha', v_h, 'zap_fora_desde', v_h, 'mais_tiques', '["19:45", "20:00", "20:15"]'::jsonb,
                            'eventos', '{"antes": ["plano_amanha", "tira_hoje"]}'::jsonb);
    n := pg_temp.roda('novo', p);
    a := pg_temp.roda('antes', p);
    v_ig := v_ig || jsonb_build_object(format('N3 %s', v_h), pg_temp.igual(n, a));
    v_nov := v_nov || jsonb_build_object(format('N3 %s', v_h), jsonb_array_length(pg_temp.novas(n)));
    x := pg_temp.novas(n) -> 0;
    v_res := pg_temp.ok(v_res, format('N3 (ficha às %s) a ficha de sex 06/11 entra na fila na hora dela (a 2ª do dia, depois da pergunta dos dias) e o WhatsApp não manda mais nada: até as 19:45 ela segue enfileirada e não há ação; no tique das 20:00 (o fim do horário de mandar) a fila velha a derruba por janela e, no MESMO tique, o passo da ficha (que roda a cada tique até a meia-noite) grava 1 ação com por recusa_janela e o texto exato; às 20:15 não nasce a 2ª. Com o corpo de antes: nenhuma ação', v_h),
      n #>> array['tiques', v_h, 'ficha_do_roberto'] = 'enfileirada' and (n #>> array['tiques', v_h, 'acoes'])::int = 0
      and n #>> '{tiques,19:45,ficha_do_roberto}' = 'enfileirada' and (n #>> '{tiques,19:45,acoes}')::int = 0
      and (n #>> '{tiques,20:00,fila_velha,canceladas}')::int = 1 and n #>> '{tiques,20:00,ficha_do_roberto}' = 'recusada/janela +ação'
      and (n #>> '{tiques,20:00,acoes_antes}')::int = 0 and (n #>> '{tiques,20:00,acoes}')::int = 1
      and n #> '{tiques,20:00,ficha}' = jsonb_build_object('dia', d06, 'por_estado', '{}'::jsonb)
      and (n #>> '{tiques,20:15,acoes}')::int = 1
      and n ->> 'linha' = format('16:45 dias enfileirada; %s ficha recusada/janela', v_h)
      and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_janela and x ->> 'por' = 'recusa_janela' and x ->> 'mensagem' = 'ficha recusada/janela'
      and (x ->> 'ligada')::boolean and (x ->> 'no_aviso')::boolean and (x ->> 'excecao_no_dia_da_ficha')::boolean and (n ->> 'erros')::int = 0
      and jsonb_array_length(a -> 'acoes') = 0 and a #>> '{tiques,20:00,ficha_do_roberto}' = 'recusada/janela',
      format('%s | 19:45: %s | 20:00: %s | %s', n ->> 'linha', n #>> '{tiques,19:45,ficha_do_roberto}', n #>> '{tiques,20:00}', x ->> 'texto'));
  end loop;

  -- ── N4. O dia sem pergunta dos dias: a quarta 04/11; o plano de quinta sai antes do dia e volta às 17:20, depois do "como foi" ──
  foreach v_h in array array['19:30', '17:45'] loop
    p := jsonb_build_object('hora_ficha', v_h, 'dia', d04, 'os_amanha', c_vand, 'eventos', '{"antes": ["tira_amanha"], "17:30": ["plano_amanha"]}'::jsonb);
    n := pg_temp.roda('novo', p);
    a := pg_temp.roda('antes', p);
    v_ig := v_ig || jsonb_build_object(format('N4 %s', v_h), pg_temp.igual(n, a));
    v_nov := v_nov || jsonb_build_object(format('N4 %s', v_h), jsonb_array_length(pg_temp.novas(n)));
    x := pg_temp.novas(n) -> 0;
    v_res := pg_temp.ok(v_res, format('N4 (ficha às %s) num dia SEM pergunta dos dias (qua 04/11, fora da janela dela: nenhuma linha ''dias''), com ''manter'' e ele calado: a confirmação das 07:45 e o "como foi" das 17:00 (sem a ficha: às 17:00 ele não tinha plano na quinta) são as 2 do dia; o plano de qui 05/11 nasce às 17:20 e a ficha é a 3ª, recusada por teto; nasce a ação, com os dias por extenso. Com o corpo de antes: nenhuma ação (a recusa calada)', v_h),
      extract(isodow from d04)::int = 3 and n ->> 'amanha' = '2026-11-05'
      and n ->> 'linha' = format('07:45 confirmar enfileirada; 09:00 resposta enfileirada; 17:00 como_foi enfileirada; %s ficha recusada/teto', v_h)
      and n ->> 'linha' not like '%dias%'
      and (n #>> '{tiques,17:15,proativas_na_fila}')::int = 2 and n #>> array['tiques', v_h, 'ficha_do_roberto'] = 'recusada/teto +ação'
      and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_teto_qua and x ->> 'por' = 'recusa_teto' and x ->> 'dia' = '2026-11-04'
      and x ->> 'dia_da_ficha' = '2026-11-05' and x ->> 'os' = 'OS-00069' and (x ->> 'ligada')::boolean and (x ->> 'no_aviso')::boolean
      and (x ->> 'excecao_no_dia')::boolean and (x ->> 'excecao_no_dia_da_ficha')::boolean and (n ->> 'erros')::int = 0
      and jsonb_array_length(a -> 'acoes') = 0 and a ->> 'linha' = n ->> 'linha',
      format('%s | %s', n ->> 'linha', x ->> 'texto'));
  end loop;

  -- ── N5. NÃO avisa ──
  -- N5a: a ficha recusada por veto (a regra da ficha liberada diz "não" para sex 06/11): só a ação de antes
  p := jsonb_build_object('hora_ficha', '17:45', 'eventos', '{"antes": ["plano_amanha", "tira_hoje", "veta_amanha"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N5a', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N5a', jsonb_array_length(pg_temp.novas(n)));
  v_res := pg_temp.ok(v_res, 'N5a a ficha de sex 06/11 recusada por VETO: só a ação de antes (a do ramo do veto: "Não mandei a ficha… o dia é pela minha estimativa…", por sem_pergunta), 1 no total, sem a 2ª — nem no tique da ficha nem no seguinte. Igual ao corpo de antes',
    n #>> '{tiques,17:45,ficha_do_roberto}' = 'recusada/veto +ação' and (n #>> '{tiques,17:45,acoes}')::int = 1 and (n #>> '{tiques,18:00,acoes}')::int = 1
    and jsonb_array_length(n -> 'acoes') = 1 and jsonb_array_length(pg_temp.novas(n)) = 0
    and n #>> '{acoes,0,por}' = 'sem_pergunta' and n #>> '{acoes,0,mensagem}' = 'ficha recusada/veto'
    and n #>> '{acoes,0,texto}' like 'Não mandei a ficha de sex 06/11 a Roberto (%): o dia é pela minha estimativa e não consegui te perguntar antes. Fale com Roberto.'
    and n -> 'acoes' = a -> 'acoes' and (n ->> 'erros')::int = 0,
    format('%s | %s', n ->> 'linha', n #>> '{acoes,0,texto}'));
  -- N5b: a recusa por modo (a ficha na fila, o dono põe a equipe em teste às 19:35 e volta a ligar às 19:50)
  p := jsonb_build_object('hora_ficha', '19:30', 'zap_fora_desde', '19:30', 'mais_tiques', '["20:00"]'::jsonb,
                          'eventos', '{"antes": ["plano_amanha", "tira_hoje"], "19:45": ["sombra"], "20:00": ["ligado"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N5b', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N5b', jsonb_array_length(pg_temp.novas(n)));
  v_res := pg_temp.ok(v_res, 'N5b a recusa por MODO: a ficha de sex 06/11 está na fila, o dono põe a equipe em teste e a fila velha a derruba por modo; com a equipe de volta a ligado, o tique das 20:00 não avisa (foi o dono que desligou): nenhuma ação',
    n #>> '{tiques,19:30,ficha_do_roberto}' = 'enfileirada' and n #>> '{tiques,19:45,ficha_do_roberto}' = 'recusada/modo'
    and n #>> '{tiques,20:00,ficha_do_roberto}' = 'recusada/modo' and jsonb_array_length(n -> 'acoes') = 0
    and (select cfg.modo_equipe = 'ligado' from public.agenda_config cfg) and (n ->> 'erros')::int = 0,
    n ->> 'linha');
  -- N5c: a equipe em teste na hora da ficha (o "como foi" já recusado por telefone, em ligado); avisa quando a equipe volta a ligado
  p := jsonb_build_object('hora_ficha', '17:45', 'mais_tiques', '["18:15"]'::jsonb,
                          'eventos', c_cedo || '{"16:45": ["tira_telefone"], "17:45": ["sombra"], "18:15": ["ligado"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N5c', pg_temp.igual(n, a));
  x := pg_temp.novas(n) -> 0;
  v_res := pg_temp.ok(v_res, 'N5c com a equipe em TESTE (sombra) na hora da ficha, nada: o "como foi" que levava a ficha já estava recusado por telefone (em ligado) e os tiques das 17:45 e das 18:00, em teste, não gravam ação; quando a equipe volta a ligado (18:15), o mesmo dia ainda avisa — 1 ação, uma só',
    n #>> '{tiques,17:00,acoes}' = '0' and (n #>> '{tiques,17:45,acoes}')::int = 0 and (n #>> '{tiques,18:00,acoes}')::int = 0
    and (n #>> '{tiques,18:15,acoes}')::int = 1 and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_fone and x ->> 'por' = 'recusa_sem_telefone'
    and n ->> 'linha' like '%17:00 como_foi recusada/sem_telefone (leva a ficha de 06/11)%' and (n ->> 'erros')::int = 0
    and jsonb_array_length(a -> 'acoes') = 0,
    format('%s | 17:45 %s, 18:00 %s, 18:15 %s', n ->> 'linha', n #>> '{tiques,17:45,acoes}', n #>> '{tiques,18:00,acoes}', n #>> '{tiques,18:15,acoes}'));
  -- N5d: o plano de amanhã cancelado depois da recusa (às 17:35)
  p := jsonb_build_object('hora_ficha', '17:45', 'eventos', c_cedo || '{"16:45": ["tira_telefone"], "17:45": ["tira_amanha"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N5d', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N5d', jsonb_array_length(pg_temp.novas(n)));
  v_res := pg_temp.ok(v_res, 'N5d o plano de sex 06/11 é cancelado depois da recusa (o "como foi" recusado às 17:00; o dono tira o dia às 17:35): não há mais serviço a avisar — nenhuma ação',
    n ->> 'linha' = '07:45 confirmar enfileirada; 09:00 resposta enfileirada; 17:00 como_foi recusada/sem_telefone (leva a ficha de 06/11)'
    and jsonb_array_length(n -> 'acoes') = 0 and (n #>> '{tiques,18:00,acoes}')::int = 0 and (n ->> 'erros')::int = 0,
    n ->> 'linha');
  -- N5e: outra mensagem não recusada leva a ficha do mesmo dia (o "como foi" enfileirado com a ficha; uma linha 'ficha' recusada posta à mão)
  p := jsonb_build_object('hora_ficha', '17:45', 'eventos', c_cedo || '{"17:45": ["ficha_a_mao_teto"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N5e', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N5e', jsonb_array_length(pg_temp.novas(n)));
  v_res := pg_temp.ok(v_res, 'N5e a ficha de sex 06/11 recusada (uma linha posta à mão) mas OUTRA mensagem não recusada a levou (o "como foi" das 17:00, enfileirado com a ficha): ele recebeu a ficha — nenhuma ação',
    n ->> 'linha' like '%17:00 como_foi enfileirada (leva a ficha de 06/11)%' and n ->> 'linha' like '%17:35 ficha recusada/teto'
    and jsonb_array_length(n -> 'acoes') = 0 and (n #>> '{tiques,18:00,acoes}')::int = 0 and (n ->> 'erros')::int = 0,
    n ->> 'linha');
  -- N5f: a pessoa já tem a ação daquele dia (posta à mão, como a do veto: por paga)
  p := jsonb_build_object('hora_ficha', '17:45', 'eventos', c_cedo || '{"16:45": ["tira_telefone"], "17:45": ["acao_a_mao"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N5f', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N5f', jsonb_array_length(pg_temp.novas(n)));
  v_res := pg_temp.ok(v_res, 'N5f a pessoa JÁ TEM a ação de ficha segurada daquele dia (posta à mão, por paga): o "como foi" recusado não ganha uma 2ª — 1 ação, a de antes',
    jsonb_array_length(n -> 'acoes') = 1 and n #>> '{acoes,0,por}' = 'paga' and jsonb_array_length(pg_temp.novas(n)) = 0
    and (n #>> '{tiques,17:45,acoes}')::int = 1 and (n #>> '{tiques,18:00,acoes}')::int = 1 and (n ->> 'erros')::int = 0,
    format('%s | %s', n ->> 'linha', n #>> '{acoes,0,por}'));
  -- N5g: a recusa por veto SEM ação (o dono segurou a ficha e sabe): uma linha de veto posta à mão
  p := jsonb_build_object('hora_ficha', '17:45', 'eventos', '{"antes": ["plano_amanha", "tira_hoje"], "17:45": ["ficha_a_mao_veto"]}'::jsonb);
  n := pg_temp.roda('novo', p);
  a := pg_temp.roda('antes', p);
  v_ig := v_ig || jsonb_build_object('N5g', pg_temp.igual(n, a));
  v_nov := v_nov || jsonb_build_object('N5g', jsonb_array_length(pg_temp.novas(n)));
  v_res := pg_temp.ok(v_res, 'N5g a ficha recusada por veto e SEM ação (o caso de o dono ter segurado a ficha: ele já sabe; a linha é posta à mão): o bloco não cria ação para o veto — nenhuma',
    n ->> 'linha' like '%17:35 ficha recusada/veto' and jsonb_array_length(n -> 'acoes') = 0 and (n #>> '{tiques,18:00,acoes}')::int = 0 and (n ->> 'erros')::int = 0,
    n ->> 'linha');

  -- ── N6. A falha do aviso não desfaz o passo: o João entra na rotina (com telefone); a ficha dele sai no MESMO tique em que a do Roberto é recusada ──
  foreach v_h in array array['19:30', '17:45'] loop
    v_hd := to_char(v_h::time + interval '15 minutes', 'HH24:MI');
    v_ha := to_char(v_h::time + interval '30 minutes', 'HH24:MI');
    p := jsonb_build_object('hora_ficha', v_h, 'mais_tiques', jsonb_build_array(v_ha),
                            'eventos', jsonb_build_object('antes', '["joao_na_rotina"]'::jsonb, '17:30', '["plano_amanha"]'::jsonb,
                                                          v_h, '["falha_liga"]'::jsonb, v_ha, '["falha_desliga"]'::jsonb));
    n := pg_temp.roda('novo', p);
    a := pg_temp.roda('antes', p);
    v_ig := v_ig || jsonb_build_object(format('N6 %s', v_h), pg_temp.igual(n, a));
    v_res := pg_temp.ok(v_res, format('N6a (ficha às %s) com o insert da ação forçado a FALHAR (um gatilho de teste), no tique da ficha: a ficha do João é ENFILEIRADA e fica na fila, a do Roberto fica registrada como recusada por teto (sem acao_id), o passo devolve o retorno de antes ({dia, por_estado: 1 enfileirada e 1 recusada}), a rotina NÃO conta erro (0 falhas) e nasce 1 registro em app_error_logs (agenda, rotina:ficha:aviso); nenhuma ação', v_h),
      n #> array['tiques', v_h, 'ficha'] = jsonb_build_object('dia', d06, 'por_estado', jsonb_build_object('enfileirada', 1, 'recusada', 1))
      and n #> array['tiques', v_h, 'ficha'] = a #> array['tiques', v_h, 'ficha']
      and n #>> array['tiques', v_h, 'ficha_do_joao'] = 'enfileirada na fila' and n #>> array['tiques', v_h, 'ficha_do_roberto'] = 'recusada/teto'
      and (n #>> array['tiques', v_h, 'erros'])::int = 0 and n #> array['tiques', v_h, 'falhas'] = '[]'::jsonb
      and (n #>> array['tiques', v_h, 'acoes'])::int = 0 and (n #>> array['tiques', v_h, 'registros_de_erro'])::int = 1
      and (n #>> array['tiques', to_char(v_h::time - interval '15 minutes', 'HH24:MI'), 'registros_de_erro'])::int = 0
      and (a #>> array['tiques', v_h, 'registros_de_erro'])::int = 0 and a #>> array['tiques', v_h, 'ficha_do_joao'] = 'enfileirada na fila',
      format('Roberto: %s | João: %s | no tique da ficha: %s', n ->> 'linha', n ->> 'linha_do_joao', n #>> array['tiques', v_h]));
    x := pg_temp.novas(n) -> 0;
    v_res := pg_temp.ok(v_res, format('N6b (ficha às %s) no tique seguinte (%s) a falha se repete e só soma no mesmo registro (2 ocorrências), sem ação e sem erro na rotina; tirada a falha, o tique das %s grava o aviso (1 ação, o texto exato, a ficha do Roberto ligada a ela) e a ficha do João continua enfileirada: nada do passo se perdeu', v_h, v_hd, v_ha),
      (n #>> array['tiques', v_hd, 'registros_de_erro'])::int = 2 and (n #>> array['tiques', v_hd, 'acoes'])::int = 0 and (n #>> array['tiques', v_hd, 'erros'])::int = 0
      and (n #>> array['tiques', v_ha, 'acoes'])::int = 1 and (n #>> array['tiques', v_ha, 'registros_de_erro'])::int = 2
      and n #>> array['tiques', v_ha, 'ficha_do_roberto'] = 'recusada/teto +ação' and n #>> array['tiques', v_ha, 'ficha_do_joao'] = 'enfileirada na fila'
      and jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_teto and x ->> 'por' = 'recusa_teto' and x ->> 'pessoa' = 'Roberto'
      and (n ->> 'erros')::int = 0 and jsonb_array_length(a -> 'acoes') = 0,
      format('%s: %s | %s: %s | %s', v_hd, n #>> array['tiques', v_hd], v_ha, n #>> array['tiques', v_ha], x ->> 'texto'));
  end loop;
  -- o registro de erro como ficou (numa cena só, sem desfazer antes de ler)
  begin
    perform pg_temp.cena(jsonb_build_object('hora_ficha', '17:45',
              'eventos', '{"antes": ["joao_na_rotina"], "17:30": ["plano_amanha"], "17:45": ["falha_liga"]}'::jsonb));
    select jsonb_agg(jsonb_build_object('source', e.source, 'level', e.level, 'context', e.context, 'action', e.action, 'message', e.message,
                                        'occurrences', e.occurrences, 'passo', e.details ->> 'passo', 'sqlstate', e.details ->> 'sqlstate',
                                        'p_hoje', e.details ->> 'p_hoje', 'tem_p_agora', e.details ? 'p_agora', 'aberto', e.resolved_at is null))
      into x from public.app_error_logs e where e.context = 'agenda' and e.action = 'rotina:ficha:aviso';
    raise exception 'desfaz' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  v_res := pg_temp.ok(v_res, 'N6c o registro da falha em app_error_logs, na forma da casa: 1 linha aberta, source db, level error, context agenda, action rotina:ficha:aviso, a mensagem "rotina da agenda, passo ficha, aviso da ficha que não saiu: <o erro>" e, nos detalhes, o passo, o sqlstate, o dia e a hora do tique; 2 ocorrências (o tique da ficha e o seguinte)',
    jsonb_array_length(x) = 1 and x #>> '{0,source}' = 'db' and x #>> '{0,level}' = 'error' and x #>> '{0,context}' = 'agenda'
    and x #>> '{0,action}' = 'rotina:ficha:aviso' and x #>> '{0,message}' = 'rotina da agenda, passo ficha, aviso da ficha que não saiu: falha forçada do aviso (N6)'
    and x #>> '{0,passo}' = 'ficha' and x #>> '{0,sqlstate}' = 'P0077' and x #>> '{0,p_hoje}' = '2026-11-05' and (x #>> '{0,tem_p_agora}')::boolean
    and (x #>> '{0,occurrences}')::int = 2 and (x #>> '{0,aberto}')::boolean,
    x::text);

  -- ── N7. A hora em que o dono recebe: o aviso do gestor (agenda_aviso_pecas) como em produção ──
  foreach v_h in array array['17:45', '19:30'] loop foreach v_m in array array['ok', 'calado'] loop
    -- a manhã: 'ok' = ele responde ok às 08:50 (nenhum acorde no dia: a cota de exceção livre); 'calado' = o "Mantive o dia dele" das
    -- 09:00 sai e é contado (a cota de exceção do dia gasta; com o RT-01, livre). A manhã seguinte repete a mesma coisa.
    v_livre := v_m = 'ok' or v_rt01;
    p := jsonb_build_object('hora_ficha', v_h, 'mais_tiques', '["17:45", "18:00", "19:15", "19:30", "19:45"]'::jsonb,
                            'pecas', '["17:30", "17:45", "18:00", "19:15", "19:30", "19:45"]'::jsonb, 'manha_seguinte', v_m,
                            'manda', '["18:00"]'::jsonb,
                            'eventos', jsonb_build_object('antes', '["aviso_de_producao"]'::jsonb, '17:30', '["plano_amanha"]'::jsonb)
                                       || case when v_m = 'ok' then '{"09:00": ["ok"]}'::jsonb else '{}'::jsonb end);
    n := pg_temp.roda('novo', p);
    a := pg_temp.roda('antes', p);
    v_ig := v_ig || jsonb_build_object(format('N7 %s %s', v_h, v_m), pg_temp.igual(n, a));
    x := pg_temp.novas(n) -> 0;
    y := n -> 'pecas';
    v_res := pg_temp.ok(v_res, format('N7a (ficha às %s; de manhã %s) a cena: o lote ligado e 1 exceção por dia, como em produção; %s; a ficha de sex 06/11 nasce recusada por teto no tique das %s e a ação nasce nele (antes dele o aviso do gestor não tem nada a contar); com o corpo de antes o aviso nunca tem o que contar',
                                      v_h, case when v_m = 'ok' then 'ele responde ok' else 'ele não responde' end,
                                      case when v_m = 'ok' then 'nenhum acorde no dia, a cota de exceção de hoje livre (1)'
                                           when v_rt01 then 'o "Mantive o dia dele" das 09:00 saiu e foi contado, mas não gasta a cota de exceção de hoje (RT-01): livre (1)'
                                           else 'o "Mantive o dia dele" das 09:00 saiu e foi contado: a cota de exceção de hoje gasta (0)' end, v_h),
      jsonb_array_length(n -> 'acoes') = 1 and x ->> 'texto' = c_teto and x ->> 'por' = 'recusa_teto'
      and (n ->> 'acordes_contados')::int = case when v_m = 'ok' then 0 else 1 end and (n ->> 'cota')::int = case when v_livre then 1 else 0 end
      and (n #>> array['tiques', v_h, 'acoes'])::int = 1 and (n #>> array['tiques', to_char(v_h::time - interval '15 minutes', 'HH24:MI'), 'acoes'])::int = 0
      and y -> '17:30' = '{"avisar": false, "motivo": "nada_mudou"}'::jsonb
      and not exists (select 1 from jsonb_each(a -> 'pecas') e where e.value <> '{"avisar": false, "motivo": "nada_mudou"}'::jsonb)
      and (n ->> 'erros')::int = 0,
      format('acordes contados no dia %s, cota %s | %s', n ->> 'acordes_contados', n ->> 'cota', n ->> 'linha'));
    if v_h = '17:45' then
      v_res := pg_temp.ok(v_res, format('N7b (ficha às 17:45; de manhã %s) NO DIA: às 17:45 o aviso espera o fechamento (a pausa de 17:25 a 18:00); %s; às 19:30 e depois a janela do aviso está fechada (fora_da_janela)',
                                        case when v_m = 'ok' then 'ele responde ok: cota livre' when v_rt01 then 'ele não responde: cota livre (RT-01)'
                                             else 'ele não responde: cota gasta' end,
                                        case when v_livre then 'às 18:00 o aviso SAI, com 1 linha — o texto da ação, como foi gravado — e continua saindo até as 19:15 se ninguém o mandar'
                                             else 'às 18:00 e às 19:15 NÃO sai: {avisar false, motivo cota}, com 1 exceção esperando' end),
        y -> '17:45' = '{"avisar": false, "motivo": "fechamento", "pendentes": 1}'::jsonb
        and case when v_livre
                 then (y #>> '{18:00,avisar}')::boolean and jsonb_array_length(y #> '{18:00,mudancas}') = 1 and y #>> '{18:00,mudancas,0,texto}' = c_teto
                      and y #>> '{18:00,cabecalho}' = 'Agenda — o que eu mudei sozinho:' and (y #>> '{19:15,avisar}')::boolean
                      and y #>> '{19:15,mudancas,0,texto}' = c_teto
                 else y -> '18:00' = '{"avisar": false, "motivo": "cota", "pendentes": 1, "excecoes": 1}'::jsonb and y -> '19:15' = y -> '18:00' end
        and y -> '19:30' = '{"avisar": false, "motivo": "fora_da_janela", "janela": "janela", "pendentes": 1}'::jsonb and y -> '19:45' = y -> '19:30',
        format('17:45 %s | 18:00 %s | 19:15 %s | 19:30 %s', y ->> '17:45', left(y ->> '18:00', 260), left(y ->> '19:15', 60), y ->> '19:30'));
    else
      v_res := pg_temp.ok(v_res, format('N7b (ficha às 19:30; de manhã %s) NO DIA: até as 19:15 não há o que avisar (a ação ainda não nasceu); às 19:30, quando ela nasce, a janela do aviso já fechou (fora_da_janela), com a cota livre ou gasta — nesse dia o dono não recebe',
                                        case when v_m = 'ok' then 'ele responde ok' else 'ele não responde' end),
        y -> '17:45' = '{"avisar": false, "motivo": "nada_mudou"}'::jsonb and y -> '18:00' = y -> '17:45' and y -> '19:15' = y -> '17:45'
        and y -> '19:30' = '{"avisar": false, "motivo": "fora_da_janela", "janela": "janela", "pendentes": 1}'::jsonb and y -> '19:45' = y -> '19:30',
        format('19:15 %s | 19:30 %s', y ->> '19:15', y ->> '19:30'));
    end if;
    y := n -> 'seguinte';
    v_res := pg_temp.ok(v_res, format('N7c (ficha às %s; na manhã seguinte %s) NO DIA DA FICHA (sex 06/11), se o aviso não saiu na véspera: às 09:15 a janela ainda não abriu (fora_da_janela); às 09:30 %s',
                                      v_h, case when v_m = 'ok' then 'ele responde ok' else 'ele não responde' end,
                                      case when v_m = 'ok' then 'o aviso SAI (a cota do dia livre), com o texto da ação — já com o serviço começado'
                                           when v_rt01 then 'o aviso SAI: o "Mantive o dia dele" das 09:00 foi contado, mas não gasta a cota do dia (RT-01); o texto da ação — já com o serviço começado'
                                           else 'NÃO sai: o "Mantive o dia dele" das 09:00 gastou a cota de novo ({avisar false, motivo cota}); a linha fica para o bloco do fechamento das 17:30 desse dia' end),
      y ->> 'confirmar' = case when v_m = 'ok' then 'respondida' else 'enfileirada' end
      and (y ->> 'acordes_contados')::int = case when v_m = 'ok' then 0 else 1 end and (y ->> 'cota')::int = case when v_livre then 1 else 0 end
      and y -> '09:15' = '{"avisar": false, "motivo": "fora_da_janela", "janela": "janela", "pendentes": 1}'::jsonb
      and case when v_livre
               then (y #>> '{09:30,avisar}')::boolean and jsonb_array_length(y #> '{09:30,mudancas}') = 1 and y #>> '{09:30,mudancas,0,texto}' = c_teto
               else y -> '09:30' = '{"avisar": false, "motivo": "cota", "pendentes": 1, "excecoes": 1}'::jsonb end,
      format('confirmação %s, acordes %s, cota %s | 09:15 %s | 09:30 %s', y ->> 'confirmar', y ->> 'acordes_contados', y ->> 'cota', y ->> '09:15', left(y ->> '09:30', 260)));
    if v_h = '17:45' then
      -- o tique das 18:00 mandando de verdade (as peças, o texto montado e o enfileirar, como o task-automations faz)
      y := n #> '{manda,18:00}';
      v_res := pg_temp.ok(v_res, format('N7d (ficha às 17:45; de manhã %s) o tique das 18:00 mandando: %s',
                                        case when v_m = 'ok' then 'ele responde ok: cota livre' when v_rt01 then 'ele não responde: cota livre (RT-01)'
                                             else 'ele não responde: cota gasta' end,
                                        case when v_livre then 'o aviso entra na fila do WhatsApp do DONO (1 aviso de exceção, enfileirado, para o telefone dele) com o texto exato — o cabeçalho, a linha "• Não mandei a ficha…" e o rodapé —; a ação fica contada pelo aviso e a cota de exceção do dia vai a 0'
                                             else 'nada entra na fila do dono (motivo cota), nenhum aviso é gravado e a ação segue por contar' end),
        case when v_livre
             then (y #>> '{retorno,enfileirou}')::boolean and (y #>> '{retorno,acoes}')::int = 1 and jsonb_array_length(y -> 'avisos') = 1
                  and y #>> '{avisos,0,chave}' = 'excecao' and y #>> '{avisos,0,estado}' = 'enfileirada' and (y #>> '{avisos,0,na_fila}')::boolean
                  and y #>> '{avisos,0,telefone}' = '5547900000210' and y #>> '{avisos,0,hora}' = '05/11 18:00' and y #>> '{avisos,0,texto}' = c_dono
                  and jsonb_array_length(y -> 'fila_do_dono') = 1 and y #>> '{fila_do_dono,0,mensagem}' = c_dono and y #>> '{fila_do_dono,0,para}' = '5547900000210'
                  and y ->> 'acoes_contadas' = 'aviso' and (y ->> 'cota_depois')::int = 0
             else y -> 'retorno' = '{"avisar": false, "motivo": "cota", "pendentes": 1, "excecoes": 1}'::jsonb and jsonb_array_length(y -> 'avisos') = 0
                  and jsonb_array_length(y -> 'fila_do_dono') = 0 and y ->> 'acoes_contadas' = '-' and (y ->> 'cota_depois')::int = 0 end,
        y::text);
    end if;
    -- o bloco do fechamento das 17:30 do dia da ficha, se ninguém mandou o aviso até lá
    y := n -> 'bloco';
    v_res := pg_temp.ok(v_res, format('N7e (ficha às %s; de manhã %s) se o aviso não saiu até lá, o BLOCO DO FECHAMENTO das 17:30 do dia da ficha (sex 06/11) conta a ação: a linha "Mudou: Não mandei a ficha…" com o texto exato (nos níveis em que o bloco cabe sem resumir) e a linha-resumo "Mudou: mudei 1 coisa (*o que mudou*)." (quando o bloco é resumido), as duas com a mesma ação. Com o corpo de antes o bloco não tem linha "Mudou"',
                                      v_h, case when v_m = 'ok' then 'ele responde ok' else 'ele não responde' end),
      y ->> 'modo' = 'ligado' and jsonb_array_length(y -> 'mudou') = 2
      and y #>> '{mudou,0,texto}' = 'Mudou: ' || c_teto and (y #>> '{mudou,0,entra}')::int = 0 and jsonb_array_length(y #> '{mudou,0,acoes}') = 1
      and y #>> '{mudou,1,texto}' = 'Mudou: mudei 1 coisa (*o que mudou*).' and (y #>> '{mudou,1,entra}')::int = (y #>> '{mudou,0,corte}')::int
      and y #> '{mudou,1,acoes}' = y #> '{mudou,0,acoes}'
      and jsonb_array_length(a #> '{bloco,mudou}') = 0,
      format('o bloco coube no nível %s | %s', y ->> 'nivel', (y -> 'mudou')::text));
  end loop; end loop;

  -- ── N8. Nada vai ao técnico: tudo o que sai é igual ao do corpo de antes ──
  v_res := pg_temp.ok(v_res, 'N8 nada vai ao técnico nem direto ao dono: em TODAS as cenas acima, com o corpo novo e com o de antes, são iguais byte a byte as mensagens à equipe (pessoa, tipo, dia, modo, estado, motivo, texto, hora, chave, se está na fila), a fila do WhatsApp inteira (qualquer origem), os avisos ao dono, o retorno do passo da ficha e a fila velha em cada tique, e as ações de antes (as do veto); a única diferença é a ação nova (depois.por recusa_…) e o acao_id da mensagem recusada',
    (select count(*) = 27 and bool_and((e.value)::boolean) from jsonb_each_text(v_ig) e)
    and (select count(*) = 20 from jsonb_each_text(v_nov) e)
    and (select bool_and(case when e.key ~ '^N5' then (e.value)::int = 0 else (e.value)::int = 1 end) from jsonb_each_text(v_nov) e),
    format('%s cenas iguais: %s | ações novas por cena: %s', (select count(*) from jsonb_each_text(v_ig) e where (e.value)::boolean), v_ig::text, v_nov::text));

  raise exception 'desfaz' using errcode = 'P0096';
  exception when sqlstate 'P0096' then null;
  end;
  perform pg_temp.gravar(v_res);
end
$n$;

select teste, ok, detalhe from _resultado order by teste;

rollback;

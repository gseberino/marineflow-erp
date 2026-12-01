-- Prova do NOVO-agenda-p1-20 (decisão do dono de 01/12/2026; migration 20270301120700_agenda_p1_excecao_conta.sql): o aviso de exceção do
-- gestor que já entrou na fila hoje (agenda_dono_avisos, chave agenda-dono:excecao, a mesma conta de _agenda_lote_cota) gasta também a cota
-- acordes_dia_max dos acordes da vigia (agenda_vigiar), da rodada do cliente (agenda_cliente_vigiar) e da rotina da equipe (agenda_rotina_rodar).
-- bancada: depende de 20270301120700
--
--   P0  a forma (vale em produção, nada grava): as 3 recriadas com a porta de antes (definer, voláteis, só service_role), search_path=public,
--       a ACL e o dono de antes; tirado o bloco P1-20 (só acréscimo), cada corpo é o de produção de 01/12/2026 (md5 do corpo sem CR:
--       vigia dbd5710c…, cliente ce579802…, rotina ac10a8e1…); 1 bloco P1-20 em cada, logo depois do fim do bloco da conta de hoje, e dentro
--       dele só "v_cota := greatest(v_cota - <a subconsulta de _agenda_lote_cota, menos o recusado>, 0);"; a subconsulta é a de
--       _agenda_lote_cota, letra por letra, mais "and v.estado <> 'recusada'"; nenhum UPDATE/DELETE sem WHERE; o comentário de cada uma é o de antes (md5) + o trecho P1-20, uma vez
--   V   (o cenário do motor: o Roberto não vem ter 03/11, visto na sex 30/10 às 09:15; o acorde da vigia de B em agenda_p1_cota_manda.sql)
--       agenda_vigiar, com o corpo novo e com o de antes (rodado como pg_temp): V0 nada na fila hoje: o acorde sai nos dois; V1 um aviso de
--       exceção na fila hoje às 08:00: cortado no novo (a ação fica executada e por contar: vai no fechamento), sai no de antes; V2 a
--       mensagem da quinta (chave agenda-dono:semana) não conta: sai; V3 a exceção sem fila (fila_id nulo: não entrou) não conta: sai; V4 a
--       exceção de ontem não conta: sai; V5 a exceção recusada pela fila (fila_id mantido) não conta: sai; em todos, o resto da rodada (as
--       contagens) igual ao de V0
--   C   (fixture-fase5: o Flávio esperava a equipe amanhã, seg 02/11 às 10:15; C de agenda_p1_cota_manda.sql) agenda_cliente_vigiar: C0 e C1
--       como V0 e V1
--   R   (fixture-fase3: o Roberto no Vanderlei, ter 03/11, com 'manter'; S5 de agenda_p1_silencio.sql) agenda_rotina_rodar: R0 o "não vou"
--       das 10:00 depois do "Mantive o dia dele" contado: o acorde do "não vou" sai às 10:15 nos dois corpos; R1 com um aviso de exceção na
--       fila às 10:05: cortado no novo (a ação nao_vou fica executada e por contar), sai no de antes; R2 o aviso de exceção na fila às 08:00 e
--       o silêncio das 09:00: o "Mantive o dia dele" SAI mesmo assim (fica fora da cota e do corte, a decisão RT-01)
--
-- ═══ COMO RODAR ═══
--   Na bancada (sempre):  node scripts/bancada-agenda/rodar.mjs
--   Em produção, só DEPOIS de aplicar a migration:  npx supabase@2.111.0 db query --linked -f supabase/tests/agenda_p1_excecao_conta.sql
--   Sem as fixtures (produção) V, C e R saem PULADO; P0 roda e não grava nada. Termina em ROLLBACK: nada fica gravado e nenhuma mensagem sai.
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
-- A hora de Brasília: pg_temp.em(date '2026-11-03', '09:00') e pg_temp.emt('2026-11-02 10:15').
create function pg_temp.em(p_dia date, p_hora text) returns timestamptz language sql immutable as $f$
  select (p_dia + p_hora::time) at time zone 'America/Sao_Paulo'
$f$;
create function pg_temp.emt(p_quando text) returns timestamptz language sql immutable as $f$
  select (p_quando::timestamp) at time zone 'America/Sao_Paulo'
$f$;
-- O corpo (prosrc, sem CR) de uma função pela assinatura.
create function pg_temp.src(p_assinatura text) returns text language sql stable as $f$
  select replace(p.prosrc, chr(13), '') from pg_proc p where p.oid = to_regprocedure(p_assinatura)
$f$;
-- Tira só o bloco P1-20 ("-- P1 AGENDA: (P1-20," até o "-- P1 AGENDA: fim" seguinte). É só acréscimo: não há linha "--antes:" nele.
create function pg_temp.sem_p120(p text) returns text language plpgsql immutable as $st$
declare
  l      text;
  fora   text[] := '{}';
  dentro boolean := false;
begin
  foreach l in array string_to_array(replace(p, chr(13), ''), E'\n') loop
    if not dentro and l ~ '^\s*-- P1 AGENDA: \(P1-20,' then dentro := true; continue; end if;
    if dentro then
      if l ~ '^\s*-- P1 AGENDA: fim' then dentro := false;
      elsif l ~ '^--antes:' then fora := fora || substr(l, 9);
      end if;
      continue;
    end if;
    fora := fora || l;
  end loop;
  return array_to_string(fora, E'\n');
end $st$;
-- O código (sem comentários, espaços normalizados) de cada bloco P1-20, e quantas linhas "--antes:" ele tem.
create function pg_temp.blocos_p120(p text) returns table (codigo text, n_antes int) language plpgsql immutable as $st$
declare
  l      text;
  dentro boolean := false;
  v_d    text;
begin
  foreach l in array string_to_array(replace(p, chr(13), ''), E'\n') loop
    if not dentro and l ~ '^\s*-- P1 AGENDA: \(P1-20,' then dentro := true; v_d := ''; n_antes := 0; continue; end if;
    if dentro then
      if l ~ '^\s*-- P1 AGENDA: fim' then
        dentro := false; codigo := btrim(regexp_replace(v_d, '\s+', ' ', 'g')); return next;
      elsif l ~ '^--antes:' then n_antes := n_antes + 1;
      elsif l !~ '^\s*--' then v_d := v_d || ' ' || l;
      end if;
    end if;
  end loop;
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
-- Um aviso do gestor ao dono como agenda_aviso_enfileirar o grava (sem mandar nada: a fila não é tocada; fila_id não tem FK). p_tipo:
-- 'excecao' (a chave agenda-dono:excecao:<rodada>, a que conta), 'semana' (agenda-dono:semana:<dia>, a mensagem da quinta, que não conta);
-- p_fila = false: não entrou na fila (fila_id nulo, recusado), não conta. p_recusada = true: entrou na fila e a fila desistiu
-- (agenda_aviso_conferir marca 'recusada' e mantém o fila_id): não conta nos acordes (o dono não o recebeu).
create function pg_temp.aviso(p_tipo text, p_dia date, p_hora text, p_fila boolean default true, p_recusada boolean default false)
returns uuid language plpgsql as $f$
declare
  v_id uuid;
begin
  insert into public.agenda_dono_avisos (rodada, dia, texto, acao_ids, telefone, enviar_em, estado, recusa_motivo, fila_id, dedupe_key)
  values (pg_temp.em(p_dia, p_hora), p_dia, 'Aviso do gestor do teste.', array[gen_random_uuid()], '5547999990000', pg_temp.em(p_dia, p_hora),
          case when p_fila and not p_recusada then 'enfileirada' else 'recusada' end,
          case when p_fila and not p_recusada then null else 'fila' end,
          case when p_fila then gen_random_uuid() end,
          case p_tipo when 'semana' then 'agenda-dono:semana:' || p_dia
                      else 'agenda-dono:excecao:' || to_char(pg_temp.em(p_dia, p_hora) at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"."US') end)
  returning id into v_id;
  return v_id;
end $f$;

-- ── P0. A forma (vale em produção; nada grava) ───────────────────────────────────────────────────────────────────────────────────────
do $p0$
declare
  v_res   jsonb := '[]'::jsonb;
  r       record;
  v_s     text;
  v_com   text;
  -- a conta de _agenda_lote_cota (c_base) e a dos acordes: a mesma, menos o recusado (a fila desistiu; o dono não o recebeu)
  c_base  constant text := 'select count(*)::int from public.agenda_dono_avisos v where v.dia = p_hoje and v.fila_id is not null and v.dedupe_key like ''agenda-dono:excecao:%''';
  c_sub   constant text := c_base || ' and v.estado <> ''recusada''';
  c_cod   constant text := 'v_cota := greatest(v_cota - (' || c_sub || '), 0);';
  c_ancora constant text := E'and a.depois ->> ''motivo'' is distinct from ''silencio_manteve''), 0);\n    -- P1 AGENDA: fim\n    -- P1 AGENDA: (P1-20, 01/12/2026)';
begin
  for r in select * from (values
      ('public.agenda_vigiar(date,timestamptz)', 'dbd5710c2e781c2e07ed946f8f08f7c4', '39516a70854de7f1cb9229a8d0199862'),
      ('public.agenda_cliente_vigiar(date,timestamptz)', 'ce5798026c405c98e30d4b3a69fdd805', '68c0d02ce4a0b2c004a71bf6831a5a5d'),
      ('public.agenda_rotina_rodar(date,timestamptz)', 'ac10a8e12cb5551a3054be3c1f52f26f', '16e3d8359172d60c12239dceb0fcb4a8')
    ) x(f, m, mcom)
  loop
    v_s := coalesce(pg_temp.src(r.f), '');
    v_res := pg_temp.ok(v_res, format('P0a %s: a porta de antes (definer, volátil, só service_role), search_path=public, a ACL e o dono de antes', r.f),
      pg_temp.porta(r.f) = 't v | f f t f'
      and exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = to_regprocedure(r.f) and replace(c, '"', '') = 'search_path=public')
      and (select p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}' and pg_get_userbyid(p.proowner) = 'postgres'
             from pg_proc p where p.oid = to_regprocedure(r.f)),
      coalesce(pg_temp.porta(r.f), 'NÃO EXISTE') || ' | ' || coalesce((select p.proacl::text || ' ' || pg_get_userbyid(p.proowner) from pg_proc p where p.oid = to_regprocedure(r.f)), '-'));
    v_res := pg_temp.ok(v_res, format('P0b %s: tirado o bloco P1-20 (só acréscimo), o corpo é o de produção de 01/12/2026 (md5 sem CR %s…)', r.f, left(r.m, 8)),
      md5(pg_temp.sem_p120(v_s)) = r.m and md5(v_s) <> r.m,
      md5(pg_temp.sem_p120(v_s)));
    v_res := pg_temp.ok(v_res, format('P0c %s: 1 bloco P1-20, sem linha "--antes:", logo depois do fim do bloco da conta de hoje, e dentro dele só o desconto da exceção', r.f),
      (select count(*) from pg_temp.blocos_p120(v_s)) = 1
      and (select b.n_antes = 0 and b.codigo = c_cod from pg_temp.blocos_p120(v_s) b)
      and position(c_ancora in v_s) > 0,
      (select string_agg(b.codigo, ' | ') from pg_temp.blocos_p120(v_s) b));
    v_res := pg_temp.ok(v_res, format('P0d %s: nenhum UPDATE/DELETE sem WHERE (pg_safeupdate)', r.f),
      not exists (select 1 from pg_temp.sem_where(v_s)), (select string_agg(x, ' | ') from pg_temp.sem_where(v_s) x));
    v_com := coalesce(obj_description(to_regprocedure(r.f), 'pg_proc'), '');
    v_res := pg_temp.ok(v_res, format('P0e %s: o comentário é o de antes (md5 %s…) + o trecho P1-20, uma vez', r.f, left(r.mcom, 8)),
      md5(split_part(v_com, ' P1 AGENDA (P1-20, 01/12/2026', 1)) = r.mcom
      and (select count(*) from regexp_matches(v_com, 'P1 AGENDA \(P1-20, 01/12/2026, 20270301120700\)', 'g')) = 1,
      right(v_com, 160));
  end loop;
  -- a subconsulta é a mesma de _agenda_lote_cota (a vaga do lote): uma conta só para a exceção
  v_s := btrim(regexp_replace(regexp_replace(coalesce(pg_temp.src('public._agenda_lote_cota(date)'), ''), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'));
  v_res := pg_temp.ok(v_res, 'P0f a subconsulta dos avisos de exceção é a que _agenda_lote_cota desconta, letra por letra, mais "and v.estado <> ''recusada''" (a vaga do lote não muda)',
    position(c_base in v_s) > 0 and position('recusada' in v_s) = 0, null);
  perform pg_temp.gravar(v_res);
end
$p0$;

-- ── V. agenda_vigiar: o acorde da vigia depois de um aviso de exceção na fila (o cenário do motor) ───────────────────────────────────
do $v$
declare
  v_res     jsonb := '[]'::jsonb;
  c_roberto constant uuid := 'bb000000-0000-4000-8000-000000000002';
  c_os201   constant uuid := '05000000-0000-4000-8000-000000000201';
  d30       constant date := date '2026-10-30';
  v_caso    text;
  v_corpo   text;
  r         jsonb;
  v_got     jsonb := '{}'::jsonb;
begin
  if coalesce(current_setting('agenda_teste.cenario_motor', true), '') = ''
     or not exists (select 1 from public.payees where id = c_roberto) then
    insert into _resultado values ('V (cenário do motor)', true, 'PULADO: sem agenda_teste.cenario_motor (rode pela bancada)');
    return;
  end if;
  -- a vigia de antes: o corpo de hoje sem o bloco P1-20, rodado como pg_temp
  execute format('create function pg_temp.vigiar_antes(p_hoje date, p_agora timestamptz) returns jsonb language plpgsql volatile as %L',
                 pg_temp.sem_p120(pg_temp.src('public.agenda_vigiar(date,timestamptz)')));
  foreach v_caso in array array['nada', 'excecao', 'semana', 'sem_fila', 'ontem', 'recusada'] loop
    foreach v_corpo in array array['novo', 'antes'] loop
      continue when v_corpo = 'antes' and v_caso not in ('nada', 'excecao');
      begin
        -- a semana de 03 a 06/11 publicada pela vigia na qui 29/10 às 16:30 (os dois modos ligados), como em agenda_p1_cota_manda.sql (B)
        execute current_setting('agenda_teste.cenario_motor');
        update public.agenda_config set modo_proposta = 'ligado', modo_vigia = 'ligado' where id;
        perform public.agenda_vigiar(date '2026-10-29', pg_temp.em(date '2026-10-29', '16:30'));
        case v_caso
          when 'excecao'  then perform pg_temp.aviso('excecao', d30, '08:00');
          when 'semana'   then perform pg_temp.aviso('semana', d30, '08:00');
          when 'sem_fila' then perform pg_temp.aviso('excecao', d30, '08:00', false);
          when 'ontem'    then perform pg_temp.aviso('excecao', d30 - 1, '18:00');
          when 'recusada' then perform pg_temp.aviso('excecao', d30, '08:00', true, true);
          else null;
        end case;
        -- o Roberto não vem ter 03/11 (a perda do próximo dia útil): o replano e o acorde da vigia
        insert into public.agenda_disponibilidade (payee_id, periodo, situacao, origem, nota)
        values (c_roberto, daterange(date '2026-11-03', date '2026-11-04'), 'indisponivel', 'dono', 'médico');
        if v_corpo = 'novo' then
          r := public.agenda_vigiar(d30, pg_temp.em(d30, '09:15'));
        else
          r := pg_temp.vigiar_antes(d30, pg_temp.em(d30, '09:15'));
        end if;
        v_got := v_got || jsonb_build_object(v_caso || ':' || v_corpo, jsonb_build_object(
          'violadas', (r #>> '{contagens,violacoes,violadas}')::int, 'acordes', r -> 'acordes', 'contagens', r -> 'contagens',
          'erros', (r ->> 'erros')::int,
          -- a ação do acorde da vigia (o replano da OS-00201): executada e ainda por contar (o fechamento a conta). Pela OS, não pela hora:
          -- criada_em vem do relógio da bancada, não do p_agora.
          'por_contar', (select count(*) from public.agenda_acoes a where a.service_order_id = c_os201 and a.executada and a.contada_em is null)));
        raise exception 'desfaz' using errcode = 'P0099';
      exception when sqlstate 'P0099' then null;
      end;
    end loop;
  end loop;
  v_res := pg_temp.ok(v_res, 'V0 nada na fila na sex 30/10: o acorde da vigia ("Mudei a agenda de ter 03/11: …") sai nos dois corpos, o mesmo texto; contagens iguais; nenhum erro',
    (v_got #>> '{nada:novo,violadas}')::int = 1 and jsonb_array_length(v_got #> '{nada:novo,acordes}') = 1
    and v_got #>> '{nada:novo,acordes,0,texto}' like 'Mudei a agenda de ter 03/11:%'
    and jsonb_array_length(v_got #> '{nada:antes,acordes}') = 1 and v_got #>> '{nada:antes,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and v_got #> '{nada:antes,contagens}' = v_got #> '{nada:novo,contagens}'
    and (v_got #>> '{nada:novo,erros}')::int = 0 and (v_got #>> '{nada:antes,erros}')::int = 0,
    (v_got -> 'nada:novo')::text || ' | ' || (v_got -> 'nada:antes')::text);
  v_res := pg_temp.ok(v_res, 'V1 um aviso de exceção na fila às 08:00 da sex 30/10: o acorde da vigia é CORTADO no corpo novo (a ação fica executada e por contar, como em V0: vai no fechamento); no de antes ainda saía (o 2º urgente do dia, o NOVO-agenda-p1-20); o resto da rodada igual ao de V0',
    jsonb_array_length(v_got #> '{excecao:novo,acordes}') = 0 and (v_got #>> '{excecao:novo,violadas}')::int = 1
    and (v_got #>> '{excecao:novo,por_contar}')::int >= 1 and (v_got #>> '{excecao:novo,por_contar}')::int = (v_got #>> '{nada:novo,por_contar}')::int
    and jsonb_array_length(v_got #> '{excecao:antes,acordes}') = 1 and v_got #>> '{excecao:antes,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and v_got #> '{excecao:novo,contagens}' = v_got #> '{nada:novo,contagens}' and (v_got #>> '{excecao:novo,erros}')::int = 0,
    (v_got -> 'excecao:novo')::text || ' | ' || (v_got -> 'excecao:antes')::text);
  v_res := pg_temp.ok(v_res, 'V2/V3/V4 o que não é exceção do dia não conta: a mensagem da quinta (agenda-dono:semana), a exceção que não entrou na fila (fila_id nulo) e a exceção de ontem — o acorde sai no corpo novo, como em V0',
    jsonb_array_length(v_got #> '{semana:novo,acordes}') = 1 and jsonb_array_length(v_got #> '{sem_fila:novo,acordes}') = 1
    and jsonb_array_length(v_got #> '{ontem:novo,acordes}') = 1
    and v_got #>> '{semana:novo,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and v_got #> '{semana:novo,contagens}' = v_got #> '{nada:novo,contagens}' and v_got #> '{ontem:novo,contagens}' = v_got #> '{nada:novo,contagens}',
    format('semana %s, sem_fila %s, ontem %s', jsonb_array_length(v_got #> '{semana:novo,acordes}'), jsonb_array_length(v_got #> '{sem_fila:novo,acordes}'),
           jsonb_array_length(v_got #> '{ontem:novo,acordes}')));
  v_res := pg_temp.ok(v_res, 'V5 a exceção que entrou na fila e a fila desistiu (recusada, com o fila_id mantido, como agenda_aviso_conferir deixa): o dono não a recebeu, não conta — o acorde da vigia sai, como em V0',
    jsonb_array_length(v_got #> '{recusada:novo,acordes}') = 1 and v_got #>> '{recusada:novo,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and v_got #> '{recusada:novo,contagens}' = v_got #> '{nada:novo,contagens}',
    (v_got -> 'recusada:novo')::text);
  perform pg_temp.gravar(v_res);
end
$v$;

-- ── C. agenda_cliente_vigiar: o acorde da rodada do cliente depois de um aviso de exceção na fila (a fixture-fase5) ──────────────────
do $c$
declare
  v_res     jsonb := '[]'::jsonb;
  c_flav    constant uuid := '05000000-0000-4000-8000-000000000104';
  d02       constant date := date '2026-11-02';
  c_texto   constant text := 'Flávio esperava a equipe amanhã: a decisão está com você; recomendo ligar.';
  v_caso    text;
  v_corpo   text;
  r         jsonb;
  v_got     jsonb := '{}'::jsonb;
begin
  if coalesce(current_setting('agenda_teste.fase5', true), '') = '' then
    insert into _resultado values ('C (fixture-fase5)', true, 'PULADO: sem agenda_teste.fase5 (rode pela bancada)');
    return;
  end if;
  execute format('create function pg_temp.cliente_vigiar_antes(p_hoje date, p_agora timestamptz) returns jsonb language plpgsql volatile as %L',
                 pg_temp.sem_p120(pg_temp.src('public.agenda_cliente_vigiar(date,timestamptz)')));
  foreach v_caso in array array['nada', 'excecao'] loop
    foreach v_corpo in array array['novo', 'antes'] loop
      begin
        execute current_setting('agenda_teste.fase5');
        -- a mensagem ao cliente ligada (todos os tipos, sem aprovação), como em agenda_p1_cota_manda.sql (C)
        update public.agenda_config
           set modo_cliente = 'ligado', cliente_aprovacao_dias = 0,
               cliente_tipos_ligados = array['confirmar', 'vespera', 'acesso', 'material_chegou', 'andamento', 'pode_atrasar', 'nova_data',
                                             'pronto', 'pronto_lembrete', 'pos_servico', 'mudanca_no_dia']
         where id;
        update public.service_orders set client_confirmed_for = timestamptz '2026-11-03 13:00-03' where id = c_flav;
        perform set_config('agenda_teste.hoje', '2026-11-02', true);
        update public.agenda_alocacoes set estado = 'cancelada', cancelada_em = pg_temp.emt('2026-11-02 10:00'), cancelada_motivo = 'pessoa'
         where service_order_id = c_flav and estado in ('publicada', 'fixada');
        if v_caso = 'excecao' then
          perform pg_temp.aviso('excecao', d02, '08:00');
        end if;
        if v_corpo = 'novo' then
          r := public.agenda_cliente_vigiar(d02, pg_temp.emt('2026-11-02 10:15'));
        else
          r := pg_temp.cliente_vigiar_antes(d02, pg_temp.emt('2026-11-02 10:15'));
        end if;
        v_got := v_got || jsonb_build_object(v_caso || ':' || v_corpo, jsonb_build_object(
          'acordes', r -> 'acordes', 'contagens', r -> 'contagens', 'erros', (r ->> 'erros')::int,
          'acao_cliente', exists (select 1 from public.agenda_acoes a where a.tipo = 'cliente' and a.service_order_id = c_flav and a.executada
                                                                     and (a.depois ->> 'acorde')::boolean and a.contada_em is null)));
        raise exception 'desfaz' using errcode = 'P0099';
      exception when sqlstate 'P0099' then null;
      end;
    end loop;
  end loop;
  v_res := pg_temp.ok(v_res, 'C0 nada na fila na seg 02/11: o acorde da rodada do cliente ("Flávio esperava a equipe amanhã: …") sai nos dois corpos; contagens iguais; nenhum erro',
    jsonb_array_length(v_got #> '{nada:novo,acordes}') = 1 and v_got #>> '{nada:novo,acordes,0,texto}' = c_texto
    and jsonb_array_length(v_got #> '{nada:antes,acordes}') = 1 and v_got #>> '{nada:antes,acordes,0,texto}' = c_texto
    and v_got #> '{nada:antes,contagens}' = v_got #> '{nada:novo,contagens}'
    and (v_got #>> '{nada:novo,erros}')::int = 0 and (v_got #>> '{nada:antes,erros}')::int = 0,
    (v_got -> 'nada:novo')::text || ' | ' || (v_got -> 'nada:antes')::text);
  v_res := pg_temp.ok(v_res, 'C1 um aviso de exceção na fila às 08:00: o acorde da rodada do cliente é CORTADO no corpo novo (a ação fica executada e por contar, para o fechamento); no de antes ainda saía; o resto da rodada igual ao de C0',
    jsonb_array_length(v_got #> '{excecao:novo,acordes}') = 0 and (v_got #>> '{excecao:novo,acao_cliente}')::boolean
    and jsonb_array_length(v_got #> '{excecao:antes,acordes}') = 1 and v_got #>> '{excecao:antes,acordes,0,texto}' = c_texto
    and v_got #> '{excecao:novo,contagens}' = v_got #> '{nada:novo,contagens}' and (v_got #>> '{excecao:novo,erros}')::int = 0,
    (v_got -> 'excecao:novo')::text || ' | ' || (v_got -> 'excecao:antes')::text);
  perform pg_temp.gravar(v_res);
end
$c$;

-- ── R. agenda_rotina_rodar: o acorde do "não vou" e o do silêncio com um aviso de exceção na fila (a fixture-fase3) ──────────────────
do $r$
declare
  v_res     jsonb := '[]'::jsonb;
  c_roberto constant uuid := 'bb000000-0000-4000-8000-000000000002';
  d03       constant date := date '2026-11-03';
  v_caso    text;
  v_corpo   text;
  r         jsonb;
  v_sil     uuid;
  v_got     jsonb := '{}'::jsonb;
begin
  if coalesce(current_setting('agenda_teste.fase3', true), '') = '' then
    insert into _resultado values ('R (fixture-fase3)', true, 'PULADO: sem agenda_teste.fase3 (rode pela bancada)');
    return;
  end if;
  execute format('create function pg_temp.rotina_antes(p_hoje date, p_agora timestamptz) returns jsonb language plpgsql volatile as %L',
                 pg_temp.sem_p120(pg_temp.src('public.agenda_rotina_rodar(date,timestamptz)')));
  foreach v_caso in array array['nada', 'excecao', 'silencio'] loop
    foreach v_corpo in array array['novo', 'antes'] loop
      continue when v_caso = 'silencio' and v_corpo = 'antes';
      begin
        execute current_setting('agenda_teste.fase3');
        -- o "hoje" do teste vale também para quem lê o relógio (_hoje_brt), como em agenda_p1_silencio.sql; o ROLLBACK do fim desfaz
        create or replace function public._hoje_brt() returns date language sql stable set search_path to 'public' as $h$
          select coalesce(nullif(current_setting('agenda_teste.hoje', true), '')::date, (now() at time zone 'America/Sao_Paulo')::date)
        $h$;
        perform set_config('agenda_teste.hoje', '2026-11-08', true);
        update public.agenda_config set modo_equipe = 'ligado', modo_diaria = 'ligado', equipe_silencio_acao = 'manter' where id;
        if v_caso = 'silencio' then
          perform pg_temp.aviso('excecao', d03, '08:00');
        end if;
        perform public.agenda_rotina_rodar(d03, pg_temp.em(d03, '07:45'));
        update public.whatsapp_send_queue set status = 'sent', sent_at = pg_temp.em(d03, '07:46')
         where source = 'agenda-equipe' and status = 'pending' and scheduled_for <= pg_temp.em(d03, '07:46');
        -- 09:00: o silêncio com 'manter' (o "Mantive o dia dele")
        r := public.agenda_rotina_rodar(d03, pg_temp.em(d03, '09:00'));
        select e.id into v_sil from public.agenda_acoes e
         where e.tipo = 'equipe' and e.payee_id = c_roberto and e.dia = d03 and e.depois ->> 'motivo' = 'silencio_manteve'
         order by e.criada_em desc, e.id desc limit 1;
        if v_caso = 'silencio' then
          v_got := v_got || jsonb_build_object('silencio:novo', jsonb_build_object(
            'acordes', r -> 'acordes', 'silencio', v_sil, 'erros', (r ->> 'erros')::int));
        else
          update public.whatsapp_send_queue set status = 'sent', sent_at = pg_temp.em(d03, '09:01')
           where source = 'agenda-equipe' and status = 'pending' and scheduled_for <= pg_temp.em(d03, '09:01');
          perform public.agenda_acorde_registrado(v_sil, null, true, pg_temp.em(d03, '09:02'));
          -- 10:00: "não vou" (a ação nao_vou com acorde, como em S5 de agenda_p1_silencio.sql)
          perform public.agenda_resposta_da_equipe('5547900000001', 'hoje não vou', md5('hoje não vou' || d03 || '10:00'), pg_temp.em(d03, '10:00'));
          if v_caso = 'excecao' then
            perform pg_temp.aviso('excecao', d03, '10:05');
          end if;
          if v_corpo = 'novo' then
            r := public.agenda_rotina_rodar(d03, pg_temp.em(d03, '10:15'));
          else
            r := pg_temp.rotina_antes(d03, pg_temp.em(d03, '10:15'));
          end if;
          v_got := v_got || jsonb_build_object(v_caso || ':' || v_corpo, jsonb_build_object(
            'acordes', r -> 'acordes', 'erros', (r ->> 'erros')::int,
            'nao_vou_por_contar', exists (select 1 from public.agenda_acoes e where e.tipo = 'equipe' and e.payee_id = c_roberto and e.dia = d03
                                                                           and e.depois ->> 'motivo' = 'nao_vou' and e.executada and e.contada_em is null)));
        end if;
        raise exception 'desfaz' using errcode = 'P0099';
      exception when sqlstate 'P0099' then null;
      end;
    end loop;
  end loop;
  v_res := pg_temp.ok(v_res, 'R0 o "Mantive o dia dele" contado às 09:02 e o "não vou" das 10:00: às 10:15 o acorde do "não vou" ("O Roberto avisou que não vem hoje …") sai nos dois corpos; nenhum erro',
    jsonb_array_length(v_got #> '{nada:novo,acordes}') = 1 and v_got #>> '{nada:novo,acordes,0,texto}' like 'O Roberto avisou que não vem hoje (ter 03/11).%'
    and jsonb_array_length(v_got #> '{nada:antes,acordes}') = 1 and v_got #>> '{nada:antes,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and (v_got #>> '{nada:novo,erros}')::int = 0 and (v_got #>> '{nada:antes,erros}')::int = 0,
    (v_got -> 'nada:novo')::text || ' | ' || (v_got -> 'nada:antes')::text);
  v_res := pg_temp.ok(v_res, 'R1 com um aviso de exceção na fila às 10:05: o acorde do "não vou" é CORTADO no corpo novo (a ação fica executada e por contar, para o fechamento); no de antes ainda saía',
    jsonb_array_length(v_got #> '{excecao:novo,acordes}') = 0 and (v_got #>> '{excecao:novo,nao_vou_por_contar}')::boolean
    and jsonb_array_length(v_got #> '{excecao:antes,acordes}') = 1 and v_got #>> '{excecao:antes,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and (v_got #>> '{excecao:novo,erros}')::int = 0,
    (v_got -> 'excecao:novo')::text || ' | ' || (v_got -> 'excecao:antes')::text);
  v_res := pg_temp.ok(v_res, 'R2 com um aviso de exceção na fila às 08:00, o "Mantive o dia dele" das 09:00 SAI mesmo assim (fora da cota e do corte: a decisão RT-01 continua)',
    v_got #>> '{silencio:novo,silencio}' is not null and jsonb_array_length(v_got #> '{silencio:novo,acordes}') = 1
    and v_got #>> '{silencio:novo,acordes,0,acao_id}' = v_got #>> '{silencio:novo,silencio}' and (v_got #>> '{silencio:novo,erros}')::int = 0,
    (v_got -> 'silencio:novo')::text);
  perform pg_temp.gravar(v_res);
end
$r$;

select teste, ok, detalhe from _resultado order by teste;

rollback;

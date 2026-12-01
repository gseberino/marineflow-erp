-- Prova do lote 3 da agenda do pacote 1 do assistente (decisões do dono de 01/12/2026: RT-01 = A e AS-01 = A; migrations
-- 20270301120600_agenda_p1_cota_silencio.sql e 20270301120610_agenda_p1_manha_manda.sql; achados NOVO-agenda-p1-19 e NOVO-agenda-p1-11):
-- (RT-01) o "Mantive o dia dele" das 9h (a ação equipe silencio_manteve, contada pelo acorde) não gasta a cota acordes_dia_max do dia em
-- _agenda_lote_cota, agenda_vigiar e agenda_cliente_vigiar; (AS-01) o bloco da mensagem ao cliente na manhã não pergunta mais "Mando?".
-- bancada: depende de 20270301120610
--
--   P0  a forma (vale em produção, nada grava): as 4 recriadas com a porta de antes (_agenda_lote_cota invoker, stable, ninguém de fora;
--       agenda_vigiar e agenda_cliente_vigiar definer, voláteis, só service_role; agenda_aprovacoes_da_manha definer, stable, só service_role),
--       search_path=public, a ACL e o dono de antes; tirados os blocos do lote 3 (devolvidas as linhas "--antes:"), cada corpo é o de produção
--       de 01/12/2026 (md5 do corpo sem CR: cota ba571040…, vigia fd7db122…, cliente 3ab3111e…, manhã 2db1ca44…); 1 bloco RT-01 em cada uma
--       das 3 e 2 blocos AS-01 na manhã, e dentro deles só a troca dita (a exclusão de silencio_manteve; o ". Mando?" e o "sim" do título);
--       nenhum UPDATE/DELETE sem WHERE; nenhum "Mando?" no código (só em comentário e em "--antes:"); o comentário de cada uma é o de antes (md5) + o trecho do
--       lote 3, uma vez
--   A   (fixture-fase3: o Roberto no Vanderlei, OS-00069, ter 03/11, com 'manter') _agenda_lote_cota, a vaga da exceção do aviso do gestor,
--       com o corpo novo e com o de antes (rodado como pg_temp): A0 nenhum acorde contado: 1 (acordes_dia_max) nos dois; A1 o "Mantive o dia
--       dele" das 09:00 (a ação silencio_manteve que a rotina cria) contado pelo envio de sempre: o novo continua 1, o de antes cai a 0 (o
--       NOVO-agenda-p1-19); A2 um acorde comum contado (sem o silêncio): 0 nos dois, como antes; A3 os dois contados: 0 no novo, -1 no de antes
--   B   (o cenário do motor: o Roberto não vem ter 03/11, visto na sex 30/10 às 09:15; o acorde da vigia de V17 em
--       agenda_fase2_conferencia_vigia.sql) agenda_vigiar, com o corpo novo e com o de antes: B0 nada contado hoje: o acorde sai nos dois;
--       B1 o "Mantive o dia dele" contado às 09:02 (a mesma linha que _agenda_rotina_silencio grava): o acorde da vigia SAI no mesmo dia no
--       novo e é cortado no de antes; B2 um acorde comum contado: cortado nos dois, como antes
--   C   (fixture-fase5: o Flávio esperava a equipe amanhã, seg 02/11 às 10:15; o acorde da rodada de R5b em agenda_fase5_rodada.sql)
--       agenda_cliente_vigiar: C0, C1 e C2 como B0, B1 e B2
--   M   (fixture-fase5: a véspera do Flávio pedida esperando o dono; e a confirmação dele, que vence 1 dia depois) agenda_aprovacoes_da_manha:
--       M1 uma mensagem: "📨 Mensagem ao cliente esperando o seu *manda*:", a linha "Flávio: <o que> (vence 19h)" (em texto e em linhas[]) e
--       o rodapé de sempre; M2 duas: "📨 Mensagens ao cliente esperando o seu *manda*:", as 2 linhas com a OS, sem "Mando?", e o rodapé de
--       sempre; M3 contra o corpo de antes (rodado como pg_temp), byte a byte, só o título e o ". Mando?" mudam (no texto e em linhas[].texto);
--       M4 nenhum "Mando?" em nenhuma das respostas
--
-- ═══ COMO RODAR ═══
--   Na bancada (sempre):  node scripts/bancada-agenda/rodar.mjs
--   Em produção, só DEPOIS de aplicar as migrations:  npx supabase@2.111.0 db query --linked -f supabase/tests/agenda_p1_cota_manda.sql
--   Sem as fixtures (produção) A, B, C e M saem PULADO; P0 roda e não grava nada. Termina em ROLLBACK: nada fica gravado e nenhuma mensagem sai.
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
-- Tira só os blocos deste lote ("-- P1 AGENDA: (RT-01," e "-- P1 AGENDA: (AS-01," até o "-- P1 AGENDA: fim" seguinte), devolvendo as linhas
-- "--antes:" de dentro deles; os outros blocos "-- P1 AGENDA:" (os 3 do A5/A4 na manhã) ficam. Os deste lote não se aninham em outros.
-- (01/12/2026, 20270301120700) Tira também o bloco "-- P1 AGENDA: (P1-20," (o aviso de exceção na cota dos acordes, só acréscimo, provado
-- em agenda_p1_excecao_conta.sql), que vem logo depois do RT-01 na vigia e no cliente: assim o "de antes" continua o de produção de 01/12.
create function pg_temp.sem_lote3(p text) returns text language plpgsql immutable as $st$
declare
  l      text;
  fora   text[] := '{}';
  dentro boolean := false;
begin
  foreach l in array string_to_array(replace(p, chr(13), ''), E'\n') loop
    if not dentro and l ~ '^\s*-- P1 AGENDA: \(((RT|AS)-01|P1-20),' then dentro := true; continue; end if;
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
-- Os blocos deste lote, um por linha: a marca (RT-01 ou AS-01), as linhas "--antes:" (sem o prefixo) e as de código (sem os comentários),
-- cada parte com os espaços normalizados.
create function pg_temp.blocos_lote3(p text) returns table (marca text, antes text, depois text) language plpgsql immutable as $st$
declare
  l      text;
  dentro boolean := false;
  v_a    text;
  v_d    text;
begin
  foreach l in array string_to_array(replace(p, chr(13), ''), E'\n') loop
    if not dentro and l ~ '^\s*-- P1 AGENDA: \((RT|AS)-01,' then
      dentro := true; marca := substring(l from '\(((RT|AS)-01),'); v_a := ''; v_d := ''; continue;
    end if;
    if dentro then
      if l ~ '^\s*-- P1 AGENDA: fim' then
        dentro := false;
        antes := btrim(regexp_replace(v_a, '\s+', ' ', 'g'));
        depois := btrim(regexp_replace(v_d, '\s+', ' ', 'g'));
        return next;
      elsif l ~ '^--antes:' then v_a := v_a || ' ' || substr(l, 9);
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
-- O "Mantive o dia dele" contado: a mesma linha que _agenda_rotina_silencio grava com 'manter' (tipo e origem equipe, depois.motivo
-- silencio_manteve, acorde), contada pelo envio de sempre (agenda_acorde_registrado, quem grava contada_via = 'acorde'). A prova pela
-- rotina de verdade é a do bloco A.
create function pg_temp.silencio_contado(p_payee uuid, p_os uuid, p_dia date) returns uuid language plpgsql as $f$
declare
  v_id uuid;
begin
  insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
  values (pg_temp.em(p_dia, '09:00'), p_dia, true, 'equipe', 'equipe', p_os, array[p_os], p_payee,
          jsonb_build_object('motivo', 'silencio_manteve', 'dia', p_dia, 'acorde', true, 'segundo_pedido_estado', 'enfileirada'),
          'O Roberto não respondeu à confirmação de hoje até as 9h (não sei se a mensagem chegou). Mantive o dia dele. Pedi de novo a ele. Se ele não for, me avise que eu refaço a agenda.')
  returning id into v_id;
  perform public.agenda_acorde_registrado(v_id, null, true, pg_temp.em(p_dia, '09:02'));
  return v_id;
end $f$;
-- Um acorde comum (outro assunto do dia) contado pelo envio de sempre às 08:30 (o molde de S11 em agenda_p1_silencio.sql).
create function pg_temp.comum_contado(p_payee uuid, p_os uuid, p_dia date) returns uuid language plpgsql as $f$
declare
  v_id uuid;
begin
  insert into public.agenda_acoes (criada_em, dia, executada, origem, tipo, service_order_id, os_ids, payee_id, depois, texto)
  values (pg_temp.em(p_dia, '08:29'), p_dia, true, 'equipe', 'equipe', p_os, array[p_os], p_payee,
          jsonb_build_object('motivo', 'teste_acorde_das_8h', 'dia', p_dia), 'Um acorde de outro assunto, às 08:30.')
  returning id into v_id;
  perform public.agenda_acorde_registrado(v_id, null, true, pg_temp.em(p_dia, '08:30'));
  return v_id;
end $f$;

-- ── P0. A forma (vale em produção; nada grava) ───────────────────────────────────────────────────────────────────────────────────────
do $p0$
declare
  v_res jsonb := '[]'::jsonb;
  r     record;
  v_s   text;
  v_com text;
  v_bl  text;
begin
  for r in select * from (values
      ('public._agenda_lote_cota(date)', 'f s | f f f f', '{postgres=X/postgres}', 'ba571040d8152d87280d22218bd96e27', 'RT-01', 1,
       'b62a771229e0a9593c43c5fecd692298'),
      ('public.agenda_vigiar(date,timestamptz)', 't v | f f t f', '{postgres=X/postgres,service_role=X/postgres}', 'fd7db12228593ca04f50c8f7b4892692',
       'RT-01', 1, '246e0a5a91b45da9b385aefee2beb90a'),
      ('public.agenda_cliente_vigiar(date,timestamptz)', 't v | f f t f', '{postgres=X/postgres,service_role=X/postgres}', '3ab3111e7816abf924f366a5473723b6',
       'RT-01', 1, '7887264a28c8c256a95e014c82edfd68'),
      ('public.agenda_aprovacoes_da_manha(date,timestamptz)', 't s | f f t f', '{postgres=X/postgres,service_role=X/postgres}', '2db1ca4443ff5ff8dc44709c6e112bd2',
       'AS-01', 2, '783f98565b806507fcb3b21a81a62e13')
    ) x(f, porta, acl, m, marca, n, mcom)
  loop
    v_s := coalesce(pg_temp.src(r.f), '');
    v_res := pg_temp.ok(v_res, format('P0a %s: a porta de antes (%s), search_path=public, a ACL e o dono de antes (%s, postgres)', r.f, r.porta, r.acl),
      pg_temp.porta(r.f) = r.porta
      and exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = to_regprocedure(r.f) and replace(c, '"', '') = 'search_path=public')
      and (select p.proacl::text = r.acl and pg_get_userbyid(p.proowner) = 'postgres' from pg_proc p where p.oid = to_regprocedure(r.f)),
      coalesce(pg_temp.porta(r.f), 'NÃO EXISTE') || ' | ' || coalesce((select p.proacl::text || ' ' || pg_get_userbyid(p.proowner) from pg_proc p where p.oid = to_regprocedure(r.f)), '-'));
    v_res := pg_temp.ok(v_res, format('P0b %s: tirados os blocos do lote 3 (%s blocos %s), o corpo é o de produção de 01/12/2026 (md5 sem CR %s…), e só eles há do lote 3', r.f, r.n, r.marca, left(r.m, 8)),
      md5(pg_temp.sem_lote3(v_s)) = r.m and md5(v_s) <> r.m
      and (select count(*) from pg_temp.blocos_lote3(v_s) b where b.marca = r.marca) = r.n
      and (select count(*) from pg_temp.blocos_lote3(v_s)) = r.n,
      format('%s / %s blocos', md5(pg_temp.sem_lote3(v_s)), (select count(*) from pg_temp.blocos_lote3(v_s))));
    v_res := pg_temp.ok(v_res, format('P0c %s: nenhum UPDATE/DELETE sem WHERE (pg_safeupdate)', r.f),
      not exists (select 1 from pg_temp.sem_where(v_s)), (select string_agg(x, ' | ') from pg_temp.sem_where(v_s) x));
    v_com := coalesce(obj_description(to_regprocedure(r.f), 'pg_proc'), '');
    v_res := pg_temp.ok(v_res, format('P0d %s: o comentário é o de antes (md5 %s…) + o trecho do lote 3, uma vez', r.f, left(r.mcom, 8)),
      md5(split_part(v_com, format(' P1 AGENDA (%s, 01/12/2026', r.marca), 1)) = r.mcom
      and (select count(*) from regexp_matches(v_com, format('P1 AGENDA \(%s, 01/12/2026, 2027030112(0600|0610)\)', r.marca), 'g')) = 1,
      right(v_com, 160));
  end loop;
  -- dentro dos blocos, só a troca dita (os espaços normalizados)
  v_res := pg_temp.ok(v_res, 'P0e RT-01: nos 3 blocos, a linha de antes com "and a.depois ->> ''motivo'' is distinct from ''silencio_manteve''" logo depois de "a.contada_via = ''acorde''", e nada mais',
    (select count(*) from (select pg_temp.src('public._agenda_lote_cota(date)') union all select pg_temp.src('public.agenda_vigiar(date,timestamptz)')
                           union all select pg_temp.src('public.agenda_cliente_vigiar(date,timestamptz)')) s(t),
                          pg_temp.blocos_lote3(s.t) b
      where b.marca = 'RT-01' and b.antes like '%a.dia = p_hoje and a.contada_via = ''acorde''%'
        and b.depois = replace(b.antes, 'a.contada_via = ''acorde''', 'a.contada_via = ''acorde'' and a.depois ->> ''motivo'' is distinct from ''silencio_manteve''')) = 3,
    null);
  v_s := coalesce(pg_temp.src('public.agenda_aprovacoes_da_manha(date,timestamptz)'), '');
  v_res := pg_temp.ok(v_res, 'P0f AS-01: um bloco troca o format da linha (". Mando? (%s)" vira " (%s)") e outro o título ("sim:" vira "*manda*:", no singular e no plural), e nada mais',
    exists (select 1 from pg_temp.blocos_lote3(v_s) b
             where b.antes like 'v_linha := format(''%s%s: %s. Mando? (%s)''%' and b.depois = replace(b.antes, '. Mando? (%s)', ' (%s)'))
    and exists (select 1 from pg_temp.blocos_lote3(v_s) b
                 where b.antes like 'v_bloco := case when v_total = 1 then ''📨 Mensagem ao cliente esperando o seu sim:'' else ''📨 Mensagens ao cliente esperando o seu sim:'' end'
                   and b.depois = replace(b.antes, 'esperando o seu sim:', 'esperando o seu *manda*:')),
    null);
  select string_agg(l, ' | ') into v_bl from unnest(string_to_array(v_s, E'\n')) l where l like '%Mando?%' and l !~ '^\s*--';
  v_res := pg_temp.ok(v_res, 'P0g na manhã, nenhum "Mando?" no código (só nos comentários e nas linhas "--antes:"); o rodapé de sempre (*manda cliente* / *segura cliente*) continua',
    v_bl is null
    and v_s like '%then format(''Para mandar: *manda cliente %s*. Para não mandar: *segura cliente %s*.'', v_nomes[1], v_nomes[1])%'
    and v_s like '%else format(''Para mandar: *manda cliente %s* (ou *manda cliente*: as %s). Para não mandar: *segura cliente %s*.'',%',
    v_bl);
  perform pg_temp.gravar(v_res);
end
$p0$;

-- ── A. _agenda_lote_cota com o silêncio de verdade (a fixture-fase3) ─────────────────────────────────────────────────────────────────
do $a$
declare
  v_res     jsonb := '[]'::jsonb;
  c_gustavo constant uuid := 'bb000000-0000-4000-8000-000000000001';
  c_roberto constant uuid := 'bb000000-0000-4000-8000-000000000002';
  c_vand    constant uuid := '05000000-0000-4000-8000-000000000069';
  d03       constant date := date '2026-11-03';
  r         jsonb;
  a         public.agenda_acoes;
  v_txt     text;
begin
  if coalesce(current_setting('agenda_teste.fase3', true), '') = '' then
    insert into _resultado values ('A (fixture-fase3)', true, 'PULADO: sem agenda_teste.fase3 (rode pela bancada)');
    return;
  end if;
  begin
  execute current_setting('agenda_teste.fase3');
  -- o "hoje" do teste vale também para quem lê o relógio (_hoje_brt), como em agenda_p1_silencio.sql; o ROLLBACK do fim desfaz
  create or replace function public._hoje_brt() returns date language sql stable set search_path to 'public' as $h$
    select coalesce(nullif(current_setting('agenda_teste.hoje', true), '')::date, (now() at time zone 'America/Sao_Paulo')::date)
  $h$;
  perform set_config('agenda_teste.hoje', '2026-11-08', true);
  update public.agenda_config set modo_equipe = 'ligado', modo_diaria = 'ligado', equipe_silencio_acao = 'manter' where id;
  -- a conta de antes: o corpo de hoje sem os blocos RT-01, rodado como pg_temp
  execute format('create function pg_temp.cota_antes(p_hoje date) returns integer language plpgsql stable as %L',
                 pg_temp.sem_lote3(pg_temp.src('public._agenda_lote_cota(date)')));

  v_res := pg_temp.ok(v_res, 'A0 nenhum acorde contado na ter 03/11: a vaga do dia é acordes_dia_max (1) nos dois corpos',
    (select c.acordes_dia_max from public.agenda_config c where c.id) = 1
    and public._agenda_lote_cota(d03) = 1 and pg_temp.cota_antes(d03) = 1,
    format('novo %s, antes %s', public._agenda_lote_cota(d03), pg_temp.cota_antes(d03)));

  -- A1/A3: o silêncio das 9h com 'manter' e o envio de sempre contando o acorde dele
  begin
    perform public.agenda_rotina_rodar(d03, pg_temp.em(d03, '07:45'));
    update public.whatsapp_send_queue set status = 'sent', sent_at = pg_temp.em(d03, '07:46')
     where source = 'agenda-equipe' and status = 'pending' and scheduled_for <= pg_temp.em(d03, '07:46');
    r := public.agenda_rotina_rodar(d03, pg_temp.em(d03, '09:00'));
    select * into a from public.agenda_acoes e
     where e.tipo = 'equipe' and e.payee_id = c_roberto and e.dia = d03 and e.depois ->> 'motivo' = 'silencio_manteve'
     order by e.criada_em desc, e.id desc limit 1;
    perform public.agenda_acorde_registrado(a.id, null, true, pg_temp.em(d03, '09:02'));
    v_res := pg_temp.ok(v_res, 'A1 o "Mantive o dia dele" das 09:00 (a ação silencio_manteve que a rotina cria, o acorde que saiu) contado: a vaga continua 1 no corpo novo; no de antes caía a 0 (o NOVO-agenda-p1-19)',
      a.id is not null and jsonb_array_length(r -> 'acordes') = 1 and r -> 'acordes' -> 0 ->> 'acao_id' = a.id::text
      and (select count(*) from public.agenda_acoes e where e.dia = d03 and e.contada_via = 'acorde') = 1
      and (select e.contada_via from public.agenda_acoes e where e.id = a.id) = 'acorde'
      and public._agenda_lote_cota(d03) = 1 and pg_temp.cota_antes(d03) = 0,
      format('ação %s, acordes da rodada %s, contados %s | novo %s, antes %s', a.id, jsonb_array_length(r -> 'acordes'),
             (select count(*) from public.agenda_acoes e where e.dia = d03 and e.contada_via = 'acorde'),
             public._agenda_lote_cota(d03), pg_temp.cota_antes(d03)));
    perform pg_temp.comum_contado(c_gustavo, c_vand, d03);
    v_res := pg_temp.ok(v_res, 'A3 o silêncio e um acorde comum contados: o comum gasta a vaga no corpo novo (0); no de antes, -1',
      (select count(*) from public.agenda_acoes e where e.dia = d03 and e.contada_via = 'acorde') = 2
      and public._agenda_lote_cota(d03) = 0 and pg_temp.cota_antes(d03) = -1,
      format('novo %s, antes %s', public._agenda_lote_cota(d03), pg_temp.cota_antes(d03)));
    raise exception 'desfaz' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;

  -- A2: só um acorde comum contado (sem silêncio): cai como antes
  begin
    perform pg_temp.comum_contado(c_gustavo, c_vand, d03);
    v_res := pg_temp.ok(v_res, 'A2 um acorde comum contado na ter 03/11 (sem o silêncio): a vaga cai a 0 nos dois corpos, como antes',
      public._agenda_lote_cota(d03) = 0 and pg_temp.cota_antes(d03) = 0,
      format('novo %s, antes %s', public._agenda_lote_cota(d03), pg_temp.cota_antes(d03)));
    raise exception 'desfaz' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;

  raise exception 'desfaz' using errcode = 'P0096';
  exception when sqlstate 'P0096' then null;
  end;
  perform pg_temp.gravar(v_res);
end
$a$;

-- ── B. agenda_vigiar: o acorde da vigia depois do silêncio contado (o cenário do motor) ─────────────────────────────────────────────
do $b$
declare
  v_res     jsonb := '[]'::jsonb;
  c_roberto constant uuid := 'bb000000-0000-4000-8000-000000000002';
  c_os201   constant uuid := '05000000-0000-4000-8000-000000000201';
  c_os202   constant uuid := '05000000-0000-4000-8000-000000000202';
  d30       constant date := date '2026-10-30';
  v_caso    text;
  v_corpo   text;
  r         jsonb;
  v_got     jsonb := '{}'::jsonb;
begin
  if coalesce(current_setting('agenda_teste.cenario_motor', true), '') = ''
     or not exists (select 1 from public.payees where id = c_roberto) then
    insert into _resultado values ('B (cenário do motor)', true, 'PULADO: sem agenda_teste.cenario_motor (rode pela bancada)');
    return;
  end if;
  -- a vigia de antes: o corpo de hoje sem o bloco RT-01, rodado como pg_temp
  execute format('create function pg_temp.vigiar_antes(p_hoje date, p_agora timestamptz) returns jsonb language plpgsql volatile as %L',
                 pg_temp.sem_lote3(pg_temp.src('public.agenda_vigiar(date,timestamptz)')));
  foreach v_caso in array array['nada', 'silencio', 'comum'] loop
    foreach v_corpo in array array['novo', 'antes'] loop
      begin
        -- a semana de 03 a 06/11 publicada pela vigia na qui 29/10 às 16:30 (os dois modos ligados), como em agenda_fase2_conferencia_vigia.sql
        execute current_setting('agenda_teste.cenario_motor');
        update public.agenda_config set modo_proposta = 'ligado', modo_vigia = 'ligado' where id;
        perform public.agenda_vigiar(date '2026-10-29', pg_temp.em(date '2026-10-29', '16:30'));
        if v_caso = 'silencio' then
          perform pg_temp.silencio_contado(c_roberto, c_os201, d30);
        elsif v_caso = 'comum' then
          perform pg_temp.comum_contado(c_roberto, c_os202, d30);
        end if;
        -- o Roberto não vem ter 03/11 (a perda do próximo dia útil): o replano e o acorde da vigia (V16/V17)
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
          'contados', (select count(*) from public.agenda_acoes e where e.dia = d30 and e.contada_via = 'acorde')));
        raise exception 'desfaz' using errcode = 'P0099';
      exception when sqlstate 'P0099' then null;
      end;
    end loop;
  end loop;
  v_res := pg_temp.ok(v_res, 'B0 nada contado na sex 30/10: o Roberto sai de ter 03/11 (1 violação) e o acorde da vigia ("Mudei a agenda de ter 03/11: …", perda ter 03/11) sai nos dois corpos, o mesmo texto; as contagens dos dois corpos iguais; nenhum erro',
    (v_got #>> '{nada:novo,violadas}')::int = 1 and jsonb_array_length(v_got #> '{nada:novo,acordes}') = 1
    and v_got #>> '{nada:novo,acordes,0,perda_em}' = '2026-11-03' and v_got #>> '{nada:novo,acordes,0,texto}' like 'Mudei a agenda de ter 03/11:%'
    and jsonb_array_length(v_got #> '{nada:antes,acordes}') = 1 and v_got #>> '{nada:antes,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and v_got #> '{nada:antes,contagens}' = v_got #> '{nada:novo,contagens}'
    and (v_got #>> '{nada:novo,erros}')::int = 0 and (v_got #>> '{nada:antes,erros}')::int = 0,
    (v_got -> 'nada:novo')::text || ' | ' || (v_got -> 'nada:antes')::text);
  v_res := pg_temp.ok(v_res, 'B1 com o "Mantive o dia dele" contado às 09:02 (a cota do dia, 1, "gasta" pela conta de antes): o acorde da vigia SAI no mesmo dia no corpo novo, com o texto de B0; no de antes é cortado (o "fica aberto" do NOVO-agenda-p1-07); o resto da rodada igual ao de B0',
    (v_got #>> '{silencio:novo,contados}')::int = 1 and (v_got #>> '{silencio:novo,violadas}')::int = 1
    and jsonb_array_length(v_got #> '{silencio:novo,acordes}') = 1
    and v_got #>> '{silencio:novo,acordes,0,texto}' = v_got #>> '{nada:novo,acordes,0,texto}'
    and (v_got #>> '{silencio:antes,violadas}')::int = 1 and jsonb_array_length(v_got #> '{silencio:antes,acordes}') = 0
    and v_got #> '{silencio:novo,contagens}' = v_got #> '{nada:novo,contagens}' and v_got #> '{silencio:antes,contagens}' = v_got #> '{nada:novo,contagens}'
    and (v_got #>> '{silencio:novo,erros}')::int = 0,
    (v_got -> 'silencio:novo')::text || ' | ' || (v_got -> 'silencio:antes')::text);
  v_res := pg_temp.ok(v_res, 'B2 com um acorde comum contado às 08:30: o replano acontece e o acorde da vigia é cortado nos dois corpos, como antes (A2 de agenda_fase2_conferencia_vigia.sql)',
    (v_got #>> '{comum:novo,contados}')::int = 1 and (v_got #>> '{comum:novo,violadas}')::int = 1 and jsonb_array_length(v_got #> '{comum:novo,acordes}') = 0
    and (v_got #>> '{comum:antes,violadas}')::int = 1 and jsonb_array_length(v_got #> '{comum:antes,acordes}') = 0
    and v_got #> '{comum:novo,contagens}' = v_got #> '{nada:novo,contagens}',
    (v_got -> 'comum:novo')::text || ' | ' || (v_got -> 'comum:antes')::text);
  perform pg_temp.gravar(v_res);
end
$b$;

-- ── C. agenda_cliente_vigiar: o acorde da rodada do cliente depois do silêncio contado (a fixture-fase5) ─────────────────────────────
do $c$
declare
  v_res     jsonb := '[]'::jsonb;
  c_flav    constant uuid := '05000000-0000-4000-8000-000000000104';
  c_roberto constant uuid := 'bb000000-0000-4000-8000-000000000002';
  d02       constant date := date '2026-11-02';
  c_vand    constant uuid := '05000000-0000-4000-8000-000000000069';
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
                 pg_temp.sem_lote3(pg_temp.src('public.agenda_cliente_vigiar(date,timestamptz)')));
  foreach v_caso in array array['nada', 'silencio', 'comum'] loop
    foreach v_corpo in array array['novo', 'antes'] loop
      begin
        execute current_setting('agenda_teste.fase5');
        -- a mensagem ao cliente ligada (todos os tipos, sem aprovação), como o ligar() de agenda_fase5_rodada.sql
        update public.agenda_config
           set modo_cliente = 'ligado', cliente_aprovacao_dias = 0,
               cliente_tipos_ligados = array['confirmar', 'vespera', 'acesso', 'material_chegou', 'andamento', 'pode_atrasar', 'nova_data',
                                             'pronto', 'pronto_lembrete', 'pos_servico', 'mudanca_no_dia']
         where id;
        -- R5b: o Flávio confirmou ter 03/11; a equipe saiu e a agenda não achou outro dia (a decisão está com o dono)
        update public.service_orders set client_confirmed_for = timestamptz '2026-11-03 13:00-03' where id = c_flav;
        perform set_config('agenda_teste.hoje', '2026-11-02', true);
        update public.agenda_alocacoes set estado = 'cancelada', cancelada_em = pg_temp.emt('2026-11-02 10:00'), cancelada_motivo = 'pessoa'
         where service_order_id = c_flav and estado in ('publicada', 'fixada');
        -- (o silêncio e o acorde comum noutra OS, a do Roberto: as do Flávio ficam como em R5b)
        if v_caso = 'silencio' then
          perform pg_temp.silencio_contado(c_roberto, c_vand, d02);
        elsif v_caso = 'comum' then
          perform pg_temp.comum_contado(c_roberto, c_vand, d02);
        end if;
        if v_corpo = 'novo' then
          r := public.agenda_cliente_vigiar(d02, pg_temp.emt('2026-11-02 10:15'));
        else
          r := pg_temp.cliente_vigiar_antes(d02, pg_temp.emt('2026-11-02 10:15'));
        end if;
        v_got := v_got || jsonb_build_object(v_caso || ':' || v_corpo, jsonb_build_object(
          'sem_decisao', (r #>> '{contagens,mudanca_no_dia,sem_decisao}')::int, 'acordes', r -> 'acordes', 'contagens', r -> 'contagens',
          'erros', (r ->> 'erros')::int,
          'acao_cliente', exists (select 1 from public.agenda_acoes a where a.tipo = 'cliente' and a.service_order_id = c_flav and a.executada
                                                                     and (a.depois ->> 'acorde')::boolean and a.contada_em is null),
          'contados', (select count(*) from public.agenda_acoes e where e.dia = d02 and e.contada_via = 'acorde')));
        raise exception 'desfaz' using errcode = 'P0099';
      exception when sqlstate 'P0099' then null;
      end;
    end loop;
  end loop;
  v_res := pg_temp.ok(v_res, 'C0 nada contado na seg 02/11: o acorde da rodada do cliente ("Flávio esperava a equipe amanhã: …") sai nos dois corpos; as contagens dos dois iguais; nenhum erro',
    (v_got #>> '{nada:novo,sem_decisao}')::int = 1 and jsonb_array_length(v_got #> '{nada:novo,acordes}') = 1
    and v_got #>> '{nada:novo,acordes,0,texto}' = c_texto
    and jsonb_array_length(v_got #> '{nada:antes,acordes}') = 1 and v_got #>> '{nada:antes,acordes,0,texto}' = c_texto
    and v_got #> '{nada:antes,contagens}' = v_got #> '{nada:novo,contagens}'
    and (v_got #>> '{nada:novo,erros}')::int = 0 and (v_got #>> '{nada:antes,erros}')::int = 0,
    (v_got -> 'nada:novo')::text || ' | ' || (v_got -> 'nada:antes')::text);
  v_res := pg_temp.ok(v_res, 'C1 com o "Mantive o dia dele" contado às 09:02: o acorde da rodada do cliente SAI no mesmo dia no corpo novo; no de antes é cortado (a ação fica executada e por contar, para o fechamento); o resto da rodada igual ao de C0',
    (v_got #>> '{silencio:novo,contados}')::int = 1 and jsonb_array_length(v_got #> '{silencio:novo,acordes}') = 1
    and v_got #>> '{silencio:novo,acordes,0,texto}' = c_texto
    and jsonb_array_length(v_got #> '{silencio:antes,acordes}') = 0 and (v_got #>> '{silencio:antes,acao_cliente}')::boolean
    and v_got #> '{silencio:novo,contagens}' = v_got #> '{nada:novo,contagens}' and v_got #> '{silencio:antes,contagens}' = v_got #> '{nada:novo,contagens}'
    and (v_got #>> '{silencio:novo,erros}')::int = 0,
    (v_got -> 'silencio:novo')::text || ' | ' || (v_got -> 'silencio:antes')::text);
  v_res := pg_temp.ok(v_res, 'C2 com um acorde comum contado às 08:30: o acorde da rodada do cliente é cortado nos dois corpos, como antes',
    (v_got #>> '{comum:novo,contados}')::int = 1 and jsonb_array_length(v_got #> '{comum:novo,acordes}') = 0
    and jsonb_array_length(v_got #> '{comum:antes,acordes}') = 0 and (v_got #>> '{comum:novo,acao_cliente}')::boolean
    and v_got #> '{comum:novo,contagens}' = v_got #> '{nada:novo,contagens}',
    (v_got -> 'comum:novo')::text || ' | ' || (v_got -> 'comum:antes')::text);
  perform pg_temp.gravar(v_res);
end
$c$;

-- ── M. A manhã sem o "Mando?" (a fixture-fase5) ──────────────────────────────────────────────────────────────────────────────────────
-- O prazo como a manhã escreve, a partir de valida_ate (Brasília) e do dia da manhã (o de agenda_aprovacao_na_manha.sql).
create function pg_temp.vence(p_valida timestamptz, p_hoje date) returns text language sql stable as $f$
  select 'vence ' || case when (p_valida at time zone 'America/Sao_Paulo')::date = p_hoje then ''
                          when (p_valida at time zone 'America/Sao_Paulo')::date = p_hoje + 1 then 'amanhã '
                          else public._dia_curto((p_valida at time zone 'America/Sao_Paulo')::date) || ' ' end
         || to_char(p_valida at time zone 'America/Sao_Paulo', 'FMHH24') || 'h'
         || case when extract(minute from p_valida at time zone 'America/Sao_Paulo') <> 0 then to_char(p_valida at time zone 'America/Sao_Paulo', 'MI') else '' end
$f$;
-- O prazo que a manhã usa para uma mensagem: least(valida_ate, expira_em da pergunta dela).
create function pg_temp.prazo(m public.agenda_cliente_mensagens) returns timestamptz language sql stable as $f$
  select least(m.valida_ate, coalesce((select q.expira_em from public.agenda_perguntas q where q.id = m.pergunta_id), m.valida_ate))
$f$;
-- A resposta de antes com as duas trocas do AS-01 (o título e o ". Mando? ("), no texto e em cada linhas[].texto: o que a nova tem de ser.
create function pg_temp.trocas(r jsonb) returns jsonb language sql immutable as $f$
  select r || jsonb_build_object(
           'texto', to_jsonb(replace(replace(r ->> 'texto', '. Mando? (', ' ('), 'esperando o seu sim:', 'esperando o seu *manda*:')),
           'linhas', coalesce((select jsonb_agg(case when x ? 'texto' then x || jsonb_build_object('texto', replace(x ->> 'texto', '. Mando? (', ' (')) else x end
                                                order by o)
                                 from jsonb_array_elements(r -> 'linhas') with ordinality t(x, o)), '[]'::jsonb))
$f$;

do $m$
declare
  v_res   jsonb := '[]'::jsonb;
  c_flav  constant uuid := '05000000-0000-4000-8000-000000000104';
  c_rod   constant text := 'Para mandar: *manda cliente Flávio*. Para não mandar: *segura cliente Flávio*. O texto: *agenda clientes*.';
  ma      public.agenda_cliente_mensagens;
  mb      public.agenda_cliente_mensagens;
  x       jsonb;
  r       jsonb;
  r0      jsonb;
  r2      jsonb;
  r20     jsonb;
  v_dia   date;
  v_manha timestamptz;
  v_oque  text;
  v_os    text;
begin
  if coalesce(current_setting('agenda_teste.fase5', true), '') = '' then
    insert into _resultado values ('M (fixture-fase5)', true, 'PULADO: sem agenda_teste.fase5 (rode pela bancada)');
    return;
  end if;
  begin
  execute current_setting('agenda_teste.fase5');
  -- a manhã de antes: o corpo de hoje sem os blocos AS-01 (com os do A5/A4), rodado como pg_temp
  execute format('create function pg_temp.manha_antes(p_hoje date, p_agora timestamptz) returns jsonb language plpgsql stable as %L',
                 pg_temp.sem_lote3(pg_temp.src('public.agenda_aprovacoes_da_manha(date,timestamptz)')));
  -- a mensagem ao cliente ligada com a aprovação dos primeiros dias (3: o OK do dono é pedido), como em agenda_aprovacao_na_manha.sql
  update public.agenda_config
     set modo_cliente = 'ligado', cliente_aprovacao_dias = 3,
         cliente_tipos_ligados = array['confirmar', 'vespera', 'acesso', 'material_chegou', 'andamento', 'pode_atrasar', 'nova_data',
                                       'pronto', 'pronto_lembrete', 'pos_servico', 'mudanca_no_dia']
   where id;
  -- a véspera do Flávio (ter 03/11; sai seg 02/11 09:00), pela rodada, registrada às 09:30 de sex 30/10
  perform set_config('agenda_teste.hoje', '2026-10-30', true);
  x := public._agenda_cliente_registrar('vespera', null, c_flav, date '2026-11-03', '{}'::jsonb, pg_temp.emt('2026-11-02 09:00'),
                                        null, 'rodada', null, pg_temp.emt('2026-10-30 09:30'));
  select * into ma from public.agenda_cliente_mensagens m where m.id = (x ->> 'id')::uuid;
  v_dia := (ma.valida_ate at time zone 'America/Sao_Paulo')::date;
  v_manha := (v_dia::timestamp + time '07:30') at time zone 'America/Sao_Paulo';
  v_oque := public._agenda_cliente_o_que(ma.tipo, coalesce((ma.base ->> 'dia_alvo')::date, ma.dia_alvo));
  r := public.agenda_aprovacoes_da_manha(v_dia, v_manha);
  r0 := pg_temp.manha_antes(v_dia, v_manha);
  v_res := pg_temp.ok(v_res, 'M1 uma mensagem esperando o dono: "📨 Mensagem ao cliente esperando o seu *manda*:", a linha "Flávio: <o que> (vence <hora>)" sem "Mando?" (em texto e em linhas[]) e o rodapé de sempre',
    ma.estado = 'aguardando_dono' and ma.aprovacao = 'pedida' and (r ->> 'total')::int = 1
    and r #>> '{linhas,0,texto}' = format('Flávio: %s (%s)', v_oque, pg_temp.vence(pg_temp.prazo(ma), v_dia))
    and r ->> 'texto' = '📨 Mensagem ao cliente esperando o seu *manda*:' || E'\n' || '• ' || (r #>> '{linhas,0,texto}') || E'\n' || c_rod,
    r ->> 'texto');
  v_res := pg_temp.ok(v_res, 'M3a uma mensagem, contra o corpo de antes: byte a byte o mesmo, salvo o título e o ". Mando? (" (no texto e em linhas[].texto); o de antes dizia "Mando?"',
    r = pg_temp.trocas(r0) and r <> r0 and r0 #>> '{linhas,0,texto}' = format('Flávio: %s. Mando? (%s)', v_oque, pg_temp.vence(pg_temp.prazo(ma), v_dia))
    and r0 ->> 'texto' like '📨 Mensagem ao cliente esperando o seu sim:%',
    r0::text);
  -- a confirmação dele, que sai antes (sáb 31/10 10:00) e vence 1 dia depois da véspera (o molde de agenda_fechamento_vence_primeiro.sql)
  x := public._agenda_cliente_registrar('confirmar', null, c_flav, date '2026-11-03', '{}'::jsonb, pg_temp.emt('2026-10-31 10:00'),
                                        ma.valida_ate + interval '1 day', 'rodada', null, pg_temp.emt('2026-10-30 09:35'));
  select * into mb from public.agenda_cliente_mensagens m where m.id = (x ->> 'id')::uuid;
  select so.service_order_number into v_os from public.service_orders so where so.id = c_flav;
  r2 := public.agenda_aprovacoes_da_manha(v_dia, v_manha);
  r20 := pg_temp.manha_antes(v_dia, v_manha);
  v_res := pg_temp.ok(v_res, 'M2 duas do mesmo cliente: "📨 Mensagens ao cliente esperando o seu *manda*:", as 2 linhas "Flávio (<OS>): <o que> (vence …)" (a que vence primeiro em cima), nenhuma com "Mando?", e o rodapé de sempre',
    mb.estado = 'aguardando_dono' and mb.aprovacao = 'pedida' and (r2 ->> 'total')::int = 2
    and r2 #>> '{linhas,0,texto}' = format('Flávio (%s): %s (%s)', v_os, v_oque, pg_temp.vence(pg_temp.prazo(ma), v_dia))
    and r2 #>> '{linhas,1,texto}' = format('Flávio (%s): %s (%s)', v_os,
                                           public._agenda_cliente_o_que(mb.tipo, coalesce((mb.base ->> 'dia_alvo')::date, mb.dia_alvo)),
                                           pg_temp.vence(pg_temp.prazo(mb), v_dia))
    and r2 ->> 'texto' = '📨 Mensagens ao cliente esperando o seu *manda*:' || E'\n' || '• ' || (r2 #>> '{linhas,0,texto}') || E'\n'
                         || '• ' || (r2 #>> '{linhas,1,texto}') || E'\n' || c_rod,
    r2 ->> 'texto');
  v_res := pg_temp.ok(v_res, 'M3b duas mensagens, contra o corpo de antes: byte a byte o mesmo, salvo o título no plural e os ". Mando? ("; o de antes dizia "📨 Mensagens ao cliente esperando o seu sim:"',
    r2 = pg_temp.trocas(r20) and r20 ->> 'texto' like '📨 Mensagens ao cliente esperando o seu sim:%'
    and (select count(*) from regexp_matches(r20 ->> 'texto', 'Mando\?', 'g')) = 2,
    r20 ->> 'texto');
  v_res := pg_temp.ok(v_res, 'M4 nenhum "Mando?" em nenhuma das respostas novas (texto, linhas e o resto)',
    position('Mando' in r::text) = 0 and position('Mando' in r2::text) = 0
    and position('Mando' in public.agenda_aprovacoes_da_manha(v_dia, v_manha)::text) = 0,
    null);
  raise exception 'desfaz' using errcode = 'P0096';
  exception when sqlstate 'P0096' then null;
  end;
  perform pg_temp.gravar(v_res);
end
$m$;

select teste, ok, detalhe from _resultado order by teste;

rollback;

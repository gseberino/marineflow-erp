-- Agenda: o texto que vai à equipe diz o serviço com clareza (15/12/2026).
--
-- O caso (Alex, ter 15/12): a ficha dizia "8h no motorhome do MP, com o Gustavo; 13h no motorhome do MP, com o Gustavo. O que
-- fazer: 1) (MP) Adaptação da extensão para tomada de 3 pinos 20 A…; 2) (MP) Testar e conferir antes de entregar (Gás GLP) — com
-- o Gustavo. É o último dia no motorhome do MP: tem que ficar tudo pronto. É o último dia no motorhome do MP: tem que ficar
-- tudo pronto." e a confirmação "Hoje é MP às 8h e MP às 13h". Dois veículos diferentes (o micro-ônibus Scheid do Sr. Mendonça,
-- OS-00150, e o Iveco Daily, OS-00151) viravam o mesmo "motorhome do MP"; sem número de OS; o serviço cortado com "…"; a frase
-- do último dia repetida; e o teste do gás aparecia solto, sem dizer que os 3 serviços da OS já estavam feitos.
--
-- O que muda: agenda_equipe_ficha vira uma capa. A de antes passa a _agenda_equipe_ficha_base, sem mudar uma letra; a capa
-- devolve o mesmo, e com app_settings.agenda_equipe_texto = 'claro' troca texto_ficha, texto_resposta, texto_confirmar,
-- texto_curto e texto_como_foi pelos de _agenda_equipe_textos_claros:
--   - cada OS com horário (início–fim), número, nome do veículo/barco, local e com quem; cliente uma vez só quando é um;
--   - cada tarefa pelo nome do serviço (sem o veículo repetido no fim) e a 1ª frase da descrição (o que fazer de fato);
--   - o teste final de segurança diz o que conferir e se o resto da OS já está feito;
--   - "fecha amanhã" uma vez só, com o número da OS;
--   - a diária ou a comissão da pessoa, se estiver cadastrada (work_profiles / payees.commission_percentage);
--   - em linhas, para ler no celular.
-- Entra 'antigo' (o texto de sempre, byte a byte): só vira 'claro' com o OK do dono ao exemplo.
-- Passando de 600 letras com o detalhe, tenta sem o detalhe; passando ainda, fica o de antes (a fila corta em 600; o que a 7f
-- soma vai à parte quando não cabe).

do $$
begin
  if not exists (select 1 from pg_proc where proname = '_agenda_equipe_ficha_base' and pronamespace = 'public'::regnamespace) then
    alter function public.agenda_equipe_ficha(uuid, date, date) rename to _agenda_equipe_ficha_base;
  end if;
end $$;

create or replace function public._agenda_equipe_texto_modo()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select lower(trim(both '"' from s.value)) from public.app_settings s where s.key = 'agenda_equipe_texto'), 'antigo');
$$;

create or replace function public._agenda_primeira_minuscula(p text)
returns text
language sql
immutable
as $$
  select case when p is null or p = '' or substr(p, 2, 1) ~ '[[:upper:]]' then p else lower(left(p, 1)) || substr(p, 2) end;
$$;

-- nome todo em maiúsculas ("MP MOTOR HOMES") fica legível ("MP Motor Homes"): sigla de até 3 letras continua sigla
create or replace function public._agenda_nome_legivel(p text)
returns text
language sql
immutable
as $$
  select case when p is null or p <> upper(p) then p
              else (select string_agg(case when char_length(w) <= 3 then w else initcap(w) end, ' ' order by o)
                      from regexp_split_to_table(btrim(p), '\s+') with ordinality t(w, o)) end;
$$;

create or replace function public._agenda_com_ponto(p text)
returns text
language sql
immutable
as $$
  select case when p is null or p ~ '[.!?]$' then p else p || '.' end;
$$;

-- Uma tarefa dita com clareza. p_detalhe: junta a 1ª frase da descrição do serviço (o que fazer de fato).
create or replace function public._agenda_tarefa_clara(p_tarefa uuid, p_detalhe boolean)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t        record;
  v        text;
  v_det    text;
  v_feitos int;
  v_vivos  int;
  v_marca  text;
begin
  select ot.texto, ot.origem, ot.service_order_id, s.name_snapshot, s.description_snapshot, ve.name as bem
    into t
    from public.os_tarefas ot
    left join public.service_order_services s on s.id = ot.service_order_service_id
    join public.service_orders so on so.id = ot.service_order_id
    left join public.vessels ve on ve.id = so.vessel_id
   where ot.id = p_tarefa;
  if not found then
    return null;
  end if;

  if t.origem = 'seguranca' and t.texto ~* '^testar e conferir antes de entregar \(.+\)$' then
    v := 'Teste final antes de entregar: conferir ' || public._agenda_primeira_minuscula(substring(t.texto from '\((.+)\)$')) || '.';
    if p_detalhe then
      select count(*) filter (where x.estado = 'feita'), count(*) filter (where x.estado = 'viva')
        into v_feitos, v_vivos
        from public.os_tarefas x
       where x.service_order_id = t.service_order_id and x.origem = 'orcamento';
      if v_feitos > 0 and v_vivos = 0 then
        v := v || case when v_feitos = 1 then ' O serviço desta OS já está feito.'
                       else format(' Os %s serviços desta OS já estão feitos.', v_feitos) end;
      end if;
    end if;
    return v;
  end if;

  v := coalesce(nullif(btrim(t.name_snapshot), ''), regexp_replace(t.texto, '…$', ''));
  -- o nome do serviço às vezes leva o veículo no fim ("… - micro-ônibus Scheid do Sr. Mendonça"): a ficha já diz o veículo
  v_marca := lower(split_part(btrim(coalesce(t.bem, '')), ' ', 1));
  if char_length(v_marca) >= 4 and position(' - ' in v) > 0
     and position(v_marca in lower(substr(v, position(' - ' in v)))) > 0 then
    v := split_part(v, ' - ', 1);
  end if;
  v := regexp_replace(v, '…$', '');

  if p_detalhe and t.description_snapshot is not null then
    v_det := regexp_replace(btrim(split_part(btrim(t.description_snapshot), '. ', 1)), '\.$', '');
    if v_det !~* '^(valor|inclui|preço|obs)' and char_length(v_det) between 10 and 200 and lower(v_det) <> lower(v) then
      v := v || ': ' || public._agenda_primeira_minuscula(v_det);
    end if;
  end if;
  return public._agenda_com_ponto(v);
end;
$$;

create or replace function public._agenda_equipe_textos_claros(p_payee uuid, p_dia date, p_hoje date, b jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c_nl       constant text := chr(10);
  cf         public.agenda_config := public._agenda_cfg();
  v_dono     uuid := public._agenda_dono(null);
  v_nome     text;
  v_gustavo  text;
  v_dia_txt  text;
  v_ref      text;
  v_clis     text[];
  v_um_cli   boolean;
  o          jsonb;
  v_osid     uuid;
  v_num      text;
  v_bem      text;
  v_cli      text;
  v_fim      timestamptz;
  v_turnos   text[];
  v_quem     text[];
  v_local    text;
  v_ini      text;
  v_cab      text;
  v_linhas   text[];
  v_blocos   text[];
  v_conf     text[] := '{}';
  v_curto    text[] := '{}';
  v_fecha    text[];
  v_fecha_tx text;
  v_pago     text;
  v_acesso   text;
  v_corpo    text;
  v_ficha    text;
  v_resp     text;
  v_cf       text;
  v_perg     jsonb;
  v_detalhe  boolean;
  wp         record;
  v_pct      numeric;
begin
  if not coalesce((b ->> 'tem_plano')::boolean, false) or jsonb_array_length(coalesce(b -> 'os', '[]'::jsonb)) = 0 then
    return '{}'::jsonb;
  end if;
  select public._agenda_nome_curto(p.name), p.commission_percentage into v_nome, v_pct from public.payees p where p.id = p_payee;
  v_gustavo := coalesce('o ' || (select public._agenda_nome_curto(p.name) from public.payees p where p.id = v_dono), 'o responsável');
  v_dia_txt := public._agenda_dia_da_equipe(p_dia, p_hoje);
  v_ref := case when p_dia = p_hoje then 'hoje' when p_dia = p_hoje + 1 then 'amanhã' else 'no dia' end;

  select array_agg(distinct public._agenda_nome_legivel(coalesce(nullif(cl.display_name, ''), cl.name))) into v_clis
    from jsonb_array_elements(b -> 'os') e
    join public.service_orders so on so.id = (e ->> 'os')::uuid
    left join public.clients cl on cl.id = so.client_id;
  v_um_cli := coalesce(cardinality(v_clis), 0) = 1 and v_clis[1] is not null;

  -- a diária ou a comissão, só se estiver cadastrada
  select w.modo_pagamento, w.valor_diaria, w.valor_hora into wp from public.work_profiles w where w.payee_id = p_payee limit 1;
  if found and wp.modo_pagamento = 'diaria' and wp.valor_diaria > 0 then
    v_pago := 'Diária: R$ ' || replace(to_char(wp.valor_diaria, 'FM999990.00'), '.', ',') || '.';
  elsif found and wp.modo_pagamento = 'hora' and wp.valor_hora > 0 then
    v_pago := 'Valor da hora: R$ ' || replace(to_char(wp.valor_hora, 'FM999990.00'), '.', ',') || '.';
  elsif v_pct > 0 then
    v_pago := 'Sua comissão: ' || replace(to_char(v_pct, 'FM990.##'), '.', ',') || '%.';
    v_pago := replace(v_pago, ',%', '%');
  end if;

  -- a frase do acesso (7d), se a ficha de antes a trouxe
  v_acesso := substring(b ->> 'texto_ficha' from '(O acesso .* eu te aviso\.)');

  -- as OS que fecham no dia (último dia ou prazo) pelas quais a pessoa responde: uma frase só
  if cf.tarefas_cobrar_vespera then
    v_fecha := array(
      select distinct so.service_order_number
        from (select u from jsonb_array_elements(coalesce(b -> 'tarefas' -> 'ultimo_dia', '[]'::jsonb)) u
              union all
              select u from jsonb_array_elements(coalesce(b -> 'tarefas' -> 'prazo', '[]'::jsonb)) u) z
        join public.service_orders so on so.id = (z.u ->> 'os')::uuid
       where coalesce(b -> 'tarefas' -> 'responde', '[]'::jsonb) ? (z.u ->> 'os'));
    if cardinality(v_fecha) = 1 then
      v_fecha_tx := format('A %s termina %s: tem que sair pronta.', v_fecha[1], v_ref);
    elsif cardinality(v_fecha) > 1 then
      v_fecha_tx := format('As %s OS terminam %s: tudo tem que sair pronto.',
                           case cardinality(v_fecha) when 2 then 'duas' when 3 then 'três' else cardinality(v_fecha)::text end, v_ref);
    end if;
  end if;

  foreach v_detalhe in array array[true, false] loop
    v_blocos := '{}';
    v_conf := '{}';
    v_curto := '{}';
    for o in select e from jsonb_array_elements(b -> 'os') e order by (e ->> 'inicio')::timestamptz, e ->> 'os' loop
      v_osid := (o ->> 'os')::uuid;
      select so.service_order_number, nullif(btrim(ve.name), ''), public._agenda_nome_legivel(coalesce(nullif(cl.display_name, ''), cl.name))
        into v_num, v_bem, v_cli
        from public.service_orders so
        left join public.vessels ve on ve.id = so.vessel_id
        left join public.clients cl on cl.id = so.client_id
       where so.id = v_osid;
      v_bem := coalesce(v_bem, regexp_replace(public._agenda_bem_da_os(v_osid), '^(no|na|nos|nas) ', ''));
      select max(upper(a.periodo)), array_agg(distinct a.turno) into v_fim, v_turnos
        from public.agenda_alocacoes a
       where a.payee_id = p_payee and a.dia = p_dia and a.service_order_id = v_osid
         and a.estado in ('publicada', 'fixada') and a.tipo <> 'reserva';
      v_quem := array(
        select 'o ' || x.nome
          from (select distinct on (bb.payee_id) bb.payee_id, public._agenda_nome_curto(py.name) as nome,
                       bb.payee_id = v_dono or py.kind = 'socio' as dono
                  from public.agenda_alocacoes bb join public.payees py on py.id = bb.payee_id
                 where bb.service_order_id = v_osid and bb.dia = p_dia and bb.estado in ('publicada', 'fixada') and bb.tipo <> 'reserva'
                   and bb.payee_id <> p_payee and bb.turno = any (v_turnos)) x
         order by x.dono desc, x.nome, x.payee_id);
      v_local := public._agenda_local_da_os(v_osid);
      v_ini := public._agenda_hora_curta((o ->> 'inicio')::timestamptz);

      v_cab := v_ini || coalesce(' às ' || public._agenda_hora_curta(v_fim), '') || ' – ' || coalesce(v_num, 'OS') || ', ' || v_bem
               || case when not v_um_cli and v_cli is not null then ' (' || v_cli || ')' else '' end
               || coalesce(', ' || v_local, '')
               || case when cardinality(v_quem) > 0 then ', com ' || public._agenda_lista(v_quem, null) else '' end;

      v_linhas := array(
        select format('%s) %s', i ->> 'n', public._agenda_tarefa_clara((i ->> 'tarefa')::uuid, v_detalhe))
               || case when (i ->> 'com_dono')::boolean and cardinality(v_quem) = 0 then ' Com ' || v_gustavo || '.' else '' end
          from jsonb_array_elements(coalesce(b -> 'tarefas' -> 'itens', '[]'::jsonb)) i
         where i ->> 'os' = v_osid::text and i ->> 'tarefa' is not null
         order by (i ->> 'n')::int);
      if cardinality(v_linhas) = 0 then
        -- sem tarefas no dia: os serviços da OS que ainda não estão feitos
        v_linhas := array(
          select '• ' || public._agenda_com_ponto(
                   case when v_detalhe and s.description_snapshot is not null
                             and split_part(btrim(s.description_snapshot), '. ', 1) !~* '^(valor|inclui|preço|obs)'
                        then split_part(s.name_snapshot, ' - ', 1) || ': '
                             || public._agenda_primeira_minuscula(regexp_replace(split_part(btrim(s.description_snapshot), '. ', 1), '\.$', ''))
                        else split_part(s.name_snapshot, ' - ', 1) end)
            from public.service_order_services s
           where s.service_order_id = v_osid and coalesce(s.field_status, 'a_fazer') <> 'feito'
           order by s.created_at, s.id);
      end if;

      v_blocos := v_blocos || (v_cab || case when cardinality(v_linhas) > 0 then c_nl || array_to_string(v_linhas, c_nl) else '' end);
      v_conf := v_conf || (v_ini || ' ' || coalesce(v_num, 'OS') || ' (' || v_bem || ')');
      v_curto := v_curto || (v_ini || ' ' || coalesce(v_num, 'OS') || ', ' || v_bem);
    end loop;

    v_corpo := format('%s, %s%s:', v_nome,
                      case when cardinality(v_blocos) = 1 then 'seu serviço de ' else 'seus serviços de ' end || v_dia_txt,
                      case when v_um_cli then ' – cliente ' || v_clis[1] else '' end)
               || c_nl || c_nl || array_to_string(v_blocos, c_nl || c_nl)
               || case when v_fecha_tx is not null or v_pago is not null or v_acesso is not null then c_nl else '' end
               || coalesce(c_nl || v_fecha_tx, '')
               || coalesce(c_nl || v_pago, '')
               || coalesce(c_nl || v_acesso, '');
    v_ficha := v_corpo || c_nl || c_nl || 'Responde OK para confirmar, ou me diz o que não dá.';
    exit when char_length(v_ficha) <= 600;
  end loop;
  if char_length(v_ficha) > 600 then
    return '{}'::jsonb;
  end if;
  v_resp := v_corpo || c_nl || c_nl || format('Dúvida, fala com %s.', v_gustavo);

  -- o "como foi": as tarefas do dia pelo número, com a OS
  v_perg := coalesce(b -> 'tarefas' -> 'pergunta', '[]'::jsonb);
  if jsonb_array_length(v_perg) > 0 then
    v_cf := format('%s, como foi hoje?', v_nome) || c_nl
            || (select string_agg(format('%s) %s%s', q ->> 'n',
                                         coalesce((select so.service_order_number || ' – '
                                                     from jsonb_array_elements(coalesce(b -> 'tarefas' -> 'itens', '[]'::jsonb)) i
                                                     join public.service_orders so on so.id = (i ->> 'os')::uuid
                                                    where i ->> 'n' = q ->> 'n' limit 1), ''),
                                         coalesce((select public._agenda_primeira_minuscula(public._agenda_tarefa_clara((i ->> 'tarefa')::uuid, false))
                                                     from jsonb_array_elements(coalesce(b -> 'tarefas' -> 'itens', '[]'::jsonb)) i
                                                    where i ->> 'n' = q ->> 'n' and i ->> 'tarefa' is not null limit 1),
                                                  public._agenda_com_ponto(regexp_replace(q ->> 'texto', '…$', '')))),
                                  c_nl order by (q ->> 'n')::int)
                  from jsonb_array_elements(v_perg) q)
            || c_nl
            || case when jsonb_array_length(v_perg) = 1 then 'Se ficou pronto, responde OK. Se faltou, responde: ok, faltou.'
                    else format('Se ficou tudo pronto, responde OK. Se faltou alguma, responde OK e o número (ex.: ok, faltou a %s).',
                                v_perg -> -1 ->> 'n') end;
    if char_length(v_cf) > 330 then
      v_cf := null;
    end if;
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'texto_ficha', v_ficha,
    'texto_resposta', v_resp,
    'texto_confirmar', format('Bom dia, %s. Hoje: %s. Tá confirmado? Responde OK.', v_nome, public._agenda_lista(v_conf, null)),
    'texto_curto', format('%s: %s.', public._agenda_maiuscula(v_dia_txt), array_to_string(v_curto, '; ')) || coalesce(' ' || v_acesso, ''),
    'texto_como_foi', v_cf,
    'texto_claro', true));
end;
$$;

comment on function public._agenda_equipe_textos_claros(uuid, date, date, jsonb) is
  'Agenda (15/12/2026): os textos claros à equipe a partir da ficha de antes (b): OS com horário, número, veículo/barco, local e com quem; tarefas pelo nome do serviço e a 1ª frase da descrição; "fecha amanhã" uma vez; diária ou comissão se cadastrada. {} quando não cabe (a capa fica com o de antes).';

create or replace function public.agenda_equipe_ficha(p_payee uuid, p_dia date, p_hoje date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  b jsonb := public._agenda_equipe_ficha_base(p_payee, p_dia, p_hoje);
begin
  if public._agenda_equipe_texto_modo() = 'claro' and coalesce((b ->> 'tem_plano')::boolean, false) then
    return b || public._agenda_equipe_textos_claros(p_payee, p_dia, p_hoje, b);
  end if;
  return b;
end;
$$;

comment on function public.agenda_equipe_ficha(uuid, date, date) is
  'Agenda: a ficha de uma pessoa num dia. Capa (15/12/2026) de _agenda_equipe_ficha_base (a de antes, ver o comentário dela): com app_settings.agenda_equipe_texto = claro, os textos vêm de _agenda_equipe_textos_claros; senão, a de antes, byte a byte. Só service_role.';

revoke all on function public.agenda_equipe_ficha(uuid, date, date) from public, anon, authenticated;
grant execute on function public.agenda_equipe_ficha(uuid, date, date) to service_role;
revoke all on function public._agenda_equipe_ficha_base(uuid, date, date) from public, anon, authenticated;
grant execute on function public._agenda_equipe_ficha_base(uuid, date, date) to service_role;
revoke all on function public._agenda_equipe_textos_claros(uuid, date, date, jsonb) from public, anon, authenticated;
revoke all on function public._agenda_tarefa_clara(uuid, boolean) from public, anon, authenticated;
revoke all on function public._agenda_equipe_texto_modo() from public, anon, authenticated;

insert into public.app_settings (key, value) values ('agenda_equipe_texto', 'antigo') on conflict (key) do nothing;

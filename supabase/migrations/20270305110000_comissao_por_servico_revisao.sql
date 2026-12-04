-- Revisão da comissão por serviço — 04/12/2026 (pedido do dono: "revise toda essa funcionalidade … não vá acontecer
-- nenhum problema de gravação na OS").
--
-- O QUE A REVISÃO ACHOU NO BANCO E O QUE MUDA (quatro corpos; o resto de 20270305100000 fica como está):
--   1. servicos_do_prestador (a lista de Diárias › serviços): a comissão por serviço "aguardando o cliente" aparecia com o
--      valor do dia em que foi lançada (o _valor_do_servico devolve o gravado na base 'servico'). Passa a usar
--      _valor_da_comissao, o mesmo valor vivo da folha e do resumo.
--   2. resumo_comissao_comissionado (o texto que vai ao técnico): o nome do serviço ia cru, com o ruído de escritório
--      ("— CORTESIA", "valor provisório", "Justificativa: …", preço); e a comissão da OS inteira mostrava a observação
--      interna (descricao). Agora o serviço sai pelo título curto da via do técnico e a OS inteira sai "Serviços da OS"
--      (decisão 4 do dono: sem as observações).
--   3. registrar_comissao_servico:
--      a) trava a OS antes de somar o teto: dois lançamentos ao mesmo tempo no mesmo serviço (tela e assistente, dois
--         comissionados) não passam juntos dos 30%;
--      b) comissão já paga ou aprovada (Contas a Pagar) não muda por aqui — mudaria o valor depois do dinheiro sair;
--      c) a descrição guarda o nome do serviço: "Instalação das baterias: instalou e testou". Antes, com o "o que fez",
--         o nome sumia — e a conta corrente (extrato) mostra só "Serviço OS-00129" + a descrição;
--      d) valor que arredonda para R$ 0,00 (0,004) recusa com a mesma frase do zero, em vez de gravar comissão de zero.
--   4. apagar_servico_prestador: a comissão paga ou aprovada não se apaga por aqui (o mesmo item 3b).
--
-- O QUE NÃO MUDA: nenhum dado é escrito; as regras de antes (teto da soma, OS inteira OU por serviço, serviço com
-- comissão não sai, congelar quando o cliente paga) e os privilégios (create or replace os mantém).
--
-- Teste: supabase/tests/comissao_por_servico.sql (T18–T22, bancada e produção, termina em ROLLBACK).
-- Desfazer: D:/IA-HBR/Trabalho/folha-comissao/revisao/voltar-revisao.sql (os corpos de produção de 04/12).

set lock_timeout = '3s';

-- ── 0) guarda: os corpos trocados são os de produção (ou os daqui, numa 2ª rodada) ─────────────────────────────────────
do $guarda$
declare
  r record;
  v_md5 text;
begin
  for r in select * from (values
    ('public.servicos_do_prestador(uuid,uuid)', '6e8ed153cf7ac31cdbb0c6be7a189463', '98ef1670ccdec997338dc0928144348d'),
    ('public.resumo_comissao_comissionado(uuid,date,date,uuid)', '2d0ad6a89b98347899f632ca237c043b', '6ab42af5b47e9986534ec540182d182a'),
    ('public.registrar_comissao_servico(uuid,uuid,numeric,numeric,text,uuid,boolean)', '89a5f2a990802b0547dbf114f0f451f1', 'bd9fbdf7daff3efefc983798e1e2fc0e'),
    ('public.apagar_servico_prestador(uuid,uuid)', 'ee52297c3db0227b66a34ffbce631c8e', '47059c1d4b4e003b820e741be6f8498a')
  ) as t(f, producao, novo)
  loop
    select md5(replace(p.prosrc, E'\r', '')) into v_md5 from pg_proc p where p.oid = r.f::regprocedure;
    if v_md5 is distinct from r.producao and v_md5 is distinct from r.novo then
      raise exception 'comissao_por_servico_revisao: % mudou desde 04/12/2026 (md5 do corpo %). Reveja a migration antes de aplicar.',
        r.f, v_md5;
    end if;
  end loop;
end
$guarda$;

-- ── 1) a lista do prestador: o valor vivo ────────────────────────────────────────────────────────────────────────────
create or replace function public.servicos_do_prestador(p_favorecido_id uuid, p_autor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_autor uuid := public._autor_do_financeiro(p_autor);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'os_id', so.id, 'numero', so.service_order_number,
             'cliente', cl.name, 'barco', ve.name, 'status_os', so.status, 'pagamento_os', so.payment_status,
             'modo', c.modo, 'percentual', c.percentage, 'base', c.base,
             'rotulo', public._rotulo_do_servico(c.modo, c.percentage, c.base),
             -- revisão 04/12/2026: o mesmo valor vivo da folha (a base 'servico' acompanha a linha até o cliente pagar)
             'valor', public._valor_da_comissao(c.id),
             'descricao', c.descricao, 'data_servico', c.data_servico,
             'cliente_pagou_em', c.cliente_pagou_em,
             'situacao', case when c.cliente_pagou_em is null then 'aguardando_cliente' else 'na_conta' end)
           order by (c.cliente_pagou_em is not null), coalesce(c.cliente_pagou_em, c.data_servico) desc, so.service_order_number)
      from public.commissions c
      join public.service_orders so on so.id = c.service_order_id
      left join public.clients cl on cl.id = so.client_id
      left join public.vessels ve on ve.id = so.vessel_id
     where c.payee_id = p_favorecido_id and c.modo is not null and c.status is distinct from 'cancelled'), '[]'::jsonb);
end;
$$;

-- ── 2) o resumo ao comissionado: o título curto da via; a OS inteira sem a observação interna ─────────────────────────
create or replace function public.resumo_comissao_comissionado(
  p_favorecido_id uuid,
  p_de date,
  p_ate date,
  p_autor uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_autor uuid := public._autor_do_financeiro(p_autor);
  v_fav public.payees%rowtype;
  v_linhas jsonb;
  v_total numeric;
  v_texto text;
begin
  select * into v_fav from public.payees where id = p_favorecido_id;
  if v_fav.id is null then raise exception 'Comissionado não encontrado.' using errcode = 'P0001'; end if;
  if p_de is null or p_ate is null or p_ate < p_de then
    raise exception 'Período inválido.' using errcode = 'P0001';
  end if;

  with r as (
    select so.service_order_number as numero, (so.check_out_at at time zone 'America/Sao_Paulo')::date as data,
           case when s.id is not null then private._via_titulo_curto(s.name_snapshot) else 'Serviços da OS' end as servico,
           num.numero as n, public._valor_da_comissao(c.id) as valor
      from public.commissions c
      join public.service_orders so on so.id = c.service_order_id
      left join public.service_order_services s on s.id = c.service_order_service_id
      left join private._via_linhas_numeradas(c.service_order_id) num on num.linha_id = c.service_order_service_id
     where c.payee_id = p_favorecido_id and c.modo is not null and c.status is distinct from 'cancelled'
       and so.status in ('completed', 'invoiced') and so.check_out_at is not null
       and (so.check_out_at at time zone 'America/Sao_Paulo')::date between p_de and p_ate
  )
  select coalesce(jsonb_agg(jsonb_build_object('numero', numero, 'data', data, 'servico', servico, 'valor', valor)
                            order by data, numero, n nulls first), '[]'::jsonb),
         coalesce(sum(valor), 0),
         string_agg(format('• %s (%s) — %s: %s', numero, to_char(data, 'DD/MM'), servico, public._brl(valor)), E'\n'
                    order by data, numero, n nulls first)
    into v_linhas, v_total, v_texto
    from r;

  v_texto := format('Oi, %s! Seus serviços de %s a %s:', split_part(v_fav.name, ' ', 1),
                    to_char(p_de, 'DD/MM'), to_char(p_ate, 'DD/MM/YYYY'))
             || E'\n' || coalesce(v_texto, 'Nenhum serviço lançado no período.')
             || case when v_total > 0 then E'\n' || format('Total: %s', public._brl(v_total)) else '' end;

  return jsonb_build_object('favorecido', jsonb_build_object('id', v_fav.id, 'nome', v_fav.name, 'telefone', v_fav.phone),
                            'de', p_de, 'ate', p_ate, 'linhas', v_linhas, 'total', v_total, 'texto', v_texto);
end;
$$;

-- ── 3) lançar (ou corrigir) a comissão de um serviço ─────────────────────────────────────────────────────────────────
create or replace function public.registrar_comissao_servico(
  p_linha_id uuid,
  p_favorecido_id uuid,
  p_valor numeric default null,
  p_percentual numeric default null,
  p_descricao text default null,
  p_autor uuid default null,
  p_simular boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_autor uuid := public._autor_do_financeiro(p_autor);
  v_fav public.payees%rowtype;
  v_l record;
  v_n integer;
  v_antes public.commissions%rowtype;
  v_os_inteira public.commissions%rowtype;
  v_modo text;
  v_pagou date;
  v_base numeric;
  v_teto_pct numeric := public._teto_servico_pct();
  v_teto numeric;
  v_valor numeric;
  v_outros numeric;
  v_desde date;
  v_id uuid;
  v_obs text := nullif(btrim(p_descricao), '');
  v_txt text[] := '{}';
begin
  select * into v_fav from public.payees where id = p_favorecido_id;
  if v_fav.id is null or not v_fav.active then
    raise exception 'Comissionado não encontrado entre os favorecidos ativos.' using errcode = 'P0001';
  end if;
  if v_fav.kind not in ('prestador', 'comissionado', 'diarista') then
    raise exception '% não recebe comissão de serviço (cadastro: %).', v_fav.name, v_fav.kind using errcode = 'P0001';
  end if;

  select s.id, s.name_snapshot as servico, s.service_order_id as os_id, so.service_order_number as numero, so.status,
         so.payment_status, (so.check_out_at at time zone 'America/Sao_Paulo')::date as concluida_em,
         cl.name as cliente, ve.name as barco
    into v_l
    from public.service_order_services s
    join public.service_orders so on so.id = s.service_order_id
    left join public.clients cl on cl.id = so.client_id
    left join public.vessels ve on ve.id = so.vessel_id
   where s.id = p_linha_id;
  if v_l.id is null then raise exception 'Serviço não encontrado.' using errcode = 'P0001'; end if;
  if v_l.status = 'cancelled' then
    raise exception 'A % está cancelada: comissão em OS cancelada não se paga.', v_l.numero using errcode = 'P0001';
  end if;
  -- revisão 04/12/2026 (3a): um lançamento por OS de cada vez — o teto é da SOMA dos comissionados do serviço, e dois
  -- lançamentos ao mesmo tempo leriam o "já lançado para outros" um sem o outro. Só ao gravar (simular não trava).
  if not p_simular then
    perform 1 from public.service_orders where id = v_l.os_id for update;
  end if;
  select x.numero into v_n from private._via_linhas_numeradas(v_l.os_id) x where x.linha_id = v_l.id;

  if (p_valor is null) = (p_percentual is null) then
    raise exception 'Diga o valor combinado OU o percentual do serviço.' using errcode = 'P0001';
  end if;
  if p_valor is not null then
    -- 3d: 0,004 arredonda para R$ 0,00 — a mesma recusa do zero
    if round(p_valor, 2) <= 0 then raise exception 'O valor da comissão tem de ser maior que zero.' using errcode = 'P0001'; end if;
    v_modo := 'valor';
  else
    if p_percentual <= 0 or p_percentual > 100 then
      raise exception 'Percentual fora do razoável: % %%.', p_percentual using errcode = 'P0001';
    end if;
    v_modo := 'percentual';
  end if;

  select * into v_os_inteira from public.commissions
   where service_order_id = v_l.os_id and payee_id = p_favorecido_id and service_order_service_id is null
     and modo is not null and status is distinct from 'cancelled';
  if v_os_inteira.id is not null then
    raise exception '% já tem a comissão da % inteira (%: %). Apague essa antes de lançar por serviço (pagaria duas vezes).',
      v_fav.name, v_l.numero, public._rotulo_do_servico(v_os_inteira.modo, v_os_inteira.percentage, v_os_inteira.base),
      public._brl(public._valor_da_comissao(v_os_inteira.id)) using errcode = 'P0001';
  end if;

  select * into v_antes from public.commissions
   where service_order_service_id = p_linha_id and payee_id = p_favorecido_id and modo is not null
     and status is distinct from 'cancelled';
  -- 3b: o dinheiro já saiu (ou foi para Contas a Pagar): corrigir aqui mudaria o valor depois de pago
  if v_antes.id is not null and (v_antes.status in ('paid', 'approved') or v_antes.paid_at is not null) then
    raise exception 'A comissão de % no serviço % da % já foi %: não muda mais por aqui.',
      v_fav.name, coalesce(v_n::text, '?'), v_l.numero,
      case when v_antes.status = 'approved' and v_antes.paid_at is null then 'aprovada para Contas a Pagar' else 'paga' end
      using errcode = 'P0001';
  end if;

  v_pagou := public._os_paga_em(v_l.os_id);
  v_base := public._base_da_linha(p_linha_id);
  v_teto := round(v_teto_pct / 100 * greatest(v_base, 0), 2);
  v_valor := case when v_modo = 'valor' then round(p_valor, 2)
                  else round(p_percentual / 100 * greatest(v_base, 0), 2) end;
  select coalesce(sum(public._valor_da_comissao(c.id)), 0) into v_outros
    from public.commissions c
   where c.service_order_service_id = p_linha_id and c.payee_id <> p_favorecido_id
     and c.modo is not null and c.status is distinct from 'cancelled';

  if v_valor + v_outros > v_teto then
    raise exception '%', concat_ws(' ',
      format('Passa do teto de %s%% do serviço (%s × %s = %s).',
             replace(trim_scale(v_teto_pct)::text, '.', ','), replace(trim_scale(v_teto_pct)::text, '.', ',') || '%',
             public._brl(v_base), public._brl(v_teto)),
      case when v_outros > 0 then format('Já lançado para outros neste serviço: %s; sobra %s.',
                                         public._brl(v_outros), public._brl(greatest(v_teto - v_outros, 0))) end,
      format('Pedido: %s.', public._brl(v_valor)))
      using errcode = 'P0001';
  end if;

  v_txt := v_txt || format('Comissão de %s no serviço %s da %s%s: %s', v_fav.name, coalesce(v_n::text, '?'), v_l.numero,
                           coalesce(' (' || nullif(concat_ws(' – ', v_l.cliente, v_l.barco), '') || ')', ''),
                           coalesce(v_l.servico, 'sem nome'));
  if v_modo = 'valor' then
    v_txt := v_txt || format('Valor combinado: %s (teto %s)', public._brl(v_valor), public._brl(v_teto));
  else
    v_txt := v_txt || format('%s do serviço: %s × %s = %s (teto %s)%s',
                             replace(trim_scale(p_percentual)::text, '.', ',') || '%',
                             replace(trim_scale(p_percentual)::text, '.', ',') || '%', public._brl(v_base),
                             public._brl(v_valor), public._brl(v_teto),
                             case when v_pagou is null then ' — acompanha o serviço até o cliente pagar' else '' end);
  end if;
  if v_outros > 0 then
    v_txt := v_txt || format('Neste serviço também tem comissão de outros: %s.', public._brl(v_outros));
  end if;
  if v_obs is not null then
    v_txt := v_txt || format('O que fez: %s', v_obs);
  end if;
  if v_pagou is not null then
    v_txt := v_txt || format('O cliente já pagou a OS (%s): entra agora na conta de %s.',
                             to_char(v_pagou, 'DD/MM'), split_part(v_fav.name, ' ', 1));
  else
    v_txt := v_txt || format('Entra na conta de %s quando o cliente pagar a OS (hoje: %s).',
                             split_part(v_fav.name, ' ', 1),
                             case v_l.payment_status when 'partially_paid' then 'paga em parte' else 'não paga' end);
  end if;
  if v_antes.id is not null then
    v_txt := v_txt || format('Substitui o que estava lançado: %s (%s).',
                             public._brl(public._valor_da_comissao(v_antes.id)),
                             public._rotulo_do_servico(v_antes.modo, v_antes.percentage, v_antes.base));
  end if;
  v_desde := coalesce(v_fav.conta_corrente_desde, coalesce(v_l.concluida_em, public._hoje_brt()));
  if v_fav.conta_corrente_desde is null then
    v_txt := v_txt || format('A conta corrente de %s começa em %s.', split_part(v_fav.name, ' ', 1), to_char(v_desde, 'DD/MM/YYYY'));
  end if;

  if p_simular then
    return jsonb_build_object('ok', true, 'simulacao', true, 'message', array_to_string(v_txt, E'\n'),
                              'valor', v_valor, 'teto', v_teto, 'outros', v_outros, 'base', v_base,
                              'entra_na_conta', v_pagou is not null, 'substituiu', v_antes.id is not null);
  end if;

  if v_fav.conta_corrente_desde is null then
    update public.payees set conta_corrente_desde = v_desde where id = v_fav.id;
  end if;

  -- 3c: a descrição leva o nome do serviço (o extrato da conta corrente mostra só ela); o "o que fez" vem depois
  if v_antes.id is not null then
    update public.commissions
       set modo = v_modo, base = 'servico', percentage = case when v_modo = 'percentual' then p_percentual end,
           amount = greatest(v_valor, 0), base_value = v_base,
           descricao = case when v_obs is not null then coalesce(v_l.servico, 'Serviço') || ': ' || v_obs else descricao end,
           cliente_pagou_em = v_pagou, updated_at = now()
     where id = v_antes.id
    returning id into v_id;
  else
    insert into public.commissions (service_order_id, service_order_service_id, payee_id, amount, base_value, percentage,
                                    status, modo, base, descricao, data_servico, cliente_pagou_em, criado_por)
    values (v_l.os_id, p_linha_id, p_favorecido_id, greatest(v_valor, 0), v_base,
            case when v_modo = 'percentual' then p_percentual end, 'pending', v_modo, 'servico',
            coalesce(v_l.servico, 'Serviço') || coalesce(': ' || v_obs, ''),
            coalesce(v_l.concluida_em, public._hoje_brt()), v_pagou, v_autor)
    returning id into v_id;
  end if;

  return jsonb_build_object('ok', true, 'id', v_id, 'valor', v_valor, 'teto', v_teto, 'outros', v_outros,
                            'base', v_base, 'entra_na_conta', v_pagou is not null,
                            'substituiu', v_antes.id is not null, 'message', array_to_string(v_txt, E'\n'));
end;
$$;

-- ── 4) apagar: a paga ou aprovada não se apaga por aqui ─────────────────────────────────────────────────────────────────
create or replace function public.apagar_servico_prestador(p_servico_id uuid, p_autor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_autor uuid := public._autor_do_financeiro(p_autor);
  c record;
begin
  select cm.*, so.service_order_number as numero, p.name as nome into c
    from public.commissions cm
    join public.service_orders so on so.id = cm.service_order_id
    join public.payees p on p.id = cm.payee_id
   where cm.id = p_servico_id and cm.modo is not null;
  if c.id is null then raise exception 'Serviço não encontrado.' using errcode = 'P0001'; end if;
  if c.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'apagado', false, 'message', 'Esse serviço já estava apagado.');
  end if;
  -- revisão 04/12/2026: o dinheiro já saiu (ou foi para Contas a Pagar)
  if c.status in ('paid', 'approved') or c.paid_at is not null then
    raise exception 'A comissão de % na % já foi %: não se apaga por aqui.', c.nome, c.numero,
      case when c.status = 'approved' and c.paid_at is null then 'aprovada para Contas a Pagar' else 'paga' end
      using errcode = 'P0001';
  end if;
  update public.commissions set status = 'cancelled', updated_at = now() where id = c.id;
  return jsonb_build_object('ok', true, 'apagado', true,
    'message', format('Serviço de %s na %s apagado (%s).', c.nome, c.numero,
                      public._rotulo_do_servico(c.modo, c.percentage, c.base)));
end;
$$;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270305110000', 'comissao_por_servico_revisao')
on conflict do nothing;

reset lock_timeout;

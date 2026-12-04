-- Comissão por serviço e a folha de conferência do comissionado — 04/12/2026.
--
-- POR QUE: o dono quer conferir no papel, comissionado a comissionado, o que cada um executou em cada serviço das OS
-- concluídas e quanto ganha por isso. A tabela commissions só sabia "uma comissão por OS por pessoa" (serviços do
-- prestador, 12/11): não dizia qual serviço foi feito, e dois técnicos no mesmo serviço não cabiam.
--
-- DECISÕES DO DONO (04/12/2026, AskUserQuestion — as quatro recomendadas):
--   1. a comissão passa a apontar para a LINHA do serviço (service_order_service_id); dois técnicos no mesmo serviço =
--      duas comissões na mesma linha;
--   2. a folha de um comissionado traz os serviços já dele + os serviços SEM responsável das OS concluídas no período
--      (ele anota à mão); os serviços de outra pessoa ficam de fora;
--   3. o período conta pela data de conclusão da OS (a saída, check_out_at em Brasília — a mesma da comissão do mês);
--      a folha diz se o cliente já pagou;
--   4. o resumo que vai ao comissionado (só quando o dono pede) leva OS, serviço, data e o valor dele — sem o preço do
--      serviço, sem o percentual, sem o pagamento do cliente e sem as observações.
--   Regra do valor (pedido de 04/12): o combinado ou no máximo 30% do valor do serviço; sem nada lançado, a folha sugere
--   os 30% (o teto). O teto vale para a SOMA dos comissionados do serviço. A base é o valor do serviço que o cliente paga:
--   line_total da linha com o desconto da OS repartido como na "mão de obra" (_base_do_servico).
--
-- O QUE MUDA:
--   1. commissions.service_order_service_id (FK para a linha; ON DELETE SET NULL só alcança comissão já apagada — a viva
--      segura o serviço, item 6); base ganha 'servico'; o índice "um por OS por pessoa" passa a valer só para a comissão
--      da OS inteira, e um índice novo faz "um por serviço por pessoa".
--   2. comissao_config.teto_servico_pct (30): o teto, trocável sem migration.
--   3. _base_da_linha(linha): o valor do serviço.
--   4. _rotulo_do_servico ('X% do serviço'), _valor_do_servico (base 'servico' devolve o valor gravado) e
--      _atualizar_servicos_da_os (congela a comissão por serviço com a base da linha) — corpos de produção conferidos
--      pelo md5 no bloco 0.
--   5. Gatilho em commissions: a linha tem de ser da OS; a mesma pessoa não tem comissão da OS inteira E por serviço na
--      mesma OS (pagaria duas vezes).
--   6. Gatilho em service_order_services: serviço com comissão viva não sai (apagar a comissão antes). Vale também para o
--      item cancelado, que tira a linha da tabela.
--   7. registrar_comissao_servico (lança/corrige, com p_simular), folha_comissao (os dados do papel) e
--      resumo_comissao_comissionado (o texto e as linhas do resumo). Só administrador ou financeiro.
--   7d. registrar_servico_prestador (comissão da OS inteira): uma linha só — o "já existe" dela passa a olhar só a
--      comissão da OS inteira (service_order_service_id is null); o resto do corpo é o de produção, conferido pelo md5.
--
-- O QUE NÃO MUDA: a regra da comissão da OS inteira (Alex) e o que já foi lançado; a conta corrente
-- (_conta_corrente_linhas lê commissions e passa a ver a comissão por serviço do mesmo jeito); v_os_profitability (soma
-- commissions.amount); a comissão "maior dos dois" da agenda (lê diárias); o painel antigo de Comissões (user_id).
-- Nada é escrito em dado. Nenhuma mensagem sai: o resumo só é montado; quem manda é o dono.
--
-- Teste: supabase/tests/comissao_por_servico.sql (bancada e produção, termina em ROLLBACK).
-- Desfazer: D:/IA-HBR/Trabalho/folha-comissao/voltar.sql.

set lock_timeout = '3s';

-- ── 0) guarda: os corpos que esta migration troca são os de produção (ou os daqui, numa 2ª rodada) ─────────────────────
do $guarda$
declare
  r record;
  v_md5 text;
begin
  for r in select * from (values
    ('public._rotulo_do_servico(text,numeric,text)', 'b82d201ed0eea62a6d0b98950598ebc9', 'a6e32164016b0b7d698d260304f5d967'),
    ('public._valor_do_servico(text,numeric,numeric,text,uuid,date)', 'd13aa38466fa3e36494410471b492487', '6c206a7e8cf80b5bd3eaf5f9fa290496'),
    ('public._atualizar_servicos_da_os(uuid)', '190706632a93599e74e9079e075e27af', '14f56d144fc3267e049dc2d662f3a973'),
    ('public.registrar_servico_prestador(uuid,uuid,numeric,numeric,text,text,date,uuid,boolean)', '4df51c8bb844e75bdd55029430da99f3', 'd71b11f3b04912274d78fdc634c51939')
  ) as t(f, producao, novo)
  loop
    -- md5 do corpo como está em produção (prosrc; sem \r, para o mesmo arquivo com CRLF ou LF dar o mesmo número)
    select md5(replace(p.prosrc, E'\r', '')) into v_md5 from pg_proc p where p.oid = r.f::regprocedure;
    if v_md5 is distinct from r.producao and v_md5 is distinct from r.novo then
      raise exception 'comissao_por_servico: % mudou desde 04/12/2026 (md5 do corpo %). Reveja a migration antes de aplicar.',
        r.f, v_md5;
    end if;
  end loop;
end
$guarda$;

-- ── 1) a coluna, a base 'servico' e os índices ───────────────────────────────────────────────────────────────────────────
alter table public.commissions
  add column if not exists service_order_service_id uuid
    references public.service_order_services(id) on delete set null;

comment on column public.commissions.service_order_service_id is
  'Comissão por serviço (04/12/2026): a linha da OS que o comissionado executou. Nula = comissão da OS inteira (modelo de 12/11) ou comissão antiga.';

alter table public.commissions drop constraint if exists commissions_base_check;
alter table public.commissions add constraint commissions_base_check
  check (base is null or base in ('mao_de_obra', 'total', 'lucro', 'servico'));

-- base 'servico' só com a linha (a comissão apagada pode perder a linha pelo ON DELETE SET NULL)
alter table public.commissions drop constraint if exists commissions_linha_coerente;
alter table public.commissions add constraint commissions_linha_coerente
  check ((base is distinct from 'servico' or service_order_service_id is not null or status = 'cancelled')
         and (service_order_service_id is null or (modo is not null and base = 'servico')));

drop index if exists public.commissions_um_servico_por_os;
create unique index if not exists commissions_um_servico_por_os
  on public.commissions (service_order_id, payee_id)
  where modo is not null and status is distinct from 'cancelled' and service_order_service_id is null;

create unique index if not exists commissions_uma_por_servico
  on public.commissions (service_order_service_id, payee_id)
  where modo is not null and status is distinct from 'cancelled' and service_order_service_id is not null;

create index if not exists commissions_linha_idx
  on public.commissions (service_order_service_id) where service_order_service_id is not null;

-- ── 2) o teto ──────────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.comissao_config
  add column if not exists teto_servico_pct numeric(5,2) not null default 30;
alter table public.comissao_config drop constraint if exists comissao_config_teto_servico_check;
alter table public.comissao_config add constraint comissao_config_teto_servico_check
  check (teto_servico_pct > 0 and teto_servico_pct <= 100);
comment on column public.comissao_config.teto_servico_pct is
  'Comissão por serviço (04/12/2026): o máximo, em % do valor do serviço, somando todos os comissionados do serviço. Também é a sugestão da folha quando nada foi lançado.';

create or replace function public._teto_servico_pct()
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select c.teto_servico_pct from public.comissao_config c where c.id), 30);
$$;

-- ── 3) a base: o valor do serviço que o cliente paga ───────────────────────────────────────────────────────────────────
create or replace function public._base_da_linha(p_linha uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_os uuid;
  v_linha numeric;
  v_mao numeric;
begin
  select s.service_order_id, coalesce(s.line_total, 0) into v_os, v_linha
    from public.service_order_services s where s.id = p_linha;
  if v_os is null then return 0; end if;
  select t.labor_cost_total into v_mao from public.calc_so_totals(v_os) t;
  if coalesce(v_mao, 0) <= 0 then return round(v_linha, 2); end if;
  -- o desconto da OS repartido como na "mão de obra": a linha vale a sua parte da mão de obra com desconto
  return round(v_linha * public._base_do_servico(v_os, 'mao_de_obra') / v_mao, 2);
end;
$$;

-- o valor vivo de uma comissão: o combinado; o congelado depois que o cliente pagou; senão, o % da base de hoje
create or replace function public._valor_da_comissao(p_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case when c.modo = 'valor' or c.cliente_pagou_em is not null then c.amount
              when c.base = 'servico' then round(c.percentage / 100 * greatest(public._base_da_linha(c.service_order_service_id), 0), 2)
              else round(c.percentage / 100 * greatest(public._base_do_servico(c.service_order_id, c.base), 0), 2) end
    from public.commissions c where c.id = p_id;
$$;

-- ── 4) rótulo, valor e congelamento ────────────────────────────────────────────────────────────────────────────────────
create or replace function public._rotulo_do_servico(p_modo text, p_pct numeric, p_base text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when p_modo = 'valor' then 'valor combinado'
              else replace(trim_scale(p_pct)::text, '.', ',') || '% ' ||
                   case p_base when 'mao_de_obra' then 'da mão de obra' when 'total' then 'do total da OS'
                               when 'servico' then 'do serviço'
                               else 'do lucro da OS' end end;
$$;

-- base 'servico': a linha não cabe nesta assinatura; devolve o valor gravado (o vivo é _valor_da_comissao)
create or replace function public._valor_do_servico(p_modo text, p_valor numeric, p_pct numeric, p_base text,
                                                    p_os uuid, p_pagou date)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case when p_modo = 'valor' or p_pagou is not null or p_base = 'servico' then p_valor
              else round(p_pct / 100 * greatest(public._base_do_servico(p_os, p_base), 0), 2) end;
$$;

create or replace function public._atualizar_servicos_da_os(p_os uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pagou date := public._os_paga_em(p_os);
  c record;
  v_base numeric;
begin
  for c in
    select * from public.commissions
     where service_order_id = p_os and modo is not null and status is distinct from 'cancelled'
       and cliente_pagou_em is distinct from v_pagou
     for update
  loop
    if v_pagou is not null and c.modo = 'percentual' then
      v_base := case when c.base = 'servico' then public._base_da_linha(c.service_order_service_id)
                     else public._base_do_servico(p_os, c.base) end;
      update public.commissions
         set cliente_pagou_em = v_pagou, base_value = v_base,
             amount = round(c.percentage / 100 * greatest(v_base, 0), 2),
             updated_at = now()
       where id = c.id;
    else
      update public.commissions set cliente_pagou_em = v_pagou, updated_at = now() where id = c.id;
    end if;
  end loop;
end;
$$;

-- ── 5) gatilho em commissions: linha da OS certa; OS inteira OU por serviço ───────────────────────────────────────────
create or replace function public._trg_comissao_linha_coerente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_os uuid;
  v_nome text;
  v_numero text;
begin
  if new.service_order_service_id is not null then
    select s.service_order_id into v_os from public.service_order_services s where s.id = new.service_order_service_id;
    if v_os is null then
      raise exception 'Serviço não encontrado.' using errcode = 'P0001';
    end if;
    if new.service_order_id is null then
      new.service_order_id := v_os;
    elsif new.service_order_id <> v_os then
      raise exception 'Esse serviço não é dessa OS.' using errcode = 'P0001';
    end if;
  end if;

  if new.modo is not null and new.payee_id is not null and new.status is distinct from 'cancelled' then
    if exists (select 1 from public.commissions c
                where c.service_order_id = new.service_order_id and c.payee_id = new.payee_id and c.id <> new.id
                  and c.modo is not null and c.status is distinct from 'cancelled'
                  and (c.service_order_service_id is null) <> (new.service_order_service_id is null)) then
      select p.name into v_nome from public.payees p where p.id = new.payee_id;
      select so.service_order_number into v_numero from public.service_orders so where so.id = new.service_order_id;
      if new.service_order_service_id is null then
        raise exception '% já tem comissão lançada por serviço na %. Lance pelo serviço, não pela OS inteira (pagaria duas vezes).',
          coalesce(v_nome, 'Essa pessoa'), coalesce(v_numero, 'OS') using errcode = 'P0001';
      else
        raise exception '% já tem a comissão da % inteira. Apague essa antes de lançar por serviço (pagaria duas vezes).',
          coalesce(v_nome, 'Essa pessoa'), coalesce(v_numero, 'OS') using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create or replace trigger trg_comissao_linha_coerente
  before insert or update of service_order_service_id, service_order_id, payee_id, status, modo
  on public.commissions
  for each row execute function public._trg_comissao_linha_coerente();

-- ── 6) gatilho em service_order_services: serviço com comissão viva não sai ───────────────────────────────────────────
create or replace function public._trg_servico_com_comissao_nao_sai()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quem text;
begin
  select string_agg(distinct coalesce(p.name, 'um comissionado'), ', ') into v_quem
    from public.commissions c
    left join public.payees p on p.id = c.payee_id
   where c.service_order_service_id = old.id and c.modo is not null and c.status is distinct from 'cancelled';
  if v_quem is not null then
    raise exception 'O serviço "%" tem comissão lançada para %. Apague a comissão antes (Contas a Pagar › Comissões).',
      coalesce(old.name_snapshot, 'sem nome'), v_quem using errcode = 'P0001';
  end if;
  return old;
end;
$$;

create or replace trigger trg_servico_com_comissao_nao_sai
  before delete on public.service_order_services
  for each row execute function public._trg_servico_com_comissao_nao_sai();

-- ── 7a) lançar (ou corrigir) a comissão de um serviço ─────────────────────────────────────────────────────────────────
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
  select x.numero into v_n from private._via_linhas_numeradas(v_l.os_id) x where x.linha_id = v_l.id;

  if (p_valor is null) = (p_percentual is null) then
    raise exception 'Diga o valor combinado OU o percentual do serviço.' using errcode = 'P0001';
  end if;
  if p_valor is not null then
    if p_valor <= 0 then raise exception 'O valor da comissão tem de ser maior que zero.' using errcode = 'P0001'; end if;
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
  if p_descricao is not null and btrim(p_descricao) <> '' then
    v_txt := v_txt || format('O que fez: %s', btrim(p_descricao));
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

  if v_antes.id is not null then
    update public.commissions
       set modo = v_modo, base = 'servico', percentage = case when v_modo = 'percentual' then p_percentual end,
           amount = greatest(v_valor, 0), base_value = v_base,
           descricao = coalesce(nullif(btrim(p_descricao), ''), descricao),
           cliente_pagou_em = v_pagou, updated_at = now()
     where id = v_antes.id
    returning id into v_id;
  else
    insert into public.commissions (service_order_id, service_order_service_id, payee_id, amount, base_value, percentage,
                                    status, modo, base, descricao, data_servico, cliente_pagou_em, criado_por)
    values (v_l.os_id, p_linha_id, p_favorecido_id, greatest(v_valor, 0), v_base,
            case when v_modo = 'percentual' then p_percentual end, 'pending', v_modo, 'servico',
            coalesce(nullif(btrim(p_descricao), ''), v_l.servico), coalesce(v_l.concluida_em, public._hoje_brt()),
            v_pagou, v_autor)
    returning id into v_id;
  end if;

  return jsonb_build_object('ok', true, 'id', v_id, 'valor', v_valor, 'teto', v_teto, 'outros', v_outros,
                            'base', v_base, 'entra_na_conta', v_pagou is not null,
                            'substituiu', v_antes.id is not null, 'message', array_to_string(v_txt, E'\n'));
end;
$$;

-- ── 7b) a folha de conferência: os dados do papel ─────────────────────────────────────────────────────────────────────
create or replace function public.folha_comissao(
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
  v_teto_pct numeric := public._teto_servico_pct();
  v_os jsonb;
  v_saldo numeric;
begin
  select * into v_fav from public.payees where id = p_favorecido_id;
  if v_fav.id is null then raise exception 'Comissionado não encontrado.' using errcode = 'P0001'; end if;
  if p_de is null or p_ate is null or p_ate < p_de then
    raise exception 'Período inválido.' using errcode = 'P0001';
  end if;

  with os as (
    select so.id, so.service_order_number as numero, so.payment_status, cl.name as cliente, ve.name as barco,
           (so.check_out_at at time zone 'America/Sao_Paulo')::date as concluida_em,
           public._os_paga_em(so.id) as cliente_pagou_em
      from public.service_orders so
      left join public.clients cl on cl.id = so.client_id
      left join public.vessels ve on ve.id = so.vessel_id
     where so.status in ('completed', 'invoiced') and so.check_out_at is not null
       and (so.check_out_at at time zone 'America/Sao_Paulo')::date between p_de and p_ate
  ), com as (
    -- as comissões vivas por serviço das OS do período, com o valor de hoje
    select c.id, c.service_order_service_id as linha_id, c.payee_id, p.name as nome, c.modo, c.percentage, c.status,
           c.paid_at, c.cliente_pagou_em, c.descricao, public._valor_da_comissao(c.id) as valor
      from public.commissions c
      join os on os.id = c.service_order_id
      left join public.payees p on p.id = c.payee_id
     where c.service_order_service_id is not null and c.modo is not null and c.status is distinct from 'cancelled'
  ), lin as (
    select s.id, s.service_order_id as os_id, s.name_snapshot as servico, num.numero as n,
           s.responsavel_payee_id, s.technician_user_id,
           coalesce(rp.name, au.full_name) as responsavel,
           public._base_da_linha(s.id) as base
      from public.service_order_services s
      join os on os.id = s.service_order_id
      left join private._via_linhas_numeradas(s.service_order_id) num on num.linha_id = s.id
      left join public.payees rp on rp.id = s.responsavel_payee_id
      left join public.app_users au on au.id = s.technician_user_id
     where exists (select 1 from com where com.linha_id = s.id and com.payee_id = p_favorecido_id)
        or s.responsavel_payee_id = p_favorecido_id
        or (s.responsavel_payee_id is null and v_fav.app_user_id is not null and s.technician_user_id = v_fav.app_user_id)
        or (s.responsavel_payee_id is null and s.technician_user_id is null
            and not exists (select 1 from com where com.linha_id = s.id))
  ), lin_j as (
    select l.os_id, l.n, jsonb_build_object(
             'linha_id', l.id, 'n', l.n, 'servico', l.servico, 'base', l.base,
             'responsavel', coalesce(l.responsavel,
                                     (select string_agg(com.nome, ' e ' order by com.nome) from com where com.linha_id = l.id)),
             'teto', round(v_teto_pct / 100 * greatest(l.base, 0), 2),
             'outros', coalesce((select sum(com.valor) from com where com.linha_id = l.id and com.payee_id <> p_favorecido_id), 0),
             'dele', (select jsonb_build_object('id', com.id, 'modo', com.modo, 'percentual', com.percentage,
                                                'valor', com.valor, 'descricao', com.descricao,
                                                'situacao', case when com.status = 'paid' or com.paid_at is not null then 'paga'
                                                                 when com.cliente_pagou_em is not null then 'na_conta'
                                                                 else 'aguardando_cliente' end)
                        from com where com.linha_id = l.id and com.payee_id = p_favorecido_id),
             'divisao', coalesce((select jsonb_agg(jsonb_build_object('nome', com.nome, 'valor', com.valor) order by com.nome)
                                    from com where com.linha_id = l.id and com.payee_id <> p_favorecido_id), '[]'::jsonb)
           ) as j
      from lin l
  ), inteira as (
    -- comissão dele lançada pela OS inteira (modelo de 12/11): aparece para não sumir da conferência
    select c.service_order_id as os_id,
           jsonb_agg(jsonb_build_object('id', c.id, 'rotulo', public._rotulo_do_servico(c.modo, c.percentage, c.base),
                                        'valor', public._valor_da_comissao(c.id), 'descricao', c.descricao,
                                        'situacao', case when c.status = 'paid' or c.paid_at is not null then 'paga'
                                                         when c.cliente_pagou_em is not null then 'na_conta'
                                                         else 'aguardando_cliente' end)) as j
      from public.commissions c
      join os on os.id = c.service_order_id
     where c.payee_id = p_favorecido_id and c.service_order_service_id is null and c.modo is not null
       and c.status is distinct from 'cancelled'
     group by c.service_order_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'os_id', os.id, 'numero', os.numero, 'cliente', os.cliente, 'barco', os.barco,
           'concluida_em', os.concluida_em, 'pagamento_os', os.payment_status, 'cliente_pagou_em', os.cliente_pagou_em,
           'linhas', coalesce((select jsonb_agg(lj.j order by lj.n) from lin_j lj where lj.os_id = os.id), '[]'::jsonb),
           'os_inteira', coalesce((select i.j from inteira i where i.os_id = os.id), '[]'::jsonb))
         order by os.concluida_em, os.numero), '[]'::jsonb)
    into v_os
    from os
   where exists (select 1 from lin where lin.os_id = os.id) or exists (select 1 from inteira i where i.os_id = os.id);

  if v_fav.conta_corrente_desde is not null then
    begin
      v_saldo := (public.conta_corrente_freelancer(p_favorecido_id, null, null, v_autor) ->> 'saldo_final')::numeric;
    exception when others then
      v_saldo := null;
    end;
  end if;

  return jsonb_build_object(
    'favorecido', jsonb_build_object('id', v_fav.id, 'nome', v_fav.name, 'tipo', v_fav.kind,
                                     'conta_corrente_desde', v_fav.conta_corrente_desde),
    'de', p_de, 'ate', p_ate, 'teto_pct', v_teto_pct, 'saldo_conta', v_saldo,
    'os', v_os);
end;
$$;

-- ── 7c) o resumo que vai ao comissionado (só quando o dono pede): OS, serviço, data e o valor dele ─────────────────────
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
           coalesce(s.name_snapshot, nullif(btrim(c.descricao), ''), 'Serviços da OS') as servico,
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

-- ── 7d) a comissão da OS inteira (12/11) passa a olhar só a da OS inteira ───────────────────────────────────────────────
-- Corpo de produção (md5 no bloco 0) com UMA troca: o "já registrado" é só o da OS inteira. Sem ela, registrar pela OS
-- inteira para quem já tem comissão por serviço atualizaria a linha do serviço e cairia no CHECK, com erro ilegível;
-- com ela, cai no gatilho do item 5, que explica.
create or replace function public.registrar_servico_prestador(
  p_favorecido_id uuid,
  p_os_id uuid,
  p_valor numeric default null,
  p_percentual numeric default null,
  p_base text default null,
  p_descricao text default null,
  p_data date default null,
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
  v_os record;
  v_antes public.commissions%rowtype;
  v_modo text;
  v_base text;
  v_pagou date;
  v_base_valor numeric;
  v_valor numeric;
  v_desde date;
  v_id uuid;
  v_txt text[] := '{}';
  v_saldo jsonb;
begin
  select * into v_fav from public.payees where id = p_favorecido_id;
  if v_fav.id is null or not v_fav.active then
    raise exception 'Prestador não encontrado entre os favorecidos ativos.' using errcode = 'P0001';
  end if;
  if v_fav.kind not in ('prestador', 'comissionado', 'diarista') then
    raise exception '% não é prestador de serviço (cadastro: %).', v_fav.name, v_fav.kind using errcode = 'P0001';
  end if;

  select so.id, so.service_order_number as numero, so.status, so.payment_status, so.grand_total,
         cl.name as cliente, ve.name as barco
    into v_os
    from public.service_orders so
    left join public.clients cl on cl.id = so.client_id
    left join public.vessels ve on ve.id = so.vessel_id
   where so.id = p_os_id;
  if v_os.id is null then raise exception 'OS não encontrada.' using errcode = 'P0001'; end if;
  if v_os.status = 'cancelled' then
    raise exception 'A % está cancelada: serviço em OS cancelada não se paga.', v_os.numero using errcode = 'P0001';
  end if;

  if (p_valor is null) = (p_percentual is null) then
    raise exception 'Diga o valor combinado OU o percentual (com a base: mão de obra, total ou lucro).' using errcode = 'P0001';
  end if;
  if p_valor is not null then
    if p_valor <= 0 then raise exception 'O valor do serviço tem de ser maior que zero.' using errcode = 'P0001'; end if;
    v_modo := 'valor';
  else
    if p_percentual <= 0 or p_percentual > 100 then
      raise exception 'Percentual fora do razoável: % %%.', p_percentual using errcode = 'P0001';
    end if;
    v_base := case lower(btrim(coalesce(p_base, '')))
                when 'mao_de_obra' then 'mao_de_obra' when 'mão de obra' then 'mao_de_obra' when 'servicos' then 'mao_de_obra'
                when 'total' then 'total' when 'lucro' then 'lucro' end;
    if v_base is null then
      raise exception 'Percentual de quê? Diga a base: mão de obra, total da OS ou lucro da OS.' using errcode = 'P0001';
    end if;
    v_modo := 'percentual';
  end if;

  select * into v_antes from public.commissions
   where service_order_id = p_os_id and payee_id = p_favorecido_id and modo is not null
     and status is distinct from 'cancelled'
     and service_order_service_id is null;   -- 04/12/2026: só a da OS inteira (a por serviço não se mistura)

  v_pagou := public._os_paga_em(p_os_id);
  if v_modo = 'percentual' then
    v_base_valor := public._base_do_servico(p_os_id, v_base);
    v_valor := round(p_percentual / 100 * greatest(v_base_valor, 0), 2);
  else
    v_valor := round(p_valor, 2);
  end if;
  v_desde := coalesce(v_fav.conta_corrente_desde, coalesce(p_data, public._hoje_brt()));

  -- o texto da confirmação (o mesmo que volta depois de gravar)
  v_txt := v_txt || format('Serviço de %s na %s%s', v_fav.name, v_os.numero,
                           coalesce(' (' || nullif(concat_ws(' – ', v_os.cliente, v_os.barco), '') || ')', ''));
  if v_modo = 'valor' then
    v_txt := v_txt || format('Valor combinado: %s', public._brl(v_valor));
  else
    v_txt := v_txt || format('%s: %s × %s = %s%s',
                             initcap(public._rotulo_do_servico(v_modo, p_percentual, v_base)),
                             replace(trim_scale(p_percentual)::text, '.', ',') || '%', public._brl(v_base_valor),
                             public._brl(v_valor),
                             case when v_pagou is null then ' hoje (acompanha a OS até o cliente pagar)' else '' end);
    if v_valor <= 0 then
      v_txt := v_txt || 'Atenção: hoje a base dá zero ou negativa — o serviço fica sem valor até a OS mudar.'::text;
    end if;
  end if;
  if p_descricao is not null and btrim(p_descricao) <> '' then
    v_txt := v_txt || format('O que fez: %s', btrim(p_descricao));
  end if;
  if v_pagou is not null then
    v_txt := v_txt || format('O cliente já pagou a OS (%s): entra agora na conta de %s.',
                             to_char(v_pagou, 'DD/MM'), split_part(v_fav.name, ' ', 1));
  else
    v_txt := v_txt || format('Entra na conta de %s quando o cliente pagar a OS (hoje: %s).',
                             split_part(v_fav.name, ' ', 1),
                             case v_os.payment_status when 'partially_paid' then 'paga em parte' else 'não paga' end);
  end if;
  if v_antes.id is not null then
    v_txt := v_txt || format('Substitui o que estava registrado: %s (%s).',
                             public._brl(public._valor_do_servico(v_antes.modo, v_antes.amount, v_antes.percentage,
                                                                  v_antes.base, v_antes.service_order_id, v_antes.cliente_pagou_em)),
                             public._rotulo_do_servico(v_antes.modo, v_antes.percentage, v_antes.base));
  end if;
  if v_fav.conta_corrente_desde is null then
    v_txt := v_txt || format('A conta corrente de %s começa em %s.', split_part(v_fav.name, ' ', 1), to_char(v_desde, 'DD/MM/YYYY'));
  end if;

  if p_simular then
    return jsonb_build_object('ok', true, 'simulacao', true, 'message', array_to_string(v_txt, E'\n'),
                              'valor', v_valor, 'entra_na_conta', v_pagou is not null);
  end if;

  if v_fav.conta_corrente_desde is null then
    update public.payees set conta_corrente_desde = v_desde where id = v_fav.id;
  end if;

  if v_antes.id is not null then
    update public.commissions
       set modo = v_modo, base = v_base, percentage = case when v_modo = 'percentual' then p_percentual end,
           amount = greatest(v_valor, 0), base_value = v_base_valor,
           descricao = coalesce(nullif(btrim(p_descricao), ''), descricao),
           data_servico = coalesce(p_data, data_servico),
           cliente_pagou_em = v_pagou, updated_at = now()
     where id = v_antes.id
    returning id into v_id;
  else
    insert into public.commissions (service_order_id, payee_id, amount, base_value, percentage, status, modo, base,
                                    descricao, data_servico, cliente_pagou_em, criado_por)
    values (p_os_id, p_favorecido_id, greatest(v_valor, 0), v_base_valor,
            case when v_modo = 'percentual' then p_percentual end, 'pending', v_modo, v_base,
            nullif(btrim(p_descricao), ''), coalesce(p_data, public._hoje_brt()), v_pagou, v_autor)
    returning id into v_id;
  end if;

  v_saldo := public.conta_corrente_freelancer(p_favorecido_id, null, null, p_autor);
  return jsonb_build_object('ok', true, 'id', v_id, 'valor', v_valor, 'entra_na_conta', v_pagou is not null,
                            'substituiu', v_antes.id is not null,
                            'saldo', v_saldo -> 'saldo_final', 'estado', v_saldo -> 'estado',
                            'message', array_to_string(v_txt, E'\n'));
end;
$$;

-- ── 8) quem chama ──────────────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function public._teto_servico_pct() from public, anon, authenticated;
revoke all on function public._base_da_linha(uuid) from public, anon, authenticated;
revoke all on function public._valor_da_comissao(uuid) from public, anon, authenticated;
revoke all on function public._rotulo_do_servico(text, numeric, text) from public, anon, authenticated;
revoke all on function public._valor_do_servico(text, numeric, numeric, text, uuid, date) from public, anon, authenticated;
revoke all on function public._atualizar_servicos_da_os(uuid) from public, anon, authenticated;
revoke all on function public._trg_comissao_linha_coerente() from public, anon, authenticated;
revoke all on function public._trg_servico_com_comissao_nao_sai() from public, anon, authenticated;
revoke all on function public.registrar_comissao_servico(uuid, uuid, numeric, numeric, text, uuid, boolean) from public, anon;
revoke all on function public.folha_comissao(uuid, date, date, uuid) from public, anon;
revoke all on function public.resumo_comissao_comissionado(uuid, date, date, uuid) from public, anon;
grant execute on function public.registrar_comissao_servico(uuid, uuid, numeric, numeric, text, uuid, boolean) to authenticated, service_role;
grant execute on function public.folha_comissao(uuid, date, date, uuid) to authenticated, service_role;
grant execute on function public.resumo_comissao_comissionado(uuid, date, date, uuid) to authenticated, service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270305100000', 'comissao_por_servico')
on conflict do nothing;

reset lock_timeout;

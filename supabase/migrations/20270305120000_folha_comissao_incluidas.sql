-- Folha de comissão do técnico: OS incluídas à mão (04/12/2026, aprovado pelo dono: "Pode seguir assim").
--
-- A folha traz as OS CONCLUÍDAS no mês e, delas, os serviços do comissionado e os sem responsável. Faltava pôr no
-- papel, para anotar à mão, uma OS de outro mês, uma OS ainda em andamento ou um serviço marcado para outro técnico.
-- Decisões do dono: entram OS em andamento; entram os serviços de outro técnico; as linhas levam a sugestão do teto.
--
--   buscar_os_para_folha(termo)            → até 15 OS (não orçamento, não cancelada), as mais recentes; o termo acha
--                                            pelo número ("129"), pelo cliente ou pelo barco
--   folha_comissao_incluidas(fav, os_ids)  → as OS escolhidas no MESMO formato de folha_comissao.os, com TODOS os
--                                            serviços de cada uma (o que já é dele sai preenchido)
--
-- Só leitura. Nada muda em folha_comissao: as incluídas vão numa seção à parte do papel e fora dos totais.
set lock_timeout = '5s';

create or replace function public.buscar_os_para_folha(p_termo text default null, p_autor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_autor uuid := public._autor_do_financeiro(p_autor);  -- recusa quem não é administrador nem financeiro
  v_termo text := nullif(btrim(coalesce(p_termo, '')), '');
  v_chave text;
  v_digitos text;
  v jsonb;
begin
  v_chave := translate(lower(coalesce(v_termo, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
  v_digitos := nullif(regexp_replace(coalesce(v_termo, ''), '\D', '', 'g'), '');

  select coalesce(jsonb_agg(x.j order by x.quando desc, x.numero desc), '[]'::jsonb)
    into v
    from (
      select so.service_order_number as numero, coalesce(so.check_out_at, so.created_at) as quando,
             jsonb_build_object(
               'os_id', so.id, 'numero', so.service_order_number, 'cliente', cl.name, 'barco', ve.name,
               'status', so.status,
               'concluida_em', (so.check_out_at at time zone 'America/Sao_Paulo')::date,
               'aberta_em', (so.created_at at time zone 'America/Sao_Paulo')::date) as j
        from public.service_orders so
        left join public.clients cl on cl.id = so.client_id
        left join public.vessels ve on ve.id = so.vessel_id
       where so.status not in ('draft', 'cancelled')
         and (v_termo is null
              or (v_digitos is not null
                  and ltrim(regexp_replace(so.service_order_number, '\D', '', 'g'), '0') = ltrim(v_digitos, '0'))
              or translate(lower(coalesce(cl.name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') like '%' || v_chave || '%'
              or translate(lower(coalesce(ve.name, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') like '%' || v_chave || '%')
       order by coalesce(so.check_out_at, so.created_at) desc, so.service_order_number desc
       limit 15
    ) x;
  return v;
end;
$$;

create or replace function public.folha_comissao_incluidas(
  p_favorecido_id uuid,
  p_os_ids uuid[],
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
begin
  select * into v_fav from public.payees where id = p_favorecido_id;
  if v_fav.id is null then raise exception 'Comissionado não encontrado.' using errcode = 'P0001'; end if;
  if coalesce(cardinality(p_os_ids), 0) = 0 then return '[]'::jsonb; end if;
  if cardinality(p_os_ids) > 30 then
    raise exception 'No máximo 30 OS incluídas numa folha.' using errcode = 'P0001';
  end if;

  with os as (
    select so.id, so.service_order_number as numero, so.payment_status, so.status, cl.name as cliente, ve.name as barco,
           (so.check_out_at at time zone 'America/Sao_Paulo')::date as concluida_em,
           public._os_paga_em(so.id) as cliente_pagou_em
      from public.service_orders so
      left join public.clients cl on cl.id = so.client_id
      left join public.vessels ve on ve.id = so.vessel_id
     where so.id = any(p_os_ids) and so.status not in ('draft', 'cancelled')
  ), com as (
    select c.id, c.service_order_service_id as linha_id, c.payee_id, p.name as nome, c.modo, c.percentage, c.status,
           c.paid_at, c.cliente_pagou_em, c.descricao, public._valor_da_comissao(c.id) as valor
      from public.commissions c
      join os on os.id = c.service_order_id
      left join public.payees p on p.id = c.payee_id
     where c.service_order_service_id is not null and c.modo is not null and c.status is distinct from 'cancelled'
  ), lin as (
    -- TODOS os serviços da OS incluída (decisão do dono: o de outro técnico também entra)
    select s.id, s.service_order_id as os_id, s.name_snapshot as servico, num.numero as n,
           coalesce(rp.name, au.full_name) as responsavel,
           public._base_da_linha(s.id) as base
      from public.service_order_services s
      join os on os.id = s.service_order_id
      left join private._via_linhas_numeradas(s.service_order_id) num on num.linha_id = s.id
      left join public.payees rp on rp.id = s.responsavel_payee_id
      left join public.app_users au on au.id = s.technician_user_id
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
           'os_id', os.id, 'numero', os.numero, 'cliente', os.cliente, 'barco', os.barco, 'status', os.status,
           'concluida_em', os.concluida_em, 'pagamento_os', os.payment_status, 'cliente_pagou_em', os.cliente_pagou_em,
           'linhas', coalesce((select jsonb_agg(lj.j order by lj.n) from lin_j lj where lj.os_id = os.id), '[]'::jsonb),
           'os_inteira', coalesce((select i.j from inteira i where i.os_id = os.id), '[]'::jsonb))
         order by os.numero), '[]'::jsonb)
    into v_os
    from os;

  return v_os;
end;
$$;

revoke all on function public.buscar_os_para_folha(text, uuid) from public, anon;
revoke all on function public.folha_comissao_incluidas(uuid, uuid[], uuid) from public, anon;
grant execute on function public.buscar_os_para_folha(text, uuid) to authenticated, service_role;
grant execute on function public.folha_comissao_incluidas(uuid, uuid[], uuid) to authenticated, service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270305120000', 'folha_comissao_incluidas')
on conflict do nothing;

reset lock_timeout;

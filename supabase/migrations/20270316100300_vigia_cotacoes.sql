-- Vigia de cotações (15/12/2026).
--
-- O pedido do Gustavo: registrar preço e prazo de cada cotação e preparar a cobrança de quem não
-- respondeu em 24 h, para ele aprovar. As cotações já moram em quote_requests / quote_request_sends /
-- quote_responses (tela de Compras). Faltava olhar a conversa de cada fornecedor e avisar o dono.
--
-- cotacoes_em_aberto(p_agora): uma linha por fornecedor de cada cotação aberta, com a última mensagem
-- da HBR e a última dele (pelo telefone, só depois do pedido), o preço e o prazo já registrados e a
-- situação: completo (tem preço e prazo), sem_resposta (nunca respondeu), sem_preco, sem_prazo ou
-- sem_preco_e_prazo. Não lê o texto das mensagens, só as datas.
--
-- vigia_cotacoes(p_agora): para cada cotação com fornecedor pendente e a conversa parada há 24 h ou
-- mais, um aviso por cotação por dia ao dono (aviso_registrar, próxima mensagem fixa) com quem falta,
-- o que já veio e um texto de cobrança sugerido. Não manda nada ao fornecedor: a cobrança só sai
-- depois do OK do Gustavo. Liga por app_settings.vigia_cotacoes ('ligado' ou 'desligado').

create or replace function public.cotacoes_em_aberto(p_agora timestamptz default now())
returns table (
  cotacao          text,
  quote_request_id uuid,
  supplier_id      uuid,
  fornecedor       text,
  fone             text,
  pedido_em        timestamptz,
  ultima_hbr       timestamptz,
  ultima_dele      timestamptz,
  preco            numeric,
  prazo_dias       integer,
  situacao         text,
  parado_desde     timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with envios as (
    select q.id as qid, q.code, s.supplier_id,
           min(s.phone_normalized) as fone,
           min(s.created_at) as pedido_em
      from public.quote_requests q
      join public.quote_request_sends s on s.quote_request_id = q.id
     where q.status = 'open'
     group by q.id, q.code, s.supplier_id
  ), conversa as (
    select e.*,
           (select max(m.occurred_at) from public.whatsapp_messages m
             where m.direction = 'outbound'
               and m.occurred_at >= e.pedido_em - interval '5 minutes' and m.occurred_at <= p_agora
               and public._agenda_chave_telefone(m.phone_normalized) = public._agenda_chave_telefone(e.fone)) as ultima_hbr,
           (select max(m.occurred_at) from public.whatsapp_messages m
             where m.direction = 'inbound'
               and m.occurred_at >= e.pedido_em and m.occurred_at <= p_agora
               and public._agenda_chave_telefone(m.phone_normalized) = public._agenda_chave_telefone(e.fone)) as ultima_dele,
           (select r.unit_price from public.quote_responses r
             where r.quote_request_id = e.qid and r.supplier_id = e.supplier_id and r.unit_price is not null
             order by r.updated_at desc nulls last limit 1) as preco,
           (select r.lead_time_days from public.quote_responses r
             where r.quote_request_id = e.qid and r.supplier_id = e.supplier_id and r.lead_time_days is not null
             order by r.updated_at desc nulls last limit 1) as prazo
      from envios e
  )
  select c.code,
         c.qid,
         c.supplier_id,
         coalesce(nullif(btrim(sp.display_name), ''), public._agenda_nome_legivel(coalesce(nullif(btrim(sp.trade_name), ''), sp.name))),
         c.fone,
         c.pedido_em,
         c.ultima_hbr,
         c.ultima_dele,
         c.preco,
         c.prazo,
         case
           when c.preco is not null and c.prazo is not null then 'completo'
           when c.ultima_dele is null and c.preco is null and c.prazo is null then 'sem_resposta'
           when c.preco is null and c.prazo is null then 'sem_preco_e_prazo'
           when c.preco is null then 'sem_preco'
           else 'sem_prazo'
         end,
         greatest(c.pedido_em, c.ultima_hbr, c.ultima_dele)
    from conversa c
    join public.suppliers sp on sp.id = c.supplier_id;
$$;

comment on function public.cotacoes_em_aberto(timestamptz) is
  'Vigia de cotações (15/12/2026): por fornecedor de cada cotação aberta, última mensagem da HBR e dele, preço e prazo registrados e a situação (completo, sem_resposta, sem_preco, sem_prazo, sem_preco_e_prazo). Só datas, não lê texto.';

create or replace function public._cotacao_dinheiro(p_valor numeric)
returns text
language sql
immutable
as $$
  select 'R$ ' || replace(to_char(p_valor, 'FM999999990.00'), '.', ',');
$$;

create or replace function public.vigia_cotacoes(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_fuso    constant text := 'America/Sao_Paulo';
  v_ligado  text;
  v_dono    text;
  v_dia     date := (p_agora at time zone c_fuso)::date;
  v_avisos  integer := 0;
  v_cotas   integer := 0;
  v_item    text;
  v_qtd     numeric;
  v_n_itens integer;
  v_assunto text;
  v_faltam  text;
  v_tem     text;
  v_cobra   text;
  v_texto   text;
  v_abre    text;
  v_r       jsonb;
  q         record;
begin
  select lower(trim(both '"' from s.value)) into v_ligado from public.app_settings s where s.key = 'vigia_cotacoes';
  if coalesce(v_ligado, 'desligado') <> 'ligado' then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  select d.phone into v_dono from public._comprovante_dono() d;
  if v_dono is null then
    return jsonb_build_object('rodou', false, 'motivo', 'sem_dono');
  end if;

  for q in
    select a.quote_request_id, a.cotacao, min(a.pedido_em) as pedido_em,
           array_agg(a.fornecedor || ' ' || case a.situacao
                       when 'sem_resposta' then 'sem resposta'
                       when 'sem_preco_e_prazo' then 'sem preço e prazo'
                       when 'sem_preco' then 'sem preço'
                       else 'sem prazo' end
                     order by a.situacao = 'sem_resposta' desc, a.fornecedor)
             filter (where a.situacao <> 'completo' and a.parado_desde <= p_agora - interval '24 hours') as faltam,
           array_agg(a.fornecedor || ' ' || public._cotacao_dinheiro(a.preco)
                       || coalesce(', ' || a.prazo_dias || case when a.prazo_dias = 1 then ' dia' else ' dias' end, '')
                     order by a.preco, a.fornecedor)
             filter (where a.preco is not null) as tem
      from public.cotacoes_em_aberto(p_agora) a
     group by a.quote_request_id, a.cotacao
  loop
    continue when q.faltam is null;
    v_cotas := v_cotas + 1;

    select split_part(i.description, ',', 1), i.quantity, count(*) over ()
      into v_item, v_qtd, v_n_itens
      from public.quote_request_items i
     where i.quote_request_id = q.quote_request_id
     order by i.position, i.created_at
     limit 1;
    v_assunto := coalesce(public._agenda_primeira_minuscula(btrim(v_item)), 'itens da cotação')
                 || case when v_n_itens > 1 then ' e mais ' || (v_n_itens - 1) || case when v_n_itens = 2 then ' item' else ' itens' end
                         when v_qtd is not null and v_qtd <> 1 then ', ' || trim(to_char(v_qtd, 'FM999990.##'), '.') || ' peças'
                         else '' end;

    v_faltam := array_to_string(q.faltam[1:6], '; ')
                || case when cardinality(q.faltam) > 6 then '; e mais ' || (cardinality(q.faltam) - 6) else '' end;
    v_tem := case when q.tem is null then '' else ' Já veio: ' || array_to_string(q.tem[1:4], '; ') || '.' end;
    v_cobra := format('"Olá! Aqui é o Gustavo, da HBR Systems. Sobre o orçamento que pedi em %s (%s): consegue me passar o valor e o prazo? Obrigado!"',
                      to_char(q.pedido_em at time zone c_fuso, 'DD/MM'), v_assunto);

    -- A 1ª frase é a linha que o fechamento e a manhã mostram (o guardado corta na 1ª frase, 90 caracteres):
    -- ela sozinha diz o que é; o resto fica no aviso para quem abrir.
    v_abre := format('%s parada há 24 h: %s sem preço ou prazo; cobrança pronta', q.cotacao,
                     case when cardinality(q.faltam) = 1 then '1 fornecedor' else cardinality(q.faltam) || ' fornecedores' end);
    v_texto := format('%s. %s: %s.%s Cobrança sugerida, só mando com seu OK: %s',
                      v_abre, public._agenda_maiuscula(v_assunto), v_faltam, v_tem, v_cobra);
    if length(v_texto) > 600 then
      v_texto := format('%s. %s: %s. Cobrança sugerida, só mando com seu OK: %s',
                        v_abre, public._agenda_maiuscula(v_assunto), v_faltam, v_cobra);
    end if;
    if length(v_texto) > 600 then
      v_texto := format('%s. Faltam: %s. Veja em Compras e me diga quem cobrar.', v_abre, v_faltam);
    end if;

    v_r := public.aviso_registrar(jsonb_build_object(
      'phone', v_dono,
      'modo', public._retorno_modo_da_voz(),
      'fonte', 'cotacoes',
      'chave', 'cotacao:' || q.cotacao || ':' || v_dia,
      'assunto', 'cotacao:' || q.cotacao,
      'destino', 'proxima_fixa',
      'texto', left(v_texto, 600),
      'dados', jsonb_build_object('cotacao', q.cotacao, 'quote_request_id', q.quote_request_id,
                                  'pendentes', to_jsonb(q.faltam), 'cobranca', v_cobra),
      'agora', p_agora));
    if v_r ->> 'decisao' <> 'repetido' then
      v_avisos := v_avisos + 1;
    end if;
  end loop;

  return jsonb_build_object('rodou', true, 'cotacoes', v_cotas, 'avisos', v_avisos);
end;
$$;

comment on function public.vigia_cotacoes(timestamptz) is
  'Vigia de cotações (15/12/2026): cotação aberta com fornecedor sem preço ou prazo e conversa parada há 24 h vira um aviso por dia ao dono, com quem falta, o que já veio e a cobrança sugerida. Não manda nada ao fornecedor. Liga por app_settings.vigia_cotacoes.';

revoke all on function public.cotacoes_em_aberto(timestamptz) from public, anon, authenticated;
revoke all on function public._cotacao_dinheiro(numeric) from public, anon, authenticated;
revoke all on function public.vigia_cotacoes(timestamptz) from public, anon, authenticated;
grant execute on function public.cotacoes_em_aberto(timestamptz) to service_role;
grant execute on function public.vigia_cotacoes(timestamptz) to service_role;

insert into public.app_settings (key, value) values ('vigia_cotacoes', 'ligado') on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'vigia-cotacoes') then
    perform cron.schedule('vigia-cotacoes', '40 12-20 * * 1-5', $c$select public.vigia_cotacoes(now())$c$);
  end if;
end $$;

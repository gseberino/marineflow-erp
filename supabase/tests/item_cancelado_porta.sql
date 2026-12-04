-- Prova: item cancelado, F2 "a porta, desligada" (migration 20270306190000_item_cancelado_f2_porta).
--
-- As 4 portas (os_item_cancelar, os_item_reativar, os_item_motivo, os_item_apagar_cancelado) chamadas como o financeiro
-- logado (auth.uid() pelo request.jwt.claim.sub) e como o service_role com p_autor. Cada bloco monta a sua OS.
-- Contas a receber e redistribuição: supabase/tests/item_cancelado_recebiveis.sql.
--
--   Q1  G1 quem: técnico 42501; sem login e sem p_autor 42501; service_role com p_autor financeiro simula; service_role com
--       p_autor técnico 42501
--   Q2  G2 interruptor: desligado simula (nada gravado) e recusa o cancelar de verdade; chave AUSENTE = desligado; ligado
--       grava; desligado de novo, o reativar de verdade funciona
--   Q3  G3 argumentos: lista vazia, 31 itens, repetido, nulo, motivo curto, via fora da lista, respostas desconhecidas ou
--       com valor fora da lista, respostas que não são objeto (22023)
--   Q4  G4 / item 9 trava viva: uma FK nova para service_order_services criada no teste faz a porta recusar com o nome da
--       tabela (P0001); sem ela, simula de novo
--   Q5  G5 item de outro documento misturado e id inexistente (22023)
--   Q6  G6 OS concluída / faturada → "reabra a OS"; cancelada → "está cancelada"; orçamento de origem agrupado → "foi agrupado"
--   Q7  G7 nota viva: NFS-e autorizada → "cancele a nota antes"; nota cancelada não trava
--   Q8  G8 conta em fatura aberta → "está na fatura FAT-…"
--   Q9  G9 boleto registrado na conta que mudaria → recusa e nada muda
--   Q10 G11 peça em OS em andamento: sem resposta pergunta (nada gravado); "já usada" recusa; "não usada" grava
--   Q11 G12 peças ligadas ao serviço: pergunta; sim leva junto; não deixa a peça sem vínculo e o reativar religa
--   Q12 G13 o último item vivo: "cancele o orçamento inteiro" / "a OS inteira"
--   Q13 G14 piso do já pago (frase) e nada muda
--   Q14 G15 conferir: hash diferente recusa; o hash da simulação grava e é o mesmo
--   Q15 IC-03 serviço começado (marcado feito; passo em andamento) cancela com aviso de perda real
--   Q16 item 2: simular (cancelar e reativar) não deixa rastro: vitrine, retrato, audit_log, contas e OS iguais
--   Q17 item 3 ida e volta: a linha volta igual (to_jsonb sem updated_at), garantia, número, passos no status de antes,
--       os_material com o mesmo id, rascunho pendente volta obsoleto; o retrato ganha reativado_em
--   Q18 item 3 com uma coluna nova (com default) criada no teste
--   Q19 item 4 estoque: reserva só da viva; concluir baixa só ela; reabrir estorna aquela; reativar e concluir baixa as duas
--   Q20 item 5 desconto fixo: pergunta; manter_valor; manter_percentual; desconto maior que o novo subtotal recusa
--   Q21 item 5 imposto em R$: pergunta; proporcional; manter. Com tax_pct: refeito sem pergunta
--   Q22 item 5 comissão: derivada refeita sem pergunta; digitada pergunta (proporcional / manter)
--   Q23 item 7 histórico: cancel "cancelado" com motivo "(pela tela)", não desfazível; reopen "reativado"; audit_log de
--       fora do banco com cancel/reopen de item recusa (42501), o cancel de service_orders segue
--   Q24 item 7 / §2.7 restaurar: versão com o item vivo (hoje cancelado) → "use Reativar"; versão com o item cancelado
--       (hoje vivo) → "use Cancelar" e o item NÃO é apagado
--   Q25 item 8 Rev. N: cancelar item de R$ 0,00 muda o impresso e versiona
--   Q26 8b retrato legível: sem cancelado, sem a chave; com cancelado, nome/quantidade/total/dia
--   Q27 8c os_para_agrupar: pode_desagrupar segue a guarda do Cancelar (true) e desagrupar_pendente traz "OS-N tem item
--       cancelado depois de agrupar (…): reative o item antes de desagrupar." (revisão F2: a tela não reabre o Cancelar);
--       o desagrupar de verdade recusa com a mesma frase; orcamentos_para_agrupar: pode_desagrupar false com "reative o item"
--       depois de agrupar (antes, true)
--   Q28 item 10 permissões: públicas só authenticated/service_role; internas sem ninguém de fora
--   Q29 "Dizer o motivo": muda vitrine e retrato, registra no histórico (não desfazível), não versiona; funciona desligado
--   Q30 "Excluir de vez": simula sem rastro; grava (vitrine sai, retrato apagado_em, histórico 'delete', versão nova); o
--       desfazer genérico desse 'delete' NÃO traz o item vivo; reativar depois recusa
--   Q31 reativar com cadastro que sumiu: sistema apagado → volta sem o sistema, com aviso
--   Q32 G16 serviço com comissão viva (comissão por serviço, 20270305100000): simular e cancelar de verdade recusam ANTES de
--       gravar (P0001, frase com o serviço e o comissionado), nada muda; o serviço sem comissão do mesmo documento cancela
--   Q33 a 12ª FK: comissão do serviço já cancelada — o cancelar deixa o SET NULL agir (a comissão fica, sem o serviço) e o
--       reativar a religa ao mesmo serviço
--   Revisão independente da F2 (04/12), cada uma falha sem a correção:
--   Q34 (1) p_simular nulo = simular (cancelar, reativar, excluir de vez): com o interruptor desligado nada grava
--   Q35 (2) resposta nula, número ou lista: 22023 (nunca reescreve calado o desconto/imposto/comissão)
--   Q36 (3) o hash cobre a perda real: serviço marcado feito depois da simulação derruba o cartão
--   Q37 (4) piso com o imposto em R$ em aberto: a pergunta volta com a dica; "manter" grava
--   Q38 (8) restaurar versão: excluído de vez não volta vivo; o riscado da versão que sumiu vira conflito
--   Q39 (8) desfazer: a guarda é só do evento do "Excluir de vez"; insert/update de item cancelado hoje viram conflito
--   Q40 (9) kit: peça que voltou antes do serviço volta a ele; peça solta e cancelada depois volta (ou avisa e volta depois)
--   Q41 (12) boleto vencido também barra
--   Q42 (13) ordem das travas — rodada 2: a de produção, contas → OS → itens (try) → linhas (NOWAIT)
--   Q43 (14) motivo e ator da porta desligados: outro delete na mesma transação fica "delete" sem eles
--   (5, 6 e 11: item_cancelado_recebiveis.sql C10–C12; 7: Q27 e o vitest da faixa)
--   Rodada 2 da revisão (04/12), cada uma falha sem a correção:
--   Q44 (1) OS que junta outras (conta movida, sem impedimento): cancelar recusa antes de gravar (também simulando);
--       o já cancelado reativa. Frase da rodada 4.
--   Q45 (2) subtotal que passa por zero: o reativar devolve desconto fixo, imposto em R$ e comissão (a ida e volta fecha)
--   (3) ordem das travas: Q42
--   Q46 (5) restaurar sem diferença com o que não volta: a mensagem traz a frase, não "Nada a mudar"
--   Q47 (6) kit: só o retrato do serviço cancelado quando a peça foi cancelada (nem religa calado, nem promete à toa)
--   Q48 (7) dica do piso com a taxa do cartão repassada: o total com "manter" é calculado
--   (4: item_cancelado_recebiveis.sql C13)
--   Rodada 3 da revisão (04/12), cada uma falha sem a correção:
--   (3: refeito na rodada 4, Q49)
--   Q50 (1) a base do reativar é o cancelar que levou o subtotal a zero (o mais novo da OS), não o do item que volta
--   Q51 (2) o zero que o usuário gravou depois do cancelar (imposto, comissão) não é reescrito calado
--   Q52 (4) kit: a peça que volta antes do serviço cancelado de novo entra no religar do cancelamento vigente
--   Rodada 4 da revisão (04/12; decisão: simplificar a agrupada):
--   Q49 (A) agrupada com conta movida ou saldo do agrupar: cancelar item recusa SEMPRE (assinada, em andamento, conta
--       lançada depois, segundo cancelar com o impedimento já fora) e o desagrupar segue possível (sem beco); sem conta
--       movida, a F1: cancela, o desagrupar recusa até reativar. Q44 é o caso sem impedimento.
--   Q53 (C) a base do reativar é o mais novo cancelar que levou o subtotal de > 0 a 0 (não o de uma linha de R$ 0
--       cancelada depois): só X, X com a Garantia juntas, Garantia excluída de vez (990/100/90/77) e o z2 (850/200/50/85)
--   Rodada 5 da revisão (04/12):
--   Q54 o cancelar que zerou excluído de vez segue sendo a base do reativar de OUTRO item (pergunta desconto, imposto e
--       comissão, igual a sem excluir) — antes voltava sem base e sem perguntar
--
-- ═══ COMO RODAR ═══ (DEPOIS da migration aplicada; a partir do repositório principal, que é o linkado)
--   npx supabase@2.111.0 db query --linked -f supabase/tests/item_cancelado_porta.sql --output json
-- Seguro em produção: usuários, cliente, barco, produto e OS de teste nascem aqui; termina em ROLLBACK.
-- A tabela final tem de mostrar ok = true em todas as linhas. Uma linha false é defeito.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '120s';

create temp table _resultado (teste text, ok boolean, detalhe text) on commit drop;
create temp table _ids (nome text primary key, id uuid) on commit drop;

-- ── helpers da transação (somem no rollback) ────────────────────────────────────────────────
create function pg_temp._letras(n integer) returns text language sql volatile as $$
  select translate(substr(md5(random()::text || clock_timestamp()::text), 1, n), '0123456789', 'ghijklmnop')
$$;

create function pg_temp._id(p_nome text) returns uuid language sql stable as $$
  select id from _ids where nome = p_nome
$$;

create function pg_temp._usuario(p_role text) returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.app_users (id, full_name, email, role, active)
  values (v_id, 'Teste porta item cancelado (' || p_role || ')', 'teste-porta-item-' || v_id || '@teste.invalido', p_role, true);
  return v_id;
end $$;

create function pg_temp._numero_livre() returns text language plpgsql as $$
declare
  v_num integer := 900000 + floor(random() * 99000)::integer;
begin
  while exists (select 1 from public.service_orders where service_order_number = 'OS-' || v_num) loop
    v_num := v_num + 1;
  end loop;
  return 'OS-' || v_num;
end $$;

create function pg_temp._os(p_status text default 'approved') returns uuid language plpgsql as $$
declare
  v_os uuid;
begin
  insert into public.service_orders (service_order_number, client_id, vessel_id, status, quote_status, converted_to_os_at)
  values (pg_temp._numero_livre(), pg_temp._id('cliente'), pg_temp._id('barco'), p_status,
          case when p_status = 'draft' then 'draft' else 'approved' end,
          case when p_status = 'draft' then null else now() end)
  returning id into v_os;
  return v_os;
end $$;

create function pg_temp._servico(p_os uuid, p_nome text, p_qtd numeric, p_preco numeric) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.service_order_services (service_order_id, name_snapshot, billing_unit_snapshot, quantity,
                                             unit_price_snapshot, line_total, discount_pct, discount_amount,
                                             created_at, updated_at)
  values (p_os, p_nome, 'hour', p_qtd, p_preco, round(p_qtd * p_preco, 2), 0, 0, clock_timestamp(), clock_timestamp())
  returning id into v_id;
  perform public.recalc_so_totals(p_os);
  return v_id;
end $$;

create function pg_temp._peca(p_os uuid, p_qtd numeric, p_preco numeric, p_servico uuid default null,
                              p_produto uuid default null) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.service_order_parts (service_order_id, product_id, quantity, unit_cost_snapshot, line_total_cost,
                                          unit_sale_snapshot, line_total_sale, service_order_service_id, created_at)
  values (p_os, coalesce(p_produto, pg_temp._id('produto')), p_qtd, 10, p_qtd * 10, p_preco, round(p_qtd * p_preco, 2),
          p_servico, clock_timestamp())
  returning id into v_id;
  perform public.recalc_so_totals(p_os);
  return v_id;
end $$;

-- executa uma chamada como alguém ('' = sem login); erro vira {erro, frase}
create function pg_temp._p(p_sql text, p_quem text default 'fin') returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(pg_temp._id(p_quem)::text, ''), true);
  execute p_sql into v;
  perform set_config('request.jwt.claim.sub', '', true);
  return v;
exception when others then
  perform set_config('request.jwt.claim.sub', '', true);
  return jsonb_build_object('erro', sqlstate, 'frase', sqlerrm);
end $$;

create function pg_temp._canc(p_itens uuid[], p_resp jsonb default '{}', p_simular boolean default false,
                              p_conferir text default null, p_quem text default 'fin', p_motivo text default null)
returns jsonb language sql as $$
  select pg_temp._p(format('select public.os_item_cancelar(%L::uuid[], %L, %L::jsonb, %L::boolean, %L)',
                           p_itens, p_motivo, p_resp, p_simular, p_conferir), p_quem)
$$;

create function pg_temp._reat(p_itens uuid[], p_resp jsonb default '{}', p_simular boolean default false,
                              p_conferir text default null, p_quem text default 'fin')
returns jsonb language sql as $$
  select pg_temp._p(format('select public.os_item_reativar(%L::uuid[], %L::jsonb, %L::boolean, %L)',
                           p_itens, p_resp, p_simular, p_conferir), p_quem)
$$;

-- o interruptor (só o administrador mexe): 'on', 'off' ou null (apaga a chave)
create function pg_temp._interruptor(p_valor text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', pg_temp._id('admin')::text, true);
  if p_valor is null then
    delete from public.app_settings where key = 'item_cancelado';
  else
    insert into public.app_settings (key, value) values ('item_cancelado', p_valor)
    on conflict (key) do update set value = excluded.value;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- o que um cancelar/reativar deixaria de rastro numa OS
create function pg_temp._rastro(p_os uuid) returns text language sql volatile as $$
  select concat_ws(' | ',
    'vitrine ' || (select count(*) from public.service_order_itens_cancelados where service_order_id = p_os),
    'retrato ' || (select count(*) || '/' || count(reativado_em) || '/' || count(apagado_em) from private.itens_cancelados_retrato where service_order_id = p_os),
    'audit ' || (select count(*) from public.audit_log where doc_id = p_os or record_id = p_os or triggered_by_id = p_os),
    'contas ' || (select md5(coalesce(string_agg(to_jsonb(r)::text, '' order by r.id), '')) from public.receivables r where r.service_order_id = p_os),
    'cobrancas ' || (select md5(coalesce(string_agg(to_jsonb(c)::text, '' order by c.id), '')) from public.collections c where c.service_order_id = p_os),
    'os ' || (select md5(to_jsonb(so)::text) from public.service_orders so where so.id = p_os),
    'servicos ' || (select md5(coalesce(string_agg(to_jsonb(s)::text, '' order by s.id), '')) from public.service_order_services s where s.service_order_id = p_os),
    'pecas ' || (select md5(coalesce(string_agg(to_jsonb(s)::text, '' order by s.id), '')) from public.service_order_parts s where s.service_order_id = p_os))
$$;

create function pg_temp._conta(p_os uuid, p_valor numeric, p_pago numeric default 0, p_desc text default 'Parcela')
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.receivables (client_id, service_order_id, description, issue_date, due_date, amount, paid_amount,
                                  balance_amount, status)
  values (pg_temp._id('cliente'), p_os, p_desc, current_date, current_date + 10, p_valor, p_pago, p_valor - p_pago,
          case when p_pago >= p_valor then 'paid' when p_pago > 0 then 'partially_paid' else 'pending' end)
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp._erro_sql(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp._erro_sql_desfeito(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  raise exception using errcode = 'MF001', message = 'desfaz';
exception
  when sqlstate 'MF001' then return 'passou';
  when others then return sqlstate || ' ' || sqlerrm;
end $$;

-- erro esperado: {erro, frase} com o código e a frase (like)
create function pg_temp._recusou(r jsonb, p_cod text, p_frase text default '%') returns boolean language sql immutable as $$
  select coalesce(r ->> 'erro' = p_cod and r ->> 'frase' like p_frase, false)
$$;
create function pg_temp._gravou(r jsonb) returns boolean language sql immutable as $$
  select coalesce(r ->> 'erro' is null and (r ->> 'gravado')::boolean, false)
$$;

insert into _ids values ('admin', pg_temp._usuario('admin')), ('fin', pg_temp._usuario('financial')),
                        ('tec', pg_temp._usuario('technician'));
do $$
declare
  v_cli uuid;
  v_ves uuid;
  v_prod uuid;
begin
  insert into public.clients (type, name) values ('individual', 'Cliente Teste Porta ' || pg_temp._letras(6)) returning id into v_cli;
  insert into public.vessels (client_id, name) values (v_cli, 'Barco' || pg_temp._letras(8)) returning id into v_ves;
  insert into public.products (name, sku, cost_price, sale_price, unit)
  values ('Peça teste porta ' || pg_temp._letras(6), 'SKU-' || upper(pg_temp._letras(6)), 10, 75, 'un') returning id into v_prod;
  insert into _ids values ('cliente', v_cli), ('barco', v_ves), ('produto', v_prod);
end $$;
select pg_temp._interruptor('on');

-- ═══ Q1 G1 quem ═════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('draft');
  v_s uuid;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  r1 := pg_temp._canc(array[v_s], '{}', true, null, 'tec');
  r2 := pg_temp._canc(array[v_s], '{}', true, null, '');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r3 := pg_temp._p(format('select public.os_item_cancelar(array[%L]::uuid[], null, ''{}''::jsonb, true, null, ''assistente'', %L)',
                          v_s, pg_temp._id('fin')), '');
  r4 := pg_temp._p(format('select public.os_item_cancelar(array[%L]::uuid[], null, ''{}''::jsonb, true, null, ''assistente'', %L)',
                          v_s, pg_temp._id('tec')), '');
  perform set_config('request.jwt.claims', '', true);
  insert into _resultado values ('Q1 G1 quem: técnico, sem login e service_role com técnico 42501; service_role com financeiro simula',
    pg_temp._recusou(r1, '42501', 'Só administrador e financeiro cancelam item.')
    and pg_temp._recusou(r2, '42501') and pg_temp._recusou(r4, '42501')
    and r3 ->> 'erro' is null and (r3 ->> 'simulacao')::boolean and not (r3 ->> 'gravado')::boolean
    and (r3 ->> 'total_depois')::numeric = 100,
    left(concat_ws(' || ', r1, r2, r3, r4), 900));
exception when others then
  perform set_config('request.jwt.claims', '', true);
  insert into _resultado values ('Q1', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q2 G2 interruptor ══════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('draft');
  v_s uuid;
  v_ras text;
  r_sim jsonb; r_off jsonb; r_aus jsonb; r_on jsonb; r_reat jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  perform pg_temp._interruptor('off');
  v_ras := pg_temp._rastro(v_os);
  r_sim := pg_temp._canc(array[v_s], '{}', true);
  r_off := pg_temp._canc(array[v_s], '{}', false);
  perform pg_temp._interruptor(null);
  r_aus := pg_temp._canc(array[v_s], '{}', false);
  insert into _resultado values ('Q2a desligado: simula (nada gravado); o cancelar de verdade recusa; chave ausente = desligado',
    r_sim ->> 'erro' is null and (r_sim ->> 'simulacao')::boolean and not (r_sim ->> 'gravado')::boolean
    and r_sim ->> 'interruptor' = 'off'
    and pg_temp._recusou(r_off, 'P0001', 'Cancelar item ainda não está ligado.')
    and pg_temp._recusou(r_aus, 'P0001', 'Cancelar item ainda não está ligado.')
    and pg_temp._rastro(v_os) = v_ras,
    left(concat_ws(' || ', r_sim, r_off, r_aus), 900));
  perform pg_temp._interruptor('on');
  r_on := pg_temp._canc(array[v_s]);
  perform pg_temp._interruptor('off');
  r_reat := pg_temp._reat(array[v_s]);
  perform pg_temp._interruptor('on');
  insert into _resultado values ('Q2b ligado grava; desligado de novo, o reativar de verdade funciona',
    pg_temp._gravou(r_on) and pg_temp._gravou(r_reat)
    and exists (select 1 from public.service_order_services where id = v_s)
    and not exists (select 1 from public.service_order_itens_cancelados where id = v_s)
    and (select grand_total from public.service_orders where id = v_os) = 300,
    left(concat_ws(' || ', r_on, r_reat), 900));
exception when others then
  perform pg_temp._interruptor('on');
  insert into _resultado values ('Q2', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q3 G3 argumentos ═══════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('draft');
  v_s uuid;
  v_31 uuid[];
  rs jsonb[] := '{}';
  r jsonb;
  v_ok boolean := true;
  v_det text := '';
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  select array_agg(gen_random_uuid()) into v_31 from generate_series(1, 31);
  rs := rs || pg_temp._canc('{}'::uuid[], '{}', true);
  rs := rs || pg_temp._canc(v_31, '{}', true);
  rs := rs || pg_temp._canc(array[v_s, v_s], '{}', true);
  rs := rs || pg_temp._canc(array[v_s, null], '{}', true);
  rs := rs || pg_temp._canc(array[v_s], '{}', true, null, 'fin', 'ab');
  rs := rs || pg_temp._p(format('select public.os_item_cancelar(array[%L]::uuid[], null, ''{}''::jsonb, true, null, ''whatsapp'')', v_s));
  rs := rs || pg_temp._canc(array[v_s], '{"foo": 1}', true);
  rs := rs || pg_temp._canc(array[v_s], '{"desconto": "metade"}', true);
  rs := rs || pg_temp._canc(array[v_s], '{"peca_usada": "sim"}', true);
  rs := rs || pg_temp._canc(array[v_s], '{"comissao": "zerar"}', true);
  rs := rs || pg_temp._canc(array[v_s], '[]', true);
  rs := rs || pg_temp._reat(array[v_s], '{"peca_usada": false}', true);   -- reativar não conhece peca_usada
  foreach r in array rs loop
    if not pg_temp._recusou(r, '22023') then
      v_ok := false;
      v_det := v_det || r::text || ' ; ';
    end if;
  end loop;
  insert into _resultado values ('Q3 G3 argumentos inválidos: 22023 (12 casos)', v_ok and cardinality(rs) = 12,
    coalesce(nullif(v_det, ''), 'os 12 recusaram com 22023'));
exception when others then
  insert into _resultado values ('Q3', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q4 G4 / item 9 trava viva das FKs ══════════════════════════════════════════════════════════════
-- A tabela nova nasce numa subtransação que é desfeita (a trava ShareRowExclusive em service_order_services sai junto).
do $$
declare
  v_os uuid := pg_temp._os('draft');
  v_s uuid;
  v_com text;
  r_sem jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  begin
    execute 'create table public._teste_f2_vinculo_novo (id uuid primary key, item uuid references public.service_order_services(id) on delete cascade)';
    raise exception using errcode = 'MF009', message = pg_temp._canc(array[v_s], '{}', true)::text
      || ' ## ' || coalesce(private._os_item_fks_conhecidas(), '(null)');
  exception when sqlstate 'MF009' then
    v_com := sqlerrm;
  end;
  r_sem := pg_temp._canc(array[v_s], '{}', true);
  insert into _resultado values ('Q4 G4 FK nova para o item: a porta recusa com o nome da tabela; sem ela, simula',
    v_com like '%"erro": "P0001"%vínculo novo com itens (tabela public._teste_f2_vinculo_novo)%## public._teste_f2_vinculo_novo'
    and r_sem ->> 'erro' is null and private._os_item_fks_conhecidas() is null
    and to_regclass('public._teste_f2_vinculo_novo') is null,
    left(v_com || ' || ' || r_sem::text, 900));
exception when others then
  insert into _resultado values ('Q4', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q5 G5 item fora do documento ═══════════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os('draft');
  v_b uuid := pg_temp._os('draft');
  v_sa uuid; v_sb uuid;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_a, 'Fica A', 1, 100);
  perform pg_temp._servico(v_b, 'Fica B', 1, 100);
  v_sa := pg_temp._servico(v_a, 'Sai A', 1, 200);
  v_sb := pg_temp._servico(v_b, 'Sai B', 1, 200);
  r1 := pg_temp._canc(array[v_sa, v_sb], '{}', true);
  r2 := pg_temp._canc(array[gen_random_uuid()], '{}', true);
  r3 := pg_temp._reat(array[v_sa], '{}', true);   -- não está cancelado
  insert into _resultado values ('Q5 G5 itens de documentos diferentes, id inexistente, reativar item vivo: 22023',
    pg_temp._recusou(r1, '22023', '%documentos diferentes%') and pg_temp._recusou(r2, '22023')
    and pg_temp._recusou(r3, '22023', '%não está cancelado%'),
    left(concat_ws(' || ', r1, r2, r3), 900));
exception when others then
  insert into _resultado values ('Q5', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q6 G6 situação do documento ════════════════════════════════════════════════════════════════════
do $$
declare
  v_c uuid := pg_temp._os('completed');
  v_f uuid := pg_temp._os('invoiced');
  v_x uuid := pg_temp._os('cancelled');
  v_s uuid; v_sf uuid; v_sx uuid;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_c, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_c, 'Sai', 1, 200);
  perform pg_temp._servico(v_f, 'Fica', 1, 100);
  v_sf := pg_temp._servico(v_f, 'Sai', 1, 200);
  perform pg_temp._servico(v_x, 'Fica', 1, 100);
  v_sx := pg_temp._servico(v_x, 'Sai', 1, 200);
  r1 := pg_temp._canc(array[v_s], '{}', true);
  r2 := pg_temp._canc(array[v_sf], '{}', true);
  r3 := pg_temp._canc(array[v_sx], '{}', true);
  insert into _resultado values ('Q6 G6 concluída e faturada: "reabra a OS"; cancelada: "está cancelada" (até simular)',
    pg_temp._recusou(r1, 'P0001', '%já foi concluída%reabra a OS.')
    and pg_temp._recusou(r2, 'P0001', '%já foi faturada. Para mexer no item, reabra a OS.')
    and pg_temp._recusou(r3, 'P0001', '%está cancelada: não dá para mexer nos itens.'),
    left(concat_ws(' || ', r1, r2, r3), 900));
exception when others then
  insert into _resultado values ('Q6', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q7 G7 nota viva ════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_nota uuid;
  r1 jsonb; r2 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  insert into public.issued_fiscal_documents (document_type, origin_type, origin_id, client_id, environment, status, number)
  values ('nfse', 'service_order', v_os, pg_temp._id('cliente'), 'homologacao', 'authorized', 987)
  returning id into v_nota;
  r1 := pg_temp._canc(array[v_s], '{}', true);
  update public.issued_fiscal_documents set status = 'cancelled', cancelled_at = now() where id = v_nota;
  r2 := pg_temp._canc(array[v_s], '{}', true);
  insert into _resultado values ('Q7 G7 NFS-e autorizada: "cancele a nota antes"; nota cancelada não trava',
    pg_temp._recusou(r1, 'P0001', '%tem a NFS-e nº 987 autorizada: cancele a nota antes.')
    and r2 ->> 'erro' is null,
    left(concat_ws(' || ', r1, r2), 900));
exception when others then
  insert into _resultado values ('Q7', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q8 G8 conta em fatura ══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_fat uuid;
  v_num text := 'FAT-T' || upper(pg_temp._letras(6));
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  insert into public.invoices (invoice_number, client_id, issue_date, due_date, status, total_amount)
  values (v_num, pg_temp._id('cliente'), current_date, current_date + 10, 'open', 300) returning id into v_fat;
  perform set_config('marineflow.fatura', v_fat::text, true);   -- a marca da própria fatura (Cobrar juntas)
  insert into public.receivables (client_id, service_order_id, invoice_id, description, issue_date, due_date, amount,
                                  paid_amount, balance_amount, status)
  values (pg_temp._id('cliente'), v_os, v_fat, 'Na fatura', current_date, current_date + 10, 300, 0, 300, 'pending');
  perform set_config('marineflow.fatura', '', true);
  r1 := pg_temp._canc(array[v_s], '{}', true);
  insert into _resultado values ('Q8 G8 conta numa fatura aberta: "Desfaça a fatura antes"',
    pg_temp._recusou(r1, 'P0001', 'A conta desta OS está na fatura ' || v_num || '. Desfaça a fatura antes.'),
    left(r1::text, 900));
exception when others then
  insert into _resultado values ('Q8', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q9 G9 boleto registrado ════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_r uuid;
  v_ras text;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  v_r := pg_temp._conta(v_os, 1000);
  insert into public.bank_charges (receivable_id, service_order_id, client_id, provider, kind, amount, status)
  values (v_r, v_os, pg_temp._id('cliente'), 'inter', 'boleto', 1000, 'registered');
  v_ras := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('Q9 G9 boleto registrado na conta que mudaria: recusa e nada muda',
    pg_temp._recusou(r1, 'P0001', 'Há boleto de R$ 1.000,00 registrado no banco numa conta desta OS: cancele-o antes.')
    and pg_temp._rastro(v_os) = v_ras,
    left(r1::text, 900));
exception when others then
  insert into _resultado values ('Q9', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q10 G11 peça em OS em andamento ════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('in_progress');
  v_p uuid;
  v_ras text;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_p := pg_temp._peca(v_os, 1, 75);
  v_ras := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_p]);
  r2 := pg_temp._canc(array[v_p], '{"peca_usada": true}');
  insert into _resultado values ('Q10a G11 OS em andamento: sem resposta pergunta "a peça já foi usada?" e nada grava; sim recusa',
    r1 ->> 'erro' is null and not (r1 ->> 'gravado')::boolean
    and r1 -> 'precisa_responder' -> 0 ->> 'chave' = 'peca_usada' and (r1 ->> 'perda_real')::boolean
    and pg_temp._recusou(r2, 'P0001', 'A peça já foi usada: não é cancelamento.%')
    and pg_temp._rastro(v_os) = v_ras,
    left(concat_ws(' || ', r1, r2), 900));
  r3 := pg_temp._canc(array[v_p], '{"peca_usada": false}');
  insert into _resultado values ('Q10b G11 "não foi usada": grava', pg_temp._gravou(r3)
    and exists (select 1 from public.service_order_itens_cancelados where id = v_p and tipo = 'peca'),
    left(r3::text, 600));
exception when others then
  insert into _resultado values ('Q10', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q11 G12 peças ligadas ao serviço ═══════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os('draft');
  v_b uuid := pg_temp._os('draft');
  v_sa uuid; v_pa uuid; v_sb uuid; v_pb uuid;
  r0 jsonb; r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_a, 'Fica', 1, 100);
  v_sa := pg_temp._servico(v_a, 'Instalar', 1, 200);
  v_pa := pg_temp._peca(v_a, 1, 75, v_sa);
  perform pg_temp._servico(v_b, 'Fica', 1, 100);
  v_sb := pg_temp._servico(v_b, 'Instalar', 1, 200);
  v_pb := pg_temp._peca(v_b, 1, 75, v_sb);
  r0 := pg_temp._canc(array[v_sa]);
  r1 := pg_temp._canc(array[v_sa], '{"levar_pecas": true}');
  r2 := pg_temp._canc(array[v_sb], '{"levar_pecas": false}');
  insert into _resultado values ('Q11a G12 pergunta; sim leva a peça junto; não deixa a peça viva sem vínculo',
    r0 -> 'precisa_responder' -> 0 ->> 'chave' = 'levar_pecas' and not (r0 ->> 'gravado')::boolean
    and pg_temp._gravou(r1) and (select count(*) from public.service_order_itens_cancelados where service_order_id = v_a) = 2
    and (select grand_total from public.service_orders where id = v_a) = 100
    and pg_temp._gravou(r2)
    and (select service_order_service_id from public.service_order_parts where id = v_pb) is null
    and (select grand_total from public.service_orders where id = v_b) = 175,
    left(concat_ws(' || ', r0, r1, r2), 900));
  r3 := pg_temp._reat(array[v_sb]);
  insert into _resultado values ('Q11b reativar o serviço religa a peça que ficou sem vínculo',
    pg_temp._gravou(r3) and (select service_order_service_id from public.service_order_parts where id = v_pb) = v_sb,
    left(r3::text, 600));
exception when others then
  insert into _resultado values ('Q11', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q12 G13 último item ════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os('draft');
  v_b uuid := pg_temp._os('approved');
  v_sa uuid; v_sb uuid; v_pb uuid;
  r1 jsonb; r2 jsonb;
begin
  v_sa := pg_temp._servico(v_a, 'Único', 1, 100);
  v_sb := pg_temp._servico(v_b, 'Serviço', 1, 100);
  v_pb := pg_temp._peca(v_b, 1, 75);
  r1 := pg_temp._canc(array[v_sa], '{}', true);
  r2 := pg_temp._canc(array[v_sb, v_pb], '{}', true);
  insert into _resultado values ('Q12 G13 o último item: "cancele o orçamento inteiro" / "a OS inteira"',
    pg_temp._recusou(r1, 'P0001', 'Para tirar tudo, cancele o orçamento inteiro.')
    and pg_temp._recusou(r2, 'P0001', 'Para tirar tudo, cancele a OS inteira.'),
    left(concat_ws(' || ', r1, r2), 900));
exception when others then
  insert into _resultado values ('Q12', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q13 G14 piso do já pago ════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_ras text;
  r1 jsonb; r2 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 300);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 700);
  perform pg_temp._conta(v_os, 1000, 900);
  v_ras := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_s], '{}', true);
  r2 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('Q13 G14 piso: simular e cancelar recusam com a frase; nada muda',
    pg_temp._recusou(r1, 'P0001', 'Cancelar deixaria o total (R$ 300,00) abaixo do que o cliente já pagou (R$ 900,00). Nada foi alterado.')
    and pg_temp._recusou(r2, 'P0001', 'Cancelar deixaria o total (R$ 300,00)%')
    and pg_temp._rastro(v_os) = v_ras,
    left(concat_ws(' || ', r1, r2), 900));
exception when others then
  insert into _resultado values ('Q13', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q14 G15 conferir ═══════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_ras text;
  r_sim jsonb; r_mal jsonb; r_ok jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  perform pg_temp._conta(v_os, 300, 300, 'Sinal');
  perform pg_temp._conta(v_os, 700, 0, 'Saldo');
  r_sim := pg_temp._canc(array[v_s], '{}', true);
  v_ras := pg_temp._rastro(v_os);
  r_mal := pg_temp._canc(array[v_s], '{}', false, md5('outro'));
  r_ok := pg_temp._canc(array[v_s], '{}', false, r_sim ->> 'hash');
  insert into _resultado values ('Q14 G15 conferir: hash diferente recusa e nada muda; o da simulação grava e bate',
    pg_temp._recusou(r_mal, 'P0001', '% mudou depois do pedido. Consulte de novo.') and v_ras is not null
    and pg_temp._gravou(r_ok) and r_ok ->> 'hash' = r_sim ->> 'hash'
    and (r_ok ->> 'total_depois')::numeric = 600
    and (select amount from public.receivables where service_order_id = v_os and description = 'Saldo') = 300,
    left(concat_ws(' || ', r_sim ->> 'hash', r_mal, r_ok), 900));
exception when others then
  insert into _resultado values ('Q14', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q15 IC-03 serviço começado ═════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('in_progress');
  v_s1 uuid; v_s2 uuid;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s1 := pg_temp._servico(v_os, 'Feito pela metade', 1, 200);
  v_s2 := pg_temp._servico(v_os, 'Com passo andando', 1, 300);
  update public.service_order_services set field_status = 'parcial' where id = v_s1;
  insert into public.service_order_steps (service_order_id, service_order_service_id, seq, title, kind, mode, origin, status)
  values (v_os, v_s2, 1, 'Passo em andamento', 'do', 'read_do', 'manual', 'in_progress');
  r1 := pg_temp._canc(array[v_s1, v_s2]);
  insert into _resultado values ('Q15 IC-03 serviço começado cancela COM aviso de perda real (marcado parcial; passo em andamento)',
    pg_temp._gravou(r1) and (r1 ->> 'perda_real')::boolean
    and (select count(*) from jsonb_array_elements(r1 -> 'avisos') a
          where a ->> 'tipo' = 'servico_comecado' and (a ->> 'perda_real')::boolean
            and a ->> 'texto' like '%já começou%trabalho feito sai do total como cancelado a pedido do cliente; comissão e prestador perdem a base') = 2
    and exists (select 1 from jsonb_array_elements(r1 -> 'avisos') a where a ->> 'texto' like '%"Feito pela metade" já começou (marcado como parcial)%')
    and exists (select 1 from jsonb_array_elements(r1 -> 'avisos') a where a ->> 'texto' like '%"Com passo andando" já começou (passo do roteiro feito ou em andamento)%'),
    left(r1::text, 900));
exception when others then
  insert into _resultado values ('Q15', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q16 item 2 simular não deixa rastro ════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_p uuid;
  v_r0 text; v_r1 text; v_r2 text;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 300);
  v_p := pg_temp._peca(v_os, 1, 100);
  perform pg_temp._conta(v_os, 500, 200, 'Sinal');
  perform pg_temp._conta(v_os, 500, 0, 'Saldo');
  v_r0 := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_s, v_p], '{}', true);
  v_r1 := pg_temp._rastro(v_os);
  r2 := pg_temp._canc(array[v_s]);
  v_r2 := pg_temp._rastro(v_os);
  r3 := pg_temp._reat(array[v_s], '{}', true);
  insert into _resultado values ('Q16 item 2: simular cancelar e simular reativar não deixam rastro (vitrine, retrato, audit, contas, OS, linhas)',
    r1 ->> 'erro' is null and not (r1 ->> 'gravado')::boolean and (r1 ->> 'total_depois')::numeric = 600
    and jsonb_array_length(r1 -> 'recebiveis') = 2 and v_r1 = v_r0
    and pg_temp._gravou(r2) and v_r2 <> v_r0
    and r3 ->> 'erro' is null and not (r3 ->> 'gravado')::boolean and (r3 ->> 'total_depois')::numeric = 1000
    and pg_temp._rastro(v_os) = v_r2,
    left(concat_ws(' || ', v_r0, v_r1, v_r2, pg_temp._rastro(v_os), r1 -> 'recebiveis', r3 ->> 'erro', r3 ->> 'total_depois'), 900));
exception when others then
  insert into _resultado values ('Q16', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q17 item 3 ida e volta ═════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s1 uuid; v_s uuid; v_s3 uuid;
  v_j0 jsonb;
  v_num0 jsonb;
  v_pend uuid; v_bloq uuid; v_feito uuid;
  v_mat uuid;
  v_rasc uuid;
  v_motivo_bloq text := (select code from public.work_stop_reasons order by code limit 1);
  r1 jsonb; r2 jsonb;
  v_meio text;
begin
  v_s1 := pg_temp._servico(v_os, 'Primeiro', 1, 100);
  v_s := pg_temp._servico(v_os, 'Do meio', 2, 150);
  v_s3 := pg_temp._servico(v_os, 'Terceiro', 1, 100);
  update public.service_order_services set warranty_months = 6, technician_instructions = 'Use o cabo azul.' where id = v_s;
  insert into public.service_order_steps (service_order_id, service_order_service_id, seq, title, kind, mode, origin, status)
  values (v_os, v_s, 1, 'Pendente', 'do', 'read_do', 'manual', 'pending') returning id into v_pend;
  insert into public.service_order_steps (service_order_id, service_order_service_id, seq, title, kind, mode, origin, status, blocked_reason_code)
  values (v_os, v_s, 2, 'Bloqueado', 'do', 'read_do', 'manual', 'blocked', v_motivo_bloq) returning id into v_bloq;
  insert into public.service_order_steps (service_order_id, service_order_service_id, seq, title, kind, mode, origin, status)
  values (v_os, v_s, 3, 'Feito', 'check', 'read_do', 'manual', 'done') returning id into v_feito;
  insert into public.os_material (service_order_id, service_order_service_id, origem, descricao, quantidade_necessaria,
                                  quantidade_na_mao, situacao, evidencia)
  values (v_os, v_s, 'texto_livre', 'Cabo 6 mm', 2, 0, 'falta', '{}'::jsonb) returning id into v_mat;
  insert into public.via_instrucao_rascunhos (linha_id, service_order_id, texto, origem, base, pedido_via, estado)
  values (v_s, v_os, 'Passe o cabo pelo duto de bombordo.', 'ia', md5('base'), 'tela', 'pendente') returning id into v_rasc;
  select to_jsonb(s) - 'updated_at' into v_j0 from public.service_order_services s where s.id = v_s;
  select jsonb_object_agg(n.linha_id, n.numero) into v_num0 from private._via_linhas_numeradas(v_os) n;

  r1 := pg_temp._canc(array[v_s]);
  select concat_ws(' ; ',
    'mat ' || (select count(*) from public.os_material where id = v_mat),
    'rasc ' || (select count(*) from public.via_instrucao_rascunhos where id = v_rasc),
    'passos ' || (select string_agg(status || ':' || coalesce(service_order_service_id::text, 'null'), ',' order by seq)
                    from public.service_order_steps where id in (v_pend, v_bloq, v_feito)),
    'num ' || (select jsonb_object_agg(n.linha_id, n.numero)::text from private._via_linhas_numeradas(v_os) n))
    into v_meio;
  insert into _resultado values ('Q17a cancelar: material e rascunho saem; passos pendente/bloqueado viram not_applicable; feito fica; número fixo',
    pg_temp._gravou(r1)
    and not exists (select 1 from public.os_material where id = v_mat)
    and not exists (select 1 from public.via_instrucao_rascunhos where id = v_rasc)
    and (select string_agg(status, ',' order by seq) from public.service_order_steps where id in (v_pend, v_bloq, v_feito))
        = 'not_applicable,not_applicable,done'
    and (select na_reason from public.service_order_steps where id = v_pend) = 'Item cancelado: A pedido do cliente'
    and (select numero from private._via_linhas_numeradas(v_os) where linha_id = v_s3) = 3
    and (r1 -> 'itens' -> 0 ->> 'numero')::int = 2,
    left(v_meio || ' || ' || r1::text, 900));

  r2 := pg_temp._reat(array[v_s]);
  insert into _resultado values ('Q17b reativar: a linha volta igual (garantia, instrução), número 2, passos no status de antes, material com o mesmo id, rascunho obsoleto',
    pg_temp._gravou(r2)
    and (select to_jsonb(s) - 'updated_at' from public.service_order_services s where s.id = v_s) = v_j0
    and (select jsonb_object_agg(n.linha_id, n.numero) from private._via_linhas_numeradas(v_os) n) = v_num0
    and (select string_agg(status || ':' || (service_order_service_id = v_s)::text, ',' order by seq)
           from public.service_order_steps where id in (v_pend, v_bloq, v_feito)) = 'pending:true,blocked:true,done:true'
    and (select na_reason from public.service_order_steps where id = v_pend) is null
    and exists (select 1 from public.os_material where id = v_mat and service_order_service_id = v_s and situacao = 'falta')
    and exists (select 1 from public.via_instrucao_rascunhos where id = v_rasc and estado = 'obsoleto' and decidido_via = 'sistema')
    and exists (select 1 from private.itens_cancelados_retrato where item_id = v_s and reativado_em is not null
                   and reativado_por = pg_temp._id('fin'))
    and not exists (select 1 from public.service_order_itens_cancelados where id = v_s)
    and (select grand_total from public.service_orders where id = v_os) = 500,
    left(r2::text, 900));
exception when others then
  insert into _resultado values ('Q17', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q18 item 3 com uma coluna nova (com default) ═══════════════════════════════════════════════════
-- A coluna nasce numa subtransação desfeita: a trava da tabela sai junto.
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_txt text;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Vai e volta', 1, 200);
  begin
    execute 'alter table public.service_order_services add column _teste_f2_nova text default ''padrão''';
    execute format('update public.service_order_services set _teste_f2_nova = %L where id = %L', 'valor próprio', v_s);
    raise exception using errcode = 'MF009', message = (
      with j0 as (select to_jsonb(s) - 'updated_at' as j from public.service_order_services s where s.id = v_s),
           c as (select pg_temp._canc(array[v_s]) as r),
           v as (select pg_temp._reat(array[v_s]) as r from c)
      select concat_ws(' ## ', (select pg_temp._gravou(r) from c), (select pg_temp._gravou(r) from v),
                       (select (to_jsonb(s) - 'updated_at') = (select j from j0) from public.service_order_services s where s.id = v_s),
                       (select to_jsonb(s) ->> '_teste_f2_nova' from public.service_order_services s where s.id = v_s)));
  exception when sqlstate 'MF009' then
    v_txt := sqlerrm;
  end;
  insert into _resultado values ('Q18 ida e volta com coluna nova (default): a coluna volta com o valor dela',
    v_txt = 't ## t ## t ## valor próprio'
    and not exists (select 1 from information_schema.columns where table_name = 'service_order_services' and column_name = '_teste_f2_nova'),
    coalesce(v_txt, '(nada)'));
exception when others then
  insert into _resultado values ('Q18', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q19 item 4 estoque ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_prod uuid;
  v_os uuid := pg_temp._os('scheduled');
  v_p1 uuid; v_p2 uuid;
  v_res0 numeric; v_res1 numeric;
  v_baixa1 numeric; v_estorno numeric; v_baixa2 numeric;
  r1 jsonb; r2 jsonb;
  v_v2 boolean := public.stock_model_v2_on();
begin
  insert into public.products (name, sku, cost_price, sale_price, unit)
  values ('Peça estoque porta ' || pg_temp._letras(6), 'SKU-' || upper(pg_temp._letras(6)), 10, 50, 'un') returning id into v_prod;
  perform pg_temp._servico(v_os, 'Serviço', 1, 100);
  v_p1 := pg_temp._peca(v_os, 1, 50, null, v_prod);
  v_p2 := pg_temp._peca(v_os, 2, 50, null, v_prod);
  select reserved_quantity into v_res0 from public.products where id = v_prod;
  r1 := pg_temp._canc(array[v_p2]);
  select reserved_quantity into v_res1 from public.products where id = v_prod;
  update public.service_orders set status = 'completed' where id = v_os;
  select coalesce(sum(quantity_delta), 0) into v_baixa1 from public.inventory_movements where product_id = v_prod and reference_id = v_os;
  update public.service_orders set status = 'in_progress' where id = v_os;
  select coalesce(sum(quantity_delta), 0) into v_estorno from public.inventory_movements where product_id = v_prod and reference_id = v_os;
  r2 := pg_temp._reat(array[v_p2]);
  update public.service_orders set status = 'completed' where id = v_os;
  select coalesce(sum(quantity_delta), 0) into v_baixa2 from public.inventory_movements where product_id = v_prod and reference_id = v_os;
  insert into _resultado values ('Q19 item 4 estoque: reserva só da viva; concluir baixa 1; reabrir estorna; reativar e concluir baixa as duas (3)',
    v_v2 and pg_temp._gravou(r1) and pg_temp._gravou(r2)
    and v_res0 - v_res1 = 2 and v_baixa1 = -1 and v_estorno = 0 and v_baixa2 = -3
    and exists (select 1 from jsonb_array_elements(r1 -> 'avisos') a where a ->> 'tipo' = 'reserva_liberada'),
    format('v2 %s | reserva %s → %s | baixa %s | estorno %s | baixa2 %s | %s', v_v2, v_res0, v_res1, v_baixa1, v_estorno, v_baixa2,
           left(concat_ws(' || ', r1, r2), 500)));
exception when others then
  insert into _resultado values ('Q19', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q20 item 5 desconto fixo ═══════════════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os('approved'); v_b uuid := pg_temp._os('approved'); v_c uuid := pg_temp._os('approved');
  v_sa uuid; v_sb uuid; v_sc uuid;
  r0 jsonb; r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_a, 'Fica', 1, 600); v_sa := pg_temp._servico(v_a, 'Sai', 1, 400);
  perform pg_temp._servico(v_b, 'Fica', 1, 600); v_sb := pg_temp._servico(v_b, 'Sai', 1, 400);
  perform pg_temp._servico(v_c, 'Fica', 1, 50);  v_sc := pg_temp._servico(v_c, 'Sai', 1, 950);
  update public.service_orders set discount_amount = 100 where id in (v_a, v_b, v_c);
  perform public.recalc_so_totals(v_a); perform public.recalc_so_totals(v_b); perform public.recalc_so_totals(v_c);
  r0 := pg_temp._canc(array[v_sa]);
  r1 := pg_temp._canc(array[v_sa], '{"desconto": "manter_valor"}');
  r2 := pg_temp._canc(array[v_sb], '{"desconto": "manter_percentual"}');
  r3 := pg_temp._canc(array[v_sc], '{"desconto": "manter_valor"}');
  insert into _resultado values ('Q20 desconto fixo: pergunta (nada grava); manter_valor 100 → 500; manter_percentual 60 → 540; maior que o subtotal recusa',
    r0 -> 'precisa_responder' -> 0 ->> 'chave' = 'desconto' and not (r0 ->> 'gravado')::boolean
    and (r0 -> 'precisa_responder' -> 0 -> 'opcoes' -> 1 ->> 'valor_em_reais')::numeric = 60
    and pg_temp._gravou(r1) and (select discount_amount from public.service_orders where id = v_a) = 100
    and (select grand_total from public.service_orders where id = v_a) = 500
    and pg_temp._gravou(r2) and (select discount_amount from public.service_orders where id = v_b) = 60
    and (select grand_total from public.service_orders where id = v_b) = 540
    and pg_temp._recusou(r3, 'P0001', 'O desconto fixo (R$ 100,00) ficaria maior que o novo subtotal (R$ 50,00).%'),
    left(concat_ws(' || ', r0 -> 'precisa_responder', r1 -> 'desconto', r2 -> 'desconto', r3), 900));
exception when others then
  insert into _resultado values ('Q20', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q21 item 5 imposto ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os('approved'); v_b uuid := pg_temp._os('approved'); v_c uuid := pg_temp._os('approved');
  v_sa uuid; v_sb uuid; v_sc uuid;
  r0 jsonb; r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_a, 'Fica', 1, 600); v_sa := pg_temp._servico(v_a, 'Sai', 1, 400);
  perform pg_temp._servico(v_b, 'Fica', 1, 600); v_sb := pg_temp._servico(v_b, 'Sai', 1, 400);
  perform pg_temp._servico(v_c, 'Fica', 1, 600); v_sc := pg_temp._servico(v_c, 'Sai', 1, 400);
  update public.service_orders set tax_pct = null, tax_amount = 90 where id in (v_a, v_b);
  update public.service_orders set tax_pct = 10 where id = v_c;
  perform public.recalc_so_totals(v_a); perform public.recalc_so_totals(v_b); perform public.recalc_so_totals(v_c);
  r0 := pg_temp._canc(array[v_sa]);
  r1 := pg_temp._canc(array[v_sa], '{"imposto": "proporcional"}');
  r2 := pg_temp._canc(array[v_sb], '{"imposto": "manter"}');
  r3 := pg_temp._canc(array[v_sc]);
  insert into _resultado values ('Q21 imposto em R$: pergunta; proporcional 54; manter 90. Com tax_pct 10%: refeito (60) sem pergunta',
    r0 -> 'precisa_responder' -> 0 ->> 'chave' = 'imposto' and not (r0 ->> 'gravado')::boolean
    and pg_temp._gravou(r1) and (select tax_amount from public.service_orders where id = v_a) = 54
    and (select grand_total from public.service_orders where id = v_a) = 654
    and pg_temp._gravou(r2) and (select tax_amount from public.service_orders where id = v_b) = 90
    and (select grand_total from public.service_orders where id = v_b) = 690
    and pg_temp._gravou(r3) and jsonb_array_length(r3 -> 'precisa_responder') = 0
    and (select tax_amount from public.service_orders where id = v_c) = 60
    and (select grand_total from public.service_orders where id = v_c) = 660,
    left(concat_ws(' || ', r0 -> 'precisa_responder', r1 -> 'imposto', r2 -> 'imposto', r3), 900));
exception when others then
  insert into _resultado values ('Q21', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q22 item 5 comissão ════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_a uuid := pg_temp._os('approved'); v_b uuid := pg_temp._os('approved'); v_c uuid := pg_temp._os('approved');
  v_sa uuid; v_sb uuid; v_sc uuid;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
begin
  perform pg_temp._servico(v_a, 'Fica', 1, 600); v_sa := pg_temp._servico(v_a, 'Sai', 1, 400);
  perform pg_temp._servico(v_b, 'Fica', 1, 600); v_sb := pg_temp._servico(v_b, 'Sai', 1, 400);
  perform pg_temp._servico(v_c, 'Fica', 1, 600); v_sc := pg_temp._servico(v_c, 'Sai', 1, 400);
  update public.service_orders set commission_rate = 10, commission_amount = 100 where id = v_a;      -- derivada
  update public.service_orders set commission_rate = 10, commission_amount = 77 where id in (v_b, v_c); -- digitada
  r1 := pg_temp._canc(array[v_sa]);
  r2 := pg_temp._canc(array[v_sb]);
  r3 := pg_temp._canc(array[v_sb], '{"comissao": "proporcional"}');
  r4 := pg_temp._canc(array[v_sc], '{"comissao": "manter"}');
  insert into _resultado values ('Q22 comissão derivada refeita (60) sem pergunta; digitada pergunta; proporcional 46,20; manter 77',
    pg_temp._gravou(r1) and (select commission_amount from public.service_orders where id = v_a) = 60
    and (r1 -> 'comissao' ->> 'derivada')::boolean
    and r2 -> 'precisa_responder' -> 0 ->> 'chave' = 'comissao' and not (r2 ->> 'gravado')::boolean
    and pg_temp._gravou(r3) and (select commission_amount from public.service_orders where id = v_b) = 46.20
    and pg_temp._gravou(r4) and (select commission_amount from public.service_orders where id = v_c) = 77,
    left(concat_ws(' || ', r1 -> 'comissao', r2 -> 'precisa_responder', r3 -> 'comissao', r4 -> 'comissao'), 900));
exception when others then
  insert into _resultado values ('Q22', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q23 item 7 histórico ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  l public.audit_log;
  v_lc jsonb; v_lr jsonb;
  v_fora text; v_fora2 text; v_os_cancel text;
  r1 jsonb; r2 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  r1 := pg_temp._canc(array[v_s], '{}', false, null, 'fin', 'Cliente desistiu');
  select * into l from public.audit_log where record_id = v_s and action = 'cancel' order by changed_at desc limit 1;
  v_lc := private.historico_linha(l);
  r2 := pg_temp._reat(array[v_s]);
  select * into l from public.audit_log where record_id = v_s and action = 'reopen' order by changed_at desc limit 1;
  v_lr := private.historico_linha(l);
  v_fora := pg_temp._erro_sql_desfeito(format(
    'insert into public.audit_log (table_name, record_id, action, changed_by) values (%L, %L, %L, %L)',
    'service_order_services', v_s, 'cancel', 'teste'));
  v_fora2 := pg_temp._erro_sql_desfeito(format(
    'insert into public.audit_log (table_name, record_id, action, changed_by) values (%L, %L, %L, %L)',
    'service_order_parts', gen_random_uuid(), 'reopen', 'teste'));
  v_os_cancel := pg_temp._erro_sql_desfeito(format(
    'insert into public.audit_log (table_name, record_id, action, changed_by) values (%L, %L, %L, %L)',
    'service_orders', v_os, 'cancel', 'teste'));
  insert into _resultado values ('Q23 histórico: cancel "cancelado" com o motivo "(pela tela)", não desfazível; reopen "reativado"; de fora recusa cancel/reopen de item; o de OS segue',
    pg_temp._gravou(r1) and pg_temp._gravou(r2)
    and v_lc ->> 'acao' = 'cancelado' and v_lc ->> 'motivo' = 'Item cancelado: Cliente desistiu (pela tela)'
    and not (v_lc ->> 'desfazivel')::boolean
    and v_lr ->> 'acao' = 'reativado' and v_lr ->> 'motivo' = 'Item reativado (pela tela)' and not (v_lr ->> 'desfazivel')::boolean
    and v_fora = '42501 Cancelar ou reativar item é gravado só pela porta (Cancelar item).'
    and v_fora2 like '42501 Cancelar ou reativar item%' and v_os_cancel = 'passou',
    left(concat_ws(' || ', v_lc, v_lr, v_fora, v_fora2, v_os_cancel), 900));
exception when others then
  insert into _resultado values ('Q23', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q24 item 7 / §2.7 restaurar ════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_vivo integer; v_canc integer;
  ra jsonb; rb jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Vai e volta', 1, 200);
  v_vivo := private.documento_versionar(v_os, 'teste Q24 vivo');
  perform pg_temp._canc(array[v_s]);
  v_canc := private.documento_versionar(v_os, 'teste Q24 cancelado');
  -- (a) versão com o item vivo, hoje cancelado: não volta
  ra := pg_temp._p(format('select public.documento_restaurar(%L, %s, null, %L, true)', v_os, v_vivo, 'teste Q24a'));
  perform pg_temp._reat(array[v_s]);
  -- (b) versão com o item cancelado, hoje vivo: fica (antes da F2 seria apagado de vez)
  rb := pg_temp._p(format('select public.documento_restaurar(%L, %s, null, %L, false)', v_os, v_canc, 'teste Q24b'));
  insert into _resultado values ('Q24 §2.7 restaurar: vivo na versão e cancelado hoje → "use Reativar"; cancelado na versão e vivo hoje → "use Cancelar" e fica',
    v_vivo is not null and v_canc is not null and v_canc > v_vivo
    and exists (select 1 from jsonb_array_elements(ra -> 'nao_desfeito') n where n ->> 'motivo' = 'não voltou: está cancelado: use Reativar')
    and exists (select 1 from jsonb_array_elements(rb -> 'nao_desfeito') n
                 where n ->> 'motivo' = 'estava cancelado nessa versão e hoje está ativo: use Cancelar' and n ->> 'item' = 'Serviço: Vai e volta')
    and exists (select 1 from public.service_order_services where id = v_s)
    and not exists (select 1 from public.service_order_itens_cancelados where id = v_s),
    left(concat_ws(' || ', ra -> 'nao_desfeito', rb -> 'nao_desfeito', rb ->> 'erro', rb ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q24', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q25 item 8 Rev. N com item de R$ 0,00 ══════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_imp0 text; v_imp1 text;
  v_v0 integer; v_v1 integer;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Cortesia', 1, 0);
  v_v0 := private.documento_versionar(v_os, 'teste Q25');
  v_imp0 := md5(private.documento_conteudo_impresso(v_os, 'service_order')::text);
  r1 := pg_temp._canc(array[v_s]);
  v_imp1 := md5(private.documento_conteudo_impresso(v_os, 'service_order')::text);
  select max(versao) into v_v1 from public.audit_log where doc_id = v_os and action = 'versao';
  insert into _resultado values ('Q25 item 8: cancelar item de R$ 0,00 muda o impresso e cria versão nova (total igual)',
    pg_temp._gravou(r1) and v_imp1 <> v_imp0 and v_v1 = v_v0 + 1 and (r1 ->> 'versao_nova')::int = v_v1
    and (r1 ->> 'total_antes')::numeric = (r1 ->> 'total_depois')::numeric,
    left(r1::text, 600));
exception when others then
  insert into _resultado values ('Q25', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q26 8b retrato legível ═════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_l0 jsonb; v_l1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Bomba de porão', 2, 150);
  v_l0 := private.historico_retrato_legivel(private.documento_retrato(v_os));
  perform pg_temp._canc(array[v_s]);
  v_l1 := private.historico_retrato_legivel(private.documento_retrato(v_os));
  insert into _resultado values ('Q26 8b retrato legível: sem cancelado, sem a chave; com cancelado, nome/quantidade/total/dia',
    not (v_l0 ? 'cancelados')
    and v_l1 -> 'cancelados' -> 0 ->> 'nome' = 'Bomba de porão'
    and (v_l1 -> 'cancelados' -> 0 ->> 'quantidade')::numeric = 2
    and v_l1 -> 'cancelados' -> 0 ->> 'total' like '%300,00%'
    and v_l1 -> 'cancelados' -> 0 ->> 'dia' = to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')
    and jsonb_array_length(v_l1 -> 'cancelados') = 1,
    left(coalesce(v_l1 -> 'cancelados', 'null'::jsonb)::text, 600));
exception when others then
  insert into _resultado values ('Q26', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q27 8c para agrupar: pode_desagrupar pelo helper único ═════════════════════════════════════════
-- O cancelado na agrupada precisa de cancelado_em > criado_em do agrupamento (na vida real são transações diferentes):
-- o teste grava a vitrine como a porta, com clock_timestamp().
create function pg_temp._cancelar_agora(p_id uuid) returns void language plpgsql as $$
declare
  v jsonb;
begin
  select to_jsonb(s) into v from public.service_order_services s where s.id = p_id;
  perform set_config('marineflow.item_porta', 'on', true);
  perform set_config('marineflow.historico_acao', 'cancel', true);
  delete from public.service_order_services where id = p_id;
  perform set_config('marineflow.historico_acao', '', true);
  perform private._itens_cancelados_vitrine('servico', v, 'A pedido do cliente', null, 'tela', clock_timestamp());
  perform set_config('marineflow.item_porta', '', true);
  insert into private.itens_cancelados_retrato (item_id, service_order_id, tipo, linha, dependentes, motivo, cancelado_em)
  values (p_id, (v ->> 'service_order_id')::uuid, 'servico', v, '{}'::jsonb, 'A pedido do cliente', clock_timestamp());
  perform public.recalc_so_totals((v ->> 'service_order_id')::uuid);
end $$;

do $$
declare
  v_a uuid := pg_temp._os(); v_b uuid := pg_temp._os();
  v_oa uuid := pg_temp._os('draft'); v_ob uuid := pg_temp._os('draft');
  v_g uuid; v_go uuid;
  v_sa uuid; v_sg uuid; v_sgo uuid;
  r jsonb;
  v_antes jsonb; v_depois jsonb; v_oantes jsonb; v_odepois jsonb;
  r_origem jsonb;
  v_desag text;
begin
  v_sa := pg_temp._servico(v_a, 'Serviço A', 2, 150);
  perform pg_temp._servico(v_a, 'Serviço A2', 1, 50);
  perform pg_temp._servico(v_b, 'Serviço B', 2, 150);
  r := public._agrupar_os_montar(array[v_a, v_b], null, 'OS-T' || upper(pg_temp._letras(6)), pg_temp._id('admin'), null);
  v_g := (r ->> 'service_order_id')::uuid;
  select x into v_antes from jsonb_array_elements(public.os_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin')) -> 'agrupados_ativos') x
   where x ->> 'id' = v_g::text;
  select id into v_sg from public.service_order_services where service_order_id = v_g order by created_at, id limit 1;
  perform pg_temp._cancelar_agora(v_sg);
  select x into v_depois from jsonb_array_elements(public.os_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin')) -> 'agrupados_ativos') x
   where x ->> 'id' = v_g::text;
  -- G6: o item da OS de origem (agrupada) não se cancela lá
  r_origem := pg_temp._canc(array[v_sa], '{}', true);
  v_desag := pg_temp._erro_sql_desfeito(format('select public._desagrupar_os_desfazer(%L, %L)', v_g, pg_temp._id('admin')));

  perform pg_temp._servico(v_oa, 'Orç A', 1, 100);
  perform pg_temp._servico(v_oa, 'Orç A2', 1, 100);
  perform pg_temp._servico(v_ob, 'Orç B', 1, 100);
  r := public._agrupar_orcamentos_montar(array[v_oa, v_ob], null, 'ORÇ-T' || upper(pg_temp._letras(6)), pg_temp._id('admin'), null);
  v_go := (r ->> 'service_order_id')::uuid;
  select x into v_oantes from jsonb_array_elements(public.orcamentos_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin')) -> 'agrupados_ativos') x
   where x ->> 'id' = v_go::text;
  select id into v_sgo from public.service_order_services where service_order_id = v_go order by created_at, id limit 1;
  perform pg_temp._cancelar_agora(v_sgo);
  select x into v_odepois from jsonb_array_elements(public.orcamentos_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin')) -> 'agrupados_ativos') x
   where x ->> 'id' = v_go::text;
  insert into _resultado values ('Q27 8c listas de desagrupar enxergam o cancelado depois de agrupar (OS e orçamentos); G6 origem agrupada',
    (v_antes ->> 'pode_desagrupar')::boolean and v_antes ->> 'motivo' is null and v_antes ->> 'desagrupar_pendente' is null
    and (v_depois ->> 'pode_desagrupar')::boolean and v_depois ->> 'motivo' is null
    and v_depois ->> 'desagrupar_pendente' like 'OS-T% tem item cancelado depois de agrupar (Serviço _): reative o item antes de desagrupar.'
    and public._os_impedimento_para_desagrupar(v_g) is null          -- a guarda do Cancelar da agrupada segue recusando
    and v_desag like '22023 OS-T% tem item cancelado depois de agrupar (Serviço _): reative o item antes de desagrupar.'
    and (v_oantes ->> 'pode_desagrupar')::boolean
    and not (v_odepois ->> 'pode_desagrupar')::boolean
    and v_odepois ->> 'motivo' like 'tem item cancelado depois de agrupar (Orç %): reative o item antes de desagrupar'
    and pg_temp._recusou(r_origem, 'P0001', 'A OS-% foi agrupada: o item mora em OS-%. Mexa no item por lá.'),
    left(concat_ws(' || ', coalesce(v_antes::text, 'antes ∅'), coalesce(v_depois::text, 'depois ∅'), coalesce(v_oantes::text, 'oantes ∅'),
                   coalesce(v_odepois::text, 'odepois ∅'), r_origem, v_desag, v_g, v_go,
                   left(public.os_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin'))::text, 300)), 900));
exception when others then
  insert into _resultado values ('Q27', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q28 item 10 permissões ═════════════════════════════════════════════════════════════════════════
insert into _resultado
select 'Q28 item 10 permissões: 4 públicas só authenticated/service_role; 13 internas sem public/anon/authenticated; definer e search_path vazio',
       count(*) = 17
       and bool_and(not has_function_privilege('anon', p.oid, 'execute'))
       and bool_and(p.proacl is not null and not (p.proacl::text ~ '[{,]=X'))
       and bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
       and count(*) filter (where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
                                  and has_function_privilege('service_role', p.oid, 'execute')) = 4
       and count(*) filter (where n.nspname = 'private' and not has_function_privilege('authenticated', p.oid, 'execute')) = 13,
       string_agg(n.nspname || '.' || p.proname || '=' || coalesce(p.proacl::text, 'padrão'), ' ; ' order by p.proname)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where (n.nspname = 'public' and p.proname in ('os_item_cancelar', 'os_item_reativar', 'os_item_motivo', 'os_item_apagar_cancelado'))
    or (n.nspname = 'private' and p.proname in ('_agrupado_cancelado_depois', '_os_item_quem_pode', '_os_item_respostas_validas',
          '_os_item_fks_conhecidas', '_os_item_guardas_os', '_os_item_servico_comecou', '_itens_cancelados_vitrine',
          '_os_item_linha_coerente', '_os_item_refazer_valores', '_os_item_resumo_hash', '_os_item_cancelar_um',
          '_os_item_reativar_um', '_os_item_avisos_finais'));

-- ═══ Q29 "Dizer o motivo" ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_v0 integer;
  l public.audit_log;
  v_l jsonb;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  perform pg_temp._canc(array[v_s]);
  select max(versao) into v_v0 from public.audit_log where doc_id = v_os and action = 'versao';
  perform pg_temp._interruptor('off');
  r1 := pg_temp._p(format('select public.os_item_motivo(%L, %L)', v_s, 'Cliente comprou a bomba por conta própria'));
  r2 := pg_temp._p(format('select public.os_item_motivo(%L, %L)', v_s, 'ok'));
  r3 := pg_temp._p(format('select public.os_item_motivo(%L, %L)', gen_random_uuid(), 'Motivo qualquer'));
  r4 := pg_temp._p(format('select public.os_item_motivo(%L, %L)', v_s, 'Motivo do técnico'), 'tec');
  perform pg_temp._interruptor('on');
  select * into l from public.audit_log where record_id = v_s and action = 'update' order by changed_at desc limit 1;
  v_l := private.historico_linha(l);
  insert into _resultado values ('Q29 motivo depois: muda vitrine e retrato; histórico "Motivo" não desfazível; não versiona; desligado funciona; recusas',
    r1 ->> 'erro' is null and (r1 ->> 'mudou')::boolean and r1 ->> 'de' = 'A pedido do cliente'
    and (select motivo from public.service_order_itens_cancelados where id = v_s) = 'Cliente comprou a bomba por conta própria'
    and (select motivo from private.itens_cancelados_retrato where item_id = v_s and reativado_em is null) = 'Cliente comprou a bomba por conta própria'
    and l.pelo_banco and l.doc_id = v_os and not (v_l ->> 'desfazivel')::boolean
    and exists (select 1 from jsonb_array_elements(v_l -> 'mudancas') m where m ->> 'campo' = 'Motivo'
                  and m ->> 'depois' = 'Cliente comprou a bomba por conta própria')
    and (select max(versao) from public.audit_log where doc_id = v_os and action = 'versao') = v_v0
    and pg_temp._recusou(r2, '22023') and pg_temp._recusou(r3, '22023', 'Este item não está cancelado.')
    and pg_temp._recusou(r4, '42501'),
    left(concat_ws(' || ', r1, r2, r3, r4, v_l), 900));
exception when others then
  perform pg_temp._interruptor('on');
  insert into _resultado values ('Q29', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q30 "Excluir de vez" ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_ras text;
  v_v0 integer;
  v_ev uuid;
  r0 jsonb; r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Lançado por engano', 1, 200);
  perform pg_temp._canc(array[v_s]);
  select max(versao) into v_v0 from public.audit_log where doc_id = v_os and action = 'versao';
  v_ras := pg_temp._rastro(v_os);
  perform pg_temp._interruptor('off');
  r0 := pg_temp._p(format('select public.os_item_apagar_cancelado(%L)', v_s));
  insert into _resultado values ('Q30a excluir de vez: simular não deixa rastro', r0 ->> 'erro' is null
    and not (r0 ->> 'gravado')::boolean and (r0 ->> 'perda_real')::boolean and pg_temp._rastro(v_os) = v_ras, left(r0::text, 600));
  r1 := pg_temp._p(format('select public.os_item_apagar_cancelado(%L, false)', v_s));
  perform pg_temp._interruptor('on');
  select id into v_ev from public.audit_log where record_id = v_s and action = 'delete' and pelo_banco order by changed_at desc limit 1;
  r2 := pg_temp._p(format('select public.documento_restaurar(%L, null, array[%L]::uuid[], %L, false)', v_os, v_ev, 'teste Q30'));
  r3 := pg_temp._reat(array[v_s], '{}', true);
  insert into _resultado values ('Q30b excluir de vez (desligado): vitrine sai, retrato apagado_em, histórico delete, versão nova; desfazer não traz vivo; reativar recusa',
    pg_temp._gravou(r1)
    and not exists (select 1 from public.service_order_itens_cancelados where id = v_s)
    and exists (select 1 from private.itens_cancelados_retrato where item_id = v_s and apagado_em is not null and apagado_por = pg_temp._id('fin'))
    and v_ev is not null
    and (r1 ->> 'versao_nova')::int = v_v0 + 1
    and exists (select 1 from jsonb_array_elements(r2 -> 'nao_desfeito') n
                 where n ->> 'motivo' like 'foi cancelado e depois excluído de vez: não volta pelo desfazer%')
    and not exists (select 1 from public.service_order_services where id = v_s)
    and pg_temp._recusou(r3, '22023')
    and (select grand_total from public.service_orders where id = v_os) = 100,
    left(concat_ws(' || ', r1, r2, r3), 900));
exception when others then
  perform pg_temp._interruptor('on');
  insert into _resultado values ('Q30', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q31 reativar com cadastro que sumiu ════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_slug text := 'teste_f2_' || pg_temp._letras(6);
  r1 jsonb; r2 jsonb;
begin
  insert into public.service_systems (slug, name) values (v_slug, 'Sistema de teste F2');
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Classificado', 1, 200);
  update public.service_order_services set service_system = v_slug where id = v_s;
  r1 := pg_temp._canc(array[v_s]);
  delete from public.service_systems where slug = v_slug;
  r2 := pg_temp._reat(array[v_s]);
  insert into _resultado values ('Q31 reativar com o sistema apagado: volta sem o sistema, com aviso de classificar de novo',
    pg_temp._gravou(r1) and pg_temp._gravou(r2)
    and exists (select 1 from public.service_order_services where id = v_s and service_system is null)
    and exists (select 1 from jsonb_array_elements(r2 -> 'avisos') a
                 where a ->> 'tipo' = 'coerencia' and a ->> 'texto' like '"Classificado" voltou sem o sistema (' || v_slug || '%classifique de novo'),
    left(r2::text, 900));
exception when others then
  insert into _resultado values ('Q31', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q32 G16 serviço com comissão viva ═══════════════════════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_livre uuid;
  v_pay uuid;
  v_nome text := 'Prestador Porta ' || pg_temp._letras(6);
  v_antes text;
  v_depois text;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Pintura comissionada', 1, 300);
  v_livre := pg_temp._servico(v_os, 'Sem comissão', 1, 50);
  insert into public.payees (name, kind, active) values (v_nome, 'prestador', true) returning id into v_pay;
  insert into public.commissions (service_order_id, service_order_service_id, payee_id, amount, base_value, percentage,
                                  status, modo, base, descricao, data_servico)
  values (v_os, v_s, v_pay, 30, 300, 10, 'pending', 'percentual', 'servico', 'Pintura comissionada', current_date);
  v_antes := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_s], p_simular => true);
  r2 := pg_temp._canc(array[v_s, v_livre]);
  v_depois := pg_temp._rastro(v_os);
  r3 := pg_temp._canc(array[v_livre]);
  insert into _resultado values ('Q32 G16 serviço com comissão viva: simular e cancelar recusam antes de gravar (P0001, com o comissionado), nada muda; o sem comissão cancela',
    pg_temp._recusou(r1, 'P0001', 'O serviço "Pintura comissionada" tem comissão lançada para ' || v_nome || ': apague a comissão antes de cancelar%')
    and pg_temp._recusou(r2, 'P0001', 'O serviço "Pintura comissionada" tem comissão lançada para ' || v_nome || ': apague a comissão antes de cancelar%')
    and v_depois = v_antes
    and pg_temp._gravou(r3)
    and exists (select 1 from public.service_order_services where id = v_s)
    and (select count(*) from public.commissions where service_order_service_id = v_s and status = 'pending') = 1
    and not exists (select 1 from public.service_order_itens_cancelados where id = v_s),
    left(concat_ws(' || ', r1, r2, r3, case when v_depois = v_antes then 'rastro igual' else 'RASTRO MUDOU' end), 900));
exception when others then
  insert into _resultado values ('Q32', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q33 a 12ª FK: comissão já cancelada solta e religa ═══════════════════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_pay uuid;
  v_com uuid;
  r1 jsonb; r2 jsonb;
  v_meio uuid;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Polimento', 1, 200);
  insert into public.payees (name, kind, active) values ('Prestador Porta ' || pg_temp._letras(6), 'prestador', true) returning id into v_pay;
  insert into public.commissions (service_order_id, service_order_service_id, payee_id, amount, base_value, percentage,
                                  status, modo, base, descricao, data_servico)
  values (v_os, v_s, v_pay, 20, 200, 10, 'cancelled', 'percentual', 'servico', 'Polimento', current_date)
  returning id into v_com;
  r1 := pg_temp._canc(array[v_s]);
  select service_order_service_id into v_meio from public.commissions where id = v_com;
  r2 := pg_temp._reat(array[v_s]);
  insert into _resultado values ('Q33 a 12ª FK: a comissão cancelada perde o serviço no cancelar (SET NULL) e o reativar a religa',
    pg_temp._gravou(r1) and pg_temp._gravou(r2)
    and v_meio is null
    and (select r.dependentes -> 'religar' -> 'comissoes' from private.itens_cancelados_retrato r where r.item_id = v_s)
        = jsonb_build_array(v_com)
    and (select service_order_service_id = v_s and status = 'cancelled' from public.commissions where id = v_com),
    left(concat_ws(' || ', r1, r2), 900));
exception when others then
  insert into _resultado values ('Q33', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q34 revisão F2 (1): p_simular nulo é simular — com o interruptor desligado nada grava ════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_x uuid;
  v_ras text;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Nulo cancela?', 1, 200);
  v_x := pg_temp._servico(v_os, 'Já cancelado', 1, 50);
  perform pg_temp._canc(array[v_x]);
  perform pg_temp._interruptor('off');
  v_ras := pg_temp._rastro(v_os);
  r1 := pg_temp._p(format('select public.os_item_cancelar(%L::uuid[], null, %L::jsonb, null::boolean, null)', array[v_s], '{}'));
  r2 := pg_temp._p(format('select public.os_item_reativar(%L::uuid[], %L::jsonb, null::boolean, null)', array[v_x], '{}'));
  r3 := pg_temp._p(format('select public.os_item_apagar_cancelado(%L, null::boolean)', v_x));
  perform pg_temp._interruptor('on');
  insert into _resultado values ('Q34 revisão (1) p_simular nulo = simular nas 3 portas que gravam: desligado, nada muda',
    r1 ->> 'erro' is null and (r1 ->> 'simulacao')::boolean and not (r1 ->> 'gravado')::boolean
    and r2 ->> 'erro' is null and (r2 ->> 'simulacao')::boolean and not (r2 ->> 'gravado')::boolean
    and r3 ->> 'erro' is null and (r3 ->> 'simulacao')::boolean and not (r3 ->> 'gravado')::boolean
    and pg_temp._rastro(v_os) = v_ras,
    left(concat_ws(' || ', r1 ->> 'simulacao', r1 ->> 'gravado', r1 ->> 'frase', r2 ->> 'gravado', r2 ->> 'frase',
                   r3 ->> 'gravado', r3 ->> 'frase', case when pg_temp._rastro(v_os) = v_ras then 'rastro igual' else 'RASTRO MUDOU' end), 900));
exception when others then
  perform pg_temp._interruptor('on');
  insert into _resultado values ('Q34', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q35 revisão F2 (2): resposta nula ou de outro tipo recusa (22023), nunca reescreve calado ═══════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  v_ras text;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 200);
  update public.service_orders set discount_amount = 30 where id = v_os;
  perform public.recalc_so_totals(v_os);
  v_ras := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_s], '{"desconto": null}');
  r2 := pg_temp._canc(array[v_s], '{"imposto": null}');
  r3 := pg_temp._canc(array[v_s], '{"comissao": 5}');
  r4 := pg_temp._canc(array[v_s], '{"desconto": ["manter_valor"]}');
  insert into _resultado values ('Q35 revisão (2) {"desconto": null} / {"imposto": null} / número / lista: 22023 e o desconto fica',
    pg_temp._recusou(r1, '22023', 'A resposta desconto é manter_valor ou manter_percentual.')
    and pg_temp._recusou(r2, '22023', 'A resposta imposto é proporcional ou manter.')
    and pg_temp._recusou(r3, '22023', 'A resposta comissao é proporcional ou manter.')
    and pg_temp._recusou(r4, '22023', 'A resposta desconto é manter_valor ou manter_percentual.')
    and pg_temp._rastro(v_os) = v_ras
    and (select discount_amount from public.service_orders where id = v_os) = 30,
    left(concat_ws(' || ', r1, r2, r3, r4), 900));
exception when others then
  insert into _resultado values ('Q35', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q36 revisão F2 (3): o hash cobre a perda real — serviço que começou depois da simulação derruba o cartão ═
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  r0 jsonb; r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Começa depois', 1, 200);
  r0 := pg_temp._canc(array[v_s], '{}', true);
  update public.service_order_services set field_status = 'feito' where id = v_s;
  r1 := pg_temp._canc(array[v_s], '{}', false, r0 ->> 'hash');
  insert into _resultado values ('Q36 revisão (3) cartão sem perda; o serviço foi marcado feito depois: o hash muda e o cancelar recusa',
    r0 ->> 'erro' is null and not (r0 ->> 'perda_real')::boolean
    and pg_temp._recusou(r1, 'P0001', 'A OS-% mudou depois do pedido. Consulte de novo.')
    and exists (select 1 from public.service_order_services where id = v_s),
    left(concat_ws(' || ', r0 ->> 'hash', r0 ->> 'perda_real', r1), 900));
exception when others then
  insert into _resultado values ('Q36', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q37 revisão F2 (4): piso com o imposto em R$ em aberto — a pergunta volta com a dica; "manter" passa ════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_sinal uuid; v_saldo uuid;
  v_ras text;
  r1 jsonb; r2 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 500);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 500);
  update public.service_orders set tax_pct = null, tax_amount = 100 where id = v_os;
  perform public.recalc_so_totals(v_os);
  v_sinal := pg_temp._conta(v_os, 600, 600, 'Sinal');
  v_saldo := pg_temp._conta(v_os, 500, 0, 'Saldo');
  v_ras := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_s]);
  r2 := pg_temp._canc(array[v_s], '{"imposto": "manter"}');
  insert into _resultado values ('Q37 revisão (4) imposto em R$ sem resposta e proporcional abaixo do pago: pergunta com a dica (nada gravado); "manter" grava',
    r1 ->> 'erro' is null and not (r1 ->> 'gravado')::boolean
    and exists (select 1 from jsonb_array_elements(r1 -> 'precisa_responder') q
                 where q ->> 'chave' = 'imposto'
                   and q ->> 'dica' = 'Com "proporcional" o total (R$ 550,00) fica abaixo do que o cliente já pagou (R$ 600,00): só "manter" deixa cancelar.')
    and pg_temp._gravou(r2)
    and (select grand_total from public.service_orders where id = v_os) = 600
    and (select status from public.receivables where id = v_saldo) = 'cancelled',
    left(concat_ws(' || ', r1, r2 ->> 'gravado', r2 ->> 'frase', (select grand_total from public.service_orders where id = v_os)), 900));
exception when others then
  insert into _resultado values ('Q37', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q38 revisão F2 (8): restaurar — excluído de vez não volta pela versão; riscado que sumiu vira conflito ═══
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_x uuid; v_y uuid;
  v1 integer; v2 integer;
  ra jsonb; rb jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_x := pg_temp._servico(v_os, 'Excluído de vez', 1, 200);
  v_y := pg_temp._servico(v_os, 'Riscado que some', 1, 300);
  v1 := private.documento_versionar(v_os, 'teste Q38 v1');
  perform pg_temp._canc(array[v_x, v_y]);
  v2 := private.documento_versionar(v_os, 'teste Q38 v2');
  perform pg_temp._p(format('select public.os_item_apagar_cancelado(%L, false)', v_x));
  perform pg_temp._p(format('select public.os_item_apagar_cancelado(%L, false)', v_y));
  ra := pg_temp._p(format('select public.documento_restaurar(%L, %s, null, %L, false)', v_os, v1, 'teste Q38a'));
  rb := pg_temp._p(format('select public.documento_restaurar(%L, %s, null, %L, true)', v_os, v2, 'teste Q38b'));
  insert into _resultado values ('Q38 revisão (8) restaurar: o excluído de vez não volta vivo pela versão; o riscado da versão que sumiu vira conflito (não "Nada a mudar")',
    ra ->> 'erro' is null
    and exists (select 1 from jsonb_array_elements(ra -> 'nao_desfeito') n
                 where n ->> 'motivo' = 'foi cancelado e depois excluído de vez: não volta pela versão (inclua de novo, se precisar)')
    and not exists (select 1 from public.service_order_services where id in (v_x, v_y))
    and rb ->> 'erro' is null
    and (select count(*) from jsonb_array_elements(rb -> 'nao_desfeito') n
          where n ->> 'motivo' = 'estava cancelado nessa versão e hoje não está mais no documento: o riscado não volta por aqui') = 2,
    left(concat_ws(' || ', ra -> 'nao_desfeito', ra ->> 'frase', rb -> 'nao_desfeito', rb ->> 'frase', rb ->> 'mensagem'), 900));
exception when others then
  insert into _resultado values ('Q38', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q39 revisão F2 (8): desfazer — guarda só no evento do "Excluir de vez"; cancelado hoje não passa calado ══
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_x uuid; v_c uuid;
  v_linha jsonb;
  v_del uuid; v_ins uuid; v_upd uuid;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  -- (a) excluído de vez, de volta à mão com o mesmo id, apagado pelo caminho comum: esse delete se desfaz
  v_x := pg_temp._servico(v_os, 'Volta à mão', 1, 200);
  select to_jsonb(s) into v_linha from public.service_order_services s where s.id = v_x;
  perform pg_temp._canc(array[v_x]);
  perform pg_temp._p(format('select public.os_item_apagar_cancelado(%L, false)', v_x));
  insert into public.service_order_services select * from jsonb_populate_record(null::public.service_order_services, v_linha);
  delete from public.service_order_services where id = v_x;
  select id into v_del from public.audit_log where record_id = v_x and action = 'delete'
     and reason is distinct from 'Item cancelado excluído de vez (pela tela)' order by changed_at desc, id desc limit 1;
  r1 := pg_temp._p(format('select public.documento_restaurar(%L, null, array[%L]::uuid[], %L, false)', v_os, v_del, 'teste Q39a'));
  -- (b) cancelado hoje: o 'insert' dele não some calado; o 'update' dele não diz "removido depois"
  v_c := pg_temp._servico(v_os, 'Cancelado hoje', 1, 300);
  update public.service_order_services set quantity = 2, line_total = 600 where id = v_c;
  select id into v_ins from public.audit_log where record_id = v_c and action = 'insert' order by changed_at, id limit 1;
  select id into v_upd from public.audit_log where record_id = v_c and action = 'update' order by changed_at desc, id desc limit 1;
  perform pg_temp._canc(array[v_c]);
  r2 := pg_temp._p(format('select public.documento_restaurar(%L, null, array[%L]::uuid[], %L, true)', v_os, v_ins, 'teste Q39b'));
  r3 := pg_temp._p(format('select public.documento_restaurar(%L, null, array[%L]::uuid[], %L, true)', v_os, v_upd, 'teste Q39c'));
  insert into _resultado values ('Q39 revisão (8) desfazer: delete comum de item já excluído de vez antes se desfaz; insert/update de item cancelado hoje viram conflito com a frase',
    v_del is not null and r1 ->> 'erro' is null
    and exists (select 1 from public.service_order_services where id = v_x)
    and not exists (select 1 from jsonb_array_elements(r1 -> 'nao_desfeito') n where n ->> 'motivo' like '%excluído de vez%')
    and v_ins is not null and exists (select 1 from jsonb_array_elements(r2 -> 'nao_desfeito') n
                 where n ->> 'motivo' = 'está cancelado (riscado no documento): para tirá-lo de vez, use Excluir de vez')
    and v_upd is not null and exists (select 1 from jsonb_array_elements(r3 -> 'nao_desfeito') n
                 where n ->> 'motivo' = 'está cancelado: reative o item antes de desfazer esta mudança'),
    left(concat_ws(' || ', v_del, r1 -> 'nao_desfeito', r1 ->> 'frase', r2 -> 'nao_desfeito', r2 ->> 'frase', r3 -> 'nao_desfeito', r3 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q39', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q40 revisão F2 (9): kit — a peça volta ao serviço nos dois caminhos ═════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s1 uuid; v_p1 uuid; v_s2 uuid; v_p2 uuid; v_s3 uuid; v_p3 uuid;
  ra jsonb; rb jsonb; rc jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  -- (a) levar_pecas = true; a peça volta ANTES do serviço
  v_s1 := pg_temp._servico(v_os, 'Kit A', 1, 200);
  v_p1 := pg_temp._peca(v_os, 1, 50, v_s1);
  perform pg_temp._canc(array[v_s1], '{"levar_pecas": true}');
  perform pg_temp._reat(array[v_p1]);
  perform pg_temp._reat(array[v_s1]);
  -- (b) levar_pecas = false; a peça é cancelada depois; o serviço volta antes da peça
  v_s2 := pg_temp._servico(v_os, 'Kit B', 1, 200);
  v_p2 := pg_temp._peca(v_os, 1, 50, v_s2);
  perform pg_temp._canc(array[v_s2], '{"levar_pecas": false}');
  perform pg_temp._canc(array[v_p2]);
  perform pg_temp._reat(array[v_s2]);
  rb := pg_temp._reat(array[v_p2]);
  -- (c) como (b), mas a peça volta antes do serviço: aviso; o serviço a religa ao voltar
  v_s3 := pg_temp._servico(v_os, 'Kit C', 1, 200);
  v_p3 := pg_temp._peca(v_os, 1, 50, v_s3);
  perform pg_temp._canc(array[v_s3], '{"levar_pecas": false}');
  perform pg_temp._canc(array[v_p3]);
  rc := pg_temp._reat(array[v_p3]);
  perform pg_temp._reat(array[v_s3]);
  insert into _resultado values ('Q40 revisão (9) kit: peça reativada antes do serviço volta a ele; peça solta e cancelada depois volta ao serviço (ou avisa e volta quando ele voltar)',
    (select service_order_service_id from public.service_order_parts where id = v_p1) = v_s1
    and pg_temp._gravou(rb) and (select service_order_service_id from public.service_order_parts where id = v_p2) = v_s2
    and pg_temp._gravou(rc)
    and exists (select 1 from jsonb_array_elements(rc -> 'avisos') a
                 where a ->> 'texto' like '%voltou sem o vínculo com o serviço "Kit C", que continua cancelado: volta a ele quando o serviço for reativado')
    and (select service_order_service_id from public.service_order_parts where id = v_p3) = v_s3,
    left(concat_ws(' || ', (select service_order_service_id from public.service_order_parts where id = v_p1),
                   (select service_order_service_id from public.service_order_parts where id = v_p2), rb -> 'avisos',
                   (select service_order_service_id from public.service_order_parts where id = v_p3), rc -> 'avisos'), 900));
exception when others then
  insert into _resultado values ('Q40', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q41 revisão F2 (12): boleto vencido (ainda pagável) também barra ════════════════════════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_r uuid;
  v_ras text;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 600);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 400);
  v_r := pg_temp._conta(v_os, 1000);
  insert into public.bank_charges (receivable_id, service_order_id, client_id, provider, kind, amount, status)
  values (v_r, v_os, pg_temp._id('cliente'), 'inter', 'boleto', 1000, 'overdue');
  v_ras := pg_temp._rastro(v_os);
  r1 := pg_temp._canc(array[v_s]);
  insert into _resultado values ('Q41 revisão (12) boleto vencido na conta que mudaria: recusa e nada muda',
    pg_temp._recusou(r1, 'P0001', 'Há boleto de R$ 1.000,00 registrado no banco numa conta desta OS: cancele-o antes.')
    and pg_temp._rastro(v_os) = v_ras,
    left(r1::text, 900));
exception when others then
  insert into _resultado values ('Q41', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q42 revisão F2 (13) + rodada 2 (3): ordem das travas = a de produção (contas → OS → itens → linhas) ═══
-- A trava de cada item com try e as linhas com NOWAIT, depois da OS: a porta nunca espera uma linha segurando a OS
-- (sem ciclo com a edição direta, o os_item_alterar e o documento_restaurar, que travam contas/OS antes das linhas).
insert into _resultado
select 'Q42 rodada 2 (3) ordem das travas: contas → OS → itens (try) → linhas (NOWAIT), no cancelar e no reativar; nenhuma trava de item bloqueante antes das contas',
       position('perform 1 from public.receivables r' in c) > 0
       and position('perform 1 from public.receivables r' in c) < position('for no key update' in c)
       and position('for no key update' in c) < position('pg_try_advisory_xact_lock' in c)
       and position('pg_try_advisory_xact_lock' in c) < position('order by s.id for update nowait' in c)
       and position('order by s.id for update nowait' in c) < position('order by p.id for update nowait' in c)
       and position('_item_cancelado_trava' in left(c, position('perform 1 from public.receivables r' in c))) = 0
       and position('perform 1 from public.receivables r' in r) > 0
       and position('perform 1 from public.receivables r' in r) < position('for no key update' in r)
       and position('for no key update' in r) < position('pg_try_advisory_xact_lock' in r)
       and position('pg_try_advisory_xact_lock' in r) < position('order by p.id for update nowait' in r)
       and position('_item_cancelado_trava' in left(r, position('perform 1 from public.receivables r' in r))) = 0
       and position('when lock_not_available then' in c) > 0 and position('when lock_not_available then' in r) > 0,
       'posições conferidas no corpo de os_item_cancelar e os_item_reativar'
  from (select pg_get_functiondef('public.os_item_cancelar(uuid[],text,jsonb,boolean,text,text,uuid)'::regprocedure) as c,
               pg_get_functiondef('public.os_item_reativar(uuid[],jsonb,boolean,text,text,uuid)'::regprocedure) as r) t;

-- ═══ Q43 revisão F2 (14): motivo e ator da porta não passam para outra escrita da mesma transação ════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_x uuid;
  v_ev record;
  r1 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_s := pg_temp._servico(v_os, 'Cancelado pela porta', 1, 200);
  v_x := pg_temp._servico(v_os, 'Apagado depois', 1, 50);
  r1 := pg_temp._canc(array[v_s]);
  delete from public.service_order_services where id = v_x;
  select l.action, l.reason, l.ator_id into v_ev from public.audit_log l
   where l.record_id = v_x and l.action = 'delete' order by l.changed_at desc, l.id desc limit 1;
  insert into _resultado values ('Q43 revisão (14) apagar outro item depois do cancelar (mesma transação): "delete" sem o motivo nem o ator da porta',
    pg_temp._gravou(r1) and v_ev.action = 'delete'
    and coalesce(v_ev.reason, '') not like 'Item cancelado%'
    and v_ev.ator_id is distinct from pg_temp._id('fin')
    and current_setting('marineflow.historico_motivo', true) is not distinct from ''
    and current_setting('marineflow.historico_ator', true) is not distinct from '',
    left(concat_ws(' || ', v_ev.action, v_ev.reason, v_ev.ator_id), 900));
exception when others then
  insert into _resultado values ('Q43', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q44 rodada 2 (1): OS que junta outras — cancelar recusa antes de gravar; o que já está cancelado reativa ═══
do $$
declare
  v_a uuid := pg_temp._os(); v_b uuid := pg_temp._os();
  v_g uuid; v_sb uuid; v_sc uuid;
  v_ras text; v_ras2 text;
  r jsonb; r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_a, 'A1', 1, 600);
  perform pg_temp._servico(v_a, 'A2', 1, 400);
  perform pg_temp._servico(v_b, 'B1', 1, 500);
  perform pg_temp._servico(v_b, 'B2', 1, 100);
  perform pg_temp._conta(v_a, 600, 600, 'Sinal A');
  perform pg_temp._conta(v_a, 400, 300, 'Saldo A');
  r := public._agrupar_os_montar(array[v_a, v_b], null, 'OS-T' || upper(pg_temp._letras(6)), pg_temp._id('admin'), null);
  v_g := (r ->> 'service_order_id')::uuid;
  select id into v_sb from public.service_order_services where service_order_id = v_g and name_snapshot = 'B1';
  select id into v_sc from public.service_order_services where service_order_id = v_g and name_snapshot = 'B2';
  v_ras := pg_temp._rastro(v_g);
  r1 := pg_temp._canc(array[v_sb], '{}', true);
  r2 := pg_temp._canc(array[v_sb]);
  v_ras2 := pg_temp._rastro(v_g);
  -- o que já está cancelado na agrupada (de antes desta regra) segue reativável
  perform pg_temp._cancelar_agora(v_sc);
  r3 := pg_temp._reat(array[v_sc]);
  insert into _resultado values ('Q44 rodadas 2 e 4 (1) OS que junta outras com conta movida, sem impedimento: simular e cancelar recusam antes de gravar (P0001, a frase da rodada 4), nada muda; o já cancelado reativa',
    v_g is not null and public._os_impedimento_para_desagrupar(v_g) is null
    and pg_temp._recusou(r1, 'P0001', 'A OS-T% junta outras OS e as contas delas foram reunidas aqui: cancelar item não está disponível nesta OS. Para tirar o item, desagrupe antes (se ainda der) ou dê desconto na linha.')
    and pg_temp._recusou(r2, 'P0001', 'A OS-T% junta outras OS e as contas delas foram reunidas aqui: cancelar item não está disponível nesta OS. Para tirar o item, desagrupe antes (se ainda der) ou dê desconto na linha.')
    and v_ras2 = v_ras
    and pg_temp._gravou(r3) and exists (select 1 from public.service_order_services where id = v_sc),
    left(concat_ws(' || ', r1, r2 ->> 'frase', r3 ->> 'gravado', r3 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q44', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q45 rodada 2 (2): subtotal passa por zero — o reativar devolve desconto fixo, imposto em R$ e comissão ═══
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid;
  r1 jsonb; r2 jsonb;
  v_depois record;
begin
  perform pg_temp._servico(v_os, 'Garantia', 1, 0);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 1000);
  update public.service_orders set discount_amount = 200, tax_pct = null, tax_amount = 50, commission_rate = 10 where id = v_os;
  perform public.recalc_so_totals(v_os);
  update public.service_orders set commission_amount = round(grand_total * 10 / 100, 2) where id = v_os;
  r1 := pg_temp._canc(array[v_s], '{"desconto": "manter_percentual", "imposto": "proporcional"}');
  r2 := pg_temp._reat(array[v_s]);
  select grand_total, discount_amount, tax_amount, commission_amount into v_depois from public.service_orders where id = v_os;
  insert into _resultado values ('Q45 rodada 2 (2) cancelar até o subtotal zerar e reativar: total 850, desconto 200, imposto 50 e comissão 85 de volta, no resumo',
    pg_temp._gravou(r1) and (r1 ->> 'total_depois')::numeric = 0
    and pg_temp._gravou(r2)
    and v_depois.grand_total = 850 and v_depois.discount_amount = 200 and v_depois.tax_amount = 50
    and v_depois.commission_amount = 85
    and (r2 #>> '{desconto,de}')::numeric = 0 and (r2 #>> '{desconto,para}')::numeric = 200
    and (r2 #>> '{imposto,para}')::numeric = 50 and (r2 #>> '{comissao,para}')::numeric = 85,
    left(concat_ws(' || ', to_jsonb(v_depois), r2 -> 'desconto', r2 -> 'imposto', r2 -> 'comissao', r2 -> 'precisa_responder', r2 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q45', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q46 rodada 2 (5): restaurar sem diferença com o que não volta — a mensagem diz o que fica, não "Nada a mudar" ═══
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_y uuid;
  v2 integer; v3 integer;
  rb jsonb; rc jsonb; rd jsonb;
  v_frase text := 'O documento fica como está — Serviço "Riscado que some": estava cancelado nessa versão e hoje não está mais no documento: o riscado não volta por aqui.';
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  v_y := pg_temp._servico(v_os, 'Riscado que some', 1, 300);
  perform pg_temp._canc(array[v_y]);
  v2 := private.documento_versionar(v_os, 'teste Q46 v2');
  perform pg_temp._p(format('select public.os_item_apagar_cancelado(%L, false)', v_y));
  v3 := private.documento_versionar(v_os, 'teste Q46 v3');
  rb := pg_temp._p(format('select public.documento_restaurar(%L, %s, null, %L, true)', v_os, v2, 'teste Q46b'));
  rc := pg_temp._p(format('select public.documento_restaurar(%L, %s, null, %L, false)', v_os, v2, 'teste Q46c'));
  rd := pg_temp._p(format('select public.documento_restaurar(%L, %s, null, %L, true)', v_os, v3, 'teste Q46d'));
  insert into _resultado values ('Q46 rodada 2 (5) restaurar sem diferença com riscado que não volta: simulando e gravando, a mensagem traz a frase (não "Nada a mudar"); sem conflito segue "Nada a mudar"',
    rb ->> 'erro' is null and (rb #>> '{o_que_muda,sem_diferenca}')::boolean and rb ->> 'mensagem' = v_frase
    and rc ->> 'erro' is null and not (rc ->> 'restaurado')::boolean and rc ->> 'mensagem' = v_frase
    and rd ->> 'erro' is null and rd ->> 'mensagem' = 'Nada a mudar: o documento já está assim.',
    left(concat_ws(' || ', rb ->> 'mensagem', rb ->> 'frase', rc ->> 'mensagem', rc ->> 'frase', rd ->> 'mensagem', rd ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q46', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q47 rodada 2 (6): kit — o retrato do serviço só vale se ele estava cancelado quando a peça foi cancelada ═══
-- (na vida real cada passo é uma transação; aqui as horas do retrato do serviço são recuadas para o passado)
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_p uuid; v_s2 uuid; v_p2 uuid;
  v_religou uuid; v_religou2 uuid;
  r1 jsonb; r2 jsonb; r3 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 100);
  -- (a) o serviço foi cancelado e reativado ANTES; o usuário desligou a peça; a peça é cancelada e reativada: fica solta
  v_s := pg_temp._servico(v_os, 'Kit D', 1, 200);
  v_p := pg_temp._peca(v_os, 1, 50, v_s);
  perform pg_temp._canc(array[v_s], '{"levar_pecas": false}');
  perform pg_temp._reat(array[v_s]);
  select service_order_service_id into v_religou from public.service_order_parts where id = v_p;
  update private.itens_cancelados_retrato
     set cancelado_em = cancelado_em - interval '2 hours', reativado_em = reativado_em - interval '1 hour'
   where item_id = v_s;
  update public.service_order_parts set service_order_service_id = null where id = v_p;
  perform pg_temp._canc(array[v_p]);
  r1 := pg_temp._reat(array[v_p]);
  -- (b) como (a), mas o serviço é cancelado de novo (kit vazio) antes da peça: sem a promessa de "volta a ele"
  v_s2 := pg_temp._servico(v_os, 'Kit E', 1, 200);
  v_p2 := pg_temp._peca(v_os, 1, 50, v_s2);
  perform pg_temp._canc(array[v_s2], '{"levar_pecas": false}');
  perform pg_temp._reat(array[v_s2]);
  select service_order_service_id into v_religou2 from public.service_order_parts where id = v_p2;
  update private.itens_cancelados_retrato
     set cancelado_em = cancelado_em - interval '2 hours', reativado_em = reativado_em - interval '1 hour'
   where item_id = v_s2;
  update public.service_order_parts set service_order_service_id = null where id = v_p2;
  r2 := pg_temp._canc(array[v_s2]);
  perform pg_temp._canc(array[v_p2]);
  r3 := pg_temp._reat(array[v_p2]);
  insert into _resultado values ('Q47 rodada 2 (6) kit: peça desligada depois de o serviço voltar não é religada calada; nem recebe a promessa de "volta a ele"',
    v_religou = v_s and v_religou2 = v_s2
    and pg_temp._gravou(r1) and (select service_order_service_id from public.service_order_parts where id = v_p) is null
    and not exists (select 1 from jsonb_array_elements(r1 -> 'avisos') a where a ->> 'texto' like '%voltou sem o vínculo%')
    and pg_temp._gravou(r2) and pg_temp._gravou(r3)
    and (select service_order_service_id from public.service_order_parts where id = v_p2) is null
    and not exists (select 1 from jsonb_array_elements(r3 -> 'avisos') a where a ->> 'texto' like '%voltou sem o vínculo%'),
    left(concat_ws(' || ', v_religou, v_religou2, (select service_order_service_id from public.service_order_parts where id = v_p),
                   r1 -> 'avisos', r2 ->> 'frase', (select service_order_service_id from public.service_order_parts where id = v_p2),
                   r3 -> 'avisos', r3 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q47', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q48 rodada 2 (7): dica do piso com taxa do cartão repassada — o total com "manter" é calculado, não estimado ═══
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_g numeric;
  r1 jsonb; r2 jsonb;
begin
  perform pg_temp._servico(v_os, 'Fica', 1, 500);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 500);
  update public.service_orders set tax_pct = null, tax_amount = 100, card_fee_passthrough_enabled = true, card_installments = 1
   where id = v_os;
  perform public.recalc_so_totals(v_os);
  select grand_total into v_g from public.service_orders where id = v_os;
  perform pg_temp._conta(v_os, 615, 615, 'Sinal');
  perform pg_temp._conta(v_os, v_g - 615, 0, 'Saldo');
  r1 := pg_temp._canc(array[v_s], '{}', true);
  r2 := pg_temp._canc(array[v_s], '{"imposto": "manter"}', true);
  insert into _resultado values ('Q48 rodada 2 (7) imposto em R$ com taxa do cartão repassada: sem resposta, a pergunta volta com a dica (não recusa); "manter" passa no piso',
    v_g > 1100
    and r1 ->> 'erro' is null
    and exists (select 1 from jsonb_array_elements(r1 -> 'precisa_responder') q
                 where q ->> 'chave' = 'imposto' and q ->> 'dica' like 'Com "proporcional" o total (R$ %) fica abaixo do que o cliente já pagou (R$ 615,00): só "manter" deixa cancelar.')
    and r2 ->> 'erro' is null and (r2 ->> 'total_depois')::numeric >= 614.99,
    left(concat_ws(' || ', v_g, r1 ->> 'erro', r1 ->> 'frase', r1 -> 'precisa_responder', r2 ->> 'erro', r2 ->> 'total_depois'), 900));
exception when others then
  insert into _resultado values ('Q48', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q49 rodada 4 (A): agrupada com conta movida recusa cancelar item sempre; sem conta movida, a F1 ═══════════
create function pg_temp._agrupada(p_conta boolean) returns uuid language plpgsql as $$
declare
  v_a uuid := pg_temp._os(); v_b uuid := pg_temp._os(); r jsonb;
begin
  perform pg_temp._servico(v_a, 'A1', 1, 600);
  perform pg_temp._servico(v_b, 'B1', 1, 500);
  perform pg_temp._servico(v_b, 'B2', 1, 100);
  if p_conta then
    perform pg_temp._conta(v_a, 600, 600, 'Sinal A');
  end if;
  r := public._agrupar_os_montar(array[v_a, v_b], null, 'OS-T' || upper(pg_temp._letras(6)), pg_temp._id('admin'), null);
  return (r ->> 'service_order_id')::uuid;
end $$;
create function pg_temp._linha(p_os uuid, p_nome text) returns uuid language sql stable as $$
  select id from public.service_order_services where service_order_id = p_os and name_snapshot = p_nome
$$;

do $$
declare
  c_frase constant text := 'A OS-T% junta outras OS e as contas delas foram reunidas aqui: cancelar item não está disponível nesta OS. Para tirar o item, desagrupe antes (se ainda der) ou dê desconto na linha.';
  v_g4 uuid; v_g5 uuid; v_g6 uuid; v_g7 uuid;
  v_imp4 text; v_imp5 text; v_imp6a text; v_imp6b text;
  v_ras4 text; v_ras4b text; v_ras6 text; v_ras6b text;
  r4s jsonb; r4 jsonb; r5 jsonb; r6a jsonb; r6b jsonb; r7 jsonb; r7b jsonb;
  v_c uuid; v_desag6 text; v_pend6 jsonb;
  v_b7 uuid; v_semconta boolean;
  v_desag7a text; v_pend7a jsonb; v_desag7b text; v_pend7b jsonb;
begin
  -- S4 assinada (impedimento para desagrupar) com conta movida: simular e cancelar recusam, nada muda
  v_g4 := pg_temp._agrupada(true);
  update public.service_orders set signed_at = now() where id = v_g4;
  v_imp4 := public._os_impedimento_para_desagrupar(v_g4);
  v_ras4 := pg_temp._rastro(v_g4);
  r4s := pg_temp._canc(array[pg_temp._linha(v_g4, 'B1')], '{}', true);
  r4 := pg_temp._canc(array[pg_temp._linha(v_g4, 'B1')]);
  v_ras4b := pg_temp._rastro(v_g4);
  -- S5 em andamento com conta movida: recusa
  v_g5 := pg_temp._agrupada(true);
  update public.service_orders set status = 'in_progress' where id = v_g5;
  v_imp5 := public._os_impedimento_para_desagrupar(v_g5);
  r5 := pg_temp._canc(array[pg_temp._linha(v_g5, 'B1')]);
  -- S6 conta lançada na agrupada depois de agrupar (impedimento passageiro): recusa; a conta sai (o impedimento some)
  -- e o segundo cancelar recusa igual; o desagrupar segue possível (sem o beco "não desagrupa e não cancela")
  v_g6 := pg_temp._agrupada(true);
  v_c := pg_temp._conta(v_g6, 50, 0, 'Extra');
  v_imp6a := public._os_impedimento_para_desagrupar(v_g6);
  r6a := pg_temp._canc(array[pg_temp._linha(v_g6, 'B1')]);
  update public.receivables set status = 'cancelled' where id = v_c;
  v_ras6 := pg_temp._rastro(v_g6);
  v_imp6b := public._os_impedimento_para_desagrupar(v_g6);
  r6b := pg_temp._canc(array[pg_temp._linha(v_g6, 'B2')]);
  v_ras6b := pg_temp._rastro(v_g6);
  v_desag6 := pg_temp._erro_sql_desfeito(format('select public._desagrupar_os_desfazer(%L, %L)', v_g6, pg_temp._id('admin')));
  select x into v_pend6 from jsonb_array_elements(public.os_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin')) -> 'agrupados_ativos') x
   where x ->> 'id' = v_g6::text;
  -- S7 agrupamento sem conta nem saldo do agrupar: segue a F1 — cancelar grava; o desagrupar recusa enquanto houver item
  -- cancelado depois de agrupar; reativar desfaz a recusa
  v_g7 := pg_temp._agrupada(false);
  v_semconta := not exists (select 1 from public.orcamento_agrupamentos g where g.agrupado_id = v_g7 and g.desfeito_em is null
                              and (g.saldo_criado_id is not null
                                   or exists (select 1 from public.os_agrupamento_movidos mv where mv.agrupamento_id = g.id and mv.tabela = 'receivables')));
  v_b7 := pg_temp._linha(v_g7, 'B1');
  r7 := pg_temp._canc(array[v_b7]);
  -- (na vida real o cancelar vem DEPOIS de agrupar, em outra transação: o agrupar vai um minuto para trás)
  update public.orcamento_agrupamentos set criado_em = criado_em - interval '1 minute' where agrupado_id = v_g7 and desfeito_em is null;
  v_desag7a := pg_temp._erro_sql_desfeito(format('select public._desagrupar_os_desfazer(%L, %L)', v_g7, pg_temp._id('admin')));
  select x into v_pend7a from jsonb_array_elements(public.os_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin')) -> 'agrupados_ativos') x
   where x ->> 'id' = v_g7::text;
  r7b := pg_temp._reat(array[v_b7]);
  v_desag7b := pg_temp._erro_sql_desfeito(format('select public._desagrupar_os_desfazer(%L, %L)', v_g7, pg_temp._id('admin')));
  select x into v_pend7b from jsonb_array_elements(public.os_para_agrupar(pg_temp._id('barco'), null, pg_temp._id('admin')) -> 'agrupados_ativos') x
   where x ->> 'id' = v_g7::text;
  insert into _resultado values ('Q49 rodada 4 (A) agrupada com conta movida recusa cancelar item sempre (assinada, em andamento, conta lançada depois, segundo cancelar com o impedimento já fora) e segue desagrupável; sem conta movida, a F1 (cancela; desagrupar recusa até reativar)',
    v_imp4 like '%já foi assinada%' and pg_temp._recusou(r4s, 'P0001', c_frase) and pg_temp._recusou(r4, 'P0001', c_frase)
    and v_ras4b = v_ras4
    and v_imp5 like '%já começou a ser executada%' and pg_temp._recusou(r5, 'P0001', c_frase)
    and v_imp6a like '%ganhou conta a receber depois de agrupar%' and pg_temp._recusou(r6a, 'P0001', c_frase)
    and v_imp6b is null and pg_temp._recusou(r6b, 'P0001', c_frase) and v_ras6b = v_ras6
    and v_desag6 = 'passou' and v_pend6 ->> 'desagrupar_pendente' is null and (v_pend6 ->> 'pode_desagrupar')::boolean
    and v_semconta and pg_temp._gravou(r7)
    and v_desag7a like '22023 OS-T% tem item cancelado depois de agrupar (B1): reative o item antes de desagrupar.'
    and v_pend7a ->> 'desagrupar_pendente' like 'OS-T% tem item cancelado depois de agrupar (B1): reative o item antes de desagrupar.'
    and pg_temp._gravou(r7b) and v_desag7b = 'passou' and v_pend7b ->> 'desagrupar_pendente' is null,
    left(concat_ws(' || ', v_imp4, r4s ->> 'frase', r4 ->> 'frase', v_ras4 = v_ras4b, v_imp5, r5 ->> 'frase', v_imp6a, r6a ->> 'frase',
                   v_imp6b, r6b ->> 'frase', v_ras6 = v_ras6b, v_desag6, v_pend6, v_semconta, r7 ->> 'frase', v_desag7a,
                   v_pend7a ->> 'desagrupar_pendente', r7b ->> 'frase', v_desag7b, v_pend7b ->> 'desagrupar_pendente'), 1500));
exception when others then
  insert into _resultado values ('Q49', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q50 rodada 3 (1): a base do reativar é o cancelar que LEVOU o subtotal a zero, não o do item que volta ═══
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_x uuid; v_y uuid;
  r1 jsonb; r2 jsonb; r3 jsonb;
  v_depois record;
begin
  perform pg_temp._servico(v_os, 'Garantia', 1, 0);
  v_x := pg_temp._servico(v_os, 'X', 1, 1000);
  v_y := pg_temp._servico(v_os, 'Y', 1, 500);
  update public.service_orders set tax_pct = null, tax_amount = 150 where id = v_os;
  perform public.recalc_so_totals(v_os);
  r1 := pg_temp._canc(array[v_x], '{"imposto": "proporcional"}');
  update public.service_orders set tax_amount = 0 where id = v_os;   -- o cliente ficou isento: o usuário zera o imposto
  perform public.recalc_so_totals(v_os);
  r2 := pg_temp._canc(array[v_y]);
  r3 := pg_temp._reat(array[v_x]);
  select grand_total, tax_amount into v_depois from public.service_orders where id = v_os;
  insert into _resultado values ('Q50 rodada 3 (1) imposto zerado à mão entre dois cancelar: reativar o item antigo não traz o imposto de volta (total 1.000, imposto 0)',
    pg_temp._gravou(r1) and pg_temp._gravou(r2) and pg_temp._gravou(r3)
    and jsonb_array_length(r3 -> 'precisa_responder') = 0
    and v_depois.grand_total = 1000 and v_depois.tax_amount = 0,
    left(concat_ws(' || ', to_jsonb(v_depois), r3 -> 'imposto', r3 -> 'precisa_responder', r3 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q50', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q51 rodada 3 (2): o zero que o usuário gravou depois do cancelar não é reescrito calado ═══════════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_x uuid;
  r1 jsonb; r2 jsonb;
  v_depois record;
begin
  perform pg_temp._servico(v_os, 'Garantia', 1, 0);
  v_x := pg_temp._servico(v_os, 'X', 1, 1000);
  update public.service_orders set tax_pct = null, tax_amount = 100, commission_rate = null where id = v_os;
  perform public.recalc_so_totals(v_os);
  update public.service_orders set commission_amount = 70 where id = v_os;   -- comissão digitada
  r1 := pg_temp._canc(array[v_x], '{"imposto": "manter", "comissao": "manter"}');
  update public.service_orders set tax_amount = 0, commission_amount = 0 where id = v_os;   -- o usuário tira os dois depois
  perform public.recalc_so_totals(v_os);
  r2 := pg_temp._reat(array[v_x]);
  select grand_total, tax_amount, commission_amount into v_depois from public.service_orders where id = v_os;
  insert into _resultado values ('Q51 rodada 3 (2) imposto e comissão zerados à mão depois do cancelar: o reativar mantém o zero (não regrava 100 e 70 calado)',
    pg_temp._gravou(r1) and (r1 ->> 'total_depois')::numeric = 100
    and pg_temp._gravou(r2)
    and v_depois.grand_total = 1000 and v_depois.tax_amount = 0 and v_depois.commission_amount = 0,
    left(concat_ws(' || ', r1 ->> 'frase', to_jsonb(v_depois), r2 -> 'imposto', r2 -> 'comissao', r2 -> 'precisa_responder', r2 ->> 'frase'), 900));
exception when others then
  insert into _resultado values ('Q51', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q52 rodada 3 (4): kit — a promessa "volta a ele" vale pelo cancelamento vigente do serviço ═══════════
do $$
declare
  v_os uuid := pg_temp._os('approved');
  v_s uuid; v_p uuid;
  r5 jsonb; r6 jsonb;
begin
  v_s := pg_temp._servico(v_os, 'S', 1, 300);
  perform pg_temp._servico(v_os, 'X', 1, 500);
  v_p := pg_temp._peca(v_os, 1, 100, v_s);
  perform pg_temp._canc(array[v_s], '{"levar_pecas": false}');
  perform pg_temp._canc(array[v_p]);
  perform pg_temp._reat(array[v_s]);
  perform pg_temp._canc(array[v_s]);
  r5 := pg_temp._reat(array[v_p]);
  r6 := pg_temp._reat(array[v_s]);
  insert into _resultado values ('Q52 rodada 3 (4) kit: S cancelado de novo depois de voltar; a peça avisa "volta a ele" e volta mesmo quando S é reativado',
    pg_temp._gravou(r5)
    and exists (select 1 from jsonb_array_elements(r5 -> 'avisos') a
                 where a ->> 'texto' like '%voltou sem o vínculo com o serviço "S", que continua cancelado: volta a ele quando o serviço for reativado')
    and pg_temp._gravou(r6)
    and (select service_order_service_id from public.service_order_parts where id = v_p) = v_s,
    left(concat_ws(' || ', r5 -> 'avisos', r6 ->> 'frase', (select service_order_service_id from public.service_order_parts where id = v_p)), 900));
exception when others then
  insert into _resultado values ('Q52', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q53 rodada 4 (C): a base do reativar é o mais novo cancelar que LEVOU o subtotal de > 0 a 0 — não o cancelar ═══
-- de uma linha de R$ 0 feito depois (com o subtotal já em zero), nem com ela reativada junto ou excluída de vez
-- OS da prova osd2: Garantia 1 (R$ 0), Garantia 2 (R$ 0), X (R$ 1.000), desconto fixo 100, imposto 90 em R$, comissão
-- digitada 77 (total 990); cancela X (proporcional em tudo: zera) e, em outra transação, a Garantia 1
create function pg_temp._os_garantias() returns uuid[] language plpgsql as $$
declare
  v_os uuid := pg_temp._os('approved'); v_x uuid; v_g1 uuid;
begin
  v_g1 := pg_temp._servico(v_os, 'Garantia 1', 1, 0);
  perform pg_temp._servico(v_os, 'Garantia 2', 1, 0);
  v_x := pg_temp._servico(v_os, 'X', 1, 1000);
  update public.service_orders set discount_amount = 100, tax_pct = null, tax_amount = 90 where id = v_os;
  perform public.recalc_so_totals(v_os);
  update public.service_orders set commission_rate = null, commission_amount = 77 where id = v_os;
  perform pg_temp._canc(array[v_x], '{"desconto": "manter_percentual", "imposto": "proporcional", "comissao": "proporcional"}');
  perform pg_temp._canc(array[v_g1]);
  -- (na vida real o cancelar da Garantia 1 vem depois, em outra transação: o retrato dela vai um minuto à frente)
  update private.itens_cancelados_retrato set cancelado_em = cancelado_em + interval '1 minute' where item_id = v_g1;
  return array[v_os, v_x, v_g1];
end $$;
create function pg_temp._valores(p_os uuid) returns text language sql stable as $$
  select concat_ws('/', grand_total, discount_amount, tax_amount, commission_amount) from public.service_orders where id = p_os
$$;

do $$
declare
  a uuid[]; b uuid[]; c uuid[];
  v_os uuid; v_s uuid; v_g uuid;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb; r5 jsonb; r6 jsonb; r7 jsonb;
  v_zerado text; v_a text; v_b text; v_c text; v_z text;
begin
  -- (1) osd2: reativa só X
  a := pg_temp._os_garantias();
  v_zerado := pg_temp._valores(a[1]);
  r1 := pg_temp._reat(array[a[2]], '{}', true);
  r2 := pg_temp._reat(array[a[2]], '{"desconto": "manter_valor", "imposto": "manter", "comissao": "manter"}');
  v_a := pg_temp._valores(a[1]);
  -- (2) reativa X e a Garantia 1 juntas
  b := pg_temp._os_garantias();
  r3 := pg_temp._reat(array[b[2], b[3]], '{}', true);
  r4 := pg_temp._reat(array[b[2], b[3]], '{"desconto": "manter_valor", "imposto": "manter", "comissao": "manter"}');
  v_b := pg_temp._valores(b[1]);
  -- (3) a Garantia 1 é excluída de vez; depois reativa X
  c := pg_temp._os_garantias();
  r5 := pg_temp._p(format('select public.os_item_apagar_cancelado(%L, false)', c[3]));
  r6 := pg_temp._reat(array[c[2]], '{"desconto": "manter_valor", "imposto": "manter", "comissao": "manter"}');
  v_c := pg_temp._valores(c[1]);
  -- (4) z2: Garantia (R$ 0), Brinde (R$ 0), Sai (R$ 1.000), desconto 200, imposto R$ 50, comissão 10% (85); cancela Sai
  -- (desconto manter_percentual, imposto proporcional: zera), depois a Garantia; reativa só Sai, sem resposta
  v_os := pg_temp._os('approved');
  v_g := pg_temp._servico(v_os, 'Garantia', 1, 0);
  perform pg_temp._servico(v_os, 'Brinde', 1, 0);
  v_s := pg_temp._servico(v_os, 'Sai', 1, 1000);
  update public.service_orders set discount_amount = 200, tax_pct = null, tax_amount = 50, commission_rate = 10 where id = v_os;
  perform public.recalc_so_totals(v_os);
  update public.service_orders set commission_amount = round(grand_total * 10 / 100, 2) where id = v_os;
  perform pg_temp._canc(array[v_s], '{"desconto": "manter_percentual", "imposto": "proporcional"}');
  update private.itens_cancelados_retrato set cancelado_em = cancelado_em - interval '1 minute' where item_id = v_s;
  perform pg_temp._canc(array[v_g]);
  r7 := pg_temp._reat(array[v_s]);
  v_z := pg_temp._valores(v_os);
  insert into _resultado values ('Q53 rodada 4 (C) linha de R$ 0 cancelada depois do cancelar que zerou: reativar acha o cancelar que zerou (990/100/90/77 só X, junto com a Garantia e com ela excluída de vez; 850/200/50/85 no z2)',
    v_zerado = '0.00/0.00/0.00/0.00'
    and r1 ->> 'erro' is null and (r1 #>> '{desconto,para}')::numeric = 100 and (r1 #>> '{imposto,para}')::numeric = 90
    and (r1 #>> '{comissao,para}')::numeric = 77
    and pg_temp._gravou(r2) and v_a = '990.00/100.00/90.00/77.00'
    and r3 ->> 'erro' is null and (r3 ->> 'total_depois')::numeric = 990
    and pg_temp._gravou(r4) and v_b = '990.00/100.00/90.00/77.00'
    and pg_temp._gravou(r5) and pg_temp._gravou(r6) and v_c = '990.00/100.00/90.00/77.00'
    and pg_temp._gravou(r7) and jsonb_array_length(r7 -> 'precisa_responder') = 0 and v_z = '850.00/200.00/50.00/85.00',
    left(concat_ws(' || ', v_zerado, r1 -> 'desconto', r1 -> 'imposto', r1 -> 'comissao', v_a, r3 ->> 'total_depois', r3 ->> 'frase',
                   v_b, r5 ->> 'frase', r6 ->> 'frase', v_c, r7 -> 'precisa_responder', r7 ->> 'frase', v_z), 1500));
exception when others then
  insert into _resultado values ('Q53', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

-- ═══ Q54 rodada 5: o cancelar que zerou, excluído de vez, segue sendo a base do reativar de outro item ═══
-- Garantia R$ 0, A 600, B 400; desconto 100, imposto R$ 50, comissão digitada 77. Cancela B (1000 -> 600, proporcional),
-- depois A (600 -> 0). (p_apagar) A é excluída de vez. Reativa B simulando, sem resposta: tem de perguntar as 3.
create function pg_temp._q54(p_apagar boolean) returns text language plpgsql as $$
declare
  v_os uuid := pg_temp._os('approved'); v_a uuid; v_b uuid;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
begin
  perform pg_temp._servico(v_os, 'Garantia', 1, 0);
  v_a := pg_temp._servico(v_os, 'A', 1, 600);
  v_b := pg_temp._servico(v_os, 'B', 1, 400);
  update public.service_orders set discount_amount = 100, tax_pct = null, tax_amount = 50 where id = v_os;
  perform public.recalc_so_totals(v_os);
  update public.service_orders set commission_rate = null, commission_amount = 77 where id = v_os;
  r1 := pg_temp._canc(array[v_b], '{"desconto": "manter_percentual", "imposto": "proporcional", "comissao": "proporcional"}');
  update private.itens_cancelados_retrato set cancelado_em = cancelado_em - interval '2 minute' where item_id = v_b;
  r2 := pg_temp._canc(array[v_a], '{"desconto": "manter_percentual", "imposto": "proporcional", "comissao": "proporcional"}');
  update private.itens_cancelados_retrato set cancelado_em = cancelado_em - interval '1 minute' where item_id = v_a;
  if not (pg_temp._gravou(r1) and pg_temp._gravou(r2)) then return 'cancelar falhou: ' || r1::text || ' ' || r2::text; end if;
  if p_apagar then
    r3 := pg_temp._p(format('select public.os_item_apagar_cancelado(%L, false)', v_a));
    if not pg_temp._gravou(r3) then return 'apagar falhou: ' || coalesce(r3::text, ''); end if;
  end if;
  r4 := pg_temp._reat(array[v_b], '{}', true);
  return coalesce((select string_agg((p ->> 'chave') || ':' || (p -> 'opcoes' -> 0 ->> 'valor_em_reais') || '/'
                                     || (p -> 'opcoes' -> 1 ->> 'valor_em_reais'), ' ' order by p ->> 'chave')
                     from jsonb_array_elements(coalesce(r4 -> 'precisa_responder', '[]')) p), 'sem perguntas: ' || r4::text);
end $$;

do $$
declare
  v_sem text; v_com text;
begin
  v_sem := pg_temp._q54(false);
  v_com := pg_temp._q54(true);
  insert into _resultado values ('Q54 rodada 5 cancelar que zerou excluído de vez: reativar de outro item pergunta igual (desconto 60/40, imposto 20/30, comissão 30,80/46,20)',
    v_sem = 'comissao:30.80/46.20 desconto:60.00/40.00 imposto:20.00/30.00' and v_com = v_sem,
    'sem excluir: ' || v_sem || ' | excluído: ' || v_com);
exception when others then
  insert into _resultado values ('Q54', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end $$;

select teste, ok is true as ok, detalhe from _resultado order by teste;
rollback;

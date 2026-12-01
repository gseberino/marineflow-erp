-- Tirar/editar item pelo assistente respeita o piso do já pago ANTES de gravar (item cancelado, conserto "piso";
-- desenho final-piso.json, 27/11/2026).
--
-- O defeito: remove_service_order_item / edit_service_order_item (edge) apagavam ou alteravam a linha, depois
-- rodavam recalc_so_totals (que grava o grand_total novo sem piso) e só então descobriam, em TS, que o total ficou
-- abaixo do que o cliente já pagou. O erro subia com a linha já apagada e o total já gravado; as contas ficavam com o
-- valor antigo. Além disso o espelho TS (redistribution.ts) grava 'paid' com R$ 0 (recusado por
-- valida_recebivel_coerente, e a recusa era engolida), não devolve o excedente do piso individual às outras parcelas
-- (podia dar 6.750 de contas sobre um total de 5.500) e, sem conta em aberto, não grava nem avisa.
--
-- O conserto: uma porta SQL atômica. public.os_item_alterar trava contas → OS, confere as guardas, apaga/edita a linha,
-- recalcula e redistribui as contas na MESMA transação; qualquer recusa (piso, saldo zerado, fatura, gatilho) desfaz
-- tudo. A tela continua no caminho TS até a F3/F4 da feature (as duas regras divergem só nos casos-limite).
--
-- Decisões recomendadas, ainda sem resposta do dono (trocar depois = mexer só aqui e nas frases da edge):
--   1-A  pendente SEM pagamento que ficaria em R$ 0 (o já pago cobre o novo total, ou nada foi pago e o total vai a
--        zero — frase própria, sem falar em pagamento): RECUSA com MF003 e frase. A F2
--        troca só esse ramo por 'cancelled' + cobrança cancelada (assinatura igual).
--   2-A  item de OS com nota fiscal viva (queued/processing/authorized) ou invoicing_status 'invoiced': RECUSA.
--   3-A  adicionar item, kit, desconto e encargos seguem no caminho antigo (recalcularOSComCascata) — F2.
-- Nenhuma escrita de dados aqui: não há registro estragado por este defeito (ver final-piso.json, dados_existentes).
--
-- Corpos de produção LIDOS em 01/12/2026 (pg_get_functiondef) — chamados, não alterados:
--   public.recalc_so_totals(uuid)            md5 7e29f4c96fbccfcd3ce342fbe08c3299 (a migration 20270303130100, deste
--                                            ramo e ainda não aplicada, troca o corpo: passa a travar a OS com
--                                            FOR NO KEY UPDATE e a gravar o imposto pelo %; esta função só a CHAMA e
--                                            funciona com os dois corpos)
--   public.valida_recebivel_coerente()       md5 964ac81ef60c6a6f5f8fb2b0d80f5d82 (conta viva com amount <= 0 recusada)
--   public._os_nota_viva_nao_cancela()       md5 4ce268710a4bbdae4cea62ca822abb0d (molde da frase da nota viva)
--   private.historico_contexto()             md5 9afa780e21cc2defcddd7a9fe1610719 (ator do service_role por x-mf-ator)
--   private.historico_valor(text,jsonb)      md5 d4957caf4e1300ee9fb5694195146b73 ("R$ 1.234,56")
--   public.sync_collection_from_receivable() md5 83d938aa6fae4df128eeccc93fab4332 (só a ida para 'paid'; a 20270303130000
--                                            deste ramo faz a cobrança aberta seguir o saldo — aí o aviso abaixo some)
-- Idempotente: create or replace; revoke/grant repetíveis.

-- ── 1) private.os_recebiveis_redistribuir ─────────────────────────────────────────────────────────────────────────────
-- Assinatura e contrato (reaproveitada pela feature, PLANO.md §3.5 — os_item_cancelar / os_item_reativar chamam igual):
--   private.os_recebiveis_redistribuir(p_os uuid, p_total_antes numeric, p_ator uuid default null) returns jsonb
--   PRÉ-CONDIÇÃO: quem chama já travou as contas da OS e a OS (nessa ordem, a dos pagamentos) e já rodou
--   recalc_so_totals. A função lê o grand_total NOVO ela mesma; p_total_antes é o total de antes da mudança.
--   Base: contas da OS que não estão 'cancelled'. Quitadas ('paid') não mudam; o piso de cada pendente é o que já foi
--   pago nela.
--   - MF002: o total DESCEU para baixo do já pago (tolerância 0,01, a mesma do redistribution.ts). Só na descida:
--     subir ou manter numa OS que já está abaixo do pago (OS-00105) passa, sem mexer nas contas.
--   - Cobertura completa (Σ contas ≥ total de antes − 0,01): alvo dos pendentes = novo total − quitadas.
--   - Cobertura parcial (só o sinal; o saldo nasce na conclusão): cada pendente encolhe/cresce na proporção
--     (antigo × novo/antes), com o piso; se isso passar do novo total, cai no enchimento com o alvo da completa.
--   - Enchimento por piso: o alvo (nunca abaixo de Σ pisos) é dividido entre os pendentes na proporção do valor
--     antigo; quem ficaria abaixo do piso fica no piso e sai da roda (repete); o último livre absorve o centavo.
--   - MF003 (decisão 1-A): um pendente sem pagamento ficaria em R$ 0 → recusa.
--   - Sem pendente: nada é gravado; com cobertura completa e total maior que as contas, avisa "crie a cobrança".
--   Grava só o que mudou (UPDATE por id), com a trilha audit_log 'cascade_update' (paridade com a tela).
--   Retorno: {total_antes, total_depois, pago, alteradas:[{id, descricao, de, para, status}], avisos:[texto]}.
create or replace function private.os_recebiveis_redistribuir(p_os uuid, p_total_antes numeric, p_ator uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_novo numeric;
  v_antes numeric := coalesce(p_total_antes, 0);
  v_soma numeric; v_pago numeric; v_quit numeric; v_vivas integer;
  v_ids uuid[]; v_ant numeric[]; v_piso numeric[]; v_desc text[]; v_st text[];
  v_n integer;
  v_novos numeric[]; v_fixo boolean[]; v_x numeric[];
  v_completa boolean; v_parcial_ok boolean := false;
  v_alvo numeric; v_resto numeric; v_base numeric; v_livres integer; v_mudou boolean; v_ultimo integer; v_acum numeric;
  v_status text; v_cobr text; v_ator uuid;
  v_alteradas jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  i integer;
begin
  select so.grand_total into v_novo from public.service_orders so where so.id = p_os;
  if not found then
    raise exception 'Orçamento/OS não encontrado.' using errcode = '22023';
  end if;
  v_novo := coalesce(v_novo, 0);

  select coalesce(sum(r.amount), 0), coalesce(sum(coalesce(r.paid_amount, 0)), 0),
         coalesce(sum(r.amount) filter (where r.status = 'paid'), 0), count(*)
    into v_soma, v_pago, v_quit, v_vivas
    from public.receivables r
   where r.service_order_id = p_os and r.status is distinct from 'cancelled';

  -- Piso: só quando a mudança DESCE o total para baixo do já pago.
  if v_novo < v_pago - 0.01 and v_novo < v_antes - 0.005 then
    raise exception using errcode = 'MF002',
      message = format('o total ficaria em %s, abaixo dos %s que o cliente já pagou',
                       private.historico_valor('grand_total', to_jsonb(v_novo)),
                       private.historico_valor('grand_total', to_jsonb(v_pago)));
  end if;

  if abs(v_novo - v_antes) < 0.005 then
    return jsonb_build_object('total_antes', v_antes, 'total_depois', v_novo, 'pago', v_pago,
                              'alteradas', v_alteradas, 'avisos', v_avisos);
  end if;

  -- Subiu (ou desceu sem cruzar), mas continua abaixo do pago (forma da OS-00105): não mexe nas contas.
  if v_novo < v_pago - 0.01 then
    return jsonb_build_object('total_antes', v_antes, 'total_depois', v_novo, 'pago', v_pago, 'alteradas', v_alteradas,
      'avisos', jsonb_build_array(format('o total (%s) continua abaixo do já pago (%s); as contas não foram mexidas',
        private.historico_valor('grand_total', to_jsonb(v_novo)), private.historico_valor('grand_total', to_jsonb(v_pago)))));
  end if;

  v_completa := v_soma >= v_antes - 0.01;

  select array_agg(r.id order by r.due_date nulls last, r.created_at, r.id),
         array_agg(r.amount order by r.due_date nulls last, r.created_at, r.id),
         array_agg(coalesce(r.paid_amount, 0) order by r.due_date nulls last, r.created_at, r.id),
         array_agg(coalesce(nullif(btrim(r.description), ''), 'a receber') order by r.due_date nulls last, r.created_at, r.id),
         array_agg(coalesce(r.status, 'pending') order by r.due_date nulls last, r.created_at, r.id)
    into v_ids, v_ant, v_piso, v_desc, v_st
    from public.receivables r
   where r.service_order_id = p_os and coalesce(r.status, 'pending') not in ('paid', 'cancelled');

  if v_ids is null then
    -- Nada a redistribuir. Total maior que as contas numa OS com cobertura completa: falta cobrança.
    if v_vivas > 0 and v_completa and v_novo > v_soma + 0.01 then
      v_avisos := jsonb_build_array(format(
        'O total subiu e não há conta em aberto: faltam %s sem cobrança. Crie a cobrança.',
        private.historico_valor('amount', to_jsonb(round(v_novo - v_soma, 2)))));
    end if;
    return jsonb_build_object('total_antes', v_antes, 'total_depois', v_novo, 'pago', v_pago,
                              'alteradas', v_alteradas, 'avisos', v_avisos);
  end if;
  v_n := array_length(v_ids, 1);

  -- Cobertura parcial: proporção do total, com o piso.
  if not v_completa then
    v_novos := array_fill(0::numeric, array[v_n]);
    for i in 1 .. v_n loop
      v_novos[i] := greatest(v_piso[i], round(v_ant[i] * v_novo / nullif(v_antes, 0), 2));
    end loop;
    select coalesce(sum(x), 0) into v_acum from unnest(v_novos) x;
    v_parcial_ok := v_quit + v_acum <= v_novo + 0.005;
  end if;

  if not v_parcial_ok then
    v_alvo := v_novo - v_quit;
    select coalesce(sum(x), 0) into v_acum from unnest(v_piso) x;
    v_alvo := greatest(v_alvo, v_acum);   -- nunca abaixo da soma dos pisos: o último não fica negativo

    -- Enchimento por piso
    v_fixo := array_fill(false, array[v_n]);
    v_novos := array_fill(0::numeric, array[v_n]);
    v_x := array_fill(0::numeric, array[v_n]);
    loop
      v_resto := v_alvo; v_base := 0; v_livres := 0;
      for i in 1 .. v_n loop
        if v_fixo[i] then v_resto := v_resto - v_piso[i];
        else v_base := v_base + greatest(v_ant[i], 0); v_livres := v_livres + 1;
        end if;
      end loop;
      exit when v_livres = 0;
      v_mudou := false;
      for i in 1 .. v_n loop
        if not v_fixo[i] then
          v_x[i] := case when v_base > 0 then v_resto * greatest(v_ant[i], 0) / v_base else v_resto / v_livres end;
          if v_x[i] < v_piso[i] then
            v_fixo[i] := true; v_mudou := true;
          end if;
        end if;
      end loop;
      exit when not v_mudou;
    end loop;

    -- Arredonda ao centavo; o último livre absorve a diferença.
    v_ultimo := null;
    for i in 1 .. v_n loop
      if v_fixo[i] then v_novos[i] := v_piso[i];
      else v_novos[i] := round(v_x[i], 2); v_ultimo := i;
      end if;
    end loop;
    if v_ultimo is not null then
      select coalesce(sum(v_novos[k]), 0) into v_acum from generate_series(1, v_n) k where k <> v_ultimo;
      v_novos[v_ultimo] := greatest(round(v_alvo - v_acum, 2), v_piso[v_ultimo]);
    end if;
  end if;

  -- Decisão 1-A: pendente sem pagamento que ficaria zerado → recusa (a F2 troca por 'cancelled'). Sem nada pago (ex.:
  -- tirar o único item de uma OS com uma conta pendente), a frase não fala em pagamento — o motivo é o total ir a zero.
  for i in 1 .. v_n loop
    if v_piso[i] <= 0 and v_novos[i] < 0.005 then
      if v_pago < 0.005 then
        raise exception using errcode = 'MF003',
          message = format('o novo total ficaria em %s e a conta "%s" (%s) ficaria zerada',
                           private.historico_valor('grand_total', to_jsonb(v_novo)),
                           v_desc[i], private.historico_valor('amount', to_jsonb(v_ant[i])));
      end if;
      raise exception using errcode = 'MF003',
        message = format('o que o cliente já pagou (%s) cobre o novo total (%s) e a conta "%s" (%s) ficaria zerada',
                         private.historico_valor('amount', to_jsonb(v_pago)),
                         private.historico_valor('grand_total', to_jsonb(v_novo)),
                         v_desc[i], private.historico_valor('amount', to_jsonb(v_ant[i])));
    end if;
  end loop;

  v_ator := coalesce(p_ator, (private.historico_contexto()).ator_id);
  for i in 1 .. v_n loop
    continue when abs(v_novos[i] - v_ant[i]) < 0.005;
    v_status := case
      when v_piso[i] >= v_novos[i] - 0.005 then 'paid'
      when v_piso[i] > 0 then 'partially_paid'
      when v_st[i] = 'overdue' then 'overdue'
      else 'pending' end;
    update public.receivables
       set amount = v_novos[i],
           balance_amount = greatest(v_novos[i] - v_piso[i], 0),
           status = v_status
     where id = v_ids[i] and amount is distinct from v_novos[i];

    insert into public.audit_log (table_name, record_id, action, previous_value, new_value, reason,
                                  triggered_by_table, triggered_by_id, ator_id)
    values ('receivables', v_ids[i], 'cascade_update',
            jsonb_build_object('amount', v_ant[i], 'balance_amount', greatest(v_ant[i] - v_piso[i], 0), 'status', v_st[i]),
            jsonb_build_object('amount', v_novos[i], 'balance_amount', greatest(v_novos[i] - v_piso[i], 0), 'status', v_status),
            'Atualização automática por alteração do total da OS (redistribuição proporcional no banco, os_item_alterar)',
            'service_orders', p_os, v_ator);

    v_alteradas := v_alteradas || jsonb_build_array(jsonb_build_object(
      'id', v_ids[i], 'descricao', v_desc[i], 'de', v_ant[i], 'para', v_novos[i], 'status', v_status));

    if v_status = 'paid' then
      v_avisos := v_avisos || to_jsonb(format('a conta "%s" ficou quitada com o que o cliente já pagou', v_desc[i]));
    end if;

    -- O valor da cobrança não acompanha a conta (achado 8, fora daqui): só avisa.
    select string_agg(format('a cobrança %s de "%s" ainda mostra %s; o saldo da conta agora é %s',
                             case c.status when 'sent' then 'já enviada' when 'overdue' then 'vencida' else 'aberta' end,
                             v_desc[i], private.historico_valor('amount', to_jsonb(c.amount)),
                             private.historico_valor('amount', to_jsonb(greatest(v_novos[i] - v_piso[i], 0)))), '; ')
      into v_cobr
      from public.collections c
     where c.receivable_id = v_ids[i] and c.status not in ('paid', 'cancelled')
       and c.amount is distinct from greatest(v_novos[i] - v_piso[i], 0);
    if v_cobr is not null then
      v_avisos := v_avisos || to_jsonb(v_cobr);
    end if;
  end loop;

  if jsonb_array_length(v_alteradas) > 0 and not exists (
       select 1 from public.receivables r
        where r.service_order_id = p_os and coalesce(r.status, 'pending') not in ('paid', 'cancelled')) then
    v_avisos := v_avisos || to_jsonb('a OS ficou quitada'::text);
  end if;

  return jsonb_build_object('total_antes', v_antes, 'total_depois', v_novo, 'pago', v_pago,
                            'alteradas', v_alteradas, 'avisos', v_avisos);
end $function$;

comment on function private.os_recebiveis_redistribuir(uuid, numeric, uuid) is
  'Redistribui as contas a receber da OS depois de recalc_so_totals, com o piso do já pago (MF002) e a recusa do saldo '
  'zerado (MF003). Quem chama já travou contas → OS. Usada por os_item_alterar; a feature do item cancelado reaproveita.';
revoke all on function private.os_recebiveis_redistribuir(uuid, numeric, uuid) from public, anon, authenticated, service_role;

-- ── 2) public.os_item_alterar: a porta do assistente para remover/editar item ─────────────────────────────────────────
-- Erros: 22023 (guardas, com a frase pronta), MF002 (piso), MF003 (saldo zerado), 55000 (fatura) e os dos gatilhos.
-- Qualquer um desfaz TUDO: linha, total, contas e o pedido de nova assinatura.
-- p_simular fica para a F2 (ninguém usa neste conserto).
create or replace function public.os_item_alterar(
  p_os uuid, p_item uuid, p_acao text,
  p_quantidade numeric default null, p_preco numeric default null, p_nome text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_so public.service_orders%rowtype;
  v_peca public.service_order_parts%rowtype;
  v_serv public.service_order_services%rowtype;
  v_eh_peca boolean;
  v_orcamento boolean;
  v_notas text;
  v_nome text; v_nome_novo text;
  v_qtd numeric; v_preco numeric; v_desc numeric; v_total numeric;
  v_antes_item jsonb; v_depois_item jsonb;
  v_antes numeric;
  v_rec jsonb;
begin
  if p_acao is null or p_acao not in ('remover', 'editar') then
    raise exception 'Ação desconhecida: use remover ou editar.' using errcode = '22023';
  end if;

  -- Trava na MESMA ordem dos pagamentos (conta → OS): sem deadlock com registrar_pagamento… e o piso fica fresco.
  -- A OS com FOR NO KEY UPDATE (o modo do UPDATE e do recalc_so_totals): não briga com o FOR KEY SHARE que a chave
  -- estrangeira põe na OS quando entra uma linha filha.
  perform 1 from public.receivables r
    where r.service_order_id = p_os and r.status is distinct from 'cancelled' order by r.id for update;
  select * into v_so from public.service_orders where id = p_os for no key update;
  if not found then
    raise exception 'Orçamento/OS não encontrado.' using errcode = '22023';
  end if;
  if v_so.status = 'cancelled' then
    raise exception 'OS cancelada não pode ser editada.' using errcode = '22023';
  end if;
  if v_so.status = 'invoiced' then
    raise exception 'OS já faturada não pode ter itens alterados.' using errcode = '22023';
  end if;

  -- Decisão 2-A: guarda fiscal (frase no molde de _os_nota_viva_nao_cancela).
  v_orcamento := v_so.status = 'draft' and v_so.converted_to_os_at is null;
  select string_agg('a '
                    || case d.document_type when 'nfse' then 'NFS-e' when 'nfe' then 'NF-e' when 'nfce' then 'NFC-e'
                         else upper(d.document_type) end
                    || case when d.number is not null then ' nº ' || d.number::text else '' end
                    || case when d.status = 'authorized' then ' autorizada' else ' em processamento' end,
                    ', ' order by d.created_at, d.id)
    into v_notas
    from public.issued_fiscal_documents d
   where d.origin_type = 'service_order' and d.origin_id = p_os and d.status in ('queued', 'processing', 'authorized');
  if v_notas is not null or v_so.invoicing_status = 'invoiced' then
    raise exception '% % tem %: alterar itens deixaria % diferente %.',
      case when v_orcamento then 'O' else 'A' end, v_so.service_order_number,
      coalesce(v_notas, 'o faturamento registrado'),
      case when v_notas is not null then 'a nota' else 'o faturamento' end,
      case when v_orcamento then 'do orçamento' else 'da OS' end
      using errcode = '22023';
  end if;

  -- O item tem de ser desta OS.
  select * into v_peca from public.service_order_parts where id = p_item and service_order_id = p_os;
  v_eh_peca := found;
  if not v_eh_peca then
    select * into v_serv from public.service_order_services where id = p_item and service_order_id = p_os;
    if not found then
      raise exception 'Item não encontrado neste orçamento/OS.' using errcode = '22023';
    end if;
  end if;

  if v_eh_peca then
    v_nome := coalesce((select pr.name from public.products pr where pr.id = v_peca.product_id), 'peça');
    v_antes_item := jsonb_build_object('quantidade', v_peca.quantity, 'preco_unitario', v_peca.unit_sale_snapshot,
      'total', v_peca.line_total_sale, 'desconto_da_linha', coalesce(v_peca.discount_amount, 0), 'nome', v_nome);
  else
    v_nome := v_serv.name_snapshot;
    v_antes_item := jsonb_build_object('quantidade', v_serv.quantity, 'preco_unitario', v_serv.unit_price_snapshot,
      'total', v_serv.line_total, 'desconto_da_linha', coalesce(v_serv.discount_amount, 0), 'nome', v_nome);
  end if;

  v_antes := coalesce(v_so.grand_total, 0);

  if p_acao = 'remover' then
    if v_eh_peca then
      delete from public.service_order_parts where id = p_item and service_order_id = p_os;
    else
      delete from public.service_order_services where id = p_item and service_order_id = p_os;
    end if;
  else
    if p_quantidade is null and p_preco is null and p_nome is null then
      raise exception 'Informe a quantidade, o preço ou o nome novo.' using errcode = '22023';
    end if;
    if p_quantidade is not null and p_quantidade <= 0 then
      raise exception 'Quantidade deve ser maior que zero. Para tirar o item, remova-o.' using errcode = '22023';
    end if;
    if p_preco is not null and p_preco < 0 then
      raise exception 'Preço não pode ser negativo.' using errcode = '22023';
    end if;
    v_nome_novo := btrim(p_nome);
    if p_nome is not null and v_nome_novo = '' then
      raise exception 'O nome novo não pode ser vazio.' using errcode = '22023';
    end if;
    if v_nome_novo is not null and v_eh_peca then
      raise exception '"%" é um produto do catálogo — o nome vem de lá, não da linha da OS. Para renomear o produto em TODAS as OS, use update_product. Para trocar só nesta OS, remova a linha e adicione o produto certo.',
        v_nome using errcode = '22023';
    end if;

    -- O sistema preenche a linha: preço × qtd − desconto da linha em R$, ao centavo (a conta das telas de item).
    v_qtd := coalesce(p_quantidade, case when v_eh_peca then v_peca.quantity else v_serv.quantity end);
    v_preco := coalesce(p_preco, case when v_eh_peca then v_peca.unit_sale_snapshot else v_serv.unit_price_snapshot end);
    v_desc := coalesce(case when v_eh_peca then v_peca.discount_amount else v_serv.discount_amount end, 0);
    v_total := round(v_qtd * v_preco - v_desc, 2);
    if v_total < 0 then
      raise exception 'A linha "%" tem desconto de %, maior que o novo valor bruto (%). Ajuste o desconto na tela da OS antes de baixar preço ou quantidade.',
        v_nome, private.historico_valor('amount', to_jsonb(v_desc)),
        private.historico_valor('amount', to_jsonb(round(v_qtd * v_preco, 2)))
        using errcode = '22023';
    end if;

    if v_eh_peca then
      update public.service_order_parts
         set quantity = v_qtd, unit_sale_snapshot = v_preco, line_total_sale = v_total,
             line_total_cost = coalesce(unit_cost_snapshot, 0) * v_qtd
       where id = p_item and service_order_id = p_os;
    else
      update public.service_order_services
         set quantity = v_qtd, unit_price_snapshot = v_preco, line_total = v_total,
             name_snapshot = coalesce(v_nome_novo, name_snapshot)
       where id = p_item and service_order_id = p_os;
    end if;
    v_depois_item := jsonb_build_object('quantidade', v_qtd, 'preco_unitario', v_preco, 'total', v_total,
      'desconto_da_linha', v_desc, 'nome', coalesce(v_nome_novo, v_nome));
  end if;

  perform public.recalc_so_totals(p_os);
  v_rec := private.os_recebiveis_redistribuir(p_os, v_antes, null);

  return jsonb_build_object(
    'item', jsonb_build_object('id', p_item, 'tipo', case when v_eh_peca then 'peca' else 'servico' end,
                               'antes', v_antes_item, 'depois', v_depois_item),
    'total_antes', v_antes,
    'total_depois', (select so.grand_total from public.service_orders so where so.id = p_os),
    'recebiveis', v_rec);
end $function$;

comment on function public.os_item_alterar(uuid, uuid, text, numeric, numeric, text) is
  'Remove ou edita um item de orçamento/OS numa transação só (assistente): trava contas → OS, guardas (cancelada, '
  'faturada, nota fiscal viva), grava a linha, recalc_so_totals e private.os_recebiveis_redistribuir (piso MF002, '
  'saldo zerado MF003). Só service_role.';
revoke all on function public.os_item_alterar(uuid, uuid, text, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.os_item_alterar(uuid, uuid, text, numeric, numeric, text) to service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270303130200', 'os_item_alterar_com_piso')
on conflict (version) do nothing;

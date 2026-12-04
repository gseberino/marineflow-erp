-- Item cancelado no orçamento/OS — F2 "a porta, desligada" (PLANO.md §3 inteira, §2.7 e §6 F2 itens 1–11; ramo
-- session/item-cancelado).
--
-- O que é: as 4 funções públicas que movem o item entre a tabela viva e a vitrine/retrato da F1 —
--   os_item_cancelar(itens, motivo, respostas, simular, conferir, via, autor)
--   os_item_reativar(itens, respostas, simular, conferir, via, autor)
--   os_item_motivo(item, motivo, via, autor)              — "Dizer o motivo" depois
--   os_item_apagar_cancelado(item, simular, via, autor)    — "Excluir de vez" um cancelado lançado por engano
-- Simular é o padrão (levanta MF001 por dentro: nada fica). Pergunta em aberto (precisa_responder: desconto fixo, imposto
-- em R$, comissão digitada, peças ligadas ao serviço, peça já usada) também volta sem gravar. Cancelar DE VERDADE exige
-- app_settings.item_cancelado = 'on' (chave ausente = desligado); simular, reativar, motivo e excluir de vez funcionam
-- desligados. A F2 vai ao ar com o interruptor 'off': nenhum cliente vê nada até a F6 (OK do dono).
--
-- Decisões do dono que valem sobre o PLANO (Respostas de 27/11): IC-02 cancela do orçamento até OS em andamento
-- (concluída/faturada/cancelada → "reabra a OS"; peça em OS em andamento pergunta "a peça já foi usada?", sim recusa);
-- IC-03 serviço já começado PODE ser cancelado, com aviso de perda real (o G10 do PLANO recusava); IC-04 a assinatura cai
-- (sozinha, pela F1); IC-07 motivo opcional ('A pedido do cliente'), fora do papel. Garantia: o reativar mantém a garantia
-- (F1, marineflow.reinsercao); o restaurar comum de item apagado NÃO foi mexido (decisão pendente do dono).
--
-- Contrato das chaves (F1): a porta liga marineflow.item_porta / historico_acao logo antes de cada DELETE/INSERT de item e
-- desliga logo depois (set_config(..., '', true)); marineflow.recebivel_zerado = 'cancelar' só em volta da redistribuição.
-- Nunca reescreve calado desconto fixo, imposto em R$ ou comissão digitada: vira pergunta.
--
-- Comissão por serviço (20270305100000, aplicada antes desta): serviço com comissão viva não sai — a porta recusa antes de
-- gravar, também simulando (G16, P0001, com o serviço e o comissionado), no lugar do gatilho trg_servico_com_comissao_nao_sai.
-- A 12ª FK (commissions.service_order_service_id, SET NULL) só alcança comissão já cancelada: o retrato guarda o id e o
-- reativar a religa.
--
-- Revisão independente (04/12, 17 achados confirmados): p_simular nulo = simular; resposta nula/de outro tipo = 22023; o
-- hash do cartão cobre a perda real e a assinatura que cai; piso com o imposto em R$ em aberto devolve a pergunta com a
-- dica; reativar sem conta viva pede a cobrança; conta quitada sem pagamento novo cancela a cobrança aberta (sem paid_at);
-- os_para_agrupar mantém pode_desagrupar = régua do Cancelar e traz desagrupar_pendente; restaurar/desfazer não trazem
-- vivo o excluído de vez, dizem o riscado que sumiu e o cancelado de hoje; kit religa nos dois caminhos; cobertura parcial
-- que vira completa avisa; boleto vencido barra; ator/motivo do histórico desligados.
-- Refutados na verificação (não mudados): o cabeçalho "híbrido" do restaurar (pedido explícito, mostrado na simulação;
-- F7) e a linha 'oc' dispensada no reativar (a agenda não cria 'oc' para peça; a sincronização refaz).
--
-- Rodada 2 da revisão (04/12, 7 achados confirmados): OS que junta outras (destino de agrupamento ativo) não cancela item
-- ("desagrupe antes": o desagrupar devolveria às originais contas mexidas pela porta); o reativar depois de o subtotal
-- zerar refaz desconto fixo, imposto em R$ e comissão pelos valores de antes do cancelar (guardados no retrato, os_antes);
-- travas na ordem de produção (contas → OS → itens com try → linhas com NOWAIT: quem edita a linha direto faz a porta
-- desistir com frase, sem ciclo com os_item_alterar/documento_restaurar); "O total subiu… Crie a cobrança" só quando o
-- total sobe; restaurar sem diferença com o que não volta diz as frases (não "Nada a mudar"); o kit só religa pelo
-- retrato do serviço cancelado quando a peça foi cancelada; a dica do piso calcula o total com "manter" (taxa do
-- cartão repassada inclusa). Refutado: o piso tolera 1 centavo (a folga da casa, a mesma do MF002).
--
-- Rodada 3 (04/12, 4 achados): a base do reativar com subtotal zero é o retrato do cancelar que LEVOU a zero (o mais novo
-- da OS) e cada valor só volta se hoje ainda é o que aquele cancelar deixou (os_depois) — o que o usuário gravou depois
-- fica; a G17 só recusa com o desagrupar ainda possível e conta movida/saldo do agrupar (assinada, em andamento ou sem
-- conta cancelam), e o desagrupar (e os_para_agrupar) recusa de vez quando a porta cancelou item depois de agrupar
-- numa agrupada com conta movida — o impedimento passageiro que some não reabre o Z5; no kit, a peça que volta antes do
-- serviço cancelado de novo entra no religar do cancelamento vigente dele (a promessa "volta a ele" se cumpre).
--
-- Funções de produção alteradas (corpos lidos em 04/12/2026 com pg_get_functiondef; md5 sem \r). A guarda do começo
-- recusa se o md5 de hoje não for o de produção nem o novo (o novo deixa rodar 2x):
--   public.documento_restaurar(text,integer,uuid[],text,boolean,text,uuid)
--     produção 9c44b1fee7ce4d91d455ffe691d58cca → novo 3ac8c089025347fc7fcbb100ec92a7e5
--     item ativo que estava cancelado na versão não sai (use Cancelar); excluído de vez não volta vivo pelo desfazer
--   private.historico_retrato_legivel(jsonb)
--     produção cc4dcb7dae897c9ece4237a2f07fbe6c → novo 0b162ac49803c8184dc786a85f9863cf
--     bloco 'cancelados' (nome, quantidade, total, dia) só quando há cancelado
--   private.audit_log_carimbar()
--     produção e92dd433a2eb38849d3c587d213e035a → novo 3a1b556f50af5a22f0007f56acf0a98c
--     cancel/reopen de item vindo de fora do banco recusa
--   public.os_para_agrupar(uuid,uuid,uuid,uuid[])
--     produção ec3e388b3aec43be13f79a6bd9f6e146 → novo 2f917fc378acc8efc72dbe51b47e7ad6
--     desagrupar_pendente (frase) com item cancelado depois de agrupar (helper único); pode_desagrupar segue a guarda do Cancelar
--   public.orcamentos_para_agrupar(uuid,uuid,uuid,uuid[])
--     produção 77fd051090cabf8c40a64bc6f2fda1d2 → novo 26d98bfbc7a79cbf1b45f56007576f2d
--     pode_desagrupar = false com item cancelado depois de agrupar (helper único)
--   public._desagrupar_os_desfazer(uuid,uuid)
--     produção 7dc7bad0b9c03c34155cab3960845732 → novo eba02102d5d8ec00bad1e3a20f5fb5af
--     a recusa do cancelado depois de agrupar pelo helper único
--   public._desagrupar_orcamentos_desfazer(uuid,uuid)
--     produção 42c03820178bac432b3973b6fb0492c0 → novo 790163d1ea86326877c72ea5425e152a
--     a recusa do cancelado depois de agrupar pelo helper único
--   private.os_recebiveis_redistribuir(uuid,numeric,uuid)
--     produção 5be4d160a7da22a7bedce7000408be1a → novo 9c10cdf9c825730d931c0a42442b2b79
--     com a porta (marineflow.recebivel_zerado = 'cancelar'), a conta zerada vai a 'cancelled' e a cobrança aberta dela também
--
-- Funções novas: 4 públicas (security definer, search_path '', execute só authenticated e service_role) e 13 internas em
-- private (ninguém de fora executa). Desfazer (ensaiado): item-cancelado/f2/desfazer-f2.sql volta os corpos de produção e
-- apaga as novas; recusa com o interruptor ligado ou com item na vitrine.
--
-- Travas: só CREATE OR REPLACE FUNCTION (sem DDL de tabela). lock_timeout = 3s por coerência com a F1.

set lock_timeout = '3s';

-- ── 0) guarda: os corpos de hoje são os de produção (ou os desta migration, numa 2ª rodada) ─────────────────────────────
do $guarda$
declare
  r record;
  v_md5 text;
begin
  for r in select * from (values
    ('public.documento_restaurar(text,integer,uuid[],text,boolean,text,uuid)', '9c44b1fee7ce4d91d455ffe691d58cca', '3ac8c089025347fc7fcbb100ec92a7e5'),
    ('private.historico_retrato_legivel(jsonb)', 'cc4dcb7dae897c9ece4237a2f07fbe6c', '0b162ac49803c8184dc786a85f9863cf'),
    ('private.audit_log_carimbar()', 'e92dd433a2eb38849d3c587d213e035a', '3a1b556f50af5a22f0007f56acf0a98c'),
    ('public.os_para_agrupar(uuid,uuid,uuid,uuid[])', 'ec3e388b3aec43be13f79a6bd9f6e146', '2f917fc378acc8efc72dbe51b47e7ad6'),
    ('public.orcamentos_para_agrupar(uuid,uuid,uuid,uuid[])', '77fd051090cabf8c40a64bc6f2fda1d2', '26d98bfbc7a79cbf1b45f56007576f2d'),
    ('public._desagrupar_os_desfazer(uuid,uuid)', '7dc7bad0b9c03c34155cab3960845732', 'eba02102d5d8ec00bad1e3a20f5fb5af'),
    ('public._desagrupar_orcamentos_desfazer(uuid,uuid)', '42c03820178bac432b3973b6fb0492c0', '790163d1ea86326877c72ea5425e152a'),
    ('private.os_recebiveis_redistribuir(uuid,numeric,uuid)', '5be4d160a7da22a7bedce7000408be1a', '9c10cdf9c825730d931c0a42442b2b79')
  ) as t(f, prod, novo) loop
    v_md5 := md5(replace(pg_get_functiondef(r.f::regprocedure), E'\r', ''));   -- sem os \r: checkout LF ou CRLF
    if v_md5 is distinct from r.prod and v_md5 is distinct from r.novo then
      raise exception 'item_cancelado_f2: % mudou em produção (md5 %, esperava % ou %). Releia o corpo antes de aplicar.',
        r.f, v_md5, r.prod, r.novo;
    end if;
  end loop;
  -- a F1 tem de estar no ar (a vitrine, o retrato e a trava)
  if to_regclass('public.service_order_itens_cancelados') is null or to_regclass('private.itens_cancelados_retrato') is null
     or to_regprocedure('private._item_cancelado_trava(uuid)') is null then
    raise exception 'item_cancelado_f2: a F1 (20270304120000) não está aplicada.';
  end if;
end $guarda$;

-- ── 3) a porta: funções internas (private; ninguém de fora executa) ─────────────────────────────────────────────────

-- 8c) o helper único dos 4 lugares do desagrupar: os itens cancelados no agrupado DEPOIS do agrupamento (nomes, na ordem)
create or replace function private._agrupado_cancelado_depois(p_agrupado uuid, p_desde timestamptz)
 returns text
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select string_agg(c.nome, ', ' order by c.ordem_em, c.id)
    from public.service_order_itens_cancelados c
   where c.service_order_id = p_agrupado and c.cancelado_em > p_desde
$function$;

-- G1: quem. Logado: admin ou financeiro. Sem login: só o service_role (ou o próprio banco) dizendo o autor, que tem de ser
-- admin ou financeiro (o molde do documento_restaurar). Devolve o autor.
create or replace function private._os_item_quem_pode(p_autor uuid, p_frase text)
 returns uuid
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_papel text;
begin
  if v_uid is not null then
    if not public.is_admin_or_financial(v_uid) then
      raise exception '%', p_frase using errcode = '42501';
    end if;
    return v_uid;
  end if;
  begin
    v_papel := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
  exception when others then
    v_papel := 'invalido';
  end;
  if v_papel not in ('', 'service_role') or p_autor is null or not public.is_admin_or_financial(p_autor) then
    raise exception '%', p_frase using errcode = '42501';
  end if;
  return p_autor;
end $function$;

-- G3: as respostas às perguntas (3.3): só chaves conhecidas, com valor da lista
create or replace function private._os_item_respostas_validas(p_resp jsonb, p_chaves text[])
 returns void
 language plpgsql
 immutable
 security definer
 set search_path to ''
as $function$
declare
  v_k text;
  v_v jsonb;
begin
  if jsonb_typeof(p_resp) is distinct from 'object' then
    raise exception 'As respostas vêm como um objeto ({"desconto": "manter_valor", ...}).' using errcode = '22023';
  end if;
  for v_k, v_v in select key, value from jsonb_each(p_resp) loop
    if not (v_k = any (p_chaves)) then
      raise exception 'Resposta desconhecida: %.', v_k using errcode = '22023';
    end if;
    if v_k in ('peca_usada', 'levar_pecas') and jsonb_typeof(v_v) <> 'boolean' then
      raise exception 'A resposta % é sim ou não (true/false).', v_k using errcode = '22023';
    elsif v_k = 'desconto' and (jsonb_typeof(v_v) is distinct from 'string' or v_v #>> '{}' not in ('manter_valor', 'manter_percentual')) then
      raise exception 'A resposta desconto é manter_valor ou manter_percentual.' using errcode = '22023';
    elsif v_k in ('imposto', 'comissao') and (jsonb_typeof(v_v) is distinct from 'string' or v_v #>> '{}' not in ('proporcional', 'manter')) then
      raise exception 'A resposta % é proporcional ou manter.', v_k using errcode = '22023';
    end if;
  end loop;
end $function$;

-- G4: a trava viva das FKs. As que apontam para as duas tabelas de item têm de ser as 12 conhecidas (a porta sabe
-- guardar e religar cada uma). Uma nova (ou uma que mudou a ação) devolve o nome da tabela e o cancelar para.
create or replace function private._os_item_fks_conhecidas()
 returns text
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  with conhecidas(tabela, coluna, alvo, acao) as (values
    ('os_material', 'service_order_part_id', 'service_order_parts', 'c'),
    ('os_material', 'service_order_service_id', 'service_order_services', 'c'),
    ('via_instrucao_rascunhos', 'linha_id', 'service_order_services', 'c'),
    ('comprovantes', 'so_part_id', 'service_order_parts', 'n'),
    ('purchase_order_items', 'service_order_part_id', 'service_order_parts', 'n'),
    ('purchase_order_items', 'service_order_service_id', 'service_order_services', 'n'),
    ('quote_request_items', 'service_order_part_id', 'service_order_parts', 'n'),
    ('quote_request_items', 'service_order_service_id', 'service_order_services', 'n'),
    ('os_tarefas', 'service_order_service_id', 'service_order_services', 'n'),
    ('service_order_parts', 'service_order_service_id', 'service_order_services', 'n'),
    ('service_order_steps', 'service_order_service_id', 'service_order_services', 'n'),
    -- comissão por serviço (20270305100000): a viva segura o serviço (gatilho trg_servico_com_comissao_nao_sai; a porta
    -- recusa antes, com a frase); o SET NULL só alcança a comissão já cancelada, que a porta guarda e o reativar religa
    ('commissions', 'service_order_service_id', 'service_order_services', 'n')),
  hoje as (
    select cn.nspname::text as esquema, cl.relname::text as tabela, a.attname::text as coluna, cf.relname::text as alvo,
           c.confdeltype::text as acao, cardinality(c.conkey) as colunas
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_class cl on cl.oid = c.conrelid
      join pg_catalog.pg_namespace cn on cn.oid = cl.relnamespace
      join pg_catalog.pg_class cf on cf.oid = c.confrelid
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid in ('public.service_order_services'::regclass, 'public.service_order_parts'::regclass))
  select string_agg(distinct h.esquema || '.' || h.tabela, ', ')
    from hoje h
   where h.esquema <> 'public' or h.colunas <> 1
      or not exists (select 1 from conhecidas k
                      where (k.tabela, k.coluna, k.alvo, k.acao) = (h.tabela, h.coluna, h.alvo, h.acao))
$function$;

-- G6–G8: o documento aceita mexer em item? (OS concluída/faturada/cancelada, agrupada, nota viva, conta em fatura)
create or replace function private._os_item_guardas_os(p_os uuid, p_dinheiro boolean)
 returns void
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_so public.service_orders%rowtype;
  v_doc text;
  v_agr text;
  v_notas text;
  v_fat text;
begin
  select * into v_so from public.service_orders where id = p_os;
  if not found then
    raise exception 'Orçamento/OS não encontrado.' using errcode = '22023';
  end if;
  v_doc := case when v_so.status = 'draft' and v_so.converted_to_os_at is null then 'O orçamento ' else 'A ' end
           || v_so.service_order_number;
  if v_so.merged_into_id is not null then
    select so.service_order_number into v_agr from public.service_orders so where so.id = v_so.merged_into_id;
    raise exception '% %: o item mora em %. Mexa no item por lá.', v_doc,
      case when v_doc like 'O orçamento%' then 'foi agrupado' else 'foi agrupada' end,
      coalesce(v_agr, 'outro documento') using errcode = 'P0001';
  end if;
  if v_so.status = 'cancelled' then
    raise exception '% está cancelada: não dá para mexer nos itens.', v_doc using errcode = 'P0001';
  end if;
  if v_so.status = 'invoiced' or v_so.invoicing_status = 'invoiced' then
    raise exception '% já foi faturada. Para mexer no item, reabra a OS.', v_doc using errcode = 'P0001';
  end if;
  if v_so.status = 'completed' then
    raise exception '% já foi concluída (as peças já foram baixadas do estoque). Para mexer no item, reabra a OS.', v_doc
      using errcode = 'P0001';
  end if;
  -- G7: nota viva (frase no molde de _os_nota_viva_nao_cancela / os_item_alterar)
  select string_agg('a '
                    || case d.document_type when 'nfse' then 'NFS-e' when 'nfe' then 'NF-e' when 'nfce' then 'NFC-e'
                         else upper(d.document_type) end
                    || case when d.number is not null then ' nº ' || d.number::text else '' end
                    || case when d.status = 'authorized' then ' autorizada' else ' em processamento' end,
                    ', ' order by d.created_at, d.id)
    into v_notas
    from public.issued_fiscal_documents d
   where d.origin_type = 'service_order' and d.origin_id = p_os and d.status in ('queued', 'processing', 'authorized');
  if v_notas is not null then
    raise exception '% tem %: cancele a nota antes.', v_doc, v_notas using errcode = 'P0001';
  end if;
  -- G8: conta em aberto numa fatura viva (antecipa o 55000 de _fatura_trava_conta)
  if p_dinheiro then
    select string_agg(distinct f.invoice_number, ', ') into v_fat
      from public.receivables r
      join public.invoices f on f.id = r.invoice_id
     where r.service_order_id = p_os and coalesce(r.status, 'pending') not in ('paid', 'cancelled')
       and f.status is distinct from 'cancelled';
    if v_fat is not null then
      raise exception 'A conta desta OS está na fatura %. Desfaça a fatura antes.', v_fat using errcode = 'P0001';
    end if;
  end if;
end $function$;

-- IC-03 (resposta do dono, 27/11): serviço já começado PODE ser cancelado, com aviso. Devolve o que mostra que começou.
create or replace function private._os_item_servico_comecou(p_servico uuid)
 returns text
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select nullif(concat_ws(', ',
    (select case when s.field_status in ('feito', 'parcial') then 'marcado como ' || s.field_status end
       from public.service_order_services s where s.id = p_servico),
    (select case when s.started_at is not null or s.finished_at is not null or coalesce(s.elapsed_minutes, 0) > 0
                 then 'cronômetro iniciado' end
       from public.service_order_services s where s.id = p_servico),
    case when exists (select 1 from public.service_order_steps x
                       where x.service_order_service_id = p_servico and x.status in ('done', 'in_progress'))
         then 'passo do roteiro feito ou em andamento' end,
    case when exists (select 1 from public.time_entries t
                        join public.service_order_steps x on x.id = t.step_id
                       where x.service_order_service_id = p_servico)
         then 'hora apontada' end,
    case when exists (select 1 from public.os_tarefas o where o.service_order_service_id = p_servico and o.estado = 'feita')
         then 'tarefa da agenda feita' end), '')
$function$;

-- A vitrine a partir da linha ("IA pensa, sistema preenche"): o que o cliente viu, no ato
create or replace function private._itens_cancelados_vitrine(p_tipo text, p_linha jsonb, p_motivo text, p_por uuid,
                                                             p_via text, p_quando timestamptz)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if p_tipo = 'servico' then
    insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em, nome, descricao, sku, imagem_url,
      unidade, quantidade, preco_unitario, desconto_pct, desconto_valor, total, product_id, service_id, motivo,
      cancelado_em, cancelado_por, cancelado_via)
    values ((p_linha ->> 'id')::uuid, (p_linha ->> 'service_order_id')::uuid, 'servico',
            coalesce((p_linha ->> 'created_at')::timestamptz, p_quando),
            coalesce(nullif(btrim(p_linha ->> 'name_snapshot'), ''), 'Serviço'),
            p_linha ->> 'description_snapshot', null, null, p_linha ->> 'billing_unit_snapshot',
            coalesce((p_linha ->> 'quantity')::numeric, 0), coalesce((p_linha ->> 'unit_price_snapshot')::numeric, 0),
            coalesce((p_linha ->> 'discount_pct')::numeric, 0), coalesce((p_linha ->> 'discount_amount')::numeric, 0),
            coalesce((p_linha ->> 'line_total')::numeric, 0), null, nullif(p_linha ->> 'service_id', '')::uuid,
            p_motivo, p_quando, p_por, p_via);
  else
    insert into public.service_order_itens_cancelados (id, service_order_id, tipo, ordem_em, nome, descricao, sku, imagem_url,
      unidade, quantidade, preco_unitario, desconto_pct, desconto_valor, total, product_id, service_id, motivo,
      cancelado_em, cancelado_por, cancelado_via)
    select (p_linha ->> 'id')::uuid, (p_linha ->> 'service_order_id')::uuid, 'peca',
           coalesce((p_linha ->> 'created_at')::timestamptz, p_quando), coalesce(nullif(btrim(pr.name), ''), 'Peça'),
           null, pr.sku, pr.image_url, pr.unit,
           coalesce((p_linha ->> 'quantity')::numeric, 0), coalesce((p_linha ->> 'unit_sale_snapshot')::numeric, 0),
           coalesce((p_linha ->> 'discount_pct')::numeric, 0), coalesce((p_linha ->> 'discount_amount')::numeric, 0),
           coalesce((p_linha ->> 'line_total_sale')::numeric, 0), pr.id, null,
           p_motivo, p_quando, p_por, p_via
      from public.products pr
     where pr.id = (p_linha ->> 'product_id')::uuid;
    if not found then
      raise exception 'O produto da peça não existe mais.' using errcode = 'P0002';
    end if;
  end if;
end $function$;

-- Reativar: cada FK de coluna única da tabela viva (lida de pg_constraint) cujo alvo sumiu é anulada com aviso; se a
-- coluna não aceita nulo, recusa. A trava viva (G4) cobre as FKs que apontam PARA o item; esta, as que saem dele.
create or replace function private._os_item_linha_coerente(p_tabela text, p_linha jsonb)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  r record;
  v_val text;
  v_ok boolean;
  v_linha jsonb := p_linha;
  v_avisos jsonb := '[]'::jsonb;
begin
  for r in
    select a.attname::text as coluna, c.confrelid::regclass::text as alvo, af.attname::text as alvo_coluna,
           not a.attnotnull as nulavel
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_catalog.pg_attribute af on af.attrelid = c.confrelid and af.attnum = c.confkey[1]
     where c.contype = 'f' and c.conrelid = ('public.' || quote_ident(p_tabela))::regclass
       and cardinality(c.conkey) = 1 and a.attname <> 'service_order_id'
     order by a.attnum
  loop
    v_val := v_linha ->> r.coluna;
    continue when v_val is null;
    execute format('select exists (select 1 from %s t where t.%I::text = $1)', r.alvo, r.alvo_coluna) into v_ok using v_val;
    continue when v_ok;
    if not r.nulavel then
      raise exception 'O item não pode voltar: o cadastro ligado a ele (%) não existe mais.', r.coluna using errcode = 'P0001';
    end if;
    v_linha := jsonb_set(v_linha, array[r.coluna], 'null'::jsonb);
    v_avisos := v_avisos || to_jsonb(case r.coluna
      when 'service_system' then format('voltou sem o sistema (%s, que saiu do cadastro): classifique de novo', v_val)
      when 'service_verb' then format('voltou sem o verbo (%s, que saiu do cadastro): classifique de novo', v_val)
      when 'fiscal_verb' then format('voltou sem o verbo fiscal (%s, que saiu do cadastro): classifique de novo', v_val)
      when 'responsavel_payee_id' then 'voltou sem o prestador responsável (o cadastro dele saiu)'
      when 'service_order_service_id' then 'a peça voltou sem o vínculo com o serviço (ele continua cancelado ou saiu)'
      else format('voltou sem %s (o cadastro ligado saiu)', r.coluna) end);
  end loop;
  return jsonb_build_object('linha', v_linha, 'avisos', v_avisos);
end $function$;

-- Desconto fixo, imposto em R$ e comissão depois de as linhas mudarem (3.3, passos 3–6 de 3.4): o que é derivado é
-- refeito; o que foi digitado PERGUNTA (nunca reescrito calado). Sem resposta, a conta usa a opção proporcional só para
-- mostrar (quem chama não grava com pergunta aberta). Grava desconto/imposto, roda recalc_so_totals, grava a comissão.
-- Revisão F2 (rodada 2): p_s0..p_c0 são a BASE da conta (no reativar depois de o subtotal zerar, os valores de antes do
-- cancelar, guardados no retrato); o "de" do resumo é sempre o que a OS tem hoje, e o que muda sem pergunta (a volta que
-- fecha) também aparece no resumo.
create or replace function private._os_item_refazer_valores(p_os uuid, p_s0 numeric, p_d0 numeric, p_t0 numeric,
                                                            p_g0 numeric, p_c0 numeric, p_resp jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_so public.service_orders%rowtype;
  v_calc record;
  v_s1 numeric;
  v_d1 numeric := p_d0;
  v_t1 numeric := p_t0;
  v_g1 numeric;
  v_c1 numeric := p_c0;
  v_prop numeric;
  v_base0 numeric;
  v_base1 numeric;
  v_rate numeric;
  v_derivada boolean;
  v_perg jsonb := '[]'::jsonb;
  v_desc jsonb;
  v_imp jsonb;
  v_com jsonb;
  v_hoje_d numeric;
  v_hoje_t numeric;
  v_hoje_c numeric;
begin
  select * into v_so from public.service_orders where id = p_os;
  v_hoje_d := coalesce(v_so.discount_amount, 0);
  v_hoje_t := coalesce(v_so.tax_amount, 0);
  v_hoje_c := coalesce(v_so.commission_amount, 0);
  select * into v_calc from public.calc_so_totals(p_os);
  v_s1 := coalesce(v_calc.subtotal, 0);

  -- desconto adicional (valor fixo em R$; o % por linha saiu com a linha)
  if p_d0 > 0 and abs(v_s1 - p_s0) >= 0.005 then
    v_prop := case when p_s0 > 0 then round(p_d0 * v_s1 / p_s0, 2) else p_d0 end;
    if not (p_resp ? 'desconto') then
      v_perg := v_perg || jsonb_build_object('chave', 'desconto',
        'pergunta', format('O documento %s desconto fixo de %s. Como fica?',
                           case when abs(v_hoje_d - p_d0) < 0.005 then 'tem' else 'tinha (antes de o subtotal zerar)' end,
                           private.historico_valor('amount', to_jsonb(p_d0))),
        'opcoes', jsonb_build_array(
          jsonb_build_object('valor', 'manter_valor', 'valor_em_reais', p_d0,
            'texto', format('Manter %s (o desconto passa de %s%% para %s%% do subtotal)',
                            private.historico_valor('amount', to_jsonb(p_d0)),
                            case when p_s0 > 0 then round(p_d0 * 100 / p_s0, 1) end,
                            case when v_s1 > 0 then round(p_d0 * 100 / v_s1, 1) end)),
          jsonb_build_object('valor', 'manter_percentual', 'valor_em_reais', v_prop,
            'texto', format('Manter o mesmo %% (%s)', private.historico_valor('amount', to_jsonb(v_prop))))));
      v_d1 := v_prop;
    else
      v_d1 := case p_resp ->> 'desconto' when 'manter_valor' then p_d0 else v_prop end;
    end if;
    if v_d1 > v_s1 + 0.005 then
      raise exception 'O desconto fixo (%) ficaria maior que o novo subtotal (%). Ajuste o desconto antes.',
        private.historico_valor('amount', to_jsonb(v_d1)), private.historico_valor('amount', to_jsonb(v_s1))
        using errcode = 'P0001';
    end if;
    v_desc := jsonb_build_object('de', v_hoje_d, 'para', v_d1);
  end if;

  -- imposto gravado em R$ (com tax_pct o recálculo refaz sozinho; sem %, não dá para saber se era calculado)
  if v_so.tax_pct is null and p_t0 > 0 then
    v_base0 := greatest(p_s0 - p_d0, 0);
    v_base1 := greatest(v_s1 - v_d1, 0);
    if abs(v_base1 - v_base0) >= 0.005 then
      v_prop := case when v_base0 > 0 then round(p_t0 * v_base1 / v_base0, 2) else p_t0 end;
      if not (p_resp ? 'imposto') then
        v_perg := v_perg || jsonb_build_object('chave', 'imposto',
          'pergunta', format('O imposto %s em R$ (%s). Como fica?',
                             case when abs(v_hoje_t - p_t0) < 0.005 then 'está gravado' else 'estava gravado (antes de o subtotal zerar)' end,
                             private.historico_valor('amount', to_jsonb(p_t0))),
          'opcoes', jsonb_build_array(
            jsonb_build_object('valor', 'proporcional', 'valor_em_reais', v_prop,
              'texto', format('Proporcional à nova base (%s)', private.historico_valor('amount', to_jsonb(v_prop)))),
            jsonb_build_object('valor', 'manter', 'valor_em_reais', p_t0,
              'texto', format('Manter %s (passa de %s%% para %s%% da base)', private.historico_valor('amount', to_jsonb(p_t0)),
                              case when v_base0 > 0 then round(p_t0 * 100 / v_base0, 2) end,
                              case when v_base1 > 0 then round(p_t0 * 100 / v_base1, 2) end))));
        v_t1 := v_prop;
      else
        v_t1 := case p_resp ->> 'imposto' when 'manter' then p_t0 else v_prop end;
      end if;
      v_imp := jsonb_build_object('de', v_hoje_t, 'para', v_t1);
    end if;
  end if;
  -- a volta que fecha sem pergunta (a base de antes de zerar bate com a de agora) também vai ao resumo
  if v_desc is null and abs(v_d1 - v_hoje_d) >= 0.005 then
    v_desc := jsonb_build_object('de', v_hoje_d, 'para', v_d1);
  end if;
  if v_imp is null and v_so.tax_pct is null and abs(v_t1 - v_hoje_t) >= 0.005 then
    v_imp := jsonb_build_object('de', v_hoje_t, 'para', v_t1);
  end if;

  if v_d1 is distinct from coalesce(v_so.discount_amount, 0)
     or (v_so.tax_pct is null and v_t1 is distinct from coalesce(v_so.tax_amount, 0)) then
    update public.service_orders
       set discount_amount = v_d1,
           tax_amount = case when tax_pct is null then v_t1 else tax_amount end
     where id = p_os;
  end if;
  perform public.recalc_so_totals(p_os);
  select coalesce(so.grand_total, 0), coalesce(so.commission_rate, 0) into v_g1, v_rate
    from public.service_orders so where so.id = p_os;

  -- comissão: derivada (= total × taxa) é refeita; digitada pergunta
  if p_c0 > 0 and abs(v_g1 - p_g0) >= 0.005 then
    v_derivada := v_rate > 0 and abs(p_c0 - round(p_g0 * v_rate / 100, 2)) < 0.005;
    v_prop := case when v_derivada then round(v_g1 * v_rate / 100, 2)
                   when p_g0 > 0 then round(p_c0 * v_g1 / p_g0, 2)
                   else p_c0 end;
    if v_derivada then
      v_c1 := v_prop;
    elsif not (p_resp ? 'comissao') then
      v_perg := v_perg || jsonb_build_object('chave', 'comissao',
        'pergunta', format('A comissão %s em %s. Como fica?',
                           case when abs(v_hoje_c - p_c0) < 0.005 then 'está gravada' else 'estava gravada (antes de o subtotal zerar)' end,
                           private.historico_valor('amount', to_jsonb(p_c0))),
        'opcoes', jsonb_build_array(
          jsonb_build_object('valor', 'proporcional', 'valor_em_reais', v_prop,
            'texto', format('Proporcional ao novo total (%s)', private.historico_valor('amount', to_jsonb(v_prop)))),
          jsonb_build_object('valor', 'manter', 'valor_em_reais', p_c0,
            'texto', format('Manter %s', private.historico_valor('amount', to_jsonb(p_c0))))));
      v_c1 := v_prop;
    else
      v_c1 := case p_resp ->> 'comissao' when 'manter' then p_c0 else v_prop end;
    end if;
    v_com := jsonb_build_object('de', v_hoje_c, 'para', v_c1, 'derivada', v_derivada);
  end if;
  -- grava contra o que a OS tem hoje (a volta depois de zerar devolve a comissão de antes sem passar pelo bloco)
  if abs(v_c1 - v_hoje_c) >= 0.005 then
    update public.service_orders set commission_amount = v_c1 where id = p_os;
    if v_com is null then
      v_com := jsonb_build_object('de', v_hoje_c, 'para', v_c1, 'derivada',
                                  v_rate > 0 and abs(p_c0 - round(p_g0 * v_rate / 100, 2)) < 0.005);
    end if;
  end if;

  return jsonb_build_object('desconto', v_desc, 'imposto', v_imp, 'comissao', v_com, 'perguntas', v_perg,
                            'subtotal', v_s1, 'total', v_g1);
end $function$;

-- O hash do resumo (3.8): o que o dono aprovou no cartão. Não é o md5 do documento inteiro (mudança alheia ao pedido não
-- derruba o cartão).
create or replace function private._os_item_resumo_hash(p_resumo jsonb)
 returns text
 language sql
 immutable
 security definer
 set search_path to ''
as $function$
  select md5(p_resumo::text)
$function$;

-- Um item sai (3.4, passo 2): retrato da linha e dos dependentes ANTES de mexer, agenda, passos, DELETE (cancel), vitrine e
-- retrato. Quem chama já travou o item, as contas e a OS. Devolve {item, avisos}.
create or replace function private._os_item_cancelar_um(p_tipo text, p_id uuid, p_motivo text, p_ator uuid, p_via text,
                                                        p_quando timestamptz)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_tab text := case p_tipo when 'peca' then 'service_order_parts' else 'service_order_services' end;
  v_linha jsonb;
  v_os uuid;
  v_nome text;
  v_valor numeric;
  v_mat uuid[];
  v_material jsonb;
  v_medidas jsonb;
  v_rasc jsonb := '[]'::jsonb;
  v_passos jsonb := '[]'::jsonb;
  v_poi uuid[];
  v_qri uuid[];
  v_comp uuid[] := '{}';
  v_kit uuid[] := '{}';
  v_sinais jsonb;
  v_perg uuid[];
  v_msgs uuid[];
  v_tarefas uuid[] := '{}';
  v_comis uuid[] := '{}';
  v_prod uuid;
  v_res_antes numeric;
  v_res_depois numeric;
  v_avisos jsonb := '[]'::jsonb;
  v_na_mao date;
begin
  execute format('select to_jsonb(t) from public.%I t where t.id = $1 for update', v_tab) into v_linha using p_id;
  if v_linha is null then
    raise exception 'Algum item não está mais no documento (já cancelado ou apagado?).' using errcode = '22023';
  end if;
  v_os := (v_linha ->> 'service_order_id')::uuid;

  if p_tipo = 'peca' then
    v_prod := (v_linha ->> 'product_id')::uuid;
    select pr.name, pr.reserved_quantity into v_nome, v_res_antes from public.products pr where pr.id = v_prod;
    v_nome := coalesce(v_nome, 'peça');
    v_valor := coalesce((v_linha ->> 'line_total_sale')::numeric, 0);
    select coalesce(array_agg(m.id order by m.id), '{}'), coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]'::jsonb)
      into v_mat, v_material from public.os_material m where m.service_order_part_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_poi from public.purchase_order_items x where x.service_order_part_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_qri from public.quote_request_items x where x.service_order_part_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_comp from public.comprovantes x where x.so_part_id = p_id;
  else
    v_nome := coalesce(nullif(btrim(v_linha ->> 'name_snapshot'), ''), 'serviço');
    v_valor := coalesce((v_linha ->> 'line_total')::numeric, 0);
    select coalesce(array_agg(m.id order by m.id), '{}'), coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]'::jsonb)
      into v_mat, v_material from public.os_material m where m.service_order_service_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_poi from public.purchase_order_items x where x.service_order_service_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_qri from public.quote_request_items x where x.service_order_service_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_kit from public.service_order_parts x where x.service_order_service_id = p_id;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.criado_em, r.id), '[]'::jsonb) into v_rasc
      from public.via_instrucao_rascunhos r where r.linha_id = p_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'status', x.status, 'na_reason', x.na_reason) order by x.seq, x.id), '[]'::jsonb)
      into v_passos from public.service_order_steps x where x.service_order_service_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_tarefas from public.os_tarefas x where x.service_order_service_id = p_id;
    select coalesce(array_agg(x.id order by x.id), '{}') into v_comis from public.commissions x where x.service_order_service_id = p_id;
  end if;
  select coalesce(jsonb_agg(to_jsonb(a) order by a.os_material_id), '[]'::jsonb) into v_medidas
    from public.agenda_medidas_compra a where a.os_material_id = any (v_mat);
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'os_material_id', s.os_material_id) order by s.id), '[]'::jsonb)
    into v_sinais from public.material_sinais s where s.os_material_id = any (v_mat);
  select coalesce(array_agg(q.id order by q.id), '{}') into v_perg
    from public.agenda_perguntas q where q.os_material_id = any (v_mat) and q.estado = 'aberta';
  select coalesce(array_agg(f.id order by f.id), '{}') into v_msgs
    from public.agenda_fornecedor_mensagens f where f.os_material_id = any (v_mat) and f.estado = 'registrada';
  select min(m.chegou_em) into v_na_mao from public.os_material m where m.id = any (v_mat) and m.situacao = 'na_mao';

  -- o que não volta: perguntas abertas do material e mensagens ao fornecedor ainda não enviadas
  if cardinality(v_perg) > 0 then
    update public.agenda_perguntas set estado = 'descartada', resolvida_motivo = 'item cancelado pelo cliente'
     where id = any (v_perg);
  end if;
  if cardinality(v_msgs) > 0 then
    update public.agenda_fornecedor_mensagens set estado = 'recusada', recusa_motivo = 'desatualizada'
     where id = any (v_msgs);
  end if;
  -- passos que ainda não começaram (o blocked também) saem da execução, com o motivo
  if p_tipo = 'servico' then
    update public.service_order_steps set status = 'not_applicable', na_reason = left('Item cancelado: ' || p_motivo, 300)
     where service_order_service_id = p_id and status in ('pending', 'blocked');
  end if;

  -- a linha sai: histórico 'cancel', reserva liberada, nova assinatura, CASCADE e SET NULL vêm dos gatilhos e das FKs.
  -- Contrato das chaves: ligadas logo antes, desligadas logo depois (outro DELETE na mesma transação continua 'delete').
  perform private._item_cancelado_trava(p_id);
  perform set_config('marineflow.item_porta', 'on', true);
  perform set_config('marineflow.historico_acao', 'cancel', true);
  execute format('delete from public.%I t where t.id = $1', v_tab) using p_id;
  perform set_config('marineflow.historico_acao', '', true);
  perform private._itens_cancelados_vitrine(p_tipo, v_linha, p_motivo, p_ator, p_via, p_quando);
  perform set_config('marineflow.item_porta', '', true);
  insert into private.itens_cancelados_retrato (item_id, service_order_id, tipo, linha, dependentes, motivo, cancelado_em,
                                                cancelado_por)
  values (p_id, v_os, p_tipo, v_linha,
          jsonb_build_object(
            'material', v_material, 'medidas', v_medidas, 'rascunhos', v_rasc, 'passos', v_passos,
            'religar', jsonb_build_object('compras', to_jsonb(v_poi), 'cotacoes', to_jsonb(v_qri),
                                          'comprovantes', to_jsonb(v_comp), 'pecas_do_servico', to_jsonb(v_kit),
                                          'sinais', v_sinais, 'comissoes', to_jsonb(v_comis)),
            'nao_volta', jsonb_build_object('perguntas', to_jsonb(v_perg), 'mensagens_fornecedor', to_jsonb(v_msgs),
                                            'tarefas', to_jsonb(v_tarefas))),
          p_motivo, p_quando, p_ator);

  -- avisos (só leitura)
  if p_tipo = 'peca' then
    select pr.reserved_quantity into v_res_depois from public.products pr where pr.id = v_prod;
    if coalesce(v_res_antes, 0) - coalesce(v_res_depois, 0) > 0 then
      v_avisos := v_avisos || jsonb_build_object('tipo', 'reserva_liberada', 'perda_real', false,
        'texto', format('%s × %s volta a ficar disponível no estoque',
                        trim_scale(coalesce(v_res_antes, 0) - coalesce(v_res_depois, 0)), v_nome));
    end if;
  end if;
  if cardinality(v_poi) > 0 then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'compra', 'perda_real', true,
      'texto', format('a compra (OC) ligada a "%s" continua; o que chegar fica no estoque', v_nome));
  end if;
  if cardinality(v_qri) > 0 then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'cotacao', 'perda_real', true,
      'texto', format('a cotação ligada a "%s" continua aberta', v_nome));
  end if;
  if v_na_mao is not null then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'na_mao', 'perda_real', true,
      'texto', format('o material de "%s" estava separado desde %s: devolva à prateleira', v_nome, to_char(v_na_mao, 'DD/MM')));
  end if;
  if cardinality(v_tarefas) > 0 then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'agenda', 'perda_real', false,
      'texto', format('as tarefas da agenda de "%s" ficam sem o serviço', v_nome));
  end if;
  if p_tipo = 'servico' and nullif(v_linha ->> 'responsavel_payee_id', '') is not null then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'prestador', 'perda_real', false,
      'texto', format('o serviço "%s" tinha prestador responsável: ele perde este serviço', v_nome));
  end if;

  return jsonb_build_object(
    'item', jsonb_build_object('tipo', p_tipo, 'id', p_id, 'nome', v_nome,
                               'quantidade', (v_linha ->> 'quantity')::numeric, 'valor', v_valor),
    'avisos', v_avisos);
end $function$;

-- Um item volta (3.6, passo 2): mesmo id, mesmo created_at (o lugar e o número), garantia guardada; religa o SET NULL só
-- onde ainda está nulo; material e medidas com os mesmos ids; rascunho pendente volta obsoleto. Devolve {item, avisos}.
create or replace function private._os_item_reativar_um(p_id uuid, p_ator uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ret private.itens_cancelados_retrato%rowtype;
  v_tab text;
  v_coer jsonb;
  v_linha jsonb;
  v_avisos jsonb;
  v_falha text;
  v_nome text;
  v_rel jsonb;
  v_x jsonb;
  v_voltou uuid[] := '{}';
  v_falhou integer := 0;
  v_ids uuid[];
  v_serv uuid;
begin
  select * into v_ret from private.itens_cancelados_retrato x
   where x.item_id = p_id and x.reativado_em is null and x.apagado_em is null
   for update;
  if not found then
    raise exception 'Algum item não está cancelado neste documento (já reativado ou excluído?).' using errcode = '22023';
  end if;
  v_tab := case v_ret.tipo when 'peca' then 'service_order_parts' else 'service_order_services' end;
  select c.nome into v_nome from public.service_order_itens_cancelados c where c.id = p_id;
  v_nome := coalesce(v_nome, 'item');

  v_coer := private._os_item_linha_coerente(v_tab, v_ret.linha);
  v_linha := v_coer -> 'linha';
  select coalesce(jsonb_agg(jsonb_build_object('tipo', 'coerencia', 'perda_real', false,
                                               'texto', format('"%s" %s', v_nome, a #>> '{}'))), '[]'::jsonb)
    into v_avisos from jsonb_array_elements(v_coer -> 'avisos') a;

  perform private._item_cancelado_trava(p_id);
  perform set_config('marineflow.item_porta', 'on', true);
  delete from public.service_order_itens_cancelados where id = p_id;
  perform set_config('marineflow.historico_acao', 'reopen', true);
  v_falha := private.historico_aplicar_insert(v_tab, v_linha);   -- com a porta: marineflow.reinsercao guarda a garantia
  perform set_config('marineflow.historico_acao', '', true);
  perform set_config('marineflow.item_porta', '', true);
  if v_falha is not null then
    raise exception 'O item "%" não voltou: %.', v_nome, v_falha using errcode = 'P0001';
  end if;

  -- religa o SET NULL só onde ainda está nulo (o que alguém religou a outro item fica)
  v_rel := coalesce(v_ret.dependentes -> 'religar', '{}'::jsonb);
  if v_ret.tipo = 'peca' then
    update public.purchase_order_items set service_order_part_id = p_id
     where id in (select (e #>> '{}')::uuid from jsonb_array_elements(coalesce(v_rel -> 'compras', '[]'::jsonb)) e)
       and service_order_part_id is null and service_order_service_id is null;
    update public.quote_request_items set service_order_part_id = p_id
     where id in (select (e #>> '{}')::uuid from jsonb_array_elements(coalesce(v_rel -> 'cotacoes', '[]'::jsonb)) e)
       and service_order_part_id is null and service_order_service_id is null;
    update public.comprovantes set so_part_id = p_id
     where id in (select (e #>> '{}')::uuid from jsonb_array_elements(coalesce(v_rel -> 'comprovantes', '[]'::jsonb)) e)
       and so_part_id is null;
    -- Kit (revisão F2): a peça que um serviço cancelado com levar_pecas = false soltou e que foi cancelada depois volta
    -- sem vínculo na linha. Se o serviço já voltou, religa; se continua cancelado, avisa (ele a religa ao voltar).
    -- Rodada 2: só o retrato do serviço que estava cancelado QUANDO a peça foi cancelada (cancelado antes dela e não
    -- reativado antes dela; >= porque na mesma transação as horas empatam) — senão religaria calado uma peça que o
    -- usuário desligou depois, ou prometeria uma volta que não acontece.
    if v_linha ->> 'service_order_service_id' is null then
      select r.item_id into v_serv
        from private.itens_cancelados_retrato r
       where r.tipo = 'servico' and r.service_order_id = v_ret.service_order_id and r.apagado_em is null
         and coalesce(r.dependentes -> 'religar' -> 'pecas_do_servico', '[]'::jsonb) ? p_id::text
         and r.cancelado_em <= v_ret.cancelado_em
         and (r.reativado_em is null or r.reativado_em >= v_ret.cancelado_em)
       order by r.cancelado_em desc
       limit 1;
      if v_serv is not null then
        if exists (select 1 from public.service_order_services s
                    where s.id = v_serv and s.service_order_id = v_ret.service_order_id) then
          update public.service_order_parts set service_order_service_id = v_serv
           where id = p_id and service_order_service_id is null;
        elsif exists (select 1 from public.service_order_itens_cancelados c where c.id = v_serv) then
          -- Rodada 3: a promessa "volta a ele" vale pelo cancelamento VIGENTE do serviço. Se o retrato achado é de um
          -- cancelamento anterior (o serviço voltou e foi cancelado de novo sem a peça), a peça entra no religar do
          -- retrato vigente — é ele que o reativar do serviço lê.
          update private.itens_cancelados_retrato r
             set dependentes = jsonb_set(r.dependentes, '{religar,pecas_do_servico}',
                                         coalesce(r.dependentes #> '{religar,pecas_do_servico}', '[]'::jsonb) || to_jsonb(p_id::text))
           where r.item_id = v_serv and r.service_order_id = v_ret.service_order_id
             and r.reativado_em is null and r.apagado_em is null
             and not (coalesce(r.dependentes #> '{religar,pecas_do_servico}', '[]'::jsonb) ? p_id::text);
          v_avisos := v_avisos || jsonb_build_object('tipo', 'coerencia', 'perda_real', false,
            'texto', format('"%s" voltou sem o vínculo com o serviço "%s", que continua cancelado: volta a ele quando o serviço for reativado',
                            v_nome, (select c.nome from public.service_order_itens_cancelados c where c.id = v_serv)));
        end if;
      end if;
    end if;
  else
    update public.purchase_order_items set service_order_service_id = p_id
     where id in (select (e #>> '{}')::uuid from jsonb_array_elements(coalesce(v_rel -> 'compras', '[]'::jsonb)) e)
       and service_order_part_id is null and service_order_service_id is null;
    update public.quote_request_items set service_order_service_id = p_id
     where id in (select (e #>> '{}')::uuid from jsonb_array_elements(coalesce(v_rel -> 'cotacoes', '[]'::jsonb)) e)
       and service_order_part_id is null and service_order_service_id is null;
    update public.service_order_parts set service_order_service_id = p_id
     where id in (select (e #>> '{}')::uuid from jsonb_array_elements(coalesce(v_rel -> 'pecas_do_servico', '[]'::jsonb)) e)
       and service_order_service_id is null and service_order_id = v_ret.service_order_id;
    -- Kit (revisão F2): a peça que foi junto (levar_pecas = true) e voltou ANTES do serviço ficou sem vínculo (o aviso dizia
    -- "ele continua cancelado"); com o serviço de volta, ela volta a ele.
    update public.service_order_parts p set service_order_service_id = p_id
     where p.service_order_id = v_ret.service_order_id and p.service_order_service_id is null
       and exists (select 1 from private.itens_cancelados_retrato r
                    where r.item_id = p.id and r.tipo = 'peca' and r.reativado_em >= v_ret.cancelado_em
                      and (r.linha ->> 'service_order_service_id')::uuid = p_id);
    -- passos: voltam ao serviço; os que a porta marcou voltam ao status de antes
    update public.service_order_steps x
       set service_order_service_id = p_id,
           status = case when x.status = 'not_applicable' and x.na_reason like 'Item cancelado:%' and p.status in ('pending', 'blocked')
                         then p.status else x.status end,
           na_reason = case when x.status = 'not_applicable' and x.na_reason like 'Item cancelado:%' and p.status in ('pending', 'blocked')
                            then p.na_reason else x.na_reason end
      from jsonb_to_recordset(coalesce(v_ret.dependentes -> 'passos', '[]'::jsonb)) as p(id uuid, status text, na_reason text)
     where x.id = p.id and x.service_order_service_id is null and x.service_order_id = v_ret.service_order_id;
    -- comissão (já cancelada; a viva não deixa o serviço sair) que o SET NULL soltou volta a apontar para o serviço
    update public.commissions set service_order_service_id = p_id
     where id in (select (e #>> '{}')::uuid from jsonb_array_elements(coalesce(v_rel -> 'comissoes', '[]'::jsonb)) e)
       and service_order_service_id is null and service_order_id = v_ret.service_order_id;
  end if;

  -- material e as medidas dele: todas as linhas do retrato voltam com o mesmo id; uma que falhe fica de fora com aviso
  for v_x in select e from jsonb_array_elements(coalesce(v_ret.dependentes -> 'material', '[]'::jsonb)) e loop
    begin
      v_falha := private.historico_aplicar_insert('os_material', v_x);
      if v_falha is null then
        v_voltou := v_voltou || (v_x ->> 'id')::uuid;
      else
        v_falhou := v_falhou + 1;
      end if;
    exception when others then
      v_falhou := v_falhou + 1;
    end;
  end loop;
  for v_x in select e from jsonb_array_elements(coalesce(v_ret.dependentes -> 'medidas', '[]'::jsonb)) e loop
    continue when not ((v_x ->> 'os_material_id')::uuid = any (v_voltou));
    begin
      perform private.historico_aplicar_insert('agenda_medidas_compra', v_x);
    exception when others then
      null;   -- a medida é rastro; sem ela o material segue
    end;
  end loop;
  if v_falhou > 0 then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'material', 'perda_real', false,
      'texto', format('%s material(is) de "%s" não voltou(aram): a sincronização da agenda refaz', v_falhou, v_nome));
  end if;
  -- sinais do WhatsApp ligados ao material (o registro só muda pelo que a agenda deixa: se recusar, fica sem vínculo)
  for v_x in select e from jsonb_array_elements(coalesce(v_rel -> 'sinais', '[]'::jsonb)) e loop
    continue when not ((v_x ->> 'os_material_id')::uuid = any (v_voltou));
    begin
      update public.material_sinais set os_material_id = (v_x ->> 'os_material_id')::uuid
       where id = (v_x ->> 'id')::uuid and os_material_id is null;
    exception when others then
      null;
    end;
  end loop;
  -- a compra religada não vira dois materiais: a linha 'oc' que a sincronização criou enquanto o item estava cancelado
  select array_agg((e #>> '{}')::uuid) into v_ids from jsonb_array_elements(coalesce(v_rel -> 'compras', '[]'::jsonb)) e;
  if v_ids is not null then
    begin
      update public.os_material m set situacao = 'dispensado', compra_prevista_em = null
       where m.service_order_id = v_ret.service_order_id and m.origem = 'oc' and m.purchase_order_item_id = any (v_ids)
         and not (m.id = any (v_voltou)) and m.situacao <> 'dispensado';
    exception when others then
      v_avisos := v_avisos || jsonb_build_object('tipo', 'material', 'perda_real', false,
        'texto', format('a compra de "%s" pode aparecer duas vezes no material da agenda: dispense a linha repetida', v_nome));
    end;
  end if;
  -- rascunhos de instrução da via: o pendente volta obsoleto (a instrução é pedida de novo)
  for v_x in select e from jsonb_array_elements(coalesce(v_ret.dependentes -> 'rascunhos', '[]'::jsonb)) e loop
    if v_x ->> 'estado' = 'pendente' then
      v_x := v_x || jsonb_build_object('estado', 'obsoleto', 'decidido_em', now(), 'decidido_via', 'sistema',
                                       'motivo_fim', 'item cancelado e reativado: peça a instrução de novo');
    end if;
    begin
      perform private.historico_aplicar_insert('via_instrucao_rascunhos', v_x);
    exception when others then
      null;
    end;
  end loop;
  if jsonb_array_length(coalesce(v_ret.dependentes #> '{nao_volta,perguntas}', '[]'::jsonb)) > 0
     or jsonb_array_length(coalesce(v_ret.dependentes #> '{nao_volta,tarefas}', '[]'::jsonb)) > 0 then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'agenda', 'perda_real', false,
      'texto', format('as perguntas e tarefas da agenda de "%s" não voltam: a etapa da agenda nasce de novo', v_nome));
  end if;

  update private.itens_cancelados_retrato set reativado_em = now(), reativado_por = p_ator where id = v_ret.id;

  return jsonb_build_object(
    'item', jsonb_build_object('tipo', v_ret.tipo, 'id', p_id, 'nome', v_nome,
                               'quantidade', (v_ret.linha ->> 'quantity')::numeric,
                               'valor', coalesce((v_ret.linha ->> 'line_total')::numeric, (v_ret.linha ->> 'line_total_sale')::numeric, 0)),
    'avisos', v_avisos);
end $function$;

-- Avisos comuns depois das contas (3.4 passo 9): contas, cobrança enviada, assinatura, documento já enviado, via
create or replace function private._os_item_avisos_finais(p_os uuid, p_rec jsonb, p_assinado boolean)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_so public.service_orders%rowtype;
  v_avisos jsonb := '[]'::jsonb;
  v_t text;
begin
  select * into v_so from public.service_orders where id = p_os;
  for v_t in select a #>> '{}' from jsonb_array_elements(coalesce(p_rec -> 'avisos', '[]'::jsonb)) a loop
    v_avisos := v_avisos || jsonb_build_object('tipo', 'contas',
      'perda_real', v_t ilike '%crie a cobrança%' or v_t ilike '%foi cancelada%', 'texto', v_t);
  end loop;
  select string_agg(format('a cobrança já enviada ao cliente de "%s" agora mostra o valor novo: avise o cliente', x ->> 'descricao'), '; ')
    into v_t
    from jsonb_array_elements(coalesce(p_rec -> 'alteradas', '[]'::jsonb)) x
   where exists (select 1 from public.collections c
                  where c.receivable_id = (x ->> 'id')::uuid and c.status in ('sent', 'viewed', 'overdue', 'disputed'));
  if v_t is not null then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'cobranca_enviada', 'perda_real', true, 'texto', v_t);
  end if;
  if p_assinado then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'assinatura', 'perda_real', true,
      'texto', 'o cliente tinha assinado: o link volta a pedir a assinatura do documento novo');
  end if;
  if v_so.orcamento_enviado_em is not null or v_so.converted_to_os_at is not null then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'documento_enviado', 'perda_real', false,
      'texto', 'o cliente já recebeu o documento: mande o novo (o link já mostra a mudança)');
  end if;
  if exists (select 1 from public.via_tecnico_envios e where e.service_order_id = p_os) then
    v_avisos := v_avisos || jsonb_build_object('tipo', 'via', 'perda_real', false,
      'texto', 'a via do técnico muda: a nova sai sozinha na próxima ficha');
  end if;
  return v_avisos;
end $function$;

-- ── 3.1) a porta: as 4 públicas ─────────────────────────────────────────────────────────────────────────────────────
-- Erros: 42501 (quem), 22023 (argumentos, item fora do documento), P0001 (guardas, com a frase pronta). Qualquer recusa
-- desfaz TUDO. Simular (padrão) levanta MF001 por dentro: nada fica, a resposta volta com simulacao = true. Pergunta em
-- aberto (precisa_responder) também volta sem gravar, mesmo com p_simular = false.

create or replace function public.os_item_cancelar(
  p_itens uuid[],
  p_motivo text default null,
  p_respostas jsonb default '{}'::jsonb,
  p_simular boolean default true,
  p_conferir text default null,
  p_via text default 'tela',
  p_autor uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ator uuid;
  v_motivo text := coalesce(nullif(btrim(p_motivo), ''), 'A pedido do cliente');
  v_resp jsonb := coalesce(p_respostas, '{}'::jsonb);
  v_ligado boolean;
  v_bloq text;
  v_oss uuid[];
  v_os uuid;
  v_so public.service_orders%rowtype;
  v_doc text;
  v_pecas uuid[];
  v_servicos uuid[];
  v_extra uuid[];
  v_id uuid;
  v_quando timestamptz := now();
  v_numeros jsonb;
  v_perguntas jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_itens jsonb := '[]'::jsonb;
  v_um jsonb;
  v_calc record;
  v_s0 numeric; v_d0 numeric; v_t0 numeric; v_g0 numeric; v_c0 numeric; v_g1 numeric;
  v_pago numeric;
  v_val jsonb;
  v_rec jsonb;
  v_antes jsonb;
  v_depois jsonb;
  v_res jsonb;
  v_hash text;
  v_versao integer;
  v_gravou boolean := false;
  v_piso_pergunta boolean := false;
  v_g_manter numeric;
begin
  v_ator := private._os_item_quem_pode(p_autor, 'Só administrador e financeiro cancelam item.');
  p_simular := coalesce(p_simular, true);   -- revisão F2: nulo (PostgREST manda null) é simular, nunca gravar

  -- G3 argumentos
  if p_itens is null or cardinality(p_itens) = 0 or cardinality(p_itens) > 30 then
    raise exception 'Diga de 1 a 30 itens para cancelar.' using errcode = '22023';
  end if;
  if array_position(p_itens, null) is not null
     or (select count(distinct x) from unnest(p_itens) x) <> cardinality(p_itens) then
    raise exception 'A lista de itens tem item vazio ou repetido.' using errcode = '22023';
  end if;
  if char_length(v_motivo) not between 3 and 300 then
    raise exception 'O motivo tem de ter de 3 a 300 letras.' using errcode = '22023';
  end if;
  if p_via is null or p_via not in ('tela', 'assistente') then
    raise exception 'Por onde veio o pedido: tela ou assistente.' using errcode = '22023';
  end if;
  perform private._os_item_respostas_validas(v_resp, array['peca_usada', 'levar_pecas', 'desconto', 'imposto', 'comissao']);

  -- G2 interruptor (chave ausente = desligado): simular sempre pode
  v_ligado := coalesce((select btrim(a.value) from public.app_settings a where a.key = 'item_cancelado'), 'off') = 'on';
  if not p_simular and not v_ligado then
    raise exception 'Cancelar item ainda não está ligado.' using errcode = 'P0001';
  end if;

  -- G4 trava viva das FKs
  v_bloq := private._os_item_fks_conhecidas();
  if v_bloq is not null then
    raise exception 'O sistema ganhou um vínculo novo com itens (tabela %). Cancelar fica bloqueado até a porta aprender a guardá-lo.',
      v_bloq using errcode = 'P0001';
  end if;

  -- G5: de que documento (sem trava ainda); depois trava contas → OS → itens (a ordem de produção) e confere de novo
  select array_agg(distinct x.os) into v_oss
    from (select s.service_order_id as os from public.service_order_services s where s.id = any (p_itens)
          union all
          select p.service_order_id from public.service_order_parts p where p.id = any (p_itens)) x;
  if coalesce(cardinality(v_oss), 0) <> 1 then
    raise exception 'Algum item não está mais no documento (já cancelado ou apagado?), ou os itens são de documentos diferentes.'
      using errcode = '22023';
  end if;
  v_os := v_oss[1];
  -- Ordem das travas (revisão F2, rodada 2): a MESMA de produção (os_item_alterar e documento_restaurar): contas → OS →
  -- itens → linhas. Quem edita uma linha direto (PATCH da tela) trava a linha e depois a OS — o ciclo com ele é desfeito
  -- sem esperar: com a OS na mão, a porta pede a trava de cada item (a mesma do gatilho da tabela viva) com try e as
  -- linhas com NOWAIT; se alguém está mexendo, desiste NA HORA com frase (nada gravado) em vez de esperar segurando a OS
  -- (40P01). As peças do kit que vão junto (levar_pecas = true) entram na mesma lista ordenada.
  perform 1 from public.receivables r
    where r.service_order_id = v_os and r.status is distinct from 'cancelled' order by r.id for update;
  select * into v_so from public.service_orders where id = v_os for no key update;
  begin
    for v_id in select x from (select unnest(p_itens) as x
                               union
                               select p.id from public.service_order_parts p
                                where coalesce((v_resp ->> 'levar_pecas')::boolean, false)
                                  and p.service_order_id = v_os and p.service_order_service_id = any (p_itens)) t
                order by x loop
      if not pg_try_advisory_xact_lock(hashtextextended('item_cancelado:' || v_id::text, 0)) then
        raise exception using errcode = 'lock_not_available';
      end if;
    end loop;
    perform 1 from public.service_order_services s where s.id = any (p_itens) order by s.id for update nowait;
    perform 1 from public.service_order_parts p
      where p.id = any (p_itens)
         or (coalesce((v_resp ->> 'levar_pecas')::boolean, false)
             and p.service_order_id = v_os and p.service_order_service_id = any (p_itens))
      order by p.id for update nowait;
  exception when lock_not_available then
    raise exception 'Alguém está mexendo nos itens de % agora. Tente de novo em instantes (nada foi alterado).',
      coalesce(v_so.service_order_number, 'este documento') using errcode = 'P0001';
  end;
  select array_agg(p.id order by p.created_at, p.id) into v_pecas
    from public.service_order_parts p where p.id = any (p_itens) and p.service_order_id = v_os;
  select array_agg(s.id order by s.created_at, s.id) into v_servicos
    from public.service_order_services s where s.id = any (p_itens) and s.service_order_id = v_os;
  v_pecas := coalesce(v_pecas, '{}');
  v_servicos := coalesce(v_servicos, '{}');
  if cardinality(v_pecas) + cardinality(v_servicos) <> cardinality(p_itens) then
    raise exception 'Algum item não está mais no documento (já cancelado ou apagado?).' using errcode = '22023';
  end if;
  v_doc := case when v_so.status = 'draft' and v_so.converted_to_os_at is null then 'O orçamento ' else 'A ' end
           || v_so.service_order_number;

  -- G6–G8
  perform private._os_item_guardas_os(v_os, true);

  -- G17 (revisão F2, rodada 2) OS que junta outras (destino de agrupamento ativo): cancelar item recusa antes de gravar,
  -- também simulando. O desagrupar devolve às OS de origem as contas como estiverem, e a porta as teria mexido (a
  -- diferença sumiria sem cobrança). Reativar, motivo e excluir de vez do que já está cancelado seguem livres.
  -- (Orçamento agrupado não entra: o desagrupar de orçamentos não move contas.)
  -- Rodada 3: só quando o desagrupar AINDA é possível e o agrupar moveu conta ou lançou saldo. Com impedimento
  -- (assinada, em andamento...) as contas não voltam às originais e o cancelar segue; se o impedimento for passageiro e
  -- sumir depois, o próprio desagrupar recusa (a porta mexeu nas contas depois de agrupar: _desagrupar_os_desfazer).
  if exists (select 1 from public.orcamento_agrupamentos g
              where g.agrupado_id = v_os and g.desfeito_em is null and g.tipo = 'os'
                and (g.saldo_criado_id is not null
                     or exists (select 1 from public.os_agrupamento_movidos mv
                                 where mv.agrupamento_id = g.id and mv.tabela = 'receivables')))
     and public._os_impedimento_para_desagrupar(v_os) is null then
    raise exception 'A % junta outras OS: para cancelar um item, desagrupe antes.', v_so.service_order_number
      using errcode = 'P0001';
  end if;

  -- G16 serviço com comissão viva (20270305100000, item 6): o gatilho trg_servico_com_comissao_nao_sai recusaria no DELETE;
  -- a porta recusa antes de gravar qualquer coisa (também simulando), com o nome do serviço e de quem tem a comissão
  select format('O serviço "%s" tem comissão lançada para %s: apague a comissão antes de cancelar (Contas a Pagar › Comissões).',
                coalesce(nullif(btrim(s.name_snapshot), ''), 'sem nome'),
                string_agg(distinct coalesce(p.name, 'um comissionado'), ', '))
    into v_bloq
    from public.service_order_services s
    join public.commissions c on c.service_order_service_id = s.id and c.modo is not null and c.status is distinct from 'cancelled'
    left join public.payees p on p.id = c.payee_id
   where s.id = any (v_servicos)
   group by s.id, s.name_snapshot, s.created_at
   order by s.created_at, s.id
   limit 1;
  if v_bloq is not null then
    raise exception '%', v_bloq using errcode = 'P0001';
  end if;

  -- G12 peças ligadas ao serviço que sai
  select array_agg(p.id order by p.created_at, p.id) into v_extra
    from public.service_order_parts p
   where p.service_order_id = v_os and p.service_order_service_id = any (v_servicos) and not (p.id = any (v_pecas));
  if v_extra is not null then
    if not (v_resp ? 'levar_pecas') then
      v_perguntas := v_perguntas || jsonb_build_object('chave', 'levar_pecas',
        'pergunta', case when cardinality(v_extra) = 1 then 'Cancelar também a peça ligada a este serviço?'
                         else format('Cancelar também as %s peças ligadas a este serviço?', cardinality(v_extra)) end,
        'opcoes', jsonb_build_array(
          jsonb_build_object('valor', true, 'texto', 'Sim, cancelar as peças também'),
          jsonb_build_object('valor', false, 'texto', 'Não: as peças ficam, sem vínculo com o serviço até ele ser reativado')));
    elsif (v_resp ->> 'levar_pecas')::boolean then
      foreach v_id in array v_extra loop
        perform private._item_cancelado_trava(v_id);
      end loop;
      v_pecas := v_pecas || v_extra;
    end if;
  end if;

  -- G13 o último item vivo
  if not exists (select 1 from public.service_order_services s where s.service_order_id = v_os and not (s.id = any (v_servicos)))
     and not exists (select 1 from public.service_order_parts p where p.service_order_id = v_os and not (p.id = any (v_pecas))) then
    raise exception 'Para tirar tudo, cancele %.',
      case when v_so.status = 'draft' and v_so.converted_to_os_at is null then 'o orçamento inteiro' else 'a OS inteira' end
      using errcode = 'P0001';
  end if;

  -- G11 peça em OS em andamento
  -- (em andamento = a situação ou qualquer sinal de execução que o agrupar já usa: chegada, hora, passo, foto, baixa...)
  if cardinality(v_pecas) > 0
     and (v_so.status in ('in_progress', 'awaiting_parts', 'awaiting_client')
          or nullif(public._os_execucao_iniciada(v_os), '') is not null) then
    if not (v_resp ? 'peca_usada') then
      v_perguntas := v_perguntas || jsonb_build_object('chave', 'peca_usada',
        'pergunta', 'A OS está em andamento: a peça já foi usada?',
        'opcoes', jsonb_build_array(
          jsonb_build_object('valor', false, 'texto', 'Não, a peça não foi usada'),
          jsonb_build_object('valor', true, 'texto', 'Sim, já foi usada')));
    elsif (v_resp ->> 'peca_usada')::boolean then
      raise exception 'A peça já foi usada: não é cancelamento. Cobre a peça ou registre a devolução.' using errcode = 'P0001';
    end if;
  end if;

  -- G10 (IC-03: pode, com aviso) serviço já começado
  foreach v_id in array v_servicos loop
    v_bloq := private._os_item_servico_comecou(v_id);
    if v_bloq is not null then
      v_avisos := v_avisos || jsonb_build_object('tipo', 'servico_comecado', 'perda_real', true,
        'texto', format('o serviço "%s" já começou (%s): o trabalho feito sai do total como cancelado a pedido do cliente; comissão e prestador perdem a base',
                        (select s.name_snapshot from public.service_order_services s where s.id = v_id), v_bloq));
    end if;
  end loop;

  -- antes: número dos serviços, totais, já pago
  select coalesce(jsonb_object_agg(n.linha_id::text, n.numero), '{}'::jsonb) into v_numeros
    from private._via_linhas_numeradas(v_os) n;
  select * into v_calc from public.calc_so_totals(v_os);
  v_s0 := coalesce(v_calc.subtotal, 0);
  v_g0 := coalesce(v_so.grand_total, 0);
  v_d0 := coalesce(v_so.discount_amount, 0);
  v_t0 := coalesce(v_so.tax_amount, 0);
  v_c0 := coalesce(v_so.commission_amount, 0);
  select coalesce(sum(coalesce(r.paid_amount, 0)), 0) into v_pago
    from public.receivables r where r.service_order_id = v_os and r.status is distinct from 'cancelled';

  begin
    perform set_config('marineflow.historico_ator', v_ator::text, true);
    perform set_config('marineflow.historico_motivo',
      left('Item cancelado: ' || v_motivo || case p_via when 'assistente' then ' (pelo assistente)' else ' (pela tela)' end, 500), true);
    v_antes := private.documento_retrato(v_os);

    -- peças antes dos serviços (a peça pode apontar para o serviço)
    foreach v_id in array v_pecas loop
      v_um := private._os_item_cancelar_um('peca', v_id, v_motivo, v_ator, p_via, v_quando);
      v_itens := v_itens || jsonb_build_array(v_um -> 'item');
      v_avisos := v_avisos || (v_um -> 'avisos');
    end loop;
    foreach v_id in array v_servicos loop
      v_um := private._os_item_cancelar_um('servico', v_id, v_motivo, v_ator, p_via, v_quando);
      v_itens := v_itens || jsonb_build_array((v_um -> 'item') || jsonb_build_object('numero', v_numeros -> v_id::text));
      v_avisos := v_avisos || (v_um -> 'avisos');
    end loop;
    -- desconto, imposto, recálculo, comissão
    v_val := private._os_item_refazer_valores(v_os, v_s0, v_d0, v_t0, v_g0, v_c0, v_resp);
    v_perguntas := v_perguntas || (v_val -> 'perguntas');
    v_g1 := (v_val ->> 'total')::numeric;

    -- Revisão F2 (rodadas 2 e 3): os valores da OS antes E depois deste cancelar ficam no retrato. Se este cancelar
    -- levar o subtotal a zero, o reativar refaz desconto fixo, imposto em R$ e comissão a partir de os_antes — mas só
    -- o valor que hoje ainda é o que a porta deixou (os_depois); o que alguém gravou depois fica.
    update private.itens_cancelados_retrato x
       set dependentes = x.dependentes || jsonb_build_object(
             'os_antes', jsonb_build_object('subtotal', v_s0, 'desconto', v_d0, 'imposto', v_t0, 'total', v_g0, 'comissao', v_c0),
             'os_depois', (select jsonb_build_object('subtotal', coalesce((v_val ->> 'subtotal')::numeric, 0),
                                                     'desconto', coalesce(so.discount_amount, 0),
                                                     'imposto', coalesce(so.tax_amount, 0),
                                                     'total', coalesce(so.grand_total, 0),
                                                     'comissao', coalesce(so.commission_amount, 0))
                             from public.service_orders so where so.id = v_os))
     where x.service_order_id = v_os and x.item_id = any (v_pecas || v_servicos)
       and x.cancelado_em = v_quando and x.reativado_em is null and x.apagado_em is null;

    -- G14 piso do já pago (a mesma frase do restaurar). Revisão F2: com a pergunta do imposto em R$ em aberto, a conta
    -- usou o proporcional; se "manter" o imposto passa no piso, a pergunta volta com a dica (em vez de recusar).
    -- Rodada 2: o total com "manter" é CALCULADO (recalc numa subtransação desfeita), não estimado — a taxa do cartão
    -- repassada incide sobre o imposto também.
    if v_g1 < v_pago - 0.01 and v_val -> 'imposto' is not null and not (v_resp ? 'imposto') then
      begin
        update public.service_orders set tax_amount = (v_val -> 'imposto' ->> 'de')::numeric where id = v_os;
        perform public.recalc_so_totals(v_os);
        select coalesce(so.grand_total, 0) into v_g_manter from public.service_orders so where so.id = v_os;
        raise exception using errcode = 'MF009', message = 'só a conta do "manter"';
      exception when sqlstate 'MF009' then
        null;
      end;
    end if;
    if v_g1 < v_pago - 0.01 then
      if v_g_manter is not null and v_g_manter >= v_pago - 0.01 then
        v_piso_pergunta := true;
        select jsonb_agg(case when q ->> 'chave' = 'imposto'
                              then q || jsonb_build_object('dica', format(
                                'Com "proporcional" o total (%s) fica abaixo do que o cliente já pagou (%s): só "manter" deixa cancelar.',
                                private.historico_valor('grand_total', to_jsonb(v_g1)),
                                private.historico_valor('grand_total', to_jsonb(v_pago))))
                              else q end)
          into v_perguntas from jsonb_array_elements(v_perguntas) q;
      else
        raise exception 'Cancelar deixaria o total (%) abaixo do que o cliente já pagou (%). Nada foi alterado.',
          private.historico_valor('grand_total', to_jsonb(v_g1)), private.historico_valor('grand_total', to_jsonb(v_pago))
          using errcode = 'P0001';
      end if;
    end if;

    if v_piso_pergunta then
      v_rec := jsonb_build_object('alteradas', '[]'::jsonb, 'avisos', '[]'::jsonb);   -- as contas esperam a resposta
    else
      -- contas (3.5): o pendente sem pagamento que ficaria em R$ 0 vai a 'cancelled'
      perform set_config('marineflow.recebivel_zerado', 'cancelar', true);
      v_rec := private.os_recebiveis_redistribuir(v_os, v_g0, v_ator);
      perform set_config('marineflow.recebivel_zerado', '', true);
    end if;

    -- G9 boleto/Pix registrado no banco numa conta que mudou (o vencido ainda é pagável: revisão F2)
    select string_agg(case b.kind when 'boleto' then 'boleto' when 'pix' then 'Pix' else 'boleto/Pix' end
                      || ' de ' || private.historico_valor('amount', to_jsonb(b.amount)), ', ')
      into v_bloq
      from public.bank_charges b
     where b.status in ('pending', 'registered', 'overdue')
       and b.receivable_id in (select (x ->> 'id')::uuid from jsonb_array_elements(v_rec -> 'alteradas') x);
    if v_bloq is not null then
      raise exception 'Há % registrado no banco numa conta desta OS: cancele-o antes.', v_bloq using errcode = 'P0001';
    end if;

    v_avisos := v_avisos || private._os_item_avisos_finais(v_os, v_rec, v_so.signed_at is not null);
    v_depois := private.documento_retrato(v_os);
    v_res := jsonb_build_object(
      'acao', 'cancelar',
      'documento', v_so.service_order_number,
      'documento_id', v_os,
      'itens', v_itens,
      'motivo', v_motivo,
      'total_antes', v_g0,
      'total_depois', v_g1,
      'ja_pago', v_pago,
      'desconto', v_val -> 'desconto',
      'imposto', v_val -> 'imposto',
      'comissao', v_val -> 'comissao',
      'recebiveis', (select coalesce(jsonb_agg(jsonb_build_object('id', x -> 'id', 'descricao', x -> 'descricao',
                                                                   'de', x -> 'de', 'para', x -> 'para', 'status', x -> 'status')), '[]'::jsonb)
                       from jsonb_array_elements(v_rec -> 'alteradas') x),
      'pede_nova_assinatura', v_so.signed_at is not null
                              and coalesce((select so.requires_resignature from public.service_orders so where so.id = v_os), false),
      'o_que_muda', private.historico_comparar_retratos(v_antes, v_depois),
      'avisos', v_avisos,
      'perda_real', jsonb_array_length(v_perguntas) > 0
                    or exists (select 1 from jsonb_array_elements(v_avisos) a where (a ->> 'perda_real')::boolean),
      'precisa_responder', v_perguntas,
      'interruptor', case when v_ligado then 'on' else 'off' end);
    v_hash := private._os_item_resumo_hash(jsonb_build_object(
      'acao', 'cancelar', 'documento', v_os, 'motivo', v_motivo,
      'itens', (select jsonb_agg(jsonb_build_object('id', i -> 'id', 'valor', i -> 'valor') order by i ->> 'id')
                  from jsonb_array_elements(v_itens) i),
      'total_antes', v_g0, 'total_depois', v_g1, 'recebiveis', v_res -> 'recebiveis',
      'desconto', v_val -> 'desconto', 'imposto', v_val -> 'imposto', 'comissao', v_val -> 'comissao',
      'respostas', v_resp,
      -- revisão F2: o que o dono viu de perda no cartão (aviso com perda real, assinatura que cai) também entra
      'perda_real', v_res -> 'perda_real', 'pede_nova_assinatura', v_res -> 'pede_nova_assinatura',
      'perdas', (select coalesce(jsonb_agg(t.tipo order by t.tipo), '[]'::jsonb)
                   from (select distinct a ->> 'tipo' as tipo from jsonb_array_elements(v_avisos) a
                          where (a ->> 'perda_real')::boolean) t)));
    v_res := v_res || jsonb_build_object('hash', v_hash);

    if p_simular or jsonb_array_length(v_perguntas) > 0 then
      raise exception using errcode = 'MF001', message = 'simulação';
    end if;
    -- G15 o cartão aprovado é este
    if p_conferir is not null and p_conferir <> v_hash then
      raise exception '% mudou depois do pedido. Consulte de novo.', v_doc using errcode = 'P0001';
    end if;
    v_versao := private.documento_versionar(v_os, 'item cancelado');
    perform set_config('marineflow.historico_motivo', '', true);   -- revisão F2: outra escrita na transação não herda
    perform set_config('marineflow.historico_ator', '', true);
    v_gravou := true;
  exception when sqlstate 'MF001' then
    null;   -- simulação ou pergunta em aberto: tudo desfeito; v_res guarda o que aconteceria
  end;

  return v_res || jsonb_build_object('simulacao', p_simular, 'gravado', v_gravou, 'versao_nova', v_versao);
end $function$;

create or replace function public.os_item_reativar(
  p_itens uuid[],
  p_respostas jsonb default '{}'::jsonb,
  p_simular boolean default true,
  p_conferir text default null,
  p_via text default 'tela',
  p_autor uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ator uuid;
  v_resp jsonb := coalesce(p_respostas, '{}'::jsonb);
  v_bloq text;
  v_oss uuid[];
  v_os uuid;
  v_so public.service_orders%rowtype;
  v_doc text;
  v_servicos uuid[];
  v_pecas uuid[];
  v_id uuid;
  v_perguntas jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_itens jsonb := '[]'::jsonb;
  v_um jsonb;
  v_calc record;
  v_s0 numeric; v_d0 numeric; v_t0 numeric; v_g0 numeric; v_c0 numeric; v_g1 numeric;
  v_pago numeric;
  v_val jsonb;
  v_rec jsonb;
  v_antes jsonb;
  v_depois jsonb;
  v_res jsonb;
  v_hash text;
  v_versao integer;
  v_gravou boolean := false;
  v_ref jsonb;
  v_vol_d boolean := false;
  v_vol_t boolean := false;
  v_vol_c boolean := false;
begin
  v_ator := private._os_item_quem_pode(p_autor, 'Só administrador e financeiro reativam item.');
  p_simular := coalesce(p_simular, true);   -- revisão F2: nulo é simular

  -- G3
  if p_itens is null or cardinality(p_itens) = 0 or cardinality(p_itens) > 30 then
    raise exception 'Diga de 1 a 30 itens para reativar.' using errcode = '22023';
  end if;
  if array_position(p_itens, null) is not null
     or (select count(distinct x) from unnest(p_itens) x) <> cardinality(p_itens) then
    raise exception 'A lista de itens tem item vazio ou repetido.' using errcode = '22023';
  end if;
  if p_via is null or p_via not in ('tela', 'assistente') then
    raise exception 'Por onde veio o pedido: tela ou assistente.' using errcode = '22023';
  end if;
  perform private._os_item_respostas_validas(v_resp, array['desconto', 'imposto', 'comissao']);

  -- G4 (reativar religa as mesmas FKs)
  v_bloq := private._os_item_fks_conhecidas();
  if v_bloq is not null then
    raise exception 'O sistema ganhou um vínculo novo com itens (tabela %). Reativar fica bloqueado até a porta aprender a religá-lo.',
      v_bloq using errcode = 'P0001';
  end if;

  -- G5: os itens estão na vitrine de UM documento; trava contas → OS → itens (a ordem de produção) e confere de novo
  select array_agg(distinct c.service_order_id) into v_oss
    from public.service_order_itens_cancelados c where c.id = any (p_itens);
  if coalesce(cardinality(v_oss), 0) <> 1 then
    raise exception 'Algum item não está cancelado (já reativado ou excluído?), ou os itens são de documentos diferentes.'
      using errcode = '22023';
  end if;
  v_os := v_oss[1];
  -- Ordem das travas (revisão F2, rodada 2): a de produção, contas → OS → itens → linhas, como no cancelar; a trava de
  -- cada item (a do gatilho da tabela viva) com try e as peças vivas que voltam ao serviço reativado (o kit) com NOWAIT:
  -- se alguém está mexendo, desiste na hora com frase, sem esperar segurando a OS.
  perform 1 from public.receivables r
    where r.service_order_id = v_os and r.status is distinct from 'cancelled' order by r.id for update;
  select * into v_so from public.service_orders where id = v_os for no key update;
  begin
    for v_id in select x from unnest(p_itens) x order by x loop
      if not pg_try_advisory_xact_lock(hashtextextended('item_cancelado:' || v_id::text, 0)) then
        raise exception using errcode = 'lock_not_available';
      end if;
    end loop;
    perform 1 from public.service_order_parts p
     where p.service_order_id = v_os and p.service_order_service_id is null
       and (p.id in (select (e #>> '{}')::uuid
                       from private.itens_cancelados_retrato r,
                            jsonb_array_elements(coalesce(r.dependentes -> 'religar' -> 'pecas_do_servico', '[]'::jsonb)) e
                      where r.item_id = any (p_itens) and r.reativado_em is null and r.apagado_em is null)
            or exists (select 1 from private.itens_cancelados_retrato r
                        where r.item_id = p.id and r.tipo = 'peca' and r.reativado_em is not null
                          and (r.linha ->> 'service_order_service_id')::uuid = any (p_itens)))
     order by p.id for update nowait;
  exception when lock_not_available then
    raise exception 'Alguém está mexendo nos itens de % agora. Tente de novo em instantes (nada foi alterado).',
      coalesce(v_so.service_order_number, 'este documento') using errcode = 'P0001';
  end;
  select array_agg(c.id order by c.ordem_em, c.id) filter (where c.tipo = 'servico'),
         array_agg(c.id order by c.ordem_em, c.id) filter (where c.tipo = 'peca')
    into v_servicos, v_pecas
    from public.service_order_itens_cancelados c
   where c.id = any (p_itens) and c.service_order_id = v_os
     and exists (select 1 from private.itens_cancelados_retrato x
                  where x.item_id = c.id and x.reativado_em is null and x.apagado_em is null);
  v_servicos := coalesce(v_servicos, '{}');
  v_pecas := coalesce(v_pecas, '{}');
  if cardinality(v_servicos) + cardinality(v_pecas) <> cardinality(p_itens) then
    raise exception 'Algum item não está cancelado neste documento (já reativado ou excluído?).' using errcode = '22023';
  end if;
  v_doc := case when v_so.status = 'draft' and v_so.converted_to_os_at is null then 'O orçamento ' else 'A ' end
           || v_so.service_order_number;

  -- G6–G8
  perform private._os_item_guardas_os(v_os, true);

  select * into v_calc from public.calc_so_totals(v_os);
  v_s0 := coalesce(v_calc.subtotal, 0);
  v_g0 := coalesce(v_so.grand_total, 0);
  v_d0 := coalesce(v_so.discount_amount, 0);
  v_t0 := coalesce(v_so.tax_amount, 0);
  v_c0 := coalesce(v_so.commission_amount, 0);
  select coalesce(sum(coalesce(r.paid_amount, 0)), 0) into v_pago
    from public.receivables r where r.service_order_id = v_os and r.status is distinct from 'cancelled';
  -- Rodada 3: a base é o retrato do cancelar que LEVOU o subtotal a zero — o mais novo da OS (não só dos itens que
  -- voltam), e só se ele foi de fato de "> 0" para "0". Cada valor (desconto fixo, imposto em R$, comissão) só volta se
  -- hoje ainda é o que aquele cancelar deixou (os_depois); o que alguém gravou depois fica como está.
  if v_s0 < 0.005 then
    select x.dependentes into v_ref
      from private.itens_cancelados_retrato x
     where x.service_order_id = v_os
     order by x.cancelado_em desc, x.id
     limit 1;
    if coalesce((v_ref #>> '{os_antes,subtotal}')::numeric, 0) > 0
       and coalesce((v_ref #>> '{os_depois,subtotal}')::numeric, 1) < 0.005 then
      v_vol_d := abs(v_d0 - (v_ref #>> '{os_depois,desconto}')::numeric) < 0.005;
      v_vol_t := v_so.tax_pct is null and abs(v_t0 - (v_ref #>> '{os_depois,imposto}')::numeric) < 0.005;
      v_vol_c := abs(v_c0 - (v_ref #>> '{os_depois,comissao}')::numeric) < 0.005;
      v_ref := v_ref -> 'os_antes';
    else
      v_ref := null;
    end if;
  end if;

  begin
    perform set_config('marineflow.historico_ator', v_ator::text, true);
    perform set_config('marineflow.historico_motivo',
      case p_via when 'assistente' then 'Item reativado (pelo assistente)' else 'Item reativado (pela tela)' end, true);
    v_antes := private.documento_retrato(v_os);

    -- serviços antes das peças (a peça volta ligada ao serviço que já voltou)
    foreach v_id in array v_servicos loop
      v_um := private._os_item_reativar_um(v_id, v_ator);
      v_itens := v_itens || jsonb_build_array((v_um -> 'item')
                 || jsonb_build_object('numero', (select n.numero from private._via_linhas_numeradas(v_os) n where n.linha_id = v_id)));
      v_avisos := v_avisos || (v_um -> 'avisos');
    end loop;
    foreach v_id in array v_pecas loop
      v_um := private._os_item_reativar_um(v_id, v_ator);
      v_itens := v_itens || jsonb_build_array(v_um -> 'item');
      v_avisos := v_avisos || (v_um -> 'avisos');
    end loop;

    -- Revisão F2 (rodadas 2 e 3): com o subtotal em zero não há base para refazer desconto fixo, imposto em R$ e
    -- comissão; a base vem do cancelar que zerou (os_antes), valor a valor, só onde hoje ainda está o que ele deixou
    v_val := private._os_item_refazer_valores(v_os,
      coalesce((v_ref ->> 'subtotal')::numeric, v_s0),
      case when v_vol_d then coalesce((v_ref ->> 'desconto')::numeric, 0) else v_d0 end,
      case when v_vol_t then coalesce((v_ref ->> 'imposto')::numeric, 0) else v_t0 end,
      case when v_vol_c then coalesce((v_ref ->> 'total')::numeric, v_g0) else v_g0 end,
      case when v_vol_c then coalesce((v_ref ->> 'comissao')::numeric, 0) else v_c0 end,
      v_resp);
    v_perguntas := v_perguntas || (v_val -> 'perguntas');
    v_g1 := (v_val ->> 'total')::numeric;

    v_rec := private.os_recebiveis_redistribuir(v_os, v_g0, v_ator);
    select string_agg(case b.kind when 'boleto' then 'boleto' when 'pix' then 'Pix' else 'boleto/Pix' end
                      || ' de ' || private.historico_valor('amount', to_jsonb(b.amount)), ', ')
      into v_bloq
      from public.bank_charges b
     where b.status in ('pending', 'registered', 'overdue')   -- o vencido ainda é pagável (revisão F2)
       and b.receivable_id in (select (x ->> 'id')::uuid from jsonb_array_elements(v_rec -> 'alteradas') x);
    if v_bloq is not null then
      raise exception 'Há % registrado no banco numa conta desta OS: cancele-o antes.', v_bloq using errcode = 'P0001';
    end if;

    v_avisos := v_avisos || private._os_item_avisos_finais(v_os, v_rec, v_so.signed_at is not null);
    v_depois := private.documento_retrato(v_os);
    v_res := jsonb_build_object(
      'acao', 'reativar',
      'documento', v_so.service_order_number,
      'documento_id', v_os,
      'itens', v_itens,
      'total_antes', v_g0,
      'total_depois', v_g1,
      'ja_pago', v_pago,
      'desconto', v_val -> 'desconto',
      'imposto', v_val -> 'imposto',
      'comissao', v_val -> 'comissao',
      'recebiveis', (select coalesce(jsonb_agg(jsonb_build_object('id', x -> 'id', 'descricao', x -> 'descricao',
                                                                   'de', x -> 'de', 'para', x -> 'para', 'status', x -> 'status')), '[]'::jsonb)
                       from jsonb_array_elements(v_rec -> 'alteradas') x),
      'pede_nova_assinatura', v_so.signed_at is not null
                              and coalesce((select so.requires_resignature from public.service_orders so where so.id = v_os), false),
      'o_que_muda', private.historico_comparar_retratos(v_antes, v_depois),
      'avisos', v_avisos,
      'perda_real', jsonb_array_length(v_perguntas) > 0
                    or exists (select 1 from jsonb_array_elements(v_avisos) a where (a ->> 'perda_real')::boolean),
      'precisa_responder', v_perguntas);
    v_hash := private._os_item_resumo_hash(jsonb_build_object(
      'acao', 'reativar', 'documento', v_os,
      'itens', (select jsonb_agg(jsonb_build_object('id', i -> 'id', 'valor', i -> 'valor') order by i ->> 'id')
                  from jsonb_array_elements(v_itens) i),
      'total_antes', v_g0, 'total_depois', v_g1, 'recebiveis', v_res -> 'recebiveis',
      'desconto', v_val -> 'desconto', 'imposto', v_val -> 'imposto', 'comissao', v_val -> 'comissao',
      'respostas', v_resp,
      -- revisão F2: o que o dono viu de perda no cartão (aviso com perda real, assinatura que cai) também entra
      'perda_real', v_res -> 'perda_real', 'pede_nova_assinatura', v_res -> 'pede_nova_assinatura',
      'perdas', (select coalesce(jsonb_agg(t.tipo order by t.tipo), '[]'::jsonb)
                   from (select distinct a ->> 'tipo' as tipo from jsonb_array_elements(v_avisos) a
                          where (a ->> 'perda_real')::boolean) t)));
    v_res := v_res || jsonb_build_object('hash', v_hash);

    if p_simular or jsonb_array_length(v_perguntas) > 0 then
      raise exception using errcode = 'MF001', message = 'simulação';
    end if;
    if p_conferir is not null and p_conferir <> v_hash then
      raise exception '% mudou depois do pedido. Consulte de novo.', v_doc using errcode = 'P0001';
    end if;
    v_versao := private.documento_versionar(v_os, 'item reativado');
    perform set_config('marineflow.historico_motivo', '', true);   -- revisão F2: outra escrita na transação não herda
    perform set_config('marineflow.historico_ator', '', true);
    v_gravou := true;
  exception when sqlstate 'MF001' then
    null;
  end;

  return v_res || jsonb_build_object('simulacao', p_simular, 'gravado', v_gravou, 'versao_nova', v_versao);
end $function$;

-- 3.7 "Dizer o motivo" depois: troca na vitrine e no retrato e registra no histórico do documento (não muda a Rev.: o
-- motivo não vai ao papel, D8). Funciona com o interruptor desligado.
create or replace function public.os_item_motivo(p_item uuid, p_motivo text, p_via text default 'tela', p_autor uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ator uuid;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_c public.service_order_itens_cancelados%rowtype;
  v_ctx record;
begin
  v_ator := private._os_item_quem_pode(p_autor, 'Só administrador e financeiro mudam o motivo do item cancelado.');
  if char_length(v_motivo) not between 3 and 300 then
    raise exception 'O motivo tem de ter de 3 a 300 letras.' using errcode = '22023';
  end if;
  if p_via is null or p_via not in ('tela', 'assistente') then
    raise exception 'Por onde veio o pedido: tela ou assistente.' using errcode = '22023';
  end if;
  perform private._item_cancelado_trava(p_item);
  select * into v_c from public.service_order_itens_cancelados where id = p_item for update;
  if not found then
    raise exception 'Este item não está cancelado.' using errcode = '22023';
  end if;
  if v_c.motivo = v_motivo then
    return jsonb_build_object('item', p_item, 'motivo', v_motivo, 'mudou', false);
  end if;

  perform set_config('marineflow.item_porta', 'on', true);
  update public.service_order_itens_cancelados set motivo = v_motivo where id = p_item;
  perform set_config('marineflow.item_porta', '', true);
  update private.itens_cancelados_retrato set motivo = v_motivo
   where item_id = p_item and reativado_em is null and apagado_em is null;

  perform set_config('marineflow.historico_ator', v_ator::text, true);
  select * into v_ctx from private.historico_contexto();
  perform set_config('marineflow.historico_interno', 'on', true);
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason,
                                doc_tabela, doc_id, ator_id, origem, pelo_banco)
  values (case v_c.tipo when 'peca' then 'service_order_parts' else 'service_order_services' end, p_item, 'update',
          coalesce(private.historico_nome(v_ator), v_ctx.origem),
          jsonb_build_object('motivo', v_c.motivo), jsonb_build_object('motivo', v_motivo),
          'Motivo do item cancelado' || case p_via when 'assistente' then ' (pelo assistente)' else ' (pela tela)' end,
          'service_orders', v_c.service_order_id, v_ator, v_ctx.origem, true);
  perform set_config('marineflow.historico_interno', '', true);
  perform set_config('marineflow.historico_ator', '', true);   -- revisão F2

  return jsonb_build_object('item', p_item, 'nome', v_c.nome, 'de', v_c.motivo, 'motivo', v_motivo, 'mudou', true,
    'documento', (select so.service_order_number from public.service_orders so where so.id = v_c.service_order_id));
end $function$;

-- 3.7 "Excluir de vez" um cancelado (o cancelamento lançado por engano): a linha sai da vitrine, o retrato ganha
-- apagado_em (nunca é apagado), o histórico ganha o 'delete' do item (com a linha do retrato) e o documento versiona (a
-- Rev. sobe: o riscado sai do papel). Sem dinheiro: o cancelado já estava fora do total. Funciona com o interruptor off.
create or replace function public.os_item_apagar_cancelado(p_item uuid, p_simular boolean default true,
                                                          p_via text default 'tela', p_autor uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_ator uuid;
  v_c public.service_order_itens_cancelados%rowtype;
  v_ret private.itens_cancelados_retrato%rowtype;
  v_so public.service_orders%rowtype;
  v_ctx record;
  v_antes jsonb;
  v_depois jsonb;
  v_res jsonb;
  v_versao integer;
  v_gravou boolean := false;
begin
  v_ator := private._os_item_quem_pode(p_autor, 'Só administrador e financeiro excluem item cancelado.');
  p_simular := coalesce(p_simular, true);   -- revisão F2: nulo é simular
  if p_via is null or p_via not in ('tela', 'assistente') then
    raise exception 'Por onde veio o pedido: tela ou assistente.' using errcode = '22023';
  end if;
  perform private._item_cancelado_trava(p_item);
  select * into v_c from public.service_order_itens_cancelados where id = p_item;
  if not found then
    raise exception 'Este item não está cancelado.' using errcode = '22023';
  end if;
  select * into v_so from public.service_orders where id = v_c.service_order_id for no key update;
  perform private._os_item_guardas_os(v_c.service_order_id, false);
  select * into v_ret from private.itens_cancelados_retrato x
   where x.item_id = p_item and x.reativado_em is null and x.apagado_em is null for update;

  begin
    perform set_config('marineflow.historico_ator', v_ator::text, true);
    v_antes := private.documento_retrato(v_c.service_order_id);
    perform set_config('marineflow.item_porta', 'on', true);
    delete from public.service_order_itens_cancelados where id = p_item;
    perform set_config('marineflow.item_porta', '', true);
    update private.itens_cancelados_retrato set apagado_em = now(), apagado_por = v_ator where id = v_ret.id;

    select * into v_ctx from private.historico_contexto();
    perform set_config('marineflow.historico_interno', 'on', true);
    insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, reason,
                                  doc_tabela, doc_id, ator_id, origem, pelo_banco)
    values (case v_c.tipo when 'peca' then 'service_order_parts' else 'service_order_services' end, p_item, 'delete',
            coalesce(private.historico_nome(v_ator), v_ctx.origem), coalesce(v_ret.linha, to_jsonb(v_c)),
            'Item cancelado excluído de vez' || case p_via when 'assistente' then ' (pelo assistente)' else ' (pela tela)' end,
            'service_orders', v_c.service_order_id, v_ator, v_ctx.origem, true);
    perform set_config('marineflow.historico_interno', '', true);

    v_depois := private.documento_retrato(v_c.service_order_id);
    v_res := jsonb_build_object(
      'acao', 'excluir_cancelado',
      'documento', v_so.service_order_number,
      'documento_id', v_so.id,
      'item', jsonb_build_object('tipo', v_c.tipo, 'id', p_item, 'nome', v_c.nome, 'quantidade', v_c.quantidade, 'valor', v_c.total),
      'o_que_muda', private.historico_comparar_retratos(v_antes, v_depois),
      'avisos', jsonb_build_array(jsonb_build_object('tipo', 'rastro', 'perda_real', true,
        'texto', 'o riscado sai do documento: o cliente deixa de ver que recusou este item')),
      'perda_real', true);
    if p_simular then
      raise exception using errcode = 'MF001', message = 'simulação';
    end if;
    v_versao := private.documento_versionar(v_c.service_order_id, 'item cancelado excluído');
    perform set_config('marineflow.historico_ator', '', true);   -- revisão F2
    v_gravou := true;
  exception when sqlstate 'MF001' then
    null;
  end;

  return v_res || jsonb_build_object('simulacao', p_simular, 'gravado', v_gravou, 'versao_nova', v_versao);
end $function$;

revoke all on function private._agrupado_cancelado_depois(uuid,timestamptz) from public, anon, authenticated;
revoke all on function private._os_item_quem_pode(uuid,text) from public, anon, authenticated;
revoke all on function private._os_item_respostas_validas(jsonb,text[]) from public, anon, authenticated;
revoke all on function private._os_item_fks_conhecidas() from public, anon, authenticated;
revoke all on function private._os_item_guardas_os(uuid,boolean) from public, anon, authenticated;
revoke all on function private._os_item_servico_comecou(uuid) from public, anon, authenticated;
revoke all on function private._itens_cancelados_vitrine(text,jsonb,text,uuid,text,timestamptz) from public, anon, authenticated;
revoke all on function private._os_item_linha_coerente(text,jsonb) from public, anon, authenticated;
revoke all on function private._os_item_refazer_valores(uuid,numeric,numeric,numeric,numeric,numeric,jsonb) from public, anon, authenticated;
revoke all on function private._os_item_resumo_hash(jsonb) from public, anon, authenticated;
revoke all on function private._os_item_cancelar_um(text,uuid,text,uuid,text,timestamptz) from public, anon, authenticated;
revoke all on function private._os_item_reativar_um(uuid,uuid) from public, anon, authenticated;
revoke all on function private._os_item_avisos_finais(uuid,jsonb,boolean) from public, anon, authenticated;
revoke all on function public.os_item_cancelar(uuid[],text,jsonb,boolean,text,text,uuid) from public, anon;
grant execute on function public.os_item_cancelar(uuid[],text,jsonb,boolean,text,text,uuid) to authenticated, service_role;
revoke all on function public.os_item_reativar(uuid[],jsonb,boolean,text,text,uuid) from public, anon;
grant execute on function public.os_item_reativar(uuid[],jsonb,boolean,text,text,uuid) to authenticated, service_role;
revoke all on function public.os_item_motivo(uuid,text,text,uuid) from public, anon;
grant execute on function public.os_item_motivo(uuid,text,text,uuid) to authenticated, service_role;
revoke all on function public.os_item_apagar_cancelado(uuid,boolean,text,uuid) from public, anon;
grant execute on function public.os_item_apagar_cancelado(uuid,boolean,text,uuid) to authenticated, service_role;

-- ── 2.7 e 8b/8c) funções de produção remendadas (corpo de produção + blocos "Item cancelado (F2)") ─────────────────
-- public.documento_restaurar(text,integer,uuid[],text,boolean,text,uuid): item ativo que estava cancelado na versão não sai (use Cancelar); excluído de vez não volta vivo pelo desfazer
CREATE OR REPLACE FUNCTION public.documento_restaurar(p_ref text, p_versao integer DEFAULT NULL::integer, p_eventos uuid[] DEFAULT NULL::uuid[], p_motivo text DEFAULT NULL::text, p_simular boolean DEFAULT true, p_conferir_hash text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_papel   text;
  v_ator    uuid;
  v_doc     record;
  v_so      public.service_orders;
  v_antes   jsonb;
  v_depois  jsonb;
  v_alvo    jsonb;
  v_hash    text;
  v_conf    jsonb := '[]'::jsonb;
  v_avisos  jsonb := '[]'::jsonb;
  v_cols    text[];
  v_lista   text;
  v_tab     text;
  v_item    jsonb;
  v_atual   jsonb;
  v_ev      public.audit_log;
  v_k       text;
  v_nome    text;
  v_dep     text;
  v_falha   text;
  v_id      uuid;
  v_pago    numeric;
  v_total   numeric;
  v_versao  integer;
  v_desc    text;
  v_res     jsonb;
  v_simulou boolean := false;
  v_par_imposto boolean;
begin
  -- quem
  if v_uid is not null then
    if not public.is_admin_or_financial(v_uid) then
      raise exception 'Só administrador e financeiro restauram documento.' using errcode = '42501';
    end if;
    v_ator := v_uid;
  else
    begin
      v_papel := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
    exception when others then v_papel := 'invalido';
    end;
    if v_papel not in ('', 'service_role') or p_autor is null or not public.is_admin_or_financial(p_autor) then
      raise exception 'Só administrador e financeiro restauram documento.' using errcode = '42501';
    end if;
    v_ator := p_autor;
  end if;

  if (p_versao is null) = (p_eventos is null or cardinality(p_eventos) = 0) then
    raise exception 'Diga UMA coisa: a versão para voltar (p_versao) OU as alterações a desfazer (p_eventos).' using errcode = '22023';
  end if;

  select * into v_doc from private.historico_resolver('os', p_ref);
  select * into v_so from public.service_orders where id = v_doc.doc_id for update;
  if v_so.id is null then
    raise exception 'Documento não encontrado: %.', p_ref using errcode = 'P0002';
  end if;
  if v_so.status in ('completed', 'invoiced', 'cancelled') or v_so.invoicing_status = 'invoiced' or v_so.merged_into_id is not null then
    raise exception '% está %: só documento em aberto pode ser restaurado. Para usar o conteúdo antigo, copie a versão para um documento novo.',
      v_so.service_order_number,
      case when v_so.merged_into_id is not null then 'agrupado' else private.historico_valor('status', to_jsonb(v_so.status)) end
      using errcode = 'P0001';
  end if;

  v_antes := private.documento_retrato(v_so.id);
  v_hash  := md5(v_antes::text);
  if p_conferir_hash is not null and p_conferir_hash <> v_hash then
    raise exception '% mudou depois do pedido de restauração. Consulte de novo antes de restaurar.', v_so.service_order_number
      using errcode = 'P0001';
  end if;

  if p_versao is not null then
    select l.new_value -> 'retrato' into v_alvo from public.audit_log l
     where l.doc_tabela = 'service_orders' and l.doc_id = v_so.id and l.action = 'versao' and l.versao = p_versao
       and l.pelo_banco;
    if v_alvo is null then
      raise exception 'Versão % não encontrada para %.', p_versao, v_so.service_order_number using errcode = 'P0002';
    end if;
    v_desc := 'versão ' || p_versao;
  else
    if exists (select 1 from unnest(p_eventos) e
                where not exists (select 1 from public.audit_log l where l.id = e and l.doc_tabela = 'service_orders' and l.doc_id = v_so.id)) then
      raise exception 'Alguma das alterações informadas não é de %.', v_so.service_order_number using errcode = '22023';
    end if;
    v_desc := cardinality(p_eventos) || ' alteração(ões)';
  end if;

  begin
    perform set_config('marineflow.historico_origem', 'restauracao', true);
    perform set_config('marineflow.historico_ator', v_ator::text, true);
    perform set_config('marineflow.historico_motivo',
      left('Restaurado (' || v_desc || ')' || coalesce(': ' || nullif(btrim(p_motivo), ''), ''), 500), true);

    if p_versao is not null then
      -- 1. cabeçalho
      select array_agg(c) into v_cols from unnest(private.historico_restauraveis('service_orders')) c
       where (v_alvo -> 'cabecalho') ? c and not private.historico_igual(v_alvo -> 'cabecalho' -> c, to_jsonb(v_so) -> c);
      perform private.historico_aplicar_update('service_orders', v_so.id, v_alvo -> 'cabecalho', v_cols);

      -- 2. linhas: serviços antes das peças (a peça pode apontar para o serviço)
      foreach v_lista in array array['servicos', 'pecas'] loop
        v_tab := case v_lista when 'pecas' then 'service_order_parts' else 'service_order_services' end;
        for v_item in select x - array['produto', 'sku'] from jsonb_array_elements(coalesce(v_alvo -> v_lista, '[]'::jsonb)) x loop
          v_atual := null;
          execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_tab) into v_atual using (v_item ->> 'id')::uuid;
          if v_atual is null
             and not exists (select 1 from public.service_order_itens_cancelados c where c.id = (v_item ->> 'id')::uuid)
             and exists (select 1 from private.itens_cancelados_retrato x
                          where x.item_id = (v_item ->> 'id')::uuid and x.apagado_em is not null) then
            -- Item cancelado (revisão F2): cancelado e depois excluído de vez; voltar pela versão o traria VIVO (cobrando)
            v_conf := v_conf || jsonb_build_object('item', private.historico_item(v_tab, (v_item ->> 'id')::uuid, null, v_item),
              'motivo', 'foi cancelado e depois excluído de vez: não volta pela versão (inclua de novo, se precisar)');
          elsif v_atual is null then
            v_falha := private.historico_aplicar_insert(v_tab, v_item || jsonb_build_object('service_order_id', v_so.id));
            if v_falha is not null then
              v_conf := v_conf || jsonb_build_object('item', private.historico_item(v_tab, (v_item ->> 'id')::uuid, null, v_item),
                'motivo', 'não voltou: ' || v_falha);
            end if;
          elsif v_atual ->> 'service_order_id' = v_so.id::text then
            select array_agg(c) into v_cols from unnest(private.historico_restauraveis(v_tab)) c
             where v_item ? c and not private.historico_igual(v_item -> c, v_atual -> c);
            perform private.historico_aplicar_update(v_tab, (v_item ->> 'id')::uuid, v_item, v_cols);
          else
            v_conf := v_conf || jsonb_build_object('item', private.historico_item(v_tab, (v_item ->> 'id')::uuid, null, v_item),
              'motivo', 'hoje pertence a outro documento');
          end if;
        end loop;
      end loop;

      -- Item cancelado (revisão F2): o riscado da versão que hoje sumiu (excluído de vez, ou reativado e apagado) não volta
      -- por aqui; vira conflito com a frase (e a mensagem, sem diferença, diz o que fica — não "Nada a mudar").
      select v_conf || coalesce(jsonb_agg(jsonb_build_object(
               'item', case x ->> 'tipo' when 'peca' then 'Peça' else 'Serviço' end || ' "' || coalesce(x ->> 'nome', 'sem nome') || '"',
               'motivo', 'estava cancelado nessa versão e hoje não está mais no documento: o riscado não volta por aqui')), '[]'::jsonb)
        into v_conf
        from jsonb_array_elements(coalesce(v_alvo -> 'cancelados', '[]'::jsonb)) x
       where not exists (select 1 from public.service_order_itens_cancelados c where c.id = (x ->> 'id')::uuid)
         and not exists (select 1 from public.service_order_services s where s.id = (x ->> 'id')::uuid)
         and not exists (select 1 from public.service_order_parts p where p.id = (x ->> 'id')::uuid);

      -- 3. o que não existia na versão sai (peças antes dos serviços), avisando o que vai junto
      for v_tab, v_lista in select * from (values ('service_order_parts', 'pecas'), ('service_order_services', 'servicos')) as t(a, b) loop
        for v_id in execute format(
            'select t.id from public.%I t where t.service_order_id = $1
              and not exists (select 1 from jsonb_array_elements($2) x where (x ->> ''id'')::uuid = t.id)', v_tab)
          using v_so.id, coalesce(v_alvo -> v_lista, '[]'::jsonb)
        loop
          -- Item cancelado (F2, §2.7): na versão ele estava CANCELADO e hoje está ativo. Apagar seria perder a linha (o
          -- cancelado da versão não volta por aqui): fica, com a frase que manda à porta.
          if exists (select 1 from jsonb_array_elements(coalesce(v_alvo -> 'cancelados', '[]'::jsonb)) x
                      where (x ->> 'id')::uuid = v_id) then
            v_conf := v_conf || jsonb_build_object('item', private.historico_item(v_tab, v_id, null, null),
              'motivo', 'estava cancelado nessa versão e hoje está ativo: use Cancelar');
            continue;
          end if;
          v_dep := private.historico_dependencias(v_tab, v_id);
          if v_dep is not null then
            v_avisos := v_avisos || jsonb_build_object('item', private.historico_item(v_tab, v_id, null, null),
              'aviso', 'sai do documento e leva junto: ' || v_dep || ' (isso não volta numa restauração futura)');
          end if;
          execute format('delete from public.%I t where t.id = $1', v_tab) using v_id;
        end loop;
      end loop;
    else
      -- desfazer: do mais novo para o mais velho; só volta o que ainda está como a alteração deixou
      for v_ev in
        select l.* from public.audit_log l where l.id = any (p_eventos) order by l.changed_at desc, l.id desc
      loop
        v_nome := case when v_ev.action = 'versao' then 'Versão ' || v_ev.versao
                       else private.historico_item(v_ev.table_name, v_ev.record_id, v_ev.previous_value, v_ev.new_value) end;
        if not private.historico_desfazivel(v_ev) then
          v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo',
            case when not v_ev.pelo_banco then 'registro antigo ou manual: não guarda o valor de antes'
                 else 'esse tipo de registro não se desfaz (situação, total recalculado, envio, versão...)' end);
          continue;
        end if;
        v_atual := null;
        execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_ev.table_name) into v_atual using v_ev.record_id;
        -- a linha tem de ser deste documento (hoje e no registro)
        if v_atual is not null and v_ev.table_name <> 'service_orders' and v_atual ->> 'service_order_id' <> v_so.id::text then
          v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'hoje pertence a outro documento');
          continue;
        end if;
        if v_ev.table_name = 'service_orders' and v_ev.record_id <> v_so.id then
          v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'é de outro documento');
          continue;
        end if;

        if v_ev.action = 'update' then
          if v_atual is null and exists (select 1 from public.service_order_itens_cancelados c where c.id = v_ev.record_id) then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'está cancelado: reative o item antes de desfazer esta mudança');
            continue;
          end if;
          if v_atual is null then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'o item foi removido depois');
            continue;
          end if;
          v_cols := '{}';
          -- Imposto (01/12/2026): o % e o R$ andam juntos. Se este evento mudou o % e o % ainda está como ele deixou,
          -- desfazê-lo volta também o R$ de antes, mesmo que o recálculo tenha refeito o R$ depois (o R$ mudou POR CAUSA
          -- do %). Sem isso o % voltava a nulo e o R$ calculado ficava como valor fixo.
          v_par_imposto := v_ev.table_name = 'service_orders'
            and v_ev.new_value ? 'tax_pct' and coalesce(v_ev.previous_value, '{}'::jsonb) ? 'tax_pct'
            and private.historico_igual(v_atual -> 'tax_pct', v_ev.new_value -> 'tax_pct');
          for v_k in select key from jsonb_each(v_ev.new_value) loop
            continue when not (v_k = any (private.historico_restauraveis(v_ev.table_name)));
            if not (coalesce(v_ev.previous_value, '{}'::jsonb) ? v_k) then
              v_conf := v_conf || jsonb_build_object('item', v_nome, 'campo', private.historico_rotulo(v_ev.table_name, v_k),
                'motivo', 'o registro não guarda o valor de antes');
            elsif private.historico_igual(v_atual -> v_k, v_ev.new_value -> v_k) then
              v_cols := v_cols || v_k;
            elsif v_k = 'tax_amount' and v_par_imposto then
              v_cols := v_cols || v_k;
            elsif not private.historico_igual(v_atual -> v_k, v_ev.previous_value -> v_k) then
              v_conf := v_conf || jsonb_build_object('item', v_nome, 'campo', private.historico_rotulo(v_ev.table_name, v_k),
                'motivo', 'foi alterado de novo depois; ficou como está');
            end if;
          end loop;
          perform private.historico_aplicar_update(v_ev.table_name, v_ev.record_id, v_ev.previous_value, v_cols);
        elsif v_ev.action = 'insert' then
          if v_atual is null and exists (select 1 from public.service_order_itens_cancelados c where c.id = v_ev.record_id) then
            v_conf := v_conf || jsonb_build_object('item', v_nome,
              'motivo', 'está cancelado (riscado no documento): para tirá-lo de vez, use Excluir de vez');
            continue;
          end if;
          if v_atual is null then
            continue;   -- já não existe: nada a desfazer
          end if;
          if exists (select 1 from unnest(private.historico_restauraveis(v_ev.table_name)) c
                      where v_ev.new_value ? c and not private.historico_igual(v_atual -> c, v_ev.new_value -> c)) then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'foi alterado depois de incluído; ficou como está');
            continue;
          end if;
          v_dep := private.historico_dependencias(v_ev.table_name, v_ev.record_id);
          if v_dep is not null then
            v_avisos := v_avisos || jsonb_build_object('item', v_nome,
              'aviso', 'sai do documento e leva junto: ' || v_dep || ' (isso não volta numa restauração futura)');
          end if;
          execute format('delete from public.%I t where t.id = $1', v_ev.table_name) using v_ev.record_id;
        else  -- delete: volta com o mesmo id
          if v_atual is not null then
            continue;   -- já voltou
          end if;
          if coalesce(v_ev.previous_value ->> 'service_order_id', '') <> v_so.id::text then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'era de outro documento');
            continue;
          end if;
          -- Item cancelado (F2): "excluir de vez" grava um 'delete' do item; desfazê-lo traria o item de volta VIVO
          -- (cobrando), não riscado. Não volta: inclua o item de novo, se for o caso.
          -- (revisão F2: só o evento do próprio "Excluir de vez"; um delete comum do mesmo item segue desfazível)
          if v_ev.table_name in ('service_order_services', 'service_order_parts')
             and v_ev.reason like 'Item cancelado excluído de vez%'
             and exists (select 1 from private.itens_cancelados_retrato x
                          where x.item_id = v_ev.record_id and x.apagado_em is not null) then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo',
              'foi cancelado e depois excluído de vez: não volta pelo desfazer (inclua de novo, se precisar)');
            continue;
          end if;
          v_falha := private.historico_aplicar_insert(v_ev.table_name, v_ev.previous_value);
          if v_falha is not null then
            v_conf := v_conf || jsonb_build_object('item', v_nome, 'motivo', 'não voltou: ' || v_falha);
          end if;
        end if;
      end loop;
    end if;

    -- total pela fórmula única; não pode ficar abaixo do que o cliente já pagou
    perform public.recalc_so_totals(v_so.id);
    select grand_total into v_total from public.service_orders where id = v_so.id;
    select coalesce(sum(r.paid_amount), 0) into v_pago from public.receivables r
     where r.service_order_id = v_so.id and r.status <> 'cancelled';
    if v_total < v_pago - 0.005 then
      raise exception 'Restaurar deixaria o total (%) abaixo do que o cliente já pagou (%).',
        private.historico_valor('grand_total', to_jsonb(v_total)), private.historico_valor('grand_total', to_jsonb(v_pago))
        using errcode = 'P0001';
    end if;

    v_depois := private.documento_retrato(v_so.id);
    v_res := jsonb_build_object(
      'documento', v_so.service_order_number,
      'documento_id', v_so.id,
      'o_que_muda', private.historico_comparar_retratos(v_antes, v_depois),
      'nao_desfeito', v_conf,
      'avisos', v_avisos,
      'total_antes', private.historico_valor('grand_total', v_antes -> 'cabecalho' -> 'grand_total'),
      'total_depois', private.historico_valor('grand_total', v_depois -> 'cabecalho' -> 'grand_total'),
      'pede_nova_assinatura', v_so.signed_at is not null and (select requires_resignature from public.service_orders where id = v_so.id),
      'hash_do_documento', v_hash);

    if p_simular then
      v_simulou := true;
      raise exception using errcode = 'MF001', message = 'simulação';
    end if;

    if (v_res -> 'o_que_muda' ->> 'sem_diferenca')::boolean then
      return v_res || jsonb_build_object('simulacao', false, 'restaurado', false, 'mensagem', case when jsonb_array_length(v_conf) > 0
                     then 'O documento fica como está — ' || (select string_agg(coalesce(n ->> 'item', 'item')
                                                                  || coalesce(' (' || (n ->> 'campo') || ')', '') || ': '
                                                                  || coalesce(n ->> 'motivo', 'mudou depois'), '; ')
                                                             from jsonb_array_elements(v_conf) n) || '.'
                     else 'Nada a mudar: o documento já está assim.' end);
    end if;

    v_versao := private.documento_versionar(v_so.id, 'restaurado');
    perform set_config('marineflow.historico_interno', 'on', true);
    insert into public.audit_log (table_name, record_id, action, changed_by, new_value, reason, doc_tabela, doc_id, ator_id, origem, pelo_banco)
    values ('service_orders', v_so.id, 'restore', coalesce(private.historico_nome(v_ator), 'restauração'),
            jsonb_build_object('de', v_desc, 'versao_nova', v_versao, 'eventos', to_jsonb(p_eventos), 'versao_alvo', p_versao,
                               'nao_desfeito', v_conf, 'avisos', v_avisos),
            nullif(btrim(p_motivo), ''), 'service_orders', v_so.id, v_ator, 'restauracao', true);
    perform set_config('marineflow.historico_interno', '', true);
  exception when sqlstate 'MF001' then
    null;   -- simulação: tudo desfeito; v_res guarda o que aconteceria
  end;

  if v_simulou then
    return v_res || jsonb_build_object('simulacao', true, 'restaurado', false,
      'mensagem', case when (v_res -> 'o_que_muda' ->> 'sem_diferenca')::boolean then case when jsonb_array_length(v_conf) > 0
                     then 'O documento fica como está — ' || (select string_agg(coalesce(n ->> 'item', 'item')
                                                                  || coalesce(' (' || (n ->> 'campo') || ')', '') || ': '
                                                                  || coalesce(n ->> 'motivo', 'mudou depois'), '; ')
                                                             from jsonb_array_elements(v_conf) n) || '.'
                     else 'Nada a mudar: o documento já está assim.' end end);
  end if;
  return v_res || jsonb_build_object('simulacao', false, 'restaurado', true, 'versao_nova', v_versao);
end $function$

;

-- private.historico_retrato_legivel(jsonb): bloco 'cancelados' (nome, quantidade, total, dia) só quando há cancelado
CREATE OR REPLACE FUNCTION private.historico_retrato_legivel(p_ret jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'numero', p_ret ->> 'numero',
    'situacao', private.historico_valor('status', p_ret -> 'cabecalho' -> 'status'),
    'situacao_do_orcamento', private.historico_valor('quote_status', p_ret -> 'cabecalho' -> 'quote_status'),
    'cliente', p_ret -> 'cliente' ->> 'nome',
    'embarcacao', p_ret -> 'embarcacao' ->> 'nome',
    'descricao', p_ret -> 'cabecalho' ->> 'problem_description',
    'relatorio_ao_cliente', p_ret -> 'cabecalho' ->> 'customer_visible_report',
    'condicoes_de_pagamento', p_ret -> 'cabecalho' ->> 'payment_conditions',
    'validade', private.historico_valor('quote_validity_date', p_ret -> 'cabecalho' -> 'quote_validity_date'),
    'pecas', coalesce((select jsonb_agg(jsonb_build_object(
        'nome', coalesce(p ->> 'produto', 'peça'), 'quantidade', (p ->> 'quantity')::numeric,
        'preco_unitario', private.historico_valor('unit_sale_snapshot', p -> 'unit_sale_snapshot'),
        'desconto', private.historico_valor('discount_amount', p -> 'discount_amount'),
        'total', private.historico_valor('line_total_sale', p -> 'line_total_sale')))
      from jsonb_array_elements(p_ret -> 'pecas') p), '[]'::jsonb),
    'servicos', coalesce((select jsonb_agg(jsonb_build_object(
        'nome', s ->> 'name_snapshot', 'quantidade', (s ->> 'quantity')::numeric,
        'preco_unitario', private.historico_valor('unit_price_snapshot', s -> 'unit_price_snapshot'),
        'desconto', private.historico_valor('discount_amount', s -> 'discount_amount'),
        'total', private.historico_valor('line_total', s -> 'line_total')))
      from jsonb_array_elements(p_ret -> 'servicos') s), '[]'::jsonb),
    'totais', jsonb_build_object(
      'mao_de_obra', private.historico_valor('labor_cost_total', p_ret -> 'cabecalho' -> 'labor_cost_total'),
      'pecas', private.historico_valor('parts_cost_total', p_ret -> 'cabecalho' -> 'parts_cost_total'),
      'deslocamento', private.historico_valor('travel_cost_total', p_ret -> 'cabecalho' -> 'travel_cost_total'),
      'desconto', private.historico_valor('discount_amount', p_ret -> 'cabecalho' -> 'discount_amount'),
      'impostos', private.historico_valor('tax_amount', p_ret -> 'cabecalho' -> 'tax_amount'),
      'total', private.historico_valor('grand_total', p_ret -> 'cabecalho' -> 'grand_total')),
    'parcelas', coalesce((select jsonb_agg(jsonb_build_object(
        'descricao', r ->> 'descricao', 'vencimento', private.historico_valor('due_date', r -> 'vencimento'),
        'valor', private.historico_valor('amount', r -> 'valor'), 'situacao', private.historico_valor('status', r -> 'situacao')))
      from jsonb_array_elements(p_ret -> 'parcelas') r), '[]'::jsonb))
    -- Item cancelado (F2, 8b): o riscado da versão, só quando houver (sem a chave o legível de hoje fica igual)
    || coalesce((select jsonb_build_object('cancelados', jsonb_agg(jsonb_build_object(
          'nome', c ->> 'nome', 'quantidade', (c ->> 'quantidade')::numeric,
          'total', private.historico_valor('line_total', c -> 'total'),
          'dia', to_char((c ->> 'cancelado_em')::timestamptz at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'))
          order by c ->> 'ordem_em', c ->> 'id'))
        from jsonb_array_elements(coalesce(p_ret -> 'cancelados', '[]'::jsonb)) c
        having count(*) > 0), '{}'::jsonb);
$function$

;

-- private.audit_log_carimbar(): cancel/reopen de item vindo de fora do banco recusa
CREATE OR REPLACE FUNCTION private.audit_log_carimbar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_ctx record;
begin
  if coalesce(current_setting('marineflow.historico_interno', true), '') <> 'on' then
    -- Linha que NÃO veio do gatilho/das funções do histórico (navegador, edge, RPC antiga): não é prova de nada
    -- que o banco gravou. Ações do histórico, recusadas; o resto entra, mas sem poder se passar por linha do banco
    -- nem se pendurar em outro documento (a restauração só confia em pelo_banco = true).
    if new.action in ('insert', 'delete', 'versao', 'restore') then
      raise exception 'A ação % do histórico é gravada só pelo banco.', new.action using errcode = '42501';
    end if;
    -- Item cancelado (F2, 8c): cancelar/reativar item só a porta grava (o gatilho do histórico, com historico_interno)
    if new.action in ('cancel', 'reopen') and new.table_name in ('service_order_services', 'service_order_parts') then
      raise exception 'Cancelar ou reativar item é gravado só pela porta (Cancelar item).' using errcode = '42501';
    end if;
    new.pelo_banco := false;
    new.versao     := null;
    new.changed_at := clock_timestamp();
    new.xact_id    := pg_current_xact_id();
    if new.table_name = 'service_orders' then
      new.doc_tabela := 'service_orders';
      new.doc_id     := new.record_id;
    else
      new.doc_tabela := null;
      new.doc_id     := null;
    end if;
  end if;

  select * into v_ctx from private.historico_contexto();
  if auth.uid() is not null then
    -- Usuário logado: autor e canal são os da sessão, não o que veio no corpo do insert.
    new.ator_id    := auth.uid();
    new.origem     := v_ctx.origem;
    new.changed_by := coalesce(private.historico_nome(new.ator_id), new.changed_by);
  elsif new.ator_id is null and new.origem is null then
    new.ator_id := v_ctx.ator_id;
    new.origem  := v_ctx.origem;
  end if;

  return new;
end $function$

;

-- public.os_para_agrupar(uuid,uuid,uuid,uuid[]): desagrupar_pendente (frase) com item cancelado depois de agrupar (helper único); pode_desagrupar segue a guarda do Cancelar
CREATE OR REPLACE FUNCTION public.os_para_agrupar(p_vessel_id uuid, p_client_id uuid DEFAULT NULL::uuid, p_autor uuid DEFAULT NULL::uuid, p_incluir uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_autor uuid := coalesce(auth.uid(), p_autor);
  v_barco_id uuid;
  v_barco_nome text;
  v_barco_cliente uuid;
  v_cliente_id uuid;
  v_cliente_nome text;
  v_ativas integer;
  v_os jsonb;
  v_fora jsonb;
  v_agrupados jsonb;
begin
  if v_autor is null then
    raise exception 'Faça login para ver as OS a agrupar.' using errcode = '42501';
  end if;
  if not public.is_admin_or_financial(v_autor) then
    raise exception 'Só administrador ou financeiro pode agrupar OS.' using errcode = '42501';
  end if;
  if p_vessel_id is null then
    raise exception 'Diga de qual embarcação são as OS.' using errcode = '22023';
  end if;

  select v.id, v.name, v.client_id into v_barco_id, v_barco_nome, v_barco_cliente
    from public.vessels v where v.id = p_vessel_id;
  if v_barco_id is null then
    raise exception 'Embarcação não encontrada.' using errcode = 'P0002';
  end if;
  select c.id, c.name into v_cliente_id, v_cliente_nome
    from public.clients c where c.id = coalesce(p_client_id, v_barco_cliente);
  if p_client_id is not null and v_cliente_id is null then
    raise exception 'Cliente não encontrado.' using errcode = 'P0002';
  end if;

  select count(*) into v_ativas
    from public.service_orders so
   where so.vessel_id = p_vessel_id
     and (p_client_id is null or so.client_id = p_client_id)
     and so.status in ('approved', 'scheduled', 'open', 'in_progress', 'awaiting_parts', 'awaiting_client')
     and so.merged_into_id is null;

  select coalesce(jsonb_agg(t.item order by t.criado desc, t.id desc), '[]'::jsonb)
    into v_os
    from (
      select so.id, so.created_at as criado,
             jsonb_build_object(
               'id', so.id,
               'numero', so.service_order_number,
               'criado_em', so.created_at,
               'data', to_char(so.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
               'cliente_id', so.client_id,
               'cliente', c.name,
               'status', so.status,
               -- os rótulos da tela (supabase/functions/_shared/service-order-status.ts)
               'situacao', case so.status
                             when 'scheduled' then 'Agendada'
                             when 'open' then 'Aberta'
                             when 'in_progress' then 'Em andamento'
                             when 'awaiting_parts' then 'Aguardando peças'
                             when 'awaiting_client' then 'Aguardando cliente'
                             when 'approved' then 'Aprovada'
                             else so.status
                           end,
               'total', coalesce(so.grand_total, 0),
               'elegivel', m.motivo is null,
               'motivo', m.motivo,
               'resumo', nullif(left(btrim(regexp_replace(coalesce(so.problem_description, ''), '\s+', ' ', 'g')), 160), ''),
               'tem_deslocamento', (coalesce(so.travel_cost_total, 0) <> 0 or coalesce(so.travel_distance_km, 0) <> 0
                                    or coalesce(so.travel_hours, 0) <> 0 or coalesce(so.ferry_cost, 0) <> 0),
               'assinada', (so.signed_at is not null
                            or exists (select 1 from public.service_order_signatures g where g.service_order_id = so.id)),
               'agendada_para', so.scheduled_start_at,
               'desconto', coalesce(so.discount_amount, 0),
               'comissao_pct', coalesce(so.commission_rate, 0),
               'comissionado', nullif(btrim(coalesce(so.commissioned_person, '')), ''),
               'condicao_pagamento', coalesce(pc.label, nullif(btrim(coalesce(so.payment_conditions, '')), '')),
               'payment_status', so.payment_status,
               'recebiveis', jsonb_build_object('quantidade', rec.qtd, 'total', rec.total, 'pago', rec.pago),
               'tarefas_manuais', (select count(*) from public.agenda_tasks a
                                    where a.related_entity_id = so.id and a.related_entity_type in ('service_order', 'quote')
                                      and a.source <> 'automation' and a.status in ('pending', 'in_progress')),
               'compras', (select count(*) from public.purchase_orders p
                            where p.service_order_id = so.id and p.status is distinct from 'cancelled'),
               'tecnicos', (select count(*) from public.service_order_technicians t where t.service_order_id = so.id),
               'reune', ag.origens
             ) as item
        from public.service_orders so
        left join public.clients c on c.id = so.client_id
        left join public.payment_condition_presets pc on pc.id = so.payment_condition_preset_id
        cross join lateral (select public._os_impedimento_para_agrupar(so.id) as motivo) m
        cross join lateral (
          select count(*) as qtd, coalesce(sum(r.amount), 0) as total, coalesce(sum(r.paid_amount), 0) as pago
            from public.receivables r where r.service_order_id = so.id and r.status is distinct from 'cancelled'
        ) rec
        left join lateral (
          select jsonb_agg(x.numero order by x.ordem) as origens
            from public.orcamento_agrupamentos g
            join public.orcamento_agrupamento_origens x on x.agrupamento_id = g.id
           where g.agrupado_id = so.id and g.desfeito_em is null
        ) ag on true
       where so.id in (
               (select x.id
                  from public.service_orders x
                 where x.vessel_id = p_vessel_id
                   and (p_client_id is null or x.client_id = p_client_id)
                   and x.status in ('approved', 'scheduled', 'open', 'in_progress', 'awaiting_parts', 'awaiting_client')
                   and x.merged_into_id is null
                 order by x.created_at desc, x.id desc
                 limit 20)
               union
               (select x.id
                  from public.service_orders x
                 where x.id = any(coalesce(p_incluir, '{}'::uuid[]))
                   and x.vessel_id = p_vessel_id
                   and (p_client_id is null or x.client_id = p_client_id)
                   and x.status in ('approved', 'scheduled', 'open', 'in_progress', 'awaiting_parts', 'awaiting_client')
                   and x.merged_into_id is null))
    ) t;

  select coalesce(jsonb_agg(t.item order by t.criado desc, t.id desc), '[]'::jsonb)
    into v_fora
    from (
      select so.id, so.created_at as criado,
             jsonb_build_object(
               'numero', so.service_order_number,
               'criado_em', so.created_at,
               'data', to_char(so.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
               'total', coalesce(so.grand_total, 0),
               'por_que', case
                            when so.merged_into_id is not null
                              then 'já agrupada em ' || coalesce(d.service_order_number, 'outra OS')
                            when so.status = 'cancelled' then 'cancelada'
                            when so.status = 'completed' then 'concluída'
                            when so.status = 'invoiced' then 'faturada'
                            else so.status
                          end
             ) as item
        from public.service_orders so
        left join public.service_orders d on d.id = so.merged_into_id
       where so.vessel_id = p_vessel_id
         and (p_client_id is null or so.client_id = p_client_id)
         and so.status <> 'draft'
         and not (so.status in ('approved', 'scheduled', 'open', 'in_progress', 'awaiting_parts', 'awaiting_client')
                  and so.merged_into_id is null)
         -- origens de agrupamento de ORÇAMENTO são orçamentos cancelados: não entram
         and (so.converted_to_os_at is not null or so.status in ('completed', 'invoiced'))
       order by so.created_at desc, so.id desc
       limit 5
    ) t;

  select coalesce(jsonb_agg(t.item order by t.quando desc), '[]'::jsonb)
    into v_agrupados
    from (
      select g.criado_em as quando,
             jsonb_build_object(
               'id', so.id,
               'numero', so.service_order_number,
               'agrupado_em', g.criado_em,
               'data', to_char(g.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
               'total', coalesce(so.grand_total, 0),
               'origens', (select jsonb_agg(x.numero order by x.ordem)
                             from public.orcamento_agrupamento_origens x where x.agrupamento_id = g.id),
               'pode_desagrupar', d.motivo is null,
               'motivo', d.motivo,
               -- Item cancelado (F2, revisão): pode_desagrupar segue a régua da guarda do Cancelar da agrupada (a tela
               -- esconde o Cancelar e mostra o Desagrupar); o cancelado depois de agrupar vai aqui, frase inteira com o número
               -- (rodada 3: a porta já mexeu nas contas depois de agrupar → não dá mais para desagrupar; a frase vem antes)
               'desagrupar_pendente', case when d.motivo is null
                                            and (g.saldo_criado_id is not null
                                                 or exists (select 1 from public.os_agrupamento_movidos mv
                                                             where mv.agrupamento_id = g.id and mv.tabela = 'receivables'))
                                            and exists (select 1 from private.itens_cancelados_retrato x
                                                         where x.service_order_id = so.id and x.cancelado_em > g.criado_em)
                                           then so.service_order_number || ' teve item cancelado depois de agrupar e as contas foram refeitas: não dá mais para desagrupar.'
                                           when d.motivo is null and k.cancelados is not null
                                           then so.service_order_number || ' tem item cancelado depois de agrupar (' || k.cancelados
                                                || '): reative o item antes de desagrupar.' end
             ) as item
        from public.orcamento_agrupamentos g
        join public.service_orders so on so.id = g.agrupado_id
        cross join lateral (select public._os_impedimento_para_desagrupar(so.id) as motivo) d
        cross join lateral (select private._agrupado_cancelado_depois(so.id, g.criado_em) as cancelados) k   -- Item cancelado (F2)
       where g.desfeito_em is null
         and g.tipo = 'os'
         and so.vessel_id = p_vessel_id
         and (p_client_id is null or so.client_id = p_client_id)
    ) t;

  return jsonb_build_object(
    'embarcacao', jsonb_build_object('id', v_barco_id, 'nome', v_barco_nome),
    'cliente', case when v_cliente_id is null then null else jsonb_build_object('id', v_cliente_id, 'nome', v_cliente_nome) end,
    'ordem', 'do mais novo para o mais antigo',
    'ativas', v_ativas,
    'mostrando', jsonb_array_length(v_os),
    'os', v_os,
    'fora_da_lista', v_fora,
    'agrupados_ativos', v_agrupados);
end $function$

;

-- public.orcamentos_para_agrupar(uuid,uuid,uuid,uuid[]): pode_desagrupar = false com item cancelado depois de agrupar (helper único)
CREATE OR REPLACE FUNCTION public.orcamentos_para_agrupar(p_vessel_id uuid, p_client_id uuid DEFAULT NULL::uuid, p_autor uuid DEFAULT NULL::uuid, p_incluir uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_autor uuid := coalesce(auth.uid(), p_autor);
  v_barco_id uuid;
  v_barco_nome text;
  v_barco_cliente uuid;
  v_cliente_id uuid;
  v_cliente_nome text;
  v_em_aberto integer;
  v_orcamentos jsonb;
  v_fora jsonb;
  v_agrupados jsonb;
begin
  if v_autor is null then
    raise exception 'Faça login para ver os orçamentos a agrupar.' using errcode = '42501';
  end if;
  if not public.is_admin_or_financial(v_autor) then
    raise exception 'Só administrador ou financeiro pode agrupar orçamentos.' using errcode = '42501';
  end if;
  if p_vessel_id is null then
    raise exception 'Diga de qual embarcação são os orçamentos.' using errcode = '22023';
  end if;

  select v.id, v.name, v.client_id into v_barco_id, v_barco_nome, v_barco_cliente
    from public.vessels v where v.id = p_vessel_id;
  if v_barco_id is null then
    raise exception 'Embarcação não encontrada.' using errcode = 'P0002';
  end if;
  select c.id, c.name into v_cliente_id, v_cliente_nome
    from public.clients c where c.id = coalesce(p_client_id, v_barco_cliente);
  if p_client_id is not null and v_cliente_id is null then
    raise exception 'Cliente não encontrado.' using errcode = 'P0002';
  end if;

  -- Quantos estão em aberto (a lista mostra os 20 mais novos + os pedidos: o assistente avisa se cortou)
  select count(*) into v_em_aberto
    from public.service_orders so
   where so.vessel_id = p_vessel_id
     and (p_client_id is null or so.client_id = p_client_id)
     and so.status = 'draft'
     and so.converted_to_os_at is null
     and so.merged_into_id is null;

  -- Os orçamentos em aberto, do mais novo para o mais antigo. O motivo segue a ordem de
  -- _agrupar_orcamentos_montar: reprovado, cadastro genérico, assinado, repasse do cartão, vínculos, total
  -- desatualizado.
  select coalesce(jsonb_agg(t.item order by t.criado desc, t.id desc), '[]'::jsonb)
    into v_orcamentos
    from (
      select so.id, so.created_at as criado,
             jsonb_build_object(
               'id', so.id,
               'numero', so.service_order_number,
               'criado_em', so.created_at,
               'data', to_char(so.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
               'atualizado_em', so.updated_at,
               'cliente_id', so.client_id,
               'cliente', c.name,
               'total', coalesce(so.grand_total, 0),
               'quote_status', coalesce(so.quote_status, 'draft'),
               -- os rótulos da tela (src/lib/constants.ts, quoteStatusConfig)
               'situacao', case coalesce(so.quote_status, 'draft')
                             when 'draft' then 'Em elaboração'
                             when 'sent' then 'Enviado'
                             when 'awaiting_approval' then 'Aguardando aprovação'
                             when 'approved' then 'Aprovado'
                             when 'awaiting_deposit' then 'Aguardando sinal'
                             when 'rejected' then 'Reprovado'
                             else so.quote_status
                           end,
               'reprovado', coalesce(so.quote_status, '') = 'rejected',
               -- só a data registrada da reprovação; null = não registrada
               'reprovado_em', case when so.quote_status = 'rejected' then rep.quando end,
               'reprovado_em_data', case when so.quote_status = 'rejected' and rep.quando is not null
                                         then to_char(rep.quando at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') end,
               'elegivel', m.motivo is null,
               'motivo', m.motivo,
               'impedimento_se_voltar', case when so.quote_status = 'rejected' then o.outro end,
               'resumo', nullif(left(btrim(regexp_replace(coalesce(so.problem_description, ''), '\s+', ' ', 'g')), 160), ''),
               'tem_deslocamento', (coalesce(so.travel_cost_total, 0) <> 0 or coalesce(so.travel_distance_km, 0) <> 0
                                    or coalesce(so.travel_hours, 0) <> 0 or coalesce(so.ferry_cost, 0) <> 0),
               'desconto', coalesce(so.discount_amount, 0),
               'imposto', coalesce(so.tax_amount, 0),
               'comissao_pct', coalesce(so.commission_rate, 0),
               'comissionado', nullif(btrim(coalesce(so.commissioned_person, '')), ''),
               'condicao_pagamento', coalesce(pc.label, nullif(btrim(coalesce(so.payment_conditions, '')), '')),
               'reune', ag.origens
             ) as item
        from public.service_orders so
        left join public.clients c on c.id = so.client_id
        left join public.payment_condition_presets pc on pc.id = so.payment_condition_preset_id
        cross join lateral (
          select (so.signed_at is not null
                  or exists (select 1 from public.service_order_signatures g where g.service_order_id = so.id)) as assinado,
                 public._orcamento_vinculos_que_prendem(so.id) as vinculos,
                 (select k.grand_total from public.calc_so_totals(so.id) k) as calculado
        ) v
        cross join lateral (
          select case
                   when coalesce(c.generico, false)
                     then format('o cadastro %s é genérico, sem CPF/CNPJ: não entra em agrupamento', c.name)
                   when v.assinado then 'assinado pelo cliente'
                   when coalesce(so.card_fee_passthrough_enabled, false) then 'repassa a taxa do cartão'
                   when coalesce(v.vinculos, '') <> '' then 'ligado a: ' || v.vinculos
                   when abs(coalesce(so.grand_total, 0) - coalesce(v.calculado, 0)) > 0.005 then 'total gravado desatualizado'
                 end as outro
        ) o
        cross join lateral (
          select case when so.quote_status = 'rejected' then 'reprovado pelo cliente (desistência)' else o.outro end as motivo
        ) m
        left join lateral (
          select max(a.changed_at) as quando
            from public.audit_log a
           where a.table_name = 'service_orders'
             and a.record_id = so.id
             and a.action = 'update'
             and a.new_value ->> 'quote_status' = 'rejected'
        ) rep on so.quote_status = 'rejected'
        left join lateral (
          select jsonb_agg(x.numero order by x.ordem) as origens
            from public.orcamento_agrupamentos g
            join public.orcamento_agrupamento_origens x on x.agrupamento_id = g.id
           where g.agrupado_id = so.id and g.desfeito_em is null
        ) ag on true
       where so.id in (
               (select x.id
                  from public.service_orders x
                 where x.vessel_id = p_vessel_id
                   and (p_client_id is null or x.client_id = p_client_id)
                   and x.status = 'draft'
                   and x.converted_to_os_at is null
                   and x.merged_into_id is null
                 order by x.created_at desc, x.id desc
                 limit 20)
               union
               (select x.id
                  from public.service_orders x
                 where x.id = any(coalesce(p_incluir, '{}'::uuid[]))
                   and x.vessel_id = p_vessel_id
                   and (p_client_id is null or x.client_id = p_client_id)
                   and x.status = 'draft'
                   and x.converted_to_os_at is null
                   and x.merged_into_id is null))
    ) t;

  -- Os mais recentes que NÃO estão em aberto: "os N últimos" pula esses — o dono pode estar contando com eles
  select coalesce(jsonb_agg(t.item order by t.criado desc, t.id desc), '[]'::jsonb)
    into v_fora
    from (
      select so.id, so.created_at as criado,
             jsonb_build_object(
               'numero', so.service_order_number,
               'criado_em', so.created_at,
               'data', to_char(so.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
               'total', coalesce(so.grand_total, 0),
               'por_que', case
                            when so.merged_into_id is not null
                              then 'já agrupado em ' || coalesce(d.service_order_number, 'outro orçamento')
                            when so.status = 'cancelled' then 'cancelado'
                            -- fora de rascunho é OS (há antigas sem converted_to_os_at: ORÇ-00070, concluída)
                            else 'virou OS'
                          end
             ) as item
        from public.service_orders so
        left join public.service_orders d on d.id = so.merged_into_id
       where so.vessel_id = p_vessel_id
         and (p_client_id is null or so.client_id = p_client_id)
         and not (so.status = 'draft' and so.converted_to_os_at is null and so.merged_into_id is null)
       order by so.created_at desc, so.id desc
       limit 5
    ) t;

  -- Agrupados ainda ativos desta embarcação (o que o desagrupar desfaz)
  select coalesce(jsonb_agg(t.item order by t.quando desc), '[]'::jsonb)
    into v_agrupados
    from (
      select g.criado_em as quando,
             jsonb_build_object(
               'id', so.id,
               'numero', so.service_order_number,
               'agrupado_em', g.criado_em,
               'data', to_char(g.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'),
               'total', coalesce(so.grand_total, 0),
               'origens', (select jsonb_agg(x.numero order by x.ordem)
                             from public.orcamento_agrupamento_origens x where x.agrupamento_id = g.id),
               'pode_desagrupar', so.status = 'draft' and so.converted_to_os_at is null and so.merged_into_id is null
                                  and so.signed_at is null
                                  and not exists (select 1 from public.service_order_signatures s where s.service_order_id = so.id)
                                  and public._orcamento_vinculos_que_prendem(so.id) = ''
                                  and private._agrupado_cancelado_depois(so.id, g.criado_em) is null,   -- Item cancelado (F2)
               'motivo', case
                           when so.merged_into_id is not null then 'foi agrupado de novo em outro orçamento: desagrupe aquele primeiro'
                           when so.status <> 'draft' or so.converted_to_os_at is not null then 'já virou OS ou foi cancelado'
                           when so.signed_at is not null
                                or exists (select 1 from public.service_order_signatures s where s.service_order_id = so.id)
                             then 'assinado pelo cliente'
                           when public._orcamento_vinculos_que_prendem(so.id) <> ''
                             then 'ligado a: ' || public._orcamento_vinculos_que_prendem(so.id)
                           when private._agrupado_cancelado_depois(so.id, g.criado_em) is not null
                             then 'tem item cancelado depois de agrupar (' || private._agrupado_cancelado_depois(so.id, g.criado_em)
                                  || '): reative o item antes de desagrupar'
                         end
             ) as item
        from public.orcamento_agrupamentos g
        join public.service_orders so on so.id = g.agrupado_id
       where g.desfeito_em is null
         and g.tipo = 'orcamento'
         and so.vessel_id = p_vessel_id
         and (p_client_id is null or so.client_id = p_client_id)
    ) t;

  return jsonb_build_object(
    'embarcacao', jsonb_build_object('id', v_barco_id, 'nome', v_barco_nome),
    'cliente', case when v_cliente_id is null then null else jsonb_build_object('id', v_cliente_id, 'nome', v_cliente_nome) end,
    'ordem', 'do mais novo para o mais antigo',
    'em_aberto', v_em_aberto,
    'mostrando', jsonb_array_length(v_orcamentos),
    'orcamentos', v_orcamentos,
    'fora_da_lista', v_fora,
    'agrupados_ativos', v_agrupados);
end $function$

;

-- public._desagrupar_os_desfazer(uuid,uuid): a recusa do cancelado depois de agrupar pelo helper único
CREATE OR REPLACE FUNCTION public._desagrupar_os_desfazer(p_agrupado uuid, p_autor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ag public.service_orders;
  v_grupo public.orcamento_agrupamentos;
  v_bloqueio text;
  v_quem text;
  v_numeros text[];
  v_ids uuid[];
  v_qtd integer;
  v_motivo text;
  n_envios integer := 0;
  n_reativados integer := 0;
  n_devolvidos integer := 0;
  n_x integer;
  o record;
  m record;
  v_produto uuid;
  -- PÓS-MERGE: (C) a resposta da porta (o status de cada origem volta por ela).
  v_porta jsonb;
  -- PÓS-MERGE: fim
begin
  if p_autor is null then
    raise exception 'Faça login para desagrupar OS.' using errcode = '42501';
  end if;
  if not public.is_admin_or_financial(p_autor) then
    raise exception 'Só administrador ou financeiro pode desagrupar OS.' using errcode = '42501';
  end if;
  if p_agrupado is null then
    raise exception 'Escolha a OS agrupada.' using errcode = '22023';
  end if;

  select so.* into v_ag from public.service_orders so where so.id = p_agrupado for update;
  if v_ag.id is null then
    raise exception 'OS não encontrada. Recarregue a tela.' using errcode = 'P0002';
  end if;

  select g.* into v_grupo from public.orcamento_agrupamentos g
   where g.agrupado_id = p_agrupado and g.desfeito_em is null and g.tipo = 'os'
   for update;
  if v_grupo.id is null then
    raise exception '% não é uma OS agrupada (ou já foi desagrupada).', v_ag.service_order_number
      using errcode = '22023';
  end if;

  v_bloqueio := public._os_impedimento_para_desagrupar(p_agrupado);
  if v_bloqueio is not null then
    raise exception '%', v_bloqueio using errcode = '22023';
  end if;

  -- Item cancelado (F1): o cancelado na agrupada ficaria para trás, e desagrupar ressuscitaria o item vivo na original.
  -- A recusa fica aqui, no desagrupar de verdade, e não em _os_impedimento_para_desagrupar: o gatilho
  -- _os_agrupada_guarda_destino usa o impedimento para deixar cancelar a agrupada direto, e esta recusa se desfaz (reativar).
  -- Item cancelado (F2, rodada 3): a porta cancelou item aqui DEPOIS de agrupar (mesmo que reativado) e o agrupar moveu
  -- conta ou lançou saldo: as contas foram refeitas e não voltam certas às OS de origem — desagrupar fica impossível
  -- (a G17 da porta só deixa cancelar quando o desagrupar já estava impedido; se o impedimento era passageiro, é aqui)
  if (v_grupo.saldo_criado_id is not null
      or exists (select 1 from public.os_agrupamento_movidos mv where mv.agrupamento_id = v_grupo.id and mv.tabela = 'receivables'))
     and exists (select 1 from private.itens_cancelados_retrato x
                  where x.service_order_id = p_agrupado and x.cancelado_em > v_grupo.criado_em) then
    raise exception '% teve item cancelado depois de agrupar e as contas foram refeitas: não dá mais para desagrupar (as contas não voltariam certas às OS de origem).',
      v_ag.service_order_number using errcode = '22023';
  end if;
  v_bloqueio := private._agrupado_cancelado_depois(p_agrupado, v_grupo.criado_em);   -- F2: o helper único
  if v_bloqueio is not null then
    raise exception '% tem item cancelado depois de agrupar (%): reative o item antes de desagrupar.',
      v_ag.service_order_number, v_bloqueio using errcode = '22023';
  end if;

  -- Trava as origens (mesma ordem do agrupar) e confere que seguem presas a esta agrupada
  select array_agg(t.id) into v_ids
    from (select so.id from public.service_orders so
            join public.orcamento_agrupamento_origens x on x.origem_id = so.id and x.agrupamento_id = v_grupo.id
           order by so.id for update of so) t;
  select count(*) into v_qtd from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  if coalesce(cardinality(v_ids), 0) <> v_qtd or v_qtd = 0 then
    raise exception 'Alguma OS original deste agrupamento não existe mais. Nada foi desfeito.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.service_orders so where so.id = any(v_ids)
              and (so.merged_into_id is distinct from v_ag.id or so.status <> 'cancelled')) then
    raise exception 'As originais de % não estão mais como o agrupamento deixou. Nada foi desfeito.',
      v_ag.service_order_number using errcode = '22023';
  end if;

  select array_agg(x.numero order by x.ordem) into v_numeros
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  select u.full_name into v_quem from public.app_users u where u.id = p_autor;
  v_motivo := 'Desagrupada em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
           || ' por ' || coalesce(v_quem, 'sistema') || ': voltaram a valer ' || array_to_string(v_numeros, ', ');

  -- Auditoria antes de mexer (guarda o "antes")
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason,
                                triggered_by_table, triggered_by_id)
  select 'service_orders', x.origem_id, 'reopen', coalesce(v_quem, 'sistema'),
         jsonb_build_object('status', 'cancelled', 'merged_into_id', v_ag.id, 'merged_into_number', v_ag.service_order_number),
         jsonb_build_object('status', x.status_antes, 'quote_status', x.quote_status_antes, 'link_publico', 'religado'),
         'Desagrupada de ' || v_ag.service_order_number, 'service_orders', v_ag.id
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason)
  values ('service_orders', v_ag.id, 'cancel', coalesce(v_quem, 'sistema'),
          jsonb_build_object('status', v_ag.status, 'quote_status', v_ag.quote_status, 'grand_total', v_ag.grand_total),
          jsonb_build_object('status', 'cancelled', 'desagrupado', to_jsonb(v_numeros), 'link_publico', 'desligado'),
          v_motivo);

  perform set_config('marineflow.agrupar_orcamentos', 'on', true);
  -- Origens PRIMEIRO (limpar merged_into_id): a guarda do recebível recusa recebível em origem agrupada
  for o in select x.* from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id order by x.ordem loop
    update public.service_orders so
       set
           -- PÓS-MERGE: (C) o status não muda aqui: volta pela porta única (os_transicionar_status, via desagrupar), logo depois
           -- deste laço, com a OS já fora do agrupamento.
           -- PÓS-MERGE: fim
           quote_status = o.quote_status_antes,
           cancelled_at = o.cancelled_at_antes,
           cancellation_reason = o.cancellation_reason_antes,
           share_token = coalesce(o.share_token_antes, gen_random_uuid()),
           merged_into_id = null
     where so.id = o.origem_id;
  end loop;
  -- PÓS-MERGE: (C) o status de antes de cada origem volta pela porta única (via desagrupar, só com a chave desta OS); a porta
  -- recusar = nada é desfeito.
  for o in select x.* from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id order by x.ordem loop
    perform set_config('marineflow.desagrupar_os', o.origem_id::text, true);
    v_porta := public.os_transicionar_status(o.origem_id, coalesce(o.status_antes, 'approved'), 'desagrupar', null, p_autor);
    perform set_config('marineflow.desagrupar_os', '', true);
    if not coalesce((v_porta ->> 'ok')::boolean, false) then
      raise exception 'A porta do status não devolveu a % (%). Nada foi desfeito.', o.numero, coalesce(v_porta ->> 'texto', '?')
        using errcode = '22023';
    end if;
  end loop;
  -- PÓS-MERGE: fim

  -- Cada registro movido volta à sua OS (só se ainda está na agrupada; vínculo a linha volta à linha original)
  for m in select x.* from public.os_agrupamento_movidos x where x.agrupamento_id = v_grupo.id
            order by x.tabela, x.coluna, x.registro_id loop
    if m.valor_antes is not null then
      execute format('update public.%I x set %I = $1 where x.id = $2', m.tabela, m.coluna)
        using m.valor_antes, m.registro_id;
    else
      execute format('update public.%I x set %I = $1 where x.id = $2 and x.%I = $3', m.tabela, m.coluna, m.coluna)
        using m.origem_id, m.registro_id, v_ag.id;
    end if;
    get diagnostics n_x = row_count;
    n_devolvidos := n_devolvidos + n_x;
  end loop;

  -- Lançamento do extrato conciliado na agrupada DEPOIS de agrupar, pagando um recebível que acabou de voltar
  -- (o Pix do saldo conciliado na OS-N): segue o recebível — senão o extrato diria "conciliado com a OS-N
  -- (cancelada)". O impedimento já garantiu que os demais lançamentos conciliados na agrupada vieram das origens.
  update public.bank_transactions t
     set reconciled_service_order_id = r.service_order_id
    from public.payments p
    join public.receivables r on r.id = p.receivable_id
   where (t.reconciled_payment_id = p.id or p.bank_transaction_id = t.id)
     and t.reconciled_service_order_id = v_ag.id
     and r.service_order_id is not null and r.service_order_id <> v_ag.id;
  get diagnostics n_x = row_count;
  n_devolvidos := n_devolvidos + n_x;

  -- Origem que esperava o sinal (awaiting_deposit) e cujo sinal, movido, foi pago na agrupada: o gatilho
  -- handle_quote_deposit_payment só age quando o recebível MUDA de situação, então quem acerta é aqui.
  update public.service_orders so
     set quote_status = 'approved'
   where so.id = any(v_ids) and so.quote_status = 'awaiting_deposit'
     and exists (select 1 from public.receivables x where x.service_order_id = so.id and x.is_deposit
                   and x.status in ('paid', 'partially_paid'));

  -- O saldo que o agrupar lançou não tem original: cancelado (o impedimento garantiu que nada foi pago nele)
  if v_grupo.saldo_criado_id is not null then
    update public.receivables x
       set status = 'cancelled',
           notes = concat_ws(E'\n', x.notes, 'Cancelado: ' || v_ag.service_order_number || ' desagrupada.')
     where x.id = v_grupo.saldo_criado_id and x.status is distinct from 'cancelled';
  end if;

  -- Agrupada: cancelada como histórico, link desligado (a guarda da agrupada deixa passar só aqui)
  update public.service_orders so
     set status = 'cancelled',
         cancelled_at = now(),
         cancellation_reason = v_motivo,
         share_token = null
   where so.id = v_ag.id;
  -- PÓS-MERGE: (C) a agenda: a agrupada sai do plano como as originais saíram no agrupar (os_saiu); o material volta com os
  -- outros registros movidos (o laço acima) e as originais entram no próximo planejamento.
  perform public._agenda_os_saiu_por_agrupar(v_ag.id, null,
    format('Tirei do plano a %s, desagrupada (voltaram a valer %s): saíram {dias}. As originais entram no próximo planejamento.',
           v_ag.service_order_number, array_to_string(v_numeros, ', ')), p_autor);
  -- PÓS-MERGE: fim
  perform set_config('marineflow.agrupar_orcamentos', '', true);

  -- Totais das origens pelo banco (alguém pode ter mexido numa linha enquanto estavam canceladas; numa
  -- original assinada, só um total que MUDOU de fato supera a assinatura — e aí ela tem mesmo de ser refeita)
  for o in select x.origem_id from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id loop
    perform public.recalc_so_totals(o.origem_id);
    perform public._os_recalcular_payment_status(o.origem_id);
  end loop;
  perform public._os_recalcular_payment_status(v_ag.id);

  if public.stock_model_v2_on() then
    for v_produto in
      select distinct p.product_id from public.service_order_parts p
       where p.service_order_id = any(v_ids || v_ag.id) and p.product_id is not null
    loop
      perform public.recompute_product_reservations(v_produto);
    end loop;
  end if;

  -- Envios agendados das origens que o agrupar cancelou voltam (o link voltou), se a hora ainda não passou
  update public.whatsapp_scheduled_sends w
     set status = 'pending', last_error = null, updated_at = now()
   where w.service_order_id = any(v_ids) and w.status = 'cancelled'
     and w.last_error = 'Cancelado: OS agrupada em ' || v_ag.service_order_number
     and w.next_run_at > now();
  get diagnostics n_reativados = row_count;

  -- Lembrete de cobrança criado na agrupada DEPOIS de agrupar para um recebível que voltou: acompanha o
  -- recebível (o cliente continua sendo cobrado). Os de link da agrupada, e os do saldo cancelado, morrem.
  update public.whatsapp_scheduled_sends w
     set service_order_id = r.service_order_id, updated_at = now()
    from public.receivables r
   where w.receivable_id = r.id and w.service_order_id = v_ag.id
     and w.status in ('pending', 'processing')
     and r.service_order_id is not null and r.service_order_id <> v_ag.id
     and r.status is distinct from 'cancelled';
  get diagnostics n_x = row_count;
  n_devolvidos := n_devolvidos + n_x;

  update public.whatsapp_scheduled_sends w
     set status = 'cancelled', last_error = 'Cancelado: OS desagrupada', updated_at = now()
   where w.service_order_id = v_ag.id and w.status in ('pending', 'processing');
  get diagnostics n_envios = row_count;

  update public.orcamento_agrupamentos g
     set desfeito_em = now(), desfeito_por = p_autor
   where g.id = v_grupo.id;

  return jsonb_build_object(
    'agrupado_id', v_ag.id, 'agrupado', v_ag.service_order_number,
    'origens', to_jsonb(v_numeros), 'origens_ids', (select to_jsonb(array_agg(x.origem_id order by x.ordem))
                                                      from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id),
    'registros_devolvidos', n_devolvidos,
    'envios_cancelados', n_envios, 'envios_reativados', n_reativados);
end $function$

;

-- public._desagrupar_orcamentos_desfazer(uuid,uuid): a recusa do cancelado depois de agrupar pelo helper único
CREATE OR REPLACE FUNCTION public._desagrupar_orcamentos_desfazer(p_agrupado uuid, p_autor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ag public.service_orders;
  v_grupo public.orcamento_agrupamentos;
  v_destino text;
  v_bloqueios text;
  v_quem text;
  v_numeros text[];
  v_ids uuid[];
  v_qtd integer;
  v_motivo text;
  n_envios integer := 0;
  n_reativados integer := 0;
  o record;
begin
  if p_autor is null then
    raise exception 'Faça login para desagrupar orçamentos.' using errcode = '42501';
  end if;
  if not public.is_admin_or_financial(p_autor) then
    raise exception 'Só administrador ou financeiro pode desagrupar orçamentos.' using errcode = '42501';
  end if;
  if p_agrupado is null then
    raise exception 'Escolha o orçamento agrupado.' using errcode = '22023';
  end if;

  select so.* into v_ag from public.service_orders so where so.id = p_agrupado for update;
  if v_ag.id is null then
    raise exception 'Orçamento não encontrado. Recarregue a tela.' using errcode = 'P0002';
  end if;

  select g.* into v_grupo from public.orcamento_agrupamentos g
   where g.agrupado_id = p_agrupado and g.desfeito_em is null
   for update;
  if v_grupo.id is null then
    raise exception '% não é um orçamento agrupado (ou já foi desagrupado).', v_ag.service_order_number
      using errcode = '22023';
  end if;

  -- O agrupado precisa ainda ser um orçamento em aberto, sem nada preso a ele
  if v_ag.merged_into_id is not null then
    select d.service_order_number into v_destino from public.service_orders d where d.id = v_ag.merged_into_id;
    raise exception '% foi agrupado de novo em %. Desagrupe % primeiro.',
      v_ag.service_order_number, coalesce(v_destino, 'outro orçamento'), coalesce(v_destino, 'esse')
      using errcode = '22023';
  end if;
  if v_ag.status <> 'draft' or v_ag.converted_to_os_at is not null then
    raise exception '% não é mais um orçamento em aberto (já virou OS ou foi cancelado): não dá mais para desagrupar.',
      v_ag.service_order_number using errcode = '22023';
  end if;
  if v_ag.signed_at is not null
     or exists (select 1 from public.service_order_signatures g where g.service_order_id = v_ag.id) then
    raise exception '% já foi assinado pelo cliente: não dá para desagrupar.', v_ag.service_order_number
      using errcode = '22023';
  end if;
  v_bloqueios := public._orcamento_vinculos_que_prendem(v_ag.id);
  if v_bloqueios <> '' then
    raise exception '% está ligado a: %. Resolva isso antes de desagrupar.', v_ag.service_order_number, v_bloqueios
      using errcode = '22023';
  end if;
  -- Item cancelado (F1): o cancelado no agrupado ficaria para trás, e desagrupar devolveria a original com o item
  -- recusado vivo (cobrando no total e com o envio reagendado). Recusa antes de mexer em qualquer coisa.
  v_motivo := private._agrupado_cancelado_depois(p_agrupado, v_grupo.criado_em);   -- F2: o helper único
  if v_motivo is not null then
    raise exception '% tem item cancelado depois de agrupar (%): reative o item antes de desagrupar.',
      v_ag.service_order_number, v_motivo using errcode = '22023';
  end if;

  -- Trava as origens (mesma ordem do agrupar) e confere que seguem presas a este agrupado
  select array_agg(t.id) into v_ids
    from (select so.id from public.service_orders so
            join public.orcamento_agrupamento_origens x on x.origem_id = so.id and x.agrupamento_id = v_grupo.id
           order by so.id for update of so) t;
  select count(*) into v_qtd from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  if coalesce(cardinality(v_ids), 0) <> v_qtd or v_qtd = 0 then
    raise exception 'Algum orçamento original deste agrupamento não existe mais. Nada foi desfeito.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.service_orders so where so.id = any(v_ids)
              and (so.merged_into_id is distinct from v_ag.id or so.status <> 'cancelled')) then
    raise exception 'Os originais de % não estão mais como o agrupamento deixou. Nada foi desfeito.',
      v_ag.service_order_number using errcode = '22023';
  end if;

  select array_agg(x.numero order by x.ordem) into v_numeros
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  select u.full_name into v_quem from public.app_users u where u.id = p_autor;
  v_motivo := 'Desagrupado em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
           || ' por ' || coalesce(v_quem, 'sistema') || ': voltou a ser ' || array_to_string(v_numeros, ', ');

  -- Auditoria antes de mexer (guarda o "antes")
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason,
                                triggered_by_table, triggered_by_id)
  select 'service_orders', x.origem_id, 'reopen', coalesce(v_quem, 'sistema'),
         jsonb_build_object('status', 'cancelled', 'merged_into_id', v_ag.id, 'merged_into_number', v_ag.service_order_number),
         jsonb_build_object('status', 'draft', 'quote_status', x.quote_status_antes, 'link_publico', 'religado'),
         'Desagrupado de ' || v_ag.service_order_number, 'service_orders', v_ag.id
    from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id;
  insert into public.audit_log (table_name, record_id, action, changed_by, previous_value, new_value, reason)
  values ('service_orders', v_ag.id, 'cancel', coalesce(v_quem, 'sistema'),
          jsonb_build_object('status', v_ag.status, 'quote_status', v_ag.quote_status, 'grand_total', v_ag.grand_total),
          jsonb_build_object('status', 'cancelled', 'desagrupado', to_jsonb(v_numeros), 'link_publico', 'desligado'),
          v_motivo);

  -- Origens: voltam como estavam (situação, link, cancelamento)
  perform set_config('marineflow.agrupar_orcamentos', 'on', true);
  for o in select x.* from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id order by x.ordem loop
    update public.service_orders so
       set status = 'draft',
           quote_status = o.quote_status_antes,
           -- F5 (P9): o Reprovado volta com o motivo de antes do reabrir (motivo_perda_antes, que _agrupar_orcamentos_reabrindo
           -- guarda); sem ele (reaberto antes da P9), como os antigos: 'sem_motivo_antigo', por 'migracao'. O CHECK
           -- service_orders_rejeitado_tem_motivo exige o motivo, e o gatilho da P2 só carimba a hora que vier nula.
           motivo_perda = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                then coalesce(o.motivo_perda_antes ->> 'motivo_perda', 'sem_motivo_antigo')
                                else so.motivo_perda end),
           motivo_perda_por = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                    then (case when o.motivo_perda_antes ->> 'motivo_perda' is null then 'migracao'
                                               else o.motivo_perda_antes ->> 'motivo_perda_por' end)
                                    else so.motivo_perda_por end),
           motivo_perda_em = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                   then (o.motivo_perda_antes ->> 'motivo_perda_em')::timestamptz
                                   else so.motivo_perda_em end),
           motivo_perda_nota = (case when o.quote_status_antes = 'rejected' and so.motivo_perda is null
                                     then o.motivo_perda_antes ->> 'motivo_perda_nota'
                                     else so.motivo_perda_nota end),
           cancelled_at = o.cancelled_at_antes,
           cancellation_reason = o.cancellation_reason_antes,
           share_token = coalesce(o.share_token_antes, gen_random_uuid()),
           merged_into_id = null
     where so.id = o.origem_id;
  end loop;
  -- Agrupado: cancelado como histórico, link desligado (a guarda do agrupado deixa passar só aqui)
  update public.service_orders so
     set status = 'cancelled',
         cancelled_at = now(),
         cancellation_reason = v_motivo,
         share_token = null
   where so.id = v_ag.id;
  perform set_config('marineflow.agrupar_orcamentos', '', true);

  -- Totais das origens pelo banco (alguém pode ter mexido numa linha enquanto estavam canceladas)
  for o in select x.origem_id from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id loop
    perform public.recalc_so_totals(o.origem_id);
  end loop;

  -- Envios agendados das origens que o agrupar cancelou voltam (o link deles voltou), se a hora ainda não
  -- passou. O número do agrupado não muda enquanto o desagrupar é possível: o texto casa exatamente.
  update public.whatsapp_scheduled_sends w
     set status = 'pending', last_error = null, updated_at = now()
   where w.service_order_id = any(v_ids) and w.status = 'cancelled'
     and w.last_error = 'Cancelado: orçamento agrupado em ' || v_ag.service_order_number
     and w.next_run_at > now();
  get diagnostics n_reativados = row_count;

  update public.whatsapp_scheduled_sends w
     set status = 'cancelled', last_error = 'Cancelado: orçamento desagrupado', updated_at = now()
   where w.service_order_id = v_ag.id and w.status in ('pending', 'processing');
  get diagnostics n_envios = row_count;

  update public.orcamento_agrupamentos g
     set desfeito_em = now(), desfeito_por = p_autor
   where g.id = v_grupo.id;

  return jsonb_build_object(
    'agrupado_id', v_ag.id, 'agrupado', v_ag.service_order_number,
    'origens', to_jsonb(v_numeros), 'origens_ids', (select to_jsonb(array_agg(x.origem_id order by x.ordem))
                                                      from public.orcamento_agrupamento_origens x where x.agrupamento_id = v_grupo.id),
    'envios_cancelados', n_envios, 'envios_reativados', n_reativados);
end $function$

;

-- private.os_recebiveis_redistribuir(uuid,numeric,uuid): com a porta (marineflow.recebivel_zerado = 'cancelar'), a conta zerada vai a 'cancelled' e a cobrança aberta dela também
CREATE OR REPLACE FUNCTION private.os_recebiveis_redistribuir(p_os uuid, p_total_antes numeric, p_ator uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Item cancelado (F2, 3.5): só a porta liga; fora dela a conta zerada continua recusando (MF003)
  v_zerar boolean := coalesce(current_setting('marineflow.recebivel_zerado', true), '') = 'cancelar';
  v_canc boolean[];
  v_fechadas integer;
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
    -- (revisão F2: também sem conta viva quando a OS já teve conta — todas canceladas, ex.: o item cancelado levou a única;
    -- rodada 2: só quando o total SOBE — na descida a frase "o total subiu" seria falsa e não há perda nova)
    if (v_vivas > 0 and v_completa
        or v_vivas = 0 and v_novo > v_antes + 0.01
           and exists (select 1 from public.receivables r where r.service_order_id = p_os))
       and v_novo > v_soma + 0.01 then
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
    if not v_completa then
      -- (revisão F2) a OS cobria só parte do total com contas; agora as contas cobrem o total novo inteiro
      v_avisos := v_avisos || to_jsonb(format(
        'as contas cobriam %s de %s (o resto vencia na conclusão); agora cobrem o novo total inteiro: se o total voltar a subir, a diferença entra nas contas em aberto, não na conclusão',
        private.historico_valor('amount', to_jsonb(v_soma)), private.historico_valor('grand_total', to_jsonb(v_antes))));
    end if;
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
  v_canc := array_fill(false, array[v_n]);
  for i in 1 .. v_n loop
    if v_piso[i] <= 0 and v_novos[i] < 0.005 and v_zerar then
      v_canc[i] := true;   -- Item cancelado (F2): a conta sai, não fica em R$ 0
      continue;
    end if;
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
    if v_canc[i] then
      -- Item cancelado (F2, 3.5): o valor fica (o rastro do que era), a situação vai a 'cancelled' e a cobrança aberta
      -- dela também, com nota. Sem pagamento nela (v_piso = 0): nada de dinheiro já lançado muda.
      update public.receivables set status = 'cancelled', balance_amount = 0 where id = v_ids[i];
      insert into public.audit_log (table_name, record_id, action, previous_value, new_value, reason,
                                    triggered_by_table, triggered_by_id, ator_id)
      values ('receivables', v_ids[i], 'cascade_update',
              jsonb_build_object('amount', v_ant[i], 'balance_amount', v_ant[i], 'status', v_st[i]),
              jsonb_build_object('amount', v_ant[i], 'balance_amount', 0, 'status', 'cancelled'),
              'Conta cancelada: o item cancelado tirou do total o que ela cobrava (redistribuição no banco, Cancelar item)',
              'service_orders', p_os, coalesce(p_ator, (private.historico_contexto()).ator_id));
      update public.collections c
         set status = 'cancelled',
             notes = concat_ws(E'\n', nullif(btrim(c.notes), ''),
                               '[' || to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM')
                               || '] Cancelada: a conta foi cancelada junto com o item cancelado.')
       where c.receivable_id = v_ids[i] and c.status in ('pending', 'sent', 'viewed', 'overdue', 'disputed');
      v_alteradas := v_alteradas || jsonb_build_array(jsonb_build_object(
        'id', v_ids[i], 'descricao', v_desc[i], 'de', v_ant[i], 'para', 0, 'status', 'cancelled'));
      v_avisos := v_avisos || to_jsonb(case when v_pago >= 0.005
        then format('a conta "%s" foi cancelada: o que o cliente já pagou cobre o novo total', v_desc[i])
        else format('a conta "%s" foi cancelada: o novo total não precisa dela', v_desc[i]) end);
      continue;
    end if;
    v_status := case
      when v_piso[i] >= v_novos[i] - 0.005 then 'paid'
      when v_piso[i] > 0 then 'partially_paid'
      when v_st[i] = 'overdue' then 'overdue'
      else 'pending' end;
    if v_status = 'paid' then
      update public.collections c
         set status = 'cancelled',
             notes = concat_ws(E'\n', nullif(btrim(c.notes), ''),
                               '[' || to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM')
                               || '] Cancelada sem pagamento: a conta ficou quitada com o que o cliente já tinha pago (o valor dela caiu).')
       where c.receivable_id = v_ids[i] and c.status in ('pending', 'sent', 'viewed', 'overdue', 'disputed');
      get diagnostics v_fechadas = row_count;
      if v_fechadas > 0 then
        v_avisos := v_avisos || to_jsonb(format('a cobrança aberta de "%s" foi cancelada: a conta ficou quitada com o que o cliente já pagou', v_desc[i]));
      end if;
    end if;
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
end $function$

;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270305110000', 'item_cancelado_f2_porta')
on conflict do nothing;

reset lock_timeout;

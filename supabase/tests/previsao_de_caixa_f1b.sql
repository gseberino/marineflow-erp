-- Teste do complemento da previsão de caixa (20270310100000). Roda no banco real, dentro de begin/rollback:
--   npx supabase db query --linked -f supabase/tests/previsao_de_caixa_f1b.sql
begin;
do $$
declare
  v jsonb;
  w jsonb;
  v_n integer;
  v_soma numeric;
begin
  v := public.previsao_de_caixa(30);

  -- D1. Nenhuma conta "Pago por <sócio>" entra nas saídas; elas aparecem à parte.
  select count(*) into v_n
  from jsonb_array_elements(v -> 'itens') x
  join public.payables p on x ->> 'ref' = 'payable:' || p.id
  where public._previsao_eh_reembolso(p.notes);
  if v_n <> 0 then raise exception 'D1: reembolso ao sócio nas saídas (% itens)', v_n; end if;
  select count(*) into v_n from public.payables p
  where p.status in ('pending', 'partially_paid', 'overdue') and public._previsao_eh_reembolso(p.notes);
  if (v -> 'reembolsos_ao_socio' ->> 'n')::int <> v_n then
    raise exception 'D1: reembolsos = %, esperava %', v -> 'reembolsos_ao_socio', v_n;
  end if;

  -- D2. Toda conta a pagar em aberto (fora reembolso) que vence até o fim da janela está nas saídas.
  select count(*) into v_n from public.payables p
  where p.status in ('pending', 'partially_paid', 'overdue') and not public._previsao_eh_reembolso(p.notes)
    and coalesce(p.balance_amount, p.amount - coalesce(p.paid_amount, 0)) > 0.005
    and p.due_date <= current_date + 30
    and not exists (select 1 from jsonb_array_elements(v -> 'itens') x where x ->> 'ref' = 'payable:' || p.id);
  if v_n <> 0 then raise exception 'D2: % conta(s) a pagar fora da previsão', v_n; end if;

  -- D3. A meta do mês fecha com as partes: fixas + a pagar no mês + material; falta = meta − recebido (nunca negativa).
  if (v -> 'meta_do_mes' ->> 'meta')::numeric <> round((v -> 'meta_do_mes' ->> 'fixas')::numeric
       + (v -> 'meta_do_mes' ->> 'a_pagar_no_mes')::numeric + (v -> 'meta_do_mes' ->> 'material_das_os')::numeric, 2) then
    raise exception 'D3: meta não fecha: %', v -> 'meta_do_mes';
  end if;
  if (v -> 'meta_do_mes' ->> 'falta')::numeric <> greatest((v -> 'meta_do_mes' ->> 'meta')::numeric
       - (v -> 'meta_do_mes' ->> 'recebido')::numeric, 0) then
    raise exception 'D3: falta errada: %', v -> 'meta_do_mes';
  end if;

  -- D4. Placar: dias de caixa = saldo ÷ (fixas/30); reserva = 3 meses de fixas; conversão entre 0 e 100.
  if (v -> 'placar' ->> 'dias_de_caixa')::int <>
     floor(greatest((v ->> 'saldo_inicial')::numeric, 0) / ((v -> 'regra' ->> 'fixas_mensais')::numeric / 30))::int then
    raise exception 'D4: dias de caixa = %', v -> 'placar' -> 'dias_de_caixa';
  end if;
  if (v -> 'placar' -> 'reserva' ->> 'meta')::numeric <> (v -> 'regra' ->> 'fixas_mensais')::numeric * 3 then
    raise exception 'D4: reserva = %', v -> 'placar' -> 'reserva';
  end if;
  if (v -> 'placar' -> 'conversao_orcamentos_180d' ->> 'pct')::numeric not between 0 and 100 then
    raise exception 'D4: conversão = %', v -> 'placar' -> 'conversao_orcamentos_180d';
  end if;

  -- D5. As regras de 09/12 continuam: o dia 30 fecha com os totais e as OS excluídas não aparecem.
  if (v -> 'saldo_em' ->> '30')::numeric <> round((v ->> 'saldo_inicial')::numeric + (v -> 'totais' ->> 'entradas_certas')::numeric
       + (v -> 'totais' ->> 'entradas_provaveis')::numeric - (v -> 'totais' ->> 'saidas')::numeric, 2) then
    raise exception 'D5: o dia 30 não fecha com os totais: %', v -> 'totais';
  end if;
  select count(*) into v_n from jsonb_array_elements(v -> 'itens') x
  where x ->> 'descricao' ~* 'OS-0004[56]';
  if v_n <> 0 then raise exception 'D5: OS excluída na previsão'; end if;

  -- D6. Contas da semana: a fila por prioridade vem com grupo de 1 a 4 e sem reembolso.
  w := public.contas_da_semana();
  if exists (select 1 from jsonb_array_elements(w -> 'por_prioridade' -> 'contas') c
             where (c ->> 'grupo')::int not between 1 and 4) then
    raise exception 'D6: grupo fora de 1–4';
  end if;
  select coalesce(sum((c ->> 'valor')::numeric), 0) into v_soma from jsonb_array_elements(w -> 'contas') c;
  if v_soma <> (w ->> 'total')::numeric then raise exception 'D6: total da semana não fecha'; end if;
  if w -> 'reembolsos_ao_socio' is null then raise exception 'D6: sem a linha de reembolsos'; end if;

  -- D7. Ninguém de fora chama.
  if has_function_privilege('anon', 'public._previsao_eh_reembolso(text)', 'execute')
     or has_function_privilege('authenticated', 'public.previsao_de_caixa(integer, date)', 'execute')
     or has_function_privilege('authenticated', 'public.contas_da_semana(date)', 'execute') then
    raise exception 'D7: leitura aberta para fora do servidor';
  end if;

  raise notice 'previsao_de_caixa_f1b: OK';
end
$$;
select 'previsao_de_caixa_f1b: OK' as resultado;
rollback;

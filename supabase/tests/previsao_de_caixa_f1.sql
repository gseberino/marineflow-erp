-- Previsão de caixa, fase 1 (20270309110000). Roda em produção sem gravar nada: termina em ROLLBACK.
--   npx supabase db query --linked -f supabase/tests/previsao_de_caixa_f1.sql
-- A: o dia a dia (_previsao_montar) com números inventados, conta conferida à mão.
-- B: as faixas de chance.
-- C: as leituras reais rodam e se mantêm coerentes (sem olhar valores: eles mudam todo dia).
begin;

do $t$
declare
  v jsonb;
  v_itens jsonb;
  v_n integer;
begin
  -- A1. Saldo 10.000, limite 3.000. Dia 0: paga 2.000 (vencida de antes, cai em hoje). Dia 2: entra certa 1.000.
  --     Dia 3: sai 9.500. Dia 5: provável 4.000. Saldos: 8.000, 8.000, 9.000, -500, -500, 3.500, 3.500.
  v_itens := jsonb_build_array(
    jsonb_build_object('dia', '2026-12-01', 'tipo', 'saida', 'valor', 2000),
    jsonb_build_object('dia', '2026-12-11', 'tipo', 'certa', 'valor', 1000),
    jsonb_build_object('dia', '2026-12-12', 'tipo', 'saida', 'valor', 9500),
    jsonb_build_object('dia', '2026-12-14', 'tipo', 'provavel', 'valor', 4000),
    jsonb_build_object('dia', '2027-02-01', 'tipo', 'saida', 'valor', 99999)   -- fora do período: não entra
  );
  v := public._previsao_montar(10000, v_itens, date '2026-12-09', 6, 3000, 14);
  if jsonb_array_length(v -> 'dias') <> 7 then raise exception 'A1: esperava 7 dias, veio %', jsonb_array_length(v -> 'dias'); end if;
  if (v -> 'dias' -> 0 ->> 'saldo')::numeric <> 8000 then raise exception 'A1: dia 0 = %', v -> 'dias' -> 0 ->> 'saldo'; end if;
  if (v -> 'dias' -> 2 ->> 'saldo')::numeric <> 9000 then raise exception 'A1: dia 2 = %', v -> 'dias' -> 2 ->> 'saldo'; end if;
  if (v -> 'dias' -> 3 ->> 'saldo')::numeric <> -500 then raise exception 'A1: dia 3 = %', v -> 'dias' -> 3 ->> 'saldo'; end if;
  if (v -> 'dias' -> 6 ->> 'saldo')::numeric <> 3500 then raise exception 'A1: dia 6 = %', v -> 'dias' -> 6 ->> 'saldo'; end if;
  if (v -> 'dias' -> 6 ->> 'saldo_conservador')::numeric <> -500 then raise exception 'A1: conservador dia 6 = %', v -> 'dias' -> 6 ->> 'saldo_conservador'; end if;
  if v ->> 'primeiro_vermelho' <> '2026-12-12' then raise exception 'A1: primeiro vermelho = %', v ->> 'primeiro_vermelho'; end if;
  if v ->> 'primeiro_amarelo' is not null then raise exception 'A1: não há dia amarelo, veio %', v ->> 'primeiro_amarelo'; end if;
  if v ->> 'alerta' <> 'vermelho' then raise exception 'A1: alerta = %', v ->> 'alerta'; end if;
  if (v -> 'totais' ->> 'saidas')::numeric <> 11500 then raise exception 'A1: saídas = %', v -> 'totais' ->> 'saidas'; end if;

  -- A2. Mesmo caso, horizonte de 2 dias: o vermelho é no dia 3, fora do alerta; nada abaixo do limite até o dia 2 → verde.
  v := public._previsao_montar(10000, v_itens, date '2026-12-09', 6, 3000, 2);
  if v ->> 'alerta' <> 'verde' then raise exception 'A2: alerta = %', v ->> 'alerta'; end if;

  -- A3. Amarelo: saldo 4.000, limite 3.000, sai 1.500 amanhã → 2.500 (abaixo do limite, positivo).
  v := public._previsao_montar(4000, jsonb_build_array(jsonb_build_object('dia', '2026-12-10', 'tipo', 'saida', 'valor', 1500)),
                               date '2026-12-09', 3, 3000, 14);
  if v ->> 'alerta' <> 'amarelo' or v ->> 'primeiro_amarelo' <> '2026-12-10' or v ->> 'primeiro_vermelho' is not null then
    raise exception 'A3: %', v;
  end if;

  -- A4. Sem itens: saldo parado, verde, 30 dias + hoje.
  v := public._previsao_montar(5000, '[]', date '2026-12-09', 30, 3000, 14);
  if jsonb_array_length(v -> 'dias') <> 31 or (v -> 'saldo_em' ->> '30')::numeric <> 5000 or v ->> 'alerta' <> 'verde' then
    raise exception 'A4: %', v -> 'saldo_em';
  end if;

  -- B. As faixas.
  if public._previsao_chance(-3) <> 0.90 or public._previsao_chance(0) <> 0.90 or public._previsao_chance(1) <> 0.70
     or public._previsao_chance(30) <> 0.70 or public._previsao_chance(31) <> 0.50 or public._previsao_chance(60) <> 0.50
     or public._previsao_chance(61) <> 0.25 then
    raise exception 'B: faixas erradas';
  end if;

  -- C1. A previsão real: 31 dias, cores válidas, saldo do dia 30 = saldo inicial + totais.
  v := public.previsao_de_caixa(30);
  if jsonb_array_length(v -> 'dias') <> 31 then raise exception 'C1: dias = %', jsonb_array_length(v -> 'dias'); end if;
  if v ->> 'alerta' not in ('verde', 'amarelo', 'vermelho') then raise exception 'C1: alerta = %', v ->> 'alerta'; end if;
  if abs((v -> 'saldo_em' ->> '30')::numeric - ((v ->> 'saldo_inicial')::numeric + (v -> 'totais' ->> 'entradas_certas')::numeric
         + (v -> 'totais' ->> 'entradas_provaveis')::numeric - (v -> 'totais' ->> 'saidas')::numeric)) > 0.05 then
    raise exception 'C1: o dia 30 não fecha com os totais: %', v -> 'totais';
  end if;
  if (v -> 'meta_do_mes' ->> 'falta')::numeric < 0 then raise exception 'C1: falta negativa'; end if;

  -- C2. As OS excluídas não aparecem em nenhum item nem no quem_cobrar.
  select count(*) into v_n from jsonb_array_elements(v -> 'itens') x
  where x ->> 'descricao' ~ 'OS-0004[56]\)';
  if v_n <> 0 then raise exception 'C2: OS excluída na previsão (% itens)', v_n; end if;
  v := public.quem_cobrar();
  if (v -> 'excluidas') <> '["OS-00045", "OS-00046"]'::jsonb then raise exception 'C2: excluídas = %', v -> 'excluidas'; end if;

  -- C3. A exclusão muda o resultado: tirando a chave, a MP Motor Homes volta a ter conta vencida.
  update public.app_settings set value = '' where key = 'previsao_caixa_excluir_os';
  select count(*) into v_n from jsonb_array_elements(public.previsao_de_caixa(30) -> 'itens') x where x ->> 'descricao' ~ 'OS-0004[56]\)';
  if v_n = 0 then raise exception 'C3: sem a lista, as OS 45 e 46 deveriam voltar'; end if;
  update public.app_settings set value = 'OS-00045,OS-00046' where key = 'previsao_caixa_excluir_os';

  -- C4. Contas da semana: só saídas, de até 7 dias.
  v := public.contas_da_semana();
  if exists (select 1 from jsonb_array_elements(v -> 'contas') c where (c ->> 'dia')::date > (v ->> 'ate')::date) then
    raise exception 'C4: conta depois da semana';
  end if;

  -- C5. O retrato grava uma linha e não repete no mesmo dia.
  perform public.previsao_caixa_retratar();
  if public.previsao_caixa_retratar() <> 'já retratado hoje' then raise exception 'C5: retratou duas vezes'; end if;

  -- C6. Ninguém de fora chama as leituras.
  if has_function_privilege('authenticated', 'public.previsao_de_caixa(integer, date)', 'execute')
     or has_function_privilege('anon', 'public.quem_cobrar(date)', 'execute')
     or has_function_privilege('authenticated', 'public.previsao_caixa_retratar()', 'execute') then
    raise exception 'C6: leitura aberta para fora do servidor';
  end if;

  raise notice 'previsao_de_caixa_f1: OK';
end
$t$;

select 'previsao_de_caixa_f1: OK' as resultado;
rollback;

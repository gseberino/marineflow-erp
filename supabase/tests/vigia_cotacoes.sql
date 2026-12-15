-- Teste do vigia de cotações (15/12/2026). Roda dentro de um DO que termina em exceção: tudo é desfeito.
-- Espera: PASSOU. Cobre: desligado não faz nada; conversa parada há menos de 24 h não avisa; parada há
-- mais de 24 h vira 1 aviso com quem falta (sem resposta primeiro), o que já veio e a cobrança sugerida;
-- fornecedor completo (preço e prazo) não entra na lista de quem falta; rodar de novo não repete.
do $$
declare
  q uuid; it uuid; s1 uuid; s2 uuid; s3 uuid;
  r0 jsonb; r1 jsonb; r2 jsonb; r3 jsonb; t text; n int;
  v_agora timestamptz := ((now() at time zone 'America/Sao_Paulo')::date + time '10:00') at time zone 'America/Sao_Paulo';
begin
  insert into public.app_settings (key, value) values ('vigia_cotacoes', 'desligado')
    on conflict (key) do update set value = 'desligado';
  r0 := public.vigia_cotacoes(v_agora + interval '30 hours');
  update public.app_settings set value = 'ligado' where key = 'vigia_cotacoes';
  update public.quote_requests set status = 'closed' where status = 'open';

  insert into public.suppliers (name, phone, active) values ('TESTE VIGIA SILENCIOSO', '5547988110001', true) returning id into s1;
  insert into public.suppliers (name, phone, active) values ('Teste Meio Caminho', '5547988110002', true) returning id into s2;
  insert into public.suppliers (name, phone, active) values ('Teste Completo', '5547988110003', true) returning id into s3;
  insert into public.quote_requests (code, status, created_at) values ('COT-TESTE', 'open', v_agora) returning id into q;
  insert into public.quote_request_items (quote_request_id, description, quantity, position)
    values (q, 'Placa em acrílico preto 5 mm, corte e gravação', 2, 1) returning id into it;
  insert into public.quote_request_sends (quote_request_id, supplier_id, phone_normalized, created_at) values
    (q, s1, '5547988110001', v_agora), (q, s2, '5547988110002', v_agora), (q, s3, '5547988110003', v_agora);
  insert into public.quote_responses (quote_request_id, supplier_id, quote_request_item_id, unit_price, lead_time_days) values
    (q, s2, it, 25, null), (q, s3, it, 30, 3);

  r1 := public.vigia_cotacoes(v_agora + interval '2 hours');
  r2 := public.vigia_cotacoes(v_agora + interval '30 hours');
  r3 := public.vigia_cotacoes(v_agora + interval '30 hours 5 minutes');
  select string_agg(texto, ' || '), count(*) into t, n from public.avisos_do_dono where chave like 'cotacao:COT-TESTE:%';

  if r0 ->> 'motivo' = 'desligado'
     and (r1 ->> 'avisos')::int = 0
     and (r2 ->> 'avisos')::int = 1
     and (r3 ->> 'avisos')::int = 0
     and n = 1
     and t like 'COT-TESTE parada há 24 h: 2 fornecedores sem preço ou prazo; cobrança pronta. Placa em acrílico preto 5 mm, 2 peças: Teste Vigia Silencioso sem resposta; Teste Meio Caminho sem prazo.%'
     and length(split_part(t, '. ', 1)) <= 90
     and t like '%Já veio: Teste Meio Caminho R$ 25,00; Teste Completo R$ 30,00, 3 dias.%'
     and t like '%só mando com seu OK: "Olá! Aqui é o Gustavo, da HBR Systems. Sobre o orçamento que pedi em %(placa em acrílico preto 5 mm, 2 peças): consegue me passar o valor e o prazo? Obrigado!"'
     and length(t) <= 600 then
    raise exception 'PASSOU: %', t;
  end if;
  raise exception 'FALHOU: r0=% r1=% r2=% r3=% n=% t=%', r0, r1, r2, r3, n, t;
end $$;

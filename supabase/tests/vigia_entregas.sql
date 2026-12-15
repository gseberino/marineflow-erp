-- Teste do vigia de entregas (15/12/2026). Roda dentro de um DO que termina em exceção: tudo é desfeito.
-- Espera: PASSOU. Cobre: mensagem recente (< 30 min) não avisa; 2 saídas ao mesmo contato = 1 aviso;
-- erro de envio aparece como "deu erro no envio"; rodar de novo não repete; desligado não faz nada.
do $$
declare r0 jsonb; r1 jsonb; r2 jsonb; t text; n int;
begin
  update public.app_settings set value = 'desligado' where key = 'vigia_entregas';
  r0 := public.vigia_entregas(now());
  update public.app_settings set value = 'ligado' where key = 'vigia_entregas';
  update public.whatsapp_messages set delivery_status = 'delivered'
   where direction = 'outbound' and delivery_status in ('sent', 'failed') and occurred_at > now() - interval '25 hours';
  insert into public.whatsapp_messages (phone_normalized, direction, body, message_type, delivery_status, wa_message_id, occurred_at, raw_payload)
  values ('5547997010004', 'outbound', 'teste vigia', 'text', 'sent', 'TESTE-VIGIA-1', now() - interval '50 minutes', '{"via":"teste"}'),
         ('5547997010004', 'outbound', 'teste vigia 2', 'text', 'sent', 'TESTE-VIGIA-2', now() - interval '40 minutes', '{"via":"teste"}'),
         ('5547988776655', 'outbound', 'teste vigia 3', 'text', 'failed', 'TESTE-VIGIA-3', now() - interval '2 hours', '{"via":"teste"}'),
         ('5547988776654', 'outbound', 'recente', 'text', 'sent', 'TESTE-VIGIA-4', now() - interval '5 minutes', '{"via":"teste"}');
  r1 := public.vigia_entregas(now());
  r2 := public.vigia_entregas(now());
  select string_agg(texto, ' || ' order by texto), count(*) into t, n from public.avisos_do_dono where chave like 'entrega:%';
  if r0 ->> 'motivo' = 'desligado' and (r1 ->> 'avisos')::int = 2 and (r2 ->> 'avisos')::int = 0 and n = 2
     and t like '%2 mensagens para Paty Laser Store (fornecedor, 5547997010004) sem confirmação de entrega%'
     and t like '%5547988776655 (contato novo) deu erro no envio%' then
    raise exception 'PASSOU: %', t;
  end if;
  raise exception 'FALHOU: r0=% r1=% r2=% n=% t=%', r0, r1, r2, n, t;
end $$;

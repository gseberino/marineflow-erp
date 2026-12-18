-- Teste do status que chega antes da mensagem (16/12/2026). Roda dentro de um DO que termina em exceção:
-- tudo é desfeito. Espera: PASSOU. Cobre: "entregue" antes da saída fica guardado e a saída já nasce
-- "delivered"; o guardado fica com o mais adiantado (read não volta para delivered); com a saída já gravada,
-- aplica direto; não regride (delivered não troca read); failed só troca sent; entrada não é tocada.
do $$
declare a1 text; a2 text; a3 text; a4 text; a5 text; a6 text; s1 text; s2 text; s3 text; s4 text;
begin
  a1 := public.whatsapp_status_aplicar('TESTE-PEND-1', 'delivered');
  insert into public.whatsapp_messages (phone_normalized, direction, body, message_type, delivery_status, wa_message_id, occurred_at, raw_payload)
  values ('5547988110009', 'outbound', 'teste', 'text', 'sent', 'TESTE-PEND-1', now(), '{"via":"teste"}');
  select delivery_status into s1 from public.whatsapp_messages where wa_message_id = 'TESTE-PEND-1';

  a2 := public.whatsapp_status_aplicar('TESTE-PEND-2', 'read');
  a3 := public.whatsapp_status_aplicar('TESTE-PEND-2', 'delivered');
  insert into public.whatsapp_messages (phone_normalized, direction, body, message_type, delivery_status, wa_message_id, occurred_at, raw_payload)
  values ('5547988110009', 'outbound', 'teste', 'text', 'sent', 'TESTE-PEND-2', now(), '{"via":"teste"}');
  select delivery_status into s2 from public.whatsapp_messages where wa_message_id = 'TESTE-PEND-2';

  a4 := public.whatsapp_status_aplicar('TESTE-PEND-1', 'read');
  a5 := public.whatsapp_status_aplicar('TESTE-PEND-1', 'delivered');
  a6 := public.whatsapp_status_aplicar('TESTE-PEND-1', 'failed');
  select delivery_status into s3 from public.whatsapp_messages where wa_message_id = 'TESTE-PEND-1';

  insert into public.whatsapp_messages (phone_normalized, direction, body, message_type, delivery_status, wa_message_id, occurred_at, raw_payload)
  values ('5547988110009', 'inbound', 'teste', 'text', 'received', 'TESTE-PEND-3', now(), '{"via":"teste"}');
  perform public.whatsapp_status_aplicar('TESTE-PEND-3', 'read');
  select delivery_status into s4 from public.whatsapp_messages where wa_message_id = 'TESTE-PEND-3' and direction = 'inbound';

  if a1 = 'guardado' and s1 = 'delivered'
     and a2 = 'guardado' and a3 = 'guardado' and s2 = 'read'
     and a4 = 'aplicado' and a5 = 'sem_mudanca' and a6 = 'sem_mudanca' and s3 = 'read'
     and s4 = 'received' then
    raise exception 'PASSOU';
  end if;
  raise exception 'FALHOU: a1=% s1=% a2=% a3=% s2=% a4=% a5=% a6=% s3=% s4=%', a1, s1, a2, a3, s2, a4, a5, a6, s3, s4;
end $$;

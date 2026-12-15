-- Retorno: contato que a HBR abordou não é cliente novo (20270316100000). Roda em produção sem gravar nada: termina em exceção
-- (tudo desfeito) com o resultado na mensagem.
--   npx supabase db query --linked -f supabase/tests/retorno_hbr_iniciou.sql
-- Esperado (rodado em 15/12/2026):
--   Oficina (HBR abriu, sem cadastro ativo) => papel=fornecedor nivel=nada
--   Paty (fornecedor)                      => papel=fornecedor nivel=nada
--   controle (número sem histórico)        => papel=numero_novo nivel=recibo   (o comportamento de antes)
do $t$
declare
  v_res text := '';
  v_id uuid;
  v_r jsonb;
  v_falhas text := '';
  f record;
begin
  for f in select * from (values
      ('554733497772', 'Oficina (HBR abriu, sem cadastro ativo)', 'Pode ser 5mm, faço orçamento e te mando amanhã', 'fornecedor'),
      ('5547997010004', 'Paty (fornecedor)', 'Se te atender 12/01 tenho agenda. E envio orçamento', 'fornecedor'),
      ('5547988776655', 'controle (número sem histórico)', 'Boa tarde, preciso de orçamento para trocar a bateria da minha lancha', 'numero_novo'))
    as x(fone, rotulo, texto, esperado)
  loop
    insert into public.whatsapp_messages (direction, phone_normalized, message_type, body, delivery_status, wa_message_id, occurred_at)
    values ('inbound', f.fone, 'text', f.texto, 'received', 'TESTE-' || gen_random_uuid(), now())
    returning id into v_id;
    v_r := public.retorno_abrir(v_id, false, now());
    v_res := v_res || f.rotulo || ' => papel=' || coalesce(v_r ->> 'papel', '?') || ' nivel=' || coalesce(v_r ->> 'nivel', '-') || E'\n';
    if coalesce(v_r ->> 'papel', '?') <> f.esperado then
      v_falhas := v_falhas || f.rotulo || ': esperava ' || f.esperado || E'\n';
    end if;
  end loop;
  -- A regra pura: a primeira mensagem dos 30 dias é saída humana da HBR.
  if not public._retorno_hbr_iniciou(public._agenda_chave_telefone('554733497772'), now()) then
    v_falhas := v_falhas || 'Oficina: _retorno_hbr_iniciou deveria ser true' || E'\n';
  end if;
  if public._retorno_hbr_iniciou(public._agenda_chave_telefone('5547988776655'), now()) then
    v_falhas := v_falhas || 'controle: _retorno_hbr_iniciou deveria ser false' || E'\n';
  end if;
  raise exception '% (desfeito)%', case when v_falhas = '' then 'PASSOU' else 'FALHOU' end, E'\n' || v_res || v_falhas;
end
$t$;

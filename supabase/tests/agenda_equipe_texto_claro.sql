-- Teste do texto claro à equipe (15/12/2026), com o caso real do Alex em ter 15/12 (OS-00150 e OS-00151).
-- Roda dentro de um DO que termina em exceção: tudo é desfeito. Espera: PASSOU.
do $$
declare
  c_alex constant uuid := '76d22280-4e32-4df0-abe2-fb0959a1a42a';
  v_base jsonb; v_antigo jsonb; v_claro jsonb; v_pago jsonb; f text; erros text[] := '{}';
begin
  update public.app_settings set value = 'antigo' where key = 'agenda_equipe_texto';
  v_base := public._agenda_equipe_ficha_base(c_alex, '2026-12-15', '2026-12-14');
  v_antigo := public.agenda_equipe_ficha(c_alex, '2026-12-15', '2026-12-14');
  if v_antigo is distinct from v_base then erros := erros || 'antigo mudou'; end if;

  update public.app_settings set value = 'claro' where key = 'agenda_equipe_texto';
  v_claro := public.agenda_equipe_ficha(c_alex, '2026-12-15', '2026-12-14');
  f := v_claro ->> 'texto_ficha';
  if f not like '%OS-00150, Micro-ônibus Scheid - Sr. Mendonça%' then erros := erros || 'sem OS-00150 e o veículo'; end if;
  if f not like '%OS-00151, Iveco Daily%' then erros := erros || 'sem OS-00151 e o veículo'; end if;
  if f not like '%troca da ponta azul da extensão%' then erros := erros || 'sem o detalhe do serviço'; end if;
  if f like '%…%' then erros := erros || 'texto cortado com reticências'; end if;
  if f like '%motorhome do MP%' then erros := erros || 'ainda diz motorhome do MP'; end if;
  if f not like '%Os 3 serviços desta OS já estão feitos.%' then erros := erros || 'teste final sem contexto'; end if;
  if (char_length(f) - char_length(replace(f, 'terminam amanhã', ''))) / char_length('terminam amanhã') <> 1 then erros := erros || 'frase do fim repetida'; end if;
  if char_length(f) > 600 then erros := erros || 'passou de 600'; end if;
  if v_claro ->> 'texto_confirmar' <> 'Bom dia, Alex. Hoje: 8h OS-00150 (Micro-ônibus Scheid - Sr. Mendonça) e 13h OS-00151 (Iveco Daily S.I. 8.5 - MP Motor Homes). Tá confirmado? Responde OK.' then
    erros := erros || ('confirmar: ' || (v_claro ->> 'texto_confirmar'));
  end if;
  if v_claro ->> 'texto_como_foi' not like '%1) OS-00150 – adaptação da extensão%2) OS-00151 – teste final%ok, faltou a 2%' then
    erros := erros || ('como foi: ' || (v_claro ->> 'texto_como_foi'));
  end if;
  if (v_claro - array['texto_ficha','texto_resposta','texto_confirmar','texto_curto','texto_como_foi','texto_claro'])
     is distinct from (v_base - array['texto_ficha','texto_resposta','texto_confirmar','texto_curto','texto_como_foi']) then
    erros := erros || 'mudou algo além dos textos';
  end if;

  -- com a diária cadastrada: aparece o valor; sem caber com o detalhe, vai sem o detalhe
  insert into public.work_profiles (payee_id, tipo_vinculo, modo_pagamento, valor_diaria) values (c_alex, 'diarista', 'diaria', 250);
  v_pago := public.agenda_equipe_ficha(c_alex, '2026-12-15', '2026-12-14');
  if v_pago ->> 'texto_ficha' not like '%Diária: R$ 250,00.%' then erros := erros || ('sem a diária: ' || coalesce(v_pago ->> 'texto_ficha', '')); end if;
  if char_length(v_pago ->> 'texto_ficha') > 600 then erros := erros || 'com diária passou de 600'; end if;

  if cardinality(erros) = 0 then
    raise exception 'PASSOU: %', f;
  end if;
  raise exception 'FALHOU: %', array_to_string(erros, ' | ');
end $$;

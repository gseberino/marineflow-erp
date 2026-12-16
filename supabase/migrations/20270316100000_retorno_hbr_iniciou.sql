-- Retorno rápido: contato que a HBR abordou não é cliente novo (15/12/2026).
--
-- O caso: em 15/12 a HBR pediu cotação de uma placa a 6 empresas de corte a laser, pelo PC (API da Evolution). A Paty Laser
-- Store respondeu "Se te atender 12/01 tenho agenda. E envio orçamento" e recebeu o recibo da Claudia ("Já passei seu
-- pedido ao Gustavo, que cuida dos orçamentos") e, um minuto depois, o formulário de cadastro de CLIENTE (Nome, CPF,
-- embarcação). A Art Laser só escapou porque o dono respondeu antes do recibo sair.
--
-- Duas causas: (1) o envio pela API não entrava em whatsapp_messages (o webhook descartava o evento send.message; corrigido
-- na edge whatsapp-webhook), então o número parecia sem conversa; (2) mesmo com o envio no histórico, o número sem cadastro
-- que a HBR abordou viraria 'contato_conhecido' e receberia o recibo. Esta migration cuida da (2):
--
-- 1. _retorno_hbr_iniciou(chave, antes): nos 30 dias antes da mensagem, a primeira mensagem com esta chave foi uma SAÍDA da
--    HBR (humana, a regra única de _saida_e_humana). É a conversa que a HBR abriu: cotação a fornecedor, contato que o dono
--    procurou. Ninguém ali está pedindo serviço à HBR pela primeira vez.
-- 2. retorno_abrir, passo 6: o número sem cadastro ('novo') em conversa que a HBR abriu vira 'fornecedor' (nada: sem recibo,
--    sem formulário, sem cadastro provisório), como o número de fornecedor sem OS (13/11/2026). A conversa segue com o dono.
--    O corpo é o de PRODUÇÃO, com uma linha a mais no CASE (troca conferida: o trecho existe uma vez só).
--
-- Reverter: reaplicar retorno_abrir sem a linha (a migration que o recriou por último) e
-- drop function public._retorno_hbr_iniciou(text, timestamptz).

create or replace function public._retorno_hbr_iniciou(p_chave text, p_antes timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_chave is not null and coalesce((
    select m.direction = 'outbound'
           and coalesce(m.saida_humana, public._saida_e_humana(m.direction, m.raw_payload, m.sent_by))
      from public.whatsapp_messages m
     where public._agenda_chave_telefone(m.phone_normalized) = p_chave
       and m.occurred_at >= coalesce(p_antes, now()) - interval '30 days'
       and m.occurred_at < coalesce(p_antes, 'infinity'::timestamptz)
     order by m.occurred_at, m.created_at
     limit 1), false);
$$;

comment on function public._retorno_hbr_iniciou(text, timestamptz) is
  'Retorno (15/12/2026): nos 30 dias antes de p_antes, a primeira mensagem desta chave foi uma saída humana da HBR (a HBR abriu a conversa: cotação a fornecedor, contato procurado pelo dono). retorno_abrir trata o número sem cadastro nessa conversa como fornecedor (sem recibo nem formulário).';

revoke all on function public._retorno_hbr_iniciou(text, timestamptz) from public, anon, authenticated;

do $do$
declare
  v_def text := pg_get_functiondef('public.retorno_abrir(uuid,boolean,timestamp with time zone)'::regprocedure);
  v_de constant text := 'when v_papel = ''novo'' then';
  v_para constant text :=
    'when v_papel = ''novo'' and public._retorno_hbr_iniciou(v_chave, v_m.occurred_at) then ''fornecedor''   -- 15/12/2026: a HBR abriu a conversa'
    || chr(10) || '        when v_papel = ''novo'' then';
begin
  if position('_retorno_hbr_iniciou' in v_def) > 0 then
    raise notice 'retorno_abrir já tem a regra da HBR que iniciou: nada a fazer';
    return;
  end if;
  if (select count(*) from regexp_matches(v_def, 'when v_papel = ''novo'' then', 'g')) <> 1 then
    raise exception 'retorno_abrir: o trecho do passo 6 não está lá uma vez só; nada foi trocado';
  end if;
  execute replace(v_def, v_de, v_para);
end
$do$;

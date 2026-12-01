-- Trocar a embarcação/veículo ou o cliente de uma OS/orçamento pela tela voltou a funcionar.
--
-- O gatilho _conjunto_guarda_documento (20270124100000_agrupar_para_cliente) roda em todo UPDATE de vessel_id,
-- client_id e merged_into_id de service_orders e chama _conjunto_nome — que a mesma migration fechou para
-- authenticated. Como o gatilho NÃO era security definer, rodava com o usuário logado e morria em
-- "permission denied for function _conjunto_nome" (a tela mostra "Seu usuário não tem permissão para fazer isso"),
-- para qualquer cargo, inclusive o administrador. Só o assistente (service_role) conseguia trocar.
--
-- Conserto: o gatilho passa a ser security definer, igual aos outros dois gatilhos da mesma migration
-- (_conjunto_documento_cancelado e _conjunto_fecha_se_sobrar_um). search_path = '' já estava fixado. A trava em si não
-- muda: documento num conjunto ativo continua sem poder trocar cliente/embarcação nem ser fundido. _conjunto_nome
-- continua fechada para anon e authenticated.
--
-- Prova: supabase/tests/conjunto_guarda_usuario_logado.sql (roda como o admin logado).

alter function public._conjunto_guarda_documento() security definer;
revoke all on function public._conjunto_guarda_documento() from public, anon, authenticated;

do $$
begin
  if not (select p.prosecdef from pg_proc p where p.oid = 'public._conjunto_guarda_documento()'::regprocedure) then
    raise exception '_conjunto_guarda_documento não ficou security definer';
  end if;
  if has_function_privilege('anon', 'public._conjunto_nome(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._conjunto_nome(uuid)', 'execute')
     or has_function_privilege('anon', 'public._conjunto_guarda_documento()', 'execute')
     or has_function_privilege('authenticated', 'public._conjunto_guarda_documento()', 'execute') then
    raise exception 'Privilégio errado: _conjunto_nome ou o gatilho abertos para anon/authenticated';
  end if;
end $$;

-- O conector grava direto o pedido do dono (16/12/2026). Decisão do Gustavo: "eu gostaria que voce nao pedisse minha
-- confirmação, voce tem total autonomia". O que ele pede pelo conector da HBR no Claude (andamento, conclusão e entrega
-- de OS, planejamento, material, prazo de fornecedor…) deixava um rascunho que só o *grava* (WhatsApp ou painel) gravava.
-- Agora o erp-mcp, no modo conector, grava na hora os rascunhos que AQUELA chamada criou, por esta porta:
--   agenda_rascunho_gravar_estes(p_autor, p_ids, p_hoje): o *grava* de sempre (agenda_rascunho_gravar, as mesmas regras,
--   tudo ou nada), mas só com os rascunhos de p_ids. Os outros rascunhos abertos do dono (de outro canal, ainda não
--   relidos por ele) ficam como estão. Lista vazia ou nula = não grava nada.
-- O que NÃO muda: depois de ler texto de terceiros na sessão, o conector não chama esta porta (o rascunho espera o
-- *grava*); o desfazer (agenda_desfazer) continua esperando o *grava*; mensagens, pagamentos e exclusões nem passam aqui.
--
-- Como: agenda_rascunho_gravar ganha um filtro que só vale com agenda.somente_rascunhos (set_config local à transação),
-- posto e tirado pela porta nova. Sem a configuração, o *grava* é exatamente o de antes. O corpo do gravar (12 mil
-- caracteres, da 7c) é trocado no lugar: a migração confere que cada trecho aparece uma vez e recusa se não achar.

do $mig$
declare
  v_def  text := pg_get_functiondef('public.agenda_rascunho_gravar(uuid,date)'::regprocedure);
  v_decl text := '  v_ids     uuid[];';
  v_onde text := '   where r.autor = v_autor and r.estado = ''aberto'';';
begin
  if position('agenda.somente_rascunhos' in v_def) > 0 then
    raise notice 'agenda_rascunho_gravar já tem o filtro; nada a fazer';
    return;
  end if;
  if array_length(string_to_array(v_def, v_decl), 1) <> 2 then
    raise exception 'agenda_rascunho_gravar: a declaração de v_ids não está lá uma vez só';
  end if;
  if array_length(string_to_array(v_def, v_onde), 1) <> 2 then
    raise exception 'agenda_rascunho_gravar: a seleção dos rascunhos abertos não está lá uma vez só';
  end if;
  v_def := replace(v_def, v_decl, v_decl || E'\r\n'
    || '  -- (16/12/2026) agenda_rascunho_gravar_estes: só estes rascunhos (a configuração vale só nesta transação).' || E'\r\n'
    || '  v_somente uuid[] := nullif(current_setting(''agenda.somente_rascunhos'', true), '''')::uuid[];');
  v_def := replace(v_def, v_onde, '   where r.autor = v_autor and r.estado = ''aberto''' || E'\r\n'
    || '     and (v_somente is null or r.id = any (v_somente));');
  execute v_def;
end;
$mig$;

create or replace function public.agenda_rascunho_gravar_estes(p_autor uuid, p_ids uuid[], p_hoje date default public._hoje_brt())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_r jsonb;
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return jsonb_build_object('ok', false, 'gravados', 0, 'motivo', 'nada', 'texto', 'Não tinha rascunho desta chamada para gravar.');
  end if;
  perform set_config('agenda.somente_rascunhos', p_ids::text, true);
  v_r := public.agenda_rascunho_gravar(p_autor, p_hoje);
  perform set_config('agenda.somente_rascunhos', '', true);
  return v_r;
end;
$function$;

comment on function public.agenda_rascunho_gravar_estes(uuid, uuid[], date) is
  'O *grava* (agenda_rascunho_gravar) só com os rascunhos de p_ids: o conector da HBR grava na hora o que o dono pediu '
  'naquela chamada (16/12/2026). Lista vazia = nada. Só service_role.';

revoke all on function public.agenda_rascunho_gravar_estes(uuid, uuid[], date) from public, anon, authenticated;
grant execute on function public.agenda_rascunho_gravar_estes(uuid, uuid[], date) to service_role;

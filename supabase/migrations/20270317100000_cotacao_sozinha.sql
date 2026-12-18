-- O comprador da HBR (cotação sozinha, 17/12/2026).
--
-- O pedido do Gustavo: o assistente acompanha a cotação como um comprador de verdade, sem pedir autorização para
-- responder e cobrar fornecedor. Lê a resposta, registra preço e prazo, compara, confirma o recebimento, cobra quem
-- não respondeu e deixa pronto para fechar. Dinheiro (fechar, ordem de compra, pagar) continua com ele.
--
-- Antes de qualquer mensagem, o contexto: o "juízo da cotação" (edge cotacao-sozinha + Claude do PC) lê a conversa
-- inteira de cada fornecedor — o que a HBR mandou também — e os registros do sistema (ordem de compra, conta a pagar,
-- comprovante). Compra já fechada fora do sistema ou desistência = ninguém da cotação é cobrado; quem não foi escolhido
-- nunca recebe "fechamos com outro" (se perguntar pelo pedido, só o agradecimento neutro fixo).
--
-- app_settings.cotacao_sozinha:
--   'desligado' — o jeito de antes (aviso ao dono a cada resposta; vigia_cotacoes sugere a cobrança "só com seu OK");
--   'seco'      — o comprador lê, julga e ANOTA em cotacao_acoes o que faria, sem gravar preço nem mandar nada a
--                 ninguém (a simulação com os dados reais). O resto segue como antes. Nasce assim;
--   'ligado'    — age: confirma o recebimento, registra preço e prazo, cobra (dias úteis 9h–18h, até 2 vezes) e chama
--                 o dono só para o que é dele. O vigia_cotacoes deixa de sugerir cobrança (a edge cobra).

-- 1. As leituras de preço e prazo (uma por mensagem nova do fornecedor).
create table if not exists public.cotacao_leituras (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  phone_normalized text not null,
  fornecedor text,
  ultima_recebida_id uuid not null references public.whatsapp_messages(id) on delete cascade,
  ultima_recebida_em timestamptz not null,
  cotacoes jsonb not null default '[]'::jsonb,
  texto_do_fornecedor text,
  job_id uuid references public.ai_jobs(id) on delete set null,
  situacao text not null default 'pedido' check (situacao in ('pedido', 'pronto', 'falhou', 'sem_texto')),
  falha text,
  registrados integer not null default 0,
  resultado jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (supplier_id, ultima_recebida_id)
);
comment on table public.cotacao_leituras is
  'Comprador (17/12/2026): cada resposta nova de fornecedor a cotação aberta, lida pelo Claude do PC; os preços conferidos no trecho dele vão para quote_responses (modo ligado).';
create index if not exists cotacao_leituras_pedido_idx on public.cotacao_leituras (situacao) where situacao = 'pedido';

-- 2. O juízo da cotação: o contexto inteiro, a cada mudança na conversa (assinatura = última mensagem|situação|registros).
create table if not exists public.cotacao_juizos (
  id uuid primary key default gen_random_uuid(),
  quote_request_id uuid not null references public.quote_requests(id) on delete cascade,
  base text not null,
  assinatura text not null,
  contexto jsonb not null default '{}'::jsonb,
  registros jsonb not null default '[]'::jsonb,
  refs jsonb not null default '[]'::jsonb,
  job_id uuid references public.ai_jobs(id) on delete set null,
  situacao text not null default 'pedido' check (situacao in ('pedido', 'pronto', 'falhou')),
  falha text,
  resultado jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (quote_request_id, assinatura)
);
comment on table public.cotacao_juizos is
  'Comprador (17/12/2026): o juízo do Claude do PC sobre a cotação inteira (comprada fora do sistema, desistiu, quem pode ser cobrado, quem perguntou pelo pedido). resultado só com trechos conferidos.';
create index if not exists cotacao_juizos_cotacao_idx on public.cotacao_juizos (quote_request_id, criado_em desc);
create index if not exists cotacao_juizos_pedido_idx on public.cotacao_juizos (situacao) where situacao = 'pedido';

-- 3. As cobranças automáticas (no máximo 2 por fornecedor e cotação).
create table if not exists public.cotacao_cobrancas (
  id uuid primary key default gen_random_uuid(),
  quote_request_id uuid not null references public.quote_requests(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  phone_normalized text not null,
  numero integer not null check (numero between 1 and 5),
  mensagem text not null,
  enviada_em timestamptz not null default now(),
  unique (quote_request_id, supplier_id, numero)
);
comment on table public.cotacao_cobrancas is
  'Comprador (17/12/2026): as cobranças mandadas sozinho ao fornecedor parado há 24 h (até 2), com o juízo da conversa dizendo que podia.';

-- 4. O fornecedor disse que não tem nada (trecho conferido): não é cobrado e não trava o fechamento.
create table if not exists public.cotacao_declinadas (
  quote_request_id uuid not null references public.quote_requests(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  trecho text,
  criado_em timestamptz not null default now(),
  primary key (quote_request_id, supplier_id)
);
comment on table public.cotacao_declinadas is
  'Comprador (17/12/2026): fornecedor que respondeu que não tem nenhum item (ou não vai cotar), com o trecho dele.';

-- 5. O diário do comprador: o que fez (ligado) ou faria (seco), com o motivo. Uma linha por chave.
create table if not exists public.cotacao_acoes (
  id uuid primary key default gen_random_uuid(),
  chave text not null unique,
  modo text not null check (modo in ('seco', 'ligado')),
  tipo text not null check (tipo in ('cobranca', 'nao_cobra', 'neutro', 'aviso', 'preco')),
  quote_request_id uuid,
  supplier_id uuid,
  phone_normalized text,
  texto text,
  motivo text,
  criado_em timestamptz not null default now()
);
comment on table public.cotacao_acoes is
  'Comprador (17/12/2026): cada ação do comprador — cobrança, não cobrança (com o motivo), agradecimento neutro, aviso ao dono, preço lido. No modo seco é só o que ele faria.';
create index if not exists cotacao_acoes_criado_idx on public.cotacao_acoes (criado_em desc);

alter table public.cotacao_leituras enable row level security;
alter table public.cotacao_juizos enable row level security;
alter table public.cotacao_cobrancas enable row level security;
alter table public.cotacao_declinadas enable row level security;
alter table public.cotacao_acoes enable row level security;
do $$
declare t text;
begin
  foreach t in array array['cotacao_leituras', 'cotacao_juizos', 'cotacao_cobrancas', 'cotacao_declinadas', 'cotacao_acoes'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_admin_le') then
      execute format('create policy %I on public.%I for select to authenticated using (public.is_admin((select auth.uid())))', t || '_admin_le', t);
    end if;
  end loop;
end $$;
revoke insert, update, delete on public.cotacao_leituras, public.cotacao_juizos, public.cotacao_cobrancas,
  public.cotacao_declinadas, public.cotacao_acoes from anon, authenticated;

-- 6. A chave (nasce no seco: simula com os dados reais; o dono liga quando quiser).
insert into public.app_settings (key, value, description)
values ('cotacao_sozinha', 'seco',
  'Comprador da HBR: desligado = jeito de antes; seco = lê, julga e anota em cotacao_acoes o que faria, sem mandar nada; ligado = confirma o recebimento, registra preço e prazo, cobra quem não respondeu (até 2x, com o juízo da conversa) e chama o dono só para fechar e pagar.')
on conflict (key) do nothing;

-- 7. O vigia de antes, igual, com uma saída: no modo ligado quem cobra é a edge (com o juízo da conversa).
create or replace function public.vigia_cotacoes(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_fuso    constant text := 'America/Sao_Paulo';
  v_ligado  text;
  v_dono    text;
  v_dia     date := (p_agora at time zone c_fuso)::date;
  v_avisos  integer := 0;
  v_cotas   integer := 0;
  v_item    text;
  v_qtd     numeric;
  v_n_itens integer;
  v_assunto text;
  v_faltam  text;
  v_tem     text;
  v_cobra   text;
  v_texto   text;
  v_abre    text;
  v_r       jsonb;
  q         record;
begin
  select lower(trim(both '"' from s.value)) into v_ligado from public.app_settings s where s.key = 'vigia_cotacoes';
  if coalesce(v_ligado, 'desligado') <> 'ligado' then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  -- Comprador ligado (17/12/2026): a edge cotacao-sozinha cobra, olhando o juízo da conversa. Aqui não sugere nada.
  if exists (select 1 from public.app_settings s where s.key = 'cotacao_sozinha' and lower(trim(both '"' from s.value)) = 'ligado') then
    return jsonb_build_object('rodou', false, 'motivo', 'comprador_ligado');
  end if;
  select d.phone into v_dono from public._comprovante_dono() d;
  if v_dono is null then
    return jsonb_build_object('rodou', false, 'motivo', 'sem_dono');
  end if;

  for q in
    select a.quote_request_id, a.cotacao, min(a.pedido_em) as pedido_em,
           array_agg(a.fornecedor || ' ' || case a.situacao
                       when 'sem_resposta' then 'sem resposta'
                       when 'sem_preco_e_prazo' then 'sem preço e prazo'
                       when 'sem_preco' then 'sem preço'
                       else 'sem prazo' end
                     order by a.situacao = 'sem_resposta' desc, a.fornecedor)
             filter (where a.situacao <> 'completo' and a.parado_desde <= p_agora - interval '24 hours') as faltam,
           array_agg(a.fornecedor || ' ' || public._cotacao_dinheiro(a.preco)
                       || coalesce(', ' || a.prazo_dias || case when a.prazo_dias = 1 then ' dia' else ' dias' end, '')
                     order by a.preco, a.fornecedor)
             filter (where a.preco is not null) as tem
      from public.cotacoes_em_aberto(p_agora) a
     group by a.quote_request_id, a.cotacao
  loop
    continue when q.faltam is null;
    v_cotas := v_cotas + 1;

    select split_part(i.description, ',', 1), i.quantity, count(*) over ()
      into v_item, v_qtd, v_n_itens
      from public.quote_request_items i
     where i.quote_request_id = q.quote_request_id
     order by i.position, i.created_at
     limit 1;
    v_assunto := coalesce(public._agenda_primeira_minuscula(btrim(v_item)), 'itens da cotação')
                 || case when v_n_itens > 1 then ' e mais ' || (v_n_itens - 1) || case when v_n_itens = 2 then ' item' else ' itens' end
                         when v_qtd is not null and v_qtd <> 1 then ', ' || trim(to_char(v_qtd, 'FM999990.##'), '.') || ' peças'
                         else '' end;

    v_faltam := array_to_string(q.faltam[1:6], '; ')
                || case when cardinality(q.faltam) > 6 then '; e mais ' || (cardinality(q.faltam) - 6) else '' end;
    v_tem := case when q.tem is null then '' else ' Já veio: ' || array_to_string(q.tem[1:4], '; ') || '.' end;
    v_cobra := format('"Olá! Aqui é o Gustavo, da HBR Systems. Sobre o orçamento que pedi em %s (%s): consegue me passar o valor e o prazo? Obrigado!"',
                      to_char(q.pedido_em at time zone c_fuso, 'DD/MM'), v_assunto);

    -- A 1ª frase é a linha que o fechamento e a manhã mostram (o guardado corta na 1ª frase, 90 caracteres):
    -- ela sozinha diz o que é; o resto fica no aviso para quem abrir.
    v_abre := format('%s parada há 24 h: %s sem preço ou prazo; cobrança pronta', q.cotacao,
                     case when cardinality(q.faltam) = 1 then '1 fornecedor' else cardinality(q.faltam) || ' fornecedores' end);
    v_texto := format('%s. %s: %s.%s Cobrança sugerida, só mando com seu OK: %s',
                      v_abre, public._agenda_maiuscula(v_assunto), v_faltam, v_tem, v_cobra);
    if length(v_texto) > 600 then
      v_texto := format('%s. %s: %s. Cobrança sugerida, só mando com seu OK: %s',
                        v_abre, public._agenda_maiuscula(v_assunto), v_faltam, v_cobra);
    end if;
    if length(v_texto) > 600 then
      v_texto := format('%s. Faltam: %s. Veja em Compras e me diga quem cobrar.', v_abre, v_faltam);
    end if;

    v_r := public.aviso_registrar(jsonb_build_object(
      'phone', v_dono,
      'modo', public._retorno_modo_da_voz(),
      'fonte', 'cotacoes',
      'chave', 'cotacao:' || q.cotacao || ':' || v_dia,
      'assunto', 'cotacao:' || q.cotacao,
      'destino', 'proxima_fixa',
      'texto', left(v_texto, 600),
      'dados', jsonb_build_object('cotacao', q.cotacao, 'quote_request_id', q.quote_request_id,
                                  'pendentes', to_jsonb(q.faltam), 'cobranca', v_cobra),
      'agora', p_agora));
    if v_r ->> 'decisao' <> 'repetido' then
      v_avisos := v_avisos + 1;
    end if;
  end loop;

  return jsonb_build_object('rodou', true, 'cotacoes', v_cotas, 'avisos', v_avisos);
end;
$$;

comment on function public.vigia_cotacoes(timestamptz) is
  'Vigia de cotações (15/12/2026): fornecedor sem preço ou prazo e conversa parada há 24 h → aviso ao dono com a cobrança sugerida. Com o comprador ligado (cotacao_sozinha = ligado, 17/12/2026) não age: a edge cotacao-sozinha cobra.';
revoke all on function public.vigia_cotacoes(timestamptz) from public, anon, authenticated;
grant execute on function public.vigia_cotacoes(timestamptz) to service_role;

-- 8. A rodada do comprador: a cada 5 min, das 07h às 20h59 de Brasília (10h–23h59 UTC).
do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'cotacao-sozinha';
  perform cron.schedule('cotacao-sozinha', '*/5 10-23 * * *', $c$
    select net.http_post(
      url := 'https://okurngvcodmljjicopdp.supabase.co/functions/v1/cotacao-sozinha',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-cron-secret', (select value::text from public.app_settings where key = 'cron_worker_secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 60000)
  $c$);
end $$;

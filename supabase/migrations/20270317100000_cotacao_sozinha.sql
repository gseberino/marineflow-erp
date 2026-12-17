-- Cotação sozinha (17/12/2026).
--
-- O pedido do Gustavo: o assistente acompanha a cotação sem pedir autorização. Lê a resposta do fornecedor, registra
-- preço e prazo, compara, responde o fornecedor ("Recebido, obrigado! Já retorno."), cobra quem não respondeu e, quando
-- tem o necessário, deixa pronto para fechar. O dono só é chamado para fechar e pagar (dinheiro continua com ele).
--
-- Antes: cada resposta virava um aviso "responda: lê a resposta da X" (webhook) e a cobrança de 24 h ia ao dono "só com
-- seu OK" (vigia_cotacoes). Agora, com app_settings.cotacao_sozinha = 'ligado':
--   · webhook: confirma o recebimento ao fornecedor e não chama o dono;
--   · edge cotacao-sozinha (a cada 5 min, 07h–20h59 de Brasília): leitura pelo Claude do PC → quote_responses; aviso
--     de "pronta para fechar" e de dúvida que só o dono responde (cotacao_leituras guarda cada leitura);
--   · vigia_cotacoes: cobra sozinho quem está parado há 24 h, até 2 vezes por fornecedor e cotação (cotacao_cobrancas),
--     e só conta ao dono na próxima mensagem fixa;
--   · fornecedor que disse que não tem nada sai da cobrança (cotacao_declinadas);
--   · fornecedor que mandou foto, PDF ou vídeo não é cobrado (o dono é avisado: a leitura não abre mídia).
-- 'desligado' = tudo volta ao jeito de antes.

-- 1. As leituras da resposta do fornecedor (uma por mensagem nova dele).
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
  'Cotação sozinha (17/12/2026): cada resposta nova de fornecedor a cotação aberta, lida pelo Claude do PC; os preços conferidos vão para quote_responses. Vigia: edge cotacao-sozinha.';
create index if not exists cotacao_leituras_pedido_idx on public.cotacao_leituras (situacao) where situacao = 'pedido';
create index if not exists cotacao_leituras_criado_idx on public.cotacao_leituras (criado_em desc);

-- 2. As cobranças automáticas (no máximo 2 por fornecedor e cotação).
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
  'Cotação sozinha (17/12/2026): as cobranças que o vigia_cotacoes mandou sozinho ao fornecedor parado há 24 h (até 2).';

-- 3. O fornecedor disse que não tem nada (trecho conferido): não é cobrado e não trava o fechamento.
create table if not exists public.cotacao_declinadas (
  quote_request_id uuid not null references public.quote_requests(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  trecho text,
  criado_em timestamptz not null default now(),
  primary key (quote_request_id, supplier_id)
);
comment on table public.cotacao_declinadas is
  'Cotação sozinha (17/12/2026): fornecedor que respondeu que não tem nenhum item (ou não vai cotar), com o trecho dele.';

alter table public.cotacao_leituras enable row level security;
alter table public.cotacao_cobrancas enable row level security;
alter table public.cotacao_declinadas enable row level security;
drop policy if exists cotacao_leituras_admin_le on public.cotacao_leituras;
create policy cotacao_leituras_admin_le on public.cotacao_leituras for select to authenticated using (public.is_admin((select auth.uid())));
drop policy if exists cotacao_cobrancas_admin_le on public.cotacao_cobrancas;
create policy cotacao_cobrancas_admin_le on public.cotacao_cobrancas for select to authenticated using (public.is_admin((select auth.uid())));
drop policy if exists cotacao_declinadas_admin_le on public.cotacao_declinadas;
create policy cotacao_declinadas_admin_le on public.cotacao_declinadas for select to authenticated using (public.is_admin((select auth.uid())));
revoke insert, update, delete on public.cotacao_leituras, public.cotacao_cobrancas, public.cotacao_declinadas from anon, authenticated;

-- 4. A chave (nasce ligada: é o pedido do dono).
insert into public.app_settings (key, value, description)
values ('cotacao_sozinha', 'ligado',
  'Cotação sozinha: ligado = confirma o recebimento ao fornecedor, lê e registra preço e prazo, cobra quem não respondeu (até 2x) e chama o dono só para fechar; desligado = avisa o dono a cada resposta e a cobrança espera o OK dele.')
on conflict (key) do nothing;

-- 5. O vigia: com a chave ligada, cobra sozinho; desligada, o aviso de antes (texto igual).
create or replace function public.vigia_cotacoes(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_fuso    constant text := 'America/Sao_Paulo';
  v_ligado  text;
  v_sozinha boolean;
  v_dono    text;
  v_dia     date := (p_agora at time zone c_fuso)::date;
  v_avisos  integer := 0;
  v_cotas   integer := 0;
  v_cobradas integer := 0;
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
  v_n       integer;
  v_ultima  timestamptz;
  v_pede    text;
  v_nomes   text[];
  q         record;
  a         record;
begin
  select lower(trim(both '"' from s.value)) into v_ligado from public.app_settings s where s.key = 'vigia_cotacoes';
  if coalesce(v_ligado, 'desligado') <> 'ligado' then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  select lower(trim(both '"' from s.value)) = 'ligado' into v_sozinha from public.app_settings s where s.key = 'cotacao_sozinha';
  v_sozinha := coalesce(v_sozinha, false);
  select d.phone into v_dono from public._comprovante_dono() d;
  if v_dono is null and not v_sozinha then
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
             filter (where a.situacao <> 'completo' and a.parado_desde <= p_agora - interval '24 hours'
                       and not exists (select 1 from public.cotacao_declinadas d
                                        where d.quote_request_id = a.quote_request_id and d.supplier_id = a.supplier_id)) as faltam,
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

    if v_sozinha then
      -- Cobra sozinho: cada fornecedor parado há 24 h, até 2 vezes, com 24 h entre uma e outra. Texto fixo.
      v_nomes := '{}';
      for a in
        select c.supplier_id, c.fornecedor, c.fone, c.situacao
          from public.cotacoes_em_aberto(p_agora) c
          join public.suppliers sp on sp.id = c.supplier_id
         where c.quote_request_id = q.quote_request_id
           and c.situacao <> 'completo'
           and c.parado_desde <= p_agora - interval '24 hours'
           and c.fone is not null
           and not coalesce(sp.opt_out_whatsapp, false)
           and not exists (select 1 from public.cotacao_declinadas d
                            where d.quote_request_id = c.quote_request_id and d.supplier_id = c.supplier_id)
           -- Mandou foto, PDF ou vídeo depois do pedido: o preço pode estar ali (a leitura não abre). Não cobra;
           -- o dono já recebeu o aviso da edge cotacao-sozinha.
           and not exists (select 1 from public.whatsapp_messages m
                            where m.phone_normalized = c.fone and m.direction = 'inbound'
                              and m.occurred_at >= c.pedido_em
                              and (m.message_type in ('image', 'document', 'video')
                                   or btrim(coalesce(m.body, '')) in ('[image]', '[document]', '[video]')))
      loop
        select coalesce(max(cc.numero), 0), max(cc.enviada_em) into v_n, v_ultima
          from public.cotacao_cobrancas cc
         where cc.quote_request_id = q.quote_request_id and cc.supplier_id = a.supplier_id;
        continue when v_n >= 2 or (v_ultima is not null and v_ultima > p_agora - interval '24 hours');
        v_pede := case a.situacao when 'sem_preco' then 'o valor'
                                  when 'sem_prazo' then 'o prazo de entrega'
                                  else 'o valor e o prazo' end;
        v_cobra := case when v_n = 0
          then format('Olá! Aqui é o Gustavo, da HBR Systems. Sobre o orçamento que pedi em %s (%s, %s): consegue me passar %s? Obrigado!',
                      to_char(q.pedido_em at time zone c_fuso, 'DD/MM'), v_assunto, q.cotacao, v_pede)
          else format('Olá! Passando de novo sobre o orçamento de %s (%s, %s): consegue me passar %s? Obrigado!',
                      to_char(q.pedido_em at time zone c_fuso, 'DD/MM'), v_assunto, q.cotacao, v_pede) end;
        insert into public.cotacao_cobrancas (quote_request_id, supplier_id, phone_normalized, numero, mensagem, enviada_em)
        values (q.quote_request_id, a.supplier_id, a.fone, v_n + 1, v_cobra, p_agora)
        on conflict do nothing;
        if found then
          insert into public.whatsapp_send_queue (phone_normalized, message, source, source_ref_id, priority, dedupe_key)
          values (a.fone, v_cobra, 'cobranca_cotacao', q.quote_request_id, 2,
                  'cobranca_cotacao:' || q.quote_request_id || ':' || a.supplier_id || ':' || (v_n + 1))
          on conflict do nothing;
          v_cobradas := v_cobradas + 1;
          v_nomes := v_nomes || (a.fornecedor || case when v_n = 1 then ' (2ª vez)' else '' end);
        end if;
      end loop;
      -- Ao dono, só na próxima mensagem fixa (manhã/fechamento): não interrompe.
      if cardinality(v_nomes) > 0 and v_dono is not null then
        v_r := public.aviso_registrar(jsonb_build_object(
          'phone', v_dono,
          'modo', public._retorno_modo_da_voz(),
          'fonte', 'cotacoes',
          'chave', 'cotacao:' || q.cotacao || ':' || v_dia,
          'assunto', 'cotacao:' || q.cotacao,
          'destino', 'proxima_fixa',
          'texto', left(format('%s: cobrei sozinho %s. %s: falta preço ou prazo.', q.cotacao,
                               array_to_string(v_nomes, ', '), public._agenda_maiuscula(v_assunto)), 600),
          'dados', jsonb_build_object('cotacao', q.cotacao, 'quote_request_id', q.quote_request_id, 'cobrados', to_jsonb(v_nomes)),
          'agora', p_agora));
        if v_r ->> 'decisao' <> 'repetido' then
          v_avisos := v_avisos + 1;
        end if;
      end if;
      continue;
    end if;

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

  return jsonb_build_object('rodou', true, 'sozinha', v_sozinha, 'cotacoes', v_cotas, 'avisos', v_avisos, 'cobrancas', v_cobradas);
end;
$$;

comment on function public.vigia_cotacoes(timestamptz) is
  'Vigia de cotações (15/12/2026; cotação sozinha 17/12/2026): fornecedor sem preço ou prazo e conversa parada há 24 h. Com cotacao_sozinha ligada, cobra sozinho (até 2 vezes, cotacao_cobrancas) e conta ao dono na próxima mensagem fixa; desligada, avisa o dono com a cobrança sugerida.';
revoke all on function public.vigia_cotacoes(timestamptz) from public, anon, authenticated;
grant execute on function public.vigia_cotacoes(timestamptz) to service_role;

-- 6. A rodada: a cada 5 min, das 07h às 20h59 de Brasília (10h–23h59 UTC).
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

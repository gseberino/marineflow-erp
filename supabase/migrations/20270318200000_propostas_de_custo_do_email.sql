-- Proposta de custo do anexo do fornecedor no e-mail (item 8, 17/12/2026). Pedido do dono: "Ler anexos de nota/orçamento
-- de fornecedor no e-mail e propor custo, para aprovação."
--
-- O e-mail de fornecedor com anexo de nota ou orçamento (NF-e XML lido sem IA; PDF sem XML lido pelo Claude do PC) vira
-- UMA proposta: os itens casados com o cadastro, o custo de hoje, a última compra, a variação e a OS provável. Nada é
-- gravado sozinho: o dono aprova (aprovar_proposta_de_custo, cartão com o "sim") e só então o custo do produto
-- (update_product) e, numa nota, a despesa na OS (add_service_order_expense) são gravados, pelo caminho de sempre.
-- Recusar não muda nada. Código: supabase/functions/_shared/email/anexo-custo.ts, proposta-de-custo.ts,
-- email-imap/custo.ts e _shared/ai/tools/custo-do-email.ts.
--
-- Por que uma tabela (e não a pendência do assistente): a proposta nasce longe de qualquer conversa (na rodada do
-- email-imap), espera o PC (às vezes a noite inteira), pode não dar em nada (ilegível, boleto, sem itens) e o dono a vê
-- quando quiser — como as propostas de lançamento do extrato (finance_review_queue). A pendência (o cartão) nasce só
-- quando o dono pede para aprovar.
--
-- Chave nova: email_anexo_custo = 'sombra' (lê e monta a proposta, não avisa o dono). 'ligado' avisa; 'desligado' para.
--
-- NÃO APLICADA. Aplicar (dois passos, a versão se registra à mão):
--   npx supabase db query --linked -f supabase/migrations/20270318200000_propostas_de_custo_do_email.sql
--   npx supabase db query --linked -e "insert into supabase_migrations.schema_migrations (version, name) values ('20270318200000', 'propostas_de_custo_do_email');"

create table if not exists public.propostas_de_custo (
  id uuid primary key default gen_random_uuid(),
  -- o número que o dono fala ("mostra a proposta de custo 7")
  numero bigint generated always as identity unique,
  email_message_id uuid not null unique references public.email_messages(id) on delete cascade,
  anexo_id uuid references public.email_attachments(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  origem text check (origem in ('xml', 'pdf', 'imagem')),
  status text not null default 'na_fila' check (status in (
    'na_fila',            -- a rodada pegou o e-mail e ainda não acabou (rodada que caiu: a próxima tenta, até 3 vezes)
    'aguardando_o_pc',    -- o texto do PDF está na fila do Claude do PC (job_id)
    'aguardando_o_dono',  -- a proposta está pronta
    'aplicando',          -- o dono aprovou e a gravação está em curso (trava contra o duplo "sim")
    'aprovada',
    'recusada',
    'sem_proposta',       -- não é nota nem orçamento, não tem itens, é só boleto, nota de outro destinatário
    'ilegivel',           -- imagem, PDF escaneado ou arquivo que não abriu
    'falhou'              -- o PC não respondeu no prazo, recusou ou respondeu fora do esquema
  )),
  motivo text check (motivo is null or char_length(motivo) <= 200),
  tentativas smallint not null default 0 check (tentativas between 0 and 10),
  job_id uuid references public.ai_jobs(id) on delete set null,
  -- o modo da chave quando a proposta nasceu
  modo text not null check (modo in ('sombra', 'ligado')),
  tipo_documento text check (tipo_documento in ('orcamento', 'nota_fiscal', 'pedido', 'boleto', 'outro')),
  -- o cabeçalho lido (número, datas, prazo, condição, frete, impostos, desconto, total, referência): DADO DE FORA
  documento jsonb check (documento is null or (jsonb_typeof(documento) = 'object' and octet_length(documento::text) <= 20000)),
  -- os itens com o casamento: [{n, codigo, descricao, quantidade, unidade, valor_unitario, valor_total, produto_id,
  -- produto_nome, casou_por, custo_atual, ultima_compra, custo_proposto, custo_com_rateio, variacao_pct, aplicar, alerta}]
  itens jsonb not null default '[]'::jsonb check (jsonb_typeof(itens) = 'array' and octet_length(itens::text) <= 200000),
  alertas jsonb not null default '[]'::jsonb check (jsonb_typeof(alertas) = 'array'),
  total numeric(14, 2),
  os_sugerida_id uuid references public.service_orders(id) on delete set null,
  os_motivo text check (os_motivo is null or char_length(os_motivo) <= 200),
  -- o aviso ao dono: null = ainda não avaliado; 'sombra' = não avisado de propósito; 'guardado' (portão, próxima
  -- mensagem fixa); 'enviado' (fila do WhatsApp); 'falhou'
  aviso text check (aviso in ('sombra', 'guardado', 'enviado', 'falhou')),
  avisado_em timestamptz,
  decidido_por uuid,
  decidido_em timestamptz,
  -- o que a aprovação gravou (custos, despesa) ou o motivo da recusa
  resultado jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

comment on table public.propostas_de_custo is
  'Proposta de custo do anexo (nota/orçamento) de fornecedor no e-mail — só vale com a aprovação do dono (aprovar_proposta_de_custo). Item 8, 17/12/2026.';

create index if not exists propostas_de_custo_status_idx on public.propostas_de_custo (status, criado_em desc);
create index if not exists propostas_de_custo_job_idx on public.propostas_de_custo (job_id) where job_id is not null;

alter table public.propostas_de_custo enable row level security;
revoke all on table public.propostas_de_custo from public, anon;
grant select on table public.propostas_de_custo to authenticated;
grant all on table public.propostas_de_custo to service_role;
drop policy if exists propostas_de_custo_select on public.propostas_de_custo;
create policy propostas_de_custo_select on public.propostas_de_custo
  for select to authenticated using (public.is_admin_or_financial((select auth.uid())));

insert into public.app_settings (key, value, description) values
  ('email_anexo_custo', 'sombra',
   'Anexo de nota/orçamento de fornecedor no e-mail → proposta de custo: desligado | sombra (lê e monta a proposta, não avisa o dono) | ligado (avisa). Item 8, 17/12/2026.')
on conflict (key) do nothing;

-- Cobrança segue a conta a receber (item cancelado, conserto "cobranca"; desenho final-cobranca.json, 27/11/2026).
--
-- O defeito: a cobrança ligada a uma conta (collections.receivable_id) guardava o valor e o vencimento do dia em que
-- nasceu. O gatilho trg_sync_collection_from_receivable só disparava em UPDATE OF status e só agia quando a conta ficava
-- paga — mudança de valor, de pagamento parcial ou de vencimento da conta nunca chegava à cobrança. Em 27/11 havia 5
-- cobranças abertas desatualizadas (3 valores, 2 vencimentos); o acerto delas é escrita de dados e fica FORA desta
-- migration (arquivo separado, com o OK nomeado do dono).
--
-- A regra (decisões recomendadas, ainda sem resposta do dono — trocar depois é mexer só aqui):
--   CB-1 o valor da cobrança aberta é o SALDO da conta (amount − paid_amount);
--   CB-2 A a cobrança ligada a conta segue SEMPRE a conta (valor e vencimento), também ao nascer;
--   CB-4 'vencida' cujo vencimento novo é hoje ou depois volta a 'enviada' (já saiu mensagem) ou 'pendente';
--   CB-6 pagamento desfeito (conta paga volta a dever): a última cobrança paga da conta reabre com o saldo.
--   CB-3 (conta cancelada cancela a cobrança) NÃO entra: fica para a F2 do item cancelado.
--
-- Corpo de produção lido em 27/11/2026 (pg_get_functiondef):
--   public.sync_collection_from_receivable  md5 83d938aa6fae4df128eeccc93fab4332 (search_path 'public'; só o ramo 'paid')
--   gatilho: AFTER UPDATE OF status ON public.receivables
-- Ordem dos gatilhos BEFORE em collections (alfabética): collections_updated_at, trg_collections_nasce_com_a_conta (novo),
-- trg_collections_trava_fatura — a trava da fatura vê o valor já copiado da conta.
-- Fatura: a conta de uma fatura só muda dentro de fatura_* (marca marineflow.fatura acesa); o UPDATE em cascata herda a
-- marca e passa pela _fatura_trava_cobranca. Sem laço: nada em collections escreve em receivables.
-- Idempotente: create or replace + drop trigger if exists.

-- ── 1a) a conta muda → a cobrança aberta acompanha ────────────────────────────────────────────────────────────────────
create or replace function public.sync_collection_from_receivable()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_abertas constant text[] := array['pending', 'sent', 'viewed', 'overdue', 'disputed'];
  v_hoje   date    := (now() at time zone 'America/Sao_Paulo')::date;
  v_saldo  numeric := round(greatest(new.amount - coalesce(new.paid_amount, 0), 0), 2);
  -- o que faltava antes deste pagamento: o valor da última parcela que quitou a conta
  v_ultima numeric := round(greatest(new.amount - coalesce(old.paid_amount, 0), 0), 2);
begin
  -- a) a conta ficou paga: fecha a cobrança aberta (como antes) e grava nela o valor da última parcela
  --    (antes ficava o valor velho; ajustar_ao_valor_do_banco deixava 2.869,50 com 2.800 pagos).
  if new.status = 'paid' and old.status is distinct from 'paid' then
    update public.collections c
       set status = 'paid', paid_at = now(), paid_amount = new.paid_amount, payment_confirmed_by = 'auto',
           amount = case when v_ultima > 0 then v_ultima else c.amount end
     where c.receivable_id = new.id and c.status = any(v_abertas);
    return new;
  end if;

  -- d) [CB-6] a conta deixou de ser paga e voltou a dever (estorno, desfazer Pix, reabrir OS): reabre a última cobrança
  --    paga dela, com o saldo — a não ser que a conta já tenha outra cobrança aberta.
  if old.status = 'paid' and new.status not in ('paid', 'cancelled') and v_saldo > 0
     and not exists (select 1 from public.collections o where o.receivable_id = new.id and o.status = any(v_abertas)) then
    update public.collections c
       set status = case when c.last_auto_sent_at is not null
                          or exists (select 1 from public.collection_contacts k
                                      where k.collection_id = c.id and k.contact_type = 'whatsapp_sent')
                         then 'sent' else 'pending' end,
           amount = v_saldo, due_date = new.due_date,
           paid_at = null, paid_amount = null, paid_method = null, payment_confirmed_by = null,
           notes = concat_ws(E'\n', nullif(btrim(c.notes), ''),
                             '[' || to_char(v_hoje, 'DD/MM') || '] Reaberta: o pagamento da conta foi desfeito.')
     where c.id = (select x.id from public.collections x
                    where x.receivable_id = new.id and x.status = 'paid'
                    order by x.paid_at desc nulls last, x.created_at desc
                    limit 1);
    return new;
  end if;

  -- Conta fechada ou sem saldo: nada a copiar. Saldo 0 sem 'paid' não deve existir (PLANO 3.5: a redistribuição grava o
  -- status pelo _situacao_do_saldo); a cobrança não vai a R$ 0.
  if new.status in ('paid', 'cancelled') or v_saldo <= 0 then
    return new;
  end if;

  -- c) a cobrança aberta copia o saldo e o vencimento da conta. [CB-4] vencida com vencimento novo hoje ou depois
  --    volta a 'enviada' (já saiu mensagem) ou 'pendente'. Só grava o que mudou.
  update public.collections c
     set amount = v_saldo,
         due_date = new.due_date,
         status = case when c.status = 'overdue' and new.due_date >= v_hoje
                       then case when c.last_auto_sent_at is not null
                                   or exists (select 1 from public.collection_contacts k
                                               where k.collection_id = c.id and k.contact_type = 'whatsapp_sent')
                                  then 'sent' else 'pending' end
                       else c.status end
   where c.receivable_id = new.id
     and c.status = any(v_abertas)
     and (c.amount, c.due_date) is distinct from (v_saldo, new.due_date);
  return new;
end $function$;

drop trigger if exists trg_sync_collection_from_receivable on public.receivables;
create trigger trg_sync_collection_from_receivable
  after update of status, amount, paid_amount, due_date on public.receivables
  for each row execute function public.sync_collection_from_receivable();

-- ── 1b) a cobrança nasce (ou é religada) com o saldo e o vencimento da conta ─────────────────────────────────────────
-- [CB-2 A] o valor digitado numa cobrança ligada a conta não fica: vale o da conta. A tela "Nova cobrança" e o
-- criar_cobranca do assistente mostram isso antes de gravar (não ignoram calados).
create or replace function public._cobranca_nasce_com_a_conta()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  r record;
  v_saldo numeric;
begin
  if new.receivable_id is null or new.status not in ('pending', 'sent', 'viewed', 'overdue', 'disputed') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.receivable_id is not distinct from old.receivable_id then
    return new;
  end if;
  select x.amount, x.paid_amount, x.due_date, x.status into r from public.receivables x where x.id = new.receivable_id;
  if not found or r.status in ('paid', 'cancelled') then
    return new;
  end if;
  v_saldo := round(greatest(r.amount - coalesce(r.paid_amount, 0), 0), 2);
  if v_saldo > 0 then
    new.amount := v_saldo;
  end if;
  new.due_date := r.due_date;
  return new;
end $function$;

drop trigger if exists trg_collections_nasce_com_a_conta on public.collections;
create trigger trg_collections_nasce_com_a_conta
  before insert or update of receivable_id on public.collections
  for each row execute function public._cobranca_nasce_com_a_conta();

-- ── 1c) trilha: o histórico padrão também em collections (o valor que o cliente viu fica no audit_log) ───────────────
drop trigger if exists trg_historico on public.collections;
create trigger trg_historico
  after insert or update or delete on public.collections
  for each row execute function private.historico_registrar('service_order_id', 'service_orders', 'last_auto_sent_at');

-- ── 1d) grants: funções de gatilho, ninguém chama direto (gatilho não pede EXECUTE de quem dispara) ──────────────────
revoke all on function public.sync_collection_from_receivable() from public, anon, authenticated;
revoke all on function public._cobranca_nasce_com_a_conta() from public, anon, authenticated;
grant execute on function public.sync_collection_from_receivable() to service_role;
grant execute on function public._cobranca_nasce_com_a_conta() to service_role;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270303100000', 'cobranca_segue_a_conta')
on conflict (version) do nothing;

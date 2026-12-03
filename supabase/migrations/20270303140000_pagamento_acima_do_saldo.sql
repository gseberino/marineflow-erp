-- Pagamento confirmado acima do saldo da conta a receber é recusado (CD-08, OK do dono em 27/11/2026: "Sim, com a mesma
-- regra da fatura").
--
-- Antes: register_payment_and_update_balance aceitava qualquer valor numa conta a receber, até um acima do que ela devia
-- (ex.: confirmar a cobrança 8afdd35f com o valor velho lançaria R$ 10.498,60 numa conta de R$ 8.178,60). A fatura
-- (fatura_receber) já recusava. Agora a conta a receber segue a MESMA régua (dono, 02/10/2026):
--   - em dinheiro (cash): nada a mais. O que passa do saldo é troco.
--   - Pix/transferência/cartão/cheque: até R$ 10 a mais entra (é receita, como no Pix da fatura; aqui fica como
--     paid_amount acima do valor da conta, que o saldo, a OS e a cobrança já tratam com >= e GREATEST). De R$ 10 a R$ 100
--     a mais é decisão do dono. Acima de R$ 100 é preciso avaliar o porquê. Nos dois casos a frase diz o que perguntar.
--   - conta a receber CANCELADA não recebe pagamento (achado da revisão: o corpo antigo a devolvia a 'paid'; é o mesmo
--     padrão de aplicar_entrada_em_contas e conciliar_lancamento).
-- Contas a PAGAR (p_payable_id) ficam como estavam: pagar fornecedor com juros/multa é caso real e não está no CD-08.
--
-- Partindo do corpo de PRODUÇÃO (md5 8799daac245ba7694b0b047e3a770bb2 em 02/12/2026). Mudanças:
--   1. a conta é travada (FOR UPDATE) e o saldo calculado ANTES do INSERT do pagamento: dois pagamentos ao mesmo tempo
--      não passam juntos pela régua;
--   2. a régua acima e a recusa da conta cancelada, só para conta a receber;
--   3. o resto do corpo é o mesmo (soma dos confirmados, status, balance_amount, retorno).
-- Assinatura, grants e SECURITY DEFINER não mudam (create or replace com a mesma assinatura mantém o ACL).

create or replace function public.register_payment_and_update_balance(p_receivable_id uuid, p_payable_id uuid, p_amount numeric, p_payment_date date, p_payment_method text, p_installments integer, p_card_fee_percent numeric, p_net_amount numeric, p_notes text, p_autor uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_receita constant numeric := 10;   -- dono, 02/10/2026: até R$ 10 a mais é receita (a mesma régua da fatura_receber)
  c_avaliar constant numeric := 100;  -- acima de R$ 100, avaliar o porquê
  v_payment_id      UUID;
  v_total_paid      NUMERIC;
  v_original_amount NUMERIC;
  v_new_balance     NUMERIC;
  v_new_status      TEXT;
  v_table_name      TEXT;
  v_parent_id       UUID;
  v_ja_pago         NUMERIC;
  v_saldo           NUMERIC;
  v_sobra           NUMERIC;
  v_status_conta    TEXT;
BEGIN
  -- Autorização: admin ou financeiro — o usuário da sessão ou, pelo assistente, quem pediu.
  PERFORM public._autor_do_financeiro(p_autor);

  -- Validação de valor positivo
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'O valor do pagamento deve ser maior que zero (recebido: %)', p_amount;
  END IF;

  IF p_card_fee_percent IS NOT NULL AND (p_card_fee_percent < 0 OR p_card_fee_percent > 100) THEN
    RAISE EXCEPTION 'Percentual de taxa de cartão inválido: %', p_card_fee_percent;
  END IF;

  -- Conta a receber: trava a conta e confere o valor contra o saldo ANTES de gravar o pagamento (CD-08).
  IF p_receivable_id IS NOT NULL THEN
    SELECT r.amount, r.status INTO v_original_amount, v_status_conta
      FROM public.receivables r WHERE r.id = p_receivable_id FOR UPDATE;
    IF FOUND THEN
      IF v_status_conta = 'cancelled' THEN
        RAISE EXCEPTION 'Esta conta a receber está cancelada: o pagamento de % não entra. Se o cliente pagou, lance na conta certa dele.',
          public._brl(p_amount) USING ERRCODE = '22023';
      END IF;
      SELECT COALESCE(SUM(pg.amount), 0) INTO v_ja_pago
        FROM public.payments pg
       WHERE pg.receivable_id = p_receivable_id AND pg.status = 'confirmed';
      v_saldo := round(GREATEST(v_original_amount - v_ja_pago, 0), 2);
      v_sobra := round(p_amount - v_saldo, 2);
      IF v_sobra > 0.005 THEN
        IF v_saldo <= 0.005 THEN
          RAISE EXCEPTION 'Esta conta a receber já está quitada (valor %, pago %): o pagamento de % não entra. Se o cliente pagou de novo, pode ser outra conta dele ou crédito: confira antes.',
            public._brl(v_original_amount), public._brl(v_ja_pago), public._brl(p_amount) USING ERRCODE = '22023';
        ELSIF p_payment_method = 'cash' THEN
          RAISE EXCEPTION 'Recebido em dinheiro (%) passa do saldo da conta (%) em %. Registre só o saldo: o resto é troco.',
            public._brl(p_amount), public._brl(v_saldo), public._brl(v_sobra) USING ERRCODE = '22023';
        ELSIF v_sobra > c_avaliar THEN
          RAISE EXCEPTION 'O pagamento (%) passa do saldo da conta (%) em %. Acima de R$ 100 é preciso avaliar o porquê antes: pode ser outra conta do cliente ou crédito dele.',
            public._brl(p_amount), public._brl(v_saldo), public._brl(v_sobra) USING ERRCODE = '22023';
        ELSIF v_sobra > c_receita THEN
          RAISE EXCEPTION 'O pagamento (%) passa do saldo da conta (%) em %. Entre R$ 10 e R$ 100 a mais é decisão do dono: pergunte se a sobra é sinal/adiantamento ou se o Pix também paga outra conta.',
            public._brl(p_amount), public._brl(v_saldo), public._brl(v_sobra) USING ERRCODE = '22023';
        END IF;
        -- até R$ 10 a mais (fora dinheiro): entra — a sobra é receita da conta (paid_amount passa do valor).
      END IF;
    END IF;
  END IF;

  INSERT INTO public.payments (
    receivable_id, payable_id, amount, payment_date, payment_method,
    installments, card_fee_percent, net_amount, notes, status
  ) VALUES (
    p_receivable_id, p_payable_id, p_amount, p_payment_date, p_payment_method,
    p_installments, p_card_fee_percent, p_net_amount, p_notes, 'confirmed'
  ) RETURNING id INTO v_payment_id;

  IF p_receivable_id IS NOT NULL THEN
    v_table_name := 'receivables';
    v_parent_id  := p_receivable_id;
  ELSIF p_payable_id IS NOT NULL THEN
    v_table_name := 'payables';
    v_parent_id  := p_payable_id;
  ELSE
    RAISE EXCEPTION 'Deve fornecer receivable_id ou payable_id';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_total_paid
  FROM public.payments
  WHERE (receivable_id = p_receivable_id OR payable_id = p_payable_id)
    AND status = 'confirmed';

  IF v_table_name = 'receivables' THEN
    SELECT amount INTO v_original_amount FROM public.receivables WHERE id = v_parent_id FOR UPDATE;
  ELSE
    SELECT amount INTO v_original_amount FROM public.payables WHERE id = v_parent_id FOR UPDATE;
  END IF;

  v_new_balance := GREATEST(0, v_original_amount - v_total_paid);

  IF v_total_paid >= v_original_amount THEN
    v_new_status := 'paid';
  ELSIF v_total_paid > 0 THEN
    v_new_status := 'partially_paid';
  ELSE
    v_new_status := 'pending';
  END IF;

  IF v_table_name = 'receivables' THEN
    UPDATE public.receivables SET paid_amount=v_total_paid, balance_amount=v_new_balance, status=v_new_status WHERE id=v_parent_id;
  ELSE
    UPDATE public.payables SET paid_amount=v_total_paid, balance_amount=v_new_balance, status=v_new_status WHERE id=v_parent_id;
  END IF;

  RETURN json_build_object('payment_id',v_payment_id,'total_paid',v_total_paid,'balance_amount',v_new_balance,'status',v_new_status);
END;
$function$;

insert into supabase_migrations.schema_migrations (version, name)
values ('20270303140000', 'pagamento_acima_do_saldo') on conflict do nothing;

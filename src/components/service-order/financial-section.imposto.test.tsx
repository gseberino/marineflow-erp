// O imposto da OS em % (item cancelado, conserto "imposto", 27/11/2026).
//
// O botão grava o % (tax_pct) — a mesma alíquota da comissão, com o % no rótulo — e o banco calcula o R$, que
// acompanha o total quando itens mudam. Digitar o R$ à mão faz dele valor fixo (tax_pct nulo). A seção mostra o
// imposto EFETIVO (o calculado pelo % ou o fixo), com a legenda que diz qual dos dois vale.
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n';
import { FinancialSection } from './financial-section';
import { computeOsFinancials } from '@/lib/os-financials';

function Palco({ inicial = {}, impostoPct = 6 }: { inicial?: Record<string, any>; impostoPct?: number }) {
  const [form, setForm] = useState<Record<string, any>>({
    payment_conditions: '', payment_condition_preset_id: '', custom_payment_installments: null,
    discount_amount: 0, tax_amount: 0, tax_pct: null, ...inicial,
  });
  const set = (campo: string, valor: unknown) => setForm((f) => ({ ...f, [campo]: valor }));
  // a mesma conta do formulário de verdade (ServiceOrderForm → computeOsFinancials)
  const fin = computeOsFinancials({
    laborCost: 1000, partsCost: 500, operationalCost: 0, travelCost: 0, isTravelBillable: true, subcontractCost: 0,
    discountAmount: form.discount_amount || 0, taxAmount: form.tax_amount || 0, taxPct: form.tax_pct ?? null,
    cardFeePassthroughEnabled: false, cardInstallments: 1, cardFees: [],
  });

  return (
    <I18nProvider>
      <FinancialSection
        showFinancialDialog setShowFinancialDialog={vi.fn()}
        form={form} set={set} setForm={setForm}
        orderId="os-1" orderData={{ id: 'os-1', converted_to_os_at: null, payment_conditions: null }}
        isNew={false} isLocked={false} clientView={false}
        laborCost={1000} partsCost={500} operationalCost={0} expensesTotal={0}
        subtotal={fin.subtotal} base={fin.base} grandTotal={fin.grandTotal} discountRatio={fin.discountRatio}
        cardFeeAmount={0} signalAmount={null}
        discountServicesPct={0} discountPartsPct={0} applyBulkLineDiscount={vi.fn()}
        impostoPct={impostoPct} taxAmount={fin.taxAmount} defaultQuoteValidityDays={15}
        paymentPresets={[]} selectedPreset={undefined}
        installmentRows={[]} calcInstallmentAmount={() => 0}
        cardFees={[]} selectedInstallments={1} setSelectedInstallments={vi.fn()}
        setDepositFromFinancial={vi.fn()} setDepositDialogOpen={vi.fn()}
        handleGenerateCollections={vi.fn()} generatingCollections={false}
        osCollections={[]} commissionableUsers={[]}
      />
      <pre data-testid="form">{JSON.stringify({ tax_pct: form.tax_pct, tax_amount: form.tax_amount })}</pre>
    </I18nProvider>
  );
}

const estado = () => JSON.parse(screen.getByTestId('form').textContent || '{}');
const legenda = () => screen.queryByTestId('legenda-do-imposto')?.textContent ?? null;

describe('imposto da OS em %', () => {
  it('o botão mostra o % e grava tax_pct; o R$ efetivo e a legenda acompanham', async () => {
    const user = userEvent.setup();
    render(<Palco />);
    await user.click(screen.getByRole('button', { name: 'Aplicar imposto 6%' }));
    expect(estado()).toEqual({ tax_pct: 6, tax_amount: 0 });
    expect(legenda()).toMatch(/6% sobre R\$\s?1\.500,00 · acompanha o total/);
    expect(screen.getByDisplayValue('90,00')).toBeInTheDocument();
  });

  it('sem alíquota cadastrada não há botão', () => {
    render(<Palco impostoPct={0} />);
    expect(screen.queryByRole('button', { name: /Aplicar imposto/ })).toBeNull();
    expect(legenda()).toBeNull();
  });

  it('digitar o R$ à mão solta o %: vira valor fixo', () => {
    render(<Palco inicial={{ tax_pct: 6, tax_amount: 90 }} />);
    fireEvent.change(screen.getByDisplayValue('90,00'), { target: { value: '6400' } });
    expect(estado()).toEqual({ tax_pct: null, tax_amount: 64 });
    expect(legenda()).toBe('valor fixo');
  });

  it('Zerar limpa o % e o R$', async () => {
    const user = userEvent.setup();
    render(<Palco inicial={{ tax_pct: 6, tax_amount: 90 }} />);
    await user.click(screen.getByRole('button', { name: 'Zerar' }));
    expect(estado()).toEqual({ tax_pct: null, tax_amount: 0 });
    expect(legenda()).toBeNull();
  });

  it('o resumo do total mostra o imposto efetivo (o do %, não o R$ gravado)', () => {
    // desconto 100 → base do imposto 1.400 → 6% = 84; o R$ gravado (999) não vale com o %
    render(<Palco inicial={{ tax_pct: 6, tax_amount: 999, discount_amount: 100 }} />);
    expect(screen.getByText(/Imposto \+R\$\s?84,00/)).toBeInTheDocument();
    expect(legenda()).toMatch(/6% sobre R\$\s?1\.400,00/);
  });
});

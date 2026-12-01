import { describe, expect, it } from 'vitest';
import { assinaturaDoPayload, formatarPctDoImposto, impostoNoPayload, impostoPeloPct } from './imposto-da-os';

describe('impostoPeloPct — a mesma conta do banco (round(numeric, 2))', () => {
  it('ORÇ-00143: 6% de 6.062,19 = 363,73', () => {
    expect(impostoPeloPct(6062.19, 6)).toBe(363.73);
  });

  it('meio centavo sobe, como no Postgres (o round2 em ponto flutuante às vezes desce)', () => {
    expect(impostoPeloPct(1234.25, 6)).toBe(74.06);
    // 6% de 16,75 = 1,005 → o banco dá 1,01; Math.round(1,005 × 100) / 100 dá 1,00
    expect(impostoPeloPct(16.75, 6)).toBe(1.01);
    expect(Math.round((16.75 * 6 / 100) * 100) / 100).toBe(1);
  });

  it('base negativa (desconto maior que o subtotal) → 0, nunca negativo', () => {
    expect(impostoPeloPct(-500, 6)).toBe(0);
    expect(impostoPeloPct(0, 6)).toBe(0);
  });

  it('% com 4 casas', () => {
    expect(impostoPeloPct(1000, 5.4321)).toBe(54.32);
    expect(impostoPeloPct(1000, 12)).toBe(120);
  });
});

describe('impostoNoPayload — o imposto só vai quando a pessoa mexeu nele nesta visita', () => {
  const payload = { problem_description: 'x', tax_amount: 90, tax_pct: 6, discount_amount: 0 };

  it('sem mexer (igual à última leitura): o payload não leva nenhuma das duas chaves', () => {
    const p = impostoNoPayload(payload, { tax_pct: 6, tax_amount: 90 }, { tax_pct: 6, tax_amount: 90 });
    expect('tax_pct' in p).toBe(false);
    expect('tax_amount' in p).toBe(false);
    expect(p.problem_description).toBe('x');
  });

  it('aplicou o %: vai só o %, o banco calcula o R$', () => {
    const p = impostoNoPayload({ ...payload, tax_amount: 0 }, { tax_pct: 6, tax_amount: 0 }, { tax_pct: null, tax_amount: 0 });
    expect(p.tax_pct).toBe(6);
    expect('tax_amount' in p).toBe(false);
  });

  it('digitou o R$: vai o R$ e o % nulo (valor fixo)', () => {
    const p = impostoNoPayload({ ...payload, tax_amount: 100, tax_pct: null }, { tax_pct: null, tax_amount: 100 },
      { tax_pct: 6, tax_amount: 90 });
    expect(p.tax_amount).toBe(100);
    expect(p.tax_pct).toBeNull();
  });

  it('OS nova (sem leitura anterior) segue as mesmas regras', () => {
    const comPct = impostoNoPayload({ tax_amount: 0, tax_pct: 6 }, { tax_pct: 6, tax_amount: 0 }, null);
    expect(comPct).toEqual({ tax_pct: 6 });
  });

  // Revisão (01/12/2026): o formulário inteiro entra no payload, com tax_pct: null. Mandar a chave em toda OS nova fazia
  // o "criar OS" depender da coluna nova — tela publicada antes da migration = PGRST204 em qualquer OS criada.
  it('OS nova com valor fixo: vai só o R$, sem a chave tax_pct', () => {
    const fixo = impostoNoPayload({ tax_amount: 64, tax_pct: null }, { tax_pct: null, tax_amount: 64 }, null);
    expect(fixo).toEqual({ tax_amount: 64 });
  });

  it('digitou outro R$ numa OS que já era valor fixo: vai só o R$', () => {
    const p = impostoNoPayload({ ...payload, tax_amount: 100, tax_pct: null }, { tax_pct: null, tax_amount: 100 },
      { tax_pct: null, tax_amount: 64 });
    expect(p.tax_amount).toBe(100);
    expect('tax_pct' in p).toBe(false);
  });

  it('a leitura anterior sem a chave tax_pct (OS de antes) conta como % nulo', () => {
    const p = impostoNoPayload(payload, { tax_pct: null, tax_amount: 64 }, { tax_amount: 64 });
    expect('tax_pct' in p).toBe(false);
    expect('tax_amount' in p).toBe(false);
  });
});

describe('assinaturaDoPayload — o "já está gravado" não muda só porque a releitura tirou o imposto do payload', () => {
  const base = { problem_description: 'x', discount_amount: 0 };

  it('aplicou 6%: o payload COM o % e o de depois da releitura (sem as chaves) dão a mesma assinatura', () => {
    const gravado = assinaturaDoPayload({ ...base, tax_pct: 6 }, { tax_pct: 6, tax_amount: 0 });
    // a releitura trouxe o R$ do banco (90) e o impostoNoPayload tirou as duas chaves
    const depois = assinaturaDoPayload({ ...base }, { tax_pct: 6, tax_amount: 90 });
    expect(depois).toBe(gravado);
  });

  it('valor fixo: o R$ entra na assinatura; trocar o R$ ou o % muda a assinatura', () => {
    const fixo = assinaturaDoPayload({ ...base, tax_amount: 64 }, { tax_pct: null, tax_amount: 64 });
    expect(assinaturaDoPayload({ ...base }, { tax_pct: null, tax_amount: 64 })).toBe(fixo);
    expect(assinaturaDoPayload({ ...base }, { tax_pct: null, tax_amount: 70 })).not.toBe(fixo);
    expect(assinaturaDoPayload({ ...base }, { tax_pct: 6, tax_amount: 64 })).not.toBe(fixo);
  });

  it('outro campo mudou: a assinatura muda', () => {
    expect(assinaturaDoPayload({ ...base, problem_description: 'y' }, { tax_pct: 6 }))
      .not.toBe(assinaturaDoPayload({ ...base }, { tax_pct: 6 }));
  });
});

describe('formatarPctDoImposto', () => {
  it('sem zeros sobrando, com vírgula', () => {
    expect(formatarPctDoImposto(6)).toBe('6');
    expect(formatarPctDoImposto(5.4321)).toBe('5,4321');
  });
});

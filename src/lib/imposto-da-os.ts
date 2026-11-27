/* ─────────────────────────────────────────────────────────────────────────────
   Imposto da OS em % (item cancelado, conserto "imposto", 27/11/2026).

   A OS guarda o % (service_orders.tax_pct) ao lado do R$ (tax_amount):
   - % preenchido: o BANCO calcula o R$ (gatilho trg_calcula_imposto_pelo_pct e
     calc_so_totals, migration 20270303100100) e o imposto acompanha o total
     quando itens entram ou saem;
   - % nulo: o R$ é valor fixo, como sempre foi (imposto digitado à mão).
   A tela só mostra a prévia; o número que vale é o do banco (D15).
──────────────────────────────────────────────────────────────────────────── */
import { mesmoValor } from '@/lib/releitura-da-os';

/**
 * O imposto em R$ de um % sobre a base (subtotal − desconto), com o MESMO arredondamento do
 * Postgres (`round(numeric, 2)`: meio centavo sobe). A conta é em centavos e em décimos de
 * milésimo de % inteiros — em ponto flutuante, 6% de 1.234,25 dava 74,05; o banco dá 74,06.
 */
export function impostoPeloPct(base: number, pct: number): number {
  const centavos = Math.round(Math.max(0, base || 0) * 100);
  const pct4 = Math.round(Math.max(0, pct || 0) * 10000); // o % tem 4 casas (numeric(7,4))
  const produto = centavos * pct4; // em 1/1.000.000 de centavo
  const inteiro = Math.floor(produto / 1e6);
  const resto = produto - inteiro * 1e6;
  return (inteiro + (2 * resto >= 1e6 ? 1 : 0)) / 100;
}

/**
 * O imposto só vai no payload quando a pessoa mexeu nele NESTA visita (o % ou o R$ diferentes da
 * última leitura do banco). Sem isso, o salvamento automático mandaria o R$ que a tela leu e, se o
 * recálculo tivesse mudado o imposto no meio tempo, soltaria o % (o banco entende "outro R$" como
 * "virou valor fixo").
 *  - % preenchido: vai só o %; o banco calcula o R$.
 *  - % nulo: vai o R$ e o % nulo (valor fixo).
 * `anterior` é o formulário da última leitura (leituraAnteriorRef); OS nova = null.
 */
export function impostoNoPayload<P extends Record<string, unknown>>(
  payload: P,
  form: { tax_pct?: number | null; tax_amount?: number | null },
  anterior: Record<string, unknown> | null,
): P {
  const p: Record<string, unknown> = { ...payload };
  if (anterior
    && mesmoValor(form.tax_pct ?? null, anterior.tax_pct ?? null)
    && mesmoValor(form.tax_amount ?? 0, anterior.tax_amount ?? 0)) {
    delete p.tax_pct;
    delete p.tax_amount;
    return p as P;
  }
  if (form.tax_pct != null) {
    p.tax_pct = form.tax_pct;
    delete p.tax_amount;
  } else {
    p.tax_pct = null;
  }
  return p as P;
}

/** "6", "5,4321" — o % como a pessoa lê, sem zeros sobrando. */
export function formatarPctDoImposto(pct: number): string {
  return Number(pct).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}

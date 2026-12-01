/* ─────────────────────────────────────────────────────────────────────────────
   Imposto da OS em % (item cancelado, conserto "imposto", 27/11/2026).

   A OS guarda o % (service_orders.tax_pct) ao lado do R$ (tax_amount):
   - % preenchido: o BANCO calcula o R$ (gatilho trg_calcula_imposto_pelo_pct e
     calc_so_totals, migration 20270303130100) e o imposto acompanha o total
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
 *  - % nulo: vai o R$ (valor fixo); o % nulo só vai quando a última leitura tinha % (é ele que se solta).
 *    Quando já era valor fixo, a chave tax_pct não vai: criar ou salvar OS com imposto fixo não depende da
 *    coluna nova (a tela pode ser publicada antes da migration 20270303130100 sem quebrar o "criar OS").
 *    Se o banco ganhou um % depois da leitura, o gatilho solta esse % ao receber um R$ diferente do calculado.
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
  } else if (anterior?.tax_pct != null) {
    p.tax_pct = null;
  } else {
    delete p.tax_pct;
  }
  return p as P;
}

/**
 * A assinatura do salvamento automático (o "já está gravado" do autosave, do Salvar e do Agrupar).
 *
 * As chaves do imposto entram e saem do payload conforme a última leitura (impostoNoPayload): depois de gravar o %,
 * a releitura traz o % e o R$ do banco e elas saem do payload. Com a assinatura feita do payload, ela mudava sem
 * mudança nenhuma — um salvamento a mais (com recálculo) a cada mexida no imposto, e o "Salve as alterações antes de
 * agrupar" à toa nesse meio tempo (revisão, 01/12/2026). Por isso ela usa o payload SEM as chaves do imposto e o
 * imposto do FORMULÁRIO: com %, só o % (o R$ é do banco e chega pela releitura); sem %, o R$ fixo.
 */
export function assinaturaDoPayload(
  payload: Record<string, unknown>,
  form: { tax_pct?: number | null; tax_amount?: number | null },
): string {
  const { tax_pct: _pct, tax_amount: _rs, ...resto } = payload;
  const imposto = form.tax_pct != null ? { pct: Number(form.tax_pct) } : { fixo: Number(form.tax_amount ?? 0) };
  return JSON.stringify({ ...resto, __imposto: imposto });
}

/** "6", "5,4321" — o % como a pessoa lê, sem zeros sobrando. */
export function formatarPctDoImposto(pct: number): string {
  return Number(pct).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}

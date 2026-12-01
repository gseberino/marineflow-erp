/**
 * A alíquota padrão do imposto do orçamento, para o prompt do assistente (item cancelado, revisão do conserto
 * "imposto", 01/12/2026).
 *
 * É a MESMA do botão "Aplicar imposto x%" da tela e da comissão: public.os_aliquota_do_imposto() (IMP-4 A —
 * company_fiscal_settings.nfse_total_tax_rate_sn, com app_settings.simples_aliquota de reserva). Antes o prompt
 * citava app_settings.iss_rate_pct (5%) enquanto o botão aplicava 6%: "aplique o imposto" sem número dava dois
 * totais diferentes pela tela e pelo assistente. Trocar a fonte é mexer só na RPC.
 *
 * O loader do ai-agent junta o valor aos settings (chave CHAVE_DA_ALIQUOTA) e o prompt lê de lá — o prompt
 * continua uma função pura dos settings.
 */
export const CHAVE_DA_ALIQUOTA = "__aliquota_do_imposto";

// deno-lint-ignore no-explicit-any
type ClienteComRpc = { rpc: (nome: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: any }> };

/** Junta a alíquota aos settings. Falha ou nulo = sem a chave (o prompt diz para perguntar o %). Nunca derruba o turno. */
export async function juntarAliquotaDoImposto(sb: ClienteComRpc, settings: Record<string, string>): Promise<void> {
  try {
    const { data, error } = await sb.rpc("os_aliquota_do_imposto");
    const n = Number(data);
    if (!error && data != null && Number.isFinite(n) && n > 0) settings[CHAVE_DA_ALIQUOTA] = String(n);
  } catch (_e) {
    // sem a alíquota o prompt manda perguntar o %; o turno segue
  }
}

/** A linha do imposto no bloco de configurações do prompt. */
export function linhaDoImpostoNoPrompt(settings: Record<string, string>): string {
  const n = Number(settings[CHAVE_DA_ALIQUOTA]);
  const aliquota = Number.isFinite(n) && n > 0
    ? `${String(n).replace(".", ",")}% (a mesma alíquota do botão "Aplicar imposto" da tela e da comissão; Simples Nacional, Itajaí/SC)`
    : `sem alíquota cadastrada — pergunte o % ao usuário`;
  return `- Imposto padrão do orçamento: ${aliquota}. Incide sobre subtotal − desconto, peças incluídas — não só sobre serviços.`;
}

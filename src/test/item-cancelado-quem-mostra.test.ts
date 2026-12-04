import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Quem mostra a OS lê os cancelados (F3 do item cancelado, 04/12/2026).
 *
 * ═══ POR QUE ESTE TESTE EXISTE ═══
 *
 * A linha cancelada a pedido do cliente SAI de service_order_services/service_order_parts e vai para a vitrine
 * service_order_itens_cancelados (F1). Quem lê só as tabelas vivas não erra calado em nada que dê para ver de
 * longe — mas mostra a OS sem a linha riscada (o cliente assina sem ver o que tirou) e, pior, NUMERA errado: cancelar
 * o 2 faria o 3 virar 2 na tela, na via e no "serviço 3" do WhatsApp, e o técnico faria o serviço errado (IC-05).
 *
 * Esta trava lista quem mostra ou numera a OS. Tirou a leitura da vitrine de um deles, ou voltou a numerar com
 * `numerarLinhas` (que não conta o cancelado), quebra aqui. Quem entrar novo na lista de "quem mostra" entra aqui.
 */

const RAIZ = process.cwd();
const ler = (arquivo: string) => readFileSync(join(RAIZ, arquivo), 'utf8').replace(/\r\n/g, '\n');

/** Quem lê a vitrine direto (pelo PostgREST). */
const LEEM_A_VITRINE: Array<{ arquivo: string; motivo: string }> = [
  { arquivo: 'supabase/functions/_shared/pdf/dados.ts', motivo: 'o PDF (tela, link do cliente e assistente)' },
  { arquivo: 'src/pages/PublicServiceOrderView.tsx', motivo: 'o link do cliente e o hash da assinatura' },
  { arquivo: 'supabase/functions/_shared/pdf/via-do-tecnico-dados.ts', motivo: 'a via no servidor (assistente e agenda)' },
  { arquivo: 'src/hooks/use-itens-cancelados.ts', motivo: 'a tela da OS, a via na tela e o "Lançar a via"' },
  { arquivo: 'supabase/functions/_shared/ai/tools/service-orders.ts', motivo: 'get_service_order e remover/editar item' },
  { arquivo: 'supabase/functions/_shared/ai/tools/field-ops.ts', motivo: 'update_service_order_via' },
  { arquivo: 'supabase/functions/_shared/ai/tools/via-do-tecnico.ts', motivo: 'responsável de cada serviço' },
];

/** Quem lê pelo hook da tela. */
const USAM_O_HOOK = [
  'src/components/service-order/services-section.tsx',
  'src/components/service-order/parts-section.tsx',
  'src/components/VerOSRapido.tsx',
  'src/components/service-orders/ViaEntryDialog.tsx',
  'src/hooks/use-via-do-tecnico.ts',
];

/** Quem NUMERA serviço: tem de contar o cancelado (numerarComCancelados), nunca numerarLinhas. */
const NUMERAM = [
  'src/components/service-order/services-section.tsx',
  'src/components/service-orders/ViaEntryDialog.tsx',
  'supabase/functions/_shared/pdf/via-do-tecnico.ts',
  'supabase/functions/_shared/ai/tools/field-ops.ts',
  'supabase/functions/_shared/ai/tools/via-do-tecnico.ts',
  'supabase/functions/_shared/ai/tools/service-orders.ts',
];

/** Cada `.from('service_order_itens_cancelados')` de leitura: ordena por `ordem_em` e depois `id` (a ordem do papel). */
function leiturasDaVitrine(codigo: string): { leituras: number; foraDeOrdem: string[] } {
  const re = /\.from\(\s*['"]service_order_itens_cancelados['"]\s*\)/g;
  let leituras = 0;
  const foraDeOrdem: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(codigo))) {
    const resto = codigo.slice(m.index + m[0].length);
    const fim = Math.min(...[resto.indexOf(';'), resto.indexOf('.from(')].filter((i) => i >= 0), resto.length);
    const cadeia = resto.slice(0, fim);
    if (!/\.select\(/.test(cadeia)) continue;
    leituras++;
    const i = cadeia.indexOf('.order(');
    const emOrdem = i >= 0
      && /^\.order\(\s*['"]ordem_em['"](?:\s*,\s*\{\s*ascending:\s*true\s*\})?\s*\)\s*\.order\(\s*['"]id['"]/.test(cadeia.slice(i));
    if (!emOrdem || /ascending:\s*false/.test(cadeia)) foraDeOrdem.push(cadeia.replace(/\s+/g, ' ').slice(0, 160));
  }
  return { leituras, foraDeOrdem };
}

describe('item cancelado: quem mostra a OS lê os cancelados', () => {
  it.each(LEEM_A_VITRINE)('$arquivo lê a vitrine na ordem ordem_em, id ($motivo)', ({ arquivo }) => {
    const r = leiturasDaVitrine(ler(arquivo));
    expect(r.leituras).toBeGreaterThan(0);
    expect(r.foraDeOrdem).toEqual([]);
  });

  it.each(USAM_O_HOOK)('%s lê os cancelados pelo useItensCancelados', (arquivo) => {
    expect(ler(arquivo)).toMatch(/useItensCancelados\(/);
  });

  it.each(NUMERAM)('%s numera contando o cancelado (numerarComCancelados, nunca numerarLinhas)', (arquivo) => {
    const codigo = ler(arquivo);
    expect(codigo).toMatch(/numerarComCancelados\(/);
    expect(codigo).not.toMatch(/\bnumerarLinhas\(/);
  });

  it('o link do cliente pede só as colunas do anônimo (nunca o motivo, IC-07)', () => {
    const portal = ler('src/pages/PublicServiceOrderView.tsx');
    expect(portal).toMatch(/from\('service_order_itens_cancelados'\)\s*\.select\(ITEM_CANCELADO_PUBLICO\)/);
    const dados = ler('supabase/functions/_shared/pdf/dados.ts');
    expect(dados).toContain("select(opcoes.publico ? ITEM_CANCELADO_PUBLICO : '*')");
    // A via e o achador da via não leem o motivo: o papel não o mostra.
    expect(ler('supabase/functions/_shared/pdf/via-do-tecnico-dados.ts')).not.toMatch(/itens_cancelados[^;]*motivo/);
  });

  it('a varredura pega a leitura fora de ordem', () => {
    const codigo = `
      const a = await sb.from('service_order_itens_cancelados').select('*').eq('service_order_id', x).order('ordem_em').order('id');
      const b = await sb.from('service_order_itens_cancelados').select('*').eq('service_order_id', x).order('cancelado_em');
      const c = await sb.from('service_order_itens_cancelados').select('*').eq('service_order_id', x);`;
    const r = leiturasDaVitrine(codigo);
    expect(r.leituras).toBe(3);
    expect(r.foraDeOrdem).toHaveLength(2);
  });

  it('a emissão fiscal não muda (decisão da F3): não lê a vitrine', () => {
    for (const arquivo of ['supabase/functions/fiscal-emit/index.ts', 'supabase/functions/fiscal-emit/os-para-nota.ts']) {
      expect(ler(arquivo)).not.toContain('service_order_itens_cancelados');
    }
  });
});

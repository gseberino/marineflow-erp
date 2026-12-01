// Gerar cobranças da OS: leitura que falha PARA, em vez de seguir com "nada" (19/11/2026).
//  1. As cobranças existentes ilegíveis: não gera (seria cobrança em dobro).
//  2. O preset ilegível: não gera (ignorava auto_generate_collections=false e virava "à vista").
//  3. Parcela que não grava é contada em `failed` (o caller avisa).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', async () => ({ supabase: (await import('@/test/banco-falso')).supabaseFalso }));

import { generateCollectionsFromOS, fraseDoPulo } from './generate-collections';
import { banco, ok, falha, reiniciarBanco, chamadasA } from '@/test/banco-falso';

const os = { id: 'so-1', grand_total: 1000, client_id: 'c1', payment_condition_preset_id: 'p1', clients: { name: 'Ana' } };
const entrada = { serviceOrderId: 'so-1', approvalDate: '2026-11-19', trigger: 'status_change' as const };

beforeEach(() => {
  reiniciarBanco();
  banco.respostas['service_orders.select'] = ok(os);
  banco.respostas['receivables.select'] = ok([]);
});

describe('generateCollectionsFromOS — leituras que falham', () => {
  it('cobranças existentes ilegíveis: lança e não cria nada', async () => {
    banco.respostas['collections.select'] = falha('timeout');
    await expect(generateCollectionsFromOS(entrada)).rejects.toThrow(/cobranças que já existem/);
    expect(chamadasA('collections.insert')).toHaveLength(0);
  });

  // 27/11/2026 (CB-9): a cobrança pelo % do preset nasceria sem vínculo com a conta e nunca acompanharia o saldo.
  it('OS que já tem conta a receber: pula e não cria nada', async () => {
    banco.respostas['collections.select'] = ok([]);
    banco.respostas['receivables.select'] = ok([{ id: 'r1' }]);
    await expect(generateCollectionsFromOS(entrada)).resolves.toEqual({ created: 0, skipped: true, failed: 0, motivo: 'tem_conta' });
    expect(chamadasA('collections.insert')).toHaveLength(0);
    const leitura = chamadasA('receivables.select')[0];
    expect(leitura.filtros).toContainEqual(['eq', 'service_order_id', 'so-1']);
    expect(leitura.filtros).toContainEqual(['neq', 'status', 'cancelled']);
  });

  it('contas a receber ilegíveis: lança e não cria nada', async () => {
    banco.respostas['collections.select'] = ok([]);
    banco.respostas['receivables.select'] = falha('timeout');
    await expect(generateCollectionsFromOS(entrada)).rejects.toThrow(/contas a receber/);
    expect(chamadasA('collections.insert')).toHaveLength(0);
  });

  it('preset ilegível: lança e não cria nada', async () => {
    banco.respostas['collections.select'] = ok([]);
    banco.respostas['payment_condition_presets.select'] = falha('timeout');
    await expect(generateCollectionsFromOS(entrada)).rejects.toThrow(/condição de pagamento/);
    expect(chamadasA('collections.insert')).toHaveLength(0);
  });

  it('configurações ilegíveis: lança e não cria nada', async () => {
    banco.respostas['collections.select'] = ok([]);
    banco.respostas['payment_condition_presets.select'] = ok({ installments: [], auto_generate_collections: true });
    banco.respostas['app_settings.select'] = falha('timeout');
    await expect(generateCollectionsFromOS(entrada)).rejects.toThrow(/configurações de cobrança/);
    expect(chamadasA('collections.insert')).toHaveLength(0);
  });

  it('preset com auto_generate_collections=false: pula', async () => {
    banco.respostas['collections.select'] = ok([]);
    banco.respostas['payment_condition_presets.select'] = ok({ installments: [], auto_generate_collections: false });
    await expect(generateCollectionsFromOS(entrada)).resolves.toEqual({ created: 0, skipped: true, failed: 0, motivo: 'preset_desligado' });
    expect(chamadasA('collections.insert')).toHaveLength(0);
  });

  // Revisão de 27/11/2026: o pulo diz o motivo, e a frase da tela só manda ao "Cobrar" da conta quando há conta.
  it('OS que já tem cobrança: pula com o motivo tem_cobranca', async () => {
    banco.respostas['collections.select'] = ok([{ id: 'col-0' }]);
    await expect(generateCollectionsFromOS(entrada)).resolves.toEqual({ created: 0, skipped: true, failed: 0, motivo: 'tem_cobranca' });
  });

  it('OS de valor zero: pula com o motivo valor_zero', async () => {
    banco.respostas['service_orders.select'] = ok({ ...os, grand_total: 0 });
    banco.respostas['collections.select'] = ok([]);
    await expect(generateCollectionsFromOS(entrada)).resolves.toEqual({ created: 0, skipped: true, failed: 0, motivo: 'valor_zero' });
  });

  it('a frase do pulo só fala do "Cobrar" da conta quando a OS tem conta', () => {
    expect(fraseDoPulo('tem_conta')).toMatch(/"Cobrar" da conta/);
    for (const m of ['tem_cobranca', 'valor_zero', 'preset_desligado', undefined] as const) {
      expect(fraseDoPulo(m)).not.toMatch(/Cobrar/);
    }
    expect(fraseDoPulo('valor_zero')).toMatch(/valor zero/);
    expect(fraseDoPulo('preset_desligado')).toMatch(/desligado/);
  });

  // 26/11/2026: gerar não manda nada ao cliente (antes, o WhatsApp de cobrança saía em segundo plano, sem trava).
  it('gera as parcelas e não chama o WhatsApp', async () => {
    banco.respostas['collections.select'] = ok([]);
    banco.respostas['payment_condition_presets.select'] = ok({
      auto_generate_collections: true,
      installments: [{ label: 'Sinal', percent: 50, days_after_approval: 0 }, { label: 'Saldo', percent: 50, days_after_approval: 30 }],
    });
    banco.respostas['app_settings.select'] = ok([]);
    banco.respostas['collections.insert'] = [ok({ id: 'col-1' }), ok({ id: 'col-2' })];
    await expect(generateCollectionsFromOS({ ...entrada, trigger: 'signature' })).resolves.toEqual({ created: 2, skipped: false, failed: 0 });
    await new Promise((r) => setTimeout(r, 0));
    expect(chamadasA('fn.whatsapp-send')).toHaveLength(0);
    expect(chamadasA('collection_contacts.insert')).toHaveLength(0);
  });

  it('parcela que não grava é contada em failed', async () => {
    banco.respostas['collections.select'] = ok([]);
    banco.respostas['payment_condition_presets.select'] = ok({
      auto_generate_collections: true,
      installments: [{ label: 'Sinal', percent: 50, days_after_approval: 0 }, { label: 'Saldo', percent: 50, days_after_approval: 30 }],
    });
    banco.respostas['app_settings.select'] = ok([]);
    banco.respostas['collections.insert'] = [ok({ id: 'col-1' }), falha('violação')];
    await expect(generateCollectionsFromOS(entrada)).resolves.toEqual({ created: 1, skipped: false, failed: 1 });
  });
});

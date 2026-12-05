// Item cancelado F2 (PLANO item 11): paridade da redistribuição de contas entre o SQL da porta
// (private.os_recebiveis_redistribuir, os números em "sql" foram medidos em produção com begin/rollback e o
// supabase/tests/item_cancelado_recebiveis.sql — bloco C9 — confere que o SQL segue dando os mesmos) e os dois espelhos TS
// (src/lib e supabase/functions/_shared). Os casos com "divergencia" são os conhecidos em que o SQL está certo e o TS não:
// o TS NÃO muda neste plano (PLANO 3.5); o teste garante que a divergência continua só nesses casos.
import { describe, expect, it } from 'vitest';
import {
  redistribuirRecebiveis as redistFront,
  type RecebivelParaRedistribuir,
} from '@/lib/receivable-redistribution';
import { redistribuirRecebiveis as redistEdge } from '../../supabase/functions/_shared/receivables/redistribution';
import fixture from './fixtures/item-cancelado-redistribuicao.json';

interface Caso {
  nome: string;
  antes: number;
  novo: number;
  contas: { amount: number; paid: number }[];
  divergencia?: string;
  sql: { bloqueado: boolean; contas: { amount: number; status: string }[] };
}

const casos = (fixture as { casos: Caso[] }).casos;

function planoTs(redist: typeof redistFront, caso: Caso) {
  const recebiveis: RecebivelParaRedistribuir[] = caso.contas.map((c, i) => ({
    id: String(i),
    amount: c.amount,
    paid_amount: c.paid,
    status: c.paid >= c.amount ? 'paid' : c.paid > 0 ? 'partially_paid' : 'pending',
  }));
  const r = redist(recebiveis, caso.novo);
  const contas = recebiveis.map((rec) => {
    const alt = r.alteracoes.find((a) => a.id === rec.id);
    return alt ? { amount: alt.amount, status: alt.status } : { amount: Number(rec.amount), status: String(rec.status) };
  });
  return { bloqueado: r.bloqueado, contas };
}

describe('item cancelado — paridade SQL × TS da redistribuição', () => {
  it('a fixture tem os casos combinados (5 iguais + 4 divergências marcadas)', () => {
    expect(casos).toHaveLength(8);
    expect(casos.filter((c) => c.divergencia)).toHaveLength(4);
  });

  for (const caso of casos) {
    it(`${caso.divergencia ? 'DIVERGÊNCIA conhecida' : 'igual'}: ${caso.nome}`, () => {
      const front = planoTs(redistFront, caso);
      const edge = planoTs(redistEdge, caso);
      expect(edge).toEqual(front); // os dois espelhos TS continuam iguais entre si
      if (caso.divergencia) {
        expect(front).not.toEqual(caso.sql);
      } else {
        expect(front).toEqual(caso.sql);
      }
    });
  }

  it('o SQL nunca deixa a soma das contas vivas passar do novo total (nem nos casos divergentes)', () => {
    for (const caso of casos.filter((c) => !c.sql.bloqueado)) {
      const vivas = caso.sql.contas.filter((c) => c.status !== 'cancelled').reduce((s, c) => s + c.amount, 0);
      expect(Math.round(vivas * 100)).toBeLessThanOrEqual(Math.round(caso.novo * 100));
    }
  });
});

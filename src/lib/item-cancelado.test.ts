// Item cancelado F4 (04/12/2026): as regras da tela — quando o Cancelar aparece, quando um clique basta, as frases.
import { describe, it, expect } from 'vitest';
import {
  clienteJaViuODocumento, fraseDaRecusa, interruptorLigado, juntarPerguntas, motivoValido, pedeDialogo,
  podeCancelarItem, podeDizerOMotivo, podeReativarOuExcluir, respondeuTudo, respostasDasPerguntas, textoDoFeito,
  type PerguntaDaPorta,
} from './item-cancelado';

const base = { isNew: false, isLocked: false, status: 'draft', mergedIntoId: null, cargo: 'admin' };

describe('interruptor', () => {
  it('só "on" liga; ausente, vazio, "off" ou falha = desligado', () => {
    expect(interruptorLigado({ item_cancelado: 'on' })).toBe(true);
    expect(interruptorLigado({ item_cancelado: ' on ' })).toBe(true);
    expect(interruptorLigado({ item_cancelado: 'off' })).toBe(false);
    expect(interruptorLigado({})).toBe(false);
    expect(interruptorLigado(undefined)).toBe(false);
    expect(interruptorLigado(null)).toBe(false);
  });
});

describe('quando o Cancelar aparece', () => {
  it('admin e financeiro, orçamento e OS em andamento, interruptor ligado', () => {
    for (const status of ['draft', 'open', 'scheduled', 'in_progress', 'awaiting_parts', 'awaiting_client', 'approved']) {
      expect(podeCancelarItem({ ...base, status, ligado: true })).toBe(true);
      expect(podeCancelarItem({ ...base, status, cargo: 'financial', ligado: true })).toBe(true);
    }
  });
  it('interruptor desligado: some (F6 só com o OK do dono)', () => {
    expect(podeCancelarItem({ ...base, ligado: false })).toBe(false);
  });
  it('rascunho de OS nova, OS travada, concluída, faturada, cancelada, origem de agrupamento: some', () => {
    expect(podeCancelarItem({ ...base, isNew: true, ligado: true })).toBe(false);
    expect(podeCancelarItem({ ...base, isLocked: true, ligado: true })).toBe(false);
    for (const status of ['completed', 'invoiced', 'cancelled']) {
      expect(podeCancelarItem({ ...base, status, ligado: true })).toBe(false);
    }
    expect(podeCancelarItem({ ...base, mergedIntoId: 'os-agrupada', ligado: true })).toBe(false);
  });
  it('técnico e cargo desconhecido: some', () => {
    expect(podeCancelarItem({ ...base, cargo: 'technician', ligado: true })).toBe(false);
    expect(podeCancelarItem({ ...base, cargo: undefined, ligado: true })).toBe(false);
  });
});

describe('reativar, excluir de vez e motivo', () => {
  it('reativar e excluir valem com o interruptor desligado (desligar não prende item)', () => {
    expect(podeReativarOuExcluir(base)).toBe(true);
  });
  it('reativar some em OS concluída/faturada/cancelada, travada e para o técnico', () => {
    expect(podeReativarOuExcluir({ ...base, status: 'completed' })).toBe(false);
    expect(podeReativarOuExcluir({ ...base, isLocked: true })).toBe(false);
    expect(podeReativarOuExcluir({ ...base, cargo: 'technician' })).toBe(false);
  });
  it('dizer o motivo: admin/financeiro, até na OS concluída; nunca o técnico nem a OS travada', () => {
    expect(podeDizerOMotivo({ isNew: false, cargo: 'admin' })).toBe(true);
    expect(podeDizerOMotivo({ isNew: false, isLocked: true, cargo: 'admin' })).toBe(false);
    expect(podeDizerOMotivo({ isNew: false, cargo: 'technician' })).toBe(false);
    expect(podeDizerOMotivo({ isNew: true, cargo: 'admin' })).toBe(false);
  });
  it('motivo de 3 a 300 letras', () => {
    expect(motivoValido('ab')).toBe(false);
    expect(motivoValido('  ab  ')).toBe(false);
    expect(motivoValido('caro')).toBe(true);
    expect(motivoValido('x'.repeat(300))).toBe(true);
    expect(motivoValido('x'.repeat(301))).toBe(false);
  });
});

const PERGUNTA_DESCONTO: PerguntaDaPorta = {
  chave: 'desconto', pergunta: 'Como fica?',
  opcoes: [{ valor: 'manter_valor', texto: 'Manter' }, { valor: 'manter_percentual', texto: 'Mesmo %' }],
};
const PERGUNTA_PECA: PerguntaDaPorta = {
  chave: 'peca_usada', pergunta: 'Já foi usada?', opcoes: [{ valor: false, texto: 'Não' }, { valor: true, texto: 'Sim' }],
};

describe('um clique basta ou abre o diálogo', () => {
  it('sem perda real e sem pergunta: um clique', () => {
    expect(pedeDialogo({ perda_real: false, precisa_responder: [] })).toBe(false);
  });
  it('perda real ou qualquer pergunta: diálogo', () => {
    expect(pedeDialogo({ perda_real: true, precisa_responder: [] })).toBe(true);
    expect(pedeDialogo({ perda_real: false, precisa_responder: [PERGUNTA_DESCONTO] })).toBe(true);
  });
  it('respondeu tudo conta resposta false (a peça NÃO foi usada é resposta)', () => {
    expect(respondeuTudo([PERGUNTA_PECA], {})).toBe(false);
    expect(respondeuTudo([PERGUNTA_PECA], { peca_usada: false })).toBe(true);
    expect(respondeuTudo([], {})).toBe(true);
  });
  it('só manda as chaves das perguntas (a porta recusa chave desconhecida)', () => {
    expect(respostasDasPerguntas([PERGUNTA_DESCONTO], { desconto: 'manter_valor', lixo: 1 as never })).toEqual({ desconto: 'manter_valor' });
  });
  it('pergunta nova de outra rodada entra sem repetir a chave', () => {
    expect(juntarPerguntas([PERGUNTA_DESCONTO], [PERGUNTA_DESCONTO, PERGUNTA_PECA]).map((p) => p.chave)).toEqual(['desconto', 'peca_usada']);
  });
});

describe('frases', () => {
  it('o aviso depois de gravar', () => {
    expect(textoDoFeito('cancelar', [{ tipo: 'servico' }])).toBe('Serviço cancelado: saiu do total.');
    expect(textoDoFeito('cancelar', [{ tipo: 'peca' }])).toBe('Item cancelado: saiu do total.');
    expect(textoDoFeito('cancelar', [{ tipo: 'peca' }, { tipo: 'servico' }])).toBe('2 itens cancelados: saíram do total.');
    expect(textoDoFeito('reativar', [{ tipo: 'servico' }])).toBe('Serviço reativado: voltou ao total.');
  });
  it('a recusa mostra a frase do banco; falha de rede vira frase neutra', () => {
    expect(fraseDaRecusa({ message: 'Cancelar deixaria o total (R$ 100,00) abaixo do que o cliente já pagou (R$ 200,00). Nada foi alterado.' }))
      .toMatch(/abaixo do que o cliente já pagou/);
    expect(fraseDaRecusa(new Error('Failed to fetch'))).toBe('Não deu para concluir. Nada foi alterado.');
    expect(fraseDaRecusa(null)).toBe('Não deu para concluir. Nada foi alterado.');
  });
});

describe('o cliente já viu o documento', () => {
  it('revisão enviada ou aprovada, assinatura, conversão, orçamento enviado', () => {
    expect(clienteJaViuODocumento({}, { enviada: { revisao: 1 } })).toBe(true);
    expect(clienteJaViuODocumento({}, { aprovada: { revisao: 1 } })).toBe(true);
    expect(clienteJaViuODocumento({ signed_at: '2026-12-01' })).toBe(true);
    expect(clienteJaViuODocumento({ converted_to_os_at: '2026-12-01' })).toBe(true);
    for (const q of ['sent', 'awaiting_approval', 'approved', 'awaiting_deposit', 'rejected']) {
      expect(clienteJaViuODocumento({ quote_status: q })).toBe(true);
    }
  });
  it('rascunho nunca enviado: não', () => {
    expect(clienteJaViuODocumento({ quote_status: 'draft' }, { enviada: null, aprovada: null })).toBe(false);
    expect(clienteJaViuODocumento(null)).toBe(false);
  });
});

// Revisão independente da F4 (04/12/2026) e contrato final da F2 (20270305110000).
describe('revisão: respostas, ids do feito, avisos, rede e faturamento', () => {
  it('resposta nula é "não respondida" (a porta recusa nulo) e não vai no pedido; false é resposta', async () => {
    const { respondida } = await import('./item-cancelado');
    expect(respondida({ peca_usada: null as never }, 'peca_usada')).toBe(false);
    expect(respondida({ peca_usada: undefined as never }, 'peca_usada')).toBe(false);
    expect(respondida({ peca_usada: false }, 'peca_usada')).toBe(true);
    expect(respondeuTudo([PERGUNTA_PECA], { peca_usada: null as never })).toBe(false);
    expect(respostasDasPerguntas([PERGUNTA_PECA, PERGUNTA_DESCONTO], { peca_usada: false, desconto: null as never }))
      .toEqual({ peca_usada: false });
  });

  it('o Desfazer usa os ids que a porta mexeu (o serviço e as peças do kit), sem repetir; sem itens, os do clique', async () => {
    const { idsDoFeito } = await import('./item-cancelado');
    expect(idsDoFeito({ itens: [{ id: 's1' }, { id: 'p1' }, { id: 'p2' }, { id: 'p1' }] }, ['s1'])).toEqual(['s1', 'p1', 'p2']);
    expect(idsDoFeito({ itens: [] }, ['s1'])).toEqual(['s1']);
    expect(idsDoFeito(null, ['s1'])).toEqual(['s1']);
  });

  it('os avisos viram frases com maiúscula, na ordem do banco, sem vazios', async () => {
    const { frasesDosAvisos } = await import('./item-cancelado');
    expect(frasesDosAvisos([
      { tipo: 'contas', perda_real: false, texto: 'a cobrança aberta de "Parcela 1" ainda mostra R$ 1.000,00' },
      { tipo: 'x', perda_real: false, texto: '  ' },
      { tipo: 'documento_enviado', perda_real: false, texto: 'o cliente já recebeu o documento: mande o novo' },
    ])).toEqual(['A cobrança aberta de "Parcela 1" ainda mostra R$ 1.000,00', 'O cliente já recebeu o documento: mande o novo']);
    expect(frasesDosAvisos(undefined)).toEqual([]);
  });

  it('falha de rede no formato REAL do postgrest-js ("TypeError: …") vira frase neutra — Chrome, Firefox e Safari', () => {
    for (const m of ['TypeError: Failed to fetch', 'TypeError: NetworkError when attempting to fetch resource.', 'TypeError: Load failed']) {
      expect(fraseDaRecusa({ message: m }), m).toBe('Não deu para concluir. Nada foi alterado.');
    }
    // a frase do banco continua passando inteira
    expect(fraseDaRecusa({ message: 'O serviço "Pintura" tem comissão lançada: cancele a comissão antes.' })).toMatch(/comissão lançada/);
  });

  it('nota emitida (invoicing_status = invoiced) esconde o Cancelar, o Reativar e o Excluir, como a porta recusa', () => {
    expect(podeCancelarItem({ ...base, status: 'in_progress', invoicingStatus: 'invoiced', ligado: true })).toBe(false);
    expect(podeReativarOuExcluir({ ...base, status: 'in_progress', invoicingStatus: 'invoiced' })).toBe(false);
    expect(podeCancelarItem({ ...base, status: 'in_progress', invoicingStatus: 'partial', ligado: true })).toBe(true);
  });
});

// F2 rodadas 2 e 4 (24aef2da, 4944fd80): recusas novas, com frase pronta — passam inteiras (nenhuma é "falha de rede").
describe('recusas novas da porta (F2 rodada 2)', () => {
  it('OS que junta outras e item travado por outra pessoa: a frase do banco, inteira', () => {
    for (const m of [
      'A OS-00140 junta outras OS e as contas delas foram reunidas aqui: cancelar item não está disponível nesta OS. Para tirar o item, desagrupe antes (se ainda der) ou dê desconto na linha.',
      'Alguém está mexendo nos itens de OS-00140 agora. Tente de novo em instantes (nada foi alterado).',
    ]) expect(fraseDaRecusa({ message: m, code: 'P0001' })).toBe(m);
  });
});

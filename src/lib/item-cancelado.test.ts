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

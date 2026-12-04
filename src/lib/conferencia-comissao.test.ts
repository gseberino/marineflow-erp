import { describe, expect, it } from 'vitest';
import {
  codigoDaLinha, linkDaComissaoDaOs, mesEmBrasilia, montarFolhaConferenciaHtml, observacaoDaLinha, montarResumoComissaoHtml, nomeDoArquivoDaFolha, percentual, totaisDaFolha,
  type FolhaComissao, type OsIncluida, type ResumoComissao,
} from './conferencia-comissao';
import { FAIXAS_DA_OPEN_SANS_DO_SERVIDOR } from '../../supabase/functions/_shared/pdf/open-sans-faixas';
import { caracteresForaDaFonteDoServidor, coresDeTextoClarasDemais } from '../../supabase/functions/_shared/pdf/marca-documento-regras';

/** Uma folha como o banco devolve (folha_comissao): OS-A com um serviço lançado (dividido) e um em branco; OS-B com a
 *  comissão da OS inteira (modelo de 12/11). */
const FOLHA: FolhaComissao = {
  favorecido: { id: 'p1', nome: 'Alex Gonçalves', tipo: 'prestador', conta_corrente_desde: '2026-10-23' },
  de: '2026-11-01',
  ate: '2026-11-30',
  teto_pct: 30,
  saldo_conta: -120.5,
  os: [
    {
      os_id: 'a', numero: 'OS-00129', cliente: 'João', barco: 'Iveco Daily', concluida_em: '2026-11-10',
      pagamento_os: 'paid', cliente_pagou_em: '2026-11-12',
      linhas: [
        { linha_id: 'l1', n: 1, servico: 'Instalação das baterias de lítio', base: 1000, responsavel: 'Alex Gonçalves', teto: 300, outros: 50,
          dele: { id: 'c1', modo: 'percentual', percentual: 25, valor: 250, descricao: 'Instalou e testou', situacao: 'na_conta' },
          divisao: [{ nome: 'Roberto', valor: 50 }] },
        { linha_id: 'l2', n: 2, servico: 'Revisão do quadro', base: 500, responsavel: null, teto: 150, outros: 0, dele: null, divisao: [] },
      ],
      os_inteira: [],
    },
    {
      os_id: 'b', numero: 'OS-00131', cliente: 'Maria', barco: null, concluida_em: '2026-11-20',
      pagamento_os: 'unpaid', cliente_pagou_em: null,
      linhas: [],
      os_inteira: [{ id: 'c2', rotulo: 'valor combinado', valor: 80, descricao: null, situacao: 'aguardando_cliente' }],
    },
  ],
};

const RESUMO: ResumoComissao = {
  favorecido: { id: 'p1', nome: 'Alex Gonçalves', telefone: '47999990000' },
  de: '2026-11-01', ate: '2026-11-30',
  linhas: [
    { numero: 'OS-00129', data: '2026-11-10', servico: 'Instalação das baterias de lítio', valor: 250 },
    { numero: 'OS-00131', data: '2026-11-20', servico: 'Serviços da OS', valor: 80 },
  ],
  total: 330,
  texto: 'Oi, Alex! Seus serviços de 01/11 a 30/11/2026:\n• OS-00129 (10/11) — Instalação das baterias de lítio: R$ 250,00\n• OS-00131 (20/11) — Serviços da OS: R$ 80,00\nTotal: R$ 330,00',
};

const AGORA = new Date('2026-12-04T13:00:00-03:00');

/** Uma OS incluída à mão: em andamento, com o serviço de outro técnico e um dele (folha_comissao_incluidas). */
const INCLUIDA: OsIncluida = {
  os_id: 'e', numero: 'OS-00140', cliente: 'Jorge', barco: 'Lancha Azul', status: 'in_progress', concluida_em: null,
  pagamento_os: 'unpaid', cliente_pagou_em: null,
  linhas: [
    { linha_id: 'e1', n: 1, servico: 'Instalação do ar condicionado', base: 1000, responsavel: 'Roberto', teto: 300, outros: 100,
      dele: null, divisao: [{ nome: 'Roberto', valor: 100 }] },
    { linha_id: 'e2', n: 2, servico: 'Troca das baterias', base: 500, responsavel: null, teto: 150, outros: 0,
      dele: { id: 'c9', modo: 'percentual', percentual: 20, valor: 100, descricao: null, situacao: 'aguardando_cliente' }, divisao: [] },
  ],
  os_inteira: [],
};

describe('conferência da comissão por serviço', () => {
  it('observação: a descrição "serviço: o que fez" (revisão 04/12) não repete o serviço no papel', () => {
    expect(observacaoDaLinha('Revisão do quadro', 'Revisão do quadro: trocou os disjuntores')).toBe('trocou os disjuntores');
    expect(observacaoDaLinha('Revisão do quadro', 'Revisão do quadro')).toBeNull();
    expect(observacaoDaLinha('Revisão do quadro', 'Instalou e testou')).toBe('Instalou e testou');
    expect(observacaoDaLinha('Revisão do quadro', null)).toBeNull();
    expect(observacaoDaLinha('Revisão do quadro', 'Revisão do quadro:')).toBeNull();
    const folha: FolhaComissao = { ...FOLHA, os: [{ ...FOLHA.os[0], linhas: [{ ...FOLHA.os[0].linhas[0],
      dele: { ...FOLHA.os[0].linhas[0].dele!, descricao: 'Instalação das baterias de lítio: Instalou e testou' } }] }] };
    const html = montarFolhaConferenciaHtml({ folha, empresa: { nome: 'HBR' }, geradoEm: AGORA });
    expect(html).toContain('<div class="sub">Instalou e testou</div>');
    expect(html).not.toContain('lítio: Instalou');
  });

  it('botão Comissão da OS: lista pela OS, folha no mês da saída em Brasília, responsável só quando é um', () => {
    expect(mesEmBrasilia('2026-12-01T01:30:00Z')).toBe('2026-11');
    expect(mesEmBrasilia('2026-12-01T03:30:00Z')).toBe('2026-12');
    expect(mesEmBrasilia('lixo')).toBeNull();
    expect(linkDaComissaoDaOs({ numero: 'OS-00129', saidaEm: '2026-11-10T15:00:00Z', responsaveis: ['p1', null, 'p1'] }))
      .toBe('/v2/financial/payables/comissoes?os=OS-00129&mes=2026-11&quem=p1');
    expect(linkDaComissaoDaOs({ numero: 'OS-00129', saidaEm: null, responsaveis: ['p1', 'p2'] }))
      .toBe('/v2/financial/payables/comissoes?os=OS-00129');
    expect(linkDaComissaoDaOs({ numero: null, saidaEm: null, responsaveis: [] })).toBe('/v2/financial/payables/comissoes');
  });

  it('código da linha e percentual', () => {
    expect(codigoDaLinha('OS-00129', 3)).toBe('OS-00129 · 3');
    expect(codigoDaLinha('OS-00129', null)).toBe('OS-00129');
    expect(percentual(25)).toBe('25%');
    expect(percentual(12.5)).toBe('12,5%');
  });

  it('totais: lançado por situação, a OS inteira entra, e o em branco sugere o que sobra do teto', () => {
    expect(totaisDaFolha(FOLHA)).toEqual({
      servicos: 2, lancados: 1, emBranco: 1, lancado: 330, pago: 0, aPagar: 250, aguardando: 80, sugeridoEmBranco: 150,
    });
  });

  it('a folha traz o lançado preenchido, o em branco com a sugestão de 30% e a divisão', () => {
    const html = montarFolhaConferenciaHtml({ folha: FOLHA, empresa: { nome: 'HBR' }, geradoEm: AGORA });
    expect(html).toContain('Folha de comissão do técnico');
    expect(html).not.toContain('comissionamento');
    expect(html).toContain('Alex Gonçalves');
    expect(html).toContain('01/11/2026 a 30/11/2026');
    expect(html).toContain('OS-00129 · 1');
    expect(html).toContain('OS-00129 · 2');
    expect(html).toContain('R$ 250,00');
    expect(html).toContain('25%');
    expect(html).toContain('divide com Roberto (R$ 50,00)');
    expect(html).toContain('em branco · sugestão 30% = R$ 150,00');
    expect(html).toContain('pago adiantado (conta corrente)');
    expect(html).toContain('cliente pagou em 12/11/2026');
    expect(html).toContain('cliente não pagou');
    expect(html).toContain('OS inteira');

    expect(html).toContain('Uso interno');
  });

  it('OS incluída à mão: seção própria, em andamento, todos os serviços, fora dos totais; a do período não repete', () => {
    const html = montarFolhaConferenciaHtml({
      folha: FOLHA, empresa: { nome: 'HBR' }, geradoEm: AGORA,
      incluidas: [INCLUIDA, { ...INCLUIDA, os_id: 'a', numero: 'OS-00129', status: 'completed', concluida_em: '2026-11-10' }],
    });
    expect(html).toContain('Incluídas à mão');
    expect(html).toContain('OS-00140 · Jorge – Lancha Azul');
    expect(html).toContain('em andamento');
    expect(html).toContain('OS-00140 · 1');
    expect(html).toContain('Instalação do ar condicionado');
    expect(html).toContain('sobra do teto: R$ 200,00');
    expect(html).toContain('OS-00140 · 2');
    // a OS-00129 já está no período: não aparece duas vezes
    expect(html.match(/OS-00129 · 1/g)).toHaveLength(1);
    // os totais continuam os do mês (o lançado da incluída não soma)
    expect(html).toContain('lançado (1 de 2 serviços)');
    expect(html.indexOf('Incluídas à mão')).toBeGreaterThan(html.indexOf('OS-00131'));
  });

  it('linhas em branco no fim: quantas pedir, no máximo 20; zero não põe a seção', () => {
    const contar = (n: number) => (montarFolhaConferenciaHtml({ folha: FOLHA, empresa: { nome: 'HBR' }, geradoEm: AGORA, linhasEmBranco: n })
      .match(/class="branco livre"/g) ?? []).length;
    expect(contar(5)).toBe(5);
    expect(contar(99)).toBe(20);
    expect(contar(0)).toBe(0);
    expect(contar(-3)).toBe(0);
    expect(montarFolhaConferenciaHtml({ folha: FOLHA, empresa: { nome: 'HBR' }, geradoEm: AGORA, linhasEmBranco: 3 }))
      .toContain('Serviços fora do sistema');
    expect(montarFolhaConferenciaHtml({ folha: FOLHA, empresa: { nome: 'HBR' }, geradoEm: AGORA })).not.toContain('Serviços fora do sistema');
  });

  it('sem OS no período diz isso, sem tabela vazia', () => {
    const html = montarFolhaConferenciaHtml({ folha: { ...FOLHA, os: [], saldo_conta: null }, empresa: { nome: 'HBR' }, geradoEm: AGORA });
    expect(html).toContain('Nenhuma OS concluída no período');
    expect(html).not.toContain('<table>');
  });

  it('o resumo não leva o preço do serviço, o percentual nem o pagamento do cliente', () => {
    const html = montarResumoComissaoHtml({ resumo: RESUMO, empresa: { nome: 'HBR' }, geradoEm: AGORA })
      .replace(/<style[\s\S]*?<\/style>/, '');
    expect(html).toContain('Seus serviços');
    expect(html).toContain('R$ 330,00');
    expect(html).not.toMatch(/\d%/);
    expect(html).not.toContain('1.000');
    expect(html).not.toContain('cliente pagou');
  });

  it('regras da marca: nenhuma cor de texto clara demais e nenhum caractere fora da fonte do servidor', () => {
    for (const html of [
      montarFolhaConferenciaHtml({ folha: FOLHA, empresa: { nome: 'HBR' }, geradoEm: AGORA }),
      montarFolhaConferenciaHtml({ folha: FOLHA, empresa: { nome: 'HBR' }, geradoEm: AGORA, incluidas: [INCLUIDA], linhasEmBranco: 4 }),
      montarResumoComissaoHtml({ resumo: RESUMO, empresa: { nome: 'HBR' }, geradoEm: AGORA }),
    ]) {
      expect(coresDeTextoClarasDemais(html)).toEqual([]);
      expect(caracteresForaDaFonteDoServidor(html, FAIXAS_DA_OPEN_SANS_DO_SERVIDOR)).toEqual([]);
    }
  });

  it('nome do arquivo só com letras, números e hífen', () => {
    expect(nomeDoArquivoDaFolha('folha-comissao', 'Alex Gonçalves', '2026-11-01', '2026-11-30'))
      .toBe('folha-comissao-alex-2026-11-01-a-2026-11-30.pdf');
  });
});

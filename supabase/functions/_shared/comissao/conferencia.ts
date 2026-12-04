// A folha de conferência da comissão por serviço e o resumo do comissionado (04/12/2026). Puro — sem Supabase, sem
// janela —, para ser testado; a tela (Contas a Pagar › Comissões) e o assistente montam o MESMO papel.
//
// Os dados vêm prontos do banco: folha_comissao(favorecido, de, até) e resumo_comissao_comissionado(…) (migration
// 20270305100000). Aqui só o desenho. Regras do dono (04/12):
//   · a FOLHA fica com o Gustavo: cada serviço de cada OS concluída no período, o que o comissionado executou e a comissão
//     dele. O que foi lançado sai preenchido; o que não foi sai em branco para anotar à mão, com a sugestão do teto (30%);
//   · o RESUMO vai ao comissionado só quando o dono pede: OS, serviço, data e o valor dele — sem o preço do serviço, sem
//     o percentual, sem o pagamento do cliente e sem observações.
// A identidade é a das folhas novas (marca.ts). Nenhum texto mais claro que o azul da marca (o cinza some no rascunho
// da impressora) e nenhum caractere fora da Open Sans do servidor — caixas de marcar são CSS, não glifo.

import { esc } from '../pdf/documento.ts';
import { dataBR, dataHoraBR } from '../pdf/datas.ts';
import { cssDasCoresDaMarca, cssDasFontesDaMarca, FIO_EM_DEGRADE, MARCA, FONTE_DO_TEXTO, FONTE_DOS_TITULOS, SLOGAN } from '../pdf/marca.ts';

export type SituacaoDaComissao = 'paga' | 'na_conta' | 'aguardando_cliente';

export interface ComissaoDele {
  id: string;
  modo: 'valor' | 'percentual';
  percentual: number | null;
  valor: number;
  descricao: string | null;
  situacao: SituacaoDaComissao;
}

export interface LinhaDaFolha {
  linha_id: string;
  /** O número do serviço na via (1, 2, 3…): o mesmo que o dono diz ao assistente ("OS 129, serviço 3"). */
  n: number | null;
  servico: string;
  /** O valor do serviço que o cliente paga (com o desconto da OS repartido). */
  base: number;
  responsavel: string | null;
  /** O máximo da soma das comissões neste serviço (teto_pct da base). */
  teto: number;
  /** A soma do que outros comissionados já têm neste serviço. */
  outros: number;
  dele: ComissaoDele | null;
  divisao: Array<{ nome: string | null; valor: number }>;
}

export interface ComissaoDaOsInteira {
  id: string;
  rotulo: string;
  valor: number;
  descricao: string | null;
  situacao: SituacaoDaComissao;
}

export interface OsDaFolha {
  os_id: string;
  numero: string;
  cliente: string | null;
  barco: string | null;
  concluida_em: string;
  pagamento_os: string | null;
  cliente_pagou_em: string | null;
  linhas: LinhaDaFolha[];
  os_inteira: ComissaoDaOsInteira[];
}

/** OS incluída à mão na folha (04/12/2026, folha_comissao_incluidas): pode estar em andamento (sem conclusão) e traz
 *  TODOS os serviços, inclusive os de outro técnico. Sai numa seção à parte, fora dos totais. */
export interface OsIncluida extends Omit<OsDaFolha, 'concluida_em'> {
  concluida_em: string | null;
  status: string;
}

/** Uma OS que a busca da tela oferece (buscar_os_para_folha). */
export interface OsParaIncluir {
  os_id: string;
  numero: string;
  cliente: string | null;
  barco: string | null;
  status: string;
  concluida_em: string | null;
  aberta_em: string | null;
}

/** No máximo tantas linhas totalmente em branco no fim do papel (para serviço que nem está no sistema). */
export const MAX_LINHAS_EM_BRANCO = 20;

export interface FolhaComissao {
  favorecido: { id: string; nome: string; tipo: string; conta_corrente_desde: string | null };
  de: string;
  ate: string;
  teto_pct: number;
  saldo_conta: number | null;
  os: OsDaFolha[];
}

export interface ResumoComissao {
  favorecido: { id: string; nome: string; telefone: string | null };
  de: string;
  ate: string;
  linhas: Array<{ numero: string; data: string; servico: string; valor: number }>;
  total: number;
  texto: string;
}

export interface EmpresaDaFolha {
  nome: string;
  logoUrl?: string | null;
}

const REAL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const reais = (n: number) => REAL.format(Number.isFinite(n) ? n : 0).replace(/\u00a0/g, ' ');

/** "25%" / "12,5%". */
export function percentual(p: number): string {
  return `${String(Number(p.toFixed(2))).replace('.', ',')}%`;
}

/** O código da linha para lançar depois: "OS-00129 · 3" (o número do serviço na via). */
export function codigoDaLinha(numeroDaOs: string, n: number | null): string {
  return n == null ? numeroDaOs : `${numeroDaOs} · ${n}`;
}

const SITUACAO: Record<SituacaoDaComissao, string> = {
  paga: 'paga',
  na_conta: 'a pagar',
  aguardando_cliente: 'aguarda o cliente',
};

function situacaoDoCliente(o: Pick<OsDaFolha, 'cliente_pagou_em' | 'pagamento_os'>): string {
  if (o.cliente_pagou_em) return `cliente pagou em ${dataBR(o.cliente_pagou_em)}`;
  return o.pagamento_os === 'partially_paid' ? 'cliente pagou em parte' : 'cliente não pagou';
}

export interface TotaisDaFolha {
  servicos: number;
  lancados: number;
  emBranco: number;
  lancado: number;
  pago: number;
  aPagar: number;
  aguardando: number;
  /** Soma das sugestões (o que sobra do teto) nos serviços em branco. */
  sugeridoEmBranco: number;
}

/** O que a folha soma no fim. Comissão da OS inteira entra no lançado. */
export function totaisDaFolha(f: FolhaComissao): TotaisDaFolha {
  const t: TotaisDaFolha = { servicos: 0, lancados: 0, emBranco: 0, lancado: 0, pago: 0, aPagar: 0, aguardando: 0, sugeridoEmBranco: 0 };
  const somar = (valor: number, s: SituacaoDaComissao) => {
    t.lancado += valor;
    if (s === 'paga') t.pago += valor;
    else if (s === 'na_conta') t.aPagar += valor;
    else t.aguardando += valor;
  };
  for (const o of f.os) {
    for (const l of o.linhas) {
      t.servicos++;
      if (l.dele) {
        t.lancados++;
        somar(l.dele.valor, l.dele.situacao);
      } else {
        t.emBranco++;
        t.sugeridoEmBranco += Math.max(l.teto - l.outros, 0);
      }
    }
    for (const c of o.os_inteira) somar(c.valor, c.situacao);
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { ...t, lancado: r(t.lancado), pago: r(t.pago), aPagar: r(t.aPagar), aguardando: r(t.aguardando), sugeridoEmBranco: r(t.sugeridoEmBranco) };
}

/** O "o que fez" da comissão, sem repetir o serviço: desde a revisão de 04/12/2026 o banco grava a descrição como
 *  "<serviço>: <o que fez>" (o extrato da conta corrente só mostra ela); a folha já tem o serviço na coluna. */
export function observacaoDaLinha(servico: string | null, descricao: string | null): string | null {
  const d = (descricao ?? '').trim();
  const s = (servico ?? '').trim();
  if (!d || d === s) return null;
  if (s && d.startsWith(`${s}:`)) return d.slice(s.length + 1).trim() || null;
  return d;
}

function linhaHtml(o: Pick<OsDaFolha, 'numero'>, l: LinhaDaFolha, tetoPct: number, primeiroNome: string): string {
  const codigo = `<td class="cod">${esc(codigoDaLinha(o.numero, l.n))}</td>`;
  const quem = l.divisao.length
    ? `${esc(l.responsavel ?? '')}<div class="sub">divide com ${l.divisao.map((d) => `${esc(d.nome ?? 'outro')} (${esc(reais(d.valor))})`).join(', ')}</div>`
    : esc(l.responsavel ?? '');
  if (l.dele) {
    const d = l.dele;
    const obs = observacaoDaLinha(l.servico, d.descricao);
    return `<tr>${codigo}<td>${esc(l.servico)}${obs ? `<div class="sub">${esc(obs)}</div>` : ''}</td>
<td>${quem || esc(primeiroNome)}</td><td class="num">${esc(reais(l.base))}</td>
<td class="num">${d.modo === 'percentual' && d.percentual != null ? esc(percentual(d.percentual)) : 'combinado'}</td>
<td class="num forte">${esc(reais(d.valor))}</td><td class="sit sit-${d.situacao}">${esc(SITUACAO[d.situacao])}</td></tr>`;
  }
  const sobra = Math.max(l.teto - l.outros, 0);
  const sugestao = l.outros > 0
    ? `sobra do teto: ${reais(sobra)}`
    : `em branco · sugestão ${percentual(tetoPct)} = ${reais(sobra)}`;
  return `<tr class="branco">${codigo}<td>${esc(l.servico)}<div class="sug">${esc(sugestao)}</div></td>
<td>${quem ? `${quem}<div class="sub">fez? <i class="caixa"></i> sim <i class="caixa"></i> não</div>` : `<div class="sub">fez? <i class="caixa"></i> sim <i class="caixa"></i> não</div>`}</td>
<td class="num">${esc(reais(l.base))}</td><td class="num"><span class="anotar curto"></span></td>
<td class="num"><span class="anotar"></span></td><td class="sit"><span class="anotar curto"></span></td></tr>`;
}

function osHtml(o: OsDaFolha | OsIncluida, tetoPct: number, primeiroNome: string): string {
  const titulo = [o.numero, [o.cliente, o.barco].filter(Boolean).join(' – ')].filter(Boolean).join(' · ');
  const inteira = o.os_inteira.map((c) => `<tr class="inteira"><td class="cod">${esc(o.numero)}</td><td>OS inteira${c.descricao ? `<div class="sub">${esc(c.descricao)}</div>` : ''}</td>
<td></td><td></td><td class="num">${esc(c.rotulo)}</td><td class="num forte">${esc(reais(c.valor))}</td><td class="sit sit-${c.situacao}">${esc(SITUACAO[c.situacao])}</td></tr>`).join('');
  const quando = o.concluida_em ? `concluída em ${dataBR(o.concluida_em)}` : 'em andamento';
  return `<section class="os"><h2><span>${esc(titulo)}</span><small>${esc(quando)} · ${esc(situacaoDoCliente(o))}</small></h2>
<table><thead><tr><th>Código</th><th>Serviço</th><th>Quem executou</th><th class="num">Valor do serviço</th><th class="num">%</th><th class="num">Comissão</th><th>Situação</th></tr></thead>
<tbody>${o.linhas.map((l) => linhaHtml(o, l, tetoPct, primeiroNome)).join('')}${inteira}</tbody></table></section>`;
}

/** A folha de conferência em HTML (A4 em pé), para o /api/pdf ou para o Imprimir do navegador. */
/** As linhas totalmente em branco do fim: para o serviço que nem está no sistema (OS, serviço e valor à mão). */
function linhasEmBrancoHtml(n: number): string {
  const qtd = Math.max(0, Math.min(MAX_LINHAS_EM_BRANCO, Math.floor(Number.isFinite(n) ? n : 0)));
  if (!qtd) return '';
  const linha = `<tr class="branco livre"><td><span class="anotar"></span></td><td><span class="anotar"></span></td><td><span class="anotar"></span></td>
<td class="num"><span class="anotar"></span></td><td class="num"><span class="anotar curto"></span></td><td class="num"><span class="anotar"></span></td><td class="sit"><span class="anotar curto"></span></td></tr>`;
  return `<section class="os incluidas"><h2><span>Serviços fora do sistema</span><small>anote à mão: a OS, o serviço e o valor</small></h2>
<table><thead><tr><th>OS</th><th>Serviço</th><th>Quem executou</th><th class="num">Valor do serviço</th><th class="num">%</th><th class="num">Comissão</th><th>Situação</th></tr></thead>
<tbody>${linha.repeat(qtd)}</tbody></table></section>`;
}

/** A folha de conferência em HTML (A4 em pé), para o /api/pdf ou para o Imprimir do navegador. As OS incluídas à mão
 *  (a que já está no período não se repete) e as linhas em branco vêm depois, fora dos totais. */
export function montarFolhaConferenciaHtml(args: {
  folha: FolhaComissao; empresa: EmpresaDaFolha; geradoEm?: Date; incluidas?: OsIncluida[]; linhasEmBranco?: number;
}): string {
  const { folha: f, empresa } = args;
  const noPeriodo = new Set(f.os.map((o) => o.os_id));
  const incluidas = (args.incluidas ?? []).filter((o) => !noPeriodo.has(o.os_id));
  const primeiro = f.favorecido.nome.split(' ')[0] ?? '';
  const extras = (incluidas.length
    ? `<div class="secao"><h2 class="titulo-secao"><span>Incluídas à mão</span><small>escolhidas na tela · fora dos totais acima</small></h2></div>
${incluidas.map((o) => osHtml(o, f.teto_pct, primeiro)).join('\n')}`
    : '') + linhasEmBrancoHtml(args.linhasEmBranco ?? 0);
  const t = totaisDaFolha(f);
  const gerado = dataHoraBR(args.geradoEm ?? new Date());
  const logo = (empresa.logoUrl ?? '').trim();
  const periodo = `${dataBR(f.de)} a ${dataBR(f.ate)} · OS concluídas no período`;
  const corpo = f.os.length
    ? f.os.map((o) => osHtml(o, f.teto_pct, f.favorecido.nome.split(' ')[0] ?? '')).join('\n')
    : '<p class="vazio">Nenhuma OS concluída no período com serviço dele ou sem responsável.</p>';
  const resumo = [
    { valor: reais(t.lancado), rotulo: `lançado (${t.lancados} de ${t.servicos} serviços)` },
    { valor: reais(t.aPagar), rotulo: 'a pagar (cliente já pagou)' },
    { valor: reais(t.aguardando), rotulo: 'aguarda o cliente pagar' },
    { valor: reais(t.pago), rotulo: 'já pago' },
  ];
  if (t.emBranco) resumo.push({ valor: String(t.emBranco), rotulo: `em branco · sugestão até ${reais(t.sugeridoEmBranco)}` });
  // saldo da conta corrente: positivo = a HBR deve a ele; negativo = ele recebeu adiantado (como no extrato das diárias)
  if (f.saldo_conta != null) {
    resumo.push(f.saldo_conta > 0
      ? { valor: reais(f.saldo_conta), rotulo: 'a pagar na conta corrente hoje' }
      : f.saldo_conta < 0
        ? { valor: reais(-f.saldo_conta), rotulo: 'pago adiantado (conta corrente)' }
        : { valor: reais(0), rotulo: 'conta corrente zerada' });
  }

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Folha de comissão do técnico · ${esc(f.favorecido.nome)}</title>
<style>
${cssDasFontesDaMarca()}
${cssDasCoresDaMarca()}
@page{size:A4;margin:11mm 11mm 12mm}
*{box-sizing:border-box}
body{font-family:${FONTE_DO_TEXTO};color:${MARCA.marinho};font-size:9.5pt;margin:0;line-height:1.32;
  -webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;align-items:center;gap:5mm}
.logo{display:block;flex:none;height:12mm;width:auto;max-width:34mm;object-fit:contain}
.nome{flex:1;min-width:0}
.logo+.nome{border-left:.3mm solid var(--cinza);padding-left:5mm}
.empresa{font-size:7.5pt;font-weight:600;color:${MARCA.azul};letter-spacing:.08em;text-transform:uppercase}
h1{font-family:${FONTE_DOS_TITULOS};font-weight:800;font-size:15pt;line-height:1.1;margin:.6mm 0 .8mm;text-transform:uppercase;letter-spacing:.02em}
.quem{font-size:11pt;font-weight:700}
.periodo{font-size:9pt;color:${MARCA.azul}}
.interno{flex:none;align-self:flex-start;font-size:7pt;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${MARCA.marinho};
  border:.3mm solid var(--marinho);border-radius:1mm;padding:.8mm 2mm}
.fio{height:.9mm;border-radius:1mm;background:${FIO_EM_DEGRADE};margin:2.2mm 0 2.6mm}
.regra{font-size:8.5pt;color:${MARCA.azul};margin:0 0 2mm}
.resumo{display:flex;flex-wrap:wrap;gap:2mm;margin:0 0 1mm}
.resumo div{border:.3mm solid var(--claro);border-radius:1.2mm;padding:1.2mm 2.6mm;min-width:30mm}
.resumo b{display:block;font-family:${FONTE_DOS_TITULOS};font-weight:700;font-size:11pt;line-height:1.25}
.resumo span{font-size:7.5pt;color:${MARCA.azul}}
.os{break-inside:avoid;margin-top:3.2mm}
h2{display:flex;flex-wrap:wrap;align-items:baseline;gap:1mm 3mm;font-family:${FONTE_DOS_TITULOS};font-size:10pt;font-weight:700;
  color:${MARCA.marinho};margin:0 0 1mm;break-after:avoid}
h2 small{font-family:${FONTE_DO_TEXTO};font-size:8pt;font-weight:600;color:${MARCA.azul}}
table{width:100%;border-collapse:collapse;font-size:8.8pt;table-layout:fixed}
th,td{text-align:left;padding:1mm 1.4mm;border-bottom:.25mm solid var(--pauta);vertical-align:top;overflow-wrap:anywhere}
th{font-size:7pt;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MARCA.azul};background:var(--fundo);
  border-top:.25mm solid var(--grade);border-bottom:.25mm solid var(--grade)}
th:nth-child(1){width:21mm} th:nth-child(2){width:auto} th:nth-child(3){width:33mm} th:nth-child(4){width:22mm}
th:nth-child(5){width:16mm} th:nth-child(6){width:25mm} th:nth-child(7){width:21mm}
.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.cod{font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
.forte{font-weight:700}
.sub{font-size:7.8pt;color:${MARCA.azul};margin-top:.4mm}
.sug{font-size:7.6pt;color:${MARCA.azul};margin-top:.6mm;white-space:normal}
tr{break-inside:avoid}
thead{display:table-header-group}
.branco td{height:9.5mm}
.anotar{display:inline-block;width:100%;min-width:14mm;border-bottom:.3mm solid var(--marinho);height:4.2mm}
.anotar.curto{min-width:10mm}
.caixa{display:inline-block;width:2.6mm;height:2.6mm;border:.3mm solid var(--marinho);border-radius:.4mm;vertical-align:-.3mm;margin:0 .6mm 0 1.2mm}
.sit{font-size:8pt;font-weight:600}
.sit-paga{color:${MARCA.azul}}
.inteira td{background:var(--fundo)}
.secao{margin-top:5mm;border-top:.4mm solid var(--marinho);padding-top:1.6mm}
.titulo-secao{font-size:11pt;text-transform:uppercase;letter-spacing:.04em}
.livre td{height:8.5mm}
.vazio{color:${MARCA.azul};font-style:italic}
.fim{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:5mm;margin-top:5mm;break-inside:avoid}
.fim h3{font-family:${FONTE_DOS_TITULOS};font-size:8pt;font-weight:700;letter-spacing:.07em;text-transform:uppercase;margin:0 0 1.2mm;color:${MARCA.marinho}}
.pauta{border-bottom:.25mm solid var(--pauta);height:6.5mm}
.assina{border-bottom:.3mm solid var(--marinho);height:13mm}
.assina+span{display:block;font-size:7.8pt;color:${MARCA.azul};margin-top:.8mm}
footer{margin-top:4mm;padding-top:1.4mm;border-top:.3mm solid var(--cinza);display:flex;justify-content:space-between;
  align-items:baseline;gap:4mm;font-size:7.6pt;color:${MARCA.azul}}
footer em{flex:none;font-style:normal;font-size:6.5pt;font-weight:600;letter-spacing:.14em;color:${MARCA.marinho}}
</style></head><body>
<header>${logo ? `<img class="logo" src="${esc(logo)}" alt="">` : ''}<div class="nome"><div class="empresa">${esc(empresa.nome)}</div>
<h1>Folha de comissão do técnico</h1><div class="quem">${esc(f.favorecido.nome)}</div><div class="periodo">${esc(periodo)}</div></div>
<div class="interno">Uso interno</div></header>
<div class="fio"></div>
<p class="regra">Comissão: o combinado ou no máximo ${esc(percentual(f.teto_pct))} do valor do serviço, somando quem fez. Linha em branco: marque se fez, anote o valor e lance depois pelo código, em Contas a Pagar › Comissões.</p>
<div class="resumo">${resumo.map((x) => `<div><b>${esc(x.valor)}</b><span>${esc(x.rotulo)}</span></div>`).join('')}</div>
${corpo}
${extras}
<div class="fim"><div><h3>Observações</h3><div class="pauta"></div><div class="pauta"></div><div class="pauta"></div></div>
<div><h3>Conferido</h3><div class="assina"></div><span>Gustavo · data ____/____/______</span></div>
<div><h3>Comissionado</h3><div class="assina"></div><span>${esc(f.favorecido.nome)}</span></div></div>
<footer><span>Gerada pelo MarineFlow em ${esc(gerado)}. Valores do sistema na hora da impressão.</span><em>${esc(SLOGAN)}</em></footer>
</body></html>`;
}

/** O resumo ao comissionado em HTML: só OS, serviço, data e o valor dele. */
export function montarResumoComissaoHtml(args: { resumo: ResumoComissao; empresa: EmpresaDaFolha; geradoEm?: Date }): string {
  const { resumo: r, empresa } = args;
  const logo = (empresa.logoUrl ?? '').trim();
  const linhas = r.linhas.length
    ? r.linhas.map((l) => `<tr><td class="cod">${esc(l.numero)}</td><td>${esc(dataBR(l.data))}</td><td>${esc(l.servico)}</td><td class="num">${esc(reais(l.valor))}</td></tr>`).join('')
    : '<tr><td colspan="4" class="vazio">Nenhum serviço lançado no período.</td></tr>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Seus serviços · ${esc(r.favorecido.nome)}</title>
<style>
${cssDasFontesDaMarca()}
${cssDasCoresDaMarca()}
@page{size:A4;margin:12mm}
*{box-sizing:border-box}
body{font-family:${FONTE_DO_TEXTO};color:${MARCA.marinho};font-size:10pt;margin:0;line-height:1.35;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;align-items:center;gap:5mm}
.logo{display:block;flex:none;height:12mm;width:auto;max-width:34mm;object-fit:contain}
.logo+div{border-left:.3mm solid var(--cinza);padding-left:5mm}
.empresa{font-size:7.5pt;font-weight:600;color:${MARCA.azul};letter-spacing:.08em;text-transform:uppercase}
h1{font-family:${FONTE_DOS_TITULOS};font-weight:800;font-size:15pt;margin:.6mm 0 .8mm;text-transform:uppercase}
.periodo{font-size:9.5pt;color:${MARCA.azul}}
.fio{height:.9mm;border-radius:1mm;background:${FIO_EM_DEGRADE};margin:2.2mm 0 3mm}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:1.2mm 1.8mm;border-bottom:.25mm solid var(--pauta);vertical-align:top}
th{font-size:7.5pt;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MARCA.azul};background:var(--fundo);border-top:.25mm solid var(--grade)}
.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.cod{font-weight:700;white-space:nowrap}
tfoot td{font-weight:700;border-top:.4mm solid var(--marinho);border-bottom:none}
.vazio{color:${MARCA.azul};font-style:italic}
footer{margin-top:5mm;padding-top:1.4mm;border-top:.3mm solid var(--cinza);display:flex;justify-content:flex-end;font-size:6.5pt;
  font-weight:600;letter-spacing:.14em;color:${MARCA.marinho}}
</style></head><body>
<header>${logo ? `<img class="logo" src="${esc(logo)}" alt="">` : ''}<div><div class="empresa">${esc(empresa.nome)}</div>
<h1>Seus serviços</h1><div class="periodo">${esc(r.favorecido.nome)} · ${esc(dataBR(r.de))} a ${esc(dataBR(r.ate))}</div></div></header>
<div class="fio"></div>
<table><thead><tr><th>OS</th><th>Data</th><th>Serviço</th><th class="num">Valor</th></tr></thead><tbody>${linhas}</tbody>
<tfoot><tr><td colspan="3">Total</td><td class="num">${esc(reais(r.total))}</td></tr></tfoot></table>
<footer>${esc(SLOGAN)}</footer>
</body></html>`;
}

/** "conferencia-comissao-alex-2026-11-01-a-2026-11-30.pdf" — só letras, números e hífen. */
export function nomeDoArquivoDaFolha(tipo: 'folha-comissao' | 'resumo-servicos', nome: string, de: string, ate: string): string {
  const base = [tipo, nome.split(' ')[0] ?? '', de, 'a', ate].join('-').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
  return `${base}.pdf`;
}

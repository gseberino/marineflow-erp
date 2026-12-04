/**
 * O documento da ordem (orçamento e OS) em HTML: tipos, opções, nome do arquivo e o desenho.
 *
 * ═══ POR QUE MORA EM supabase/functions/_shared ═══
 *
 * Até 25/09/2026 isto vivia em src/lib/pdf-generator.ts, no mesmo arquivo que o código de
 * navegador (janela de impressão, html2canvas). A montagem do HTML já era pura — só junta
 * texto —, mas o arquivo não carregava fora do navegador, e o assistente do WhatsApp, que
 * roda numa Edge Function, não tinha como gerar o PDF que o dono pedia.
 *
 * Aqui a tela e o assistente usam o MESMO arquivo: o front importa daqui (como já faz com
 * _shared/banking e _shared/service-order-status) e o Deno também. Uma cópia do desenho
 * para o servidor divergiria da tela no primeiro ajuste de layout.
 *
 * Regras para manter isto importável dos dois lados: nada de window/document/localStorage,
 * nada de biblioteca de tela, imports relativos com extensão .ts, e data SEMPRE por
 * ./datas.ts — a Edge Function roda em UTC, e `toLocaleDateString` sem fuso imprimiria o
 * dia seguinte para tudo que aconteceu depois das 21h de Brasília.
 *
 * Fatura e recibo continuam em src/lib/pdf-generator.ts: só o navegador os gera.
 */
import { scopeCss } from './css-scope.ts';
import { itemColumnWidths, valueVisibility } from './pdf-visibility.ts';
import { dataBR, dataHoraBR, diaBR, diaDeCalendario, horaBR, somarDiasAoDia, somarDiasBR } from './datas.ts';
import { primeiraValidade } from '../dias-de-validade.ts';
import { campoDaUnidade, grupoDoTipo, rotuloDaIdentificacao, type UnidadeResumo } from '../unidade.ts';
import type { RevisaoDoDocumento } from './revisao.ts';
import { linhasDoQuadroDeValores } from './quadro-de-valores.ts';
import { FIO_EM_DEGRADE, FONTE_DO_TEXTO, FONTE_DOS_TITULOS, SLOGAN } from './marca.ts';

export type PDFDocumentType = 'quote' | 'service_order' | 'invoice' | 'receipt';

export type PDFOptions = {
  showServicePrices: boolean;
  showPartsPrices: boolean;
  showTravelCost: boolean;
  showDiscount: boolean;
  showTax: boolean;
  showCardFee: boolean;
  /**
   * Morto desde 14/11/2026: nenhum gerador o lia, e comissão é dado interno — nunca vai para o
   * cliente. Fica opcional só para que um objeto antigo com a chave continue tipando.
   */
  showCommission?: boolean;
  showTerms: boolean;
  showSignature: boolean;
  // Optional: include product images in parts table
  showProductImages?: boolean;
  /**
   * Via de execução (NOVO-006b): a OS impressa para quem vai executar o serviço, sem NENHUM
   * valor — nem unitário, nem subtotal, nem total, nem condição de pagamento, nem dados
   * bancários. Existe porque a folha que vai para o campo circula por marina, terceiro e
   * ajudante, e o preço combinado com o cliente não tem por que viajar junto.
   *
   * É diferente de desmarcar `showServicePrices`/`showPartsPrices`: aqueles escondem a coluna
   * unitária e mantêm subtotal e total. Aqui não sobra número nenhum.
   */
  hideFinancials?: boolean;
  /**
   * "Observações para impressão" (service_orders.extra_notes). Até 16/09/2026 o campo era
   * preenchido no formulário, entregue ao gerador em `serviceOrder.extra_notes` e IGNORADO
   * pelo template — o texto nunca chegou a documento nenhum, e como não havia toggle o dono
   * não tinha como perceber. Ligado por padrão: quem escreveu ali escreveu para o cliente ler.
   */
  showExtraNotes?: boolean;
  // Invoice-only
  showBankDetails?: boolean;
  showPaymentInstructions?: boolean;
  validity?: { mode: 'days' | 'date'; days?: number; date?: string };
  // Invoice payment due date (yyyy-mm-dd)
  dueDate?: string;
  /**
   * Retorno F4 (P12.2): a via reduzida do PDF ao parceiro. O card do cliente e a linha de aceite mostram só o primeiro
   * nome e a inicial, sem CPF/CNPJ, telefone, e-mail e endereço; o nome do arquivo e o título ficam com tipo e número; e
   * (revisão de 10/11) o card da unidade fica só com o tipo, sem o nome da unidade e sem a placa ou inscrição.
   * Fica FORA de DEFAULT_PDF_OPTIONS de propósito: resolvePdfOptions só lê as chaves de lá, então app_settings nunca a
   * liga. Só existe por argumento (o send_service_order_link com destino parceiro). Ausente ou false: nada muda.
   */
  ocultarDadosDoCliente?: boolean;
};

/**
 * Retorno F4 (P12.2): "João Pedro Silva" → "João S."; uma palavra só fica inteira; vazio → "Cliente". O que vai à via
 * reduzida: o parceiro reconhece o cliente sem receber o nome inteiro.
 */
export function nomeReduzidoDoCliente(nome: unknown): string {
  const partes = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return 'Cliente';
  if (partes.length === 1) return partes[0];
  const inicial = partes[partes.length - 1].charAt(0).toLocaleUpperCase('pt-BR');
  return `${partes[0]} ${inicial}.`;
}

export const DEFAULT_PDF_OPTIONS: PDFOptions = {
  showServicePrices: true,
  showPartsPrices: true,
  showTravelCost: true,
  showDiscount: true,
  showTax: true,
  showCardFee: true,
  showTerms: true,
  showSignature: true,
  showProductImages: false,
  showExtraNotes: true,
  hideFinancials: false,
  showBankDetails: true,
  showPaymentInstructions: true,
};

/**
 * Resolve o PADRÃO DA EMPRESA para um tipo de documento: o que estiver gravado em
 * app_settings (chave `pdf_options_<tipo>`) sobre o padrão de fábrica.
 *
 * Quem grava essa chave é a tela de Configurações › Documentos, e só ela (MF-AUD-014). Até
 * 10/08/2026 quem gravava era o diálogo de Baixar/Imprimir, a cada clique: desmarcar "incluir
 * termos" uma única vez desligava os termos da empresa inteira, para todos os documentos
 * futuros daquele tipo — inclusive os enviados por WhatsApp, que leem daqui.
 *
 * Usado pelo diálogo (como estado inicial dos checkboxes) e pelo envio direto por WhatsApp
 * (que não tem diálogo e portanto usa o padrão puro).
 *
 * Só chaves conhecidas e só valores booleanos entram. Um `pdf_options_quote` com sujeira —
 * um número, uma string, uma chave que não existe mais — cai no padrão de fábrica em vez de
 * contaminar `PDFOptions` com campos que o gerador não entende. `validity` e `dueDate` são
 * deliberadamente ignorados: descrevem um documento, nunca um padrão.
 */
export function resolvePdfOptions(
  appSettings: Record<string, string> | undefined,
  documentType: PDFDocumentType,
): PDFOptions {
  const raw = appSettings?.[`pdf_options_${documentType}`];
  if (!raw) return { ...DEFAULT_PDF_OPTIONS };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_PDF_OPTIONS };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...DEFAULT_PDF_OPTIONS };
  }
  const saved = parsed as Record<string, unknown>;
  const resolved: PDFOptions = { ...DEFAULT_PDF_OPTIONS };
  for (const key of Object.keys(DEFAULT_PDF_OPTIONS) as Array<keyof PDFOptions>) {
    const value = saved[key];
    if (typeof value === 'boolean') (resolved as Record<string, unknown>)[key] = value;
  }
  return resolved;
}

/**
 * As opções de um documento que sai SEM diálogo — Baixar direto e lote das listas, envio pela
 * tela (SendViaWhatsAppDialog) e o PDF do assistente: o padrão da empresa, a via do cliente e,
 * no orçamento, a validade do próprio orçamento. É o mesmo ponto de partida do diálogo de
 * Baixar/Imprimir, que só acrescenta o que a pessoa mexer ali.
 *
 * Até 26/09/2026 o Baixar direto das listas partia de DEFAULT_PDF_OPTIONS (fábrica): com
 * "termos" desligado no padrão da empresa, o Baixar do formulário saía sem termos e o Baixar
 * da lista, com eles — o mesmo orçamento, dois arquivos diferentes.
 *
 * `hideFinancials` fica sempre desligado: a via de execução é escolha de um documento, nunca
 * padrão (ver o diálogo), e um documento que sai sem ninguém escolher vai para o cliente.
 */
export function opcoesPadraoDoDocumento(
  settings: Record<string, string> | undefined,
  tipo: PDFDocumentType,
  ordem?: { quote_validity_days?: unknown; quote_validity_date?: unknown } | null,
): PDFOptions {
  return {
    ...resolvePdfOptions(settings, tipo),
    hideFinancials: false,
    ...(tipo === 'quote'
      ? { validity: validadeDoOrcamento(ordem?.quote_validity_days, settings, ordem?.quote_validity_date) }
      : {}),
  };
}

/**
 * A validade de um orçamento: 'date' quando ele tem data fixa, senão 'days'. Nas duas formas
 * `days` vem preenchido (o diálogo precisa de um número para o campo "Em dias").
 */
export type ValidadeDoOrcamento =
  | { mode: 'days'; days: number }
  | { mode: 'date'; date: string; days: number };

/**
 * A validade que vai impressa no orçamento: a DATA FIXA do próprio orçamento
 * (service_orders.quote_validity_date), se houver; senão os dias do próprio orçamento
 * (service_orders.quote_validity_days); sem eles, o padrão da empresa
 * (app_settings.quote_validity_days); sem os dois, 15.
 *
 * A data fixa entrou em 26/09/2026: a R19 (ultimoDiaDaValidade) já a respeitava, e o PDF a
 * ignorava — um orçamento com data fixa dizia ao cliente "Válido por N dias" enquanto o aviso
 * de vencimento saía no dia seguinte à data. Agora os dois perguntam aqui.
 *
 * ═══ POR QUE UMA FUNÇÃO SÓ ═══
 *
 * Até 26/09/2026 cada caminho do PDF decidia por conta própria. O Baixar do formulário e o
 * assistente usavam a do orçamento; o envio pela tela (SendViaWhatsAppDialog) e o Baixar do
 * portal do cliente não passavam validade nenhuma, porque `resolvePdfOptions` a descarta — e
 * o gerador caía no literal 15. Um orçamento de 3 dias ia para o cliente dizendo "Válido por
 * 15 dias", enquanto a rotina de expiração o rejeitava no 7º dia. É o caso das "três fontes
 * para o mesmo padrão" (config, coluna e literal): aqui a ordem entre elas é decidida uma vez.
 *
 * `settings` é o mapa de app_settings de quem chama. No portal (anônimo) a chave
 * `quote_validity_days` não está na whitelist, então lá o padrão da empresa não chega e a
 * conta fica em orçamento → 15 — sem efeito prático hoje, porque a coluna tem DEFAULT 15 e
 * nenhum orçamento vivo a tem vazia.
 *
 * Cada nível de dias só vale se for um inteiro de 1 a 3650 (primeiraValidade, em
 * ../dias-de-validade.ts, a mesma regra do assistente ao criar o orçamento). Até 26/09/2026
 * a conta era `Number(x) || próximo`: -1 passava, o PDF dizia "Válido por -1 dias" e a R19
 * dava o orçamento por vencido já no dia da emissão; 2.5 imprimia "2.5 dias"; e 1e9 fazia a
 * soma de datas lançar RangeError dentro da R19.
 *
 * `dataFixa` é o terceiro argumento, e não um campo lido de um objeto, para que quem só quer
 * o padrão da empresa (`validadeDoOrcamento(null, ajustes).days`) continue chamando igual.
 * Quem tem a ordem inteira passa por opcoesPadraoDoDocumento, que não esquece a data.
 */
export function validadeDoOrcamento(
  diasDoOrcamento: unknown,
  settings?: Record<string, unknown> | null,
  dataFixa?: unknown,
): ValidadeDoOrcamento {
  const days = primeiraValidade(diasDoOrcamento, settings?.quote_validity_days);
  // Só um dia que existe vale como data fixa (diaDeCalendario); lixo cai nos dias.
  const date = diaDeCalendario(dataFixa);
  return date ? { mode: 'date', date, days } : { mode: 'days', days };
}

/**
 * O ÚLTIMO dia (aaaa-mm-dd, calendário de Brasília) em que o orçamento vale — o mesmo "até"
 * que o PDF imprime em "Válido por N dias (até dd/mm/aaaa)" ou "Válido até dd/mm/aaaa".
 *
 * Sai de `validadeDoOrcamento`, a mesma conta do PDF: a data fixa (quote_validity_date), se
 * houver, é o próprio último dia; senão, dia de Brasília da emissão (`created_at`, decisão
 * D13: reimprimir não renova) mais os dias. Devolve null quando, sem data fixa, não há data
 * de emissão legível — sem ela não há o que comparar.
 */
export function ultimoDiaDaValidade(
  orcamento: { created_at?: string | null; quote_validity_date?: string | null; quote_validity_days?: unknown },
  settings?: Record<string, unknown> | null,
): string | null {
  const validade = validadeDoOrcamento(orcamento.quote_validity_days, settings, orcamento.quote_validity_date);
  if (validade.mode === 'date') return validade.date;
  if (!orcamento.created_at) return null;
  const emissao = new Date(orcamento.created_at);
  if (Number.isNaN(emissao.getTime())) return null;
  return somarDiasAoDia(diaBR(emissao), validade.days);
}

/**
 * O último dia da validade (aaaa-mm-dd) se o orçamento já venceu em `agora`, pelo
 * calendário de Brasília; null se ainda vale. Vence no dia SEGUINTE ao "até" do PDF:
 * "Válido por 3 dias (até 22/09)" ainda vale no dia 22 inteiro.
 *
 * Uma pergunta só para a R19 (task-automations), o panorama do assistente, o resumo matinal e a
 * confirmação de envio ao cliente. Até 26/09/2026 os dois resumos olhavam só a data fixa
 * (quote_validity_date, quase sempre vazia) e nunca davam orçamento nenhum por expirado.
 */
export function vencimentoDoOrcamento(
  orcamento: { created_at?: string | null; quote_validity_date?: string | null; quote_validity_days?: unknown },
  settings?: Record<string, unknown> | null,
  agora: Date = new Date(),
): string | null {
  const fim = ultimoDiaDaValidade(orcamento, settings);
  if (!fim) return null;
  return diaBR(agora) > fim ? fim : null;
}

export type PDFData = {
  documentType: PDFDocumentType;
  company: {
    name: string;
    address: string;
    city: string;
    state: string;
    postal_code: string;
    phone: string;
    email: string;
    cnpj: string;
    logo_url?: string;
  };
  bank?: {
    bank_name?: string;
    bank_agency?: string;
    bank_account?: string;
    pix_key?: string;
    /** Titular da conta, como o banco mostra no PIX (app_settings.bank_holder). Vazio = o nome da empresa. */
    holder?: string;
  };
  /**
   * Levantamento feito antes de orçar.
   *
   * Vai para o documento porque é ele que sustenta o preço diante do cliente:
   * "medi a distância do banco ao quadro, são 14 metros — daí a bitola e o
   * valor do cabo". Sem isso o orçamento é um número sem defesa, e a conversa
   * de desconto começa do zero.
   */
  survey?: {
    answered_at?: string | null;
    rationale?: string | null;
    answers: Array<{
      question: string;
      answer?: string | null;
      skipped?: string | null;
      hasPhoto?: boolean;
    }>;
  };
  /**
   * A revisão impressa (Rev. N, código de conferência, "substitui a Rev. N-1"). Pedida ao banco na hora de GERAR
   * (./revisao.ts), nunca na montagem dos dados. undefined = ainda não pedida; null = pedida e não veio (o PDF sai
   * sem ela, como antes de 17/11/2026).
   */
  revisao?: RevisaoDoDocumento | null;
  serviceOrder: {
    /** Id da ordem: é por ele que a revisão é pedida. Os PDFs de teste e de amostra não têm. */
    id?: string;
    service_order_number: string;
    status: string;
    created_at: string;
    scheduled_start_at?: string;
    problem_description?: string;
    technical_notes?: string;
    commissioned_person?: string;
    commission_rate?: number;
    commission_amount?: number;
    grand_total: number;
    labor_cost_total: number;
    parts_cost_total: number;
    travel_cost_total: number;
    /** false = o deslocamento não entra no total (calc_so_totals); o PDF não o imprime. */
    is_travel_billable?: boolean | null;
    travel_hours?: number;
    ferry_cost?: number;
    travel_type?: string;
    discount_amount: number;
    discount_services_pct?: number;
    discount_parts_pct?: number;
    tax_amount: number;
    operational_cost_total?: number;
    card_fee_amount?: number;
    card_installments?: number;
    extra_notes?: string;
    payment_conditions?: string;
    payment_condition_label?: string | null;
    payment_condition_installments?: any[] | number | null;
    subcontract_cost_total?: number;
    financial_notes?: string;
    payment_method_preferred?: string;
    quote_validity_days?: number;
    /** Data fixa de validade ('aaaa-mm-dd'); quando existe, vence os dias (validadeDoOrcamento). */
    quote_validity_date?: string | null;
    deposit_paid?: number;
    // Registro real de cobranças/pagamentos — distinto da "Programação de
    // Pagamento" (que só mostra o plano acordado, preset ou texto livre).
    // Aninhado dentro de serviceOrder para que os builders (que recebem
    // PDFData['serviceOrder']) consigam ler estes campos.
    receivables?: Array<{
      id: string;
      description: string;
      amount: number;
      balance_amount: number;
      status: string;
      is_deposit: boolean;
    }>;
    payments?: Array<{
      receivable_id: string;
      payment_date: string; // ISO
      amount: number;
      payment_method: string;
    }>;
  };
  client: {
    name: string;
    cpf_cnpj?: string;
    phone?: string;
    email?: string;
    address?: string;
  };
  vessel?: {
    name: string;
    type?: string;
    manufacturer?: string;
    model?: string;
    year?: number;
    registration?: string;
  };
  marina?: {
    name: string;
    city?: string;
  };
  services: Array<{
    name: string;
    description?: string;
    billing_unit: string;
    quantity: number;
    unit_price: number;
    /** Já LÍQUIDO do desconto do item: quantity × unit_price − discount_amount. */
    line_total: number;
    /** Desconto do item em R$ (fonte da verdade). */
    discount_amount?: number;
    discount_pct?: number;
  }>;
  parts: Array<{
    name: string;
    sku?: string;
    quantity: number;
    unit_price: number;
    /** Já LÍQUIDO do desconto do item: quantity × unit_price − discount_amount. */
    line_total: number;
    discount_amount?: number;
    discount_pct?: number;
    image_url?: string | null;
  }>;
  /**
   * Itens cancelados a pedido do cliente (F3 do item cancelado, 04/12/2026): FORA de services/parts, que continuam só
   * com os vivos — a fatura, o recibo, o quadro de valores e a soma das tabelas não os veem. Ausente ou vazio: o
   * documento sai byte a byte como antes. Cada um sai riscado NO LUGAR em que estava (decisão IC-01, A1).
   */
  servicosCancelados?: ServicoCanceladoDoPDF[];
  pecasCanceladas?: PecaCanceladaDoPDF[];
  expenses?: Array<{
    category: string;
    description: string;
    amount: number;
  }>;
  // Receipt-only
  receipt?: {
    amount: number;
    payment_date: string; // ISO
    payment_method: string;
    reference?: string;
    notes?: string;
    /**
     * Quem pagou, quando NÃO foi o próprio cliente (leva 8, 22/10/2026): "Recebemos de <payer>, por conta de
     * <client>". Só para pagamento de terceiro pela linha do banco (view pagamentos_com_pagador, situação
     * 'terceiro'); sem payer, o recibo sai como sempre saiu. CPF de terceiro é dado pessoal: o recibo imprime
     * mascarado (***.456.789-**) mesmo que chegue inteiro; CNPJ sai inteiro.
     */
    payer?: {
      name: string;
      cpf_cnpj?: string;
    };
  };
  terms?: string;
  photos?: string[];
};

/**
 * O que um item cancelado traz além de um item vivo: quando foi cancelado (a nota "… em dd/mm/aaaa") e ONDE estava —
 * `depoisDe` = quantos itens VIVOS da mesma seção vêm antes dele na ordem canônica (`created_at, id`; o dele é o
 * `ordem_em` da vitrine). O motivo não está aqui de propósito: nunca vai ao papel (IC-07).
 */
export type CanceladoNoPDF = { cancelado_em: string; depoisDe: number };
export type ServicoCanceladoDoPDF = PDFData['services'][number] & CanceladoNoPDF;
export type PecaCanceladaDoPDF = PDFData['parts'][number] & CanceladoNoPDF;

/**
 * A unidade do documento (barco, motorhome, trailer…) no formato da regra única de
 * _shared/unidade.ts — decisão 9, 21/10/2026: o rótulo é o próprio tipo ("Motorhome: Iveco
 * Daily"), nunca "Ativo" nem "Embarcação" para um motorhome. Sem tipo cadastrado, o rótulo cai
 * no termo geral "Embarcação ou veículo".
 */
export function unidadeDoDocumento(v: PDFData['vessel']): UnidadeResumo | null {
  if (!v) return null;
  return {
    name: v.name,
    asset_type: v.type,
    manufacturer: v.manufacturer,
    model: v.model,
    hull_id_or_registration: v.registration,
  };
}

/** Remove acentos, troca espaços por hífen e tira caracteres inválidos para nome de arquivo. */
function slugifyForFilename(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove acentos
    .replace(/[^a-zA-Z0-9]+/g, '-')  // qualquer não-alfanumérico vira hífen
    .replace(/^-+|-+$/g, '')          // remove hífens das pontas
    .slice(0, 60);
}

const DOC_TYPE_FILENAME_LABEL: Record<PDFDocumentType, string> = {
  quote: 'Orcamento',
  service_order: 'OrdemServico',
  invoice: 'Fatura',
  receipt: 'Recibo',
};

/**
 * Monta o nome do arquivo PDF a partir do tipo de documento, número da OS,
 * cliente e embarcação/motorhome. Ex.: "OrdemServico_OS-00123_Joao-Silva_Lancha-Azul.pdf"
 */
export function buildPDFFilename(data: PDFData, options?: PDFOptions): string {
  const parts: string[] = [DOC_TYPE_FILENAME_LABEL[data.documentType] || 'Documento'];
  // A via de execução tem que se distinguir no nome do arquivo: as duas versões da MESMA OS
  // acabam na mesma pasta de downloads, e a diferença entre elas é justamente o que não pode
  // ir para a mão errada (NOVO-006b).
  if (options?.hideFinancials && data.documentType === 'service_order') parts.push('Via-Execucao');
  const soNumber = data.serviceOrder?.service_order_number;
  if (soNumber) parts.push(slugifyForFilename(String(soNumber)));
  // A revisão logo depois do número (17/11/2026): duas revisões do mesmo orçamento na mesma pasta de downloads
  // ou na mesma conversa do WhatsApp se distinguem pelo nome. Sem revisão (não veio do banco), o nome de sempre.
  if (data.revisao) parts.push(`Rev${data.revisao.numero}`);
  // Retorno F4 (P12.2): na via reduzida, o arquivo não leva o nome do cliente nem o da unidade
  if (options?.ocultarDadosDoCliente) return `${parts.filter(Boolean).join('_')}.pdf`;
  const clientName = slugifyForFilename(data.client?.name || '');
  if (clientName) parts.push(clientName);
  const vesselName = slugifyForFilename(data.vessel?.name || '');
  if (vesselName) parts.push(vesselName);
  return `${parts.filter(Boolean).join('_')}.pdf`;
}

/** Título da janela de impressão = nome do arquivo sem `.pdf`: é o que o navegador sugere ao salvar. */
export function tituloParaImpressao(data: PDFData, options?: PDFOptions): string {
  return buildPDFFilename(data, options).replace(/\.pdf$/i, '');
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: 'PIX',
  credit_card: 'Cartão de Crédito',
  debit_card: 'Cartão de Débito',
  cash: 'Dinheiro',
  bank_transfer: 'Transferência Bancária',
  check: 'Cheque',
  boleto: 'Boleto',
  ted: 'TED',
};

export const fmtCurrency = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

// 'aaaa-mm-dd' (coluna date) sai como está; instante, no dia de Brasília. Ver ./datas.ts —
// era aqui que o "Pago em" da tela saía um dia antes.
export const fmtDate = (iso?: string) => {
  if (!iso) return '—';
  return dataBR(iso);
};

/**
 * Texto corrido em parágrafos: um <p> por linha do campo.
 *
 * Um único <div white-space:pre-wrap> era UM bloco para quem pagina. O navegador ainda
 * quebra entre linhas, mas a captura do Baixar fatia a imagem onde calhar — inclusive no
 * meio de uma linha. Com um elemento por linha, a paginação do Baixar mede e empurra
 * linha a linha, e a impressão ganha orphans/widows de verdade.
 */
export const paragrafos = (texto: unknown, estilo: string): string => {
  // Parágrafo = bloco separado por linha em branco; as quebras de linha DENTRO dele ficam
  // (pre-wrap). Uma linha por <p> — a primeira versão, 16/09 — deixava o navegador livre
  // para cortar entre duas linhas quaisquer, e o título "CONDIÇÕES GERAIS" saiu sozinho
  // no pé de uma página. Com o parágrafo inteiro num <p>, `orphans/widows` valem de
  // verdade e um subtítulo em caixa alta gruda no parágrafo seguinte.
  const blocos = String(texto ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((b) => b.replace(/^\n+|\n+$/g, ''))
    .filter((b) => b.trim() !== '');
  return blocos
    .map((b) => {
      const gruda = pareceSubtitulo(b) ? 'break-after:avoid;page-break-after:avoid;' : '';
      return `<p style="margin:0 0 0.8em;white-space:pre-wrap;${gruda}${estilo}">${esc(b)}</p>`;
    })
    .join('');
};

/** "GARANTIA", "CONDIÇÕES TÉCNICAS": uma linha curta, em caixa alta, sem pontuação final. */
const pareceSubtitulo = (bloco: string): boolean => {
  const t = bloco.trim();
  return !t.includes('\n') && t.length <= 80 && /[A-ZÁ-Ú]/.test(t) && t === t.toUpperCase() && !/[.:;,!?]$/.test(t);
};

export const esc = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};


/** dd/mm/aaaa de uma data ISO; sem data válida, cai em hoje (documentos antigos sem created_at). */
function dataCurta(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  return dataBR(Number.isNaN(d.getTime()) ? new Date() : d);
}

export function companyHeaderHTML(
  company: PDFData['company'],
  docTypeLabel: string,
  docNumber: string,
  datas: { emissao?: string | null; agendado?: string | null; revisao?: RevisaoDoDocumento | null } = {},
): string {
  // D14 (17/09/2026): a OS impressa mostra a data agendada quando houver.
  const agendado = datas.agendado ? new Date(datas.agendado) : null;
  const linhaAgendado = agendado && !Number.isNaN(agendado.getTime())
    ? `<div style="margin-top:2px;font-size:10px;color:var(--pdf-text-muted);">Agendado para: ${dataBR(agendado)} ${horaBR(agendado)}</div>`
    : '';
  // A revisão, discreta, logo abaixo do número (17/11/2026). Da Rev. 2 em diante, a que ela substitui — a prática
  // de proposta técnica: quem tem duas na mão sabe qual vale sem comparar item por item.
  const rev = datas.revisao;
  const linhaRevisao = rev
    ? `<div style="margin-top:1px;font-size:10px;font-weight:600;color:var(--pdf-text-muted);">Revisão ${rev.numero}</div>` +
      (rev.substitui
        ? `<div style="font-size:9px;color:var(--pdf-text-muted);">Substitui a Rev. ${rev.substitui.numero} de ${dataBR(rev.substitui.emitidaEm)}</div>`
        : '')
    : '';
  const logoHtml = company.logo_url
    // Fundo em vez de <img>: um logo que não carrega (URL do projeto antigo, rede fora) não
    // deixa rastro — <img> quebrado imprime o texto alternativo no lugar, e o render no
    // servidor roda sem JavaScript, então `onerror` não salvaria.
    ? `<div role="img" aria-label="${esc(company.name)}"
        style="width:220px;height:80px;background:url('${esc(company.logo_url)}') left center / contain no-repeat;"></div>`
    : `<div style="font-size:28px;font-weight:900;color:var(--pdf-primary);letter-spacing:-1px;line-height:1;">
        ${esc(company.name).toUpperCase()}
       </div>`;

  // Marca (26/11/2026, opção 4 aprovada pelo dono): o número numa caixa marinho e, embaixo do cabeçalho, o fio em
  // degradê dourado → azul das folhas novas. O texto do cabeçalho é o mesmo de antes.
  return `
    <header style="display:flex;justify-content:space-between;margin-bottom:30px;align-items:flex-start;">
      <div style="flex:1;">
        ${logoHtml}
        <div style="margin-top:12px;font-size:10px;color:var(--pdf-text-muted);max-width:300px;line-height:1.4;">
          <strong>${esc(company.name)}</strong><br/>
          ${esc(company.address)}${company.city ? `, ${esc(company.city)}` : ''}${company.state ? ` - ${esc(company.state)}` : ''}<br/>
          ${company.cnpj ? `CNPJ: ${esc(company.cnpj)}` : ''}${company.phone ? ` · Tel: ${esc(company.phone)}` : ''}<br/>
          ${company.email ? `Email: ${esc(company.email)}` : ''}
        </div>
      </div>
      <div style="text-align:right;">
        <h1 style="font-size:24px;margin-bottom:4px;color:var(--pdf-primary);">${docTypeLabel}</h1>
        <div class="doc-numero">${esc(docNumber)}</div>${linhaRevisao}
        <div style="margin-top:8px;font-size:10px;color:var(--pdf-text-muted);">
          Emissão: ${dataCurta(datas.emissao)}
        </div>${linhaAgendado}
      </div>
    </header>
    <div class="fio"></div>
  `;
}

/**
 * Os dois sinais que o documento desenhava como caractere — "📷" (resposta do levantamento com foto) e "↳" (a linha
 * que detalha a de cima) — não existem na Open Sans, a única fonte do Chromium do /api/pdf (open-sans-faixas.ts), nem
 * no recorte latino das fontes da marca: no PDF do servidor saíam como quadradinho vazio. Viram desenho, como o
 * triângulo da via do técnico. `currentColor`: a cor é a do texto em volta.
 */
export const ICONE_DE_FOTO =
  '<svg viewBox="0 0 16 12" width="13" height="10" role="img" aria-label="com foto" style="vertical-align:-1px;">' +
  '<title>com foto</title><path fill="currentColor" fill-rule="evenodd" d="M5.2 0 4 1.6H1.6A1.6 1.6 0 0 0 0 3.2v7.2A1.6 ' +
  '1.6 0 0 0 1.6 12h12.8a1.6 1.6 0 0 0 1.6-1.6V3.2a1.6 1.6 0 0 0-1.6-1.6H12L10.8 0zM8 3.2a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 ' +
  '0 1 0-6.4zm0 1.6a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"/></svg>';
export const SETA_DE_DETALHE =
  '<svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true" style="vertical-align:0;margin-right:3px;">' +
  '<path d="M2 1v4.5h6M6 3.5l2 2-2 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" ' +
  'stroke-linejoin="round"/></svg>';

/**
 * Põe as fontes da marca (o CSS de `cssDasFontesDaMarca()`, marca.ts: @font-face com o woff2 embutido) no `<head>` do
 * documento.
 *
 * Fica FORA de `pageWrapper` de propósito: são ~93 KB de texto. O servidor (gerar-e-guardar.ts) passa o CSS direto;
 * na tela as fontes chegam sob demanda (src/lib/marca-fontes-sob-demanda.ts) e quem monta o documento espera por elas
 * (`carregarCssDasFontes`, src/lib/pdf-generator.ts). Sem o CSS, o documento sai na Open Sans (a reserva das pilhas de
 * fonte) — e as referências de __referencia__ continuam legíveis, sem o base64.
 */
export function comFontesDaMarca(html: string, cssDasFontes: string): string {
  return cssDasFontes ? html.replace('</head>', `<style>${cssDasFontes}</style>\n</head>`) : html;
}

/**
 * Classe que delimita o documento.
 *
 * Tudo do PDF vive dentro dela, e todo o CSS é preso a ela antes de sair —
 * ver `scopeCss`. Sem isso, baixar o PDF repintava o ERP inteiro por um
 * segundo, porque `* { margin:0 }` e `body { font-size:11px }` não têm como
 * saber que só valem para o documento.
 */
export const PDF_ROOT_CLASS = 'mf-pdf-doc';

/** Texto seguro dentro de uma string CSS ("..."): sem aspas, barra invertida nem quebra de linha soltas. */
function textoCss(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');
}

/**
 * O rodapé de CADA página ("ORÇ-00136 · Rev. 3 · pág. 1/2"), numa caixa de margem do `@page` (17/11/2026).
 *
 * Folha solta de um documento de várias páginas não diz de onde veio; com o número, a revisão e a página em toda
 * folha, ela diz. Caixa de margem é do motor de impressão do Chromium — o servidor (/api/pdf) e o Imprimir do
 * navegador. O plano B do Baixar (html2pdf, captura de tela) não a desenha: lá fica só o rodapé do fim.
 */
export function rodapeDaPaginaCss(docNumber: string, revisao?: RevisaoDoDocumento | null): string {
  const prefixo = textoCss([docNumber, revisao ? `Rev. ${revisao.numero}` : ''].filter(Boolean).join(' · '));
  // Azul da marca, não o cinza claro de antes (#94A3B8): no modo rascunho da impressora o cinza sumia (dono, 26/11/2026).
  return `@page { @bottom-right { content: "${prefixo} · pág. " counter(page) "/" counter(pages); ` +
    `font-family: ${FONTE_DO_TEXTO}; font-size: 7pt; color: #274A6D; } }`;
}

export function pageWrapper(title: string, body: string, rodapeDaPagina = ''): string {
  // O CSS sai preso à raiz do documento. É isto que impede as regras globais
  // (`*`, `body`, `h1`) de repintarem o app enquanto o html2canvas captura —
  // o solavanco visual de um segundo ao clicar em Baixar.
  // A marca (26/11/2026, opção 4 aprovada pelo dono): as cores e as letras das folhas novas — marinho, azul, dourado;
  // Hanken Grotesk no texto e Archivo nos títulos, embutidas por comFontesDaMarca (a Inter vinha do Google pela rede).
  // Texto pequeno nunca mais claro que o azul #274A6D: o cinza de antes sumia no modo rascunho da impressora.
  const css = scopeCss(`
  :root {
    --pdf-primary: #0D1B2A;
    --pdf-primary-light: #274A6D;
    --pdf-secondary: #B8894A;
    --pdf-text-main: #0D1B2A;
    --pdf-text-muted: #274A6D;
    --pdf-bg-light: #F6F8FA;
    --pdf-border: #C3CFDA;
    --pdf-grade: #B9C6D3;
    --pdf-fundo: #EEF2F6;
  }

  * { margin:0; padding:0; box-sizing:border-box; }
  body {
    font-family: ${FONTE_DO_TEXTO};
    font-size: 11px;
    color: var(--pdf-text-main);
    line-height: 1.5;
    background: #fff;
  }

  .container { padding: 40px; width: 100%; max-width: 800px; margin: 0 auto; }

  @media print {
    .container { padding: 0; }
    @page { margin: 12mm; size: A4; }
    @page { @bottom-left { content: "${SLOGAN}"; font-family: ${FONTE_DO_TEXTO}; font-weight: 600; font-size: 6.5pt; letter-spacing: 0.14em; color: #0D1B2A; } }
    ${rodapeDaPagina}
  }

  h1, h2, h3 { font-family: ${FONTE_DOS_TITULOS}; color: var(--pdf-primary); font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; }

  /* O número do documento numa caixa marinho, e o fio em degradê embaixo do cabeçalho. */
  .doc-numero {
    display: inline-block; margin-top: 4px; padding: 3px 12px 4px; border-radius: 5px;
    background: var(--pdf-primary); color: #fff; font-family: ${FONTE_DOS_TITULOS};
    font-size: 22px; font-weight: 800; line-height: 1.2; letter-spacing: 0.02em; white-space: nowrap;
  }
  .fio { height: 3.4px; border-radius: 4px; background: ${FIO_EM_DEGRADE}; margin: -16px 0 18px; }

  .card {
    border: 1px solid var(--pdf-grade);
    border-radius: 8px;
    padding: 16px;
    margin-bottom: 20px;
    background: #fff;
  }

  .section-title {
    font-family: ${FONTE_DOS_TITULOS};
    font-size: 10px;
    font-weight: 700;
    color: var(--pdf-primary-light);
    text-transform: uppercase;
    margin-bottom: 8px;
    border-bottom: 1px solid var(--pdf-border);
    padding-bottom: 4px;
    display: flex;
    justify-content: space-between;
    /* Título de seção nunca fica sozinho no pé da página, longe do que ele nomeia. */
    break-after: avoid;
    page-break-after: avoid;
  }
  /* O título de seção em faixa marinho cheia (o jeito da folha de follow-up): o do topo de um card, o solto entre
     as seções (o das tabelas de itens) e o da galeria. O do card encosta nas bordas dele. */
  .container > .section-title, .card > .section-title:first-child, .galeria > .section-title {
    background: var(--pdf-primary);
    color: #fff;
    border-bottom: 0;
    font-size: 10.5px;
    letter-spacing: 0.06em;
    padding: 7px 12px 6px;
    align-items: center;
  }
  .container > .section-title, .galeria > .section-title { border-radius: 6px 6px 0 0; margin-bottom: 0; }
  .card > .section-title:first-child { margin: -16px -16px 12px; padding: 7px 16px 6px; border-radius: 7px 7px 0 0; }

  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th {
    background: var(--pdf-fundo);
    color: var(--pdf-primary-light);
    text-align: left;
    padding: 8px 12px;
    font-size: 9px;
    text-transform: uppercase;
    font-family: ${FONTE_DOS_TITULOS};
    font-weight: 700;
    letter-spacing: 0.03em;
    border-bottom: 1px solid var(--pdf-grade);
  }
  td { padding: 8px 12px; border-bottom: 1px solid var(--pdf-border); vertical-align: top; }
  tr:last-child td { border-bottom: none; }

  .summary-table td { padding: 4px 12px; border: none; }
  .total-row { background: var(--pdf-primary); color: #fff; font-weight: 800; font-size: 14px; }
  .total-row td { padding: 12px; }

  .badge {
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
  }
  .badge-primary { background: var(--pdf-primary); color: #fff; }

  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }

  /* ── Quebra de página ──────────────────────────────────────────────────
     Sem estas regras o documento parte onde calhar: card de condições de
     pagamento cortado ao meio, linha de tabela com o valor numa página e a
     descrição na outra, título de seção sozinho no pé. Valem para os DOIS
     caminhos — a impressão do navegador entende \`page-break-*\`, e o
     html2pdf lê as mesmas regras no modo \`css\`. */
  .card, .badge, .signature-box { page-break-inside: avoid; break-inside: avoid; }
  /* Texto corrido (objetivo, observações, conclusão técnica, termos) PODE partir entre
     linhas. Travá-lo inteiro empurrava o card para a folha seguinte e deixava meia página
     em branco — e, maior que a folha, ele partia de qualquer jeito. O gerador emite um <p>
     por linha justamente para a quebra cair ENTRE linhas nos dois caminhos. */
  .pdf-texto { page-break-inside: auto; break-inside: auto; }
  .pdf-texto p { orphans: 3; widows: 3; }
  table { page-break-inside: auto; }
  tr    { page-break-inside: avoid; break-inside: avoid; }
  /* Cabeçalho de tabela se repete em cada página: tabela longa sem cabeçalho
     na segunda página obriga a voltar para saber o que é cada coluna. */
  thead { display: table-header-group; }
  tfoot { display: table-footer-group; }
  /* Título nunca fica órfão no pé da página, longe do que ele nomeia. */
  h1, h2, h3 { page-break-after: avoid; break-after: avoid; }
  /* Duas linhas soltas no fim ou no começo da página é o que mais suja a
     leitura de um texto corrido. */
  p { orphans: 3; widows: 3; }

  /* As cores do documento têm que sair na impressão. Por padrão o navegador
     remove fundos e imagens ao imprimir para poupar tinta — e o cabeçalho
     azul, as tarjas e o total em destaque sairiam brancos no papel. */
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`, `.${PDF_ROOT_CLASS}`);
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<title>${title}</title>
<style>${css}</style>
</head>
<body>
  <div class="${PDF_ROOT_CLASS}"><div class="container">${body}</div></div>
</body>
</html>`;
}

// ============= QUOTE / SERVICE_ORDER (preserved behavior) =============
export function buildPaymentSection(so: PDFData['serviceOrder']): string {
  // "Mostrar o real, esconder o plano": quando já existe pagamento registrado,
  // a Programação de Pagamento (o plano acordado) não bate mais com a
  // realidade e só confunde — some, dando lugar à seção de pagamentos reais.
  if ((so.payments?.length ?? 0) > 0) return '';

  const installments = so.payment_condition_installments;
  const hasInstallments = installments && Array.isArray(installments) && installments.length > 0;
  const hasText = !!so.payment_conditions;

  if (!hasInstallments && !hasText) return '';

  let installmentsHtml = '';
  if (hasInstallments) {
    const servicesTotal = Number(so.labor_cost_total || 0);
    const partsTotal = Number(so.parts_cost_total || 0);
    const expensesTotal =
      // Deslocamento não faturável não está no total (calc_so_totals): fora da base das parcelas.
      (so.is_travel_billable === false ? 0 : Number(so.travel_cost_total || 0)) +
      Number(so.operational_cost_total || 0) +
      Number(so.subcontract_cost_total || 0);
    const grandTotal = Number(so.grand_total || 0);

    // Compute amount for each installment, supporting both formats:
    //   1) preset percentages: { services_pct, parts_pct, expenses_pct }
    //   2) flat percent: { percent }
    //   3) explicit amount: { amount }
    // Discount ratio ensures the installment amounts sum to grandTotal (not the gross subtotal)
    const subtotal = servicesTotal + partsTotal + expensesTotal;
    const discountRatio = subtotal > 0 ? grandTotal / subtotal : 1;

    const computedAmounts: number[] = installments.map((inst: any) => {
      if (typeof inst.amount === 'number' && !isNaN(inst.amount)) return Math.round(inst.amount * discountRatio * 100) / 100;
      if (typeof inst.percent === 'number' && !isNaN(inst.percent)) {
        return Math.round(grandTotal * (inst.percent / 100) * 100) / 100;
      }
      const sPct = Number(inst.services_pct || 0) / 100;
      const pPct = Number(inst.parts_pct || 0) / 100;
      const ePct = Number(inst.expenses_pct || 0) / 100;
      // Apply discount ratio so amounts reflect the final discounted total
      const gross = servicesTotal * sPct + partsTotal * pPct + expensesTotal * ePct;
      return Math.round(gross * discountRatio * 100) / 100;
    });

    // Sanity adjust: if rounding leaves a residue, push it onto the last installment
    const sum = computedAmounts.reduce((a, b) => a + b, 0);
    if (grandTotal > 0 && Math.abs(sum - grandTotal) < 1 && computedAmounts.length > 0) {
      const diff = Math.round((grandTotal - sum) * 100) / 100;
      computedAmounts[computedAmounts.length - 1] =
        Math.round((computedAmounts[computedAmounts.length - 1] + diff) * 100) / 100;
    }

    const rows = installments.map((inst: any, idx: number) => {
      const eventLabel = inst.due_date
        ? fmtDate(inst.due_date)
        : (inst.label || (inst.tipo === 'aprovacao' ? 'Na aprovação' : inst.tipo === 'entrega' ? 'Na entrega' : '—'));
      return `
      <tr>
        <td style="font-weight:600;padding:6px 12px;">Parcela ${idx + 1}</td>
        <td style="padding:6px 12px;">${esc(eventLabel)}</td>
        <td style="text-align:right;font-weight:700;padding:6px 12px;">${fmtCurrency(computedAmounts[idx])}</td>
      </tr>
    `;
    }).join('');

    installmentsHtml = `
      <table style="margin-bottom:0; width:100%; border-collapse:collapse;">
        <thead>
          <tr style="background:rgba(184, 137, 74, 0.05);color:var(--pdf-primary);">
            <th style="background:transparent;color:var(--pdf-primary);width:30%;">Vencimento</th>
            <th style="background:transparent;color:var(--pdf-primary);width:40%;">Data/Evento</th>
            <th style="background:transparent;color:var(--pdf-primary);text-align:right;">Valor</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  return `
    <div class="card" style="margin-top:20px;border-left:4px solid var(--pdf-secondary); background:#fff;">
      <div class="section-title">
        <span>Programação de Pagamento</span>
        <span style="font-size:8px;font-weight:500;opacity:0.85;">${esc(so.payment_condition_label || 'Condição Comercial')}</span>
      </div>
      ${installmentsHtml}
      ${(hasText && !hasInstallments) ? (() => {
        // Recálculo via regex do texto livre só roda quando NÃO há parcelas
        // estruturadas (preset/personalizado) — senão duplica/conflita com
        // a tabela de parcelas já renderizada acima. Selecionar um preset
        // preenche payment_conditions com o label dele automaticamente
        // (ServiceOrderForm.tsx), então hasText fica true mesmo sem o
        // usuário ter digitado nada manualmente.
        // Tenta calcular parcelas a partir do texto livre
        // Detecta padrões como "50% mão de obra + 100% materiais"
        const servicesTotal = Number(so.labor_cost_total || 0);
        const partsTotal = Number(so.parts_cost_total || 0);
        const grandTotal = Number(so.grand_total || 0);

        const svcMatch = (so.payment_conditions || '').match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:m[aã]o[\s-]de[\s-]obra|servi[cç]os?|labor)/i);
        const partsMatch = (so.payment_conditions || '').match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:materiais?|pe[cç]as?|produtos?|parts?)/i);
        const totalPctMatch = (so.payment_conditions || '').match(/^(\d+(?:[.,]\d+)?)\s*%\s*(?:entrada|antecipado|adiantamento)/i);

        const hasCalc = (svcMatch || partsMatch || totalPctMatch) && grandTotal > 0;

        let calcHtml = '';
        if (hasCalc) {
          const rows: string[] = [];
          if (svcMatch) {
            const pct = parseFloat(svcMatch[1].replace(',', '.'));
            const val = servicesTotal * (pct / 100);
            if (val > 0) rows.push(`<tr><td style="padding:4px 8px;">${pct}% Mão de obra</td><td style="text-align:right;font-weight:700;padding:4px 8px;">${fmtCurrency(val)}</td></tr>`);
          }
          if (partsMatch) {
            const pct = parseFloat(partsMatch[1].replace(',', '.'));
            const val = partsTotal * (pct / 100);
            if (val > 0) rows.push(`<tr><td style="padding:4px 8px;">${pct}% Materiais</td><td style="text-align:right;font-weight:700;padding:4px 8px;">${fmtCurrency(val)}</td></tr>`);
          }
          if (totalPctMatch && rows.length === 0) {
            const pct = parseFloat(totalPctMatch[1].replace(',', '.'));
            const val = grandTotal * (pct / 100);
            rows.push(`<tr><td style="padding:4px 8px;">Entrada (${pct}%)</td><td style="text-align:right;font-weight:700;padding:4px 8px;">${fmtCurrency(val)}</td></tr>`);
          }
          if (rows.length > 0) {
            calcHtml = `<table style="width:100%;border-collapse:collapse;margin-top:6px;font-size:10px;">${rows.join('')}</table>`;
          }
        }

        return `<div style="font-size:10px;color:var(--pdf-text-main);margin-top:8px;padding:8px;background:var(--pdf-bg-light);border-radius:4px;border:1px dashed var(--pdf-border);white-space:pre-wrap;">${esc(so.payment_conditions)}</div>${calcHtml}`;
      })() : ''}
    </div>
  `;
}

const RECEIVABLE_STATUS_LABELS: Record<string, string> = {
  paid: 'Pago',
  partially_paid: 'Parcial',
  pending: 'Pendente',
  overdue: 'Vencido',
};

/**
 * Registro real de cobranças/pagamentos já efetuados — distinto de
 * buildPaymentSection (que mostra só o plano acordado). Mostra o que
 * realmente foi cobrado/pago/está em aberto, mesmo quando o pagamento real
 * não seguiu exatamente a programação combinada.
 */
export function buildPaymentHistorySection(so: PDFData['serviceOrder']): string {
  const payments = so.payments || [];
  // Só aparece quando há de fato um pagamento registrado (senão o documento
  // mostra a "Programação de Pagamento"/plano). Ver buildPaymentSection.
  if (payments.length === 0) return '';

  const receivables = so.receivables || [];
  const totalCharged = receivables.reduce((s, r) => s + (r.amount || 0), 0);
  const totalBalance = receivables.reduce((s, r) => s + (r.balance_amount || 0), 0);
  const totalPaid = Math.max(0, totalCharged - totalBalance);

  // Selo de situação global da OS.
  const isPaid = totalCharged > 0 && totalBalance <= 0.01;
  const statusLabel = isPaid ? 'Quitado' : totalPaid > 0 ? 'Parcialmente pago' : 'Em aberto';
  const statusColor = isPaid ? '#15803D' : totalPaid > 0 ? '#B45309' : '#B91C1C';

  const rows = receivables.map((r) => {
    const recColor = r.status === 'paid' ? '#15803D' : r.status === 'partially_paid' ? '#B45309' : 'var(--pdf-text-muted)';
    // Rótulo claro: "Sinal" para depósito, senão a descrição do recebível.
    const recLabel = r.is_deposit ? `Sinal — ${esc(r.description)}` : esc(r.description);
    const relatedPayments = payments.filter((p) => p.receivable_id === r.id);
    const paymentsHtml = relatedPayments.map((p) => {
      const methodLabel = PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method;
      return `
        <tr>
          <td style="padding:2px 12px 2px 24px;font-size:9px;color:var(--pdf-text-muted);">${SETA_DE_DETALHE}Pago em ${esc(fmtDate(p.payment_date))}${methodLabel ? ` — ${esc(methodLabel)}` : ''}</td>
          <td style="text-align:right;padding:2px 12px;font-size:9px;color:var(--pdf-text-muted);">${fmtCurrency(p.amount)}</td>
        </tr>
      `;
    }).join('');
    return `
      <tr>
        <td style="font-weight:600;padding:6px 12px;">${recLabel}</td>
        <td style="text-align:right;padding:6px 12px;">
          ${fmtCurrency(r.amount)}
          <span style="font-size:8px;font-weight:600;margin-left:6px;color:${recColor};">${esc(RECEIVABLE_STATUS_LABELS[r.status] || r.status)}</span>
        </td>
      </tr>
      ${paymentsHtml}
    `;
  }).join('');

  return `
    <div class="card" style="margin-top:20px;border-left:4px solid var(--pdf-secondary); background:#fff;">
      <div class="section-title">
        <span>Situação de Pagamento</span>
        <span style="font-size:8px;font-weight:700;padding:2px 8px;border-radius:10px;color:#fff;background:${statusColor};">${statusLabel}</span>
      </div>
      <div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:10px;">
        <div style="flex:1;text-align:center;padding:8px;background:var(--pdf-bg-light);border-radius:4px;">
          <div style="font-size:8px;color:var(--pdf-text-muted);text-transform:uppercase;">Total</div>
          <div style="font-size:13px;font-weight:700;">${fmtCurrency(totalCharged)}</div>
        </div>
        <div style="flex:1;text-align:center;padding:8px;background:var(--pdf-bg-light);border-radius:4px;">
          <div style="font-size:8px;color:var(--pdf-text-muted);text-transform:uppercase;">Pago</div>
          <div style="font-size:13px;font-weight:700;color:#15803D;">${fmtCurrency(totalPaid)}</div>
        </div>
        <div style="flex:1;text-align:center;padding:8px;background:var(--pdf-bg-light);border-radius:4px;">
          <div style="font-size:8px;color:var(--pdf-text-muted);text-transform:uppercase;">Saldo em Aberto</div>
          <div style="font-size:13px;font-weight:700;color:${totalBalance > 0.01 ? '#B91C1C' : '#15803D'};">${fmtCurrency(totalBalance)}</div>
        </div>
      </div>
      <table style="width:100%; border-collapse:collapse;">
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

// ============= VALORES: desconto por item e o quadro de totais =============
//
// ═══ A REGRA (14/11/2026) ═══
//
// O cliente confere a conta. Cada linha do item tem de fechar (qtd × unitário − desconto =
// total), cada tabela termina com o seu total e a soma dos descontos dela, e o quadro de
// valores tem de somar até o VALOR TOTAL com as mesmas parcelas que calc_so_totals usa:
//   serviços + peças + despesas + deslocamento faturável + terceiros − desconto + impostos + taxa de cartão.
// Até aqui o desconto do item não chegava ao PDF, os impostos e os serviços de terceiros entravam
// no total sem linha nenhuma, e o deslocamento não faturável saía impresso sem estar no total.

const arred2 = (v: number) => Math.round(v * 100) / 100;

/** Desconto do item em R$; só o positivo conta. */
export const descontoDoItem = (item: { discount_amount?: number | null }): number =>
  Math.max(0, Number(item.discount_amount) || 0);

/**
 * "10%" / "12,5%": o percentual sai do VALOR (R$ é a fonte da verdade — o percentual gravado
 * fica velho quando alguém edita o valor), sobre o bruto da linha. Vazio sem desconto.
 */
export function percentualDoDesconto(item: { quantity: number; unit_price: number; discount_amount?: number | null }): string {
  const bruto = Number(item.quantity) * Number(item.unit_price);
  const desconto = descontoDoItem(item);
  if (!(bruto > 0) || desconto <= 0) return '';
  const pct = Math.round((desconto / bruto) * 1000) / 10;
  return `${String(pct).replace('.', ',')}%`;
}

/** Soma dos descontos dados item a item, por seção. */
export function descontosDosItens(data: Pick<PDFData, 'services' | 'parts'>): { servicos: number; pecas: number; total: number } {
  const servicos = arred2((data.services || []).reduce((s, i) => s + descontoDoItem(i), 0));
  const pecas = arred2((data.parts || []).reduce((s, i) => s + descontoDoItem(i), 0));
  return { servicos, pecas, total: arred2(servicos + pecas) };
}

/**
 * O unitário que vai impresso. Com o desconto à mostra é o preço de tabela (a coluna Desconto
 * explica a diferença); com o desconto oculto é o preço efetivo (total ÷ qtd), para que a linha
 * ainda feche sem revelar o desconto.
 */
export function unitarioImpresso(
  item: { quantity: number; unit_price: number; line_total: number; discount_amount?: number | null },
  mostraDesconto: boolean,
): number {
  if (mostraDesconto || descontoDoItem(item) <= 0) return Number(item.unit_price) || 0;
  const qtd = Number(item.quantity) || 0;
  return qtd > 0 ? arred2(Number(item.line_total) / qtd) : Number(item.unit_price) || 0;
}

/** A célula da coluna Desconto: "− R$ 50,00" e o percentual embaixo; traço sem desconto. */
export function celulaDeDesconto(item: { quantity: number; unit_price: number; discount_amount?: number | null }): string {
  const desconto = descontoDoItem(item);
  if (desconto <= 0) return `<td style="text-align:right;color:var(--pdf-text-muted);">—</td>`;
  const pct = percentualDoDesconto(item);
  return `<td style="text-align:right;color:#B91C1C;white-space:nowrap;">− ${fmtCurrency(desconto)}${pct ? `<div style="font-size:8px;">(${pct})</div>` : ''}</td>`;
}

/**
 * A última linha da tabela de itens: "Total dos serviços", a soma dos descontos (quando a coluna
 * existe) e a soma dos totais. Fica no <tbody>, não no <tfoot>: o tfoot se repete em cada página
 * impressa, e um total repetido no pé de cada folha confundiria mais do que ajudaria.
 */
export function linhaDeTotalDaTabela(
  rotulo: string,
  itens: Array<{ line_total: number; discount_amount?: number | null }>,
  colunas: { unitario: boolean; desconto: boolean; total: boolean },
): string {
  if (!colunas.total) return '';
  const somaTotal = arred2(itens.reduce((s, i) => s + (Number(i.line_total) || 0), 0));
  const somaDesconto = arred2(itens.reduce((s, i) => s + descontoDoItem(i), 0));
  const fundo = 'background:#EEF2F7;border-top:2px solid var(--pdf-primary);';
  return `
    <tr>
      <td colspan="${2 + (colunas.unitario ? 1 : 0)}" style="${fundo}text-align:right;font-weight:700;color:var(--pdf-primary);">${esc(rotulo)}</td>
      ${colunas.desconto ? `<td style="${fundo}text-align:right;font-weight:700;color:#B91C1C;white-space:nowrap;">${somaDesconto > 0 ? `− ${fmtCurrency(somaDesconto)}` : '—'}</td>` : ''}
      <td style="${fundo}text-align:right;font-weight:800;color:var(--pdf-primary);white-space:nowrap;">${fmtCurrency(somaTotal)}</td>
    </tr>`;
}

// ═══ Item cancelado a pedido do cliente (F3, 04/12/2026 — o desenho A1 do protótipo de 27/11) ═══════════════════════
// Tudo em estilo INLINE na linha, como o resto da tabela: o CSS do pageWrapper não muda, e sem item cancelado o
// documento sai byte a byte igual (as três referências de __referencia__ são a prova).

/**
 * O cinza do item cancelado: o mais claro que a vigia de cor aceita (luminância 0,0648; o limite é a do azul #274A6D
 * + 0,001). É só reforço: o significado está no risco, na palavra CANCELADO e no total sem ele.
 */
export const COR_DO_CANCELADO = '#484848';

const RISCO = 'text-decoration:line-through;';

/**
 * O selo em TEXTO, FORA do trecho riscado. inline-block: o text-decoration do pai não se propaga para ele (não sai
 * riscado). Borda, não fundo: a borda sai no modo rascunho da impressora, fundo claro some. currentColor: a cor da linha.
 */
export const SELO_CANCELADO =
  '<span style="display:inline-block;margin-left:6px;padding:0 5px;border:1px solid currentColor;border-radius:3px;' +
  'font-size:7.5px;font-weight:700;letter-spacing:0.05em;line-height:1.6;vertical-align:1px;white-space:nowrap;">CANCELADO</span>';

/** Valor do cancelado: riscado à mostra, na cor do cancelado. */
function celulaDeValorCancelado(valor: number, negrito = false): string {
  return `<td style="text-align:right;white-space:nowrap;color:${COR_DO_CANCELADO};${negrito ? 'font-weight:600;' : ''}${RISCO}">${fmtCurrency(valor)}</td>`;
}

/** Desconto do cancelado: na cor do riscado, nunca no vermelho #B91C1C (que no documento é desconto concedido). */
function celulaDeDescontoCancelado(item: { discount_amount?: number | null }): string {
  const desconto = descontoDoItem(item);
  if (desconto <= 0) return `<td style="text-align:right;color:${COR_DO_CANCELADO};">—</td>`;
  return `<td style="text-align:right;white-space:nowrap;color:${COR_DO_CANCELADO};${RISCO}">− ${fmtCurrency(desconto)}</td>`;
}

/**
 * A frase dos cancelados (IC-01): "1 item cancelado a pedido do cliente em 26/11/2026 (R$ 4.950,00) não entra no
 * total." — sem o valor quando a seção não mostra valor; na via de execução, "…: não executar.". Sem cancelado, ''.
 * A mesma frase no PDF (notaDosCancelados) e no link do cliente (PublicServiceOrderView).
 */
export function fraseDosCancelados(
  cancelados: ReadonlyArray<{ line_total: number; cancelado_em: string }>,
  comValor: boolean,
  semValores: boolean,
): string {
  if (cancelados.length === 0) return '';
  const n = cancelados.length;
  const dias = [...new Set(cancelados.map((c) => dataBR(c.cancelado_em)))];
  const quando = dias.length === 1 ? ` em ${dias[0]}` : '';
  const quantos = n === 1 ? '1 item cancelado' : `${n} itens cancelados`;
  const soma = arred2(cancelados.reduce((s, i) => s + (Number(i.line_total) || 0), 0));
  return semValores
    ? `${quantos} a pedido do cliente${quando}: não executar.`
    : `${quantos} a pedido do cliente${quando}${comValor ? ` (${fmtCurrency(soma)})` : ''} ${n === 1 ? 'não entra' : 'não entram'} no total.`;
}

/** Embaixo da tabela: a frase dos cancelados, pequena. Sem cancelado, nada. */
export function notaDosCancelados(
  cancelados: ReadonlyArray<{ line_total: number; cancelado_em: string }>,
  comValor: boolean,
  semValores: boolean,
): string {
  const texto = fraseDosCancelados(cancelados, comValor, semValores);
  if (!texto) return '';
  return `<div style="margin:-10px 0 16px;padding:0 12px;font-size:9px;color:var(--pdf-text-muted);">${texto}</div>`;
}

/**
 * As linhas da tabela com os cancelados no lugar: antes do vivo de índice k saem os cancelados com `depoisDe === k`;
 * o que passar do fim sai no fim. Sem cancelado, é o mesmo `vivos.map(...).join('')` de sempre.
 */
function linhasComCancelados<V, C extends { depoisDe: number }>(
  vivos: readonly V[],
  cancelados: readonly C[],
  linhaViva: (v: V) => string,
  linhaCancelada: (c: C) => string,
): string {
  if (cancelados.length === 0) return vivos.map(linhaViva).join('');
  const lugar = (c: C) => Math.min(Math.max(0, Math.trunc(Number(c.depoisDe) || 0)), vivos.length);
  const partes: string[] = [];
  for (let k = 0; k <= vivos.length; k++) {
    for (const c of cancelados) if (lugar(c) === k) partes.push(linhaCancelada(c));
    if (k < vivos.length) partes.push(linhaViva(vivos[k]));
  }
  return partes.join('');
}

/**
 * As linhas do quadro de valores (acima do VALOR TOTAL) e a frase de descontos concedidos,
 * para orçamento, OS e fatura. As seções de serviço e peça saem pelo total JÁ com o desconto
 * dos itens — o mesmo número da última linha de cada tabela, que é o que o cliente confere.
 *
 * Desmarcar uma opção no diálogo (deslocamento, desconto, impostos, taxa de cartão) tira a LINHA
 * própria dela, mas o valor continua no total, porque o total é o do banco. Para a soma da folha
 * fechar com o VALOR TOTAL (decisão do dono, 20/11/2026):
 *  - deslocamento, impostos e taxa de cartão desmarcados viram UMA linha "Outros encargos" com a
 *    soma deles;
 *  - desconto desmarcado: o desconto de cada item já sai embutido no preço (unitário efetivo, ver
 *    unitarioImpresso), e o desconto GERAL vira uma linha neutra "Ajustes" (negativa). Encargo
 *    negativo não existe, e somar desconto com encargo numa linha só esconderia os dois.
 * As linhas saem de linhasDoQuadroDeValores (quadro-de-valores.ts), a mesma do resumo em texto do
 * WhatsApp ("mesma regra do PDF", dono, 20/11/2026).
 */
export function linhasDoResumo(data: PDFData, options: PDFOptions): { linhas: string; descontosConcedidos: string } {
  const so = data.serviceOrder;
  const linha = (rotulo: string, valor: number, estilo = '') =>
    `<tr><td style="${estilo}">${rotulo}</td><td style="text-align:right;white-space:nowrap;${estilo}">${fmtCurrency(valor)}</td></tr>`;
  const linhaNegativa = (rotulo: string, valor: number, estilo = '') =>
    `<tr><td style="color:#B91C1C;${estilo}">${rotulo}</td><td style="text-align:right;color:#B91C1C;white-space:nowrap;${estilo}">− ${fmtCurrency(valor)}</td></tr>`;

  const mostraDesconto = !!options.showDiscount;
  const dosItens = descontosDosItens(data);
  const descontoGeral = Math.max(0, Number(so.discount_amount) || 0);

  // O quadro (o que entra, rótulos, "Outros encargos" e "Ajustes") sai de quadro-de-valores.ts —
  // o mesmo que o resumo em texto do WhatsApp usa, para os dois nunca divergirem. Aqui, só o HTML.
  const linhas = linhasDoQuadroDeValores(so, {
    servicos: data.services.length > 0,
    pecas: data.parts.length > 0,
    deslocamento: !!options.showTravelCost,
    impostos: !!options.showTax,
    taxaCartao: !!options.showCardFee,
    desconto: mostraDesconto,
    descontoDosItens: dosItens.total,
  }).map((l) => {
    const estilo = l.tipo === 'detalhe' ? 'padding-left:16px;' : l.tipo === 'destaque' ? 'font-weight:600;' : '';
    // O "↳" do rótulo é do texto do WhatsApp; no PDF ele vira desenho (a fonte do servidor não tem o caractere).
    const rotulo = l.tipo === 'detalhe' ? `${SETA_DE_DETALHE}${l.rotulo.replace(/^↳\s*/, '')}` : l.rotulo;
    return l.negativo ? linhaNegativa(rotulo, l.valor, estilo) : linha(rotulo, l.valor, estilo);
  }).join('');

  // A economia inteira num lugar só: o desconto dos itens está espalhado pelas tabelas, e o
  // geral fica no quadro. Só aparece quando há desconto nos itens (sem ele, a linha "Desconto"
  // do quadro já diz tudo).
  const economia = arred2(dosItens.total + descontoGeral);
  const descontosConcedidos = mostraDesconto && dosItens.total > 0
    ? `<div style="text-align:right;font-size:10px;font-weight:700;color:#15803D;margin-top:4px;padding-right:12px;">
        Total de descontos concedidos: ${fmtCurrency(economia)}
        ${descontoGeral > 0 ? `<div style="font-size:8.5px;font-weight:500;color:var(--pdf-text-muted);">nos itens ${fmtCurrency(dosItens.total)} + adicional ${fmtCurrency(descontoGeral)}</div>` : ''}
      </div>`
    : '';

  return { linhas, descontosConcedidos };
}

/** Orçamento ou OS — o documento que a tela baixa e que o assistente manda pelo WhatsApp. */
export function buildOrderHTML(data: PDFData, options: PDFOptions): string {
  const isQuote = data.documentType === 'quote';
  // Via de execução (NOVO-006b): documento para o campo, sem valor nenhum. Um orçamento sem
  // preço não é um documento — é um mal-entendido —, então a opção só vale para a OS.
  const semValores = !!options.hideFinancials && !isQuote;
  const docTypeLabel = isQuote ? 'Orçamento' : semValores ? 'Ordem de Serviço — Via de Execução' : 'Ordem de Serviço';
  const docNumber = data.serviceOrder.service_order_number;

  // "8 horas", "1 hora": no singular só a quantidade 1 (14/11/2026 — saía "8 hora").
  const billingUnitLabel = (unidade: string, quantidade: number): string => {
    const umSo = Number(quantidade) === 1;
    const rotulos: Record<string, [string, string]> = {
      hour: ['hora', 'horas'], visit: ['visita', 'visitas'], day: ['dia', 'dias'], unit: ['un.', 'un.'],
    };
    const r = rotulos[unidade];
    return r ? (umSo ? r[0] : r[1]) : unidade;
  };

  const getValidityText = (): string => {
    const v = options.validity;
    // A validade chega de quem chama (diálogo, listas, portal, assistente) e é normalizada
    // AQUI, pela mesma regra de validadeDoOrcamento: nenhum caminho imprime número ou data
    // inválida. Até 26/09/2026 era `v?.days || 15` — -1 e 2.5 saíam como estavam, e 1e9
    // derrubava a geração com RangeError —, e "data específica" vazia virava o literal
    // "Válido por 15 dias." mesmo com outro número no campo de dias.
    const dataFixa = v?.mode === 'date' ? diaDeCalendario(v.date) : null;
    if (dataFixa) return `Válido até ${dataBR(dataFixa)}`;
    const days = primeiraValidade(v?.days);
    // D13 (17/09/2026): a validade conta da EMISSÃO (created_at), não do dia em que
    // alguém reimprimiu. Reimprimir um orçamento de 20 dias não o renova por mais 15.
    const base = data.serviceOrder.created_at ? new Date(data.serviceOrder.created_at) : new Date();
    const emissao = Number.isNaN(base.getTime()) ? new Date() : base;
    return `Válido por ${days} ${days === 1 ? 'dia' : 'dias'} (até ${somarDiasBR(emissao, days)})`;
  };

  // O que aparece de valor. Desmarcar uma seção no diálogo esconde o preço
  // dela INTEIRO — unitário e total —, e sem preço em nenhuma seção o resumo
  // financeiro some junto. Antes a opção tirava só a coluna "Unitário", e o
  // documento saía com os totais mesmo com tudo desmarcado.
  const vis = valueVisibility(options);

  // As larguras seguem a contagem de colunas para fecharem em 100%. Com literais, uma
  // coluna de valor a menos deixava 15% sem dono — e imprimir e baixar redistribuíam
  // a sobra de jeitos diferentes. Na via de execução não há coluna de valor nenhuma.
  // A coluna Desconto só existe na tabela que tem item com desconto, com o desconto à mostra e
  // com os valores daquela seção à mostra (14/11/2026).
  const mostraDesconto = !!options.showDiscount;
  const colunasServico = {
    unitario: !semValores && vis.servicoUnitario,
    desconto: !semValores && vis.servicoTotal && mostraDesconto && data.services.some(s => descontoDoItem(s) > 0),
    total: !semValores && vis.servicoTotal,
  };
  const colunasPeca = {
    unitario: !semValores && vis.pecaUnitario,
    desconto: !semValores && vis.pecaTotal && mostraDesconto && data.parts.some(p => descontoDoItem(p) > 0),
    total: !semValores && vis.pecaTotal,
  };
  const colServico = itemColumnWidths(colunasServico.unitario, colunasServico.total, colunasServico.desconto);
  const colPeca = itemColumnWidths(colunasPeca.unitario, colunasPeca.total, colunasPeca.desconto);

  // Item cancelado (F3): os vivos continuam em data.services/data.parts; os cancelados vêm à parte e só desenham a
  // linha riscada e a nota. A coluna Desconto e as somas seguem só os vivos (desconto só no cancelado não abre coluna).
  const servicosCancelados = data.servicosCancelados ?? [];
  const pecasCanceladas = data.pecasCanceladas ?? [];

  const linhaDeServico = (s: PDFData['services'][number]) => `
    <tr>
      <td style="font-weight:600;">${esc(s.name)}${s.description ? `<div style="font-weight:400;color:var(--pdf-text-muted);font-size:9px;margin-top:2px;">${esc(s.description)}</div>` : ''}</td>
      <td style="text-align:center;">${s.quantity} ${esc(billingUnitLabel(s.billing_unit, s.quantity))}</td>
      ${colunasServico.unitario ? `<td style="text-align:right;white-space:nowrap;">${fmtCurrency(unitarioImpresso(s, mostraDesconto))}</td>` : ''}
      ${colunasServico.desconto ? celulaDeDesconto(s) : ''}
      ${colunasServico.total ? `<td style="text-align:right;font-weight:600;white-space:nowrap;">${fmtCurrency(s.line_total)}</td>` : ''}
    </tr>
  `;
  // A linha cancelada: nome, descrição e quantidade riscados; o selo fora do risco; valores riscados. Na via de
  // execução não há coluna de valor: sai o nome riscado e o selo.
  const linhaDeServicoCancelado = (s: ServicoCanceladoDoPDF) => `
    <tr>
      <td style="font-weight:600;color:${COR_DO_CANCELADO};"><span style="${RISCO}">${esc(s.name)}</span>${SELO_CANCELADO}${s.description ? `<div style="font-weight:400;font-size:9px;margin-top:2px;${RISCO}">${esc(s.description)}</div>` : ''}</td>
      <td style="text-align:center;color:${COR_DO_CANCELADO};${RISCO}">${s.quantity} ${esc(billingUnitLabel(s.billing_unit, s.quantity))}</td>
      ${colunasServico.unitario ? celulaDeValorCancelado(unitarioImpresso(s, colunasServico.desconto)) : ''}
      ${colunasServico.desconto ? celulaDeDescontoCancelado(s) : ''}
      ${colunasServico.total ? celulaDeValorCancelado(s.line_total, true) : ''}
    </tr>
  `;
  const serviceRows = linhasComCancelados(data.services, servicosCancelados, linhaDeServico, linhaDeServicoCancelado);
  // A última linha de cada tabela: total e soma dos descontos. Com um item só e sem desconto ela
  // repetiria a linha de cima, então fica de fora. Com cancelado, a condição conta a linha riscada (1 vivo + 1
  // cancelado mostra o total: é ele que diz que o cancelado ficou de fora); a SOMA é só dos vivos. Sem vivo, não há total.
  const totalDosServicos = data.services.length > 0 && (data.services.length + servicosCancelados.length > 1 || colunasServico.desconto)
    ? linhaDeTotalDaTabela('Total dos serviços', data.services, colunasServico)
    : '';
  const totalDasPecas = data.parts.length > 0 && (data.parts.length + pecasCanceladas.length > 1 || colunasPeca.desconto)
    ? linhaDeTotalDaTabela('Total das peças e materiais', data.parts, colunasPeca)
    : '';
  const notaServicos = notaDosCancelados(servicosCancelados, colunasServico.total, semValores);
  const notaPecas = notaDosCancelados(pecasCanceladas, colunasPeca.total, semValores);

  const celulaDaPeca = (p: PDFData['parts'][number], cancelado: boolean) => {
    const showImg = !!options.showProductImages && !!p.image_url;
    // No cancelado, nome e SKU riscados e o selo fora do risco.
    const nome = cancelado
      ? `<div style="font-weight:600;"><span style="${RISCO}">${esc(p.name)}</span>${SELO_CANCELADO}</div>`
      : `<div style="font-weight:600;">${esc(p.name)}</div>`;
    const sku = p.sku
      ? (cancelado
        ? `<div style="font-size:9px;${RISCO}">#${esc(p.sku)}</div>`
        : `<div style="font-size:9px;color:var(--pdf-text-muted);">#${esc(p.sku)}</div>`)
      : '';
    return showImg
      ? `<div style="display:flex;align-items:center;gap:10px;">
           <img src="${esc(p.image_url!)}" style="width:40px;height:40px;object-fit:cover;border-radius:4px;border:1px solid var(--pdf-border);" crossorigin="anonymous" />
           <div>
             ${nome}
             ${sku}
           </div>
         </div>`
      : `${nome}
         ${sku}`;
  };

  const linhaDePeca = (p: PDFData['parts'][number]) => {
    const itemCell = celulaDaPeca(p, false);

    return `
    <tr>
      <td>${itemCell}</td>
      <td style="text-align:center;">${p.quantity}</td>
      ${colunasPeca.unitario ? `<td style="text-align:right;white-space:nowrap;">${fmtCurrency(unitarioImpresso(p, mostraDesconto))}</td>` : ''}
      ${colunasPeca.desconto ? celulaDeDesconto(p) : ''}
      ${colunasPeca.total ? `<td style="text-align:right;font-weight:600;white-space:nowrap;">${fmtCurrency(p.line_total)}</td>` : ''}
    </tr>
  `;};
  const linhaDePecaCancelada = (p: PecaCanceladaDoPDF) => `
    <tr>
      <td style="color:${COR_DO_CANCELADO};">${celulaDaPeca(p, true)}</td>
      <td style="text-align:center;color:${COR_DO_CANCELADO};${RISCO}">${p.quantity}</td>
      ${colunasPeca.unitario ? celulaDeValorCancelado(unitarioImpresso(p, colunasPeca.desconto)) : ''}
      ${colunasPeca.desconto ? celulaDeDescontoCancelado(p) : ''}
      ${colunasPeca.total ? celulaDeValorCancelado(p.line_total, true) : ''}
    </tr>
  `;
  const partsRows = linhasComCancelados(data.parts, pecasCanceladas, linhaDePeca, linhaDePecaCancelada);

  const photoGallery = (data.photos && data.photos.length > 0) ? `
    <div class="galeria" style="page-break-before: always; margin-top: 40px;">
      <div class="section-title">Galeria Técnica / Evidências do Serviço</div>
      <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 15px; margin-top: 10px;">
        ${data.photos.map(url => `
          <div style="border:1px solid var(--pdf-border); border-radius:8px; overflow:hidden; background:var(--pdf-bg-light);">
            <img src="${esc(url)}" style="width:100%; height:200px; object-fit:cover;" crossorigin="anonymous" />
          </div>
        `).join('')}
      </div>
      <div style="font-size:9px; color:var(--pdf-text-muted); margin-top:8px; text-align:center;">
        As imagens acima servem como registro técnico das etapas e componentes analisados/substituídos.
      </div>
    </div>
  ` : '';

  const resumo = semValores ? { linhas: '', descontosConcedidos: '' } : linhasDoResumo(data, options);
  const summaryRows = resumo.linhas;

  // "Motorhome: Iveco Daily" / "Lancha: Netuno II". Modelo e placa/inscrição têm linha
  // própria logo abaixo, por isso ficam fora daqui.
  const unidade = campoDaUnidade(unidadeDoDocumento(data.vessel), { comIdentificacao: false, comModelo: false });
  // Retorno F4 (P12.2): na via reduzida ao parceiro, só o primeiro nome e a inicial (sem CPF/CNPJ, fone, e-mail e
  // endereço). Desligada, é o próprio data.client: o HTML sai caractere por caractere como antes.
  // Revisão de 10/11 (seguranca-pdf): na via reduzida, o card da unidade mostra só o tipo ("Motorhome"), sem o nome da
  // unidade (às vezes é a placa ou o nome do dono) e sem a placa ou inscrição; fabricante, modelo e ano ficam.
  const cliente: PDFData['client'] = options.ocultarDadosDoCliente ? { name: nomeReduzidoDoCliente(data.client?.name) } : data.client;

  const body = `
${companyHeaderHTML(data.company, docTypeLabel, docNumber, {
  // D13: a emissão é a data em que o documento nasceu, não a de cada reimpressão.
  emissao: data.serviceOrder.created_at,
  agendado: isQuote ? null : data.serviceOrder.scheduled_start_at,
  revisao: data.revisao,
})}

${semValores ? `
<div style="margin:0 0 12px;padding:8px 12px;border:1px dashed var(--pdf-border);border-radius:6px;background:var(--pdf-bg-light);font-size:10px;color:var(--pdf-text-muted);">
  <strong style="color:var(--pdf-primary);text-transform:uppercase;">Via de execução</strong> — documento de campo, sem valores.
  Para a via com preços, condições de pagamento e dados bancários, gere a versão completa desta mesma OS.
</div>` : ''}

<div class="grid">
  <div class="card">
    <div class="section-title">Informações do Cliente</div>
    <div style="font-size:12px;font-weight:700;color:var(--pdf-primary);">${esc(cliente.name)}</div>
    ${cliente.cpf_cnpj ? `<div style="font-size:10px;">CPF/CNPJ: ${esc(cliente.cpf_cnpj)}</div>` : ''}
    ${cliente.phone ? `<div style="font-size:10px;">Fone: ${esc(cliente.phone)}</div>` : ''}
    ${cliente.email ? `<div style="font-size:10px;">Email: ${esc(cliente.email)}</div>` : ''}
    ${cliente.address ? `<div style="font-size:10px;margin-top:4px;color:var(--pdf-text-muted);">${esc(cliente.address)}</div>` : ''}
  </div>
  <div class="card">
    <div class="section-title">Embarcação ou veículo e local</div>
    ${unidade.valor ? `<div style="font-size:12px;font-weight:700;color:var(--pdf-primary);">${esc(unidade.rotulo)}${options.ocultarDadosDoCliente ? '' : `: ${esc(unidade.valor)}`}</div>` : ''}
    <div style="font-size:10px;">
      ${data.vessel?.manufacturer ? `${esc(data.vessel.manufacturer)} ${esc(data.vessel.model || '')} (${data.vessel.year || '—'})<br/>` : ''}
      ${data.vessel?.registration && !options.ocultarDadosDoCliente ? `${esc(rotuloDaIdentificacao(data.vessel.type))}: ${esc(data.vessel.registration)}<br/>` : ''}
      ${data.marina ? `<strong>${grupoDoTipo(data.vessel?.type) === 'veiculo' ? 'Local' : 'Marina'}:</strong> ${esc(data.marina.name)}${data.marina.city ? ` (${esc(data.marina.city)})` : ''}` : ''}
    </div>
  </div>
</div>

<div class="card pdf-texto" data-pdf-quebra="dentro">
  <div class="section-title">${isQuote ? 'Objetivo do Projeto / Diagnóstico' : 'Relato do Problema'}</div>
  ${paragrafos(data.serviceOrder.problem_description || 'Nenhuma descrição fornecida.', 'font-size:11px;line-height:1.6;')}
</div>

${(data.survey?.answers?.length || 0) > 0 ? `
<div class="card">
  <div class="section-title">Levantamento Técnico no Local</div>
  <div style="font-size:10px;color:var(--pdf-text-muted);margin-bottom:6px;">
    O que foi verificado antes de orçar${data.survey?.answered_at
      ? ` — ${dataBR(data.survey.answered_at)}`
      : ''}.
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:52%;">Verificado</th>
        <th style="width:48%;">Constatação</th>
      </tr>
    </thead>
    <tbody>
      ${data.survey!.answers
        .map((a) => `
        <tr>
          <td style="font-size:10px;">${esc(a.question)}</td>
          <td style="font-size:10px;">${
            a.skipped
              ? `<span style="color:var(--pdf-text-muted);font-style:italic;">não foi possível verificar — ${esc(a.skipped)}</span>`
              : esc(a.answer || '—')
          }${a.hasPhoto ? ` <span style="color:var(--pdf-primary);">${ICONE_DE_FOTO}</span>` : ''}</td>
        </tr>`)
        .join('')}
    </tbody>
  </table>
  ${data.survey?.rationale ? `
  <div style="margin-top:8px;font-size:10px;line-height:1.5;">
    <strong>Conclusão de quem levantou:</strong> ${esc(data.survey.rationale)}
  </div>` : ''}
</div>` : ''}

${data.services.length + servicosCancelados.length > 0 ? `
<div class="section-title">Cronograma de Serviços / Mão de Obra</div>
<table>
  <thead>
    <tr>
      <th style="width:${colServico.descricao}%;">Descrição Técnica</th>
      <th style="width:${colServico.quantidade}%;text-align:center;">Qtd/Unid</th>
      ${colunasServico.unitario ? `<th style="width:${colServico.valor}%;text-align:right;">Unitário</th>` : ''}
      ${colunasServico.desconto ? `<th style="width:${colServico.valor}%;text-align:right;">Desconto</th>` : ''}
      ${colunasServico.total ? `<th style="width:${colServico.valor}%;text-align:right;">Total</th>` : ''}
    </tr>
  </thead>
  <tbody>${serviceRows}${totalDosServicos}</tbody>
</table>${notaServicos}
` : ''}

${data.parts.length + pecasCanceladas.length > 0 ? `
<div class="section-title">Peças, Equipamentos e Materiais</div>
<table>
  <thead>
    <tr>
      <th style="width:${colPeca.descricao}%;">Item / Especificação</th>
      <th style="width:${colPeca.quantidade}%;text-align:center;">Qtd</th>
      ${colunasPeca.unitario ? `<th style="width:${colPeca.valor}%;text-align:right;">Unitário</th>` : ''}
      ${colunasPeca.desconto ? `<th style="width:${colPeca.valor}%;text-align:right;">Desconto</th>` : ''}
      ${colunasPeca.total ? `<th style="width:${colPeca.valor}%;text-align:right;">Total</th>` : ''}
    </tr>
  </thead>
  <tbody>${partsRows}${totalDasPecas}</tbody>
</table>${notaPecas}
` : ''}

${!isQuote && data.serviceOrder.technical_notes ? `
<div class="card pdf-texto" data-pdf-quebra="dentro" style="background:#F0F4F8;border-left:4px solid var(--pdf-primary);">
  <div class="section-title">Conclusão Técnica / Recomendações</div>
  ${paragrafos(data.serviceOrder.technical_notes, 'font-size:11px;font-style:italic;')}
</div>
` : ''}

${semValores ? '' : `
${vis.resumoFinanceiro ? `
<div style="display:flex;justify-content:flex-end;">
  <div style="width:300px;">
    <table class="summary-table">
      <tbody>
        ${summaryRows}
        <tr class="total-row">
          <td>VALOR TOTAL</td>
          <td style="text-align:right;">${fmtCurrency(data.serviceOrder.grand_total)}</td>
        </tr>
      </tbody>
    </table>
    ${resumo.descontosConcedidos ? `<div style="margin-top:-10px;margin-bottom:12px;">${resumo.descontosConcedidos}</div>` : ''}
    ${isQuote ? `<div style="text-align:right;font-size:10px;font-weight:700;color:var(--pdf-primary-light);margin-top:${resumo.descontosConcedidos ? '0' : '-10px'};padding-right:12px;">${getValidityText()}</div>` : ''}
  </div>
</div>` : ''}

${buildPaymentSection(data.serviceOrder)}
${buildPaymentHistorySection(data.serviceOrder)}

${data.serviceOrder.financial_notes ? `
<div class="card pdf-texto" data-pdf-quebra="dentro" style="border-left:4px solid var(--pdf-border);margin-top:8px;">
  <div class="section-title">Observações Financeiras</div>
  ${paragrafos(data.serviceOrder.financial_notes, 'font-size:10px;line-height:1.6;color:var(--pdf-text-main);')}
</div>
` : ''}`}

${!semValores && options.showBankDetails !== false && data.bank && (data.bank.bank_name || data.bank.pix_key) ? `
<div class="card" style="margin-top:20px; background:rgba(184, 137, 74, 0.03); border:1px solid rgba(184, 137, 74, 0.2);">
  <div class="section-title">Informações para Pagamento${data.serviceOrder.payment_method_preferred ? ` — ${PAYMENT_METHOD_LABELS[data.serviceOrder.payment_method_preferred] || data.serviceOrder.payment_method_preferred}` : ''}</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;font-size:10px;">
    <div>
      <strong style="color:var(--pdf-primary);display:block;margin-bottom:4px;">DADOS BANCÁRIOS</strong>
      ${data.bank.bank_name ? `Banco: ${esc(data.bank.bank_name)}<br/>` : ''}
      ${data.bank.bank_agency ? `Agência: ${esc(data.bank.bank_agency)} · ` : ''}${data.bank.bank_account ? `Conta: ${esc(data.bank.bank_account)}` : ''}<br/>
      Favorecido: ${esc(data.bank.holder || data.company.name)}<br/>
      CNPJ: ${esc(data.company.cnpj || '—')}
    </div>
    <div style="border-left:1px solid rgba(184, 137, 74, 0.2);padding-left:20px;">
      <strong style="color:var(--pdf-primary);display:block;margin-bottom:4px;">PAGAMENTO VIA PIX</strong>
      Chave: <span style="font-size:12px;font-weight:800;color:var(--pdf-primary);">${esc(data.bank.pix_key || '—')}</span><br/>
      <span style="font-size:9px;color:var(--pdf-text-muted);display:block;margin-top:6px;">Por favor, envie o comprovante para <strong>${esc(data.company.email)}</strong> para agilizar a baixa.</span>
    </div>
  </div>
</div>
` : ''}

${options.showSignature !== false ? `
<div class="grid" style="margin-top:40px;">
  <div style="text-align:center;">
    <div style="height:60px;"></div>
    <div style="border-top:1px solid var(--pdf-primary);padding-top:8px;">
      <div style="font-weight:700;text-transform:uppercase;color:var(--pdf-primary);">${esc(data.company.name)}</div>
      <div style="font-size:9px;color:var(--pdf-text-muted);">Responsável Técnico</div>
    </div>
  </div>
  <div style="text-align:center;">
    <div style="height:60px;"></div>
    <div style="border-top:1px solid var(--pdf-primary);padding-top:8px;">
      <div style="font-weight:700;text-transform:uppercase;color:var(--pdf-primary);">${esc(cliente.name)}</div>
      <div style="font-size:9px;color:var(--pdf-text-muted);">${isQuote ? 'Aprovação do Orçamento' : 'Aceite do Serviço Realizado'}</div>
    </div>
  </div>
</div>
` : ''}

${photoGallery}

${options.showExtraNotes !== false && !semValores && data.serviceOrder.extra_notes ? `
<div class="card pdf-texto" data-pdf-quebra="dentro" style="border-left:4px solid var(--pdf-primary);margin-top:8px;">
  <div class="section-title">Observações</div>
  ${paragrafos(data.serviceOrder.extra_notes, 'font-size:10.5px;line-height:1.6;color:var(--pdf-text-main);')}
</div>
` : ''}

${options.showTerms && data.terms ? `
<div class="pdf-texto" data-pdf-quebra="dentro" style="margin-top:30px;padding-top:10px;border-top:1px dashed var(--pdf-border);">
  <div style="font-size:9px;font-weight:700;color:var(--pdf-primary-light);text-transform:uppercase;margin-bottom:4px;break-after:avoid;page-break-after:avoid;">Condições Gerais e Garantia</div>
  ${paragrafos(data.terms, 'font-size:8.5px;color:var(--pdf-text-muted);text-align:justify;')}
</div>
` : ''}

<footer style="margin-top:30px;text-align:center;font-size:9px;color:var(--pdf-text-muted);border-top:1px solid var(--pdf-border);padding-top:10px; display:flex; justify-content:space-between; align-items:center;">
  <span>${data.revisao ? `Código de conferência ${esc(data.revisao.codigo)}` : 'MarineFlow ERP'}</span>
  <span>${esc(docNumber)}${data.revisao ? ` · Rev. ${data.revisao.numero}` : ''} · Emitido em ${dataHoraBR(new Date())}</span>
</footer>
`;

  // "Documento Digital Autenticado" saiu (17/11/2026): nada autenticava. O código de conferência, sim — o
  // assistente diz de que documento e revisão ele é, e se ainda é a revisão em vigor (documento_revisao_conferir).
  return pageWrapper(`${docTypeLabel} ${docNumber}`, body, rodapeDaPaginaCss(docNumber, data.revisao));
}

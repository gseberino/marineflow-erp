/**
 * Item cancelado a pedido do cliente — as regras da tela (F4, 04/12/2026; PLANO §5.1).
 *
 * Quem decide é o banco (a porta da F2: os_item_cancelar / os_item_reativar / os_item_motivo / os_item_apagar_cancelado).
 * Aqui só fica o que a TELA precisa saber antes de chamar: quando o "Cancelar" aparece, quando um clique basta e quando
 * abre o diálogo, e as frases. "IA pensa, sistema preenche": totais, parcelas e perguntas vêm prontos da porta.
 */

/** Um aviso da porta (só leitura): reserva liberada, compra ligada, assinatura que cai, serviço começado… */
export type AvisoDaPorta = { tipo: string; perda_real: boolean; texto: string };

export type OpcaoDaPergunta = { valor: string | boolean; texto: string; valor_em_reais?: number | null };

/** O que a porta pergunta antes de gravar (3.3): peca_usada, levar_pecas, desconto, imposto, comissao. */
export type PerguntaDaPorta = { chave: string; pergunta: string; opcoes: OpcaoDaPergunta[] };

/** Uma conta a receber que muda: de/para. `status` 'cancelled' = a conta fica sem valor e é cancelada. */
export type RecebivelDaPorta = {
  id: string;
  descricao: string | null;
  de: number | null;
  para: number | null;
  status?: string | null;
};

export type DeParaDaPorta = { de: number; para: number; derivada?: boolean } | null;

export type ItemDaPorta = {
  tipo: 'servico' | 'peca';
  id: string;
  nome: string;
  quantidade: number | null;
  valor: number | null;
  numero?: number | null;
};

/** A resposta de os_item_cancelar / os_item_reativar (3.8). */
export type RespostaDaPorta = {
  acao: 'cancelar' | 'reativar';
  simulacao: boolean;
  gravado: boolean;
  documento: string;
  documento_id: string;
  itens: ItemDaPorta[];
  motivo?: string;
  total_antes: number;
  total_depois: number;
  ja_pago: number;
  desconto: DeParaDaPorta;
  imposto: DeParaDaPorta;
  comissao: DeParaDaPorta;
  recebiveis: RecebivelDaPorta[];
  pede_nova_assinatura: boolean;
  avisos: AvisoDaPorta[];
  perda_real: boolean;
  precisa_responder: PerguntaDaPorta[];
  hash: string;
  versao_nova?: number | null;
  interruptor?: 'on' | 'off';
};

export type RespostasDaPorta = Record<string, string | boolean>;

/** A chave do interruptor em app_settings. Ausente = desligado. */
export const CHAVE_DO_INTERRUPTOR = 'item_cancelado';

export function interruptorLigado(settings: Record<string, string> | null | undefined): boolean {
  return String(settings?.[CHAVE_DO_INTERRUPTOR] ?? 'off').trim() === 'on';
}

/** Quem cancela, reativa, diz o motivo e exclui de vez (o banco confere de novo: G1). */
export const CARGOS_QUE_MEXEM_NO_CANCELADO = ['admin', 'financial'] as const;

export function cargoMexeNoCancelado(cargo: string | null | undefined): boolean {
  return (CARGOS_QUE_MEXEM_NO_CANCELADO as readonly string[]).includes(String(cargo ?? ''));
}

/** Situações em que o item não sai mais (IC-02: concluída ou faturada → "reabra a OS"; cancelada não volta). */
export const SITUACOES_SEM_MEXER_NO_ITEM = ['completed', 'invoiced', 'cancelled'] as const;

export type ContextoDaTela = {
  /** OS nova (ainda sem gravar): as linhas são rascunho, não há o que cancelar. */
  isNew: boolean;
  /** A tela travada (faturada/cancelada). */
  isLocked?: boolean;
  /** A situação GRAVADA da OS (a que o banco vai ler), não a do formulário. */
  status?: string | null;
  /** A origem de um agrupamento: os itens moram na agrupada. */
  mergedIntoId?: string | null;
  cargo: string | null | undefined;
};

/** Pode mexer em item cancelado e no cancelar desta OS (sem olhar o interruptor)? */
function osAceitaMexer(c: ContextoDaTela): boolean {
  if (c.isNew || c.isLocked) return false;
  if (!cargoMexeNoCancelado(c.cargo)) return false;
  if (c.mergedIntoId) return false;
  if (c.status && (SITUACOES_SEM_MEXER_NO_ITEM as readonly string[]).includes(c.status)) return false;
  return true;
}

/** O "Cancelar este serviço/item" aparece? Só com o interruptor ligado (F6). */
export function podeCancelarItem(c: ContextoDaTela & { ligado: boolean }): boolean {
  return c.ligado && osAceitaMexer(c);
}

/** "Reativar" e "Excluir de vez" na linha cancelada: valem com o interruptor desligado (desligar não prende item). */
export function podeReativarOuExcluir(c: ContextoDaTela): boolean {
  return osAceitaMexer(c);
}

/** "Dizer o motivo": não muda dinheiro nem papel; vale na OS concluída (o banco não trava). Na OS travada
 *  (faturada/cancelada) a tela inteira é só leitura (PLANO §6 F4: sem botões em isLocked). */
export function podeDizerOMotivo(c: Pick<ContextoDaTela, 'isNew' | 'isLocked' | 'cargo'>): boolean {
  return !c.isNew && !c.isLocked && cargoMexeNoCancelado(c.cargo);
}

/** Um clique basta (grava direto e mostra o Desfazer) ou abre o diálogo? */
export function pedeDialogo(r: Pick<RespostaDaPorta, 'perda_real' | 'precisa_responder'>): boolean {
  return !!r.perda_real || (r.precisa_responder?.length ?? 0) > 0;
}

/** Todas as perguntas têm resposta? */
export function respondeuTudo(perguntas: readonly PerguntaDaPorta[], respostas: RespostasDaPorta): boolean {
  return perguntas.every((p) => Object.prototype.hasOwnProperty.call(respostas, p.chave));
}

/** Só as respostas das perguntas desta rodada (a porta recusa chave desconhecida: G3). */
export function respostasDasPerguntas(perguntas: readonly PerguntaDaPorta[], respostas: RespostasDaPorta): RespostasDaPorta {
  const saida: RespostasDaPorta = {};
  for (const p of perguntas) if (Object.prototype.hasOwnProperty.call(respostas, p.chave)) saida[p.chave] = respostas[p.chave];
  return saida;
}

/** Junta as perguntas de rodadas diferentes sem repetir a chave (a pergunta nova vem depois de responder outra). */
export function juntarPerguntas(a: readonly PerguntaDaPorta[], b: readonly PerguntaDaPorta[]): PerguntaDaPorta[] {
  const vistas = new Set(a.map((p) => p.chave));
  return [...a, ...b.filter((p) => !vistas.has(p.chave))];
}

/** O aviso depois de gravar ("Serviço cancelado: saiu do total."). */
export function textoDoFeito(acao: 'cancelar' | 'reativar', itens: readonly Pick<ItemDaPorta, 'tipo'>[]): string {
  const n = itens.length;
  if (n > 1) return acao === 'cancelar' ? `${n} itens cancelados: saíram do total.` : `${n} itens reativados: voltaram ao total.`;
  const servico = itens[0]?.tipo === 'servico';
  if (acao === 'cancelar') return servico ? 'Serviço cancelado: saiu do total.' : 'Item cancelado: saiu do total.';
  return servico ? 'Serviço reativado: voltou ao total.' : 'Item reativado: voltou ao total.';
}

/** A frase do banco (a porta escreve para gente); sem ela, uma frase neutra. Nunca o código cru. */
export function fraseDaRecusa(e: unknown, padrao = 'Não deu para concluir. Nada foi alterado.'): string {
  const msg = (e as { message?: unknown } | null)?.message;
  const texto = typeof msg === 'string' ? msg.trim() : '';
  if (!texto || /^(fetch|failed to fetch|networkerror)/i.test(texto)) return padrao;
  return texto;
}

/** Situações do orçamento que já foram ao cliente (o orçamento saiu do rascunho para ele). */
const ORCAMENTO_JA_FOI = ['sent', 'awaiting_approval', 'approved', 'awaiting_deposit', 'rejected'];

/**
 * O cliente já viu este documento? (revisão enviada ou aprovada, assinatura, conversão em OS, orçamento enviado).
 * Serve para a frase do "Excluir": quem apaga um item que o cliente já recebeu provavelmente queria Cancelar.
 */
export function clienteJaViuODocumento(
  ordem: { signed_at?: string | null; converted_to_os_at?: string | null; quote_status?: string | null } | null | undefined,
  revisao?: { enviada?: unknown; aprovada?: unknown } | null,
): boolean {
  if (revisao?.enviada || revisao?.aprovada) return true;
  if (!ordem) return false;
  if (ordem.signed_at || ordem.converted_to_os_at) return true;
  return ORCAMENTO_JA_FOI.includes(String(ordem.quote_status ?? ''));
}

export const FRASE_EXCLUIR_JA_VISTO = 'O cliente já recebeu este documento com este item. Se ele recusou, use Cancelar.';

export const MOTIVO_MIN = 3;
export const MOTIVO_MAX = 300;

export function motivoValido(motivo: string): boolean {
  const t = motivo.trim();
  return t.length >= MOTIVO_MIN && t.length <= MOTIVO_MAX;
}

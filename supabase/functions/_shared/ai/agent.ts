import { resumirPedido } from "./tools/caixa.ts";
import {
  resumirAcerto, resumirCadastro, resumirDiaria, resumirDivisaoDoPagamento, resumirEnvioAoFreelancer, resumirPagamento, resumirSaida,
  resumirServico,
} from "./tools/diarias.ts";
import { resumirEnvioAoCliente } from "./tools/whatsapp.ts";
import { resumirEnvioDaVia, resumirResponsaveis } from "./tools/via-do-tecnico.ts";
import { resumirEnvioDaFolhaDeComissao, resumirLancamentoDaComissao } from "./tools/comissao-servico.ts";
import { resumirPropostaDoCaso, resumirRespostaDoCaso, resumirUnidadeDoCaso, riscoDoEnvioLivre } from "./tools/retorno.ts";
import { resumirOrcamentoLivre } from "./tools/quote-builder.ts";
import { resumirAgendamento } from "./tools/agendamento.ts";
import { resumirMensagem } from "./tools/resposta.ts";
import { resumirConversaoSemSinal } from "./tools/converter-sem-sinal.ts";
// fiscal e compras (07/10/2026): resumos da confirmação (nota ao cliente, receber e excluir OC).
import { resumirEnvioDaNota } from "./tools/nota-fiscal-pdf.ts";
import { resumirExclusaoDeOC, resumirRecebimento } from "./tools/compras-ciclo.ts";
// planos de manutenção (07/10/2026): título e resumo do lembrete de revisão ao cliente.
import { resumirLembreteDeRevisao, TITULOS_DOS_PLANOS } from "./tools/planos-manutencao.ts";
// agrupar orçamentos (15/10/2026): o resumo lê o banco e vira PERGUNTA (recusa) quando há reprovado/inelegível.
import { resumirAgrupamento, resumirDesagrupamento } from "./tools/agrupar-orcamentos.ts";
// agrupar OS (28/10/2026): o mesmo para ordens de serviço — o impedimento (já começou, nota, outro cliente) vira recusa.
import { resumirAgrupamentoDeOS, resumirDesagrupamentoDeOS } from "./tools/agrupar-os.ts";
// cobrar juntas (28/10/2026, Fase 0 do Fechar juntas; 25/11/2026: também o cliente inteiro): o resumo mostra cada OS (ou conta
// sem OS) com o saldo e a mensagem exata; trava vira recusa.
import { resumirCobrancaConjunta } from "./tools/cobrar-juntas.ts";
// lembrete individual de cobrança (25/11/2026): o resumo mostra o número, o valor conferido na conta e a mensagem exata; trava vira recusa.
import {
  cartaoBateComORetrato,
  cartaoDoLote,
  conferirLoteDeLembretes,
  LOTE_GRANDE,
  MAX_DO_LOTE,
  resumirLembreteDeCobranca,
} from "./tools/lembrete-de-cobranca.ts";
import { desviadoPorTeste } from "../whatsapp/marcar-enviado.ts";
import { resumirEnvioDeCotacao } from "../compras/confirmacao-da-cotacao.ts";
// lembrete antes do vencimento (26/11/2026): o cartão do "sim" é o mesmo que a rotina receivable-reminders manda ao dono.
import { resumirLembreteDeVencimento } from "../receivables/lembrete-de-vencimento.ts";
import { resumirLembreteDePromessa } from "../receivables/lembrete-de-promessa.ts";
import { resumirLembreteDoSinal } from "../receivables/lembrete-do-sinal.ts";
import { resumirRegua } from "../receivables/regua-de-cobranca.ts";
// histórico de documentos (16/11/2026): o cartão do "sim" é a simulação da restauração (o que muda, total, assinatura).
import { resumirRestauracao } from "./tools/historico-documento.ts";
// item cancelado, F5 (04/12/2026): o cartão do "sim" é a simulação da porta (itens, total, contas, avisos).
import { resumirCancelamentoDeItem } from "./tools/cancelar-item.ts";
import {
  callClaude,
  ClaudeApiError,
  type ClaudeContentBlock,
  type ClaudeMessage,
  type ClaudeTextBlock,
  type ClaudeToolResultBlock,
  type ClaudeToolUseBlock,
  type ClaudeUsage,
} from "./anthropic.ts";
import { allTools, type ToolCtx, type ToolDef } from "./tools/index.ts";
import { CHAVE_DO_RETRATO, CHAVE_DO_SOLICITANTE, ferramentaLigada, type Solicitante } from "./tools/registry.ts";
import { trocarNumeroDaOsPeloId } from "./tools/os-referencia.ts";
import { nomeSemCpf } from "../banking/contraparte.ts";
import { fluxoQueFalou } from "./tools/comprovantes.ts";
import { isAutonomyGranted } from "./autonomy-policy.ts";
import { DEFAULT_MAX_TOKENS, MAX_ITERATIONS as DEFAULT_MAX_ITERATIONS, MODEL_AGENT } from "./models.ts";
import { PERFIL_ADMIN, PERFIL_OPERACAO, rodaDiretoPelaRede, SO_PELA_REDE } from "./perfil-operacao.ts";
import { construirFerramentaExtra, NOME_DA_FERRAMENTA_EXTRA } from "./ferramenta-extra.ts";
// financeiro (07/10/2026): títulos e resumos das ferramentas novas (anotação, estorno, cobrança, favorecido).
import { RESUMO_QUE_RESOLVE_DO_FINANCEIRO, resumirDoFinanceiro, TITULOS_DO_FINANCEIRO } from "./tools/resumos-do-financeiro.ts";
import { resumirClienteConfirmado } from "./tools/finance-rules.ts";
// Custo do anexo do fornecedor no e-mail (17/12/2026): o cartão de aprovar_proposta_de_custo.
import { resumirAprovacaoDeCusto } from "./tools/custo-do-email.ts";
import { nomeDaUnidade, TERMO_GERAL, TERMO_GERAL_PLURAL } from "../unidade.ts";
// aprovação em lote, Fase 1 (29/10/2026): títulos e rótulos do cartão para tudo que pode virar "sim"; cadastro de serviço
// com resumo próprio (recusa nome que já está no catálogo).
import {
  CAMPOS_EM_PORCENTO, CAMPOS_EM_REAIS, ROTULOS_DOS_CAMPOS, ROTULOS_DOS_VALORES, TITULOS_DA_REDE_DO_ADMIN, TITULOS_DAS_ACOES_DIRETAS,
} from "./rotulos.ts";
import { resumirServicoNovo } from "./tools/products.ts";
// pacote 1, S3 (24/11/2026): o cartão do preço cotado (custo e venda, antes e depois) e o da troca de contato do cliente.
import { resumirAplicacaoDoPreco } from "./tools/quotes.ts";
import { FALHA_AO_CONFERIR_O_CLIENTE, resumirTrocaDeContato } from "./tools/clients.ts";
// pacote 1, S4 (24/11/2026): o cartão da nota global mostra o texto inteiro da regra.
import { resumirNotaGlobal } from "./tools/memory.ts";
import { resumirRevisaoDeNotas } from "./memoria/notas-para-aprovar.ts";
// pacote 1, S6 (24/11/2026): o turno que leu texto de fora (conversa, e-mail, fornecedor) e depois grava cadastro, contato,
// preço ou memória.
import { leuTextoDeFora, LEITURAS_DE_TEXTO_DE_FORA, LINHA_DO_SIM_DEPOIS_DE_TEXTO_DE_FORA, riscoDepoisDeTextoDeFora } from "./texto-de-fora.ts";
// Confirmação pela origem (decisão do dono, 08/12/2026: "se eu estou pedindo, eu já aprovei"; "pode tirar de tudo"): o
// pedido do dono, dos canais dele, executa direto; depois de ler texto de fora, cartão só com o "sim". Chave para religar
// o PIN: app_settings.ai_confirmacao_pela_origem (ver confirmacao-pela-origem.ts).
import {
  comQuerVerAntes, decisaoPelaOrigem, descricaoParaOModelo, linhaDoRiscoAltoSemPin, linhaDoSimDoDono, motivoDoCartaoSemPin,
  registrarExecucaoSemConfirmacao, riscoDoCartaoSemPin,
} from "./confirmacao-pela-origem.ts";
import { resolverCobrancasDoLote } from "./tools/flow-macros.ts";
import { comFusoDeBrasilia, FUSO_DE_BRASILIA } from "./fuso.ts";

export interface Proposal {
  pending_action_id: string;
  title: string;
  summary_markdown: string;
  risk_level: "medium" | "high";
}

export interface OptionItem {
  label: string;
  value: string;
}

export interface OptionsData {
  question: string;
  options: OptionItem[];
}

export interface ToolEvent {
  name: string;
  args: unknown;
  result: unknown;
  /** true = a ferramenta RODOU agora (não virou pendência, não foi recusada antes) — aprovação em lote, 29/10/2026. */
  executou?: boolean;
  /** A ferramenta que rodou de fato: na ferramenta_extra, a que ela chamou. */
  ferramenta?: string;
  /** Em qual ida ao modelo a chamada veio (0 = a primeira). Chamadas da mesma resposta do modelo têm a mesma rodada. */
  rodada?: number;
}

/**
 * Um fluxo do sistema já falou com o dono no WhatsApp neste turno (11/10/2026: o fluxo de
 * comprovantes mandou a pergunta do CMP que completar_comprovante completou). O turno termina e o
 * assistente não manda mensagem: a do fluxo é a resposta.
 */
export interface FluxoQueFalou {
  codigo: string;
}

export interface AgentTurnResult {
  message: { role: "assistant"; content: string };
  toolEvents: ToolEvent[];
  proposal?: Proposal;
  options?: OptionsData;
  fluxo?: FluxoQueFalou;
  /** Histórico completo atualizado (formato nativo Anthropic, sem o system). */
  messages: ClaudeMessage[];
  /** Uma entrada de usage por chamada à API feita neste turno. */
  usage: ClaudeUsage[];
  error?: string;
  errorStatus?: number;
}

export interface RunAgentLoopParams {
  system: ClaudeTextBlock[];
  messages: ClaudeMessage[];
  tools?: ToolDef[];
  toolCtx: ToolCtx;
  /** Sessão (ai_operator_sessions) — usada pra registrar pending_actions e audit. */
  sessionId: string;
  model?: string;
  maxIterations?: number;
  /** Teto de tempo do turno em ms. Protege contra o limite de parede da Edge Function
   * (~150s): estourar devolve 546 e joga fora TODO o trabalho já pago. Padrão 100s. */
  timeBudgetMs?: number;
  /** Guardado no payload de auditoria — o loop em si é agnóstico de canal. */
  channel?: "panel" | "whatsapp" | "system";
  /** Esforço de raciocínio do modelo agente. Painel e WhatsApp usam o MESMO cérebro
   * (este runAgentLoop), mas podem pedir esforços diferentes: painel faz trabalho
   * complexo de ERP (montar orçamento com vários itens) e tolera mais latência →
   * "medium"; WhatsApp é conversa rápida → "low". Padrão "low" se omitido. */
  effort?: "low" | "medium" | "high";
}

type AutoDisambigConfig = {
  question: (query: string, total: number) => string;
  label: (item: any) => string;
  value: (item: any) => string;
};

// Desambiguação automática HARDCODED (só estas 4 tools) — porte fiel do comportamento
// original: quando a busca volta >1 resultado, o LOOP monta as opções direto, sem
// depender do modelo decidir chamar present_options.
const AUTO_DISAMBIG: Record<string, AutoDisambigConfig> = {
  search_clients: {
    question: (q, n) => (n > 5 ? `Encontrei ${n} clientes para "${q}". Escolha ou refine:` : `Qual cliente chamado "${q}"?`),
    label: (c) => {
      const parts = [c.name];
      const contact = c.whatsapp || c.phone || c.email || c.cpf_cnpj || c.city;
      if (contact) parts.push(contact);
      return parts.join(" — ");
    },
    value: (c) => c.id,
  },
  // Sem unidade escolhida, o termo geral; cada opção com o tipo ("Motorhome Iveco Daily") — decisão 9, 21/10/2026.
  search_vessels: {
    question: (q, n) => (n > 5 ? `Encontrei ${n} ${TERMO_GERAL_PLURAL.toLowerCase()} para "${q}". Escolha ou refine:` : `Qual ${TERMO_GERAL.toLowerCase()} chamado "${q}"?`),
    label: (v) => [v.name || v.asset_type ? nomeDaUnidade(v) : null, v.model, v.year].filter(Boolean).join(" · "),
    value: (v) => v.id,
  },
  search_products: {
    question: (q, n) => (n > 5 ? `Encontrei ${n} produtos para "${q}". Escolha ou refine:` : `Qual produto para "${q}"?`),
    label: (p) => `${p.name}${p.sale_price ? ` — R$ ${Number(p.sale_price).toFixed(2)}` : ""}`,
    value: (p) => p.id,
  },
  // list_service_orders foi REMOVIDO daqui de propósito: é uma tool de LISTAGEM, não de
  // escolha. Forçar "qual ordem de serviço?" quebrava pedidos legítimos de consulta
  // ("pesquise os preços já usados nas OS anteriores") — o usuário não queria escolher uma.
  // Quando realmente for preciso escolher, o modelo chama present_options.
};

export function humanizeToolName(name: string): string {
  return name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}


// Rótulos em pt-BR para as ações que passam por aprovação — mesmo mapeamento usado no
// sino de aprovações do painel (src/components/ai/PendingActionsBell.tsx), pra o título
// ficar igual nos dois canais. Ferramenta gated nova sem entrada aqui cai no fallback
// (nome técnico humanizado) em vez de quebrar.
const TOOL_LABELS_PT: Record<string, string> = {
  register_payment: "Registrar pagamento",
  register_deposit_and_convert: "Registrar sinal e converter em OS",
  receive_purchase_order: "Receber ordem de compra",
  cancel_service_order: "Cancelar OS",
  reopen_service_order: "Reabrir OS",
  send_whatsapp_message: "Enviar WhatsApp a cliente",
  send_collection_reminder: "Enviar lembrete de cobrança",
  enviar_lembrete_de_vencimento: "Lembrete antes do vencimento (WhatsApp)",
  enviar_lembrete_de_promessa: "Lembrete da promessa de pagamento (WhatsApp)",
  enviar_lembrete_do_sinal: "Lembrete do sinal do orçamento (WhatsApp)",
  ligar_regua_de_cobranca: "Ligar a régua de cobrança (WhatsApp)",
  parar_regua_de_cobranca: "Parar a régua de cobrança",
  // Desde 26/09/2026 o padrão é o PDF anexado; o formato vai no resumo da confirmação.
  send_service_order_link: "Enviar orçamento/OS ao cliente (WhatsApp)",
  schedule_whatsapp_message: "Agendar WhatsApp a cliente",
  followup_send_touch: "Enviar toque de acompanhamento (IA acompanha)",
  criar_missao_acompanhamento: "Deixar a IA acompanhar",
  cancelar_missao_acompanhamento: "Encerrar acompanhamento da IA",
  update_service_order_notes: "Editar observações do orçamento/OS",
  update_payable: "Corrigir conta a pagar",
  update_receivable: "Corrigir conta a receber",
  desfazer_aprovacao_de_lancamento: "Desfazer aprovação de lançamento",
  cancelar_lancamento: "Cancelar lançamento",
  casar_lancamento_com_extrato: "Casar lançamento com o extrato",
  cadastrar_contraparte_do_extrato: "Cadastrar a partir do extrato",
  fechar_mes: "Fechar o mês",
  lancar_no_caixa: "Lançar no Caixa (dinheiro)",
  ajustar_saldo_do_caixa: "Acertar o Caixa pela contagem",
  registrar_diaria: "Registrar diária",
  cadastrar_freelancer: "Cadastrar freelancer",
  saida_da_equipe: "Saída da equipe (freelancer)",
  registrar_servico_prestador: "Registrar serviço do prestador",
  // Conexão remota dos equipamentos (04/12/2026)
  pedir_acao_ao_equipamento: "Mandar ação ao equipamento (Pi)",
  // A Folha de comissão do técnico pelo assistente (04/12/2026)
  lancar_comissao_servico: "Lançar comissão de um serviço",
  enviar_folha_comissao: "Mandar folha ou resumo de comissão",
  // A via do técnico pelo WhatsApp (13/11/2026)
  enviar_via_do_tecnico: "Mandar a via do técnico à equipe",
  definir_responsavel_do_servico: "Marcar quem faz cada serviço da OS",
  registrar_pagamento_freelancer: "Pagamento a freelancer",
  fechar_acerto_freelancer: "Fechar acerto de diárias",
  reabrir_acerto_freelancer: "Reabrir acerto de diárias",
  enviar_acerto_ao_freelancer: "Mandar recibo ao freelancer",
  anotar_transacao_do_banco: "Anotar transação que o banco vai trazer",
  configurar_lancamento_automatico: "Ligar/desligar o lançar sozinho",
  // As que pedem confirmação quando chegam pela rede de segurança (perfil-operacao.ts,
  // SO_PELA_REDE): sem rótulo, o dono aprovava um nome técnico em inglês às cegas.
  review_entity_note: "Aprovar ou rejeitar anotação da memória",
  revisar_notas: "Aprovar/recusar notas da memória", // item 9 (17/12/2026)
  convert_external_quote_to_so: "Converter orçamento externo em OS",
  remove_service_order_step: "Remover passo do roteiro",
  reopen_service_order_step: "Reabrir passo do roteiro",
  reorder_service_order_step: "Reordenar passos do roteiro",
  review_ai_step: "Revisar passo sugerido pela IA",
  remove_service_order_expense: "Remover gasto da OS",
  create_composed_product: "Criar produto composto/kit",
  criar_categoria_de_despesa: "Criar categoria de despesa",
  // operacional (07/10/2026)
  update_service_order_via: "Lançar a via do técnico",
  accept_agenda_suggestions: "Aceitar sugestão da agenda",
  dismiss_agenda_suggestions: "Descartar sugestão da agenda",
  update_task: "Alterar tarefa da agenda",
  // fiscal e compras (07/10/2026)
  send_fiscal_pdf_to_client: "Enviar nota fiscal ao cliente (WhatsApp)",
  delete_purchase_order: "Excluir ordem de compra",
  // 15/10/2026: as que pedem confirmação e ainda caíam no nome técnico. Em produção desde 15/09
  // saíram "Duplicate Service Order", "Create Purchase Order" e "Cadastrar Favorecido" — o teste
  // agent-titulos_test.ts cobra título em português de toda tool que pede confirmação.
  adjust_inventory: "Ajustar estoque",
  ajustar_lancamento_ao_valor_do_banco: "Ajustar lançamento ao valor do banco",
  analisar_extrato_e_propor_lancamentos: "Analisar o extrato e propor lançamentos",
  aplicar_pix_em_contas: "Aplicar Pix em contas a receber",
  apply_service_material_kit: "Lançar o kit de materiais na OS",
  approve_quote_full: "Aprovar orçamento com sinal pago",
  aprovar_propostas_de_lancamento: "Aprovar propostas de lançamento",
  cadastrar_favorecido: "Cadastrar favorecido",
  conciliar_transacao: "Conciliar transação do extrato",
  create_purchase_order: "Criar ordem de compra",
  criar_regra_financeira: "Criar regra financeira",
  delete_task: "Excluir tarefa",
  desfazer_aplicacao_de_pix: "Desfazer aplicação de Pix",
  desfazer_propostas_ignoradas: "Voltar propostas ignoradas para a fila",
  dividir_pagamento_freelancer: "Dividir pagamento a freelancer",
  duplicate_service_order: "Duplicar orçamento/OS",
  emit_fiscal_note: "Emitir NF-e",
  emit_fiscal_service_note: "Emitir NFS-e",
  enviar_resposta_email: "Enviar resposta de e-mail",
  link_whatsapp_lead_to_client: "Ligar conversa do WhatsApp a cliente",
  mudar_situacao_da_regra: "Mudar situação da regra financeira",
  remove_service_order_hours: "Remover horas da OS",
  schedule_status_post: "Agendar status do WhatsApp",
  send_bulk_collection_reminders: "Enviar lembretes de cobrança em lote",
  send_supplier_quote_request: "Enviar pedido de cotação a fornecedores",
  set_tool_autonomy: "Mudar a autonomia do assistente",
  silenciar_remetente_email: "Silenciar remetente de e-mail",
  // agrupar orçamentos (15/10/2026): paridade com o Agrupar/Desagrupar da tela.
  agrupar_orcamentos: "Agrupar orçamentos em um só",
  desagrupar_orcamento: "Desagrupar orçamento",
  listar_orcamentos_para_agrupar: "Listar orçamentos para agrupar",
  // Agenda de Produção, Fase 2 (24/10/2026, P6): rodam direto pela rede (só deixam rascunho ou simulam), mas o título
  // aparece na auditoria e em qualquer cartão que um dia as pegue (spec-fase2.md §12.1).
  agenda_propor: "Montar a agenda",
  agenda_aplicar: "Publicar na agenda",
  agenda_desfazer: "Desfazer na agenda",
  os_registrar_andamento: "Andamento da OS",
  // "Marca o Lenine pra quinta" (o prompt manda o dono a schedule_service_order): fora do perfil enxuto do admin, pela
  // rede vira cartão de "sim" — sem esta linha o título saía "Schedule Service Order".
  schedule_service_order: "Agendar OS",
  // 27/10/2026: paridade com o "Converter sem sinal" da tela.
  converter_sem_sinal: "Converter orçamento em OS sem sinal",
  // agrupar OS (28/10/2026): paridade com o Agrupar OS/Desagrupar da tela.
  agrupar_os: "Agrupar OS em uma só",
  desagrupar_os: "Desagrupar OS",
  listar_os_para_agrupar: "Listar OS para agrupar",
  // cobrar juntas (28/10/2026): o saldo de várias OS executadas do mesmo cliente numa mensagem só.
  // 25/11/2026: a mesma tool cobra o cliente inteiro (uma conta só, conta sem OS) — "OS juntas" deixava o cartão errado.
  cobrar_juntas: "Cobrar o cliente (WhatsApp)",
  // histórico de documentos (16/11/2026): paridade com a linha do tempo da tela (consultar roda direto; restaurar pede o "sim").
  consultar_historico_documento: "Ver o histórico do documento",
  restaurar_documento: "Restaurar orçamento/OS (desfazer ou voltar versão)",
  // item cancelado, F5 (04/12/2026): a pedido do cliente, fica riscado; reativar no mesmo verbo.
  cancelar_item_do_orcamento: "Cancelar ou reativar item do orçamento/OS",
};
// financeiro (07/10/2026): anotação de Pix, estorno, cobrança formal e favorecido.
Object.assign(TOOL_LABELS_PT, TITULOS_DO_FINANCEIRO);
// planos de manutenção (07/10/2026): planos e lembrete de revisão ao cliente.
Object.assign(TOOL_LABELS_PT, TITULOS_DOS_PLANOS);
// aprovação em lote (29/10/2026): o que a rede do admin enxuto transforma em cartão e o que roda direto (aparece no
// "Conferido pelo sistema" quando falha). O título já escrito acima vence.
for (const [nome, titulo] of Object.entries({ ...TITULOS_DAS_ACOES_DIRETAS, ...TITULOS_DA_REDE_DO_ADMIN })) TOOL_LABELS_PT[nome] ??= titulo;

function humanizeToolNamePt(name: string): string {
  return TOOL_LABELS_PT[name] || humanizeToolName(name);
}

/** O título do cartão de confirmação de uma ação (o mesmo da pendência gravada). */
export const tituloDaAcao = humanizeToolNamePt;

/**
 * O título gravado na pendência: o da ferramenta (ToolDef.tituloDaPendencia) quando depende dos argumentos — "Cancelar
 * item…" e "Reativar item…" (item cancelado, F5) —, senão o de TOOL_LABELS_PT. Gancho que falha ou volta vazio = o de sempre.
 */
export function tituloDaPendencia(toolDef: Pick<ToolDef, "tituloDaPendencia"> | undefined, nome: string, args: Record<string, unknown>): string {
  try {
    const t = toolDef?.tituloDaPendencia?.(args);
    if (typeof t === "string" && t.trim()) return t.trim();
  } catch { /* o título de sempre */ }
  return humanizeToolNamePt(nome);
}

// Nomes técnicos de parâmetro -> rótulo pt-BR. Cobre os campos usados pelas tools gated
// (financial.ts, purchasing.ts, service-orders.ts, whatsapp.ts).
const FIELD_LABELS_PT: Record<string, string> = {
  // converter_sem_sinal (18/11/2026): o serviço que já foi feito nasce concluído
  ja_concluida: "Serviço já feito",
  concluida_em: "Feito em",
  receivable_id: "Recebível",
  // a promessa de pagamento do lembrete da promessa (01/12/2026)
  contato_id: "Promessa",
  cobrado_a_mao_em: "Cobrado à mão em",
  ritmo: "Ritmo",
  payable_id: "Conta a pagar",
  service_order_id: "OS/Orçamento",
  po_id: "Pedido de compra",
  client_id: "Cliente",
  amount: "Valor",
  payment_date: "Data do pagamento",
  payment_method: "Forma de pagamento",
  installments: "Parcelas",
  card_fee_percent: "Taxa de cartão (%)",
  notes: "Observações",
  reason: "Motivo",
  to_phone: "Telefone",
  message: "Mensagem",
  custom_message: "Mensagem personalizada",
  scheduled_at: "Agendado para",
  recurrence_type: "Recorrência",
  collection_id: "Cobrança",
  due_days: "Prazo (dias)",
  // Correção de lançamento (update_payable/update_receivable e lancamentos.ts)
  supplier_id: "Fornecedor",
  payee_id: "Favorecido",
  linked_service_order_id: "OS",
  expense_category: "Categoria",
  category: "Categoria",
  description: "Descrição",
  issue_date: "Data",
  due_date: "Vencimento",
  cost_center_id: "Centro de custo",
  limpar: "Deixar vazio",
  motivo: "Motivo",
  bank_transaction_id: "Linha do extrato",
  proposta_id: "Linha do Extrato",
  tipo_de_favorecido: "Tipo de favorecido",
  vinculos: "Casar com",
  mes: "Mês",
  ano: "Ano",
  ligado: "Ligado",
  conta: "Conta",
  sentido: "Tipo",
  valor: "Valor",
  descricao: "O que foi",
  quem: "Quem",
  os: "OS",
  pago_por: "Pago por",
  socio: "Sócio",
  saldo_contado: "Saldo contado",
  documento: "Documento",
};
// aprovação em lote (29/10/2026): os campos das ações que podem virar cartão (rotulos.ts). O rótulo acima vence.
for (const [campo, rotulo] of Object.entries(ROTULOS_DOS_CAMPOS)) FIELD_LABELS_PT[campo] ??= rotulo;

const DATE_FIELDS = new Set(["payment_date", "scheduled_at", "issue_date", "due_date"]);
/** Dos campos de data, os que guardam um INSTANTE (timestamptz). Os outros são colunas de data: guardam só o dia. */
const CAMPOS_DE_INSTANTE = new Set(["scheduled_at"]);
const fmtBRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A data que o dono confere no cartão, "dd/mm/aaaa" (C3-b, 24/11/2026). Saía por `new Date(v).toLocaleDateString("pt-BR")`,
 * sem fuso, e a função roda em UTC: um agendamento para 22:00 de Brasília aparecia com o dia seguinte.
 *
 *  · data pura ("2026-11-25")           → o dia escrito, pelo próprio texto (sem new Date);
 *  · coluna de data que veio com hora   → o dia escrito: o banco guarda o dia e ignora hora e fuso (register_payment
 *                                         faz split("T")[0]). Converter para Brasília mostraria a véspera de
 *                                         "2026-11-25T00:00:00Z", que é gravado como 25/11;
 *  · instante (scheduled_at) com hora   → o dia em Brasília; hora sem fuso é de Brasília (a leitura de comFusoDeBrasilia);
 *  · o que não é data ISO ("dia 10")    → null: o cartão mostra como foi escrito. (O new Date lia "dia 10" como 01/10/2001.)
 */
function diaNoCartao(key: string, v: string): string | null {
  const s = v.trim();
  const escrito = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(s);
  if (!escrito) return null;
  if (s.length === 10 || !CAMPOS_DE_INSTANTE.has(key)) return `${escrito[3]}/${escrito[2]}/${escrito[1]}`;
  const d = new Date(String(comFusoDeBrasilia(s)));
  return isNaN(d.getTime()) ? null : d.toLocaleDateString("pt-BR", { timeZone: FUSO_DE_BRASILIA });
}

/** O rótulo do campo no resumo genérico (o mesmo que o teste agent-titulos_test.ts cobra). */
export function rotuloDoCampo(key: string): string {
  return FIELD_LABELS_PT[key] || humanizeToolName(key);
}

/** O campo tem rótulo escrito em português (e não o nome técnico humanizado)? */
export function campoTemRotulo(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIELD_LABELS_PT, key);
}

export function formatFieldValue(key: string, v: unknown): string {
  if (v === null || v === undefined) return "—";
  // 29/10/2026: "true"/"false" e "unit" chegavam crus ao cartão; dinheiro além de amount saía sem R$ ("1135").
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (CAMPOS_EM_REAIS.has(key) && typeof v === "number") return fmtBRL.format(v);
  if (CAMPOS_EM_PORCENTO.has(key) && typeof v === "number") return `${v}%`;
  const doValor = typeof v === "string" ? ROTULOS_DOS_VALORES[key]?.[v] : undefined;
  if (doValor) return doValor;
  if (DATE_FIELDS.has(key) && typeof v === "string") {
    const dia = diaNoCartao(key, v);
    if (dia) return dia;
  }
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Troca um UUID cru pelo identificador que a pessoa reconhece (nº da OS, descrição da
 * cobrança etc.) — best-effort: qualquer falha de consulta mantém o UUID como fallback. */
async function resolveIdLabel(admin: any, key: string, id: string): Promise<string> {
  try {
    if (key === "receivable_id" || key === "payable_id") {
      const table = key === "receivable_id" ? "receivables" : "payables";
      const { data } = await admin.from(table).select("description").eq("id", id).maybeSingle();
      if (data?.description) return data.description;
    } else if (key === "service_order_id") {
      const { data } = await admin.from("service_orders").select("service_order_number").eq("id", id).maybeSingle();
      if (data?.service_order_number) return data.service_order_number;
    } else if (key === "po_id") {
      const { data } = await admin.from("purchase_orders").select("po_number").eq("id", id).maybeSingle();
      if (data?.po_number) return data.po_number;
    } else if (key === "client_id") {
      const { data } = await admin.from("clients").select("name").eq("id", id).maybeSingle();
      if (data?.name) return data.name;
      // A IA às vezes passa o id de um app_user (a própria pessoa) como client_id —
      // resolve o nome mesmo assim, pra nunca mostrar UUID cru pro usuário.
      const { data: u } = await admin.from("app_users").select("full_name").eq("id", id).maybeSingle();
      if (u?.full_name) return u.full_name;
    } else if (key === "collection_id") {
      const { data } = await admin.from("collections").select("description").eq("id", id).maybeSingle();
      if (data?.description) return data.description;
    } else if (key === "supplier_id") {
      const { data } = await admin.from("suppliers").select("name").eq("id", id).maybeSingle();
      if (data?.name) return data.name;
    } else if (key === "payee_id") {
      const { data } = await admin.from("payees").select("name").eq("id", id).maybeSingle();
      if (data?.name) return data.name;
    } else if (key === "linked_service_order_id") {
      const { data } = await admin.from("service_orders").select("service_order_number").eq("id", id).maybeSingle();
      if (data?.service_order_number) return data.service_order_number;
    } else if (key === "cost_center_id") {
      const { data } = await admin.from("cost_centers").select("name").eq("id", id).maybeSingle();
      if (data?.name) return data.name;
    } else if (key === "product_id" || key === "service_id" || key === "vessel_id" || key === "cliente_id") {
      // aprovação em lote (29/10/2026): os ids que mais aparecem nos cartões que chegam pela rede do admin.
      const tabela = { product_id: "products", service_id: "services", vessel_id: "vessels", cliente_id: "clients" }[key];
      const { data } = await admin.from(tabela).select("name").eq("id", id).maybeSingle();
      if (data?.name) return data.name;
    } else if (key === "technician_user_id" || key === "assignee_user_id") {
      const { data } = await admin.from("app_users").select("full_name").eq("id", id).maybeSingle();
      if (data?.full_name) return data.full_name;
    } else if (key === "proposta_id") {
      const { data } = await admin.from("finance_review_queue").select("title, suggested_amount").eq("id", id).maybeSingle();
      if (data?.title) return `${data.title} · ${fmtBRL.format(Number(data.suggested_amount) || 0)}`;
    } else if (key === "bank_transaction_id") {
      // A linha do extrato como o dono a reconhece: data, quem e quanto.
      const { data } = await admin.from("bank_transactions")
        .select("transaction_date, counterparty_name, description, amount").eq("id", id).maybeSingle();
      if (data) {
        const quando = String(data.transaction_date ?? "").split("-").reverse().join("/");
        return `${quando} · ${data.counterparty_name || data.description || "sem descrição"} · ${fmtBRL.format(Number(data.amount) || 0)}`;
      }
    }
  } catch {
    // best-effort — cai no UUID original
  }
  return id;
}

/**
 * Resumo da ação pendente mostrado ao usuário (painel e WhatsApp) — mesmo texto nos dois
 * canais. Usa asterisco simples (padrão WhatsApp; o painel exibe este campo como texto
 * puro, então não há perda de negrito lá). Não expõe a descrição técnica da tool (escrita
 * para o modelo, não para o usuário) nem UUIDs crus quando dá pra resolver o nome real.
 */
/**
 * Ferramentas cujo resumo já RESOLVE o pedido (cadastro, categoria, OS): quando ele não resolve, o
 * resumo é uma linha "⚠️ …" — e isso é uma recusa, não algo a aprovar. Até 06/10/2026 virava
 * pendência mesmo assim, e o modelo dizia "preparei, falta a sua confirmação" (Pix da Eliane).
 */
const RESUMO_QUE_RESOLVE = new Set(["lancar_no_caixa", "anotar_transacao_do_banco"]);
// financeiro (07/10/2026): o alvo que não foi achado (ou foi achado mais de um) é recusa, não pendência.
for (const nome of RESUMO_QUE_RESOLVE_DO_FINANCEIRO) RESUMO_QUE_RESOLVE.add(nome);
// fiscal e compras (07/10/2026): nota que não serve (cancelada, sem PDF, duas na OS), OC que não
// recebe ou não se exclui — o resumo já diz por quê, numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("send_fiscal_pdf_to_client");
RESUMO_QUE_RESOLVE.add("receive_purchase_order");
RESUMO_QUE_RESOLVE.add("delete_purchase_order");
// planos de manutenção (07/10/2026): lembrete que não dá para montar (opt-out, sem telefone, os 3
// toques já foram) é recusa — o resumo diz por quê numa linha "⚠️".
RESUMO_QUE_RESOLVE.add("send_maintenance_reminder_now");
// agrupar orçamentos (15/10/2026): reprovado (vira a PERGUNTA ao dono), inelegível, já agrupado, já virou
// OS, outro cliente/embarcação — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("agrupar_orcamentos");
RESUMO_QUE_RESOLVE.add("desagrupar_orcamento");
// agrupar OS (28/10/2026): já começou a ser executada, nota, fatura, comissão lançada, ainda é orçamento, outro
// cliente/embarcação, já agrupada — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("agrupar_os");
RESUMO_QUE_RESOLVE.add("desagrupar_os");
// cobrar juntas (28/10/2026): cadastro genérico, OS que não começou, outro cliente, sem saldo, Pix esperando no Extrato,
// opt-out, piso — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("cobrar_juntas");
// lembrete individual de cobrança (25/11/2026): cobrança ou conta paga/cancelada, piso, entrada esperando no Extrato, opt-out,
// cadastro genérico sem contato próprio, sem telefone — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("send_collection_reminder");
// lote de lembretes (25/11/2026): nenhum sairia, leitura que falha — o resumo diz por quê numa linha "⚠️": recusa, não pendência.
RESUMO_QUE_RESOLVE.add("send_bulk_collection_reminders");
// lembrete antes do vencimento (26/11/2026): conta paga, vencida, sinal, piso, entrada esperando, opt-out, sem telefone — "⚠️": recusa.
RESUMO_QUE_RESOLVE.add("enviar_lembrete_de_vencimento");
// lembrete da promessa (01/12/2026): promessa de outro dia ou substituída, cobrança paga, sem vencido, entrada esperando,
// piso, opt-out, sem telefone — "⚠️": recusa.
RESUMO_QUE_RESOLVE.add("enviar_lembrete_de_promessa");
// lembrete do sinal (01/12/2026): não aguarda sinal, sinal pago, menos de 2 dias úteis, entrada esperando, sem Pix — "⚠️": recusa.
RESUMO_QUE_RESOLVE.add("enviar_lembrete_do_sinal");
// régua de cobrança (02/12/2026): sem vencido, régua já ligada, Extrato, passos que já passaram — "⚠️": recusa.
RESUMO_QUE_RESOLVE.add("ligar_regua_de_cobranca");
// "Sim, é do X" (leva 8, revisão de 23/10/2026): entrada confirmada sem cliente sugerido, cliente fora do cadastro ou
// leitura que falha — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("aprovar_propostas_de_lancamento");
// custo do anexo do fornecedor (17/12/2026): proposta decidida, item sem produto ou sem preço, despesa sem OS — "⚠️": recusa.
RESUMO_QUE_RESOLVE.add("aprovar_proposta_de_custo");
// aprovação em lote (29/10/2026): serviço com o nome de um que já está no catálogo — o resumo diz desde quando, numa linha
// "⚠️": é recusa, não pendência (o dono aprovaria um segundo "Realocação do banco de baterias").
RESUMO_QUE_RESOLVE.add("create_service");
// Retorno F2 (P9): sem cartão, sem o caso ou com o canal bloqueado, recusa em vez de pedir o "sim".
RESUMO_QUE_RESOLVE.add("retorno_responder_caso");
// Retorno F3 (P8): linha a linha, em código; recusa numa linha só, e a pendência não nasce.
RESUMO_QUE_RESOLVE.add("retorno_orcar_caso");
RESUMO_QUE_RESOLVE.add("retorno_cadastrar_unidade");
RESUMO_QUE_RESOLVE.add("create_quote_from_items");
// A via do técnico (13/11/2026): OS que não existe, ninguém com telefone ou serviço/pessoa que não casa = recusa numa linha.
RESUMO_QUE_RESOLVE.add("enviar_via_do_tecnico");
RESUMO_QUE_RESOLVE.add("definir_responsavel_do_servico");
// Histórico de documentos (16/11/2026): a simulação da restauração falhou (documento fechado, mudou, versão que não existe,
// total abaixo do pago) ou nada mudaria — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("restaurar_documento");
// Item cancelado, F5 (04/12/2026): a simulação recusou (documento fechado, comissão lançada, abaixo do já pago, interruptor
// desligado) — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("cancelar_item_do_orcamento");
// Pacote 1, S3 (24/11/2026): resposta de cotação sem preço, item sem linha no orçamento, OS fechada, cliente que não
// existe, telefone que veio vazio ou leitura que falha — o resumo diz por quê numa linha "⚠️": é recusa, não pendência.
RESUMO_QUE_RESOLVE.add("apply_quote_price");
RESUMO_QUE_RESOLVE.add("update_client");
// Pacote 1, S1 (24/11/2026): mensagem livre e agendamento com client_id cujo destino não fecha (veio também um número
// e ele é outro, cliente sem número no cadastro, cliente que não existe, cadastro que não deu para ler) — o resumo diz por
// quê numa linha "⚠️": é recusa, não pendência. O dono nunca aprova um número e a mensagem vai a outro.
RESUMO_QUE_RESOLVE.add("send_whatsapp_message");
RESUMO_QUE_RESOLVE.add("schedule_whatsapp_message");
// Pedido de cotação (04/12/2026): cotação que não existe, fechada, sem item, sem fornecedor com WhatsApp ou leitura que
// falha — recusa numa linha, e a pendência não nasce (o dono nunca aprova um cartão sem o texto que sai).
RESUMO_QUE_RESOLVE.add("send_supplier_quote_request");

export function resumoQueRecusa(toolName: string, resumo: string): { error: string; nada_registrado: true } | null {
  const t = resumo.trim();
  if (!RESUMO_QUE_RESOLVE.has(toolName) || !t.startsWith("⚠️") || t.includes("\n")) return null;
  return { error: t.replace(/^⚠️\s*/, ""), nada_registrado: true };
}

/**
 * `quem` (comprovantes, revisão de 11/10/2026): quem pede o "sim" — a trava contra o dobro do
 * resumirPedido confere com ELE (o financeiro não vê o CMP do dono; sem usuário, não confere).
 */
export async function buildPendingSummary(
  admin: any,
  toolName: string,
  args: Record<string, unknown>,
  quem: Partial<Pick<ToolCtx, "userId" | "userRole" | "settings" | "sessaoAmarrada" | "casoAmarrado">> & {
    /** Retorno F3 (rr-f3-2b): o retrato que a pendência vai gravar; o ditado mostra o ORÇ que o áudio já criou. */
    retrato?: Record<string, unknown> | null;
    /** Confirmação pela origem (seguimento de 081e31dd): o pedido é do dono com a chave ligada; o texto não fala de PIN. */
    semPin?: boolean;
  } = {},
): Promise<string> {
  // "Sim, é do X" (leva 8, revisão de 23/10/2026): com cliente_confirmado, o cartão mostra cada proposta (título, data,
  // valor) e, nas confirmadas, "cliente: <nome> (<motivo>)" — nunca uuid. Os outros argumentos (vínculo, categoria, OS…)
  // seguem no formato de sempre, abaixo. Id sem sugestão ou leitura que falha: uma linha "⚠️" (recusa). Sem
  // cliente_confirmado, o resumo genérico de sempre.
  // custo do anexo do fornecedor (17/12/2026): os produtos pelo nome do CADASTRO, o custo de antes e o de depois e a despesa
  // na OS; nunca a descrição do documento do fornecedor. Problema: uma linha "⚠️" (recusa).
  if (toolName === "aprovar_proposta_de_custo") return await resumirAprovacaoDeCusto(admin, args);
  if (toolName === "aprovar_propostas_de_lancamento") {
    let r: string | null;
    try {
      r = await resumirClienteConfirmado(admin, args);
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s+/g, " ").trim();
      r = `⚠️ Não consegui conferir o cliente das entradas agora (${motivo}). Nada foi registrado; tente de novo.`;
    }
    if (r !== null) {
      if (r.trim().startsWith("⚠️")) return r;
      const { ids: _ids, cliente_confirmado: _confirmados, ...resto } = args ?? {};
      return [r, ...await linhasDosArgumentos(admin, resto)].join("\n");
    }
  }
  // financeiro (07/10/2026): anotação de Pix, estorno, cobrança e favorecido — o "sim" é sobre o
  // alvo resolvido (qual anotação, qual pagamento, qual cobrança, qual favorecido) e o antes/depois.
  if (toolName in TITULOS_DO_FINANCEIRO) {
    try {
      // quem pede: guardar_pagador_do_cliente diz se fica confirmado (administrador) ou proposto (leva 8).
      const r = await resumirDoFinanceiro(admin, toolName, args, quem);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Cadastro de serviço (aprovação em lote, 29/10/2026): nome, cobrança e preço em português; nome que já está no
  // catálogo vira recusa. Leitura que falha também recusa — o genérico pediria um "sim" sem saber se já existe.
  if (toolName === "create_service") {
    try {
      return await resumirServicoNovo(admin, args);
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir o catálogo de serviços agora (${motivo}). Nada foi registrado; tente de novo.`;
    }
  }
  // Preço cotado (pacote 1, S3, 24/11/2026): o "sim" é sobre o fornecedor, o item, o orçamento e o custo e a venda de
  // antes e de depois. O que a execução recusaria e a leitura que falha viram uma linha "⚠️" (o resumo nunca lança).
  if (toolName === "apply_quote_price") return await resumirAplicacaoDoPreco(admin, args);
  // Contato do cliente (pacote 1, S3, 24/11/2026): telefone, WhatsApp e a marca de não receber mensagens, com o antes
  // e o depois. null = o pedido não mexe em contato (chegou aqui por outro motivo): o resumo genérico de sempre.
  if (toolName === "update_client") {
    let r: string | null;
    try {
      r = await resumirTrocaDeContato(admin, args, { cargo: quem.userRole, rotulo: rotuloDoCampo });
    } catch {
      r = FALHA_AO_CONFERIR_O_CLIENTE;
    }
    if (r !== null) return r;
  }
  // Nota global da memória (pacote 1, S4, 24/11/2026): a regra entra no texto de todo turno, então o "sim" é sobre o
  // texto INTEIRO dela, sem corte, e o assunto.
  if (toolName === "remember_note") return resumirNotaGlobal(args);
  // Notas para aprovar (item 9, 17/12/2026): o "sim" é sobre o texto de cada nota, lido do banco pelo número.
  if (toolName === "revisar_notas") return await resumirRevisaoDeNotas(admin, args);
  // Resposta a e-mail (08/10/2026): o "sim" é sobre o texto EXATO que vai sair, de qual caixa e
  // para quem — lido do rascunho guardado, não do que o modelo diz.
  if (toolName === "enviar_resposta_email") {
    try {
      const { data: r } = await admin.from("email_respostas")
        .select("para, assunto, texto, status, email_accounts(address)").eq("id", String(args.rascunho_id ?? "")).maybeSingle();
      if (r) {
        if (r.status !== "rascunho") return `⚠️ Esse rascunho já está ${r.status}.`;
        return [
          `Enviar resposta por e-mail`,
          `De: ${(r as any).email_accounts?.address ?? "?"}`,
          `Para: ${r.para}`,
          `Assunto: ${r.assunto}`,
          "",
          String(r.texto).slice(0, 1500),
        ].join("\n");
      }
    } catch { /* cai no resumo genérico */ }
  }
  // Dinheiro vivo e anotação: a confirmação mostra o pedido JÁ RESOLVIDO (categoria, quem,
  // Caixa ou bolso do sócio) — o "sim" tem de ser sobre o que vai acontecer de fato.
  if (toolName === "lancar_no_caixa" || toolName === "anotar_transacao_do_banco") {
    try {
      const r = await resumirPedido({ admin, ...quem } as unknown as ToolCtx, toolName, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Diária: o "sim" é sobre o dia resolvido — quem, que dia, inteiro/meio/falta, quanto, em qual
  // OS — e sobre o que já estava lançado (corrigir não é duplicar). O resumo mora em tools/diarias.ts.
  if (toolName === "registrar_diaria") {
    try {
      const r = await resumirDiaria({ admin } as unknown as ToolCtx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // A via do técnico (13/11/2026): o "sim" é sobre QUEM recebe (o final do telefone do cadastro, quantos serviços vão
  // no papel de cada um, os dias na agenda) e, na marcação, sobre cada linha e o responsável de antes.
  if (toolName === "enviar_via_do_tecnico" || toolName === "definir_responsavel_do_servico") {
    try {
      return toolName === "enviar_via_do_tecnico"
        ? await resumirEnvioDaVia(admin, args, quem.settings ?? {})
        : await resumirResponsaveis(admin, args);
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/s+/g, " ").trim();
      return `⚠️ Não consegui montar a lista agora (${motivo}). Nada foi mandado nem gravado; tente de novo.`;
    }
  }
  // Converter sem sinal (18/11/2026, OS-00129): o "sim" mostra o orçamento resolvido e a data dele; com sinal de serviço já
  // feito (nota técnica, diagnóstico, check-in/saída, dinheiro recebido, 14 dias ou mais), avisa ANTES — com ja_concluida a
  // OS nasce concluída e não entra na agenda. Leitura que falha cai no genérico (a execução confere tudo de novo).
  if (toolName === "converter_sem_sinal") {
    try {
      const r = await resumirConversaoSemSinal(admin, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Serviço do prestador (12/11/2026): o "sim" é sobre o que o banco VAI gravar — o valor de hoje, se já entra
  // na conta (o cliente já pagou a OS) e o que substitui.
  if (toolName === "registrar_servico_prestador") {
    try {
      const r = await resumirServico({ admin } as unknown as ToolCtx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Comissão por serviço (04/12/2026): o "sim" é a frase do banco simulando (valor de hoje, teto de 30%, se entra na
  // conta); o resumo ao técnico mostra o número inteiro e o TEXTO que vai (só OS, data, serviço e o valor dele).
  if (toolName === "lancar_comissao_servico" || toolName === "enviar_folha_comissao") {
    try {
      const ctx = { admin } as unknown as ToolCtx;
      const r = toolName === "lancar_comissao_servico" ? await resumirLancamentoDaComissao(ctx, args) : await resumirEnvioDaFolhaDeComissao(ctx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Freelancer novo: o "sim" é sobre o que a função do banco VAI fazer (ela simula sem gravar) —
  // cadastro novo ou o favorecido que já existe, a chave Pix entendida, a regra por CPF.
  if (toolName === "cadastrar_freelancer") {
    try {
      const r = await resumirCadastro({ admin } as unknown as ToolCtx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Saída da equipe (20/11/2026): o "sim" é a frase da função do banco SIMULANDO — o último dia, que depois dele
  // não entra dia, e o saldo de hoje (a receber ou adiantado), que fica na conta.
  if (toolName === "saida_da_equipe") {
    try {
      const r = await resumirSaida({ admin } as unknown as ToolCtx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Pagamento a freelancer: quem, quanto, como (Pix anotado, Caixa ou bolso do sócio) e o saldo
  // com ele antes e depois — o "sim" é sobre o dinheiro resolvido.
  if (toolName === "registrar_pagamento_freelancer") {
    try {
      const r = await resumirPagamento({ admin } as unknown as ToolCtx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Dividir o pagamento que veio do banco (resposta 4 do dono, 11/10/2026): qual pagamento e como fica —
  // Diárias X · Reembolso de despesas pagas pelo técnico Y (CMPs) — para o dono confirmar ou ajustar.
  if (toolName === "dividir_pagamento_freelancer") {
    try {
      // a conta corrente (qual pagamento veio do banco) é lida como na tool: pelo cliente da função, com quem
      // pede de autor — aqui o service-role faz as duas vezes (o resumo só lê)
      const r = await resumirDivisaoDoPagamento(
        { admin, sb: admin, userId: quem.userId ?? null, userRole: quem.userRole } as unknown as ToolCtx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Acerto de diárias: a função do banco simulando o fechamento (período, vales, a pagar); e o envio
  // ao freelancer diz para que número e o que acontece com a resposta dele.
  if (toolName === "fechar_acerto_freelancer" || toolName === "enviar_acerto_ao_freelancer") {
    try {
      const ctx = { admin } as unknown as ToolCtx;
      const r = toolName === "fechar_acerto_freelancer" ? await resumirAcerto(ctx, args) : await resumirEnvioAoFreelancer(ctx, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Envio ao cliente: o "sim <PIN>" tem de ser sobre QUEM recebe, em que número, qual
  // documento, quanto e em que formato (o padrão é o PDF com preço e PIX). O resumo mora ao
  // lado da tool (tools/whatsapp.ts), que lê o destino do mesmo cadastro.
  if (toolName === "send_service_order_link") {
    try {
      // Retorno F4 (P12.2): com destino parceiro, o destino só responde ao dono (quem pede o "sim")
      const r = await resumirEnvioAoCliente(admin, args, undefined, quem.userId ?? null);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Mensagem agendada (05/10/2026): para quem (cliente, conversa existente ou contato NOVO), o
  // número inteiro para conferir, o dia por extenso no horário de Brasília e a mensagem inteira.
  if (toolName === "schedule_whatsapp_message") {
    try {
      return await resumirAgendamento(admin, args);
    } catch { /* cai no resumo genérico */ }
  }
  // Mensagem/resposta (06/10/2026): para quem, o número inteiro, A ÚLTIMA MENSAGEM que a pessoa
  // mandou (o dono confere que a resposta casa com a pergunta) e a resposta inteira.
  if (toolName === "send_whatsapp_message") {
    try {
      return await resumirMensagem(admin, args);
    } catch { /* cai no resumo genérico */ }
  }
  // fiscal e compras (07/10/2026): o "sim" é sobre a nota, o cliente e o telefone inteiro do
  // cadastro; sobre o que chega de cada item da OC e o que acontece depois (estoque, conta a
  // pagar); e sobre qual OC some. Os resumos moram ao lado das tools.
  if (toolName === "send_fiscal_pdf_to_client") {
    try {
      return await resumirEnvioDaNota(admin, args);
    } catch { /* cai no resumo genérico */ }
  }
  if (toolName === "receive_purchase_order") {
    try {
      return await resumirRecebimento(admin, args);
    } catch { /* cai no resumo genérico */ }
  }
  // planos de manutenção (07/10/2026): o "sim" é sobre o TEXTO EXATO que vai ao cliente, o número
  // inteiro e qual lembrete do ciclo é (1º, 2º, último ou campanha).
  if (toolName === "enviar_lembrete_de_revisao" || toolName === "send_maintenance_reminder_now") {
    try {
      const r = await resumirLembreteDeRevisao(admin, toolName, args);
      if (r) return r;
    } catch { /* cai no resumo genérico */ }
  }
  // Retorno F2 (P9): o "sim" é sobre o destino, preso ao caso, e o texto exato.
  if (toolName === "retorno_responder_caso") {
    return await resumirRespostaDoCaso(admin, args, quem.userId ?? "");
  }
  // Retorno F3 (P8): o preço do ditado aparece linha a linha, no texto que não passa pelo modelo.
  // rr-f3-2b: o áudio já criou o ORÇ no retrato; o resumo mostra o número, e o PIN só manda o PDF.
  if (toolName === "retorno_orcar_caso") return await resumirPropostaDoCaso(admin, args, quem.userId ?? "", quem.retrato ?? null, quem.semPin === true);
  if (toolName === "retorno_cadastrar_unidade") return await resumirUnidadeDoCaso(admin, args, quem.userId ?? "");
  // Só a sessão amarrada tem o resumo linha a linha; sem a marca, segue o genérico de sempre.
  if (toolName === "create_quote_from_items" && quem.sessaoAmarrada === true) {
    return await resumirOrcamentoLivre(admin, args, { casoAmarrado: quem.casoAmarrado, semPin: quem.semPin === true });
  }
  if (toolName === "delete_purchase_order") {
    try {
      return await resumirExclusaoDeOC(admin, args);
    } catch { /* cai no resumo genérico */ }
  }
  // Agrupar/desagrupar orçamentos (15/10/2026): o "sim" é sobre a lista resolvida (número, data, situação,
  // total), o principal e a soma. Reprovado ou inelegível vira uma linha "⚠️" — a pergunta a fazer ao dono —
  // e não pendência. Leitura que falha também recusa: o resumo genérico mostraria uuid e pediria um "sim" às cegas.
  if (toolName === "agrupar_orcamentos" || toolName === "desagrupar_orcamento") {
    try {
      return toolName === "agrupar_orcamentos"
        ? await resumirAgrupamento(admin, args, quem.userId || null)
        : await resumirDesagrupamento(admin, args, quem.userId || null);
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir os orçamentos agora (${motivo}). Nada foi registrado; tente de novo.`;
    }
  }
  // Agrupar/desagrupar OS (28/10/2026): o "sim" é sobre a lista resolvida (número, data, situação, total), a
  // principal, a soma e o dinheiro que passa para a nova. Impedimento vira uma linha "⚠️"; leitura que falha também.
  if (toolName === "agrupar_os" || toolName === "desagrupar_os") {
    try {
      return toolName === "agrupar_os"
        ? await resumirAgrupamentoDeOS(admin, args, quem.userId || null)
        : await resumirDesagrupamentoDeOS(admin, args, quem.userId || null);
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir as OS agora (${motivo}). Nada foi registrado; tente de novo.`;
    }
  }
  // Cobrar juntas (28/10/2026): o "sim" é sobre cada OS com o saldo, o total, o número inteiro e a MENSAGEM EXATA que vai
  // ao cliente. Trava (genérico, Pix esperando, opt-out, piso…) vira uma linha "⚠️"; leitura que falha também.
  if (toolName === "cobrar_juntas") {
    try {
      const r = await resumirCobrancaConjunta(admin, args);
      // Revisão de 25/11/2026: o retrato falhou (leitura que caiu entre as duas conferências) e o cartão saiu certo — sem
      // retrato o "sim" nunca envia, então nem pede o "sim". `=== null`: quem chama sem a pendência não passa retrato.
      if (quem.retrato === null && !r.trim().startsWith("⚠️")) return "⚠️ Não consegui conferir as contas agora. Nada foi registrado; tente de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      // com as OS ditas, "das OS"; só com o cliente (25/11/2026), "do cliente" — pode nem haver OS
      const deQuem = Array.isArray(args?.os) ? args.os.length > 0 : !!String(args?.os ?? "").trim();
      return `⚠️ Não consegui conferir as contas ${deQuem ? "das OS" : "do cliente"} agora (${motivo}). Nada foi registrado; tente de novo.`;
    }
  }
  // Lembrete individual de cobrança (25/11/2026): o "sim" é sobre quem recebe, o número inteiro, o valor e o vencimento
  // conferidos na CONTA a receber (a cobrança guarda o valor antigo) e a MENSAGEM EXATA que vai ao cliente. Trava (paga,
  // piso, entrada esperando no Extrato, opt-out, cadastro genérico, sem telefone) vira uma linha "⚠️"; leitura que falha também.
  if (toolName === "send_collection_reminder") {
    try {
      const r = await resumirLembreteDeCobranca(admin, args);
      // sem retrato o "sim" nunca envia (ver o cobrar_juntas acima): recusa em vez de pedir o "sim"
      if (quem.retrato === null && !r.trim().startsWith("⚠️")) return "⚠️ Não consegui conferir a cobrança agora. Nada foi enviado; tente de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir a cobrança agora (${motivo}). Nada foi enviado; tente de novo.`;
    }
  }
  // Lembrete ANTES do vencimento (26/11/2026, dono "2. A"): o "sim" é sobre quem recebe, o número inteiro, a conta (saldo e
  // vencimento conferidos) e a MENSAGEM EXATA — o mesmo cartão que a rotina receivable-reminders manda ao dono. Trava vira "⚠️".
  if (toolName === "enviar_lembrete_de_vencimento") {
    try {
      const teste = desviadoPorTeste((quem.settings ?? {}) as Record<string, string>);
      const r = await resumirLembreteDeVencimento(admin, args, { teste });
      if (quem.retrato === null && !r.trim().startsWith("⚠️")) return "⚠️ Não consegui conferir a conta agora. Nada foi enviado; tente de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir a conta agora (${motivo}). Nada foi enviado; tente de novo.`;
    }
  }
  // Lembrete da PROMESSA (01/12/2026, cobrança fatia 4b): o mesmo cartão que a rotina manda ao dono. Trava vira "⚠️".
  if (toolName === "enviar_lembrete_de_promessa") {
    try {
      const teste = desviadoPorTeste((quem.settings ?? {}) as Record<string, string>);
      const r = await resumirLembreteDePromessa(admin, args, { teste });
      if (quem.retrato === null && !r.trim().startsWith("⚠️")) return "⚠️ Não consegui conferir a promessa agora. Nada foi enviado; tente de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir a promessa agora (${motivo}). Nada foi enviado; tente de novo.`;
    }
  }
  // Lembrete do SINAL (01/12/2026): o mesmo cartão que a rotina manda ao dono. Trava vira "⚠️".
  if (toolName === "enviar_lembrete_do_sinal") {
    try {
      const teste = desviadoPorTeste((quem.settings ?? {}) as Record<string, string>);
      const r = await resumirLembreteDoSinal(admin, args, { teste });
      if (quem.retrato === null && !r.trim().startsWith("⚠️")) return "⚠️ Não consegui conferir o orçamento agora. Nada foi enviado; tente de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir o orçamento agora (${motivo}). Nada foi enviado; tente de novo.`;
    }
  }
  // Régua de cobrança (02/12/2026): o cartão com o valor, as 3 datas e o texto exato de cada passo. Trava vira "⚠️".
  if (toolName === "ligar_regua_de_cobranca") {
    try {
      const teste = desviadoPorTeste((quem.settings ?? {}) as Record<string, string>);
      const r = await resumirRegua(admin, args, { teste });
      if (quem.retrato === null && !r.trim().startsWith("⚠️")) return "⚠️ Não consegui conferir a régua agora. Nada foi ligado; tente de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir a régua agora (${motivo}). Nada foi ligado; tente de novo.`;
    }
  }
  // Item cancelado, F5 (04/12/2026): o "sim" é sobre a SIMULAÇÃO da porta — os itens, o total antes e depois, as contas a
  // receber e o que se perde. Sem o retrato (ids + hash) a execução recusaria: vira "⚠️" e a pendência não nasce.
  if (toolName === "cancelar_item_do_orcamento") {
    try {
      const r = await resumirCancelamentoDeItem(admin, args, quem.userId || null);
      if (quem.retrato === null && !r.trim().startsWith("⚠️")) return "⚠️ Não consegui guardar a simulação agora. Nada foi registrado; tente de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui simular o pedido agora (${motivo}). Nada foi alterado; tente de novo.`;
    }
  }
  // Restaurar orçamento/OS (16/11/2026): o "sim" é sobre a SIMULAÇÃO do banco — o que muda, o total antes e depois, o que
  // não pôde ser desfeito e se o cliente terá de assinar de novo. Simulação que falha ou nada a mudar vira uma linha "⚠️".
  if (toolName === "restaurar_documento") {
    try {
      return await resumirRestauracao(admin, args, quem.userId || null);
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui simular a restauração agora (${motivo}). Nada foi alterado; tente de novo.`;
    }
  }
  // Macros de fluxo: a confirmação PRECISA mostrar o que vai acontecer de verdade (a lista
  // do lote, os passos da aprovação) — os args crus não bastam. Resolve o conteúdo real.
  // Lote de lembretes (25/11/2026): o cartão é a conferência do envio — cada cliente com o número, o valor e o vencimento
  // da CONTA, o que fica de fora e por quê, e a mensagem. Nenhum sairia, leitura que falha ou retrato que falhou: "⚠️".
  if (toolName === "send_bulk_collection_reminders") {
    const ids: string[] = Array.isArray(args?.collection_ids) ? (args.collection_ids as string[]).filter(Boolean) : [];
    if (ids.length === 0) return "⚠️ Nenhuma cobrança selecionada: levante a lista (list_pending_collections ou get_delinquency_plan) e passe os ids.";
    if (ids.length > MAX_DO_LOTE) return `⚠️ ${LOTE_GRANDE}`;
    try {
      const modoTeste = desviadoPorTeste((quem.settings ?? {}) as Record<string, string>);
      const itens = await conferirLoteDeLembretes(admin, admin, await resolverCobrancasDoLote(admin, ids), args?.custom_message, { modoTeste });
      const r = cartaoDoLote(itens, args?.custom_message);
      if (r.trim().startsWith("⚠️")) return r;
      if (quem.retrato === null) return "⚠️ Não consegui conferir o lote agora. Nada foi enviado; tente de novo.";
      // o retrato saiu de outra conferência, segundos antes: a lista tem de ser a mesma que o cartão mostra
      if (quem.retrato && !cartaoBateComORetrato(itens, quem.retrato)) return "⚠️ A lista mudou enquanto eu conferia (um pagamento ou uma cobrança mexeu agora). Nada foi enviado; peça de novo.";
      return r;
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir o lote agora (${motivo}). Nada foi enviado; tente de novo.`;
    }
  }
  if (toolName === "approve_quote_full") {
    const osLabel = args?.service_order_id ? await resolveIdLabel(admin, "service_order_id", String(args.service_order_id)) : "orçamento";
    const dep = typeof args?.deposit_amount === "number" ? fmtBRL.format(args.deposit_amount) : String(args?.deposit_amount ?? "—");
    const partes = [`Aprovar *${osLabel}*: registrar sinal de *${dep}* (${args?.payment_method || "forma não informada"}) e converter em OS`];
    if (Number(args?.follow_up_in_days) > 0) partes.push(`agendar follow-up em ${args.follow_up_in_days} dia(s)`);
    if (args?.scheduled_start_at) {
      const d = new Date(String(args.scheduled_start_at));
      partes.push(`agendar a OS para ${isNaN(d.getTime()) ? args.scheduled_start_at : d.toLocaleString("pt-BR")}`);
    }
    return partes.map((p) => `- ${p}`).join("\n");
  }
  // Pedido de cotação (04/12/2026, pedido do dono: "mostra o texto de cada fornecedor para meu OK"): a cotação, quem
  // recebe (e quem não, e por quê) e o TEXTO EXATO, montado pela mesma função da tool. Leitura que falha = recusa.
  // Antes: sem supplier_ids nos argumentos (o caso normal) o cartão dizia só "Cotação: COT-x", e com o código no lugar
  // do id, nem isso.
  if (toolName === "send_supplier_quote_request") {
    try {
      const settings = (quem.settings ?? {}) as Record<string, string>;
      return await resumirEnvioDeCotacao(admin, args, { empresa: settings.company_name, teste: desviadoPorTeste(settings) });
    } catch (e) {
      const motivo = String((e as { message?: string })?.message ?? e).replace(/\s*\n+\s*/g, " ");
      return `⚠️ Não consegui conferir a cotação agora (${motivo}). Nada foi enviado; tente de novo.`;
    }
  }

  return (await linhasDosArgumentos(admin, args)).join("\n");
}

/** O resumo genérico: um "- Rótulo: valor" por argumento, com o uuid solto trocado pelo nome quando dá. */
// deno-lint-ignore no-explicit-any
async function linhasDosArgumentos(admin: any, args: Record<string, unknown>): Promise<string[]> {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(args || {})) {
    const label = rotuloDoCampo(k);
    let value = formatFieldValue(k, v);
    // O id vira o texto do registro (linha do extrato, título da fila, descrição da conta), que pode trazer o CPF que o
    // banco escreve no nome ("12345678901-MARIA"): mascarado (leva 8, LGPD). Só esse texto — telefone de 11 dígitos dito
    // pelo usuário (ex.: o número de um envio) tem de aparecer inteiro para ser conferido.
    if (typeof v === "string" && UUID_RE.test(v)) value = nomeSemCpf(await resolveIdLabel(admin, k, v));
    lines.push(`- ${label}: ${value}`);
  }
  return lines;
}

const ROTULO_DO_CARGO: Record<string, string> = {
  admin: "Administrador",
  technician: "Técnico",
  financial: "Financeiro",
  seller: "Vendedor",
  external_seller: "Vendedor Externo",
};

/**
 * Quem está pedindo, para gravar na pendência (ToolDef.gravarSolicitante). O cargo é o do ctx
 * — o autenticado neste turno, nunca um argumento do modelo. O nome é só para o resumo:
 * best-effort, falhar a leitura não impede a pendência.
 */
async function quemPede(ctx: ToolCtx): Promise<Solicitante> {
  let nome: string | null = null;
  try {
    const { data } = await ctx.admin.from("app_users").select("full_name").eq("id", ctx.userId).maybeSingle();
    if (typeof data?.full_name === "string" && data.full_name.trim()) nome = data.full_name.trim();
  } catch { /* sem nome: o cargo é o que a execução revalida */ }
  return { user_id: ctx.userId, nome, cargo: ctx.userRole };
}

function summarizeForAudit(result: unknown): string {
  const text = JSON.stringify(result ?? null);
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

/**
 * A ressalva que a tool devolveu junto do "deu certo", para ir depois de "✅ … executado." na
 * aprovação (painel e "sim <PIN>"). Ali quem fala com o dono é o ai-agent, sem o modelo: até
 * 26/09/2026 ele dizia só "executado" quando o envio tinha ido ao número de TESTE ou nem saíra
 * (a mesma mensagem já tinha ido hoje), e o dono supunha que o cliente recebeu.
 *
 * `aviso` é texto escrito para o usuário em todas as tools que o devolvem. `enviado_para` entra
 * só no desvio para o teste — no envio normal ele repetiria o óbvio.
 */
export function ressalvaDoResultado(resultado: unknown): string {
  if (!resultado || typeof resultado !== "object") return "";
  const r = resultado as Record<string, unknown>;
  const partes: string[] = [];
  if (typeof r.enviado_para === "string" && /TESTE/.test(r.enviado_para)) partes.push(`Foi para ${r.enviado_para}.`);
  if (typeof r.aviso === "string" && r.aviso.trim()) partes.push(r.aviso.trim());
  return partes.length ? ` ${partes.join(" ")}` : "";
}

/**
 * A mensagem do "sim" (painel e WhatsApp) quando a ação aprovada deu certo. (Revisão da Fase 2) A tool que só deixou o
 * rascunho da agenda (so_rascunho: o schedule_service_order com a agenda automática ligada) não marcou nada: "executado"
 * seria mentira, então a mensagem diz isso e traz a releitura, com o pedido de *grava*.
 */
export function textoDoSim(titulo: string, resultado: unknown): string {
  const r = resultado && typeof resultado === "object" ? resultado as Record<string, unknown> : {};
  if (r.so_rascunho === true && typeof r.texto === "string" && r.texto.trim()) {
    const releitura = r.texto.trim();
    const grava = /\*grava\*/.test(releitura) ? "" : "\nPara gravar, mande só *grava*.";
    return `📝 ${titulo}: ainda não mudou nada na agenda.\n${releitura}${grava}`;
  }
  // Retorno F2: "executado" seria falso com as mensagens ainda na fila; o aviso diz o que vai sair.
  if (r.so_texto === true && typeof r.aviso === "string" && r.aviso.trim()) return r.aviso.trim();
  return `✅ ${titulo} — executado.${ressalvaDoResultado(resultado)}`;
}

/**
 * Auditoria best-effort — nunca derruba o turno se falhar. `turno` (aprovação em lote, 29/10/2026) diz de qual turno
 * do modelo a linha é: no Claude Max é o job, e a entrega confere por ele o que o turno gravou e o que falhou.
 */
async function writeAudit(
  amb: Pick<AmbienteDaTool, "toolCtx" | "sessionId" | "channel" | "turno">,
  entry: { eventType: string; risk: string; args: unknown; result: unknown; autonomous?: boolean; detalhe?: Record<string, unknown> }
): Promise<void> {
  try {
    await amb.toolCtx.admin.from("ai_operator_audit").insert({
      session_id: amb.sessionId,
      actor_user_id: amb.toolCtx.userId,
      actor_kind: "ai_model",
      event_type: entry.eventType,
      // Ação sensível executada SEM confirmação (autonomia concedida) entra como 'security'
      // para ficar fácil de auditar depois "o que o agente fez sozinho".
      event_category: entry.autonomous ? "security" : "data",
      payload: {
        channel: amb.channel ?? "panel",
        risk: entry.risk,
        args: entry.args,
        // Retorno F2: o que o cliente escreveu não fica na auditoria.
        result_summary: entry.eventType.includes("retorno_ler_caso") ? { omitido: true } : summarizeForAudit(entry.result),
        // Retorno F3 (P8.3): sem isto, o portão escolha_por_nome não tem dado.
        ...(amb.toolCtx.sessaoAmarrada ? { sessao_amarrada: true } : {}),
        ...(entry.autonomous ? { autonomous: true } : {}),
        ...(amb.turno ? { turno: amb.turno.id } : {}),
        ...(entry.detalhe ?? {}),
      },
    });
  } catch (e) {
    console.error("[agent] falha ao gravar auditoria:", e);
  }
}

function textFromContent(content: ClaudeContentBlock[]): string {
  return content
    .filter((b): b is ClaudeTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

/**
 * Clona `messages` e marca cache_control no último bloco de conteúdo da última
 * mensagem — segundo breakpoint de cache. Como cada iteração reenvia o histórico
 * inteiro do turno, isso permite cache hit no prefixo que cresce a cada rodada.
 * Não muta o array canônico (o `messages` guardado para a próxima iteração/turno
 * fica limpo, sem marcador).
 */
function withTrailingCacheMark(messages: ClaudeMessage[]): ClaudeMessage[] {
  if (messages.length === 0) return messages;
  const cloned = messages.map((m) => ({ role: m.role, content: m.content.map((b) => ({ ...b })) }));
  const lastMsg = cloned[cloned.length - 1];
  if (lastMsg.content.length > 0) {
    (lastMsg.content[lastMsg.content.length - 1] as any).cache_control = { type: "ephemeral" };
  }
  return cloned;
}

/**
 * D18 (decisão do dono, 17/09/2026) — perfil enxuto de tools.
 *
 * As 194 tools custavam ~35 mil tokens por chamada e 138 delas nunca tinham sido usadas.
 * Com `app_settings.ai_tool_profile = 'operacao'`, só entram no turno as tools de
 * PERFIL_OPERACAO (perfil-operacao.ts — a lista mora no código desde 26/09/2026; o banco
 * guarda só o liga/desliga), as de risco alto (ações que o dono aprova no sino — e que o
 * `confirm_action` precisa encontrar) e qualquer tool cujo nome apareça no pedido do usuário
 * ("use a list_low_stock"). Qualquer outro valor no setting, ou erro de leitura, devolve a
 * lista completa: o corte de custo nunca pode virar um agente sem mãos.
 */
const PERFIL_DE_TOOLS = { validoAte: 0, ativo: false, adminEnxuto: false };

/** Só para testes: o perfil fica em cache por 5 minutos neste módulo. */
export function zerarCacheDoPerfilDeTools() {
  PERFIL_DE_TOOLS.validoAte = 0;
}

// Nome antigo mantido: o SEMPRE_NO_PERFIL daqui foi unificado com a lista que morava no banco
// em PERFIL_OPERACAO (26/09/2026). Testes e outras frentes ainda importam por este nome.
// Ferramenta nova que o dono quer usar conversando entra em perfil-operacao.ts, não aqui.
export { PERFIL_OPERACAO as SEMPRE_NO_PERFIL };

function textoDoUltimoPedido(messages: ClaudeMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "user") continue;
    return messages[i].content
      .map((b) => ((b as { type?: string; text?: string }).type === "text" ? String((b as { text?: string }).text ?? "") : ""))
      .join(" ");
  }
  return "";
}

/**
 * 'admin_enxuto' (05/10/2026): os outros cargos seguem como em 'operacao'; o ADMIN vê só
 * PERFIL_ADMIN (sem o "todo risco alto entra": o sino aprova pelo toolsByName global, e o que saiu
 * fica ao alcance da ferramenta_extra). Voltar o setting para 'operacao' restaura o de antes.
 */
async function aplicarPerfilDeTools(
  todas: ToolDef[],
  params: RunAgentLoopParams,
): Promise<{ tools: ToolDef[]; adminEnxuto: boolean }> {
  try {
    if (Date.now() > PERFIL_DE_TOOLS.validoAte) {
      const { data } = await params.toolCtx.admin
        .from("app_settings").select("key, value")
        .in("key", ["ai_tool_profile"]);
      const mapa = Object.fromEntries(((data ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]));
      PERFIL_DE_TOOLS.ativo = mapa.ai_tool_profile === "operacao" || mapa.ai_tool_profile === "admin_enxuto";
      PERFIL_DE_TOOLS.adminEnxuto = mapa.ai_tool_profile === "admin_enxuto";
      PERFIL_DE_TOOLS.validoAte = Date.now() + 5 * 60_000;
    }
  } catch {
    return { tools: todas, adminEnxuto: false };
  }
  if (!PERFIL_DE_TOOLS.ativo) return { tools: todas, adminEnxuto: false };
  const pedido = textoDoUltimoPedido(params.messages).toLowerCase();
  const pediuPeloNome = (t: ToolDef) => pedido.length > 0 && pedido.includes(t.name);
  if (PERFIL_DE_TOOLS.adminEnxuto && params.toolCtx.userRole === "admin") {
    return { tools: todas.filter((t) => PERFIL_ADMIN.has(t.name) || pediuPeloNome(t)), adminEnxuto: true };
  }
  return {
    tools: todas.filter((t) => t.risk === "high" || PERFIL_OPERACAO.has(t.name) || pediuPeloNome(t)),
    adminEnxuto: false,
  };
}

/**
 * REDE DE SEGURANÇA DO PERFIL (26/09/2026).
 *
 * O perfil esconde ferramentas que o prompt ensina. Quando o modelo obedece o prompt e chama
 * uma delas, antes ele recebia "Tool desconhecida" — foi o que aconteceu em 25/09 com
 * send_document_pdf_to_self. A rede alcança SÓ as de SO_PELA_REDE (perfil-operacao.ts: o que o
 * prompt ensina e fica fora do perfil de propósito), e delas só as que estão em params.tools, a
 * lista JÁ filtrada por cargo e canal (ai-agent/index.ts). Nunca allTools, e nunca qualquer tool
 * fora do perfil: vários `roles` são frouxos (create_purchase_order não tem roles,
 * get_technician_commissions abre para external_seller), e o perfil era a única coisa que as
 * mantinha longe de técnico e vendedor — a rede não pode devolver o que ele escondia.
 *
 * O modelo chamou sem ver o esquema, então o argumento é conferido contra o input_schema (e, se
 * estiver errado, volta o erro COM o esquema para ele acertar na próxima rodada). Passou: roda
 * direto só o que rodaDiretoPelaRede aceita (risco low declarado, e leitura ou escrita de
 * sugestão/análise de ESCRITAS_VERIFICADAS_DA_REDE) e o computeRisk calcula low; todo o resto
 * vira pendência de confirmação, sem autonomia — escrita de risco low inclusive, porque o modelo
 * a chamou sem ter lido a descrição e os limites dela.
 */

/**
 * Confere os argumentos contra o input_schema: obrigatórios presentes, enum válido e nenhuma
 * chave fora de properties. Não confere tipo de propósito — rejeitar demais custa tanto quanto
 * aceitar errado, e a própria tool já recusa valor que não serve. Devolve a lista de problemas
 * em português (vazia = pode seguir).
 */
export function validarArgumentosDaTool(schema: Record<string, unknown>, args: unknown): string[] {
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    return ["os argumentos precisam ser um objeto JSON com os campos do input_schema"];
  }
  const entrada = args as Record<string, unknown>;
  const props = ((schema?.properties ?? {}) as Record<string, { enum?: unknown[]; items?: { enum?: unknown[] } }>);
  const obrigatorios = Array.isArray(schema?.required) ? (schema.required as string[]) : [];
  const problemas: string[] = [];
  for (const campo of obrigatorios) {
    const v = entrada[campo];
    if (v === undefined || v === null || v === "") problemas.push(`falta o campo obrigatório '${campo}'`);
  }
  for (const [campo, valor] of Object.entries(entrada)) {
    const def = props[campo];
    if (!def) {
      problemas.push(`o campo '${campo}' não existe nesta ferramenta`);
      continue;
    }
    if (valor === undefined || valor === null) continue;
    if (Array.isArray(def.enum) && !def.enum.includes(valor)) {
      problemas.push(`'${campo}' aceita só: ${def.enum.map(String).join(", ")}`);
    }
    if (Array.isArray(def.items?.enum) && Array.isArray(valor)) {
      const fora = valor.filter((x) => !def.items!.enum!.includes(x));
      if (fora.length) problemas.push(`'${campo}' aceita só: ${def.items.enum.map(String).join(", ")}`);
    }
  }
  return problemas;
}

/** O resultado da tool traz `error` preenchido (é o formato de falha das tools e do catch do loop). */
function temErro(resultado: unknown): boolean {
  return resultado !== null && typeof resultado === "object" && Boolean((resultado as { error?: unknown }).error);
}

/**
 * O que um turno vê e alcança. Calculado igual nos dois provedores do agente (OpenRouter, que roda
 * o loop aqui, e Claude Max, que roda o loop no gateway local e chama cada ferramenta pelo erp-mcp).
 */
export interface FerramentasDoTurno {
  /** Visíveis ao modelo: cargo e canal (params.tools) e depois o perfil de tools. */
  tools: ToolDef[];
  toolsByName: Record<string, ToolDef>;
  /** Rede de segurança: SO_PELA_REDE (ou, no perfil enxuto do admin, tudo) dentre as liberadas por cargo e canal. */
  alcancaveisPelaRede: Record<string, ToolDef>;
}

export async function prepararFerramentasDoTurno(params: RunAgentLoopParams): Promise<FerramentasDoTurno> {
  // Item cancelado, F5 (revisão, 04/12/2026): ferramenta com interruptor desligado (ToolDef.ligadaPor) não existe para o
  // modelo — nem à vista, nem pela rede. O job do Max herda (os nomes saem daqui).
  const ligada = (t: ToolDef) => ferramentaLigada(t, params.toolCtx?.settings);
  const { tools: doPerfil, adminEnxuto } = await aplicarPerfilDeTools((params.tools ?? allTools).filter(ligada), params);
  const visiveis = new Set(doPerfil.map((t) => t.name));
  // Rede de segurança do perfil: o que cargo e canal já liberaram (params.tools) e não está à
  // vista. Para os cargos em geral, SÓ SO_PELA_REDE (ver o comentário acima: roles frouxos). Para
  // o admin no perfil enxuto (05/10/2026), tudo — o cargo dele libera tudo de qualquer jeito.
  const rede = (params.tools ?? []).filter((t) => ligada(t) && !visiveis.has(t.name) && (adminEnxuto || SO_PELA_REDE.has(t.name)));
  const tools = adminEnxuto && rede.length > 0
    ? [...doPerfil, construirFerramentaExtra(rede.map((t) => t.name))]
    : doPerfil;
  return {
    tools,
    toolsByName: Object.fromEntries(tools.map((t) => [t.name, t])),
    alcancaveisPelaRede: Object.fromEntries(rede.map((t) => [t.name, t])),
  };
}

/** Onde UMA chamada de ferramenta roda: o mesmo para o loop daqui e para o erp-mcp. */
export interface AmbienteDaTool {
  toolsByName: Record<string, ToolDef>;
  alcancaveisPelaRede: Record<string, ToolDef>;
  toolCtx: ToolCtx;
  sessionId: string;
  channel?: RunAgentLoopParams["channel"];
  /** O turno do modelo (aprovação em lote, 29/10/2026): um id por runAgentLoop; no Claude Max, o job. Vai à auditoria. */
  turno?: { id: string; inicio: string };
}

export interface ResultadoDaTool {
  toolResult: unknown;
  /** Pendência criada (ação sensível aguardando o dono). */
  proposal?: Proposal;
  /** No WhatsApp: o fluxo de comprovantes já falou com o dono (fluxoQueFalou). */
  fluxo?: FluxoQueFalou;
  /** A ferramenta rodou agora (sem pendência nem recusa antes de rodar). */
  executou?: boolean;
  /** A ferramenta que rodou de fato (na ferramenta_extra, a que ela chamou). */
  ferramenta?: string;
}

// ─── Pacote 1, S1 (24/11/2026): o risco visto pelo servidor (ToolDef.riscoNoServidor) ───────────────────────────────
const NIVEL_DO_RISCO: Record<string, number> = { low: 0, medium: 1, high: 2 };

/** O motivo quando o gancho do risco lança ou responde torto: na dúvida, risco alto. */
export const FALHA_AO_CONFERIR_O_RISCO = "não consegui conferir quem recebe";

/**
 * A última linha do cartão de risco alto que tem motivo dado pelo servidor. O resumo é o mesmo no WhatsApp e no chat do
 * app (lá a aprovação é por botão, sem PIN): por isso a frase diz onde o PIN é pedido.
 */
export function linhaDoPin(motivos: string[]): string {
  return `🔒 No WhatsApp, pede PIN: ${motivos.join("; ")}.`;
}

/**
 * Executa UMA chamada de ferramenta com todas as travas: perfil e rede de segurança, validação
 * de argumentos, risco e autonomia, pré-validação, pendência para aprovação e auditoria.
 * Extraída do loop em 03/10/2026 sem mudar uma regra — o erp-mcp (modo Claude Max) chama esta
 * mesma função, então as travas são as mesmas nos dois provedores.
 */
export async function executarChamadaDeTool(
  tc: { name: string; input: unknown },
  amb: AmbienteDaTool,
): Promise<ResultadoDaTool> {
  // ferramenta_extra (perfil enxuto do admin, 05/10/2026): redespacha pelo caminho normal — à
  // vista ou pela rede, com as mesmas travas. Só existe quando o turno a pôs em toolsByName.
  if (tc.name === NOME_DA_FERRAMENTA_EXTRA && amb.toolsByName[tc.name]) {
    const pedido = (tc.input ?? {}) as { nome?: unknown; argumentos?: unknown; descrever?: unknown };
    const nome = typeof pedido.nome === "string" ? pedido.nome : "";
    const alvo = nome && nome !== NOME_DA_FERRAMENTA_EXTRA
      ? (amb.toolsByName[nome] ?? amb.alcancaveisPelaRede[nome])
      : undefined;
    if (!alvo) {
      return { toolResult: { error: `A ferramenta '${nome || "(sem nome)"}' não está ao seu alcance. Use um nome da lista do campo 'nome'.` } };
    }
    if (pedido.descrever === true) {
      return {
        toolResult: {
          nome: alvo.name,
          description: descricaoParaOModelo(alvo.description, amb.toolCtx.settings),
          input_schema: alvo.input_schema,
          instruction: "Nada foi executado. Para usar, chame ferramenta_extra de novo com nome e argumentos (sem descrever).",
        },
      };
    }
    const argumentos = pedido.argumentos && typeof pedido.argumentos === "object" ? pedido.argumentos : {};
    return executarChamadaDeTool({ name: alvo.name, input: argumentos }, amb);
  }

  // Escondida pelo perfil e alcançável pela rede (SO_PELA_REDE, ou tudo no perfil enxuto do admin).
  const foraDoPerfil = amb.toolsByName[tc.name] ? undefined : amb.alcancaveisPelaRede[tc.name];
  const toolDef = amb.toolsByName[tc.name] ?? foraDoPerfil;
  // Número da OS no lugar do uuid (11/10/2026): "ORÇ-00112" em service_order_id/os_id/… (e no `id`
  // das tools da própria OS) vira o uuid AQUI, antes do risco, da pendência e da execução. A
  // pendência grava o uuid; a aprovação mostra o número (resolveIdLabel). Falha ao consultar deixa
  // o argumento como veio — a tool responde como antes.
  let recusaDoNumero: { error: string; opcoes?: string[] } | null = null;
  if (toolDef) {
    try {
      const trocado = await trocarNumeroDaOsPeloId(tc.name, tc.input, amb.toolCtx.sb);
      if ("error" in trocado) recusaDoNumero = trocado;
      else tc = { name: tc.name, input: trocado.input };
    } catch { /* segue com o argumento original */ }
  }
  const argumentosInvalidos = foraDoPerfil ? validarArgumentosDaTool(foraDoPerfil.input_schema, tc.input) : [];
  let toolResult: unknown;
  let createdPendingProposal: Proposal | undefined;
  let executou = false;

  let riscoDaTool = toolDef ? (toolDef.computeRisk ? toolDef.computeRisk(tc.input) : toolDef.risk) : "low";
  // Pacote 1, S1 (24/11/2026): o risco que só o servidor sabe (ToolDef.riscoNoServidor): quem recebe de fato e o que o
  // texto diz, lidos do banco pela própria ferramenta, e não o argumento que o modelo escolheu. Só SOBE o risco; o gancho
  // que lança ou responde torto vale risco alto. Os motivos vão para o cartão (linhaDoPin), para risk_reason e travam a
  // autonomia. Não roda quando o pedido já vai ser recusado pelo número da OS ou pelos argumentos.
  const motivosDoRisco: string[] = [];
  if (toolDef?.riscoNoServidor && !recusaDoNumero && argumentosInvalidos.length === 0) {
    try {
      const visto = await toolDef.riscoNoServidor((tc.input ?? {}) as Record<string, unknown>, amb.toolCtx);
      const nivel = NIVEL_DO_RISCO[visto?.risco];
      if (nivel === undefined) throw new Error("risco que não existe");
      if (nivel > NIVEL_DO_RISCO[riscoDaTool]) riscoDaTool = visto.risco;
      if (typeof visto.motivo === "string" && visto.motivo.trim()) motivosDoRisco.push(visto.motivo.trim());
    } catch {
      riscoDaTool = "high";
      motivosDoRisco.push(FALHA_AO_CONFERIR_O_RISCO);
    }
  }
  // Pela rede, só roda direto o que o computeRisk CALCULA como low e rodaDiretoPelaRede aceita:
  // declarada low E leitura ou escrita de sugestão/análise (ESCRITAS_VERIFICADAS_DA_REDE).
  // Escrita low fora dessa lista, ou declarada acima de low e rebaixada pelo computeRisk, pede
  // confirmação. Só sobe o risco, nunca rebaixa.
  const riscoSemAmarra = foraDoPerfil && riscoDaTool === "low" && !rodaDiretoPelaRede(foraDoPerfil) ? "medium" : riscoDaTool;
  // Retorno F2 (P9): depois de o modelo ler um caso do cartão, o envio livre pede PIN e mostra o número.
  const riscoDoEnvio = riscoDoEnvioLivre(tc.name, riscoSemAmarra, amb.toolCtx.sessaoAmarrada, tc.input as Record<string, unknown>);
  // Pacote 1, S6 (24/11/2026): depois de o turno ler texto de fora (conversa, e-mail, mensagem de fornecedor), escrita em
  // cadastro, contato e preço pede o "sim" e escrita na memória pede PIN (texto-de-fora.ts). Só SOBE o risco; sem a marca
  // do turno, nada muda. O motivo entra na mesma lista do S1: vai para o cartão, para risk_reason e trava a autonomia.
  const depoisDeTextoDeFora = riscoDepoisDeTextoDeFora(tc.name, riscoDoEnvio, amb.toolCtx.leuTextoDeFora === true);
  const effectiveRisk = depoisDeTextoDeFora.risco;
  if (depoisDeTextoDeFora.motivo) motivosDoRisco.push(depoisDeTextoDeFora.motivo);

  // Autonomia concedida pelo dono para ESTA ação (Onda 2). Ações de dinheiro/destrutivas
  // nunca entram aqui — ver NEVER_AUTONOMOUS. Pela rede também não: a autonomia foi dada
  // pensando no modelo que VÊ a ferramenta, não no que a chama de memória do prompt. Os
  // argumentos vão junto porque há trava por argumento: o envio do PDF ao cliente nunca roda
  // sozinho (NEVER_AUTONOMOUS_WHEN). Pacote 1, S1: com motivo de risco dado pelo servidor também não
  // (isAutonomyGranted não olha o nível: uma chave 'auto' pularia o PIN que o motivo acabou de pedir).
  // S6: o motivo do texto de fora vale igual (uma chave 'auto' pularia o "sim" que a leitura acabou de pedir).
  const autonomo = toolDef && !foraDoPerfil && motivosDoRisco.length === 0
    ? isAutonomyGranted(tc.name, effectiveRisk, amb.toolCtx.settings, tc.input as Record<string, unknown>)
    : false;
  // Confirmação pela origem (decisão do dono, 08/12/2026, confirmacao-pela-origem.ts). Só vale para o que pediria
  // confirmação (o bloco logo abaixo). "antiga" = nada muda (chave desligada ou pedido que não é do dono). "direto" = o
  // pedido do dono executa sem cartão, depois das mesmas recusas de antes do cartão. "cartao_sem_pin" = o dono leu texto
  // de fora neste turno (ou o turno é da automação dele): cartão normal, com o risco alto gravado como médio (só o "sim").
  const pelaOrigem = decisaoPelaOrigem(amb.toolCtx.settings, amb.toolCtx.pedidoDoDono, amb.toolCtx.leuTextoDeFora === true);
  // A chamada que roda agora: a de sempre (risco baixo ou autonomia) ou a do dono pela origem (com os argumentos limpos).
  let rodarAgora: { input: unknown; peloDono: boolean } | null = null;

  if (!toolDef) {
    toolResult = { error: `Tool desconhecida: ${tc.name}` };
  } else if (recusaDoNumero) {
    // Número ambíguo (ORÇ e OS) ou não achado: nada roda, e o modelo recebe as opções.
    toolResult = recusaDoNumero;
    await writeAudit(amb, { eventType: `pre_validacao_recusada:${tc.name}`, risk: effectiveRisk, args: tc.input, result: toolResult });
  } else if (argumentosInvalidos.length > 0) {
    // Nada roda: devolve o que está errado JUNTO com o esquema, que o modelo não tinha visto.
    toolResult = {
      error: `Argumentos inválidos para ${tc.name}: ${argumentosInvalidos.join("; ")}.`,
      input_schema: toolDef.input_schema,
      instruction: "Nada foi executado. Corrija os argumentos seguindo o input_schema acima e chame a ferramenta de novo.",
    };
  } else if (effectiveRisk !== "low" && !autonomo) {
    // Recusa barata ANTES de a pendência nascer (ToolDef.preValidar): o dono não vê no
    // sino — nem aprova com PIN — um pedido que a execução vai recusar de qualquer jeito.
    let recusa: Record<string, unknown> | null = null;
    try {
      recusa = toolDef.preValidar?.(tc.input, amb.toolCtx) ?? null;
    } catch (e: any) {
      recusa = { error: `Falha ao validar o pedido: ${e?.message || "erro desconhecido"}` };
    }
    // Item cancelado, F5 (04/12/2026): a conferência com banco (ToolDef.antesDaPendencia) — item em dúvida e pergunta do
    // sistema voltam ao modelo como needs_choice, recusa como erro; em nenhum dos casos a pendência nasce.
    if (!recusa && toolDef.antesDaPendencia) {
      try {
        recusa = await toolDef.antesDaPendencia((tc.input ?? {}) as Record<string, unknown>, amb.toolCtx);
      } catch (e: any) {
        const motivo = String(e?.message ?? e ?? "erro desconhecido").replace(/\s*\n+\s*/g, " ");
        recusa = { error: `Não consegui conferir o pedido agora (${motivo}). Nada foi registrado; tente de novo.`, nada_registrado: true };
      }
    }
    if (recusa) {
      toolResult = recusa;
      await writeAudit(amb, { eventType: `pre_validacao_recusada:${tc.name}`, risk: effectiveRisk, args: tc.input, result: toolResult });
    } else {
      // Interceptação por risco (Fase 3): não executa — grava a pendência e devolve
      // um tool_result sintético. A tool real só roda via confirm_action, sem LLM.
      //
      // Quem pediu vai junto quando a tool pede (ToolDef.gravarSolicitante): a pendência é
      // executada com o ctx de quem CONFIRMA, e um admin pode aprovar a de outro — a tool
      // revalida com o cargo de quem pediu. Grava POR CIMA de qualquer `_solicitante` que
      // tenha vindo nos argumentos do modelo, e o resumo é montado sem ele.
      const entrada = { ...((tc.input ?? {}) as Record<string, unknown>) };
      const solicitante = toolDef.gravarSolicitante ? await quemPede(amb.toolCtx) : null;
      if (solicitante) delete entrada[CHAVE_DO_SOLICITANTE];
      // O retrato do que o dono vai aprovar (ToolDef.retratoDaPendencia): mesma proteção do
      // solicitante — o que veio do modelo sai, o gravado é o lido agora do banco.
      if (toolDef.retratoDaPendencia) delete entrada[CHAVE_DO_RETRATO];
      let retrato: Record<string, unknown> | null = null;
      if (toolDef.retratoDaPendencia) {
        try {
          retrato = await toolDef.retratoDaPendencia(entrada, amb.toolCtx);
        } catch { /* sem retrato: a execução segue sem comparar */ }
      }
      const limpa = !!solicitante || !!toolDef.retratoDaPendencia;
      let resumo = await buildPendingSummary(amb.toolCtx.admin, tc.name, limpa ? entrada : tc.input as Record<string, unknown>, {
        userId: amb.toolCtx.userId, userRole: amb.toolCtx.userRole, settings: amb.toolCtx.settings,
        sessaoAmarrada: amb.toolCtx.sessaoAmarrada, casoAmarrado: amb.toolCtx.casoAmarrado, retrato,
        // Confirmação pela origem (seguimento de 081e31dd): o cartão do dono (ou a recusa "⚠️" que volta ao modelo) não
        // fala de PIN. Só o texto: o risco e quem aprova são decididos abaixo, como antes.
        ...(pelaOrigem !== "antiga" ? { semPin: true } : {}),
      });
      // A recusa é decidida pelo resumo DA TOOL, antes da linha "Pedido por" (15/10/2026): com ela, a linha
      // "⚠️ …" ganhava uma segunda linha e virava pendência — o caso das tools com gravarSolicitante.
      const recusaDoResumo = resumoQueRecusa(tc.name, resumo);
      if (solicitante) {
        resumo += `\nPedido por: *${solicitante.nome || "—"}* (${ROTULO_DO_CARGO[solicitante.cargo] ?? solicitante.cargo})`;
      }
      // Pacote 1, S1: o porquê do PIN, na última linha do cartão (o mesmo resumo aparece no chat do app, onde a
      // aprovação é por botão: por isso "No WhatsApp"). Só quando o risco final é alto e o servidor deu o motivo.
      const motivoDoRisco = motivosDoRisco.join("; ");
      // Confirmação pela origem (08/12/2026): o cartão do dono não fala de PIN. No risco alto, o porquê do risco; e a
      // última linha diz por que este pede o "sim" (leu texto de fora, ou o turno é da automação).
      if (pelaOrigem === "cartao_sem_pin") {
        if (effectiveRisk === "high" && motivoDoRisco) resumo += `\n${linhaDoRiscoAltoSemPin(motivosDoRisco)}`;
        resumo += `\n${linhaDoSimDoDono(amb.toolCtx.leuTextoDeFora === true, amb.toolCtx.pedidoDoDono?.querVerAntes === true)}`;
      } else {
        if (effectiveRisk === "high" && motivoDoRisco) resumo += `\n${linhaDoPin(motivosDoRisco)}`;
        // Pacote 1, S6: no risco médio (cadastro, contato, preço) a última linha diz por que este cartão pede o "sim". No
        // risco alto o motivo do texto de fora já está na linha do PIN, acima, junto dos outros.
        if (effectiveRisk === "medium" && depoisDeTextoDeFora.motivo) resumo += `\n${LINHA_DO_SIM_DEPOIS_DE_TEXTO_DE_FORA}`;
      }
      // O cartão do dono nunca pede PIN: o risco alto é gravado como médio, e o risk_reason guarda que era alto.
      const riscoDoCartao = pelaOrigem === "cartao_sem_pin" ? riscoDoCartaoSemPin(effectiveRisk) : effectiveRisk;
      const motivoGravado = riscoDoCartao !== effectiveRisk ? motivoDoCartaoSemPin(motivoDoRisco) : motivoDoRisco;
      const payloadDaPendencia = limpa
        ? {
          ...entrada,
          ...(solicitante ? { [CHAVE_DO_SOLICITANTE]: solicitante } : {}),
          ...(retrato ? { [CHAVE_DO_RETRATO]: retrato } : {}),
        }
        : tc.input;
      if (recusaDoResumo) {
        toolResult = recusaDoResumo;
        await writeAudit(amb, { eventType: `pre_validacao_recusada:${tc.name}`, risk: effectiveRisk, args: tc.input, result: toolResult });
      } else if (pelaOrigem === "direto") {
        // Confirmação pela origem (decisão do dono, 08/12/2026: "se eu estou pedindo, eu já aprovei"): passou pelas mesmas
        // recusas de antes do cartão e roda agora, sem pendência. Os argumentos são os que iriam para a pendência (sem o
        // `_solicitante`/`_retrato` que o modelo tenha posto): quem executa é quem pediu, e a execução é agora.
        rodarAgora = { input: limpa ? entrada : tc.input, peloDono: true };
      } else {
        const { data: pending, error: pendingErr } = await amb.toolCtx.admin
          .from("ai_operator_pending_actions")
          .insert({
            session_id: amb.sessionId,
            requested_by_user_id: amb.toolCtx.userId,
            action_name: tc.name,
            risk_level: riscoDoCartao,
            // Pacote 1, S1: o motivo que o servidor deu para o risco, para medir depois. Sem motivo, a coluna fica como
            // sempre ficou (nula): a linha gravada das outras ferramentas não muda.
            ...(motivoGravado ? { risk_reason: motivoGravado } : {}),
            title: tituloDaPendencia(toolDef, tc.name, entrada),
            summary: resumo,
            payload: payloadDaPendencia,
            status: "pending",
            expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          })
          .select("id, title, summary, risk_level")
          .single();

        if (pendingErr || !pending) {
          toolResult = { error: `Falha ao registrar pendência: ${pendingErr?.message || "erro desconhecido"}` };
        } else {
          toolResult = { pending: true, pending_action_id: pending.id, instruction: "Ação registrada para aprovação. Aguardando decisão do usuário — não repita a chamada." };
          createdPendingProposal = { pending_action_id: pending.id, title: pending.title, summary_markdown: pending.summary, risk_level: pending.risk_level };
        }
        await writeAudit(amb, { eventType: `pending_action:${tc.name}`, risk: riscoDoCartao, args: tc.input, result: toolResult });
      }
    }
  } else {
    rodarAgora = { input: tc.input, peloDono: false };
  }
  if (rodarAgora && toolDef) {
    executou = true;
    try {
      toolResult = await toolDef.execute(rodarAgora.input, amb.toolCtx);
    } catch (e: any) {
      toolResult = { error: e?.message || "Falha na execução da tool" };
    }
    // Pacote 1, S6: a leitura que rodou sem erro trouxe texto de terceiro para o turno. A marca fica no contexto, que no
    // laço do OpenRouter é o mesmo até o fim do turno (no Claude Max cada chamada tem contexto novo, e o erp-mcp refaz a
    // marca pela lista de ferramentas do job). Não vai para a sessão: vale para este turno.
    if (LEITURAS_DE_TEXTO_DE_FORA.has(tc.name) && !temErro(toolResult)) amb.toolCtx.leuTextoDeFora = true;
    await writeAudit(amb, {
      eventType: `tool:${tc.name}`,
      risk: toolDef.risk,
      args: tc.input,
      result: toolResult,
      autonomous: effectiveRisk !== "low", // sensível que rodou direto = autonomia concedida
      // aprovação em lote (29/10/2026): o motivo da falha inteiro (o result_summary corta em 500 caracteres) — é o que a
      // entrega do Claude Max lê para o "Conferido pelo sistema".
      ...(temErro(toolResult) ? { detalhe: { erro: String((toolResult as { error: unknown }).error).slice(0, 300) } } : {}),
    });
    // Confirmação pela origem (08/12/2026): a linha própria de cada ação do dono executada sem confirmação — quem pediu
    // (app_user, canal, telefone), a ferramenta, os argumentos sem segredo, quando e se deu certo.
    if (rodarAgora.peloDono && amb.toolCtx.pedidoDoDono) {
      await registrarExecucaoSemConfirmacao(amb.toolCtx.admin, {
        sessionId: amb.sessionId, userId: amb.toolCtx.userId, pedido: amb.toolCtx.pedidoDoDono, ferramenta: tc.name,
        risco: effectiveRisk, args: rodarAgora.input, resultado: toolResult, turno: amb.turno?.id,
      });
    }
  }
  // 11/10/2026: o fluxo de comprovantes já mandou a pergunta do CMP ao WhatsApp do dono — no
  // WhatsApp o turno termina nela (sem uma segunda mensagem do assistente). No painel, o modelo
  // responde no chat (canais diferentes, nada se repete).
  const fluxo = executou && amb.channel === "whatsapp" && toolDef ? fluxoQueFalou(toolDef.name, toolResult) : null;

  // Marca própria da rede: 'fora_do_perfil:%' na auditoria mostra quais ferramentas o prompt
  // faz o modelo procurar fora do perfil — a que aparecer com frequência merece entrar nele.
  // Rodou mas devolveu { error } (ou lançou, e o catch acima virou { error }) é falha, não
  // execução: senão a auditoria diz que a rede resolveu quando o modelo recebeu erro.
  // A ordem segue a da execução acima (11/10/2026): a recusa do número da OS vem ANTES dos
  // argumentos inválidos, então o desfecho também — senão a auditoria diz "argumentos_invalidos"
  // quando o modelo recebeu a recusa do número.
  if (foraDoPerfil) {
    const desfecho = recusaDoNumero
      ? "numero_da_os_recusado"
      : argumentosInvalidos.length > 0
      ? "argumentos_invalidos"
      : executou
      ? (temErro(toolResult) ? "falha_na_execucao" : "executada")
      : createdPendingProposal ? "pendencia" : "falha_ao_registrar_pendencia";
    await writeAudit(amb, {
      eventType: `fora_do_perfil:${tc.name}`,
      risk: effectiveRisk,
      args: tc.input,
      result: toolResult,
      detalhe: { desfecho },
    });
  }

  return {
    toolResult,
    executou,
    ferramenta: tc.name,
    ...(createdPendingProposal ? { proposal: createdPendingProposal } : {}),
    ...(fluxo ? { fluxo } : {}),
  };
}

/**
 * Depois de uma ferramenta, o turno para para esperar o usuário? Pendência criada, busca ambígua
 * (desambiguação automática), present_options ou (11/10/2026) um fluxo do sistema que já falou com o
 * dono no WhatsApp (`fluxo`: a pergunta do CMP). `trabalhoComposto` = o modelo disparou várias
 * ferramentas no mesmo turno; aí a busca ambígua volta ao modelo em vez de virar pergunta.
 */
export function interrupcaoDaTool(
  tc: { name: string; input: unknown },
  r: ResultadoDaTool,
  trabalhoComposto: boolean,
): { proposal?: Proposal; options?: OptionsData; fluxo?: FluxoQueFalou } | null {
  const disambig = AUTO_DISAMBIG[tc.name];
  const items: any[] = (r.toolResult as any)?.results ?? [];
  // Em TRABALHO COMPOSTO (o modelo disparou várias buscas no mesmo turno, ex.: montar um
  // orçamento com 20 itens), interromper a cada busca ambígua inviabiliza a tarefa: vira
  // uma pergunta por item. Nesse caso devolvemos a lista ao modelo, que escolhe e informa
  // o que escolheu — ou chama present_options por conta própria se estiver realmente em
  // dúvida. A desambiguação forçada continua valendo quando a busca é o assunto do turno.
  if (disambig && items.length > 1 && !trabalhoComposto) {
    const searchQuery = (tc.input as any)?.query || (tc.input as any)?.client_id || "";
    const top5 = items.slice(0, 5);
    const options: OptionItem[] = top5.map((item) => ({ label: disambig.label(item).slice(0, 60), value: disambig.value(item) }));
    if (items.length > 5) options.push({ label: "🔍 Refinar busca — digitar mais detalhes", value: "__refine__" });
    return { options: { question: disambig.question(searchQuery, items.length), options } };
  }
  if (r.proposal) return { proposal: r.proposal };
  if (r.fluxo) return { fluxo: r.fluxo };
  if (tc.name === "present_options") {
    const input = tc.input as any;
    return { options: { question: input.question, options: input.options } };
  }
  return null;
}

/**
 * Loop de tool-calling agnóstico de canal. Recebe o histórico em formato nativo
 * Anthropic e devolve o resultado do turno (mensagem final, ou proposal/options
 * para a UI aguardar o usuário). Quem chama decide como renderizar cada canal.
 */
export async function runAgentLoop(params: RunAgentLoopParams): Promise<AgentTurnResult> {
  const { tools, toolsByName, alcancaveisPelaRede } = await prepararFerramentasDoTurno(params);
  const model = params.model ?? MODEL_AGENT;
  const maxIterations = params.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const messages: ClaudeMessage[] = params.messages.map((m) => ({ role: m.role, content: [...m.content] }));
  const toolEvents: ToolEvent[] = [];
  const usageLog: ClaudeUsage[] = [];

  // Confirmação pela origem (seguimento de 081e31dd): com a chave ligada, as descrições não falam de PIN.
  const toolSchemas = tools.map((t) => ({
    name: t.name, description: descricaoParaOModelo(t.description, params.toolCtx?.settings), input_schema: t.input_schema,
  }));

  // ORÇAMENTO DE TEMPO — o que realmente protege o turno.
  // A Edge Function do Supabase tem teto de parede de ~150s: estourar devolve HTTP 546 e o
  // turno INTEIRO é descartado — o usuário paga todas as chamadas do LLM e não recebe nada.
  // Foi o que aconteceu ao subir maxIterations de 8 para 24: contar iterações não protege,
  // porque cada chamada leva de 5 a 35 segundos. Aqui paramos ANTES do limite e devolvemos o
  // que já foi feito (as mensagens são persistidas por quem chama, então "continue" retoma).
  const inicioDoTurno = Date.now();
  const orcamentoMs = params.timeBudgetMs ?? 100_000; // margem confortável sob os 150s
  let pausadoPorTempo = false;
  // aprovação em lote (29/10/2026): o turno ganha um id, que vai a cada linha de auditoria dele.
  const turno = { id: crypto.randomUUID(), inicio: new Date(inicioDoTurno).toISOString() };
  // Pacote 1, S6: o pedido do vigia ("🤖 …", acompanhar-conversas) já traz mensagem de terceiro citada. O turno começa
  // marcado, como no Claude Max (erp-mcp, pelo texto do job). A marca só liga; nunca desliga a que já veio no contexto.
  if (leuTextoDeFora(null, textoDoUltimoPedido(params.messages))) params.toolCtx.leuTextoDeFora = true;
  // 11/12/2026: o pedido do dono que diz "me mostra antes de mandar" / "prepara a mensagem" vira cartão com o "sim"
  // (comQuerVerAntes). Só marca o pedido do dono que a porta de entrada já preencheu; nunca cria um.
  params.toolCtx.pedidoDoDono = comQuerVerAntes(params.toolCtx.pedidoDoDono, textoDoUltimoPedido(params.messages));

  for (let iter = 0; iter < maxIterations; iter++) {
    if (Date.now() - inicioDoTurno > orcamentoMs) {
      pausadoPorTempo = true;
      break;
    }
    let result;
    try {
      result = await callClaude({
        model,
        system: params.system,
        messages: withTrailingCacheMark(messages),
        tools: toolSchemas,
        maxTokens: DEFAULT_MAX_TOKENS,
        // Esforço configurável por canal (ver RunAgentLoopParams.effort): painel usa
        // "medium" (trabalho complexo), WhatsApp "low" (conversa rápida). Só o modelo
        // agente raciocina; o lite (Haiku) não recebe effort.
        effort: model === MODEL_AGENT ? (params.effort ?? "low") : undefined,
      });
    } catch (e: any) {
      return {
        message: { role: "assistant", content: "" },
        toolEvents,
        messages,
        usage: usageLog,
        error: e?.message || "Falha ao chamar a Anthropic API",
        errorStatus: e instanceof ClaudeApiError ? e.status : undefined,
      };
    }

    usageLog.push(result.usage);

    if (result.stopReason === "max_tokens") {
      return {
        message: { role: "assistant", content: textFromContent(result.content) },
        toolEvents,
        messages,
        usage: usageLog,
        error: "Resposta truncada por limite de tokens. Tente uma pergunta mais objetiva.",
      };
    }

    messages.push({ role: "assistant", content: result.content });

    const toolUses = result.content.filter((b): b is ClaudeToolUseBlock => b.type === "tool_use");

    if (toolUses.length === 0) {
      return {
        message: { role: "assistant", content: textFromContent(result.content) },
        toolEvents,
        messages,
        usage: usageLog,
      };
    }

    // Executa TODAS as tool_use do turno e monta UM tool_result por chamada antes
    // de decidir encerrar cedo — a API exige tool_result para toda tool_use da
    // mensagem anterior antes de qualquer novo conteúdo na próxima.
    const toolResults: ClaudeToolResultBlock[] = [];
    let shortCircuit: { proposal?: Proposal; options?: OptionsData; fluxo?: FluxoQueFalou } | null = null;

    for (const tc of toolUses) {
      const r = await executarChamadaDeTool(tc, {
        toolsByName, alcancaveisPelaRede, toolCtx: params.toolCtx, sessionId: params.sessionId, channel: params.channel, turno,
      });
      toolEvents.push({
        name: tc.name, args: tc.input, result: r.toolResult, executou: r.executou === true, ferramenta: r.ferramenta ?? tc.name, rodada: iter,
      });
      toolResults.push({ type: "tool_result", tool_use_id: tc.id, content: JSON.stringify(r.toolResult) });
      if (!shortCircuit) shortCircuit = interrupcaoDaTool(tc, r, toolUses.length > 1);
    }

    messages.push({ role: "user", content: toolResults });

    if (shortCircuit) {
      return {
        message: { role: "assistant", content: textFromContent(result.content) },
        toolEvents,
        messages,
        usage: usageLog,
        ...shortCircuit,
      };
    }
    // Sem short-circuit — segue pro próximo giro do loop.
  }

  // Saída por tempo é DIFERENTE de erro: o trabalho até aqui é válido e está salvo.
  if (pausadoPorTempo) {
    return {
      message: {
        role: "assistant",
        content:
          "Cheguei ao limite de tempo desta rodada, mas **o que já fiz está salvo**. " +
          "Me diga *continue* que eu retomo exatamente de onde parei.",
      },
      toolEvents,
      messages,
      usage: usageLog,
    };
  }

  return {
    message: {
      role: "assistant",
      content:
        "Fiz várias etapas nesta rodada e cheguei ao limite de passos. **O que já fiz está salvo** — " +
        "me diga *continue* para eu seguir de onde parei.",
    },
    toolEvents,
    messages,
    usage: usageLog,
  };
}

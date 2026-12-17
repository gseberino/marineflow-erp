import type { ToolDef } from "./registry.ts";
import { clientTools } from "./clients.ts";
import { vesselTools } from "./vessels.ts";
import { productTools } from "./products.ts";
import { serviceOrderTools } from "./service-orders.ts";
import { agendaTools } from "./agenda.ts";
import { financialTools } from "./financial.ts";
import { reportTools } from "./reports.ts";
import { purchasingTools } from "./purchasing.ts";
import { fiscalTools } from "./fiscal.ts";
import { quoteTools } from "./quotes.ts";
import { quoteBuilderTools } from "./quote-builder.ts";
import { crmTools } from "./crm.ts";
import { fieldOpsTools } from "./field-ops.ts";
import { routeOpsTools } from "./route-ops.ts";
import { soOpsTools } from "./so-ops.ts";
import { surveyOpsTools } from "./survey-ops.ts";
import { routeDraftingTools } from "./route-drafting.ts";
import { materialsOpsTools } from "./materials-ops.ts";
import { autonomyTools, registrarCatalogoDaAutonomia } from "./autonomy.ts";
import { contactTools } from "./contacts.ts";
import { entityMemoryTools } from "./entity-memory.ts";
import { fiscalEmitTools } from "./fiscal-emit.ts";
import { entity360Tools } from "./entity-360.ts";
import { registryCrudTools } from "./registry-crud.ts";
import { referenceDataTools } from "./reference-data.ts";
import { whatsappTools } from "./whatsapp.ts";
import { whatsappHistoryTools } from "./whatsapp-history.ts";
import { documentoPdfTools } from "./documentos-pdf.ts";
// A via do técnico pelo WhatsApp (13/11/2026): à equipe (com o SIM) e o responsável de cada serviço.
import { viaDoTecnicoTools } from "./via-do-tecnico.ts";
import { relatorioTools } from "./relatorios.ts";
import { emailTools } from "./email.ts";
import { uiTools } from "./ui.ts";
import { memoryTools } from "./memory.ts";
import { learningTools } from "./learning.ts";
import { overviewTools } from "./overview.ts";
import { flowMacroTools } from "./flow-macros.ts";
import { commsTools } from "./comms-tools.ts";
import { biTools } from "./bi.ts";
import { bomTools } from "./bom.ts";
import { statusTools } from "./status-tools.ts";
import { bankingTools } from "./banking.ts";
import { financeRulesTools } from "./finance-rules.ts";
import { lancamentoTools } from "./lancamentos.ts";
import { fechamentoTools } from "./fechamento.ts";
import { caixaTools } from "./caixa.ts";
// Diárias de freelancers (28/09/2026): substituem as 5 de jornada, que nunca foram chamadas (D7).
import { diariasTools } from "./diarias.ts";
import { comissaoServicoTools } from "./comissao-servico.ts";
import { followupTools } from "./followups.ts";
import { condicaoPagamentoTools } from "./condicao-pagamento.ts";
// 27/10/2026: orçamento vira OS sem sinal, valor inteiro na conclusão (paridade com a tela).
import { converterSemSinalTools } from "./converter-sem-sinal.ts";
import { acompanhamentoTools } from "./acompanhamento.ts";
// operacional (07/10/2026): caixa de sugestões da agenda (listar, aceitar, descartar).
import { agendaSugestaoTools } from "./agenda-sugestoes.ts";
// financeiro (07/10/2026): anotações de Pix, estorno, cobrança formal e favorecido.
import { anotacaoTools } from "./anotacoes.ts";
import { estornoTools } from "./estorno.ts";
import { cobrancaTools } from "./cobrancas.ts";
import { favorecidoTools } from "./favorecidos.ts";
// fiscal e compras (07/10/2026): PDF da nota pelo WhatsApp; OC e cotação até o fim.
import { notaFiscalPdfTools } from "./nota-fiscal-pdf.ts";
import { comprasCicloTools } from "./compras-ciclo.ts";
// planos de manutenção (07/10/2026): planos, lembretes de revisão ao cliente (com o sim do dono) e métricas.
import { planosManutencaoTools } from "./planos-manutencao.ts";
// Dropbox (08/10/2026): buscar arquivos do barco, a pasta do barco e mandar um PDF para quem pede.
import { dropboxTools } from "./dropbox.ts";
// Comprovantes (F2, 11/10/2026): consultar o que o fluxo de comprovantes fez (só leitura).
import { comprovanteTools } from "./comprovantes.ts";
// Agrupar orçamentos (15/10/2026): listar os candidatos, agrupar e desagrupar (paridade com a tela).
import { agruparOrcamentosTools } from "./agrupar-orcamentos.ts";
// Agrupar OS (28/10/2026): listar as candidatas, agrupar e desagrupar ordens de serviço (paridade com a tela).
import { agruparOsTools } from "./agrupar-os.ts";
// Cobrar juntas (28/10/2026, Fase 0 do Fechar juntas): o saldo de várias OS executadas do mesmo cliente numa mensagem só.
import { cobrarJuntasTools } from "./cobrar-juntas.ts";
// Lembrete ANTES do vencimento (26/11/2026, dono "2. A"): a rotina receivable-reminders prepara e pede o "sim"; esta tool envia.
import { lembreteDeVencimentoTools } from "./lembrete-de-vencimento.ts";
// Lembrete da PROMESSA de pagamento (01/12/2026, cobrança fatia 4b): véspera e dia, na mesma rotina, com o "sim" do dono.
import { lembreteDePromessaTools } from "./lembrete-de-promessa.ts";
// Lembrete do SINAL do orçamento aprovado (01/12/2026): 2 dias úteis aguardando, com a chave Pix e o "sim" do dono.
import { lembreteDoSinalTools } from "./lembrete-do-sinal.ts";
// Régua de cobrança aprovada uma vez por cliente (02/12/2026): ligar (sempre com o "sim") e parar.
import { reguaDeCobrancaTools } from "./regua-de-cobranca.ts";
// O lote semanal da papelada (16/10/2026, secretário Passo 5): só pela pendência do comando *lote*.
import { papeladaTools } from "./papelada.ts";
// O cartão do retorno rápido (F2): só pela pendência do cartão
import { retornoSoPelaPendencia, retornoTools } from "./retorno.ts";
// O cartão do parceiro (retorno rápido, F4, P12.1): só pela pendência do cartão, nunca na lista do modelo
import { parceiroSoPelaPendencia } from "./parceiro.ts";
// Agenda de Produção, Fase 1 (24/10/2026): agenda_ver (a leitura com o texto pronto do banco) e as três que anotam o
// rascunho da conversa (os_planejar, material_informar, equipe_disponibilidade) — só o *grava* do dono grava.
import { agendaProducaoTools } from "./agenda-producao.ts";
// Histórico de documentos (16/11/2026): o que mudou, quem mudou, as versões e restaurar (paridade com a linha do tempo da tela).
import { historicoDocumentoTools } from "./historico-documento.ts";
// Conexão remota dos equipamentos (Pi do painel Victron), 04/12/2026.
import { equipamentosRemotosTools } from "./equipamentos-remotos.ts";
import { cancelarItemTools } from "./cancelar-item.ts";
// Previsão de caixa, fase 1 em sombra (09/12/2026): previsao_de_caixa, quem_cobrar e contas_da_semana (só leitura).
import { previsaoDeCaixaTools } from "./previsao-de-caixa.ts";
// Agente do WhatsApp HBR em sombra, etapa 1 (15/12/2026): ler e avaliar os rascunhos (nada é enviado).
import { agenteSombraTools } from "./agente-sombra.ts";
// Chave Pix e dados bancários só quando pedidos (17/12/2026): saíram do prompt fixo.
import { dadosParaReceberTools } from "./dados-para-receber.ts";
// Custo do anexo do fornecedor no e-mail (17/12/2026, item 8): listar, aprovar (com o "sim") e recusar a proposta de custo.
import { custoDoEmailTools } from "./custo-do-email.ts";

export type { ToolDef, ToolCtx, RiskLevel, Role } from "./registry.ts";

// Ordenadas por nome — ordem determinística é o que mantém o prefixo de tools
// estável entre turnos e permite cache hit no bloco de tools da Anthropic.
export const allTools: ToolDef[] = [
  ...clientTools,
  ...vesselTools,
  ...productTools,
  ...serviceOrderTools,
  ...condicaoPagamentoTools,
  ...converterSemSinalTools,
  ...agendaTools,
  ...financialTools,
  ...reportTools,
  ...purchasingTools,
  ...fiscalTools,
  ...quoteTools,
  ...quoteBuilderTools,
  ...crmTools,
  ...fieldOpsTools,
  ...routeOpsTools,
  ...soOpsTools,
  ...surveyOpsTools,
  ...routeDraftingTools,
  ...materialsOpsTools,
  ...autonomyTools,
  ...entity360Tools,
  ...registryCrudTools,
  ...referenceDataTools,
  ...contactTools,
  ...entityMemoryTools,
  ...fiscalEmitTools,
  ...whatsappTools,
  ...whatsappHistoryTools,
  ...acompanhamentoTools,
  ...documentoPdfTools,
  ...viaDoTecnicoTools,
  ...dropboxTools,
  ...relatorioTools,
  ...emailTools,
  ...uiTools,
  ...memoryTools,
  ...learningTools,
  ...overviewTools,
  ...flowMacroTools,
  ...commsTools,
  ...biTools,
  ...bomTools,
  ...statusTools,
  ...bankingTools,
  ...financeRulesTools,
  ...lancamentoTools,
  ...fechamentoTools,
  ...caixaTools,
  ...diariasTools,
  ...comissaoServicoTools,
  ...followupTools,
  // operacional (07/10/2026)
  ...agendaSugestaoTools,
  // financeiro (07/10/2026)
  ...anotacaoTools,
  ...estornoTools,
  ...cobrancaTools,
  ...favorecidoTools,
  // fiscal e compras (07/10/2026)
  ...notaFiscalPdfTools,
  ...comprasCicloTools,
  // planos de manutenção (07/10/2026)
  ...planosManutencaoTools,
  // comprovantes (11/10/2026)
  ...comprovanteTools,
  // agrupar orçamentos (15/10/2026)
  ...agruparOrcamentosTools,
  // agenda de produção (24/10/2026)
  ...agendaProducaoTools,
  // agrupar OS (28/10/2026)
  ...agruparOsTools,
  // cobrar juntas (28/10/2026)
  ...cobrarJuntasTools,
  // lembrete antes do vencimento com o "sim" do dono (26/11/2026)
  ...lembreteDeVencimentoTools,
  // lembrete da promessa de pagamento com o "sim" do dono (01/12/2026)
  ...lembreteDePromessaTools,
  // lembrete do sinal com o "sim" do dono (01/12/2026)
  ...lembreteDoSinalTools,
  // régua de cobrança (02/12/2026)
  ...reguaDeCobrancaTools,
  // o ditado do retorno rápido (F2)
  ...retornoTools,
  // histórico de documentos (16/11/2026)
  ...historicoDocumentoTools,
  // conexão remota dos equipamentos (04/12/2026)
  ...equipamentosRemotosTools,
  ...cancelarItemTools,
  // previsão de caixa em sombra (09/12/2026)
  ...previsaoDeCaixaTools,
  ...agenteSombraTools,
  // chave Pix e dados bancários só quando pedidos (17/12/2026)
  ...dadosParaReceberTools,
  // proposta de custo do anexo do fornecedor no e-mail (17/12/2026)
  ...custoDoEmailTools,
].sort((a, b) => a.name.localeCompare(b.name));

/**
 * (16/10/2026, secretário Passo 5) Tools que só rodam por uma pendência aberta por um comando determinístico — nunca
 * pelo modelo: ficam FORA de allTools (a lista que vai ao modelo, e o prefixo cacheado não muda) e entram só no mapa
 * de execução das pendências (approveAndExecutePendingAction).
 */
export const toolsSoPelaPendencia: ToolDef[] = [...papeladaTools, ...retornoSoPelaPendencia, ...parceiroSoPelaPendencia];

export const toolsByName: Record<string, ToolDef> = Object.fromEntries(
  [...allTools, ...toolsSoPelaPendencia].map((t) => [t.name, t]),
);

// set_tool_autonomy confere o nome contra o catálogo (19/11/2026). Injetado daqui porque autonomy.ts importar este
// arquivo seria ciclo (este importa autonomy.ts), e o ciclo daria TDZ em autonomyTools.
registrarCatalogoDaAutonomia(allTools);

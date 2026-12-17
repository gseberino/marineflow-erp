// O system prompt do assistente. Item 10 (17/12/2026): o texto mora em arquivos por assunto, em prompt/secoes/*
// (uma função por seção "════ TÍTULO ════"), e o bloco volátil em prompt/volatil.ts. Este arquivo só MONTA, na
// ordem de sempre — a ordem é parte do prompt (e do cache): mudar uma seção de lugar muda o texto que vai ao modelo.
// prompt/equivalencia_test.ts confere a saída byte a byte contra um snapshot.
//
// As chaves de app_settings que mudam o bloco estável (cada uma invalida o cache do estável uma vez ao ligar/desligar):
// - ai_confirmacao_pela_origem = 'ligada' (seguimento de 081e31dd, 08/12/2026): o prompt não fala de PIN; desligada (ou
//   ausente), cada frase é a de antes, byte a byte. Várias seções (o `semPin` delas).
// - comprovante_fluxo = 'dono' + comprovante_conversa = 'on': a linha dos CMPs (secoes/financeiro.ts) e o adendo do
//   WhatsApp (volatil.ts).
// - item_cancelado = 'on': o "tirar item" pelo porquê (secoes/orcamento.ts) e o reativar (secoes/os-e-cadastros.ts).
// - email_anexo_custo em 'sombra' ou 'ligado': a linha do custo do anexo do e-mail (secoes/os-e-cadastros.ts).
// - memoria_cliente = 'on' (item 9, 17/12/2026): as linhas novas da seção MEMÓRIA (secoes/memoria.ts).
// - os valores da empresa e a alíquota do imposto (secoes/empresa-e-permissoes.ts).
import type { ClaudeTextBlock } from "./anthropic.ts";
import type { PromptRuntimeCtx } from "./prompt/tipos.ts";
import { buildVolatileBlock } from "./prompt/volatil.ts";
import * as agenda from "./prompt/secoes/agenda.ts";
import * as agendaProducao from "./prompt/secoes/agenda-producao.ts";
import * as cartaoDoRetorno from "./prompt/secoes/cartao-do-retorno.ts";
import * as cobranca from "./prompt/secoes/cobranca.ts";
import * as comportamento from "./prompt/secoes/comportamento.ts";
import * as compras from "./prompt/secoes/compras.ts";
import * as conversas from "./prompt/secoes/conversas.ts";
import * as crm from "./prompt/secoes/crm.ts";
import * as empresa from "./prompt/secoes/empresa-e-permissoes.ts";
import * as envios from "./prompt/secoes/envios.ts";
import * as financeiro from "./prompt/secoes/financeiro.ts";
import * as fiscal from "./prompt/secoes/fiscal.ts";
import * as freelancers from "./prompt/secoes/freelancers.ts";
import * as memoria from "./prompt/secoes/memoria.ts";
import * as orcamento from "./prompt/secoes/orcamento.ts";
import * as osECadastros from "./prompt/secoes/os-e-cadastros.ts";
import * as whatsapp from "./prompt/secoes/whatsapp.ts";

export type { PromptRuntimeCtx };

/**
 * Bloco ESTÁVEL do system prompt: persona, regras, fluxos, tabela de status,
 * permissões por cargo e settings da empresa. Não contém data/hora nem nada
 * que mude a cada turno — é o que fica marcado com cache_control ephemeral.
 *
 * Linguagem suavizada em relação à versão Gemini original: "PROIBIÇÃO TOTAL",
 * "ZERO EXCEÇÕES" e "REGRA ABSOLUTA" viraram instruções diretas — Claude segue
 * instrução literal e o tom agressivo estava disparando present_options demais.
 *
 * 26/09/2026 (Frente C, decisão do dono): saíram daqui os itens da PARCERIA que mandavam usar
 * record_routine, list_routines, propose_automation, confirm_automation e get_autonomy_report
 * (nenhum uso em ~7 semanas de auditoria) e os passos de ORDEM DE COMPRA do playbook de
 * aprovação (create_purchase_order_from_so) e da cotação (create_purchase_order_from_quote) —
 * o dono não usa OC de verdade; as OCs do banco são teste. As tools continuam existindo e
 * entram no turno quando o usuário diz o nome. Toda tool citada aqui tem de estar no perfil,
 * ser de risco alto ou estar em SO_PELA_REDE (perfil-operacao.ts) — prompt-ferramentas_test.ts.
 */
// 15/10/2026 (secretário, Passo 0b): as regras do WhatsApp vão para o TOPO do bloco estável — no
// fim do volátil, depois de ~69k tokens de instruções, perdiam para "formate em markdown" e
// "termine com um próximo passo", e as respostas saíam longas, com duas perguntas e bastidores.
// O bloco continua byte-idêntico entre os canais (o cache é compartilhado): a seção diz a si mesma
// quando vale, e o volátil de cada canal só aponta para ela (WhatsApp) ou libera o markdown (painel).
//
// Cada seção termina na sua linha em branco; o "\n" do join é a quebra que fecha essa linha.
function buildStableBlock(settings: Record<string, string>): string {
  return [
    comportamento.abertura(),
    whatsapp.comoResponderNoWhatsapp(),
    comportamento.diretrizes(settings),
    comportamento.parceria(),
    agenda.agendaETarefas(),
    agendaProducao.agendaDeProducao(),
    orcamento.montarOrcamento(),
    comportamento.planoAntesDeExecutar(),
    osECadastros.orcamentosVsOrdens(settings),
    osECadastros.ativos(),
    orcamento.montarNaMao(settings),
    envios.fluxoDeEnvio(),
    orcamento.aprovacaoDeOrcamento(settings),
    financeiro.financeiro(settings),
    financeiro.fechamentoEInadimplencia(settings),
    cobranca.cobrancaEFollowUp(),
    financeiro.financeiroDaTela(),
    fiscal.emitirNfe(settings),
    fiscal.notasFiscais(),
    memoria.memoriaSobreEntidades(settings),
    conversas.deQuemEEsteNumero(),
    financeiro.gastoETempoNaOs(),
    freelancers.diariasDeFreelancers(),
    osECadastros.duplicarOs(),
    osECadastros.agruparOrcamentos(),
    osECadastros.agruparOs(),
    cobranca.cobrarJuntas(),
    osECadastros.historicoDeDocumentos(settings),
    osECadastros.retratoDaEntidade(),
    conversas.historicoDeConversas(),
    conversas.ajudarAResponder(settings),
    conversas.acompanharConversa(),
    comportamento.autonomia(settings),
    cartaoDoRetorno.cartaoDoRetorno(settings),
    agenda.tecnicoEmCampo(),
    crm.manutencaoPreventiva(),
    compras.cotacaoAFornecedores(),
    agenda.lembretesParaOUsuario(settings),
    envios.agendamentoDeWhatsapp(),
    comportamento.desambiguacao(),
    comportamento.qualidadeDasRespostas(),
    envios.portaoDeComunicacao(),
    envios.exemplosDeMensagem(),
    conversas.manejoDeResposta(),
    empresa.configuracoesDaEmpresa(settings),
    empresa.permissoes(),
    memoria.notasDeMemoria(),
    comportamento.proatividade(),
  ].join("\n");
}

/**
 * Monta os dois blocos do system prompt do agente principal: [ESTÁVEL com
 * cache_control, VOLÁTIL sem]. Ordem de renderização no request final é
 * tools → system → messages (ver anthropic.ts / agent.ts).
 */
export function buildSystemBlocks(settings: Record<string, string>, ctx: PromptRuntimeCtx): ClaudeTextBlock[] {
  return [
    // TTL padrão de 5 minutos. NÃO trocar por "1h" — foi testado e sai mais caro.
    //
    // A ideia parecia boa: o prefixo é de ~69k tokens e o cache expirava entre as mensagens do
    // dono. Mas a simulação sobre 20 dias de histórico real (agrupando as chamadas por turno e
    // medindo o intervalo ENTRE turnos) mostrou o oposto: US$ 15,03 com 5 min contra US$ 15,15
    // com 1 h. O TTL longo salvaria 22 cache misses e encareceria 33.
    //
    // A razão é o padrão de uso: a maior parte dos misses vem de turnos separados por MAIS de
    // uma hora, que TTL nenhum alcança — e para esses a gravação passaria de +25% para +100%
    // da entrada, quadruplicando o custo justamente nos casos que não têm salvação.
    //
    // A lição: com prefixo grande, o caro é a GRAVAÇÃO, não a expiração. O caminho para baratear
    // o miss é encolher o prefixo (Fases 1, 2, 4 e 5 do plano), não estender o cache.
    { type: "text", text: buildStableBlock(settings), cache_control: { type: "ephemeral" } },
    { type: "text", text: buildVolatileBlock(ctx, settings) },
  ];
}

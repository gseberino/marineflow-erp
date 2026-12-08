// Como um turno do modelo vira mensagem no WhatsApp e estado da sessão — o MESMO para os dois
// provedores do agente (OpenRouter, que roda o loop na edge, e Claude Max, que roda no gateway
// local). Extraído de ai-agent/index.ts em 03/10/2026 sem mudar o texto nem o metadata.
import type { FluxoQueFalou, OptionsData, Proposal } from "./agent.ts";
import { formatOptionsAsNumberedText, notaDeConfirmacao } from "./whatsapp-channel.ts";

/**
 * O erro como o dono deve ler (15/10/2026): erro técnico cru ("Falha ao chamar a Anthropic API",
 * "HTTP 530", "violates check constraint", um uuid) vira uma frase em português; erro de negócio
 * ("A cotação COT-00012 está fechada") passa como veio. O texto cru continua no log e na pendência
 * (ai_operator_pending_actions.result) — quem chama registra antes de trocar.
 */
const MARCAS_TECNICAS = [
  /\bHTTP\s*\d{3}\b/i, /\bPGRST\d*/i, /\bviolates\b/i, /\bconstraint\b/i, /\brelation\s+"/i, /\bcolumn\s+"/i,
  /\bsyntax error\b/i, /\bTypeError\b/, /\bJWT\b/i, /\bfetch failed\b/i, /\bAnthropic\b/i, /\bOpenRouter\b/i,
  // 29/10/2026: "invalid input syntax for type uuid: …" chegava cru (o número da OS no lugar do id), e a página de erro
  // do provedor ("<html>…503 Service Temporarily Unavailable…")
  /\binvalid input syntax\b/i, /<html\b/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
];
export const ERRO_DO_SISTEMA_PARA_O_DONO = "não consegui concluir agora (erro do sistema, já anotado). Tente de novo em instantes.";

export function erroParaODono(erro: unknown): string {
  // Erro que não é texto (objeto do banco, do provedor) é técnico por natureza.
  if (typeof erro !== "string" || !erro.trim()) return ERRO_DO_SISTEMA_PARA_O_DONO;
  return MARCAS_TECNICAS.some((m) => m.test(erro)) ? ERRO_DO_SISTEMA_PARA_O_DONO : erro;
}

export interface DesfechoDoTurno {
  error?: string;
  options?: OptionsData;
  proposal?: Proposal;
  /** 11/10/2026: o fluxo de comprovantes já mandou a pergunta do CMP — o assistente não manda nada. */
  fluxo?: FluxoQueFalou;
  texto: string;
  /** "Conferido pelo sistema" (aprovação em lote, 29/10/2026): as gravações diretas que falharam neste turno. */
  conferido?: string;
  /**
   * Aviso do sistema que vai no TOPO, qualquer que seja o desfecho (29/10/2026): o Claude Max caiu no meio do turno depois
   * de já ter feito algo (avisoDoTurnoInterrompido) — o cartão ou a lista que ficaram ainda chegam, com o aviso em cima.
   */
  aviso?: string;
}

/**
 * A linha fixa que vai abaixo da frase do assistente no cartão (aprovação em lote, Fase 1, 29/10/2026). O modelo costuma
 * prometer o passo seguinte ("depois que você aprovar, eu troco as linhas"), e nada cumpre essa promessa até a Fase 5
 * (retomada, decisão 6 do dono): a linha desmente a promessa sem precisar adivinhá-la.
 */
export const LINHA_SEM_RETOMADA = "_Depois do sim, o assistente não continua sozinho: peça o próximo passo._";

/**
 * A frase do assistente para ir acima do cartão de confirmação, com a linha fixa. Até 29/10/2026 ela era descartada: 12
 * das 15 frases do Max que explicavam a fila ("este é o 1º de 10") nunca chegaram ao dono. No WhatsApp vai curta (até
 * `limite` caracteres, cortada no fim de uma frase ou palavra); no painel cabe inteira. "" = o modelo não escreveu nada.
 */
export function textoAcimaDoCartao(texto: string | null | undefined, limite = 280): string {
  let t = String(texto ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!t) return "";
  if (t.length > limite) {
    const trecho = t.slice(0, limite);
    const fimDeFrase = Math.max(trecho.lastIndexOf(". "), trecho.lastIndexOf("! "), trecho.lastIndexOf("? "), trecho.lastIndexOf("\n"));
    const cortado = fimDeFrase >= limite / 2 ? trecho.slice(0, fimDeFrase + 1) : trecho.replace(/\s+\S*$/, "");
    t = `${cortado.replace(/[\s.,;:!?]+$/, "")}…`;
  }
  return `${t}\n${LINHA_SEM_RETOMADA}`;
}

export function respostaDoTurnoNoWhatsApp(
  d: DesfechoDoTurno,
  metadata: Record<string, any>,
  /** A pendência desta conversa que ainda espera resposta (pendenciaQueSegueEsperando). */
  pendenciaViva: { title: string; risk_level?: string | null; action_name?: string | null } | null = null,
  /** Confirmação pela origem (seguimento de 081e31dd): o turno é do dono com a chave ligada; o rodapé sem PIN. */
  semPin = false,
): { replyText: string; metadata: Record<string, any> } {
  // O turno passou pelo modelo: a pendência herdada (se havia) deixou de valer aqui — os ramos
  // abaixo zeram ou trocam pending_confirm_action_id, e a marca de herança vai junto.
  const novo: Record<string, any> = { ...metadata, pendencia_herdada: false };
  let replyText: string;
  // "Conferido pelo sistema" (29/10/2026): no fim da resposta; antes do cartão e da lista, que terminam no "como responder".
  // O aviso do turno interrompido vai no topo de tudo.
  const juntar = (...partes: Array<string | null | undefined>) => partes.filter((p) => p && p.trim()).join("\n\n");
  const textoOuOk = d.texto || (d.aviso ? "" : "Ok.");

  if (d.error) {
    // ⚠️ fica para erro e risco; o erro técnico cru não chega ao dono (erroParaODono).
    const paraODono = erroParaODono(d.error);
    if (paraODono !== d.error) console.warn("[whatsapp] erro do turno (cru):", d.error);
    replyText = juntar(d.aviso, `⚠️ ${paraODono}`, d.conferido);
    novo.pending_confirm_action_id = null;
  } else if (d.options) {
    replyText = juntar(d.aviso, d.conferido, formatOptionsAsNumberedText(d.options.question, d.options.options));
    novo.pending_options = d.options.options;
    novo.pending_confirm_action_id = null;
  } else if (d.proposal) {
    // Cartão de confirmação sem ⚠️ (15/10/2026): o ícone dos erros em toda confirmação (67 em 30
    // dias) tirava o peso do aviso de verdade. O título em negrito é a pergunta.
    // 29/10/2026: a frase do assistente vem em cima, com a linha fixa (textoAcimaDoCartao).
    replyText = juntar(
      d.aviso,
      textoAcimaDoCartao(d.texto),
      d.conferido,
      `*${d.proposal.title}*\n${d.proposal.summary_markdown}${notaDeConfirmacao(d.proposal.risk_level, semPin)}`,
    );
    novo.pending_confirm_action_id = d.proposal.pending_action_id;
    novo.pin_attempts = 0;
    novo.pending_options = null;
  } else if (d.fluxo) {
    // A resposta ao dono é a mensagem do fluxo (a linha "anotei o que você disse" e a pergunta do CMP
    // ou o resumo): texto vazio não é enviado (enviarComRegistro). As referências de pendência e de
    // opções ficam como estavam — este turno não decidiu nenhuma delas.
    replyText = "";
  } else if (
    // Retorno F4 (P12.1): o cartão do parceiro vive 24 h como o da F2, com o mesmo ponteiro
    (pendenciaViva?.action_name === "retorno_executar_cartao" || pendenciaViva?.action_name === "parceiro_executar_cartao") &&
    metadata.pending_confirm_action_id
  ) {
    // Retorno F2 (P3.4): o cartão vive 24 h. O "⏳" em todo turno seria um toque escondido em toda conversa. O ponteiro fica
    // como está: cair no último ramo o zeraria, e o *sim <PIN>* do cartão não acharia mais a pendência. A carona avisa.
    replyText = juntar(d.aviso, textoOuOk, d.conferido);
  } else if (pendenciaViva && metadata.pending_confirm_action_id) {
    // Conversa no meio de uma pendência viva (05/10/2026): a referência fica, e o dono vê que ela
    // ainda espera. Como na pendência herdada: "não" cancela, "sim <PIN>" aprova, e "sim" sem PIN
    // a mostra de novo em vez de executar — o "sim" pode ser resposta a outra coisa.
    replyText = juntar(
      d.aviso,
      textoOuOk,
      d.conferido,
      `⏳ Ainda espera a sua resposta: *${pendenciaViva.title}*.${notaDeConfirmacao(pendenciaViva.risk_level, semPin)}`,
    );
    novo.pendencia_herdada = true;
  } else {
    replyText = juntar(d.aviso, textoOuOk, d.conferido);
    novo.pending_confirm_action_id = null;
  }
  return { replyText, metadata: novo };
}

import type { RiskLevel } from "./tools/registry.ts";

/**
 * Política de autonomia item-a-item (Onda 2).
 *
 * O dono libera ações específicas para o agente executar sozinho gravando
 * `app_settings.ai_autonomy_<nome_da_tool> = 'auto'`. Qualquer outro valor (ou ausência)
 * mantém o comportamento padrão: ação sensível pede confirmação.
 *
 * Fica em módulo próprio porque é usado tanto pelo loop do agente quanto pelas tools que
 * leem/alteram a configuração — importar um do outro criaria ciclo.
 */

/**
 * TETO RÍGIDO — estas ações NUNCA rodam sozinhas, mesmo que a chave seja gravada no banco.
 * Critério: mexe em dinheiro ou em nota fiscal, fala com quem é de fora ou é destrutivo/difícil
 * de desfazer. Autonomia se conquista nas ações internas e reversíveis; aqui a confirmação
 * humana é permanente por decisão de projeto.
 */
export const NEVER_AUTONOMOUS = new Set<string>([
  "retorno_responder_caso",
  // Retorno F3 (P7 e P8): o ORÇ do caso só nasce com PIN. create_quote_from_items em sessão não amarrada segue direto, porque
  // é low e isAutonomyGranted devolve true antes de olhar aqui.
  "retorno_orcar_caso",
  "retorno_cadastrar_unidade",
  "create_quote_from_items",
  // Revisão da F3: com a sessão amarrada, abrir orçamento por aqui é a mesma porta. Sem amarra segue direto, pelo mesmo motivo do de cima.
  "create_service_order",
  "register_payment",
  "register_deposit_and_convert",
  "receive_purchase_order",
  "cancel_service_order",
  "reopen_service_order",
  // Macros de fluxo (Onda 2b): approve_quote_full move dinheiro (chama o convert); o batch de
  // cobrança dispara muitos envios de uma vez — o dono escolheu SEMPRE confirmar o lote.
  "approve_quote_full",
  "send_bulk_collection_reminders",
  // Mensagem agendada para outra pessoa (decisão do dono, 05/10/2026): "sempre com confirmação,
  // para garantir que esteja tudo correto" — nome, número e dia conferidos antes de valer.
  "schedule_whatsapp_message",
  // Confiança Graduada (comms, Fase 3): cobrança individual NUNCA vira autônoma (dinheiro +
  // sensível). Das mensagens a quem é de fora, só o follow-up de OS (send_service_order_link)
  // NÃO está aqui, de propósito — o dono PODE liberá-lo via set_tool_autonomy, e desde
  // 26/09/2026 só no formato 'link': o PDF fica em NEVER_AUTONOMOUS_WHEN, logo abaixo.
  // O pedido de cotação a fornecedor (send_supplier_quote_request) era liberável até
  // 24/11/2026; por decisão do dono entrou na lista (está no fim, com os outros do mesmo dia).
  "send_collection_reminder",
  // "Deixar a IA acompanhar" (Fase 1, copiloto por 30 dias — decisão do dono de 30/08/2026):
  // é a IA falando com TERCEIRO em nome da empresa. Autonomia por tipo só na Fase 3, e aí
  // sai daqui de propósito, com a promoção/demoção do dossiê.
  "followup_send_touch",
  // financeiro (07/10/2026): estorno mexe em dinheiro (a conta volta a dever) — sempre com o "sim".
  "estornar_pagamento",
  // Aprovar propostas de lançamento cria receita/despesa e liga cliente (leva 8, decisão do dono de 23/10/2026,
  // "pelo recomendado"): mexe em dinheiro, então SEMPRE com o "sim" — com ou sem cliente confirmado.
  "aprovar_propostas_de_lancamento",
  // "Este Pix paga…" (revisão da leva 8, 23/10/2026, decisão do dono "pelo recomendado"): dá baixa em contas a receber
  // com o dinheiro do extrato — e o "parece pagar" que o propõe usa o cliente SUGERIDO da entrada, que pode ser só o
  // pagador conhecido (que pede o SIM). Mexe em dinheiro: SEMPRE com o "sim", sobre as contas e os valores.
  "aplicar_pix_em_contas",
  // fiscal e compras (07/10/2026): o PDF da nota ao cliente é arquivo com valores e dados fiscais
  // a terceiro, que não se desfaz; excluir OC é destrutivo. Sempre com o "sim".
  "send_fiscal_pdf_to_client",
  "delete_purchase_order",
  // planos de manutenção (07/10/2026): lembrete de revisão é mensagem a CLIENTE em nome da empresa —
  // decisão do dono: sempre com o "sim" dele antes.
  "enviar_lembrete_de_revisao",
  "send_maintenance_reminder_now",
  // lembrete antes do vencimento (26/11/2026, dono "2. A"): mensagem a CLIENTE, com valor — sempre com o "sim" dele.
  "enviar_lembrete_de_vencimento",
  // lembrete da promessa de pagamento (01/12/2026): mensagem a CLIENTE, com valor — sempre com o "sim" dele.
  "enviar_lembrete_de_promessa",
  // lembrete do sinal (01/12/2026): mensagem a CLIENTE, com valor e chave Pix — sempre com o "sim" dele.
  "enviar_lembrete_do_sinal",
  // Folha de comissão do técnico (04/12/2026, revisão): lançar comissão é dinheiro do técnico, e o resumo vai a ele com
  // valor — sempre com o "sim" do dono, mesmo que alguém grave autonomia para elas. (O envio a si mesmo é low e roda direto.)
  "lancar_comissao_servico",
  "enviar_folha_comissao",
  // régua de cobrança (02/12/2026, dono: "libera a exceção; quero começar a trabalhar com cobrança automática"): os 3
  // passos saem sem "sim" a cada envio — a EXCEÇÃO é essa, e só porque o "sim" em ligar a régua vale por eles. Ligar,
  // então, nunca é autônomo.
  "ligar_regua_de_cobranca",
  // agrupar orçamentos (15/10/2026): cancela os originais e desliga o link do cliente (agrupar), ou cancela o
  // agrupado e perde o que foi editado nele (desagrupar). E a autonomia pularia o resumo — que é onde o
  // reprovado vira a PERGUNTA ao dono. Sempre com o "sim".
  "agrupar_orcamentos",
  "desagrupar_orcamento",
  // agrupar OS (28/10/2026): cancela as originais e muda recebíveis, cobranças e tarefas de OS (agrupar), ou cancela
  // a agrupada e devolve tudo (desagrupar) — e a autonomia pularia o resumo, onde o impedimento vira recusa. Sempre com o "sim".
  "agrupar_os",
  "desagrupar_os",
  // cobrar juntas (28/10/2026): cobrança a CLIENTE com o saldo de várias OS — como send_collection_reminder, nunca
  // autônoma (dinheiro + sensível); e a autonomia pularia o resumo, onde a trava (genérico, Pix esperando) vira recusa.
  "cobrar_juntas",
  // quem paga por um cliente (leva 8, 22/10/2026): é o SIM do dono que faz o pagador valer — decisão dele: sempre com
  // o "sim", sobre o resumo resolvido (quem pagou, o cliente, a relação).
  "guardar_pagador_do_cliente",
  // Retorno F4 (P12.1): o cartão do parceiro liga cliente a parceiro e manda mensagem ao parceiro. Só pela pendência, com PIN.
  "parceiro_executar_cartao",
  // histórico de documentos (16/11/2026): restaurar muda itens, valores e total do orçamento/OS (e as parcelas a receber), e
  // a autonomia pularia o resumo — onde a simulação mostra o que muda, o que não se desfaz e a nova assinatura. Sempre com o "sim".
  "restaurar_documento",
  // item cancelado, F5 (04/12/2026): cancelar/reativar item mexe no total, nas contas a receber, no desconto, no imposto e na
  // comissão; a autonomia pularia o cartão da simulação. Sempre com o "sim".
  "cancelar_item_do_orcamento",

  // ─── Pacote 1 do assistente, S2 (24/11/2026) ───────────────────────────────────────────────────────────────────────
  // Oito ações que ainda eram liberáveis e deixam de ser. isAutonomyGranted não olha o nível do risco: com a chave
  // 'auto' gravada, até ação de risco alto rodava sem o "sim" e sem o PIN. Não havia nenhuma chave ai_autonomy_*
  // gravada (conferido em 24/11/2026), então nada muda no dia a dia: a mudança só fecha a porta.
  //
  // Nota fiscal (24/11/2026): NF-e e NFS-e emitidas vão à SEFAZ e à prefeitura e não se desfazem. Sempre com o "sim".
  "emit_fiscal_note",
  "emit_fiscal_service_note",
  // Dinheiro (24/11/2026): conciliar dá baixa na conta com a linha do extrato (e, no sinal, aprova o orçamento e abre
  // a OS); cancelar lançamento tira a receita ou a despesa do resultado. Sempre com o "sim".
  "conciliar_transacao",
  "cancelar_lancamento",
  // Pedido de cotação a fornecedor (decisão do dono de 24/11/2026): é a empresa falando com quem é de fora. Era
  // liberável pela Confiança Graduada; não é mais.
  "send_supplier_quote_request",
  // Favorecido (24/11/2026): a troca de chave Pix ou de conta muda para onde vai o dinheiro. Sempre com o "sim".
  "alterar_favorecido",
  // Mensagem livre a terceiro (24/11/2026): o dono confere para quem vai, o número e o texto. Com a chave 'auto', o
  // envio pularia o "sim" e o PIN de quando a mensagem vai a cliente.
  "send_whatsapp_message",
  // Defesa (24/11/2026): liberar autonomia é, ela própria, ação forte ("sim" e PIN). Com a chave 'auto' nela, o
  // assistente liberaria as outras sem o dono ver. Hoje já fica fora do WhatsApp e do perfil enxuto; aqui é o teto.
  "set_tool_autonomy",
  // Custo do anexo do fornecedor (17/12/2026, item 8): o custo do produto e a despesa na OS saem de documento de TERCEIRO;
  // sempre com o "sim" do dono, nunca liberável.
  "aprovar_proposta_de_custo",
]);

/**
 * TETO RÍGIDO POR ARGUMENTO — a mesma ação pode ser liberável num modo e nunca em outro.
 * true = este pedido NUNCA roda sozinho, mesmo com a chave 'auto' gravada.
 *
 * send_service_order_link (decisão do dono, 26/09/2026): só o formato 'link' continua
 * liberável pela Confiança Graduada. O formato 'pdf_e_link' — o PADRÃO — manda ao cliente um
 * arquivo com preço, dados bancários e a chave PIX, que não se desfaz: sempre com o "sim".
 * Sem `formato`, vale o padrão da tool (o PDF), então trava. Qualquer valor que não seja
 * exatamente "link" (depois de tirar espaço e maiúscula) também trava: errar para o lado da
 * confirmação custa um "sim"; errar para o outro lado manda o PDF sem ninguém ver.
 * A tool normaliza igual (formatoDoEnvio em tools/whatsapp.ts) e o teste confere.
 *
 * Frase escrita pelo assistente (acabamento da leva A do pacote 1, 24/11/2026): no formato 'link', `custom_message`
 * substitui o texto padrão. Com a liberação gravada, essa frase ia ao cliente sem cartão: texto livre para fora sem
 * ninguém ler. É a mesma regra que a mensagem livre já segue (send_whatsapp_message nunca roda sozinha; no S1, motivo
 * de risco trava a autonomia): texto livre para fora sempre passa pelo cartão. A liberação continua valendo para o
 * link com o texto padrão. Frase vazia ou só com espaços não é frase (a tool manda o texto padrão); o que não é texto
 * a tool ignoraria, e aqui trava: errar para o lado do "sim" custa um "sim".
 */
export const NEVER_AUTONOMOUS_WHEN: Record<string, (args: Record<string, unknown> | undefined) => boolean> = {
  // Retorno F4 (P12.1): o destino parceiro trava em qualquer formato (a tool normaliza igual, destinoDoEnvio).
  send_service_order_link: (args) =>
    String(args?.formato ?? "").trim().toLowerCase() !== "link" || String(args?.destino ?? "").trim().toLowerCase() === "parceiro" ||
    trazFraseLivre(args?.custom_message),
};

/** O pedido traz frase escrita pelo assistente? Ausente, nula, vazia ou só com espaços = não traz. */
function trazFraseLivre(frase: unknown): boolean {
  if (frase === undefined || frase === null) return false;
  return typeof frase === "string" ? frase.trim() !== "" : true;
}

/** Explicação da trava por argumento, para o que o agente diz ao liberar/listar autonomia. */
export const EXPLICACAO_DA_TRAVA_POR_ARGUMENTO: Record<string, string> = {
  send_service_order_link:
    "Só o envio de 'só o link' ao cliente, com o texto padrão, pode agir sozinho. Com frase escrita pelo assistente, pede confirmação SEMPRE — texto livre para fora passa pelo cartão. O PDF anexado ao cliente (o padrão) pede confirmação SEMPRE — leva preço e PIX num arquivo que não se desfaz. E tudo o que vai ao parceiro também.",
};

/** Prefixo das chaves em app_settings. */
export const AUTONOMY_PREFIX = "ai_autonomy_";

export function autonomyKey(toolName: string): string {
  return `${AUTONOMY_PREFIX}${toolName}`;
}

/**
 * true = pode executar direto (sem card/"sim").
 *
 * `args` são os argumentos DESTA chamada — sem eles, uma ação com trava por argumento é
 * tratada pelo pior caso (não roda sozinha).
 */
export function isAutonomyGranted(
  toolName: string,
  effectiveRisk: RiskLevel,
  settings: Record<string, string> | undefined,
  args?: Record<string, unknown>,
): boolean {
  if (effectiveRisk === "low") return true; // já é execução direta por natureza
  if (NEVER_AUTONOMOUS.has(toolName)) return false;
  if (NEVER_AUTONOMOUS_WHEN[toolName]?.(args)) return false;
  return String(settings?.[autonomyKey(toolName)] ?? "").trim().toLowerCase() === "auto";
}

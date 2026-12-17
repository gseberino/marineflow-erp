// Perfil "operacao" de ferramentas do agente — o que entra em TODO turno quando
// app_settings.ai_tool_profile = 'operacao' (_shared/ai/agent.ts, aplicarPerfilDeTools).
//
// DE ONDE VEIO (D18, decisão do dono de 17/09/2026): as 194 tools custavam ~35 mil tokens por
// chamada e 138 nunca tinham sido usadas. O perfil = as tools usadas nos últimos 60 dias de
// auditoria (ai_operator_audit) mais as essenciais do dia a dia. Além desta lista, o turno
// recebe sempre as tools de risco ALTO (o sino precisa encontrá-las) e qualquer tool cujo nome
// apareça no pedido do usuário.
//
// POR QUE A LISTA SAIU DO BANCO (26/09/2026): ela morava em app_settings.ai_tool_profile_operacao,
// editada à mão, e nada a cruzava com o prompt. Resultado: 32 ferramentas que o prompt ENSINAVA
// estavam escondidas pelo perfil, e o modelo, ao obedecer o prompt, recebia "Tool desconhecida"
// — aconteceu em 25/09 com send_document_pdf_to_self ("me manda o PDF do orçamento"). Com a lista
// no código, prompt-ferramentas_test.ts cruza prompt × perfil × SO_PELA_REDE e o descompasso
// quebra o teste antes do deploy, não a conversa do dono. O banco guarda só o liga/desliga (a
// chave velha continua lá, marcada SEM EFEITO, só para uma volta a versão antiga da edge).
//
// CUSTO DE ACRESCENTAR: cada tool daqui custa ~256 tokens por chamada, mas fica no prefixo em
// cache (paga ~10% disso). O que NÃO pode é a lista variar por mensagem: o bloco de tools é o
// começo do prompt cacheado, e um conjunto que muda a cada assunto dá cache miss em toda chamada.
// Por isso é lista FIXA, e a mudança vale no deploy seguinte da edge (antes: em até 5 minutos).
//
// Ordem dos nomes aqui não importa: quem decide a ordem enviada ao modelo é allTools (ordenada
// por nome em tools/index.ts), que é o que mantém o prefixo estável.

/** Ferramentas do perfil de operação. Agrupadas por assunto só para leitura. */
export const PERFIL_OPERACAO: ReadonlySet<string> = new Set([
  // — O ditado do retorno rápido (F2): o dono dita a resposta de um caso do cartão. Ler o caso fica em SO_PELA_REDE. —
  "retorno_responder_caso",
  // — O orçamento pelo cartão (Retorno F3, P8.3). Fora de PERFIL_ADMIN (teto de 113): o dono chega pela ferramenta_extra. A
  //   consulta é leitura e roda direto; as duas de escrita viram pendência pela rede. O prompt as ensina (ORÇAMENTO PELO CARTÃO). —
  "consultar_proposta_do_caso",
  "retorno_orcar_caso",
  "retorno_cadastrar_unidade",
  // — Montar e editar orçamento/OS (o grosso do uso real) —
  "create_quote_from_items",
  "create_service_order",
  "get_service_order",
  "list_service_orders",
  "add_service_order_item",
  "add_service_to_order",
  "add_material_to_order",
  "add_kit_to_order",
  "edit_service_order_item",
  "remove_service_order_item",
  "cancelar_item_do_orcamento", // item cancelado, F5 (04/12/2026): a pedido do cliente, fica riscado (pede o sim)
  "apply_service_order_discount",
  "set_service_order_charges",
  "definir_condicao_pagamento", // 05/10/2026: condição de pagamento de orçamento existente
  "acompanhar_conversa", "listar_acompanhamentos", "parar_acompanhamento", // 06/10/2026: acompanhar conversa
  "update_service_order_status",
  "update_service_order_notes",
  "update_quote_status",
  "converter_sem_sinal", // 27/10/2026: orçamento vira OS sem sinal, tudo na conclusão (pede o "sim")
  "duplicate_service_order",
  // 15/10/2026 (pedido do dono): agrupar orçamentos conversando — listar os candidatos (leitura), agrupar e
  // desagrupar (pedem o "sim"). No perfil enxuto do admin ficam FORA de PERFIL_ADMIN (teto de 113, que não
  // sobe sem o dono): o admin alcança as três pela ferramenta_extra — a leitura roda direto (listar_, pelo
  // nome) e as duas de escrita viram pendência, como já seriam à vista.
  "listar_orcamentos_para_agrupar",
  "agrupar_orcamentos",
  "desagrupar_orcamento",
  // 28/10/2026 (pedido do dono): agrupar OS conversando — as mesmas três, para ordens de serviço. Também FORA de
  // PERFIL_ADMIN (teto): o admin alcança pela ferramenta_extra (a leitura roda direto; as duas de escrita pedem o "sim").
  "listar_os_para_agrupar",
  "agrupar_os",
  "desagrupar_os",
  // 28/10/2026 (Fase 0 do Fechar juntas): cobrar numa mensagem só o saldo de várias OS executadas do mesmo cliente — e, desde
  // 25/11/2026, tudo que o cliente tem em aberto (só com o cliente, sem as OS). É de
  // risco alto (entraria de todo jeito no turno); fica aqui para o perfil dizer o que ensina. FORA de PERFIL_ADMIN (teto):
  // o admin alcança pela ferramenta_extra e vira pendência, como seria à vista.
  "cobrar_juntas",
  "get_service_order_margin",
  "get_os_profitability",
  "present_options",
  "size_dc_cable",

  // — Catálogo e cadastros (buscar, criar e corrigir) —
  "search_products",
  "search_products_batch",
  "search_services",
  "get_product_price_history",
  "create_product",
  "update_product",
  "search_clients",
  "create_client",
  "update_client",
  "search_vessels",
  "create_vessel",
  "update_vessel",
  "search_suppliers",
  "create_supplier",
  "list_reference_data",

  // — Cotação a fornecedor, estoque e compras —
  "get_purchase_needs",
  "suggest_suppliers",
  "create_quote_request",
  "read_supplier_messages",
  "record_quote_response",
  "get_quote_comparison",
  "apply_quote_price",
  "list_pending_pos",
  "list_low_stock",
  "register_stock_entry",

  // — Financeiro do dia a dia (recebíveis, contas, cobrança, resultado) —
  "create_receivable",
  "create_payable",
  "update_receivable",
  "update_payable",
  "get_os_receivables",
  "list_overdue_receivables",
  "list_pending_collections",
  "list_payables_due",
  "get_delinquency_plan",
  "get_period_summary",
  "resultado_do_periodo",
  "get_top_clients",
  "listar_categorias_financeiras",
  // 17/12/2026: a chave Pix e os dados do banco saíram do prompt fixo; o modelo lê quando o dono pede. Leitura (consultar_):
  // no admin enxuto (teto de PERFIL_ADMIN) chega pela ferramenta_extra e roda direto.
  "consultar_dados_para_receber",

  // — Extrato, conciliação e propostas de lançamento —
  "sugerir_conciliacao",
  "listar_transacoes_pendentes",
  "analisar_extrato_e_propor_lancamentos",
  "listar_propostas_de_lancamento",
  "recusar_propostas_de_lancamento",
  "reclassificar_propostas_de_lancamento",
  "classificar_propostas_com_ia",
  "desfazer_propostas_ignoradas",
  // — Custo do anexo do fornecedor no e-mail (17/12/2026, item 8): ler, aprovar (com o "sim") e recusar a proposta de
  //   custo. Fora de PERFIL_ADMIN (teto de 113): o admin chega pela rede (a leitura roda direto; as escritas pedem o "sim"). —
  "listar_propostas_de_custo",
  "aprovar_proposta_de_custo",
  "recusar_proposta_de_custo",
  "sugerir_regras_financeiras",
  "listar_regras_financeiras",
  "criar_regra_financeira",
  "listar_favorecidos",
  "cadastrar_favorecido",

  // — Agenda, tarefas e lembretes —
  "my_agenda",
  // 24/10/2026 (Agenda de Produção, Fase 1): a agenda de produção do dono com o texto pronto do banco. Os `roles`
  // (só admin) a escondem dos outros cargos; my_agenda continua para técnico e financeiro.
  "agenda_ver",
  "list_team_agenda",
  "list_tasks",
  "create_task",
  "update_task",
  "complete_task",
  "schedule_service_order",
  "check_technician_availability",
  "list_technicians",
  "schedule_self_reminder",

  // — Técnico em campo: check-in/out, relato, hora, gasto e foto —
  "check_in_service_order",
  "check_out_service_order",
  "log_service_order_progress",
  "log_service_order_hours",
  "add_service_order_expense",
  "attach_photo_to_service_order",

  // Levantamento e roteiro de execução saíram em 06/10/2026: os dois foram escondidos da tela
  // em 05/10 (chave roteiro_execucao_visivel) e o prompt deixou de ensiná-los.

  // — Diárias de freelancers (28/09/2026: substituem as 4 de jornada do perfil — D7 do dono) —
  "registrar_diaria",
  "consultar_freelancer",
  // 01/10/2026: o dono pediu "cadastre o João Marcelo" e o assistente não tinha como.
  "cadastrar_freelancer",
  // 12/11/2026: o Alex recebe por serviço (valor combinado ou percentual por OS), não por diária.
  "registrar_servico_prestador",
  // 06/10/2026: pagar ("paguei 100 pro Roberto no Pix"), o extrato/recibo em PDF e o acerto.
  "registrar_pagamento_freelancer",
  "enviar_extrato_freelancer",
  "fechar_acerto_freelancer",
  "reabrir_acerto_freelancer",
  "enviar_acerto_ao_freelancer",
  // 11/10/2026 (resposta 4 do dono): dividir o Pix que veio do banco entre diárias e o reembolso de
  // despesas pagas pelo técnico — paridade com o "Dividir" da tela. Como as do acerto, fica fora do
  // PERFIL_ADMIN (teto do perfil enxuto): no admin, pela rede.
  "dividir_pagamento_freelancer",
  // 20/11/2026 (decisão do dono): "o Roberto saiu, último dia 24/10" — a saída da equipe (e a volta). Uso raro: fora do
  // PERFIL_ADMIN (teto do perfil enxuto); no admin, pela ferramenta_extra.
  "saida_da_equipe",

  // — Fiscal: espelho e consulta (emitir é risco alto e entra sempre) —
  "preview_fiscal_note",
  "preview_fiscal_service_note",
  "list_fiscal_documents",

  // — Retrato e visão geral —
  "get_situation_overview",
  "get_open_loops",
  "get_client_360",
  "get_client_history",
  "get_vessel_history",
  "get_supplier_360",

  // — WhatsApp, contatos e mensagens —
  "list_unanswered_messages",
  "identify_contact",
  "link_whatsapp_lead_to_client",
  "mute_contact",
  "unmute_contact",
  "list_scheduled_whatsapp",
  "cancel_scheduled_whatsapp",
  "optimize_text",
  // Liberada em 26/09/2026 (migration 20260926173100) depois do teste real: "me manda o PDF
  // do ORÇ-86" deu "Tool desconhecida" em 25/09 porque o prompt ensinava e o perfil escondia.
  "send_document_pdf_to_self",
  // 13/11/2026 (pedido do dono): a via do técnico à equipe (com o SIM) e quem faz cada serviço da OS.
  "enviar_via_do_tecnico",
  "definir_responsavel_do_servico",
  // 04/12/2026 (pedido do dono): a Folha de comissão do técnico pelo assistente — lançar a comissão de um serviço pelo
  // código do papel e mandar a folha (a si) ou o resumo (ao comissionado, com o SIM). Fora de PERFIL_ADMIN (teto de 113):
  // no admin, pela rede, como registrar_servico_prestador.
  "lancar_comissao_servico",
  "enviar_folha_comissao",
  // 06/10/2026 (pedido do dono): "atualize o extrato" e "me manda o PDF das despesas de setembro".
  "atualizar_extrato",
  "enviar_relatorio_pdf",
  // 07/10/2026: vigia do negócio (margem, equilíbrio, despesa em alta, receita por serviço).
  "analise_do_negocio",
  // 08/10/2026: e-mails das caixas financeiro@ e gustavo@ (email-imap).
  "listar_emails",
  "ler_email",
  "rascunhar_resposta_email",

  // — "Deixar a IA acompanhar" (copiloto) —
  "criar_missao_acompanhamento",
  "listar_missoes_acompanhamento",
  "cancelar_missao_acompanhamento",

  // — Antigo SEMPRE_NO_PERFIL de agent.ts —
  // O perfil gravado no banco era editado à mão e ferramenta nova nascia fora dele — invisível
  // para o assistente, por mais que funcionasse. Foi o que aconteceu com
  // get_whatsapp_conversation: no ar desde 24/09/2026 e fora do perfil. As daqui são as que o
  // dono pediu para usar conversando (lançamentos, extrato, Caixa e fechamento do mês).
  "get_whatsapp_conversation",
  "buscar_lancamentos",
  "desfazer_aprovacao_de_lancamento",
  "ajustar_lancamento_ao_valor_do_banco",
  "aplicar_pix_em_contas",
  "desfazer_aplicacao_de_pix",
  "casar_lancamento_com_extrato",
  "cadastrar_contraparte_do_extrato",
  "verificar_mes",
  "consultar_conta",
  "configurar_lancamento_automatico",
  "listar_lancados_sozinhos",
  "lancar_no_caixa",
  "ajustar_saldo_do_caixa",
  "anotar_transacao_do_banco",
  "gastos_por_categoria",

  // — Acrescentadas em 26/09/2026 (Frente C): o prompt ensina e o perfil escondia —
  // "DE QUEM É ESTE NÚMERO" e o portão de comunicação mandam vincular o número desconhecido
  // (destinatario_nao_identificado bloqueia a cobrança até isso ser feito).
  "link_contact_to_entity",
  // "CORRIGIR CADASTRO é rotina": o prompt manda update_supplier para telefone novo, nome usado
  // (display_name) e opt-out — e update_client/update_product/update_vessel já estavam aqui.
  "update_supplier",
  // CADASTRO FISCAL PENDENTE: o prompt mostra a tabela, pede UM "sim" e grava serviço a serviço.
  // Só pela rede, cada update_service virava uma pendência — 10 serviços, 10 "sim" a mais
  // (conferência de 26/09/2026). À vista, segue o risco low que declara e o "sim" do prompt basta.
  "update_service",
  // cadastros (07/10/2026): editar marina e os contatos da embarcação (pedido do dono).
  "update_marina",
  "add_vessel_contact",
  "update_vessel_contact",

  // operacional (07/10/2026): via do técnico (situação de cada serviço, chegada e saída com a
  // hora dita) e a caixa de sugestões da agenda — pedidos do dono para fazer conversando.
  "update_service_order_via",
  "list_agenda_suggestions",
  "accept_agenda_suggestions",
  "dismiss_agenda_suggestions",

  // financeiro (07/10/2026): o que só a tela fazia — anotações de Pix que esperam o banco, estorno
  // de pagamento, cobrança formal e editar/desativar favorecido.
  "listar_anotacoes_do_extrato",
  "alterar_anotacao_do_extrato",
  "estornar_pagamento",
  "criar_cobranca",
  "registrar_contato_de_cobranca",
  "alterar_cobranca",
  "alterar_favorecido",

  // fiscal e compras (07/10/2026): PDF da nota pelo WhatsApp (para si e ao cliente) e OC/cotação
  //   até o fim (situação, edição, exclusão de rascunho, listar/fechar/cancelar/reabrir cotação,
  //   frete e desconto). Pedido aprovado pelo dono; o prompt ensina.
  "send_fiscal_pdf_to_self", "send_fiscal_pdf_to_client",
  "get_purchase_order", "update_purchase_order_status", "update_purchase_order", "delete_purchase_order",
  "list_quote_requests", "close_quote_request", "reopen_quote_request", "set_quote_supplier_terms",

  // planos de manutenção (07/10/2026): planos por embarcação, serviço feito, adiar, sugerir a partir das
  //   OS, lembrete ao cliente com o sim do dono (enviar_lembrete_de_revisao é o que o "sim" executa) e métricas.
  "list_maintenance_plans", "create_maintenance_plan", "update_maintenance_plan", "register_plan_service",
  "snooze_maintenance_plan", "suggest_maintenance_plans", "send_maintenance_reminder_now",
  "enviar_lembrete_de_revisao", "maintenance_reminder_metrics",
]);

/**
 * Ferramentas que o prompt CITA mas que ficam FORA do perfil de propósito — o modelo só as
 * alcança pela rede de segurança do executor (agent.ts) ou quando o usuário diz o nome.
 *
 * A REDE ALCANÇA SÓ O QUE ESTÁ AQUI. Tool fora do perfil e fora desta lista continua "Tool
 * desconhecida", mesmo que cargo e canal a liberem: vários `roles` são frouxos
 * (create_purchase_order não tem roles; get_technician_commissions abre para external_seller;
 * list_unidentified_contacts não tem roles), e o perfil era a única coisa que as mantinha longe
 * de técnico e vendedor. E mesmo daqui a rede só pega o que o cargo e o canal já liberaram
 * (params.tools): técnico continua sem as de dinheiro, e as de FORA_DO_WHATSAPP
 * (channel-scope.ts) continuam fora do WhatsApp.
 *
 * Como a rede trata cada uma, depois de conferir os argumentos contra o input_schema
 * (rodaDiretoPelaRede, abaixo): roda DIRETO só a de risco 'low' — o que a tool DECLARA e o que o
 * computeRisk calcula — que for LEITURA (pelo nome) ou ESCRITA DE SUGESTÃO/ANÁLISE listada em
 * ESCRITAS_VERIFICADAS_DA_REDE. Todo o resto — escrita de risco low fora dessa lista inclusive —
 * vira pendência de confirmação, sem autonomia. Para leitura, rodar direto é o que o prompt
 * promete (virar pendência cortava o turno, e no WhatsApp a resposta do modelo sumia).
 *
 * POR QUE ESCRITA PEDE CONFIRMAÇÃO PELA REDE, MESMO DE RISCO LOW: o modelo chama de memória do
 * prompt, sem ter visto a descrição — nem os limites que ela impõe ("só chame quando o usuário
 * mandar", "CONFIRME antes de gravar o fiscal"). O risco low foi dado pensando no modelo que VÊ
 * a tool; pela rede, o padrão é confirmar. À vista (no perfil, ou com o nome no pedido) a tool
 * segue o risco que declara. Conferência de 26/09/2026: review_entity_note rodando direto
 * deixava o modelo criar (remember_about_entity) e APROVAR a própria nota no mesmo turno —
 * furava o portão humano da memória; update_service muda preço e campo fiscal;
 * convert_external_quote_to_so cria OS, cliente e ativo.
 *
 * Por isso entrar aqui não abre escrita sem confirmação: o que decide é o prompt (ou uma tool
 * visível) ensinar a tool e o uso ser raro. Critério: nenhum uso na história da auditoria
 * (levantamentos de 26/09/2026) e uso raro por natureza. Se uma delas começar a aparecer em
 * eventos 'fora_do_perfil:<tool>' da auditoria, é sinal de que merece voltar ao perfil — mova
 * para PERFIL_OPERACAO.
 */
export const SO_PELA_REDE: ReadonlySet<string> = new Set([
  // — Régua de cobrança (02/12/2026): "para a régua do Fulano". Uso raro e o perfil do admin está no teto: fica na rede e
  //   pede o "sim" (escrita). Ligar é de risco alto (entra no turno de todo jeito). O prompt ensina as duas. —
  "parar_regua_de_cobranca",
  // — Pagamentos da semana (24/11/2026): o dono diz UMA vez em que grupo de prioridade um fornecedor entra ("a Unifique é
  //   internet"). Uso raro por natureza (uma vez por fornecedor) e o perfil do admin está no teto: fica na rede e pede o
  //   "sim" (escrita). O prompt a ensina (FECHAMENTO E INADIMPLÊNCIA) e list_payables_due devolve a fila já na ordem. —
  "definir_prioridade_de_pagamento",
  // — Dropbox (08/10/2026): arquivos e pasta do barco, e mandar um PDF de lá para quem pede.
  //   As duas consultas só leem o índice (arquivos_dropbox/pastas_dropbox); o envio vai só para
  //   o próprio WhatsApp de quem pede (ver ESCRITAS_VERIFICADAS_DA_REDE). Lista enxuta cheia (113). —
  "buscar_arquivos_do_barco",
  "consultar_pasta_do_barco",
  "enviar_arquivo_do_dropbox",
  // — Comprovantes (F2, 11/10/2026): o que o fluxo de comprovantes fez com cada CMP. Só leitura
  //   (comprovantes_consultar devolve vazio para quem não é admin); o prompt ensina e as travas de
  //   lançamento em dobro mandam o dono ao *cmp N*. O perfil do admin está no teto: fica na rede. —
  "consultar_comprovantes",
  //   11/10/2026 (caso real do CMP-00001): o dono disse em conversa o que faltava ("vale o valor do
  //   cartão, é combustível") e o assistente não tinha como passar ao fluxo. completar_comprovante só
  //   anota no CMP (inclusive a observação) pela RPC do fluxo comprovante_completar, numa transação só,
  //   tudo ou nada (12/10/2026), e o fluxo pergunta; quem grava é o sim do dono. O perfil do admin
  //   está no teto: fica na rede (roda direto: ESCRITAS_VERIFICADAS_DA_REDE).
  "completar_comprovante",
  // — Agenda de Produção, Fase 1 (24/10/2026): o que o dono conta da agenda vira RASCUNHO com a releitura pronta do
  //   banco (agenda_rascunho_*). Ninguém grava fato por aqui: só o *grava* do dono, comando lido antes do modelo. O perfil
  //   do admin está no teto (113, decisão d14 do dono: só agenda_ver à vista): ficam na rede e rodam direto
  //   (ESCRITAS_VERIFICADAS_DA_REDE). agenda_ver as ensina. —
  "os_planejar",
  "material_informar",
  "equipe_disponibilidade",
  // — Agenda de Produção, Fase 2 (24/10/2026, P6; decisões do dono de 23/10, Autonomia): a agenda se monta sozinha e o
  //   dono pede pela conversa. agenda_propor simula (padrão: nada gravado; simular = false deixa só a proposta em aberto,
  //   que não vale para ninguém); agenda_aplicar, agenda_desfazer e os_registrar_andamento só deixam o rascunho com a
  //   releitura, e quem executa é o *grava* do dono. Mesmo teto (113, d14: só agenda_ver à vista): ficam na rede e rodam
  //   direto (ESCRITAS_VERIFICADAS_DA_REDE). Fora do PERFIL_OPERACAO de propósito: as duas listas não se cruzam
  //   (perfil-operacao_test.ts), e os roles (só admin) já as escondem dos outros cargos. O prompt as ensina (AGENDA DE
  //   PRODUÇÃO). —
  "agenda_propor",
  "agenda_aplicar",
  "agenda_desfazer",
  "os_registrar_andamento",
  // — Agenda de Produção, Fase 4 (25/10/2026, P1): como o dono compra de um fornecedor e em quantos dias chega (o prazo
  //   que a agenda usa para prever a chegada do material). Só deixa o rascunho com a releitura; quem grava em suppliers é
  //   o *grava* do dono. Mesmo teto (113, d14): fica na rede e roda direto (ESCRITAS_VERIFICADAS_DA_REDE). O prompt a
  //   ensina (AGENDA DE PRODUÇÃO). —
  "fornecedor_prazo",
  // — Agenda de Produção, Fase 7c (01/11/2026, P4): quem faz o quê na equipe, o que uma OS pede, o responsável dela e o "está
  //   certo" do que a agenda marcou. Só deixa o rascunho com a releitura; quem grava em agenda_etiquetas e os_planejamento é o
  //   *grava* do dono. Mesmo teto (113, d14): fica na rede e roda direto (ESCRITAS_VERIFICADAS_DA_REDE). O prompt a ensina
  //   (AGENDA DE PRODUÇÃO). —
  "equipe_habilidade",
  // — Agenda de Produção, Fase 7c (01/11/2026, P8): o que o dono diz das etapas de uma OS (feita, falta, não vai ser feita, uma
  //   nova, dividir). Só deixa o rascunho com a releitura; quem grava em os_tarefas é o *grava* do dono. Mesmo teto (113, d14):
  //   fica na rede e roda direto (ESCRITAS_VERIFICADAS_DA_REDE). O prompt a ensina (AGENDA DE PRODUÇÃO). —
  "servico_etapa",
  // — Agenda de Produção, Fase 5 (27/10/2026, P5): a mensagem-modelo ao cliente que o dono pede ("avisa o Nelson que a peça
  //   chegou"). Só registra a mensagem ESPERANDO o dono (o texto é do banco); a fila só recebe depois do *manda cliente*,
  //   comando lido antes do modelo. Mesmo teto (113, d14): fica na rede e roda direto (ESCRITAS_VERIFICADAS_DA_REDE). O
  //   prompt a ensina (AGENDA DE PRODUÇÃO). —
  "cliente_avisar",
  // — Retorno F2 (P9, 09/11/2026): ler o caso do cartão antes de ditar. Sem isto, no perfil enxuto do admin, viraria um
  //   pedido de "sim" no meio do ditado. Não tem prefixo de leitura porque grava a amarração da sessão: o nome não pode
  //   mentir (ver ESCRITAS_VERIFICADAS_DA_REDE). O prompt a ensina (CARTÃO DO RETORNO). —
  "retorno_ler_caso",
  // — E-mail (08/10/2026): silenciar um remetente é gesto raro e pede confirmação. —
  "silenciar_remetente_email",
  // — Memória por entidade: as notas APROVADAS já chegam prontas no contexto (ai-agent), então
  //   anotar/revisar/listar é gesto raro. Anotar roda direto (a nota nasce candidata); revisar
  //   (aprovar/rejeitar) pede confirmação pela rede — é o portão humano da memória —
  "remember_about_entity",
  "review_entity_note",
  "list_entity_notes",
  // — Memória por cliente (item 9, 17/12/2026): as notas pendentes numeradas e a decisão de várias de uma vez. Só com
  //   app_settings.memoria_cliente = 'on' (ligadaPor) e só admin. Gesto de uma vez por dia (a manhã diz quantas esperam) e
  //   o perfil enxuto do admin está no teto: ficam na rede. Listar é leitura pelo nome e roda direto; revisar_notas é
  //   escrita fora de ESCRITAS_VERIFICADAS_DA_REDE e vira o cartão com o texto de cada nota (aprovar é o portão humano). —
  "listar_notas_para_aprovar",
  "revisar_notas",

  // — CRM proativo: listas frias que o dono pede de vez em quando, nunca no fluxo do dia —
  "list_maintenance_due",
  "list_inactive_clients",
  "list_untouched_assets",

  // — Leads externos (orçamentos que chegam de fora): zero uso até aqui —
  "list_external_quotes",
  "convert_external_quote_to_so",

  // — Fiscal além do espelho: detalhe de uma nota e o cadastro fiscal pendente, que só se
  //   completa na hora de emitir (list_fiscal_documents e os espelhos estão no perfil) —
  "get_fiscal_document",
  "list_pending_fiscal_products",

  // (Roteiro: as 4 de manutenção de passos saíram em 06/10/2026 com o roteiro escondido.)

  // — Gasto de campo lançado errado: desfazer é raro (lançar está no perfil) —
  "remove_service_order_expense",

  // — Comunicação: métricas, histórico de toques e manejo da resposta que volta —
  "get_comms_log",
  "get_comms_metrics",
  "check_followup_cadence",
  // Escrita de análise, roda direto (ver ESCRITAS_VERIFICADAS_DA_REDE). Se o manejo de resposta
  // passar a ser usado no dia a dia, promova ao perfil.
  "interpret_customer_reply",
  "read_supplier_media",

  // — Cadastro estrutural e configuração do próprio agente (FORA_DO_WHATSAPP também) —
  "create_composed_product",
  "get_autonomy_settings",

  // — Plano de contas: quem ensina é o criar_regra_financeira (no perfil). Quando a categoria
  //   pedida não existe, ele devolve a dica "Use criar_categoria_de_despesa antes"; fora do
  //   alcance, o modelo obedecia e recebia "Tool desconhecida". É risco medium: pela rede vira
  //   pendência, como já era à vista. Cargos: admin e financeiro (CARGOS_FINANCEIRO) —
  "criar_categoria_de_despesa",

  // — Quem paga por um cliente (leva 8, 22/10/2026): a lista de propostas, a regra de entrada e o cadastro a partir do
  //   extrato mandam usar guardar_pagador_do_cliente quando o dono diz de quem é a entrada. Uso raro (o grosso se
  //   confirma na tela, em lote) e o perfil enxuto do admin está no teto (113): só pela rede. A lista é leitura pelo
  //   nome e roda direto; guardar é medium e vira pendência com o resumo resolvido (CPF mascarado) — nunca sozinha
  //   (NEVER_AUTONOMOUS). Cargos: admin e financeiro (CARGOS_FINANCEIRO) —
  "listar_pagadores_do_cliente",
  "guardar_pagador_do_cliente",

  // — Histórico de documentos (16/11/2026): "o que mudou no ORÇ-00112", "como estava quando foi enviado", "quem mexeu no
  //   desconto". Pergunta de vez em quando, nunca no fluxo do dia, e o perfil enxuto do admin está no teto (113): só pela
  //   rede. É leitura pelo nome e roda direto (a função documento_historico só lê: conferida em perfil-operacao_test.ts).
  //   restaurar_documento NÃO entra aqui: é de risco alto, entra sempre no turno de quem pode (admin e financeiro) e no
  //   admin enxuto chega pela ferramenta_extra, sempre com o "sim" (NEVER_AUTONOMOUS). Cargos: admin e financeiro —
  "consultar_historico_documento",
]);

/**
 * Perfil do ADMINISTRADOR quando app_settings.ai_tool_profile = 'admin_enxuto' (05/10/2026).
 *
 * O admin é o único usuário real do assistente e recebia 166 ferramentas no painel (~36 mil tokens
 * por chamada); em 60 dias usou 66. Proposta e medição: plans/marineflow-perfil-enxuto-admin.md.
 * Fica: (A) o que o admin usou em 60 dias de auditoria e (B) o crítico ou raro que precisa estar à
 * mão (fiscal, corrigir e desfazer dinheiro, funil e sinal, portão de comunicação, cadastro, ciclo
 * de cotação, agenda). Saíram as 6 do levantamento (escondido da tela desde 05/10).
 *
 * O resto continua alcançável pela FERRAMENTA_EXTRA (agent.ts): com o perfil do admin, a rede de
 * segurança alcança TUDO que cargo e canal liberam — para o admin o motivo de limitar a rede (roles
 * frouxos que deixariam técnico e vendedor chegarem onde não devem) não existe. Pela rede, escrita
 * pede confirmação; leitura roda direto (rodaDiretoPelaRede). Ferramenta que aparecer toda semana
 * em 'fora_do_perfil:%' na auditoria volta para cá.
 *
 * Outros cargos não mudam: seguem com PERFIL_OPERACAO e a rede de SO_PELA_REDE.
 */
export const PERFIL_ADMIN: ReadonlySet<string> = new Set([
  // — (A) usadas pelo admin em 60 dias (05/08 a 04/10), menos as do levantamento —
  "add_kit_to_order",
  "add_material_to_order",
  "add_service_order_item",
  "add_service_to_order",
  "anotar_transacao_do_banco",
  "buscar_lancamentos",
  "cancel_service_order",
  "consultar_freelancer",
  "create_client",
  "create_product",
  "create_quote_from_items",
  "create_quote_request",
  "create_service_order",
  "create_supplier",
  "create_vessel",
  "criar_regra_financeira",
  "duplicate_service_order",
  "edit_service_order_item",
  "gastos_por_categoria",
  "get_client_360",
  "get_client_history",
  "get_delinquency_plan",
  "get_os_receivables",
  "get_period_summary",
  "get_product_price_history",
  "get_purchase_needs",
  "get_service_order",
  "get_whatsapp_conversation",
  "identify_contact",
  "lancar_no_caixa",
  "list_overdue_receivables",
  "list_reference_data",
  "list_service_orders",
  "list_unanswered_messages",
  "listar_categorias_financeiras",
  "listar_transacoes_pendentes",
  "log_service_order_progress",
  "present_options",
  "read_supplier_messages",
  "register_payment",
  "registrar_diaria",
  "remove_service_order_item",
  // item cancelado, F5 (04/12/2026; D9-a do PLANO): à vista ao lado do remover, senão o modelo segue apagando o que o
  // cliente recusou. Teto 113 → 114.
  "cancelar_item_do_orcamento",
  "search_clients",
  "search_products",
  "search_products_batch",
  "search_services",
  "search_suppliers",
  "search_vessels",
  "send_document_pdf_to_self",
  "enviar_relatorio_pdf",
  "atualizar_extrato",
  "analise_do_negocio",
  "listar_emails",
  "ler_email",
  "rascunhar_resposta_email",
  "send_service_order_link",
  "send_supplier_quote_request",
  "set_service_order_charges",
  // 05/10/2026: condição de pagamento de orçamento existente (pedido do dono no ORÇ-00112).
  "definir_condicao_pagamento",
  // 06/10/2026: acompanhar conversa e lembrar de responder (plans/marineflow-acompanhar-conversa.md).
  "acompanhar_conversa",
  "listar_acompanhamentos",
  "parar_acompanhamento",
  "size_dc_cable",
  "sugerir_conciliacao",
  "suggest_suppliers",
  "update_client",
  "update_product",
  "update_service_order_notes",
  "update_service_order_status",
  "update_vessel",

  // — (B) fiscal —
  "preview_fiscal_note",
  "preview_fiscal_service_note",
  "emit_fiscal_note",
  "emit_fiscal_service_note",
  "list_fiscal_documents",

  // — (B) dinheiro —
  "cancelar_lancamento",
  "desfazer_aprovacao_de_lancamento",
  "aplicar_pix_em_contas",
  "desfazer_aplicacao_de_pix",
  "casar_lancamento_com_extrato",
  "conciliar_transacao",
  "create_receivable",
  "create_payable",
  "update_receivable",
  "update_payable",

  // — (B) funil —
  "update_quote_status",
  "approve_quote_full",
  "register_deposit_and_convert",
  "apply_service_order_discount",

  // — (B) comunicacao —
  "send_whatsapp_message",
  "schedule_whatsapp_message",
  "send_collection_reminder",
  "link_contact_to_entity",

  // — (B) cadastro —
  "update_service",
  "update_supplier",
  "cadastrar_freelancer",

  // — (B) diárias: pagar e extrato/recibo pelo WhatsApp (pedido do dono, 06/10/2026). As três do
  //   acerto (fechar, reabrir, mandar ao freelancer) ficam na rede: uso de quinzena em quinzena, e
  //   o perfil enxuto tem teto de 100 ferramentas — pela rede, escrita pede "sim" do mesmo jeito —
  "registrar_pagamento_freelancer",
  "enviar_extrato_freelancer",
  // 12/11/2026: registrar_servico_prestador (o Alex) fica FORA (teto de 113): no admin, pela rede, com o "sim".
  // 13/11/2026: enviar_via_do_tecnico e definir_responsavel_do_servico também FORA (teto): pela rede, com o "sim". A via
  // para o próprio dono vai pela send_document_pdf_to_self (via='tecnico'), que já está aqui.

  // — (B) cotacao —
  "record_quote_response",
  "get_quote_comparison",
  "apply_quote_price",

  // — (B) agenda —
  "create_task",
  "schedule_self_reminder",
  // 24/10/2026 (Agenda de Produção, Fase 1; decisão d14 do dono): agenda_ver no lugar de my_agenda — o teto de 113 não
  // sobe. my_agenda continua alcançável pela ferramenta_extra (roda direto: é leitura, ehLeituraPeloNome), e as três que
  // anotam o rascunho (os_planejar, material_informar, equipe_disponibilidade) também, sem pendência.
  "agenda_ver",

  // cadastros (07/10/2026): update_marina, add_vessel_contact e update_vessel_contact ficam na
  // rede (ferramenta_extra) — uso raro; o perfil enxuto tem teto de tokens (agent-perfil-admin_test.ts).
  // operacional (07/10/2026): a via do técnico, aceitar/descartar sugestão da caixa e
  // update_task (parar de repetir / mudar a regra) — pela rede, cada uma pedia um "sim".
  // list_agenda_suggestions fica de fora de propósito: é leitura, a rede a roda direto, e o
  // perfil enxuto tem teto de 105 (agent-perfil-admin_test.ts).
  "update_service_order_via",
  "update_task",
  // financeiro (07/10/2026): pedido do dono — o que só a tela fazia passa a ser feito conversando.
  "alterar_anotacao_do_extrato",
  "estornar_pagamento",
  "criar_cobranca",
  "registrar_contato_de_cobranca",
  // 07/10/2026 (junção das frentes): alterar_favorecido, alterar_cobranca, accept/dismiss_agenda_suggestions
  // e listar_anotacoes_do_extrato ficam na rede (ferramenta_extra): uso raro (o detector de sugestões
  // está pausado) ou leitura que a rede roda direto. Teto de tokens em agent-perfil-admin_test.ts.
  // fiscal e compras (07/10/2026): só as 4 do dia a dia, por causa do teto do perfil enxuto (105,
  //   agent-perfil-admin_test.ts; estava em 101). As outras 6 (get_purchase_order, update_purchase_order,
  //   delete_purchase_order, list_quote_requests, reopen_quote_request, set_quote_supplier_terms) o
  //   admin alcança pela ferramenta_extra: leitura roda direto, escrita pede o "sim".
  "send_fiscal_pdf_to_self", "send_fiscal_pdf_to_client",
  // Na junção (07/10/2026) update_purchase_order_status e close_quote_request também foram para a
  // rede: o dono não usa o módulo de compras no dia a dia, e o perfil enxuto passou do teto.
  // planos de manutenção (07/10/2026): NENHUMA à vista. O perfil enxuto já está no teto (110,
  //   agent-perfil-admin_test.ts) e o teto não sobe sem o dono. As 9 o admin alcança pela ferramenta_extra:
  //   list_maintenance_plans roda direto (leitura pelo nome); escrita pede o "sim" — e também
  //   suggest_maintenance_plans e maintenance_reminder_metrics, que leem mas não têm nome de leitura.
  //   O "sim" dos lembretes diários não depende disto (o ai-agent executa por toolsByName).
  // agrupar orçamentos (15/10/2026): NENHUMA à vista (teto de 113). listar_orcamentos_para_agrupar roda direto
  //   pela ferramenta_extra (leitura pelo nome, RPC conferida em perfil-operacao_test.ts); agrupar_orcamentos e
  //   desagrupar_orcamento viram pendência; o "sim" (sino ou WhatsApp) executa por toolsByName, com o perfil
  //   que for.
  // converter sem sinal (27/10/2026): fora da lista à vista (teto de 113). O admin alcança converter_sem_sinal
  //   pela ferramenta_extra; vira pendência (risco médio) e o "sim" executa por toolsByName.
  // agrupar OS (28/10/2026): idem — NENHUMA à vista; listar_os_para_agrupar roda direto pela ferramenta_extra (RPC
  //   os_para_agrupar conferida em perfil-operacao_test.ts); agrupar_os e desagrupar_os viram pendência.
]);

/**
 * As únicas ESCRITAS que a rede deixa rodar direto, sem confirmação: escrita de SUGESTÃO ou
 * ANÁLISE — não muda registro de negócio, não mexe em dinheiro nem em preço, não manda nada
 * para fora e não aprova nada. Com o porquê de cada uma, lido no execute.
 *
 * O EXECUTOR CONSULTA esta lista (rodaDiretoPelaRede): escrita de SO_PELA_REDE que não está
 * aqui vira pendência, mesmo de risco low. O padrão é confirmar; acrescentar um nome aqui é a
 * exceção, e só depois de ler o execute.
 *
 * Saíram na conferência de 26/09/2026 e passaram a pedir confirmação pela rede:
 * review_entity_note (é o portão humano da memória: aprovando direto, o modelo criava e
 * aprovava a própria nota no mesmo turno), update_service (muda preço e campos fiscais),
 * convert_external_quote_to_so (cria OS, cliente e ativo) e, pelo mesmo critério,
 * reorder_service_order_step (reordena o roteiro da OS) e create_composed_product (cria produto
 * com preço no catálogo) — nenhuma das cinco com uso na auditoria até 26/09.
 */
export const ESCRITAS_VERIFICADAS_DA_REDE: Readonly<Record<string, string>> = {
  // 11/10/2026: pela rede, a escrita viraria pendência — e o dono daria dois "sim" (o da pendência e o do resumo do CMP).
  // 12/10/2026: uma RPC só (comprovante_completar), tudo ou nada; a observação fica guardada no CMP.
  completar_comprovante:
    "preenche só os campos do CMP do PRÓPRIO dono, inclusive a observação, pela RPC do fluxo comprovante_completar (numa " +
    "transação só, tudo ou nada; por dentro as mesmas do menu e do *corrigir*); não grava financeiro nem aprova — o fluxo manda " +
    "ao dono a próxima pergunta ou o resumo e só o *sim* dele grava (o banco recusa o sim sem mensagem do dono); a única " +
    "mensagem é a pergunta do próprio fluxo ao WhatsApp do dono, como send_document_pdf_to_self",
  enviar_arquivo_do_dropbox:
    "envio para o PRÓPRIO WhatsApp de quem pede (telefone do cadastro, nunca de texto), só PDF que já é dele no Dropbox; o arquivo fica 3 min no bucket privado e é apagado — como send_document_pdf_to_self",
  remember_about_entity:
    "sugestão: a nota nasce 'candidate' e só entra no contexto do agente depois que o dono aprova (review_entity_note, que pela rede pede confirmação)" +
    "; com memoria_cliente ligada, a correção do dono fica registrada também em ai_correction_patterns (só o que foi dito × o que vale)",
  interpret_customer_reply:
    "análise: classifica o texto; com entity_id, só marca responded_at/reply_intent no último toque de ai_comms_log",
  // 24/10/2026 (Agenda de Produção, Fase 1): pela rede, cada item da rodada viraria uma pendência — o dono daria um "sim"
  // por item e depois o *grava*. As três só escrevem o rascunho.
  os_planejar:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_planejar, que confere o cargo e confere " +
    "no trecho do dono cada número e data); o fato em os_planejamento só é gravado pelo *grava* do dono, comando lido " +
    "antes do modelo (agenda_rascunho_gravar), que o modelo não alcança",
  material_informar:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_material, sem sincronizar nada); o fato " +
    "em os_material só é gravado pelo *grava* do dono, comando lido antes do modelo (agenda_rascunho_gravar), que o " +
    "modelo não alcança; não cria OC nem cotação",
  equipe_disponibilidade:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_disponibilidade); o fato em " +
    "agenda_disponibilidade só é gravado pelo *grava* do dono, comando lido antes do modelo (agenda_rascunho_gravar), " +
    "que o modelo não alcança; não avisa ninguém",
  // 24/10/2026 (Agenda de Produção, Fase 2, P6): pela rede, cada pedido viraria uma pendência e o dono daria um "sim" e
  // depois o *grava* (dois portões para a mesma coisa). Lidos os quatro execute: uma RPC cada, nenhuma tabela.
  agenda_propor:
    "grava no máximo a proposta EM ABERTO (agenda_propostas, alocações em estado proposta e, quando não cabe tudo, a " +
    "pergunta crítica refeita para a mesma OS — a resposta continua só do dono), pela RPC agenda_propor_dito, que confere o " +
    "cargo; com simular (o padrão) não grava nada. A proposta aberta não vale para ninguém: publicar só pelo *grava* do " +
    "dono depois da releitura de agenda_aplicar; não muda alocação vigente, status nem data de OS e não manda mensagem",
  agenda_aplicar:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_aplicar, que confere o cargo e recalcula o " +
    "efeito); publicar a proposta ou responder a decisão da agenda só acontece pelo *grava* do dono, comando lido antes do " +
    "modelo (agenda_rascunho_gravar), que o modelo não alcança; sem a opção dita o banco devolve a pergunta",
  agenda_desfazer:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_desfazer); o desfazer só acontece pelo " +
    "*grava* do dono, comando lido antes do modelo (agenda_rascunho_gravar), que o modelo não alcança",
  os_registrar_andamento:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_andamento, que confere o cargo e confere " +
    "no trecho do dono o dia); o resultado do dia e o status da OS só são gravados pelo *grava* do dono (agenda_rascunho_gravar), " +
    "que o modelo não alcança; não conclui OS nem lança diária",
  // 25/10/2026 (Agenda de Produção, Fase 4, P1): pela rede, o prazo dito viraria uma pendência e depois o *grava* (dois
  // portões para a mesma coisa). Lido o execute: uma RPC só, nenhuma tabela.
  fornecedor_prazo:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_fornecedor, que confere o cargo e o " +
    "número no trecho); suppliers só muda pelo *grava* do dono, comando lido antes do modelo (agenda_rascunho_gravar), que " +
    "o modelo não alcança; não manda mensagem ao fornecedor",
  // 01/11/2026 (Agenda de Produção, Fase 7c, P4): pela rede, o que o dono disse da equipe viraria uma pendência e depois o *grava*
  // (dois portões para a mesma coisa). Lido o execute: uma RPC só, nenhuma tabela.
  equipe_habilidade:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_habilidade, que confere o cargo e a palavra no " +
    "trecho); agenda_etiquetas e os_planejamento só mudam pelo *grava* do dono (agenda_rascunho_gravar), que o modelo não " +
    "alcança; não manda mensagem a ninguém",
  // 01/11/2026 (Agenda de Produção, Fase 7c, P8): pela rede, o que o dono disse das etapas viraria uma pendência e depois o *grava*
  // (dois portões para a mesma coisa). Lido o execute: uma RPC só, nenhuma tabela.
  servico_etapa:
    "só grava o rascunho da releitura (agenda_rascunho, pela RPC agenda_rascunho_etapa, que confere o cargo, a etapa e as " +
    "palavras no trecho); os_tarefas só muda pelo *grava* do dono (agenda_rascunho_gravar), que o modelo não alcança; não " +
    "manda mensagem a ninguém",
  // 27/10/2026 (Agenda de Produção, Fase 5, P5): pela rede, preparar viraria uma pendência e depois o *manda cliente* (dois
  // portões para a mesma coisa). Lido o execute: uma RPC só, nenhuma tabela, nenhum texto livre (só o tipo e a OS).
  cliente_avisar:
    "só registra a mensagem esperando o dono (agenda_cliente_mensagens, pela RPC agenda_cliente_preparar, que confere o cargo); " +
    "o texto e as datas são do banco; a fila só recebe depois do *manda cliente* do dono, comando lido antes do modelo " +
    "(agenda_cliente_decidir_dito), que o modelo não alcança, e ainda passa pelas três travas do envio",
  // 09/11/2026 (Retorno F2, P9): pela rede, ler o caso viraria uma pendência antes de ditar. Lido o execute: uma RPC só.
  retorno_ler_caso:
    "só amarra a sessão do próprio dono ao caso que ele pediu, pela RPC retorno_ver_caso_para_modelo (que confere o autor e o " +
    "cartão aberto) em ai_operator_sessions; não muda cadastro, OS nem caso e não manda mensagem; a amarração só sobe o risco do " +
    "envio livre, e o texto do cliente volta mascarado e marcado como dado de terceiro",
};

/**
 * Leituras com o nome pedido pelo dono, sem prefixo de leitura (previsão de caixa em sombra, 09/12/2026): as três só chamam
 * uma função do banco que só lê (migration 20270309110000). Sem isto, pela ferramenta_extra viravam cartão de "confirma?".
 */
export const LEITURAS_SEM_PREFIXO: ReadonlySet<string> = new Set(["previsao_de_caixa", "quem_cobrar", "contas_da_semana"]);

/**
 * Leitura pelo nome (get_, list_, read_, check_ menos check_in_/check_out_, search_ e, desde
 * 05/10/2026, listar_, consultar_, verificar_, buscar_, resultado_; desde 24/10/2026, my_). O executor usa em
 * rodaDiretoPelaRede; perfil-operacao_test.ts confere que nenhuma "leitura pelo nome" de SO_PELA_REDE tem
 * insert/update/upsert/delete/rpc no execute — senão o nome estaria mentindo.
 */
export function ehLeituraPeloNome(nome: string): boolean {
  // check_in_/check_out_ começam com check_ mas GRAVAM (entrada e saída do técnico na OS): a
  // rede do admin (05/10/2026) passou a alcançá-las, então saem daqui. As leituras em português
  // (listar_, consultar_, verificar_, buscar_, resultado_) entraram pelo mesmo motivo.
  // my_ (24/10/2026): my_agenda saiu da vista do admin (agenda_ver no lugar, decisão d14) e continua alcançável pela
  // ferramenta_extra; sem o prefixo, a leitura dele viraria um cartão de "confirma?" no meio da conversa.
  if (/^check_(in|out)_/.test(nome)) return false;
  if (LEITURAS_SEM_PREFIXO.has(nome)) return true;
  return /^(get_|list_|read_|check_|search_|listar_|consultar_|verificar_|buscar_|resultado_|my_)/.test(nome);
}

/**
 * A regra da rede de segurança (agent.ts) para uma tool de SO_PELA_REDE chamada sem estar à
 * vista: roda DIRETO só se a tool declara risco 'low' E é leitura (pelo nome) ou escrita de
 * ESCRITAS_VERIFICADAS_DA_REDE. O executor ainda exige que o computeRisk calcule 'low' para a
 * chamada. false = vira pendência de confirmação.
 */
export function rodaDiretoPelaRede(tool: { name: string; risk: string }): boolean {
  return tool.risk === "low" &&
    (ehLeituraPeloNome(tool.name) || Object.prototype.hasOwnProperty.call(ESCRITAS_VERIFICADAS_DA_REDE, tool.name));
}

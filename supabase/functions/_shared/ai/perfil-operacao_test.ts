// O perfil saiu do banco para o código (26/09/2026) sem mudar o que o modelo recebe — a não ser
// pelas duas ferramentas acrescentadas de propósito. Este arquivo é a prova.
// Rodar com:
//   deno test --allow-all supabase/functions/_shared/ai/perfil-operacao_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runAgentLoop } from "./agent.ts";
import { ehLeituraPeloNome, ESCRITAS_VERIFICADAS_DA_REDE, PERFIL_ADMIN, PERFIL_OPERACAO, rodaDiretoPelaRede, SO_PELA_REDE } from "./perfil-operacao.ts";
import { allTools } from "./tools/index.ts";

Deno.env.set("OPENROUTER_API_KEY", "test-key-not-real");

// Retrato de app_settings.ai_tool_profile_operacao em PRODUÇÃO, lido por SELECT em 26/09/2026
// (updated_at 2026-09-26 00:07 UTC, 127 nomes). Congelado aqui de propósito: é o "antes".
const BANCO_EM_26_09 = [
  "search_products", "remove_service_order_item", "get_service_order", "add_service_order_item", "create_product",
  "get_product_price_history", "add_service_to_order", "add_material_to_order", "edit_service_order_item", "search_clients",
  "search_vessels", "size_dc_cable", "search_suppliers", "list_service_orders", "create_quote_from_items",
  "search_products_batch", "search_services", "update_product", "record_survey_answer", "assess_survey_confidence",
  "survey_material_list", "create_quote_request", "create_service_order", "close_service_survey", "create_payable",
  "create_vessel", "sugerir_conciliacao", "schedule_self_reminder", "list_unanswered_messages", "listar_categorias_financeiras",
  "set_service_order_charges", "get_client_360", "present_options", "suggest_suppliers", "get_os_receivables",
  "log_service_order_progress", "list_pending_pos", "read_supplier_messages", "update_vessel", "identify_contact",
  "listar_transacoes_pendentes", "update_client", "list_reference_data", "check_needs_survey", "create_client",
  "get_os_profitability", "list_overdue_receivables", "get_service_order_route", "start_service_survey", "get_delinquency_plan",
  "apply_service_order_discount", "create_supplier", "get_route_drafting_context", "get_client_history", "list_low_stock",
  "get_purchase_needs", "update_service_order_status", "update_service_order_notes", "criar_missao_acompanhamento",
  "listar_missoes_acompanhamento", "cancelar_missao_acompanhamento", "get_situation_overview", "my_agenda", "list_tasks",
  "create_task", "update_task", "complete_task", "list_team_agenda", "schedule_service_order", "check_technician_availability",
  "get_period_summary", "resultado_do_periodo", "get_top_clients", "list_payables_due", "list_pending_collections",
  "listar_propostas_de_lancamento", "recusar_propostas_de_lancamento", "reclassificar_propostas_de_lancamento",
  "classificar_propostas_com_ia", "sugerir_regras_financeiras", "desfazer_propostas_ignoradas", "listar_regras_financeiras",
  "criar_regra_financeira", "listar_favorecidos", "cadastrar_favorecido", "analisar_extrato_e_propor_lancamentos",
  "update_quote_status", "apply_quote_price", "duplicate_service_order", "log_service_order_hours", "registrar_jornada",
  "minhas_horas", "fechar_jornada", "apurar_pagamento", "preview_fiscal_note", "preview_fiscal_service_note",
  "list_fiscal_documents", "register_stock_entry", "record_quote_response", "get_quote_comparison", "get_supplier_360",
  "get_vessel_history", "generate_service_order_route", "save_drafted_route_steps", "add_service_order_step",
  "start_service_order_step", "complete_service_order_step", "skip_service_order_step", "block_service_order_step",
  "check_in_service_order", "check_out_service_order", "attach_photo_to_service_order", "optimize_text", "list_technicians",
  "get_service_order_margin", "create_receivable", "update_payable", "update_receivable", "get_open_loops",
  "list_scheduled_whatsapp", "cancel_scheduled_whatsapp", "mute_contact", "add_kit_to_order", "add_service_order_expense",
  "link_whatsapp_lead_to_client", "unmute_contact", "send_document_pdf_to_self",
];

// O SEMPRE_NO_PERFIL que existia em agent.ts até 26/09/2026.
const SEMPRE_NO_PERFIL_ANTIGO = [
  "get_whatsapp_conversation", "buscar_lancamentos", "desfazer_aprovacao_de_lancamento", "casar_lancamento_com_extrato",
  "cadastrar_contraparte_do_extrato", "verificar_mes", "consultar_conta", "configurar_lancamento_automatico",
  "listar_lancados_sozinhos", "lancar_no_caixa", "ajustar_saldo_do_caixa", "anotar_transacao_do_banco", "gastos_por_categoria",
];

// Decisão do dono (Frente C): as que o prompt ensina e o perfil escondia sem motivo. A terceira
// (update_service) entrou na integração de 26/09/2026: pela rede, o cadastro fiscal em lote
// virava uma confirmação por serviço.
// Decisão D7 do dono (28/09/2026): as 4 de jornada do perfil — nunca chamadas — saíram, e as 2 de
// diárias entraram no lugar (fechar_folha, a quinta, também saiu; era risco alto e não estava aqui).
// 01/10/2026: cadastrar_freelancer — o dono pediu um cadastro pelo WhatsApp e não havia como.
// 02/10/2026: ajustar_lancamento_ao_valor_do_banco — o botão novo da correção (paridade tela ×
// assistente): o dono pediu o conserto a um clique para o lançamento que não bate com o banco.
// 02/10/2026: aplicar_pix_em_contas e desfazer_aplicacao_de_pix — "Este Pix paga…" (um Pix para
// várias contas, forma A F2), as mesmas ações do Extrato e da correção.
const ACRESCENTADAS = ["link_contact_to_entity", "update_supplier", "update_service", "registrar_diaria", "consultar_freelancer", "cadastrar_freelancer", "registrar_pagamento_freelancer", "enviar_extrato_freelancer", "fechar_acerto_freelancer", "reabrir_acerto_freelancer", "enviar_acerto_ao_freelancer", "ajustar_lancamento_ao_valor_do_banco", "aplicar_pix_em_contas", "desfazer_aplicacao_de_pix", "definir_condicao_pagamento", "acompanhar_conversa", "listar_acompanhamentos", "parar_acompanhamento", "atualizar_extrato", "enviar_relatorio_pdf", "analise_do_negocio", "listar_emails", "ler_email", "rascunhar_resposta_email"];
// cadastros (07/10/2026): editar marina e os contatos da embarcação.
ACRESCENTADAS.push("update_marina", "add_vessel_contact", "update_vessel_contact");
// Retorno F2 (P9): o ditado por áudio do cartão.
ACRESCENTADAS.push("retorno_responder_caso");
// Retorno F3 (P8.3): o orçamento pelo cartão. A consulta é leitura; as duas de escrita viram pendência.
ACRESCENTADAS.push("consultar_proposta_do_caso", "retorno_orcar_caso", "retorno_cadastrar_unidade");
// diárias (11/10/2026, resposta 4 do dono): dividir o Pix do banco entre diárias e o reembolso de despesas pagas pelo técnico.
ACRESCENTADAS.push("dividir_pagamento_freelancer");
// operacional (07/10/2026): via do técnico e caixa de sugestões da agenda.
ACRESCENTADAS.push("update_service_order_via", "list_agenda_suggestions", "accept_agenda_suggestions", "dismiss_agenda_suggestions");
// financeiro (07/10/2026): anotações de Pix, estorno, cobrança formal e favorecido — o que só a tela fazia.
ACRESCENTADAS.push("listar_anotacoes_do_extrato", "alterar_anotacao_do_extrato", "estornar_pagamento", "criar_cobranca",
  "registrar_contato_de_cobranca", "alterar_cobranca", "alterar_favorecido");
// fiscal e compras (07/10/2026): PDF da nota pelo WhatsApp e OC/cotação até o fim (pedido aprovado).
ACRESCENTADAS.push(
  "send_fiscal_pdf_to_self", "send_fiscal_pdf_to_client",
  "get_purchase_order", "update_purchase_order_status", "update_purchase_order", "delete_purchase_order",
  "list_quote_requests", "close_quote_request", "reopen_quote_request", "set_quote_supplier_terms",
);
// planos de manutenção (07/10/2026): planos, serviço feito, adiar, sugerir, lembrete ao cliente e métricas.
ACRESCENTADAS.push(
  "list_maintenance_plans", "create_maintenance_plan", "update_maintenance_plan", "register_plan_service",
  "snooze_maintenance_plan", "suggest_maintenance_plans", "send_maintenance_reminder_now",
  "enviar_lembrete_de_revisao", "maintenance_reminder_metrics",
);
// agrupar orçamentos (15/10/2026, pedido do dono): listar os candidatos, agrupar e desagrupar conversando.
ACRESCENTADAS.push("listar_orcamentos_para_agrupar", "agrupar_orcamentos", "desagrupar_orcamento");
// agenda de produção (24/10/2026, Fase 1, P5): a leitura da agenda de produção do dono (só admin, pelos roles). As três
// que anotam o rascunho ficam em SO_PELA_REDE (rodam direto: ESCRITAS_VERIFICADAS_DA_REDE).
ACRESCENTADAS.push("agenda_ver");
// serviço do prestador (12/11/2026): o Alex recebe por serviço (valor combinado ou percentual por OS).
ACRESCENTADAS.push("registrar_servico_prestador");
// a via do técnico pelo WhatsApp (13/11/2026, pedido do dono): à equipe com o SIM e quem faz cada serviço.
ACRESCENTADAS.push("enviar_via_do_tecnico", "definir_responsavel_do_servico");
// a Folha de comissão do técnico pelo assistente (04/12/2026, pedido do dono): lançar por serviço e mandar a folha/resumo.
ACRESCENTADAS.push("lancar_comissao_servico", "enviar_folha_comissao");
// converter sem sinal (27/10/2026, pedido do dono): orçamento vira OS com tudo na conclusão.
ACRESCENTADAS.push("converter_sem_sinal");
// agrupar OS (28/10/2026, pedido do dono): as mesmas três, para ordens de serviço.
ACRESCENTADAS.push("listar_os_para_agrupar", "agrupar_os", "desagrupar_os");
// cobrar juntas (28/10/2026, Fase 0 do Fechar juntas): o saldo de várias OS executadas numa mensagem só.
ACRESCENTADAS.push("cobrar_juntas");
// saída da equipe (20/11/2026, decisão do dono): "o Roberto saiu, último dia 24/10" e "o Mickael voltou".
ACRESCENTADAS.push("saida_da_equipe");
// item cancelado, F5 (04/12/2026, PLANO D9-a): o cliente recusou o item → fica riscado (cancelar_item_do_orcamento, com o "sim").
ACRESCENTADAS.push("cancelar_item_do_orcamento");
// 17/12/2026: a chave Pix e os dados do banco saíram do prompt fixo; o modelo lê quando o dono pede.
ACRESCENTADAS.push("consultar_dados_para_receber");
// custo do anexo do fornecedor no e-mail (17/12/2026, item 8): ler, aprovar e recusar a proposta de custo.
ACRESCENTADAS.push("listar_propostas_de_custo", "aprovar_proposta_de_custo", "recusar_proposta_de_custo");
// 06/10/2026: levantamento e roteiro de execução — escondidos da tela em 05/10 (chave
// roteiro_execucao_visivel); o prompt deixou de ensinar as duas seções.
const REMOVIDAS = ["registrar_jornada", "fechar_jornada", "minhas_horas", "apurar_pagamento",
  "check_needs_survey", "start_service_survey", "record_survey_answer", "assess_survey_confidence",
  "close_service_survey", "survey_material_list",
  "get_service_order_route", "generate_service_order_route", "get_route_drafting_context",
  "save_drafted_route_steps", "add_service_order_step", "start_service_order_step",
  "complete_service_order_step", "skip_service_order_step", "block_service_order_step"];
const semRemovidas = (xs: string[]) => xs.filter((n) => !REMOVIDAS.includes(n));

const ordenado = (xs: Iterable<string>) => [...new Set(xs)].sort();

Deno.test("perfil no código = (banco de 26/09 − removidas) ∪ SEMPRE_NO_PERFIL antigo ∪ as acrescentadas — nem mais, nem menos", () => {
  assertEquals(BANCO_EM_26_09.length, 127);
  const base = BANCO_EM_26_09.filter((n) => !REMOVIDAS.includes(n));
  assertEquals(base.length, 127 - REMOVIDAS.filter((n) => BANCO_EM_26_09.includes(n)).length);
  assertEquals(ordenado(PERFIL_OPERACAO), ordenado(semRemovidas([...base, ...SEMPRE_NO_PERFIL_ANTIGO, ...ACRESCENTADAS])));
});

Deno.test("todo nome do perfil e da lista SO_PELA_REDE existe em allTools, e as duas listas não se cruzam", () => {
  const existentes = new Set(allTools.map((t) => t.name));
  for (const nome of PERFIL_OPERACAO) assertEquals(existentes.has(nome), true, `perfil cita tool inexistente: ${nome}`);
  for (const nome of SO_PELA_REDE) assertEquals(existentes.has(nome), true, `SO_PELA_REDE cita tool inexistente: ${nome}`);
  for (const nome of SO_PELA_REDE) assertEquals(PERFIL_OPERACAO.has(nome), false, `${nome} está no perfil E na rede`);
});

Deno.test("SO_PELA_REDE: pela rede, roda direto só leitura e escrita de sugestão/análise; o resto pede confirmação", () => {
  // Pela rede, o executor (agent.ts) consulta rodaDiretoPelaRede: escrita que não está em
  // ESCRITAS_VERIFICADAS_DA_REDE vira pendência, mesmo de risco low. Se este teste acusar
  // diferença: nome novo em SO_PELA_REDE cai do lado "pede confirmação" sozinho — confira se é
  // isso mesmo; acrescentar a ESCRITAS_VERIFICADAS_DA_REDE só depois de ler o execute.
  for (const n of ["get_x", "list_x", "read_x", "check_x", "search_x", "my_agenda"]) assertEquals(ehLeituraPeloNome(n), true, n);
  for (const n of ["update_x", "interpret_customer_reply", "remember_about_entity", "xget_x", "os_planejar"]) {
    assertEquals(ehLeituraPeloNome(n), false, n);
  }
  // Nome herdado do protótipo de objeto não é "verificado".
  for (const n of ["constructor", "toString", "hasOwnProperty"]) assertEquals(rodaDiretoPelaRede({ name: n, risk: "low" }), false, n);

  const porNome = new Map(allTools.map((t) => [t.name, t]));
  const diretas = [...SO_PELA_REDE].filter((n) => rodaDiretoPelaRede(porNome.get(n)!));
  const escritasDiretas = diretas.filter((n) => !ehLeituraPeloNome(n)).sort();
  // enviar_arquivo_do_dropbox (08/10/2026): só para o próprio WhatsApp de quem pede, como send_document_pdf_to_self.
  // completar_comprovante (11/10/2026): só anota no CMP do próprio dono pelas RPCs do fluxo; quem grava é o sim dele.
  // os_planejar, material_informar, equipe_disponibilidade (24/10/2026, Agenda de Produção): só anotam o rascunho da
  // releitura; quem grava é o *grava* do dono (comando sem IA), que o modelo não alcança.
  // agenda_propor, agenda_aplicar, agenda_desfazer, os_registrar_andamento (24/10/2026, Agenda de Produção, Fase 2): a
  // simulação grava no máximo a proposta em aberto (não vale para ninguém); as outras três só anotam o rascunho, e quem
  // executa é o *grava* do dono.
  // fornecedor_prazo (25/10/2026, Agenda de Produção, Fase 4): só anota o rascunho do prazo do fornecedor; quem grava em
  // suppliers é o *grava* do dono.
  // cliente_avisar (27/10/2026, Agenda de Produção, Fase 5): só registra a mensagem-modelo esperando o dono; a fila só recebe
  // depois do *manda cliente* (comando sem IA) e das três travas do envio.
  // equipe_habilidade (01/11/2026, Agenda de Produção, Fase 7c, P4): só anota o rascunho de quem faz o quê; quem grava em
  // agenda_etiquetas e os_planejamento é o *grava* do dono.
  // servico_etapa (01/11/2026, Agenda de Produção, Fase 7c, P8): só anota o rascunho das etapas de uma OS; quem grava em os_tarefas
  // é o *grava* do dono.
  // retorno_ler_caso (09/11/2026, Retorno F2, P9): só amarra a sessão do próprio dono ao caso; não muda cadastro, OS nem caso.
  assertEquals(escritasDiretas, [
    "agenda_aplicar", "agenda_desfazer", "agenda_propor", "cliente_avisar", "completar_comprovante", "enviar_arquivo_do_dropbox",
    "equipe_disponibilidade", "equipe_habilidade", "fornecedor_prazo", "interpret_customer_reply", "material_informar", "os_planejar",
    "os_registrar_andamento", "remember_about_entity", "retorno_ler_caso", "servico_etapa",
  ]);
  assertEquals(escritasDiretas, Object.keys(ESCRITAS_VERIFICADAS_DA_REDE).sort(), "lista verificada com nome que não é escrita low de SO_PELA_REDE");

  // As escritas de risco low que, pela rede, pedem confirmação (conferência de 26/09/2026).
  const escritasLowConfirmadas = [...SO_PELA_REDE]
    .filter((n) => porNome.get(n)!.risk === "low" && !ehLeituraPeloNome(n) && !rodaDiretoPelaRede(porNome.get(n)!))
    .sort();
  assertEquals(escritasLowConfirmadas, [
    "convert_external_quote_to_so", "create_composed_product", "review_entity_note",
  ]);
  // E nada de risco medium/high roda direto pela rede.
  for (const n of SO_PELA_REDE) {
    if (porNome.get(n)!.risk !== "low") assertEquals(rodaDiretoPelaRede(porNome.get(n)!), false, n);
  }
  // A verificação tem de dizer o porquê, não só o nome.
  for (const [nome, porque] of Object.entries(ESCRITAS_VERIFICADAS_DA_REDE)) {
    assertEquals(porque.trim().length > 20, true, `${nome} sem o porquê da verificação`);
  }
});

Deno.test("SO_PELA_REDE: a 'leitura pelo nome' que roda direto não escreve (o nome não mente)", () => {
  // O executor confia no nome (get_/list_/read_/check_/search_) para deixar rodar direto. Aqui se
  // confere, no corpo do execute, que nenhuma delas grava. Só o corpo do execute é lido: helper
  // em outra função não aparece — quem acrescentar leitura que delega tem de ler o helper.
  // Função do banco (.rpc) só as de RPC_SO_LEITURA_CONFERIDAS (11/10/2026: consultar_comprovantes
  // lê por comprovantes_consultar, conferida abaixo no texto da migration).
  const porNome = new Map(allTools.map((t) => [t.name, t]));
  const leituras = [...SO_PELA_REDE].filter((n) => ehLeituraPeloNome(n));
  assertEquals(leituras.length >= 10, true, `só ${leituras.length} leituras — o recorte quebrou?`);
  for (const n of leituras) {
    const corpo = String(porNome.get(n)!.execute);
    assertEquals(/\.(insert|update|upsert|delete)\(/.test(corpo), false, `${n} tem escrita no execute e passaria direto pela rede`);
    for (const m of corpo.matchAll(/\.rpc\(\s*["'`]([a-z_0-9]+)/g)) {
      assertEquals(RPC_SO_LEITURA_CONFERIDAS.has(m[1]), true, `${n} chama a função ${m[1]}, que ninguém conferiu como só leitura`);
    }
    assertEquals(/\.rpc\(\s*[^"'`\s]/.test(corpo), false, `${n} chama função do banco por nome montado: não dá para conferir`);
  }
  // A leitura de comprovantes chama a função conferida (se trocar de função, este teste tem de mudar junto).
  assertEquals(/\.rpc\(\s*["']comprovantes_consultar["']/.test(String(porNome.get("consultar_comprovantes")!.execute)), true);
});

Deno.test("acrescentadas que editam cadastro: serviço e fornecedor sem vendedor externo; vínculo de contato sem técnico", async () => {
  // Estão no perfil fixo, visíveis em todo turno (revisão final, 26/09/2026). O cargo é conferido
  // na lista (roles) E no execute — a lista só tira a tool da vista do modelo.
  const porNome = new Map(allTools.map((t) => [t.name, t]));
  for (const [nome, campo] of [["update_service", "service_id"], ["update_supplier", "supplier_id"]]) {
    const t = porNome.get(nome)!;
    assertEquals(t.roles, ["admin", "financial", "seller"], nome);
    const r = await t.execute({ [campo]: "x", name: "y" }, { userRole: "external_seller" } as any) as any;
    assertEquals(typeof r?.error, "string", `${nome} executou para o vendedor externo`);
  }
  const vinculo = porNome.get("link_contact_to_entity")!;
  assertEquals(vinculo.roles?.includes("technician"), false);
  const r = await vinculo.execute({ phone: "5547999990000", client_id: "c1" }, { userRole: "technician" } as any) as any;
  assertEquals(typeof r?.error, "string", "o técnico gravou vínculo de contato");
});

Deno.test("migration do perfil: versão 20260927090100, fora da faixa do financeiro (26/09 à noite), e única", () => {
  // Nasceu 20260926213000, vizinha de 20260926210000 (decisoes_do_dono, da sessão do financeiro,
  // já aplicada). Versão repetida ou fora de ordem quebra o db push de quem vier depois.
  const dir = new URL("../../../migrations/", import.meta.url);
  const arquivos = [...Deno.readDirSync(dir)].filter((e) => e.isFile && e.name.endsWith(".sql")).map((e) => e.name);
  const doPerfil = arquivos.filter((n) =>
    /set\s+description\s*=\s*'SEM EFEITO[^']*'\s+where\s+key\s*=\s*'ai_tool_profile_operacao'/i.test(Deno.readTextFileSync(new URL(n, dir)))
  );
  assertEquals(doPerfil, ["20260927090100_perfil_de_tools_no_codigo.sql"]);
  const versao = (n: string) => n.split("_")[0];
  assertEquals(arquivos.filter((n) => versao(n) === "20260927090100"), doPerfil, "outra migration usa a mesma versão");
  // A chave velha FICA (revisão final, 26/09/2026): é a rede de quem voltar o ai-agent a uma
  // versão que ainda lê a lista do banco — apagada, o código antigo devolveria TODAS as tools.
  const sql = Deno.readTextFileSync(new URL(doPerfil[0], dir)).replace(/--[^\n]*/g, "");
  assertEquals(/delete\s+from\s+public\.app_settings/i.test(sql), false, "a migration voltou a apagar a chave velha");
  assertEquals(/SEM EFEITO/.test(sql), true, "a descrição da chave velha tem de dizer que ela não muda mais nada");
});

Deno.test("comportamento: com o perfil ligado, o modelo recebe exatamente o de antes + as acrescentadas", async () => {
  // Fake do service-role: só o liga/desliga no banco, como fica em produção.
  const admin = {
    from(_t: string) {
      return {
        select: () => ({ in: async () => ({ data: [{ key: "ai_tool_profile", value: "operacao" }], error: null }) }),
        insert: () => ({ then: (r: (v: unknown) => void) => r({ data: null, error: null }) }),
      };
    },
  };
  let corpo: any = null;
  const original = globalThis.fetch;
  globalThis.fetch = (_i, init) => {
    corpo = JSON.parse(String(init?.body));
    return Promise.resolve(new Response(JSON.stringify({
      id: "g", choices: [{ message: { role: "assistant", content: "oi" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
  };
  try {
    await runAgentLoop({
      system: [{ type: "text", text: "teste" }],
      messages: [{ role: "user", content: [{ type: "text", text: "bom dia" }] }],
      tools: allTools,
      sessionId: "s",
      // item cancelado ligado (F5): a ferramenta com interruptor (ToolDef.ligadaPor) só aparece assim
      toolCtx: { sb: {}, admin, userId: "u", userRole: "admin", jwt: "", appOrigin: "", settings: { item_cancelado: "on", email_anexo_custo: "sombra" } },
    });
  } finally {
    globalThis.fetch = original;
  }
  const enviadas: string[] = corpo.tools.map((t: { function: { name: string } }) => t.function.name);

  // A regra ANTIGA do aplicarPerfilDeTools, reproduzida sobre as mesmas tools.
  const antigo = new Set([...BANCO_EM_26_09, ...SEMPRE_NO_PERFIL_ANTIGO]);
  const esperadoAntes = allTools.filter((t) => t.risk === "high" || antigo.has(t.name)).map((t) => t.name);

  assertEquals(ordenado(enviadas), ordenado(semRemovidas([...esperadoAntes, ...ACRESCENTADAS])));
  // E a ORDEM continua a de allTools (prefixo de cache estável).
  assertEquals(enviadas, allTools.map((t) => t.name).filter((n) => enviadas.includes(n)));
});

/**
 * Perfil enxuto do admin (05/10/2026): a rede do admin alcança TUDO que ficou fora de PERFIL_ADMIN,
 * e a "leitura pelo nome" roda direto, sem confirmação. Então nenhuma delas pode gravar. Chamada a
 * função do banco (.rpc) só para as conferidas como STABLE e sem insert/update/delete em 05/10.
 */
const RPC_SO_LEITURA_CONFERIDAS = new Set([
  "should_survey_service", "extrato_da_conta", "bi_margin_by_category", "get_entity_open_loops", "bi_revenue_by_brand",
  "whatsapp_pending_inbox", "bi_top_clients", "get_promo_candidates", "linhas_do_checklist", "checklist_do_mes",
  // Comprovantes (F2, 11/10/2026): conferida no texto da migration (teste abaixo).
  "comprovantes_consultar",
  // Retorno F3 (P8): a leitura de consultar_proposta_do_caso, conferida no texto da migration 20261208100500 (teste abaixo).
  "retorno_previa_ver",
  // Agrupar orçamentos (15/10/2026): a leitura de listar_orcamentos_para_agrupar, conferida no texto da
  // migration 20261015181000 (teste abaixo).
  "orcamentos_para_agrupar",
  // Agrupar OS (28/10/2026): a leitura de listar_os_para_agrupar, conferida no texto da migration que a cria
  // (teste abaixo).
  "os_para_agrupar",
  // Histórico de documentos (16/11/2026): a leitura de consultar_historico_documento, conferida no texto da migration
  // 20270121100100 (teste abaixo).
  "documento_historico",
]);

/**
 * documento_historico (histórico de documentos, 16/11/2026): a leitura que consultar_historico_documento chama e que a rede
 * roda direto. A última migration que a cria tem de ser stable + security definer, não gravar, e as funções private.* que ela
 * chama (direto ou uma dentro da outra) também: stable/immutable e sem insert/update/delete/perform.
 */
Deno.test("documento_historico só lê: stable, sem gravar, e as funções private.* que chama também só leem", () => {
  const limpar = (sql: string) => sql.replace(/--[^\n]*/g, "");
  const migrations = [...Deno.readDirSync(new URL("../../../migrations/", import.meta.url))]
    .filter((e) => e.isFile && e.name.endsWith(".sql")).map((e) => e.name).sort().reverse()
    .map((n) => limpar(Deno.readTextFileSync(new URL(`../../../migrations/${n}`, import.meta.url))));
  /** O cabeçalho e o corpo da função na ÚLTIMA migration que a cria (esquema public ou private). */
  const funcao = (esquema: string, nome: string) => {
    const re = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${esquema}\\.${nome}\\s*\\(`, "i");
    const sql = migrations.find((m) => re.test(m));
    assertEquals(!!sql, true, `nenhuma migration cria ${esquema}.${nome}`);
    const resto = sql!.slice(sql!.search(re));
    const abre = resto.match(/\$([a-z_]*)\$/i)!;
    const ini = resto.indexOf(abre[0]) + abre[0].length;
    return { cabecalho: resto.slice(0, ini).toLowerCase(), corpo: resto.slice(ini, resto.indexOf(abre[0], ini)).toLowerCase() };
  };
  const GRAVA_AQUI = /\b(insert\s+into|update\s+public\.|delete\s+from|perform\s+)/;
  const principal = funcao("public", "documento_historico");
  assertEquals(principal.corpo.length > 500, true, "corpo de documento_historico vazio — o recorte quebrou?");
  assertEquals(/\bstable\b/.test(principal.cabecalho) && /security\s+definer/.test(principal.cabecalho), true,
    "documento_historico tem de ser stable e security definer");
  assertEquals(GRAVA_AQUI.test(principal.corpo), false, "documento_historico grava e a rede a roda sem confirmação");
  assertEquals([...principal.corpo.matchAll(/public\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]), [], "documento_historico chama função public.*");
  const vistas = new Set<string>();
  const fila = [...principal.corpo.matchAll(/private\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]);
  while (fila.length) {
    const f = fila.shift()!;
    if (vistas.has(f)) continue;
    vistas.add(f);
    const g = funcao("private", f);
    assertEquals(/\b(stable|immutable)\b/.test(g.cabecalho), true, `private.${f} (chamada por documento_historico) não é stable`);
    assertEquals(GRAVA_AQUI.test(g.corpo), false, `private.${f} (chamada por documento_historico) grava`);
    for (const m of g.corpo.matchAll(/private\.([a-z_0-9]+)\s*\(/g)) fila.push(m[1]);
    for (const m of g.corpo.matchAll(/public\.([a-z_0-9]+)\s*\(/g)) {
      assertEquals(["is_admin_or_financial"].includes(m[1]), true, `private.${f} chama public.${m[1]}, que ninguém conferiu`);
    }
  }
  assertEquals(vistas.size >= 5, true, `só ${vistas.size} funções private.* — o recorte quebrou?`);
});

/** O corpo ($$ … $$) da função `nome` no texto da migration, sem comentários, em minúsculas. */
function corpoDaFuncao(sql: string, nome: string): { cabecalho: string; corpo: string } {
  const limpo = sql.replace(/--[^\n]*/g, "");
  const inicio = limpo.search(new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${nome}\\s*\\(`, "i"));
  assertEquals(inicio >= 0, true, `a migration não cria public.${nome}`);
  const resto = limpo.slice(inicio);
  const abre = resto.match(/\$([a-z_]*)\$/i);
  assertEquals(!!abre, true, "corpo da função sem delimitador $$");
  const corpoIni = resto.indexOf(abre![0]) + abre![0].length;
  return {
    cabecalho: resto.slice(0, corpoIni).toLowerCase(),
    corpo: resto.slice(corpoIni, resto.indexOf(abre![0], corpoIni)).toLowerCase(),
  };
}

Deno.test("orcamentos_para_agrupar só lê: stable, sem insert/update/delete e só chama funções de leitura", () => {
  const dir = new URL("../../../migrations/", import.meta.url);
  const { cabecalho, corpo } = corpoDaFuncao(Deno.readTextFileSync(new URL("20261015181000_agrupar_orcamentos_assistente.sql", dir)), "orcamentos_para_agrupar");
  assertEquals(corpo.length > 200, true, "corpo da função vazio — o recorte quebrou?");
  assertEquals(/\bstable\b/.test(cabecalho) && /security\s+definer/.test(cabecalho), true, "a leitura tem de ser stable e security definer");
  assertEquals(/\b(insert\s+into|update\s+public\.|delete\s+from|perform\s+)/.test(corpo), false, "orcamentos_para_agrupar grava");
  const chamadas = new Set([...corpo.matchAll(/public\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]));
  // Só leitura: o cargo, os vínculos (stable, migration 20261015180000) e o total calculado (calc_so_totals, stable).
  assertEquals([...chamadas].sort(), ["_orcamento_vinculos_que_prendem", "calc_so_totals", "is_admin_or_financial"]);
  // _orcamento_vinculos_que_prendem é sql stable e só faz exists/select.
  const vinculos = corpoDaFuncao(
    Deno.readTextFileSync(new URL("20261015180000_agrupar_orcamentos.sql", dir)), "_orcamento_vinculos_que_prendem");
  assertEquals(/\bstable\b/.test(vinculos.cabecalho), true, "_orcamento_vinculos_que_prendem deixou de ser stable");
  assertEquals(/\b(insert\s+into|update\s+public\.|delete\s+from|perform\s+)/.test(vinculos.corpo), false, "_orcamento_vinculos_que_prendem grava");
  // A versão que vale é a da ÚLTIMA migration que a recria (agrupar OS, 28/10/2026, mudou só o filtro por tipo):
  // a mesma régua vale para ela.
  const atual = corpoDaFuncao(ultimaMigrationQueCria("orcamentos_para_agrupar")!, "orcamentos_para_agrupar");
  assertEquals(/\bas\s+\$[a-z_]*\$\s*$/.test(atual.cabecalho.trimEnd()), true,
    "a versão atual de orcamentos_para_agrupar não abre o corpo com $$ (um 'as $' solto quebra a migration)");
  assertEquals(/\bstable\b/.test(atual.cabecalho) && /security\s+definer/.test(atual.cabecalho), true, "a versão atual tem de ser stable e security definer");
  assertEquals(/\b(insert\s+into|update\s+public\.|delete\s+from|perform\s+)/.test(atual.corpo), false, "a versão atual de orcamentos_para_agrupar grava");
  assertEquals([...new Set([...atual.corpo.matchAll(/public\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]))].sort(),
    ["_orcamento_vinculos_que_prendem", "calc_so_totals", "is_admin_or_financial"]);
});

/**
 * os_para_agrupar (agrupar OS, 28/10/2026): a leitura que a listar_os_para_agrupar chama e que a rede do admin
 * roda direto. A ÚLTIMA migration que cria a função (as de agrupar OS foram escritas em paralelo; a assinatura
 * pode ser recriada) tem de ser stable + security definer, não gravar, e só chamar funções que também só leem:
 * as já conferidas acima ou as que alguma migration cria como stable/immutable sem insert/update/delete.
 */
const DIR_DAS_MIGRATIONS = new URL("../../../migrations/", import.meta.url);
const criaAFuncao = (nome: string) => new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${nome}\\s*\\(`, "i");
/** O texto da última migration (pela ordem do nome) que cria public.`nome`, ou null. */
function ultimaMigrationQueCria(nome: string): string | null {
  const arquivos = [...Deno.readDirSync(DIR_DAS_MIGRATIONS)].filter((e) => e.isFile && e.name.endsWith(".sql")).map((e) => e.name).sort();
  for (const a of arquivos.reverse()) {
    const sql = Deno.readTextFileSync(new URL(a, DIR_DAS_MIGRATIONS));
    if (criaAFuncao(nome).test(sql.replace(/--[^\n]*/g, ""))) return sql;
  }
  return null;
}
const GRAVA = /\b(insert\s+into|update\s+public\.|delete\s+from|perform\s+)/;
const LEITURAS_JA_CONFERIDAS = new Set(["is_admin_or_financial", "calc_so_totals", "_orcamento_vinculos_que_prendem"]);
const migrationDaLeituraDeOS = ultimaMigrationQueCria("os_para_agrupar");

Deno.test({
  name: "os_para_agrupar só lê: stable, sem insert/update/delete e só chama funções de leitura",
  // Enquanto o pacote BANCO não escreveu a migration, fica ignorado; no fechamento ela existe e roda.
  ignore: !migrationDaLeituraDeOS,
  fn() {
    const { cabecalho, corpo } = corpoDaFuncao(migrationDaLeituraDeOS!, "os_para_agrupar");
    assertEquals(/\bas\s+\$[a-z_]*\$\s*$/.test(cabecalho.trimEnd()), true, "os_para_agrupar não abre o corpo com $$");
    assertEquals(corpo.length > 200, true, "corpo da função vazio — o recorte quebrou?");
    assertEquals(/\bstable\b/.test(cabecalho) && /security\s+definer/.test(cabecalho), true, "a leitura tem de ser stable e security definer");
    assertEquals(GRAVA.test(corpo), false, "os_para_agrupar grava");
    const chamadas = new Set([...corpo.matchAll(/public\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]));
    for (const f of chamadas) {
      if (LEITURAS_JA_CONFERIDAS.has(f)) continue;
      const sql = ultimaMigrationQueCria(f);
      assertEquals(!!sql, true, `os_para_agrupar chama public.${f}, que nenhuma migration do repositório cria — confira à mão`);
      const g = corpoDaFuncao(sql!, f);
      assertEquals(/\b(stable|immutable)\b/.test(g.cabecalho), true, `public.${f} (chamada por os_para_agrupar) não é stable`);
      assertEquals(GRAVA.test(g.corpo), false, `public.${f} (chamada por os_para_agrupar) grava`);
    }
  },
});

/**
 * comprovantes_consultar (migration 20261011202000, LOTE BANCO da F2): a função que a
 * consultar_comprovantes chama e que a rede roda direto. Confere no TEXTO da migration que o corpo
 * dela não grava nada nem chama função que grava. Enquanto o arquivo não existe no ramo (os lotes
 * da F2 são escritos em paralelo), o teste fica ignorado — no fechamento ele existe e roda.
 */
const MIGRATION_DAS_LEITURAS_DE_CMP = new URL("../../../migrations/20261011202000_comprovantes_conversa_rpcs.sql", import.meta.url);
const migrationDasLeiturasExiste = (() => {
  try {
    return Deno.statSync(MIGRATION_DAS_LEITURAS_DE_CMP).isFile;
  } catch {
    return false;
  }
})();

Deno.test({
  name: "comprovantes_consultar só lê: nenhum insert/update/delete nem rota que grava no corpo da função",
  ignore: !migrationDasLeiturasExiste,
  fn() {
    const sql = Deno.readTextFileSync(MIGRATION_DAS_LEITURAS_DE_CMP).replace(/--[^\n]*/g, "");
    const inicio = sql.search(/create\s+or\s+replace\s+function\s+public\.comprovantes_consultar\s*\(/i);
    assertEquals(inicio >= 0, true, "a migration não cria public.comprovantes_consultar");
    // O corpo vai do primeiro $$ (ou $tag$) depois do cabeçalho até o fechamento igual.
    const resto = sql.slice(inicio);
    const abre = resto.match(/\$([a-z_]*)\$/i);
    assertEquals(!!abre, true, "corpo da função sem delimitador $$");
    const corpoIni = resto.indexOf(abre![0]) + abre![0].length;
    const corpo = resto.slice(corpoIni, resto.indexOf(abre![0], corpoIni)).toLowerCase();
    assertEquals(corpo.length > 50, true, "corpo da função vazio — o recorte quebrou?");
    assertEquals(/\b(insert\s+into|update\s+public\.|delete\s+from|perform\s+public\.)/.test(corpo), false,
      "comprovantes_consultar grava (ou chama rota) e a rede a roda sem confirmação");
    for (const rota of ["_comprovante_gravar", "comprovante_cancelar", "anotar_transacao", "lancar_no_caixa", "so_expense_add"]) {
      assertEquals(corpo.includes(rota), false, `comprovantes_consultar chama ${rota}`);
    }
  },
});

Deno.test("retorno_previa_ver só lê: stable, sem insert/update/delete/perform e sem chamar retorno_cartao_vivo, que grava", () => {
  const url = new URL("../../../migrations/20261208100500_retorno_f3_decidir.sql", import.meta.url);
  const sql = Deno.readTextFileSync(url).replace(/--[^\n]*/g, "");
  const inicio = sql.search(/create\s+or\s+replace\s+function\s+public\.retorno_previa_ver\s*\(/i);
  assertEquals(inicio >= 0, true, "a migration não cria public.retorno_previa_ver");
  const resto = sql.slice(inicio);
  const cabecalho = resto.slice(0, resto.indexOf("$$")).toLowerCase();
  assertEquals(/\bstable\b/.test(cabecalho), true, "retorno_previa_ver tem de ser stable");
  const corpoIni = resto.indexOf("$$") + 2;
  const corpo = resto.slice(corpoIni, resto.indexOf("$$", corpoIni)).toLowerCase();
  assertEquals(corpo.length > 50, true, "corpo da função vazio — o recorte quebrou?");
  const GRAVA = /\b(insert\s+into|update\s+public\.|delete\s+from|perform\b)/;
  assertEquals(GRAVA.test(corpo), false, "retorno_previa_ver grava (ou chama rota) e a rede a roda sem confirmação");
  assertEquals(corpo.includes("retorno_cartao_vivo"), false, "retorno_cartao_vivo encerra o cartão com update");
});

Deno.test("rede do admin: toda leitura pelo nome que roda direto só lê (rpc só às funções conferidas)", () => {
  const leituras = allTools.filter((t) => !PERFIL_ADMIN.has(t.name) && rodaDiretoPelaRede(t) && ehLeituraPeloNome(t.name));
  assertEquals(leituras.length >= 20, true, `só ${leituras.length} leituras — o recorte quebrou?`);
  for (const t of leituras) {
    const corpo = String(t.execute);
    assertEquals(/\.(insert|update|upsert|delete)\(/.test(corpo), false, `${t.name} grava e passaria direto pela rede do admin`);
    for (const m of corpo.matchAll(/\.rpc\(\s*["'`]([a-z_0-9]+)/g)) {
      assertEquals(RPC_SO_LEITURA_CONFERIDAS.has(m[1]), true, `${t.name} chama a função ${m[1]}, que ninguém conferiu como só leitura`);
    }
  }
  for (const n of ["check_in_service_order", "check_out_service_order"]) assertEquals(ehLeituraPeloNome(n), false, n);
  for (const n of ["listar_x", "consultar_x", "verificar_x", "buscar_x", "resultado_x"]) assertEquals(ehLeituraPeloNome(n), true, n);
});

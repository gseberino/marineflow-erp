// Bancada da Agenda de Produção: um Postgres em memória (PGlite) com o pedaço do snapshot de produção que a
// agenda lê e as migrations do worktree por cima. Nada vai para produção; não lê .env nem credencial.
//
//   import { criarBancada } from './bancada.mjs';
//   const { db, migrations } = await criarBancada({ ate: '20261024160200', fixture: true });
//
// Monta, nesta ordem:
//   1. o "Supabase de mentira": papéis anon/authenticated/service_role, os privilégios PADRÃO do Supabase em
//      public (tabela e função novas nascem com anon — é isso que prova os REVOKEs das migrations), schema auth
//      com auth.uid() lendo o claim (request.jwt.claim.sub), extensões unaccent e btree_gist;
//   2. as tabelas reais do snapshot (supabase/schemas/producao/02-tabelas.sql), só com colunas, PK, UNIQUE e
//      CHECK (sem as FKs do snapshot), mais as colunas que migrations posteriores ao snapshot acrescentaram e (Fase 4)
//      as tabelas de depois do snapshot em DDL mínima (TABELAS_DEPOIS_DO_SNAPSHOT: comprovantes);
//   3. a view product_availability e as funções reais do snapshot (05-funcoes.sql) COM a ACL de produção, as
//      sequências e os índices únicos de que essas funções dependem (01-sequencias.sql, 04-indices.sql) e a RLS de
//      produção das tabelas que as policies da agenda atravessam (08-politicas-rls.sql: payees é fechada para o
//      técnico — sem isso, uma policy que lesse payees direto passaria aqui e nunca casaria em produção);
//   3b. (Fase 3) os gatilhos de produção que a conclusão atravessa (07-triggers.sql: recebíveis e OS concluída) e as
//      migrations POSTERIORES ao snapshot que a Fase 3 lê, aplicadas inteiras e uma vez só, como estão em produção
//      (MIGRATIONS_DEPOIS_DO_SNAPSHOT: o acerto de diárias de 06/10, que trava o dia pago);
//   4. as migrations do worktree a partir de 20261024150000, em ordem, DUAS vezes (prova de idempotência),
//      menos o que é dado de produção e não estrutura (a faxina 20261024153000, os modos em sombra 20261025101000,
//      20261026101000, 20261027101000, 20261028101000 e 20261029101000 e o acento das cidades 20261027102000: na bancada quem
//      liga os modos é cada teste),
//      cada versão registrada em
//      supabase_migrations.schema_migrations como em produção. A semente 20261024161000 entra: na bancada vazia ela não
//      acha diária e não semeia (a fixture semeia o dia 23/10). `ate` corta a lista (cada pacote testa até a sua). Na 2ª
//      rodada, a view que uma migration mais nova recriou com colunas a mais sai antes da antiga (VIEWS_RECRIADAS_DEPOIS),
//      e a função a que uma mais nova deu default, também (FUNCOES_COM_DEFAULT_DEPOIS); (19/11/2026) a migration que termina
//      com o próprio registro ("insert into supabase_migrations.schema_migrations …;", sem on conflict, como o dono aplica)
//      roda na 2ª rodada sem essa linha (a bancada já registrou a versão: a linha repetida só daria chave duplicada);
//      (02/12/2026) a migration de CALCOS_DA_BANCADA roda só o pedaço que a bancada sabe rodar (o calço, tirado do arquivo);
//   5. com `fixture`, scripts/bancada-agenda/fixture-2310.sql (a carteira sintética de 23/10).
//
// O RELÓGIO DA BANCADA (correção C2 da Fase 5): o now() do PGlite é o Date.now() do Node, e a bancada o FIXA em
// RELOGIO_DA_BANCADA (ter 27/10/2026 15:00 de Brasília, andando a partir dali) — o dia em que as fixtures das Fases 1 a 5
// foram escritas. Sem isso, os testes que leem o relógio real vencem: a trava da fila do cliente revalida em
// greatest(now(), scheduled_for), e com o relógio depois de ter 03/11/2026 (os dias do plano da fixture-fase5) a fila
// recusa e os testes da Fase 5 que enfileiram quebram (provado com o relógio do processo em 04/11 e 25/11). Nada muda em
// produção: o relógio de mentira só existe neste processo de teste. BANCADA_RELOGIO troca a hora (ISO) ou, com "real",
// deixa o relógio de verdade. Se o PGlite deixar de seguir o Date.now(), a bancada para com o erro (nunca roda calada
// com o relógio real).
//
// O PGlite vem da bancada dos comprovantes (0.5.8), fora do repo: PGLITE_DIR troca a pasta.
// Se o PGlite recusar algum DEFAULT ou sintaxe do snapshot, a troca vai na lista TROCAS_DO_SNAPSHOT abaixo,
// nunca no snapshot.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SNAP = join(RAIZ, 'supabase', 'schemas', 'producao');
const MIG = join(RAIZ, 'supabase', 'migrations');
export const TESTES = join(RAIZ, 'supabase', 'tests');
const PGLITE_DIR = process.env.PGLITE_DIR ?? 'D:/IA-HBR/comprovantes-bancada/pglite-ensaio';

/** A 1ª migration da Agenda de Produção (Fase 0). As anteriores já estão no snapshot (ou não importam aqui). */
export const PRIMEIRA = '20261024150000';
/** Dado de produção: não entra na bancada (a fixture faz o papel do dado). */
export const FORA_DA_BANCADA = new Set([
  '20261024153000_faxina_agenda_fase0.sql',
  // Fase 2 (P6): os modos de desligado para sombra. Na bancada cada teste liga o modo que precisa.
  '20261025101000_agenda_fase2_sombra.sql',
  // Fase 3 (P7): modo_equipe e modo_diaria em sombra e a semente de agenda_equipe_contato (a fixture-fase3 faz o papel).
  '20261026101000_agenda_fase3_sombra.sql',
  // Fase 4 (P6): os três modos do material em sombra e o original herdado das linhas antigas; e a correção opcional do
  // acento das cidades dos fornecedores (NOVO-agenda-30, OK à parte). Os testes de cada uma as rodam numa subtransação.
  '20261027101000_agenda_fase4_sombra.sql',
  '20261027102000_fornecedores_cidade_com_acento.sql',
  // Fase 5 (P6, nome fixado pelo P1): modo_cliente em sombra. O teste dela a roda numa subtransação.
  '20261028101000_agenda_fase5_sombra.sql',
  // Fase 6 (P8; o nome é o da spec-fase6 §5.8, fixado no P1): modo_aprendizado em sombra. O teste dela a roda numa
  // subtransação; na bancada cada teste liga o modo que precisa.
  '20261029101000_agenda_fase6_sombra.sql',
  // Fase 7a (P7; o nome é o da spec-fase7a §9 e do fase7-registro §3, fixado no P1): os 5 modos do gestor em sombra. O teste dela
  // a roda numa subtransação; na bancada cada teste liga o modo que precisa.
  '20261031100990_agenda_fase7a_sombra.sql',
  // Fase 7b (P5; o nome é o da spec-fase7b §R4.7 e do fase7-registro §3, fixado no P1): os 5 modos da etapa (modo_dias, modo_dupla,
  // modo_sabado, modo_cadastro, modo_chamar) em sombra. O teste dela a roda numa subtransação; na bancada cada teste liga o modo que
  // precisa.
  '20261101100900_agenda_fase7b_sombra.sql',
  // Fase 7c (P7; o nome é o da spec-fase7c §R5.5 e do fase7-registro §3, fixado no P1): os 4 modos da etapa (modo_habilidade,
  // modo_lider, modo_habilidade_propor e modo_tarefas) em sombra. O teste dela a roda numa subtransação; na bancada cada teste liga o
  // modo que precisa.
  '20261102100600_agenda_fase7c_sombra.sql',
  // Fase 7d (P8; o nome é o da spec-fase7d §5.9, R6.2, fixado no P1): a semente dos locais, o onde_fica_desde e os 6 modos da etapa
  // em sombra. O teste dela (agenda_fase7d_semente.sql) a roda numa subtransação; na bancada cada teste liga o modo que precisa.
  '20261107100900_agenda_fase7d_semente.sql',
  // Fase 7f (P1): os 6 modos de desligado para sombra (o P8 cria; o nome fica fixado aqui, R8.2). Na bancada cada teste liga o modo que precisa.
  '20261109100900_agenda_fase7f_sombra.sql',
  // Fase 7f (P9, o final): o previsto, o convite e as camadas do cliente de desligado para sombra (a trava recusa sem as funções de P5, P6 e P9). O agenda_fase7f_final.sql
  // o roda numa subtransação; na bancada cada teste liga o modo que precisa.
  '20261109101900_agenda_fase7f_sombra_equipe_cliente.sql',
  // Fase 7e (P1): os 6 modos de desligado para sombra e o resto do dado (o P8 cria; o nome fica fixado aqui, R7.2 e R7.13). Na bancada cada teste liga o modo que precisa. O agenda_fase7e_dado.sql
  // a roda numa subtransação.
  '20261111100900_agenda_fase7e_dado.sql',
  // Fase 7g (P1): os 4 modos de desligado para sombra, marcacoes_desde e o resto do dado (o P7 cria; o nome fica fixado aqui, spec-fase7g R9.2 e §5.8). Na bancada cada teste liga o
  // modo que precisa. O agenda_fase7g_modos.sql a roda numa subtransação.
  '20261112100990_agenda_fase7g_modos.sql',
  // Retorno rápido ao cliente F0 (rebase de 05/11; spec-fase7d R6.0): as 5 migrations de OUTRA sessão, já aplicadas em produção, com data
  // depois de PRIMEIRA. Nenhuma recria função da agenda nem mexe em lista fechada dela (só whatsapp_messages, whatsapp_blocked_numbers e
  // gatilhos em whatsapp_send_queue e whatsapp_messages), e a bancada não modela o que elas atravessam: _texto_simples (20261007150000),
  // whatsapp_leads, vessel_contacts, clients.generico e o pg_cron. Sem isto a bancada para na 20261106100100, a 1ª que a compila.
  '20261105100000_retorno_f0a_canal_bloqueado.sql',
  '20261106100000_retorno_f0b_quem_escreve.sql',
  '20261106100100_retorno_f0b_parar.sql',
  '20261106100200_retorno_f0b_esperando.sql',
  '20261106100300_retorno_f0b_medidas.sql',
  // Retorno F0a-2 (rebase de 06/11): o gatilho que mascara o PIN em whatsapp_messages, de OUTRA sessão e já em produção. Só atravessa
  // app_users e whatsapp_messages, e a 7d não lê essa tabela. O dado das linhas antigas é outra migration, com OK próprio.
  '20261106100400_pin_mascarar_chegada.sql',
  // Limpeza do PIN nas mensagens antigas (dado de OUTRA sessão, já aplicado em produção; entra na main em 71dafe2f): só apaga texto de whatsapp_messages, que a agenda não lê.
  '20261106100500_pin_limpar_antigas.sql',
  // Retorno F0b-1 (pacote de 08/11, de OUTRA sessão e já em produção; entra na main em c1a1d9a9): tabelas do retorno e colunas em clients e whatsapp_leads, que a bancada
  // não modela. Não recriam função da agenda (só chamam). O retorno tem a bancada própria.
  '20261116100000_retorno_f1_config.sql',
  '20261116100100_retorno_f1_tabelas.sql',
  '20261116100200_retorno_f1_silencio.sql',
  '20261116100250_retorno_f1_vinculos.sql',
  // Retorno F1 (o resto), F2, F3 e F4 (rebase da 7e de 11/11 sobre 4ac1528d; de OUTRA sessão, as 39 já em produção): dependem das tabelas da F0b-1 (retorno_config e as outras,
  // acima, fora) e de colunas em service_orders e whatsapp_leads que a bancada não modela. Nenhuma recria função de fora do retorno (procurado nas 39 em 11/11: só funções
  // nascidas em migrations do retorno: retorno_*, _retorno_*, parceiro_*, _parceiro_*, canal_pode_enviar, quem_escreve, _cliente_ja_apresentada, _fila_retorno_conta); o único gatilho fora das tabelas do retorno é a contagem em whatsapp_send_queue. O retorno tem a bancada própria.
  // A correção do NOVO-agenda-98 (20261113100000) NÃO está aqui: ela recria _agenda_vigia_limpeza e roda na bancada.
  '20261116100300_retorno_f1_sinais.sql',
  '20261116100400_retorno_f1_prazo_texto.sql',
  '20261116100500_retorno_f1_canal.sql',
  '20261116100600_retorno_f1_abrir.sql',
  '20261116100700_retorno_f1_pegar.sql',
  '20261116100800_retorno_f1_vigia.sql',
  '20261116100900_retorno_f1_fila.sql',
  '20261116101000_retorno_f1_resumo.sql',
  '20261116101100_retorno_f1_cron.sql',
  '20261123100000_retorno_f2_base.sql',
  '20261123100100_retorno_f2_palavras.sql',
  '20261123100150_retorno_f2_lista.sql',
  '20261123100200_retorno_f2_fatos.sql',
  '20261123100300_retorno_f2_modelos.sql',
  '20261123100400_retorno_f2_cartao.sql',
  '20261123100500_retorno_f2_decidir.sql',
  '20261123100600_retorno_f2_saidas.sql',
  '20261123100700_retorno_f2_carona.sql',
  '20261123100800_retorno_f2_resumo.sql',
  '20261123100900_retorno_f2_vigia.sql',
  '20261201100000_retorno_f2_acorde.sql',
  '20261208100000_retorno_f3_base.sql',
  '20261208100100_retorno_f3_parecido.sql',
  '20261208100200_retorno_f3_previa.sql',
  '20261208100300_retorno_f3_textos.sql',
  '20261208100400_retorno_f3_cartao.sql',
  '20261208100500_retorno_f3_decidir.sql',
  '20261208100600_retorno_f3_medidas.sql',
  '20270105100000_retorno_f4_base.sql',
  '20270105100100_retorno_f4_identificacao.sql',
  '20270105100200_retorno_f4_regra.sql',
  '20270105100300_retorno_f4_textos.sql',
  '20270105100400_retorno_f4_canal.sql',
  '20270105100500_retorno_f4_aviso.sql',
  '20270105100600_retorno_f4_painel.sql',
  '20270105100700_retorno_f4_cartao.sql',
  '20270105100800_retorno_f4_mao.sql',
  '20270105100900_retorno_f4_c13.sql',
  '20270105101000_retorno_f4_medidas.sql',
  // Retorno (12/11/2026): recria retorno_carona/retorno_dito/_retorno_dito_pessoal, que leem as tabelas da F0b-1.
  '20261112200000_retorno_update_com_where.sql',
  // Merge do main (28/10/2026): migrations de OUTRAS sessões, já aplicadas em produção, que caíram depois de PRIMEIRA
  // pela data. Mexem em diárias (conta corrente, recibo, lote, anotação × CPF) e no agrupar OS — tabelas que a bancada
  // não modela (anotacoes_do_extrato, orcamento_agrupamentos, os_agrupamento_movidos…) e funções que a agenda não chama
  // (nenhum objeto em comum com as migrations da agenda). Em produção já rodaram; aqui ficam de fora, como as de antes
  // de PRIMEIRA. PÓS-MERGE (C, 29/10/2026): o agrupar_os (20261028120000) VOLTOU para a bancada — a 20261029110000 recria o
  // agrupar e o desagrupar conhecendo a agenda, e o teste dela (agenda_posmerge_agrupar.sql) roda o agrupar de verdade; as
  // tabelas que ele atravessa entraram em TABELAS e as duas migrations de agrupar orçamentos, em MIGRATIONS_DEPOIS_DO_SNAPSHOT.
  // O "Fechar juntas" (20261028190000, main de 28/10: o cadastro genérico não agrupa, a chegada no barco conta como execução,
  // OS com nota viva não cancela) também fica DENTRO: ele recria _os_impedimento_para_agrupar e _os_execucao_iniciada, que o
  // agrupar da bancada tem de usar como em produção (a 20261029110000 recria a sua versão do impedimento).
  '20261027120000_diarias_leitura_certa.sql',
  '20261027150000_diarias_so_categoria_diarias.sql',
  '20261027180000_diarias_recibo_de_servicos.sql',
  '20261027200000_diarias_em_lote.sql',
  '20261027210000_diarias_recibo_assinado.sql',
  '20261028150000_diarias_anotacao_e_banco_pelo_cpf.sql',
  // Main de 12/11 (831f9c00, outra sessão): os serviços do prestador na conta corrente — recria a conta corrente e o resumo dos
  // freelancers (que a bancada não carrega: lê diarias_pagamentos_divididos, de 20261011301000, antes de PRIMEIRA) e põe colunas e
  // gatilhos em commissions. Nenhuma função da agenda a chama; como as diárias acima, fica de fora.
  '20270105102000_servicos_do_prestador.sql',
  // Main de 12/11 (f291dd5a, outra sessão): o Gmail hbr.boats como 3ª caixa (insert em email_accounts com imap_host, coluna da 20261008100000, de antes de PRIMEIRA, que a
  // bancada não carrega). Nenhuma função da agenda lê e-mail; sem isto, quem sobe a bancada sem `ate` (os evals) parava aqui: "column imap_host does not exist".
  '20270105110000_email_gmail_hbr_boats.sql',
  // Retorno F5 (session/retorno-f5, 2bab9f1b, de OUTRA sessão; vai à main em 13/11 à noite): como a F1 a F4, depende das tabelas do retorno (retorno_config,
  // retorno_saidas, retorno_cartao_itens…) e de colunas em service_orders que a bancada não modela. Não recria nenhuma função da agenda (procurado nas 11 em 13/11:
  // retorno_*, _retorno_*, orcamento_*, _orcamento_*, canal_pode_enviar, parceiro_detectar_pdf, _cliente_ja_apresentada, _agrupar_orcamentos_reabrindo,
  // _desagrupar_orcamentos_desfazer). Os nomes entram antes de a F5 chegar (consertos de 13/11): com ou sem ela no worktree, a bancada sobe igual.
  '20270112100000_retorno_f5_base.sql',
  '20270112100100_retorno_f5_envio.sql',
  '20270112100150_retorno_f5_pdf_mao_f4.sql',
  '20270112100200_retorno_f5_cadencia.sql',
  '20270112100300_retorno_f5_textos.sql',
  '20270112100400_retorno_f5_canal.sql',
  '20270112100500_retorno_f5_aceite.sql',
  '20270112100600_retorno_f5_cartao.sql',
  '20270112100700_retorno_f5_desfecho.sql',
  '20270112100800_retorno_f5_medidas.sql',
  '20270112100900_retorno_f5_dado.sql',
  // Retorno (baff4298, de OUTRA sessão; na main desde 13/11 à noite): recria só retorno_abrir (o fornecedor ativo sem OS não ganha recibo), que declara
  // public.retorno_config: sem as tabelas do retorno, a bancada parava aqui ("type public.retorno_config does not exist"). Não toca em função da agenda.
  '20270112101000_retorno_fornecedor_sem_os.sql',
  // Histórico de documentos (50fc9f78, de OUTRA sessão; na main desde 16/11): cria o schema private, as funções private.historico_* e documento_*, e gatilhos em
  // audit_log, service_orders, service_order_parts, service_order_services e orcamento_envios. A bancada não modela o schema private: sem isto ela parava na 1ª
  // ("schema private does not exist", 17/11). Não recria nenhuma função da agenda (procurado nas 5 em 17/11: só private.*, documento_historico e
  // documento_restaurar); os gatilhos novos ficam de fora da bancada, como os do retorno.
  '20270121100000_historico_de_documentos_captura.sql',
  '20270121100100_historico_de_documentos_consulta.sql',
  '20270121100200_historico_de_documentos_restaurar.sql',
  '20270121100300_historico_retrato_inicial.sql',
  '20270121100400_historico_mudanca_so_no_formato.sql',
  // Revisão de documentos (55b94f39, de OUTRA sessão; na main desde 17/11 à noite): usa o schema private (private.revisao_* e documento_*), cria
  // public.documento_revisoes e os gatilhos trg_revisao_envio (orcamento_envios) e trg_revisao_aprovacao (service_orders). Sem o schema private a bancada
  // parava nela (18/11). Não recria nenhuma função da agenda (procurado em 18/11: só private.*, documento_revisao_* e documento_revisoes); os gatilhos
  // novos ficam de fora da bancada, como os do Histórico.
  '20270123100000_revisao_de_documentos.sql',
  // Retorno, decisões do dono de 20/11/2026 (ramo session/retorno-decisoes-2011): retorno_config, retorno_f3_medidas, retorno_previa, retorno_saidas e as
  // funções do retorno (recria _retorno_item_montar, _retorno_triar, retorno_pegar, _retorno_texto e _retorno_pedido_de_servico). Não recria função da
  // agenda; o retorno tem a bancada própria.
  '20270214100000_retorno_f3_meta_e_medidas.sql',
  '20270214100100_retorno_f3_audio_cria_orc.sql',
  '20270214100200_retorno_f1_formulario_numero_novo.sql',
  // Via do técnico v2, F2 (de OUTRA sessão; na main desde 20/11): só funções private._via_* e _linha_instrucao_*, o CHECK de ai_suggestion_reviews e um
  // gatilho em service_order_services; usa public.ai_jobs, que a bancada não modela ("relation public.ai_jobs does not exist", 23/11). Não recria função da
  // agenda (procurado em 23/11: nenhuma public.agenda_*, _agenda_*, os_* ou _os_*).
  '20270131100000_via_instrucao_rascunhos.sql',
  // Assinaturas (NOVO-historico-03, de OUTRA sessão; na main desde 20/11): a policy de service_order_signatures e um ALTER em
  // detect_so_change_after_signature, que a bancada não modela ("function ... does not exist", 23/11). Não toca em função da agenda.
  '20270211100000_assinaturas_admin_financeiro_altera.sql',
  // Cobranças só admin/financeiro (de OUTRA sessão; na main desde 21/11): só as policies de collections, com is_external_seller, que a bancada não
  // modela ("function ... does not exist", 23/11). Não toca em função da agenda.
  '20270212120000_cobrancas_so_admin_financeiro.sql',
  // Financeiro e gateway (de OUTRAS sessões; na main de 24 e 25/11): pagamentos da semana, posição e calendário do cartão, a falha do gateway antes
  // do prazo e a baixa do recebimento pelo boleto. A bancada parava na 1ª ("relation public.bank_connections does not exist", 25/11). Nenhuma recria
  // função da agenda (procurado em 25/11: nenhuma agenda_*, _agenda_*, os_registrar_* nem agenda_perguntas).
  '20270224100000_pagamentos_da_semana.sql',
  '20270225100000_posicao_do_cartao.sql',
  '20270226140000_gateway_falha_antes_do_prazo.sql',
  '20270227100000_tela_le_calendario_do_cartao.sql',
  '20270228100000_baixa_do_recebimento_pelo_boleto.sql',
  // Leva B do assistente (na main de 25/11). V1: a tabela assistente_quedas é criada sem "if not exists", e a 2ª rodada da bancada para nela
  // ("relation \"assistente_quedas\" already exists", 26/11). S5: grava ai_max_assinantes com o único administrador ativo e recusa se não
  // houver exatamente um ("esperava 1 administrador ativo (o assinante), achei 0", 26/11). Nenhuma das duas recria função da agenda.
  '20270301110000_assistente_quedas.sql',
  '20270301130000_assinatura_max_por_pessoa.sql',
  // Item cancelado, consertos "cobrança" e "imposto" (ramo session/item-cancelado, 27/11): as duas usam o schema private, que a bancada não
  // modela (a 1ª parava em "schema \"private\" does not exist", 01/12). A cobrança recria private.historico_item/rotulo, o gatilho da
  // cobrança e sync_collection_from_receivable; o imposto cria service_orders.tax_pct, private.os_imposto_pelo_pct e recria calc_so_totals,
  // recalc_so_totals, os_aliquota_do_imposto, documento_restaurar e private.historico_*. Nenhuma recria função da agenda (procurado em 01/12).
  '20270303130000_cobranca_segue_a_conta.sql',
  '20270303130100_imposto_acompanha_o_total.sql',
  // O conserto "piso" do mesmo ramo também usa o schema private (a bancada inteira parava nele, "schema \"private\" does not exist",
  // 01/12): cria private.os_recebiveis_redistribuir e recria public.os_item_alterar. Não recria função da agenda (procurado em 01/12).
  '20270303130200_os_item_alterar_com_piso.sql',
  // Comissão por serviço (de OUTRA sessão; na main desde 04/12, e53247b7): a guarda de md5 lê _rotulo_do_servico, _valor_do_servico e
  // registrar_servico_prestador, que vêm de 20270105102000_servicos_do_prestador (acima, fora da bancada); a bancada parava nela
  // ("function public._rotulo_do_servico(text,numeric,text) does not exist", 04/12). Põe coluna e gatilhos em commissions e um gatilho
  // em service_order_services (serviço com comissão viva não sai), que nenhum teste da agenda exercita (nenhum lança comissão por
  // serviço nem apaga serviço com comissão). Não recria função da agenda (procurado em 04/12).
  '20270305100000_comissao_por_servico.sql',
  // A revisão dela (mesma sessão; na main desde 04/12, 88e0b712) recria servicos_do_prestador, apagar_servico_prestador,
  // registrar_comissao_servico e resumo_comissao_comissionado — todas da comissão, que vêm de fora da bancada (parava em
  // "function public.servicos_do_prestador(uuid,uuid) does not exist", 04/12). Não recria função da agenda (procurado em 04/12).
  '20270305110000_comissao_por_servico_revisao.sql',
  // Restaurar mantém a garantia (item cancelado, 04/12): recria só private.historico_aplicar_insert (schema private, fora da bancada;
  // a guarda de md5 parava em "function private.historico_aplicar_insert(text,jsonb) does not exist"). Não recria função da agenda.
  '20270307100000_restaurar_mantem_garantia.sql',
  // Pedidos de ajuda (de OUTRA sessão; na main desde 06/12): cria o bucket em storage.buckets, que a bancada não modela (parava em
  // "relation \"storage.buckets\" does not exist", 09/12). Não recria função da agenda (procurado em 09/12).
  '20270306100000_pedidos_de_ajuda.sql',
  // A conexão remota (mesma sessão, 06/12) mexe em equipamentos_de_ajuda, da migration acima; também não recria função da agenda.
  '20270306110000_conexao_remota_dos_equipamentos.sql',
  // Confirmação pela origem (08/12): só dado (a chave ai_confirmacao_pela_origem em app_settings, sem "on conflict" de propósito), e a
  // 2ª rodada parava na chave repetida ("duplicate key ... app_settings_pkey", 09/12). Sem ela a bancada fica com o comportamento antigo.
  '20270308140000_confirmacao_pela_origem.sql',
  // Textos do banco sem PIN (09/12): recria 8 funções do retorno, do orçamento e do parceiro (só o texto *sim <PIN>*), que a bancada
  // não carrega; a guarda de md5 parava em "não existe". Não recria função da agenda. A prova é supabase/tests/textos_sem_pin_no_banco.sql.
  '20270309100000_textos_sem_pin_no_banco.sql',
  // Previsão de caixa, fase 1 em sombra (09/12): lê bancos, cartão, cobranças e WhatsApp (tabelas que a bancada não modela) e agenda um
  // cron. Não recria função da agenda. A prova é supabase/tests/previsao_de_caixa_f1.sql.
  '20270309110000_previsao_de_caixa_f1.sql',
  // Agente do WhatsApp em sombra (15/12): cria a tabela agente_sombra (aponta para whatsapp_messages e ai_jobs, que a bancada não
  // modela) e agenda um cron. Não recria função da agenda.
  '20270315100000_agente_sombra.sql',
  // Complemento da fase 1 (10/12): recria as leituras da previsão e lê pagamentos_da_semana. Não recria função da agenda. A prova é
  // supabase/tests/previsao_de_caixa_f1b.sql.
  '20270310100000_previsao_de_caixa_f1b.sql',
  // (Item cancelado, F1, 20270304120000, e F2, 20270306190000: NÃO estão aqui. Usam o schema private, mas recriam função que a bancada
  // cobre; entram pelo calço de CALCOS_DA_BANCADA, abaixo.)
]);

/**
 * Migrations que a bancada não aplica inteiras (usam o que ela não modela) mas que recriam função que ela cobre: no lugar do arquivo, a
 * bancada roda o CALÇO, um pedaço tirado do próprio arquivo (nas duas rodadas). [arquivo]: (sql do arquivo) => sql do calço.
 *   · Item cancelado, F1 "banco inerte" (ramo session/item-cancelado, 02/12): cria private.itens_cancelados_retrato, as funções
 *     private._item_cancelado_* e _itens_cancelados_guarda e recria private.historico_*, documento_retrato/conteudo_impresso e
 *     _via_linhas_numeradas (schema private, que a bancada não modela: "schema \"private\" does not exist"). Mas recria UMA função da
 *     agenda, _agenda_gestor_perguntas_da_revisao (o "reestimar" olha a vitrine), e _desagrupar_os_desfazer (a recusa "item
 *     cancelado depois de agrupar"; desde 03/12 fora de _os_impedimento_para_desagrupar, que o gatilho _os_agrupada_guarda_destino
 *     usa para deixar cancelar a agrupada), que agenda_fase7a_revisao.sql e agenda_posmerge_agrupar.sql cobrem. O calço cria a vitrine public.service_order_itens_cancelados
 *     (a tabela e o índice, como estão no arquivo; ela não aponta para o private) e roda os dois CREATE OR REPLACE do arquivo, sem a
 *     guarda de md5 (que lê pg_get_functiondef de funções private). Assim os dois testes rodam com os corpos NOVOS (vitrine vazia).
 *   · Item cancelado, F2 "a porta, desligada" (mesmo ramo, 04/12): cria as funções da porta (private e public) e recria documento_restaurar,
 *     private.historico_retrato_legivel/audit_log_carimbar/os_recebiveis_redistribuir, os/orcamentos_para_agrupar e os dois desagrupar
 *     (schema private). Das que a bancada cobre, recria só _desagrupar_os_desfazer: a recusa da F1 passa a ler o helper único
 *     private._agrupado_cancelado_depois (o mesmo select, agora num lugar). O calço cria o schema private (vazio na bancada; nenhum teste
 *     da agenda o olha, procurado em 04/12), o helper (lê só a vitrine pública) e o CREATE OR REPLACE do desagrupar, sem a guarda de md5.
 */
const pedacoDe = (sql, quem) => (inicio, fim, nome) => {
  const i = sql.indexOf(inicio);
  const j = i < 0 ? -1 : sql.indexOf(fim, i);
  if (i < 0 || j < 0) throw new Error(`calço ${quem}: não achei ${nome} no arquivo`);
  return sql.slice(i, j + fim.length);
};
export const CALCOS_DA_BANCADA = {
  '20270304120000_item_cancelado_f1_banco.sql': (sql) => {
    const pedaco = pedacoDe(sql, 'da F1 do item cancelado');
    return [
      pedaco('create table if not exists public.service_order_itens_cancelados (', '\n);', 'a vitrine'),
      pedaco('create index if not exists itens_cancelados_por_os', ';', 'o índice da vitrine'),
      pedaco('CREATE OR REPLACE FUNCTION public._agenda_gestor_perguntas_da_revisao(', '$function$\n;', '_agenda_gestor_perguntas_da_revisao'),
      pedaco('CREATE OR REPLACE FUNCTION public._desagrupar_os_desfazer(', '$function$\n;', '_desagrupar_os_desfazer'),
    ].join('\n');
  },
  '20270306190000_item_cancelado_f2_porta.sql': (sql) => {
    const pedaco = pedacoDe(sql, 'da F2 do item cancelado');
    return [
      'create schema if not exists private;',
      pedaco('create or replace function private._agrupado_cancelado_depois(', '$function$;', 'o helper _agrupado_cancelado_depois'),
      pedaco('CREATE OR REPLACE FUNCTION public._desagrupar_os_desfazer(', '$function$\n\n;', '_desagrupar_os_desfazer'),
    ].join('\n');
  },
};

/**
 * Views que uma migration MAIS NOVA recriou com colunas a mais no fim: na 2ª rodada, a migration antiga que as define
 * (create or replace view com menos colunas) esbarraria em "cannot drop columns from view" (42P16) — o Postgres só deixa
 * o create or replace ACRESCENTAR colunas. Em produção cada migration roda uma vez, na ordem, e isso não acontece; aqui,
 * só na 2ª rodada e só antes daquele arquivo, a view sai e a migration antiga a recria (com os grants dela), e a mais
 * nova, logo depois na mesma rodada, volta a acrescentar as colunas. [arquivo antigo]: [views].
 *   · Fase 4 (P1): 20261027100000 acrescenta service_order_part_id e service_order_service_id a v_oc_itens_a_caminho
 *     (Fase 0, 20261024150100).
 */
export const VIEWS_RECRIADAS_DEPOIS = {
  '20261024150100_compras_reserva_propria_e_ja_pedido.sql': ['v_oc_itens_a_caminho'],
};

/**
 * Funções que uma migration MAIS NOVA recriou com DEFAULT em parâmetros: na 2ª rodada, a migration antiga que as define (create or
 * replace sem o default) esbarraria em "cannot remove parameter defaults from existing function" (42P13). Como nas views acima: só
 * na 2ª rodada e só antes daquele arquivo, a função sai e a migration antiga a recria (com o comment e as portas dela); a mais nova,
 * logo depois na mesma rodada, volta a pôr os defaults. [arquivo antigo]: [assinaturas].
 *   · Consertos de 12/11: 20261112300000 dá default a p_hoje e p_agora de agenda_carona (Fase 3, 20261026100500; Fase 4, 20261027100300).
 */
export const FUNCOES_COM_DEFAULT_DEPOIS = {
  '20261026100500_agenda_fase3_acompanhamento.sql': ['public.agenda_carona(uuid, text[], text, date, timestamptz)'],
  // (23/11/2026) O almoço do freelancer (20270210110000, de OUTRA sessão; na main desde 20/11) troca a assinatura de registrar_diaria com DROP + CREATE sem
  // "or replace": na 2ª rodada o CREATE esbarrava na de 11 argumentos da 1ª ("already exists with same argument types"). O mesmo remédio: ela sai antes.
  '20270210110000_freelancer_almoco.sql': ['public.registrar_diaria(uuid, date, text, uuid[], text, numeric, numeric, numeric, text, uuid, boolean)'],
};

/**
 * Migrations de ANTES da agenda e DEPOIS do snapshot (06/10 19:51 UTC) que a Fase 3 lê: aplicadas inteiras, uma vez,
 * antes das da agenda (em produção já estão aplicadas). Precisam só do que o snapshot e a lista abaixo trazem: o corpo
 * PL/pgSQL não é validado ao criar, e o que ele chama (conta_corrente_freelancer, _autor_do_financeiro) a bancada não
 * usa — a fixture-fase3 grava o acerto direto na tabela.
 *   · 20261006220000: acertos_diarias, a trava trg_dia_em_acerto_fechado em work_shifts ("dia de acerto fechado não
 *     entra, não muda e não sai") e registrar_conferencia_do_freelancer (o "ok" do recibo: NOVO-agenda-17).
 */
export const MIGRATIONS_DEPOIS_DO_SNAPSHOT = ['20261006220000_diarias_acerto_e_recibo.sql',
  // PÓS-MERGE (C): o agrupar de orçamentos (15/10), de que o agrupar de OS (20261028120000) depende — orcamento_agrupamentos,
  // as guardas da origem e do destino em service_orders e receivables, _agrupar_orcamentos_juntar/_reais e
  // orcamentos_para_agrupar. As guardas só disparam com merged_into_id ou saindo de cancelado (nenhuma fixture faz isso).
  '20261015180000_agrupar_orcamentos.sql', '20261015181000_agrupar_orcamentos_assistente.sql'];

export const ler = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

/** A hora em que a bancada começa (ver "O RELÓGIO DA BANCADA" no cabeçalho). */
export const RELOGIO_DA_BANCADA = '2026-10-27T15:00:00-03:00';
let relogioFixado = null;

/**
 * Fixa o relógio do processo (Date.now, que o PGlite lê) em BANCADA_RELOGIO ou RELOGIO_DA_BANCADA, andando dali em diante.
 * Uma vez por processo. Devolve a hora fixada (ms) ou null com BANCADA_RELOGIO=real.
 */
export function fixarRelogioDaBancada() {
  if (relogioFixado !== null) return relogioFixado || null;
  const pedido = process.env.BANCADA_RELOGIO ?? RELOGIO_DA_BANCADA;
  if (pedido === 'real') {
    relogioFixado = false;
    return null;
  }
  const alvo = Date.parse(pedido);
  if (Number.isNaN(alvo)) throw new Error(`BANCADA_RELOGIO inválido: "${pedido}" (use a hora ISO ou "real")`);
  const antes = Date.now;
  const desvio = alvo - antes.call(Date);
  Date.now = () => antes.call(Date) + desvio;
  relogioFixado = alvo;
  return alvo;
}

/** As tabelas do snapshot que a agenda (e a família de compras) lê. */
export const TABELAS = [
  'app_settings', 'app_users', 'clients', 'marinas', 'vessels', 'services', 'products', 'suppliers',
  'service_orders', 'service_order_parts', 'service_order_services', 'service_order_technicians',
  'purchase_orders', 'purchase_order_items', 'payees', 'work_profiles', 'work_shifts', 'work_shift_os',
  'receivables', 'payables', 'agenda_tasks',
  // P7: o SQL pós-deploy confere que a agenda não deixou erro aberto (supabase/tests/agenda_fase1_pos_deploy.sql)
  'app_error_logs',
  // Fase 2: o registro do gatilho de status de produção (a porta não escreve nele; o teste confere) e a fila de
  // envio do WhatsApp (os evals provam que nada sai para cliente nem equipe).
  'ai_lifecycle_events', 'whatsapp_send_queue',
  // Fase 3 (P1): a conclusão e os recebíveis (paridade com ensureCompletionReceivables: condição de pagamento,
  // pagamentos, o vencimento "na entrega" que também acerta as cobranças em collections, o período fechado), a comissão
  // (despesas da OS, nota emitida e a alíquota; commissions e payables só para provar que nada é inserido) e as
  // mensagens do WhatsApp (a resposta da equipe).
  'payments', 'payment_condition_presets', 'service_order_expenses', 'issued_fiscal_documents', 'company_fiscal_settings',
  'commissions', 'collections', 'periodos_fechados', 'whatsapp_messages',
  // Fase 3 (P3): a trava do levantamento (D11) da conversa e das palavras que concluem (_os_levantamentos_pendentes).
  'service_surveys',
  // Fase 4 (P1): o que o material lê sem escrever — a NF-e do e-mail (a remessa aponta para a mensagem, o anexo e a nota
  // importada), o Pix (o extrato e a fila financeira), a cotação (o vínculo de linha que a OC copia) e o movimento de
  // estoque (o recebimento de texto livre não pode gerar um).
  'email_accounts', 'email_messages', 'email_attachments', 'fiscal_notes', 'fiscal_note_items', 'bank_transactions',
  'finance_review_queue', 'quote_requests', 'quote_request_items', 'inventory_movements',
  // Fase 5 (P1): o que a mensagem ao cliente lê e o leitor da resposta atravessa — o registro do assistente na conversa (o
  // "fecha o loop" do webhook marca ali) e os números bloqueados (o opt-out que existe além de clients.opt_out_whatsapp).
  // vessels, marinas, whatsapp_messages e whatsapp_send_queue já estão acima.
  'ai_comms_log', 'whatsapp_blocked_numbers',
  // Fase 5 (P2): o aviso do sino do "sim" ao pedido de confirmação (registrar_confirmacao_do_cliente, recriada no D9).
  'app_notifications',
  // PÓS-MERGE (C): o que o agrupar/desagrupar de OS (20261028120000 e a recriada em 20261029110000) lê ou move — a auditoria,
  // a cobrança do banco, as anotações do extrato, a fatura, a assinatura, os envios agendados, as fotos, o roteiro, as horas,
  // as pendências, as sugestões de agenda e as missões de acompanhamento. Só a tabela (sem gatilho nem FK do snapshot).
  'audit_log', 'bank_charges', 'anotacoes_do_extrato', 'invoices', 'service_order_signatures', 'whatsapp_scheduled_sends',
  'service_order_photos', 'service_order_steps', 'time_entries', 'entity_open_loops', 'agenda_suggestions', 'ai_followup_missions',
  // Fase 7c (P8): o catálogo do roteiro que as etapas da OS leem — os blocos de abertura e fechamento por sistema (a etapa final da OS
  // sem roteiro sai dos blocos fechamento de seguranca_da_via), os sistemas (o rótulo "Elétrico DC") e os verbos (o "intervém no
  // sistema" de seguranca_da_via). Vazios na bancada: a fixture-fase7c-tarefas.sql semeia o que os testes do P8 usam.
  'service_step_blocks', 'service_systems', 'service_verbs',
];

/**
 * Tabelas de DEPOIS do snapshot (06/10) que a agenda lê, em DDL mínima: só as colunas que ela usa, sem FK. Não é a tabela
 * de produção — é o espelho do que a Fase 4 lê dela.
 *   · comprovantes (20261011100000 + 20261011200000): espelho mínimo de 20261011100000; a Fase 4 só lê (o CMP de
 *     fornecedor com destino a OS é candidato forte da pergunta do Pix).
 */
const TABELAS_DEPOIS_DO_SNAPSHOT = `
create table if not exists public.comprovantes (
  id              uuid primary key default gen_random_uuid(),
  numero          integer unique,
  codigo          text generated always as (case when numero is null then null
                                                 when numero < 100000 then 'CMP-' || lpad(numero::text, 5, '0')
                                                 else 'CMP-' || numero::text end) stored,
  supplier_id     uuid,
  fornecedor_nome text,
  valor           numeric(12,2),
  data_compra     date,
  destino         text,
  destino_os_id   uuid,
  situacao        text not null default 'recebido',
  recebido_em     timestamptz not null default now(),
  -- PÓS-MERGE (C): o vínculo à peça da OS (20261011200000), que o agrupar de OS remapeia para a linha copiada.
  so_part_id      uuid
);
-- PÓS-MERGE (C): diarias_reembolsos (20261011301000: o reembolso de despesa paga pelo técnico), espelho mínimo — o agrupar de OS
-- só pergunta se a OS tem algum (é execução).
create table if not exists public.diarias_reembolsos (
  id    uuid primary key default gen_random_uuid(),
  os_id uuid
);
`;

/** Sequências do snapshot que as funções da lista abaixo usam (next_document_number). */
const SEQUENCIAS = ['document_number_seq'];

/**
 * Índices do snapshot de que as funções dependem (o ON CONFLICT do log_app_error; o dedupe da fila). Fase 3: um dia
 * por perfil em work_shifts (a diária automática só insere quando a pessoa não tem turno no dia) e o id único da
 * mensagem do WhatsApp (a resposta da equipe não é lida duas vezes).
 */
const INDICES = ['uq_app_error_logs_open', 'whatsapp_send_queue_dedupe_key_uq', 'work_shifts_um_dia_por_perfil',
  'whatsapp_messages_wa_message_id_unique'];

/**
 * Gatilhos de produção (07-triggers.sql, um por linha) que a conclusão e o sinal atravessam (Fase 3, P1). O so_status_stock
 * (a baixa de estoque na conclusão e o estorno na reabertura) fica fora: ele grava em inventory_movements, que a bancada
 * não tem. A spec dizia "stock_model_v2_on() falso na bancada", mas a fixture-2310 LIGA o v2 (para a reserva das peças):
 * com o gatilho, toda conclusão da bancada cairia na tabela que falta. Quem precisar provar a baixa ou o estorno traz
 * inventory_movements e o gatilho juntos. on_quote_deposit_paid entra além da lista da spec: é ele que converte o
 * orçamento pelo sinal pago (handle_quote_deposit_payment, NOVO-agenda-15), e sem ele a conversão nunca rodaria aqui.
 */
const GATILHOS = ['on_quote_deposit_paid', 'receivables_coerencia', 'trg_receivables_periodo_fechado', 'trg_sync_payment_status',
  'trg_sync_balance_due_on_completion', 'trg_sync_commission_on_complete'];

/**
 * Tabelas com a RLS de produção ligada na bancada (as policies vêm de 08-politicas-rls.sql). Só as que uma policy
 * da agenda atravessa: a leitura de agenda_alocacoes deixa o técnico ver o próprio payee, e payees é fechada para
 * ele (só admin/financeiro) — por isso a policy lê por _agenda_payees_do_login() (security definer).
 */
const RLS_DE_PRODUCAO = ['payees'];

/** Colunas que migrations DEPOIS do snapshot (06/10) acrescentaram e que a agenda lê. */
const COLUNAS_DEPOIS_DO_SNAPSHOT = `
alter table public.service_orders add column if not exists merged_into_id uuid;   -- 20261015180000
alter table public.marinas add column if not exists neighborhood text;            -- 20261007161000
-- Fase 4 (P3): o que o leitor do e-mail extraiu (as NF-e com a saída, o frete, o lugar e os itens); a remessa lê daqui.
alter table public.email_messages add column if not exists dados_extraidos jsonb;  -- 20261008110000
`;

/**
 * Trocas pontuais no texto do snapshot, quando o PGlite não aceita o original: [tabela, de, para].
 * Vazia em 23/10/2026 — as 21 tabelas sobem como estão (gen_random_uuid, now(), CURRENT_DATE e literais).
 */
const TROCAS_DO_SNAPSHOT = [];

/** Funções do snapshot que a agenda usa, na ordem de dependência. */
export const FUNCOES = [
  'is_admin', 'is_admin_or_financial', 'pode_ver_folha', '_hoje_brt', '_dia_curto', '_brl', '_nome_comparavel',
  'stock_model_v2_on', 'recompute_product_reservations', 'trg_parts_reservation', 'classify_service_text',
  'free_text_is_material', 'classify_free_text_materials', 'compute_purchase_needs', 'get_os_purchase_needs',
  'count_purchase_shortages',
  // Fase 2: o erro consultável em SQL (a vigia), o conflito de agenda que a Fase 2 recria e o número de documento
  // que o update_service_order_status do eval usa.
  'log_app_error', 'get_agenda_conflicts', 'next_document_number',
  // Fase 3 (P1): a concordância ("ok") e o telefone normalizado (a resposta da equipe); a diária de hoje
  // (registrar_diaria: a diária automática nunca a chama, e o teste do P4 prova contra ela); os gatilhos dos recebíveis
  // e da OS concluída (o período fechado, a coerência do recebível, o estado do pagamento da OS, o vencimento "na
  // entrega", a comissão de vendedor) e a conversão pelo sinal pago. Todas com o corpo do snapshot: nenhuma foi
  // redefinida por migration depois de 06/10 (conferido em 24/10; a mais nova de handle_quote_deposit_payment é
  // 20261003210000, igual ao snapshot).
  '_e_concordancia', 'wa_normalize_phone', 'registrar_diaria', 'periodo_esta_fechado', 'bloqueia_lancamento_em_periodo_fechado',
  'valida_recebivel_coerente', 'sync_service_order_payment_status', 'sync_balance_due_on_completion',
  'sync_commission_on_so_complete', 'handle_quote_deposit_payment',
  // Fase 3 (P4): o que o registrar_diaria chama por dentro (a decisão do dono numa diária que já existe e a palavra
  // *diária <nome> meia* depois do automático passam por ele): o cargo do financeiro e o rótulo da jornada.
  '_autor_do_financeiro', '_rotulo_jornada',
  // PÓS-MERGE (C): os totais da OS pelo banco (o agrupar confere o total da nova e recalcula as originais no desagrupar).
  'calc_so_totals', 'recalc_so_totals',
  // Fase 7c (P8): o texto da linha sem a caixa alta (frase_legivel), o rótulo do sistema (service_system_label) e os blocos de segurança
  // da via sem roteiro (seguranca_da_via: a etapa final da OS sem roteiro), com o corpo do snapshot (a mais nova de cada uma: 20260731210000,
  // 20260802100000 e 20261005110000, iguais ao snapshot).
  'frase_legivel', 'service_system_label', 'seguranca_da_via',
];

let snapshot;
function arquivosDoSnapshot() {
  snapshot ??= {
    sequencias: ler(join(SNAP, '01-sequencias.sql')),
    tabelas: ler(join(SNAP, '02-tabelas.sql')),
    indices: ler(join(SNAP, '04-indices.sql')),
    funcoes: ler(join(SNAP, '05-funcoes.sql')),
    views: ler(join(SNAP, '06-views.sql')),
    gatilhos: ler(join(SNAP, '07-triggers.sql')),
    politicas: ler(join(SNAP, '08-politicas-rls.sql')),
  };
  return snapshot;
}

/** A linha do snapshot que cria a sequência ou o índice `nome` (uma por linha nos dois arquivos). */
function linhaDoSnapshot(arquivo, nome, marca) {
  const linha = arquivosDoSnapshot()[arquivo].split('\n').find((l) => l.includes(marca));
  if (!linha) throw new Error(`${nome} não está em ${arquivo} do snapshot`);
  return linha;
}
export const sequencia = (nome) => linhaDoSnapshot('sequencias', nome, ` public.${nome} `);
export const indice = (nome) => linhaDoSnapshot('indices', nome, ` INDEX ${nome} ON `);
export const gatilho = (nome) => linhaDoSnapshot('gatilhos', nome, `CREATE TRIGGER ${nome} `);

/** A RLS de produção da tabela: liga a RLS e cria as policies do snapshot (o bloco "-- ── public.<nome> ──"). */
export function rls(nome) {
  const { politicas } = arquivosDoSnapshot();
  const cabeca = `-- ── public.${nome} ──\n`;
  const i = politicas.indexOf(cabeca);
  if (i < 0) throw new Error(`as policies de ${nome} não estão no snapshot`);
  const fim = politicas.indexOf('\n\n', i);
  const bloco = politicas.slice(i + cabeca.length, fim < 0 ? undefined : fim);
  return `alter table public.${nome} enable row level security;\n${bloco}\n`;
}

export function tabela(nome) {
  const { tabelas } = arquivosDoSnapshot();
  const i = tabelas.indexOf(`CREATE TABLE public.${nome} (`);
  if (i < 0) throw new Error(`tabela ${nome} não está no snapshot`);
  let ddl = tabelas.slice(i, tabelas.indexOf('\n);', i) + 3);
  for (const [t, de, para] of TROCAS_DO_SNAPSHOT) if (t === nome) ddl = ddl.replace(de, para);
  return ddl;
}

/** A função do snapshot e a ACL dela em produção (revoke de tudo + os GRANTs do snapshot). */
export function funcao(nome) {
  const { funcoes } = arquivosDoSnapshot();
  const cabeca = funcoes.indexOf(`\n-- ── public.${nome}(`);
  if (cabeca < 0) throw new Error(`função ${nome} não está no snapshot`);
  const i = funcoes.indexOf(`CREATE OR REPLACE FUNCTION public.${nome}(`, cabeca);
  const j = funcoes.indexOf('$function$\n;', i);
  const def = funcoes.slice(i, j) + '$function$;\n';
  const fim = funcoes.indexOf('\n-- ── ', j);
  const resto = funcoes.slice(j + '$function$\n;'.length, fim < 0 ? undefined : fim);
  const grants = resto.split('\n').filter((l) => /^GRANT /.test(l));
  const assinatura = funcoes.slice(cabeca + '\n-- ── '.length, funcoes.indexOf(' ──', cabeca + 7));
  return `${def}revoke all on function ${assinatura} from public, anon, authenticated, service_role;\n${grants.join('\n')}\n`;
}

export function view(nome) {
  const { views } = arquivosDoSnapshot();
  const i = views.indexOf(`CREATE VIEW public.${nome} `);
  if (i < 0) throw new Error(`view ${nome} não está no snapshot`);
  return views.slice(i, views.indexOf(';\n', i) + 2);
}

const SHIM = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema if not exists auth;
create schema if not exists extensions;
create extension if not exists unaccent schema extensions;
create extension if not exists btree_gist schema extensions;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;

-- Os privilégios padrão do Supabase em public: tabela e função novas nascem abertas para anon.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- auth.uid() igual ao do Supabase: o claim sub (ou o JSON das claims).
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- O registro das versões aplicadas, como o do Supabase (o db query --linked + o insert da spec §10, passo 1): o SQL
-- pós-deploy (P7) confere que as versões da Fase 1 estão registradas.
create schema if not exists supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, name text);
`;

const ESTOQUE_DE_MENTIRA = `
-- entrada_de_estoque de mentira (os testes de compras da Fase 0 usam): o saldo entra direto. A de verdade
-- grava o movimento e recalcula a soma (estoque_so_por_movimento.sql).
create function public.entrada_de_estoque(p_produto uuid, p_quantidade numeric, p_custo numeric default null,
  p_notas text default null, p_autor uuid default null) returns jsonb language sql as $$
  update public.products set stock_quantity = stock_quantity + p_quantidade where id = p_produto
  returning jsonb_build_object('nova', stock_quantity) $$;
create trigger parts_reservation after insert or delete or update on public.service_order_parts
  for each row execute function public.trg_parts_reservation();
`;

/** As migrations do worktree que a bancada aplica, até `ate` (versão, inclusive). */
export function migracoesAte(ate) {
  return readdirSync(MIG)
    .filter((f) => /^\d{14}_.+\.sql$/.test(f))
    .sort()
    .filter((f) => f.slice(0, 14) >= PRIMEIRA)
    .filter((f) => !FORA_DA_BANCADA.has(f))
    .filter((f) => !ate || f.slice(0, 14) <= ate);
}

async function carregarPglite() {
  const base = join(PGLITE_DIR, 'node_modules', '@electric-sql', 'pglite', 'dist');
  const [{ PGlite }, { unaccent }, { btree_gist }] = await Promise.all([
    import(pathToFileURL(join(base, 'index.js')).href),
    import(pathToFileURL(join(base, 'contrib', 'unaccent.js')).href),
    import(pathToFileURL(join(base, 'contrib', 'btree_gist.js')).href),
  ]);
  return { PGlite, extensions: { unaccent, btree_gist } };
}

/**
 * Sobe a bancada. `log(ok, texto)` recebe uma linha por passo (migration e rodada); erro de migration lança
 * depois de logar, porque nada adiante faz sentido sem ela.
 */
export async function criarBancada({ ate, fixture = true, log = () => {} } = {}) {
  const relogio = fixarRelogioDaBancada();
  const { PGlite, extensions } = await carregarPglite();
  const db = await PGlite.create({ extensions });
  if (relogio) {
    // o PGlite tem de seguir o relógio fixado; senão a bancada rodaria calada com o relógio real (e os testes venceriam)
    const { rows } = await db.query('select extract(epoch from now()) * 1000 as ms');
    const ms = Number(rows[0].ms);
    if (Math.abs(ms - Date.now()) > 5 * 60 * 1000) {
      throw new Error(`o PGlite não segue o relógio da bancada (now() = ${new Date(ms).toISOString()}, fixado ${new Date(Date.now()).toISOString()})`);
    }
    log(true, `relógio da bancada: ${new Date(ms).toISOString()} (BANCADA_RELOGIO=real usa o relógio de verdade)`);
  }
  await db.exec(SHIM);
  await db.exec(SEQUENCIAS.map(sequencia).join('\n'));
  await db.exec(TABELAS.map(tabela).join('\n'));
  await db.exec(TABELAS_DEPOIS_DO_SNAPSHOT);
  await db.exec(COLUNAS_DEPOIS_DO_SNAPSHOT);
  await db.exec(INDICES.map(indice).join('\n'));
  await db.exec(view('product_availability'));
  await db.exec(FUNCOES.map(funcao).join('\n'));
  await db.exec(RLS_DE_PRODUCAO.map(rls).join('\n'));
  await db.exec(ESTOQUE_DE_MENTIRA);
  await db.exec(GATILHOS.map(gatilho).join('\n'));
  // PÓS-MERGE (C): em produção o anon não lê service_orders inteira (09-privilegios.sql: só DELETE, INSERT e UPDATE; o link
  // público lê por coluna). A prova de privilégios da 20261015180000 confere que ele não lê merged_into_id — com o SELECT
  // padrão da bancada ela recusaria.
  await db.exec('revoke select on public.service_orders from anon;');
  for (const m of MIGRATIONS_DEPOIS_DO_SNAPSHOT) {
    try {
      await db.exec(ler(join(MIG, m)));
      log(true, `migration ${m} (depois do snapshot, uma vez)`);
    } catch (e) {
      log(false, `migration ${m} (depois do snapshot): ${String(e.message).split('\n')[0]}`);
      throw e;
    }
  }

  const migrations = migracoesAte(ate);
  for (const rodada of [1, 2]) {
    for (const m of migrations) {
      try {
        if (rodada === 2) {
          for (const v of VIEWS_RECRIADAS_DEPOIS[m] ?? []) await db.exec(`drop view if exists public.${v}`);
          for (const f of FUNCOES_COM_DEFAULT_DEPOIS[m] ?? []) await db.exec(`drop function if exists ${f}`);
        }
        const sql = CALCOS_DA_BANCADA[m] ? CALCOS_DA_BANCADA[m](ler(join(MIG, m))) : ler(join(MIG, m));
        // (19/11/2026) o registro no fim da migration só vale uma vez: na 2ª rodada a linha sai (a versão já está registrada)
        await db.exec(rodada === 2 ? sql.replace(/^insert into supabase_migrations\.schema_migrations \(version, name\) values \([^;]*\);[ \t]*\r?$/gim, '') : sql);
        await db.query(
          `insert into supabase_migrations.schema_migrations (version, name) values ($1, $2) on conflict (version) do nothing`,
          [m.slice(0, 14), m.slice(15, -4)],
        );
        log(true, `migration ${m} (rodada ${rodada})`);
      } catch (e) {
        log(false, `migration ${m} (rodada ${rodada}): ${String(e.message).split('\n')[0]}`);
        throw e;
      }
    }
  }
  if (fixture) {
    await db.exec(ler(join(RAIZ, 'scripts', 'bancada-agenda', 'fixture-2310.sql')));
    log(true, 'fixture-2310.sql');
  }
  return { db, migrations };
}

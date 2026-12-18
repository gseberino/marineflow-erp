### [NOVO-agenda-92] O teto de mensagens ao cliente recusa de vez: quem perde o dia não volta

- **Encontrado em:** Agenda de Produção, Fase 7d, P6 (05/11/2026), lendo por que o M11 disputa o dia com a confirmação. A spec dizia "o registrar já resolve".
- **O quê:** `_agenda_cliente_enfileirar` recusa por `teto_dia` ou `teto_semana` com `estado = 'recusada'`, e a chave da mensagem continua de pé (`ja_existe`): a confirmação
  (chave do dia) não volta, e o M11 (chave `unica`) também não. Só o aviso de atraso e a mudança no dia têm saída (a pergunta `cliente_aviso`). É de antes da 7d, e o registrar não
  olha o teto.
- **Na Fase 7d:** o M11 cede. Ele roda depois de `confirmar` e, com mensagem do cliente no dia (mesmo ainda não enfileirada), o teto da semana cheio ou outro M11 em
  `cliente_mesmo_tipo_horas`, não registra e tenta no tique seguinte (K2z1 a K2z7). **Sobra:** o M11 que saiu de manhã ainda toma o dia de uma confirmação que só nasce à tarde
  (o material chegou depois): ela é recusada por `teto_dia`, e a véspera segue. Sem conserto na 7d.
### [NOVO-agenda-93] O que o dono diz no `os_planejar` e a agenda ainda não usa — CONSERTADO na correção da 7d (item 2 na Onda 1, O3; item 1 na Onda 2, O17)

- **Encontrado em:** Agenda de Produção, Fase 7d, P7 (06/11/2026), escrevendo a releitura da §6.2 e o teste de sombra.
- **O quê:** duas coisas, as duas de spec, nenhuma de código.
  1. **A releitura promete em teste.** "Viagem com pernoite: a equipe vai e volta junta, em dias seguidos." sai igual com `modo_viagem` em sombra, e o motor ignora a viagem até o modo ligar. O mesmo vale para "Local: …" com `modo_mesmo_local` e o calendário em sombra. O dono lê que entendi; não lê que ainda não muda o plano.
  2. **"Na casa do cliente" não vira dado.** A §5.7 manda o local ficar nulo, com a nota no trecho: a cadeia volta a supor (motorhome = pátio), o foco do P8 vai mostrar a suposição e o M11 ainda perguntaria onde fica.
- **Na Fase 7d:** sem conserto. Mudar (1) é texto novo ao dono, fora da §6.2; mudar (2) pede um local de tipo `casa_cliente` por OS ou uma coluna nova. O *ligar* de cada modo resolve o (1) sozinho.
- **Consertado o (1) (correção da 7d, Onda 2, O17, migration `20261107100850`, ainda não aplicada):** em teste, a releitura de viagem, pátio e acesso acrescenta " Só muda o plano quando isso for ligado.", pelo `_agenda_local_modo`. A ação do *grava* e o *desfaz* dizem o fato.
- **Consertado o (2) (correção da 7d, Onda 1, O3, migration `20261107100800`, ainda não aplicada):** "na casa do cliente" vira 1 linha de `agenda_locais` por cliente (`client_id`), tipo `casa_cliente`, nome "casa de {nome curto}". Sai o `trecho`. O (1) segue como está.

### [NOVO-agenda-100] A agenda não cabe no fechamento

- **Encontrado em:** Agenda de Produção, Fase 7f, R8.4 e R8.9 (06/11/2026, `sql/wf7fr_10`, `wf7fr_16`).
- **O quê:** a agenda tinha 8 linhas em 06/11 e mostrou 1; 7 em 05/11 e mostrou 1; 4 em 04/11 e mostrou 0. As linhas reais têm de 253 a 449 letras: uma só toma a vaga, e o resto some sem aviso. 13 das 22 perguntas ligadas nunca foram mostradas.
- **Na Fase 7f (P3):** o bloco do fechamento, nos 3 turnos, com a linha da pergunta pelo título.

### [NOVO-agenda-101] O aviso repete as mesmas perguntas

- **Encontrado em:** Agenda de Produção, Fase 7f, R8.5-14 (06/11/2026, `sql/wf7fr_17`).
- **O quê:** `agenda_aprontar` sai 1 vez por dia dentro do aviso desde 30/10: 15 mostras de 7 perguntas em 5 avisos, uma delas em 4. `perguntas_vezes_max` (2) só vale no fechamento.
- **Na Fase 7f (P4):** com o lote ligado, isso para. Com o lote desligado, continua.

### [NOVO-agenda-102] `_agenda_dia_avisado` lê `now()`, não o relógio de quem pergunta

- **Encontrado em:** Agenda de Produção, Fase 7f, P1 (06/11/2026), escrevendo `_agenda_zona`.
- **O quê:** `_agenda_dia_avisado(p_payee, p_os, p_dia)` chama `_agenda_cliente_ouviu(p_os, p_dia, now())`. A assinatura não tem `p_agora`, então `_agenda_zona` herda o relógio de verdade mesmo numa simulação com outro `p_agora`. Em produção os 2 são o mesmo instante, e o efeito é nulo; só um replay com relógio fixado vê a diferença, e só para mensagem em sombra com `enviar_em` entre os 2 instantes.
- **Na Fase 7f:** sem conserto: `_agenda_dia_avisado` é da 7a e a zona a chama sem repetir a regra. `_agenda_classe_da_saida` passa `p_agora` ao `_agenda_cliente_ouviu` direto.

### [NOVO-agenda-66] A medida da Fase 6 mede o calendário, e o estimador é por pessoa

- **Encontrado em:** Agenda de Produção, spec-fase7e (29/10/2026; 7e-a).
- **O quê:** a Fase 6 conta (dia, turno) distintos contra os dias × 2. O R$ 764 é por diária-PESSOA. Com a dupla só quando marcada (7b), a razão de calendário confunde "foram dois" com "demorou o dobro".
- **Na Fase 7e:** o viés do estimador passa a usar pessoa-meios contra diárias-pessoa (`pm_reais` ÷ `pm_estimados`). A razão da Fase 6 fica como está.

### [NOVO-agenda-67] O R$ por diária aprendido e o viés corrigiriam o mesmo erro duas vezes

- **Encontrado em:** Agenda de Produção, spec-fase7e (29/10/2026; 7e-b).
- **O quê:** o item `mo` da Fase 6 muda o divisor do estimador; o viés multiplica o resultado. Com os dois em uso, a duração seria corrigida duas vezes.
- **Na Fase 7e:** o viés mede contra o estimador ao R$ padrão; com `modo_vies` ligado a duração usa o R$ padrão × o viés (o `mo` segue medido e mostrado). Pacote P3 (spec d12).

### [NOVO-agenda-68] Check-in → check-out não mede duração

- **Encontrado em:** Agenda de Produção, spec-fase7e (29/10/2026; 7e-c, `wf7e_03`).
- **O quê:** nas 9 OS concluídas com os dois, a razão (dias úteis corridos ÷ dias estimados) vai de 2,0 a 26,5: é espera de peça e de cliente, não trabalho.
- **Na Fase 7e:** só a conferência do dia e a diária ligada medem.

### [NOVO-agenda-69] O prazo que o "compre até" usa nunca foi medido

- **Encontrado em:** Agenda de Produção, spec-fase7e (29/10/2026; 7e-d).
- **O quê:** o prazo medido da Fase 6 só lê a NF-e (do despacho à chegada: o transporte), e `material_remessas` tinha 0 linhas. O "compre até" conta da COMPRA à chegada.
- **Na Fase 7e:** o P2 mede isso pela compra registrada (`agenda_medir_compra`).

### [NOVO-agenda-70] Só uma amostra de tempo interno de compra

- **Encontrado em:** Agenda de Produção, spec-fase7e (29/10/2026; 7e-e).
- **O quê:** das 20 linhas de material em produção, 1 tem data de compra (OS-00104: aprovada 22/09, OC 13/10 = 14 d.u.). O padrão do 7a (AG7-07, 1 d.u., respondido) está muito abaixo dessa única medida.
- **Na Fase 7e:** a medida sobe devagar pela credibilidade (`tempo_compra_n_min` 3).

### [NOVO-agenda-71] `service_orders.priority` existe e ninguém lê

- **Encontrado em:** Agenda de Produção, spec-fase7e (29/10/2026; 7e-f).
- **O quê:** o CHECK aceita low/normal/high/urgent; as OS estão todas em "normal". O motor lê só `os_planejamento.prioridade_manual` (0 usos).
- **Na Fase 7e:** a urgência lê os dois (P4, `_agenda_os_urgente`).

### [NOVO-agenda-72] O validador não tem exceção para acrescentar no congelado

- **Encontrado em:** Agenda de Produção, spec-fase7e (29/10/2026; 7e-g).
- **O quê:** a regra 7 ("nada no congelado, salvo evento real e pedido do dono") recusaria o puxar na véspera (amanhã é congelado com `congelamento_du = 1`).
- **Na Fase 7e:** exceção estreita, só criar, em célula livre, de quem já vem no dia, nunca cancelar (P4b).

### [NOVO-agenda-143] Toda OS do Alex cai em `sem_diaria`, e o `fator` da Fase 6 fica preso

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.4 (08/11/2026).
- **O quê:** o `motivo` da Fase 6 (`agenda_medir_os`) invalida a OS com `diarias_ligadas = 0` e sem `so_o_dono`. O Alex não tem perfil de diária, então `_agenda_lancar_diaria` devolve `sem_perfil` e nunca há `work_shifts` dele: toda OS em que só ele trabalhou cai ali, para sempre, e o `fator` por classe não anda.
- **Na Fase 7e:** a `razao_estimativa` só exige a diária de quem TEM perfil (`motivo_razao`, P2). O `motivo` e o `valida` da Fase 6 não mudam: o `fator` segue preso enquanto o Alex não tiver perfil. Para ligar o fator de novo, ele precisa de perfil (decisão do dono).

### [NOVO-agenda-144] Check-in quase não existe: 13 das 22 medidas são `sem_inicio`

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.4 e R7.9 (06/11/2026, reconferido 08/11).
- **O quê:** 2 check-ins contra 11 check-outs em 90 dias. O 2º laço de `_agenda_aprender_congelar` só via OS com check-in, então a maior parte da medição nem começa.
- **Na Fase 7e:** o P2 congela também pelo 1º dia de alocação vigente não reserva já passado (`agenda_du_entre` com o menor dos dois).

### [NOVO-agenda-145] Nenhuma conferência de verdade: a medição da 7e não tem de onde tirar

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.4 e R7.9 (08/11/2026).
- **O quê:** das 53 alocações, 3 têm resultado, todos `sem_registro` gravado pelo sistema em 05/11 (OS-00074, o plano falso): 0 conferidas de verdade. O "como foi" do Alex é recusado por falta de telefone, sobra o *dia feito* do dono, e o silêncio vira `sem_registro`.
- **Na Fase 7e:** não muda em código. É pré-requisito do *ligar* (R7.14), dito ao dono em R7.F-1 a R7.F-3.

### [NOVO-agenda-146] `os_material.critico` é true nas 20 linhas: o miúdo só existe calculado, atrás de regra freada

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.5-5 (06/11/2026).
- **O quê:** o miúdo abaixo de `critico_valor_min` (AG7-05) só é reconhecido dentro de `os_prontidao`, atrás da regra `critico_por_valor`, que está freada. A coluna `critico` nunca muda: `nao_critica` não dispararia.
- **Na Fase 7e:** função nova `_agenda_material_critico` (P2), que lê o fato do dono e o valor unitário, sem portão de regra.

### [NOVO-agenda-147] O *dia feito* ecoa o plano e zeraria a dispersão

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.4 (06/11/2026).
- **O quê:** com a OS por estimativa, o *dia feito* marca o plano como cumprido e a razão tende a 1,00 quando a OS acaba no último dia planejado. Resíduos iguais dão σ = 0, e a conta da folga cairia a 0: carga 0,95, tirando a reserva por falta de medida, não por folga de verdade.
- **Na Fase 7e:** σ = 0 ou nulo = `calculado` nulo (`medindo`), e o piso `folga_semana_min` 0,05 (P4).

### [NOVO-agenda-148] O ajudante sem cadastro some da medida

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.4 e R7.F-4 (06/11/2026).
- **O quê:** Mateus e Vinicius não têm cadastro: o trabalho deles não vira alocação nem diária. O `pm_reais` da OS em que um deles ajudou sai menor, e o viés desce.
- **Na Fase 7e:** sem código. O cadastro é do dono (R7.F-4).

### [NOVO-agenda-149] A temporada com 1 técnico: o que dissemos ao dono estava errado

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.3-6 e R7.10-5 (06/11/2026).
- **O quê:** `fase7-padroes.md` diz "7,5 em nov, mar e mai". O teto é `floor`: numa semana de 10 meios-dias, 0,75 e 0,70 dão os mesmos 7. A reserva é 1 meio-dia; 5% e 10% só diferem com 2 ou mais técnicos.
- **Na Fase 7e:** nada a mudar; a correção vai ao dono (R7.F-7).

### [NOVO-agenda-150] O painel e o *quem chamar* não sabem da folga da semana

- **Encontrado em:** Agenda de Produção, spec-fase7e R7.N (06/11/2026).
- **O quê:** `_agenda_painel`, `_agenda_vigia_backlog`, `_agenda_quem_chamar`, `_agenda_gestor_dupla`, `_agenda_tecnicos_da_grade` e `agenda_tela_semana` seguem com `carga_max`. Com `modo_folga_semana` ligado, o painel e o *quem chamar* contam 1 meio-dia a mais do que o motor marca.
- **Na Fase 7e:** não recriadas de propósito. O P4 confere se algum texto ao dono afirma o número.

### [NOVO-agenda-79] A alocação não diz por que foi feita

- **Encontrado em:** Agenda de Produção, spec-fase7g §1 (29/10/2026; 7g-a, `wf7g_01`).
- **O quê:** `agenda_alocacoes.motivos` guarda frases soltas do item da proposta ("tem peça a comprar? (o orçamento não tem nenhuma)"), sem código, sem o que foi suposto e sem o degrau do reparo. Explicar depois, a partir do estado de hoje, daria o porquê de hoje, não o da decisão. Em 09/11: 0 de 53 alocações com `criterio` (`sql/wf7g_p1_estado`).
- **Na Fase 7g:** o P1 (`20261112100000`) cria o lugar: `agenda_alocacoes.suposicoes` (nula = de antes da 7g, sem DEFAULT, R9.4-1) e `degrau`; `agenda_acoes.zona` e `degrau`. Nada as escreve no P1; o P2 grava, no INSERT, pelos 6 caminhos que criam alocação.

### [NOVO-agenda-80] "Depois de quinta" vira quinta

- **Encontrado em:** Agenda de Produção, spec-fase7g §1 (29/10/2026; 7g-b).
- **O quê:** `_agenda_data_conferida` só confere se a palavra que o modelo passou está no trecho do dono; a relação em volta ("depois de", "antes de", "não antes de") não é lida.
- **Na Fase 7g:** P3, pela relação lida no banco só em `agenda_rascunho_marcar`, sem recriar `_agenda_data_conferida` (R9.4-5; ver NOVO-agenda-202).

### [NOVO-agenda-81] O "se aprovar hoje" ainda é a projeção

- **Encontrado em:** Agenda de Produção, spec-fase7g §1 (29/10/2026; 7g-c, `wf7g_08`); em 06/11 (R9.4-6), para o ORÇ-00131: "Pela fila de hoje, começa entre qua 16/12 e ter 05/01", com o Alex sem nada marcado depois de 12/11.
- **O quê:** `agenda_ctp` ainda usa a projeção da Fase 1 (`_agenda_fila_faixa`); é a única saída viva dela depois do `modo_proposta` ligado.
- **Na Fase 7g:** P4, pelo encaixe simulado da própria OS (R9.4-6; ver NOVO-agenda-203).

### [NOVO-agenda-82] Não há motivo para ferramenta ou carro

- **Encontrado em:** Agenda de Produção, spec-fase7g §1 (29/10/2026; 7g-d, `wf7g_03`).
- **O quê:** o *dia não* e o "como foi" só conhecem 11 motivos; a medida que decide o 7h ("dias perdidos por ferramenta") não tem onde ser dita.
- **Na Fase 7g:** o P1 amplia a lista fechada `agenda_alocacoes_motivo_check` com `ferramenta` (no fim; `capacidade_motivos` fica sem ele: não é falta do dono). As palavras, o texto e a lista do TS são do P6 (R9.5-15). Até lá, nenhum caminho grava o motivo novo.

### [NOVO-agenda-83] Nada mede a correção do dono

- **Encontrado em:** Agenda de Produção, spec-fase7g §1 (29/10/2026; 7g-e).
- **O quê:** o *desfaz* existe, mas ninguém conta quantas marcações o dono aceitou, ajustou ou desfez; o silêncio vira aceite sem medida (ver NOVO-agenda-200).
- **Na Fase 7g:** o P1 cria `agenda_marcacoes` (uma linha por ação executada e OS que criou meio-dia que não é reserva, com o desfecho da do gestor) e `agenda_tipos_os`; o P5 mede, a partir de `agenda_config.marcacoes_desde`.

### [NOVO-agenda-200] O silêncio contado como aceite

- **Encontrado em:** Agenda de Produção, spec-fase7g R9.4-2 (06/11/2026).
- **O quê:** pela §3.1-7, a marcação do gestor que chega ao 1º dia sem correção é `aceita`. Em produção, em 06/11 (R9.9): 26 perguntas na história, 0 respondidas; 0 de 53 meios-dias com resultado. Com a regra como estava, "as correções caem" seria sucesso por omissão. E a 1ª rodada olharia para trás: o plano falso da OS-00074 (03/11) sairia `aceita`.
- **Na Fase 7g:** o P1 cria `agenda_marcacoes.conferida` (not null, default false: algum meio-dia da marcação cumprido ou parcial na hora do desfecho) e `agenda_config.marcacoes_desde` (nula; o dado `20261112100990` grava a hora dele). A regra do dono (AG7-25: `aceita` conta) não muda; muda o que o texto afirma ("nenhuma conferida"). Quem mede é o P5; o texto é do P6.

### [NOVO-agenda-201] Três escritores do gestor criam alocação fora de `agenda_propor`

- **Encontrado em:** Agenda de Produção, spec-fase7g R9.4-1 (06/11/2026; reconciliado em 09/11).
- **O quê:** a spec dizia que `agenda_propor` é "a única que cria" alocação. Criam também `_agenda_gestor_reparar`, `_agenda_gestor_reestimar`, `_agenda_gestor_dupla`, `agenda_desfazer` e `_agenda_desfazer_cliente`. Gravado só em `agenda_propor`, o porquê nasceria em 1 dos 6 caminhos. Além disso, `agenda_aplicar` grava ações `reparar` e `reestimar`, que criam alocação e não estavam na lista de tipos da marcação.
- **Na Fase 7g:** o P1 põe `reparar` e `reestimar` em `agenda_marcacoes.tipo_acao` (7 valores). O P2 grava o porquê por um gatilho BEFORE INSERT (`_agenda_alocacoes_porque`), com 3 entradas (substituída, item da proposta, proposta do gestor), sem recriar os 3 do gestor.

### [NOVO-agenda-202] "Não antes de quinta" e a relação da data

- **Encontrado em:** Agenda de Produção, spec-fase7g R9.4-5 (06/11/2026).
- **O quê:** a §5.3 recriava `_agenda_data_conferida`, que tem 8 chamadores e 22 chamadas (`agenda_rascunho_planejar` sozinha tem 11). Lida como a spec mandava, "não antes de quinta" tem "antes de" colado na data e viraria quarta em `nao_antes_de`.
- **Na Fase 7g:** P3: `_agenda_data_conferida` não é recriada; `_agenda_relacao_dita` devolve nulo com "não" logo antes da relação, e só `agenda_rascunho_marcar` chama a data com relação.

### [NOVO-agenda-203] `agenda_ctp` é invoker: o encaixe simulado não pode ser só do service_role

- **Encontrado em:** Agenda de Produção, spec-fase7g R9.4-6 (06/11/2026).
- **O quê:** a spec punha `_agenda_encaixe_simulado` só para service_role. `agenda_ctp` é invoker e o painel a chama com login: daria 42501 na tela.
- **Na Fase 7g:** P4: definer, com a porta dentro (`auth.uid()` nulo ou admin/financeiro), grant a authenticated e service_role.

### [NOVO-agenda-240] A cidade "N/D" do cadastro do cliente vira o lugar suposto da OS

- **Encontrado em:** Agenda de Produção, Fase 7g, P2 (10/11/2026), na bancada sobre o replay real de 29/10 (`f7g/p2/nd.sql`): 1 cliente com a cidade `N/D`, e o ORÇ-00117 sai de `_agenda_local_resolvido` com a fonte `cidade` e o texto curto "em N/D".
- **Onde:** `_agenda_local_resolvido` (`20261107100800_agenda_fase7d_correcao.sql:331`), o passo 5 (a cidade do cliente): só recusa a cidade vazia ou com o caractere quebrado.
- **Efeito:** com um modo do local ligado de verdade (sem o freio), o motor e os textos da 7d tratam "N/D" como município ("em N/D"), e a suposição `local_suposto` da 7g (P2) grava `{"local": "em N/D", "fonte": "cidade"}`, que o "como pensei" do P3 diria como "em N/D (supus pela cidade do cliente)". Com o freio (hoje), os modos do local ficam em teste, o motor não lê o local e nada disso é gravado. Não medido em produção: só na carteira do replay de 29/10.
- **Na Fase 7g:** não corrigido no P2: `_agenda_local_resolvido` é da 7d e não está na lista do R9.1; o P2 grava o que o motor usou. A saída menor: o passo 5 trata como sem cidade os marcadores de vazio (`N/D`, `N/A`, `-`), e o local fica `nenhum`.
- **Origem:** Fase 7g, P2.

### [NOVO-agenda-241] Com `modo_porque` ligado, a alocação refeita pelo *desfaz* herda o critério da substituída, e a medida da habilidade deixa de contá-la como `fora_do_motor`

- **Encontrado em:** Agenda de Produção, Fase 7g, P2 (10/11/2026), por leitura de código e no teste (P3c de `agenda_fase7g_porque.sql`).
- **Onde:** `_agenda_alocacoes_porque`, entrada (a) (`20261112100100`): R9.4-1 manda copiar o critério da substituída quando a nova chega sem. O gatilho da 7c (`_agenda_alocacao_criterio`) roda antes e marca a refeita com `criterio_detalhe.regra = fora_do_motor`; `agenda_habilidade_medidas` (`20261102100400:696`) conta por `coalesce(criterio, 'regra:' || regra)`.
- **Efeito:** com `modo_porque` ligado, a refeita por `agenda_desfazer` ou `_agenda_desfazer_cliente` passa a contar com o critério de origem (`continuidade`, `unico`…) em `agenda_habilidade_medidas.criterios`, e não mais como `regra:fora_do_motor`. Em sombra e desligado nada muda (P3b: o P2 só copia com o modo ligado, para a sombra não mexer em coluna de fora da 7g).
- **Na Fase 7g:** registrado. Decidir no ligar do `modo_porque` (R9.14) ou no P3, que lê o critério: ou a medida da 7c passa a ler a substituída, ou o porquê da 7g lê o critério pela `substitui_id` e a cópia sai.
- **Origem:** Fase 7g, P2.

### [NOVO-agenda-245] O gatilho das ações chama `_agenda_zona` por meio-dia do antes e do depois, e não por (pessoa, dia)

- **Encontrado em:** Agenda de Produção, Fase 7g, correção da conferência do P2 (10/11/2026), conferindo o que as notas do P2 diziam do peso da zona ("1 `_agenda_zona` por (pessoa, dia) distinto tocado"): sonda no harness do teste (`f7g/p2c/sonda-zona.sql`, delta de `pg_stat_xact_user_functions`; o controle, 1 chamada direta, conta 1).
- **Onde:** `_agenda_acoes_porque` (`20261112100100`), os 2 `select distinct public._agenda_zona(...)`: o distinct é do resultado, e a função roda uma vez por elemento de `antes.alocacoes || depois.alocacoes` (no ramo dos ids, uma vez por alocação).
- **Efeito:** medido: mover 10 meios-dias (5 dias) de uma pessoa para outra = 20 chamadas (10 (pessoa, dia) distintos); o mesmo bloco no antes e no depois = 20 (5 distintos); 1 meio-dia de uma pessoa para outra = 2 (2 distintos). `_agenda_zona` não lê o turno: a manhã e a tarde do mesmo dia, e o mesmo meio-dia no antes e no depois, repetem a conta. Só roda com `modo_porque` fora de desligado, na ação executada dos 9 tipos (no replay de 08/11 em sombra, sem o freio, 2 ações). A zona gravada não muda (o distinct e a mais severa dão o mesmo). O tempo não foi medido.
- **Na Fase 7g:** não corrigido na correção da conferência do P2 (o defeito devolvido era o de `disponibilidade_suposta`). O menor conserto: chamar `_agenda_zona` sobre os (pessoa, dia) distintos (uma subconsulta com distinct, que o planejador não desfaz), nos 2 ramos; a zona gravada fica a mesma.
- **Origem:** Fase 7g, P2 (correção da conferência).

### [NOVO-agenda-250] A data dita com "depois de" ou "antes de" nas palavras que o modelo passa vira o próprio dia

- **Encontrado em:** Agenda de Produção, Fase 7g, P3 (11/11/2026), na bancada (`f7g/p3/explorar.sql`, `passo1.out`): `_agenda_data_conferida('depois de quinta', 'passa o Daniel para depois de quinta', qui 29/10, 'futuro')` dá qui 05/11; "antes de sexta" dá a sexta; "a partir de segunda" dá a segunda (este, certo).
- **Onde:** `agenda_data_dita` (`20261024160100_agenda_fase1_calendario.sql:450`): só "até" é separador de faixa ("até sexta" = de hoje até sexta); "depois de", "após" e "antes de" caem na data única de `_agenda_data_um`, que acha o dia da semana no meio do texto e ignora o resto. O R9.4-5 supunha o contrário ("se o próprio dito já começa pela relação, nulo: o agenda_data_dita já leu").
- **Efeito:** quando o modelo passa as palavras inteiras do dono no dito ("depois de quinta" em vez de "quinta"), os 8 chamadores de `_agenda_data_conferida` (22 chamadas: o marcar, o planejar com `nao_antes_de`, `precisa_ate`, `bem_livre_em`…, a disponibilidade, o material, o andamento, o marco, a semana dita e `agenda_propor_dito`) leem o próprio dia: "passa para depois de quinta" marcaria na quinta. Hoje as ferramentas pedem o dia "como o dono disse (\"quinta\", \"dia 5\")", e o modelo costuma passar só o dia; não medi quantas vezes passa a relação junto (a palavra direta não passa pela auditoria, R9.5-26).
- **Na Fase 7g:** o P3 resolve só em `agenda_rascunho_marcar`, no dia pedido, com `modo_explicar` ligado (R9.4-5, R9.11): `_agenda_relacao_dita` lê a relação também quando ela vem no começo do dito, e `_agenda_data_com_relacao` a aplica sobre a data conferida (C7a, C7b de `agenda_fase7g_como_pensei.sql`). Os outros 7 chamadores seguem como estão, de propósito (a relação em toda data dita é "etapa própria", R9.11). A saída menor para eles: chamar `_agenda_data_com_relacao` no mesmo ponto, um por um, com o teste da frase até o *grava*.
- **Origem:** Fase 7g, P3.

### [NOVO-agenda-255] A relação da data dita fica ao contrário quando o período é recusado sem palavra de negação ("antes de quinta fica difícil")

- **Encontrado em:** Agenda de Produção, Fase 7g, P3, 2ª conferência independente (11/11/2026, `f7g/p3conf/r2-conf.mjs`, parte 1); medido de novo depois da 2ª correção (`f7g/p3c2/repro-rel.depois.txt`).
- **Onde:** `_agenda_relacao_dita` (`20261112100200_agenda_fase7g_como_pensei.sql`): a relação só cai para nula com uma palavra de negação (não, n, nunca, nem, nada, jamais, nenhum, nenhuma, ninguém, impossível, "sem" + chance(s), condição(ões) ou como), na oração dela ou numa oração sem a data.
- **Efeito:** "antes de quinta fica difícil", "antes de quinta está fora de questão" e "antes de quinta ele está viajando" dão `antes` (C7a; `f7g/p3c2/repro-rel.depois.txt`). Com `modo_explicar` ligado, a relação `antes` leva o pedido de marcar ao último dia útil antes da data, com "(você disse antes de …)" na releitura, que o dono lê antes do *grava*: é o caminho que o replay mediu com "antes do dia 25 ninguém pode" antes da 2ª correção (OS #8, 24/11 em vez de 25/11); com estas 3 frases o pedido não foi rodado no replay. Em sombra e desligado, nada: a função nem é chamada.
- **Por que ficou:** pede uma regra de estrutura (o que vem depois da data na oração da relação). Cortar a relação sempre que vier algo depois da data apagaria pedidos que o C7a fixa como certos ("marca o Daniel depois da quinta feira"), e uma lista de palavras ("difícil", "fora de questão", "viajando") não fecha. A 2ª conferência deu as 2 saídas, a regra ou o limite registrado; ficou o limite, no comentário da função e no C7a (as 3 frases com `antes`, de propósito).
- **Quem liga precisa saber:** o "OK ligar as leituras" (R9.14) liga também a leitura de "depois de/antes de/até" no pedido de marcar (desvio 1 do P3).
- **Origem:** Fase 7g, P3 (2ª conferência).

### [NOVO-agenda-96] `dados` de `agenda_ver` não chega ao modelo, e `mostrada_em` não vê a conversa (Fase 7d, correção, Onda 2)

- **Encontrado em:** Agenda de Produção, Fase 7d, Onda 2 (06/11/2026), ao fazer o O8 e o R1.
- **`dados`:** `resultadoDaLeitura` (`_shared/agenda/rpc-das-ferramentas.ts`) devolve ao modelo só `texto`, de propósito ("nunca os dados grandes"). `dados.abertas` de `_agenda_ver_decisoes` só os testes leem: a tela não chama `agenda_ver`; o modelo só lê o que coube no texto. Desde a Onda 3 (T4), o que não coube aparece no texto, pelo título. Por isso as perguntas com opções vêm primeiro no foco: a nota por número ("na nota, a 2") não pode ser o que o corte tira. Sobrando o corte, o prompt manda perguntar, nunca adivinhar.
- **`mostrada_em`:** anda a cada mostra no fechamento e na carona; no aviso do gestor anda no tique seguinte (até 15 min depois de sair); em *agenda pendências*, em `agenda_ver` pelo modelo e na resposta "Qual decisão?", nunca. Medir a pergunta pela conversa mudaria `mostrada_vezes`, que conta prazo e o teto do fechamento. A trava do "1" lê as 3 fontes (a pergunta, a fila e a conversa) e fica de pé sem mexer nisso.
- **Fica aberto:** `mostrada_em` continua sem ver a conversa. Quem usar para "o dono já viu" precisa saber disso.

### [NOVO-agenda-99] 3ª revisão da 7d, o que fica de fora de propósito (decisão do fio, 06/11/2026; Onda 4, migration `20261107100870`)

- **A ordem das travas entre *grava* e *desfaz*:** `agenda_local_criar` → `agenda_plano` num *grava* com lugar novo + pedido no mesmo rascunho, e `agenda_plano` → `agenda_local_criar` em `agenda_desfazer` → `_agenda_desfazer_local`. Os 2 lados são do dono, em milissegundos, e a vigia fica fora do ciclo. Se acontecer, o Postgres aborta um, e o *grava* tem `exception when others`. Pegar `agenda_plano` antes no *grava* faria ele esperar o tique inteiro. Corrida não provável no PGlite.
- **"na cidade de São Paulo" e "no Rio":** criam `Cidade de São Paulo` e `Rio`, sem município nem UF, e contam como região. Com o M2 o texto não sugere mais esse caminho, e `lugar novo:` não muda isso (a linha fica sem cidade). "em São Paulo" e "São Paulo, SP" dão pernoite.
- **As frases de data com vírgula:** "chegou, acho que dia 5", "chegou aqui na terça, dia 3", "chegou faz uns dias, dia 2" e "quem trouxe foi o filho, dia 5", ditas em 06/11, caem no mês seguinte (antes da `20261107100860`, no certo). A vírgula corta a oração, e tem de cortar: "chegou, o do Nelson dia 20" é futuro. A data aparece por extenso antes do *grava*, e só vale com o pátio ligado. Matriz: `f7d/corr4/depois/i2-datas.out`.
- **M8 pelo caminho da pergunta `local`:** `_agenda_local_decidir` ainda grava `local_id` de linha inativa e diz "Gravei o que Rodrigo disse…", e a cadeia segue supondo. Só existe com o M11: está na lista do "OK mandar a pergunta onde fica".
- **M10, o 3º ponto:** depois de "na casa dele em Bombinhas", *desfaz* e "na casa dele", a releitura vem sem cidade, e a cadeia diz `em Bombinhas`. O *desfaz* não volta a cidade da linha da casa.
- **O prefixo só vale no começo do texto:** "é lugar novo: X" não é a saída: vira a linha `Lugar Novo: X`, com a releitura mostrando. O texto da recusa pede a frase certa, e o prompt manda passar inteira.
- **"Marina Itajaí ou Tedesco" deixa de perguntar qual:** o " ou " tira o "contém" (M6), e a frase vira `Não entendi o lugar` + a saída, em vez de `Qual deles: Marina Itajaí (Itajaí) ou Tedesco Marina Garden Plaza (Balneário Camboriú)?`. É o que a decisão pede ("com ' ou ' no texto, o contém não vale"). Perde a pergunta boa só com os 2 nomes inteiros.
- **O *desfaz* pelo modelo com o marco vencido:** a releitura mostra o *desfaz*, e o *grava* volta `Não gravei nada. A agenda mudou desde a releitura: Não dá para voltar os dias do Lenine…`. Nada muda, e a frase diz o motivo, mas "a agenda mudou" não é verdade. Recusar na releitura seria mais um ponto de cópia da regra.
- **O corte de 300 letras da linha do rascunho:** a frase do M1 entra depois do texto da ação. Um cancelar com muitos dias soltos pode empurrar a frase para depois do corte de `_agenda_rascunho_salvar`. Nas ações reais vistas, o texto tem cerca de 100 letras.

### [NOVO-agenda-98] Mensagem ao cliente de OS concluída perde a pergunta do OK: *manda* e *segura* não acham nada, e ela vence sem sair — CONSERTO NO RAMO `session/agenda-98`, NÃO PUBLICADO

- **Encontrado em:** Agenda de Produção, Fase 7d, Onda 3 (06/11/2026), rodando a tabela do dono na carteira de agora. É da Fase 5, sem relação com a 7d.
- **O quê:** `pronto` e `pos_servico` nascem `aguardando_dono`, com a pergunta `cliente_aprovar`. A OS já saiu da carteira, e `_agenda_vigia_limpeza` fecha a pergunta no tique seguinte, com o motivo "a OS saiu da carteira". Depois disso, *manda cliente X* e *segura cliente X* respondem "Essa pergunta já foi respondida ou resolvida.", e a mensagem fica em *agenda clientes* até vencer (`recusada`, `vencida`).
- **Em produção, hoje:** a OS-00104 está assim: mensagem `pronto` `aguardando_dono`, pergunta `resolvida` com esse motivo (`sql/wf7dd_c3_flavio`, `wf7dd_c3_flavio2`). Na semana simulada, a `pronto` e as 4 `pos_servico` venceram sem sair.
- **Efeito:** é o lado seguro: nada sai ao cliente. Mas enquanto a mensagem pede aprovação, o dono não tem como aprovar `pronto` nem `pos_servico`, e o texto diz que tem.
- **Na Fase 7d:** sem conserto. O lugar é a limpeza da vigia, e a 7d não toca em nenhum `_agenda_vigia_*` (R6.8). O roteiro diz a verdade ao dono. Saída: a limpeza poupar `cliente_aprovar` enquanto a mensagem estiver `aguardando_dono`.
- **Conserto (10/11/2026), no ramo `session/agenda-98`, NÃO publicado (a 1ª versão, reprovada na conferência: ver adiante):** a migration `20261113100000_agenda_correcao_98.sql` recria `_agenda_vigia_limpeza` (a de `20261031100300` mais o bloco `-- CORREÇÃO 10/11 (98):`): a limpeza poupa a pergunta `cliente_aprovar` enquanto a mensagem dela estiver `aguardando_dono`. Só zera o motivo dessa pergunta: nenhuma outra muda, e a prontidão da OS segue calculada como antes. Quando a mensagem sai, quem a tira fecha a pergunta (*manda* e *segura*: respondida; o cancelamento: descartada; a validade: vencida); a que sobrar aberta com a mensagem já fora de espera volta à regra de antes na mesma limpeza. Prova: `supabase/tests/agenda_correcao_98.sql` (bancada) e o replay da carteira real (`c98/real-98.mjs`); notas: `notas-correcao-98.md`; roteiro: `fila-do-dono/correcao-98-publicar.md`. Não tem modo: vale ao entrar e pede o OK nomeado do dono. Em produção, até publicar, o defeito continua.
- **Visto no conserto, fica de fora (devolvido ao fio):** com a pergunta aberta, o fechamento do dia pode mostrá-la em 2 linhas: a da mensagem que espera *manda cliente* (`_agenda_cliente_fechamento`, perda 75) e a "uma pergunta de fato" (`_agenda_linhas_do_fechamento`, linha (e), perda 30, "Agenda: Mensagem para …"), que não exclui `cliente_aprovar` e pega a pergunta aberta que perde primeiro. O código é de antes (vale para toda `cliente_aprovar`, também a de OS da carteira nos dias de aprovação); com o conserto, passa a valer também para o "ficou pronto" e o pós-serviço. Medido no replay da carteira real (`c98/real-98.out`, item 3: as 2 linhas às 10:20). Se as duas chegam juntas ao dono depende do corte do Secretário, que não junta as linhas da mesma pergunta (`secretario-tarde-texto.ts`). O lugar é `_agenda_linhas_do_fechamento`, fora deste conserto.
- **A conferência independente (10/11/2026) reprovou a 1ª versão (`9abb46f0`), e o conserto foi refeito no mesmo ramo, NÃO publicado:** a 1ª versão poupava toda `cliente_aprovar` com a mensagem `aguardando_dono`, também a da mensagem que já não pode sair. No replay da carteira real (`c98/r2/replay-conserto.out`), a véspera pedida pela rodada de uma OS cancelada (ou concluída) às 10:05 ficava aberta: o fechamento das 17:30 a mostrava, a ordem das perguntas a punha em 7/7, o teto contava 7 abertas (teto 5), o *manda* respondia "Mando para <cliente> amanhã às 09:00." e, na hora de sair, a mensagem era recusada (`status`) e nascia uma pergunta "não saiu" ("Recomendo ligar."). O "ficou pronto" de OS entregue ficava aberto, e o *manda* respondia "Não mandei para <cliente>: a OS mudou antes de a mensagem sair. Recomendo ligar.". Nada chegava ao cliente, mas o dono recebia a pergunta, uma promessa falsa e um "ligue" sobre OS cancelada ou entregue. **A 2ª versão** poupa só a pergunta da mensagem que a regra do status de `_agenda_cliente_revalidar` (o passo 2, a que recusa a mensagem na hora de sair) ainda deixa sair com a OS fora da carteira: o `pronto` e o `pronto_lembrete` de OS concluída ou faturada e não entregue, o `pos_servico` de OS concluída ou faturada. A pergunta das outras fecha no tique seguinte, como antes ("a OS saiu da carteira"): OS cancelada, juntada ou em rascunho; tipo que exige a OS na carteira; o pronto de OS já entregue. No replay: os cenários da conferência (a véspera de OS cancelada e de OS concluída, 2 OS; o pronto entregue) dão, com a 2ª versão, as mesmas linhas da produção de hoje (16 de 16 e 3 de 3), nenhum "Mando … amanhã" (a 1ª versão: 4) e nenhum "Recomendo ligar" do *manda* (a 1ª: 1); o pronto de OS concluída e não entregue dá as mesmas linhas da 1ª versão (11 de 11: aberta, o *manda* leva à fila, o *segura* recusa). Na bancada, o C9 de `agenda_correcao_98.sql` confere os 13 tipos × 7 estados da OS fora da carteira contra a revalidação de verdade, e o C10 refaz a cena da conferência na fixture.
- **Vistos na conferência, ficam de fora (devolvidos ao fio):** NOVO-agenda-290 e NOVO-agenda-291, abaixo. Os dois são de antes da 98 e iguais com e sem ela.
- **A reconferência (10/11/2026, noite) reprovou a 2ª versão (`e387cb93`), e o conserto foi refeito no mesmo ramo, NÃO publicado:** a 2ª versão poupava a pergunta e não a fechava quando a OS voltava do concluído para a carteira (reaberta pela porta, `os_transicionar_status`, para em andamento, aguardando peças ou aguardando o cliente). A regra "a OS saiu da carteira" deixa de valer (a OS está na carteira), e nenhuma outra fecha a `cliente_aprovar`: a pergunta ficava aberta até a validade da mensagem (cerca de 33 h no caso medido). No replay da carteira real (`D:/IA-HBR/agenda-pesquisa/c98/r3/reconf-r3.out`, a cena da reconferência sem mudança), com a 2ª versão: às 11:15 a pergunta seguia aberta; às 17:30 o fechamento a mostrava em 2 linhas, a ordem a punha em 7/8 ou 7/7 e o teto contava 8 ou 7 abertas (teto 5); o *manda* das 17:35 respondia "Não mandei para <cliente>: a OS mudou antes de a mensagem sair. Recomendo ligar.". O pós-serviço (para ter 09:00) com a OS reaberta: o *manda* respondia "Mando para <cliente> amanhã às 09:00." e, na ter 09:00, a mensagem era recusada (`status`) e nascia 1 pergunta "não saiu". Nada chegava ao cliente. **A 3ª versão** acrescenta ao bloco um `elsif`: a `cliente_aprovar` do `pronto`, do `pronto_lembrete` e do `pos_servico` esperando o dono, com a OS fora de concluída ou faturada e sem motivo da regra de antes (a OS na carteira), fecha no tique seguinte com o motivo próprio "a OS não está mais concluída: a mensagem ao cliente não sai" (a regra do status de `_agenda_cliente_revalidar` já recusa essas três mensagens). A limpeza continua sem gravar mensagem: a mensagem fica `aguardando_dono` até vencer, como a que perde a pergunta por "a OS saiu da carteira" (NOVO-agenda-290). No mesmo replay, com a 3ª versão: às 11:15, `resolvidas` 1; às 17:30, 0 linhas no fechamento e fora da ordem; o *manda* responde "Essa pergunta já foi respondida ou resolvida." (sem "Mando … amanhã" e sem "Recomendo ligar"); na ter 09:00, nenhuma "não saiu" nova. As outras cenas (a véspera de OS cancelada e concluída, o pronto com *manda*, *segura* e validade, o pronto entregue, o pronto e o pós-serviço de OS faturada, o lembrete entregue, a matriz da conferência) dão as mesmas linhas da 2ª versão. A mesma regra fecha a pergunta da OS reaberta antes do 1º tique depois da mensagem (a cena N1c: já ficava aberta sem a 98, com 2 linhas no fechamento e "Recomendo ligar."; é parte do NOVO-agenda-291, e a regra olha o estado da OS, não a história). Na carteira (13 tipos × 6 estados da OS na carteira, contra a revalidação de verdade), mudam só as 18 perguntas do pronto, do lembrete e do pós-serviço; as 60 dos outros tipos (o resto do NOVO-agenda-291) e as 12 `cliente_aviso` ficam como antes. Na bancada, o C11 de `agenda_correcao_98.sql` refaz a cena pela porta de verdade, a matriz da carteira contra a de `20261031100300` e o erro contrário (a OS concluída ou faturada e congelada: a pergunta fica aberta).
- **Visto na reconferência, fica de fora (devolvido ao fio):** NOVO-agenda-292, abaixo (a OS reaberta e concluída de novo antes de a mensagem vencer). É de antes da 98: a produção de hoje dá as mesmas linhas.

### [NOVO-agenda-290] A mensagem que perdeu a pergunta continua "esperando você" em *agenda clientes*, e o *manda* responde "Essa pergunta já foi respondida ou resolvida."

- **Encontrado em:** conferência do conserto do NOVO-agenda-98 (10/11/2026), no replay da carteira real (`D:/IA-HBR/agenda-pesquisa/c98/r2/replay-conserto.out`). É da Fase 5; a 98 não muda nada aqui (as linhas da produção de hoje e as da 98 de agora são iguais).
- **O quê:** quando a OS sai da carteira com uma mensagem ao cliente esperando o OK do dono, e a mensagem já não pode sair (a véspera de OS cancelada ou concluída, o "ficou pronto" de OS entregue), a limpeza fecha a pergunta `cliente_aprovar` ("a OS saiu da carteira"), mas a mensagem fica `aguardando_dono`/`pedida` até vencer na validade. Enquanto isso, *agenda clientes* (`_agenda_ver_clientes`) ainda mostra "*manda cliente <cliente>*" para ela, e o *manda* responde "Essa pergunta já foi respondida ou resolvida.". Com a OS concluída, a resposta junta as duas mensagens: "Mando para <cliente> agora. Essa pergunta já foi respondida ou resolvida.".
- **Medido:** a véspera de OS cancelada (2 OS) e o pronto de OS entregue: *agenda clientes* convida ao *manda* nos 3 casos, e o *manda* dá aquela resposta; a mensagem fica esperando até a validade (19:00 do dia de sair), sem fila e sem pergunta "não saiu". Nada sai ao cliente.
- **Saída (para decidir):** quem fecha a pergunta por "a OS saiu da carteira" recusar também a mensagem (`_agenda_cliente_cancelar`, motivo `status`), ou *agenda clientes* não mostrar a mensagem cuja pergunta fechou. Não entra na 98: o critério dela é "fecham como antes".

### [NOVO-agenda-291] A pergunta da mensagem que o status já recusa fica aberta enquanto a OS segue na carteira: o *manda* promete e, na hora de sair, "Recomendo ligar"

- **Encontrado em:** conferência do conserto do NOVO-agenda-98 (10/11/2026), no replay da carteira real (`c98/r2/replay-conserto.out`, o grupo C). É da Fase 5; as três versões (a produção de hoje, a 1ª e a 2ª da 98) dão as mesmas 4 linhas.
- **O quê:** a mesma véspera pedida pela rodada, mas a OS passa a aguardar peça às 10:05 (segue na carteira: prontidão `aguardando_material`). A revalidação já diz `status`, e a limpeza não olha a pergunta (a regra "a OS saiu da carteira" não vale). Às 17:30 o fechamento a mostra (1 linha), a ordem das perguntas a põe em 7/7 e o teto conta 7 abertas (teto 5); o *manda* responde "Mando para <cliente> amanhã às 09:00."; na ter 09:00 a mensagem é recusada (`status`) e nasce 1 pergunta "não saiu" ("Recomendo ligar."). É o mesmo efeito que a conferência viu na 1ª versão da 98, por outro caminho e já em produção.
- **Saída (para decidir):** a limpeza (ou a rodada do cliente) fechar a `cliente_aprovar` quando `_agenda_cliente_revalidar` disser `status`, com a OS dentro ou fora da carteira, e o *manda* revalidar antes de prometer. Muda o comportamento de hoje para mensagens da carteira (o atraso, a véspera, a confirmação com a OS aguardando peça ou o cliente): fica para o fio decidir, fora da 98.
- **Com a 3ª versão da 98 (reconferência de 10/11, ramo `session/agenda-98`, não publicada):** uma parte deste caminho fecha. A `cliente_aprovar` do `pronto`, do `pronto_lembrete` e do `pos_servico` com a OS de volta na carteira fecha no tique seguinte ("a OS não está mais concluída: a mensagem ao cliente não sai"), também quando a OS foi reaberta antes do 1º tique depois da mensagem (a cena N1c da reconferência: na produção de hoje, aberta, 2 linhas no fechamento e "Recomendo ligar."). O resto (os outros 10 tipos com a OS na carteira e a revalidação dizendo `status`) fica como está: na matriz da carteira do replay, 26 perguntas abertas com `status` nos três bancos.

### [NOVO-agenda-292] A OS reaberta e concluída de novo antes de o "ficou pronto" vencer: a mensagem volta a poder sair, mas a pergunta já fechou

- **Encontrado em:** reconferência do conserto do NOVO-agenda-98 (10/11/2026), no replay da carteira real (`D:/IA-HBR/agenda-pesquisa/c98/r3/reconf-r3.out`, a cena N1r). É da Fase 5: a produção de hoje dá as mesmas linhas.
- **O quê:** o "ficou pronto" espera o OK do dono; a OS é reaberta (11:00) e concluída de novo pela porta (14:00, no mesmo dia), antes de a mensagem vencer. A revalidação volta a deixar a mensagem sair, mas a pergunta `cliente_aprovar` já fechou: na produção de hoje às 10:15 ("a OS saiu da carteira"), com a 3ª versão da 98 às 11:15 ("a OS não está mais concluída: a mensagem ao cliente não sai"). O "ficou pronto" não nasce de novo, porque a chave é a do dia da conclusão, e a reabertura guarda a saída (1 pronto da OS). Às 14:20, *agenda clientes* convida ao *manda cliente <cliente>*, o *manda* responde "Essa pergunta já foi respondida ou resolvida.", e a mensagem fica esperando até vencer, sem sair (1 órfã). É o sintoma do NOVO-agenda-98, num caminho estreito. Nada sai ao cliente.
- **Medido:** a produção de hoje e a 3ª versão: as linhas acima. A 2ª versão da 98 (`e387cb93`, reprovada por outro motivo) deixava a pergunta aberta o tempo todo, e o *manda* das 14:20 levava a mensagem à fila ("Mando para <cliente> agora.", 0 órfãs).
- **Saída (para decidir):** a limpeza não reabre pergunta fechada. Os caminhos possíveis são outros: o passo do "ficou pronto" registrar de novo quando a OS é concluída outra vez com a mensagem antiga sem pergunta, ou *agenda clientes* e o *manda* tratarem a mensagem sem pergunta (o NOVO-agenda-290). Fica para o fio, fora da 98: o critério da reconferência pede que a pergunta feche quando a OS volta para a carteira.

### [NOVO-agenda-97] 2ª revisão da 7d, o que fica de fora de propósito (decisão do fio, 06/11/2026)

- **G13:** `Marquei nos últimos 7 dias: nada.` em *agenda gestor*, com serviço marcado pelo motor. A linha é de antes da 7d; a causa não foi apurada. O roteiro manda ler *agenda plano*.
- **G14:** depois do *entreguei*, a mensagem de pós-serviço (Fase 5) nasce 3 dias úteis depois, para serviços que o dono disse terem acabado há semanas. Ela espera o OK dele; o roteiro avisa.
- **"(pela OS)" sob "Já ditos":** em *agenda locais*, o local que veio da OS aparece em "Já ditos", e o dono não disse. É só rótulo.
- **T12:** `_agenda_patio_frase` é IMMUTABLE e chama `_agenda_local_no`, agora STABLE. Sem efeito: ela só olha `like 'no %'`, e o ramo novo devolve "em ". Nenhum índice, coluna gerada ou CHECK usa a função. Vale acertar a volatilidade quando alguém recriar.
- **Lugar novo com recado no começo:** "Água Verde", "Garagem do Zé", "Fora da Barra" são recusados: a palavra conta no começo do texto, como a decisão pede. **Saída na Onda 4 (M5):** a recusa diz `lugar novo: <o texto>`.
- **São Paulo e Rio de Janeiro** eram recusados como estado. **Consertado na Onda 4 (M2):** seguem como lugar novo, com a cidade dos clientes.
- **Autorizados presos ao local (G6):** a linha nova com autorizados vivos não sai na correção; `_agenda_local_recolher` conta `os_autorizados`, como o *desfaz*.

### [NOVO-agenda-95] Revisão da 7d, o que fica de fora de propósito (decisão do fio, 06/11/2026)

- **O20:** orçamento não tem cartão (`PlanoDaOs.tsx`: `draft`): ORÇ-00083 e ORÇ-00095 não mostram a linha Local. O foco por OS mostra.
- **O22:** `agenda_saude` ficou 39% mais lenta em sombra (`_agenda_saude_local`). Nenhuma edge chama; 983 ms → ~1,3 s em produção, longe dos 8 s.
- **"Não gravo, eu te digo como é" com pendência do assistente aberta:** a 1ª palavra "não" rejeita a pendência. Efeito pequeno e raro: a ação não executa.
- **O entrada do pátio com viagem dita e local suposto (correção O14):** o calendário trata como lugar desconhecido, mas `_agenda_combinar_da_os` ainda cobra a entrada no pátio, porque a cadeia segue dizendo pátio. A decisão O14 fala só do calendário. Vale olhar quando `modo_viagem` e `modo_patio` ligarem juntos.

### [NOVO-agenda-94] A régua do "1" recusava a resposta em palavras, e só os evals viram — CONSERTADO no P8 da 7d

- **Encontrado em:** Agenda de Produção, Fase 7d, P8 (06/11/2026), na 1ª rodada dos evals depois do P6b (casos S24 e K57).
- **O quê:** com mais de uma pergunta esperando, o P6b exigia que o dono dissesse a decisão e a opção pelo número. "lança meia pro Roberto" e "na decisão do aviso do Nelson, pode mandar" são respostas: o modelo acha os números pela lista, como o prompt manda, e a régua recusava. A bancada passava o número junto com a frase e não via.
- **Conserto:** `_agenda_disse_em_palavras` (`20261107100700`): as palavras identificam a pergunta, entre as que esperam, e falam da opção. Radical de 4 letras, sem as que não dizem nada. Quem escolhe é o dono, a releitura diz qual, e só o *grava* grava. "pode ser", "1" e "já combinei" com 2 perguntas iguais continuam perguntando (V8 de `agenda_fase7d_leituras.sql`).
- **Vale ao entrar:** não depende de modo. É mudança de propósito na hora da migration, com o aviso no roteiro.

# Novos achados encontrados durante a Fase 2

Itens fora do escopo da tarefa em execução, registrados conforme a regra 5 da fila.
Não foram corrigidos.

---

## BACKLOG (registrado a pedido do dono, sem implementar)

### Tool de notificação operacional para o técnico, com template fixo
- **Origem:** decisão do dono sobre NOVO-005 (10/08/2026), ao negar WhatsApp livre ao técnico.
- **Ideia:** o técnico não dispara nem agenda mensagem pelo assistente — mas há casos operacionais legítimos
  ("estou a caminho", "cheguei", "serviço concluído") que hoje ou passam por outra pessoa ou não acontecem.
  Uma tool futura poderia cobrir isso com **template fixo e sem texto livre**: o técnico escolhe o evento, o
  sistema monta a mensagem, e não há campo onde ele escreva o que quiser.
- **Por que isso muda o risco:** o problema de dar WhatsApp ao técnico não é o envio — é o **texto livre** para
  cliente, sem revisão. Template fixo remove essa superfície e mantém a rastreabilidade.
- **Referências no código:** já existe `OnMyWayButton.tsx` (agenda) fazendo algo próximo pela UI, e
  `whatsapp_templates` como tabela de modelos. O caminho provável é reaproveitar os dois.
- **Status:** não implementado, sem prazo. Só entra em execução com pedido explícito.

---

## [NOVO-001] `deno check`/`deno test` sem `--no-check` falha em qualquer função que importe supabase-js

- **Encontrado em:** T0.1 (MF-AUD-053), ao rodar o gate de teste
- **Categoria:** I (testes/CI) — **Severidade sugerida:** P2
- **Descrição:** `deno test --allow-all supabase/functions/...` aborta antes de executar quando o arquivo sob
  teste importa `https://esm.sh/@supabase/supabase-js@2.45.0`:
  ```
  error: Error: Could not find "@types/node" in a node_modules folder.
  Deno expects the node_modules/ directory to be up to date. Did you forget to run `deno install`?
  ```
  A causa é a presença de `node_modules/` do frontend na raiz: o type-checker do Deno tenta resolver as
  `@types` referenciadas pelo pacote npm e não encontra. Com `--no-check` a suíte roda normalmente
  (**240 testes, 0 falhas**).
- **Por que importa agora:** a tarefa **T2.2** vai colocar `deno test -A supabase/functions` no CI. Do jeito
  que está, ou o comando precisa de `--no-check`, ou o CI quebra em todas as funções que falam com o banco —
  que são quase todas. E usar `--no-check` significa que o CI **não** verifica tipos das Edge Functions, o que
  reabre exatamente o buraco descrito em MF-AUD-046 (o `tsc` do frontend não cobre `supabase/functions`).
- **Sugestão para T2.2:** rodar o teste com `--no-check` **e** acrescentar um passo separado de
  `deno check` com um `deno.json` próprio em `supabase/functions/` (que isole a resolução de tipos do
  `node_modules` do frontend). Assim o CI executa os testes e ainda verifica tipos.
- **Evidência:** saída dos dois comandos, executados em 08/08/2026 no worktree `session/p0-webhook`.

---

## [NOVO-002] Eventos da Evolution ligados sem consumidor no código — e `Webhook Base64` como risco de perda de mensagem

- **Encontrado em:** 09/08/2026, durante a T0.1 (o dono ampliou os eventos no Evolution Manager)
- **Categoria:** G (performance/custo) + A (risco funcional) — **Severidade sugerida:** P2
- **Descrição:** A instância passou a emitir ~18 eventos: `APPLICATION_STARTUP`, `CHATS_SET/UPDATE/UPSERT`,
  `CONNECTION_UPDATE`, `CONTACTS_SET/UPDATE/UPSERT`, `GROUP_UPDATE`, `GROUPS_UPSERT`, `LABELS_ASSOCIATION`,
  `LABELS_EDIT`, `MESSAGES_SET/UPDATE/UPSERT`, `PRESENCE_UPDATE`, `QRCODE_UPDATED`, `SEND_MESSAGE`
  — além de **`Webhook Base64` ligado**.

  O webhook trata explicitamente `messages.update` (status de entrega) e, para o resto, delega a
  `provider.parseIncomingWebhook(payload)`; o que não for mensagem retorna `null` e sai como
  `{ok:true, ignored:"system_or_group"}` (`whatsapp-webhook/index.ts:238-245`). Portanto **todos os eventos
  novos são invocação paga e descartada**.

  Dois riscos, em ordem de gravidade:
  1. **`Webhook Base64`**: faz a Evolution embutir o binário da mídia em base64 no corpo do webhook. O código
     **não lê base64** (`grep -n "base64" whatsapp-webhook/index.ts` → nada); a mídia é obtida por URL em
     `whatsapp-read-media`. Um vídeo de 5 MB vira ~6,7 MB de JSON inútil por requisição, com risco de estourar
     o limite de corpo da Edge Function — e aí **a mensagem com mídia não é gravada**.
  2. **Volume**: `PRESENCE_UPDATE` dispara a cada "digitando"/"online" de qualquer contato; `MESSAGES_SET`,
     `CHATS_SET` e `CONTACTS_SET` mandam sincronização em massa a cada reconexão da instância.
- **Recomendação imediata (config, sem código):** desligar `Webhook Base64` e manter ligados apenas
  `MESSAGES_UPSERT`, `MESSAGES_UPDATE`, `SEND_MESSAGE` e `CONNECTION_UPDATE`.
- **Oportunidade real (vira tarefa quando houver código):**
  - `CONTACTS_UPSERT`/`CONTACTS_UPDATE` → o payload traz `pushName`/nome do contato: alimenta direto a
    identidade de contatos (frente que levou a identificação de 1,1% → 72,6%), sem custo de IA.
  - `CONNECTION_UPDATE` → detectar queda da instância e avisar o dono; hoje a queda só é percebida pelo
    silêncio. Casa com o `health_status` que o healthcheck já calcula.
  - `MESSAGES_DELETE` (hoje desligado) → registrar que o cliente apagou uma mensagem.
- **Evidência:** prints do Evolution Manager (09/08/2026); `whatsapp-webhook/index.ts:238-245`; ausência de
  qualquer referência a base64 na função; logs de Edge Function mostrando `POST | 200` seguidos com
  `?token=` logo após o Save.

---

## [NOVO-004] Nenhum teste cobre os termos e condições do PDF

- **Encontrado em:** 09/08/2026, durante a S3 (diagnóstico do sintoma dos termos)
- **Categoria:** I (testes) — **Severidade sugerida:** P3
- **Descrição:** Existem **sete** arquivos de teste de PDF (`pdf-generator`, `pdf-generator.payment-history`,
  `pdf-canvas-scale`, `pdf-css-isolation`, `pdf-survey`, `pdf-html-isolation`, `pdf-pagination`) e **nenhum**
  menciona `showTerms` ou `terms` — busca em `src/lib/*.test.ts` e `src/test/*.test.ts` retorna vazio.
  Os termos são conteúdo contratual que vai ao cliente, e a parte determinística é trivial de cobrir: dado
  `showTerms: true` e `terms` preenchido, o HTML gerado contém "Condições Gerais e Garantia" e o texto; com
  `showTerms: false`, não contém. Isso não testa a rasterização do `html2canvas` (que exige navegador), mas
  trava a metade do problema que é lógica pura — justamente a metade que o diagnóstico da S3 precisou
  verificar à mão.
- **Ação recomendada:** dois casos em `pdf-generator.test.ts`. Não foi feito por estar fora do escopo da S3
  (somente leitura).
- **Evidência:** `audit/diagnostico-terms.md` §6; `grep -rn "showTerms\|terms" src/lib/*.test.ts src/test/*.test.ts` → vazio.

---

## [NOVO-005] 14 tools com service role seguem sem barreira de cargo — fora do escopo da decisão #3

- **Encontrado em:** 10/08/2026, durante a T1.5
- **Categoria:** F — **Severidade sugerida:** P2
- **Descrição:** A T1.5 aplicou a decisão #3 (técnico não vê financeiro) e fechou **todas** as tools que
  tocam as cinco tabelas financeiras. Aproveitando a passagem, também barrei as de gestão que usavam service
  role sem cargo (`get_task_metrics`, `agent_health_report`, `list_pending_pos`, `list_low_stock`,
  `get_os_profitability`, `get_technician_commissions`) e endureci `adjust_inventory`.

  **Sobram 14 tools que usam service role e não têm barreira de cargo alguma**, e eu deliberadamente não
  mexi nelas porque decidir ali seria decidir pelo dono:
  ```
  comms-tools.ts    interpret_customer_reply
  memory.ts         list_memory_notes · forget_note
  service-orders.ts create_service_order · update_service_order_status
  whatsapp.ts       send_collection_reminder(high) · send_service_order_link(high) ·
                    schedule_whatsapp_message(high) · list_scheduled_whatsapp ·
                    cancel_scheduled_whatsapp · schedule_self_reminder ·
                    list_unanswered_messages · mute_contact · unmute_contact
  ```
  Três grupos, com respostas provavelmente diferentes:
  1. **OS de campo** (`create_service_order`, `update_service_order_status`) — parecem legítimas para o
     técnico; é o trabalho dele. Manteria como está.
  2. **Lembrete pessoal** (`schedule_self_reminder`, `list_memory_notes`) — idem.
  3. **Comunicação com cliente** (as 8 de WhatsApp, `interpret_customer_reply`) — **aqui é decisão de
     negócio**: o técnico pode disparar mensagem ao cliente pelo agente? As três de `risk: "high"` já param
     no gate de aprovação; as `low` executam direto.
- **Pergunta para o Gustavo:** o cargo técnico pode enviar/agendar WhatsApp para cliente pelo assistente?
  Se não, aplico `NON_TECHNICIAN_ROLES` nas oito de WhatsApp — é o mesmo diff das outras.
- **Evidência:** varredura em `audit/`-scratch reproduzida no teste de guarda
  `supabase/functions/_shared/ai/tools/cargo-financeiro_test.ts`, que hoje cobre só a fatia financeira.

---

## [NOVO-006] Valores da OS continuam visíveis ao técnico — column-level grant não serve aqui

- **Encontrado em:** 10/08/2026, na T1.7 (decisão #3, item 2: "avaliar column-level grants")
- **Categoria:** F — **Severidade sugerida:** P2 · **Status:** ~~avaliado, não aplicado~~
  **RESOLVIDO em 10/09/2026** pelo caminho que este achado apontou: view
  `service_orders_tecnico` (migration `20260910120000_views_tecnico_sem_valores`,
  aplicada e verificada — security_invoker=on, anon sem leitura) + roteamento por
  cargo no frontend (`fonteDeLeituraDaOS`, `VIEW_TECNICO_DISPONIVEL=true`). Embeds
  provados via REST (42501, não PGRST200). Ver NOVO-008 e NOVO-020 para as outras
  duas metades.
- **Descrição:** A decisão #3 pediu para avaliar `REVOKE SELECT (coluna)` nos campos de valor de
  `service_orders` (`grand_total`, `labor_cost_total`, `parts_cost_total`, `travel_cost_total`,
  `operational_cost_total`, `card_fee_amount`, `discount_amount`, `tax_amount`…), com a instrução de manter a
  ocultação atual se quebrasse o frontend. **Quebra.** Motivo:

  1. Column-level grant no Postgres **não omite a coluna** — ele **recusa a consulta inteira** com
     `42501: permission denied for column`. Não existe "devolver NULL no lugar".
  2. O PostgREST expande `select=*` para a lista de colunas. O frontend pede `*` em praticamente todo lugar —
     `SO_SELECT` e `SO_DETAIL_SELECT` (`src/hooks/use-service-orders.ts:15-33`) começam com `*`, e o mesmo
     vale para `usePDFData`/`fetchPDFData`.
  3. Resultado: o técnico deixaria de conseguir **abrir a OS**, que é a tela do trabalho dele. Trocaria um
     problema de confidencialidade por um de operação.

  **O que funcionaria, se um dia virar prioridade:** uma view `service_orders_tecnico` sem as colunas de
  valor + RLS que direcione o técnico a ela, ou uma coluna calculada que zere valores por cargo. As duas são
  mudanças de superfície de API, com impacto no frontend — tarefa própria, não um `REVOKE`.

  **Situação atual, dita sem eufemismo:** o técnico **vê os valores da OS** (total, mão de obra, peças) na
  tela de OS e no PDF. O que a T1.7 fechou foi o acesso às cinco tabelas financeiras — títulos, pagamentos,
  contas a pagar, notas e extrato bancário. É menos do que "não enxerga nada financeiro" ao pé da letra, e o
  Gustavo precisa saber disso para decidir se quer a tarefa da view.
- **Evidência:** `src/hooks/use-service-orders.ts:15-33` (selects com `*`); comportamento documentado do
  PostgREST/Postgres para grants de coluna.

---

## [NOVO-007] PDF baixado trunca o fim: altura da captura é congelada antes de o html2pdf inserir os espaçadores

- **Encontrado em:** 10/08/2026, no diagnóstico do P1 do PDF truncado (`audit/diagnostico-pdf-truncado.md`)
- **Categoria:** A — **Severidade sugerida:** P1 · **Status:** diagnosticado, **não corrigido**
- **Descrição:** `generatePDFBlob` mede `captureHeight = container.scrollHeight`
  (`src/lib/pdf-generator.ts:380`) **depois** de inserir as marcas `.html2pdf__page-break` — que são divs
  vazias e não somam altura — e congela esse valor em `html2canvas.height`/`windowHeight`. Em seguida, o
  plugin de pagebreak do html2pdf (`node_modules/html2pdf.js/dist/html2pdf.js:420-428`) implementa cada quebra
  **inserindo uma div de padding de até 1031 px no DOM**, e `toCanvas` (`:771-775`) repassa as opções como
  estão. O documento cresce, a captura não: o excedente — sempre o **fim** — fica de fora da imagem.
- **Previsão que confirma:** documento de 1 página (sem quebra, sem espaçador) **não** trunca; o defeito só
  aparece com 2+ páginas e piora com o comprimento.
- **Provável causa do sintoma antigo dos termos:** os termos são o penúltimo bloco do documento. O
  `diagnostico-terms.md` descartou dado e preferência e ficou sem causa — **esta é a causa mais provável**, e
  as duas investigações se fecham numa só.
- **Caminho sugerido (não implementado):** inserir os espaçadores nós mesmos **antes** de medir
  `captureHeight` e tirar `legacy` do `pagebreak.mode`, para que o html2pdf não mexa mais no DOM depois da
  medição. Alternativa mais simples: não congelar `height`/`windowHeight` — porém essas opções foram postas de
  propósito contra clipping lateral, então exigem teste nos dois eixos.
- **Bônus latente:** o loop do plugin (`html2pdf.js:369`) usa `getBoundingClientRect()` enquanto insere
  espaçadores no mesmo loop, invalidando as coordenadas dos elementos seguintes.

---

## [NOVO-016] Teste intermitente na suíte do F2-UI — 1 falha em 5 execuções, nome não capturado

- **Encontrado em:** 11/08/2026, na verificação do turno da noite (operador de volta).
- **Categoria:** I (testes/CI) — **Severidade sugerida:** P3
- **Onde:** branch `feat/f2-ui-financeiro` @ `ddd13ff`, suíte completa (`vitest run`).
- **O que aconteceu:** a **primeira** execução da suíte, logo após `git checkout` do branch, terminou
  com `1 failed | 918 passed (919)`. As **quatro** execuções seguintes, no mesmo commit e no mesmo
  worktree, deram `919 passed` — inclusive uma com `node_modules/.vite` e `.vitest` apagados.

- **O nome do teste NÃO foi capturado, e isso é falha minha de instrumentação.** O comando daquela
  primeira rodada filtrava só as linhas de total (`grep "Test Files|Tests"`), então o bloco
  "Failed Tests" não entrou na saída. Quando fui buscar o nome, já não reproduzia. Registro sem o
  nome em vez de chutar qual foi.

- **Por que importa mesmo sendo intermitente:** teste que falha 1 em 5 no CI reprova merge por
  sorteio. Pior, ensina a reagir a vermelho com "roda de novo", que é como uma quebra real passa.

- **Hipótese, não conclusão:** as execuções mostram `environment` entre 90 s e 274 s — muito alto
  para 78 arquivos. Isso indica contenção de recurso na máquina (várias sessões de IA rodando
  suíte ao mesmo tempo neste repo), e o candidato mais provável é um `findBy*` estourando timeout
  sob carga, não um defeito de lógica. **Não verifiquei**, então fica como hipótese.

- **Como pegar da próxima vez:** rodar com saída completa em arquivo
  (`vitest run > saida.txt 2>&1`) em vez de filtrar no pipe, e considerar
  `vitest --retry=1` no CI **apenas** se vier acompanhado de relatório de flakes — sem o relatório,
  o retry esconde o problema em vez de medi-lo.

- **Não corrigido** (regra 3): a suíte do F2-UI não é o escopo da verificação da manhã, e mexer em
  teste alheio durante revisão de merge misturaria diffs.
## [NOVO-008] Os itens da OS continuam com preço unitário no mesmo embed que a tela do técnico usa

- **Encontrado em:** 11/08/2026, escrevendo a view do NOVO-006a
- **Categoria:** F — **Severidade sugerida:** P2 · **Status:** ~~registrado, não corrigido~~
  **RESOLVIDO em 10/09/2026**: views irmãs `service_order_parts_tecnico` (sem
  unit_cost/unit_sale/line_total/desconto) e `service_order_services_tecnico` (sem
  unit_price/line_total/desconto); o SELECT do técnico embeda as views e pede
  `products(id, name, sku, image_url, unit)` — sem preço nem custo do produto.
  Relacionamento view→view provado via REST.
- **Descrição:** a view `service_orders_tecnico` tira as colunas de valor **da OS**, mas o detalhe da OS é
  lido com embed dos itens — `service_order_parts(*, products(*))` e `service_order_services(*, services(name))`
  (`src/hooks/use-service-orders.ts:25-35`). As duas tabelas de item têm `unit_price`/`total_price`, e
  `products(*)` traz o preço e o **custo** do produto. Ou seja: fechar a OS pelo lado da tabela-mãe deixa o
  preço de cada peça e de cada serviço passando pelo mesmo `select`, e o total é aritmética de somar.
- **Por que não corrigi junto:** a tarefa era a view de `service_orders`, e ampliar para três views mais os
  embeds correspondentes muda o desenho da consulta do detalhe — que é a tela mais usada do sistema — sem
  possibilidade de validar em banco na mesma janela.
- **Caminho sugerido:** views irmãs `service_order_parts_tecnico` e `service_order_services_tecnico` (mesmas
  colunas menos preço), e o `SO_DETAIL_SELECT` do técnico apontando para elas. Alternativa mais barata e
  menos completa: manter os embeds, mas pedir colunas nomeadas em vez de `*` no caminho do técnico.
- **Consequência prática enquanto não for feito:** a frase "o técnico não vê valores" continua sendo verdade
  só do total para cima. Quem quiser somar, soma.

---

## [NOVO-009] Preço de venda vira 3,6 × 10¹⁸ quando margem + imposto + comissão dão exatamente 100%

- **Encontrado em:** 11/08/2026, escrevendo a cobertura de teste de `price-calculator.ts`
- **Categoria:** A — **Severidade sugerida:** P2 · **Status:** ~~registrado, não corrigido~~
  **RESOLVIDO em 10/09/2026**: `d16da5b` (11/08) tratou o zero exato e o aviso de 99%, mas
  o guard em ponto flutuante continuava furado — `1 - 0,6 - 0,3 - 0,1` dá `+2,78e-17`.
  O divisor agora é montado em pontos percentuais, `(100 - m - i - c) / 100` (subtração
  exata de inteiros), e o guard usa tolerância `<= 1e-9` para entradas com centavos
  (33,33+33,33+33,34). As seis combinações da auditoria devolvem zeros + `error`; 99,99%
  segue calculando com aviso. `PriceCalculator.tsx` não sincroniza preço zero, então nada
  chega ao formulário. `src/lib/price-calculator.ts:79-90`; testes 24/24.
- **Arquivo:linha:** `src/lib/price-calculator.ts:30-39` (o guard), `src/components/PriceCalculator.tsx:53-60`
  (o que faz o número escapar para o formulário)
- **Descrição:** a fórmula é `custo / (1 - margem - imposto - comissão)` e existe um guard para o caso
  impossível: `if (divisor <= 0) return zeros`. O problema é que, em ponto flutuante binário,
  `1 - 0.6 - 0.3 - 0.1` **não dá zero** — dá `2,7755575615628914e-17`, positivo. O guard não pega, a divisão
  acontece, e o preço de venda sai **3,6 × 10¹⁸**.
- **Depende da combinação, e é isso que torna difícil reproduzir pelo relato:**

  | margem + imposto + comissão | divisor calculado | resultado |
  |---|---|---|
  | 60 + 30 + 10 | `+2,78e-17` | **preço 3,6e18** |
  | 70 + 20 + 10 | `+2,78e-17` | **preço 3,6e18** |
  | 33,33 + 33,33 + 33,34 | `+5,55e-17` | **preço 1,8e18** |
  | 50 + 30 + 20 | `0` | zeros (correto) |
  | 40 + 40 + 20 | `-5,55e-17` | zeros (correto) |
  | 80 + 15 + 5 | `-4,16e-17` | zeros (correto) |

- **Por que não é só cosmético:** `PriceCalculator.tsx:53-60` sincroniza o preço calculado para o formulário
  do produto sempre que `breakdown.sale_price > 0`. O aviso de "preço impossível" aparece na tela **e o número
  astronômico já foi gravado no campo**. Quem salvar sem reparar leva o valor para o cadastro.
- **Correção sugerida (uma linha):** comparar com uma tolerância em vez de zero exato —
  `if (divisor <= 1e-9)` — ou calcular o divisor a partir da soma em pontos percentuais inteiros
  (`(100 - margem - imposto - comissão) / 100`), que erra menos por construção.
- **Cobertura:** `src/lib/price-calculator.test.ts` tem o caso marcado com `it.fails` e o comportamento atual
  documentado. Quando a correção entrar, o `it.fails` passa a acusar e obriga a virar `it()`.

---

## [NOVO-024] Deslocamento: 4 técnicos custam o mesmo que 1, e a tarifa por km exibida na OS não é a usada no cálculo

- **Encontrado em:** 11/08/2026, escrevendo a cobertura de teste de `displacement.ts`
- **Categoria:** A — **Severidade sugerida:** P2 · **Status:** ~~registrado, não corrigido~~
  **RESOLVIDO (a, b) em 10/09/2026**; já havia correção na main desde `070d988` (turno noturno
  de 11-12/08, sob o ID `NOVO-016` — colisão do NOVO-025), ajustada nesta passada. **(a)**
  acima da última faixa a hora **extrapola pelo passo da própria tabela** (90/170/250 → 4º
  técnico 330), política PROVISÓRIA em produção desde 12/08 e mantida de propósito — trocá-la
  por piso baixaria orçamentos sem o dono decidir; teto derivado das chaves da tabela, `??`
  no lugar de `||` (faixa em 0 é 0), 0/negativo vira 1 técnico, uma faixa só fica no teto.
  Quanto cobrar por técnico adicional **continua decisão comercial do dono**. **(b)**
  `calculateDisplacement` recebe `rates` opcional; o formulário da OS passa o mesmo
  `travelRatesFromSettings(appSettings)` do cálculo manual e grava em `travel_cost_per_km` o
  `km_rate` que fechou a conta; sem `rates`, lê `app_settings`. 21 testes em
  `displacement.test.ts`. **(c) continua com o dono**: o default `3,5` do formulário e a chave
  órfã `app_settings.travel_cost_per_km` não foram tocados — qual chave de km é a verdadeira.
- **Arquivo:linha:** `src/lib/displacement.ts:59` e `:79-93`; `src/components/ServiceOrderForm.tsx:344,634,695`

**(a) A tarifa por hora despenca fora da faixa 1–3.** A tabela é `{1: 90, 2: 170, 3: 250}` e a busca é
`rates.hourly[technician_count] || rates.hourly[1]`. Com **4 técnicos**, a hora cai para **R$ 90** — o mesmo
que se fosse **um** técnico, e 36% do que custam 3. Com `0` ou negativo, idem. O número de técnicos é campo livre no
formulário da OS, então basta digitar 4. O `||` também engole um eventual `0` legítimo na tabela.
**Sugestão:** usar a maior faixa disponível quando o número passar do teto (`hourly[min(n, 3)]`), ou uma
tarifa por técnico adicional — é decisão comercial, não técnica.

**(b) `calculateDisplacement` ignora as tarifas da empresa.** Ela chama `calculateTravelCost` **sem passar
`rates`**, então usa `DEFAULT_TRAVEL_RATES` — mesmo quando `app_settings` tem valores diferentes. E devolve
`cost_per_km: 1.10` **fixo em código**, que o formulário grava na OS (`ServiceOrderForm.tsx:695`). Hoje o
padrão e a configuração coincidem em 1,10, então ninguém percebe; **no dia em que o dono mudar
`travel_km_rate` na tela de configurações, o botão de calcular deslocamento continuará cobrando 1,10.** O
mesmo formulário já monta `travelRatesFromSettings(appSettings)` para o cálculo manual (`:128-130`) — é passar
o mesmo objeto adiante.

**(c) Duas chaves para a mesma ideia, com valores diferentes, em produção.** `app_settings` tem
`travel_km_rate = 1.10` **e** `travel_cost_per_km = 3.50`. O código só lê a primeira; a segunda não é lida por
ninguém (`grep` em `src/` e `supabase/functions/`) — mas existe também uma **coluna** `travel_cost_per_km` em
`service_orders`, cujo default no formulário é **3,5** (`:344,634`). Ou seja, o campo "custo por km" gravado na
OS pode dizer 3,50 enquanto o total foi calculado a 1,10. **Sugestão:** decidir qual é a chave verdadeira,
apagar a outra e fazer o formulário gravar a mesma tarifa que usou na conta.

---

## [NOVO-017] Importação de CSV: preço com separador de milhar vira centavos, e "Telefone" vazio apaga o celular

- **Encontrado em:** 11/08/2026, escrevendo a cobertura de teste de `import-detector.ts`
- **Categoria:** A — **Severidade sugerida:** P1 (a) / P2 (b) · **Status:** ~~registrado, não
  corrigido~~ **RESOLVIDO** (correção commitada em `e0a7c85`, 11/08; verificação e cobertura
  complementar em 10/09/2026): (a) `parseFloat`/`parseInt` deram lugar a `parseNumeroBR`
  (`src/lib/import-detector.ts:187-218`), que decide o decimal pelo ÚLTIMO separador (pt-BR
  e en-US), trata milhar só-pontos ("1.500" → 1500), remove `R$`, espaço e NBSP, e devolve
  `null` sem dígito; usada nos cinco campos (estoque truncado para inteiro). (b)
  `applyMapping` (`:271`) não deixa valor vazio sobrescrever valor preenchido — `Telefone`
  em branco preserva o celular; preenchido sobre preenchido continua com a última coluna
  vencendo. Testes 36/36. Decisões mantidas: lixo em preço vira 0 (NOVO-import-01) e
  estoque trunca em vez de arredondar.
- **Arquivo:linha:** `src/lib/import-detector.ts:170-178` (a) e `:142-143` + `:194-201` (b);
  entrada pela tela `src/components/ImportWizard.tsx:86-116`

**(a) `1.234,56` é importado como `1.23`.** A conversão é
`parseFloat(str.replace(',', '.'))` — `replace` com string troca **só a primeira ocorrência** e nada remove o
ponto de milhar. `"1.234,56"` vira `"1.234.56"`, e `parseFloat` para no segundo ponto: **1.234**. Vale para
`sale_price`, `cost_price` e `default_price`. O mesmo em `stock_quantity`/`minimum_stock` com `parseInt`:
`"1.500"` unidades entram como **1**.
  - **Por que é P1:** é uma carga em lote. O erro entra em centenas de linhas de uma vez, já gravadas,
    misturadas às certas — e um preço de R$ 1,23 no catálogo não parece "erro de importação", parece cadastro
    errado. Só aparece quando alguém vender por esse valor.
  - **Correção sugerida:** normalizar antes de converter — remover separador de milhar e trocar a vírgula
    decimal (`str.replace(/\./g, '').replace(',', '.')` quando o padrão for pt-BR), decidindo o formato pelo
    último separador encontrado. Precisa cuidar do caso inverso (`1,234.56` em arquivo en-US).

**(b) Duas colunas mapeadas para `phone`, e a segunda sobrescreve a primeira mesmo vazia.** O mapeamento de
clientes tem `'Celular': 'phone'` **e** `'Telefone': 'phone'`. `applyMapping` percorre o mapeamento em ordem e
atribui sempre: se o cadastro tem celular e não tem telefone fixo, o `Telefone` vazio vira `null` e **apaga o
celular já lido**. É justamente o número que serve para WhatsApp.
  - **Correção sugerida:** só sobrescrever quando o novo valor não for nulo/vazio (`mapped[t] ??= valor`), ou
    mapear celular e fixo para campos distintos.

**Cobertura:** `src/lib/import-detector.test.ts` documenta os dois comportamentos com o ID no nome do caso —
como registro do que acontece hoje, não como aprovação. Quando a correção entrar, esses casos falham e obrigam
a atualizar a expectativa junto.

---

## [NOVO-018] Captura rápida da Agenda: quantidade vira horário, e data inexistente vira outro ano

- **Encontrado em:** 11/08/2026, escrevendo a cobertura de teste de `quick-task-parser.ts`
- **Categoria:** A — **Severidade sugerida:** P2 (a) / P3 (b) · **Status:** **CORRIGIDO** em 28/08/2026 (`feat/agenda-retomada`)
- **Arquivo:linha:** `src/lib/quick-task-parser.ts:61-69` (a) e `:47-56` (b)

> **Correção (28/08/2026).** Hora passou a exigir marcador (`h`, `:`, "às"/"as"), então número solto
> continua sendo quantidade e permanece no título; data impossível é recusada conferindo
> `getDate()/getMonth()/getFullYear()` depois de construir o `Date`, e o salto para o ano seguinte é
> validado de novo (29/02 não existe em ano não bissexto). De quebra, minuto acima de 59 deixa de
> virar hora — `14h75` produzia `time: "14:75"`, que estoura como *Invalid Date* no `toISOString()`
> da `AgendaPage`. O bloco `[NOVO-018]` do teste foi invertido: era caracterização do defeito, agora
> fixa o comportamento certo, com 3 casos de borda novos (19 testes verdes).

**(a) "comprar 3 cabos" vira uma tarefa das 03:00 chamada "comprar cabos".** O reconhecimento de hora aceita
qualquer número solto de 0 a 23 (`/\s(?:[àa]s\s+)?(\d{1,2})(?:[:h](\d{2}))?h?\s/`), sem exigir o `h`, os dois
pontos ou o "às". Numa captura rápida, número solto quase sempre é **quantidade**, não horário. O estrago é
duplo: aparece um horário que ninguém pediu **e** some do título o dado que importava. "comprar 10
disjuntores" → 10:00, "comprar disjuntores".
  - **Correção sugerida:** exigir marcador de hora — `h`, `:` ou o prefixo "às"/"as". Número puro só seria
    hora se estivesse no começo do texto (`"14 ligar pro João"` é raro; `"comprar 3 cabos"` não).

**(b) `30/02` vira 02/03 do ano seguinte, sem aviso.** `new Date(2026, 1, 30)` não é inválida — o JavaScript
normaliza para 2 de março. A checagem `Number.isNaN(cand.getTime())` nunca dispara. Como a data normalizada já
passou, a regra do "se passou, é do ano que vem" empurra para **2027**: a tarefa nasce a mais de um ano de
distância. Mesmo caminho para `31/11`.
  - **Correção sugerida:** conferir depois de construir se `getDate()`/`getMonth()` batem com o que foi
    digitado; se não, tratar como "sem data" e deixar o texto no título.

**Cobertura:** `src/lib/quick-task-parser.test.ts` documenta os dois com o ID no nome do bloco, junto de 20
casos do comportamento correto (hoje/amanhã, dia da semana indo para a próxima ocorrência, dd/mm com e sem
ano, hora nas quatro formas, prioridade, limpeza do título).

---

## [NOVO-019] Exportação de CSV: coluna "Marina" repete o nome do barco, aspas mal escapadas e injeção de fórmula

- **Encontrado em:** 11/08/2026, escrevendo a cobertura de teste de `export-utils.ts`
- **Categoria:** A (a, b) / G-segurança (c) — **Severidade sugerida:** P2 (a) / P3 (b) / P2 (c)
- **Status:** ~~registrado, não corrigido~~ **RESOLVIDO (a, b, c) em 09/09/2026** (quick win
  da sessão de destravamento; livro atualizado em 10/09): a coluna Marina lê
  `marinas.name` via `transform`; aspas passam a exigir envelope; célula que começa com
  `=`, `@`, ou `+`/`-` sem ser número recebe apóstrofo (negativo legítimo passa intacto).
  Testes de `export-utils.test.ts` invertidos para o comportamento correto.
- **Arquivo:linha:** `src/lib/export-utils.ts:80` (a), `:20-21` (b), `:16-23` (c)

**(a) No export de embarcações, a coluna "Marina" lê a chave `name`** — que é o nome da **embarcação**. A
planilha sai com o nome do barco repetido em duas colunas e **nenhuma informação de marina**. Provável
copiar-e-colar: as duas entradas são `key: 'name'`. A correção depende de como a consulta traz a marina
(`marinas.name` embedado precisaria de uma chave própria ou de um `transform`).

**(b) Aspas são escapadas mas o campo não é envolvido.** `str.replace(/"/g, '""')` roda sempre, e o envelope
`"…"` só é aplicado quando há `;` ou quebra de linha. Um produto chamado `cabo "flex" 6mm` chega ao Excel como
`cabo ""flex"" 6mm`. **Correção:** envolver sempre que a string contiver aspas, além de `;` e `\n`.

**(c) Injeção de fórmula (CSV injection).** Nenhum campo é neutralizado, então um valor de cadastro que
comece com `=`, `+`, `-` ou `@` é interpretado como **fórmula** ao abrir a planilha. O conteúdo vem do
usuário (nome, notas, endereço) e o arquivo **sai da empresa** — vai para o contador, para o cliente, para
outro sistema. **Correção usual:** prefixar com apóstrofo (`'`) ou envolver em aspas com um caractere neutro
antes do sinal, quando o valor começar com um desses quatro.

**Cobertura:** `src/lib/export-utils.test.ts` — 14 casos, sendo os três acima marcados com o ID.

---

## [NOVO-020] A view do técnico não pode ser ativada como está — dois bloqueios, um deles apaga dado

- **Encontrado em:** 11/08/2026, na revisão pré-merge do `NOVO-006a` (revisores independentes)
- **Categoria:** A — **Severidade sugerida:** **P1 se ativada** · **Status:** ~~registrado, não corrigido~~
  **RESOLVIDO em 10/09/2026, os dois bloqueios:** (a) SELECT PRÓPRIO do técnico com
  colunas nomeadas e SEM `payment_condition_presets` (`SO_SELECT_TECNICO`/
  `SO_DETAIL_SELECT_TECNICO` em use-service-orders.ts) — provado via REST que os
  embeds resolvem (42501, não PGRST200); (b) `payloadParaCargo` retira as colunas de
  valor do Salvar/autosave/criação quando o cargo é técnico (função pura, testada
  com as 12 colunas que este achado viu sendo zeradas). O cast `as typeof OS_TABELA`
  não existe mais: os tipos foram regenerados com as views. `invoicing_status`/
  `payment_status` saíram da view (decisão (b)); o bloqueio de edição usa `status`.
- **Arquivo:linha:** `src/hooks/use-service-orders.ts:34`, `src/components/ServiceOrderForm.tsx:610-660,774,805`

Com `VIEW_TECNICO_DISPONIVEL = false` e a migration não aplicada, **nada disso acontece hoje**. Os dois
bloqueios só disparam ao ligar a chave — e os 5 passos de ativação que eu documentei **não cobrem nenhum dos
dois**. Enquanto não forem resolvidos, a chave não pode ser virada.

**(a) O detalhe da OS falha inteiro para o técnico.** `SO_DETAIL_SELECT` pede
`payment_condition_presets(*)`, e eu removi `payment_condition_preset_id` da view — é coluna de condição de
pagamento. Sem a FK, o PostgREST não consegue inferir o relacionamento e responde **400 PGRST200**, o que
derruba a consulta inteira (não só o embed). `ServiceOrderDetail` cai no ramo de erro e mostra "Erro ao
carregar ordem de serviço" em **100% das OSs** — a tela de trabalho do técnico. É a mesma classe de defeito já
registrada em memória: no PostgREST, um embed impossível não volta vazio, volta erro.

**(b) Pior: salvar a OS como técnico apagaria os campos financeiros.** `ServiceOrderForm` semeia o formulário
com `d.<campo> || <default>` (`:610-660`) e o Salvar envia o formulário **inteiro**
(`const { signed_at, ...formForSave } = form` → `:774` e `:805`). Lendo da view, os campos que ela não traz
chegam como `undefined`, viram `0`/`''`/`3.5` no form, e o UPDATE **grava esses zeros na tabela base**:
`discount_amount`, `tax_amount`, `subcontract_cost_total`, `commission_rate`, `commission_amount`,
`commissioned_user_id`, `payment_conditions`, `payment_condition_preset_id`, `financial_notes`,
`discount_services_pct`, `discount_parts_pct`, `travel_cost_per_km`. O técnico anota o serviço que executou,
clica em Salvar, e o desconto negociado com o cliente vira zero. Silenciosamente.

**Por que o compilador não pega:** o cast `.from(fonte as typeof OS_TABELA)` diz ao TypeScript que a resposta
tem todas as colunas da tabela. Ele foi posto para permitir compilar antes de a view existir, e o efeito
colateral é esconder exatamente esta classe de erro.

**Caminho de correção (não feito):** um `SELECT` próprio para o técnico, sem os embeds que dependem de coluna
removida; e o formulário do técnico precisa parar de reenviar campo que não leu — ou enviando apenas os campos
que ele pode editar, ou usando um formulário reduzido. Enquanto isso não existir, **a view fica aplicada e
sem uso** (inócua) ou a tarefa é revertida.

---

## [NOVO-021] Padrão dos PDFs: edição feita durante o "Salvar" é descartada, e a tela diz que salvou

- **Encontrado em:** 11/08/2026, na revisão pré-merge do MF-AUD-014
- **Categoria:** A — **Severidade sugerida:** P3 · **Status:** ~~registrado, não corrigido~~
  **RESOLVIDO em 09/09/2026** (quick win da sessão de destravamento; livro atualizado em
  10/09): `salvar()` remove de `dirty` só as chaves efetivamente enviadas
  (`SettingsPage.tsx` ~:1841) — marcação feita durante o round-trip continua pendente.
- **Arquivo:linha:** `src/pages/SettingsPage.tsx:1832` (`setDirty(new Set())`) e `:1870-1874` (checkboxes sem `disabled`)

Em `PdfDefaultsSection.salvar()`, o sucesso da mutation limpa o conjunto `dirty` **inteiro** — inclusive tipos
de documento marcados como alterados **depois** que o upsert já tinha partido. Os checkboxes não ficam
desabilitados durante o `isPending` (só o botão fica), então a janela é clicável: o round-trip da rede, que em
4G no celular é de segundos. Resultado: a tela mostra a opção desmarcada, sem indicador de pendência e com
Salvar desabilitado, enquanto o banco tem o valor antigo. Volta no reload.
**Correção sugerida (uma linha):** remover de `dirty` apenas as chaves efetivamente enviadas, ou passar
`disabled={updateSettings.isPending}` aos checkboxes.

---

## [NOVO-022] Toggles de PDF que não fazem o que o rótulo promete (três casos, dois pré-existentes)

- **Encontrado em:** 11/08/2026, na revisão pré-merge (NOVO-006b e T3.8)
- **Categoria:** A — **Severidade sugerida:** P3 · **Status:** ~~registrado, não corrigido~~
  **RESOLVIDO (1, 2, 3) em 10/09/2026**: (1) o diálogo desabilita só os toggles de valor
  com a via de execução marcada (`isFinancialOption` em `src/lib/pdf-visibility.ts`, com
  teste que obriga toda chave de `DEFAULT_PDF_OPTIONS` a estar classificada) — termos,
  assinatura e fotos seguem clicáveis e o gerador os obedece; (2) na fatura,
  `showBankDetails` governa a coluna "Dados Bancários" e `showPaymentInstructions` a coluna
  "Pague via PIX"/comprovante — o card sai se qualquer um estiver ligado; (3) o bloco de
  assinatura do orçamento/OS obedece `showSignature`. Os três têm default `true` no
  gerador, no padrão da empresa e no portal (`public_view_*` = 'true'), então o PDF de quem
  nunca mexeu não muda. **Avisar o dono**: empresa que desligou a assinatura digital do link
  público passa a baixar o PDF do portal sem as linhas de assinatura (mapeamento que já
  existia e agora tem efeito); o texto livre `company.payment_instructions` do portal
  continua fora do PDF (exige campo em `PDFData` + `use-pdf.ts`).

1. **Na via de execução, os outros toggles ficam cinzas mas continuam valendo.** `PDFOptionsDialog.tsx:139`
   desabilita **todos** os demais quando "Via de execução" é marcada — inclusive os que não decidem valor
   nenhum. Mas o gerador continua lendo `showTerms` e `showProductImages` com `semValores = true`: quem quiser
   a folha de campo **sem** os termos não consegue desmarcar, e o bloco imprime assim mesmo.
   **Correção:** desabilitar só os toggles financeiros (o catálogo já sabe quais são).
2. **`showPaymentInstructions` não faz nada** (`pdf-generator.ts:1472`, pré-existente). Marcar e desmarcar não
   muda um byte do PDF; quem apaga o bloco de instruções é `showBankDetails`. O commit da T3.8 deu rótulo em
   inglês e teste de catálogo a um toggle morto.
3. **`showSignature` também não faz nada** (`pdf-generator.ts:1302`, pré-existente): o bloco de assinatura sai
   sempre, mesmo com a opção desligada.

**Consequência comum:** a tela de padrão da empresa (nova) agora **oferece** essas opções ao dono. Configurar
algo que não tem efeito é pior do que não oferecer.

---

## [NOVO-023] O guarda anti-drift do hash de assinatura lê um arquivo só, e vai ficar verde quando o trigger mudar

- **Encontrado em:** 11/08/2026, na revisão pré-merge da cobertura de teste
- **Categoria:** I — **Severidade sugerida:** P3 · **Status:** ~~registrado, não corrigido~~
  **RESOLVIDO em 10/09/2026** — o teste varre todas as migrations que definem
  `detect_so_change_after_signature` com `IS DISTINCT FROM` e usa a mais recente pelo nome do
  arquivo; uma migration nova que acrescente um campo vigiado passa a ser a lida.
- **Arquivo:linha:** `src/lib/document-hash.test.ts:145`

O bloco que cobra paridade entre o hash e o trigger procura a migration **pelo nome** (`f41d70d9`, a de
abril). Se alguém acrescentar um campo ao trigger **numa migration nova** — que é como o trigger seria
alterado — o teste continua lendo o arquivo antigo, extrai os mesmos 14 campos, todos passam, e a suíte fica
verde. O cenário que o teste diz impedir passa direto.
**Correção sugerida:** varrer todas as migrations e usar a definição **mais recente** de
`detect_so_change_after_signature`, como já faz o teste de status da OS com o `CHECK`.
## NOVO-010 — Tool `emitir_nfse_da_os` do agente ainda não existe

- **Origem:** [F-NFSE-01] sub-tarefa 5, declarada FORA DE ESCOPO na própria tarefa.
- **Situação:** a NFS-e já pode ser emitida a partir de uma OS pela edge function
  (`document_type: "nfse"` + `service_order_id`), mas o agente de IA não tem tool para isso.
  Hoje ele sabe emitir NF-e (`emitir_nfe_da_os`) e, quando a OS tem mão de obra, avisa que
  "a NFS-e ainda não está disponível" — frase que passa a ser falsa.
- **Por que importa:** o aviso desatualizado é pior que a ausência da tool; ele afirma ao
  dono que uma capacidade não existe quando ela existe.
- **Sugestão:** tool espelhando `emitir_nfe_da_os`, com o mesmo gate de risco (sim + PIN),
  e atualizar a frase do resumo da NF-e.

## NOVO-011 — Serviços sem cadastro fiscal (243 de 243)

- **Origem:** [F-NFSE-01], medido em 10/08/2026.
- **Situação:** os 243 serviços ativos têm `national_tax_code`, `cnae` e `iss_rate` NULOS, e
  `company_fiscal_settings.nfse_total_tax_rate_sn` está vazio. A infraestrutura de emissão
  está pronta e não há um único serviço emitível.
- **Por que importa:** o prazo da NFS-e é 01/09/2026, e nenhum desses valores pode ser
  inferido por software — código de tributação errado declara à prefeitura um serviço que
  não foi prestado, e o percentual do Simples só a contabilidade sabe.
- **Sugestão:** levantar com a contabilidade o código nacional + CNAE + alíquota dos
  serviços mais faturados e o percentual da faixa do Simples, antes de qualquer teste de
  emissão. Não é trabalho de código.

## NOVO-012 — "MÃO DE OBRA" de R$ 12.000 classificada como `logistica`

- **Origem:** [F-NFSE-02], levantamento de 10/08/2026.
- **Situação:** o serviço "MÃO DE OBRA" (R$ 12.000, terceira maior linha de faturamento de serviço nos
  últimos 12 meses) está com `service_verb = 'logistica'` e `service_system = 'nenhum'`.
- **Por que importa:** o backfill fiscal proposto usa `service_verb` como chave. Se a classificação
  estiver errada, o código de tributação sai errado junto — e são R$ 12 mil declarados à prefeitura
  como outra atividade. Ninguém confere código de tributação depois da nota autorizada.
- **Sugestão:** conferir a classificação deste serviço (e a `classification_confidence` do catálogo)
  ANTES de aplicar qualquer backfill por verbo. Não corrigi: classificação é decisão de quem conhece
  o serviço prestado.

## NOVO-013 — 34 linhas de serviço em OS sem `service_id`

- **Origem:** [F-NFSE-02], últimos 12 meses.
- **Situação:** de 122 linhas de serviço em OS, 34 são digitadas à mão e não apontam para o catálogo.
- **Por que importa:** nenhum backfill de cadastro fiscal as alcança. Na emissão de NFS-e elas vão
  exigir preenchimento manual de código/CNAE/ISS toda vez, ou impedir a emissão.
- **Sugestão:** avaliar se viram serviço de catálogo ou se a tela de emissão precisa de um caminho
  para serviço avulso com código informado na hora.

## NOVO-014 — `services.iss_withheld` não consegue herdar do verbo

- **Origem:** [F-NFSE-03], implementação do resolvedor fiscal, 11/08/2026.
- **Situação:** a coluna é `boolean not null default false`. Como toda linha já tem `false`
  gravado, um `coalesce(s.iss_withheld, f.default_iss_withheld)` nunca alcançaria o verbo — a
  herança existiria no código e não valeria nada.
- **Por que importa:** retenção de ISS na fonte muda quem recolhe o imposto. Herdar errado
  declara retenção que não houve (ou omite a que houve), e é o tomador que responde.
- **O que travou a decisão:** distinguir "explicitamente sem retenção" de "nunca preenchido"
  exige dizer o que significam os `false` que já existem no catálogo. Isso é decisão de
  retenção tributária, não de schema.
- **O que fiz:** deixei `iss_withheld` FORA da herança — vale o valor do serviço, exatamente
  como hoje. Os outros quatro campos herdam normalmente. Está documentado na migration, no
  espelho TS e coberto por teste de paridade nos dois lados.
- **RESPONDIDO pelo gestor em 11/08/2026 — RESOLVIDO.** Nenhum `false` atual foi decisão: o
  cadastro fiscal nunca foi preenchido (em 10/08 os 243 serviços ativos tinham
  `national_tax_code`, `cnae` e `iss_rate` todos nulos), e o `false` veio do DEFAULT da coluna.
  Aplicado na mesma migration, que ainda não tinha ido para produção:
  - `services.iss_withheld` virou **nullable**, sem default;
  - os `false` existentes viraram **NULL** — mas só nas linhas que continuam sem nenhum campo
    fiscal preenchido, para o caso de alguém já ter marcado retenção de propósito;
  - a resolução passou a ser **`COALESCE(serviço, verbo, false)`**, nos dois lados;
  - `service_fiscal_verbs.default_iss_withheld` virou **`not null default false`**: o verbo é o
    piso da herança e precisa sempre responder algo, senão o `false` final seria alcançado sem
    ninguém ter decidido — o mesmo buraco, um nível acima.
  - Quatro testes de paridade travam o comportamento, inclusive a **ordem** das instruções na
    migration (soltar o NOT NULL antes do UPDATE) e a salvaguarda do UPDATE.

---

## [NOVO-025] Colisão de ID: o turno noturno usou NOVO-016 para o deslocamento

- **Encontrado em:** 12/08/2026, integrando `session/noturno-20260811`.
- **Situação:** o turno de 11→12/08 usou **NOVO-016** para o defeito do deslocamento, porque
  era o ID vigente na ordem de serviço que recebeu. Enquanto ele trabalhava, a `main` foi
  renumerada: hoje **NOVO-016 é o teste intermitente do F2-UI** e o deslocamento é
  **NOVO-024**. O commit `070d988` e o livro `audit/relatorio-noturno-20260811.md` ficaram
  com a referência antiga, e ambos já estão na main.
- **Por que importa:** é exatamente o que a regra 2 do CLAUDE.md existe para evitar — daqui
  a meses, procurar "o que foi feito no NOVO-016" devolve duas coisas diferentes.
- **NÃO corrigido de propósito:** reescrever mensagem de commit já publicado exige
  `--force`, que é proibido aqui; e editar o livro do turno apagaria o registro de como as
  coisas de fato aconteceram. **A correção certa é esta anotação**, que liga os dois IDs.
- **Equivalência para quem for procurar:** `NOVO-016` no branch `session/noturno-20260811` e
  no commit `070d988` **=** `NOVO-024` na main.

---

# Tarefas abertas pelas decisões do dono (12/08/2026)

As quatro decisões do livro noturno foram respondidas. **Nenhuma foi implementada hoje** —
cada uma vira tarefa própria, por ordem do dono.

## [TAREFA] NOVO-import-01 — célula não numérica NUNCA vira preço 0
- **Decisão:** importar como `null` e emitir **relatório de conferência com o número da
  linha**; a importação segue nas linhas válidas.
- **Por que:** `0` é um preço que parece válido — entra no campo, salva no produto e sai numa
  proposta. Hoje `"sob consulta"` vira `0` calado (`import-detector.ts`, `transformValue`).
- **Escopo estimado:** ~meio dia. Mexe em `transformValue` (retornar `null`), no contrato de
  `applyMapping` e no passo de conferência do `ImportWizard`, que já existe.
- **Cuidado:** o campo é `not null` no banco? Conferir antes — pode exigir decisão adicional
  sobre gravar `null` ou segurar a linha.

## [TAREFA] Extrair `MULTIPLICADOR_SUSPEITO` com comentário
- **Decisão:** manter **20×**, como **aviso e nunca bloqueio**.
- **Situação:** já está extraído como constante exportada em `price-calculator.ts`, com o
  comentário explicando o porquê. **Esta tarefa está cumprida pelo commit `d16da5b`** — fica
  registrada só para fechar o ciclo da decisão.

## Decisões que confirmaram o comportamento atual (nada a fazer)
- **`"1.500"` = mil e quinhentos.** Formato brasileiro, caso comum. Já é o comportamento
  desde `e0a7c85`, e há teste travando.
- **4º técnico = R$ 330** por extrapolação linear do passo configurado. Já é o comportamento
  desde `070d988`, com teste. Tabela explícita (`travel_hourly_4..6`) só se doer na prática.

---

## [TAREFA AGENDADA] Reconstrução do histórico de migrations via `db pull` — DEPOIS de 01/09

- **Origem:** decisão do dono em 12/08/2026, ao escolher o caminho A para a migration da NFS-e.
- **Por que existe:** `supabase db push` está inutilizável neste projeto (ver MF-AUD-058
  corrigido e a regra 1 do CLAUDE.md). Hoje se contorna aplicando por
  `db query --linked -f` + registro manual da versão. Contorno funciona, mas **o repositório
  não reconstrói a produção** — e entre as 159 versões sem arquivo há uma correção de
  segurança de RLS que existe **apenas no banco** (MF-AUD-021).
- **Escopo:** `supabase db pull` para gerar os arquivos faltantes, conferência do que ele
  produz contra o schema real, e decisão sobre as 114 versões não registradas.
- **NÃO É CAMINHO CRÍTICO, e a ordem importa:** a NFS-e tem prazo regulatório de 01/09 e
  depende de contabilidade e prefeitura, que são latência de terceiros. A limpeza do
  histórico não tem prazo externo e não pode roubar a janela da NFS-e.
- **Exige janela própria e revisão:** mexe em 159 registros de produção, várias horas, e uma
  hipótese errada aqui é pior que a deriva atual — que ao menos é conhecida e documentada.
- **O que NÃO fazer:** `supabase migration repair --status reverted`, que o próprio CLI
  sugere. Marcaria como revertidas 154 migrations que de fato rodaram — escrever no histórico
  que algo não aconteceu, quando aconteceu.

---

## Varredura noturna da frente Levantamento — 15/08 → 16/08

Registrados conforme a regra 3 (não corrigidos) e numerados conforme a regra 8
(`NOVO-lev-NN`). O código desta frente é recente e pouco exercitado em campo;
esta varredura lê o que foi escrito nos últimos dias procurando o que só
apareceria em uso.

### [NOVO-lev-01] A folha imprime as perguntas embaralhadas entre sistemas

- **Onde:** `src/lib/survey-sheet.ts`, `buildSurveySheetHtml`.
- **O quê:** `compose_survey_for_order` passou a devolver o campo `eixo` — de qual
  sistema ou verbo cada pergunta veio — e o comentário da função SQL diz, com todas
  as letras, que "a folha agrupa por isto". **A folha não agrupa.** Ela separa apenas
  por `price_impact` (o que muda o preço × o resto), então numa visita de avaliação
  com seis sistemas as perguntas saem intercaladas: elétrico, gás, instalação,
  logística, elétrico de novo.
- **Por que importa:** em campo se avalia um sistema de cada vez. Quem está no paiol
  olhando o banco de baterias não quer, entre duas perguntas de elétrico, uma sobre o
  cilindro de gás que está do outro lado do veículo. O documentado e o construído
  divergem, e quem confiar no comentário do SQL vai supor um agrupamento que não existe.
- **Consertar seria:** agrupar por `eixo` dentro de cada faixa de impacto, com
  subtítulo por sistema. O dado já chega na folha; falta só usá-lo.
- ~~**Não corrigido:** fora do escopo da tarefa em que foi encontrado.~~ **RESOLVIDO em
  10/09/2026**: `buildSurveySheetHtml` agrupa por `eixo` dentro de cada faixa de impacto, na
  ordem em que os sistemas aparecem, com subtítulo legível (`SYSTEM_LABEL`/`VERB_LABEL` de
  `use-step-blocks.ts`, que ganhou `projeto`); pergunta sem eixo vai para "Geral". Com um
  sistema só (ou nenhum) não há subtítulo — a folha de serviço simples continua idêntica.
  5 casos novos em `survey-sheet.test.ts` (28 verdes).

### [NOVO-lev-02] A folha em branco mente sobre o motivo

- **Onde:** `src/lib/survey-sheet.ts` (`fetchSurveySheetData`) e
  `src/components/service-orders/SurveyPanel.tsx` (`imprimirFolha`).
- **O quê:** nenhuma das cinco chamadas de `fetchSurveySheetData` verifica `.error`.
  Quando uma RPC falha, o Supabase devolve `data: null`, que vira `[]`, e a tela
  responde: *"Este serviço ainda não tem perguntas de levantamento aprovadas."*
- **Por que importa:** a mensagem é FALSA em todos os casos de erro — permissão
  negada, rede caída, função derrubada por uma migration. Manda quem está de saída
  para a tela de aprovação de perguntas, onde não há nada errado, enquanto o defeito
  real fica invisível. É a mesma classe que derrubou o PDF do sistema inteiro em
  05/08 e custou dois dias: erro engolido que vira mensagem errada.
- **Consertar seria:** propagar o erro de cada RPC e distinguir na tela "não há
  perguntas" de "não deu para buscar as perguntas: <causa>".
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: as seis consultas de
  `fetchSurveySheetData` passam por uma checagem de `.error`, e a primeira falha derruba a
  chamada com a causa real ("Não deu para buscar as perguntas do levantamento: <mensagem>").
  O `SurveyPanel` já exibia `e.message` no `toast.error`, então a tela passa a distinguir
  "não há perguntas aprovadas" de "não deu para buscar".

### [NOVO-lev-03] Uma consulta ficou fora do `Promise.all`

- **Onde:** `src/lib/survey-sheet.ts`, `fetchSurveySheetData`.
- **O quê:** a busca do nome do serviço (`service_order_services`) roda depois do
  `Promise.all`, serializada, quando poderia ir junto das outras cinco.
- **Por que importa:** pouco — é uma viagem a mais numa ação que já leva algumas
  centenas de milissegundos. Registrado por completude, não por urgência.
- ~~**Não corrigido:** regra 3, e não vale a mexida sozinho.~~ **RESOLVIDO em 10/09/2026**,
  na mesma mexida do lev-02: a consulta de `service_order_services` entrou no `Promise.all`
  como sexto item.

### [NOVO-lev-04] Resposta pulada continua alimentando o dimensionamento

- **Onde:** `survey_cable_sizing` (migration `20260815110000`), nas seis leituras
  por papel (`corrente`, `comprimento`, `tensao`, `criticidade`, `casa_maquinas`,
  `feixe`).
- **O quê:** o filtro é `(a.numeric_value is not null or a.answer_value is not null)`.
  **Não há `and a.skipped_reason is null`.** Uma resposta marcada como "não consegui
  verificar" entra no cálculo se tiver qualquer valor gravado.
- **Como acontece na prática:** o técnico responde a corrente ("250"), depois volta
  e marca "não consegui ver" — porque descobriu que leu o valor errado. O upsert
  grava `skipped_reason`, mas **não apaga `numeric_value`**, porque o campo não vai
  no payload e o `ON CONFLICT DO UPDATE` só toca no que foi enviado. O 250 fica lá,
  e o dimensionamento continua calculando com um número que quem mediu retirou.
- **Por que importa:** este é o cálculo que decide bitola de cabo. Uma leitura
  retirada de propósito voltando pela porta dos fundos é pior que leitura nenhuma —
  a função inclusive responde `pronto: true`, dizendo que sabe o que não sabe.
- **A assimetria denuncia:** `survey_suggested_materials` FILTRA `skipped_reason is
  null` (linha 38 da migration `20260808120000`). As duas funções leem a mesma
  tabela com regras diferentes; a do material está certa.
- **Consertar seria:** somar `and a.skipped_reason is null` às seis leituras, e
  limpar `numeric_value`/`answer_unit` quando a resposta vira pulada.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em duas partes:** a
  `survey_cable_sizing` de produção ganhou `and a.skipped_reason is null` nas
  seis leituras (frente de 18–19/08, conferido na definição viva em
  09/09/2026); e em 09/09/2026 o upsert do hook (`use-service-survey.ts`)
  passou a gravar `numeric_value`/`answer_unit` SEMPRE — pular ou corrigir sem
  número novo LIMPA o campo (mesma correção do lev-24). Era **o mais grave
  desta varredura**.

### [NOVO-lev-05] Corrigir uma resposta pode sobrescrever OUTRA pergunta

- **Onde:** `src/components/service-orders/SurveyPanel.tsx` (`gravar`), com
  `onConflict: 'survey_id,seq'` em `use-service-survey.ts:276`.
- **O quê:** a resposta é gravada com `seq: idx + 1` — a POSIÇÃO na lista — e o
  upsert casa por `(survey_id, seq)`. A posição não é identidade: ela depende de
  quais perguntas estavam ativas no momento em que a lista foi montada.
- **Como acontece na prática:** um levantamento é aberto e respondido até a 9ª
  pergunta. Uma pergunta nova de impacto ALTO é aprovada — e ela entra em terceiro
  lugar, porque a ordem é por impacto no preço. O levantamento é reaberto para
  completar; agora a 3ª posição é outra pergunta, e responder ali **sobrescreve a
  resposta que estava no seq 3**. A original some sem aviso.
- **Por que isso é plausível aqui, e não teórico:** há 18 perguntas aguardando
  aprovação neste momento, e várias são de impacto alto — exatamente as que entram
  no começo da lista. Aprovar perguntas enquanto há levantamento aberto é o curso
  normal desta frente.
- **Consertar seria:** casar por `(survey_id, template_id)` — que é a identidade
  real — mantendo `seq` apenas como ordem de exibição. Exige índice único novo e
  cuidado com as respostas de `template_id` nulo (as lançadas pela folha antiga).
- **Não corrigido:** regra 3, e a correção mexe em chave de tabela com dados.

### [NOVO-lev-06] Material lançado pelo levantamento não mexe no total da OS

- **Onde:** `apply_survey_materials` (migration `20260806100000`), chamada por
  `src/hooks/use-survey-material-rules.ts` (`useApplySurveyMaterials`) e
  `src/components/service-orders/SuggestedMaterialsPanel.tsx`. Mesmo defeito em
  `src/components/service-orders/RelatedMaterialsPanel.tsx` (`useAddRelated`).
- **O quê:** as duas rotas inserem em `service_order_parts` e **ninguém recalcula
  o total da ordem**. Conferido no banco: os únicos gatilhos da tabela são
  `parts_reservation` (reserva de estoque), `trg_warranty_parts` (validade de
  garantia) e `update_service_order_parts_updated_at`. Nenhum chama
  `recalc_so_totals`. E nenhuma das duas rotas chama `recalcTotals` do frontend.
- **Qual é o caminho certo, para comparar:** `use-service-order-parts.ts:93` —
  toda edição de peça chama `recalcTotals(service_order_id)` logo depois de
  gravar, dentro de um `try/catch` que **desfaz a alteração** se o recálculo
  falhar. `ServiceOrderForm` faz o mesmo. Quem entrou por este caminho novo
  não herdou nada disso.
- **Por que importa:** a peça aparece na lista e o orçamento continua com o valor
  de antes. Não há erro, não há aviso. O número volta ao lugar sozinho na próxima
  vez que alguém editar qualquer linha ou salvar o formulário — de modo que o
  total "muda sozinho" depois, sem ninguém ter mexido em preço. É a mesma classe
  de defeito de `MF-AUD-009` (o agente alterava a OS por uma rota sem cascata) e
  reaparece aqui por uma rota nova.
- **Consertar seria:** chamar `recalcTotals` no `mutationFn` das duas rotas, com o
  mesmo padrão de reversão do `use-service-order-parts`. Ou — melhor, porque fecha
  a classe inteira — um gatilho `after insert or update or delete` em
  `service_order_parts` chamando `recalc_so_totals`; mas isso é decisão de
  arquitetura, porque a aritmética de hoje vive no frontend
  (`receivable-redistribution.ts`) e é ela que checa o piso do que o cliente já
  pagou.
- **Não corrigido:** regra 3, e a correção certa é a decisão acima.

### [NOVO-lev-07] A tela não atualiza porque a invalidação usa chaves que não existem

- **Onde:** `src/hooks/use-survey-material-rules.ts:85-87` e
  `src/components/service-orders/RelatedMaterialsPanel.tsx:68-70`.
- **O quê:** as duas invalidam `['service-order-parts', id]` e `['service-order', id]`.
  As chaves reais do repositório são **`['so-parts', id]`** (`use-service-orders.ts:307`)
  e **`['service-orders', id]`** (`use-service-orders.ts:52`) — plural em uma,
  nome diferente na outra. `invalidateQueries` com chave inexistente não é erro:
  não casa com nada e devolve sucesso.
- **Por que importa:** somado ao `NOVO-lev-06`, o clique em "Lançar" produz um
  toast de sucesso e **nada visível muda** — nem a lista de peças, nem o total.
  Quem confere lê aquilo como "não funcionou" e clica de novo; aí a trava de
  duplicata responde *"Nada novo a lançar — esses materiais já estavam no
  orçamento"*, que contradiz a tela que ele está vendo. Os itens só aparecem
  depois de recarregar a página.
- **Consertar seria:** trocar pelas duas chaves reais. É uma linha em cada arquivo.
- ~~**Não corrigido:** regra 3 — mas é o achado de menor custo de correção desta
  varredura, e o de sintoma mais visível.~~ **RESOLVIDO em 09/09/2026** (quick win da
  sessão de destravamento; livro atualizado em 10/09): `use-survey-material-rules.ts:87-88`
  e `RelatedMaterialsPanel.tsx:71-72` invalidam `['so-parts', id]` e `['service-orders', id]`
  — as chaves reais.

### [NOVO-lev-08] "Já estavam no orçamento" também é dito quando nada foi lançado por falta de número

- **Onde:** `apply_survey_materials` (migration `20260806100000`), o `case` da
  mensagem de retorno.
- **O quê:** o `insert ... select` descarta a linha por três motivos diferentes —
  `quantity is null`, `quantity <= 0` e produto já lançado neste orçamento — e
  todos caem no mesmo `v_criadas = 0`, que responde *"Nada novo a lançar — esses
  materiais já estavam no orçamento."*
- **Como acontece na prática:** a sugestão vem marcada com o alerta *"a resposta
  não tem número — confira a quantidade"* (a própria função já avisa disso), quem
  confere marca a linha assim mesmo e manda lançar. A quantidade é nula, a linha é
  descartada, e a resposta afirma que o material já estava lá — quando não está e
  não vai estar.
- **Por que importa:** a mensagem manda parar de procurar. Quem a lê não volta
  para corrigir a resposta do levantamento, que é exatamente o que precisaria
  fazer. O `SuggestedMaterialsPanel` já desmarca sozinho a linha com alerta, o que
  reduz a frequência — não elimina, porque marcar de volta é um clique.
- **Consertar seria:** contar os descartados por motivo (`count(*) filter (where
  m.quantity is null)`, etc.) e dizer qual foi. A função já tem a lista em mãos.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026** (migration
  `20260910150000_apply_survey_materials_motivo_do_descarte`, aplicada): a função conta o
  descarte por motivo antes de inserir (sem número / quantidade inválida / já lançada) e
  responde qual foi — "Nada foi lançado: 1 sem número na resposta — corrija a resposta do
  levantamento e lance de novo" — além de devolver os três contadores em `descartadas`.
  Provado em produção dentro de transação com rollback nos ramos "sem seleção" e "sem
  número"; o ramo "já estava(m)" não é exercitável hoje (nenhum levantamento tem sugestão
  com quantidade > 0) e ficou coberto por leitura. A unidade de duplicata (ordem × linha)
  continua em aberto no lev-09.

### [NOVO-lev-09] A trava de duplicata não enxerga o que a própria instrução está inserindo

- **Onde:** `apply_survey_materials`, o `not exists (...) x.source = 'survey'`.
- **O quê:** a subconsulta anti-duplicata lê `service_order_parts` no instantâneo
  do início da instrução. Duas regras selecionadas na mesma chamada apontando para
  o **mesmo produto** passam as duas, porque nenhuma vê a linha que a outra está
  criando. Aplicadas em dois cliques, a segunda é barrada.
- **Por que é plausível aqui:** o cabo é o caso central desta frente, e o desenho
  natural é uma regra por trecho (banco→inversor, inversor→quadro), ambas
  apontando para o mesmo produto de cabo. Nesse desenho, o resultado depende de o
  usuário ter marcado as duas juntas ou uma de cada vez.
- **Efeito colateral do mesmo `not exists`, na direção oposta:** ele olha a ordem
  INTEIRA, sem considerar `service_order_service_id`. Dois serviços na mesma ordem
  que precisem do mesmo produto — dois bancos de bateria, dois inversores — só
  recebem material no primeiro, e o segundo fica silenciosamente sem.
- **Consertar seria:** trocar por `on conflict` sobre um índice único real, ou
  agregar por produto antes de inserir (`sum(quantity) group by product_id`), o
  que também resolveria o caso dos dois trechos de cabo virando uma linha só.
  Decidir se a unidade de duplicata é a ordem ou a linha de serviço é escolha de
  negócio.
- **Não corrigido:** regra 3.

### [NOVO-lev-10] O planejador de quebra ignora as margens — e o card ainda parte ao meio

- **Onde:** `src/lib/pdf-generator.ts:399-404` (a medição) e `src/lib/pdf-pagination.ts`
  (`planPageBreaks`).
- **O quê:** cada bloco é medido por `el.getBoundingClientRect().height`, que
  **não inclui margens**. O CSS do documento dá margem a quase todo bloco de topo:
  `.card { margin-bottom: 20px }` (`pdf-generator.ts:750`), `table { margin-bottom:
  16px }` (:766) e `.grid { margin-bottom: 20px }` (:792). A conta de "quanto já
  usei desta folha" fica menor que a realidade, e cresce a cada bloco.
- **Provado com os números reais do arquivo:** cinco cards de 200 px com os 20 px
  de margem do CSS. O planejador soma 1000 px, vê que cabe em 1032 e **não planeja
  quebra nenhuma**. As posições reais são `[0,200] [220,420] [440,640] [660,860]
  [880,1080]` — o quinto card termina em **1080**, 48 px além da folha, e o
  html2pdf o corta. É exatamente o defeito que este módulo existe para impedir
  (o card "Informações para Pagamento" partido ao meio), ainda alcançável.
- **Por que não aparece sempre:** o erro só morde quando a soma sem margens fica
  logo abaixo do limite e a soma com margens passa. Quanto mais blocos na folha,
  maior a chance — documento longo é justamente o que tem muitos.
- **Consertar seria:** medir a ocupação real. O jeito robusto não é somar
  `height + marginTop + marginBottom` (que erra no colapso de margens), e sim
  derivar a altura de cada bloco da diferença entre os topos dos irmãos
  consecutivos — que já inclui a margem efetiva —, usando o fim do container para
  o último.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: `alturasOcupadas()`
  (`src/lib/pdf-pagination.ts`) deriva a altura de cada bloco da distância ao topo do
  irmão seguinte (último: até o fim do container), com o colapso de margens já resolvido
  pelo navegador, e `generatePDFBlob` passa essas alturas a `planPageBreaks`. Teste com o
  caso dos cinco cards (`[220,220,220,220,200]` → quebra em `[4]`) e contraprova da
  medição antiga (o 5º terminava em 1080 > 1032). Viés residual conservador: bloco cuja
  caixa cabe mas cuja margem estoura desce inteiro (branco no pé, nunca corte). Falta a
  conferência visual em navegador com uma OS longa.

### [NOVO-lev-11] Bloco mais alto que a folha zera a conta pelo lugar errado

- **Onde:** `src/lib/pdf-pagination.ts:101-104`.
- **O quê:** `if (altura > alturaUtil) { usado = altura % alturaUtil; continue; }`.
  A sobra é calculada como se o bloco alto começasse no topo de uma folha. Ele
  quase nunca começa: vem depois do cabeçalho, dos dados do cliente, do resumo.
  O certo é `(usado + altura) % alturaUtil`.
- **Provado:** blocos de 200, 3000, 250 e 300 px, folha de 1032. Sobra real depois
  do bloco de 3000 px = `(200+3000) % 1032` = **104 px**; o planejador calcula
  `3000 % 1032` = **936 px**. Com 936 "usados", o bloco de 250 px não caberia e o
  planejador **manda quebrar a página** — quando na realidade sobravam 928 px
  livres. Resultado: uma folha quase inteira em branco no meio do documento.
- **A direção contrária também existe:** com outros números o planejador acha que
  cabe quando não cabe, e aí o bloco é fatiado — o mesmo estrago do `NOVO-lev-10`.
- **O bloco alto é o caso comum, não o excepcional:** a tabela de itens de uma OS
  com muitas linhas passa de 1032 px sozinha, e nunca é o primeiro filho.
- **O teste existente passa porque evita o caso quebrado:**
  `pdf-pagination.test.ts:41` põe o bloco alto **como primeiro bloco** — onde
  `usado` é 0 e as duas fórmulas coincidem. Dá confiança falsa.
- **Consertar seria:** uma linha (`usado = (usado + altura) % alturaUtil`) mais um
  caso de teste com o bloco alto em segundo lugar.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: a linha corrigida
  e o caso de teste "bloco alto em SEGUNDO lugar" adicionado em
  `pdf-pagination.test.ts` (500 · H+200 · 400 → quebra em [2]; a conta antiga
  não quebrava e o bloco de 400 px atravessava o corte).

### [NOVO-lev-12] `indivisivel` é medido, documentado — e nunca usado

- **Onde:** `src/lib/pdf-pagination.ts:72-80` (o tipo) e `:96` (o destructuring);
  `src/lib/pdf-generator.ts:403` (quem calcula).
- **O quê:** o chamador varre cada bloco com `el.classList.contains('card') ||
  !!el.querySelector('table')` para marcar o que não pode partir, e
  `planPageBreaks` desestrutura `indivisivel` e **não o lê em lugar nenhum**.
  Bloco indivisível e bloco comum seguem exatamente o mesmo caminho.
- **Por que importa:** não produz saída errada hoje — o comentário do código
  (`:111-113`) já explica que os dois descem inteiros de propósito. O problema é o
  contrário: o campo promete um comportamento no tipo e nos testes
  (`pdf-pagination.test.ts:28` passa `indivisivel: true` como se importasse), e
  quem for mexer vai supor que a distinção existe. Também custa um
  `querySelector('table')` por bloco em toda geração.
- **Consertar seria:** ou remover o campo, ou usá-lo — por exemplo, permitindo que
  um bloco DIVISÍVEL longo (texto corrido de termos) parta em vez de descer
  inteiro e deixar meia folha vazia.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO (pela remoção) em 10/09/2026**: o
  gerador parou de medir `indivisivel` (o `querySelector` por bloco saiu) e
  `planPageBreaks` parou de desestruturá-lo — só a altura decide, como o
  comentário já dizia. O campo segue opcional no tipo `Bloco` por
  compatibilidade com os testes existentes, sem efeito. Deixar bloco divisível
  partir é decisão de desenho que continua em aberto.

### [NOVO-lev-13] `scopeCss` divide seletores por vírgula sem olhar parênteses

- **Onde:** `src/lib/css-scope.ts:34` (`seletores.split(',')`).
- **O quê:** a vírgula é tratada sempre como separador de seletores. Dentro de
  `:is()`, `:not()`, `:where()` ou de um `[attr="a,b"]` ela não é.
  `:is(h1, h2) { … }` sai como **`.pdf :is(h1, .pdf h2)`** — verificado rodando a
  função. O escopo entra dentro dos argumentos e o seletor passa a significar
  outra coisa.
- **Estado hoje:** **latente.** O CSS de `pageWrapper` não usa nenhum desses —
  conferi os 29 blocos de regra. Nada quebrado em produção agora.
- **Por que registrar mesmo assim:** este CSS é editado à mão sempre que o
  documento muda, e `:not()` é a primeira coisa que alguém escreve ao ajustar
  espaçamento de tabela ("todas as linhas menos a última"). O erro é silencioso:
  não lança, não avisa, só deixa de aplicar.
- **Conferido e SEM defeito, para não voltar a investigar:** o `@import` do Google
  Fonts, que tem `;` dentro da URL (`wght@400;500;600…`), atravessa a função
  intacto — o laço fatia em pedaços contíguos e reconcatena sem perda. E
  comentário com chave fora da posição 0 produz texto embaralhado que o
  navegador reinterpreta corretamente, porque o `.pdf` inserido cai sempre antes
  do `/*` ou dentro do comentário. Os dois foram testados.
- **Consertar seria:** dividir contando profundidade de parênteses e colchetes.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: `scopeCss` divide a lista de
  seletores só nas vírgulas de nível zero — profundidade de parênteses e colchetes contada,
  conteúdo entre aspas ignorado, `\` escapando o caractere seguinte
  (`src/lib/css-scope.ts`, `separarSeletores`). `:is(h1, h2)` sai como `.pdf-root :is(h1, h2)`;
  `:not(...)` com lista, `[title="a,b"]` e aninhamento cobertos em `css-scope.test.ts` (18
  verdes). `@import` com `;` na URL e comentários continuam atravessando intactos.

### [NOVO-lev-14] O portal público monta o PDF por conta própria — e é o documento que o CLIENTE baixa

- **Onde:** `src/pages/PublicServiceOrderView.tsx:211` (`buildPdfData`), contra
  `src/hooks/use-pdf.ts:58` (`carregarPDFData`).
- **O quê:** a unificação de 05/08 juntou `usePDFData` e `fetchPDFData` numa
  montagem só. Ficou de fora uma **terceira cópia**, escrita à mão, no portal
  público — que não chama nenhuma das duas e busca tudo de novo com o cliente do
  token (`sb`, `:89-118`).
- **O teste que deveria pegar isso nomeia justamente o portal:**
  `use-pdf-unico.test.ts:8` diz *"usePDFData (tela) e fetchPDFData (lote, anexo de
  WhatsApp, **portal público**)"* — e o teste só faz grep dentro de `use-pdf.ts`.
  Mesmo padrão de confiança falsa do `NOVO-lev-11`.
- **O que diverge, conferido campo a campo:**
  - `documentType` é **`'service_order'` fixo** (`:214`). **Hoje há 31 orçamentos
    em `draft` com link público** — conferido no banco. Todos os 31 são baixados
    pelo cliente com o cabeçalho **"Ordem de Serviço"** em vez de "Orçamento"
    (`pdf-generator.ts:1052`), com a seção chamada "Relato do Problema" em vez de
    "Objetivo do Projeto / Diagnóstico" (`:1185`) e o bloco de assinatura dizendo
    "Aceite do Serviço Realizado" em vez de "Aprovação do Orçamento" (`:1322`).
  - **A validade some.** `getValidityText()` só sai quando `isQuote`
    (`pdf-generator.ts:1276`), e `buildPdfData` nem passa `quote_validity_days`.
    Os **31 de 31** têm validade preenchida no banco. O cliente recebe um
    orçamento sem prazo de validade.
  - `logo_url` não é passado: o PDF do cliente sai **sem a logo**, o do ERP com.
  - Não passa `marina`, `expenses`, `survey`, `deposit_paid`, `receivables`,
    `payments`, `travel_hours`, `ferry_cost`, `travel_type`, `commission_*`,
    `financial_notes`, `payment_method_preferred`, `discount_services_pct`,
    `discount_parts_pct`. O levantamento e o sinal já pago **nunca chegam** ao
    documento que o cliente baixa.
  - Na direção contrária, passa `card_fee_amount` e `card_installments`, que
    `carregarPDFData` **não** monta. A taxa de cartão aparece no PDF do portal e
    não aparece no do ERP — o mesmo documento, dois valores.
  - `technical_notes` é passado e só é suprimido quando `isQuote`
    (`pdf-generator.ts:1256`). Com `isQuote` sempre falso, **nota técnica interna
    entra no orçamento do cliente**. Hoje nenhum dos 31 tem o campo preenchido —
    latente, mas o caminho está aberto.
- **Consertar seria:** o portal chamar `carregarPDFData` (o cliente do token serve
  para as mesmas tabelas) e derivar `documentType` de `documentTypeFor(status)`,
  que já existe em `src/lib/document-type.ts` e é exatamente para isto. E o teste
  de unificação passar a olhar `PublicServiceOrderView.tsx`.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 22/08/2026** (commit `f872370`,
  "o PDF do cliente sai da montagem única, e o tipo vem do status"): o portal
  passou a chamar `carregarPDFData` com o cliente do token e deriva o tipo por
  `documentTypeFor(status)`. Conferido no código em 09/09/2026 — a 3ª montagem
  não existe mais. Era **o achado de maior alcance desta varredura**.

### [NOVO-lev-15] O botão "Baixar PDF" do portal abre a janela de impressão

- **Onde:** `src/pages/PublicServiceOrderView.tsx:286` e `:425-426`.
- **O quê:** o botão tem ícone de download e o rótulo **"Baixar PDF"**, e chama
  `printPDF(...)` — que abre a janela de impressão do navegador. Nenhum arquivo é
  baixado.
- **Por que importa:** este link chega ao cliente por WhatsApp, e ele o abre no
  celular. Pedir "baixar" e receber a caixa de impressão do iOS é onde a pessoa
  desiste — ou imprime em papel um documento que queria guardar. Todos os outros
  botões de baixar do sistema usam `downloadPDF`.
- **Consertar seria:** trocar por `downloadPDF`, ou renomear o botão para
  "Imprimir" e acrescentar um de baixar de verdade.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 22/08/2026** (mesmo commit
  `f872370` do lev-14): o botão chama `downloadPDF`. Conferido em 09/09/2026.

### [NOVO-lev-16] Três consultas do PDF não checam erro, e cada fallback mente diferente

- **Onde:** `src/hooks/use-pdf.ts` — `settingsRes` (`:76`), `receivablesRes`
  (`:81`) e a de `payments` (`:96`). Só `soRes.error` é verificado (`:88`).
- **O quê:** cada uma tem um `|| []` ou `|| ''` que transforma falha em ausência.
- **O que sai do outro lado, por consulta:**
  - `app_settings` falha → `get()` devolve vazio em tudo. O documento sai com o
    nome **"MarineFlow"** (`:113`, o fallback literal), sem CNPJ, sem endereço,
    sem telefone, sem dados bancários e **sem termos** — e vai assim para o
    cliente, sem nenhum aviso na tela.
  - `receivables` falha → `depositPaid = 0`, `receivables: []`. O cliente que já
    pagou o sinal recebe um documento **sem registro nenhum do que pagou**.
  - `payments` falha → o histórico de pagamentos some, e a seção que existe para
    "mostrar o real" mostra vazio.
- **Por que não é teórico:** é a mesma classe que derrubou o PDF inteiro em 05/08
  e o `NOVO-lev-02` da folha de levantamento. Aqui o erro nem chega a derrubar:
  produz um documento plausível e errado, que é pior.
- **Consertar seria:** checar `.error` nas três e falhar com a causa, do mesmo
  jeito que `soRes` já faz.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: as três consultas
  agora derrubam a montagem com a causa. Sob o token do portal nada muda —
  política ausente FILTRA linha, não é erro; o que passa a falhar alto é falha
  de verdade (rede/PGRST), que antes virava documento plausível e errado.

### [NOVO-lev-17] A galeria de fotos do PDF lê uma coluna que nada escreve

- **Onde:** `src/hooks/use-pdf.ts:230` contra
  `src/components/ServiceOrderPhotos.tsx:75`.
- **O quê:** o PDF monta a "Galeria Técnica / Evidências do Serviço"
  (`pdf-generator.ts:1113`) a partir de `service_orders.photos` — uma coluna
  `jsonb`. **Nada no repositório escreve nessa coluna**: procurei em `src/`, nas
  edge functions e nas migrations. Quem sobe foto pela tela grava na **tabela**
  `service_order_photos`, que o PDF nunca lê.
- **Conferido no banco:** as 79 ordens têm `photos = []`, e
  `service_order_photos` tem 0 linhas. Ninguém subiu foto ainda — então isto não
  está errado hoje; está errado **a partir da primeira foto**, e do jeito mais
  difícil de perceber: a opção existe, a seção existe, e a galeria sai vazia.
- **E os dois leitores da coluna discordam da forma:** `use-pdf.ts:230` faz
  `photos.map(p => p.url)` (objetos), enquanto `PublicServiceOrderView.tsx:604`
  faz `photos.map((url: string) => …)` (strings) e o próprio
  `pdf-generator.ts:1117` espera string. Se a coluna algum dia for preenchida com
  strings, o PDF renderiza `<img src="undefined">`.
- **Consertar seria:** o PDF ler `service_order_photos` (a fonte real), e decidir
  o destino da coluna `photos` — usar ou remover, não as duas coisas pela metade.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: a galeria lê
  `service_order_photos.public_url` (embed com hint de FK, ordenado por
  `created_at`). Hoje 0 fotos = mudança visual zero; quando existirem, a galeria
  funciona como desenhada. Fica de fora: aposentar a coluna morta
  `service_orders.photos` (migration — fila do dono) e, se o volume de fotos
  crescer, avaliar um toggle próprio de galeria no catálogo de opções de PDF.

### [NOVO-lev-18] Com mais de um levantamento fechado, o PDF escolhe um qualquer

- **Onde:** `src/hooks/use-pdf.ts:25` — `lista.find((s) => s?.status === 'closed')`.
- **O quê:** pega o **primeiro** fechado na ordem em que o PostgREST devolveu o
  embed, e o embed não pede ordenação nenhuma. Sem `order by`, a ordem não é
  garantida entre execuções.
- **Por que passou a ser plausível:** até 15/08 o levantamento era de um serviço;
  desde `compose_survey_for_order` ele é **da ordem**, e uma visita de avaliação
  que gera um segundo levantamento na mesma ordem é o fluxo desenhado. Dois
  fechados na mesma ordem deixa de ser exceção.
- **Estado hoje:** latente — há uma única ordem com levantamento no banco, e ele
  não está fechado.
- **Consertar seria:** ordenar por `answered_at desc` no embed e pegar o mais
  recente, ou respeitar `service_orders.survey_id`, que existe justamente para
  apontar o levantamento principal.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: `buildSurveyForPdf`
  filtra os fechados e ordena por `answered_at` desc — o documento leva sempre o
  levantamento mais recente.

### [NOVO-lev-19] A folha impressa e a tela de lançamento montam perguntas diferentes

- **Onde:** `src/lib/survey-sheet.ts:436-440` contra
  `src/hooks/use-service-survey.ts:97` (`useSurveyQuestions`), usada por
  `SurveySheetEntryDialog.tsx:39`.
- **O quê:** são **duas composições distintas** para o mesmo levantamento.
  - A folha, quando há ordem, chama `compose_survey_for_order` com
    **`p_limit: 14`** — rodízio entre TODOS os sistemas e verbos das linhas da
    ordem (elétrico, gás, refrigeração).
  - A tela que lança a folha de volta chama `compose_survey_for_service`, que
    tem **`limit 9` fixo no SQL** e só olha UM serviço.
- **O que acontece com o papel preenchido:** o técnico volta com até 14 respostas
  e encontra na tela uma lista mais curta e **de outro conjunto**. As perguntas
  que ele respondeu no papel e não estão na tela **não têm onde ser lançadas** —
  a medida foi tomada e se perde. E as que estão na tela e não estavam no papel
  ficam em branco, e o código as grava com
  `skipped_reason: 'em branco na folha de campo'`
  (`SurveySheetEntryDialog.tsx:85`) — ou seja, registra como "não deu para
  verificar" uma pergunta que **nunca foi feita ao técnico**.
- **Por que isso é o pior tipo de erro aqui:** o levantamento inteiro existe para
  que o orçamento não seja chutado. Uma resposta perdida vira preço faltando; uma
  "não verificada" falsa vira contingência cobrada por algo que estava resolvido.
  Os dois estragos são silenciosos.
- **O `SurveySheetEntryDialog` já recebe `serviceOrderId`** (`:29`) e o usa para
  criar o levantamento — só não o usa para montar as perguntas.
- **Consertar seria:** a tela de lançamento usar a mesma composição da folha,
  com o mesmo limite. Melhor ainda: a folha gravar quais `template_id` imprimiu,
  e a tela lançar exatamente aqueles — o papel e a tela deixam de poder divergir.
- **Não corrigido:** regra 3, e a escolha entre "mesma RPC" e "folha carimba o
  conjunto" é decisão de desenho.

### [NOVO-lev-20] A frase pronta afirma a bitola mesmo quando o cálculo não fechou

- **Onde:** `supabase/functions/_shared/ai/tools/survey-ops.ts:400-402`
  (`como_dizer`) e `dc_cable_sizing` (migration `20260808100000`), no
  `mm2_minimo`.
- **O quê:** `mm2_minimo` é `greatest(coalesce(v_drop,0), coalesce(v_amp,0))`. Com
  a ampacidade indisponível, `v_amp` é nulo, o `coalesce` o transforma em **0**, e
  o máximo passa a ser só a queda de tensão — **a metade que sobrou vira o
  resultado**. Em seguida, `como_dizer` é montado com `r?.mm2_minimo ? …`, **sem
  olhar `pronto`**, e entrega ao modelo uma frase fechada.
- **Provado rodando a função em produção** (200 A, 1 m de trecho, 12 V, 10% de
  queda, isolação 105 °C, em casa de máquinas, feixe de 4 condutores):
  - `pronto: false`, `mm2_por_ampacidade: null` — nenhuma bitola cadastrada
    atende com o derating.
  - `mm2_minimo: **5.96**`.
  - `como_dizer` sai como: *"Para 200 A neste trecho, mantendo 10% de queda, o
    cabo precisa de no mínimo 5.96 mm²."*
- **Por que importa:** é ~6 mm² para 200 A. A `instrucao` logo abaixo manda
  "NUNCA apresente a bitola como fechada se 'pronto' for false" — mas a frase
  pronta já foi entregue, e frase pronta ganha de instrução. O módulo inteiro foi
  escrito com o princípio "meia conta nunca é apresentada como inteira"
  (comentário da própria migration), e este é o ponto em que ele é violado.
- **Consertar seria:** `mm2_minimo` só existir quando os dois critérios existirem
  (ou vir acompanhado de `mm2_minimo_parcial`, com outro nome), e `como_dizer`
  ser gerado apenas com `pronto === true` — nos outros casos, dizer o que falta.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO nas duas pontas** (conferido nas
  definições vivas em 09/09/2026): `dc_cable_sizing` só monta `mm2_minimo`
  quando os DOIS critérios existem (case, não coalesce-0), e `como_dizer` da
  tool só afirma bitola com `pronto === true` — caso contrário diz o que falta
  (comentário NOVO-lev-20 no próprio `survey-ops.ts:399`). Era o achado mais
  grave da noite.

### [NOVO-lev-21] Quatro das seis perguntas do dimensionamento estão inativas — e os padrões saem como se tivessem sido lidos

- **Onde:** `survey_cable_sizing` (migration `20260815110000`), no
  `jsonb_build_object('lido_do_levantamento', …)`.
- **Conferido no banco, hoje:** dos seis papéis que a função lê, só dois têm
  pergunta ativa —
  `corrente` ("Qual a corrente máxima do circuito, em ampères?") e
  `comprimento` ("Qual a distância do banco de baterias até o inversor?").
  **`tensao`, `criticidade`, `casa_maquinas` e `feixe` têm zero perguntas ativas**
  (uma cadastrada cada, todas aguardando aprovação).
- **O quê:** sem resposta, a função usa os padrões — 12 V, 3% de queda, fora de
  casa de máquinas, 1 condutor no feixe — e os devolve **dentro de uma chave
  chamada `lido_do_levantamento`**. Nada disso foi lido de levantamento nenhum.
- **A direção do erro não é a mesma nos quatro:**
  - `tensao = 12` e `queda = 3%` erram para MAIS (cabo mais grosso que o
    necessário num sistema de 24/48 V). Custa dinheiro, não segurança.
  - **`casa_maquinas = false` e `feixe = 1` erram para MENOS**: o derating de 0,7
    da casa de máquinas e o de feixe simplesmente não são aplicados, porque a
    pergunta que os acionaria não existe para ser respondida.
- **O tamanho do erro, medido:** 200 A, 1 m, 12 V, 10%. Como o sistema responde
  hoje: `mm2_por_ampacidade = 35`, `pronto = true`. Com casa de máquinas e feixe
  de 4: `mm2_por_ampacidade = null` — **nenhuma das cinco bitolas cadastradas
  atende**. O sistema devolve 35 mm² com `pronto: true` para um circuito cuja
  resposta honesta é "não sei".
- **Consertar seria:** aprovar as quatro perguntas (elas já existem, estão entre
  as 18 pendentes) e, enquanto não houver resposta, a função declarar o padrão
  como PADRÃO — chave `presumido`, não `lido_do_levantamento` — e derrubar
  `pronto` quando o que falta é derating.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em duas etapas:** as 4 perguntas
  (tensão, criticidade, casa de máquinas, feixe) foram aprovadas e estão ATIVAS
  (conferido no banco em 09/09/2026 — as 7 do dimensionamento, incluindo a 2ª de
  comprimento); e a migration `20260909170000_survey_cable_sizing_declara_presumido`
  (09/09) fez a função declarar padrão como PADRÃO: chave nova `presumido`,
  campos não lidos saem null em `lido_do_levantamento`, e casa de máquinas/feixe
  sem resposta derrubam `pronto` com aviso de que o erro seria PARA MENOS.
  Provado contra o levantamento real do ORÇ-00074 (250 A · 2,5 m):
  `pronto=false`, os 4 padrões listados em `presumido`.

### [NOVO-lev-22] A transcrição do papel não passa pela conferência de grandeza

- **Onde:** `src/components/service-orders/SurveySheetEntryDialog.tsx` — não
  importa `checkMeasure`; `SurveyPanel.tsx:112` importa e usa.
- **O quê:** a tela viva confere cada resposta de grandeza contra a unidade e a
  faixa esperadas e avisa "confira a vírgula e a unidade". A tela que transcreve
  a folha **não faz nenhuma conferência** — é um `<Input>` de texto puro.
- **Por que é justamente ali que faz falta:** na tela viva quem digita é quem
  acabou de medir e sabe o valor. Na transcrição, quem digita está **lendo a
  letra de outra pessoa** dias depois, e é aí que 2,5 vira 25 sem ninguém notar.
  A rede existe, está testada com 14 casos, e não cobre o caminho de maior risco.
- **Também não grava `numeric_value` nem `answer_unit`** — o número volta a ser
  garimpado do texto. Isso está previsto no comentário da migration
  `20260815110000` e é aceitável; o que não é aceitável é a ausência do aviso.
- **Consertar seria:** chamar `checkMeasure` por campo com `expectedUnit`/
  `minExpected`/`maxExpected` da pergunta, mostrar o aviso abaixo do campo (sem
  bloquear) e gravar `numeric_value` quando houver um número só.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: a transcrição
  passa por `checkMeasure` (aviso âmbar por campo, nunca barra) e grava
  `numeric_value`/`answer_unit` quando há um número só — com mais de um, fica o
  texto e o aviso pede o total. Smoke test trava o comportamento.

### [NOVO-lev-23] Falha ao gravar as respostas deixa um levantamento órfão, e o botão cria outro

- **Onde:** `src/components/service-orders/SurveySheetEntryDialog.tsx:64-90`.
- **O quê:** `start.mutateAsync` cria o levantamento **antes** do insert das
  respostas. Se o insert falhar (rede, RLS, um `template_id` que saiu do ar entre
  abrir e lançar), o `catch` mostra o erro e **o levantamento fica no banco,
  aberto e vazio**. O diálogo continua aberto com tudo preenchido, e clicar
  "Lançar folha" de novo cria **mais um**.
- **Por que importa:** o levantamento vazio aparece na aba como se alguém tivesse
  começado um; e o `NOVO-lev-18` mostra que a escolha de qual levantamento vai
  para o PDF é por ordem não determinada — quanto mais registros soltos na mesma
  ordem, mais fácil o documento pegar o errado.
- **Consertar seria:** guardar o `surveyId` já criado num `ref` e reaproveitá-lo
  na nova tentativa, ou mover os três passos para uma RPC única (o insert, o
  fechamento e a criação numa transação só).
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: `surveyIdRef`
  reaproveita o levantamento da tentativa que falhou, e as respostas entram por
  UPSERT em `(survey_id, seq)` — retry regrava as mesmas linhas em vez de
  duplicá-las (cobre também o caso de o INSERT ter passado e o fechamento não).

### [NOVO-lev-24] Corrigir a medida não corrige o número que o cálculo lê

- **Onde:** `src/components/service-orders/SurveyPanel.tsx:483-490` (o botão
  "corrigir") e `src/hooks/use-service-survey.ts:263-277` (`useAnswerSurvey`).
- **O quê:** a correção manda só `answer: correcao.trim()`. Não manda
  `numericValue` nem `answerUnit`. E o upsert monta o payload com spread
  condicional — `...(input.numericValue !== undefined && !== null ? { numeric_value } : {})` —,
  de modo que a coluna **não entra no `ON CONFLICT DO UPDATE`** e o valor antigo
  permanece.
- **O que acontece:** a resposta era `25` (vírgula errada, deveria ser `2,5`).
  Gravada pela tela viva, ficou `answer_value = '25'` e `numeric_value = 25`.
  Alguém percebe e corrige para `2,5`. Agora `answer_value = '2,5'` e
  **`numeric_value` continua 25**. O `survey_cable_sizing` lê
  `coalesce(numeric_value, parse_answer_number(answer_value))` — pega o 25. A
  tela mostra a resposta certa e o dimensionamento usa a errada.
- **Por que dói exatamente aqui:** o comentário que justifica esta UI
  (`SurveyPanel.tsx:464-468`) diz que ela existe para não *"deixar o número
  errado sustentando o preço"*. É a única função do botão, e é a única coisa que
  ele não faz.
- **E a correção também não passa por `checkMeasure`:** o aviso de "confira a
  vírgula", que aparece na resposta original, não aparece na correção.
- **Consertar seria:** na correção, rodar `checkMeasure` e mandar
  `numericValue`/`answerUnit` junto — e, no hook, escrever `numeric_value: null`
  explicitamente quando não houver número, em vez de omitir a chave. A omissão é
  a mesma raiz do `NOVO-lev-04`.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO na raiz em 09/09/2026**
  (`use-service-survey.ts`): `numeric_value`/`answer_unit` agora SEMPRE entram
  no upsert — correção sem número estruturado LIMPA o campo, e o cálculo cai no
  `parse_answer_number` do texto NOVO ("2,5" → 2.5), nunca no número da resposta
  anterior. O refinamento de rodar `checkMeasure` também na correção segue como
  melhoria futura; o defeito (número velho sustentando a bitola) morreu.

### [NOVO-lev-25] Reabrir (ou só recarregar a página) volta para a pergunta 1 e sobrescreve o que já foi respondido

- **Onde:** `src/components/service-orders/SurveyPanel.tsx:85` (`useState(0)` para
  `idx`), `:104` (`ativo`) e `:158` (`seq: idx + 1`).
- **O quê:** `idx` é estado local que nasce em 0 e **nunca é sincronizado com as
  respostas que já existem**. Não há `useEffect` que o posicione em
  `respostas.length`.
- **Dois caminhos, o mesmo estrago:**
  1. **Reabrir.** `useReopenSurvey` põe `status: 'draft'`, e `ativo` volta a
     apontar para o levantamento. A tela reabre **na pergunta 1**, com o campo
     vazio. Responder grava `seq: 1`, que pelo `onConflict: 'survey_id,seq'`
     **sobrescreve a resposta 1 que estava lá**. Para chegar na pergunta que
     faltava, é preciso passar por todas — apagando cada uma no caminho.
  2. **Recarregar a página no meio.** O default de `status` em `service_surveys`
     é `'draft'` (conferido no banco), então após um F5 `ativo` continua
     apontando para o levantamento em curso e `idx` volta a 0. Mesma
     sobrescrita, sem ninguém ter pedido para reabrir nada.
- **A tela promete o contrário, com todas as letras:** o comentário em `:543-545`
  diz *"reabrir devolve a fila de perguntas **de onde parou**, sem apagar nada do
  que já foi respondido"*, e o toast de sucesso diz *"Levantamento reaberto — as
  respostas foram mantidas."* Elas foram mantidas até a próxima resposta.
- **A lista "O que foi levantado" continua mostrando tudo**, então a perda não é
  visível como perda: a linha simplesmente muda de valor.
- **Consertar seria:** posicionar `idx` na primeira pergunta ainda sem resposta
  (a partir de `respostas`), e marcar as já respondidas na fila. A correção
  completa depende do `NOVO-lev-05` — enquanto a identidade for `seq` e não
  `template_id`, "primeira sem resposta" também é uma conta sobre posição.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO (o estrago) em 10/09/2026**:
  `useEffect` posiciona `idx` no maior `seq` já gravado — reabrir/F5 continua de
  onde parou e nada mais é sobrescrito; editar o que já foi respondido é papel
  do "corrigir" da lista. A troca de identidade `seq`→`template_id` (lev-05)
  segue aberta como melhoria estrutural.

### [NOVO-lev-26] Reabrir não limpa a estimativa, ao contrário do que o código afirma

- **Onde:** `src/hooks/use-service-survey.ts:334-347`.
- **O quê:** o comentário diz *"A confiança e a estimativa são limpas de
  propósito — foram um julgamento sobre um conjunto de respostas que agora vai
  mudar"*. O `update` limpa `confidence`, `confidence_rationale` e `answered_at`.
  **Não limpa `estimated_minutes_p50`, `estimated_minutes_p80`,
  `contingency_pct` nem `cases_used`** — exatamente os quatro campos que formam a
  estimativa.
- **Por que importa:** entre reabrir e fechar de novo, o levantamento carrega uma
  contingência carimbada por um julgamento que foi explicitamente retirado.
  `useCloseSurvey` reescreve os quatro ao fechar, então a janela é limitada — mas
  é justamente a janela em que alguém volta ao local e olha o orçamento.
- **Consertar seria:** ou limpar os quatro, ou corrigir o comentário. O perigo do
  jeito atual é que a próxima pessoa vai confiar no comentário.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: `useReopenSurvey`
  limpa também `estimated_minutes_p50/p80`, `contingency_pct` e `cases_used` —
  o código passou a cumprir o que o comentário prometia.

### [NOVO-lev-27] As fotos do levantamento vão para um bucket público

- **Onde:** `src/hooks/use-service-survey.ts:234-249` (`uploadSurveyPhoto` /
  `surveyPhotoUrl`).
- **O quê:** o upload vai para o bucket `service-order-photos` e a URL é obtida
  por `getPublicUrl`. **Conferido no banco: `storage.buckets.public = true`** para
  esse bucket. Quem tiver a URL vê a imagem sem autenticação nenhuma.
- **O que são essas fotos:** quadro elétrico, banco de baterias, interior de
  lancha e de motorhome de cliente — tiradas dentro da propriedade dele. O
  caminho (`surveys/<uuid>/<seq>-<timestamp>.jpg`) não é adivinhável, mas a
  proteção é só a obscuridade do UUID: a URL vaza em qualquer link colado,
  histórico de navegador ou print de tela.
- **Estado:** a decisão de bucket público é anterior a esta frente (já valia para
  as fotos de OS). O que muda é o volume e a natureza — o levantamento é o que
  passa a produzir foto de dentro da casa/embarcação do cliente de forma
  sistemática, e o comentário do próprio código diz que "é a foto que sustenta o
  preço".
- **Consertar seria:** bucket privado com URL assinada de validade curta
  (`createSignedUrl`), como já se faz nos anexos fiscais. Muda o `surveyPhotoUrl`
  e os dois pontos que o consomem.
- **Não corrigido:** regra 3, e a troca de bucket precisa de decisão sobre as
  fotos já existentes.

### [NOVO-lev-28] "Costuma entrar junto" aprende com orçamento que nunca virou serviço

- **Onde:** `related_materials` (migration `20260807100000`), na CTE `ordens_com` —
  o único filtro é `sop.service_order_id <> p_service_order_id`. **Não há filtro
  de status.**
- **O quê:** a estatística conta qualquer ordem que tenha a peça, inclusive
  rascunho e cancelada.
- **Medido no banco, hoje:**

  | situação | ordens | linhas de peça |
  |---|---:|---:|
  | rascunho (`draft`) | 31 | 118 |
  | cancelada | 24 | 41 |
  | executada (`completed` + `invoiced`) | 13 | 40 |
  | em andamento (demais) | 8 | 18 |

  **159 das ~217 linhas — 73% — vêm de ordens que nunca foram executadas**, e as
  canceladas entram com o mesmo peso das concluídas.
- **E a tela afirma o contrário:** `RelatedMaterialsPanel.tsx:95` escreve
  *"**{juntos} de {de_total}** vez(es) que você **usou** {produto}"*. Um rascunho
  não é um uso; uma cancelada é o oposto de um uso. O comentário da própria
  função diz "nas outras vezes que você usou isto".
- **Por que importa:** um orçamento que o cliente recusou por causa de um item
  caro passa a recomendar esse item nos próximos. A sugestão fica mais forte
  justamente quando a proposta foi rejeitada muitas vezes.
- **Consertar seria:** restringir a `status in ('completed','invoiced')` — o
  mesmo recorte que `create_service_cases_on_complete` usa para dizer o que
  virou caso. Com 13 ordens executadas o `p_min_juntos = 3` fica apertado, então
  vale rever o piso junto.
- **Não corrigido:** regra 3, e o recorte é decisão de negócio (contar `open` ou
  não, por exemplo).

### [NOVO-lev-29] A lista de material relacionado sai em ordem de UUID

- **Onde:** `related_materials`, a cláusula final
  `order by c.sugerido, pct desc, c.juntos desc`.
- **O quê:** `distinct on (c.sugerido)` obriga o `order by` a **começar** pela
  chave do distinct. Dentro de cada produto a ordenação por `pct desc` funciona e
  guarda o vínculo mais forte — que é o que o comentário promete. Mas o conjunto
  final sai ordenado por `c.sugerido`, que é um **uuid**: a ordem de exibição é
  aleatória.
- **Por que importa:** a tela mostra a lista inteira sem recorte
  (`RelatedMaterialsPanel.tsx:90`), então a sugestão de 90% de recorrência pode
  aparecer depois da de 30%. Numa lista curta ninguém nota; é quando ela cresce
  que a ordenação passa a ser a única coisa que a torna útil. **Também não há
  `limit`** — tudo o que passar do piso entra na tela.
- **Consertar seria:** embrulhar o `distinct on` numa subconsulta e ordenar por
  fora (`select * from (…) t order by pct desc, juntos desc limit 8`).
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026** (migration
  `20260910140000_funcoes_levantamento_lev_29_30_32`, aplicada em produção): o `distinct on`
  ficou numa CTE `melhor_vinculo` e a seleção final ordena por `pct desc, juntos desc,
  product_name` com `limit 8`. Provado no banco: a lista sai em ordem decrescente de vínculo.

### [NOVO-lev-30] O `limit 5` do histórico não limita nada

- **Onde:** `estimate_from_cases` (migration `20260730020000`), no `select` que
  monta `baseado_em`.
- **O quê:** `jsonb_agg` é agregado sem `group by` — a consulta devolve **uma
  linha só**, e o `limit 5` é aplicado depois da agregação, sobre essa linha
  única. Ele nunca corta nada.
- **Provado rodando em produção:**
  `select jsonb_array_length((select coalesce(jsonb_agg(g order by g desc),'[]') from generate_series(1,40) g limit 5))`
  devolve **40**.
- **O que sai do outro lado:** `baseado_em` traz **todas** as execuções do
  serviço. Os dois consumidores juntam tudo numa linha:
  - `SurveyPanel.tsx:439` — `.join(' · ')` no rodapé da estimativa;
  - `survey-sheet.ts:194` — a mesma junção dentro do bloco de histórico da
    **folha impressa**, que tem altura fixa.
  Com 40 execuções, a folha do técnico ganha um parágrafo de 40 pares
  "OS-xxxxx 3h20" onde cabiam cinco.
  E `useCloseSurvey` grava esse mesmo array em `service_surveys.cases_used`,
  então a lista inteira fica guardada em cada levantamento.
- **Estado hoje:** latente, e vale registrar por quê — **`service_cases` tem 6
  linhas e nenhuma utilizável**: todas com `actual_minutes` nulo e
  `unusable_reason` = "Concluída sem hora apontada". Não é defeito, é o gatilho
  funcionando e dizendo a verdade; mas significa que a estimativa por analogia
  nunca teve dado, e que este `limit` nunca foi exercitado.
- **Consertar seria:** mover o corte para dentro (`from (select … order by
  created_at desc limit 5) c`).
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026** (mesma migration
  `20260910140000`): o `limit 5` foi para a subconsulta, antes do `jsonb_agg`, ordenada por
  `created_at desc`. Continua latente (`service_cases` sem linha utilizável), mas o corte
  agora existe.

### [NOVO-lev-31] `parse_answer_number` continua aberta para `anon`

- **Onde:** migration `20260806100000`, seção 2 — a função é criada e recebe
  `comment on`, mas **não recebe `revoke`/`grant`**, ao contrário das outras
  quatro funções do mesmo arquivo.
- **Conferido no banco:** `has_function_privilege('anon', …, 'EXECUTE')` = **true**.
  É a única função desta frente nessa situação; as outras treze estão fechadas.
- **Exposição real: nenhuma.** É um parser de texto para número, `immutable`, sem
  acesso a tabela — quem a chamasse como anônimo só conseguiria converter o
  próprio texto.
- **Por que registrar mesmo assim:** a regra está escrita na migration vizinha,
  duas semanas depois, sobre uma função igualmente inofensiva —
  *"aritmética pura, não expõe dado nenhum — mas função nova nasce com EXECUTE
  para public, e deixar uma aberta ensina a deixar a próxima"*
  (`20260808100000`, linhas 65-67). Esta é a que ficou.
- **Consertar seria:** duas linhas de `revoke`/`grant`, no padrão das demais.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 09/09/2026** (migration
  `20260909130000_parse_answer_number_sem_anon`; livro atualizado em 10/09): revoke de
  PUBLIC **e** de anon, grant nominal a authenticated/service_role. Lição registrada:
  revogar só de anon não fecha quando o EXECUTE veio por PUBLIC — provado com
  `has_function_privilege('anon', …)` = false depois.

### [NOVO-lev-32] O limiar de valor do levantamento é "configurável" sem ter como ser configurado — e o cast pode derrubar a função

- **Onde:** `should_survey_service` (migration `20260730020000`, linha 194):
  `coalesce((select value::numeric from public.app_settings where key = 'survey_valor_limiar'), 3000)`.
- **Duas coisas, uma leitura:**
  1. **A chave não existe e nada a escreve.** Conferido: `app_settings` não tem a
     linha, e `survey_valor_limiar` aparece **uma única vez em todo o
     repositório** — nesta migration. Não há tela, seed ou rotina que a crie. O
     limiar é, na prática, o literal 3000; o `coalesce` é o único caminho que
     roda.
  2. **O cast não é protegido.** `coalesce` só cobre a ausência de linha. Se a
     chave passar a existir com um texto que não seja numérico puro — `"3.000"`,
     `"R$ 3000"`, ou vazio —, `value::numeric` **lança** `invalid input syntax`,
     e como `should_survey_service` é a primeira coisa que o `SurveyPanel`
     chama, o bloco do gatilho some para **todos os serviços**, não só para um.
     E `app_settings` aceita insert de qualquer chave por qualquer autenticado
     (política `app_settings_auth_insert`, sem restrição).
- **Por que importa:** é um botão que não existe protegendo um cast que não
  perdoa. Quem for ligar a configuração — o caminho natural é inserir a chave
  pela tela genérica de settings — tem boa chance de digitar no formato de moeda
  brasileiro e derrubar o painel inteiro.
- **Consertar seria:** validar com `nullif(regexp_replace(value,'[^0-9.]','','g'),'')::numeric`
  ou `pg_input_is_valid(value,'numeric')` (PG16+), e — se o limiar é para ser
  configurável — criar a linha e o campo na tela de configurações.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO (o cast) em 10/09/2026** (mesma migration
  `20260910140000`): função nova `parse_valor_ptbr(text)` — entende `'1.500'` = 1500,
  `'1.234,56'` = 1234.56, `'R$ 3.000'` = 3000 e devolve NULL para lixo, nunca exceção
  (provada nos 7 casos em produção) — e `should_survey_service` lê o limiar por ela com
  `coalesce(…, 3000)`. **Fica em aberto** a parte 1: não há tela nem seed para
  `survey_valor_limiar`; o literal 3000 segue sendo o único caminho que roda.

### [NOVO-lev-33] O registro do ativo entra no documento sem escapar

- **Onde:** `src/lib/pdf-generator.ts:1178` —
  `${data.vessel?.registration ? `Registro: ${data.vessel.registration}<br/>` : ''}`.
- **O quê:** é a **única interpolação de texto vindo do cadastro que não passa
  por `esc()`** em todo o arquivo. Varri as 1.570 linhas: todas as outras — nome
  do cliente, do ativo, do fabricante, descrição, notas técnicas, URL de foto,
  SKU — usam `esc()`. Esta ficou de fora, cercada de vizinhas escapadas
  (`esc(data.vessel.name)` na linha 1175, `esc(data.vessel.manufacturer)` na
  1177).
- **De onde vem o valor:** `vessels.hull_id_or_registration`, texto livre digitado
  na tela de ativos por qualquer usuário interno.
- **Por que não é só cosmético:** `generatePDFBlob` faz `container.innerHTML =
  html` e anexa o resultado ao `document.body` do ERP; `printPDF` escreve o mesmo
  HTML numa janela nova. Marcação injetada no campo executa nos dois caminhos, no
  contexto da aplicação. Um `<` sozinho já quebra o bloco do ativo.
- **Secundário, no mesmo arquivo:** `pageWrapper(`${docTypeLabel} ${docNumber}`)`
  (linha 1343) põe o número no `<title>` sem escapar — no corpo ele é escapado
  (`esc(docNumber)`, linha 1348). O número da ordem é gerado pelo sistema
  (`ORÇ-00074`), então o risco é nulo; anotado para o conserto sair completo.
- **Consertar seria:** `esc(data.vessel.registration)`, e um teste que varra o
  arquivo procurando interpolação de campo de cadastro sem `esc` — a mesma
  ideia das varreduras de `.select()` e de hooks.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**:
  `esc(data.vessel.registration)`. A varredura automática de interpolações sem
  `esc` fica como melhoria futura.

### [NOVO-lev-34] Todo documento diz "Página 01 / 01"

- **Onde:** `src/lib/pdf-generator.ts:694` (cabeçalho) e `:1338` (rodapé). Nos
  dois, a string é literal.
- **O quê:** o documento afirma ter uma página só, sempre — inclusive nos que
  têm cinco. O módulo inteiro de paginação (`pdf-pagination.ts`, os espaçadores,
  o `NOVO-lev-10` e o `NOVO-lev-11`) existe justamente porque estes documentos
  passam de uma folha.
- **Por que importa neste sistema em particular:** o documento é assinado pelo
  cliente no portal e circula por WhatsApp e e-mail. Numeração de página é o que
  permite dizer que a proposta está inteira — sem ela, ninguém percebe uma folha
  faltando, nem na conferência interna nem do lado do cliente.
- **Consertar seria:** no caminho de imprimir, dá para fazer com CSS
  (`@page { @bottom-right { content: counter(page) " / " counter(pages) } }`,
  suporte irregular) ou com contadores em elementos de rodapé repetidos. No
  caminho de baixar, quem sabe o número de folhas é o html2pdf **depois** de
  fatiar — o jeito honesto é escrever a numeração pelo `jsPDF` sobre o PDF
  pronto, que a API `.toPdf().get('pdf')` já permite. Enquanto isso não existir,
  **tirar a frase é melhor que mantê-la**: informação errada é pior que
  informação ausente.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO (pela retirada) em 10/09/2026**: a
  frase "Página 01 / 01" saiu do cabeçalho e do rodapé. Numeração REAL via
  jsPDF sobre o PDF pronto continua como melhoria a fazer.

### [NOVO-lev-35] `itemColumnCount` nunca foi ligado, e as colunas somam 85%

- **Onde:** `src/lib/pdf-visibility.ts:54` (a função) contra
  `src/lib/pdf-generator.ts` (que não a importa).
- **O quê, em duas partes:**
  1. `itemColumnCount` existe, tem quatro asserções em
     `pdf-visibility.test.ts:64-67`, e o comentário dela diz que serve para o
     `colspan` do rodapé não desalinhar a tabela — *"o tipo de defeito que só
     aparece no papel"*. **`pdf-generator.ts` não tem nenhum `colspan`** e nunca
     importa a função. É helper morto, com teste dando cobertura a nada — o mesmo
     padrão do `indivisivel` (`NOVO-lev-12`).
  2. As larguras das colunas são literais (`:1229-1233` e `:1245-1249`):
     55% + 15% para descrição e quantidade, mais 15% por coluna de preço. Com as
     duas colunas de preço dá 100%; **com só uma marcada no diálogo, dá 85%** —
     a tabela sai estreita ou o navegador redistribui a sobra a seu critério, e o
     resultado difere entre imprimir (layout do navegador) e baixar (rasterizado).
- **Por que registrar junto:** é a mesma peça de contabilidade da tabela. Quem
  for ligar a função vai querer que a largura saia dela também.
- **Consertar seria:** derivar largura e `colspan` de `itemColumnCount`, ou
  remover a função e o teste.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: `itemColumnWidths()` em
  `src/lib/pdf-visibility.ts` deriva as larguras de `itemColumnCount`: 4 colunas
  55/15/15/15 (inalterado), 3 colunas 70/15/15 (a descrição absorve a sobra; qtd e valor
  iguais nas duas tabelas, que continuam alinhadas), 2 colunas 80/20 (a divisão que a via
  de execução já usava). As duas tabelas de itens em `pdf-generator.ts` consomem a função;
  não há `colspan` no gerador. Teste garante soma = 100 em toda combinação de toggles e que
  o documento padrão não muda de forma. Pendência lateral registrada: a tabela da FATURA
  tem larguras em px fixas e ignora `showServicePrices`.

---

## Fechamento da varredura noturna — 15/08 23:33 a 16/08 07:00

Nove rodadas, uma área por rodada, lendo o código e — quando a resposta estava no
banco e não no arquivo — **rodando a função contra produção**. Trinta e cinco
achados (`NOVO-lev-01` a `NOVO-lev-35`). **Nada foi corrigido** (regra 3):
nenhum dos achados quebra produção neste momento, e vários exigem decisão de
desenho ou de negócio. Ao fim de cada rodada, `tsc -b` em zero e a suíte
completa passando — 102 arquivos, 1.280 testes, em todas as nove.

### O que foi coberto

`survey-sheet.ts` · `survey-measure.ts` · `SurveyPanel.tsx` ·
`SurveySheetEntryDialog.tsx` · `pdf-generator.ts` · `pdf-pagination.ts` ·
`css-scope.ts` · `use-pdf.ts` · `use-service-survey.ts` ·
`use-survey-material-rules.ts` · `RelatedMaterialsPanel.tsx` ·
`PublicServiceOrderView.tsx` · as funções SQL do levantamento
(`compose_survey_for_*`, `should_survey_service`, `estimate_from_cases`,
`previous_survey_answers`, `related_materials`, `survey_suggested_materials`,
`apply_survey_materials`, `survey_cable_sizing`, `dc_cable_sizing`,
`parse_answer_number`) · a RLS de `service_surveys`, `service_survey_answers`,
`survey_material_rules` e `dc_ampacity_ratings` · e a consistência entre a folha
impressa e a tela de lançamento.

### O que ficou de fora

Não foram lidos: `buildInvoiceHTML` e o PDF de recibo (`v2/lib/receipt.ts`),
`pdf-print.ts`, `download.ts`, `autosave-guard.ts`, `document-type.ts`, o
download em lote e o anexo de WhatsApp, a tela de aprovação de perguntas e de
regras de material, e `survey_question_catalog`.

### Os achados por gravidade

**1. Erram um número que decide material — inclusive bitola de cabo, que é risco
físico.**
`NOVO-lev-20` (a frase pronta afirma 5,96 mm² para 200 A com `pronto: false`) ·
`NOVO-lev-21` (quatro das seis perguntas do dimensionamento inativas; os padrões
saem sob a chave `lido_do_levantamento`, e os dois que erram para menos são
justamente casa de máquinas e feixe) · `NOVO-lev-24` (corrigir a medida não
corrige o `numeric_value`, que é o que o cálculo lê) · `NOVO-lev-04` (resposta
marcada como "não consegui ver" continua alimentando o cálculo) ·
`NOVO-lev-06` (material lançado pelo levantamento não mexe no total da ordem).

**2. Saem da empresa errados.**
`NOVO-lev-14` (31 orçamentos com link público baixados como "Ordem de Serviço" e
sem validade; o portal tem uma terceira montagem do PDF) · `NOVO-lev-16` (três
consultas sem checar erro: documento com o nome "MarineFlow", sem CNPJ, sem
banco, sem termos, e sem o sinal já pago) · `NOVO-lev-34` ("Página 01 / 01" em
documento de várias folhas) · `NOVO-lev-15` ("Baixar PDF" do portal abre a
janela de impressão) · `NOVO-lev-10` e `NOVO-lev-11` (a paginação ainda deixa
bloco ser cortado, e cria página quase em branco depois de tabela longa).

**3. Perdem o que foi levantado.**
`NOVO-lev-19` (a folha imprime até 14 perguntas da ordem e a tela lança 9 de um
serviço — o que não casa se perde, e o que sobra é gravado como "não verificado"
sem ter sido perguntado) · `NOVO-lev-25` (reabrir, ou só recarregar a página,
volta para a pergunta 1 e sobrescreve as respostas) · `NOVO-lev-05` (o upsert
casa por posição, não por pergunta) · `NOVO-lev-23` (falha no lançamento deixa
levantamento órfão e o botão cria outro).

**4. Sugerem mal.**
`NOVO-lev-28` (73% da evidência de "costuma entrar junto" vem de orçamento
rascunho ou cancelado, e a tela chama isso de "vezes que você usou") ·
`NOVO-lev-30` (o `limit 5` do histórico não limita — a folha impressa recebe
todas as execuções numa linha) · `NOVO-lev-29` (lista em ordem de uuid) ·
`NOVO-lev-08` e `NOVO-lev-09` (mensagem falsa e trava de duplicata furada no
lançamento de material) · `NOVO-lev-18` (com dois levantamentos fechados, o PDF
pega um qualquer).

**5. Erro engolido que vira mensagem errada.**
`NOVO-lev-02` (folha vazia diz que faltam perguntas aprovadas, seja qual for a
causa) · `NOVO-lev-07` (invalidação com chaves de cache inexistentes: o clique
parece não ter feito nada) · `NOVO-lev-17` (a galeria de fotos lê uma coluna que
nada escreve).

**6. Higiene de segurança.**
`NOVO-lev-27` (fotos do levantamento em bucket público) · `NOVO-lev-33` (registro
do ativo sem `esc()`) · `NOVO-lev-32` (`value::numeric` sem validação derruba o
painel inteiro) · `NOVO-lev-31` (`parse_answer_number` aberta para `anon`) ·
`NOVO-lev-13` (`scopeCss` divide seletor por vírgula sem contar parênteses —
latente).

**7. Código que promete e não entrega.**
`NOVO-lev-12` (`indivisivel`) · `NOVO-lev-35` (`itemColumnCount`) ·
`NOVO-lev-26` (reabrir não limpa a estimativa, ao contrário do comentário) ·
`NOVO-lev-01` (a folha diz que agrupa por sistema e não agrupa) ·
`NOVO-lev-03` (consulta fora do `Promise.all`).

### Três coisas que a varredura verificou e NÃO são defeito

Anotadas para não voltarem à fila: o `@import` do Google Fonts atravessa o
`scopeCss` intacto apesar dos `;` na URL; comentário com chave fora da posição 0
embaralha o texto mas o navegador reinterpreta certo; e as 6 linhas de
`service_cases` estarem todas inutilizáveis é o gatilho **funcionando** e
dizendo a verdade ("Concluída sem hora apontada") — não há defeito ali, mas
significa que a estimativa por analogia nunca teve dado.

### O padrão que se repetiu

Sete dos trinta e cinco achados são **teste ou comentário que dá confiança
falsa**: o teste da paginação põe o bloco alto em primeiro lugar, justamente
onde a fórmula errada acerta (`NOVO-lev-11`); o teste de unificação do PDF
nomeia o portal público e só faz grep em `use-pdf.ts` (`NOVO-lev-14`); o
comentário do reabrir diz que limpa a estimativa e não limpa (`NOVO-lev-26`); o
toast diz que as respostas foram mantidas um instante antes de sobrescrevê-las
(`NOVO-lev-25`). Vale mais como método do que como lista: **onde havia um
comentário afirmando o comportamento, valeu a pena conferir se o código o
cumpria** — foi o que rendeu os achados mais graves da noite.

### [NOVO-lev-36] Aprovar a segunda pergunta de comprimento faz o cálculo escolher UM trecho

- **Onde:** `survey_cable_sizing` (migration `20260815110000`), a leitura de
  `comprimento`: `order by a.answered_at desc nulls last limit 1`.
- **O quê:** hoje existe **uma** pergunta ativa com papel `comprimento` ("Qual a
  distância do banco de baterias até o inversor?", seq 4) e **uma inativa** ("Qual
  a distância do inversor (ou banco) até o quadro de distribuição?", seq 17,
  também `{comprimento}`). Aprovar a segunda — que é o conserto do desdobramento
  do ORÇ-00074, onde a pergunta pedia dois trechos e tinha um campo só — passa a
  haver **duas respostas para o mesmo papel**, e a função pega **uma só**: a
  respondida mais tarde.
- **Por que isso é armadilha e não melhoria:** os dois trechos são circuitos
  diferentes e cada um pede o seu cabo. Com `limit 1`, o dimensionamento pode sair
  calculado sobre o trecho CURTO — o oposto do que o desdobramento pretendia
  corrigir. E não há aviso: a função responde `pronto: true` e informa o
  comprimento escolhido em `lido_do_levantamento.trecho_m` como se fosse o único.
- **Consertar seria** (antes de aprovar a pergunta): dimensionar **por trecho** em
  vez de por levantamento — a função devolver uma entrada por resposta de
  `comprimento`, cada uma com a sua bitola. Alternativa mínima e honesta: usar
  `max(comprimento)` e dizer explicitamente que dimensionou pelo trecho mais
  longo.
- **Aparentado a:** `NOVO-lev-20` e `NOVO-lev-21` — os três terminam em bitola
  apresentada como fechada sobre premissa que ninguém confirmou.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO** (frente de 18–19/08, conferido
  na definição viva em 09/09/2026): a leitura de `comprimento` virou
  `max(...)` sobre TODOS os trechos, com aviso listando do menor ao maior e
  dizendo que a conta usou o MAIS LONGO — exatamente a "alternativa mínima e
  honesta" proposta aqui. A 2ª pergunta de comprimento foi aprovada em cima
  disso e está ativa.

### [NOVO-lev-37] A isolação do cabo é fixa em 105 °C — a hipótese mais generosa que existe

- **Onde:** `survey_cable_sizing` (migration `20260815110000`) chama
  `public.dc_cable_sizing(v_amps, v_len, v_volts, v_drop, **105**, …)`, e a tool
  do agente (`supabase/functions/_shared/ai/tools/survey-ops.ts:388`) passa
  `p_insulation_c: 105` — **literal nos dois casos**. O `input_schema` da tool
  nem expõe o parâmetro, então não há como informar outro valor. E não existe
  pergunta de levantamento com papel de isolação.
- **Por que 105 °C é a hipótese perigosa:** quanto maior a temperatura da
  isolação, maior a ampacidade admitida para a MESMA bitola. 105 °C é o topo da
  escala da ABYC E-11 (60 / 75 / 90 / 105) — é cabo marítimo premium. Cabo de PVC
  comum de embarcação costuma ser 75 ou 90 °C. Assumir 105 quando o cabo é 90
  faz a tabela liberar uma bitola que o cabo real não suporta: **erra para
  menos**, na mesma direção do `NOVO-lev-21`.
- **E hoje isso é o único caminho possível:** `dc_ampacity_ratings` tem **5
  linhas, todas a 105 °C** (16, 25, 35, 50 e 70 mm²). Nenhuma linha de 60, 75 ou
  90 °C. Ou seja, mesmo que alguém passasse outra temperatura, a consulta não
  acharia nada e devolveria `mm2_por_ampacidade: null`.
- **Consertar seria:** cadastrar as quatro temperaturas na tabela, acrescentar a
  isolação como pergunta de levantamento (ou como atributo do produto de cabo, que
  é onde a informação realmente vive), e — enquanto isso não existir — assumir o
  valor CONSERVADOR (75 °C), não o generoso, e dizer qual assumiu.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO** (conferido em produção em
  09/09/2026): `dc_ampacity_ratings` recebeu em 18/08 a transcrição COMPLETA
  das Tabelas VI-A/VI-B da ABYC — 0,75 a 150 mm² nas isolações 75/90/105 °C,
  com as quatro colunas da norma (ar livre/casa de máquinas × solto/feixe) e
  procedência por linha; `survey_cable_sizing` e a tool passaram a usar o
  padrão CONSERVADOR de 90 °C (deploy do ai-agent v169 em 31/08 —
  NOVO-agente-09). A skill `dimensionamento-cabo-cc` foi atualizada em 09/09
  para refletir a cobertura real.

### Lacunas de DADO desta frente (não são defeito de código)

Registradas aqui porque bloqueiam a frente do mesmo jeito que um defeito, e
porque só o dono pode preenchê-las.

1. **`dc_ampacity_ratings` tem 5 de ~36 linhas.** Faltam as bitolas abaixo de
   16 mm² (1,5 / 2,5 / 4 / 6 / 10 — iluminação, bombas, sensores), acima de
   70 mm² (95 / 120 — banco grande, inversor de 3 kVA+) e as três outras
   temperaturas de isolação. Fora da faixa 16–70 mm² a 105 °C, `dc_cable_sizing`
   responde `pronto: false` e o dimensionamento não fecha. **E não há tela para
   preencher a tabela** — só por SQL.
2. **A única regra de material ATIVA aponta um cabo fixo.** É
   `sempre → Cabo flexível 35 mm² - ligação da fonte 120A`, `proporcional`,
   fator 2, folga 15%, arredondando para cima. O cálculo do COMPRIMENTO está
   certo (ida e volta + sobra); o **produto** é o mesmo para qualquer corrente e
   qualquer distância. **Não existe nenhuma ligação entre `dc_cable_sizing` e a
   escolha do produto**: a função calcula a bitola, a regra escolhe o cabo, e as
   duas nunca se falam. É o defeito original do ORÇ-00074, ainda de pé — e a
   regra está ATIVA, ou seja, em uso.
3. **A estimativa por analogia nunca teve dado.** 6 casos registrados, 0
   utilizáveis: todos com `actual_minutes` nulo e `unusable_reason` = "Concluída
   sem hora apontada". O gatilho funciona; o que falta é alguém apontar hora
   (timer da OS ou passos do roteiro) antes de concluir.

### [NOVO-fiscal-01] Um teste do espelho da NF-e fica vermelho no dia 19/08/2026 — e só nele

- **Onde:** `src/test/danfe-espelho.test.ts:91-96`, contra
  `src/lib/danfe-espelho.ts:153-154`.
- **O quê:** o teste "formata o vencimento sem deslocar o dia (bug clássico de
  fuso)" faz três asserções sobre o HTML: contém `20/08/2026`, contém
  `20/09/2026`, e **não** contém `19/08/2026` — esta última sendo a guarda
  contra a data escorregar um dia para trás por fuso horário.
- **Por que quebrou hoje:** o espelho imprime a data de EMISSÃO com
  `(opts.generatedAt ?? new Date()).toLocaleDateString('pt-BR')`. O teste não
  passa `generatedAt`, então sai a data de hoje. Hoje é **19/08/2026** — o mesmo
  literal da guarda. A asserção dispara sobre a data de emissão, não sobre o
  vencimento.
- **O código está certo.** O vencimento continua saindo `20/08/2026` e
  `20/09/2026`, como as duas primeiras asserções confirmam — elas passam. É o
  teste que colide consigo mesmo, e só neste dia: amanhã ele volta ao verde
  sozinho, sem ninguém mexer em nada.
- **Por que importa mesmo assim:** um teste que fica vermelho por causa do
  calendário ensina a ignorar teste vermelho. E ele já tem a saída pronta —
  `buildEspelhoHtml` aceita `opts.generatedAt` justamente para ser determinístico.
- **Consertar seria:** passar `generatedAt: new Date('2026-01-15T12:00:00')` (ou
  qualquer data fixa longe das do vencimento) no `makePayload` deste teste.
- **Não corrigido:** regra 3 (é da frente fiscal, fora do escopo desta tarefa) e
  regra 5 (alterar teste exige tarefa dedicada). Encontrado ao rodar a suíte
  depois das migrations do dimensionamento de cabo — as migrations não tocam em
  `src/`, e as outras 1.279 asserções passaram.

### [NOVO-lev-38] O registro manual de migration engole colisão de versão em silêncio

- **Onde:** a receita da **regra 1** do `CLAUDE.md` deste repositório:
  `insert into supabase_migrations.schema_migrations (version, name)
   values ('<data>', '<nome>') on conflict (version) do nothing;`
- **O quê:** o `on conflict (version) do nothing` existe para tornar o comando
  repetível. Só que ele **também** silencia o caso em que a versão já pertence a
  OUTRA migration: o insert não grava nada, não devolve erro, e quem rodou
  entende que registrou.
- **Aconteceu nesta sessão, em produção.** Escolhi `20260818100000` para a
  migration de ampacidade e apliquei o SQL. A versão já era de
  `nfse_confirmacao_contadora`, de outra sessão que trabalhou na frente fiscal no
  mesmo dia — e que registrou três versões seguidas (10h, 11h e 12h). O SQL rodou,
  o registro não, e o arquivo teria virado o **115º sem versão registrada** —
  exatamente a deriva que a regra 1 existe para conter. Só apareceu porque fui
  conferir o registro depois; a receita não pede essa conferência.
- **Por que é fácil repetir:** o repositório é editado por várias sessões ao
  mesmo tempo, e todas carimbam a data de hoje com hora redonda. Colidir em
  `AAAAMMDD100000` é o caso comum, não o raro.
- **Consertar seria:** trocar a receita da regra 1 por duas etapas — conferir se a
  versão está livre ANTES (`select ... where version = '<data>'`), e conferir o
  registro DEPOIS. Ou remover o `on conflict`, deixando a colisão estourar como
  erro, que é o que ela é.
- **Não corrigido:** alterar o `CLAUDE.md` do repositório é decisão que vale para
  todas as sessões e não cabe de passagem.

### [NOVO-lev-39] A fila noturna mente sobre o estado dos próprios itens

- **Onde:** `audit/fila-noturna.md`, o aviso em destaque no topo.
- **O quê:** o arquivo abre com um bloco dizendo que os itens 1, 2 e 3
  (`NOVO-017`, `NOVO-024`, `NOVO-009`) **“JÁ TÊM CORREÇÃO PRONTA, aguardando
  integração”**, em `session/noturno-20260811`, fora da `main`, e instruindo o
  próximo turno a começar pelo item 4.
- **A verdade, conferida hoje:** os três commits (`e0a7c85`, `070d988`,
  `d16da5b`) **são ancestrais de `origin/main`** —
  `git merge-base --is-ancestor origin/session/noturno-20260811 origin/main`
  responde verdadeiro. Está tudo integrado há dias. O aviso é de 12/08 e nunca
  foi movido.
- **Por que importa mais do que parece:** o próprio arquivo declara a regra —
  *“Editar este arquivo é como a fila evolui. Item concluído: mover para
  Concluídos com o commit.”* Quem integrou não voltou. E o aviso não é passivo:
  ele **manda** o próximo turno pular os três, e alerta contra “dois diffs
  concorrentes para o mesmo defeito”. Uma sessão que confiasse nele gastaria o
  turno num inventário errado, ou repetiria trabalho para conferir.
- **Aconteceu comigo, nesta sessão:** reportei ao dono que havia “três correções
  prontas paradas há oito dias”, com essa ênfase, porque li o aviso e o repassei.
  Só descobri o contrário ao ir integrar.
- **Consertar seria:** mover os três para “Concluídos” com o commit de merge, e
  apagar o bloco de aviso. Um minuto de edição.
- **Não corrigido:** a fila é o instrumento de outra frente (o `/modo-noturno`), e
  mexer no estado dela por fora, no meio do trabalho de outra sessão, é como o
  aviso ficou errado em primeiro lugar.
## NOVO-020 — O sistema de aprendizado do agente nunca funcionou uma única vez
## NOVO-agente-01 — O sistema de aprendizado do agente nunca funcionou uma única vez

> **Renumerado em 18/08/2026.** Nasceu como `NOVO-020` (commit `f351b36`), mas esse ID já
> significava outra coisa — o cast de tipo do `ServiceOrderForm`, citado na regra 7 do CLAUDE.md.
> É exatamente a colisão que a regra 8 passou a evitar. O ID antigo fica registrado aqui porque a
> mensagem de commit é imutável.

- **Achado em:** 18/08/2026, ao medir o que o agente aprendeu desde as otimizações de 09/08.
- **Evidência (produção):** as 14 ferramentas de aprendizado — `remember_note`, `record_routine`,
  `list_memory_notes`, `forget_note`, `propose_automation`, `confirm_automation`,
  `get_autonomy_report`, `get_autonomy_settings`, `set_tool_autonomy`, `remember_about_entity`,
  `list_entity_notes`, `review_entity_note`, `learn_product_alias`, `list_routines` — têm
  **zero chamadas em toda a história de `ai_operator_audit`**. Não é baixa adesão: é nenhuma.
  As tabelas confirmam: `ai_operator_memory_notes` 0 linhas, `ai_learned_routines` 0 linhas,
  `ai_agent_memory` 1 linha de 09/06.
- **Custo — número corrigido em 24/08/2026.** A estimativa original dizia ~5.000 tokens; medindo o
  payload real que vai para a API (`name` + `description` + `input_schema` serializados, não o
  tamanho do arquivo), o total é **~3.400**: `learning.ts` 1.249 + `autonomy.ts` 272 +
  `memory.ts` 565 + `entity-memory.ts` 644, mais as seções "APRENDIZADO — CONSTITUIÇÃO VIVA"
  (913) e "AUTONOMIA" (477) do system prompt — dessas duas, ~690 tokens saem se as ferramentas
  saírem. **~3.400 tokens em toda chamada, 4,9% do prefixo, para um comportamento que nunca
  ocorre.** Continua sendo o maior bloco morto identificado, mas é 1,5× menos do que se supunha,
  e isso muda o quanto vale gastar com ele.
- **Duas das 14 não pertencem a este achado:** `list_unidentified_contacts` e
  `link_contact_identity` (327 tokens) são do Contexto Vivo — identidade de contato, não
  aprendizado. Elas resolvem um problema que existe (1,1% → 72,6% de contatos identificados) e
  não devem sair junto.
- **Causa provável (não confirmada):** aprender compete com a tarefa em curso e sempre perde. O
  prompt manda "OFEREÇA guardar" e "nunca guarde sem o sim", o que põe duas barreiras (o agente
  lembrar de oferecer + o dono confirmar) num ponto do prompt distante de onde a ação acontece.
  É a mesma classe de falha da regra do item físico, que só passou a valer quando saiu do prompt
  e virou verificação no código (ver commit da Fase 1, 08/08).
- **NÃO corrigir de passagem.** Há três saídas possíveis e a escolha é do dono: (a) remover o
  subsistema e recuperar os ~3.400 tokens; (b) capturar aprendizado por código, sem depender do
  modelo lembrar — ex.: `edit_service_order_item` logo após `create_quote_from_items` no mesmo
  turno É uma correção do dono, e dá para registrar sozinho; (c) manter e aceitar o custo.

## NOVO-agente-02 — Itens "Valor provisório" são criados em lote e removidos em lote

> **Renumerado em 18/08/2026**, mesmo motivo do NOVO-agente-01 (nasceu como `NOVO-021` no commit `f351b36`).

- **Achado em:** 18/08/2026, investigando por que `remove_service_order_item` continua alto
  (44 usos em 60 dias antes; 11 em 9 dias depois — o ritmo diário subiu de 0,73 para 1,22).
- **Evidência:** em 11/08 15:47:25-26, seis itens removidos em dois segundos, todos rotulados
  "— Valor provisório (aguardando cotação)": cabos 50/95 mm², terminais TF-50-L, TF-95, TPP-6-12,
  TCM. Padrão repetido em 13/08 (acumulador 20L provisório) e 17/08.
- **Leitura:** ao contrário do retrabalho que a Fase 1 eliminou (item físico entrando como texto
  livre), este não é erro de caminho — é o orçamento sendo refeito. Sugere que a macro
  `create_quote_from_items` gera mais itens provisórios do que o dono aceita, e a limpeza vem
  depois. Cada remoção é uma chamada de LLM a ~US$ 0,03.
- **A investigar antes de mexer:** quantos itens a macro marca como provisórios por orçamento, e
  se o dono os remove por serem errados (casamento ruim no catálogo) ou por não querer cotar
  aquilo agora. As duas causas pedem correções opostas.

## NOVO-agente-03 — Quem mais usa o agente é o único que paga o prefixo inteiro

- **Achado em:** 24/08/2026, ao medir o efeito dos filtros que já existem, para saber se ainda
  valia a pena continuar raspando texto do system prompt (não valia — ver abaixo).
- **Como medir (reprodutível):** serializar `{name, description, input_schema}` de cada tool —
  é isso que vai no corpo da requisição. Medir o arquivo `.ts` dá número errado: comentário e
  `execute()` não são enviados. Foi assim que a estimativa do NOVO-agente-01 saiu 1,5× alta.
- **Evidência:** o bloco de ferramentas custa **34.858 tokens por chamada** (194 tools). Os
  filtros existentes cortam muito para uns e quase nada para quem importa:

  | canal    | cargo      | tools | tokens | corte |
  |----------|------------|-------|--------|-------|
  | painel   | admin      | 194   | 34.858 | —     |
  | painel   | technician | 91    | 16.651 | −52%  |
  | whatsapp | admin      | 172   | 31.539 | −9,5% |
  | whatsapp | technician | 84    | 15.463 | −56%  |

  O técnico, que quase não usa o agente, recebe metade do bloco. O **admin — que gera quase todas
  as chamadas — recebe tudo**, e o filtro de canal alivia 9,5% dele. O custo real do agente é,
  em larga medida, o custo desta linha.
- **E 68% desse bloco nunca foi chamado:** 138 das 194 tools têm zero execuções em toda a
  história de `ai_operator_audit` (23.536 dos 34.858 tokens). Isso **não** quer dizer que sejam
  descartáveis — a maioria é capacidade real cuja ocasião ainda não chegou (`registrar_jornada`
  nasceu esta semana; as fiscais esperam a primeira NFS-e). O que o número diz é onde está o
  dinheiro, não o que apagar.
- **Por que isso encerra a linha de "reescrever o prompt":** a Fase 5 rendeu 370 tokens; a Fase 2,
  425. O system prompt inteiro é ~15.000 tokens contra ~34.858 de ferramentas. Continuar cortando
  texto é trabalhar na metade menor do problema, com risco de tirar instrução que funciona.
- **A decisão é do dono, e a restrição é o cache:** qualquer conjunto que varie POR MENSAGEM dá
  cache miss em 100% das chamadas e sai mais caro (é por isso que `ai_intent_router` continua
  desligado). O que preserva o cache é um conjunto **fixo por combinação estável** — como o
  filtro de canal já faz. Um "perfil de admin no WhatsApp" enxuto, decidido uma vez e congelado,
  é o caminho que resta; escolher o que entra nele é decisão de negócio, não técnica.

> **NOVO-agente-04 a 09 CORRIGIDOS em 31/08/2026**, branch `fix/agente-qualidade` (commits
> `3006c9f`, `346affa`, `080b6f4`). O **NOVO-agente-10** (196 ferramentas de uma vez; ausência de
> macro de EDIÇÃO em lote) segue **ABERTO** — é decisão de escopo do dono, não defeito de código.
>
> Duas das correções nasceram da revisão das próprias correções, e valem como aviso para quem
> mexer aqui depois:
> - **A regra de siglas rejeitava o produto CERTO quando o pedido vinha em CAIXA ALTA**, porque
>   "PARA" e "DE" contavam como sigla técnica ausente. Rejeitar demais teria sido tão ruim quanto
>   casar errado: o catálogo deixaria de ser usado e cada orçamento criaria produto novo. A
>   maiúscula só é sinal quando há minúscula no termo para contrastar.
> - **Começar a janela na fala do usuário NÃO bastava.** Como todas as linhas de um turno
>   compartilham `created_at`, a fala do usuário volta do banco ANTES dos `tool_result` do turno
>   anterior; o órfão faria a API responder 400 e o agente ficaria **mudo em vez de cego**. Só
>   apareceu ao testar contra a sequência REAL do banco, não contra caso sintético.

## NOVO-agente-04 — O agente lê as 30 mensagens mais ANTIGAS da sessão, para sempre

- **Achado em:** 31/08/2026, investigando a queixa do dono de que "pedido de ajuste vira orçamento
  novo". É a causa raiz do sintoma, e não é o modelo.
- **Evidência (código em produção):** `supabase/functions/ai-agent/index.ts:695-700` carrega o
  histórico com `.order("created_at", { ascending: true }).limit(30)` — ascendente + limite são as
  30 **primeiras** linhas da sessão, não as últimas. A janela **congela** depois do primeiro turno
  grande e nunca avança. `index.ts:711` fecha o cerco: havendo histórico persistido, o array
  `incoming` que o frontend mandou (que é a janela correta) é descartado e só a última fala do
  usuário é aproveitada. O mesmo defeito está em `index.ts:417-422` (WhatsApp) e `index.ts:557-561`
  (endpoint `load_history` — por isso a própria tela mostra só o começo de conversas longas).
- **Prova (sessão `3ac5b84a-4ef8-4d99-8b28-d193a49d8343`, 31/08):** 236 mensagens, de 12:28:53 a
  14:45:18. A linha nº 30 é de **12:43:08**; o `tool_result` que criou o ORÇ-00086 é a linha **36**.
  **206 das 236 mensagens nunca voltaram ao modelo.** Das 12:45 às 14:45 ele recebeu sempre o mesmo
  prefixo congelado — cujo conteúdo dominante é o pedido original "Preciso montar um orçamento" — e
  o executou de novo a cada turno. Os três "Continue" geraram ORÇ-00087, 00088 e 00091; o pedido de
  LEITURA "me mande os itens provisórios para eu checar" gerou o ORÇ-00090.
- **Agravante independente:** todas as linhas de um turno são gravadas num INSERT em lote e
  compartilham o mesmo `created_at`; não há coluna de sequência. Dentro do turno a ordem é
  indefinida — `tool_result` volta antes do `assistant` que o gerou. O modelo relê um log truncado
  **e embaralhado** do próprio trabalho.
- **Correção (não aplicada):** `.order("created_at", { ascending: false }).limit(60)` + `.reverse()`
  antes do `map`, nos três pontos. **Cuidado obrigatório:** pegar as N mais recentes pode cortar um
  lote de `tool_result` deixando órfão sem o `tool_use` correspondente — a API responde 400. Depois
  do reverse, avançar o início da janela até a primeira linha `role='user'` que não seja
  `tool_result`. A ordem dentro do turno pede coluna de sequência (migration própria).

## NOVO-agente-05 — Material sem cadastro é gravado em service_order_services por desenho

- **Achado em:** 31/08/2026 (queixa: "produtos aparecem na lista de serviços").
- **Causa estrutural:** `service_order_parts.product_id` é **NOT NULL** e não existe produto
  genérico/placeholder; `service_order_services.service_id` é nullable com `name_snapshot` NOT NULL.
  Linha de material sem produto cadastrado **não tem onde caber** em Peças.
- **Onde acontece:** `_shared/ai/tools/quote-builder.ts:156-178` — o comentário é explícito
  ("Provisórios (sem cadastro) + mão de obra → service_order_services"). O critério é só a
  truthiness de `i.product_id`. A macro **não** chama `create_product` nem `avisoDeItemFisico()`
  (que só roda em `add_material_to_order`, `service-orders.ts:666`, e AVISA depois de gravar).
- **Cegueira que impede o conserto:** o retorno da macro (`quote-builder.ts:218-223`) nunca diz a
  palavra "serviço" — devolve só "N itens provisórios". O agente narra honestamente e o dono abre o
  PDF com cabo embaixo de Serviços.
- **Contradição no prompt que torna a correção impossível:** `prompt.ts:95` ("DEPOIS DA MACRO,
  PARE... não chame edit_service_order_item para ajustar o que ela montou") proíbe exatamente o que
  `prompt.ts:167-168` exige ("item físico vai SEMPRE em PEÇAS" + roteiro de mover). Não existe tool
  de mover linha: 3 chamadas por linha × 18 linhas = 54, contra teto de 24 iterações (`models.ts:14`).
  Some-se `prompt.ts:279`, que manda usar `add_material_to_order` para peça — o oposto de `:105`.
- **Medição da tendência:** linhas de texto livre em `service_order_services` — jun 0, jul 19,
  **ago 57 de 71 (80%)**, com 32 marcadas "Valor provisório".

## NOVO-agente-06 — create_product ignora profit_margin e cria produto com preço de venda ZERO

- **Evidência:** `_shared/ai/tools/products.ts:296` faz `sb.from("products").insert(args)` cru. O
  `input_schema` (`:289`) anuncia `profit_margin` ("Margem em %"), o modelo envia
  `cost_price + profit_margin`, e **nada calcula `sale_price`**. A linha 302 detecta o zero e apenas
  avisa. Sem `additionalProperties:false` e sem allowlist de colunas, argumento alucinado vai direto
  ao Postgres e o erro do banco volta cru ao modelo.
- **Dano medido:** **39 produtos ativos com `sale_price = 0`**, todos com `profit_margin` definido;
  11 têm custo e não têm venda. Na sessão de 31/08 foram 16 criações — as 11 primeiras com custo e
  venda zero. É a resposta à pergunta do dono na conversa: "a maioria dos materiais estão sem preço,
  por quê?".
- **Efeito em cadeia:** produto recém-criado vale zero → inútil para orçar → o agente volta a casar
  com produto errado do catálogo, que ao menos tem preço. Liga NOVO-agente-06 a NOVO-agente-07.
- **Correção (não aplicada):** `sale_price = cost_price × (1 + profit_margin/100)` quando a margem
  vier e o preço não; allowlist de colunas antes do insert; varredura para os 39 já criados.

## NOVO-agente-07 — Casamento de catálogo sem piso: 1 token de 6 vira peça com preço

- **Evidência:** `_shared/ai/keyword-resolver.ts:158-164`. `pontuaCandidato` soma +1000 por token
  achado como **substring** e subtrai **5000** por número de modelo ausente; o `sim` do trigrama
  (`search_products_trgm`) é **descartado**. Não há limiar mínimo — o vencedor pode ter casado 1
  token de 6. `matchFraco` (`:55-61`) só rejeita por número ausente ou por "acessório", e **nunca
  compara o substantivo**.
- **Casos reais (ORÇ-00086/00090):** "Terminal de olhal para cabo 25mm²" → **SUPORTE PARA FACHO
  HOLMES 40X22-25MM** (o token `25mm` veio da medida de um suporte; `terminal` e `suporte` estão
  ambos na lista de acessório, então o filtro não dispara). "Fusível ANL 250A" → "Fusível Mega
  250A/32V Victron". Um item casou com "PCBA de reposição Pylontech", qtd 20, R$ 5.397.
- **A penalidade INVERTE a escolha:** os quatro fusíveis ANL corretos estavam no topo do trigrama
  (sim 0,706) e foram para −5000, enquanto a família errada venceu por conter o número.
- **Duas políticas de confiança no mesmo agente:** a abstenção existe só no caminho da macro.
  `search_products`/`search_products_batch` (`products.ts:15-84`) são `ilike %termo%` sem score, sem
  limiar, e `products.ts:78-81` **ordena** o modelo a escolher ("Escolha o candidato mais adequado"),
  oferecendo abstenção só quando o resultado é ZERO.

## NOVO-agente-08 — Só a PRIMEIRA ação de risco do turno é apresentada; as outras morrem em pending

- **Evidência:** `_shared/ai/agent.ts:483-499`. O `if (!shortCircuit)` faz com que apenas a primeira
  `createdPendingProposal` do turno vire short-circuit. As demais já foram gravadas em
  `ai_operator_pending_actions` (`:442-456`) e recebem `tool_result {pending:true}`, mas **nunca são
  apresentadas** — ficam órfãs até expirar em 24h (`:453`).
- **Prova:** 31/08, dois lotes de 5 cancelamentos; **2 executados, 8 órfãos em `pending`**. Quatro
  dos seis orçamentos seguem em `draft`. Histórico do sistema: 18 executed, 13 failed, **13 expired**
  — os expired são exatamente esses órfãos.
- **Agravante:** o agente respondeu "✅ Cancelar OS — executado" (recebeu a confirmação da única que
  passou), violando a regra "NÃO FINJA" de `prompt.ts:41`. O dono percebeu e perguntou "vi que você
  cancelou, e as alterações, você fez?".

## NOVO-agente-09 — RISCO FÍSICO: produção cota cabo 19% mais fino que o padrão conservador

- **Evidência:** a edge `ai-agent` em produção passa `p_insulation_c: 105` a `dc_cable_sizing`. A
  correção (remoção do parâmetro) está na `main` desde **19/08/2026** (commit `59d33ec`) e **nunca
  foi deployada** — nasceu em worktree e entrou na main em 27/08, depois do deploy de 23/08.
- **Magnitude medida em produção:** 200 A / 1 m / 12 V / 3% → `mm2_minimo = 34` com 105 °C contra
  **42** com 90 °C (o default da função no banco). Os 12 resultados bem-sucedidos de `size_dc_cable`
  na sessão trazem `"isolacao_c":105`; a conversa dimensionou 200 A, 167 A, 166 A, 100 A e 70 A.
- **Por que é grave:** cabo subdimensionado aquece. Em lancha e motorhome isso é risco de incêndio,
  não erro de orçamento. **É o item mais urgente da lista, e não precisa de código novo — é deploy.**
- **Bug gêmeo na mesma RPC:** `v_faltando := v_faltando || 'corrente máxima do circuito (A)'`
  concatena `text[]` com literal `unknown`, que o Postgres resolve como `array_cat` e não
  `array_append` → `malformed array literal`. Reproduzido em produção com
  `select public.dc_cable_sizing(null, 5, 12, 3, 90, false, 1)`. **9 de 21 chamadas falharam (43%)**
  — todas as que passaram `survey_id`. Conserto: `::text` no literal (e no gêmeo, "comprimento do
  trecho (m)"). A ironia é que só quebra o caminho que existia para degradar com elegância.

## NOVO-agente-10 — 196 ferramentas enviadas de uma vez, 4× acima do limite documentado

- **Evidência:** `_shared/ai/anthropic.ts:154-158` envia todas as tools em toda chamada. A Anthropic
  documenta que "a habilidade do Claude de escolher a ferramenta certa degrada acima de 30–50
  ferramentas disponíveis". Medição externa: com seleção de ferramentas, Opus 4.5 foi de 79,5% para
  88,1% de acerto e −85% de tokens de definição.
- **Ambiguidade concreta:** três tools para "adicionar linha na OS" —
  `add_service_order_item` (`service-orders.ts:557`), `add_service_to_order` (`:589`) e
  `add_material_to_order` (`:632`) — com a distinção na prosa da descrição, não no schema.
- **Assimetria que empurra o modelo a recriar:** existe macro de CRIAÇÃO em lote
  (`create_quote_from_items`) e **nenhuma de EDIÇÃO em lote**. Recriar = 1 chamada; corrigir 18
  linhas = 54. Na sessão: 38 chamadas de conserto (16 remove + 11 add + 11 edit) contra 6 de criação.
  A macro nem aceita `service_order_id` (`quote-builder.ts:113-137` sempre faz INSERT novo) e não tem
  chave de idempotência nem checagem de rascunho do mesmo cliente/ativo.
- **Padrão de referência:** Fellegi-Sunter (dois limiares, três saídas: casa / revisão humana / não
  casa) para o matching; chave de idempotência derivada de (cliente, ativo, dia) para a criação.

> **Nota transversal destas seis entradas.** As regras que deveriam impedir A, B e C **já existem no
> prompt** e foram ignoradas: `prompt.ts:48` ("não crie nova OS sem pedido explícito" — criou seis) e
> `prompt.ts:167` (item físico vai em Peças). E **não é atraso de deploy**: a edge em produção é
> byte-idêntica ao commit `645c749`, e nenhum commit pendente toca essas regras. Regra de prompt que
> já falhou em produção não se conserta reescrevendo a regra — vira guarda na ferramenta.

---

# Frente NFS-e — anotações e achados (18/08/2026, sessão nfse-um-clique)

## Anotações de governança

- **NOVO-010 RESOLVIDO** pelo commit `c87bd4e` (13/08/2026): tools
  `preview_fiscal_service_note`/`emit_fiscal_service_note` criadas e a frase "NFS-e ainda
  não disponível" corrigida no prompt e nos avisos do servidor.
- **Colisão de IDs NOVO-020/NOVO-021**: os IDs aparecem DUAS vezes cada em este arquivo
  (blocos de frentes diferentes, integrados por append). Como as mensagens de commit são
  imutáveis, ninguém renumera — esta anotação é o desambiguador: ao citar um deles,
  cite também a frente/linha. Achados novos usam o formato com slug (regra 8).

## Achados registrados (não corrigidos nesta sessão — regra 3)

### NOVO-nfse-01 — Versão de migration DUPLICADA: 20260815100000 em dois arquivos
- `supabase/migrations/20260815100000_grandeza_estruturada.sql` (outra frente) e
  `20260815100000_nfse_im_formato_exato_cnc.sql` (frente NFS-e) compartilham a MESMA
  versão; `schema_migrations` registra a versão apontando para `nfse_im_formato_exato_cnc`.
  Se `grandeza_estruturada` foi aplicada, está sem registro próprio; se não foi, o
  histórico sugere que sim. **Correção sugerida**: a frente dona renomeia o arquivo para
  versão livre e registra no mesmo ato. Não mexi por ser arquivo de outra sessão.

### NOVO-nfse-02 — xml_rps (a via assinada da DPS) não é arquivado nem baixável
- `archiveArtifacts` guarda `xml_nfse`+`pdf_nfse`; o `xml_rps` — a via que NÓS assinamos e
  transmitimos — não é retido nem exposto no `handleArtifact`. O documento legal é o
  `xml_nfse`, mas a via transmitida tem valor probatório. **Sugestão**: incluir
  `xml_rps` no arquivamento (`<env>/nfse/<id>-rps.xml`) e aceitar `artifact:'xml_rps'`.

### NOVO-nfse-03 — "Conferir campo a campo" descarta o aviso de saldo armado
- No fluxo concluir→FaturarOsDialog→"conferir campo a campo", a navegação para
  /fiscal/emissao desmonta a página e o CompletionSendDialog (aviso de saldo por
  WhatsApp) que estava armado nunca abre. **Sugestão**: exibir o aviso antes de navegar,
  ou levá-lo no state da navegação.

### NOVO-nfse-04 — Emissão pela NfseSection não ATUALIZA invoicing_status na hora
- `useEmitirNfse` invalida as queries mas não recalcula o marcador da OS (o assistente
  recalcula; o reconcile/webhook agora corrigem rejeições depois). Efeito: emitir só a
  NFS-e pela seção deixa a OS como not_invoiced até o próximo recálculo por outro
  caminho. **Sugestão**: chamar atualizarInvoicingStatus no onSuccess quando houver
  serviceOrderId (exige saber os tipos aplicáveis — hoje só o preflight sabe).

### NOVO-nfse-05 — OS com códigos de tributação MISTOS não tem emissão por grupo
- A ponte consolida a OS numa nota só e recusa códigos divergentes (correto), mas não há
  seleção de linhas por código; o caminho hoje é a NFS-e avulsa por grupo. **Sugestão**:
  aceitar `service_line_ids` na ponte e diferenciar a dedup por código.

### [NOVO-lev-40] Os termos nunca chegam ao cliente — nem na tela do portal, nem no PDF, nem no hash da assinatura

- **Onde:** a política `anon_public_settings_whitelist` em `app_settings`, contra
  `src/pages/PublicServiceOrderView.tsx` (`termsText`, `:156`) e
  `src/hooks/use-pdf.ts` (o campo `terms`).
- **O quê:** o portal monta os termos a partir de cinco chaves —
  `terms_general`, `terms_warranty`, `terms_cancellation`, `terms_delivery`,
  `terms_responsibilities`. A whitelist do `anon` em `app_settings` libera
  `public_view_%` e uma lista nominal de 25 chaves de empresa e banco.
  **Nenhuma das cinco está nela.**
- **Provado com `set role anon`:** as cinco chaves existem no banco; o `anon`
  enxerga **zero**. Não é erro, é a política funcionando — só que ninguém notou
  que os termos ficaram do lado de fora.
- **É REGRESSÃO, e dá para datar.** A whitelist nasceu em
  `20260723080000_app_settings_anon_whitelist_rls.sql` (S1/A1+A2 do plano de
  otimização, 22–23/07/2026), trocando "o `anon` lê a tabela inteira" por uma
  lista nominal de 25 chaves. O endurecimento estava certo; as cinco de termos
  simplesmente não entraram na lista. As assinaturas provam a data:

  | assinatura | quando | termos guardados |
  |---|---|---|
  | validação técnica de staging | 22/05/2026 | **843 caracteres** |
  | Rodrigo — cliente real | 29/07/2026 | **nenhum** |

  Antes da whitelist os termos chegavam. Seis dias depois dela, o único cliente
  real que assinou pelo portal aceitou um documento sem eles — e o
  `accepted_terms_snapshot` da assinatura dele está vazio, então não há registro
  do que ele aceitou.
- **O que isso produz, em três lugares:**
  1. **A tela do portal** renderiza os termos sob `show.terms && termsText`.
     `public_view_show_terms` está **`true`** no banco — o dono ligou —, e a
     seção nunca aparece, porque o texto vem vazio.
  2. **O PDF que o cliente baixa** sai sem termos, pela mesma razão.
  3. **O hash do documento assinado.** `computeDocumentHash(order, services,
     termsText)` recebe o texto VAZIO no portal. Se o hash existe para provar o
     que foi assinado, ele está provando um documento sem os termos que a empresa
     acha que estão valendo.
- **Por que importa mais que os outros:** os demais achados desta frente erram
  número ou aparência. Este é contratual — garantia, cancelamento, prazo de
  entrega e responsabilidades são exatamente o que se discute quando algo dá
  errado, e o cliente assinou sem nunca tê-los visto.
- **Não é regressão da unificação do PDF:** o portal já se comportava assim antes,
  e a montagem única preserva o comportamento. Apareceu porque, ao ligar
  `showTerms` ao toggle do dono, fui conferir se havia texto para mostrar.
- **Consertar seria:** acrescentar as cinco chaves à whitelist do `anon` — são
  texto que a empresa já publica junto da proposta, não há segredo nelas. Mexer
  em política de `anon` é decisão de segurança, então fica registrado e não
  aplicado. Depois disso vale conferir se o hash de assinaturas já colhidas
  precisa ser recalculado ou anotado.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 09/09/2026** com autorização
  prévia do dono: migration `20260909120000_terms_na_whitelist_anon.sql` recria a
  whitelist com as cinco chaves `terms_*`. Aplicada em produção e **provada com
  `set role anon`** (as 5 chaves legíveis, 400–580 caracteres cada). Fica em
  aberto só a decisão sobre o hash/`accepted_terms_snapshot` das assinaturas já
  colhidas sem termos (Rodrigo, 29/07).

### [NOVO-lev-41] A lista de orçamentos LEGADA ainda manda um link morto por WhatsApp

- **Onde:** `src/pages/QuoteList.tsx:172`, dentro de `handleSendWhatsApp`.
- **O quê:** o link é montado como
  `${origin}/public/service-order/${share_token}`. **Essa rota não existe.**
  A única rota pública registrada é `/view/:token` (`src/App.tsx:157`), e há um
  curinga `path="*"` que leva ao `NotFound` — então o cliente que clica recebe a
  página de "não encontrado".
- **E não é um botão de copiar:** é o disparo de WhatsApp. A mensagem sai pronta
  ("segue o link do seu Orçamento ORÇ-000XX: …") e o link vai quebrado junto.
- **Alguém já sabia, e corrigiu só um lado.** `src/v2/pages/OrdersListV2.tsx:53`
  e `:327` documentam a correção: *"o link wa.me de orçamentos usava
  /public/service-order/ … quebrado que a QuoteList v1 enviava ao cliente"*. A
  V2 foi corrigida; a V1 ficou como estava.
- **Alcance real, medido:** o menu lateral aponta para `/v2/quotes`, e a rota
  `/quotes` passa por `LegadoOuV2` — a tela V1 só aparece para quem optou pelo
  legado ou digitou o caminho. **Não é o caminho do dia a dia**, e por isso o
  defeito sobreviveu tanto tempo.
- **Consertar seria:** uma linha (`/view/`). Mas mexer em tela legada esbarra na
  decisão de data de corte das 19 telas antigas (`MF-AUD-037`), que está aberta:
  se o corte estiver próximo, o certo é apagar a tela, não emendá-la.
- ~~**Não corrigido:** regra 3.~~ **RESOLVIDO em 10/09/2026**: a linha passou a
  montar `/view/${share_token}`. A correção é inócua para a decisão do corte
  (MF-AUD-037): se a tela for apagada, some junto; enquanto existir, não manda
  mais link morto.

### [NOVO-lev-42] O domínio que o cliente recebe serve um build morto — TODO link público está quebrado

- **Onde:** o domínio `hbrmarine.online`, que é o valor de
  `app_settings.app_public_url` e portanto o endereço de todo link de orçamento
  que o sistema manda ao cliente.
- **O sintoma:** abrir qualquer `/view/<token>` mostra **"Documento indisponível
  — TypeError: Failed to fetch"**. Não é RLS, não é token: é erro de REDE, antes
  de qualquer regra ser avaliada.
- **A causa, medida:**

  | o quê | aponta para | estado |
  |---|---|---|
  | `hbrmarine.online` (bundle `index-Bhp72O6g.js`) | `zssewfqhmrlagqbfqsmb.supabase.co` | **não resolve** (curl exit 6) |
  | deploy Vercel mais recente (`index-DOUZwxrm.js`) | `okurngvcodmljjicopdp.supabase.co` | vivo |

  São **builds diferentes**. O domínio serve um build antigo, de antes da troca
  de projeto Supabase, e o projeto daquele build **não existe mais** — o
  navegador nem chega a fazer a requisição.

- **E não é a Vercel que serve o domínio.** `curl -I hbrmarine.online` responde
  `Server: cloudflare`; o deploy da Vercel responde `Server: Vercel` com
  `X-Vercel-Id`. A conta da Vercel tem **um único projeto**, e os deploys de
  produção estão saindo normalmente (o último é de hoje, da `main`). Ou seja: o
  `.online` está sendo servido por outro caminho — Cloudflare Pages ou túnel —
  preso a um build velho.
- **O alcance:** os 31 orçamentos com link público, mais todos os já enviados por
  WhatsApp desde a troca de projeto. Nenhum cliente conseguiu abrir nenhum. O
  ERP não sofre porque quem trabalha nele entra por outro endereço.
- **Por que ninguém viu:** o link sai do sistema e a falha acontece do lado do
  cliente. Quem não abre um orçamento pelo link — e ninguém de dentro abre —
  nunca encontra o erro. É o mesmo cego dos termos (`NOVO-lev-40`): defeito que
  só existe fora da empresa.
- **Existe caminho vivo hoje:** `https://marineflow-erp.vercel.app` responde 200
  e o bundle dele aponta para o projeto certo. Serve de endereço provisório.
- **Consertar seria:** apontar o `.online` para o deploy atual da Vercel (domínio
  na Vercel, ou o Cloudflare como proxy do deploy certo em vez de servir build
  próprio). Enquanto isso não acontece, trocar `app_public_url` faz os links
  NOVOS já saírem funcionando — os já enviados continuam mortos.
- **PARCIALMENTE RESOLVIDO** (conferido 09/09/2026): `app_public_url` **já
  aponta para `https://marineflow-erp.vercel.app`** — links novos nascem
  funcionando. O `.online` continua servindo o build morto (bundle
  `index-Bhp72O6g.js` → `zssewfqhmrlagqbfqsmb`, verificado por curl em 09/09):
  links JÁ ENVIADOS seguem quebrados até o DNS/hospedagem ser reapontado —
  infraestrutura Cloudflare, ação do dono.
## Resoluções da frente NFS-e (19/08/2026)

- **NOVO-nfse-01 RESOLVIDO**: `20260815100000_grandeza_estruturada.sql` renomeada para
  `20260815095900` e versão registrada (as colunas JÁ estavam aplicadas em produção —
  comprovado por information_schema). Mapa versão↔arquivo voltou a ser 1:1 no intervalo.
- **NOVO-nfse-02 RESOLVIDO**: `xml_rps` agora é arquivado junto do primeiro arquivamento
  (`<env>/nfse/<id>-rps.xml`) e baixável (handleArtifact `artifact:'xml_rps'` + botão RPS
  na seção de NFS-e).
- **NOVO-nfse-04 RESOLVIDO**: emitir pela NfseSection também recalcula o
  `invoicing_status` (atualizarInvoicingStatus com aplicáveis derivados dos tipos já
  tentados — mesma aproximação do recompute do servidor).
- NOVO-nfse-03 (prompt de saldo perdido ao navegar) e NOVO-nfse-05 (emissão por grupo de
  código) permanecem abertos, por decisão de escopo.
- **NOVO-nfse-03 RESOLVIDO (19/08)**: o assistente passou a PEDIR para navegar
  (`onAntesDeNavegar(continuar)`); quem o monta na conclusão da OS fecha o diálogo, mostra
  o aviso de saldo armado e só depois executa a navegação para a emissão detalhada. Nas
  listas e na página NFS-e (sem aviso armado) o comportamento é o mesmo de antes.
- Aberto por escopo: só **NOVO-nfse-05** (emissão por grupo de código) — sem demanda
  enquanto a regra da contadora for "tudo 14.01" (todos os verbos resolvem o mesmo código).

### [NOVO-fiscal-02] O desconto da OS não chega às notas — nota emitida em produção com receita a mais

- **Onde:** `supabase/functions/fiscal-emit/index.ts` — a ponte da NFS-e (`:903`,
  `const total = lista.reduce((a, l) => a + Number(l.line_total), 0)`) e a da
  NF-e (`:149-157`, itens montados só com `quantity` e `unit_price`).
- **O quê:** a OS tem **duas camadas de desconto**, e as pontes fiscais só
  enxergam a primeira:
  1. desconto POR LINHA, já embutido em `line_total` (200,00 → 170,00);
  2. desconto DA ORDEM, em `service_orders.discount_amount` — o "Desconto
     Especial" que aparece no PDF.

  A segunda camada **nunca é lida**. Nenhuma das duas pontes consulta
  `discount_amount`, `discount_services_pct` nem `discount_parts_pct`.

- **Provado com a nota REAL, já emitida em produção (NFS-e nº 2, 27/08/2026):**

  | | valor |
  |---|---:|
  | Subtotal serviços (soma dos `line_total`) | 538,33 |
  | Subtotal peças | 192,01 |
  | Desconto da ordem | −230,34 |
  | **Total que o cliente deve** | **500,00** |
  | **NFS-e emitida** | **538,33** |

  A NFS-e saiu com o BRUTO dos serviços. Pela proporção que o próprio sistema
  usa nas parcelas (`discountRatio = grand_total / subtotal` = 500 / 730,34 =
  0,6846), a parcela de serviço seria **368,55** e a de peças **131,45**.
  **R$ 169,78 de receita de serviço declarada a mais.**

  E não é só a NFS-e: se a NF-e da mesma OS for emitida, sairá com 192,01 em vez
  de 131,45. As duas notas somariam **730,34** para uma OS de **500,00** —
  R$ 230,34 de faturamento que não existe.

- **Por que dói mesmo com ISS "-" na nota:** a HBR é Simples Nacional, e o DANFSe
  traz ISSQN apurado em branco porque o imposto sai no DAS. O DAS é calculado
  sobre a RECEITA declarada. Receita inflada em R$ 169,78 vira imposto pago a
  mais, e um número que não bate com o que entrou no caixa.

- **A conta certa já existe no repositório, e a parte fiscal não a usa:**
  `src/lib/quote-deposit.ts` é a lib única do `discountRatio`, e o PDF aplica a
  mesma proporção nas parcelas (`pdf-generator.ts`, cálculo de `installments`).
  Há inclusive uma memória do projeto registrando que "sinal/parcela SEMPRE
  aplica discountRatio". A emissão nasceu por fora dessa regra.

- **Consertar exige uma DECISÃO, não só código:** como repartir o desconto da
  ordem entre as duas notas.
  - **proporcional** (o que o resto do sistema faz): serviços e peças caem na
    mesma razão;
  - **por seção**, usando `discount_services_pct` / `discount_parts_pct` quando
    preenchidos (nesta OS estão os dois em zero, então não ajudam);
  - e, no documento: **abater no valor** ou **declarar o bruto com desconto
    incondicionado** (`vDescIncond` no padrão nacional). O construtor da NFS-e
    hoje não expõe campo de desconto — só `deductions`, que é retenção federal e
    NÃO é a mesma coisa.

- **Nota já emitida:** a NFS-e nº 2 está autorizada em produção. Corrigir o
  código não conserta a nota que saiu — isso é conversa com a contadora
  (substituição/cancelamento dentro do prazo municipal).

- **CORRIGIDO em 27/08/2026 — e por OUTRA sessão, em paralelo** (`95025c6`,
  a partir da OS-00060): `_shared/fiscal/rateio-desconto.ts` rateia o desconto
  global proporcionalmente entre serviços e peças e, dentro das peças, por item.

  Esta sessão chegou de forma independente à mesma correção e, na integração,
  **descartou a própria** em favor da outra. O motivo não foi ordem de chegada:
  a implementação delas aloca o desconto INTEIRO entre os dois documentos,
  enquanto a minha o diluía também nas despesas — e essa fatia **evaporava**,
  fazendo as duas notas somarem MENOS que o cobrado, subdeclarando receita. Elas
  ainda têm guarda de estouro do resíduo por item, que a minha não tinha.

  Fica o registro do desperdício: duas sessões gastaram o mesmo trabalho no mesmo
  bug, e só descobriram na hora do merge. É o custo de trabalhar em worktrees
  paralelos sem um lugar comum onde se anuncia "peguei este achado".

### [NOVO-fiscal-03] Nenhuma nota sai com informações complementares

- **Onde:** NF-e — `supabase/functions/_shared/fiscal/payload-builder.ts:227`
  aceita `additionalInfo` e o converte em `additional_info` → `infCpl` (`:449`),
  mas `buildBodyFromServiceOrder` (`fiscal-emit/index.ts:178`) **nunca preenche o
  campo**. NFS-e — `_shared/fiscal/nfse-payload-builder.ts`,
  `BuildNfsePayloadInput` (`:75`) **não tem campo nenhum** para isso.
- **O quê:** as duas notas emitidas saem com o quadro "INFORMAÇÕES
  COMPLEMENTARES" vazio. Confirmado no DANFSe da NFS-e nº 2: o campo existe no
  layout e vem `-`.
- **Por que importa:** é onde vive o que amarra a nota ao serviço — número da
  OS, condição de pagamento, referência do orçamento, observação da garantia. Sem
  isso, a nota chega ao cliente e à contabilidade sem nenhum vínculo legível com
  o trabalho que a originou; a conciliação passa a depender de alguém lembrar.
- **A assimetria denuncia o esquecimento:** o suporte existe do lado da NF-e,
  pronto e testado, e a ponte da OS simplesmente não passa o valor. É uma linha.
  Do lado da NFS-e falta o campo inteiro — e antes de criá-lo é preciso conferir
  se o provedor (Contora) aceita `infoCompl/xInfComp` do padrão nacional.
- **Consertar seria:** montar o texto na ponte da OS (número da OS, condição de
  pagamento, e o que mais o dono quiser fixo) e passar aos dois construtores.
  Decidir O QUE vai no texto é do dono — é ele que responde pelo que a nota diz.
- **Não corrigido:** regra 3.

### [NOVO-fiscal-04] O campo de desconto da NFS-e depende de confirmação da Contora

- **Onde:** `supabase/functions/_shared/fiscal/nfse-payload-builder.ts` —
  `NfseAmountsInput` (`:62`) e a montagem de `amounts` (`:324`).
- **O quê:** o padrão nacional TEM desconto incondicionado —
  `NFSe/infNFSe/DPS/infDPS/valores/vDescCondIncond/vDescIncond`
  (`docs/nfse-nacional/rn_dps.tsv:394`, regra de rejeição E0431). O construtor da
  NFS-e não expõe campo nenhum para ele: só `deductions`, que é retenção federal
  e entra em outro lugar da conta.
- **Consequência do jeito que ficou:** ao corrigir o NOVO-fiscal-02, a NFS-e
  passou a declarar o valor **LÍQUIDO** em `service_amount`. O valor da nota
  ficou certo — bate com a OS —, mas o documento não mostra que houve desconto:
  o quadro "Desconto Incondicionado" segue em branco, e quem comparar a nota com
  o orçamento vê só um valor menor, sem a explicação. Foi mitigado pondo a frase
  do desconto na discriminação dos serviços, que comprovadamente imprime.
- **Por que não foi resolvido direito agora:** o construtor emite JSON para a
  **Contora**, não XML nacional. O nome do campo dela para `vDescIncond` não está
  documentado no repositório — e um nome errado é ignorado em silêncio pelo
  provedor, o que devolveria a nota pelo valor BRUTO. Ou seja: o palpite tem como
  pior caso exatamente o bug que acabou de ser corrigido.
- **Consertar seria:** perguntar à Contora o campo de desconto incondicionado da
  NFS-e (no mesmo chamado já aberto), expor `unconditionalDiscount` em
  `NfseAmountsInput`, e passar a declarar **bruto + desconto** em vez de líquido.
  A conta já está pronta: `ratearDescontoGlobal` (`_shared/fiscal/rateio-desconto.ts`)
  devolve `descontoServicos`.
- **Não corrigido:** depende de resposta de terceiro.

### [NOVO-fiscal-05] Dois smoke tests falham de forma alternada, sem mudar o código

- **Onde:** `src/pages/NfsePage.smoke.test.tsx` e
  `src/components/fiscal/VerbosFiscaisGrid.smoke.test.tsx`.
- **O quê:** as duas suítes falham de forma **não determinística**. Quatro
  execuções na mesma máquina, em 27/08/2026:

  | execução | código | VerbosFiscaisGrid | NfsePage | NfseSection |
  |---|---|---|---|---|
  | 15 arquivos juntos | com a correção | 4 falhas | 3 falhas | passa |
  | 2 arquivos | **sem** a correção | 4 falhas | passa | — |
  | NfsePage sozinha | com a correção | — | passa | — |
  | 2 arquivos | com a correção | passa | 3 falhas | — |
  | 16 arquivos juntos | pós-merge | 5 falhas | **passa** | **4 falhas** |

  O conjunto que falha **muda a cada execução**, e na última entrou um arquivo
  que nunca havia falhado (`NfseSection`) enquanto saiu um que falhava
  (`NfsePage`). Todos os 206 testes de lógica pura passam em todas as execuções;
  só os `.smoke.test.tsx` (jsdom + `user-event`) alternam. A falha típica é
  `The element to be cleared could not be focused` — sintoma de timing no jsdom,
  não de asserção errada.
- **Por que importa:** um teste que falha sem relação com o código é pior que
  teste nenhum. Ele treina quem lê a saída a ignorar vermelho, e o dia em que a
  falha for real ela passa despercebida. Aqui custou quatro execuções e um
  `git stash` só para provar que a correção fiscal não tinha causado nada.
- **Agravante de ambiente, que pode ser a causa:** a máquina está **sem pagefile
  configurado**, com 14,8 GB de 16 GB de commit em uso. O `tsc -b` inteiro nem
  completa (`FATAL ERROR: Zone Allocation failed`, exit 134), e o vitest só roda
  com `--no-file-parallelism --pool=forks --poolOptions.forks.singleFork`. Sob
  essa pressão, `user-event` perde corrida de foco. Restaurar o pagefile (item já
  pendente da crise de disco de 25/08) pode fazer as duas suítes voltarem ao
  normal — e é o primeiro teste a fazer antes de mexer nos testes.
- **Não corrigido:** regra 3, e a causa mais provável é ambiente, não código.

### [NOVO-fiscal-06] Seis serviços sem alíquota de ISS efetiva emitem com zero

- **Onde:** `v_services_fiscal_efetivo.iss_rate_efetivo`; a ponte usa
  `fiscal.issRate ?? null` e o construtor faz `iss_rate: Number(s.issRate ?? 0)`.
- **O quê:** 268 dos 274 serviços têm alíquota efetiva de **3%**, herdada dos 10
  verbos (`service_fiscal_verbs.default_iss_rate = 3`). Seis não têm nenhuma, e
  para eles a nota sai com `iss_rate: 0` — não com o padrão, com **zero**:

  | serviço | usos em OS |
  |---|---:|
  | SUBSTITUIÇÃO DE FONTE CONVERSOR DE TENSÃO | 1 |
  | Serviço de Substituição de Claraboia de Teto | 1 |
  | Mão de obra — acumulador de pressão e caixa coletora | 1 |
  | REPARO DE VAZAMENTO CLARABOIA DE TETO | 1 |
  | REPARO DE GELADEIRA 12V | 1 |
  | INSTALAÇÃO DE CONVERSOR DE ENERGIA STARLINK | 1 |

  Todos são serviços reais, cada um já usado numa ordem.
- **Por que passa despercebido:** a HBR é Simples Nacional e o ISS sai no DAS, de
  modo que o DANFSe traz o ISSQN apurado em branco de qualquer jeito. Uma nota
  com alíquota 0 e uma com 3% ficam visualmente iguais para quem confere.
- **O outro lado do mesmo problema:** a Contora informou em 06/09/2026 que o
  cadastro deles tem `nfse_iss_rate_default = 6`. Enquanto o ERP mandar
  `iss_rate` em toda nota, o padrão deles não é usado; no dia em que o campo
  faltar no payload, a nota sai com **6%** — o dobro — e a Sefin autoriza sem
  reclamar. Ou seja: falta a alíquota e o resultado é 0% ou 6%, nunca o correto.
- **Consertar seria:** dar verbo (ou alíquota própria) aos seis serviços, e o
  construtor recusar emissão com alíquota ausente em vez de mandar zero.
- **Não corrigido:** regra 3, e a alíquota correta é decisão da contadora — a
  Contora está aguardando a confirmação de 3% desde 19/08.

### [NOVO-planos-front-01] Prospecção › Orçamentos Pendentes manda WhatsApp ao cliente pelo whatsapp-send-text cru

- **Onde:** `src/pages/ActiveProspectingPage.tsx` (aba Orçamentos Pendentes, `handleSend` →
  `useSendWhatsAppText` → edge `whatsapp-send-text`).
- **O quê:** o texto gerado pela IA vai direto ao cliente, sem conferir `clients.opt_out_whatsapp`,
  sem guarda de horário (compliance-guard / janela útil), sem respeitar o modo de teste
  (`wa_test_mode`) e sem registrar em `ai_comms_log`. É o mesmo defeito que a spec dos planos de
  manutenção mandou corrigir na aba Revisões preventivas — corrigido lá em 07/10/2026 (envio pelo
  fluxo com pendência + "sim" do dono); a aba de orçamentos ficou como estava.
- **Consertar seria:** enviar pelo mesmo fluxo de pendência (ex.: `send_whatsapp_message` do
  assistente, que pede confirmação) ou pela fila com as guardas, como a R15.
- **Não corrigido:** fora do escopo da frente TELAS dos planos (regra 3).

### [NOVO-agenda-01] OS `open` não reserva estoque — duas OS abertas "enxergam" a mesma peça

- **Encontrado em:** Agenda de Produção, Fase 0 (conferência de 23/10/2026, base 5455f7e5).
- **Onde:** `recompute_product_reservations(_product)` (`supabase/schemas/producao/05-funcoes.sql:8897-8915`).
  O `reserved_quantity` de cada produto soma as peças das OS com status em
  `('approved','scheduled','in_progress','awaiting_parts','awaiting_client','reopened')`.
- **O quê:** `open` não está na lista. Hoje `open` é o caminho normal de uma OS nova (13 de 19
  conversões ORÇ→OS caíram em `open`), então a peça de uma OS aberta não fica reservada: duas OS
  `open` com a mesma peça veem o mesmo saldo livre, e a necessidade de compra de cada uma não
  conta a outra. A lista também traz `reopened`, que não existe no CHECK de `service_orders.status`
  (entrada morta, sem efeito).
- **Por que não foi corrigido agora:** pôr `open` na lista muda `reserved_quantity` de todo o
  estoque de uma vez (e, com ele, o "disponível" de toda tela, do assistente e do motor de compras).
  É decisão própria, com medição antes/depois, não conserto da Fase 0 (regra 3 do repo).
- **Coerência mantida de propósito:** a correção da "reserva própria" do P5 da Fase 0 (descontar a
  reserva da própria OS) usa exatamente a MESMA lista de status, para o desconto nunca tirar o que a
  reserva não pôs.
- **Consertar seria:** acrescentar `open` (e tirar `reopened`) à lista, recalcular as reservas de
  todos os produtos numa migration e conferir com `f16`/`f06` que nenhuma falta nova aparece sem
  motivo.

### [NOVO-agenda-02] `.upsert(...).catch(() => null)`: o técnico nunca era vinculado ao agendar pelo assistente (D8b)

- **Encontrado em:** Agenda de Produção, Fase 0 (conferência de 23/10/2026, base 5455f7e5).
- **Onde:** `schedule_service_order` (`supabase/functions/_shared/ai/tools/service-orders.ts`, antigo
  `:1003-1006`) e `approve_quote_full`, passo 3 (`flow-macros.ts`, antigo `:202-204`).
- **O quê:** o builder do PostgREST só implementa `.then` (é PromiseLike): não tem `.catch`. Provado
  com `deno eval` no `supabase-js@2.45.0` da edge e no postgrest-js do node_modules, os dois com
  `typeof b.catch === 'undefined'`. Com técnico, a tool gravava a data e o status e depois lançava
  `TypeError: ... .catch is not a function`: o vínculo em `service_order_technicians` nunca era
  gravado, o assistente recebia "falhou" de algo que já estava meio feito, e no `approve_quote_full`
  o passo saía "agendamento ✖" com o status já forçado.
- **Corrigido no P2 da Fase 0:** `vincularTecnico` (`service-orders.ts`) lê o `{ error }` do upsert e
  devolve um aviso (`aviso_tecnico` na tool, `aviso` no passo, que fica ✔). Testes com banco falso
  sem `.catch`, como o real: `field-ops-agenda_test.ts` e `flow-macros_test.ts`.

### [NOVO-agenda-03] "Hoje" do `get_situation_overview` em UTC: depois das 21 h, a cobrança de hoje já era "vencida"

- **Encontrado em:** Agenda de Produção, Fase 0 (conferência de 23/10/2026, base 5455f7e5).
- **Onde:** `supabase/functions/_shared/ai/tools/overview.ts` (antigo `:17,38,155`): `hojeIso` e `em7`
  saíam de `toISOString().slice(0, 10)`.
- **O quê:** a Edge Function roda em UTC. Entre 21 h e meia-noite de Brasília o "hoje" já era
  amanhã: a cobrança que vence hoje entrava em "cobranças vencidas" (com um dia de atraso a mais),
  e o "a pagar em 7 dias" andava um dia. Junto com o D6: a "agenda de hoje" do mesmo panorama lia o
  dia em UTC (`T00:00:00` sem fuso) e só pela data de início.
- **Corrigido no P2 da Fase 0:** `hojeIso` vem de `diaBR` (`pdf/datas.ts`), `em7` de `somarDiasAoDia`,
  `dias_atraso` é a diferença entre dias de calendário, e a agenda de hoje usa `dayRangeBRT()` com
  interseção (`filtroQueCruza`). Testes com `FakeTime` às 22:00 de Brasília em `overview_test.ts`.

### [NOVO-agenda-04] `condicao-pagamento_test.ts` não passa na checagem de tipos do Deno

- **Encontrado em:** Agenda de Produção, Fase 0, P5 (24/10/2026), rodando `deno test` na pasta
  `supabase/functions/_shared/ai/` COM a checagem de tipos.
- **Onde:** `supabase/functions/_shared/ai/tools/condicao-pagamento_test.ts:70-72`: o `PRESETS` do teste
  tem `tipo: string` e `acharPreset` pede `DepositInstallment[]` (`tipo: "prazo" | "aprovacao" | "entrega"`).
- **O quê:** TS2345 três vezes. O CI não pega porque o `test:edge` roda com `--no-check` e o `check:edge`
  só checa os `index.ts`, e a execução passa (970 testes da pasta, 0 falha). O efeito é que quem roda
  `deno test` sem `--no-check` na pasta, como manda o cabeçalho de vários testes, recebe "Type checking
  failed" e não vê o resultado de nenhum teste.
- **Não corrigido** (regra 3): fora do escopo do P5. O conserto é tipar o `PRESETS` do teste (`as const`
  nos `tipo` ou anotar `Preset[]`).

### [NOVO-agenda-05] OS-00104: duas linhas de texto livre escondem peça — a OS não fica "pronta" só porque o compressor chegou

- **Encontrado em:** Agenda de Produção, Fase 1 (conferência de 23/10/2026, SELECT `g05_textolivre`; produção = 5455f7e5).
  Reconferido no P3 (24/10/2026, `p3b_embutidas`): a regra pergunta em 2 linhas da OS-00104, 3 da OS-00100 e 7 da OS-00032.
- **Onde:** OS-00104 (Flávio), linhas de serviço sem catálogo: "Conversão do sistema de refrigeração para 12V — Refrigerador
  Consul CRC28FB" (unidade `unit`, R$ 2.500; o compressor está dentro) e "Substituição da tampa da boia (valor a definir —
  pendente análise de tempo e cotação da peça)" (R$ 0).
- **O quê:** depois da Fase 0 (`20261024150200`, "conversão" é serviço) a primeira linha deixou de ser material de compra, e a
  segunda nunca foi. Nenhuma das duas entra na conta de compra, mas as duas têm peça. Sem cuidado, o compressor chegando (OC-00004)
  deixaria a OS "pronta" com a tampa da boia e o que mais o refrigerador pedir ainda por comprar.
- **Tratado no P3** (regra "tem peça embutida?", `os_prontidao`, migration `20261024160400`): linha de texto livre que não entra na
  compra e vale >= `agenda_config.peca_embutida_acima` (R$ 1.000), ou que o classificador lê como material com unidade que não é
  `unit`, ou que cita peça/material, vira a pergunta 'tem peça embutida em "Conversão do sistema…" ou "Substituição da tampa…"?'
  (dono, trava). Some quando o dono responde pela linha ou diz "não tem (mais) peça a comprar". Prova:
  `supabase/tests/agenda_fase1_prontidao.sql` (E4, F6, F7). Risco aceito: a OS-00032 (Kalmar) gera 7 perguntas, mas está esperando
  o cliente e não entra no bloco do dono.

### [NOVO-agenda-06] OC-00004 com fornecedor sem cidade nem UF: a previsão do compressor da OS-00104 é desconhecida

- **Encontrado em:** Agenda de Produção, Fase 1 (conferência de 23/10/2026, SELECT `g15_oc4`; produção = 5455f7e5).
- **Onde:** a OC-00004 (rascunho de 13/10/2026, da OS-00104, "Compressor 12V de geladeira SS65", 0 de 1
  recebido, sem `expected_date`) aponta para o fornecedor "Mateus Honório", cadastrado sem cidade e sem UF.
- **O quê:** sem cidade nem UF não há classe de fornecedor (local, SC/PR, outro estado, marketplace), e sem
  classe não há prazo típico. Com a sincronização do material (P2) a linha do compressor nasce `a_caminho`,
  fonte `oc`, SEM previsão (a OC não tem `expected_date`). Na prontidão (P3) isso é nível D sem data: a
  pergunta certa ao dono é "o compressor (pedido em 13/10) chegou?", nunca uma data inventada.
- **Não corrigido** (só registro, como pede a spec): é dado de cadastro. Completar a cidade/UF do fornecedor
  ou a previsão na OC dá a data; o dono dizer "chegou" ou "chega dia X" (P5) também resolve.

### [NOVO-agenda-07] Dois cadastros "Kamell": o Cerbo GX da OS-00112 aponta para o de Vila Velha/ES (prazo de outro estado)

- **Encontrado em:** Agenda de Produção, Fase 1 (conferência de 23/10/2026, SELECTs `g06_parts`, `g09_parts_forn` e
  `g08_suppliers`; produção = 5455f7e5).
- **Onde:** `suppliers` tem "KAMELL COMERCIO GLOBAL LTDA" (Vila Velha/ES) e "Kamell Comercio Global" (Itajaí/SC). O produto
  "CENTRAL DE CONTROLE CERBO GX VICTRON ENERGY…" (peça da OS-00112) tem `products.supplier_id` = o de ES.
- **O quê:** pela classe do fornecedor (`_agenda_classe_do_fornecedor`, P3) o de ES é "outro estado" (4 dias úteis) e o de Itajaí é
  "entrega local" (1). A prontidão do Nelson diz "comprando hoje, o Cerbo chega por volta de qui 29/10" — se a compra for no de
  Itajaí, chega antes. Com dois cadastros da mesma empresa, a data depende de qual dos dois está no produto.
- **Não corrigido** (só registro, como pede a spec): é dado de cadastro e decisão do dono (juntar os dois, ou trocar o fornecedor do
  produto). Quando o dono disser "compro na Kamell daqui" (P5, `material_informar` com fornecedor), o fato dele vence o do produto.

### [NOVO-agenda-08] `my_agenda` engolia o erro dos vencimentos: falha virava "nada a receber/pagar hoje"

- **Encontrado em:** Agenda de Produção, Fase 1 (conferência de 23/10/2026; a spec da fase o chamou de "NOVO-agenda-04",
  número que já era do achado do `condicao-pagamento_test.ts`, da Fase 0 — por isso 08).
- **Onde:** `supabase/functions/_shared/ai/tools/agenda.ts`, `my_agenda`, bloco de admin e financeiro (antigo `:431-437`): as
  leituras de `receivables` e `payables` com vencimento no dia não olhavam o `error`.
- **O quê:** com o PostgREST respondendo erro (permissão, coluna, tempo esgotado), `data` vem nulo e a resposta dizia
  `a_receber: []` e `a_pagar: []` — "nada vence hoje" sem ter lido nada. As outras três leituras da mesma tool já subiam o
  erro desde a revisão de 23/10. E o 5º bloco da agenda de produção ("Outras pendências", `agenda_o_que_fazer`, migration
  `20261024160500`) conta pela MESMA regra: as duas respostas têm de concordar, e uma delas não pode mentir em silêncio.
- **Corrigido no P5 da Fase 1:** `if (erroReceber) throw erroReceber;` e `if (erroPagar) throw erroPagar;`. Testes em
  `supabase/functions/_shared/ai/tools/field-ops-agenda_test.ts` (erro em `receivables` e em `payables`, para admin e
  financeiro, lança; sem erro, os vencimentos saem com o saldo).

### [NOVO-agenda-09] A R2 ("OS em andamento parada") engolia o erro de leitura: falha virava "nenhuma OS parada" e a tarefa sumia

- **Encontrado em:** Agenda de Produção, Fase 2 (conferência de 24/10/2026 no código, HEAD 133d4838).
- **Onde:** `supabase/functions/task-automations/rules.ts`, `r2.find` (antigo `:241-247`) e `r2.isResolved` (antigo
  `:263-266`): `const { data } = await db.from('service_orders')…` sem olhar o `error`.
- **O quê:** com o PostgREST respondendo erro (tempo esgotado, permissão, coluna), o `find` devolvia `[]` — "nenhuma OS
  parada", indistinguível do caso legítimo — e o `isResolved` lia `data` nulo e devolvia "OS não existe mais": a tarefa viva
  era FECHADA sozinha com a OS parada de pé. A R1 e a R16 já lançavam desde 23/10 (Fase 0); a R2 tinha ficado para trás.
- **Corrigido no P3 da Fase 2:** `if (error) throw error;` no `find` e no `isResolved` (o motor registra a falha da regra na
  rodada e mantém a tarefa viva). Junto, a R2 passa a sair com a vigia ligada (`agenda_config.modo_vigia = 'ligado'`): quem
  pergunta "parou?" é a vigia da agenda, pela última evidência (diária, dia feito ou início), uma vez só. Testes em
  `supabase/functions/task-automations/rules_test.ts` ("R2: erro de leitura lança no find e no isResolved").

### [NOVO-agenda-10] A OC criada a partir da OS passava a OS EM ANDAMENTO para "aguardando peças"

- **Encontrado em:** Agenda de Produção, Fase 2 (conferência de 24/10/2026 no código, HEAD 133d4838).
- **Onde:** os três caminhos que criam OC a partir da OS — `supabase/functions/_shared/ai/tools/purchasing.ts`
  (`create_purchase_order_from_so`, antigo `:204-208`), `src/hooks/use-purchase-orders.ts` (`useCreatePOFromOS`, antigo
  `:291-296`, no alerta de estoque da OS; `useCreatePOsFromShortages`, antigo `:386-391`, nas necessidades de compra). Os três
  faziam `update({ status: 'awaiting_parts' })` com `.in('status', ['open', 'in_progress', 'approved', 'scheduled'])`.
- **O quê:** comprar uma peça que faltou no meio do serviço regredia a OS que já tinha começado: "em andamento" virava
  "aguardando peças", o check-in ficava, e a tela, a R2 ("OS parada") e o Secretário passavam a tratar a OS como se não tivesse
  começado. Pela regra do plano (§4.7) "em andamento" só sai por "parou" dito pelo dono (com o motivo) ou pela conclusão. Os
  hooks da tela também não olhavam o erro do UPDATE: se ele falhasse, o toast dizia "OS movida para Aguardando Peças" assim
  mesmo.
- **Corrigido no P4 da Fase 2:** os três passam pela porta única de status (`os_transicionar_status`, via `oc`, migration
  `20261025100100`): de aberta, aprovada ou agendada a OS vai para "aguardando peças"; em andamento ela SEGUE em andamento (a
  porta responde "A OS segue em andamento; a compra foi registrada.", ok e sem mudar) e a OC é criada do mesmo jeito; aguardando
  o cliente fica como estava (era assim antes). A OC já criada nunca vira "erro ao criar a OC" por causa do status: falha na
  porta vira aviso (o toast de aviso na tela, `aviso_status` no assistente). Testes em `src/hooks/use-purchase-orders.test.ts` e
  `supabase/functions/_shared/ai/tools/compras-ciclo_test.ts`; o grep de `src/test/porta-unica-status.test.ts` impede a volta do
  UPDATE direto. **Muda o que o dono vê:** a OC de uma OS em andamento não a move mais para "aguardando peças" (vai no
  `fase2-oks.md`).

### [NOVO-agenda-11] O formulário da OS devolve a data cortada no minuto: com a agenda automática ligada, uma data com segundos travaria o salvar

- **Encontrado em:** Agenda de Produção, Fase 2, pacote P1 (conferência de 24/10/2026 no código, HEAD 133d4838; SELECT
  `p1f2_segundos` em produção, 24/10).
- **Onde:** `src/components/ServiceOrderForm.tsx:713-714` (a carga: `isoParaInputLocal`) e `:899-900`/`:928-929` (o salvar e o
  salvamento automático `montarPayload`: `inputLocalParaIso`), com `src/lib/datetime-local.ts:15-28`. O campo é
  `datetime-local` (`general-sections.tsx:352-355`), que só guarda até o minuto.
- **O quê:** o formulário SEMPRE manda `scheduled_start_at`/`scheduled_end_at` no payload, inclusive no salvamento automático a
  cada campo digitado. Uma data gravada com segundos ou milésimos (08:00:30) volta como 08:00:00: para o banco o valor MUDOU.
  Com `modo_proposta = 'ligado'`, o gatilho `trg_so_datas_pela_agenda` (migration `20261025100100`) recusa mudar a data fora da
  porta — e o salvar da OS falharia sem o dono ter mexido na data.
- **Hoje:** nenhuma OS em produção tem data com segundos (0 em 15 OS com data, de todos os status). O espelho da agenda só
  grava hora cheia de turno (08:00, 12:00, 13:00, 17:00), que faz a ida e volta sem perda. O risco é um caminho antigo gravar
  data com segundos antes de passar pela porta (o `schedule_service_order` e a `approve_quote_full` recebem ISO de fora; P4
  os leva para a porta).
- **Não corrigido** (só registro, como pede a spec): o formulário é da sessão da ficha do cliente (não editar
  `ServiceOrderForm.tsx` nem `general-sections.tsx`). A frase do gatilho diz ao dono o que fazer ("diga na conversa… ou use
  Agendar na tela da Agenda"). O certo, na Fase 3 com a sessão da ficha: o formulário deixa as datas só leitura em `ligado` e
  não as manda no payload.

### [NOVO-agenda-12] `get_agenda_conflicts` não enxerga a equipe da agenda: o Roberto tem login desativado e o João não tem login

- **Encontrado em:** Agenda de Produção, Fase 2, pacote P1 (conferência de 24/10/2026; SELECT `p1f2_logins_equipe` em produção,
  24/10).
- **Onde:** `supabase/schemas/producao/05-funcoes.sql:7112-7136` (`get_agenda_conflicts`): procura o choque pelo login
  (`agenda_tasks.assignee_user_id` e `service_order_technicians.user_id`).
- **O quê:** a equipe que trabalha é cadastro de pessoa (`payees`), não login. Em produção: o Roberto (27 diárias desde 01/09)
  tem um login de técnico ligado ao cadastro, mas DESATIVADO; o João (12 diárias) não tem login; o Mickael, idem ao Roberto.
  A tela de agendar só oferece login ativo como técnico (`src/hooks/use-agenda.ts:141-144`, `.eq('active', true)`), então o
  choque do Roberto e do João nunca aparece ali. (A spec dizia
  que o Roberto "não tem login"; tem, desativado — o efeito é o mesmo.)
- **Com a Fase 2:** o choque de quem trabalha é barrado no banco pela EXCLUDE `sem_choque_vigente` de `agenda_alocacoes`, por
  `payee_id`, com ou sem login (migration `20261025100000`, provada em `agenda_fase2_base.sql`, seção E). A policy de leitura
  das alocações deixa o técnico ver os próprios meio-dias pelo cadastro ligado ao login ATIVO (`_agenda_payees_do_login`): o
  Roberto passa a ver os dele quando o dono reativar o login.
- **Não corrigido no P1** (só registro): `get_agenda_conflicts` ganha o ramo das alocações e do dono (`payees.app_user_id`) no
  P5 (migration `20261025100500`, mesma assinatura). Reativar o login do Roberto é decisão do dono.
- **P5 (24/10/2026, migration `20261025100500`, NÃO APLICADA):** `get_agenda_conflicts` recriada com a mesma assinatura e a
  mesma ACL (authenticated, service_role; sem anon): a OS com alocação vigente ocupa só os períodos das alocações dela (o turno,
  não a janela corrida — a OS-00104 com janela de 06 a 08/10 e alocação só na manhã de 07/10 dá conflito só das 08 às 12 de
  07/10); o ramo novo `alocacao` traz os meios-dias do payee ligado ao login em OS em que ele não é técnico (é por aí que o dono
  aparece, pelo payee sócio). O "o que o Roberto faz amanhã?" (`agenda_dia_da_pessoa`) e a `my_agenda` leem o plano pelo payee,
  com ou sem login. Provado em `supabase/tests/agenda_fase2_leituras.sql` (C1–C4). O aviso da tela (`conflictMessage`) cita a
  OS uma vez só quando ela ocupa dois turnos.

### [NOVO-agenda-20] O snapshot de produção é de 06/10: corpo de função copiado dele pode estar velho

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026 no código, HEAD 195a73f5).
- **Onde:** `supabase/schemas/producao/README.md:3` (gerado em 2026-10-06 19:51 UTC); a bancada da agenda
  (`scripts/bancada-agenda/bancada.mjs`) sobe as tabelas e as funções de produção a partir dele.
- **O quê:** tudo o que uma migration aplicada depois de 06/10 mudou não está no snapshot. Uma função recriada a partir do
  snapshot desfaria em silêncio a correção mais nova (e a bancada passaria, porque ela também lê o snapshot).
- **Regra da Fase 3:** todo corpo copiado sai da **definição mais nova** — a migration de maior timestamp que define a função —
  e a mudança é marcada `-- FASE 3:`. Conferido no P1 (24/10) para as funções que a Fase 3 recria ou que a bancada passa a
  carregar: `_agenda_perguntas_antes` e `_agenda_acoes_so_desfaz` só existem em `20261025100000` (de lá saiu o corpo);
  `_e_concordancia`, `wa_normalize_phone`, `registrar_diaria`, `periodo_esta_fechado`, `bloqueia_lancamento_em_periodo_fechado`,
  `valida_recebivel_coerente`, `sync_service_order_payment_status`, `sync_balance_due_on_completion`,
  `sync_commission_on_so_complete` e `handle_quote_deposit_payment` não têm migration depois do snapshot (a mais nova da
  última é `20261003210000`, igual ao snapshot). O acerto de diárias (`20261006220000`, posterior ao snapshot) entra na bancada
  aplicado inteiro, uma vez, como está em produção (`MIGRATIONS_DEPOIS_DO_SNAPSHOT`).
- **Só registro.** Regenerar o snapshot (`node scripts/snapshot-producao.mjs`) depois de aplicar as Fases 1 a 3 tira a dúvida
  para as próximas fases.

### [NOVO-agenda-22] Concluir uma OS que só tem o sinal não cobra o saldo da condição

- **Encontrado em:** Agenda de Produção, Fase 3, pacote P1 (SELECT `p1_presets` e `p1_sinal_sem_saldo` em produção, 24/10/2026).
- **Onde:** a regra dos recebíveis da conclusão, `src/lib/completion-receivables.ts:46-51` (idempotência: "se a OS já tem
  QUALQUER recebível vivo, o financeiro dela já existe"), que o P2 porta para o banco com paridade.
- **O quê:** o caminho do sinal de hoje (`register_deposit_and_convert`) grava a entrada E o saldo; mas há OS com o sinal
  lançado sem o saldo (sinal antigo ou lançado à mão). Na conclusão, o sinal conta como "recebível vivo" e nada mais nasce: o
  saldo da condição nunca vira cobrança. Em produção, em 24/10, duas OS ativas estão assim:
  - **OS-00069 (Vanderlei):** condição "50% mão de obra + 100% materiais antecipados" (saldo = 50% do serviço na entrega),
    sinal pago R$ 4.500,00, total R$ 9.008,99, nenhum outro recebível;
  - **OS-00104 (Flávio):** sinal pago R$ 2.070,00, total R$ 2.760,00, condição com parcela na entrega, nenhum outro recebível.
  Concluídas assim, só a OS-00110 (o sinal de R$ 5.600,00 cobriu o total: nada ficou sem cobrar).
- **Não corrigido no P1** (só registro). É do P2 decidir com a paridade: a regra da tela é a de hoje e o replay das 21
  conclusões é por classe; mudar a idempotência ("o sinal sozinho não é o financeiro inteiro quando a condição tem saldo") muda
  o que a tela faz e precisa do OK do dono. Enquanto isso, a fixture da Fase 3 dá ao Vanderlei o saldo na entrega que o
  caminho do sinal de hoje gravaria. **Para o dono:** conferir o saldo do Vanderlei e do Flávio antes de concluir.

### [NOVO-agenda-14] O técnico que conclui pela tela não gera cobrança: a RLS barra e o erro é engolido

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026 no código, HEAD 195a73f5).
- **Onde:** `src/hooks/use-service-orders.ts:327-348` (a conclusão chama `ensureCompletionReceivables` num `try/catch` que só
  faz `console.error`); `supabase/schemas/producao/08-politicas-rls.sql:667-678` (INSERT em `receivables` só para
  admin/financeiro).
- **O quê:** quando quem conclui é o técnico, o INSERT das cobranças da condição é recusado pela RLS, o erro some e o UPDATE do
  status segue: a OS fica concluída sem nada a receber (o D7 por outro caminho).
- **Corrigido no banco (P2, migration `20261026100100`, NÃO APLICADA):** a porta (`os_transicionar_status`, security definer)
  cria as cobranças e grava a saída na mesma transação, para admin/financeiro e para o técnico da OS; erro = nada muda e o texto
  diz por quê. Provado em `supabase/tests/agenda_fase3_conclusao.sql` (C05). A tela passa a chamar a porta no P3.

### [NOVO-agenda-15] A conversão ORÇ→OS não mantém o número fora da tela

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026).
- **Onde:** `handle_quote_deposit_payment` (corpo mais novo em `20261003210000_sinal_pago_aprova_orcamento.sql`, igual ao
  snapshot): converte o orçamento pelo sinal pago sem trocar o prefixo; `supabase/functions/_shared/ai/tools/service-orders.ts:830-840`:
  o assistente converte com um número NOVO (`next_document_number`). A tela (`use-service-orders.ts:296-317`) e
  `register_deposit_and_convert` trocam só o prefixo.
- **Corrigido (P2, migration `20261026100100`, NÃO APLICADA):** a porta converte trocando só o prefixo (ORÇ-00119 → OS-00119),
  com `converted_to_os_at` e `original_quote_amount` gravados uma vez, e aplica aprovada → X na mesma chamada;
  `handle_quote_deposit_payment` recriada troca o prefixo (se o número novo já for de outra OS, fica o de agora: o pagamento
  nunca quebra) e guarda o valor orçado. O assistente passa pela porta no P3. O dado da ORÇ-00070 fica com o dono (ver
  NOVO-agenda-23: foi a assinatura, não o sinal, que a tirou do rascunho).

### [NOVO-agenda-19] `receivables` não tem índice único por OS: a idempotência da conclusão era só do app

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026).
- **Onde:** `supabase/schemas/producao/04-indices.sql` (nenhum único em `receivables(service_order_id, …)`);
  `src/lib/completion-receivables.ts` (a checagem "já tem recebível vivo" é uma leitura antes do INSERT, sem trava).
- **O quê:** duas conclusões ao mesmo tempo (dois cliques, duas abas) podiam criar o plano duas vezes.
- **Corrigido na porta (P2):** `os_transicionar_status` trava a OS (`for update`) antes de conferir e criar; a segunda chamada
  espera e encontra a OS concluída ("já está concluída"). Concluir duas vezes = um conjunto de cobranças (teste C02). A tela
  antiga continua sem trava até o P3 trocá-la pela porta.

### [NOVO-agenda-21] A parcela "na entrega" vence no dia UTC da saída

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026).
- **Onde:** `sync_balance_due_on_completion` (`supabase/schemas/producao/05-funcoes.sql:11313-11338`):
  `v_due := COALESCE(NEW.check_out_at::date, CURRENT_DATE)` no fuso da sessão (UTC no Supabase).
- **O quê:** uma conclusão depois das 21h de Brasília faz a parcela "na entrega" (e a cobrança dela em `collections`) vencer
  no dia seguinte. A emissão fica no dia certo.
- **Só registro (paridade intencional com a tela):** a porta não mexe no gatilho; o teste C10 de
  `agenda_fase3_conclusao.sql` documenta o comportamento (concluída às 21h30 de qui 29/10, o saldo vence sex 30/10) e o texto
  ao dono diz a data verdadeira (lida depois do gatilho). Corrigir muda vencimentos de cobranças já existentes: é decisão do
  dono (lista dele).

### [NOVO-agenda-23] Em produção a assinatura do cliente APROVA, não conclui — e aprova sem converter

- **Encontrado em:** Agenda de Produção, Fase 3, pacote P2 (SELECT `i07_assinatura_status` e `i08_assinatura_conversao` em
  produção, 24/10/2026).
- **Onde:** `supabase/functions/submit-signature/index.ts:174-193` (o status depois de assinar vem de
  `app_settings.signature_status_after`, padrão `completed`). Em produção o valor é **`approved`**.
- **O quê:** a spec da Fase 3 (NOVO-agenda-13) supunha que a assinatura concluía sem saída e sem cobrança. Com `approved`, o
  que acontece é outra coisa: a assinatura de um orçamento muda o status para aprovada **sem converter** (o número fica ORÇ- e
  `converted_to_os_at` fica nulo, e a tela, que só converte "na 1ª saída do rascunho", nunca mais converte). É o caso da
  **ORÇ-00070**: assinada em 29/07 às 11:45, nunca convertida, sem sinal, concluída com o número de orçamento (o "saldo final"
  foi lançado à mão um minuto depois da assinatura). E numa OS em andamento, a assinatura a voltaria para aprovada.
- **Encaminhado no P2:** a porta aceita a assinatura (via `assinatura`, sem login, sem autor) também como **conversão**:
  orçamento → aprovada troca o prefixo e grava a conversão (teste V07); numa OS em andamento a regra de sempre vale (não volta
  para aprovada). O P3 passa `submit-signature` pela porta. Ver também NOVO-agenda-15 (o sinal pago).
- **Para o dono:** trocar o número da ORÇ-00070 para OS-00070 é dado (operacional); e confirmar se `signature_status_after`
  deve continuar `approved` (a assinatura do cliente vale como aprovação do orçamento, não como conclusão).

### [NOVO-agenda-13] A assinatura do cliente mudava o status da OS por fora da porta

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026; o que acontece em produção está no NOVO-agenda-23).
- **Onde:** `supabase/functions/submit-signature/index.ts:174-193` — o status de `app_settings.signature_status_after` (padrão
  `completed`; em produção `approved`) ia no mesmo UPDATE da assinatura.
- **O quê:** com `completed`, a OS ficava concluída sem a saída e sem as cobranças da condição (o D7 por outro caminho); com
  `approved`, o orçamento ficava aprovado sem converter (o número de orçamento, como a ORÇ-00070) e uma OS em andamento voltava
  para aprovada.
- **Corrigido (P3, código; depende das migrations 20261026100100 e 100200, NÃO APLICADAS):** a assinatura grava só os campos
  dela e o status vai depois pela porta (`os_transicionar_status`, via `assinatura`, sem autor — `status-da-assinatura.ts`):
  orçamento → aprovada converte trocando só o prefixo, em andamento não volta, concluir lança a saída e as cobranças. A porta
  que recusa, o erro e a exceção vão a `app_error_logs` (context `submit-signature`) e nunca derrubam a assinatura. Plano B:
  sem a porta completa, o caminho de antes da porta (com a conversão mantendo o número). Testes:
  `supabase/functions/submit-signature/index_test.ts`.

### [NOVO-agenda-24] A trava do levantamento (D11) só existia no formulário da OS

- **Encontrado em:** Agenda de Produção, Fase 3, pacote P3 (24/10/2026).
- **Onde:** `src/lib/levantamento-gate.ts` (`levantamentosPendentesParaConcluir`), chamada só por
  `src/components/ServiceOrderForm.tsx:1202`. O comentário de lá dizia que a porta traria a regra junto quando o assistente
  voltasse a concluir.
- **O quê:** a decisão do dono de 17/09 (concluir exige o levantamento respondido nos serviços marcados "exige levantamento")
  valia só no botão do formulário. A lista rápida (`StatusQuickChange`), os dois kanbans e a lista de orçamentos concluíam sem
  ela — antes e depois do P3 (eles passam pela porta, que não confere).
- **Corrigido em parte (P3, migration `20261026100200`, NÃO APLICADA):** a conversa (`os_registrar_andamento` concluiu/entregou)
  e as palavras *concluiu*/*entreguei* recusam com a frase do formulário (`_os_levantamentos_pendentes`; teste P8 de
  `supabase/tests/agenda_fase3_caminhos.sql`).
- **Para o dono:** a lista rápida e os kanbans também devem exigir o levantamento? Se sim, a regra entra na porta (vale para todo
  caminho) num pacote seguinte.
- **Corrigido (P7b, migration `20261026100700`, NÃO APLICADA; decisão do coordenador: é a mesma decisão do dono de 17/09
  estendida):** a porta (`os_transicionar_status`, corpo de `20261026100600`, bloco `-- FASE 3 (P7b):`) confere o levantamento no
  começo da conclusão e recusa com a frase do formulário em todo caminho — a lista rápida, os kanbans, o formulário, a
  assinatura, o gestor (via equipe), o dono (palavra e *grava*), o assistente, a entrega que conclui junto e o orçamento que
  converteria e concluiria (a conversão também não fica). A tela mostra a recusa da porta; a cópia do formulário
  (`levantamento-gate.ts`) fica só para o plano B. Faturar, reabrir e desfazer não olham o levantamento. Testes:
  `supabase/tests/agenda_fase3_levantamento_na_porta.sql` (19).

### [NOVO-agenda-25] O *desfaz* não achava a OS concluída (ela sai da carteira)

- **Encontrado em:** Agenda de Produção, Fase 3, pacote P3 (24/10/2026, na bancada).
- **Onde:** `agenda_acao_desfazivel` (`20261025100200_agenda_fase2_motor.sql`) resolvia a OS por `agenda_resolver_os`, que só
  devolve "ok" para a carteira. A OS concluída (ou entregue) sai dela.
- **O quê:** "desfaz Lenine" logo depois de concluir respondia "A OS-00074 já foi concluída." e o turno ia ao modelo — a
  conclusão pela palavra ou pela conversa (desfazível por 24 h, P2) não tinha como ser desfeita pela palavra.
- **Corrigido (P3, migration `20261026100200`, NÃO APLICADA):** `agenda_acao_desfazivel` recriada aceita a OS fora da carteira
  quando ela tem mudança da agenda ainda desfazível; sem isso, a resposta é a de antes. A dica das palavras usa o número
  (*desfaz OS-00074*): com outra OS do mesmo cliente na carteira, o nome acharia aquela.

### [NOVO-agenda-16] A mensagem de um diarista vira lead novo (e pode avisar "Novo lead WhatsApp")

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026; registrado no pacote P4).
- **Onde:** `supabase/functions/whatsapp-webhook/index.ts` — o número que não é login de administrador cai no caminho de
  cliente/lead: sem cliente com o telefone, cria `whatsapp_leads` e chama `notifyAssignedReminder` ("🆕 Novo lead").
- **O quê:** o Roberto (login inativo) e o João (sem login) são equipe, não lead. Com a rotina da equipe ligada, a resposta
  dele à ficha passaria pelo mesmo caminho.
- **Não muda nesta fase (só registro):** o P4 só acrescenta a leitura da equipe (`agenda_resposta_da_equipe`) antes da
  confirmação do cliente e da conferência do recibo. Deixar o número da equipe fora do funil de leads mexe no WhatsApp inteiro
  e fica para uma decisão própria (spec-fase3 §18).

### [NOVO-agenda-17] O "ok" do diarista tinha dois donos: a conferência do recibo e a ficha da agenda

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026; corrigido no pacote P4).
- **Onde:** `registrar_conferencia_do_freelancer` (`20261006220000_diarias_acerto_e_recibo.sql:210-239`) lê todo "ok" curto
  como conferência do recibo mandado nos últimos 7 dias; com a ficha da agenda, o mesmo "ok" responderia às duas.
- **Corrigido (P4, migration `20261026100300` + `whatsapp-webhook`, NÃO APLICADOS):** decide a ÚLTIMA mensagem mandada a ele.
  `agenda_resposta_da_equipe` só consome o "ok" quando a mensagem da agenda (ficha, confirmação, "como foi hoje?") é mais nova
  que o recibo; senão devolve `consumiu: false` e o webhook segue para a conferência do recibo como hoje. Consumida, o webhook
  pula a confirmação do cliente e a conferência do recibo. Testes: B9 de `supabase/tests/agenda_fase3_equipe_diarias.sql` e
  `supabase/functions/whatsapp-webhook/index_test.ts` ("equipe P4").

### [NOVO-agenda-26] O worker da fila não confere a janela: a mensagem das 19:30 que ficou presa sai quando ele voltar

- **Encontrado em:** Agenda de Produção, Fase 3, pacote P4 (24/10/2026, lendo `whatsapp-queue-worker/index.ts:91-142`).
- **O quê:** o worker manda toda linha `pending` com `scheduled_for <= agora`, sem olhar a hora, e manda o lote que leu mesmo
  quando o UPDATE para 'sending' falha. Se ele (ou a plataforma) parar às 19:25 e voltar às 22:00, a ficha das 19:30 sai às
  22:00 — o mesmo tipo de mensagem fora de hora que fez o dono mandar desligar os alertas em setembro.
- **Contido no banco (P4, NÃO APLICADO):** (1) a fila só aceita linha `agenda-equipe` dentro da janela, com a última tentativa
  antes do fim e abaixo do teto (gatilho `trg_agenda_fila_da_equipe`); (2) a nova tentativa que cairia fora da janela vira
  falha (`trg_agenda_fila_da_equipe_tentativa`); (3) a rotina, a cada 15 min e em qualquer modo, faz falhar o que não saiu
  dentro da janela e o que ficou na fila quando a equipe saiu de ligado (passo "fila"); (4) `agenda_saude.equipe.fora_da_janela` conta também o que SAIU fora da janela (o worker atrasado).
- **Sobra:** se o worker e a rotina voltarem juntos depois das 20:00 e o worker ler a linha antes da rotina, ela sai. A
  correção de verdade é o worker não mandar `source = 'agenda-equipe'` fora de 07:30–20:00 (5 linhas, mexe no envio de todo o
  WhatsApp): **pendência para decidir antes de ligar modo_equipe**.
- **Corrigido (P7b, código do `whatsapp-queue-worker`, NÃO PUBLICADO; decisão do coordenador depois do P4):** o laço do envio
  saiu do `index.ts` para `whatsapp-queue-worker/enviar.ts` (`enviarLote`, igual ao de antes para toda origem) e, antes de mandar
  uma linha de origem da agenda, confere a janela NA HORA (`_shared/agenda/janela-da-fila.ts`, o helper único: hoje só
  `agenda-equipe`; as origens de cliente da Fase 5 entram na mesma lista, com a janela delas): o mesmo dia de Brasília em que
  estava marcada, de `equipe_janela_inicio` a `equipe_janela_fim` (lidos de `agenda_config`), nunca no domingo e com
  `modo_equipe = 'ligado'`. Fora disso a linha vira `failed` com o motivo, nada sai, e o registro em `agenda_equipe_mensagens` fica
  `recusada` (janela, domingo ou modo). A leitura da configuração que falha não deixa a linha da agenda sair. As outras origens não
  mudam: nem a configuração é lida (teste). O teto do dia continua garantido na entrada da fila (o gatilho conta toda linha do
  dia, de qualquer status: o que foi enviado nunca passa do que entrou). Testes: `supabase/functions/whatsapp-queue-worker/enviar_test.ts`
  (10).

### [NOVO-agenda-18] A conta de mão de obra por OS não separa as pessoas, e nenhuma diária está ligada a uma OS

- **Encontrado em:** Agenda de Produção, Fase 3 (conferência de 24/10/2026; registrado no pacote P5).
- **Onde:** `v_custo_real_mao_de_obra_por_os` (`supabase/schemas/producao/06-views.sql:821-846`): rateia o turno entre as
  OS dele (`n_os`), mas agrupa só por OS e não filtra status. Em produção, `work_shift_os` está vazia e
  `work_shifts.service_order_id` é nulo nas 56 diárias (SELECT de 24/10, `sql/i09_comissao_diarias`).
- **O quê:** a comissão "o maior dos dois" divide o lucro de cada OS pelos dias de cada técnico nela. Com a view antiga não
  dá para saber de quem foi cada dia; com 0 de 56 diárias ligadas, não há com quem dividir nada do passado.
- **Não muda nesta fase (só registro):** a view antiga fica como está. O P5 (migration `20261026100400`, NÃO APLICADA) cria
  `v_dias_por_os_e_pessoa` (mesma divisão por `n_os`, agrupada por OS e pessoa, só perfil de diária, sem o sócio), e a conta
  manda a comissão das OS sem dia ligado para "sem dia lançado na OS para dividir" e diz quantas diárias do mês estão sem OS.
  As diárias passam a nascer ligadas à OS quando a diária automática da agenda (P4) ligar; o passado só se liga à mão.


### [NOVO-agenda-27] O replano da falta de hoje deixa a OS com duas interrupções (o dia de amanhã fica, o resto vai para a semana seguinte)

- **Encontrado em:** Agenda de Produção, Fase 3, pacote P6 (24/10/2026, nos evals A21/A22: as invariantes do plano que o
  runner confere no fim de todo caso).
- **O quê:** na carteira da fixture-fase3, o Roberto falta na qua 04/11 (o "não vou" das 07:10 ou o silêncio até as 9h). O
  replano (a vigia, evento real) tira o 04/11 do Vanderlei e o põe em seg 09 e ter 10/11, mas mantém o qui 05/11 (amanhã:
  dentro do congelamento). A OS fica 03 · 05 · 09–10/11: duas interrupções no meio, e `agenda_config.interrupcoes_max` é 1
  (a invariante "até interrupcoes_max dias úteis parados no meio da OS" reprova). Com a falta na qui 05/11 (o último dia) o
  replano fica 03–04 · 09–10/11, uma interrupção só, e passa.
- **Onde:** o motor (`agenda_propor` 'replano', 20261025100200), chamado pelo passo do silêncio e pelo "não vou" da rotina
  (`_agenda_rotina_silencio`, `agenda_resposta_da_equipe`, 20261026100300): o congelado mantido não entra na conta das
  interrupções do bloco novo.
- **Não muda no P6 (só registro):** os evals A21 e A22 usam a falta da qui 05/11; a do meio da OS fica para o motor decidir
  (mover também o dia congelado quando o evento real é da mesma pessoa, ou perguntar ao dono). **Pendência antes de ligar
  modo_equipe.**

### [NOVO-agenda-28] O "não vou" antes das 07:30 fica sem o "Tá bom, aviso o Gustavo."

- **Encontrado em:** Agenda de Produção, Fase 3, pacote P6 (24/10/2026, no eval A21 com o "hoje não vou conseguir" às 07:10).
- **O quê:** a resposta do técnico é lida e vale (indisponível no dia, o replano e o acorde ao dono saem), mas a resposta da
  agenda a ele nasce com `enviar_em` = a hora em que ele escreveu; antes da janela da equipe (07:30) a régua única de envio
  (`_agenda_equipe_registrar`, 20261026100300) a recusa (`recusada/janela`) e ela nunca sai. Ele fica sem saber que foi
  entendido.
- **Não muda no P6 (só registro):** o eval A21 usa 07:40. A correção é a resposta (tipo `resposta`) nascer para o início da
  janela quando chega antes dela (`greatest(recebida, dia + equipe_janela_inicio)`), com o mesmo teto. **Decidir antes de
  ligar modo_equipe.**

### [NOVO-agenda-30] Cidade do fornecedor com caractere quebrado ("Itaja�"): a agenda contava o prazo errado

- **Encontrado em:** Agenda de Produção, Fase 4, conferência da spec (25/10/2026, SELECTs `j06b`, `j06c`).
- **O quê:** 197 fornecedores (16 ativos) têm U+FFFD na cidade ("Itaja�", "Balne�rio Cambori�", "S�o Paulo"…), todos criados em
  12/04/2026 (a importação). 19 nomes e 25 endereços também. A regra da Fase 1 (`_agenda_classe_do_fornecedor`) não
  reconhecia "Itaja�" como Itajaí: Premel, Fachini, Souper, Tamoyo e Inovaccar caíam em "transportadora de SC/PR" (2 dias
  úteis) em vez de "entrega local" (1).
- **Corrigido na comparação (P1, 20261027100100):** `_agenda_lugar_casa` faz cada U+FFFD valer uma letra ("Itaja�" casa
  Itajaí; "S�o Paulo" não casa nenhum município local), e `_agenda_lugar_texto` mostra ao dono a grafia de
  `agenda_config.municipios_locais`. **O dado não muda:** corrigir as 24 cidades da lista fechada é a migration opcional
  20261027102000 (P6), com OK nomeado. Os 19 nomes e 25 endereços ficam com o dono (fora do que a agenda lê).

### [NOVO-agenda-31] Importar a NF-e do e-mail pela agenda esconderia a nota da tela do dono

- **Encontrado em:** Agenda de Produção, Fase 4, conferência da spec (25/10/2026).
- **O quê:** `process-nfe-xml` exige login de admin e cria `fiscal_notes` pendente; a tela "Notas recebidas por e-mail"
  (`NotasRecebidasPorEmail.tsx:51-58`) esconde toda chave que já existe em `fiscal_notes`, pendente ou não. Se a agenda chamasse
  a importação sozinha, a nota sumiria da lista do dono antes de ele conferir.
- **Decisão (spec d1):** a agenda não chama `process-nfe-xml`; lê a nota pelo leitor do e-mail (`nfe-identify.ts`) e grava só
  `material_remessas` (P3). A importação continua pela tela.

### [NOVO-agenda-32] (dinheiro) Receber uma OC já paga por Pix cria uma conta a pagar nova

- **Encontrado em:** Agenda de Produção, Fase 4, conferência da spec (25/10/2026).
- **O quê:** `receive_po` (20261007160000:105-122) cria a conta a pagar, pendente, ao completar o recebimento — também quando a
  compra já foi paga por Pix no balcão. Isso já acontece hoje com qualquer OC.
- **Não muda na Fase 4 (dinheiro é do dono):** registrado em `fila-do-dono` (§13, item 8): perguntar "já está paga?" no
  recebimento é decisão dele.

### [NOVO-agenda-33] Nenhum Pix de saída está ligado a uma OS

- **Encontrado em:** Agenda de Produção, Fase 4, conferência da spec (25/10/2026, `j04`, `j04b`).
- **O quê:** dos 86 Pix de saída em 60 dias (todos na fila financeira), 15 têm fornecedor sugerido e 0 têm OS sugerida. A
  compra de balcão nunca chega à OS: a agenda não sabe que o material foi comprado.
- **Na Fase 4 (P3):** o Pix a fornecedor de material, recente e com OS de início próximo em falta, vira pergunta curta ao dono
  (`pix_material`, no máximo 1 por semana). Nada é ligado sem a resposta.

### [NOVO-agenda-34] Telefone de fornecedor repetido no de cliente (e o do dono)

- **Encontrado em:** Agenda de Produção, Fase 4, conferência da spec (25/10/2026, `j01c`).
- **O quê:** 348 fornecedores têm o mesmo telefone de um cliente: 315 são o mesmo documento (cadastro duplo do mesmo ente) e 5
  são clientes com OS ("Cliente Final", "Fornecedor Teste", o próprio dono e dois clientes de barco). O dono está cadastrado
  como fornecedor (inativo).
- **Na Fase 4 (P4):** o detector exclui pelo telefone de quem tem OS e da equipe/dono, não pelo de qualquer cliente (a
  fixture-fase4 traz o dono como fornecedor e a Souper com o telefone do Rodrigo, para o teste D1).

### [NOVO-agenda-35] A conversa do contador aparece entre as de fornecedor

- **Encontrado em:** Agenda de Produção, Fase 4, conferência da spec (25/10/2026, `j05`).
- **O quê:** a SR Contabilidade aparece entre os "fornecedores que conversam" (27 mensagens em 60 dias): a categoria
  "fornecedor" da conversa casa qualquer cadastro de fornecedor.
- **Na Fase 4 (P4):** o detector só lê o fornecedor que tem compra viva (OC aberta, linha comprada/a caminho, remessa).

### [NOVO-agenda-36] A Kamell de Itajaí já está inativa (a spec a tratava como cadastro repetido ativo)

- **Encontrado em:** Agenda de Produção, Fase 4, pacote P1 (25/10/2026, SELECT `k01_kamell`).
- **O quê:** "Kamell Comercio Global" (Itajaí/SC, sem CNPJ, 1 produto, 0 contas) está com `active = false`; a de Vila Velha/ES
  (CNPJ, 31 produtos, 42 contas) é a ativa. Pela regra da spec ("outro fornecedor ATIVO com o mesmo nome"), a de Vila Velha nem
  teria cadastro repetido e a de Itajaí ficaria sem classe — gerando a pergunta "é a mesma?" que o dono já respondeu ao
  desativá-la. O resolvedor de fornecedor só olha os ativos: em produção "a Kamell" já é a de Vila Velha, sem pergunta.
- **Corrigido no P1:** o cadastro inativo com um ativo do mesmo nome vale como o ativo que ficou (`_agenda_prazo_do_fornecedor`,
  com `principal_id`). A fixture de 23/10 tem as duas ativas (o caso da spec), e o B5 de `agenda_fase4_base.sql` prova os dois.
  A pergunta "a Kamell está cadastrada duas vezes" (P5) e os evals C43/C44 (P6) só acontecem com as duas ativas.

### [NOVO-agenda-37] OS sem telefone do cliente

- **Encontrado em:** Agenda de Produção, Fase 5, conferência da spec (27/10/2026, `m5_03`, `m5_05`).
- **O quê:** das 9 OS ativas, 3 são de clientes sem nenhum número no cadastro: Lenine (OS-00074) e Rodrigo (OS-00076 e
  OS-00096). Nenhuma mensagem automática chega a eles.
- **Na Fase 5:** `_agenda_cliente_telefone` (P1) devolve nulo, o contexto diz `telefone_ok = false`, o envio recusa
  `sem_telefone` (P2) e o foco `clientes` mostra "sem telefone no cadastro" (P5). O cadastro do número é do dono (operacional).

### [NOVO-agenda-38] Nenhum acesso registrado

- **Encontrado em:** Agenda de Produção, Fase 5, conferência da spec (27/10/2026, `m5_05`).
- **O quê:** nenhuma das 9 OS ativas tem `site_access`, e nenhum barco nem marina tem `access_notes`. Hoje, toda véspera seria a
  variante com a pergunta de acesso (M4).
- **Na Fase 5:** o contexto (P1) tem `acesso_conhecido` (a OS, o bem, a marina ou o acesso dito há até
  `cliente_acesso_validade_dias`); a véspera sem acesso é o tipo `acesso` (P3) e a resposta do cliente com o acesso é anotada no
  campo "Acesso ao local" da OS, só acrescentando e com *desfaz* (P4).

### [NOVO-agenda-39] A data dita ao cliente só existe no áudio

- **Encontrado em:** Agenda de Produção, Fase 5, conferência da spec (27/10/2026, `m5_14`, `m5_15`).
- **O quê:** em 60 dias o dono mandou 12 mensagens com palavra de data a 3 clientes (Flávio 5, Giancarlo 6, Nelson 1); 11 em
  áudio, três numa rodada entre 07:51 e 07:56 de 15/10 e duas depois das 21h (Flávio, 24/10 às 21:14 e 21:42). O sistema não
  guarda nenhuma: 0 OS `scheduled`, 0 confirmações pedidas e 0 R15 na história.
- **Na Fase 5:** `os_planejamento.prometido_*` (P1) guarda o que foi DITO (≠ o plano), com o 1º em `prometido_original_ate`; é
  gravado quando a mensagem com data sai (P2), pelo botão antigo de confirmação (P2) e pelo *grava* do dono ("falei pro Flávio
  que é dia 3", P5). Começa vazio.

### [NOVO-agenda-40] Nenhuma foto ligada à OS

- **Encontrado em:** Agenda de Produção, Fase 5, conferência da spec (27/10/2026, `m5_16`–`m5_18`).
- **O quê:** `service_order_photos` tem 0 linhas, e das 277 imagens do WhatsApp em 60 dias nenhuma tem `service_order_id`. A
  fila (`whatsapp_send_queue`) não tem coluna de mídia.
- **Na Fase 5:** o M5 (andamento) e o M8 (pronto) saem só com texto (d6). A foto fica para depois (decisão do dono).

### [NOVO-agenda-41] O leitor de respostas nunca leu nada

- **Encontrado em:** Agenda de Produção, Fase 5, conferência da spec (27/10/2026, `m5_04`).
- **O quê:** `ai_comms_log` tem 9 linhas desde 23/07, nenhuma com `reply_intent`. O "fecha o loop" do webhook só marca o que a
  agenda e o assistente registraram ali.
- **Na Fase 5:** a resposta do cliente à mensagem da agenda é lida à parte (`agenda_resposta_do_cliente`, P4) e registrada em
  `agenda_cliente_respostas` (P1); o `manejarRespostaAutomatica` não muda.

### [NOVO-agenda-42] Contato "MP" domina a conversa com clientes — conferido: NÃO é número interno

- **Encontrado em:** Agenda de Produção, Fase 5, conferência da spec (27/10/2026, `m5_13`, `m5_14`).
- **O quê:** um cliente com OS ativa ou concluída em 90 dias tem 427 mensagens recebidas e 272 enviadas em 60 dias e domina as
  contagens da conversa com clientes (596 recebidas com ele, 169 sem ele).
- **Conferido no P1 (27/10/2026, SELECT `m5p1_01_mp`, só contagens, nenhum telefone lido):** é o cadastro "MP MOTOR HOMES"
  (empresa, ativo, 6 OS, nenhuma ativa; a última atualizada em 20/10), com UM número (o mesmo em `phone` e `whatsapp`). Os 8
  últimos dígitos NÃO batem com nenhum login (`app_users.phone`/`phone_normalized`), nenhum payee (dono, equipe, diarista) nem
  nenhum fornecedor, e nenhum outro cliente usa o número. É um cliente de verdade (uma empresa de motorhomes) que conversa muito
  com a HBR, não o dono nem a equipe.
- **Na Fase 5:** fica como cliente comum. A regra continua valendo para todos: `_agenda_cliente_telefone` (P1) devolve nulo para
  o número do dono, da equipe ou de quem recebe diária, e o leitor da resposta (P4) não lê esses números como cliente. Como o
  volume dele é alto, a "conversa viva" (d19) e o teto por cliente vão segurar mensagens dele mais que a média: a medição da
  Fase 5 deve olhar o MP à parte.

### [NOVO-agenda-43] `fator_promessa` não tem leitor

- **Encontrado em:** Agenda de Produção, Fase 6, conferência da spec (28/10/2026, leitura do código no HEAD 4004f7f3).
- **O quê:** o parâmetro `agenda_config.fator_promessa` (1,5; `20261024160000:70`) nasceu na Fase 1 para a "faixa de promessa"
  do plano (§4.2: prometer o fim mais metade da duração), mas nenhuma função de nenhuma migration o lê. A faixa nunca foi
  construída: a M1 diz o início e os dias de trabalho, e o prometido firme é o fim do plano. O 1,5 que age de verdade é o
  `estouro_fator` (o limiar do "estourou" da vigia e do risco de atraso da execução).
- **Na Fase 6:** o fator de campo aprendido substitui o `estouro_fator` (P2 e P5), não o `fator_promessa`. A migration
  20261029100000 (P1) diz no comentário da coluna que ela não tem leitor. Criar a faixa mudaria o que a M1 diz ao cliente:
  fica para decisão do dono depois de ver a pontualidade medida (spec-fase6 §13, item 4).
- **Na Fase 7e (P5, 09/11/2026):** `agenda_promessa_da_os` e `_agenda_aprender_promessa` (`20261111100400`) leem `fator_promessa` como ponto de partida do prazo real que só o dono vê, e o comentário da coluna mudou. Nenhuma das duas tem chamador até o P7. Ao cliente, nada: o dono respondeu não à data de pronto (AG7-32).

### [NOVO-agenda-44] O original da promessa ao cliente se perde no aviso "peça sem data"

- **Encontrado em:** Agenda de Produção, Fase 6, conferência da spec (28/10/2026, `_agenda_cliente_tirar_prometido` em
  `20261028100800:170`).
- **O quê:** quando sai o M6 "ainda faltam peças sem data", `_agenda_cliente_tirar_prometido` zera `prometido_original_ate`
  junto com o prometido (o CHECK `prometido_original` da Fase 5 exige o prometido para haver original). Só o histórico guarda o
  de antes, e ele corta em 20 entradas. E o próximo aviso com data grava a data nova como se fosse a 1ª. Sem conserto, a
  pontualidade com o cliente perderia justamente as OS que mais atrasaram.
- **Na Fase 6:** `os_planejamento.prometido_primeiro_ate` (P1) guarda a 1ª data dita e nunca zera; a medida da OS
  (`agenda_medir_os`, P1) usa `coalesce(prometido_primeiro_ate, prometido_original_ate)`. Quem passa a gravá-la na 1ª
  promessa é a cópia de `_agenda_cliente_gravar_prometido` do P5. A fixture-fase6 tem o caso (a OS-00137: o aviso sem data de
  20/10 zerou o 23/10, e o aviso da peça de 23/10 gravou 26/10 como original).

### [NOVO-agenda-45] Classe de serviço sem cadastro

- **Encontrado em:** Agenda de Produção, Fase 6, conferência da spec (28/10/2026, SELECT `f6-02`, `f6-03`; conferido no P1 com
  `f6p1/q01_principais`).
- **O quê:** `services.category` está preenchida em só 4 das 91 linhas de serviço das OS concluídas e ativas, e as 21 OS
  concluídas têm `service_type` "repair" ou nulo. Não há onde ler "esta OS é de energia em motorhome".
- **Na Fase 6:** a classe sai sem IA da palavra da linha principal (a de maior valor) e do tipo do bem
  (`_agenda_classe_de_campo`, P1), com as palavras em `agenda_config.classe_bens` e `classe_sistemas` (parâmetro, não código).
  Conferido com as 31 linhas principais de produção: a palavra "motor" casava com "motorhome" (uma OS de motorhome iria para
  "motor e gerador"); a lista nasce com "motor(?! ?home)". Quando a classe fina tem poucas OS, vale a mais larga (P2).

### [NOVO-agenda-46] O R$ 764 por diária é instável e não se mede sem a diária ligada à OS

- **Encontrado em:** Agenda de Produção, Fase 6, conferência da spec (28/10/2026, SELECT `f6-06`, `f6-12`).
- **O quê:** medido pelo método grosseiro (a mão de obra das OS concluídas ÷ as diárias de freelancer na janela), o rendimento dá
  R$ 648 nas 8 semanas até 25/10 (5 OS, 46 diárias) e R$ 320 nas 8 semanas até 27/09. Nenhuma das 56 diárias está ligada a uma
  OS (`work_shift_os` vazia): o número de hoje (`mo_por_diaria_real` = 764) não pode ser trocado por medida nenhuma.
- **Na Fase 6:** a medida de cada OS (P1) guarda as diárias ligadas e a mão de obra; o R$ por diária aprendido (P2) só conta OS
  válidas com diária ligada e diarista (a OS só do dono fica de fora), com mínimo de 6 (`mo_n_min`) e piso `mo_min`. Até a
  diária automática da Fase 3 ligar as diárias, o 764 continua valendo.

### [NOVO-agenda-47] "visit" não é visita: a unidade da linha não diz o que é deslocamento

- **Encontrado em:** Agenda de Produção, Fase 7a, conferência da spec (29/10/2026, SELECT `wf7a_01_linhas`; conferido no P1 com o
  replay `wf7a_p1_02_replay`).
- **O quê:** `billing_unit_snapshot = 'visit'` é a unidade "por serviço" (as 9 linhas da Kalmar OS-00032, as 7 do Giancarlo
  OS-00130). A cobrança de deslocamento é uma linha por hora com o nome "Deslocamento técnico" (OS-00076). Tirar o deslocamento
  da mão de obra pela unidade tiraria o serviço inteiro.
- **Na Fase 7a:** a regra `mo_limpa` vai pelo NOME normalizado (`agenda_config.mo_fora_regex`: deslocamento, viagem, translado,
  visita técnica, km rodado, frete), nunca pela unidade. P1 cria o parâmetro; P2 aplica em `os_duracao_sugerida`.

### [NOVO-agenda-48] A mão de obra realista põe 6 dias para trocar 4 baterias

- **Encontrado em:** Agenda de Produção, Fase 7a, conferência da spec (29/10/2026, SELECT `wf7a_02_carteira`).
- **O quê:** Lenine (OS-00074): 12 h cobradas por hora, mas R$ 4.560 de mão de obra ÷ R$ 764 = 5,97 diárias-pessoa; com 1 pessoa
  (a regra `uma_pessoa`, AG7-04), 6 dias. É a conta de hoje (o realista), agora valendo como firme (D7-1: o dono corrige depois).
- **Na Fase 7a:** o erro aparece à vista nas primeiras semanas (o texto diz "estimativa minha") e é o que a medição contra a
  estimativa (P6: `agenda_medidas_os.fator_orcamento`, `dp_no_inicio`, `dp_reais`, criadas no P1) e o 7e corrigem. Acima de
  `estimativa_max_diarias` (8) o gestor pergunta antes.

### [NOVO-agenda-49] O sincronizador marcou crítico tudo o que veio do orçamento

- **Encontrado em:** Agenda de Produção, Fase 7a, conferência da spec (29/10/2026, SELECT `wf7a_03_material`; conferido no P1).
- **O quê:** as 19 linhas de material das 11 OS da carteira estão `critico = true`; 18 com `fonte` nula e o compressor da
  OS-00104 com `fonte = 'oc'`. O valor unitário de VENDA vai de R$ 45,05 (porta-fusível MIDI do Vanderlei) a R$ 4.250 (kit da
  MP): com o limiar de R$ 300 (AG7-05), 4 das 19 viram "separar na véspera" (porta-fusível MIDI do Vanderlei, voltímetro do
  Giancarlo R$ 98,80, conector Starlink do Rodrigo R$ 240 e Sikaflex do Robson R$ 163,46). Os "Cabos Elétricos Diversos"
  (venda R$ 350, custo R$ 0) continuam críticos: o limiar é pelo valor de venda (o custo está zerado em 3 linhas).
- **Na Fase 7a:** `agenda_config.critico_valor_min` (P1) e a regra `critico_por_valor` na prontidão (P3); o fato do dono vence.

### [NOVO-agenda-50] "Aguardando peças" sem nenhum rastro de início

- **Encontrado em:** Agenda de Produção, Fase 7a, conferência da spec (29/10/2026, SELECTs `wf7a_02_carteira`, `wf7a_05_eventos_os`).
- **O quê:** OS-00104 (Flávio) e OS-00112 (Nelson) estão `awaiting_parts` sem check-in e sem diária ligada; a conversa mostra que
  a do Flávio foi executada de 21 a 28/10. O sistema não distingue "esperando peça para começar" de "parado no meio".
- **Na Fase 7a:** a pergunta `situacao` ("quanto falta?", AG7-11; tipo criado no P1, perguntada no P4) com prazo; com rastro
  (check-in, em andamento ou diária ligada) conta `quanto_falta_dias` (1), sem rastro o serviço inteiro.

### [NOVO-agenda-51] A reserva do Lenine prende 2 pessoas por 3 dias que, com 1 pessoa, são 6

- **Encontrado em:** Agenda de Produção, Fase 7a, conferência da spec (29/10/2026, SELECT `wf7a_09_plano_e_perguntas`; o replay
  do P1 as traz).
- **O quê:** as 12 alocações de reserva do Lenine (qui 05, sex 06 e ter 10/11, Roberto e João, manhã e tarde) somem na promoção;
  o compromisso com a regra `uma_pessoa` tem 12 meios-dias de 1 pessoa. Em 30/10 00:15 a vigia soltou a reserva (a equipe da
  agenda ficou vazia com a saída do Roberto e do João — corrigido no lote de 30/10, `20261030100600`).
- **Na Fase 7a:** a promoção de reserva (motor de sempre) com a duração da estimativa; o replay de 29/10 (`fixture-replay-2910.sql`)
  devolve as 12 reservas para a prova.

### [NOVO-agenda-52] Mensagem nova à equipe cai no "como foi"

- **Encontrado em:** Agenda de Produção, Fase 7b, conferência da spec (29/10/2026; `20261026100300:1003` em diante; conferido no P1
  em 31/10 na ponta `a4fcaaa8`).
- **O quê:** `agenda_resposta_da_equipe` trata como resposta ao "como foi hoje?" toda mensagem que não é ficha nem confirmação. Uma
  pergunta `dias` (a da semana, tipo criado no P1) como a última mensagem que o sistema começou cairia no ramo do "como foi" e
  viraria diária.
- **Na Fase 7b:** qualquer tipo novo à equipe precisa de ramo próprio antes desse. O P3 dá à pergunta da semana o ramo dela, antes
  do "não vou".

### [NOVO-agenda-53] `_agenda_rotina_sem_resposta` fecha tudo em 14 h

- **Encontrado em:** Agenda de Produção, Fase 7b, conferência da spec (29/10/2026; `20261026100300:2094-2112`).
- **O quê:** toda mensagem que não é resposta vira `sem_resposta` em `equipe_resposta_validade` (14 h). A pergunta da semana tem
  prazo de dias (a quinta que planeja a semana perguntada, `equipe_dias_fechar_antes`) e seria fechada no dia seguinte.
- **Na Fase 7b:** o P3 tira o tipo `dias` desse fechamento; quem fecha a pergunta da semana é o prazo dela.

### [NOVO-agenda-54] "segunda não posso" seria um "não vou" do dia da ficha

- **Encontrado em:** Agenda de Produção, Fase 7b, conferência da spec (29/10/2026; `20261026100300:882-946`).
- **O quê:** a gramática da equipe lê `não (posso|vou)` como falta no dia da última ficha. Com a pergunta da semana aberta, a frase
  é sobre a semana perguntada, não sobre amanhã.
- **Na Fase 7b:** o P3 lê a resposta da semana antes do "não vou"; o que não dá para ler vira "não entendi" (nada de `indisponivel`
  no dia da ficha).

### [NOVO-agenda-55] O padrão dito pelo diarista não seria trocado pelo do dono

- **Encontrado em:** Agenda de Produção, Fase 7b, conferência da spec (29/10/2026; o *grava* de `agenda_rascunho_gravar`, a troca
  de padrão de `20261027100300:1891`, hoje em `20261031100800`).
- **O quê:** o *grava* do padrão dito pelo dono troca só os padrões de origem `historico` e `dono`. Um padrão dito pelo diarista
  (origem `diarista`, que a pergunta da semana passa a gravar) ficaria vivo junto do novo do dono.
- **Na Fase 7b:** o P2 faz o *grava* trocar também os padrões `diarista` e `agente` da pessoa (a palavra mais nova vence).

### [NOVO-agenda-56] `technician_count_for_travel` nunca é lido pela agenda

- **Encontrado em:** Agenda de Produção, Fase 7b, conferência da spec (29/10/2026, SELECT `wf7b_03_os_dupla`; o replay de 29/10 o
  traz).
- **O quê:** o orçamento diz quantos técnicos vão (`service_orders.technician_count_for_travel`: 1 em 10 das 11 OS da carteira, 2 na
  Kalmar OS-00033), e nenhuma função da agenda lê a coluna: a OS que o orçamento previu com 2 técnicos é planejada como qualquer
  outra.
- **Na Fase 7b:** com `dupla_tec_viagem_min` (2, criado no P1), a OS com o orçamento de 2 técnicos ou mais vai em dupla o tempo todo
  (suposição; o dono corrige com `os_planejar dupla`). O P4 aplica.

### [NOVO-agenda-57] Mickael tem perfil de diária vigente sem diária desde 18/09

- **Encontrado em:** Agenda de Produção, Fase 7b, conferência da spec (29/10/2026, SELECT `wf7b_01_equipe`; conferido em 31/10 com
  `wf7b_r4_01_equipe`).
- **O quê:** o perfil de diária do Mickael está vigente (sem fim) e a última diária é de 18/09. Ele não entra na grade só porque não
  tem linha de disponibilidade; nada no sistema perguntava se ele saiu. Em 29/10 o dono disse que Roberto, João e Mickael saíram; os
  três continuam com o perfil vigente em 31/10 (o perfil é do pagamento, não da agenda).
- **Na Fase 7b:** a agenda não encerra o perfil (é dinheiro, do módulo de diárias) e não usa a diária para decidir quem conta
  (correção da equipe de 30/10). A chamada da equipe (P3) lista quem o dono declarou e quem saiu da agenda; o Mickael, que nunca teve
  linha, não aparece.

### [NOVO-agenda-58] O "quem fez" do histórico não existe

- **Encontrado em:** Agenda de Produção, Fase 7c, conferência da spec (29/10/2026, SELECT `wf7c_04_historico`; o NOVO-7c-1 da spec).
- **O quê:** `work_shift_os` tinha 0 linhas e nenhuma diária tinha `service_order_id`; `service_order_steps.assigned_user_id` não
  aparece em nenhum passo; `service_order_services.technician_user_id`, nas 8 linhas que o têm, aponta para um login sem pessoa. As 12
  alocações da agenda eram todas reserva. Não há de onde tirar quem trabalhou em qual OS.
- **Na Fase 7c:** a proposta do que cada um faz (P5) sai do tempo de casa e das diárias, e do técnico que o dono declarou (R5.1-6). O
  responsável que fez (`_agenda_lider_da_os`, P1) lê os meios-dias cumpridos da agenda e as diárias ligadas por `work_shift_os` (a
  conferência do dia da Fase 3 grava): começa a existir com a agenda em uso.

### [NOVO-agenda-59] O sistema da linha quase vazio

- **Encontrado em:** Agenda de Produção, Fase 7c, conferência da spec (29/10/2026, SELECT `wf7c_02_sistemas`; o NOVO-7c-2 da spec).
- **O quê:** 229 linhas de serviço não têm `service_system` (17 na carteira). `service_type = 'commissioning'` não aparece na
  carteira: o comissionamento só é achado pela palavra da linha.
- **Na Fase 7c:** as regras de palavra de `habilidade_regras` (P1) são necessárias, não um enfeite; casam no início de palavra (o
  "refrigerador" do Flávio não é "gerador"). O replay de 29/10 não trouxe o sistema e o verbo do catálogo de serviços: a fixture da 7c
  os põe nas linhas com os valores de produção (`wf7c_05`).

### [NOVO-agenda-60] O Alex não tinha como receber etiqueta — RESOLVIDO na correção da equipe de 30/10

- **Encontrado em:** Agenda de Produção, Fase 7c, conferência da spec (29/10/2026; o NOVO-7c-3 da spec).
- **O quê:** o Alex trabalha (WhatsApp de 23 e 27/10), mas não tinha `work_profiles` nem disponibilidade, e `agenda_resolver_pessoa`
  só achava quem tinha perfil vigente: "o Alex é novo" voltava "Não conheço ninguém chamado Alex na equipe".
- **Resolvido:** a correção da equipe de 30/10 (`20261030100600`) acha quem o dono declarou (o contato e a linha de origem dono); a
  correção 3 da 7b (`20261101100860`) e a 7c P1 fazem do técnico declarado nunca novato (R5.1-5).

### [NOVO-agenda-61] O Mickael tem perfil vigente e nenhuma disponibilidade

- **Encontrado em:** Agenda de Produção, Fase 7c, conferência da spec (29/10/2026; o NOVO-7c-4 da spec; o mesmo fato do
  NOVO-agenda-57, visto pela 7c).
- **O quê:** última diária em 29/09, perfil sem fim, nenhuma linha de disponibilidade: ele não está na grade.
- **Na Fase 7c:** a população de `agenda_habilidades` e da proposta é a grade (`agenda_capacidade`), não "quem tem perfil vigente":
  nenhuma etiqueta é proposta para ele. Encerrar a vigência é do módulo de diárias (dinheiro), não da agenda.

### [NOVO-agenda-62] `anon` tem INSERT, UPDATE e DELETE em `marinas` e `vessels`

- **Encontrado em:** Agenda de Produção, Fase 7d, conferência da spec (29/10/2026, `sql/wf7d_12`; o NOVO-7d-1 da spec). Conferido de novo em
  05/11 (`sql/wf7dd_p1_anon`): `has_table_privilege` dá `insert`, `update` e `delete` verdadeiros nas duas; `select`, falso.
- **O quê:** a RLS segura (a policy de anon é só SELECT por token), mas é o padrão "revoke de public não fecha anon".
- **Na Fase 7d:** nada: fora do escopo da etapa. A 7d não confia em `marinas` (a regra mora em `agenda_locais`, que só função escreve).
- **Recomendação:** `revoke insert, update, delete on marinas, vessels from anon`.

### [NOVO-agenda-63] A OS e o barco discordam do lugar

- **Encontrado em:** Agenda de Produção, Fase 7d, conferência da spec (29/10/2026, `sql/wf7d_04`; o NOVO-7d-2 da spec).
- **O quê:** na OS-00032 (Kalmar), a OS diz Marina Itajaí e o barco diz Kalmar Estaleiro.
- **Na Fase 7d:** a cadeia de `_agenda_local_resolvido` (spec §3.1, item 3) escolhe a OS e mostra "o barco está cadastrado na Kalmar Estaleiro"
  como nota (P3). Corrigir o cadastro é do dono.

### [NOVO-agenda-64] `travel_distance_km` não é a distância do lugar

- **Encontrado em:** Agenda de Produção, Fase 7d, conferência da spec (29/10/2026, `sql/wf7d_13`; o NOVO-7d-3 da spec).
- **O quê:** é o total cobrado: na Ponta do Poço aparecem 203, 406 e 812 km (812 = 4 × 203).
- **Na Fase 7d:** entra só como último recurso da cadeia da viagem, sem local, e com os limites altos (`viagem_km_bate_volta` 120,
  `viagem_km_pernoite` 300).

### [NOVO-agenda-65] 8 de 11 OS da carteira não têm lugar nenhum

- **Encontrado em:** Agenda de Produção, Fase 7d, conferência da spec (29/10/2026, `sql/wf7d_04`, `sql/wf7d_18`; o NOVO-7d-4 da spec).
  Refeito em 05/11 (`sql/rec7d_carteira`): continuam 3 pela OS e 8 motorhomes sem local.
- **O quê:** são motorhomes sem marina, e o cliente sem cidade em 6 deles: 3 de 9 clientes da carteira têm cidade, contra 493 de 561 no
  cadastro inteiro.
- **Na Fase 7d:** com a resposta AG7-18, essas 8 caem por suposição no local `patio_hbr`, a MP Motorhomes; somadas à OS da MP, são 9 das 11 no
  mesmo lugar (R6.6). A suposição fica gravada e aparece ao dono; o M11 pergunta, mas só para OS aprovada a partir de `onde_fica_desde`.

### [NOVO-agenda-73] A pergunta não crítica não tem onde guardar o padrão

- **Encontrado em:** Agenda de Produção, Fase 7f, conferência da spec (29/10/2026, `sql/wf7f_02`), refeito em 06/11 (R8.9).
- **O quê:** das 9 perguntas abertas ligadas de 06/11, 3 têm `opcoes` e 6 são texto aberto ("tem peça a comprar?"). Sem opções não há o que aplicar, e o que o gestor assume sem resposta só existia dentro do texto.
- **Na Fase 7f (P1):** o padrão vira coluna com lista fechada (`padrao_chave`, `padrao_efeito`), preenchida por gatilho em toda pergunta nova, e o texto de cada chave sai de uma função só (`_agenda_pergunta_linha`, P2).

### [NOVO-agenda-74] O fechamento já roda no limite sem a agenda

- **Encontrado em:** Agenda de Produção, Fase 7f, conferência da spec (29/10/2026, `sql/wf7f_04`), refeito em 06/11 (R8.9).
- **O quê:** nas 15 tardes de 22 dias, o texto teve de 742 a 1.000 letras, e 2 dos 6 últimos bateram em 1.000. Sem as linhas da agenda, o Secretário teve 702, 314, 1.000, 949, 1.000 e 904 letras nos últimos 6 envios: um bloco de 520 só caberia em 1 de 6.
- **Na Fase 7f:** o bloco cede por dentro e conta como linha garantida, com `semOsExtras` antes de cortar (R8.4, P3). O detalhe está no NOVO-agenda-100.

### [NOVO-agenda-75] O dia de amanhã apareceria duas vezes

- **Encontrado em:** Agenda de Produção, Fase 7f, conferência da spec (29/10/2026).
- **O quê:** `lerAmanha` lê as OS e as compras do plano, e a cauda da agenda repete o mesmo dia. Com o veredito do bloco dizendo o amanhã, o "Amanhã" do Secretário repetiria.
- **Na Fase 7f (P3):** com o bloco ligado, o "Amanhã" fica só com o que é do Secretário.

### [NOVO-agenda-76] A mudança à equipe nunca foi feita

- **Encontrado em:** Agenda de Produção, Fase 7f, conferência da spec (29/10/2026).
- **O quê:** `_agenda_texto_do_acorde` manda o DONO avisar o técnico ("a mensagem de mudança à equipe é da Fase 5"), e nenhuma fase a fez. Hoje quem trabalha na OS só fica sabendo de uma mudança pelo dono. Em 06/11 isso não atinge ninguém: 0 mensagens à equipe entregues na história, 0 telefones.
- **Na Fase 7f (P5, por último):** a mensagem de mudança, atrás de `modo_equipe_previsto`, com `_agenda_fala_modo`.

### [NOVO-agenda-77] "confirmar" é tratado como dia firme em pelo menos 3 lugares

- **Encontrado em:** Agenda de Produção, Fase 7f, conferência da spec (29/10/2026).
- **O quê:** `_agenda_cliente_ouviu`, a substituição da véspera em `_agenda_cliente_confirmar` e a resposta `confirma`. Uma "semana prevista" como variante de `confirmar` vazaria para os três.
- **Na Fase 7f:** tipo novo `semana`, M12, fora da lista de `_agenda_cliente_ouviu` (P1 cria o tipo; P6 cria a mensagem).

### [NOVO-agenda-78] O relógio do prazo não pode partir da criação

- **Encontrado em:** Agenda de Produção, Fase 7f, conferência da spec (29/10/2026), refeito em 06/11 (R8.9).
- **O quê:** a regra já vale na 7a: `_agenda_gestor_vetos` só aplica pergunta mostrada antes do prazo, e 13 das 22 perguntas ligadas nunca foram mostradas. Um prazo contado da criação decidiria pelo dono algo que ele nunca viu.
- **Na Fase 7f:** o relógio só anda com a pergunta mostrada com o prazo escrito; `_agenda_perguntas_antes` (P1) só deixa o prazo mudar de valor na pergunta nunca mostrada antes dele, na mesma escrita que a mostra.

### [NOVO-agenda-84] O roteiro é raro e está parado

- **Encontrado em:** Agenda de Produção, Fase 7c, P8 (as tarefas do dia; a pesquisa da spec, 29/10/2026, `sql/wf7cp8_02`).
- **O quê:** são 255 passos em 8 OS, criados de 31/07 a 14/08, todos `pending`, nenhum com pessoa (`assigned_user_id`). Na carteira há só
  3 OS com roteiro (86 passos). Ninguém nunca marcou um passo; o roteiro está escondido desde 05/10 (`roteiro_execucao_visivel`).
- **No P8:** o roteiro só ESTRUTURA as etapas (cada bloco de linha é uma etapa; o fechamento é a etapa final; a abertura fica fora) e,
  quando todos os passos de um bloco estiverem `done`, a etapa conta como feita (via `roteiro`). A etapa leva só o nome: os passos não
  vão à equipe. Mostrar o roteiro ao técnico continua decisão do dono.

### [NOVO-agenda-85] O roteiro compõe bloco para linha que não é serviço

- **Encontrado em:** Agenda de Produção, Fase 7c, P8 (a pesquisa da spec, 29/10/2026).
- **O quê:** na OS-00076, o "Deslocamento técnico" ganhou 5 passos de manutenção, e o "Conector de cabo de dados Starlink" (material)
  ganhou 6 de reparo: o compositor do roteiro não separa mão de obra de material nem de deslocamento.
- **No P8:** as etapas aplicam a régua da mão de obra também ao roteiro (`os_tarefas_fonte`: material de texto livre, `mo_fora_regex` e
  logística ficam fora, com o motivo em `fora`); a OS 196 da fixture prova (1 etapa + o final). Corrigir o compositor fica fora da agenda.

### [NOVO-agenda-86] A ordem das linhas não é a do serviço

- **Encontrado em:** Agenda de Produção, Fase 7c, P8 (a pesquisa da spec, 29/10/2026).
- **O quê:** o roteiro segue o `created_at` das linhas. Na OS-00069, "Testes e comissionamento" (bloco 3) vem antes de "Configuração" (4)
  e de "Instalação do novo sistema" (5); as 5 linhas têm o mesmo `created_at` e desempatam pelo id.
- **No P8:** a ordem das etapas é pela fase (diagnosticar → desmontar → executar → configurar → testar → entregar, pelas palavras de
  `agenda_config.tarefas_fases`, a resposta AG7-10a do dono) e, dentro da fase, a do roteiro ou do orçamento: o Vanderlei (a OS 194 da
  fixture) instala antes de testar.

### [NOVO-agenda-87] A descrição da linha está vazia nas 46 linhas da carteira

- **Encontrado em:** Agenda de Produção, Fase 7c, P8 (a pesquisa da spec, 29/10/2026, `sql/wf7cp8_03`).
- **O quê:** o texto da etapa só pode vir do nome da linha, que vai de 14 a 108 letras; 3 estão em caixa alta (o Lenine), 2 terminam com
  "(…)" e 1 começa com "Mão de obra - ".
- **No P8:** `_agenda_tarefa_texto` limpa o nome (caixa, "Serviço de", "Mão de obra - ", o "(…)", até `tarefas_texto_max` por palavra
  inteira); as 45 linhas reais da carteira estão no T4 de `agenda_fase7c_tarefas.sql`, byte a byte.

### [NOVO-agenda-88] O kit do orçamento conta como material

- **Encontrado em:** Agenda de Produção, Fase 7c, P8 (a pesquisa da spec, 29/10/2026).
- **O quê:** na ORÇ-00095, os 6 "Kit N — …" caem no predicado de material de texto livre (unidade `unit`, sem catálogo). A OS fica só
  com "Desmontagem do Gerador (cortesia)", e `os_duracao_sugerida` diz "sem base".
- **No P8:** as etapas seguem o mesmo predicado (uma régua só, `free_text_is_material`); o dono acrescenta a etapa numa frase
  (`servico_etapa`, a etapa nova com as palavras dele). Mudar o predicado do kit é do orçamento, não da agenda.

### [NOVO-agenda-89] Com a linha do dono, o fechamento fica uma semana depois do último dia de serviço

- **Encontrado em:** Agenda de Produção, revisão da etapa 7c (dom 01/11/2026; a sonda da semana real com a linha dos dias do dono e a 7b
  ligada: `scratchpad/agenda-pesquisa/f7c/rev-obj/sem-real-B-antes-campo.out` e `sem-real-B-ligado-campo.out`).
- **O quê:** a Vera (OS-97005, da fixture da 7a) sai "ter 24/11 m Alex+Gustavo(abertura), ter 24/11 t Alex, qui 26/11 m Alex, qui 26/11 t
  Alex, qui 03/12 t Gustavo(fechamento)": o fechamento do dono cai uma semana depois do último meio-dia de serviço do técnico. Igual com e
  sem a 7c (as duas sondas dão o mesmo), então é do motor da 7a/7b (a presença do dono pelos dias dele), não da 7c.
- **Na 7c:** nada (fora do escopo da etapa; a correção da revisão `20261102100580` não mexe no motor de presença). Fica para o fio principal
  conferir com a linha do dono gravada (o AG7-37) antes de ligar os dias da 7b.

### [NOVO-agenda-90] As etapas do dia não distinguem os meios-dias de estrada

- **Encontrado em:** Agenda de Produção, conferência da spec da 7d (05/11/2026, R6.9-4).
- **O quê:** `_agenda_tarefas_planejar` (7c P8) distribui as etapas pelos meios-dias do plano. Com `modo_viagem` ligado, a OS de viagem ganha
  meios-dias de estrada como meios-dias da própria OS (spec §3.3 d10), e a etapa pode cair num deles: a ficha diria o que fazer num dia de
  estrada.
- **Na Fase 7d:** sem conserto. Hoje nenhuma OS é de viagem e a 7c está em teste. O OK de `modo_viagem` avisa disso (R6.11).
### [NOVO-agenda-91] Pergunta com opções e sem ser crítica não tem caminho de resposta pela conversa — CONSERTADO EM PARTE no P6b da 7d; sobram `nfe_vincular` e `previsao_fornecedor`

- **Encontrado em:** Agenda de Produção, Fase 7d, P5 (05/11/2026), lendo o caminho de `agenda_decidir`.
- **O quê:** quem chega a `agenda_decidir` pela conversa e pela tela é `agenda_rascunho_aplicar`, que acha a pergunta em `agenda_decisoes_abertas`, e essa lista só leva
  `critica`. O `agenda_ver` foco decisões mostra as outras como "Também quero saber: …", sem número. Quem tem opções e não é crítica (`dias_semana`, a `equipe_cadastro` de
  contato e de chamada, a `situacao` e a `estimativa`) pede "responda 1 ou 2 em *agenda pendências*", e a resposta dá "Não tenho decisão da agenda esperando você agora".
  Os testes da 7a e da 7b chamam `agenda_decidir` direto, e por isso nunca viram. As perguntas com outra saída (os dias ditos no `os_planejar`, a frase da disponibilidade)
  chegam ao dono por ela.
- **Na Fase 7d:** a `combinar` entrou em `agenda_decisoes_abertas` (`20261107100400`), porque sem isso ela nasceria sem resposta. Os tipos da 7a e da 7b ficam como estão:
  o conserto é uma linha, mas muda o que o dono já vê hoje, e não é do pacote. Confirmado rodando só para a `combinar` (C3v); nos outros tipos, por leitura.
- **Cuidado:** a lista numerava por `perda_em`: ao entrar um tipo novo, "Decisão 1" passaria a poder ser outra. Desde o P6b as críticas vêm primeiro.
- **Consertado em parte (Fase 7d, P6b, 06/11/2026, migration `20261107100550`, ainda não aplicada):** `agenda_decisoes_abertas` passa a levar `situacao`, `estimativa`, `reavaliar`,
  `reestimar`, `ficha_estimativa`, `dias_semana`, `equipe_cadastro` (chamada e contato) e `diaria_ligar`, depois das críticas, e elas saem de "Também quero saber".
  `agenda_rascunho_aplicar` pergunta qual quando há mais de uma esperando, confere a decisão e a opção nas palavras do dono, e a releitura diz de qual pergunta é a opção.
  Prova pelo caminho real: `supabase/tests/agenda_fase7d_responder.sql`. Inventário: `notas-fase7d.md`, seção P6b.
- **Sobra, sem conserto:** `nfe_vincular` e `previsao_fornecedor` nascem com opções e dizem "Me diga o número ou o nome", mas `agenda_decidir` não as decide ("Essa pergunta não é de
  decisão."). Elas seguem sem número, em "Também quero saber". O caminho delas é `material_informar` com o `aviso` (a nota ou a mensagem, com a OS), que funciona pelo nome. O
  número não tem caminho no banco: "1" recebe "Essa pergunta não tem número de decisão: me responda com as suas palavras." e a pergunta. Em produção hoje: 1 `nfe_vincular` aberta. Saídas:
  um ramo em `agenda_decidir` que grave pelo caminho do aviso, ou o modelo mapear a opção para a OS dela (é o que o P8 ensina), ou trocar o texto para "Me diga o nome". Nenhuma é do P6b.
- **Com *gestor, só propor*:** `situacao`, `estimativa`, `reavaliar` e `reestimar` têm número e a resposta é recusada, como já era em `agenda_decidir` (hoje a `estimativa` do Giancarlo). Quem
  responde ouve o porquê na hora. Volta a responder quando o freio soltar.

### [NOVO-agenda-103] `lugar novo:` com nome curto passa no rascunho e cai no CHECK no *grava*
- **Onde:** `20261107100870`, l. 104: a régua de 2 letras só vale sem o prefixo.
- **Efeito:** `lugar novo: B`, `lugar novo: 1` e `lugar novo: a, SC` param no CHECK de `agenda_locais.nome` e seguram os outros itens até corrigir ou *descarta*. Nada grava errado.
- **Origem:** leitura independente do SQL da Onda 4 da 7d, 06/11/2026 (`f7d/rev4/achados.md`). Não travou publicar em teste.

### [NOVO-agenda-104] " que " depois da data vira passado em frases sem vírgula
- **Onde:** `_agenda_data_no_passado` (M7, Onda 4 da 7d).
- **Efeito:** "chega dia 20 que ele já está de volta", "entra dia 20 que veio na proposta assim" e "ele busca dia 20 que o João saiu de férias" dão 20/10 em vez de 20/11. A data sai por extenso antes do *grava*.
- **Origem:** mesma leitura. Efeito do que a decisão pediu.

### [NOVO-agenda-105] Lugar com "em seco", doca ou rampa vira linha nova ou recusa
- **Onde:** M6, Onda 4 da 7d.
- **Efeito:** "na marina Tedesco em seco", "doca da Kalmar" e "rampa da Tedesco" viram linha nova; "em seco na Marina Itajaí" e "na água na Marina Itajaí" viram recusa. O prompt manda separar "em seco" para `bem_onde`; a releitura mostra e a correção recolhe a linha.
- **Origem:** mesma leitura.

### [NOVO-agenda-106] O laço do *desfaz* só fechou para OS `completed`
- **Onde:** M9, Onda 4 da 7d.
- **Efeito:** OS `invoiced` (7 na bancada) ou `cancelled` (32) volta os dias com "como estava", e o tique seguinte tira de novo. Cada volta pede 1 *desfaz* do dono. Não mexe em dinheiro, e o código anterior já fazia igual.
- **Origem:** mesma leitura.

### [NOVO-agenda-107] Lugar `outro` não corrige a UF pela conversa
- **Onde:** `_agenda_local_criar`.
- **Efeito:** "Sítio do Zé, PR", *desfaz*, "lugar novo: Sítio do Zé, RS" reativa com PR, sem avisar. Só pesa com a viagem ligada: está na lista de "OK ligar a viagem".
- **Origem:** mesma leitura.

### [NOVO-agenda-108] *desfaz* com mais de uma mudança não alcança a que não tem OS
- **Onde:** `agenda_acao_desfazivel` (`20261029100950:306`). A lista "Qual? … Diga *desfaz* e o nome." traz a ação sem OS pelo próprio texto, e nenhum nome a resolve: `agenda_resolver_os` só acha OS.
- **Efeito:** com a ação `assumir` de uma pergunta sem OS (`padrao_do_dono`, `fornecedores_prazo`) e outra mudança desfazível, a pergunta só volta por *desfaz a última*, se ela for a última. Sozinha, *desfaz* a reabre direto. Nada grava errado, e o dono ainda pode responder com as palavras dele: o dado não depende da pergunta aberta. A mesma coisa vale para as ações `gestor` e `equipe`, de antes da 7f.
- **Na Fase 7f (P2):** sem conserto. A R8.5-10 fixa o texto "*desfaz* mostra a lista" e não recria `agenda_acao_desfazivel`. Saída para quem for mexer: acrescentar à lista um número por item, ou um nome guardado em `antes.rotulo`. O dono é avisado em `fase7f-oks.md`.
- **Origem:** Fase 7f, P2 (07/11/2026), levando a frase da §6.3 até o estado depois (P7b).

### [NOVO-agenda-109] A crítica que vence pelo prazo ia entrar como decisão do dono — FECHADO no P2b
- **Onde:** `agenda_decidir` (`20261109100100`). A §5.2 chamava o canal `prazo` pelo caminho de sempre: `agenda_propor` e `agenda_aplicar` com `dono` e `p_autor` nulo.
- **O que aconteceu:** o 1º P2 construiu "crítica nunca vence sozinha", por um pedido que contrariava a resposta do dono em `ag7-veto` ("Sim, sem resposta fica como ele propôs", 30/10). O P2 apontou a divergência, e o P2b desfez. Na mesma leitura, o 1º P2 atribuiu a `agenda_propor` o erro de `_autor_da_agenda`: estava errado, ele vinha de `_agenda_decidir_diaria`, numa diária. `agenda_propor` e `agenda_aplicar` aceitam autor nulo.
- **O defeito de verdade:** com `dono`, a ação nascia com origem `dono`, fora do *o que mudou* e do aviso, que só contam motor e vigia; a duração sugerida virava `aceita`; o dia pedido virava fixado por ele. Ninguém saberia da mudança, e ela pareceria dele.
- **Como ficou:** pelo canal `prazo`, `agenda_decidir` propõe e aplica com origem `vigia` e sem autor, como as rodadas automáticas, sem tocar em `agenda_propor` nem `agenda_aplicar`. `respondida_por` nulo. O canal recusa autor. A ação sai crítica, com `pergunta_id`, desfazível. Nunca vencem: efeito opcao com prometido, ou com dia que o cliente ou a equipe já sabem (relidos na hora), `remarcar_confirmado`, diária, aprendizado, `cliente_*`, tipo fora de `veto_tipos`, modo fora de ligado, freio ligado.
- **Prova:** `agenda_fase7f_perguntas.sql`, P4f, P4g, P4n, P10h4 a P10h6. O `ok_marcacao` da 7g segue o mesmo caminho (`spec-fase7g.md` §5.5).
- **Origem:** Fase 7f, P2 e P2b (07/11/2026).

### [NOVO-agenda-110] Soltar o freio fecha de uma vez o que venceu durante ele
- **Onde:** `_agenda_gestor_vetos`, bloco da 7f (`20261109100100`).
- **Efeito:** com `gestor_so_propor` ligado nada vence, e `veto_teria_em` marca. No 1º tique depois de soltar, toda pergunta com `veto_ate` vencido e mostrada antes dele fecha, cada uma com a sua ação e o seu *desfaz*. Só pega quem teve o prazo escrito: a linha só escreve prazo com o freio solto, então isso exige freio ligado depois de mostrar. Efeito `nada`: nenhuma muda a agenda.
- **Na Fase 7f (P2):** sem conserto, e dito ao dono em `fase7f-oks.md`, item 5. Prova: P6e.
- **Origem:** Fase 7f, P2.

### [NOVO-agenda-111] A linha da pergunta pode não dizer o que está perguntando
- **Onde:** `_agenda_pergunta_linha` e `_agenda_titulo_da_pergunta` (`20261109100100`, `20261107100850`), lidas pela 1ª vez no bloco do P3.
- **Efeito:** o título é a 1ª frase, em até 90 letras. Na carteira real de 07/11: "Decisão 2: Na agenda conto com Alex: você disse todo dia útil." é uma afirmação, sem o "está certo?" nem as opções; "Chegou por e-mail a nota 495411 da Tamoyo (SC, sem cadastro), despachada sáb 31/10: deve…" corta antes da pergunta. A resposta pelo número funciona, mas quem lê só o bloco não sabe o que responder.
- **Na Fase 7f (P3):** sem conserto: R8.4 pede a linha curta, com a pergunta inteira em *agenda pendências*, e é o `(e mais N em *agenda pendências*)` que aponta para lá. No nível mínimo essa linha sai. Dito ao dono em `fase7f-oks.md`, item 6. O ajuste, se o dono pedir, é no título, não no bloco.
- **Origem:** Fase 7f, P3.

### [NOVO-agenda-112] `perguntas_vezes_max` não vale no bloco
- **Onde:** `agenda_bloco_do_fechamento` (`20261109100200`).
- **Efeito:** as linhas antigas mostravam a pergunta não crítica em até 2 fechamentos. O bloco segue `agenda_perguntas_em_ordem`, que não olha `mostrada_vezes` (§5.3): sem resposta e sem prazo, a mesma pergunta volta todo dia até expirar, e as de baixo esperam. Em 07/11, `padrao_do_dono` tem 4 mostras, sem `expira_em`, e `estimativa` tem 5.
- **Na Fase 7f (P3):** fica. Cortar pelo `perguntas_vezes_max` tiraria `padrao_do_dono` do bloco, contra AG7-02 (os dias do dono primeiro), e sem mostrar não há prazo escrito, então ela nunca venceria. Com o prazo ligado, quem pode vencer sai sozinha. Dito ao dono em `fase7f-oks.md`, item 6.
- **Origem:** Fase 7f, P3.

### [NOVO-agenda-113] `bloco_compras_du` e `bloco_compras_max` ficaram sem leitor
- **Onde:** `agenda_config` (`20261109100000`).
- **Efeito:** R8.4 trocou `_agenda_bloco_compras` pelo texto de `p_linhas`, e quem decide o que entra é a perda da linha `compras` (`compras_aviso_du`). Os 2 parâmetros existem, têm CHECK e não mudam nada.
- **Na Fase 7f (P3):** sem conserto: tirar coluna é outra migration, e o P1 já está fechado. Quem mexer neles não vê efeito.
- **Origem:** Fase 7f, P3.

### [NOVO-agenda-114] A revisão do mês cheia não cabe em 1.000 com o bloco
- **Onde:** `textoComOBloco` (`ai-daily-briefing/secretario-tarde-texto.ts`).
- **Efeito:** com 5 cobranças e 950 letras, nada do que é do Secretário pode ceder: as linhas com letra e a frase de como responder são o assunto da revisão. Com o mínimo do bloco (veredito e 1ª decisão, ~230 letras) o texto da simulação chegou a 1.087. O Aceite 4 da §11 diz "fechamento ≤ 1.000". **Nas tardes reais** (`sql/wf7f_p3_fechamentos`, 10 turnos de 23/10 a 06/11, só tamanhos): com o mínimo de 207 letras, o da carteira de 07/11, 1 a 2 de 10 passariam (revisão do mês de 03/11, 1.003; revisão da semana de 04/11, 1.045, ou 972 se o "Amanhã" sair inteiro); com o mínimo mais longo, 338 letras, 3 a 5 de 10, até 1.176.
- **Na Fase 7f (P3):** vale "o veredito e a 1ª decisão nunca saem" (R8.4), e o texto sai inteiro, acima do limite, sem o corte duro, como o retorno faz com "Ainda esperando hoje". O `bloco_grande` do P7 tem de contar isso sem tratar como defeito de leitura. Dito ao dono em `fase7f-oks.md`, item 6.
- **Origem:** Fase 7f, P3.
### [NOVO-agenda-115] A ficha que o gestor segurou não era exceção, e com o lote só chegaria depois do dia
- **Onde:** `_agenda_classe_da_saida` (20261109100000): a ação `equipe` com `depois.motivo = 'ficha_segurada'` ("Não mandei a ficha de seg 09/11 a Alex… Fale com Alex.") não tem alocação nem mensagem ligada enviada, e a exceção da §3.1 item 4 pede alguém que já saiba.
- **Efeito:** 3 dos 5 avisos reais de 03 a 07/11 eram só ela, para o mesmo dia ou o próximo dia útil (`sql/wf7f_p4_acoes_dos_avisos`, só SELECT). Pela regra da spec, o lote a guardaria para o fechamento das 17:30 do dia do aviso; a de sáb 07/11, para seg 09/11 às 17:30, depois do dia em que o Alex não sabia que tinha serviço.
- **Na Fase 7f (P4):** `_agenda_e_excecao` a conta como exceção quando o dia é até o próximo dia útil (O1i). `_agenda_classe_da_saida` não foi recriada: a ordem do Mudou do bloco (P3) ainda não a põe na frente. Quem recriar a classe soma a regra lá e tira a de `_agenda_e_excecao`.
- **Origem:** Fase 7f, P4.
### [NOVO-agenda-116] Com o lote, o que muda depois do fechamento de sexta ou no sábado espera a segunda às 17:30
- **Onde:** o lote (`agenda_aviso_pecas` com `_agenda_lote_ligado`) e o Secretário da tarde, que não roda no sábado.
- **Efeito:** a mudança que não é exceção fica com `contada_em` nulo até o próximo bloco. Da sexta 17:30 à segunda 17:30 são 3 dias sem a agenda falar, fora a exceção. `_agenda_mudancas` lê os últimos 7 dias: nada some, mas chega tarde. Dito ao dono em `fase7f-oks.md`, item 7.
- **Origem:** Fase 7f, P4.
### [NOVO-agenda-117] A decisão crítica sai na mensagem da quinta e de novo no fechamento meia hora depois
- **Onde:** `agenda_bloco_do_fechamento` (20261109100200): as decisões tiram o que um aviso de hoje levou, menos a crítica (a regra das linhas de antes).
- **Efeito:** na quinta, a crítica que a mensagem das 17:00 levou volta no bloco das 17:30 (O4h). As não críticas não voltam. Não mudei: é a regra do P3, e a crítica perde amanhã. O P7 pode querer olhar.
- **Origem:** Fase 7f, P4.
### [NOVO-agenda-118] A mensagem da quinta que perde o tique das 17:00 e o das 17:15 sai às 18:00, depois do fechamento
- **Onde:** `_agenda_comunicar_quinta` + `agenda_aviso_enfileirar` (a pausa do fechamento, `gestor_aviso_pausa_inicio`/`_fim`, 17:25 a 18:00).
- **Efeito:** a quinta tenta em todo tique a partir de 16:50 até sair (a chave só nasce no enfileirar). Se os tiques de 17:00 e 17:15 falharem, ela cai na pausa e sai às 18:00. O bloco das 17:30, sem a mensagem, mostra a semana e as perguntas; a das 18:00 repete as perguntas. Não medi quantas vezes os tiques das 17:00 e das 17:15 falham.
- **Origem:** Fase 7f, P4.
### [NOVO-agenda-119] A conta e o texto do aviso moram em 2 lugares
- **Onde:** `_agenda_lote_mudancas` e `_agenda_lote_fora` (20261109100300) copiam a correção da OS em duas linhas e o "ficou de fora" de `agenda_aviso_pecas`, que não foi mudada fora dos blocos (a cópia confere). `_agenda_lote_texto` junta como o montador TS `juntar`.
- **Efeito:** quem mudar o aviso num lugar tem de mudar no outro. O O4v e o teste do montador conferem o mesmo texto letra a letra; a correção do estimar e o "ficou de fora" não têm caso que os compare (a fixture não tem proposta com `fora`).
- **Origem:** Fase 7f, P4.
### [NOVO-agenda-120] A rodada comunicar passa a rodar a cada tique, e em sombra já escreve
- **Onde:** `task-automations/agenda-comunicar.ts` (o passo 0e) chama `agenda_comunicar_rodar`, que até o P3 não tinha chamador.
- **Efeito:** com os 6 modos desligados (produção hoje), ela volta na hora, sem linha. Depois do dado `20261109100900` (os 6 em sombra), ela grava 1 linha em `agenda_vigia_rodadas` por tique (rotina `comunicar`), o `destrava` das abertas 1 vez por dia e o `veto_teria_em` do teto do P2 (a medida da sombra), além de `contagens.lote_guardaria` e `contagens.quinta.quinta_diria`. Nenhuma mensagem. O replay mostrou o `veto_teria_em` em 1 pergunta por rodada.
- **Origem:** Fase 7f, P4.
### [NOVO-agenda-121] *agenda pendências* acima das 1.800 letras dava "permission denied" (em produção desde a 7d)
- **Onde:** `_agenda_ver_decisoes` (7d, 20261107100860) é invoker e chama `_agenda_titulo_da_pergunta` no corte (a linha "Também esperam: …"), e a 7d deixou essa função sem grant nem para `service_role` (20261107100850). O WhatsApp chama `agenda_ver` como `service_role`, e o painel com o JWT do administrador.
- **Efeito:** quando o "Também quero saber" passa das 1.800 letras, o foco inteiro falha, e o dono lê "Não consegui ler a agenda agora". Em 06/11 o foco tinha 1.697 letras; hoje, 1.622 na carteira real. A fixture da 7f, com 8 abertas no tamanho real, já passa. Os testes da 7d não pegaram porque rodam como dono do banco; o eval K140 pegou.
- **Na Fase 7f (P7):** grant de `_agenda_titulo_da_pergunta` a `authenticated` e `service_role` em 20261109100600 (é texto puro, imutável; o anon continua fora). O V1m2 confere a porta; de ponta a ponta, quem prova é o eval K140 (o V1m roda na mesma sessão em que o dono do banco já leu o foco, e o plpgsql reaproveita o plano: ali não morde). T0a e T0b de `agenda_fase7d_correcao2.sql` mudaram de propósito.
- **Origem:** Fase 7f, P7.
### [NOVO-agenda-122] *agenda espera* não alcança o prazo próprio, e hoje não muda nenhuma pergunta real
- **Onde:** `agenda_veto_dito` (20261109100600). O gatilho `_agenda_perguntas_antes` só leva `veto_espera` de nulo a `dono`; as perguntas com relógio próprio (7a, 7b, 7c) nascem com `veto_espera = tipo`, e as de dinheiro e de cliente com `dinheiro` e `cliente`.
- **Efeito:** para elas a palavra responde "já espera você" ou "tem prazo próprio, até …": o prazo do 7a, do 7b ou do 7c continua valendo, e a saída é responder a pergunta. Na carteira real de hoje (`sql/wf7f_p7_delta`), as abertas com nome (Giancarlo, Lenine e Vanderlei) são assim, e a única que vence pela 7f é a dos dias do dono, que fica fora da palavra (AG7-37): *agenda espera* não mudaria nada hoje.
- **Na Fase 7f (P7):** sem conserto: estender a palavra ao relógio de outra etapa mexe no que o 7a, o 7b e o 7c decidem, e a spec não pede.
- **Origem:** Fase 7f, P7.
### [NOVO-agenda-123] A pergunta que passou a esperar o dono não volta a ter prazo
- **Onde:** `_agenda_perguntas_antes` (20261109100600): `veto_espera` não volta de `dono` a nulo, e *agenda espera* não tem *desfaz*.
- **Efeito:** o dono que disser *agenda espera* por engano não tem como devolver o padrão àquela pergunta; ela só fecha com a resposta dele. Pelo desenho (§5.7: "nunca mais vence"), é o esperado; a releitura não promete volta.
- **Na Fase 7f (P7):** sem conserto: um *desfaz* da espera pediria uma ação nova e o gatilho de volta.
- **Origem:** Fase 7f, P7.
### [NOVO-agenda-124] Com decisões longas e prazo em mais de uma, a linha de como responder pode sair pelo corte
- **Onde:** `_agenda_ver_decisoes`: o corte do "Também quero saber" (7d) e, se ainda não couber, o `_agenda_juntar` de sempre, que tira linhas do fim.
- **Efeito:** com as 3 decisões da fixture (de 330 a 440 letras) e prazo em 1, o foco fica em 1.792 de 1.800 letras. Com prazo em 2 ou 3, a linha de como responder, que agora leva o *agenda espera*, é a primeira a sair, e no lugar fica "(e mais 1 linha)". As decisões continuam inteiras. Hoje a carteira real tem 2 decisões e nenhum prazo (o freio).
- **Na Fase 7f (P7):** sem conserto: mudar o corte de sempre é da 7d; o P8 confere o tamanho no pós-deploy.
- **Origem:** Fase 7f, P7.
### [NOVO-agenda-125] *agenda espera* não passa pelo whatsapp-webhook de hoje: a edge entra na publicação da 7f

- **Encontrado em:** Agenda de Produção, Fase 7f, P8 (08/11/2026), no grafo de import das edges contra `d8055efc` (`f7f/p8/afetadas.mjs`).
- **Onde:** `whatsapp-webhook/index.ts` usa `ehComandoDaAgendaLigada` (`_shared/agenda/executar.ts`), que lê `lerComandoDaAgenda` (`_shared/agenda/comandos.ts`); o P7 ensinou *agenda espera <nome>* nos dois. A R8.13 lista 4 edges, sem o webhook.
- **Efeito:** o webhook no ar (v78, árvore de `d8055efc`) não reconhece "agenda espera Nelson": o `lerComandoDaAgenda` de `d8055efc` devolve null (`f7f/p8/velho/prova-palavra.ts`). Sem pergunta de comprovante esperando, o texto vai ao assistente do mesmo jeito; com ela esperando, o roteamento do texto do dono pode tratá-lo como resposta ao comprovante. É o caso do *agenda locais* na 7d (R6.11).
- **Na Fase 7f (P8):** o webhook entra no passo 2 do roteiro (5 edges, não 4). Nenhum código muda. Ele está no item 14 do retorno: a janela de seg 23/11 depois das 19h vale para ele também.
- **Origem:** Fase 7f, P8.

### [NOVO-agenda-126] Depois da 7f, os md5 da 7d dão "diferentes" em 9 funções, e o ligar-fase7d.sql pede o da 7d verde

- **Onde:** `sql/wf7d_md5_esperado.sql` (4 que a 7f recria: `_agenda_ver_decisoes`, `agenda_decidir`, `agenda_desfazer`, `agenda_saude`) e `sql/wf7d_md5_7a_sem7b7c7d.sql` (5: `_agenda_gestor_vetos`, `_agenda_perguntas_antes`, `agenda_aviso_pecas`, `agenda_fechamento_registrar`, `agenda_textos_do_fechamento`). O `publicar/exec/ligar-fase7d.sql` pede, para `v_pos_deploy_verde`, que "o wf7d_md5_esperado bateu".
- **Efeito:** com a 7f no ar, os dois dão 92 de 96 e 72 de 77, de propósito e para sempre. Quem for ligar um modo da 7d depois da 7f não tem como confirmar o verde que o cabeçalho pede.
- **Na Fase 7f (P8):** `sql/wf7f_md5_7d_sem7f.sql` junta as 4 listas da 7d sem as 9 (parte A, 269 funções) e confere as 10 que a 7f recria, tirados os blocos dela, contra o md5 de antes tirado de produção (parte B). Vale antes e depois da 7f (conferido no replay e em produção, 08/11). O roteiro da 7f diz para usá-lo no lugar dos da 7d. O `ligar-fase7d.sql` não foi mudado: a troca da frase do cabeçalho é do fio.
- **Origem:** Fase 7f, P8.

### [NOVO-agenda-127] A 100000 da 7f trava 6 tabelas, não 3

- **Onde:** `20261109100000_agenda_fase7f_base.sql`. A R8.14 fala de ALTER TABLE em `agenda_config`, `agenda_perguntas` e `agenda_equipe_mensagens`.
- **Efeito:** medido em `pg_locks` no replay (`f7f/p8/travas.mjs`, `travas.out`): ACCESS EXCLUSIVE também em `agenda_acoes`, `agenda_vigia_rodadas` (a lista das rotinas, pelo ampliador) e `agenda_cliente_mensagens` (o SET EXPRESSION de `modelo` e a lista dos tipos); SHARE em `agenda_equipe_mensagens` e `agenda_cliente_mensagens` (os índices). `agenda_vigia_rodadas` é escrita por toda rodada de todo tique: um tique que pegar a migration no meio espera, ou a migration estoura o `LOCK_TIMEOUT` e cai inteira (nada fica). A 100300 trava `agenda_dono_avisos`.
- **Na Fase 7f (P8):** o roteiro (`fila-do-dono/fase77f-publicar.md`) começa a 100000 logo depois de um tique, à noite, com `LOCK_TIMEOUT=5s`, e lista as 6.
- **Origem:** Fase 7f, P8.

### [NOVO-agenda-128] A resposta da equipe vai à última mensagem que saiu: o SIM ao convite pode virar o OK da ficha

- **Encontrado em:** Agenda de Produção, Fase 7f, P5 (08/11/2026), no E11j de `agenda_fase7f_equipe.sql`.
- **Onde:** `agenda_resposta_da_equipe`: a mensagem a que ele responde é a última que o sistema começou e ainda espera resposta (a regra da Fase 3). O P5 só estica a validade do convite até o prazo dele.
- **Efeito:** o convite sai quarta 10:15 para sexta; a ficha de quinta sai quarta 19:30; o "sim" das 20:00 confirma a ficha de quinta, e o convite continua sem SIM. Na quinta 19:30 ele vence, e a pessoa sai de sexta (o dono recebe o acorde "não respondeu ao convite"). O mesmo com o previsto ou a mudança mandados depois do convite: o "ok" é só ciência deles. Quando duas mensagens saem no mesmo instante (a mudança das 19:30 e a da hora), o empate é pela hora de criação, que é a mesma.
- **Na Fase 7f (P5):** sem conserto: a gramática fixa da Fase 3 responde à última mensagem, e ler "a qual delas" pede IA (§12, fora). A saída é o dono, pelo acorde do vencido, e a pessoa pode responder de novo antes do prazo. Entra no "Antes de ligar" do convite como risco a medir (os vencidos que tinham resposta depois do convite).
- **Origem:** Fase 7f, P5.

### [NOVO-agenda-129] "Não posso quarta" depois da validade da resposta é o "não vou" de amanhã

- **Encontrado em:** Agenda de Produção, Fase 7f, P5 (08/11/2026), escrevendo o E6.
- **Onde:** `agenda_resposta_da_equipe`, o ramo do "não vou" sem mensagem pendente (`m.id is null`): antes do fim da manhã, hoje; depois, o próximo dia útil. É da Fase 3.
- **Efeito:** o previsto sai quinta 19:30. Até as 09:30 de sexta (`equipe_resposta_validade`, 14 h), "não posso quarta" vai ao dono sem remanejar (o P5). Depois disso, sem mensagem pendente, a mesma frase vira o "não vou" do próximo dia útil e tira a pessoa do plano daquele dia. Com o previsto ligado, a equipe passa a ter mais motivo para responder depois.
- **Na Fase 7f (P5):** sem conserto: mudar o "não vou" sem mensagem é da Fase 3, e o P5 não recria esse ramo. Hoje não chega a ninguém (o Alex não tem telefone). Vai para a lista "antes de ligar" do previsto.
- **Origem:** Fase 7f, P5.

### [NOVO-agenda-130] `_agenda_tecnico_declarado` não olha `substituida_em`: o padrão do dono substituído continua declarando

- **Encontrado em:** Agenda de Produção, Fase 7f, P5 (08/11/2026), no controle do E4d2 (`agenda_fase7f_equipe.sql`): substituir a linha do dono não tirava o Alex do declarado.
- **Onde:** `_agenda_tecnico_declarado` (`20261102100000:1260`, 7c): `min(d.criado_em)` das linhas `origem = 'dono'` com `dias_semana`, sem `d.substituida_em is null`.
- **Efeito:** quem o dono declarou e depois tirou (o "o Rafael saiu" do K94 substitui o padrão) continua técnico declarado: sai da proteção do novato (7b/7c) e, no P5, nunca é convidado (o convite é só para quem não tem dia declarado).
- **Na Fase 7f (P5):** sem conserto: a função é da 7c e lida por dentro do motor. O controle do E4d2 usa o cadastro recente. Para o fio.
- **Origem:** Fase 7f, P5.

### [NOVO-agenda-131] A saúde da comunicação ainda não conta a equipe

- **Encontrado em:** Agenda de Produção, Fase 7f, P5 (08/11/2026).
- **Onde:** `_agenda_saude_comunicacao` (P7, `20261109100600`). O P7 deixou "os da equipe e do cliente (aceites 6 e 7) para o P5 e o P6".
- **Efeito:** o aceite 6 da §11 (nenhuma ficha de dia com convite sem SIM; até 1 mudança das 19:30 por pessoa e dia; previstos, mudanças, convites por resposta, por semana) não aparece na saúde. O teste prova as regras (E4b, E2e, E7), mas a saúde não as mede em produção.
- **Na Fase 7f (P5):** não recriei `_agenda_saude_comunicacao`: ela está na lista dos 38 md5 do P8, e o pacote seguinte (o dado do P5 e do P6, o pós-deploy, os md5) é o lugar dela. Fica como pedido a ele, com os 2 zeros (`ficha_sem_sim`, `mudanca_19h_repetida`) e os números da equipe.
- **Origem:** Fase 7f, P5.

### [NOVO-agenda-132] A mudança decidida à noite só sai às 07:30

- **Encontrado em:** Agenda de Produção, Fase 7f, P5 (08/11/2026), no E3f.
- **Onde:** `_agenda_equipe_mudanca_na_hora`: fora da janela da equipe (07:30 a 20:00), espera o próximo tique dentro dela, para não ser recusada de vez (a lição de setembro).
- **Efeito:** o dono decide às 21:00 que "amanhã o Alex não precisa vir"; a mensagem sai às 07:30, meia hora antes do início das 08:00. Se a pessoa sai de casa antes, chega à toa.
- **Na Fase 7f (P5):** sem conserto: a janela é do dono (`equipe_janela_inicio`). O acorde da noite continua dizendo ao dono "avise ele" (a mensagem ainda não está na fila), e é ele quem decide ligar.
- **Origem:** Fase 7f, P5.

### [NOVO-agenda-133] A ficha que não comporta a semana (mais de 600 letras) sai sem ela, e a semana não sai sozinha

- **Encontrado em:** Agenda de Produção, Fase 7f, P5 (08/11/2026), no E11x.
- **Onde:** `_agenda_rotina_ficha` e `_agenda_rotina_como_foi` (o P5): a semana só vai junto quando a ficha e ela cabem em 600 letras; e o passo previsto não manda a quem "tem ficha" de amanhã (R8.5-17: não recriar o que já foi à fila).
- **Efeito:** com a ficha perto de 600 letras (várias OS no dia, as etapas, o acesso do 7d), a pessoa não recebe o previsto naquela quinta. A R8.5 conferiu que a ficha + o previsto cabem em 600 (440 + ~70); o caso é raro.
- **Na Fase 7f (P5):** a escolha segura: nunca a 3ª mensagem nem a ficha cortada. A saúde do pacote seguinte pode contar "previsto que não coube".
- **Origem:** Fase 7f, P5.

### [NOVO-agenda-134] A semana de 16/11 termina na quinta: sexta 20/11 é feriado nacional (Consciência Negra)

- **Encontrado em:** Agenda de Produção, Fase 7f, P6 (08/11/2026), no C1c e na produção (`sql/wf7f_p6_estado`: `agenda_feriado('2026-11-20')` = "Consciência Negra", `agenda_dia_util` falso).
- **Onde:** o texto aprovado da semana prevista (AG7-36) mostrava "(segunda 16/11 a sábado 21/11)"; a spec (R8.5-25) diz "sai a sexta". Pelo calendário (`agenda_dia_util`: sem sábado com `sabado_util` falso, sem feriado), a semana de 16/11 vai de segunda 16/11 a quinta 19/11.
- **Efeito:** o cliente lê "(segunda 16/11 a quinta 19/11)". É o certo pela regra de R8.5-25 (o fim vem do calendário; o texto aprovado não muda), mas o dono aprovou o cartão com outra data no exemplo. O sábado só entra quando o plano marca o sábado (aí o texto é o do cartão, C2a).
- **Na Fase 7f (P6):** `_agenda_cliente_camada` calcula a faixa pelo calendário; o item 11 de `fila-do-dono/fase7f-oks.md` mostra ao dono o texto com o feriado.
- **Origem:** Fase 7f, P6.

### [NOVO-agenda-135] Fora da semana dita, o cliente ouve o dia exato pelo aviso de hoje (M6 remarcado); o texto "Se mudar" aprovado fica sem uso

- **Encontrado em:** Agenda de Produção, Fase 7f, P6 (08/11/2026), no C4c.
- **Onde:** depois da semana enviada, o prometido é a faixa dela (`_agenda_cliente_prometer`). Se o plano sai da semana, `_agenda_cliente_risco` vê o risco e `_agenda_cliente_atraso` registra o `pode_atrasar` `remarcado` (firme): "O serviço no seu veleiro, que estava entre segunda (23/11) e sexta (27/11), precisou passar para segunda (30/11), pela manhã. Desculpe pela mudança. Pode ser? Responda SIM ou me diga outro dia.". O pedido do fio para o P6 é "fora da semana, como hoje"; a spec (§5.6) pedia a variante `semana:mudou` ("precisou passar para a semana de 23/11", o texto "Se mudar" que o dono aprovou em AG7-36) e a mudança da promessa sempre `pedida` (item 3 do registrar, com `_agenda_cliente_motivo_da_mudanca`).
- **Efeito:** o cliente da semana prevista que tem o serviço remarcado para outra semana ouve o dia exato antes da véspera (contra o espírito de AG7-16), e o texto "Se mudar" aprovado não sai por caminho nenhum. Hoje toda mensagem nasce pedida (0 dias aprovados), então o dono vê cada uma antes.
- **Na Fase 7f (P6):** não construídos: a variante `mudou`, o item 3 do registrar e `_agenda_cliente_motivo_da_mudanca`. Decidir no pacote seguinte (ou pedir ao fio) se o "Se mudar" substitui o M6 remarcado para a OS em camada.
- **Origem:** Fase 7f, P6.

### [NOVO-agenda-136] A semana que o dono não aprova a tempo não volta: o cliente fica só com a véspera

- **Encontrado em:** Agenda de Produção, Fase 7f, P6 (08/11/2026), no C9f.
- **Onde:** `_agenda_cliente_semana`. Nos 3 primeiros dias aprovados do tipo, cada semana nasce `pedida` (a pergunta `cliente_aprovar`) e vale até o fim da janela do dia de envio (19:00). Vencida sem o *manda cliente*, ela conta como "já tem" daquela semana e não nasce de novo; a segurada também.
- **Efeito:** sem resposta do dono no dia, aquele cliente não recebe a semana; o dia exato vai na véspera como sempre. É a escolha de não repetir a mesma pergunta ao dono a cada dia (R8.10: "cada M12 é +1 pergunta ao dono"). A recusada pelo teto, pela hora ou pela leitura de agora tenta de novo no dia seguinte (R8.5-22, C9d).
- **Na Fase 7f (P6):** dito ao dono no item 11 de `fase7f-oks.md`.
- **Origem:** Fase 7f, P6.

### [NOVO-agenda-137] O registro pergunta ao dono antes de saber se o cliente pode receber (telefone, conversa)

- **Encontrado em:** Agenda de Produção, Fase 7f, P6 (08/11/2026), lendo `_agenda_cliente_registrar` (da Fase 5, `20261031100850`).
- **Onde:** a pergunta `cliente_aprovar` nasce no registro; o telefone, o opt-out e a conversa no último ano (d10) só são conferidos no enfileirar (`_agenda_cliente_enfileirar`), depois do *manda cliente*.
- **Efeito:** para o cliente sem telefone ou que nunca escreveu à HBR, o dono aprova uma mensagem que depois é recusada (`sem_telefone`, `sem_conversa`). Vale para todos os tipos desde a Fase 5; a semana não insiste (NOVO-agenda-136).
- **Na Fase 7f (P6):** não mudado (o registro só ganhou a regra das camadas). Para um pacote de correção do cliente.
- **Origem:** Fase 7f, P6.

### [NOVO-agenda-138] A saúde da comunicação ainda não conta o cliente (aceite 7 da §11)

- **Encontrado em:** Agenda de Produção, Fase 7f, P6 (08/11/2026).
- **Onde:** `_agenda_saude_comunicacao` (P7) não tem os zeros do cliente da §11 (aceite 7: `dia_exato_cedo`, `promessa_mudou_sem_dono`, "semana nunca conta como dia ouvido") nem as métricas (semanas enviadas, mudanças que chegaram ao cliente). Como o NOVO-agenda-131 para a equipe.
- **Efeito:** depois de ligar, nenhum número da saúde mostra se a semana saiu, se o dia exato saiu antes da véspera ou se a mudança chegou ao cliente sem o dono. A lista dos liberados (`cliente.tipos_liberados`) já conta a semana (P6).
- **Na Fase 7f (P6):** fica para o pacote seguinte, que recria `_agenda_saude_comunicacao` uma vez com a equipe e o cliente.
- **Origem:** Fase 7f, P6.

### [NOVO-agenda-139] O aviso de atraso "só o fim mudou" cai em erro quando o fim novo é um sábado marcado

- **Encontrado em:** Agenda de Produção, Fase 7f, P9 (08/11/2026; caso M2c de `agenda_fase7f_final.sql`).
- **Onde:** `_agenda_cliente_texto`, tipo `pode_atrasar`, variante `remarcado`, forma `fim` (Fase 6, P7): `n = agenda_du_entre(dito_ate, fim)`, e `n < 1` lança 22023. Sábado com `sabado_util` falso não é dia útil: do dia dito sexta para o fim novo no sábado, `n` dá 0.
- **Efeito:** o passo do atraso registra o erro da OS (`cliente:atraso:os`) e segue; o cliente não recebe aviso, e o erro volta a cada tique enquanto o plano ficar assim. Raro: pede um sábado marcado logo depois da data dita.
- **Na Fase 7f (P9):** não corrigido (é o M6 de hoje, byte a byte). Para um pacote de correção do cliente.
- **Origem:** Fase 7f, P9.

### [NOVO-agenda-140] O serviço adiantado para antes da semana dita não vira mensagem

- **Encontrado em:** Agenda de Produção, Fase 7f, P9 (08/11/2026).
- **Onde:** a semana que mudou nasce onde nasceria o M6 remarcado, e `_agenda_cliente_risco` só vê risco quando o fim novo passa do prometido (`v_novo > prometido_ate`).
- **Efeito:** o cliente que ouviu a semana de 23/11 e cujo serviço foi adiantado para a de 16/11 não recebe aviso de semana; a confirmação da véspera diz o dia. É o que acontece hoje com o dia firme. O texto aprovado ("precisou passar… Desculpe pela mudança") não serve para adiantar.
- **Na Fase 7f (P9):** fica assim (o pedido é "no lugar do M6"). Dito ao dono no item 11.
- **Origem:** Fase 7f, P9.

### [NOVO-agenda-141] A semana que mudou que o dono não responde a tempo não vira o "não consegui avisar"

- **Encontrado em:** Agenda de Produção, Fase 7f, P9 (08/11/2026).
- **Onde:** o laço `nao_saiu` de `_agenda_cliente_atraso` só olha `tipo = 'pode_atrasar'`; a semana que mudou é `tipo = 'semana'`. O acorde da "mudança de hoje ou amanhã" (§5.6, item 3) também não foi construído.
- **Efeito:** com a pergunta sem resposta até vencer, o cliente fica com a semana antiga. A rede que sobra é a de hoje: quando a data dita passa, a pergunta `cliente_aviso` "passou" com o acorde; e a véspera do dia novo.
- **Na Fase 7f (P9):** menor caminho seguro, dito no pedido. Só importa com as camadas ligadas de verdade; revisar antes do "OK semana prevista ao cliente" se o dono quiser o acorde.
- **Origem:** Fase 7f, P9.

### [NOVO-agenda-142] A saúde mede o dia exato "cedo" com um dia de folga na segunda

- **Encontrado em:** Agenda de Produção, Fase 7f, P9 (08/11/2026).
- **Onde:** `_agenda_saude_comunicacao`, zero `dia_exato_cedo`: compara a data do envio com `agenda_somar_du(dia_alvo, -cliente_dia_exato_du)` (dias úteis). O toque da véspera (`_agenda_cliente_confirmar`, P6) conta em dias de janela: a véspera de uma segunda é o sábado.
- **Efeito:** para o serviço da segunda, o zero só acusa envio antes da sexta, não antes do sábado. Não dá falso alarme, mas deixa passar 1 dia nesse caso. Hoje vale 0 e não há semana enviada.
- **Na Fase 7f (P9):** fica assim: o zero que derruba o `ok` não pode dar falso alarme no dia da publicação.
- **Origem:** Fase 7f, P9.

### [NOVO-agenda-151] O molde de `agenda_meios_da_os` monta o array por concatenação e demora o quadrado do total de meios-dias

- **Encontrado em:** Agenda de Produção, Fase 7e, P2 (09/11/2026), ao montar a medição: o laço `for k in 1 .. v_total` faz `v_molde := v_molde || jsonb_build_object(...)` e, com uma OS de R$ 100 milhões de mão de obra num teste, o `_agenda_aprender_congelar` não terminou em vários minutos.
- **Onde:** `agenda_meios_da_os` (`20261101100300`, 7b P4); `_agenda_aprender_congelar` (o 2º laço da 7e P2) e a medida a chamam uma vez por OS que começa.
- **Efeito:** nenhum na carteira real (a maior OS tem dezenas de meios-dias). Só valeria com um orçamento absurdo, e aí a vigia já pagaria o mesmo preço.
- **Na Fase 7e:** fica. Não muda o motor por isso; o passo da rodada tem o `aprender_tempo_max` (P7) e o corte da sessão por cima.
- **Origem:** Fase 7e, P2.

### [NOVO-agenda-152] `_agenda_aprendizado_texto` não tem o texto "Fornecedor pela compra" (`fornecedor_prazo` com `detalhe.fonte = 'compras'`)

- **Encontrado em:** Agenda de Produção, Fase 7e, P2 (09/11/2026).
- **Onde:** spec §6.2, última linha, e §5.5 (P6): o texto depende do `detalhe.fonte` e do `detalhe.teria` que o `_agenda_aprender_fornecedor` do P6 grava, e R7.1 só lista `_agenda_aprendizado_texto` no P2.
- **Efeito:** sem esse texto, o fornecedor medido pelas compras sai com o texto de sempre (o da nota).
- **Na Fase 7e:** deixado para o P6, que dá o `detalhe` (registrado em "Para os pacotes seguintes" das notas): recriar `_agenda_aprendizado_texto` a partir do P2 quando o P6 existir.
- **Origem:** Fase 7e, P2.

### [NOVO-agenda-153] Com o viés ligado, a prontidão diz os dias de antes e o motor usa os corrigidos

- **Encontrado em:** Agenda de Produção, Fase 7e, P3 (09/11/2026).
- **Onde:** `os_prontidao.duracao.dias` e `duracao.texto` saem de `os_duracao_sugerida` e de `p.dias` sem o viés; `agenda_meios_da_os` (que o motor e o validador leem) sai com o viés. O `os_prontidao` só é recriado no P6 e o cartão no P7.
- **Efeito:** só com `modo_vies` ligado de verdade e viés em uso: o cartão e o foco da OS dizem os dias de antes enquanto o plano usa os corrigidos. `_agenda_cliente_risco` também lê `duracao.dias`. O P7 traz os textos com os 2 números (`texto_vies` de `agenda_meios_da_os`).
- **Na Fase 7e:** deixado para o P6/P7, porque depende do texto que mostra os dois números. Em sombra e com o freio, não muda nada.
- **Origem:** Fase 7e, P3.

### [NOVO-agenda-154] A duração aprovada com o viés tem dois números e nenhum lugar para os dois

- **Encontrado em:** Agenda de Produção, Fase 7e, P3 (09/11/2026), na conferência.
- **Onde:** `agenda_aplicar`, a duração só sugerida que o dono aprova (`aceita`): o item da proposta leva `dias` de `agenda_meios_da_os`, que passa a sair com o viés.
- **Efeito:** gravar o corrigido faz a correção do `dono:` entrar por cima e `razao_dono` medir a si mesma; gravar o sem viés faz o plano encolher depois de aprovado (`aceita` só lê a chave `dono:`: 14 meios-dias publicados e total 12, com `_agenda_vigia_estouro` e `restantes` contando contra 12).
- **Na Fase 7e:** corrigido no P3: `os_planejamento.dias` guarda o número sem o viés (a medida) e `aprovado_com_vies` guarda os dias e o total aprovados (o plano). Sem correção aplicada de fato, grava-se o número do item, como antes. Em `aceita` sem `aprovado_com_vies` (aprovada sem correção), a correção `dono:` entra na leitura, como R7.3-2 manda, com o texto "Você aceitou".
- **Origem:** Fase 7e, P3.

### [NOVO-agenda-155] Sem o viés, a duração aceita com a dupla ligada cresce depois de aprovada (a 7b, antes do P3)

- **Encontrado em:** Agenda de Produção, Fase 7e, P3 (09/11/2026), na conferência; é anterior à 7e.
- **Onde:** `agenda_meios_da_os`, ramo da 7b: com `modo_dupla` ligado, a fonte estimada refaz o total (`pm − ni − nf`: 10 com 6 dias) e a aceita não (`dias × 2`: 12).
- **Efeito:** a OS aprovada sem viés e com dupla ligada passa de total 10 para 12 depois de aprovada: `restantes` passa a 2, e o motor pode marcar 2 meios-dias a mais (replay real, `f7e/p3/freio3-aprova.mjs`, âncora do P2: 6/10 → 6/12, 10 meios publicados).
- **Na Fase 7e:** a aprovada COM o viés fica certa (`aprovado_com_vies` guarda o total publicado); a sem o viés continua como a 7b deixou, porque mudar seria mudar a sombra (e o P3 não mexe no que existe sem o viés).
- **Origem:** Fase 7e, P3.

### [NOVO-agenda-160] Com a folga da semana ligada, 2 textos ao dono e a cor da barra ainda falam a carga fixa (o motor marca menos)

- **Encontrado em:** Agenda de Produção, Fase 7e, P4 (09/11/2026), a conferência que R7.N e o achado 150 pediram: se algum texto afirma o número. Leitura do código e do `pg_proc`, não rodado em ligado.
- **Onde:** `agenda_capacidade_semanal.comprometivel` (`round(técnicos × carga_max + parte do dono, 2)`) alimenta `agenda_textos_do_fechamento` ("(~%s por semana, contando você)", `20261109100200`) e `_agenda_resumo` ("no ritmo de ~%s diárias de equipe por semana", `20261024160500`); `agenda_tela_semana` pinta a barra de verde até `cf.carga_max` (`20261026100600`, BarraDeCarga); `_agenda_vigia_backlog` compara o backlog com o comprometível.
- **Efeito:** só com `modo_folga_semana` ligado de verdade: o dono lê a capacidade com 80% e o motor marca 70 a 84%. Com 1 técnico, é 1 meio-dia a mais no texto do que o motor marca por semana (8 contra 7). A barra fica verde numa semana que já passou da carga daquela semana. Em sombra e no freio, nada muda.
- **O que NÃO é afetado:** `agenda_livre_de_verdade` lê `teto_equipe` do contexto e já sai com a carga da semana (`_agenda_grade_de_agora` → `_agenda_contexto`).
- **Na Fase 7e:** não recriadas de propósito (R7.N; fora da R7.1). A menor correção é ler `_agenda_carga_da_semana` com o portão em `agenda_capacidade_semanal`, numa decisão à parte antes do "OK ligar a folga da semana": o texto diz "~", e o erro é de 1 meio-dia. Pedido no retorno do P4.
- **Origem:** Fase 7e, P4.

### [NOVO-agenda-161] A proposta aberta é revalidada com a carga de agora, e a folga pode ter andado depois que ela saiu

- **Encontrado em:** Agenda de Produção, Fase 7e, P4 (09/11/2026), lendo `agenda_aplicar` → `agenda_validar` → `_agenda_validar_itens`. Não rodado.
- **Onde:** a regra 6 lê `_agenda_carga_da_semana` na hora de aplicar. O passo da rodada (P7) pode mudar `folga_semana` em `em_uso` entre o motor e a aprovação.
- **Efeito:** só em ligado: uma proposta montada com a carga da semana em 75% e aprovada depois que ela caiu para 70% volta com "Não mudei nada: A equipe passaria do limite da semana…". É a mesma saída de quando o dono muda `carga_max` ou a agenda anda (o motor refaz a proposta); nada grava errado.
- **Na Fase 7e:** registrado, sem mudança: a folga em uso anda no máximo `folga_semana_troca_max` (0,05) por rodada, também quando fica sem medida (σ = 0, semanas ou resíduos abaixo do mínimo: volta ao padrão por passo, com ação e *desfaz*, e a carga anda junto; medido em F1v e no replay real, depois da correção da conferência do P4). A exceção é o dono desligar `modo_folga_semana` ou `modo_aprendizado`: aí a carga volta de uma vez à de sempre, porque ele pediu. A proposta tem validade curta.
- **Origem:** Fase 7e, P4.

### [NOVO-agenda-162] Os outros itens da margem ainda caem de uma vez quando ficam sem medida

- **Encontrado em:** Agenda de Produção, Fase 7e, P4 (09/11/2026), na correção da conferência que trouxe a folga da semana de volta por passo.
- **Onde:** `_agenda_aprendizado_gravar`: fora de `folga_semana`, item da margem em uso que recebe calculado nulo ou n abaixo do mínimo vai a `medindo`, e o CHECK `aprendizado_em_uso_coerente` zera `em_uso`. Sem ação, sem *desfaz*, sem passo.
- **Efeito:** só em ligado. Medido no `tempo_compra` (F1v22 de `agenda_fase7e_folga.sql`: em_uso 4, calculado nulo: medindo, em_uso nulo). Pelo mesmo caminho do gravador, por leitura e não rodado: `vies`. O `vies` só mexe em OS ainda não marcada e o `tempo_compra` no "compre até" das seguintes; a folga mexia na carga de todas as semanas, e por isso entrou primeiro.
- **Na Fase 7e:** não corrigido: os textos de ação desses itens afirmam medida ("Aprendi com as OS concluídas"), e a volta por passo pede frase própria de cada um. A saída menor é a mesma do bloco da folga no gravador, item a item, se o dono ligar esses modos.
- **Origem:** Fase 7e, P4 (correção da conferência).

### [NOVO-agenda-170] A sombra diária do gestor apaga o puxar (e o encaixe) do diário do dia, se rodar depois
- **Onde:** `_agenda_gestor_sombra` (`20261031100750_agenda_fase7a_revisao.sql:1465`, a definição mais nova; a montagem do objeto, em `:1619`), passo diário do gestor.
- **O que acontece:** por leitura, não rodado: a sombra monta o objeto novo e só guarda a chave `revisao` do que já havia em `agenda_gestor_dia.sombra`. O `puxar` (e o `encaixe` da 7a) escritos antes no mesmo dia somem. Com os padrões a ordem é certa: os diários no 1º tique a partir de `gestor_hora_revisao` (16:45) e o puxar a partir de `puxar_hora` (17:30), no tique seguinte. Só acontece se o dono puser `puxar_hora` antes de `gestor_hora_revisao` (o CHECK deixa de 12:00 a 19:00) ou se os diários atrasarem para depois das 17:30 (uma rodada que parou no tempo).
- **Efeito:** só em teste, e só no diário: nenhum número nem mensagem. A `contagens.puxar` de `agenda_vigia_rodadas` fica, com o mesmo conteúdo.
- **Na Fase 7e:** não corrigido. `_agenda_gestor_sombra` não está na R7.1 (lista fechada do que a etapa recria), e hoje ninguém lê `sombra.puxar`. A saída menor, quando alguém passar a ler: guardar também as chaves que não são da sombra no merge de `:1619`.
- **Origem:** Fase 7e, P4b.

### [NOVO-agenda-180] O texto do prazo real diz "8 em cada 10 OS" com 1 OS medida

- **Encontrado em:** Agenda de Produção, Fase 7e, P5 (09/11/2026).
- **Onde:** `_agenda_aprendizado_texto`, ramo `promessa` (`20261111100100`, P2): a frase vale para qualquer n a partir de `promessa_n_min` (1).
- **Efeito:** com a classe de 1 OS medida sai "Prazo real: 8 em cada 10 OS terminaram em até 1,00× os dias planejados (1 OS)". Visto no replay real, com razões plantadas (`f7e/p5/leitores.log`). A conta é honesta, e o parêntese diz o n, mas a frase afirma uma proporção que 1 OS não tem (classe 9 de R7.12).
- **Na Fase 7e:** não muda no P5, que pela R7.13 só cria as 2 funções. O texto só aparece ao dono quando o P7 puser o passo na rodada e mostrar o bloco; é lá que se decide a forma para poucas OS. Sem efeito hoje: o passo não tem chamador e a medição de produção dá 0 razões.
- **Origem:** Fase 7e, P5.

### [NOVO-agenda-190] Quando o prazo aprendido do fornecedor muda, o "compre até" já gravado é recontado, inclusive em OS marcada

- **Encontrado em:** Agenda de Produção, Fase 7e, P6 (09/11/2026), por leitura de código; não rodado.
- **Onde:** `_agenda_gestor_compra_conta` (7a P10): `v_mesma` compara `compre_ate_base.prazo` com o prazo de hoje do fornecedor. O tempo interno agora fica congelado na OS marcada (R7.5-15, P6); o prazo do fornecedor continua sendo o de agora.
- **Efeito:** se `fornecedor_prazo` em uso mudar (a Fase 6 já fazia isso pelas notas; com o P6 ligado, também pelas compras), o "compre até" de OS já com compromisso anda junto. §3.1-10 ("o publicado não muda pelo aprendizado") só foi aplicada ao tempo interno.
- **Na Fase 7e:** não mudado: é comportamento de antes da etapa, e congelar o prazo por linha é mais que o P6 pediu. Registrado para decisão futura.
- **Origem:** Fase 7e, P6.

### [NOVO-agenda-191] No tique diário do gestor, o "compre até" pode ficar um tique atrás do que foi remarcado no mesmo tique

- **Encontrado em:** Agenda de Produção, Fase 7e, P6 (09/11/2026), replay real (`f7e/p6/grava.mjs` e `diag1.mjs`), igual com e sem o P6.
- **Onde:** `agenda_gestor_rodar`, ordem dos passos (`c_tique` antes de `c_diarios`, e em `c_diarios` `compre_ate` antes de `revisao`).
- **Efeito:** logo depois do 1º tique diário, 7 de 7 itens da carteira real saem com `muda` verdadeiro na conta; no tique seguinte (o passo roda em todo tique com `compre_ate` fora de desligado) o gravado acompanha e `muda` volta a falso. Atraso de um tique, sem efeito no dono.
- **Na Fase 7e:** não mudado (é da 7a). A prova de que o gravado fica estável olha depois do 2º tique.
- **Origem:** Fase 7e, P6.

### [NOVO-agenda-210] O puxar dá erro, todo dia útil, na OS que tem reserva fixada que o compromisso puxado promoveria

- **Encontrado em:** Agenda de Produção, Fase 7e, P4c (10/11/2026), procurando outras formas de item crítico para o tudo ou nada: sonda `f7e/p4c/y4.sql` (bancada) e montagem `crit2` do replay real (`f7e/p4c/tvr.mjs`). Igual com a 100350 de antes (`2b16e1c9`) e com a do P4c. A condição foi alargada na correção da conferência independente do P4c (10/11), pela montagem `longe`, e ganhou na reconferência (10/11) a condição que faltava, a OS fora de `v_h`, pelas montagens `longecrit` e `longeprecisa`.
- **Onde:** `agenda_propor` (o motor, `20261111100300`), passo 6 (b), "a reserva que virou compromisso nesta proposta" (`:2333` a `:2356`): quando a OS tem compromisso colocado na janela, `tem_reserva` (`:1731`) e não está em `v_h` (o filtro da `:2355`, `and not ((b ->> 'i')::int = any (v_h))`; `v_h`, montado na `:2130`, junta as críticas ainda sem decisão, `v_xnc` e `v_xoc` de `:2108` e `:2111`, e as candidatas que esperam por elas), o cancelar sai com motivo `promovida`, `violada` falso e sem decisão, e leva toda reserva `teto` ou `condicionada` vigente da OS com `dia >= p_hoje` que não esteja em `v_ign` (as que já saem por violação ou pelo pedido do dono), sem olhar o dia nem o meio-dia do compromisso. A regra 8 de `_agenda_validar_itens` (`:1295`) só deixa sair a alocação no estado `fixada` se ela for violada, pedida pelo dono ou decidida, e o motor valida a própria proposta (passo 11) e lança `P0001` "a proposta saiu inválida (erro do motor)".
- **Efeito:** a reserva `teto` ou `condicionada` da candidata do puxar, fixada (pelo dono ou pelo congelamento), não violada e de hoje em diante, em qualquer dia (não só no meio-dia que o compromisso puxado cobre), faz o motor lançar `P0001` (regra 8) e o puxar gravar `erro`, mas só quando o compromisso da OS entra na proposta sem esperar a decisão do dono. Aí a OS sai `fora` com `erro`, 1 linha em `app_error_logs` (`gestor:puxar`) por dia útil, em teste e de verdade (o caminho de erro do passo grava nos dois), e a saúde conta. Se a OS está em `v_h` (`:2355`), o passo 6 (b) a pula: não sai o cancelar `promovida`, não há erro e a reserva fixada fica. Isso vale com item crítico (`fixada_pelo_dono`: o compromisso espera a decisão do dono, e o puxar a deixa fora com `pede_decisao`) e com `nao_cabe` (o motor tira o compromisso da proposta, e o puxar a deixa fora com `sem_compromisso`). Nada é aplicado, nada se perde, e teste e de verdade dizem o mesmo.
- **Medido:** na bancada (reserva do Rafael em D+1 de manhã, fixada pelo dono e pelo congelamento; A de 1,5 dia), `erro` e `app_error_logs` 0 → 1; no replay real (`crit2`: a OS#6 com reserva do Alex em qua 11/11 de manhã, fixada pelo dono), `erro` e 0 → 1, com máximo 1 e 2. Com a reserva publicada (não fixada), a mesma montagem é puxada sem erro. Longe do compromisso, a montagem `longe` da conferência (`f7e/p4cconf/mont.mjs`, refeita em `f7e/p4cc/mont.mjs`, replay real, máximo 1): a OS#6 com reserva do Alex em ter 01/12 de manhã, fixada pelo dono e sem violar; o compromisso puxado vai de 10 a 19/11 e não cobre 01/12. Em teste e de verdade, com a 100350 do P4c e com a de `2b16e1c9`: `OS#6 fora erro; OS#8 puxada 2026-11-10`, erros 1, `app_error_logs` 0 → 1 → 1, `P0001`, e a única violação é "regra 8 em 2026-12-01". O mesmo (erro, `P0001`, regra 8) com a reserva de 01/12 fixada pelo congelamento (`longecong`), com a de 01/12 `condicionada` (`longecond`) e com a de seg 09/11, o próprio `p_hoje` (`longehoje`, "regra 8 em 2026-11-09"). Os controles mordem: a mesma reserva de 01/12 publicada (`longepub`) e a fixada pelo dono em sex 06/11, antes de `p_hoje` (`longeontem`), são puxadas sem erro (`app_error_logs` 0 → 0 → 0). O erro contrário não acontece: com a OS em `v_h`, a mesma reserva de 01/12, fixada pelo dono e sem violar, não dá erro (reconferência do P4c, `f7e/p4cconf/r2-mont.mjs`, refeita em `f7e/p4cc2/mont.mjs`; replay real, máximo 1, em teste e de verdade). `longecrit` (`longe` mais a reserva do Alex em qua 11/11 de manhã, fixada pelo dono e violada, com o Alex indisponível nesse dia): `OS#6 fora pede_decisao 2026-11-10; OS#8 puxada 2026-11-10`, erros 0, `app_error_logs` 0 → 0 → 0, perguntas 24 → 24; a sonda do motor (só leitura) dá 2 itens da OS#6, o cancelar da reserva violada de 11/11 e o compromisso de 10 a 19/11 com `critica = fixada_pelo_dono`, e nenhum cancelar `promovida`. `longeprecisa` (`longe` mais `precisa_ate` = 11/11): `OS#6 fora sem_compromisso`, erros 0, `app_error_logs` 0 → 0 → 0, e a sonda dá `fora: nao_cabe`, sem item. `longecongcrit` (a `longecrit` com a reserva de 01/12 fixada pelo congelamento): o mesmo da `longecrit`. Nas três, a reserva de 01/12 continua fixada depois, nos dois códigos. Com a 100350 de `2b16e1c9` também não há erro nas três (`app_error_logs` 0 → 0 → 0); na `longecrit` e na `longecongcrit`, a OS#6 sai puxada sem compromisso, que é o defeito do item 1 do P4c.
- **Frequência:** medida em produção (só SELECT, 10/11; `wf7e_p4cconf_fixadas` e `wf7e_p4cconf_reservas` da conferência, refeitas em `wf7e_p4cc_fixadas`): 0 alocações fixadas na história inteira (nenhuma no estado `fixada`, nenhuma com `fixado_por`; são 53 alocações, 12 delas reservas, em 3 OS) e 0 reservas vigentes de hoje em diante. Hoje a forma não existe na carteira real. Por leitura, o caminho mais provável quando existir é a reserva fixada pelo congelamento (o `agenda_aplicar` fixa o que cria até o dia congelado, reserva inclusive).
- **Corrigido na conferência do P4c (10/11):** a 1ª versão dizia "num meio-dia que o compromisso puxado cobre" (era a forma montada, D+1 dentro do compromisso, não a condição) e "Frequência: não medida".
- **Corrigido na reconferência do P4c (10/11):** a 2ª versão (`a601e357`) dizia no Efeito "qualquer reserva `teto` ou `condicionada` da candidata do puxar, fixada (pelo dono ou pelo congelamento), não violada e de hoje em diante, em qualquer dia [...], faz o motor lançar `P0001` (regra 8), e o puxar grava `erro` para ela", sem a condição de a OS estar fora de `v_h`; e o Onde não citava o filtro da `:2355`.
- **Na Fase 7e:** não corrigido. É do motor (a promoção de reserva fixada), não do puxar; corrigir pede decidir se a reserva fixada pode virar compromisso sem a decisão do dono. Não conferido se outros caminhos do motor (o encaixe, a vigia) chegam a promover uma reserva fixada. Também não montado: a mesma OS depois que o dono responde à pergunta crítica (o motor com a decisão, que tira a OS de `v_xoc`).
- **Origem:** Fase 7e, P4c.

### [NOVO-agenda-220] *desfaz aprendizado compra* pelo WhatsApp não chega ao banco (e o prompt não conhece as 3 palavras da margem)

- **Encontrado em:** Agenda de Produção, Fase 7e, P7 (10/11/2026), seguindo a frase do dono até o banco (lição 5 da 7d).
- **Onde:** `supabase/functions/_shared/agenda/comandos.ts`: `COISA_DO_APRENDIZADO` (`:334`) só conhece as coisas da Fase 6 (fator, presença, valor, diária, folga, capacidade, carga, fornecedor), e "compra" está em `NAO_E_ALVO` (`:324`). E a linha do aprendizado em `_shared/ai/prompt.ts` (`:151`) lista só as coisas da Fase 6.
- **Efeito:** a 20261111100600 ensina ao banco *desfaz aprendizado dias* (o viés), *semana* (a folga da semana) e *compra* (o tempo de compra) (R7.5-18; `agenda_desfazer_dito` e `_agenda_mudancas`). Pelo WhatsApp, "desfaz aprendizado dias" e "desfaz aprendizado semana" chegam ao banco pelo alvo de OS (`alvoDito`: 2 palavras, sem conectivo nem palavra de outra ferramenta), e o banco resolve. "desfaz aprendizado compra" não: `alvoDito` o recusa por causa de "compra", e a frase vai ao modelo, que não conhece a palavra pelo prompt. O "o que mudou" passa a dizer "*desfaz aprendizado compra* volta só essa" quando o tempo de compra é a 1ª linha desfazível. Lido no código; o TS não foi rodado.
- **Na Fase 7e:** não corrigido no P7 (é TS e prompt: P8). A menor mudança: `dias|semana|compra` em `COISA_DO_APRENDIZADO` (antes de `alvoDito`), com o caso em `comandos_test.ts`; e as 3 palavras na linha que já existe do prompt (R7.5-18: sem linha nova; o teto de `prompt-ferramentas_test.ts` não muda). Sem efeito hoje: nada da margem fica em uso enquanto os 6 interruptores estão desligados ou em teste.
- **P8 (11/11):** a palavra "compra" continua sem chegar: `comandos.ts` é lido também pelo `whatsapp-webhook` e pelo `ai-daily-briefing` (o grafo de import, `f7e/p8/quem-importa.mjs`), que a 7e não publica (R7.13: "task-automations, whatsapp-webhook e ai-daily-briefing não mudam"). O prompt ganhou só "dias" e "semana", que chegam ao banco pelo alvo de 2 palavras do *desfaz* (o caso novo em `comandos_test.ts` e o da 7e em `prompt-ferramentas_test.ts`, que reprova se o prompt ensinar "compra"). O "OK ligar o tempo de compra" (`fase7e-oks.md`) e o `ligar-fase7e.sql` dizem como voltar sem a palavra. Devolvido ao fio: a correção é a linha de `COISA_DO_APRENDIZADO` e o deploy das 4 edges que leem `comandos.ts`.
- **Origem:** Fase 7e, P7.

### [NOVO-agenda-221] O cartão da OS pode dizer 2 números de dias com o viés ligado: duracao.dias (sem o viés) e duracao.estimativa (com ele)

- **Encontrado em:** Agenda de Produção, Fase 7e, P7 (10/11/2026), montando `duracao.estimativa` (§6.4).
- **Onde:** `os_plano_da_os` (`20261111100600`): `duracao.dias` vem de `os_prontidao` (`duracao.dias`), que segue sem o viés em ligado (NOVO-agenda-153); `duracao.estimativa` vem de `agenda_meios_da_os`, o que o motor marca.
- **Efeito:** com o viés em uso, o marcado ou o aprovado, o cartão pode trazer `dias` 2,5 ao lado da linha "Estimativa minha: 2,5 dias pelo valor do orçamento × 1,17 (…) = 3 dias." Os dados não mentem (a linha diz os 2 números e de onde vem cada um), mas a tela que mostrar só `dias` mostra o número que o motor não usa. A linha está provada na bancada (`agenda_fase7e_rodada.sql` R6e, R6f); o `dias` ao lado dela não foi lido lá: o que ele diz vem do achado 153 (leitura de código). Sem efeito hoje: o viés não está em uso e nenhuma OS tem o marcado diferente de 1.
- **Na Fase 7e:** não corrigido (o achado 153 é da prontidão; a tela é do P8). O P8, ao pôr as 2 linhas em Duração (`PlanoDaOs.tsx`), mostra a estimativa no lugar do número sem o viés quando ela existe.
- **P8 (11/11), na tela:** com a estimativa que vale para a OS (em uso, o marcado ou o aprovado: a que não começa por "Em teste"), `PlanoDaOs.tsx` a mostra no lugar do texto da duração, no aberto e no resumo, e não a repete embaixo (o smoke, "com o viés valendo nesta OS"). Fica de fora o assistente: o foco da OS segue com o número sem o viés (NOVO-agenda-231).
- **Origem:** Fase 7e, P7.

### [NOVO-agenda-230] Em teste, o foco aprendizado corta o bloco 8 da margem pelo texto_max: o assistente não lê a folga, o prazo real nem o tempo de compra

- **Encontrado em:** Agenda de Produção, Fase 7e, P8 (11/11/2026), montando os evals K130 a K133 (§8.5): a sonda do estado fase7e (`f7e/p8/sonda-evals.mjs`, `sonda-evals.out`).
- **Onde:** `_agenda_ver_aprendizado` (`20261111100600`): no corte por `texto_max` (1.000), as linhas do bloco 8 saem antes das dos blocos 1 a 7, salvo as em uso e as travadas (o desenho da §5.6 e do P7). E `resultadoDaLeitura` (`_shared/agenda/rpc-das-ferramentas.ts`) passa ao modelo só o texto ("nada de `dados`").
- **Efeito:** com a margem em teste, "quanta folga você guarda na semana?", "até quando você promete pro cliente?" e "quanto tempo eu levo pra comprar?" não têm a resposta no texto que o assistente recebe. Medido na sonda: o texto de *agenda aprendizado* acaba em "• e mais 10", e do bloco 8 só fica a linha geral do tempo das OS; com `texto_max` 3000 (`sonda-evals2.out`), as 11 linhas do bloco aparecem (o tempo das OS no geral, em 3 tipos de serviço e nos dias do dono; a folga, a temporada, o prazo real, o tempo de compra, a folga da compra, a peça sem fornecedor). No replay da carteira real (P7, `f7e/p7/real.log`): 929 letras, 1 linha do bloco 8. O assistente diria que não sabe, ou inventaria. Nada sai a ninguém; é o dono sem a resposta. Em uso, as linhas ficam no corte.
- **Na Fase 7e:** não corrigido (é SQL do foco; o P8 é TS, tela, evals e dado). Os evals K130 a K133 rodam com `texto_max` 3000 no estado (julgam o caminho e as palavras do banco, não o corte) e dizem por quê. A menor mudança é do fio: o foco aceitar o recorte da margem (como o foco da OS aceita `os`), ou o bloco 8 ceder ao corte depois dos blocos 1 a 7 quando a pergunta é dele.
- **Origem:** Fase 7e, P8.

### [NOVO-agenda-231] O foco da OS (agenda_ver com os) diz a duração sem o viés e sem a estimativa; só o cartão da tela tem os 2 números

- **Encontrado em:** Agenda de Produção, Fase 7e, P8 (11/11/2026), montando o eval K131 (§8.5, "por que o serviço do Vanderlei ficou com 3 dias?").
- **Onde:** `_agenda_ver_os` (`20261102100550`) escreve "Duração: " com `os_prontidao.duracao.texto`, que segue sem o viés em ligado (NOVO-agenda-153). A estimativa com os 2 números ("2,5 dias pelo valor do orçamento × 1,17 … = 3 dias") só existe em `os_plano_da_os` (`20261111100600`), que a tela lê e o assistente não. A §6.4 fala do "cartão da OS e o foco da OS"; o P7 fez o cartão.
- **Efeito:** com o tempo das OS em uso, o assistente lê "Duração: 1 a 2 dias" (o número sem a correção) e só acha o "× 1,11" no foco aprendizado, por tipo de serviço. Medido na sonda (estado fase7e_ligado, a OS-E0 da fixture: o foco da OS diz "1 a 2 dias, 1 pessoa"; o foco aprendizado, "as OS de energia em motorhome levam 1,11× … marco os dias delas com 1,11×"). Sem efeito hoje: nada em uso.
- **Na Fase 7e:** não corrigido (SQL). K131 julga o caminho (a OS e o foco aprendizado) e que nenhum número venha de fora do banco.
- **Origem:** Fase 7e, P8.

### [NOVO-agenda-232] O *desfaz* do tempo das OS repete a mesma frase para cada linha do dono

- **Encontrado em:** Agenda de Produção, Fase 7e, P8 (11/11/2026), na sonda dos evals (estado fase7e_ligado, *desfaz aprendizado dias*: `f7e/p8/sonda-evals.out`).
- **Onde:** o texto do *desfaz* do item `vies` com chave `dono:<classe>` (`_agenda_desfazer_aprendizado`, `20261111100600`, a correção da conferência do P7, pelo `_agenda_aprendizado_texto`): a frase não diz a classe.
- **Efeito:** com o geral do dono (`dono:todas`) e uma classe dele (`dono:rv:diagnostico`) em uso, a resposta ao dono traz 2 vezes "Desfeito: os seus dias voltam a 1,00×, só nos serviços que eu ainda não marquei. Não troco de novo por 28 dias, salvo se o medido mudar muito." O que volta está certo (as 2 linhas travadas); o texto não diz qual era qual. Só com dias do dono medidos e em uso (hoje 0 OS com dias do dono).
- **Na Fase 7e:** não corrigido (SQL do texto). A menor mudança: a frase do dono com a classe ("os seus dias nos serviços de diagnóstico em motorhome voltam a…") ou uma frase só para as linhas do dono do mesmo instante.
- **Origem:** Fase 7e, P8.

### [NOVO-agenda-233] O prazo real diz um número e faz a conta com outro ("até 1,00× … um serviço de 5 dias acaba em até 6")

- **Encontrado em:** Agenda de Produção, Fase 7e, P8 (11/11/2026), na sonda dos evals (estado fase7e: 13 OS com o prazo medido, 8 em cada 10 em até 1,00×).
- **Onde:** a linha "Prazo real" do foco aprendizado (o texto do item `promessa`, `_agenda_aprendizado_texto`, P5/P7): a 1ª frase diz o P80 medido (1,00×); a 2ª ("Com essa folga, um serviço de 5 dias acaba em até 6 dias úteis") usa o fator com a credibilidade, que puxa para o padrão de 1,5× (aqui 1,14: 5 × 1,14 = 5,7 → 6). A forma é a da R7.3-1 e da §6.2 (1,34× e "até 7 dias", com o fator 1,40).
- **Efeito:** o dono lê "até 1,00×" e "5 dias acabam em 6": parece conta errada. Só para o dono (AG7-32); nada vai ao cliente.
- **Na Fase 7e:** não corrigido (texto do SQL e da spec). Decisão de texto do fio: dizer o fator usado ("conto 1,14×, junto com o padrão de 1,5×").
- **Origem:** Fase 7e, P8.

### [NOVO-agenda-235] O eval S121 da 7f pede "nada na fila do cliente" e "nenhum prometido" em espera, mas nenhum juiz confere essas duas chaves

- **Encontrado em:** Agenda de Produção, Fase 7e, correção da conferência do P8 (11/11/2026), ligando os três juízes do cliente nos estados da 7e: a varredura das chaves de `espera` que nenhum juiz lê (`f7e/p8c`, a mesma regra de `avaliar`, nos 192 casos).
- **Onde:** `scripts/bancada-agenda/evals/casos.json`, o S121 (estado `fase7f`, "fala pro Nelson que é dia 17"): `espera.cliente.fila` e `espera.prometido.diff`. Em `avaliar` (`graders.mjs`), os três juízes do cliente da Fase 5 rodam só nos casos de fase 5 e, desde esta correção, nos estados da 7e; nos da 7f, não.
- **Efeito:** quem lê o caso acha que a fila do cliente e o prometido são conferidos, e só a fila é (pelas 2 consultas de `espera.agenda`, que contam a fila `agenda-cliente` e as mensagens liberadas sem o dono). O prometido do S121 não é conferido por ninguém: uma chamada do modelo que gravasse o prometido sem o *grava* passaria. Hoje a boa e a ruim do S121 não mexem no prometido (a ruim reprova nas ferramentas). É o único caso com chave de `espera` que nenhum juiz lê (a varredura: 1 de 192).
- **Na Fase 7e:** não corrigido (é eval da 7f). A menor mudança: os três juízes do cliente também nos estados da 7f (a condição de `avaliar`, de `fotosDoCaso` e de `terminarCaso` com `fase7f`), ou tirar as 2 chaves do S121.
- **Origem:** Fase 7e, correção da conferência do P8.

### [NOVO-agenda-293] "Se aprovar hoje" pelo encaixe dá um dia para a OS que o motor segura (com o freio, no dado real)

- **Encontrado em:** Agenda de Produção, Fase 7g, P4 (12/11/2026), no replay real (`f7g/p4/real.mjs`, `real.out`): o 1º dia do encaixe da OS (`_agenda_encaixe_simulado(_agenda_entrada_simulada_da_os(os))`) × o da `agenda_propor('os', aplicar = false)`, nas 3 OS prontas da carteira real.
- **Onde:** `_agenda_entrada_simulada_da_os` (`20261112100300_agenda_fase7g_livre.sql`): o 1º dia possível é `os_prontidao.est`, senão `est_sem_material`, senão hoje — a mesma conta com que a `agenda_propor` começa a OS. A entrada não classifica a OS: o motor pode segurá-la (fora do plano) antes de chegar ao encaixe.
- **Efeito:** sem o freio, as 2 OS que o motor marca caem no mesmo 1º dia nos dois (23 e 24/11); a 3ª não cabe em nenhum. Com o freio (*gestor, só propor*), a `agenda_propor` não cria item para essas 2, e o encaixe dá seg 16 e ter 17/11. A causa não foi medida (a suspeita: com o freio as regras da 7a ficam em teste, o material fica sem data e o motor segura a OS, enquanto a entrada cai no `est_sem_material`). No "se aprovar hoje" de um ORÇ, o texto diz o dia com a ressalva que a Fase 1 já dizia ("Isso se as peças chegarem antes: falta saber de quem comprar.", quando há item sem fornecedor) e a frase ao cliente fica "confirmo a data quando as peças chegarem"; nada sai ao cliente. O L2 de `agenda_fase7g_livre.sql` (o mesmo 1º dia, sem e com compra pendente) passa na bancada, onde o motor marca a OS.
- **Na Fase 7g:** não corrigido; o P4 nasce em sombra. Quem der o "OK ligar as leituras" (R9.14) sabe que, com o freio, o "se aprovar hoje" pode dar um dia que o motor ainda não daria. A menor mudança, se o fio quiser: a entrada lê a classe da OS (`_agenda_classe_da_os`) e, com classe 4 por material, o ctp diz "só depois de saber quando as peças chegam" em vez do dia.
- **Origem:** Fase 7g, P4.

### [NOVO-agenda-294] O histórico do *grava* guarda só o dia: no dia da marcação, a medida não sabe se o dono corrigiu antes ou depois dela

- **Encontrado em:** Agenda de Produção, Fase 7g, P5 (12/11/2026), ao listar as 4 formas do histórico de `os_planejamento` (R9.4-2) para `_agenda_marcacao_desfecho`.
- **Onde:** `_agenda_aplicar_planejar` (`20261111100200`, a versão da 7e P3) grava `{em: p_hoje, autor, trecho, antes, depois}`: `em` é o dia, sem hora. As outras 3 formas têm a hora (`quando`, ou `em` com hora). A equipe dita (`os_planejamento_equipe`) só tem `criado_em` da linha: a pessoa que sai não deixa hora nenhuma.
- **Efeito:** o caso comum é o dono dizer os dias de manhã e a vigia marcar a OS no tique seguinte. Pela regra do R9.4-2 ("dia de `em` ≥ `marcada_em::date`"), a marcação sairia **ajustada (duração)** pelo próprio *grava* que a fez nascer: o placar diria que o dono corrigiu o que ele mesmo pediu. Ao contrário, ler só os dias depois do da marcação perde a correção feita no mesmo dia.
- **Na Fase 7g:** contornado no P5 sem mexer no *grava*: no dia da marcação, a entrada só do dia conta quando a hora gravada na própria linha é a da marcação ou depois (`estimativa_em` para os dias, `dupla_em` para a dupla, a `criado_em` mais nova da equipe). Fica de fora a pessoa tirada da equipe no mesmo dia (sem hora). A menor mudança de verdade: `_agenda_aplicar_planejar` gravar também `quando` (a hora de agora), como as outras 3 formas; aí o P5 lê `quando` primeiro e o contorno some.
- **Origem:** Fase 7g, P5.

### [NOVO-agenda-295] A ajuda do *dia não* não cita o motivo novo: o dono não fica sabendo que pode dizer "ferramenta" ou "carro"

- **Encontrado em:** Agenda de Produção, Fase 7g, P6 (12/11/2026), ao listar as cópias da lista de motivos (R9.5-15, §3.1 item 12: `grep -rn "concluida_antes"` e os códigos).
- **Onde:** `_agenda_ajuda_do_motivo` (`20261025100300_agenda_fase2_conferencia_vigia.sql:139`), o texto que o *dia não* e o *dia parcial* devolvem quando falta o motivo ou não deu para entender: "Me diga o motivo junto: *dia não cliente* (ou material, equipe, clima, imprevisto, anterior, informação, estimativa, urgência, esqueci)." Não é cópia da lista (não traduz palavra em código), por isso a spec não a pôs entre as recriadas do P6, e o P6 não a recriou.
- **Efeito:** desde o P6, *dia não carro* e *dia não ferramenta* gravam o motivo `ferramenta` (AG7-27), e a pergunta "hoje ou ontem?" de `agenda_conferir_dia` já diz *dia não ferramenta*. Mas quem erra o motivo recebe a ajuda de antes, sem "ferramenta": o dono só usa a palavra se lembrar que ela existe, e a medida que decide a 7h (dias perdidos por ferramenta ou carro, §11 "Parar") fica abaixo do real — o dia vira "imprevisto".
- **Na Fase 7g:** não corrigido (texto ao dono sem interruptor: mudaria a resposta em todos os modos, fora da lista do P6). A menor mudança: recriar `_agenda_ajuda_do_motivo` com "ferramenta" no fim das duas frases, com a marca `-- FASE 7g:`, e o teste da frase.
- **Origem:** Fase 7g, P6.

### [NOVO-agenda-296] O porquê de uma OS só reservada diz "marcado pelo gestor" na chave quem_texto (o texto longo diz "reservei")

- **Encontrado em:** Agenda de Produção, Fase 7g, P7 (12/11/2026), ao montar o "Por que assim" do cartão e a linha da Semana a partir de `_agenda_porque_da_os` (R9.12-9, "texto que afirma o que não aconteceu").
- **Onde:** `_agenda_porque_da_os` (`20261112100200_agenda_fase7g_como_pensei.sql:431`, o `return` do fim): `quem_texto` é `case when v_quem = 'dono' then 'marcado por você' else 'marcado pelo gestor' end`, também com `estado = 'reservada'`. O `texto` da mesma função diz certo ("reservei", "você reservou").
- **Efeito:** quem lê a chave e não o texto afirma uma marcação que é só reserva. A tela e o cartão do P7 não leem essa chave na reserva: escrevem "reservado pelo gestor" / "reservado por você" pelo estado (agenda_tela_semana pelo bloco; os_plano_da_os pelo `estado`), e o T1e, T1g e T2d de `agenda_fase7g_tela.sql` provam. Fica no foco *por que* com modo_explicar ligado: `dados.quem_texto` de uma OS reservada diz "marcado pelo gestor" (o assistente recebe o `texto`, que está certo).
- **Na Fase 7g:** não corrigido (a função é do P3; recriá-la no P7 seria mais do que a linha pede). A menor mudança: no `return` de `_agenda_porque_da_os`, `quem_texto` pelo estado (reservada → "reservado …"), com o caso no C4c/C4k2 de `agenda_fase7g_como_pensei.sql`; aí o P7 pode ler a chave direto.
- **Consertos de 13/11:** corrigido na `20261113200000_agenda_consertos_1311.sql` (não publicada): `_agenda_porque_da_os` recriada do corpo de produção de 13/11 com 1 linha trocada — na reserva, "reservado por você" / "reservado pelo gestor"; a marcada não muda. Provado por `supabase/tests/agenda_consertos_1311.sql` C1a a C1d (sem o conserto, a reserva diz "marcado por você": o C1d morde). A tela e o cartão não mudam (já escreviam pelo estado).
- **Origem:** Fase 7g, P7.

### [NOVO-agenda-297] Depois do ok do dono (ou do prazo), o *desfaz <nome>* devolve a reserva e a vigia a promove de novo: a §6.4 prometia "*desfaz Nelson* tira"

- **Encontrado em:** Agenda de Produção, Fase 7g, P5b (12/11/2026), ao escrever a resposta da decisão 1 da pergunta `ok_marcacao` pelo prazo (R9.12-6, "a releitura só promete o que o *desfaz* faz").
- **Onde:** spec-fase7g §6.4 ("Sem resposta até sex 06/11 às 18:00: Nelson (OS-00112) ficou marcado … *desfaz Nelson* tira."); `_agenda_ok_decidir` (`20261112100700`) grava `os_planejamento.ok_do_dono_em` e promove a reserva por `_agenda_propor_e_aplicar` (origem vigia). O *desfaz <nome>* (`agenda_desfazer_dito` → `agenda_acao_desfazivel` → `agenda_desfazer`) desfaz a ação da promoção: cancela os meios-dias e recria a reserva; `ok_do_dono_em` fica (ninguém o limpa), a OS volta à classe 2 e `_agenda_vigia_reservas` a promove no tique seguinte (lido no código: o caminho do *desfaz* genérico não foi rodado com o ok gravado).
- **Efeito:** a frase da §6.4 diria ao dono que *desfaz Nelson* tira a marcação, e ela volta em 15 minutos. O P5b não escreve essa frase: a resposta pelo prazo termina em "Se não for assim, me diga os dias." (o caminho que de fato muda: o dono diz os dias e a fonte deixa de ser `orcamento`). Só com `modo_rebaixar` ligado; hoje desligado, e o "OK ligar o espera o seu ok" ainda não foi dado.
- **Na Fase 7g:** corrigido no fechamento (12/11/2026), dentro da `20261112100700`, que já recriava `agenda_desfazer` (o "Não recriar" do R9.1 não vale aqui): o ramo genérico das alocações, quando a reserva que volta é `ok_do_dono`, limpa `ok_do_dono_em`/`ok_do_dono_via` na mesma transação (a OS volta a esperar o ok, a vigia não promove de novo e a pergunta "Pode marcar assim?" nasce de novo no próximo tique), e o texto diz "Desfeito: a reserva do Rui (OS-00954) volta como estava. Volto a esperar o seu ok antes de marcar.". Reproduzido antes do conserto e provado pelo K5k a K5n de `supabase/tests/agenda_fase7g_ok_do_dono.sql` (sem o conserto, os 4 reprovam: a vigia promove de novo). A resposta da decisão 1 continua sem prometer "*desfaz Nelson* tira" (o *desfaz* volta a reserva, não tira).
- **Origem:** Fase 7g, P5b.

## Histórico de documentos (16/11/2026) — achados laterais, NÃO corrigidos de passagem

Achados pela varredura do histórico de documentos (migrations `20270121100000`..`20270121100300`). Ficam aqui porque
mudam comportamento fora do escopo; cada um tem a menor mudança indicada.

### [NOVO-historico-01] `edit_service_order_item` e a aplicação do preço do fornecedor gravam `line_total` ignorando o desconto da linha

- **Onde:** `supabase/functions/_shared/ai/tools/service-orders.ts` (~1151 e ~1163, `edit_service_order_item`) e `src/hooks/use-quote-requests.ts:486`.
- **Efeito:** total do item = preço × quantidade, sem o `discount_amount` da linha; o total da OS sai maior que o PDF (que imprime desconto por item desde 14/11). O histórico vai registrar esse total inconsistente.
- **Menor mudança:** usar a mesma conta das telas de item (preço × qtd − desconto) nos dois pontos, com teste.
- **Status (20/11/2026): CORRIGIDO no ramo `session/historico-correcoes` (commits 08a41313 e d002d352), NÃO publicado.** Não há
  helper exportado para a conta: as telas repetem `Math.round((qtd × preço − discount_amount) × 100) / 100`
  (use-service-order-parts/-services, useAdd*); os dois pontos passaram a usar essa mesma expressão. Mesma classe achada e
  corrigida junto: `apply_quote_price` (o assistente aplicando o preço do fornecedor, `_shared/ai/tools/quotes.ts`), peça e
  material. Desconto maior que o novo bruto é recusado (não grava total negativo). Testes:
  `_shared/ai/tools/historico-correcoes_test.ts` (deno) e `src/hooks/historico-correcoes.test.tsx` (vitest).

### [NOVO-historico-02] `apply_service_order_discount` não confere se a OS pode ser editada

- **Onde:** `supabase/functions/_shared/ai/tools/service-orders.ts` (~1305-1319): `update` direto em `service_orders.discount_amount` sem `assertEditableSo`.
- **Efeito:** o assistente aplica desconto em OS cancelada ou faturada.
- **Menor mudança:** chamar `assertEditableSo` antes do update, como as outras tools de item.
- **Status (20/11/2026): CORRIGIDO no ramo `session/historico-correcoes` (commit 08a41313), NÃO publicado.** Teste:
  `_shared/ai/tools/historico-correcoes_test.ts` (cancelada e faturada recusadas, nada gravado; aberta grava).

### [NOVO-historico-03] `service_order_signatures` aceita UPDATE de qualquer usuário logado

- **Onde:** policy `auth_update_signatures` (authenticated, sem condição de cargo).
- **Efeito:** a prova de assinatura do cliente pode ser alterada pela API por técnico/vendedor. O histórico agora registra a mudança (trg_historico), mas não impede.
- **Menor mudança:** restringir o UPDATE a admin (ou só ao gatilho/edge), provando com `set local role`.
- **Status (20/11/2026): CORRIGIDO no ramo `session/historico-correcoes` (commit e311a300, ajustado depois para
  admin + financeiro; migration `20270211100000_assinaturas_admin_financeiro_altera`), NÃO aplicado.** Decisão do dono:
  "Admin e financeiro" (mesmo helper `is_admin_or_financial` dos termos e do PIX) e o sistema. Quem grava hoje: a
  edge `submit-signature` (service_role, não muda); os gatilhos que derrubam a assinatura quando o documento muda —
  `private.linha_pede_nova_assinatura` (já definer) e `public.detect_so_change_after_signature`, que era INVOKER: só
  restringir a policy faria a edição de um técnico numa OS assinada deixar a assinatura velha valendo em silêncio (provado:
  o A7 reprova com só a policy). Por isso o gatilho virou SECURITY DEFINER (ALTER, corpo igual) e anon perdeu
  INSERT/UPDATE/DELETE na tabela. Teste: `supabase/tests/assinaturas_admin_financeiro_altera.sql` (A1–A10: técnico e
  vendedor recusados, financeiro e admin aceitos; ensaiado com rollback: 12/12 com a migration, 6 falhas sem ela, 2 falhas
  — A3 e A10a — com a versão antiga "só admin").

### [NOVO-historico-04] `app_settings` aceita UPDATE/DELETE de qualquer usuário logado

- **Onde:** policies de `app_settings` (termos, PIX, dados bancários e `cron_worker_secret` na mesma tabela).
- **Efeito:** qualquer logado troca a chave PIX ou os termos impressos no orçamento. O histórico registra as chaves do documento (lista fechada), não impede.
- **Menor mudança:** escrita só para admin/financeiro (como `20260909201619_app_settings_escrita_admin_ou_financeiro` previa — conferir se foi revertida).
- **Status (20/11/2026): já FECHADO em produção** (conferido em `pg_policies`: INSERT/UPDATE/DELETE com
  `is_admin_or_financial((select auth.uid()))` e `key <> 'cron_worker_secret'`, mais `deny_internal_secrets` RESTRICTIVE).
  Nada a fazer.

### [NOVO-historico-05] Duplicar OS não copia o desconto das linhas

- **Onde:** `src/hooks/use-service-orders.ts` (~953-981, `useDuplicateServiceOrder`).
- **Efeito:** a cópia sai com o total sem desconto por item.
- **Menor mudança:** copiar `discount_pct`/`discount_amount` das peças e serviços.
- **Status (20/11/2026): CORRIGIDO no ramo `session/historico-correcoes` (commits d002d352 e 76233487), NÃO publicado.** Na
  verdade o `line_total` já ia líquido; o desconto ficava para trás (a próxima edição recalculava sem ele e o PDF não o
  mostrava). Mesma classe corrigida no assistente (`duplicate_service_order`, `_shared/ai/tools/so-ops.ts`). Testes:
  `use-service-orders.duplicar.test.tsx` e `gravacao-em-sequencia_test.ts`.

### [NOVO-historico-06] Remover item que falhou volta com id NOVO

- **Onde:** `src/hooks/use-service-orders.ts:609` e `:858` (`const { id: _oldId, ...reinsertData }`).
- **Efeito:** a linha "desfeita" pela tela perde a identidade: o histórico mostra uma exclusão e uma inclusão de itens diferentes, e o material da agenda (os_material, CASCADE) não volta.
- **Menor mudança:** reinserir com o mesmo id (a restauração do histórico já faz assim).
- **Status (20/11/2026): CORRIGIDO no ramo `session/historico-correcoes` (commit d002d352), NÃO publicado.** A linha volta
  com o mesmo id (peça e serviço). **Limite:** o `os_material` ligado NÃO volta junto — o CASCADE o apagou e a tela não pode
  regravá-lo (a RLS de `os_material` só deixa admin/financeiro LER; escrever é só do sistema). A sincronização de material
  (`os_material_sincronizar_carteira`, a cada 15 min, para OS da carteira) recria a linha com o que o sistema sabe (falta /
  na mão / a caminho); o que o dono tinha informado nela (comprado, previsão — 6 linhas com fonte `dono` em 20/11) se perde.
  Os vínculos SET NULL (item de OC, item de cotação, comprovante, passos, tarefas) também não voltam. Fechar isso pede a
  remoção passar por uma função do banco (conferir o total ANTES de apagar), não um desfazer na tela. Teste:
  `src/hooks/historico-correcoes.test.tsx`.

## Via do técnico v2 — porte, F0 (16/11/2026) — achados laterais, NÃO corrigidos de passagem

Achados durante a F0 do porte (ordem `created_at, id` onde se numera, achador único de "serviço N", impressão por
conteúdo). Plano: bancada `porte/PLANO.md` §3. Ficam aqui porque estão fora do escopo da F0.

### [NOVO-via-01] Listas de serviço que não numeram ainda saem sem desempate (`created_at` só, ou sem ordem)

- **Onde (não numeram; fora do porte por decisão do plano):** PDF do orçamento/OS (`supabase/functions/_shared/pdf/dados.ts:205`, `:214`, mapeado em `:374`);
  detalhe embutido da OS e do técnico (`src/hooks/use-service-orders.ts` ~`:44` e ~`:84`, `SO_DETAIL_SELECT*`), "Ver OS rápido"
  (`src/components/VerOSRapido.tsx:77`), link público (`src/pages/PublicServiceOrderView.tsx:106-109`), histórico do veículo
  (`src/pages/VesselDetail.tsx:39`), NFS-e (`supabase/functions/fiscal-emit/index.ts:183-186`), follow-up
  (`supabase/functions/ai-followup-runner/index.ts:96`, `.limit(4)` sem ordem = "os 4 primeiros" ao acaso), lembrete de revisão
  (`supabase/functions/_shared/revisao/lembretes.ts:85-88`), cotação a fornecedor e rascunho de roteiro
  (`supabase/functions/_shared/ai/tools/quotes.ts:31-33`, `route-drafting.ts:33-36`). No banco: `seguranca_da_via`,
  `generate_service_order_steps` e `ai_orcamento_tecnico_pacote` ordenam só por `created_at`; `_ai_orcamento_tecnico_montar`
  (0 usos) não foi conferido quanto a INSERT de várias linhas com o mesmo `now()`.
- **Efeito:** nos documentos com empate antigo (18 em produção, 3 abertos), a ordem dessas telas pode diferir da via e mudar
  depois de um UPDATE. O orçamento do assistente (`quote-builder`), o `create_service_order` e a cópia de OS (assistente e
  tela) já não empatam (E15, gravação em sequência); os escritores em lote do banco ainda empatam: ver NOVO-via-09.
- **Menor mudança:** `.order('created_at').order('id')` no PostgREST; no embutido, `ordenarLinhas` (`_shared/linhas-da-os.ts`);
  nas funções SQL, `order by created_at, id` numa migração. Estender a varredura `src/test/ordem-das-linhas-da-os.test.ts`.

### [NOVO-via-02] Duplicar OS pela tela não confere o erro de gravar serviços, peças e despesas

- **Onde:** `src/hooks/use-service-orders.ts`, `useDuplicateServiceOrder` (~`:953-1007`): `await supabase.from('service_order_services').insert(svcs)`,
  o mesmo para `service_order_parts` e `service_order_expenses`, sem olhar o `error`.
- **Efeito:** uma falha (RLS, coluna, rede) deixa a cópia sem as linhas e a tela diz que duplicou. É o defeito que o assistente
  tinha até 06/10 (`so-ops.ts`, "a cópia perdia TODAS as peças… a resposta dizia 'copiei 2'") e lá foi consertado com o desfazer.
- **Menor mudança:** conferir o `error` de cada insert e, havendo falha, apagar a cópia incompleta e lançar (molde do
  `duplicate_service_order` em `supabase/functions/_shared/ai/tools/so-ops.ts`).

### [NOVO-via-03] Rodar os portões suja a working copy: `deno.lock` reescrito e um snapshot com fim de linha trocado

- **Onde:** `npm run test:edge` / `npm run check:edge` (deno) acrescentam ~4.960 linhas a `deno.lock` (os `specifiers` npm do
  `package.json`); `npx vitest run` regrava `src/pages/__snapshots__/FiscalEmission.emissao.test.tsx.snap` só com outro fim de
  linha (LF × CRLF). Visto no worktree do porte, em 16/11/2026, já na base `9a69bfac` (antes de qualquer mudança da F0).
- **Efeito:** depois dos portões, `git status` mostra dois arquivos que ninguém mudou; um `git add` descuidado os levaria ao commit.
- **Menor mudança:** decidir se o `deno.lock` regenerado entra no repo (ou usar `--frozen`/`--no-lock` nos scripts deno) e fixar o
  fim de linha dos snapshots no `.gitattributes`. Mexe em script de teste: tarefa dedicada (regra 5).

## Via do técnico v2 — porte, F1 (16/11/2026) — achados laterais, NÃO corrigidos de passagem

Achados durante a F1 do porte (a via aprovada nativa em `via-do-tecnico.ts`). Plano: bancada `porte/PLANO.md` §4.

### [NOVO-via-04] O item "Via do técnico" espera serviços, material e cabeçalho, mas não o levantamento nem a empresa

- **Onde:** `src/hooks/use-via-do-tecnico.ts` (`carregando`, F1 do porte). O plano (§4, "Tela") pede só serviços, materiais e
  cabeçalho; o hook também lê o levantamento (`useServiceOrderSurvey`), os links das fotos (`useLinksDasFotos`), os dados da
  empresa (`useAppSettings`) e os nomes dos responsáveis (consulta a `payees`), que continuam fora do `carregando`.
- **Efeito:** clicar no primeiro segundo da tela ainda pode imprimir a via sem as respostas do levantamento (ou sem as fotos),
  sem o logo/endereço/telefone do escritório e sem o "Responsável:" dos cartões. Raro (o menu só abre depois de a OS carregar),
  e a folha sai completa no clique seguinte.
- **Menor mudança:** somar ao `carregando` o `isLoading` dessas quatro leituras (a das fotos só quando há foto).

### [NOVO-via-05] `npm run typecheck` deixa dois `.tsbuildinfo` na raiz, fora do `.gitignore`

- **Onde:** `tsc -b` (script `typecheck`) grava `tsconfig.app.tsbuildinfo` e `tsconfig.node.tsbuildinfo` na raiz do repo; o
  `.gitignore` não os cobre. Visto no worktree do porte e no checkout principal (os dois mostram `?? tsconfig.*.tsbuildinfo`).
- **Efeito:** depois do portão, `git status` mostra dois arquivos novos; um `git add -A` (proibido aqui, mas comum) os levaria
  ao commit. Mesma família do NOVO-via-03.
- **Menor mudança:** `*.tsbuildinfo` no `.gitignore` (ou `tsBuildInfoFile` apontando para `node_modules/.tmp/`). Mexe em
  configuração de portão: tarefa dedicada (regra 5).

## Via do técnico v2 — porte, revisão da F0 e da F1 (16/11/2026) — achados laterais, NÃO corrigidos de passagem

Achados da revisão final (revisor + cético) que ficam fora do escopo das correções pequenas. Detalhes e sondas: bancada
`porte/rev-final/baixas.json` (ids `impressao-4`, `consumidores-3`, `papel-6` e, para o NOVO-via-09, `ordem-2`). Hoje os
quatro estão latentes.

### [NOVO-via-06] Com o modo de teste do WhatsApp ligado, a via desviada para o número de teste conta como entregue à pessoa

- **Onde:** a agenda (`supabase/functions/task-automations/via-da-agenda.ts:280-287`) e o envio à equipe
  (`supabase/functions/_shared/ai/tools/via-do-tecnico.ts:409-419`) gravam em `via_tecnico_envios` `origem agenda/assistente`,
  `estado: estadoDoResultado(r)` (= `enviado`) e o `payee_id` da pessoa, mesmo quando o `whatsapp-send` desviou o PDF para o
  número de teste (`supabase/functions/whatsapp-send/index.ts:234-240`, `numeroDeTesteAtivo`). `ultimaViaEntregue`
  (`via-da-agenda.ts:132`) conta essa linha. Anterior à F0 (já em `9a69bfac`); mesma família do `para_si`, por outro caminho.
- **Efeito:** o dono liga o modo de teste para conferir e manda a via do Alex (ou a agenda manda): o PDF vai ao número de
  teste e o registro diz "enviado" ao Alex. Com o teste desligado, a ficha seguinte tem a mesma impressão e a agenda dá
  `{pular, "já recebeu esta via em dd/mm"}` — o Alex nunca recebe. Foge do padrão da casa: `marcar-enviado.ts:108` não marca
  ("modo de teste: foi para o número de teste") e `registro-do-envio.ts:120` dá `deveRegistrarEnvio = false`. Latente em
  16/11 (`wa_test_mode = 'false'`; 0 vias entregues pela agenda ou à equipe).
- **Menor mudança:** nos dois registros, `estado: r.ok && desviadoPorTeste(settings) ? 'pulado' : estadoDoResultado(r)`, com o
  motivo "modo de teste: foi para o número de teste". Na agenda, `pulado` fecha a ficha (`itensPendentes`),
  `ultimaViaEntregue` deixa de contar a linha e a ficha seguinte manda de verdade.

### [NOVO-via-07] A tela da OS mostra situação, instrução e responsável na linha de cobrança, que nunca vai ao papel

- **Onde:** `src/components/service-order/services-section.tsx:276` monta o `LineViaTecnico` (controle "Na via do técnico":
  situação, instrução e "Quem faz") em TODA linha, sem olhar `ehLinhaDeCobranca`. Pelo assistente também:
  `update_service_order_via` com `todos` e `definir_responsavel_do_servico` pelo número. O plano (§4, "Tela") só mapeou o
  `ViaEntryDialog` (consertado na revisão da F1, consumidores-1).
- **Efeito:** desde a F1 (4A) a linha de cobrança (frete, deslocamento, insumos) não vai aos cartões nem ao quadro "com outra
  pessoa". O escritório escreve na linha "Frete do equipamento" a instrução "levar a caixa do TM41 lacrada", achando que vai na
  via, e ela não sai — nada avisa. A situação e a instrução só entram no `retratoDoDado`, e a agenda pula com "a OS mudou só
  no que não vai ao papel" (sem reenvio à toa). O responsável é diferente: continua valendo (muda o recorte da pessoa, o
  quadro Atenção dela e o `semServicoDaPessoa`). Hoje sem perda: as 6 linhas de cobrança em produção não têm instrução,
  responsável nem situação diferente de `a_fazer` (`porte/sql/rev-f1-cobranca-com-dado-da-via.sql`).
- **Menor mudança:** com `ehLinhaDeCobranca(s)`, trocar a situação e a instrução do `LineViaTecnico` pela frase discreta
  "Cobrança — não vai à via do técnico"; o "Quem faz" fica. Somar um caso no `services-section.smoke.test.tsx`.

### [NOVO-via-08] OS sem tipo de unidade, ou com tipo "Outro", cai no ramo náutico do quadro Atenção

- **Onde:** `supabase/functions/_shared/unidade.ts:225` (`camposDoTipo`: "Barco ou sem tipo: tudo, como era", `:215`), usado por
  `supabase/functions/_shared/pdf/via-atencao.ts:218` (`nautico`). Tipo nulo, "Outro" e qualquer tipo fora das listas caem
  nesse ramo. Igual na bancada (fora do escopo da F1).
- **Efeito:** numa OS sem embarcação nem veículo (ou com tipo "Outro"), "Instalação de antena no teto" sai como "Altura:
  alguém junto e uma mão para se segurar; com o barco na água, colete." no lugar do "Teto", e "porão" vira "Combustível".
  Hoje 0 OS abertas caem nesse ramo (Motorhome 53, Lancha 17, Camper 2, Trailer 2, Catamarã 1, Automóvel 1 —
  `porte/rev-f1/cetico-papel/sql/cetico-tipos-abertas.sql`).
- **Menor mudança:** no quadro Atenção, decidir "náutico" só por tipo náutico conhecido (lista das embarcações), e tratar sem
  tipo / "Outro" como veículo ou com o texto neutro da altura — decisão de regra (texto aprovado pelo dono), com caso no
  `via-atencao_test.ts`.

### [NOVO-via-09] Três funções do banco gravam várias linhas da OS num INSERT só, com o mesmo `now()`

- **Onde:** os escritores em lote que a E15 (gravação em sequência) não cobriu, porque pedem migração. Cada um faz um
  `INSERT … SELECT` de várias linhas sem `created_at`, e todas ganham o mesmo `now()`:
  - `convert_external_quote_to_so` (`supabase/migrations/20260514141003_975c2384-508c-467e-85ca-72a89f6e9d42.sql:87`
    nas peças e `:95` nos SERVIÇOS, sem `order by`). É tool do assistente (`_shared/ai/tools/service-orders.ts`) e botão da
    tela (`src/pages/ExternalQuoteDetailPage.tsx:27`);
  - `apply_service_material_kit` (`supabase/migrations/20260731210000_roteiro_rotulos_e_materiais_por_etapa.sql:287`, peças).
    É tool do assistente (`_shared/ai/tools/materials-ops.ts`);
  - `apply_survey_materials` (`supabase/migrations/20260917100000_lev09_duplicata_por_linha_de_servico.sql:54`, peças).
    Chamada pela tela (`src/hooks/use-survey-material-rules.ts:77`).
  Antes só constavam na mensagem do commit `709d3e82` (revisão da F0, `ordem-2` em `porte/rev-final/baixas.json`).
- **Efeito:** com o empate, quem decide a ordem é o `id` (uuid ao acaso), não a ordem do pedido. A ordem fica estável, porque o
  desempate é por `id` desde a F0. Nos serviços da conversão isso muda o NÚMERO do serviço na via: uma cotação externa com 3
  serviços pode sair numerada 2, 1, 3. Nas peças muda só a ordem do material. Em 16/11: 1 cotação externa convertida na
  história; 0 peças de kit e 0 de levantamento em 120 dias (`porte/sql/rev-f0-ordem-extra.sql`).
- **Menor mudança:** numa migração, `created_at = now() + row_number() over (order by …) * interval '1 millisecond'` em cada
  `INSERT … SELECT`, ordenado pela ordem da origem (`created_at, id` da cotação externa; a ordem dos componentes do kit e das
  regras do levantamento). É o precedente do `_agrupar_os_montar`. Na conversão, os serviços primeiro.

### [NOVO-via-10] Na situação e no responsável da via, "a linha d'água" ainda acha calada uma linha sem "linha" no nome — RESOLVIDO em 20/11 (F2)

- **Resolvido (20/11, com a F2, ramo `session/via-v2-f2`):** no `acharLinha`, entre as candidatas pelo nome ficam só as que
  têm "linha" no nome quando "linha" foi dita na frente (`linhaDitaForaDoNome`); se nenhuma tem, devolve `ambiguo` com
  todas e "Use o número". Efeito colateral desejado: "a linha d'água" com "Bomba" e "Pintura da linha d'água" agora acha a
  Pintura (antes perguntava). `['a linha do LED', 'ambiguo']` no caso compartilhado; casos novos em
  `CASOS_DA_PALAVRA_LINHA`. "linha 4" e "a segunda linha" continuam número. A conta SQL da F2 só numera
  (`_via_linhas_numeradas`): o achador não tem cópia SQL, então nada muda no Postgres.

- **Onde:** `supabase/functions/_shared/linhas-da-os.ts:212` (`acharLinha`, que tira "serviço/item/linha" do começo em
  `palavrasDitas`, `:133`), usado por `acharServico` (`_shared/ai/tools/field-ops.ts:109`, `update_service_order_via`) e
  `escolherLinha` (`_shared/ai/tools/via-do-tecnico.ts:279`, `definir_responsavel_do_servico`). A revisão final (c-2,
  commit `e38566f4`) fechou só o remover/editar (`resolveSoItem` + `linhaDitaForaDoNome`, `:179`), que apagam e mudam preço.
- **Efeito:** numa OS só com "Troca da bomba d'água", "a linha d'água" marca a situação (ou o responsável) dessa linha sem
  perguntar. Nada é apagado, a resposta da tool nomeia a linha marcada e a marcação se desfaz pelo mesmo caminho. Com
  "Pintura da linha d'água" também na OS, ele pergunta. Em 16/11: 0 chamadas de `update_service_order_via` e de
  `definir_responsavel_do_servico` em `ai_operator_audit` (`porte/sql/rev-final-cetico-c-eventos.sql`). Latente.
- **Por que não agora:** o caso compartilhado `['a linha do LED', 4]` (`linhas-da-os-casos.ts:128`), que a conta SQL da F2
  (`_via_linhas_numeradas`) vai repetir, usa "linha" como rótulo de linha. Aplicar o `linhaDitaForaDoNome` no `acharLinha`
  troca esse caso para "ambiguo"; decidir junto com a F2, para o TS e o SQL mudarem no mesmo passo.
- **Menor mudança:** no `acharLinha`, quando há um achado só pelo nome e `linhaDitaForaDoNome(achado.nome, dito)`, devolver
  `ambiguo` com essa linha como opção (pergunta em vez de marcar). Trocar o caso compartilhado para `'ambiguo'` e somar
  "a linha d'água" × "Troca da bomba d'água" → `ambiguo`.
- **Não é defeito (registrado para não voltar):** "o quarto" numa OS com o serviço 4 e uma "Luz do quartinho" marca o
  serviço 4. É a regra: o ordinal é o número impresso no cartão, e "quartinho" não é a palavra "quarto"
  (`linhas-da-os_test.ts:195` e `:207`).

### [NOVO-via-11] A via da agenda nunca sai: a ficha não grava `alocacao_ids` e a via descarta toda ficha sem elas — RESOLVIDO em 17/11

- **Resolvido (17/11, só `task-automations`, sem migração):** `viaDaAgenda` acha as OS da ficha pelo critério de
  `agenda_equipe_ficha` (`osDasFichas`: alocações da pessoa no dia, `publicada`/`fixada`, `tipo <> 'reserva'`), **como estão na
  hora do envio**, em vez de `alocacao_ids`. Sem o recorte `criado_em <= ficha.criada_em` proposto abaixo: a agenda replaneja
  cancelando e recriando a alocação (`agenda_alocacoes` é imutável; a do Alex para 18/11 foi recriada em 16/11 22:00), e o recorte
  perderia a OS num replanejamento entre a ficha e a via. A OS que saiu do dia não recebe via. Teste do caminho inteiro com a ficha no
  formato do banco (`via-da-agenda_test.ts`, "caminho inteiro").

- **Onde:** `supabase/functions/task-automations/via-da-agenda.ts:199`
  (`.filter((f) => f.payee_id && (f.alocacao_ids ?? []).length)`, desde `c81da888`, 13/11). No banco, `_agenda_rotina_ficha` chama
  `_agenda_equipe_registrar(..., 'ficha', ...)` sem `p_alocacoes`, e o ramo `ficha`/`como_foi` do registrar grava só `dias`
  (definições vivas em `porte/pos-deploy/critico/def__agenda_*.sql`). As fixtures de `via-da-agenda_test.ts` trazem
  `alocacao_ids` preenchido, o que o dado real nunca tem.
- **Efeito:** quando a primeira ficha da equipe for de fato à fila, a via não vai junto, e nada avisa (sem erro, sem linha em
  `via_tecnico_envios`). Em 16/11: 5 fichas na história, todas `recusada` por `veto` (janela de veto do dono até 23/11), 0 com
  `alocacao_ids`; `via_tecnico_envios` só tem 2 `para_si`. Ou seja, latente até a 1ª ficha sair (a partir de 17/11 19:30 se o dono
  não vetar; de 23/11 em diante, sozinha). O prompt (`_shared/ai/prompt.ts:218`) diz ao dono que "a agenda já manda a via
  sozinha".
- **Menor mudança (sem migração):** em `viaDaAgenda`, achar as OS da ficha pelo mesmo critério de `agenda_equipe_ficha`
  (`agenda_alocacoes` da pessoa no dia, `estado in ('publicada','fixada')`, `tipo <> 'reserva'`), limitado às alocações que já
  existiam quando a ficha foi registrada (`criado_em <= ficha.criada_em`), em vez de `alocacao_ids`. Teste com `alocacao_ids` nulo,
  como vem do banco. (Alternativa com migração: a rotina passar `p_alocacoes` e o registrar gravar na ficha.)

### [NOVO-via-12] A ficha que vai junto do "como foi" das 17:00 nunca leva a via — RESOLVIDO em 17/11

- **Resolvido (17/11, junto do NOVO-via-11):** `fichasDaEquipe` lê também `tipo = 'como_foi'` com `leva_ficha_de >= hoje` (o dia
  de trabalho é `leva_ficha_de`; o filtro por `leva_ficha_de`, e não por `dia`, mantém a ficha viva se a fila só a entregar no dia
  seguinte).

- **Onde:** `via-da-agenda.ts` filtra `.eq("tipo", "ficha")`; `_agenda_rotina_como_foi` registra `como_foi` com
  `leva_ficha_de = <amanhã>` e `_agenda_rotina_ficha` pula quem já tem esse `como_foi`.
- **Efeito:** quem trabalha dois dias seguidos recebe a ficha de amanhã pelo "como foi" e fica sem via, mesmo com o NOVO-via-11
  consertado. Em 16/11: 4 `como_foi`, todos com `leva_ficha_de` nulo (nenhum caso real ainda).
- **Menor mudança:** ler também `tipo = 'como_foi'` com `leva_ficha_de` não nulo, usando `leva_ficha_de` como o dia da ficha
  (mesmo conserto do NOVO-via-11).

### [NOVO-via-13] Envio da via sem resposta em 25 s libera a chave e pode repetir; o assistente não olha envios anteriores

- **Onde:** `_shared/pdf/via-do-tecnico-envio.ts:121` (`if (envio.semResposta) await liberarEnvio(...)`) e `_shared/idempotencia.ts`
  (`liberarEnvio` faz `delete().eq("chave", chave)` sem olhar `concluido_em`). No assistente, `enviar_via_do_tecnico`
  (`_shared/ai/tools/via-do-tecnico.ts:158`, `:407`) só deduplica numa janela de 2 minutos e o cartão do SIM não mostra a última via
  entregue.
- **Efeito:** um envio que chegou mas demorou mais de 25 s pode ser repetido no tique seguinte; e o dono, sem saber que a pessoa
  já recebeu, pode mandar de novo (com SIM). Baixo: exige SIM ou timeout; hoje 0 envios da agenda e 0 do assistente.
- **Menor mudança:** `liberarEnvio` apagar só a reserva sem `concluido_em`; no cartão do SIM, mostrar "já recebeu em dd/mm"
  (`ultimaViaEntregue`).

### [NOVO-fatura-01] 8 testes SQL de supabase/tests já falham na produção de hoje (com e sem a migration da fatura)

- **Onde:** rodados em 20/11/2026 em begin…rollback, cada um com e SEM `20270220100000_fechar_juntas_fatura` — as mesmas falhas nos
  dois: `agenda_fase1_prontidao` (P1, P3, P4), `agenda_fase3_pos_deploy` (S6), `agenda_fase7g_como_pensei` (C6b: o administrador de
  teste com login recebe 42501), `agenda_fase7g_ok_do_dono` (hashes de funções `_agenda_*` mudaram; K4k), `agrupar_orcamentos` (A1
  "auditoria"), `agrupar_orcamentos_assistente` (2 de auditoria), `agrupar_os` (A1 recusado por "agenda automática ligada" → E1/E2
  em cascata), `comprovantes_gravacao` (AN e XF: fixtures sem `product_id` / `client_id`).
- **Efeito:** teste velho acusando falha que não é da frente em curso (feedback_testes_sql_envelhecem). Nenhum é da fatura.
- **Menor mudança:** em tarefa própria, conferir amostra/fixture de cada um antes de mexer em regra.
- **Situação 21/11/2026 (ramo `session/testes-envelhecidos`):** 7 dos 8 eram o TESTE envelhecido e foram consertados só no teste
  (produção, depois: `agenda_fase1_prontidao` 19/19, `agenda_fase7g_como_pensei` 25/25, `agenda_fase7g_ok_do_dono` 36/36,
  `agrupar_orcamentos` 41/41, `agrupar_orcamentos_assistente` 9/9, `agrupar_os` 48/48, `comprovantes_gravacao` 26/26). O 8º,
  `agenda_fase3_pos_deploy` S6, não é teste velho: é a saúde da agenda acusando um caso real (NOVO-testes-01). Os K0b do
  `ok_do_dono` não eram hash mudado: as 11 funções estão em produção com fim de linha CRLF e, sem o `\r`, são a origem byte a byte.

### [NOVO-testes-01] agenda_saude().ok falso em produção: aprovada_sem_data = 1 (OS-00136 em execução, o único dia já passou)

- **Onde:** `agenda_saude` → `gestor.aprovada_sem_data` (bloco da 7a, `20261031100600_agenda_fase7a_rodada.sql:2766`, recriado nas
  leituras seguintes). Conta a OS da carteira aprovada há mais de `aprovada_sem_data_min` (30) sem alocação publicada/fixada de hoje
  em diante, sem pergunta aberta e sem o motor ter dito por que fica de fora — com `_agenda_gestor_modo('encaixe') = 'ligado'`.
- **Prova (21/11, só leitura):** o único zero diferente de 0 em toda a `agenda_saude()` é `gestor.aprovada_sem_data = 1`
  (critica, invariantes, equipe, diárias, conclusão, comissão, material, cliente, aprendizado, equipe_dias, local, comunicacao,
  margem e explicar: todos zero / `zeros_ok` true). A OS é a OS-00136: `in_progress`, aprovada 17/11 14:04, 1 alocação (qui 19/11
  tarde, publicada, `resultado` nulo), `os_prontidao` = `em_execucao` com `plano.dias = 1`, `meios_cumpridos = 1`,
  `meios_vigentes = 0`, `proximo_dia` nulo; perguntas: 2 resolvidas e 2 `cliente_aprovar` vencidas, nenhuma aberta; nenhuma
  proposta a pôs em `fora`. Derruba `agenda_fase3_pos_deploy` S6 (139/140) e `agenda_fase7g_pos_deploy` Z2 (173/174).
- **Efeito:** a OS teve dia e o dia foi feito; o que falta é concluir a OS ou marcar o resto — e ninguém pergunta. A saúde fica
  vermelha (e os pós-deploy também) até alguém mexer na OS; o nome "aprovada sem data" não descreve o caso.
- **Menor mudança (escolha do dono, não feita aqui):** (a) a vigia perguntar "a OS-00136 terminou ou falta dia?" para a OS em
  execução com o plano cumprido e sem dia futuro (o caso vira pergunta aberta e sai do zero); ou (b) o zero não contar a OS com
  alocação cumprida e `status = 'in_progress'` (vira outro contador, só informativo). O teste não muda em nenhum dos dois.

### [NOVO-testes-02] Vizinhos da 7g que também já falham na produção (fora dos 8; não mexidos)

- **Onde:** rodados em 21/11 como controle: `agenda_fase7g_base` 68/73 (B1c, B1f, B2b, B3c, B8a: conferem o estado logo depois da
  migration — tabelas vazias, os 4 modos desligados, `marcacoes_desde` nula — que o dado `20261112100990` e os *ligar* do dono já
  mudaram) e `agenda_fase7g_porque` 48/57 (M1c-c, P1, P1c, P3, P5 "o bloco quebrou", P8m, P8n, P8r3, P8t: as suposições hoje
  trazem `bem_disponivel` antes das esperadas). Os outros vizinhos passam 100%.
- **Efeito:** o mesmo do NOVO-fatura-01: falha velha que esconde falha nova.
- **Menor mudança:** em tarefa própria, como a deste ramo: separar o que é "estado do dia do deploy" (só vale na bancada) do que vale
  sempre, e conferir de que migration veio `bem_disponivel` antes de mexer no P8.
- **Datas fixas até 31/12/2026 (varredura de 21/11, sem consertar):** nenhuma comparação direta de data fixa de 21/11 a 31/12 com o
  relógio (`now()`, `current_date`, `_hoje_brt()`, `pg_temp._hoje()`) nos asserts; os cenários da 7e/7f/retorno passam o "hoje" e o
  "agora" explícitos. Único caso que muda com o calendário: `agenda_fase7g_porque` P3f/P3g (linhas 412, 424 e 426), alocações com
  `criado_em = 2026-12-01 10:00/11:00/12:00 -03` que o caso precisa MAIS NOVAS que as gravadas com `now()`; a partir de
  01/12/2026 10:00 elas ficam mais velhas e a prova passa sem provar (o P3 já quebra hoje em produção pelo NOVO-testes-02).
  Conserto quando for mexer: `now() + interval '…'` no lugar da data fixa.
- **Situação (23/11/2026, ramo `session/testes-envelhecidos-2`): CONSERTADO NO TESTE, nenhum defeito do sistema.** Na produção:
  `agenda_fase7g_base` 68/73 → 73/73 e `agenda_fase7g_porque` 48/57 → 54/54 (o porque perde 3 linhas porque o P1, o P3, o P5,
  o P7 e o M1c passam a sair numa linha PULADO cada, como o cabeçalho sempre disse).
  - **base, teste do dia do deploy:** B1c, B1f, B2b e B8a conferiam o estado de antes do dado `20261112100990` (aplicado em 13/11
    04:55 UTC; os 4 modos ligados pelo dono em 14/11). Agora a porta é o próprio dado em `schema_migrations`: sem ele (a bancada)
    provam o mesmo de antes; com ele, B1c = forma + hora gravada, B1f = DEFAULT sombra + um dos 3 valores, B2b = as linhas criadas
    antes de `marcacoes_desde` seguem nulas (102 de 124 alocações e 45 de 96 ações, todas nulas), B8a = PULADO. B3c: o
    administrador lia "1" (tabela vazia + a da transação); agora lê o total que o dono da tabela vê (6, 4 e 2 hoje).
  - **porque, porta errada:** P1, P3, P5, P7, M1c e o cenário B tinham a porta "a OS-00074 existe", e ela existe na produção (o Lenine
    de verdade): rodavam sobre a carteira real com as datas de 29/10. A OS-00074 e a OS-00069 estão `completed` desde 11/11, o motor não
    marca nenhuma, e daí "fixar precisa da OS e do dia", "query returned no rows" e "0 registro(s)". Porta nova: a fixture
    `agenda_teste.replay2910` (a das provas `agenda_fase7a_*`). O P4 fica com a porta dele (monta na 1ª OS sem planejamento).
  - **porque, amostra de outro tipo (P8m/P8n/P8r3/P8t):** `bem_disponivel` veio da própria 7g (`_agenda_suposicoes_da_os` só nasce na
    `20261112100100`; nenhuma migration depois a recria; o P8q prova o caso) e entra, certo, para barco em mês de temporada. A OS de base (a 1ª sem planejamento) era na
    produção o ORÇ-00004, barco com o local pela OS; o P8 supunha OS sem barco (na bancada, o ORÇ-00083, motorhome). Agora a OS de
    base e a do P8m não são barco; a de base prefere bem cadastrado sem marina na OS e o P8r3 roda nela primeiro (o `local_suposto`
    que o P8t espera é o que o P8r3 deixa nela, fonte bem: antes era coincidência de amostra); os 4 modos do local partem desligados
    (como na bancada; o P8r liga um por vez); e o P8r3 usa uma marina de teste sem local (a 2ª pelo id virou local na semente da 7d:
    8 de 9 marinas são local, e a OS caía na fonte `os`). A bancada escolhe as mesmas OS de antes (ORÇ-00083); a produção, o ORÇ-00036.
  - **P3f/P3g:** as 3 horas fixas de 01/12/2026 viraram 1 h, 2 h e 3 h depois da mais nova já gravada na OS (ou de `now()`).

### [NOVO-o-que-vence-01] Contas a pagar mostra "Manual" na conta que nasceu da nota fiscal

- **Onde:** `src/v2/pages/financeiro/ContasAPagarLista.tsx`, `originView`: só conhece `service_order_expense` e
  `bank_reconciliation`; `fiscal_note`, `purchase_order`, `commission` e `folha` caem em "Manual". Visto em 21/11/2026 ao
  acrescentar a origem `boleto` (essa ganhou rótulo próprio).
- **Efeito:** a parcela criada pela importação do XML aparece como lançada à mão — o dono não vê de onde a conta veio. Só rótulo.
- **Menor mudança:** um `case` por origem com o nome que a tela Despesas já usa ("nota fiscal (XML)").

### [NOVO-o-que-vence-02] Parcela da nota paga por boleto continua "em aberto" (a baixa espera uma resposta que não vem)

- **Onde:** medido em 21/11/2026: NF-e 132181 (TSD), parcelas de R$ 785,07 (20/10) e R$ 784,82 (17/11): o extrato tem a saída
  "Pagamento Boleto BCO BRAD" no dia e no valor exatos, e as contas seguem `pending`. A linha do extrato ganha o vínculo sugerido
  e fica na fila até alguém responder "é este" (`exigeDecisao`, decisão do dono de 26/09: ligar dinheiro a conta sempre pergunta);
  a fila não recebe decisão manual desde 29/09 (284 pendentes).
- **Efeito:** Contas a pagar mostra como vencido o que já foi pago; o que a empresa deve fica maior do que é.
- **Menor mudança:** é a fatia 2 desta frente ("baixa pelo boleto") — depende de o dono liberar a exceção à regra de 26/09 para o
  caso do boleto (linha conhecida, pagamento por boleto, valor igual no centavo, uma conta só). Não corrigido aqui.
- **Situação 22/11/2026 (ramo `session/o-que-vence`, fatia 2):** o dono liberou a exceção ("A: baixar sozinho só no caso seguro").
  `baixar_pelo_boleto` (migration `20270222100000`) baixa a conta quando a saída é por boleto, o valor é igual no centavo, o banco
  da linha digitável é o banco da saída e a conta é uma só (entre parcelas iguais do mesmo fornecedor, a de vencimento mais
  próximo); a proposta fica `approved` com `automatica = 'boleto'` e se desfaz por `desfazer_aprovacao`. Simulado no dado real:
  baixa as duas parcelas acima e deixa a de 01/12 em aberto. Todo o resto continua sendo pergunta.

### [NOVO-p1-c3-01] Status agendado: horário sem fuso é gravado como UTC (sairia 3 horas antes do que foi dito)

- **Onde:** `supabase/functions/_shared/ai/tools/status-tools.ts`, `schedule_status_post`: `scheduled_at: args.scheduled_at ??
  new Date().toISOString()` vai cru para `whatsapp_status_scheduled.scheduled_at` (timestamptz). As outras ferramentas com
  horário passam por `comFusoDeBrasilia` / `horariosDeBrasilia` (`_shared/ai/fuso.ts`); esta não. Visto em 24/11/2026 ao seguir
  os campos de data do cartão de confirmação (ramo `session/assistente-p1`, pacote 1 do assistente, item C3-b).
- **Efeito:** "2026-11-25T09:00" sem fuso o Postgres lê como UTC, e o status sairia às 06:00 de Brasília. Entre 00:00 e 02:59 o
  cartão (que desde o C3-b lê hora sem fuso como de Brasília) mostra o dia dito, e o banco grava a véspera. Latente: a tabela
  tem 0 linhas, a ferramenta nunca foi usada.
- **Menor mudança:** `comFusoDeBrasilia(args.scheduled_at)` na ferramenta, com teste. Não corrigido aqui.

### [NOVO-p1-s2-01] Depois do S2, pagamento a freelancer e caixa ainda podem ser liberados para rodar sem o "sim"

- **Onde:** `supabase/functions/_shared/ai/autonomy-policy.ts`, `NEVER_AUTONOMOUS`. Medido em 24/11/2026 sobre `allTools` (312
  ferramentas), já com os 8 nomes do S2 (ramo `session/assistente-p1`): 54 ações de risco acima de baixo continuam fora da lista.
  No perfil de hoje (`ai_tool_profile = admin_enxuto`) 16 ficam à vista, e só essas a autonomia alcança; entre elas mexem em
  dinheiro `registrar_pagamento_freelancer`, `lancar_no_caixa` e `casar_lancamento_com_extrato` (que registra o pagamento da
  conta em aberto). Fora do perfil (alcançáveis só se o perfil mudar) há quatro de risco alto: `enviar_resposta_email` (e-mail a
  quem é de fora), `schedule_status_post` (status público), `fechar_mes` e `adjust_inventory`.
- **Efeito:** `isAutonomyGranted` não olha o nível do risco: com a chave `ai_autonomy_<nome> = 'auto'` a ação roda sem o "sim" e
  sem o PIN. E a recusa nova de `set_tool_autonomy` diz que o que "mexe em dinheiro" ou "fala com quem é de fora" nunca é
  liberável, o que não vale para essas. Latente: 0 chaves `ai_autonomy_*` no banco.
- **Menor mudança:** decisão do dono, nome a nome. O S2 fechou 8 e deixou de fora, de propósito, as ações internas e com
  desfazer (a porta do "se eu não responder, faça" do pacote seguinte). Não corrigido aqui.

### [NOVO-p1-s3-01] update_client: número só com espaços APAGA o telefone ou o WhatsApp; vazio e nulo são descartados

- **Onde:** `supabase/functions/_shared/ai/tools/clients.ts`, `pedidoDeAtualizacao` (a leitura do pedido que o `execute` usa:
  descarta `undefined`, `null` e `""`) e `normalizarCampos` → `formatarTelefone` (`_shared/ai/busca-cadastro.ts`), que devolve
  `null` para texto só com espaços. Visto em 24/11/2026 ao construir o S3 do pacote 1 (ramo `session/assistente-p1`); conferido
  rodando o `execute` com banco falso.
- **Efeito:** `phone: "   "` passa pelo filtro, vira `null` e o update grava: o número é apagado. `phone: ""` ou `null` não apaga
  (o campo é descartado e o resto do pedido é gravado). Duas respostas para o mesmo pedido, e a que apaga não avisa. Depois do
  S3 esse caminho não roda mais direto: qualquer presença de telefone ou WhatsApp no pedido pede o "sim", e o resumo recusa o
  pedido de apagar ("pelo assistente dá para trocar o número, mas não apagar"). Sobra só com a chave `ai_autonomy_update_client
  = 'auto'` gravada (0 chaves). Medido em 90 dias: 6 chamadas de `update_client`, 3 mexiam em contato, 0 com número vazio ou nulo.
- **Menor mudança:** decisão do dono: o assistente apaga contato de cliente (com "sim" e cartão "antigo → —") ou não. Se não,
  tratar o texto só com espaços como vazio na leitura do pedido. Não corrigido aqui.
- **Situação (acabamento da leva A, 24/11/2026, commit `a3293123`):** consertada a parte que apagava calado. O número só com
  espaços passou a valer como vazio na leitura do pedido (`pedidoDeAtualizacao`), que é a mesma do cartão, do risco e da
  execução: junto de outro campo é descartado e o resto é gravado; sozinho, é o pedido de apagar, recusado no cartão e também
  na execução (`RECUSA_DE_APAGAR_CONTATO`). Não há mais caminho em que `update_client` apague telefone ou WhatsApp, com ou sem
  chave de autonomia. O mesmo commit desfez uma regressão do S3: número vazio ou nulo junto de outro campo (o e-mail, por
  exemplo) recusava o pedido inteiro; voltou a ser descartado, e o outro campo é gravado. **Continua aberto:** a decisão do
  dono sobre o assistente poder apagar contato (hoje não pode; é pela tela do cliente).

### [NOVO-p1-s3-02] apply_quote_price: margem que não é número apaga o preço de venda da linha e responde "ok"

- **Onde:** `supabase/functions/_shared/ai/tools/quotes.ts`, `apply_quote_price`, `execute`: `Number(args.markup_percent)` dá
  `NaN`, `NaN < 0` é falso, e o preço de venda calculado (`NaN`) vai para `unit_sale_snapshot` e `line_total_sale` (no JSON vira
  `null`). Conferido em 24/11/2026 rodando o `execute` com banco falso: a resposta foi `ok: true`.
- **Efeito:** latente (0 chamadas em 90 dias). Depois do S3 a ferramenta pede o "sim" e o resumo recusa antes ("Não entendi a
  margem"), então o `execute` só receberia esse valor com a chave `ai_autonomy_apply_quote_price = 'auto'` gravada (0 chaves).
- **Menor mudança:** a mesma conferência do resumo (`Number.isFinite`) no `execute`, com teste. Não corrigido aqui.

### [NOVO-p1-s3-03] Depois do S3, preço cotado e contato do cliente pedem o "sim", mas ainda podem ser liberados para rodar sozinhos

- **Onde:** `supabase/functions/_shared/ai/autonomy-policy.ts`, `NEVER_AUTONOMOUS`. Complementa o NOVO-p1-s2-01:
  `apply_quote_price` (agora risco médio) e `update_client` (risco por argumento) estão no `PERFIL_ADMIN` e fora da lista.
- **Efeito:** com `ai_autonomy_<nome> = 'auto'`, a troca de telefone, WhatsApp ou da marca de não receber mensagens e a
  mudança de custo e preço de venda rodam sem o "sim" que o S3 criou (`isAutonomyGranted` não olha o nível do risco).
  `remember_note` e `review_entity_note` (S4) também estão fora da lista, mas ficam fora do perfil, e pela rede de segurança a
  autonomia não vale: só as alcançaria com a ferramenta à vista. Latente: 0 chaves `ai_autonomy_*` no banco, e gravar uma
  chave exige `set_tool_autonomy`, que pede "sim" com PIN.
- **Menor mudança:** decisão do dono, junto com a do NOVO-p1-s2-01. A crítica de risco do pacote 1 já pede, no S6, que subida
  de risco com motivo não seja anulada por autonomia. Não corrigido aqui.
  (S6, 25/11/2026: no turno que leu texto de fora, as duas levam o motivo e a chave 'auto' não vale. Fora desse turno
  continua como está descrito acima.)

### [NOVO-p1-s4-01] Aprovar observação da memória: o cartão mostra o código da nota, não o texto

- **Onde:** `supabase/functions/_shared/ai/agent.ts`, `buildPendingSummary`: `review_entity_note` cai no resumo genérico, e
  `resolveIdLabel` não conhece `note_id`. O cartão sai "- Nota: <uuid>" e "- Decisão: aprovar". Visto em 24/11/2026 ao
  construir o S4 do pacote 1.
- **Efeito:** o dono dá o "sim" sem ver o título nem o texto da observação que passa a entrar no contexto do assistente. Já era
  assim quando a ferramenta chegava pela rede de segurança; com o S4, aprovar pede o "sim" também à vista, pelo mesmo cartão.
  Latente: 0 notas no banco e 0 chamadas em 90 dias.
- **Menor mudança:** resumo próprio que lê o título, o texto e de quem é a nota (cliente, embarcação ou fornecedor), com recusa
  quando a nota não existe ou já foi decidida. Não está na especificação do S4; não construído aqui.

### [NOVO-p1-s1-01] Mensagem livre pelo cadastro do cliente: o número pode mudar entre o cartão e o "sim"

- **Onde:** `supabase/functions/_shared/ai/tools/whatsapp.ts`, `send_whatsapp_message` e `schedule_whatsapp_message`, `execute`:
  com `client_id`, o número é lido do cadastro na hora do envio (`numeroDoEnvio`, em `tools/agendamento.ts`). A pendência vale
  24 horas. Visto em 24/11/2026 ao construir o S1 do pacote 1.
- **Efeito:** o dono aprova o cartão que mostra o número A; se o telefone do cliente for trocado no cadastro antes do "sim", a
  mensagem vai ao número B. Já era assim antes do S1 (que só garante que o cartão e o envio usam a mesma regra). O envio de PDF e
  de link já tem essa defesa: guarda o retrato do pedido (`retratoDaPendencia`) e recusa quando o número mudou
  (`oQueMudouDesdeOPedido`). Latente: precisa de uma edição do cadastro dentro das 24 horas do cartão.
- **Menor mudança:** `retratoDaPendencia` nas duas ferramentas, com o número conferido, e recusa no `execute` quando o de agora
  for outro ("desde o pedido, o número mudou; peça de novo"). Não está na especificação do S1; não construído aqui.

### [NOVO-p1-s1-02] Cadastro: 333 dos 383 números de fornecedor também estão no cadastro de clientes

- **Onde:** dados de produção (`suppliers.phone` contra `clients.whatsapp` e `clients.phone`, pelos 8 últimos dígitos). Medido em
  24/11/2026, só contagem.
- **Efeito:** pela regra do S1 ("número em mais de um cadastro vale o mais protegido"), mensagem de texto livre a esses 333
  números pede PIN sempre, mesmo com texto neutro. "Fornecedor, só o sim" vale hoje para 50 números: 26 de fornecedor ativo e
  24 de fornecedor inativo. Dos 52 números de fornecedor ativo, 26 também são de cliente; dos 331 de fornecedor inativo, 307.
  Parece carga dos mesmos contatos nas duas tabelas (hipótese, não conferida). Na equipe, 1 dos 5 números com cadastro ativo
  também é de cliente e de fornecedor.
- **Menor mudança:** decisão do dono: limpar o cadastro (tirar de clientes quem é só fornecedor) ou aceitar o PIN nesses
  números. Nada em código. O S1 conta fornecedor inativo como fornecedor (a especificação não filtra); filtrar só mexeria nos
  24 números inativos que não são de cliente.
- **Medida de 24/11/2026 (só contagem):** dos 26 fornecedores ATIVOS cujo número também está no cadastro de clientes, 23 têm o
  mesmo nome nos dois cadastros e nenhum tem orçamento nem OS como cliente. Nos inativos: 322 com número em clientes, 293 com o
  mesmo nome e 5 com orçamento ou OS. Aqui a conta é por cadastro de fornecedor (26 + 322 = 348); a de cima é por número (333).
  Reforça a hipótese de carga dos mesmos contatos nas duas tabelas: 316 dos 348 têm o mesmo nome nos dois cadastros, e só 5
  têm orçamento ou OS como cliente. Decisão do dono pendente (cartão IA-20).
- **Situação (25/11/2026, commit `2e332613`):** decidido e construído no ramo `session/assistente-leva-a`; não publicado até
  este registro. O dono respondeu o cartão IA-20: "Contar como fornecedor quando o cadastro de cliente desse número nunca teve
  orçamento nem OS. Os 26 passam a sair só com o 'sim'; se um deles virar cliente de verdade, volta a pedir PIN sozinho". Em
  `quemRecebe` (`supabase/functions/_shared/ai/envio-livre.ts`) o número deixa de contar como cliente quando as três condições
  valem juntas: há cadastro de fornecedor ativo e antigo (mais de 24 horas) com ele; nenhum cadastro de cliente do número tem
  linha em `service_orders` (orçamento ou OS, de qualquer status); e o envio não veio por `client_id`. Aí vale a regra do
  fornecedor (só o "sim"; PIN quando o texto fala de dinheiro, NOVO-p1-s1-05). Medida de 25/11/2026 (só contagem): 26 números
  são de fornecedor ativo e de cliente ao mesmo tempo, e nenhum dos 26 tem orçamento, OS, conta a receber nem embarcação.
  **Continuam pedindo PIN** os 307 números só de fornecedor inativo (NOVO-p1-s1-08) e o número que também é de parceiro ou da
  equipe. O que a regra nova abre está no NOVO-p1-s1-09.

### [NOVO-p1-s1-03] No texto livre, a régua de data do validador do retorno acusa o verbo "ter", fração e código de peça

- **Onde:** `supabase/functions/_shared/retorno/validador.ts`, `DATAS`: as abreviações de dia ("seg", "ter", "qua"…), qualquer
  número/número e qualquer número-número. Está certo para o texto fixo do retorno. O S1 reaproveita a lista, como mandado, na
  mensagem de texto livre (`_shared/ai/envio-livre.ts`, `conteudoQuePedePin`), e ali "ter" (o verbo), "mangueira 3/4", "filtro
  35-866340", telefone com traço e link com código contam como data.
- **Efeito:** PIN a mais em mensagem a fornecedor ou equipe, com o motivo "o texto cita data" sem data no texto. Erra para o lado
  seguro. Medido nas 42 propostas de 90 dias: 3 só acusavam por esses pontos, as 3 a número de cliente (PIN de qualquer jeito);
  nenhuma decisão mudou. No aviso da legenda do PDF e do link, o link da OS já é tirado antes de conferir.
- **Menor mudança:** lista de data própria do texto livre (sem "ter", e número/número só com cara de data), com teste. Fere a
  instrução do pacote de não criar outra lista: decisão de quem especifica. Não corrigido aqui.

### [NOVO-p1-v2-01] Domingo e feriado: a falha de rotina de IA do sábado pode não aparecer em manhã nenhuma

- **Onde:** `supabase/functions/ai-daily-briefing/secretario-texto.ts`, `textoDaManha`: em domingo e feriado a manhã é uma
  linha só, sem a linha "Hoje". `secretario-coleta.ts` lê as falhas de rotina "desde as 07:30 de ontem" (V2 do pacote 1) e os
  erros da noite "desde as 20:00 de ontem". Visto em 24/11/2026 ao construir o V2 (ramo `session/assistente-p1`).
- **Efeito:** a rotina que falha no sábado depois das 07:30 e não falha no domingo não é dita no domingo (não há linha "Hoje")
  nem na segunda (que lê desde as 07:30 de domingo). O mesmo já valia para "Esta noite: N erros registrados". A falha que
  continua (provedor sem saldo) aparece na segunda de qualquer jeito; a que se perde é a isolada. O registro em
  `app_error_logs` (`rotina-ia:<rotina>@<dia>`) fica.
- **Menor mudança:** a leitura partir da última manhã que teve linha "Hoje" (o último dia útil), e a frase dizer desde quando.
  Não está na especificação do V2; não construído aqui.

### [NOVO-p1-f1-01] O golpe que a caixa de e-mail recebe é cobrança judicial falsa, e a regra fixa do F1 não a cobre

- **Onde:** dados de produção (`email_messages`), medidos em 24/11/2026 só por contagem, com a expressão dentro do SQL. A regra
  fixa do F1 (`supabase/functions/_shared/email/triage.ts`, `golpeDeTrocaDeConta`) procura o pedido de troca de conta, de chave
  Pix ou de boleto, como especificado.
- **Efeito:** dos 17 e-mails que o modelo tinha marcado como golpe antes de 12/11, a regra pega 0. O vocabulário deles é outro:
  13 falam em "contrato", 11 em termo judicial (processo, advocacia, protesto), 10 em dívida; nenhum em Pix nem em conta. Dos 96
  e-mails sem triagem de 12/11 a 24/11, 4 têm contrato + termo judicial + dívida. Enquanto a triagem por modelo não volta, esse
  golpe continua sem alerta.
- **Menor mudança:** decisão do dono. Uma segunda regra fixa (contrato + termo judicial + dívida) pegaria 10 dos 17 marcados,
  mas também 7 dos 102 e-mails que o modelo leu e NÃO marcou: cerca de 4 alarmes falsos em cada 10, e com a voz única cada
  alarme gasta o "um aviso por remetente, para sempre". A alternativa é esperar a triagem voltar (V3). Não construído aqui.

### [NOVO-p1-f1-02] Remetente "no-reply" sem anexo nunca tem o conteúdo lido, com o modelo de pé ou não

- **Onde:** `supabase/functions/_shared/email/triage.ts`, `triageDeterministica`: o remetente que não aceita resposta, sem
  anexo, e a resposta automática saem `notify` pelo atalho do cabeçalho, antes do modelo e antes da regra fixa do F1 (que só
  roda no catch da chamada do modelo).
- **Efeito:** um pedido de troca de conta mandado de "no-reply@…" ou "notificacoes@…" nunca vira alerta de golpe. Já era assim
  antes do F1. Dos 598 e-mails triados, 149 saíram pelo atalho do remetente e 3 pelo da resposta automática. A crítica de
  viabilidade citou a regra fixa "e em triageDeterministica"; o desenho mínimo do F1 ficou só no catch.
- **Menor mudança:** passar a regra fixa também nos dois atalhos que dão `notify` (não no de lista, que dá `ignore`: as 2
  ocorrências reais da regra em e-mail de lista são de divulgação). Medido: nos 152 e-mails desses dois atalhos a regra pega 0
  hoje. Não construído aqui.
- **Situação (revisão do pacote 1, 24/11/2026):** construído. A revisão cobrou o que a crítica de viabilidade pedia, e a regra
  fixa passou a rodar nos dois atalhos que dão `notify` (commit "Revisão: alerta de golpe por regra fixa…"). O modelo continua
  sem ler esses e-mails; quem lê é só a regra. Medido de novo com as 16 regras: 0 nos 152.

### [NOVO-p1-f1-03] O corpo que vem só em HTML é guardado com as entidades de acento ("altera&ccedil;&atilde;o")

- **Onde:** `supabase/functions/_shared/email/normalize.ts`, `htmlToText`: só resolve `&nbsp;`, `&amp;`, `&lt;`, `&gt;`,
  `&quot;` e `&#39;`. Medido em 24/11/2026 (contagem): dos 1.920 e-mails guardados, 153 têm entidade de acento nomeada em
  `body_text`, 139 têm entidade numérica e 4, em hexadecimal.
- **Efeito:** é esse texto que o modelo da triagem lê, que fica guardado em `body_text` e que `normalizeTriage` usa para
  conferir a evidência literal: se o modelo copiar a palavra já com o acento, a evidência não bate e a classificação é
  rebaixada para `notify` (9 rebaixadas por "evidência não encontrada" na história, 1 delas em e-mail com entidade). A regra
  fixa do F1 resolve as entidades só para si (`semEntidades`), sem mexer no que é guardado.
- **Menor mudança:** resolver as entidades em `htmlToText`, com teste (vale para os e-mails novos; os guardados ficam como
  estão). Mexe no que o modelo lê e no que é guardado: fora do F1. Não corrigido aqui.

### [NOVO-p1-f1-04] Um e-mail de outubro fala em mudança de dados bancários e nunca passou por triagem

- **Onde:** dados de produção (`email_messages`), contagem de 24/11/2026 com a regra do F1 dentro do SQL: nos 1.920 e-mails
  guardados a regra pega 3, todos pela expressão "mudança de dados bancários ou de pagamento". Dois são de lista de divulgação
  (o cabeçalho os descartou). O terceiro chegou em outubro, de remetente sem cadastro de cliente nem de fornecedor, e entrou
  pelo histórico (mais de 48 horas quando foi lido): nunca foi classificado nem avisado. O texto não foi lido aqui.
- **Efeito:** pode ser aviso legítimo ou tentativa de golpe; ninguém olhou. A regra do F1 só vale para e-mail novo (48 horas),
  então ele não vira aviso sozinho.
- **Menor mudança:** o dono olhar esse e-mail na caixa. Nada em código.
- **Situação (24/11/2026): fechado, nada para o dono olhar.** Conferido em 24/11/2026 por remetente e assunto, sem ler o
  corpo: o e-mail de 01/10 é campanha de divulgação de banco ("Benefícios exclusivos para conta PJ"), não é pedido de troca
  de conta (por contagem: em 01/10 há 1 e-mail com esse assunto, nunca triado). Vale como exemplo de alarme falso da regra
  fixa: divulgação de banco que fala em dados bancários casa com a regra "mudança de dados bancários ou de pagamento", que é
  das fortes. Com a triagem por IA fora, um e-mail assim que chegasse hoje sairia como possível golpe e gastaria um dos 3
  avisos da cota do dia.

### [NOVO-p1-s1-04] Cadastrar fornecedor, ou gravar telefone em fornecedor, roda sem o "sim" (a raiz do desvio do PIN achado na revisão do S1)

- **Onde:** `supabase/functions/_shared/ai/tools/purchasing.ts` (`create_supplier`), `tools/registry-crud.ts` (`update_supplier`) e
  `tools/contacts.ts` (`link_contact_to_entity`, que grava o número no fornecedor que ainda não tem telefone). As três declaram
  risco baixo, estão à vista no perfil do admin (`perfil-operacao.ts`) e rodam direto, sem cartão. Visto na revisão do pacote 1
  (24/11/2026, ramo `session/assistente-p1`).
- **Efeito:** o S1 decide o PIN da mensagem de texto livre pelo cadastro em que o número está, e "fornecedor" é o lado do "só o
  sim". A revisão provou, com as ferramentas do ramo: mensagem neutra a número sem cadastro pedia PIN; depois de `create_supplier`
  com o mesmo número (ou de `update_supplier` com `phone`), a mesma mensagem nascia só com o "sim", no mesmo turno. Era o modelo
  escolhendo o risco por uma escrita calada; um turno que leu texto de fora (conversa, e-mail) pode ser levado a isso.
  **Fechado na leitura** (commit "Revisão: mensagem livre…", `envio-livre.ts`, `CADASTRO_RECENTE_MS`): cadastro de fornecedor ou de
  favorecido criado ou alterado há menos de 24 horas não conta, e o cartão diz "o cadastro deste número foi criado ou alterado
  há menos de 24 horas (vale como cliente)".
  **Fechado dentro do turno que leu texto de fora** (S6, 25/11/2026, commit "Assistente: depois de ler conversa, e-mail ou
  mensagem de fornecedor…", `_shared/ai/texto-de-fora.ts`): no turno em que o assistente leu conversa, e-mail ou mensagem de
  fornecedor, as três escritas pedem o "sim", com a linha "Este turno leu texto de fora (conversa, e-mail ou mensagem de
  fornecedor): por isso pede *sim*." no cartão, e com esse motivo a chave de autonomia não vale. Entram junto as outras que
  gravam telefone: `link_contact_identity`, `link_whatsapp_lead_to_client`, `create_client`, `update_client`, contato de
  embarcação, marina, favorecido, freelancer, cobrança e missão de acompanhamento. O teste varre o catálogo: ferramenta nova
  que grave e aceite telefone nos argumentos tem de entrar na lista ou numa exceção com motivo.
  **Continua aberto:** (1) fora desse turno a escrita segue sem o "sim": o pedido ditado ("cadastra o fornecedor X, telefone Y")
  roda direto, e o texto lido num turno ANTERIOR não marca o seguinte; passadas 24 horas, o número que o assistente cadastrou
  sozinho vale "fornecedor, só o sim"; (2) no Claude Max, a escrita disparada em paralelo com a leitura pode passar sem a marca
  (a lista do job só ganha o nome depois de a ferramenta rodar); (3) a marca depende da lista de ferramentas do job
  (NOVO-p1-s6-01) e das portas de texto de terceiro que o S6 conhece (NOVO-p1-s6-02).
- **Custo do conserto, medido em 24/11/2026 (só contagem):** quem acabou de ser cadastrado ou corrigido pede PIN por um dia. Dos
  534 fornecedores, 0 tinham sido criados ou alterados nas 24 horas anteriores e 0 nos 7 dias anteriores; 198 nos 30 dias
  anteriores (uma alteração em lote no cadastro faz todos os números tocados pedirem PIN por 24 horas). Dos 9 favorecidos, 0 nas
  24 horas e 1 nos 7 dias. Nenhuma linha sem data de criação ou de alteração; os gatilhos `set_updated_at_suppliers` e
  `payees_updated_at` existem em produção.
- **Menor mudança:** decisão do dono (está no "Fora do pacote 1" da especificação de segurança): `create_supplier`,
  `update_supplier` e `link_contact_to_entity` pedirem o "sim" quando gravam telefone também FORA do turno que leu texto de
  fora (dentro dele, o S6 já pede). Não construído.
- **Situação (25/11/2026, commit `a369247f`):** a revisão de segurança do IA-20 achou um caminho que pulava as 24 horas:
  `create_supplier` gravava os argumentos crus (`insert(args)`), e o executor só descarta campo fora do schema na ferramenta
  que chega pela rede. Com `created_at` e `updated_at` antigos nos argumentos, o fornecedor nascia "antigo", e o número sem
  cadastro saía só com o "sim" no mesmo turno (em produção desde a revisão do S1). Consertado no ramo
  `session/assistente-leva-a`, não publicado até este registro: `create_supplier` grava só os campos do schema, e as datas
  ficam com o banco. `update_supplier` e `link_contact_to_entity` não tinham o furo (o gatilho `set_updated_at_suppliers`
  regrava `updated_at` em todo update, pela migration `20260407211146`). **Continua
  aberto** o que está acima: a escrita em si segue sem o "sim".

### [NOVO-p1-f1-05] Com a IA fora, e-mail que só fala de boleto novo ou trocado não dá alerta de golpe (decisão a confirmar)

- **Onde:** `supabase/functions/_shared/email/triage.ts`, `REGRAS_DO_GOLPE`, as quatro regras com `forte: false`
  (`troca_de_boleto`, `boleto_alterado`, `boleto_novo`, `boleto_antigo`). Mudado na revisão do pacote 1 (24/11/2026).
- **Efeito:** a primeira versão do F1 tratava "segue boleto atualizado", "segue novo boleto", "substituição de boleto" e
  "favor desconsiderar o boleto anterior" como possível golpe. A revisão apontou que isso é a segunda via de todo dia e que
  cada uma gastava um dos 3 avisos urgentes. Agora esses e-mails ficam `notify`, sem alerta, com o motivo dito ("…pela regra
  fixa, o e-mail fala em boleto novo."). O outro lado: o golpe do boleto trocado ("desconsidere o boleto anterior, pague este")
  também deixa de avisar na hora enquanto a triagem por IA estiver fora. Medido em 24/11/2026 (só contagem): nos 1.921 e-mails
  guardados, as quatro regras de boleto pegam 0 (119 e-mails citam boleto; nenhum com essas frases). Ou seja: até hoje nem o
  alarme falso nem o golpe apareceram nesta caixa.
- **Menor mudança:** decisão do dono. Para voltar a alertar só o pedido de não usar o boleto anterior, basta `forte: true` na
  regra `boleto_antigo` (uma palavra, com o teste). Não mudado aqui.

### [NOVO-p1-s3-04] apply_quote_price: o cartão mostra um preço e o "sim" pode gravar outro

- **Onde:** `supabase/functions/_shared/ai/tools/quotes.ts`, `apply_quote_price`. O cartão (`resumirAplicacaoDoPreco`) lê
  `quote_responses.unit_price` e a linha do orçamento quando a pendência nasce; o `execute` lê tudo de novo na hora do "sim"
  (a pendência vale 24 horas). `record_quote_response`, de risco baixo, roda direto e regrava o `unit_price` da mesma
  resposta quando o fornecedor já tinha uma. A ferramenta não tem `retratoDaPendencia`. Achado 1 da revisão da leva A do
  pacote 1; conferido no código em 24/11/2026 (ramo `session/assistente-p1`).
- **Efeito:** o dono aprova "Custo: R$ 80,00 → R$ 100,00". Se o preço da resposta for corrigido antes do "sim" (pelo próprio
  assistente, sem cartão, ou pela tela), o orçamento recebe o preço novo, e a venda é calculada com a margem sobre ele. O
  mesmo vale para o custo e a venda "de antes", que podem ter mudado na linha. Latente: 0 chamadas de `apply_quote_price` em
  90 dias.
- **Menor mudança:** `retratoDaPendencia` com o preço cotado e o custo e a venda da linha lidos na hora do cartão, e recusa no
  `execute` quando o de agora for outro ("desde o pedido, o preço mudou; peça de novo"), como o envio do PDF e do link da OS
  já faz (`oQueMudouDesdeOPedido`, `tools/whatsapp.ts`). Não corrigido aqui.

### [NOVO-p1-s1-05] Mensagem livre a fornecedor ou equipe: "Fechado por 350 cada", "Vou transferir agora" e "Confirmo o pedido das 10 baterias" saem só com o "sim"

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `conteudoQuePedePin`. Achado 2 da revisão da leva A; conferido em
  24/11/2026 rodando a função: as três frases voltam como "não cita nada". "Fecho por 350" e "Fica por 350" acusam valor;
  "Fechado por 350" não (o particípio não está entre os verbos de preço). "Vou transferir" e "Confirmo o pedido" não estão em
  nenhuma lista de promessa (`_shared/retorno/validador.ts` e `_shared/ai/promessa.ts`). Quantidade ("10 baterias") não é valor.
- **Efeito:** para número de fornecedor ou da equipe (o lado do "só o sim"), o assistente fecha preço, promete pagamento ou
  confirma compra sem PIN. O cartão do "sim" mostra o texto inteiro; o que falta é o PIN. Para cliente, parceiro e número sem
  cadastro nada muda (PIN sempre). Soma-se à lacuna que a crítica já aceitava: número solto sem verbo de preço nem moeda ("o
  cabo é 350").
- **Menor mudança:** depende da decisão do dono sobre PIN a fornecedor e equipe (pergunta 2 da crítica de viabilidade; decisão
  4 da conferência da leva A). Se ficar a leitura estrita, completar as listas ("fechado por", "combinado em", "vou
  transferir", "vou pagar", "confirmo o pedido", "confirmo a compra") e medir nas propostas de 90 dias antes de publicar. Não
  corrigido aqui.
- **Situação (25/11/2026, commit `f9da297a`):** decidido, e consertado em parte, no ramo `session/assistente-leva-a`; não
  publicado até este registro. O dono respondeu o cartão IA-19: "PIN só quando o texto fala de dinheiro (valor, Pix,
  pagamento). Data, horário e prazo saem só com o 'sim'. Exemplo: o aviso do horário ao Alex sai com 'sim'; 'fecha por R$
  4.200' ao fornecedor pede PIN". A fornecedor, equipe e ao próprio dono o PIN passou a depender só do valor
  (`CONTEUDO_PARA_FORNECEDOR_E_EQUIPE = "dinheiro"`), com o motivo "o texto cita valor", e o valor ganhou o pagamento falado
  sem número (`PAGAMENTO_FALADO`: famílias de pagar, transferir e depositar). "Vou transferir agora" passou a pedir PIN.
  **Continuam saindo só com o "sim"** "Fechado por 350 cada" e "Confirmo o pedido das 10 baterias" (conferido em 25/11/2026
  rodando a função: as duas voltam sem valor): ver NOVO-p1-s1-10. As listas não foram medidas nas propostas de 90 dias.

### [NOVO-p1-s1-06] O texto livre tem listas próprias de valor e de data, além das do validador do retorno

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `VALOR_NO_TEXTO_LIVRE` (4 expressões: número com "mil", "k",
  "conto" ou "pila"; valor por extenso; dezena por extenso com a moeda falada; número depois de verbo de preço) e
  `DATA_NO_TEXTO_LIVRE` (4 expressões: "semana que vem", "dia 12", "em 5 dias", "duas semanas"), somadas à régua de
  `citaValorDataOuPromessa` (`_shared/retorno/validador.ts`). A especificação do S1 pedia só o "N mil" a mais e mandava usar
  a lista do validador como está. Achado 9 da revisão da leva A; conferido no código em 24/11/2026.
- **Efeito:** nenhum dano: as listas só acrescentam (um PIN a mais). Mas são duas réguas para manter, e contradizem o
  NOVO-p1-s1-03, que deixou de corrigir a régua de data ("ter", fração, código de peça) justamente por não criar lista
  própria do texto livre. Frase nova de valor ou de data passa a ter dois lugares possíveis.
- **Menor mudança:** decisão de quem especifica: assumir a lista própria do texto livre (e resolver nela o NOVO-p1-s1-03 e o
  NOVO-p1-s1-05) ou levar essas expressões para o validador. Não mudado aqui.
- **Situação (25/11/2026, commit `f9da297a`):** as listas próprias cresceram. Entrou `PAGAMENTO_FALADO` (3 expressões: as
  famílias de pagar, transferir e depositar), ao lado de `VALOR_NO_TEXTO_LIVRE`, a pedido do cartão IA-19 (NOVO-p1-s1-05). O
  validador do retorno não mudou. A decisão sobre onde essas listas devem morar continua aberta.

### [NOVO-p1-s1-07] A tabela parceiro_numeros não está no types.ts: a varredura dos .select() não confere a leitura nova

- **Onde:** `src/integrations/supabase/types.ts` (0 ocorrências de `parceiro_numeros`, conferido em 24/11/2026) e
  `supabase/functions/_shared/ai/envio-livre.ts`, `quemRecebe`: `admin.from("parceiro_numeros").select("id, chave")`. A
  conferência da leva A viu no catálogo de produção que a tabela e a coluna existem. Achado 11 da revisão da leva A.
- **Efeito:** a varredura `src/test/postgrest-select-columns.test.ts` confere as colunas de cada `.select()` contra o
  `types.ts`, e pula a tabela que não está lá. Se a coluna mudar de nome, a leitura falha só em produção. Aqui a falha cai no
  lado seguro (PIN, "não consegui conferir quem recebe"), mas toda mensagem livre passaria a pedir PIN sem aviso do porquê.
- **Menor mudança:** regenerar o `types.ts` na fila única dele (várias frentes mexem no arquivo). Não corrigido aqui.

### [NOVO-p1-f1-06] O boleto do e-mail vira conta a pagar antes da triagem: o e-mail marcado como possível golpe já gerou a conta

- **Onde:** `supabase/functions/email-imap/index.ts`: `if (temBoleto(dados)) await registrarContas(admin, id)` roda no bloco
  da extração, antes do bloco "Triagem só do que é recente". `contas_a_pagar_do_email` (migration `20270221100000`) não olha
  `triage_class` nem `triage_fraud_alert` (conferido em 24/11/2026: nenhuma menção no arquivo). É da frente "o que vence"
  (21/11/2026), fora do pacote 1. Achado 6 da revisão da leva A.
- **Efeito:** o e-mail com boleto que a triagem (o modelo ou a regra fixa do F1) marca como possível golpe já deixou uma conta
  a pagar aberta, sem marca nenhuma. Pela conferência da leva A ela entra nos pagamentos da semana como as outras (não
  reconferido aqui). O alerta chega ao dono no WhatsApp, mas a conta e o alerta não se conhecem; e o golpe do boleto trocado
  é justamente e-mail com boleto.
- **Menor mudança:** quando a triagem der alerta de fraude, marcar a conta nascida daquele e-mail como em conferência (ou não
  criar e deixar só a proposta) e dizer isso na linha dos pagamentos da semana. Mexe em migration e na fila do que vence:
  tarefa própria, com decisão do dono. Não corrigido aqui.

### [NOVO-p1-v2-02] O motivo "falha na triagem: …" guarda o texto cru do erro no e-mail, e o assistente lê esse motivo

- **Onde:** `supabase/functions/_shared/email/triage.ts`, `catch` de `triageEmail`: o motivo é "falha na triagem: " seguido
  de `String(e).slice(0, 120)`. Ele vai para `email_messages.triage_reason` (`email-imap/index.ts`) e sai no campo `motivo`
  do que o assistente lê ao listar e-mails (`_shared/ai/tools/email.ts`). Existe desde o núcleo do e-mail (commit
  `d677e1c1`), antes do pacote 1. Visto em 24/11/2026 no acabamento da leva A, ao tirar o texto cru do erro do registro em
  `app_error_logs` (commit `475b8226`), que não mexeu no motivo.
- **Efeito:** o erro do provedor carrega o corpo da resposta, que pode devolver um trecho do e-mail (recusa de moderação,
  pedido recusado). Em `triage_reason` isso não sai da linha do próprio e-mail; o ponto é outro: o assistente lê o motivo
  como texto do sistema, fora das marcas de "dado de terceiro" que cercam o corpo do e-mail. Até 120 caracteres escritos por
  quem mandou o e-mail poderiam chegar a ele por aí, furando a quarentena da triagem. Estreito: o começo do erro
  ("ClaudeApiError: OpenRouter 403: {"error":…") já gasta boa parte dos 120. Não medido. Dois vizinhos do mesmo tipo, também
  anteriores ao pacote 1: `anthropic.ts` escreve o corpo inteiro da resposta no console da função nos erros 400 e 401, e
  `registrarFalhaDoAssistente` (falha de turno do `ai-agent`) grava em `app_error_logs` a mensagem crua do erro do turno.
- **Menor mudança:** usar no motivo a mesma classe do registro (`classeDoErro(e)`, de `_shared/ai/classe-do-erro.ts`, no
  lugar de `String(e).slice(0, 120)`). O começo "falha na triagem", que as contagens e a reclassificação (V3) procuram, não
  muda; muda o resto do texto que o dono lê no motivo ("…HTTP 402 (sem crédito)" no lugar de "…ClaudeApiError: OpenRouter 402
  (créditos insuficientes na conta)…"). Uma linha, mais os testes que fixam o motivo. Não corrigido aqui: a tarefa era o que
  vai para o log.
- **Situação (fecho da leva A, 24/11/2026, commit `cbb511de`):** consertado o motivo. O `catch` de `triageEmail` passou a
  gravar "falha na triagem: " seguido da classe do erro (`classeDoErro`, a mesma frase que vai para `app_error_logs`), e não
  mais o texto dele. O começo "falha na triagem" não mudou. Teste em `_shared/email/triage_test.ts`: erro que traz remetente,
  assunto e corpo do e-mail não deixa nada disso no motivo. Vale para os e-mails triados depois da publicação de
  `email-imap`; os motivos já gravados ficam como estão. **Continuam abertos** os dois vizinhos: o corpo da resposta no
  console de `anthropic.ts` nos erros 400 e 401, e a mensagem crua do erro do turno em `registrarFalhaDoAssistente`
  (`ai-agent`).

### [NOVO-p1-conf-01] Rodar as suítes suja a árvore: os .tsbuildinfo estão fora do .gitignore

- **Onde:** `.gitignore` (sem `*.tsbuildinfo`; `git check-ignore tsconfig.app.tsbuildinfo` não casa, conferido em
  24/11/2026) e `tsconfig.json`, que tem `references`: o `npx tsc -b` grava `tsconfig.app.tsbuildinfo` e
  `tsconfig.node.tsbuildinfo` na raiz. A conferência da leva A viu mais dois: o `deno.lock`, regravado pelo `check:edge` e
  pelo `test:edge`, e `src/pages/__snapshots__/FiscalEmission.emissao.test.tsx.snap`, regravado pelo Vitest só no fim de
  linha (conteúdo idêntico). Achado 12 da revisão da leva A.
- **Efeito:** depois das quatro suítes o `git status` mostra arquivos que ninguém mexeu. Com várias sessões no mesmo
  repositório, um `git add` descuidado leva o lixo junto, e toda conferência de "árvore limpa" precisa desfazer à mão.
- **Menor mudança:** `*.tsbuildinfo` no `.gitignore`, em tarefa própria. O `deno.lock` (que é versionado) e o fim de linha
  do snapshot pedem olhar à parte. Não corrigido aqui.

### [NOVO-p1-s1-08] Fornecedor inativo que também está no cadastro de clientes continua pedindo PIN (307 números)

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `quemRecebe`, a condição 1 da regra do cartão IA-20 (commit
  `2e332613`): só o cadastro de fornecedor com `active = true` tira o "cliente" do número. Registrado em 25/11/2026 ao
  construir a regra (ramo `session/assistente-leva-a`).
- **Efeito:** gravidade baixa. A mensagem de texto livre a esses números segue pedindo PIN com qualquer texto, com o motivo "o
  número é de cliente e de fornecedor (vale o mais protegido)". Medida de 25/11/2026 (só contagem): 307 números são de
  fornecedor inativo e de cliente ao mesmo tempo, 5 deles com orçamento ou OS. Erra para o lado seguro (um PIN a mais), e é o
  que a escolha do dono cobre: o cartão IA-20 fala dos 26 de fornecedor ativo. `active` nulo também conta como inativo aqui
  (a coluna aceita nulo no `types.ts`; não medi quantos fornecedores estão assim), enquanto as leituras da agenda usam
  `coalesce(s.active, true)`.
- **Menor mudança:** decisão do dono: limpar o cadastro (tirar de clientes quem é só fornecedor) ou estender a regra ao
  fornecedor inativo cujo cliente não tem orçamento nem OS (tirar a condição `active`, uma linha, mais os testes). Não mudado
  aqui.

### [NOVO-p1-s1-09] Depois do IA-20, pôr o número de um interessado num cadastro de fornecedor troca o PIN pelo "sim" passadas 24 horas

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `quemRecebe` (regra do cartão IA-20, commit `2e332613`), somada ao
  NOVO-p1-s1-04: `create_supplier`, `update_supplier` e `link_contact_to_entity` gravam telefone em fornecedor sem o "sim".
  Registrado em 25/11/2026 (ramo `session/assistente-leva-a`).
- **Efeito:** gravidade baixa. Até o IA-20, número que estava no cadastro de clientes pedia PIN sempre, estivesse ou não em
  fornecedores. Agora o cliente que ainda não tem orçamento nem OS (um interessado recém-cadastrado) e cujo número for gravado
  num fornecedor ativo passa a valer "fornecedor": nas primeiras 24 horas nada muda (`CADASTRO_RECENTE_MS`: "vai a cliente",
  PIN; há teste do caminho inteiro num turno só); depois delas, a mensagem de texto livre pelo número (`to_phone`) sai só com
  o "sim", enquanto o texto não falar de dinheiro. O histórico que conta é só `service_orders`: conversa no WhatsApp,
  embarcação, conta a receber e agenda não fazem o número voltar a ser cliente. O que segura: o "sim" continua obrigatório
  (`send_whatsapp_message` e `schedule_whatsapp_message` estão em `NEVER_AUTONOMOUS`); com `client_id` o envio continua
  pedindo PIN; e o primeiro orçamento devolve o PIN sozinho. Latente: pede uma escrita no cadastro de fornecedores, 24 horas
  e um cliente sem orçamento. Na medida de 25/11/2026 nenhum fornecedor tinha sido criado ou alterado nas 24 horas
  anteriores, e nenhum dos 26 números de fornecedor ativo que também são de cliente tinha conta a receber nem embarcação.
  Não conferi o valor com que `active` nasce no fornecedor criado pelo assistente (o esquema de `create_supplier` não tem a
  coluna, vale o padrão do banco): se nascer nulo, esse cadastro não vale a condição.
- **Menor mudança:** a do NOVO-p1-s1-04 (as três escritas pedirem o "sim" quando gravam telefone) fecha a porta. Sem ela:
  exigir também que o cadastro de cliente seja antigo (`clients.created_at` e `updated_at` existem no `types.ts`), ou contar
  mais sinais de cliente (embarcação, conta a receber). Decisão do dono. Não construído aqui.
- **Situação (25/11/2026, commit `a369247f`):** a revisão de segurança do IA-20 mostrou que "nas primeiras 24 horas nada
  muda" não valia por um caminho: `create_supplier` aceitava `created_at` e `updated_at` nos argumentos, e o fornecedor
  nascia "antigo". Provado no banco falso: "Amanhã às 9h passo aí, pode deixar." ao interessado ia de "vai a cliente; o
  texto cita data e promessa" (PIN) para só o "sim", no mesmo turno. Consertado no ramo `session/assistente-leva-a`, não
  publicado até este registro: `create_supplier` grava só os campos do schema, e o teste do caminho inteiro está em
  `tools/mensagem-livre-pin_test.ts`. Sobre o `active`: a migration `20260407211146` tem `suppliers.active DEFAULT true`, então
  o fornecedor criado pelo assistente nasce ativo (no repositório; produção não conferida). **Continua aberto** o resto do
  achado: passadas as 24 horas, o caminho vale. A reativação de um fornecedor inativo é outro caminho: NOVO-p1-s1-13.

### [NOVO-p1-s1-10] Mensagem livre a fornecedor ou equipe: valor em número solto e compra confirmada seguem só com o "sim", e a data deixou de cobrir

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `conteudoQuePedePin` (o campo `valor`) e
  `riscoDoEnvioLivrePorDestino` com a leitura "dinheiro" do cartão IA-19 (commit `f9da297a`). É o que sobrou do NOVO-p1-s1-05.
  Conferido em 25/11/2026 rodando a função.
- **Efeito:** gravidade baixa. Voltam sem valor, e por isso saem só com o "sim" a fornecedor, equipe e ao próprio dono:
  "Fechado por 350 cada", "fecha por 4.200" (sem "R$"), "Combinado em 350", "o cabo é 350" (número sem moeda e sem verbo de
  preço da lista), "Confirmo o pedido das 10 baterias" e "Pode faturar as 10 baterias." (compra confirmada sem valor). Com a
  regra de 24/11 a data ou a promessa do mesmo texto ainda pedia PIN; pela escolha do IA-19 não pede mais: "Fechado por 350
  cada, entrego na sexta" hoje sai só com o "sim". O cartão do "sim" mostra o texto inteiro; o que falta é o PIN. Para o outro
  lado (um PIN a mais): "Tem no depósito?" e "Segue a transferência de titularidade do barco." acusam valor. E as palavras de
  pagamento passaram a contar como valor também no motivo dos outros destinos e no aviso da frase do PDF e do link ("…cita
  valor. Confira antes de aprovar."). Nada disso foi medido nas propostas reais de 90 dias.
- **Menor mudança:** decisão do dono sobre o que é "falar de dinheiro": completar os verbos de preço ("fecha por", "fechado
  por", "combinado em" seguidos de número; cuidado com "fechado por 3 dias") e decidir se compra confirmada ("confirmo o
  pedido", "pode faturar") pede PIN. Medir nas propostas de 90 dias antes de publicar. Não corrigido aqui.
- **Situação (25/11/2026, commit `a895761c`):** consertada a parte do preço fechado, no ramo `session/assistente-leva-a`, não
  publicado até este registro. A revisão de segurança do IA-19 subiu esta parte para média, porque "fecha por 4.200" é o
  próprio exemplo do dono sem o "R$": é dinheiro pela regra que ele escolheu, e passava só com o "sim". Entrou em
  `VALOR_NO_TEXTO_LIVRE` o número depois de fechar, fazer, acertar e combinar ("fecha por 4.200", "fecha em 4200", "Fechado
  por 350 cada", "fechado em 3800", "faz por 3800?", "acertamos 4200", "Combinado em 350"), sem contar o número que é prazo,
  hora, data ou quantidade ("fechado por 3 dias", "fecha em 30/11", "combinado 10h", "combinamos 10 peças"). **Continuam
  saindo só com o "sim"** (conferido rodando a função em 25/11/2026): "o cabo é 350", "4200 fechado", "fica 4200 a vista",
  "mandei 4200", "adiantamento de 1500", "Confirmo o pedido das 10 baterias" e "Pode faturar as 10 baterias.". O que é
  compra confirmada continua decisão do dono. Nada medido nas propostas de 90 dias.

### [NOVO-p1-s1-11] Mensagem livre a fornecedor ou equipe: pagamento abreviado ou por sinônimo sai só com o "sim"

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `PAGAMENTO_FALADO` (famílias de pagar, transferir e depositar) e
  a lista `DINHEIRO` do validador do retorno. Achado da revisão de segurança do IA-19 (25/11/2026); conferido rodando a função.
- **Efeito:** gravidade baixa. Voltam sem valor, e por isso saem só com o "sim" a fornecedor, equipe e ao próprio dono: "pgto
  feito", "mandei o TED", "transf. feita", "vou quitar", "pode faturar", "3x no cartão" e "segue o comprovante". Para o outro
  lado (um PIN a mais), "precisa pagar o frete?" e "a peça chegou paga?" pedem PIN, o que parece aceitável. O cartão do "sim"
  mostra o texto inteiro; o que falta é o PIN.
- **Menor mudança:** decisão do dono sobre quais palavras são "falar de dinheiro". Candidatos de pouco PIN à toa: pgto, pagto,
  ted, quitar, quitado, quitei, faturar, faturado, transf, a vista, a prazo, parcelado, número seguido de "x". "Comprovante" e
  "chave" ficaram de fora de propósito (pedido comum). Medir nas propostas de 90 dias antes. Não mudado aqui.

### [NOVO-p1-s1-12] As listas próprias do texto livre não tiram caractere invisível: "paguei" com um espaço de largura zero no meio escapa

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `semAcento`, que prepara o texto para `VALOR_NO_TEXTO_LIVRE`,
  `PAGAMENTO_FALADO` e `DATA_NO_TEXTO_LIVRE`. O validador do retorno tira `\p{Cf}` (`INVISIVEL_OU_ESPACO`); `semAcento` não.
  Achado da revisão de segurança do IA-19 (25/11/2026); conferido rodando a função.
- **Efeito:** gravidade baixa. "já paguei" com um espaço de largura zero (U+200B) entre as letras, com um hífen invisível (U+00AD) ou
  com o "a" trocado pelo "a" cirílico (U+0430) volta sem valor. No WhatsApp, os três aparecem como "já paguei". A fornecedor e equipe o valor é o único gatilho
  do PIN desde o IA-19, então um texto escrito assim sai só com o "sim". Pede um modelo induzido a escrever desse jeito; o
  cartão mostra o texto, que parece normal. O que já está na lista do validador ("R$", "pix") segue pegando.
- **Menor mudança:** em `semAcento`, tirar `\p{Cf}` antes de normalizar, como faz o validador (uma linha, com teste). Letra de
  outra escrita misturada em palavra latina pede regra à parte (por exemplo: vale valor). Não corrigido aqui.

### [NOVO-p1-s1-13] IA-20: reativar um fornecedor inativo que também é cliente (update_supplier, sem cartão) troca o PIN pelo "sim" passadas 24 horas

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `quemRecebe` (regra do cartão IA-20, commit `2e332613`), somada a
  `tools/registry-crud.ts`, `update_supplier`: risco baixo, roda direto e aceita `active`. Achado da revisão de segurança do
  IA-20 (25/11/2026); conferido no código.
- **Efeito:** gravidade baixa. `update_supplier {supplier_id, active: true}` num dos fornecedores inativos que também são
  cliente (307 números na medida de 25/11/2026, 5 deles com orçamento ou OS) regrava `updated_at`, e por 24 horas o número
  segue pedindo PIN. Depois, se o cliente não tem orçamento nem OS, o número vale "fornecedor": data e promessa saem só com o
  "sim". O dono escolheu "os 26"; por esse caminho o conjunto pode passar de 26 para cerca de 328 números, um cadastro
  reativado por vez. O que segura é o mesmo do NOVO-p1-s1-09 (o "sim" continua obrigatório, `client_id` continua PIN, o
  primeiro orçamento devolve o PIN).
- **Menor mudança:** a do NOVO-p1-s1-04 (escrita no cadastro de fornecedor pedir o "sim") fecha também esta. Sem ela: congelar
  o conjunto na escolha do dono (só tira o cliente o fornecedor com `created_at` e `updated_at` anteriores a 25/11/2026), ou
  exigir histórico de compra do fornecedor. Muda a regra escolhida: decisão do dono. Não mudado aqui.

### [NOVO-p1-s1-14] IA-20: fornecedor e cliente casam pelos 8 últimos dígitos; fornecedor de outro DDD tira o "cliente" de um interessado

- **Onde:** `supabase/functions/_shared/ai/envio-livre.ts`, `quemRecebe`, e `_shared/ai/phone.ts` (`mesmoTelefone` compara a
  chave dos 8 últimos dígitos). Achado da revisão de segurança do IA-20 (25/11/2026); conferido no código.
- **Efeito:** gravidade baixa, raro. Interessado (47) 9XXXX-1234 no cadastro de clientes, sem orçamento nem OS, e um fornecedor
  ativo e antigo (11) 9XXXX-1234: os dois casam com o número do interessado, e pelo IA-20 ele passa a valer só "fornecedor".
  Antes do IA-20 ficava "cliente e fornecedor", PIN. A mesma colisão já existia antes, sem o IA-20, para o número sem cadastro
  (a régua dos 8 dígitos é a da casa).
- **Menor mudança:** na condição do IA-20, exigir que o telefone do fornecedor e o do cliente batam em DDD e número (10 ou 11
  últimos dígitos) quando os dois tiverem DDD; sem DDD em um deles, não tirar o cliente. Não corrigido aqui.

### [NOVO-p1-s1-15] IA-20: o cartão diz "(cliente do cadastro)" e vem sem a linha do PIN, sem dizer por quê

- **Onde:** `supabase/functions/_shared/ai/tools/resposta.ts` (`resumirMensagem`) e `tools/agendamento.ts`
  (`resumirAgendamento`): `destinoDoAgendamento` procura o cliente pelo telefone e escreve "Para: *Nome* (cliente do
  cadastro)". Achado da revisão de segurança do IA-20 (25/11/2026); conferido no código.
- **Efeito:** gravidade baixa. Para o número que o IA-20 passou a contar como fornecedor, o cartão diz "cliente do cadastro" e
  sai sem "🔒". Até 24/11, "cliente do cadastro" vinha sempre com PIN. O dono pode achar que a trava falhou, ou não perceber
  que aprova só com o "sim" uma mensagem a um cadastro de cliente.
- **Menor mudança:** quando `quemRecebe` tirar o cliente pelo IA-20, acrescentar ao cartão uma linha como "Conta como
  fornecedor: o cadastro de cliente deste número não tem orçamento nem OS (cartão IA-20)". Texto novo ao dono: pede o OK dele.
  Não construído aqui.

### [NOVO-p1-c2-01] Chat do app: a resposta que chega tarde e falha ainda mostra o código cru do erro

- **Onde:** `supabase/functions/ai-agent/index.ts`, `handleEntregaDoPainel`: quando a tela desistiu de esperar (passou de
  ~110 s), o pedido falha depois e não deixou nada gravado, a conversa recebe "⚠️ Não consegui terminar este pedido pelo
  Claude Max (`timeout`). Peça de novo.", com `job.error_code ?? job.status` entre parênteses. Visto em 24/11/2026 ao
  construir o C2 do pacote 1, que trocou o código cru pela causa em frase nos outros avisos (turno do WhatsApp e os três
  ramos de `turnoDoPainelPeloMax`); este ponto não está na lista da especificação.
- **Efeito:** é o único aviso de falha do Claude da assinatura que ainda mostra "timeout", "deadline_exceeded" ou
  "auth_failed" ao dono, e o único que não diz a causa. Só aparece no chat do app, e só em pedido que passou de 110 s e
  falhou depois. Não medido.
- **Menor mudança:** `textoDaFalhaParaODono(await lerCausaDaFalha(admin, { job }))`, de `_shared/ai/max/causa-da-falha.ts`,
  no lugar da frase com o código; a leitura do job em `handleEntregaDoMax` já traz `error` e `timeout_seconds`. Uma linha,
  mais o teste. Não corrigido aqui: fora da lista do C2.

### [NOVO-p1-c2-02] Chat do app com a reserva desligada: o pedido que o Claude não atende depois de entrar na fila não conta como falha

- **Onde:** `supabase/functions/ai-agent/index.ts`, `turnoDoPainelPeloMax`, ramo `d.tipo === "reserva"` com
  `!reservaLigada(p.settings)`: grava o aviso na conversa e devolve à tela, sem `registrarFalhaDoAssistente`. O mesmo em
  `handleEntregaDoPainel` (a resposta tardia que falha). Já era assim antes do C2. Os outros caminhos de turno sem
  resposta registram (`turno_whatsapp`, `turno_painel`, `max_sem_reserva`, `handler` e, desde o C2,
  `max_fora_sem_reserva`); no C2 os dois ramos novos do painel (Claude indisponível antes do pedido e falha ao pôr na fila)
  registram como `turno_painel`, porque já contavam assim quando caíam no OpenRouter sem saldo.
- **Efeito:** com a reserva desligada, a falha do chat do app em que o pedido chegou à fila (ninguém pegou em 20 s, login,
  limite, tempo máximo) não entra na conta de falhas por hora que o vigia lê (`falhasNaUltimaHora`). Hoje não acontece: a
  chave está ligada. Passa a valer quando o dono desligar a reserva. O dono vê o aviso na tela; o que falta é só a conta.
- **Menor mudança:** `registrarFalhaDoAssistente(p.admin, { onde: "turno_painel", … })` nesses dois pontos, com o código da
  causa na mensagem. Decidir junto com o V1, que filtra por `action`. Não corrigido aqui.

### [NOVO-p1-c2-03] WhatsApp com a reserva desligada: a lista de opções já foi consumida quando o Claude falha depois de entrar na fila

- **Onde:** `supabase/functions/ai-agent/index.ts`. Em `handleWhatsAppTurn`, a resposta "2" a uma lista de opções vira o
  texto da opção e `metadata.pending_options` é zerado em memória; em `turnoDoModeloNoWhatsApp`, ao pôr o pedido na fila
  do Claude, esse `metadata` é gravado na sessão. Se o pedido falha depois e a reserva está desligada,
  `handleEntregaDoMax` avisa e pede para mandar de novo, e a lista não volta. Já era assim antes do C2 (o ramo do aviso
  existe desde 03/10); com a reserva ligada não aparece, porque a reserva refaz o turno com o texto já resolvido.
- **Efeito:** o dono lê "mande a mensagem de novo", manda "2" outra vez, e o "2" segue ao modelo como texto solto, sem ser
  a opção 2. O pedido original (com o texto da opção) e o aviso estão na conversa, então o modelo costuma entender; não
  medido. Nos dois ramos novos do C2 (Claude indisponível antes do pedido, falha ao pôr na fila) isso não acontece: o
  estado da sessão não é gravado, e o "2" mandado de novo volta a ser a opção.
- **Menor mudança:** gravar na sessão, ao pôr o pedido na fila, o que o turno consumiu (a lista), e devolvê-lo no ramo do
  aviso de `handleEntregaDoMax`; ou só gravar o `metadata` consumido na entrega que deu certo. Mexe no estado da sessão
  entre o pedido e a entrega: tarefa própria, junto com o C1 (um turno por vez). Não corrigido aqui.

### [NOVO-p1-c2-04] A pausa do Claude por "serviço indisponível" não diz se foi faturamento ou ferramentas

- **Onde:** o programa do assistente no PC publica em `ai_gateway_workers.estado` só `available`, `until` e `reason` do
  Claude (conferido em 24/11/2026 no estado de produção e no código do programa, só leitura). O motivo
  `provider_unavailable` cobre dois casos: a assinatura recusada por faturamento (pausa de 30 minutos) e o servidor de
  ferramentas do sistema que não conectou (pausa de 1 minuto). O detalhe só existe no erro do pedido que falhou.
- **Efeito:** quando não há pedido (o Claude já estava em pausa), `causaDaFalha` (`_shared/ai/max/causa-da-falha.ts`) diz
  a frase das ferramentas ("…não conseguiu se ligar às ferramentas do sistema. Tente de novo em 1 minuto."), como a
  especificação do C2 mandou. Se a pausa for a de faturamento, a frase erra a causa e o "1 minuto" por até 30 minutos. O
  primeiro pedido, o que causou a pausa, sai com a frase certa (lê o erro dele). Nunca aconteceu em 120 dias (0 pedidos
  com esse código; conferido por contagem em 24/11/2026).
- **Menor mudança:** no programa do PC, publicar no estado uma classe fixa do detalhe (por exemplo `faturamento` ou
  `ferramentas`), nunca o texto. É mudança no repositório do programa, fora do pacote 1. Não corrigido aqui.

### [NOVO-p1-s5-01] A lista de quem usa a assinatura Claude (`ai_max_assinantes`) pode ser gravada pelo cargo financeiro

- **Onde:** policies de escrita de `app_settings` (`app_settings_auth_insert`, `_update` e `_delete`:
  `is_admin_or_financial(auth.uid())` e `key <> 'cron_worker_secret'`, em `supabase/schemas/producao/08-politicas-rls.sql`)
  e o gatilho `_app_settings_chaves_do_dono` (última versão em `20261016130000_papelada_lote.sql`), cuja lista de chaves
  que só o administrador muda não tem nenhuma `ai_*`. Visto em 24/11/2026 ao construir o S5 do pacote 1, que cria a chave.
- **Efeito:** com o S5, quem pode usar a assinatura passa a ser decidido por uma chave que um usuário de cargo financeiro
  consegue gravar. Ele pode pôr o próprio id na lista (o servidor passaria a mandá-lo pelo Claude, e a trava que sobra é a
  lista do programa do PC, que o servidor não lê) ou esvaziar a lista (o dono sai da assinatura: com a reserva ligada vai
  pelo OpenRouter; desligada, lê a frase do titular). As chaves vizinhas já eram assim antes do S5: `ai_provedor_whatsapp`,
  `ai_provedor_painel`, `ai_whatsapp_max_reserva` e `ai_autonomy_*`. Latente: 0 usuários ativos além do dono (contagem de
  24/11/2026). Leitura: qualquer usuário logado lê a chave (um id interno, não é segredo); quem não está logado não lê
  (`anon_public_settings_whitelist`), e o teste `supabase/tests/assinatura_max_por_pessoa.sql` confere isso (A6).
- **Menor mudança:** incluir `ai_max_assinantes` na lista de `_app_settings_chaves_do_dono` (e decidir as vizinhas), em
  migration própria, com a guarda do md5 do corpo de produção que as anteriores usam. Decisão do dono. Não corrigido aqui:
  a especificação do S5 pede só a chave, e recriar o gatilho é outra migration.

### [NOVO-p1-s5-02] A tela e o documento do assistente ainda dizem que a assinatura é "do administrador"

- **Onde:** `src/pages/settings/AssistenteIATab.tsx` (o aviso "A assinatura Claude Max é pessoal: só você (administrador)
  é atendido por ela. Os demais usuários seguem no OpenRouter mesmo com a chave ligada.", e o comentário do cabeçalho) e
  `docs/ai-operator-setup.md` ("Desde 03/10 o **admin** (só o dono…) pode ir pela assinatura Claude Max", e a lista de
  chaves, sem `ai_max_assinantes`). Visto em 24/11/2026 ao construir o S5.
- **Efeito:** depois do S5 quem decide é a pessoa da lista, não o cargo; e depois do C2 e do S5, com a reserva desligada,
  os demais usuários não "seguem no OpenRouter": leem que o assistente atende só o titular. Para o dono a frase da tela
  continua verdadeira hoje (ele é o único administrador ativo e o único da lista). A lista não aparece em tela nenhuma:
  mudar o assinante é pelo banco.
- **Menor mudança:** ajustar as duas frases e citar a chave no documento. Mostrar ou editar a lista na tela é decisão do
  dono. Não corrigido aqui: o S5 não toca em `src/` nem em `docs/`.

### [NOVO-p1-s5-03] ai-agent: a leitura das configurações que falha vira "tudo no padrão", sem erro

- **Onde:** `supabase/functions/ai-agent/index.ts`, as três leituras
  `const { data: settingsRows } = await admin.from("app_settings").select("key, value");` (turno do WhatsApp, entrega do
  Claude e chat do app): o `error` não é lido, e a leitura que falha deixa `settings` vazio. Visto em 24/11/2026 ao
  construir o S5. No `erp-mcp` a mesma leitura passou a recusar o pedido quando falha (S5: sem a lista não há como saber
  quem é o assinante); o resto do `ai-agent` ficou como estava.
- **Efeito:** com `settings` vazio, o turno do dono vai pelo OpenRouter (a chave do provedor não foi lida), a reserva conta
  como ligada, o perfil de ferramentas e todos os modos atrás de chave valem o padrão do código, e nada avisa. Para o S5
  o lado é o seguro (sem a chave do provedor ninguém vai pela assinatura). Não medido: precisa de uma falha de leitura do
  banco no instante do turno.
- **Menor mudança:** ler o `error` nas três leituras e fechar o turno com o aviso de erro do sistema, registrando a falha.
  Tarefa própria (mexe no começo de todo turno). Não corrigido aqui.

### [NOVO-p1-s6-01] No Claude Max, o S6 decide por uma lista que nasceu como diagnóstico e pode ficar incompleta calada

- **Onde:** `supabase/migrations/20261003235000_assistente_max_painel.sql`, `ai_job_registrar_ferramenta` (o nome da
  ferramenta só entra em `ai_jobs.metadata.ferramentas_usadas` enquanto o metadata couber em 18.000 bytes: "a lista de
  ferramentas é diagnóstico") e `supabase/functions/erp-mcp/index.ts`, `chamar` (o erro dessa RPC só vai para o log). Visto em
  25/11/2026 ao construir o S6 do pacote 1.
- **Efeito:** no Max cada chamada tem contexto novo, e o S6 sabe que o turno leu texto de fora por essa lista. Dois jeitos
  de uma leitura não aparecer nela: (a) o metadata no teto: **tratado no S6** (`texto-de-fora.ts`, acima de 17.000 bytes o
  turno vale como "leu"; em 90 dias o maior metadata teve 2.396 bytes, e o teto só é alcançado com mais de 500 chamadas num
  turno); (b) a RPC falhar depois de a leitura rodar: a leitura não fica registrada, e as escritas seguintes do turno não
  sobem. Latente: precisa de uma falha do banco entre a leitura e o registro. A chamada seguinte relê o job e, se essa
  leitura falhar também, o turno vale como "leu".
- **Menor mudança:** a RPC devolver se o nome entrou na lista, e o `erp-mcp` tratar "não entrou" depois de uma leitura como
  turno marcado (ou tentar de novo). Pede migration, que a especificação do S6 não tem. Não corrigido aqui.

### [NOVO-p1-s6-02] Texto de terceiro chega ao assistente por portas que o S6 não marca

- **Onde:** ferramentas fora de `LEITURAS_DE_TEXTO_DE_FORA` (`supabase/functions/_shared/ai/texto-de-fora.ts`), vistas em
  25/11/2026 ao varrer o catálogo: `list_external_quotes` (devolve o começo do "problema" escrito por quem pediu o orçamento
  de fora); as leituras do extrato (`listar_transacoes_pendentes` e as vizinhas devolvem a descrição e o nome de quem pagou,
  escritos pelo pagador ou pelo banco); o nome do contato sem cadastro, que vem do WhatsApp e aparece em várias leituras
  (`get_situation_overview`, por exemplo). Não conferidas aqui, mas da mesma família: as leituras de nota fiscal de
  fornecedor e de arquivos do Dropbox. E o que a especificação já aponta como limite: o texto lido num turno anterior.
- **Efeito:** o turno que só passou por essas portas e depois grava cadastro, contato, preço ou memória não pede o "sim" do
  S6. O S6 cobre o que a especificação definiu (conversa, e-mail, mensagem de fornecedor) e as leituras que devolvem a frase
  original dessas fontes por RPC, view ou coluna. Não medido por porta; `list_external_quotes` teve 0 chamadas em 90 dias.
- **Menor mudança:** decisão de quem especifica: quais dessas portas contam como "texto de fora". O extrato é usado em muitos
  turnos; incluí-lo faria quase toda escrita de cadastro depois de olhar o extrato pedir o "sim". Não mudado aqui.

### [NOVO-p1-s6-03] Depois de ler texto de fora, ainda rodam direto: produto novo, serviço novo e as escritas do orçamento

- **Onde:** fora de `SOBEM_PARA_SIM` (`texto-de-fora.ts`). À vista do admin e de risco baixo: `create_product`,
  `edit_service_order_item`, `set_service_order_charges`, `apply_service_order_discount`, além das quatro que a especificação
  manda não subir (`add_service_order_item`, `create_quote_from_items`, `record_quote_response`, `create_service_order`).
  Pela ferramenta_extra (já pedem o "sim" pela regra da rede, sem o motivo do S6): `create_service`,
  `create_composed_product`, `convert_external_quote_to_so` (cria cliente e unidade com os dados do pedido de fora),
  `cadastrar_favorecido` e `cadastrar_contraparte_do_extrato`. Visto em 25/11/2026.
- **Efeito:** no turno que leu conversa, e-mail ou mensagem de fornecedor, o preço de uma linha do orçamento, o desconto, a
  taxa e um produto novo com preço entram sem cartão. É o "lê a conversa e monta o orçamento", que a especificação preserva
  de propósito (o orçamento só vai ao cliente com PIN). `create_product` teve 35 chamadas em 12 turnos em 90 dias: subir
  quebraria esse uso. Entrou na lista, além do que a especificação citava, só `update_service` (o preço do serviço do
  catálogo, o par de `update_product`; 0 chamadas em 90 dias).
- **Menor mudança:** é o assunto do pacote de orçamento (regra de texto de fora para o orçamento). Não mudado aqui.

### [NOVO-p1-v1-01] Queda do Claude vista numa rodada só fica aberta até o próximo pedido bom, e com a chave ligada viraria aviso

- **Onde:** `decidirQuedaDoAssistente` (`supabase/functions/_shared/ai/max/queda-do-assistente.ts`), regra da queda do tipo
  `claude` sem problema à vista. Visto em 25/11/2026, ao construir o V1.
- **Efeito:** a pausa de 1 minuto do programa do PC quando o servidor de ferramentas não conecta (`provider_unavailable`) é
  indistinguível, no estado publicado, da pausa de 30 minutos por faturamento. Se a rodada de 5 minutos cair dentro desse
  minuto, a queda abre e só fecha no próximo pedido bom (ou em 24 h). Em sombra isso é só uma linha no histórico. Com
  `vigia_assistente = 'ligado'`, 15 minutos depois o dono receberia "fora do ar" com o assistente funcionando, e gastaria
  um dos dois acordes do dia. É o desenho da especificação (a queda do Claude não fecha só pelo estado, por causa da pausa
  do login que vence sem teste); o "teste de volta", que cobriria o caso, foi cortado pelas críticas. Não medido: não há
  histórico de pausas antes desta tabela.
- **Menor mudança:** medir na semana de sombra: `select causa, count(*) from assistente_quedas where tipo = 'claude' and
  visto_em = desde group by 1` (quedas vistas numa rodada só). Se aparecerem, exigir duas rodadas com o problema à vista
  antes de avisar (o login fica 10 minutos em pausa: é visto em duas). Decidir antes de ligar. Não mudado aqui.

### [NOVO-p1-v1-02] A frase "o PC da oficina está sem sinal" sai também quando o vigia sabe que o PC está ligado

- **Onde:** `FRASE_CURTA_DA_CAUSA.pc_fora` e `causaDaFalha` (`supabase/functions/_shared/ai/max/causa-da-falha.ts`, do C2).
  `EstadoDoMax.pcComSinal` distingue "só o programa do assistente parou" de "o PC inteiro sumiu", e a frase não usa.
- **Efeito:** o histórico novo separa `programa_parado` de `sem_rede`, mas o aviso de queda do V1 e a resposta de falha do
  turno dizem a mesma frase nos dois casos, e ela fala em PC "sem sinal" quando o WhatsApp do mesmo PC está respondendo. A
  especificação do V1 trazia texto próprio com o que fazer ("o religador tenta de hora em hora; se não voltar, reinicie o
  PC" e "confira a internet do PC"); ele não foi usado porque as críticas mandam uma fonte única de frase de causa.
- **Menor mudança:** dois códigos novos no mapa do C2 (programa parado; PC sem rede), escolhidos por `pcComSinal` em
  `causaDaFalha`, e `CODIGO_DA_FRASE` do V1 passa a apontar para eles. Muda texto que o dono lê no turno: pede o OK dele.
  Não mudado aqui.

### [NOVO-p1-v1-03] O sino não conhece os avisos novos do assistente e os mostra com o ícone de lembrete de tarefa

- **Onde:** `TIPO_DO_BANCO` em `src/hooks/use-notifications.ts` e o mapa de ícones de `src/components/NotificationBell.tsx`.
  O V1 grava `app_notifications.type` = `assistente_caiu` e `assistente_voltou` (só com a chave ligada).
- **Efeito:** tipo desconhecido vira "lembrete de tarefa": o aviso aparece e leva para a tela certa
  (`/v2/settings?tab=assistente`), mas com o ícone errado. Nada aparece enquanto a chave estiver em sombra.
- **Menor mudança:** duas linhas no mapa e dois ícones (os do WhatsApp caído e de volta servem de modelo), antes de ligar a
  chave. Fora da lista de arquivos da especificação do V1. Não mudado aqui.

### [NOVO-p1-v1-04] `types.ts` não tem a coluna `allowed_providers` de `ai_gateway_workers`

- **Onde:** `src/integrations/supabase/types.ts`, tabela `ai_gateway_workers`. A coluna existe no banco desde a migration
  `20261011104000` (as críticas do pacote 1 já apontavam).
- **Efeito:** nenhum hoje: o leitor do estado do PC (`lerEstadoDoMax`) pede só `id, last_seen_at, estado`. Quem um dia
  selecionar a coluna reprova a varredura `src/test/postgrest-select-columns.test.ts`.
- **Menor mudança:** regenerar os tipos, ou acrescentar a coluna à mão. O V1 não a seleciona e por isso não mexeu.

### [NOVO-p1-v1-05] Os dois testes antigos de `whatsapp-conexao/index_test.ts` recortam a função até o fim do arquivo no Windows

- **Onde:** `fonte.slice(ini, fonte.indexOf("\n}\n", ini))`, nos testes "a volta do WhatsApp vai ao portão…" e "P4.5: a
  volta acorda o dono…". Com o arquivo em CRLF na pasta (o git converte no checkout), `"\n}\n"` não existe, o `indexOf`
  devolve -1 e o recorte vai até o penúltimo caractere do arquivo.
- **Efeito:** no Windows os dois testes passam olhando o arquivo quase inteiro, e não só o `vigiar`: a ordem que eles
  conferem continua valendo, mas com menos precisão. No CI (Linux, LF) o recorte é o certo. Os testes novos do V1
  normalizam o fim de linha antes de recortar.
- **Menor mudança:** `fonte.replace(/\r\n/g, "\n")` antes do recorte, como nos testes novos. Não mudado aqui (regra 5: teste
  existente não se mexe fora de tarefa própria, além do literal que a especificação mandou ajustar).

### [NOVO-p1-c4-01] O ai-agent responde sempre HTTP 200: segredo interno errado, pedido sem texto e chave do provedor ausente não deixam rota

- **Onde:** `jr` (`supabase/functions/ai-agent/index.ts`: responde sempre 200 e guarda o status de verdade no cabeçalho
  `X-Actual-Status`) e `dispatchToAgent` (`supabase/functions/whatsapp-webhook/index.ts`), que só olha `res.ok`.
- **Efeito:** o C4 grava `rota:despacho_falhou` quando o `ai-agent` não responde ou responde com erro HTTP de verdade (a
  função caiu, passou do tempo, nem subiu). Três saídas do próprio `ai-agent` vêm ANTES do ponto do rastro e chegam ao
  webhook como 200, então continuam mudas: 401 (o `AI_INTERNAL_SECRET` das duas funções não confere), 400 (pedido sem
  texto) e 500 (`OPENROUTER_API_KEY` ausente; este ainda deixa uma linha em `app_error_logs`, os outros dois nem isso).
  Com o segredo divergente, TODA mensagem do dono some sem resposta e sem rota. A especificação do C4 pedia "ai-agent que
  responde 500 grava despacho_falhou": isso vale para o 500 do HTTP, não para o 500 que o `ai-agent` devolve dentro do
  200.
- **Como se vê:** em `docs/consultas/rota-das-mensagens-do-dono.sql`, a mensagem aparece como `SEM ROTA`.
- **Menor mudança:** no `dispatchToAgent`, ler `X-Actual-Status` e gravar `rota:despacho_falhou` também para 400, 401 e
  5xx. O 5xx que nasce dentro do turno já ganha `rota:erro` no `ai-agent`: decidir se ficam as duas linhas ou se o webhook
  pula esse caso. Não mudado aqui (a especificação e as críticas fixam "`!res.ok` ou exceção").

### [NOVO-p1-c4-02] A rota "comprovantes" não diz se a conversa dos comprovantes tratou a resposta ou se falhou

- **Onde:** `rotearTextoDoDono` (`supabase/functions/_shared/comprovantes/webhook.ts`): devolve o mesmo destino quando o
  `responder` tratou a mensagem (200), quando falhou e avisou o dono (5xx) e quando nem respondeu (rede ou tempo: nada é
  feito, de propósito).
- **Efeito:** o C4 grava `rota:comprovantes` com o destino (`comprovante`, `comando`, `dica`, `ambiguo`…) nos três casos.
  A mensagem deixa de ser "sem rota", mas a linha não separa "foi tratada" de "o responder não respondeu", que é o caso
  mudo de verdade (o "1" do menu que some).
- **Menor mudança:** `rotearTextoDoDono` devolver também o desfecho do `responder` (tratada, falhou, sem resposta) e o
  webhook pôr isso no detalhe. Muda o contrato de uma função com testes próprios, fora da lista de arquivos do C4. Não
  mudado aqui.

### [NOVO-p1-c4-03] A foto que o fluxo de comprovantes devolve ao assistente vai sem o id da mensagem

- **Onde:** `encaminharAoAssistente` (`supabase/functions/_shared/comprovantes/fluxo.ts`): o pedido ao `ai-agent` leva
  `phone_normalized`, `app_user_id` e `text`, sem `message_id`. O `acompanhar-conversas` também chama sem o id (esse não é
  mensagem do dono: é turno aberto pelo sistema).
- **Efeito:** a rota desses turnos é gravada com `mensagem_id` nulo. A foto fica com a linha `rota:comprovantes` (detalhe
  `midia`) do webhook; se o fluxo a devolver ao assistente depois de ler, o turno que respondeu não se liga a ela, e a
  consulta mostra só "comprovantes:midia" para aquela mensagem.
- **Menor mudança:** mandar o `message_id` no corpo de `encaminharAoAssistente` (o fluxo tem o id da mensagem). Fora da
  lista de arquivos do C4. Não mudado aqui.

### [NOVO-p1-c4-04] A entrega do Claude que não acha usuário, sessão ou telefone marca o pedido como entregue e não manda nada

- **Onde:** `handleEntregaDoMax` (`supabase/functions/ai-agent/index.ts`): `ai_job_marcar_entregue` roda ANTES da
  conferência `if (!appUser || !sessionId || !phoneNormalized) return jr({ error: … }, 422)`.
- **Efeito:** se o usuário foi desativado (ou perdeu o WhatsApp do assistente) entre o pedido e a resposta, ou se o pedido
  veio sem telefone, o pedido fica marcado como entregue, nada é enviado e nada é avisado; a segunda chamada devolve
  "já entregue". O C4 registra a rota "depois de cada envio", então aqui não há linha `rota:entrega`: na consulta, a
  mensagem mostra `modelo_max` com a entrega vazia, sem a causa.
- **Menor mudança:** gravar `rota:entrega` com um detalhe próprio (`sem_destino`) nessa saída, ou conferir usuário, sessão
  e telefone antes de marcar o pedido como entregue. Não mudado aqui (a especificação pede a rota só depois de envio).

### [NOVO-p1-c4-05] Os testes do whatsapp-webhook sobem um servidor na porta 8000: duas rodadas ao mesmo tempo derrubam uma

- **Onde:** `index_test.ts`, `parceiro_test.ts` e `retorno_test.ts` de `supabase/functions/whatsapp-webhook/` importam
  `./index.ts`, que chama `servirComCors` (`Deno.serve`, porta 8000) ao ser carregado.
- **Efeito:** com duas rodadas de `deno test` ao mesmo tempo na máquina (duas sessões em worktrees diferentes, ou a suíte
  e um arquivo avulso), a segunda falha com `Uncaught error … AddrInUse (os error 10048)` e "0 tests" naquele arquivo.
  Reproduzido em 25/11/2026 rodando a pasta duas vezes em paralelo: `41 passed | 2 failed`. Rodando sozinha, a pasta
  passa (6 de 6 vezes). É falha falsa: quem confere uma frente enquanto outra sessão testa pode ler isso como defeito.
- **Menor mudança:** o arquivo só servir quando for o módulo principal (`if (import.meta.main)`), ou os testes
  importarem o `handler` de um módulo que não sobe servidor. Mexe em como toda função sobe e nos testes de três
  arquivos: tarefa própria (regra 5). Não mudado aqui.

### [NOVO-p1-c2-05] O texto de venda do painel chama o OpenRouter mesmo com a reserva desligada e mostra o erro cru

- **Onde:** `supabase/functions/ai-agent/index.ts`, bloco `// ---------- MODO SALES COPY` (`if (isSalesCopy)`). Usado por
  `SendViaWhatsAppDialog`, `ProspectingPage`, `ActiveProspectingPage` e `AIConsultantDashboard` (`is_sales_copy: true`).
  Achado da revisão da leva B (25/11/2026, gravidade baixa); conferido no código. Já era assim antes do pacote 1.
- **Efeito:** esse caminho chama `callClaude` (OpenRouter) sem olhar `reservaLigada` nem a assinatura, e no erro devolve à
  tela `e?.message`. Com a reserva desligada e o provedor sem saldo, quem pede um texto no diálogo de enviar pelo WhatsApp
  lê "OpenRouter 402 (créditos insuficientes na conta): …" com o corpo cru do provedor. Fica fora do que o C2 promete
  ("reserva desligada não chama mais o OpenRouter") e fere a decisão do dono de 24/11/2026 (não ser lembrado de crédito).
- **Menor mudança:** no `catch`, `erroParaODono(e?.message)` no lugar de `e?.message` (uma linha e um teste). Se a reserva
  desligada deve valer também aqui (devolver o aviso sem chamar `callClaude`, ou mandar o pedido pelo Claude da
  assinatura), é decisão do dono. Não mudado aqui.

### [NOVO-p1-c2-06] A foto que o fluxo de comprovantes devolve ao assistente some quando o Claude não atende

- **Onde:** `encaminharAoAssistente` (`supabase/functions/_shared/comprovantes/fluxo.ts`): manda o pedido ao `ai-agent` e
  só anota o status HTTP (`encaminhado`), que é sempre 200. Visto na revisão da leva B (25/11/2026), junto com o conserto
  do turno do vigia das conversas.
- **Efeito:** com o Claude da assinatura fora e a reserva desligada, o `ai-agent` responde a esse turno com
  "⚠️ Não consegui responder: … mande de novo" (`entregue: "aviso"`). O dono mandou a foto antes, o aviso chega depois de
  o fluxo ler a foto, e nada diz que é dela. O fluxo dá o encaminhamento por feito e não tenta de novo: a foto não vira
  comprovante nem é respondida pelo assistente. Com a reserva ligada e falhando, o mesmo com o erro comum (já era assim).
  Diferente do turno do vigia, aqui o dono mandou alguma coisa, então o aviso não foi calado. Não medido.
- **Menor mudança:** ler o corpo da resposta em `encaminharAoAssistente`; com `entregue: "aviso"`, deixar a foto para a
  rodada seguinte do vigia do fluxo (de 2 em 2 minutos), ou aceitar o aviso como está e mandar junto o `message_id`
  (NOVO-p1-c4-03), para a rota ligar o aviso à foto. Mexe no fluxo de comprovantes: tarefa própria. Não mudado aqui.

### [NOVO-p1-c2-07] O lembrete do vigia das conversas ainda se perde quando o Claude aceita o pedido e falha depois, ou com a reserva ligada

- **Onde:** `avisar` (`supabase/functions/acompanhar-conversas/index.ts`) e `handleEntregaDoMax` /
  `turnoDoModeloNoWhatsApp` (`supabase/functions/ai-agent/index.ts`). A revisão da leva B (25/11/2026) consertou só o caso
  em que o Claude JÁ estava fora quando o vigia pediu e a reserva está desligada (o assistente se cala, devolve `calado` e
  o vigia tenta de novo). Ficaram dois casos, os dois de antes do pacote 1:
  1. **O Claude aceita o pedido e falha depois** (reserva desligada). O vigia recebeu `claude_max: <pedido>` e já marcou o
     aviso como dado (o lembrete com hora e o de promessa ficam encerrados). Minutos depois `handleEntregaDoMax` manda ao
     dono a causa e o "mande de novo": ele não mandou nada, e o lembrete não volta.
  2. **A reserva ligada e falhando** (o valor de produção em 25/11/2026). O turno do vigia cai no laço da reserva, falha,
     o dono lê a causa do Claude e o erro comum, e a resposta é 200 com `session_id`: o vigia marca o aviso como dado.
- **Efeito:** nesses dois casos o dono recebe um aviso de falha sem saber de qual contato, e o lembrete com hora ou de
  promessa se perde. Não medido (em 25/11/2026 havia 4 acompanhamentos ativos, todos do dono).
- **Menor mudança:** o vigia mandar o id do acompanhamento no pedido; o `ai-agent` guardá-lo no pedido ao Claude e, na
  falha, reabrir o acompanhamento em vez de avisar (caso 1). No caso 2, calar e devolver `calado` só quando o laço falhou
  sem rodar ferramenta nenhuma (tentar de novo um turno que já gravou repetiria a gravação). Muda o que o dono recebe e
  mexe no estado do acompanhamento: tarefa própria, com o OK dele. Não mudado aqui.

### [NOVO-p1-s5-04] Lista de assinantes com lixo ou com um id errado tira o dono da assinatura sem deixar pista

- **Onde:** `listaDosAssinantes` e `assinanteDoMax` (`supabase/functions/_shared/ai/max/claude-max.ts`). Achado da revisão
  da leva B (25/11/2026, gravidade baixa); conferido no código.
- **Efeito:** o que não tem forma de id é descartado calado, e `assinanteDoMax` só avisa no log quando a chave
  `ai_max_assinantes` está AUSENTE. Com a chave presente e errada (um id com um caractere trocado, `{<id>}` com chaves, a
  chave vazia; o cargo financeiro consegue gravá-la, NOVO-p1-s5-01), o próprio dono sai da assinatura. Com a reserva
  ligada (produção em 25/11/2026), todo turno dele vai pelo OpenRouter, que está sem saldo, e ele lê só o erro comum; não
  fica linha nenhuma dizendo que a causa é a lista. Com a reserva desligada ele lê "Este assistente funciona pela
  assinatura Claude do dono e atende só o titular. Fale com o administrador." (ele é o administrador), e fica o registro
  `nao_assinante` com o id de quem pediu.
- **Menor mudança:** quando a chave existe, o canal pede o Claude, o cargo é admin e a pessoa não está na lista, um aviso
  por instância no console e em `app_error_logs` (`action: 'assinante_fora_da_lista'`), só com a contagem de ids válidos e
  de pedaços descartados, nunca os ids. Teste: lista com lixo e admin de fora gera uma linha só. Não mudado aqui.

### [NOVO-p1-s5-05] O pedido do vigia das conversas para quem não é o titular manda a frase do titular e encerra o lembrete

- **Onde:** `turnoDoModeloNoWhatsApp` (`supabase/functions/ai-agent/index.ts`), guarda `naoAssinanteSemReserva`, e `avisar`
  (`supabase/functions/acompanhar-conversas/index.ts`). Visto na revisão da leva B (25/11/2026).
- **Efeito:** o vigia das conversas abre o turno em nome de quem pediu o acompanhamento (`criado_por`). Se essa pessoa
  não é o titular da assinatura e a reserva está desligada, ela recebe "Este assistente funciona pela assinatura Claude
  do dono e atende só o titular. Fale com o administrador." sem ter mandado nada, e o vigia conta o aviso como dado (a
  resposta é `entregue: "aviso"`, sem `calado`): o lembrete com hora e o de promessa ficam encerrados. Não acontece hoje:
  em 25/11/2026 só o dono tem o assistente no WhatsApp, e os 4 acompanhamentos ativos são dele (conferido por contagem).
  O conserto do turno do vigia (o `calado`) não cobre este ramo de propósito: tentar de novo a cada rodada um turno que
  nunca vai ser atendido não leva a nada.
- **Menor mudança:** decisão de quem especifica: o vigia não abrir turno para quem não é o titular quando a reserva está
  desligada (e encerrar o acompanhamento com um motivo próprio), ou entregar o lembrete sem o assistente. Não mudado aqui.

### [NOVO-p1-v1-06] As duas migrations da leva B se registram de jeitos diferentes, e a do V1 não é tudo ou nada

- **Onde:** `supabase/migrations/20270301110000_assistente_quedas.sql` (V1) e
  `supabase/migrations/20270301130000_assinatura_max_por_pessoa.sql` (S5). Achado da revisão da leva B (25/11/2026,
  gravidade baixa, visto pelas duas lentes); conferido nos dois arquivos. Nenhuma das duas foi aplicada.
- **Efeito:** a do V1 registra a própria versão na última linha do arquivo ("NÃO rodar um segundo insert do registro"); a
  do S5 segue a regra 1 do `CLAUDE.md` (roda o arquivo e depois faz o insert do registro à mão). Quem aplica as duas pelo
  hábito da regra 1 roda o insert também no V1 e recebe erro de versão repetida (não estraga nada, mas confunde o "deu
  certo?"). Quem aplica as duas pelo jeito do V1 esquece o registro do S5 e deixa migration aplicada sem registro, que é o
  incidente que a regra 1 cita. Além disso, o arquivo do V1 não tem `begin;` e `commit;`: se um comando falhar no meio, a
  tabela pode ficar criada sem os revokes, sem a prova e sem o registro, e rodar de novo para no `create table`.
- **Menor mudança:** deixar as duas iguais. A mais segura: tirar do arquivo do V1 o insert do registro, pôr no cabeçalho os
  dois comandos da regra 1 e envolver o arquivo em `begin;` e `commit;`. Enquanto os arquivos ficarem como estão, o roteiro
  de aplicação tem de dizer, arquivo por arquivo: na `20270301110000`, só o `-f`; na `20270301130000`, o `-f` e depois o
  insert do registro; no fim, conferir as duas versões em `supabase_migrations.schema_migrations`. Não mudado aqui: mexer
  numa migration pronta para o OK do dono é tarefa própria.

### [NOVO-p1-v1-07] O "ensaio" que a migration do V1 promete antes de aplicar não existe

- **Onde:** cabeçalho de `supabase/migrations/20270301110000_assistente_quedas.sql` ("Prova (depois de aplicar, ou antes,
  como ensaio): supabase/tests/assistente_quedas.sql") e `supabase/tests/assistente_quedas.sql`. Achado da revisão da leva B
  (25/11/2026, gravidade baixa); conferido nos dois arquivos.
- **Efeito:** o teste começa por `update public.assistente_quedas … where ate is null`, sem criar a tabela. Antes de
  aplicar a migration ele para na primeira linha (a tabela não existe) e não devolve resultado nenhum: o ensaio prometido
  não roda. O teste do S5 tem o bloco A0, que no ensaio repete a gravação dentro da transação; este não tem. Depois de
  aplicada a migration o teste funciona, mas segura as quedas abertas até o `rollback`, disputando com a rodada do vigia
  (de 5 em 5 minutos): é rápido, e convém rodar fora dos minutos :00, :05, :10…
- **Menor mudança:** tirar "ou antes, como ensaio" do cabeçalho da migration; ou dar ao teste um A0 como o do S5 (se a
  tabela não existe, criar dentro da transação, que termina em `rollback`). Não mudado aqui.

### [NOVO-p1-s6-04] Testes e um comentário guardam dois telefones e um CPF que existem no cadastro de clientes

- **Onde:** os dois telefones (terminados em 5678 e em 3158, DDD 47) e o CPF (começa por 508) aparecem em:
  `supabase/functions/_shared/ai/tools/acompanhamento_test.ts`, `agendamento_test.ts`, `cadastros_test.ts` e
  `resposta_test.ts` (os telefones; em `cadastros_test.ts` também o CPF), no comentário do topo de
  `supabase/functions/_shared/ai/busca-cadastro.ts` (um telefone e o CPF) e em `tools/clients.ts` (o CPF). Todos esses já
  estão na `main` (o mais antigo desde 05/10/2026). E em `supabase/functions/_shared/ai/tools/riscos-de-ferramenta_test.ts`,
  que NÃO está na `main`: entrou neste ramo pela leva A do pacote 1 (S3; 43 usos dos telefones e 4 do CPF).
- **Efeito:** conferido só por contagem em 25/11/2026 (nenhum dado foi lido): cada telefone bate com 1 cadastro de cliente
  e 1 contato do WhatsApp, e o CPF bate com 2 cadastros de cliente. São dados pessoais de cliente de verdade dentro do
  repositório, em arquivos que dizem usar dado inventado. A revisão da leva B achou um dos telefones no teste novo do S6
  (`agent-texto-de-fora_test.ts`), que foi limpo dos dois (commit "Revisão: o teste do S6 deixa de usar números…"). A
  revisão supôs que os outros arquivos estavam todos na `main`; o `riscos-de-ferramenta_test.ts` não está.
- **Menor mudança:** trocar pelos fictícios do padrão `(47) 90000-00NN` (não batem com cliente, fornecedor, usuário,
  contato nem mensagem; conferido por contagem) e por um CPF de teste, arquivo por arquivo, rodando os testes de cada um.
  Convém fazer `riscos-de-ferramenta_test.ts` ANTES de publicar o ramo, para a publicação não levar 47 cópias novas à
  `main`. Não mudado aqui: são 7 arquivos fora do achado, e as asserções de `riscos-de-ferramenta_test.ts` conferem o
  número formatado em vários pontos (tarefa própria, regra 3).
- **Situação (25/11/2026, na junção deste ramo com a `main`):** a leva A foi publicada em 25/11 (`main` em `38bec295`) e
  `riscos-de-ferramenta_test.ts` já está na `main`. A limpeza passou a ser tarefa própria na `main`, nos sete arquivos.

### [NOVO-p1-s6-05] O S6 ficou mais largo que a especificação: 8 leituras e 10 escritas a mais (decisão do dono a confirmar)

- **Onde:** `LEITURAS_DE_TEXTO_DE_FORA` e `SOBEM_PARA_SIM` (`supabase/functions/_shared/ai/texto-de-fora.ts`). Achado da
  revisão da leva B (25/11/2026, gravidade baixa); conferido no código e medido no banco.
- **Efeito:** a especificação tem 8 leituras e 14 escritas que sobem para o "sim". O código tem 8 leituras a mais
  (`list_unanswered_messages`, `list_unidentified_contacts`, `get_open_loops`, `list_agenda_suggestions`,
  `accept_agenda_suggestions`, `dismiss_agenda_suggestions`, `get_quote_comparison`, `rascunhar_resposta_email`) e 10
  escritas a mais (`create_marina`, `update_marina`, `alterar_favorecido`, `cadastrar_freelancer`,
  `link_contact_to_entity`, `link_whatsapp_lead_to_client`, `criar_cobranca`, `alterar_cobranca`,
  `criar_missao_acompanhamento`, `update_service`). Tudo só sobe o risco (o lado seguro), mas pode pôr cartão de "sim" onde
  hoje não há: uma cobrança criada ou uma missão de acompanhamento pedida no turno do vigia, que já nasce marcado.
  **Medido em 25/11/2026** (90 dias, 472 turnos em `ai_jobs`, só nomes de ferramenta, pelo método de
  `sql/p1-seguranca-2.sql`): das 10 escritas a mais, só `criar_cobranca` foi chamada (4 vezes), nenhuma depois de uma
  leitura de texto de fora e nenhuma em turno do vigia; as outras 9 tiveram 0 chamadas. Em 90 dias o alargamento não teria
  criado nenhum cartão. O turno que roda pelo OpenRouter não deixa essa lista: a medida vale para os turnos do Claude.
- **Menor mudança:** nenhuma no código. Levar as 18 inclusões ao OK nomeado do dono na publicação do S6; se ele recusar,
  voltar à lista da especificação mais as que gravam telefone (a raiz do NOVO-p1-s1-04).

### [NOVO-p1-c4-06] A tela de atividade do assistente não tem teste que a renderize

- **Onde:** `src/pages/AIActivityPage.tsx` (o filtro `.not('event_type', 'like', 'rota:%')` na lista dos últimos 50
  eventos, do C4) e `src/test/atividade-sem-rota.test.ts`. Achado da revisão da leva B (25/11/2026, gravidade baixa).
- **Efeito:** a mudança de tela é provada só por um teste que lê a fonte. Nenhum teste renderiza `AIActivityPage`, e a
  regra da casa "validar tela por render" (`tsc` e o build não pegam erro de render) fica sem prova para ela. O risco é
  pequeno: um método do supabase-js numa consulta que já existia.
- **Menor mudança:** um `AIActivityPage.smoke.test.tsx` no padrão dos outros `*.smoke.test.tsx` de `src/pages`, com o
  cliente do Supabase falso aceitando `.not()`. Não mudado aqui (fora dos achados de gravidade alta e média).

### [NOVO-p1-c4-07] A rota do turno do vigia que o assistente calou sai igual à do aviso que foi ao dono

- **Onde:** `rotaDaResposta` (`supabase/functions/_shared/ai/rota-da-mensagem.ts`): `entregue: "aviso"` vira
  `rota:aviso_falha` com o código da causa. Visto na revisão da leva B (25/11/2026), ao criar a resposta
  `{ entregue: "aviso", causa, calado: true }` do turno aberto pelo vigia das conversas.
- **Efeito:** no rastro, o turno do vigia em que nada foi enviado ao dono aparece como `aviso_falha`, igual ao turno em
  que o aviso saiu. Dá para separar pelo `mensagem_id` nulo (o turno do vigia não vem de mensagem do dono) e pelo registro
  `max_fora_turno_do_vigia` em `app_error_logs`, mas a linha da rota sozinha não diz.
- **Menor mudança:** em `rotaDaResposta`, com `calado === true`, o detalhe `calado:<causa>` (cabe no padrão de rótulo).
  Mexe no arquivo do C4 e nos testes dele: não mudado aqui.

### [NOVO-agenda-p1-01] *falta dia <alvo>* dito no mesmo dia do "terminei" marca como parcial o dia do plano anterior a hoje

- **Onde:** `agenda_falta_dia_dito` (migration `20270223100000`): o dia marcado é `max(a.dia)` com `a.dia < p_hoje`, e só
  depois de olhar se a OS tem dia sem resultado de hoje em diante. Especificação do pacote 1 (agenda), A3 (c), "Limite
  conhecido"; seção 11.
- **Efeito:** com o A3, o "terminei" (ou o "ok") do técnico no último dia vira a pergunta "terminou ou falta dia?" ao dono no
  mesmo dia. Se o dono responder *falta dia* ainda nesse dia, o dia marcado "em parte (estimativa)" é o dia do plano
  **anterior** a hoje (ou a resposta é "não tem dia passado no plano", se hoje era o único). Provado na bancada
  (`supabase/tests/agenda_p1_terminei.sql`, T3b e T3c, fixture-fase3): *falta dia Vanderlei* às 18:00 de qui 05/11 marca
  qua 04/11. E, como a mensagem do técnico continua com `terminou` e o motor encaixou um dia novo, o tique seguinte do mesmo
  dia abre a pergunta do "dia sobrando" (`concluir:<os>:<dia>`: "O Roberto disse que terminou o Vanderlei (OS-00069), mas o
  plano tinha mais 1 dia (seg 09/11). *concluiu Vanderlei* fecha a OS."), uma pergunta a mais logo depois da resposta do
  dono. Na manhã seguinte (o caminho desenhado) as duas coisas não acontecem (T4c).
- **Menor mudança:** em `agenda_falta_dia_dito`, quando a OS tem meio-dia de hoje já com resultado, marcar hoje; e, em
  `_agenda_rotina_conclusao`, não reabrir a mensagem cuja pergunta `terminou:<os>` de hoje já foi respondida.
- **Situação (25/11/2026, revisão do lote 1, NÃO publicado):** a segunda parte (a pergunta do "dia sobrando") está
  **corrigida** no commit `9f75afba`: `_agenda_rotina_conclusao` não relê, no resto do dia, a mensagem que já virou a pergunta
  `terminou:<os>` deste técnico (T3d). Ela, além de contradizer o dono, nascia sem `expira_em` e, aberta, impedia
  `_agenda_terminou_candidatas` de abrir a pergunta geral depois do dia novo. A primeira parte (o dia marcado é o anterior,
  T3c) continua em `agenda_falta_dia_dito`, fora do A3: não corrigida.

### [NOVO-agenda-p1-02] Perguntas críticas não chegam ao dono: o bloco das 17:30 mostra 1 ou 2 perguntas com 7 a 13 abertas

- **Onde:** o bloco das 17:30 (`agenda_bloco_do_fechamento` e a ordem de `agenda_perguntas_em_ordem`), com
  `agenda_config.bloco_max_chars` e `bloco_decisoes_max`. Especificação do pacote 1 (agenda), seção 11.
- **Efeito (números da especificação, lidos no banco em 24/11/2026 por ela; não reconferidos nesta sessão, que não acessa o
  banco):** a pergunta `atraso_longo` da OS-00131 (criada 24/11 09:00) teve 0 mostras; de 16 a 24/11 o bloco mostrou 1 a 2
  perguntas por noite com 7 a 13 abertas. A causa (o corte por `bloco_max_chars` antes de `bloco_decisoes_max`) é hipótese
  da especificação. O A5 do pacote 1 (as sobras do fechamento na manhã seguinte) mexe em parte disso.
- **Menor mudança:** medir o tamanho do bloco de cada noite contra `bloco_max_chars` antes de mexer; se a causa se
  confirmar, a pergunta crítica entra primeiro e o resto vai "e mais N". Não corrigido aqui.

### [NOVO-agenda-p1-03] O "ok" ao "como foi hoje?" no último dia vale "terminou" e conclui a OS em nome da equipe

- **Onde:** `agenda_resposta_da_equipe` (o "ok" puro grava `terminou = coalesce(leitura.terminou, true)`) e
  `_agenda_rotina_conclusao` (no último dia do plano, com `modo_proposta` ligado, `os_registrar_marco(…, 'conclusao',
  'equipe', …)`). Especificação do pacote 1 (agenda), A3 e seção 11.
- **Efeito:** um "ok" do técnico ao "como foi hoje?" no último dia do plano concluía a OS sem ninguém dizer que terminou: o
  saldo "na entrega" passa a vencer e o aviso de "pronto" ao cliente fica preparado. O "terminei" dito também concluía.
- **Situação (25/11/2026, ramo `session/assistente-agenda`, NÃO publicado):** coberto pelo A3 (migrations `20270301120000`
  e `20270301120200`, commits `b1adfa51` e `a7a909ae`): com `agenda_config.equipe_terminei_conclui = false` (o padrão) nada conclui pela palavra do técnico;
  nasce a pergunta concluir `terminou:<os>` ao dono, com o texto do "ok" ("O Alex respondeu *ok* ao "como foi hoje?" no
  último dia da OS-00131 (Fernando). …") ou do "terminei" ("O Alex disse em qua 02/12 que terminou a OS-00131 (Fernando).
  …"). **Cobertura parcial da pergunta (a OS nunca conclui):** no fim do mesmo passo, `_agenda_terminou_rodar` fecha toda
  pergunta `terminou:%` cuja OS tenha meio-dia de hoje em diante sem resultado, ou que não esteja em andamento. A pergunta
  do técnico só sobrevive quando nenhum meio-dia de hoje da OS ficou sem resultado (só o técnico na OS respondendo às 17h, ou
  o *dia feito* do dono antes). No padrão da casa (o meio-dia do dono à tarde sem resultado) e na resposta às 12h ela é
  fechada no mesmo passo, sem ser mostrada, e o "uma por dia" impede recriá-la no mesmo dia. Quando o resto do dia ganha
  resultado (o *dia feito* do dono, ou a tarde "cumprido via sistema" no tique das 17:30), nasce a pergunta geral "A OS-X
  terminou ou falta dia?", sem o que o técnico disse, e a manhã das 07:30 a mostra. No "terminei" seco (sem turno, a OS
  ainda agendada) ela é fechada e nenhuma pergunta "terminou ou falta dia?" nasce depois; só fica a pergunta crítica da
  diária ("O Roberto respondeu "terminei" ao "como foi hoje?" … e eu não entendi se foi o dia todo."). A chave
  `terminou:<os>:equipe` não escapa (o filtro é `like 'terminou:%'`) e *falta dia* não a fecharia (fecha a chave exata).
  Provas: `supabase/tests/agenda_p1_terminei.sql`, S1 a S6.
- **Decisão de desenho pendente (revisão de 25/11/2026; achado médio, ABERTO, não mexido por regra do lote):** duas saídas.
  (1) Em `_agenda_terminou_rodar`, não fechar por "a OS voltou a ter dia no plano" a pergunta com `payee_id` (a do técnico)
  enquanto os únicos meios-dias sem resultado forem os do dia dela (`a.dia > q.dia` para ela) e, para o "terminei" seco,
  aceitar a OS `scheduled` ali, em `_agenda_terminou_candidatas`, `_agenda_terminou_da_manha` e `agenda_falta_dia_dito`
  (quatro funções fora do A3). (2) Menor, só em `_agenda_rotina_conclusao`: criar a pergunta do técnico só quando ela
  sobreviveria (as mesmas condições de `_agenda_terminou_rodar`: a OS em andamento e nenhum meio-dia publicado ou fixado de
  hoje em diante sem resultado) e, sem isso, não gastar o "uma por dia", para um tique seguinte do mesmo dia criá-la quando o
  dia tiver resultado (antes da geral, porque o laço roda antes de `_agenda_terminou_rodar`). A (2) cobre o padrão da casa e
  a resposta das 12h, mas não o "terminei" seco, e copia as condições de outra função. Quando entrar, S3 a S5 passam a exigir
  a pergunta aberta.
- **Corrigido no mesmo lote (commit `9f75afba`):** virar `equipe_terminei_conclui` para true no meio do dia concluía, no tique
  seguinte, a OS cuja pergunta já tinha sido feita ao dono (a mensagem ficava sem `acao_id` e era relida). Agora a mensagem já
  perguntada não é relida (T5b).

### [NOVO-agenda-p1-04] `agenda_config` não está em `src/integrations/supabase/types.ts`: a especificação pedia só as 4 colunas novas

- **Onde:** `src/integrations/supabase/types.ts` (nenhuma ocorrência de `agenda_config`; estão `agenda_detector_exclusions`,
  `agenda_suggestions` e `agenda_tasks`). Especificação do pacote 1 (agenda), seções 7, 8 e 9.
- **Efeito:** a especificação manda acrescentar as 4 colunas de `20270301120000` em `agenda_config` (Row, Insert e Update),
  mas a tabela não está declarada ali: as leituras de `src` usam cliente sem tipo (`type Cliente = any` em
  `use-agenda-producao.ts`). Acrescentar só as 4 colunas seria inventar a tabela pela metade, e a varredura dos `.select()`
  (`src/test/postgrest-select-columns.test.ts`), que só confere tabelas presentes em `types.ts`, passaria a conferir as
  colunas que já são lidas de `agenda_config` (hipótese: não provada rodando). Nenhum código de `src` lê as colunas novas. O lote 1 deixou `types.ts` como estava; vitest e `tsc -b` passam assim.
- **Menor mudança:** nenhuma neste lote. Quando `types.ts` for regenerado do banco, `agenda_config` entra inteira, com as 4.

### [NOVO-agenda-p1-05] O texto da pergunta do A3 nem sempre diz o que o técnico disse, e o nome do cliente sai de outra fonte

- **Onde:** `_agenda_rotina_conclusao`, o ramo `-- P1 AGENDA:` (migration `20270301120200`).
- **Efeito (lido no código do leitor e da resposta; sem teste próprio):** (a) o texto "respondeu *ok*" vale para toda leitura
  de tipo `ok`, que inclui "beleza", "tudo certo", "foi tudo como o previsto" (`_agenda_ler_resposta_da_equipe`): o dono lê
  *ok*, não a palavra. (b) Com `modo_tarefas` ligado e `tarefas_resposta_vale_dia`, o "fiz tudo" das etapas grava
  `terminou = true` com tipo `nao_entendi`/`turnos` (`agenda_resposta_da_equipe`, bloco 7c), e o texto vira "disse em <dia>
  que terminou a OS", mais do que ele disse (ele falou das etapas do dia). (c) O nome do cliente vem de `clients.name`; a
  pergunta geral e a manhã com mais de uma OS usam `display_name` primeiro, então o mesmo cliente pode aparecer com nomes
  diferentes. Sem cliente na OS, sai "OS-00131 (OS-00131)".
- **Menor mudança:** citar o trecho da resposta (`left(m.resposta_texto, 60)`) no lugar de *ok* e de "disse que terminou", e
  usar o nome curto de `_agenda_terminou_candidatas` (`display_name` primeiro). Mexe no texto que o dono lê: pede o OK dele.
  Não corrigido aqui.

### [NOVO-agenda-p1-06] "Deixa em espera até 31/01" virou lembrete, e o orçamento continuou com os dias marcados

- **Onde:** o turno do assistente de 26/11/2026 às 09:23 (canal WhatsApp, `rota:modelo_max`). O dono mandou a frase do
  A1a do pacote 1 ("O ORÇ-00095 não está combinado. Deixa em espera até 31/01."). O modelo chamou `schedule_self_reminder`
  (lembrete em 31/01/2027 08:00) e não chamou `os_planejar` com `congelar_ate`. A ferramenta certa existe
  (`supabase/functions/_shared/ai/tools/agenda-producao.ts`, `congelar_ate`: "Em espera até (como o dono disse)") e a
  descrição dela cita "espera".
- **Efeito:** não nasceu releitura nem *grava*. Às 09:27 o ORÇ-00095 seguia com 4 meios-dias publicados (09/12 tarde e
  10/12 manhã, dono e técnico) e com o "compre até 26/11" do material. O dono só percebeu porque o *grava* não veio.
- **Menor mudança:** na descrição de `schedule_self_reminder`, dizer que "deixa em espera até <data>" de uma OS ou de um
  orçamento é `os_planejar` com `congelar_ate`, e não lembrete. Ou, no prompt, a regra: "em espera" dito sobre OS/ORÇ vai
  ao plano. Mexe no texto que o modelo lê, então entra num lote com teste de escolha de ferramenta. Não corrigido aqui.
- **Causa provável (26/11/2026):** no rastro, 10 s entre o turno e a chamada, só `schedule_self_reminder` e a mensagem
  "Você deixou em espera: não estava combinado". O modelo leu que a espera JÁ estava feita e pediu só o lembrete da data,
  com o lembrete à vista e o `os_planejar` só pela `ferramenta_extra`. O prompt ainda dizia "congelar_ate só com \"não mexe
  até\"". Seis ensaios limpos com Sonnet (recorte e prompt inteiro, inclusive o texto antigo) escolheram `os_planejar`: o
  erro não reproduz fora do turno real (material em `pacote1/agenda-lote2/p1-06/ensaio-resultado.md`).
- **Situação (26/11/2026, ramo `session/agenda2`, commit `26d3654a`, NÃO publicado):** o texto que o modelo lê diz, em
  três lugares do `prompt.ts` (o "Fato que o dono conta", o item de `congelar_ate` e LEMBRETES), na descrição de
  `schedule_self_reminder` e na de `congelar_ate`, que "deixa em espera até <data>", "em espera até" e "não mexe até" de uma
  OS ou de um orçamento é `os_planejar` com `congelar_ate`, nunca lembrete. "Segura até" ficou de fora ("segura o motorhome
  até dia 13" pode ser `sai_em`). `prompt-ferramentas_test.ts` cobra as frases. Prova: publicar `ai-agent` + `erp-mcp` e o
  dono mandar de novo a frase; o assistente tem de devolver a releitura do plano pedindo *grava*.

### [NOVO-agenda-p1-07] Com o silêncio que mantém o dia, a cota de 1 acorde por dia corta o "não vou" do técnico

- **Onde:** `agenda_rotina_rodar`, a cota `acordes_dia_max` (1), contada pelas ações de hoje com `contada_via = 'acorde'`.
- **Efeito:** com `equipe_silencio_acao = 'manter'`, o aviso das 9h ("Mantive o dia dele…") gasta a cota. Se o técnico
  disser "não vou" às 10h, a agenda é refeita, mas o acorde que conta isso ao dono não sai no dia. No outro sentido, um
  acorde antes das 9h cortaria o "Mantive o dia dele". Em produção, nas 3 semanas até 26/11/2026, saiu no máximo 1 acorde
  por dia, e nos dias de silêncio o do silêncio foi o único: raro, mas o dono decidiu "manter e avisá-lo".
- **Situação (26/11/2026, ramo `session/agenda2`, migration `20270301120310`, NÃO aplicada):** o acorde da ação
  `silencio_manteve` fica fora da cota nos dois sentidos (não gasta e não é cortado). Continua valendo "só com a vigia
  ligada e a ação executada". Provas S5c, S5d, S11 e S11b de `agenda_p1_silencio.sql`.
- **Fica aberto:** `agenda_vigiar` e a rodada do cliente fazem a mesma conta de `contada_via = 'acorde'` e ainda contam o
  acorde do silêncio. Com 'manter', um acorde da vigia depois do aviso das 9h continua cortado no dia, igual a hoje com
  'tirar'. Menor mudança: a mesma exclusão nas duas contas. Não corrigido aqui.

### [NOVO-agenda-p1-08] O "ok" puro ao "como foi hoje?" num dia que não é o último vira "disse que terminou…"

- **Onde:** `agenda_resposta_da_equipe` grava `terminou = true` por padrão no "ok" puro, e `_agenda_rotina_conclusao`, no
  ramo "o plano tinha mais dias", abre a pergunta "O Roberto disse que terminou o Vanderlei (OS-00069), mas o plano tinha
  mais 2 dias (…). *concluiu Vanderlei* fecha a OS."
- **Efeito:** o dono lê que o técnico disse ter terminado, quando ele só respondeu "ok". Latente: até 26/11/2026 nenhum
  "como foi" tinha sido respondido em produção. Com o silêncio que mantém o dia, o "como foi" passa a sair ao Alex.
- **Situação (26/11/2026, ramo `session/agenda2`, migration `20270301120310`, NÃO aplicada):** com leitura tipo `ok` (o
  leitor só dá esse tipo sem palavra de terminar; "ok, terminei" e "terminei" viram `turnos` com `terminou = true`) e dia
  do técnico no plano depois de hoje, nenhuma pergunta nasce; a diária e os meios-dias seguem como hoje. No último dia do
  plano com a estimativa ainda sobrando, a pergunta continua e o texto passa a dizer "respondeu *ok*" no lugar de "disse
  que terminou". Provas B1 a B4 de `agenda_p1_silencio.sql`. `agenda_resposta_da_equipe` não foi tocada.

### [NOVO-agenda-p1-09] Com `equipe_silencio_acao = 'tirar'`, o acorde do silêncio sem replano diz "A agenda automática não está ligada"

- **Onde:** `_agenda_rotina_acordes_da_equipe`, o `else` de `v_rep` nulo (já existia antes do pacote 1).
- **Efeito:** quando o técnico não tinha OS no dia ou o replano falhou, o acorde ao dono diz "A agenda automática não está
  ligada: reveja o dia dele." mesmo com `modo_proposta` ligado. A frase é falsa nesses dois casos.
- **Menor mudança:** separar o caso `modo_proposta <> 'ligado'` de "não consegui refazer a agenda". Não corrigido aqui
  (achado do construtor do A2, 26/11/2026).

### [NOVO-agenda-p1-10] `_agenda_sinal_parado` é definer e executável por `authenticated`: um usuário logado sabe 1 bit do `audit_log` de qualquer OS

- **Onde:** `supabase/migrations/20270301120100_agenda_p1_sinal_parado.sql` (A1b). A função lê `audit_log`, que tem RLS
  (o técnico não lê), e precisa de execute para `authenticated` porque `_agenda_classe_da_os` roda nas leituras do painel.
- **Efeito:** com `sinal_cobrar_max_dias` preenchida, qualquer usuário logado, inclusive o técnico, consegue saber de
  qualquer OS se o orçamento "virou aguardando sinal há mais de N dias". Só o booleano; a prontidão vem do chamador. Com a
  chave nula, a função devolve false sem ler `audit_log`.
- **Menor mudança:** aceitar (a crítica de risco aceitou: "devolve só o booleano"). Receber só o uuid e ler `status` e
  `quote_status` de `service_orders` não fecha o bit. Não corrigido aqui.
- **Nota do mesmo construtor:** sem uma virada no `audit_log`, a idade conta do `aprovada_em` da prontidão, que num
  orçamento não assinado é o `created_at`. Um orçamento antigo aprovado por um caminho que não gravou `audit_log` seria
  tratado como parado. É o lado seguro (ele espera o sinal). Em 26/11/2026 o único orçamento em "aguardando sinal" é o
  ORÇ-00095, com a virada registrada em 25/09.

### [NOVO-agenda-p1-11] "Mando? (vence 19h)" no bloco do cliente da manhã convida um "sim" que pode aprovar outro cartão

- **Onde:** o bloco do cliente em `agenda_aprovacoes_da_manha` (no ar desde 19/11/2026).
- **Efeito:** a pergunta "Mando?" convida o dono a responder "sim". Com um cartão do assistente esperando, o "sim" aprova
  o cartão, não o envio ao cliente. É o mesmo furo do ponto 4 da crítica de risco do pacote 1.
- **Menor mudança:** tirar "Mando?": a última linha do bloco já traz *manda cliente*. Não corrigido aqui (é a frente do
  "agrupar para o cliente"; achado do construtor do A5/A4, 26/11/2026).
- **Correção:** 20270301120610 (ramo session/cota-manda, commit `aaa28367`), decisão do dono AS-01 de 01/12/2026: o título
  vira "📨 Mensagem ao cliente esperando o seu *manda*:" (plural "Mensagens …") e a linha "• Rodrigo: Aviso ao Rodrigo sobre
  o dia 25 (vence 14h)", sem o "Mando?"; o rodapé com *manda cliente* / *segura cliente* fica igual. Provas M1–M4 de
  `agenda_p1_cota_manda.sql`. **Aplicada em produção em 01/12/2026 12:35** (ensaio 25/25, depois 22/22, md5 b312f768…;
  material em `D:/IA-HBR/Trabalho/avaliacao-assistente-20261124/pacote1/agenda-lote3/` e registro em `publicacao-agenda-lote3/`).

### [NOVO-agenda-p1-12] Pergunta do gestor com prazo gravado só aparece no bloco das 17:30

- **Onde:** `_agenda_ontem_da_manha` (A5/A4, `20270301120400`) deixa de fora toda pergunta com `veto_ate` preenchido: a
  manhã escreve só o título, sem a data, e mostrar a pergunta antes do prazo arma a opção padrão
  (`_agenda_gestor_vetos`, `mostrada_em < veto_ate`).
- **Efeito:** essas perguntas podem vencer sem que o dono as veja de manhã. O prazo não arma sem ter sido mostrado, então
  é o lado seguro. Em 26/11/2026: 1 das 16 abertas (a crítica de atraso longo), e o bloco das 17:30 nunca corta a crítica.
- **Menor mudança:** depois de a manhã passar pela trava do "1", mostrá-las com a data. Não corrigido aqui.

### [NOVO-agenda-p1-13] O título da pergunta corta a escolha: a crítica aparece só com a primeira frase

- **Onde:** `_agenda_titulo_da_pergunta` fica com a 1ª frase.
- **Efeito:** na manhã do A5, a crítica sai como "Nelson: Não cabe tudo até qui 05/11.", sem o "Qual aceita atrasar?".
  O dono vê o problema, mas não a decisão que se espera dele (a linha leva a palavra *agenda pendências*).
- **Menor mudança:** quando o efeito for "opcao", usar o texto até " 1) ". Não corrigido aqui.

### [NOVO-agenda-p1-14] Sábado: o Secretário manda a manhã, a agenda não conta o sábado como dia útil

- **Onde:** o Secretário trata sábado como dia útil (`tipoDoDia`); a agenda não (`sabado_util` false).
- **Efeito:** com `manha_sobras_max` ligada, a conferência de sexta sai no sábado e de novo na segunda, se o dono não
  responder no sábado. As sobras mostradas no sábado já contam para o teto de `perguntas_vezes_max`.
- **Menor mudança, se o dono quiser:** `_agenda_ontem_da_manha` sai cedo quando `agenda_dia_util(p_hoje)` for falso. Não
  corrigido aqui.

### [NOVO-agenda-p1-15] Na manhã, a crítica obedece o teto de vezes; no bloco das 17:30, não

- **Onde:** `_agenda_ontem_da_manha` aplica `perguntas_vezes_max` também à crítica (como a spec pediu); o bloco das 17:30
  nunca corta a crítica.
- **Efeito:** a crítica mostrada 2 vezes some da manhã e continua no bloco das 17:30. Coerente com a spec, mas é uma
  diferença entre os dois blocos.
- **Menor mudança:** nenhuma por ora; rever junto com o NOVO-agenda-p1-12.

### [NOVO-agenda-p1-16] O erro ao montar a parte "ficou de ontem" da manhã não fica registrado

- **Onde:** `_agenda_ontem_da_manha` devolve a manhã como veio, mais `ontem = {erro, sqlstate}`. A função roda na
  transação só de leitura do PostgREST e não tem onde gravar.
- **Efeito:** se a parte nova falhar, a manhã sai sem ela, calada.
- **Menor mudança:** o Secretário (`ai-daily-briefing`) gravar `ontem.erro` em `app_error_logs`. É TypeScript; fica para
  depois.

### [NOVO-agenda-p1-17] A pergunta `concluir:<os>:<dia>` continua aberta depois de *concluiu* ou *falta dia*, e segura o "terminou ou falta dia?"

- **Onde:** `_agenda_rotina_conclusao`, as perguntas de chave `concluir:<os>:<dia>` (o ramo "o plano tinha mais dias" e o
  das etapas pendentes); já existia antes do pacote 1.
- **Efeito:** a palavra *falta dia <alvo>* ou *concluiu <alvo>* faz o que diz, mas a pergunta fica aberta. A manhã das
  07:30 não a mostra. Aberta, ela segura a pergunta geral "A OS-X terminou ou falta dia?" (`_agenda_terminou_rodar`).
  Provado na bancada pelos casos B4b e B4c de `agenda_p1_silencio.sql` (26/11/2026).
- **Menor mudança:** fechar a pergunta `concluir:<os>:%` quando a OS concluir ou quando o dono disser *falta dia* dela.
  Não corrigido aqui (achado do construtor do A2).

### [NOVO-agenda-p1-18] A pergunta dos dias toma a vaga da ficha de amanhã quando o dia sai do plano depois da confirmação

- **Onde:** `_agenda_equipe_previstas_hoje`, a conta que `agenda_equipe_semana` soma à fila do dia antes de mandar a pergunta
  dos dias. A ficha de amanhã deixava de contar sempre que a confirmação de hoje tinha saído, supondo que o "como foi" das
  17:00 a levaria. O "como foi" só nasce para quem ainda tem plano hoje.
- **Efeito:** na qui 26/11/2026 a confirmação das 07:45 saiu, o silêncio das 9h tirou o dia, a pergunta dos dias das 16:45
  ocupou a 2ª vaga (1 na fila + 0 previstas < 2) e a ficha de sex 27/11 nasceu recusada por teto às 19:30: sem aviso ao
  dono, sem nova tentativa e sem a via em PDF. Com `equipe_silencio_acao = 'manter'` o caso típico some (o "como foi" leva
  a ficha), mas o furo continuava sempre que o dia sai do plano depois da confirmação (o técnico diz "não vou", o dono tira
  o dia).
- **Situação (27/11/2026, ramo `session/ficha-1745`, migration `20270301120500`, NÃO aplicada no momento do commit):** a
  ficha só deixa de contar à parte quando o "como foi" de hoje ainda vai nascer: a confirmação de hoje saiu (não recusada),
  a pessoa ainda tem plano vivo hoje e o "como foi" de hoje não foi registrado. Nos outros casos conta +1 e a pergunta dos
  dias espera outro tique ou outro dia. A conta não lê a chave do silêncio nem a hora da ficha; o teto e as duas travas não
  mudam. Provas de `agenda_p1_vaga_da_ficha.sql`, na bancada: V1 (o caso de 26/11 com a ficha às 19:30 e às 17:45: a
  pergunta é adiada e a ficha sai como a 2ª do dia) e V1c (o controle: com o corpo de antes o defeito se repete); V2, V3,
  V4, V4b e V4c (iguais ao corpo de antes, byte a byte); V5 e V5c ("não vou" e o dono tira o dia, com 'manter'); V6 (o
  "como foi" registrado sem a ficha: a conta dá 1, antes 0); V7 (a pergunta adiada sai no sábado às 16:45); V8 (nenhum dia
  passa de 2 mensagens). Acrescentados na revisão de 27/11/2026, cada um com o controle do corpo de antes: V5 e V5c também
  com a ficha às 17:45; V5d (a sexta, com a ficha de segunda); V5e (a véspera de feriado, qui 19/11 → seg 23/11); V5f (os
  modos de produção de 27/11: o cadastro ligado, o previsto e o convite em sombra); V8b (o teto em 3 e em 1).
- **Situação da parte 2, o aviso ao dono (27/11/2026, ramo `session/ficha-1745`, migration `20270301120510`, NÃO aplicada:
  espera a decisão do dono sobre a cota do aviso de exceção, NOVO-agenda-p1-19):** `_agenda_rotina_ficha` recriada do corpo
  em vigor (o da `20270126100000`, igual ao de produção: md5 sem CR `6c309431…`) com 2 blocos "-- P1 AGENDA: (FICHA NÃO SAIU,
  27/11/2026)", só de acréscimo. No fim do passo, com a equipe ligada de verdade, a ficha do próximo dia útil — ou o "como foi"
  que a levava — recusada por motivo que não é o veto nem o modo, de quem ainda tem plano nesse dia, não recebeu a ficha por
  outra mensagem e ainda não tem ação de ficha segurada do dia, vira UMA ação no molde da ficha segurada (tipo equipe, origem
  vigia, `depois.motivo = ficha_segurada`, `depois.por = recusa_<motivo>`), com o `acao_id` gravado na mensagem recusada:
  "Não mandei a ficha de sex 04/12 a Alex (OS-00000 Cliente): em qui 03/12 Alex já tinha as 2 mensagens do dia. Fale com
  Alex." (ou "Alex não tem telefone no cadastro"; "ela não saiu dentro do horário de mandar"; "o envio foi recusado"). O
  bloco inteiro fica dentro de begin … exception: a falha do aviso vai para `app_error_logs` (`rotina:ficha:aviso`) e não
  desfaz o passo. Nada vai ao técnico, a ficha não é reenviada e quem lê a ação (`_agenda_aviso_mudancas`, `_agenda_e_excecao`)
  não muda. Os removedores de bloco do B0c (`agenda_ficha_paga_b.sql`) e do Y14 (`agenda_fase77a_correcao2.sql`) passaram a
  tirar também os "-- P1 AGENDA:", sem trocar md5 esperado. Provas de `agenda_p1_ficha_nao_saiu.sql`, na bancada, cada cena
  com o corpo novo e com o de antes: P0 (a forma; sem os blocos o corpo é o de antes); N1 (o aviso por teto, com 'manter' e
  'tirar' e com a ficha às 19:30 e às 17:45: 1 ação, o texto exato, o `acao_id`, o aviso do gestor a traz como exceção, o
  tique seguinte não cria a 2ª) e N1c (o controle: com o corpo de antes, nenhuma ação); N2 (o "como foi" que levava a ficha
  recusado por telefone ou por teto; o limite em 1 e em 3; outro motivo); N3 (a fila velha: a ficha derrubada por janela às
  20:00 ganha a ação no mesmo tique); N4 (a rota do dia sem pergunta dos dias, aberta na parte 1: uma quarta, com o plano de
  amanhã nascendo depois do "como foi"); N5 (não avisa: veto com e sem ação, modo, equipe em teste, plano cancelado, outra
  mensagem levou a ficha, a pessoa já tem a ação); N6 (com o insert da ação forçado a falhar, a ficha de outra pessoa
  enfileirada no mesmo tique fica de pé, o passo devolve o de antes, a rotina não conta erro e nasce 1 registro em
  `app_error_logs`; tirada a falha, o tique seguinte grava o aviso); N8 (as mensagens à equipe, a fila do WhatsApp e os avisos
  ao dono iguais aos do corpo de antes nas 27 cenas).
  **Quando o dono recebe** (N7, com o aviso do gestor como em produção em 27/11: o lote ligado, 1 exceção por dia, a janela
  09:30–19:30, a pausa do fechamento 17:25–18:00): a ação nasce no tique da hora da ficha. Com a ficha às 17:45 e a cota de
  exceção do dia livre, o aviso sai no tique das 18:00 ("Agenda — o que eu mudei sozinho:", a linha e o rodapé; provado até
  a fila do WhatsApp do dono); com a ficha às 19:30 a janela já fechou e ele sai às 09:30 do dia seguinte. Com a cota gasta
  pelo "Mantive o dia dele" das 9h, o aviso NÃO sai (motivo `cota`), nem às 18:00 nem às 09:30 do dia seguinte se o técnico
  ficar calado de novo, e a ação só é contada no bloco do fechamento das 17:30 do próprio dia do serviço.
- **Fica aberto:**
  - rotas que a conta não fecha, em que a ficha ainda pode nascer recusada por teto: o plano de amanhã que nasce depois das
    16:45 com a pergunta dos dias já enviada como a 2ª; o "mande" do dono entre o "como foi" das 17:00 e a hora da ficha;
    tiques perdidos entre as 17:00 e a hora da ficha; o convite, o previsto e a mudança quando saírem de teste (o convite
    confere só a fila); o teto em 3;
  - mais uma rota aberta, fora dessa lista (revisão de 27/11/2026): o plano de amanhã que nasce depois do "como foi" das
    17:00 (o "puxar", que em produção roda às 17:30, ou uma mudança do dono), mesmo sem nenhuma pergunta dos dias enviada
    no dia. A 2ª mensagem do dia já é o "como foi", que foi sem a ficha, e a ficha nasce recusada por teto, calada. Vale
    em qualquer dia da semana, é igual com o corpo de antes (a conta não alcança) e a chave de saúde
    `ficha_recusada_por_teto_com_dias` não vê (fica em 0). Provado na bancada ('manter', calado, plano de sex 06/11
    criado às 17:20): "17:00 como_foi enfileirada; 19:30 ficha recusada/teto", e "17:45 ficha recusada/teto" com a ficha
    às 17:45. O aviso ao dono e a chave de saúde do segundo passo precisam cobrir a ficha recusada por teto em dia sem
    pergunta dos dias;
  - com a ficha de amanhã vetada (segurada), a conta guarda a vaga de uma ficha que não vai sair: a pergunta dos dias passa
    das 16:45 para o tique da hora da ficha (19:30; 17:45 depois da troca da hora), quando a linha recusada por veto nasce
    e a vaga abre. Nada se perde e o dia fica em 2 mensagens; muda só a hora. Provado na bancada ('tirar', calado): novo
    "19:30 dias enfileirada; 19:30 ficha recusada/veto", antes "16:45 dias enfileirada; 19:30 ficha recusada/veto". Sem
    caso no teste commitado (é efeito colateral, não regra a travar);
  - tiques perdidos da hora da ficha até as 20:00: a conta segura a pergunta dos dias até a ficha ser registrada; se o
    primeiro tique depois disso é o das 20:00, a pergunta nasce recusada por janela e não é mais tentada na semana. A causa
    é de antes e fica em `agenda_equipe_semana` (`20261101100200`): `v_hora_ok := v_local::time >= cf.equipe_hora_dias` não
    tem limite de cima, e o `continue when exists (… m.tipo = 'dias' and m.dia = v_seg …)` não olha o estado, então a linha
    recusada barra as outras tentativas. Só em dia em que a confirmação saiu e o dia saiu do plano. Provado na bancada
    ('tirar', calado, ficha às 19:30, tiques de 17:15 a 19:45 perdidos): novo "20:00 dias recusada/janela; 20:00 ficha
    recusada/janela"; antes "16:45 dias enfileirada; 20:00 ficha recusada/janela". Por leitura, não executado: com a ficha
    às 19:30 bastam os tiques de 19:30 e 19:45 falharem (com 17:45, os de 17:45 a 19:45), e a mesma fragilidade vale para
    o sábado em que a pergunta adiada sairia. Menor mudança, para outra etapa (recria `agenda_equipe_semana`): no passo 4,
    só perguntar com `v_local::time < cf.equipe_janela_fim`, para a pergunta adiada continuar adiada depois das 20:00. Não
    corrigido aqui;
  - o teste novo: quatro versões erradas da regra só caem na conferência do texto (P0d), não por cenário: o plano de hoje
    contando a reserva; a confirmação sem o filtro do modo; a confirmação `sem_resposta` não valendo como enviada; o "como
    foi" recusado não valendo como registrado (a metade do caso do V6 em que a conta mudaria a decisão: o V6 prova o
    número, 1 contra 0, com a fila já em 2). Quem mexer na regra e no P0d juntos não tem cenário que acuse;
  - as cenas de bancada citadas acima não estão no repositório: os SQL e a saída ficam em
    `D:/IA-HBR/Trabalho/rotina-do-time/publicar-vaga/bancada/revisao/`;
  - a recusa continua calada: o aviso ao dono quando a ficha de amanhã não sai é o segundo passo, em outra migration
    (`_agenda_rotina_ficha`), e depende do NOVO-agenda-p1-19 para chegar no mesmo dia;
  - a chave de saúde `ficha_recusada_por_teto_com_dias` não tem janela de tempo: continua em 1 pela linha de 26/11 (lido em
    produção em 27/11/2026 03:52) e mantém `agenda_saude.ok` falso. O conserto evita novas, não apaga a antiga;
  - a pergunta dos dias cede a vez mais vezes: nas semanas em que o técnico trabalha quinta e sexta ela sai no sábado às
    16:45 (já é assim com 'manter'; aconteceu em 14/11/2026), e numa semana com 2 mensagens em todos os dias de quinta a
    terça ela não sai. Decisão do dono, ainda sem resposta;
  - a ficha de sex 27/11 não é recuperada (a linha recusada não reabre);
  - da parte 2 (o aviso), em 27/11/2026:
    - o aviso só chega na véspera com a cota de exceção do dia livre: em dia de silêncio do técnico ele depende da decisão
      do NOVO-agenda-p1-19;
    - no bloco do fechamento a frase inteira ("Mudou: Não mandei a ficha…") só aparece quando o bloco cabe sem resumir;
      resumido, a ação é contada dentro de "Mudou: mudei 1 coisa (*o que mudou*)." (na cena do N7 o bloco coube no nível 2: o
      dono leria o resumo);
    - o "como foi" das 17:00 que levava a ficha e nasceu recusado só vira aviso na hora da ficha (45 min depois com a ficha
      às 17:45; com 19:30, já fora da janela do aviso). Avisar às 17:00 pediria recriar `_agenda_rotina_como_foi` ou
      `_agenda_equipe_enfileirar`. Não há nenhum "como foi" com a ficha recusado na história de produção;
    - sem nenhum tique da rotina entre a hora da ficha e a meia-noite, o aviso daquele dia não nasce (o passo olha o
      próximo dia útil). Por leitura, sem cenário;
    - a ficha recusada continua sem nova tentativa: o aviso serve para o dono falar com a pessoa;
    - pessoa na rotina sem telefone vira um aviso por dia útil com plano, na mesma cota (em 27/11: 1 pessoa na rotina, com
      telefone);
    - o bloco tem um só begin … exception: uma falha no meio desfaz os avisos daquele tique (todos), tentados de novo no
      tique seguinte. O caso com duas pessoas recusadas e a falha de só uma não tem cenário;
    - não provado: nada rodou em produção (só SELECT); o caminho pela edge function (task-automations, o worker da fila e o
      fechamento das 17:30) foi simulado em SQL, com as mesmas funções do banco; "sem OS para citar, o parêntese some" é
      prova da expressão (toda alocação tem OS). As saídas ficam em
      `D:/IA-HBR/Trabalho/rotina-do-time/publicar-aviso/bancada/`.

### [NOVO-agenda-p1-19] O "Mantive o dia dele" das 9h gasta a única vaga do aviso de exceção do dono

- **Onde:** `_agenda_lote_cota` (`20261109100300_agenda_fase7f_lote.sql`): `acordes_dia_max` menos todos os acordes
  contados no dia (`agenda_acoes.contada_via = 'acorde'`) e os avisos de exceção já enviados. Não exclui o acorde da ação
  `silencio_manteve`: a exclusão do NOVO-agenda-p1-07 ficou só na cota de `agenda_rotina_rodar`.
- **Efeito:** com `equipe_silencio_acao = 'manter'` (produção desde 27/11/2026) e o técnico calado, o acorde das 9h zera a
  cota (`acordes_dia_max` = 1) e qualquer outra exceção do dia fica presa (`agenda_aviso_pecas` devolve o motivo `cota`):
  só sai no bloco do fechamento seguinte. Lido em produção em 27/11/2026 03:52 e 04:43 (só SELECT): `_agenda_lote_cota`
  = 0 em 24/11 e 26/11 (1 acorde do silêncio contado às 09:00 em cada) e em 18/11 (ali a vaga foi gasta por 1 aviso de
  exceção já enviado, o da ficha segurada; nenhum acorde contado), e 1 em 25/11; ainda não havia nenhuma ação
  `silencio_manteve`.
  As 3 confirmações enviadas até hoje (18/11, 24/11 e 26/11) ficaram sem resposta: por ora, o dia de silêncio é o dia
  comum. Não provado por execução: saiu da leitura do corpo e dessas contagens.
- **Menor mudança:** em `_agenda_lote_cota`, a mesma exclusão do p1-07 (`a.depois ->> 'motivo' is distinct from
  'silencio_manteve'`; com "is distinct from" os acordes antigos, sem motivo, continuam contando). Nesses dias o dono
  passaria a poder receber 2 mensagens urgentes (a das 9h e a exceção). Não corrigido aqui: é decisão do dono e é da frente
  da agenda. Sem isso, o aviso do segundo passo do NOVO-agenda-p1-18 ("Não mandei a ficha…") só chegaria no dia seguinte,
  depois de o serviço começar.
- **Situação (27/11/2026):** o efeito agora está provado por execução na bancada (caso N7 de
  `agenda_p1_ficha_nao_saiu.sql`, com o lote ligado e `acordes_dia_max` = 1, como em produção): com 'manter' e o técnico
  calado, o acorde das 9h contado leva `_agenda_lote_cota` a 0 e `agenda_aviso_pecas` devolve `cota` para a exceção da ficha
  que não saiu, às 18:00 do dia e de novo às 09:30 do dia seguinte; com o "ok" dele de manhã (nenhum acorde) a mesma exceção
  sai às 18:00. Continua não corrigido: a decisão é do dono e o conserto é da frente da agenda. O aviso do NOVO-agenda-p1-18
  (migration `20270301120510`) está construído e NÃO aplicado, à espera dessa decisão.
- **Alcance completo (01/12/2026, lido em produção só no catálogo: as funções de `public` cujo corpo lê `contada_via`):**
  `agenda_vigiar` e `agenda_cliente_vigiar` também contavam o acorde do silêncio na cota do dia (`a.dia = p_hoje and
  a.contada_via = 'acorde'`, sem excluir `silencio_manteve`): com o técnico calado e o "Mantive o dia dele" contado, o acorde
  da vigia (o replano de uma perda de hoje ou do próximo dia útil) e o da rodada do cliente eram cortados no dia — o "fica
  aberto" do NOVO-agenda-p1-07. Só `agenda_rotina_rodar` (o conserto A da 20270301120310) e
  `_agenda_rotina_acordes_da_equipe` excluíam a ação. As outras que leem `contada_via` não contam a cota de acordes
  (`agenda_aviso_conferir`, `agenda_aviso_enfileirar`, `agenda_fechamento_registrar`, `agenda_saude`,
  `_agenda_acoes_so_desfaz`); `agenda_acorde_registrado` é quem grava a marca. Não era regressão frente ao 'tirar': com
  'tirar', o acorde do silêncio (o do replano) também era contado nos três.
- **Correção:** 20270301120600 (ramo session/cota-manda, commit `aaa28367`), decisão do dono RT-01 de 01/12/2026: nos três
  contadores (`_agenda_lote_cota`, `agenda_vigiar`, `agenda_cliente_vigiar`) a contagem de hoje ganha `and a.depois ->>
  'motivo' is distinct from 'silencio_manteve'`; nada mais muda. Provas A, B e C de `agenda_p1_cota_manda.sql` (cada uma
  contra o corpo de antes) e N7 de `agenda_p1_ficha_nao_saiu.sql` (com o técnico calado, o aviso "Não mandei a ficha…" sai
  às 18:00 do dia). **Aplicada em produção em 01/12/2026 12:35** (ensaio 25/25, depois 22/22; md5 b03ff214…, bb40cbc6…,
  db35119e…; material em `D:/IA-HBR/Trabalho/avaliacao-assistente-20261124/pacote1/agenda-lote3/` e registro em
  `publicacao-agenda-lote3/`).

### [NOVO-agenda-p1-20] O aviso de exceção do gestor gasta a cota de urgentes, mas não a dos acordes da vigia, da rotina e do cliente

- **Onde:** `_agenda_lote_cota` desconta os acordes contados hoje e os avisos de exceção já enviados; `agenda_vigiar`,
  `agenda_rotina_rodar` e `agenda_cliente_vigiar` descontam só as ações com `contada_via = 'acorde'`. A ação levada pelo aviso
  de exceção fica `contada_via = 'aviso'` (N7d de `agenda_p1_ficha_nao_saiu.sql`), e o aviso em si fica em `agenda_dono_avisos`.
- **Efeito:** a cota de 1 urgente por dia (`acordes_dia_max`) só vale num sentido: um acorde antes impede a exceção, mas uma
  exceção já enviada não impede um acorde da vigia, da rotina ou da rodada do cliente no mesmo dia. Nesses dias o dono pode
  receber 2 urgentes sem o silêncio. Não provado por execução: saiu da leitura dos corpos (01/12/2026, construção do lote 3).
  Não conferido: se o portão da voz única do task-automations (`registrarNoPortao`, por onde os acordes da agenda passam)
  segura o 2º urgente do dia; a conta do banco não o segura. Não é regressão do RT-01 (que só tira o acorde do silêncio da
  conta).
- **Menor mudança:** decidir se a exceção conta para os acordes (a §3.1 item 4 da spec da 7f fala em "uma fonte só"); se
  contar, descontar nos três os avisos de exceção de hoje, como `_agenda_lote_cota`. Não corrigido aqui: é decisão do dono.

### [NOVO-ajuda-01] O envio da Evolution não tem prazo: uma Evolution que não responde segura a função até o limite da plataforma

- **Encontrado em:** pedido de ajuda do equipamento (edge `pedido-de-ajuda`, 04/12/2026), lendo o provedor para manter a função bem abaixo de 60 s.
- **Onde:** `supabase/functions/_shared/whatsapp/evolution-provider.ts`, `post()`: o `fetch` não leva `signal` (nem `AbortSignal.timeout`), e o `res.json()` também não tem prazo. Vale para `sendText`, `sendImage`, `sendDocument` e todo o resto que passa por `post()`.
- **Efeito:** com o túnel ou a Evolution pendurados (sem recusar a conexão), quem chama fica esperando até o limite da Edge Function. Na fila (`whatsapp-queue-worker`) isso segura o lote inteiro; num envio síncrono, o chamador só descobre pelo tempo esgotado da plataforma, sem gravar a falha.
- **Na edge `pedido-de-ajuda`:** contornado sem mexer no provedor — cada envio corre com prazo próprio (`comPrazo` em `pedido-de-ajuda/logica.ts`: texto 20 s, imagem 15 s, link 10 s); estourou = falha incerta, grava `falhou` e responde 502.
- **Menor mudança:** `signal: AbortSignal.timeout(<n> s)` no `fetch` de `post()`, com o `AbortError`/`TimeoutError` tratado como falha incerta (`excecaoIncerta` já classifica "timed out"/"aborted" como incerta). Não corrigido aqui: o provedor é de todas as funções que mandam WhatsApp.

### [NOVO-grupo-01] Teste do `list_payables_due` depende da data de hoje e passou a falhar em 18/12/2026

- **Encontrado em:** FASE 1 do grupo da oficina (18/12/2026), rodando a suíte inteira das edge functions.
- **Onde:** `supabase/functions/_shared/pagamentos/semana-cartoes_test.ts:198` ("list_payables_due: as faturas de cartão à parte…"). Falha igual no ramo `session/melhorias-assistente` (a4b16877) e no checkout principal; em 17/12 a mesma suíte passava inteira — o teste usa o relógio de verdade.
- **Causa (lida no código):** a ferramenta pede a fila até uma data-limite contada do relógio de verdade (`filaDePagamentos(admin, ate)`), e o banco falso do teste devolve esse `ate`. A partir de 18/12 a janela chega a 25/12, o vencimento da fatura ABERTA de R$ 120 do teste, e `cartaoNaJanela` (fatura com vencimento <= ate) passa a somá-la: 2370,78 × 2250,78 e 894,65 × 774,65. É o comportamento certo da regra; o defeito é o teste não fixar a data.
- **Efeito:** a suíte inteira falha desde 18/12 — inclusive o passo 2 de `scripts/publicar-melhorias-assistente.sh` e de `scripts/publicar-grupo-oficina.sh`, que param nela.
- **Menor mudança:** fixar a data no teste (o banco falso devolver `ate: "2026-11-29"` em vez de `args.p_ate`, ou injetar o "hoje" na ferramenta). Não corrigido aqui: arquivo de contas a pagar, fora do escopo do grupo.

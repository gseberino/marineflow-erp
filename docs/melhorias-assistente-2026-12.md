# Plano de melhorias do assistente — registro (17/12/2026)

Pedido do dono em 17/12/2026, dez itens, em ordem. Regras: toda IA pelo Claude no PC (claude_max / ai_jobs, sem
OpenRouter nem de reserva); Evolution API mantida; publicar quando os testes passarem; parar antes de mexer em dinheiro
já lançado, apagar dados ou ligar algo novo para clientes. A sessão do agente comprador (cotação) é de outra frente:
os arquivos dela não se tocam aqui, e a main é puxada antes de cada deploy de ai-agent/erp-mcp.

Não mexer: o padrão do "me mostra antes", a reserva na nuvem, a cobrança Pix, Victron.

Cada item registra: o que mudou, testes e commit.

---

## Item 1 — Triagem de e-mail pelo Claude do PC

**Situação em 17/12:** já feito e publicado antes deste plano.

- O que mudou: commit `7caf729c` (11/12, "Triagem de e-mail pelo Claude do PC, sem OpenRouter"). O e-mail que o
  cabeçalho não resolve vira pedido em `ai_jobs` (claude-local, json_schema, em nome do assinante, sem reserva); PC
  fora do ar → o pedido vence e o e-mail sai pela regra fixa do golpe. `email-imap` v24 no ar desde 12/12.
- Conferência no banco (17/12): de 03/12 a 11/12 havia 1 a 7 triagens por dia com falha; de 12/12 a 17/12, zero falhas
  em 69 e-mails. Na última semana, 209 pedidos de IA concluídos pelo PC (`claude-local`) e 2 falhados (16/12).
- Testes: os do commit (`_shared/email/triage_test.ts`, `triagem-no-pc_test.ts`, `email-imap/index_test.ts`); a suíte de
  `_shared/ai` passa inteira na main de 17/12 (2272 ok, 0 falhas).
- Commit: `7caf729c` (já na main).

---

## Item 2 — Achar pessoa por nome parecido

- O que mudou: busca nova `_shared/ai/procurar-pessoa.ts` (substitui `conversa-por-nome.ts`). Procura em clientes,
  fornecedores (razão, fantasia e contato), equipe, conversas do WhatsApp da HBR e remetentes de e-mail. Cada pessoa vem
  com tipo, nome, telefone/e-mail e a última conversa (data de Brasília + trecho da última mensagem ou assunto do último
  e-mail). A mesma pessoa em várias fontes aparece uma vez. A régua exata de sempre vem na frente; só sem achado exato
  entra a aproximada (`casamentoAproximado` em `busca-cadastro.ts`: erro de digitação, K/C, Z/S, letra dobrada, parte do
  nome), marcada e nunca usada sozinha. Mais de um achado ou achado aproximado → pergunta com present_options.
  Ligada em `search_clients` (sem cliente achado) e `get_whatsapp_conversation(nome)`. Cargos: conversas para admin,
  financeiro e vendedor; e-mails só admin e financeiro (como `listar_emails`); técnico só cadastro.
  Prompt (DESAMBIGUAÇÃO): nunca sugerir o barco/veículo de outro cliente como se fosse da pessoa citada (caso Carlson).
- Testes: +25 em `procurar-pessoa_test.ts` (Carlson, "Carlsom"/"Karlson", Darlan/"Mafra"/"Darlam", homônimos,
  fornecedor pelo contato, e-mail, junção por telefone, transmissão/parceiro, cargos, fonte que falha). Suíte integrada
  (`_shared/ai` + `erp-mcp` + `ai-agent`): 2382 ok, 0 falhas; `deno check` ok.
- Commit: `cddfe788` (branch `session/busca-pessoa`, integrado em `session/melhorias-assistente`).

## Item 4 — Pix e dados bancários fora do prompt fixo

- O que mudou: o bloco CONFIGURAÇÕES DA EMPRESA não leva mais chave Pix, banco, agência, conta nem titular. Leitura nova
  `consultar_dados_para_receber` (risco baixo, admin/financeiro/vendedor) lê do `app_settings` na hora. As ferramentas
  que montam cobrança (`send_service_order_link` resumo, `cobrar_juntas`, lembrete do sinal, régua) já liam a chave
  sozinhas: o texto ao cliente continua igual, com a chave.
- Testes: +6 (`dados-para-receber_test.ts`: o prompt não contém os dados em painel/WhatsApp/cargos; a leitura devolve;
  técnico bloqueado; falha de leitura não inventa; cobrar_juntas e lembrete do sinal seguem com a chave).
- Commit: `72dfbb9d`.

## Item 5 — Conferir o total da OS ao mexer em conta a receber

- O que mudou: `tools/total-da-os.ts` compara o total da OS com a soma das contas a receber não canceladas antes e depois
  de `create_receivable`, `update_receivable`, `register_deposit_and_convert`, `approve_quote_full`,
  `cancelar_lancamento` (receber), `ajustar_lancamento_ao_valor_do_banco`, `aplicar_pix_em_contas` e
  `desfazer_aplicacao_de_pix`. Se passou a não bater (ou a diferença mudou), a resposta traz `aviso_do_total` ("a OS-…
  tem total R$ 1.200,00 e as contas a receber somam R$ 800,00 — faltam R$ 400,00") e manda perguntar ao dono. Só confere
  e avisa: nenhuma gravação nova, nenhuma migration. Falha de leitura não derruba a ferramenta.
- Levantamento (só leitura, 17/12): 8 OS com soma diferente do total — OS-00001, 00061, 00069, 00073 (+0,53), 00074,
  00105 (total zerado), 00131 (−0,61), 00133. Nada corrigido. A OS-00132 (Sérgio) hoje bate: 800 pagos + 400 vencido.
- Testes: +11 (`total-da-os_test.ts`: caso Sérgio na ferramenta real, 800+400 sem aviso, OS sem conta/agrupada/cancelada,
  diferença antiga, cancelar a única conta, falha de leitura, recusa sem conferência).
- Commit: `e95e5f88`.

**Publicação dos itens 2, 4 e 5:** testes verdes na árvore de deploy (`c28732d4` = erp-mcp no ar + este branch;
2389 ok, 0 falhas; `deno check` ok). O deploy pelo CLI pediu confirmação e não foi feito daqui: fica pendente da
autorização do dono.

---

## Item 3 — Avisar quando uma rotina falhar 2 vezes seguidas

- O que mudou: migration `20270318100000_vigia_rotinas.sql` (diário `rotinas_execucoes` + `rotina_registrar(nome, ok,
  detalhe)`, só service_role, limpa URL/e-mail/token do erro; `rotinas_vigiadas`; `rotinas_episodios`; `vigia_rotinas()`
  no pg_cron a cada 10 min). Olha o histórico do cron, o diário e a rotina que parou de dar notícia (email-imap 40 min,
  banking-sync 26 h). Abre episódio na 2ª falha seguida e avisa uma vez pelo portão (`aviso_registrar`): acorda se é
  rotina de dinheiro/fila, senão guarda para a mensagem fixa. Rajada de `job startup timeout` em vários jobs = um aviso
  só do agendador, e só se durar 20 min. Volta ao normal fecha o episódio ("voltou" guardado; falha curta e ainda
  guardada some calada). Chave `vigia_rotinas` nasce 'sombra' (só grava episódios). Registram o resultado: email-imap
  (leitura e triagem), banking-sync (rodada do cron), receivable-reminders (lembretes e régua).
  `net._http_response` ficou de fora: não guarda URL nem job.
- Testes: SQL 24/24 num Postgres 17 local (uma falha não avisa; duas avisam uma vez; rajada curta calada, longa um aviso
  do agendador; volta ao normal; reabre em 6 h; reaplicação limpa); deno 9/9 em `_shared/rotinas`, 37/37
  email-imap+banking-sync, 19/19 receivable-reminders; `deno check` ok.
- Commit: `f5b2e288` (branch `session/rotina-falhou`). Migration NÃO aplicada (o CLI pede confirmação humana).

## Item 6 — 59 casos reais antes de publicar o ai-agent

- O que mudou: `_shared/ai/casos-reais/` com 59 casos anonimizados tirados das conversas reais (orçamento, cobrança,
  financeiro, mensagens, agenda, ambiguidade, fora do escopo; incidentes Carlson, Darlan, 800+400, "me mostra antes").
  Camada determinística (roda no `test:edge`): rota da mensagem, ferramentas à vista no perfil admin_enxuto,
  confirmação pela origem, e os incidentes no banco falso. Camada ao vivo opcional (`scripts/casos-reais/ao-vivo.ts`,
  pelo Claude do PC, sem `--vai` só mostra o plano). Portão `scripts/publicar-ai-agent.mjs`: branch em dia com
  origin/main → casos reais → deno test de `_shared/ai` e `ai-agent` → deno check → deploy (sem `--yes`: a pessoa
  confirma) → confere a versão; `--ensaio` faz tudo menos o deploy.
- Testes: 65 ok (59 casos + 6 de apoio); desligando de propósito a confirmação pela origem, ~30 casos falham (pegam a
  regressão). Portão em `--ensaio`: tudo verde. Depois de integrar o item 2, o caso Darlan foi ajustado ao formato novo
  (`pessoas`, achado "parte do nome") — mesmo comportamento esperado.
- Commits: `bfe5b0ae`, `13e27a51` (branch `session/casos-reais`) e o ajuste do caso Darlan neste branch.

## Item 7 — Foto e PDF chegando ao modelo; nova tentativa na transcrição de áudio

- O que mudou: o Claude do PC não recebe imagem pela fila (prompt só texto); o leitor de documentos do PC (local-doc:
  texto de PDF, OCR, XML) serve. Foto/PDF do dono: leitura prévia no PC e o texto entra no turno como
  "📎 CONTEÚDO DO ARQUIVO" (informação, nunca ordem; CPF mascarado; conta como texto de fora); sem leitura,
  "📎 ARQUIVO NÃO LIDO" com o motivo. Foto/PDF de terceiros: `whatsapp-read-media` saiu da OpenRouter para o leitor do
  PC, com rótulo TEXTO DE FORA. Atrás da chave `app_settings.midia_ao_modelo` (ausente = desligada). Áudio: até 3
  tentativas na Groq dentro da chamada (429/5xx/tempo/vazio), depois marcado em `raw_payload.mf_transcricao` com teto de
  5 e desistência em erro permanente; a repescagem não repete o que desistiu; nunca grava duas vezes; o turno recebe
  "🎤 ÁUDIO NÃO TRANSCRITO" quando falha. Prompt: 3 linhas no bloco CANAL: WHATSAPP.
- Medição: 90 dias, 1.259 áudios, nenhum sem transcrição (a repescagem diária dava conta); 30 dias: 156 fotos e 48
  documentos de clientes/fornecedores, 134 fotos sem leitura.
- Falta no gateway do PC (não alterado): para o modelo "ver" foto sem texto, o perfil erp_agent teria de aceitar anexos.
- Testes: +25 em `_shared/ai`; 112 ok nas 5 funções tocadas; `deno check` ok.
- Commit: `efcba785` (branch `session/midia-ao-modelo`).

## Item 9 — Memória: resumo por cliente; correções viram notas para aprovação

- O que mudou: resumo por cliente feito só das notas aprovadas (do cliente e dos barcos dele) pelo Claude do PC (fila,
  json_schema, 6 h, sem reserva), aplicado por quem lê; PC fora → fica o anterior com as notas novas junto; nota
  recusada/apagada derruba o resumo até refazer; linha com telefone/valor/e-mail/CPF/OS sai. Aparece no
  `get_client_360` e no contexto do painel com o cliente aberto (admin/financeiro/vendedor). `remember_about_entity`
  ganhou `origem` (correcao_do_dono, dito_pelo_dono, texto_de_terceiro, observacao) e `o_que_eu_disse`; a correção fica
  em `ai_correction_patterns` e a nota nasce pendente. Aprovar várias de uma vez: `listar_notas_para_aprovar` e
  `revisar_notas` (número estável #N; aprovar pede o "sim"); linha "🧠 N notas…" na manhã. Migration
  `20270318300000_memoria_resumo_por_cliente.sql` (coluna `numero`, tabela `ai_client_summaries`, chave
  `memoria_cliente`='sombra'). Com 'off' o prompt sai igual byte a byte.
- Testes: +25 (`memoria/memoria-do-cliente_test.ts`); ai-daily-briefing 414 ok; `deno check` ok.
- Commit: `fa34b85a` (branch `session/memoria-cliente`). Migration NÃO aplicada (o CLI pede confirmação humana).

**Integração (itens 2–7 e 9 neste branch):** suíte de `_shared`, ai-agent, erp-mcp, ai-daily-briefing, email-imap,
banking-sync, receivable-reminders, whatsapp-read-media, whatsapp-transcribe-audio e whatsapp-repescar-audios:
4947 ok, 0 falhas; `deno check` limpo nas 9 funções.

---

## Item 8 — Ler anexo de nota/orçamento de fornecedor no e-mail e propor custo, para aprovação

- O que mudou: e-mail de fornecedor com anexo vira uma proposta em `propostas_de_custo`, sem gravar nada sozinho. NF-e
  XML para a HBR: leitura na hora, sem IA (o XML vence o DANFE). PDF sem XML: texto extraído no servidor e lido pelo
  Claude do PC (claude-local, sem reserva, prazo 24 h; o anexo vai só como dado); PC fora → espera até o prazo e vira
  `falhou`; rodada caída retomada até 3 vezes. Foto/escaneado/boleto/nota de outro destinatário: registrado com o motivo,
  sem proposta. A proposta casa cada item com o cadastro (código do fornecedor, SKU, apelido, nome), mostra custo de
  hoje, última compra, variação, rateio de frete/impostos e a OS provável; por padrão só entra item casado por
  código/apelido com variação entre −60% e +100%. Ferramentas: `listar_propostas_de_custo` (leitura, texto de fora),
  `aprovar_proposta_de_custo` (cartão com o "sim", nunca autônoma; grava pelo caminho de sempre, `update_product` e, só
  se o dono pedir, `add_service_order_expense`), `recusar_proposta_de_custo`; admin e financeiro. Aviso ao dono só com a
  chave em 'ligado', guardado para a mensagem fixa. Migration `20270318200000_propostas_de_custo_do_email.sql`; chave
  `email_anexo_custo` nasce 'sombra' (monta a proposta, não avisa).
- Observação: nos últimos 60 dias todo anexo de fornecedor foi NF-e XML + DANFE; nenhum orçamento em PDF. Foto de
  orçamento fica como ilegível (o leitor de imagem do PC só aceita comprovantes).
- Testes: `_shared/email` + `email-imap` 206 ok (com checagem de tipos); +7 em `_shared/ai`; `deno check` ok.
- Commit: `9f27bc33` (branch `session/anexo-fornecedor`). Migration NÃO aplicada (o CLI pede confirmação humana).

**Integração de todos os itens (2–9) neste branch:** conflitos só de acréscimo (`tools/index.ts`,
`perfil-operacao_test.ts`, `email-imap/index.ts`), os dois lados mantidos. `deno test supabase/functions` inteiro
(o `test:edge` do CI): 5693 ok, 0 falhas; `deno check` limpo em ai-agent, erp-mcp, ai-daily-briefing, email-imap,
banking-sync, receivable-reminders, whatsapp-read-media, whatsapp-transcribe-audio e whatsapp-repescar-audios.

---

## Item 10 — Prompt dividido por assunto

- O que mudou: o texto do prompt saiu de `prompt.ts` para 17 arquivos em `_shared/ai/prompt/secoes/` (agenda de
  produção, OS e cadastros, financeiro, orçamento, comportamento, envios, agenda, cobrança, freelancers, compras,
  conversas, fiscal, CRM, memória, cartão do retorno, empresa e permissões, WhatsApp), mais `prompt/volatil.ts` e
  `prompt/tipos.ts`. `prompt.ts` (7,7 KB) só monta as 48 seções na mesma ordem e exporta a mesma API. Nenhuma regra mudou:
  as linhas foram copiadas por script. O que vai ao modelo: 116.529 caracteres no bloco estável com tudo desligado
  (120.306 com tudo ligado) — iguais antes e depois.
- Teste de equivalência (`prompt/equivalencia_test.ts` + snapshot), commitado ANTES da divisão e verde contra o prompt
  antigo: 576 combinações do bloco estável e 432 do volátil, saída idêntica byte a byte; mudar texto de propósito pede
  `ATUALIZAR_SNAPSHOT_DO_PROMPT=1` e o snapshot no mesmo commit.
- Não feito, de propósito: mandar ao modelo só as seções do assunto do pedido. Perde o cache do prefixo único e, quando
  o roteador erra, a regra some em silêncio. Fica para depois, medido na bancada de casos reais.
- Testes: `deno test supabase/functions` 5695 ok, 0 falhas; `deno check` ok (inclui os scripts ao-vivo).
- Commits: `a7e84bbd` (teste de equivalência), `e09c2c9d` (divisão), branch `session/prompt-por-assunto`.

---

## Publicação (pendente da confirmação do dono)

O CLI da Supabase pede o "sim" de uma pessoa para mexer em produção (funções e SQL), e a sessão de IA não pode dar esse
"sim". Tudo está pronto em `scripts/publicar-melhorias-assistente.sh` (ensaio de 17/12: saída 0, 5695 ok):
confere a main → testes e type-check → 3 migrations com o registro da versão (20270318100000 vigia_rotinas,
20270318200000 propostas_de_custo_do_email, 20270318300000 memoria_resumo_por_cliente) → funções ai-agent, email-imap,
banking-sync, receivable-reminders, whatsapp-read-media, whatsapp-transcribe-audio, whatsapp-repescar-audios,
ai-daily-briefing → erp-mcp da árvore de deploy (`marineflow-erp--deploy-melhorias` = erp-mcp no ar `c28732d4`, com os PRs
#10/#13/#14, + este branch; 5712 ok). Conferido: as versões no ar dessas funções são versões antigas da própria main,
então publicar daqui não desfaz trabalho de outra sessão.

Chaves novas e como nascem: `vigia_rotinas` = sombra, `email_anexo_custo` = sombra, `memoria_cliente` = sombra,
`midia_ao_modelo` = ausente (desligada). Nada novo sai para cliente.

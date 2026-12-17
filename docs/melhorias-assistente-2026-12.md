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

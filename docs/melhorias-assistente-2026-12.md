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

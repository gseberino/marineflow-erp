# Confirmação pela origem — o PIN sai de tudo (decisão do dono, 08/12/2026)

## A decisão, nas palavras do Gustavo (08/12/2026)

> "Eu quero que você envie sem que eu precise colocar o pin por aqui"
> "Pois se eu estou pedindo, eu já aprovei, entende?"
> "Pode tirar de tudo"
> "Sai de tudo, até por que o pin fica salvo na conversa do whatsapp, entende? O que deve ser verificado é se o envio está sendo feito dos meus dispositivos"
> "Ou do meu número pessoal do WhatsApp"

Ele foi avisado do risco de mensagem plantada (injeção: um texto de terceiro que o assistente lê e que "pede" uma ação) e escolheu tirar o PIN de tudo.

## O que foi implementado

Código: `supabase/functions/_shared/ai/confirmacao-pela-origem.ts` (a regra e o registro), `_shared/ai/agent.ts` (`executarChamadaDeTool`), `ai-agent/index.ts` (quem é o dono no WhatsApp e no app; o "sim" sem PIN), `erp-mcp/index.ts` (Claude Max) e `erp-mcp/conector.ts` + `_shared/ai/conector/conector-claude.ts` (conector da HBR no Claude).

1. **O PIN deixa de ser exigido em todas as ações** quando quem confirma é o dono, do número dele (`resolveWhatsAppConfirmation`): mensagem a cliente, dinheiro, cobrança, pagamento, lançamento, baixa, cancelamento, exclusão — inclusive pendências que nasceram por outros caminhos (secretário, retorno, conector).
2. **Origem = dono → executa direto**, sem cartão, sem "sim", sem PIN, quando o pedido vem:
   - do número pessoal de WhatsApp do dono no assistente (o mesmo `app_users.id` **e** o mesmo telefone de `donoDoWhatsApp`);
   - do conector da HBR no Claude (erp-mcp, cabeçalho `x-erp-conector`, a pessoa é a do secret);
   - do chat do app logado como o dono (o mesmo id de `donoDoWhatsApp`);
   - e do Claude Max (erp-mcp, modo job) quando o job é de um desses.
   As recusas que vêm antes do cartão continuam valendo (`preValidar`, `antesDaPendencia`, a linha "⚠️" do resumo): o que seria recusado continua recusado.
3. **Exceção ("o envio está sendo feito dos meus dispositivos")**: se no mesmo turno, antes da ação, o assistente leu texto escrito por terceiros (a marca `leuTextoDeFora` de `texto-de-fora.ts`: conversa do WhatsApp, e-mail, mensagem/mídia de fornecedor, caixa de entrada etc.; no conector, a janela de 30 min da sessão), ou o turno foi aberto pela automação (o vigia das conversas, 🤖), a ação vira o cartão normal — mas só com "sim" (WhatsApp) ou "confirmo explicitamente"/botão (conector/app). O risco alto desse cartão é gravado como médio, e `risk_reason` guarda "risco alto sem PIN (pedido do dono)".
4. **Quem não é o dono** (técnico, outro cargo, outro número, automação sem dono): nada muda.
5. **Registro**: cada ação executada sem confirmação por esta regra grava uma linha em `ai_operator_audit` — `event_type = 'confirmacao_pela_origem:<ferramenta>'`, `event_category = 'security'`, com quem pediu (app_user, canal, telefone), a ferramenta, os argumentos resumidos sem segredo, quando e se deu certo (`resultado: ok | erro`).

## A chave (religar o PIN sem deploy)

`app_settings.ai_confirmacao_pela_origem`:

- `'ligada'` → a regra nova;
- qualquer outro valor, chave ausente ou leitura que falha → o comportamento antigo, exato (PIN onde havia PIN, "sim" onde havia "sim").

Ligar: `supabase/migrations/20270308140000_confirmacao_pela_origem.sql` (insert da chave = `'ligada'`).

Desligar (religar o PIN):

```sql
update public.app_settings set value = 'desligada' where key = 'ai_confirmacao_pela_origem';
```

Consultar o que rodou sem confirmação:

```sql
select created_at, event_type, payload->'pedido_por' as quem, payload->>'resultado' as resultado
from ai_operator_audit where event_type like 'confirmacao_pela_origem:%' order by created_at desc limit 50;
```

## Limites conhecidos

- A exceção vale para o **turno** (como a marca `leuTextoDeFora`): o texto lido num turno anterior não segura o turno seguinte. É o que a decisão pediu ("no mesmo turno/pedido").
- ~~Os textos de alguns cartões montados fora do executor ainda dizem "*sim <PIN>*"~~ e ~~o prompt ainda descreve "confirmação + PIN"~~: resolvido no seguimento (textos sem PIN, abaixo).
- Os textos que vêm prontos do banco (funções SQL do retorno e do parceiro: o cartão, `retorno_dito`/`retorno_decidir_dito`, a C13 do SQL) ainda dizem "*sim <PIN>*": trocar exige migration. Com a chave ligada, o "sim" sozinho do dono já aprova essas pendências; só o texto ficou. A tela de usuários do app (`AppUserEditDialog`) ainda explica o PIN de aprovação no formato "sim <PIN>" (vale para quem não é o dono).

## Seguimento: os textos sem PIN (08/12/2026)

Só texto, nenhuma decisão mudou (quem aprova, o risco gravado, o que executa, a validação do PIN e as guardas continuam as de cima). Com a chave ligada, o que o dono e o modelo leem não fala de PIN; desligada (ausente, outro valor), cada texto é o de antes, byte a byte.

- Pelo canal (o turno é do dono conferido: `textoSemPinParaODono(settings, pedidoDoDono)`): o rodapé do cartão e da pendência reapresentada/próxima (`notaDeConfirmacao`), a trava do "1" da agenda, o "veio um ajuste junto", a guarda do PIN solto na frase, a C13/P13 e o "PIN não vale junto da letra" das camadas do retorno e do parceiro, o detalhe do *lote* da papelada.
- Pelo executor (`decisaoPelaOrigem !== "antiga"`): o resumo do orçamento livre, o do ORÇ do caso do retorno e o aviso do destino do dinheiro do favorecido; a recusa do nome com caso amarrado.
- Pela chave só (o texto vai ao dono, que aprova do número dele): o prompt (`prompt.ts`), as descrições de ferramenta que o modelo lê (`descricaoParaOModelo`: ai-agent, Claude Max, conector), o cartão do acorde (acompanhar-conversas) e a pergunta dos lembretes (receivable-reminders).
- Pendência que veio da conversa anterior (`pendencia_herdada`): o "sim" sem PIN a reapresenta uma vez antes de executar (proteção contra o "ok" que respondia outra coisa). Ficou como estava.
- As guardas que impedem o PIN digitado de ir ao modelo (PIN solto na frase, "sim <PIN>" sem nada esperando) continuam ligadas: se o dono ainda digitar o PIN por hábito, ele não vai ao modelo.

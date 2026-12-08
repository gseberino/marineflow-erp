-- Confirmação pela origem: o PIN sai de tudo e o pedido do dono, dos canais dele, executa direto (decisão do dono,
-- 08/12/2026, palavras dele: "Eu quero que você envie sem que eu precise colocar o pin por aqui" / "Pois se eu estou
-- pedindo, eu já aprovei, entende?" / "Pode tirar de tudo" / "Sai de tudo, até por que o pin fica salvo na conversa do
-- whatsapp, entende? O que deve ser verificado é se o envio está sendo feito dos meus dispositivos" / "Ou do meu número
-- pessoal do WhatsApp"). Registro: plans/marineflow-confirmacao-pela-origem.md. Código:
-- supabase/functions/_shared/ai/confirmacao-pela-origem.ts.
--
-- GRAVA DADO: uma linha em app_settings, a chave 'ai_confirmacao_pela_origem' = 'ligada'. Nenhuma tabela, função, view,
-- policy ou cron. O registro de cada ação executada sem confirmação vai para ai_operator_audit (event_type
-- 'confirmacao_pela_origem:<ferramenta>', event_category 'security'), que já existe.
--
-- O código lê a chave em cada pedido (app_settings já é lido inteiro por turno): ligar e desligar não pedem deploy.
-- Chave ausente, com outro valor ou leitura que falha = o comportamento ANTIGO, exato (PIN onde havia PIN, "sim" onde
-- havia "sim"). Por isso as funções podem ser publicadas antes desta migration: nada muda até ela rodar.
--
-- Sem "on conflict": se a chave já existir, TEM de dar erro (ela não é regravada calada). Para mudar o valor, update.
--
-- Desligar (religar o PIN), sem deploy:
--   update public.app_settings set value = 'desligada' where key = 'ai_confirmacao_pela_origem';
-- Ligar de novo:
--   update public.app_settings set value = 'ligada' where key = 'ai_confirmacao_pela_origem';
--
-- Aplicar (CLAUDE.md do repositório, regra 1: dois passos, e a versão se registra à mão):
--   npx supabase db query --linked -f supabase/migrations/20270308140000_confirmacao_pela_origem.sql
--   npx supabase db query --linked -e "insert into supabase_migrations.schema_migrations (version, name) values ('20270308140000', 'confirmacao_pela_origem');"

insert into public.app_settings (key, value, description)
values (
  'ai_confirmacao_pela_origem',
  'ligada',
  'Confirmação pela origem (decisão do dono, 08/12/2026): ''ligada'' = sem PIN em nada; o pedido do dono (WhatsApp pessoal, conector da HBR no Claude, app logado como ele) executa direto, e depois de ler texto de terceiro no mesmo turno pede só o sim. Qualquer outro valor = o comportamento antigo (PIN onde havia PIN).'
);

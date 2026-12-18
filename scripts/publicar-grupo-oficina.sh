#!/usr/bin/env bash
# Publica a FASE 1 do grupo da oficina — só ouvir (18/12/2026, docs/grupo-da-oficina-fase-1.md).
#
# Com a lista vazia (como a migration deixa), o tratamento das mensagens fica IGUAL ao de hoje: todo grupo é descartado
# com a mesma resposta; o 1:1 não passa pelo código novo. A única coisa nova que acontece sozinha é anotar o JID e o
# nome de cada grupo que mandar mensagem (sem conteúdo), para o dono escolher qual liberar.
#
# O CLI da Supabase pede o "sim" de uma pessoa para mexer em produção; por isso este script é para o dono rodar:
#   1. confere que este branch contém a origin/main e o ramo da cotação (o whatsapp-webhook no ar veio de lá) e que
#      nada está sem commit;
#   2. roda os testes de todas as edge functions e o type-check das duas funções;
#   3. publica whatsapp-grupo-resumo (antes da migration: o cron dela chama esta função);
#   4. aplica a migration 20270318400000 e registra a versão;
#   5. publica o whatsapp-webhook;
#   6. mostra as versões e as chaves.
# Rode DEPOIS do scripts/publicar-melhorias-assistente.sh (o webhook leva também texto-de-fora.ts e
# midia/conteudo-do-arquivo.ts do item 7 das melhorias, já testados nesta árvore).
#
# Uso (Git Bash), na raiz deste worktree:   bash scripts/publicar-grupo-oficina.sh
#        --ensaio   faz só os passos 1 e 2.
set -euo pipefail
REF=okurngvcodmljjicopdp
RAIZ="$(git rev-parse --show-toplevel)"
ENSAIO=0; [ "${1:-}" = "--ensaio" ] && ENSAIO=1
cd "$RAIZ"

echo "━━ 1. branch em dia com a main e com o ramo da cotação"
git fetch -q origin
git merge-base --is-ancestor origin/main HEAD || { echo "PARE: a main andou. Rode: git merge origin/main (e os testes de novo)."; exit 1; }
git merge-base --is-ancestor origin/session/cotacao-sozinha HEAD || { echo "PARE: o ramo da cotação andou (o webhook no ar vem dele). Rode: git merge origin/session/cotacao-sozinha"; exit 1; }
[ -z "$(git status --porcelain -- supabase scripts | grep -v deno.lock || true)" ] || { echo "PARE: há mudança sem commit em supabase/ ou scripts/."; exit 1; }

echo "━━ 2. testes e type-check"
deno test --allow-all --no-check --node-modules-dir=none supabase/functions
deno check --node-modules-dir=auto supabase/functions/whatsapp-webhook/index.ts supabase/functions/whatsapp-grupo-resumo/index.ts
git checkout -- deno.lock 2>/dev/null || true
[ "$ENSAIO" = 1 ] && { echo "ENSAIO: nada foi publicado."; exit 0; }

echo "━━ 3. whatsapp-grupo-resumo"
npx supabase functions deploy whatsapp-grupo-resumo --project-ref "$REF" --use-api

echo "━━ 4. migration (aplica e registra; versão repetida TEM de dar erro)"
npx supabase db query --remote="$REF" -f supabase/migrations/20270318400000_grupo_da_oficina_so_ouvir.sql
npx supabase db query --remote="$REF" -e "insert into supabase_migrations.schema_migrations (version, name) values ('20270318400000', 'grupo_da_oficina_so_ouvir');"

echo "━━ 5. whatsapp-webhook"
npx supabase functions deploy whatsapp-webhook --project-ref "$REF" --use-api

echo "━━ 6. confira"
npx supabase functions list --project-ref "$REF" | grep -E "whatsapp-webhook|whatsapp-grupo-resumo" || true
npx supabase db query --remote="$REF" -e "select key, value from public.app_settings where key in ('whatsapp_grupos_permitidos','whatsapp_grupos_anotar_desconhecidos','whatsapp_grupo_resumo') order by key;"
echo "Pronto. Lista vazia: nada muda para o 1:1 e todo grupo segue descartado. Os grupos vistos aparecem em whatsapp_grupos_vistos."

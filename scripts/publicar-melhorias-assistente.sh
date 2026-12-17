#!/usr/bin/env bash
# Publica o pacote do plano de melhorias do assistente (17/12/2026, docs/melhorias-assistente-2026-12.md).
#
# POR QUE EXISTE: o CLI da Supabase pede a confirmação de uma pessoa para mexer no projeto de produção; a sessão de IA
# não pode dar esse "sim". Este script junta tudo numa ordem segura, para o dono rodar no terminal dele:
#   1. confere que este branch contém a origin/main (a sessão da cotação publica pela main) e que nada está sem commit;
#   2. roda os testes (casos reais + todas as edge functions) e o type-check;
#   3. aplica as 3 migrations (todas nascem em 'sombra' ou desligadas: nada muda para cliente) e registra cada versão;
#   4. publica as funções deste branch e o erp-mcp da árvore de deploy (o erp-mcp no ar leva os PRs #10/#13/#14);
#   5. mostra as versões no ar.
# Cada passo de produção pergunta no terminal (o CLI pede o "y"). Qualquer erro para o script.
#
# Uso (Git Bash), na raiz deste worktree:   bash scripts/publicar-melhorias-assistente.sh
#        --ensaio   faz só os passos 1 e 2.
set -euo pipefail
REF=okurngvcodmljjicopdp
RAIZ="$(git rev-parse --show-toplevel)"
DEPLOY="$RAIZ/../marineflow-erp--deploy-melhorias"
ENSAIO=0; [ "${1:-}" = "--ensaio" ] && ENSAIO=1
cd "$RAIZ"

echo "━━ 1. branch em dia com a origin/main"
git fetch -q origin
git merge-base --is-ancestor origin/main HEAD || { echo "PARE: a main andou. Rode: git merge origin/main (e os testes de novo)."; exit 1; }
[ -z "$(git status --porcelain -- supabase scripts | grep -v deno.lock || true)" ] || { echo "PARE: há mudança sem commit em supabase/ ou scripts/."; exit 1; }

echo "━━ 2. testes e type-check"
deno test --allow-all --no-check --node-modules-dir=none supabase/functions
deno check --node-modules-dir=auto supabase/functions/{ai-agent,erp-mcp,ai-daily-briefing,email-imap,banking-sync,receivable-reminders,whatsapp-read-media,whatsapp-transcribe-audio,whatsapp-repescar-audios}/index.ts
git checkout -- deno.lock 2>/dev/null || true
[ "$ENSAIO" = 1 ] && { echo "ENSAIO: nada foi publicado."; exit 0; }

echo "━━ 3. migrations (cada uma: aplica e registra a versão; versão repetida TEM de dar erro)"
for m in 20270318100000:vigia_rotinas 20270318200000:propostas_de_custo_do_email 20270318300000:memoria_resumo_por_cliente; do
  v="${m%%:*}"; n="${m#*:}"
  npx supabase db query --remote="$REF" -f "supabase/migrations/${v}_${n}.sql"
  npx supabase db query --remote="$REF" -e "insert into supabase_migrations.schema_migrations (version, name) values ('$v', '$n');"
done

echo "━━ 4. funções"
for f in ai-agent email-imap banking-sync receivable-reminders whatsapp-read-media whatsapp-transcribe-audio whatsapp-repescar-audios ai-daily-briefing; do
  npx supabase functions deploy "$f" --project-ref "$REF" --use-api
done
# erp-mcp: da árvore de deploy (o que está no ar + este branch). Refaça a junção antes, se este branch andou:
#   cd ../marineflow-erp--deploy-melhorias && git merge session/melhorias-assistente
git -C "$DEPLOY" merge-base --is-ancestor session/melhorias-assistente HEAD || { echo "PARE: a árvore de deploy não tem este branch inteiro (git -C $DEPLOY merge session/melhorias-assistente)."; exit 1; }
( cd "$DEPLOY" && npx supabase functions deploy erp-mcp --project-ref "$REF" --use-api )

echo "━━ 5. confira as versões no ar (a data de atualização tem de ser de agora)"
npx supabase functions list --project-ref "$REF"
echo "Pronto. As chaves novas nascem em 'sombra' (vigia_rotinas, email_anexo_custo, memoria_cliente); midia_ao_modelo nasce desligada."

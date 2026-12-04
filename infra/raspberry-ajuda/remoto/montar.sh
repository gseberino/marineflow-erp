#!/bin/bash
# Monta infra/raspberry-ajuda/hbr-remoto.sh (arquivo unico que vai para o Pi)
# a partir de instalador.sh + hbr-remoto.py. Rode depois de mudar qualquer um.
#   bash infra/raspberry-ajuda/remoto/montar.sh          monta
#   bash infra/raspberry-ajuda/remoto/montar.sh --conferir  falha se estiver desatualizado
set -euo pipefail
cd "$(dirname "$0")"
saida=../hbr-remoto.sh
grep -qx 'HBR_REMOTO_AGENTE' hbr-remoto.py && { echo "hbr-remoto.py nao pode ter a linha HBR_REMOTO_AGENTE"; exit 1; }
novo="$(python3 - <<'PY'
import sys
inst = open("instalador.sh", encoding="utf-8").read()
ag = open("hbr-remoto.py", encoding="utf-8").read().rstrip("\n")
assert inst.count("@@AGENTE@@\n") == 1
sys.stdout.write(inst.replace("@@AGENTE@@\n", ag + "\n"))
PY
)"
if [ "${1:-}" = "--conferir" ]; then
  [ "$novo" = "$(cat "$saida")" ] || { echo "hbr-remoto.sh desatualizado: rode remoto/montar.sh"; exit 1; }
  echo "hbr-remoto.sh em dia"; exit 0
fi
printf '%s\n' "$novo" > "$saida"
bash -n "$saida"
echo "montado: $saida ($(sha256sum "$saida" | cut -c1-64))"

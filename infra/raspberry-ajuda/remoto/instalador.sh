#!/bin/bash
# =====================================================================
#  HBR Systems - Conexao remota do Pi com o MarineFlow  (remoto-1)
#
#  O QUE FAZ
#   Instala o agente hbr-remoto (servico do sistema). Ele chama o
#   MarineFlow a cada minuto com a MESMA chave do botao de ajuda
#   (~/hbr/ajuda.conf), manda o estado do Pi a cada 5 min e roda as
#   acoes pedidas pela HBR: ver erros, coletar logs, recarregar o
#   painel, reiniciar, atualizar (instalador do repositorio conferido
#   por sha256) e script avulso com prazo. Nenhuma porta aberta no Pi:
#   e sempre o Pi que chama, entao funciona no 4G.
#
#  PRE-REQUISITO: botao de ajuda (hbr-ajuda.sh) instalado e cadastrado.
#
#  COMO USAR (terminal do Pi Connect):
#    sudo bash hbr-remoto.sh            instala ou atualiza
#    sudo bash hbr-remoto.sh remover    desinstala
#
#  Ver o que ele esta fazendo:  journalctl -u hbr-remoto -f
#  Estado que ele manda:         sudo hbr-remoto --status
# =====================================================================
set -u
ok()    { echo -e "\e[32m[ OK ]\e[0m $*"; }
info()  { echo -e "\e[34m[ .. ]\e[0m $*"; }
aviso() { echo -e "\e[33m[ !! ]\e[0m $*"; }
erro()  { echo -e "\e[31m[ERRO]\e[0m $*"; exit 1; }

URL_PADRAO="https://okurngvcodmljjicopdp.supabase.co/functions/v1/equipamento-remoto"
RAIZ="${HBR_REMOTO_RAIZ:-}"          # so para testes: instala dentro desta pasta
CONF="$RAIZ/etc/hbr-remoto.conf"
AGENTE="$RAIZ/usr/local/sbin/hbr-remoto"
UNIDADE="$RAIZ/etc/systemd/system/hbr-remoto.service"
ESTADO="$RAIZ/var/lib/hbr-remoto"

[ "$(id -u)" -eq 0 ] || [ -n "$RAIZ" ] || erro "Rode com sudo: sudo bash hbr-remoto.sh"
tem_systemd() { [ -z "$RAIZ" ] && command -v systemctl >/dev/null 2>&1; }

if [ "${1:-}" = "remover" ]; then
  if tem_systemd; then systemctl disable --now hbr-remoto 2>/dev/null; fi
  rm -f "$UNIDADE" "$AGENTE" "$CONF"
  rm -rf "$ESTADO"
  tem_systemd && systemctl daemon-reload
  ok "hbr-remoto removido. O botao de ajuda continua como estava."
  exit 0
fi

command -v python3 >/dev/null 2>&1 || erro "python3 nao encontrado."

# Usuario do painel: quem chamou o sudo; senao o uid 1000 (padrao do Raspberry Pi OS).
USUARIO="${SUDO_USER:-}"
if [ -z "$USUARIO" ] || [ "$USUARIO" = "root" ]; then
  USUARIO="$(getent passwd 1000 | cut -d: -f1)"
fi
[ -n "$USUARIO" ] || erro "Nao achei o usuario do painel (uid 1000)."
HOME_U="$(getent passwd "$USUARIO" | cut -d: -f6)"
[ -n "$HOME_U" ] || erro "Nao achei a pasta do usuario $USUARIO."
AJUDA_CONF="$HOME_U/hbr/ajuda.conf"
if [ -f "$AJUDA_CONF" ] && grep -qE '^WEBHOOK_TOKEN="[0-9A-Fa-f]{64}"' "$AJUDA_CONF"; then
  ok "Chave do botao de ajuda encontrada em $AJUDA_CONF"
else
  aviso "Sem WEBHOOK_TOKEN em $AJUDA_CONF: instale o botao de ajuda primeiro. O agente fica esperando a chave."
fi

# Configuracao: guarda o que ja existir (URL, EXIGIR_ASSINATURA) numa reinstalacao.
antigo() { [ -f "$CONF" ] && sed -n "s/^$1=\"\\([^\"]*\\)\".*/\\1/p" "$CONF" | head -n1; }
URL="$(antigo URL)"; URL="${URL:-$URL_PADRAO}"
EXIGIR="$(antigo EXIGIR_ASSINATURA)"; EXIGIR="${EXIGIR:-nao}"
mkdir -p "$(dirname "$CONF")" "$(dirname "$AGENTE")" "$(dirname "$UNIDADE")"
install -d -m 0700 "$ESTADO"
cat > "$CONF.novo" <<EOF
# hbr-remoto - gerado pelo instalador (remoto-1)
URL="$URL"
USUARIO="$USUARIO"
AJUDA_CONF="$AJUDA_CONF"
INTERVALO_MINIMO="3"
# "sim" passa a exigir a assinatura do dono (passkey) em reiniciar, atualizar,
# script e recarregar painel. Ainda nao ha assinatura nesta versao: com "sim"
# essas acoes sao recusadas.
EXIGIR_ASSINATURA="$EXIGIR"
EOF
chmod 0600 "$CONF.novo"; mv -f "$CONF.novo" "$CONF"
ok "Configuracao em $CONF (usuario do painel: $USUARIO)"

# O agente (Python, so biblioteca padrao). Troca atomica: se estiver rodando,
# ele percebe a troca e reinicia sozinho.
cat > "$AGENTE.novo" <<'HBR_REMOTO_AGENTE'
@@AGENTE@@
HBR_REMOTO_AGENTE
python3 -c "import ast,sys; ast.parse(open(sys.argv[1]).read())" "$AGENTE.novo" || erro "Agente corrompido no download."
chmod 0755 "$AGENTE.novo"; mv -f "$AGENTE.novo" "$AGENTE"
ok "Agente em $AGENTE"

cat > "$UNIDADE" <<'EOF'
[Unit]
Description=HBR - conexao remota com o MarineFlow
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/bin/python3 /usr/local/sbin/hbr-remoto
Restart=always
RestartSec=10
Environment=PYTHONUNBUFFERED=1
Nice=5

[Install]
WantedBy=multi-user.target
EOF
ok "Servico em $UNIDADE"

if tem_systemd; then
  systemctl daemon-reload
  systemctl enable hbr-remoto >/dev/null 2>&1
  if [ -n "${HBR_REMOTO_ACAO:-}" ]; then
    # Rodando como acao "atualizar" do proprio agente: nao reinicia o servico aqui
    # (mataria esta instalacao no meio). O agente ve o arquivo novo e reinicia sozinho.
    ok "Atualizado pelo proprio agente: ele reinicia sozinho em seguida."
  else
    systemctl restart hbr-remoto
    ok "Servico hbr-remoto ligado."
    info "Testando o contato com o MarineFlow..."
    R="$(timeout 60 python3 "$AGENTE" --teste-contato 2>&1)"
    case "$R" in
      "HTTP 200"*) ok "MarineFlow respondeu: tudo certo ($R)";;
      "HTTP 401"*) aviso "MarineFlow nao reconheceu a chave deste Pi (cadastre o equipamento). $R";;
      SEM_CHAVE*)  aviso "Sem chave do botao de ajuda ainda.";;
      *)           aviso "Sem resposta agora ($R). O agente continua tentando sozinho.";;
    esac
  fi
fi
echo
ok "Pronto. Acompanhar: journalctl -u hbr-remoto -f"

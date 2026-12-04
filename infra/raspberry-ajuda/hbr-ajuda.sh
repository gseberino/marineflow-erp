#!/bin/bash
# =====================================================================
#  HBR Systems - Botao de ajuda sobre o painel Victron  (v4)
#  Raspberry Pi (labwc/Wayland) + Cerbo GX por cabo
#
#  O QUE MUDA
#   - Sai o toque escondido de 5 s. Entra um botao "?" visivel num canto.
#     Um toque abre o menu: Pedir ajuda a HBR, Conectar Wi-Fi (com teclado
#     na tela), Recarregar painel, Reiniciar sistema e Area tecnica.
#   - O painel abre logo ao ligar, mesmo com o Cerbo desligado (antes ficava
#     esperando o Cerbo, e sem Cerbo nao havia botao nenhum).
#   - O servico passa a atender so a propria tela (127.0.0.1). Antes qualquer
#     pessoa no mesmo Wi-Fi podia abrir http://<pi>:8765/admin.
#
#  COMO USAR (terminal do Pi Connect):
#    sudo bash hbr-ajuda.sh ["Nome do cliente"] [endereco-do-webhook]
#  Os dois argumentos sao opcionais e so valem na 1a instalacao: com o
#  endereco, o envio ja sai configurado para o webhook (MarineFlow).
#  Sem ele, edite ~/hbr/ajuda.conf depois. Reinicie com: sudo reboot
#
#  DESFAZER (volta ao que era antes da 1a instalacao):
#    sudo bash ~/hbr/backup-original/restaurar.sh  e  sudo reboot
# =====================================================================

########################## CONFIGURACAO ##############################
# Usadas so na primeira instalacao (depois vale o que estiver em ~/hbr/ajuda.conf)
CLIENTE="${1:-Cliente HBR}"            # 1o argumento, se houver
WEBHOOK_URL_PADRAO="${2:-}"             # 2o argumento, se houver
CERBO_URL_PADRAO="http://10.10.10.1/"   # usado se nao achar no kiosk.sh atual
BOTAO_POSICAO="top-right"   # top-left, top-right, bottom-left, bottom-right, middle-left, middle-right
######################################################################

set -u
ok()    { echo -e "\e[32m[ OK ]\e[0m $*"; }
info()  { echo -e "\e[34m[ .. ]\e[0m $*"; }
aviso() { echo -e "\e[33m[ !! ]\e[0m $*"; }
erro()  { echo -e "\e[31m[ERRO]\e[0m $*"; exit 1; }

[ "$(id -u)" -eq 0 ] || erro "Rode com sudo (veja as instrucoes no topo do arquivo)."
case "$CLIENTE" in *[\"\$\`\\]*) erro "Nome do cliente com caractere nao aceito (\" \$ \` \\).";; esac
if [ -n "$WEBHOOK_URL_PADRAO" ] && ! printf '%s' "$WEBHOOK_URL_PADRAO" | grep -Eq '^https://[A-Za-z0-9.-]+(/[A-Za-z0-9._/-]*)?$'; then
  erro "Endereco do webhook invalido: use https://... sem espacos nem aspas."
fi
if [ "$(awk '$2=="/"{print $3}' /proc/mounts | tail -1)" = overlay ]; then
  erro "O modo somente leitura esta ligado: nada do que este script gravar ficaria depois do reboot. Desligue com 'sudo raspi-config nonint do_overlayfs 1', reinicie e rode de novo."
fi

USUARIO="${SUDO_USER:-}"
if [ -z "$USUARIO" ] || [ "$USUARIO" = "root" ]; then
  USUARIO=$(getent passwd 1000 | cut -d: -f1)
fi
[ -n "$USUARIO" ] || erro "Usuario nao encontrado."
HOME_U=$(getent passwd "$USUARIO" | cut -d: -f6)
HBR="$HOME_U/hbr"
LABWC="$HOME_U/.config/labwc"
AUTO="$LABWC/autostart"
KIOSK="$HOME_U/kiosk.sh"
DATA=$(date +%Y%m%d-%H%M%S)
mkdir -p "$HBR"
TMPR=$(mktemp -d /root/hbr-instala.XXXXXX) || erro "Nao consegui criar pasta temporaria."
trap 'rm -rf "$TMPR"' EXIT
info "Usuario: $USUARIO ($HOME_U)"

# --- 1. Diagnostico do jeito que esta agora (explica o gesto de 5 s) ---
echo
info "Diagnostico ANTES da instalacao:"
{
  echo "servico.py rodando: $(pgrep -f 'python3 .*hbr/servico\.py' >/dev/null && echo SIM || echo NAO)"
  echo "porta 8765 responde: $(curl -s -o /dev/null --max-time 2 -w '%{http_code}' http://127.0.0.1:8765/)"
  echo "kiosk.sh abre: $(grep -E '^(PAINEL|CERBO)=' "$KIOSK" 2>/dev/null | tr '\n' ' ')"
  echo "navegador do kiosk.sh abre: $(grep -- '--force-device-scale-factor' "$KIOSK" 2>/dev/null | grep -oE '"\$[A-Z_]+"|https?://[^" ]+' | tail -1)"
  echo "botao escondido no painel.html: $(grep -c 'id="b"' "$HBR/painel.html" 2>/dev/null || true) | fetch /manutencao: $(grep -c "fetch('/manutencao')" "$HBR/painel.html" 2>/dev/null || true)"
  echo "autostart:"; sed 's/^/    /' "$AUTO" 2>/dev/null
  echo "outro inicio do painel (systemd): $(systemctl list-unit-files 2>/dev/null | grep -iE 'hbr|kiosk|painel' | grep -v hbr-persistente | awk '{print $1}' | tr '\n' ' ')"
  echo "outro inicio do painel (cron): $(crontab -l -u "$USUARIO" 2>/dev/null | grep -iE 'hbr|kiosk|servico' | tr '\n' ' ')"
  echo "porta 8765 usada por: $(ss -ltnp 2>/dev/null | grep ':8765 ' | grep -oE 'users:\(\("[^"]+"' | cut -d'"' -f2)"
  echo "terminal: $(command -v lxterminal || echo nenhum) | teclado: $(command -v wvkbd-mobintl || command -v squeekboard || echo nenhum)"
} | tee "$HBR/diagnostico-antes-$DATA.txt"
echo

# --- 2. Copia de seguranca ---------------------------------------------
# A primeira copia (backup-original) nunca e sobrescrita: ela desfaz tudo.
# Se o script rodar de novo, a copia nova volta so para a versao anterior.
if [ -d "$HBR/backup-original" ]; then BK="$HBR/backup-$DATA"; else BK="$HBR/backup-original"; fi
mkdir -p "$BK"
: > "$BK/existia.txt"
for f in "$HBR/painel.html" "$HBR/servico.py" "$HBR/manutencao.sh" "$HBR/painel.sh" "$KIOSK" "$AUTO"; do
  [ -f "$f" ] && { cp -p "$f" "$BK/"; echo "$f" >> "$BK/existia.txt"; }
done
cat > "$BK/restaurar.sh" <<EOF
#!/bin/bash
# Volta a configuracao de antes do botao de ajuda (copia de $DATA). Rode com sudo e reinicie.
[ "\$(id -u)" -eq 0 ] || { echo "Rode com sudo."; exit 1; }
if [ "\$(awk '\$2=="/"{print \$3}' /proc/mounts | tail -1)" = overlay ]; then
  echo "Modo somente leitura ligado: desligue (sudo raspi-config nonint do_overlayfs 1), reinicie e rode de novo."; exit 1
fi
for f in "$HBR/painel.html" "$HBR/servico.py" "$HBR/manutencao.sh" "$HBR/painel.sh" "$KIOSK" "$AUTO"; do
  b="$BK/\$(basename "\$f")"
  if grep -qxF "\$f" "$BK/existia.txt"; then cp -p "\$b" "\$f"; else rm -f "\$f"; fi
done
systemctl disable hbr-persistente.service 2>/dev/null; rm -f /etc/systemd/system/hbr-persistente.service
rm -f /etc/sudoers.d/hbr-ajuda /usr/local/sbin/hbr-acao /usr/local/bin/hbr-painel /usr/local/bin/hbr-manutencao
for d in /boot/firmware /boot; do
  if [ -d "\$d/hbr-dados" ]; then mount -o remount,rw "\$d" 2>/dev/null; rm -rf "\$d/hbr-dados"; fi
done
echo "Restaurado. Reinicie com: sudo reboot"
EOF
chmod +x "$BK/restaurar.sh"
ok "Copia de seguranca em $BK"

# --- 3. Pacotes (foto da tela) -----------------------------------------
if apt-get install -y -qq grim curl >/dev/null 2>&1; then ok "grim (foto da tela) instalado"
else aviso "grim nao instalado (sem internet?) - o pedido de ajuda sai sem a foto da tela"; fi

# --- 4. Configuracao do botao (preservada se ja existir) ---------------
CERBO_URL=$(sed -n 's/^CERBO="\(.*\)"$/\1/p' "$KIOSK" 2>/dev/null | head -1)
[ -n "$CERBO_URL" ] || CERBO_URL="$CERBO_URL_PADRAO"
CANAL_PADRAO="nenhum"; [ -n "$WEBHOOK_URL_PADRAO" ] && CANAL_PADRAO="webhook"
if [ -f "$HBR/ajuda.conf" ]; then
  ok "ajuda.conf ja existe - mantido como esta"
  [ -n "$WEBHOOK_URL_PADRAO" ] && aviso "Endereco do webhook ignorado: o ajuda.conf existente foi mantido."
  if ! grep -q '^AJUSTE_TELA=' "$HBR/ajuda.conf"; then
    printf '\n# Encaixe da tela Victron: preencher (estica ate as bordas, sem faixas) | proporcao (faixas pretas) | livre\nAJUSTE_TELA="preencher"\nPROPORCAO_VICTRON="1024x600"   # tamanho nativo da tela Victron (ex.: 1024x600 ou 800x480)\n' >> "$HBR/ajuda.conf"
    ok "ajuda.conf: ajuste da tela Victron acrescentado (preencher)"
  fi
else
  cat > "$HBR/ajuda.conf" <<EOF
# HBR Systems - configuracao do botao de ajuda
# Edite com:  nano ~/hbr/ajuda.conf    (salvar: Ctrl+O, Enter, Ctrl+X)
CLIENTE="$CLIENTE"
CERBO_URL="$CERBO_URL"
BOTAO_POSICAO="$BOTAO_POSICAO"   # top-left, top-right, bottom-left, bottom-right, middle-left, middle-right

# Encaixe da tela Victron: preencher (estica ate as bordas, sem faixas) | proporcao (faixas pretas) | livre
AJUSTE_TELA="preencher"
PROPORCAO_VICTRON="1024x600"   # tamanho nativo da tela Victron (ex.: 1024x600 ou 800x480)

# Codigo (so numeros, 4 a 8) para abrir a area tecnica pela tela.
# Vazio = area tecnica escondida (voce entra pelo Pi Connect).
CODIGO_TECNICO=""

# Para onde vai o pedido de ajuda: nenhum | ntfy | telegram | webhook
CANAL="$CANAL_PADRAO"
ENVIAR_FOTO_TELA="sim"

# ntfy: use um topico longo e dificil de adivinhar (quem souber o nome le as mensagens)
NTFY_SERVIDOR="https://ntfy.sh"
NTFY_TOPICO=""

# Telegram: token do bot (BotFather) e o numero do seu chat
TELEGRAM_TOKEN=""
TELEGRAM_CHAT_ID=""

# webhook: endereco que recebe o formulario (ex.: funcao do MarineFlow) e a chave
WEBHOOK_URL="$WEBHOOK_URL_PADRAO"
WEBHOOK_TOKEN=""
EOF
  ok "ajuda.conf criado (Cerbo: $CERBO_URL)"
fi
chmod 600 "$HBR/ajuda.conf"
# Chave do equipamento para o envio ao MarineFlow: gerada aqui e guardada so no Pi.
# O MarineFlow guarda apenas a impressao digital (SHA-256), que nao e segredo.
if grep -q '^WEBHOOK_TOKEN=""' "$HBR/ajuda.conf"; then
  TOKEN=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
  sed -i "s/^WEBHOOK_TOKEN=\"\"/WEBHOOK_TOKEN=\"$TOKEN\"/" "$HBR/ajuda.conf"
  unset TOKEN
  ok "Chave do equipamento gerada (fica so neste Pi)"
fi
DIGITAL=$(sed -n 's/^WEBHOOK_TOKEN="\([^"]*\)".*/\1/p' "$HBR/ajuda.conf" | tr -d '\n' | sha256sum | cut -c1-64)
mkdir -p "$HBR/fila" "$HBR/enviados"

# --- 5. Arquivos do botao e do servico --------------------------------
cat > "$HBR/servico.py" <<'HBR_FIM_ARQUIVO'
#!/usr/bin/env python3
# HBR Systems - servico local do painel e do botao de ajuda (v4)
# Gerado por hbr-ajuda.sh. Escuta so em 127.0.0.1 (a propria tela).
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

BASE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.join(BASE, "ajuda.conf")
FILA = os.path.join(BASE, "fila")
ENVIADOS = os.path.join(BASE, "enviados")
REJEITADOS = os.path.join(BASE, "rejeitados")
MAX_FILA = 10            # pedidos esperando envio (o mais antigo sai quando passa disso)
INTERVALO_ENVIO = int(os.environ.get("HBR_INTERVALO", "125"))  # o MarineFlow aceita 1 pedido a cada 2 minutos por equipamento
HOST = "127.0.0.1"
PORTA = int(os.environ.get("HBR_PORTA", "8765"))
SUDO_ACAO = ["sudo", "-n", "/usr/local/sbin/hbr-acao"]
TESTE = os.environ.get("HBR_TESTE") == "1"

MOTIVOS = {
    "painel": "Painel sem dados ou com erro",
    "energia": "Bateria ou energia",
    "tela": "Tela travando",
    "internet": "Wi-Fi ou internet",
    "outro": "Outro problema",
}

os.makedirs(FILA, exist_ok=True)
os.makedirs(ENVIADOS, exist_ok=True)
os.makedirs(REJEITADOS, exist_ok=True)
_trava_envio = threading.Lock()
_acorda = threading.Event()
_pedidos = {}
_estado = {"ultima_ajuda": 0.0, "erros_codigo": 0, "bloqueio_ate": 0.0,
           "proximo_envio": 0.0, "falhas": 0, "ultimo_ok": 0.0, "espera_ate": 0.0}


BOTAO = os.path.join(BASE, "botao.json")


def le_botao():
    """Posicao do botao arrastado pelo cliente (fracoes 0..1 da tela), ou None."""
    try:
        with open(BOTAO, encoding="utf-8") as f:
            d = json.load(f)
        x, y = float(d["x"]), float(d["y"])
        if 0 <= x <= 1 and 0 <= y <= 1:
            return {"x": x, "y": y}
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def grava_botao(dados):
    try:
        x, y = float(dados.get("x")), float(dados.get("y"))
    except (TypeError, ValueError):
        return False
    if not (0 <= x <= 1 and 0 <= y <= 1):
        return False
    tmp = BOTAO + ".novo"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"x": round(x, 3), "y": round(y, 3)}, f)
    os.replace(tmp, BOTAO)
    return True


def le_conf():
    c = {}
    padrao = re.compile(r"""^\s*([A-Z_][A-Z0-9_]*)=("([^"]*)"|'([^']*)'|([^\s#]*))""")
    try:
        with open(CONF, encoding="utf-8") as f:
            for linha in f:
                m = padrao.match(linha)
                if m:
                    c[m.group(1)] = next(v for v in (m.group(3), m.group(4), m.group(5)) if v is not None)
    except OSError:
        pass
    return c


def roda(cmd, timeout=15, entrada=None):
    env = dict(os.environ, LC_ALL="C")
    try:
        r = subprocess.run(cmd, input=entrada, capture_output=True, text=True,
                           timeout=timeout, env=env)
        return r.returncode, r.stdout.strip(), r.stderr.strip()
    except Exception as e:  # comando ausente, tempo esgotado etc.
        return 99, "", str(e)


def separa_nmcli(linha):
    partes = re.split(r"(?<!\\):", linha)
    return [p.replace("\\:", ":").replace("\\\\", "\\") for p in partes]


def internet():
    rc, saida, _ = roda(["curl", "-s", "-o", "/dev/null", "--max-time", "4", "-w", "%{http_code}",
                         "http://connectivitycheck.gstatic.com/generate_204"], timeout=8)
    if saida == "204":
        return "sim"
    if saida not in ("", "000"):
        return "portal"  # rede pede login (Wi-Fi de camping, hotel)
    return "nao"


def cerbo_ok(conf=None):
    url = (conf or le_conf()).get("CERBO_URL", "http://10.10.10.1/")
    rc, saida, _ = roda(["curl", "-s", "-o", "/dev/null", "--max-time", "2", "-w", "%{http_code}", url], timeout=5)
    return saida not in ("", "000")


def wifi_atual():
    rc, saida, _ = roda(["nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL", "dev", "wifi"])
    for linha in saida.splitlines():
        p = separa_nmcli(linha)
        if len(p) >= 3 and p[0] == "yes":
            return {"ssid": p[1], "sinal": p[2]}
    return None


def remoto_ok():
    rc, saida, _ = roda(["rpi-connect", "status"], timeout=6)
    return "signed in: yes" in saida.lower()


def status():
    conf = le_conf()
    net = internet()
    return {
        "internet": net,
        "wifi": wifi_atual(),
        "cerbo": cerbo_ok(conf),
        "remoto": net == "sim" and remoto_ok(),
        "fila": len(pendentes()),
    }


def redes_wifi():
    rc, saida, _ = roda(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list",
                         "--rescan", "yes"], timeout=20)
    if rc != 0:
        rc, saida, _ = roda(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list"])
    redes = {}
    for linha in saida.splitlines():
        p = separa_nmcli(linha)
        if len(p) < 4 or not p[1]:
            continue
        seg = p[3].upper()
        if "802.1X" in seg or "WEP" in seg:
            continue  # rede corporativa ou WEP: nao suportado pela tela
        if not seg or seg == "--":
            tipo = "aberta"
        elif "WPA3" in seg and "WPA2" not in seg and "WPA1" not in seg:
            tipo = "sae"
        elif "WPA" in seg:
            tipo = "wpa"
        else:
            continue  # WEP ou corporativa: nao suportado pela tela
        try:
            sinal = int(p[2])
        except ValueError:
            sinal = 0
        atual = redes.get(p[1])
        if not atual or sinal > atual["sinal"]:
            redes[p[1]] = {"ssid": p[1], "sinal": sinal, "seg": tipo, "conectada": p[0] == "*"}
    return sorted(redes.values(), key=lambda r: -r["sinal"])


def conecta_wifi(ssid, senha, seg, oculta):
    if not ssid or len(ssid.encode("utf-8")) > 32:
        return False, "Nome da rede invalido."
    if seg not in ("aberta", "wpa", "sae"):
        return False, "Tipo de rede invalido."
    if seg != "aberta" and not (8 <= len(senha) <= 63):
        return False, "A senha do Wi-Fi tem de 8 a 63 caracteres."
    if "\n" in senha:
        return False, "Senha invalida."
    rc, saida, erro = roda(SUDO_ACAO + ["wifi-conectar", seg, "1" if oculta else "0", ssid],
                           timeout=70, entrada=senha + "\n")
    return rc == 0, (saida or erro or "Nao foi possivel conectar.")


def novo_id():
    # O Pi nao tem relogio com bateria: sem internet a hora pode repetir depois de um
    # reinicio. O sufixo aleatorio impede que um pedido novo apague um guardado.
    return time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3)


def pendentes():
    """Pedidos na fila, do mais novo para o mais antigo."""
    try:
        nomes = [n for n in os.listdir(FILA) if n.endswith(".txt")]
    except OSError:
        return []
    nomes.sort(key=lambda n: os.path.getmtime(os.path.join(FILA, n)) if os.path.exists(os.path.join(FILA, n)) else 0,
               reverse=True)
    return [os.path.join(FILA, n) for n in nomes]


def _move_par(txt, destino, manter):
    base = txt[:-4]
    for ext in (".txt", ".png"):
        if os.path.exists(base + ext):
            shutil.move(base + ext, os.path.join(destino, os.path.basename(base + ext)))
    antigos = sorted(os.listdir(destino))
    for nome in antigos[:-manter]:
        try:
            os.remove(os.path.join(destino, nome))
        except OSError:
            pass


def limita_fila():
    """No maximo MAX_FILA pedidos esperando: o mais antigo sai (vai para rejeitados)."""
    for txt in pendentes()[MAX_FILA:]:
        _move_par(txt, REJEITADOS, 40)


def envia_arquivo(txt):
    """Envia um pedido da fila.
    Retorna (estado, espera): estado e 'enviado', 'sem_canal', 'na_fila' ou 'recusado';
    espera e quantos segundos o servidor pediu para aguardar (0 se nao pediu)."""
    with _trava_envio:
        if not os.path.exists(txt):
            return "enviado", 0
        rc, saida, _ = roda(["bash", os.path.join(BASE, "enviar-ajuda.sh"), txt], timeout=150)
        m = re.search(r"ESPERA=(\d+)", saida or "")
        espera = int(m.group(1)) if m else 0
        if rc == 0:
            _move_par(txt, ENVIADOS, 40)
            return "enviado", 0
        if rc == 3:
            return "sem_canal", 0
        if rc == 4:
            _move_par(txt, REJEITADOS, 40)
            return "recusado", 0
        return "na_fila", espera


def guarda_fila_no_cartao():
    """No modo somente leitura, copia a fila para a particao de boot (sem isso some no reboot)."""
    roda(SUDO_ACAO + ["salvar-fila"], timeout=30)


def _marca(ident, estado):
    _pedidos[ident] = estado
    for velho in list(_pedidos)[:-20]:
        _pedidos.pop(velho, None)


def pede_ajuda(motivo_chave):
    """Tira a foto da tela e responde na hora. Coleta e envio seguem em segundo plano;
    a pagina acompanha por /api/ajuda/estado."""
    agora = time.monotonic()
    if _estado["ultima_ajuda"] and agora - _estado["ultima_ajuda"] < 120:
        return {"estado": "repetido",
                "mensagem": "Seu pedido ja foi feito ha pouco. A HBR vai entrar em contato."}
    _estado["ultima_ajuda"] = agora
    motivo = MOTIVOS.get(motivo_chave, MOTIVOS["outro"])
    conf = le_conf()
    ident = novo_id()
    if conf.get("ENVIAR_FOTO_TELA", "sim") == "sim" and shutil.which("grim"):
        png = os.path.join(FILA, ident + ".png")
        rc, _, _ = roda(["grim", png + ".tmp"], timeout=10)
        if rc == 0 and os.path.exists(png + ".tmp"):
            os.replace(png + ".tmp", png)
        else:
            try:
                os.remove(png + ".tmp")
            except OSError:
                pass
    _marca(ident, "coletando")
    threading.Thread(target=_registra_e_envia, args=(ident, motivo), daemon=True).start()
    return {"estado": "registrado", "id": ident,
            "mensagem": "Pedido registrado. Enviando para a HBR..."}


def _registra_e_envia(ident, motivo):
    txt = os.path.join(FILA, ident + ".txt")
    try:
        rc, texto, erro = roda(["bash", os.path.join(BASE, "coletar.sh"), motivo], timeout=40)
        fd = os.open(txt + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(texto or ("Motivo: %s\n(falha ao coletar dados: %s)\n" % (motivo, erro)))
        os.replace(txt + ".tmp", txt)
        limita_fila()
        _marca(ident, "na_fila")
        guarda_fila_no_cartao()
    except Exception:
        _marca(ident, "erro")
        return
    # Pedido novo: tenta ja (a internet pode ter voltado), mas sem passar do limite do servidor
    ok = _estado["ultimo_ok"]
    _estado["proximo_envio"] = max(_estado["espera_ate"], ok + INTERVALO_ENVIO if ok else 0.0)
    _acorda.set()


def proximo_envio_em():
    return max(_estado["proximo_envio"] - time.monotonic(), 0)


def envio_em_segundo_plano():
    """Um so envio por vez, o pedido mais novo primeiro. Respeita o limite do servidor
    (um pedido a cada 2 minutos) e espera mais quando ele pede ou quando falha."""
    while True:
        _acorda.wait(timeout=max(1.0, min(60.0, proximo_envio_em() or 60.0)))
        _acorda.clear()
        try:
            if proximo_envio_em() > 0:
                continue
            fila = pendentes()
            if not fila:
                continue
            txt = fila[0]
            ident = os.path.basename(txt)[:-4]
            estado, espera = envia_arquivo(txt)
            if estado in _MSG_ESTADO:
                _marca(ident, estado)
            agora = time.monotonic()
            if estado in ("enviado", "recusado"):
                _estado["ultimo_ok"] = agora
                _estado["proximo_envio"] = agora + INTERVALO_ENVIO
                _estado["falhas"] = 0
            elif estado == "sem_canal":
                _estado["proximo_envio"] = agora + 600
            else:  # sem internet, servidor fora ou limite de pedidos
                _estado["falhas"] = min(_estado["falhas"] + 1, 6)
                if espera:
                    _estado["espera_ate"] = agora + min(espera, 3600)
                passo = max(espera, 60 * _estado["falhas"])
                _estado["proximo_envio"] = agora + min(passo, 3600)
            if estado != "sem_canal":
                guarda_fila_no_cartao()
        except Exception:
            pass


_MSG_ESTADO = {
    "coletando": ("registrado", "Pedido registrado. Enviando para a HBR..."),
    "na_fila": ("talvez", "Pedido guardado no equipamento. Ele sai sozinho assim que for possivel (sem internet agora ou aguardando a vez)."),
    "enviado": ("ok", "Pedido enviado. A HBR recebeu os dados do sistema e vai entrar em contato."),
    "recusado": ("nao", "Nao foi possivel entregar o pedido. Avise a HBR por telefone ou WhatsApp."),
    "sem_canal": ("talvez", "Pedido guardado no equipamento. Avise a HBR por telefone ou WhatsApp."),
    "erro": ("nao", "Falha ao registrar o pedido. Avise a HBR por telefone ou WhatsApp."),
}


def estado_pedido(ident):
    estado = _pedidos.get(ident)
    if not estado:
        return {"estado": "desconhecido", "classe": "talvez", "mensagem": _MSG_ESTADO["na_fila"][1]}
    classe, msg = _MSG_ESTADO[estado]
    return {"estado": estado, "classe": classe, "mensagem": msg}


def reinicia_painel():
    roda(["pkill", "-f", "--", "--kiosk"])


def reinicia_pi():
    time.sleep(2)
    roda(SUDO_ACAO + ["reiniciar-pi"])


def area_tecnica(codigo):
    agora = time.monotonic()
    if agora < _estado["bloqueio_ate"]:
        return False, "Muitas tentativas. Aguarde alguns minutos."
    certo = le_conf().get("CODIGO_TECNICO", "")
    if not certo:
        return False, "Area tecnica desativada. Use o acesso remoto da HBR."
    if hmac.compare_digest(codigo.encode(), certo.encode()):
        _estado["erros_codigo"] = 0
        subprocess.Popen(["bash", os.path.join(BASE, "manutencao.sh")], stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, start_new_session=True)
        return True, "Abrindo a area tecnica..."
    _estado["erros_codigo"] += 1
    if _estado["erros_codigo"] >= 5:
        _estado["bloqueio_ate"] = agora + 300
        _estado["erros_codigo"] = 0
    return False, "Codigo incorreto."


class H(BaseHTTPRequestHandler):
    def envia(self, corpo, tipo="application/json; charset=utf-8", codigo=200):
        if isinstance(corpo, (dict, list)):
            corpo = json.dumps(corpo, ensure_ascii=False)
        dados = corpo.encode("utf-8") if isinstance(corpo, str) else corpo
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def host_ok(self):
        return self.headers.get("Host", "") in ("127.0.0.1:%d" % PORTA, "localhost:%d" % PORTA)

    def do_GET(self):
        if not self.host_ok():
            return self.envia({"erro": "host"}, codigo=403)
        caminho = self.path.split("?")[0]
        if caminho in ("/", "/index.html"):
            with open(os.path.join(BASE, "painel.html"), "rb") as f:
                return self.envia(f.read(), "text/html; charset=utf-8")
        if caminho == "/logo.png":
            try:
                with open(os.path.join(BASE, "logo.png"), "rb") as f:
                    return self.envia(f.read(), "image/png")
            except OSError:
                return self.envia({"erro": "sem logo"}, codigo=404)
        if caminho == "/api/config":
            c = le_conf()
            return self.envia({"cerbo_url": c.get("CERBO_URL", "http://10.10.10.1/"),
                               "posicao": c.get("BOTAO_POSICAO", "top-right"),
                               "cliente": c.get("CLIENTE", ""),
                               "tecnico": bool(c.get("CODIGO_TECNICO")),
                               "ajuste": c.get("AJUSTE_TELA", "preencher"),
                               "proporcao": c.get("PROPORCAO_VICTRON", "1024x600"),
                               "botao": le_botao()})
        if caminho == "/api/cerbo":
            return self.envia({"cerbo": cerbo_ok()})
        if caminho == "/api/ajuda/estado":
            q = self.path.split("?", 1)[1] if "?" in self.path else ""
            m = re.search(r"(?:^|&)id=([0-9a-f-]{1,40})(?:&|$)", q)
            return self.envia(estado_pedido(m.group(1) if m else ""))
        if caminho == "/api/status":
            return self.envia(status())
        if caminho == "/api/wifi/redes":
            return self.envia({"redes": redes_wifi(), "atual": wifi_atual()})
        return self.envia({"erro": "nao encontrado"}, codigo=404)

    def do_POST(self):
        # Cabecalho proprio: bloqueia pedidos vindos de outras paginas (inclusive do iframe)
        if not self.host_ok() or self.headers.get("X-HBR") != "1":
            return self.envia({"erro": "negado"}, codigo=403)
        try:
            tamanho = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            tamanho = -1
        if tamanho < 0 or tamanho > 4096:
            return self.envia({"erro": "tamanho"}, codigo=400 if tamanho < 0 else 413)
        try:
            dados = json.loads(self.rfile.read(tamanho) or b"{}")
        except ValueError:
            dados = {}
        if not isinstance(dados, dict):
            dados = {}
        caminho = self.path.split("?")[0]
        if caminho == "/api/ajuda":
            return self.envia(pede_ajuda(str(dados.get("motivo", "outro"))))
        if caminho == "/api/wifi/conectar":
            ok, msg = conecta_wifi(str(dados.get("ssid", "")), str(dados.get("senha", "")),
                                   str(dados.get("seg", "")), bool(dados.get("oculta")))
            return self.envia({"ok": ok, "mensagem": msg})
        if caminho == "/api/painel/reiniciar":
            self.envia({"ok": True})
            return reinicia_painel()
        if caminho == "/api/pi/reiniciar":
            self.envia({"ok": True})
            return threading.Thread(target=reinicia_pi, daemon=True).start()
        if caminho == "/api/botao":
            try:
                return self.envia({"ok": grava_botao(dados)})
            except OSError:
                return self.envia({"ok": False})
        if caminho == "/api/tecnico":
            ok, msg = area_tecnica(str(dados.get("codigo", "")))
            return self.envia({"ok": ok, "mensagem": msg})
        return self.envia({"erro": "nao encontrado"}, codigo=404)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    threading.Thread(target=envio_em_segundo_plano, daemon=True).start()
    _acorda.set()  # pedidos que ficaram de antes saem logo
    ThreadingHTTPServer.allow_reuse_address = True
    ThreadingHTTPServer((HOST, PORTA), H).serve_forever()
HBR_FIM_ARQUIVO

cat > "$HBR/painel.html" <<'HBR_FIM_ARQUIVO'
<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>HBR Painel</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
 html,body{margin:0;height:100%;overflow:hidden;background:#000;font-family:sans-serif;
   -webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
 iframe{border:0;width:100%;height:100%;display:block}
 #espera{position:fixed;inset:0;display:none;align-items:center;justify-content:center;
   flex-direction:column;color:#ddd;font-size:22px;text-align:center;padding:20px;background:#000}
 #espera small{color:#999;font-size:16px;margin-top:10px}
 #bt{position:fixed;width:54px;height:54px;border-radius:50%;z-index:20;
   background:rgba(0,0,0,.45);border:2px solid rgba(255,255,255,.65);color:#fff;
   font:bold 28px/50px sans-serif;text-align:center;touch-action:none;margin:6px;
   box-shadow:0 0 6px rgba(0,0,0,.6)}
 #bt:active{background:rgba(0,120,215,.8)}
 #menu{position:fixed;inset:0;z-index:30;background:rgba(10,14,20,.97);color:#eee;display:none;
   flex-direction:column;padding:14px 18px;box-sizing:border-box}
 #menu h1{font-size:22px;margin:0 0 6px;display:flex;align-items:center;gap:12px}
 #logo{max-height:44px;max-width:160px;object-fit:contain}
 #situacao{font-size:15px;color:#bbb;margin-bottom:10px;line-height:1.5}
 .ok{color:#4cd07d}.nao{color:#ff7a6b}.talvez{color:#ffc04d}
 #tela{flex:1;overflow-y:auto}
 .grade{display:grid;grid-template-columns:1fr 1fr;gap:12px}
 .b{display:block;width:100%;box-sizing:border-box;border:0;border-radius:12px;padding:18px 10px;
   font-size:20px;color:#fff;background:#2b3442;text-align:center}
 .b:active{filter:brightness(1.4)}
 .b.pri{background:#0a7ad6}.b.ver{background:#1e8a3c}.b.lar{background:#b86a00}.b.verm{background:#a8322a}
 .b.peq{padding:12px 8px;font-size:17px}
 .linha{display:flex;gap:10px;margin-top:12px}.linha .b{flex:1}
 .rede{display:flex;justify-content:space-between;align-items:center;text-align:left;margin-bottom:8px}
 .msg{font-size:20px;line-height:1.4;margin:16px 0}
 #campo{width:100%;box-sizing:border-box;font-size:22px;padding:10px;border-radius:8px;border:2px solid #456;
   background:#000;color:#fff;min-height:48px;word-break:break-all}
 #tec{margin-top:10px}
 #tec .l{display:flex;gap:5px;margin-bottom:5px;justify-content:center}
 #tec button{flex:1;max-width:72px;height:46px;font-size:20px;border:0;border-radius:7px;background:#3a4556;color:#fff}
 #tec button.lg{max-width:none;flex:2}
 #tec button:active{background:#0a7ad6}
</style></head>
<body>
<iframe id="vic" allow="fullscreen"></iframe>
<div id="espera">Aguardando o sistema Victron...<small>Se demorar, confira se o Cerbo esta ligado.<br>Toque no botao ? para pedir ajuda.</small></div>
<div id="bt" role="button" aria-label="Ajuda">?</div>
<div id="menu"><h1><img id="logo" src="/logo.png" alt="" onerror="this.remove()">Ajuda - HBR Systems</h1><div id="situacao">Verificando...</div><div id="tela"></div></div>
<script>
var cfg = {cerbo_url: "http://10.10.10.1/", posicao: "top-right", tecnico: false};
var vic = document.getElementById('vic'), espera = document.getElementById('espera');
var bt = document.getElementById('bt'), menu = document.getElementById('menu');
var tela = document.getElementById('tela'), sit = document.getElementById('situacao');
var cerboAntes = null, ocioso = null;

function api(caminho, corpo) {
  var op = corpo === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json', 'X-HBR': '1'},
                                      body: JSON.stringify(corpo)};
  return fetch(caminho, op).then(function (r) { return r.json(); });
}
function el(tag, classe, texto, acao) {
  var e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  if (acao) e.addEventListener('click', acao);
  return e;
}
function limpa() { tela.textContent = ''; reiniciaOcioso(); }
function reiniciaOcioso() { clearTimeout(ocioso); ocioso = setTimeout(fecha, 120000); }

// ---------- painel Victron ----------
function confereCerbo() {
  api('/api/cerbo').then(function (s) {
    if (s.cerbo && cerboAntes !== true) { vic.src = cfg.cerbo_url; espera.style.display = 'none'; }
    if (!s.cerbo && cerboAntes !== false) { espera.style.display = 'flex'; }
    cerboAntes = s.cerbo;
  }).catch(function () {});
}

// Encaixe da tela Victron: ela tem proporcao fixa (ex.: 1024x600) e, numa tela de outra
// proporcao, sobram faixas. "preencher" estica ate as bordas; "proporcao" mantem o desenho
// com faixas pretas; "livre" deixa como a Victron fizer.
function ajustaTela() {
  var W = window.innerWidth, H = window.innerHeight, st = vic.style;
  st.position = ''; st.left = ''; st.top = ''; st.width = ''; st.height = '';
  st.transform = ''; st.transformOrigin = '';
  var modo = cfg.ajuste, m = /^(\d{3,4})x(\d{3,4})$/.exec(cfg.proporcao || '');
  if (modo !== 'preencher' && modo !== 'proporcao') return;
  var pw = m ? +m[1] : 1024, ph = m ? +m[2] : 600;
  var w = W, h = Math.round(W * ph / pw);
  if (h > H) { h = H; w = Math.round(H * pw / ph); }
  st.position = 'absolute'; st.width = w + 'px'; st.height = h + 'px';
  if (modo === 'preencher') {
    st.left = '0'; st.top = '0'; st.transformOrigin = '0 0';
    st.transform = 'scale(' + (W / w) + ',' + (H / h) + ')';
  } else {
    st.left = Math.round((W - w) / 2) + 'px'; st.top = Math.round((H - h) / 2) + 'px';
  }
}
window.addEventListener('resize', ajustaTela);

// ---------- botao ----------
function posiciona(p) {
  var v = p.indexOf('bottom') === 0 ? 'bottom' : 'top', h = p.indexOf('left') > 0 ? 'left' : 'right';
  bt.style[v] = '0'; bt.style[h] = '0';
  if (p === 'middle-right' || p === 'middle-left') {
    bt.style.top = 'calc(50% - 33px)'; bt.style.bottom = '';
  }
}
// Arrastar: o botao pode ser levado para qualquer ponto (ex.: tirar de cima de um botao da
// Victron). Um toque sem arrastar abre a ajuda; arrastar so move. A posicao fica gravada.
var TAM = 66, arrasto = null;  // 54 px + margem de 6 em cada lado
function limita(v, max) { return Math.max(0, Math.min(v, max)); }
function poeEm(fx, fy) {
  var W = window.innerWidth, H = window.innerHeight;
  bt.style.right = ''; bt.style.bottom = '';
  bt.style.left = Math.round(limita(fx, 1) * (W - TAM)) + 'px';
  bt.style.top = Math.round(limita(fy, 1) * (H - TAM)) + 'px';
}
function botaoGravado() {
  var b = cfg.botao;
  return b && typeof b.x === 'number' && typeof b.y === 'number' && b.x >= 0 && b.x <= 1 && b.y >= 0 && b.y <= 1;
}
function colocaBotao() { if (botaoGravado()) poeEm(cfg.botao.x, cfg.botao.y); else posiciona(cfg.posicao); }
window.addEventListener('resize', colocaBotao);
bt.addEventListener('pointerdown', function (e) {
  e.preventDefault();
  var r = bt.getBoundingClientRect();
  arrasto = {id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: e.clientX - r.left + 6, dy: e.clientY - r.top + 6, moveu: false};
  try { bt.setPointerCapture(e.pointerId); } catch (err) {}
});
bt.addEventListener('pointermove', function (e) {
  if (!arrasto || e.pointerId !== arrasto.id) return;
  if (!arrasto.moveu && Math.abs(e.clientX - arrasto.x0) + Math.abs(e.clientY - arrasto.y0) < 12) return;
  arrasto.moveu = true;
  var W = window.innerWidth, H = window.innerHeight;
  poeEm((e.clientX - arrasto.dx) / (W - TAM), (e.clientY - arrasto.dy) / (H - TAM));
});
function soltou(e, cancelado) {
  if (!arrasto || e.pointerId !== arrasto.id) return;
  var a = arrasto; arrasto = null;
  if (!a.moveu) { if (!cancelado) abre(); return; }
  var W = window.innerWidth, H = window.innerHeight;
  var fx = limita(parseFloat(bt.style.left) / (W - TAM), 1), fy = limita(parseFloat(bt.style.top) / (H - TAM), 1);
  cfg.botao = {x: Math.round(fx * 1000) / 1000, y: Math.round(fy * 1000) / 1000};
  api('/api/botao', cfg.botao).catch(function () {});
}
bt.addEventListener('pointerup', function (e) { soltou(e, false); });
bt.addEventListener('pointercancel', function (e) { soltou(e, true); });
bt.addEventListener('contextmenu', function (e) { e.preventDefault(); });

function abre() { menu.style.display = 'flex'; atualizaSituacao(); inicio(); }
function fecha() { clearTimeout(ocioso); menu.style.display = 'none'; }

function atualizaSituacao() {
  sit.textContent = 'Verificando...';
  api('/api/status').then(function (s) {
    sit.textContent = '';
    function item(rotulo, estado, texto) {
      var span = el('span', estado, texto);
      sit.appendChild(document.createTextNode(rotulo + ': ')); sit.appendChild(span);
      sit.appendChild(document.createTextNode('   '));
    }
    item('Internet', s.internet === 'sim' ? 'ok' : (s.internet === 'portal' ? 'talvez' : 'nao'),
         s.internet === 'sim' ? 'sim' : (s.internet === 'portal' ? 'rede pede login' : 'sem internet'));
    item('Wi-Fi', s.wifi ? 'ok' : 'nao', s.wifi ? s.wifi.ssid : 'desconectado');
    item('Victron', s.cerbo ? 'ok' : 'nao', s.cerbo ? 'ok' : 'sem resposta');
    item('Acesso remoto HBR', s.remoto ? 'ok' : 'nao', s.remoto ? 'ativo' : 'indisponivel');
    if (s.fila) item('Pedidos aguardando envio', 'talvez', String(s.fila));
  }).catch(function () { sit.textContent = 'Nao foi possivel ler a situacao.'; });
}

// ---------- telas do menu ----------
function inicio() {
  limpa();
  var g = el('div', 'grade');
  g.appendChild(el('button', 'b pri', 'Pedir ajuda a HBR', ajuda));
  g.appendChild(el('button', 'b', 'Conectar Wi-Fi', wifi));
  g.appendChild(el('button', 'b', 'Recarregar painel', recarregar));
  g.appendChild(el('button', 'b', 'Reiniciar sistema', reiniciar));
  if (cfg.tecnico) g.appendChild(el('button', 'b', 'Area tecnica', tecnica));
  g.appendChild(el('button', 'b verm', 'Fechar', fecha));
  tela.appendChild(g);
}
function mensagem(texto, classe) {
  limpa();
  tela.appendChild(el('div', 'msg ' + (classe || ''), texto));
  tela.appendChild(el('button', 'b', 'Voltar', inicio));
}

function ajuda() {
  limpa();
  tela.appendChild(el('div', 'msg', 'Qual e o problema? A HBR recebe os dados do sistema e uma foto desta tela.'));
  var g = el('div', 'grade');
  [['painel', 'Painel sem dados ou com erro'], ['energia', 'Bateria ou energia'], ['tela', 'Tela travando'],
   ['internet', 'Wi-Fi ou internet'], ['outro', 'Outro problema']].forEach(function (m) {
    g.appendChild(el('button', 'b pri', m[1], function () { enviaAjuda(m[0]); }));
  });
  g.appendChild(el('button', 'b', 'Voltar', inicio));
  tela.appendChild(g);
}
function enviaAjuda(motivo) {
  limpa(); fecha(); // a foto da tela sai com o painel, sem o menu
  setTimeout(function () {
    api('/api/ajuda', {motivo: motivo}).then(function (r) {
      menu.style.display = 'flex';
      if (r.estado !== 'registrado') { mensagem(r.mensagem, r.estado === 'repetido' ? 'ok' : 'talvez'); return; }
      mensagem(r.mensagem, 'talvez');
      acompanha(r.id, 0);
    }).catch(function () { menu.style.display = 'flex'; mensagem('Falha ao registrar o pedido. Avise a HBR por telefone ou WhatsApp.', 'nao'); });
  }, 400);
}
// Mostra o resultado do envio sem prender a tela (ate ~90 s; depois o pedido segue sozinho)
function acompanha(id, vez) {
  setTimeout(function () {
    if (menu.style.display === 'none') return;
    api('/api/ajuda/estado?id=' + encodeURIComponent(id)).then(function (r) {
      var final = r.estado === 'enviado' || r.estado === 'recusado' || r.estado === 'sem_canal' || r.estado === 'erro';
      if (final || (r.estado === 'na_fila' && vez >= 15) || vez >= 44) { mensagem(r.mensagem, r.classe); atualizaSituacao(); return; }
      acompanha(id, vez + 1);
    }).catch(function () { acompanha(id, vez + 1); });
  }, 2000);
}
function wifi() {
  limpa();
  tela.appendChild(el('div', 'msg', 'Procurando redes Wi-Fi...'));
  api('/api/wifi/redes').then(function (r) {
    limpa();
    tela.appendChild(el('div', 'msg', 'Toque na rede para conectar:'));
    if (!r.redes.length) tela.appendChild(el('div', 'msg talvez', 'Nenhuma rede encontrada. Ligue o roteador ou o roteador do celular e toque em Atualizar.'));
    r.redes.forEach(function (n) {
      var b = el('button', 'b peq rede', '', function () {
        if (n.seg === 'aberta') conecta(n.ssid, '', 'aberta', false); else pedeSenha(n.ssid, n.seg, false);
      });
      b.appendChild(el('span', '', (n.conectada ? '✓ ' : '') + n.ssid));
      b.appendChild(el('span', '', (n.seg === 'aberta' ? 'aberta  ' : '🔒  ') + n.sinal + '%'));
      tela.appendChild(b);
    });
    var l = el('div', 'linha');
    l.appendChild(el('button', 'b peq', 'Atualizar', wifi));
    l.appendChild(el('button', 'b peq', 'Rede oculta', redeOculta));
    l.appendChild(el('button', 'b peq', 'Voltar', inicio));
    tela.appendChild(l);
  }).catch(function () { mensagem('Nao foi possivel listar as redes.', 'nao'); });
}
function redeOculta() {
  teclado('Nome da rede (como esta no roteador):', function (nome) { pedeSenha(nome, 'wpa', true); }, false);
}
function pedeSenha(ssid, seg, oculta) {
  teclado('Senha do Wi-Fi "' + ssid + '":', function (senha) { conecta(ssid, senha, seg, oculta); }, true);
}
function conecta(ssid, senha, seg, oculta) {
  limpa();
  tela.appendChild(el('div', 'msg', 'Conectando em "' + ssid + '"... pode levar ate 1 minuto.'));
  api('/api/wifi/conectar', {ssid: ssid, senha: senha, seg: seg, oculta: oculta}).then(function (r) {
    atualizaSituacao();
    mensagem(r.mensagem, r.ok ? 'ok' : 'nao');
  }).catch(function () { mensagem('Falha ao conectar.', 'nao'); });
}

function recarregar() {
  limpa();
  tela.appendChild(el('div', 'msg', 'O painel vai fechar e abrir de novo em alguns segundos.'));
  api('/api/painel/reiniciar', {}).catch(function () {});
}
function reiniciar() {
  limpa();
  tela.appendChild(el('div', 'msg', 'Reiniciar o sistema da tela? Ela apaga e volta em cerca de 1 minuto. As baterias e a Victron continuam funcionando.'));
  var l = el('div', 'linha');
  l.appendChild(el('button', 'b lar', 'Reiniciar', function () {
    api('/api/pi/reiniciar', {}).catch(function () {});
    mensagem('Reiniciando...');
  }));
  l.appendChild(el('button', 'b', 'Cancelar', inicio));
  tela.appendChild(l);
}
function tecnica() {
  teclado('Codigo da area tecnica:', function (codigo) {
    api('/api/tecnico', {codigo: codigo}).then(function (r) {
      if (r.ok) { mensagem(r.mensagem, 'ok'); setTimeout(fecha, 1500); } else mensagem(r.mensagem, 'nao');
    });
  }, true, true);
}

// ---------- teclado na tela ----------
var LAYOUTS = {
  abc: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  ABC: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
  sym: ['1234567890', '!@#$%&*()_', '-+=/\\:;"\'?', '.,<>[]{}~|']
};
var NUM = ['123', '456', '789', '0'];
function teclado(titulo, pronto, oculto, numerico) {
  limpa();
  var valor = '', mostra = !oculto, layout = 'abc';
  tela.appendChild(el('div', 'msg', titulo));
  var campo = el('div', ''); campo.id = 'campo'; tela.appendChild(campo);
  var tec = el('div', ''); tec.id = 'tec'; tela.appendChild(tec);
  function pinta() {
    campo.textContent = mostra ? valor : valor.replace(/./g, '•');
    tec.textContent = '';
    (numerico ? NUM : LAYOUTS[layout]).forEach(function (linha, i) {
      var l = el('div', 'l');
      if (!numerico && i === 3) l.appendChild(el('button', 'lg', layout === 'ABC' ? 'abc' : '⇧', function () {
        layout = layout === 'ABC' ? 'abc' : 'ABC'; pinta(); }));
      linha.split('').forEach(function (c) {
        l.appendChild(el('button', '', c, function () { if (valor.length < 63) valor += c; pinta(); reiniciaOcioso(); }));
      });
      if (i === 3) l.appendChild(el('button', 'lg', '⌫', function () { valor = valor.slice(0, -1); pinta(); }));
      tec.appendChild(l);
    });
    var u = el('div', 'l');
    if (!numerico) {
      u.appendChild(el('button', 'lg', layout === 'sym' ? 'abc' : '?123', function () {
        layout = layout === 'sym' ? 'abc' : 'sym'; pinta(); }));
      u.appendChild(el('button', 'lg', 'espaco', function () { valor += ' '; pinta(); }));
    }
    if (oculto) u.appendChild(el('button', 'lg', mostra ? 'ocultar' : 'mostrar', function () { mostra = !mostra; pinta(); }));
    u.appendChild(el('button', 'lg', 'Voltar', inicio));
    var ok = el('button', 'lg', 'OK', function () { if (valor) pronto(valor); });
    ok.style.background = '#1e8a3c'; u.appendChild(ok);
    tec.appendChild(u);
  }
  pinta();
}

// ---------- inicio ----------
api('/api/config').then(function (c) { cfg = c; }).catch(function () {}).then(function () {
  colocaBotao(); ajustaTela(); confereCerbo(); setInterval(confereCerbo, 10000);
});
</script>
</body></html>
HBR_FIM_ARQUIVO

cat > "$HBR/coletar.sh" <<'HBR_FIM_ARQUIVO'
#!/bin/bash
# HBR Systems - junta os dados do sistema para o pedido de ajuda (v4)
# Uso: coletar.sh "<motivo>"   (imprime o relatorio na tela)
export LC_ALL=C
BASE="$(cd "$(dirname "$0")" && pwd)"
. "$BASE/ajuda.conf" 2>/dev/null
CERBO_URL="${CERBO_URL:-http://10.10.10.1/}"

echo "PEDIDO DE AJUDA - ${CLIENTE:-cliente}"
echo "Motivo: ${1:-nao informado}"
echo "Quando: $(date '+%d/%m/%Y %H:%M')"
echo "Equipamento: $(hostname)"
echo
echo "== Rede =="
WIFI=$(nmcli -t -f ACTIVE,SIGNAL,SSID dev wifi 2>/dev/null | sed -n 's/^yes:\([0-9]*\):\(.*\)$/\2 (sinal \1%)/p' | head -1 | sed 's/\\:/:/g')
echo "Wi-Fi: ${WIFI:-desconectado}"
echo "IPs: $(hostname -I 2>/dev/null)"
COD=$(curl -s -o /dev/null --max-time 4 -w '%{http_code}' http://connectivitycheck.gstatic.com/generate_204)
case "$COD" in
  204) echo "Internet: sim" ;;
  000|"") echo "Internet: nao" ;;
  *) echo "Internet: rede pede login (codigo $COD)" ;;
esac
COD=$(curl -s -o /dev/null --max-time 3 -w '%{http_code}' "$CERBO_URL")
if [ "$COD" != "000" ]; then echo "Cerbo ($CERBO_URL): responde"; else echo "Cerbo ($CERBO_URL): SEM RESPOSTA"; fi
ETH=$(nmcli -t -f DEVICE,STATE dev 2>/dev/null | awk -F: '$1=="eth0"{print $2}')
echo "Cabo do Cerbo (eth0): ${ETH:-?}"
echo
echo "== Acesso remoto (Pi Connect) =="
rpi-connect status 2>&1 | head -4
echo
echo "== Sistema =="
echo "Ligado ha: $(uptime -p 2>/dev/null)"
command -v vcgencmd >/dev/null && {
  echo "Temperatura: $(vcgencmd measure_temp 2>/dev/null | cut -d= -f2)"
  T=$(vcgencmd get_throttled 2>/dev/null | cut -d= -f2)
  case "$T" in
    0x0) echo "Alimentacao: ok" ;;
    *) echo "Alimentacao: ALERTA $T (subtensao ou superaquecimento registrado)" ;;
  esac
}
echo "Disco: $(df -h / | awk 'NR==2{print $3" usados de "$2" ("$5")"}')"
echo "Memoria livre: $(free -m | awk '/^Mem/{print $7" MB"}')"
echo "Navegador do painel: $(pgrep -fc -- '--kiosk' >/dev/null && echo aberto || echo FECHADO)"
[ -f /tmp/hbr-manutencao ] && echo "Modo manutencao: ATIVO"
echo
echo "== Ultimos erros do sistema =="
journalctl -b -p err -n 12 --no-pager -o short 2>/dev/null | cut -c1-160 || echo "(sem acesso ao registro)"
HBR_FIM_ARQUIVO

cat > "$HBR/enviar-ajuda.sh" <<'HBR_FIM_ARQUIVO'
#!/bin/bash
# HBR Systems - envia um pedido de ajuda pelo canal escolhido em ajuda.conf (v4)
# Este e o UNICO ponto que conhece o canal. Para trocar de canal, mude CANAL
# em ajuda.conf ou acrescente um novo bloco no "case" abaixo.
# Uso: enviar-ajuda.sh <pedido.txt>   (manda tambem <pedido>.png, se existir)
# Saida: 0 enviado
#        2 falhou por agora (sem internet, servidor fora, limite de pedidos): tenta de novo depois
#        3 canal nao configurado
#        4 recusado de vez (chave errada, endereco errado, pedido invalido): nao adianta repetir
# Se o servidor pedir para esperar, escreve "ESPERA=<segundos>" na saida.
set -u
BASE="$(cd "$(dirname "$0")" && pwd)"
. "$BASE/ajuda.conf"
TXT="$1"
[ -f "$TXT" ] || exit 4
FOTO="${TXT%.txt}.png"; [ -s "$FOTO" ] || FOTO=""
PEDIDO_ID="$(basename "$TXT" .txt)"
EQUIP="$(hostname)"
TITULO="Pedido de ajuda: ${CLIENTE:-cliente} ($EQUIP)"
LOG="$BASE/envio.log"
TMP=$(mktemp -d); chmod 700 "$TMP"
trap 'rm -rf "$TMP"' EXIT

registra() {  # data | pedido | canal | resultado   (guarda as ultimas 200 linhas)
  printf '%s | %s | %s | %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$PEDIDO_ID" "${CANAL:-nenhum}" "$*" >> "$LOG"
  [ "$(wc -l < "$LOG")" -gt 200 ] && { tail -n 200 "$LOG" > "$LOG.novo" && mv -f "$LOG.novo" "$LOG"; }
}

# Roda o curl e devolve so o codigo HTTP (000 = sem resposta). Nunca usa -f: um
# redirecionamento (3xx) nao pode contar como enviado.
http() {
  curl -sS --connect-timeout 10 --max-time 60 -o "$TMP/corpo" -D "$TMP/cab" -w '%{http_code}' "$@" 2>"$TMP/erro"
  return 0
}

# Decide a saida pelo codigo HTTP
fim() {
  local cod="$1" etapa="$2"
  case "$cod" in
    2??) registra "$etapa enviado ($cod)"; exit 0 ;;
    429|408|425|5??|000)
      local espera
      espera=$(tr -d '\r' < "$TMP/cab" 2>/dev/null | sed -n 's/^[Rr]etry-[Aa]fter: *\([0-9][0-9]*\).*/\1/p' | head -1)
      [ -n "$espera" ] && echo "ESPERA=$espera"
      registra "$etapa tentar de novo ($cod $(head -c 120 "$TMP/erro" 2>/dev/null | tr '\n' ' '))"
      exit 2 ;;
    3??) registra "$etapa recusado ($cod: endereco errado ou redirecionado)"; exit 4 ;;
    *)   registra "$etapa recusado ($cod $(head -c 200 "$TMP/corpo" 2>/dev/null | tr '\n' ' '))"; exit 4 ;;
  esac
}

case "${CANAL:-nenhum}" in
  ntfy)
    [ -n "${NTFY_TOPICO:-}" ] || exit 3
    URL="${NTFY_SERVIDOR:-https://ntfy.sh}"; URL="${URL%/}/$NTFY_TOPICO"
    COD=$(http -H "Title: $TITULO" -H "Priority: high" -H "Tags: sos" --data-binary @"$TXT" "$URL")
    case "$COD" in 2??) ;; *) fim "$COD" texto ;; esac
    [ -n "$FOTO" ] && http -T "$FOTO" -H "Filename: tela.png" -H "Title: Tela - ${CLIENTE:-cliente}" "$URL" >/dev/null
    fim 200 texto
    ;;
  telegram)
    [ -n "${TELEGRAM_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ] || exit 3
    # O token vai num arquivo de configuracao do curl, nunca na linha de comando (ps)
    printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TELEGRAM_TOKEN" > "$TMP/msg.cfg"
    printf 'url = "https://api.telegram.org/bot%s/sendPhoto"\n' "$TELEGRAM_TOKEN" > "$TMP/foto.cfg"
    head -c 3800 "$TXT" > "$TMP/msg.txt"
    COD=$(http -K "$TMP/msg.cfg" --form-string "chat_id=$TELEGRAM_CHAT_ID" -F "text=<$TMP/msg.txt")
    case "$COD" in 2??) ;; *) fim "$COD" texto ;; esac
    [ -n "$FOTO" ] && http -K "$TMP/foto.cfg" --form-string "chat_id=$TELEGRAM_CHAT_ID" \
      --form-string "caption=Tela - ${CLIENTE:-cliente}" -F "photo=@$FOTO" >/dev/null
    fim 200 texto
    ;;
  webhook)
    # Para o MarineFlow (WhatsApp da HBR) ou qualquer servidor que receba um formulario.
    # pedido_id deixa o servidor ignorar uma repeticao (resposta perdida no caminho).
    [ -n "${WEBHOOK_URL:-}" ] || exit 3
    : > "$TMP/cab-auth"
    [ -n "${WEBHOOK_TOKEN:-}" ] && printf 'Authorization: Bearer %s\n' "$WEBHOOK_TOKEN" > "$TMP/cab-auth"
    ARGS=(-H @"$TMP/cab-auth" --form-string "pedido_id=$PEDIDO_ID" --form-string "cliente=${CLIENTE:-}"
          --form-string "equipamento=$EQUIP" -F "texto=<$TXT")
    if [ -n "$FOTO" ]; then
      COD=$(http "${ARGS[@]}" -F "foto=@$FOTO;type=image/png" "$WEBHOOK_URL")
      # Foto grande demais: manda so o texto, que e o que importa
      [ "$COD" = 413 ] && { registra "foto recusada (413), mandando so o texto"; COD=$(http "${ARGS[@]}" "$WEBHOOK_URL"); }
    else
      COD=$(http "${ARGS[@]}" "$WEBHOOK_URL")
    fi
    fim "$COD" webhook
    ;;
  *)
    exit 3
    ;;
esac
HBR_FIM_ARQUIVO

cat > "$HBR/servico-loop.sh" <<'HBR_FIM_ARQUIVO'
#!/bin/bash
# HBR Systems - mantem o servico do painel no ar (reinicia se cair)
cd "$(dirname "$0")" || exit 1
LOG=/tmp/hbr-servico.log
while true; do
  # o registro nao passa de ~1 MB (no modo somente leitura ele fica na memoria)
  [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 1000000 ] && { tail -c 200000 "$LOG" > "$LOG.novo"; mv -f "$LOG.novo" "$LOG"; }
  python3 servico.py >>"$LOG" 2>&1
  sleep 3
done
HBR_FIM_ARQUIVO

cat > "$TMPR/hbr-acao" <<'HBR_FIM_ARQUIVO'
#!/bin/bash
# HBR Systems - acoes do botao de ajuda que precisam de root (v4)
# Chamado so pelo servico do painel, via sudo (regra em /etc/sudoers.d/hbr-ajuda),
# e pelo servico hbr-persistente no inicio (restaurar).
#   hbr-acao wifi-conectar <aberta|wpa|sae> <oculta 0|1> <nome da rede>   (senha pela entrada)
#   hbr-acao reiniciar-pi
#   hbr-acao salvar-fila                  (modo somente leitura, ver abaixo)
#   hbr-acao restaurar                    (so pelo systemd, nunca via sudo)
#
# MODO SOMENTE LEITURA (overlayfs): o que muda no cartao depois de ligado some no reboot.
# Para nao perder as redes Wi-Fi que o cliente salvou e os pedidos de ajuda ainda nao
# enviados, eles ficam tambem na particao de boot (pasta hbr-dados), gravados so quando
# algo muda, e voltam no inicio pelo servico hbr-persistente.
# Tudo que mexe na pasta do usuario roda COMO o usuario (runuser), nunca como root.
set -u
export LC_ALL=C
USUARIO="${HBR_USUARIO:-${SUDO_USER:-}}"
case "$USUARIO" in ''|root|*[!a-z0-9_-]*) USUARIO="" ;; esac
HOME_U=""; [ -n "$USUARIO" ] && HOME_U=$(getent passwd "$USUARIO" | cut -d: -f6)
NMDIR="${HBR_TESTE_NMDIR:-/etc/NetworkManager/system-connections}"
TRAVA="${HBR_TESTE_TRAVA:-/run/hbr-acao.lock}"

# Uma acao por vez (evita duas gravacoes na particao de boot ao mesmo tempo)
exec 9>"$TRAVA" && flock -w 90 9 || { echo "Ocupado, tente de novo."; exit 1; }

overlay_ativo() { [ "${HBR_TESTE_OVERLAY:-}" = 1 ] && return 0; [ "$(awk '$2=="/"{print $3}' /proc/mounts | tail -1)" = overlay ]; }
pasta_boot() { [ -n "${HBR_TESTE_BOOT:-}" ] && { echo "$HBR_TESTE_BOOT"; return; }; for d in /boot/firmware /boot; do mountpoint -q "$d" && { echo "$d"; return; }; done; }
como_usuario() { if [ "$(id -u)" = 0 ] && [ "$(id -un)" != "$USUARIO" ]; then runuser -u "$USUARIO" -- "$@"; else "$@"; fi; }

# Pasta da fila do usuario, recusando atalhos (symlink) para outro lugar
pasta_fila() {
  [ -n "$HOME_U" ] && [ -d "$HOME_U" ] || return 1
  local h="$HOME_U/hbr" f="$HOME_U/hbr/fila"
  [ -L "$h" ] || [ -L "$f" ] && return 1
  [ -d "$f" ] || return 1
  echo "$f"
}

# Roda o comando com a particao de boot gravavel e volta como estava
com_boot_gravavel() {
  local mp; mp=$(pasta_boot); [ -n "$mp" ] || return 1
  local ro=0
  findmnt -no OPTIONS "$mp" | tr ',' '\n' | grep -qx ro && ro=1
  [ $ro = 1 ] && { mount -o remount,rw "$mp" || return 1; }
  mkdir -p "$mp/hbr-dados"
  "$@" "$mp/hbr-dados"; local rc=$?
  sync
  [ $ro = 1 ] && mount -o remount,ro "$mp"
  return $rc
}
guarda_wifi() {
  ( cd "$NMDIR" && ls -- hbr-wifi-* >/dev/null 2>&1 && tar -cf "$1/wifi.tar.novo" -- hbr-wifi-* ) \
    && mv -f "$1/wifi.tar.novo" "$1/wifi.tar" || rm -f "$1/wifi.tar" "$1/wifi.tar.novo"
}
# Os 10 pedidos mais novos (texto + foto). A lista e o tar sao feitos como o usuario;
# root so grava o resultado na particao de boot.
LISTA_FILA='cd "$1" || exit 1
ls -1t 2>/dev/null | grep -E "^[0-9][0-9A-Za-z_-]*\.txt$" | head -10 | while IFS= read -r t; do
  b="${t%.txt}"; echo "$t"; [ -f "$b.png" ] && echo "$b.png"; done'
guarda_fila() {
  local f lista
  f=$(pasta_fila) || return 1
  lista=$(como_usuario bash -c "$LISTA_FILA" _ "$f") || return 1
  if [ -n "$lista" ]; then
    printf '%s\n' "$lista" | como_usuario tar -C "$f" --verbatim-files-from -cf - -T - > "$1/fila.tar.novo" \
      && mv -f "$1/fila.tar.novo" "$1/fila.tar" && rm -f "$1/fila.vazia"
  else
    # marca "fila vazia": no proximo inicio, pedidos ja enviados nao voltam
    rm -f "$1/fila.tar"; : > "$1/fila.vazia"
  fi
}
salvar_wifi() { overlay_ativo || return 0; com_boot_gravavel guarda_wifi; }

case "${1:-}" in
  wifi-conectar)
    SEG="${2:-}"; OCULTA="${3:-0}"; SSID="${4:-}"
    SENHA=""; IFS= read -r SENHA || true
    if [ -z "$SSID" ] || [ "$(printf %s "$SSID" | wc -c)" -gt 32 ]; then echo "Nome da rede invalido."; exit 1; fi
    case "$SEG" in aberta|wpa|sae) ;; *) echo "Tipo de rede invalido."; exit 1 ;; esac
    if [ "$SEG" != aberta ] && { [ ${#SENHA} -lt 8 ] || [ ${#SENHA} -gt 63 ]; }; then
      echo "A senha do Wi-Fi tem de 8 a 63 caracteres."; exit 1
    fi
    IFACE=$(nmcli -t -f DEVICE,TYPE dev | awk -F: '$2=="wifi"{print $1; exit}')
    [ -n "$IFACE" ] || { echo "Wi-Fi do equipamento nao encontrado."; exit 1; }
    NOME="hbr-wifi-$SSID"
    TESTE="hbr-wifi-novo-$$"
    ANTES=$(nmcli -g GENERAL.CONNECTION dev show "$IFACE" 2>/dev/null | head -1)
    # A rede nova e testada com outro nome: se a senha estiver errada, a que funcionava continua
    nmcli con delete id "$TESTE" >/dev/null 2>&1
    if [ "$SEG" = aberta ]; then
      nmcli con add type wifi ifname "$IFACE" con-name "$TESTE" ssid "$SSID" autoconnect no >/dev/null \
        || { echo "Falha ao criar a conexao."; exit 1; }
    else
      KM=wpa-psk; [ "$SEG" = sae ] && KM=sae
      nmcli con add type wifi ifname "$IFACE" con-name "$TESTE" ssid "$SSID" autoconnect no \
        wifi-sec.key-mgmt "$KM" wifi-sec.psk "$SENHA" >/dev/null || { echo "Falha ao criar a conexao."; exit 1; }
    fi
    [ "$OCULTA" = 1 ] && nmcli con mod id "$TESTE" 802-11-wireless.hidden yes
    if nmcli --wait 45 con up id "$TESTE" >/dev/null 2>&1; then
      nmcli con delete id "$NOME" >/dev/null 2>&1
      nmcli con mod id "$TESTE" connection.id "$NOME" connection.autoconnect yes \
        connection.autoconnect-priority 10 ipv6.method auto >/dev/null 2>&1
      salvar_wifi
      echo "Conectado em \"$SSID\"."
    else
      nmcli con delete id "$TESTE" >/dev/null 2>&1
      # volta para a rede de antes, se havia uma
      [ -n "$ANTES" ] && [ "$ANTES" != "--" ] && nmcli --wait 30 con up id "$ANTES" >/dev/null 2>&1
      echo "Nao conectou em \"$SSID\". Confira a senha e se a rede esta ao alcance."
      exit 2
    fi
    ;;
  salvar-fila)
    overlay_ativo || exit 0
    [ -n "$USUARIO" ] || exit 1
    com_boot_gravavel guarda_fila
    ;;
  restaurar)
    # So no inicio, pelo systemd (nunca via sudo). Sem somente leitura nao faz nada.
    [ -z "${SUDO_USER:-}" ] || { echo "restaurar so roda no inicio do sistema."; exit 1; }
    overlay_ativo || exit 0
    mp=$(pasta_boot); [ -n "$mp" ] || exit 0
    D="$mp/hbr-dados"
    if [ -f "$D/wifi.tar" ]; then
      tar -xf "$D/wifi.tar" -C "$NMDIR" --no-same-owner --wildcards 'hbr-wifi-*' \
        && chown root:root "$NMDIR"/hbr-wifi-* && chmod 600 "$NMDIR"/hbr-wifi-*
    fi
    if [ -n "$USUARIO" ] && F=$(pasta_fila); then
      if [ -f "$D/fila.tar" ] || [ -f "$D/fila.vazia" ]; then
        # a fila do cartao fica igual a ultima gravada (pedidos ja enviados nao voltam)
        como_usuario find "$F" -maxdepth 1 -type f -delete
      fi
      [ -f "$D/fila.tar" ] && como_usuario tar -C "$F" -xf - < "$D/fila.tar"
    fi
    exit 0
    ;;
  reiniciar-pi)
    systemctl reboot
    ;;
  *)
    echo "uso: hbr-acao wifi-conectar|reiniciar-pi|salvar-fila|restaurar"; exit 1 ;;
esac
HBR_FIM_ARQUIVO

# --- 6. Atalhos de manutencao (mantidos se ja existirem) ---------------
if [ ! -f "$HBR/manutencao.sh" ]; then
  TERMINAL=$(command -v lxterminal || true)
  {
    echo '#!/bin/bash'
    echo 'touch /tmp/hbr-manutencao'
    echo 'pkill -f -- "--kiosk" 2>/dev/null; sleep 1'
    [ -n "$TERMINAL" ] && echo "pgrep -f lxterminal >/dev/null || $TERMINAL &"
    command -v wvkbd-mobintl >/dev/null && echo 'pgrep -x wvkbd-mobintl >/dev/null || wvkbd-mobintl -L 250 &'
  } > "$HBR/manutencao.sh"
fi
if [ ! -f "$HBR/painel.sh" ]; then
  printf '#!/bin/bash\npkill -x wvkbd-mobintl 2>/dev/null\nrm -f /tmp/hbr-manutencao\n' > "$HBR/painel.sh"
fi
chmod +x "$HBR/"*.sh
ln -sf "$HBR/painel.sh" /usr/local/bin/hbr-painel
ln -sf "$HBR/manutencao.sh" /usr/local/bin/hbr-manutencao
ok "Arquivos do painel e do botao gravados em $HBR"
# Logo da HBR para a janela de ajuda (o mesmo dos documentos do MarineFlow). Sem internet, fica sem logo.
LOGO_URL="https://okurngvcodmljjicopdp.supabase.co/storage/v1/object/public/company-assets/company/logo.png"
if curl -fsS --max-time 20 -o "$HBR/logo.png.novo" "$LOGO_URL" 2>/dev/null \
   && [ "$(head -c 8 "$HBR/logo.png.novo" | od -An -tx1 | tr -d ' \n')" = 89504e470d0a1a0a ] \
   && [ "$(stat -c %s "$HBR/logo.png.novo")" -le 2000000 ]; then
  mv -f "$HBR/logo.png.novo" "$HBR/logo.png"; ok "Logo da HBR baixado"
else
  rm -f "$HBR/logo.png.novo"; aviso "Logo da HBR nao baixado (sem internet?) - a janela de ajuda abre sem logo"
fi

# --- 7. Quiosque: abre a pagina local na hora --------------------------
NAV=$(command -v chromium || command -v chromium-browser || true)
[ -n "$NAV" ] || erro "Chromium nao encontrado."
ESCALA=$(grep -oE 'force-device-scale-factor=[0-9.]+' "$KIOSK" 2>/dev/null | head -1 | cut -d= -f2)
ESCALA="${ESCALA:-1}"
# Opcoes do navegador que o kiosk antigo usava e o novo nao tem (so aviso, nao copia)
NOVAS="--kiosk --incognito --noerrdialogs --disable-infobars --no-first-run --disable-session-crashed-bubble --disable-translate --disable-pinch --overscroll-history-navigation --check-for-update-interval --ozone-platform --force-device-scale-factor --password-store"
FALTAM=""
for o in $(grep -oE -- '--[a-z0-9-]+' "$BK/kiosk.sh" 2>/dev/null | sort -u); do
  case " $NOVAS " in *" $o "*) ;; *) FALTAM="$FALTAM $o" ;; esac
done
cat > "$KIOSK" <<HBR_FIM_KIOSK
#!/bin/bash
# HBR - quiosque do painel (v4, gerado por hbr-ajuda.sh)
# Abre a pagina local (botao de ajuda + Victron). A pagina espera o Cerbo sozinha.
# Se o servico local nao subir em 60 s, abre o Victron direto (sem o botao), para a
# tela nunca ficar preta.
CERBO="$CERBO_URL"
PAINEL="http://127.0.0.1:8765/"
rm -f /tmp/hbr-manutencao
for i in \$(seq 60); do curl -s -o /dev/null --max-time 2 "\$PAINEL" && break; sleep 1; done
while true; do
  ABRE="\$PAINEL"
  curl -s -o /dev/null --max-time 2 "\$PAINEL" || ABRE="\$CERBO"
  if [ -f /tmp/hbr-manutencao ]; then sleep 2; continue; fi
  $NAV --kiosk --incognito --noerrdialogs --disable-infobars --no-first-run \\
    --disable-session-crashed-bubble --disable-translate \\
    --disable-pinch --overscroll-history-navigation=0 \\
    --check-for-update-interval=31536000 --ozone-platform=wayland \\
    --password-store=basic --force-device-scale-factor=$ESCALA "\$ABRE"
  sleep 2
done
HBR_FIM_KIOSK
chmod +x "$KIOSK"
ok "Quiosque atualizado (abre http://127.0.0.1:8765/, escala $ESCALA)"
[ -n "$FALTAM" ] && aviso "O kiosk antigo usava opcoes que o novo nao tem:$FALTAM (veja $BK/kiosk.sh)"

# --- 8. Inicio automatico: servico com reinicio automatico -------------
mkdir -p "$LABWC"
{
  [ -f "$AUTO" ] && grep -vE 'servico(-loop)?\.(py|sh)|kiosk\.sh|^# HBR' "$AUTO"
  echo "# HBR - gerado por hbr-ajuda.sh (v4)"
  echo "$HBR/servico-loop.sh &"
  echo "$KIOSK &"
} > "$AUTO.novo"
mv "$AUTO.novo" "$AUTO"
ok "Inicio automatico atualizado:"; sed 's/^/       /' "$AUTO"

# --- 9. Acoes com root (Wi-Fi e reiniciar), so por este caminho --------
install -o root -g root -m 755 "$TMPR/hbr-acao" /usr/local/sbin/hbr-acao
echo "$USUARIO ALL=(root) NOPASSWD: /usr/local/sbin/hbr-acao" > "$TMPR/sudoers"
if visudo -cf "$TMPR/sudoers" >/dev/null; then
  install -o root -g root -m 440 "$TMPR/sudoers" /etc/sudoers.d/hbr-ajuda
  ok "Permissao para Wi-Fi e reiniciar (so via /usr/local/sbin/hbr-acao)"
else
  aviso "Regra do sudo invalida - Wi-Fi e reiniciar pela tela nao vao funcionar"
fi

# Modo somente leitura: devolve no inicio as redes Wi-Fi e os pedidos guardados no boot
cat > /etc/systemd/system/hbr-persistente.service <<HBR_FIM_UNIT
[Unit]
Description=HBR - Wi-Fi salvo e pedidos de ajuda no modo somente leitura
DefaultDependencies=no
After=local-fs.target
Before=NetworkManager.service

[Service]
Type=oneshot
Environment=HBR_USUARIO=$USUARIO
ExecStart=/usr/local/sbin/hbr-acao restaurar

[Install]
WantedBy=multi-user.target
HBR_FIM_UNIT
if command -v systemctl >/dev/null && systemctl daemon-reload 2>/dev/null && systemctl enable hbr-persistente.service >/dev/null 2>&1; then
  ok "Wi-Fi salvo e pedidos guardados preparados para o modo somente leitura"
else
  aviso "Nao foi possivel ativar hbr-persistente.service"
fi

mkdir -p "$HBR/rejeitados"
chown -R "$USUARIO:$USUARIO" "$HBR" "$LABWC" "$KIOSK"
# Avisos sobre o que pode atrapalhar
ls /etc/sudoers.d/ 2>/dev/null | grep -q nopasswd && aviso "Este Pi tem sudo sem senha para o usuario ($(ls /etc/sudoers.d | grep nopasswd)). A regra do botao continua restrita, mas aquela permite tudo."
OUTROS=$(systemctl list-unit-files 2>/dev/null | grep -iE 'hbr|kiosk|painel' | awk '{print $1}' | grep -v '^hbr-persistente' | tr '\n' ' ')
[ -n "${OUTROS// /}" ] && aviso "Ha um servico do sistema ligado ao painel: $OUTROS (pode disputar a porta 8765)"
crontab -l -u "$USUARIO" 2>/dev/null | grep -iqE 'hbr|kiosk|servico' && aviso "O cron do usuario ainda inicia algo do painel: confira com 'crontab -l'"

# --- 10. Conferencia ---------------------------------------------------
python3 -c "import ast,sys; ast.parse(open(sys.argv[1]).read())" "$HBR/servico.py" && ok "servico.py sem erros" || aviso "servico.py com erro"
for s in coletar.sh enviar-ajuda.sh servico-loop.sh; do bash -n "$HBR/$s" || aviso "$s com erro"; done
sudo -u "$USUARIO" sudo -n -l /usr/local/sbin/hbr-acao >/dev/null 2>&1 && ok "sudo da tela confere" \
  || aviso "sudo da tela nao confere"
CANAL_ATUAL=$(sed -n 's/^CANAL="\([^"]*\)".*/\1/p' "$HBR/ajuda.conf")

echo
ok "Instalacao concluida."
echo "    Botao de ajuda: canto $(sed -n 's/^BOTAO_POSICAO="\([^"]*\)".*/\1/p' "$HBR/ajuda.conf") | canal de envio: $CANAL_ATUAL"
[ "$CANAL_ATUAL" = "nenhum" ] && aviso "Canal ainda 'nenhum': o pedido fica guardado no Pi ate configurar ~/hbr/ajuda.conf"
echo "    Testar o envio sem a tela:  bash ~/hbr/coletar.sh teste > /tmp/t.txt && bash ~/hbr/enviar-ajuda.sh /tmp/t.txt; echo \$?"
echo "                                (0 = enviado, 2 = tentar depois, 3 = canal nao configurado, 4 = recusado)"
echo "    Historico de envios: ~/hbr/envio.log"
echo "    Antes de ligar o modo somente leitura: confira que ~/hbr/fila esta vazia."
echo "    Impressao digital do equipamento (pode mandar para a HBR, nao e senha):"
echo "      $(hostname) $DIGITAL"
echo "    Desfazer tudo:  sudo bash $HBR/backup-original/restaurar.sh"
[ "$BK" != "$HBR/backup-original" ] && echo "    Voltar so para a versao anterior:  sudo bash $BK/restaurar.sh"
echo "    Agora reinicie:  sudo reboot"

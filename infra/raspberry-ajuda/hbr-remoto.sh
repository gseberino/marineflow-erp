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
#!/usr/bin/env python3
# HBR Systems - conexao remota do Pi com o MarineFlow (agente hbr-remoto)
#
# O QUE FAZ
#   De minuto em minuto chama a funcao equipamento-remoto do MarineFlow com a MESMA
#   chave do botao de ajuda (WEBHOOK_TOKEN em ~/hbr/ajuda.conf). A cada 5 min manda o
#   estado completo (versoes, disco, memoria, temperatura, painel, Cerbo, Wi-Fi, erros).
#   Na resposta vem a fila de acoes; cada uma roda UMA vez, com prazo, e a saida volta
#   para o MarineFlow. Nenhuma porta aberta no Pi: e sempre o Pi que chama (funciona no 4G).
#
# ACOES (lista fechada + script avulso)
#   status, erros, logs, recarregar_painel, reiniciar, atualizar (instalador do
#   repositorio num commit fixo, conferido por sha256) e script (bash/sh/python3).
#
# CONFERENCIA
#   Cada acao traz conteudo_sha256: o hash do texto canonico (tipo, parametros, prazo,
#   validade). O agente recalcula e recusa se nao bater. Com EXIGIR_ASSINATURA="sim" em
#   /etc/hbr-remoto.conf, reiniciar/atualizar/script/recarregar_painel passam a exigir a
#   assinatura do dono sobre esse hash (passkey) - ainda nao implementada nesta versao,
#   entao com "sim" essas acoes sao recusadas. Padrao: "nao".
#
# Roda como root pelo systemd (hbr-remoto.service). Registro: journalctl -u hbr-remoto
import collections
import glob
import hashlib
import http.client
import json
import os
import re
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request

VERSAO = "remoto-1"
CONF = os.environ.get("HBR_REMOTO_CONF", "/etc/hbr-remoto.conf")
ESTADO = os.environ.get("HBR_REMOTO_ESTADO", "/var/lib/hbr-remoto")
RUN = os.environ.get("HBR_REMOTO_RUN", "/run/hbr-remoto")
TESTE = os.environ.get("HBR_REMOTO_TESTE") == "1"   # testes: nada de reboot, http local aceito

TIPOS = ("status", "erros", "logs", "recarregar_painel", "reiniciar", "atualizar", "script")
EXIGIRAO_ASSINATURA = ("recarregar_painel", "reiniciar", "atualizar", "script")
URL_DO_INSTALADOR = re.compile(r"^https://raw\.githubusercontent\.com/gseberino/marineflow-erp/[0-9a-f]{40}/infra/raspberry-ajuda/[A-Za-z0-9._-]+\.sh$")
SAIDA_INICIO = 64 * 1024
SAIDA_FIM = 136 * 1024
MEU_ARQUIVO = os.path.abspath(__file__)


def log(msg):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


def le_conf(caminho):
    """Arquivo KEY="valor" (o mesmo formato do ajuda.conf). Nunca executa nada."""
    out = {}
    try:
        with open(caminho, encoding="utf-8", errors="replace") as f:
            for linha in f:
                m = re.match(r'^\s*([A-Z_][A-Z0-9_]*)="([^"]*)"', linha)
                if m:
                    out[m.group(1)] = m.group(2)
    except OSError:
        pass
    return out


def config():
    c = le_conf(CONF)
    usuario = c.get("USUARIO", "")
    home = ""
    if usuario:
        try:
            import pwd
            home = pwd.getpwnam(usuario).pw_dir
        except (KeyError, ImportError):
            home = ""
    ajuda = c.get("AJUDA_CONF") or (os.path.join(home, "hbr", "ajuda.conf") if home else "")
    return {
        "url": c.get("URL", ""),
        "usuario": usuario,
        "home": home,
        "ajuda_conf": ajuda,
        "intervalo_min": max(2, int(c.get("INTERVALO_MINIMO", "3") or 3)),
        "exigir_assinatura": c.get("EXIGIR_ASSINATURA", "nao").strip().lower() == "sim",
    }


# ---------------------------------------------------------------------------------------
# Conferencia: o mesmo texto canonico de supabase/functions/_shared/remoto/acoes.ts

def json_canonico(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def texto_canonico(equipamento_id, acao):
    return "\n".join([
        "hbr-acao-v1", equipamento_id, acao["id"], acao["tipo"], json_canonico(acao.get("parametros") or {}),
        str(int(acao["tempo_limite_s"])), str(int(acao["expira_em_s"])),
    ])


def hash_da_acao(equipamento_id, acao):
    return hashlib.sha256(texto_canonico(equipamento_id, acao).encode("utf-8")).hexdigest()


def verificar_assinatura(acao):
    """Reservado para a assinatura do dono (passkey). Nesta versao nao ha chave publica
    instalada, entao nada passa quando a exigencia esta ligada."""
    return False


# ---------------------------------------------------------------------------------------
# HTTP com a conexao mantida aberta (menos dados no 4G)

class Conexao:
    def __init__(self, url):
        u = urllib.parse.urlsplit(url)
        if u.scheme != "https" and not (TESTE and u.scheme == "http"):
            raise ValueError("URL precisa ser https")
        self.esquema, self.host, self.porta = u.scheme, u.hostname, u.port
        self.caminho = u.path or "/"
        self.c = None

    def _abrir(self):
        if self.esquema == "https":
            self.c = http.client.HTTPSConnection(self.host, self.porta or 443, timeout=40,
                                                 context=ssl.create_default_context())
        else:
            self.c = http.client.HTTPConnection(self.host, self.porta or 80, timeout=40)

    def fechar(self):
        try:
            if self.c:
                self.c.close()
        finally:
            self.c = None

    def post(self, token, corpo):
        dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        cab = {"Authorization": "Bearer " + token, "Content-Type": "application/json",
               "User-Agent": "hbr-remoto/" + VERSAO}
        for tentativa in (1, 2):
            if self.c is None:
                self._abrir()
            try:
                self.c.request("POST", self.caminho, body=dados, headers=cab)
                r = self.c.getresponse()
                bruto = r.read(2 * 1024 * 1024)
                try:
                    j = json.loads(bruto.decode("utf-8")) if bruto else {}
                except ValueError:
                    j = {}
                if r.getheader("connection", "").lower() == "close":
                    self.fechar()
                return r.status, j
            except (OSError, http.client.HTTPException):
                self.fechar()
                if tentativa == 2:
                    raise
        raise OSError("sem resposta")


# ---------------------------------------------------------------------------------------
# Rodar comandos com prazo, guardando o inicio e o fim da saida

def rodar(cmd, prazo, usuario=None, cwd="/", entrada=None, env_extra=None):
    """Devolve (codigo, saida, cortada, estourou). codigo -1 = nao rodou."""
    if usuario:
        cmd = ["runuser", "-u", usuario, "--"] + cmd
    env = {"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8"}
    env["HOME"] = config()["home"] if usuario else "/root"
    if env_extra:
        env.update(env_extra)
    try:
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE if entrada is not None else subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=cwd, env=env,
                             start_new_session=True)
    except OSError as e:
        return -1, "nao consegui rodar: %s" % e, False, False
    inicio = bytearray()
    fim = collections.deque()
    estado = {"fim": 0, "cortada": False}

    def ler():
        while True:
            bloco = p.stdout.read(8192)
            if not bloco:
                break
            falta = SAIDA_INICIO - len(inicio)
            if falta > 0:
                inicio.extend(bloco[:falta])
                bloco = bloco[falta:]
            if bloco:
                fim.append(bloco)
                estado["fim"] += len(bloco)
                while estado["fim"] > SAIDA_FIM:
                    x = fim.popleft()
                    estado["fim"] -= len(x)
                    estado["cortada"] = True

    t = threading.Thread(target=ler, daemon=True)
    t.start()
    if entrada is not None:
        try:
            p.stdin.write(entrada)
            p.stdin.close()
        except OSError:
            pass
    estourou = False
    try:
        p.wait(timeout=prazo)
    except subprocess.TimeoutExpired:
        estourou = True
        for sinal in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.killpg(p.pid, sinal)
            except OSError:
                pass
            try:
                p.wait(timeout=5)
                break
            except subprocess.TimeoutExpired:
                continue
    t.join(timeout=5)
    try:
        p.stdout.close()
    except OSError:
        pass
    saida = bytes(inicio)
    if estado["cortada"]:
        saida += b"\n... (saida cortada no meio) ...\n"
    saida += b"".join(fim)
    texto = saida.decode("utf-8", errors="replace")
    if estourou:
        texto += "\n[prazo de %ss estourado: processo encerrado]" % prazo
    return (p.returncode if p.returncode is not None else -9), texto, estado["cortada"], estourou


def saida_de(cmd, prazo=5):
    try:
        r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=prazo)
        return r.stdout.decode("utf-8", errors="replace").strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def codigo_http(url, prazo=3):
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=prazo) as r:  # noqa: S310 (endereco da propria config)
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:  # noqa: BLE001
        return 0


# ---------------------------------------------------------------------------------------
# Estado do Pi

def ler(caminho):
    with open(caminho, encoding="utf-8", errors="replace") as f:
        return f.read()


def sha_curto(caminho):
    try:
        with open(caminho, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()[:12]
    except OSError:
        return None


def coletar_status():
    c = config()
    home, s = c["home"], {}
    hbr = os.path.join(home, "hbr") if home else ""
    ajuda = le_conf(c["ajuda_conf"]) if c["ajuda_conf"] else {}

    def tenta(nome, f):
        try:
            v = f()
            if v is not None:
                s[nome] = v
        except Exception as e:  # noqa: BLE001
            s[nome] = "erro: %s" % e

    s["hostname"] = socket.gethostname()
    s["hora"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")

    def versoes():
        v = {"agente": VERSAO}
        try:
            with open(os.path.join(home, "kiosk.sh"), encoding="utf-8", errors="replace") as f:
                m = re.search(r"\((v\d+)", f.read(400))
                v["ajuda"] = m.group(1) if m else None
        except OSError:
            v["ajuda"] = None
        v["arquivos"] = {n: sha_curto(p) for n, p in (
            ("servico.py", os.path.join(hbr, "servico.py")), ("painel.html", os.path.join(hbr, "painel.html")),
            ("enviar-ajuda.sh", os.path.join(hbr, "enviar-ajuda.sh")), ("hbr-acao", "/usr/local/sbin/hbr-acao"),
            ("hbr-remoto", MEU_ARQUIVO))}
        return v
    tenta("versoes", versoes)
    tenta("uptime_s", lambda: int(float(ler("/proc/uptime").split()[0])))
    tenta("carga", lambda: [float(x) for x in ler("/proc/loadavg").split()[:3]])
    tenta("temperatura_c", lambda: round(int(ler("/sys/class/thermal/thermal_zone0/temp")) / 1000, 1))

    def alimentacao():
        t = saida_de(["vcgencmd", "get_throttled"])
        if not t:
            return None
        valor = t.split("=")[-1]
        return "ok" if valor == "0x0" else "ALERTA %s (subtensao ou superaquecimento registrado)" % valor
    tenta("alimentacao", alimentacao)

    def disco():
        u = shutil.disk_usage("/")
        return {"usado_pct": round(u.used * 100 / u.total), "livre_mb": u.free // (1024 * 1024)}
    tenta("disco", disco)

    def memoria():
        m = {}
        for linha in ler("/proc/meminfo").splitlines():
            k, v = linha.split(":", 1)
            m[k] = int(v.split()[0]) // 1024
        return {"total_mb": m.get("MemTotal"), "livre_mb": m.get("MemAvailable")}
    tenta("memoria", memoria)
    tenta("kiosk_aberto", lambda: subprocess.run(["pgrep", "-f", "--", "--kiosk"], stdout=subprocess.DEVNULL).returncode == 0)
    tenta("servico_painel", lambda: codigo_http("http://127.0.0.1:8765/"))
    cerbo = ajuda.get("CERBO_URL") or "http://10.10.10.1/"
    tenta("cerbo", lambda: {"url": cerbo, "codigo": codigo_http(cerbo)})

    def internet():
        cod = codigo_http("http://connectivitycheck.gstatic.com/generate_204", 4)
        return "sim" if cod == 204 else ("nao" if cod == 0 else "rede pede login (%s)" % cod)
    tenta("internet", internet)

    def wifi():
        for linha in saida_de(["nmcli", "-t", "-f", "ACTIVE,SIGNAL,SSID", "dev", "wifi"]).splitlines():
            partes = linha.split(":", 2)
            if len(partes) == 3 and partes[0] == "yes":
                return {"ssid": partes[2].replace("\\:", ":"), "sinal": int(partes[1] or 0)}
        return {"ssid": None}
    tenta("wifi", wifi)
    tenta("ips", lambda: saida_de(["hostname", "-I"]))
    tenta("somente_leitura", lambda: any(l.split()[1] == "/" and l.split()[2] == "overlay" for l in ler("/proc/mounts").splitlines()))
    tenta("fila_ajuda", lambda: len(glob.glob(os.path.join(hbr, "fila", "*.txt"))) if hbr else None)
    tenta("manutencao", lambda: os.path.exists("/tmp/hbr-manutencao"))
    tenta("erros_recentes", lambda: [l[:200] for l in saida_de(
        ["journalctl", "-b", "-p", "err", "-n", "15", "--no-pager", "-o", "short-iso"], 8).splitlines()][-15:])
    return s


# ---------------------------------------------------------------------------------------
# As acoes

def sudo_usuario(c):
    return c["usuario"] if c["usuario"] and c["usuario"] != "root" else None


def acao_logs(p, prazo, c):
    n = str(int(p.get("linhas", 300)))
    fonte = p.get("fonte", "sistema")
    home = c["home"]
    if fonte == "sistema":
        cmd = ["journalctl", "-b", "-n", n, "--no-pager", "-o", "short-iso"]
    elif fonte == "erros":
        cmd = ["journalctl", "-b", "-p", "warning", "-n", n, "--no-pager", "-o", "short-iso"]
    elif fonte == "painel":
        cmd = ["tail", "-n", n, "/tmp/hbr-servico.log"]
    elif fonte == "envio":
        cmd = ["tail", "-n", n, os.path.join(home, "hbr", "envio.log")]
    elif fonte == "remoto":
        cmd = ["journalctl", "-u", "hbr-remoto", "-n", n, "--no-pager", "-o", "short-iso"]
    elif fonte == "kiosk":
        uid = saida_de(["id", "-u", c["usuario"]]) if c["usuario"] else ""
        if not uid.isdigit():
            return -1, "usuario do painel desconhecido", False, False
        cmd = ["journalctl", "-b", "_UID=" + uid, "-n", n, "--no-pager", "-o", "short-iso"]
    else:
        return -1, "fonte desconhecida", False, False
    return rodar(cmd, prazo)


def acao_atualizar(p, prazo, acao_id):
    url, esperado = p.get("url", ""), p.get("sha256", "")
    if not URL_DO_INSTALADOR.match(url) or not re.match(r"^[0-9a-f]{64}$", esperado):
        return -1, "url ou sha256 fora do formato aceito", False, False
    os.makedirs(RUN, mode=0o700, exist_ok=True)
    destino = os.path.join(RUN, "instalador-%s.sh" % acao_id)
    try:
        with urllib.request.urlopen(url, timeout=60) as r:  # noqa: S310 (so raw.githubusercontent, conferido acima)
            dados = r.read(5 * 1024 * 1024 + 1)
        if len(dados) > 5 * 1024 * 1024:
            return -1, "instalador maior que 5 MB", False, False
        recebido = hashlib.sha256(dados).hexdigest()
        if recebido != esperado:
            return -1, "sha256 nao confere (esperado %s, baixado %s): nada foi rodado" % (esperado, recebido), False, False
        with open(destino, "wb") as f:
            f.write(dados)
        os.chmod(destino, 0o700)
        cod, saida, cortada, estourou = rodar(["bash", destino] + list(p.get("argumentos") or []), prazo, cwd="/root",
                                              env_extra={"HBR_REMOTO_ACAO": acao_id})
        return cod, "sha256 conferido: %s\n%s" % (recebido, saida), cortada, estourou
    except Exception as e:  # noqa: BLE001
        return -1, "falhou ao baixar o instalador: %s" % e, False, False
    finally:
        try:
            os.remove(destino)
        except OSError:
            pass


def acao_script(p, prazo, acao_id, c):
    interprete = {"bash": ["bash"], "sh": ["sh"], "python3": ["python3", "-I"]}.get(p.get("interprete", "bash"))
    if not interprete:
        return -1, "interprete desconhecido", False, False
    usuario = sudo_usuario(c) if p.get("como") == "usuario" else None
    if p.get("como") == "usuario" and not usuario:
        return -1, "usuario do painel desconhecido", False, False
    os.makedirs(RUN, mode=0o711, exist_ok=True)
    fd, caminho = tempfile.mkstemp(prefix="script-%s-" % acao_id, dir=RUN)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(p.get("script", ""))
        if usuario:
            import pwd
            u = pwd.getpwnam(usuario)
            os.chown(caminho, u.pw_uid, u.pw_gid)
        os.chmod(caminho, 0o500)
        cwd = c["home"] if usuario and c["home"] else "/root"
        return rodar(interprete + [caminho], prazo, usuario=usuario, cwd=cwd, env_extra={"HBR_REMOTO_ACAO": acao_id})
    finally:
        try:
            os.remove(caminho)
        except OSError:
            pass


def executar(equipamento_id, acao, c):
    """Roda a acao e devolve o resultado (dict) e o que fazer depois ('reiniciar' ou None)."""
    agora_iso = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    inicio = time.monotonic()
    depois = None
    base = {"tipo": "resultado", "acao_id": acao.get("id"), "iniciado_em": agora_iso}

    def recusa(motivo):
        log("acao %s recusada: %s" % (acao.get("id"), motivo))
        return dict(base, status="recusada", erro=motivo, duracao_ms=0), None

    try:
        if acao.get("tipo") not in TIPOS:
            return recusa("tipo desconhecido")
        if hash_da_acao(equipamento_id, acao) != acao.get("conteudo_sha256"):
            return recusa("conteudo nao confere com o hash (acao alterada no caminho?)")
        if time.time() > 1735689600 and time.time() > int(acao["expira_em_s"]):
            return recusa("acao vencida")
        if c["exigir_assinatura"] and acao["tipo"] in EXIGIRAO_ASSINATURA and not verificar_assinatura(acao):
            return recusa("este Pi exige a assinatura do dono e a acao veio sem assinatura valida")
    except (KeyError, TypeError, ValueError) as e:
        return recusa("acao malformada: %s" % e)

    tipo, p, prazo = acao["tipo"], acao.get("parametros") or {}, int(acao["tempo_limite_s"])
    log("rodando acao %s (%s, prazo %ss)" % (acao["id"], tipo, prazo))
    if tipo == "status":
        cod, saida, cortada, estourou = 0, json.dumps(coletar_status(), ensure_ascii=False, indent=1), False, False
    elif tipo == "erros":
        cod, saida, cortada, estourou = rodar(["journalctl", "-p", "err", "--since", "-%dh" % int(p.get("horas", 24)),
                                              "-n", "1000", "--no-pager", "-o", "short-iso"], prazo)
    elif tipo == "logs":
        cod, saida, cortada, estourou = acao_logs(p, prazo, c)
    elif tipo == "recarregar_painel":
        cod, saida, cortada, estourou = rodar(["pkill", "-f", "--", "--kiosk"], prazo)
        saida = ("navegador do painel fechado; o kiosk reabre em ~2 s" if cod == 0
                 else "nenhum navegador do painel estava aberto (codigo %s)" % cod) + ("\n" + saida if saida else "")
    elif tipo == "reiniciar":
        cod, saida, cortada, estourou = 0, "reiniciando o Pi em seguida", False, False
        depois = "reiniciar"
    elif tipo == "atualizar":
        cod, saida, cortada, estourou = acao_atualizar(p, prazo, acao["id"])
        if cod == 0 and p.get("reiniciar") is True:
            depois = "reiniciar"
            saida += "\n[instalacao concluida: reiniciando o Pi]"
    else:  # script
        cod, saida, cortada, estourou = acao_script(p, prazo, acao["id"], c)

    r = dict(base, status="concluida" if cod == 0 and not estourou else "falhou", codigo_saida=cod, saida=saida,
             saida_cortada=cortada, duracao_ms=int((time.monotonic() - inicio) * 1000))
    if estourou:
        r["erro"] = "prazo de %ss estourado" % prazo
    log("acao %s terminou: %s (codigo %s)" % (acao["id"], r["status"], cod))
    return r, depois


# ---------------------------------------------------------------------------------------
# Resultados guardados ate o MarineFlow confirmar

def guardar_resultado(r):
    pasta = os.path.join(ESTADO, "resultados")
    os.makedirs(pasta, mode=0o700, exist_ok=True)
    final = os.path.join(pasta, "%s.json" % r["acao_id"])
    tmp = final + ".novo"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(r, f, ensure_ascii=False)
    os.replace(tmp, final)
    return final


def enviar_resultados(con, token):
    """True = nada ficou pendente."""
    for arq in sorted(glob.glob(os.path.join(ESTADO, "resultados", "*.json"))):
        try:
            with open(arq, encoding="utf-8") as f:
                r = json.load(f)
        except (OSError, ValueError):
            os.remove(arq)
            continue
        try:
            st, _ = con.post(token, r)
        except OSError as e:
            log("resultado %s nao enviado (%s): tento de novo" % (r.get("acao_id"), e))
            return False
        if 200 <= st < 300 or st in (400, 404, 409, 413):
            os.remove(arq)   # entregue, ou recusado de vez pelo MarineFlow
        else:
            log("resultado %s: MarineFlow respondeu %s, tento de novo" % (r.get("acao_id"), st))
            return False
    return True


def ler_token(c):
    t = le_conf(c["ajuda_conf"]).get("WEBHOOK_TOKEN", "") if c["ajuda_conf"] else ""
    return t if re.match(r"^[0-9A-Fa-f]{64}$", t) else ""


def sha_de_mim():
    return sha_curto(MEU_ARQUIVO)


def reiniciar_pi():
    log("reiniciando o Pi")
    if TESTE:
        open(os.path.join(ESTADO, "reiniciou"), "w").close()
        return
    subprocess.run(["systemctl", "reboot"])


def uma_rodada(con, c, token, equipamento_id, mandar_status):
    """Uma chamada de contato e as acoes que vierem. Devolve (espera_s, status_foi, equipamento_id)."""
    enviar_resultados(con, token)
    corpo = {"tipo": "contato", "agente": VERSAO}
    if mandar_status:
        corpo["status"] = coletar_status()
    st, j = con.post(token, corpo)
    if st == 401:
        log("MarineFlow respondeu 401: esta chave ainda nao esta cadastrada (ou o equipamento foi desativado)")
        return 300, False, equipamento_id
    if st != 200 or not j.get("ok"):
        log("contato: MarineFlow respondeu %s" % st)
        return (120 if st in (429,) or st >= 500 else 300), False, equipamento_id
    equipamento_id = j.get("equipamento_id") or equipamento_id
    for acao in j.get("acoes") or []:
        r, depois = executar(j.get("equipamento_id") or equipamento_id, acao, c)
        guardar_resultado(r)
        enviado = False
        for _ in range(6):
            try:
                if enviar_resultados(con, token):
                    enviado = True
                    break
            except OSError:
                pass
            time.sleep(5)
        if depois == "reiniciar":
            if not enviado:
                log("resultado guardado; vai junto na volta do reboot")
            reiniciar_pi()
            return 3600, mandar_status, equipamento_id
    espera = j.get("proximo_em_s", 60)
    espera = max(c["intervalo_min"], min(int(espera) if isinstance(espera, int) else 60, 600))
    return espera, mandar_status, equipamento_id


def principal():
    c = config()
    if not c["url"]:
        log("sem URL em %s" % CONF)
        sys.exit(2)
    con = Conexao(c["url"])
    proximo_status = 0.0
    erros = 0
    eu = sha_de_mim()
    log("hbr-remoto %s iniciado (%s)" % (VERSAO, c["url"]))
    while True:
        c = config()
        token = ler_token(c)
        if not token:
            log("sem WEBHOOK_TOKEN valido em %s: espero 5 min" % c["ajuda_conf"])
            time.sleep(300)
            continue
        mandar = time.monotonic() >= proximo_status
        try:
            espera, foi, _ = uma_rodada(con, c, token, None, mandar)
            erros = 0
            if foi:
                proximo_status = time.monotonic() + 300
        except (OSError, http.client.HTTPException, ValueError) as e:
            erros += 1
            espera = min(300, 10 * (2 ** min(erros, 5)))
            if erros in (1, 5) or erros % 20 == 0:
                log("sem contato com o MarineFlow (%s): tento em %ss" % (e, espera))
        # O instalador trocou este programa (acao atualizar): sai, e o systemd volta com o novo.
        if sha_de_mim() != eu:
            log("programa atualizado: reiniciando o agente")
            con.fechar()
            sys.exit(0)
        time.sleep(espera)


def teste_contato():
    """Uma chamada so, sem rodar acoes: para o instalador conferir o cadastro."""
    c = config()
    token = ler_token(c)
    if not token:
        print("SEM_CHAVE")
        return 3
    try:
        st, j = Conexao(c["url"]).post(token, {"tipo": "contato", "agente": VERSAO, "status": coletar_status()})
    except Exception as e:  # noqa: BLE001
        print("SEM_RESPOSTA %s" % e)
        return 2
    print("HTTP %s acoes_na_fila=%s" % (st, len(j.get("acoes") or [])))
    return 0 if st == 200 else 1


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--teste-contato":
        sys.exit(teste_contato())
    if len(sys.argv) > 1 and sys.argv[1] == "--status":
        print(json.dumps(coletar_status(), ensure_ascii=False, indent=1))
        sys.exit(0)
    principal()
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

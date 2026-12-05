#!/usr/bin/env python3
"""Testes do agente hbr-remoto contra um MarineFlow falso (HTTP local).

    sudo python3 infra/raspberry-ajuda/remoto/teste_agente.py

Precisa de root (o agente roda scripts como root e como o usuario do painel).
Nada aqui reinicia a maquina: HBR_REMOTO_TESTE=1 troca o reboot por um arquivo.
"""
import hashlib
import http.server
import importlib.util
import json
import os
import pwd
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest

AQUI = os.path.dirname(os.path.abspath(__file__))
EQ = "37da3ed0-8777-4779-8712-6215f88bc255"
TOKEN = "ab" * 32


class Falso(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    fila = []
    recebidos = []
    resposta_resultado = 200

    def do_POST(self):
        n = int(self.headers.get("Content-Length", "0"))
        corpo = json.loads(self.rfile.read(n))
        Falso.recebidos.append((self.headers.get("Authorization"), corpo))
        if self.headers.get("Authorization") != "Bearer " + TOKEN:
            st, j = 401, {"ok": False}
        elif corpo.get("tipo") == "contato":
            acoes, Falso.fila = Falso.fila, []
            st, j = 200, {"ok": True, "equipamento_id": EQ, "acoes": acoes, "proximo_em_s": 3 if acoes else 60,
                          "status_a_cada_s": 300}
        else:
            st, j = Falso.resposta_resultado, {"ok": True}
        dados = json.dumps(j).encode()
        self.send_response(st)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def log_message(self, *a):
        pass


def usuario_do_painel():
    for nome in ("hbrteste", "nobody"):
        try:
            return pwd.getpwnam(nome)
        except KeyError:
            continue
    raise unittest.SkipTest("sem usuario comum para testar")


class TesteAgente(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.geteuid() != 0:
            raise unittest.SkipTest("rode como root")
        cls.dir = tempfile.mkdtemp(prefix="hbr-remoto-teste-")
        cls.home = os.path.join(cls.dir, "home")
        os.makedirs(os.path.join(cls.home, "hbr"))
        u = usuario_do_painel()
        cls.usuario = u.pw_name
        with open(os.path.join(cls.home, "hbr", "ajuda.conf"), "w") as f:
            f.write('WEBHOOK_TOKEN="%s"\nCERBO_URL="http://127.0.0.1:9/"\n' % TOKEN)
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Falso)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.conf = os.path.join(cls.dir, "hbr-remoto.conf")
        cls.escrever_conf("nao")
        os.environ.update(HBR_REMOTO_CONF=cls.conf, HBR_REMOTO_ESTADO=os.path.join(cls.dir, "estado"),
                          HBR_REMOTO_RUN=os.path.join(cls.dir, "run"), HBR_REMOTO_TESTE="1")
        spec = importlib.util.spec_from_file_location("hbr_remoto", os.path.join(AQUI, "hbr-remoto.py"))
        cls.ag = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.ag)
        # o home do usuario de teste e o nosso diretorio temporario
        cls.ag_config = cls.ag.config

        def config():
            c = cls.ag_config()
            c["home"] = cls.home
            c["ajuda_conf"] = os.path.join(cls.home, "hbr", "ajuda.conf")
            return c
        cls.ag.config = config
        os.chmod(cls.dir, 0o755)

    @classmethod
    def escrever_conf(cls, exigir):
        with open(cls.conf, "w") as f:
            f.write('URL="http://127.0.0.1:%d/functions/v1/equipamento-remoto"\nUSUARIO="%s"\nEXIGIR_ASSINATURA="%s"\n'
                    % (cls.srv.server_address[1], cls.usuario, exigir))

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        shutil.rmtree(cls.dir, ignore_errors=True)

    def setUp(self):
        Falso.fila, Falso.recebidos, Falso.resposta_resultado = [], [], 200
        self.escrever_conf("nao")

    def acao(self, tipo, parametros, tempo=30, expira=None, n=1):
        a = {"id": "00000000-0000-4000-8000-%012d" % n, "tipo": tipo, "parametros": parametros,
             "tempo_limite_s": tempo, "expira_em_s": expira or int(time.time()) + 3600, "assinatura": None}
        a["conteudo_sha256"] = self.ag.hash_da_acao(EQ, a)
        return a

    def rodada(self, *acoes, status=False):
        Falso.fila = list(acoes)
        c = self.ag.config()
        con = self.ag.Conexao(c["url"])
        try:
            espera, _, _ = self.ag.uma_rodada(con, c, self.ag.ler_token(c), None, status)
        finally:
            con.fechar()
        return espera, [b for _, b in Falso.recebidos if b.get("tipo") == "resultado"]

    # ------------------------------------------------------------------
    def test_hash_igual_ao_do_marineflow(self):
        a = {"id": "00000000-0000-4000-8000-000000000001", "tipo": "script",
             "parametros": {"como": "root", "interprete": "bash", "script": "echo olá\nuptime"},
             "tempo_limite_s": 120, "expira_em_s": 1796420528}
        self.assertEqual(self.ag.hash_da_acao(EQ, a), "7b836cb004ac4c2f348e7bf5204b60635f75b66e756ac6f2e8542296ddcb37e2")

    def test_contato_sem_acoes_manda_status_e_respeita_intervalo(self):
        espera, res = self.rodada(status=True)
        self.assertEqual(espera, 60)
        self.assertEqual(res, [])
        contato = Falso.recebidos[0][1]
        self.assertEqual(contato["tipo"], "contato")
        for chave in ("uptime_s", "disco", "memoria", "versoes", "kiosk_aberto", "cerbo", "erros_recentes"):
            self.assertIn(chave, contato["status"])

    def test_script_root_volta_saida_e_codigo(self):
        _, res = self.rodada(self.acao("script", {"script": "echo oi; id -u; exit 3", "interprete": "bash", "como": "root"}))
        self.assertEqual(len(res), 1)
        self.assertEqual(res[0]["status"], "falhou")
        self.assertEqual(res[0]["codigo_saida"], 3)
        self.assertIn("oi\n0", res[0]["saida"])
        self.assertEqual(os.listdir(os.path.join(self.dir, "run")), [])   # script apagado

    def test_script_como_usuario_do_painel(self):
        _, res = self.rodada(self.acao("script", {"script": "id -un", "interprete": "sh", "como": "usuario"}))
        self.assertEqual(res[0]["status"], "concluida", res[0])
        self.assertEqual(res[0]["saida"].strip(), self.usuario)

    def test_script_python(self):
        _, res = self.rodada(self.acao("script", {"script": "print(6*7)", "interprete": "python3", "como": "root"}))
        self.assertEqual(res[0]["saida"].strip(), "42")

    def test_prazo_estourado_encerra(self):
        t0 = time.monotonic()
        _, res = self.rodada(self.acao("script", {"script": "echo antes; sleep 60", "interprete": "bash", "como": "root"}, tempo=2))
        self.assertLess(time.monotonic() - t0, 20)
        self.assertEqual(res[0]["status"], "falhou")
        self.assertIn("prazo de 2s", res[0]["erro"])
        self.assertIn("antes", res[0]["saida"])

    def test_saida_grande_e_cortada_no_meio(self):
        _, res = self.rodada(self.acao("script", {"script": "head -c 600000 /dev/zero | tr '\\0' x; echo; echo FIM",
                                                  "interprete": "bash", "como": "root"}))
        self.assertTrue(res[0]["saida_cortada"])
        self.assertLess(len(res[0]["saida"]), 210000)
        self.assertTrue(res[0]["saida"].rstrip().endswith("FIM"))

    def test_acao_alterada_e_recusada(self):
        a = self.acao("script", {"script": "echo ok", "interprete": "bash", "como": "root"})
        a["parametros"]["script"] = "rm -rf /tmp/nada"
        _, res = self.rodada(a)
        self.assertEqual(res[0]["status"], "recusada")
        self.assertIn("hash", res[0]["erro"])

    def test_acao_vencida_e_recusada(self):
        _, res = self.rodada(self.acao("status", {}, expira=int(time.time()) - 10))
        self.assertEqual(res[0]["status"], "recusada")

    def test_exigir_assinatura_recusa_script_mas_deixa_ler(self):
        self.escrever_conf("sim")
        _, res = self.rodada(self.acao("script", {"script": "echo x", "interprete": "bash", "como": "root"}, n=1),
                             self.acao("status", {}, n=2))
        self.assertEqual([r["status"] for r in res], ["recusada", "concluida"])

    def test_atualizar_so_aceita_repositorio_e_hash(self):
        _, res = self.rodada(self.acao("atualizar", {"url": "https://exemplo.com/x.sh", "sha256": "0" * 64,
                                                     "argumentos": [], "reiniciar": False}, tempo=60))
        self.assertEqual(res[0]["status"], "falhou")
        self.assertIn("fora do formato", res[0]["saida"])

    def test_reiniciar_manda_resultado_antes(self):
        marca = os.path.join(self.dir, "estado", "reiniciou")
        espera, res = self.rodada(self.acao("reiniciar", {}))
        self.assertEqual(res[0]["status"], "concluida")
        self.assertTrue(os.path.exists(marca))
        os.remove(marca)

    def test_resultado_fica_guardado_se_marineflow_falhar(self):
        Falso.resposta_resultado = 503
        self.ag.time.sleep = lambda s: None
        try:
            _, res = self.rodada(self.acao("logs", {"fonte": "painel", "linhas": 10}))
        finally:
            self.ag.time.sleep = time.sleep
        pasta = os.path.join(self.dir, "estado", "resultados")
        self.assertEqual(len(os.listdir(pasta)), 1)
        Falso.resposta_resultado = 200
        _, res2 = self.rodada()
        self.assertEqual(os.listdir(pasta), [])
        self.assertEqual(res2[-1]["acao_id"], res[0]["acao_id"])

    def test_chave_errada_espera_5_min(self):
        with open(os.path.join(self.home, "hbr", "ajuda.conf"), "w") as f:
            f.write('WEBHOOK_TOKEN="%s"\n' % ("cd" * 32))
        try:
            espera, _ = self.rodada()
        finally:
            with open(os.path.join(self.home, "hbr", "ajuda.conf"), "w") as f:
                f.write('WEBHOOK_TOKEN="%s"\n' % TOKEN)
        self.assertEqual(espera, 300)


class TesteInstalador(unittest.TestCase):
    def test_instala_e_remove_numa_pasta(self):
        if os.geteuid() != 0:
            raise unittest.SkipTest("rode como root")
        raiz = tempfile.mkdtemp(prefix="hbr-remoto-raiz-")
        try:
            env = dict(os.environ, HBR_REMOTO_RAIZ=raiz, SUDO_USER=usuario_do_painel().pw_name)
            inst = os.path.join(AQUI, "..", "hbr-remoto.sh")
            r = subprocess.run(["bash", inst], env=env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            agente = os.path.join(raiz, "usr/local/sbin/hbr-remoto")
            with open(agente, "rb") as a, open(os.path.join(AQUI, "hbr-remoto.py"), "rb") as b:
                self.assertEqual(hashlib.sha256(a.read()).hexdigest(), hashlib.sha256(b.read()).hexdigest())
            with open(os.path.join(raiz, "etc/hbr-remoto.conf")) as f:
                conf = f.read()
            self.assertIn('EXIGIR_ASSINATURA="nao"', conf)
            # reinstalar guarda o que foi mudado a mao
            with open(os.path.join(raiz, "etc/hbr-remoto.conf"), "w") as f:
                f.write(conf.replace('EXIGIR_ASSINATURA="nao"', 'EXIGIR_ASSINATURA="sim"'))
            subprocess.run(["bash", inst], env=env, check=True, capture_output=True)
            with open(os.path.join(raiz, "etc/hbr-remoto.conf")) as f:
                self.assertIn('EXIGIR_ASSINATURA="sim"', f.read())
            r = subprocess.run(["bash", inst, "remover"], env=env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0)
            self.assertFalse(os.path.exists(agente))
        finally:
            shutil.rmtree(raiz, ignore_errors=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)

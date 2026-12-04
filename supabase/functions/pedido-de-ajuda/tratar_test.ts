// O fluxo do pedido de ajuda com banco, Storage, WhatsApp e portão de mentira (em memória).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { hashDoToken, LIMITE_DA_FOTO } from "./logica.ts";
import type { Aviso, Equipamento, NovoPedido, PedidoGravado, Repositorio } from "./tratar.ts";
import { tratarPedido } from "./tratar.ts";
import { PORTAO_DESLIGADO, type Fala, type PortaoDaRodada } from "../_shared/uma-voz/registrar.ts";
import type { AvisoDaFonte } from "../_shared/uma-voz/portao.ts";
import type { SendResult, WhatsAppProvider } from "../_shared/whatsapp/types.ts";

const TOKEN = "0123456789abcdef".repeat(4);
const OUTRO = "f".repeat(64);
const DONO = { id: "u-dono", phone: "5547999990000" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);
const T0 = new Date("2026-12-04T19:22:08Z");

type Linha = PedidoGravado & NovoPedido & { erro: string | null; enviado_em: string | null };

class RepoFalso implements Repositorio {
  equipamentos = new Map<string, Equipamento & { ativo: boolean }>();
  pedidos: Linha[] = [];
  fotos = new Map<string, Uint8Array>();
  falharLeitura = false;
  falharUpload = false;
  private n = 0;

  equipamentoPorHash(hash: string) {
    if (this.falharLeitura) return Promise.reject(new Error("banco fora"));
    const e = this.equipamentos.get(hash);
    return Promise.resolve(e && e.ativo ? { id: e.id, nome: e.nome, cliente: e.cliente } : null);
  }
  private achar(eq: string, p: string): Linha | null {
    return this.pedidos.find((l) => l.equipamento_id === eq && l.pedido_id === p) ?? null;
  }
  pedidoExistente(eq: string, p: string) {
    const l = this.achar(eq, p);
    return Promise.resolve(l ? { ...l } : null);
  }
  aceitosDesde(eq: string, desde: Date) {
    const doEq = this.pedidos.filter((l) => l.equipamento_id === eq);
    const total = doEq.filter((l) => new Date(l.recebido_em) >= desde).length;
    const ultimo = doEq.map((l) => new Date(l.recebido_em)).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return Promise.resolve({ total, ultimo });
  }
  inserirPedido(p: NovoPedido) {
    if (this.achar(p.equipamento_id, p.pedido_id)) return Promise.resolve(null);
    const l: Linha = { ...p, id: `ped-${++this.n}`, status: "recebido", foto_path: null, tentativas: 1, erro: null, enviado_em: null };
    this.pedidos.push(l);
    return Promise.resolve({ ...l });
  }
  reservarTentativa(id: string, lidas: number, agora: Date) {
    const l = this.pedidos.find((x) => x.id === id)!;
    if (l.tentativas !== lidas || l.status === "enviado") return Promise.resolve(false);
    Object.assign(l, { tentativas: lidas + 1, ultima_tentativa_em: agora.toISOString(), status: "recebido" });
    return Promise.resolve(true);
  }
  gravarFoto(id: string, caminho: string) {
    this.pedidos.find((x) => x.id === id)!.foto_path = caminho;
    return Promise.resolve();
  }
  marcarEnviado(id: string, agora: Date, nota: string | null) {
    Object.assign(this.pedidos.find((x) => x.id === id)!, { status: "enviado", enviado_em: agora.toISOString(), erro: nota });
    return Promise.resolve();
  }
  marcarFalhou(id: string, erro: string) {
    const l = this.pedidos.find((x) => x.id === id)!;
    if (l.status !== "enviado") Object.assign(l, { status: "falhou", erro });
    return Promise.resolve();
  }
  subirFoto(caminho: string, bytes: Uint8Array) {
    if (this.falharUpload) return Promise.resolve(false);
    this.fotos.set(caminho, bytes);
    return Promise.resolve(true);
  }
  urlAssinada(caminho: string, segundos: number) {
    return Promise.resolve(this.fotos.has(caminho) ? `https://exemplo.invalid/assinada/${caminho}?s=${segundos}` : null);
  }
}

class WhatsAppFalso implements WhatsAppProvider {
  textos: Array<{ to: string; msg: string }> = [];
  imagens: Array<{ to: string; url: string; legenda?: string }> = [];
  respostaTexto: SendResult = { ok: true, providerMessageId: "m1" };
  respostaImagem: SendResult = { ok: true, providerMessageId: "m2" };
  travarTexto = false;
  constructor(private eventos: string[]) {}
  sendImage?: (to: string, url: string, legenda?: string) => Promise<SendResult> = (to, url, legenda) => {
    this.imagens.push({ to, url, legenda });
    return Promise.resolve(this.respostaImagem);
  };
  sendText(to: string, msg: string): Promise<SendResult> {
    this.eventos.push("texto");
    if (this.travarTexto) return new Promise(() => {});
    this.textos.push({ to, msg });
    return Promise.resolve(this.respostaTexto);
  }
  sendLink(): Promise<SendResult> {
    throw new Error("não usado");
  }
  sendDocument(): Promise<SendResult> {
    throw new Error("não usado");
  }
  checkNumberExists() {
    return Promise.resolve(true);
  }
  parseIncomingWebhook() {
    return null;
  }
}

class AvisoFalso implements Aviso {
  eventos: string[] = [];
  wa = new WhatsAppFalso(this.eventos);
  donoAtual: typeof DONO | null = DONO;
  donoLanca = false;
  providerLanca = false;
  modo: PortaoDaRodada["modo"] = null;
  falaDoPortao: Fala = { manda: true, cartao: false, acordou: null, decisao: "deixar" };
  perguntas: AvisoDaFonte[] = [];
  sombra: AvisoDaFonte[] = [];
  dono() {
    if (this.donoLanca) return Promise.reject(new Error("Falha ao ler o dono: fora"));
    return Promise.resolve(this.donoAtual);
  }
  portao(): Promise<PortaoDaRodada> {
    return Promise.resolve({ ...PORTAO_DESLIGADO, modo: this.modo });
  }
  perguntar(_phone: string, aviso: AvisoDaFonte) {
    this.eventos.push("perguntou");
    this.perguntas.push(aviso);
    return Promise.resolve(this.falaDoPortao);
  }
  registrarSombra(_phone: string, aviso: AvisoDaFonte) {
    this.eventos.push("sombra");
    this.sombra.push(aviso);
    return Promise.resolve();
  }
  provider() {
    if (this.providerLanca) throw new Error("EvolutionProvider: EVOLUTION_API_URL ausente");
    return this.wa;
  }
}

async function cenario() {
  const repo = new RepoFalso();
  repo.equipamentos.set(await hashDoToken(TOKEN), { id: "eq-1", nome: "Pi do Nelson", cliente: "Nelson", ativo: true });
  repo.equipamentos.set(await hashDoToken(OUTRO), { id: "eq-2", nome: "Pi velho", cliente: null, ativo: false });
  const aviso = new AvisoFalso();
  let agora = T0;
  const logs: string[] = [];
  const chamar = (req: Request) =>
    tratarPedido(req, {
      repo,
      aviso,
      agora: () => agora,
      log: (_n, m) => logs.push(m),
      prazos: { texto: 30, foto: 30, link: 30 },
    });
  return { repo, aviso, chamar, logs, avancar: (s: number) => (agora = new Date(agora.getTime() + s * 1000)) };
}

function pedido(campos: Record<string, string | Blob> = {}, token: string | null = TOKEN, metodo = "POST"): Request {
  const f = new FormData();
  const tudo: Record<string, string | Blob> = {
    pedido_id: "20261204-162208-c05cbf",
    cliente: "Cliente do formulário",
    equipamento: "hbr-pi-01",
    texto: "Motivo: sem energia\nBateria SOC 12%",
    ...campos,
  };
  for (const [k, v] of Object.entries(tudo)) {
    if (typeof v === "string") f.append(k, v);
    else f.append(k, v, "tela.png");
  }
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  return new Request("https://x.invalid/functions/v1/pedido-de-ajuda", { method: metodo, headers, body: metodo === "POST" ? f : undefined });
}

// ─── autenticação e formulário ───

Deno.test("401: sem token, token desconhecido ou equipamento inativo — nada é lido nem gravado", async () => {
  const { chamar, repo, aviso } = await cenario();
  for (const t of [null, "e".repeat(64), OUTRO, "curto"]) {
    const r = await chamar(pedido({}, t));
    assertEquals(r.status, 401, String(t));
    const corpo = await r.text();
    assert(!corpo.includes(TOKEN));
  }
  assertEquals(repo.pedidos.length, 0);
  assertEquals(aviso.wa.textos.length, 0);
});

Deno.test("405 fora do POST; 503 quando o banco não responde na autenticação", async () => {
  const { chamar, repo } = await cenario();
  assertEquals((await chamar(pedido({}, TOKEN, "GET"))).status, 405);
  repo.falharLeitura = true;
  assertEquals((await chamar(pedido())).status, 503);
});

Deno.test("400: pedido_id inválido ou corpo que não é formulário", async () => {
  const { chamar, repo } = await cenario();
  assertEquals((await chamar(pedido({ pedido_id: "a b" }))).status, 400);
  const json = new Request("https://x.invalid/", { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: "{}" });
  assertEquals((await chamar(json)).status, 400);
  assertEquals(repo.pedidos.length, 0);
});

Deno.test("413 só com foto grande; nada é gravado e o limite não conta", async () => {
  const { chamar, repo } = await cenario();
  const grande = new Uint8Array(LIMITE_DA_FOTO + 10);
  grande.set(PNG);
  assertEquals((await chamar(pedido({ foto: new Blob([grande], { type: "image/png" }) }))).status, 413);
  assertEquals(repo.pedidos.length, 0);
  // o Pi repete sem a foto, na hora: passa (o 413 não contou no limite)
  assertEquals((await chamar(pedido())).status, 200);
});

// ─── o caminho feliz ───

Deno.test("200: manda ao dono com o cabeçalho do banco e a tela por sendImage; grava enviado", async () => {
  const { chamar, repo, aviso } = await cenario();
  const r = await chamar(pedido({ foto: new Blob([PNG], { type: "image/png" }) }));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).ok, true);
  assertEquals(aviso.wa.textos.length, 1);
  assertEquals(aviso.wa.textos[0].to, DONO.phone);
  assert(aviso.wa.textos[0].msg.startsWith("🆘 *Pedido de ajuda do equipamento* — Nelson (Pi do Nelson)"));
  assertStringIncludes(aviso.wa.textos[0].msg, 'cliente "Cliente do formulário"');
  assertEquals(aviso.wa.imagens.length, 1);
  assertEquals(aviso.wa.imagens[0].url, "https://exemplo.invalid/assinada/eq-1/20261204-162208-c05cbf.png?s=600");
  assertEquals(repo.fotos.has("eq-1/20261204-162208-c05cbf.png"), true);
  const l = repo.pedidos[0];
  assertEquals([l.status, l.foto_path, l.erro, l.enviado_em], ["enviado", "eq-1/20261204-162208-c05cbf.png", null, T0.toISOString()]);
  assertEquals([l.cliente_informado, l.equipamento_informado], ["Cliente do formulário", "hbr-pi-01"]);
});

Deno.test("sem sendImage no provedor: a tela vai como link assinado de 7 dias", async () => {
  const { chamar, aviso } = await cenario();
  aviso.wa.sendImage = undefined;
  assertEquals((await chamar(pedido({ foto: new Blob([PNG], { type: "image/png" }) }))).status, 200);
  assertEquals(aviso.wa.textos.length, 2);
  assertStringIncludes(aviso.wa.textos[1].msg, `?s=${7 * 24 * 3600}`);
});

Deno.test("a imagem falhou depois do texto: cai no link e continua 200 (nunca reenvia o texto)", async () => {
  const { chamar, aviso, repo } = await cenario();
  aviso.wa.respostaImagem = { ok: false, error: "Media upload failed", retryable: true };
  assertEquals((await chamar(pedido({ foto: new Blob([PNG], { type: "image/png" }) }))).status, 200);
  assertEquals(aviso.wa.textos.length, 2);
  assertEquals(repo.pedidos[0].status, "enviado");
  assertStringIncludes(repo.pedidos[0].erro ?? "", "imagem: Media upload failed");
});

Deno.test("a tela não subiu: o pedido sai mesmo assim, dizendo que a tela não veio", async () => {
  const { chamar, aviso, repo } = await cenario();
  repo.falharUpload = true;
  assertEquals((await chamar(pedido({ foto: new Blob([PNG], { type: "image/png" }) }))).status, 200);
  assertStringIncludes(aviso.wa.textos[0].msg, "A tela não veio (não foi guardada)");
  assertEquals(aviso.wa.imagens.length, 0);
});

// ─── idempotência ───

Deno.test("repetição de um pedido já enviado: 200 sem mandar de novo e sem contar no limite", async () => {
  const { chamar, aviso, avancar } = await cenario();
  assertEquals((await chamar(pedido())).status, 200);
  avancar(5);
  const r = await chamar(pedido());
  assertEquals(r.status, 200);
  assertEquals((await r.json()).repetido, true);
  assertEquals(aviso.wa.textos.length, 1);
});

Deno.test("envio que falhou: 502 e 'falhou'; a repetição manda de novo (sem 429) e vira enviado", async () => {
  const { chamar, aviso, repo, avancar } = await cenario();
  aviso.wa.respostaTexto = { ok: false, error: "HTTP 530 do túnel", retryable: true };
  assertEquals((await chamar(pedido())).status, 502);
  assertEquals([repo.pedidos[0].status, repo.pedidos[0].erro], ["falhou", "HTTP 530 do túnel"]);
  // o Pi repete 10 s depois (dentro dos 2 min): a repetição não é barrada pelo limite
  avancar(10);
  aviso.wa.respostaTexto = { ok: true, providerMessageId: "m9" };
  assertEquals((await chamar(pedido())).status, 200);
  assertEquals([repo.pedidos.length, repo.pedidos[0].status, repo.pedidos[0].tentativas], [1, "enviado", 2]);
  assertEquals(aviso.wa.textos.length, 2);
});

Deno.test("envio que estourou o prazo: 502 (o Pi repete); a função não passa do prazo", async () => {
  const { chamar, aviso, repo } = await cenario();
  aviso.wa.travarTexto = true;
  assertEquals((await chamar(pedido())).status, 502);
  assertStringIncludes(repo.pedidos[0].erro ?? "", "tempo esgotado");
});

Deno.test("repetição enquanto a 1ª tentativa está em curso: 503 com Retry-After, sem mandar", async () => {
  const { chamar, aviso, repo, avancar } = await cenario();
  // a 1ª tentativa ficou 'recebido' (a função morreu no meio, ou ainda está mandando)
  await repo.inserirPedido({
    equipamento_id: "eq-1", pedido_id: "20261204-162208-c05cbf", cliente_informado: null, equipamento_informado: null,
    texto: "x", recebido_em: T0.toISOString(), ultima_tentativa_em: T0.toISOString(),
  });
  avancar(30);
  const r = await chamar(pedido());
  assertEquals(r.status, 503);
  assertEquals(r.headers.get("Retry-After"), "60");
  assertEquals(aviso.wa.textos.length, 0);
  // passados 90 s da tentativa parada, a repetição manda
  avancar(70);
  assertEquals((await chamar(pedido())).status, 200);
  assertEquals(aviso.wa.textos.length, 1);
});

// ─── limite ───

Deno.test("429: um a cada 2 min (Retry-After = o que falta) e 20 em 24 h (3600)", async () => {
  const { chamar, avancar, repo } = await cenario();
  assertEquals((await chamar(pedido({ pedido_id: "p0" }))).status, 200);
  avancar(30);
  const r = await chamar(pedido({ pedido_id: "p1" }));
  assertEquals(r.status, 429);
  assertEquals(r.headers.get("Retry-After"), "90");
  assertEquals(repo.pedidos.length, 1);
  for (let i = 1; i < 20; i++) {
    avancar(120);
    assertEquals((await chamar(pedido({ pedido_id: `p${i}` }))).status, 200, `p${i}`);
  }
  avancar(120);
  const cheio = await chamar(pedido({ pedido_id: "p20" }));
  assertEquals(cheio.status, 429);
  assertEquals(cheio.headers.get("Retry-After"), "3600");
});

// ─── o dono e o portão ───

Deno.test("sem dono, dono ilegível ou provedor sem configuração: 'falhou' e 503 (o Pi repete)", async () => {
  for (const ajuste of [
    (a: AvisoFalso) => (a.donoAtual = null),
    (a: AvisoFalso) => (a.donoLanca = true),
    (a: AvisoFalso) => (a.providerLanca = true),
  ]) {
    const { chamar, aviso, repo } = await cenario();
    ajuste(aviso);
    assertEquals((await chamar(pedido())).status, 503);
    assertEquals(repo.pedidos[0].status, "falhou");
    assertEquals(aviso.wa.textos.length, 0);
  }
});

Deno.test("voz desligada (ou portão ilegível): manda como sempre, sem perguntar nem registrar", async () => {
  const { chamar, aviso } = await cenario();
  assertEquals((await chamar(pedido())).status, 200);
  assertEquals(aviso.eventos, ["texto"]);
});

Deno.test("voz ligada: pergunta ao portão ANTES, com 'deixar', e manda", async () => {
  const { chamar, aviso } = await cenario();
  aviso.modo = "ligado";
  assertEquals((await chamar(pedido())).status, 200);
  assertEquals(aviso.eventos, ["perguntou", "texto"]);
  assertEquals(aviso.perguntas[0].destino, "deixar");
  assertEquals(aviso.perguntas[0].chave, "ajuda:eq-1:20261204-162208-c05cbf");
});

Deno.test("voz ligada: mesmo que o portão dissesse para guardar, o pedido de ajuda sai", async () => {
  const { chamar, aviso, logs } = await cenario();
  aviso.modo = "ligado";
  aviso.falaDoPortao = { manda: false, cartao: false, acordou: null, decisao: "guardar" };
  assertEquals((await chamar(pedido())).status, 200);
  assertEquals(aviso.wa.textos.length, 1);
  assert(logs.some((l) => l.includes("sai mesmo assim")));
});

Deno.test("voz em sombra: registra DEPOIS de mandar, e só quando saiu", async () => {
  const { chamar, aviso } = await cenario();
  aviso.modo = "sombra";
  assertEquals((await chamar(pedido())).status, 200);
  assertEquals(aviso.eventos, ["texto", "sombra"]);
  const outro = await cenario();
  outro.aviso.modo = "sombra";
  outro.aviso.wa.respostaTexto = { ok: false, error: "x", retryable: true };
  assertEquals((await outro.chamar(pedido())).status, 502);
  assertEquals(outro.aviso.sombra.length, 0);
});

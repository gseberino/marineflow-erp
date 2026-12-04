import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  avisoDoPedidoDeAjuda, cabecalho, caminhoDaFoto, comPrazo, decidirLimite, decidirRepeticao, erroParaGravar, hashDoToken,
  horaDeBrasilia, LIMITE_DA_FOTO, LIMITE_DA_MENSAGEM, LIMITE_DO_TEXTO, linhasChave, montarMensagem, respostaDoLimite,
  tokenDoCabecalho, validarFormulario,
} from "./logica.ts";
import { falaDoPortao } from "../_shared/uma-voz/registrar.ts";

const TOKEN = "a".repeat(64);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function formulario(campos: Record<string, string | Blob>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) {
    if (typeof v === "string") f.append(k, v);
    else f.append(k, v, "tela.png");
  }
  return f;
}

// ─── token ───

Deno.test("tokenDoCabecalho: só 'Bearer <64 hex>'", () => {
  assertEquals(tokenDoCabecalho(`Bearer ${TOKEN}`), TOKEN);
  assertEquals(tokenDoCabecalho(`bearer   ${TOKEN}  `), TOKEN);
  assertEquals(tokenDoCabecalho(null), null);
  assertEquals(tokenDoCabecalho(""), null);
  assertEquals(tokenDoCabecalho(TOKEN), null);
  assertEquals(tokenDoCabecalho(`Bearer ${TOKEN}0`), null);
  assertEquals(tokenDoCabecalho(`Bearer ${"g".repeat(64)}`), null);
  assertEquals(tokenDoCabecalho(`Basic ${TOKEN}`), null);
  assertEquals(tokenDoCabecalho(`Bearer ${TOKEN} extra`), null);
});

Deno.test("hashDoToken: sha256 em hex minúsculo do texto exato (vetor conhecido)", async () => {
  // sha256("abc") — vetor do FIPS 180-2
  assertEquals(await hashDoToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const h = await hashDoToken(TOKEN);
  assert(/^[0-9a-f]{64}$/.test(h));
  // sem quebra de linha: o mesmo token com \n é outro hash
  assert(h !== await hashDoToken(`${TOKEN}\n`));
});

// ─── formulário ───

Deno.test("validarFormulario: pedido_id fora do padrão = 400", async () => {
  for (const id of ["", "a b", "x".repeat(65), "ação", "../etc", "a/b"]) {
    const v = await validarFormulario(formulario({ pedido_id: id, texto: "oi" }));
    assertEquals(v.ok ? 0 : v.status, 400, id);
  }
  const sem = await validarFormulario(formulario({ texto: "oi" }));
  assertEquals(sem.ok ? 0 : sem.status, 400);
});

Deno.test("validarFormulario: o pedido do Pi passa, com os campos limpos", async () => {
  const v = await validarFormulario(formulario({
    pedido_id: "20261204-162208-c05cbf",
    cliente: "  Nelson\u0007 ",
    equipamento: "hbr-pi-01",
    texto: "Motivo: sem energia\r\nBateria: 11.2 V",
  }));
  assert(v.ok);
  assertEquals(v.pedido.pedidoId, "20261204-162208-c05cbf");
  assertEquals(v.pedido.cliente, "Nelson");
  assertEquals(v.pedido.equipamento, "hbr-pi-01");
  assertEquals(v.pedido.texto, "Motivo: sem energia\nBateria: 11.2 V");
  assertEquals(v.pedido.textoCortado, false);
  assertEquals(v.pedido.foto, null);
  assertEquals(v.pedido.fotoIgnorada, null);
});

Deno.test("validarFormulario: texto acima de ~20 KB é cortado, não recusado", async () => {
  const v = await validarFormulario(formulario({ pedido_id: "p1", texto: "x".repeat(LIMITE_DO_TEXTO + 500) }));
  assert(v.ok);
  assertEquals(v.pedido.texto.length, LIMITE_DO_TEXTO);
  assertEquals(v.pedido.textoCortado, true);
});

Deno.test("validarFormulario: PNG aceito; acima de 5 MB = 413", async () => {
  const ok = await validarFormulario(formulario({ pedido_id: "p1", foto: new Blob([PNG], { type: "image/png" }) }));
  assert(ok.ok && ok.pedido.foto !== null);
  const grande = new Uint8Array(LIMITE_DA_FOTO + 1);
  grande.set(PNG);
  const v = await validarFormulario(formulario({ pedido_id: "p1", foto: new Blob([grande], { type: "image/png" }) }));
  assertEquals(v.ok ? 0 : v.status, 413);
});

Deno.test("validarFormulario: foto que não é PNG segue sem ela (nunca 413, nunca 4xx)", async () => {
  const jpeg = await validarFormulario(formulario({ pedido_id: "p1", foto: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49])], { type: "image/jpeg" }) }));
  assert(jpeg.ok && jpeg.pedido.foto === null && jpeg.pedido.fotoIgnorada === "não é um PNG");
  // PNG com tipo genérico: vale a assinatura
  const generico = await validarFormulario(formulario({ pedido_id: "p1", foto: new Blob([PNG], { type: "application/octet-stream" }) }));
  assert(generico.ok && generico.pedido.foto !== null && generico.pedido.fotoIgnorada === null);
  const falso = await validarFormulario(formulario({ pedido_id: "p1", foto: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }) }));
  assert(falso.ok && falso.pedido.foto === null && falso.pedido.fotoIgnorada === "não é um PNG");
  const vazia = await validarFormulario(formulario({ pedido_id: "p1", foto: new Blob([], { type: "image/png" }) }));
  assert(vazia.ok && vazia.pedido.foto === null && vazia.pedido.fotoIgnorada === null);
});

Deno.test("caminhoDaFoto: <equipamento>/<pedido_id>.png", () => {
  assertEquals(caminhoDaFoto("e-1", "20261204-162208-c05cbf"), "e-1/20261204-162208-c05cbf.png");
});

// ─── limite ───

Deno.test("decidirLimite: 1 a cada 2 min, com os segundos que faltam", () => {
  const agora = new Date("2026-12-04T19:00:00Z");
  assertEquals(decidirLimite({ ultimoAceitoEm: null, aceitosEm24h: 0, agora }), { ok: true });
  assertEquals(decidirLimite({ ultimoAceitoEm: new Date(agora.getTime() - 30_000), aceitosEm24h: 1, agora }),
    { ok: false, retryAfter: 90, motivo: "intervalo" });
  assertEquals(decidirLimite({ ultimoAceitoEm: new Date(agora.getTime() - 119_500), aceitosEm24h: 1, agora }),
    { ok: false, retryAfter: 1, motivo: "intervalo" });
  // relógio adiantado no banco: nunca mais de 120
  assertEquals(decidirLimite({ ultimoAceitoEm: new Date(agora.getTime() + 5_000), aceitosEm24h: 1, agora }),
    { ok: false, retryAfter: 120, motivo: "intervalo" });
  assertEquals(decidirLimite({ ultimoAceitoEm: new Date(agora.getTime() - 120_000), aceitosEm24h: 1, agora }), { ok: true });
});

Deno.test("decidirLimite: 20 em 24 h = 429 com Retry-After 3600", () => {
  const agora = new Date("2026-12-04T19:00:00Z");
  const antigo = new Date(agora.getTime() - 3600_000);
  assertEquals(decidirLimite({ ultimoAceitoEm: antigo, aceitosEm24h: 19, agora }), { ok: true });
  assertEquals(decidirLimite({ ultimoAceitoEm: antigo, aceitosEm24h: 20, agora }), { ok: false, retryAfter: 3600, motivo: "dia" });
});

Deno.test("respostaDoLimite: 429 com Retry-After", async () => {
  const r = respostaDoLimite({ ok: false, retryAfter: 42, motivo: "intervalo" });
  assertEquals(r.status, 429);
  assertEquals(r.headers.get("Retry-After"), "42");
  assertEquals((await r.json()).ok, false);
});

// ─── repetição ───

Deno.test("decidirRepeticao: enviado não manda de novo; falhou tenta; em curso espera", () => {
  const agora = new Date("2026-12-04T19:00:00Z");
  assertEquals(decidirRepeticao({ status: "enviado", ultimaTentativaEm: agora, agora }), "ja_enviado");
  assertEquals(decidirRepeticao({ status: "falhou", ultimaTentativaEm: new Date(agora.getTime() - 300_000), agora }), "tentar_de_novo");
  assertEquals(decidirRepeticao({ status: "falhou", ultimaTentativaEm: null, agora }), "tentar_de_novo");
  // 'falhou' terminou: mesmo logo depois, tenta de novo (não é "em curso")
  assertEquals(decidirRepeticao({ status: "falhou", ultimaTentativaEm: new Date(agora.getTime() - 5_000), agora }), "tentar_de_novo");
  assertEquals(decidirRepeticao({ status: "recebido", ultimaTentativaEm: new Date(agora.getTime() - 10_000), agora }), "em_curso");
  // 'recebido' parado (a função morreu no meio): depois de 90 s tenta de novo
  assertEquals(decidirRepeticao({ status: "recebido", ultimaTentativaEm: new Date(agora.getTime() - 91_000), agora }), "tentar_de_novo");
});

// ─── mensagem ───

Deno.test("linhasChave: o motivo e até 4 linhas-chave", () => {
  const r = linhasChave("Relatório HBR\nMotivo: sem energia na cozinha\nBateria SOC 23%\nTensão 11,9 V\nInversor: alarme overload\nfoo\nSolar 0 W\nGerador parado");
  assertEquals(r.motivo, "sem energia na cozinha");
  assertEquals(r.chave, ["Bateria SOC 23%", "Tensão 11,9 V", "Inversor: alarme overload", "Solar 0 W"]);
  assertEquals(linhasChave("nada aqui").motivo, null);
});

Deno.test("horaDeBrasilia: UTC−3", () => {
  assertEquals(horaDeBrasilia(new Date("2026-12-04T19:22:08Z")), "04/12 16:22");
  assertEquals(horaDeBrasilia(new Date("2026-12-05T01:05:00Z")), "04/12 22:05");
});

Deno.test("cabecalho: cliente e nome do BANCO", () => {
  assertEquals(cabecalho("Pi do Nelson", "Nelson"), "🆘 *Pedido de ajuda do equipamento* — Nelson (Pi do Nelson)");
  assertEquals(cabecalho("Pi do Nelson", null), "🆘 *Pedido de ajuda do equipamento* — Pi do Nelson");
});

Deno.test("montarMensagem: cabeçalho do banco, o que o Pi informou no corpo, foto e corte", () => {
  const base = {
    nome: "Pi do Nelson",
    cliente: "Nelson",
    pedidoId: "20261204-162208-c05cbf",
    recebidoEm: new Date("2026-12-04T19:22:08Z"),
    clienteInformado: "Outro Cliente",
    equipamentoInformado: "hbr-pi-01",
    texto: "Motivo: sem energia\nBateria 11.2 V\n\nlinha qualquer",
    textoCortado: false,
    foto: "segue" as const,
  };
  const m = montarMensagem(base);
  assert(m.startsWith("🆘 *Pedido de ajuda do equipamento* — Nelson (Pi do Nelson)\nMotivo: sem energia\n• Bateria 11.2 V\n"));
  assertStringIncludes(m, "Pedido 20261204-162208-c05cbf · 04/12 16:22");
  assertStringIncludes(m, 'Informado pelo Pi: cliente "Outro Cliente", equipamento "hbr-pi-01"');
  assertStringIncludes(m, "A tela segue logo abaixo");
  assert(m.endsWith("— Relatório —\nMotivo: sem energia\nBateria 11.2 V\n\nlinha qualquer"));

  const longo = montarMensagem({ ...base, texto: "Motivo: x\n" + "y".repeat(10_000), foto: "nenhuma" });
  assertEquals(longo.length <= LIMITE_DA_MENSAGEM, true);
  assert(longo.endsWith("[… relatório cortado: o texto inteiro está no sistema]"));

  const cortadoNaEntrada = montarMensagem({ ...base, texto: "Motivo: x", textoCortado: true });
  assertStringIncludes(cortadoNaEntrada, "relatório cortado");

  const semFoto = montarMensagem({ ...base, foto: "ignorada", fotoIgnorada: "não é um PNG" });
  assertStringIncludes(semFoto, "A tela não veio (não é um PNG)");
  assertStringIncludes(montarMensagem({ ...base, texto: "" }), "Motivo: não informado");
});

// ─── portão ───

Deno.test("avisoDoPedidoDeAjuda: destino 'deixar' — o portão nunca guarda nem cala", () => {
  const a = avisoDoPedidoDeAjuda({ equipamentoId: "e-1", pedidoId: "p-1", texto: "oi" });
  assertEquals(a.destino, "deixar");
  assertEquals(a.chave, "ajuda:e-1:p-1");
  assertEquals(a.fonte, "pedido_de_ajuda");
  // as respostas possíveis do portão para 'deixar' mandam: a primeira, a repetição e o portão ilegível
  assertEquals(falaDoPortao({ ok: true, decisao: "deixar" }).manda, true);
  assertEquals(falaDoPortao({ ok: true, decisao: "repetido", antes: "deixar" }).manda, true);
  assertEquals(falaDoPortao(null).manda, true);
  assertEquals(falaDoPortao({ ok: false, erro: "x" }).manda, true);
});

// ─── utilidades ───

Deno.test("erroParaGravar: sem Bearer nem sequência longa, até 500", () => {
  const e = erroParaGravar(new Error(`falhou Bearer ${TOKEN} e ${"b".repeat(50)}`));
  assert(!e.includes(TOKEN) && !e.includes("b".repeat(50)));
  assertStringIncludes(e, "Bearer <oculto>");
  assertEquals(erroParaGravar("x".repeat(30) + " ".repeat(10) + "y".repeat(39)).length <= 500, true);
  assertEquals(erroParaGravar(""), "erro desconhecido");
});

Deno.test("comPrazo: devolve o valor, ou null quando estoura", async () => {
  assertEquals(await comPrazo(Promise.resolve(1), 50), 1);
  let t: ReturnType<typeof setTimeout> | undefined;
  const lenta = new Promise((r) => {
    t = setTimeout(() => r(2), 200);
  });
  assertEquals(await comPrazo(lenta, 10), null);
  clearTimeout(t);
});

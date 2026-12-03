// A rotina do lembrete antes do vencimento (dono, 26/11/2026: "2. A"), pelo texto da fonte (importar index.ts subiria o
// servidor da função). O que se protege: os LEMBRETES não vão ao cliente (só perguntam ao dono) — a única saída ao cliente
// sem "sim" é a RÉGUA de cobrança que o dono ligou (02/12/2026), por rodarReguas, com interruptor próprio; antes das 09:30
// volta sem ler o banco (janela da manhã); o dia útil e o interruptor valem; com a voz única, o registro no portão vem
// depois de perguntar; o cabeçalho aponta a migration do horário.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";

const fonte = await Deno.readTextFile(new URL("./index.ts", import.meta.url));

Deno.test("os lembretes não vão ao cliente: a rotina não chama o whatsapp-send nem o envio antigo (a régua é à parte)", () => {
  assertEquals(fonte.includes("whatsapp-send"), false);
  assertEquals(fonte.includes("enviarLembrete"), false);
  assertEquals(fonte.includes('origem: "sistema"'), false);
  assertStringIncludes(fonte, "const ids = await pedirSimAoDono(");
});

Deno.test("antes das 09:30 a rodada volta (fora_da_janela) antes de criar o cliente do banco; dry passa", () => {
  const guarda = fonte.indexOf("if (!dry && !soRegua && !depoisDaJanelaDaManha(agora)) return jr({ ok: true, fora_da_janela: true });");
  assert(guarda > 0, "falta a guarda da janela da manhã");
  assert(guarda < fonte.indexOf("const admin = createClient("), "a guarda vem antes de qualquer leitura");
});

Deno.test("interruptores, modo de teste sem número e dia útil antes de propor (vencimento, promessa e sinal)", () => {
  const propor = Math.min(fonte.indexOf("await proporLembretesDeVencimento("), fonte.indexOf("await proporLembretesDePromessa("), fonte.indexOf("await proporLembretesDoSinal("));
  for (const trecho of [
    "const vencimentoLigado = ligado(settings.lembrete_vencimento_ativo);",
    "const promessaLigada = ligado(settings.lembrete_promessa_ativo);",
    "const sinalLigado = ligado(settings.lembrete_sinal_ativo);",
    "if (!vencimentoLigado && !promessaLigada && !sinalLigado && !reguaLigada) return jr({ ok: true, desligado: true });",
    "if (modoDeTesteSemNumero(settings))", 'admin.rpc("agenda_dia_util"',
  ]) {
    const i = fonte.indexOf(trecho);
    assert(i > 0 && i < propor, trecho);
  }
});

Deno.test("a régua: interruptor próprio, depois do modo de teste e do dia útil, antes dos pedidos; erro dela vai ao registro e não derruba", () => {
  const regua = fonte.indexOf("regua = await rodarReguas(admin, { agora, hoje, settings, dono, dry, soComHorario: soRegua });");
  assert(regua > 0, "a rodada da régua");
  assertStringIncludes(fonte, "const reguaLigada = ligado(settings[CHAVE_DO_INTERRUPTOR_DA_REGUA]);");
  assert(fonte.indexOf("if (modoDeTesteSemNumero(settings))") < regua, "modo de teste sem número antes");
  assert(fonte.indexOf('admin.rpc("agenda_dia_util"') < regua, "dia útil antes");
  assert(regua < fonte.indexOf("await proporLembretesDeVencimento("), "antes dos pedidos");
  assert(regua < fonte.indexOf("if (ocupado.ocupado)"), "dono ocupado não segura a régua");
  assertStringIncludes(fonte, 'action: "regua_cobranca"');
});

Deno.test("as rodadas das 9h, 13h e 17h (?so_regua=1): só a régua — interruptor, modo de teste e dia útil valem; volta antes dos pedidos", () => {
  assertStringIncludes(fonte, 'const soRegua = url.searchParams.get("so_regua") === "1";');
  const desligada = fonte.indexOf("if (soRegua && !reguaLigada) return jr({ ok: true, so_regua: true, desligado: true });");
  const volta = fonte.indexOf("if (soRegua) return jr({ ok: true, so_regua: true, dry, hoje, regua: reguaResumo });");
  const regua = fonte.indexOf("regua = await rodarReguas(");
  assert(desligada > 0 && desligada < regua, "o interruptor da régua antes");
  assert(fonte.indexOf("if (modoDeTesteSemNumero(settings))") < regua && fonte.indexOf('admin.rpc("agenda_dia_util"') < regua);
  assert(volta > regua && volta < fonte.indexOf("await proporLembretesDeVencimento("), "volta antes de qualquer pedido ao dono");
  assertStringIncludes(fonte, "migration 20270304100100");
});

Deno.test("uma pergunta por vez: dono ocupado adia antes de criar pendência", () => {
  const ocupado = fonte.indexOf("if (ocupado.ocupado)");
  assert(ocupado > 0 && ocupado < fonte.indexOf("const ids = await pedirSimAoDono("));
});

Deno.test("voz única: o registro no portão vem depois de perguntar ao dono, com o modo das configurações", () => {
  const perguntou = fonte.indexOf("const ids = await pedirSimAoDono(");
  const registro = fonte.indexOf("await registrarNoPortao(admin, portaoDasConfiguracoes(settings).modo");
  assert(perguntou > 0 && registro > perguntou, "registra depois de perguntar");
  assertStringIncludes(fonte, "avisoDosLembretesDeVencimento(hoje, agora, ids.length");
});

Deno.test("o cabeçalho diz 10:40 e 15:40 e aponta a migration do cron", () => {
  assertStringIncludes(fonte, "às 10:40 e às 15:40 de Brasília");
  assertStringIncludes(fonte, "20270302100000");
});

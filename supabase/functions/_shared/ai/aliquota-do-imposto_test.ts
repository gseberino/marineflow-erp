// A alíquota do imposto no prompt é a do botão da tela (revisão do conserto "imposto", 01/12/2026). Antes o prompt
// dizia "ISS: 5%" (app_settings.iss_rate_pct) e o botão aplicava 6% (os_aliquota_do_imposto): dois totais diferentes
// para o mesmo "aplique o imposto". Dado sintético.
// Rodar com:
//   deno test --allow-all --no-check --node-modules-dir=none supabase/functions/_shared/ai/aliquota-do-imposto_test.ts
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CHAVE_DA_ALIQUOTA, juntarAliquotaDoImposto, linhaDoImpostoNoPrompt } from "./aliquota-do-imposto.ts";
import { buildSystemBlocks } from "./prompt.ts";

const textoDoPrompt = (settings: Record<string, string>) =>
  buildSystemBlocks(settings, { userName: "Dono", userRole: "admin" }).map((b) => b.text).join("\n");

Deno.test("o prompt cita a alíquota da RPC (6%), não o iss_rate_pct (5%)", async () => {
  const chamadas: string[] = [];
  const sb = { rpc: (nome: string) => { chamadas.push(nome); return Promise.resolve({ data: 6, error: null }); } };
  const settings: Record<string, string> = { iss_rate_pct: "5" };
  await juntarAliquotaDoImposto(sb, settings);
  assertEquals(chamadas, ["os_aliquota_do_imposto"]);
  const texto = textoDoPrompt(settings);
  assertStringIncludes(texto, "Imposto padrão do orçamento: 6% (a mesma alíquota do botão");
  assertStringIncludes(texto, "Incide sobre subtotal − desconto, peças incluídas");
  assert(!/ISS:\s*5%/.test(texto), "o prompt ainda cita o ISS de 5%");
});

Deno.test("alíquota com casas decimais sai com vírgula", () => {
  assertStringIncludes(linhaDoImpostoNoPrompt({ [CHAVE_DA_ALIQUOTA]: "5.5" }), "5,5%");
});

Deno.test("RPC falhou, deu nulo ou lançou: sem a chave, e o prompt manda perguntar o %", async () => {
  for (const sb of [
    { rpc: () => Promise.resolve({ data: null, error: { message: "permission denied" } }) },
    { rpc: () => Promise.resolve({ data: null, error: null }) },
    { rpc: () => Promise.reject(new Error("rede")) },
  ]) {
    const settings: Record<string, string> = { iss_rate_pct: "5" };
    await juntarAliquotaDoImposto(sb, settings);
    assertEquals(CHAVE_DA_ALIQUOTA in settings, false);
    assertStringIncludes(textoDoPrompt(settings), "sem alíquota cadastrada — pergunte o % ao usuário");
  }
});

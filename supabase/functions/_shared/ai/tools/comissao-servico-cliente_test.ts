// Comissão pelo nome do cliente e em lote (04/12/2026, aprovado pelo dono: "Pode seguir assim"). As frases dele:
//   "OS do Jorge, serviço do ar condicionado, feito pelo Alex, 20%"
//   "OS do Robson, serviço das baterias, 400 reais"
// O modelo transforma a frase nos campos (cliente, servico, comissionado, percentual/valor); aqui se prova o que o sistema
// faz com eles: acha a OS certa pelo serviço, pergunta quando há mais de uma (número, data, barco) e lança o lote com um
// SIM só. Banco falso em memória, sem rede; dados inventados.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bancoFalso, ctxDe, type Linha } from "./banco-falso-fakes_test.ts";
import {
  comissaoServicoTools, escolherOsDoCliente, lancamentosDoPedido, loteDito, resumirLancamentoDaComissao, rotuloDaCandidata,
  type OsCandidata,
} from "./comissao-servico.ts";
import { ASSUNTO_DAS_ACOES, mesmoAssunto } from "../assunto.ts";

const lancar = comissaoServicoTools.find((t) => t.name === "lancar_comissao_servico")!;

const OS129 = "11111111-1111-4111-8111-000000000129";
const OS131 = "11111111-1111-4111-8111-000000000131";
const OS140 = "11111111-1111-4111-8111-000000000140";
const OS150 = "11111111-1111-4111-8111-000000000150";

function banco(extra: { os?: Linha[]; servicos?: Linha[] } = {}) {
  const lancadas: Linha[] = [];
  const b = bancoFalso(
    {
      payees: [
        { id: "p-alex", name: "Alex Gonçalves Machado", phone: "47999990001", kind: "prestador", active: true },
        { id: "p-roberto", name: "Roberto Daniel", phone: "47999990002", kind: "prestador", active: true },
      ],
      clients: [
        { id: "c-jorge", name: "Jorge Silva", display_name: null },
        { id: "c-robson", name: "Robson Lima", display_name: null },
      ],
      vessels: [{ id: "v-azul", name: "Lancha Azul" }],
      service_orders: [
        { id: OS129, service_order_number: "OS-00129", status: "completed", client_id: "c-jorge", vessel_id: "v-azul",
          check_out_at: "2026-11-10T18:00:00Z", created_at: "2026-11-01T12:00:00Z", clients: { name: "Jorge Silva" }, vessels: { name: "Lancha Azul" } },
        { id: OS131, service_order_number: "OS-00131", status: "in_progress", client_id: "c-jorge", vessel_id: null,
          check_out_at: null, created_at: "2026-11-20T12:00:00Z", clients: { name: "Jorge Silva" }, vessels: null },
        { id: OS140, service_order_number: "OS-00140", status: "completed", client_id: "c-robson", vessel_id: null,
          check_out_at: "2026-11-25T18:00:00Z", created_at: "2026-11-15T12:00:00Z", clients: { name: "Robson Lima" }, vessels: null },
        ...(extra.os ?? []),
      ],
      service_order_services: [
        { id: "s1", service_order_id: OS129, created_at: "2026-11-01T12:00:00Z", name_snapshot: "Instalação do ar condicionado" },
        { id: "s2", service_order_id: OS129, created_at: "2026-11-01T12:01:00Z", name_snapshot: "Revisão elétrica" },
        { id: "s3", service_order_id: OS131, created_at: "2026-11-20T12:00:00Z", name_snapshot: "Troca do inversor" },
        { id: "s4", service_order_id: OS140, created_at: "2026-11-15T12:00:00Z", name_snapshot: "Instalação das baterias de lítio" },
        { id: "s5", service_order_id: OS140, created_at: "2026-11-15T12:01:00Z", name_snapshot: "Painel solar" },
        ...(extra.servicos ?? []),
      ],
      service_order_itens_cancelados: [],
      commissions: [],
    },
    {},
    {
      registrar_comissao_servico: (a) => {
        const valor = a.p_valor ?? (a.p_linha_id === "s1" ? 300 : 0) * (Number(a.p_percentual) / 30);
        if (!a.p_simular) lancadas.push(a);
        return { data: { message: `${a.p_simular ? "Vai lançar" : "Lançada"}: linha ${a.p_linha_id}, ${a.p_favorecido_id}, R$ ${valor}`, valor }, error: null };
      },
    },
  );
  return { ...b, lancadas };
}

const candidata = (numero: string, servicos: string[], extra: Partial<OsCandidata> = {}): OsCandidata => ({
  id: numero, numero, cliente: "Jorge Silva", barco: null, status: "completed", saida: "2026-11-10T18:00:00Z", aberta: "2026-11-01T12:00:00Z",
  linhas: servicos.map((nome, i) => ({ id: `${numero}-${i}`, nome, created_at: `2026-11-01T12:0${i}:00Z` })),
  ...extra,
});

Deno.test("OS pelo cliente: o serviço dito escolhe a OS certa entre as do cliente", () => {
  const r = escolherOsDoCliente("Jorge", "ar condicionado", [
    candidata("OS-00131", ["Troca do inversor"]),
    candidata("OS-00129", ["Instalação do ar condicionado", "Revisão elétrica"]),
  ]);
  assert("os" in r);
  assertEquals(r.os.numero, "OS-00129");
});

Deno.test("OS pelo cliente: duas OS com o serviço = pergunta com número, data e barco; nunca escolhe", () => {
  const r = escolherOsDoCliente("Jorge", "ar condicionado", [
    candidata("OS-00129", ["Instalação do ar condicionado"], { barco: "Lancha Azul" }),
    candidata("OS-00150", ["Manutenção do ar condicionado"], { status: "in_progress", saida: null, aberta: "2026-12-01T12:00:00Z" }),
  ]);
  assert("error" in r);
  assertStringIncludes(r.error, "2 OS");
  assertStringIncludes(r.error, "OS-00129 (concluída 10/11/2026, Lancha Azul, Jorge Silva)");
  assertStringIncludes(r.error, "OS-00150 (em andamento, aberta 01/12/2026, Jorge Silva)");
  assertStringIncludes(r.error, "Pergunte qual");
});

Deno.test("OS pelo cliente: serviço por número com várias OS pergunta; nenhuma com o serviço lista as dele; sem OS pede o número", () => {
  const duas = [candidata("OS-00129", ["A"]), candidata("OS-00131", ["B"])];
  const porNumero = escolherOsDoCliente("Jorge", "2", duas);
  assert("error" in porNumero && porNumero.error.includes("OS-00129") && porNumero.error.includes("OS-00131"));
  const nenhuma = escolherOsDoCliente("Jorge", "baterias", duas);
  assert("error" in nenhuma);
  assertStringIncludes(nenhuma.error, 'Nenhuma OS de "Jorge" tem o serviço "baterias"');
  const semOs = escolherOsDoCliente("Jorge", "baterias", []);
  assert("error" in semOs && semOs.error.includes("Diga o número da OS"));
  assertEquals(rotuloDaCandidata(candidata("OS-00129", [])), "OS-00129 (concluída 10/11/2026, Jorge Silva)");
});

Deno.test("lote: o comissionado de fora vale para quem não diz o seu; sem quem fez, sem valor, apagar ou mais de 10 = recusa", () => {
  const itens = lancamentosDoPedido({ comissionado: "Alex", lancamentos: [{ cliente: "Jorge", servico: "ar", percentual: 20 }, { comissionado: "Roberto", os: "140", servico: "1", valor: 400 }] });
  assertEquals(itens.map((i) => i.comissionado), ["Alex", "Roberto"]);
  assertEquals(loteDito({ lancamentos: [{ comissionado: "Alex", cliente: "Jorge", servico: "ar", percentual: 20 }] }), null);
  // a 2ª frase do dono não diz quem fez: o sistema não supõe
  assertStringIncludes(loteDito({ lancamentos: [{ comissionado: "Alex", cliente: "Jorge", servico: "ar", percentual: 20 }, { cliente: "Robson", servico: "baterias", valor: 400 }] })!.error, "Comissão 2 do lote: falta quem fez");
  assertStringIncludes(loteDito({ comissionado: "Alex", lancamentos: [{ cliente: "Robson", servico: "baterias" }] })!.error, "Falta o valor");
  assertStringIncludes(loteDito({ comissionado: "Alex", lancamentos: [{ os: "129", servico: "1", apagar: true }] })!.error, "fora do lote");
  assertStringIncludes(loteDito({ comissionado: "Alex", lancamentos: Array.from({ length: 11 }, () => ({ os: "129", servico: "1", valor: 1 })) })!.error, "No máximo 10");
  assertStringIncludes(loteDito({ lancamentos: [] })!.error, "vazio");
  // o preValidar segura antes de virar pendência
  assertStringIncludes(String(lancar.preValidar!({ lancamentos: [{ cliente: "Robson", servico: "baterias", valor: 400 }] }, ctxDe(null))?.error), "falta quem fez");
});

Deno.test("as frases do dono: 'OS do Jorge, ar condicionado, Alex, 20%' + 'OS do Robson, baterias, 400' (Alex) → um cartão, dois lançamentos", async () => {
  const b = banco();
  const args = {
    lancamentos: [
      { comissionado: "Alex", cliente: "Jorge", servico: "ar condicionado", percentual: 20 },
      { comissionado: "Alex", cliente: "Robson", servico: "baterias", valor: 400 },
    ],
  };
  // o cartão do SIM: uma pendência, as duas comissões numeradas, simuladas no banco (nada gravado)
  const cartao = await resumirLancamentoDaComissao(ctxDe(b.db), args);
  assertStringIncludes(cartao!, "Lançar 2 comissões — um SIM para todas");
  assertStringIncludes(cartao!, "1. Vai lançar: linha s1, p-alex");
  assertStringIncludes(cartao!, "2. Vai lançar: linha s4, p-alex, R$ 400");
  assertEquals(b.lancadas, []);
  // o SIM: as duas entram, cada uma no serviço certo
  // deno-lint-ignore no-explicit-any
  const r = await lancar.execute(args, ctxDe(b.db)) as any;
  assertEquals(r.ok, true);
  assertEquals(r.lancadas, 2);
  assertEquals(b.lancadas.map((x) => [x.p_linha_id, x.p_favorecido_id, x.p_valor, x.p_percentual]), [["s1", "p-alex", null, 20], ["s4", "p-alex", 400, null]]);
});

Deno.test("lote com uma OS ambígua: o cartão avisa, o SIM lança a outra e devolve a pergunta da ambígua", async () => {
  const b = banco({
    os: [{ id: OS150, service_order_number: "OS-00150", status: "in_progress", client_id: "c-jorge", vessel_id: null,
      check_out_at: null, created_at: "2026-12-01T12:00:00Z", clients: { name: "Jorge Silva" }, vessels: null }],
    servicos: [{ id: "s9", service_order_id: OS150, created_at: "2026-12-01T12:00:00Z", name_snapshot: "Manutenção do ar condicionado" }],
  });
  const args = {
    comissionado: "Alex",
    lancamentos: [
      { cliente: "Jorge", servico: "ar condicionado", percentual: 20 },
      { cliente: "Robson", servico: "baterias", valor: 400 },
    ],
  };
  const cartao = await resumirLancamentoDaComissao(ctxDe(b.db), args);
  assertStringIncludes(cartao!, "⚠️");
  assertStringIncludes(cartao!, "OS-00129");
  assertStringIncludes(cartao!, "OS-00150");
  assertStringIncludes(cartao!, "1 com aviso");
  // deno-lint-ignore no-explicit-any
  const r = await lancar.execute(args, ctxDe(b.db)) as any;
  assertEquals(r.ok, false);
  assertEquals(r.lancadas, 1);
  assertEquals(r.recusadas, 1);
  assertStringIncludes(r.aviso, "Pergunte qual");
  assertEquals(b.lancadas.map((x) => x.p_linha_id), ["s4"]);
});

Deno.test("um só, pelo cliente: acha pela OS do cliente; o número continua valendo como antes", async () => {
  const b = banco();
  // deno-lint-ignore no-explicit-any
  const r = await lancar.execute({ comissionado: "Alex", cliente: "Jorge", servico: "ar condicionado", percentual: 20 }, ctxDe(b.db)) as any;
  assertEquals(r.ok, true);
  assertEquals(b.lancadas[0].p_linha_id, "s1");
  // deno-lint-ignore no-explicit-any
  const r2 = await lancar.execute({ comissionado: "Roberto", os: "OS-00140", servico: "2", valor: 150 }, ctxDe(b.db)) as any;
  assertEquals(r2.ok, true);
  assertEquals(b.lancadas[1].p_linha_id, "s5");
  // cliente que não existe: diz, não lança
  // deno-lint-ignore no-explicit-any
  const r3 = await lancar.execute({ comissionado: "Alex", cliente: "Fulano", servico: "ar", valor: 10 }, ctxDe(b.db)) as any;
  assertStringIncludes(r3.error, 'Não achei cliente nem embarcação com o nome "Fulano"');
  assertEquals(b.lancadas.length, 2);
});

Deno.test("assunto: pedidos de clientes diferentes não se substituem; o mesmo corrigido substitui; lote diferente fica guardado", () => {
  assertEquals(ASSUNTO_DAS_ACOES.lancar_comissao_servico, ["comissionado", "os", "cliente", "servico", "lancamentos"]);
  const pend = (payload: Record<string, unknown>) => ({ action_name: "lancar_comissao_servico", payload });
  const jorge = { comissionado: "Alex", cliente: "Jorge", servico: "ar condicionado", percentual: 20 };
  assertEquals(mesmoAssunto(pend(jorge), pend({ ...jorge, cliente: "Robson" })), false);
  assertEquals(mesmoAssunto(pend(jorge), pend({ ...jorge, percentual: 25 })), true);
  // lote: o mesmo lote repetido é o mesmo pedido; um lote diferente não cancela o anterior calado (regra da casa)
  const lote = { lancamentos: [jorge] };
  assertEquals(mesmoAssunto(pend(lote), pend({ lancamentos: [jorge] })), true);
  assertEquals(mesmoAssunto(pend(lote), pend({ lancamentos: [{ ...jorge, percentual: 25 }] })), false);
});

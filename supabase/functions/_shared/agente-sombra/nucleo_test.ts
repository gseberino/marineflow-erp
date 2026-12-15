import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  chaveDoTelefone, contextoEmTexto, conversaEmTexto, ESPERA_MS, escolherConversas, linhaDaOs, linhaDoPedido, type MensagemCurta,
  placar, rascunhoDaResposta, TIPO_DO_PEDIDO,
} from "./nucleo.ts";
import { allTools } from "../ai/tools/index.ts";
import { ehLeituraPeloNome } from "../ai/perfil-operacao.ts";
import { LEITURAS_DE_TEXTO_DE_FORA } from "../ai/texto-de-fora.ts";

const AGORA = Date.parse("2026-12-15T15:00:00Z");
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();
let n = 0;
const msg = (phone: string, direction: string, min: number, extra: Partial<MensagemCurta> = {}): MensagemCurta => ({
  id: `m${++n}`, phone_normalized: phone, direction, occurred_at: ha(min), ...extra,
});

Deno.test("chaveDoTelefone: com e sem 55, com e sem o 9 extra, dá a mesma chave", () => {
  const k = chaveDoTelefone("5547992739638");
  assertEquals(k, "4792739638");
  assertEquals(chaveDoTelefone("554792739638"), k);
  assertEquals(chaveDoTelefone("+55 (47) 99273-9638"), k);
  assertEquals(chaveDoTelefone("(47) 9273-9638"), k);
  assertEquals(chaveDoTelefone("123"), null);
  assertEquals(chaveDoTelefone(null), null);
});

Deno.test("escolherConversas: só quem espera resposta, sem a equipe, sem grupo, sem o que já tem rascunho", () => {
  const msgs = [
    msg("5547911110001", "inbound", 30), // espera: entra
    msg("5547911110002", "inbound", 40), msg("5547911110002", "outbound", 20), // já respondido: fora
    msg("5547911110003", "inbound", 1), // ainda falando (menos de 3 min): fora
    msg("5547911110004", "inbound", 13 * 60), // passou da janela: fora
    msg("5547999990000", "inbound", 50), // equipe: fora
    msg("120363000000000000", "inbound", 50), // grupo/lid: fora pelo formato
    msg("5547911110005", "inbound", 60, { is_broadcast: true }), // transmissão: fora
    msg("5547911110006", "inbound", 90), // já tem rascunho: fora
    msg("5547911110007", "outbound", 100), msg("5547911110007", "inbound", 70), // respondeu e ele voltou a falar: entra
  ];
  const feita = msgs.find((m) => m.phone_normalized === "5547911110006")!.id;
  const r = escolherConversas({ msgs, equipe: new Set([chaveDoTelefone("554799990000")!]), jaFeitas: new Set([feita]), agora: AGORA });
  assertEquals(r.map((e) => e.phone), ["5547911110007", "5547911110001"]); // quem espera há mais tempo primeiro
});

Deno.test("escolherConversas: a última recebida é a que vale, e o limite corta", () => {
  const msgs = [msg("5547911110001", "inbound", 50), msg("5547911110001", "inbound", 10)];
  const r = escolherConversas({ msgs, equipe: new Set(), jaFeitas: new Set(), agora: AGORA });
  assertEquals(r.length, 1);
  assertEquals(r[0].ultimaRecebida.occurred_at, ha(10));
  const muitas = Array.from({ length: 12 }, (_, i) => msg(`55479111120${String(i).padStart(2, "0")}`, "inbound", 10 + i));
  assertEquals(escolherConversas({ msgs: muitas, equipe: new Set(), jaFeitas: new Set(), agora: AGORA }).length, 8);
  assert(ESPERA_MS === 180_000);
});

Deno.test("conversaEmTexto: ordem, quem falou, hora de Brasília e tipo", () => {
  const t = conversaEmTexto([
    { direction: "outbound", message_type: "text", body: "Bom dia!", occurred_at: "2026-12-15T12:01:00Z" },
    { direction: "inbound", message_type: "audio", body: null, occurred_at: "2026-12-15T12:05:00Z" },
    { direction: "inbound", message_type: "text", body: "Quanto fica a revisão?", occurred_at: "2026-12-15T11:59:00Z" },
  ], "Fernando");
  assertEquals(t.split("\n"), [
    "[15/12 08:59] Fernando: Quanto fica a revisão?",
    "[15/12 09:01] HBR: Bom dia!",
    "[15/12 09:05] Fernando: [áudio] (sem texto)",
  ]);
});

Deno.test("linhaDoPedido: PC, em nome do assinante, sem reserva, tipo do agente", () => {
  const l = linhaDoPedido({ rascunhoId: "r1", assinante: "u1", contexto: "C", conversa: "V", agora: AGORA });
  assertEquals(l.provider, "claude-local");
  assertEquals(l.requested_by, "u1");
  assertEquals(l.allow_fallback, false);
  assertEquals(l.task_profile, "text");
  assertEquals(l.input, { contexto_do_sistema: "C", conversa: "V" });
  assertEquals((l.metadata as Record<string, unknown>).tipo, TIPO_DO_PEDIDO);
  assertEquals((l.metadata as Record<string, unknown>).rascunho_id, "r1");
  assertEquals(l.deadline_at, new Date(AGORA + 2 * 3600_000).toISOString());
});

Deno.test("rascunhoDaResposta: confere e corta; forma errada = null", () => {
  assertEquals(rascunhoDaResposta(null), null);
  assertEquals(rascunhoDaResposta({ resumo: "", precisa_do_dono: false }), null);
  assertEquals(rascunhoDaResposta({ resumo: "x" }), null);
  const r = rascunhoDaResposta({
    intencao: "inventada", resumo: " Quer orçamento ", resposta_sugerida: "Oi!", precisa_do_dono: true, motivo_do_dono: "",
    urgencia: "altissima", confianca: 1.7, acoes: [{ ferramenta: "create_quote_from_items", descricao: "montar" }, { descricao: "sem nome" }, "x"],
  })!;
  assertEquals(r.intencao, "outro");
  assertEquals(r.resumo, "Quer orçamento");
  assertEquals(r.urgencia, "baixa");
  assertEquals(r.confianca, 1);
  assertEquals(r.motivo_do_dono, null);
  assertEquals(r.acoes, [{ ferramenta: "create_quote_from_items", descricao: "montar" }]);
});

Deno.test("contexto e linha da OS", () => {
  assertEquals(
    linhaDaOs({ service_order_number: "OS-00151", status: "scheduled", grand_total: 300, scheduled_start_at: "2026-12-15T17:00:00Z", problem_description: "Carburador" }),
    "OS-00151: agendada, total R$ 300,00, marcada para 15/12 14:00 — Carburador",
  );
  assertEquals(linhaDaOs({ service_order_number: "ORÇ-00152", status: "draft", quote_status: "sent" }), "ORÇ-00152: orçamento enviado ao cliente");
  const c = contextoEmTexto({ tipo: "cliente", nome: "Fernando", tom: "informal", linhas: [] }, AGORA);
  assertEquals(c.split("\n"), ["Hoje (Brasília): 2026-12-15.", "Contato: Fernando — cliente.", "Tom de conversa do cadastro: informal.", "Nada no sistema sobre este contato."]);
});

Deno.test("placar", () => {
  assertEquals(placar([{ avaliacao: "boa" }, { avaliacao: "boa" }, { avaliacao: "ruim" }, { avaliacao: null }, { avaliacao: "editaria" }]),
    { avaliados: 4, boa: 2, editaria: 1, ruim: 1, taxa_boa: 0.5 });
  assertEquals(placar([]).taxa_boa, null);
});

Deno.test("as duas ferramentas: em allTools, risco low, só admin; listar é leitura e traz texto de fora", () => {
  for (const nome of ["listar_rascunhos_do_agente", "avaliar_rascunho_do_agente"]) {
    const t = allTools.find((x) => x.name === nome);
    assert(t, `${nome} fora de allTools`);
    assertEquals(t.risk, "low");
    assertEquals(t.roles, ["admin"]);
  }
  assert(ehLeituraPeloNome("listar_rascunhos_do_agente"));
  assert(LEITURAS_DE_TEXTO_DE_FORA.has("listar_rascunhos_do_agente"));
});

Deno.test("as ferramentas recusam quem não é admin", async () => {
  for (const nome of ["listar_rascunhos_do_agente", "avaliar_rascunho_do_agente"]) {
    const t = allTools.find((x) => x.name === nome)!;
    const r = await t.execute({ id: "00000000-0000-0000-0000-000000000000", avaliacao: "boa" }, { userRole: "financial" } as any);
    assert((r as { error?: string }).error);
  }
});

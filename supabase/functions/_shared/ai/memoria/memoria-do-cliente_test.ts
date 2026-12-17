// Memória por cliente (item 9, 17/12/2026): resumo por cliente e correções que viram notas para aprovação.
//   · a correção do dono vira nota PENDENTE (com a correção registrada em ai_correction_patterns);
//   · só a nota aprovada entra no resumo (pedido ao Claude do PC) e no contexto; a recusada some; a pendente não entra;
//   · o resumo não repete dado estruturado (telefone, valor…);
//   · PC fora do ar (pedido que falha ou vence) mantém o resumo anterior;
//   · técnico (e vendedor externo) não vê o resumo nem as ferramentas novas;
//   · chave 'off' (ou ausente): tudo como antes.
// Banco falso em memória; dados inventados.
// Rodar com:
//   deno test --allow-all --no-check --node-modules-dir=none supabase/functions/_shared/ai/memoria/memoria-do-cliente_test.ts
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bancoFalso, ctxDe, type Linha } from "../tools/banco-falso-fakes_test.ts";
import { entityMemoryTools } from "../tools/entity-memory.ts";
import { entity360Tools } from "../tools/entity-360.ts";
import { ferramentaLigada } from "../tools/registry.ts";
import { buildPendingSummary, tituloDaAcao } from "../agent.ts";
import { buildSystemBlocks } from "../prompt.ts";
import {
  dadoEstruturadoNoTexto, limparResumo, linhaDoPedidoDoResumo, linhasDoClienteNoContexto, manterResumoDoCliente, modoDaMemoria,
  PRAZO_DO_RESUMO_MS, resumoDaResposta, TIPO_DO_RESUMO,
} from "./resumo-do-cliente.ts";
import { comNotasParaAprovar, contarNotasParaAprovar, resumirRevisaoDeNotas, riscoDeRevisarNotas } from "./notas-para-aprovar.ts";

const ferramenta = (n: string) => [...entityMemoryTools, ...entity360Tools].find((t) => t.name === n)!;
const lembrar = ferramenta("remember_about_entity");
const revisarUma = ferramenta("review_entity_note");
const listar = ferramenta("listar_notas_para_aprovar");
const revisar = ferramenta("revisar_notas");
const retrato = ferramenta("get_client_360");

const ASSINANTE = "00000000-0000-4000-8000-000000000001"; // fictício, na forma de id
const LIGADA = { memoria_cliente: "on", ai_max_assinantes: ASSINANTE };
const SOMBRA = { memoria_cliente: "sombra", ai_max_assinantes: ASSINANTE };

/** O banco do cliente Sérgio (fictício), com o barco dele. As notas recebem `numero` como a coluna identity daria. */
function banco(extra: Record<string, Linha[]> = {}) {
  const b = bancoFalso({
    clients: [{ id: "c1", name: "Sérgio Exemplo", type: "pf", active: true, created_at: "2026-01-10" }],
    vessels: [{ id: "v1", name: "Maré Mansa", client_id: "c1", active: true }],
    suppliers: [{ id: "s1", name: "Fornecedor Exemplo" }],
    ai_operator_memory_notes: [],
    ai_client_summaries: [],
    ai_jobs: [],
    ai_correction_patterns: [],
    ...extra,
  });
  let numero = Math.max(0, ...(b.tabelas.ai_operator_memory_notes ?? []).map((n) => Number(n.numero) || 0));
  const from = b.db.from;
  // deno-lint-ignore no-explicit-any
  (b.db as any).from = (t: string) => {
    const q = from(t);
    if (t === "ai_operator_memory_notes") {
      const inserir = q.insert;
      q.insert = (v: Linha) => inserir({ numero: ++numero, ...v });
    }
    return q;
  };
  return b;
}
const nota = (id: string, numero: number, status: string, extra: Linha = {}): Linha => ({
  id, numero, scope: "client", client_id: "c1", title: `Nota ${numero}`, body: `Conhecimento ${numero}`, topic: "geral",
  verification_status: status, created_at: `2026-12-${String(numero).padStart(2, "0")}T10:00:00Z`, ...extra,
});
const tab = (b: { tabelas: Record<string, Linha[]> }, t: string) => b.tabelas[t] ?? [];
// deno-lint-ignore no-explicit-any
const exec = async (tool: { execute: (a: any, c: any) => Promise<unknown> }, args: Linha, db: unknown, extra: Linha = {}): Promise<any> =>
  await tool.execute(args, ctxDe(db, { settings: LIGADA, ...extra }));

// ─── A chave ─────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("chave: ausente/torta = off; 'sombra' e 'on' (ou 'ligada') valem", () => {
  assertEquals(modoDaMemoria({}), "off");
  assertEquals(modoDaMemoria(null), "off");
  assertEquals(modoDaMemoria({ memoria_cliente: "talvez" }), "off");
  assertEquals(modoDaMemoria({ memoria_cliente: " Sombra " }), "sombra");
  assertEquals(modoDaMemoria({ memoria_cliente: "on" }), "on");
  assertEquals(modoDaMemoria({ memoria_cliente: "ligada" }), "on");
});

Deno.test("chave: as ferramentas novas só aparecem com 'on', e só para o administrador", () => {
  for (const t of [listar, revisar]) {
    assertEquals(ferramentaLigada(t, {}), false);
    assertEquals(ferramentaLigada(t, SOMBRA), false);
    assertEquals(ferramentaLigada(t, LIGADA), true);
    assertEquals(t.roles, ["admin"]);
  }
  assertEquals(tituloDaAcao("revisar_notas"), "Aprovar/recusar notas da memória");
});

Deno.test("chave: o prompt só ganha as linhas da memória com 'on'; desligado, sai byte a byte como antes", () => {
  const texto = (s: Record<string, string>) => buildSystemBlocks(s, { userName: "T", userRole: "admin", channel: "whatsapp" })[0].text;
  assertEquals(texto({}), texto({ memoria_cliente: "off" }));
  assertEquals(texto({}), texto(SOMBRA));
  const ligado = texto(LIGADA);
  assertStringIncludes(ligado, "correcao_do_dono");
  assertStringIncludes(ligado, "listar_notas_para_aprovar");
  assertStringIncludes(ligado, "revisar_notas");
  assertStringIncludes(ligado, "o banco vence");
  assertEquals(ligado.length - texto({}).length < 1200, true, "linhas curtas: custam tokens em toda mensagem");
});

// ─── A correção do dono vira nota pendente ───────────────────────────────────────────────────────────────────────────

Deno.test("correção do dono: vira nota PENDENTE (#N), origem humana, e a correção fica em ai_correction_patterns", async () => {
  const b = banco();
  const r = await exec(lembrar, {
    scope: "client", entity_id: "c1", title: "Paga sempre na segunda", body: "O Sérgio acerta as contas sempre na segunda-feira.",
    origem: "correcao_do_dono", o_que_eu_disse: "Disse que ele pagava na sexta",
  }, b.db);
  assertEquals(r.ok, true);
  assertEquals(r.status, "pendente");
  assertEquals(r.numero, 1);
  assertStringIncludes(r.aviso, "PENDENTE (#1)");
  const [n] = tab(b, "ai_operator_memory_notes");
  assertEquals(n.verification_status, "candidate", "nunca nasce valendo");
  assertEquals(n.source, "human");
  assertEquals(n.source_reference, "correcao_do_dono");
  const [c] = tab(b, "ai_correction_patterns");
  assertEquals(c.original_value, "Disse que ele pagava na sexta");
  assertEquals(c.corrected_value, "O Sérgio acerta as contas sempre na segunda-feira.");
  assertEquals(c.client_id, "c1");
  assertEquals(c.metadata.note_id, n.id);
});

Deno.test("correção do dono: a mesma nota de novo não duplica (devolve a que já existe)", async () => {
  const b = banco({ ai_operator_memory_notes: [nota("n1", 7, "candidate", { body: "Não  mandar áudio, só texto." })] });
  const r = await exec(lembrar, { scope: "client", entity_id: "c1", title: "Sem áudio", body: "não mandar áudio, só texto.", origem: "correcao_do_dono" }, b.db);
  assertEquals(r.ja_existia, true);
  assertEquals(r.numero, 7);
  assertEquals(tab(b, "ai_operator_memory_notes").length, 1);
});

Deno.test("nota de texto de terceiro: também nasce pendente, marcada como de terceiro", async () => {
  const b = banco();
  const r = await exec(lembrar, { scope: "client", entity_id: "c1", title: "Prefere tarde", body: "Pediu para ligar só à tarde.", origem: "texto_de_terceiro" }, b.db);
  assertEquals(r.status, "pendente");
  const [n] = tab(b, "ai_operator_memory_notes");
  assertEquals(n.verification_status, "candidate");
  assertEquals(n.source, "ai");
  assertEquals(n.source_reference, "texto_de_terceiro");
  const l = await exec(listar, {}, b.db);
  assertEquals(l.total, 1);
  assertStringIncludes(l.notas[0].origem, "terceiro");
});

Deno.test("dado estruturado: nota com telefone, valor ou e-mail é recusada com 'on' (é dado do cadastro)", async () => {
  for (const body of ["O número novo dele é (11) 95555-4444", "Combinou R$ 1.200 por mês", "Mandar para sergio@exemplo.com"]) {
    const b = banco();
    const r = await exec(lembrar, { scope: "client", entity_id: "c1", title: "Contato", body }, b.db);
    assertStringIncludes(r.error, "dado do cadastro", body);
    assertEquals(tab(b, "ai_operator_memory_notes").length, 0);
  }
  assertEquals(dadoEstruturadoNoTexto("Sempre pede 10% de desconto"), null);
  assertEquals(dadoEstruturadoNoTexto("Chama o barco de Maré Mansa"), null);
});

Deno.test("off: remember_about_entity como antes (sem origem gravada, sem registro de correção, sem número)", async () => {
  const b = banco();
  const r = await exec(lembrar, {
    scope: "client", entity_id: "c1", title: "Paga na segunda", body: "Acerta na segunda.", origem: "correcao_do_dono", o_que_eu_disse: "sexta",
  }, b.db, { settings: {} });
  assertEquals(r.status, "sugerida");
  assertEquals("numero" in r, false);
  const [n] = tab(b, "ai_operator_memory_notes");
  assertEquals("source_reference" in n, false);
  assertEquals(tab(b, "ai_correction_patterns").length, 0);
});

// ─── Aprovar e recusar várias de uma vez ─────────────────────────────────────────────────────────────────────────────

Deno.test("lista: só as pendentes, numeradas pelo número estável, com de quem é", async () => {
  const b = banco({
    ai_operator_memory_notes: [
      nota("n1", 3, "candidate"), nota("n2", 4, "verified"), nota("n3", 5, "rejected"),
      nota("n4", 6, "candidate", { scope: "vessel", client_id: null, vessel_id: "v1" }),
      nota("n5", 8, "candidate", { scope: "supplier", client_id: null, supplier_id: "s1" }),
    ],
  });
  const r = await exec(listar, {}, b.db);
  assertEquals(r.total, 3);
  assertEquals(r.notas.map((n: Linha) => n.numero), [3, 6, 8]);
  assertEquals(r.notas.map((n: Linha) => n.sobre), ["Sérgio Exemplo (cliente)", "Maré Mansa (barco/veículo)", "Fornecedor Exemplo (fornecedor)"]);
});

Deno.test("revisar_notas: aprovar pede o sim (cartão com o texto de cada nota); só recusar segue direto", async () => {
  assertEquals(riscoDeRevisarNotas({ aprovar: [3] }), "medium");
  assertEquals(riscoDeRevisarNotas({ aprovar: [3], recusar: [4] }), "medium");
  assertEquals(riscoDeRevisarNotas({ recusar: [4] }), "low");
  for (const torto of [undefined, null, "x", [], {}, { aprovar: "abc" }]) assertEquals(riscoDeRevisarNotas(torto), "medium");
  assertEquals(revisar.preValidar!({ aprovar: [3], recusar: [3] }, ctxDe({}))?.error?.includes("ao mesmo tempo"), true);
  assertEquals(revisar.preValidar!({}, ctxDe({}))?.error?.includes("números"), true);

  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "candidate", { body: "Prefere ser chamado de Serginho" }), nota("n2", 4, "candidate")] });
  const cartao = await buildPendingSummary(b.db, "revisar_notas", { aprovar: [3], recusar: [4] });
  assertStringIncludes(cartao, "#3 · Sérgio Exemplo (cliente): Nota 3 — Prefere ser chamado de Serginho");
  assertStringIncludes(cartao, "Recusar");
  assertStringIncludes(await resumirRevisaoDeNotas(b.db, { aprovar: [99] }), "⚠️");
  // número de nota já decidida também recusa o cartão
  const decidida = banco({ ai_operator_memory_notes: [nota("n1", 3, "verified")] });
  assertStringIncludes(await resumirRevisaoDeNotas(decidida.db, { recusar: [3] }), "⚠️");
});

Deno.test("revisar_notas: aprova e recusa de uma vez; a aprovada pede o resumo ao PC, a recusada some", async () => {
  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "candidate"), nota("n2", 4, "candidate"), nota("n3", 5, "candidate")] });
  const r = await exec(revisar, { aprovar: [3, 5], recusar: [4], }, b.db);
  assertEquals(r.ok, true);
  assertEquals(r.aprovadas, ["#3 Nota 3", "#5 Nota 5"]);
  assertEquals(r.recusadas, ["#4 Nota 4"]);
  const porId = Object.fromEntries(tab(b, "ai_operator_memory_notes").map((n) => [n.id, n]));
  assertEquals(porId.n1.verification_status, "verified");
  assertEquals(porId.n1.verified_by, "dono-1");
  assertEquals(porId.n2.verification_status, "rejected");
  // o pedido do resumo: só as aprovadas, nunca a recusada
  const [job] = tab(b, "ai_jobs");
  assertEquals(job.metadata.tipo, TIPO_DO_RESUMO);
  assertEquals(job.metadata.notas, ["n1", "n3"]);
  const textos = JSON.stringify(job.input);
  assertStringIncludes(textos, "Conhecimento 3");
  assertEquals(textos.includes("Conhecimento 4"), false, "a recusada não entra no resumo");
  // decidir de novo não muda nada e diz que já estava decidida
  const de_novo = await exec(revisar, { recusar: [3] }, b.db);
  assertEquals(de_novo.ja_estavam_decididas, ["#3"]);
  assertEquals(porId.n1.verification_status, "verified");
});

// ─── O resumo ────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("pedido ao PC: claude-local, sem reserva, prazo de 6 h, esquema do resumo, notas como dado", () => {
  const agora = Date.parse("2026-12-17T12:00:00Z");
  const l = linhaDoPedidoDoResumo({
    clienteId: "c1", nome: "Sérgio", ativos: [{ id: "v1", name: "Maré Mansa" }], assinante: ASSINANTE, agora,
    notas: [{ id: "n2", title: "Barco", body: "Chama de Marezinha", vessel_id: "v1" }, { id: "n1", title: "Pagamento", body: "Segunda" }],
  });
  assertEquals(l.provider, "claude-local");
  assertEquals(l.task_profile, "text");
  assertEquals(l.allow_fallback, false);
  assertEquals(l.response_format, "json_schema");
  assertEquals(l.requested_by, ASSINANTE);
  assertEquals(l.deadline_at, new Date(agora + PRAZO_DO_RESUMO_MS).toISOString());
  assertEquals((l.metadata as Linha).notas, ["n1", "n2"]);
  assertStringIncludes(JSON.stringify(l.input), "barco/veículo Maré Mansa");
  assertStringIncludes(String(l.system_prompt), "NUNCA escreva telefone");
});

Deno.test("resumo não repete dado estruturado: a linha com telefone, valor, e-mail, documento ou OS sai inteira", () => {
  const cru = [
    "Quem é: dono do Maré Mansa, cliente antigo.",
    "Telefone: (11) 95555-4444",
    "Pagamento: acerta sempre na segunda.",
    "Deve R$ 3.500,00 da última OS.",
    "E-mail sergio@exemplo.com",
    "Última OS-00134 concluída.",
    "CPF 123.456.789-09",
    "",
    "",
    "Comunicação: prefere texto, nada de áudio.",
  ].join("\n");
  assertEquals(limparResumo(cru), [
    "Quem é: dono do Maré Mansa, cliente antigo.",
    "Pagamento: acerta sempre na segunda.",
    "",
    "Comunicação: prefere texto, nada de áudio.",
  ].join("\n"));
  assertEquals(limparResumo("Telefone 11955554444"), null, "nada sobrou: fica o anterior");
  assertEquals(resumoDaResposta({ data: { resumo: "Pagamento: segunda.\nValor R$ 10" } }), "Pagamento: segunda.");
  assertEquals(resumoDaResposta({ data: {} }), null);
  assertEquals((limparResumo("x".repeat(5000)) ?? "").length <= 1200, true);
});

Deno.test("nota pendente não entra no contexto nem no resumo (sem nota aprovada não há pedido)", async () => {
  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "candidate"), nota("n2", 4, "rejected")] });
  assertEquals(await linhasDoClienteNoContexto(b.db, "c1", LIGADA, "admin"), []);
  assertEquals(tab(b, "ai_jobs").length, 0);
  const r = await exec(retrato, { client_id: "c1" }, b.db);
  assertEquals(r.memoria, [], "o retrato também só traz aprovadas");
  assertEquals("resumo_do_cliente" in r, false);
});

Deno.test("aprovada entra no resumo: o PC responde e o get_client_360 mostra o resumo no lugar das notas", async () => {
  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "verified", { body: "Acerta sempre na segunda" })] });
  // 1ª leitura: pede ao PC; ainda não há resumo → a lista de notas, como antes
  const antes = await exec(retrato, { client_id: "c1" }, b.db);
  assertEquals(antes.memoria.length, 1);
  const [job] = tab(b, "ai_jobs");
  assertEquals(tab(b, "ai_client_summaries")[0].pedido_job_id, job.id);
  // o PC responde (com uma linha de telefone, que a limpeza tira)
  Object.assign(job, { status: "completed", response: { data: { resumo: "Pagamento: acerta sempre na segunda.\nTelefone (11) 95555-4444" } } });
  const depois = await exec(retrato, { client_id: "c1" }, b.db);
  assertEquals(depois.resumo_do_cliente.texto, "Pagamento: acerta sempre na segunda.");
  assertStringIncludes(depois.resumo_do_cliente.regra, "o banco vence");
  assertEquals("memoria" in depois, false, "o resumo no lugar das notas soltas");
  assertEquals(tab(b, "ai_jobs").length, 1, "nada mudou: não pede de novo");
  // no painel, tela do cliente aberta
  const linhas = await linhasDoClienteNoContexto(b.db, "c1", LIGADA, "admin");
  assertStringIncludes(linhas![0], "Pagamento: acerta sempre na segunda.");
});

Deno.test("PC fora do ar: o pedido que falha ou vence mantém o resumo anterior (e mostra a nota nova junto)", async () => {
  const pedidoEm = Date.now() - 10 * 60_000; // relativo ao relógio: a leitura do painel abaixo usa a hora de agora
  for (const desfecho of ["failed", "cancelled", "completed_sem_texto"]) {
    const b = banco({
      ai_operator_memory_notes: [nota("n1", 3, "verified"), nota("n2", 4, "verified", { title: "Sem áudio", body: "Só texto" })],
      ai_client_summaries: [{
        client_id: "c1", texto: "Pagamento: segunda.", notas_usadas: ["n1"], gerado_em: "2026-12-10T10:00:00Z",
        pedido_job_id: "j1", pedido_em: new Date(pedidoEm).toISOString(),
      }],
      ai_jobs: [desfecho === "completed_sem_texto"
        ? { id: "j1", status: "completed", response: { data: { resumo: "Telefone (11) 95555-4444" } }, metadata: { tipo: TIPO_DO_RESUMO, notas: ["n1", "n2"] } }
        : { id: "j1", status: desfecho, metadata: { tipo: TIPO_DO_RESUMO, notas: ["n1", "n2"] } }],
    });
    // 30 min depois do pedido: fica o resumo anterior, a nota nova aparece junto, e não pede de novo ainda
    const r = await manterResumoDoCliente(b.db, "c1", LIGADA, { agora: pedidoEm + 30 * 60_000 });
    assertEquals(r?.texto, "Pagamento: segunda.", desfecho);
    assertEquals(r?.notasNovas.map((n) => n.id), ["n2"]);
    assertEquals(tab(b, "ai_client_summaries")[0].pedido_job_id, null, "o pedido que morreu sai da fila");
    assertEquals(tab(b, "ai_jobs").length, 1, "PC fora não vira um pedido por leitura");
    const linhas = await linhasDoClienteNoContexto(b.db, "c1", LIGADA, "admin");
    assertEquals(linhas, ["Resumo do cliente (das notas aprovadas; se contradisser o banco, o banco vence):\nPagamento: segunda.", "Sem áudio: Só texto"]);
    // passada 1 h: pede de novo, e o anterior continua valendo enquanto isso
    const r2 = await manterResumoDoCliente(b.db, "c1", LIGADA, { agora: pedidoEm + 61 * 60_000 });
    assertEquals(tab(b, "ai_jobs").length, 2);
    assertEquals(r2?.texto, "Pagamento: segunda.");
    assertEquals(r2?.pedido, true);
  }
});

Deno.test("pedido na fila: não duplica; quando o PC responde, o resumo novo substitui o anterior", async () => {
  const b = banco({
    ai_operator_memory_notes: [nota("n1", 3, "verified"), nota("n2", 4, "verified")],
    ai_client_summaries: [{ client_id: "c1", texto: "Antigo.", notas_usadas: ["n1"], pedido_job_id: "j1" }],
    ai_jobs: [{ id: "j1", status: "pending", metadata: { tipo: TIPO_DO_RESUMO, notas: ["n1", "n2"] } }],
  });
  const r = await manterResumoDoCliente(b.db, "c1", LIGADA);
  assertEquals(r?.texto, "Antigo.");
  assertEquals(r?.pedido, true);
  assertEquals(tab(b, "ai_jobs").length, 1);
  Object.assign(tab(b, "ai_jobs")[0], { status: "completed", response: { data: { resumo: "Novo." } } });
  const r2 = await manterResumoDoCliente(b.db, "c1", LIGADA);
  assertEquals(r2?.texto, "Novo.");
  assertEquals(r2?.notasNovas, []);
  assertEquals(tab(b, "ai_jobs").length, 1);
});

Deno.test("recusada some: nota do resumo que deixou de valer derruba o resumo até o PC refazer", async () => {
  const b = banco({
    ai_operator_memory_notes: [nota("n1", 3, "verified"), nota("n2", 4, "verified", { body: "Paga na segunda" })],
    ai_client_summaries: [{ client_id: "c1", texto: "Pagamento: segunda. Gosta de desconto.", notas_usadas: ["n1", "n2"] }],
  });
  // o dono rejeita a nota n2 depois (review_entity_note)
  const r = await exec(revisarUma, { note_id: "n2", decision: "reject" }, b.db);
  assertEquals(r.ok, true);
  const lido = await manterResumoDoCliente(b.db, "c1", LIGADA);
  assertEquals(lido?.texto, null, "o resumo que usava a recusada não aparece");
  assertEquals(lido?.notas.map((n) => n.id), ["n1"]);
  const [job] = tab(b, "ai_jobs");
  assertEquals(job.metadata.notas, ["n1"], "o resumo novo é pedido só com a que vale");
  // todas recusadas: o resumo some de vez
  await exec(revisarUma, { note_id: "n1", decision: "reject" }, b.db);
  const vazio = await manterResumoDoCliente(b.db, "c1", LIGADA);
  assertEquals(vazio?.texto, null);
  assertEquals(tab(b, "ai_client_summaries")[0].texto, null);
});

Deno.test("sombra: o resumo é pedido e guardado, mas o get_client_360 sai como antes", async () => {
  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "verified")] });
  const r = await exec(retrato, { client_id: "c1" }, b.db, { settings: SOMBRA });
  assertEquals(tab(b, "ai_jobs").length, 1, "o pedido vai ao PC");
  Object.assign(tab(b, "ai_jobs")[0], { status: "completed", response: { data: { resumo: "Pagamento: segunda." } } });
  const r2 = await exec(retrato, { client_id: "c1" }, b.db, { settings: SOMBRA });
  assertEquals(tab(b, "ai_client_summaries")[0].texto, "Pagamento: segunda.", "guardado");
  for (const x of [r, r2]) {
    assertEquals("resumo_do_cliente" in x, false, "ninguém vê");
    assertEquals(x.memoria.length, 1);
  }
  assertEquals(await linhasDoClienteNoContexto(b.db, "c1", SOMBRA, "admin"), null, "painel: o caminho de antes");
});

Deno.test("off: get_client_360 não grava nada (nem resumo nem pedido)", async () => {
  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "verified")] });
  const r = await exec(retrato, { client_id: "c1" }, b.db, { settings: {} });
  assertEquals(r.memoria.length, 1);
  assertEquals(b.gravacoes.length, 0);
  assertEquals(await manterResumoDoCliente(b.db, "c1", {}), null);
});

Deno.test("técnico e vendedor externo não veem o resumo (nem disparam o pedido); as ferramentas novas são só do admin", async () => {
  for (const cargo of ["technician", "external_seller"]) {
    const b = banco({
      ai_operator_memory_notes: [nota("n1", 3, "verified")],
      ai_client_summaries: [{ client_id: "c1", texto: "Pagamento: segunda.", notas_usadas: ["n1"] }],
    });
    const r = await exec(retrato, { client_id: "c1" }, b.db, { userRole: cargo });
    assertEquals("resumo_do_cliente" in r, false, cargo);
    assertEquals(tab(b, "ai_jobs").length, 0, cargo);
    assertEquals(await linhasDoClienteNoContexto(b.db, "c1", LIGADA, cargo), null, cargo);
    assertEquals(listar.roles!.includes(cargo as never), false);
    assertEquals(revisar.roles!.includes(cargo as never), false);
  }
});

Deno.test("sem assinante do PC: nada vai à fila e nada quebra", async () => {
  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "verified")] });
  const r = await manterResumoDoCliente(b.db, "c1", { memoria_cliente: "on" });
  assertEquals(r?.texto, null);
  assertEquals(r?.notas.length, 1);
  assertEquals(tab(b, "ai_jobs").length, 0);
});

// ─── A manhã ─────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("manhã: uma linha só com nota esperando; zero = o texto de antes; chave fora de 'on' conta zero", async () => {
  assertEquals(comNotasParaAprovar("Bom dia", 0), "Bom dia");
  assertEquals(comNotasParaAprovar("Bom dia", 1), "Bom dia\n🧠 1 nota sobre cliente espera seu OK. Responda: *notas para aprovar*");
  assertStringIncludes(comNotasParaAprovar("Bom dia", 3), "3 notas sobre clientes esperam");
  const b = banco({ app_settings: [{ key: "memoria_cliente", value: "sombra" }], ai_operator_memory_notes: [nota("n1", 3, "candidate")] });
  assertEquals(await contarNotasParaAprovar(b.db), 0);
  assertEquals(await contarNotasParaAprovar({ from: () => { throw new Error("fora do ar"); } }), 0);
});

Deno.test("o prompt e o retrato não mandam aprovar sozinho: revisar_notas só com a decisão dita pelo dono", () => {
  assertStringIncludes(revisar.description, "nunca aprove por conta própria");
  assert(!revisar.description.includes("aprove sempre"));
});

Deno.test("pelo agente: aprovar vira pendência (a nota não muda antes do sim); só recusar executa direto", async () => {
  const { executarChamadaDeTool } = await import("../agent.ts");
  const ambiente = (db: unknown) => ({
    toolsByName: { revisar_notas: revisar }, alcancaveisPelaRede: {}, toolCtx: ctxDe(db, { settings: LIGADA }),
    sessionId: "sessao-item9", channel: "whatsapp" as const,
  });
  const b = banco({ ai_operator_memory_notes: [nota("n1", 3, "candidate"), nota("n2", 4, "candidate")], ai_operator_pending_actions: [] });
  const a = await executarChamadaDeTool({ name: "revisar_notas", input: { aprovar: [3], recusar: [4] } }, ambiente(b.db));
  assertEquals(a.executou, false);
  // deno-lint-ignore no-explicit-any
  assertEquals((a.toolResult as any).pending, true, JSON.stringify(a.toolResult));
  assertEquals(tab(b, "ai_operator_memory_notes").map((n) => n.verification_status), ["candidate", "candidate"]);
  const r = await executarChamadaDeTool({ name: "revisar_notas", input: { recusar: [4] } }, ambiente(b.db));
  assertEquals(r.executou, true);
  assertEquals(tab(b, "ai_operator_memory_notes").map((n) => n.verification_status), ["candidate", "rejected"]);
});

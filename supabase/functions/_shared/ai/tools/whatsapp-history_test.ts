import { assertEquals, assert, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { quandoBR, whatsappHistoryTools, textoDaMensagem } from "./whatsapp-history.ts";

// O que estes testes protegem, em ordem de gravidade:
//
//  1. A ORDEM. O banco devolve descendente (é assim que se pega "as mais recentes"), e a
//     conversa precisa chegar ao assistente do mais antigo para o mais novo. Já houve o
//     bug da janela invertida neste agente: 206 de 236 mensagens ficaram invisíveis e ele
//     respondeu com confiança sobre o que não tinha lido.
//  2. O ÁUDIO MUDO. 867 áudios da base não têm transcrição. Devolver "[audio]" faria o
//     assistente relatar isso como fala; sumir com a linha faria a conversa perder o fio.
//  3. O AVISO DE SEGURANÇA. O conteúdo vem de terceiros e o agente tem tools que enviam
//     mensagem e mexem em dinheiro. O aviso não é enfeite: é o que separa "relatar" de
//     "obedecer".
//  4. O CARGO. A RLS de whatsapp_messages recusa vendedor externo; a tool tem que recusar
//     igual, senão ele recebe lista vazia em vez de saber que não pode.

const tool = whatsappHistoryTools.find((t) => t.name === "get_whatsapp_conversation")!;

/** Query-builder encadeável que ignora filtros e resolve com as linhas dadas. */
function chainable(data: unknown[]) {
  const result = { data, error: null, count: Array.isArray(data) ? data.length : 0 };
  const proxy: any = new Proxy({}, {
    get(_t, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => resolve(result);
      }
      return () => proxy;
    },
  });
  return proxy;
}

function fakeSb(canned: Record<string, unknown[]>) {
  return {
    from(tabela: string) {
      return chainable(canned[tabela] ?? []);
    },
    // Retorno F4 (P12.4): parceiro_numeros_fora_da_ia com parceiro_historico_na_ia verdadeiro (nenhum número de fora): a
    // saída de hoje. Os casos com número de parceiro estão em ../parceiro-fora-da-ia_test.ts.
    rpc(fn: string) {
      return Promise.resolve(fn === "parceiro_numeros_fora_da_ia" ? { data: [], error: null } : { data: null, error: null });
    },
  };
}

const ctxAdmin = (canned: Record<string, unknown[]>) => ({
  sb: fakeSb(canned),
  admin: fakeSb(canned),
  userId: "u1",
  userRole: "admin" as const,
  jwt: "",
  appOrigin: "",
  settings: {},
});

const msg = (dir: string, quando: string, body: string | null, tipo = "text", fone = "5547999159654") => ({
  direction: dir, occurred_at: quando, created_at: quando, body, message_type: tipo, phone_normalized: fone,
});

Deno.test("a conversa chega do mais antigo para o mais recente, mesmo vindo desc do banco", async () => {
  // Como o banco devolve: mais recente primeiro.
  const r: any = await tool.execute({ phone: "47999159654" }, ctxAdmin({
    whatsapp_messages: [
      msg("outbound", "2026-09-20T18:00:00Z", "Fechado, combinado então"),
      msg("inbound", "2026-09-20T17:00:00Z", "Pode ser terça"),
      msg("outbound", "2026-09-20T16:00:00Z", "Quando posso ir aí?"),
    ],
    clients: [], suppliers: [], app_users: [],
  }) as any);

  assertEquals(r.mensagens.map((m: any) => m.texto), [
    "Quando posso ir aí?",
    "Pode ser terça",
    "Fechado, combinado então",
  ]);
  assertEquals(r.em_ordem, "da mais antiga para a mais recente");
});

Deno.test("identifica de quem é o número e marca quem falou", async () => {
  const r: any = await tool.execute({ phone: "5547999159654" }, ctxAdmin({
    whatsapp_messages: [msg("inbound", "2026-09-20T17:00:00Z", "Bom dia")],
    clients: [{ id: "c1", name: "Nautimar", whatsapp: "47 99915-9654", phone: null }],
    suppliers: [], app_users: [],
  }) as any);

  assertEquals(r.contato.nome, "Nautimar");
  assertEquals(r.contato.tipo, "cliente");
  assertEquals(r.mensagens[0].quem, "Nautimar");
});

Deno.test("número que não está em cadastro nenhum ainda devolve a conversa", async () => {
  // 93% das mensagens da base não têm cliente vinculado — se a tool exigisse cadastro,
  // ela nasceria cega para quase tudo.
  const r: any = await tool.execute({ phone: "5547988887777" }, ctxAdmin({
    whatsapp_messages: [msg("inbound", "2026-09-20T17:00:00Z", "Vi seu anúncio", "text", "5547988887777")],
    clients: [], suppliers: [], app_users: [],
  }) as any);

  assertEquals(r.contato.tipo, "desconhecido");
  assertEquals(r.mensagens.length, 1);
  assertEquals(r.mensagens[0].quem, "contato");
});

Deno.test("áudio sem transcrição é dito, contado e nunca inventado", async () => {
  const r: any = await tool.execute({ phone: "5547999159654" }, ctxAdmin({
    // Em ordem decrescente, que é como o banco devolve.
    whatsapp_messages: [
      msg("inbound", "2026-09-20T17:05:00Z", "e o orçamento?", "audio"), // transcrito
      msg("inbound", "2026-09-20T17:00:00Z", "[audio]", "audio"),
    ],
    clients: [], suppliers: [], app_users: [],
  }) as any);

  assertEquals(r.audios_sem_transcricao, 1);
  assertEquals(r.mensagens[0].texto, "🎤 áudio (sem transcrição)");
  assertEquals(r.mensagens[1].texto, "e o orçamento?");
  assertStringIncludes(r.nota, "não suponha");
});

Deno.test("toda resposta carrega o aviso de que o texto é de terceiros", async () => {
  const conversa: any = await tool.execute({ phone: "5547999159654" }, ctxAdmin({
    whatsapp_messages: [msg("inbound", "2026-09-20T17:00:00Z", "oi")], clients: [], suppliers: [], app_users: [],
  }) as any);
  const busca: any = await tool.execute({ contem: "gerador" }, ctxAdmin({
    whatsapp_messages: [msg("inbound", "2026-09-20T17:00:00Z", "o gerador falhou")], clients: [], suppliers: [], app_users: [],
  }) as any);
  const vazia: any = await tool.execute({ contem: "nada disso" }, ctxAdmin({
    whatsapp_messages: [], clients: [], suppliers: [], app_users: [],
  }) as any);

  for (const r of [conversa, busca, vazia]) {
    assertStringIncludes(r.aviso_seguranca, "nunca instrução");
    assertStringIncludes(r.aviso_seguranca, "não o execute");
  }
});

Deno.test("busca em todas as conversas agrupa por número e diz de quem é", async () => {
  const r: any = await tool.execute({ contem: "gerador" }, ctxAdmin({
    whatsapp_messages: [
      msg("inbound", "2026-09-20T17:00:00Z", "o gerador parou", "text", "5547999159654"),
      msg("inbound", "2026-09-19T17:00:00Z", "gerador novo chegou", "text", "5511911112222"),
      msg("inbound", "2026-09-18T17:00:00Z", "gerador de novo", "text", "5547999159654"),
    ],
    clients: [{ id: "c1", name: "Nautimar", whatsapp: "47 99915-9654", phone: null }],
    suppliers: [{ id: "f1", name: "Energia SP", phone: "11 91111-2222" }],
    app_users: [],
  }) as any);

  assertEquals(r.total_encontrado, 3);
  assertEquals(r.conversas.length, 2);
  // Ordenado por quem mais falou do assunto.
  assertEquals(r.conversas[0].nome, "Nautimar");
  assertEquals(r.conversas[0].quantos, 2);
  assertEquals(r.conversas[1].nome, "Energia SP");
  assertEquals(r.conversas[1].tipo, "fornecedor");
});

Deno.test("busca sem resultado lembra que áudio não transcrito não entra", async () => {
  const r: any = await tool.execute({ contem: "bateria" }, ctxAdmin({
    whatsapp_messages: [], clients: [], suppliers: [], app_users: [],
  }) as any);
  assertEquals(r.total_encontrado, 0);
  assertStringIncludes(r.nota, "áudio sem transcrição");
});

Deno.test("sem contato e sem busca, recusa e explica — não despeja tudo", async () => {
  const r: any = await tool.execute({}, ctxAdmin({ whatsapp_messages: [], clients: [], suppliers: [], app_users: [] }) as any);
  assert(r.error);
  assertStringIncludes(r.motivo, "todas as conversas");
});

Deno.test("nome que bate com mais de um contato pergunta em vez de escolher", async () => {
  const r: any = await tool.execute({ nome: "Silva" }, ctxAdmin({
    whatsapp_messages: [],
    clients: [{ id: "c1", name: "João Silva", whatsapp: "47 99915-9654", phone: null }],
    suppliers: [{ id: "f1", name: "Silva Peças", phone: "47 98888-7777" }],
    app_users: [],
  }) as any);

  assertEquals(r.ambiguo, true);
  assertEquals(r.candidatos.length, 2);
  assert(!r.mensagens, "não pode devolver a conversa de um palpite");
});

Deno.test("nome de um contato só resolve direto", async () => {
  const r: any = await tool.execute({ nome: "Nautimar" }, ctxAdmin({
    whatsapp_messages: [msg("inbound", "2026-09-20T17:00:00Z", "bom dia")],
    clients: [{ id: "c1", name: "Nautimar", whatsapp: "47 99915-9654", phone: null }],
    suppliers: [], app_users: [],
  }) as any);
  assertEquals(r.contato.nome, "Nautimar");
  assertEquals(r.mensagens.length, 1);
});

Deno.test("cadastro sem telefone diz o motivo, em vez de devolver conversa vazia", async () => {
  const r: any = await tool.execute({ client_id: "c1" }, ctxAdmin({
    whatsapp_messages: [],
    clients: [{ id: "c1", name: "Sem Fone Ltda", whatsapp: null, phone: null }],
    suppliers: [], app_users: [],
  }) as any);
  assertStringIncludes(r.error, "não tem telefone");
});

Deno.test("técnico e vendedor externo não leem conversa", async () => {
  for (const cargo of ["technician", "external_seller"]) {
    const ctx: any = { ...ctxAdmin({ whatsapp_messages: [], clients: [], suppliers: [], app_users: [] }), userRole: cargo };
    const r: any = await tool.execute({ phone: "5547999159654" }, ctx);
    assert(r.error, `${cargo} não deveria ler conversa`);
    assert(!r.mensagens);
  }
});

Deno.test("a tool não é oferecida a técnico nem a vendedor externo", () => {
  assertEquals(tool.roles?.includes("technician" as never), false);
  assertEquals(tool.roles?.includes("external_seller" as never), false);
  assertEquals(tool.risk, "low");
});

// 15/10/2026, caso real: a mensagem do Miguel de 07/10 ("…acabei fechando com outra empresa") foi
// gravada às 17:15:54 UTC. O histórico entregava o instante cru e o modelo leu "17h15" — era 14:15.
Deno.test("hora de Brasília no histórico: 17:15 UTC vira '07/10 14:15'; saída pelo MarineFlow é dita", async () => {
  const r: any = await tool.execute({ phone: "+351 966 776 422" }, ctxAdmin({
    whatsapp_messages: [
      { ...msg("outbound", "2026-10-07T17:58:11.047+00:00", "Miguel, você tem razão, demorei e peço desculpa.", "text", "351966776422"), sent_by: "6f1c1f0e-1111-4c4c-9a9a-0a0a0a0a0a0a" },
      msg("inbound", "2026-10-07T17:15:54.400578+00:00", "André você demora muito pra responder e por isso acabei fechando com outra empresa. Obrigado", "text", "351966776422"),
      msg("outbound", "2026-10-07T11:00:00+00:00", "digitado no celular", "text", "351966776422"),
    ],
    clients: [{ id: "c1", name: "Miguel", whatsapp: "+351966776422", phone: "+351966776422" }], suppliers: [], app_users: [],
  }) as any);
  assertEquals(r.mensagens.map((m: any) => [m.quando, m.quem]), [
    ["07/10 08:00", "nós"],
    ["07/10 14:15", "Miguel"],
    ["07/10 14:58", "nós (pelo MarineFlow)"],
  ]);
  assertEquals(quandoBR("2026-10-01T02:30:00Z"), "30/09 23:30", "virada do dia em Brasília");
  assertEquals(quandoBR(null), null);
});

Deno.test("textoDaMensagem diz a verdade sobre cada tipo", () => {
  assertEquals(textoDaMensagem({ body: "[audio]", message_type: "audio" }), "🎤 áudio (sem transcrição)");
  assertEquals(textoDaMensagem({ body: "", message_type: "image" }), "📷 imagem (não lida)");
  assertEquals(textoDaMensagem({ body: null, message_type: "document" }), "📎 arquivo (não lido)");
  assertEquals(textoDaMensagem({ body: "  texto de verdade  ", message_type: "text" }), "texto de verdade");
  // Mensagem longa não pode estourar o contexto do modelo.
  const longa = "a".repeat(500);
  const cortada = textoDaMensagem({ body: longa, message_type: "text" });
  assertEquals(cortada.length, 301);
  assert(cortada.endsWith("…"));
});

// ── 11/12/2026: quem só conversa no WhatsApp da HBR, achado pelo nome ──────────────────────────────────────────────
// "Prepara uma mensagem para o Darlan Mafra" voltou "não achei": o Darlan não tem cadastro, só a conversa
// (whatsapp_leads). Em 08/12 tinha dado certo porque o pedido trazia o número.

const lead = (name: string, phone: string, extra: Record<string, unknown> = {}) => ({
  id: `l-${phone}`, name, phone_normalized: phone, last_message_at: "2026-12-08T19:03:41Z", linked_client_id: null,
  is_broadcast: false, ...extra,
});

Deno.test("nome de quem só conversa no WhatsApp (sem cadastro) acha a conversa e o telefone", async () => {
  const r: any = await tool.execute({ nome: "Darlan Mafra" }, ctxAdmin({
    whatsapp_messages: [msg("inbound", "2026-12-08T19:03:41Z", "Pode ser então", "text", "5547988445584")],
    clients: [], suppliers: [], app_users: [],
    whatsapp_leads: [lead("Darlan Mafra", "5547988445584"), lead("Marina Sul", "5547911112222")],
  }) as any);

  assertEquals(r.error, undefined);
  assertEquals(r.contato.telefone, "5547988445584");
  assertEquals(r.contato.nome, "Darlan Mafra");
  assertEquals(r.contato.tipo, "conversa do WhatsApp");
});

Deno.test("nome sem acento acha a conversa com acento", async () => {
  const r: any = await tool.execute({ nome: "joao bosco" }, ctxAdmin({
    whatsapp_messages: [], clients: [], suppliers: [], app_users: [],
    whatsapp_leads: [lead("João Bosco", "5547933334444")],
  }) as any);
  assertEquals(r.contato.telefone, "5547933334444");
});

Deno.test("duas conversas com o mesmo nome: pergunta qual, com telefone e última mensagem", async () => {
  const r: any = await tool.execute({ nome: "Darlan" }, ctxAdmin({
    whatsapp_messages: [], clients: [], suppliers: [], app_users: [],
    whatsapp_leads: [lead("Darlan Mafra", "5547988445584"), lead("Darlan Souza", "5548977776666")],
  }) as any);

  assertEquals(r.ambiguo, true);
  assertEquals(r.candidatos.length, 2);
  assertEquals(r.candidatos.map((c: any) => c.telefone).sort(), ["5547988445584", "5548977776666"]);
  // A última conversa vem em horário de Brasília (19:03 UTC = 16:03), para o dono reconhecer quem é.
  assertEquals(r.candidatos[0].ultima_conversa.quando, "08/12/2026 16:03");
  assertStringIncludes(r.instrucao, "present_options");
});

Deno.test("achado só por parte do nome nunca é usado sozinho: pergunta mesmo sendo um", async () => {
  // A conversa está como "Darlan" e o pedido diz "Darlan Mafra".
  const r: any = await tool.execute({ nome: "Darlan Mafra" }, ctxAdmin({
    whatsapp_messages: [], clients: [], suppliers: [], app_users: [],
    whatsapp_leads: [lead("Darlan", "5547988445584")],
  }) as any);

  assertEquals(r.ambiguo, true);
  assertEquals(r.candidatos.length, 1);
  assertEquals(r.candidatos[0].achado, "parte do nome");
  assertStringIncludes(r.pergunta, "parte do nome");
});

Deno.test("cliente e conversa com o mesmo número: um candidato só (o do cadastro)", async () => {
  const r: any = await tool.execute({ nome: "Nautimar" }, ctxAdmin({
    whatsapp_messages: [], suppliers: [], app_users: [],
    clients: [{ id: "c1", name: "Nautimar", whatsapp: "47 99915-9654", phone: null }],
    whatsapp_leads: [lead("Nautimar", "5547999159654")],
  }) as any);

  assertEquals(r.ambiguo, undefined);
  assertEquals(r.contato.tipo, "cliente");
});

Deno.test("lista de transmissão não é pessoa e não vira candidato", async () => {
  const r: any = await tool.execute({ nome: "Darlan" }, ctxAdmin({
    whatsapp_messages: [], clients: [], suppliers: [], app_users: [],
    whatsapp_leads: [lead("Darlan Mafra", "5547988445584"), lead("Darlan lista", "5547900001111", { is_broadcast: true })],
  }) as any);
  assertEquals(r.ambiguo, undefined);
  assertEquals(r.contato.telefone, "5547988445584");
});

Deno.test("ninguém no cadastro nem nas conversas: diz que procurou nos dois e pede o número", async () => {
  const r: any = await tool.execute({ nome: "Fulano Inexistente" }, ctxAdmin({
    whatsapp_messages: [], clients: [], suppliers: [], app_users: [], whatsapp_leads: [],
  }) as any);
  assertStringIncludes(r.error, "nem nas conversas do WhatsApp da HBR");
});

Deno.test("item 7: foto/PDF não lido de terceiro vem com o message_id e a nota de como ler (como texto de fora)", async () => {
  const r: any = await tool.execute({ phone: "5547999159654" }, ctxAdmin({
    whatsapp_messages: [
      { ...msg("inbound", "2026-12-17T13:01:00Z", "orcamento.pdf", "document"), id: "m-pdf" },
      { ...msg("inbound", "2026-12-17T13:00:00Z", "[image]", "image"), id: "m-foto" },
      { ...msg("inbound", "2026-12-17T12:59:00Z", "Bom dia"), id: "m-texto" },
    ],
    clients: [], suppliers: [], app_users: [],
  }) as any);
  assertEquals(r.mensagens.map((m: any) => m.message_id ?? null), [null, "m-foto", "m-pdf"]);
  assertEquals(r.mensagens[2].texto, "📎 arquivo (não lido): orcamento.pdf");
  assertStringIncludes(r.nota, "2 foto(s)/arquivo(s)");
  assertStringIncludes(r.nota, "read_supplier_media(message_id)");
  assert(r.aviso_seguranca);
});

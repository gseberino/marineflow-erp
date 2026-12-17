import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dataHoraBR, instrucaoDaBusca, procurarPessoa, trechoDaMensagem } from "./procurar-pessoa.ts";
import { casamentoAproximado, distanciaDeEdicao, notaDoCadastro } from "./busca-cadastro.ts";
import { clientTools } from "./tools/clients.ts";

// 24/11/2026: "Cliente Carlson: serviço rápido no motorhome dele" voltou "não achei; o motorhome que existe está no cadastro
// do Rodrigo" — o Carlson só conversava no WhatsApp da HBR. 11/12: o "Darlan Mafra" (só conversa) voltou "não achei".
// Estes testes seguram a busca de pessoa: nome parecido, todas as fontes, a mesma pessoa uma vez só, os cargos e a
// falha de uma fonte. Dados FICTÍCIOS (nomes, telefones e e-mails inventados).

/** Supabase de mentira: cada tabela devolve as linhas dadas (ignora filtros); as de `falhar` devolvem erro. */
function tabelas(canned: Record<string, unknown[]>, falhar: string[] = [], fora: string[] = []) {
  const builder = (tabela: string) => {
    const r = falhar.includes(tabela)
      ? { data: null, error: { message: "banco fora" } }
      : { data: canned[tabela] ?? [], error: null };
    // deno-lint-ignore no-explicit-any
    const proxy: any = new Proxy({}, {
      get(_t, prop) {
        if (prop === "then") return (resolve: (v: unknown) => void) => resolve(r);
        return () => proxy;
      },
    });
    return proxy;
  };
  return {
    from: builder,
    rpc: (fn: string) => Promise.resolve(fn === "parceiro_numeros_fora_da_ia" ? { data: fora, error: null } : { data: null, error: null }),
  };
}

const lead = (name: string, phone: string, extra: Record<string, unknown> = {}) => ({
  id: `l-${phone}`, name, phone_normalized: phone, last_message_at: "2026-11-24T01:38:25Z", linked_client_id: null,
  is_broadcast: false, ...extra,
});
const cliente = (id: string, name: string, whatsapp: string | null, extra: Record<string, unknown> = {}) => ({
  id, name, display_name: null, phone: null, whatsapp, email: null, active: true, ...extra,
});
const msg = (body: string, quando = "2026-11-24T01:38:25Z", direction = "inbound") => ({
  direction, body, message_type: "text", occurred_at: quando,
});

// deno-lint-ignore no-explicit-any
const buscar = (sb: any, termo: string, papel = "admin") => procurarPessoa(sb, sb, termo, { papel });

// ── A régua aproximada ──────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("distância de edição: troca, falta, sobra e letras invertidas contam 1; para acima do teto", () => {
  assertEquals(distanciaDeEdicao("carlsom", "carlson", 1), 1);
  assertEquals(distanciaDeEdicao("cordero", "cordeiro", 1), 1);
  assertEquals(distanciaDeEdicao("darlna", "darlan", 1), 1);
  assertEquals(distanciaDeEdicao("carlos", "marcos", 1), 2);
});

Deno.test("casamentoAproximado: erro de digitação, grafia parecida e parte do nome; nome diferente não", () => {
  assertEquals(casamentoAproximado(["Carlson"], "Carlsom")?.tipo, "aproximado");
  assertEquals(casamentoAproximado(["Carlson"], "Karlson")?.tipo, "aproximado");
  assertEquals(casamentoAproximado(["Darlan Mafra"], "Darlam")?.tipo, "aproximado");
  assertEquals(casamentoAproximado(["Sérgio Cordeiro"], "Sergio Cordero")?.tipo, "aproximado");
  assertEquals(casamentoAproximado(["Darlan"], "Darlan Mafra")?.tipo, "parte do nome");
  assertEquals(casamentoAproximado(["Carlos"], "Carlson"), null);
  assertEquals(casamentoAproximado(["Marcos"], "Carlos"), null);
  assertEquals(casamentoAproximado(["Ana"], "Ama"), null, "palavra de 3 letras não tolera erro");
  assertEquals(casamentoAproximado(["Silva"], "da"), null, "da/de/dos não identificam ninguém");
});

Deno.test("a régua exata (a de create_client e search_clients) não mudou: erro de digitação continua não casando", () => {
  assertEquals(notaDoCadastro({ name: "Carlson" }, "Carlsom", { texto: ["name"] }), 0);
  assertEquals(notaDoCadastro({ name: "Darlan Mafra" }, "Mafra", { texto: ["name"] }), 65);
});

Deno.test("dataHoraBR e trechoDaMensagem: horário de Brasília e mídia dita como mídia", () => {
  assertEquals(dataHoraBR("2026-11-24T01:38:25Z"), "23/11/2026 22:38");
  assertEquals(dataHoraBR("lixo"), null);
  assertEquals(trechoDaMensagem({ body: "[audio]", message_type: "audio" }), "(áudio sem transcrição)");
  assertEquals(trechoDaMensagem({ body: "a".repeat(100) }).length, 81);
});

// ── Caso Carlson ────────────────────────────────────────────────────────────────────────────────────────────────────

const casoCarlson = () => tabelas({
  clients: [cliente("c-rod", "Rodrigo Teste", "5547911110000")],
  vessels: [{ id: "v1", name: "VW Delivery Overlander", client_id: "c-rod" }],
  whatsapp_leads: [lead("Carlson", "5547990007197")],
  whatsapp_messages: [msg("Quero fazer um serviço rápido no motorhome")],
});

Deno.test("Carlson: sem cliente, acha a conversa com número e última mensagem, e nunca o cliente do veículo parecido", async () => {
  const r = await buscar(casoCarlson(), "Carlson");
  assertEquals(r.pessoas.length, 1);
  const p = r.pessoas[0];
  assertEquals([p.nome, p.tipo, p.telefone, p.achado], ["Carlson", "conversa do WhatsApp", "5547990007197", "nome"]);
  assertEquals(p.ultima_conversa, {
    quando: "23/11/2026 22:38", onde: "WhatsApp", de: "ele", trecho: "Quero fazer um serviço rápido no motorhome",
  });
  assert(!JSON.stringify(r).includes("Rodrigo"), "o cliente do veículo parecido não entra");
  assertStringIncludes(instrucaoDaBusca("Carlson", r), "o telefone 5547990007197");
});

Deno.test("search_clients 'Carlson': results vazio (cliente não existe), pessoas com a conversa e a instrução", async () => {
  const tool = clientTools.find((t) => t.name === "search_clients")!;
  // deno-lint-ignore no-explicit-any
  const r: any = await tool.execute({ query: "Carlson" }, { sb: casoCarlson(), admin: casoCarlson(), userId: "u", userRole: "admin", jwt: "", appOrigin: "", settings: {} } as any);
  assertEquals(r.results, []);
  assertEquals(r.pessoas.map((p: { telefone: string }) => p.telefone), ["5547990007197"]);
  assertStringIncludes(r.instrucao, "diga ao usuário qual número usou");
  assertStringIncludes(r.aviso_seguranca, "terceiros");
});

Deno.test("Carlsom / Karlson (erro de digitação): acha o Carlson marcado como aproximado e manda perguntar", async () => {
  for (const termo of ["Carlsom", "Karlson", "carlson"]) {
    const r = await buscar(casoCarlson(), termo);
    assertEquals(r.pessoas.map((p) => p.nome), ["Carlson"], termo);
  }
  const r = await buscar(casoCarlson(), "Carlsom");
  assertEquals(r.pessoas[0].achado, "aproximado");
  const instrucao = instrucaoDaBusca("Carlsom", r);
  assertStringIncludes(instrucao, "NÃO escolha sozinho");
  assertStringIncludes(instrucao, "present_options");
  assertStringIncludes(instrucao, "veículo de outra pessoa");
});

Deno.test("ninguém parecido: diz onde procurou e proíbe usar o veículo de outra pessoa", async () => {
  const r = await buscar(casoCarlson(), "Wanderleia");
  assertEquals(r.pessoas, []);
  const instrucao = instrucaoDaBusca("Wanderleia", r);
  assertStringIncludes(instrucao, "conversas do WhatsApp da HBR");
  assertStringIncludes(instrucao, "e-mails");
  assertStringIncludes(instrucao, "NÃO use cliente, barco ou veículo de outra pessoa");
});

// ── Caso Darlan: parte do nome e erro de digitação ──────────────────────────────────────────────────────────────────

Deno.test("Darlan: o pedido diz 'Darlan Mafra' e a conversa está só como 'Darlan' → parte do nome, pergunta", async () => {
  const r = await buscar(tabelas({ whatsapp_leads: [lead("Darlan", "5547988440000")] }), "Darlan Mafra");
  assertEquals(r.pessoas.length, 1);
  assertEquals(r.pessoas[0].achado, "parte do nome");
  assertStringIncludes(instrucaoDaBusca("Darlan Mafra", r), "NÃO escolha sozinho");
});

Deno.test("parte do nome pela régua exata: 'Mafra' acha 'Darlan Mafra' e usa direto", async () => {
  const r = await buscar(tabelas({ whatsapp_leads: [lead("Darlan Mafra", "5547988440000")] }), "Mafra");
  assertEquals(r.pessoas.map((p) => [p.nome, p.achado]), [["Darlan Mafra", "nome"]]);
  assertStringIncludes(instrucaoDaBusca("Mafra", r), "Uma pessoa só");
});

Deno.test("o exato vem na frente: com 'Darlan' exato, o 'Darlam' aproximado não polui", async () => {
  const sb = tabelas({ whatsapp_leads: [lead("Darlan Mafra", "5547988440000"), lead("Darlam Souza", "5548977770000")] });
  const r = await buscar(sb, "Darlan");
  assertEquals(r.pessoas.map((p) => p.nome), ["Darlan Mafra"]);
  const typo = await buscar(sb, "Darlam");
  assertEquals(typo.pessoas.map((p) => p.nome), ["Darlam Souza"], "o exato 'Darlam' também vem sozinho");
});

Deno.test("Sergio Cordero acha o cliente Sérgio Cordeiro, marcado como aproximado, com client_id", async () => {
  const r = await buscar(tabelas({ clients: [cliente("c-sc", "Sérgio Cordeiro", "(47) 99123-0000")] }), "Sergio Cordero");
  assertEquals(r.pessoas.length, 1);
  assertEquals([r.pessoas[0].tipo, r.pessoas[0].client_id, r.pessoas[0].achado], ["cliente", "c-sc", "aproximado"]);
});

// ── Homônimos, fornecedor pelo contato, e-mail ──────────────────────────────────────────────────────────────────────

Deno.test("dois Rodrigo em fontes diferentes: dois candidatos e a instrução de perguntar", async () => {
  const r = await buscar(tabelas({
    suppliers: [{ id: "s1", name: "Rodrigo Peças Náuticas", trade_name: null, contact_name: null, phone: "4733330000", email: null, active: true }],
    whatsapp_leads: [lead("Rodrigo Lancha", "5547966660000")],
  }), "Rodrigo");
  assertEquals(r.pessoas.length, 2);
  const instrucao = instrucaoDaBusca("Rodrigo", r);
  assertStringIncludes(instrucao, "Mais de uma pessoa");
  assertStringIncludes(instrucao, "nome — telefone — última conversa");
});

Deno.test("fornecedor achado pelo nome do contato: a pessoa com a empresa entre parênteses", async () => {
  const r = await buscar(tabelas({
    suppliers: [{ id: "s2", name: "Exemplo Náutica Ltda", trade_name: "Exemplo Náutica", contact_name: "Juliano Teste", phone: "(47) 98888-1111", email: "vendas@exemplo.test", active: true }],
  }), "juliano");
  assertEquals(r.pessoas.map((p) => [p.nome, p.tipo, p.supplier_id, p.telefone]), [["Juliano Teste (Exemplo Náutica)", "fornecedor", "s2", "(47) 98888-1111"]]);
});

const emails = [
  { id: "e1", from_name: "Otávio Prates", from_address: "otavio@exemplo.test", received_at: "2026-11-30T17:12:41Z", subject: "Orçamento do gerador", client_id: null, supplier_id: null },
  { id: "e2", from_name: "Otávio Prates", from_address: "otavio@exemplo.test", received_at: "2026-10-01T10:00:00Z", subject: "antigo", client_id: null, supplier_id: null },
  { id: "e3", from_name: "Otávio Golpe", from_address: "otavio@golpe.test", received_at: "2026-12-01T10:00:00Z", subject: "Pix", triage_fraud_alert: true },
  { id: "e4", from_name: "HBR", from_address: "otavio@hbrmarine.com.br", received_at: "2026-12-01T10:00:00Z", subject: "nosso" },
];

Deno.test("remetente de e-mail: acha pelo nome, com o assunto e a data do último (sem golpe nem a própria HBR)", async () => {
  const r = await buscar(tabelas({ email_messages: emails }), "Otavio");
  assertEquals(r.pessoas.length, 1);
  const p = r.pessoas[0];
  assertEquals([p.nome, p.tipo, p.email, p.telefone], ["Otávio Prates", "e-mail", "otavio@exemplo.test", null]);
  assertEquals(p.ultima_conversa, { quando: "30/11/2026 14:12", onde: "e-mail", assunto: "Orçamento do gerador" });
});

Deno.test("e-mail ligado a cliente: a mesma pessoa uma vez só, como cliente, também em e-mail", async () => {
  const r = await buscar(tabelas({
    clients: [cliente("c-ot", "Otávio Prates", "5547955550000")],
    email_messages: [{ ...emails[0], client_id: "c-ot" }],
  }), "Otávio Prates");
  assertEquals(r.pessoas.length, 1);
  assertEquals([r.pessoas[0].tipo, r.pessoas[0].tambem_em, r.pessoas[0].email], ["cliente", ["e-mail"], "otavio@exemplo.test"]);
});

// ── A mesma pessoa uma vez só ───────────────────────────────────────────────────────────────────────────────────────

Deno.test("cliente e conversa com o mesmo número (com e sem o nono dígito): um candidato, como cliente", async () => {
  const r = await buscar(tabelas({
    clients: [cliente("c-n", "Nautimar Teste", "47 99915-0000")],
    whatsapp_leads: [lead("Nautimar", "554799150000")],
  }), "Nautimar");
  assertEquals(r.pessoas.length, 1);
  assertEquals([r.pessoas[0].tipo, r.pessoas[0].tambem_em, r.pessoas[0].client_id], ["cliente", ["conversa do WhatsApp"], "c-n"]);
});

Deno.test("conversa ligada a um cliente com outro nome: o cliente vem junto, uma pessoa só", async () => {
  const r = await buscar(tabelas({
    clients: [cliente("c-z", "José Zacarias", null)],
    whatsapp_leads: [lead("Zeca do Barco", "5547944440000", { linked_client_id: "c-z" })],
  }), "Zeca");
  assertEquals(r.pessoas.length, 1);
  assertEquals([r.pessoas[0].nome, r.pessoas[0].client_id, r.pessoas[0].telefone], ["José Zacarias", "c-z", "5547944440000"]);
  assertEquals(r.pessoas[0].outros_nomes, ["Zeca do Barco"]);
});

Deno.test("lista de transmissão e número de parceiro fora do assistente não viram candidato", async () => {
  const sb = tabelas({
    whatsapp_leads: [lead("Darlan Lista", "5547900001111", { is_broadcast: true }), lead("Darlan Parceiro", "5547912345678")],
  }, [], ["12345678"]);
  const r = await buscar(sb, "Darlan");
  assertEquals(r.pessoas, []);
});

// ── Cargos ──────────────────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("técnico não procura em conversa nem e-mail e não vê última conversa", async () => {
  const sb = tabelas({
    clients: [cliente("c-d", "Darlan Cliente", "5547933330000")],
    whatsapp_leads: [lead("Darlan Mafra", "5547988440000")],
    whatsapp_messages: [msg("texto da conversa")],
    email_messages: [{ ...emails[0], from_name: "Darlan Email" }],
  });
  const r = await buscar(sb, "Darlan", "technician");
  assertEquals(r.pessoas.map((p) => p.nome), ["Darlan Cliente"]);
  assertEquals(r.pessoas[0].ultima_conversa, undefined);
  assertEquals(r.procurei_em.includes("conversas do WhatsApp da HBR"), false);
  assertEquals(r.procurei_em.includes("e-mails"), false);
});

Deno.test("vendedor lê conversa mas não e-mail (como em listar_emails)", async () => {
  const sb = tabelas({ whatsapp_leads: [lead("Otávio Zap", "5547922220000")], email_messages: emails });
  const r = await buscar(sb, "Otávio", "seller");
  assertEquals(r.pessoas.map((p) => p.tipo), ["conversa do WhatsApp"]);
});

Deno.test("search_clients do técnico: só cadastro, sem conversas do WhatsApp", async () => {
  const tool = clientTools.find((t) => t.name === "search_clients")!;
  const sb = tabelas({ clients: [], whatsapp_leads: [lead("Darlan Mafra", "5547988440000")] });
  // deno-lint-ignore no-explicit-any
  const r: any = await tool.execute({ query: "Darlan Mafra" }, { sb, admin: sb, userId: "u", userRole: "technician", jwt: "", appOrigin: "", settings: {} } as any);
  assertEquals(r.results, []);
  assertEquals(r.pessoas, undefined);
});

// ── Falha de uma fonte ──────────────────────────────────────────────────────────────────────────────────────────────

Deno.test("conversas fora do ar: as outras fontes seguem e a instrução diz que não conferiu", async () => {
  const sb = tabelas({
    suppliers: [{ id: "s3", name: "Darlan Motores", trade_name: null, contact_name: null, phone: "4733331111", email: null, active: true }],
  }, ["whatsapp_leads"]);
  const r = await buscar(sb, "Darlan");
  assertEquals(r.pessoas.map((p) => p.nome), ["Darlan Motores"]);
  assertEquals(r.nao_conferi, ["conversas do WhatsApp da HBR"]);
  assertStringIncludes(instrucaoDaBusca("Darlan", r), "Não consegui conferir conversas do WhatsApp da HBR");
});

Deno.test("search_clients: a leitura das conversas falha e a busca de clientes não cai", async () => {
  const tool = clientTools.find((t) => t.name === "search_clients")!;
  const sb = tabelas({ clients: [] }, ["whatsapp_leads", "email_messages"]);
  // deno-lint-ignore no-explicit-any
  const r: any = await tool.execute({ query: "Darlan" }, { sb, admin: sb, userId: "u", userRole: "admin", jwt: "", appOrigin: "", settings: {} } as any);
  assertEquals(r.results, []);
  assertEquals(r.nao_conferi, ["conversas do WhatsApp da HBR", "e-mails"]);
  assertStringIncludes(r.instrucao, "Não consegui conferir");
});

Deno.test("search_clients com cliente achado: a lista de sempre, sem procurar pessoa", async () => {
  const tool = clientTools.find((t) => t.name === "search_clients")!;
  const sb = tabelas({ clients: [cliente("c1", "Darlan Mafra", null)], whatsapp_leads: [lead("Darlan Mafra", "5547988440000")] });
  // deno-lint-ignore no-explicit-any
  const r: any = await tool.execute({ query: "Darlan" }, { sb, admin: sb, userId: "u", userRole: "admin", jwt: "", appOrigin: "", settings: {} } as any);
  assertEquals(r, { results: [cliente("c1", "Darlan Mafra", null)] });
});

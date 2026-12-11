import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { conversasPorNome, instrucaoDasConversas, primeiroNome } from "./conversa-por-nome.ts";
import { clientTools } from "./tools/clients.ts";

// 11/12/2026: o "Darlan Mafra" só existia como conversa do WhatsApp da HBR (whatsapp_leads) e a busca pelo nome não o
// achava. Estes testes seguram a busca nas conversas e o que search_clients devolve quando não há cliente.

function tabelas(canned: Record<string, unknown[]>, falhar: string[] = []) {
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
    rpc: (fn: string) => Promise.resolve(fn === "parceiro_numeros_fora_da_ia" ? { data: [], error: null } : { data: null, error: null }),
  };
}

const lead = (name: string, phone: string, extra: Record<string, unknown> = {}) => ({
  id: `l-${phone}`, name, phone_normalized: phone, last_message_at: "2026-12-08T19:03:41Z", linked_client_id: null,
  is_broadcast: false, ...extra,
});

Deno.test("primeiroNome: só com mais de uma palavra, e a primeira com 3 letras ou mais", () => {
  assertEquals(primeiroNome("Darlan Mafra"), "darlan");
  assertEquals(primeiroNome("Darlan"), null);
  assertEquals(primeiroNome("Zé da Silva"), "silva");
});

Deno.test("conversasPorNome: nome inteiro, sem acento, sem lista de transmissão, sem número repetido", async () => {
  const sb = tabelas({
    whatsapp_leads: [
      lead("Darlan Mafra", "5547988445584"),
      lead("Darlan Mafra", "554788445584"), // o mesmo número sem o nono dígito
      lead("Darlan Mafra (lista)", "5547900001111", { is_broadcast: true }),
      lead("Outro", "5547911112222"),
    ],
  });
  const r = await conversasPorNome(sb, "darlan mafra");
  assertEquals(r.length, 1);
  assertEquals(r[0], {
    nome: "Darlan Mafra", telefone: "5547988445584", ultima_mensagem: "2026-12-08", cliente_vinculado: null,
  });
});

Deno.test("conversasPorNome: sem o nome inteiro, tenta o primeiro nome e marca", async () => {
  const r = await conversasPorNome(tabelas({ whatsapp_leads: [lead("Darlan", "5547988445584")] }), "Darlan Mafra");
  assertEquals(r.length, 1);
  assertEquals(r[0].so_pelo_primeiro_nome, true);
  assertStringIncludes(instrucaoDasConversas(r), "NÃO use nenhuma sem o usuário confirmar");
});

Deno.test("conversasPorNome: erro de leitura lança (não vira 'ninguém')", async () => {
  let lancou = false;
  try {
    await conversasPorNome(tabelas({}, ["whatsapp_leads"]), "Darlan");
  } catch {
    lancou = true;
  }
  assertEquals(lancou, true);
});

const buscar = clientTools.find((t) => t.name === "search_clients")!;
// deno-lint-ignore no-explicit-any
const ctx = (sb: any) => ({ sb, admin: sb, userId: "u1", userRole: "admin", jwt: "", appOrigin: "", settings: {} }) as any;

Deno.test("search_clients sem cliente traz quem conversa no WhatsApp com o nome, e o que fazer", async () => {
  // deno-lint-ignore no-explicit-any
  const r: any = await buscar.execute({ query: "Darlan Mafra" }, ctx(tabelas({
    clients: [],
    whatsapp_leads: [lead("Darlan Mafra", "5547988445584"), lead("Darlan Vinculado", "5547922223333", { linked_client_id: "c9" })],
  })));
  assertEquals(r.results, []);
  assertEquals(r.conversas_do_whatsapp.map((c: { telefone: string }) => c.telefone), ["5547988445584"]);
  assertStringIncludes(r.instrucao, "to_phone");
});

Deno.test("search_clients com cliente achado: a lista de sempre, sem conversas", async () => {
  // deno-lint-ignore no-explicit-any
  const r: any = await buscar.execute({ query: "Darlan" }, ctx(tabelas({
    clients: [{ id: "c1", name: "Darlan Mafra", active: true }],
    whatsapp_leads: [lead("Darlan Mafra", "5547988445584")],
  })));
  assertEquals(r.results.length, 1);
  assertEquals(r.conversas_do_whatsapp, undefined);
});

Deno.test("search_clients: a leitura das conversas falha e a busca de clientes não cai", async () => {
  // deno-lint-ignore no-explicit-any
  const r: any = await buscar.execute({ query: "Darlan" }, ctx(tabelas({ clients: [] }, ["whatsapp_leads"])));
  assertEquals(r.results, []);
  assertStringIncludes(r.aviso, "get_whatsapp_conversation");
});

Deno.test("search_clients do técnico não traz conversas do WhatsApp (ele não lê conversa)", async () => {
  const sb = tabelas({ clients: [], whatsapp_leads: [lead("Darlan Mafra", "5547988445584")] });
  // deno-lint-ignore no-explicit-any
  const r: any = await buscar.execute({ query: "Darlan Mafra" }, { ...ctx(sb), userRole: "technician" });
  assertEquals(r, { results: [] });
});

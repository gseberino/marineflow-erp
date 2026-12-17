// Vigia das rotinas (17/12/2026): o desfecho de cada rotina e o registro, com um banco de mentira. O que se protege:
// a rodada sem nada a fazer não conta (null), a triagem que falha em todo e-mail vira false com só a classe do erro,
// e registrar NUNCA derruba a rotina (erro e exceção viram false).
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  desfechoDaLeitura, desfechoDaRegua, desfechoDaTriagem, desfechoDoExtrato, detalheCurto, registrarRotina,
} from "./registrar.ts";

Deno.test("leitura dos e-mails: caixa com erro = falha; todas certas = ok; nenhuma caixa = nada a fazer", () => {
  assertEquals(desfechoDaLeitura([]), { ok: null, detalhe: null });
  assertEquals(desfechoDaLeitura([{ caixa: "a@hbr" }, { caixa: "b@hbr" }]), { ok: true, detalhe: null });
  assertEquals(desfechoDaLeitura([{ caixa: "a@hbr", erro: "login recusado" }, { caixa: "b@hbr" }]),
    { ok: false, detalhe: "1 de 2 caixa(s) com erro: login recusado" });
});

Deno.test("triagem: o caso de 25/11 (falha em todo e-mail) é falha, com a classe mais comum", () => {
  assertEquals(desfechoDaTriagem({ falhas: ["HTTP 402 (sem crédito)", "HTTP 402 (sem crédito)", "tempo esgotado"], triados: 0 }),
    { ok: false, detalhe: "3 e-mails ficaram sem triagem: HTTP 402 (sem crédito)" });
  assertEquals(desfechoDaTriagem({ falhas: ["pedido ao PC venceu"], triados: 4 }),
    { ok: false, detalhe: "1 e-mail ficou sem triagem: pedido ao PC venceu" });
});

Deno.test("triagem: rodada sem e-mail é 'nada a fazer' (não quebra a sequência de falhas); triou = ok", () => {
  assertEquals(desfechoDaTriagem({ falhas: [], triados: 0 }), { ok: null, detalhe: null });
  assertEquals(desfechoDaTriagem({ falhas: [], triados: 2 }), { ok: true, detalhe: null });
});

Deno.test("triagem: as respostas do PC que não foram aplicadas são falha", () => {
  assertEquals(desfechoDaTriagem({ falhas: [], triados: 3, erroDoPc: "timeout" }),
    { ok: false, detalhe: "respostas do PC não aplicadas: timeout" });
  assertEquals(desfechoDaTriagem({ falhas: [], triados: 3, erroDoPc: undefined }), { ok: true, detalhe: null });
});

Deno.test("extrato do banco: conexão com erro = falha; sem conexão = nada a fazer", () => {
  assertEquals(desfechoDoExtrato([]), { ok: null, detalhe: null });
  assertEquals(desfechoDoExtrato([{ status: "ok" }]), { ok: true, detalhe: null });
  assertEquals(desfechoDoExtrato([{ status: "ok" }, { status: "error", mensagem: "item desconectado" }]),
    { ok: false, detalhe: "1 de 2 conexão(ões) com erro: item desconectado" });
});

Deno.test("régua de cobrança: desligada = nada; caiu ou erro num cliente = falha; sem erro = ok", () => {
  assertEquals(desfechoDaRegua(null), { ok: null, detalhe: null });
  assertEquals(desfechoDaRegua({ erro: "leitura falhou" }), { ok: false, detalhe: "leitura falhou" });
  assertEquals(desfechoDaRegua({ erros: ["Fulano: x", "Beltrano: y"] }), { ok: false, detalhe: "2 erro(s): Fulano: x" });
  assertEquals(desfechoDaRegua({ erros: [] }), { ok: true, detalhe: null });
});

Deno.test("detalhe curto: espaços juntos, vazio = null, corta com reticências", () => {
  assertEquals(detalheCurto("  a \n b  "), "a b");
  assertEquals(detalheCurto("   "), null);
  assertEquals(detalheCurto(42), null);
  assertEquals(detalheCurto("x".repeat(400))?.length, 300);
});

Deno.test("registrarRotina chama rotina_registrar com os nomes certos e devolve se gravou", async () => {
  const chamadas: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      chamadas.push({ fn, args });
      return Promise.resolve({ data: { ok: true, id: 1 }, error: null });
    },
  };
  assertEquals(await registrarRotina(db, "triagem-email", { ok: false, detalhe: "x" }, { triados: 0 }), true);
  assertEquals(chamadas, [{
    fn: "rotina_registrar",
    args: { p_rotina: "triagem-email", p_ok: false, p_detalhe: "x", p_dados: { triados: 0 } },
  }]);
});

Deno.test("registrarRotina nunca lança: erro do banco, exceção e função ausente viram false", async () => {
  const comErro = { rpc: () => Promise.resolve({ data: null, error: { message: "function rotina_registrar does not exist" } }) };
  const quebra = { rpc: () => { throw new Error("rede"); } };
  const recusa = { rpc: () => Promise.reject(new Error("rede")) };
  const naoGravou = { rpc: () => Promise.resolve({ data: { ok: false, erro: "rotina inválida" }, error: null }) };
  assertEquals(await registrarRotina(comErro, "email-imap", { ok: true, detalhe: null }), false);
  assertEquals(await registrarRotina(quebra, "email-imap", { ok: true, detalhe: null }), false);
  assertEquals(await registrarRotina(recusa, "email-imap", { ok: true, detalhe: null }), false);
  assertEquals(await registrarRotina(naoGravou, "email-imap", { ok: true, detalhe: null }), false);
});

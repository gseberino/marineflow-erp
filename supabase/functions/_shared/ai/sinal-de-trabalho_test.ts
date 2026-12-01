// Tique azul + "digitando…" enquanto o Claude trabalha (01/12/2026).
// O que se protege: a regra do dono ("digitando só quando for realmente responder"): nenhum bloco começa com o pedido
// fora de pending/processing; o tique azul vai na mensagem certa; o teto respeita os 150 s da função; falha do provedor
// ou do banco não lança nem insiste; nada de telefone, texto ou id no console.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  BLOCO_DIGITANDO_MS,
  type DepsDoSinal,
  depsDoBanco,
  jobEmAndamento,
  proximoBloco,
  sinalizarTrabalho,
  sinalLigado,
  TETO_DIGITANDO_MS,
} from "./sinal-de-trabalho.ts";

const TELEFONE = "5547999990000";
const MENSAGEM = "bbbbbbbb-0000-4000-8000-000000000002";
const JOB = "cccccccc-0000-4000-8000-000000000003";
const WA_ID = "3EB0ABCDEF0123456789";

type Chamada = { tipo: "lida"; to: string; id: string; fromMe: boolean } | { tipo: "digitando"; to: string; ms: number };

/**
 * Mundo falso: o relógio anda com cada bloco de "digitando…" (como a Evolution, que segura a chamada pelo `delay`);
 * `statusPorLeitura` é o status devolvido em cada leitura do job, na ordem (o último se repete).
 */
function mundo(op: {
  statusPorLeitura: Array<string | null>;
  waId?: string | null;
  lidaOk?: boolean;
  presencaOk?: boolean;
  semPresenca?: boolean;
  lancaNoStatus?: boolean;
}) {
  let relogio = 1_000_000;
  let leituras = 0;
  const chamadas: Chamada[] = [];
  const deps: DepsDoSinal = {
    lerIdNoWhatsApp: (id) => Promise.resolve(id === MENSAGEM ? (op.waId === undefined ? WA_ID : op.waId) : null),
    lerStatusDoJob: (id) => {
      if (op.lancaNoStatus) return Promise.reject(new TypeError(`rede caiu ${TELEFONE}`));
      const s = op.statusPorLeitura[Math.min(leituras, op.statusPorLeitura.length - 1)];
      leituras++;
      return Promise.resolve(id === JOB ? s : null);
    },
    provedor: {
      markRead: (to, id, fromMe) => {
        chamadas.push({ tipo: "lida", to, id, fromMe });
        return Promise.resolve(op.lidaOk === false ? { ok: false, error: "x", retryable: true } : { ok: true, providerMessageId: "" });
      },
      sendPresence: op.semPresenca ? undefined : (to, _presence, ms = 0) => {
        chamadas.push({ tipo: "digitando", to, ms });
        relogio += ms;
        return Promise.resolve(op.presencaOk === false ? { ok: false, error: "HTTP 502", retryable: true } : { ok: true, providerMessageId: "" });
      },
    },
    agora: () => relogio,
  };
  return { deps, chamadas, leituras: () => leituras };
}

const P = { telefone: TELEFONE, mensagemId: MENSAGEM, jobId: JOB };
const digitando = (c: Chamada[]) => c.filter((x) => x.tipo === "digitando");

Deno.test("pedido na fila e depois trabalhando: tique azul e um bloco de 20 s por leitura em andamento, até terminar", async () => {
  const m = mundo({ statusPorLeitura: ["pending", "processing", "processing", "completed"] });
  const r = await sinalizarTrabalho(m.deps, P);
  assertEquals(r, { lida: true, blocos: 3, fim: "terminou" });
  assertEquals(m.chamadas[0], { tipo: "lida", to: TELEFONE, id: WA_ID, fromMe: false });
  assertEquals(digitando(m.chamadas).map((c) => c.ms), [BLOCO_DIGITANDO_MS, BLOCO_DIGITANDO_MS, BLOCO_DIGITANDO_MS]);
});

Deno.test("regra do dono: pedido que já terminou não ganha nenhum digitando (só o tique azul)", async () => {
  for (const fim of ["completed", "failed", "cancelled"]) {
    const m = mundo({ statusPorLeitura: [fim] });
    const r = await sinalizarTrabalho(m.deps, P);
    assertEquals(r.fim, "terminou", fim);
    assertEquals(digitando(m.chamadas).length, 0, fim);
  }
});

Deno.test("regra do dono: cada bloco é precedido por uma leitura do job em andamento", async () => {
  const m = mundo({ statusPorLeitura: ["pending", "processing", "failed"] });
  const r = await sinalizarTrabalho(m.deps, P);
  // 3 leituras, 2 blocos: o terceiro bloco nunca começou porque o job falhou (o aviso da causa é a resposta)
  assertEquals(m.leituras(), 3);
  assertEquals(r.blocos, 2);
});

Deno.test("job que some (ou leitura com erro do banco) para sem digitando", async () => {
  const m = mundo({ statusPorLeitura: [null] });
  const r = await sinalizarTrabalho(m.deps, P);
  assertEquals(r.fim, "sem_job");
  assertEquals(digitando(m.chamadas).length, 0);
});

Deno.test("teto: nenhum bloco começa depois de 135 s e o último é cortado para caber", async () => {
  const m = mundo({ statusPorLeitura: ["processing"] });
  const r = await sinalizarTrabalho(m.deps, P);
  assertEquals(r.fim, "teto");
  const ms = digitando(m.chamadas).map((c) => c.ms);
  assertEquals(ms.reduce((a, b) => a + b, 0), TETO_DIGITANDO_MS);
  assertEquals(ms.at(-1), TETO_DIGITANDO_MS % BLOCO_DIGITANDO_MS); // 135 = 6×20 + 15
  assert(TETO_DIGITANDO_MS < 150_000, "a função morre em 150 s no plano Free");
});

Deno.test("proximoBloco: 20 s, o resto antes do teto, nada quando resta menos de 3 s", () => {
  assertEquals(proximoBloco(0), 20_000);
  assertEquals(proximoBloco(120_000), 15_000);
  assertEquals(proximoBloco(TETO_DIGITANDO_MS - 3_000), 3_000);
  assertEquals(proximoBloco(TETO_DIGITANDO_MS - 2_999), null);
  assertEquals(proximoBloco(TETO_DIGITANDO_MS + 1), null);
});

Deno.test("jobEmAndamento: só pending e processing", () => {
  assert(jobEmAndamento("pending"));
  assert(jobEmAndamento("processing"));
  for (const s of ["completed", "failed", "cancelled", "", null]) assert(!jobEmAndamento(s));
});

Deno.test("Evolution recusando o digitando: para no primeiro erro, sem insistir", async () => {
  const m = mundo({ statusPorLeitura: ["processing"], presencaOk: false });
  const r = await sinalizarTrabalho(m.deps, P);
  assertEquals(r, { lida: true, blocos: 0, fim: "falha_presenca" });
  assertEquals(digitando(m.chamadas).length, 1);
});

Deno.test("sem o id do WhatsApp: não marca lida, mas o digitando segue a regra do job", async () => {
  const m = mundo({ statusPorLeitura: ["pending", "completed"], waId: null });
  const r = await sinalizarTrabalho(m.deps, P);
  assertEquals(r, { lida: false, blocos: 1, fim: "terminou" });
  assertEquals(m.chamadas.filter((c) => c.tipo === "lida").length, 0);
});

Deno.test("tique azul recusado não impede o digitando", async () => {
  const m = mundo({ statusPorLeitura: ["pending", "completed"], lidaOk: false });
  const r = await sinalizarTrabalho(m.deps, P);
  assertEquals(r, { lida: false, blocos: 1, fim: "terminou" });
});

Deno.test("provedor sem sendPresence: só o tique azul", async () => {
  const m = mundo({ statusPorLeitura: ["pending"], semPresenca: true });
  const r = await sinalizarTrabalho(m.deps, P);
  assertEquals(r, { lida: true, blocos: 0, fim: "falha_presenca" });
});

Deno.test("erro no meio nunca lança e o console não leva telefone nem ids", async () => {
  const avisos: string[] = [];
  const original = console.warn;
  console.warn = (...a: unknown[]) => void avisos.push(a.map(String).join(" "));
  try {
    const r = await sinalizarTrabalho(mundo({ statusPorLeitura: ["pending"], lancaNoStatus: true }).deps, P);
    assertEquals(r.fim, "erro");
    await sinalizarTrabalho(mundo({ statusPorLeitura: ["processing"], presencaOk: false, lidaOk: false }).deps, P);
  } finally {
    console.warn = original;
  }
  assert(avisos.length >= 2);
  for (const a of avisos) {
    for (const proibido of [TELEFONE, MENSAGEM, JOB, WA_ID, "rede caiu"]) assert(!a.includes(proibido), a);
  }
});

Deno.test("depsDoBanco lê só wa_message_id e status (nunca o corpo da mensagem)", async () => {
  const selects: Array<{ tabela: string; colunas: string }> = [];
  const admin = {
    from(tabela: string) {
      return {
        select(colunas: string) {
          selects.push({ tabela, colunas });
          return {
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: tabela === "ai_jobs" ? { status: "processing" } : { wa_message_id: WA_ID }, error: null }),
            }),
          };
        },
      };
    },
  };
  const deps = depsDoBanco(admin, {});
  assertEquals(await deps.lerIdNoWhatsApp(MENSAGEM), WA_ID);
  assertEquals(await deps.lerStatusDoJob(JOB), "processing");
  assertEquals(selects, [
    { tabela: "whatsapp_messages", colunas: "wa_message_id" },
    { tabela: "ai_jobs", colunas: "status" },
  ]);
});

Deno.test("depsDoBanco: erro do banco vira null (o sinal para), não exceção", async () => {
  const admin = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { code: "57014" } }) }) }) }),
  };
  const deps = depsDoBanco(admin, {});
  assertEquals(await deps.lerIdNoWhatsApp(MENSAGEM), null);
  assertEquals(await deps.lerStatusDoJob(JOB), null);
});

Deno.test("chave de emergência: só 'off' desliga; sem a chave, ligado", () => {
  assert(sinalLigado({}));
  assert(sinalLigado({ whatsapp_digitando: "on" }));
  assert(!sinalLigado({ whatsapp_digitando: "off" }));
  assert(!sinalLigado({ whatsapp_digitando: " OFF " }));
});

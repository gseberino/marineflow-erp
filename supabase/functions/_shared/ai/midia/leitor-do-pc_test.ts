import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { leituraDoJob, leitorDisponivel, lerNoPc, linhaDoJobDeLeitura, motivoDoErro, TIPO_DO_JOB } from "./leitor-do-pc.ts";
import { bancoFalso, JPEG, workerDoLeitor } from "./midia-fakes_test.ts";

const AGORA = Date.parse("2026-12-17T13:00:30.000Z");
const DONO = "00000000-0000-4000-8000-000000000001";
const UUID = "11111111-2222-4333-8444-555555555555";

Deno.test("linhaDoJobDeLeitura: é o contrato v1 do leitor do PC (perfil comprovante, modo completo), com tipo próprio", () => {
  const l = linhaDoJobDeLeitura({
    id: UUID, caminho: `2026/12/${UUID}.jpg`, url: "https://x.supabase.co/storage/v1/object/sign/comprovantes/2026/12/a.jpg?t=1",
    tipo: { mime: "image/jpeg", ext: "jpg" }, bytes: 10, sha256: "a".repeat(64), recebidoEm: new Date("2026-12-17T13:00:00Z"),
    tipoWhatsapp: "image", pedidoPor: DONO, mensagemId: "msg-1", agora: AGORA, esperaMs: 45_000,
  });
  assertEquals(l.provider, "local-doc");
  assertEquals(l.model, "leitor-v1");
  assertEquals(l.task_profile, "comprovante");
  assertEquals(l.prompt, "ler_comprovante");
  assertEquals(l.response_format, "json");
  assertEquals(l.requested_by, DONO);
  assertEquals(l.allow_fallback, false);
  const input = l.input as Record<string, any>;
  assertEquals(input.versao, 1);
  assertEquals(input.comprovante_id, UUID);
  assertEquals(input.modo, "completo");
  assertEquals(input.arquivo.caminho, `2026/12/${UUID}.jpg`);
  assertEquals(input.origem, { canal: "whatsapp", tipo_whatsapp: "image", recebido_em: "2026-12-17T13:00:00.000Z", forcado: true });
  // o gatilho dos comprovantes só olha 'comprovante_leitura': este job nunca vira CMP
  assertEquals((l.metadata as any).tipo, TIPO_DO_JOB);
  assert((TIPO_DO_JOB as string) !== "comprovante_leitura");
  assertEquals(l.deadline_at, new Date(AGORA + 45_000).toISOString());
});

Deno.test("leituraDoJob: concluído traz texto, fonte e páginas; falhou vira motivo; em curso = null", () => {
  assertEquals(leituraDoJob({ status: "processing" }), null);
  assertEquals(leituraDoJob(null), null);
  assertEquals(
    leituraDoJob({ status: "completed", response: { data: { texto: { fonte: "pdf_texto", conteudo: "Filtro R$ 120,00" }, arquivo: { paginas: 5 } } } }),
    { ok: true, fonte: "pdf_texto", texto: "Filtro R$ 120,00", paginas: 5 },
  );
  assertEquals(leituraDoJob({ status: "completed", response: { data: {} } }), { ok: false, motivo: "falha" });
  assertEquals(leituraDoJob({ status: "failed", error_code: "unsupported_input" }), { ok: false, motivo: "formato" });
  assertEquals(leituraDoJob({ status: "failed", error_code: "policy_denied" }), { ok: false, motivo: "recusado" });
  assertEquals(leituraDoJob({ status: "cancelled" }), { ok: false, motivo: "tempo_esgotado" });
  assertEquals(motivoDoErro("overloaded"), "leitor_fora");
  assertEquals(motivoDoErro("qualquer"), "falha");
});

Deno.test("leitorDisponivel: aviso recente e local-doc disponível; aviso velho ou indisponível = fora", async () => {
  assertEquals(await leitorDisponivel(bancoFalso({ ai_gateway_workers: [workerDoLeitor(AGORA)] }).admin, AGORA), true);
  assertEquals(await leitorDisponivel(bancoFalso({ ai_gateway_workers: [workerDoLeitor(AGORA - 60_000)] }).admin, AGORA), false);
  const ocupado = { ...workerDoLeitor(AGORA), estado: { providers: { "local-doc": { available: false } } } };
  assertEquals(await leitorDisponivel(bancoFalso({ ai_gateway_workers: [ocupado] }).admin, AGORA), false);
  assertEquals(await leitorDisponivel(bancoFalso({}).admin, AGORA), false);
});

function relogio() {
  let t = AGORA;
  return { agora: () => t, dormir: (ms: number) => { t += ms; return Promise.resolve(); } };
}

Deno.test("lerNoPc: sobe, pede, espera o PC, devolve o texto, apaga o arquivo e tira o texto e a URL do job", async () => {
  const b = bancoFalso({ ai_gateway_workers: [workerDoLeitor(AGORA)] });
  b.aoLerJob = (job) => {
    job.status = "completed";
    job.response = { format: "json", text: "nao_comprovante media 900ms", data: { texto: { fonte: "ocr", conteudo: "BOMBA DE PORAO 12V" }, arquivo: { paginas: 1 } } };
  };
  const r = await lerNoPc(b.admin, {
    bytes: JPEG, tipo: { mime: "image/jpeg", ext: "jpg" }, recebidoEm: new Date("2026-12-17T13:00:00Z"), tipoWhatsapp: "image",
    pedidoPor: DONO, mensagemId: "msg-1",
  }, { ...relogio(), uuid: () => UUID });
  assertEquals(r, { ok: true, fonte: "ocr", texto: "BOMBA DE PORAO 12V", paginas: 1 });
  assertEquals(b.storage.removidos, [`comprovantes/2026/12/${UUID}.jpg`]);
  assertEquals(b.storage.objetos.size, 0);
  const job = b.tabelas.ai_jobs[0];
  assertEquals(job.input.arquivo.url, "[apagada]");
  assertEquals(job.response.data.texto, undefined);
  assertEquals(job.metadata.whatsapp_message_id, "msg-1");
});

Deno.test("lerNoPc: leitor fora do ar = nada sobe nem entra na fila", async () => {
  const b = bancoFalso({ ai_gateway_workers: [] });
  const r = await lerNoPc(b.admin, {
    bytes: JPEG, tipo: { mime: "image/jpeg", ext: "jpg" }, recebidoEm: new Date(), tipoWhatsapp: "image", pedidoPor: DONO,
  }, relogio());
  assertEquals(r, { ok: false, motivo: "leitor_fora" });
  assertEquals(b.log, []);
});

Deno.test("lerNoPc: o PC não responde a tempo = tempo esgotado, pede o cancelamento e apaga o arquivo", async () => {
  const b = bancoFalso({ ai_gateway_workers: [workerDoLeitor(AGORA)] });
  const r = await lerNoPc(b.admin, {
    bytes: JPEG, tipo: { mime: "image/jpeg", ext: "jpg" }, recebidoEm: new Date("2026-12-17T13:00:00Z"), tipoWhatsapp: "image", pedidoPor: DONO,
  }, { ...relogio(), uuid: () => UUID, esperaMs: 15_000 });
  assertEquals(r, { ok: false, motivo: "tempo_esgotado" });
  assert(b.tabelas.ai_jobs[0].cancel_requested_at);
  assertEquals(b.storage.objetos.size, 0);
});

Deno.test("lerNoPc: job que falhou no PC (PDF com senha) volta como formato", async () => {
  const b = bancoFalso({ ai_gateway_workers: [workerDoLeitor(AGORA)] });
  b.aoLerJob = (job) => {
    job.status = "failed";
    job.error_code = "unsupported_input";
  };
  const r = await lerNoPc(b.admin, {
    bytes: JPEG, tipo: { mime: "application/pdf", ext: "pdf" }, recebidoEm: new Date("2026-12-17T13:00:00Z"), tipoWhatsapp: "document", pedidoPor: DONO,
  }, { ...relogio(), uuid: () => UUID });
  assertEquals(r, { ok: false, motivo: "formato" });
  assertEquals(b.storage.objetos.size, 0);
});

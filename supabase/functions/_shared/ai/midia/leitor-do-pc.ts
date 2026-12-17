// Pedir a leitura de um arquivo ao leitor de documentos do PC (HBR Doc Worker, provider local-doc) e esperar
// (item 7, 17/12/2026).
//
// ═══ O CONTRATO (hbr-ai-gateway/src/doc/contrato.ts e doc-router.ts, lidos em 17/12/2026) ═══
//
// O leitor só aceita o job do contrato v1, que nasceu para os comprovantes: source 'marineflow', provider 'local-doc',
// model 'leitor-v1', task_profile 'comprovante', response_format 'json', prompt 'ler_comprovante', requested_by na lista
// LOCAL_DOC_ALLOWED_REQUESTERS (o dono), e input.versao 1 com:
//   comprovante_id (uuid; o leitor NÃO consulta o banco, só valida o formato), modo ('completo' = OCR inteiro),
//   arquivo { url assinada do bucket 'comprovantes' do próprio projeto, caminho AAAA/MM/<uuid>.<ext>, mime_real, bytes
//   (até 15 MB), sha256 (conferido depois do download) }, origem { canal 'whatsapp', tipo_whatsapp image|document,
//   recebido_em ISO, forcado }.
// A saída (response.data, SaidaV1) traz texto { fonte: xml|pdf_texto|ocr|nenhum, caracteres, conteudo (até 30.000) } e
// arquivo.paginas (o total do PDF; o texto é das 3 primeiras). Leva de 7 a 14 s por foto (os 4 jobs de out-nov/2026).
//
// O job daqui usa metadata.tipo 'leitura_de_midia': o gatilho e o vigia dos comprovantes só olham 'comprovante_leitura'
// (20261011103000), então nada aqui vira CMP. O comprovante_id é um uuid novo, sem linha em comprovantes: é também o
// nome do objeto no bucket.
//
// ═══ O QUE ESTA PEÇA GARANTE ═══
//
//  · Leitor sem sinal (aviso do worker há mais de 45 s, ou local-doc indisponível): não põe nada na fila.
//  · O arquivo sobe no bucket só pelo tempo da leitura e é APAGADO no fim (deu certo, falhou ou esgotou o tempo).
//  · O texto lido sai da linha do job depois de lido (como faz comprovante_aplicar_leitura), e a URL assinada também:
//    o conteúdo do arquivo de um cliente não fica guardado em ai_jobs.
//  · Tempo esgotado: pede o cancelamento do job (ninguém mais vai ler a resposta).
//  · Nunca lança: devolve { ok: false, motivo }.
import { caminhoNoBucket } from "../../comprovantes/nucleo.ts";
import { sha256Hex, type TipoReal } from "../../comprovantes/midia.ts";
import type { MotivoDaFalha } from "./conteudo-do-arquivo.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export const BUCKET_DO_LEITOR = "comprovantes";
export const TIPO_DO_JOB = "leitura_de_midia";
const ESPERA_PADRAO_MS = 45_000;
const VALIDADE_DA_URL_S = 600;
/** Acima das leituras dos comprovantes (40) e da repescagem (10): alguém está esperando a resposta. */
const PRIORIDADE = 60;

export type ResultadoDoPc =
  | { ok: true; fonte: "pdf_texto" | "ocr" | "xml" | "nenhum"; texto: string; paginas: number }
  | { ok: false; motivo: MotivoDaFalha };

export interface ArquivoParaLer {
  bytes: Uint8Array;
  tipo: TipoReal;
  recebidoEm: Date;
  tipoWhatsapp: "image" | "document";
  /** app_users.id de quem pede (o dono: é quem está na LOCAL_DOC_ALLOWED_REQUESTERS do leitor). */
  pedidoPor: string;
  /** whatsapp_messages.id (só para achar o job depois; não vai ao leitor). */
  mensagemId?: string | null;
}

export interface DepsDoLeitor {
  agora?: () => number;
  dormir?: (ms: number) => Promise<void>;
  uuid?: () => string;
  esperaMs?: number;
  /** O leitor está de pé? (padrão: leitorDisponivel, pela linha do worker) */
  disponivel?: () => Promise<boolean>;
}

/** O leitor de documentos está de pé? Worker ligado, aviso nos últimos 45 s e local-doc disponível. Nunca lança. */
export async function leitorDisponivel(admin: Db, agora = Date.now()): Promise<boolean> {
  try {
    const { data, error } = await admin
      .from("ai_gateway_workers")
      .select("enabled, last_seen_at, estado, allowed_providers")
      .eq("enabled", true)
      .contains("allowed_providers", ["local-doc"]);
    if (error || !Array.isArray(data)) return false;
    return data.some((w: Record<string, any>) => {
      const visto = Date.parse(String(w?.last_seen_at ?? ""));
      return Number.isFinite(visto) && agora - visto <= 45_000 && w?.estado?.providers?.["local-doc"]?.available === true;
    });
  } catch {
    return false;
  }
}

/** A linha de ai_jobs (pura, para testar). */
export function linhaDoJobDeLeitura(p: {
  id: string;
  caminho: string;
  url: string;
  tipo: TipoReal;
  bytes: number;
  sha256: string;
  recebidoEm: Date;
  tipoWhatsapp: "image" | "document";
  pedidoPor: string;
  mensagemId?: string | null;
  agora: number;
  esperaMs: number;
}): Record<string, unknown> {
  return {
    source: "marineflow",
    requested_by: p.pedidoPor,
    provider: "local-doc",
    model: "leitor-v1",
    task_profile: "comprovante",
    response_format: "json",
    prompt: "ler_comprovante",
    priority: PRIORIDADE,
    timeout_seconds: 120,
    max_attempts: 1,
    allow_fallback: false,
    deadline_at: new Date(p.agora + p.esperaMs).toISOString(),
    input: {
      versao: 1,
      comprovante_id: p.id,
      modo: "completo",
      arquivo: {
        url: p.url,
        caminho: p.caminho,
        mime_declarado: null,
        mime_real: p.tipo.mime,
        bytes: p.bytes,
        sha256: p.sha256,
      },
      origem: {
        canal: "whatsapp",
        tipo_whatsapp: p.tipoWhatsapp,
        recebido_em: p.recebidoEm.toISOString(),
        forcado: true,
      },
    },
    metadata: { tipo: TIPO_DO_JOB, versao: 1, ...(p.mensagemId ? { whatsapp_message_id: p.mensagemId } : {}) },
  };
}

/** O motivo da falha pelo error_code do job (os códigos de hbr-ai-gateway/src/types/jobs.ts). */
export function motivoDoErro(codigo: string | null | undefined): MotivoDaFalha {
  switch (String(codigo ?? "")) {
    case "unsupported_input":
      return "formato";
    case "policy_denied":
    case "invalid_job":
      return "recusado";
    case "timeout":
    case "deadline_exceeded":
    case "cancelled":
      return "tempo_esgotado";
    case "overloaded":
    case "provider_unavailable":
    case "engine_error":
    case "worker_shutdown":
      return "leitor_fora";
    default:
      return "falha";
  }
}

/** O job lido (pura). null = ainda não acabou. */
export function leituraDoJob(job: { status?: string; error_code?: string | null; response?: unknown } | null): ResultadoDoPc | null {
  if (!job) return null;
  if (job.status === "failed" || job.status === "cancelled") return { ok: false, motivo: motivoDoErro(job.status === "cancelled" ? "cancelled" : job.error_code) };
  if (job.status !== "completed") return null;
  const data = (job.response as Record<string, any> | null)?.data;
  const t = data?.texto;
  if (!t || typeof t !== "object" || typeof t.conteudo !== "string") return { ok: false, motivo: "falha" };
  const fonte = ["pdf_texto", "ocr", "xml", "nenhum"].includes(t.fonte) ? t.fonte : "nenhum";
  const paginas = Number.isInteger(data?.arquivo?.paginas) ? Number(data.arquivo.paginas) : 1;
  return { ok: true, fonte, texto: t.conteudo, paginas };
}

/**
 * Sobe o arquivo, pede a leitura, espera e limpa. Nunca lança.
 */
export async function lerNoPc(admin: Db, a: ArquivoParaLer, deps: DepsDoLeitor = {}): Promise<ResultadoDoPc> {
  const agora = deps.agora ?? Date.now;
  const dormir = deps.dormir ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const espera = Math.max(10_000, deps.esperaMs ?? ESPERA_PADRAO_MS);
  const disponivel = deps.disponivel ?? (() => leitorDisponivel(admin, agora()));
  if (!a.pedidoPor) return { ok: false, motivo: "recusado" };
  if (!(await disponivel())) return { ok: false, motivo: "leitor_fora" };

  const id = (deps.uuid ?? (() => crypto.randomUUID()))().toLowerCase();
  const caminho = caminhoNoBucket(id, a.recebidoEm, a.tipo.ext);
  const bucket = admin.storage.from(BUCKET_DO_LEITOR);
  let subiu = false;
  let jobId: string | null = null;
  try {
    const subida = await bucket.upload(caminho, a.bytes, { contentType: a.tipo.mime, upsert: false });
    if (subida?.error) return { ok: false, motivo: "falha" };
    subiu = true;
    const assinada = await bucket.createSignedUrl(caminho, VALIDADE_DA_URL_S);
    const url = assinada?.data?.signedUrl;
    if (assinada?.error || typeof url !== "string") return { ok: false, motivo: "falha" };

    const linha = linhaDoJobDeLeitura({
      id, caminho, url, tipo: a.tipo, bytes: a.bytes.length, sha256: await sha256Hex(a.bytes), recebidoEm: a.recebidoEm,
      tipoWhatsapp: a.tipoWhatsapp, pedidoPor: a.pedidoPor, mensagemId: a.mensagemId ?? null, agora: agora(), esperaMs: espera,
    });
    const { data, error } = await admin.from("ai_jobs").insert(linha).select("id").single();
    if (error || !data?.id) return { ok: false, motivo: "falha" };
    jobId = String(data.id);

    const fim = agora() + espera;
    while (agora() < fim) {
      await dormir(1500);
      let job = null;
      try {
        const r = await admin.from("ai_jobs").select("status, error_code, response").eq("id", jobId).maybeSingle();
        job = r?.data ?? null;
      } catch {
        job = null;
      }
      const lido = leituraDoJob(job);
      if (lido) return lido;
    }
    try {
      await admin.from("ai_jobs").update({ cancel_requested_at: new Date(agora()).toISOString() }).eq("id", jobId).in("status", ["pending", "processing"]);
    } catch { /* o prazo do job vence sozinho */ }
    return { ok: false, motivo: "tempo_esgotado" };
  } catch {
    return { ok: false, motivo: "falha" };
  } finally {
    if (subiu) {
      try {
        await bucket.remove([caminho]);
      } catch { /* objeto órfão: sem varredura no bucket; registrado no relatório do item 7 */ }
    }
    if (jobId) await limparJob(admin, jobId);
  }
}

/** Tira da linha do job o texto lido e a URL assinada (o resto fica para diagnóstico). Nunca lança. */
export async function limparJob(admin: Db, jobId: string): Promise<void> {
  try {
    const { data } = await admin.from("ai_jobs").select("input, response").eq("id", jobId).maybeSingle();
    if (!data) return;
    const input = data.input && typeof data.input === "object" ? { ...data.input } : data.input;
    if (input?.arquivo && typeof input.arquivo === "object") input.arquivo = { ...input.arquivo, url: "[apagada]" };
    const response = data.response && typeof data.response === "object" ? { ...data.response } : data.response;
    if (response?.data && typeof response.data === "object") {
      const { texto: _texto, ...resto } = response.data as Record<string, unknown>;
      response.data = resto;
    }
    await admin.from("ai_jobs").update({ input, response }).eq("id", jobId);
  } catch { /* fica como está; o job é de leitura_de_midia e ninguém o reaproveita */ }
}

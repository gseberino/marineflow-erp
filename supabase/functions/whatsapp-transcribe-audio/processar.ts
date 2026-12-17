// A transcrição de UMA mensagem de áudio, separada do Deno.serve para ter teste (item 7, 17/12/2026).
// Busca na Evolution (buscar-audio.ts) → Groq com nova tentativa (transcrever.ts) → grava "🎤 …" uma vez só.
// Falhou: marca raw_payload.mf_transcricao para a repescagem, com teto (transcrever.ts explica).
import { buscarAudioComRetentativa, type PedirMidia, type ResultadoDaBusca } from "./buscar-audio.ts";
import { type PedirGroq, type ResultadoDaGroq, transcreverComRetentativa } from "./transcrever.ts";
import {
  CHAVE_DA_MARCA,
  marcaDepoisDaFalha,
  marcaDoPayload,
  marcaOcupada,
  payloadComMarca,
  podeTentar,
} from "../_shared/whatsapp/marca-da-transcricao.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export type Resposta = Record<string, unknown>;

export interface DepsDaTranscricao {
  /** A busca do áudio (padrão: buscarAudioComRetentativa com o pedido à Evolution). */
  buscar: (key: unknown) => Promise<ResultadoDaBusca>;
  /** Um pedido à Groq com o áudio já baixado (multipart). */
  pedirGroq: (audio: { base64: string; mimetype: string }) => PedirGroq;
  agora?: () => number;
  dormir?: (ms: number) => Promise<void>;
  /** O áudio enviado pela HBR pode ser transcrito? (app_settings.wa_transcrever_audio_enviado) */
  transcreverEnviado?: () => Promise<boolean>;
}

/** Evolution só com 4xx (fora 408/429): a mídia não existe mais — tentar de novo amanhã não traz de volta. */
export function buscaSemVolta(motivos: string[]): boolean {
  return motivos.length > 0 && motivos.every((m) => /^http_4\d\d$/.test(m) && m !== "http_408" && m !== "http_429");
}

async function gravarMarca(admin: Db, id: string, raw: unknown, marca: ReturnType<typeof marcaDoPayload>): Promise<unknown> {
  const novo = payloadComMarca(raw, marca);
  try {
    await admin.from("whatsapp_messages").update({ raw_payload: novo }).eq("id", id);
  } catch { /* sem a marca, a repescagem tenta como antes (sem teto para este áudio) */ }
  return novo;
}

export async function transcreverMensagem(
  admin: Db,
  pedido: { message_id?: unknown; force?: unknown },
  deps: DepsDaTranscricao,
): Promise<Resposta> {
  const agora = deps.agora ?? Date.now;
  const messageId = typeof pedido?.message_id === "string" ? pedido.message_id : "";
  if (!messageId) return { error: "message_id obrigatório", status: 400 };

  const { data: msg } = await admin.from("whatsapp_messages").select("id, body, message_type, raw_payload").eq("id", messageId).maybeSingle();
  if (!msg) return { error: "mensagem não encontrada", status: 404 };
  if (msg.message_type !== "audio") return { ok: true, skipped: "não é áudio" };
  if (msg.body && msg.body !== "[audio]") return { ok: true, skipped: "já processado" };

  const key = (msg.raw_payload as any)?.data?.key;
  if (!key?.id) return { ok: false, error: "sem key no payload" };

  if (key?.fromMe === true && deps.transcreverEnviado && !(await deps.transcreverEnviado())) {
    return { ok: true, skipped: "transcrição de áudio enviado desligada em app_settings" };
  }

  const marca = marcaDoPayload(msg.raw_payload);
  const pode = podeTentar(marca, agora(), pedido?.force === true);
  if (!pode.ok) {
    return pode.motivo === "desistiu"
      ? { ok: false, skipped: "desistiu", error: `transcrição abandonada depois de ${marca.tentativas} tentativa(s): ${marca.motivo ?? "sem motivo"}` }
      : { ok: false, skipped: "em_andamento", error: "outra chamada está transcrevendo este áudio" };
  }
  // segura o áudio enquanto esta chamada trabalha (outra chamada no meio do caminho pula)
  const raw = await gravarMarca(admin, messageId, msg.raw_payload, marcaOcupada(marca, agora()));

  const falhar = async (motivo: string, permanente: boolean, extra: Resposta) => {
    const depois = marcaDepoisDaFalha(marca, motivo, agora(), permanente);
    await gravarMarca(admin, messageId, raw, depois);
    return { ok: false, ...extra, tentativas_do_audio: depois.tentativas, desistiu: depois.desistiu };
  };

  // 1) Base64 do Evolution (com novas tentativas desde 01/12/2026)
  let midia: ResultadoDaBusca;
  try {
    midia = await deps.buscar(key);
  } catch {
    midia = { ok: false, tentativas: 0, motivos: ["erro"] };
  }
  if (!midia.ok) {
    return await falhar(`evolution:${midia.motivos.join(",")}`.slice(0, 80), buscaSemVolta(midia.motivos), {
      error: "falha ao obter áudio do Evolution", tentativas: midia.tentativas, motivos: midia.motivos,
    });
  }

  // 2) Groq Whisper, com nova tentativa dentro da chamada
  let groq: ResultadoDaGroq;
  try {
    groq = await transcreverComRetentativa(deps.pedirGroq({ base64: midia.base64, mimetype: midia.mimetype }), {
      dormir: deps.dormir, agora,
    });
  } catch {
    groq = { ok: false, tentativas: 0, motivos: ["erro"], permanente: false };
  }
  if (!groq.ok) {
    return await falhar(groq.motivos.join(",").slice(0, 80), groq.permanente, {
      error: "falha na transcrição (Groq)", tentativas_groq: groq.tentativas, motivos: groq.motivos,
    });
  }

  // 3) Grava UMA vez: só se o corpo ainda é o marcador que estava (a primeira chamada que terminar ganha)
  const texto = `🎤 ${groq.texto}`.slice(0, 4000);
  const semMarca = { ...(raw as Record<string, unknown>) };
  delete semMarca[CHAVE_DA_MARCA];
  let q = admin.from("whatsapp_messages").update({ body: texto, raw_payload: semMarca }).eq("id", messageId);
  q = typeof msg.body === "string" ? q.eq("body", msg.body) : q.is("body", null);
  const { data: gravada } = await q.select("id");
  if (Array.isArray(gravada) && gravada.length === 0) return { ok: true, skipped: "já processado", text: groq.texto };
  return { ok: true, text: groq.texto, tentativas_groq: groq.tentativas };
}

/** As dependências de verdade (Evolution e Groq pela rede). */
export function depsDeVerdade(admin: Db, groqKey: string): DepsDaTranscricao {
  const evoUrl = (Deno.env.get("EVOLUTION_API_URL") || "").replace(/\/$/, "");
  const evoKey = Deno.env.get("EVOLUTION_API_KEY") || "";
  const evoInstance = Deno.env.get("EVOLUTION_INSTANCE") || "hbr-local";
  return {
    buscar: (key) => {
      const pedir: PedirMidia = async (signal) => {
        const res = await fetch(`${evoUrl}/chat/getBase64FromMediaMessage/${evoInstance}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: evoKey },
          body: JSON.stringify({ message: { key } }),
          signal,
        });
        return { status: res.status, corpo: await res.json().catch(() => ({})) };
      };
      return buscarAudioComRetentativa(pedir);
    },
    pedirGroq: ({ base64, mimetype }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      return async (signal) => {
        // o FormData é refeito a cada tentativa (o corpo de um fetch não se reaproveita)
        const form = new FormData();
        form.append("file", new Blob([bytes], { type: mimetype }), "audio.ogg");
        form.append("model", "whisper-large-v3-turbo");
        form.append("language", "pt");
        form.append("response_format", "json");
        const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
          method: "POST",
          headers: { Authorization: `Bearer ${groqKey}` },
          body: form,
          signal,
        });
        return { status: res.status, corpo: await res.json().catch(() => ({})) };
      };
    },
    transcreverEnviado: async () => {
      const { data: cfg } = await admin.from("app_settings").select("value").eq("key", "wa_transcrever_audio_enviado").maybeSingle();
      return String((cfg as any)?.value ?? "").toLowerCase() !== "false";
    },
  };
}

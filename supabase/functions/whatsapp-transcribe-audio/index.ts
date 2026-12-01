// Edge Function: whatsapp-transcribe-audio
// Transcreve uma nota de voz (áudio) recebida: busca o base64 no Evolution
// (getBase64FromMediaMessage) e envia ao Groq Whisper. Chamada fire-and-forget pelo
// whatsapp-webhook para áudios inbound. Grava a transcrição no corpo da mensagem ("🎤 …").
// Requer o secret GROQ_API_KEY. Degrada com graça: se algo falhar, a mensagem segue "[audio]"
// e o identify+forward continua valendo (nada quebra).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { chamadaInterna } from "../_shared/porta.ts";
import { buscarAudioComRetentativa } from "./buscar-audio.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGEM_PADRAO,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function jr(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

servirComCors(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  // Só o servidor chama (whatsapp-webhook e a repescagem de áudios, com a chave de serviço): de fora,
  // qualquer um gastava a transcrição paga e reescrevia a mensagem (03/10/2026).
  if (!chamadaInterna(req)) return jr({ error: "unauthorized" }, 401);
  try {
    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
    // Sem chave ainda: não é erro fatal (o recurso simplesmente não está ligado).
    if (!GROQ_API_KEY) return jr({ ok: false, disabled: "GROQ_API_KEY não configurada" });

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { message_id } = await req.json().catch(() => ({}));
    if (!message_id) return jr({ error: "message_id obrigatório" }, 400);

    const { data: msg } = await admin
      .from("whatsapp_messages")
      .select("id, body, message_type, raw_payload")
      .eq("id", message_id)
      .maybeSingle();
    if (!msg) return jr({ error: "mensagem não encontrada" }, 404);
    if (msg.message_type !== "audio") return jr({ ok: true, skipped: "não é áudio" });
    if (msg.body && msg.body !== "[audio]") return jr({ ok: true, skipped: "já processado" });

    const key = (msg.raw_payload as any)?.data?.key;
    if (!key?.id) return jr({ ok: false, error: "sem key no payload" });

    // Áudio que a HBR ENVIOU: transcrever é o padrão (sem isso o histórico só tem a metade
    // do cliente — e o combinado costuma estar na nossa resposta). O interruptor existe para
    // o dono poder desligar essa metade sem desligar a outra; mora aqui, e não no webhook,
    // para não acrescentar consulta ao caminho crítico de toda mensagem que chega.
    if (key?.fromMe === true) {
      const { data: cfg } = await admin
        .from("app_settings").select("value").eq("key", "wa_transcrever_audio_enviado").maybeSingle();
      if (String((cfg as any)?.value ?? "").toLowerCase() === "false") {
        return jr({ ok: true, skipped: "transcrição de áudio enviado desligada em app_settings" });
      }
    }

    // 1) Base64 do Evolution (o webhook não traz o binário; o Evolution decifra a mídia). Com novas tentativas
    // (01/12/2026): o 502 passageiro do túnel deixava o áudio mudo na primeira e única tentativa (buscar-audio.ts).
    const evoUrl = (Deno.env.get("EVOLUTION_API_URL") || "").replace(/\/$/, "");
    const evoKey = Deno.env.get("EVOLUTION_API_KEY") || "";
    const evoInstance = Deno.env.get("EVOLUTION_INSTANCE") || "hbr-local";
    const midia = await buscarAudioComRetentativa(async (signal) => {
      const res = await fetch(`${evoUrl}/chat/getBase64FromMediaMessage/${evoInstance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: evoKey },
        body: JSON.stringify({ message: { key } }),
        signal,
      });
      return { status: res.status, corpo: await res.json().catch(() => ({})) };
    });
    if (!midia.ok) {
      return jr({ ok: false, error: "falha ao obter áudio do Evolution", tentativas: midia.tentativas, motivos: midia.motivos });
    }
    const { base64, mimetype } = midia;

    // 2) Groq Whisper (whisper-large-v3-turbo: rápido, barato, ótimo em pt).
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: mimetype }), "audio.ogg");
    form.append("model", "whisper-large-v3-turbo");
    form.append("language", "pt");
    form.append("response_format", "json");
    const groqRes = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
      body: form,
    });
    const groqBody = await groqRes.json().catch(() => ({}));
    const text = String((groqBody as any)?.text || "").trim();
    if (!groqRes.ok || !text) {
      return jr({ ok: false, error: "falha na transcrição (Groq)", detail: JSON.stringify(groqBody).slice(0, 200) });
    }

    // 3) Grava a transcrição no corpo da mensagem (marcador 🎤 mantém o "veio de áudio").
    await admin.from("whatsapp_messages").update({ body: `🎤 ${text}`.slice(0, 4000) }).eq("id", message_id);
    return jr({ ok: true, text });
  } catch (err) {
    return jr({ ok: false, error: err instanceof Error ? err.message : "erro" });
  }
});

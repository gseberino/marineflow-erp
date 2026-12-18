// Edge Function: whatsapp-transcribe-audio
// Transcreve uma nota de voz (áudio) recebida: busca o base64 no Evolution
// (getBase64FromMediaMessage) e envia ao Groq Whisper. Chamada fire-and-forget pelo
// whatsapp-webhook para áudios inbound. Grava a transcrição no corpo da mensagem ("🎤 …").
// Requer o secret GROQ_API_KEY. Degrada com graça: se algo falhar, a mensagem segue "[audio]"
// e o identify+forward continua valendo (nada quebra).
//
// 17/12/2026 (item 7): a Groq também ganhou nova tentativa dentro da chamada, e o áudio que falha fica marcado para
// a repescagem, com teto (transcrever.ts). A lógica mora em processar.ts (com teste). `force: true` tenta de novo um
// áudio que a marca já abandonou.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { chamadaInterna } from "../_shared/porta.ts";
import { depsDeVerdade, transcreverMensagem } from "./processar.ts";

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
    const pedido = await req.json().catch(() => ({}));
    const { status, ...corpo } = await transcreverMensagem(admin, pedido, depsDeVerdade(admin, GROQ_API_KEY));
    return jr(corpo, typeof status === "number" ? status : 200);
  } catch (err) {
    return jr({ ok: false, error: err instanceof Error ? err.message : "erro" });
  }
});

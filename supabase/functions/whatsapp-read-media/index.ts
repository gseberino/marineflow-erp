// Edge Function: whatsapp-read-media
// Lê um DOCUMENTO (PDF) ou IMAGEM recebido no WhatsApp e transforma em TEXTO.
//
// Desde 17/12/2026 (item 7) a leitura é do leitor de documentos do PC (texto do PDF, OCR da foto), pela fila ai_jobs,
// atrás de app_settings.midia_ao_modelo — a OpenRouter, que lia antes, saiu com a decisão "toda IA pelo Claude do PC".
// A lógica mora em ler.ts (com teste). O texto volta rotulado como texto de fora: informação, nunca ordem.
//
// Uso principal: resposta de COTAÇÃO que o fornecedor mandou como PDF ou foto do orçamento (read_supplier_media), e a
// foto/o PDF de qualquer contato que o assistente encontrou na conversa (get_whatsapp_conversation).
//
// Degrada com graça: leitura desligada, mídia que não vem ou leitor do PC fora = { ok: false, … } e o agente pede o
// valor por texto. NUNCA lança erro fatal para quem chamou.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { chamadaInterna } from "../_shared/porta.ts";
import { lerMidiaPedida } from "./ler.ts";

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
  // Só o servidor chama (a ferramenta read_supplier_media do assistente, com a chave de serviço): de fora,
  // qualquer um com a chave pública do site gastava a leitura (03/10/2026).
  if (!chamadaInterna(req)) return jr({ error: "unauthorized" }, 401);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const pedido = await req.json().catch(() => ({}));
    const r = await lerMidiaPedida(admin, pedido);
    return jr(r.corpo, r.status);
  } catch (err) {
    return jr({ ok: false, error: err instanceof Error ? err.message : "erro" });
  }
});

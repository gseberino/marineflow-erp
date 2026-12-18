// Resumo diário do grupo da oficina (FASE 1, só ouvir — 18/12/2026; migration 20270318400000).
//
// Cron a cada 10 min das 18h às 20h59 de Brasília, com x-cron-secret. Ver rodada.ts. Desliga com
// app_settings.whatsapp_grupo_resumo = 'desligado'; em 'sombra' (o padrão) faz e guarda sem mandar; 'ligado' manda no
// privado do dono. No grupo esta função não manda nada, nunca.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { verificarCronSecret } from "../_shared/cron-auth.ts";
import { rodada } from "./rodada.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGEM_PADRAO,
  "Access-Control-Allow-Headers": "content-type, x-cron-secret",
};
const jr = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

servirComCors(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const negado = verificarCronSecret(req, corsHeaders, "whatsapp-grupo-resumo");
  if (negado) return negado;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const r = await rodada(admin);
  if (r.erros.length) console.error("whatsapp-grupo-resumo:", r.erros.join(" | "));
  return jr(r, r.ok ? 200 : 500);
});

// Cotação sozinha (17/12/2026; migration 20270317100000).
//
// Cron a cada 5 min (07h–20h59 de Brasília), com x-cron-secret. Cada rodada: aplica as leituras que o Claude do PC já
// devolveu (preço e prazo em quote_responses, como proposta), pede leitura das respostas novas de fornecedor e avisa o
// dono das cotações prontas para fechar. Ao fornecedor esta função não manda nada (a confirmação sai no webhook; a
// cobrança, no vigia_cotacoes). Desliga com app_settings.cotacao_sozinha = 'desligado'.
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
  const negado = verificarCronSecret(req, corsHeaders, "cotacao-sozinha");
  if (negado) return negado;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const r = await rodada(admin);
  if (r.erros.length) console.error("cotacao-sozinha:", r.erros.join(" | "));
  return jr(r, r.ok ? 200 : 500);
});

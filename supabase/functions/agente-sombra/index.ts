// Agente do WhatsApp HBR em sombra, etapa 1 (15/12/2026; migration 20270315100000).
//
// Cron a cada 5 min (07h–21h59 de Brasília), com x-cron-secret. Cada rodada: aplica as respostas que o Claude do PC já
// deu (rascunho pronto ou falha) e pede rascunho das conversas que esperam resposta há 3 min ou mais. Nada é enviado a
// cliente nem a fornecedor: o dono lê e avalia pelo assistente (listar_rascunhos_do_agente, avaliar_rascunho_do_agente).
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
  const negado = verificarCronSecret(req, corsHeaders, "agente-sombra");
  if (negado) return negado;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const r = await rodada(admin);
  if (r.erros.length) console.error("agente-sombra:", r.erros.join(" | "));
  return jr(r, r.ok ? 200 : 500);
});

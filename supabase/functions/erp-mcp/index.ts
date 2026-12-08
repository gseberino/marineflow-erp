// Edge Function: erp-mcp — as ferramentas do assistente do MarineFlow como servidor MCP (03/10/2026).
//
// Quem chama: o Claude Code no HBR AI Gateway (PC do dono), durante um job 'agente_whatsapp' da
// fila ai_jobs. Cada tools/call roda AQUI, pela mesma executarChamadaDeTool do loop do OpenRouter:
// mesmo perfil, mesma rede de segurança, mesmo risco/autonomia, pendência com PIN e auditoria.
//
// Autenticação (verify_jwt=false — o chamador não é um usuário do app):
//   x-erp-job: <id do job>   +   Authorization: Bearer <token de uso único do turno>
// O banco guarda só o sha256 do token (ai_jobs.metadata.mcp_token_sha256); vale só enquanto o job
// está 'processing' e por no máximo 20 min. O contexto (usuário, cargo, sessão, ferramentas) vem
// do JOB — nunca do corpo da requisição.
//
// Modo CONECTOR (04/12/2026): com o cabeçalho x-erp-conector, a requisição é do conector da HBR no Claude do dono
// e vai para conector.ts (credencial própria, confirmação por frase escrita). Ver lá.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { clienteServicoComAtor } from "../_shared/historico-ator.ts";
import { executarChamadaDeTool, interrupcaoDaTool } from "../_shared/ai/agent.ts";
import { osDoTurno } from "../_shared/agenda/carona.ts";
import type { Role } from "../_shared/ai/tools/index.ts";
import { casoAmarradoDaSessao } from "../_shared/ai/tools/registry.ts";
import { leuTextoDeForaNoJob } from "../_shared/ai/texto-de-fora.ts";
// Confirmação pela origem (decisão do dono, 08/12/2026): o pedido do dono executa direto; chave para religar o PIN em
// app_settings.ai_confirmacao_pela_origem (confirmacao-pela-origem.ts).
import { descricaoParaOModelo, pedidoDoDonoNoJob } from "../_shared/ai/confirmacao-pela-origem.ts";
import { ferramentasDoJob } from "../_shared/ai/max/ferramentas-do-job.ts";
import { responderMcp, type ServidorDoTurno } from "../_shared/ai/max/mcp.ts";
import { assinanteDoMax, sha256Hex, TIPOS_DO_AGENTE } from "../_shared/ai/max/claude-max.ts";
import { timingSafeEqual } from "../_shared/cron-auth.ts";
import { servirComCors } from "../_shared/cors.ts";
import { handlerDoConector } from "./conector.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const VALIDADE_MS = 20 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

const naoAutorizado = () => json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Não autorizado" } }, 401);

export async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  // Conector da HBR no Claude (04/12/2026): outra porta, outra credencial (conector.ts). Sem o cabeçalho, nada muda.
  if (req.headers.has("x-erp-conector")) return await handlerDoConector(req);

  const jobId = req.headers.get("x-erp-job") ?? "";
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!UUID.test(jobId) || token.length < 32) return naoAutorizado();

  const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: job } = await admin
    .from("ai_jobs")
    .select("id, status, started_at, requested_by, input, metadata")
    .eq("id", jobId)
    .maybeSingle();
  const meta = (job?.metadata ?? {}) as Record<string, any>;
  if (
    !job || job.status !== "processing" || !TIPOS_DO_AGENTE.has(meta.tipo) || typeof meta.mcp_token_sha256 !== "string" ||
    !job.started_at || Date.now() - Date.parse(job.started_at) > VALIDADE_MS ||
    !timingSafeEqual(await sha256Hex(token), meta.mcp_token_sha256)
  ) {
    return naoAutorizado();
  }

  const { data: usuario } = await admin
    .from("app_users")
    .select("id, role, active, ai_whatsapp_enabled")
    .eq("id", job.requested_by)
    .maybeSingle();
  const input = (job.input ?? {}) as Record<string, any>;
  const canal: "panel" | "whatsapp" = input.canal === "panel" ? "panel" : "whatsapp";
  // WhatsApp exige o canal habilitado para o usuário; o painel só exige o usuário ativo.
  if (!usuario?.active || (canal === "whatsapp" && !usuario.ai_whatsapp_enabled)) return naoAutorizado();

  const { data: linhas, error: erroDasSettings } = await admin.from("app_settings").select("key, value");
  const settings: Record<string, string> = {};
  (linhas ?? []).forEach((r: any) => {
    if (r.key) settings[r.key] = String(r.value ?? "");
  });

  // S5 (pacote 1, 24/11/2026): estas ferramentas só rodam para a assinatura Claude, que é de uma pessoa. Quem pediu o job
  // tem de estar em app_settings.ai_max_assinantes (pessoa, não cargo); sem a chave, vale a regra antiga (cargo admin).
  // É a mesma conferência do ai-agent ao enfileirar, repetida aqui porque o job pode ter nascido de outro lugar e a
  // lista pode ter mudado no meio do turno. Fica depois da leitura das settings, que é de onde a lista sai.
  // Leitura que falhou não é "chave ausente": sem a lista não há como saber quem é o assinante, e valer o cargo aqui
  // seria abrir a porta calado. Recusa, e o turno falha como qualquer outro em que o banco não respondeu.
  if (erroDasSettings) {
    console.error(`[erp-mcp] não consegui ler app_settings no job ${jobId}; sem a lista de assinantes, recusando:`, erroDasSettings.message);
    return naoAutorizado();
  }
  if (!assinanteDoMax(settings, usuario.id, String(usuario.role ?? ""))) return naoAutorizado();

  const cargo = (usuario.role as Role) || ("unknown" as Role);
  const { toolsByName, alcancaveisPelaRede } = ferramentasDoJob(cargo, input.ferramentas?.visiveis, input.ferramentas?.rede, canal);
  const sessionId = String(input.sessao ?? meta.session_id ?? "");
  // Mesmo contexto do canal WhatsApp em ai-agent: sem JWT de usuário, client service-role (nos dois
  // canais só o assinante chega aqui pelo Max — ver assinanteDoMax, acima, e provedorDoTurno).
  // Retorno F2 (P9): a marca de quem leu um caso do cartão vale para o turno do Max também.
  const { data: sessao } = sessionId
    ? await admin.from("ai_operator_sessions").select("metadata, client_id, vessel_id").eq("id", sessionId).maybeSingle()
    : { data: null };
  // O client das ferramentas leva quem pediu ao histórico de documentos (service-role não tem auth.uid()).
  const adminDoTurno = clienteServicoComAtor(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, usuario.id, "assistente_max");
  // Confirmação pela origem (08/12/2026): o job é do dono (o mesmo id e, no WhatsApp, o mesmo telefone do job)? Só com a
  // chave ligada; o pedido do vigia (🤖) é automação. Nunca do corpo da requisição.
  const pedidoDoDono = await pedidoDoDonoNoJob(admin, settings, { userId: usuario.id, canal, telefone: meta.phone, texto: input.texto });
  const toolCtx = { sb: adminDoTurno, admin: adminDoTurno, userId: usuario.id, userRole: cargo, jwt: "", appOrigin: settings.app_public_url || "", settings, canal,
    sessaoId: sessionId || undefined,
    sessaoAmarrada: (sessao?.metadata as Record<string, unknown> | null)?.retorno_amarrada === true,
    casoAmarrado: casoAmarradoDaSessao(sessao),
    // Confirmação pela origem (08/12/2026): só com a chave ligada e o job do dono.
    ...(pedidoDoDono ? { pedidoDoDono } : {}),
    // S6 (pacote 1, 24/11/2026): o turno já leu texto de fora? Aqui pela linha do job lida no começo desta requisição;
    // `chamar` refaz a conta com a linha relida na hora, logo antes de cada ferramenta.
    leuTextoDeFora: leuTextoDeForaNoJob(job, false, input.texto) };

  // O turno é o job (aprovação em lote, 29/10/2026): cada linha de auditoria leva o id dele, e a entrega confere por ali o
  // que o turno gravou e o que falhou.
  const turno = { id: jobId, inicio: String(job.started_at) };
  // Na ferramenta_extra, o nome que conta é o da ferramenta que ela chamou; só pedir o esquema (descrever) não roda nada.
  const nomeReal = (nome: string, argumentos: unknown) => {
    const a = argumentos as Record<string, unknown> | null | undefined;
    if (nome !== "ferramenta_extra" || typeof a?.nome !== "string" || !a.nome) return nome;
    return a.descrever === true ? `ferramenta_extra:descrever:${a.nome}` : `ferramenta_extra:${a.nome}`;
  };

  const servidor: ServidorDoTurno = {
    // Confirmação pela origem (seguimento de 081e31dd): com a chave ligada, as descrições não falam de PIN.
    listar: () => Object.values(toolsByName).map((t) => ({
      name: t.name, description: descricaoParaOModelo(t.description, settings), input_schema: t.input_schema,
    })),
    async chamar(nome, argumentos) {
      // Pendência ou opções já encerraram o turno: nada mais roda (o usuário ainda vai decidir).
      const { data: atual, error: erroDoJob } = await admin.from("ai_jobs").select("metadata").eq("id", jobId).maybeSingle();
      if ((atual?.metadata as Record<string, any> | null)?.interrupcao) {
        // Registro da recusa (29/10/2026): mede o que o modelo tenta chamar depois da pendência antes de a Fase 2 deixar o
        // turno seguir. Best-effort: a auditoria nunca derruba a ferramenta.
        try {
          await admin.from("ai_operator_audit").insert({
            session_id: sessionId || null,
            actor_user_id: usuario.id,
            actor_kind: "ai_model",
            event_type: `recusa_apos_interrupcao:${nomeReal(nome, argumentos)}`,
            event_category: "data",
            payload: { channel: canal, turno: jobId, args: argumentos ?? {} },
          });
        } catch (_e) {
          // sem registro desta recusa
        }
        return { resultado: { error: "Turno encerrado: aguardando a decisão do usuário. Não chame mais ferramentas." } };
      }
      // S6 (pacote 1, 24/11/2026): depois de o turno ler texto de fora (conversa, e-mail, mensagem de fornecedor), escrita
      // em cadastro, contato e preço pede o "sim" e escrita na memória pede PIN. Aqui cada chamada tem contexto novo, então
      // a marca sai da lista de ferramentas já usadas no job (metadata.ferramentas_usadas, que a RPC abaixo grava DEPOIS de
      // a ferramenta rodar) e do texto do pedido (o do vigia começa com 🤖). Linha do job que não deu para ler, ou lista
      // perto do limite em que para de crescer, vale como "leu" (texto-de-fora.ts). A marca nunca vem do corpo da requisição.
      toolCtx.leuTextoDeFora = leuTextoDeForaNoJob(atual, !!erroDoJob, input.texto);
      const tc = { name: nome, input: argumentos ?? {} };
      const r = await executarChamadaDeTool(tc, { toolsByName, alcancaveisPelaRede, toolCtx, sessionId, channel: canal, turno });
      // Sem desambiguação forçada aqui (trabalhoComposto=true): o MCP recebe uma chamada por vez e
      // não sabe se o modelo disparou várias; pendência e present_options continuam encerrando.
      const interrupcao = interrupcaoDaTool(tc, r, true);
      // Registro atômico no job (duas chamadas em paralelo não apagam a interrupção uma da outra). O erro da RPC agora é
      // conferido (29/10/2026): sem o registro, a entrega não acha o cartão e o job pode ser refeito pela reserva.
      const { data: registrado, error: erroDoRegistro } = await admin.rpc("ai_job_registrar_ferramenta", {
        p_job_id: jobId, p_nome: nomeReal(nome, argumentos), p_interrupcao: interrupcao,
      });
      // A RPC devolve se o job FICOU com interrupção (false é o normal de uma chamada sem ela): só com interrupção o false
      // quer dizer que o job já não estava em 'processing' e o cartão não foi registrado.
      if (erroDoRegistro) console.error(`[erp-mcp] não registrei ${nome} no job ${jobId}:`, erroDoRegistro.message);
      else if (interrupcao && registrado === false) {
        console.warn(`[erp-mcp] ${nome} interrompeu o turno com o job ${jobId} fora de 'processing' (interrupção não registrada)`);
      }
      // (Fase 3, P6) as OS que a ferramenta citou, para a carona da agenda na entrega do turno (ai-agent). Diagnóstico de
      // enriquecimento: nunca derruba a ferramenta (a migration 20261026100500 ainda não aplicada = sem carona).
      const os = osDoTurno([{ name: nome, args: argumentos ?? {}, result: r.toolResult }]);
      if (os.length) {
        try {
          await admin.rpc("ai_job_registrar_os", { p_job_id: jobId, p_os: os });
        } catch (_e) {
          // sem carona neste turno
        }
      }
      return { resultado: r.toolResult, interrompe: !!interrupcao };
    },
  };

  const corpo = await req.json().catch(() => null);
  const resposta = await responderMcp(corpo, servidor);
  return resposta ? json(resposta) : new Response(null, { status: 202 });
}

servirComCors(handler);

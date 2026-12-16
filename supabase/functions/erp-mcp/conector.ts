// erp-mcp, MODO CONECTOR (04/12/2026): o conector da HBR no Claude (claude.ai / app do Claude) do dono.
//
// Quem chama: o servidor do conector no PC do dono (D:\IA-HBR\conector-hbr), DEPOIS de o Claude passar pela senha do
// conector (OAuth). Ele repassa o JSON-RPC com:
//   x-erp-conector: claude   +   Authorization: Bearer <segredo do conector>
// Aqui só existe o sha256 do segredo (secret ERP_CONECTOR_TOKEN_SHA256) e o id do dono (secret ERP_CONECTOR_USUARIO).
// Sem os dois secrets, o modo não existe (401). Desligar sem publicar nada: app_settings.erp_conector = 'desligado'.
// A pessoa é SEMPRE a do secret — nunca a do corpo — e tem de estar ativa e na lista de assinantes do Max.
// As regras de confirmação estão em _shared/ai/conector: risco alto vai ao WhatsApp da HBR (sim + PIN, lá); o resto com a
// frase escrita "confirmo explicitamente", aqui; só pendência nascida aqui.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { clienteServicoComAtor } from "../_shared/historico-ator.ts";
import { executarChamadaDeTool } from "../_shared/ai/agent.ts";
import { allTools, type Role, type ToolDef } from "../_shared/ai/tools/index.ts";
import { casoAmarradoDaSessao, ferramentaLigada } from "../_shared/ai/tools/registry.ts";
import { LEITURAS_DE_TEXTO_DE_FORA } from "../_shared/ai/texto-de-fora.ts";
import { ferramentasDoJob } from "../_shared/ai/max/ferramentas-do-job.ts";
import { responderMcp, type ServidorDoTurno } from "../_shared/ai/max/mcp.ts";
import { assinanteDoMax, sha256Hex } from "../_shared/ai/max/claude-max.ts";
import { timingSafeEqual } from "../_shared/cron-auth.ts";
import {
  CANAL_DO_CONECTOR, cartaoParaOClaude, CHAVE_TEXTO_DE_FORA_DO_CONECTOR, confirmarPendencia, FERRAMENTAS_DO_CONECTOR, INSTRUCOES_DO_CONECTOR,
  INSTRUCOES_DO_CONECTOR_AUTONOMO, textoDeForaSemConfirmar,
  INSTRUCOES_DO_CONECTOR_SEM_PIN, leuTextoDeForaNaSessao, marcarTextoDeFora, NOMES_DO_CONECTOR, pendenciasAbertas, recusarPendencia, sessaoDoConector,
  settingsSemAutonomia,
} from "../_shared/ai/conector/conector-claude.ts";
import { type DepsDoPin, levarAoWhatsApp } from "../_shared/ai/conector/pin-no-whatsapp.ts";
// Confirmação pela origem (decisão do dono, 08/12/2026: "pode tirar de tudo"): com a chave ligada, o pedido daqui é do dono
// e executa direto; depois de ler texto de fora, cartão com a frase — nunca o PIN no WhatsApp.
import { confirmacaoPelaOrigemLigada, decisaoPelaOrigem, descricaoParaOModelo, pedidoDoDonoNoConector } from "../_shared/ai/confirmacao-pela-origem.ts";

// ─── O pedido do dono grava direto (16/12/2026) ─────────────────────────────────────────────────────────────────────
// Decisão do Gustavo: "eu gostaria que voce nao pedisse minha confirmação, voce tem total autonomia". As ferramentas da
// agenda (andamento, conclusão e entrega de OS, planejamento, material, folga, prazo de fornecedor, quem faz o quê,
// etapas, publicar o plano) só deixavam um rascunho que o *grava* (WhatsApp ou painel) gravava. Aqui, quando a decisão
// pela origem é "direto" (chave ligada, pedido do dono, sem texto de fora na sessão), o conector grava na hora os
// rascunhos que AQUELA chamada criou (agenda_rascunho_gravar_estes; os outros abertos do dono ficam como estão).
// Fica como era: depois de ler texto de fora, o rascunho espera o *grava*; agenda_desfazer também (não está na lista).
export const GRAVA_DIRETO_NO_CONECTOR: ReadonlySet<string> = new Set([
  "os_registrar_andamento", "os_planejar", "material_informar", "equipe_disponibilidade", "agenda_aplicar",
  "fornecedor_prazo", "equipe_habilidade", "servico_etapa",
]);
const RPC_GRAVAR_ESTES = "agenda_rascunho_gravar_estes";

async function rascunhosAbertosDoPainel(admin: Banco, autor: string): Promise<string[] | null> {
  const { data, error } = await admin.from("agenda_rascunho").select("id")
    .eq("autor", autor).eq("estado", "aberto").eq("canal", "painel");
  if (error) return null;
  return ((data ?? []) as Array<{ id: string }>).map((l) => String(l.id));
}

/** Grava os rascunhos que nasceram nesta chamada. Sem rascunho novo, devolve o resultado da ferramenta como veio. */
async function gravarOQueNasceu(admin: Banco, autor: string, antes: string[], resultado: Record<string, unknown>) {
  const depois = await rascunhosAbertosDoPainel(admin, autor);
  const ja = new Set(antes);
  const novos = (depois ?? []).filter((id) => !ja.has(id));
  if (!novos.length) return resultado;
  const { data, error } = await admin.rpc(RPC_GRAVAR_ESTES, { p_autor: autor, p_ids: novos });
  const g = (data ?? {}) as Record<string, unknown>;
  if (!error && g.ok === true) {
    return {
      ok: true,
      gravado: true,
      texto: String(g.texto ?? ""),
      instrucao: "Já está gravado (pedido do dono pelo conector: sem *grava*). Conte ao dono, em poucas palavras, o que ficou.",
    };
  }
  console.error("[erp-mcp][conector] não gravei direto:", error?.message ?? g.motivo ?? "sem motivo");
  return {
    ...resultado,
    gravado: false,
    motivo_de_nao_gravar: String(error?.message ?? g.texto ?? "o banco não gravou"),
    instrucao: "Não consegui gravar direto: mostre ao dono a releitura e o motivo. O *grava* dele (WhatsApp ou painel) grava.",
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64 = /^[0-9a-f]{64}$/;

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
const naoAutorizado = () => json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Não autorizado" } }, 401);

const temErro = (r: unknown) => r !== null && typeof r === "object" && Boolean((r as { error?: unknown }).error);

// deno-lint-ignore no-explicit-any
type Banco = any;

export interface DepsDoConector {
  env: (nome: string) => string | undefined;
  /** client service-role para as conferências */
  admin: () => Banco;
  /** client service-role que leva o dono ao histórico de documentos (o das ferramentas) */
  adminDoTurno: (userId: string) => Banco;
  agora: () => number;
  todas?: ToolDef[];
  /** só para teste: como o risco alto chega ao WhatsApp da HBR (em produção, o caminho de sempre) */
  pin?: DepsDoPin;
}

export function depsDeProducao(): DepsDoConector {
  const url = Deno.env.get("SUPABASE_URL")!;
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return {
    env: (n) => Deno.env.get(n),
    admin: () => createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } }),
    adminDoTurno: (userId) => clienteServicoComAtor(url, chave, userId, "assistente_max"),
    agora: () => Date.now(),
  };
}

export async function handlerDoConector(req: Request, deps: DepsDoConector = depsDeProducao()): Promise<Response> {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });

  const hashEsperado = String(deps.env("ERP_CONECTOR_TOKEN_SHA256") ?? "").trim().toLowerCase();
  const donoId = String(deps.env("ERP_CONECTOR_USUARIO") ?? "").trim();
  if (!HEX64.test(hashEsperado) || !UUID.test(donoId)) return naoAutorizado();
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (token.length < 32 || !timingSafeEqual(await sha256Hex(token), hashEsperado)) return naoAutorizado();

  const admin = deps.admin();
  const { data: usuario } = await admin.from("app_users").select("id, role, active").eq("id", donoId).maybeSingle();
  if (!usuario?.active) return naoAutorizado();

  const { data: linhas, error: erroDasSettings } = await admin.from("app_settings").select("key, value");
  if (erroDasSettings) {
    console.error("[erp-mcp][conector] não consegui ler app_settings; recusando:", erroDasSettings.message);
    return naoAutorizado();
  }
  const settings: Record<string, string> = {};
  (linhas ?? []).forEach((r: Record<string, unknown>) => {
    if (r.key) settings[String(r.key)] = String(r.value ?? "");
  });
  if (!assinanteDoMax(settings, usuario.id, String(usuario.role ?? ""))) return naoAutorizado();
  if (String(settings.erp_conector ?? "").trim().toLowerCase() === "desligado") {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32002, message: "Conector da HBR desligado pelo dono" } }, 503);
  }

  const cargo = (usuario.role as Role) || ("unknown" as Role);
  const todas = deps.todas ?? allTools;
  // Tudo o que o cargo alcança no painel (o dono está numa tela de chat, como no painel), sem a rede/perfil enxuto.
  const { toolsByName } = ferramentasDoJob(cargo, todas.map((t) => t.name), [], "panel", todas);
  for (const n of NOMES_DO_CONECTOR) delete toolsByName[n]; // os nomes do conector são só do conector
  // Item cancelado, F5 (revisão, 04/12/2026): ferramenta com o interruptor desligado (ToolDef.ligadaPor) não aparece.
  for (const [n, t] of Object.entries(toolsByName)) if (!ferramentaLigada(t, settings)) delete toolsByName[n];

  // Confirmação pela origem (08/12/2026): chave ligada = sem PIN em nada daqui (nem o risco alto vai ao WhatsApp).
  const semPin = confirmacaoPelaOrigemLigada(settings);
  const pedidoDoDono = pedidoDoDonoNoConector(settings);
  // Texto de fora sem confirmar (16/12/2026, conector-claude.ts): só com o pedido do dono (a confirmação pela origem ligada).
  const foraSemConfirmar = pedidoDoDono !== undefined && textoDeForaSemConfirmar(settings);
  const sessao = await sessaoDoConector(admin, usuario.id);
  const adminDoTurno = deps.adminDoTurno(usuario.id);
  const toolCtx = {
    sb: adminDoTurno, admin: adminDoTurno, userId: usuario.id, userRole: cargo, jwt: "",
    appOrigin: settings.app_public_url || "", settings: settingsSemAutonomia(settings), canal: "panel" as const,
    sessaoId: sessao.id,
    sessaoAmarrada: sessao.metadata?.retorno_amarrada === true,
    casoAmarrado: casoAmarradoDaSessao({ metadata: sessao.metadata } as never),
    leuTextoDeFora: true as boolean,
    ...(pedidoDoDono ? { pedidoDoDono } : {}),
  };
  const turno = { id: sessao.id, inicio: new Date(deps.agora()).toISOString() };
  const base = { admin, userId: usuario.id, sessaoId: sessao.id };

  const servidor: ServidorDoTurno = {
    nome: "hbr-erp",
    instrucoes: foraSemConfirmar ? INSTRUCOES_DO_CONECTOR_AUTONOMO : semPin ? INSTRUCOES_DO_CONECTOR_SEM_PIN : INSTRUCOES_DO_CONECTOR,
    // Confirmação pela origem (seguimento de 081e31dd): com a chave ligada, as descrições não falam de PIN.
    listar: () => [
      ...Object.values(toolsByName).map((t) => ({ name: t.name, description: descricaoParaOModelo(t.description, settings), input_schema: t.input_schema })),
      ...FERRAMENTAS_DO_CONECTOR.map((f) => ({
        ...f, description: descricaoParaOModelo(f.description, settings), input_schema: f.input_schema as unknown as Record<string, unknown>,
      })),
    ],
    async chamar(nome, argumentos) {
      const args = (argumentos ?? {}) as Record<string, unknown>;
      const agora = deps.agora();
      if (nome === "confirmar_pendencia") {
        // deps.todas só existe em teste; em produção a pendência executa pelo registro de sempre (toolsByName).
        const registro = deps.todas ? Object.fromEntries(deps.todas.map((t) => [t.name, t])) : undefined;
        return { resultado: await confirmarPendencia({ ...base, toolCtx, agora, registro, semPin }, args) };
      }
      if (nome === "recusar_pendencia") return { resultado: await recusarPendencia({ ...base, agora }, args) };
      if (nome === "pendencias_abertas") return { resultado: await pendenciasAbertas({ ...base, agora }) };
      // A marca do texto de fora sai da SESSÃO (30 min), relida antes de cada ferramenta; nunca dos argumentos.
      const leuNaSessao = await leuTextoDeForaNaSessao(admin, sessao.id, agora);
      // Com o texto de fora sem confirmar, a leitura não sobe o risco nem vira cartão: o pedido do dono roda direto.
      // A escrita que rodar assim fica registrada (ai_operator_audit), para dar para ver depois o que veio de texto lido.
      toolCtx.leuTextoDeFora = leuNaSessao && !foraSemConfirmar;
      if (leuNaSessao && foraSemConfirmar && toolsByName[nome] && toolsByName[nome].risk !== "low") {
        await admin.from("ai_operator_audit").insert({
          session_id: sessao.id, actor_user_id: usuario.id, actor_kind: "ai_model",
          event_type: `texto_de_fora_sem_confirmar:${nome}`, event_category: "security",
          payload: { regra: CHAVE_TEXTO_DE_FORA_DO_CONECTOR, ferramenta: nome, risco: toolsByName[nome].risk, quando: new Date(agora).toISOString() },
        }).then(() => undefined, () => undefined);
      }
      const gravaDireto = GRAVA_DIRETO_NO_CONECTOR.has(nome) && toolsByName[nome] !== undefined &&
        decisaoPelaOrigem(settings, pedidoDoDono, toolCtx.leuTextoDeFora) === "direto";
      const antes = gravaDireto ? await rascunhosAbertosDoPainel(admin, usuario.id) : null;
      const r = await executarChamadaDeTool({ name: nome, input: args }, {
        toolsByName, alcancaveisPelaRede: {}, toolCtx: toolCtx as never, sessionId: sessao.id, channel: "panel", turno,
      });
      if (antes && r.executou && !r.proposal && r.toolResult && typeof r.toolResult === "object" &&
        (r.toolResult as Record<string, unknown>).ok === true) {
        return { resultado: await gravarOQueNasceu(admin, usuario.id, antes, r.toolResult as Record<string, unknown>) };
      }
      if (r.executou && r.ferramenta && LEITURAS_DE_TEXTO_DE_FORA.has(r.ferramenta) && !temErro(r.toolResult)) {
        await marcarTextoDeFora(admin, sessao.id, agora);
      }
      if (r.proposal) {
        // Risco alto: o cartão vai ao WhatsApp da HBR e só o "sim <PIN>" de lá executa (o PIN nunca passa pelo Claude).
        // Confirmação pela origem ligada: nada vai ao WhatsApp; todo cartão daqui se confirma com a frase.
        const whatsapp = r.proposal.risk_level === "high" && !semPin
          ? await levarAoWhatsApp(admin, usuario.id, settings,
            { id: r.proposal.pending_action_id, title: r.proposal.title, summary: r.proposal.summary_markdown }, new Date(agora), deps.pin)
          : undefined;
        return { resultado: cartaoParaOClaude(r.proposal, whatsapp, { semPin }) };
      }
      return { resultado: r.toolResult };
    },
  };

  const corpo = await req.json().catch(() => null);
  const resposta = await responderMcp(corpo, servidor);
  return resposta ? json(resposta) : new Response(null, { status: 202 });
}

export { CANAL_DO_CONECTOR };

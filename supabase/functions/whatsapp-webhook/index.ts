// Edge Function: whatsapp-webhook
// Versão: 7.0 (Evolution-ready)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createWhatsAppProvider } from "../_shared/whatsapp/factory.ts";
import { lerAtualizacoesDeStatus, statusQuePodemSerTrocados } from "../_shared/whatsapp/evolution-provider.ts";
import { jidDoGrupo } from "../_shared/whatsapp/grupo/ler.ts";
import { depsDoBanco, ouvirGrupo } from "../_shared/whatsapp/grupo/ouvir.ts";
import { classificarResposta } from "../_shared/ai/comms/reply-router.ts";
import { lerDataDaResposta } from "../_shared/revisao/data-da-resposta.ts";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { avisoDoLeadDoSite, destinatariosDoAviso, lerMensagemDoSite, type DadosDoSite } from "../_shared/whatsapp/lead-do-site.ts";
import { avisoDoLeadDoSite as avisoDoLeadNoPortao } from "../_shared/uma-voz/fontes.ts";
import { emBrasilia } from "../_shared/uma-voz/janela.ts";
import { CHAVE_FREIO, CHAVE_REGRAS, CHAVE_VOZ_UNICA, CHAVES_DOS_CONSUMIDORES } from "../_shared/uma-voz/portao.ts";
import {
  falaPeloPortao, lerDonoDaVoz, perguntarAoPortao, portaoDasConfiguracoes, reabrirNoPortao, registrarParaTodos,
} from "../_shared/uma-voz/registrar.ts";
import { avisarRespostaDeCotacao } from "../_shared/compras/resposta-de-cotacao.ts";
import {
  avisarFalhaPorHttp,
  chamarComprovantesPorHttp,
  chamarReceberPorHttp,
  rotearMidiaDoDono,
  rotearTextoDoDono,
} from "../_shared/comprovantes/webhook.ts";
import { lerModoDoComprovante } from "../_shared/comprovantes/modo.ts";
import { donoDoWhatsApp } from "../_shared/whatsapp/dono.ts";
import { interromperPergunta, lerEstadoDoTelefone } from "../_shared/whatsapp/pergunta-ativa.ts";
import { lerComandoDoSecretario } from "../_shared/secretario/comandos.ts";
import { formatoDoResumoNoBanco } from "../_shared/secretario/formato.ts";
import { ehComandoDaAgendaLigada } from "../_shared/agenda/executar.ts";
import { ehPalavraDoRetornoLigada } from "../_shared/retorno/camada.ts";
import { ehPalavraDoParceiroLigada } from "../_shared/parceiro/camada.ts";
import { ehPalavraDoOrcamentoLigada } from "../_shared/orcamento/camada.ts";
import { respostaDaEquipe } from "../_shared/agenda/resposta-da-equipe.ts";
import { pedidoDeImpressaoDaEquipe } from "../_shared/impressao/pedido-da-equipe.ts";
import { respostaDoCliente } from "../_shared/agenda/resposta-do-cliente.ts";
import { ehPedidoDeParar } from "../_shared/whatsapp/parar.ts";
import { abrirNoRetorno, consumidaPelosLeitores, identificarCliente, noFundo } from "./retorno.ts";
import { lerNoParceiro } from "./parceiro.ts";
// C4 (pacote 1, 25/11/2026): o rastro por mensagem. Aqui, só o que o ai-agent não tem como registrar: a mensagem que a
// conversa dos comprovantes tratou sem ir ao assistente e o despacho que falhou. Rótulos e ids, nunca o texto.
import { registrarRota } from "../_shared/ai/rota-da-mensagem.ts";

// Manejo automático da resposta (Camada de Inteligência de Comunicação, módulo G):
// fecha o loop no ai_comms_log (marca respondido + intenção) e HONRA OPT-OUT sozinho.
// Serve cliente E fornecedor. Best-effort: nunca derruba o webhook.
// `identificacaoNova` (Retorno F1, P13) = o cliente veio de retorno_identificar (retorno_config.identificacao_nova ligada).
async function manejarRespostaAutomatica(
  admin: any, tabela: "clients" | "suppliers", entityId: string, texto: string, identificacaoNova = false,
): Promise<void> {
  try {
    if (!entityId || !texto?.trim()) return;
    const r = classificarResposta(texto);
    // Fecha o loop: marca o último envio a esta entidade como respondido.
    const { data: log } = await admin
      .from("ai_comms_log")
      .select("id")
      .eq("entity_id", entityId)
      .is("responded_at", null)
      .order("created_at", { ascending: false })
      .limit(1);
    const logId = (log as any[])?.[0]?.id;
    if (logId) await admin.from("ai_comms_log").update({ responded_at: new Date().toISOString(), reply_intent: r.intencao }).eq("id", logId);
    // Opt-out é ação segura e clara: honra na hora (bloqueia envios futuros).
    // Retorno F1 (P13): o cliente achado pela identificação nova só ganha o opt-out no PARAR estreito (a mensagem
    // inteira, a regra de _e_pedido_de_parar): com ela, a regra larga ("nunca mais", "me tira") passaria a calar 22
    // números em vez de 4 (R1-17). Com a identificação desligada, e sempre no fornecedor, vale a regra larga de hoje:
    // sem o retorno ligado, nada muda. O PARAR por extenso que deixa de gravar ("pare de me mandar mensagem") só chega
    // ao dono pelo parar_largo (P2) e pela linha "Para conferir" (P9/P14), que sobem em 16/11: entre ligar a chave e
    // 16/11, ele não grava opt-out nem chega a ninguém. O ai_comms_log acima segue marcado como antes.
    const estreito = tabela === "clients" && identificacaoNova === true;
    if (r.intencao === "opt_out" && (!estreito || ehPedidoDeParar(texto))) {
      await admin.from(tabela).update({ opt_out_whatsapp: true }).eq("id", entityId);
    }
  } catch (_e) {
    // best-effort — silencioso
  }
}

/** Quanto o evento send.message espera a fila do ERP gravar a própria saída antes do dedup (15/12/2026). */
const ESPERA_DO_ENVIO_PELA_API_MS = 12_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGEM_PADRAO,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, client-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
};

function jr(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Comparação em tempo constante para não vazar o segredo por timing.
// (mesma implementação já usada em pluggy-webhook)
function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

/**
 * Segredo compartilhado com a Evolution API. Chega SEM Authorization
 * (verify_jwt=false), então o segredo é a ÚNICA autenticação desta função.
 *
 * Aceito por query string (?token=...) OU pelo cabeçalho x-webhook-token: a
 * Evolution registra a URL do webhook, e nem toda versão permite cabeçalho
 * customizado — a query string garante que dá para configurar em qualquer uma.
 *
 * Fail-closed em tudo: sem secret nos env vars, rejeita; sem token na
 * requisição, rejeita. Antes desta checagem NÃO pode haver nenhum I/O — é o
 * que garante que uma requisição anônima não alcance o banco.
 *
 * Devolve a Response de recusa, ou null quando a requisição está autorizada.
 */
export function verificarSegredo(req: Request): Response | null {
  const expected = Deno.env.get("EVOLUTION_WEBHOOK_TOKEN");
  if (!expected) {
    console.error("[whatsapp-webhook] EVOLUTION_WEBHOOK_TOKEN ausente nos secrets — rejeitando tudo.");
    return jr({ error: "not_configured" }, 500);
  }
  const url = new URL(req.url);
  const apresentado = url.searchParams.get("token") ?? req.headers.get("x-webhook-token") ?? "";
  if (!timingSafeEqual(apresentado, expected)) {
    console.warn(`[whatsapp-webhook] 401 — segredo ausente ou incorreto (${req.method}).`);
    return jr({ error: "unauthorized" }, 401);
  }
  return null;
}

async function notifyAssignedReminder(
  admin: any,
  phone: string,
  senderName: string | null,
  preview: string,
) {
  try {
    const { data: settings } = await admin
      .from("app_settings")
      .select("key, value")
      .in("key", ["whatsapp_reminder_enabled", "whatsapp_reminder_recipients"]);
    const sMap = Object.fromEntries((settings || []).map((s: any) => [s.key, s.value]));
    if (
      String(sMap.whatsapp_reminder_enabled).toLowerCase() !== "true" &&
      sMap.whatsapp_reminder_enabled !== "1"
    ) return;
    if (phone.length > 15) return;
    const recipients: string[] = String(sMap.whatsapp_reminder_recipients || "")
      .split(/[,\s]+/)
      .map((p: string) => p.replace(/\D/g, ""))
      .filter((p: string) => p.length >= 10);
    if (recipients.length === 0) return;
    const who = senderName ? `${senderName} (+${phone})` : `+${phone}`;
    const message = `🆕 *Novo lead WhatsApp*\n\n${who}\n"${preview.slice(0, 160)}"\n\nResponda no painel do MarineFlow.`;

    const provider = createWhatsAppProvider();
    await Promise.all(
      recipients.map((to) => provider.sendText(to, message).catch(() => null)),
    );
  } catch (e) {
    console.error("notifyAssignedReminder failed", e);
  }
}

// Contato que veio pelo formulário do site (08/10/2026): avisa o dono com os dados lidos e o que
// falta pedir. Vale mesmo com o aviso genérico de lead desligado (whatsapp_reminder_enabled);
// desliga com app_settings.whatsapp_aviso_lead_site = 'false'. Nada vai para o cliente.
// 15/10/2026: a lista de destinatários é lida por destinatariosDoAviso (a regex tinha perdido a barra
// invertida). Voz única em sombra (app_settings.voz_unica): o aviso que saiu é registrado no portão
// (avisos_do_dono) — próxima mensagem fixa, ou acorde se o lead pede para hoje/urgente (D6).
// (20/10/2026, P4.5) Ligada de verdade (a manhã nova e o fechamento ligado no ar): o DONO, se estiver na lista, pergunta
// ao portão ANTES — só recebe se acordar (envio que falhou = reabre); guardado vai com a próxima mensagem fixa; portão
// ilegível = como sempre. Os outros da lista recebem como sempre.
async function avisarLeadDoSite(admin: any, phone: string, dados: DadosDoSite, jaCadastrado: boolean) {
  try {
    const { data: settings } = await admin
      .from("app_settings")
      .select("key, value")
      .in("key", ["whatsapp_aviso_lead_site", "whatsapp_reminder_recipients", CHAVE_VOZ_UNICA, CHAVE_REGRAS, CHAVE_FREIO, ...CHAVES_DOS_CONSUMIDORES]);
    const sMap = Object.fromEntries((settings || []).map((s: any) => [s.key, s.value]));
    if (String(sMap.whatsapp_aviso_lead_site ?? "true").toLowerCase() === "false") return;
    const recipients = destinatariosDoAviso(sMap.whatsapp_reminder_recipients, phone);
    if (recipients.length === 0) return;
    const provider = createWhatsAppProvider();
    const texto = avisoDoLeadDoSite(dados, phone, jaCadastrado);
    const portao = portaoDasConfiguracoes(sMap);
    const agora = new Date();
    const pedido = [dados.servico, dados.detalhes].filter(Boolean).join(" ");
    const aviso = avisoDoLeadNoPortao({ phone, dia: emBrasilia(agora).dia, mensagem: pedido }, portao.regras, texto);
    const dono = portao.modo === "ligado" ? await lerDonoDaVoz(admin) : null;
    const doDono = recipients.find((to) => falaPeloPortao(portao, dono, to)) ?? null;
    const outros = recipients.filter((to) => to !== doDono);
    await Promise.all(outros.map((to) => provider.sendText(to, texto).catch(() => null)));
    if (doDono) {
      const fala = await perguntarAoPortao(admin, doDono, aviso, agora);
      if (fala.manda) {
        const r = await provider.sendText(doDono, texto).catch(() => null);
        if (!r?.ok && fala.acordou) await reabrirNoPortao(admin, fala.acordou, agora);
      }
    }
    if (portao.modo === "sombra") {
      await registrarParaTodos(admin, portao.modo, recipients, [aviso], agora);
    }
  } catch (e) {
    console.error("avisarLeadDoSite failed", e);
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Autenticação ANTES de qualquer I/O: requisição sem segredo não toca no banco.
  const recusa = verificarSegredo(req);
  if (recusa) return recusa;

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // --- DIAGNÓSTICO (GET) ---
  if (req.method === "GET") {
    const url = new URL(req.url);

    if (url.searchParams.get("healthcheck") === "1") {
      try {
        const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-webhook`;
        const now = new Date();

        const { count: totalInbound } = await admin
          .from("whatsapp_messages")
          .select("*", { count: "exact", head: true })
          .eq("direction", "inbound");

        const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
        const { count: last24h } = await admin
          .from("whatsapp_messages")
          .select("*", { count: "exact", head: true })
          .eq("direction", "inbound")
          .gte("created_at", since24h);

        // Só o que o diagnóstico devolve: nem telefone nem corpo são buscados,
        // para não existirem em memória nem em log de erro desta rota.
        const { data: lastMsg } = await admin
          .from("whatsapp_messages")
          .select("created_at")
          .eq("direction", "inbound")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        const { data: recentMsgs } = await admin
          .from("whatsapp_messages")
          .select("created_at, message_type")
          .eq("direction", "inbound")
          .order("created_at", { ascending: false })
          .limit(5);

        const minutesSinceLast = lastMsg
          ? Math.floor((now.getTime() - new Date(lastMsg.created_at).getTime()) / 60000)
          : null;

        const healthStatus =
          !lastMsg ? "never" :
          minutesSinceLast !== null && minutesSinceLast > 60 ? "stale" : "ok";

        // O diagnóstico responde "o webhook está recebendo?" — e só isso.
        // Telefone e corpo da mensagem NÃO saem daqui: quem precisa ler conversa
        // usa o painel, que tem RLS. Mesmo com o segredo correto, esta rota não
        // é um leitor de mensagens (defesa em profundidade: se o token vazar,
        // vaza um contador, não a conversa do cliente).
        return jr({
          webhook_url: webhookUrl,
          health_status: healthStatus,
          total_inbound: totalInbound ?? 0,
          last_24h: last24h ?? 0,
          last_message_at: lastMsg?.created_at ?? null,
          minutes_since_last: minutesSinceLast,
          recent_messages: (recentMsgs || []).map((m) => ({
            at: m.created_at,
            type: m.message_type,
          })),
          checked_at: now.toISOString(),
        });
      } catch (e: any) {
        return jr({ error: e.message }, 500);
      }
    }

    // A "faxina de leads fantasmas" foi REMOVIDA daqui (MF-AUD-053).
    // Era um DELETE em whatsapp_leads disparado por um GET sem parâmetro — uma
    // operação destrutiva na rota mais exposta do sistema, e sem confirmação.
    // É manutenção pontual, não rota de webhook: se precisar de novo, faz-se por
    // SQL, com o resultado revisado antes de apagar.
    return jr({ error: "method_not_allowed", hint: "Use ?healthcheck=1" }, 405);
  }

  // --- WEBHOOK POST ---
  try {
    const payload = await req.json().catch(() => null);
    if (!payload) return jr({ error: "No payload" }, 400);

    const pAny = payload as any;
    const type = String(pAny.type || pAny.event || "");
    const fromMe = !!pAny.fromMe;

    // Status de entrega (messages.update): ver lerAtualizacoesDeStatus — a v2 manda objeto e status em texto.
    if (type === "messages.update") {
      for (const { id, status } of lerAtualizacoesDeStatus(pAny)) {
        if (statusQuePodemSerTrocados(status).length === 0) continue;
        // (16/12/2026) whatsapp_status_aplicar: aplica na saída ou, se a linha ainda não existe (o envio pela
        // API só é gravado ~12 s depois, e o "entregue" chega em 1–2 s), guarda para o gatilho aplicar ao gravar.
        const { error } = await admin.rpc("whatsapp_status_aplicar", { p_wa_message_id: id, p_status: status });
        if (error) console.error("[whatsapp-webhook] status", id, status, error.message);
      }
      return jr({ ok: true, type: "status" });
    }

    // Grupo do WhatsApp — FASE 1, só ouvir (18/12/2026): ver _shared/whatsapp/grupo/ouvir.ts. Fora da lista
    // (whatsapp_grupos_permitidos, vazia por padrão) descarta com a mesma resposta de sempre; da lista, grava como dado e
    // PARA aqui: nada de ai-agent, transcrição, resposta, reação, "lida", nem whatsapp_messages.
    if (jidDoGrupo(payload)) {
      const waitUntilDoGrupo = (globalThis as any).EdgeRuntime?.waitUntil;
      return jr(await ouvirGrupo(payload, depsDoBanco(admin, {
        noFundo: typeof waitUntilDoGrupo === "function" ? (p) => waitUntilDoGrupo.call((globalThis as any).EdgeRuntime, p) : undefined,
      })));
    }

    // Parse incoming message via active provider
    const provider = createWhatsAppProvider();
    const event = provider.parseIncomingWebhook(payload);

    if (!event) {
      return jr({ ok: true, ignored: "system_or_group" });
    }

    // Outbound messages with no content — ignored
    if (event.fromMe && !event.text && !event.mediaUrl) {
      return jr({ ok: true, ignored: "outbound_no_body" });
    }

    // (15/12/2026) O envio pela API da Evolution (send.message): a fila do ERP grava a própria saída logo depois de enviar,
    // com o mesmo wa_message_id. Espera essa gravação antes do dedup, para a saída do ERP não virar duas linhas; o que
    // sobra é o que a HBR mandou por fora (o PC, o conector, um script) e entra no histórico como a saída do celular.
    if (event.enviadaPelaApi) await new Promise((r) => setTimeout(r, ESPERA_DO_ENVIO_PELA_API_MS));

    // Dedup by provider message ID
    if (event.messageId) {
      const { data: dup } = await admin
        .from("whatsapp_messages")
        .select("id")
        .eq("wa_message_id", event.messageId)
        .maybeSingle();
      if (dup) return jr({ ok: true, dedup: true });
    }

    const phone = event.from;
    const body = (event.text || (event.messageType !== "text" ? `[${event.messageType}]` : "[conteúdo vazio]")).slice(0, 4000);

    // ---- AI Operator (Fase 4): número é de um funcionário habilitado? ----
    // Checa ANTES de resolver cliente/lead — se for equipe interna com o canal
    // habilitado, a mensagem nunca vira lead, e quem responde é a IA, não um humano
    // pelo painel. Só se aplica a mensagens genuinamente recebidas (não fromMe).
    if (!event.fromMe) {
      const { data: aiUser } = await admin
        .from("app_users")
        .select("id, role")
        .eq("phone_normalized", phone)
        .eq("ai_whatsapp_enabled", true)
        .eq("active", true)
        .maybeSingle();

      if (aiUser) {
        const { data: msg, error: eMsg } = await admin
          .from("whatsapp_messages")
          .insert({
            direction: "inbound",
            phone_normalized: phone,
            message_type: event.messageType,
            body,
            media_url: event.mediaUrl,
            wa_message_id: event.messageId || null,
            delivery_status: "received",
            raw_payload: pAny,
          })
          .select("id")
          .single();
        // Sem a linha, a mensagem segue ao assistente como sempre (e fica fora do fluxo de
        // comprovantes, que precisa do id). Só o código do erro: o corpo nunca vai para o log.
        if (eMsg) console.error("[whatsapp-webhook] mensagem do funcionário não gravada:", eMsg.code ?? "erro");

        // Áudio-comando do dono: transcreve o áudio ANTES de despachar, para o agente agir sobre o
        // que foi FALADO (e não sobre "[audio]"). null = não deu (o agente pede para repetir/digitar).
        const transcreverAudio = async (): Promise<string | null> => {
          if (event.messageType !== "audio" || !msg?.id) return null;
          try {
            const tr = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-transcribe-audio`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
              },
              body: JSON.stringify({ message_id: msg.id }),
            });
            const trBody = await tr.json().catch(() => ({}));
            return trBody?.ok && trBody?.text ? String(trBody.text) : null;
          } catch (_e) {
            return null;
          }
        };
        // Roda no fundo (waitUntil), então o webhook responde rápido. `textoPronto` (F2): o texto já
        // lido/transcrito pelo roteador de comprovantes — não transcreve de novo. message_id e citado
        // vão junto (a trava do "sim" no ai-agent; o ai-agent antigo ignora os campos).
        const dispatchToAgent = async (textoPronto?: string) => {
          try {
            let dispatchText = textoPronto ?? body;
            if (textoPronto === undefined && event.messageType === "audio" && msg?.id) {
              dispatchText = (await transcreverAudio()) ?? body;
            }
            const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/ai-agent`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-internal-secret": Deno.env.get("AI_INTERNAL_SECRET") ?? "" },
              body: JSON.stringify({
                channel: "whatsapp",
                phone_normalized: phone,
                app_user_id: aiUser.id,
                text: dispatchText,
                message_id: msg?.id ?? null,
                citado: event.quotedId ?? null,
              }),
            });
            if (!res.ok) {
              console.error("[whatsapp-webhook] ai-agent respondeu", res.status, await res.text().catch(() => ""));
              // C4: o assistente não tratou a mensagem (a função caiu, passou do tempo ou nem subiu) e, por isso, não
              // deixou a rota dela. Fica registrado aqui, com o status. Já estamos no fundo: a Evolution não espera.
              await registrarRota(admin, { sessionId: null, mensagemId: msg?.id ?? null, canal: "whatsapp", camada: "despacho_falhou", detalhe: `http_${res.status}` });
            }
          } catch (e) {
            console.error("[whatsapp-webhook] falha ao disparar ai-agent:", e);
            // C4: nem resposta houve (rede, tempo). registrarRota nunca lança.
            await registrarRota(admin, { sessionId: null, mensagemId: msg?.id ?? null, canal: "whatsapp", camada: "despacho_falhou", detalhe: "sem_resposta" });
          }
        };
        // Comprovantes (F1, 11/10/2026): foto/PDF do dono pode ir também (ou só) ao fluxo de
        // comprovantes, conforme app_settings.comprovante_fluxo. Tudo aqui dentro do waitUntil — a
        // resposta à Evolution não espera. Com "off" a mídia lê só a chave; qualquer erro cai no
        // despacho de hoje, uma vez só.
        // F2: o texto e o áudio do DONO (admin, mensagem gravada) passam pelo registro de perguntas —
        // uma RPC (pergunta_rotear); conversa desligada = o despacho de hoje. De quem não é admin,
        // ou sem o id da mensagem: zero leitura nova.
        const despachar = async () => {
          if (event.mediaKind !== "image" && event.mediaKind !== "document") {
            const textoOuAudio = event.messageType === "text" || event.messageType === "audio";
            if (!textoOuAudio || aiUser.role !== "admin" || !msg?.id) return await dispatchToAgent();
            let despachouTexto = false;
            const despacharTexto = async (texto?: string) => {
              despachouTexto = true;
              await dispatchToAgent(texto);
            };
            const url = Deno.env.get("SUPABASE_URL") ?? "";
            const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
            let destinoDoTexto: string | null = null;
            try {
              destinoDoTexto = await rotearTextoDoDono(
                { msgId: msg.id, phone, tipo: event.messageType, texto: body, citado: event.quotedId ?? null },
                {
                  estado: (citado) => lerEstadoDoTelefone(admin, phone, citado),
                  transcrever: transcreverAudio,
                  chamarComprovantes: (corpo) => chamarComprovantesPorHttp(corpo, { url, chave }),
                  despacharAoAgente: despacharTexto,
                  avisarFalha: () => avisarFalhaPorHttp({ phone, msgId: msg.id }, { url, chave }),
                  interromper: () => interromperPergunta(admin, phone),
                  // secretário (15/10/2026): comando do resumo da manhã vai ao assistente; a chave só é
                  // lida quando o texto É um comando. Agenda de Produção (Fase 1, P6, 24/10/2026): a palavra da
                  // agenda ("grava", "livre", "agenda"…) também, com agenda_config.modo_leitura ligada — senão o
                  // "grava" viraria o "sim" do CMP no passo "confirmar"; a chave dela também só é lida quando o
                  // texto é uma palavra da agenda
                  comandoDoSecretario: async (t) =>
                    (lerComandoDoSecretario(t) !== null && (await formatoDoResumoNoBanco(admin)) === "novo") ||
                    (await ehComandoDaAgendaLigada(admin, t)) ||
                    (await ehPalavraDoRetornoLigada(admin, t)) ||
                    // Retorno F4 (P11.1): *parceiro*, *parceiro 74* e, com o cartão do parceiro vivo, as letras dele
                    (await ehPalavraDoParceiroLigada(admin, t)) ||
                    // Retorno F5 (P10.1): *segura 151*, *solta 151*, *segura orcamentos* e *motivo 151 B* (sem banco)
                    ehPalavraDoOrcamentoLigada(t),
                },
              );
            } catch (e) {
              console.error("[whatsapp-webhook] roteamento do texto do dono falhou:", (e as Error)?.name ?? "erro");
              if (!despachouTexto) await dispatchToAgent();
            }
            // C4: a conversa dos comprovantes ficou com a mensagem (resposta ao CMP, comando, dica, desempate…) e nada foi
            // ao assistente, que é quem registra a rota das outras. Fora do try de propósito: a gravação nunca pode cair
            // no despacho de reserva acima. O detalhe é o destino que o roteador devolveu, um rótulo.
            if (destinoDoTexto && destinoDoTexto !== "assistente" && !despachouTexto) {
              await registrarRota(admin, { sessionId: null, mensagemId: msg.id, canal: "whatsapp", camada: "comprovantes", detalhe: destinoDoTexto });
            }
            return;
          }
          let despachou = false;
          const despacharUmaVez = async () => {
            despachou = true;
            await dispatchToAgent();
          };
          let rotaDaMidia: string | null = null;
          try {
            rotaDaMidia = await rotearMidiaDoDono(
              {
                msgId: msg?.id ?? null,
                appUserId: aiUser.id,
                appUserRole: aiUser.role ?? null,
                mediaKind: event.mediaKind,
                caption: event.caption,
                mimetype: event.mimetype,
              },
              {
                lerModo: () => lerModoDoComprovante(admin),
                dono: () => donoDoWhatsApp(admin),
                chamarReceber: (corpo) =>
                  chamarReceberPorHttp(corpo, {
                    url: Deno.env.get("SUPABASE_URL") ?? "",
                    chave: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
                  }),
                despacharAoAgente: despacharUmaVez,
                marcarEncaminhado: async (messageId) => {
                  await admin.rpc("comprovante_ja_encaminhado", { p_message_id: messageId });
                },
              },
            );
          } catch (e) {
            console.error("[whatsapp-webhook] roteamento do comprovante falhou:", (e as Error)?.name ?? "erro");
            if (!despachou) await dispatchToAgent();
          }
          // C4: a foto ou o PDF ficou só com o fluxo de comprovantes (nada foi ao assistente)
          if (rotaDaMidia && !despachou) {
            await registrarRota(admin, { sessionId: null, mensagemId: msg?.id ?? null, canal: "whatsapp", camada: "comprovantes", detalhe: "midia" });
          }
        };
        const waitUntil = (globalThis as any).EdgeRuntime?.waitUntil;
        if (typeof waitUntil === "function") waitUntil(despachar());
        else despachar().catch(() => null); // fire-and-forget sem waitUntil disponível

        return jr({ ok: true, routed: "ai_operator", message_id: msg?.id });
      }
    }

    let clientId = null;
    let leadId = null;
    let isNewLead = false;

    // Retorno F0b-1 (P13): com retorno_config.identificacao_nova ligada, o cliente vem de retorno_identificar (a chave de
    // 8 dígitos e o DDD do quem_escreve; ambíguo = nenhum cliente, nunca um deles). Desligada, sem a função ou com erro:
    // o ILIKE de sempre. Vale para a recebida e para o eco (fromMe), como hoje.
    const ident = await identificarCliente(admin, phone);
    let client: { id: string } | null = null;
    if (ident.usar) {
      client = ident.clientId ? { id: ident.clientId } : null;
    } else {
      const { data: doIlike } = await admin
        .from("clients")
        .select("id")
        .or(`phone.ilike.%${phone}%,whatsapp.ilike.%${phone}%`)
        .eq("active", true)
        .maybeSingle();
      client = doIlike;
    }

    if (client) {
      clientId = client.id;
    } else {
      const { data: lead } = await admin
        .from("whatsapp_leads")
        .select("id")
        .eq("phone_normalized", phone)
        .maybeSingle();
      if (lead) {
        leadId = lead.id;
      } else if (!event.fromMe) {
        const isValidPhone = phone.startsWith("55") && (phone.length === 12 || phone.length === 13);
        if (isValidPhone) {
          const { data: newLead } = await admin
            .from("whatsapp_leads")
            .insert({
              phone_normalized: phone,
              name: event.senderName || null,
              status: "pending",
            })
            .select("id")
            .single();
          leadId = newLead?.id;
          isNewLead = true;
        }
      }
    }

    const { data: msg, error: insErr } = await admin
      .from("whatsapp_messages")
      .insert({
        direction: event.fromMe ? "outbound" : "inbound",
        phone_normalized: phone,
        message_type: event.messageType,
        body,
        media_url: event.mediaUrl,
        client_id: clientId,
        lead_id: leadId,
        wa_message_id: event.messageId || null,
        delivery_status: event.fromMe ? "sent" : "received",
        raw_payload: pAny,
      })
      .select("id")
      .single();

    // A mesma mensagem gravada por outro caminho no meio tempo (índice único de wa_message_id): já está no histórico.
    if (insErr && (insErr as { code?: string }).code === "23505") return jr({ ok: true, dedup: true });
    if (insErr) return jr({ error: "db_error", details: insErr.message }, 500);

    // Retorno F4 (P13): o leitor do parceiro, antes de qualquer outro (C-LER). O NÃO <sigla> do cliente, a resposta ao aviso
    // que pode ser um "não", e o *pátio*, *pausar* e *retomar* do número de parceiro. Consumida = nenhum leitor abaixo vê a
    // mensagem (agenda_resposta_do_cliente leria o mesmo "não"); o retorno_abrir ainda registra. Nunca lança.
    const doParceiro = !event.fromMe ? await lerNoParceiro(admin, { msgId: msg?.id }) : { consumida: false };

    // Veio pelo formulário do site? Marca a origem no lead (só na primeira vez) e avisa o dono.
    const doSite = !event.fromMe ? lerMensagemDoSite(body) : null;
    if (doSite) {
      if (leadId != null) {
        const { data: atual } = await admin.from("whatsapp_leads").select("origem, first_message").eq("id", leadId).maybeSingle();
        if (atual && !atual.origem) {
          await admin.from("whatsapp_leads").update({
            origem: "site",
            dados_site: doSite,
            first_message: atual.first_message ?? body,
            ...(doSite.nome ? { name: doSite.nome } : {}),
          }).eq("id", leadId);
        }
      }
      const aviso = avisarLeadDoSite(admin, phone, doSite, Boolean(clientId));
      // @ts-ignore EdgeRuntime existe no Supabase; fora dele, segue sem esperar.
      if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(aviso);
    } else if (isNewLead && !event.fromMe) {
      notifyAssignedReminder(admin, phone, event.senderName, body).catch(console.error);
    }

    // Módulo G (inbound): resposta de contato conhecido → fecha o loop de comunicação
    // (marca respondido + intenção) e honra opt-out automaticamente. Best-effort, assíncrono.
    // Cliente tem prioridade; se não for cliente, tenta fornecedor (respostas de cotação).
    if (!event.fromMe && body) {
      // Retorno F1 (P13): os três leitores abaixo guardam a promessa com o resultado (null = não rodou ou falhou). Ninguém
      // espera por elas aqui, então o comportamento deles não muda; só o retorno_abrir, no fundo, no fim deste bloco.
      let pConfirmacao: PromiseLike<unknown> = Promise.resolve(null);
      let pConferencia: PromiseLike<unknown> = Promise.resolve(null);
      let pRevisao: PromiseLike<unknown> = Promise.resolve(null);
      // Retorno F4 (P13): a mensagem que o leitor do parceiro consumiu não passa por nenhum leitor de hoje (nem o opt-out
      // largo, nem o acompanhamento, nem a agenda, nem os três abaixo): o "não" tem um dono só.
      if (!doParceiro.consumida) {
        if (clientId) {
          manejarRespostaAutomatica(admin, "clients", clientId, body, ident.usar).catch(() => {});
        } else {
          (async () => {
            try {
              const { data: sup } = await admin.from("suppliers").select("id").ilike("phone", `%${phone}%`).eq("active", true).limit(1).maybeSingle();
              if (sup?.id) await manejarRespostaAutomatica(admin, "suppliers", sup.id, body);
            } catch { /* best-effort */ }
          })();
          // Resposta de cotação (04/12/2026): avisa o dono, um por fornecedor por dia. Pelo número para onde a cotação
          // saiu, não pelo cadastro (que tem telefone sem 55). No fundo: o webhook não espera.
          const avisoCot = avisarRespostaDeCotacao(admin, phone, event.messageType);
          // @ts-ignore EdgeRuntime existe no Supabase; fora dele, segue sem esperar.
          if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(avisoCot);
        }
        // "Deixar a IA acompanhar": se este número tem missão ativa, a resposta pausa os toques
        // e vai para o dono (waiting_reply). A resposta é DADO, não comando — a RPC só registra.
        admin.rpc("followup_registrar_resposta", { p_phone: phone, p_body: body, p_message_id: msg?.id ?? null })
          .then(() => {}, () => {});
        // Agenda de Produção (Fase 3, P4, 24/10/2026): a resposta do técnico à ficha, à confirmação da manhã ou ao "como
        // foi hoje?" (só com agenda_config.modo_equipe fora de desligado e o telefone de alguém da equipe; o banco lê, decide
        // e enfileira a resposta dele). Consumida = a confirmação do cliente e a conferência do recibo abaixo não leem o
        // mesmo texto (o "ok" tem um dono só, NOVO-agenda-17). Até 500 caracteres; erro = segue como hoje (nunca lança).
        // Impressão (17/11/2026): "imprime minha via" de alguém da equipe vai à impressora do escritório (texto, sem modelo;
        // o trabalho corre no fundo). Reconhecido = a agenda recebe texto vazio (que ela ignora sem ir ao banco) e a
        // mensagem conta como consumida pela equipe: os leitores abaixo não leem o mesmo texto.
        const daImpressao = await pedidoDeImpressaoDaEquipe(admin, { phone, body, messageId: msg?.id ?? null, noFundo });
        const daEquipe = await respostaDaEquipe(admin, { phone, body: daImpressao ? null : body, messageId: event.messageId || msg?.id || null }) ||
          daImpressao;
        // Agenda de Produção (Fase 5, P4, 27/10/2026): a resposta do CLIENTE a uma mensagem da agenda (o SIM, "pode ser
        // sexta?", "não dá terça", o acesso, o "PARAR", o áudio — que vai ao dono e nunca confirma). Só com
        // agenda_config.modo_cliente ligado e uma mensagem da agenda esperando resposta o banco consome (em teste só registra);
        // consumida = a confirmação de 30/09 e a conferência do recibo abaixo não leem o mesmo texto. Erro = como hoje.
        const doCliente = !daEquipe &&
          await respostaDoCliente(admin, { phone, body, messageId: msg?.id ?? null, tipo: event.messageType });
        // Confirmação do agendamento (30/09/2026): o "SIM" de quem recebeu o pedido da Agenda. A RPC
        // só confirma concordância curta ("sim", "confirmo", 👍) de cliente com pedido nas últimas
        // 72 h; "sim, mas preciso remarcar" não confirma. Frase longa nem chega a ela.
        if (body.trim().length <= 60 && !daEquipe && !doCliente) {
          pConfirmacao = admin.rpc("registrar_confirmacao_do_cliente", { p_phone: phone, p_body: body, p_message_id: msg?.id ?? null })
            .then((r) => r?.data ?? null, () => null);
          // Conferência do acerto de diárias (06/10/2026): o "ok"/"confere" do freelancer a quem o
          // recibo foi mandado nos últimos 7 dias. Mesma regra de concordância curta.
          pConferencia = admin.rpc("registrar_conferencia_do_freelancer", { p_phone: phone, p_body: body, p_message_id: msg?.id ?? null })
            .then((r) => r?.data ?? null, () => null);
        }
        // Resposta ao lembrete de revisão (07/10/2026): só vale para quem recebeu lembrete/campanha nos
        // últimos 21 dias (a RPC confere). PARAR → opt-out; "sim" → tarefa "Agendar revisão"; uma data
        // ("dia 15", "mês que vem" — lida aqui, com teste) → adia o plano; outro texto → sino.
        // Agenda de Produção (correção C1 da Fase 5, item 10): a resposta que a agenda consumiu (doCliente) não é lida de
        // novo como resposta à revisão — o "sim" confirmaria a OS E criaria "Agendar revisão"; o "pode ser dia 5?"
        // remarcaria a OS E adiaria o plano de manutenção. O "ok" tem um dono só.
        if (body.trim().length <= 500 && !doCliente) {
          pRevisao = admin.rpc("registrar_resposta_da_revisao", {
            p_telefone: phone, p_texto: body, p_mensagem: msg?.id ?? null, p_data: lerDataDaResposta(body),
          }).then((r) => r?.data ?? null, () => null);
        }
      }
      // Retorno rápido (F1, P13): abre o caso do retorno no fundo — a resposta à Evolution não espera. A ordem fica
      // garantida: equipe → agenda (aguardadas acima) → as três RPCs (esperadas dentro do abrirNoRetorno) → o retorno.
      // "Consumida" = só a confirmação, a conferência ou a revisão; a agenda o retorno lê na tabela. Nunca lança.
      // F4 (P13): a consumida pelo leitor do parceiro também conta, e sem isso o _parceiro_triar não a enxergaria.
      if (msg?.id) {
        noFundo(abrirNoRetorno(admin, {
          msgId: msg.id,
          leitores: [pConfirmacao, pConferencia, pRevisao],
          consumida: (v) => doParceiro.consumida || consumidaPelosLeitores({ confirmacao: v[0], conferencia: v[1], revisao: v[2] }),
        }));
      }
    }

    if (leadId) {
      // Mantém o cache de frescor do lead atualizado (antes só gravava updated_at, o que
      // deixava last_inbound_at/last_outbound_at congelados e quebrava a caixa de entrada).
      const nowIso = new Date().toISOString();
      const leadPatch: Record<string, unknown> = { updated_at: nowIso, last_message_at: nowIso };
      if (event.fromMe) leadPatch.last_outbound_at = nowIso;
      else leadPatch.last_inbound_at = nowIso;
      await admin
        .from("whatsapp_leads")
        .update(leadPatch)
        .eq("id", leadId);
    } else if (clientId) {
      await admin
        .from("clients")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", clientId);
    }

    // Áudio → transcreve via Groq Whisper (fire-and-forget; não atrasa o webhook).
    // Se GROQ_API_KEY não estiver setada, a função sai sem efeito (a mensagem segue "[audio]").
    //
    // Passou a valer TAMBÉM para o que a HBR envia (24/09/2026). Antes era só `!fromMe`, e o
    // efeito medido foi: dos 1.453 áudios da base, os 825 recebidos estavam quase todos
    // transcritos (269 em agosto, só 2 sem) e os 629 enviados, NENHUM. Quem lê esse histórico
    // — pessoa ou assistente — ouvia a pergunta do cliente e não a nossa resposta, e é na
    // resposta que mora o combinado ("faço por tanto", "passo aí terça"). Os 629 têm a key da
    // mídia no payload, então tecnicamente sempre deu.
    // O interruptor `wa_transcrever_audio_enviado=false` (app_settings) desliga só esta
    // metade; ele é lido DENTRO da função de transcrição para não pôr consulta nenhuma no
    // caminho crítico do webhook.
    if (event.messageType === "audio" && msg?.id) {
      const transcribe = async () => {
        try {
          await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-transcribe-audio`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
            },
            body: JSON.stringify({ message_id: msg.id }),
          });
        } catch (_e) { /* graceful — a mensagem segue como "[audio]" */ }
      };
      const waitUntil = (globalThis as any).EdgeRuntime?.waitUntil;
      if (typeof waitUntil === "function") waitUntil(transcribe());
      else transcribe().catch(() => null);
    }

    return jr({ ok: true, message_id: msg?.id });
  } catch (err: any) {
    return jr({ error: err.message }, 500);
  }
}

servirComCors(handler);

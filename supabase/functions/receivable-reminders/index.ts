// Edge Function: receivable-reminders — o lembrete ANTES do vencimento de uma conta a receber ("vence em 3 dias").
//
// Dono, 26/11/2026 ("2. A"): o lembrete passa a pedir o "sim" dele. Até aqui a rotina rodava às 08:00 e mandava sozinha ao
// cliente (origem "sistema"). Agora NADA sai para o cliente aqui: a rodada (propor.ts) acha as contas que vencem nos
// próximos dias, confere cada uma (_shared/receivables/lembrete-de-vencimento.ts) e pergunta ao dono no WhatsApp, como os
// lembretes de revisão; o "sim" executa a tool enviar_lembrete_de_vencimento, que confere tudo de novo e manda com a MESMA
// chave de antes (lembrete-recebivel:<conta>:<vencimento>).
//
// Chamada pelo pg_cron (x-cron-secret) às 10:40 e às 15:40 de Brasília (migration 20270302100000_lembrete_de_vencimento_pede_sim;
// antes, 08:00). Antes das 09:30 não pergunta (janela da manhã: só a manhã do secretário pergunta). Só em dia útil
// (agenda_dia_util; sem resposta do banco, nada). Uma pergunta por vez: com o dono ocupado (outra confirmação aberta), a
// rodada espera a próxima — a janela de N dias não perde a conta. Com a voz única, a rodada que perguntou fica registrada
// no portão como "fica como está".
// Interruptor: app_settings.lembrete_vencimento_ativo ('off' desliga; ausente = ligado). ?dry=1 devolve o que seria
// perguntado e o que ficou de fora, sem gravar nada (a qualquer hora e em qualquer dia).
//
// (01/12/2026, cobrança fatia 4b) A rodada pergunta também o lembrete da PROMESSA de pagamento (véspera e dia da data
// prometida), na MESMA leva. Interruptor próprio: app_settings.lembrete_promessa_ativo ('off' desliga; ausente = ligado).
// E o lembrete do SINAL (orçamento aprovado aguardando o sinal há 2 dias úteis, até 30 dias): app_settings.lembrete_sinal_ativo.
//
// (02/12/2026) A RÉGUA DE COBRANÇA: o dono aprova uma vez por cliente (ligar_regua_de_cobranca) e esta rotina MANDA sozinha o
// passo do dia (D+1, D+3, D+7 do vencimento; no máximo 1 mensagem por dia ao cliente), para a régua quando ele paga,
// responde, promete, entra dinheiro no Extrato ou paga só parte, e avisa o dono de cada envio e de cada parada
// (_shared/receivables/regua-de-cobranca.ts). Roda antes dos pedidos de "sim" e não depende deles (dono ocupado não a
// segura: ela não pergunta nada). Interruptor: app_settings.regua_cobranca_ativa ('off' desliga a de todos; ausente = ligada).
//
// (02/12/2026, 21h35) O ritmo "3 por dia" (9h, 13h e 17h): o cron regua-cobranca-horarios chama ?so_regua=1 nesses horários
// (migration 20270304100100). Essa chamada SÓ roda a régua das réguas "3 por dia" — não pergunta nada ao dono, por isso vale
// também dentro da janela da manhã (9h) — e respeita o interruptor, o dia útil e o modo de teste sem número.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { logEdgeError } from "../_shared/log-error.ts";
import { CHAVE_DO_INTERRUPTOR_DA_REGUA, type ResultadoDaRodadaDaRegua, rodarReguas } from "../_shared/receivables/regua-de-cobranca.ts";
import { verificarCronSecret } from "../_shared/cron-auth.ts";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { diaLocal } from "../_shared/whatsapp/idempotencia.ts";
import { modoDeTesteSemNumero, numeroDeTesteAtivo } from "../_shared/whatsapp/marcar-enviado.ts";
import {
  conversaDosComprovantesLigada,
  donoOcupadoParaPerguntar,
  resolveOrCreateWhatsAppSession,
} from "../_shared/ai/whatsapp-channel.ts";
import { cartaoDoLembreteDeVencimento } from "../_shared/receivables/lembrete-de-vencimento.ts";
import { cartaoDoLembreteDePromessa } from "../_shared/receivables/lembrete-de-promessa.ts";
import { cartaoDoLembreteDoSinal } from "../_shared/receivables/lembrete-do-sinal.ts";
import { depoisDaJanelaDaManha } from "../_shared/uma-voz/janela.ts";
import { avisoDosLembretesDeVencimento } from "../_shared/uma-voz/fontes.ts";
import { portaoDasConfiguracoes, registrarNoPortao } from "../_shared/uma-voz/registrar.ts";
import { pedirSimAoDono, proporLembretesDePromessa, proporLembretesDeVencimento, proporLembretesDoSinal } from "./propor.ts";
// Confirmação pela origem (seguimento de 081e31dd): com a chave ligada o dono aprova o lembrete só com o *sim*.
import { confirmacaoPelaOrigemLigada } from "../_shared/ai/confirmacao-pela-origem.ts";
// Vigia das rotinas (17/12/2026): a régua e a rodada dos lembretes dizem como foram (nunca lança, não muda a resposta).
import { desfechoDaRegua, registrarRotina } from "../_shared/rotinas/registrar.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGEM_PADRAO,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const jr = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const ligado = (v: string | undefined) => (v ?? "on").trim().toLowerCase().replace(/"/g, "") !== "off";

// deno-lint-ignore no-explicit-any
type Db = any;

/**
 * O dono: o primeiro admin ativo com o assistente no WhatsApp. Um só, de propósito: a mesma mensagem em duas conversas seria
 * aprovada duas vezes.
 */
async function lerDono(admin: Db): Promise<{ id: string; phone: string } | null> {
  const { data: donos, error: eD } = await admin.from("app_users").select("id, phone_normalized")
    .eq("role", "admin").eq("active", true).eq("ai_whatsapp_enabled", true).not("phone_normalized", "is", null)
    .order("created_at", { ascending: true }).limit(1);
  if (eD) throw new Error(`Falha ao ler o dono: ${eD.message}`);
  return donos?.[0] ? { id: donos[0].id as string, phone: donos[0].phone_normalized as string } : null;
}

/** O que a resposta mostra da régua. */
function resumoDaRegua(r: ResultadoDaRodadaDaRegua | { erro: string } | null, dry: boolean) {
  if (!r) return { desligada: true };
  if ("erro" in r) return { erro: r.erro };
  return dry
    ? { sairia: r.sairia, paradas: r.paradas, adiados: r.adiados, erros: r.erros }
    : { enviados: r.enviados.length, paradas: r.paradas.length, adiados: r.adiados.length, erros: r.erros.length };
}

servirComCors(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  // Era fail-OPEN (`if (cronSecret) { ... }`): sem o env var, a função ficava aberta.
  const recusa = verificarCronSecret(req, corsHeaders, "receivable-reminders");
  if (recusa) return recusa;

  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";
  const soRegua = url.searchParams.get("so_regua") === "1";
  const agora = new Date();
  // Janela da manhã (07:30–09:30): só a manhã pergunta. O ?dry=1 roda a qualquer hora; a rodada só da régua não pergunta nada.
  if (!dry && !soRegua && !depoisDaJanelaDaManha(agora)) return jr({ ok: true, fora_da_janela: true });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Vigia das rotinas: a rodada dos lembretes que chegou ao fim (o ?dry=1 não conta). Desligado, fora do dia útil e fora
  // da janela não registram nada (não é execução).
  const concluiu = async (b: Record<string, unknown>, ok = true, detalhe: string | null = null) => {
    await registrarRotina(admin, "receivable-reminders", { ok, detalhe });
    return jr(b);
  };
  try {
    const { data: linhas, error: eS } = await admin.from("app_settings").select("key, value");
    if (eS) throw new Error(`Falha ao ler as configurações: ${eS.message}`);
    const settings: Record<string, string> = {};
    for (const r of (linhas ?? []) as Array<{ key: string; value: unknown }>) settings[r.key] = String(r.value ?? "");
    const vencimentoLigado = ligado(settings.lembrete_vencimento_ativo);
    const promessaLigada = ligado(settings.lembrete_promessa_ativo);
    const sinalLigado = ligado(settings.lembrete_sinal_ativo);
    const reguaLigada = ligado(settings[CHAVE_DO_INTERRUPTOR_DA_REGUA]);
    if (!vencimentoLigado && !promessaLigada && !sinalLigado && !reguaLigada) return jr({ ok: true, desligado: true });
    if (soRegua && !reguaLigada) return jr({ ok: true, so_regua: true, desligado: true });
    // Modo de teste sem número: o envio iria ao cliente de verdade — nem pergunta.
    if (modoDeTesteSemNumero(settings)) return jr({ ok: false, reason: "test_mode_no_number" });

    // Dia útil pela agenda. Sem resposta do banco, não pergunta (falha fechada).
    const hoje = diaLocal(agora);
    if (!dry) {
      const { data: util, error: eU } = await admin.rpc("agenda_dia_util", { p_dia: hoje });
      if (eU) throw new Error(`agenda_dia_util(${hoje}): ${eU.message}`);
      if (util !== true) return jr({ ok: true, dia_util: false, hoje });
    }

    // A régua primeiro: manda o passo do dia sem perguntar (o "sim" foi dado ao ligar). Erro dela não segura os lembretes.
    const dono = await lerDono(admin);
    let regua: ResultadoDaRodadaDaRegua | { erro: string } | null = null;
    if (reguaLigada) {
      try {
        regua = await rodarReguas(admin, { agora, hoje, settings, dono, dry, soComHorario: soRegua });
      } catch (e) {
        regua = { erro: String((e as Error)?.message ?? e).slice(0, 500) };
      }
      const erros = "erro" in regua ? [regua.erro] : regua.erros;
      if (erros.length && !dry) {
        await logEdgeError(admin, { context: "receivable-reminders", action: "regua_cobranca", message: `régua de cobrança: ${erros.join(" | ")}`.slice(0, 1000), details: {} });
      }
      if (!dry) await registrarRotina(admin, "regua-cobranca", desfechoDaRegua(regua));
    }
    const reguaResumo = resumoDaRegua(regua, dry);
    // As rodadas das 9h, 13h e 17h: só a régua.
    if (soRegua) return jr({ ok: true, so_regua: true, dry, hoje, regua: reguaResumo });

    const diasAntes = parseInt(settings.receivable_reminder_days_before || "3", 10);
    const rodada = vencimentoLigado
      ? await proporLembretesDeVencimento(admin, { hoje, diasAntes: Number.isFinite(diasAntes) ? diasAntes : 3, agora })
      : { propostas: [], pulados: [], jaPedidas: 0, nasceramNoDia: 0 };
    const promessas = promessaLigada ? await proporLembretesDePromessa(admin, { hoje, agora }) : { propostas: [], pulados: [], jaPedidas: 0 };
    const sinais = sinalLigado ? await proporLembretesDoSinal(admin, { hoje, agora }) : { propostas: [], pulados: [], jaPedidas: 0 };
    const teste = numeroDeTesteAtivo(settings) !== null;
    if (dry) {
      return jr({
        ok: true, dry: true, hoje, regua: reguaResumo,
        propostas: rodada.propostas.map((l) => ({ conta: l.conta.id, cliente: l.nomeDoCliente, cartao: cartaoDoLembreteDeVencimento(l, { teste }) })),
        pulados: rodada.pulados,
        ja_pedidas: rodada.jaPedidas,
        nasceram_no_dia: rodada.nasceramNoDia,
        promessas: promessas.propostas.map((l) => ({ contato: l.contatoId, cliente: l.nomeDoCliente, cartao: cartaoDoLembreteDePromessa(l, { teste }) })),
        promessas_puladas: promessas.pulados,
        promessas_ja_pedidas: promessas.jaPedidas,
        sinais: sinais.propostas.map((l) => ({ ordem: l.ordem.numero, cliente: l.nomeDoCliente, cartao: cartaoDoLembreteDoSinal(l, { teste }) })),
        sinais_pulados: sinais.pulados,
        sinais_ja_pedidos: sinais.jaPedidas,
      });
    }
    for (const x of rodada.pulados) console.info(`[receivable-reminders] ${x.conta}: ${x.motivo}`);
    for (const x of promessas.pulados) console.info(`[receivable-reminders] promessa ${x.contato}: ${x.motivo}`);
    for (const x of sinais.pulados) console.info(`[receivable-reminders] sinal ${x.ordem}: ${x.motivo}`);
    // A promessa primeiro (é de hoje ou de amanhã), depois o sinal; o vencimento tem a janela de N dias.
    const todas = [...promessas.propostas, ...sinais.propostas, ...rodada.propostas];
    if (!todas.length) {
      return concluiu({
        ok: true, regua: reguaResumo, propostas: 0, pulados: rodada.pulados.length, ja_pedidas: rodada.jaPedidas, nasceram_no_dia: rodada.nasceramNoDia,
        promessas_puladas: promessas.pulados.length, promessas_ja_pedidas: promessas.jaPedidas,
        sinais_pulados: sinais.pulados.length, sinais_ja_pedidos: sinais.jaPedidas,
      });
    }

    // Quem aprova: o dono (lerDono, lido antes da régua).
    if (!dono) {
      return concluiu({ ok: true, regua: reguaResumo, sem_dono: true, propostas: todas.length }, false,
        `${todas.length} lembrete(s) sem dono habilitado no WhatsApp para aprovar`);
    }

    const sessao = await resolveOrCreateWhatsAppSession(admin, dono.phone, dono.id);
    const { data: s } = await admin.from("ai_operator_sessions").select("metadata").eq("id", sessao).maybeSingle();
    const metadata = (s?.metadata ?? {}) as Record<string, unknown>;
    // Uma pergunta por vez no WhatsApp do dono (erro na leitura = ocupado): a rodada espera a próxima.
    const conversaLigada = conversaDosComprovantesLigada(settings);
    const ocupado = await donoOcupadoParaPerguntar(admin, { phone: dono.phone, metadata, ligada: conversaLigada, agora });
    if (ocupado.ocupado) {
      return concluiu({ ok: true, regua: reguaResumo, adiado_por_pergunta: true, por: ocupado.por, propostas: todas.length, pulados: rodada.pulados.length + promessas.pulados.length + sinais.pulados.length });
    }

    const ids = await pedirSimAoDono(admin, dono, sessao, metadata, todas, {
      teste, conversaLigada, agora, ...(confirmacaoPelaOrigemLigada(settings) ? { semPin: true } : {}),
    });
    // Voz única: a rodada que perguntou fica registrada como "fica como está". Nunca lança.
    await registrarNoPortao(admin, portaoDasConfiguracoes(settings).modo, dono.phone,
      avisoDosLembretesDeVencimento(hoje, agora, ids.length, promessas.propostas.length || sinais.propostas.length
        ? `Lembretes a clientes para aprovar: ${ids.length}.`
        : `Lembretes antes do vencimento para aprovar: ${ids.length}.`), agora);
    return concluiu({
      ok: true, regua: reguaResumo, propostas: ids.length, promessas: promessas.propostas.length, sinais: sinais.propostas.length,
      pulados: rodada.pulados.length + promessas.pulados.length + sinais.pulados.length,
      ja_pedidas: rodada.jaPedidas,
    });
  } catch (e) {
    console.error("[receivable-reminders] erro", e);
    if (!dry) {
      await registrarRotina(admin, soRegua ? "regua-cobranca" : "receivable-reminders",
        { ok: false, detalhe: String((e as Error)?.message ?? e) });
    }
    return jr({ error: String((e as Error)?.message ?? e) }, 500);
  }
});

// Edge Function: email-imap — lê as caixas de e-mail da HBR a cada 10 minutos (08/10/2026).
//
// Pedido do dono (07/10): o assistente lê financeiro@ e gustavo@hbrmarine.com.br (12/11: + Gmail hbr.boats@gmail.com, imap.gmail.com com senha de app). Etapas 1+2 do
// plano (plans/marineflow-email-agente.md, agora pela rota IMAP):
//   1. espelho — traz o que chegou desde a última leitura (na primeira vez, os últimos 90 dias),
//      grava em email_messages com os anexos no bucket privado e liga o remetente ao cadastro;
//   2. triagem — só do que chegou nas últimas 48 h (o histórico não gera aviso nem gasta IA):
//      classificador em quarentena (_shared/email/triage.ts) e aviso no WhatsApp dos URGENTES,
//      no máximo 3 por dia.
//
// A caixa do dono não muda: EXAMINE (modo leitura) e BODY.PEEK (não marca como lida) — ver
// _shared/email/imap.ts. A senha vem do segredo cujo NOME está em email_accounts.secret_name.
//
// Chamadores: pg_cron (x-cron-secret). `?diagnostico=1` só conecta e conta, sem gravar nada.
//
// Voz única (secretário, Passo 4, 15/10/2026): com app_settings.voz_unica em sombra, o aviso de urgente
// que entrou na fila é registrado no portão (avisos_do_dono): golpe acorda (um por remetente, para
// sempre); urgente sem golpe vai na próxima mensagem fixa (D1, voz_unica_regras.email_sem_golpe). O que
// sai não muda. Desligado (o padrão): nada é registrado.
// (20/10/2026, P4.5) Ligada de verdade (a manhã nova e o fechamento ligado no ar): o DONO pergunta ao portão antes;
// o golpe que acorda sai com o texto do acorde (pela fila, chave aviso:<id>); o urgente sem golpe fica para a próxima
// mensagem fixa; o mesmo remetente de golpe não volta a avisar. Portão ilegível = o aviso de sempre. Outros admins com
// o canal ligado recebem o de sempre.
//
// Agenda de Produção, Fase 4 (P3, 25/10/2026): a NF-e para a HBR vira remessa no nível da nota (material_remessas_do_email,
// pelo modo_material) DEPOIS de gravar dados_extraidos — e também no ?reextrair=1. Nunca derruba a leitura (remessas.ts:
// o erro vai para app_error_logs, action agenda:remessas). `?remessas=1` relê o XML das NF-e dos últimos remessa_dias que
// ainda não viraram remessa (as extraídas antes de 25/10 não têm os itens nem a saída), até 15 por chamada.
//
// O que vence, fatia 1 (21/11/2026): o boleto lido vira CONTA A PAGAR (contas.ts → contas_a_pagar_do_email), depois de
// gravar dados_extraidos e também no ?reextrair=1. Decisão do dono: criar sozinho; nada é pago. Nunca derruba a leitura.
//
// Pacote 1, V2 (24/11/2026): a triagem que falha (o modelo fora do ar ou sem saldo) deixa de ser calada. O e-mail continua
// saindo como `notify` (esconder é pior) e a falha vai a app_error_logs (rotina-ia:triagem_email@<dia>), que a manhã das
// 07:30 lê na linha "Hoje". Só o erro técnico é gravado, nunca o texto do e-mail.
//
// Pacote 1, F1 (24/11/2026): o alerta de golpe só saía de e-mail que o modelo classificou, e parou em 12/11 com o
// provedor sem saldo. Quando a triagem por IA falha, uma regra fixa (triage.ts, golpeDeTrocaDeConta) procura no assunto
// e no corpo o pedido de troca de conta, de chave Pix ou de boleto; casou, o e-mail sai urgente com o alerta de fraude
// e segue o MESMO aviso ao dono (teto do dia, "não repetir", portão da voz única). Nada vai ao remetente. Não há
// chave de app_settings para desligar (a especificação não pede; revisão de 24/11/2026): voltar atrás = reverter o commit.
//
// Revisão do pacote 1 (24/11/2026): (1) só a regra FORTE (conta, chave Pix, dados bancários) sai urgente; a regra só
// de boleto ("segue boleto atualizado": a segunda via de todo dia) fica notify, com o motivo, e não gasta aviso;
// (2) o alerta da regra forte tem a própria cota do dia (digest.ts, cabeMaisUmAviso): os 3 avisos comuns não o barram,
// e ele também tem teto; (3) o urgente que o teto segura fica contado (urgentes_barrados) em vez de calado; (4) a
// regra roda também no e-mail de remetente que não aceita resposta e na resposta automática (triage.ts).
//
// Triagem pelo Claude do PC (12/12/2026). Decisão do dono (11/12): "tudo que for de inteligência artificial deve rodar
// pelo Claude no PC". A triagem não chama mais a OpenRouter (falhava desde 25/11, HTTP 402): o e-mail que o cabeçalho não
// resolve vira pedido na fila do PC (_shared/email/triagem-no-pc.ts) e fica notify, "Aguardando a triagem pela IA do PC",
// sem triaged_at. No fim da rodada a função espera até 45 s pelas respostas dos pedidos dela e aplica todas as prontas
// (também as das rodadas anteriores) pelo mesmo gravarTriagem: mesma trava, mesmo teto, mesmo "não repetir", mesmo portão.
// PC fora do ar: o pedido vence (6 h; 30 min com a regra forte do golpe) e o e-mail sai como na falha de antes. Sem reserva.
//
// Proposta de custo do anexo do fornecedor (item 8, 17/12/2026): no fim da rodada (e em `?custo=1`), custo.ts lê a NF-e
// XML ou o PDF de nota/orçamento do e-mail de fornecedor e monta a proposta de custo para o dono aprovar (o PDF vai ao
// Claude do PC). Chave app_settings.email_anexo_custo (desligado | sombra | ligado). Nunca derruba a leitura; nada grava
// custo nem despesa sem o "sim" do dono.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { verificarCronSecret } from "../_shared/cron-auth.ts";
import { ClienteImap, dataImap, internalDateParaIso } from "../_shared/email/imap.ts";
import { mimeParaInbound } from "../_shared/email/mime.ts";
import { applySenderRules, persistInboundEmail, storagePathFor } from "../_shared/email/store.ts";
import { matchSender, type MatchCandidate } from "../_shared/email/sender-match.ts";
import { MARCA_DA_REGRA_FIXA, prepararTriagem, type Triage, triagemProvisoria, triagemQueFalhou } from "../_shared/email/triage.ts";
import {
  type AvisoDoEmail, avisoDoJob, emailDoJob, jobsPorId, lerAssinanteDoPc, pedirTriagemAoPc, respostasParaAplicar, triagemDoJob,
} from "../_shared/email/triagem-no-pc.ts";
import { cabeMaisUmAviso } from "../_shared/email/digest.ts";
import { displaySender, normalizeAddress } from "../_shared/email/normalize.ts";
import { extrairDados, fornecedorPelaNota } from "../_shared/email/dados.ts";
import type { InboundEmail } from "../_shared/email/types.ts";
import { registrarRemessas, relerRemessas, temNotaParaEmpresa } from "./remessas.ts";
import { registrarContas, temBoleto } from "./contas.ts";
import { rodarCustoDosAnexos } from "./custo.ts";
import { avisoDoEmail } from "../_shared/uma-voz/fontes.ts";
import { textoDoGolpe } from "../_shared/uma-voz/acorde.ts";
import {
  enfileirarAcorde, falaPeloPortao, lerDonoDaVoz, lerPortao, perguntarAoPortao, PORTAO_DESLIGADO, type PortaoDaRodada, registrarParaTodos,
} from "../_shared/uma-voz/registrar.ts";
import type { Dono } from "../_shared/whatsapp/dono.ts";
import { registrarFalhaDeRotina } from "../_shared/ai/falhas-do-assistente.ts";
import { desfechoDaLeitura, desfechoDaTriagem, registrarRotina } from "../_shared/rotinas/registrar.ts";
import { extractText, getDocumentProxy } from "npm:unpdf@0.12.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGEM_PADRAO,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
const jr = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Por rodada e por caixa: o limite de CPU da função (2 s) não comporta muito mais. */
const LOTE = 20;
/** Tempo total da rodada (o teto da função é 150 s). */
const ORCAMENTO_MS = 100_000;
/** Mensagem acima disso: guarda só o cabeçalho (o corpo estouraria a memória da função). */
const MAX_BYTES_MENSAGEM = 12 * 1024 * 1024;
const MAX_BYTES_ANEXO = 20 * 1024 * 1024;
/** Só o que chegou nesse intervalo é classificado e pode virar aviso. */
const JANELA_DA_TRIAGEM_MS = 48 * 3600_000;
const BUCKET = "email-attachments";
/** PDFs lidos por rodada (boleto): a leitura gasta CPU, e o teto da função é 2 s. */
const MAX_PDFS_POR_RODADA = 4;

async function lerPdf(bytes: Uint8Array): Promise<string> {
  const doc = await getDocumentProxy(bytes);
  const { text } = await extractText(doc, { mergePages: true });
  return Array.isArray(text) ? text.join("\n") : String(text ?? "");
}

// deno-lint-ignore no-explicit-any
type Db = any;

async function candidatos(admin: Db): Promise<MatchCandidate[]> {
  const out: MatchCandidate[] = [];
  for (const [tabela, kind] of [["clients", "client"], ["suppliers", "supplier"]] as const) {
    for (let ini = 0; ini < 20000; ini += 1000) {
      const { data, error } = await admin.from(tabela).select("id, name, email").not("email", "is", null).order("id").range(ini, ini + 999);
      if (error) throw new Error(`não li ${tabela}: ${error.message}`);
      for (const r of data ?? []) out.push({ id: r.id, name: r.name, email: r.email, kind });
      if ((data ?? []).length < 1000) break;
    }
  }
  return out;
}

/** CNPJ (só dígitos) → fornecedor, para ligar o e-mail pela NF-e anexa. */
async function fornecedoresPorCnpj(admin: Db): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let ini = 0; ini < 20000; ini += 1000) {
    const { data, error } = await admin.from("suppliers").select("id, cnpj_cpf").not("cnpj_cpf", "is", null).order("id").range(ini, ini + 999);
    if (error) throw new Error(`não li suppliers: ${error.message}`);
    for (const r of data ?? []) {
      const d = String(r.cnpj_cpf ?? "").replace(/\D/g, "");
      if (d.length === 14) out.set(d, r.id);
    }
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/** Sem cadastro pelo remetente: liga pelo CNPJ do emitente da NF-e (documento identifica). */
function ligacaoPelaNota(dados: Parameters<typeof fornecedorPelaNota>[0], porCnpj: Map<string, string>) {
  const id = fornecedorPelaNota(dados, porCnpj);
  return id ? { supplier_id: id, match_confidence: 1, match_reason: "nfe_cnpj" } : {};
}

/** O começo de hoje em Brasília (o corte do teto do dia). */
function inicioDeHojeEmBrasilia(): string {
  const inicio = new Date(Date.now() - 3 * 3600_000);
  inicio.setUTCHours(0, 0, 0, 0);
  return new Date(inicio.getTime() + 3 * 3600_000).toISOString();
}

/** Urgentes já avisados hoje (Brasília), para o teto. */
async function avisadosHoje(admin: Db): Promise<number> {
  const { count } = await admin.from("email_messages").select("id", { count: "exact", head: true }).gte("alerted_at", inicioDeHojeEmBrasilia());
  return count ?? 0;
}

/**
 * (Revisão do pacote 1, 24/11/2026) Dos avisados hoje, os alertas de golpe que vieram da regra fixa forte (triage.ts:
 * o motivo traz a marca da regra e o alerta de fraude está ligado). É a cota própria deles (digest.ts, cabeMaisUmAviso).
 * Lido só quando a regra casa, não a cada rodada. Erro na leitura = 0, como em avisadosHoje: um alerta a mais é melhor
 * que um golpe calado (e a rodada segue contando o que ela mesma avisou).
 */
async function golpesDaRegraAvisadosHoje(admin: Db): Promise<number> {
  const { count } = await admin.from("email_messages").select("id", { count: "exact", head: true })
    .gte("alerted_at", inicioDeHojeEmBrasilia()).eq("triage_fraud_alert", true).like("triage_reason", `%${MARCA_DA_REGRA_FIXA}%`);
  return count ?? 0;
}

/**
 * O mesmo remetente e assunto já virou aviso nos últimos 30 dias (15/10/2026). O golpe "CONTRATO
 * 20037247643 - Advocacia Antonio Samuel da Silveira" chegou em 13 e 14/10, do mesmo endereço, e
 * foi avisado na hora duas vezes. Compara como store.ts grava (endereço em minúsculas; assunto
 * aparado e cortado em 500). Erro na leitura = não achou: um urgente repetido é melhor que um
 * golpe novo calado.
 */
async function jaAvisadoAntes(admin: Db, endereco: string | null | undefined, assunto: string | null | undefined): Promise<boolean> {
  if (!normalizeAddress(endereco)) return false;
  const gravado = assunto?.trim().slice(0, 500) || null;
  let q = admin.from("email_messages").select("id")
    .eq("from_address", normalizeAddress(endereco))
    .gte("alerted_at", new Date(Date.now() - 30 * 86400_000).toISOString());
  q = gravado === null ? q.is("subject", null) : q.eq("subject", gravado);
  const { data, error } = await q.limit(1);
  if (error) {
    console.warn("[email-imap] não conferi aviso anterior do mesmo e-mail:", error.message);
    return false;
  }
  return (data ?? []).length > 0;
}

async function avisarUrgente(
  admin: Db, conta: string, remetente: string, assunto: string | null, motivo: string | null, fraude: boolean,
  /** Voz única: o e-mail (id e endereço), as chaves do portão lidas na rodada e (ligada) o dono. */
  voz: { emailId: string; endereco: string | null; portao: PortaoDaRodada; dono?: Dono | null },
) {
  const { data: quem } = await admin.from("app_users").select("phone_normalized")
    .eq("active", true).eq("ai_whatsapp_enabled", true).in("role", ["admin"]).not("phone_normalized", "is", null);
  const texto = [
    fraude ? "🚨 *E-mail urgente — possível GOLPE*" : "📧 *E-mail urgente*",
    `De: ${remetente} (para ${conta})`,
    assunto ? `Assunto: ${assunto.slice(0, 120)}` : null,
    motivo ? `Por quê: ${motivo.slice(0, 200)}` : null,
    fraude ? "Não pague nem altere dados bancários antes de confirmar por telefone." : null,
    "Me peça \"lê o último e-mail urgente\" para ver o texto.",
  ].filter(Boolean).join("\n");
  // (16/10/2026, P4.2) O golpe vai ao portão com o texto do ACORDE; o resto, o de sempre.
  const doPortao = fraude ? textoDoGolpe({ conta, remetente, assunto }) : texto;
  const aviso = avisoDoEmail({ emailId: voz.emailId, endereco: voz.endereco ?? "", fraude }, voz.portao.regras, doPortao);
  const telefones = ((quem ?? []) as { phone_normalized: string }[]).map((u) => u.phone_normalized);
  // (20/10/2026, P4.5) voz ligada: o dono pergunta antes; só o acorde sai (pela fila, chave aviso:<id>); erro = como sempre
  const comoSempre: string[] = [];
  for (const phone of telefones) {
    if (!falaPeloPortao(voz.portao, voz.dono, phone)) {
      comoSempre.push(phone);
      continue;
    }
    const fala = await perguntarAoPortao(admin, phone, aviso);
    if (fala.acordou) await enfileirarAcorde(admin, { phone, texto: doPortao, avisoId: fala.acordou, agora: new Date(), source: "email_urgente" });
    else if (fala.manda) comoSempre.push(phone);
  }
  const rows = comoSempre.map((phone) => ({ phone_normalized: phone, message: texto, source: "email_urgente", priority: 2 }));
  if (rows.length) await admin.from("whatsapp_send_queue").insert(rows);
  // Voz única em sombra: o aviso já está na fila; registra o que o portão faria. Nunca lança. (Ligada: não registra.)
  if (rows.length && voz.portao.modo === "sombra") {
    await registrarParaTodos(admin, voz.portao.modo, rows.map((r) => r.phone_normalized), [aviso]);
  }
}

/** O que a rodada carrega para o aviso de urgente: o teto do dia, a cota do golpe e o portão da voz única. */
interface RodadaDoAviso {
  jaAvisados: number;
  golpesDaRegraHoje: number | null;
  /** (17/12/2026) A classe do erro de cada e-mail que ficou sem triagem nesta rodada: o desfecho para o vigia das rotinas. */
  falhasDaTriagem: string[];
  portao: PortaoDaRodada;
  dono: Dono | null;
}

/**
 * Grava a triagem do e-mail e, se for urgente e recente, avisa os admins. (12/12/2026) Um ponto só, usado na chegada do
 * e-mail e quando a resposta do PC volta (aplicarRespostasDoPc):
 *   · `provisoria`: o pedido está na fila do PC. Grava notify sem triaged_at e não avisa nem conta como triado;
 *   · `soSeEsperando`: a resposta do PC só grava se o e-mail ainda estiver sem triaged_at (duas rodadas juntas não
 *     gravam nem avisam duas vezes).
 */
async function gravarTriagem(
  admin: Db, rodada: RodadaDoAviso, r: Record<string, unknown>,
  p: { emailId: string; t: Triage; aviso: AvisoDoEmail; muted?: boolean; provisoria?: boolean; soSeEsperando?: boolean },
): Promise<void> {
  let t = p.t;
  const id = p.emailId;
  // (V2, 24/11/2026) a triagem que falhou deixa registro, e a manhã conta por rotina. Nunca lança. `t.falha` é só
  // a classe do erro (classe-do-erro.ts), nunca o texto dele, que pode trazer um trecho do e-mail.
  if (t.falha) await registrarFalhaDeRotina(admin, { rotina: "triagem_email", mensagem: t.falha });
  // (F1) pego pela regra fixa do golpe. Regra forte (conta, chave Pix): sai urgente abaixo, pelo mesmo caminho de
  // aviso de sempre. Regra só de boleto (revisão, 24/11/2026): fica notify, com o motivo; só é contada.
  const daRegraDoGolpe = t.golpePelaRegra?.forte === true;
  if (daRegraDoGolpe) r.golpe_pela_regra = Number(r.golpe_pela_regra ?? 0) + 1;
  else if (t.golpePelaRegra) r.boleto_pela_regra = Number(r.boleto_pela_regra ?? 0) + 1;
  if (p.aviso.sempreAvisar && t.classe === "ignore") t = { ...t, classe: "notify", motivo: "remetente marcado para sempre avisar" };
  let gravar = admin.from("email_messages").update({
    triage_class: t.classe, triage_confidence: t.confianca, triage_evidence: t.evidencia || null,
    triage_reason: t.motivo, triage_fraud_alert: t.alertaFraude, triaged_at: p.provisoria ? null : new Date().toISOString(),
    ...(p.muted === undefined ? {} : { muted: p.muted }),
  }).eq("id", id);
  if (p.soSeEsperando) gravar = gravar.is("triaged_at", null);
  const { data: gravado, error: gErr } = await gravar.select("id");
  if (p.soSeEsperando && (gErr || !(gravado ?? []).length)) return;
  // (17/12/2026) conta para o vigia das rotinas só o que esta rodada gravou (a resposta que outra rodada já aplicou, não)
  if (t.falha && !p.provisoria) rodada.falhasDaTriagem.push(t.falha);
  if (p.provisoria) {
    r.no_pc = Number(r.no_pc ?? 0) + 1;
    return;
  }
  r.triados = Number(r.triados ?? 0) + 1;
  if (p.aviso.recente && t.classe === "urgent") {
    // O teto do dia. (Revisão, 24/11/2026) O alerta de golpe da regra fixa forte tem a própria cota: os avisos
    // comuns do dia não o barram, e ele também não fica sem teto (digest.ts, cabeMaisUmAviso). O que o teto
    // segura deixa de ser calado: fica contado, e o e-mail segue urgente no banco (entra no resumo da manhã).
    if (daRegraDoGolpe) rodada.golpesDaRegraHoje ??= await golpesDaRegraAvisadosHoje(admin);
    if (!cabeMaisUmAviso({ daRegraDoGolpe, avisados: rodada.jaAvisados, golpesDaRegra: rodada.golpesDaRegraHoje ?? 0 })) {
      r.urgentes_barrados = Number(r.urgentes_barrados ?? 0) + 1;
    } else {
      // Mesmo remetente e assunto já avisado: a triagem fica gravada, o aviso não se repete.
      const repetido = await jaAvisadoAntes(admin, p.aviso.endereco, p.aviso.assunto);
      if (!repetido) {
        await avisarUrgente(admin, p.aviso.conta, p.aviso.remetente, p.aviso.assunto, t.motivo, t.alertaFraude,
          { emailId: id, endereco: p.aviso.endereco, portao: rodada.portao, dono: rodada.dono });
        await admin.from("email_messages").update({ alerted_at: new Date().toISOString() }).eq("id", id);
        rodada.jaAvisados++;
        if (daRegraDoGolpe) rodada.golpesDaRegraHoje = (rodada.golpesDaRegraHoje ?? 0) + 1;
        r.avisados = Number(r.avisados ?? 0) + 1;
      } else {
        r.urgentes_ja_avisados = Number(r.urgentes_ja_avisados ?? 0) + 1;
      }
    }
  }
}

/** Quanto a rodada espera, no fim, pelas respostas dos pedidos que ela mesma fez ao PC. */
const ESPERA_PELO_PC_MS = 45_000;
/** A espera não passa disto, contado do começo da rodada (o teto da função é 150 s). */
const TETO_DA_RODADA_MS = 125_000;
/** (17/12/2026) A proposta de custo do anexo só começa antes disto (o teto da função é 150 s). */
const TETO_DO_CUSTO_MS = 132_000;

/**
 * (12/12/2026) As respostas do PC. Primeiro espera um pouco as desta rodada (o PC costuma responder em segundos, e o
 * aviso de urgente sai na hora); depois aplica todas as que estão prontas, desta rodada e das anteriores (o PC que
 * estava desligado e respondeu depois, ou o pedido que venceu o prazo). Cada uma passa por gravarTriagem.
 */
async function aplicarRespostasDoPc(admin: Db, rodada: RodadaDoAviso, pedidos: string[], inicio: number): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = { pedidos: pedidos.length };
  const fim = Math.min(inicio + TETO_DA_RODADA_MS, Date.now() + ESPERA_PELO_PC_MS);
  let esperando = pedidos;
  while (esperando.length && Date.now() + 3000 < fim) {
    await new Promise((ok) => setTimeout(ok, 3000));
    const jobs = await jobsPorId(admin, esperando);
    esperando = jobs.filter((j) => j.status === "pending" || j.status === "processing").map((j) => j.id);
  }
  r.ainda_no_pc = esperando.length;
  for (const job of await respostasParaAplicar(admin)) {
    const t = triagemDoJob(job);
    const emailId = emailDoJob(job);
    const aviso = avisoDoJob(job);
    if (!t || !emailId || !aviso) continue;
    await gravarTriagem(admin, rodada, r, { emailId, t, aviso, soSeEsperando: true });
  }
  return r;
}

/**
 * `?reextrair=1`: e-mails já guardados com anexo e sem dados extraídos (os que entraram antes da
 * etapa 4) — relê os anexos do bucket, sem ir à caixa de novo. Até 15 por chamada.
 */
async function reextrair(admin: Db, cnpjEmpresa: string | null): Promise<Record<string, number>> {
  const porCnpj = await fornecedoresPorCnpj(admin);
  const { data: msgs, error } = await admin.from("email_messages")
    .select("id, subject, body_text, received_at, client_id, supplier_id, email_attachments(id, filename, mime_type, storage_path)")
    .eq("has_attachments", true).is("dados_extraidos", null).order("received_at", { ascending: false }).limit(15);
  if (error) throw new Error(error.message);
  let lidos = 0, comDados = 0, pdfs = 0;
  for (const m of (msgs ?? []) as any[]) {
    const anexos: InboundEmail["attachments"] = [];
    const idDoIndice: string[] = [];
    for (const a of (m.email_attachments ?? []) as any[]) {
      const ehUtil = /xml|pdf/i.test(`${a.mime_type ?? ""} ${a.filename ?? ""}`);
      let content: Uint8Array | null = null;
      if (ehUtil && a.storage_path) {
        const { data: arq } = await admin.storage.from(BUCKET).download(a.storage_path);
        if (arq) content = new Uint8Array(await arq.arrayBuffer());
      }
      anexos.push({ filename: a.filename, mimeType: a.mime_type, size: content?.length ?? null, content });
      idDoIndice.push(a.id);
    }
    const usarPdf = anexos.some((a) => a.content && (a.mimeType ?? "").includes("pdf")) && pdfs < MAX_PDFS_POR_RODADA;
    if (usarPdf) pdfs++;
    const email: InboundEmail = {
      messageId: null, inReplyTo: null, references: [], from: { name: null, address: "" }, to: [], cc: [],
      subject: m.subject, text: m.body_text, html: null, receivedAt: m.received_at, headers: {}, attachments: anexos, rawSize: null,
    };
    const dados = await extrairDados(email, cnpjEmpresa, usarPdf ? lerPdf : null);
    // {} marca "já relido, nada encontrado" (sem isso a mesma mensagem voltaria toda vez).
    const gravar = dados ? { ...dados, nfes: dados.nfes.map((n) => ({ ...n, anexo_id: idDoIndice[n.anexo_indice] ?? null })) } : {};
    const ligar = m.client_id || m.supplier_id ? {} : ligacaoPelaNota(dados, porCnpj);
    await admin.from("email_messages").update({ dados_extraidos: gravar, ...ligar }).eq("id", m.id);
    // Fase 4 (P3): a remessa da NF-e, depois de gravar (nunca lança).
    if (temNotaParaEmpresa(dados)) await registrarRemessas(admin, m.id);
    // O que vence (21/11/2026): o boleto vira conta a pagar, depois de gravar (nunca lança).
    if (temBoleto(dados)) await registrarContas(admin, m.id);
    lidos++;
    if (dados) comDados++;
  }
  return { relidos: lidos, com_dados: comDados };
}

servirComCors(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const negado = verificarCronSecret(req, corsHeaders, "email-imap");
  if (negado) return negado;

  const inicio = Date.now();
  const diagnostico = new URL(req.url).searchParams.get("diagnostico") === "1";
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const { data: contas, error: cErr } = await admin.from("email_accounts")
    .select("id, address, label, imap_host, imap_port, secret_name, history_days, imap_uidvalidity, imap_last_uid")
    .eq("active", true).not("secret_name", "is", null).not("imap_host", "is", null)
    // Mais antiga primeiro (12/11/2026): a caixa nova (Gmail hbr.boats@) lê o histórico por último, sem
    // tirar o tempo da rodada das caixas que já estão em dia.
    .order("created_at", { ascending: true });
  if (cErr) {
    if (!diagnostico) await registrarRotina(admin, "email-imap", { ok: false, detalhe: `não li as caixas: ${cErr.message}` });
    return jr({ error: `não li as caixas: ${cErr.message}` }, 500);
  }

  const { data: regras } = await admin.from("email_sender_rules").select("pattern, action");
  const { data: cfgCnpj } = await admin.from("app_settings").select("value").eq("key", "cnpj").maybeSingle();
  const cnpjEmpresa = cfgCnpj?.value ? String(cfgCnpj.value) : null;
  let pdfsLidos = 0;
  if (new URL(req.url).searchParams.get("reextrair") === "1") {
    try {
      return jr({ ok: true, ...(await reextrair(admin, cnpjEmpresa)), ms: Date.now() - inicio });
    } catch (e) {
      return jr({ error: String((e as Error)?.message ?? e) }, 500);
    }
  }
  // (17/12/2026) A proposta de custo do anexo do fornecedor, sem ir à caixa (respostas do PC, e-mails novos, avisos).
  if (new URL(req.url).searchParams.get("custo") === "1") {
    return jr({ ok: true, custo: await rodarCustoDosAnexos(admin, { lerPdf }), ms: Date.now() - inicio });
  }
  // Fase 4 (P3): as NF-e dos últimos remessa_dias que ainda não viraram remessa (repetir até "nada a reler").
  if (new URL(req.url).searchParams.get("remessas") === "1") {
    try {
      return jr({ ok: true, ...(await relerRemessas(admin, cnpjEmpresa)), ms: Date.now() - inicio });
    } catch (e) {
      return jr({ error: String((e as Error)?.message ?? e) }, 500);
    }
  }
  let cands: MatchCandidate[] | null = null;
  let porCnpj: Map<string, string> | null = null;
  const portao = diagnostico ? PORTAO_DESLIGADO : await lerPortao(admin);
  const rodada: RodadaDoAviso = {
    jaAvisados: diagnostico ? 0 : await avisadosHoje(admin),
    // (Revisão, 24/11/2026) a cota própria do alerta de golpe da regra fixa: só é lida quando a regra casa
    golpesDaRegraHoje: null,
    falhasDaTriagem: [],
    portao,
    // (20/10/2026, P4.5) o dono só é lido com a voz ligada de verdade (sombra/desligada: nada a mais)
    dono: portao.modo === "ligado" ? await lerDonoDaVoz(admin) : null,
  };
  // (12/12/2026) Triagem pelo PC: o assinante é lido só quando o primeiro e-mail precisa do modelo (undefined = não lido).
  let assinante: string | null | undefined = undefined;
  const pedidosAoPc: string[] = [];
  const resultados: Record<string, unknown>[] = [];

  for (const conta of (contas ?? []) as any[]) {
    const r: Record<string, unknown> = { caixa: conta.address, novos: 0, repetidos: 0, triados: 0, avisados: 0, erros: 0 };
    resultados.push(r);
    const senha = Deno.env.get(String(conta.secret_name));
    if (!senha) {
      r.erro = `segredo ${conta.secret_name} não cadastrado`;
      await admin.from("email_accounts").update({ last_sync_at: new Date().toISOString(), last_sync_status: "error", last_sync_message: String(r.erro) }).eq("id", conta.id);
      continue;
    }
    let cli: ClienteImap | null = null;
    try {
      cli = await ClienteImap.conectar(conta.imap_host, conta.imap_port ?? 993);
      await cli.login(conta.address, senha);
      const caixa = await cli.examinar("INBOX");
      r.na_caixa = caixa.existem;

      // Primeira leitura (ou caixa renumerada): os últimos N dias. Depois: só UIDs novos.
      const renumerada = conta.imap_uidvalidity != null && caixa.uidValidity != null && Number(conta.imap_uidvalidity) !== caixa.uidValidity;
      const ultimo = renumerada ? null : (conta.imap_last_uid != null ? Number(conta.imap_last_uid) : null);
      const uids = ultimo == null
        ? await cli.buscarUids(`SINCE ${dataImap(new Date(Date.now() - (conta.history_days ?? 90) * 86400_000))}`)
        : (await cli.buscarUids(`UID ${ultimo + 1}:*`)).filter((u) => u > ultimo);
      r.pendentes = uids.length;
      if (diagnostico) { r.uidvalidity = caixa.uidValidity; continue; }

      cands ??= await candidatos(admin);
      porCnpj ??= await fornecedoresPorCnpj(admin);
      let cursor = ultimo;
      for (const uid of uids.slice(0, LOTE)) {
        if (Date.now() - inicio > ORCAMENTO_MS) { r.parou = "tempo da rodada"; break; }
        const meta = await cli.tamanho(uid);
        const grande = (meta.tamanho ?? 0) > MAX_BYTES_MENSAGEM;
        const bruto = await cli.baixar(uid, grande);
        if (!bruto) { cursor = uid; continue; }
        const email = await mimeParaInbound(bruto, { recebidoEmFallback: internalDateParaIso(meta.internalDate), tamanho: meta.tamanho });
        if (grande) email.attachments = [];

        const match = matchSender(email.from.address, email.from.name, cands);
        const salvo = await persistInboundEmail(admin, email, conta.id, match);
        if (salvo.status === "duplicate") { r.repetidos = Number(r.repetidos) + 1; cursor = uid; continue; }
        if (salvo.status === "error") throw new Error(`gravar e-mail UID ${uid}: ${salvo.error}`);
        r.novos = Number(r.novos) + 1;
        const id = salvo.messageId!;
        await admin.from("email_messages").update({ imap_uid: uid, imap_uidvalidity: caixa.uidValidity }).eq("id", id);

        // Anexos no bucket privado, no caminho que a linha já registrou.
        for (const [i, a] of email.attachments.entries()) {
          if (!a.content || a.content.length > MAX_BYTES_ANEXO) continue;
          const { error: upErr } = await admin.storage.from(BUCKET)
            .upload(storagePathFor(id, a.filename, i), a.content, { contentType: a.mimeType ?? "application/octet-stream", upsert: true });
          if (upErr) console.warn("[email-imap] anexo não subiu:", upErr.message);
        }

        // Etapa 4 (08/10/2026): NF-e anexa e boleto, conferidos por DV. Só informa — a NF-e aparece
        // em Entrada de Mercadoria › "Notas recebidas por e-mail"; nada vira lançamento sozinho.
        try {
          const temPdf = email.attachments.some((a) => (a.mimeType ?? "").includes("pdf"));
          const usarPdf = temPdf && pdfsLidos < MAX_PDFS_POR_RODADA;
          if (usarPdf) pdfsLidos++;
          const dados = await extrairDados(email, cnpjEmpresa, usarPdf ? lerPdf : null);
          if (dados) {
            const { data: linhas } = await admin.from("email_attachments").select("id, storage_path").eq("message_id", id);
            const idPorCaminho = new Map(((linhas ?? []) as { id: string; storage_path: string }[]).map((l) => [l.storage_path, l.id]));
            const nfes = dados.nfes.map((n) => ({
              ...n,
              anexo_id: idPorCaminho.get(storagePathFor(id, email.attachments[n.anexo_indice]?.filename ?? null, n.anexo_indice)) ?? null,
            }));
            const ligar = match ? {} : ligacaoPelaNota(dados, porCnpj);
            await admin.from("email_messages").update({ dados_extraidos: { ...dados, nfes }, ...ligar }).eq("id", id);
            // Fase 4 (P3): a NF-e para a HBR vira remessa no nível da nota, DEPOIS de gravar (nunca lança: a leitura segue).
            if (temNotaParaEmpresa(dados)) await registrarRemessas(admin, id);
            // O que vence (21/11/2026): o boleto vira conta a pagar (contas_a_pagar_do_email decide: liga à conta que já
            // existe, não recria a cancelada, não cria o que parece pago). Nunca lança: a leitura segue.
            if (temBoleto(dados)) await registrarContas(admin, id);
          }
        } catch (e) {
          console.warn("[email-imap] extração de NF-e/boleto falhou:", (e as Error)?.message ?? e);
        }

        // Triagem só do que é recente: o histórico entra calado.
        const recente = Date.now() - new Date(email.receivedAt).getTime() < JANELA_DA_TRIAGEM_MS;
        const regra = applySenderRules(email.from.address, (regras ?? []) as { pattern: string; action: string }[]);
        if (recente || regra) {
          const aviso: AvisoDoEmail = {
            conta: conta.address, remetente: match?.name ?? displaySender(email.from), assunto: email.subject ?? null,
            endereco: normalizeAddress(email.from.address), recente, sempreAvisar: regra === "always_notify",
          };
          const silenciado = regra === "ignore_always";
          let t: Triage;
          let provisoria = false;
          if (silenciado) {
            t = { classe: "ignore", confianca: 1, evidencia: "", motivo: "remetente silenciado", alertaFraude: false, rebaixada: false, deterministica: true };
          } else {
            // (12/12/2026) O cabeçalho resolve sozinho; senão o e-mail vira pedido ao Claude do PC (triagem-no-pc.ts),
            // sem reserva da OpenRouter. O pedido que não entra na fila sai como falha, com a regra fixa do golpe.
            const preparo = prepararTriagem(email);
            if ("pronta" in preparo) {
              t = preparo.pronta;
            } else {
              if (assinante === undefined) assinante = await lerAssinanteDoPc(admin);
              const pedido = await pedirTriagemAoPc(admin, { emailId: id, pedido: preparo.pedido, assinante, aviso });
              if ("jobId" in pedido) {
                pedidosAoPc.push(pedido.jobId);
                t = triagemProvisoria();
                provisoria = true;
              } else {
                t = triagemQueFalhou(pedido.falha, preparo.pedido.golpe);
              }
            }
          }
          await gravarTriagem(admin, rodada, r, { emailId: id, t, aviso, muted: silenciado, provisoria });
        }
        cursor = uid;
        // Cursor gravado a cada mensagem: se a rodada cair no meio, a próxima continua daqui.
        await admin.from("email_accounts").update({ imap_last_uid: cursor, imap_uidvalidity: caixa.uidValidity }).eq("id", conta.id);
      }
      if (cursor != null && cursor !== ultimo) {
        await admin.from("email_accounts").update({ imap_last_uid: cursor, imap_uidvalidity: caixa.uidValidity }).eq("id", conta.id);
      } else if (ultimo == null && uids.length === 0) {
        // Primeira leitura sem nada nos últimos dias: o cursor parte do maior UID que existe.
        const todos = await cli.buscarUids("ALL");
        if (todos.length) await admin.from("email_accounts").update({ imap_last_uid: todos[todos.length - 1], imap_uidvalidity: caixa.uidValidity }).eq("id", conta.id);
      }
      r.faltam = Math.max(0, uids.length - LOTE);
      await admin.from("email_accounts").update({
        last_sync_at: new Date().toISOString(), last_sync_status: "ok",
        last_sync_message: `${r.novos} novo(s)${Number(r.faltam) ? ` · faltam ${r.faltam} (continua na próxima rodada)` : ""}`,
      }).eq("id", conta.id);
    } catch (e) {
      r.erros = Number(r.erros) + 1;
      r.erro = String((e as Error)?.message ?? e).slice(0, 300);
      await admin.from("email_accounts").update({ last_sync_at: new Date().toISOString(), last_sync_status: "error", last_sync_message: String(r.erro) }).eq("id", conta.id);
    } finally {
      await cli?.sair();
    }
  }

  // (12/12/2026) As respostas do Claude do PC: as desta rodada (espera curta) e as que ficaram das anteriores.
  let pc: Record<string, unknown> | null = null;
  if (!diagnostico) {
    try {
      pc = await aplicarRespostasDoPc(admin, rodada, pedidosAoPc, inicio);
    } catch (e) {
      pc = { erro: String((e as Error)?.message ?? e).slice(0, 300) };
    }
  }

  // (17/12/2026) Vigia das rotinas: a leitura das caixas e a triagem dizem como foi a rodada (nunca lança; o que a
  // rodada fez não muda). A triagem que falha em todo e-mail aparece aqui mesmo com a função respondendo 200.
  if (!diagnostico) {
    await registrarRotina(admin, "email-imap", desfechoDaLeitura(resultados));
    const triados = resultados.reduce((s, x) => s + Number(x.triados ?? 0), 0) + Number(pc?.triados ?? 0);
    await registrarRotina(admin, "triagem-email",
      desfechoDaTriagem({ falhas: rodada.falhasDaTriagem, triados, erroDoPc: pc?.erro }),
      { triados, sem_triagem: rodada.falhasDaTriagem.length, no_pc: Number(pc?.ainda_no_pc ?? 0) });
  }
  // (17/12/2026) A proposta de custo do anexo do fornecedor. Nunca lança; com a rodada perto do teto (150 s), fica para a
  // próxima (o que ela faz é pequeno: leituras, no máximo 2 PDFs e a linha da proposta).
  let custo: Record<string, unknown> | null = null;
  if (!diagnostico && Date.now() - inicio < TETO_DO_CUSTO_MS) custo = await rodarCustoDosAnexos(admin, { lerPdf });

  const comErro = resultados.filter((x) => x.erro);
  return jr({ ok: comErro.length === 0, diagnostico, resultados, pc, custo, ms: Date.now() - inicio },comErro.length && comErro.length === resultados.length ? 502 : 200);
});

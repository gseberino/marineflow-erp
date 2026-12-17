// Edge Function: banking-sync
//
// Puxa o extrato das conexões cadastradas (Open Finance via Pluggy/Meu Pluggy) e grava em
// bank_transactions. Não concilia nada — só traz o dado; casar com o financeiro é trabalho
// da banking-reconcile.
//
// Chamadores: o painel (botão "Sincronizar agora", com JWT) e o cron diário (x-cron-secret).
// Por isso verify_jwt=false no config.toml, com a checagem feita aqui dentro.
//
// A janela de busca é deliberadamente sobreposta ao que já foi importado: banco às vezes
// disponibiliza lançamento com atraso, e perder transação é muito pior que reprocessar —
// o id do provedor em bank_ref_id impede duplicata. Quando o próprio provedor troca o id da
// mesma transação (29/09/2026), a regra de reenvio por conteúdo evita a linha em dobro.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  pluggyAuth, fetchItem, fetchAccounts, fetchTransactions, fetchBills, listItems, listarWebhooks, criarWebhook,
  mapTransaction, accountSourceType, motivoDeCreditoEmCartao,
} from "../_shared/banking/pluggy.ts";
import { guardarCartao } from "../_shared/banking/cartao.ts";
import {
  JANELA_INICIAL_DIAS, inicioDaBusca, mudancasDoProvedor, transacaoMaisRecente, type EstadoDaLinha,
} from "../_shared/banking/janela-de-busca.ts";
import { type LinhaDoExtrato, type LinhaGuardada, separarReenvios } from "../_shared/banking/reenvio.ts";
import { avisoDeFalhas, gravarEmLotes, type ResultadoDaGravacao } from "../_shared/banking/gravar-em-lotes.ts";
import { eventosQueFaltam, semToken } from "../_shared/banking/aviso-do-pluggy.ts";
import { ORIGEM_PADRAO, servirComCors } from "../_shared/cors.ts";
import { desfechoDoExtrato, registrarRotina } from "../_shared/rotinas/registrar.ts";

type DbClient = SupabaseClient<any, "public", any>;

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGEM_PADRAO,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jr(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// A janela (quantos dias para trás, a sobreposição, o cartão) mora em
// _shared/banking/janela-de-busca.ts — com o porquê do defeito de 27/09/2026.

/** Quantas transações já importadas a sincronização atualiza por vez (pendente → lançada). */
const LOTE_DE_ATUALIZACAO = 400;

function diasAtras(dias: number): string {
  return new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);
}

interface SyncBody {
  /** Sincroniza só esta conexão; sem isso, todas as ativas. */
  connection_id?: string;
  /** Ignora a janela incremental e varre o período inteiro. */
  full?: boolean;
  /**
   * `list_items` não sincroniza nada: só mostra o que as credenciais enxergam.
   * `backfill` rebusca o período e ATUALIZA o que já está gravado, em vez de só inserir o
   * que falta — é o único jeito de preencher campos que passaram a ser lidos depois.
   * `registrar_aviso` cadastra no Pluggy o aviso (webhook) de "fui ao banco" que faz o extrato
   * entrar sozinho (06/10/2026) — só o administrador.
   */
  action?: "sync" | "list_items" | "backfill" | "registrar_aviso";
}

servirComCors(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jr({ error: "method_not_allowed" }, 405);

  const admin: DbClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const cronSecret = req.headers.get("x-cron-secret");
  const isCron = !!cronSecret && cronSecret === Deno.env.get("CRON_SECRET");
  let userId: string | null = null;
  if (!isCron) {
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    if (!token) return jr({ error: "unauthorized" }, 401);
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) return jr({ error: "unauthorized" }, 401);
    userId = data.user.id;
  }

  const body: SyncBody = await req.json().catch(() => ({}));
  // (17/12/2026) Vigia das rotinas: só a sincronização do cron (todas as conexões, janela normal) diz como foi. O botão
  // do painel, o list_items, o backfill e o cadastro do aviso não contam. Registrar nunca lança nem muda a resposta.
  const daRotina = isCron && (body.action ?? "sync") === "sync" && !body.connection_id && !body.full;

  const clientId = Deno.env.get("PLUGGY_CLIENT_ID");
  const clientSecret = Deno.env.get("PLUGGY_CLIENT_SECRET");
  if (!clientId || !clientSecret) {
    if (daRotina) await registrarRotina(admin, "banking-sync", { ok: false, detalhe: "provedor sem credenciais nos secrets" });
    return jr({ error: "provider_not_configured", detail: "PLUGGY_CLIENT_ID/SECRET ausentes nos secrets." }, 500);
  }

  try {
    // Descobrir o Item ID sem sair do sistema: o código não existe em lugar nenhum do
    // banco, só dentro do painel do provedor, e errar a aplicação de origem é o tropeço
    // mais comum. Aqui a própria integração diz o que ela consegue ver.
    if (body.action === "list_items") {
      const apiKey = await pluggyAuth(clientId, clientSecret);
      const { itens, erro: erroLista } = await listItems(apiKey);
      const { data: jaCadastrados } = await admin
        .from("bank_connections")
        .select("external_id");
      const cadastrados = new Set((jaCadastrados || []).map((c: any) => c.external_id));
      return jr({
        ok: true,
        itens: itens.map((i) => ({ ...i, ja_cadastrado: cadastrados.has(i.id) })),
        erro_listagem: erroLista,
        // Prefixo do CLIENT_ID em uso, para comparar com a aplicação aberta no painel do
        // provedor. É identificador, não segredo — e sem ele não há como saber a QUAL
        // aplicação o sistema está conectado quando a lista volta vazia.
        client_id_prefixo: clientId.slice(0, 8),
      });
    }

    // Cadastra o aviso "fui ao banco" no Pluggy (06/10/2026). Mexe na conta do Pluggy: só admin
    // (ou o servidor). O token do endereço é o segredo PLUGGY_WEBHOOK_TOKEN e não volta na resposta.
    if (body.action === "registrar_aviso") {
      if (!isCron) {
        const { data: u } = await admin.from("app_users").select("role").eq("id", userId).maybeSingle();
        if (u?.role !== "admin") return jr({ error: "forbidden", detail: "Só o administrador cadastra o aviso do Pluggy." }, 403);
      }
      const tokenDoAviso = Deno.env.get("PLUGGY_WEBHOOK_TOKEN");
      if (!tokenDoAviso) return jr({ error: "not_configured", detail: "PLUGGY_WEBHOOK_TOKEN ausente nos secrets." }, 500);
      const endereco = `${Deno.env.get("SUPABASE_URL")}/functions/v1/pluggy-webhook?token=${encodeURIComponent(tokenDoAviso)}`;
      const apiKey = await pluggyAuth(clientId, clientSecret);
      const existentes = await listarWebhooks(apiKey);
      const faltam = eventosQueFaltam(existentes, endereco);
      for (const ev of faltam) await criarWebhook(apiKey, ev, endereco);
      return jr({
        ok: true,
        endereco: semToken(endereco),
        cadastrados: faltam,
        ja_existiam: existentes.map((w) => ({ event: w.event, url: semToken(w.url) })),
      });
    }

    let q = admin.from("bank_connections").select("*").eq("active", true).eq("provider", "pluggy");
    if (body.connection_id) q = q.eq("id", body.connection_id);
    const { data: conexoes, error: connErr } = await q;
    if (connErr) throw connErr;

    if (!conexoes || conexoes.length === 0) {
      if (daRotina) await registrarRotina(admin, "banking-sync", desfechoDoExtrato([]));
      return jr({
        ok: true,
        message: "Nenhuma conexão bancária cadastrada.",
        resultados: [],
      });
    }

    const apiKey = await pluggyAuth(clientId, clientSecret);
    const resultados: Array<Record<string, unknown>> = [];

    for (const conexao of conexoes) {
      const resultado = body.action === "backfill"
        ? await preencherIdentificacao(admin, apiKey, conexao)
        : await sincronizarConexao(admin, apiKey, conexao, !!body.full);
      resultados.push(resultado);
    }

    if (body.action === "backfill") {
      const atualizadas = resultados.reduce((s, r) => s + Number(r.atualizadas ?? 0), 0);
      const jaCompletas = resultados.reduce((s, r) => s + Number(r.ja_completas ?? 0), 0);
      const comErro = resultados.filter((r) => r.status === "error").length;

      // "0 preenchidas" é ambíguo: pode ser que já estivesse tudo certo, ou que nada tenha
      // funcionado. Quem lê precisa saber qual dos dois, senão clica de novo achando que
      // falhou — ou desiste achando que o recurso não serve.
      const message = comErro > 0
        ? `${atualizadas} preenchida(s) · ${comErro} conexão(ões) com erro`
        : atualizadas > 0
          ? `${atualizadas} transação(ões) ganharam identificação nova`
          : jaCompletas > 0
            ? `Nada a preencher: as ${jaCompletas} transações verificadas já tinham tudo que o banco informa`
            : "O provedor não devolveu identificação para nenhuma transação deste período";

      return jr({ ok: comErro === 0, message, atualizadas, ja_completas: jaCompletas, resultados });
    }

    const importadas = resultados.reduce((s, r) => s + Number(r.importadas ?? 0), 0);
    const comErro = resultados.filter((r) => r.status === "error").length;

    // Chegou transação nova: o motor do extrato (finance-review) roda JÁ, no fundo — não só às
    // 06:10/15:10. Sem isso, um Pix anotado à mão esperava até a rodada seguinte para casar com
    // a linha do banco (caso real do dono, 06/10/2026: o Pix ao Roberto das 18:06 só entraria no
    // dia seguinte). Rodar a mais é inofensivo: o motor só olha o que está sem proposta.
    if (importadas > 0) dispararMotorDoExtrato();
    if (daRotina) await registrarRotina(admin, "banking-sync", desfechoDoExtrato(resultados), { importadas, conexoes: resultados.length });

    return jr({
      ok: comErro === 0,
      message: `${importadas} transação(ões) nova(s)` + (comErro ? ` · ${comErro} conexão(ões) com erro` : ""),
      resultados,
    });
  } catch (e) {
    console.error("[banking-sync] erro:", e);
    if (daRotina) await registrarRotina(admin, "banking-sync", { ok: false, detalhe: String((e as Error)?.message ?? e) });
    return jr({ error: "unexpected_error", detail: String((e as Error)?.message ?? e) }, 500);
  }
});

/**
 * Pede ao finance-review a rodada de propostas, sem prender a resposta da sincronização (o motor
 * pode levar até 2 min). Mesma credencial do agendamento (x-cron-secret). Falha aqui não derruba
 * a sincronização: a rodada agendada pega o que ficar.
 */
function dispararMotorDoExtrato(): void {
  const url = Deno.env.get("SUPABASE_URL");
  const segredo = Deno.env.get("CRON_SECRET");
  if (!url || !segredo) return;
  const rodada = fetch(`${url}/functions/v1/finance-review`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-cron-secret": segredo },
    body: JSON.stringify({ action: "generate" }),
  }).then((r) => r.body?.cancel()).catch((e) => console.error("[banking-sync] motor do extrato não rodou:", e));
  const waitUntil = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil;
  if (typeof waitUntil === "function") waitUntil(rodada);
}

/**
 * Rebusca o extrato e preenche os campos de identificação no que JÁ está gravado.
 *
 * A sincronização normal só INSERE: o dedupe por `bank_ref_id` barra tudo que já existe,
 * então transação importada antes de um campo passar a ser lido fica sem ele para sempre.
 * Foi o que aconteceu com banco, agência, conta, meio de pagamento e estabelecimento —
 * 1.971 lançamentos vazios porque a leitura só começou depois deles.
 *
 * Só toca em coluna que está NULA. Nada que o gestor tenha corrigido à mão é sobrescrito,
 * e rodar duas vezes não desfaz nada.
 */
/**
 * Colunas que o backfill pode preencher — todas de IDENTIFICAÇÃO.
 *
 * Valor, data e sentido ficam fora de propósito: corrigi-los aqui reescreveria em silêncio
 * lançamento que o gestor já conferiu. A lista virou constante porque ela cresce a cada
 * campo novo que passamos a ler, e o `if` por campo já tinha deixado quatro de fora.
 */
const PREENCHIVEIS = [
  "counterparty_bank", "counterparty_branch", "counterparty_account",
  "payment_method", "payment_reason", "merchant_name", "merchant_document",
  "installment_label", "counterparty_name", "counterparty_document",
  "payee_mcc", "card_last_digits", "bill_id", "provider_category",
  "merchant_category", "tx_status", "authentication_code",
  "receiver_reference_id", "provider_account_id", "pix_end_to_end_id",
] as const;

/**
 * Confere o saldo do provedor contra o que as transações explicam.
 *
 * É o controle que os ERPs chamam de *proof of completeness*, e ele responde a pergunta
 * que nenhuma outra verificação responde: **falta alguma transação?** Um lançamento
 * perdido na sincronização não deixa buraco visível — ele simplesmente não existe para o
 * sistema, e o sistema não tem como saber o que não recebeu. O saldo é a única testemunha
 * externa: se o banco diz que sobrou X e a soma das transações explica Y, a diferença é
 * exatamente o que falta.
 *
 * Grava sempre, feche ou não. A série de conferências é o que mostra se a integração
 * degradou — uma que fecha hoje e não fecha amanhã diz mais que qualquer alerta isolado.
 */
/**
 * Open Finance D4: saldo do banco × soma das transações, SEM depender do "saldo após a
 * transação" (o C6 via Pluggy não manda esse campo, e a conferência acima ficou muda
 * desde 08/08). Fixa uma linha de base por conexão na primeira passagem e, depois, espera
 * que base + soma(transações efetivadas até hoje) = saldo do banco. Lançamento que deixou
 * de entrar aparece como diferença — e a diferença não some sozinha na sincronização
 * seguinte, o que é exatamente o que se quer de um verificador.
 */
async function conferirSaldoAcumulado(admin: DbClient, conexao: any, conta: any): Promise<void> {
  try {
    const saldoProvedor = Number(conta?.balance);
    if (!Number.isFinite(saldoProvedor)) return;
    const hoje = new Date().toISOString().slice(0, 10);
    const { data: agg, error } = await admin.rpc("soma_transacoes_conexao", { p_conexao: conexao.id, p_ate: hoje });
    if (error) throw error;
    const linha = Array.isArray(agg) ? agg[0] : agg;
    const soma = Number(linha?.soma ?? 0);
    const quantidade = Number(linha?.quantidade ?? 0);

    if (conexao.saldo_base == null) {
      const base = Number((saldoProvedor - soma).toFixed(2));
      await admin.from("bank_connections").update({ saldo_base: base, saldo_base_em: hoje }).eq("id", conexao.id);
      await admin.from("bank_balance_checks").insert({
        bank_connection_id: conexao.id,
        saldo_do_provedor: saldoProvedor,
        saldo_calculado: saldoProvedor,
        diferenca: 0,
        transacoes_no_periodo: quantidade,
        fecha: true,
        observacao: `Linha de base fixada em ${hoje}: saldo do banco ${saldoProvedor.toFixed(2)} − soma das transações ${soma.toFixed(2)} = base ${base.toFixed(2)}.`,
      });
      return;
    }

    const esperado = Number((Number(conexao.saldo_base) + soma).toFixed(2));
    const diferenca = Number((saldoProvedor - esperado).toFixed(2));
    const fecha = Math.abs(diferenca) < 0.05;
    await admin.from("bank_balance_checks").insert({
      bank_connection_id: conexao.id,
      saldo_do_provedor: saldoProvedor,
      saldo_calculado: esperado,
      diferenca,
      transacoes_no_periodo: quantidade,
      fecha,
      observacao: fecha
        ? "Base + soma das transações = saldo do banco."
        : `Base (${Number(conexao.saldo_base).toFixed(2)}, de ${conexao.saldo_base_em}) + soma das transações até hoje (${soma.toFixed(2)}) = ${esperado.toFixed(2)}, mas o banco mostra ${saldoProvedor.toFixed(2)}. Diferença ${diferenca.toFixed(2)}: pode faltar lançamento, ou entrou um fora da janela.`,
    });
  } catch (e) {
    console.warn("[banking-sync] conferência acumulada falhou (ignorada):", (e as Error)?.message ?? e);
  }
}

async function conferirSaldo(
  admin: DbClient,
  conexaoId: string,
  conta: any,
  transacoes: any[],
): Promise<void> {
  try {
    const saldoProvedor = Number(conta?.balance);
    if (!Number.isFinite(saldoProvedor)) return;

    // A transação mais recente traz o saldo APÓS ela — é o ponto de comparação honesto.
    //
    // `!= null` explícito, e não `Number.isFinite(Number(x))`: `Number(null)` é ZERO, e
    // zero é finito. Com aquele filtro, transação SEM saldo passava e virava saldo zero —
    // e a conferência acusava diferença igual ao saldo inteiro da conta, sempre. Três
    // alarmes falsos gravados antes de eu perceber. Verificador que grita sem motivo é
    // pior que verificador nenhum: ensina a ignorar o aviso.
    const comSaldo = transacoes
      .filter((t) => t?.balance != null && Number.isFinite(Number(t.balance)))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    // Sem nenhuma transação com saldo, não há o que conferir. Gravar "não fecha" aqui
    // seria transformar ausência de dado em acusação.
    if (!comSaldo) return;

    const saldoCalculado = Number(comSaldo.balance);
    const diferenca = Number((saldoProvedor - saldoCalculado).toFixed(2));
    // Um centavo de arredondamento não é falta de transação.
    const fecha = Math.abs(diferenca) < 0.05;

    await admin.from("bank_balance_checks").insert({
      bank_connection_id: conexaoId,
      saldo_do_provedor: saldoProvedor,
      saldo_calculado: saldoCalculado,
      diferenca,
      transacoes_no_periodo: transacoes.length,
      fecha,
      observacao: fecha
        ? null
        : "Saldo da conta não bate com o saldo após a última transação — pode faltar lançamento na janela sincronizada",
    });
  } catch { /* conferência é diagnóstico: nunca derruba a sincronização */ }
}

/**
 * Guarda o payload cru de algumas transações, para descobrir onde está o EndToEndId.
 *
 * O motor casa transação com cobrança pelo EndToEndId — único no SPI, prova irrefutável —
 * e o campo está vazio em 2.141 linhas, o que deixa INERTE a camada de certeza da
 * conciliação. Sem ver o payload real não dá para saber se o provedor manda em outro
 * campo, se aquela instituição não manda, ou se o método não vem escrito "PIX". Quarenta
 * amostras respondem isso; adivinhar, não.
 *
 * Falha em silêncio de propósito: isto é diagnóstico, não pode derrubar a sincronização.
 */
const TETO_DE_AMOSTRAS = 40;

/**
 * Quantas linhas o backfill grava por chamada.
 *
 * Edge function tem orçamento de recursos por invocação. Sem teto, mil escritas seguidas
 * voltam a encostar no limite — foi assim que o "Completar identificação" morreu com 546.
 * O que sobra volta na chamada seguinte, e a tela repete até zerar.
 */
const LOTE_BACKFILL = 400;

/**
 * Escolhe as amostras EM MEMÓRIA e grava uma vez só, no fim.
 *
 * A primeira versão consultava a contagem e gravava a cada transação — 2.141 idas ao
 * banco só para decidir se valia guardar mais uma amostra. A função morreu com 546 aos 78
 * segundos, e o "Completar identificação" parou de funcionar. Diagnóstico que derruba a
 * operação que ele diagnostica é pior que não ter diagnóstico nenhum.
 */
function ehCandidataAAmostra(tx: any): boolean {
  if (!tx?.paymentData) return false;
  return /PIX/i.test(JSON.stringify(tx.paymentData) + String(tx.description ?? ""));
}

/**
 * Amostras do "DEBITO DE CARTAO" — decisão do dono de 26/09/2026 (resposta 19).
 *
 * O C6 escreve só "DEBITO DE CARTAO" na compra no débito: o extrato não diz a loja, e o
 * sistema não tem como classificar sem perguntar. A pergunta é se o provedor manda a loja em
 * ALGUM campo (merchant, paymentData, descriptionRaw…) que o mapeamento ainda não lê. Três
 * payloads crus respondem isso. Cota própria: a das amostras de Pix (40) já está cheia.
 */
const TETO_DE_AMOSTRAS_DE_DEBITO = 3;

function ehDebitoSemLoja(tx: any): boolean {
  return /DEBITO DE CART/i.test(String(tx?.description ?? "").normalize("NFD").replace(/[̀-ͯ]/g, ""));
}

async function gravarAmostrasDeDebito(
  admin: DbClient,
  candidatas: Array<{ bank_ref_id: string; source_type: string; payload: unknown }>,
): Promise<void> {
  if (candidatas.length === 0) return;
  try {
    const { count } = await admin
      .from("pluggy_amostra_payload")
      .select("id", { count: "exact", head: true })
      .ilike("payload->>description", "DEBITO DE CART%");
    const espaco = TETO_DE_AMOSTRAS_DE_DEBITO - (count ?? 0);
    if (espaco <= 0) return;
    await admin.from("pluggy_amostra_payload")
      .upsert(candidatas.slice(0, espaco), { onConflict: "bank_ref_id" });
  } catch { /* diagnóstico nunca derruba a sincronização */ }
}

async function gravarAmostras(
  admin: DbClient,
  candidatas: Array<{ bank_ref_id: string; source_type: string; payload: unknown }>,
): Promise<void> {
  if (candidatas.length === 0) return;
  try {
    const { count } = await admin
      .from("pluggy_amostra_payload")
      .select("id", { count: "exact", head: true });
    const espaco = TETO_DE_AMOSTRAS - (count ?? 0);
    if (espaco <= 0) return;
    await admin.from("pluggy_amostra_payload")
      .upsert(candidatas.slice(0, espaco), { onConflict: "bank_ref_id" });
  } catch { /* diagnóstico nunca derruba a sincronização */ }
}

async function preencherIdentificacao(
  admin: DbClient,
  apiKey: string,
  conexao: any,
): Promise<Record<string, unknown>> {
  const rotulo = conexao.label as string;
  try {
    const contas = await fetchAccounts(apiKey, conexao.external_id);

    /**
     * O que JÁ está gravado, lido de uma vez.
     *
     * A versão anterior consultava o banco uma vez por transação para descobrir quais
     * colunas estavam vazias — 2.141 leituras, mais 2.141 escritas, mais as consultas de
     * amostra. A função morreu com 546 aos 78 segundos. Uma leitura só resolve: o que
     * decide o que gravar é a comparação, e ela pode acontecer em memória.
     */
    const existentes = new Map<string, Record<string, unknown>>();
    for (let de = 0; ; de += 1000) {
      // SEM filtrar por conexão, de propósito.
      //
      // 149 transações têm `bank_connection_id` nulo — vieram por importação de OFX, antes
      // de existir conexão. Filtrar por conexão as deixaria de fora em silêncio: elas
      // simplesmente nunca seriam preenchidas, e nada indicaria isso. O `bank_ref_id` é o
      // id do provedor e não se repete (conferido: zero duplicatas), então casar por ele
      // alcança todas.
      const { data, error } = await admin
        .from("bank_transactions")
        .select(`id, bank_ref_id, ${PREENCHIVEIS.join(", ")}`)
        .not("bank_ref_id", "is", null)
        .order("id")
        .range(de, de + 999);
      if (error) throw error;
      const linhas = (data ?? []) as any[];
      for (const l of linhas) if (l.bank_ref_id) existentes.set(String(l.bank_ref_id), l);
      if (linhas.length < 1000) break;
    }

    const amostras: Array<{ bank_ref_id: string; source_type: string; payload: unknown }> = [];
    const amostrasDeDebito: Array<{ bank_ref_id: string; source_type: string; payload: unknown }> = [];
    const aGravar: Array<{ id: string; campos: Record<string, unknown> }> = [];
    let semNovidade = 0;

    for (const conta of contas) {
      const origem = accountSourceType(conta);
      const transacoes = await fetchTransactions(apiKey, conta.id, diasAtras(JANELA_INICIAL_DIAS));

      for (const t of transacoes) {
        if (amostras.length < TETO_DE_AMOSTRAS && ehCandidataAAmostra(t)) {
          amostras.push({ bank_ref_id: t.id, source_type: origem, payload: t });
        }
        if (amostrasDeDebito.length < TETO_DE_AMOSTRAS_DE_DEBITO && ehDebitoSemLoja(t)) {
          amostrasDeDebito.push({ bank_ref_id: t.id, source_type: origem, payload: t });
        }

        const atual = existentes.get(String(t.id));
        if (!atual) continue;

        // Só o que é identificação, e só onde está VAZIO. Valor, data e sentido ficam de
        // fora de propósito: corrigi-los aqui reescreveria em silêncio lançamento que o
        // gestor já conferiu.
        const linha = mapTransaction(t, origem);
        const campos: Record<string, unknown> = {};
        for (const k of PREENCHIVEIS) {
          const v = (linha as any)[k];
          if (v === null || v === undefined || v === "") continue;
          if (atual[k] == null) campos[k] = v;
        }

        if (Object.keys(campos).length === 0) { semNovidade++; continue; }
        aGravar.push({ id: String(atual.id), campos });
      }
    }

    await gravarAmostras(admin, amostras);
    await gravarAmostrasDeDebito(admin, amostrasDeDebito);

    // Teto por chamada: mesmo com a leitura resolvida, mil escritas seguidas voltariam a
    // encostar no limite. O que sobra volta na próxima — a tela repete até zerar.
    const lote = aGravar.slice(0, LOTE_BACKFILL);
    let atualizadas = 0;
    for (const { id, campos } of lote) {
      const { error } = await admin.from("bank_transactions").update(campos).eq("id", id);
      if (!error) atualizadas++;
    }
    const restantes = aGravar.length - lote.length;

    return {
      conexao: rotulo,
      status: "ok",
      atualizadas,
      restantes,
      ja_completas: semNovidade,
      amostras_colhidas: amostras.length,
      amostras_de_debito: amostrasDeDebito.length,
      mensagem: atualizadas > 0
        ? `${atualizadas} lançamento(s) ganharam identificação`
          + (restantes > 0 ? ` · faltam ${restantes}` : "")
        : "Nada a preencher — o provedor não devolveu identificação nova",
    };
  } catch (e) {
    return {
      conexao: rotulo,
      status: "error",
      atualizadas: 0,
      mensagem: String((e as Error)?.message ?? e),
    };
  }
}

async function sincronizarConexao(
  admin: DbClient,
  apiKey: string,
  conexao: any,
  full: boolean,
): Promise<Record<string, unknown>> {
  const rotulo = conexao.label as string;
  try {
    // O estado do item revela consentimento expirado ou login quebrado — casos em que a
    // coleta pararia em silêncio se ninguém olhasse.
    const item = await fetchItem(apiKey, conexao.external_id);
    const statusItem = String(item?.status ?? "").toUpperCase();
    if (statusItem === "LOGIN_ERROR" || statusItem === "WAITING_USER_INPUT") {
      const msg = statusItem === "LOGIN_ERROR"
        ? "A conexão com o banco caiu. Reconecte esta conta no meu.pluggy.ai."
        : "O banco está pedindo confirmação. Abra o meu.pluggy.ai e conclua a autorização.";
      await registrarResultado(admin, conexao.id, "error", msg, 0, null);
      return { conexao: rotulo, status: "error", mensagem: msg, importadas: 0 };
    }

    const contas = await fetchAccounts(apiKey, conexao.external_id);
    if (contas.length === 0) {
      const msg = "Nenhuma conta encontrada nesta conexão.";
      await registrarResultado(admin, conexao.id, "error", msg, 0, null);
      return { conexao: rotulo, status: "error", mensagem: msg, importadas: 0 };
    }

    // A data guardada nunca empurra a busca para o futuro (parcela futura do cartão), e a
    // conexão com cartão volta mais: compra de cartão entra no provedor semanas depois.
    const hoje = new Date().toISOString().slice(0, 10);
    const desde = inicioDaBusca(conexao.last_transaction_date, hoje, {
      completa: full,
      temCartao: contas.some((c: any) => accountSourceType(c) === "credit_card"),
    });

    let importadas = 0;
    let jaExistiam = 0;
    let atualizadas = 0;
    let valorMudou = 0;
    let reenvios = 0;
    let provaveis = 0;
    let duplicatasDevolvidas = 0;
    const naoGravadas: ResultadoDaGravacao["falhas"] = [];
    const datasQueChegaram: string[] = [];

    // Saúde da conexão, gravada a cada sincronização: consentimento de Open Finance vence
    // em 12 meses e o item cai por MFA ou troca de senha. Sem isso a conexão morre calada
    // e o gestor descobre no fechamento, com o período já perdido.
    // E a idade real do dado (06/10/2026): quando o Pluggy foi ao banco e quando volta. O MeuPluggy
    // vai uma vez por dia; sem isto, "atualizado agora" parecia "tem a compra de agora".
    await admin.from("bank_connections").update({
      provider_status: statusItem || null,
      consent_expires_at: (item as any)?.consentExpiresAt
        ?? (item as any)?.consent?.expiresAt ?? null,
      provider_updated_at: (item as any)?.lastUpdatedAt ?? null,
      provider_next_sync_at: (item as any)?.nextAutoSyncAt ?? null,
    }).eq("id", conexao.id);

    for (const conta of contas) {
      const origem = accountSourceType(conta);
      const transacoes = await fetchTransactions(apiKey, conta.id, desde);
      await conferirSaldo(admin, conexao.id, conta, transacoes);
      await gravarAmostrasDeDebito(admin, transacoes.filter(ehDebitoSemLoja).slice(0, TETO_DE_AMOSTRAS_DE_DEBITO)
        .map((t: any) => ({ bank_ref_id: t.id, source_type: accountSourceType(conta), payload: t })));

      // A conferência acumulada (base + soma das transações = saldo do banco) roda DEPOIS de
      // gravar o que chegou agora. Antes ela rodava antes: em 25/09 às 18h a base do C6 foi
      // fixada e, um instante depois, entraram 3 Pix (+2.070, −110, −100) — a base ficou
      // R$ 1.860 acima do certo e a diferença não sumiria sozinha.
      gravar: {
        if (transacoes.length === 0) break gravar;

        const linhas = transacoes.map((t) => {
          const linha = mapTransaction(t, origem);
          // Crédito em fatura de cartão já entra resolvido: nunca é receita e só polui a
          // fila. Ver `motivoDeCreditoEmCartao` para o porquê de ser uma regra estrutural,
          // e não uma lista de exceções.
          const ignorar = motivoDeCreditoEmCartao(linha.source_type, linha.transaction_type, linha.description);
          return {
            ...linha,
            bank_connection_id: conexao.id,
            reconciled: !!ignorar,
            dismissed_reason: ignorar,
            // Sair da fila na importação também deixa rastro: sem tipo, essas linhas não
            // apareceriam no livro das ignoradas nem teriam como voltar.
            dismissed_kind: ignorar ? "mecanica_cartao" : null,
            dismissed_at: ignorar ? new Date().toISOString() : null,
          };
        });

        for (const linha of linhas) datasQueChegaram.push(linha.transaction_date);

        // Descarta o que já está no banco antes de inserir. O índice único por
        // (bank_ref_id, source_type) é a rede de segurança; esta consulta evita depender
        // dela e permite contar quantas eram realmente novas.
        const refs = linhas.map((l) => l.bank_ref_id);
        const existentes = new Map<string, EstadoDaLinha & { id: string; amount: number; dismissed_kind: string | null }>();
        for (let i = 0; i < refs.length; i += 200) {
          const { data, error } = await admin
            .from("bank_transactions")
            .select("id, bank_ref_id, tx_status, bill_id, installment_label, amount, dismissed_kind")
            .in("bank_ref_id", refs.slice(i, i + 200));
          if (error) throw error;
          for (const r of (data || []) as any[]) if (r.bank_ref_id) existentes.set(String(r.bank_ref_id), r);
        }
        // Diagnóstico: o banco ainda devolve uma linha que já foi marcada como duplicata? Se sim,
        // ele manda as duas versões e a regra de reenvio não teria como separar.
        for (const l of linhas) if (existentes.get(l.bank_ref_id)?.dismissed_kind === "duplicata") duplicatasDevolvidas++;

        // Do que já estava, atualiza o que o banco mudou: a compra "pendente" que ele lançou,
        // com a fatura e a parcela. Antes a sincronização só inseria, e a pendente ficava
        // pendente para sempre — fora da fila e do fluxo. Valor não muda sozinho: só conta.
        for (const l of linhas) {
          const atual = existentes.get(l.bank_ref_id);
          if (!atual) continue;
          if (Math.abs(Number(atual.amount) - Number(l.amount)) >= 0.01) valorMudou++;
          if (atualizadas >= LOTE_DE_ATUALIZACAO) continue;
          const patch = mudancasDoProvedor(atual, l);
          if (Object.keys(patch).length === 0) continue;
          const { error } = await admin.from("bank_transactions").update(patch).eq("id", atual.id);
          if (error) throw error;
          atualizadas++;
        }

        const deCodigoNovo = linhas.filter((l) => !existentes.has(l.bank_ref_id));
        jaExistiam += linhas.length - deCodigoNovo.length;
        if (deCodigoNovo.length === 0) break gravar;

        // O banco às vezes reenvia a mesma transação com outro código (29/09/2026: 9 em dobro).
        // A regra conta pelo conteúdo e não mexe em repetição legítima: _shared/banking/reenvio.ts.
        const guardadas = await guardadasDoMesmoConteudo(admin, conta.id, deCodigoNovo);
        const separadas = separarReenvios(linhas, deCodigoNovo, guardadas);
        for (const { linha, guardada } of separadas.reenvios) {
          const patch = { bank_ref_id: linha.bank_ref_id, ...mudancasDoProvedor(guardada, linha) };
          const { error } = await admin.from("bank_transactions").update(patch).eq("id", guardada.id);
          if (error) throw error;
          reenvios++;
        }
        // Cópia a mais de uma linha já importada: grava (nada se perde), mas fora da fila, como
        // as 9 de 29/09 foram marcadas à mão. Se for compra de verdade, volta em Extrato › Fora da fila.
        const agora = new Date().toISOString();
        const novas = [
          ...separadas.reais,
          ...separadas.provaveis.map(({ linha }) => ({
            ...linha,
            reconciled: true,
            dismissed_kind: "duplicata",
            dismissed_at: agora,
            dismissed_reason:
              `Provável reenvio do banco: igual a uma linha de ${linha.transaction_date.split("-").reverse().join("/")} já importada ` +
              "(mesmo valor, descrição e conta), com outro código. Se for uma compra de verdade, devolva à fila (Extrato › Fora da fila).",
          })),
        ];
        provaveis += separadas.provaveis.length;
        if (novas.length === 0) break gravar;

        // Lote que falha é refeito linha a linha: uma linha ruim não derruba as outras 199.
        const gravacao = await gravarEmLotes(novas, async (lote) => await admin.from("bank_transactions").insert(lote));
        importadas += gravacao.gravadas;
        jaExistiam += gravacao.jaExistiam;
        naoGravadas.push(...gravacao.falhas);
      }

      if (origem === "bank") await conferirSaldoAcumulado(admin, conexao, conta);
      // (24/11/2026) Cartão: guarda o que o banco diz da conta de crédito (saldo, vencimento, mínimo, limite) e as
      // faturas emitidas. Depois do extrato; nunca lança e a leitura das faturas tem prazo (10 s): se ela falhar ou
      // demorar, as compras já estão gravadas e a sincronização segue.
      if (origem === "credit_card") {
        await guardarCartao(admin, conexao.id, conta, (contaId) => fetchBills(apiKey, contaId), (item as any)?.lastUpdatedAt);
      }
    }

    const base = importadas > 0
      ? `${importadas} transação(ões) nova(s)`
      : jaExistiam > 0 ? "Nada novo — tudo já estava importado" : "Sem movimentação no período";
    const mensagem = [
      base,
      atualizadas > 0 ? `${atualizadas} atualizada(s) pelo banco (pendente → lançada, fatura, parcela)` : null,
      valorMudou > 0 ? `${valorMudou} com valor diferente no banco (não alterado — confira)` : null,
      reenvios > 0 ? `${reenvios} reenviada(s) pelo banco com código novo (reconhecidas, não entraram em dobro)` : null,
      provaveis > 0 ? `${provaveis} cópia(s) de linha já importada, marcada(s) como duplicata (se alguma for compra de verdade, devolva em Extrato › Fora da fila)` : null,
      avisoDeFalhas(naoGravadas),
    ].filter(Boolean).join(" · ");
    if (naoGravadas.length > 0) console.error("[banking-sync] linhas não gravadas", rotulo, naoGravadas.slice(0, 5));
    // Com linha de fora, a data guardada não anda: a próxima busca volta à mesma janela e tenta
    // de novo (as que entraram agora são reconhecidas e não duplicam).
    const dataMaisRecente = transacaoMaisRecente(conexao.last_transaction_date, naoGravadas.length > 0 ? [] : datasQueChegaram, hoje);

    await registrarResultado(admin, conexao.id, "ok", mensagem, importadas, dataMaisRecente);
    return {
      conexao: rotulo, status: "ok", mensagem, importadas, ja_existiam: jaExistiam, atualizadas,
      valor_mudou: valorMudou, reenvios, provaveis_reenvios: provaveis, duplicatas_ainda_devolvidas: duplicatasDevolvidas,
    };
  } catch (e) {
    let msg = String((e as Error)?.message ?? e).slice(0, 300);

    // "item not found" é o erro mais enganoso desta integração: o código está certo no
    // painel, mas pertence a OUTRA aplicação — e as credenciais aqui são de uma só. Sem
    // dizer isso, a pessoa fica reconferindo o código à toa. Então mostramos exatamente
    // quais itens estas credenciais enxergam.
    if (msg.includes("404") || msg.toUpperCase().includes("ITEM_NOT_FOUND")) {
      const { itens: visiveis, erro: erroVisiveis } = await listItems(apiKey);
      msg = erroVisiveis
        ? `Nao consegui listar as conexoes para comparar (${erroVisiveis}). O Item ID informado nao foi encontrado nesta aplicacao.`
        : visiveis.length === 0
        ? "As credenciais configuradas não enxergam nenhuma conexão. Confira se o CLIENT_ID/CLIENT_SECRET são da MESMA aplicação onde você autorizou o conector MeuPluggy."
        : `Este Item ID não pertence à aplicação configurada. As conexões visíveis com estas credenciais são: ${
            visiveis.map((i) => `${i.connector} (${i.id})`).join(" · ")
          }. Cadastre um destes, ou troque as credenciais para as da aplicação onde este item foi criado.`;
    }

    console.error(`[banking-sync] falha em ${rotulo}:`, e);
    await registrarResultado(admin, conexao.id, "error", msg, 0, null);
    return { conexao: rotulo, status: "error", mensagem: msg, importadas: 0 };
  }
}

/**
 * As linhas já gravadas da conta com a mesma data e o mesmo valor das de código novo (fora as
 * marcadas como duplicata). A comparação do conteúdo completo é feita em separarReenvios.
 * Paginado: o PostgREST corta em 1.000 linhas sem avisar.
 */
async function guardadasDoMesmoConteudo(
  admin: DbClient,
  contaId: string,
  novas: LinhaDoExtrato[],
): Promise<Array<LinhaGuardada & EstadoDaLinha>> {
  const datas = [...new Set(novas.map((l) => String(l.transaction_date).slice(0, 10)))];
  const valores = [...new Set(novas.map((l) => Math.abs(Number(l.amount) || 0)))];
  const saida: Array<LinhaGuardada & EstadoDaLinha> = [];
  for (let i = 0; i < datas.length; i += 50) {
    for (let de = 0; ; de += 1000) {
      const { data, error } = await admin
        .from("bank_transactions")
        .select("id, bank_ref_id, transaction_date, amount, transaction_type, description, installment_label, card_last_digits, provider_account_id, tx_status, bill_id")
        .eq("provider_account_id", contaId)
        .eq("provider", "pluggy")
        .in("transaction_date", datas.slice(i, i + 50))
        .in("amount", valores)
        .or("dismissed_kind.is.null,dismissed_kind.neq.duplicata")
        .order("id")
        .range(de, de + 999);
      if (error) throw error;
      saida.push(...((data || []) as any[]));
      if (!data || data.length < 1000) break;
    }
  }
  return saida;
}

async function registrarResultado(
  admin: DbClient,
  connectionId: string,
  status: "ok" | "error",
  mensagem: string,
  importadas: number,
  dataMaisRecente: string | null,
) {
  const patch: Record<string, unknown> = {
    last_sync_status: status,
    last_sync_message: mensagem,
    last_sync_imported: importadas,
  };
  // `last_synced_at` só avança quando deu certo: é o marcador de "até quando eu confio
  // neste extrato", e mexer nele num erro esconderia justamente a falha.
  if (status === "ok") {
    patch.last_synced_at = new Date().toISOString();
    if (dataMaisRecente) patch.last_transaction_date = dataMaisRecente;
  }
  await admin.from("bank_connections").update(patch).eq("id", connectionId);
}

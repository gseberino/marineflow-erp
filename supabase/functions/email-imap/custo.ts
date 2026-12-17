// Proposta de custo do anexo do fornecedor, a parte que roda na rodada do email-imap (item 8, 17/12/2026).
//
// No fim de cada rodada (depois das respostas da triagem) e em `?custo=1`, rodarCustoDosAnexos, nesta ordem:
//   1. as respostas do Claude do PC: a proposta 'aguardando_o_pc' cujo job terminou vira 'aguardando_o_dono' (ou
//      'sem_proposta'); o job que falhou ou venceu o prazo (24 h, _ai_gateway_reap) vira 'falhou' com a classe do erro.
//      Nenhum pedido é refeito: PC fora do ar = espera até o prazo, e só (sem laço);
//   2. os e-mails novos: de fornecedor (supplier_id), com anexo, dos últimos 3 dias e ainda sem proposta. A NF-e XML
//      vira proposta na hora (sem IA); o PDF tem o texto lido aqui (unpdf, no máximo MAX_PDFS_POR_RODADA por rodada:
//      o teto de CPU da função é 2 s) e vai ao PC; o resto fica registrado (ilegível, sem proposta) com o motivo;
//   3. com a chave em 'ligado', o aviso curto ao dono de cada proposta pronta (o portão da voz única guarda para a
//      próxima mensagem fixa). Em 'sombra', a proposta fica pronta e marcada aviso='sombra' (nunca avisada depois).
//
// Nunca lança: a leitura do e-mail não pode cair por causa do custo. O erro vai a app_error_logs (context email-imap,
// action custo:anexo). Nada aqui grava custo, despesa ou conta: só a linha da proposta.

import { logEdgeError } from "../_shared/log-error.ts";
import type { LerPdf } from "../_shared/email/dados.ts";
import {
  type AnexoDoEmail, avisoDaProposta, CHAVE_DO_MODO, type DadosJaExtraidos, documentoDaNfe, documentoDaResposta,
  type DocumentoDoFornecedor, escolherAnexo, JANELA_DOS_EMAILS_MS, lerModoDoCusto, linhaDoPedidoDeLeitura, type ModoDoCusto,
  textoDoAviso, textoLegivel,
} from "../_shared/email/anexo-custo.ts";
import { montarProposta, type PropostaMontada } from "../_shared/email/proposta-de-custo.ts";
import { lerAssinanteDoPc } from "../_shared/email/triagem-no-pc.ts";
import { classeDoJobDoPc, FALHA_NO_PC, RESPOSTA_INVALIDA, SEM_ASSINANTE_PARA_O_PC } from "../_shared/ai/classe-do-erro.ts";
import { enfileirarAcorde, falaPeloPortao, lerPortao, perguntarAoPortao, registrarParaTodos } from "../_shared/uma-voz/registrar.ts";
import { donoDoWhatsApp } from "../_shared/whatsapp/dono.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

const BUCKET = "email-attachments";
export const MAX_PDFS_POR_RODADA = 2;
/** Uma rodada que caiu deixa a proposta 'na_fila': a próxima tenta de novo depois disto, até MAX_TENTATIVAS. */
export const ESPERA_DA_FILA_MS = 10 * 60_000;
export const MAX_TENTATIVAS = 3;
const AVISOS_POR_RODADA = 5;

export interface DepsDoCusto {
  lerPdf: LerPdf;
  agora?: () => number;
  /** Baixa o anexo do bucket (o teste injeta). null = não achou. */
  baixar?: (caminho: string) => Promise<Uint8Array | null>;
}

/** O modo da chave. Erro de leitura = desligado. */
export async function modoDoCusto(admin: Db): Promise<ModoDoCusto> {
  try {
    const { data, error } = await admin.from("app_settings").select("value").eq("key", CHAVE_DO_MODO).maybeSingle();
    if (error) return "desligado";
    return lerModoDoCusto(data?.value);
  } catch {
    return "desligado";
  }
}

async function registrarErro(admin: Db, mensagem: string, details: Record<string, unknown>, e?: unknown) {
  await logEdgeError(admin, { context: "email-imap", action: "custo:anexo", level: "error", message: mensagem.slice(0, 500), details, error: e });
}

function baixador(admin: Db): (caminho: string) => Promise<Uint8Array | null> {
  return async (caminho) => {
    const { data, error } = await admin.storage.from(BUCKET).download(caminho);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  };
}

function decodificarXml(bytes: Uint8Array): string {
  const cabeca = new TextDecoder("ascii").decode(bytes.slice(0, 200));
  const declarado = /encoding=["']([^"']+)["']/i.exec(cabeca)?.[1] ?? "utf-8";
  return new TextDecoder(/8859|latin/i.test(declarado) ? "iso-8859-1" : "utf-8").decode(bytes);
}

/** Atualiza a proposta (sempre com atualizado_em). `deStatus`: só se ainda estiver nesse status. */
async function atualizar(admin: Db, id: string, campos: Record<string, unknown>, deStatus?: string): Promise<boolean> {
  let q = admin.from("propostas_de_custo").update({ ...campos, atualizado_em: new Date().toISOString() }).eq("id", id);
  if (deStatus) q = q.eq("status", deStatus);
  const { data, error } = await q.select("id");
  if (error) throw new Error(`proposta ${id}: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * Os campos da proposta pronta a partir do documento e do casamento (pura). Boleto e "outro" não viram proposta; sem
 * itens também não. Em sombra, o aviso já nasce 'sombra' (nunca sai depois, nem se a chave for ligada).
 */
export function camposDaPropostaPronta(doc: DocumentoDoFornecedor, montada: PropostaMontada | null, modo: ModoDoCusto): Record<string, unknown> {
  const documento = {
    numero: doc.numero, data: doc.data, validade: doc.validade, prazo_entrega: doc.prazo_entrega,
    condicao_pagamento: doc.condicao_pagamento, frete: doc.frete, impostos: doc.impostos, desconto: doc.desconto,
    total: doc.total, referencia_os: doc.referencia_os, fornecedor_nome: doc.fornecedor_nome, fornecedor_cnpj: doc.fornecedor_cnpj,
  };
  const base = { tipo_documento: doc.tipo, documento, total: doc.total };
  if (doc.tipo === "boleto" || doc.tipo === "outro") return { ...base, status: "sem_proposta", motivo: `documento_${doc.tipo}` };
  if (!doc.itens.length || !montada) return { ...base, status: "sem_proposta", motivo: "sem_itens" };
  return {
    ...base,
    status: "aguardando_o_dono",
    motivo: null,
    itens: montada.itens,
    alertas: montada.alertas,
    total: montada.total,
    os_sugerida_id: montada.os_sugerida_id,
    os_motivo: montada.os_motivo,
    aviso: modo === "sombra" ? "sombra" : null,
  };
}

// ─── 1. As respostas do PC ────────────────────────────────────────────────────────────────────────────────────────

export async function aplicarLeiturasDoPc(admin: Db, modo: ModoDoCusto, agora: number): Promise<Record<string, number>> {
  const r = { prontas: 0, sem_proposta: 0, falharam: 0, esperando: 0 };
  const { data: props, error } = await admin.from("propostas_de_custo").select("id, supplier_id, job_id")
    .eq("status", "aguardando_o_pc").order("criado_em", { ascending: true }).limit(20);
  if (error) throw new Error(`propostas esperando o PC: ${error.message}`);
  const lista = (props ?? []) as Array<{ id: string; supplier_id: string | null; job_id: string | null }>;
  if (!lista.length) return r;
  const ids = lista.map((p) => p.job_id).filter((x): x is string => !!x);
  const jobs = new Map<string, { status: string; error_code: string | null; response: unknown }>();
  if (ids.length) {
    const { data, error: jErr } = await admin.from("ai_jobs").select("id, status, error_code, response").in("id", ids);
    if (jErr) throw new Error(`jobs do PC: ${jErr.message}`);
    for (const j of (data ?? []) as Array<{ id: string; status: string; error_code: string | null; response: unknown }>) jobs.set(j.id, j);
  }
  for (const p of lista) {
    const job = p.job_id ? jobs.get(p.job_id) : undefined;
    if (!job) {
      // o job sumiu (ou nunca existiu): não há o que esperar
      if (await atualizar(admin, p.id, { status: "falhou", motivo: FALHA_NO_PC }, "aguardando_o_pc")) r.falharam++;
      continue;
    }
    if (job.status === "pending" || job.status === "processing") {
      r.esperando++;
      continue;
    }
    if (job.status !== "completed") {
      if (await atualizar(admin, p.id, { status: "falhou", motivo: classeDoJobDoPc(job.status, job.error_code) }, "aguardando_o_pc")) r.falharam++;
      continue;
    }
    const resposta = job.response && typeof job.response === "object" ? (job.response as Record<string, unknown>).data : null;
    const doc = documentoDaResposta(resposta);
    if (!doc) {
      if (await atualizar(admin, p.id, { status: "falhou", motivo: RESPOSTA_INVALIDA }, "aguardando_o_pc")) r.falharam++;
      continue;
    }
    try {
      const montada = doc.itens.length && doc.tipo !== "boleto" && doc.tipo !== "outro"
        ? await montarProposta(admin, { supplierId: p.supplier_id, doc, agora })
        : null;
      const campos = camposDaPropostaPronta(doc, montada, modo);
      if (await atualizar(admin, p.id, campos, "aguardando_o_pc")) {
        if (campos.status === "aguardando_o_dono") r.prontas++;
        else r.sem_proposta++;
      }
    } catch (e) {
      // o cadastro não leu: a proposta continua esperando e a próxima rodada monta de novo (o job já respondeu)
      await registrarErro(admin, `proposta de custo ${p.id}: ${(e as Error)?.message ?? e}`, { proposta_id: p.id }, e);
    }
  }
  return r;
}

// ─── 2. Os e-mails novos ──────────────────────────────────────────────────────────────────────────────────────────

interface EmailCandidato {
  id: string;
  subject: string | null;
  supplier_id: string;
  received_at: string;
  dados_extraidos: DadosJaExtraidos | null;
  suppliers: { name: string | null } | Array<{ name: string | null }> | null;
  email_attachments: AnexoDoEmail[] | null;
}

const nomeDoFornecedor = (e: { suppliers: EmailCandidato["suppliers"] }) => {
  const s = Array.isArray(e.suppliers) ? e.suppliers[0] : e.suppliers;
  return s?.name ?? null;
};

export async function abrirPropostas(admin: Db, modo: ModoDoCusto, deps: Required<DepsDoCusto>): Promise<Record<string, number>> {
  const r = { abertas: 0, prontas: 0, no_pc: 0, ilegiveis: 0, sem_proposta: 0, falharam: 0, pdfs: 0 };
  const agora = deps.agora();
  const { data: emails, error } = await admin.from("email_messages")
    .select("id, subject, supplier_id, received_at, dados_extraidos, suppliers(name), email_attachments(id, filename, mime_type, size_bytes, storage_path, kind)")
    .not("supplier_id", "is", null).eq("has_attachments", true)
    .gte("received_at", new Date(agora - JANELA_DOS_EMAILS_MS).toISOString())
    .order("received_at", { ascending: true }).limit(30);
  if (error) throw new Error(`e-mails de fornecedor: ${error.message}`);
  const lista = (emails ?? []) as EmailCandidato[];
  if (!lista.length) return r;
  const { data: existentes, error: pErr } = await admin.from("propostas_de_custo").select("id, email_message_id, status, tentativas, atualizado_em")
    .in("email_message_id", lista.map((e) => e.id));
  if (pErr) throw new Error(`propostas existentes: ${pErr.message}`);
  const jaTem = new Map(((existentes ?? []) as Array<{ id: string; email_message_id: string; status: string; tentativas: number; atualizado_em: string }>)
    .map((p) => [p.email_message_id, p]));
  let assinante: string | null | undefined = undefined;

  for (const e of lista) {
    const escolha = escolherAnexo(e.dados_extraidos, e.email_attachments ?? []);
    if ("origem" in escolha && escolha.origem === "pdf" && r.pdfs >= MAX_PDFS_POR_RODADA) continue; // fica para a próxima rodada

    // a proposta: nova, ou a 'na_fila' de uma rodada que caiu
    let id: string;
    const antiga = jaTem.get(e.id);
    if (antiga) {
      const presa = antiga.status === "na_fila" && agora - Date.parse(antiga.atualizado_em) > ESPERA_DA_FILA_MS;
      if (!presa) continue;
      if (antiga.tentativas >= MAX_TENTATIVAS) {
        // três rodadas caíram nesta proposta: desiste (sem laço), com o motivo
        if (await atualizar(admin, antiga.id, { status: "falhou", motivo: "tentativas_esgotadas" }, "na_fila")) r.falharam++;
        continue;
      }
      if (!(await atualizar(admin, antiga.id, { tentativas: antiga.tentativas + 1 }, "na_fila"))) continue;
      id = antiga.id;
    } else {
      const { data: nova, error: iErr } = await admin.from("propostas_de_custo")
        .insert({ email_message_id: e.id, supplier_id: e.supplier_id, modo: modo === "ligado" ? "ligado" : "sombra", status: "na_fila", tentativas: 1 })
        .select("id").maybeSingle();
      if (iErr) {
        if (String(iErr.code) === "23505") continue; // outra rodada pegou
        throw new Error(`nova proposta: ${iErr.message}`);
      }
      if (!nova?.id) continue;
      id = String(nova.id);
      r.abertas++;
    }

    try {
      if ("nada" in escolha) {
        await atualizar(admin, id, { status: "sem_proposta", motivo: escolha.nada }, "na_fila");
        r.sem_proposta++;
        continue;
      }
      if ("ilegivel" in escolha) {
        await atualizar(admin, id, {
          status: "ilegivel", motivo: escolha.ilegivel, anexo_id: escolha.anexo.id,
          origem: escolha.ilegivel === "imagem_sem_leitor" ? "imagem" : "pdf",
        }, "na_fila");
        r.ilegiveis++;
        continue;
      }
      const anexo = escolha.anexo;
      if (escolha.origem === "pdf") r.pdfs++;
      const bytes = anexo.storage_path ? await deps.baixar(anexo.storage_path) : null;
      if (!bytes) {
        await atualizar(admin, id, { status: "ilegivel", motivo: "anexo_sumiu", anexo_id: anexo.id, origem: escolha.origem }, "na_fila");
        r.ilegiveis++;
        continue;
      }
      if (escolha.origem === "xml") {
        const doc = documentoDaNfe(decodificarXml(bytes));
        if (!doc) {
          await atualizar(admin, id, { status: "ilegivel", motivo: "xml_nao_abriu", anexo_id: anexo.id, origem: "xml" }, "na_fila");
          r.ilegiveis++;
          continue;
        }
        const montada = doc.itens.length ? await montarProposta(admin, { supplierId: e.supplier_id, doc, agora }) : null;
        const campos = camposDaPropostaPronta(doc, montada, modo);
        await atualizar(admin, id, { ...campos, anexo_id: anexo.id, origem: "xml" }, "na_fila");
        if (campos.status === "aguardando_o_dono") r.prontas++;
        else r.sem_proposta++;
        continue;
      }
      // PDF: o texto aqui, a leitura no PC
      let texto = "";
      try {
        texto = await deps.lerPdf(bytes);
      } catch {
        await atualizar(admin, id, { status: "ilegivel", motivo: "pdf_nao_abriu", anexo_id: anexo.id, origem: "pdf" }, "na_fila");
        r.ilegiveis++;
        continue;
      }
      if (!textoLegivel(texto)) {
        await atualizar(admin, id, { status: "ilegivel", motivo: "pdf_sem_texto", anexo_id: anexo.id, origem: "pdf" }, "na_fila");
        r.ilegiveis++;
        continue;
      }
      if (assinante === undefined) assinante = await lerAssinanteDoPc(admin);
      if (!assinante) {
        await atualizar(admin, id, { status: "falhou", motivo: SEM_ASSINANTE_PARA_O_PC, anexo_id: anexo.id, origem: "pdf" }, "na_fila");
        r.falharam++;
        continue;
      }
      const linha = linhaDoPedidoDeLeitura({
        propostaId: id, emailId: e.id, texto, assunto: e.subject, remetente: nomeDoFornecedor(e) ?? "", assinante, agora,
      });
      const { data: job, error: jErr } = await admin.from("ai_jobs").insert(linha).select("id").single();
      if (jErr || !job?.id) {
        await atualizar(admin, id, { status: "falhou", motivo: FALHA_NO_PC, anexo_id: anexo.id, origem: "pdf" }, "na_fila");
        r.falharam++;
        continue;
      }
      await atualizar(admin, id, { status: "aguardando_o_pc", job_id: String(job.id), anexo_id: anexo.id, origem: "pdf" }, "na_fila");
      r.no_pc++;
    } catch (err) {
      // fica 'na_fila': a próxima rodada tenta de novo (até MAX_TENTATIVAS)
      await registrarErro(admin, `proposta de custo do e-mail ${e.id}: ${(err as Error)?.message ?? err}`, { email_message_id: e.id, proposta_id: id }, err);
    }
  }
  return r;
}

// ─── 3. O aviso ao dono ───────────────────────────────────────────────────────────────────────────────────────────

/** Só com a chave em 'ligado'. Um aviso por proposta, pelo portão da voz única (guardado para a próxima fixa). */
export async function avisarPropostas(admin: Db): Promise<Record<string, number>> {
  const r = { guardados: 0, enviados: 0, falharam: 0 };
  const { data, error } = await admin.from("propostas_de_custo")
    .select("id, numero, email_message_id, supplier_id, tipo_documento, documento, itens, total, suppliers(name)")
    .eq("status", "aguardando_o_dono").is("aviso", null).order("criado_em", { ascending: true }).limit(AVISOS_POR_RODADA);
  if (error) throw new Error(`propostas a avisar: ${error.message}`);
  const lista = (data ?? []) as Array<{
    id: string; numero: number; email_message_id: string; supplier_id: string | null; tipo_documento: string | null;
    documento: { numero?: string | null } | null; itens: unknown[]; total: number | null; suppliers: EmailCandidato["suppliers"];
  }>;
  if (!lista.length) return r;
  const dono = await donoDoWhatsApp(admin).catch(() => null);
  const portao = await lerPortao(admin);
  for (const p of lista) {
    const texto = textoDoAviso({
      numero: Number(p.numero), tipo: p.tipo_documento, fornecedor: nomeDoFornecedor(p), numeroDoDocumento: p.documento?.numero ?? null,
      itens: Array.isArray(p.itens) ? p.itens.length : 0, total: p.total != null ? Number(p.total) : null,
    });
    let aviso: "guardado" | "enviado" | "falhou" = "falhou";
    if (dono) {
      const doPortao = avisoDaProposta({ id: p.id, emailId: p.email_message_id, supplierId: p.supplier_id }, texto);
      if (falaPeloPortao(portao, dono, dono.phone)) {
        const fala = await perguntarAoPortao(admin, dono.phone, doPortao);
        if (fala.acordou) aviso = (await enfileirarAcorde(admin, { phone: dono.phone, texto, avisoId: fala.acordou, agora: new Date(), source: "email_custo" })) ? "enviado" : "guardado";
        else if (fala.manda) aviso = (await enfileirar(admin, dono.phone, texto, p.id)) ? "enviado" : "falhou";
        else aviso = "guardado";
      } else {
        aviso = (await enfileirar(admin, dono.phone, texto, p.id)) ? "enviado" : "falhou";
        if (aviso === "enviado" && portao.modo === "sombra") await registrarParaTodos(admin, portao.modo, [dono.phone], [doPortao]);
      }
    }
    await atualizar(admin, p.id, { aviso, avisado_em: new Date().toISOString() });
    if (aviso === "guardado") r.guardados++;
    else if (aviso === "enviado") r.enviados++;
    else r.falharam++;
  }
  return r;
}

/** A mensagem ao dono pela fila do WhatsApp (uma por proposta: dedupe_key custo:<id>). */
async function enfileirar(admin: Db, phone: string, texto: string, propostaId: string): Promise<boolean> {
  const { error } = await admin.from("whatsapp_send_queue").insert({
    phone_normalized: phone, message: texto, source: "email_custo", priority: 5, dedupe_key: `custo:${propostaId}`, source_ref_id: propostaId,
  });
  return !error || String((error as { code?: string }).code) === "23505";
}

// ─── A rodada ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** As três etapas. Nunca lança; cada etapa que falha fica no resultado e em app_error_logs. */
export async function rodarCustoDosAnexos(admin: Db, deps: DepsDoCusto): Promise<Record<string, unknown>> {
  const modo = await modoDoCusto(admin);
  const r: Record<string, unknown> = { modo };
  if (modo === "desligado") return r;
  const completo: Required<DepsDoCusto> = { lerPdf: deps.lerPdf, agora: deps.agora ?? Date.now, baixar: deps.baixar ?? baixador(admin) };
  const etapa = async (nome: string, f: () => Promise<unknown>) => {
    try {
      r[nome] = await f();
    } catch (e) {
      r[nome] = { erro: String((e as Error)?.message ?? e).slice(0, 300) };
      await registrarErro(admin, `custo do anexo (${nome}): ${(e as Error)?.message ?? e}`, { etapa: nome }, e);
    }
  };
  await etapa("respostas", () => aplicarLeiturasDoPc(admin, modo, completo.agora()));
  await etapa("novos", () => abrirPropostas(admin, modo, completo));
  if (modo === "ligado") await etapa("avisos", () => avisarPropostas(admin));
  return r;
}

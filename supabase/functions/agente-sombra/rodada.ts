// A rodada do agente em sombra (15/12/2026): aplica as respostas que o PC já deu e pede rascunho das conversas novas.
// Só grava em agente_sombra e em ai_jobs. Não envia nada a ninguém.
import { lerAssinanteDoPc } from "../_shared/email/triagem-no-pc.ts";
import { classeDoJobDoPc, FALHA_NO_PC, RESPOSTA_INVALIDA } from "../_shared/ai/classe-do-erro.ts";
import {
  chaveDoTelefone, type ContextoDoContato, contextoEmTexto, conversaEmTexto, type Escolhida, escolherConversas, JANELA_MS,
  linhaDaOs, linhaDoPedido, type MensagemCurta, type OsDoContexto, rascunhoDaResposta,
} from "../_shared/agente-sombra/nucleo.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export interface Resultado {
  ok: boolean;
  aplicados: number;
  falhas: number;
  pedidos: number;
  desligado?: boolean;
  sem_assinante?: boolean;
  erros: string[];
}

/** 1. As respostas do PC viram rascunho pronto (ou falha). */
export async function aplicarRespostas(admin: Db, r: Resultado, agora: number): Promise<void> {
  const { data: pend, error } = await admin.from("agente_sombra").select("id, job_id, criado_em").eq("situacao", "pedido").limit(100);
  if (error) {
    r.erros.push(`ler pendentes: ${error.message}`);
    return;
  }
  const comJob = (pend ?? []).filter((p: any) => p.job_id);
  const semJob = (pend ?? []).filter((p: any) => !p.job_id && agora - Date.parse(p.criado_em) > 10 * 60_000);
  for (const p of semJob) {
    await admin.from("agente_sombra").update({ situacao: "falhou", falha: FALHA_NO_PC, atualizado_em: new Date(agora).toISOString() }).eq("id", p.id);
    r.falhas++;
  }
  if (!comJob.length) return;
  const { data: jobs, error: jErr } = await admin.from("ai_jobs").select("id, status, error_code, response")
    .in("id", comJob.map((p: any) => p.job_id));
  if (jErr) {
    r.erros.push(`ler jobs: ${jErr.message}`);
    return;
  }
  const porJob = new Map<string, any>(((jobs ?? []) as any[]).map((j) => [j.id, j]));
  for (const p of comJob) {
    const job = porJob.get(p.job_id);
    if (!job) continue;
    const quando = new Date(agora).toISOString();
    if (job.status === "completed") {
      const dado = job.response && typeof job.response === "object" ? (job.response as Record<string, unknown>).data : null;
      const rasc = rascunhoDaResposta(dado);
      if (!rasc) {
        await admin.from("agente_sombra").update({ situacao: "falhou", falha: RESPOSTA_INVALIDA, atualizado_em: quando }).eq("id", p.id);
        r.falhas++;
        continue;
      }
      await admin.from("agente_sombra").update({ situacao: "pronto", ...rasc, atualizado_em: quando }).eq("id", p.id);
      r.aplicados++;
    } else if (job.status === "failed" || job.status === "cancelled") {
      await admin.from("agente_sombra").update({
        situacao: "falhou", falha: classeDoJobDoPc(job.status, job.error_code), atualizado_em: quando,
      }).eq("id", p.id);
      r.falhas++;
    }
  }
}

/** Os números da equipe (app_users e favorecidos), como chave: a conversa deles nunca é lida. */
export async function chavesDaEquipe(admin: Db): Promise<Set<string>> {
  const [{ data: usuarios, error: e1 }, { data: favorecidos, error: e2 }] = await Promise.all([
    admin.from("app_users").select("phone_normalized"),
    admin.from("payees").select("phone"),
  ]);
  // Sem a lista da equipe não dá para garantir que o texto dela fica de fora: a rodada não pede nada.
  if (e1 || e2) throw new Error("não consegui ler os números da equipe");
  const s = new Set<string>();
  for (const u of (usuarios ?? []) as any[]) { const k = chaveDoTelefone(u.phone_normalized); if (k) s.add(k); }
  for (const f of (favorecidos ?? []) as any[]) { const k = chaveDoTelefone(f.phone); if (k) s.add(k); }
  return s;
}

function brl(v: number): string {
  return `R$ ${v.toFixed(2).replace(".", ",")}`;
}

/** O que o sistema sabe do contato: cliente (OS, orçamentos, a receber), fornecedor ou contato novo. */
export async function contextoDoContato(
  admin: Db,
  e: Escolhida,
  cadastros: { clientes: any[]; fornecedores: any[] },
  agora: number,
): Promise<ContextoDoContato & { client_id: string | null; supplier_id: string | null; lead_id: string | null }> {
  const chave = chaveDoTelefone(e.phone);
  const cliente = e.ultimaRecebida.client_id
    ? cadastros.clientes.find((c) => c.id === e.ultimaRecebida.client_id) ?? null
    : cadastros.clientes.find((c) => chave && (chaveDoTelefone(c.whatsapp) === chave || chaveDoTelefone(c.phone) === chave)) ?? null;
  const leadId = e.ultimaRecebida.lead_id ?? null;
  if (cliente) {
    const linhas: string[] = [];
    const { data: oss } = await admin.from("service_orders")
      .select("service_order_number, status, quote_status, grand_total, scheduled_start_at, problem_description, updated_at")
      .eq("client_id", cliente.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(12);
    const vivas = ((oss ?? []) as (OsDoContexto & { updated_at: string })[]).filter((o) => {
      if (o.quote_status === "rejected") return false;
      if (o.status === "completed" || o.status === "invoiced") return agora - Date.parse(o.updated_at) < 60 * 86400_000;
      return true;
    }).slice(0, 6);
    if (vivas.length) linhas.push("OS e orçamentos (os mais recentes):", ...vivas.map((o) => `- ${linhaDaOs(o)}`));
    const { data: rec } = await admin.from("receivables").select("due_date, balance_amount, amount")
      .eq("client_id", cliente.id).in("status", ["pending", "partially_paid"]);
    const hoje = new Date(agora - 3 * 3600_000).toISOString().slice(0, 10);
    let aberto = 0, vencido = 0;
    for (const x of (rec ?? []) as any[]) {
      const v = Number(x.balance_amount ?? x.amount ?? 0);
      aberto += v;
      if (x.due_date && x.due_date < hoje) vencido += v;
    }
    if (aberto > 0) linhas.push(`A receber em aberto: ${brl(aberto)}${vencido > 0 ? ` (vencido: ${brl(vencido)})` : " (nada vencido)"}.`);
    return {
      tipo: "cliente", nome: cliente.display_name || cliente.name, tom: cliente.communication_tone ?? null, linhas,
      client_id: cliente.id, supplier_id: null, lead_id: leadId,
    };
  }
  const fornecedor = chave
    ? cadastros.fornecedores.find((f) => chaveDoTelefone(f.phone) === chave) ?? null
    : null;
  if (fornecedor) {
    const linhas = [`Fornecedor: ${fornecedor.trade_name || fornecedor.name}${fornecedor.contact_name ? `, contato ${fornecedor.contact_name}` : ""}.`];
    return {
      tipo: "fornecedor", nome: fornecedor.display_name || fornecedor.trade_name || fornecedor.name,
      tom: fornecedor.communication_tone ?? null, linhas, client_id: null, supplier_id: fornecedor.id, lead_id: leadId,
    };
  }
  const { data: lead } = await admin.from("whatsapp_leads").select("id, name, status, lead_tipo").eq("phone_normalized", e.phone).maybeSingle();
  if (lead) {
    const linhas = [`Contato novo no WhatsApp (situação: ${lead.status ?? "?"}${lead.lead_tipo ? `, tipo: ${lead.lead_tipo}` : ""}).`];
    return { tipo: "contato_novo", nome: lead.name ?? null, linhas, client_id: null, supplier_id: null, lead_id: lead.id };
  }
  return { tipo: "desconhecido", nome: null, linhas: [], client_id: null, supplier_id: null, lead_id: leadId };
}

/** 2. As conversas que esperam resposta ganham pedido de rascunho ao PC. */
export async function pedirRascunhos(admin: Db, r: Resultado, agora: number): Promise<void> {
  const { data: chave } = await admin.from("app_settings").select("value").eq("key", "agente_sombra").maybeSingle();
  if (String(chave?.value ?? "desligado").trim() !== "ligado") {
    r.desligado = true;
    return;
  }
  const assinante = await lerAssinanteDoPc(admin);
  if (!assinante) {
    r.sem_assinante = true;
    return;
  }
  const desde = new Date(agora - JANELA_MS).toISOString();
  const { data: msgs, error } = await admin.from("whatsapp_messages")
    .select("id, phone_normalized, direction, occurred_at, client_id, lead_id, is_broadcast")
    .gte("occurred_at", desde).order("occurred_at", { ascending: false }).limit(1500);
  if (error) {
    r.erros.push(`ler mensagens: ${error.message}`);
    return;
  }
  const { data: feitas } = await admin.from("agente_sombra").select("ultima_recebida_id").gte("ultima_recebida_em", desde);
  const equipe = await chavesDaEquipe(admin);
  const escolhidas = escolherConversas({
    msgs: (msgs ?? []) as MensagemCurta[],
    equipe,
    jaFeitas: new Set(((feitas ?? []) as any[]).map((f) => f.ultima_recebida_id)),
    agora,
  });
  if (!escolhidas.length) return;

  const [{ data: clientes }, { data: fornecedores }] = await Promise.all([
    admin.from("clients").select("id, name, display_name, whatsapp, phone, communication_tone"),
    admin.from("suppliers").select("id, name, trade_name, display_name, contact_name, phone, communication_tone"),
  ]);
  const cadastros = { clientes: (clientes ?? []) as any[], fornecedores: (fornecedores ?? []) as any[] };

  for (const e of escolhidas) {
    try {
      const ctx = await contextoDoContato(admin, e, cadastros, agora);
      const { data: conversa } = await admin.from("whatsapp_messages")
        .select("direction, message_type, body, occurred_at")
        .eq("phone_normalized", e.phone).order("occurred_at", { ascending: false }).limit(20);
      const { data: linha, error: iErr } = await admin.from("agente_sombra").upsert({
        phone_normalized: e.phone,
        ultima_recebida_id: e.ultimaRecebida.id,
        ultima_recebida_em: e.ultimaRecebida.occurred_at,
        client_id: ctx.client_id,
        supplier_id: ctx.supplier_id,
        lead_id: ctx.lead_id,
        contato_nome: ctx.nome,
        contato_tipo: ctx.tipo,
      }, { onConflict: "ultima_recebida_id", ignoreDuplicates: true }).select("id").maybeSingle();
      if (iErr) { r.erros.push(`gravar rascunho: ${iErr.message}`); continue; }
      if (!linha?.id) continue; // outra rodada pegou a mesma mensagem
      const pedido = linhaDoPedido({
        rascunhoId: linha.id,
        assinante,
        contexto: contextoEmTexto(ctx, agora),
        conversa: conversaEmTexto((conversa ?? []) as any[], ctx.nome ?? "Contato"),
        agora,
      });
      const { data: job, error: jErr } = await admin.from("ai_jobs").insert(pedido).select("id").single();
      if (jErr || !job?.id) {
        await admin.from("agente_sombra").update({ situacao: "falhou", falha: FALHA_NO_PC }).eq("id", linha.id);
        r.falhas++;
        continue;
      }
      await admin.from("agente_sombra").update({ job_id: job.id }).eq("id", linha.id);
      r.pedidos++;
    } catch (err) {
      r.erros.push(`conversa: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

export async function rodada(admin: Db, agora = Date.now()): Promise<Resultado> {
  const r: Resultado = { ok: true, aplicados: 0, falhas: 0, pedidos: 0, erros: [] };
  try {
    await aplicarRespostas(admin, r, agora);
    await pedirRascunhos(admin, r, agora);
  } catch (err) {
    r.ok = false;
    r.erros.push(err instanceof Error ? err.message : String(err));
  }
  return r;
}

// Item cancelado, F5 (04/12/2026): o que o assistente confere antes de cancelar ou apagar um item.
//
// - O interruptor (app_settings.item_cancelado): chave ausente = desligado, como no banco (G2 da porta).
// - O sinal de que o cliente já viu o documento (D7 do PLANO): revisão emitida ou enviada, envio pelo sistema, situação
//   diferente de rascunho, convertido em OS, assinado ou a situação do orçamento além de rascunho. Rascunho nunca
//   impresso não tem sinal: o remover apaga como sempre.
//
// Módulo à parte de service-orders.ts e de cancelar-item.ts para os dois lerem sem import em círculo. Leitura que falha
// LANÇA: quem chama decide o lado seguro.

/** As situações do orçamento que só existem depois de o cliente receber o documento. */
const SITUACOES_VISTAS = new Set(["sent", "awaiting_approval", "approved", "awaiting_deposit", "rejected"]);

/** Cancelar item está ligado? Chave ausente = desligado (o mesmo padrão da porta). Leitura que falha lança. */
// deno-lint-ignore no-explicit-any
export async function cancelarItemLigado(db: any): Promise<boolean> {
  const { data, error } = await db.from("app_settings").select("value").eq("key", "item_cancelado").maybeSingle();
  if (error) throw new Error(`não consegui ler se cancelar item está ligado: ${error.message}`);
  return String(data?.value ?? "off").trim() === "on";
}

/** O mesmo interruptor, lido das settings do turno (toolCtx.settings / app_settings em mapa): o prompt e a lista de tools. */
export function cancelarItemLigadoNasSettings(settings: Record<string, string> | null | undefined): boolean {
  return String(settings?.item_cancelado ?? "off").trim() === "on";
}

export interface SinalDeQueOClienteViu {
  /** O número do documento ("ORÇ-00140", "OS-00140"). */
  documento: string;
  /** A última revisão emitida (Rev. N do PDF), quando há. */
  revisao: number | null;
  /** O sinal em palavras ("a Rev. 2 foi enviada", "já é OS"...). */
  sinal: string;
  /** Só a revisão emitida (impressa) conta: o documento PODE ter ido ao cliente, ninguém registrou o envio. */
  so_emitida: boolean;
}

/**
 * O cliente já viu este orçamento/OS? null = rascunho nunca impresso nem enviado. A tabela de revisões só abre para o
 * service_role: passe o admin do turno. Leitura que falha lança.
 */
// deno-lint-ignore no-explicit-any
export async function sinalDeQueOClienteViu(db: any, soId: string): Promise<SinalDeQueOClienteViu | null> {
  const { data: so, error } = await db
    .from("service_orders")
    .select("service_order_number, status, quote_status, signed_at, converted_to_os_at, orcamento_enviado_em")
    .eq("id", soId)
    .maybeSingle();
  if (error) throw new Error(`não consegui ler o orçamento/OS: ${error.message}`);
  if (!so) throw new Error("orçamento/OS não encontrado");
  // As revisões contam por (OS, tipo): a Rev. 3 do orçamento não é a da OS. Só as do documento de agora (revisão da F5).
  const tipo = so.status === "draft" && !so.converted_to_os_at ? "quote" : "service_order";
  const { data: revs, error: erroRev } = await db
    .from("documento_revisoes")
    .select("revisao, enviada_em, aprovada_em, assinada_em")
    .eq("service_order_id", soId)
    .eq("tipo", tipo)
    .order("revisao", { ascending: false })
    .limit(20);
  if (erroRev) throw new Error(`não consegui ler as revisões do documento: ${erroRev.message}`);
  const revisoes = (revs ?? []) as Array<{ revisao: number; enviada_em?: string | null; aprovada_em?: string | null; assinada_em?: string | null }>;
  const ultima = revisoes.length ? Number(revisoes[0].revisao) || null : null;
  const enviada = revisoes.find((r) => r.enviada_em || r.aprovada_em || r.assinada_em);
  const documento = String(so.service_order_number ?? "O documento");
  const sinais: string[] = [];
  if (so.signed_at) sinais.push("foi assinado pelo cliente");
  if (so.converted_to_os_at || (so.status && so.status !== "draft")) sinais.push("já é OS");
  if (enviada) sinais.push(`a Rev. ${enviada.revisao} foi enviada ao cliente`);
  if (so.orcamento_enviado_em) sinais.push("foi enviado pelo sistema");
  if (so.quote_status && SITUACOES_VISTAS.has(String(so.quote_status))) sinais.push("o orçamento já saiu de rascunho");
  if (ultima && !enviada) sinais.push(`a Rev. ${ultima} foi emitida (impressa)`);
  const soEmitida = sinais.length === 1 && !!ultima && !enviada;
  return sinais.length ? { documento, revisao: ultima, sinal: sinais.join("; "), so_emitida: soEmitida } : null;
}

// Cobrança formal pela conversa (07/10/2026): criar, registrar contato, mudar situação e contato.
//
// "cria uma cobrança de 2.900 da OS-00112 com vencimento dia 20", "liguei para o Flávio, ele prometeu
// pagar sexta", "quem prometeu pagar esta semana e não pagou?". A tela é Cobranças
// (src/v2/pages/CollectionsV2.tsx e src/components/collections/*): CreateCollectionDialog,
// AddContactDialog (tipo + "prometeu pagar em"), EditContactDialog, o seletor de situação do
// CollectionDetailSheet e o cancelar — todos gravam direto em `collections` e `collection_contacts`
// (use-collections.ts). Aqui são os MESMOS campos, com uma diferença de propósito: a cobrança da OS
// nasce LIGADA à conta a receber em aberto (receivable_id). A tela lê a conta para sugerir valor e
// vencimento, mas não gravava o vínculo — e sem ele o gatilho que marca a cobrança como paga quando a
// conta é paga (sync_collection_from_receivable) não tem o que marcar. Desde 07/10/2026 a tela grava
// também, pela mesma regra (src/lib/recebivel-da-cobranca.ts).
//
// Pagar NÃO é daqui: pagamento é register_payment na conta (a cobrança ligada fica paga sozinha).
import { blockTechnician, lerRetrato, type Role, type ToolCtx, type ToolDef } from "./registry.ts";
import { ehErro, escolherPorNome } from "./caixa.ts";
import { mensagemDoBanco } from "./lancamentos.ts";
import { alvoDoRetrato, brl, casaNome, ddmm, dataFuturaDita, ehUuid, mesmoValor, ordemDita, valorDito } from "./financeiro-comum.ts";

/** Quem mexe em cobrança: a RLS de collections deixa todos menos o vendedor externo; o técnico
 * fica fora pela regra do dono (09/08/2026: técnico não enxerga financeiro). */
const CARGOS_DA_COBRANCA: Role[] = ["admin", "financial", "seller"];

/** Quem CRIA e ALTERA cobrança: só administrador e financeiro (dono, 20/11/2026: "Só admin e financeiro";
 * a RLS de collections, migration 20270212120000). Sem isto o vendedor ouvia o erro cru da RLS ao criar e,
 * ao alterar, um "ok" falso (UPDATE barrado pela RLS não dá erro: muda 0 linhas). */
const CARGOS_QUE_GRAVAM_COBRANCA: Role[] = ["admin", "financial"];

function semAcesso(ctx: ToolCtx, cargos: Role[] = CARGOS_DA_COBRANCA): { error: string } | null {
  const b = blockTechnician(ctx);
  if (b) return b;
  if (!cargos.includes(ctx.userRole as Role)) {
    return { error: cargos === CARGOS_QUE_GRAVAM_COBRANCA ? "Só administrador ou financeiro cria e altera cobrança." : "Cargo não autorizado para cobrança." };
  }
  return null;
}

/** Situações abertas: as que ainda esperam pagamento. */
export const SITUACOES_ABERTAS = ["pending", "sent", "viewed", "overdue", "disputed"];

const ROTULO_DA_SITUACAO: Record<string, string> = {
  pending: "Pendente", sent: "Enviada", viewed: "Visualizada", paid: "Paga", overdue: "Vencida", disputed: "Em disputa", cancelled: "Cancelada",
};
/** Como a pessoa diz → a situação do banco (a mesma lista do seletor da tela, menos "paga"). */
const SITUACAO_DITA: Record<string, string> = {
  pendente: "pending", enviada: "sent", visualizada: "viewed", vencida: "overdue", em_disputa: "disputed", cancelada: "cancelled",
};

/** Os tipos de contato da tela (AddContactDialog), menos "pagamento confirmado" — pagar é register_payment. */
const TIPO_DE_CONTATO: Record<string, string> = {
  ligou_atendeu: "call_answered", ligou_nao_atendeu: "call_no_answer", whatsapp: "whatsapp_sent",
  anotacao: "manual_note", prometeu_pagar: "payment_promised",
};
const ROTULO_DO_CONTATO: Record<string, string> = {
  call_answered: "Ligou — atendeu", call_no_answer: "Ligou — não atendeu", whatsapp_sent: "WhatsApp enviado",
  manual_note: "Anotação", payment_promised: "Prometeu pagar",
};

const CAMPOS = "id, client_id, service_order_id, receivable_id, description, amount, due_date, status, contact_name, phone, contact_whatsapp, notes, " +
  "clients!collections_client_id_fkey(name, phone, whatsapp), service_orders!collections_service_order_id_fkey(service_order_number)";

export interface CobrancaLida {
  id: string; client_id: string | null; service_order_id: string | null; receivable_id: string | null; description: string | null;
  amount: number | string; due_date: string; status: string; contact_name: string | null; phone: string | null;
  contact_whatsapp: string | null; notes: string | null;
  clients: { name: string; phone: string | null; whatsapp: string | null } | null;
  service_orders: { service_order_number: string } | null;
}

/** "MP Motor Homes · OS-00112 · R$ 2.900,00 · vence 20/10 · Pendente" — numa linha. */
export function rotuloDaCobranca(c: CobrancaLida): string {
  return [
    c.clients?.name ?? c.contact_name ?? "cliente",
    c.service_orders?.service_order_number ?? c.description ?? "avulsa",
    brl.format(Number(c.amount)),
    `vence ${ddmm(c.due_date)}`,
    ROTULO_DA_SITUACAO[c.status] ?? c.status,
  ].join(" · ");
}

/**
 * A cobrança do pedido: pelo id (retrato da pendência ou cobranca_id), ou pelo cliente, OS e valor
 * ditos — só entre as abertas. Mais de uma → as opções numa linha (no resumo vira recusa).
 */
export async function acharCobranca(
  cliente: ToolCtx["sb"], args: Record<string, unknown>,
): Promise<{ cobranca: CobrancaLida } | { error: string; nenhuma?: boolean }> {
  const id = alvoDoRetrato(lerRetrato(args), "cobranca_id") ?? (ehUuid(args.cobranca_id) ? String(args.cobranca_id).trim() : null);
  if (id) {
    const { data, error } = await cliente.from("collections").select(CAMPOS).eq("id", id).maybeSingle();
    if (error) return { error: `Não consegui ler a cobrança (${mensagemDoBanco(error)}).` };
    return data ? { cobranca: data as CobrancaLida } : { error: "Cobrança não encontrada." };
  }
  const quem = typeof args.cliente === "string" && args.cliente.trim() ? args.cliente.trim() : null;
  const valor = args.valor != null && args.valor !== "" ? valorDito(args.valor) : null;
  let osId: string | null = null;
  let osRotulo: string | null = null;
  if (args.os) {
    const o = await ordemDita(cliente, args.os);
    if (ehErro(o)) return o;
    osId = o.ordem.id;
    osRotulo = o.ordem.service_order_number;
  }
  if (!quem && !osId && valor == null) return { error: "Diga de qual cobrança: o cliente, a OS ou o valor." };
  let q = cliente.from("collections").select(CAMPOS).in("status", SITUACOES_ABERTAS);
  if (osId) q = q.eq("service_order_id", osId);
  const { data, error } = await q.order("due_date", { ascending: true }).limit(300);
  if (error) return { error: `Não consegui ler as cobranças (${mensagemDoBanco(error)}). Diga que a consulta falhou.` };
  const achadas = ((data ?? []) as CobrancaLida[]).filter((c) =>
    (!quem || casaNome(quem, c.clients?.name) || casaNome(quem, c.contact_name)) &&
    (valor == null || mesmoValor(c.amount, valor))
  );
  const dito = [quem, osRotulo, valor != null ? brl.format(valor) : null].filter(Boolean).join(", ");
  if (achadas.length === 1) return { cobranca: achadas[0] };
  if (achadas.length > 1) {
    return { error: `Há ${achadas.length} cobranças abertas com ${dito}: ${achadas.slice(0, 6).map((c) => `${rotuloDaCobranca(c)} [cobranca_id ${c.id}]`).join("; ")}. Pergunte qual.` };
  }
  return { error: `Nenhuma cobrança aberta com ${dito}. Para criar uma, use criar_cobranca.`, nenhuma: true };
}

// ── Criar ─────────────────────────────────────────────────────────────────────────────────────────

type Recebivel = { id: string; description: string | null; amount: number | string; balance_amount: number | string | null; due_date: string | null; status: string };
const saldoDe = (r: Recebivel) => Number(r.balance_amount ?? r.amount);

export interface NovaCobranca {
  linha: Record<string, unknown>;
  cliente: string;
  os: string | null;
  recebivel: Recebivel | null;
  contato: string;
  /** O valor ou vencimento dito que não vale porque a cobrança segue a conta (dito antes de gravar, não calado). */
  aviso: string | null;
}

/** Resolve a cobrança nova como a pessoa falou. Nada grava; devolve a pergunta quando falta algo. */
export async function resolverNovaCobranca(cliente: ToolCtx["sb"], args: Record<string, unknown>): Promise<NovaCobranca | { error: string }> {
  const valor = args.valor != null && args.valor !== "" ? valorDito(args.valor) : null;
  if (args.valor != null && args.valor !== "" && valor == null) return { error: `Não entendi o valor "${String(args.valor)}".` };
  const vencimento = args.vencimento ? dataFuturaDita(args.vencimento) : null;
  if (args.vencimento && !vencimento) return { error: `Não entendi o vencimento "${String(args.vencimento)}". Use dd/mm, 'dia 20' ou o dia da semana.` };

  let clienteId: string | null = null;
  let os: { id: string; numero: string } | null = null;
  let recebivel: Recebivel | null = null;
  let valorFinal = valor;
  let vencFinal = vencimento;
  let descricao: string | null = null;
  let aviso: string | null = null;

  if (args.os) {
    const o = await ordemDita(cliente, args.os);
    if (ehErro(o)) return o;
    if (o.ordem.status === "cancelled") return { error: `A ${o.ordem.service_order_number} está cancelada: não se cobra.` };
    os = { id: o.ordem.id, numero: o.ordem.service_order_number };
    clienteId = o.ordem.client_id;
    const { data, error } = await cliente.from("receivables")
      .select("id, description, amount, balance_amount, due_date, status")
      .eq("service_order_id", o.ordem.id).neq("status", "cancelled").order("due_date", { ascending: true }).limit(50);
    if (error) return { error: `Não consegui ler as contas a receber da ${os.numero} (${mensagemDoBanco(error)}).` };
    const todas = (data ?? []) as Recebivel[];
    const abertas = todas.filter((r) => ["pending", "partially_paid", "overdue"].includes(r.status));
    if (ehUuid(args.receivable_id)) {
      recebivel = abertas.find((r) => r.id === String(args.receivable_id)) ?? null;
      if (!recebivel) return { error: `Essa conta a receber não está em aberto na ${os.numero}.` };
    } else if (abertas.length === 1) {
      recebivel = abertas[0];
    } else if (abertas.length > 1) {
      const doValor = valor != null ? abertas.filter((r) => mesmoValor(saldoDe(r), valor)) : [];
      if (doValor.length === 1) recebivel = doValor[0];
      else {
        return {
          error: `A ${os.numero} tem ${abertas.length} parcelas em aberto: ${abertas.map((r) =>
            `«${r.description ?? "parcela"}» saldo ${brl.format(saldoDe(r))} vence ${ddmm(r.due_date)} [receivable_id ${r.id}]`).join("; ")}. Pergunte qual.`,
        };
      }
    } else if (todas.length) {
      return { error: `As contas a receber da ${os.numero} estão pagas: não há o que cobrar.` };
    }
    if (recebivel) {
      const { data: ja, error: e2 } = await cliente.from("collections").select(CAMPOS)
        .eq("receivable_id", recebivel.id).in("status", SITUACOES_ABERTAS).limit(1);
      if (e2) return { error: `Não consegui conferir as cobranças da ${os.numero} (${mensagemDoBanco(e2)}).` };
      if ((ja ?? []).length) {
        return { error: `Já existe cobrança aberta para essa parcela: ${rotuloDaCobranca((ja as CobrancaLida[])[0])}. Para mudar, use alterar_cobranca.` };
      }
      // Cobrança ligada à conta segue a conta (27/11/2026, CB-2 A; gatilho trg_collections_nasce_com_a_conta):
      // vale o saldo e o vencimento dela. O que foi dito diferente é avisado antes de gravar.
      valorFinal = saldoDe(recebivel);
      vencFinal = recebivel.due_date ?? vencimento;
      const ignorados = [
        valor != null && !mesmoValor(valor, valorFinal) ? `o valor ${brl.format(valor)}` : null,
        vencimento && recebivel.due_date && vencimento !== recebivel.due_date ? `o vencimento ${ddmm(vencimento)}` : null,
      ].filter(Boolean);
      if (ignorados.length) {
        aviso = `${ignorados.join(" e ")} não ${ignorados.length > 1 ? "valem" : "vale"}: valor e vencimento vêm da conta a receber ` +
          `(saldo ${brl.format(valorFinal)}, vence ${ddmm(recebivel.due_date)}); para mudar, mude a conta.`;
      }
    } else {
      valorFinal = valor ?? (o.ordem.grand_total != null ? Number(o.ordem.grand_total) : null);
    }
  } else {
    descricao = typeof args.descricao === "string" && args.descricao.trim() ? args.descricao.trim() : null;
    if (!descricao) return { error: "Cobrança avulsa precisa da descrição (o que está sendo cobrado)." };
  }

  // Cliente: o da OS; na avulsa, o dito (nome igual ou cortado; dúvida é pergunta).
  type Cli = { id: string; name: string; phone: string | null; whatsapp: string | null };
  let cli: Cli | null = null;
  if (clienteId) {
    const { data, error } = await cliente.from("clients").select("id, name, phone, whatsapp").eq("id", clienteId).maybeSingle();
    if (error) return { error: `Não consegui ler o cliente (${mensagemDoBanco(error)}).` };
    cli = data as Cli | null;
  } else if (!os) {
    const dito = typeof args.cliente === "string" ? args.cliente.trim() : "";
    if (!dito) return { error: "De qual cliente é a cobrança?" };
    const primeira = dito.split(/\s+/).find((p) => p.length >= 2) ?? dito;
    const { data, error } = await cliente.from("clients").select("id, name, phone, whatsapp").ilike("name", `%${primeira}%`).limit(200);
    if (error) return { error: `Não consegui ler os clientes (${mensagemDoBanco(error)}).` };
    const lista = ((data ?? []) as Cli[]).map((c) => ({ ...c, nome: c.name }));
    const r = escolherPorNome(dito, lista);
    if ("ambiguo" in r) return { error: `Qual cliente: ${r.ambiguo.map((c) => c.name).join(" ou ")}?` };
    if ("nenhum" in r) return { error: `Não achei o cliente "${dito}". Diga o nome como está no cadastro.` };
    cli = r.achado;
  }
  if (!cli) return { error: "A OS não tem cliente: não dá para cobrar." };
  if (valorFinal == null || !(valorFinal > 0)) return { error: "Qual o valor da cobrança?" };
  if (!vencFinal) return { error: "Qual o vencimento da cobrança?" };

  // Contato: o do cadastro do cliente, como a tela preenche; o dito vence.
  const contatoNome = typeof args.contato_nome === "string" && args.contato_nome.trim() ? args.contato_nome.trim() : cli.name;
  const telefone = typeof args.telefone === "string" && args.telefone.trim() ? args.telefone.trim() : cli.phone;
  const whatsapp = typeof args.whatsapp === "string" && args.whatsapp.trim() ? args.whatsapp.trim() : (cli.whatsapp || cli.phone);

  // O modelo de mensagem padrão, como a tela escolhe ao abrir (o padrão, senão o primeiro).
  const { data: modelos, error: eMod } = await cliente.from("collection_templates").select("body, send_method, is_default, name")
    .order("is_default", { ascending: false }).order("name").limit(1);
  if (eMod) return { error: `Não consegui ler o modelo de mensagem de cobrança (${mensagemDoBanco(eMod)}).` };
  const modelo = ((modelos ?? []) as { body: string; send_method: string }[])[0] ?? null;

  return {
    linha: {
      client_id: cli.id,
      service_order_id: os?.id ?? null,
      receivable_id: recebivel?.id ?? null,
      description: descricao,
      standalone_amount: os ? null : valorFinal,
      amount: Math.round(valorFinal * 100) / 100,
      due_date: vencFinal,
      contact_name: contatoNome,
      phone: telefone || null,
      contact_whatsapp: whatsapp || null,
      send_method: modelo?.send_method ?? "text_link",
      message_template: modelo?.body ?? null,
      auto_rule_enabled: false,
      status: "pending",
    },
    cliente: cli.name,
    os: os?.numero ?? null,
    recebivel,
    contato: `${contatoNome}${whatsapp ? ` (WhatsApp ${whatsapp})` : " — ⚠️ sem WhatsApp"}`,
    aviso,
  };
}

// ── A cobrança que nasce da promessa ───────────────────────────────────────────────────────────────
// (01/12/2026, dono: "3. Promessa de cliente sem cobrança aberta: opção A, criar a cobrança na hora a partir das contas
// vencidas, na mesma confirmação.") Só existiam 10 cobranças: "o Jorge prometeu pagar dia 5" caía em "Nenhuma cobrança
// aberta". Agora, sem cobrança aberta do cliente, a cobrança nasce da conta VENCIDA mais antiga dele (ou da OS dita),
// ligada à conta como em criar_cobranca da OS (segue o saldo e o vencimento dela e fica paga sozinha), e a promessa é
// registrada nela. A promessa vale para o cliente: as outras vencidas aparecem no cartão.

export interface CobrancaDaPromessa {
  nova: NovaCobranca;
  /** a conta de onde a cobrança nasce */
  contaId: string;
  /** outras contas vencidas do cliente, além dessa */
  outras: number;
  /** o saldo vencido do cliente, somando todas */
  totalVencido: number;
}

const hojeEmBrasiliaDaCobranca = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

export async function cobrancaDaPromessa(cliente: ToolCtx["sb"], args: Record<string, unknown>): Promise<CobrancaDaPromessa | { error: string }> {
  const dito = typeof args.cliente === "string" ? args.cliente.trim() : "";
  if (!dito) return { error: "Nenhuma cobrança aberta encontrada. De qual cliente é a promessa? Diga o nome." };
  const primeira = dito.split(/\s+/).find((p) => p.length >= 2) ?? dito;
  const { data: achados, error: eCli } = await cliente.from("clients").select("id, name").ilike("name", `%${primeira}%`).limit(200);
  if (eCli) return { error: `Não consegui ler os clientes (${mensagemDoBanco(eCli)}). Diga que a consulta falhou.` };
  const escolha = escolherPorNome(dito, ((achados ?? []) as Array<{ id: string; name: string }>).map((c) => ({ ...c, nome: c.name })));
  if ("ambiguo" in escolha) return { error: `Qual cliente: ${escolha.ambiguo.map((c) => c.name).join(" ou ")}?` };
  if ("nenhum" in escolha) return { error: `Não achei o cliente "${dito}". Diga o nome como está no cadastro.` };
  const cli = escolha.achado;

  const { data: lidas, error: eContas } = await cliente.from("receivables")
    .select("id, service_order_id, due_date, balance_amount, is_deposit, status")
    .eq("client_id", cli.id).in("status", ["pending", "partially_paid"]).order("due_date", { ascending: true }).limit(200);
  if (eContas) return { error: `Não consegui ler as contas a receber de ${cli.name} (${mensagemDoBanco(eContas)}). Diga que a consulta falhou.` };
  const hoje = hojeEmBrasiliaDaCobranca();
  let vencidas = ((lidas ?? []) as Array<{ id: string; service_order_id: string | null; due_date: string | null; balance_amount: number | string | null; is_deposit: boolean | null }>)
    .filter((c) => !c.is_deposit && Number(c.balance_amount ?? 0) > 0 && !!c.due_date && String(c.due_date).slice(0, 10) < hoje)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || a.id.localeCompare(b.id)); // a mais antiga primeiro
  if (!vencidas.length) {
    return { error: `${cli.name} não tem cobrança aberta nem conta vencida em aberto: não há do que registrar a promessa. Se é de uma conta que ainda vai vencer, não precisa: o lembrete antes do vencimento já cuida dela.` };
  }
  const totalVencido = Math.round(vencidas.reduce((s, c) => s + Number(c.balance_amount ?? 0), 0) * 100) / 100;
  if (args.os) {
    const o = await ordemDita(cliente, args.os);
    if (ehErro(o)) return o;
    const daOs = vencidas.filter((c) => c.service_order_id === o.ordem.id);
    if (!daOs.length) return { error: `A ${o.ordem.service_order_number} não tem conta vencida em aberto de ${cli.name}.` };
    vencidas = [...daOs, ...vencidas.filter((c) => c.service_order_id !== o.ordem.id)];
  }
  const conta = vencidas[0];
  if (!conta.service_order_id) {
    return { error: `A conta vencida de ${cli.name} não é de uma OS: crie a cobrança pela tela (Cobranças) e registre a promessa nela.` };
  }
  const { data: os, error: eOs } = await cliente.from("service_orders").select("service_order_number").eq("id", conta.service_order_id).maybeSingle();
  if (eOs) return { error: `Não consegui ler a OS da conta (${mensagemDoBanco(eOs)}).` };
  if (!os?.service_order_number) return { error: "A OS da conta vencida não foi encontrada: crie a cobrança pela tela." };
  const nova = await resolverNovaCobranca(cliente, { os: os.service_order_number, receivable_id: conta.id });
  if (ehErro(nova)) return nova;
  // A promessa não aceita valor/vencimento ditos: a cobrança segue a conta. O aviso de "não vale" não se aplica.
  return { nova: { ...nova, aviso: null }, contaId: conta.id, outras: vencidas.length - 1, totalVencido };
}

/** As linhas do cartão quando a promessa cria a cobrança. */
function linhasDaCobrancaDaPromessa(p: CobrancaDaPromessa): string[] {
  const n = p.nova;
  return [
    `Criar a cobrança e registrar a promessa: *${n.cliente}* · ${n.os ?? String(n.linha.description)} · *${brl.format(Number(n.linha.amount))}* · venceu ${ddmm(String(n.linha.due_date))}`,
    "- O cliente não tinha cobrança aberta: ela nasce da conta vencida mais antiga dele, ligada à conta (segue o saldo dela e, quando for paga, fica paga sozinha).",
    p.outras > 0 ? `- Ele tem mais ${p.outras === 1 ? "1 conta vencida" : `${p.outras} contas vencidas`}: no total, ${brl.format(p.totalVencido)} vencidos. A promessa vale para o cliente.` : null,
  ].filter((l): l is string => !!l);
}

// ── Resumos da confirmação ────────────────────────────────────────────────────────────────────────

export async function resumirCobranca(ctx: ToolCtx, nome: string, args: Record<string, unknown>): Promise<string | null> {
  if (nome === "criar_cobranca") {
    const r = await resolverNovaCobranca(ctx.admin, args);
    if (ehErro(r)) return `⚠️ ${r.error}`;
    return [
      `Criar cobrança: *${r.cliente}* · ${r.os ?? String(r.linha.description)} · *${brl.format(Number(r.linha.amount))}* · vence *${ddmm(String(r.linha.due_date))}*`,
      r.recebivel ? `- Ligada à conta a receber «${r.recebivel.description ?? "parcela"}» (saldo ${brl.format(saldoDe(r.recebivel))}): segue o saldo e o vencimento dela e, quando ela for paga, fica paga sozinha.` : null,
      r.aviso ? `- ⚠️ ${r.aviso.charAt(0).toUpperCase()}${r.aviso.slice(1)}` : null,
      r.os && !r.recebivel ? "- A OS não tem conta a receber em aberto: a cobrança fica sem vínculo (marque como paga pela tela quando receber)." : null,
      `- Contato: ${r.contato}`,
      "- Não manda nada ao cliente: para enviar, peça o envio depois.",
    ].filter(Boolean).join("\n");
  }
  const r = await acharCobranca(ctx.admin, args);
  if (ehErro(r) && r.nenhuma && nome === "registrar_contato_de_cobranca" && TIPO_DE_CONTATO[String(args.tipo)] === "payment_promised") {
    const promessa = dataFuturaDita(args.prometeu_em);
    if (!promessa) return "⚠️ Prometeu pagar quando? Diga a data (sexta, dia 20, dd/mm).";
    const p = await cobrancaDaPromessa(ctx.admin, args);
    if (ehErro(p)) return `⚠️ ${p.error}`;
    return [
      ...linhasDaCobrancaDaPromessa(p),
      `- *${ROTULO_DO_CONTATO.payment_promised}* para *${ddmm(promessa)}*${args.observacao ? ` — ${String(args.observacao)}` : ""}`,
      `- Contato: ${p.nova.contato}`,
      "- Nada vai ao cliente agora: na véspera e no dia da promessa, se o dinheiro não tiver entrado, eu peço o seu \"sim\" para o lembrete.",
    ].join("\n");
  }
  if (ehErro(r)) return `⚠️ ${r.error}`;
  const c = r.cobranca;
  if (nome === "registrar_contato_de_cobranca") {
    const tipo = TIPO_DE_CONTATO[String(args.tipo)];
    if (!tipo) return "⚠️ Tipo de contato: ligou_atendeu, ligou_nao_atendeu, whatsapp, anotacao ou prometeu_pagar.";
    const promessa = tipo === "payment_promised" ? dataFuturaDita(args.prometeu_em) : null;
    if (tipo === "payment_promised" && !promessa) return "⚠️ Prometeu pagar quando? Diga a data (sexta, dia 20, dd/mm).";
    return [
      `Registrar contato na cobrança: ${rotuloDaCobranca(c)}`,
      `- *${ROTULO_DO_CONTATO[tipo]}*${promessa ? ` para *${ddmm(promessa)}*` : ""}${args.observacao ? ` — ${String(args.observacao)}` : ""}`,
    ].join("\n");
  }
  if (nome === "alterar_cobranca") {
    const m = mudancasDaCobranca(args, c);
    if (ehErro(m)) return `⚠️ ${m.error}`;
    return [`Alterar a cobrança: ${rotuloDaCobranca(c)}`, ...m.linhas.map((l) => `- ${l}`)].join("\n");
  }
  return null;
}

/** O que alterar_cobranca vai gravar — o mesmo para a confirmação e para a execução. */
function mudancasDaCobranca(args: Record<string, unknown>, c: CobrancaLida): { patch: Record<string, unknown>; linhas: string[] } | { error: string } {
  const patch: Record<string, unknown> = {};
  const linhas: string[] = [];
  if (args.situacao != null && args.situacao !== "") {
    const s = SITUACAO_DITA[String(args.situacao)];
    if (!s) return { error: "Situação: pendente, enviada, visualizada, vencida, em_disputa ou cancelada. Paga não: registre o pagamento na conta da OS (register_payment)." };
    if (c.status === "paid") return { error: "Essa cobrança já está paga: a situação não muda por aqui." };
    patch.status = s;
    linhas.push(`Situação: ${ROTULO_DA_SITUACAO[c.status] ?? c.status} → *${ROTULO_DA_SITUACAO[s]}*`);
    const motivo = typeof args.motivo === "string" && args.motivo.trim() ? args.motivo.trim() : null;
    if (motivo) {
      const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
      patch.notes = [c.notes?.trim() || null, `[${ddmm(hoje)}] ${ROTULO_DA_SITUACAO[s]}: ${motivo}`].filter(Boolean).join("\n");
      linhas.push(`Motivo (vai nas observações): ${motivo}`);
    }
  }
  const campos: Array<[string, string, string]> = [["contato_nome", "contact_name", "Nome do contato"], ["telefone", "phone", "Telefone"], ["whatsapp", "contact_whatsapp", "WhatsApp"]];
  for (const [arg, coluna, rotulo] of campos) {
    const v = typeof args[arg] === "string" ? String(args[arg]).trim() : "";
    if (!v) continue;
    patch[coluna] = v;
    linhas.push(`${rotulo}: ${(c as unknown as Record<string, string | null>)[coluna] || "—"} → *${v}*`);
  }
  if (!linhas.length) return { error: "Diga o que mudar na cobrança: a situação ou o contato (nome, telefone, WhatsApp)." };
  return { patch, linhas };
}

/**
 * Depois de um lembrete enviado: o contato 'whatsapp_sent' no histórico da cobrança e a situação
 * 'sent' (paga continua paga) — o que a tela faz em useSendCollectionWhatsApp. Devolve um aviso
 * se não conseguiu registrar (a mensagem já foi; não se desfaz o envio por isso).
 */
export async function registrarEnvioDaCobranca(
  admin: ToolCtx["admin"], cobranca: { id: string; status?: string | null }, quem: string | null, nota: string,
): Promise<string | null> {
  const contato = await admin.from("collection_contacts").insert({
    collection_id: cobranca.id, contact_type: "whatsapp_sent", notes: nota, created_by: quem || null,
  });
  const situacao = await admin.from("collections").update({
    status: cobranca.status === "paid" ? "paid" : "sent", last_auto_sent_at: new Date().toISOString(),
  }).eq("id", cobranca.id);
  const erro = contato?.error ?? situacao?.error;
  return erro ? `A mensagem foi enviada, mas não consegui registrar o envio na cobrança (${mensagemDoBanco(erro)}).` : null;
}

// ── Ferramentas ───────────────────────────────────────────────────────────────────────────────────

const LOCALIZAR = {
  cobranca_id: { type: "string", description: "A cobrança, quando já se sabe (de list_pending_collections ou das opções)." },
  cliente: { type: "string", description: "Nome do cliente como a pessoa falou ('Flávio')." },
  os: { type: "string", description: "Número da OS da cobrança ('OS-00112')." },
  valor: { type: "number", description: "Valor da cobrança, se ajudar a achar." },
};

export const cobrancaTools: ToolDef[] = [
  {
    name: "criar_cobranca",
    description:
      "Cria uma COBRANÇA formal (a tela Cobranças): 'cria uma cobrança de 2.900 da OS-00112 com vencimento dia 20' (os, valor, " +
      "vencimento) ou avulsa ('cobrança de 500 do Flávio, conserto do guincho, vence sexta': cliente, descricao, valor, vencimento). " +
      "Da OS, ela nasce ligada à conta a receber em aberto e SEGUE a conta: valor e vencimento são o saldo e o vencimento dela (o dito " +
      "diferente não vale — para mudar, mude a conta; com várias parcelas, o valor dito ajuda a achar qual, senão o sistema pergunta). " +
      "O contato vem do cadastro do cliente. NÃO envia nada: para mandar, send_collection_reminder depois. " +
      "Pede confirmação.",
    input_schema: {
      type: "object",
      properties: {
        os: { type: "string", description: "Número da OS ('OS-00112'). Sem OS = avulsa." },
        receivable_id: { type: "string", description: "Só quando a OS tem várias parcelas e a pessoa disse qual (das opções)." },
        cliente: { type: "string", description: "Avulsa: o cliente, pelo nome." },
        descricao: { type: "string", description: "Avulsa: o que está sendo cobrado." },
        valor: { type: "number" },
        vencimento: { type: "string", description: "Como foi dito: 'dia 20', 'sexta', dd/mm. Da OS ligada a conta, não precisa (vale o da conta)." },
        contato_nome: { type: "string", description: "Só se a pessoa disser outro contato que não o do cadastro." },
        telefone: { type: "string" },
        whatsapp: { type: "string" },
      },
    },
    risk: "medium",
    roles: CARGOS_QUE_GRAVAM_COBRANCA,
    preValidar(args) {
      if (!args?.os && !(args?.cliente && args?.descricao)) return { error: "Diga a OS da cobrança, ou o cliente e o que está sendo cobrado (avulsa)." };
      return null;
    },
    async execute(args, ctx) {
      const b = semAcesso(ctx, CARGOS_QUE_GRAVAM_COBRANCA);
      if (b) return b;
      const r = await resolverNovaCobranca(ctx.sb, args);
      if (ehErro(r)) return r;
      const { data, error } = await ctx.sb.from("collections")
        .insert({ ...r.linha, created_by: ctx.userId || null }).select("id, amount, due_date").single();
      if (error) return { error: `Não consegui criar a cobrança: ${mensagemDoBanco(error)}` };
      // O que o banco gravou (a cobrança ligada nasce com o saldo e o vencimento da conta), não o que foi pedido.
      const gravada = data as { id: string; amount?: number | string | null; due_date?: string | null };
      return {
        ok: true, cobranca_id: gravada.id,
        message: `Cobrança criada: ${r.cliente} · ${r.os ?? String(r.linha.description)} · ${brl.format(Number(gravada.amount ?? r.linha.amount))} · vence ${ddmm(String(gravada.due_date ?? r.linha.due_date))}.` +
          (r.recebivel ? " Ligada à conta a receber da OS." : "") + (r.aviso ? ` Atenção: ${r.aviso}` : ""),
      };
    },
  },
  {
    name: "registrar_contato_de_cobranca",
    description:
      "Registra um CONTATO no histórico de uma cobrança (o 'Registrar contato' da tela): 'liguei para o Flávio, ele prometeu pagar " +
      "sexta' (tipo=prometeu_pagar, prometeu_em='sexta'), 'liguei e não atendeu', 'mandei mensagem', uma anotação. Ache a cobrança pelo " +
      "cliente/OS/valor ou pelo cobranca_id. PROMESSA de cliente SEM cobrança aberta: a mesma chamada cria a cobrança da conta vencida mais " +
      "antiga dele (ligada à conta) e registra a promessa nela, na mesma confirmação — não chame criar_cobranca antes. " +
      "Promessas que vencerem sem pagamento aparecem em list_pending_collections(promessas). " +
      "Não registra pagamento (isso é register_payment). Pede confirmação.",
    input_schema: {
      type: "object",
      properties: {
        ...LOCALIZAR,
        tipo: { type: "string", enum: Object.keys(TIPO_DE_CONTATO) },
        prometeu_em: { type: "string", description: "Para prometeu_pagar: a data prometida como foi dita ('sexta', 'dia 20', dd/mm)." },
        observacao: { type: "string", description: "O que foi conversado." },
      },
      required: ["tipo"],
    },
    risk: "medium",
    roles: CARGOS_DA_COBRANCA,
    preValidar(args) {
      if (!TIPO_DE_CONTATO[String(args?.tipo)]) return { error: "Tipo de contato: ligou_atendeu, ligou_nao_atendeu, whatsapp, anotacao ou prometeu_pagar." };
      if (args.tipo === "prometeu_pagar" && !args.prometeu_em) return { error: "Prometeu pagar quando? Pergunte a data." };
      return null;
    },
    retratoDaPendencia: async (args, ctx) => {
      const r = await acharCobranca(ctx.admin, args);
      if (!ehErro(r)) return { cobranca_id: r.cobranca.id };
      // A promessa que cria a cobrança: o retrato fixa a conta de onde ela nasce (mudou até o "sim", não grava).
      if (r.nenhuma && TIPO_DE_CONTATO[String(args.tipo)] === "payment_promised") {
        const p = await cobrancaDaPromessa(ctx.admin, args);
        return ehErro(p) ? null : { receivable_id: p.contaId };
      }
      return null;
    },
    async execute(args, ctx) {
      const b = semAcesso(ctx);
      if (b) return b;
      const tipo = TIPO_DE_CONTATO[String(args.tipo)];
      if (!tipo) return { error: "Tipo de contato: ligou_atendeu, ligou_nao_atendeu, whatsapp, anotacao ou prometeu_pagar." };
      const promessa = tipo === "payment_promised" ? dataFuturaDita(args.prometeu_em) : null;
      if (tipo === "payment_promised" && !promessa) return { error: `Não entendi a data prometida "${String(args.prometeu_em ?? "")}". Use sexta, dia 20 ou dd/mm.` };
      const r = await acharCobranca(ctx.sb, args);
      let cobranca: CobrancaLida;
      let criada = false;
      if (ehErro(r)) {
        if (!(r.nenhuma && tipo === "payment_promised")) return r;
        // A promessa cria a cobrança: quem cria cobrança é só administrador e financeiro.
        if (!CARGOS_QUE_GRAVAM_COBRANCA.includes(ctx.userRole as Role)) {
          return { error: "Este cliente não tem cobrança aberta, e só administrador ou financeiro cria a cobrança onde a promessa fica. Nada foi registrado." };
        }
        const p = await cobrancaDaPromessa(ctx.sb, args);
        if (ehErro(p)) return { error: `Nada foi registrado: ${p.error}` };
        const aprovada = alvoDoRetrato(lerRetrato(args), "receivable_id");
        if (aprovada && aprovada !== p.contaId) {
          return { error: "Nada foi registrado: a conta vencida mais antiga do cliente mudou depois do pedido. Peça de novo que eu confiro e mostro." };
        }
        const { data, error: eCria } = await ctx.sb.from("collections")
          .insert({ ...p.nova.linha, created_by: ctx.userId || null }).select(CAMPOS).single();
        if (eCria || !data) return { error: `Nada foi registrado: não consegui criar a cobrança (${eCria ? mensagemDoBanco(eCria) : "sem retorno"}).` };
        cobranca = data as CobrancaLida;
        criada = true;
      } else {
        cobranca = r.cobranca;
      }
      const { error } = await ctx.sb.from("collection_contacts").insert({
        collection_id: cobranca.id, contact_type: tipo,
        notes: typeof args.observacao === "string" && args.observacao.trim() ? args.observacao.trim() : null,
        promised_date: promessa, created_by: ctx.userId || null,
      });
      if (error) {
        return {
          error: `Não consegui registrar o contato: ${mensagemDoBanco(error)}` +
            (criada ? `. A cobrança foi criada (${rotuloDaCobranca(cobranca)}); peça de novo para registrar a promessa nela.` : ""),
        };
      }
      return {
        ok: true, cobranca_id: cobranca.id, ...(criada ? { cobranca_criada: true } : {}),
        message: (criada ? `Cobrança criada (${rotuloDaCobranca(cobranca)}) e registrado nela` : `Registrado na cobrança ${rotuloDaCobranca(cobranca)}`) +
          `: ${ROTULO_DO_CONTATO[tipo]}${promessa ? ` para ${ddmm(promessa)}` : ""}.`,
      };
    },
  },
  {
    name: "alterar_cobranca",
    description:
      "Muda a SITUAÇÃO de uma cobrança (pendente, enviada, visualizada, vencida, em_disputa, cancelada — cancelar com motivo) ou o CONTATO " +
      "dela (contato_nome, telefone, whatsapp): 'cancela a cobrança do Flávio, ele já acertou comigo', 'o cliente contestou a cobrança', " +
      "'o WhatsApp de cobrança da MP é 47 9…'. Paga não se marca aqui: registre o pagamento na conta da OS (register_payment), e a " +
      "cobrança ligada fica paga sozinha. Pede confirmação.",
    input_schema: {
      type: "object",
      properties: {
        ...LOCALIZAR,
        situacao: { type: "string", enum: Object.keys(SITUACAO_DITA) },
        motivo: { type: "string", description: "Por que mudar a situação (vai nas observações da cobrança)." },
        contato_nome: { type: "string" },
        telefone: { type: "string" },
        whatsapp: { type: "string" },
      },
    },
    risk: "medium",
    roles: CARGOS_QUE_GRAVAM_COBRANCA,
    preValidar(args) {
      if (args?.situacao && !SITUACAO_DITA[String(args.situacao)]) return { error: "Situação: pendente, enviada, visualizada, vencida, em_disputa ou cancelada." };
      if (!args?.situacao && !args?.contato_nome && !args?.telefone && !args?.whatsapp) {
        return { error: "Diga o que mudar na cobrança: a situação ou o contato." };
      }
      return null;
    },
    retratoDaPendencia: async (args, ctx) => {
      const r = await acharCobranca(ctx.admin, args);
      return ehErro(r) ? null : { cobranca_id: r.cobranca.id };
    },
    async execute(args, ctx) {
      const b = semAcesso(ctx, CARGOS_QUE_GRAVAM_COBRANCA);
      if (b) return b;
      const r = await acharCobranca(ctx.sb, args);
      if (ehErro(r)) return r;
      const m = mudancasDaCobranca(args, r.cobranca);
      if (ehErro(m)) return m;
      const { error } = await ctx.sb.from("collections").update(m.patch).eq("id", r.cobranca.id);
      if (error) return { error: `Não consegui alterar a cobrança: ${mensagemDoBanco(error)}` };
      return { ok: true, cobranca_id: r.cobranca.id, message: `Cobrança ${rotuloDaCobranca(r.cobranca)}: ${m.linhas.join("; ").replace(/\*/g, "")}.` };
    },
  },
];

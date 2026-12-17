import type { ToolCtx, ToolDef } from "./registry.ts";
import { chaveTelefone } from "../phone.ts";
import { chavesForaDoAssistente, FRASE_FORA_DO_ASSISTENTE, foraDoAssistente } from "../parceiro-fora-da-ia.ts";
import { contatosDasEmbarcacoes } from "./vessels.ts";
import { STATUS_OS_ATIVAS } from "../../service-order-status.ts";
// LGPD (leva 8): a descrição da conta a pagar pode ser o nome que o banco escreve com o CPF — sai mascarada.
import { nomeSemCpf as mascararCpfNoTexto } from "../../banking/contraparte.ts";
// Item 9 (17/12/2026): o resumo do cliente (feito das notas aprovadas pelo Claude do PC) no lugar das notas soltas.
import { manterResumoDoCliente, memoriaAtiva, memoriaLigada, podeVerOResumo } from "../memoria/resumo-do-cliente.ts";

// Ficha 360 — visão unificada por entidade (Fase 3 · Etapa 1).
// Ver plans/marineflow-contexto-unificado-escopo.md
//
// PRINCÍPIO: montagem em tempo de LEITURA. Nada aqui copia ou guarda dado — o banco continua
// dono da verdade. Cada seção tem teto próprio para não estourar o contexto do modelo.

const TETO = 5; // itens por seção — retrato, não extrato

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Técnico não vê dinheiro (mesma regra do resto do sistema). */
function podeVerFinanceiro(ctx: ToolCtx): boolean {
  return ctx.userRole !== "technician";
}

/** Prévia amigável de mídia já convertida (🎤/📄/📷) ou ainda crua. */
function previa(body: string | null | undefined): string {
  const b = String(body || "").trim();
  if (b === "[audio]") return "🎤 áudio (não lido)";
  if (b === "[image]") return "📷 imagem (não lida)";
  if (b === "[document]") return "📎 arquivo (não lido)";
  return b.slice(0, 90);
}

/** Rótulo humano do tipo de fio solto. */
const ROTULO_FIO: Record<string, string> = {
  service_order: "ordem de serviço",
  delivery: "entrega de materiais",
  quote: "orçamento",
  receivable: "a receber",
  payable: "a pagar",
  purchase_order: "compra",
  promise: "promessa feita na conversa",
  request: "pedido do contato",
};

/** Fios de dinheiro ficam fora do alcance de quem não vê financeiro. */
const FIOS_FINANCEIROS = new Set(["receivable", "payable"]);

export const entity360Tools: ToolDef[] = [
  {
    name: "get_open_loops",
    description:
      "O QUE ESTÁ EM ABERTO AGORA com um cliente ou fornecedor — os 'fios soltos': OS em andamento, materiais a receber, orçamento aguardando resposta, título vencido, e o que foi prometido na conversa e ainda não virou fato. Use ANTES de responder a um contato, para saber o que já está pendente com ele e não prometer de novo nem duplicar. Já vem ordenado por urgência (atrasado primeiro). Técnico não recebe os fios de dinheiro.",
    input_schema: {
      type: "object",
      properties: {
        entity_type: { type: "string", enum: ["client", "supplier"], description: "Se o fio é de um cliente ou de um fornecedor." },
        entity_id: { type: "string", description: "UUID do cliente ou fornecedor." },
      },
      required: ["entity_type", "entity_id"],
    },
    risk: "low",
    async execute(args, ctx) {
      const { sb } = ctx;
      const { data, error } = await sb.rpc("get_entity_open_loops", {
        p_entity_type: args.entity_type,
        p_entity_id: args.entity_id,
        p_limit: 20,
      });
      if (error) return { error: `Não consegui ler os fios em aberto: ${error.message}` };

      const financeiroOk = podeVerFinanceiro(ctx);
      const linhas = ((data as any[]) || []).filter((l) => financeiroOk || !FIOS_FINANCEIROS.has(l.kind));

      if (linhas.length === 0) {
        return { em_aberto: [], resumo: "Nada em aberto com este contato." };
      }
      const atrasados = linhas.filter((l) => l.atrasado).length;
      return {
        resumo: `${linhas.length} item(ns) em aberto` + (atrasados ? `, ${atrasados} atrasado(s)` : ""),
        em_aberto: linhas.map((l) => ({
          tipo: ROTULO_FIO[l.kind] || l.kind,
          o_que: l.title,
          detalhe: l.detail || null,
          prazo: l.due_at,
          atrasado: l.atrasado,
          prioridade: l.priority,
          os: l.service_order_number || null,
          // 'conversa' = ainda não virou fato no ERP; é o que mais pede confirmação.
          origem: l.source === "erp" ? "sistema" : "conversa",
          vezes_mencionado: l.mentions,
          frase_de_origem: l.evidence || null,
        })),
      };
    },
  },
  {
    name: "get_client_360",
    description:
      "RETRATO COMPLETO de um cliente numa única consulta: dados, ativos e seus equipamentos (com a marina e os CONTATOS de cada embarcação ou veículo — marinheiro, comandante, com contact_id), orçamentos e OS (abertos e últimos), situação financeira, últimas mensagens de WhatsApp e notas fiscais. Use quando pedirem 'me resume o João', 'o que temos com esse cliente', 'como está a conta dele' — em vez de disparar várias buscas. Responda com a SÍNTESE antes do detalhe. Técnico não recebe as seções de dinheiro.",
    input_schema: {
      type: "object",
      properties: { client_id: { type: "string", description: "UUID do cliente (use search_clients para achar)." } },
      required: ["client_id"],
    },
    risk: "low",
    async execute(args, ctx) {
      const { sb } = ctx;
      const financeiroOk = podeVerFinanceiro(ctx);

      // Leituras que decidem a resposta lançam quando falham (o assistente diz que a consulta
      // falhou); engolidas, viravam "cliente não encontrado", "nenhuma OS" ou "sem dívidas" (02/10/2026).
      const { data: cli, error: cliErr } = await sb
        .from("clients")
        .select("id, name, type, cpf_cnpj, phone, whatsapp, email, city, state, notes, active, created_at")
        .eq("id", args.client_id)
        .maybeSingle();
      if (cliErr) throw cliErr;
      if (!cli) return { error: "Cliente não encontrado." };

      // Ativos + equipamentos (o "o quê" para sugerir serviço).
      const { data: ativos } = await sb
        .from("vessels")
        .select("id, name, manufacturer, model, year, asset_type, engine_brand, engine_model, battery_bank_summary, inverter_charger_summary, navigation_electronics_summary, marinas(name, contact_name, phone)")
        .eq("client_id", cli.id)
        .eq("active", true)
        .limit(TETO);
      // Contatos da embarcação e a marina (07/10/2026): "quem é o contato da embarcação do Nelson
      // na marina?" se responde daqui. Erro de leitura lança — "sem contato" por falha levaria a
      // cadastrar o mesmo marinheiro de novo.
      const contatosPorAtivo = await contatosDasEmbarcacoes(sb, ((ativos as any[]) || []).map((v) => v.id));

      // Orçamentos abertos e OS recentes — o que está em jogo agora.
      const { data: oss, error: ossErr } = await sb
        .from("service_orders")
        .select("id, service_order_number, status, quote_status, grand_total, created_at, updated_at, scheduled_start_at")
        .eq("client_id", cli.id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (ossErr) throw ossErr;
      const todas = (oss as any[]) || [];
      const orcamentosAbertos = todas
        .filter((o) => o.status === "draft" && ["sent", "awaiting_approval", "awaiting_deposit"].includes(o.quote_status || ""))
        .slice(0, TETO)
        .map((o) => ({ numero: o.service_order_number, etapa: o.quote_status, valor: r2(Number(o.grand_total) || 0), criado_em: o.created_at }));
      const osEmAndamento = todas
        // Lista única de "trabalho em aberto" (11/10/2026): a literal deixava de fora awaiting_client.
        .filter((o) => STATUS_OS_ATIVAS.includes(o.status))
        .slice(0, TETO)
        .map((o) => ({ numero: o.service_order_number, status: o.status, valor: r2(Number(o.grand_total) || 0), agendado_para: o.scheduled_start_at }));
      const ultimasConcluidas = todas
        .filter((o) => ["completed", "invoiced"].includes(o.status))
        .slice(0, TETO)
        .map((o) => ({ numero: o.service_order_number, status: o.status, valor: r2(Number(o.grand_total) || 0), quando: o.updated_at }));

      // Financeiro (omitido para técnico).
      let financeiro: Record<string, unknown> | null = null;
      if (financeiroOk) {
        const hoje = new Date().toISOString().slice(0, 10);
        // 'overdue' também está em aberto (o list_overdue_receivables já contava; aqui faltava).
        const { data: recs, error: recsErr } = await sb
          .from("receivables")
          .select("amount, balance_amount, due_date, status")
          .eq("client_id", cli.id)
          .in("status", ["pending", "overdue", "partially_paid"]);
        if (recsErr) throw recsErr;
        let aberto = 0, vencido = 0;
        for (const r of (recs as any[]) || []) {
          const v = Number(r.balance_amount ?? r.amount) || 0;
          aberto += v;
          if (r.due_date && r.due_date < hoje) vencido += v;
        }
        financeiro = { em_aberto: r2(aberto), vencido: r2(vencido), titulos_em_aberto: ((recs as any[]) || []).length };
      }

      // Conversa recente — o que ele falou por último.
      const chave = chaveTelefone(cli.whatsapp || cli.phone);
      let mensagens: unknown[] = [];
      // Retorno F4 (P12.4, linha 3): número confirmado de parceiro, com parceiro_historico_na_ia falso, fica fora (falha fecha)
      const foraCliente = chave ? foraDoAssistente(await chavesForaDoAssistente(ctx.admin), cli.whatsapp || cli.phone) : false;
      if (chave && !foraCliente) {
        const { data: msgs } = await sb
          .from("whatsapp_messages")
          .select("direction, body, created_at")
          .like("phone_normalized", `%${chave}`)
          .order("created_at", { ascending: false })
          .limit(TETO);
        mensagens = ((msgs as any[]) || []).map((m) => ({
          quem: m.direction === "inbound" ? "cliente" : "nós",
          quando: m.created_at,
          texto: previa(m.body),
        }));
      }

      // Notas fiscais (só leitura, e só para quem vê financeiro).
      let notas: unknown[] = [];
      if (financeiroOk) {
        const { data: nfs } = await sb
          .from("issued_fiscal_documents")
          .select("document_type, series, number, status, created_at")
          .eq("client_id", cli.id)
          .order("created_at", { ascending: false })
          .limit(3);
        notas = ((nfs as any[]) || []).map((n) => ({
          tipo: n.document_type, numero: n.number ? `${n.series ?? ""}/${n.number}` : null, status: n.status, quando: n.created_at,
        }));
      }

      // Memória da entidade (Etapa 3) — só notas verificadas.
      const { data: notasMem } = await sb
        .from("ai_operator_memory_notes")
        .select("title, body, topic")
        .eq("client_id", cli.id)
        .eq("verification_status", "verified")
        .limit(TETO);

      // Item 9: com memoria_cliente 'sombra' o resumo é mantido sem aparecer; com 'on', quem pode vê-lo recebe o resumo
      // (e as notas aprovadas que chegaram depois dele) no lugar da lista de notas. Sem resumo, a lista de antes.
      // Técnico e vendedor externo: nada muda. Nunca lança (falha = como antes).
      const resumo = memoriaAtiva(ctx.settings) && podeVerOResumo(ctx.userRole)
        ? await manterResumoDoCliente(ctx.admin, cli.id, ctx.settings)
        : null;
      const mostraResumo = memoriaLigada(ctx.settings) && !!resumo?.texto;

      return {
        cliente: {
          id: cli.id, nome: cli.name, tipo: cli.type, documento: cli.cpf_cnpj,
          contato: cli.whatsapp || cli.phone || cli.email || null,
          cidade: [cli.city, cli.state].filter(Boolean).join("/") || null,
          ativo: cli.active, cliente_desde: cli.created_at, observacoes: cli.notes || null,
        },
        ativos: ((ativos as any[]) || []).map((v) => ({
          vessel_id: v.id, nome: v.name,
          modelo: [v.manufacturer, v.model, v.year].filter(Boolean).join(" ") || null,
          tipo: v.asset_type || null,
          equipamentos: [
            v.engine_brand || v.engine_model ? `Motor: ${[v.engine_brand, v.engine_model].filter(Boolean).join(" ")}` : null,
            v.battery_bank_summary ? `Baterias: ${String(v.battery_bank_summary).slice(0, 70)}` : null,
            v.inverter_charger_summary ? `Inversor: ${String(v.inverter_charger_summary).slice(0, 70)}` : null,
            v.navigation_electronics_summary ? `Eletrônica: ${String(v.navigation_electronics_summary).slice(0, 70)}` : null,
          ].filter(Boolean),
          marina: v.marinas ? { nome: v.marinas.name, contato: v.marinas.contact_name || null, telefone: v.marinas.phone || null } : null,
          contatos: contatosPorAtivo[v.id] ?? [],
        })),
        orcamentos_abertos: orcamentosAbertos,
        os_em_andamento: osEmAndamento,
        ultimos_servicos: ultimasConcluidas,
        financeiro: financeiro ?? "(oculto para o seu cargo)",
        conversa_recente: mensagens,
        ...(foraCliente ? { nota: FRASE_FORA_DO_ASSISTENTE } : {}),
        notas_fiscais: financeiroOk ? notas : "(oculto para o seu cargo)",
        ...(mostraResumo
          ? {
            resumo_do_cliente: {
              texto: resumo!.texto,
              feito_em: resumo!.gerado_em,
              regra: "Feito das notas aprovadas. Se contradisser o que está acima (o banco), o banco vence.",
              ...(resumo!.notasNovas.length ? { notas_aprovadas_depois: resumo!.notasNovas.map((n) => `${n.title}: ${n.body}`) } : {}),
            },
          }
          : { memoria: ((notasMem as any[]) || []).map((n) => ({ titulo: n.title, nota: n.body, assunto: n.topic })) }),
      };
    },
  },
  {
    name: "get_supplier_360",
    description:
      "RETRATO COMPLETO de um fornecedor numa única consulta: dados, produtos que ele fornece, ordens de compra recentes, participação nas cotações (respondidas/escolhidas), contas a pagar e últimas mensagens. Use para 'o que temos com esse fornecedor', 'ele é bom de preço?', antes de decidir uma compra.",
    input_schema: {
      type: "object",
      properties: { supplier_id: { type: "string", description: "UUID do fornecedor (use suggest_suppliers ou busque pelo nome)." } },
      required: ["supplier_id"],
    },
    risk: "low",
    roles: ["admin", "financial", "seller", "external_seller"],
    async execute(args, ctx) {
      const { sb } = ctx;
      const { data: sup, error: supErr } = await sb
        .from("suppliers")
        .select("id, name, trade_name, cnpj_cpf, contact_name, phone, email, city, state, payment_terms, active, notes")
        .eq("id", args.supplier_id)
        .maybeSingle();
      if (supErr) throw supErr;
      if (!sup) return { error: "Fornecedor não encontrado." };

      // O que ele fornece (com preço da última compra).
      const { data: prods } = await sb
        .from("product_suppliers")
        .select("cost_price, last_purchase_price, last_purchase_date, lead_time_days, is_preferred, products(name)")
        .eq("supplier_id", sup.id)
        .limit(TETO);

      const { data: ocs } = await sb
        .from("purchase_orders")
        .select("po_number, status, total_amount, expected_date, created_at")
        .eq("supplier_id", sup.id)
        .order("created_at", { ascending: false })
        .limit(TETO);

      // Desempenho em cotação: respondeu quantas, ganhou quantas.
      const { data: resps } = await sb
        .from("quote_responses")
        .select("unit_price, lead_time_days, confirmed, created_at")
        .eq("supplier_id", sup.id)
        .limit(200);
      const totalResp = ((resps as any[]) || []).length;
      const ganhas = ((resps as any[]) || []).filter((r) => r.confirmed).length;

      // Quanto se deve a ele: todas as contas em aberto (o total), a lista só com as primeiras.
      // Conta cancelada guarda o saldo antigo — sem tirar paga e cancelada, ela aparecia como
      // dívida; e a falha da leitura virava "nenhuma conta a pagar" (02/10/2026).
      const { data: contasTodas, error: contasErr } = await sb
        .from("payables")
        .select("description, amount, balance_amount, due_date, status")
        .eq("supplier_id", sup.id)
        .gt("balance_amount", 0)
        .not("status", "in", "(paid,cancelled)")
        .order("due_date", { ascending: true })
        .limit(500);
      if (contasErr) throw contasErr;
      const contas = ((contasTodas as any[]) || []).slice(0, TETO);
      const totalDevido = r2(((contasTodas as any[]) || []).reduce((s, c) => s + (Number(c.balance_amount ?? c.amount) || 0), 0));

      const chave = chaveTelefone(sup.phone);
      let mensagens: unknown[] = [];
      // Retorno F4 (P12.4, linha 4): o mesmo da linha 3
      const foraFornecedor = chave ? foraDoAssistente(await chavesForaDoAssistente(ctx.admin), sup.phone) : false;
      if (chave && !foraFornecedor) {
        const { data: msgs } = await sb
          .from("whatsapp_messages")
          .select("direction, body, created_at")
          .like("phone_normalized", `%${chave}`)
          .order("created_at", { ascending: false })
          .limit(TETO);
        mensagens = ((msgs as any[]) || []).map((m) => ({
          quem: m.direction === "inbound" ? "fornecedor" : "nós",
          quando: m.created_at,
          texto: previa(m.body),
        }));
      }

      const { data: notasMem } = await sb
        .from("ai_operator_memory_notes")
        .select("title, body, topic")
        .eq("supplier_id", sup.id)
        .eq("verification_status", "verified")
        .limit(TETO);

      return {
        fornecedor: {
          id: sup.id, nome: sup.name, nome_fantasia: sup.trade_name, documento: sup.cnpj_cpf,
          contato: sup.contact_name || null, telefone: sup.phone || null, email: sup.email || null,
          cidade: [sup.city, sup.state].filter(Boolean).join("/") || null,
          condicao_pagamento: sup.payment_terms || null, ativo: sup.active, observacoes: sup.notes || null,
          tem_whatsapp: !!sup.phone,
        },
        fornece: ((prods as any[]) || []).map((p) => ({
          produto: p.products?.name || "—",
          preferencial: !!p.is_preferred,
          custo: p.cost_price != null ? r2(Number(p.cost_price)) : null,
          ultima_compra: p.last_purchase_date || null,
          ultimo_preco: p.last_purchase_price != null ? r2(Number(p.last_purchase_price)) : null,
          prazo_dias: p.lead_time_days ?? null,
        })),
        ordens_de_compra: ((ocs as any[]) || []).map((o) => ({
          numero: o.po_number, status: o.status, total: r2(Number(o.total_amount) || 0),
          previsao: o.expected_date, criada_em: o.created_at,
        })),
        desempenho_em_cotacao: {
          respostas_registradas: totalResp,
          vezes_escolhido: ganhas,
          aproveitamento_pct: totalResp > 0 ? Math.round((ganhas / totalResp) * 100) : null,
        },
        total_devido_a_ele: totalDevido,
        quantidade_de_contas_em_aberto: ((contasTodas as any[]) || []).length,
        contas_a_pagar_em_aberto: contas.map((c) => ({
          descricao: mascararCpfNoTexto(c.description ?? null), saldo: r2(Number(c.balance_amount ?? c.amount) || 0), vencimento: c.due_date, status: c.status,
        })),
        conversa_recente: mensagens,
        ...(foraFornecedor ? { nota: FRASE_FORA_DO_ASSISTENTE } : {}),
        memoria: ((notasMem as any[]) || []).map((n) => ({ titulo: n.title, nota: n.body })),
      };
    },
  },
];

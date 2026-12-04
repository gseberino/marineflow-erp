import { blockTechnician, NON_TECHNICIAN_ROLES, type ToolDef } from "./registry.ts";
import { horariosDeBrasilia } from "../fuso.ts";
import { dayOverloadNotice } from "./agenda.ts";
import { recalcularOSComCascata } from "../../receivables/cascata.ts";
import { validadePadraoDoOrcamento } from "../validade-orcamento.ts";
import { acharOS } from "./os-referencia.ts";
import { servicoComMesmoNome } from "./products.ts";
import { ehErro } from "./caixa.ts";
import { reais } from "../../papelada/texto.ts";
import { cancelarItemLigado, type SinalDeQueOClienteViu, sinalDeQueOClienteViu } from "./item-cancelado-sinais.ts";
import { ROTULOS_STATUS_OS, STATUS_OS, statusAoAgendar, type StatusOS } from "../../service-order-status.ts";
import { modoDaPropostaNoBanco } from "../../agenda-modo.ts";
import { canalDaRpc, ehDataCalculada, type ResultadoParaOModelo, resultadoDoRascunho } from "../../agenda/rpc-das-ferramentas.ts";
import { modoDaLeituraNoBanco } from "../../agenda/executar.ts";
import { argumentosDaPortaCompleta, ehPortaAusente, ehSemDireitoNaPorta, statusPelaTelaSemAPorta } from "../../porta-ausente.ts";
import {
  comecaComAsPalavras, instantesEmSequencia, linhaDitaForaDoNome, numerarComCancelados, numeroDito, ORDINAIS, ordinalDito,
  semAcento as semAcentoDaLinha, temAsPalavras, temOOrdinalNoNome,
} from "../../linhas-da-os.ts";

/** Os status que a porta única de status do banco decide (Agenda de Produção, Fase 2, P4). */
const STATUS_DE_AGENDA = ["open", "approved", "scheduled", "in_progress", "awaiting_parts", "awaiting_client"];

/**
 * (Revisão da Fase 2) O pedido de marcar com a agenda automática ligada: o dia como o dono disse (quando, e o até se ele
 * disse) e as palavras dele (trecho), em que o banco confere o dia. Data ISO é o modelo calculando: volta. O trecho nunca
 * vira o próprio quando. Nada é chamado quando falta algo.
 */
export function pedidoDeMarcar(args: Record<string, unknown>): { quando: string; ate: string | null; trecho: string } | { error: string } {
  const txt = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const quando = txt(args.quando);
  const ate = txt(args.ate);
  const trecho = txt(args.trecho);
  if (!quando) {
    return { error: "Com a agenda automática ligada, passe em quando o dia como o dono disse (\"quinta\", \"dia 5\") e em trecho as palavras dele. Nada foi chamado." };
  }
  if (ehDataCalculada(quando) || ehDataCalculada(ate)) {
    return { error: "Passe o dia como o dono falou (\"quinta\", \"dia 5\", \"03/11\"), sem calcular: com a agenda automática ligada o dia vem do banco. Nada foi chamado." };
  }
  if (!trecho) {
    return { error: "Falta trecho: copie as palavras do dono sobre este pedido (é nelas que o banco confere o dia). Nada foi chamado." };
  }
  return { quando, ate: ate || null, trecho };
}

/**
 * (Revisão da Fase 2) A resposta do marcar com a agenda ligada. A recusa do banco ("Não cabe qui 29/10…") vira error,
 * para o "sim" do cartão nunca dizer "executado"; a releitura vai marcada como só rascunho (so_rascunho), e o "sim"
 * mostra a releitura com o pedido de *grava* (textoDoSim, agent.ts) — nada foi marcado ainda.
 */
export function resultadoDeMarcar(r: ResultadoParaOModelo): ResultadoParaOModelo & { error?: string; so_rascunho?: true } {
  return r.ok ? { ...r, so_rascunho: true } : { ...r, error: r.texto || "A agenda não aceitou o pedido." };
}

/**
 * Recalcula os totais da OS após inserir/alterar item — best-effort, não deve derrubar a
 * tool que a chama. O builder do supabase-js (.rpc()/.from()) só implementa `.then()`
 * (PromiseLike), não `.catch()`/`.finally()` como uma Promise nativa — encadear
 * `.catch()` direto nele (sem antes dar await) lança "X.catch is not a function". Bug real
 * que quebrava add_material_to_order e as demais tools desta lista (todas usavam esse
 * padrão): o INSERT já tinha sido gravado com sucesso quando o erro estourava aqui, então
 * a tool reportava falha para um item que na verdade JÁ estava na OS — levando a IA a
 * tentar de novo e duplicar a linha.
 */
async function recalcSoTotals(sb: any, soId: string | undefined | null): Promise<void> {
  if (!soId) return;
  try {
    // [MF-AUD-009] Passou a propagar para os recebíveis. Antes chamava só a RPC, que atualiza
    // `service_orders` e para por aí: o agente mudava o valor da OS e o título a receber
    // ficava com o valor antigo, sem erro nenhum.
    const r = await recalcularOSComCascata(sb, soId);
    if (r.bloqueado) {
      // Aqui NÃO é best-effort. Este é o caso caro: reduzir a OS abaixo do que o cliente já
      // pagou. A tela bloqueia de propósito, e o agente precisa bloquear igual — senão a
      // mesma operação é recusada para uma pessoa e aceita para a IA.
      throw new Error(r.motivo ?? "Alteração bloqueada: total abaixo do já pago.");
    }
  } catch (e) {
    // Recalcular total continua best-effort; o piso do já pago, não.
    if (e instanceof Error && /abaixo do (valor já pago|já pago)/i.test(e.message)) throw e;
  }
}

// Um item de OS/orçamento vive em UMA de duas tabelas: produtos em service_order_parts,
// serviços/materiais em service_order_services. As tools de editar/remover precisam achar
// o item em qualquer das duas, por id (vindo de get_service_order) ou por descrição.
export type SoItem = {
  table: "service_order_parts" | "service_order_services";
  id: string;
  label: string;
  quantity: number;
  unit_price: number;
  total: number;
  /** Desconto da linha em R$ (fonte da verdade; discount_pct pode estar velho). O total da linha já vem líquido dele. */
  discount_amount: number;
  /** Só para peças (produtos) — necessário para mover estoque no editar/remover. */
  product_id?: string | null;
  unit_cost?: number;
  /** Só para serviços: o número dele na via e na tela (posição em created_at, id). Peça não tem número. */
  numero?: number;
};

// Peça identificável que entra como texto livre fica fora do estoque, do BI e da NF-e — o item
// vira uma linha de "serviço" que ninguém consegue comprar, contar nem faturar. A regra existia
// só no system prompt, enterrada no meio de ~20k tokens, e era desobedecida na prática: em 60
// dias, add_material_to_order e remove_service_order_item empataram em 44 usos cada — o padrão
// de quem adiciona errado e desfaz. Verificar aqui é mais confiável que lembrar lá.
//
// AVISA, não bloqueia: a heurística é boa mas não é perfeita, e travar um pedido legítimo por
// causa de uma palavra seria pior que a doença. O aviso chega no retorno da tool, no momento em
// que a decisão está sendo tomada.
const PALAVRAS_DE_ITEM_FISICO = [
  "cabo", "conector", "bateria", "disjuntor", "fusivel", "fusível", "inversor", "carregador",
  "controlador", "sensor", "bomba", "motor", "terminal", "parafuso", "lampada", "lâmpada",
  "farol", "rele", "relé", "antena", "modulo", "módulo", "placa", "filtro", "mangueira",
  "abracadeira", "abraçadeira", "borne", "tomada", "interruptor", "luminaria", "luminária",
  "refletor", "alto-falante", "display", "chicote", "painel solar", "porta fusivel", "porta fusível",
];
// Sinais de que é mesmo um conjunto/estimativa ou uma cobrança não-física — uso legítimo.
const PALAVRAS_DE_CONJUNTO = [
  "materiais", "insumos", "diversos", "conjunto", "kit", "frete", "deslocamento", "taxa",
  "estimativa", "mao de obra", "mão de obra", "servico", "serviço", "instalacao", "instalação",
  "hora", "visita", "verba", "sortidos", "variados",
];

export function avisoDeItemFisico(nome: string): string | null {
  const n = nome.toLowerCase();
  if (PALAVRAS_DE_CONJUNTO.some((p) => n.includes(p))) return null;
  const achou = PALAVRAS_DE_ITEM_FISICO.find((p) => n.includes(p));
  if (!achou) return null;
  return (
    `"${nome}" parece uma peça, não uma cobrança. Item físico deveria ser PRODUTO: create_product ` +
    `(nome + preço; sem NCM entra como pendente, o que já basta para o orçamento) e depois ` +
    `add_service_order_item. Como está, a linha ficou em SERVIÇOS — fora do estoque, do BI e da ` +
    `nota fiscal. Se for mesmo uma estimativa em conjunto, ignore este aviso. Para corrigir: ` +
    `create_product + add_service_order_item + remove_service_order_item desta linha.`
  );
}

/** Uma linha da vitrine do item cancelado (F3), como as tools a leem. */
export type ItemCanceladoDaOS = {
  id: string;
  tipo: "servico" | "peca";
  ordem_em: string | null;
  nome: string;
  quantidade: number;
  total: number;
  cancelado_em: string;
  motivo?: string | null;
  cancelado_por?: string | null;
  /** Só serviço: o número fixo dele (IC-05). */
  numero?: number;
};

/** Os itens cancelados a pedido do cliente (vitrine, F1), na ordem `ordem_em, id`. Leitura que falha lança. */
async function loadItensCancelados(sb: any, soId: string): Promise<ItemCanceladoDaOS[]> {
  const { data, error } = await sb
    .from("service_order_itens_cancelados")
    .select("id, tipo, ordem_em, nome, quantidade, total, cancelado_em, motivo, cancelado_por")
    .eq("service_order_id", soId)
    .order("ordem_em", { ascending: true }).order("id", { ascending: true });
  if (error) throw new Error(`Não consegui ler os itens cancelados do orçamento/OS: ${error.message}`);
  return ((data || []) as ItemCanceladoDaOS[]).map((c) => ({ ...c, quantidade: Number(c.quantidade) || 0, total: Number(c.total) || 0 }));
}

/** "26/11" no fuso de Brasília. */
export const diaMesBR = (iso: string | null | undefined) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? "" : new Date(ms).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
};

/**
 * Remover/editar um item que está CANCELADO (F3): a linha não existe mais nas tabelas vivas, então sem isto o modelo
 * ouvia "não achei" e dizia ao dono que o item não existe. Pelo item_id ou pelo nome — só quando nenhum item vivo
 * casa —, devolve a recusa: "está cancelado desde dd/mm; para mexer, reative".
 *
 * Número ou ordinal sozinho ("tira o 4", "o quarto") NÃO recusa aqui (revisão da F3): o "4" do cartão da proposta
 * costuma ser uma peça, e "o quarto" pode ser o cômodo — quem responde é a pergunta de `perguntaDoNumero`, que só
 * acrescenta o cancelado como informação. A exceção é a OS sem nenhum item vivo: aí não há o que perguntar.
 */
function dicaDoCancelado(items: SoItens, itemId: unknown, descricao: unknown, acao: "remover" | "editar"): Record<string, unknown> | null {
  const cancelados = items.cancelados ?? [];
  if (!cancelados.length) return null;
  let achado: ItemCanceladoDaOS | undefined;
  if (itemId) achado = cancelados.find((c) => c.id === itemId);
  else if (descricao) {
    const n = numeroDito(descricao) ?? ordinalDito(descricao);
    if (n !== null) {
      if (items.length > 0) return null; // pergunta (perguntaDoNumero), com o cancelado como informação
      achado = cancelados.find((c) => c.tipo === "servico" && c.numero === n);
    } else {
      const { item, matches } = resolveSoItem(items, undefined, String(descricao));
      if (!item && !(matches && matches.length)) {
        const q = semAcentoDaLinha(descricao);
        const porNome = cancelados.filter((c) => semAcentoDaLinha(c.nome) === q || temAsPalavras(c.nome, descricao));
        if (porNome.length === 1) achado = porNome[0];
      }
    }
  }
  if (!achado) return null;
  const quem = achado.tipo === "servico" && achado.numero ? `o serviço ${achado.numero} (${achado.nome})` : `"${achado.nome}"`;
  return {
    error: `Não dá para ${acao}: ${quem} está cancelado a pedido do cliente desde ${diaMesBR(achado.cancelado_em)}. ` +
      `Para mexer nele, ele precisa ser reativado primeiro (cancelar_item_do_orcamento com reativar: true, se ela estiver na sua lista de ferramentas; senão, pela tela).`,
    nada_alterado: true,
    item_cancelado: { item_id: achado.id, ...(achado.numero ? { numero: achado.numero } : {}), descricao: achado.nome },
  };
}

/** Os itens vivos, com os cancelados ao lado (para o número fixo e a dica). */
export type SoItens = SoItem[] & { cancelados?: ItemCanceladoDaOS[] };

// Leitura que falha LANÇA (o agent.ts devolve { error }): engolida, uma falha virava "Item não encontrado", dito como
// fato. Na ordem da via (created_at, id), e cada serviço com o número dele (porte da via v2, F0) — que conta os
// cancelados (F3 do item cancelado, IC-05).
export async function loadSoItems(sb: any, soId: string): Promise<SoItens> {
  const { data: parts, error: erroPecas } = await sb
    .from("service_order_parts")
    .select("id, product_id, quantity, unit_sale_snapshot, unit_cost_snapshot, line_total_sale, discount_amount, products(name)")
    .eq("service_order_id", soId)
    .order("created_at", { ascending: true }).order("id", { ascending: true });
  if (erroPecas) throw new Error(`Não consegui ler as peças do orçamento/OS: ${erroPecas.message}`);
  const { data: services, error: erroServicos } = await sb
    .from("service_order_services")
    .select("id, created_at, name_snapshot, quantity, unit_price_snapshot, line_total, discount_amount")
    .eq("service_order_id", soId)
    .order("created_at", { ascending: true }).order("id", { ascending: true });
  if (erroServicos) throw new Error(`Não consegui ler os serviços do orçamento/OS: ${erroServicos.message}`);
  const cancelados = await loadItensCancelados(sb, soId);
  const numeracao = numerarComCancelados(
    (services || []) as Array<{ id: string; created_at?: string | null }>,
    cancelados.filter((c) => c.tipo === "servico"),
  );
  const numeroDe = new Map(numeracao.vivos.map((l) => [l.id, l.numero]));
  const numeroDoCancelado = new Map(numeracao.cancelados.map((c) => [c.id, c.numero]));
  const partItems: SoItem[] = (parts || []).map((p: any) => ({
    table: "service_order_parts",
    id: p.id,
    label: p.products?.name || "Produto",
    quantity: Number(p.quantity) || 0,
    unit_price: Number(p.unit_sale_snapshot) || 0,
    total: Number(p.line_total_sale) || 0,
    discount_amount: Number(p.discount_amount) || 0,
    product_id: p.product_id ?? null,
    unit_cost: Number(p.unit_cost_snapshot) || 0,
  }));
  const svcItems: SoItem[] = (services || []).map((s: any, i: number) => ({
    table: "service_order_services",
    id: s.id,
    label: s.name_snapshot || "Serviço",
    quantity: Number(s.quantity) || 0,
    unit_price: Number(s.unit_price_snapshot) || 0,
    total: Number(s.line_total) || 0,
    discount_amount: Number(s.discount_amount) || 0,
    product_id: null,
    unit_cost: 0,
    numero: numeroDe.get(s.id) ?? i + 1,
  }));
  return Object.assign([...partItems, ...svcItems], {
    cancelados: cancelados.map((c) => (numeroDoCancelado.has(c.id) ? { ...c, numero: numeroDoCancelado.get(c.id) } : c)),
  });
}

/**
 * A descrição é só um número ("4", "o 4", "serviço 4", ou o ordinal "o quarto")? Então remover/editar NÃO executa: pergunta. O cartão da proposta
 * do assistente numera peças e mão de obra JUNTAS (quote-builder), e logo depois de aprovar, "tira o 4" quase sempre é
 * uma peça — já o número da via é só de serviço. Devolve a pergunta com o serviço N (se existir) e as peças à parte,
 * sem número; `null` = a descrição não é número (segue o caminho do nome).
 */
export function perguntaDoNumero(items: SoItem[], descricao: unknown, acao: "remover" | "editar" | "cancelar"): Record<string, unknown> | null {
  // O ordinal por extenso também ("o quarto" casava calado com "Ar-condicionado do quarto"; revisão da F0, achador-2).
  const numero = numeroDito(descricao);
  const ordinal = numero === null ? ordinalDito(descricao) : null;
  const n = numero ?? ordinal;
  if (n === null) return null;
  const servicos = items.filter((i) => i.table === "service_order_services");
  const pecas = items.filter((i) => i.table === "service_order_parts");
  const servico = servicos.find((s) => s.numero === n);
  // O serviço N cancelado a pedido do cliente (F3): entra como INFORMAÇÃO na pergunta, não como recusa — o número
  // pode ser a peça do cartão ou o cômodo do ordinal (revisão da F3). Não vira opção: não se mexe nele.
  const cancelado = servico ? undefined : (items as SoItens).cancelados?.find((c) => c.tipo === "servico" && c.numero === n);
  const sobreOCancelado = cancelado
    ? ` O serviço ${n} da via ("${cancelado.nome}") está cancelado a pedido do cliente desde ${diaMesBR(cancelado.cancelado_em)}: ` +
      `não se mexe nele (para isso, ele precisa ser reativado primeiro).`
    : "";
  const itemCancelado = cancelado
    ? { item_cancelado: { item_id: cancelado.id, numero: n, descricao: cancelado.nome } }
    : {};
  const opcao = (s: SoItem) => ({ item_id: s.id, numero: s.numero, descricao: `${s.numero} · ${s.label}`, quantidade: s.quantity, total: s.total });
  const avisoDasPecas = pecas.length
    ? ` As peças não têm número na via (o número do cartão da proposta conta peças e mão de obra juntas): se for uma peça, use o item_id dela em pecas.`
    : "";
  const dito = String(descricao).trim();
  // "o quarto" também é o cômodo: o item com a palavra no nome (serviço ou peça) entra nas opções ao lado do serviço N,
  // como no acharLinha. Só com o serviço 4 nas opções, o modelo confirmava com o dono só ele e o "sim" saía para o item
  // errado (revisão final, c-4).
  const peloNome = ordinal === null ? [] : items.filter((i) => i !== servico && temOOrdinalNoNome(i.label, ordinal));
  if (peloNome.length) {
    const opcaoDoNome = (i: SoItem) => (i.table === "service_order_services"
      ? opcao(i)
      : { item_id: i.id, descricao: i.label, quantidade: i.quantity, total: i.total });
    const doNumero = servico
      ? `o serviço ${n} da via ("${servico.label}")`
      : cancelado
      ? `o serviço ${n} da via ("${cancelado.nome}", cancelado a pedido do cliente)`
      : `o serviço ${n} (este orçamento/OS tem ${servicos.length} serviço${servicos.length === 1 ? "" : "s"})`;
    return {
      needs_choice: true,
      nada_alterado: true,
      message: `"${dito}" pode ser ${doNumero} ou o que tem "${ORDINAIS[n - 1]}" no nome: ` +
        `${peloNome.map((i) => opcaoDoNome(i).descricao).join("; ")}. Pergunte ao dono qual é para ${acao} e passe o item_id — ` +
        `não ${acao} sem a confirmação.${sobreOCancelado}${avisoDasPecas}`,
      options: [...(servico ? [opcao(servico)] : []), ...peloNome.map(opcaoDoNome)],
      pecas: pecas.map((p) => ({ item_id: p.id, descricao: p.label, quantidade: p.quantity, total: p.total })),
      ...itemCancelado,
    };
  }
  return {
    needs_choice: true,
    nada_alterado: true,
    message: servico
      ? `"${dito}" é só um número. O serviço ${n} da via é "${servico.label}" — é esse que é para ${acao}? Confirme com o dono e passe o item_id.${avisoDasPecas}`
      : cancelado
      ? `"${dito}" é só um número.${sobreOCancelado} Pergunte ao dono qual item ${acao} e passe o item_id.${avisoDasPecas}`
      : `"${dito}" é só um número, e este orçamento/OS tem ${servicos.length} serviço${servicos.length === 1 ? "" : "s"}: não existe o serviço ${n}. Pergunte qual item ${acao} e passe o item_id.${avisoDasPecas}`,
    options: servico ? [opcao(servico)] : servicos.map(opcao),
    pecas: pecas.map((p) => ({ item_id: p.id, descricao: p.label, quantidade: p.quantity, total: p.total })),
    ...itemCancelado,
  };
}

/**
 * Não achou pelo nome inteiro (nem nome igual nem palavra inteira): PERGUNTA, nunca "Item não encontrado" seco — que o
 * modelo repassava ao dono como "o item não existe" ("tira a abraçadeira" com a peça "Abraçadeiras nylon"). Nas opções,
 * os parecidos pelo começo de palavra (a mesma regra do último passo do acharLinha); sem nenhum, todos os itens:
 * serviços como "N · nome" e peças à parte. Nunca executa pelo começo de palavra (revisão da F0, achador-3).
 */
export function perguntaDoNome(items: SoItem[], descricao: unknown, acao: "remover" | "editar" | "cancelar"): Record<string, unknown> {
  const dito = String(descricao ?? "").trim();
  const descricaoDe = (i: SoItem) => (i.table === "service_order_services" && i.numero ? `${i.numero} · ${i.label}` : i.label);
  const opcao = (i: SoItem) => ({
    item_id: i.id,
    ...(i.table === "service_order_services" ? { numero: i.numero ?? null } : {}),
    descricao: descricaoDe(i),
    quantidade: i.quantity,
    total: i.total,
  });
  const parecidos = items.filter((i) => comecaComAsPalavras(i.label, dito));
  if (parecidos.length) {
    return {
      needs_choice: true,
      nada_alterado: true,
      message: `Não achei "${dito}" pelo nome inteiro. Parecido${parecidos.length === 1 ? "" : "s"}: ` +
        `${parecidos.map(descricaoDe).join("; ")}. Pergunte ao dono se é ${parecidos.length === 1 ? "esse" : "um desses"} ` +
        `o item a ${acao} e passe o item_id — não ${acao} sem a confirmação.`,
      options: parecidos.map(opcao),
    };
  }
  const servicos = items.filter((i) => i.table === "service_order_services");
  const pecas = items.filter((i) => i.table === "service_order_parts");
  return {
    needs_choice: true,
    nada_alterado: true,
    message: `Não achei "${dito}" neste orçamento/OS. Mostre os itens ao dono, pergunte qual ${acao} e passe o item_id.`,
    options: servicos.map(opcao),
    pecas: pecas.map(opcao),
  };
}

// Espelha o movimento de estoque do frontend (use-service-orders.ts): baixa no add-da-peça,
// estorno no remover, ajuste no editar. `delta` = variação em products.stock_quantity
// (negativo = baixa; positivo = devolução). Só para PEÇAS (produto) — serviço/material não
// tem estoque. Segue o mesmo padrão read-then-update não-atômico da tela (sem piso em 0,
// igual ao frontend). Best-effort: não deve derrubar a tool que a chama.
export async function applyStockDelta(
  sb: any,
  productId: string | null | undefined,
  delta: number,
  soId: string,
  unitCost: number,
): Promise<void> {
  if (!productId || !delta) return;
  try {
    // Modelo de estoque v2 (flag app_settings.stock_model_v2='on'): o banco gerencia estoque
    // (reserva na OS comprometida, baixa física na conclusão). Aqui NÃO mexemos no físico —
    // senão haveria dupla contagem. Com a flag OFF, comportamento idêntico ao de hoje.
    const { data: flag } = await sb.from("app_settings").select("value").eq("key", "stock_model_v2").maybeSingle();
    if (String(flag?.value ?? "").toLowerCase() === "on") return;

    const { data: prod } = await sb.from("products").select("stock_quantity").eq("id", productId).maybeSingle();
    const current = Number(prod?.stock_quantity) || 0;
    await sb.from("products").update({ stock_quantity: current + delta }).eq("id", productId);
    await sb.from("inventory_movements").insert({
      product_id: productId,
      movement_type: delta < 0 ? "service_order_usage" : "return",
      quantity_delta: delta,
      reference_type: "service_order",
      reference_id: soId,
      unit_cost_snapshot: unitCost,
    });
  } catch (_e) {
    // Best-effort — igual ao padrão do frontend; não interrompe a tool.
  }
}

// Resolve um item por id (exato) ou por descrição: nome igual (sem acento/caixa) ou todas as palavras ditas como
// palavras INTEIRAS do nome (F0 da via v2: o `includes` fazia "4" achar "…LiFePO4" e apagá-la). Retorna { item }
// quando há exatamente um; { matches } quando a descrição é ambígua (>1) — ou quando o único achado só casou porque o
// "linha" do começo saiu como rótulo ("a linha de combustível" → "Filtro de combustível"): aí o handler pergunta
// (perguntaDoNome), nunca apaga nem edita (revisão final, c-2). Número sozinho nem chega aqui (perguntaDoNumero).
export function resolveSoItem(items: SoItem[], itemId?: string, description?: string): { item?: SoItem; matches?: SoItem[] } {
  if (itemId) {
    const item = items.find((i) => i.id === itemId);
    return item ? { item } : {};
  }
  if (description) {
    const q = semAcentoDaLinha(description);
    const iguais = items.filter((i) => semAcentoDaLinha(i.label) === q);
    if (iguais.length === 1) return { item: iguais[0] };
    if (iguais.length > 1) return { matches: iguais };
    const matches = items.filter((i) => temAsPalavras(i.label, description));
    if (matches.length === 1 && !linhaDitaForaDoNome(matches[0].label, description)) return { item: matches[0] };
    return { matches };
  }
  return {};
}

// Total atual (após recalc) + margem BRUTA sobre custo de peças. Serviço/mão de obra não tem
// custo registrado, então esta margem cobre só o custo de produtos — rotulada como tal.
async function soTotalsSummary(sb: any, soId: string): Promise<{ total_atual: number; custo_pecas: number; margem_bruta_pct: number | null }> {
  const { data: so } = await sb.from("service_orders").select("grand_total").eq("id", soId).maybeSingle();
  const { data: parts } = await sb.from("service_order_parts").select("line_total_cost").eq("service_order_id", soId);
  const custoPecas = (parts || []).reduce((a: number, p: any) => a + (Number(p.line_total_cost) || 0), 0);
  const grand = Number(so?.grand_total) || 0;
  const margemBrutaPct = grand > 0 ? Math.round(((grand - custoPecas) / grand) * 1000) / 10 : null;
  return { total_atual: grand, custo_pecas: Math.round(custoPecas * 100) / 100, margem_bruta_pct: margemBrutaPct };
}

// Bloqueia edição/remoção de item em OS que não deve mais mudar. Cancelada tem total
// "congelado" de propósito (ver recalc_so_totals) e faturada desincronizaria o financeiro.
async function assertEditableSo(sb: any, soId: string): Promise<{ error: string } | null> {
  const { data: so } = await sb.from("service_orders").select("status").eq("id", soId).maybeSingle();
  if (!so) return { error: "Orçamento/OS não encontrado." };
  if (so.status === "cancelled") return { error: "OS cancelada não pode ser editada." };
  if (so.status === "invoiced") return { error: "OS já faturada não pode ter itens alterados." };
  return null;
}

/**
 * O cliente que chama a porta: o admin do turno (service_role), porque a migration só dá EXECUTE ao service_role. No
 * painel o sb é o JWT do usuário (authenticated → 42501); o admin do painel é clienteServicoComAtor e leva quem pediu
 * ao histórico. Não amplia o alcance: a RLS de service_order_parts/services já liberava tudo a qualquer authenticated.
 * No WhatsApp e no erp-mcp sb e admin são o mesmo adminDoTurno.
 */
// deno-lint-ignore no-explicit-any
function portaDoItem(sb: any, admin: any): any {
  return admin ?? sb;
}

/**
 * Item cancelado, F5 (D7 do PLANO): antes de APAGAR um item de documento que o cliente já viu, pergunta "cancelar (fica
 * riscado e dá para reativar) ou apagar de vez?". null = segue apagando: cancelar item desligado (ou a leitura do
 * interruptor falhou — o comportamento de sempre) ou rascunho sem sinal nenhum. Sinal que não deu para ler pergunta
 * também (lado seguro: nada é apagado). `db` = o admin do turno (as revisões só abrem para o service_role).
 */
// deno-lint-ignore no-explicit-any
async function perguntaCancelarOuApagar(db: any, soId: string, item: SoItem, cargo: string | undefined): Promise<Record<string, unknown> | null> {
  try {
    if (!(await cancelarItemLigado(db))) return null;
  } catch {
    return null;
  }
  let viu: SinalDeQueOClienteViu | null;
  let falha = "";
  try {
    viu = await sinalDeQueOClienteViu(db, soId);
  } catch (e) {
    viu = null;
    falha = String((e as Error)?.message ?? e);
  }
  if (!viu && !falha) return null;
  const descricao = item.table === "service_order_services" && item.numero ? `${item.numero} · ${item.label}` : item.label;
  const doc = viu?.documento ?? "o documento";
  const artigo = /^OS\b/i.test(doc) ? "A" : "O";
  const soEscritorio = cargo === "admin" || cargo === "financial" ? "" : " (cancelar é com administrador ou financeiro)";
  const message = falha
    ? `Não consegui conferir se o cliente já viu o documento (${falha}). Cancelar "${descricao}" (fica riscado e dá para reativar)${soEscritorio} ou apagar de vez? Pergunte ao dono.`
    : `${artigo} ${doc} ${viu!.so_emitida ? "pode já ter ido ao cliente" : "já foi ao cliente"}${viu!.revisao ? ` (Rev. ${viu!.revisao})` : ""}: ${viu!.sinal}. Cancelar "${descricao}" ` +
      `(fica riscado e dá para reativar)${soEscritorio} ou apagar de vez? Pergunte ao dono.`;
  return {
    needs_choice: true,
    nada_alterado: true,
    message,
    options: [
      {
        escolha: "cancelar",
        descricao: "Cancelar a pedido do cliente (fica riscado; dá para reativar)",
        ferramenta: "cancelar_item_do_orcamento",
        argumentos: { service_order_id: soId, itens: [item.id] },
      },
      {
        escolha: "apagar_de_vez",
        descricao: "Apagar de vez (foi lançado errado)",
        ferramenta: "remove_service_order_item",
        argumentos: { service_order_id: soId, item_id: item.id, apagar_de_vez: true },
      },
    ],
    instruction:
      "Nada foi apagado. Cancelar: cancelar_item_do_orcamento com este item (junto dos outros que o cliente recusou, numa " +
      "chamada só). Apagar de vez: remove_service_order_item de novo com apagar_de_vez = true.",
  };
}

/**
 * Conserto "piso" (item cancelado): remover/editar item vão pela porta SQL public.os_item_alterar, que grava a linha,
 * recalcula e redistribui as contas numa transação só — a recusa desfaz tudo. Aqui só a frase de cada recusa.
 * MF002 = o total ficaria abaixo do já pago; MF003 = uma conta sem pagamento ficaria zerada (o já pago cobre o novo
 * total, ou nada foi pago e o total vai a zero; decisão 1-A: recusar; a F2 da feature passa a cancelar a conta).
 * Concorrência (40P01/55P03): pede para tentar de novo, sem repetir sozinho. O resto chega com a mensagem do banco.
 */
export function fraseDaPorta(error: { code?: string; message?: string } | null, acao: "remover" | "editar", label: string): string {
  const nao = acao === "remover" ? "Não apaguei" : "Não alterei";
  const msg = String(error?.message ?? "erro desconhecido").trim();
  switch (error?.code) {
    case "MF002":
      return `${nao} "${label}": ${msg}. Nada foi alterado.`;
    case "MF003":
      return `${nao} "${label}": ${msg}. Se é uma troca, adicione o item novo antes; se não, cancele essa conta no ` +
        `Financeiro e tente de novo. Nada foi alterado.`;
    case "40P01":
    case "55P03":
      return "O financeiro desta OS mudou agora; tente de novo. Nada foi alterado.";
    default:
      return `Nada foi alterado: ${msg}`;
  }
}

/** O que a porta fez nas contas a receber, em frases curtas para o modelo repassar ao dono. */
export function resumoDasParcelas(rec: unknown): { parcelas?: string[]; avisos?: string[] } {
  const r = (rec ?? {}) as { alteradas?: unknown; avisos?: unknown };
  const parcelas = (Array.isArray(r.alteradas) ? r.alteradas : []).map((a: any) => {
    const nome = String(a?.descricao || "conta");
    const quitada = a?.status === "paid" ? " (quitada)" : "";
    return `${nome.charAt(0).toUpperCase()}${nome.slice(1)}: ${reais(Number(a?.de))} passou a ${reais(Number(a?.para))}${quitada}`;
  });
  const avisos = (Array.isArray(r.avisos) ? r.avisos : []).map((a: unknown) => String(a)).filter(Boolean);
  return { ...(parcelas.length ? { parcelas } : {}), ...(avisos.length ? { avisos } : {}) };
}

// Espelha QUOTE_STATUS_TRANSITIONS de src/hooks/use-service-orders.ts — ciclo de vida
// do orçamento (campo quote_status, separado do status geral da OS), válido enquanto
// converted_to_os_at é nulo.
/** Retorno F5 (3.4): a lista fechada de service_orders.motivo_perda que se escolhe (sem_motivo_antigo é só da migration de dado). */
export const MOTIVOS_DA_PERDA = ["sumiu", "fechou_com_outro", "desistiu", "preco", "prazo", "outro"] as const;

const QUOTE_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ["sent", "awaiting_approval", "rejected"],
  sent: ["awaiting_approval", "rejected"],
  awaiting_approval: ["approved", "rejected"],
  approved: ["awaiting_deposit", "rejected"],
  awaiting_deposit: ["rejected"],
  rejected: ["draft"],
};

// Status da OS vêm de service-order-status.ts (espelho do CHECK service_orders_status_check).
// Até 11/10/2026 este mapa traduzia para pending/waiting_parts/waiting_approval/reopened, que o
// banco não tem: "aguardando peças" filtrava por waiting_parts e respondia 0 OS quando havia 2.
// "Aguardando aprovação" é situação do ORÇAMENTO (quote_status) — fica em SITUACAO_PT.
const STATUS_PT_EN: Record<string, string> = {
  // Os rótulos da tela em minúsculas ("aberta", "aguardando cliente"…) valem como filtro.
  ...Object.fromEntries(STATUS_OS.map((s) => [ROTULOS_STATUS_OS[s].toLowerCase(), s])),
  rascunho: "draft", orçamento: "draft", orcamento: "draft",
  aberto: "open", aprovado: "approved",
  agendado: "scheduled", "em andamento": "in_progress", "em execução": "in_progress",
  concluído: "completed", concluido: "completed",
  cancelado: "cancelled", faturado: "invoiced",
  "aguardando peças": "awaiting_parts", "aguardando pecas": "awaiting_parts",
  "aguardando cliente": "awaiting_client",
};

const STATUS_LABELS: Record<string, string> = ROTULOS_STATUS_OS;
const ehStatusDaOS = (s: string) => (STATUS_OS as readonly string[]).includes(s);

// Situação do ORÇAMENTO (service_orders.quote_status), separada da fase (status='draft').
const SITUACOES = new Set(["draft", "sent", "awaiting_approval", "approved", "awaiting_deposit", "rejected"]);
const SITUACAO_PT: Record<string, string> = {
  rascunho: "draft", "em rascunho": "draft", "não enviado": "draft", "nao enviado": "draft",
  "em elaboração": "draft", "em elaboracao": "draft",
  enviado: "sent", enviada: "sent",
  "aguardando aprovação": "awaiting_approval", "aguardando aprovacao": "awaiting_approval",
  aprovado: "approved", aprovada: "approved",
  "aguardando sinal": "awaiting_deposit",
  recusado: "rejected", recusada: "rejected", rejeitado: "rejected", rejeitada: "rejected",
  reprovado: "rejected", reprovada: "rejected", "desistência": "rejected", desistencia: "rejected",
};
// Os mesmos rótulos da tela (src/lib/constants.ts, quoteStatusConfig): o dono lê "Reprovado" no app.
const SITUACAO_LABELS: Record<string, string> = {
  draft: "Em elaboração (não enviado)", sent: "Enviado", awaiting_approval: "Aguardando aprovação",
  approved: "Aprovado", awaiting_deposit: "Aguardando sinal", rejected: "Reprovado",
};

/**
 * Origem de agrupamento: o número do agrupado. agrupar_orcamentos grava "Agrupado em ORÇ-00125 (reúne …)" e,
 * desde 28/10/2026, agrupar_os grava "Agrupada em OS-00131 (reúne …)".
 */
export function agrupadoEm(so: { status?: unknown; cancellation_reason?: unknown }): string | undefined {
  if (so?.status !== "cancelled" || typeof so.cancellation_reason !== "string") return undefined;
  return so.cancellation_reason.match(/^Agrupad[oa] em ([^\s.,;:()]+)/)?.[1];
}

/** A origem agrupada é uma OS (agrupar_os: "Agrupada em OS-…"), não um orçamento. */
export function ehOsAgrupada(so: { status?: unknown; cancellation_reason?: unknown }): boolean {
  const destino = agrupadoEm(so);
  if (!destino) return false;
  return /^Agrupada em /.test(String(so.cancellation_reason)) || /^OS-/i.test(destino);
}

export interface FiltroDaListagem {
  limite: number;
  ordem: "recentes" | "maior_valor";
  fase?: "orcamento" | "os";
  status?: string;
  situacao?: string;
}

/**
 * Lê os argumentos de list_service_orders. "Rascunho" na fala do dono é orçamento AINDA NÃO
 * ENVIADO (quote_status='draft'), não a fase inteira — que inclui os recusados.
 */
export function filtroDaListagem(args: Record<string, unknown>): FiltroDaListagem {
  const limite = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
  const ordem = args.order_by === "maior_valor" ? "maior_valor" : "recentes";
  const qs = String(args.quote_status ?? "").trim().toLowerCase();
  let situacao: string | undefined = qs ? (SITUACOES.has(qs) ? qs : SITUACAO_PT[qs]) : undefined;
  let fase: FiltroDaListagem["fase"];
  let status: string | undefined;
  if (args.is_quote === true) fase = "orcamento";
  else if (args.is_quote === false) fase = "os";
  else if (args.status) {
    const st = String(args.status).trim().toLowerCase();
    const daOS = STATUS_PT_EN[st] ?? (ehStatusDaOS(st) ? st : undefined);
    // Situação do orçamento dita como status ("aguardando aprovação", "recusado"): filtra a situação.
    const doOrcamento = SITUACAO_PT[st] ?? (SITUACOES.has(st) ? st : undefined);
    if (st === "rascunho" && !situacao) situacao = "draft";
    else if (!daOS && doOrcamento && !situacao) situacao = doOrcamento;
    // Desconhecido segue cru e o execute recusa — filtrar por ele respondia "nenhuma OS".
    else status = daOS ?? String(args.status);
  }
  if (situacao) {
    fase = "orcamento";
    status = undefined;
  }
  return { limite, ordem, ...(fase ? { fase } : {}), ...(status ? { status } : {}), ...(situacao ? { situacao } : {}) };
}

/**
 * Adiciona um PRODUTO (do catálogo, incl. pendente ou kit/composto) como linha de PEÇA de uma
 * OS/orçamento. Fonte ÚNICA usada por add_service_order_item e add_kit_to_order — para que a
 * regra de preço praticado e a baixa de estoque existam num lugar só.
 * Preço: unit_price explícito → último praticado a este cliente → global → catálogo.
 */
export async function adicionarPecaNaOS(
  sb: any,
  args: { service_order_id: string; product_id: string; quantity: number; unit_price?: number },
): Promise<{ ok: true; part: any; preco_unitario: number; preco_origem: string; preco_data: string | null } | { error: string }> {
  const { data: prod } = await sb
    .from("products")
    .select("cost_price, sale_price, cost_currency")
    .eq("id", args.product_id)
    .maybeSingle();
  if (!prod) return { error: "Produto não encontrado" };

  const { data: so } = await sb.from("service_orders").select("client_id").eq("id", args.service_order_id).maybeSingle();
  let precoUnit = Number(prod.sale_price) || 0;
  let precoOrigem = "catálogo";
  let precoData: string | null = null;
  const precoExplicito = args.unit_price != null && Number(args.unit_price) > 0;
  if (precoExplicito) {
    precoUnit = Number(args.unit_price);
    precoOrigem = "informado agora";
  } else {
    const { data: pr } = await sb.rpc("resolve_practiced_price", {
      p_product_id: args.product_id,
      p_client_id: so?.client_id ?? null,
    });
    const linha = Array.isArray(pr) ? pr[0] : pr;
    if (linha && linha.price != null) {
      precoUnit = Number(linha.price);
      precoOrigem = String(linha.source || "catálogo");
      precoData = linha.ref_date || null;
    }
  }

  const qty = Number(args.quantity);
  const { data, error } = await sb
    .from("service_order_parts")
    .insert({
      service_order_id: args.service_order_id,
      product_id: args.product_id,
      quantity: qty,
      unit_cost_snapshot: prod.cost_price || 0,
      unit_sale_snapshot: precoUnit,
      currency_snapshot: prod.cost_currency || "BRL",
      line_total_cost: (prod.cost_price || 0) * qty,
      line_total_sale: precoUnit * qty,
    })
    .select()
    .single();
  if (error) throw error;
  // Baixa de estoque — espelha o frontend (baixa no add-da-peça).
  await applyStockDelta(sb, args.product_id, -qty, args.service_order_id, prod.cost_price || 0);
  await recalcSoTotals(sb, args.service_order_id);
  return { ok: true, part: data, preco_unitario: precoUnit, preco_origem: precoOrigem, preco_data: precoData };
}

/**
 * O que update_service_order_status recusa, com o caminho certo (D7, Agenda de Produção, Fase 0,
 * 23/10/2026). null = pode seguir.
 *
 * Cancelar pulava o estorno de estoque, cobranças e pagamentos que cancel_service_order faz (a tela também recusa: "Use o
 * botão Cancelar OS"). Fase 3 (P3, 24/10/2026): concluir saiu daqui — não é recusa, é a instrução
 * TEXTO_CONCLUIR_PELO_ANDAMENTO (o execute a devolve): a conclusão pela conversa é os_registrar_andamento, que deixa a
 * releitura da saída e das cobranças para o *grava* do dono.
 */
export function recusaDoStatusPeloAssistente(status: unknown): { error: string; caminho: string } | null {
  if (status === "cancelled") {
    return {
      error: "Cancelar é com cancel_service_order: ele estorna estoque, cobranças e pagamentos.",
      caminho: "cancel_service_order",
    };
  }
  return null;
}

/**
 * (Revisão da Fase 2) A OS que já começou e parou, com a agenda de produção ligada: o caminho é os_registrar_andamento.
 * A instrução vai ao modelo (não ao dono): é ela que diz o que chamar.
 */
export const TEXTO_PAROU_PELO_ANDAMENTO =
  "A OS já começou: tirar de em andamento é com os_registrar_andamento (evento parou, motivo material ou cliente, " +
  "trecho = as palavras do dono), que deixa a releitura para o *grava* dele. Nada foi mudado aqui.";

/**
 * (Fase 3, P3) Concluir pela conversa: a instrução ao modelo (não ao dono) quando ele pede completed a
 * update_service_order_status. A conclusão grava a saída e lança as cobranças da condição, e isso é pela porta com a
 * releitura e o *grava* do dono (os_registrar_andamento, evento concluiu) — nunca por aqui, num passo só.
 */
export const TEXTO_CONCLUIR_PELO_ANDAMENTO =
  "Para concluir, use os_registrar_andamento com evento concluiu e o trecho do dono: o dono confirma com *grava*.";

/**
 * (Revisão da Fase 2) Em andamento → aguardando peças/cliente pelo assistente. null = não é esse caso (a porta via
 * 'assistente' decide). { motivo } = o administrador disse o porquê: a porta vai com via 'dono' e o motivo (é o "parou e
 * por quê" que ela exige). { erro } = falta o motivo, ou quem pede não é o administrador.
 */
export function paraAguardarComMotivo(
  statusAtual: string,
  args: Record<string, unknown>,
  cargo?: string | null,
): { motivo: string } | { erro: string } | null {
  if (statusAtual !== "in_progress" || (args.status !== "awaiting_parts" && args.status !== "awaiting_client")) return null;
  if (cargo !== "admin") {
    return { erro: "A OS já começou: só o administrador a tira de em andamento (quando diz que parou e por quê). Nada foi mudado." };
  }
  const motivo = typeof args.motivo === "string" ? args.motivo.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!motivo) {
    return { erro: "A OS já começou: para voltar a aguardar, passe em motivo o porquê que o dono disse (\"falta a peça\"). Nada foi mudado." };
  }
  return { motivo };
}

/**
 * Vincula o técnico à OS (service_order_technicians). Devolve o aviso para a resposta, ou null.
 *
 * D8b (23/10/2026): schedule_service_order e approve_quote_full faziam
 * `.upsert(...).catch(() => null)`. O builder do PostgREST não tem `.catch` (só `.then`), então a
 * linha lançava TypeError depois de a data e o status já estarem gravados, e o técnico nunca era
 * vinculado. Aqui o erro vem em { error } e vira aviso: a data já está gravada, não se desfaz.
 */
export async function vincularTecnico(sb: any, serviceOrderId: string, technicianUserId: string): Promise<string | null> {
  const { error } = await sb
    .from("service_order_technicians")
    .upsert({ service_order_id: serviceOrderId, user_id: technicianUserId }, { onConflict: "service_order_id,user_id" });
  return error
    ? `A data foi gravada, mas o técnico não ficou vinculado à OS (${error.message ?? "erro ao gravar"}). Vincule pela tela da OS ou tente de novo.`
    : null;
}

/**
 * Retorno F3 (P10.2): acha pelo nome igual, ou cadastra como pendente, o serviço de uma linha de mão de obra, para a
 * busca de preço e o search_services encontrarem da próxima vez. Só roda com a flag ai_servico_pendente_catalogo. Nome
 * diferente é serviço diferente: sem similaridade, um serviço novo por linha, e o catálogo se revê à mão. Nunca lança:
 * sem service_id, a linha segue como hoje.
 */
export async function resolverServicoDaLinha(
  // deno-lint-ignore no-explicit-any
  sb: any,
  // deno-lint-ignore no-explicit-any
  admin: any,
  nome: string,
  preco: number,
  billingUnit?: string,
): Promise<{ service_id: string | null; criado: boolean }> {
  const SEM = { service_id: null, criado: false };
  try {
    const limpo = String(nome ?? "").trim();
    if (!limpo) return SEM;
    const existente = await servicoComMesmoNome(admin, limpo);
    if (existente) return { service_id: existente.id, criado: false };
    const { data, error } = await sb.from("services").insert({
      name: limpo,
      billing_unit: billingUnit ?? "unit",
      default_price: preco,
      category: "Pendente de catálogo",
      description: "Criado automaticamente pela mão de obra de um orçamento. Conferir nome e preço.",
      active: true,
    }).select("id").single();
    if (error || !data?.id) return SEM;
    return { service_id: data.id, criado: true };
  } catch {
    return SEM;
  }
}

export const serviceOrderTools: ToolDef[] = [
  {
    name: "list_service_orders",
    description:
      "Lista orçamentos ou ordens de serviço. Orçamentos têm status='draft' (número ORÇ-XXXXX) — isso é a FASE de orçamento, " +
      "que inclui enviados, aguardando aprovação e RECUSADOS. A situação de cada orçamento vem em 'situacao' e filtra por quote_status: " +
      "'em rascunho'/'não enviado' = quote_status='draft'; recusados = 'rejected'. Para 'qual o maior' use order_by='maior_valor'. " +
      "Conte SEMPRE pelo campo 'total' (contagem real): a lista pode vir cortada pelo limit. OS têm outros status (número OS-XXXXX).",
    input_schema: {
      type: "object",
      properties: {
        is_quote: { type: "boolean", description: "true=apenas orçamentos (fase draft), false=apenas OS (non-draft), omitir=todos" },
        quote_status: {
          type: "string",
          enum: ["draft", "sent", "awaiting_approval", "approved", "awaiting_deposit", "rejected"],
          description:
            "Situação do orçamento: draft=rascunho (não enviado), sent=enviado, awaiting_approval=aguardando aprovação, " +
            "approved=aprovado, awaiting_deposit=aguardando sinal, rejected=recusado. Implica is_quote=true.",
        },
        status: { type: "string", description: `Filtro por status da OS: ${STATUS_OS.join(", ")}. Ignorado se is_quote ou quote_status for fornecido.` },
        order_by: { type: "string", enum: ["recentes", "maior_valor"], description: "recentes (padrão) ou maior_valor (do maior total para o menor)" },
        client_id: { type: "string" },
        vessel_id: { type: "string" },
        limit: { type: "number", description: "Máximo de registros (padrão 20, teto 50). O total real vem em 'total'." },
      },
    },
    risk: "low",
    async execute(args, { sb }) {
      const f = filtroDaListagem(args);
      if (f.status && !ehStatusDaOS(f.status)) {
        return { error: `Status inválido: ${f.status}. Válidos: ${STATUS_OS.join(", ")}.` };
      }
      let query = sb
        .from("service_orders")
        .select(
          "id, service_order_number, status, quote_status, grand_total, payment_status, scheduled_start_at, created_at, cancellation_reason, clients(name), vessels(name, asset_type)",
          { count: "exact" },
        )
        .order(f.ordem === "maior_valor" ? "grand_total" : "created_at", { ascending: false, nullsFirst: false })
        .limit(f.limite);

      if (f.fase === "orcamento") query = query.eq("status", "draft");
      else if (f.fase === "os") query = query.neq("status", "draft");
      else if (f.status) query = query.eq("status", f.status);
      if (f.situacao) query = query.eq("quote_status", f.situacao);

      if (args.client_id) query = query.eq("client_id", args.client_id);
      if (args.vessel_id) query = query.eq("vessel_id", args.vessel_id);
      const { data, error, count } = await query;
      if (error) throw error;

      const mapped = (data || []).map((so: any) => ({
        id: so.id,
        numero: so.service_order_number,
        // Origem de um agrupamento (15/10/2026) fica cancelada com o motivo "Agrupado em ORÇ-…": não é OS.
        // Lido do motivo (coluna antiga), não de merged_into_id: a listagem não depende da migration nova.
        // Origem de OS agrupada (28/10/2026): "Agrupada em OS-…" — é "OS agrupada", e vale a OS do agrupado_em.
        tipo: so.status === "draft" ? "Orçamento" : ehOsAgrupada(so) ? "OS agrupada" : agrupadoEm(so) ? "Orçamento agrupado" : "OS",
        ...(agrupadoEm(so) ? { agrupado_em: agrupadoEm(so) } : {}),
        status: STATUS_LABELS[so.status] || so.status,
        status_raw: so.status,
        ...(so.status === "draft"
          ? { situacao: SITUACAO_LABELS[so.quote_status] || so.quote_status || "—", quote_status: so.quote_status ?? null }
          : {}),
        status_pagamento: so.payment_status || null,
        cliente: so.clients?.name || "—",
        ativo: so.vessels?.name || "—",
        // O tipo, para falar com o cliente "do seu motorhome", "da sua lancha" (dono, 22/10/2026).
        tipo_unidade: so.vessels?.asset_type ?? null,
        valor_total: so.grand_total || 0,
        agendado_para: so.scheduled_start_at || null,
        criado_em: so.created_at,
      }));
      // Contagem real ao lado da lista: o modelo contava o tamanho da lista e respondia o LIMITE
      // como total ("50 orçamentos em rascunho" eram 51 na fase e 2 de fato em rascunho — 03/10/2026).
      const total = typeof count === "number" ? count : mapped.length;
      return {
        results: mapped,
        total,
        mostrando: mapped.length,
        ...(total > mapped.length ? { aviso: `Lista cortada: mostrando ${mapped.length} de ${total}. O total real é ${total}.` } : {}),
      };
    },
  },
  {
    name: "get_service_order",
    description: "Detalhes completos de uma OS incluindo itens e serviços — cada serviço com a situação na via do técnico (situacao_na_via: a_fazer, so_levantar, aguarda_peca, feito, parcial, nao_feito) e o motivo, e o numero = o número do serviço na via do técnico e na tela (quando o dono disser 'serviço N', é esse numero, nunca a posição na lista). Em cada peça, item_id serve para editar/remover a linha e product_id para get_product_price_history. Quando houver, traz despesas (expense_id, para remove_service_order_expense) e horas apontadas (time_entry_id, o id de cada apontamento). Quando houver, itens_cancelados: o que o cliente pediu para tirar (sai riscado no documento e fora do total; o serviço cancelado guarda o numero dele, e os outros não mudam de número) — não se edita nem remove item cancelado; ele volta com cancelar_item_do_orcamento (reativar: true) (se ela estiver na sua lista de ferramentas; senão, é pela tela).",
    input_schema: {
      type: "object",
      properties: { id: { type: "string", description: "UUID ou número (OS-00112 / ORÇ-00112)." } },
      required: ["id"],
    },
    risk: "low",
    async execute(args, { sb, userRole }) {
      const { data: so, error } = await sb
        .from("service_orders")
        .select("*, clients(name), vessels(name, asset_type)")
        .eq("id", args.id)
        .maybeSingle();
      if (error) throw error;
      if (!so) return { error: "OS não encontrada" };
      // Leitura que falha lança: com erro engolido a OS apareceria SEM peças/serviços/roteiro.
      const { data: parts, error: erroPecas } = await sb
        .from("service_order_parts")
        .select("id, product_id, quantity, line_total_sale, products(name)")
        .eq("service_order_id", args.id);
      if (erroPecas) throw new Error(`Não consegui ler as peças da OS: ${erroPecas.message}`);
      const { data: services, error: erroServicos } = await sb
        .from("service_order_services")
        .select("id, created_at, name_snapshot, quantity, unit_price_snapshot, line_total, field_status, field_status_note")
        .eq("service_order_id", args.id)
        // A ordem da via (created_at, id): o numero de cada serviço é a posição nela.
        .order("created_at", { ascending: true }).order("id", { ascending: true });
      if (erroServicos) throw new Error(`Não consegui ler os serviços da OS: ${erroServicos.message}`);
      // Item cancelado (F3): o que o cliente pediu para tirar. Conta no número dos serviços (IC-05) e vem à parte, em
      // itens_cancelados — só quando há. Para o escritório vão o valor, o motivo e quem cancelou; para o técnico, nenhum
      // dos três (revisão da F3: a regra da tela — técnico não vê R$ nem motivo do cancelado).
      const cancelados = await loadItensCancelados(sb, args.id);
      const numeracao = numerarComCancelados(
        (services || []) as Array<{ id: string; created_at?: string | null }>,
        cancelados.filter((c) => c.tipo === "servico"),
      );
      const numeroDoServico = new Map(numeracao.vivos.map((l) => [l.id, l.numero]));
      const numeroDoCancelado = new Map(numeracao.cancelados.map((c) => [c.id, c.numero]));
      const idsDeQuem = [...new Set(cancelados.map((c) => c.cancelado_por).filter((x): x is string => !!x))];
      let nomeDeQuem = new Map<string, string>();
      if (idsDeQuem.length) {
        const { data: pessoas, error: erroPessoas } = await sb.from("app_users").select("id, full_name").in("id", idsDeQuem);
        if (!erroPessoas) nomeDeQuem = new Map(((pessoas as any[]) ?? []).map((p) => [p.id, p.full_name]));
      }
      const veValor = userRole !== "technician";

      // Resumo do roteiro: sem isto o agente afirmaria que não há nada pendente
      // com passos abertos. (Roteiro escondido desde 05/10/2026: o resumo fica, o detalhe não é ensinado.)
      const { data: steps, error: erroRoteiro } = await sb
        .from("service_order_steps")
        .select("seq, title, status")
        .eq("service_order_id", args.id)
        .order("seq", { ascending: true });
      if (erroRoteiro) throw new Error(`Não consegui ler o roteiro da OS: ${erroRoteiro.message}`);

      // Os ids de despesa e de hora (19/11/2026): as ferramentas que removem despesa e apontamento de hora mandam
      // "pegar o id em get_service_order", e eles não vinham aqui. Enxuto: só o que identifica a linha. Despesa é
      // dinheiro: técnico não recebe. Leitura que falha não derruba a OS: vira um aviso (a lista fica de fora).
      const avisosDasListas: string[] = [];
      let despesas: any[] = [];
      if (userRole !== "technician") {
        const { data, error: erroDespesas } = await sb
          .from("service_order_expenses")
          .select("id, description, category, amount, expense_date, origem_codigo")
          .eq("service_order_id", args.id)
          .order("expense_date", { ascending: true })
          .limit(50);
        if (erroDespesas) avisosDasListas.push(`não consegui ler as despesas (${erroDespesas.message})`);
        despesas = (data as any[]) ?? [];
      }
      const { data: horasLidas, error: erroHoras } = await sb
        .from("time_entries")
        .select("id, started_at, duration_minutes, billable")
        .eq("service_order_id", args.id)
        .order("started_at", { ascending: true })
        .limit(50);
      if (erroHoras) avisosDasListas.push(`não consegui ler os apontamentos de hora (${erroHoras.message})`);
      const horas = (horasLidas as any[]) ?? [];

      const roteiro = (steps || []).length === 0
        ? { tem_roteiro: false }
        : {
            tem_roteiro: true,
            total: steps.length,
            concluidos: steps.filter((s: any) => s.status === "done" || s.status === "not_applicable").length,
            travados: steps.filter((s: any) => s.status === "blocked").length,
            proximo: (steps.find((s: any) => s.status === "in_progress")
              || steps.find((s: any) => s.status === "pending"))?.title || null,
          };

      return {
        service_order: {
          ...so,
          cliente: so.clients?.name || "—",
          embarcacao: so.vessels?.name || "—",
          tipo_unidade: so.vessels?.asset_type ?? null,
        },
        roteiro,
        parts: (parts || []).map((p: any) => ({
          item_id: p.id,
          // O id do PRODUTO (11/10/2026): sem ele o modelo passava o item_id ao
          // get_product_price_history e ouvia "Produto não encontrado." (9 vezes em 30/09).
          product_id: p.product_id,
          tipo: "part",
          produto: p.products?.name || "Desconhecido",
          quantidade: p.quantity,
          total: p.line_total_sale,
        })),
        services: (services || []).map((s: any, i: number) => ({
          item_id: s.id,
          // F0 da via v2: o número do serviço na via e na tela ("serviço 4" do dono). Conta os cancelados (IC-05).
          numero: numeroDoServico.get(s.id) ?? i + 1,
          tipo: "service",
          servico: s.name_snapshot,
          quantidade: s.quantity,
          preco_unitario: s.unit_price_snapshot,
          total: s.line_total,
          // 07/10/2026: a situação na via do técnico (a fazer, feito, parcial, não feito…) e o
          // motivo — sem isto "o que ficou pendente na via?" não tinha resposta.
          situacao_na_via: s.field_status || "a_fazer",
          ...(s.field_status_note ? { motivo_na_via: s.field_status_note } : {}),
        })),
        ...(cancelados.length
          ? {
            itens_cancelados: cancelados.map((c) => ({
              item_id: c.id,
              tipo: c.tipo === "servico" ? "service" : "part",
              ...(numeroDoCancelado.has(c.id) ? { numero: numeroDoCancelado.get(c.id) } : {}),
              nome: c.nome,
              quantidade: c.quantidade,
              ...(veValor ? { valor: c.total } : {}),
              cancelado_em: c.cancelado_em,
              ...(veValor && c.motivo ? { motivo: c.motivo } : {}),
              ...(veValor && c.cancelado_por && nomeDeQuem.get(c.cancelado_por) ? { quem: nomeDeQuem.get(c.cancelado_por) } : {}),
            })),
            ...(veValor
              ? { valor_cancelado: Math.round(cancelados.reduce((s, c) => s + c.total, 0) * 100) / 100 }
              : {}),
          }
          : {}),
        ...(despesas.length
          ? {
            despesas: despesas.map((d) => ({
              expense_id: d.id, descricao: d.description || d.category || null, valor: Number(d.amount) || 0, data: d.expense_date,
              ...(d.origem_codigo ? { do_comprovante: d.origem_codigo } : {}),
            })),
          }
          : {}),
        ...(horas.length
          ? {
            horas: horas.map((h) => ({
              time_entry_id: h.id, inicio: h.started_at, minutos: h.duration_minutes, cobravel: h.billable !== false,
            })),
          }
          : {}),
        ...(avisosDasListas.length ? { aviso: avisosDasListas.join("; ") } : {}),
      };
    },
  },
  {
    name: "get_client_history",
    description: "Histórico de OSs de um cliente.",
    input_schema: {
      type: "object",
      properties: { client_id: { type: "string" } },
      required: ["client_id"],
    },
    risk: "low",
    async execute(args, { sb }) {
      const { data, error } = await sb
        .from("service_orders")
        .select("id, service_order_number, status, scheduled_start_at, grand_total, created_at, vessels(name, asset_type)")
        .eq("client_id", args.client_id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      const mapped = (data || []).map((so: any) => ({
        numero: so.service_order_number,
        status: so.status,
        embarcacao: so.vessels?.name || "—",
        tipo_unidade: so.vessels?.asset_type ?? null,
        valor_total: so.grand_total || 0,
        agendado_para: so.scheduled_start_at || null,
        criado_em: so.created_at,
      }));
      return { history: mapped };
    },
  },
  {
    name: "create_service_order",
    description:
      "Cria um novo orçamento (status='draft', número ORÇ-XXXXX) ou OS (outro status, número OS-XXXXX). SEMPRE pesquise o cliente e o ativo/embarcação antes de criar. Se não houver ativo cadastrado, use create_vessel primeiro (suporta Camper, Motorhome, Lancha, etc.).",
    input_schema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "UUID do cliente (obrigatório)" },
        vessel_id: { type: "string", description: "UUID do ativo/embarcação (obrigatório — use search_vessels ou create_vessel antes)" },
        status: { type: "string", description: "Status inicial. Use 'draft' para orçamento. Padrão: draft." },
        problem_description: { type: "string", description: "Descrição do problema ou escopo do serviço" },
        extra_notes: { type: "string", description: "Observações visíveis ao cliente no PDF (condições, ressalvas, validade)" },
        internal_notes: { type: "string", description: "Notas internas (não aparecem no PDF do cliente)" },
        scheduled_start_at: { type: "string", description: "Data/hora de início agendada (ISO)" },
        quote_validity_days: { type: "number", description: "Validade do orçamento em dias. Se omitido, usa o padrão configurado pela empresa." },
        payment_conditions: { type: "string", description: "Condições de pagamento (ex: '50% na aprovação, 50% na entrega')" },
        items: {
          type: "array",
          description: "Produtos do catálogo a adicionar (opcional — prefira add_service_to_order e add_material_to_order após criar)",
          items: {
            type: "object",
            properties: { product_id: { type: "string" }, quantity: { type: "number" } },
            required: ["product_id", "quantity"],
          },
        },
      },
      required: ["client_id", "vessel_id"],
    },
    risk: "low",
    async execute(args, { sb, admin, userId }) {
      const isQuote = !args.status || args.status === "draft";
      const prefix = isQuote ? "ORÇ" : "OS";
      let num: string;
      try {
        const { data: seqVal, error: seqErr } = await admin.rpc("next_document_number");
        if (seqErr || seqVal === null) throw new Error(seqErr?.message || "seq null");
        num = `${prefix}-${String(seqVal as number).padStart(5, "0")}`;
      } catch {
        num = `${prefix}-${Date.now().toString().slice(-5)}`;
      }
      // Retorno F3: o rastro do cartão não entra por argumento do modelo (o rascunho com origem do caso tem prioridade no cartão).
      const { items, origem: _origem, origem_chave8: _origemChave8, origem_parceiro_id: _origemParceiro, ...rest } = args;
      // Sem este campo no insert, o banco aplicava o DEFAULT 15 da coluna e a configuracao
      // da empresa nao valia para nada do que o assistente cria.
      const validade = await validadePadraoDoOrcamento(
        sb, rest.quote_validity_days as number | undefined,
      );
      const { data, error } = await sb
        .from("service_orders")
        .insert({
          ...rest, quote_validity_days: validade,
          service_order_number: num, status: rest.status || "draft", created_by: userId,
        })
        .select()
        .single();
      if (error) throw error;

      if (Array.isArray(items) && items.length > 0) {
        const partsRows = [];
        for (const it of items) {
          const { data: prod } = await sb
            .from("products")
            .select("cost_price, sale_price, cost_currency")
            .eq("id", it.product_id)
            .maybeSingle();
          if (!prod) continue;
          partsRows.push({
            service_order_id: data.id,
            product_id: it.product_id,
            quantity: it.quantity,
            unit_cost_snapshot: prod.cost_price || 0,
            unit_sale_snapshot: prod.sale_price || 0,
            currency_snapshot: prod.cost_currency || "BRL",
            line_total_cost: (prod.cost_price || 0) * it.quantity,
            line_total_sale: (prod.sale_price || 0) * it.quantity,
          });
        }
        if (partsRows.length) {
          // Na ordem do pedido, com created_at em sequência a partir do da OS nova (porte da via v2, E15; revisão da F0,
          // ordem-2): num INSERT só, todas ganhariam o mesmo now() e o material da via sairia na ordem do uuid.
          const quando = instantesEmSequencia((data as { created_at?: string | null }).created_at ?? null, partsRows.length);
          const { error: erroPecas } = await sb.from("service_order_parts")
            .insert(partsRows.map((row, i) => ({ ...row, created_at: quando[i] })));
          // Sem as peças gravadas, nada sai do estoque e a resposta não diz que deu certo.
          if (erroPecas) {
            await recalcSoTotals(sb, data.id);
            return {
              error: `O orçamento/OS ${data.service_order_number} foi criado, mas as peças não foram gravadas (${erroPecas.message}). ` +
                `Nada saiu do estoque. Adicione as peças com add_service_order_item.`,
              service_order: data,
            };
          }
          // Baixa de estoque por peça — espelha o frontend (baixa no add).
          for (const row of partsRows) {
            await applyStockDelta(sb, row.product_id, -Number(row.quantity), data.id, row.unit_cost_snapshot);
          }
        }
      }
      await recalcSoTotals(sb, data.id);
      return { ok: true, service_order: data };
    },
  },
  {
    name: "update_service_order_status",
    description:
      "Altera o status de uma OS/orçamento. IMPORTANTE: ao aprovar um orçamento (draft → outro status), o sistema automaticamente renomeia o número de ORÇ-XXXXX para OS-XXXXX. " +
      "Orçamento que vira OS SEM sinal, com tudo pago na conclusão, é converter_sem_sinal (troca a condição junto) — não esta. " +
      "O que ela NÃO faz: NÃO conclui (concluir grava a saída e lança as cobranças da condição: é os_registrar_andamento, evento concluiu, com o trecho do dono, que deixa a releitura para o *grava* dele; pedir completed aqui devolve essa instrução e nada muda), NÃO cancela (cancelar é cancel_service_order, que estorna estoque, cobranças e pagamentos; pedir cancelled aqui é recusado) e NÃO fatura OS que ainda não foi concluída (faturar é só do administrador). " +
      "Fronteira com os_registrar_andamento: a OS que JÁ COMEÇOU e parou (\"o Nelson parou, falta a peça\") é os_registrar_andamento (evento parou, motivo material ou cliente, trecho) quando a agenda de produção está ligada; com ela desligada, é aqui, com status awaiting_parts ou awaiting_client e motivo = o porquê que o dono disse.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID da OS/orçamento" },
        // Mesma fonte do prompt e do CHECK do banco: pending/waiting_parts/waiting_approval/reopened
        // eram recusados com 23514, e awaiting_parts/awaiting_client faltavam (11/10/2026).
        // completed e cancelled continuam na lista (é a lista do banco) e o execute devolve o caminho
        // certo — fora do enum, o modelo receberia só "aceita só: …", sem saber para onde ir.
        status: {
          type: "string",
          enum: [...STATUS_OS],
          description:
            "Novo status. " + STATUS_OS.map((s) => `'${s}'=${ROTULOS_STATUS_OS[s]}`).join(", ") +
            ". Aguardando aprovação/sinal é situação do orçamento (quote_status) → use update_quote_status. completed devolve a instrução de concluir (os_registrar_andamento) e cancelled é recusado (ver a descrição da ferramenta).",
        },
        // Fica no esquema para o pedido de cancelar chegar à recusa que aponta cancel_service_order
        // (sem ele, a rede recusaria por "campo que não existe"). Não é gravado.
        cancellation_reason: { type: "string", description: "Não usado: cancelar é cancel_service_order (o motivo vai no reason dela)." },
        motivo: { type: "string", description: "Por que a OS que já começou parou (\"falta a peça\", \"o cliente pediu para esperar\"), com as palavras do dono. Só para tirar de em andamento para aguardando." },
      },
      required: ["id", "status"],
    },
    risk: "low",
    // Recusa antes de a pendência nascer (quando a tool chega pela rede e pede o "sim"): cancelar é
    // cancel_service_order. Concluir não é recusa: o execute devolve a instrução (nada é escrito).
    preValidar: (args) => recusaDoStatusPeloAssistente(args?.status),
    async execute(args, ctx) {
      const { sb } = ctx;
      // D7 (Agenda de Produção, Fase 0, 23/10/2026): a mesma recusa do preValidar (defesa dupla —
      // no perfil a tool é low e roda direto, sem passar pelo preValidar).
      const recusa = recusaDoStatusPeloAssistente(args.status);
      if (recusa) return recusa;
      // Fase 3 (P3): concluir pela conversa é os_registrar_andamento (a releitura da saída e das cobranças e o *grava* do
      // dono), nunca num passo só por aqui. A instrução vai ao modelo; nada é lido nem escrito.
      if (args.status === "completed") return { instrucao: TEXTO_CONCLUIR_PELO_ANDAMENTO, caminho: "os_registrar_andamento" };

      const { data: current, error: erroAtual } = await sb
        .from("service_orders")
        .select("status, service_order_number, converted_to_os_at, grand_total, original_quote_amount")
        .eq("id", args.id)
        .maybeSingle();
      if (erroAtual) throw erroAtual;
      if (!current) return { error: "Não encontrei essa OS." };

      // Faturar é o passo DEPOIS de concluir: faturada sem conclusão pularia a saída e as cobranças
      // da conclusão do mesmo jeito (a porta também recusa: "Fature depois de concluir.").
      if (args.status === "invoiced" && current.status !== "completed") {
        return {
          error: `Faturar vem depois de concluir, e a ${current.service_order_number ?? "OS"} está ${ROTULOS_STATUS_OS[current.status as keyof typeof ROTULOS_STATUS_OS] ?? current.status}. Para concluir, use os_registrar_andamento com evento concluiu e o trecho do dono (ele confirma com *grava*); fature depois.`,
        };
      }

      // A trava do levantamento (D11, dono, 17/09/2026: concluir exige o levantamento respondido) veio junto com a
      // conclusão pela conversa (Fase 3, P3): o banco recusa no rascunho e nas palavras (_os_levantamentos_pendentes).
      // Fase 3 (P7b, NOVO-agenda-24): a fonte passa a ser a porta (migration 20261026100700) — toda conclusão que chega a
      // ela (o *grava* da conversa, as palavras, a tela, a assinatura, a equipe) recusa com a frase "Para concluir, responda
      // o levantamento de: …" e nada muda. Concluir não passa por esta ferramenta (a instrução acima).

      // Fase 2 (P4, 24/10/2026): os status de agenda (aberta, aprovada, agendada, em andamento,
      // aguardando peças/cliente) de uma OS que já não é orçamento vão pela porta única do banco
      // (os_transicionar_status, via 'assistente'): em andamento nunca regride, aguardando peças só
      // sai com o material na mão, e com a agenda automática ligada "agendada" só com dia no plano.
      // A conversão do orçamento (draft → …) e o faturar vêm logo abaixo, pela porta completa (Fase 3).
      if (current && current.status !== "draft" && STATUS_DE_AGENDA.includes(String(args.status))) {
        // Revisão da Fase 2: a OS que já começou só volta a aguardar quando o dono diz que parou e por quê (a porta só
        // aceita via 'dono' com o motivo). Com a agenda de produção ligada, o caminho é os_registrar_andamento (o
        // rascunho com a releitura); desligada, é aqui mesmo, com o motivo dito e pelo administrador.
        const parou = paraAguardarComMotivo(String(current.status), args, ctx.userRole);
        if (parou) {
          if ((await modoDaLeituraNoBanco(ctx.admin ?? sb)) !== "desligado") {
            return { error: TEXTO_PAROU_PELO_ANDAMENTO, caminho: "os_registrar_andamento" };
          }
          if ("erro" in parou) return { error: parou.erro };
        }
        const { data: porta, error: erroPorta } = await sb.rpc("os_transicionar_status", {
          p_os: args.id, p_para: args.status, p_via: parou ? "dono" : "assistente", p_autor: ctx.userId ?? null,
          ...(parou && "motivo" in parou ? { p_motivo: parou.motivo } : {}),
        });
        if (erroPorta) throw erroPorta;
        if (!porta?.ok) return { error: String(porta?.texto ?? "A agenda não mudou o status desta OS.") };
        const ficou = String(porta.para ?? current.status);
        return {
          ok: true,
          mudou: !!porta.mudou,
          mensagem: String(porta.texto ?? ""),
          status_da_os: ROTULOS_STATUS_OS[ficou as StatusOS] ?? ficou,
          service_order: { id: args.id, service_order_number: current.service_order_number, status: ficou },
        };
      }

      // Fase 3 (P3, 24/10/2026): a conversão do orçamento (draft → …), o faturar e o resto também vão pela porta (via
      // 'assistente', com quem pediu): o número troca SÓ o prefixo (ORÇ-00119 → OS-00119) — acabou o número novo de
      // next_document_number (NOVO-agenda-15) —, faturar só a concluída e só o administrador, e a OS não volta a ser
      // orçamento. A chamada leva p_check_out (argumentosDaPortaCompleta): sem a porta da Fase 3 no banco, o caminho de
      // antes da porta, com o número mantido (PLANO B, _shared/porta-ausente.ts).
      const { data: porta, error: erroPorta } = await sb.rpc("os_transicionar_status",
        argumentosDaPortaCompleta(args.id, String(args.status), "assistente", { p_autor: ctx.userId ?? null }));
      if (erroPorta) {
        if (ehSemDireitoNaPorta(erroPorta)) return { error: String(erroPorta.message ?? "Você não pode mudar o status desta OS.") };
        if (!ehPortaAusente(erroPorta)) throw erroPorta;
        const antes = await statusPelaTelaSemAPorta(sb, args.id, String(args.status));
        return {
          ok: true,
          mudou: antes.mudou,
          convertido: antes.convertido,
          status_da_os: ROTULOS_STATUS_OS[args.status as StatusOS] ?? args.status,
          service_order: { id: args.id, service_order_number: antes.numero ?? current.service_order_number, status: args.status },
        };
      }
      if (!porta?.ok) return { error: String(porta?.texto ?? "O sistema não mudou o status desta OS.") };
      const ficou = String(porta.para ?? current.status);
      return {
        ok: true,
        mudou: !!porta.mudou,
        mensagem: String(porta.texto ?? ""),
        convertido: porta.convertido === true,
        status_da_os: ROTULOS_STATUS_OS[ficou as StatusOS] ?? ficou,
        service_order: { id: args.id, service_order_number: porta.numero ?? current.service_order_number, status: ficou },
      };
    },
  },
  {
    name: "add_service_order_item",
    description:
      "Adiciona um produto (do catálogo, incl. PENDENTE) a uma OS/orçamento. O preço é sugerido pelo ÚLTIMO praticado a este cliente → último praticado (global) → catálogo; a resposta diz a origem e a data. Passe unit_price só se quiser SOBREPOR essa sugestão.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string" },
        product_id: { type: "string" },
        quantity: { type: "number" },
        unit_price: { type: "number", description: "Opcional: sobrepõe o preço sugerido (praticado/catálogo)." },
      },
      required: ["service_order_id", "product_id", "quantity"],
    },
    risk: "low",
    async execute(args, { sb }) {
      const r = await adicionarPecaNaOS(sb, {
        service_order_id: args.service_order_id,
        product_id: args.product_id,
        quantity: args.quantity,
        unit_price: args.unit_price,
      });
      if ("error" in r) return r;
      const explicito = args.unit_price != null && Number(args.unit_price) > 0;
      return {
        ...r,
        instrucao_preco: explicito
          ? null
          : `Preço sugerido de R$ ${r.preco_unitario.toFixed(2)} (${r.preco_origem}${r.preco_data ? ", " + new Date(r.preco_data).toLocaleDateString("pt-BR") : ""}). Se quiser outro valor, ajuste com edit_service_order_item.`,
      };
    },
  },
  {
    name: "add_service_to_order",
    description: "Adiciona um serviço de mão de obra a uma OS existente.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string" },
        service_name: { type: "string", description: "Nome/descrição do serviço" },
        service_id: { type: "string", description: "ID do serviço cadastrado (opcional)" },
        quantity: { type: "number", default: 1 },
        unit_price: { type: "number" },
        billing_unit: { type: "string", enum: ["hour", "visit", "day", "unit"] },
        notes: { type: "string" },
      },
      required: ["service_order_id", "service_name", "unit_price"],
    },
    risk: "low",
    async execute(args, { sb, admin, settings }) {
      const { data: svc } = args.service_id
        ? await sb.from("services").select("name, billing_unit, default_price").eq("id", args.service_id).maybeSingle()
        : { data: null };
      const qty = Number(args.quantity) || 1;
      const defaultHourlyRate = Number(settings.default_hourly_rate) || 0;
      const price = Number(args.unit_price) || svc?.default_price || defaultHourlyRate || 0;
      // Retorno F3 (P10.2): com a flag ligada, a linha sem service_id ganha o do catálogo, ou um pendente de conferência.
      const serviceId = args.service_id
        || (settings.ai_servico_pendente_catalogo === "on"
          ? (await resolverServicoDaLinha(sb, admin, String(args.service_name ?? ""), price, args.billing_unit)).service_id
          : null);
      const { data, error } = await sb
        .from("service_order_services")
        .insert({
          service_order_id: args.service_order_id,
          service_id: serviceId,
          name_snapshot: args.service_name || svc?.name || "",
          billing_unit_snapshot: args.billing_unit || svc?.billing_unit || "visit",
          quantity: qty,
          unit_price_snapshot: price,
          line_total: qty * price,
          notes: args.notes || null,
        })
        .select()
        .single();
      if (error) throw error;
      await recalcSoTotals(sb, args.service_order_id);
      return { ok: true, service: data };
    },
  },
  {
    name: "add_material_to_order",
    description:
      "Adiciona uma COBRANÇA NÃO-FÍSICA de texto livre a uma OS: frete, deslocamento, taxa, ou um conjunto ESTIMADO de materiais (ex.: 'R$ 4.500 em materiais elétricos'). A linha aparece na seção SERVIÇOS — a OS tem só duas seções, Serviços e Peças, não existe 'Materiais' separada. NÃO use para uma peça identificável (um cabo, um conector, uma bateria): item físico é PRODUTO, vai em create_product + add_service_order_item, senão fica fora do estoque, do BI e da nota fiscal. A tool avisa quando o nome parece item físico.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "UUID da OS/orçamento" },
        name: { type: "string", description: "Nome/descrição do conjunto de materiais (ex: 'Materiais e Insumos de Instalação')" },
        unit_price: { type: "number", description: "Valor total ou unitário em R$" },
        quantity: { type: "number", description: "Quantidade (padrão 1 para valor total)" },
        notes: { type: "string", description: "Detalhamento dos itens incluídos" },
      },
      required: ["service_order_id", "name", "unit_price"],
    },
    risk: "low",
    async execute(args, { sb }) {
      const qty = Number(args.quantity) || 1;
      const price = Number(args.unit_price) || 0;
      const { data, error } = await sb
        .from("service_order_services")
        .insert({
          service_order_id: args.service_order_id,
          service_id: null,
          name_snapshot: args.name,
          billing_unit_snapshot: "unit",
          quantity: qty,
          unit_price_snapshot: price,
          line_total: qty * price,
          notes: args.notes || null,
        })
        .select()
        .single();
      if (error) throw error;
      await recalcSoTotals(sb, args.service_order_id);
      const aviso = avisoDeItemFisico(String(args.name || ""));
      return { ok: true, material_item: data, ...(aviso ? { aviso } : {}) };
    },
  },
  {
    name: "remove_service_order_item",
    description:
      "Remove (APAGA) um item (produto OU serviço/material) de um orçamento/OS: é para o que foi lançado errado. O cliente recusou o item? É cancelar_item_do_orcamento, se ela estiver na sua lista de ferramentas (fica riscado e dá para reativar). Se o cliente já viu o documento e cancelar item estiver ligado, volta needs_choice 'cancelar ou apagar de vez?': pergunte ao dono; para apagar mesmo, chame de novo com apagar_de_vez = true. Identifique o item por item_id (campo item_id vindo de get_service_order) ou por descrição. Se a descrição casar com vários itens, a tool retorna a lista (needs_choice) para você perguntar qual — nunca adivinhe. Descrição que é só um número ('o 4') nunca remove: volta needs_choice com o serviço N da via e as peças à parte. Recalcula total, margem e as contas a receber numa operação só: se o total ficaria abaixo do que o cliente já pagou, ou se o já pago cobre o novo total e a conta do saldo ficaria zerada, recusa com a frase (nada alterado) — repasse ao dono. Os campos parcelas/avisos dizem o que mudou nas contas: repasse também. Não funciona em OS cancelada, faturada ou com nota fiscal emitida.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "UUID do orçamento/OS" },
        item_id: { type: "string", description: "ID do item (campo item_id de get_service_order). Forma preferencial." },
        description: { type: "string", description: "Nome/descrição do item, quando não se tem o item_id." },
        apagar_de_vez: {
          type: "boolean",
          description: "true só depois de o dono escolher 'apagar de vez' na pergunta 'cancelar ou apagar?' (o cliente já tinha visto o documento).",
        },
      },
      required: ["service_order_id"],
    },
    risk: "low",
    async execute(args, { sb, admin, userRole }) {
      if (!args.item_id && !args.description) return { error: "Informe item_id ou description do item a remover." };
      const guard = await assertEditableSo(sb, args.service_order_id);
      if (guard) return guard;
      const items = await loadSoItems(sb, args.service_order_id);
      const dica = dicaDoCancelado(items, args.item_id, args.description, "remover");
      if (dica) return dica;
      if (items.length === 0) return { error: "Este orçamento/OS não tem itens para remover." };
      // Número sozinho nunca apaga direto: pergunta (o "4" do cartão da proposta não é o serviço 4 da via).
      const pergunta = args.item_id ? null : perguntaDoNumero(items, args.description, "remover");
      if (pergunta) return pergunta;
      const { item, matches } = resolveSoItem(items, args.item_id, args.description);
      if (!item) {
        if (matches && matches.length > 1) {
          return {
            needs_choice: true,
            message: `Encontrei ${matches.length} itens parecidos. Pergunte qual remover (passe o item_id).`,
            options: matches.map((m) => ({ item_id: m.id, descricao: m.label, quantidade: m.quantity, total: m.total })),
          };
        }
        if (args.item_id) return { error: "Item não encontrado neste orçamento/OS." };
        return perguntaDoNome(items, args.description, "remover");
      }
      // Item cancelado, F5 (D7): o cliente já viu o documento → pergunta "cancelar ou apagar de vez?" (só com cancelar item
      // ligado). Rascunho nunca impresso nem enviado apaga como sempre.
      if (args.apagar_de_vez !== true) {
        const cancelarOuApagar = await perguntaCancelarOuApagar(portaDoItem(sb, admin), args.service_order_id, item, userRole);
        if (cancelarOuApagar) return cancelarOuApagar;
      }
      // Conserto "piso": apagar, recalcular e redistribuir as contas numa transação só, com o piso do já pago conferido
      // ANTES de gravar (antes, o DELETE e o total ficavam feitos e a recusa chegava depois). A porta só abre para o
      // service_role: vai pelo admin do turno (no painel, o sb é o JWT do usuário → 42501; ver portaDoItem).
      const { data, error } = await portaDoItem(sb, admin).rpc("os_item_alterar", { p_os: args.service_order_id, p_item: item.id, p_acao: "remover" });
      if (error) return { error: fraseDaPorta(error, "remover", item.label), nada_alterado: true };
      // Estorno de estoque — espelha o frontend (devolve no remover). No-op p/ serviço (product_id nulo) e com o estoque v2.
      await applyStockDelta(sb, item.product_id, item.quantity, args.service_order_id, item.unit_cost || 0);
      const totais = await soTotalsSummary(sb, args.service_order_id);
      return {
        ok: true,
        removido: { descricao: item.label, quantidade: item.quantity, total: item.total },
        ...totais,
        ...resumoDasParcelas(data?.recebiveis),
      };
    },
  },
  {
    name: "edit_service_order_item",
    description:
      "Edita a quantidade e/ou o preço unitário de um item (produto OU serviço/material) de um orçamento/OS. Identifique por item_id (de get_service_order) ou por descrição (ambígua → retorna needs_choice, pergunte qual; só um número → needs_choice, nunca altera direto). Recalcula total e margem. Rejeita quantidade <= 0 e preço negativo. Para tirar o item, é pelo porquê: o cliente recusou → cancelar_item_do_orcamento (se estiver na sua lista de ferramentas; fica riscado e dá para reativar); cortesia (sai de graça, mas aparece) → unit_price 0 aqui; lançado errado → remove_service_order_item. O desconto que a linha já tem (R$) é mantido e sai do total do item; esta tool não muda desconto — para desconto no total da OS use apply_service_order_discount. As contas a receber acompanham na mesma operação; a recusa pelo já pago volta com a frase (nada alterado) e os campos parcelas/avisos dizem o que mudou nas contas — repasse ao dono. Não funciona em OS cancelada, faturada ou com nota fiscal emitida.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "UUID do orçamento/OS" },
        item_id: { type: "string", description: "ID do item (campo item_id de get_service_order). Forma preferencial." },
        description: { type: "string", description: "Nome/descrição do item, quando não se tem o item_id." },
        quantity: { type: "number", description: "Nova quantidade (opcional; > 0)." },
        unit_price: { type: "number", description: "Novo preço unitário em R$ (opcional; >= 0)." },
        new_description: {
          type: "string",
          description:
            "Novo nome do item (opcional). Só vale para linha de SERVIÇO/material de texto livre. Item de PEÇA herda o nome do produto no catálogo — para renomear esse, use update_product (muda em todas as OS).",
        },
      },
      required: ["service_order_id"],
    },
    risk: "low",
    async execute(args, { sb, admin }) {
      // new_description existe para não obrigar o ciclo remover+recriar só para trocar um nome —
      // ciclo que aparecia 44 vezes em 60 dias de auditoria, e que perde as notas da linha.
      if (args.quantity == null && args.unit_price == null && args.new_description == null) {
        return { error: "Informe ao menos quantity, unit_price ou new_description para editar." };
      }
      if (args.quantity != null && Number(args.quantity) <= 0) return { error: "Quantidade deve ser maior que zero. Para tirar o item: o cliente recusou → cancelar_item_do_orcamento (se estiver na sua lista); cortesia → preço 0; lançado errado → remove_service_order_item." };
      if (args.unit_price != null && Number(args.unit_price) < 0) return { error: "Preço não pode ser negativo." };
      if (!args.item_id && !args.description) return { error: "Informe item_id ou description do item a editar." };
      const guard = await assertEditableSo(sb, args.service_order_id);
      if (guard) return guard;
      const items = await loadSoItems(sb, args.service_order_id);
      const dica = dicaDoCancelado(items, args.item_id, args.description, "editar");
      if (dica) return dica;
      if (items.length === 0) return { error: "Este orçamento/OS não tem itens para editar." };
      // Número sozinho nunca altera direto: pergunta (o "4" do cartão da proposta não é o serviço 4 da via).
      const pergunta = args.item_id ? null : perguntaDoNumero(items, args.description, "editar");
      if (pergunta) return pergunta;
      const { item, matches } = resolveSoItem(items, args.item_id, args.description);
      if (!item) {
        if (matches && matches.length > 1) {
          return {
            needs_choice: true,
            message: `Encontrei ${matches.length} itens parecidos. Pergunte qual editar (passe o item_id).`,
            options: matches.map((m) => ({ item_id: m.id, descricao: m.label, quantidade: m.quantity, total: m.total })),
          };
        }
        if (args.item_id) return { error: "Item não encontrado neste orçamento/OS." };
        return perguntaDoNome(items, args.description, "editar");
      }
      const antes = { quantidade: item.quantity, preco_unitario: item.unit_price, total: item.total, descricao: item.label };

      // Renomear só faz sentido na linha de texto livre. Em PEÇA o nome é do produto no
      // catálogo — mexer ali mudaria o nome em toda OS que usa o produto, então recusamos
      // em vez de fazer silenciosamente algo de alcance maior que o pedido.
      const novoNome = typeof args.new_description === "string" ? args.new_description.trim() : null;
      if (novoNome !== null && novoNome.length === 0) {
        return { error: "new_description não pode ser vazio." };
      }
      if (novoNome && item.table === "service_order_parts") {
        return {
          error:
            `"${item.label}" é um produto do catálogo — o nome vem de lá, não da linha da OS. ` +
            `Para renomear o produto em TODAS as OS, use update_product. Para trocar só nesta OS, ` +
            `remova a linha e adicione o produto certo.`,
        };
      }

      // Conserto "piso": a linha, o total e as contas numa transação só (public.os_item_alterar). O total da linha
      // (preço × qtd − desconto da linha, ao centavo — NOVO-historico-01) é o banco que calcula e confere; a recusa
      // (desconto maior que o bruto, piso do já pago, saldo zerado) volta com a frase e nada fica gravado.
      const { data, error } = await portaDoItem(sb, admin).rpc("os_item_alterar", {
        p_os: args.service_order_id,
        p_item: item.id,
        p_acao: "editar",
        p_quantidade: args.quantity != null ? Number(args.quantity) : null,
        p_preco: args.unit_price != null ? Number(args.unit_price) : null,
        p_nome: novoNome || null,
      });
      if (error) return { error: fraseDaPorta(error, "editar", item.label), nada_alterado: true };
      const gravado = data?.item?.depois ?? {};
      const newQty = gravado.quantidade != null ? Number(gravado.quantidade) : item.quantity;
      const desconto = Number(gravado.desconto_da_linha) || 0;
      if (item.table === "service_order_parts") {
        // Ajuste de estoque pelo delta de quantidade (old - new): +new baixa, -new devolve.
        // Espelha o frontend (mudança de qtd move estoque). Sem mudança de qtd = no-op; com o estoque v2 também.
        await applyStockDelta(sb, item.product_id, item.quantity - newQty, args.service_order_id, Number(item.unit_cost) || 0);
      }
      const totais = await soTotalsSummary(sb, args.service_order_id);
      return {
        ok: true,
        item: gravado.nome || novoNome || item.label,
        antes,
        depois: {
          quantidade: newQty,
          preco_unitario: gravado.preco_unitario != null ? Number(gravado.preco_unitario) : item.unit_price,
          total: Number(gravado.total),
          ...(desconto ? { desconto_da_linha: desconto } : {}),
          descricao: gravado.nome || novoNome || item.label,
        },
        ...totais,
        ...resumoDasParcelas(data?.recebiveis),
      };
    },
  },
  {
    name: "schedule_service_order",
    description:
      "Agenda uma OS definindo data/hora de início, fim e técnico responsável (opcional). O status quem decide é o sistema: a OS aprovada ou aberta passa a Agendada; em andamento, aguardando peça (sem a peça na mão) ou cliente e orçamento ficam como estão — a data é gravada. OS concluída, faturada ou cancelada não se agenda. " +
      "Passe SEMPRE quando (o dia como o dono disse: \"quinta\", \"dia 5\") e trecho (as palavras dele), além de scheduled_start_at. Com a agenda automática ligada, NÃO grava e não usa a data ISO: o banco confere o dia nas palavras do dono, a resposta é a releitura do encaixe que a agenda acha, e só o *grava* do dono marca (a agenda escolhe os turnos e a equipe).",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string" },
        scheduled_start_at: { type: "string", description: "ISO datetime. Obrigatório fora da agenda automática; com ela ligada, não é usado." },
        scheduled_end_at: { type: "string", description: "ISO datetime" },
        technician_user_id: { type: "string", description: "Opcional. Sem técnico a OS também é agendada." },
        quando: { type: "string", description: "O dia como o dono disse (\"quinta\", \"dia 5\", \"semana que vem\"), sem calcular. Com a agenda automática ligada, é ele que vale (obrigatório)." },
        ate: { type: "string", description: "Até quando, como o dono disse (\"até sexta\"), se ele disse." },
        trecho: { type: "string", description: "As palavras do dono sobre este pedido, sem resumir (o banco confere nelas o dia). Obrigatório com a agenda automática ligada." },
      },
      // scheduled_start_at é conferido no execute: com a agenda automática ligada a data ISO não vale (o dia vem do banco)
      required: ["service_order_id"],
    },
    risk: "low",
    async execute(argsCrus, ctx) {
      const { sb } = ctx;
      // Hora sem fuso vira hora de Brasília (fuso.ts): 09:00 não pode virar 06:00.
      const args = horariosDeBrasilia(argsCrus);

      // D8 (Agenda de Produção, Fase 0, 23/10/2026): até então, com técnico, a tool forçava
      // 'scheduled' por cima de qualquer status — uma OS aguardando peça ou já em andamento voltava a
      // "Agendada". Fase 2 (P4, 24/10/2026): o status não vai no update; vai pela porta única do banco
      // (os_transicionar_status, via 'assistente'). statusAoAgendar fica só para recusar a encerrada
      // antes de gravar qualquer coisa.
      const { data: atual, error: erroAtual } = await sb
        .from("service_orders")
        .select("status, service_order_number")
        .eq("id", args.service_order_id)
        .maybeSingle();
      if (erroAtual) throw erroAtual;
      if (!atual) return { error: "OS não encontrada." };
      try {
        statusAoAgendar(String(atual.status));
      } catch (e) {
        return { error: `${(e as Error).message} A ${atual.service_order_number ?? "OS"} não foi agendada.` };
      }

      // Com a agenda automática ligada, a data é da agenda: vira o rascunho do pedido do dono
      // (agenda_rascunho_marcar), com a releitura do encaixe; só o *grava* dele marca.
      if ((await modoDaPropostaNoBanco(ctx.admin ?? sb)) === "ligado") {
        // Revisão da Fase 2: o dia é o que o dono disse (quando), conferido pelo banco nas palavras dele (trecho). A data
        // ISO é o modelo calculando: não vale, nem como reserva (o trecho nunca vira o próprio quando).
        const pedido = pedidoDeMarcar(args);
        if ("error" in pedido) return pedido;
        const { data: rascunho, error: erroRascunho } = await sb.rpc("agenda_rascunho_marcar", {
          p_autor: ctx.userId ?? null,
          p_canal: canalDaRpc(ctx.canal),
          p_os: String(args.service_order_id),
          p_quando: pedido.quando,
          p_ate: pedido.ate,
          p_pessoa: null,
          p_trecho: pedido.trecho,
        });
        if (erroRascunho) throw erroRascunho;
        return resultadoDeMarcar(resultadoDoRascunho(rascunho, "agenda_rascunho_marcar"));
      }
      if (typeof args.scheduled_start_at !== "string" || !args.scheduled_start_at.trim()) {
        return { error: "Falta scheduled_start_at: a data e a hora de início em ISO (com o fuso de Brasília). Nada foi gravado." };
      }

      // Conflito de agenda (tarefas + OS) via RPC única — mesma checagem da UI
      if (args.technician_user_id && args.scheduled_end_at) {
        const { data: confl } = await sb.rpc("get_agenda_conflicts", {
          p_user_id: args.technician_user_id,
          p_start: args.scheduled_start_at,
          p_end: args.scheduled_end_at,
          p_exclude_so: args.service_order_id,
        });
        if (confl && confl.length > 0) {
          return {
            conflito: true,
            mensagem: "O técnico já tem compromisso nesse horário — OS NÃO foi agendada. Proponha outro horário ou confirme com o usuário.",
            conflitos: confl.map((c: any) => ({ tipo: c.source, rotulo: c.label, inicio: c.starts_at, fim: c.ends_at })),
          };
        }
      }
      // Só a data. O status independe do técnico e quem decide é a porta (abaixo).
      const update: any = { scheduled_start_at: args.scheduled_start_at };
      if (args.scheduled_end_at) update.scheduled_end_at = args.scheduled_end_at;
      const { data, error } = await sb.from("service_orders").update(update).eq("id", args.service_order_id).select().single();
      if (error) throw error;
      const { data: porta, error: erroPorta } = await sb.rpc("os_transicionar_status", {
        p_os: args.service_order_id, p_para: "scheduled", p_via: "assistente", p_autor: ctx.userId ?? null,
      });
      if (erroPorta) {
        return {
          ok: false,
          error: `A data foi gravada, mas o status da ${atual.service_order_number ?? "OS"} não mudou: ${erroPorta.message ?? erroPorta}`,
        };
      }
      // D8b: o builder do PostgREST não tem .catch() — o `.upsert(...).catch(() => null)` de antes
      // lançava TypeError DEPOIS de gravar a data e o status, e o técnico nunca era vinculado. O erro
      // vem em { error }; aqui ele vira aviso, porque a data já está gravada.
      const aviso_tecnico = args.technician_user_id ? await vincularTecnico(sb, args.service_order_id, args.technician_user_id) : null;
      let aviso_carga: string | null = null;
      if (args.technician_user_id && args.scheduled_end_at) {
        aviso_carga = await dayOverloadNotice(sb, args.technician_user_id, args.scheduled_start_at, args.scheduled_end_at, { excludeSo: args.service_order_id });
      }
      const ficou = String(porta?.para ?? atual.status);
      return {
        ok: true,
        service_order: data ? { ...data, status: ficou } : data,
        status_da_os: ROTULOS_STATUS_OS[ficou as StatusOS] ?? ficou,
        // A porta não mudou o status: a frase dela diz por quê ("Ainda falta … na mão: a OS continua
        // aguardando peças.", "A OS já começou: não volta para agendada.").
        ...(!porta?.mudou && atual.status !== "scheduled"
          ? { nota_status: `A data foi gravada e o status ficou ${ROTULOS_STATUS_OS[ficou as StatusOS] ?? ficou}: ${String(porta?.texto ?? "agendar não muda o status desta OS.")}` }
          : {}),
        ...(aviso_tecnico ? { aviso_tecnico } : {}),
        ...(aviso_carga ? { aviso_carga } : {}),
      };
    },
  },
  {
    name: "apply_service_order_discount",
    description: "Aplica desconto em uma OS (em valor, não percentual).",
    input_schema: {
      type: "object",
      properties: { id: { type: "string" }, discount_amount: { type: "number" } },
      required: ["id", "discount_amount"],
    },
    risk: "low",
    async execute(args, { sb }) {
      // NOVO-historico-02: como as tools de item, não mexe em OS cancelada (total congelado) nem faturada.
      const guard = await assertEditableSo(sb, args.id);
      if (guard) return guard;
      const { data, error } = await sb.from("service_orders").update({ discount_amount: args.discount_amount }).eq("id", args.id).select().single();
      if (error) throw error;
      await recalcSoTotals(sb, args.service_order_id || args.id);
      return { ok: true, service_order: data };
    },
  },
  {
    name: "set_service_order_charges",
    description:
      "Define IMPOSTO e COMISSÃO de um orçamento/OS e recalcula o total. Use quando o usuário pedir algo como 'aplique 6% de imposto e 3% de comissão'. O imposto pode vir em % (sobre subtotal − desconto; fica gravado como % e ACOMPANHA o total quando itens mudam) ou em valor fixo em R$ (fica fixo). Recalcula e devolve o antes/depois. Não funciona em OS cancelada ou faturada.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "UUID do orçamento/OS." },
        tax_percent: { type: "number", description: "Imposto em % sobre subtotal − desconto (ex.: 6 = 6%). Fica gravado como % e acompanha o total." },
        tax_amount: { type: "number", description: "Imposto em R$ fixo (alternativa ao percentual; não acompanha o total)." },
        commission_rate: { type: "number", description: "Comissão em % (ex.: 3 = 3%)." },
        commissioned_person: { type: "string", description: "Nome de quem recebe a comissão (opcional)." },
      },
      required: ["service_order_id"],
    },
    risk: "low",
    roles: NON_TECHNICIAN_ROLES,
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      const { sb } = ctx;
      const guard = await assertEditableSo(sb, args.service_order_id);
      if (guard) return guard;
      if (args.tax_percent == null && args.tax_amount == null && args.commission_rate == null) {
        return { error: "Informe ao menos tax_percent, tax_amount ou commission_rate." };
      }

      const { data: so } = await sb
        .from("service_orders")
        .select("id, service_order_number, grand_total, tax_amount, tax_pct, commission_rate, labor_cost_total, parts_cost_total, operational_cost_total, travel_cost_total, is_travel_billable, subcontract_cost_total, discount_amount")
        .eq("id", args.service_order_id)
        .maybeSingle();
      if (!so) return { error: "Orçamento/OS não encontrado." };

      const antes = {
        total: Number(so.grand_total) || 0,
        imposto: Number(so.tax_amount) || 0,
        imposto_pct: so.tax_pct != null ? Number(so.tax_pct) : null,
        comissao_pct: so.commission_rate != null ? Number(so.commission_rate) : null,
      };

      // Subtotal na MESMA fórmula do recalc_so_totals (viagem só entra se for cobrável).
      const viagem = so.is_travel_billable === false ? 0 : Number(so.travel_cost_total) || 0;
      const subtotal =
        (Number(so.labor_cost_total) || 0) + (Number(so.parts_cost_total) || 0) +
        (Number(so.operational_cost_total) || 0) + viagem + (Number(so.subcontract_cost_total) || 0);
      const baseImposto = subtotal - (Number(so.discount_amount) || 0);

      // Imposto (27/11/2026): a IA decide o %, o banco preenche o R$. Em % grava SÓ o tax_pct — o gatilho
      // trg_calcula_imposto_pelo_pct calcula o R$ no mesmo UPDATE, sobre a base do banco (os totais lidos aqui podem
      // estar velhos, e um R$ diferente do calculado soltaria o %). Em R$ grava o valor fixo e solta o % — o tax_pct
      // nulo só vai quando havia % (mesma regra da tela, src/lib/imposto-da-os.ts).
      const patch: Record<string, unknown> = {};
      if (args.tax_amount != null) {
        patch.tax_amount = Math.round(Number(args.tax_amount) * 100) / 100;
        if (so.tax_pct != null) patch.tax_pct = null;
      } else if (args.tax_percent != null) {
        if (Number(args.tax_percent) < 0) return { error: "Imposto não pode ser negativo." };
        if (Number(args.tax_percent) > 100) return { error: "Imposto acima de 100% não existe." };
        patch.tax_pct = Number(args.tax_percent);
      }
      if (args.commission_rate != null) {
        if (Number(args.commission_rate) < 0) return { error: "Comissão não pode ser negativa." };
        patch.commission_rate = Number(args.commission_rate);
        // Comissão incide sobre a venda (subtotal menos desconto), não sobre o imposto.
        patch.commission_amount = Math.round(baseImposto * (Number(args.commission_rate) / 100) * 100) / 100;
      }
      if (args.commissioned_person) patch.commissioned_person = String(args.commissioned_person);

      const { error } = await sb.from("service_orders").update(patch).eq("id", so.id);
      if (error) throw error;
      await recalcSoTotals(sb, so.id);

      const { data: depois } = await sb.from("service_orders").select("grand_total, tax_amount, tax_pct, commission_rate, commission_amount").eq("id", so.id).maybeSingle();
      return {
        ok: true,
        os: so.service_order_number,
        antes,
        depois: {
          total: Number(depois?.grand_total) || 0,
          imposto: Number(depois?.tax_amount) || 0,
          // com %, o imposto acompanha o total; nulo = valor fixo
          imposto_pct: depois?.tax_pct != null ? Number(depois.tax_pct) : null,
          comissao_pct: depois?.commission_rate != null ? Number(depois.commission_rate) : null,
          comissao_valor: Number(depois?.commission_amount) || 0,
        },
        base_de_calculo: Math.round(baseImposto * 100) / 100,
      };
    },
  },
  {
    name: "update_service_order_notes",
    description:
      "Edita os TEXTOS de um orçamento/OS que já existe — os mesmos campos da tela (Observações e Laudos Técnicos). " +
      "Laudo do serviço: initial_findings = Constatações Iniciais (o que se encontrou ao chegar), diagnosis = Diagnóstico, " +
      "solution_applied = Solução Aplicada, customer_visible_report = Relatório para o cliente (aparece no link do cliente), " +
      "technician_notes = Notas do Técnico. Escritório: extra_notes = 'Observações para impressão' (saem no PDF: condições, ressalvas, garantias, prazos) " +
      "e internal_notes = notas internas (nunca vão ao cliente). Aceita o NÚMERO da OS em `os` (OS-00112, ORÇ-00112) ou o id. " +
      "Por padrão SUBSTITUI o texto do campo; mode='append' acrescenta embaixo do que já está lá. Texto vindo de áudio: escreva limpo, em frases, sem inventar o que não foi dito. " +
      "Técnico grava só o laudo (não as observações de impressão nem as notas internas). Para orçamento novo, passe os campos direto em create_service_order.",
    input_schema: {
      type: "object",
      properties: {
        os: { type: "string", description: "Número do orçamento/OS como foi dito (OS-00112, ORÇ-00112, 112). Use isto OU service_order_id." },
        service_order_id: { type: "string", description: "UUID do orçamento/OS." },
        initial_findings: { type: "string", description: "Constatações Iniciais. String vazia limpa o campo." },
        diagnosis: { type: "string", description: "Diagnóstico. String vazia limpa o campo." },
        solution_applied: { type: "string", description: "Solução Aplicada. String vazia limpa o campo." },
        customer_visible_report: { type: "string", description: "Relatório para o cliente (visível no link do cliente). String vazia limpa o campo." },
        technician_notes: { type: "string", description: "Notas do Técnico. String vazia limpa o campo." },
        extra_notes: { type: "string", description: "Observações para impressão (visíveis ao cliente no PDF). String vazia limpa o campo." },
        internal_notes: { type: "string", description: "Notas internas (não aparecem no PDF). String vazia limpa o campo." },
        mode: { type: "string", enum: ["replace", "append"], description: "replace (padrão) troca o texto inteiro; append acrescenta ao final." },
      },
    },
    risk: "low",
    async execute(args, ctx) {
      // Até 16/09/2026 só create_service_order aceitava extra_notes: o agente sabia o que o
      // campo era (o prompt explica) e não tinha COMO gravá-lo numa OS existente — respondia
      // que tinha feito, ou tentava outra tool. Esta é a tool que faltava.
      //
      // 07/10/2026 (frente operacional): passou a gravar também o LAUDO — constatação,
      // diagnóstico, solução e relatório ao cliente —, os campos que a tela edita na seção
      // "Observações e Laudos Técnicos" (ServiceOrderForm.tsx, salvos direto em service_orders).
      // O técnico ganhou acesso porque é ele quem dita o diagnóstico em campo; as observações de
      // impressão e as notas internas (margem, material além do previsto) continuam fora dele.
      const { sb } = ctx;
      const camposDoLaudo = ["initial_findings", "diagnosis", "solution_applied", "customer_visible_report", "technician_notes"] as const;
      const camposDoEscritorio = ["extra_notes", "internal_notes"] as const;
      const pedidos = [...camposDoLaudo, ...camposDoEscritorio].filter((c) => args[c] != null);
      if (pedidos.length === 0) {
        return { error: "Diga o que gravar: diagnóstico, solução aplicada, relatório ao cliente, constatações, notas do técnico, observações para impressão ou notas internas." };
      }
      if (camposDoEscritorio.some((c) => args[c] != null)) {
        const blocked = blockTechnician(ctx);
        if (blocked) return { error: "Técnico grava o laudo (diagnóstico, solução, relatório ao cliente, constatações, notas do técnico) — observações para impressão e notas internas são do escritório." };
      }
      const achada = await acharOS(ctx, args);
      if (ehErro(achada)) return achada;
      // Mesma trava da tela (isLocked): faturada ou cancelada não edita.
      const guard = await assertEditableSo(sb, achada.id);
      if (guard) return guard;
      const { data: so, error: erroLeitura } = await sb
        .from("service_orders")
        .select(`id, service_order_number, ${pedidos.join(", ")}`)
        .eq("id", achada.id)
        .maybeSingle();
      if (erroLeitura) return { error: `Não consegui ler a OS para gravar o texto: ${erroLeitura.message}` };
      if (!so) return { error: "Orçamento/OS não encontrado." };

      const append = args.mode === "append";
      const junta = (atual: unknown, novo: unknown): string => {
        const n = String(novo ?? "").trim();
        if (!append) return n.slice(0, 8000);
        const a = String(atual ?? "").trim();
        return (a ? `${a}\n${n}` : n).slice(0, 8000);
      };
      const patch: Record<string, string> = {};
      // O texto que estava lá e foi trocado volta no resultado: substituir apaga, e o dono
      // precisa saber o que sumiu (a tela mostra o campo antes de ele apagar; aqui não).
      const substituido: Record<string, string> = {};
      for (const c of pedidos) {
        patch[c] = junta(so[c], args[c]);
        const antes = String(so[c] ?? "").trim();
        if (!append && antes && antes !== patch[c]) substituido[c] = antes;
      }

      const { error } = await sb.from("service_orders").update(patch).eq("id", so.id);
      if (error) throw error;
      return {
        ok: true,
        os: so.service_order_number,
        modo: append ? "acrescentado" : "substituído",
        gravado: patch,
        ...(Object.keys(substituido).length ? { texto_anterior_substituido: substituido } : {}),
      };
    },
  },
  {
    name: "update_quote_status",
    description:
      "Altera o status do CICLO DE ORÇAMENTO (campo quote_status, separado do status geral da OS): draft → sent → awaiting_approval → approved → awaiting_deposit, ou rejected a qualquer momento (exceto de rejected, que só volta pra draft). Use para mover um orçamento no funil de aprovação do cliente — não confundir com update_service_order_status. " +
      "rejected = perdido (o cliente não seguiu); vencer não é rejeitar. Com rejected, motivo_perda é obrigatório (sumiu = sem resposta, fechou_com_outro, desistiu, preco, prazo, outro).",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID do orçamento" },
        quote_status: { type: "string", enum: ["draft", "sent", "awaiting_approval", "approved", "awaiting_deposit", "rejected"] },
        // Retorno F5 (P11.3): o motivo da perda, obrigatório com rejected (3.4); sem_motivo_antigo é só da migration de dado
        motivo_perda: {
          type: "string", enum: [...MOTIVOS_DA_PERDA],
          description: "Obrigatório quando quote_status = rejected: por que o orçamento foi perdido.",
        },
      },
      required: ["id", "quote_status"],
    },
    risk: "low",
    roles: NON_TECHNICIAN_ROLES,
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      const { sb } = ctx;
      // (F5, P11.3) perdido sempre com motivo, antes de qualquer leitura ou gravação
      const perdido = args.quote_status === "rejected";
      if (perdido && !(MOTIVOS_DA_PERDA as readonly string[]).includes(String(args.motivo_perda ?? ""))) {
        return { error: "Diga o motivo da perda: sumiu, fechou com outro, desistiu, preço, prazo ou outro." };
      }
      // (F5) a leitura que falha não vira "draft": a transição seria conferida contra o status errado
      const { data: current, error: erroAtual } = await sb.from("service_orders").select("quote_status").eq("id", args.id).maybeSingle();
      if (erroAtual) throw erroAtual;
      const currentStatus = current?.quote_status || "draft";
      const allowed = QUOTE_STATUS_TRANSITIONS[currentStatus] || [];
      if (!allowed.includes(args.quote_status)) {
        return { error: `Transição inválida: ${currentStatus} → ${args.quote_status}. Permitidas a partir de ${currentStatus}: ${allowed.join(", ") || "nenhuma"}.` };
      }
      // O gatilho do quote_status carimba motivo_perda_em; sair de rejected apaga o motivo (P2.1).
      const mudanca = perdido
        ? { quote_status: "rejected", motivo_perda: String(args.motivo_perda), motivo_perda_por: "assistente" }
        : { quote_status: args.quote_status };
      const { data, error } = await sb.from("service_orders").update(mudanca).eq("id", args.id).select().single();
      if (error) throw error;
      return { ok: true, service_order: data };
    },
  },
  {
    name: "convert_external_quote_to_so",
    description: "Converte um orçamento externo (lead) em Ordem de Serviço via RPC.",
    input_schema: {
      type: "object",
      properties: { quote_id: { type: "string" } },
      required: ["quote_id"],
    },
    risk: "low",
    roles: NON_TECHNICIAN_ROLES,
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      const { admin } = ctx;
      const { data, error } = await admin.rpc("convert_external_quote_to_so", { _quote_id: args.quote_id });
      if (error) return { error: error.message };
      return { ok: true, result: data };
    },
  },
  {
    name: "cancel_service_order",
    description: "Cancela a OS/orçamento INTEIRO (RPC atômica): restaura estoque de peças, cancela recebíveis e pagamentos vinculados. Um item só (o cliente recusou a bateria) não é aqui: é cancelar_item_do_orcamento, se estiver na sua lista de ferramentas (senão, remove_service_order_item).",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string" },
        reason: { type: "string" },
      },
      required: ["service_order_id", "reason"],
    },
    risk: "high",
    roles: NON_TECHNICIAN_ROLES,
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      const { admin } = ctx;
      const { data, error } = await admin.rpc("cancel_service_order_cascade", {
        p_service_order_id: args.service_order_id,
        p_reason: args.reason,
      });
      if (error) return { error: error.message };
      if (!(data as any)?.success) return { error: "RPC não confirmou sucesso no cancelamento." };
      return {
        ok: true,
        parts_restored: (data as any).parts_restored,
        receivables_cancelled: (data as any).receivables_cancelled,
        payments_cancelled: (data as any).payments_cancelled,
      };
    },
  },
  {
    name: "reopen_service_order",
    description: "Reabre uma OS Concluída ou Faturada: cancela pagamentos confirmados e zera recebíveis, voltando a OS para 'completed' para reajuste.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string" },
        reason: { type: "string" },
      },
      required: ["service_order_id", "reason"],
    },
    // Destrutivo (cancela pagamentos confirmados) — mantém pendência de aprovação.
    risk: "medium",
    roles: NON_TECHNICIAN_ROLES,
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      const { admin } = ctx;
      const { data: so, error: soErr } = await admin.from("service_orders").select("status").eq("id", args.service_order_id).single();
      if (soErr) return { error: soErr.message };
      if (!so || !["invoiced", "completed"].includes(so.status)) {
        return { error: "Só é possível reabrir OS com status Faturada ou Concluída." };
      }

      // Fase 0b do Fechar juntas (28/10/2026), paridade com a tela (src/lib/cascade-updates.ts, reopenServiceOrder):
      // leitura que falha não vira "sem contas"; conta CANCELADA fica cancelada (antes voltava para 'pending' e
      // ressuscitava dívida); e pagamento que veio do extrato não se estorna daqui — um Pix pode ter pago outras
      // contas (forma A), e soltar a linha pelo reconciled_payment_id fazia o dinheiro voltar à fila e entrar em dobro.
      const { data: receivables, error: recErr } = await admin.from("receivables").select("*").eq("service_order_id", args.service_order_id);
      if (recErr) return { error: `Não consegui ler as contas da OS (${recErr.message}). Nada foi reaberto.` };
      const contas = ((receivables || []) as Array<{ id: string; amount: number; status: string | null }>).filter((r) => r.status !== "cancelled");
      let confirmados: Array<{ id: string; receivable_id: string; bank_transaction_id: string | null }> = [];
      if (contas.length) {
        const { data: pags, error: pagErr } = await admin.from("payments")
          .select("id, receivable_id, bank_transaction_id").in("receivable_id", contas.map((r) => r.id)).eq("status", "confirmed");
        if (pagErr) return { error: `Não consegui ler os pagamentos da OS (${pagErr.message}). Nada foi reaberto.` };
        confirmados = pags || [];
      }
      let doExtrato = confirmados.some((p) => !!p.bank_transaction_id);
      if (!doExtrato && confirmados.length) {
        const { data: linhas, error: linErr } = await admin.from("bank_transactions")
          .select("id").in("reconciled_payment_id", confirmados.map((p) => p.id)).limit(1);
        if (linErr) return { error: `Não consegui conferir o extrato dos pagamentos (${linErr.message}). Nada foi reaberto.` };
        doExtrato = (linhas || []).length > 0;
      }
      if (doExtrato) {
        return {
          error: "Esta OS tem pagamento que veio do extrato do banco. Para reabrir, desfaça antes o vínculo na correção do " +
            "lançamento (Ligado ao extrato). Nada foi reaberto.",
        };
      }
      for (const rec of contas) {
        for (const payment of confirmados.filter((p) => p.receivable_id === rec.id)) {
          const { error: e1 } = await admin.from("payments").update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancellation_reason: `${args.reason} (reabertura de OS)` }).eq("id", payment.id);
          if (e1) return { error: `Não consegui estornar um pagamento da OS (${e1.message}). A reabertura parou no meio: confira as contas da OS.` };
        }
        const { error: e2 } = await admin.from("receivables").update({ paid_amount: 0, balance_amount: rec.amount, status: "pending" }).eq("id", rec.id);
        if (e2) return { error: `Não consegui reabrir uma conta da OS (${e2.message}). A reabertura parou no meio: confira as contas da OS.` };
      }

      const { data: updated, error: updErr } = await admin
        .from("service_orders")
        .update({ status: "completed", reopened_at: new Date().toISOString(), reopen_reason: args.reason })
        .eq("id", args.service_order_id)
        .select()
        .single();
      if (updErr) return { error: updErr.message };
      return { ok: true, service_order: updated };
    },
  },
];

// Item cancelado, F5 (04/12/2026): o assistente cancela e reativa item do orçamento/OS a pedido do cliente (PLANO §5.2).
//
// "O cliente não quer a bateria" → cancelar_item_do_orcamento: o item fica RISCADO no documento, sai do total e dá para
// reativar (reativar: true, no mesmo verbo). Apagar (remove_service_order_item) é para o que foi lançado errado.
//
// O banco faz tudo (porta da F2: public.os_item_cancelar / public.os_item_reativar): simula por padrão, redistribui as
// contas a receber, refaz desconto/imposto/comissão e recusa com a frase pronta. Aqui só:
//   1. o pedido conferido sem banco (preValidar);
//   2. antes da pendência (antesDaPendencia): o interruptor, os itens resolvidos (id, número fixo do serviço ou nome) e a
//      simulação — pergunta do banco (precisa_responder) e item em dúvida viram needs_choice; recusa vira erro. Nada é
//      registrado nesses casos;
//   3. o cartão do "sim" montado da simulação (resumirCancelamentoDeItem, molde do resumirRestauracao);
//   4. a execução com os ids e o hash do retrato (p_conferir): se o documento mudou depois do cartão, o banco recusa.
//
// A simulação do mesmo pedido é lembrada por 60 s (como no restaurar): o gancho, o retrato e o cartão leem a mesma, e o
// hash guardado é o da simulação que o dono leu.
import { cargosQueContam, lerRetrato, NON_TECHNICIAN_ROLES, type Role, type ToolCtx, type ToolDef } from "./registry.ts";
import { mensagemDoBanco } from "./lancamentos.ts";
import { reais } from "../../papelada/texto.ts";
import { numeroDito, ORDINAIS, ordinalDito, semAcento, temAsPalavras, temOOrdinalNoNome } from "../../linhas-da-os.ts";
import {
  diaMesBR, type ItemCanceladoDaOS, loadSoItems, perguntaDoNome, perguntaDoNumero, resolveSoItem, type SoItem, type SoItens,
} from "./service-orders.ts";
import { cancelarItemLigado, cancelarItemLigadoNasSettings } from "./item-cancelado-sinais.ts";

export const CANCELAR_ITEM = "cancelar_item_do_orcamento";
export const TITULO_DO_CANCELAR = "Cancelar item do orçamento/OS";
export const TITULO_DO_REATIVAR = "Reativar item do orçamento/OS";

/** A porta só abre para administrador e financeiro (G1 da F2); o técnico nem vê a ferramenta. */
export const CARGOS_DO_CANCELAR: Role[] = ["admin", "financial"];
const SEM_CARGO = "Cancelar ou reativar item é só para administrador e financeiro: peça a um deles. Nada foi alterado.";
export const CANCELAR_DESLIGADO =
  "Cancelar item ainda não está ligado (o dono liga quando quiser). Nada foi alterado. Se o dono quiser mesmo tirar o " +
  "item de vez, é remove_service_order_item: pergunte antes.";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ITENS = 30;

const texto = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "");
const umaLinha = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const num = (v: unknown) => Number(v) || 0;
const qtd = (v: unknown) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

// ─── o pedido, sem banco ────────────────────────────────────────────────────────────────────────────────────────────

/** As respostas que a porta aceita, por ação, e os valores de cada uma. */
const VALORES_DAS_RESPOSTAS: Record<string, readonly (string | boolean)[]> = {
  peca_usada: [true, false],
  levar_pecas: [true, false],
  desconto: ["manter_valor", "manter_percentual"],
  imposto: ["proporcional", "manter"],
  comissao: ["proporcional", "manter"],
};
const RESPOSTAS_DO_CANCELAR = ["peca_usada", "levar_pecas", "desconto", "imposto", "comissao"];
const RESPOSTAS_DO_REATIVAR = ["desconto", "imposto", "comissao"];

export interface PedidoDeCancelar {
  /** O uuid do orçamento/OS (o número já foi trocado pelo id em agent.ts) ou como veio. */
  os: string;
  /** Os itens como ditos: item_id, número do serviço ou nome. */
  itens: string[];
  motivo: string | null;
  respostas: Record<string, string | boolean>;
  reativar: boolean;
}

function booleano(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  const t = semAcento(texto(v));
  if (t === "true" || t === "sim") return true;
  if (t === "false" || t === "nao") return false;
  return null;
}

function itemDito(v: unknown): string {
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return texto(o.item_id ?? o.id ?? o.descricao ?? o.nome);
  }
  return texto(v);
}

/** Os argumentos conferidos sem banco (o preValidar, o gancho, o cartão e o execute leem igual). */
export function pedidoDeCancelar(args: Record<string, unknown> | null | undefined): PedidoDeCancelar | { error: string } {
  const os = texto(args?.service_order_id);
  if (!os) return { error: "Diga qual orçamento/OS (o número, como ORÇ-00140, ou o id)." };
  const brutos = Array.isArray(args?.itens) ? args!.itens as unknown[] : args?.itens == null ? [] : [args.itens];
  const itens = [...new Set(brutos.map(itemDito).filter(Boolean))];
  if (!itens.length) {
    return { error: "Diga quais itens em itens: o item_id de get_service_order, o número do serviço na via (\"3\") ou o nome." };
  }
  if (itens.length > MAX_ITENS) return { error: `São ${itens.length} itens: no máximo ${MAX_ITENS} de cada vez.` };
  const reativar = booleano(args?.reativar) === true;
  const motivo = reativar ? null : texto(args?.motivo) || null;
  if (motivo && (motivo.length < 3 || motivo.length > 300)) {
    return { error: "O motivo tem de ter de 3 a 300 letras (ou fica vazio: o sistema grava \"A pedido do cliente\")." };
  }
  let brutas: unknown = args?.respostas ?? {};
  if (typeof brutas === "string") {
    try {
      brutas = brutas.trim() ? JSON.parse(brutas) : {};
    } catch {
      return { error: "respostas vem como objeto: { \"chave\": valor }, com o valor da opção que o dono escolheu." };
    }
  }
  if (!brutas || typeof brutas !== "object" || Array.isArray(brutas)) {
    return { error: "respostas vem como objeto: { \"chave\": valor }, com o valor da opção que o dono escolheu." };
  }
  const aceitas = reativar ? RESPOSTAS_DO_REATIVAR : RESPOSTAS_DO_CANCELAR;
  const respostas: Record<string, string | boolean> = {};
  for (const [chave, valor] of Object.entries(brutas as Record<string, unknown>)) {
    if (valor === null || valor === undefined || valor === "") continue;
    if (!aceitas.includes(chave)) {
      return { error: `A resposta "${chave}" não vale para ${reativar ? "reativar" : "cancelar"}. Use só as chaves que a ferramenta perguntou.` };
    }
    const validos = VALORES_DAS_RESPOSTAS[chave];
    const v = typeof validos[0] === "boolean" ? booleano(valor) : texto(valor);
    if (v === null || !validos.includes(v)) {
      return { error: `A resposta "${chave}" é ${validos.map((x) => JSON.stringify(x)).join(" ou ")}.` };
    }
    respostas[chave] = v;
  }
  return { os, itens, motivo, respostas, reativar };
}

function podeCancelar(args: unknown, ctx: Pick<ToolCtx, "userRole">): { error: string } | null {
  return cargosQueContam(args, ctx).every((c) => CARGOS_DO_CANCELAR.includes(c as Role)) ? null : { error: SEM_CARGO };
}

// ─── os itens: id, número fixo do serviço ou nome ───────────────────────────────────────────────────────────────────

const INSTRUCAO_DA_ESCOLHA =
  "Pergunte ao dono e chame cancelar_item_do_orcamento de novo com TODOS os itens do pedido em itens (o item_id do " +
  "escolhido no lugar do que estava em dúvida). Nada foi registrado.";

type Achado = { id: string } | { resposta: Record<string, unknown> };

const descricaoDoVivo = (i: SoItem) => (i.table === "service_order_services" && i.numero ? `${i.numero} · ${i.label}` : i.label);
const descricaoDoCancelado = (c: ItemCanceladoDaOS) => (c.tipo === "servico" && c.numero ? `${c.numero} · ${c.nome}` : c.nome);
const opcaoDoVivo = (i: SoItem) => ({
  item_id: i.id,
  ...(i.table === "service_order_services" ? { numero: i.numero ?? null } : {}),
  descricao: descricaoDoVivo(i),
  quantidade: i.quantity,
  total: i.total,
});
const opcaoDoCancelado = (c: ItemCanceladoDaOS) => ({
  item_id: c.id,
  ...(c.tipo === "servico" && c.numero ? { numero: c.numero } : {}),
  descricao: descricaoDoCancelado(c),
  quantidade: c.quantidade,
  cancelado_em: diaMesBR(c.cancelado_em),
});

function escolha(message: string, options: unknown[], extra: Record<string, unknown> = {}): Achado {
  return { resposta: { needs_choice: true, nada_registrado: true, message, options, ...extra, instruction: INSTRUCAO_DA_ESCOLHA } };
}
function recusa(error: string, extra: Record<string, unknown> = {}): Achado {
  return { resposta: { error, nada_registrado: true, ...extra } };
}
/** As perguntas de service-orders.ts (número sozinho, nome não achado), com a instrução desta ferramenta. */
function comInstrucao(r: Record<string, unknown>): Achado {
  const { nada_alterado: _nada, ...resto } = r;
  return { resposta: { ...resto, nada_registrado: true, instruction: INSTRUCAO_DA_ESCOLHA } };
}

function jaCancelado(c: ItemCanceladoDaOS): Achado {
  return recusa(
    `"${descricaoDoCancelado(c)}" já está cancelado a pedido do cliente desde ${diaMesBR(c.cancelado_em)}. ` +
      "Para trazer de volta, é reativar (reativar: true).",
    { item_cancelado: opcaoDoCancelado(c) },
  );
}

function canceladosPeloNome(cancelados: ItemCanceladoDaOS[], dito: string): ItemCanceladoDaOS[] {
  const q = semAcento(dito);
  const iguais = cancelados.filter((c) => semAcento(c.nome) === q);
  return iguais.length ? iguais : cancelados.filter((c) => temAsPalavras(c.nome, dito));
}

/** Um item a cancelar: tem de estar VIVO no documento. Número sozinho sempre pergunta (perguntaDoNumero). */
export function acharParaCancelar(items: SoItens, dito: string): Achado {
  const cancelados = items.cancelados ?? [];
  if (UUID_RE.test(dito)) {
    const vivo = items.find((i) => i.id.toLowerCase() === dito.toLowerCase());
    if (vivo) return { id: vivo.id };
    const c = cancelados.find((x) => x.id.toLowerCase() === dito.toLowerCase());
    if (c) return jaCancelado(c);
    return recusa(`O item_id ${dito} não é deste orçamento/OS. Releia os itens com get_service_order.`);
  }
  if (numeroDito(dito) !== null || ordinalDito(dito) !== null) {
    if (!items.length) return recusa("Este orçamento/OS não tem item que possa ser cancelado.");
    // O "4" do cartão da proposta conta peças e mão de obra juntas; o da via é só de serviço: pergunta, nunca adivinha.
    const pergunta = perguntaDoNumero(items, dito, "cancelar");
    if (pergunta) return comInstrucao(pergunta);
  }
  const { item, matches } = resolveSoItem(items, undefined, dito);
  if (item) return { id: item.id };
  if (matches && matches.length > 1) {
    return escolha(`"${dito}" casa com ${matches.length} itens: ${matches.map(descricaoDoVivo).join("; ")}. Qual cancelar?`, matches.map(opcaoDoVivo));
  }
  const porNome = canceladosPeloNome(cancelados, dito);
  if (porNome.length === 1) return jaCancelado(porNome[0]);
  if (!items.length) return recusa("Este orçamento/OS não tem item que possa ser cancelado.");
  return comInstrucao(perguntaDoNome(items, dito, "cancelar"));
}

/**
 * Um item a reativar: tem de estar entre os cancelados. Número sozinho (ou ordinal) PERGUNTA, como no remover, no editar e
 * no cancelar (regra c-4 da F3): o "2" pode ser o do cartão da proposta, e "o quarto" pode ser o cômodo.
 */
export function acharParaReativar(items: SoItens, dito: string): Achado {
  const cancelados = items.cancelados ?? [];
  if (!cancelados.length) return recusa("Este orçamento/OS não tem item cancelado para reativar.");
  const opcoes = cancelados.map(opcaoDoCancelado);
  const lista = cancelados.map(descricaoDoCancelado).join("; ");
  if (UUID_RE.test(dito)) {
    const c = cancelados.find((x) => x.id.toLowerCase() === dito.toLowerCase());
    if (c) return { id: c.id };
    const vivo = items.find((i) => i.id.toLowerCase() === dito.toLowerCase());
    if (vivo) return recusa(`"${descricaoDoVivo(vivo)}" não está cancelado: continua no documento.`);
    return recusa(`O item_id ${dito} não é deste orçamento/OS. Releia os itens com get_service_order (itens_cancelados).`);
  }
  const numero = numeroDito(dito);
  const ordinal = numero === null ? ordinalDito(dito) : null;
  const n = numero ?? ordinal;
  if (n !== null) {
    const c = cancelados.find((x) => x.tipo === "servico" && x.numero === n);
    const peloNome = ordinal === null ? [] : cancelados.filter((x) => x !== c && temOOrdinalNoNome(x.nome, ordinal));
    if (!c && !peloNome.length) return escolha(`Não há serviço ${n} cancelado. Os cancelados: ${lista}. Qual reativar?`, opcoes);
    const doNumero = c ? `o serviço ${n} da via ("${c.nome}", cancelado)` : `nenhum serviço ${n} cancelado`;
    const message = peloNome.length
      ? `"${dito}" pode ser ${doNumero} ou o que tem "${ORDINAIS[n - 1]}" no nome: ${peloNome.map(descricaoDoCancelado).join("; ")}. ` +
        "Pergunte ao dono qual reativar e passe o item_id — não reative sem a confirmação."
      : `"${dito}" é só um número. O serviço ${n} da via cancelado é "${c!.nome}" — é esse que é para reativar? ` +
        "Confirme com o dono e passe o item_id.";
    return escolha(message, [...(c ? [c] : []), ...peloNome].map(opcaoDoCancelado));
  }
  const porNome = canceladosPeloNome(cancelados, dito);
  if (porNome.length === 1) return { id: porNome[0].id };
  if (porNome.length > 1) {
    return escolha(`"${dito}" casa com ${porNome.length} itens cancelados: ${porNome.map(descricaoDoCancelado).join("; ")}. Qual reativar?`, porNome.map(opcaoDoCancelado));
  }
  const { item } = resolveSoItem(items, undefined, dito);
  if (item) return recusa(`"${descricaoDoVivo(item)}" não está cancelado: continua no documento.`);
  return escolha(`Não achei "${dito}" entre os cancelados. Os cancelados: ${lista}. Qual reativar?`, opcoes);
}

// ─── a simulação (com as perguntas do banco) ────────────────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
type Simulacao = Record<string, any>;
type Respostas = Record<string, string | boolean>;

/** Uma resposta do dono que o banco perguntou: a pergunta e a opção escolhida, em palavras de gente (para o cartão). */
export interface RespostaDoDono { chave: string; pergunta: string; escolha: string }

export type Preparo =
  | {
    pronto: true;
    p: PedidoDeCancelar;
    ids: string[];
    s: Simulacao;
    /** Só as respostas que o banco perguntou (as que vão à porta e ao retrato). */
    respostas: Respostas;
    respondidas: RespostaDoDono[];
    /** As chaves que o modelo mandou sem o banco perguntar: descartadas, e o cartão diz. */
    ignoradas: string[];
    /** O número fixo (vitrine) de cada serviço escolhido: o cartão e a mensagem do "sim" (fora do hash). */
    numeros: Record<string, number>;
  }
  | { pronto: false; resultado: Record<string, unknown> };

function argumentosDaPorta(p: PedidoDeCancelar, ids: string[], simular: boolean, hash: string | null, autor: string | null, respostas: Respostas) {
  return p.reativar
    ? { p_itens: ids, p_respostas: respostas, p_simular: simular, p_conferir: hash, p_via: "assistente", p_autor: autor }
    : {
      p_itens: ids, p_motivo: p.motivo, p_respostas: respostas, p_simular: simular, p_conferir: hash, p_via: "assistente",
      p_autor: autor,
    };
}

/** As respostas em palavras de gente, quando o sistema não perguntou (a linha "não valem" do cartão). */
const ASSUNTO_DA_RESPOSTA: Record<string, string> = {
  peca_usada: "se a peça já foi usada",
  levar_pecas: "se as peças ligadas saem junto",
  desconto: "como fica o desconto",
  imposto: "como fica o imposto",
  comissao: "como fica a comissão",
};

/** Quantas simulações, no máximo, para o banco perguntar tudo (levar_pecas abre peca_usada; uma por rodada). */
const MAX_RODADAS = 6;

/**
 * A frase do banco numa linha, sem o "Nada foi alterado." do fim (quem chama acrescenta o dele) — também entre
 * parênteses, como na trava da F2 rodada 2 ("Tente de novo em instantes (nada foi alterado).").
 */
function fraseDoBanco(error: unknown): string {
  return umaLinha(mensagemDoBanco(error)).replace(/\s*\(?\s*nada foi alterado\s*\.?\s*\)?\s*\.?$/i, "").replace(/\.$/, "");
}

interface PerguntaDoBanco {
  chave?: string;
  pergunta?: string;
  opcoes?: Array<{ valor?: unknown; texto?: string; valor_em_reais?: number | null }>;
  /** O porquê de uma opção só servir (ex.: só "manter" o imposto passa no piso do já pago). */
  dica?: string;
}

/** precisa_responder → needs_choice em palavras de gente (a chave fica só para a nova chamada). */
export function perguntasParaODono(s: Simulacao, p: PedidoDeCancelar): Record<string, unknown> {
  const perguntas = (Array.isArray(s?.precisa_responder) ? s.precisa_responder : []) as PerguntaDoBanco[];
  const doc = texto(s?.documento) || "o documento";
  const frases = perguntas.map((q) => {
    const opcoes = (q.opcoes ?? []).map((o) => `"${o.texto ?? String(o.valor)}"${o.valor_em_reais != null ? ` (${reais(num(o.valor_em_reais))})` : ""}`);
    return `${umaLinha(q.pergunta)} ${opcoes.join(" ou ")}${q.dica ? ` (${umaLinha(q.dica)})` : ""}`.trim();
  });
  return {
    needs_choice: true,
    nada_registrado: true,
    documento: s?.documento ?? null,
    message: `Antes de ${p.reativar ? "reativar" : "cancelar"} no ${doc}, o dono precisa responder: ${frases.join(" · ")}`,
    perguntas: perguntas.map((q) => ({
      chave: q.chave,
      pergunta: umaLinha(q.pergunta),
      ...(q.dica ? { dica: umaLinha(q.dica) } : {}),
      opcoes: (q.opcoes ?? []).map((o) => ({
        valor: o.valor,
        texto: o.texto ?? String(o.valor),
        ...(o.valor_em_reais != null ? { valor_em_reais: num(o.valor_em_reais) } : {}),
      })),
    })),
    instruction:
      "Pergunte ao dono com essas palavras (sem o nome da chave). Com a resposta, chame cancelar_item_do_orcamento de novo " +
      "com os MESMOS itens e respostas = { chave: valor } — o valor da opção escolhida, somado às respostas que você já " +
      "tinha passado (ex.: {\"peca_usada\": false}). Nada foi registrado.",
  };
}

const PREPAROS = new WeakMap<object, Map<string, { em: number; resultado: Promise<Preparo> }>>();

/**
 * O pedido inteiro, até a simulação: cargo e argumentos ficam com o preValidar; aqui o interruptor (só cancelar), os
 * itens e a porta com p_simular = true. Lembrado por 60 s só quando fica pronto (pergunta e recusa nunca ficam).
 * Leitura que falha lança: o gancho do agent.ts diz "não consegui conferir", o cartão vira uma linha "⚠️".
 */
// deno-lint-ignore no-explicit-any
export function prepararPedido(db: any, args: Record<string, unknown>, autor: string | null): Promise<Preparo> {
  const p = pedidoDeCancelar(args);
  if ("error" in p) return Promise.resolve({ pronto: false, resultado: { error: p.error, nada_registrado: true } });
  const respostas = Object.keys(p.respostas).sort().map((k) => [k, p.respostas[k]]);
  const chave = JSON.stringify([p.os, p.itens, p.motivo, respostas, p.reativar, autor]);
  if (!db || typeof db !== "object") return preparar(db, p, autor);
  let doClient = PREPAROS.get(db);
  if (!doClient) {
    doClient = new Map();
    PREPAROS.set(db, doClient);
  }
  const guardado = doClient.get(chave);
  if (guardado && Date.now() - guardado.em < 60_000) return guardado.resultado;
  const resultado = preparar(db, p, autor);
  doClient.set(chave, { em: Date.now(), resultado });
  resultado.then((r) => { if (!r.pronto) doClient!.delete(chave); }, () => doClient!.delete(chave));
  return resultado;
}

// deno-lint-ignore no-explicit-any
async function preparar(db: any, p: PedidoDeCancelar, autor: string | null): Promise<Preparo> {
  const nao = (resultado: Record<string, unknown>): Preparo => ({ pronto: false, resultado });
  if (!UUID_RE.test(p.os)) {
    return nao({ error: `Não achei o orçamento/OS "${p.os}". Use o número (ORÇ-00140, OS-00140) ou o id de get_service_order.`, nada_registrado: true });
  }
  if (!p.reativar && !(await cancelarItemLigado(db))) return nao({ error: CANCELAR_DESLIGADO, nada_registrado: true, desligado: true });
  const items = await loadSoItems(db, p.os);
  const ids: string[] = [];
  for (const dito of p.itens) {
    const r = p.reativar ? acharParaReativar(items, dito) : acharParaCancelar(items, dito);
    if ("resposta" in r) return nao(r.resposta);
    if (!ids.includes(r.id)) ids.push(r.id);
  }
  const verbo = p.reativar ? "reativar" : "cancelar";
  // Resposta só vale se o BANCO perguntou (revisão da F5): simula sem nenhuma; a cada pergunta que o modelo já respondeu,
  // aceita a resposta e simula de novo (levar_pecas abre peca_usada). O que o modelo mandou sem pergunta é descartado e
  // o cartão diz; o que foi aceito aparece no cartão em palavras de gente e vai ao retrato (o execute manda o mesmo).
  const respostas: Respostas = {};
  const respondidas: RespostaDoDono[] = [];
  let s: Simulacao = {};
  for (let rodada = 0; ; rodada++) {
    const { data, error } = await db.rpc(p.reativar ? "os_item_reativar" : "os_item_cancelar", argumentosDaPorta(p, ids, true, null, autor, { ...respostas }));
    if (error) return nao({ error: `Não dá para ${verbo}: ${fraseDoBanco(error)}. Nada foi alterado.`, nada_registrado: true });
    if (!data || typeof data !== "object") return nao({ error: `Não consegui simular: o banco não devolveu nada. Nada foi alterado.`, nada_registrado: true });
    s = data as Simulacao;
    const perguntas = (Array.isArray(s.precisa_responder) ? s.precisa_responder : []) as PerguntaDoBanco[];
    const novas = perguntas.filter((q) => q.chave && q.chave in p.respostas && !(q.chave in respostas));
    if (!novas.length) break;
    if (rodada + 1 >= MAX_RODADAS) {
      return nao({ error: "Não consegui simular: o sistema seguiu perguntando. Nada foi alterado; peça de novo.", nada_registrado: true });
    }
    for (const q of novas) {
      const valor = p.respostas[q.chave!];
      respostas[q.chave!] = valor;
      const opcao = (q.opcoes ?? []).find((o) => String(o.valor) === String(valor));
      respondidas.push({ chave: q.chave!, pergunta: umaLinha(q.pergunta), escolha: umaLinha(opcao?.texto ?? String(valor)) });
    }
  }
  const ignoradas = Object.keys(p.respostas).filter((k) => !(k in respostas));
  if (Array.isArray(s.precisa_responder) && s.precisa_responder.length) return nao(perguntasParaODono(s, p));
  if (!texto(s.hash)) return nao({ error: "Não consegui simular: a simulação veio sem a marca do documento. Nada foi alterado.", nada_registrado: true });
  // A porta da F2 final devolve o número do serviço (nos dois verbos); se faltar, o cartão usa o número fixo da vitrine
  // (IC-05). Não entra no hash.
  const numeros = new Map<string, number>();
  for (const i of items) if (i.table === "service_order_services" && i.numero) numeros.set(i.id, i.numero);
  for (const c of items.cancelados ?? []) if (c.numero) numeros.set(c.id, c.numero);
  if (Array.isArray(s.itens)) {
    // deno-lint-ignore no-explicit-any
    s.itens = s.itens.map((i: any) => (i?.tipo === "servico" && !i.numero && numeros.has(i.id) ? { ...i, numero: numeros.get(i.id) } : i));
  }
  const numerosDosItens: Record<string, number> = {};
  for (const id of ids) if (numeros.has(id)) numerosDosItens[id] = numeros.get(id)!;
  return { pronto: true, p, ids, s, respostas, respondidas, ignoradas, numeros: numerosDosItens };
}

// ─── o cartão do "sim" ──────────────────────────────────────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
function linhaDoItem(i: any): string {
  const nome = texto(i?.nome) || "item";
  if (i?.tipo === "servico") return `${i?.numero ? `Serviço ${i.numero} · ` : "Serviço: "}${nome} (${reais(num(i?.valor))})`;
  return `Peça: ${nome} (${qtd(i?.quantidade)} un., ${reais(num(i?.valor))})`;
}

function linhasDasContas(s: Simulacao): string[] {
  // deno-lint-ignore no-explicit-any
  return (Array.isArray(s?.recebiveis) ? s.recebiveis : []).map((r: any) =>
    `- ${texto(r?.descricao) || "Parcela"}: ${reais(num(r?.de))} → ${r?.status === "cancelled" ? "cancelada" : reais(num(r?.para))}`
  );
}

interface Aviso { texto: string; perda_real: boolean }
function avisosDoBanco(s: Simulacao): Aviso[] {
  // deno-lint-ignore no-explicit-any
  return (Array.isArray(s?.avisos) ? s.avisos : []).map((a: any) => ({ texto: umaLinha(a?.texto), perda_real: a?.perda_real === true }))
    .filter((a: Aviso) => a.texto);
}

/**
 * O cartão: os itens (serviço com o número fixo), o motivo, o total antes → depois (e o já pago), desconto/imposto/comissão
 * que mudam, as contas a receber, a nova assinatura e os avisos (o que se perde primeiro). Recusa é UMA linha "⚠️": o
 * runAgentLoop não grava pendência (RESUMO_QUE_RESOLVE).
 */
export function cartaoDoCancelamento(
  s: Simulacao,
  p: PedidoDeCancelar,
  r: { respondidas?: RespostaDoDono[]; ignoradas?: string[] } = {},
): string {
  const doc = texto(s?.documento) || "documento";
  const linhas = [
    p.reativar
      ? `Reativar no *${doc}* (o item volta ao documento e ao total):`
      : `Cancelar a pedido do cliente no *${doc}* (fica riscado no documento; dá para reativar depois):`,
  ];
  for (const i of Array.isArray(s?.itens) ? s.itens : []) linhas.push(`- ${linhaDoItem(i)}`);
  if (p.motivo) linhas.push(`Motivo: ${p.motivo}`);
  // As respostas que valem (o banco perguntou) e as que o modelo mandou sem pergunta (não valem): o dono vê o que aprova.
  if (r.respondidas?.length) linhas.push("Respostas do dono:", ...r.respondidas.map((x) => `- ${x.pergunta} → ${x.escolha}`));
  if (r.ignoradas?.length) {
    linhas.push(`O sistema não perguntou ${r.ignoradas.map((k) => ASSUNTO_DA_RESPOSTA[k] ?? k).join(", ")}: essa resposta não vale e ficou de fora.`);
  }
  const pago = num(s?.ja_pago);
  linhas.push(`Total: *${reais(num(s?.total_antes))}* → *${reais(num(s?.total_depois))}*${pago > 0 ? ` (já pago: ${reais(pago)})` : ""}`);
  for (const [rotulo, chave] of [["Desconto", "desconto"], ["Imposto", "imposto"], ["Comissão", "comissao"]] as const) {
    const v = s?.[chave];
    if (v && typeof v === "object" && Math.abs(num(v.de) - num(v.para)) >= 0.005) linhas.push(`${rotulo}: ${reais(num(v.de))} → ${reais(num(v.para))}`);
  }
  const contas = linhasDasContas(s);
  if (contas.length) linhas.push("Contas a receber:", ...contas);
  if (s?.pede_nova_assinatura === true) linhas.push("O cliente terá de assinar de novo (o documento assinado muda).");
  const avisos = avisosDoBanco(s);
  const perdas = avisos.filter((a) => a.perda_real);
  const outros = avisos.filter((a) => !a.perda_real);
  if (perdas.length) linhas.push("⚠️ *Atenção:*", ...perdas.map((a) => `- ${a.texto}`));
  if (outros.length) linhas.push("Também:", ...outros.map((a) => `- ${a.texto}`));
  return linhas.join("\n");
}

/** O resumo do cartão (buildPendingSummary, agent.ts). Pergunta ou recusa que escaparam do gancho: uma linha "⚠️". */
// deno-lint-ignore no-explicit-any
export async function resumirCancelamentoDeItem(admin: any, args: Record<string, unknown>, autor: string | null): Promise<string> {
  const r = await prepararPedido(admin, args, autor);
  if (!r.pronto) return `⚠️ ${umaLinha(r.resultado.error ?? r.resultado.message ?? "Não consegui simular o pedido. Nada foi alterado.")}`;
  return cartaoDoCancelamento(r.s, r.p, r);
}

// ─── a ferramenta ───────────────────────────────────────────────────────────────────────────────────────────────────

export const cancelarItemTools: ToolDef[] = [
  {
    name: CANCELAR_ITEM,
    description:
      "Cancela item(ns) de um orçamento/OS A PEDIDO DO CLIENTE (o cliente recusou, desistiu, vai comprar fora): o item fica " +
      "RISCADO no documento e no link, sai do total, e dá para reativar depois (reativar: true, no mesmo verbo). As contas a " +
      "receber, o desconto, o imposto e a comissão acompanham. Lançou errado (o cliente nunca pediu)? É " +
      "remove_service_order_item. A OS inteira é cancel_service_order. Passe TODOS os itens do pedido numa chamada só (um " +
      "pedido novo na mesma OS substitui o cartão anterior). Sempre pede o 'sim': o cartão mostra os itens, o total antes e " +
      "depois, as contas e o que se perde — não pergunte antes. Se voltar needs_choice (item em dúvida ou pergunta do " +
      "sistema, como 'a peça já foi usada?'), pergunte ao dono e chame de novo. Só orçamento e OS em andamento; " +
      "administrador e financeiro.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "Número (ORÇ-00140, OS-00140) ou id do orçamento/OS." },
        itens: {
          type: "array",
          items: { type: "string" },
          description:
            "TODOS os itens do pedido. Cada um: o item_id (de get_service_order; os cancelados vêm em itens_cancelados), o " +
            "número do serviço na via (\"3\") ou o nome. Número sozinho volta como pergunta.",
        },
        motivo: {
          type: "string",
          description: "Opcional: o porquê, como o dono disse (\"achou caro\"). Fica só no histórico, não vai ao papel. Vazio = \"A pedido do cliente\".",
        },
        respostas: {
          type: "object",
          description: "Só depois de a ferramenta perguntar: { chave: valor }, com o valor da opção que o dono escolheu.",
          properties: {
            peca_usada: { type: "boolean" },
            levar_pecas: { type: "boolean" },
            desconto: { type: "string", enum: ["manter_valor", "manter_percentual"] },
            imposto: { type: "string", enum: ["proporcional", "manter"] },
            comissao: { type: "string", enum: ["proporcional", "manter"] },
          },
        },
        reativar: { type: "boolean", description: "true = trazer de volta itens cancelados (o contrário de cancelar)." },
      },
      required: ["service_order_id", "itens"],
    },
    risk: "medium",
    roles: NON_TECHNICIAN_ROLES,
    gravarSolicitante: true,
    // Revisão da F5: com o interruptor desligado (ou sem a chave), a ferramenta não aparece ao modelo (nem pela rede) —
    // "o cliente não quer X" segue a rota de antes (remover), sem gastar uma ida. Reativar volta a ser só pela tela.
    ligadaPor: cancelarItemLigadoNasSettings,
    // Cancelar e reativar são o mesmo verbo, mas o dono lê no sino/WhatsApp o que vai acontecer.
    tituloDaPendencia: (args) => (booleano(args?.reativar) === true ? TITULO_DO_REATIVAR : TITULO_DO_CANCELAR),
    // Sem banco (o contrato do preValidar): cargo e argumentos.
    preValidar(args, ctx) {
      const semCargo = podeCancelar(args, ctx);
      if (semCargo) return { ...semCargo, nada_registrado: true };
      const p = pedidoDeCancelar(args);
      return "error" in p ? { error: p.error, nada_registrado: true } : null;
    },
    // Com banco, antes da pendência: interruptor, itens e simulação. Pergunta e recusa voltam ao modelo sem cartão.
    async antesDaPendencia(args, ctx) {
      const r = await prepararPedido(ctx.admin, args, ctx.userId || null);
      return r.pronto ? null : r.resultado;
    },
    // O que o dono aprova: os ids resolvidos e o hash da simulação que ele leu (o banco recusa se o documento mudou).
    async retratoDaPendencia(args, ctx) {
      const r = await prepararPedido(ctx.admin, args, ctx.userId || null);
      if (!r.pronto) return null;
      return {
        acao: r.p.reativar ? "reativar" : "cancelar",
        documento: r.s.documento ?? null,
        documento_id: r.s.documento_id ?? r.p.os,
        itens: r.ids,
        hash: r.s.hash,
        // as respostas que o banco perguntou (a simulação do hash foi com elas): o execute manda as mesmas
        respostas: r.respostas,
        numeros: r.numeros,
        total_antes: r.s.total_antes ?? null,
        total_depois: r.s.total_depois ?? null,
      };
    },
    async execute(args, ctx) {
      const semCargo = podeCancelar(args, ctx);
      if (semCargo) return semCargo;
      const p = pedidoDeCancelar(args);
      if ("error" in p) return { error: `Nada foi alterado: ${p.error}`, nada_alterado: true };
      // O "sim" foi sobre a simulação guardada: sem o hash e os ids dela, não grava às cegas.
      const retrato = lerRetrato(args);
      const hash = texto(retrato?.hash);
      const ids = (Array.isArray(retrato?.itens) ? retrato!.itens as unknown[] : []).map(texto).filter((x) => UUID_RE.test(x));
      const acao = p.reativar ? "reativar" : "cancelar";
      if (!hash || !ids.length || retrato?.acao !== acao) {
        return {
          error: "Nada foi alterado: o pedido não guardou a simulação. Peça de novo que eu simulo e mostro o que muda.",
          nada_alterado: true,
        };
      }
      const respostasDoRetrato = retrato?.respostas && typeof retrato.respostas === "object" && !Array.isArray(retrato.respostas)
        ? retrato.respostas as Respostas
        : {};
      const db = ctx.admin ?? ctx.sb;
      const { data, error } = await db.rpc(
        p.reativar ? "os_item_reativar" : "os_item_cancelar",
        argumentosDaPorta(p, ids, false, hash, ctx.userId || null, respostasDoRetrato),
      );
      if (error) return { error: `Nada foi alterado: ${fraseDoBanco(error)}.`, nada_alterado: true };
      const r = (data ?? {}) as Simulacao;
      if (r.gravado !== true) {
        const perguntas = Array.isArray(r.precisa_responder) && r.precisa_responder.length ? perguntasParaODono(r, p) : null;
        return {
          error: perguntas
            ? `Nada foi alterado: o documento mudou depois do pedido e agora há o que responder (${umaLinha(perguntas.message)}). Peça de novo.`
            : "Nada foi alterado: o banco não gravou. Peça de novo que eu simulo outra vez.",
          nada_alterado: true,
        };
      }
      const doc = texto(r.documento) || "documento";
      // o número do serviço, se o gravado não trouxer: o do retrato (o mesmo que o cartão mostrou)
      const numerosDoRetrato = (retrato?.numeros && typeof retrato.numeros === "object" ? retrato.numeros : {}) as Record<string, unknown>;
      // deno-lint-ignore no-explicit-any
      const itens = (Array.isArray(r.itens) ? r.itens : []).map((i: any) =>
        linhaDoItem(i?.tipo === "servico" && !i.numero && Number(numerosDoRetrato[i?.id]) > 0 ? { ...i, numero: Number(numerosDoRetrato[i.id]) } : i)
      );
      const contas = linhasDasContas(r).map((l) => l.replace(/^- /, ""));
      const todosOsAvisos = avisosDoBanco(r);
      const avisos = todosOsAvisos.map((a) => a.texto);
      const perdas = todosOsAvisos.filter((a) => a.perda_real).map((a) => a.texto);
      const outros = todosOsAvisos.filter((a) => !a.perda_real).map((a) => a.texto);
      const partes = [
        p.reativar ? `Reativei no ${doc}: ${itens.join("; ")}.` : `Cancelei e risquei no ${doc}: ${itens.join("; ")}.`,
        `Total ${reais(num(r.total_antes))} → ${reais(num(r.total_depois))}.`,
        contas.length ? `Contas a receber: ${contas.join("; ")}.` : "",
        r.pede_nova_assinatura === true ? "O cliente terá de assinar de novo." : "",
        perdas.length ? `Atenção: ${perdas.join("; ")}.` : "",
        outros.length ? `Também: ${outros.join("; ")}.` : "",
        p.reativar ? "" : "Fica riscado no PDF e no link do cliente; dá para reativar.",
      ].filter(Boolean);
      const message = partes.join(" ");
      return {
        ok: true,
        // o que o dono lê depois do "sim" (textoDoSim: WhatsApp, painel e conector), como no restaurar_documento
        aviso: message,
        ...(p.reativar ? { reativado: true } : { cancelado: true }),
        documento: doc,
        itens: r.itens ?? [],
        total_antes: r.total_antes ?? null,
        total_depois: r.total_depois ?? null,
        recebiveis: r.recebiveis ?? [],
        avisos,
        versao_nova: r.versao_nova ?? null,
        message,
        instruction: p.reativar
          ? "Repasse ao dono: \"Reativei…\" com o total novo, as contas e os avisos."
          : "Repasse ao dono começando por \"Cancelei e risquei…\", com o total novo, as contas e os avisos. Nunca diga " +
            "\"removi\" nem \"apaguei\": o item continua no documento, riscado, e dá para reativar.",
      };
    },
  },
];

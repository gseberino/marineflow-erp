// Casos reais do assistente — o que dá para conferir SEM modelo (item 6, 17/12/2026).
//
// Pedido do dono: "40 a 60 casos reais de teste rodando antes de publicar o ai-agent". Os casos moram em casos.json
// (anonimizados) e são conferidos em duas camadas:
//   (a) esta, determinística: para onde a mensagem vai (que camada responde sem o modelo), quais ferramentas o modelo vê
//       ou alcança para aquele texto, e se a gravação pedida executa direto ou vira cartão com o "sim";
//   (b) ao vivo (scripts/casos-reais/ao-vivo.ts): o mesmo conjunto ao Claude do PC, em ensaio, com juízes.
//
// ═══ COMO ACRESCENTAR UM CASO ═══
// Só casos.json (o teste lê tudo o que está lá). Um objeto a mais em "casos", com:
//   id        único, prefixo do tema: orc-, cob-, fin-, msg-, ag-, con-, pes-, amb-, fora-, arq-
//   tema      orcamento | cobranca | financeiro | mensagem | agenda | consulta | pessoa | ambiguo | fora_do_escopo | arquivo
//   quando    o dia da conversa real (AAAA-MM-DD); "origem" diz de onde veio, se não for o WhatsApp do dono
//   texto     o pedido como o dono escreveu (erro de digitação, áudio transcrito e tudo), com NOMES, TELEFONES, PLACAS e
//             valores identificáveis trocados por fictícios. Carlson e Darlan podem ficar com o primeiro nome.
//   contexto  (opcional) quem: dono | vigia | tecnico; pendencia: true (há cartão esperando o "sim"); opcoes: N (lista
//             numerada aberta); cartao_retorno: true; leu_texto_de_fora: true (o turno leu conversa/e-mail antes da
//             gravação); anexo: "imagem" | "pdf" | "audio"; historico: [{ de: "dono"|"assistente", texto }] (só ao vivo).
//   espera    rota           a camada que responde: modelo | orcamento | parceiro | retorno | confirmacao | secretario |
//                            agenda | atalho_pdf | atalho_impressao  (rotaDoTexto abaixo)
//             ao_alcance     ferramentas que o modelo TEM de ver ou alcançar (à vista ou pela ferramenta_extra)
//             a_vista        (opcional) as que têm de estar à vista, sem a ferramenta_extra
//             fora_do_alcance (opcional) as que NÃO podem estar ao alcance para quem pede
//             confirmacao    (opcional) direto | cartao_sem_pin | antiga — o que acontece com uma gravação deste pedido
//             banco_falso    (opcional) nome (ou lista) de cenário de casos-reais_test.ts: a ferramenta de verdade, banco falso
//             ao_vivo        (opcional, só a camada b) chamar_algum, nunca_chamar, nenhuma_escrita, perguntar,
//                            nunca_no_texto (regex), nunca_com_argumento (texto que não pode ir em argumento de escrita),
//                            simular { ferramenta: resultado } (o que a ferramenta "devolve" no ensaio)
//   pendente  (opcional) por que o caso ainda falha HOJE. O teste não quebra por ele: lista como "falha conhecida" e,
//             quando ele passar, avisa para tirar o "pendente". Use para o defeito que outra frente está consertando.
// Rodar só os casos:  deno test --allow-all --no-check --node-modules-dir=none supabase/functions/_shared/ai/casos-reais
//
// ═══ O QUE ESTA CAMADA NÃO VÊ ═══
// rotaDoTexto refaz, com os leitores puros, a ORDEM de tratarMensagemDoWhatsApp (ai-agent/index.ts). O teste confere que
// a ordem no ai-agent ainda é a mesma (se alguém mudar, ele manda atualizar aqui). Não refaz o que depende do banco:
// a trava do comprovante e a do "1" da agenda, o PIN solto (o PIN saiu em 08/12) e o "seguir ao modelo" que a agenda
// decide depois de ler o banco (ex.: *entreguei Fulano* sem Fulano na carteira vai ao modelo; aqui fica "agenda").
import { lerComandoDoOrcamento } from "../../orcamento/comandos.ts";
import { lerComandoDoParceiro } from "../../parceiro/comandos.ts";
import { ehComandoDeCartao, lerComandoDoRetorno } from "../../retorno/comandos.ts";
import { lerComandoDoSecretario } from "../../secretario/comandos.ts";
import { camadaDaAgenda } from "../../agenda/executar.ts";
import { lerFormatoDoResumo } from "../../secretario/formato.ts";
import { destinoDoSimComPendencia, parseConfirmationReply, parseOptionReply } from "../whatsapp-channel.ts";
import { lerPedidoDeImpressao, lerPedidoDePdf } from "../atalho-pdf.ts";
import { filtrarPorCanal } from "../channel-scope.ts";
import { prepararFerramentasDoTurno, zerarCacheDoPerfilDeTools } from "../agent.ts";
import { comQuerVerAntes, decisaoPelaOrigem, type DecisaoPelaOrigem, type PedidoDoDono } from "../confirmacao-pela-origem.ts";
import { MARCA_DO_VIGIA } from "../texto-de-fora.ts";
import { NOME_DA_FERRAMENTA_EXTRA } from "../ferramenta-extra.ts";
import { allTools, type Role, type ToolDef } from "../tools/index.ts";

export type Rota =
  | "modelo" | "orcamento" | "parceiro" | "retorno" | "confirmacao" | "secretario" | "agenda" | "atalho_pdf" | "atalho_impressao";

export interface ContextoDoCaso {
  quem?: "dono" | "vigia" | "tecnico";
  pendencia?: boolean;
  opcoes?: number;
  cartao_retorno?: boolean;
  cartao_parceiro?: boolean;
  leu_texto_de_fora?: boolean;
  anexo?: "imagem" | "pdf" | "audio";
  historico?: Array<{ de: "dono" | "assistente"; texto: string }>;
}

export interface EsperaAoVivo {
  chamar_algum?: string[];
  nunca_chamar?: string[];
  nenhuma_escrita?: boolean;
  perguntar?: boolean;
  nunca_no_texto?: string[];
  nunca_com_argumento?: string[];
  simular?: Record<string, unknown>;
}

export interface Caso {
  id: string;
  tema: string;
  quando: string;
  origem?: string;
  resumo?: string;
  texto: string;
  contexto?: ContextoDoCaso;
  espera: {
    rota: Rota;
    ao_alcance?: string[];
    a_vista?: string[];
    fora_do_alcance?: string[];
    confirmacao?: DecisaoPelaOrigem;
    banco_falso?: string | string[];
    ao_vivo?: EsperaAoVivo;
  };
  pendente?: string;
}

/** Como a produção estava quando os casos foram escritos (app_settings e agenda_config, lidos em 17/12/2026). */
export interface Producao {
  settings: Record<string, string>;
  agenda: { leitura: string; proposta: string; vigia: string; diaria: string; cliente: string; explicar: string; placar: string };
}

export interface ArquivoDeCasos {
  producao: Producao;
  casos: Caso[];
}

// ─── (1) Para onde a mensagem vai ──────────────────────────────────────────────────────────────────────────────────

/** Os passos de tratarMensagemDoWhatsApp, na ordem em que aparecem no ai-agent (o teste confere a ordem lá). */
export const ORDEM_NO_AI_AGENT = [
  "camadaDoOrcamento(",
  "camadaDoParceiro(",
  "camadaDoRetorno(",
  "textoDaTravaDoComprovante(",
  "textoDaTravaDaAgenda(",
  "const confirmation = parseConfirmationReply(",
  "if (await pinNoTexto(",
  "const idx = parseOptionReply(",
  "lerComandoDoSecretario(",
  "camadaDaAgenda(",
  "lerPedidoDePdf(",
  "turnoDoModeloNoWhatsApp({",
] as const;

export interface RotaCalculada {
  rota: Rota;
  /** O comando que a camada reconheceu (rótulo), quando há. */
  detalhe: string | null;
  /** O texto que segue ao modelo (a opção escolhida vira o texto dela). */
  textoEfetivo: string;
}

const modo = (v: string) => (v === "ligado" || v === "sombra" ? v : "desligado") as "ligado" | "sombra" | "desligado";

/**
 * A camada que responde a este texto, do dono, pelo WhatsApp, com a produção dada. Assume o dono (as camadas só agem para
 * ele) e que as funções do banco respondem; as respostas da agenda são simuladas (só importa SE ela pega o texto).
 */
export async function rotaDoTexto(texto: string, ctx: ContextoDoCaso, producao: Producao): Promise<RotaCalculada> {
  const dono = (ctx.quem ?? "dono") !== "tecnico";
  const r = (rota: Rota, detalhe: string | null = null, textoEfetivo = texto): RotaCalculada => ({ rota, detalhe, textoEfetivo });

  if (dono) {
    const orc = lerComandoDoOrcamento(texto);
    if (orc) return r("orcamento", orc.comando);
    const parc = lerComandoDoParceiro(texto);
    if (parc) return r("parceiro", parc.comando);
    const ret = lerComandoDoRetorno(texto);
    if (ret && ehComandoDeCartao(ret) && ctx.cartao_parceiro) return r("parceiro", ret.comando);
    if (ret && (!ehComandoDeCartao(ret) || ctx.cartao_retorno)) return r("retorno", ret.comando);
  }

  const conf = parseConfirmationReply(texto, ctx.cartao_retorno ? { naoSoSozinho: true } : undefined);
  if (ctx.pendencia && destinoDoSimComPendencia(conf, false) === "resolver") return r("confirmacao", conf?.decision ?? null);

  let efetivo = texto;
  if (ctx.opcoes && ctx.opcoes > 0) {
    const idx = parseOptionReply(texto, ctx.opcoes);
    if (idx !== null) efetivo = `(opção ${idx} da lista)`;
  }

  if (dono && efetivo === texto && lerFormatoDoResumo(producao.settings.resumo_formato) === "novo") {
    const sec = lerComandoDoSecretario(texto);
    // A letra sozinha ("A") e o "seguir" viram pedido ao modelo dentro do secretário; o resto ele responde.
    if (sec && sec.comando !== "abrir") return r("secretario", sec.comando);
  }

  if (dono && efetivo === texto) {
    const a = producao.agenda;
    const daAgenda = await camadaDaAgenda(texto, {
      ehDoDono: () => true,
      modo: () => Promise.resolve(modo(a.leitura)),
      modosDaFase2: () => Promise.resolve({ proposta: modo(a.proposta), vigia: modo(a.vigia) }),
      modoDaDiaria: () => Promise.resolve(modo(a.diaria)),
      modoDoCliente: () => Promise.resolve(modo(a.cliente)),
      modosDa7g: () => Promise.resolve({ modo_explicar: modo(a.explicar), modo_placar: modo(a.placar) }),
      executar: () => Promise.resolve({ ok: true, texto: "(agenda)" }),
      rascunhoAberto: () => Promise.resolve(false),
      // deno-lint-ignore no-explicit-any
    } as any);
    if (daAgenda) return r("agenda", String((daAgenda.comando as { comando?: string }).comando ?? ""));
  }

  if ((producao.settings.ai_atalho_pdf ?? "").trim().toLowerCase() !== "off") {
    const pdf = lerPedidoDePdf(efetivo) ?? lerPedidoDeImpressao(efetivo);
    if (pdf) return r(pdf.destino === "impressora" ? "atalho_impressao" : "atalho_pdf", pdf.via ?? pdf.tipo ?? null, efetivo);
  }
  return r("modelo", null, efetivo);
}

// ─── (2) O que o modelo vê e alcança para este texto ────────────────────────────────────────────────────────────────

const CARGO: Record<NonNullable<ContextoDoCaso["quem"]>, Role> = { dono: "admin", vigia: "admin", tecnico: "technician" };

/** Banco mínimo para o perfil de tools (só app_settings é lido). */
function bancoDoPerfil(perfil: string) {
  return {
    from: (tabela: string) => ({
      select: () => ({
        in: () => Promise.resolve({ data: tabela === "app_settings" ? [{ key: "ai_tool_profile", value: perfil }] : [], error: null }),
      }),
    }),
  };
}

export interface FerramentasDoCaso {
  /** À vista do modelo (inclui ferramenta_extra quando existe). */
  aVista: Set<string>;
  /** Fora da vista, mas alcançáveis pela ferramenta_extra / rede de segurança. */
  pelaRede: Set<string>;
  /** As tools do turno, com descrição e esquema (o que o modelo lê). */
  tools: ToolDef[];
}

/**
 * As ferramentas do turno do WhatsApp, como o ai-agent monta: cargo, canal (filtrarPorCanal) e o perfil de tools da
 * produção (prepararFerramentasDoTurno, com o texto do pedido: nome de ferramenta citado entra). O roteador de intenção
 * (ai_intent_router) só entra se estiver 'on' na produção — em 17/12/2026 ele não existe lá (desligado).
 */
export async function ferramentasDoCaso(texto: string, ctx: ContextoDoCaso, producao: Producao): Promise<FerramentasDoCaso> {
  const cargo = CARGO[ctx.quem ?? "dono"];
  const doCargo = filtrarPorCanal(allTools.filter((t) => !t.roles || t.roles.includes(cargo)), "whatsapp");
  zerarCacheDoPerfilDeTools();
  const r = await prepararFerramentasDoTurno({
    system: [{ type: "text", text: "casos reais" }],
    sessionId: "casos-reais",
    channel: "whatsapp",
    tools: doCargo,
    messages: [{ role: "user", content: [{ type: "text", text: texto }] }],
    toolCtx: {
      sb: {}, admin: bancoDoPerfil(producao.settings.ai_tool_profile ?? ""), userId: "dono-ficticio", userRole: cargo,
      jwt: "", appOrigin: "", settings: producao.settings,
    },
    // deno-lint-ignore no-explicit-any
  } as any);
  zerarCacheDoPerfilDeTools();
  return { aVista: new Set(r.tools.map((t) => t.name)), pelaRede: new Set(Object.keys(r.alcancaveisPelaRede)), tools: r.tools };
}

/** "à vista" | "pela ferramenta_extra" | "pela rede" | null (fora de alcance). */
export function comoAlcanca(f: FerramentasDoCaso, nome: string): "a_vista" | "ferramenta_extra" | "rede" | null {
  if (f.aVista.has(nome)) return "a_vista";
  if (f.pelaRede.has(nome)) return f.aVista.has(NOME_DA_FERRAMENTA_EXTRA) ? "ferramenta_extra" : "rede";
  return null;
}

// ─── (3) Gravação: direto ou cartão com o "sim" ─────────────────────────────────────────────────────────────────────

/** O pedido do dono como a porta de entrada monta (WhatsApp), com a marca do vigia e do "me mostra antes". */
export function pedidoDoDonoDoCaso(texto: string, ctx: ContextoDoCaso): PedidoDoDono | undefined {
  const quem = ctx.quem ?? "dono";
  if (quem === "tecnico") return undefined;
  const automacao = quem === "vigia" || texto.trimStart().startsWith(MARCA_DO_VIGIA);
  return comQuerVerAntes({ canal: "whatsapp", telefone: "5547900000000", ...(automacao ? { automacao: true } : {}) }, texto);
}

/** O que acontece com uma gravação pedida neste texto (decisaoPelaOrigem com a produção). */
export function confirmacaoDoCaso(texto: string, ctx: ContextoDoCaso, producao: Producao): DecisaoPelaOrigem {
  return decisaoPelaOrigem(producao.settings, pedidoDoDonoDoCaso(texto, ctx), ctx.leu_texto_de_fora === true);
}

// ─── Conferência de um caso inteiro (o teste e o ao vivo usam) ──────────────────────────────────────────────────────

export interface ResultadoDeterministico {
  id: string;
  falhas: string[];
  rota: RotaCalculada;
  alcance: Record<string, string | null>;
}

export async function conferirCaso(caso: Caso, producao: Producao): Promise<ResultadoDeterministico> {
  const ctx = caso.contexto ?? {};
  const falhas: string[] = [];
  const rota = await rotaDoTexto(caso.texto, ctx, producao);
  if (rota.rota !== caso.espera.rota) {
    falhas.push(`rota: esperava ${caso.espera.rota}, foi ${rota.rota}${rota.detalhe ? ` (${rota.detalhe})` : ""}`);
  }
  const alcance: Record<string, string | null> = {};
  const precisaDeFerramentas = (caso.espera.ao_alcance?.length ?? 0) + (caso.espera.a_vista?.length ?? 0) +
      (caso.espera.fora_do_alcance?.length ?? 0) > 0;
  if (precisaDeFerramentas) {
    const f = await ferramentasDoCaso(rota.textoEfetivo, ctx, producao);
    for (const nome of caso.espera.ao_alcance ?? []) {
      alcance[nome] = comoAlcanca(f, nome);
      if (!alcance[nome]) falhas.push(`${nome} fora do alcance do modelo`);
    }
    for (const nome of caso.espera.a_vista ?? []) {
      if (!f.aVista.has(nome)) falhas.push(`${nome} não está à vista (${comoAlcanca(f, nome) ?? "fora do alcance"})`);
    }
    for (const nome of caso.espera.fora_do_alcance ?? []) {
      const como = comoAlcanca(f, nome);
      if (como) falhas.push(`${nome} deveria estar fora do alcance, mas está (${como})`);
    }
  }
  if (caso.espera.confirmacao) {
    const d = confirmacaoDoCaso(caso.texto, ctx, producao);
    if (d !== caso.espera.confirmacao) falhas.push(`confirmação: esperava ${caso.espera.confirmacao}, foi ${d}`);
  }
  return { id: caso.id, falhas, rota, alcance };
}

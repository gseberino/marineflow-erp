// Pedido de ajuda do equipamento (04/12/2026): o fluxo de um POST do Pi, com o banco, o Storage, o WhatsApp e o portão
// recebidos de fora (index.ts liga os de verdade; tratar_test.ts, os de mentira). As regras puras moram em logica.ts.
//
// Ordem: método → token (401 antes de ler o corpo) → tamanho → formulário (400/413) → pedido já registrado?
//   enviado → 200 sem mandar de novo · tentativa em curso → 503 · falhou/parado → tenta de novo (sem contar no limite)
//   novo → limite (429) → grava 'recebido' → guarda a tela → manda.
// Mandar: o dono (donoDoWhatsApp) → o portão (voz ligada: pergunta ANTES, destino 'deixar'; manda sempre) → o texto
// (falhou = 'falhou' e 502) → a tela (sendImage com URL assinada; sem sendImage ou falhando, o link) → 'enviado' → 200.
// Voz em sombra: registra DEPOIS de mandar. Leitura do portão com erro = desligado = manda como sempre.
//
// Limite: a contagem não trava — dois pedidos NOVOS do mesmo equipamento no mesmo instante podem passar os dois. O Pi
// manda um pedido por vez; o limite é contra repetição descontrolada, não contra corrida.

import type { Fala, PortaoDaRodada } from "../_shared/uma-voz/registrar.ts";
import type { AvisoDaFonte } from "../_shared/uma-voz/portao.ts";
import type { Dono } from "../_shared/whatsapp/dono.ts";
import type { SendResult, WhatsAppProvider } from "../_shared/whatsapp/types.ts";
import {
  avisoDoPedidoDeAjuda, cabecalho, caminhoDaFoto, comPrazo, decidirLimite, decidirRepeticao, erroParaGravar, type FotoNaMensagem,
  hashDoToken, legendaDaFoto, LIMITE_DO_CORPO, montarMensagem, type PedidoValido, resposta, respostaDoLimite, tokenDoCabecalho,
  validarFormulario,
} from "./logica.ts";

export interface Equipamento {
  id: string;
  nome: string;
  cliente: string | null;
}

export interface PedidoGravado {
  id: string;
  status: string;
  recebido_em: string;
  foto_path: string | null;
  tentativas: number;
  ultima_tentativa_em: string | null;
}

export interface NovoPedido {
  equipamento_id: string;
  pedido_id: string;
  cliente_informado: string | null;
  equipamento_informado: string | null;
  texto: string;
  recebido_em: string;
  ultima_tentativa_em: string;
}

/** O banco e o Storage. Leitura com erro LANÇA (quem chama responde 5xx: o Pi repete). */
export interface Repositorio {
  /** O equipamento ATIVO com este hash, ou null. */
  equipamentoPorHash(hash: string): Promise<Equipamento | null>;
  pedidoExistente(equipamentoId: string, pedidoId: string): Promise<PedidoGravado | null>;
  /** Os pedidos aceitos do equipamento desde `desde`: quantos e o mais recente. */
  aceitosDesde(equipamentoId: string, desde: Date): Promise<{ total: number; ultimo: Date | null }>;
  /** null = a mesma (equipamento, pedido_id) entrou ao mesmo tempo (unique). */
  inserirPedido(p: NovoPedido): Promise<PedidoGravado | null>;
  /**
   * Reserva a nova tentativa (trava otimista): só passa se `tentativas` ainda é `tentativasLidas` e o status não é
   * 'enviado'. false = outra repetição pegou antes.
   */
  reservarTentativa(id: string, tentativasLidas: number, agora: Date): Promise<boolean>;
  gravarFoto(id: string, caminho: string): Promise<void>;
  marcarEnviado(id: string, agora: Date, nota: string | null): Promise<void>;
  marcarFalhou(id: string, erro: string): Promise<void>;
  /** Sobe a tela no bucket privado (substitui). false = não subiu. */
  subirFoto(caminho: string, bytes: Uint8Array): Promise<boolean>;
  /** URL assinada da tela, ou null. Nunca vai a log. */
  urlAssinada(caminho: string, segundos: number): Promise<string | null>;
}

/** O WhatsApp do dono e o portão da voz única. */
export interface Aviso {
  /** O dono (donoDoWhatsApp): null = nenhum admin habilitado; erro de leitura lança. */
  dono(): Promise<Dono | null>;
  /** As chaves do portão (lerPortao): nunca lança; erro = desligado. */
  portao(): Promise<PortaoDaRodada>;
  /** perguntarAoPortao: nunca lança; erro = manda como sempre. */
  perguntar(phone: string, aviso: AvisoDaFonte, agora: Date): Promise<Fala>;
  /** registrarNoPortao em 'sombra', depois de mandar: nunca lança. */
  registrarSombra(phone: string, aviso: AvisoDaFonte, agora: Date): Promise<void>;
  /** createWhatsAppProvider: lança se faltar configuração. */
  provider(): WhatsAppProvider;
}

export interface Dependencias {
  repo: Repositorio;
  aviso: Aviso;
  agora?: () => Date;
  log?: (nivel: "warn" | "error", msg: string) => void;
  /** Prazos de envio (ms); os testes encurtam. */
  prazos?: { texto: number; foto: number; link: number };
}

const PRAZOS_PADRAO = { texto: 20_000, foto: 15_000, link: 10_000 };
const URL_DA_IMAGEM_S = 10 * 60;           // a Evolution baixa na hora
const URL_DO_LINK_S = 7 * 24 * 3600;       // o dono abre quando puder
const TEMPO_ESGOTADO: SendResult = { ok: false, error: "tempo esgotado no envio (pode ter saído)", retryable: true, incerto: true };

/** Corre a promessa com prazo, transformando o atraso e a exceção em falha. */
async function enviarComPrazo(p: () => Promise<SendResult>, ms: number): Promise<SendResult> {
  try {
    return (await comPrazo(p(), ms)) ?? TEMPO_ESGOTADO;
  } catch (e) {
    return { ok: false, error: erroParaGravar(e), retryable: true };
  }
}

export async function tratarPedido(req: Request, deps: Dependencias): Promise<Response> {
  const agora = (deps.agora ?? (() => new Date()))();
  const log = deps.log ?? ((nivel, msg) => (nivel === "error" ? console.error(msg) : console.warn(msg)));
  const { repo } = deps;

  if (req.method !== "POST") return resposta(405, { ok: false, erro: "use POST" }, { Allow: "POST" });

  // 1. O token, antes de ler o corpo.
  const token = tokenDoCabecalho(req.headers.get("authorization"));
  if (!token) return resposta(401, { ok: false, erro: "não autorizado" });
  let equipamento: Equipamento | null;
  try {
    equipamento = await repo.equipamentoPorHash(await hashDoToken(token));
  } catch (e) {
    log("error", `[pedido-de-ajuda] leitura do equipamento falhou: ${erroParaGravar(e)}`);
    return resposta(503, { ok: false, erro: "indisponível, tente mais tarde" });
  }
  if (!equipamento) return resposta(401, { ok: false, erro: "não autorizado" });

  // 2. O formulário.
  const tamanho = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(tamanho) && tamanho > LIMITE_DO_CORPO) {
    return resposta(413, { ok: false, erro: "corpo grande demais (foto acima de 5 MB)" });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return resposta(400, { ok: false, erro: "esperado multipart/form-data" });
  }
  const v = await validarFormulario(form);
  if (!v.ok) return resposta(v.status, { ok: false, erro: v.erro });
  const pedido = v.pedido;

  // 3. Já registrado? Senão, o limite e o registro.
  let gravado: PedidoGravado | null;
  try {
    gravado = await repo.pedidoExistente(equipamento.id, pedido.pedidoId);
    if (gravado) {
      const rep = decidirRepeticao({
        status: gravado.status,
        ultimaTentativaEm: gravado.ultima_tentativa_em ? new Date(gravado.ultima_tentativa_em) : null,
        agora,
      });
      if (rep === "ja_enviado") return resposta(200, { ok: true, id: gravado.id, repetido: true });
      if (rep === "em_curso" || !(await repo.reservarTentativa(gravado.id, gravado.tentativas, agora))) {
        return resposta(503, { ok: false, erro: "este pedido já está sendo enviado" }, { "Retry-After": "60" });
      }
    } else {
      const aceitos = await repo.aceitosDesde(equipamento.id, new Date(agora.getTime() - 24 * 3600_000));
      const limite = decidirLimite({ ultimoAceitoEm: aceitos.ultimo, aceitosEm24h: aceitos.total, agora });
      if (!limite.ok) return respostaDoLimite(limite);
      gravado = await repo.inserirPedido({
        equipamento_id: equipamento.id,
        pedido_id: pedido.pedidoId,
        cliente_informado: pedido.cliente || null,
        equipamento_informado: pedido.equipamento || null,
        texto: pedido.texto,
        recebido_em: agora.toISOString(),
        ultima_tentativa_em: agora.toISOString(),
      });
      if (!gravado) return resposta(503, { ok: false, erro: "este pedido já está sendo enviado" }, { "Retry-After": "60" });
    }
  } catch (e) {
    log("error", `[pedido-de-ajuda] banco: ${erroParaGravar(e)}`);
    return resposta(503, { ok: false, erro: "indisponível, tente mais tarde" });
  }

  return await mandarAoDono(deps, log, agora, equipamento, pedido, gravado);
}

async function marcarFalhou(repo: Repositorio, log: NonNullable<Dependencias["log"]>, id: string, erro: string): Promise<void> {
  try {
    await repo.marcarFalhou(id, erro);
  } catch (e) {
    log("error", `[pedido-de-ajuda] não gravou a falha do pedido ${id}: ${erroParaGravar(e)}`);
  }
}

async function mandarAoDono(
  deps: Dependencias,
  log: NonNullable<Dependencias["log"]>,
  agora: Date,
  equipamento: Equipamento,
  pedido: PedidoValido,
  gravado: PedidoGravado,
): Promise<Response> {
  const { repo, aviso } = deps;
  const prazos = deps.prazos ?? PRAZOS_PADRAO;

  // A tela: a já guardada (repetição) ou a que veio agora. Falhar aqui não segura o pedido de ajuda.
  let fotoPath = gravado.foto_path;
  let fotoIgnorada = pedido.fotoIgnorada;
  if (!fotoPath && pedido.foto) {
    const caminho = caminhoDaFoto(equipamento.id, pedido.pedidoId);
    try {
      if (await repo.subirFoto(caminho, pedido.foto.bytes)) {
        await repo.gravarFoto(gravado.id, caminho);
        fotoPath = caminho;
      } else {
        fotoIgnorada = "não foi guardada";
      }
    } catch (e) {
      log("warn", `[pedido-de-ajuda] tela não guardada: ${erroParaGravar(e)}`);
      fotoIgnorada = "não foi guardada";
    }
  }
  const foto: FotoNaMensagem = fotoPath ? "segue" : fotoIgnorada ? "ignorada" : "nenhuma";

  // O dono e o provedor.
  let dono: Dono | null;
  let provider: WhatsAppProvider;
  try {
    dono = await aviso.dono();
    if (!dono) {
      await marcarFalhou(repo, log, gravado.id, "nenhum admin com o assistente no WhatsApp e telefone cadastrado");
      return resposta(503, { ok: false, erro: "sem destinatário configurado, tente mais tarde" });
    }
    provider = aviso.provider();
  } catch (e) {
    const erro = erroParaGravar(e);
    await marcarFalhou(repo, log, gravado.id, erro);
    log("error", `[pedido-de-ajuda] dono/provedor: ${erro}`);
    return resposta(503, { ok: false, erro: "indisponível, tente mais tarde" });
  }

  const texto = montarMensagem({
    nome: equipamento.nome,
    cliente: equipamento.cliente,
    pedidoId: pedido.pedidoId,
    recebidoEm: new Date(gravado.recebido_em),
    clienteInformado: pedido.cliente,
    equipamentoInformado: pedido.equipamento,
    texto: pedido.texto,
    textoCortado: pedido.textoCortado,
    foto,
    fotoIgnorada,
  });
  const avisoDoPortao = avisoDoPedidoDeAjuda({
    equipamentoId: equipamento.id,
    pedidoId: pedido.pedidoId,
    texto: `${cabecalho(equipamento.nome, equipamento.cliente)}\n${texto.split("\n")[1] ?? ""}`,
  });

  // O portão: com a voz ligada, o dono só ouve por ele — pergunta ANTES. O pedido de ajuda vai como 'deixar' (manda
  // sempre) e é mandado mesmo que o portão diga outra coisa: um pedido de ajuda nunca é calado.
  const portao = await aviso.portao();
  if (portao.modo === "ligado") {
    const fala = await aviso.perguntar(dono.phone, avisoDoPortao, agora);
    if (!fala.manda) log("warn", `[pedido-de-ajuda] o portão respondeu ${fala.decisao}; o pedido de ajuda sai mesmo assim`);
  }

  const r = await enviarComPrazo(() => provider.sendText(dono!.phone, texto), prazos.texto);
  if (!r.ok) {
    const erro = erroParaGravar(r.error);
    await marcarFalhou(repo, log, gravado.id, erro);
    log("warn", `[pedido-de-ajuda] o WhatsApp não entregou o pedido ${gravado.id}: ${erro}`);
    return resposta(502, { ok: false, erro: "o WhatsApp não entregou, tente mais tarde" });
  }

  // A tela, depois do texto. O texto já saiu: daqui em diante nada vira 5xx (a repetição mandaria o texto de novo).
  const notas: string[] = [];
  if (fotoPath) {
    const legenda = legendaDaFoto(equipamento.nome, pedido.pedidoId);
    let foi = false;
    if (typeof provider.sendImage === "function") {
      const url = await repo.urlAssinada(fotoPath, URL_DA_IMAGEM_S).catch(() => null);
      if (url) {
        const ri = await enviarComPrazo(() => provider.sendImage!(dono!.phone, url, legenda), prazos.foto);
        foi = ri.ok;
        if (!ri.ok) notas.push(`imagem: ${erroParaGravar(ri.error)}`);
      }
    }
    if (!foi) {
      const link = await repo.urlAssinada(fotoPath, URL_DO_LINK_S).catch(() => null);
      if (link) {
        const rl = await enviarComPrazo(() => provider.sendText(dono!.phone, `${legenda} (link válido por 7 dias):\n${link}`), prazos.link);
        foi = rl.ok;
        if (!rl.ok) notas.push(`link da tela: ${erroParaGravar(rl.error)}`);
      } else {
        notas.push("link da tela não gerado");
      }
    }
    if (!foi) notas.unshift("o texto saiu, a tela não");
  }

  try {
    await repo.marcarEnviado(gravado.id, agora, notas.length ? notas.join("; ").slice(0, 500) : null);
  } catch (e) {
    log("error", `[pedido-de-ajuda] o pedido ${gravado.id} saiu mas não foi marcado como enviado: ${erroParaGravar(e)}`);
  }
  if (portao.modo === "sombra") await aviso.registrarSombra(dono.phone, avisoDoPortao, agora);

  return resposta(200, { ok: true, id: gravado.id, ...(notas.length ? { foto: "não foi" } : {}) });
}

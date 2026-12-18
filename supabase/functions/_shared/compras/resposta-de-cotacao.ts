// "O fornecedor respondeu" (04/12/2026). Até aqui a resposta do fornecedor ficava parada na conversa: o assistente só lia
// quando o dono lembrava de pedir ("lê a resposta do X"), e as 5 cotações da história nunca tiveram resposta registrada.
// Agora, quando chega mensagem de um número a quem uma cotação ABERTA foi enviada, o dono recebe UM aviso por fornecedor
// por dia dizendo quem respondeu e a frase para o assistente ler e lançar os preços.
//
// Quem é fornecedor: o número EXATO para onde a cotação saiu (quote_request_sends.phone_normalized), não o cadastro —
// o cadastro tem telefone sem o 55 e com máscara, e o envio já gravou o número normalizado. Em modo de teste o envio
// grava o número de teste, então a resposta do número de teste também avisa (é assim que se testa o ciclo inteiro).
//
// O aviso passa pelo portão da voz única (fonte 'resposta_cotacao', destino acorde). Fora do portão, vai pela fila com
// chave de um por fornecedor por dia: fornecedor que manda texto, foto e áudio em sequência gera um aviso só.
import { type AvisoDaFonte, CHAVE_FREIO, CHAVE_REGRAS, CHAVE_VOZ_UNICA, CHAVES_DOS_CONSUMIDORES } from "../uma-voz/portao.ts";
import {
  enfileirarAcorde, falaPeloPortao, lerDonoDaVoz, perguntarAoPortao, portaoDasConfiguracoes, registrarParaTodos,
} from "../uma-voz/registrar.ts";
import { emBrasilia } from "../uma-voz/janela.ts";
import { destinatariosDoAviso } from "../whatsapp/lead-do-site.ts";
import { nomeDoFornecedor } from "./melhor-compra.ts";
import {
  CHAVE_COTACAO_SOZINHA, chaveDoRecebido, CONVERSA_HUMANA_MS, cotacaoSozinhaLigada, TEXTO_DO_RECEBIDO,
} from "./cotacao-sozinha.ts";

/** Cotação enviada há mais que isso não acorda o dono (a conversa seguiu para outro assunto). */
export const DIAS_QUE_A_COTACAO_ESPERA = 30;

export interface CotacaoQueEspera {
  quote_request_id: string;
  codigo: string;
  supplier_id: string;
  fornecedor: string;
}

/** As cotações ABERTAS enviadas a este número nos últimos 30 dias. Nunca lança: erro = [] (nada avisa). */
export async function cotacoesQueEsperamEste(
  // deno-lint-ignore no-explicit-any
  admin: any,
  phone: string,
  agora: Date = new Date(),
): Promise<CotacaoQueEspera[]> {
  try {
    if (!phone) return [];
    const desde = new Date(agora.getTime() - DIAS_QUE_A_COTACAO_ESPERA * 86_400_000).toISOString();
    const { data: envios, error } = await admin
      .from("quote_request_sends").select("quote_request_id, supplier_id, created_at")
      .eq("phone_normalized", phone).gte("created_at", desde).limit(50);
    if (error || !envios?.length) return [];
    const idsCot = [...new Set((envios as Array<{ quote_request_id: string }>).map((e) => e.quote_request_id))];
    const { data: cots, error: e2 } = await admin.from("quote_requests").select("id, code, status").in("id", idsCot);
    if (e2) return [];
    const aberta = new Map(((cots ?? []) as Array<{ id: string; code: string; status: string }>)
      .filter((c) => c.status === "open").map((c) => [c.id, c.code]));
    if (!aberta.size) return [];
    const idsSup = [...new Set((envios as Array<{ supplier_id: string }>).map((e) => e.supplier_id))];
    const { data: sups } = await admin.from("suppliers").select("id, name, trade_name").in("id", idsSup);
    // deno-lint-ignore no-explicit-any
    const sup = new Map(((sups ?? []) as any[]).map((s) => [s.id, s]));
    const vistos = new Set<string>();
    const out: CotacaoQueEspera[] = [];
    for (const e of envios as Array<{ quote_request_id: string; supplier_id: string }>) {
      const codigo = aberta.get(e.quote_request_id);
      const k = `${e.quote_request_id}:${e.supplier_id}`;
      if (!codigo || vistos.has(k)) continue;
      vistos.add(k);
      out.push({ quote_request_id: e.quote_request_id, codigo, supplier_id: e.supplier_id, fornecedor: nomeDoFornecedor(sup.get(e.supplier_id) ?? null) });
    }
    return out.sort((a, b) => a.codigo.localeCompare(b.codigo));
  } catch {
    return [];
  }
}

const FORMATO: Record<string, string> = {
  image: "uma foto",
  imageMessage: "uma foto",
  audio: "um áudio",
  audioMessage: "um áudio",
  ptt: "um áudio",
  document: "um documento",
  documentMessage: "um documento",
  video: "um vídeo",
};

/** O texto do aviso ao dono. Um fornecedor por aviso; as cotações dele que estão abertas. */
export function textoDoAvisoDeResposta(fornecedor: string, codigos: string[], tipoDaMensagem?: string | null): string {
  const lista = codigos.length === 1 ? `a cotação *${codigos[0]}*` : `(cotações abertas com ele: ${codigos.map((c) => `*${c}*`).join(", ")})`;
  const formato = tipoDaMensagem && FORMATO[tipoDaMensagem] ? ` Mandou ${FORMATO[tipoDaMensagem]}.` : "";
  return `📦 *${fornecedor}* respondeu ${lista}.${formato}\n` +
    `Para eu ler, lançar os preços e comparar, responda: *lê a resposta da ${fornecedor}*`;
}

/** O aviso para o portão: um por fornecedor por dia; assunto = o fornecedor (cada um acorda à parte). */
export function avisoDaRespostaDeCotacao(p: { supplierId: string; codigos: string[]; dia: string }, texto: string): AvisoDaFonte {
  return {
    fonte: "resposta_cotacao",
    chave: `resposta_cotacao:${p.supplierId}:${p.dia}`,
    assunto: `cotacao:${p.supplierId}`,
    destino: "acorde",
    texto,
    dados: { codigos: p.codigos },
  };
}

/** A chave da fila fora do portão: a mesma regra (um por fornecedor por dia por destinatário). */
export function chaveDaFilaDaResposta(destinatario: string, supplierId: string, dia: string): string {
  return `resposta_cotacao:${destinatario}:${supplierId}:${dia}`;
}

/**
 * Cotação sozinha (17/12/2026): "Recebido, obrigado! Já retorno." ao fornecedor que respondeu uma cotação aberta, uma
 * vez por número por dia. Não sai se ele pediu para não receber mensagens (opt_out_whatsapp) nem se alguém da HBR
 * escreveu para ele nos últimos 30 min (a conversa é de gente). Devolve quantas entraram na fila (0 ou 1). Nunca lança.
 */
export async function confirmarRecebimento(
  // deno-lint-ignore no-explicit-any
  admin: any, phone: string, esperando: CotacaoQueEspera[], agora: Date = new Date()): Promise<number> {
  try {
    if (!esperando.length) return 0;
    const ids = [...new Set(esperando.map((c) => c.supplier_id))];
    const { data: sups, error: e1 } = await admin.from("suppliers").select("id, opt_out_whatsapp").in("id", ids);
    if (e1) return 0;
    if (((sups ?? []) as Array<{ opt_out_whatsapp?: boolean }>).some((s) => s.opt_out_whatsapp === true)) return 0;
    const desde = new Date(agora.getTime() - CONVERSA_HUMANA_MS).toISOString();
    const { data: nossas, error: e2 } = await admin.from("whatsapp_messages")
      .select("sent_by, saida_humana").eq("phone_normalized", phone).eq("direction", "outbound").gte("occurred_at", desde).limit(20);
    if (e2) return 0;
    if (((nossas ?? []) as Array<{ sent_by?: string | null; saida_humana?: boolean | null }>)
      .some((m) => m.saida_humana === true || !!m.sent_by)) return 0;
    const { error } = await admin.from("whatsapp_send_queue").insert({
      phone_normalized: phone,
      message: TEXTO_DO_RECEBIDO,
      source: "recebido_cotacao",
      source_ref_id: esperando[0].quote_request_id,
      priority: 2,
      dedupe_key: chaveDoRecebido(phone, emBrasilia(agora).dia),
    });
    if (!error) return 1;
    if (error.code !== "23505") console.warn("confirmarRecebimento: fora da fila", error.message ?? error);
  } catch (e) {
    console.error("confirmarRecebimento failed", e);
  }
  return 0;
}

/** As cotações cujo último juízo pronto diz comprada ou desistiu saem (erro na leitura = nenhuma sai: só a confirmação depende disso). */
export async function semAsDecididas(
  // deno-lint-ignore no-explicit-any
  admin: any, esperando: CotacaoQueEspera[]): Promise<CotacaoQueEspera[]> {
  try {
    if (!esperando.length) return esperando;
    const ids = [...new Set(esperando.map((c) => c.quote_request_id))];
    const { data, error } = await admin.from("cotacao_juizos").select("quote_request_id, situacao, resultado, criado_em")
      .in("quote_request_id", ids).eq("situacao", "pronto").limit(500);
    if (error) return [];
    const ultimo = new Map<string, { criado_em: string; decidida: boolean }>();
    for (const j of (data ?? []) as Array<{ quote_request_id: string; resultado: { situacao?: string } | null; criado_em: string }>) {
      const atual = ultimo.get(j.quote_request_id);
      if (atual && atual.criado_em >= j.criado_em) continue;
      ultimo.set(j.quote_request_id, { criado_em: j.criado_em, decidida: j.resultado?.situacao === "comprada" || j.resultado?.situacao === "desistiu" });
    }
    return esperando.filter((c) => !ultimo.get(c.quote_request_id)?.decidida);
  } catch {
    return [];
  }
}

/**
 * Fornecedor respondeu uma cotação (04/12/2026): um aviso ao dono por fornecedor por dia, com a frase para o assistente
 * ler e lançar os preços (as funções acima). Só age se este número recebeu uma cotação ABERTA nos
 * últimos 30 dias. Destinatários = os mesmos do aviso de lead (whatsapp_reminder_recipients); desligar = a chave
 * whatsapp_aviso_resposta_cotacao 'false'. Pelo portão da voz única quando ligado; fora dele, pela fila com a chave de
 * um por fornecedor por dia. Nunca lança.
 */
export async function avisarRespostaDeCotacao(
  // deno-lint-ignore no-explicit-any
  admin: any, phone: string, tipoDaMensagem?: string | null, agora: Date = new Date()): Promise<number> {
  let enfileirados = 0;
  try {
    const esperando = await cotacoesQueEsperamEste(admin, phone, agora);
    if (!esperando.length) return 0;
    const { data: settings } = await admin
      .from("app_settings")
      .select("key, value")
      .in("key", ["whatsapp_aviso_resposta_cotacao", "whatsapp_reminder_recipients", CHAVE_COTACAO_SOZINHA, CHAVE_VOZ_UNICA, CHAVE_REGRAS, CHAVE_FREIO, ...CHAVES_DOS_CONSUMIDORES]);
    const sMap = Object.fromEntries((settings || []).map((s: { key: string; value: unknown }) => [s.key, s.value]));
    // Cotação sozinha (17/12/2026): o fornecedor recebe a confirmação e o dono não é chamado; a leitura, o registro e o
    // aviso de "pronta para fechar" são da edge cotacao-sozinha.
    // Cotação que o juízo já viu decidida (comprada fora do sistema ou desistência) não recebe "já retorno": o
    // comprador cuida (neutro a quem perguntar; recado do vencedor vai ao dono).
    if (cotacaoSozinhaLigada(sMap[CHAVE_COTACAO_SOZINHA])) {
      return await confirmarRecebimento(admin, phone, await semAsDecididas(admin, esperando), agora);
    }
    if (String(sMap.whatsapp_aviso_resposta_cotacao ?? "true").toLowerCase() === "false") return 0;
    const recipients = destinatariosDoAviso(sMap.whatsapp_reminder_recipients, phone);
    if (recipients.length === 0) return 0;
    const dia = emBrasilia(agora).dia;
    const portao = portaoDasConfiguracoes(sMap);
    const dono = portao.modo === "ligado" ? await lerDonoDaVoz(admin) : null;
    const porFornecedor = new Map<string, typeof esperando>();
    for (const c of esperando) porFornecedor.set(c.supplier_id, [...(porFornecedor.get(c.supplier_id) ?? []), c]);
    for (const [supplierId, lista] of porFornecedor) {
      const codigos = lista.map((c) => c.codigo);
      const texto = textoDoAvisoDeResposta(lista[0].fornecedor, codigos, tipoDaMensagem);
      const aviso = avisoDaRespostaDeCotacao({ supplierId, codigos, dia }, texto);
      for (const to of recipients) {
        if (falaPeloPortao(portao, dono, to)) {
          const fala = await perguntarAoPortao(admin, to, aviso, agora);
          if (!fala.manda) continue;
          if (fala.acordou) {
            if (await enfileirarAcorde(admin, { phone: to, texto, avisoId: fala.acordou, agora, source: "aviso_cotacao" })) enfileirados++;
            continue;
          }
        }
        const { error } = await admin.from("whatsapp_send_queue").insert({
          phone_normalized: to,
          message: texto,
          source: "aviso_cotacao",
          source_ref_id: lista[0].quote_request_id,
          priority: 1,
          dedupe_key: chaveDaFilaDaResposta(to, supplierId, dia),
        });
        if (!error) enfileirados++;
        else if (error.code !== "23505") console.warn("avisarRespostaDeCotacao: fora da fila", error.message ?? error);
      }
      if (portao.modo === "sombra") await registrarParaTodos(admin, portao.modo, recipients, [aviso], agora);
    }
  } catch (e) {
    console.error("avisarRespostaDeCotacao failed", e);
  }
  return enfileirados;
}

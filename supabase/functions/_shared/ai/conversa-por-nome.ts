// Quem só conversa no WhatsApp da HBR, achado pelo nome (11/12/2026).
//
// POR QUE EXISTE: "Prepara uma mensagem para o Darlan Mafra" voltou "não achei" em 11/12, e já tinha acontecido outras
// vezes. O Darlan não tem cadastro: existe só como conversa no WhatsApp da HBR (whatsapp_leads, com o nome do contato,
// que vem do pushname quando ele escreve, ou do nome que o dono deu num envio anterior: agendamento.ts grava ali). A
// busca pelo nome (search_clients e get_whatsapp_conversation) só olhava cliente, fornecedor e equipe. Em 08/12 tinha
// dado certo porque o pedido trazia o número.
//
// COMO: a mesma régua da busca de cadastro (busca-cadastro.ts: sem acento, todas as palavras, nota por parecença). Se o
// nome inteiro não acha ninguém e veio mais de uma palavra ("Darlan Mafra", e a conversa está só como "Darlan"), tenta o
// primeiro nome; o que vem assim sai marcado `so_pelo_primeiro_nome` e nunca é usado sozinho: quem chama mostra e pergunta.
import { buscarCadastro, semAcento } from "./busca-cadastro.ts";
import { chaveTelefone } from "./phone.ts";

export interface ConversaPorNome {
  nome: string;
  telefone: string;
  /** Data da última mensagem (AAAA-MM-DD), para o dono reconhecer a conversa. */
  ultima_mensagem: string | null;
  /** A conversa já está ligada a um cliente do cadastro. */
  cliente_vinculado: string | null;
  /** Achado só pelo primeiro nome: confirmar com o dono antes de usar. */
  so_pelo_primeiro_nome?: true;
}

const COLUNAS = "id, name, phone_normalized, last_message_at, linked_client_id, is_broadcast";

/** O primeiro nome que serve de busca: a primeira palavra com 3 letras ou mais ("da", "de" não). */
export function primeiroNome(termo: string): string | null {
  const palavras = semAcento(termo).split(" ");
  if (palavras.length < 2) return null;
  return palavras.find((p) => p.length >= 3) ?? null;
}

// deno-lint-ignore no-explicit-any
async function buscar(sb: any, termo: string, limite: number): Promise<Record<string, unknown>[]> {
  const linhas = await buscarCadastro(sb, "whatsapp_leads", COLUNAS, termo, { texto: ["name"] }, { limite: limite * 2, iguais: { is_broadcast: false } });
  // Lista de transmissão não é pessoa; conversa sem número não serve de destino.
  return linhas.filter((l) => l.is_broadcast !== true && chaveTelefone(String(l.phone_normalized ?? "")) && String(l.name ?? "").trim());
}

/**
 * As conversas do WhatsApp da HBR cujo nome do contato bate com `termo`. Erro de leitura LANÇA (como a busca de
 * cadastro): "ninguém com esse nome" por falha do banco faria o assistente pedir um número que ele já tem.
 */
// deno-lint-ignore no-explicit-any
export async function conversasPorNome(sb: any, termo: string, limite = 8): Promise<ConversaPorNome[]> {
  const t = String(termo ?? "").trim();
  if (semAcento(t).replace(/[^a-z0-9]/g, "").length < 2) return [];
  let linhas = await buscar(sb, t, limite);
  let parcial = false;
  if (linhas.length === 0) {
    const primeiro = primeiroNome(t);
    if (primeiro) {
      linhas = await buscar(sb, primeiro, limite);
      parcial = linhas.length > 0;
    }
  }
  const vistos = new Set<string>();
  const saida: ConversaPorNome[] = [];
  for (const l of linhas) {
    const telefone = String(l.phone_normalized);
    const k = chaveTelefone(telefone)!;
    if (vistos.has(k)) continue;
    vistos.add(k);
    saida.push({
      nome: String(l.name).trim(),
      telefone,
      ultima_mensagem: l.last_message_at ? String(l.last_message_at).slice(0, 10) : null,
      cliente_vinculado: l.linked_client_id ? String(l.linked_client_id) : null,
      ...(parcial ? { so_pelo_primeiro_nome: true as const } : {}),
    });
    if (saida.length >= limite) break;
  }
  return saida;
}

/** A instrução que acompanha as conversas achadas pelo nome (search_clients e get_whatsapp_conversation). */
export function instrucaoDasConversas(conversas: ConversaPorNome[]): string {
  if (conversas.length === 0) return "";
  if (conversas.some((c) => c.so_pelo_primeiro_nome)) {
    return "Não achei o nome inteiro; estas conversas batem só pelo primeiro nome. NÃO use nenhuma sem o usuário confirmar: " +
      "mostre com present_options (nome — telefone — última mensagem) e pergunte qual é.";
  }
  if (conversas.length > 1) {
    return "Mais de uma conversa do WhatsApp da HBR bate com esse nome. Pergunte qual com present_options " +
      "(nome — telefone — última mensagem), sem escolher sozinho.";
  }
  return "Não é cliente do cadastro, mas conversa no WhatsApp da HBR com este nome: para mandar mensagem use o telefone " +
    "dela (to_phone em send_whatsapp_message, phone em schedule_whatsapp_message) e diga ao usuário qual número usou.";
}

// O que o dono vê ao confirmar as ferramentas do financeiro de 07/10/2026 — título em português e o
// pedido JÁ RESOLVIDO (qual anotação, qual pagamento, qual cobrança, qual favorecido). Um lugar só,
// para o agent.ts (buildPendingSummary) acrescentar uma chamada em vez de seis.
import type { ToolCtx } from "./registry.ts";
import { resumirAnotacao } from "./anotacoes.ts";
import { resumirEstorno } from "./estorno.ts";
import { resumirCobranca } from "./cobrancas.ts";
import { resumirFavorecido } from "./favorecidos.ts";
import { resumirCadastroDoExtrato, resumirGuardarPagador } from "./finance-rules.ts";
import { resumirPrioridade } from "../../pagamentos/semana.ts";

export const TITULOS_DO_FINANCEIRO: Record<string, string> = {
  alterar_anotacao_do_extrato: "Cancelar ou corrigir anotação de Pix",
  estornar_pagamento: "Estornar pagamento",
  criar_cobranca: "Criar cobrança",
  registrar_contato_de_cobranca: "Registrar contato de cobrança",
  alterar_cobranca: "Alterar cobrança",
  alterar_favorecido: "Alterar favorecido",
  // Leva 8 (22/10/2026): quem paga por um cliente, com o pedido resolvido (quem pagou, com o CPF mascarado, o cliente
  // e a relação). E a entrada que o assistente tentaria cadastrar como cliente vira recusa ANTES do "sim" (o título é o
  // mesmo de antes, em agent.ts).
  guardar_pagador_do_cliente: "Guardar quem paga pelo cliente",
  cadastrar_contraparte_do_extrato: "Cadastrar a partir do extrato",
  // Pagamentos da semana (24/11/2026): o grupo de prioridade de um fornecedor, com o nome dele e o grupo por extenso.
  definir_prioridade_de_pagamento: "Definir prioridade de pagamento do fornecedor",
};

/**
 * Ferramentas cujo resumo resolve o alvo: quando não acha (ou acha mais de um), o resumo é uma linha
 * "⚠️ …" e vira recusa (resumoQueRecusa), não pendência — o dono não aprova um pedido que não achou.
 */
export const RESUMO_QUE_RESOLVE_DO_FINANCEIRO = Object.keys(TITULOS_DO_FINANCEIRO);

/** `quem` é quem pede o "sim" (o cargo diz se o pagador guardado nasce confirmado ou proposto). */
export async function resumirDoFinanceiro(
  // deno-lint-ignore no-explicit-any
  admin: any,
  nome: string,
  args: Record<string, unknown>,
  /** semPin: confirmação pela origem (seguimento de 081e31dd), o pedido do dono com a chave ligada; só muda texto. */
  quem: { userRole?: string; semPin?: boolean } = {},
): Promise<string | null> {
  const ctx = { admin } as unknown as ToolCtx;
  if (nome === "alterar_anotacao_do_extrato") return await resumirAnotacao(ctx, args);
  if (nome === "estornar_pagamento") return await resumirEstorno(ctx, args);
  if (nome === "criar_cobranca" || nome === "registrar_contato_de_cobranca" || nome === "alterar_cobranca") {
    return await resumirCobranca(ctx, nome, args);
  }
  if (nome === "alterar_favorecido") return await resumirFavorecido(ctx, args, quem.semPin === true);
  if (nome === "guardar_pagador_do_cliente") return await resumirGuardarPagador(admin, args, quem);
  if (nome === "cadastrar_contraparte_do_extrato") return await resumirCadastroDoExtrato(admin, args);
  if (nome === "definir_prioridade_de_pagamento") return await resumirPrioridade(admin, args);
  return null;
}

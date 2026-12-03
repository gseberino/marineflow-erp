// As tools da RÉGUA DE COBRANÇA (dono, 02/12/2026: "quero começar a trabalhar com cobrança automática").
//
// ligar_regua_de_cobranca — o "sim" do dono vale para os 3 passos daquele cliente (D+1, D+3, D+7 do vencimento, com os
// textos aprovados). Risco alto e em NEVER_AUTONOMOUS: ligar sempre pede o "sim", com o cartão mostrando o valor, as datas e
// o texto EXATO de cada passo. No "sim": tudo de novo com dado fresco e as MESMAS versões do cartão (o retrato); mudou = não
// liga. A conferência e a rodada moram em _shared/receivables/regua-de-cobranca.ts.
//
// parar_regua_de_cobranca — "para a régua do Fulano": só diminui o que sai; pede um "sim" rápido (risco médio), como toda
// escrita que chega pela rede.
import { blockTechnician, lerRetrato, type ToolDef } from "./registry.ts";
import {
  ACAO_LIGAR_REGUA,
  ACAO_PARAR_REGUA,
  confirmacaoDaRegua,
  gravarRegua,
  montarRegua,
  oQueMudouNaRegua,
  pararRegua,
  reguaRecusada,
  retratoDaPendenciaDaRegua,
  SEM_CARGO_DA_REGUA,
  SEM_RETRATO_DA_REGUA,
} from "../../receivables/regua-de-cobranca.ts";

export const reguaDeCobrancaTools: ToolDef[] = [
  {
    name: ACAO_LIGAR_REGUA,
    description:
      "Liga a RÉGUA DE COBRANÇA de um cliente com conta vencida: o sistema manda sozinho até 3 mensagens (D+1, D+3 e D+7 do " +
      "vencimento, fim de semana no próximo dia útil, no máximo 1 por dia), com textos aprovados pelo dono, e para sozinho se o " +
      "cliente pagar, responder, prometer, entrar dinheiro dele no Extrato ou pagar só parte. Depois do último passo sem " +
      "resposta, o cliente entra em \"ligar\" na lista a cobrar. Use quando o dono pedir \"liga a régua do Fulano\". Se o dono " +
      "disser que já cobrou o cliente à mão (\"cobrei ontem às 15h56\"), passe cobrado_a_mao_em: a régua só para com mensagem do " +
      "cliente DEPOIS dessa cobrança. A chamada já pede o sim mostrando o valor, as datas e os textos: não pergunte antes. Recusa " +
      "cliente sem vencido, com régua já ligada, com entrada esperando no Extrato, abaixo do piso, opt-out, genérico, sem " +
      "telefone e quando os 3 passos já passaram. Se o dono pedir mais de uma mensagem por dia (\"3 por dia\"), passe ritmo = " +
      "\"3_por_dia\": 9 mensagens em 3 dias úteis, às 9h, 13h e 17h, a partir do próximo horário (sem os passos D+1/D+3/D+7).",
    input_schema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "UUID do cliente (se souber)." },
        cliente: { type: "string", description: "O nome do cliente como o dono disse (sem client_id)." },
        cobrado_a_mao_em: {
          type: "string",
          description: "Só se o dono disse que já cobrou à mão: quando, em Brasília, como 2026-12-01 15:56.",
        },
        ritmo: {
          type: "string",
          enum: ["padrao", "3_por_dia"],
          description: "padrao (sem pedir nada) = D+1, D+3, D+7; 3_por_dia só se o dono pedir \"3 por dia\".",
        },
      },
    },
    // Mensagens a cliente, com valor, sem "sim" a cada envio: ligar é a decisão — sempre com o "sim" (NEVER_AUTONOMOUS).
    risk: "high",
    // Escrito aqui (não importado): constante importada na carga do módulo já deu TDZ no import circular das tools.
    roles: ["admin", "financial"],
    retratoDaPendencia: (args, ctx) => retratoDaPendenciaDaRegua(ctx.admin, args),
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      if (ctx.userRole !== "admin" && ctx.userRole !== "financial") return { error: SEM_CARGO_DA_REGUA, nada_ligado: true };
      const retrato = lerRetrato(args);
      if (!retrato) return { error: SEM_RETRATO_DA_REGUA, nada_ligado: true };
      const versoes = (retrato.versoes ?? undefined) as Record<number, string> | undefined;
      let r;
      try {
        r = await montarRegua(ctx.sb, ctx.admin, args, { versoes });
      } catch (e) {
        return { error: `Nada foi ligado: não consegui conferir agora (${String((e as Error)?.message ?? e)}). Peça de novo.`, nada_ligado: true };
      }
      if (reguaRecusada(r)) return { error: `Nada foi ligado: ${r.error}`, nada_ligado: true };
      const mudou = oQueMudouNaRegua(retrato, r);
      if (mudou) return { error: `Nada foi ligado: ${mudou} depois do pedido. Peça de novo que eu confiro e mostro.`, nada_ligado: true };
      try {
        const g = await gravarRegua(ctx.admin, r, ctx.userId || null);
        if ("error" in g) return { error: `Nada foi ligado: ${g.error}`, nada_ligado: true };
        const texto = confirmacaoDaRegua(r);
        return { ok: true, regua_id: g.id, message: texto };
      } catch (e) {
        return { error: `Nada foi ligado: ${String((e as Error)?.message ?? e)}`, nada_ligado: true };
      }
    },
  },
  {
    name: ACAO_PARAR_REGUA,
    description:
      "Para a régua de cobrança de um cliente (\"para a régua do Fulano\"): nada mais sai para ele por ela. A chamada já pede " +
      "o sim: não pergunte antes.",
    input_schema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "UUID do cliente (se souber)." },
        cliente: { type: "string", description: "O nome do cliente como o dono disse (sem client_id)." },
        motivo: { type: "string", description: "Opcional: por que parou (\"combinei por telefone\")." },
      },
    },
    risk: "medium",
    roles: ["admin", "financial"],
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      if (ctx.userRole !== "admin" && ctx.userRole !== "financial") return { error: SEM_CARGO_DA_REGUA };
      try {
        const r = await pararRegua(ctx.admin, args);
        return "error" in r ? { error: r.error } : { ok: true, message: r.mensagem };
      } catch (e) {
        return { error: `Não consegui parar a régua agora (${String((e as Error)?.message ?? e)}). Peça de novo.` };
      }
    },
  },
];

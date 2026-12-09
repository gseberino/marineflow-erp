// Previsão de caixa, fase 1, em sombra (09/12/2026). Três leituras, pelo assistente e pelo conector da HBR no Claude:
//  · previsao_de_caixa  o saldo de hoje nos bancos e o dia a dia dos próximos dias: entradas certas, prováveis (com a chance
//                       pela faixa de atraso), saídas (contas e fatura do cartão), primeiro dia vermelho e amarelo, meta do mês.
//  · quem_cobrar        quem tem conta vencida para cobrar agora, fora quem já está sendo cuidado (régua ativa, cobrado nos
//                       últimos 3 dias, em conversa no WhatsApp).
//  · contas_da_semana   o que vence nos próximos 7 dias (e o vencido) e se o caixa fecha.
// Só leitura: as funções do banco (migration 20270309110000) calculam; aqui só se confere o cargo e se repassa. Nada é
// mandado a cliente. Administrador e financeiro.
import { blockTechnician, type Role, type ToolCtx, type ToolDef } from "./registry.ts";

const CARGOS: Role[] = ["admin", "financial"];

function semAcesso(ctx: ToolCtx): { error: string } | null {
  const b = blockTechnician(ctx);
  if (b) return b;
  if (!CARGOS.includes(ctx.userRole as Role)) return { error: "Apenas administrador ou financeiro." };
  return null;
}

const NOTA_DA_SOMBRA =
  "Previsão em modo sombra (fase 1, desde 09/12/2026): os números são do cálculo novo e ainda estão sendo conferidos " +
  "contra o que acontece. Diga isso ao dono se ele for decidir algo grande por eles.";

/** Dias pedidos, entre 1 e 120 (o banco também corta). Ausente ou torto = 30. */
export function diasDaPrevisao(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN;
  if (!Number.isFinite(n)) return 30;
  return Math.min(Math.max(Math.round(n), 1), 120);
}

async function chamar(ctx: ToolCtx, funcao: string, args: Record<string, unknown>, oQue: string) {
  const neg = semAcesso(ctx);
  if (neg) return neg;
  const { data, error } = await ctx.admin.rpc(funcao, args);
  if (error) return { error: `Não consegui calcular ${oQue} (${error.message ?? "erro"}). Diga que a consulta falhou.` };
  return { ...(data as Record<string, unknown>), nota: NOTA_DA_SOMBRA };
}

export const previsaoDeCaixaTools: ToolDef[] = [
  {
    name: "previsao_de_caixa",
    description:
      "Previsão de caixa dos próximos dias (padrão 30): saldo de hoje que os bancos informaram (C6, Nubank, InfinitePay), " +
      "e, dia a dia, entradas certas (promessa de pagamento com data), entradas prováveis (contas a receber × chance pela " +
      "faixa de atraso: a vencer 90%, até 30 dias 70%, até 60 dias 50%, mais 25%; vencidas entram na semana que vem; saldo " +
      "de OS em andamento na entrega), saídas (contas a pagar e fatura do cartão), o saldo previsto, o primeiro dia " +
      "VERMELHO (saldo negativo) e AMARELO (abaixo do limite de uma semana de gastos fixos), a meta do mês e o placar. " +
      "Use para 'vai faltar dinheiro?', 'como fica o caixa', 'quanto preciso receber este mês'. Só leitura.",
    input_schema: {
      type: "object",
      properties: { dias: { type: "number", description: "Quantos dias à frente (1 a 120). Padrão 30." } },
    },
    risk: "low",
    roles: CARGOS,
    execute: (args, ctx) => chamar(ctx, "previsao_de_caixa", { p_dias: diasDaPrevisao(args?.dias) }, "a previsão de caixa"),
  },
  {
    name: "quem_cobrar",
    description:
      "Quem cobrar agora: clientes com conta vencida, do que tem mais chance de entrar para o que tem menos, com total " +
      "vencido e maior atraso. Fica fora (com o motivo) quem está em régua de cobrança ativa, foi cobrado nos últimos 3 " +
      "dias ou está em conversa no WhatsApp. Não manda nada a ninguém. Só leitura.",
    input_schema: { type: "object", properties: {} },
    risk: "low",
    roles: CARGOS,
    execute: (_args, ctx) => chamar(ctx, "quem_cobrar", {}, "quem cobrar"),
  },
  {
    name: "contas_da_semana",
    description:
      "As contas da semana: o que vence nos próximos 7 dias e o que já venceu (contas a pagar e fatura do cartão), o total, " +
      "o saldo de hoje, o saldo previsto em 7 dias e se o caixa fecha. Só leitura.",
    input_schema: { type: "object", properties: {} },
    risk: "low",
    roles: CARGOS,
    execute: (_args, ctx) => chamar(ctx, "contas_da_semana", {}, "as contas da semana"),
  },
];

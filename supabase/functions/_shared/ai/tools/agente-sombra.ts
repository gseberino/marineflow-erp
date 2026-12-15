// Agente do WhatsApp HBR em sombra (15/12/2026; migration 20270315100000, edge agente-sombra): o dono lê os rascunhos
// que o agente fez e diz se estavam bons. Nenhuma das duas envia nada a ninguém.
import { placar } from "../../agente-sombra/nucleo.ts";
import { telefoneLegivel } from "./agendamento.ts";
import type { Role, ToolCtx, ToolDef } from "./registry.ts";

const CARGOS: Role[] = ["admin"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function soAdmin(ctx: ToolCtx): { error: string } | null {
  return ctx.userRole === "admin" ? null : { error: "Só o administrador vê os rascunhos do agente." };
}

function limiteDe(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 30) : 10;
}

export const agenteSombraTools: ToolDef[] = [
  {
    name: "listar_rascunhos_do_agente",
    description:
      "Rascunhos do agente do WhatsApp HBR em MODO SOMBRA: para cada conversa de cliente/fornecedor que esperava resposta, " +
      "o que o contato queria, a resposta que o agente mandaria, as ações que tomaria, se precisava do dono, e o que a HBR " +
      "respondeu de fato (para comparar). Nada disso foi enviado. Traz também o placar das avaliações. " +
      "Use para 'o que o agente faria', 'mostra os rascunhos do agente', 'como está o agente'. Só leitura.",
    input_schema: {
      type: "object",
      properties: {
        pendentes: { type: "boolean", description: "true (padrão) = só os ainda não avaliados; false = todos." },
        limite: { type: "number", description: "Quantos (1 a 30, padrão 10), dos mais recentes." },
        contato: { type: "string", description: "Filtra pelo nome do contato (parte do nome)." },
      },
    },
    risk: "low",
    roles: CARGOS,
    async execute(args, ctx) {
      const negado = soAdmin(ctx);
      if (negado) return negado;
      let q = ctx.admin.from("agente_sombra")
        .select("id, phone_normalized, contato_nome, contato_tipo, ultima_recebida_em, situacao, falha, intencao, resumo, resposta_sugerida, acoes, precisa_do_dono, motivo_do_dono, urgencia, confianca, avaliacao, avaliacao_nota")
        .order("ultima_recebida_em", { ascending: false }).limit(limiteDe(args?.limite));
      if (args?.pendentes !== false) q = q.is("avaliacao", null).eq("situacao", "pronto");
      if (typeof args?.contato === "string" && args.contato.trim()) {
        q = q.ilike("contato_nome", `%${args.contato.trim().replace(/[%_]/g, "")}%`);
      }
      const { data, error } = await q;
      if (error) return { error: `Não consegui ler os rascunhos (${error.message}).` };
      const rascunhos = [];
      for (const r of (data ?? []) as any[]) {
        const { data: real } = await ctx.admin.from("whatsapp_messages").select("body, message_type, occurred_at")
          .eq("phone_normalized", r.phone_normalized).eq("direction", "outbound").gt("occurred_at", r.ultima_recebida_em)
          .order("occurred_at", { ascending: true }).limit(1).maybeSingle();
        rascunhos.push({
          id: r.id,
          contato: r.contato_nome ?? telefoneLegivel(r.phone_normalized),
          tipo: r.contato_tipo,
          recebida_em: r.ultima_recebida_em,
          situacao: r.situacao,
          ...(r.situacao === "falhou" ? { falha: r.falha } : {}),
          intencao: r.intencao,
          resumo: r.resumo,
          resposta_do_agente: r.resposta_sugerida,
          acoes: r.acoes,
          precisa_do_dono: r.precisa_do_dono,
          motivo_do_dono: r.motivo_do_dono,
          urgencia: r.urgencia,
          confianca: r.confianca,
          avaliacao: r.avaliacao,
          avaliacao_nota: r.avaliacao_nota,
          resposta_real_da_hbr: real
            ? { quando: real.occurred_at, texto: real.message_type === "text" ? real.body : `[${real.message_type}] ${real.body ?? ""}`.trim() }
            : null,
        });
      }
      const { data: avaliados } = await ctx.admin.from("agente_sombra").select("avaliacao").not("avaliacao", "is", null);
      return {
        nota: "MODO SOMBRA: nada disto foi enviado. Para avaliar: avaliar_rascunho_do_agente (boa, editaria ou ruim).",
        rascunhos,
        placar: placar((avaliados ?? []) as any[]),
      };
    },
  },
  {
    name: "avaliar_rascunho_do_agente",
    description:
      "Avalia um rascunho do agente do WhatsApp em sombra: boa (mandaria igual), editaria (mudaria algo) ou ruim (errado). " +
      "Nota opcional com o porquê ou o que ele deveria ter dito: é o que ensina o agente. Não envia nada.",
    input_schema: {
      type: "object",
      required: ["id", "avaliacao"],
      properties: {
        id: { type: "string", description: "id do rascunho (de listar_rascunhos_do_agente)." },
        avaliacao: { type: "string", enum: ["boa", "editaria", "ruim"] },
        nota: { type: "string", description: "O porquê, ou a resposta certa." },
      },
    },
    risk: "low",
    roles: CARGOS,
    async execute(args, ctx) {
      const negado = soAdmin(ctx);
      if (negado) return negado;
      const id = String(args?.id ?? "").trim();
      if (!UUID_RE.test(id)) return { error: "Diga o id do rascunho (veja em listar_rascunhos_do_agente)." };
      const avaliacao = String(args?.avaliacao ?? "");
      if (!["boa", "editaria", "ruim"].includes(avaliacao)) return { error: "A avaliação é boa, editaria ou ruim." };
      const nota = typeof args?.nota === "string" ? args.nota.trim().slice(0, 2000) || null : null;
      const { data, error } = await ctx.admin.from("agente_sombra").update({
        avaliacao, avaliacao_nota: nota, avaliado_em: new Date().toISOString(), avaliado_por: ctx.userId,
        atualizado_em: new Date().toISOString(),
      }).eq("id", id).eq("situacao", "pronto").select("id, contato_nome").maybeSingle();
      if (error) return { error: `Não consegui gravar a avaliação (${error.message}).` };
      if (!data) return { error: "Não achei rascunho pronto com esse id." };
      return { ok: true, contato: data.contato_nome, avaliacao, nota };
    },
  },
];

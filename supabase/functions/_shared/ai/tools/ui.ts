// Meta-tools de UI (não tocam banco) + optimize_text (chamada de LLM sem tools).
// Desvio pequeno da árvore de arquivos original do plano (não havia módulo dedicado
// para elas) — agrupadas aqui por não pertencerem a nenhum domínio de negócio.
//
// propose_action existiu na Fase 1 mas foi removida na Fase 3: agent.ts agora
// intercepta automaticamente qualquer tool com risk !== "low" (sem o modelo precisar
// chamar uma meta-tool própria) e gera a pendência de aprovação sozinho.
import type { ToolDef } from "./registry.ts";
import { MODEL_LITE } from "../models.ts";
import { assinanteParaPedir, chamarPeloPc, ErroDoPc, frasePraTela } from "../no-pc.ts";

// 22/10/2026: a HBR atende barco E motorhome/trailer — o texto reescrito não pode virar "náutico"
// para um motorhome.
export const CONTEXT_LABELS: Record<string, string> = {
  problem_description: "descrição de problema técnico em embarcação ou veículo",
  service_notes: "observações de serviço técnico",
  proposal: "proposta comercial de serviço técnico",
  observation: "observação técnica",
};

export const uiTools: ToolDef[] = [
  {
    name: "present_options",
    description:
      // A mecânica de "5 melhores + __refine__" estava aqui, na seção DESAMBIGUAÇÃO do system
      // prompt E implementada em código (AUTO_DISAMBIG, agent.ts) — três cópias da mesma regra.
      // O código é quem de fato monta essas opções; aqui fica só o contrato.
      "Use quando precisar que o usuário escolha entre opções (vários clientes, várias OSs, sim/não). Prefira esta tool a escrever a lista em texto. Máximo 6 opções visíveis; o value de cada uma deve ser o UUID real, não o rótulo.",
    input_schema: {
      type: "object",
      properties: {
        question: { type: "string", description: "Pergunta clara para o usuário (ex: 'Qual cliente você quer?')" },
        options: {
          type: "array",
          maxItems: 6,
          items: {
            type: "object",
            properties: {
              label: { type: "string", description: "Texto visível no botão (curto, max 50 chars). Inclua info útil: nome + telefone ou nome + cidade." },
              value: { type: "string", description: "Valor interno: UUID do registro, ou '__refine__' para pedir mais detalhes." },
            },
            required: ["label", "value"],
          },
          description: "Lista de opções (máx 6). Se resultados > 5, inclua os 5 melhores + {label:'🔍 Refinar busca',value:'__refine__'}.",
        },
        total_found: { type: "number", description: "Total de resultados encontrados (para informar o usuário quando > 5)" },
      },
      required: ["question", "options"],
    },
    risk: "low",
    async execute(args) {
      // Read-only: sinaliza para o frontend renderizar botões clicáveis.
      return {
        options_ready: true,
        question: args.question,
        options: args.options,
        instruction: "Aguardando seleção do usuário.",
      };
    },
  },
  {
    name: "optimize_text",
    description: "Melhora/reescreve um texto de observação, descrição de problema ou proposta usando IA. Retorna o texto otimizado.",
    input_schema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Texto original a ser melhorado" },
        context: { type: "string", description: "Contexto: 'problem_description', 'service_notes', 'proposal', 'observation'" },
      },
      required: ["text", "context"],
    },
    risk: "low",
    async execute(args, ctx) {
      const label = CONTEXT_LABELS[args.context] || args.context;
      // (12/12/2026) Pelo Claude do PC (no-pc.ts), não mais pela OpenRouter, e só para o assinante (uso individual da
      // assinatura). Sem o PC, o texto volta como veio e o motivo é dito.
      let assinante: string;
      try {
        assinante = await assinanteParaPedir(ctx.admin, ctx.userId);
      } catch (e) {
        return { original: args.text, optimized: args.text, aviso: frasePraTela(e) };
      }
      const pedir = (p: Parameters<typeof chamarPeloPc>[1]) =>
        chamarPeloPc(ctx.admin, p, { assinante, tipo: "otimizar_texto", esperaMs: 40_000 });
      let result: Awaited<ReturnType<typeof chamarPeloPc>>;
      try {
        result = await pedir({
        model: MODEL_LITE,
        system: [
          {
            type: "text",
            text: `Você é um especialista em comunicação técnica de serviços em embarcações e veículos (elétrica, eletrônica e energia). Reescreva o texto a seguir como ${label}, mantendo as informações originais mas tornando-o mais claro, profissional e preciso. Mantenha o tipo da unidade como está no texto (lancha, motorhome, trailer…): nunca chame motorhome, trailer ou camper de barco. Responda APENAS com o texto reescrito, sem explicações.`,
          },
        ],
        messages: [{ role: "user", content: [{ type: "text", text: String(args.text || "") }] }],
        maxTokens: 1024,
        });
      } catch (e) {
        if (e instanceof ErroDoPc) return { original: args.text, optimized: args.text, aviso: frasePraTela(e) };
        throw e;
      }
      const optimized =
        result.content
          .filter((b): b is { type: "text"; text: string } => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim() || args.text;
      return { original: args.text, optimized };
    },
  },
];

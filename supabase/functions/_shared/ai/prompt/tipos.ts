// O contexto do turno que o prompt recebe (usado pelo bloco volátil). Exportado também por ../prompt.ts.
export interface PromptRuntimeCtx {
  userName: string;
  userRole: string;
  route?: string;
  entityType?: string;
  entityId?: string;
  /** Notas de memória ativas (Fase 2) — vazio na Fase 1. */
  memoryNotes?: string[];
  /** Fase 4: WhatsApp tem formatação diferente do painel. Padrão: "panel". */
  channel?: "panel" | "whatsapp";
  /** O instante do turno. Só para teste: nenhum chamador passa, e vale o relógio. */
  agora?: Date;
}

// Aprovar e executar UMA pendência (ai_operator_pending_actions) — o "sim" do dono virando ação.
// Movida do ai-agent em 04/12/2026 sem mudar uma regra, para o conector da HBR no Claude (erp-mcp, modo conector)
// aprovar pelo MESMO caminho do WhatsApp e do painel: trava pending -> approved, executa a tool com o payload gravado
// (lido como a tool manda ler pendência de versão anterior) e grava executed | failed com o resultado.
// Quem decide SE pode aprovar (PIN no WhatsApp, frase escrita no conector) é quem chama; aqui só se executa.
import { toolsByName, type Role, type ToolDef } from "../tools/index.ts";

export interface ContextoDaExecucao {
  sb: any;
  admin: any;
  userId: string;
  userRole: Role;
  jwt: string;
  appOrigin: string;
  settings: Record<string, string>;
  canal?: "panel" | "whatsapp";
}

export async function approveAndExecutePendingAction(
  admin: any,
  toolCtx: ContextoDaExecucao,
  pending: { id: string; action_name: string; payload: unknown },
  actorUserId: string,
  registro: Record<string, ToolDef> = toolsByName,
): Promise<{ locked: boolean; execError?: string; execResult: unknown }> {
  const nowIso = new Date().toISOString();
  // Passo 1 (trava): pending -> approved, só se ainda estiver pending.
  const { data: locked } = await admin
    .from("ai_operator_pending_actions")
    .update({ status: "approved", approved_by_user_id: actorUserId, approved_at: nowIso })
    .eq("id", pending.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (!locked) return { locked: false, execResult: null };

  // Passo 2: executa a tool com o payload gravado — lido como a tool manda ler pendência de
  // versão anterior (ToolDef.lerPendencia), quando ela diz como.
  const toolDef = registro[pending.action_name];
  let execResult: unknown;
  try {
    const payload = toolDef?.lerPendencia && pending.payload && typeof pending.payload === "object"
      ? toolDef.lerPendencia(pending.payload as Record<string, unknown>)
      : pending.payload;
    execResult = toolDef ? await toolDef.execute(payload, toolCtx) : { error: `Tool desconhecida: ${pending.action_name}` };
  } catch (e: any) {
    execResult = { error: e?.message || "Falha na execução da tool" };
  }
  const execError = (execResult as any)?.error as string | undefined;

  // Passo 3: approved -> executed | failed.
  await admin
    .from("ai_operator_pending_actions")
    .update({ status: execError ? "failed" : "executed", executed_at: new Date().toISOString(), result: execResult })
    .eq("id", pending.id);

  return { locked: true, execError, execResult };
}

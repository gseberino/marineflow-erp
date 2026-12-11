// Contrato comum de todas as tools do AI Operator.

export type RiskLevel = "low" | "medium" | "high";

/** Cargo de app_users.role. */
export type Role = "admin" | "technician" | "financial" | "seller" | "external_seller";

/** Contexto de execução passado a toda tool — mesmo shape do executor original. */
export interface ToolCtx {
  /** Client autenticado com o JWT do usuário — RLS ativo. Usar por padrão. */
  sb: any;
  /** Client service-role — só usar onde o executor original já usava (bypassa RLS). */
  admin: any;
  userId: string;
  /** Cargo do usuário — defesa em profundidade (Fase 3): revalidar em código além do
   * filtro de `roles` que já tira a tool da lista enviada ao modelo. Necessário para o
   * canal WhatsApp (Fase 4), que roda com service-role e não tem RLS de usuário. */
  userRole: Role | "unknown";
  jwt: string;
  appOrigin: string;
  settings: Record<string, string>;
  /** Retorno F2 (P9): o modelo leu um caso do cartão nesta sessão, e o envio livre pede PIN. */
  sessaoAmarrada?: boolean;
  /** Retorno F3: a sessão deste turno, para a marca de quem leu o caso cair nela e não na sessão em que o cartão nasceu. Nunca vem do modelo. */
  sessaoId?: string;
  /**
   * Retorno F3 (P7): o cliente e a unidade do caso lido. Serve só à nota "não é o cliente do caso do cartão" no resumo;
   * nenhuma guarda decide por ele, e quem pede orçamento para outro cliente segue com PIN.
   */
  casoAmarrado?: { client_id: string | null; vessel_id: string | null };
  /** Retorno F3 (P9): a data da legenda do cartão. Fica no contexto para o modelo não alcançar. */
  validadeDoCartao?: string;
  /**
   * Retorno F5 (P11.9): o PDF do cartão (orcarEEnviar) marca o envio, e o send_service_order_link manda ao whatsapp-send
   * `orcamento_via: "cartao"` (sem a marca, o cartão seria "assistente": a ferramenta manda origem "assistente" em todo
   * envio). Fica no contexto para o modelo não alcançar; o finally de orcarEEnviar a volta a undefined.
   */
  envioPeloCartao?: boolean;
  /**
   * De onde veio o pedido (07/10/2026): no chat do app um documento pode voltar como link para
   * baixar; no WhatsApp ele vai como arquivo na conversa. Ausente = WhatsApp (o comportamento antigo).
   */
  canal?: "panel" | "whatsapp";
  /**
   * Pacote 1, S6 (24/11/2026): neste TURNO o modelo leu texto escrito por terceiro (conversa do WhatsApp, e-mail,
   * mensagem ou mídia de fornecedor). Daí em diante, no mesmo turno, escrita em cadastro, contato e preço pede o "sim"
   * e escrita na memória pede PIN (ai/texto-de-fora.ts). Nunca vem do modelo: quem marca é o executor (agent.ts, depois
   * de uma leitura que rodou) e, no Claude Max, o erp-mcp, pela lista de ferramentas do job. Vale para o turno; não é
   * gravada na sessão.
   */
  leuTextoDeFora?: boolean;
  /**
   * Confirmação pela origem (decisão do dono, 08/12/2026; ai/confirmacao-pela-origem.ts): o pedido deste turno veio do
   * DONO, por um canal dele — o número pessoal de WhatsApp dele no assistente, o conector da HBR no Claude ou o chat do
   * app logado como ele. Só existe com a chave app_settings.ai_confirmacao_pela_origem = 'ligada'. Nunca vem do modelo:
   * quem preenche é a porta de entrada (ai-agent, erp-mcp), depois de conferir quem fala.
   */
  pedidoDoDono?: PedidoDoDono;
}

/** De onde veio o pedido do dono (ToolCtx.pedidoDoDono). `automacao` = turno aberto por automação (o vigia) na conversa dele. */
export interface PedidoDoDono {
  canal: "whatsapp" | "panel" | "conector_claude";
  telefone?: string | null;
  automacao?: boolean;
  /** O próprio pedido diz que quer ver antes ("me mostra antes de mandar", "prepara a mensagem"): cartão com o "sim". */
  querVerAntes?: boolean;
}

/** Cargos que podem ver/chamar tools financeiras/compras/preço (todos menos technician —
 * mesma regra já documentada no prompt: "TECHNICIAN não deve acessar preços, financeiro,
 * produtos ou configurações"). */
export const NON_TECHNICIAN_ROLES: Role[] = ["admin", "financial", "seller", "external_seller"];

/** Defesa em profundidade (Fase 3): revalida o cargo dentro do execute(), além do
 * filtro de `roles` que já tira a tool da lista enviada ao modelo — necessário para o
 * canal WhatsApp (Fase 4), que roda com service-role e não tem RLS de usuário. */
export function blockTechnician(ctx: ToolCtx): { error: string } | null {
  if (ctx.userRole === "technician") return { error: "Cargo não autorizado para esta ação." };
  return null;
}

/** O que ToolDef.riscoNoServidor devolve: o risco visto pelo servidor e o motivo para o dono (null = nada a dizer). */
export interface RiscoNoServidor {
  risco: RiskLevel;
  motivo: string | null;
}

export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  /**
   * Metadado de risco. low = executa direto. medium/high = interceptado por
   * runAgentLoop (Fase 3): grava ai_operator_pending_actions em vez de executar, e só
   * roda de fato via o fluxo determinístico de confirm_action (sem chamada de LLM).
   */
  risk: RiskLevel;
  /**
   * Só para tools cujo risco depende dos argumentos (ex: send_whatsapp_message —
   * medium para equipe, high para cliente). Quando presente, sobrepõe `risk` na hora
   * de decidir interceptação. `risk` continua sendo o valor "pior caso" usado pra
   * filtrar a lista de tools por cargo.
   */
  computeRisk?: (args: any) => RiskLevel;
  /**
   * Pacote 1, S1 (24/11/2026): o risco que só o SERVIDOR sabe, lido do banco na hora em que a pendência nasce: quem
   * recebe de fato (o número resolvido contra os cadastros) e o que o texto diz. Não depende do argumento que o modelo
   * escolheu, que é o que `computeRisk` olha.
   *
   * Só SOBE o risco de `computeRisk`/`risk`; devolver um risco menor não rebaixa nada. `motivo` é o porquê em português,
   * para o dono: vai para o cartão (a linha "🔒 No WhatsApp, pede PIN: …", quando o risco final é alto) e para
   * `risk_reason` da pendência; null = nada a dizer. Com motivo, a ação nunca roda sozinha, mesmo com autonomia gravada.
   *
   * Pode lançar: o executor trata exceção (e resposta torta) como risco ALTO, com o motivo "não consegui conferir quem
   * recebe". Só leitura: nunca grava nem envia.
   */
  riscoNoServidor?: (args: Record<string, unknown>, ctx: ToolCtx) => Promise<RiscoNoServidor>;
  /** undefined = todos os cargos autenticados podem chamar (comportamento atual, via RLS). */
  roles?: Role[];
  /**
   * Recusa barata, chamada pelo runAgentLoop ANTES de gravar a pendência (só para ações que
   * pediriam confirmação). Devolve o `{ error }` que vira o resultado da tool, ou null para
   * seguir. Sem banco e sem efeito: só argumentos e cargo.
   *
   * Existe para o dono não ver no sino (ou no "sim <PIN>") um pedido que a execução vai
   * recusar de qualquer jeito — foi o caso do vendedor externo pedindo o PDF ao cliente: a
   * pendência dizia "PDF anexado" e só falhava depois do "sim". O `execute` continua
   * revalidando tudo; isto não substitui a checagem de lá.
   */
  preValidar?: (args: any, ctx: ToolCtx) => ({ error: string } & Record<string, unknown>) | null;
  /**
   * Item cancelado, F5 (04/12/2026): a conferência COM banco, chamada pelo runAgentLoop depois do preValidar e ANTES de a
   * pendência nascer (só para ações que pediriam confirmação). Devolve o resultado da tool — um `{ error }` ou um
   * `{ needs_choice }` (item em dúvida, pergunta do sistema) — ou null para seguir com o cartão. Nada é registrado quando
   * devolve algo. Só leitura e simulação: nunca grava. Pode lançar: o runAgentLoop responde "não consegui conferir o
   * pedido agora" e também não registra.
   *
   * Existe porque a recusa do resumo (RESUMO_QUE_RESOLVE) é só uma linha "⚠️", e uma pergunta com opções precisa voltar
   * ao modelo inteira, com as opções e a instrução de chamar de novo.
   */
  antesDaPendencia?: (args: Record<string, unknown>, ctx: ToolCtx) => Promise<Record<string, unknown> | null>;
  /**
   * Item cancelado, F5 (revisão, 04/12/2026): o título da pendência quando ele depende dos argumentos ("Cancelar item…" e
   * "Reativar item…" são o mesmo verbo). Sem o gancho (ou se ele falhar), o título é o de TOOL_LABELS_PT, como sempre.
   */
  tituloDaPendencia?: (args: Record<string, unknown>) => string;
  /**
   * Item cancelado, F5 (revisão, 04/12/2026): a ferramenta só aparece ao modelo quando o interruptor dela (app_settings)
   * está ligado. Sem o gancho, sempre aparece. Exceção ao ler = escondida (ferramentaLigada).
   */
  ligadaPor?: (settings: Record<string, string>) => boolean;
  /**
   * true = a pendência leva QUEM PEDIU: o runAgentLoop grava `{ user_id, nome, cargo }` no
   * payload, na chave CHAVE_DO_SOLICITANTE, e uma linha "Pedido por" no resumo.
   *
   * Por quê: a pendência é executada com o ctx de quem CONFIRMA — e um admin pode aprovar no
   * painel a pendência de outro. Tool cuja permissão depende do cargo tem de revalidar com o
   * cargo de quem pediu (lerSolicitante), não com o de quem clicou em aprovar.
   *
   * Opt-in de propósito: há tools que repassam os argumentos inteiros adiante, e uma chave a
   * mais no payload delas não é inofensiva.
   */
  gravarSolicitante?: boolean;
  /**
   * O retrato do que o dono está aprovando (ex.: telefone e total do envio ao cliente), tirado
   * quando a pendência nasce e gravado no payload na chave CHAVE_DO_RETRATO — protegido como o
   * `_solicitante`: o runAgentLoop apaga o que vier nos argumentos do modelo e grava o dele. O
   * `execute` compara com o estado de agora e recusa se mudou: o "sim" foi sobre o retrato.
   * null = não deu para tirar (a execução segue sem comparar, como as pendências antigas).
   */
  retratoDaPendencia?: (args: Record<string, unknown>, ctx: ToolCtx) => Promise<Record<string, unknown> | null>;
  /**
   * Como ler o payload de uma pendência na hora de executá-la depois do "sim". Existe para
   * pendência gravada por uma versão anterior da tool, cujo significado mudou desde então (ver
   * send_service_order_link: sem formato, a antiga era só o link; a nova é o PDF).
   */
  lerPendencia?: (payload: Record<string, unknown>) => Record<string, unknown>;
  execute: (args: any, ctx: ToolCtx) => Promise<unknown>;
}

/** A ferramenta aparece ao modelo com estas settings? (ToolDef.ligadaPor; sem o gancho, sim; exceção = não.) */
export function ferramentaLigada(t: Pick<ToolDef, "ligadaPor">, settings: Record<string, string> | null | undefined): boolean {
  if (!t.ligadaPor) return true;
  try {
    return t.ligadaPor(settings ?? {}) === true;
  } catch {
    return false;
  }
}

/** Chave do payload da pendência onde o runAgentLoop grava quem pediu (ToolDef.gravarSolicitante). */
export const CHAVE_DO_SOLICITANTE = "_solicitante";

/** Chave do payload da pendência onde o runAgentLoop grava o retrato do que foi aprovado. */
export const CHAVE_DO_RETRATO = "_retrato";

/** O retrato gravado na pendência, ou null (execução direta, pendência antiga, retrato torto). */
export function lerRetrato(args: unknown): Record<string, unknown> | null {
  const r = (args as Record<string, unknown> | null | undefined)?.[CHAVE_DO_RETRATO];
  return r && typeof r === "object" && !Array.isArray(r) ? r as Record<string, unknown> : null;
}

/** Retorno F3 (P7): o casoAmarrado de uma linha de ai_operator_sessions; só existe com a marca retorno_amarrada. */
export function casoAmarradoDaSessao(
  sessao: { metadata?: unknown; client_id?: string | null; vessel_id?: string | null } | null | undefined,
): ToolCtx["casoAmarrado"] {
  if ((sessao?.metadata as Record<string, unknown> | null | undefined)?.retorno_amarrada !== true) return undefined;
  return { client_id: sessao?.client_id ?? null, vessel_id: sessao?.vessel_id ?? null };
}

/** Quem pediu a ação que ficou pendente. */
export interface Solicitante {
  user_id: string;
  nome: string | null;
  cargo: Role | "unknown";
}

/**
 * Lê quem pediu, do payload da pendência. null = o payload não traz (pendência antiga, tool
 * sem gravarSolicitante, ou execução direta sem pendência). Cargo ausente ou torto vira
 * "unknown" — que não está em lista de cargo nenhuma, então nega.
 */
export function lerSolicitante(args: unknown): Solicitante | null {
  const s = (args as Record<string, unknown> | null | undefined)?.[CHAVE_DO_SOLICITANTE];
  if (!s || typeof s !== "object") return null;
  const bruto = s as Record<string, unknown>;
  const cargos: Role[] = ["admin", "technician", "financial", "seller", "external_seller"];
  const cargo = cargos.find((c) => c === bruto.cargo) ?? "unknown";
  return {
    user_id: String(bruto.user_id ?? ""),
    nome: typeof bruto.nome === "string" && bruto.nome.trim() ? bruto.nome.trim() : null,
    cargo,
  };
}

/**
 * Os cargos que têm de ter permissão para ESTA execução: o de quem executa (ctx) e, se a
 * pendência gravou, o de quem pediu. Os dois, e não só um: o de quem pediu impede o admin de
 * "lavar" com o próprio cargo o pedido do vendedor externo; o de quem executa impede que um
 * `_solicitante` vindo dos argumentos do modelo (numa execução direta, sem pendência) amplie
 * permissão. Acrescentar um cargo à lista só pode restringir.
 */
export function cargosQueContam(args: unknown, ctx: Pick<ToolCtx, "userRole">): Array<Role | "unknown"> {
  const solicitante = lerSolicitante(args);
  return solicitante ? [ctx.userRole, solicitante.cargo] : [ctx.userRole];
}

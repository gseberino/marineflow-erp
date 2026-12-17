import { NON_TECHNICIAN_ROLES, type RiskLevel, type ToolDef } from "./registry.ts";

// Memória por entidade (Fase 3 · Etapa 3) — ver plans/marineflow-contexto-unificado-escopo.md
//
// REGRA CENTRAL: o banco é dono do DADO; a memória guarda o CONHECIMENTO que o banco não tem
// ("sempre pede desconto", "só responde depois das 14h", "esse inversor já deu problema").
// Uma nota NUNCA contradiz o banco — se o dado mudou, o dado vence.
//
// Toda nota nasce como `candidate` (sugerida). Só nota `verified` é injetada no contexto.
// Aprovar é do dono — o agente não promove a própria memória.

import { ESCOPOS_DE_ENTIDADE as ESCOPOS, colunaDaEntidade } from "../memory-scope.ts";
// Item 9 (17/12/2026): resumo por cliente e correções que viram notas para aprovação, atrás de app_settings.memoria_cliente
// ('off'/ausente = tudo como antes; 'sombra' = registra e faz o resumo sem mostrar; 'on' = visível). Ver memoria/*.ts.
import { clienteDaNota, dadoEstruturadoNoTexto, manterResumoDoCliente, memoriaAtiva, memoriaLigada, modoDaMemoria } from "../memoria/resumo-do-cliente.ts";
import { listarPendentes, pedidoDeRevisao, revisarNotas, riscoDeRevisarNotas } from "../memoria/notas-para-aprovar.ts";

/** De onde vem a nota (item 9). A correção do dono e o que ele disse contam como origem humana. */
const ORIGENS = ["correcao_do_dono", "dito_pelo_dono", "texto_de_terceiro", "observacao"] as const;

/**
 * O risco de review_entity_note (pacote 1, S4, 24/11/2026): APROVAR faz a nota entrar no contexto do assistente e pede o
 * "sim" mesmo com a ferramenta à vista (antes, só pela rede de segurança); REJEITAR só descarta e segue direto.
 *
 * TOTAL: executarChamadaDeTool (agent.ts) chama computeRisk fora de try, e uma exceção aqui derrubaria o turno. Só o
 * "reject" exato é low; qualquer outra coisa — "approve", decisão torta, argumento que não é objeto — devolve o risco
 * mais alto do caso. O risco DECLARADO continua low (premissa de agent-rede_test.ts e de perfil-operacao_test.ts).
 */
export function riscoDeRevisarNota(args: unknown): RiskLevel {
  try {
    if (args === null || typeof args !== "object" || Array.isArray(args)) return "medium";
    return (args as Record<string, unknown>).decision === "reject" ? "low" : "medium";
  } catch {
    return "medium";
  }
}

const DECISAO_INVALIDA = "decision deve ser approve ou reject.";

export const entityMemoryTools: ToolDef[] = [
  {
    name: "remember_about_entity",
    description:
      "Guarda uma observação sobre um CLIENTE, ATIVO ou FORNECEDOR — o tipo de coisa que o cadastro não registra: preferências, acordos, padrões de comportamento ('sempre pede 10% de desconto', 'só responde depois das 14h', 'o inversor desse barco já deu problema duas vezes'). A nota nasce como SUGERIDA e só passa a valer depois que o usuário aprovar. NÃO use para dado que já está no sistema (valor, status, data) — isso o banco já sabe.",
    input_schema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["client", "vessel", "supplier"], description: "Sobre o que é a nota." },
        entity_id: { type: "string", description: "UUID do cliente, ativo ou fornecedor." },
        title: { type: "string", description: "Resumo curto (ex.: 'Costuma pedir desconto')." },
        body: { type: "string", description: "A observação em si, com o contexto que a torna útil." },
        topic: { type: "string", description: "Assunto opcional para agrupar (ex.: 'negociação', 'manutenção')." },
        confidence: { type: "string", enum: ["low", "medium", "high"], description: "Quão seguro você está (padrão medium)." },
        from_user: { type: "boolean", description: "true se foi o próprio usuário que ditou a informação (registra a origem como humana)." },
        origem: { type: "string", enum: [...ORIGENS], description: "De onde veio: correcao_do_dono (ele te corrigiu), dito_pelo_dono, texto_de_terceiro (mensagem, e-mail ou documento de outra pessoa) ou observacao." },
        o_que_eu_disse: { type: "string", description: "Só na correção: o que você tinha dito (ou suposto) de errado." },
      },
      required: ["scope", "entity_id", "title", "body"],
    },
    risk: "low",
    roles: NON_TECHNICIAN_ROLES,
    async execute(args, { sb, userId, settings }) {
      const scope = String(args.scope || "");
      if (!(ESCOPOS as readonly string[]).includes(scope)) return { error: "scope deve ser client, vessel ou supplier." };
      const coluna = colunaDaEntidade(scope)!;
      const modo = modoDaMemoria(settings);
      const origem = (ORIGENS as readonly string[]).includes(String(args.origem)) ? String(args.origem) : null;
      const title = String(args.title).slice(0, 200);
      const body = String(args.body).slice(0, 2000);

      // Item 9, chave 'on': telefone, valor, documento… é dado do cadastro, não nota (nota velha vira mentira).
      if (modo === "on") {
        const dado = dadoEstruturadoNoTexto(`${title}\n${body}`);
        if (dado) {
          return { error: `A nota traz ${dado}: isso é dado do cadastro, não nota. Corrija o cadastro (ou anote só o conhecimento, sem o ${dado}).` };
        }
      }

      // Confere que a entidade existe — nota órfã é ruído.
      const tabela = scope === "client" ? "clients" : scope === "vessel" ? "vessels" : "suppliers";
      const { data: ent } = await sb.from(tabela).select("id, name").eq("id", args.entity_id).maybeSingle();
      if (!ent) return { error: `Não encontrei esse ${scope === "client" ? "cliente" : scope === "vessel" ? "ativo" : "fornecedor"}.` };

      // Item 9, chave 'on': a mesma nota (mesma entidade, mesmo texto) já existe e não foi recusada → não duplica.
      if (modo === "on") {
        const { data: parecidas } = await sb.from("ai_operator_memory_notes").select("id, numero, body, verification_status")
          .eq(coluna, args.entity_id).neq("verification_status", "rejected").limit(50);
        const normal = (t: unknown) => String(t ?? "").toLowerCase().replace(/\s+/g, " ").trim();
        const igual = ((parecidas as any[]) || []).find((n) => normal(n.body) === normal(body));
        if (igual) {
          return {
            ok: true, note_id: igual.id, numero: igual.numero, sobre: ent.name, ja_existia: true,
            status: igual.verification_status === "verified" ? "já aprovada" : "já pendente",
          };
        }
      }

      const { data, error } = await sb
        .from("ai_operator_memory_notes")
        .insert({
          scope,
          [coluna]: args.entity_id,
          title,
          body,
          // `topic` é NOT NULL no schema — quando o usuário não classifica, cai em "geral"
          // em vez de estourar a inserção.
          topic: (args.topic && String(args.topic).trim()) || "geral",
          confidence: args.confidence || "medium",
          source: args.from_user || origem === "correcao_do_dono" || origem === "dito_pelo_dono" ? "human" : "ai",
          verification_status: "candidate", // nasce sugerida — nunca como verdade
          created_by: userId ?? null,
          ...(modo !== "off" && origem ? { source_reference: origem } : {}),
        })
        .select(modo === "off" ? "id, title" : "id, title, numero")
        .single();
      if (error) throw error;

      // Item 9: a correção do dono fica registrada (o que eu disse × o que vale) em ai_correction_patterns, que até aqui
      // ninguém gravava. Melhor esforço: a falha não derruba a nota.
      if (modo !== "off" && origem === "correcao_do_dono") {
        try {
          await sb.from("ai_correction_patterns").insert({
            correction_type: "memoria",
            context: `Nota sobre ${ent.name}`.slice(0, 300),
            original_value: args.o_que_eu_disse ? String(args.o_que_eu_disse).slice(0, 1000) : null,
            corrected_value: body,
            lesson_learned: title,
            entity_type: scope,
            entity_id: args.entity_id,
            client_id: scope === "client" ? args.entity_id : null,
            operator_user_id: userId ?? null,
            scope: scope === "client" ? "client" : "global",
            metadata: { note_id: data.id, numero: data.numero ?? null },
          });
        } catch { /* só o registro da correção */ }
      }

      if (modo === "on") {
        return {
          ok: true,
          note_id: data.id,
          numero: data.numero,
          sobre: ent.name,
          status: "pendente",
          aviso: `Anotei como PENDENTE (#${data.numero}). Só passa a valer (e a entrar no resumo do cliente) depois que você aprovar.`,
        };
      }
      return {
        ok: true,
        note_id: data.id,
        sobre: ent.name,
        status: "sugerida",
        aviso: "Anotei como SUGESTÃO. Ela só passa a influenciar minhas respostas depois que você aprovar (review_entity_note).",
      };
    },
  },
  {
    name: "list_entity_notes",
    description:
      "Lista o que já foi anotado sobre um cliente, ativo ou fornecedor — separando o que está aprovado do que ainda é sugestão aguardando sua decisão. Use para 'o que você sabe sobre o João?' ou antes de aprovar/rejeitar.",
    input_schema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["client", "vessel", "supplier"] },
        entity_id: { type: "string", description: "UUID da entidade." },
      },
      required: ["scope", "entity_id"],
    },
    risk: "low",
    roles: NON_TECHNICIAN_ROLES,
    async execute(args, { sb, settings }) {
      const coluna = colunaDaEntidade(String(args.scope));
      if (!coluna) return { error: "scope deve ser client, vessel ou supplier." };
      const comNumero = memoriaLigada(settings); // item 9: o número para aprovar pelo WhatsApp

      const { data, error } = await sb
        .from("ai_operator_memory_notes")
        .select(`id, title, body, topic, confidence, source, verification_status, created_at${comNumero ? ", numero" : ""}`)
        .eq(coluna, args.entity_id)
        .neq("verification_status", "rejected")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;

      const linhas = ((data as any[]) || []).map((n) => ({
        note_id: n.id, ...(comNumero ? { numero: n.numero } : {}), titulo: n.title, nota: n.body, assunto: n.topic,
        confianca: n.confidence, origem: n.source === "human" ? "você me disse" : "eu observei",
        quando: n.created_at,
      }));
      return {
        aprovadas: linhas.filter((_, i) => (data as any[])[i].verification_status === "verified"),
        aguardando_sua_aprovacao: linhas.filter((_, i) => (data as any[])[i].verification_status === "candidate"),
        nota: "Só as aprovadas entram no meu contexto automaticamente.",
      };
    },
  },
  {
    name: "review_entity_note",
    description:
      "APROVA ou REJEITA uma observação sugerida. Só chame quando o usuário disser explicitamente o que fazer ('pode guardar', 'isso está errado, apaga'). NUNCA aprove por conta própria — quem decide o que eu lembro é o dono.",
    input_schema: {
      type: "object",
      properties: {
        note_id: { type: "string", description: "UUID da nota (de list_entity_notes)." },
        decision: { type: "string", enum: ["approve", "reject"], description: "approve = passa a valer; reject = descartada." },
      },
      required: ["note_id", "decision"],
    },
    risk: "low",
    // S4 (24/11/2026): aprovar pede o "sim"; rejeitar segue direto.
    computeRisk: riscoDeRevisarNota,
    roles: NON_TECHNICIAN_ROLES,
    // Decisão que a execução recusaria não vira cartão: recusa antes de a pendência nascer.
    preValidar(args) {
      const decisao = String(args?.decision);
      return decisao === "approve" || decisao === "reject" ? null : { error: DECISAO_INVALIDA };
    },
    async execute(args, { sb, admin, userId, settings }) {
      const decisao = String(args.decision);
      if (decisao !== "approve" && decisao !== "reject") return { error: DECISAO_INVALIDA };

      const { data: nota } = await sb
        .from("ai_operator_memory_notes")
        .select("id, title, verification_status, client_id, vessel_id")
        .eq("id", args.note_id)
        .maybeSingle();
      if (!nota) return { error: "Nota não encontrada." };

      const agora = new Date().toISOString();
      const patch = decisao === "approve"
        ? { verification_status: "verified", verified_by: userId ?? null, verified_at: agora }
        : { verification_status: "rejected", rejected_by: userId ?? null, rejected_at: agora };

      const { error } = await sb.from("ai_operator_memory_notes").update(patch).eq("id", nota.id);
      if (error) throw error;

      // Item 9: o resumo do cliente da nota é refeito pelo PC (assíncrono; nunca lança). 'off' = nada.
      if (memoriaAtiva(settings)) {
        const cliente = await clienteDaNota(admin, nota);
        if (cliente) await manterResumoDoCliente(admin, cliente, settings);
      }

      return {
        ok: true,
        nota: nota.title,
        resultado: decisao === "approve" ? "aprovada — passa a valer nas próximas conversas" : "rejeitada — descartada",
      };
    },
  },
  // ── Item 9 (17/12/2026): aprovar/recusar várias notas de uma vez, pelo número. Só com memoria_cliente = 'on'. ──
  {
    name: "listar_notas_para_aprovar",
    description:
      "Lista as notas sobre clientes, barcos e fornecedores que esperam o OK do dono (correções dele, o que ele contou, o que observei, o que tirei de mensagem de terceiro), com o NÚMERO de cada uma. Use para 'notas para aprovar'. Mostre numerado: #N · de quem · a nota · origem.",
    input_schema: {
      type: "object",
      properties: { limite: { type: "number", description: "Quantas mostrar (padrão 15, teto 30)." } },
    },
    risk: "low",
    roles: ["admin"],
    ligadaPor: memoriaLigada,
    async execute(args, { admin }) {
      const r = await listarPendentes(admin, Number(args?.limite) || 15);
      return {
        total: r.total,
        notas: r.linhas,
        ...(r.total > r.linhas.length ? { faltam: r.total - r.linhas.length } : {}),
        como_decidir: r.total
          ? "O dono responde com os números ('aprova 12 e 15, recusa 13', 'aprova todas'): chame revisar_notas UMA vez, com as listas aprovar e recusar."
          : "Nenhuma nota esperando.",
      };
    },
  },
  {
    name: "revisar_notas",
    description:
      "APROVA e/ou RECUSA várias notas de uma vez, pelos NÚMEROS que o dono disser ('aprova 12 e 15, recusa 13'). Aprovada passa a valer nas conversas e entra no resumo do cliente; recusada é descartada. Só com a decisão dita pelo dono — nunca aprove por conta própria.",
    input_schema: {
      type: "object",
      properties: {
        aprovar: { type: "array", items: { type: "integer" }, description: "Números das notas a aprovar." },
        recusar: { type: "array", items: { type: "integer" }, description: "Números das notas a recusar." },
      },
    },
    // Aprovar é o portão humano da memória: pede o "sim" com o texto de cada nota. Só recusar segue direto.
    risk: "medium",
    computeRisk: riscoDeRevisarNotas,
    roles: ["admin"],
    ligadaPor: memoriaLigada,
    preValidar(args) {
      const p = pedidoDeRevisao(args);
      return p.erro ? { error: p.erro } : null;
    },
    async execute(args, { admin, userId, settings }) {
      return await revisarNotas(admin, args, { userId: userId ?? null, settings });
    },
  },
];

// Conexão remota dos equipamentos pelo assistente e pelo conector da HBR no Claude (04/12/2026, pedido do dono:
// "vamos implementar o mais fácil, sem a necessidade de PIN ou Face ID, depois seguimos").
//
// O Pi do painel Victron (agente hbr-remoto) chama a edge equipamento-remoto de minuto em minuto. Daqui só se LÊ o que
// ele mandou e se ENFILEIRA uma ação para ele pegar na próxima chamada:
//  · listar_equipamentos_remotos     lista os equipamentos, quem está no ar e o resumo do estado.        (leitura)
//  · consultar_estado_do_equipamento o último estado completo, os erros recentes e as últimas ações.     (leitura)
//  · pedir_acao_ao_equipamento       enfileira uma ação da lista fechada ou um script avulso.
//        status / erros / logs = leitura, roda direto; recarregar_painel / reiniciar / atualizar / script = pede o "sim"
//        (no conector, a frase escrita; sem PIN nesta versão, por decisão do dono).
//  · resultado_da_acao_remota        a saída e o código de retorno de uma ação.                          (leitura)
//
// Só administrador. Escrita pela service role (RLS fecha a tabela para todo o resto). Tudo fica em acoes_remotas: quem
// pediu, quando, o quê, a entrega e a saída. Migration 20270306110000.
import { blockTechnician, type ToolCtx, type ToolDef } from "./registry.ts";
import {
  hashDaAcao, noAr, PRAZOS, TIPOS, TIPOS_DE_LEITURA, type TipoDeAcao, validarAcao,
} from "../../remoto/acoes.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALIDADE_MS = 24 * 3600 * 1000;
const SAIDA_NA_RESPOSTA = 20_000;

interface EquipamentoLido {
  id: string;
  nome: string;
  cliente: string | null;
  ativo: boolean;
  ultimo_contato_em: string | null;
  status_remoto: Record<string, unknown> | null;
  status_em: string | null;
  agente_versao: string | null;
}

const CAMPOS_EQ = "id, nome, cliente, ativo, ultimo_contato_em, status_remoto, status_em, agente_versao";

function semAcesso(ctx: ToolCtx): { error: string } | null {
  const b = blockTechnician(ctx);
  if (b) return b;
  if (ctx.userRole !== "admin") return { error: "Apenas administrador." };
  return null;
}

const msg = (e: { message?: string } | null) => e?.message ?? "erro desconhecido";

/** O equipamento pelo id ou por parte do nome/cliente. Mais de um → as opções. */
export async function acharEquipamento(
  ctx: ToolCtx, dito: unknown,
): Promise<{ equipamento: EquipamentoLido } | { error: string; opcoes?: string[] }> {
  const termo = typeof dito === "string" ? dito.trim() : "";
  const q = ctx.admin.from("equipamentos_de_ajuda").select(CAMPOS_EQ).eq("ativo", true);
  if (UUID.test(termo)) {
    const { data, error } = await q.eq("id", termo).maybeSingle();
    if (error) return { error: `Não consegui ler o equipamento (${msg(error)}).` };
    return data ? { equipamento: data as EquipamentoLido } : { error: "Equipamento não encontrado ou desativado." };
  }
  const { data, error } = await q.order("nome").limit(50);
  if (error) return { error: `Não consegui ler os equipamentos (${msg(error)}). Diga que a consulta falhou.` };
  const todos = (data ?? []) as EquipamentoLido[];
  const n = termo.toLowerCase();
  const achados = n ? todos.filter((e) => `${e.nome} ${e.cliente ?? ""}`.toLowerCase().includes(n)) : todos;
  if (achados.length === 1) return { equipamento: achados[0] };
  if (achados.length === 0) return { error: `Nenhum equipamento ativo com "${termo}".`, opcoes: todos.map((e) => e.nome) };
  return { error: "Mais de um equipamento: diga qual.", opcoes: achados.map((e) => `${e.nome} (${e.id})`) };
}

/** O resumo do estado em poucas chaves (o estado inteiro vem em consultar_estado_do_equipamento). */
export function resumoDoEstado(s: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!s) return null;
  const pega = (k: string) => (k in s ? s[k] : undefined);
  const erros = Array.isArray(s.erros_recentes) ? s.erros_recentes.length : undefined;
  return Object.fromEntries(Object.entries({
    painel_aberto: pega("kiosk_aberto"),
    servico_do_painel: pega("servico_painel"),
    cerbo: pega("cerbo"),
    internet: pega("internet"),
    wifi: pega("wifi"),
    temperatura_c: pega("temperatura_c"),
    alimentacao: pega("alimentacao"),
    disco: pega("disco"),
    memoria: pega("memoria"),
    ligado_ha_s: pega("uptime_s"),
    somente_leitura: pega("somente_leitura"),
    pedidos_de_ajuda_na_fila: pega("fila_ajuda"),
    erros_recentes: erros,
  }).filter(([, v]) => v !== undefined));
}

function linhaDaAcao(a: Record<string, unknown>) {
  const saida = typeof a.saida === "string" ? a.saida : "";
  return {
    acao_id: a.id, tipo: a.tipo, status: a.status, pedido_em: a.criado_em, concluido_em: a.concluido_em ?? null,
    codigo_saida: a.codigo_saida ?? null, motivo: a.motivo ?? null,
    saida_inicio: saida ? saida.slice(0, 300) : null, erro: a.erro ?? null,
  };
}

const PRA_QUE_SERVE = "status (estado completo agora), erros (erros do sistema nas últimas N horas), " +
  "logs (fonte: sistema, erros, painel, envio, remoto, kiosk; linhas), recarregar_painel (fecha e reabre o navegador do " +
  "painel), reiniciar (reinicia o Pi), atualizar (roda o instalador do repositório num commit fixo, conferido pelo sha256; " +
  "url, sha256, argumentos, reiniciar), script (comando ou script livre: script, interprete bash|sh|python3, como " +
  "root|usuario; roda uma vez com prazo e devolve a saída)";

export const equipamentosRemotosTools: ToolDef[] = [
  {
    name: "listar_equipamentos_remotos",
    description:
      "Lista os equipamentos da HBR instalados nos clientes (Raspberry Pi do painel Victron) que se conectam ao MarineFlow: " +
      "nome, cliente, se está no ar (chamou nos últimos 3 min), último contato, versão do agente e o resumo do último estado " +
      "(painel, Cerbo, internet, temperatura, disco, erros). Só leitura.",
    input_schema: { type: "object", properties: {} },
    risk: "low",
    roles: ["admin"],
    async execute(_args, ctx) {
      const neg = semAcesso(ctx);
      if (neg) return neg;
      const { data, error } = await ctx.admin.from("equipamentos_de_ajuda").select(CAMPOS_EQ).eq("ativo", true).order("nome");
      if (error) return { error: `Não consegui ler os equipamentos (${msg(error)}). Diga que a consulta falhou.` };
      const agora = new Date();
      return {
        equipamentos: ((data ?? []) as EquipamentoLido[]).map((e) => ({
          id: e.id, nome: e.nome, cliente: e.cliente, no_ar: noAr(e.ultimo_contato_em, agora),
          ultimo_contato_em: e.ultimo_contato_em, agente: e.agente_versao, estado_em: e.status_em,
          estado: resumoDoEstado(e.status_remoto),
        })),
        nota: "Sem ultimo_contato_em = o agente remoto ainda não foi instalado nesse Pi.",
      };
    },
  },
  {
    name: "consultar_estado_do_equipamento",
    description:
      "O último estado completo que o Pi mandou (versões instaladas, ligado há quanto tempo, disco, memória, temperatura, " +
      "alimentação, painel e Cerbo, Wi-Fi, erros recentes do sistema) e as últimas ações pedidas a ele com o resultado. " +
      "O estado completo chega a cada 5 min; para o de agora, peça a ação 'status'. Só leitura.",
    input_schema: {
      type: "object",
      properties: {
        equipamento: { type: "string", description: "id ou parte do nome/cliente (ex.: Nelson)" },
        acoes: { type: "integer", description: "quantas ações recentes listar (padrão 10, até 50)" },
      },
      required: ["equipamento"],
    },
    risk: "low",
    roles: ["admin"],
    async execute(args, ctx) {
      const neg = semAcesso(ctx);
      if (neg) return neg;
      const r = await acharEquipamento(ctx, args?.equipamento);
      if ("error" in r) return r;
      const e = r.equipamento;
      const n = Math.min(50, Math.max(1, Number.isInteger(args?.acoes) ? args.acoes : 10));
      const { data, error } = await ctx.admin.from("acoes_remotas")
        .select("id, tipo, status, criado_em, concluido_em, codigo_saida, motivo, saida, erro")
        .eq("equipamento_id", e.id).order("criado_em", { ascending: false }).limit(n);
      if (error) return { error: `Não consegui ler as ações (${msg(error)}).` };
      return {
        id: e.id, nome: e.nome, cliente: e.cliente, no_ar: noAr(e.ultimo_contato_em, new Date()),
        ultimo_contato_em: e.ultimo_contato_em, agente: e.agente_versao, estado_em: e.status_em,
        estado: e.status_remoto, acoes_recentes: (data ?? []).map(linhaDaAcao),
      };
    },
  },
  {
    name: "pedir_acao_ao_equipamento",
    description:
      "Manda uma ação ao Pi do cliente; ele pega na próxima chamada (até ~1 min se estiver no ar) e devolve a saída — " +
      "leia com resultado_da_acao_remota. Tipos: " + PRA_QUE_SERVE + ". status/erros/logs só leem e rodam direto; " +
      "recarregar_painel, reiniciar, atualizar e script mexem no Pi e pedem confirmação do dono. Se o Pi não pegar em 24 h, " +
      "a ação expira.",
    input_schema: {
      type: "object",
      properties: {
        equipamento: { type: "string", description: "id ou parte do nome/cliente (ex.: Nelson)" },
        tipo: { type: "string", enum: [...TIPOS] },
        parametros: { type: "object", description: "os parâmetros do tipo (ver a descrição)" },
        tempo_limite_s: { type: "integer", description: "prazo para rodar, em segundos (script até 1800)" },
        motivo: { type: "string", description: "por que, em uma frase (vai para o registro)" },
      },
      required: ["equipamento", "tipo"],
    },
    risk: "medium",
    computeRisk: (args) => (TIPOS_DE_LEITURA.has(args?.tipo as TipoDeAcao) ? "low" : "medium"),
    roles: ["admin"],
    preValidar(args, ctx) {
      const neg = semAcesso(ctx);
      if (neg) return neg;
      const v = validarAcao(args?.tipo, args?.parametros, args?.tempo_limite_s);
      return v.ok ? null : { error: `Ação recusada: ${v.erro}.` };
    },
    async execute(args, ctx) {
      const neg = semAcesso(ctx);
      if (neg) return neg;
      const v = validarAcao(args?.tipo, args?.parametros, args?.tempo_limite_s);
      if (!v.ok) return { error: `Ação recusada: ${v.erro}.` };
      const r = await acharEquipamento(ctx, args?.equipamento);
      if ("error" in r) return r;
      const e = r.equipamento;
      const id = crypto.randomUUID();
      const expiraEmS = Math.floor((Date.now() + VALIDADE_MS) / 1000);
      const conteudo = await hashDaAcao({
        equipamentoId: e.id, acaoId: id, tipo: v.tipo, parametros: v.parametros, tempoLimiteS: v.tempoLimiteS, expiraEmS,
      });
      const motivo = typeof args?.motivo === "string" && args.motivo.trim() ? args.motivo.trim().slice(0, 500) : null;
      const { error } = await ctx.admin.from("acoes_remotas").insert({
        id, equipamento_id: e.id, tipo: v.tipo, parametros: v.parametros, tempo_limite_s: v.tempoLimiteS, motivo,
        pedido_por: `assistente:${ctx.userId}`, canal: ctx.canal ?? "whatsapp",
        expira_em: new Date(expiraEmS * 1000).toISOString(), conteudo_sha256: conteudo,
      });
      if (error) return { error: `Não consegui registrar a ação (${msg(error)}). Nada foi mandado ao Pi.` };
      const ar = noAr(e.ultimo_contato_em, new Date());
      return {
        acao_id: id, equipamento: e.nome, tipo: v.tipo, status: "pendente", tempo_limite_s: v.tempoLimiteS,
        quando: ar
          ? "O Pi está no ar: deve pegar em até ~1 minuto. Leia a saída com resultado_da_acao_remota."
          : "O Pi não está no ar agora (sem contato nos últimos 3 min): a ação espera até 24 h e roda quando ele voltar.",
        prazo_maximo_s: PRAZOS[v.tipo].maximo,
      };
    },
  },
  {
    name: "resultado_da_acao_remota",
    description:
      "O resultado de uma ação mandada ao Pi: status (pendente, entregue = rodando, concluida, falhou, recusada, expirada, " +
      "sem_resposta), código de retorno, saída (até 20 mil caracteres aqui; a inteira fica no registro), erro e duração. " +
      "Só leitura.",
    input_schema: {
      type: "object",
      properties: { acao_id: { type: "string" } },
      required: ["acao_id"],
    },
    risk: "low",
    roles: ["admin"],
    async execute(args, ctx) {
      const neg = semAcesso(ctx);
      if (neg) return neg;
      const id = typeof args?.acao_id === "string" ? args.acao_id.trim() : "";
      if (!UUID.test(id)) return { error: "acao_id inválido." };
      const { data, error } = await ctx.admin.from("acoes_remotas")
        .select("id, tipo, parametros, status, motivo, pedido_por, criado_em, entregue_em, iniciado_em, concluido_em, " +
          "codigo_saida, saida, saida_cortada, duracao_ms, erro, equipamentos_de_ajuda(nome)")
        .eq("id", id).maybeSingle();
      if (error) return { error: `Não consegui ler a ação (${msg(error)}). Diga que a consulta falhou.` };
      if (!data) return { error: "Ação não encontrada." };
      const saida = typeof data.saida === "string" ? data.saida : null;
      const espera = data.status === "pendente"
        ? "Ainda não foi pega pelo Pi."
        : data.status === "entregue" ? "O Pi pegou e está rodando (ou não mandou o resultado ainda)." : null;
      return {
        acao_id: data.id, equipamento: data.equipamentos_de_ajuda?.nome ?? null, tipo: data.tipo, status: data.status,
        situacao: espera, motivo: data.motivo, pedido_por: data.pedido_por, pedido_em: data.criado_em,
        entregue_em: data.entregue_em, concluido_em: data.concluido_em, codigo_saida: data.codigo_saida,
        duracao_ms: data.duracao_ms, erro: data.erro,
        saida: saida && saida.length > SAIDA_NA_RESPOSTA ? saida.slice(-SAIDA_NA_RESPOSTA) : saida,
        saida_cortada: Boolean(data.saida_cortada) || (saida !== null && saida.length > SAIDA_NA_RESPOSTA),
        nota_da_saida: saida && saida.length > SAIDA_NA_RESPOSTA ? "Mostrando o FIM da saída (as últimas 20 mil letras)." : null,
      };
    },
  },
];

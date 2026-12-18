// A rodada do resumo do grupo (FASE 1, 18/12/2026). O cron chama a cada 10 min das 18h às 20h59 de Brasília.
//
// Por grupo liberado, no dia de hoje (Brasília):
//   · já resumido (sombra ou enviado): nada;
//   · pedido no PC: se a resposta chegou, limpa, monta o texto e — só com whatsapp_grupo_resumo = 'ligado' — põe na fila
//     para o PRIVADO do dono (donoDoWhatsApp; nunca o grupo). Em 'sombra' só guarda. Falhou/venceu: marca e tenta de
//     novo na próxima rodada (até 3 vezes);
//   · sem pedido: junta as mensagens desde o último resumo (no máximo 36 h; o primeiro começa à meia-noite). Sem
//     mensagem, não faz nada — nem pedido, nem linha, nem aviso. Com mensagem e o PC de pé, pede ao Claude do PC
//     (ai_jobs, provider claude-local, perfil 'text', sem reserva). Nunca OpenRouter.
// Lista vazia ou chave 'desligado' (ou ausente): volta sem ler nada.

import { assinanteParaPedir, ErroDoPc, linhaDoPedidoAoPc, resultadoDoJob } from "../_shared/ai/no-pc.ts";
import { maxDisponivel } from "../_shared/ai/max/claude-max.ts";
import { donoDoWhatsApp } from "../_shared/whatsapp/dono.ts";
import { gruposPermitidos } from "../_shared/whatsapp/grupo/ler.ts";
import { CHAVE_GRUPOS_PERMITIDOS } from "../_shared/whatsapp/grupo/ouvir.ts";
import {
  diaEmBrasilia, type Escondedor, escondedor, FERRAMENTA_DO_RESUMO, limparSaida, linhasDasMensagens, type MensagemDoDia,
  nomesParaEsconder, pedidoDoResumo, type SaidaDoModelo, textoDoResumo, TIPO_DO_JOB,
} from "./resumo.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export const CHAVE_DO_RESUMO = "whatsapp_grupo_resumo";
export type ModoDoResumo = "desligado" | "sombra" | "ligado";

const ESPERA_DO_PC_MS = 20 * 60_000;
const MAX_TENTATIVAS = 3;
const JANELA_MAX_MS = 36 * 3600_000;
const BRT_MS = 3 * 3600_000;

export function modoDoResumo(v: unknown): ModoDoResumo {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "ligado" || s === "sombra" ? s : "desligado";
}

/** Meia-noite de Brasília do dia (AAAA-MM-DD), em ISO. */
export function inicioDoDia(dia: string): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + BRT_MS).toISOString();
}

/** De onde começa a janela: o fim do último resumo feito, se recente; senão a meia-noite de hoje. */
export function inicioDaJanela(ultimoAte: string | null | undefined, dia: string, agora: Date): string {
  const meiaNoite = inicioDoDia(dia);
  const ultimo = ultimoAte ? Date.parse(ultimoAte) : NaN;
  if (Number.isFinite(ultimo) && agora.getTime() - ultimo <= JANELA_MAX_MS && ultimo < agora.getTime()) {
    return new Date(ultimo).toISOString();
  }
  return meiaNoite;
}

export interface DepsDaRodada {
  agora?: () => Date;
  /** O PC está de pé? (padrão: ai_claude_max_disponivel) */
  disponivel?: () => Promise<boolean>;
}

export interface ResultadoDaRodada {
  ok: boolean;
  modo: ModoDoResumo;
  grupos: Array<{ jid: string; acao: string }>;
  erros: string[];
}

interface LinhaDoResumo {
  dia: string;
  grupo_jid: string;
  status: string;
  job_id: string | null;
  tentativas: number;
  mensagens: number;
  atualizado_em: string;
}

export async function rodada(admin: Db, deps: DepsDaRodada = {}): Promise<ResultadoDaRodada> {
  const agora = (deps.agora ?? (() => new Date()))();
  const r: ResultadoDaRodada = { ok: true, modo: "desligado", grupos: [], erros: [] };

  const { data: chaves, error: eChaves } = await admin.from("app_settings").select("key, value")
    .in("key", [CHAVE_DO_RESUMO, CHAVE_GRUPOS_PERMITIDOS]);
  if (eChaves) return { ...r, ok: false, erros: [`app_settings: ${eChaves.message}`] };
  const valores = Object.fromEntries(((chaves ?? []) as Array<{ key: string; value: unknown }>).map((c) => [c.key, c.value]));
  r.modo = modoDoResumo(valores[CHAVE_DO_RESUMO]);
  const grupos = gruposPermitidos(valores[CHAVE_GRUPOS_PERMITIDOS]);
  if (r.modo === "desligado" || !grupos.length) return r;

  const dia = diaEmBrasilia(agora);
  let esc: Escondedor | null = null;
  const oEscondedor = async (): Promise<Escondedor> => {
    if (esc) return esc;
    const [{ data: clientes }, { data: barcos }] = await Promise.all([
      admin.from("clients").select("name, display_name").limit(20000),
      admin.from("vessels").select("name").limit(20000),
    ]);
    esc = escondedor(nomesParaEsconder(clientes ?? [], barcos ?? []));
    return esc;
  };

  for (const jid of grupos) {
    try {
      r.grupos.push({ jid, acao: await umGrupo(admin, jid, dia, agora, r.modo, oEscondedor, deps) });
    } catch (e) {
      r.ok = false;
      r.erros.push(`${jid}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return r;
}

async function umGrupo(
  admin: Db, jid: string, dia: string, agora: Date, modo: ModoDoResumo, oEscondedor: () => Promise<Escondedor>,
  deps: DepsDaRodada,
): Promise<string> {
  const { data: linha, error } = await admin.from("whatsapp_grupo_resumos")
    .select("dia, grupo_jid, status, job_id, tentativas, mensagens, atualizado_em")
    .eq("dia", dia).eq("grupo_jid", jid).maybeSingle();
  if (error) throw new Error(`resumos: ${error.message}`);
  const l = linha as LinhaDoResumo | null;

  if (l && (l.status === "sombra" || l.status === "enviado")) return "ja_feito";
  if (l?.status === "pedido" && l.job_id) return await colher(admin, l, jid, dia, agora, modo, oEscondedor);
  if (l?.status === "falhou" && l.tentativas >= MAX_TENTATIVAS) return "desistiu";
  return await pedir(admin, l, jid, dia, agora, oEscondedor, deps);
}

async function pedir(
  admin: Db, l: LinhaDoResumo | null, jid: string, dia: string, agora: Date, oEscondedor: () => Promise<Escondedor>,
  deps: DepsDaRodada,
): Promise<string> {
  const { data: ultimo } = await admin.from("whatsapp_grupo_resumos").select("ate")
    .eq("grupo_jid", jid).in("status", ["sombra", "enviado"]).order("ate", { ascending: false }).limit(1).maybeSingle();
  const de = inicioDaJanela((ultimo as { ate?: string } | null)?.ate, dia, agora);
  const ate = agora.toISOString();

  const { data: msgs, error } = await admin.from("whatsapp_grupo_mensagens")
    .select("ocorreu_em, do_numero_da_hbr, autor_telefone, autor_nome, tipo, texto")
    .eq("grupo_jid", jid).gte("ocorreu_em", de).lt("ocorreu_em", ate)
    .order("ocorreu_em", { ascending: true }).limit(1500);
  if (error) throw new Error(`mensagens: ${error.message}`);
  const lista = (msgs ?? []) as MensagemDoDia[];
  if (!lista.length) return "sem_mensagens";

  const disponivel = deps.disponivel ?? (() => maxDisponivel(admin));
  if (!(await disponivel())) return "pc_fora";

  const { data: equipe } = await admin.from("app_users").select("phone_normalized, full_name")
    .eq("active", true).not("phone_normalized", "is", null);
  const nomes = new Map<string, string>();
  for (const u of (equipe ?? []) as Array<{ phone_normalized?: string; full_name?: string }>) {
    const primeiro = String(u.full_name ?? "").trim().split(/\s+/)[0];
    if (u.phone_normalized && primeiro) nomes.set(String(u.phone_normalized), primeiro);
  }

  const linhas = linhasDasMensagens(lista, nomes, await oEscondedor());
  let jobId: string;
  try {
    const assinante = await assinanteParaPedir(admin);
    const pedido = linhaDoPedidoAoPc(pedidoDoResumo(linhas, dia), {
      tipo: TIPO_DO_JOB, esperaMs: ESPERA_DO_PC_MS, prioridade: 30, assinante, agora: agora.getTime(),
    });
    pedido.metadata = { ...(pedido.metadata as Record<string, unknown>), grupo_jid: jid, dia };
    const { data, error: eJob } = await admin.from("ai_jobs").insert(pedido).select("id").single();
    if (eJob || !data?.id) throw new Error(`ai_jobs: ${eJob?.message ?? "sem id"}`);
    jobId = String(data.id);
  } catch (e) {
    const classe = e instanceof ErroDoPc ? e.classe : e instanceof Error ? e.message : String(e);
    await gravarLinha(admin, { dia, grupo_jid: jid, de, ate, mensagens: lista.length, status: "falhou", erro: classe.slice(0, 300), tentativas: (l?.tentativas ?? 0) + 1 });
    return "falhou";
  }
  await gravarLinha(admin, {
    dia, grupo_jid: jid, de, ate, mensagens: lista.length, status: "pedido", job_id: jobId, erro: null,
    tentativas: (l?.tentativas ?? 0) + 1,
  });
  return "pedido";
}

async function colher(
  admin: Db, l: LinhaDoResumo, jid: string, dia: string, agora: Date, modo: ModoDoResumo,
  oEscondedor: () => Promise<Escondedor>,
): Promise<string> {
  const { data: job } = await admin.from("ai_jobs").select("status, error_code, response").eq("id", l.job_id).maybeSingle();
  let saida: SaidaDoModelo | null = null;
  try {
    const res = job ? resultadoDoJob(job, FERRAMENTA_DO_RESUMO) : null;
    if (!res) {
      const venceu = agora.getTime() - Date.parse(l.atualizado_em) > ESPERA_DO_PC_MS + 5 * 60_000;
      if (!venceu) return "esperando";
      await atualizar(admin, dia, jid, { status: "falhou", erro: "o PC não respondeu no prazo" });
      return "falhou";
    }
    const bloco = res.content[0];
    saida = bloco?.type === "tool_use" ? (bloco.input as SaidaDoModelo) : null;
  } catch (e) {
    const classe = e instanceof ErroDoPc ? e.classe : "resposta inválida";
    await atualizar(admin, dia, jid, { status: "falhou", erro: classe.slice(0, 300) });
    return "falhou";
  }

  const { data: g } = await admin.from("whatsapp_grupos_vistos").select("nome").eq("jid", jid).maybeSingle();
  const limpo = limparSaida(saida, await oEscondedor());
  const texto = textoDoResumo(limpo, { grupo: (g as { nome?: string } | null)?.nome ?? "", dia, mensagens: l.mensagens });

  if (modo !== "ligado") {
    await atualizar(admin, dia, jid, { status: "sombra", texto, itens_tirados: limpo.tirados, erro: null });
    return "sombra";
  }
  const dono = await donoDoWhatsApp(admin);
  if (!dono || !/^\d{10,15}$/.test(dono.phone)) {
    await atualizar(admin, dia, jid, { status: "sombra", texto, itens_tirados: limpo.tirados, erro: "sem dono com telefone" });
    return "sombra_sem_dono";
  }
  // O privado do dono — nunca o grupo (o JID do grupo não passa no teste acima e não é usado aqui).
  const { error } = await admin.from("whatsapp_send_queue").insert({
    phone_normalized: dono.phone, message: texto, source: "grupo_resumo", priority: 3,
    dedupe_key: `grupo-resumo:${jid}:${dia}`,
  });
  if (error && (error as { code?: string }).code !== "23505") throw new Error(`fila: ${error.message}`);
  await atualizar(admin, dia, jid, {
    status: "enviado", texto, itens_tirados: limpo.tirados, erro: null, enviado_em: agora.toISOString(),
  });
  return "enviado";
}

async function gravarLinha(admin: Db, v: Record<string, unknown>) {
  const { error } = await admin.from("whatsapp_grupo_resumos")
    .upsert({ ...v, atualizado_em: new Date().toISOString() }, { onConflict: "dia,grupo_jid" });
  if (error) throw new Error(`resumos: ${error.message}`);
}

async function atualizar(admin: Db, dia: string, jid: string, v: Record<string, unknown>) {
  const { error } = await admin.from("whatsapp_grupo_resumos")
    .update({ ...v, atualizado_em: new Date().toISOString() }).eq("dia", dia).eq("grupo_jid", jid);
  if (error) throw new Error(`resumos: ${error.message}`);
}

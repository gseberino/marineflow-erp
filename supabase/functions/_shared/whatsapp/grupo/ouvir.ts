// Grupo do WhatsApp — FASE 1, só ouvir (18/12/2026; migration 20270318400000).
//
// O que o webhook faz com uma mensagem de grupo, e SÓ isto:
//   · grupo fora da lista (app_settings.whatsapp_grupos_permitidos; vazia = todos fora, o padrão): descarta como sempre
//     descartou, com a mesma resposta ({ ok, ignored: "system_or_group" }). Do grupo guarda só o JID e o nome (sem
//     conteúdo, sem autor), para o dono escolher qual liberar — whatsapp_grupos_vistos;
//   · grupo da lista: grava a mensagem em whatsapp_grupo_mensagens (grupo, autor, nome, texto, referência da foto) e
//     PARA. Não chama o ai-agent, não transcreve, não responde, não reage, não marca como lida, não entra em
//     whatsapp_messages (nada do 1:1 — conversas, busca de pessoas, lembretes, contexto do assistente — enxerga o grupo).
//     A mensagem que sai do número da HBR no grupo também é só dado.
//
// As dependências entram por parâmetro de propósito: o tipo DepsDeOuvir não tem como chamar o assistente nem mandar
// mensagem, e o teste prova que nenhum outro caminho é tocado.

import { gruposPermitidos, jidDoGrupo, lerMensagemDeGrupo, type MensagemDeGrupo } from "./ler.ts";

export const CHAVE_GRUPOS_PERMITIDOS = "whatsapp_grupos_permitidos";
export const CHAVE_ANOTAR_DESCONHECIDOS = "whatsapp_grupos_anotar_desconhecidos";

/** A resposta de hoje para grupo — a mesma, para o grupo fora da lista nada mudar nem para quem lê a resposta. */
export const RESPOSTA_DESCARTADO = { ok: true, ignored: "system_or_group" } as const;

export interface ConfigDoGrupo {
  permitidos: string[];
  /** Guardar JID e nome dos grupos fora da lista (a migration cria 'sim'; chave ausente = não). */
  anotarDesconhecidos: boolean;
}

export interface DepsDeOuvir {
  config(): Promise<ConfigDoGrupo>;
  /** Anota que o grupo foi visto (sem conteúdo). Devolve se é hora de buscar o nome dele. */
  grupoVisto(jid: string): Promise<{ buscarNome: boolean }>;
  /** Grava a mensagem do grupo permitido. "repetida" = o mesmo id já estava gravado. */
  gravar(m: MensagemDeGrupo, bruto: Record<string, unknown>): Promise<"gravada" | "repetida">;
  /** Busca o nome do grupo e o guarda (leitura na Evolution; não fala no grupo). Nunca lança. */
  buscarNome(jid: string): Promise<void>;
  /** Roda depois da resposta (waitUntil). Sem ele, espera. */
  noFundo?(p: Promise<unknown>): void;
}

export type ResultadoDoGrupo =
  | typeof RESPOSTA_DESCARTADO
  | { ok: true; grupo: "gravada" | "repetida" | "sem_conteudo" };

/**
 * A config a partir das linhas de app_settings (pura). Chave ausente = como antes da migration: lista vazia e nada
 * anotado (o webhook publicado antes da migration não grava nada nem chama função que ainda não existe).
 */
export function configDasChaves(valores: Record<string, unknown>): ConfigDoGrupo {
  const anotar = String(valores[CHAVE_ANOTAR_DESCONHECIDOS] ?? "").trim().toLowerCase();
  return {
    permitidos: gruposPermitidos(valores[CHAVE_GRUPOS_PERMITIDOS]),
    anotarDesconhecidos: ["sim", "on", "true", "ligado", "1"].includes(anotar),
  };
}

/**
 * Trata um evento que JÁ se sabe ser de grupo (jidDoGrupo(payload) !== null). Nunca lança: falha de banco vira log e a
 * mesma resposta de descarte (o grupo nunca pode cair no caminho do 1:1).
 */
export async function ouvirGrupo(payload: unknown, deps: DepsDeOuvir): Promise<ResultadoDoGrupo> {
  const jid = jidDoGrupo(payload);
  if (!jid) return RESPOSTA_DESCARTADO;
  const fundo = (p: Promise<unknown>) => {
    const seguro = p.catch((e) => console.error("[grupo] fundo:", e instanceof Error ? e.message : e));
    if (deps.noFundo) deps.noFundo(seguro);
    return seguro;
  };
  try {
    const cfg = await deps.config();
    const permitido = cfg.permitidos.includes(jid);
    if (!permitido && !cfg.anotarDesconhecidos) return RESPOSTA_DESCARTADO;

    const visto = await deps.grupoVisto(jid);
    if (visto.buscarNome) {
      const p = fundo(deps.buscarNome(jid));
      if (!deps.noFundo) await p;
    }
    if (!permitido) return RESPOSTA_DESCARTADO;

    const m = lerMensagemDeGrupo(payload);
    if (!m) return { ok: true, grupo: "sem_conteudo" };
    const data = ((payload as Record<string, unknown>)["data"] ?? {}) as Record<string, unknown>;
    return { ok: true, grupo: await deps.gravar(m, data) };
  } catch (e) {
    console.error("[grupo] não gravou:", e instanceof Error ? e.message : e);
    return RESPOSTA_DESCARTADO;
  }
}

// ─── As dependências de verdade (banco + leitura do nome na Evolution) ────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
type Db = any;

const CACHE_MS = 60_000;
let cache: { em: number; cfg: ConfigDoGrupo } | null = null;

/** Só para os testes. */
export function limparCacheDoGrupo() {
  cache = null;
}

export function depsDoBanco(admin: Db, opcoes: { noFundo?: (p: Promise<unknown>) => void; fetch?: typeof fetch } = {}): DepsDeOuvir {
  const f = opcoes.fetch ?? fetch;
  return {
    noFundo: opcoes.noFundo,
    async config() {
      if (cache && Date.now() - cache.em < CACHE_MS) return cache.cfg;
      const { data, error } = await admin.from("app_settings").select("key, value")
        .in("key", [CHAVE_GRUPOS_PERMITIDOS, CHAVE_ANOTAR_DESCONHECIDOS]);
      if (error) throw new Error(`app_settings: ${error.message}`);
      const valores = Object.fromEntries(((data ?? []) as Array<{ key: string; value: unknown }>).map((r) => [r.key, r.value]));
      const cfg = configDasChaves(valores);
      cache = { em: Date.now(), cfg };
      return cfg;
    },
    async grupoVisto(jid) {
      const { data, error } = await admin.rpc("whatsapp_grupo_visto", { p_jid: jid });
      if (error) throw new Error(`whatsapp_grupo_visto: ${error.message}`);
      return { buscarNome: (data as { buscar_nome?: boolean } | null)?.buscar_nome === true };
    },
    async gravar(m, bruto) {
      const { error } = await admin.from("whatsapp_grupo_mensagens").insert({
        grupo_jid: m.grupoJid,
        wa_message_id: m.messageId,
        do_numero_da_hbr: m.doNumeroDaHbr,
        autor_jid: m.autorJid,
        autor_telefone: m.autorTelefone,
        autor_nome: m.autorNome,
        tipo: m.tipo,
        texto: m.texto,
        midia_url: m.midiaUrl,
        midia_mimetype: m.midiaMimetype,
        citada_id: m.citadaId,
        ocorreu_em: m.ocorreuEm,
        bruto,
      });
      if (!error) return "gravada";
      if ((error as { code?: string }).code === "23505") return "repetida";
      throw new Error(`whatsapp_grupo_mensagens: ${error.message}`);
    },
    async buscarNome(jid) {
      const url = (Deno.env.get("EVOLUTION_API_URL") ?? "").replace(/\/$/, "");
      const chave = Deno.env.get("EVOLUTION_API_KEY") ?? "";
      const instancia = Deno.env.get("EVOLUTION_INSTANCE") ?? "";
      if (!url || !chave || !instancia) return;
      try {
        // GET: só lê os dados do grupo. Não manda nada, não marca nada, ninguém no grupo vê.
        const res = await f(
          `${url}/group/findGroupInfos/${encodeURIComponent(instancia)}?groupJid=${encodeURIComponent(jid)}`,
          { method: "GET", headers: { apikey: chave }, signal: AbortSignal.timeout(8_000) },
        );
        if (!res.ok) return;
        const j = await res.json().catch(() => null) as Record<string, unknown> | null;
        const nome = typeof j?.["subject"] === "string" ? String(j["subject"]).trim().slice(0, 200) : "";
        if (!nome) return;
        await admin.from("whatsapp_grupos_vistos").update({ nome }).eq("jid", jid);
      } catch (e) {
        console.warn("[grupo] nome não veio:", e instanceof Error ? e.message : e);
      }
    },
  };
}

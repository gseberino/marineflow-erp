// Edge Function: equipamento-remoto (04/12/2026)
//
// O agente do Raspberry Pi (hbr-remoto, infra/raspberry-ajuda/hbr-remoto.sh) chama aqui de minuto em minuto: manda o
// sinal de vida (e, a cada 5 min, o estado completo) e recebe as ações pendentes; depois manda o resultado de cada uma.
// Nenhuma porta aberta no Pi: é sempre ele que chama.
//
// Autenticação: a MESMA chave do botão de ajuda (Authorization: Bearer <64 hex>; o banco guarda só o sha256 em
// equipamentos_de_ajuda.token_sha256). verify_jwt = false no config.toml porque a chave não é JWT. Equipamento inativo ou
// desconhecido = 401 antes de ler o corpo. A chave nunca vai a log nem a resposta.
//
// Aqui só o acesso ao banco; o fluxo está em tratar.ts. Migration: 20270306110000_conexao_remota_dos_equipamentos.sql.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { servirComCors } from "../_shared/cors.ts";
import type { AcaoEntregue, Repositorio } from "./tratar.ts";
import { tratarChamada } from "./tratar.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

function falha(onde: string, error: { message?: string; code?: string } | null): never {
  throw new Error(`${onde}: ${error?.code ?? ""} ${error?.message ?? "erro desconhecido"}`.trim());
}

function repositorio(db: Db): Repositorio {
  return {
    async equipamentoPorHash(hash) {
      const { data, error } = await db.from("equipamentos_de_ajuda").select("id, nome")
        .eq("token_sha256", hash).eq("ativo", true).maybeSingle();
      if (error) falha("ler equipamento", error);
      return data ? { id: String(data.id), nome: String(data.nome) } : null;
    },
    async registrarContato(id, agora, agente, status) {
      const campos: Record<string, unknown> = { ultimo_contato_em: agora.toISOString() };
      if (agente) campos.agente_versao = agente;
      if (status) {
        campos.status_remoto = status;
        campos.status_em = agora.toISOString();
      }
      const { error } = await db.from("equipamentos_de_ajuda").update(campos).eq("id", id);
      if (error) falha("registrar contato", error);
    },
    async entregar(id) {
      const { data, error } = await db.rpc("entregar_acoes_remotas", { p_equipamento: id, p_limite: 1 });
      if (error) falha("entregar ações", error);
      return (data ?? []) as AcaoEntregue[];
    },
    async movimentoRecente(id, desde) {
      const { data, error } = await db.from("acoes_remotas").select("id")
        .eq("equipamento_id", id)
        .or(`criado_em.gte.${desde.toISOString()},concluido_em.gte.${desde.toISOString()}`)
        .limit(1);
      if (error) falha("movimento recente", error);
      return Array.isArray(data) && data.length > 0;
    },
    async statusDaAcao(equipamentoId, acaoId) {
      const { data, error } = await db.from("acoes_remotas").select("status")
        .eq("id", acaoId).eq("equipamento_id", equipamentoId).maybeSingle();
      if (error) falha("ler ação", error);
      return data ? String(data.status) : null;
    },
    async gravarResultado(acaoId, r, agora) {
      const { error } = await db.from("acoes_remotas").update({
        status: r.status,
        codigo_saida: r.codigo_saida,
        saida: r.saida,
        saida_cortada: r.saida_cortada,
        duracao_ms: r.duracao_ms,
        iniciado_em: r.iniciado_em,
        erro: r.erro,
        concluido_em: agora.toISOString(),
      }).eq("id", acaoId).in("status", ["entregue", "sem_resposta"]);
      if (error) falha("gravar resultado", error);
    },
  };
}

servirComCors((req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return tratarChamada(req, { repo: repositorio(db) });
});

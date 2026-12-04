// Edge Function: pedido-de-ajuda (04/12/2026)
//
// O botão "?" → "Pedir ajuda" do Raspberry Pi (painel Victron) que a HBR instala no motorhome do cliente manda o
// relatório para cá, e daqui ele vai ao WhatsApp do dono — o mesmo dono dos avisos do sistema (donoDoWhatsApp), pelo
// mesmo provedor (createWhatsAppProvider) e passando pelo portão da voz única como 'deixar' (manda sempre; ver
// avisoDoPedidoDeAjuda em logica.ts).
//
// Autenticação: Authorization: Bearer <token de 64 hex> por equipamento; o banco guarda só sha256(token)
// (equipamentos_de_ajuda.token_sha256). verify_jwt = false no config.toml porque o token não é JWT — a função recusa
// (401) tudo que não casar com um equipamento ativo, antes de ler o corpo. O token nunca vai a log nem a resposta.
//
// Aqui só o acesso ao banco, ao Storage e ao WhatsApp. O fluxo está em tratar.ts; as regras, em logica.ts.
// Migration: supabase/migrations/20270306100000_pedidos_de_ajuda.sql.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { servirComCors } from "../_shared/cors.ts";
import { donoDoWhatsApp } from "../_shared/whatsapp/dono.ts";
import { createWhatsAppProvider } from "../_shared/whatsapp/factory.ts";
import { lerPortao, perguntarAoPortao, registrarNoPortao } from "../_shared/uma-voz/registrar.ts";
import type { Aviso, PedidoGravado, Repositorio } from "./tratar.ts";
import { tratarPedido } from "./tratar.ts";

const BUCKET = "pedidos-de-ajuda";
const COLUNAS = "id, status, recebido_em, foto_path, tentativas, ultima_tentativa_em";

// O tipo de createClient sem o esquema gerado não casa com o cliente criado aqui (TS2345).
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

function falha(onde: string, error: { message?: string; code?: string } | null): never {
  throw new Error(`${onde}: ${error?.code ?? ""} ${error?.message ?? "erro desconhecido"}`.trim());
}

function repositorio(db: Db): Repositorio {
  return {
    async equipamentoPorHash(hash) {
      const { data, error } = await db.from("equipamentos_de_ajuda").select("id, nome, cliente")
        .eq("token_sha256", hash).eq("ativo", true).maybeSingle();
      if (error) falha("ler equipamento", error);
      return data ? { id: String(data.id), nome: String(data.nome), cliente: data.cliente ?? null } : null;
    },
    async pedidoExistente(equipamentoId, pedidoId) {
      const { data, error } = await db.from("pedidos_de_ajuda").select(COLUNAS)
        .eq("equipamento_id", equipamentoId).eq("pedido_id", pedidoId).maybeSingle();
      if (error) falha("ler pedido", error);
      return (data ?? null) as PedidoGravado | null;
    },
    async aceitosDesde(equipamentoId, desde) {
      const { count, error } = await db.from("pedidos_de_ajuda").select("id", { count: "exact", head: true })
        .eq("equipamento_id", equipamentoId).gte("recebido_em", desde.toISOString());
      if (error) falha("contar pedidos", error);
      const { data, error: e2 } = await db.from("pedidos_de_ajuda").select("recebido_em")
        .eq("equipamento_id", equipamentoId).order("recebido_em", { ascending: false }).limit(1);
      if (e2) falha("último pedido", e2);
      const ultimo = (data as Array<{ recebido_em: string }> | null)?.[0]?.recebido_em;
      return { total: typeof count === "number" ? count : 0, ultimo: ultimo ? new Date(ultimo) : null };
    },
    async inserirPedido(p) {
      const { data, error } = await db.from("pedidos_de_ajuda")
        .insert({ ...p, status: "recebido", tentativas: 1 }).select(COLUNAS).single();
      if (error?.code === "23505") return null;
      if (error) falha("gravar pedido", error);
      return data as PedidoGravado;
    },
    async reservarTentativa(id, tentativasLidas, agora) {
      const { data, error } = await db.from("pedidos_de_ajuda")
        .update({ tentativas: tentativasLidas + 1, ultima_tentativa_em: agora.toISOString(), status: "recebido" })
        .eq("id", id).eq("tentativas", tentativasLidas).neq("status", "enviado").select("id");
      if (error) falha("reservar tentativa", error);
      return Array.isArray(data) && data.length > 0;
    },
    async gravarFoto(id, caminho) {
      const { error } = await db.from("pedidos_de_ajuda").update({ foto_path: caminho }).eq("id", id);
      if (error) falha("gravar foto_path", error);
    },
    async marcarEnviado(id, agora, nota) {
      const { error } = await db.from("pedidos_de_ajuda")
        .update({ status: "enviado", enviado_em: agora.toISOString(), erro: nota }).eq("id", id);
      if (error) falha("marcar enviado", error);
    },
    async marcarFalhou(id, erro) {
      const { error } = await db.from("pedidos_de_ajuda").update({ status: "falhou", erro }).eq("id", id).neq("status", "enviado");
      if (error) falha("marcar falha", error);
    },
    async subirFoto(caminho, bytes) {
      const { error } = await db.storage.from(BUCKET).upload(caminho, bytes, { contentType: "image/png", upsert: true });
      if (error) console.warn(`[pedido-de-ajuda] upload da tela: ${error.message ?? "erro"}`);
      return !error;
    },
    async urlAssinada(caminho, segundos) {
      const { data, error } = await db.storage.from(BUCKET).createSignedUrl(caminho, segundos);
      if (error || !data?.signedUrl) return null;
      return String(data.signedUrl);
    },
  };
}

function avisoAoDono(db: Db): Aviso {
  return {
    dono: () => donoDoWhatsApp(db),
    portao: () => lerPortao(db),
    perguntar: (phone, aviso, agora) => perguntarAoPortao(db, phone, aviso, agora),
    registrarSombra: async (phone, aviso, agora) => {
      await registrarNoPortao(db, "sombra", phone, aviso, agora);
    },
    provider: () => createWhatsAppProvider(),
  };
}

servirComCors((req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return tratarPedido(req, { repo: repositorio(db), aviso: avisoAoDono(db) });
});

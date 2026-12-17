// Equivalência do prompt do assistente (item 10, 17/12/2026): a divisão de prompt.ts em arquivos por assunto
// (prompt/secoes/*) é REORGANIZAÇÃO — o texto que vai ao modelo tem de sair o mesmo, byte a byte.
//
// O snapshot (equivalencia.snapshot.json, ao lado) guarda o SHA-256 (16 primeiros dígitos) de JSON.stringify(buildSystemBlocks(...)) —
// os dois blocos, com o cache_control — para uma matriz de combinações:
//   - estável: toda chave de app_settings que o prompt lê, ligada e desligada (e os valores do meio que a chave tem),
//     com um contexto fixo;
//   - volátil: canal (WhatsApp, painel, sem canal) × cargo (admin, financial, seller, technician) × notas de memória
//     (sem, vazia, com notas) × entidade/rota, contra as settings que mexem no volátil (PIN e comprovantes).
//
// MUDOU O TEXTO DE PROPÓSITO (uma regra nova, uma frase corrigida)? Este teste falha, como deve. Regrave o snapshot e
// commite junto com a mudança — o diff do snapshot mostra quais combinações mudaram:
//   ATUALIZAR_SNAPSHOT_DO_PROMPT=1 deno test --allow-all --no-check --node-modules-dir=none supabase/functions/_shared/ai/prompt/equivalencia_test.ts
// Numa reorganização (mover seção de arquivo, renomear função), NÃO regrave: o teste tem de passar como está.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSystemBlocks, type PromptRuntimeCtx } from "../prompt.ts";

const ARQUIVO = new URL("./equivalencia.snapshot.json", import.meta.url);
const AGORA = new Date("2026-12-17T15:30:00Z");

type Settings = Record<string, string>;
type Eixo = Array<[string, Settings]>;

// ── As chaves que o prompt lê (direto ou pelas funções que ele chama) ──────────────────────────────────────────────
const PIN: Eixo = [
  ["pin=antigo", {}],
  ["pin=pela_origem", { ai_confirmacao_pela_origem: "ligada" }],
];
const COMPROVANTES: Eixo = [
  ["cmp=ausente", {}],
  ["cmp=dono+on", { comprovante_fluxo: "dono", comprovante_conversa: "on" }],
  ["cmp=dono+off", { comprovante_fluxo: "dono", comprovante_conversa: "off" }],
  ["cmp=sombra+on", { comprovante_fluxo: "sombra", comprovante_conversa: "on" }],
];
const ITEM_CANCELADO: Eixo = [
  ["item=ausente", {}],
  ["item=on", { item_cancelado: "on" }],
];
const CUSTO_DO_EMAIL: Eixo = [
  ["email=ausente", {}],
  ["email=sombra", { email_anexo_custo: "sombra" }],
  ["email=ligado", { email_anexo_custo: "ligado" }],
];
const MEMORIA: Eixo = [
  ["mem=ausente", {}],
  ["mem=sombra", { memoria_cliente: "sombra" }],
  ["mem=on", { memoria_cliente: "on" }],
];
const ALIQUOTA: Eixo = [
  ["imp=ausente", {}],
  ["imp=5.5", { __aliquota_do_imposto: "5.5" }],
];
const EMPRESA: Eixo = [
  ["emp=padrao", {}],
  ["emp=preenchida", {
    company_name: "Estaleiro Teste",
    default_hourly_rate: "150",
    default_profit_margin: "35",
    default_commission_rate: "3",
    travel_km_rate: "2.20",
    travel_hourly_1: "100",
    travel_hourly_2: "180",
    travel_hourly_3: "260",
    travel_urgency_mult: "1.8",
    travel_weekend_mult: "1.4",
  }],
];

function produto(...eixos: Eixo[]): Eixo {
  return eixos.reduce<Eixo>(
    (acc, eixo) => acc.flatMap(([n1, s1]) => eixo.map(([n2, s2]) => [`${n1}|${n2}`, { ...s1, ...s2 }] as [string, Settings])),
    [["", {}]],
  ).map(([n, s]) => [n.slice(1), s]);
}

// ── O contexto do turno ───────────────────────────────────────────────────────────────────────────────────────────
const CTX_FIXO: PromptRuntimeCtx = {
  userName: "Gustavo",
  userRole: "admin",
  channel: "whatsapp",
  route: "/quotes",
  entityType: "client",
  entityId: "00000000-0000-0000-0000-000000000001",
  memoryNotes: ["Sempre pede nota fiscal", "Paga na segunda"],
  agora: AGORA,
};

const CANAIS: Array<[string, PromptRuntimeCtx["channel"]]> = [["canal=whatsapp", "whatsapp"], ["canal=painel", "panel"], ["canal=nenhum", undefined]];
const CARGOS = ["admin", "financial", "seller", "technician"];
const NOTAS: Array<[string, string[] | undefined]> = [["notas=sem", undefined], ["notas=vazia", []], ["notas=duas", ["Prefere Pix", "Só responde depois das 14h"]]];
const ENTIDADES: Array<[string, Partial<PromptRuntimeCtx>]> = [
  ["ent=nada", {}],
  ["ent=os+rota", { route: "/service-orders/abc", entityType: "service_order", entityId: "00000000-0000-0000-0000-0000000000aa" }],
  ["ent=tipo-sem-id", { entityType: "vessel" }],
];
const SETTINGS_DO_VOLATIL: Eixo = [
  ["s=nada", {}],
  ["s=pin", { ai_confirmacao_pela_origem: "ligada" }],
  ["s=cmp", { comprovante_fluxo: "dono", comprovante_conversa: "on" }],
  ["s=pin+cmp", { ai_confirmacao_pela_origem: "ligada", comprovante_fluxo: "dono", comprovante_conversa: "on" }],
];

async function sha256(texto: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  // 16 dígitos (64 bits) bastam para flagrar uma mudança e deixam o snapshot com metade do tamanho.
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

interface Snapshot {
  tamanhos: Record<string, number>;
  estavel: Record<string, string>;
  volatil: Record<string, string>;
}

async function gerar(): Promise<Snapshot> {
  const estavel: Record<string, string> = {};
  for (const [nome, s] of produto(PIN, COMPROVANTES, ITEM_CANCELADO, CUSTO_DO_EMAIL, MEMORIA, ALIQUOTA, EMPRESA)) {
    estavel[nome] = await sha256(JSON.stringify(buildSystemBlocks(s, CTX_FIXO)));
  }
  const volatil: Record<string, string> = {};
  for (const [nS, s] of SETTINGS_DO_VOLATIL) {
    for (const [nC, channel] of CANAIS) {
      for (const cargo of CARGOS) {
        for (const [nN, memoryNotes] of NOTAS) {
          for (const [nE, ent] of ENTIDADES) {
            const ctx: PromptRuntimeCtx = { userName: "Fulano", userRole: cargo, channel, memoryNotes, agora: AGORA, ...ent };
            volatil[`${nS}|${nC}|cargo=${cargo}|${nN}|${nE}`] = await sha256(JSON.stringify(buildSystemBlocks(s, ctx)));
          }
        }
      }
    }
  }
  // Os tamanhos (em caracteres) do bloco estável nos dois extremos — para conferir de olho e para o relatório.
  const tudoLigado = {
    ai_confirmacao_pela_origem: "ligada", comprovante_fluxo: "dono", comprovante_conversa: "on", item_cancelado: "on",
    email_anexo_custo: "ligado", memoria_cliente: "on", __aliquota_do_imposto: "5.5",
  };
  const tamanhos = {
    "estavel(tudo desligado)": buildSystemBlocks({}, CTX_FIXO)[0].text.length,
    "estavel(tudo ligado)": buildSystemBlocks(tudoLigado, CTX_FIXO)[0].text.length,
  };
  return { tamanhos, estavel, volatil };
}

Deno.test("prompt: a saída de buildSystemBlocks é a do snapshot, byte a byte, em toda a matriz", async () => {
  const atual = await gerar();
  if (Deno.env.get("ATUALIZAR_SNAPSHOT_DO_PROMPT") === "1") {
    await Deno.writeTextFile(ARQUIVO, JSON.stringify(atual, null, 1) + "\n");
    return;
  }
  const guardado: Snapshot = JSON.parse(await Deno.readTextFile(ARQUIVO));
  assertEquals(Object.keys(atual.estavel).length, 576);
  assertEquals(Object.keys(atual.volatil).length, 432);
  assertEquals(atual.tamanhos, guardado.tamanhos);
  // Só as combinações que mudaram, para o erro ser legível.
  const diferentes = (a: Record<string, string>, b: Record<string, string>) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
  assertEquals(diferentes(atual.estavel, guardado.estavel), [], "bloco estável mudou nestas combinações");
  assertEquals(diferentes(atual.volatil, guardado.volatil), [], "bloco volátil mudou nestas combinações");
});

Deno.test("prompt: a matriz enxerga cada chave (uma chave que não mexesse em nada não estaria testada)", async () => {
  const { estavel } = await gerar();
  const base = "pin=antigo|cmp=ausente|item=ausente|email=ausente|mem=ausente|imp=ausente|emp=padrao";
  for (const troca of ["pin=pela_origem", "cmp=dono+on", "item=on", "email=sombra", "email=ligado", "mem=on", "imp=5.5", "emp=preenchida"]) {
    const eixo = troca.split("=")[0];
    const nome = base.split("|").map((p) => (p.startsWith(eixo + "=") ? troca : p)).join("|");
    assertEquals(estavel[nome] !== estavel[base], true, troca);
  }
  // E os valores que não ligam nada dão o mesmo texto que a chave ausente.
  for (const igual of ["cmp=dono+off", "cmp=sombra+on", "mem=sombra"]) {
    const eixo = igual.split("=")[0];
    const nome = base.split("|").map((p) => (p.startsWith(eixo + "=") ? igual : p)).join("|");
    assertEquals(estavel[nome], estavel[base], igual);
  }
});

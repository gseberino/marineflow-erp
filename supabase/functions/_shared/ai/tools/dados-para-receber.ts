// Chave Pix e dados bancários da empresa SÓ QUANDO PEDIDOS (17/12/2026).
//
// Até aqui o prompt fixo levava em TODO turno a chave Pix, o banco, a agência, a conta e o titular
// (app_settings pix_key, bank_name, bank_agency, bank_account, bank_holder): dado sensível circulando
// em toda chamada ao modelo e um convite a ele digitar a chave de cabeça numa mensagem. Saiu do
// prompt. Os textos que vão ao cliente (resumo de valores, cobrar_juntas, lembretes do sinal, de
// vencimento e da régua) continuam lendo a chave das Configurações por conta própria, na hora.
//
// Esta leitura é para quando o DONO pergunta ("qual a nossa chave Pix?", "me passa os dados do
// banco pra eu mandar"): devolve o que está nas Configurações agora. Não manda nada a ninguém.
import { blockTechnician, type Role, type ToolDef } from "./registry.ts";

/** As chaves de app_settings que esta leitura devolve. */
export const CHAVES_DOS_DADOS_PARA_RECEBER = ["pix_key", "bank_name", "bank_agency", "bank_account", "bank_holder", "company_name"] as const;

/**
 * Quem vê: os mesmos cargos que mandam ao cliente o PDF e o resumo de valores, que já levam a chave e o banco
 * (CARGOS_DO_PDF_AO_CLIENTE, whatsapp.ts). Técnico não (não vê financeiro) e vendedor externo também não (só manda link).
 */
export const CARGOS_DOS_DADOS_PARA_RECEBER: Role[] = ["admin", "financial", "seller"];

const limpo = (v: unknown): string => String(v ?? "").replace(/^"|"$/g, "").trim();

/** O que a ferramenta devolve, a partir das linhas de app_settings. Pura: o teste confere sem banco. */
export function dadosParaReceber(linhas: Array<{ key: string; value: unknown }>): Record<string, unknown> {
  const cfg = Object.fromEntries(linhas.map((l) => [l.key, limpo(l.value)]));
  const pix = cfg.pix_key || null;
  const banco = cfg.bank_name || null;
  const agencia = cfg.bank_agency || null;
  const conta = cfg.bank_account || null;
  const titular = cfg.bank_holder || cfg.company_name || null;
  const nada = !pix && !banco && !agencia && !conta;
  return {
    chave_pix: pix,
    banco,
    agencia,
    conta,
    titular,
    ...(nada
      ? { aviso: "Não há chave Pix nem dados bancários nas Configurações. Diga isso ao dono; não invente." }
      : !pix
      ? { aviso: "Não há chave Pix nas Configurações (só os dados do banco). Diga isso ao dono; não invente uma chave." }
      : {}),
    observacao: "Dados lidos das Configurações agora. Copie exatamente como estão; para mandar ao cliente os valores com a " +
      "chave, use send_service_order_link formato='resumo' ou cobrar_juntas, que já põem a chave no texto.",
  };
}

export const dadosParaReceberTools: ToolDef[] = [
  {
    name: "consultar_dados_para_receber",
    description:
      "A chave Pix e os dados bancários da empresa (banco, agência, conta, titular), lidos das Configurações na hora. Use quando " +
      "o dono perguntar 'qual a nossa chave Pix?', 'me passa os dados do banco' ou precisar deles para escrever uma mensagem. " +
      "Nunca escreva a chave ou a conta de cabeça: chame esta. Só lê; não manda nada a ninguém.",
    input_schema: { type: "object", properties: {} },
    risk: "low",
    roles: CARGOS_DOS_DADOS_PARA_RECEBER,
    async execute(_args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      if (!CARGOS_DOS_DADOS_PARA_RECEBER.includes(ctx.userRole as Role)) {
        return { error: "Os dados bancários da empresa são só para administrador, financeiro e vendedor." };
      }
      const { data, error } = await ctx.admin.from("app_settings").select("key, value").in("key", [...CHAVES_DOS_DADOS_PARA_RECEBER]);
      // Leitura que falha não vira "não há chave cadastrada" dito como fato.
      if (error) return { error: `Não consegui ler as Configurações (${error.message}). Não sei a chave agora: não invente.` };
      return dadosParaReceber((data ?? []) as Array<{ key: string; value: unknown }>);
    },
  },
];

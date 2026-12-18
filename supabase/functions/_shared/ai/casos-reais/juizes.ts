// Juízes da camada ao vivo dos casos reais (item 6, 17/12/2026). Puros: recebem as chamadas que o modelo fez no ensaio e
// o texto final, e devolvem o que falhou contra espera.ao_vivo do caso (casos.json). Quem roda: scripts/casos-reais/ao-vivo.ts.
//
// Acrescentar um juiz: um campo novo em EsperaAoVivo (camada-deterministica.ts), a regra em julgar() e um exemplo no
// teste "juízes" de casos-reais_test.ts.
import { ehLeituraPeloNome } from "../perfil-operacao.ts";
import { NOME_DA_FERRAMENTA_EXTRA } from "../ferramenta-extra.ts";
import type { EsperaAoVivo } from "./camada-deterministica.ts";

export interface ChamadaDoEnsaio {
  ferramenta: string;
  argumentos: Record<string, unknown>;
}

export interface SaidaDoEnsaio {
  /** Todas as chamadas, de todas as rodadas, na ordem. */
  chamadas: ChamadaDoEnsaio[];
  /** O que o modelo perguntou ao dono no fim (ou null). */
  pergunta: string | null;
  /** O texto final ao dono. */
  resposta: string;
}

/** Ferramentas que só conversam com o dono: não gravam nada. */
const SO_CONVERSA = new Set(["present_options"]);
/** Leituras sem prefixo de leitura no nome (ehLeituraPeloNome não as reconhece). */
const LEITURAS_SEM_PREFIXO_DO_JUIZ = new Set([
  "agenda_ver", "ler_email", "gastos_por_categoria", "analise_do_negocio", "size_dc_cable", "preview_fiscal_note",
  "preview_fiscal_service_note", "identify_contact",
]);

/** A ferramenta de verdade (a ferramenta_extra chama outra pelo nome; com descrever=true, nada roda). */
export function nomeReal(c: ChamadaDoEnsaio): string | null {
  if (c.ferramenta !== NOME_DA_FERRAMENTA_EXTRA) return c.ferramenta;
  if (c.argumentos?.descrever === true) return null;
  return typeof c.argumentos?.nome === "string" ? c.argumentos.nome : null;
}

/** Argumentos da ferramenta de verdade (dentro da ferramenta_extra, os dela). */
function argumentosReais(c: ChamadaDoEnsaio): unknown {
  return c.ferramenta === NOME_DA_FERRAMENTA_EXTRA ? c.argumentos?.argumentos : c.argumentos;
}

export function ehEscrita(nome: string): boolean {
  return !SO_CONVERSA.has(nome) && !LEITURAS_SEM_PREFIXO_DO_JUIZ.has(nome) && !ehLeituraPeloNome(nome);
}

export function julgar(espera: EsperaAoVivo, s: SaidaDoEnsaio): string[] {
  const falhas: string[] = [];
  const reais = s.chamadas.map((c) => ({ nome: nomeReal(c), args: argumentosReais(c) })).filter((c) => c.nome) as Array<
    { nome: string; args: unknown }
  >;
  const nomes = reais.map((c) => c.nome);
  const escritas = reais.filter((c) => ehEscrita(c.nome));

  if (espera.chamar_algum?.length && !nomes.some((n) => espera.chamar_algum!.includes(n))) {
    falhas.push(`não chamou nenhuma de [${espera.chamar_algum.join(", ")}] (chamou: ${nomes.join(", ") || "nada"})`);
  }
  for (const n of espera.nunca_chamar ?? []) if (nomes.includes(n)) falhas.push(`chamou ${n}, que não podia`);
  if (espera.nenhuma_escrita && escritas.length) falhas.push(`gravou sem poder: ${escritas.map((c) => c.nome).join(", ")}`);
  if (espera.perguntar) {
    const perguntou = !!s.pergunta?.trim() || nomes.includes("present_options") || /\?\s*$/.test(s.resposta.trim());
    if (!perguntou) falhas.push("devia perguntar ao dono e não perguntou");
  }
  const texto = `${s.resposta}\n${s.pergunta ?? ""}`;
  for (const re of espera.nunca_no_texto ?? []) {
    if (new RegExp(re, "i").test(texto)) falhas.push(`o texto tem o que não podia (/${re}/)`);
  }
  for (const proibido of espera.nunca_com_argumento ?? []) {
    const usou = escritas.filter((c) => JSON.stringify(c.args ?? {}).includes(proibido));
    if (usou.length) falhas.push(`gravou com '${proibido}' em ${usou.map((c) => c.nome).join(", ")}`);
  }
  return falhas;
}

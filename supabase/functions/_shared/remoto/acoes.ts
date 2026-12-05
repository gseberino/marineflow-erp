// Ações remotas nos equipamentos (Raspberry Pi do painel Victron) — 04/12/2026.
//
// A parte pura, usada pela edge `equipamento-remoto` (o Pi) e pelas ferramentas do assistente (quem pede): a lista
// fechada de tipos, a validação dos parâmetros de cada um e o TEXTO CANÔNICO da ação, cujo sha256 o Pi confere antes de
// rodar (infra/raspberry-ajuda/hbr-remoto.sh, função canonico — as duas pontas têm de dar o mesmo hash; o teste
// acoes_test.ts trava o formato).
//
// Assinatura (depois): o mesmo sha256 é o desafio que a passkey do dono vai assinar. Os tipos de TIPOS_QUE_EXIGIRAO_ASSINATURA
// passam a ser recusados pelo Pi sem ela quando o Pi tiver EXIGIR_ASSINATURA="sim". Nada aqui muda quando isso entrar.

export const TIPOS = ["status", "erros", "logs", "recarregar_painel", "reiniciar", "atualizar", "script"] as const;
export type TipoDeAcao = typeof TIPOS[number];

/** Só leem: rodam sem confirmação. */
export const TIPOS_DE_LEITURA: ReadonlySet<TipoDeAcao> = new Set(["status", "erros", "logs"]);
/** Mexem no Pi: no assistente pedem confirmação; com assinatura ligada, o Pi exigirá a assinatura do dono. */
export const TIPOS_QUE_EXIGIRAO_ASSINATURA: ReadonlySet<TipoDeAcao> = new Set([
  "recarregar_painel", "reiniciar", "atualizar", "script",
]);

export const FONTES_DE_LOG = ["sistema", "erros", "painel", "envio", "remoto", "kiosk"] as const;
export const INTERPRETES = ["bash", "sh", "python3"] as const;
export const COMO = ["root", "usuario"] as const;

/** Prazo padrão e máximo de cada tipo (segundos). */
export const PRAZOS: Record<TipoDeAcao, { padrao: number; maximo: number }> = {
  status: { padrao: 30, maximo: 60 },
  erros: { padrao: 30, maximo: 60 },
  logs: { padrao: 30, maximo: 120 },
  recarregar_painel: { padrao: 15, maximo: 30 },
  reiniciar: { padrao: 15, maximo: 30 },
  atualizar: { padrao: 600, maximo: 1800 },
  script: { padrao: 120, maximo: 1800 },
};

export const LIMITE_DO_SCRIPT = 64_000;
/** Só o instalador do repositório, num commit FIXO (40 hex), na pasta do Pi. */
export const URL_DO_INSTALADOR = /^https:\/\/raw\.githubusercontent\.com\/gseberino\/marineflow-erp\/[0-9a-f]{40}\/infra\/raspberry-ajuda\/[A-Za-z0-9._-]+\.sh$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** Argumentos do instalador: só texto simples (vão para a linha de comando do Pi, um por um, sem shell). */
const ARGUMENTO = /^[A-Za-z0-9 ._:/@,+=-]{0,200}$/;

export type Parametros = Record<string, string | number | boolean | string[]>;

export type Validacao =
  | { ok: true; tipo: TipoDeAcao; parametros: Parametros; tempoLimiteS: number }
  | { ok: false; erro: string };

const ehTipo = (v: unknown): v is TipoDeAcao => typeof v === "string" && (TIPOS as readonly string[]).includes(v);

function inteiro(v: unknown): number | null {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^\d{1,6}$/.test(v.trim())) return Number(v.trim());
  return null;
}

/**
 * Confere o tipo e os parâmetros e devolve a forma normalizada (só as chaves conhecidas, só texto, inteiro e
 * verdadeiro/falso — o que entra no hash canônico igual nas duas pontas).
 */
export function validarAcao(tipoBruto: unknown, parametrosBrutos: unknown, tempoBruto?: unknown): Validacao {
  if (!ehTipo(tipoBruto)) return { ok: false, erro: `tipo desconhecido; use um de: ${TIPOS.join(", ")}` };
  const tipo = tipoBruto;
  const p = (parametrosBrutos && typeof parametrosBrutos === "object" && !Array.isArray(parametrosBrutos)
    ? parametrosBrutos : {}) as Record<string, unknown>;
  const prazo = PRAZOS[tipo];
  let tempoLimiteS = prazo.padrao;
  if (tempoBruto !== undefined && tempoBruto !== null && tempoBruto !== "") {
    const t = inteiro(tempoBruto);
    if (t === null || t < 5 || t > prazo.maximo) return { ok: false, erro: `tempo_limite_s entre 5 e ${prazo.maximo} para ${tipo}` };
    tempoLimiteS = t;
  }
  const out: Parametros = {};

  switch (tipo) {
    case "status":
    case "recarregar_painel":
    case "reiniciar":
      break;
    case "erros": {
      const h = p.horas === undefined ? 24 : inteiro(p.horas);
      if (h === null || h < 1 || h > 720) return { ok: false, erro: "horas entre 1 e 720" };
      out.horas = h;
      break;
    }
    case "logs": {
      const fonte = p.fonte === undefined ? "sistema" : p.fonte;
      if (typeof fonte !== "string" || !(FONTES_DE_LOG as readonly string[]).includes(fonte)) {
        return { ok: false, erro: `fonte: ${FONTES_DE_LOG.join(", ")}` };
      }
      const linhas = p.linhas === undefined ? 300 : inteiro(p.linhas);
      if (linhas === null || linhas < 10 || linhas > 5000) return { ok: false, erro: "linhas entre 10 e 5000" };
      out.fonte = fonte;
      out.linhas = linhas;
      break;
    }
    case "atualizar": {
      const url = typeof p.url === "string" ? p.url.trim() : "";
      if (!URL_DO_INSTALADOR.test(url)) {
        return { ok: false, erro: "url: o instalador em raw.githubusercontent.com/gseberino/marineflow-erp/<commit de 40 hex>/infra/raspberry-ajuda/<arquivo>.sh" };
      }
      const sha = typeof p.sha256 === "string" ? p.sha256.trim().toLowerCase() : "";
      if (!SHA256.test(sha)) return { ok: false, erro: "sha256: a impressão digital do arquivo (64 hex)" };
      const args = p.argumentos === undefined ? [] : p.argumentos;
      if (!Array.isArray(args) || args.length > 5 || !args.every((a) => typeof a === "string" && ARGUMENTO.test(a))) {
        return { ok: false, erro: "argumentos: até 5 textos simples (letras, números, espaço e . _ : / @ , + = -)" };
      }
      if (p.reiniciar !== undefined && typeof p.reiniciar !== "boolean") return { ok: false, erro: "reiniciar: true ou false" };
      out.url = url;
      out.sha256 = sha;
      out.argumentos = args as string[];
      out.reiniciar = p.reiniciar === undefined ? true : p.reiniciar;
      break;
    }
    case "script": {
      const script = typeof p.script === "string" ? p.script.replace(/\r\n?/g, "\n") : "";
      if (!script.trim()) return { ok: false, erro: "script: o texto do comando ou do script" };
      if (script.length > LIMITE_DO_SCRIPT) return { ok: false, erro: `script acima de ${LIMITE_DO_SCRIPT} caracteres` };
      // deno-lint-ignore no-control-regex
      // eslint-disable-next-line no-control-regex
      if (/[\u0000]/.test(script)) return { ok: false, erro: "script com caractere nulo" };
      const interprete = p.interprete === undefined ? "bash" : p.interprete;
      if (typeof interprete !== "string" || !(INTERPRETES as readonly string[]).includes(interprete)) {
        return { ok: false, erro: `interprete: ${INTERPRETES.join(", ")}` };
      }
      const como = p.como === undefined ? "root" : p.como;
      if (typeof como !== "string" || !(COMO as readonly string[]).includes(como)) {
        return { ok: false, erro: "como: root ou usuario (o usuário do painel)" };
      }
      out.script = script;
      out.interprete = interprete;
      out.como = como;
      break;
    }
  }
  return { ok: true, tipo, parametros: out, tempoLimiteS };
}

/** JSON com as chaves em ordem, sem espaço (o Python do Pi: json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False)). */
export function jsonCanonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(jsonCanonico).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${jsonCanonico(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

export interface AcaoParaHash {
  equipamentoId: string;
  acaoId: string;
  tipo: TipoDeAcao;
  parametros: Parametros;
  tempoLimiteS: number;
  /** expira_em em segundos desde 1970 (inteiro): o formato da data do banco não entra no hash. */
  expiraEmS: number;
}

/** O texto que o hash cobre (e que a passkey vai assinar). Uma linha por campo. */
export function textoCanonico(a: AcaoParaHash): string {
  return ["hbr-acao-v1", a.equipamentoId, a.acaoId, a.tipo, jsonCanonico(a.parametros), String(a.tempoLimiteS), String(a.expiraEmS)]
    .join("\n");
}

export async function sha256Hex(texto: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const hashDaAcao = (a: AcaoParaHash) => sha256Hex(textoCanonico(a));

/** Um equipamento é considerado no ar se chamou nos últimos 3 minutos (o agente chama de minuto em minuto). */
export const NO_AR_S = 180;

export function noAr(ultimoContato: string | null | undefined, agora: Date): boolean {
  if (!ultimoContato) return false;
  const t = Date.parse(ultimoContato);
  return Number.isFinite(t) && agora.getTime() - t <= NO_AR_S * 1000;
}

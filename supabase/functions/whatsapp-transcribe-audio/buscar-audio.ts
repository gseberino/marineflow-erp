// Busca da mídia do áudio no Evolution, com novas tentativas (01/12/2026).
//
// POR QUE: medido em 01/12/2026, 5 de 19 áudios do dia ficaram "[audio]" e o assistente recebeu a mensagem sem o texto.
// A mídia existia (direto no PC os 5 voltaram em até 1,2 s); quem falhou foi o caminho até o Evolution: o túnel da
// Cloudflare estava com 1 de 4 conexões e devolvia 502 a cada oscilação da internet do PC (um deles depois de 40 s).
// O 502 dura segundos; uma única tentativa transformava cada oscilação em áudio mudo.
//
// COMO: até 3 tentativas, esperando 2 s e depois 5 s entre elas, cada uma com no máximo 20 s (sem o teto, um 502 lento
// sozinho gastava 40 s). Pior caso ~67 s, dentro dos 150 s da função. Resposta sem base64 conta como falha.
//
// NUNCA vai ao console: o corpo da resposta (pode trazer o áudio) nem o id da mensagem. Só o status ou o nome do erro.

export const TENTATIVAS = 3;
export const ESPERAS_MS = [2_000, 5_000] as const;
export const TEMPO_POR_TENTATIVA_MS = 20_000;

export type ResultadoDaBusca =
  | { ok: true; base64: string; mimetype: string; tentativas: number }
  | { ok: false; tentativas: number; motivos: string[] };

/** Uma tentativa: devolve o status HTTP e o corpo já lido (ou lança, se a rede caiu ou o tempo acabou). */
export type PedirMidia = (sinal: AbortSignal) => Promise<{ status: number; corpo: unknown }>;

/** Pura: o base64 e o tipo, se a resposta trouxe o áudio. */
export function audioDaResposta(status: number, corpo: unknown): { base64: string; mimetype: string } | null {
  if (status < 200 || status >= 300) return null;
  const c = corpo as Record<string, unknown> | string | null;
  const base64 = typeof c === "string" ? c : typeof c?.base64 === "string" ? c.base64 : "";
  if (!base64) return null;
  const tipo = typeof c === "object" && c !== null && typeof c.mimetype === "string" ? c.mimetype : "audio/ogg";
  return { base64, mimetype: tipo.split(";")[0] || "audio/ogg" };
}

/** Pura: o rótulo da falha que pode ir ao console (status ou nome do erro, nunca texto vindo de fora). */
export function motivoDaFalha(status: number | null, erro?: unknown): string {
  if (status !== null) return `http_${status}`;
  const nome = erro instanceof Error ? erro.name : "";
  return /^[A-Za-z]{1,40}$/.test(nome) ? nome : "erro";
}

const dormirDeVerdade = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function buscarAudioComRetentativa(
  pedir: PedirMidia,
  op: { dormir?: (ms: number) => Promise<void>; criarSinal?: () => AbortSignal } = {},
): Promise<ResultadoDaBusca> {
  const dormir = op.dormir ?? dormirDeVerdade;
  const criarSinal = op.criarSinal ?? (() => AbortSignal.timeout(TEMPO_POR_TENTATIVA_MS));
  const motivos: string[] = [];
  for (let i = 0; i < TENTATIVAS; i++) {
    if (i > 0) await dormir(ESPERAS_MS[i - 1]);
    try {
      const { status, corpo } = await pedir(criarSinal());
      const audio = audioDaResposta(status, corpo);
      if (audio) {
        if (motivos.length) console.warn(`[transcrever] áudio obtido na tentativa ${i + 1} (antes: ${motivos.join(", ")})`);
        return { ok: true, ...audio, tentativas: i + 1 };
      }
      motivos.push(status >= 200 && status < 300 ? "sem_base64" : motivoDaFalha(status));
    } catch (e) {
      motivos.push(motivoDaFalha(null, e));
    }
  }
  console.warn(`[transcrever] áudio não obtido em ${TENTATIVAS} tentativas: ${motivos.join(", ")}`);
  return { ok: false, tentativas: TENTATIVAS, motivos };
}

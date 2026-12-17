// Nova tentativa na transcrição do áudio (item 7, 17/12/2026).
//
// ═══ POR QUE ═══
//
// Até aqui só a BUSCA do áudio na Evolution tinha novas tentativas (buscar-audio.ts, 01/12/2026). A transcrição na Groq
// era uma chamada só: um 429 (limite de taxa, que passa em segundos — medido no backfill de 25/09), um 5xx ou um tempo
// esgotado deixava o áudio "[audio]" até a repescagem da madrugada, e o dono que mandou um áudio-comando lia "não
// entendi". A repescagem, por sua vez, não tinha teto por áudio: o mesmo áudio ruim era tentado toda noite, enquanto
// estivesse na janela de 10 dias.
//
// Medido em 17/12/2026: dos 1.259 áudios de 90 dias, nenhum ficou sem transcrição (a repescagem pegou os que falharam);
// o ganho aqui é o áudio chegar transcrito NA HORA, e o teto.
//
// ═══ COMO ═══
//
//  · Dentro da chamada: até 3 tentativas na Groq, com 1,5 s e 4 s de espera, cada uma com no máximo 20 s, e um prazo
//    total de 55 s para esta fase (a busca na Evolution pode ter gastado até ~67 s; a função tem 150 s). Nova
//    tentativa para: rede caída, tempo esgotado, 429, 5xx e texto vazio. Sem nova tentativa (não adianta repetir):
//    400/401/403/404/413/415/422 — áudio inválido, chave errada, arquivo grande.
//  · Falhou mesmo assim: fica marcado em raw_payload.mf_transcricao { tentativas, ultima_em, motivo, desistiu } e o
//    corpo continua "[audio]". A repescagem diária (whatsapp-repescar-audios) tenta de novo o que não desistiu.
//  · Teto: TETO_DE_CHAMADAS (_shared/whatsapp/marca-da-transcricao.ts) chamadas que falharam (a do webhook + as da repescagem) ou um erro permanente = desistiu;
//    a repescagem não pega mais, e a função recusa sem `force`.
//  · O mesmo áudio não é transcrito duas vezes: a função só transcreve corpo que ainda é marcador; marca
//    `ocupado_ate` antes de ir à Groq (outra chamada no meio do caminho pula) e só grava a transcrição se o corpo
//    ainda é o que estava (a primeira que terminar ganha).
//
// NUNCA vai ao console: o corpo da resposta da Groq (pode trazer a fala) nem o id da mensagem. Só status ou nome do erro.

export const TENTATIVAS_GROQ = 3;
export const ESPERAS_GROQ_MS = [1_500, 4_000] as const;
export const TEMPO_POR_TENTATIVA_GROQ_MS = 20_000;
export const PRAZO_DA_GROQ_MS = 55_000;

const STATUS_PERMANENTES = new Set([400, 401, 403, 404, 413, 415, 422]);

export type ResultadoDaGroq =
  | { ok: true; texto: string; tentativas: number }
  | { ok: false; tentativas: number; motivos: string[]; permanente: boolean };

/** Uma tentativa: status HTTP e o corpo já lido (ou lança, se a rede caiu ou o tempo acabou). */
export type PedirGroq = (sinal: AbortSignal) => Promise<{ status: number; corpo: unknown }>;

/** Pura: o texto, se a resposta trouxe a transcrição. */
export function textoDaGroq(status: number, corpo: unknown): string | null {
  if (status < 200 || status >= 300) return null;
  const t = String((corpo as Record<string, unknown> | null)?.text ?? "").trim();
  return t || null;
}

function motivoDoErro(e: unknown): string {
  const nome = e instanceof Error ? e.name : "";
  return /^[A-Za-z]{1,40}$/.test(nome) ? nome : "erro";
}

export async function transcreverComRetentativa(
  pedir: PedirGroq,
  op: { dormir?: (ms: number) => Promise<void>; criarSinal?: () => AbortSignal; agora?: () => number; prazoMs?: number } = {},
): Promise<ResultadoDaGroq> {
  const dormir = op.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const criarSinal = op.criarSinal ?? (() => AbortSignal.timeout(TEMPO_POR_TENTATIVA_GROQ_MS));
  const agora = op.agora ?? Date.now;
  const fim = agora() + (op.prazoMs ?? PRAZO_DA_GROQ_MS);
  const motivos: string[] = [];
  let feitas = 0;
  for (let i = 0; i < TENTATIVAS_GROQ; i++) {
    if (i > 0) {
      const espera = ESPERAS_GROQ_MS[i - 1];
      // sem tempo para esperar e ainda tentar uma vez inteira: para aqui (a repescagem pega depois)
      if (agora() + espera + TEMPO_POR_TENTATIVA_GROQ_MS > fim) break;
      await dormir(espera);
    }
    feitas++;
    try {
      const { status, corpo } = await pedir(criarSinal());
      const texto = textoDaGroq(status, corpo);
      if (texto) {
        if (motivos.length) console.warn(`[transcrever] Groq acertou na tentativa ${i + 1} (antes: ${motivos.join(", ")})`);
        return { ok: true, texto, tentativas: feitas };
      }
      if (STATUS_PERMANENTES.has(status)) {
        motivos.push(`groq_${status}`);
        console.warn(`[transcrever] Groq recusou o áudio (${motivos.join(", ")}): sem nova tentativa`);
        return { ok: false, tentativas: feitas, motivos, permanente: true };
      }
      motivos.push(status >= 200 && status < 300 ? "groq_vazio" : `groq_${status}`);
    } catch (e) {
      motivos.push(`groq_${motivoDoErro(e)}`);
    }
  }
  console.warn(`[transcrever] Groq falhou em ${feitas} tentativa(s): ${motivos.join(", ")}`);
  return { ok: false, tentativas: feitas, motivos, permanente: false };
}


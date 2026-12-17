// A marca da transcrição de áudio em whatsapp_messages.raw_payload.mf_transcricao (item 7, 17/12/2026). Pura.
//
// Quem escreve: whatsapp-transcribe-audio (processar.ts), a cada chamada que falha, e ao começar (ocupado_ate).
// Quem lê: a própria função (pula áudio abandonado ou em curso) e a repescagem diária (whatsapp-repescar-audios), que
// não pega o que desistiu. Fica no raw_payload, sem coluna nova (sem migration): a chave mf_ não colide com o payload
// da Evolution (event, instance, data…). A transcrição bem-sucedida apaga a marca.
//
// O teto e o porquê estão em whatsapp-transcribe-audio/transcrever.ts.

/** Chamadas que falharam até desistir do áudio (1 do webhook + até 4 noites de repescagem, dentro dos 10 dias). */
export const TETO_DE_CHAMADAS = 5;
/** Quanto tempo uma chamada em curso segura o áudio (busca + Groq cabem folgados). */
export const OCUPADO_MS = 150_000;

export const CHAVE_DA_MARCA = "mf_transcricao";

export type MarcaDaTranscricao = {
  /** Chamadas desta função que terminaram sem transcrição. */
  tentativas: number;
  ultima_em: string | null;
  motivo: string | null;
  desistiu: boolean;
  /** Uma chamada está em curso até este instante (ISO). */
  ocupado_ate: string | null;
};

const MARCA_VAZIA: MarcaDaTranscricao = { tentativas: 0, ultima_em: null, motivo: null, desistiu: false, ocupado_ate: null };

/** A marca do raw_payload (pura). O que não é marca vale como vazia. */
export function marcaDoPayload(raw: unknown): MarcaDaTranscricao {
  const m = (raw as Record<string, any> | null)?.[CHAVE_DA_MARCA];
  if (!m || typeof m !== "object" || Array.isArray(m)) return { ...MARCA_VAZIA };
  const n = Number(m.tentativas);
  return {
    tentativas: Number.isInteger(n) && n > 0 ? n : 0,
    ultima_em: typeof m.ultima_em === "string" ? m.ultima_em : null,
    motivo: typeof m.motivo === "string" ? m.motivo.slice(0, 80) : null,
    desistiu: m.desistiu === true,
    ocupado_ate: typeof m.ocupado_ate === "string" ? m.ocupado_ate : null,
  };
}

/** O payload com a marca nova (puro: não muda o original). */
export function payloadComMarca(raw: unknown, marca: MarcaDaTranscricao): Record<string, unknown> {
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return { ...base, [CHAVE_DA_MARCA]: marca };
}

/** Pode tentar agora? Desistiu (sem force) ou outra chamada segura o áudio = não. */
export function podeTentar(
  marca: MarcaDaTranscricao,
  agora: number,
  force = false,
): { ok: true } | { ok: false; motivo: "desistiu" | "em_andamento" } {
  const ocupado = marca.ocupado_ate ? Date.parse(marca.ocupado_ate) : NaN;
  if (Number.isFinite(ocupado) && ocupado > agora) return { ok: false, motivo: "em_andamento" };
  if (marca.desistiu && !force) return { ok: false, motivo: "desistiu" };
  return { ok: true };
}

/** A marca de quem começou a tentar. */
export function marcaOcupada(marca: MarcaDaTranscricao, agora: number): MarcaDaTranscricao {
  return { ...marca, ocupado_ate: new Date(agora + OCUPADO_MS).toISOString() };
}

/** A marca depois de uma chamada que falhou: conta, guarda o motivo, solta o áudio e decide se desiste. */
export function marcaDepoisDaFalha(marca: MarcaDaTranscricao, motivo: string, agora: number, permanente = false): MarcaDaTranscricao {
  const tentativas = marca.tentativas + 1;
  return {
    tentativas,
    ultima_em: new Date(agora).toISOString(),
    motivo: String(motivo ?? "erro").slice(0, 80),
    desistiu: permanente || tentativas >= TETO_DE_CHAMADAS,
    ocupado_ate: null,
  };
}

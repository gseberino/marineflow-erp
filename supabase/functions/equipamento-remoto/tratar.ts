// equipamento-remoto (04/12/2026): o fluxo de um POST do agente do Pi (hbr-remoto), com o banco recebido de fora
// (index.ts liga o de verdade; tratar_test.ts, o de mentira).
//
// Contrato (o Pi segue; infra/raspberry-ajuda/hbr-remoto.sh):
//   POST JSON, Authorization: Bearer <a mesma chave do botão de ajuda, 64 hex>.
//   {tipo:"contato", agente, status?}  → 200 {ok, acoes:[…], proximo_em_s, status_a_cada_s}
//       a cada chamada o Pi recebe as ações pendentes (já marcadas como entregues) e quando chamar de novo.
//   {tipo:"resultado", acao_id, status:"concluida"|"falhou"|"recusada", codigo_saida?, saida?, saida_cortada?,
//    duracao_ms?, iniciado_em?, erro?}  → 200 {ok} (também se já registrado) · 404 = ação que não é deste equipamento.
//   401 = chave não cadastrada · 400/404/413 = permanente (o Pi descarta) · 5xx = temporário (o Pi repete).
import { tokenDoCabecalho, hashDoToken } from "../pedido-de-ajuda/logica.ts";
import type { Parametros, TipoDeAcao } from "../_shared/remoto/acoes.ts";

export const LIMITE_DO_CORPO = 512 * 1024;
export const LIMITE_DO_STATUS = 60_000;
export const LIMITE_DA_SAIDA = 200_000;
/** De quanto em quanto tempo o Pi manda o estado completo. */
export const STATUS_A_CADA_S = 300;
/** Intervalos entre chamadas: parado, com movimento recente (10 min) e logo depois de entregar uma ação. */
export const INTERVALO_PARADO_S = 60;
export const INTERVALO_ATIVO_S = 10;
export const INTERVALO_LOGO_S = 3;

export interface Equipamento {
  id: string;
  nome: string;
}

export interface AcaoEntregue {
  id: string;
  tipo: TipoDeAcao;
  parametros: Parametros;
  tempo_limite_s: number;
  expira_em: string;
  conteudo_sha256: string;
  assinatura: unknown;
}

export interface ResultadoRecebido {
  status: "concluida" | "falhou" | "recusada";
  codigo_saida: number | null;
  saida: string | null;
  saida_cortada: boolean;
  duracao_ms: number | null;
  iniciado_em: string | null;
  erro: string | null;
}

export interface Repositorio {
  equipamentoPorHash(hash: string): Promise<Equipamento | null>;
  registrarContato(id: string, agora: Date, agente: string | null, status: unknown | null): Promise<void>;
  entregar(id: string): Promise<AcaoEntregue[]>;
  movimentoRecente(id: string, desde: Date): Promise<boolean>;
  /** O status atual da ação DESTE equipamento, ou null se não existe/é de outro. */
  statusDaAcao(equipamentoId: string, acaoId: string): Promise<string | null>;
  gravarResultado(acaoId: string, r: ResultadoRecebido, agora: Date): Promise<void>;
}

export interface Dependencias {
  repo: Repositorio;
  agora?: () => Date;
  log?: (msg: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINAIS = new Set(["concluida", "falhou", "recusada"]);

export function resposta(status: number, corpo: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function texto(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  // deno-lint-ignore no-control-regex
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/\u0000/g, "");
  return t.length > max ? t.slice(0, max) : t;
}

function inteiroOuNulo(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
}

/** O resultado do corpo, normalizado; null = inválido. */
export function lerResultado(c: Record<string, unknown>): ResultadoRecebido | null {
  if (typeof c.status !== "string" || !FINAIS.has(c.status)) return null;
  const saidaBruta = typeof c.saida === "string" ? c.saida : null;
  const saida = texto(saidaBruta, LIMITE_DA_SAIDA);
  const iniciado = typeof c.iniciado_em === "string" && Number.isFinite(Date.parse(c.iniciado_em))
    ? new Date(c.iniciado_em).toISOString() : null;
  return {
    status: c.status as ResultadoRecebido["status"],
    codigo_saida: inteiroOuNulo(c.codigo_saida, -1000, 1000),
    saida,
    saida_cortada: c.saida_cortada === true || (saidaBruta !== null && saidaBruta.length > LIMITE_DA_SAIDA),
    duracao_ms: inteiroOuNulo(c.duracao_ms, 0, 24 * 3600 * 1000),
    iniciado_em: iniciado,
    erro: texto(c.erro, 1000),
  };
}

export function paraOPi(a: AcaoEntregue) {
  return {
    id: a.id,
    tipo: a.tipo,
    parametros: a.parametros ?? {},
    tempo_limite_s: a.tempo_limite_s,
    expira_em_s: Math.floor(Date.parse(a.expira_em) / 1000),
    conteudo_sha256: a.conteudo_sha256,
    assinatura: a.assinatura ?? null,
  };
}

export async function tratarChamada(req: Request, deps: Dependencias): Promise<Response> {
  const agora = (deps.agora ?? (() => new Date()))();
  const log = deps.log ?? ((m) => console.error(m));
  const { repo } = deps;

  if (req.method !== "POST") return resposta(405, { ok: false, erro: "use POST" }, { Allow: "POST" });

  const token = tokenDoCabecalho(req.headers.get("authorization"));
  if (!token) return resposta(401, { ok: false, erro: "não autorizado" });
  let equipamento: Equipamento | null;
  try {
    equipamento = await repo.equipamentoPorHash(await hashDoToken(token));
  } catch (e) {
    log(`[equipamento-remoto] leitura do equipamento falhou: ${e instanceof Error ? e.message : String(e)}`);
    return resposta(503, { ok: false, erro: "indisponível, tente mais tarde" });
  }
  if (!equipamento) return resposta(401, { ok: false, erro: "não autorizado" });

  const tamanho = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(tamanho) && tamanho > LIMITE_DO_CORPO) return resposta(413, { ok: false, erro: "corpo grande demais" });
  let bruto: string;
  try {
    bruto = await req.text();
  } catch {
    return resposta(400, { ok: false, erro: "corpo ilegível" });
  }
  if (bruto.length > LIMITE_DO_CORPO) return resposta(413, { ok: false, erro: "corpo grande demais" });
  let corpo: Record<string, unknown>;
  try {
    const j = JSON.parse(bruto);
    if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("não é objeto");
    corpo = j as Record<string, unknown>;
  } catch {
    return resposta(400, { ok: false, erro: "esperado JSON" });
  }

  try {
    if (corpo.tipo === "contato") {
      const agente = texto(corpo.agente, 40);
      let status: unknown = null;
      if (corpo.status && typeof corpo.status === "object" && !Array.isArray(corpo.status)) {
        status = JSON.stringify(corpo.status).length <= LIMITE_DO_STATUS ? corpo.status : { aviso: "estado grande demais, descartado" };
      }
      await repo.registrarContato(equipamento.id, agora, agente, status);
      const acoes = await repo.entregar(equipamento.id);
      const ativo = acoes.length > 0 || await repo.movimentoRecente(equipamento.id, new Date(agora.getTime() - 10 * 60_000));
      return resposta(200, {
        ok: true,
        equipamento_id: equipamento.id,
        acoes: acoes.map(paraOPi),
        proximo_em_s: acoes.length > 0 ? INTERVALO_LOGO_S : ativo ? INTERVALO_ATIVO_S : INTERVALO_PARADO_S,
        status_a_cada_s: STATUS_A_CADA_S,
      });
    }

    if (corpo.tipo === "resultado") {
      const acaoId = typeof corpo.acao_id === "string" ? corpo.acao_id : "";
      if (!UUID.test(acaoId)) return resposta(400, { ok: false, erro: "acao_id inválido" });
      const r = lerResultado(corpo);
      if (!r) return resposta(400, { ok: false, erro: "status: concluida, falhou ou recusada" });
      const atual = await repo.statusDaAcao(equipamento.id, acaoId);
      if (atual === null) return resposta(404, { ok: false, erro: "ação não encontrada para este equipamento" });
      if (FINAIS.has(atual)) return resposta(200, { ok: true, repetido: true });
      if (atual !== "entregue" && atual !== "sem_resposta") {
        return resposta(409, { ok: false, erro: `ação em ${atual}: não aceita resultado` });
      }
      await repo.gravarResultado(acaoId, r, agora);
      return resposta(200, { ok: true });
    }

    return resposta(400, { ok: false, erro: "tipo: contato ou resultado" });
  } catch (e) {
    log(`[equipamento-remoto] ${equipamento.nome}: ${e instanceof Error ? e.message : String(e)}`);
    return resposta(503, { ok: false, erro: "indisponível, tente mais tarde" });
  }
}

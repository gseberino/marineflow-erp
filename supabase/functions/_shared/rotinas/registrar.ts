// Vigia das rotinas (17/12/2026): a rotina diz, no fim da rodada, como foi (rotina_registrar, migration
// 20270318100000_vigia_rotinas). O vigia (vigia_rotinas, a cada 10 min) avisa o dono quando a MESMA rotina falha 2 vezes
// seguidas, uma vez por episódio.
//
// Por que existe: a triagem de e-mail falhou todo dia de 25/11 a 11/12 (HTTP 402) e ninguém percebeu. A função
// respondia 200; o pg_cron marca 'succeeded' em toda chamada http. Só a própria rotina sabe se fez o que devia.
//
// O que conta:
//   ok = true  → fez o que devia;
//   ok = false → falhou (o detalhe diz o quê, curto; o banco ainda o limpa de URL, e-mail e token);
//   ok = null  → rodou e não havia nada a fazer. Não conta para "2 seguidas" (senão uma rodada vazia entre duas
//                falhas apagaria a sequência, e a triagem que falha em todo e-mail, mas não recebe e-mail toda rodada,
//                nunca seria vista), mas prova que a rotina rodou (o "sem notícia" do vigia).
//
// Regra de ouro: registrar NUNCA muda o que a rotina faz e NUNCA a derruba. Erro ao registrar = um aviso no console e
// segue. Publicada antes da migration, a chamada falha calada.

// deno-lint-ignore no-explicit-any
type Db = any;

export interface Desfecho {
  ok: boolean | null;
  detalhe: string | null;
}

/** Corta o detalhe (o banco limpa de novo; aqui é só para não mandar texto grande). */
export function detalheCurto(texto: unknown, max = 300): string | null {
  const s = typeof texto === "string" ? texto.replace(/\s+/g, " ").trim() : "";
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Registra a rodada. Nunca lança. Devolve se gravou. */
export async function registrarRotina(
  admin: Db, rotina: string, desfecho: Desfecho, dados: Record<string, unknown> = {},
): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc("rotina_registrar", {
      p_rotina: rotina,
      p_ok: desfecho.ok,
      p_detalhe: detalheCurto(desfecho.detalhe),
      p_dados: dados,
    });
    if (error) {
      console.warn(`[rotinas] ${rotina} não registrada:`, error.message ?? error);
      return false;
    }
    return (data as { ok?: boolean } | null)?.ok === true;
  } catch (e) {
    console.warn(`[rotinas] ${rotina} não registrada:`, (e as Error)?.message ?? e);
    return false;
  }
}

// ═══ Os desfechos de cada rotina (puros) ═══

/** email-imap, a leitura das caixas: falhou se alguma caixa deu erro (senha, conexão, gravação). */
export function desfechoDaLeitura(caixas: Array<{ caixa?: unknown; erro?: unknown }>): Desfecho {
  if (!caixas.length) return { ok: null, detalhe: null };
  const comErro = caixas.filter((c) => typeof c.erro === "string" && c.erro.trim() !== "");
  if (!comErro.length) return { ok: true, detalhe: null };
  return {
    ok: false,
    detalhe: `${comErro.length} de ${caixas.length} caixa(s) com erro: ${String(comErro[0].erro)}`,
  };
}

/**
 * A triagem dos e-mails: falhou se algum e-mail ficou sem triagem por falha (o pedido ao PC não entrou na fila, falhou
 * ou venceu — `falhas` traz só a CLASSE do erro, nunca o texto, que pode ter trecho do e-mail) ou se a aplicação das
 * respostas do PC caiu. Sem falha: ok se triou algum; nada triado = nada a fazer (o e-mail que só foi ao PC ainda não
 * conta: o desfecho dele vem quando a resposta for aplicada).
 */
export function desfechoDaTriagem(p: { falhas: string[]; triados: number; erroDoPc?: unknown }): Desfecho {
  if (typeof p.erroDoPc === "string" && p.erroDoPc.trim() !== "") {
    return { ok: false, detalhe: `respostas do PC não aplicadas: ${p.erroDoPc}` };
  }
  if (p.falhas.length) {
    const vezes = new Map<string, number>();
    for (const f of p.falhas) vezes.set(f, (vezes.get(f) ?? 0) + 1);
    const [classe] = [...vezes.entries()].sort((a, b) => b[1] - a[1])[0];
    const e = p.falhas.length === 1 ? "1 e-mail ficou" : `${p.falhas.length} e-mails ficaram`;
    return { ok: false, detalhe: `${e} sem triagem: ${classe}` };
  }
  return p.triados > 0 ? { ok: true, detalhe: null } : { ok: null, detalhe: null };
}

/** banking-sync, a sincronização do cron: falhou se alguma conexão deu erro. Sem conexão = nada a fazer. */
export function desfechoDoExtrato(resultados: Array<{ status?: unknown; mensagem?: unknown; conexao?: unknown }>): Desfecho {
  if (!resultados.length) return { ok: null, detalhe: null };
  const comErro = resultados.filter((r) => r.status === "error");
  if (!comErro.length) return { ok: true, detalhe: null };
  const primeira = comErro[0];
  return {
    ok: false,
    detalhe: `${comErro.length} de ${resultados.length} conexão(ões) com erro: ${String(primeira.mensagem ?? "erro sem mensagem")}`,
  };
}

/** A régua de cobrança (receivable-reminders): falhou se a rodada caiu ou registrou erro em algum cliente. */
export function desfechoDaRegua(r: { erros: string[] } | { erro: string } | null): Desfecho {
  if (!r) return { ok: null, detalhe: null };
  if ("erro" in r) return { ok: false, detalhe: r.erro };
  if (r.erros.length) return { ok: false, detalhe: `${r.erros.length} erro(s): ${r.erros[0]}` };
  return { ok: true, detalhe: null };
}

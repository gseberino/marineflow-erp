// Banco falso dos testes do comprador (só para *_test.ts): o bastante do supabase-js para a rodada e o webhook,
// com as chaves únicas que importam (dedupe_key da fila, chave do diário, assinatura do juízo, número da cobrança).
export type Linha = Record<string, unknown>;

const UNICAS: Record<string, string[][]> = {
  whatsapp_send_queue: [["dedupe_key"]],
  cotacao_acoes: [["chave"]],
  cotacao_juizos: [["quote_request_id", "assinatura"]],
  cotacao_cobrancas: [["quote_request_id", "supplier_id", "numero"]],
  cotacao_leituras: [["supplier_id", "ultima_recebida_id"]],
  cotacao_declinadas: [["quote_request_id", "supplier_id"]],
};

export function bancoFalso(tabelas: Record<string, Linha[]>, rpc: (nome: string, args: Linha) => unknown = () => null) {
  const inseridos: Array<Linha & { tabela: string }> = [];
  let seq = 0;
  const from = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let insercao: Linha | null = null;
    let ignorar = false;
    let mudanca: Linha | null = null;
    let um = false;
    const run = () => {
      const t = (tabelas[tabela] ??= []);
      if (insercao) {
        const nova = insercao;
        const repetida = (UNICAS[tabela] ?? []).some((cols) =>
          cols.every((c) => nova[c] != null) && t.some((l) => cols.every((c) => l[c] === nova[c]))
        );
        if (repetida) return ignorar ? { data: um ? null : [], error: null } : { data: null, error: { code: "23505", message: "duplicate key" } };
        const linha = { id: nova.id ?? `${tabela}-${++seq}`, criado_em: nova.criado_em ?? new Date(Date.UTC(2026, 11, 17, 0, 0, seq)).toISOString(), ...nova };
        t.push(linha);
        inseridos.push({ tabela, ...linha });
        return { data: um ? linha : [linha], error: null };
      }
      const achadas = t.filter((l) => filtros.every((f) => f(l)));
      if (mudanca) {
        for (const l of achadas) Object.assign(l, mudanca);
        return { data: null, error: null };
      }
      return { data: um ? achadas[0] ?? null : achadas, error: null };
    };
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q,
      insert: (v: Linha) => { insercao = v; return q; },
      upsert: (v: Linha, o?: { ignoreDuplicates?: boolean }) => { insercao = v; ignorar = !!o?.ignoreDuplicates; return q; },
      update: (v: Linha) => { mudanca = v; return q; },
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { filtros.push((l) => vs.includes(l[c])); return q; },
      gte: (c: string, v: string) => { filtros.push((l) => l[c] != null && String(l[c]) >= v); return q; },
      limit: () => q,
      order: () => q,
      maybeSingle: () => { um = true; return q; },
      single: () => { um = true; return q; },
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, erro),
    };
    return q;
  };
  return {
    db: { from, rpc: (nome: string, args: Linha) => Promise.resolve({ data: rpc(nome, args), error: null }) },
    tabelas,
    inseridos,
    fila: () => inseridos.filter((i) => i.tabela === "whatsapp_send_queue"),
  };
}

// Banco e Storage falsos para os testes do item 7 (foto/PDF ao modelo e transcrição). Só o que estas peças usam do
// supabase-js: from(t).select/insert/update com eq/is/in/contains/gte/order/limit, maybeSingle/single/await, e
// storage.from(b).upload/createSignedUrl/remove. Dados fictícios.

// deno-lint-ignore-file no-explicit-any
type Linha = Record<string, any>;

export interface BancoFalso {
  tabelas: Record<string, Linha[]>;
  storage: { objetos: Map<string, Uint8Array>; removidos: string[] };
  /** Todas as operações, em ordem: "insert ai_jobs", "update whatsapp_messages", "upload <caminho>"… */
  log: string[];
  /** Chamado a cada select em ai_jobs (o "PC" responde aqui). */
  aoLerJob?: (job: Linha) => void;
  admin: any;
}

function filtrar(linhas: Linha[], filtros: Array<(l: Linha) => boolean>): Linha[] {
  return linhas.filter((l) => filtros.every((f) => f(l)));
}

function valorDoCaminho(l: Linha, campo: string): unknown {
  // "raw_payload->mf->>x" não é usado aqui; só campo simples
  return l[campo];
}

export function bancoFalso(inicial: Record<string, Linha[]> = {}): BancoFalso {
  const b: BancoFalso = {
    tabelas: Object.fromEntries(Object.entries(inicial).map(([k, v]) => [k, v.map((x) => structuredClone(x))])),
    storage: { objetos: new Map(), removidos: [] },
    log: [],
    admin: null,
  };
  let seq = 0;

  const consulta = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let op: "select" | "insert" | "update" = "select";
    let dados: any = null;
    let comSelect = false;
    let limite: number | null = null;
    const q: any = {
      select(_c?: string, _o?: unknown) {
        comSelect = true;
        return q;
      },
      insert(d: any) {
        op = "insert";
        dados = d;
        return q;
      },
      update(d: any) {
        op = "update";
        dados = d;
        return q;
      },
      eq(c: string, v: unknown) {
        filtros.push((l) => valorDoCaminho(l, c) === v);
        return q;
      },
      is(c: string, v: unknown) {
        filtros.push((l) => (l[c] ?? null) === v);
        return q;
      },
      in(c: string, vs: unknown[]) {
        filtros.push((l) => vs.includes(l[c]));
        return q;
      },
      contains(c: string, vs: unknown[]) {
        filtros.push((l) => Array.isArray(l[c]) && vs.every((v) => l[c].includes(v)));
        return q;
      },
      gte(c: string, v: any) {
        filtros.push((l) => String(l[c] ?? "") >= String(v));
        return q;
      },
      order() {
        return q;
      },
      limit(n: number) {
        limite = n;
        return q;
      },
      executar(): { data: any; error: any } {
        const t = (b.tabelas[tabela] ??= []);
        if (op === "insert") {
          const novas = (Array.isArray(dados) ? dados : [dados]).map((d: Linha) => ({ id: d.id ?? `id-${tabela}-${++seq}`, status: "pending", ...structuredClone(d) }));
          t.push(...novas);
          b.log.push(`insert ${tabela}`);
          return { data: comSelect ? novas : null, error: null };
        }
        const achadas = filtrar(t, filtros);
        if (op === "update") {
          for (const l of achadas) Object.assign(l, structuredClone(dados));
          b.log.push(`update ${tabela} ${Object.keys(dados).join(",")} (${achadas.length})`);
          return { data: comSelect ? achadas.map((l) => ({ ...l })) : null, error: null };
        }
        if (tabela === "ai_jobs" && b.aoLerJob) achadas.forEach((l) => b.aoLerJob!(l));
        const fatia = limite === null ? achadas : achadas.slice(0, limite);
        return { data: fatia.map((l) => structuredClone(l)), error: null };
      },
      maybeSingle() {
        const r = q.executar();
        return Promise.resolve({ data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error });
      },
      single() {
        const r = q.executar();
        const d = Array.isArray(r.data) ? r.data[0] : r.data;
        return Promise.resolve(d ? { data: d, error: null } : { data: null, error: { message: "nenhuma linha" } });
      },
      then(ok: (v: any) => unknown, erro?: (e: unknown) => unknown) {
        return Promise.resolve(q.executar()).then(ok, erro);
      },
    };
    return q;
  };

  b.admin = {
    from: (t: string) => consulta(t),
    rpc: () => Promise.resolve({ data: null, error: null }),
    storage: {
      from: (bucket: string) => ({
        upload: (caminho: string, bytes: Uint8Array) => {
          b.log.push(`upload ${bucket}/${caminho}`);
          b.storage.objetos.set(`${bucket}/${caminho}`, bytes);
          return Promise.resolve({ data: { path: caminho }, error: null });
        },
        createSignedUrl: (caminho: string, _s: number) =>
          Promise.resolve({ data: { signedUrl: `https://projeto.supabase.co/storage/v1/object/sign/${bucket}/${caminho}?token=x` }, error: null }),
        remove: (caminhos: string[]) => {
          for (const c of caminhos) {
            b.storage.objetos.delete(`${bucket}/${c}`);
            b.storage.removidos.push(`${bucket}/${c}`);
          }
          b.log.push(`remove ${caminhos.join(",")}`);
          return Promise.resolve({ data: [], error: null });
        },
      }),
    },
  };
  return b;
}

/** Bytes de um JPEG/PDF fictício (só a assinatura importa para o tipo real). */
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
export const PDF = new TextEncoder().encode("%PDF-1.4\n% arquivo ficticio\n");
export const DOCX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);

/** O worker do leitor no ar (aviso agora, local-doc disponível). */
export function workerDoLeitor(agora = Date.now()): Linha {
  return {
    id: "hbr-pc-doc", enabled: true, allowed_providers: ["local-doc"], last_seen_at: new Date(agora).toISOString(),
    estado: { providers: { "local-doc": { available: true } } },
  };
}

/** Uma mensagem de WhatsApp fictícia com a key coerente (id e telefone). */
export function mensagemFalsa(p: {
  id?: string; tipo: "image" | "document" | "audio" | "text"; body?: string | null; phone?: string; direction?: string;
  fileName?: string; mimetype?: string; caption?: string; fileLength?: number; raw?: Linha;
}): Linha {
  const phone = p.phone ?? "5511900000001";
  const wa = `WA${p.id ?? "1"}`;
  const midia = p.tipo === "image"
    ? { imageMessage: { mimetype: p.mimetype ?? "image/jpeg", caption: p.caption, ...(p.fileLength ? { fileLength: p.fileLength } : {}) } }
    : p.tipo === "document"
    ? { documentMessage: { mimetype: p.mimetype ?? "application/pdf", fileName: p.fileName, caption: p.caption, ...(p.fileLength ? { fileLength: p.fileLength } : {}) } }
    : p.tipo === "audio"
    ? { audioMessage: { mimetype: "audio/ogg" } }
    : { conversation: p.body };
  return {
    id: p.id ?? "msg-1",
    body: p.body ?? null,
    message_type: p.tipo,
    phone_normalized: phone,
    wa_message_id: wa,
    direction: p.direction ?? "inbound",
    occurred_at: "2026-12-17T13:00:00.000Z",
    created_at: "2026-12-17T13:00:00.000Z",
    raw_payload: p.raw ?? { event: "messages.upsert", data: { key: { id: wa, remoteJid: `${phone}@s.whatsapp.net`, fromMe: false }, message: midia } },
  };
}

// A rodada da cotação sozinha (17/12/2026): aplica as leituras que o Claude do PC já devolveu (preço e prazo em
// quote_responses), pede leitura das respostas novas de fornecedor e avisa o dono das cotações prontas para fechar.
// Ao fornecedor esta rodada não manda nada (a confirmação sai no webhook; a cobrança, no vigia_cotacoes).
import { lerAssinanteDoPc } from "../_shared/email/triagem-no-pc.ts";
import { classeDoJobDoPc, FALHA_NO_PC, RESPOSTA_INVALIDA } from "../_shared/ai/classe-do-erro.ts";
import { type AvisoDaFonte, CHAVE_FREIO, CHAVE_REGRAS, CHAVE_VOZ_UNICA, CHAVES_DOS_CONSUMIDORES } from "../_shared/uma-voz/portao.ts";
import {
  enfileirarAcorde, falaPeloPortao, lerDonoDaVoz, perguntarAoPortao, portaoDasConfiguracoes, registrarParaTodos,
} from "../_shared/uma-voz/registrar.ts";
import { destinatariosDoAviso } from "../_shared/whatsapp/lead-do-site.ts";
import { nomeDoFornecedor } from "../_shared/compras/melhor-compra.ts";
import { chaveTelefone } from "../_shared/ai/phone.ts";
import {
  assuntoDaCotacao, CHAVE_COTACAO_SOZINHA, type Cobrancas, type CotacaoAberta, cotacaoSozinhaLigada,
  type ItemDaCotacao, leituraDaResposta, linhaDoPedidoDeLeitura, type MensagemDaConversa, ehMidia, prontaParaFechar, textoLegivel,
  SILENCIO_ANTES_DE_LER_MS, type SituacaoDoFornecedor, textoDaDuvida, textoDaMidia, textoDaProntaParaFechar,
  type TotalDoFornecedor,
} from "../_shared/compras/cotacao-sozinha.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
/** Uma linha lida do banco (formato livre, como no resto das funções). */
type Linha = Db;

export interface Resultado {
  ok: boolean;
  aplicadas: number;
  precos: number;
  falhas: number;
  pedidas: number;
  prontas: number;
  avisos: number;
  desligado?: boolean;
  sem_assinante?: boolean;
  erros: string[];
}

/** Cotação enviada há mais que isso sai da leitura automática (igual ao aviso do webhook). */
const DIAS_DA_COTACAO = 30;

/** Os números da equipe (app_users e favorecidos), pela chave de 8 dígitos. Sem a lista, ninguém é lido. */
export async function chavesDaEquipe(admin: Db): Promise<Set<string>> {
  const [{ data: usuarios, error: e1 }, { data: favorecidos, error: e2 }] = await Promise.all([
    admin.from("app_users").select("phone_normalized"),
    admin.from("payees").select("phone"),
  ]);
  if (e1 || e2) throw new Error("não consegui ler os números da equipe");
  const s = new Set<string>();
  for (const u of (usuarios ?? []) as Linha[]) { const k = chaveTelefone(u.phone_normalized); if (k) s.add(k); }
  for (const f of (favorecidos ?? []) as Linha[]) { const k = chaveTelefone(f.phone); if (k) s.add(k); }
  return s;
}

// ─── O aviso ao dono (o mesmo caminho do aviso de resposta: portão da voz única ou fila) ────────────────────────────

async function lerConfiguracoes(admin: Db): Promise<Record<string, unknown>> {
  const { data } = await admin.from("app_settings").select("key, value")
    .in("key", ["whatsapp_reminder_recipients", CHAVE_COTACAO_SOZINHA, CHAVE_VOZ_UNICA, CHAVE_REGRAS, CHAVE_FREIO, ...CHAVES_DOS_CONSUMIDORES]);
  return Object.fromEntries(((data ?? []) as Array<{ key: string; value: unknown }>).map((s) => [s.key, s.value]));
}

/** Manda o aviso ao dono. Devolve quantos entraram na fila. Nunca lança. */
export async function avisarDono(
  admin: Db, sMap: Record<string, unknown>, p: { aviso: AvisoDaFonte & { texto: string }; refId: string; source: string }, agora: Date,
): Promise<number> {
  let n = 0;
  try {
    const recipients = destinatariosDoAviso(sMap.whatsapp_reminder_recipients, "");
    if (!recipients.length) return 0;
    const portao = portaoDasConfiguracoes(sMap);
    const dono = portao.modo === "ligado" ? await lerDonoDaVoz(admin) : null;
    for (const to of recipients) {
      if (falaPeloPortao(portao, dono, to)) {
        const fala = await perguntarAoPortao(admin, to, p.aviso, agora);
        if (!fala.manda) continue;
        if (fala.acordou) {
          if (await enfileirarAcorde(admin, { phone: to, texto: p.aviso.texto, avisoId: fala.acordou, agora, source: p.source })) n++;
          continue;
        }
      }
      const { error } = await admin.from("whatsapp_send_queue").insert({
        phone_normalized: to, message: p.aviso.texto, source: p.source, source_ref_id: p.refId, priority: 1,
        dedupe_key: `${p.aviso.chave}:${to}`,
      });
      if (!error) n++;
      else if (error.code !== "23505") console.warn("cotacao-sozinha: aviso fora da fila", error.message ?? error);
    }
    if (portao.modo === "sombra") await registrarParaTodos(admin, portao.modo, recipients, [p.aviso], agora);
  } catch (e) {
    console.error("cotacao-sozinha: aviso ao dono falhou", e);
  }
  return n;
}

// ─── O que está aberto ──────────────────────────────────────────────────────────────────────────────────────────────

interface Envio {
  quote_request_id: string;
  supplier_id: string;
  phone_normalized: string;
  created_at: string;
}

/** As cotações abertas com os itens e os envios dos últimos 30 dias. */
export async function cotacoesAbertas(admin: Db, agora: number): Promise<{ envios: Envio[]; cotacoes: Map<string, CotacaoAberta> }> {
  const desde = new Date(agora - DIAS_DA_COTACAO * 86_400_000).toISOString();
  const { data: abertas, error } = await admin.from("quote_requests").select("id, code, status").eq("status", "open").limit(200);
  if (error) throw new Error(`ler cotações: ${error.message}`);
  const ids = ((abertas ?? []) as Array<{ id: string }>).map((q) => q.id);
  if (!ids.length) return { envios: [], cotacoes: new Map() };
  const [{ data: env, error: e1 }, { data: its, error: e2 }] = await Promise.all([
    admin.from("quote_request_sends").select("quote_request_id, supplier_id, phone_normalized, created_at")
      .in("quote_request_id", ids).gte("created_at", desde).limit(1000),
    admin.from("quote_request_items").select("quote_request_id, position, description, quantity").in("quote_request_id", ids).limit(2000),
  ]);
  if (e1 || e2) throw new Error(`ler envios e itens: ${(e1 ?? e2).message}`);
  const envios = ((env ?? []) as Envio[]).filter((e) => e.phone_normalized);
  const cotacoes = new Map<string, CotacaoAberta>();
  for (const q of (abertas ?? []) as Array<{ id: string; code: string }>) {
    const primeiros = envios.filter((e) => e.quote_request_id === q.id).map((e) => e.created_at).sort();
    if (!primeiros.length) continue;
    const itens = ((its ?? []) as Array<{ quote_request_id: string; position: number; description: string; quantity: number }>)
      .filter((i) => i.quote_request_id === q.id)
      .sort((a, b) => a.position - b.position)
      .map((i): ItemDaCotacao => ({ n: i.position, descricao: i.description, quantidade: Number(i.quantity) || 1 }));
    cotacoes.set(q.id, { quote_request_id: q.id, codigo: q.code, pedido_em: primeiros[0], itens });
  }
  return { envios: envios.filter((e) => cotacoes.has(e.quote_request_id)), cotacoes };
}

// ─── 1. As leituras que o PC devolveu ──────────────────────────────────────────────────────────────────────────────

/** Registra um preço lido, com a regra de record_quote_response: corrige a resposta do mesmo item, nunca empilha. */
async function registrarPreco(
  admin: Db, supplierId: string, p: { quote_request_id: string; n: number; preco_unitario: number | null; prazo_dias: number | null; trecho: string },
): Promise<boolean> {
  const { data: item } = await admin.from("quote_request_items").select("id")
    .eq("quote_request_id", p.quote_request_id).eq("position", p.n).maybeSingle();
  if (!item?.id) return false;
  const { data: antes } = await admin.from("quote_responses").select("id, source, unit_price, lead_time_days")
    .eq("quote_request_id", p.quote_request_id).eq("supplier_id", supplierId).eq("quote_request_item_id", item.id)
    .order("created_at", { ascending: false }).limit(1);
  const existente = ((antes ?? []) as Array<{ id: string; source: string | null; unit_price: number | null; lead_time_days: number | null }>)[0];
  // O que alguém digitou à mão (tela ou "o preço é X") vale mais que a leitura automática.
  if (existente?.source === "manual") return false;
  const campos: Record<string, unknown> = {
    unit_price: p.preco_unitario ?? existente?.unit_price ?? null,
    lead_time_days: p.prazo_dias ?? existente?.lead_time_days ?? null,
    source: "text",
    source_excerpt: p.trecho,
  };
  if (existente) {
    const { error } = await admin.from("quote_responses").update(campos).eq("id", existente.id);
    return !error;
  }
  const { error } = await admin.from("quote_responses").insert({
    quote_request_id: p.quote_request_id, supplier_id: supplierId, quote_request_item_id: item.id, confirmed: false, ...campos,
  });
  return !error;
}

export async function aplicarLeituras(admin: Db, r: Resultado, sMap: Record<string, unknown>, agora: number): Promise<Set<string>> {
  const tocadas = new Set<string>();
  const { data: pend, error } = await admin.from("cotacao_leituras")
    .select("id, job_id, supplier_id, fornecedor, cotacoes, texto_do_fornecedor, criado_em").eq("situacao", "pedido").limit(50);
  if (error) {
    r.erros.push(`ler leituras: ${error.message}`);
    return tocadas;
  }
  const quando = new Date(agora).toISOString();
  const semJob = ((pend ?? []) as Linha[]).filter((p) => !p.job_id && agora - Date.parse(p.criado_em) > 10 * 60_000);
  for (const p of semJob) {
    await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: FALHA_NO_PC, atualizado_em: quando }).eq("id", p.id);
    r.falhas++;
  }
  const comJob = ((pend ?? []) as Linha[]).filter((p) => p.job_id);
  if (!comJob.length) return tocadas;
  const { data: jobs, error: jErr } = await admin.from("ai_jobs").select("id, status, error_code, response").in("id", comJob.map((p) => p.job_id));
  if (jErr) {
    r.erros.push(`ler jobs: ${jErr.message}`);
    return tocadas;
  }
  const porJob = new Map<string, Linha>(((jobs ?? []) as Linha[]).map((j) => [j.id, j]));
  for (const p of comJob) {
    const job = porJob.get(p.job_id);
    if (!job) continue;
    if (job.status === "failed" || job.status === "cancelled") {
      await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: classeDoJobDoPc(job.status, job.error_code), atualizado_em: quando }).eq("id", p.id);
      r.falhas++;
      continue;
    }
    if (job.status !== "completed") continue;
    const cotacoes = (Array.isArray(p.cotacoes) ? p.cotacoes : []) as CotacaoAberta[];
    const dado = job.response && typeof job.response === "object" ? (job.response as Record<string, unknown>).data : null;
    const lida = leituraDaResposta(dado, cotacoes, String(p.texto_do_fornecedor ?? ""));
    if (!lida) {
      await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: RESPOSTA_INVALIDA, atualizado_em: quando }).eq("id", p.id);
      r.falhas++;
      continue;
    }
    let gravados = 0;
    for (const preco of lida.precos) {
      // Só registra em cotação que continua aberta (alguém pode ter fechado enquanto o PC lia).
      const { data: q } = await admin.from("quote_requests").select("status").eq("id", preco.quote_request_id).maybeSingle();
      if (q?.status !== "open") continue;
      if (await registrarPreco(admin, p.supplier_id, preco)) {
        gravados++;
        tocadas.add(preco.quote_request_id);
      }
    }
    r.precos += gravados;
    if (lida.nao_tem_nada) {
      // "Não tenho nenhum desses": sai da cobrança do vigia e não trava o "pronta para fechar".
      for (const c of cotacoes) {
        const { error: dErr } = await admin.from("cotacao_declinadas").upsert(
          { quote_request_id: c.quote_request_id, supplier_id: p.supplier_id, trecho: lida.nao_tem_nada },
          { onConflict: "quote_request_id,supplier_id", ignoreDuplicates: true },
        );
        if (!dErr) tocadas.add(c.quote_request_id);
      }
    }
    await admin.from("cotacao_leituras").update({
      situacao: "pronto", registrados: gravados, resultado: lida, atualizado_em: quando,
    }).eq("id", p.id);
    r.aplicadas++;
    if (lida.precisa_do_dono && lida.motivo_do_dono) {
      const codigos = cotacoes.map((c) => c.codigo);
      r.avisos += await avisarDono(admin, sMap, {
        aviso: {
          fonte: "cotacao_duvida", chave: `cotacao_duvida:${p.id}`, assunto: `cotacao:${p.supplier_id}`, destino: "acorde",
          texto: textoDaDuvida(p.fornecedor, codigos, lida.motivo_do_dono), dados: { codigos, leitura_id: p.id },
        },
        refId: cotacoes[0]?.quote_request_id ?? p.id, source: "aviso_cotacao",
      }, new Date(agora));
    }
  }
  return tocadas;
}

// ─── 2. As respostas novas viram pedido de leitura ─────────────────────────────────────────────────────────────────

export async function pedirLeituras(
  admin: Db, r: Resultado, sMap: Record<string, unknown>, abertas: Awaited<ReturnType<typeof cotacoesAbertas>>, agora: number,
): Promise<void> {
  const assinante = await lerAssinanteDoPc(admin);
  if (!assinante) {
    r.sem_assinante = true;
    return;
  }
  // Um pedido por fornecedor (o número para onde a cotação saiu), com todas as cotações abertas com ele.
  const porFornecedor = new Map<string, { phone: string; envios: Envio[] }>();
  for (const e of abertas.envios) {
    const k = `${e.supplier_id}:${e.phone_normalized}`;
    const v = porFornecedor.get(k) ?? { phone: e.phone_normalized, envios: [] };
    v.envios.push(e);
    porFornecedor.set(k, v);
  }
  if (!porFornecedor.size) return;
  const idsSup = [...new Set(abertas.envios.map((e) => e.supplier_id))];
  const { data: sups } = await admin.from("suppliers").select("id, name, trade_name, display_name").in("id", idsSup);
  const sup = new Map(((sups ?? []) as Linha[]).map((s) => [s.id, s]));
  // A conversa de número da equipe nunca é lida (mesmo que ele esteja num cadastro de fornecedor).
  const equipe = await chavesDaEquipe(admin);

  for (const [, f] of porFornecedor) {
    try {
      const chave = chaveTelefone(f.phone);
      if (!chave || equipe.has(chave)) continue;
      const supplierId = f.envios[0].supplier_id;
      const desde = f.envios.map((e) => e.created_at).sort()[0];
      const { data: msgs, error } = await admin.from("whatsapp_messages")
        .select("id, direction, body, message_type, occurred_at")
        .eq("phone_normalized", f.phone).gte("occurred_at", new Date(Date.parse(desde) - 5 * 60_000).toISOString())
        .order("occurred_at", { ascending: false }).limit(40);
      if (error) { r.erros.push(`conversa: ${error.message}`); continue; }
      const conversa = (msgs ?? []) as Array<MensagemDaConversa & { id: string }>;
      const recebidas = conversa.filter((m) => m.direction === "inbound" && Date.parse(m.occurred_at) >= Date.parse(desde));
      if (!recebidas.length) continue;
      const ultima = recebidas[0];
      if (agora - Date.parse(ultima.occurred_at) < SILENCIO_ANTES_DE_LER_MS) continue; // ainda digitando
      const { data: ja } = await admin.from("cotacao_leituras").select("id").eq("supplier_id", supplierId).eq("ultima_recebida_id", ultima.id).limit(1);
      if ((ja ?? []).length) continue;

      const cotacoes = [...new Set(f.envios.map((e) => e.quote_request_id))].map((id) => abertas.cotacoes.get(id)!).filter(Boolean);
      const fornecedor = nomeDoFornecedor(sup.get(supplierId) ?? null);
      const textoDoFornecedor = recebidas.map(textoLegivel).filter(Boolean).join("\n");
      const soMidia = !textoDoFornecedor.trim();
      const temMidia = recebidas.some(ehMidia);
      const { data: linha, error: iErr } = await admin.from("cotacao_leituras").insert({
        supplier_id: supplierId, phone_normalized: f.phone, fornecedor, ultima_recebida_id: ultima.id,
        ultima_recebida_em: ultima.occurred_at, cotacoes, texto_do_fornecedor: textoDoFornecedor,
        situacao: soMidia ? "sem_texto" : "pedido",
      }).select("id").maybeSingle();
      if (iErr) {
        if (iErr.code !== "23505") r.erros.push(`gravar leitura: ${iErr.message}`);
        continue;
      }
      if (!linha?.id) continue;
      const codigos = cotacoes.map((c) => c.codigo);
      if (temMidia) {
        // Foto ou PDF: a leitura automática não abre (o texto ao lado, se houver, ainda é lido).
        // O dono fica sabendo uma vez por fornecedor por dia.
        r.avisos += await avisarDono(admin, sMap, {
          aviso: {
            fonte: "cotacao_midia", chave: `cotacao_midia:${supplierId}:${new Date(agora - 3 * 3600_000).toISOString().slice(0, 10)}`,
            assunto: `cotacao:${supplierId}`, destino: "acorde", texto: textoDaMidia(fornecedor, codigos), dados: { codigos },
          },
          refId: cotacoes[0].quote_request_id, source: "aviso_cotacao",
        }, new Date(agora));
      }
      if (soMidia) continue;
      const pedido = linhaDoPedidoDeLeitura({ leituraId: linha.id, assinante, fornecedor, cotacoes, conversa, agora });
      const { data: job, error: jErr } = await admin.from("ai_jobs").insert(pedido).select("id").single();
      if (jErr || !job?.id) {
        await admin.from("cotacao_leituras").update({ situacao: "falhou", falha: FALHA_NO_PC }).eq("id", linha.id);
        r.falhas++;
        continue;
      }
      await admin.from("cotacao_leituras").update({ job_id: job.id }).eq("id", linha.id);
      r.pedidas++;
    } catch (err) {
      r.erros.push(`fornecedor: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

// ─── 3. Pronta para fechar ─────────────────────────────────────────────────────────────────────────────────────────

export async function avisarProntas(
  admin: Db, r: Resultado, sMap: Record<string, unknown>, abertas: Awaited<ReturnType<typeof cotacoesAbertas>>, agora: number,
): Promise<void> {
  if (!abertas.cotacoes.size) return;
  const { data: sit, error } = await admin.rpc("cotacoes_em_aberto", { p_agora: new Date(agora).toISOString() });
  if (error) {
    r.erros.push(`situação das cotações: ${error.message}`);
    return;
  }
  const linhas = ((sit ?? []) as SituacaoDoFornecedor[]).filter((l) => abertas.cotacoes.has(l.quote_request_id));
  const ids = [...new Set(linhas.map((l) => l.quote_request_id))];
  if (!ids.length) return;
  const [{ data: cob }, { data: resp }, { data: decl }] = await Promise.all([
    admin.from("cotacao_cobrancas").select("quote_request_id, supplier_id, numero, enviada_em").in("quote_request_id", ids),
    admin.from("quote_responses").select("quote_request_id, supplier_id, quote_request_item_id, unit_price, lead_time_days, quote_request_items(quantity)")
      .in("quote_request_id", ids),
    admin.from("cotacao_declinadas").select("quote_request_id, supplier_id").in("quote_request_id", ids),
  ]);
  for (const id of ids) {
    const daCot = linhas.filter((l) => l.quote_request_id === id);
    const naoTem = new Set(((decl ?? []) as Linha[]).filter((d) => d.quote_request_id === id).map((d) => d.supplier_id as string));
    const cobrancas = new Map<string, Cobrancas>();
    for (const c of ((cob ?? []) as Linha[]).filter((c) => c.quote_request_id === id)) {
      const v = cobrancas.get(c.supplier_id) ?? { n: 0, ultima: null };
      v.n = Math.max(v.n, Number(c.numero) || 0);
      if (!v.ultima || c.enviada_em > v.ultima) v.ultima = c.enviada_em;
      cobrancas.set(c.supplier_id, v);
    }
    if (!prontaParaFechar(daCot, cobrancas, agora, naoTem)) continue;
    const cot = abertas.cotacoes.get(id)!;
    const totais: TotalDoFornecedor[] = [];
    for (const l of daCot.filter((x) => x.situacao !== "sem_resposta" && !naoTem.has(x.supplier_id))) {
      const rs = ((resp ?? []) as Linha[]).filter((x) => x.quote_request_id === id && x.supplier_id === l.supplier_id && x.unit_price != null);
      if (!rs.length) continue;
      const itens = new Set(rs.map((x) => x.quote_request_item_id));
      const total = rs.reduce((s, x) => s + Number(x.unit_price) * (Number(x.quote_request_items?.quantity) || 1), 0);
      const prazos = rs.map((x) => x.lead_time_days).filter((x) => x != null).map(Number);
      totais.push({ fornecedor: l.fornecedor, itens_com_preco: itens.size, total, prazo_max_dias: prazos.length ? Math.max(...prazos) : null });
    }
    if (!totais.length) continue;
    const texto = textoDaProntaParaFechar({
      codigo: cot.codigo, assunto: assuntoDaCotacao(cot.itens), n_itens: cot.itens.length, totais,
      sem_resposta: daCot.filter((l) => l.situacao !== "completo" && !naoTem.has(l.supplier_id)).map((l) => l.fornecedor),
      nao_tem: daCot.filter((l) => naoTem.has(l.supplier_id)).map((l) => l.fornecedor),
    });
    const n = await avisarDono(admin, sMap, {
      aviso: {
        fonte: "cotacao_pronta", chave: `cotacao_pronta:${id}`, assunto: `cotacao_pronta:${id}`, destino: "acorde", texto,
        dados: { cotacao: cot.codigo, quote_request_id: id },
      },
      refId: id, source: "aviso_cotacao",
    }, new Date(agora));
    if (n) { r.prontas++; r.avisos += n; }
  }
}

export async function rodada(admin: Db, agora = Date.now()): Promise<Resultado> {
  const r: Resultado = { ok: true, aplicadas: 0, precos: 0, falhas: 0, pedidas: 0, prontas: 0, avisos: 0, erros: [] };
  try {
    const sMap = await lerConfiguracoes(admin);
    if (!cotacaoSozinhaLigada(sMap[CHAVE_COTACAO_SOZINHA])) {
      r.desligado = true;
      return r;
    }
    await aplicarLeituras(admin, r, sMap, agora);
    const abertas = await cotacoesAbertas(admin, agora);
    await pedirLeituras(admin, r, sMap, abertas, agora);
    await avisarProntas(admin, r, sMap, abertas, agora);
  } catch (err) {
    r.ok = false;
    r.erros.push(err instanceof Error ? err.message : String(err));
  }
  return r;
}

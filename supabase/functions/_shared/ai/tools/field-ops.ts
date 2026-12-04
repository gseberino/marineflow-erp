import type { ToolDef } from "./registry.ts";
import { comFusoDeBrasilia } from "../fuso.ts";
import { acharOS } from "./os-referencia.ts";
import { ehErro } from "./caixa.ts";
import { dayRangeBRT } from "./agenda.ts";
import { filtroQueCruza } from "../../agenda-dia.ts";
import { ehPortaAusente, ehSemDireitoNaPorta, statusSemAPorta } from "../../porta-ausente.ts";
import {
  acharLinha, avisoDeServicoCancelado, numerarComCancelados, rotuloDaLinha, type ServicoCanceladoParaAchar,
} from "../../linhas-da-os.ts";
import { baixarMidia, type ResultadoDoDownload, tipoReal } from "../../comprovantes/midia.ts";

// Operação de campo + agenda inteligente (Fase 2) — SEM schema novo.
// O schema já tinha o necessário: service_orders.check_in_at / check_out_at / technician_notes,
// agenda_tasks e service_order_technicians.
//
// Estas tools são PARA O TÉCNICO usar pelo WhatsApp — por isso NÃO têm restrição de cargo
// (ao contrário das financeiras). Nenhuma delas expõe preço, custo ou margem.

/** Carimbo curto pt-BR para a linha de progresso. */
function carimbo(): string {
  const d = new Date();
  const data = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return `[${data} ${hora}]`;
}

/** Teto de technician_notes (o mesmo da via). */
const TETO_DAS_NOTAS = 8000;

/**
 * Anexa uma linha ao technician_notes preservando o que já estava lá. Devolve { error } quando NÃO gravou:
 * leitura com erro (antes sobrescrevia as notas com só a linha nova), OS sumida, notas no teto (o slice cortava
 * justamente a linha nova) ou update sem linha afetada (RLS).
 */
export async function anexarNota(sb: any, soId: string, linha: string): Promise<{ ok: true } | { error: string }> {
  const { data: so, error: erroLeitura } = await sb.from("service_orders").select("technician_notes").eq("id", soId).maybeSingle();
  if (erroLeitura) return { error: `Não consegui ler as notas da OS (${erroLeitura.message}); a nota NÃO foi gravada.` };
  if (!so) return { error: "OS não encontrada; a nota NÃO foi gravada." };
  const atual = (so.technician_notes || "").trim();
  const novo = atual ? `${atual}\n${linha}` : linha;
  if (novo.length > TETO_DAS_NOTAS) {
    return { error: `As notas do técnico desta OS estão no limite (${TETO_DAS_NOTAS} caracteres); a nota NÃO foi gravada.` };
  }
  const { data: gravou, error: erroGravar } = await sb.from("service_orders").update({ technician_notes: novo }).eq("id", soId).select("id");
  if (erroGravar) return { error: `A nota NÃO foi gravada (${erroGravar.message}).` };
  if (!Array.isArray(gravou) || gravou.length === 0) return { error: "A nota NÃO foi gravada (sem permissão para alterar esta OS)." };
  return { ok: true };
}

// ─── Foto do WhatsApp → aba Fotos da OS (19/11/2026) ───────────────────────────────────────

/** O bucket da aba Fotos (src/components/ServiceOrderPhotos.tsx), privado desde 04/10/2026. */
export const BUCKET_DAS_FOTOS_DA_OS = "service-order-photos";
/** CHECK service_order_photos_photo_type_check. */
export const TIPOS_DE_FOTO_DA_OS = ["before", "progress", "after", "problem"];
const ROTULO_DO_TIPO_DE_FOTO: Record<string, string> = { before: "antes", progress: "durante", after: "depois", problem: "problema" };
/** O que a galeria mostra em qualquer navegador (HEIC não abre no Chrome; vídeo e PDF não são foto). */
const MIMES_DE_FOTO = new Set(["image/jpeg", "image/png", "image/webp"]);

const MOTIVO_DO_DOWNLOAD: Record<string, string> = {
  sem_chave: "a mensagem não tem a referência do WhatsApp para baixar o arquivo",
  midia_indisponivel: "o WhatsApp não tem mais esse arquivo (a mídia expira em cerca de 2 semanas)",
  evolution_fora: "o WhatsApp do sistema não respondeu agora; tente de novo daqui a pouco",
  arquivo_grande: "o arquivo passa de 15 MB",
};

/**
 * Copia a foto de uma mensagem do WhatsApp para a aba Fotos da OS: baixa pela Evolution (o mesmo download dos
 * comprovantes), confere pelos BYTES que é foto, sobe no bucket privado e grava service_order_photos com o caminho
 * (como a tela faz). Se o registro falhar, apaga o arquivo para não deixar órfão. `baixar` é para o teste.
 */
export async function copiarFotoParaAOS(
  ctx: { sb: any; admin: any; userId?: string | null },
  msg: { message_type?: string | null; raw_payload?: unknown },
  soId: string,
  opcoes: { photoType: string; legenda?: string | null; baixar?: (raw: unknown) => Promise<ResultadoDoDownload> },
): Promise<{ ok: true; storage_path: string } | { ok: false; motivo: string }> {
  const tipoMsg = String(msg.message_type ?? "");
  if (tipoMsg !== "image" && tipoMsg !== "document") {
    return { ok: false, motivo: `a mensagem é do tipo "${tipoMsg || "desconhecido"}", não uma foto` };
  }
  const baixado = await (opcoes.baixar ?? baixarMidia)(msg.raw_payload);
  if (!baixado.ok) return { ok: false, motivo: MOTIVO_DO_DOWNLOAD[baixado.erro] ?? "não consegui baixar o arquivo" };
  const tipo = tipoReal(baixado.bytes);
  if (!tipo || !MIMES_DE_FOTO.has(tipo.mime)) {
    return { ok: false, motivo: "o arquivo não é uma foto JPEG, PNG ou WebP" };
  }
  const caminho = `${soId}/${crypto.randomUUID()}.${tipo.ext}`;
  const armazem = ctx.admin.storage.from(BUCKET_DAS_FOTOS_DA_OS);
  const { error: erroUpload } = await armazem.upload(caminho, baixado.bytes, { contentType: tipo.mime });
  if (erroUpload) return { ok: false, motivo: `não consegui guardar a foto (${erroUpload.message})` };
  const { error: erroRegistro } = await ctx.sb.from("service_order_photos").insert({
    service_order_id: soId,
    storage_path: caminho,
    photo_type: opcoes.photoType,
    caption: opcoes.legenda ? String(opcoes.legenda).slice(0, 500) : null,
    uploaded_by: ctx.userId ?? null,
  });
  if (erroRegistro) {
    try { await armazem.remove([caminho]); } catch { /* o arquivo órfão não muda a resposta: a foto não entrou */ }
    return { ok: false, motivo: `não consegui registrar a foto na OS (${erroRegistro.message})` };
  }
  return { ok: true, storage_path: caminho };
}

// ─── Frente operacional (07/10/2026): via do técnico e horário dito ─────────────────────────

const semAcento = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();

/** Dia de hoje em Brasília (YYYY-MM-DD) — Brasília não tem horário de verão desde 2019. */
function diaEmBrasilia(agora: Date, deslocamentoDias = 0): string {
  return new Date(agora.getTime() - 3 * 3600_000 + deslocamentoDias * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Horário DITO → instante ISO. "8h", "08:30", "8h30", "ontem 17h", "2026-10-06T17:00" (sem fuso
 * = Brasília). A tela de "Lançar a via" aceita chegada e saída no passado; check-in/out pelo
 * assistente gravavam só a hora de AGORA — quem conta depois ("cheguei às 8h") ficava com a hora
 * errada. Horário no futuro é recusado: chegada e saída são do que já aconteceu.
 * null = não veio nada.
 */
export function horarioDito(valor: unknown, agora = new Date()): { iso: string } | { error: string } | null {
  if (valor == null || String(valor).trim() === "") return null;
  const bruto = String(valor).trim();
  let iso: string | null = null;
  const s = semAcento(bruto);
  const m0 = s.match(/^(hoje|ontem|anteontem)?\s*(?:as|a)?\s*(\d{1,2})\s*(?:h|:)\s*(\d{2})?\s*(?:min|m)?$/);
  if (m0) {
    const h = Number(m0[2]);
    const min = Number(m0[3] ?? 0);
    if (h > 23 || min > 59) return { error: `Não entendi o horário "${bruto}".` };
    const dia = diaEmBrasilia(agora, m0[1] === "ontem" ? -1 : m0[1] === "anteontem" ? -2 : 0);
    iso = `${dia}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00-03:00`;
  } else {
    const comFuso = comFusoDeBrasilia(bruto);
    if (typeof comFuso === "string" && /^\d{4}-\d{2}-\d{2}T/.test(comFuso)) iso = comFuso;
  }
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return { error: `Não entendi o horário "${bruto}". Diga a hora (ex.: 8h30) ou data e hora.` };
  if (d.getTime() > agora.getTime() + 10 * 60_000) {
    return { error: `O horário ${bruto} ainda não chegou — chegada e saída são do que já aconteceu.` };
  }
  return { iso: d.toISOString() };
}

/** As situações da via, com o rótulo da tela (line-via-tecnico.tsx, SITUACOES_NA_VIA). */
export const SITUACOES_DA_VIA: Record<string, string> = {
  a_fazer: "A fazer",
  so_levantar: "Só levantar (não executar)",
  aguarda_peca: "Aguarda peça",
  feito: "Feito",
  parcial: "Parcial",
  nao_feito: "Não feito",
};

/** Situação como se fala → o valor do CHECK de service_order_services.field_status. */
export function situacaoDita(valor: unknown): string | null {
  const s = semAcento(valor);
  if (!s) return null;
  const direto = s.replace(/ /g, "_");
  if (direto in SITUACOES_DA_VIA) return direto;
  if (/^nao\b.*(feit|fez|realiz|execut)/.test(s) || s === "nao") return "nao_feito";
  if (/parcial|meio feit|metade/.test(s)) return "parcial";
  if (/^(ja )?(feit|pront|conclu|ok|realizad|executad)/.test(s)) return "feito";
  if (/aguard.* peca|espera.* peca|falta peca/.test(s)) return "aguarda_peca";
  if (/levant/.test(s)) return "so_levantar";
  if (/^(a fazer|pendente|fazer)$/.test(s)) return "a_fazer";
  return null;
}

/**
 * Acha a linha de serviço pelo que foi dito: id, NÚMERO da via ("4", "serviço 4", "nº 4"), nome igual, palavras
 * inteiras do nome ("DC-DC", "troca da bomba") ou começo de palavra ("parametriz"). `linhas` na ordem da via
 * (created_at, id): o número é a posição nela. Mais de uma candidata = pergunta ("N · nome"); nunca escolhe sozinho.
 * Embrulho de acharLinha (_shared/linhas-da-os.ts), o achador único das tools. Antes (07/10) o nome casava por pedaço
 * de texto: "4" marcava a linha "…LiFePO4" e "serviço 4" a "Serviço de…", sem perguntar.
 * Na ambiguidade, o `erro` do acharLinha vai junto: é ele que explica o porquê ("pode ser o serviço 4 (a OS tem 2) ou o
 * que tem "quarto" no nome"), e com o ordinal a lista pode ter uma opção só (revisão final, c-5).
 */
export function acharServico<T extends { id: string; name_snapshot?: string | null; created_at?: string | null }>(
  linhas: T[], dito: unknown, cancelados: readonly ServicoCanceladoParaAchar[] = [],
): { linha: T; numero: number } | { opcoes: string[]; erro: string } | { erro: string } | null {
  // Item cancelado (F3): o número conta os cancelados (IC-05). Procura primeiro nos vivos; só se não achar (ou o
  // número cair num cancelado), procura nos cancelados — e aí devolve o aviso, nunca a linha.
  const { vivos, cancelados: cs } = numerarComCancelados(linhas, cancelados);
  const numeradas = vivos.map((l) => ({ id: l.id, numero: l.numero, nome: l.name_snapshot || "Serviço", original: l as T }));
  const r = acharLinha(numeradas, dito);
  if ("linha" in r) return { linha: r.linha.original, numero: r.linha.numero };
  if (r.motivo === "ambiguo") return { opcoes: r.opcoes.map((l) => `${l.numero} · ${l.nome}`), erro: r.erro };
  if (cs.length) {
    const rc = acharLinha(cs.map((c) => ({ id: c.id, numero: c.numero, nome: c.nome || "Serviço", quando: c.cancelado_em })), dito);
    if ("linha" in rc) return { erro: avisoDeServicoCancelado(rc.linha.numero, rc.linha.nome, rc.linha.quando) };
  }
  if (r.motivo === "fora_da_faixa") return { erro: r.erro };
  return null;
}


/** "[Via lançada em dd/mm/aaaa]" — o mesmo cabeçalho de src/lib/lancar-via.ts (registroDaVia). */
function cabecalhoDaVia(agora: Date): string {
  return `[Via lançada em ${agora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}]`;
}

/** Junta embaixo do que já existia, sem perder nada (juntarNotas de src/lib/lancar-via.ts). */
function juntarNotas(atuais: unknown, registro: string): string {
  const antes = String(atuais ?? "").trim();
  if (!registro) return antes;
  return antes ? `${antes}\n\n${registro}` : registro;
}

/** Os status em que a chegada do técnico passa a OS a "em andamento" pela porta (Fase 2, P4). Aguardando o cliente
 *  entra: o técnico chegou, o serviço começou. */
const STATUS_QUE_COMECAM = ["open", "approved", "scheduled", "awaiting_parts", "awaiting_client", "in_progress"];
/** Sem a porta publicada (plano B), os status de onde o check-in de antes passava a OS a em andamento. */
const STATUS_QUE_COMECAVAM_SEM_A_PORTA = ["open", "scheduled", "approved", "awaiting_parts"] as const;

const horaBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export const fieldOpsTools: ToolDef[] = [
  {
    name: "check_in_service_order",
    description:
      "Registra a CHEGADA do técnico no serviço (check-in): marca a hora e move a OS para 'em andamento'. Use quando o técnico disser 'cheguei', 'comecei o serviço', 'estou no barco', 'estou no motorhome'. " +
      "Se ele disser a HORA ('cheguei às 8h', 'ontem cheguei 7h30'), passe em `horario` — sem horário vale agora. Com horário, corrige uma chegada já registrada. Não mexe em preço nem conclui a OS.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "UUID da OS." },
        os: { type: "string", description: "Número da OS como foi dito (OS-00112). Use isto OU service_order_id." },
        horario: { type: "string", description: "Hora da chegada como foi dita: '8h', '08:30', 'ontem 17h' ou data e hora ISO. Omitir = agora." },
        note: { type: "string", description: "Observação inicial opcional (ex.: 'cliente pediu para ver o inversor também')." },
      },
    },
    risk: "low",
    async execute(args, ctx) {
      const { sb } = ctx;
      const achada = await acharOS(ctx, args);
      if (ehErro(achada)) return achada;
      const dito = horarioDito(args.horario);
      if (ehErro(dito)) return dito;
      const { data: so } = await sb
        .from("service_orders")
        .select("id, service_order_number, status, check_in_at")
        .eq("id", achada.id)
        .maybeSingle();
      if (!so) return { error: "OS não encontrada." };
      if (so.status === "cancelled") return { error: "OS cancelada — não dá para fazer check-in." };
      // Sem horário dito, a chegada registrada fica (pedir de novo não muda a hora). Com horário
      // dito, vale o que ele disse — é a correção que a tela "Lançar a via" também permite.
      if (so.check_in_at && !dito) {
        return { ok: true, ja_feito: true, os: so.service_order_number, check_in_em: so.check_in_at, mensagem: "Check-in já estava registrado. Se a hora estiver errada, diga a hora certa." };
      }

      const quando = dito ? dito.iso : new Date().toISOString();
      // Agenda de Produção, Fase 2 (P4, 24/10/2026): o status vai pela porta única do banco
      // (os_transicionar_status, via 'check_in'), com o início = a hora resolvida — ela grava o
      // check_in_at junto quando ele estava vazio e nunca o sobrescreve. Concluída, faturada e orçamento
      // não passam pela porta: só a hora, como antes.
      let statusFinal = String(so.status);
      const passaPelaPorta = STATUS_QUE_COMECAM.includes(statusFinal);
      // Revisão da Fase 2: a chegada é fato e nunca se perde. Sem a porta publicada (o código antes da migration) ou
      // com quem chega fora da OS (42501), a hora é gravada mesmo assim; o status segue o caminho de antes ou fica com o
      // administrador.
      let gravaAHora = !!so.check_in_at || !passaPelaPorta;
      let semPorta = false;
      let aviso: string | null = null;
      if (passaPelaPorta) {
        const { data: porta, error: erroPorta } = await sb.rpc("os_transicionar_status", {
          p_os: so.id, p_para: "in_progress", p_via: "check_in", p_autor: ctx.userId ?? null, p_check_in: quando,
        });
        if (erroPorta && ehPortaAusente(erroPorta)) {
          gravaAHora = true;
          semPorta = true;
        } else if (erroPorta && ehSemDireitoNaPorta(erroPorta)) {
          gravaAHora = true;
          aviso = "A chegada ficou registrada; o status da OS quem muda é o administrador.";
        } else if (erroPorta) {
          throw erroPorta;
        } else {
          if (porta?.ok === false) return { error: String(porta.texto ?? "O status da OS não mudou.") };
          statusFinal = String(porta?.para ?? statusFinal);
        }
      }
      // A hora dita corrige a chegada já registrada (a porta não sobrescreve), e a OS que não passa pela
      // porta grava só a hora.
      if (gravaAHora) {
        const { error } = await sb.from("service_orders").update({ check_in_at: quando }).eq("id", so.id);
        if (error) throw error;
      }
      // PLANO B (porta-ausente.ts): o patch de antes da porta — de aberta, agendada, aprovada ou aguardando peças
      // para em andamento.
      if (semPorta && (await statusSemAPorta(sb, so.id, "in_progress", STATUS_QUE_COMECAVAM_SEM_A_PORTA))) {
        statusFinal = "in_progress";
      }

      const hora = dito ? ` (chegada às ${horaBR(quando)})` : "";
      const nota = await anexarNota(
        sb, so.id, args.note ? `${carimbo()} Check-in${hora}: ${args.note}` : `${carimbo()} Check-in do técnico${hora}.`,
      );

      return {
        ok: true, os: so.service_order_number, check_in_em: quando, status: statusFinal,
        ...(so.check_in_at ? { corrigido_de: so.check_in_at } : {}),
        ...(aviso ? { aviso } : {}),
        ...("error" in nota ? { nota_nao_gravada: `A chegada foi registrada, mas ${nota.error}` } : {}),
      };
    },
  },
  {
    name: "check_out_service_order",
    description:
      "Registra a SAÍDA do técnico (check-out): marca a hora de término e grava o relato do que foi feito. Use quando o técnico disser 'terminei', 'saí do barco', 'saí do motorhome', 'finalizei o serviço'. " +
      "Se ele disser a HORA ('saí às 17h'), passe em `horario` — sem horário vale agora. NÃO conclui a OS nem fatura — concluir é decisão de quem administra, feita pela tela (botão Concluir da OS).",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "UUID da OS." },
        os: { type: "string", description: "Número da OS como foi dito (OS-00112). Use isto OU service_order_id." },
        horario: { type: "string", description: "Hora da saída como foi dita: '17h', '17:30', 'ontem 18h' ou data e hora ISO. Omitir = agora." },
        note: { type: "string", description: "Relato do que foi feito (recomendado)." },
      },
    },
    risk: "low",
    async execute(args, ctx) {
      const { sb } = ctx;
      const achada = await acharOS(ctx, args);
      if (ehErro(achada)) return achada;
      const dito = horarioDito(args.horario);
      if (ehErro(dito)) return dito;
      const { data: so } = await sb
        .from("service_orders")
        .select("id, service_order_number, status, check_in_at, check_out_at")
        .eq("id", achada.id)
        .maybeSingle();
      if (!so) return { error: "OS não encontrada." };
      if (so.status === "cancelled") return { error: "OS cancelada — não dá para fazer check-out." };

      const agora = dito ? dito.iso : new Date().toISOString();
      if (so.check_in_at && new Date(agora) < new Date(so.check_in_at)) {
        return { error: `A saída (${horaBR(agora)}) ficaria antes da chegada registrada (${horaBR(so.check_in_at)}). Confira a hora.` };
      }
      const { error } = await sb.from("service_orders").update({ check_out_at: agora }).eq("id", so.id);
      if (error) throw error;

      const hora = dito ? ` (saída às ${horaBR(agora)})` : "";
      const linha = args.note ? `${carimbo()} Check-out${hora}: ${args.note}` : `${carimbo()} Check-out do técnico${hora}.`;
      const nota = await anexarNota(sb, so.id, linha);

      // Duração só faz sentido se houve check-in.
      let duracao: string | null = null;
      if (so.check_in_at) {
        const min = Math.max(0, Math.round((new Date(agora).getTime() - new Date(so.check_in_at).getTime()) / 60000));
        duracao = min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
      }
      return {
        ok: true,
        os: so.service_order_number,
        check_out_em: agora,
        duracao_no_local: duracao,
        ...("error" in nota ? { nota_nao_gravada: `A saída foi registrada, mas ${nota.error}` } : {}),
        lembrete: "A OS continua no status atual — concluir/faturar é decisão de quem administra.",
      };
    },
  },
  {
    name: "update_service_order_via",
    description:
      "Lança a VIA DO TÉCNICO de uma OS — o mesmo que a tela 'Lançar a via' e a situação de cada serviço no cartão da OS: " +
      "marca um, vários ou TODOS os serviços como feito, parcial, não feito, aguarda peça, só levantar ou a fazer (com o motivo quando parcial ou não feito), " +
      "e grava chegada e saída com o horário DITO (pode ser no passado), o relato (vai para as notas do técnico) e o material além do previsto (vai para as notas internas). " +
      "Use para 'na OS-00112 a instalação do DC-DC ficou feita e a parametrização parcial, falta o cabo', 'a troca da bomba não foi feita: cliente não liberou', " +
      "'marca todos os serviços da OS-00108 como feitos', 'cheguei às 8h e saí às 17h na OS-00112', 'o serviço 3 ficou feito'. Aceita o NÚMERO da OS. " +
      "O serviço é achado pelo NÚMERO dele na via ('3', 'serviço 3', 'nº 3' — o campo numero de get_service_order), pelo nome (palavras inteiras) ou pelo item_id; " +
      "se servir para mais de um, a tool devolve as opções ('N · nome') e não grava nada. Não conclui nem fatura a OS.",
    input_schema: {
      type: "object",
      properties: {
        os: { type: "string", description: "Número da OS como foi dito (OS-00112). Use isto OU service_order_id." },
        service_order_id: { type: "string", description: "UUID da OS." },
        servicos: {
          type: "array",
          description: "Um item por serviço citado.",
          items: {
            type: "object",
            properties: {
              servico: { type: "string", description: "O serviço como foi dito: o NÚMERO dele na via ('3', 'serviço 3', 'nº 3'), o nome (ou palavras dele) ou o item_id de get_service_order." },
              situacao: { type: "string", description: "feito | parcial | nao_feito | aguarda_peca | so_levantar | a_fazer (pode vir como se fala: 'não foi feito', 'ficou pela metade')." },
              motivo: { type: "string", description: "Obrigatório quando parcial ou não feito: o que faltou / por que não foi feito." },
            },
            required: ["servico", "situacao"],
          },
        },
        todos: { type: "string", description: "Situação para TODOS os serviços da OS ('feito' em 'marca todos como feitos')." },
        motivo_todos: { type: "string", description: "Motivo para todos, quando 'todos' for parcial ou não feito." },
        chegada: { type: "string", description: "Hora da chegada como foi dita: '8h', '08:30', 'ontem 7h30' ou data e hora ISO." },
        saida: { type: "string", description: "Hora da saída como foi dita: '17h', '17:30', 'ontem 18h' ou data e hora ISO." },
        relato: { type: "string", description: "O que o técnico encontrou / deixou pendente / pediu para vigiar (vai para as notas do técnico, que saem no documento da OS)." },
        material_extra: { type: "string", description: "Material usado além do previsto (vai para as notas internas, que o cliente não vê)." },
      },
    },
    risk: "low",
    async execute(args, ctx) {
      // Frente operacional (07/10/2026). Caminho da tela: use-lancar-via.ts grava, linha a linha,
      // field_status/field_status_note em service_order_services e, numa só atualização,
      // check_in_at/check_out_at e as notas em service_orders. Não há função do banco nem
      // gatilho para isto; a tool faz o mesmo, com as mesmas regras de src/lib/lancar-via.ts:
      // "feito" limpa o motivo; o relato e o material entram EMBAIXO do que já existia.
      // Diferença de propósito: tudo é conferido ANTES de gravar — um serviço não achado ou
      // ambíguo devolve a pergunta sem ter gravado metade do pedido.
      const { sb } = ctx;
      const achada = await acharOS(ctx, args);
      if (ehErro(achada)) return achada;
      if (achada.status === "cancelled") return { error: `${achada.numero} está cancelada — a via não se lança em OS cancelada.` };

      // Na ordem da via (created_at, id): o "serviço 3" do dono é o 3 da via e da tela.
      const { data: linhas, error: erroLinhas } = await sb
        .from("service_order_services")
        .select("id, created_at, name_snapshot, field_status, field_status_note")
        .eq("service_order_id", achada.id)
        .order("created_at", { ascending: true }).order("id", { ascending: true });
      if (erroLinhas) return { error: `Não consegui ler os serviços da ${achada.numero}: ${erroLinhas.message}` };
      const servicosDaOS = (linhas ?? []) as Array<{ id: string; created_at?: string | null; name_snapshot: string | null; field_status: string | null; field_status_note: string | null }>;
      // Item cancelado (F3): o serviço cancelado conta no número (o 3 continua 3) e recusa a via (IC-05).
      const { data: canceladosLidos, error: erroCancelados } = await sb
        .from("service_order_itens_cancelados")
        .select("id, ordem_em, nome, cancelado_em")
        .eq("service_order_id", achada.id)
        .eq("tipo", "servico")
        .order("ordem_em", { ascending: true }).order("id", { ascending: true });
      if (erroCancelados) return { error: `Não consegui ler os itens cancelados da ${achada.numero}: ${erroCancelados.message}` };
      const canceladosDaOS = (canceladosLidos ?? []) as ServicoCanceladoParaAchar[];
      const numeradas = numerarComCancelados(servicosDaOS, canceladosDaOS).vivos;
      const numeroDe = new Map(numeradas.map((l) => [l.id, l.numero]));
      // "1 · Instalação…": a lista que acompanha toda pergunta, com o número da via.
      const nomes = numeradas.map((l) => rotuloDaLinha({ numero: l.numero, nome: l.name_snapshot || "Serviço" }));

      // 1) Situação de cada serviço — tudo resolvido antes de gravar.
      const mudancas = new Map<string, { field_status: string; field_status_note?: string | null }>();
      const problemas: string[] = [];
      const marcar = (linha: { id: string; name_snapshot: string | null; field_status_note: string | null }, situacaoBruta: unknown, motivoBruto: unknown) => {
        const situacao = situacaoDita(situacaoBruta);
        const nome = linha.name_snapshot || "Serviço";
        if (!situacao) { problemas.push(`"${situacaoBruta}" não é uma situação da via (feito, parcial, não feito, aguarda peça, só levantar, a fazer) — serviço ${nome}.`); return; }
        const motivo = String(motivoBruto ?? "").trim();
        if ((situacao === "parcial" || situacao === "nao_feito") && !motivo) {
          problemas.push(`${nome} ficou ${SITUACOES_DA_VIA[situacao].toLowerCase()}: qual o motivo? (o que faltou / por que não foi feito)`);
          return;
        }
        // Como a tela: "feito" limpa o motivo; parcial/não feito gravam o motivo; nas situações
        // de antes do serviço (a fazer, só levantar, aguarda peça) o motivo só muda se foi dito.
        const mudanca: { field_status: string; field_status_note?: string | null } = { field_status: situacao };
        if (situacao === "feito") mudanca.field_status_note = null;
        else if (motivo) mudanca.field_status_note = motivo.slice(0, 500);
        mudancas.set(linha.id, mudanca);
      };

      if (args.todos != null && String(args.todos).trim() !== "") {
        if (servicosDaOS.length === 0) return { error: `${achada.numero} não tem serviços lançados — não há o que marcar na via.` };
        for (const linha of servicosDaOS) marcar(linha, args.todos, args.motivo_todos);
      }
      for (const item of Array.isArray(args.servicos) ? args.servicos : []) {
        const achado = acharServico(servicosDaOS, item?.servico, canceladosDaOS);
        if (!achado) { problemas.push(`Não achei o serviço "${item?.servico}" na ${achada.numero}. Serviços da OS: ${nomes.join("; ") || "nenhum"}.`); continue; }
        // Fora da faixa e ambiguidade: a frase do acharLinha, que diz o porquê ("casa com mais de um serviço…", "pode ser o
        // serviço 4 (a OS tem 2) ou o que tem "quarto" no nome…"). A frase fixa "serve para mais de um serviço" ficava
        // falsa com uma opção só (revisão final, c-5).
        if ("erro" in achado) { problemas.push(`${achado.erro} (${achada.numero})`); continue; }
        marcar(achado.linha, item?.situacao, item?.motivo);
      }

      // 2) Chegada e saída com o horário dito.
      const chegadaDita = horarioDito(args.chegada);
      if (ehErro(chegadaDita)) problemas.push(`Chegada: ${chegadaDita.error}`);
      const saidaDita = horarioDito(args.saida);
      if (ehErro(saidaDita)) problemas.push(`Saída: ${saidaDita.error}`);
      const chegada = ehErro(chegadaDita) ? null : chegadaDita;
      const saida = ehErro(saidaDita) ? null : saidaDita;
      if (problemas.length) return { error: problemas.join(" "), nada_gravado: true, servicos_da_os: nomes };

      const relato = String(args.relato ?? "").trim();
      const material = String(args.material_extra ?? "").trim();
      if (mudancas.size === 0 && !chegada && !saida && !relato && !material) {
        return { error: "Nada para lançar: diga a situação dos serviços, a chegada/saída, o relato ou o material além do previsto.", servicos_da_os: nomes };
      }

      const { data: so, error: erroOS } = await sb
        .from("service_orders")
        .select("id, check_in_at, check_out_at, technician_notes, internal_notes")
        .eq("id", achada.id)
        .maybeSingle();
      if (erroOS) return { error: `Não consegui ler a ${achada.numero}: ${erroOS.message}` };
      if (!so) return { error: "OS não encontrada." };
      const inicio = chegada ? chegada.iso : so.check_in_at;
      const fim = saida ? saida.iso : so.check_out_at;
      if ((chegada || saida) && inicio && fim && new Date(fim) < new Date(inicio)) {
        return { error: `A saída (${horaBR(fim)}) ficaria antes da chegada (${horaBR(inicio)}). Confira os horários.`, nada_gravado: true };
      }

      // 3) Grava — linha a linha, como a tela.
      let gravadas = 0;
      for (const [id, mudanca] of mudancas) {
        const { error } = await sb.from("service_order_services").update(mudanca).eq("id", id);
        if (error) {
          return { error: `Falhou ao gravar a situação de um serviço (${error.message}). ${gravadas} de ${mudancas.size} já tinham sido gravados; chegada, saída e notas não foram.` };
        }
        gravadas++;
      }
      const agora = new Date();
      const patch: Record<string, string> = {};
      if (chegada) patch.check_in_at = chegada.iso;
      if (saida) patch.check_out_at = saida.iso;
      if (relato) patch.technician_notes = juntarNotas(so.technician_notes, `${cabecalhoDaVia(agora)}\nO que encontrei / pendente / vigiar: ${relato}`).slice(0, 8000);
      if (material) patch.internal_notes = juntarNotas(so.internal_notes, `${cabecalhoDaVia(agora)}\nMaterial além do previsto: ${material}`).slice(0, 8000);
      if (Object.keys(patch).length) {
        const { error } = await sb.from("service_orders").update(patch).eq("id", achada.id);
        if (error) throw error;
      }

      // 4) Como ficou a via inteira — o que falta é o que o dono quer saber em seguida.
      const depois = servicosDaOS.map((l) => {
        const m = mudancas.get(l.id);
        const situacao = m?.field_status ?? l.field_status ?? "a_fazer";
        const motivo = m && "field_status_note" in m ? m.field_status_note : l.field_status_note;
        return {
          numero: numeroDe.get(l.id)!, servico: l.name_snapshot || "Serviço", situacao: SITUACOES_DA_VIA[situacao] ?? situacao,
          ...(motivo ? { motivo } : {}), mudou: !!m,
        };
      });
      return {
        ok: true,
        os: achada.numero,
        servicos_atualizados: depois.filter((d) => d.mudou).map(({ mudou: _m, ...d }) => d),
        ainda_nao_feitos: depois.filter((d) => d.situacao !== SITUACOES_DA_VIA.feito).map(({ mudou: _m, ...d }) => d),
        ...(chegada ? { chegada: horaBR(chegada.iso) } : {}),
        ...(saida ? { saida: horaBR(saida.iso) } : {}),
        ...(relato ? { relato_gravado_nas_notas_do_tecnico: true } : {}),
        ...(material ? { material_gravado_nas_notas_internas: true } : {}),
        lembrete: "A via não conclui nem fatura a OS — concluir é pela tela (botão Concluir da OS).",
      };
    },
  },
  {
    name: "log_service_order_progress",
    description:
      "Registra uma nota de PROGRESSO do serviço na OS — texto no histórico, sem medir tempo. Use para relatos do dia a dia: 'troquei as duas baterias', 'faltou peça X', 'cliente pediu mais um serviço'. Se veio de áudio, registre o que foi falado. " +
      "NÃO use quando a frase disser QUANTO TEMPO durou ('trabalhei 2h', 'fiquei 1h30 lá', 'foram 45 minutos') — isso é APONTAMENTO DE HORA e vai em log_service_order_hours, que grava a duração de verdade e entra no controle de tempo da OS. Uma nota de progresso não registra hora nenhuma. " +
      "Na dúvida entre as duas: tem número de duração na frase? então é log_service_order_hours.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "UUID da OS." },
        note: { type: "string", description: "O que aconteceu / foi feito." },
      },
      required: ["service_order_id", "note"],
    },
    risk: "low",
    async execute(args, { sb }) {
      const { data: so } = await sb.from("service_orders").select("id, service_order_number, status").eq("id", args.service_order_id).maybeSingle();
      if (!so) return { error: "OS não encontrada." };
      if (so.status === "cancelled") return { error: "OS cancelada — não aceita novas notas." };
      const nota = await anexarNota(sb, so.id, `${carimbo()} ${args.note}`);
      if ("error" in nota) return nota;
      return { ok: true, os: so.service_order_number, registrado: args.note };
    },
  },
  {
    name: "attach_photo_to_service_order",
    description:
      "Coloca uma FOTO recebida no WhatsApp na aba FOTOS da OS (antes / durante / depois / problema): baixa a imagem do WhatsApp, guarda no arquivo de fotos da OS e liga a mensagem à OS. " +
      "Use o message_id que veio de read_supplier_messages ou da conversa. Só foto (JPEG/PNG/WebP): vídeo, áudio e PDF não entram na aba Fotos. " +
      "Se a foto não puder ser baixada (o WhatsApp apaga a mídia em cerca de 2 semanas), a resposta diz que ela NÃO entrou na aba Fotos — repita isso ao usuário, não diga que anexou.",
    input_schema: {
      type: "object",
      properties: {
        message_id: { type: "string", description: "UUID da mensagem do WhatsApp que contém a foto." },
        service_order_id: { type: "string", description: "UUID da OS." },
        photo_type: {
          type: "string",
          enum: ["before", "progress", "after", "problem"],
          description: "before = antes, progress = durante (padrão), after = depois, problem = problema encontrado.",
        },
        note: { type: "string", description: "Legenda opcional (ex.: 'antes da troca')." },
      },
      required: ["message_id", "service_order_id"],
    },
    risk: "low",
    async execute(args, ctx) {
      const { sb } = ctx;
      const { data: msg, error: erroMsg } = await sb
        .from("whatsapp_messages")
        .select("id, message_type, service_order_id, raw_payload")
        .eq("id", args.message_id)
        .maybeSingle();
      if (erroMsg) return { error: `Não consegui ler a mensagem (${erroMsg.message}).` };
      if (!msg) return { error: "Mensagem não encontrada." };
      const { data: so, error: erroOS } = await sb
        .from("service_orders").select("id, service_order_number").eq("id", args.service_order_id).maybeSingle();
      if (erroOS) return { error: `Não consegui ler a OS (${erroOS.message}).` };
      if (!so) return { error: "OS não encontrada." };
      const tipoDeFoto = TIPOS_DE_FOTO_DA_OS.includes(String(args.photo_type)) ? String(args.photo_type) : "progress";

      // De verdade (19/11): antes só gravava whatsapp_messages.service_order_id e dizia "anexado ao serviço", mas a
      // aba Fotos da OS lê service_order_photos — a foto nunca aparecia lá.
      const copia = await copiarFotoParaAOS(ctx, msg, so.id, { photoType: tipoDeFoto, legenda: args.note ?? null });
      const { error: erroLigar } = await sb.from("whatsapp_messages").update({ service_order_id: so.id }).eq("id", msg.id);

      if (!copia.ok) {
        return {
          ok: false,
          os: so.service_order_number,
          error: `A foto NÃO entrou na aba Fotos da ${so.service_order_number}: ${copia.motivo}.` +
            (erroLigar ? "" : " A mensagem ficou ligada à OS só no histórico do WhatsApp."),
          ligada_no_historico_do_whatsapp: !erroLigar,
        };
      }
      const nota = args.note ? await anexarNota(sb, so.id, `${carimbo()} Foto anexada: ${args.note}`) : null;
      return {
        ok: true,
        os: so.service_order_number,
        na_aba_fotos: true,
        tipo_de_foto: ROTULO_DO_TIPO_DE_FOTO[tipoDeFoto],
        legenda: args.note || null,
        ...(erroLigar ? { aviso: "A foto está na aba Fotos, mas a mensagem não ficou ligada à OS no histórico do WhatsApp." } : {}),
        ...(nota && "error" in nota ? { nota_nao_gravada: nota.error } : {}),
      };
    },
  },
  {
    name: "check_technician_availability",
    description:
      "Mostra a AGENDA de um técnico num dia de Brasília: tarefas da agenda e OS do dia (inclusive a OS de vários dias em curso), em ordem de horário — e avisa se um horário proposto conflita. Use antes de agendar ('dá pra encaixar o João amanhã 14h?'). " +
      "OS de vários dias que cobre o horário proposto volta em os_de_varios_dias_no_horario, com aviso e livre = null: a agenda ainda não sabe os turnos dele nela — pergunte antes de encaixar.",
    input_schema: {
      type: "object",
      properties: {
        technician_user_id: { type: "string", description: "UUID do técnico (use list_technicians)." },
        date: { type: "string", description: "Dia a consultar (YYYY-MM-DD). Padrão: o dia do horário proposto, ou hoje." },
        proposed_start: { type: "string", description: "Horário proposto (ISO) para checar conflito, opcional." },
        proposed_end: { type: "string", description: "Fim do horário proposto (ISO), opcional." },
      },
      required: ["technician_user_id"],
    },
    risk: "low",
    async execute(args, { sb }) {
      // O dia de Brasília (23/10/2026, D6): o dia padrão era o de UTC — depois das 21 h, "hoje" já
      // era amanhã — e a janela T00:00:00/T23:59:59 sem fuso era lida em UTC (21 h de ontem às 21 h
      // de hoje). Sem date vale o dia do horário proposto: "amanhã 14h" é amanhã, não hoje.
      const { from, to, day: dia } = dayRangeBRT(args.date || args.proposed_start);
      // Hora proposta sem fuso é hora de Brasília (fuso.ts), como nas tools que gravam.
      const propostoIni = args.proposed_start ? String(comFusoDeBrasilia(args.proposed_start)) : null;
      const propostoFim = args.proposed_end ? String(comFusoDeBrasilia(args.proposed_end)) : null;

      // Tarefas e OS por INTERSEÇÃO com o dia (D4): a OS que começou ontem e termina amanhã também
      // ocupa hoje. Leitura que falha sobe — engolida, a resposta dizia "livre" sem ter lido nada.
      const { data: tarefas, error: erroTarefas } = await sb
        .from("agenda_tasks")
        .select("id, title, scheduled_start_at, scheduled_end_at, status, location")
        .eq("assignee_user_id", args.technician_user_id)
        .lt("scheduled_start_at", to)
        .or(filtroQueCruza(from));
      if (erroTarefas) throw erroTarefas;

      // OS agendadas para este técnico (vínculo em service_order_technicians).
      const { data: vinc, error: erroVinc } = await sb
        .from("service_order_technicians")
        .select("service_order_id")
        .eq("user_id", args.technician_user_id);
      if (erroVinc) throw erroVinc;
      const soIds = ((vinc as any[]) || []).map((v) => v.service_order_id).filter(Boolean);
      let oss: any[] = [];
      if (soIds.length) {
        const { data, error: erroOss } = await sb
          .from("service_orders")
          .select("id, service_order_number, scheduled_start_at, scheduled_end_at, status, clients(name)")
          .in("id", soIds)
          .lt("scheduled_start_at", to)
          .or(filtroQueCruza(from))
          .neq("status", "cancelled");
        if (erroOss) throw erroOss;
        oss = (data as any[]) || [];
      }

      const deMs = Date.parse(from), ateMs = Date.parse(to);
      const compromissos = [
        ...((tarefas as any[]) || []).map((t) => ({
          tipo: "tarefa", titulo: t.title, inicio: t.scheduled_start_at, fim: t.scheduled_end_at, status: t.status, local: t.location || null,
        })),
        ...oss.map((o) => {
          // A OS que passa da meia-noite (começou antes deste dia ou termina depois) é de vários dias.
          const variosDias = Date.parse(o.scheduled_start_at) < deMs || (!!o.scheduled_end_at && Date.parse(o.scheduled_end_at) > ateMs);
          return {
            tipo: "OS", titulo: `${o.service_order_number}${o.clients?.name ? ` — ${o.clients.name}` : ""}`,
            inicio: o.scheduled_start_at, fim: o.scheduled_end_at, status: o.status, local: null,
            ...(variosDias ? { varios_dias: true } : {}),
          };
        }),
      ].sort((a, b) => new Date(a.inicio || 0).getTime() - new Date(b.inicio || 0).getTime());

      // Conflito = sobreposição real de intervalos. Com a OS de vários dias ele é só INFORMATIVO: a
      // OS guarda uma janela corrida (06:00 de segunda às 18:00 de quarta), não os turnos em que o
      // técnico está nela — dizer "ocupado às 20 h" seria inventar. Os turnos são da Fase 2.
      let conflito: any = null;
      const variosDiasNoHorario: any[] = [];
      if (propostoIni) {
        const pIni = new Date(propostoIni).getTime();
        const pFim = propostoFim ? new Date(propostoFim).getTime() : pIni + 60 * 60000;
        for (const c of compromissos) {
          const cIni = c.inicio ? new Date(c.inicio).getTime() : null;
          if (cIni === null) continue;
          const cFim = c.fim ? new Date(c.fim).getTime() : cIni + 60 * 60000;
          if (!(pIni < cFim && cIni < pFim)) continue;
          if ((c as { varios_dias?: boolean }).varios_dias) variosDiasNoHorario.push(c);
          else if (!conflito) conflito = c;
        }
      }

      return {
        dia,
        compromissos,
        total: compromissos.length,
        horario_proposto: args.proposed_start || null,
        conflito,
        livre: propostoIni ? (conflito ? false : variosDiasNoHorario.length ? null : true) : null,
        ...(variosDiasNoHorario.length
          ? {
            os_de_varios_dias_no_horario: variosDiasNoHorario.map((c) => c.titulo),
            aviso: `O técnico está numa OS de vários dias que cobre este horário (${variosDiasNoHorario.map((c) => c.titulo).join("; ")}). A agenda guarda só o início e o fim dela, sem os turnos: pergunte a quem administra se ele estará nela neste horário antes de encaixar.`,
          }
          : {}),
      };
    },
  },
];

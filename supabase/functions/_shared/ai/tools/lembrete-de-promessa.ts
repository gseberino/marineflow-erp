// A tool enviar_lembrete_de_promessa (cobrança, fatia 4b — dono, 01/12/2026): o "sim" do dono no lembrete da PROMESSA de
// pagamento — na véspera ("combinado para amanhã") e no dia ("combinado para hoje") da data que o cliente prometeu.
//
// Quem cria a pendência: a rotina receivable-reminders (na mesma leva dos lembretes antes do vencimento) e o próprio
// assistente, quando o dono pede ajuste num desses lembretes ("sim, mas tira o emoji"). A conferência mora em
// _shared/receivables/lembrete-de-promessa.ts: o cartão, o retrato e o envio perguntam a MESMA coisa. No "sim": as travas de
// novo com dado fresco (o dinheiro entrou no Extrato = não manda), o retrato (mudou até o "sim", não envia), o portão de
// horário e destinatário, a chave lembrete-promessa:<promessa>:<véspera|dia> (o que já saiu não sai de novo) e, enviado, o
// contato 'whatsapp_sent' na cobrança (a lista "a cobrar" mostra como "último aviso"). Modo de teste: vai ao número de
// teste, chave com ":teste" e nada registrado na cobrança.
import { blockTechnician, lerRetrato, type ToolDef } from "./registry.ts";
import { sendWhatsapp } from "./whatsapp.ts";
import { registrarEnvioDaCobranca } from "./cobrancas.ts";
import { guardaDeEnvio } from "../comms/send-guard.ts";
import { registrarEnvio } from "../comms/send-log.ts";
import { desviadoPorTeste } from "../../whatsapp/marcar-enviado.ts";
import { horaEmBrasilia } from "../../receivables/cobrar-juntas.ts";
import {
  ACAO_DO_LEMBRETE_DE_PROMESSA,
  chaveDoLembreteDePromessa,
  type LembreteDePromessa,
  lembreteDePromessaRecusado,
  montarLembreteDePromessa,
  oQueMudouNoLembreteDePromessa,
  relogioDoLembreteDePromessa,
  retratoDaPendenciaDaPromessa,
  SEM_CARGO_DO_LEMBRETE_DE_PROMESSA,
  SEM_RETRATO_DO_LEMBRETE_DE_PROMESSA,
} from "../../receivables/lembrete-de-promessa.ts";

export const lembreteDePromessaTools: ToolDef[] = [
  {
    name: ACAO_DO_LEMBRETE_DE_PROMESSA,
    description:
      "Manda ao cliente o lembrete da PROMESSA de pagamento (contato_id = a promessa registrada), na véspera ou no dia da data " +
      "prometida, com o vencido em aberto dele. A rotina diária já prepara esses lembretes e pede o 'sim' ao dono; use esta tool " +
      "quando ele pedir ajuste num deles (custom_message = o texto INTEIRO novo). A chamada já pede o 'sim' mostrando o número, o " +
      "valor conferido e a mensagem exata: não pergunte antes. Recusa promessa que não é para hoje/amanhã, promessa substituída " +
      "por outra mais nova, cobrança paga/cancelada, cliente sem vencido, entrada do cliente esperando no Extrato, abaixo do " +
      "piso, opt-out, cadastro genérico e sem telefone.",
    input_schema: {
      type: "object",
      properties: {
        contato_id: { type: "string", description: "O id da promessa (o que veio na referência do pedido da rotina)." },
        custom_message: { type: "string", description: "Só quando o dono ditar a frase: o texto INTEIRO que vai ao cliente." },
      },
      required: ["contato_id"],
    },
    // Mensagem a cliente, com valor, em nome da empresa: como o lembrete de cobrança.
    risk: "high",
    // Escrito aqui (não importado): constante importada na carga do módulo já deu TDZ no import circular das tools.
    roles: ["admin", "financial"],
    retratoDaPendencia: (args, ctx) => retratoDaPendenciaDaPromessa(ctx.admin, args),
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      if (ctx.userRole !== "admin" && ctx.userRole !== "financial") return { error: SEM_CARGO_DO_LEMBRETE_DE_PROMESSA, nada_enviado: true };
      const retrato = lerRetrato(args);
      if (!retrato) return { error: SEM_RETRATO_DO_LEMBRETE_DE_PROMESSA, nada_enviado: true };
      let l: LembreteDePromessa | { error: string };
      try {
        l = await montarLembreteDePromessa(ctx.sb, ctx.admin, args);
      } catch (e) {
        return { error: `Nada foi enviado: não consegui conferir a promessa agora (${String((e as Error)?.message ?? e)}). Peça de novo.`, nada_enviado: true };
      }
      if (lembreteDePromessaRecusado(l)) return { error: `Nada foi enviado: ${l.error}`, nada_enviado: true };
      const mudou = oQueMudouNoLembreteDePromessa(retrato, l);
      if (mudou) {
        return { error: `Nada foi enviado: ${mudou} depois do pedido. Peça de novo que eu confiro e mostro a mensagem atualizada.`, nada_enviado: true };
      }
      const agora = relogioDoLembreteDePromessa.agora();
      const base = { tipo: "cobranca" as const, audiencia: "cliente" as const, entityKind: "client" as const, entityId: l.clienteId, phone: l.telefone, preview: l.texto };
      const g = guardaDeEnvio(l.texto, {
        tipo: "cobranca", audiencia: "cliente", canal: "whatsapp", destinatarioIdentificado: true, texto: l.texto,
        horaBrasilia: horaEmBrasilia(agora),
      });
      if (g.bloqueado) {
        await registrarEnvio(ctx.admin, { ...base, status: "blocked", blockCode: g.codigoBloqueio });
        return { error: g.motivo, nada_enviado: true };
      }
      const modoTeste = desviadoPorTeste(ctx.settings);
      const r = await sendWhatsapp(l.telefone, l.texto, ctx.jwt, chaveDoLembreteDePromessa(l.contatoId, l.etapa, modoTeste), ctx.userId);
      const ok = (r as { ok?: boolean }).ok === true;
      await registrarEnvio(ctx.admin, { ...base, status: ok ? "sent" : "failed" });
      if (ok && modoTeste) {
        const texto = (r as { deduplicated?: boolean }).deduplicated
          ? "Este lembrete já tinha saído para o número de TESTE (modo de teste ligado); não reenviei. Nada foi registrado na cobrança."
          : "O modo de teste do WhatsApp está ligado: o lembrete foi para o número de TESTE, NÃO para o cliente. Nada foi registrado na cobrança. Diga isso.";
        return { ...r, enviado_para: "o número de TESTE do WhatsApp (modo de teste ligado), não o cliente", aviso: texto, message: texto };
      }
      if (ok && !(r as { deduplicated?: boolean }).deduplicated) {
        const nota = `Lembrete da promessa (${l.etapa === "vespera" ? "véspera" : "no dia"}) de ${l.prometidoPara.split("-").reverse().slice(0, 2).join("/")}`;
        const aviso = await registrarEnvioDaCobranca(ctx.admin, l.cobranca, ctx.userId || null, nota);
        if (aviso) return { ...r, aviso };
      }
      return { ...r, ...(g.avisos.length ? { avisos_estilo: g.avisos } : {}) };
    },
  },
];

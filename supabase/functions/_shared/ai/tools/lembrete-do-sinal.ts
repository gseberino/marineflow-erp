// A tool enviar_lembrete_do_sinal (cobrança — dono, 01/12/2026: "1. opção A … só com o meu sim" e "4. COM a chave Pix"):
// o "sim" do dono no lembrete do SINAL do orçamento aprovado que aguarda o sinal há 2 dias úteis ou mais.
//
// Quem cria a pendência: a rotina receivable-reminders (na mesma leva dos outros lembretes) e o próprio assistente, quando o
// dono pede ajuste ("sim, mas tira o emoji"). A conferência mora em _shared/receivables/lembrete-do-sinal.ts. No "sim": as
// travas de novo com dado fresco (sinal pago ou entrada do cliente no Extrato = não manda), o retrato, o portão de horário e
// a chave lembrete-sinal:<orçamento>:<desde> (uma por aprovação). Modo de teste: número de teste e chave com ":teste".
import { blockTechnician, lerRetrato, type ToolDef } from "./registry.ts";
import { sendWhatsapp } from "./whatsapp.ts";
import { guardaDeEnvio } from "../comms/send-guard.ts";
import { registrarEnvio } from "../comms/send-log.ts";
import { desviadoPorTeste } from "../../whatsapp/marcar-enviado.ts";
import { horaEmBrasilia } from "../../receivables/cobrar-juntas.ts";
import {
  ACAO_DO_LEMBRETE_DO_SINAL,
  chaveDoLembreteDoSinal,
  type LembreteDoSinal,
  lembreteDoSinalRecusado,
  montarLembreteDoSinal,
  oQueMudouNoLembreteDoSinal,
  relogioDoLembreteDoSinal,
  retratoDaPendenciaDoSinal,
  SEM_CARGO_DO_LEMBRETE_DO_SINAL,
  SEM_RETRATO_DO_LEMBRETE_DO_SINAL,
} from "../../receivables/lembrete-do-sinal.ts";

export const lembreteDoSinalTools: ToolDef[] = [
  {
    name: ACAO_DO_LEMBRETE_DO_SINAL,
    description:
      "Manda ao cliente o lembrete do SINAL de um orçamento aprovado que aguarda o sinal há 2 dias úteis ou mais " +
      "(service_order_id), com o valor do sinal (a conta da condição de pagamento) e a chave Pix das Configurações. A rotina " +
      "diária já prepara esses lembretes e pede o sim ao dono; use esta tool quando ele pedir ajuste num deles (custom_message = " +
      "o texto INTEIRO novo) ou pedir o lembrete do sinal de um orçamento. A chamada já pede o sim mostrando o número, o valor e " +
      "a mensagem exata: não pergunte antes. Recusa orçamento que não aguarda sinal, sinal pago, menos de 2 dias úteis, entrada " +
      "do cliente esperando no Extrato, sem chave Pix, opt-out, cadastro genérico e sem telefone.",
    input_schema: {
      type: "object",
      properties: {
        service_order_id: { type: "string", description: "O id do orçamento (o que veio na referência do pedido da rotina)." },
        custom_message: { type: "string", description: "Só quando o dono ditar a frase: o texto INTEIRO que vai ao cliente." },
      },
      required: ["service_order_id"],
    },
    // Mensagem a cliente, com valor, em nome da empresa: como o lembrete de cobrança.
    risk: "high",
    // Escrito aqui (não importado): constante importada na carga do módulo já deu TDZ no import circular das tools.
    roles: ["admin", "financial"],
    retratoDaPendencia: (args, ctx) => retratoDaPendenciaDoSinal(ctx.admin, args),
    async execute(args, ctx) {
      const blocked = blockTechnician(ctx);
      if (blocked) return blocked;
      if (ctx.userRole !== "admin" && ctx.userRole !== "financial") return { error: SEM_CARGO_DO_LEMBRETE_DO_SINAL, nada_enviado: true };
      const retrato = lerRetrato(args);
      if (!retrato) return { error: SEM_RETRATO_DO_LEMBRETE_DO_SINAL, nada_enviado: true };
      let l: LembreteDoSinal | { error: string };
      try {
        l = await montarLembreteDoSinal(ctx.sb, ctx.admin, args);
      } catch (e) {
        return { error: `Nada foi enviado: não consegui conferir o orçamento agora (${String((e as Error)?.message ?? e)}). Peça de novo.`, nada_enviado: true };
      }
      if (lembreteDoSinalRecusado(l)) return { error: `Nada foi enviado: ${l.error}`, nada_enviado: true };
      const mudou = oQueMudouNoLembreteDoSinal(retrato, l);
      if (mudou) {
        return { error: `Nada foi enviado: ${mudou} depois do pedido. Peça de novo que eu confiro e mostro a mensagem atualizada.`, nada_enviado: true };
      }
      const agora = relogioDoLembreteDoSinal.agora();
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
      const r = await sendWhatsapp(l.telefone, l.texto, ctx.jwt, chaveDoLembreteDoSinal(l.ordem.id, l.aguardandoDesde, modoTeste), ctx.userId);
      const ok = (r as { ok?: boolean }).ok === true;
      await registrarEnvio(ctx.admin, { ...base, status: ok ? "sent" : "failed" });
      if (ok && modoTeste) {
        const texto = (r as { deduplicated?: boolean }).deduplicated
          ? "Este lembrete já tinha saído para o número de TESTE (modo de teste ligado); não reenviei. Nada foi marcado."
          : "O modo de teste do WhatsApp está ligado: o lembrete foi para o número de TESTE, NÃO para o cliente. Nada foi marcado. Diga isso.";
        return { ...r, enviado_para: "o número de TESTE do WhatsApp (modo de teste ligado), não o cliente", aviso: texto, message: texto };
      }
      return { ...r, ...(g.avisos.length ? { avisos_estilo: g.avisos } : {}) };
    },
  },
];

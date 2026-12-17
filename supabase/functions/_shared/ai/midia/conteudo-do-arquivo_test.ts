import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { leuTextoDeFora, leuTextoDeForaNoJob, riscoDepoisDeTextoDeFora } from "../texto-de-fora.ts";
import { textoDaMensagem, midiaNaoLida, notaDasMidias } from "../tools/whatsapp-history.ts";
import {
  blocoDoArquivoDoDono,
  conteudoLimpo,
  corpoDaMensagemLida,
  leituraLigada,
  MARCA_DO_ARQUIVO,
  mascararCpf,
  temTextoLegivel,
  textoDeFora,
  textoDoTurnoComBloco,
} from "./conteudo-do-arquivo.ts";

Deno.test("chave midia_ao_modelo: só 'on'/'ligado'/'true' liga; ausente = desligada", () => {
  assertEquals(leituraLigada({ midia_ao_modelo: "on" }), true);
  assertEquals(leituraLigada({ midia_ao_modelo: " Ligado " }), true);
  assertEquals(leituraLigada({ midia_ao_modelo: "off" }), false);
  assertEquals(leituraLigada({}), false);
  assertEquals(leituraLigada(null), false);
});

Deno.test("CPF formatado sai mascarado; CNPJ, telefone e valor ficam", () => {
  const t = mascararCpf("CPF 123.456.789-09 · CNPJ 12.345.678/0001-90 · (48) 99999-0000 · R$ 1.234,56");
  assertEquals(t, "CPF ***.***.789-09 · CNPJ 12.345.678/0001-90 · (48) 99999-0000 · R$ 1.234,56");
});

Deno.test("conteúdo cortado no teto diz que cortou; lixo de OCR não é texto legível", () => {
  assertStringIncludes(conteudoLimpo("a".repeat(50), 10), "[cortado");
  assertEquals(temTextoLegivel(" . - "), false);
  assertEquals(temTextoLegivel("R$ 12"), true);
});

Deno.test("o turno com o bloco do arquivo conta como leitura de fora (os dois caminhos) e sobe o risco do cadastro", () => {
  const t = textoDoTurnoComBloco("cadastra esse fornecedor", blocoDoArquivoDoDono({ ok: true, tipo: "foto", fonte: "ocr", texto: "NAUTICA SUL LTDA", paginas: 1 }));
  assert(t.startsWith("cadastra esse fornecedor\n\n" + MARCA_DO_ARQUIVO));
  assertEquals(leuTextoDeFora(null, t), true);
  assertEquals(leuTextoDeForaNoJob({ metadata: {} }, false, t), true);
  assertEquals(riscoDepoisDeTextoDeFora("create_supplier", "low", leuTextoDeFora(null, t)).risco, "medium");
  // sem o bloco, nada muda
  assertEquals(leuTextoDeFora(null, "cadastra esse fornecedor"), false);
});

Deno.test("texto de fora: rótulo antes, conteúdo entre marcas; corpo gravado com 📷/📄 e o nome do arquivo", () => {
  const corpo = corpoDaMensagemLida({ ok: true, tipo: "pdf", fonte: "pdf_texto", texto: "Item 1 R$ 10", paginas: 1, nome: "orc.pdf" });
  assertEquals(corpo, "📄 [orc.pdf] Item 1 R$ 10");
  const t = textoDeFora(corpo, "texto do PDF");
  assert(t.startsWith("TEXTO DE FORA"));
  assertStringIncludes(t, "<<<\n📄 [orc.pdf] Item 1 R$ 10\n>>>");
  assertEquals(corpoDaMensagemLida({ ok: true, tipo: "foto", fonte: "ocr", texto: "X Y Z", paginas: 1 }), "📷 X Y Z");
});

Deno.test("get_whatsapp_conversation: foto com legenda e PDF pelo nome aparecem como NÃO lidos, com o id e a nota", () => {
  assertEquals(textoDaMensagem({ body: "orcamento.pdf", message_type: "document" }), "📎 arquivo (não lido): orcamento.pdf");
  assertEquals(textoDaMensagem({ body: "olha isso", message_type: "image" }), "📷 imagem (não lida) — legenda: olha isso");
  assertEquals(textoDaMensagem({ body: "📄 Item R$ 10", message_type: "document" }), "📄 Item R$ 10");
  assertEquals(midiaNaoLida({ body: "📷 lido", message_type: "image" }), false);
  assertEquals(midiaNaoLida({ body: "[image]", message_type: "image" }), true);
  assertEquals(midiaNaoLida({ body: "oi", message_type: "text" }), false);
  const nota = notaDasMidias([{ body: "[image]", message_type: "image" }, { body: "oi", message_type: "text" }]);
  assertStringIncludes(String(nota), "1 foto(s)/arquivo(s)");
  assertStringIncludes(String(nota), "read_supplier_media(message_id)");
  assertEquals(notaDasMidias([{ body: "oi", message_type: "text" }]), null);
});

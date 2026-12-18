// Canonical types for the WhatsApp provider abstraction layer.
// O EvolutionProvider implementa WhatsAppProvider (o Z-API saiu em 06/10/2026).

export type SendResult =
  | { ok: true; providerMessageId: string }
  // incerto: a falha não prova que a mensagem não saiu (tempo esgotado, conexão caída no meio).
  | { ok: false; error: string; retryable: boolean; incerto?: boolean };

// Canonical inbound event — fields actually used by the MarineFlow webhook handler.
export type IncomingMessageEvent = {
  from: string;          // normalized phone digits with DDI (e.g. "5547999999999")
  messageId: string;     // provider-specific message ID
  fromMe: boolean;
  text: string | null;
  messageType: "text" | "image" | "audio" | "video" | "document";
  mediaUrl: string | null;
  senderName: string | null;
  timestamp: number;     // ms since epoch
  // Campos novos (comprovantes, 11/10/2026), todos opcionais e calculados À PARTE: `text` e
  // `messageType` seguem exatamente como antes (quotes.ts depende de body === "[document]").
  // Vêm da mensagem desembrulhada de ephemeral/viewOnce/documentWithCaption.
  mediaKind?: "image" | "document" | null; // foto ou documento (vídeo/áudio/figurinha = null)
  caption?: string | null;                 // SÓ a legenda; nunca o nome do arquivo
  mimetype?: string | null;                // o que o WhatsApp declarou
  fileName?: string | null;                // nome do documento (informativo)
  quotedId?: string | null;                // id da mensagem citada (data.contextInfo.stanzaId)
  // (15/12/2026) A mensagem que a HBR mandou PELA API da Evolution (evento send.message), fora da fila do ERP: o PC, o
  // conector, um script. Antes ela não entrava no histórico, e o retorno tratava a resposta do contato como de número novo.
  enviadaPelaApi?: boolean;
};

// Conteúdo de um Status/Stories do WhatsApp.
export type StatusContent = {
  type: "text" | "image" | "video";
  content: string;            // texto (type=text) OU URL da mídia (image/video)
  caption?: string;           // legenda (image/video)
  backgroundColor?: string;   // só type=text
  font?: number;              // só type=text
  allContacts?: boolean;      // default true — publica para todos os contatos
  statusJidList?: string[];   // opcional: segmenta quem vê (JIDs)
};

export interface WhatsAppProvider {
  sendText(to: string, message: string): Promise<SendResult>;
  sendLink(
    to: string,
    message: string,
    linkUrl: string,
    title?: string,
    description?: string,
    imageUrl?: string,
  ): Promise<SendResult>;
  sendDocument(
    to: string,
    fileUrl: string,
    fileName: string,
    caption?: string,
  ): Promise<SendResult>;
  checkNumberExists(to: string): Promise<boolean>;
  // Returns null for unrecognized/ignored payloads (presence, typing, groups, etc.)
  parseIncomingWebhook(payload: unknown): IncomingMessageEvent | null;

  // ─── Capacidades OPCIONAIS (aditivas) ──────────────────────────────────────
  // Opcional na interface (o EvolutionProvider implementa). Os callers
  // DEVEM usar feature-guard (ex.: provider.sendImage?.(...)). Nunca quebra o caminho
  // vivo de mensagens: só adiciona.
  /** Envia uma imagem ao chat (vitrine de produto, arte promocional). */
  sendImage?(to: string, imageUrl: string, caption?: string): Promise<SendResult>;
  /** Publica um Status/Stories (texto/imagem/vídeo). */
  sendStatus?(content: StatusContent): Promise<SendResult>;
  /** Envia uma enquete tappável (agendamento, qualificação). */
  sendPoll?(to: string, name: string, options: string[], selectableCount?: number): Promise<SendResult>;
  /** Reage a uma mensagem existente (acuse de recebimento humano). */
  sendReaction?(to: string, messageId: string, fromMe: boolean, emoji: string): Promise<SendResult>;
  /** Sinaliza presença ("digitando…"/"gravando…"). */
  sendPresence?(to: string, presence: "composing" | "recording" | "paused", delayMs?: number): Promise<SendResult>;
  /** Marca uma mensagem como lida (dá o "visto" natural ao assumir o atendimento). */
  markRead?(to: string, messageId: string, fromMe: boolean): Promise<SendResult>;
}

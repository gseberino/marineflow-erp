// O cartão do "sim" do pedido de cotação (04/12/2026). Pedido do dono: "mostra o texto de cada fornecedor para meu
// OK". Antes o cartão só listava nomes — e, sem supplier_ids nos argumentos (o caso normal: "manda para os da
// cotação"), nem isso: saía só "Cotação: COT-x". Agora mostra a cotação, cada fornecedor com o telefone (e quem NÃO
// vai receber, e por quê) e o TEXTO EXATO que sai, montado pela mesma função da tool (mensagem-da-cotacao.ts).
// Leitura que falha ou cotação que não está aberta = linha "⚠️" (o cartão vira recusa: nada sai sem conferir).
import { mensagemDaCotacao } from "./mensagem-da-cotacao.ts";
import { nomeDoFornecedor } from "./melhor-compra.ts";
import { normalizePhoneNumber } from "../whatsapp/normalize.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mesma régua de número da tool (normalizePhoneNumber + 55 com 12 ou 13 dígitos). */
function telefoneQueRecebe(phone: unknown): string | null {
  const d = normalizePhoneNumber(String(phone ?? ""));
  return d.startsWith("55") && (d.length === 12 || d.length === 13) ? d : null;
}

export async function resumirEnvioDeCotacao(
  // deno-lint-ignore no-explicit-any
  admin: any,
  args: Record<string, unknown>,
  opcoes: { empresa?: string | null; teste: boolean },
): Promise<string> {
  const ref = String(args?.quote_request_id ?? "").trim();
  if (!ref) return "⚠️ Falta dizer qual cotação mandar. Nada foi enviado.";
  const digitos = ref.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  let q = admin.from("quote_requests").select("id, code, status, sent_supplier_ids");
  q = UUID_RE.test(ref) ? q.eq("id", ref) : q.eq("code", `COT-${digitos.padStart(5, "0")}`);
  const { data: req, error } = await q.maybeSingle();
  if (error) throw new Error(error.message ?? "falha ao ler a cotação");
  if (!req) return `⚠️ Cotação ${ref} não encontrada. Nada foi enviado.`;
  if (req.status !== "open") return `⚠️ A cotação ${req.code} não está aberta. Nada foi enviado.`;

  const { data: itens, error: erroItens } = await admin
    .from("quote_request_items").select("position, description, quantity")
    .eq("quote_request_id", req.id).order("position", { ascending: true });
  if (erroItens) throw new Error(erroItens.message ?? "falha ao ler os itens");
  if (!(itens ?? []).length) return `⚠️ A cotação ${req.code} não tem itens. Nada foi enviado.`;

  const pedidos: string[] = Array.isArray(args?.supplier_ids) && (args.supplier_ids as unknown[]).length
    ? [...new Set((args.supplier_ids as unknown[]).map(String))]
    : ((req.sent_supplier_ids as string[] | null) ?? []);
  if (!pedidos.length) return `⚠️ A cotação ${req.code} não tem fornecedor. Diga para quem mandar.`;
  const { data: sups, error: erroSups } = await admin
    .from("suppliers").select("id, name, trade_name, phone, opt_out_whatsapp").in("id", pedidos);
  if (erroSups) throw new Error(erroSups.message ?? "falha ao ler os fornecedores");
  // deno-lint-ignore no-explicit-any
  const porId = new Map(((sups ?? []) as any[]).map((s) => [s.id, s]));

  let recebem = 0;
  const linhas = pedidos.map((id) => {
    const s = porId.get(id);
    if (!s) return "- (fornecedor não encontrado) — não vai";
    const nome = nomeDoFornecedor(s);
    if (s.opt_out_whatsapp) return `- ${nome} — 🚫 pediu para não receber, não vai`;
    if (!telefoneQueRecebe(s.phone)) return `- ${nome} — ⚠️ ${s.phone ? "telefone inválido" : "sem WhatsApp cadastrado"}, não vai`;
    recebem++;
    return `- ${nome} — ${s.phone}`;
  });
  // Recusa numa linha só (resumoQueRecusa só recusa sem quebra de linha): quem não recebe e por quê, separados por ";".
  if (!recebem) return `⚠️ Nenhum fornecedor da ${req.code} tem WhatsApp válido (${linhas.map((l) => l.replace(/^- /, "")).join("; ")}). Nada foi enviado.`;

  const texto = mensagemDaCotacao({ empresa: opcoes.empresa, codigo: req.code, itens: itens ?? [], observacao: args?.notes as string | null });
  return [
    `Cotação *${req.code}* pelo WhatsApp da HBR, para ${recebem} fornecedor(es):`,
    ...linhas,
    ...(opcoes.teste ? ["🧪 Modo de teste ligado: tudo vai para o número de teste, nenhum fornecedor recebe."] : []),
    "",
    "Texto que cada um recebe:",
    "———",
    texto,
    "———",
  ].join("\n");
}

// Configurações da empresa (valores de app_settings: hora, margem, comissão, imposto, deslocamento) e
// permissões por cargo.
//
// Parte do system prompt do assistente (montado em ../../prompt.ts, na ordem de lá). O texto aqui vai ao modelo
// como está: mudar uma vírgula muda o prompt (e o snapshot de prompt/equivalencia_test.ts).
import { linhaDoImpostoNoPrompt } from "../../aliquota-do-imposto.ts";

/** ════ CONFIGURAÇÕES DA EMPRESA ════ */
export function configuracoesDaEmpresa(settings: Record<string, string>): string {
  return `════ CONFIGURAÇÕES DA EMPRESA ════
- Empresa: ${settings.company_name || "HBR Marine"}
- Valor hora mão de obra: R$ ${settings.default_hourly_rate || "0"}/h (referência quando não há preço definido)
- Margem de lucro padrão: ${settings.default_profit_margin || "30"}% (alerte ADMIN se OS estiver abaixo de 20%)
- Comissão padrão: ${settings.default_commission_rate || "0"}%
${linhaDoImpostoNoPrompt(settings)}
- Deslocamento: R$ ${settings.travel_km_rate || "1.10"}/km | 1 técnico: R$ ${settings.travel_hourly_1 || "90"}/h | 2 técnicos: R$ ${settings.travel_hourly_2 || "170"}/h | 3 técnicos: R$ ${settings.travel_hourly_3 || "250"}/h
- Multiplicadores: urgência ${settings.travel_urgency_mult || "1.5"}x | FDS/feriado ${settings.travel_weekend_mult || "1.3"}x
- Chave PIX e dados bancários (banco, agência, conta, titular): não ficam aqui. O dono pediu ("qual a chave Pix?", "me passa os dados do banco") → consultar_dados_para_receber, que lê das Configurações na hora. Nunca escreva a chave nem a conta de cabeça: os textos de cobrança e de valores (resumo, cobrar_juntas, lembretes) já põem a chave sozinhos.
`;
}

/** ════ PERMISSÕES ════ */
export function permissoes(): string {
  return `════ PERMISSÕES ════
- TECHNICIAN: apenas dúvidas técnicas, agendamentos, visualizar OS e inserir dados operacionais. Não deve acessar preços, financeiro, produtos ou configurações.
- ADMIN: acesso irrestrito.
- O banco de dados impõe RLS — operações não permitidas falharão no backend.
`;
}

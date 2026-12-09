// Smoke de render do PORTAL PÚBLICO — a única tela do sistema que um cliente
// abre sozinho, por um link de WhatsApp, sem ninguém do lado para socorrer.
//
// Existe porque o portal passou a montar o PDF pela função única do ERP
// (NOVO-lev-14) em vez de ter a sua própria cópia. `tsc` e build não pegam erro
// de render — ver a memória `feedback_validar_por_render`.
//
// Os mocks devolvem SEMPRE a mesma referência: objeto novo a cada chamada faz os
// `useEffect` da página entrarem em laço, e o teste trava em vez de falhar.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PublicServiceOrderView from './PublicServiceOrderView';
import { buildHTMLDocument, type PDFData, type PDFOptions } from '@/lib/pdf-generator';

// O que o botão Baixar entrega ao gerador. O download de verdade (servidor/html2pdf) não
// roda aqui; o desenho roda, com as MESMAS opções, em buildHTMLDocument.
const baixados = vi.hoisted(() => [] as Array<{ dados: PDFData; opcoes: PDFOptions }>);
vi.mock('@/lib/pdf-generator', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/pdf-generator')>();
  return {
    ...real,
    downloadPDF: async (dados: PDFData, opcoes: PDFOptions) => { baixados.push({ dados, opcoes }); },
  };
});

const ORDEM: Record<string, unknown> = {
  id: 'os-1',
  service_order_number: 'ORÇ-00074',
  status: 'draft',
  client_id: 'c-1',
  vessel_id: null,
  created_at: '2026-08-01T12:00:00Z',
  problem_description: 'Trocar banco de baterias',
  grand_total: 12000,
  labor_cost_total: 4000,
  parts_cost_total: 8000,
  travel_cost_total: 0,
  discount_amount: 0,
  tax_amount: 0,
  operational_cost_total: 0,
  // 7, e não 15: o literal do gerador é 15, então só um número diferente prova que a
  // validade do orçamento chegou ao PDF.
  quote_validity_days: 7,
  share_token: 'tok-1',
  signed_at: null,
  requires_resignature: false,
};

const AJUSTES = [
  { key: 'company_name', value: 'HBR Marine Solutions' },
  { key: 'public_view_show_service_prices', value: 'true' },
  { key: 'public_view_allow_signature', value: 'true' },
];

// Um construtor de consulta que responde a qualquer encadeamento e termina
// devolvendo o que a tabela pedida tem. Sem isto seria um mock por chamada.
/** Tabelas cuja leitura deve falhar (19/11/2026: itens ilegíveis não podem virar orçamento vazio). */
const FALHAS = new Set<string>();

function fazerCliente(porTabela: Record<string, any>) {
  const cliente = {
    from: (tabela: string) => {
      const dados = porTabela[tabela] ?? [];
      if (FALHAS.has(tabela)) {
        const erro = { data: null, error: { message: 'tempo esgotado' } };
        const qe: any = {
          select: () => qe, eq: () => qe, is: () => qe, not: () => qe, in: () => qe, order: () => qe, limit: () => qe,
          maybeSingle: async () => erro, single: async () => erro,
          then: (r: any) => Promise.resolve(erro).then(r),
        };
        return qe;
      }
      const q: any = {
        select: () => q,
        eq: () => q,
        is: () => q,
        not: () => q,
        in: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: Array.isArray(dados) ? dados[0] ?? null : dados, error: null }),
        single: async () => ({ data: Array.isArray(dados) ? dados[0] ?? null : dados, error: null }),
        then: (r: any) => Promise.resolve({ data: dados, error: null }).then(r),
      };
      return q;
    },
  };
  return cliente;
}

const TABELAS = {
  service_orders: [ORDEM],
  clients: [{ id: 'c-1', name: 'Cliente Teste', phone: '(47) 99999-0000' }],
  vessels: [],
  service_order_parts: [],
  service_order_services: [],
  app_settings: AJUSTES,
  service_order_signatures: [],
  payment_condition_presets: [],
};

const cliente = fazerCliente(TABELAS);
// A imagem da assinatura vem da edge assinatura-do-link (bucket privado desde 29/09/2026).
const LINK_TEMPORARIO = 'https://sb.example/storage/v1/object/sign/signatures/os-1/1.png?token=t';
const invocar = vi.hoisted(() => vi.fn(async () => ({
  data: { imagem_url: 'https://sb.example/storage/v1/object/sign/signatures/os-1/1.png?token=t' }, error: null,
})));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { ...fazerCliente({}), functions: { invoke: invocar } } }));
vi.mock('@/integrations/supabase/share-client', () => ({ createShareClient: () => cliente }));

const abrir = () =>
  render(
    <MemoryRouter initialEntries={['/view/tok-1']}>
      <Routes>
        <Route path="/view/:token" element={<PublicServiceOrderView />} />
      </Routes>
    </MemoryRouter>,
  );

describe('PublicServiceOrderView — smoke de render', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    baixados.length = 0;
  });

  it('carrega o documento do link sem crashar', async () => {
    abrir();
    await waitFor(() => expect(screen.getByText(/ORÇ-00074/)).toBeTruthy());
    expect(screen.getByText(/Cliente Teste/)).toBeTruthy();
  });

  // O botão existe e diz o que faz. Chamava printPDF, que abre a janela de
  // impressão — no celular do cliente, é onde a pessoa desiste (NOVO-lev-15).
  it('itens ilegíveis: a página não abre (e não há como assinar um orçamento vazio)', async () => {
    FALHAS.add('service_order_parts');
    try {
      abrir();
      expect(await screen.findByText(/Não consegui carregar os itens deste documento/)).toBeTruthy();
      expect(screen.queryByText(/ORÇ-00074/)).toBeNull();
      expect(screen.queryByRole('button', { name: /assinar/i })).toBeNull();
    } finally {
      FALHAS.clear();
    }
  });

  it('oferece baixar o PDF', async () => {
    abrir();
    await waitFor(() => expect(screen.getByText(/Baixar PDF/i)).toBeTruthy());
  });

  // Até 26/09/2026 o PDF do portal saía "Válido por 15 dias" para qualquer orçamento: as
  // opções não levavam validade e o gerador caía no literal.
  it('o PDF baixado leva a validade do PRÓPRIO orçamento', async () => {
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: /Baixar PDF/i }));
    await waitFor(() => expect(baixados).toHaveLength(1));
    const { dados, opcoes } = baixados[0];
    expect(opcoes.validity).toEqual({ mode: 'days', days: 7 });
    expect(dados.documentType).toBe('quote');
    // criado em 01/08/2026 (09h de Brasília) + 7 dias
    expect(buildHTMLDocument(dados, opcoes)).toContain('Válido por 7 dias (até 08/08/2026)');
  });

  // O anônimo não enxerga app_settings.quote_validity_days (whitelist), então sem a do
  // orçamento o padrão é 15 — e nunca "NaN dias".
  it('sem validade no orçamento, o PDF cai em 15 dias', async () => {
    const original = ORDEM.quote_validity_days;
    ORDEM.quote_validity_days = null;
    try {
      abrir();
      fireEvent.click(await screen.findByRole('button', { name: /Baixar PDF/i }));
      await waitFor(() => expect(baixados).toHaveLength(1));
      expect(baixados[0].opcoes.validity).toEqual({ mode: 'days', days: 15 });
      expect(buildHTMLDocument(baixados[0].dados, baixados[0].opcoes)).toContain('Válido por 15 dias');
    } finally {
      ORDEM.quote_validity_days = original;
    }
  });

  // Com data fixa a tela do portal mostra "Validade: dd/mm/aaaa" e a R19 avisa no dia
  // seguinte a ela; o PDF baixado dizia "Válido por 7 dias" (até 26/09/2026).
  it('com data fixa, o PDF sai com "Válido até" a MESMA data da tela', async () => {
    ORDEM.quote_validity_date = '2026-08-20';
    try {
      abrir();
      fireEvent.click(await screen.findByRole('button', { name: /Baixar PDF/i }));
      await waitFor(() => expect(baixados).toHaveLength(1));
      expect(baixados[0].opcoes.validity).toEqual({ mode: 'date', date: '2026-08-20', days: 7 });
      expect(buildHTMLDocument(baixados[0].dados, baixados[0].opcoes)).toContain('Válido até 20/08/2026');
    } finally {
      delete ORDEM.quote_validity_date;
    }
  });

  // 09/12/2026 (bug relatado pelo dono: "data agendada aparecendo no orçamento"): o PDF já tirava a data do orçamento
  // (documento.ts, agendado só na OS), mas o cartão do portal mostrava "Agendamento" e se chamava "Ordem de Serviço".
  it('orçamento com data agendada: nem o portal nem o PDF mostram a data; a OS mostra', async () => {
    ORDEM.scheduled_start_at = '2026-08-10T13:00:00Z';
    try {
      abrir();
      await waitFor(() => expect(screen.getByText(/ORÇ-00074/)).toBeTruthy());
      expect(screen.queryByText('Agendamento')).toBeNull();
      expect(screen.getByText('Orçamento')).toBeTruthy();
      fireEvent.click(await screen.findByRole('button', { name: /Baixar PDF/i }));
      await waitFor(() => expect(baixados).toHaveLength(1));
      const { dados, opcoes } = baixados[0];
      expect(buildHTMLDocument(dados, opcoes)).not.toContain('Agendado para');
      // A mesma ordem como OS: o PDF leva a data (a regra é do tipo do documento, não da página).
      expect(buildHTMLDocument({ ...dados, documentType: 'service_order' }, opcoes)).toContain('Agendado para');
    } finally {
      delete ORDEM.scheduled_start_at;
    }
  });

  it('OS com data agendada: o portal mostra o Agendamento', async () => {
    ORDEM.scheduled_start_at = '2026-08-10T13:00:00Z';
    ORDEM.status = 'in_progress';
    try {
      abrir();
      await waitFor(() => expect(screen.getByText('Agendamento')).toBeTruthy());
      expect(screen.getByText('Ordem de Serviço')).toBeTruthy();
    } finally {
      delete ORDEM.scheduled_start_at;
      ORDEM.status = 'draft';
    }
  });

  // Desde 29/09/2026 o bucket das assinaturas é privado e o banco guarda só o caminho. O
  // cliente sem login vê a imagem por um link temporário que a edge dá depois de conferir o
  // token; o caminho gravado nunca vai para o <img> (não abriria, e não é link).
  it('assinado: a imagem vem do link temporário da assinatura-do-link', async () => {
    ORDEM.signed_at = '2026-08-02T12:00:00Z';
    (TABELAS as Record<string, unknown>).service_order_signatures = [{
      id: 's-1', signature_image_url: 'os-1/1.png', accepted_name: 'Cliente Teste',
      signed_at: '2026-08-02T12:00:00Z', superseded_at: null, document_hash: 'h',
    }];
    try {
      abrir();
      const img = await screen.findByAltText('Assinatura do cliente');
      expect(img.getAttribute('src')).toBe(LINK_TEMPORARIO);
      expect(invocar).toHaveBeenCalledWith('assinatura-do-link', { body: { share_token: 'tok-1' } });
    } finally {
      ORDEM.signed_at = null;
      (TABELAS as Record<string, unknown>).service_order_signatures = [];
    }
  });
});

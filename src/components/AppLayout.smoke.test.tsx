// Smoke do menu lateral depois da reestruturação do Financeiro (30/07/2026).
//
// O menu tem uma função só: dizer para onde se vai e onde se está. Quando vários itens
// estão sob a mesma raiz (/v2/financial e /v2/financial/inbox), comparar por prefixo acende
// todos ao mesmo tempo — e aí o menu deixa de cumprir a única coisa que faz. tsc e build
// passam com isso; só o render mostra. (D6/F4, 19/09/2026: cada item virou rota de verdade.)
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n';
import { AppLayout } from './AppLayout';

vi.mock('@/hooks/use-auth', () => ({
  // O papel vive DENTRO de user — o menu lê user?.role para filtrar grupos e itens.
  useAuth: () => ({
    user: { id: 'u1', email: 'gestor@hbr.test', role: 'admin' },
    signOut: vi.fn(),
  }),
}));
vi.mock('@/hooks/use-agenda', () => ({ useSuggestionsCount: () => ({ data: 0 }) }));
vi.mock('@/hooks/use-finance-review', () => ({ useFinanceReviewCount: () => ({ data: 7 }) }));
vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => {},
  requestPushPermission: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }),
      }),
    }),
  },
}));

// Sinos e widgets fazem as próprias consultas e não são o objeto do teste.
vi.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('@/components/WhatsAppBell', () => ({ WhatsAppBell: () => null }));
vi.mock('@/components/ai/PendingActionsBell', () => ({ PendingActionsBell: () => null }));
vi.mock('@/components/ai/AIAgentWidget', () => ({ AIAgentWidget: () => null }));
vi.mock('@/components/PWAInstallPrompt', () => ({ PWAInstallPrompt: () => null }));
vi.mock('@/components/OfflineIndicator', () => ({ OfflineIndicator: () => null }));
vi.mock('@/components/DiagnosticExportButton', () => ({ DiagnosticExportButton: () => null }));

function renderMenu(rota: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <MemoryRouter initialEntries={[rota]}>
          <AppLayout><div>conteúdo</div></AppLayout>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

/** Itens marcados como "onde estou". */
function ativos() {
  return screen.queryAllByRole('link', { current: 'page' }).map((el) => el.textContent?.trim());
}

describe('menu lateral — Financeiro reestruturado', () => {
  it('o grupo não tem mais um item com o próprio nome', async () => {
    renderMenu('/v2/financial');
    // "Financeiro > Financeiro" não informava nada; a página é a Visão Geral.
    const links = await screen.findAllByRole('link');
    const rotulos = links.map((l) => l.textContent?.trim());
    expect(rotulos).toContain('Visão Geral');
    expect(rotulos.filter((r) => r === 'Financeiro')).toHaveLength(0);
  });

  it('o trabalho diário virou destino do menu', async () => {
    renderMenu('/v2/financial');
    const links = (await screen.findAllByRole('link')).map((l) => l.textContent?.trim());
    for (const esperado of ['Extrato', 'Conciliação', 'Contas a Receber', 'Contas a Pagar']) {
      expect(links.some((l) => l?.includes(esperado)), `faltou "${esperado}"`).toBe(true);
    }
  });

  it('o item do menu usa o MESMO nome da aba para onde aponta', async () => {
    // A classe de erro: renomeei a aba "Caixa de entrada" para "Extrato" e esqueci o menu.
    // Os dois nomes passaram a conviver para o MESMO destino (/inbox) — exatamente a
    // confusão que a reorganização veio desfazer. Nome antigo não pode voltar.
    renderMenu('/v2/financial');
    const links = (await screen.findAllByRole('link')).map((l) => l.textContent?.trim() ?? '');
    expect(links.some((l) => /Caixa de Entrada/i.test(l)), 'o nome antigo voltou ao menu').toBe(false);
  });

  it('marca só o item da seção em que estou', () => {
    renderMenu('/v2/financial/inbox');
    // Por prefixo, Visão Geral acenderia junto; o item mais específico tem que ganhar.
    expect(ativos().filter((r) => r?.includes('Extrato'))).toHaveLength(1);
    expect(ativos().some((r) => r === 'Visão Geral')).toBe(false);
  });

  it('na raiz do financeiro, quem representa a página é a Visão Geral', () => {
    renderMenu('/v2/financial');
    expect(ativos()).toContain('Visão Geral');
  });

  it('mostra quantas propostas esperam decisão', async () => {
    renderMenu('/v2/financial');
    // Uma fila de aprovação que ninguém vê é uma fila que ninguém trabalha.
    const link = (await screen.findAllByRole('link')).find((l) => l.textContent?.includes('Extrato'));
    expect(within(link!).getByText('7')).toBeInTheDocument();
  });
});

describe('menu lateral — abas das telas novas acendem o item da tela (26/09/2026)', () => {
  it.each([
    ['/v2/financial/inbox/cartao', 'Extrato'],
    ['/v2/financial/inbox/regras', 'Extrato'],
    ['/v2/financial/reconciliation/fechar', 'Conciliação'],
    // 04/12/2026: Comissões voltou ao menu (pedido do dono); o item mais específico acende, Contas a Pagar não.
    ['/v2/financial/payables/comissoes', 'Comissões'],
    ['/v2/financial/payables/reembolsos', 'Contas a Pagar'],
    ['/v2/receivables/cobrancas', 'Contas a Receber'],
    ['/v2/reports/dre', 'Central de relatórios'],
    ['/v2/reports', 'Central de relatórios'],
    ['/v2/suppliers/saude', 'Fornecedores'],
    // A rota antiga continua abrindo a Saúde do cadastro; quem acende é a casa dela.
    ['/v2/financial/cadastro', 'Fornecedores'],
  ])('%s acende só "%s"', (rota, item) => {
    renderMenu(rota);
    const acesos = ativos();
    expect(acesos.filter((r) => r?.includes(item))).toHaveLength(1);
    expect(acesos).toHaveLength(1);
  });

  it('Relatórios é um link direto para a Central, sem grupo para abrir', async () => {
    renderMenu('/v2/dashboard');
    const link = (await screen.findAllByRole('link')).find((l) => l.textContent?.trim() === 'Central de relatórios');
    expect(link).toHaveAttribute('href', '/v2/reports');
  });

  it('Cobranças, DRE, Aging e Gerenciais não estão mais no menu', async () => {
    renderMenu('/v2/financial');
    const rotulos = (await screen.findAllByRole('link')).map((l) => l.textContent?.trim() ?? '');
    for (const velho of ['Cobranças', 'DRE', 'Aging (idade das contas)', 'Gerenciais']) {
      expect(rotulos.some((r) => r === velho), `"${velho}" voltou ao menu`).toBe(false);
    }
  });
});

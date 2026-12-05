// Botão "Comissão" na OS (04/12/2026, pedido do dono: "deixa no menu e também um botão na OS"). Leva a Contas a Pagar ›
// Comissões com a lista filtrada pela OS, a folha no mês da saída e o responsável quando é um só. Só admin e financeiro
// veem (são os que abrem Contas a Pagar); orçamento ainda não tem comissão.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@/i18n';

const estado = vi.hoisted(() => ({
  papel: 'admin' as string,
  os: {} as Record<string, unknown>,
}));

vi.mock('@/hooks/use-auth', () => ({ useOptionalAuth: () => ({ user: { role: estado.papel } }) }));
vi.mock('@/hooks/use-app-settings', () => ({
  useAppSettings: () => ({ data: {} }),
  useAppSetting: (_key: string, fallback = '') => fallback,
}));
vi.mock('@/hooks/use-service-orders', () => ({
  useServiceOrder: () => ({ data: estado.os, isLoading: false, error: null }),
}));
vi.mock('@/hooks/use-historico-documento', () => ({ useHistoricoDocumento: () => ({ data: undefined }) }));
vi.mock('@/components/ServiceOrderForm', () => ({ ServiceOrderForm: () => <div>formulário</div> }));
vi.mock('@/components/ServiceOrderTimeline', () => ({ ServiceOrderTimeline: () => null }));
vi.mock('@/components/agenda/EntityTasksPanel', () => ({ EntityTasksPanel: () => null }));
vi.mock('@/components/service-orders/ServiceRoutePanel', () => ({ ServiceRoutePanel: () => null }));
vi.mock('@/components/service-orders/SurveyPanel', () => ({ SurveyPanel: () => null }));
vi.mock('@/components/service-order/PlanoDaOs', () => ({ PlanoDaOsNaOs: () => null }));

import ServiceOrderDetail from './ServiceOrderDetail';

function renderOs() {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={['/service-orders/os1']}>
        <Routes><Route path="/service-orders/:id" element={<ServiceOrderDetail />} /></Routes>
      </MemoryRouter>
    </I18nProvider>,
  );
}

beforeEach(() => {
  estado.papel = 'admin';
  estado.os = {
    id: 'os1', status: 'completed', service_order_number: 'OS-00129', check_out_at: '2026-11-10T18:00:00Z',
    service_order_services: [{ id: 'l1', responsavel_payee_id: 'p1' }, { id: 'l2', responsavel_payee_id: null }],
  };
});

describe('OS — botão Comissão', () => {
  it('admin vê o botão, que abre a comissão desta OS no mês da saída e no responsável', () => {
    renderOs();
    const link = screen.getByRole('link', { name: /Comissão/ });
    expect(link.getAttribute('href')).toBe('/v2/financial/payables/comissoes?os=OS-00129&mes=2026-11&quem=p1');
  });

  it('financeiro também vê', () => {
    estado.papel = 'financial';
    renderOs();
    expect(screen.getByRole('link', { name: /Comissão/ })).toBeInTheDocument();
  });

  it('técnico e vendedor não veem', () => {
    for (const papel of ['technician', 'seller']) {
      estado.papel = papel;
      const { unmount } = renderOs();
      expect(screen.queryByRole('link', { name: /Comissão/ })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('orçamento não tem o botão', () => {
    estado.os = { ...estado.os, status: 'draft', service_order_number: 'ORÇ-00100' };
    renderOs();
    expect(screen.queryByRole('link', { name: /Comissão/ })).not.toBeInTheDocument();
  });
});

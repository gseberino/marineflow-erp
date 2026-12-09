// Smoke test de RENDER da AgendaPage — existe porque um erro de TDZ
// ('Cannot access before initialization': applyTaskFilters usada em useMemo
// declarado acima da definição) derrubou a página inteira em produção em
// 24/07/2026 e passou por tsc + vite build. Compilar não basta: renderizar pega.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '@/i18n';
import AgendaPage from './AgendaPage';
import { AgendaV2 } from '@/v2/pages/wrapped';
import { CARTEIRA_DE_EXEMPLO, SEMANA_DE_EXEMPLO } from '@/components/agenda/producao/dados-de-exemplo';

// vi.mock é içado para o topo do módulo — helpers/fixtures precisam de vi.hoisted
const { queryBuilder, q, mut, liveTasks, doneTasks, suggestions, openLoops, contagem, semana, ordensDaSemana, agendarOs, modo, producao } = vi.hoisted(() => {
  // Fase 3 (P7a): a linha de agenda_config e as RPCs das telas de produção (sem nada = a tela de antes).
  const producao = {
    config: { data: null as unknown, error: null as unknown },
    rpcs: {} as Record<string, () => { data: unknown; error: unknown }>,
  };
  const queryBuilder = (tabela?: string): any => {
    const o: any = {};
    for (const k of ['select', 'eq', 'neq', 'in', 'gte', 'lte', 'lt', 'gt', 'order',
      'limit', 'is', 'not', 'like', 'update', 'insert', 'delete', 'upsert', 'filter']) {
      o[k] = () => o;
    }
    o.maybeSingle = async () => (tabela === 'agenda_config' ? producao.config : { data: null, error: null });
    o.single = async () => ({ data: null, error: null });
    o.then = (res: any) => Promise.resolve({ data: [], error: null }).then(res);
    return o;
  };
  const q = (data: any) => ({ data, isLoading: false, error: null });
  const mut = () => ({ mutate: () => {}, mutateAsync: async () => ({}), isPending: false });
  const liveTasks = [
    {
      id: 't1', title: 'Cobrar Cliente Alpha — R$ 500', kind: 'task', status: 'pending',
      priority: 'urgent', due_at: new Date(Date.now() - 86400000).toISOString(),
      scheduled_start_at: null, scheduled_end_at: null, source: 'automation',
      automation_key: 'r4:recv:x', related_entity_type: 'receivable', related_entity_id: 'rcv-1',
      assignee_user_id: 'u1', app_users: { id: 'u1', full_name: 'Gustavo' },
      clients: null, checklist: [], is_private: false, snoozed_until: null,
    },
    {
      id: 't2', title: 'Visita técnica na marina', kind: 'appointment', status: 'pending',
      priority: 'normal', due_at: null,
      scheduled_start_at: new Date().toISOString(),
      scheduled_end_at: new Date(Date.now() + 7200000).toISOString(),
      source: 'manual', automation_key: null, related_entity_type: null, related_entity_id: null,
      assignee_user_id: 'u2', app_users: { id: 'u2', full_name: 'Felipe' },
      clients: null, checklist: [{ text: 'levar peça', done: false }], is_private: false, snoozed_until: null,
    },
  ];
  const doneTasks = [{
    ...liveTasks[0], id: 't3', status: 'done', title: 'Tarefa concluída de teste',
    completed_at: new Date().toISOString(), completed_by: 'u1', created_at: new Date().toISOString(),
    completed_by_user: { id: 'u1', full_name: 'Gustavo' },
  }];
  const suggestions = [{
    id: 's1', title: 'Enviar orçamento do motor para o Carlos', kind: 'task',
    status: 'pending', priority: 'normal', detector: 'promise', origin: 'whatsapp',
    evidence: 'Vou te mandar o orçamento amanhã de manhã', evidence_at: new Date().toISOString(),
    confidence: 0.9, contact_label: 'Carlos Silva', suggested_due_at: new Date().toISOString(),
    suggested_start_at: null, client_id: null, target_user_id: 'u1',
  }, {
    id: 's2', title: 'Cobrar a marina sexta', kind: 'task', status: 'pending',
    priority: 'high', detector: 'voice_note', origin: 'voice_app',
    evidence: 'lembra de cobrar a marina sexta e agendar a revisão do Pedro',
    confidence: 0.95, contact_label: null, suggested_due_at: null,
    suggested_start_at: null, client_id: null, target_user_id: 'u1',
  }];
  // Fios que dependem de uma ação nossa — o material da visão "Depende de você".
  const openLoops = [
    {
      id: 'l1', kind: 'request', source: 'conversation', direction: 'ours',
      title: 'Enviar nota fiscal do serviço do fogão para Charline',
      detail: null, due_at: new Date(Date.now() - 172800000).toISOString(),
      priority: 'normal', service_order_id: null, service_order_number: null,
      mentions: 2, evidence: 'você consegue me mandar a nota do fogão?',
      opened_at: new Date().toISOString(), last_seen_at: new Date().toISOString(),
      atrasado: true, entity_type: 'client', entity_id: 'c-1', entity_name: 'Charline',
    },
    {
      id: 'l2', kind: 'receivable', source: 'erp', direction: 'ours',
      title: 'Título VENCIDO R$ 1.998,96',
      detail: null, due_at: null, priority: 'high',
      service_order_id: null, service_order_number: null, mentions: 1, evidence: null,
      opened_at: new Date().toISOString(), last_seen_at: new Date().toISOString(),
      atrasado: false, entity_type: 'client', entity_id: 'c-2', entity_name: 'Cliente Beta',
    },
  ];
  // Contagem do banco das sugestões pendentes (0 = igual ao tamanho da lista).
  const contagem = { total: 0 };

  // Dias da semana que a tela mostra (segunda = 0), no mesmo cálculo do startOfWeek da página.
  // As OS de teste ficam no meio do dia de Brasília (-03:00): o dia é o mesmo em qualquer fuso
  // em que o teste rodar (CI em UTC, máquina em Brasília).
  const inicio = new Date();
  inicio.setHours(0, 0, 0, 0);
  inicio.setDate(inicio.getDate() + (inicio.getDay() === 0 ? -6 : 1 - inicio.getDay()));
  const semana = (i: number) => {
    const d = new Date(inicio);
    d.setDate(d.getDate() + i);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const br = (i: number, hora: string) => `${semana(i)}T${hora}:00-03:00`;
  // Agenda de Produção, Fase 0 (D3/D4/D5): o que a grade deixava sumir ou somava errado.
  const ordensDaSemana = [
    {
      // D3: técnico com login INATIVO (fora de useTechnicians) — a OS sumia da grade.
      id: 'so-inativo', service_order_number: 'OS-00104', status: 'awaiting_parts',
      scheduled_start_at: br(1, '09:00'), scheduled_end_at: br(1, '11:00'),
      clients: { name: 'Cliente Nelson' }, vessels: null,
      service_order_technicians: [{ user_id: 'u9', app_users: { id: 'u9', full_name: 'Roberto Inativo' } }],
    },
    {
      // D4: três dias de serviço — aparecia só no primeiro.
      id: 'so-3dias', service_order_number: 'OS-00200', status: 'scheduled',
      scheduled_start_at: br(2, '08:00'), scheduled_end_at: br(4, '17:00'),
      clients: { name: 'Cliente Três Dias' }, vessels: null,
      service_order_technicians: [{ user_id: 'u7', app_users: { id: 'u7', full_name: 'Técnico Três Dias' } }],
    },
    {
      // D5: janela corrida de 72 h (sexta 08:00 → segunda 08:00) — virava "72h ⚠" num dia.
      id: 'so-72h', service_order_number: 'OS-00300', status: 'scheduled',
      scheduled_start_at: br(4, '08:00'), scheduled_end_at: br(7, '08:00'),
      clients: { name: 'Cliente Janela Longa' }, vessels: null,
      service_order_technicians: [{ user_id: 'u8', app_users: { id: 'u8', full_name: 'Técnico Janela' } }],
    },
  ];
  const agendarOs = vi.fn(async (_input: any) => ({ warning: null, mensagem: 'OS agendada', status: 'scheduled' }));
  // agenda_config.modo_proposta (Agenda de Produção, Fase 2, P4): o diálogo avisa quando a agenda automática está ligada.
  return { queryBuilder, q, mut, liveTasks, doneTasks, suggestions, openLoops, contagem, semana, ordensDaSemana, agendarOs,
           modo: { proposta: 'desligado' as string }, producao };
});

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (tabela: string) => queryBuilder(tabela),
    rpc: async (nome: string) => producao.rpcs[nome]?.() ?? { data: [], error: null },
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
  },
}));

// A visão "Depende de você" filtra fio financeiro por cargo (o banco não filtra), então
// precisa do usuário. Mesmo mock do agenda-components.smoke.test.tsx.
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'admin' } }) }));

vi.mock('@/hooks/use-agenda', () => ({
  useSuggestions: () => q(suggestions),
  useSuggestionsCount: () => q(contagem.total || suggestions.length),
  useAcceptSuggestion: mut,
  useDismissSuggestion: mut,
  useVoiceCapture: mut,
  useAutoCreated: () => q([]),
  useUndoAutoCreated: mut,
  useOpenLoops: () => q(openLoops),
  useAgendaOrders: () => q([{
    id: 'so-1', service_order_number: 'OS-100', status: 'scheduled',
    scheduled_start_at: new Date().toISOString(), scheduled_end_at: new Date(Date.now() + 3600000).toISOString(),
    clients: { name: 'Cliente Alpha' }, vessels: { name: 'Barco Alpha' },
    service_order_technicians: [{ user_id: 'u2', app_users: { id: 'u2', full_name: 'Felipe' } }],
  }, ...ordensDaSemana]),
  useAgendaTasks: () => q(liveTasks),
  useLiveTasks: () => q(liveTasks),
  useCompletedTasks: () => q(doneTasks),
  useTechnicians: () => q([{ id: 'u2', full_name: 'Felipe' }]),
  useActiveUsers: () => q([{ id: 'u1', full_name: 'Gustavo', role: 'admin' }, { id: 'u2', full_name: 'Felipe', role: 'technician' }]),
  // (09/12/2026) modo.falhaNasOs simula a consulta das OS agendáveis falhando.
  useSchedulableOrders: () => ((modo as { falhaNasOs?: boolean }).falhaNasOs
    ? { data: undefined, isLoading: false, isError: true, error: new Error('tempo esgotado') }
    : q([{
    id: 'so-agendar', service_order_number: 'OS-00105', status: 'open',
    clients: { name: 'Cliente Sem Técnico' }, vessels: null,
  }, {
    // Revisão de 23/10/2026: a OS que já tem técnico (o Roberto, da OS-00104) abre com ele no campo.
    id: 'so-104', service_order_number: 'OS-00104', status: 'awaiting_parts',
    clients: { name: 'Nelson' }, vessels: null,
    service_order_technicians: [{ user_id: 'u9', app_users: { id: 'u9', full_name: 'Roberto Inativo' } }],
  }, {
    // técnico vinculado que não está na lista de responsáveis (login e favorecido inativos)
    id: 'so-110', service_order_number: 'OS-00110', status: 'scheduled',
    clients: { name: 'Marcelo' }, vessels: null,
    service_order_technicians: [{ user_id: 'u7', app_users: { id: 'u7', full_name: 'Mickael' } }],
  }])),
  useResponsaveisDaOs: () => q([{ id: 'u1', full_name: 'Gustavo' }, { id: 'u9', full_name: 'Roberto Inativo' }]),
  useEntityTasks: () => q([]),
  useTaskReminders: () => q([]),
  useQuickSchedule: () => ({ mutate: () => {}, mutateAsync: agendarOs, isPending: false }),
  useModoDaProposta: () => q(modo.proposta),
  useSaveAgendaTask: mut,
  useCompleteTask: mut,
  useRescheduleTask: mut,
  useSnoozeTask: mut,
  useUpdateAgendaTaskStatus: mut,
  useDeleteAgendaTask: mut,
}));
vi.mock('@/hooks/use-clients', () => ({ useClients: () => ({ data: [] }) }));
vi.mock('@/components/FilterPresets', () => ({ FilterPresets: () => null }));
vi.mock('@/components/PaymentDialog', () => ({ PaymentDialog: () => null }));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('AgendaPage — smoke de render (todas as visões)', () => {
  it('renderiza a visão Hoje sem lançar (regressão do TDZ de produção)', () => {
    renderPage();
    expect(screen.getByText('Cobrar Cliente Alpha — R$ 500')).toBeTruthy();
    expect(screen.getByText(/Modo foco|Foco/)).toBeTruthy();
  });

  // 09/12/2026 (bug "agenda quebrada no celular"): a barra da tarefa rápida não quebrava linha; a 375px o campo ficava com
  // 26px e .ics e Foco saíam da tela (medido no Chromium com o Tailwind do projeto). O jsdom não mede layout: este teste
  // segura as classes que fazem a barra quebrar no celular e ficar numa linha do md para cima.
  it('a barra da tarefa rápida quebra linha no celular e o campo ocupa a 1ª linha', () => {
    renderPage();
    const barra = screen.getByTestId('agenda-tarefa-rapida');
    expect(barra.className).toContain('flex-wrap');
    const campo = barra.querySelector('input')!;
    for (const c of ['min-w-0', 'flex-1', 'basis-[calc(100%-1.5rem)]', 'md:basis-0']) expect(campo.className).toContain(c);
  });

  it('renderiza Semana (com workload), Mês e Concluídas sem lançar', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Semana' }));
    expect(screen.getAllByText('Felipe').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Mês' }));
    await user.click(screen.getByRole('button', { name: 'Concluídas' }));
    expect(screen.getByText('Tarefa concluída de teste')).toBeTruthy();
  });

  it('renderiza a Caixa de entrada com evidência e ações (Fase 9)', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Caixa de entrada/ }));
    // sugestão de conversa + de voz, cada uma com sua evidência literal
    expect(screen.getByText('Enviar orçamento do motor para o Carlos')).toBeTruthy();
    expect(screen.getByText(/Vou te mandar o orçamento amanhã de manhã/)).toBeTruthy();
    expect(screen.getByText('Cobrar a marina sexta')).toBeTruthy();
    expect(screen.getAllByText('Aceitar').length).toBe(2);
    expect(screen.getByText('Seus recados (1)')).toBeTruthy();
    expect(screen.getByText('Detectado nas conversas (1)')).toBeTruthy();
  });

  it('com mais de 100 sugestões, o selo mostra o total do banco e a lista avisa o corte', async () => {
    // A lista para em 100; o selo contava a lista e travava em "100" (inventário 06/10/2026).
    contagem.total = 250;
    try {
      const user = userEvent.setup();
      renderPage();
      const aba = screen.getByRole('button', { name: /Caixa de entrada/ });
      expect(aba.textContent).toContain('250');
      await user.click(aba);
      expect(screen.getByTestId('sugestoes-cortadas').textContent).toContain('2 de maior confiança de 250');
    } finally {
      contagem.total = 0;
    }
  });

  it('a visão "Depende de você" lista os fios com contato, prazo e a frase original', async () => {
    // A pergunta que o sistema não respondia: "o que está parado esperando por mim".
    // Os fios existiam desde julho, mas só dentro da tela de cada cliente.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <MemoryRouter><AgendaPage /></MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Depende de você/ }));

    expect(screen.getByText('Enviar nota fiscal do serviço do fogão para Charline')).toBeTruthy();
    expect(screen.getByText('Charline')).toBeTruthy();
    // a evidência é o que faz confiar no item — sem ela vira linha genérica
    expect(screen.getByText(/você consegue me mandar a nota do fogão/)).toBeTruthy();
    // o atrasado ganha seção própria, e o sem prazo também
    expect(screen.getByText('Atrasado (1)')).toBeTruthy();
    expect(screen.getByText('Sem prazo (1)')).toBeTruthy();
  });

  it('a visão Revisões (planos de manutenção, 07/10/2026) abre sem lançar', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Revisões' }));
    // Banco falso sem planos: a tela explica onde criar, em vez de ficar em branco.
    expect(await screen.findByText(/Nenhum plano de manutenção ativo/)).toBeTruthy();
  });

  // ─── Agenda de Produção, Fase 0 (23/10/2026): nenhuma OS some, carga por dia, agendar sem técnico ───

  it('OS de técnico com login inativo aparece, numa linha com o nome dele (desktop e celular)', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Semana' }));
    // A linha do técnico existe na grade, com o nome vindo do embed da própria OS.
    expect(screen.getByText('Roberto Inativo')).toBeTruthy();
    // E a OS aparece duas vezes: na grade (desktop) e nos dias empilhados (celular).
    // Antes: zero — sem linha para ele, a OS sumia das duas.
    expect(screen.getAllByText('OS-00104')).toHaveLength(2);
  });

  it('OS de 3 dias aparece nos 3 dias, com "desde dd/mm" fora do primeiro', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Semana' }));
    // 3 dias × (desktop + celular).
    expect(screen.getAllByText('OS-00200')).toHaveLength(6);
    const [, mes, dia] = semana(2).split('-');
    // Nos dias 2 e 3 da janela, a hora do cartão dá lugar a "desde": 2 dias × 2 layouts.
    expect(screen.getAllByText(`desde ${dia}/${mes}`)).toHaveLength(4);
    // A carga do técnico nos três dias: 8h em cada um (09 h nas pontas e 24 h no meio, tudo
    // recortado à jornada).
    for (const i of [2, 3, 4]) {
      expect(screen.getByTestId(`carga-u7-${semana(i)}`).textContent).toBe('8h');
    }

    // No mês, o pino de OS aparece nos três dias também.
    await user.click(screen.getByRole('button', { name: 'Mês' }));
    for (const i of [2, 3, 4]) expect(screen.getByTestId(`mes-os-${semana(i)}`)).toBeTruthy();
  });

  it('OS de janela longa (72 h) mostra 8h por dia, sem "72h" e sem ⚠', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Semana' }));
    // Sexta, sábado e domingo da semana; a segunda seguinte fica fora da grade.
    for (const i of [4, 5, 6]) {
      const carga = screen.getByTestId(`carga-u8-${semana(i)}`);
      expect(carga.textContent).toBe('8h');
      expect(carga.textContent).not.toContain('⚠');
    }
    expect(screen.queryByText(/72h/)).toBeNull();
  });

  it('o diálogo "Agendar OS" agenda sem técnico', async () => {
    agendarOs.mockClear();
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Agendar' }));
    await user.click(await screen.findByRole('menuitem', { name: /Ordem de serviço/ }));
    const dialogo = await screen.findByRole('dialog');
    expect(within(dialogo).getByText('Técnico (opcional)')).toBeTruthy();
    // Escolhe só a OS; o técnico fica "Sem responsável".
    // O combobox não tira o nome do conteúdo (ARIA): o 1º do diálogo é o da OS.
    const [campoOs, campoTecnico] = within(dialogo).getAllByRole('combobox');
    expect(campoOs.textContent).toContain('Selecione uma OS');
    expect(campoTecnico.textContent).toContain('Sem responsável');
    await user.click(campoOs);
    await user.click(await screen.findByRole('option', { name: /OS-00105/ }));
    await user.click(within(dialogo).getByRole('button', { name: 'Agendar' }));
    expect(agendarOs).toHaveBeenCalledTimes(1);
    expect(agendarOs.mock.calls[0][0]).toMatchObject({
      service_order_id: 'so-agendar',
      technician_user_id: null,
    });
    // fora da agenda automática, o diálogo não fala dela
    expect(within(dialogo).queryByText(/agenda automática/)).toBeNull();
  });

  // 09/12/2026 (bug "lista de OS vazia no Agendar OS"): a lista vinha cheia (72 em produção); o que parecia vazio era a
  // consulta falhando ou carregando, que o combobox mostrava só como "Nada encontrado".
  it('o diálogo "Agendar OS" diz quando não conseguiu carregar as OS', async () => {
    (modo as { falhaNasOs?: boolean }).falhaNasOs = true;
    try {
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByRole('button', { name: 'Agendar' }));
      await user.click(await screen.findByRole('menuitem', { name: /Ordem de serviço/ }));
      const dialogo = await screen.findByRole('dialog');
      const [campoOs] = within(dialogo).getAllByRole('combobox');
      await user.click(campoOs);
      expect(await screen.findByText(/Não consegui carregar as OS/)).toBeTruthy();
      expect(screen.queryByText('Nada encontrado')).toBeNull();
    } finally {
      (modo as { falhaNasOs?: boolean }).falhaNasOs = false;
    }
  });

  it('com a agenda automática ligada, o diálogo diz que a agenda escolhe os turnos e a equipe (Fase 2, P4)', async () => {
    modo.proposta = 'ligado';
    try {
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByRole('button', { name: 'Agendar' }));
      await user.click(await screen.findByRole('menuitem', { name: /Ordem de serviço/ }));
      const dialogo = await screen.findByRole('dialog');
      expect(within(dialogo).getByText(
        'Com a agenda automática ligada, a agenda escolhe os turnos e a equipe dentro destes dias.')).toBeTruthy();
    } finally {
      modo.proposta = 'desligado';
    }
  });

  // Revisão de 23/10/2026: o diálogo abria com "Sem responsável" mesmo quando a OS já tinha técnico.
  it.each([
    ['OS-00104', 'so-104', 'Roberto Inativo', 'u9'],
    // fora da lista de responsáveis: entra como opção, com o nome do embed, em vez de o campo mentir
    ['OS-00110', 'so-110', 'Mickael', 'u7'],
  ])('o diálogo "Agendar OS" traz o técnico já vinculado à %s', async (numero, id, nome, userId) => {
    agendarOs.mockClear();
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Agendar' }));
    await user.click(await screen.findByRole('menuitem', { name: /Ordem de serviço/ }));
    const dialogo = await screen.findByRole('dialog');
    const [campoOs] = within(dialogo).getAllByRole('combobox');
    await user.click(campoOs);
    await user.click(await screen.findByRole('option', { name: new RegExp(numero) }));
    const campoTecnico = within(dialogo).getAllByRole('combobox')[1];
    expect(campoTecnico.textContent).toContain(nome);
    expect(campoTecnico.textContent).not.toContain('Sem responsável');
    await user.click(within(dialogo).getByRole('button', { name: 'Agendar' }));
    expect(agendarOs).toHaveBeenCalledTimes(1);
    expect(agendarOs.mock.calls[0][0]).toMatchObject({ service_order_id: id, technician_user_id: userId });
  });

  // ─── Agenda de Produção, Fase 3 (P7a): a Semana e a Carteira de produção, a grade com a equipe, a jornada do banco ───

  describe('com a agenda de produção ligada (administrador)', () => {
    const ligar = (jornada = 8) => {
      producao.config = { data: { jornada_horas: jornada, carga_max: '0.80', modo_leitura: 'sombra', modo_proposta: 'ligado' }, error: null };
      producao.rpcs = {
        agenda_equipe_da_grade: () => ({ data: [
          { payee_id: 'p1', nome: 'Gustavo', nome_curto: 'Gustavo', eh_dono: true, app_user_id: 'u1' },
          { payee_id: 'p3', nome: 'João Sem Login', nome_curto: 'João', eh_dono: false, app_user_id: null },
        ], error: null }),
        agenda_tela_semana: () => ({ data: SEMANA_DE_EXEMPLO, error: null }),
        agenda_tela_carteira: () => ({ data: CARTEIRA_DE_EXEMPLO, error: null }),
      };
    };
    const desligar = () => { producao.config = { data: null, error: null }; producao.rpcs = {}; };

    it('"Semana" abre a de produção; "Carteira" o quadro de exceções; a grade antiga vira "Grade"', async () => {
      ligar();
      try {
        const user = userEvent.setup();
        renderPage();
        // os botões de produção aparecem quando a config e a equipe chegam
        await screen.findByRole('button', { name: 'Carteira' });
        await user.click(screen.getByRole('button', { name: 'Semana' }));
        expect(await screen.findByTestId('semana-producao')).toBeTruthy();
        expect(screen.getByText('Semana de 03 a 06/11 (seg 02 é Finados)')).toBeTruthy();
        await user.click(screen.getByRole('button', { name: 'Carteira' }));
        expect(await screen.findByTestId('carteira-producao')).toBeTruthy();
        await user.click(screen.getByRole('button', { name: 'Grade' }));
        // a grade antiga, com as linhas da equipe: o dono (pelo login), a pessoa sem login e o técnico sem payee
        expect(screen.getAllByText('João Sem Login').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Gustavo').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Felipe').length).toBeGreaterThan(0);
        // e as OS de antes continuam lá (nenhuma some)
        expect(screen.getAllByText('OS-00104')).toHaveLength(2);
      } finally {
        desligar();
      }
    });

    it('a jornada vem de agenda_config: com 10 h, a OS de janela longa dá 10h por dia', async () => {
      ligar(10);
      try {
        const user = userEvent.setup();
        renderPage();
        await user.click(await screen.findByRole('button', { name: 'Grade' }));
        expect(screen.getByTestId(`carga-u8-${semana(5)}`).textContent).toBe('10h');
      } finally {
        desligar();
      }
    });
  });

  it('a rota /v2/agenda renderiza a MESMA agenda dentro da casca de tema', async () => {
    // A v2 da Agenda e casca, nao reescrita: se este teste divergir do de cima, alguem
    // duplicou a logica em vez de reaproveitar.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <MemoryRouter><AgendaV2 /></MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    // A tela é carregada sob demanda dentro da casca (04/10/2026): espera o pedaço chegar.
    expect(await screen.findByText('Cobrar Cliente Alpha — R$ 500', {}, { timeout: 5000 })).toBeTruthy();
  });
});

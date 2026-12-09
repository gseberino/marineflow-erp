import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/StatusBadge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EntityCombobox } from '@/components/EntityCombobox';
import { ChevronLeft, ChevronRight, CalendarDays, Plus, Loader2, ListChecks, Briefcase, Download, Zap } from 'lucide-react';
import { parseQuickTask } from '@/lib/quick-task-parser';
import { cn } from '@/lib/utils';
import {
  useAgendaOrders,
  useAgendaTasks,
  useTechnicians,
  useActiveUsers,
  useLiveTasks,
  useCompletedTasks,
  useCompleteTask,
  useRescheduleTask,
  useSchedulableOrders,
  useQuickSchedule,
  useSaveAgendaTask,
  useSuggestions,
  useSuggestionsCount,
  useAutoCreated,
  useUndoAutoCreated,
  useOpenLoops,
  useResponsaveisDaOs,
  useModoDaProposta,
  type OpenLoop,
} from '@/hooks/use-agenda';
import { TEXTO_AGENDA_AUTOMATICA_LIGADA } from '../../supabase/functions/_shared/agenda-modo';
// O dia de Brasília e a carga por dia: a mesma regra das ferramentas do assistente (D4/D5).
import {
  diaBR,
  diasDaJanela,
  horasNoDia,
} from '../../supabase/functions/_shared/agenda-dia';
// Agenda de Produção, Fase 3 (P7a): a Semana e a Carteira de produção, as linhas da grade como a equipe (payees) e a
// jornada do dia lida de agenda_config (JORNADA_PADRAO_HORAS só enquanto a migration não foi aplicada).
import { useAgendaConfig, useEquipeDaGrade, type PessoaDaGrade } from '@/hooks/use-agenda-producao';
import { SemanaProducao } from '@/components/agenda/producao/SemanaProducao';
import { CarteiraProducao } from '@/components/agenda/producao/CarteiraProducao';
import { TaskCard } from '@/components/agenda/TaskCard';
import { AgendaTaskDialog, type ExistingTask } from '@/components/AgendaTaskDialog';
import { FocusMode } from '@/components/agenda/FocusMode';
import { OnMyWayButton } from '@/components/agenda/OnMyWayButton';
import { SuggestionCard } from '@/components/agenda/SuggestionCard';
import { RevisoesPanel } from '@/components/agenda/RevisoesPanel';
import { VoiceCaptureButton } from '@/components/agenda/VoiceCaptureButton';
import { InstallAgendaButton } from '@/components/agenda/InstallAgendaButton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/use-auth';
import { statusConfig } from '@/lib/constants';
import { FilterPresets } from '@/components/FilterPresets';
import { downloadCSV } from '@/lib/download';
import { useFollowupSwitch } from '@/hooks/use-followup-missions';

// 'revisoes' (07/10/2026): planos de manutenção vencendo, vencidos, adiados e quem respondeu ao lembrete.
// 'producao' e 'carteira' (Fase 3, P7a): a Semana e a Carteira de produção (admin/financeiro, agenda de produção ligada).
type ViewMode = 'today' | 'week' | 'month' | 'done' | 'inbox' | 'esperando' | 'revisoes' | 'producao' | 'carteira';

function startOfWeek(d: Date): Date {
  const date = new Date(d);
  date.setHours(0, 0, 0, 0);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}
function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}
function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}
function fmtTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function toLocalDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
/**
 * A hora do cartão da OS no dia `dayKey`. A OS de vários dias aparece em todos eles (D4): no dia
 * do início vai a hora; nos seguintes, "desde dd/mm", para ninguém ler a hora de começo de
 * anteontem como se fosse a de hoje.
 */
function horaOuDesde(o: { scheduled_start_at?: string | null }, dayKey: string): string {
  if (!o.scheduled_start_at) return '';
  const inicio = diaBR(o.scheduled_start_at);
  if (inicio === dayKey) return fmtTime(o.scheduled_start_at);
  const [, m, d] = inicio.split('-');
  return `desde ${d}/${m}`;
}

const TASK_PRIORITY_CLASSES: Record<string, string> = {
  low: 'bg-muted text-muted-foreground border border-border',
  normal: 'bg-secondary text-secondary-foreground border border-border',
  high: 'bg-amber-500/15 text-amber-700 border border-amber-500/30 dark:text-amber-400',
  urgent: 'bg-destructive/15 text-destructive border border-destructive/30',
};

export default function AgendaPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<ViewMode>(() => {
    const v = searchParams.get('view');
    // Esta lista tem de andar junto com o ViewMode: um valor que exista lá e falte aqui
    // cai em 'today' sem erro nenhum — e o link salvo no celular abre a tela errada.
    return (['today', 'week', 'month', 'done', 'inbox', 'esperando', 'revisoes', 'producao', 'carteira'] as const).includes(v as any)
      ? (v as ViewMode) : 'today';
  });
  const [cursor, setCursor] = useState(() => new Date());
  // Acompanhamento pela IA desligado (desde 15/09): o link some; religa em Configurações › Sistema.
  const acompanhamento = useFollowupSwitch();
  // Revisões mostram valor estimado (dinheiro): técnico não vê a aba (07/10/2026).
  const { user: usuario } = useAuth();
  const veRevisoes = usuario?.role !== 'technician';
  // Fase 3 (P7a): a Semana e a Carteira de produção — só administrador e financeiro, com a agenda de produção ligada
  // (modo_leitura) e as telas no banco (agenda_equipe_da_grade responde). Fora disso, as visões de antes. Com elas, o
  // botão "Semana" abre a de produção e a grade antiga vira "Grade".
  const gestor = usuario?.role === 'admin' || usuario?.role === 'financial';
  const { config: agendaConfig } = useAgendaConfig();
  const { data: equipeDaGrade } = useEquipeDaGrade(gestor);
  const producaoVisivel = gestor && agendaConfig.modo_leitura !== 'desligado' && Array.isArray(equipeDaGrade);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);

  const [osDialogOpen, setOsDialogOpen] = useState(false);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ExistingTask | null>(null);
  const [prefill, setPrefill] = useState<{ technicianId?: string; date?: string }>({});
  const [techFilter, setTechFilter] = useState<string>('all');
  const [prioFilter, setPrioFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [doneDays, setDoneDays] = useState<number>(30);

  const range = useMemo(() => {
    if (view === 'today') {
      const from = new Date();
      from.setHours(0, 0, 0, 0);
      return { from, to: addDays(from, 1) };
    }
    if (view === 'week' || view === 'producao' || view === 'carteira') {
      const from = startOfWeek(cursor);
      const to = addDays(from, 7);
      return { from, to };
    }
    const from = startOfMonth(cursor);
    const to = addDays(endOfMonth(cursor), 1);
    return { from, to };
  }, [view, cursor]);

  const { data: orders = [], isLoading: loadingOrders, error: ordersError } = useAgendaOrders(
    range.from.toISOString(),
    range.to.toISOString(),
  );
  const { data: tasks = [], isLoading: loadingTasks } = useAgendaTasks(
    range.from.toISOString(),
    range.to.toISOString(),
  );
  const { data: technicians = [] } = useTechnicians();
  const { data: activeUsers = [] } = useActiveUsers();
  const { data: liveTasks = [], isLoading: loadingLive } = useLiveTasks();
  const { data: doneTasks = [], isLoading: loadingDone } = useCompletedTasks(doneDays);
  const { data: suggestions = [], isLoading: loadingSuggestions } = useSuggestions();
  const { data: sugestoesPendentes = 0 } = useSuggestionsCount();
  // Fios que dependem de uma ação nossa. Fica aqui em cima (e não dentro da view) porque
  // o número aparece no botão da visão, do mesmo jeito que o da caixa de entrada.
  const { data: loopsOurs = [] } = useOpenLoops('ours');
  const completeTask = useCompleteTask();
  const reschedule = useRescheduleTask();
  const saveTask = useSaveAgendaTask();
  const [quickText, setQuickText] = useState(() =>
    // Share Target (Android): texto compartilhado de qualquer app cai aqui pronto
    [searchParams.get('share_title'), searchParams.get('share_text'), searchParams.get('share_url')]
      .filter(Boolean).join(' ').trim());
  const voiceTriggerRef = useRef<HTMLDivElement>(null);
  const [scheduleOsId, setScheduleOsId] = useState<string | undefined>(undefined);
  const [focusOpen, setFocusOpen] = useState(false);

  // DEVE vir antes de qualquer uso em useMemo/render (TDZ: 'Cannot access before
  // initialization' derrubou a página em produção em 24/07 — declaração ficava abaixo)
  const applyTaskFilters = (list: any[]) => list.filter((t: any) => {
    if (techFilter === '__none__' && t.assignee_user_id) return false;
    if (techFilter !== 'all' && techFilter !== '__none__' && t.assignee_user_id !== techFilter) return false;
    if (prioFilter !== 'all' && t.priority !== prioFilter) return false;
    if (sourceFilter !== 'all' && t.source !== sourceFilter) return false;
    return true;
  });

  // Fila do modo foco: atrasadas → hoje → sem data; prioridade dentro de cada grupo
  const focusQueue = useMemo(() => {
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endToday = new Date(startToday.getTime() + 86400000);
    const prioRank: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
    const anchor = (t: any) => t.due_at || t.scheduled_start_at;
    const group = (t: any) => {
      const a = anchor(t);
      if (a && new Date(a) < startToday) return 0;
      if (a && new Date(a) < endToday) return 1;
      if (!a) return 2;
      return 3; // futuras ficam fora
    };
    return applyTaskFilters(liveTasks || [])
      .filter((t: any) => group(t) < 3 && (!t.snoozed_until || new Date(t.snoozed_until) <= now))
      .sort((a: any, b: any) => group(a) - group(b)
        || (prioRank[a.priority] ?? 2) - (prioRank[b.priority] ?? 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveTasks, techFilter, prioFilter, sourceFilter]);

  // Captura em 3 segundos (padrão Todoist): "amanhã 14h ligar pro João"
  const handleQuickAdd = async () => {
    const parsed = parseQuickTask(quickText);
    if (!parsed.title) { toast.error('Escreva o que precisa ser feito'); return; }
    const dateStr = parsed.date ? toLocalDateInput(parsed.date) : null;
    try {
      const res: any = await saveTask.mutateAsync({
        title: parsed.title,
        kind: parsed.time ? 'appointment' : 'task',
        priority: parsed.priority ?? 'normal',
        scheduled_start_at: parsed.time && dateStr ? new Date(`${dateStr}T${parsed.time}:00`).toISOString() : null,
        scheduled_end_at: parsed.time && dateStr
          ? new Date(new Date(`${dateStr}T${parsed.time}:00`).getTime() + 3600000).toISOString() : null,
        due_at: !parsed.time && dateStr ? new Date(`${dateStr}T08:00:00`).toISOString() : null,
        assignee_user_id: null,
      });
      toast.success(parsed.date
        ? `Criada: "${parsed.title}" — ${parsed.date.toLocaleDateString('pt-BR')}${parsed.time ? ` ${parsed.time}` : ''}`
        : `Criada: "${parsed.title}" (sem data)`);
      if (res?.warning) toast.warning(res.warning);
      setQuickText('');
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao criar tarefa');
    }
  };

  // Export CSV da visão atual (Hoje = vivas filtradas; Concluídas = período filtrado)
  const handleExportCsv = () => {
    const rows = view === 'done' ? applyTaskFilters(doneTasks || []) : applyTaskFilters(liveTasks || []);
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      ['titulo', 'tipo', 'status', 'prioridade', 'responsavel', 'prazo', 'inicio', 'fim', 'origem', 'vinculo', 'concluida_em', 'cliente'].join(';'),
      ...rows.map((t: any) => [
        esc(t.title), esc(t.kind), esc(t.status), esc(t.priority),
        esc(t.app_users?.full_name), esc(t.due_at), esc(t.scheduled_start_at), esc(t.scheduled_end_at),
        esc(t.source), esc(t.related_entity_type), esc(t.completed_at), esc(t.clients?.name),
      ].join(';')),
    ].join('\n');
    downloadCSV(csv, `tarefas-${view}-${toLocalDateInput(new Date())}.csv`);
  };

  // Export .ics da visão atual — abre no Google Agenda / Apple Calendário / Outlook.
  // Só entram as tarefas com data (compromisso com hora, ou prazo como dia inteiro).
  const handleExportIcs = async () => {
    const rows = view === 'done' ? applyTaskFilters(doneTasks || []) : applyTaskFilters(liveTasks || []);
    const { gerarIcs } = await import('@/lib/ics');
    const { downloadText } = await import('@/lib/download');
    downloadText(gerarIcs(rows as any), `agenda-${view}-${toLocalDateInput(new Date())}.ics`, 'text/calendar;charset=utf-8');
  };

  // Atalhos do PWA e Share Target: consome os parâmetros e limpa a URL,
  // para um F5 não repetir a ação (ex.: reabrir o gravador).
  useEffect(() => {
    const action = searchParams.get('action');
    if (action === 'voice') {
      voiceTriggerRef.current?.querySelector('button')?.click();
    } else if (action === 'focus') {
      setFocusOpen(true);
    }
    if (searchParams.has('view') || searchParams.has('action')
        || searchParams.has('share_text') || searchParams.has('share_title')
        || searchParams.has('share_url')) {
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTaskDrop = (task: any, technicianId: string, dateKey: string) => {
    reschedule.mutate(
      { task, dateKey, assigneeId: technicianId === '__unassigned__' ? null : technicianId },
      {
        onSuccess: () => toast.success('Tarefa movida'),
        onError: (e: any) => toast.error(e?.message || 'Erro ao mover tarefa'),
      },
    );
  };

  const isLoading = view === 'today' ? (loadingOrders || loadingLive)
    : view === 'done' ? loadingDone
    : view === 'inbox' ? loadingSuggestions
    : view === 'revisoes' ? false // o painel tem o próprio carregando
    : view === 'producao' || view === 'carteira' ? false // as telas de produção têm o próprio carregando
    : (loadingOrders || loadingTasks);


  const filteredOrders = useMemo(() => (
    techFilter === 'all'
      ? orders
      : (orders || []).filter((o: any) =>
          (o.service_order_technicians || []).some((t: any) => t.user_id === techFilter)
        )
  ), [orders, techFilter]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filteredTasks = useMemo(() => applyTaskFilters(tasks || []), [tasks, techFilter, prioFilter, sourceFilter]);

  const handleNav = (delta: number) => {
    if (view === 'week' || view === 'producao') setCursor(addDays(cursor, delta * 7));
    else setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1));
  };

  const openQuickSchedule = (technicianId?: string, date?: Date) => {
    setPrefill({
      technicianId,
      date: date ? toLocalDateInput(date) : toLocalDateInput(new Date()),
    });
    setOsDialogOpen(true);
  };

  const openTaskDialog = (technicianId?: string, date?: Date, existing?: ExistingTask | null) => {
    setEditingTask(existing || null);
    setPrefill({
      technicianId,
      date: date ? toLocalDateInput(date) : toLocalDateInput(new Date()),
    });
    setTaskDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Agenda"
        description="Programação de OS e tarefas dos técnicos"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>
              <Plus className="h-4 w-4" /> Agendar
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openQuickSchedule()}>
              <Briefcase className="h-4 w-4 mr-2" /> Ordem de serviço
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openTaskDialog()}>
              <ListChecks className="h-4 w-4 mr-2" /> Tarefa do técnico
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PageHeader>

      <Card className="p-4 space-y-4 overflow-hidden">
        {/* 09/12/2026 (bug "agenda quebrada no celular"): sem flex-wrap, a 375px o campo encolhia para 26px e .ics e Foco
            ficavam fora da tela (o Card corta). No celular o campo ocupa a 1ª linha e os botões descem; do md para cima, numa linha só como antes. */}
        <div className="flex flex-wrap items-center gap-2" data-testid="agenda-tarefa-rapida">
          <Zap className="h-4 w-4 text-primary shrink-0" />
          <Input
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !saveTask.isPending) handleQuickAdd(); }}
            placeholder='Tarefa rápida: "amanhã 14h ligar pro João", "sexta cobrar marina", "urgente revisar orçamento"…'
            className="h-9 min-w-0 flex-1 basis-[calc(100%-1.5rem)] md:basis-0"
          />
          <Button size="sm" onClick={handleQuickAdd} disabled={saveTask.isPending || !quickText.trim()}>
            {saveTask.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Criar'}
          </Button>
          <div ref={voiceTriggerRef} className="contents"><VoiceCaptureButton /></div>
          <InstallAgendaButton />
          <Button size="sm" variant="outline" onClick={handleExportCsv} title="Exportar CSV da visão atual" aria-label="Exportar CSV da visão atual">
            <Download className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="outline" onClick={handleExportIcs} title="Exportar para o calendário (.ics)">
            <Download className="h-4 w-4 mr-1" />.ics
          </Button>
          <Button size="sm" variant="outline" onClick={() => setFocusOpen(true)}
            disabled={focusQueue.length === 0} title="Uma tarefa por vez, em sequência">
            🎯 Foco{focusQueue.length > 0 ? ` (${focusQueue.length})` : ''}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* flex-wrap aqui porque são 6 visões: sem isso a fileira estoura no celular
              e nasce a barra de rolagem lateral, que não pode existir neste produto. */}
          <div className="flex flex-wrap items-center gap-1 rounded-md border p-1">
            <Button size="sm" variant={view === 'today' ? 'default' : 'ghost'} onClick={() => setView('today')}>
              Hoje
            </Button>
            {producaoVisivel ? (
              <>
                <Button size="sm" variant={view === 'producao' ? 'default' : 'ghost'} onClick={() => setView('producao')}>
                  Semana
                </Button>
                <Button size="sm" variant={view === 'carteira' ? 'default' : 'ghost'} onClick={() => setView('carteira')}>
                  Carteira
                </Button>
                <Button size="sm" variant={view === 'week' ? 'default' : 'ghost'} onClick={() => setView('week')}>
                  Grade
                </Button>
              </>
            ) : (
              <Button size="sm" variant={view === 'week' ? 'default' : 'ghost'} onClick={() => setView('week')}>
                Semana
              </Button>
            )}
            <Button size="sm" variant={view === 'month' ? 'default' : 'ghost'} onClick={() => setView('month')}>
              Mês
            </Button>
            <Button size="sm" variant={view === 'done' ? 'default' : 'ghost'} onClick={() => setView('done')}>
              Concluídas
            </Button>
            <Button size="sm" variant={view === 'inbox' ? 'default' : 'ghost'} onClick={() => setView('inbox')}
              className="relative">
              Caixa de entrada
              {sugestoesPendentes > 0 && (
                <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {sugestoesPendentes}
                </span>
              )}
            </Button>
            <Button size="sm" variant={view === 'esperando' ? 'default' : 'ghost'} onClick={() => setView('esperando')}
              className="relative">
              Depende de você
              {loopsOurs.length > 0 && (
                <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {loopsOurs.length}
                </span>
              )}
            </Button>
            {veRevisoes && (
              <Button size="sm" variant={view === 'revisoes' ? 'default' : 'ghost'} onClick={() => setView('revisoes')}>
                Revisões
              </Button>
            )}
            {/* O que depende DELES e a IA está cobrando: painel próprio (as missões do
                "Deixar a IA acompanhar"). Só com o acompanhamento ligado (06/10/2026). */}
            {acompanhamento.ligado && !acompanhamento.isLoading && (
              <Button asChild size="sm" variant="ghost">
                <Link to="/v2/agenda/acompanhamentos">IA acompanhando</Link>
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {view === 'done' && (
              <Select value={String(doneDays)} onValueChange={(v) => setDoneDays(Number(v))}>
                <SelectTrigger className="w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">Últimos 7 dias</SelectItem>
                  <SelectItem value="30">Últimos 30 dias</SelectItem>
                  <SelectItem value="90">Últimos 90 dias</SelectItem>
                </SelectContent>
              </Select>
            )}
            {view !== 'today' && view !== 'done' && view !== 'revisoes' && view !== 'carteira' && (
              <>
                <Button size="sm" variant="outline" onClick={() => handleNav(-1)}>
                  <ChevronLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">{view === 'week' || view === 'producao' ? 'Semana anterior' : 'Mês anterior'}</span>
                </Button>
                <Button size="sm" variant="outline" onClick={() => setCursor(new Date())}>Hoje</Button>
                <Button size="sm" variant="outline" onClick={() => handleNav(1)}>
                  <span className="hidden sm:inline">{view === 'week' || view === 'producao' ? 'Semana seguinte' : 'Mês seguinte'}</span>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </>
            )}
            <Select value={techFilter} onValueChange={setTechFilter}>
              <SelectTrigger className="w-full sm:w-[170px]">
                <SelectValue placeholder="Filtrar por pessoa" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as pessoas</SelectItem>
                <SelectItem value="__none__">Sem responsável</SelectItem>
                {activeUsers.map((u: any) => (
                  <SelectItem key={u.id} value={u.id}>{u.full_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={prioFilter} onValueChange={setPrioFilter}>
              <SelectTrigger className="w-[130px]">
                <SelectValue placeholder="Prioridade" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Prioridade: todas</SelectItem>
                <SelectItem value="urgent">Urgente</SelectItem>
                <SelectItem value="high">Alta</SelectItem>
                <SelectItem value="normal">Normal</SelectItem>
                <SelectItem value="low">Baixa</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sourceFilter} onValueChange={setSourceFilter}>
              <SelectTrigger className="w-[130px]">
                <SelectValue placeholder="Origem" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Origem: todas</SelectItem>
                <SelectItem value="manual">Manual</SelectItem>
                <SelectItem value="ai">IA</SelectItem>
                <SelectItem value="automation">Automação</SelectItem>
                <SelectItem value="recurrence">Recorrência</SelectItem>
              </SelectContent>
            </Select>
            <FilterPresets
              filterType="agenda"
              currentConfig={{ view, techFilter, prioFilter, sourceFilter, doneDays }}
              hasActiveFilters={techFilter !== 'all' || prioFilter !== 'all' || sourceFilter !== 'all' || view !== 'today'}
              onApply={(c: any) => {
                if (c.view) setView(c.view);
                setTechFilter(c.techFilter ?? 'all');
                setPrioFilter(c.prioFilter ?? 'all');
                setSourceFilter(c.sourceFilter ?? 'all');
                if (c.doneDays) setDoneDays(c.doneDays);
              }}
            />
          </div>
        </div>

        {ordersError ? (
          <div className="py-8 text-center text-sm text-destructive">
            Erro ao carregar agenda. Tente recarregar a página.
          </div>
        ) : isLoading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : view === 'today' ? (
          <TodayView
            orders={filteredOrders}
            tasks={applyTaskFilters(liveTasks || [])}
            onOrderClick={(id) => navigate(`/service-orders/${id}`)}
            onTaskClick={(t) => openTaskDialog(undefined, undefined, t)}
            onToggleDone={(id, done) =>
              completeTask.mutate({ id, done }, { onError: (e: any) => toast.error(e?.message || 'Erro ao concluir') })}
            onScheduleOs={(t) => { setScheduleOsId(t.related_entity_id); setOsDialogOpen(true); }}
          />
        ) : view === 'producao' && producaoVisivel ? (
          <SemanaProducao
            de={toLocalDateInput(startOfWeek(cursor))}
            onAbrirOs={(id) => navigate(`/service-orders/${id}`)}
          />
        ) : view === 'carteira' && producaoVisivel ? (
          <CarteiraProducao onAbrirOs={(id) => navigate(`/service-orders/${id}`)} />
        ) : view === 'revisoes' && veRevisoes ? (
          <RevisoesPanel />
        ) : view === 'esperando' ? (
          <EsperandoView loops={loopsOurs} />
        ) : view === 'inbox' ? (
          <InboxView suggestions={suggestions} total={sugestoesPendentes} />
        ) : view === 'done' ? (
          <DoneView
            tasks={applyTaskFilters(doneTasks || [])}
            days={doneDays}
            onTaskClick={(t) => openTaskDialog(undefined, undefined, t)}
            onToggleDone={(id, done) =>
              completeTask.mutate({ id, done }, { onError: (e: any) => toast.error(e?.message || 'Erro') })}
          />
        ) : view === 'week' || view === 'producao' || view === 'carteira' ? (
          <WeekView
            weekStart={range.from}
            orders={filteredOrders}
            tasks={filteredTasks}
            technicians={technicians}
            equipe={gestor && Array.isArray(equipeDaGrade) ? equipeDaGrade : null}
            jornada={agendaConfig.jornada_horas}
            onCardClick={(id) => navigate(`/service-orders/${id}`)}
            onCellClick={openTaskDialog}
            onTaskClick={(t) => openTaskDialog(undefined, undefined, t)}
            onTaskDrop={handleTaskDrop}
          />
        ) : (
          <MonthView
            cursor={cursor}
            orders={filteredOrders}
            tasks={filteredTasks}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onCardClick={(id) => navigate(`/service-orders/${id}`)}
            onTaskClick={(t) => openTaskDialog(undefined, undefined, t)}
          />
        )}
      </Card>

      <QuickScheduleDialog
        open={osDialogOpen}
        onOpenChange={(v) => { setOsDialogOpen(v); if (!v) setScheduleOsId(undefined); }}
        prefillTechnicianId={prefill.technicianId}
        prefillDate={prefill.date}
        prefillOrderId={scheduleOsId}
      />

      <FocusMode open={focusOpen} onOpenChange={setFocusOpen} tasks={focusQueue} />

      <AgendaTaskDialog
        open={taskDialogOpen}
        onOpenChange={(v) => { setTaskDialogOpen(v); if (!v) setEditingTask(null); }}
        technicians={technicians}
        prefillTechnicianId={prefill.technicianId}
        prefillDate={prefill.date}
        existing={editingTask}
      />
    </div>
  );
}

// ============================================================
// DEPENDE DE VOCÊ — os fios em aberto que esperam uma ação nossa
//
// Os fios soltos existiam desde julho, mas só apareciam dentro da tela de cada cliente:
// para ver o que estava pendente com o Fulano era preciso já estar pensando no Fulano.
// A pergunta que faltava — "o que está parado esperando por mim, em qualquer lugar" — não
// tinha resposta em lugar nenhum do sistema.
//
// A medição de 30/08 mostrou por que isso importa: de 68 fios abertos, quase todos são
// obrigação da própria casa (enviar a nota, gerar o orçamento, deixar o barco pronto).
// Esta é a lista de trabalho real que estava invisível.
// ============================================================
function LinhaFio({ fio, onAbrir }: { fio: OpenLoop; onAbrir: (f: OpenLoop) => void }) {
  const quando = fio.due_at ? new Date(fio.due_at) : null;
  return (
    <button
      onClick={() => onAbrir(fio)}
      className="w-full rounded-md border bg-card p-3 text-left transition-colors hover:border-primary/50"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-snug break-words">{fio.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground/70">{fio.entity_name}</span>
            {fio.service_order_number && <span>· {fio.service_order_number}</span>}
            {quando && (
              <span className={fio.atrasado ? 'font-medium text-destructive' : ''}>
                · {quando.toLocaleDateString('pt-BR')}
              </span>
            )}
            {fio.mentions > 1 && <span>· cobrado {fio.mentions}×</span>}
            {fio.source === 'conversation' && <span className="rounded bg-muted px-1">da conversa</span>}
          </div>
          {/* A frase original é o que faz confiar no item — sem ela, "enviar a nota" vira
              mais uma linha genérica que a pessoa não sabe de onde veio. */}
          {fio.evidence && (
            <p className="mt-1.5 border-l-2 border-muted pl-2 text-xs italic text-muted-foreground break-words">
              “{fio.evidence}”
            </p>
          )}
        </div>
      </div>
    </button>
  );
}

/** Técnico não vê dinheiro — mesma regra do OpenLoopsPanel e do get_client_360. Precisa
 *  ser repetida aqui porque a policy da tabela é `auth.uid() IS NOT NULL` para tudo: o
 *  banco não filtra, quem filtra é a tela. */
const FIOS_FINANCEIROS = new Set(['receivable', 'payable']);

function EsperandoView({ loops: todos }: { loops: OpenLoop[] }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const loops = user?.role === 'technician'
    ? todos.filter((f) => !FIOS_FINANCEIROS.has(f.kind))
    : todos;

  const abrir = (f: OpenLoop) => {
    // Leva ao lugar onde o fio se resolve: a OS quando existe, senão a ficha do contato.
    if (f.service_order_id) navigate(`/service-orders/${f.service_order_id}`);
    else if (f.entity_type === 'client' && f.entity_id) navigate(`/clients/${f.entity_id}`);
    else toast.info('Este fio veio de uma conversa e ainda não tem tela própria.');
  };

  const semana = new Date();
  semana.setDate(semana.getDate() + 7);

  const atrasados = loops.filter((f) => f.atrasado);
  const proximos = loops.filter((f) => !f.atrasado && f.due_at && new Date(f.due_at) <= semana);
  const semPrazo = loops.filter((f) => !f.atrasado && !f.due_at);
  const depois = loops.filter((f) => !f.atrasado && f.due_at && new Date(f.due_at) > semana);

  const secoes: [string, OpenLoop[]][] = [
    ['Atrasado', atrasados],
    ['Próximos 7 dias', proximos],
    ['Sem prazo', semPrazo],
    ['Mais adiante', depois],
  ];

  return (
    <div className="max-w-2xl space-y-5">
      {loops.length === 0 && (
        <div className="space-y-2 py-10 text-center">
          <p className="text-sm font-medium">Nada parado esperando por você</p>
          <p className="mx-auto max-w-md text-xs text-muted-foreground">
            Aqui aparece o que está em aberto e depende de uma ação sua — um orçamento a
            fazer, uma nota a emitir, um retorno prometido. Sai da lista sozinho quando o
            sistema registra que aconteceu.
          </p>
        </div>
      )}

      {secoes.map(([titulo, itens]) =>
        itens.length === 0 ? null : (
          <div key={titulo} className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {titulo} ({itens.length})
            </p>
            {itens.map((f) => <LinhaFio key={f.id} fio={f} onAbrir={abrir} />)}
          </div>
        ),
      )}
    </div>
  );
}

// ============================================================
// INBOX VIEW — sugestões extraídas de conversas e recados (Fase 9)
// A IA propõe; quem decide é você. Nada aqui virou tarefa ainda.
// ============================================================
function InboxView({ suggestions, total }: { suggestions: any[]; total: number }) {
  const fromChat = suggestions.filter((s: any) => s.origin === 'whatsapp');
  const fromVoice = suggestions.filter((s: any) => s.origin !== 'whatsapp');
  const { data: autoCreated = [] } = useAutoCreated();
  const undo = useUndoAutoCreated();

  return (
    <div className="space-y-5 max-w-2xl">
      {total > suggestions.length && (
        <p className="text-xs text-muted-foreground" data-testid="sugestoes-cortadas">
          Mostrando as {suggestions.length} de maior confiança de {total} sugestões esperando.
          Decida estas e as próximas aparecem.
        </p>
      )}
      {autoCreated.length > 0 && (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-2">
          <p className="text-xs font-semibold text-primary">
            Criei sozinho nas últimas 24h ({autoCreated.length})
          </p>
          <p className="text-[11px] text-muted-foreground">
            Estes tipos de sugestão você aceitou o suficiente para eu passar a criar direto.
            Se algum estiver errado, é só desfazer — e eu volto a perguntar.
          </p>
          {autoCreated.map((s: any) => (
            <div key={s.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1 truncate">{s.title}</span>
              <Button size="sm" variant="ghost" className="h-6 text-xs"
                onClick={() => undo.mutate(s, {
                  onSuccess: () => toast.success('Desfeito — voltou para decisão'),
                  onError: (e: any) => toast.error(e?.message || 'Erro ao desfazer'),
                })}>
                Desfazer
              </Button>
            </div>
          ))}
        </div>
      )}

      {suggestions.length === 0 && autoCreated.length === 0 && (
        <div className="py-10 text-center space-y-2">
          <p className="text-sm font-medium">Caixa de entrada vazia</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Quando alguém pedir algo nas conversas — ou quando você ditar um recado no
            microfone acima — as sugestões aparecem aqui para você aceitar com um toque.
          </p>
          {/* O estado vazio é onde a pessoa mais lê. É o lugar certo para explicar que a
              autonomia depende do uso — sem isso, ninguém descobre por que ele "nunca evolui". */}
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Cada aceite ou dispensa ensina o agente. Depois de 8 decisões suas com 80% de
            acerto num tipo de sugestão, ele passa a criar aquele tipo sozinho — e você
            continua podendo desfazer.
          </p>
        </div>
      )}

      {fromVoice.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Seus recados ({fromVoice.length})
          </p>
          {fromVoice.map((s: any) => <SuggestionCard key={s.id} suggestion={s} />)}
        </div>
      )}

      {fromChat.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Detectado nas conversas ({fromChat.length})
          </p>
          {fromChat.map((s: any) => <SuggestionCard key={s.id} suggestion={s} />)}
        </div>
      )}
    </div>
  );
}

// ============================================================
// DONE VIEW — o que foi feito no período (estatística e análise)
// ============================================================
function DoneView({
  tasks, days, onTaskClick, onToggleDone,
}: {
  tasks: any[];
  days: number;
  onTaskClick: (task: any) => void;
  onToggleDone: (id: string, done: boolean) => void;
}) {
  const auto = tasks.filter((t: any) => !t.completed_by);
  const manual = tasks.filter((t: any) => t.completed_by);

  const byPerson = new Map<string, number>();
  for (const t of manual) {
    const nome = t.completed_by_user?.full_name || 'Alguém';
    byPerson.set(nome, (byPerson.get(nome) || 0) + 1);
  }
  const bySource = new Map<string, number>();
  for (const t of tasks) bySource.set(t.source, (bySource.get(t.source) || 0) + 1);

  let avgHours: number | null = null;
  const withTimes = tasks.filter((t: any) => t.completed_at && t.created_at);
  if (withTimes.length > 0) {
    const sum = withTimes.reduce((s: number, t: any) =>
      s + (new Date(t.completed_at).getTime() - new Date(t.created_at).getTime()) / 3600000, 0);
    avgHours = Math.round((sum / withTimes.length) * 10) / 10;
  }

  const SOURCE_LABEL: Record<string, string> = {
    manual: 'Manual', ai: 'IA', automation: 'Automação', recurrence: 'Recorrência',
  };

  const fmtDone = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  // Agrupar por dia de conclusão
  const byDay = new Map<string, any[]>();
  for (const t of tasks) {
    const k = new Date(t.completed_at).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k)!.push(t);
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-3">
          <p className="text-2xl font-bold tabular-nums">{tasks.length}</p>
          <p className="text-xs text-muted-foreground">concluídas em {days} dias</p>
        </Card>
        <Card className="p-3">
          <p className="text-2xl font-bold tabular-nums">{auto.length}</p>
          <p className="text-xs text-muted-foreground">resolvidas sozinhas (auto)</p>
        </Card>
        <Card className="p-3">
          <p className="text-2xl font-bold tabular-nums">{manual.length}</p>
          <p className="text-xs text-muted-foreground">concluídas por pessoas</p>
        </Card>
        <Card className="p-3">
          <p className="text-2xl font-bold tabular-nums">{avgHours ?? '—'}</p>
          <p className="text-xs text-muted-foreground">horas médias até concluir</p>
        </Card>
      </div>

      {(byPerson.size > 0 || bySource.size > 0) && (
        <div className="flex flex-wrap gap-2 text-xs">
          {Array.from(byPerson.entries()).map(([nome, n]) => (
            <span key={nome} className="rounded-full bg-primary/10 text-primary px-2.5 py-1 font-medium">
              {nome}: {n}
            </span>
          ))}
          {Array.from(bySource.entries()).map(([s, n]) => (
            <span key={s} className="rounded-full bg-secondary text-secondary-foreground px-2.5 py-1">
              {SOURCE_LABEL[s] || s}: {n}
            </span>
          ))}
        </div>
      )}

      {tasks.length === 0 && (
        <p className="text-sm text-muted-foreground py-6 text-center">
          Nada concluído no período selecionado.
        </p>
      )}

      {Array.from(byDay.entries()).map(([dia, dayTasks]) => (
        <div key={dia} className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{dia}</p>
          {dayTasks.map((t: any) => (
            <div
              key={t.id}
              onClick={() => onTaskClick(t)}
              className="group flex items-start gap-2.5 rounded-md border bg-card px-3 py-2 cursor-pointer hover:bg-muted/40 transition-colors"
            >
              <span onClick={(e) => e.stopPropagation()} className="pt-0.5">
                <input
                  type="checkbox"
                  checked
                  onChange={() => onToggleDone(t.id, false)}
                  className="h-4 w-4 accent-primary cursor-pointer"
                  title="Reabrir tarefa"
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug line-through opacity-70">{t.title}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {fmtDone(t.completed_at)}
                  {t.completed_by_user?.full_name
                    ? ` · por ${t.completed_by_user.full_name.split(' ')[0]}`
                    : ' · resolvida automaticamente'}
                  {' · '}{SOURCE_LABEL[t.source] || t.source}
                  {t.app_users?.full_name ? ` · resp.: ${t.app_users.full_name.split(' ')[0]}` : ''}
                </p>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ============================================================
// TODAY VIEW — atrasadas / hoje / sem data (default da página)
// ============================================================
function TodayView({
  orders, tasks, onOrderClick, onTaskClick, onToggleDone, onScheduleOs,
}: {
  orders: any[];
  tasks: any[];
  onOrderClick: (id: string) => void;
  onTaskClick: (task: any) => void;
  onToggleDone: (id: string, done: boolean) => void;
  onScheduleOs?: (task: any) => void;
}) {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endToday = addDays(startToday, 1);

  const notSnoozed = (t: any) => !t.snoozed_until || new Date(t.snoozed_until) <= now;

  const overdue = tasks.filter((t: any) => {
    if (!notSnoozed(t)) return false;
    const anchor = t.due_at || t.scheduled_start_at;
    return anchor && new Date(anchor) < startToday;
  });
  const todayTasks = tasks.filter((t: any) => {
    if (!notSnoozed(t) || overdue.includes(t)) return false;
    const anchor = t.due_at || t.scheduled_start_at;
    return anchor && new Date(anchor) >= startToday && new Date(anchor) < endToday;
  }).sort((a: any, b: any) => {
    const av = a.scheduled_start_at || a.due_at, bv = b.scheduled_start_at || b.due_at;
    return new Date(av).getTime() - new Date(bv).getTime();
  });
  const noDate = tasks.filter((t: any) => !t.due_at && !t.scheduled_start_at && notSnoozed(t));
  const snoozed = tasks.filter((t: any) => !notSnoozed(t));

  const Section = ({ label, count, tone, children }: any) => (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
        <span className={tone}>{label}</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{count}</span>
      </div>
      {children}
    </div>
  );

  return (
    <div className="space-y-5 max-w-3xl">
      {orders.length > 0 && (
        <Section label="OS de hoje" count={orders.length} tone="text-primary">
          {orders.map((o: any) => (
            <div
              key={o.id}
              onClick={() => onOrderClick(o.id)}
              className={cn(
                'flex items-center gap-3 rounded-md p-2 text-sm cursor-pointer hover:ring-1 hover:ring-primary transition-all',
                statusConfig[o.status as keyof typeof statusConfig]?.className || 'bg-muted text-muted-foreground',
              )}
            >
              <Briefcase className="h-4 w-4 shrink-0" />
              <span className="font-mono text-xs opacity-70">{o.service_order_number}</span>
              <span className="font-medium truncate flex-1">{o.clients?.name || '—'}</span>
              <OnMyWayButton order={o} />
              {o.scheduled_start_at && <span className="text-xs font-semibold">{horaOuDesde(o, toLocalDateInput(startToday))}</span>}
            </div>
          ))}
        </Section>
      )}

      {overdue.length > 0 && (
        <Section label="Atrasadas" count={overdue.length} tone="text-destructive">
          {overdue.map((t: any) => (
            <TaskCard key={t.id} task={t} onOpen={onTaskClick} onToggleDone={onToggleDone} onScheduleOs={onScheduleOs} />
          ))}
        </Section>
      )}

      <Section label="Hoje" count={todayTasks.length} tone="text-foreground">
        {todayTasks.length === 0 && (
          <p className="text-xs text-muted-foreground py-1">Nada com prazo ou horário para hoje.</p>
        )}
        {todayTasks.map((t: any) => (
          <TaskCard key={t.id} task={t} onOpen={onTaskClick} onToggleDone={onToggleDone} onScheduleOs={onScheduleOs} />
        ))}
      </Section>

      {noDate.length > 0 && (
        <Section label="Sem data" count={noDate.length} tone="text-muted-foreground">
          {noDate.map((t: any) => (
            <TaskCard key={t.id} task={t} onOpen={onTaskClick} onToggleDone={onToggleDone} onScheduleOs={onScheduleOs} />
          ))}
        </Section>
      )}

      {snoozed.length > 0 && (
        <Section label="Adiadas" count={snoozed.length} tone="text-muted-foreground">
          {snoozed.map((t: any) => (
            <TaskCard key={t.id} task={t} onOpen={onTaskClick} onToggleDone={onToggleDone} onScheduleOs={onScheduleOs} />
          ))}
        </Section>
      )}
    </div>
  );
}

// ============================================================
// WEEK VIEW
// ============================================================
function WeekView({
  weekStart, orders, tasks, technicians, equipe, jornada, onCardClick, onCellClick, onTaskClick, onTaskDrop,
}: {
  weekStart: Date;
  orders: any[];
  tasks: any[];
  technicians: { id: string; full_name: string }[];
  /** Fase 3 (P7a): a equipe da agenda (payees) como as linhas; null = as linhas de antes (os técnicos). */
  equipe: PessoaDaGrade[] | null;
  /** Fase 3 (P7a): a jornada do dia, de agenda_config. */
  jornada: number;
  onCardClick: (id: string) => void;
  onCellClick: (technicianId: string, date: Date) => void;
  onTaskClick: (task: ExistingTask) => void;
  onTaskDrop: (task: any, technicianId: string, dateKey: string) => void;
}) {
  const { t } = useI18n();
  const ag = t.agenda as any;
  const WEEKDAYS = ag.weekdaysShort as string[];
  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );
  const today = new Date();

  // A OS entra em TODO dia de Brasília que a janela cruza, recortado à semana (D4, 23/10/2026).
  // Antes entrava só no dia do início: numa OS de 06/10 a 08/10, a pessoa aparecia "Livre" em 07
  // e 08, justamente os dias em que estava no barco.
  const ordersByTechAndDay = useMemo(() => {
    const map = new Map<string, any[]>();
    const deDia = toLocalDateInput(days[0]);
    const ateDia = toLocalDateInput(days[days.length - 1]);
    for (const o of orders) {
      const dias = diasDaJanela(o.scheduled_start_at, o.scheduled_end_at, deDia, ateDia);
      if (dias.length === 0) continue;
      const techs = o.service_order_technicians || [];
      const pessoas: string[] = techs.length === 0
        ? ['__unassigned__']
        : techs.map((t: any) => t.user_id);
      for (const dayKey of dias) {
        for (const pessoa of pessoas) {
          const k = `${pessoa}|${dayKey}`;
          if (!map.has(k)) map.set(k, []);
          map.get(k)!.push(o);
        }
      }
    }
    return map;
  }, [orders, days]);

  const tasksByTechAndDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const t of tasks) {
      if (!t.scheduled_start_at) continue;
      const dayKey = toLocalDateInput(new Date(t.scheduled_start_at));
      const k = `${t.assignee_user_id || '__unassigned__'}|${dayKey}`;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t);
    }
    return map;
  }, [tasks]);

  // Linhas = técnicos + todo técnico de OS visível na semana + qualquer pessoa com tarefa na
  // semana (admin/financeiro/vendas) + "Sem responsável".
  //
  // D3 (23/10/2026): a OS entrava na célula "técnico|dia" do técnico dela, mas a linha só existia
  // para técnico ATIVO. Com o login do técnico inativo (o Roberto, da OS-00104), a OS não tinha
  // linha e sumia da grade — no desktop e no celular, que percorre as mesmas linhas. Agora o
  // técnico de OS visível ganha linha mesmo inativo, com o nome do próprio embed da OS. Linhas =
  // equipe (payees) é da Fase 1; aqui só se garante que nenhuma OS some.
  // Fase 3 (P7a): com a equipe da agenda (payees), as linhas são as pessoas dela — a OS e a tarefa casam pelo login do
  // payee (app_user_id); a pessoa sem login (o João) tem linha própria, sem OS nem tarefa para casar; o técnico sem payee
  // continua como linha extra. Sem a equipe (técnico, vendedor, ou a migration ainda não aplicada), as linhas de antes.
  const rows = useMemo(() => {
    const base: { id: string; full_name: string; semLogin?: boolean }[] = equipe
      ? [
          ...equipe.map((p) => ({ id: p.app_user_id ?? `payee:${p.payee_id}`, full_name: p.nome, semLogin: !p.app_user_id })),
          ...technicians.filter((t) => !equipe.some((p) => p.app_user_id === t.id)),
        ]
      : technicians;
    const extra = new Map<string, string>();
    const deDia = toLocalDateInput(days[0]);
    const ateDia = toLocalDateInput(days[days.length - 1]);
    for (const o of orders) {
      if (diasDaJanela(o.scheduled_start_at, o.scheduled_end_at, deDia, ateDia).length === 0) continue;
      for (const st of o.service_order_technicians || []) {
        if (st.user_id && !extra.has(st.user_id)
            && !base.some((x) => x.id === st.user_id)) {
          // Sem o nome (a RLS de app_users só mostra outro usuário ao admin), a linha vem
          // genérica — mas vem: a OS não pode sumir por falta de nome.
          extra.set(st.user_id, st.app_users?.full_name || 'Técnico sem nome');
        }
      }
    }
    for (const t of tasks) {
      if (t.assignee_user_id && t.app_users?.full_name
          && !base.some((x) => x.id === t.assignee_user_id)) {
        extra.set(t.assignee_user_id, t.app_users.full_name);
      }
    }
    return [
      ...base,
      ...Array.from(extra.entries()).map(([id, full_name]) => ({ id, full_name })),
      { id: '__unassigned__', full_name: 'Sem responsável' },
    ];
  }, [technicians, equipe, tasks, orders, days]);

  // Mobile (< lg): dias empilhados — zero scroll horizontal (Princípio 0)
  const mobileDays = days.map((d) => {
    const dayKey = toLocalDateInput(d);
    const dayOrders: any[] = [];
    const dayTasks: any[] = [];
    for (const r of rows) {
      // Sem a coluna do técnico, a OS de dois técnicos apareceria duas vezes no mesmo dia.
      for (const o of ordersByTechAndDay.get(`${r.id}|${dayKey}`) || []) {
        if (!dayOrders.some((x) => x.id === o.id)) dayOrders.push(o);
      }
      dayTasks.push(...(tasksByTechAndDay.get(`${r.id}|${dayKey}`) || []));
    }
    return { date: d, dayKey, orders: dayOrders, tasks: dayTasks };
  });

  return (
    <>
    <div className="lg:hidden space-y-3">
      {mobileDays.map(({ date, dayKey, orders: dOrders, tasks: dTasks }, i) => (
        <div key={i} className={cn('rounded-md border p-2.5 space-y-1.5', sameDay(date, today) && 'ring-1 ring-primary')}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className={sameDay(date, today) ? 'text-primary' : 'text-muted-foreground'}>
              {WEEKDAYS[i]} · {date.getDate()}/{date.getMonth() + 1}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {dOrders.length + dTasks.length > 0 ? `${dOrders.length + dTasks.length} item(ns)` : ''}
            </span>
          </div>
          {dOrders.length === 0 && dTasks.length === 0 && (
            <p className="text-[11px] text-muted-foreground">Livre</p>
          )}
          {dOrders.map((o) => (
            <div
              key={`mo-${o.id}`}
              onClick={() => onCardClick(o.id)}
              className={cn(
                'rounded-md p-1.5 text-xs cursor-pointer',
                statusConfig[o.status as keyof typeof statusConfig]?.className || 'bg-muted text-muted-foreground',
              )}
            >
              <span className="font-mono text-[10px] opacity-70 mr-1.5">{o.service_order_number}</span>
              <span className="font-medium">{o.clients?.name || '—'}</span>
              {o.scheduled_start_at && <span className="float-right font-semibold text-[10px]">{horaOuDesde(o, dayKey)}</span>}
            </div>
          ))}
          {dTasks.map((t) => (
            <div
              key={`mt-${t.id}`}
              onClick={() => onTaskClick(t)}
              className={cn(
                'rounded-md p-1.5 text-xs cursor-pointer',
                TASK_PRIORITY_CLASSES[t.priority] || TASK_PRIORITY_CLASSES.normal,
                t.status === 'done' && 'opacity-60 line-through',
              )}
            >
              <span className="font-medium">{t.title}</span>
              <span className="float-right text-[10px]">
                {t.app_users?.full_name ? t.app_users.full_name.split(' ')[0] : ''}
                {t.scheduled_start_at ? ` · ${fmtTime(t.scheduled_start_at)}` : ''}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>

    <div className="hidden lg:block">
      <div>
        <div className="grid grid-cols-[160px_repeat(7,1fr)] gap-1">
          <div className="p-2 text-xs font-semibold text-muted-foreground">Técnico</div>
          {days.map((d, i) => (
            <div
              key={i}
              className={cn(
                'p-2 text-center text-xs font-semibold rounded-md',
                sameDay(d, today) ? 'bg-primary/10 text-primary' : 'text-muted-foreground',
              )}
            >
              <div>{WEEKDAYS[i]}</div>
              <div className="text-sm font-bold text-foreground">{d.getDate()}/{d.getMonth() + 1}</div>
            </div>
          ))}

          {rows.map((tech) => (
            <div key={tech.id} className="contents">
              <div className="p-2 text-sm font-medium border-t flex items-center">
                {tech.full_name}
              </div>
              {days.map((d, i) => {
                const dayKey = toLocalDateInput(d);
                const cellOrders = ordersByTechAndDay.get(`${tech.id}|${dayKey}`) || [];
                const cellTasks = tasksByTechAndDay.get(`${tech.id}|${dayKey}`) || [];
                // Workload (padrão Asana/Sunsama): horas ocupadas no dia da pessoa. Cada item conta
                // só a parte da janela que cai neste dia, com teto na jornada (D5): uma OS antiga
                // de 72 h dá 8h aqui, e não "72h ⚠" num dia só.
                const loadH = [...cellOrders, ...cellTasks].reduce((s: number, it: any) =>
                  s + horasNoDia(it.scheduled_start_at, it.scheduled_end_at, dayKey, jornada), 0);
                const sobrecarga = loadH > jornada;
                return (
                  <div
                    key={`${tech.id}-${i}`}
                    className={cn(
                      'border-t min-h-[88px] p-1 space-y-1 cursor-pointer hover:bg-muted/40 transition-colors rounded-sm',
                      sameDay(d, today) && 'bg-primary/5',
                    )}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('[data-card]')) return;
                      // sem login (a pessoa da equipe que não usa o sistema) não recebe tarefa pela grade
                      if (tech.id === '__unassigned__' || ('semLogin' in tech && tech.semLogin)) return;
                      onCellClick(tech.id, d);
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      try {
                        const payload = JSON.parse(e.dataTransfer.getData('application/x-agenda-task'));
                        if (payload?.id && !('semLogin' in tech && tech.semLogin)) onTaskDrop(payload, tech.id, dayKey);
                      } catch { /* drop de algo que não é tarefa */ }
                    }}
                  >
                    {loadH > 0 && (
                      <div
                        data-testid={`carga-${tech.id}-${dayKey}`}
                        className={cn(
                          'text-[10px] font-semibold text-right pr-1 tabular-nums',
                          // Dia cheio (= jornada) é âmbar; vermelho só quando passa dela.
                          sobrecarga ? 'text-destructive'
                            : loadH >= 0.75 * jornada ? 'text-amber-600 dark:text-amber-400'
                            : 'text-muted-foreground',
                        )}
                      >
                        {Number.isInteger(loadH) ? loadH : loadH.toFixed(1)}h{sobrecarga ? ' ⚠' : ''}
                      </div>
                    )}
                    {cellOrders.map((o) => (
                      <div
                        key={`o-${o.id}`}
                        data-card
                        onClick={() => onCardClick(o.id)}
                        className={cn(
                          'rounded-md p-1.5 text-xs cursor-pointer hover:ring-1 hover:ring-primary transition-all',
                          statusConfig[o.status as keyof typeof statusConfig]?.className || 'bg-muted text-muted-foreground',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] opacity-70">
                            {o.service_order_number}
                          </span>
                          {o.scheduled_start_at && (
                            <span className="text-[10px] font-semibold">
                              {horaOuDesde(o, dayKey)}
                            </span>
                          )}
                        </div>
                        <div className="font-medium truncate">
                          {o.clients?.name || '—'}
                        </div>
                        {o.vessels?.name && (
                          <div className="truncate opacity-75 text-[10px]">
                            {o.vessels.name}
                          </div>
                        )}
                      </div>
                    ))}
                    {cellTasks.map((t) => (
                      <div
                        key={`t-${t.id}`}
                        data-card
                        draggable={!!t.scheduled_start_at}
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-agenda-task', JSON.stringify(t));
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onClick={(e) => { e.stopPropagation(); onTaskClick(t); }}
                        className={cn(
                          'rounded-md p-1.5 text-xs cursor-pointer hover:ring-1 hover:ring-primary transition-all',
                          TASK_PRIORITY_CLASSES[t.priority] || TASK_PRIORITY_CLASSES.normal,
                          t.status === 'done' && 'opacity-60 line-through',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] uppercase tracking-wide opacity-70 flex items-center gap-1">
                            <ListChecks className="h-3 w-3" /> Tarefa
                          </span>
                          {t.scheduled_start_at && (
                            <span className="text-[10px] font-semibold">
                              {fmtTime(t.scheduled_start_at)}
                            </span>
                          )}
                        </div>
                        <div className="font-medium truncate">{t.title}</div>
                        {t.location && (
                          <div className="truncate opacity-75 text-[10px]">{t.location}</div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
    </>
  );
}

// ============================================================
// MONTH VIEW
// ============================================================
function MonthView({
  cursor, orders, tasks, selectedDay, onSelectDay, onCardClick, onTaskClick,
}: {
  cursor: Date;
  orders: any[];
  tasks: any[];
  selectedDay: Date | null;
  onSelectDay: (d: Date | null) => void;
  onCardClick: (id: string) => void;
  onTaskClick: (task: ExistingTask) => void;
}) {
  const { t } = useI18n();
  const ag = t.agenda as any;
  const WEEKDAYS = ag.weekdaysShort as string[];
  const MONTH_NAMES = ag.monthNames as string[];
  const statusLabels = t.status as Record<string, string>;
  const today = new Date();
  const first = startOfMonth(cursor);
  const gridStart = startOfWeek(first);
  const days = useMemo(
    () => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)),
    [gridStart],
  );

  // Como na semana (D4): a OS conta em todo dia de Brasília que a janela cruza, dentro da grade.
  const ordersByDay = useMemo(() => {
    const map = new Map<string, any[]>();
    const deDia = toLocalDateInput(days[0]);
    const ateDia = toLocalDateInput(days[days.length - 1]);
    for (const o of orders) {
      for (const k of diasDaJanela(o.scheduled_start_at, o.scheduled_end_at, deDia, ateDia)) {
        if (!map.has(k)) map.set(k, []);
        map.get(k)!.push(o);
      }
    }
    return map;
  }, [orders, days]);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const t of tasks) {
      if (!t.scheduled_start_at) continue;
      const k = toLocalDateInput(new Date(t.scheduled_start_at));
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t);
    }
    return map;
  }, [tasks]);

  const selectedKey = selectedDay ? toLocalDateInput(selectedDay) : null;
  const selectedOrders = selectedKey ? ordersByDay.get(selectedKey) || [] : [];
  const selectedTasks = selectedKey ? tasksByDay.get(selectedKey) || [] : [];

  return (
    <div className="grid gap-4 grid-cols-1 lg:grid-cols-[1fr_320px]">
      <div>
        <div className="text-center text-lg font-semibold mb-3">
          {MONTH_NAMES[cursor.getMonth()]} {cursor.getFullYear()}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((w) => (
            <div key={w} className="p-2 text-center text-xs font-semibold text-muted-foreground">
              {w}
            </div>
          ))}
          {days.map((d, i) => {
            const dayKey = toLocalDateInput(d);
            const dayOrders = ordersByDay.get(dayKey) || [];
            const dayTasks = tasksByDay.get(dayKey) || [];
            const inMonth = d.getMonth() === cursor.getMonth();
            const isToday = sameDay(d, today);
            const isSelected = selectedDay && sameDay(d, selectedDay);
            return (
              <button
                key={i}
                onClick={() => onSelectDay(d)}
                className={cn(
                  'min-h-[80px] rounded-md border p-2 text-left transition-colors',
                  inMonth ? 'bg-background' : 'bg-muted/30 text-muted-foreground',
                  isToday && 'ring-2 ring-primary',
                  isSelected && 'bg-primary/10 border-primary',
                  'hover:bg-muted/50',
                )}
              >
                <div className="text-sm font-medium">{d.getDate()}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {/* No celular a célula do mês tem ~45px. O pino "2 tarefas" ocupa ~61px e
                      vazava para fora do dia. Abaixo de sm fica só o número; a partir de sm
                      volta a palavra inteira. */}
                  {dayOrders.length > 0 && (
                    <span
                      data-testid={`mes-os-${dayKey}`}
                      className="inline-flex items-center rounded-full bg-primary/15 text-primary px-1 sm:px-2 py-0.5 text-[10px] font-medium"
                    >
                      {dayOrders.length}<span className="hidden sm:inline">&nbsp;OS</span>
                    </span>
                  )}
                  {dayTasks.length > 0 && (
                    <span className="inline-flex items-center rounded-full bg-secondary text-secondary-foreground px-1 sm:px-2 py-0.5 text-[10px] font-medium">
                      {dayTasks.length}
                      <span className="hidden sm:inline">
                        &nbsp;tarefa{dayTasks.length > 1 ? 's' : ''}
                      </span>
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <Card className="p-4 space-y-3 max-h-[600px] overflow-y-auto">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <CalendarDays className="h-4 w-4" />
          {selectedDay
            ? selectedDay.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
            : 'Selecione um dia'}
        </div>
        {!selectedDay && (
          <p className="text-xs text-muted-foreground">
            Clique em um dia do calendário para ver OS e tarefas programadas.
          </p>
        )}
        {selectedDay && selectedOrders.length === 0 && selectedTasks.length === 0 && (
          <p className="text-xs text-muted-foreground">Nenhuma OS ou tarefa neste dia.</p>
        )}
        {selectedOrders.map((o) => (
          <div
            key={`o-${o.id}`}
            onClick={() => onCardClick(o.id)}
            className={cn(
              'rounded-md p-2 text-xs cursor-pointer hover:ring-1 hover:ring-primary transition-all',
              statusConfig[o.status as keyof typeof statusConfig]?.className || 'bg-muted text-muted-foreground',
            )}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono opacity-70">{o.service_order_number}</span>
              {o.scheduled_start_at && selectedKey && (
                <span className="font-semibold">{horaOuDesde(o, selectedKey)}</span>
              )}
            </div>
            <div className="font-medium mt-0.5">
              {o.clients?.name || '—'}
            </div>
            {o.vessels?.name && (
              <div className="opacity-75 text-[11px]">{o.vessels.name}</div>
            )}
            <StatusBadge className={cn('mt-1', statusConfig[o.status as keyof typeof statusConfig]?.className || 'bg-muted text-muted-foreground')}>
              {statusLabels[o.status] || o.status}
            </StatusBadge>
          </div>
        ))}
        {selectedTasks.map((t) => (
          <div
            key={`t-${t.id}`}
            onClick={() => onTaskClick(t)}
            className={cn(
              'rounded-md p-2 text-xs cursor-pointer hover:ring-1 hover:ring-primary transition-all',
              TASK_PRIORITY_CLASSES[t.priority] || TASK_PRIORITY_CLASSES.normal,
              t.status === 'done' && 'opacity-60 line-through',
            )}
          >
            <div className="flex items-center justify-between">
              <span className="uppercase tracking-wide opacity-70 text-[10px] flex items-center gap-1">
                <ListChecks className="h-3 w-3" /> Tarefa
              </span>
              {t.scheduled_start_at && (
                <span className="font-semibold">{fmtTime(t.scheduled_start_at)}</span>
              )}
            </div>
            <div className="font-medium mt-0.5">{t.title}</div>
            {t.app_users?.full_name && (
              <div className="opacity-75 text-[11px]">{t.app_users.full_name}</div>
            )}
            {t.location && (
              <div className="opacity-75 text-[11px]">{t.location}</div>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}

// ============================================================
// QUICK SCHEDULE DIALOG (OS)
// ============================================================
// Opção "Sem responsável" da lista de técnico: o combobox não tem limpar, e o técnico é opcional.
const SEM_RESPONSAVEL = '__sem_responsavel__';

/**
 * O técnico que a OS já tem (revisão de 23/10/2026): o primeiro vínculo de
 * service_order_technicians, com o nome do embed. Reagendar a OS-00104 abria o diálogo com
 * "Sem responsável", a agenda do Roberto não era conferida e o toast dizia "(sem responsável)"
 * com ele ainda vinculado.
 */
function tecnicoDaOs(orders: any[], id: string): { id: string; full_name: string } | null {
  const v = (orders.find((o) => o.id === id)?.service_order_technicians || [])
    .find((l: any) => l?.user_id);
  return v ? { id: v.user_id, full_name: v.app_users?.full_name || 'Técnico da OS' } : null;
}

function QuickScheduleDialog({
  open, onOpenChange, prefillTechnicianId, prefillDate, prefillOrderId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  prefillTechnicianId?: string;
  prefillDate?: string;
  prefillOrderId?: string;
}) {
  // 09/12/2026 (bug "lista de OS vazia no Agendar OS"): erro ou carregamento apareciam só como "Nada encontrado".
  const { data: schedulable = [], isLoading: carregandoOs, isError: erroNasOs } = useSchedulableOrders();
  // D2 (23/10/2026): a lista era useTechnicians (técnico com login ativo), que hoje dá zero
  // pessoas — e o técnico era obrigatório, então não se agendava OS nenhuma por aqui. Agora a
  // lista é de quem pode responder pela OS (admin/técnico ativo ou com favorecido ativo) e o
  // técnico é opcional.
  const { data: responsaveis = [] } = useResponsaveisDaOs();
  const quickSchedule = useQuickSchedule();
  // Agenda de Produção, Fase 2 (P4): com a agenda automática ligada, o dia escolhido é o pedido do dono
  // e a agenda escolhe os turnos e a equipe.
  const { data: modoDaProposta } = useModoDaProposta();

  const [orderId, setOrderId] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  // Local submitting flag prevents double-submit during the brief async window
  // before quickSchedule.isPending becomes true after mutateAsync is called
  const [submitting, setSubmitting] = useState(false);
  // O técnico do campo veio da OS (e não de quem preenche): trocar de OS troca ele junto.
  const tecnicoVeioDaOs = useRef(false);
  const prefillDaOsAplicado = useRef(false);

  useEffect(() => {
    if (open) {
      setOrderId(prefillOrderId || '');
      setTechnicianId(prefillTechnicianId || '');
      setDate(prefillDate || toLocalDateInput(new Date()));
      setStartTime('09:00');
      setEndTime('11:00');
      setSubmitting(false);
      tecnicoVeioDaOs.current = false;
      prefillDaOsAplicado.current = false;
    }
  }, [open, prefillTechnicianId, prefillDate, prefillOrderId]);

  /** Escolhida a OS, o técnico dela vem junto — salvo se quem preenche já escolheu outro. */
  const trazerTecnicoDaOs = (id: string, atual: string) => {
    if (atual && !tecnicoVeioDaOs.current) return;
    const t = tecnicoDaOs(schedulable, id);
    setTechnicianId(t?.id ?? '');
    tecnicoVeioDaOs.current = !!t;
  };

  // OS que já vem escolhida (prefillOrderId): o técnico dela entra quando a lista chegar.
  useEffect(() => {
    if (!open || !prefillOrderId || prefillDaOsAplicado.current || !schedulable.length) return;
    prefillDaOsAplicado.current = true;
    trazerTecnicoDaOs(prefillOrderId, prefillTechnicianId || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefillOrderId, schedulable]);

  // O técnico vinculado à OS pode não estar na lista de responsáveis (login inativo sem
  // favorecido ativo): ele entra como opção, com o nome do embed, para o campo não mentir
  // "Sem responsável".
  const opcoesDeTecnico = useMemo(() => {
    const lista = responsaveis.map((t) => ({ value: t.id, label: t.full_name, description: undefined as string | undefined }));
    const daOs = orderId ? tecnicoDaOs(schedulable, orderId) : null;
    if (daOs && !lista.some((o) => o.value === daOs.id)) {
      lista.push({ value: daOs.id, label: daOs.full_name, description: 'vinculado à OS' });
    }
    return [{ value: SEM_RESPONSAVEL, label: 'Sem responsável', description: undefined }, ...lista];
  }, [responsaveis, schedulable, orderId]);

  const handleSave = async () => {
    if (submitting || quickSchedule.isPending) return;
    if (!orderId || !date || !startTime) {
      toast.error('Preencha OS, data e hora de início');
      return;
    }
    const startISO = new Date(`${date}T${startTime}:00`).toISOString();
    const endISO = endTime ? new Date(`${date}T${endTime}:00`).toISOString() : null;
    if (endISO && endISO <= startISO) {
      toast.error('O fim precisa ser depois do início');
      return;
    }

    setSubmitting(true);
    try {
      const res: any = await quickSchedule.mutateAsync({
        service_order_id: orderId,
        technician_user_id: technicianId || null,
        scheduled_start_at: startISO,
        scheduled_end_at: endISO,
      });
      // Success: only reached if mutateAsync resolves without throwing.
      // O toast diz o status RESULTANTE: a OS que aguarda peça ganha data e continua aguardando.
      // "(sem responsável)" só quando a OS de fato ficou sem técnico: campo vazio com o técnico
      // ainda vinculado à OS não é "sem responsável" (revisão de 23/10/2026).
      toast.success(`${res?.mensagem || 'OS agendada'}${res?.semResponsavel ? ' (sem responsável)' : ''}`);
      if (res?.warning) toast.warning(res.warning);
      onOpenChange(false);
    } catch (err: any) {
      // Error: only reached if mutateAsync throws (mutationFn threw)
      toast.error(err?.message || 'Erro ao agendar OS');
      setSubmitting(false);
    }
  };

  const isBusy = submitting || quickSchedule.isPending;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!isBusy) onOpenChange(v); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Agendar Ordem de Serviço</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Ordem de Serviço *</Label>
            <EntityCombobox
              value={orderId}
              onChange={(v) => { setOrderId(v); trazerTecnicoDaOs(v, technicianId); }}
              placeholder={carregandoOs ? 'Carregando as OS…' : 'Selecione uma OS'}
              emptyText={erroNasOs ? 'Não consegui carregar as OS. Feche e abra de novo.' : carregandoOs ? 'Carregando as OS…' : 'Nenhuma OS ou orçamento em aberto para agendar'}
              options={schedulable.map((o: any) => ({
                value: o.id,
                label: `${o.service_order_number} — ${o.clients?.name || '—'}`,
                description: o.vessels?.name || undefined,
                searchTerms: [
                  o.service_order_number,
                  o.clients?.name || '',
                  o.vessels?.name || '',
                ],
              }))}
            />
          </div>

          <div className="space-y-2">
            <Label>Técnico (opcional)</Label>
            <EntityCombobox
              value={technicianId}
              onChange={(v) => {
                setTechnicianId(v === SEM_RESPONSAVEL ? '' : v);
                tecnicoVeioDaOs.current = false;
              }}
              placeholder="Sem responsável"
              options={opcoesDeTecnico}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-2">
              <Label>Data *</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Início *</Label>
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Fim</Label>
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>
          {modoDaProposta === 'ligado' && (
            <p className="text-sm text-muted-foreground">{TEXTO_AGENDA_AUTOMATICA_LIGADA}</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isBusy}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={isBusy}>
            {isBusy && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
            {isBusy ? 'Agendando...' : 'Agendar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

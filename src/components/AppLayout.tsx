import { ReactNode, useState, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/use-auth';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  LayoutDashboard, Users, Ship, Anchor, Package, ClipboardList,
  DollarSign, BarChart3, Settings, ChevronLeft, ChevronRight, Menu, TrendingUp,
  Warehouse, Building2, Wrench, History, LogOut, CalendarDays, MessageCircle,
  Database, ChevronDown, Rocket, ShoppingCart, FileDown, Target, CheckCircle2, Bell, CalendarClock, Truck, Camera, FileText, Bot, Boxes, LayoutGrid, ListChecks,
  Sparkles, ArrowLeftRight, TrendingDown, Wallet, Wand2, Landmark, Receipt, HardHat, HandCoins
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Badge } from '@/components/ui/badge';
import { NotificationBell } from '@/components/NotificationBell';
import { WhatsAppBell } from '@/components/WhatsAppBell';
import { PendingActionsBell } from '@/components/ai/PendingActionsBell';
import { PWAInstallPrompt } from '@/components/PWAInstallPrompt';
import { AIAgentWidget } from '@/components/ai/AIAgentWidget';
import { OfflineIndicator } from '@/components/OfflineIndicator';
import { DiagnosticExportButton } from '@/components/DiagnosticExportButton';
import { Button } from '@/components/ui/button';
import { usePushNotifications, requestPushPermission } from '@/hooks/use-push-notifications';
import { useSuggestionsCount } from '@/hooks/use-agenda';
import { useFinanceReviewCount } from '@/hooks/use-finance-review';
import { toast } from 'sonner';
import { Moon, Sun } from 'lucide-react';
import { getThemeMode, THEME_EVENT, toggleThemeMode, type ThemeMode } from '@/v2/theme';
import { useRoteiroVisivel } from '@/hooks/use-roteiro-visivel';

/** Alternador ☀/🌙 do header — mesmo estado global dos botões das páginas v2. */
function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>(getThemeMode);
  useEffect(() => {
    const onChange = (e: Event) => setMode((e as CustomEvent<ThemeMode>).detail);
    window.addEventListener(THEME_EVENT, onChange);
    return () => window.removeEventListener(THEME_EVENT, onChange);
  }, []);
  return (
    <button
      type="button"
      onClick={() => toggleThemeMode()}
      aria-label={mode === 'light' ? 'Mudar para tema escuro' : 'Mudar para tema claro'}
      title={mode === 'light' ? 'Tema escuro (Ponte de Comando)' : 'Tema claro (Estaleiro Claro)'}
      className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
    >
      {mode === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
    </button>
  );
}

// ── HBR Systems brand mark (inline SVG) ──────────────────────────────────────
function HbrMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="32" height="32" rx="7" fill="#C8A063" fillOpacity="0.15" />
      <text x="5" y="22" fontSize="17" fontWeight="900" fill="#C8A063" fontFamily="system-ui, sans-serif" letterSpacing="-0.5">H</text>
      <path d="M3 26 C8 21 13 27 19 24 C23 22 27 23 30 21" stroke="#C8A063" strokeWidth="1.8" fill="none" strokeLinecap="round"/>
      <path d="M3 28 C9 23 15 29 21 26 C25 24 28 25 31 24" stroke="#7FA0B8" strokeWidth="1.2" fill="none" strokeLinecap="round" opacity="0.65"/>
    </svg>
  );
}

type NavItem = {
  label: string;
  icon: typeof LayoutDashboard;
  path: string;
  roles?: string[];
  /** Só aparece com o roteiro de execução ligado (useRoteiroVisivel, 05/10/2026). */
  soComRoteiro?: boolean;
};

type NavGroup = {
  id: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles?: string[];
  items: NavItem[];
  /**
   * Grupo de uma porta só: aparece como link direto, sem abrir e fechar. "Relatórios ▸
   * Central de relatórios" era um clique a mais para chegar ao único lugar do grupo.
   */
  direto?: boolean;
};

/**
 * Rotas que não têm item próprio no menu e moram em outro destino. Sem isto, o prefixo
 * acenderia o item errado: /v2/financial/cadastro acenderia a Visão Geral, mas a casa da Saúde
 * do cadastro é Fornecedores (26/09/2026).
 */
const MORA_EM: Array<[string, string]> = [
  ['/v2/financial/cadastro', '/v2/suppliers'],
];

const roleLabels: Record<string, string> = {
  admin: 'Administrador',
  technician: 'Técnico',
  financial: 'Financeiro',
  seller: 'Vendedor',
  external_seller: 'Vendedor Externo',
  other: 'Usuário',
};

export function AppLayout({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  usePushNotifications();
  // Quantas sugestões esperam decisão: só a contagem (a lista para em 100), cacheada,
  // então montar no layout não custa uma ida extra ao banco por tela.
  const { data: sugestoesPendentes = 0 } = useSuggestionsCount();
  // Mesmo raciocínio para o financeiro: uma fila de aprovação que ninguém vê é uma fila
  // que ninguém trabalha. Só a contagem, não as linhas.
  const { data: propostasPendentes = 0 } = useFinanceReviewCount();

  const [showPushBanner, setShowPushBanner] = useState(false);

  useEffect(() => {
    if (!user) return;
    if (localStorage.getItem('push_banner_dismissed') === '1') return;
    if (localStorage.getItem('push_registered') === '1') return;
    if (!('PushManager' in window)) return;
    const isMobile = window.innerWidth < 640;
    if (!isMobile) return;
    supabase
      .from('push_subscriptions')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) setShowPushBanner(true);
      });
  }, [user?.id]);

  const handleEnablePush = async () => {
    if (!user) return;
    const ok = await requestPushPermission(user.id);
    if (ok) {
      localStorage.setItem('push_registered', '1');
      setShowPushBanner(false);
      toast.success('Notificações ativadas!');
    } else {
      toast.error('Permissão negada. Ative nas configurações do iPhone em Safari → MarineFlow.');
    }
  };

  const { data: logoSetting } = useQuery({
    queryKey: ['company-logo'],
    queryFn: async () => {
      const { data } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'company_logo_url')
        .maybeSingle();
      return data?.value || null;
    },
    staleTime: 5 * 60 * 1000,
  });



  const groups: NavGroup[] = [
    {
      id: 'operacional',
      label: 'Operacional',
      icon: Wrench,
      roles: ['admin', 'financial', 'technician', 'seller'],
      items: [
        { label: 'CRM & Funil', icon: Target, path: '/v2/crm' },
        { label: 'Ordens de Serviço', icon: ClipboardList, path: '/v2/service-orders' },
        { label: 'Orçamentos', icon: FileText, path: '/v2/quotes' },
        { label: 'Agenda', icon: CalendarDays, path: '/v2/agenda' },
        { label: 'Quadro do Dia', icon: LayoutGrid, path: '/day-board', roles: ['admin', 'financial', 'technician'], soComRoteiro: true },
        { label: 'Roteiros Padrão', icon: ListChecks, path: '/step-templates', roles: ['admin', 'financial', 'technician'], soComRoteiro: true },
        { label: 'Motor de Vendas', icon: Rocket, path: '/v2/prospecting', roles: ['admin'] },
        // Cobranças mudou para Financeiro (23/09/2026): perseguir quem deve é trabalho de
        // dinheiro, e ficava longe de Contas a Receber, que é a mesma conversa.
      ],
    },
    {
      id: 'vendas-externas',
      label: 'Vendas Externas',
      icon: ShoppingCart,
      items: [
        { label: 'Meus Orçamentos', icon: ClipboardList, path: '/v2/external-quotes' },
        { label: 'Meus Prospectos', icon: Users, path: '/v2/external-quotes/leads', roles: ['external_seller', 'seller', 'admin'] },
        { label: 'Catálogo de Produtos', icon: Package, path: '/v2/external-quotes/catalog', roles: ['external_seller', 'seller', 'admin'] },
        { label: 'Aprovar Orçamentos', icon: CheckCircle2, path: '/v2/external-quotes/approval', roles: ['admin', 'financial'] },
      ],
    },
    {
      id: 'cadastros',
      label: 'Cadastros',
      icon: Database,
      roles: ['admin', 'financial', 'technician', 'seller'],
      items: [
        { label: 'Clientes', icon: Users, path: '/v2/clients' },
        // Decisão 9 (21/10/2026): o cadastro tem barcos e motorhomes. Texto literal (= TERMO_GERAL_PLURAL de
        // @/lib/unidade) porque AppLayout.menu.test.tsx lê os rótulos do menu direto do código.
        { label: 'Embarcações e veículos', icon: Ship, path: '/v2/vessels' },
        { label: 'Marinas', icon: Anchor, path: '/v2/marinas' },
        { label: 'Produtos', icon: Package, path: '/v2/products' },
        { label: 'Serviços', icon: Wrench, path: '/v2/services' },
        { label: 'Fornecedores', icon: Building2, path: '/v2/suppliers' },
        // Sócios, diaristas, prestadores e comissionados — com CPF, Pix e conta. É cadastro
        // de PESSOA, igual a Clientes e Fornecedores; vivia no Financeiro só porque é lá
        // que o dinheiro sai.
        { label: 'Favorecidos', icon: Wallet, path: '/v2/payees', roles: ['admin', 'financial'] },
        // Conectar o banco se faz uma vez e se revisita raramente: é cadastro, não é
        // trabalho diário, e ocupava uma linha entre as coisas que são.
        { label: 'Contas Bancárias', icon: Landmark, path: '/v2/financial/banks', roles: ['admin', 'financial'] },
      ],
    },
    {
      // Operações de suprimento: comprar, receber a mercadoria e conferir o
      // estoque. "Entrada de Mercadoria (XML)" vivia em Cadastros, mas não é um
      // cadastro — movimenta estoque e gera contas a pagar; e ficava longe de
      // Ordens de Compra, que é justamente a etapa anterior do mesmo processo.
      id: 'estoque-compras',
      label: 'Estoque & Compras',
      icon: Boxes,
      roles: ['admin', 'financial'],
      items: [
        { label: 'Central de Compras', icon: ShoppingCart, path: '/v2/purchasing', roles: ['admin', 'financial'] },
        { label: 'Cotações', icon: ClipboardList, path: '/v2/purchasing/quotes', roles: ['admin', 'financial'] },
        { label: 'Entrada de Mercadoria (XML)', icon: FileDown, path: '/v2/inventory/import-xml', roles: ['admin'] },
        { label: 'Ordens de Compra', icon: Truck, path: '/v2/purchase-orders', roles: ['admin', 'financial'] },
        { label: 'Assistente de Compras', icon: ShoppingCart, path: '/v2/inventory/smart-purchase', roles: ['admin', 'financial'] },
        { label: 'Estoque', icon: Package, path: '/v2/inventory', roles: ['admin', 'financial'] },
      ],
    },
    {
      id: 'financeiro',
      label: 'Financeiro',
      icon: DollarSign,
      // REORGANIZADO EM 23/09/2026, a pedido do dono ("uma lista enorme de opções").
      //
      // O problema não era o tamanho da lista: era que o setor tinha DOIS menus
      // concorrentes e nenhum dos dois completo. Havia 12 itens aqui e 13 abas dentro de
      // /v2/financial; cinco apareciam nos dois lugares (Extrato, Conciliação, Contas a
      // Pagar, Regras, Contas Bancárias) e sete abas não existiam no menu — quem
      // procurasse "Fechamento" não achava, e quem clicasse em "Contas a Pagar" caía numa
      // página com treze abas, uma delas chamada "Contas a Pagar".
      //
      // A regra agora: o MENU é destino (o que vou fazer agora) e a ABA é recorte do mesmo
      // material (de que ângulo eu olho). Nada aparece nos dois.
      //
      // Saíram daqui: Fiscal e Relatórios viraram grupos próprios (abaixo), Favorecidos e
      // Contas Bancárias foram para Cadastros, Regras é aba do Extrato — é lá que ela
      // atua — e Comissões saiu do menu por ser tela de uso raro; virou aba de Contas a
      // Pagar, que é de onde a comissão é paga.
      //
      // 26/09/2026: as 14 abas de /v2/financial acabaram — cada item daqui abre SÓ o seu
      // assunto. Cobranças virou aba de Contas a Receber (é a mesma conversa: quem me deve).
      items: [
        { label: 'Visão Geral', icon: DollarSign, path: '/v2/financial', roles: ['admin', 'financial'] },
        { label: 'Extrato', icon: Sparkles, path: '/v2/financial/inbox', roles: ['admin', 'financial'] },
        { label: 'Conciliação', icon: ArrowLeftRight, path: '/v2/financial/reconciliation', roles: ['admin', 'financial'] },
        { label: 'Contas a Receber', icon: TrendingUp, path: '/v2/receivables', roles: ['admin', 'financial'] },
        { label: 'Contas a Pagar', icon: TrendingDown, path: '/v2/financial/payables', roles: ['admin', 'financial'] },
        // Comissões voltou ao menu em 04/12/2026, pedido do dono ("deixa no menu"): ele não achava a Folha de comissão
        // do técnico. Continua sendo a aba de Contas a Pagar; o item só leva direto a ela (o mais específico acende).
        { label: 'Comissões', icon: HandCoins, path: '/v2/financial/payables/comissoes', roles: ['admin', 'financial'] },
        // Despesas (26/09/2026): o que JÁ saiu e em que categoria entrou. Contas a Pagar é o que
        // ainda se deve; faltava um lugar para o dono ver para onde foi o dinheiro.
        { label: 'Despesas', icon: Receipt, path: '/v2/financial/despesas', roles: ['admin', 'financial'] },
        // Diárias (28/09/2026): dias dos freelancers e o saldo com cada um (decisão D6 do dono).
        { label: 'Diárias', icon: HardHat, path: '/v2/financial/diarias', roles: ['admin', 'financial'] },
      ],
    },
    {
      // Documento legal não é dinheiro. As duas notas fiscais viviam perdidas no meio de
      // contas a pagar, e desde 23/09 a lista de emissão mostra NF-e e NFS-e juntas —
      // então um destino só basta. A página dedicada /fiscal/nfse continua existindo para
      // quem chega por link, mas não precisa de linha própria no menu.
      id: 'fiscal',
      label: 'Fiscal',
      icon: Receipt,
      roles: ['admin'],
      items: [
        { label: 'Notas Fiscais', icon: Receipt, path: '/v2/fiscal/emissao', roles: ['admin'] },
      ],
    },
    {
      // Leitura, não ação — e é por isso que o grupo existe.
      //
      // 26/09/2026, pedido do dono: "tudo que é demonstrativo ou relatório deveria estar em
      // uma só aba". DRE, Aging e Gerenciais eram três entradas; agora é uma porta só, a
      // Central de relatórios, com Resumo do mês, Fluxo de caixa, DRE, Para onde foi o
      // dinheiro, Quem deve e a quem devo, e Operação lá dentro, como abas.
      id: 'relatorios',
      label: 'Relatórios',
      icon: BarChart3,
      roles: ['admin', 'financial'],
      direto: true,
      items: [
        { label: 'Central de relatórios', icon: BarChart3, path: '/v2/reports', roles: ['admin', 'financial'] },
      ],
    },
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      icon: MessageCircle,
      roles: ['admin', 'financial', 'seller'],
      items: [
        { label: 'Leads / Inbox', icon: MessageCircle, path: '/v2/whatsapp/leads' },
        { label: 'Agendar Status', icon: Camera, path: '/v2/whatsapp/status' },
        { label: 'Agendamentos', icon: CalendarClock, path: '/v2/whatsapp/scheduled', roles: ['admin', 'financial'] },
        { label: 'Logs', icon: History, path: '/v2/whatsapp/logs', roles: ['admin'] },
      ],
    },
    {
      id: 'sistema',
      label: 'Sistema',
      icon: Settings,
      roles: ['admin'],
      items: [
        { label: 'Configurações', icon: Settings, path: '/v2/settings' },
        { label: 'Atividade da IA', icon: Bot, path: '/ai-activity' },
        { label: 'Log de Auditoria', icon: History, path: '/v2/audit-log' },
      ],
    },
  ];

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';

    // D6/F4 (19/09/2026): os itens do Financeiro viraram rotas de verdade (/v2/financial/inbox),
    // então o menu compara só o pathname. Um item por caminho; nada de ?tab= aqui. As abas de
    // cada tela são um segmento a mais (/v2/financial/inbox/cartao) e acendem o item da tela.
    const rota = path;
    const moradia = MORA_EM.find(([prefixo]) => location.pathname === prefixo || location.pathname.startsWith(prefixo + '/'));
    const pathname = moradia ? moradia[1] : location.pathname;
    if (pathname === rota) return true;

    // Item mais específico ganha, para /v2/clients não acender junto de /v2/clients/:id
    // (e /v2/financial não acender junto de /v2/financial/inbox).
    const allPaths = groups.flatMap(g => g.items.map(i => i.path));
    const matchingPaths = allPaths.filter(p => pathname.startsWith(p) && (pathname.length === p.length || pathname.charAt(p.length) === '/'));
    const longestMatch = matchingPaths.reduce((a, b) => a.length > b.length ? a : b, '');

    if (longestMatch) {
      return rota === longestMatch;
    }

    // Fallback para caminhos sem item exato no menu (como /clients/new).
    return pathname.startsWith(rota + '/');
  };

  const roteiroVisivel = useRoteiroVisivel();

  // Filter items based on roles and dynamic permissions (metadata.visible_areas)
  const visibleAreas = (user?.metadata as any)?.visible_areas as string[] | undefined;
  // Support legacy department field too just in case
  const legacyAreas = user?.department ? user.department.split(',').map(s => s.trim()) : [];
  const allowedGroups = visibleAreas || (legacyAreas.length > 0 ? legacyAreas : null);

  const visibleGroups = groups
    .filter((g) => {
      // Admins always see everything
      if (user?.role === 'admin') return true;

      // If user has specific group permissions, use them
      if (allowedGroups && allowedGroups.length > 0) {
        return allowedGroups.includes(g.id);
      }
      // Fallback to role-based filtering
      return !g.roles || (user && g.roles.includes(user.role));
    })
    .map((g) => ({
      ...g,
      items: g.items
        .filter((i) => !i.soComRoteiro || roteiroVisivel)
        .filter((i) => !i.roles || (user && i.roles.includes(user.role))),
    }))
    .filter((g) => g.items.length > 0);

  // Track open/closed state per group. Default: only "operacional" open.
  const [openGroup, setOpenGroup] = useState<string | null>('operacional');

  // Auto-expand the group that contains the active route.
  // user?.id nas deps: no primeiro render o auth ainda não resolveu e
  // visibleGroups vem vazio — sem re-rodar, um hard refresh em /v2/clients
  // deixava Cadastros aceso porém fechado (bug pré-existente da v1).
  useEffect(() => {
    const activeGroup = visibleGroups.find((g) => g.items.some((i) => isActive(i.path)));
    if (activeGroup) {
      setOpenGroup(activeGroup.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, user?.id, user?.role]);

  const initials = user?.full_name
    ?.split(' ')
    .map(n => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const toggleGroup = (id: string) => setOpenGroup((prev) => (prev === id ? null : id));

  const renderNavItem = (item: NavItem, indent = true) => {
    // Contador da Caixa de Entrada: sem ele, as sugestões do agente só existem para quem
    // já sabe que a aba existe. É o padrão de fila de aprovação — o número no menu é o
    // que faz a pessoa entrar. Recolhido, vira um ponto (não cabe número).
    const pendentes = item.path === '/v2/agenda'
      ? sugestoesPendentes
      : item.path === '/v2/financial/inbox' ? propostasPendentes : 0;
    const ativo = isActive(item.path);
    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={() => setMobileOpen(false)}
        aria-current={ativo ? 'page' : undefined}
        className={cn(
          'relative flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition-colors',
          indent && !collapsed ? 'pl-9 pr-3' : 'px-3',
          ativo
            ? 'bg-sidebar-primary/15 text-sidebar-primary'
            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
        )}
        title={collapsed && pendentes > 0
          ? `${item.label} — ${pendentes} na caixa de entrada`
          : (collapsed ? item.label : undefined)}
      >
        <item.icon className="h-4 w-4 shrink-0" />
        {!collapsed && <span>{item.label}</span>}
        {pendentes > 0 && (collapsed ? (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
        ) : (
          <span className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
            {pendentes > 99 ? '99+' : pendentes}
          </span>
        ))}
      </Link>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* ── Brand Header ── */}
      <div className="flex h-16 items-center gap-3 px-3 border-b border-sidebar-border">
        <Link to="/" className="flex items-center gap-2.5 min-w-0">
          <HbrMark size={collapsed ? 36 : 32} />
          {!collapsed && (
            logoSetting ? (
              <img src={logoSetting} alt="HBR Systems" className="h-9 w-auto max-w-[120px] object-contain" />
            ) : (
              <div className="flex flex-col leading-none select-none">
                <span className="text-[17px] font-black tracking-[0.18em] text-sidebar-primary">HBR</span>
                <div className="flex items-center gap-1 mt-[3px]">
                  <div className="h-px w-3.5 bg-sidebar-primary/60" />
                  <span className="text-[7.5px] font-bold tracking-[0.38em] text-sidebar-foreground/75 uppercase">Systems</span>
                  <div className="h-px w-3.5 bg-[#7FA0B8]/50" />
                </div>
              </div>
            )
          )}
        </Link>
      </div>

      <nav className="flex-1 space-y-1 p-2 overflow-y-auto scrollbar-thin">
        {/* Dashboard always visible at top */}
        <Link
          to="/v2/dashboard"
          onClick={() => setMobileOpen(false)}
          className={cn(
            'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
            isActive('/v2/dashboard')
              ? 'bg-sidebar-primary/15 text-sidebar-primary'
              : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
          )}
          title={collapsed ? t.nav.dashboard : undefined}
        >
          <LayoutDashboard className="h-4 w-4 shrink-0" />
          {!collapsed && <span>{t.nav.dashboard}</span>}
        </Link>

        {visibleGroups.map((group) => {
          const groupHasActive = group.items.some((i) => isActive(i.path));
          const isOpen = openGroup === group.id;

          if (collapsed) {
            // In collapsed mode, render items flat (icon-only) so navigation still works
            return (
              <div key={group.id} className="pt-1">
                {group.items.map((item) => renderNavItem(item, false))}
              </div>
            );
          }

          // Grupo de uma porta só vira link direto: abrir um grupo para ver um item só era um
          // clique a mais (Relatórios → Central de relatórios).
          if (group.direto && group.items.length === 1) {
            return <div key={group.id}>{renderNavItem(group.items[0], false)}</div>;
          }

          return (
            <Collapsible key={group.id} open={isOpen} onOpenChange={() => toggleGroup(group.id)}>
              <CollapsibleTrigger
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors',
                  groupHasActive
                    ? 'text-sidebar-primary'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                )}
              >
                <group.icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left">{group.label}</span>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 transition-transform',
                    isOpen ? 'rotate-0' : '-rotate-90'
                  )}
                />
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-0.5 pt-0.5">
                {group.items.map((item) => renderNavItem(item))}
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </nav>

      {/* Version footer */}
      {!collapsed && (
        <div className="px-3 pb-1 pt-0">
          <p className="text-[10px] text-sidebar-foreground/30 text-center select-none">v1.2.0</p>
        </div>
      )}
      <div className="hidden lg:flex border-t border-sidebar-border p-2">
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex w-full items-center justify-center rounded-lg py-2 text-sidebar-foreground hover:bg-sidebar-accent transition-colors"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );

  return (
    // app-shell troca h-screen (100vh) por 100dvh e recua as áreas do sistema quando
    // instalado. Ver o bloco "APP INSTALADO NO CELULAR" em index.css.
    <div className="app-shell flex w-full overflow-hidden bg-background">
      <aside
        className={cn(
          'hidden lg:flex flex-col bg-sidebar border-r border-sidebar-border transition-all duration-200 shrink-0',
          collapsed ? 'w-16' : 'w-60'
        )}
      >
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-foreground/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-64 bg-sidebar shadow-xl animate-slide-in-right">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex flex-1 flex-col overflow-hidden">
        <OfflineIndicator />
        <header className="flex h-14 items-center gap-4 border-b border-border/60 bg-background px-4 lg:px-6 shrink-0">
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden rounded-lg p-1.5 hover:bg-muted transition-colors"
          >
            <Menu className="h-5 w-5" />
          </button>
          {/* Mobile brand mark */}
          <Link to="/" className="lg:hidden flex items-center gap-2">
            <HbrMark size={28} />
            <span className="text-sm font-black tracking-widest text-primary">HBR</span>
          </Link>
          <div className="flex-1" />
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <DiagnosticExportButton />
            <PendingActionsBell />
            <WhatsAppBell />
            <NotificationBell />
            <div className="text-right hidden sm:block">
              <p className="text-sm font-medium leading-none truncate max-w-[120px]">
                {user?.full_name || 'Usuário'}
              </p>
              <div className="flex justify-end gap-1 mt-1">
                <Badge variant="outline" className="text-[10px] py-0 h-4 bg-primary/5 border-primary/20 text-primary">
                  {roleLabels[user?.role || ''] || user?.role || ''}
                </Badge>
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold shrink-0 hover:opacity-80 transition-opacity cursor-pointer"
                >
                  {initials}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium">{user?.full_name}</p>
                    <p className="text-xs text-muted-foreground">{user?.email}</p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="text-destructive focus:text-destructive cursor-pointer"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-4 lg:p-6">
          {children}
        </main>
      </div>
      <PWAInstallPrompt />
      <AIAgentWidget />
      {showPushBanner && (
        <div className="fixed bottom-20 left-4 right-4 z-50 bg-primary text-primary-foreground rounded-xl p-3 flex items-center justify-between shadow-lg sm:hidden">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <Bell className="h-4 w-4 flex-shrink-0" />
            <span className="truncate">Ativar notificações de OS</span>
          </div>
          <div className="flex gap-2 ml-2 flex-shrink-0">
            <Button
              size="sm"
              variant="secondary"
              className="h-7 text-xs"
              onClick={handleEnablePush}
            >
              Ativar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-primary-foreground/70"
              onClick={() => {
                setShowPushBanner(false);
                localStorage.setItem('push_banner_dismissed', '1');
              }}
            >
              ×
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

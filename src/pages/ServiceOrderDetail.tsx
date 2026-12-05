import { useParams } from 'react-router-dom';
import { useServiceOrder } from '@/hooks/use-service-orders';
import { ServiceOrderForm } from '@/components/ServiceOrderForm';
import { ServiceOrderTimeline } from '@/components/ServiceOrderTimeline';
import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useHistoricoDocumento } from '@/hooks/use-historico-documento';
import { useOptionalAuth } from '@/hooks/use-auth';
import { Badge } from '@/components/ui/badge';
import { History, Link2, Check, ListChecks, Route, ClipboardCheck, HandCoins } from 'lucide-react';
import { linkDaComissaoDaOs } from '@/lib/link-da-comissao';
import { useState } from 'react';
import { toast } from 'sonner';
import { EntityTasksPanel } from '@/components/agenda/EntityTasksPanel';
import { ServiceRoutePanel } from '@/components/service-orders/ServiceRoutePanel';
import { viaHeaderFromOrder } from '@/hooks/use-via-do-tecnico';
import { SurveyPanel } from '@/components/service-orders/SurveyPanel';
import { useRoteiroVisivel } from '@/hooks/use-roteiro-visivel';
// Agenda de Produção, Fase 3 (P7a): o cartão "Plano" acima das abas (admin/financeiro, fora de orçamento, agenda ligada).
import { PlanoDaOsNaOs } from '@/components/service-order/PlanoDaOs';

function TimelineTab({ id }: { id: string }) {
  // O contador é o total de EVENTOS do histórico (o mesmo que a aba mostra), pedido com limite 1: o banco conta e não
  // manda os retratos. Antes era o audit_log cru (select('*') sem limite): contava linhas, não eventos, e baixava tudo.
  // Só administrador e financeiro leem o histórico — o técnico nem pergunta ao banco e fica sem contador.
  const papel = useOptionalAuth()?.user?.role;
  const leHistorico = papel === 'admin' || papel === 'financial';
  const { data } = useHistoricoDocumento({ tipo: 'os', ref: id, modo: 'alteracoes', limite: 1, enabled: leHistorico });
  const count = leHistorico ? data?.total_de_eventos ?? 0 : 0;
  return (
    <TabsTrigger value="timeline" className="flex items-center gap-1.5">
      <History className="h-3.5 w-3.5" />
      Histórico
      {count > 0 && (
        <Badge variant="secondary" className="h-4 min-w-4 px-1 text-[10px] leading-none">
          {count}
        </Badge>
      )}
    </TabsTrigger>
  );
}

export default function ServiceOrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const isNew = !id || id === 'new';

  const { data: order, isLoading, error } = useServiceOrder(isNew ? undefined : id);
  const [copied, setCopied] = useState(false);
  // Roteiro e levantamento escondidos por padrão desde 05/10/2026 (ver use-roteiro-visivel.ts).
  const roteiroVisivel = useRoteiroVisivel();
  // Botão "Comissão" (04/12/2026, pedido do dono): só quem abre Contas a Pagar (admin e financeiro) o vê.
  const papel = useOptionalAuth()?.user?.role;
  const veComissao = papel === 'admin' || papel === 'financial';

  // Enquanto é orçamento (draft), ainda dá tempo de levantar antes de dar o preço.
  const isQuote = order?.status === 'draft';
  // O levantamento avalia UM serviço: o de maior valor da OS, que é o que
  // domina o risco da estimativa.
  const mainService = (order?.service_order_services || [])
    .filter((s: any) => s.service_id)
    .sort((a: any, b: any) => Number(b.line_total || 0) - Number(a.line_total || 0))[0];

  if (!isNew && !isLoading && !order && !error) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <p className="text-muted-foreground">{t.serviceOrders.notFound}</p>
        <Link to="/service-orders" className="text-accent hover:underline mt-2">{t.serviceOrders.backToList}</Link>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <p className="text-destructive">Erro ao carregar ordem de serviço</p>
        <Link to="/service-orders" className="text-accent hover:underline mt-2">{t.serviceOrders.backToList}</Link>
      </div>
    );
  }

  // For new OS, just show the form without tabs
  if (isNew) {
    return (
      <ServiceOrderForm
        orderId={undefined}
        orderData={undefined}
        isLoading={false}
      />
    );
  }

  const handleCopyLink = () => {
    if (!order?.share_token) return;
    const url = `${window.location.origin}/view/${order.share_token}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      toast.success('Link público copiado!');
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <>
    {/* Fora do formulário (que outras frentes também editam): o cartão decide sozinho se aparece. */}
    {id && order && order.status !== 'draft' && (
      <PlanoDaOsNaOs osId={id} status={order.status} className="mx-4 mt-4 lg:mx-6" />
    )}
    <Tabs defaultValue="details" className="flex flex-col gap-0">
      <div className="border-b bg-background px-4 lg:px-6 sticky top-0 z-10 flex items-center justify-between">
        <TabsList className="h-10 bg-transparent p-0 gap-4">
          <TabsTrigger
            value="details"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:shadow-none data-[state=active]:text-primary px-1 pb-2 h-10 bg-transparent"
          >
            Detalhes da OS
          </TabsTrigger>
          {id && (
            <TimelineTab id={id} />
          )}
          {/* Roteiro (execução técnica) e Tarefas (agenda administrativa) são coisas
              diferentes de propósito — os nomes precisam deixar isso claro na tela. */}
          {roteiroVisivel && (
            <TabsTrigger value="route" className="flex items-center gap-1.5">
              <Route className="h-3.5 w-3.5" /> Roteiro
            </TabsTrigger>
          )}
          {/* Levantamento só faz sentido enquanto é orçamento: depois de virar OS,
              o preço já foi dado e a pergunta certa chegou tarde. */}
          {roteiroVisivel && isQuote && (
            <TabsTrigger value="survey" className="flex items-center gap-1.5">
              <ClipboardCheck className="h-3.5 w-3.5" /> Levantamento
            </TabsTrigger>
          )}
          <TabsTrigger value="tasks" className="flex items-center gap-1.5">
            <ListChecks className="h-3.5 w-3.5" /> Tarefas
          </TabsTrigger>
        </TabsList>
        <div className="flex items-center gap-4">
        {/* A comissão mora em Contas a Pagar › Comissões; daqui abre a lista filtrada por esta OS e a folha no mês da
            saída, com o responsável dos serviços já escolhido quando é um só. Orçamento ainda não tem comissão. */}
        {veComissao && order && !isQuote && (
          <Link
            to={linkDaComissaoDaOs({
              numero: order.service_order_number,
              saidaEm: order.check_out_at,
              responsaveis: (order.service_order_services || []).map((s: { responsavel_payee_id?: string | null }) => s.responsavel_payee_id),
            })}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors pb-1"
            title="Comissão desta OS: a folha do técnico e os lançamentos"
            aria-label="Comissão"
          >
            {/* No celular só o ícone: a barra das abas não pode ganhar rolagem para o lado. */}
            <HandCoins className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Comissão</span>
          </Link>
        )}
        {order?.share_token && (
          <button
            onClick={handleCopyLink}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors pb-1"
            title="Copiar link público da OS"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Link2 className="h-3.5 w-3.5" />}
            {copied ? 'Copiado!' : 'Link público'}
          </button>
        )}
        </div>
      </div>

      <TabsContent value="details" className="mt-0">
        <ServiceOrderForm
          orderId={id}
          orderData={order}
          isLoading={isLoading}
        />
      </TabsContent>

      {roteiroVisivel && (
        <TabsContent value="route" className="mt-0 p-4 lg:p-6">
          <div className="max-w-3xl">
            <ServiceRoutePanel
              serviceOrderId={id}
              orderNumber={order?.service_order_number}
              viaHeader={viaHeaderFromOrder(order)}
            />
          </div>
        </TabsContent>
      )}

      {roteiroVisivel && isQuote && (
        <TabsContent value="survey" className="mt-0 p-4 lg:p-6">
          <div className="max-w-3xl">
            <SurveyPanel
              serviceOrderId={id}
              serviceId={mainService?.service_id}
              clientId={order?.client_id}
              vesselId={order?.vessel_id}
              valorEstimado={order?.grand_total}
            />
          </div>
        </TabsContent>
      )}

      <TabsContent value="tasks" className="mt-0 p-4 lg:p-6">
        <div className="max-w-2xl">
          <EntityTasksPanel entityType="service_order" entityId={id} title="Tarefas desta OS" />
        </div>
      </TabsContent>

      <TabsContent value="timeline" className="mt-0 p-4 lg:p-6">
        <div className="max-w-2xl">
          <h2 className="text-lg font-semibold mb-1">Histórico de alterações</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Quem mudou o quê, quando e por onde — da mais recente para a mais antiga — e as versões guardadas.
          </p>
          <ServiceOrderTimeline orderId={id} documento={order} />
        </div>
      </TabsContent>
    </Tabs>
    </>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { createShareClient } from '@/integrations/supabase/share-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Loader2, Ship, Caravan, User, FileText, Wrench, Package, Download, CheckCircle2, AlertTriangle, PenLine, CreditCard, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { generatePDFBlob, downloadPDF, DEFAULT_PDF_OPTIONS, validadeDoOrcamento, type PDFData, type PDFOptions } from '@/lib/pdf-generator';
import { carregarPDFData } from '@/hooks/use-pdf';
import { documentTypeFor, isQuoteStatus } from '@/lib/document-type';
import { SignaturePad } from '@/components/SignaturePad';
import { computeDocumentHash } from '@/lib/document-hash';
import { campoDaUnidade, grupoDoTipo, rotuloDaIdentificacao } from '@/lib/unidade';
import {
  OS_PUBLICA, CLIENTE_PUBLICO, VEICULO_PUBLICO, LINHA_SERVICO_PUBLICA, PECA_PUBLICA, PRODUTO_PUBLICO,
  ITEM_CANCELADO_PUBLICO,
} from '../../supabase/functions/_shared/pdf/colunas-publicas';
import { intercalarCancelados, ordenarLinhas } from '../../supabase/functions/_shared/linhas-da-os';
import { fraseDosCancelados } from '../../supabase/functions/_shared/pdf/documento';
import { dataBR } from '../../supabase/functions/_shared/pdf/datas';
import { toast } from 'sonner';

const fmtCurrency = (n: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n || 0);

const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('pt-BR') : '—';

const fmtDateTime = (d?: string | null) =>
  d ? new Date(d).toLocaleString('pt-BR') : '—';

const isOn = (v?: string) => (v ?? 'true').toLowerCase() !== 'false';

interface Signature {
  id: string;
  signature_image_url: string | null;
  accepted_name: string;
  signed_at: string;
  superseded_at: string | null;
  document_hash: string;
}

interface PublicData {
  order: any;
  client: any;
  vessel: any;
  parts: any[];
  services: any[];
  /** Itens cancelados a pedido do cliente (F3): riscados no lugar. Só as colunas do anônimo — nunca o motivo (IC-07). */
  cancelados: any[];
  company: Record<string, string>;
  signature: Signature | null;
  presetData: { label: string | null; installments: number | null } | null;
}

export default function PublicServiceOrderView() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicData | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  // Estado de assinatura
  const [acceptedName, setAcceptedName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [signaturePng, setSignaturePng] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [baixandoPdf, setBaixandoPdf] = useState(false);

  // Cliente que leva o token do link no cabeçalho, para a RLS poder compará-lo.
  const sb = useMemo(() => (token ? createShareClient(token) : supabase), [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);

    (async () => {
      try {
        // Só as colunas que o cliente pode ver (colunas-publicas.ts). O banco recusa ao
        // anônimo as internas — custo, comissão, notas internas —, e `*` derrubaria a página.
        const { data: order, error: orderErr } = await sb
          .from('service_orders')
          .select(OS_PUBLICA)
          .eq('share_token', token)
          .maybeSingle();

        if (orderErr) throw orderErr;
        if (!order) {
          if (!cancelled) {
            setError('Documento não encontrado ou link inválido.');
            setLoading(false);
          }
          return;
        }

        const [clientRes, vesselRes, partsRes, servicesRes, settingsRes, sigRes, presetRes, canceladosRes] = await Promise.all([
          sb.from('clients').select(CLIENTE_PUBLICO).eq('id', order.client_id).maybeSingle(),
          order.vessel_id
            ? sb.from('vessels').select(VEICULO_PUBLICO).eq('id', order.vessel_id).maybeSingle()
            : Promise.resolve({ data: null, error: null }),
          sb
            .from('service_order_parts')
            .select(`${PECA_PUBLICA}, products(${PRODUTO_PUBLICO})` as const)
            .eq('service_order_id', order.id),
          sb
            .from('service_order_services')
            .select(LINHA_SERVICO_PUBLICA)
            .eq('service_order_id', order.id),
          sb.from('app_settings').select('key, value'),
          sb
            .from('service_order_signatures')
            .select('id, signature_image_url, accepted_name, signed_at, superseded_at, document_hash')
            .eq('service_order_id', order.id)
            .is('superseded_at', null)
            .order('signed_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
          (order as any).payment_condition_preset_id
            ? sb
                .from('payment_condition_presets')
                .select('label, installments')
                .eq('id', (order as any).payment_condition_preset_id)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
          sb
            .from('service_order_itens_cancelados')
            .select(ITEM_CANCELADO_PUBLICO)
            .eq('service_order_id', order.id)
            .order('ordem_em', { ascending: true })
            .order('id', { ascending: true }),
        ]);

        // Itens ilegíveis NÃO viram "orçamento sem itens": o cliente via (e podia ASSINAR) um
        // documento vazio, e o hash da assinatura cobria a lista vazia (19/11/2026). Sem os
        // itens, a página não abre — e sem página não há botão de assinar.
        // O cancelado também é item: sem ele o cliente assinaria um documento sem a linha riscada.
        if (partsRes.error || servicesRes.error || canceladosRes.error) {
          throw new Error('Não consegui carregar os itens deste documento. Atualize a página para tentar de novo.');
        }

        const company: Record<string, string> = {};
        for (const row of (settingsRes.data || []) as Array<{ key: string; value: string }>) {
          if (row.key) company[row.key] = String(row.value || '');
        }

        if (!cancelled) {
          setLogoUrl(company.company_logo_url || null);
          setData({
            order,
            client: clientRes.data,
            vessel: vesselRes.data,
            parts: partsRes.data || [],
            services: servicesRes.data || [],
            cancelados: canceladosRes.data || [],
            company,
            signature: (sigRes.data as Signature) || null,
            presetData: presetRes?.data || null,
          });
          setLoading(false);
        }
      } catch (e: any) {
        if (!cancelled) {
          setError(e.message || 'Erro ao carregar documento.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token, reload]);

  // Imagem da assinatura: o bucket é privado desde 29/09/2026, e quem está sem login recebe um
  // link temporário pela função assinatura-do-link (confere o token; o PDF assinado não sai por
  // lá). undefined = carregando; null = sem imagem.
  const assinaturaGravada = data?.signature?.signature_image_url ?? null;
  const [imagemDaAssinatura, setImagemDaAssinatura] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!token || !assinaturaGravada) { setImagemDaAssinatura(null); return; }
    let cancelado = false;
    setImagemDaAssinatura(undefined);
    supabase.functions.invoke('assinatura-do-link', { body: { share_token: token } })
      .then(({ data: r }) => { if (!cancelado) setImagemDaAssinatura((r as { imagem_url?: string | null } | null)?.imagem_url ?? null); })
      .catch(() => { if (!cancelado) setImagemDaAssinatura(null); });
    return () => { cancelado = true; };
  }, [token, assinaturaGravada]);

  // Texto consolidado dos termos (mesma lógica do PDF)
  const termsText = useMemo(() => {
    if (!data) return '';
    const c = data.company;
    return [
      c.terms_general,
      c.terms_warranty,
      c.terms_cancellation,
      c.terms_delivery,
      c.terms_responsibilities,
    ].filter(Boolean).join('\n\n');
  }, [data]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted/30">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted/30 p-6">
        <Card className="max-w-md w-full">
          <CardHeader>
            <CardTitle>Documento indisponível</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {error || 'Não foi possível carregar este documento.'}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { order, client, vessel, parts, services, company, signature, cancelados } = data;
  // Item cancelado (F3): riscado no lugar em que estava, fora do total, com a frase embaixo (IC-01). Sem cancelado,
  // a lista é a de sempre (na ordem em que chegou).
  const servicosCancelados = cancelados.filter((c: any) => c.tipo === 'servico');
  const pecasCanceladas = cancelados.filter((c: any) => c.tipo === 'peca');
  const linhasDeServico = servicosCancelados.length
    ? intercalarCancelados(ordenarLinhas(services), servicosCancelados)
    : services.map((linha: any) => ({ cancelado: false as const, linha }));
  const linhasDePeca = pecasCanceladas.length
    ? intercalarCancelados(ordenarLinhas(parts), pecasCanceladas)
    : parts.map((linha: any) => ({ cancelado: false as const, linha }));
  const fraseDe = (lista: any[], comValor: boolean) =>
    fraseDosCancelados(lista.map((c) => ({ line_total: Number(c.total) || 0, cancelado_em: c.cancelado_em })), comValor, false);
  // IC-04: a assinatura caiu por um cancelamento feito depois dela — diz qual, em vez do aviso genérico.
  const assinadoEm = Date.parse(order.signed_at || '') || 0;
  const canceladosDepoisDaAssinatura = cancelados.filter((c: any) => (Date.parse(c.cancelado_em) || 0) > assinadoEm);
  const avisoDoCancelamento = canceladosDepoisDaAssinatura.length
    ? (() => {
        const nomes = canceladosDepoisDaAssinatura.map((c: any) => c.nome);
        const dias = [...new Set(canceladosDepoisDaAssinatura.map((c: any) => dataBR(c.cancelado_em).slice(0, 5)))];
        const quando = dias.length === 1 ? ` em ${dias[0]}` : '';
        const lista = nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
        return nomes.length === 1
          ? `O item ${lista} foi cancelado a seu pedido${quando}. Confira o documento atualizado e assine de novo.`
          : `Os itens ${lista} foram cancelados a seu pedido${quando}. Confira o documento atualizado e assine de novo.`;
      })()
    : '';
  // O cartão da unidade: título pelo tipo ("Motorhome", "Lancha"), decisão 9 de 21/10/2026.
  // O link público lê `asset_type` (VEICULO_PUBLICO); sem tipo cadastrado, o termo geral
  // "Embarcação ou veículo". Modelo e placa/inscrição têm linha própria no cartão.
  const campoUnidade = campoDaUnidade(vessel, { comIdentificacao: false, comModelo: false });

  // Toggles de exibição (settings)
  const show = {
    servicePrices: isOn(company.public_view_show_service_prices),
    partsPrices: isOn(company.public_view_show_parts_prices),
    travelCost: isOn(company.public_view_show_travel_cost),
    discount: isOn(company.public_view_show_discount),
    tax: isOn(company.public_view_show_tax),
    cardFee: isOn(company.public_view_show_card_fee),
    terms: isOn(company.public_view_show_terms),
    bankDetails: isOn(company.public_view_show_bank_details),
    paymentInstructions: isOn(company.public_view_show_payment_instructions),
    extraNotes: isOn(company.public_view_show_extra_notes),
    validity: isOn(company.public_view_show_validity),
    allowSignature: isOn(company.public_view_allow_signature),
  };

  const isSigned = !!order.signed_at && !order.requires_resignature;
  const needsResignature = !!order.requires_resignature;

  /**
   * O documento que o cliente baixa sai da MESMA montagem do ERP.
   *
   * Antes esta função montava o PDFData à mão — a terceira cópia, depois de
   * `usePDFData` e `fetchPDFData` já terem sido unificadas. Divergia em doze
   * campos, e o pior deles era `documentType` fixo em 'service_order': 31
   * orçamentos com link público eram baixados pelo cliente intitulados "Ordem
   * de Serviço", sem a validade, e com a nota técnica interna liberada para
   * sair (NOVO-lev-14).
   *
   * `carregarPDFData` recebe o cliente do token: a RLS compara o `x-share-token`
   * e devolve só esta ordem. O que o token não alcança — levantamento,
   * recebíveis, pagamentos, despesas — volta vazio, como já vinha.
   */
  const montarPdf = async (): Promise<PDFData> => {
    const d = await carregarPDFData(order.id, sb, { publico: true });
    // Rascunho é ORÇAMENTO. É esta linha que devolve o cabeçalho certo, a
    // validade, e que suprime a nota técnica interna no documento do cliente.
    return { ...d, documentType: documentTypeFor(order.status) };
  };

  /**
   * O PDF obedece o que o dono configurou para a via pública.
   *
   * Antes ia sempre com `DEFAULT_PDF_OPTIONS` — tudo ligado. Desligar "mostrar
   * dados bancários" no portal escondia da TELA, e o cliente baixava o PDF com
   * eles assim mesmo.
   */
  const opcoesDoPdf = (): PDFOptions => ({
    ...DEFAULT_PDF_OPTIONS,
    showServicePrices: show.servicePrices,
    showPartsPrices: show.partsPrices,
    showTravelCost: show.travelCost,
    showDiscount: show.discount,
    showTax: show.tax,
    showCardFee: show.cardFee,
    showTerms: show.terms,
    showBankDetails: show.bankDetails,
    showPaymentInstructions: show.paymentInstructions,
    showSignature: show.allowSignature,
    // A validade do PRÓPRIO orçamento: a data fixa, se houver (a mesma que esta tela mostra
    // em "Validade" e que a R19 usa), senão os dias. Sem ela o cliente baixava "Válido por 15
    // dias" (o literal do gerador) de um orçamento de 3. `company` aqui é o que o anônimo
    // enxerga de app_settings, e quote_validity_days não está na whitelist: sem a do
    // orçamento, 15.
    validity: validadeDoOrcamento(order.quote_validity_days, company, order.quote_validity_date),
  });

  /**
   * O botão diz "Baixar PDF" e agora BAIXA (NOVO-lev-15).
   *
   * Chamava `printPDF`, que abre a janela de impressão do navegador. Este link
   * chega ao cliente por WhatsApp e é aberto no celular: pedir "baixar" e
   * receber a caixa de impressão do iOS é onde a pessoa desiste.
   */
  const handleDownloadPDF = async () => {
    setBaixandoPdf(true);
    try {
      await downloadPDF(await montarPdf(), opcoesDoPdf(), { shareToken: token });
    } catch (e: any) {
      console.error('[portal] falha ao baixar o PDF:', e);
      toast.error(e?.message || 'Não deu para gerar o PDF. Tente de novo.');
    } finally {
      setBaixandoPdf(false);
    }
  };

  const handleSubmitSignature = async () => {
    if (!acceptedName.trim() || acceptedName.trim().length < 3) {
      toast.error('Informe seu nome completo.');
      return;
    }
    if (!acceptedTerms) {
      toast.error('Você precisa marcar o aceite dos termos.');
      return;
    }
    if (!signaturePng) {
      toast.error('Desenhe sua assinatura no campo indicado.');
      return;
    }

    setSubmitting(true);
    try {
      const hash = await computeDocumentHash(
        order,
        services.map((s: any) => ({
          name: s.name_snapshot,
          qty: s.quantity,
          unit_price: s.unit_price_snapshot,
          line_total: s.line_total,
        })),
        parts.map((p: any) => ({
          name: p.products?.name || '',
          qty: p.quantity,
          unit_price: p.unit_sale_snapshot,
          line_total: p.line_total_sale,
        })),
        termsText,
        // O que ficou riscado também é o que o cliente assina (só entra no hash quando há).
        cancelados.length
          ? cancelados.map((c: any) => ({
              name: `${c.tipo === 'peca' ? 'Peça' : 'Serviço'}: ${c.nome}`,
              qty: c.quantidade,
              unit_price: c.preco_unitario,
              line_total: c.total,
            }))
          : undefined,
      );

      // Gera o PDF imutável da OS no exato estado em que está sendo assinado
      let signedPdfBase64: string | undefined;
      try {
        const pdfBlob = await generatePDFBlob(await montarPdf(), opcoesDoPdf(), { shareToken: token });
        signedPdfBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(pdfBlob);
        });
      } catch (pdfErr) {
        console.warn('[signature] falha ao gerar PDF arquivado:', pdfErr);
      }

      const { data: result, error: fnErr } = await supabase.functions.invoke('submit-signature', {
        body: {
          share_token: token,
          accepted_name: acceptedName.trim(),
          signature_png_base64: signaturePng,
          document_hash: hash,
          accepted_terms_snapshot: termsText || null,
          signed_pdf_base64: signedPdfBase64,
        },
      });

      if (fnErr) throw fnErr;
      if ((result as any)?.error) throw new Error((result as any).error);

      toast.success('Assinatura registrada com sucesso!');
      setAcceptedName('');
      setAcceptedTerms(false);
      setSignaturePng(null);
      setReload((r) => r + 1);
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao enviar assinatura.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-muted/30 py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Banner de status */}
        {needsResignature && (
          <div className="rounded-lg border border-warning bg-warning/10 p-4 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold text-foreground">Documento atualizado pela equipe</p>
              <p className="text-muted-foreground">
                {avisoDoCancelamento || 'Esta Ordem de Serviço foi alterada após sua última assinatura. É necessário revisá-la e assinar novamente.'}
              </p>
            </div>
          </div>
        )}

        {isSigned && (
          <div className="rounded-lg border border-success bg-success/10 p-4 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold text-foreground">Documento assinado</p>
              <p className="text-muted-foreground">
                Assinado por <strong className="text-foreground">{order.signed_by_name}</strong> em {fmtDateTime(order.signed_at)}.
              </p>
            </div>
          </div>
        )}

        {/* Company Header */}
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt="Logo"
                    className="h-12 sm:h-14 w-auto max-w-[200px] object-contain mb-3"
                  />
                )}
                <h1 className="text-2xl font-bold">{company.company_name || 'MarineFlow'}</h1>
                {company.cnpj && (
                  <p className="text-sm text-muted-foreground">CNPJ: {company.cnpj}</p>
                )}
                {(company.phone || company.email) && (
                  <p className="text-sm text-muted-foreground">
                    {[company.phone, company.email].filter(Boolean).join(' • ')}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-start sm:items-end gap-2">
                <Badge variant="secondary" className="text-base px-3 py-1">
                  {order.service_order_number}
                </Badge>
                <p className="text-xs text-muted-foreground">
                  Emissão: {fmtDate(order.created_at)}
                </p>
                {show.validity && order.quote_validity_date && (
                  <p className="text-xs text-muted-foreground">
                    Validade: {fmtDate(order.quote_validity_date)}
                  </p>
                )}
                <Button onClick={handleDownloadPDF} size="sm" className="gap-2" disabled={baixandoPdf}>
                  {baixandoPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Baixar PDF
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Order Info */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileText className="h-5 w-5" />
              {isQuoteStatus(order.status) ? 'Orçamento' : 'Ordem de Serviço'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-muted-foreground">Status</p>
                <p className="font-medium capitalize">{order.status?.replace(/_/g, ' ')}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Prioridade</p>
                <p className="font-medium capitalize">{order.priority}</p>
              </div>
              {/* Orçamento não mostra data agendada ao cliente: a mesma regra do PDF (documento.ts, agendado só na OS). */}
              {order.scheduled_start_at && !isQuoteStatus(order.status) && (
                <div>
                  <p className="text-muted-foreground">Agendamento</p>
                  <p className="font-medium">{fmtDate(order.scheduled_start_at)}</p>
                </div>
              )}
              {order.service_type && (
                <div>
                  <p className="text-muted-foreground">Tipo de Serviço</p>
                  <p className="font-medium">{order.service_type}</p>
                </div>
              )}
            </div>

            {order.problem_description && (
              <div>
                <p className="text-muted-foreground text-sm mb-1">Descrição do Problema</p>
                <p className="text-sm whitespace-pre-wrap">{order.problem_description}</p>
              </div>
            )}

            {order.customer_visible_report && (
              <div>
                <p className="text-muted-foreground text-sm mb-1">Relatório</p>
                <p className="text-sm whitespace-pre-wrap">{order.customer_visible_report}</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Client & Vessel */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {client && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <User className="h-5 w-5" />
                  Cliente
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm space-y-1">
                <p className="font-medium">{client.name}</p>
                {client.cpf_cnpj && <p className="text-muted-foreground">{client.cpf_cnpj}</p>}
                {client.phone && <p className="text-muted-foreground">{client.phone}</p>}
                {client.email && <p className="text-muted-foreground">{client.email}</p>}
              </CardContent>
            </Card>
          )}
          {vessel && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  {grupoDoTipo(vessel.asset_type) === 'veiculo'
                    ? <Caravan className="h-5 w-5" />
                    : <Ship className="h-5 w-5" />}
                  {campoUnidade.rotulo}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm space-y-1">
                {campoUnidade.valor && <p className="font-medium">{campoUnidade.valor}</p>}
                {(vessel.manufacturer || vessel.model) && (
                  <p className="text-muted-foreground">
                    {[vessel.manufacturer, vessel.model].filter(Boolean).join(' ')}
                    {vessel.year ? ` (${vessel.year})` : ''}
                  </p>
                )}
                {vessel.hull_id_or_registration && (
                  <p className="text-muted-foreground">
                    {rotuloDaIdentificacao(vessel.asset_type)}: {vessel.hull_id_or_registration}
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Services */}
        {services.length + servicosCancelados.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Wrench className="h-5 w-5" />
                Serviços
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {linhasDeServico.map(({ cancelado, linha: s }: { cancelado: boolean; linha: any }) => cancelado ? (
                  <div key={`cancelado-${s.id}`} className="flex justify-between gap-4 text-sm py-2 border-b last:border-0 text-muted-foreground">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium">
                        <span className="line-through">{s.nome}</span>
                        <Badge variant="outline" className="ml-2 text-[10px] uppercase">Cancelado</Badge>
                      </p>
                      {show.servicePrices && (
                        <p className="text-xs line-through">{s.quantidade} × {fmtCurrency(s.preco_unitario)}</p>
                      )}
                    </div>
                    {show.servicePrices && (
                      <p className="font-medium tabular-nums line-through">{fmtCurrency(s.total)}</p>
                    )}
                  </div>
                ) : (
                  <div key={s.id} className="flex justify-between gap-4 text-sm py-2 border-b last:border-0">
                    <div className="flex-1">
                      <p className="font-medium">{s.name_snapshot}</p>
                      {s.description_snapshot && (
                        <p className="text-xs text-muted-foreground">{s.description_snapshot}</p>
                      )}
                      {show.servicePrices && (
                        <p className="text-xs text-muted-foreground">
                          {s.quantity} × {fmtCurrency(s.unit_price_snapshot)}
                        </p>
                      )}
                    </div>
                    {show.servicePrices && (
                      <p className="font-medium tabular-nums">{fmtCurrency(s.line_total)}</p>
                    )}
                  </div>
                ))}
              </div>
              {servicosCancelados.length > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">{fraseDe(servicosCancelados, show.servicePrices)}</p>
              )}
            </CardContent>
          </Card>
        )}

        {/* Parts */}
        {parts.length + pecasCanceladas.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Package className="h-5 w-5" />
                Peças
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {linhasDePeca.map(({ cancelado, linha: p }: { cancelado: boolean; linha: any }) => cancelado ? (
                  <div key={`cancelado-${p.id}`} className="flex justify-between gap-4 text-sm py-2 border-b last:border-0 text-muted-foreground">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium">
                        <span className="line-through">{p.nome}</span>
                        <Badge variant="outline" className="ml-2 text-[10px] uppercase">Cancelado</Badge>
                      </p>
                      {p.sku && <p className="text-xs line-through">SKU: {p.sku}</p>}
                      {show.partsPrices && (
                        <p className="text-xs line-through">{p.quantidade} × {fmtCurrency(p.preco_unitario)}</p>
                      )}
                    </div>
                    {show.partsPrices && (
                      <p className="font-medium tabular-nums line-through">{fmtCurrency(p.total)}</p>
                    )}
                  </div>
                ) : (
                  <div key={p.id} className="flex justify-between gap-4 text-sm py-2 border-b last:border-0">
                    <div className="flex-1">
                      <p className="font-medium">{p.products?.name || '—'}</p>
                      {p.products?.sku && (
                        <p className="text-xs text-muted-foreground">SKU: {p.products.sku}</p>
                      )}
                      {show.partsPrices && (
                        <p className="text-xs text-muted-foreground">
                          {p.quantity} × {fmtCurrency(p.unit_sale_snapshot)}
                        </p>
                      )}
                    </div>
                    {show.partsPrices && (
                      <p className="font-medium tabular-nums">{fmtCurrency(p.line_total_sale)}</p>
                    )}
                  </div>
                ))}
              </div>
              {pecasCanceladas.length > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">{fraseDe(pecasCanceladas, show.partsPrices)}</p>
              )}
            </CardContent>
          </Card>
        )}

        {/* A galeria de fotos lia service_orders.photos, coluna que nada escreve (as fotos
            reais vivem em service_order_photos, sem leitura anônima). Nunca aparecia; saiu
            em 19/09/2026 junto com o pedido de apagar a coluna (fila do dono). */}

        {/* Totals */}
        <Card>
          <CardContent className="pt-6 space-y-2 text-sm">
            {show.servicePrices && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Mão de obra</span>
                <span className="tabular-nums">{fmtCurrency(order.labor_cost_total)}</span>
              </div>
            )}
            {show.partsPrices && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Peças</span>
                <span className="tabular-nums">{fmtCurrency(order.parts_cost_total)}</span>
              </div>
            )}
            {show.travelCost && (order as any).is_travel_billable !== false && order.travel_cost_total > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Deslocamento</span>
                <span className="tabular-nums">{fmtCurrency(order.travel_cost_total)}</span>
              </div>
            )}
            {show.cardFee && (order as any).card_fee_passthrough_enabled && (order as any).card_fee_amount > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  Taxa de cartão{(order as any).card_installments ? ` (${(order as any).card_installments}x)` : ''}
                </span>
                <span className="tabular-nums">{fmtCurrency((order as any).card_fee_amount)}</span>
              </div>
            )}
            {order.operational_cost_total > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Custos operacionais</span>
                <span className="tabular-nums">{fmtCurrency(order.operational_cost_total)}</span>
              </div>
            )}
            {show.discount && order.discount_amount > 0 && (
              <div className="flex justify-between text-destructive">
                <span>Desconto</span>
                <span className="tabular-nums">- {fmtCurrency(order.discount_amount)}</span>
              </div>
            )}
            {show.tax && order.tax_amount > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Impostos</span>
                <span className="tabular-nums">{fmtCurrency(order.tax_amount)}</span>
              </div>
            )}
            <Separator className="my-2" />
            <div className="flex justify-between text-lg font-bold">
              <span>Total</span>
              <span className="tabular-nums">{fmtCurrency(order.grand_total)}</span>
            </div>
            {order.payment_conditions && (
              <p className="text-xs text-muted-foreground pt-2">
                Condições: {order.payment_conditions}
              </p>
            )}
          </CardContent>
        </Card>

        {/* Dados bancários */}
        {show.bankDetails && (company.bank_name || company.pix_key) && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Dados Bancários</CardTitle>
            </CardHeader>
            <CardContent className="text-sm space-y-1">
              {company.bank_name && <p><span className="text-muted-foreground">Banco:</span> {company.bank_name}</p>}
              {company.bank_agency && <p><span className="text-muted-foreground">Agência:</span> {company.bank_agency}</p>}
              {company.bank_account && <p><span className="text-muted-foreground">Conta:</span> {company.bank_account}</p>}
              {company.pix_key && <p><span className="text-muted-foreground">Chave PIX:</span> {company.pix_key}</p>}
            </CardContent>
          </Card>
        )}

        {/* Instruções de pagamento */}
        {show.paymentInstructions && company.payment_instructions && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Instruções de Pagamento</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                {company.payment_instructions}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Botão de pagamento online */}
        {company.payment_link_url && (
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="pt-6 pb-6 flex flex-col items-center gap-3 text-center">
              <CreditCard className="h-8 w-8 text-primary" />
              <div>
                <p className="font-semibold text-base">Pague online com segurança</p>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Clique no botão abaixo para realizar o pagamento desta OS.
                </p>
              </div>
              <a
                href={company.payment_link_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground shadow-md hover:opacity-90 transition-opacity"
              >
                Pagar agora <ExternalLink className="h-4 w-4" />
              </a>
            </CardContent>
          </Card>
        )}

        {/* Notas extras */}
        {show.extraNotes && order.extra_notes && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Observações</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                {order.extra_notes}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Termos e condições */}
        {show.terms && termsText && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Termos e Condições</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto rounded border bg-muted/40 p-3">
                {termsText}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Bloco de assinatura */}
        {show.allowSignature && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <PenLine className="h-5 w-5" />
                Assinatura Digital
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isSigned && signature ? (
                <div className="space-y-3">
                  <div className="rounded-lg border bg-background p-4">
                    {imagemDaAssinatura ? (
                      <img
                        src={imagemDaAssinatura}
                        alt="Assinatura do cliente"
                        className="mx-auto max-h-32"
                      />
                    ) : imagemDaAssinatura === undefined && signature.signature_image_url ? (
                      <p className="text-center text-sm text-muted-foreground">Carregando a assinatura…</p>
                    ) : (
                      <p className="text-center text-sm text-muted-foreground">
                        Assinatura registrada (imagem não disponível)
                      </p>
                    )}
                  </div>
                  <div className="text-sm text-center text-muted-foreground">
                    <p>Assinado por <strong className="text-foreground">{signature.accepted_name}</strong></p>
                    <p>{fmtDateTime(signature.signed_at)}</p>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Para aprovar este documento, preencha seu nome, marque o aceite dos termos e desenhe sua assinatura abaixo.
                  </p>

                  <div className="space-y-2">
                    <Label htmlFor="accepted-name">Nome completo</Label>
                    <Input
                      id="accepted-name"
                      value={acceptedName}
                      onChange={(e) => setAcceptedName(e.target.value)}
                      placeholder="Como assina nos documentos"
                      disabled={submitting}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>Assinatura</Label>
                    <SignaturePad onChange={setSignaturePng} disabled={submitting} />
                  </div>

                  <div className="flex items-start gap-2 rounded border bg-muted/40 p-3">
                    <Checkbox
                      id="accept-terms"
                      checked={acceptedTerms}
                      onCheckedChange={(v) => setAcceptedTerms(!!v)}
                      disabled={submitting}
                      className="mt-0.5"
                    />
                    <Label htmlFor="accept-terms" className="text-sm leading-snug cursor-pointer">
                      Li e aceito os termos, condições, valores e descrição apresentados nesta Ordem de Serviço.
                    </Label>
                  </div>

                  <Button
                    onClick={handleSubmitSignature}
                    disabled={submitting}
                    className="w-full gap-2"
                    size="lg"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <PenLine className="h-4 w-4" />
                    )}
                    {submitting ? 'Enviando...' : 'Aprovar e Assinar'}
                  </Button>

                  <p className="text-[11px] text-center text-muted-foreground">
                    Ao assinar, registramos seu nome, data, hora e endereço de IP para validade jurídica.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        )}

        <p className="text-center text-xs text-muted-foreground py-4">
          Documento gerado por {company.company_name || 'MarineFlow'}
        </p>
      </div>
    </div>
  );
}

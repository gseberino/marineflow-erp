// Conferência da comissão por serviço (04/12/2026): a folha impressa que fica com o Gustavo, o lançamento por serviço e
// o resumo que vai ao comissionado SÓ quando ele pede (nada aqui manda mensagem: o resumo é copiado ou baixado à mão).
// O banco faz as contas (folha_comissao, registrar_comissao_servico, resumo_comissao_comissionado — migration
// 20270305100000); aqui só a chamada, o PDF pelo /api/pdf e a impressão do navegador como reserva.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { downloadBlob } from '@/lib/download';
import { credencialDaSessao, renderizarNoServidor } from '@/lib/pdf-server';
import { carregarFontesDaMarca } from '@/lib/marca-fontes-sob-demanda';
import {
  montarFolhaConferenciaHtml, montarResumoComissaoHtml, nomeDoArquivoDaFolha,
  type EmpresaDaFolha, type FolhaComissao, type OsIncluida, type OsParaIncluir, type ResumoComissao,
} from '@/lib/conferencia-comissao';

// As três funções nasceram depois dos tipos gerados: a chamada passa sem o tipo do PostgREST e o retorno é conferido aqui.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (nome: string, args: Record<string, unknown>) => (supabase.rpc as any)(nome, args) as Promise<{ data: unknown; error: { message: string } | null }>;

export const chaveDaFolha = (favorecidoId: string | null, de: string, ate: string) => ['folha-comissao', favorecidoId, de, ate] as const;

export async function lerFolha(favorecidoId: string, de: string, ate: string): Promise<FolhaComissao> {
  const { data, error } = await rpc('folha_comissao', { p_favorecido_id: favorecidoId, p_de: de, p_ate: ate });
  if (error) throw new Error(error.message);
  return data as FolhaComissao;
}

/** As OS que a busca oferece para incluir à mão (até 15; número, cliente ou barco). Migration 20270305120000. */
export async function buscarOsParaFolha(termo: string): Promise<OsParaIncluir[]> {
  const { data, error } = await rpc('buscar_os_para_folha', { p_termo: termo.trim() || null });
  if (error) throw new Error(error.message);
  return (data ?? []) as OsParaIncluir[];
}

/** As OS escolhidas, com todos os serviços, no formato da folha. */
export async function lerIncluidas(favorecidoId: string, osIds: string[]): Promise<OsIncluida[]> {
  if (!osIds.length) return [];
  const { data, error } = await rpc('folha_comissao_incluidas', { p_favorecido_id: favorecidoId, p_os_ids: osIds });
  if (error) throw new Error(error.message);
  return (data ?? []) as OsIncluida[];
}

export function useBuscaDeOsParaFolha(termo: string, ativa: boolean) {
  return useQuery({
    queryKey: ['folha-comissao', 'buscar-os', termo.trim()],
    queryFn: () => buscarOsParaFolha(termo),
    enabled: ativa,
    staleTime: 30_000,
  });
}

/** O que vai além do mês: OS escolhidas à mão e linhas em branco no fim. */
export interface ExtrasDaFolha {
  osIds: string[];
  linhasEmBranco: number;
}

export async function lerResumo(favorecidoId: string, de: string, ate: string): Promise<ResumoComissao> {
  const { data, error } = await rpc('resumo_comissao_comissionado', { p_favorecido_id: favorecidoId, p_de: de, p_ate: ate });
  if (error) throw new Error(error.message);
  return data as ResumoComissao;
}

async function lerEmpresa(): Promise<EmpresaDaFolha> {
  const { data } = await supabase.from('app_settings').select('key, value').in('key', ['company_name', 'company_logo_url']);
  const v = Object.fromEntries(((data ?? []) as Array<{ key: string; value: unknown }>).map((r) => [r.key, String(r.value ?? '')]));
  return { nome: v.company_name || 'HBR', logoUrl: v.company_logo_url || null };
}

/** Abre o HTML numa janela e chama a impressão (reserva quando o servidor de PDF não responde). */
function imprimir(html: string): boolean {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  win.focus();
  win.setTimeout(() => win.print(), 400);
  return true;
}

async function baixarOuImprimir(html: string, arquivo: string, oQue: string) {
  const pdf = await renderizarNoServidor(html, arquivo, await credencialDaSessao());
  if (pdf) {
    downloadBlob(pdf, arquivo);
    toast.success(`${oQue} baixada: ${arquivo}`);
  } else if (!imprimir(html)) {
    toast.error('O navegador bloqueou a janela de impressão. Libere pop-ups para este site e tente de novo.');
  }
}

export function useFolhaComissao(favorecidoId: string | null, de: string, ate: string, ativa: boolean) {
  return useQuery({
    queryKey: chaveDaFolha(favorecidoId, de, ate),
    queryFn: () => lerFolha(favorecidoId!, de, ate),
    enabled: ativa && !!favorecidoId,
    staleTime: 15_000,
  });
}

export function useDocumentosDaConferencia() {
  const [gerando, setGerando] = useState<'folha' | 'resumo' | null>(null);

  async function folhaEmPdf(favorecidoId: string, de: string, ate: string, extras?: ExtrasDaFolha) {
    setGerando('folha');
    try {
      await carregarFontesDaMarca().catch(() => {});
      const [folha, empresa, incluidas] = await Promise.all([
        lerFolha(favorecidoId, de, ate), lerEmpresa(), lerIncluidas(favorecidoId, extras?.osIds ?? []),
      ]);
      const html = montarFolhaConferenciaHtml({ folha, empresa, geradoEm: new Date(), incluidas, linhasEmBranco: extras?.linhasEmBranco ?? 0 });
      await baixarOuImprimir(html, nomeDoArquivoDaFolha('folha-comissao', folha.favorecido.nome, de, ate), 'Folha');
    } catch (e) {
      toast.error((e as Error).message || 'Não deu para gerar a folha.');
    } finally {
      setGerando(null);
    }
  }

  async function resumoEmPdf(resumo: ResumoComissao) {
    setGerando('resumo');
    try {
      await carregarFontesDaMarca().catch(() => {});
      const html = montarResumoComissaoHtml({ resumo, empresa: await lerEmpresa(), geradoEm: new Date() });
      await baixarOuImprimir(html, nomeDoArquivoDaFolha('resumo-servicos', resumo.favorecido.nome, resumo.de, resumo.ate), 'Resumo');
    } catch (e) {
      toast.error((e as Error).message || 'Não deu para gerar o resumo.');
    } finally {
      setGerando(null);
    }
  }

  return { gerando, folhaEmPdf, resumoEmPdf };
}

export interface PedidoDeLancamento {
  linhaId: string;
  favorecidoId: string;
  valor?: number | null;
  percentual?: number | null;
  descricao?: string | null;
}

/** Lança (ou corrige) a comissão de um serviço. O banco recusa acima do teto e diz o porquê. */
export function useLancarComissaoDoServico() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PedidoDeLancamento) => {
      const { data, error } = await rpc('registrar_comissao_servico', {
        p_linha_id: p.linhaId, p_favorecido_id: p.favorecidoId,
        p_valor: p.valor ?? null, p_percentual: p.percentual ?? null, p_descricao: p.descricao ?? null,
      });
      if (error) throw new Error(error.message);
      return data as { message: string; valor: number };
    },
    onSuccess: () => invalidarDepoisDeGravar(qc),
  });
}

/** Apaga a comissão (fica cancelada; o serviço volta a sair em branco na folha). */
export function useApagarComissaoDoServico() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (comissaoId: string) => {
      const { data, error } = await rpc('apagar_servico_prestador', { p_servico_id: comissaoId });
      if (error) throw new Error(error.message);
      return data as { message: string };
    },
    onSuccess: () => invalidarDepoisDeGravar(qc),
  });
}

/** O que muda com uma comissão gravada: a folha, o painel de comissões, a conta corrente (Diárias) e o favorecido
 *  (o 1º lançamento grava conta_corrente_desde). */
function invalidarDepoisDeGravar(qc: ReturnType<typeof useQueryClient>) {
  for (const chave of ['folha-comissao', 'commissions', 'diarias', 'payees']) qc.invalidateQueries({ queryKey: [chave] });
}

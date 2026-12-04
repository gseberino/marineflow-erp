import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardList, Copy, Download, MessageCircle, Plus, Printer, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useConfirmacao } from '@/components/Confirmacao';
import { usePayees } from '@/hooks/use-payees';
import {
  lerResumo, useApagarComissaoDoServico, useBuscaDeOsParaFolha, useDocumentosDaConferencia, useFolhaComissao, useLancarComissaoDoServico,
} from '@/hooks/use-conferencia-comissao';
import {
  codigoDaLinha, MAX_LINHAS_EM_BRANCO, numeroDoCampo, percentual, reais,
  type LinhaDaFolha, type OsDaFolha, type OsParaIncluir, type ResumoComissao,
} from '@/lib/conferencia-comissao';
import { intervaloDoMes, nomeDoMes, somarMes } from '@/lib/diarias';
import { normalizePhoneE164 } from '@/lib/masks';
import { hojeLocal } from '@/lib/dia';

/* Conferência da comissão por serviço (04/12/2026). A folha impressa fica com o Gustavo; o lançamento é por serviço
   (teto de 30% do valor do serviço, somando quem fez); o resumo vai ao comissionado só quando ele pede — aqui ele é
   copiado, baixado ou aberto no WhatsApp pelo próprio dono. Nada é mandado sozinho. */

const TIPOS_COM_COMISSAO = new Set(['prestador', 'comissionado', 'diarista']);

const SITUACAO: Record<string, string> = { paga: 'paga', na_conta: 'a pagar', aguardando_cliente: 'aguarda o cliente pagar' };

function mesesParaEscolher(hoje: string): string[] {
  const atual = hoje.slice(0, 7);
  return Array.from({ length: 12 }, (_, i) => somarMes(atual, -i));
}

export function ConferenciaDeComissao() {
  const { data: favorecidos } = usePayees(true);
  const comissionados = useMemo(() => (favorecidos ?? []).filter((f) => TIPOS_COM_COMISSAO.has(f.kind)), [favorecidos]);
  const meses = useMemo(() => mesesParaEscolher(hojeLocal()), []);
  // Vindo do botão Comissão da OS (?mes=AAAA-MM&quem=<favorecido>): a folha já abre no mês da saída e no responsável.
  const [params] = useSearchParams();
  const [escolhaId, setFavorecidoId] = useState<string | null>(() => params.get('quem'));
  const [mes, setMes] = useState(() => { const m = params.get('mes'); return m && meses.includes(m) ? m : meses[0]; });
  // Quem chega pelo endereço e não está entre os comissionados (tipo de cadastro sem comissão) não fica escolhido.
  const favorecidoId = comissionados.some((f) => f.id === escolhaId) ? escolhaId : null;
  const { de, ate } = intervaloDoMes(mes);
  const [lancando, setLancando] = useState(false);
  const [resumo, setResumo] = useState<ResumoComissao | null>(null);
  const { gerando, folhaEmPdf, resumoEmPdf } = useDocumentosDaConferencia();
  const escolhido = comissionados.find((f) => f.id === favorecidoId) ?? null;
  // Mais na folha (04/12/2026, aprovado pelo dono): OS escolhidas à mão (outro mês, em andamento, serviço de outro
  // técnico) e linhas totalmente em branco no fim — para anotar o que nem está no sistema. Fora dos totais do papel.
  const [incluidas, setIncluidas] = useState<OsParaIncluir[]>([]);
  const [linhasEmBranco, setLinhasEmBranco] = useState(0);

  async function abrirResumo() {
    if (!favorecidoId) return;
    try {
      setResumo(await lerResumo(favorecidoId, de, ate));
    } catch (e) {
      toast.error((e as Error).message || 'Não deu para montar o resumo.');
    }
  }

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold"><ClipboardList className="h-4 w-4" aria-hidden /> Folha de comissão do técnico</h2>
        <p className="text-sm text-muted-foreground">
          Cada serviço das OS concluídas no mês: o que já foi lançado sai preenchido; o resto sai em branco para anotar.
          Comissão: o combinado ou no máximo 30% do valor do serviço.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="conf-comissionado">Comissionado</Label>
          <Select value={favorecidoId ?? ''} onValueChange={setFavorecidoId}>
            <SelectTrigger id="conf-comissionado" className="h-10"><SelectValue placeholder="Escolha quem" /></SelectTrigger>
            <SelectContent>
              {comissionados.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="conf-mes">Mês da conclusão</Label>
          <Select value={mes} onValueChange={setMes}>
            <SelectTrigger id="conf-mes" className="h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              {meses.map((m) => <SelectItem key={m} value={m}>{nomeDoMes(m)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <MaisNaFolha incluidas={incluidas} setIncluidas={setIncluidas} linhasEmBranco={linhasEmBranco} setLinhasEmBranco={setLinhasEmBranco} />
      <div className="flex flex-wrap gap-2">
        <Button className="gap-1.5" disabled={!favorecidoId || gerando !== null} onClick={() => favorecidoId && folhaEmPdf(favorecidoId, de, ate, { osIds: incluidas.map((o) => o.os_id), linhasEmBranco })}>
          <Printer className="h-4 w-4" aria-hidden /> {gerando === 'folha' ? 'Gerando…' : 'Imprimir folha'}
        </Button>
        <Button variant="outline" disabled={!favorecidoId} onClick={() => setLancando(true)}>Lançar comissões</Button>
        <Button variant="outline" disabled={!favorecidoId} onClick={abrirResumo}>Resumo para o comissionado</Button>
      </div>

      {escolhido && (
        <LancarDialog aberto={lancando} aoFechar={() => setLancando(false)} favorecidoId={escolhido.id} nome={escolhido.name}
          de={de} ate={ate} mes={nomeDoMes(mes)} />
      )}
      {resumo && (
        <ResumoDialog resumo={resumo} telefone={escolhido?.phone ?? null} aoFechar={() => setResumo(null)}
          baixar={() => resumoEmPdf(resumo)} gerando={gerando === 'resumo'} />
      )}
    </section>
  );
}

const STATUS_DA_OS: Record<string, string> = {
  in_progress: 'em andamento', scheduled: 'agendada', approved: 'aprovada', waiting_parts: 'aguardando peças',
  completed: 'concluída', invoiced: 'faturada',
};

/** "concluída em 10/11/2026" ou a situação de quem ainda não saiu ("em andamento"). */
export function quandoDaOs(o: Pick<OsParaIncluir, 'status' | 'concluida_em'>): string {
  if (o.concluida_em) return `concluída em ${o.concluida_em.slice(0, 10).split('-').reverse().join('/')}`;
  return STATUS_DA_OS[o.status] ?? o.status;
}

const MAX_INCLUIDAS = 30;

/** OS escolhidas à mão e linhas em branco no fim da folha. Fechado até pedir: a busca só vai ao banco aberta. */
export function MaisNaFolha({ incluidas, setIncluidas, linhasEmBranco, setLinhasEmBranco }: {
  incluidas: OsParaIncluir[]; setIncluidas: (v: OsParaIncluir[]) => void;
  linhasEmBranco: number; setLinhasEmBranco: (n: number) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState('');
  const { data: achadas, isLoading, error } = useBuscaDeOsParaFolha(termo, aberto);
  const escolhidas = new Set(incluidas.map((o) => o.os_id));
  const resumo = [
    incluidas.length ? `${incluidas.length} OS incluída${incluidas.length > 1 ? 's' : ''}` : '',
    linhasEmBranco ? `${linhasEmBranco} linha${linhasEmBranco > 1 ? 's' : ''} em branco` : '',
  ].filter(Boolean).join(' · ');

  if (!aberto) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2" onClick={() => setAberto(true)}>
          <Plus className="h-4 w-4" aria-hidden /> Incluir OS ou linhas em branco na folha
        </Button>
        {resumo && <span className="text-muted-foreground">{resumo}</span>}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-md border border-dashed p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          OS de outro mês, em andamento ou com serviço de outro técnico: saem no fim do papel, com todos os serviços e a
          sugestão de 30%, fora dos totais.
        </p>
        <Button variant="ghost" size="sm" className="h-8 shrink-0 px-2" onClick={() => setAberto(false)}>Fechar</Button>
      </div>

      {incluidas.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="OS incluídas">
          {incluidas.map((o) => (
            <li key={o.os_id} className="flex max-w-full items-center gap-1 rounded-full border bg-muted/40 py-0.5 pl-2.5 pr-1 text-xs">
              <span className="truncate"><b>{o.numero}</b>{o.cliente ? ` · ${o.cliente}` : ''}</span>
              <button type="button" className="rounded-full p-0.5 hover:bg-muted" aria-label={`Tirar ${o.numero}`}
                onClick={() => setIncluidas(incluidas.filter((x) => x.os_id !== o.os_id))}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="conf-buscar-os">Incluir OS na folha</Label>
        <Input id="conf-buscar-os" className="h-10" placeholder="Número, cliente ou barco — vazio mostra as últimas"
          value={termo} onChange={(e) => setTermo(e.target.value)} />
        {error ? <p className="text-sm text-destructive">{(error as Error).message || 'Não deu para buscar as OS.'}</p>
          : isLoading ? <p className="text-sm text-muted-foreground">Buscando…</p>
          : !achadas?.length ? <p className="text-sm text-muted-foreground">Nenhuma OS com esse termo (orçamento e OS cancelada não entram).</p>
          : (
            <ul className="divide-y rounded-md border" aria-label="OS para incluir">
              {achadas.map((o) => {
                const ja = escolhidas.has(o.os_id);
                return (
                  <li key={o.os_id}>
                    <button type="button" disabled={ja || incluidas.length >= MAX_INCLUIDAS}
                      className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50 disabled:opacity-60"
                      onClick={() => setIncluidas([...incluidas, o])}>
                      <span className="min-w-0">
                        <b>{o.numero}</b>{[o.cliente, o.barco].filter(Boolean).length ? ` · ${[o.cliente, o.barco].filter(Boolean).join(' – ')}` : ''}
                        <span className="block text-xs text-muted-foreground">{quandoDaOs(o)}</span>
                      </span>
                      <span className="shrink-0 text-xs font-medium">{ja ? 'incluída' : 'incluir'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="conf-linhas-branco">Linhas em branco no fim</Label>
        <Input id="conf-linhas-branco" className="h-10 w-28" type="number" inputMode="numeric" min={0} max={MAX_LINHAS_EM_BRANCO}
          value={linhasEmBranco}
          onChange={(e) => {
            const n = Math.floor(Number(e.target.value));
            setLinhasEmBranco(Number.isFinite(n) ? Math.max(0, Math.min(MAX_LINHAS_EM_BRANCO, n)) : 0);
          }} />
        <p className="text-xs text-muted-foreground">Para serviço que nem está no sistema: OS, serviço e valor anotados à mão.</p>
      </div>
    </div>
  );
}

export function LancarDialog({ aberto, aoFechar, favorecidoId, nome, de, ate, mes }: {
  aberto: boolean; aoFechar: () => void; favorecidoId: string; nome: string; de: string; ate: string; mes: string;
}) {
  const { data: folha, isLoading, error } = useFolhaComissao(favorecidoId, de, ate, aberto);
  const { pedir, dialogo } = useConfirmacao();
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Lançar comissões · {nome}</DialogTitle>
          <DialogDescription>
            OS concluídas em {mes.toLowerCase()}, na mesma ordem da folha. O código (OS · nº) é o do papel.
          </DialogDescription>
        </DialogHeader>
        {isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
        {folha && folha.os.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma OS concluída no mês com serviço dele ou sem responsável.</p>}
        <div className="space-y-4">
          {folha?.os.map((o) => (
            <OsParaLancar key={o.os_id} os={o} favorecidoId={favorecidoId} tetoPct={folha.teto_pct} pedir={pedir} />
          ))}
        </div>
        {dialogo}
      </DialogContent>
    </Dialog>
  );
}

function OsParaLancar({ os, favorecidoId, tetoPct, pedir }: {
  os: OsDaFolha; favorecidoId: string; tetoPct: number; pedir: ReturnType<typeof useConfirmacao>['pedir'];
}) {
  return (
    <div className="space-y-2">
      <div>
        <p className="font-semibold">{[os.numero, [os.cliente, os.barco].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')}</p>
        <p className="text-xs text-muted-foreground">
          {os.cliente_pagou_em ? 'O cliente já pagou: a comissão entra na conta agora.' : 'O cliente ainda não pagou: a comissão fica aguardando.'}
        </p>
      </div>
      {/* a chave muda quando a comissão gravada muda: o campo volta ao que está no banco (depois de apagar, vazio) */}
      {os.linhas.map((l) => <LinhaParaLancar key={`${l.linha_id}:${l.dele?.id ?? '-'}:${l.dele?.valor ?? ''}:${l.dele?.percentual ?? ''}`} os={os} linha={l} favorecidoId={favorecidoId} tetoPct={tetoPct} pedir={pedir} />)}
      {os.os_inteira.map((c) => (
        <p key={c.id} className="rounded-md bg-muted px-3 py-2 text-sm">
          OS inteira · {c.rotulo} · <strong>{reais(c.valor)}</strong> · {SITUACAO[c.situacao]}
        </p>
      ))}
    </div>
  );
}

function LinhaParaLancar({ os, linha: l, favorecidoId, tetoPct, pedir }: {
  os: OsDaFolha; linha: LinhaDaFolha; favorecidoId: string; tetoPct: number; pedir: ReturnType<typeof useConfirmacao>['pedir'];
}) {
  const lancar = useLancarComissaoDoServico();
  const apagar = useApagarComissaoDoServico();
  const sobra = Math.max(l.teto - l.outros, 0);
  const [modo, setModo] = useState<'valor' | 'percentual'>(l.dele?.modo ?? 'percentual');
  const [texto, setTexto] = useState(
    l.dele ? String(l.dele.modo === 'percentual' ? l.dele.percentual ?? '' : l.dele.valor).replace('.', ',') : '',
  );
  const numero = numeroDoCampo(texto);
  const paga = l.dele?.situacao === 'paga';
  const valido = texto.trim() !== '' && Number.isFinite(numero) && numero > 0;
  const id = `lancar-${l.linha_id}`;

  function enviar() {
    if (!valido) return;
    lancar.mutate(
      { linhaId: l.linha_id, favorecidoId, valor: modo === 'valor' ? numero : null, percentual: modo === 'percentual' ? numero : null },
      {
        onSuccess: (r) => toast.success(r.message.split('\n')[0], { description: r.message.split('\n').slice(1).join(' ') }),
        onError: (e) => toast.error((e as Error).message),
      },
    );
  }

  return (
    <div className="rounded-md border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm"><strong>{codigoDaLinha(os.numero, l.n)}</strong> · {l.servico}</p>
        <p className="text-xs text-muted-foreground">
          Serviço {reais(l.base)} · teto {percentual(tetoPct)} = {reais(l.teto)}{l.outros > 0 ? ` · outros já têm ${reais(l.outros)}` : ''}
        </p>
      </div>
      {l.responsavel && <p className="text-xs text-muted-foreground">Quem executou: {l.responsavel}</p>}
      {l.dele && (
        <p className="mt-1 text-sm">
          Lançado: <strong>{reais(l.dele.valor)}</strong>
          {l.dele.modo === 'percentual' && l.dele.percentual != null ? ` (${percentual(l.dele.percentual)})` : ' (combinado)'} · {SITUACAO[l.dele.situacao]}
        </p>
      )}
      {paga ? (
        <p className="mt-2 text-xs text-muted-foreground">Comissão já paga: não muda por aqui.</p>
      ) : (
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={id} className="text-xs">{modo === 'percentual' ? 'Percentual do serviço' : 'Valor combinado (R$)'}</Label>
          <Input id={id} inputMode="decimal" className="h-9 w-32" value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder={modo === 'percentual' ? String(Math.min(tetoPct, l.base > 0 ? (sobra / l.base) * 100 : 0).toFixed(0)) : sobra.toFixed(2).replace('.', ',')} />
        </div>
        <ToggleGroup type="single" value={modo} onValueChange={(v) => v && setModo(v as 'valor' | 'percentual')} className="h-9">
          <ToggleGroupItem value="percentual" aria-label="Em percentual">%</ToggleGroupItem>
          <ToggleGroupItem value="valor" aria-label="Em reais">R$</ToggleGroupItem>
        </ToggleGroup>
        <Button size="sm" className="h-9" disabled={!valido || lancar.isPending} onClick={enviar}>{l.dele ? 'Corrigir' : 'Lançar'}</Button>
        {l.dele && (
          <Button size="sm" variant="ghost" className="h-9 gap-1 text-destructive" disabled={apagar.isPending}
            onClick={() => pedir({
              titulo: `Apagar a comissão de ${codigoDaLinha(os.numero, l.n)}?`,
              descricao: `Sai ${reais(l.dele!.valor)} da conta dele. O serviço volta a sair em branco na folha.`,
              confirmar: 'Apagar',
              acao: () => apagar.mutate(l.dele!.id, {
                onSuccess: (r) => toast.success(r.message),
                onError: (e) => toast.error((e as Error).message),
              }),
            })}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Apagar
          </Button>
        )}
      </div>
      )}
    </div>
  );
}

function ResumoDialog({ resumo, telefone, aoFechar, baixar, gerando }: {
  resumo: ResumoComissao; telefone: string | null; aoFechar: () => void; baixar: () => void; gerando: boolean;
}) {
  const fone = normalizePhoneE164(telefone);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(resumo.texto);
      toast.success('Texto copiado.');
    } catch {
      toast.error('Não deu para copiar. Selecione o texto e copie à mão.');
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Resumo para {resumo.favorecido.nome.split(' ')[0]}</DialogTitle>
          <DialogDescription>
            Só OS, serviço, data e o valor dele. Nada é enviado sozinho: copie, baixe ou abra a conversa você mesmo.
          </DialogDescription>
        </DialogHeader>
        <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{resumo.texto}</pre>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="gap-1.5" onClick={copiar}><Copy className="h-4 w-4" aria-hidden /> Copiar texto</Button>
          <Button variant="outline" className="gap-1.5" disabled={gerando} onClick={baixar}>
            <Download className="h-4 w-4" aria-hidden /> {gerando ? 'Gerando…' : 'Baixar PDF'}
          </Button>
          {fone.length >= 12 && (
            <Button asChild variant="outline" className="gap-1.5">
              <a href={`https://wa.me/${fone}?text=${encodeURIComponent(resumo.texto)}`} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-4 w-4" aria-hidden /> Abrir no WhatsApp
              </a>
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

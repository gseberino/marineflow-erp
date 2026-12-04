/**
 * O fluxo dos botões do item cancelado na tela da OS (F4, 04/12/2026; PLANO §5.1).
 *
 * O clique SIMULA (a porta do banco responde o que aconteceria, sem gravar):
 *  - sem perda real e sem pergunta → grava logo, com o mesmo hash que a simulação devolveu, e mostra
 *    "Serviço cancelado: saiu do total." com [Desfazer] (que reativa);
 *  - com perda real ou pergunta → abre UM diálogo neutro (não o vermelho do Confirmacao): o total de/para, as parcelas,
 *    as perguntas em rádio (cada opção com o valor que a porta calculou) e os avisos. Respondeu tudo → simula de novo com
 *    as respostas (o valor e o hash mudam com elas) → "Cancelar o item" grava conferindo esse hash (G15).
 *  - recusa (piso do já pago, nota, FAT-N, boleto, OS concluída, comissão lançada…) → aviso com a frase do banco; nada
 *    foi gravado.
 * O "Excluir de vez" pede confirmação (perde o rastro do papel); "Dizer o motivo" abre um campo.
 */
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Info, MessageSquareText, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AcoesDaLinha, type AcaoDaLinha } from '@/components/AcoesDaLinha';
import { useOptionalAuth } from '@/hooks/use-auth';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useConfirmacao } from '@/components/Confirmacao';
import { useI18n } from '@/i18n';
import {
  useApagarCancelado, useCancelarItem, useInterruptorDoItemCancelado, useMotivoDoItem, useReativarItem,
} from '@/hooks/use-item-cancelado';
import {
  fraseDaRecusa, juntarPerguntas, motivoValido, MOTIVO_MAX, pedeDialogo, podeCancelarItem, podeDizerOMotivo,
  podeReativarOuExcluir, respondeuTudo, respostasDasPerguntas, textoDoFeito,
  type PerguntaDaPorta, type RespostaDaPorta, type RespostasDaPorta,
} from '@/lib/item-cancelado';

type Acao = 'cancelar' | 'reativar';

type EstadoDoDialogo = {
  acao: Acao;
  itens: string[];
  rotulo: string;
  resposta: RespostaDaPorta;
  perguntas: PerguntaDaPorta[];
  respostas: RespostasDaPorta;
  /** As respostas com que `resposta` foi simulada: o botão só grava quando é a simulação das respostas da tela. */
  simuladoCom: string;
  conferindo: boolean;
  erro: string | null;
};

const chaveDasRespostas = (r: RespostasDaPorta) => JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]]));

export function useFluxoDoItemCancelado(osId: string | undefined) {
  const cancelar = useCancelarItem(osId);
  const reativar = useReativarItem(osId);
  const motivo = useMotivoDoItem(osId);
  const apagar = useApagarCancelado(osId);
  const { pedir, dialogo: confirmacao } = useConfirmacao();
  const [estado, setEstado] = useState<EstadoDoDialogo | null>(null);
  const [motivoDe, setMotivoDe] = useState<{ id: string; nome: string; motivo: string } | null>(null);
  const [rodando, setRodando] = useState(false);

  const porta = (acao: Acao) => (acao === 'cancelar' ? cancelar : reativar);

  /** Gravou? Fecha o diálogo e avisa (o cancelar ganha o Desfazer). */
  const terminou = (acao: Acao, r: RespostaDaPorta, itens: string[], rotulo: string): boolean => {
    if (!r?.gravado) return false;
    setEstado(null);
    if (acao === 'cancelar') {
      toast.success(textoDoFeito('cancelar', r.itens ?? []), {
        action: { label: 'Desfazer', onClick: () => { void iniciar('reativar', itens, rotulo); } },
      });
    } else {
      toast.success(textoDoFeito('reativar', r.itens ?? []));
    }
    return true;
  };

  const abrirDialogo = (acao: Acao, itens: string[], rotulo: string, r: RespostaDaPorta) => {
    setEstado({
      acao, itens, rotulo, resposta: r, perguntas: r.precisa_responder ?? [], respostas: {},
      simuladoCom: chaveDasRespostas({}), conferindo: false, erro: null,
    });
  };

  async function iniciar(acao: Acao, itens: string[], rotulo: string) {
    if (rodando) return;
    setRodando(true);
    try {
      const sim = await porta(acao).mutateAsync({ itens, simular: true });
      if (pedeDialogo(sim)) {
        abrirDialogo(acao, itens, rotulo, sim);
        return;
      }
      const feito = await porta(acao).mutateAsync({ itens, simular: false, conferir: sim.hash });
      if (!terminou(acao, feito, itens, rotulo)) abrirDialogo(acao, itens, rotulo, feito);
    } catch (e) {
      toast.error(fraseDaRecusa(e));
    } finally {
      setRodando(false);
    }
  }

  /** Simula de novo com as respostas da tela (o valor de cada opção e o hash mudam com elas). */
  async function resimular(base: EstadoDoDialogo, respostas: RespostasDaPorta) {
    const enviadas = respostasDasPerguntas(base.perguntas, respostas);
    setEstado((s) => (s ? { ...s, respostas, conferindo: true, erro: null } : s));
    try {
      const r = await porta(base.acao).mutateAsync({ itens: base.itens, simular: true, respostas: enviadas });
      setEstado((s) => (s ? {
        ...s, resposta: r, perguntas: juntarPerguntas(s.perguntas, r.precisa_responder ?? []),
        simuladoCom: chaveDasRespostas(enviadas), conferindo: false,
      } : s));
    } catch (e) {
      setEstado((s) => (s ? { ...s, conferindo: false, erro: fraseDaRecusa(e) } : s));
    }
  }

  function responder(chave: string, valor: string | boolean) {
    if (!estado) return;
    const respostas = { ...estado.respostas, [chave]: valor };
    if (respondeuTudo(estado.perguntas, respostas)) void resimular(estado, respostas);
    else setEstado({ ...estado, respostas, erro: null });
  }

  async function confirmar() {
    if (!estado) return;
    const { acao, itens, rotulo } = estado;
    const enviadas = respostasDasPerguntas(estado.perguntas, estado.respostas);
    setEstado({ ...estado, conferindo: true, erro: null });
    try {
      const r = await porta(acao).mutateAsync({ itens, simular: false, respostas: enviadas, conferir: estado.resposta.hash });
      if (terminou(acao, r, itens, rotulo)) return;
      // Não gravou: surgiu pergunta nova (o documento mudou no meio). Mostra o que a porta disse agora.
      setEstado((s) => (s ? {
        ...s, resposta: r, perguntas: juntarPerguntas(s.perguntas, r.precisa_responder ?? []),
        simuladoCom: chaveDasRespostas(enviadas), conferindo: false,
      } : s));
    } catch (e) {
      const erro = fraseDaRecusa(e);
      // O documento pode ter mudado (G15): relê a simulação para o botão gravar o que está na tela agora.
      try {
        const r = await porta(acao).mutateAsync({ itens, simular: true, respostas: enviadas });
        setEstado((s) => (s ? {
          ...s, resposta: r, perguntas: juntarPerguntas(s.perguntas, r.precisa_responder ?? []),
          simuladoCom: chaveDasRespostas(enviadas), conferindo: false, erro,
        } : s));
      } catch {
        setEstado((s) => (s ? { ...s, conferindo: false, erro } : s));
      }
    }
  }

  function excluirDeVez(item: { id: string; nome: string }) {
    pedir({
      titulo: `Excluir de vez ${item.nome}?`,
      descricao: 'O riscado sai do documento e o cliente deixa de ver que recusou este item. O documento ganha uma revisão nova. Não dá para desfazer.',
      confirmar: 'Excluir de vez',
      acao: () => apagar.mutate({ item: item.id, simular: false }, {
        onSuccess: (r) => { if (r?.gravado) toast.success('Item excluído de vez.'); },
        onError: (e) => toast.error(fraseDaRecusa(e)),
      }),
    });
  }

  function salvarMotivo() {
    if (!motivoDe || !motivoValido(motivoDe.motivo)) return;
    motivo.mutate({ item: motivoDe.id, motivo: motivoDe.motivo.trim() }, {
      onSuccess: () => { setMotivoDe(null); toast.success('Motivo guardado.'); },
      onError: (e) => toast.error(fraseDaRecusa(e)),
    });
  }

  const elementos: ReactNode = (
    <>
      {confirmacao}
      <DialogoDaPorta
        estado={estado}
        onResponder={responder}
        onConfirmar={() => void confirmar()}
        onFechar={() => setEstado(null)}
      />
      <Dialog open={!!motivoDe} onOpenChange={(aberto) => { if (!aberto) setMotivoDe(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Motivo do cancelamento</DialogTitle>
            <DialogDescription>{motivoDe?.nome}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="motivo-do-cancelado">Por que o cliente recusou</Label>
            <Textarea
              id="motivo-do-cancelado"
              value={motivoDe?.motivo ?? ''}
              maxLength={MOTIVO_MAX}
              onChange={(e) => setMotivoDe((m) => (m ? { ...m, motivo: e.target.value } : m))}
            />
            <p className="text-xs text-muted-foreground">Fica só aqui na tela: não vai ao papel nem ao cliente.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMotivoDe(null)}>Voltar</Button>
            <Button onClick={salvarMotivo} disabled={!motivoDe || !motivoValido(motivoDe.motivo) || motivo.isPending}>
              Guardar o motivo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  return {
    cancelarItens: (itens: string[], rotulo: string) => void iniciar('cancelar', itens, rotulo),
    reativarItens: (itens: string[], rotulo: string) => void iniciar('reativar', itens, rotulo),
    dizerMotivo: (item: { id: string; nome: string; motivo?: string | null }) =>
      setMotivoDe({ id: item.id, nome: item.nome, motivo: item.motivo && item.motivo !== 'A pedido do cliente' ? item.motivo : '' }),
    excluirDeVez,
    ocupado: rodando || cancelar.isPending || reativar.isPending || apagar.isPending,
    elementos,
  };
}

/**
 * O que a seção (serviços ou peças) pode mostrar nesta OS: o "Cancelar" (só com o interruptor ligado, F6), o "Reativar"
 * e o "Excluir de vez" (valem desligado: desligar não prende item) e o "Dizer o motivo". Técnico não vê nenhum.
 */
export function useItemCanceladoNaSecao(c: {
  isNew: boolean;
  orderId?: string;
  status?: string | null;
  isLocked?: boolean;
  mergedIntoId?: string | null;
}) {
  const cargo = useOptionalAuth()?.user?.role;
  const ligado = useInterruptorDoItemCancelado();
  const fluxo = useFluxoDoItemCancelado(c.isNew ? undefined : c.orderId);
  const ctx = { isNew: c.isNew || !c.orderId, isLocked: c.isLocked, status: c.status, mergedIntoId: c.mergedIntoId, cargo };
  return {
    fluxo,
    podeCancelar: podeCancelarItem({ ...ctx, ligado }),
    podeReativar: podeReativarOuExcluir(ctx),
    podeMotivo: podeDizerOMotivo(ctx),
  };
}

/** Os botões da linha cancelada: "Reativar" à vista; "Dizer o motivo" e "Excluir de vez" (vermelho) no menu. */
export function AcoesDoCancelado({
  item, rotulo, fluxo, podeReativar, podeMotivo,
}: {
  item: { id: string; nome: string; motivo?: string | null };
  rotulo: string;
  fluxo: ReturnType<typeof useFluxoDoItemCancelado>;
  podeReativar: boolean;
  podeMotivo: boolean;
}) {
  const menu: AcaoDaLinha[] = [];
  if (podeMotivo) menu.push({ texto: 'Dizer o motivo', icone: MessageSquareText, onClick: () => fluxo.dizerMotivo(item) });
  if (podeReativar) menu.push({ texto: 'Excluir de vez', icone: Trash2, perigo: true, onClick: () => fluxo.excluirDeVez(item) });
  const rapidas: AcaoDaLinha[] = podeReativar
    ? [{ texto: 'Reativar', icone: RotateCcw, titulo: 'O item volta ao documento e ao total', onClick: () => fluxo.reativarItens([item.id], rotulo) }]
    : [];
  return <AcoesDaLinha rotulo={item.nome} rapidas={rapidas} menu={menu} ocupada={fluxo.ocupado} />;
}

function DialogoDaPorta({
  estado, onResponder, onConfirmar, onFechar,
}: {
  estado: EstadoDoDialogo | null;
  onResponder: (chave: string, valor: string | boolean) => void;
  onConfirmar: () => void;
  onFechar: () => void;
}) {
  const { formatCurrency } = useI18n();
  const r = estado?.resposta;
  const cancelar = estado?.acao === 'cancelar';
  const respondido = estado ? respondeuTudo(estado.perguntas, estado.respostas) : false;
  const atual = estado ? estado.simuladoCom === chaveDasRespostas(respostasDasPerguntas(estado.perguntas, estado.respostas)) : false;
  const podeGravar = !!estado && respondido && atual && !estado.conferindo && !(r?.precisa_responder?.length);
  const moeda = (v: number | null | undefined) => formatCurrency(Number(v) || 0);

  return (
    <Dialog open={!!estado} onOpenChange={(aberto) => { if (!aberto) onFechar(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        {estado && r && (
          <>
            <DialogHeader>
              <DialogTitle>{cancelar ? `Cancelar ${estado.rotulo}?` : `Reativar ${estado.rotulo}?`}</DialogTitle>
              <DialogDescription>
                {cancelar
                  ? 'O item fica riscado no documento, a pedido do cliente, e sai do total.'
                  : 'O item volta ao documento e ao total.'}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-sm">
              <div className="rounded-md border p-3 space-y-1" data-testid="de-para-do-total">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Total</span>
                  <span className="tabular-nums">{moeda(r.total_antes)} → <strong>{moeda(r.total_depois)}</strong></span>
                </div>
                {Number(r.ja_pago) > 0 && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Já pago</span>
                    <span className="tabular-nums">{moeda(r.ja_pago)}</span>
                  </div>
                )}
                {r.desconto && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Desconto</span>
                    <span className="tabular-nums">{moeda(r.desconto.de)} → {moeda(r.desconto.para)}</span>
                  </div>
                )}
                {r.imposto && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Imposto</span>
                    <span className="tabular-nums">{moeda(r.imposto.de)} → {moeda(r.imposto.para)}</span>
                  </div>
                )}
                {r.comissao && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Comissão</span>
                    <span className="tabular-nums">{moeda(r.comissao.de)} → {moeda(r.comissao.para)}</span>
                  </div>
                )}
              </div>

              {(r.recebiveis?.length ?? 0) > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">Parcelas</div>
                  <ul className="space-y-1">
                    {r.recebiveis.map((c) => (
                      <li key={c.id} className="flex justify-between gap-2">
                        <span className="min-w-0 truncate">{c.descricao || 'Conta a receber'}</span>
                        <span className="shrink-0 tabular-nums">
                          {moeda(c.de)} → {c.status === 'cancelled' ? 'cancelada (o já pago cobre)' : moeda(c.para)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {estado.perguntas.map((p) => {
                const marcada = Object.prototype.hasOwnProperty.call(estado.respostas, p.chave)
                  ? String(p.opcoes.findIndex((o) => o.valor === estado.respostas[p.chave]))
                  : ''; // controlado desde o início: '' = nenhuma marcada
                return (
                  <fieldset key={p.chave} className="space-y-2" data-pergunta={p.chave}>
                    <legend className="text-sm font-medium">{p.pergunta}</legend>
                    <RadioGroup
                      value={marcada}
                      onValueChange={(v) => onResponder(p.chave, p.opcoes[Number(v)].valor)}
                      disabled={estado.conferindo}
                    >
                      {p.opcoes.map((o, i) => (
                        <div key={i} className="flex items-start gap-2">
                          <RadioGroupItem id={`porta-${p.chave}-${i}`} value={String(i)} className="mt-0.5" />
                          <Label htmlFor={`porta-${p.chave}-${i}`} className="font-normal leading-snug">{o.texto}</Label>
                        </div>
                      ))}
                    </RadioGroup>
                  </fieldset>
                );
              })}

              {(r.avisos?.length ?? 0) > 0 && (
                <ul className="space-y-1.5" aria-label="Avisos">
                  {r.avisos.map((a, i) => (
                    <li key={i} className={`flex gap-2 ${a.perda_real ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}`}>
                      {a.perda_real
                        ? <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        : <Info className="h-4 w-4 shrink-0 mt-0.5" />}
                      <span>{a.texto.charAt(0).toUpperCase() + a.texto.slice(1)}</span>
                    </li>
                  ))}
                </ul>
              )}

              {r.pede_nova_assinatura && (
                <p className="text-amber-800 dark:text-amber-300">O cliente vai precisar assinar o documento de novo.</p>
              )}

              {estado.erro && (
                <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">{estado.erro}</p>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={onFechar}>Voltar</Button>
              <Button onClick={onConfirmar} disabled={!podeGravar}>
                {cancelar
                  ? (r.itens?.length ?? estado.itens.length) > 1 ? 'Cancelar os itens' : 'Cancelar o item'
                  : (r.itens?.length ?? estado.itens.length) > 1 ? 'Reativar os itens' : 'Reativar o item'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

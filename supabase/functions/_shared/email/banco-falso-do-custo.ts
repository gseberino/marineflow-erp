// Banco falso (supabase-js de mentira) para os testes da proposta de custo do anexo do fornecedor (item 8, 17/12/2026).
// Fora de *_test.ts para ser importado sem rodar testes (como impressao/banco-falso-de-teste.ts).

export type Filtro = [string, string, unknown];
export interface Chamada {
  tabela: string;
  op: "select" | "insert" | "update" | "delete" | "rpc";
  colunas: string;
  filtros: Filtro[];
  valor?: unknown;
}
export type Resposta = { data?: unknown; error?: { message: string; code?: string } | null };
export type Responder = (c: Chamada) => Resposta | undefined;

/** O valor do filtro `nome` na coluna `col` (o primeiro), ou undefined. */
export function filtro(c: Chamada, nome: string, col: string): unknown {
  return c.filtros.find(([n, k]) => n === nome && k === col)?.[2];
}

/** supabase-js de mentira: encadeia, guarda a chamada e responde pelo `responder` quando é aguardado. */
export function bancoFalso(responder: Responder) {
  const chamadas: Chamada[] = [];
  const responda = (c: Chamada) => {
    chamadas.push(c);
    const r = responder(c) ?? {};
    return { data: r.data ?? null, error: r.error ?? null };
  };
  const from = (tabela: string) => {
    const c: Chamada = { tabela, op: "select", colunas: "", filtros: [] };
    let feita: { data: unknown; error: unknown } | null = null;
    const fim = () => (feita ??= responda(c));
    const b: Record<string, unknown> = {};
    const f = (nome: string) => (col: string, v: unknown) => {
      c.filtros.push([nome, col, v]);
      return b;
    };
    Object.assign(b, {
      select: (cols?: string) => {
        if (c.op === "select") c.colunas = cols ?? "*";
        return b;
      },
      insert: (v: unknown) => ((c.op = "insert"), (c.valor = v), b),
      update: (v: unknown) => ((c.op = "update"), (c.valor = v), b),
      delete: () => ((c.op = "delete"), b),
      eq: f("eq"), neq: f("neq"), in: f("in"), gte: f("gte"), lte: f("lte"), ilike: f("ilike"), is: f("is"),
      not: (col: string, op: string, v: unknown) => ((c.filtros.push([`not.${op}`, col, v])), b),
      order: () => b,
      limit: () => b,
      single: () => Promise.resolve(fim()),
      maybeSingle: () => Promise.resolve(fim()),
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(fim()).then(ok, erro),
    });
    return b;
  };
  const rpc = (nome: string, args: unknown) => Promise.resolve(responda({ tabela: `rpc:${nome}`, op: "rpc", colunas: "", filtros: [], valor: args }));
  return { admin: { from, rpc }, chamadas };
}

// ─── A NF-e fictícia dos testes ───────────────────────────────────────────────────────────────────────────────────

import { dvChaveAcesso } from "./nfe-identify.ts";

const BASE43 = "4226125005704900015955001000009871000000001".padEnd(43, "0").slice(0, 43);
export const CHAVE_FICTICIA = BASE43 + String(dvChaveAcesso(BASE43));

/** NF-e fictícia: dois itens, frete, IPI, observação citando a OS 152. */
export const XML_FICTICIO = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe versao="4.00" Id="NFe${CHAVE_FICTICIA}">
  <ide><nNF>987</nNF><dhEmi>2026-12-15T10:00:00-03:00</dhEmi><tpNF>1</tpNF></ide>
  <emit><CNPJ>11222333000181</CNPJ><xNome>Náutica Fictícia LTDA</xNome></emit>
  <dest><CNPJ>50057049000159</CNPJ><xNome>HBR MARINE SOLUTIONS</xNome></dest>
  <det nItem="1"><prod><cProd>AB-100</cProd><xProd>Bomba de porão 12V</xProd><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>150.0000</vUnCom><vProd>300.00</vProd><xPed>OC-55</xPed></prod></det>
  <det nItem="2"><prod><cProd>CB-6</cProd><xProd>Cabo estanhado 6mm</xProd><uCom>M</uCom><qCom>10.0000</qCom><vUnCom>20.0000</vUnCom><vProd>200.00</vProd></prod></det>
  <total><ICMSTot><vProd>500.00</vProd><vFrete>30.00</vFrete><vIPI>20.00</vIPI><vDesc>0.00</vDesc><vNF>550.00</vNF></ICMSTot></total>
  <infAdic><infCpl>Referente a OS 152 do cliente</infCpl></infAdic>
</infNFe></NFe></nfeProc>`;

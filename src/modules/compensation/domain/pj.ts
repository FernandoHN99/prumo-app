import { irrf, round2 } from "@/modules/compensation/domain/clt";
import { smallestAtLeast } from "@/modules/compensation/domain/search";
import {
  DIVIDEND_WITHHOLDING,
  FATOR_R,
  INSS_CEILING,
  MINIMUM_WAGE,
  PRO_LABORE_INSS_RATE,
  SIMPLES_ANNEX_III,
  SIMPLES_ANNEX_V,
  SEARCH_LIMIT_MONTHLY,
  SIMPLES_ISS_SUBLIMIT,
} from "@/modules/compensation/domain/parameters";

// O lado PJ da calculadora (spec 114): Simples Nacional com Fator R, ou uma
// alíquota que o usuário informa (MEI, Lucro Presumido), pró-labore e dividendos.

export type Annex = "III" | "V";

export type PjRegime = { kind: "simples" } | { kind: "flat"; rate: number };

/** Automático: o mínimo para o Anexo III (28% da receita) no Simples, ou o salário mínimo na alíquota livre. */
export type ProLabore = { kind: "auto" } | { kind: "fixed"; monthly: number };

export type PjCompany = {
  regime: PjRegime;
  proLabore: ProLabore;
  /** Contador, certificado digital e outros custos fixos, por mês. */
  fixedCostsMonthly: number;
};

/** Alíquota efetiva do Simples: (RBT12 × alíquota da faixa − parcela a deduzir) ÷ RBT12. */
export function simplesRate(rbt12: number, annex: Annex): number {
  const table = annex === "III" ? SIMPLES_ANNEX_III : SIMPLES_ANNEX_V;

  if (rbt12 <= 0) {
    return table[0].rate;
  }

  const bracket = table.find((candidate) => rbt12 <= candidate.upTo) ?? table[table.length - 1];

  return Math.max(0, (rbt12 * bracket.rate - bracket.deduction) / rbt12);
}

/** Com 28% ou mais de Fator R vale o Anexo III; abaixo, o V. */
export function annexFor(factorR: number): Annex {
  return factorR + 1e-9 >= FATOR_R ? "III" : "V";
}

export type PjNetInput = {
  /** Valor de uma nota. */
  invoice: number;
  /** Notas emitidas no período. */
  invoices: number;
  /** Meses do período (custos fixos e pró-labore são mensais). */
  months: number;
  /** Notas por ano num ano estável: define a receita anual, o Fator R e a alíquota. */
  steadyInvoicesPerYear: number;
  company: PjCompany;
};

export type PjNetResult = {
  revenue: number;
  das: number;
  /** Alíquota efetiva aplicada sobre a receita. */
  rate: number;
  annex: Annex | null;
  factorR: number | null;
  proLaboreMonthly: number;
  proLaboreInss: number;
  proLaboreIrrf: number;
  fixedCosts: number;
  distributionMonthly: number;
  dividendWithholding: number;
  /** O que sobra para a pessoa no período, depois de tudo. */
  net: number;
  exceedsSimplesLimit: boolean;
};

/**
 * Líquido da pessoa no período: receita − DAS − INSS e IRRF do pró-labore −
 * custos fixos − retenção sobre dividendos. Premissa: escrituração contábil
 * completa, e o lucro distribuído sai sem imposto (fora a retenção acima de
 * R$ 50 mil por mês).
 */
export function pjNet({ invoice, invoices, months, steadyInvoicesPerYear, company }: PjNetInput): PjNetResult {
  const steadyRevenue = invoice * steadyInvoicesPerYear;
  const monthlySteady = steadyRevenue / 12;
  const simples = company.regime.kind === "simples";

  const proLaboreMonthly =
    company.proLabore.kind === "fixed"
      ? Math.max(0, company.proLabore.monthly)
      : simples
        ? Math.max(MINIMUM_WAGE, FATOR_R * monthlySteady)
        : MINIMUM_WAGE;

  const factorR = simples ? (steadyRevenue > 0 ? (12 * proLaboreMonthly) / steadyRevenue : 1) : null;
  const annex = factorR === null ? null : annexFor(factorR);
  const rate =
    company.regime.kind === "flat" ? company.regime.rate : simplesRate(steadyRevenue, annex ?? "III");

  const revenue = invoice * invoices;
  const das = round2(revenue * rate);
  const proLaboreInss = round2(Math.min(proLaboreMonthly * PRO_LABORE_INSS_RATE, INSS_CEILING * PRO_LABORE_INSS_RATE));
  const proLaboreIrrf = irrf(proLaboreMonthly, proLaboreInss, 0);
  const fixedCosts = company.fixedCostsMonthly * months;

  const distributionMonthly = months > 0 ? (revenue - das - fixedCosts) / months - proLaboreMonthly : 0;
  const dividendWithholding =
    distributionMonthly > DIVIDEND_WITHHOLDING.monthlyThreshold
      ? round2(distributionMonthly * months * DIVIDEND_WITHHOLDING.rate)
      : 0;

  const net = revenue - das - months * (proLaboreInss + proLaboreIrrf) - fixedCosts - dividendWithholding;

  return {
    revenue,
    das,
    rate,
    annex,
    factorR,
    proLaboreMonthly,
    proLaboreInss,
    proLaboreIrrf,
    fixedCosts,
    distributionMonthly,
    dividendWithholding,
    net,
    exceedsSimplesLimit: simples && steadyRevenue > SIMPLES_ISS_SUBLIMIT,
  };
}

/**
 * Onde o líquido do PJ **cai de repente** com a nota, em notas mensais de um ano estável: o Fator R passa a
 * ficar abaixo de 28% (só com pró-labore informado: acima dessa nota o Simples vai do Anexo III ao V) e a
 * distribuição de lucros passa de R$ 50 mil por mês (retenção de 10%). A busca da equivalência usa esses
 * pontos para nunca cair numa solução mais cara depois do salto.
 */
export function pjBreakpoints(
  company: PjCompany,
  steadyInvoicesPerYear: number,
  /** Notas e meses do período em que a nota entra (o padrão é um ano estável). */
  invoices = steadyInvoicesPerYear,
  months = 12,
): number[] {
  const points: number[] = [];

  if (
    company.regime.kind === "simples" &&
    company.proLabore.kind === "fixed" &&
    company.proLabore.monthly > 0 &&
    steadyInvoicesPerYear > 0
  ) {
    points.push((12 * company.proLabore.monthly) / (FATOR_R * steadyInvoicesPerYear));
  }

  // A retenção entra onde a distribuição mensal cruza o limite; a distribuição cresce com a nota em cada
  // trecho contínuo (a queda do Fator R separa os trechos), então procura-se um cruzamento por trecho.
  const distribution = (invoice: number) =>
    pjNet({ invoice, invoices, months, steadyInvoicesPerYear, company }).distributionMonthly;
  const limit = DIVIDEND_WITHHOLDING.monthlyThreshold;
  const edges = [0, ...points, SEARCH_LIMIT_MONTHLY];
  const crossings: number[] = [];

  for (let index = 0; index < edges.length - 1; index += 1) {
    let low = index === 0 ? 0 : edges[index] * (1 + 1e-9);
    let high = index === edges.length - 2 ? edges[index + 1] : edges[index + 1] * (1 - 1e-9);

    if (distribution(low) <= limit && distribution(high) > limit) {
      for (let step = 0; step < 100 && high - low > 0.001; step += 1) {
        const middle = (low + high) / 2;

        if (distribution(middle) <= limit) {
          low = middle;
        } else {
          high = middle;
        }
      }

      // O último ponto ainda sem retenção: é onde o líquido está no alto, antes da queda.
      crossings.push(low);
    }
  }

  return [...points, ...crossings].sort((a, b) => a - b);
}

/**
 * A menor nota mensal cujo líquido médio por mês, num ano estável, é o informado. Zero se os custos fixos
 * já passam do líquido pedido; nulo se nenhuma nota da busca chega a ele.
 */
export function pjInvoiceFromNet(netMonthly: number, company: PjCompany, steadyInvoicesPerYear: number): number | null {
  const netAt = (invoice: number) =>
    pjNet({ invoice, invoices: steadyInvoicesPerYear, months: 12, steadyInvoicesPerYear, company }).net / 12;
  const found = smallestAtLeast(netAt, netMonthly, pjBreakpoints(company, steadyInvoicesPerYear));

  if (found.ok) {
    return found.x;
  }

  return found.reason === "below-floor" ? 0 : null;
}

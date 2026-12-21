import { addCompetenceMonths, type Competence } from "@/lib/competence";
import type { Cents } from "@/lib/money";
import {
  dailyRateCents,
  daysWorked,
  payslipIncomeCents,
  taxableIncomeCents,
  type IsoDate,
  type Payslip,
} from "@/modules/income/domain/income";

// Previdência (spec 089; ano-base trocado pela spec 123): quanto ainda cabe no PGBL
// no ano. O limite de dedução é 12% da renda tributável do ano, contada pelo mês
// em que cada holerite é recebido (regime de caixa), e não pelo mês trabalhado. A
// renda vem dos holerites de Recebimentos; os aportes, das movimentações das posições
// do tipo Previdência, pelo ano em que foram feitos.

/** 12% da renda tributável: o teto de dedução das contribuições ao PGBL. */
export const PGBL_DEDUCTION_PERCENT = 12;

/** Salário e demais linhas tributáveis: pagos até o 5º dia útil do mês seguinte ao registro (CLT art. 459, §1º). */
export const PAYMENT_LAG_MONTHS = 1;

/** Férias: pagas até dois dias antes do início do gozo (CLT art. 145). */
export const VACATION_PAYMENT_DAYS_BEFORE = 2;

const DAY_MS = 86_400_000;

export type PensionContribution = {
  id: string;
  occurredOn: IsoDate;
  /** O saldo inicial é a primeira parcela, como na spec 071. */
  kind: "OPENING" | "CONTRIBUTION";
  amountCents: Cents;
  assetName: string;
  institutionName: string;
  accountId: string;
  assetId: string;
};

/** O período trabalhado de um holerite: a Previdência lê o bruto e o tributável, nunca o líquido (spec 107). */
export type WorkedPeriod = Omit<Payslip, "netCents"> & { month: Competence };

export type WorkedPeriodRow = WorkedPeriod & {
  /** Mês em que a linha tributável é recebida; nulo nas não tributáveis, que não têm data de recebimento (spec 123). */
  receivedCompetence: Competence | null;
  days: number;
  dailyRateCents: Cents;
  incomeCents: Cents;
  taxableCents: Cents;
  counted: boolean;
};

export type PensionContributionRow = PensionContribution & {
  number: number;
  /** Aportado no ano até este aporte, inclusive. */
  cumulativeCents: Cents;
  /** O acumulado como parte do limite, em %; nulo sem limite. */
  usagePercent: number | null;
};

/** Trecho da barra do limite: dentro dele (menta) ou acima dele (violeta). */
export type UsageSegment = { id: string; startCents: Cents; endCents: Cents; over: boolean };

export type PensionYear = {
  year: number;
  contributions: PensionContributionRow[];
  periods: WorkedPeriodRow[];
  taxableCents: Cents;
  limitCents: Cents;
  contributedCents: Cents;
  /** Limite menos aportes: positivo é o que falta; negativo, o que passou. */
  remainingCents: Cents;
  /** O aportado como parte do limite, em % inteiro; nulo sem limite. */
  usagePercent: number | null;
  /** Um ou dois trechos por aporte, na ordem; o que passa do limite é `over`. */
  segments: UsageSegment[];
  /** Mês do holerite que abre a janela do ano: dez do ano anterior, recebido em jan. */
  windowStart: Competence;
  /** Há linhas no ano, mas não há holerite do mês que abre a janela. */
  missingWindowStart: boolean;
};

/** Quanto do limite já foi usado, em % inteiro; sem limite não há %. */
export function limitUsagePercent(contributedCents: Cents, limitCents: Cents): number | null {
  return limitCents > 0 ? Math.round((contributedCents / limitCents) * 100) : null;
}

/**
 * Divide os aportes em trechos da barra do limite: cada um começa onde o
 * anterior terminou, e a parte que ultrapassa o limite vira um trecho `over`.
 * Sem limite (nenhum holerite no ano) não há o que ultrapassar.
 */
export function usageSegments(amounts: readonly { id: string; amountCents: Cents }[], limitCents: Cents): UsageSegment[] {
  const segments: UsageSegment[] = [];
  let start = 0;

  for (const { id, amountCents } of amounts) {
    const end = start + amountCents;

    if (limitCents <= 0) {
      segments.push({ id, startCents: start, endCents: end, over: false });
    } else {
      if (start < limitCents) {
        segments.push({ id, startCents: start, endCents: Math.min(end, limitCents), over: false });
      }

      if (end > limitCents) {
        segments.push({ id, startCents: Math.max(start, limitCents), endCents: end, over: true });
      }
    }

    start = end;
  }

  return segments;
}

/**
 * Mês em que a linha é recebida (regime de caixa, spec 123). Férias seguem a data
 * do pagamento: até dois dias antes do início do gozo. As outras linhas tributáveis
 * são pagas no mês seguinte ao registro.
 */
export function paymentCompetence(period: Pick<WorkedPeriod, "kind" | "month" | "startsOn">): Competence {
  if (period.kind === "VACATION") {
    const paidOn = new Date(Date.parse(period.startsOn) - VACATION_PAYMENT_DAYS_BEFORE * DAY_MS);

    return paidOn.toISOString().slice(0, 7) as Competence;
  }

  return addCompetenceMonths(period.month, PAYMENT_LAG_MONTHS);
}

/** Ano-base da linha: o ano em que ela é recebida. */
export function receiptYear(period: Pick<WorkedPeriod, "kind" | "month" | "startsOn">) {
  return Number(paymentCompetence(period).slice(0, 4));
}

/**
 * Ano em que a linha entra no quadro do ano. A tributável segue a data de recebimento;
 * a não tributável (13º, PLR) fica no ano do registro, porque a regra de recebimento
 * não se aplica a ela e o total não muda (spec 123).
 */
export function baseYear(period: Pick<WorkedPeriod, "kind" | "month" | "startsOn" | "taxable">) {
  return period.taxable ? receiptYear(period) : Number(period.month.slice(0, 4));
}

/** O holerite de dez do ano anterior abre a janela do ano, porque é recebido em jan. */
export function windowStartOf(year: number): Competence {
  return `${year - 1}-12` as Competence;
}

export function contributionYear(contribution: Pick<PensionContribution, "occurredOn">) {
  return Number(contribution.occurredOn.slice(0, 4));
}

export function deductionLimitCents(taxableCents: Cents): Cents {
  return Math.round((taxableCents * PGBL_DEDUCTION_PERCENT) / 100);
}

/** Anos com aporte ou holerite recebido e o ano atual, do mais recente ao mais antigo. */
export function pensionYears(
  contributions: readonly Pick<PensionContribution, "occurredOn">[],
  periods: readonly Pick<WorkedPeriod, "kind" | "month" | "startsOn" | "taxable">[],
  currentYear: number,
) {
  return [...new Set([currentYear, ...contributions.map(contributionYear), ...periods.map((period) => baseYear(period))])].sort(
    (a, b) => b - a,
  );
}

export function summarizePensionYear(
  contributions: readonly PensionContribution[],
  periods: readonly WorkedPeriod[],
  year: number,
): PensionYear {
  const ofYear = contributions
    .filter((contribution) => contributionYear(contribution) === year)
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id));
  const rows = periods
    .filter((period) => baseYear(period) === year)
    .map((period) => ({ ...period, receivedCompetence: period.taxable ? paymentCompetence(period) : null }))
    .sort(
      (a, b) =>
        (a.receivedCompetence ?? a.month).localeCompare(b.receivedCompetence ?? b.month) ||
        a.startsOn.localeCompare(b.startsOn) ||
        a.endsOn.localeCompare(b.endsOn) ||
        a.id.localeCompare(b.id),
    )
    .map((period) => ({
      ...period,
      days: daysWorked(period.startsOn, period.endsOn),
      dailyRateCents: dailyRateCents(period.grossCents),
      incomeCents: payslipIncomeCents(period),
      taxableCents: taxableIncomeCents(period),
      counted: period.taxable,
    }));
  const taxableCents = rows.reduce((sum, row) => sum + row.taxableCents, 0);
  const limitCents = deductionLimitCents(taxableCents);
  const contributedCents = ofYear.reduce((sum, contribution) => sum + contribution.amountCents, 0);
  const windowStart = windowStartOf(year);
  const missingWindowStart = rows.length > 0 && !periods.some((period) => period.month === windowStart);
  let running = 0;
  const yearContributions = ofYear.map((contribution, index) => {
    running += contribution.amountCents;
    return { ...contribution, number: index + 1, cumulativeCents: running, usagePercent: limitUsagePercent(running, limitCents) };
  });

  return {
    year,
    contributions: yearContributions,
    periods: rows,
    taxableCents,
    limitCents,
    contributedCents,
    remainingCents: limitCents - contributedCents,
    usagePercent: limitUsagePercent(contributedCents, limitCents),
    segments: usageSegments(ofYear, limitCents),
    windowStart,
    missingWindowStart,
  };
}

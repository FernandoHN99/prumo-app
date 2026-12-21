// Projeção do patrimônio (spec 124): juros compostos mensais com aporte no fim do mês. Tudo puro e
// determinístico; o servidor só fornece o ponto de partida e as médias históricas.

export type ProjectionInput = {
  startBrl: number;
  /** Aporte do primeiro mês, em reais. */
  monthlyContribution: number;
  /** Crescimento anual do aporte (%), aplicado a cada 12 meses (ex.: reajuste do salário). */
  contributionGrowthPercent: number;
  /** Retorno anual nominal (%). */
  annualReturnPercent: number;
  /** Inflação anual (%), usada só para trazer os valores a preços de hoje. */
  inflationPercent: number;
  months: number;
};

export type ProjectionPoint = {
  /** 0 é hoje. */
  month: number;
  nominalBrl: number;
  /** Nominal trazido a valores de hoje pelo IPCA. */
  realBrl: number;
  /** Soma dos aportes até o mês (sem o saldo inicial). */
  contributedBrl: number;
  /** A mesma soma com cada aporte trazido a valores de hoje, pelo mês em que entra. */
  contributedRealBrl: number;
};

export type ValueBasis = "nominal" | "real";

export const MAX_PROJECTION_MONTHS = 600;

export function monthlyRate(annualPercent: number) {
  return Math.pow(1 + annualPercent / 100, 1 / 12) - 1;
}

export function deflator(inflationPercent: number, month: number) {
  return Math.pow(1 + inflationPercent / 100, month / 12);
}

/** O aporte do mês `month` (1 é o primeiro): cresce a cada 12 meses. */
export function contributionAt(input: Pick<ProjectionInput, "monthlyContribution" | "contributionGrowthPercent">, month: number) {
  return input.monthlyContribution * Math.pow(1 + input.contributionGrowthPercent / 100, Math.floor((month - 1) / 12));
}

export function project(input: ProjectionInput): ProjectionPoint[] {
  const months = Math.max(0, Math.min(Math.floor(input.months), MAX_PROJECTION_MONTHS));
  const rate = monthlyRate(input.annualReturnPercent);
  const points: ProjectionPoint[] = [
    { month: 0, nominalBrl: input.startBrl, realBrl: input.startBrl, contributedBrl: 0, contributedRealBrl: 0 },
  ];
  let balance = input.startBrl;
  let contributed = 0;
  let contributedReal = 0;

  for (let month = 1; month <= months; month += 1) {
    const contribution = contributionAt(input, month);
    balance = balance * (1 + rate) + contribution;
    contributed += contribution;
    contributedReal += contribution / deflator(input.inflationPercent, month);
    points.push({
      month,
      nominalBrl: balance,
      realBrl: balance / deflator(input.inflationPercent, month),
      contributedBrl: contributed,
      contributedRealBrl: contributedReal,
    });
  }

  return points;
}

export function valueOf(point: ProjectionPoint, basis: ValueBasis) {
  return basis === "real" ? point.realBrl : point.nominalBrl;
}

/** Os aportes somados na mesma base do patrimônio mostrado. */
export function contributedOf(point: ProjectionPoint, basis: ValueBasis) {
  return basis === "real" ? point.contributedRealBrl : point.contributedBrl;
}

/**
 * O primeiro mês em que o patrimônio chega à meta; 0 se já chegou, nulo se não chega em
 * `MAX_PROJECTION_MONTHS` (50 anos).
 */
export function monthsToTarget(input: ProjectionInput, targetBrl: number, basis: ValueBasis): number | null {
  const points = project({ ...input, months: MAX_PROJECTION_MONTHS });

  for (const point of points) {
    if (valueOf(point, basis) >= targetBrl) {
      return point.month;
    }
  }

  return null;
}

export type ScenarioKey = "pessimistic" | "base" | "optimistic";

/** Os três cenários: o retorno anual da base, menos e mais `spreadPoints` pontos percentuais. */
export function scenarioReturns(annualReturnPercent: number, spreadPoints: number): Record<ScenarioKey, number> {
  return {
    // Abaixo de -100% a conta do mês não existe; -99% já é perder quase tudo.
    pessimistic: Math.max(annualReturnPercent - spreadPoints, -99),
    base: annualReturnPercent,
    optimistic: annualReturnPercent + spreadPoints,
  };
}

// As premissas, os limites e a simulação abaixo são os da tela e os do MCP (spec 127): um lugar só.

/** Premissas com que a projeção começa. O retorno só vale quando o histórico é curto demais. */
export const PROJECTION_DEFAULTS = {
  years: 10,
  annualReturnPercent: 10,
  contributionGrowthPercent: 0,
  inflationPercent: 4.5,
  spreadPoints: 2,
} as const;

/** Mínimo e máximo aceitos em cada premissa. */
export const PROJECTION_LIMITS = {
  years: { min: 1, max: MAX_PROJECTION_MONTHS / 12 },
  monthlyContribution: { min: 0, max: 10_000_000 },
  annualReturnPercent: { min: -99, max: 100 },
  contributionGrowthPercent: { min: 0, max: 100 },
  inflationPercent: { min: 0, max: 100 },
  spreadPoints: { min: 0, max: 20 },
  targetBrl: { min: 1, max: 1_000_000_000_000 },
} as const;

/** Aporte e retorno de partida: os do histórico, em duas casas. */
export function startingAssumptions(baseline: ProjectionBaseline | undefined) {
  return {
    annualReturnPercent: Number((baseline?.annualReturnPercent ?? PROJECTION_DEFAULTS.annualReturnPercent).toFixed(2)),
    monthlyContribution: Number((baseline?.averageContributionBrl ?? 0).toFixed(2)),
  };
}

export type SimulationInput = Omit<ProjectionInput, "months"> & {
  spreadPoints: number;
  basis: ValueBasis;
  /** "Quanto vou ter" (pelo prazo) ou "quando chego" (pela meta). */
  goal: { years: number } | { targetBrl: number };
};

export type Simulation = {
  returns: Record<ScenarioKey, number>;
  /** Pela meta, o mês em que cada cenário chega nela (nulo: não chega); nulo pelo prazo. */
  targets: Record<ScenarioKey, number | null> | null;
  /** Até onde vão as séries: o prazo ou, pela meta, o fim do ano em que o cenário base chega nela. */
  months: number;
  /** O mês que o resultado descreve: o fim do prazo ou o mês em que o cenário base atinge a meta. */
  focusMonth: number;
  series: Record<ScenarioKey, ProjectionPoint[]>;
};

export function simulate({ spreadPoints, basis, goal, ...assumptions }: SimulationInput): Simulation {
  const returns = scenarioReturns(assumptions.annualReturnPercent, spreadPoints);
  const input = (key: ScenarioKey, months: number): ProjectionInput => ({ ...assumptions, annualReturnPercent: returns[key], months });
  const byScenario = <T>(value: (key: ScenarioKey) => T): Record<ScenarioKey, T> => ({
    pessimistic: value("pessimistic"),
    base: value("base"),
    optimistic: value("optimistic"),
  });
  const targets = "targetBrl" in goal ? byScenario((key) => monthsToTarget(input(key, MAX_PROJECTION_MONTHS), goal.targetBrl, basis)) : null;
  const months =
    "years" in goal
      ? goal.years * 12
      : targets!.base === null
        ? MAX_PROJECTION_MONTHS
        : Math.max(Math.ceil(targets!.base / 12), 1) * 12;

  return {
    returns,
    targets,
    months,
    focusMonth: targets?.base ?? months,
    series: byScenario((key) => project(input(key, months))),
  };
}

/** "1 ano e 3 meses", "Já atingida" ou "Mais de 50 anos". */
export function formatDuration(months: number | null) {
  if (months === null) return "Mais de 50 anos";
  if (months === 0) return "Já atingida";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const y = years > 0 ? `${years} ${years === 1 ? "ano" : "anos"}` : "";
  const m = rest > 0 ? `${rest} ${rest === 1 ? "mês" : "meses"}` : "";
  return [y, m].filter(Boolean).join(" e ");
}

export type MonthFlow = {
  /** "AAAA-MM". */
  month: string;
  totalBrl: number;
  /** Dinheiro que entrou (positivo) ou saiu (negativo) da carteira no mês. */
  externalFlowBrl: number;
  /** Rendimento pago em dinheiro (dividendos): não está no total, mas é retorno. */
  cashIncomeBrl: number;
};

export type MonthPosition = {
  /** Conta e ativo: a mesma posição de um mês para o outro. */
  key: string;
  totalBrl: number;
  transactions: {
    kind: "OPENING" | "CONTRIBUTION" | "WITHDRAWAL" | "INCOME";
    amountBrl: number;
    quantity: number;
    /** Perna de uma transferência interna (spec 059). */
    transfer: boolean;
  }[];
};

/**
 * O fluxo de cada competência, pelas posições dela (a data da movimentação pode ser anterior à
 * competência em que foi lançada). Posição que aparece conta pelo valor de mercado, menos o que veio
 * por transferência interna: o saldo inicial pode guardar o custo, e a diferença não é rendimento do
 * mês. Posição que some sem retirada conta como saída pelo valor anterior. Nas que continuam, valem os
 * aportes e as retiradas.
 */
export function buildMonthFlows(months: { month: string; positions: MonthPosition[] }[]): MonthFlow[] {
  const sorted = [...months].sort((left, right) => left.month.localeCompare(right.month));

  return sorted.map(({ month, positions }, index) => {
    const before = new Map((sorted[index - 1]?.positions ?? []).map((position) => [position.key, position.totalBrl]));
    let externalFlowBrl = 0;
    let cashIncomeBrl = 0;
    let totalBrl = 0;

    for (const position of positions) {
      const isNew = !before.has(position.key);
      totalBrl += position.totalBrl;
      before.delete(position.key);

      if (isNew) {
        externalFlowBrl += position.totalBrl;
      }

      for (const transaction of position.transactions) {
        const signed =
          transaction.kind === "WITHDRAWAL" ? -Math.abs(transaction.amountBrl) : Math.abs(transaction.amountBrl);

        if (transaction.kind === "INCOME") {
          if (!transaction.transfer && transaction.quantity === 0) cashIncomeBrl += transaction.amountBrl;
        } else if (isNew) {
          if (transaction.transfer) externalFlowBrl -= signed;
        } else if (!transaction.transfer) {
          externalFlowBrl += signed;
        }
      }
    }

    for (const removed of before.values()) {
      externalFlowBrl -= removed;
    }

    return { month, totalBrl, externalFlowBrl, cashIncomeBrl };
  });
}

export type MonthReturn = {
  /** "AAAA-MM": o rendimento da competência anterior até esta. */
  month: string;
  /** A competência anterior existente: o mês anterior, ou mais antiga quando faltam meses (spec 140). */
  fromMonth: string;
  /** Quantos meses o item cobre: 1 entre meses consecutivos, mais quando atravessa meses sem competência. */
  spanMonths: number;
  /** 1,02 é um ganho de 2%. */
  factor: number;
  gainBrl: number;
};

/**
 * O rendimento de cada competência por Dietz modificado, `ganho / (total anterior + metade do fluxo)`,
 * sem supor em que dia o dinheiro entrou. Entre competências não consecutivas (meses faltando no
 * histórico), o item cobre o salto inteiro, com `spanMonths > 1` (spec 140). Uma perda de 100% ou mais é
 * lançamento inconsistente e fica de fora.
 */
export function monthReturns(flows: MonthFlow[]): MonthReturn[] {
  const sorted = [...flows].sort((left, right) => left.month.localeCompare(right.month));

  return sorted.flatMap((current, index) => {
    const previous = sorted[index - 1];
    if (!previous || previous.month === current.month || previous.totalBrl <= 0) return [];

    const invested = previous.totalBrl + current.externalFlowBrl / 2;
    const gainBrl = current.totalBrl - previous.totalBrl - current.externalFlowBrl + current.cashIncomeBrl;
    if (invested <= 0 || 1 + gainBrl / invested <= 0) return [];

    return [
      {
        month: current.month,
        fromMonth: previous.month,
        spanMonths: monthsBetween(previous.month, current.month),
        factor: 1 + gainBrl / invested,
        gainBrl,
      },
    ];
  });
}

export type PeriodReturn = {
  percent: number;
  gainBrl: number;
  /** A competência em que o período começou: a pedida ou a anterior mais próxima (spec 140). */
  fromMonth: string;
  /** Verdadeiro quando o caminho atravessa meses sem competência. */
  approximate: boolean;
  /** Quantos meses sem competência ficaram no caminho. */
  missingMonths: number;
};

/**
 * O rendimento acumulado depois de `from` até `to` (inclusive). Sem a competência `from`, começa na
 * anterior mais próxima; meses sem competência no caminho entram pelo item que os atravessa, e o
 * resultado sai marcado como aproximado (spec 140). Nulo quando não há competência até `from` ou quando
 * um item do caminho ficou de fora (lançamento inconsistente).
 */
export function periodReturn(returns: MonthReturn[], from: string, to: string): PeriodReturn | null {
  if (from >= to) return null;

  const known = new Set(returns.flatMap((item) => [item.fromMonth, item.month]));
  const start = latestMonthAtOrBefore([...known], from);
  if (!start) return null;

  const byFrom = new Map(returns.map((item) => [item.fromMonth, item]));
  let factor = 1;
  let gainBrl = 0;
  let missingMonths = 0;
  let cursor = start;

  while (cursor < to) {
    const item = byFrom.get(cursor);
    if (!item || item.month > to) return null;
    factor *= item.factor;
    gainBrl += item.gainBrl;
    missingMonths += item.spanMonths - 1;
    cursor = item.month;
  }

  return { percent: (factor - 1) * 100, gainBrl, fromMonth: start, approximate: missingMonths > 0, missingMonths };
}

/** A competência `target`, se existir, ou a mais recente antes dela; nulo sem nenhuma (spec 140). */
export function latestMonthAtOrBefore(months: string[], target: string): string | null {
  let found: string | null = null;
  for (const month of months) {
    if (month <= target && (found === null || month > found)) found = month;
  }
  return found;
}

function monthsBetween(from: string, to: string) {
  const [fromYear, fromMonth] = from.split("-").map(Number);
  const [toYear, toMonth] = to.split("-").map(Number);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

export type ProjectionBaseline = {
  /** Retorno anual histórico (%), ou nulo com poucos meses consecutivos. */
  annualReturnPercent: number | null;
  /** Quantos pares de meses consecutivos entraram no retorno. */
  returnMonths: number;
  /** Aporte mensal de partida, nunca abaixo de zero: a média da origem em `contributionSource`. */
  averageContributionBrl: number;
  contributionMonths: number;
  /** "income": balanço de Recebimentos; "portfolio": o que entrou na carteira (menos o que saiu). */
  contributionSource: "income" | "portfolio";
};

export const MIN_RETURN_MONTHS = 6;
const CONTRIBUTION_WINDOW = 12;

/**
 * O retorno é o de `monthReturns`, encadeado em todos os meses válidos recebidos e anualizado. A média do aporte ignora a primeira competência e usa o
 * fluxo externo: o que passa de um ativo para outro, mesmo um novo, se anula, e posição nova com dinheiro
 * novo conta.
 */
export function buildBaseline(history: MonthFlow[]): ProjectionBaseline {
  const sorted = [...history].sort((left, right) => left.month.localeCompare(right.month));
  // Um salto de vários meses não é retorno mensal: só pares consecutivos entram (spec 140).
  const returns = monthReturns(sorted)
    .filter((item) => item.spanMonths === 1)
    .map((item) => item.factor);

  const annualReturnPercent =
    returns.length < MIN_RETURN_MONTHS
      ? null
      : (Math.pow(
          returns.reduce((product, value) => product * value, 1),
          12 / returns.length,
        ) -
          1) *
        100;

  const recent = sorted.slice(1).slice(-CONTRIBUTION_WINDOW);
  const averageContributionBrl =
    recent.length === 0 ? 0 : Math.max(recent.reduce((sum, month) => sum + month.externalFlowBrl, 0) / recent.length, 0);

  return {
    annualReturnPercent,
    returnMonths: returns.length,
    averageContributionBrl,
    contributionMonths: recent.length,
    contributionSource: "portfolio",
  };
}

/**
 * O que sobra por mês e vai para os investimentos: a média do balanço (entradas menos saídas) dos últimos 12
 * meses completos de Recebimentos. O mês corrente e o que ainda não tem entradas e saídas ficam de fora,
 * porque um mês pela metade pareceria sobrar o salário inteiro. Nulo sem nenhum mês completo.
 */
export function incomeContribution(months: { month: string; balanceBrl: number; complete: boolean }[], currentMonth: string) {
  const recent = months
    .filter((item) => item.complete && item.month < currentMonth)
    .sort((left, right) => left.month.localeCompare(right.month))
    .slice(-CONTRIBUTION_WINDOW);

  if (recent.length === 0) return null;

  return {
    averageBrl: Math.max(recent.reduce((sum, item) => sum + item.balanceBrl, 0) / recent.length, 0),
    months: recent.length,
  };
}

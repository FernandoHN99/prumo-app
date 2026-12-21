// Rendimento em dólar das posições cotadas em USD (spec 113). Sem dependências
// de banco, para servir ao servidor, ao MCP e à tela.
//
// O rendimento do app é em reais e mistura o ganho do ativo com a variação do
// dólar entre a compra e hoje. Aqui o custo ganha uma trilha própria em US$, ao
// lado da de reais (position-history), sem mexer nela: o que sai daqui só
// explica o número em reais que já existe.

export type UsdSource = "INFORMED" | "ESTIMATED";

/**
 * Posições com custo em dólar: ETFs e ações dos EUA, cotados em dólar. O caixa
 * em dólar (símbolo USD) já guarda dólares na quantidade e fica de fora.
 */
export function isUsdTracked(asset: { baseCurrency: string; quoteSymbol: string | null }) {
  return asset.baseCurrency === "USD" && asset.quoteSymbol !== null && asset.quoteSymbol !== "USD";
}

/** Quantos dias para trás o câmbio diário vale quando a data não tem cotação (fim de semana, feriado). */
export const RATE_LOOKBACK_DAYS = 7;

/** Diferença de câmbio, frente ao diário, que o formulário só avisa (não bloqueia). */
export const RATE_WARNING_TOLERANCE = 0.03;

/** Diferença entre o preço em US$ da operação e o da cotação do mês que o formulário só avisa. */
export const PRICE_WARNING_TOLERANCE = 0.25;

export type DailyRate = { day: string; rate: number };

/**
 * Câmbio de um dia (AAAA-MM-DD): o da própria data ou o do dia útil anterior
 * mais próximo, até `RATE_LOOKBACK_DAYS`. Nulo sem cotação: o app não usa o
 * câmbio do mês como câmbio de uma operação.
 */
export function buildRateLookup(daily: DailyRate[]) {
  const sorted = [...daily].filter((entry) => entry.rate > 0).sort((left, right) => left.day.localeCompare(right.day));

  return (day: string): number | null => {
    let found: DailyRate | null = null;
    let low = 0;
    let high = sorted.length - 1;

    while (low <= high) {
      const middle = (low + high) >> 1;

      if (sorted[middle].day <= day) {
        found = sorted[middle];
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }

    if (!found) {
      return null;
    }

    const gap = (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${found.day}T00:00:00Z`)) / 86_400_000;
    return gap <= RATE_LOOKBACK_DAYS ? found.rate : null;
  };
}

export type RateLookup = (day: string) => number | null;

export type UsdTransaction = {
  kind: "OPENING" | "CONTRIBUTION" | "WITHDRAWAL" | "INCOME";
  /** AAAA-MM-DD */
  occurredOn: string;
  quantity: number;
  amountBrl: number;
  amountUsd: number | null;
  exchangeRateBrl: number | null;
  amountUsdSource: UsdSource | null;
  transferId?: string | null;
  automatic?: boolean;
};

export type ResolvedUsdMovement = {
  kind: UsdTransaction["kind"];
  occurredOn: string;
  quantity: number;
  amountBrl: number;
  /** Nulo quando não há US$ informado nem câmbio para estimar. */
  amountUsd: number | null;
  rateBrl: number | null;
  estimated: boolean;
};

/**
 * Valor em US$ de cada movimentação que mexe no custo. O gravado vale; sem
 * ele, o valor em reais dividido pelo câmbio gravado e, sem este, pelo câmbio
 * da data (estimado). Sem nenhum dos dois, fica nulo.
 */
export function resolveUsdMovements(transactions: UsdTransaction[], rateAt: RateLookup): ResolvedUsdMovement[] {
  return transactions
    .filter((entry) => !entry.automatic && (entry.kind !== "INCOME" || entry.quantity !== 0))
    .map((entry) => {
      const base = {
        kind: entry.kind,
        occurredOn: entry.occurredOn,
        quantity: entry.quantity,
        amountBrl: entry.amountBrl,
      };

      if (entry.kind === "INCOME") {
        return { ...base, amountUsd: null, rateBrl: null, estimated: false };
      }

      if (entry.amountUsd !== null) {
        const rate = entry.exchangeRateBrl ?? (entry.amountUsd > 0 ? entry.amountBrl / entry.amountUsd : null);
        return { ...base, amountUsd: entry.amountUsd, rateBrl: rate, estimated: entry.amountUsdSource === "ESTIMATED" };
      }

      const rate = entry.exchangeRateBrl ?? rateAt(entry.occurredOn);

      if (!rate || rate <= 0) {
        return { ...base, amountUsd: null, rateBrl: null, estimated: true };
      }

      return { ...base, amountUsd: round(entry.amountBrl / rate, 2), rateBrl: rate, estimated: true };
    });
}

export type UsdPerformance = {
  /** Custo em US$ do que ainda está na posição. */
  costUsd: number;
  /** Valor atual em US$: o valor em reais da competência pelo câmbio dela. */
  valueUsd: number;
  /** Rendimento do ativo em aberto, em US$: valor atual menos custo. */
  assetGainUsd: number;
  assetGainPercent: number | null;
  /** Câmbio médio das compras: o aplicado em reais dividido pelo custo em US$. */
  averageRate: number | null;
  currentRate: number;
  /** Rendimento total em reais (o do card), com o realizado nas vendas. */
  totalGainBrl: number;
  openGainBrl: number;
  /** Efeito do dólar no rendimento em aberto: o total em aberto menos o do ativo pelo câmbio atual. */
  fxOpenBrl: number;
  realizedBrl: number;
  realizedUsd: number;
  /** Efeito do dólar nas vendas, ao câmbio de cada venda. */
  fxRealizedBrl: number;
  hasRealized: boolean;
  /** Algum US$ do custo ou do realizado foi estimado pelo câmbio da data. */
  approximate: boolean;
};

export type UsdPerformanceResult =
  | { ok: true; performance: UsdPerformance }
  | { ok: false; reason: "no-movements" | "missing-usd" | "no-rate" };

/**
 * Custo em US$ pelas movimentações, em ordem de data: saldo inicial e aportes
 * somam; retirada tira a parte proporcional às unidades (custo médio) e gera o
 * ganho realizado em US$; rendimento em unidades muda só as unidades. Mesma
 * regra do custo em reais (position-history).
 */
export function computeUsdPerformance({
  movements,
  valueBrl,
  rate,
  appliedBrl,
  gainBrl,
  realizedBrl,
}: {
  movements: ResolvedUsdMovement[];
  /** Valor da posição na competência, em reais. */
  valueBrl: number;
  /** Câmbio da competência (reais por dólar). */
  rate: number | null;
  /** Valor aplicado em reais da competência (card "Valor aplicado"). */
  appliedBrl: number | null;
  /** Rendimento acumulado em reais (card "Rendimento"), com o realizado. */
  gainBrl: number | null;
  /** Lucro realizado nas retiradas até a competência, em reais. */
  realizedBrl: number | null;
}): UsdPerformanceResult {
  const costing = movements.filter((entry) => entry.kind !== "INCOME" || entry.quantity !== 0);

  if (costing.length === 0 || gainBrl === null) {
    return { ok: false, reason: "no-movements" };
  }

  if (!rate || rate <= 0) {
    return { ok: false, reason: "no-rate" };
  }

  if (costing.some((entry) => entry.kind !== "INCOME" && entry.amountUsd === null)) {
    return { ok: false, reason: "missing-usd" };
  }

  const ordered = [...costing].sort((left, right) => left.occurredOn.localeCompare(right.occurredOn));
  let costUsd = 0;
  let units = 0;
  let realizedUsd = 0;
  let fxRealized = 0;
  let realizedFromSales = 0;
  let costBrl = 0;
  let approximate = false;

  for (const entry of ordered) {
    const moved = entry.quantity;

    if (entry.kind === "OPENING" || entry.kind === "CONTRIBUTION") {
      costUsd += entry.amountUsd!;
      costBrl += entry.amountBrl;
      units += moved;
      approximate ||= entry.estimated;
    } else if (entry.kind === "WITHDRAWAL") {
      const share = units > EPSILON ? Math.min(moved / units, 1) : 0;
      const removedUsd = costUsd * share;
      const removedBrl = costBrl * share;
      const saleUsd = entry.amountUsd!;
      const gainUsd = saleUsd - removedUsd;
      const saleRate = saleUsd > 0 ? entry.amountBrl / saleUsd : 0;
      const gainSaleBrl = entry.amountBrl - removedBrl;

      costUsd -= removedUsd;
      costBrl -= removedBrl;
      units -= moved;
      realizedUsd += gainUsd;
      realizedFromSales += gainSaleBrl;
      fxRealized += gainSaleBrl - gainUsd * saleRate;
      approximate ||= entry.estimated;
    } else {
      units += entry.amountBrl < 0 ? -moved : moved;
    }

    if (units <= EPSILON) {
      units = 0;
      costUsd = 0;
      costBrl = 0;
    }
  }

  const valueUsd = valueBrl / rate;
  const assetGainUsd = valueUsd - costUsd;
  // O realizado em reais vem do histórico (o do card); a trilha só o confere.
  const realized = realizedBrl ?? realizedFromSales;
  const openGainBrl = gainBrl - realized;

  return {
    ok: true,
    performance: {
      costUsd: round(costUsd, 2),
      valueUsd: round(valueUsd, 2),
      assetGainUsd: round(assetGainUsd, 2),
      assetGainPercent: costUsd > EPSILON ? round((assetGainUsd / costUsd) * 100, 2) : null,
      averageRate: costUsd > EPSILON ? round((appliedBrl ?? costBrl) / costUsd, 4) : null,
      currentRate: rate,
      totalGainBrl: round(gainBrl, 2),
      openGainBrl: round(openGainBrl, 2),
      fxOpenBrl: round(openGainBrl - assetGainUsd * rate, 2),
      realizedBrl: round(realized, 2),
      realizedUsd: round(realizedUsd, 2),
      fxRealizedBrl: round(fxRealized, 2),
      hasRealized: ordered.some((entry) => entry.kind === "WITHDRAWAL"),
      approximate,
    },
  };
}

const EPSILON = 5e-9;

function round(value: number, places: number) {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

// ---------------------------------------------------------------------------
// Preenchimento de uma compra ou venda em USD (tela e MCP, as mesmas regras)

export type UsdEntryInput = {
  /** Valor total da operação em US$ (campo principal). */
  amountUsd?: number | null;
  /** Valor em reais, opcional. */
  amountBrl?: number | null;
  /** Câmbio digitado, opcional (reais por dólar). */
  exchangeRate?: number | null;
  /** AAAA-MM-DD */
  occurredOn: string;
  quantity: number;
};

export type UsdEntryResolution =
  | {
      ok: true;
      amountUsd: number;
      amountBrl: number;
      exchangeRateBrl: number;
      amountUsdSource: UsdSource;
      exchangeRateSource: UsdSource;
    }
  | { ok: false; message: string };

/**
 * As regras do preenchimento manual (spec 113):
 *  1. US$ e R$ informados: câmbio = R$ ÷ US$ (informado).
 *  2. Só US$: R$ pelo câmbio digitado ou, sem ele, pelo da data (estimado).
 *  3. Só R$ (fluxo antigo): US$ pelo câmbio digitado ou pelo da data (estimado).
 */
export function resolveUsdEntry(input: UsdEntryInput, rateAt: RateLookup): UsdEntryResolution {
  const usd = positive(input.amountUsd);
  const brl = positive(input.amountBrl);
  const typedRate = positive(input.exchangeRate);

  if (usd !== null && brl !== null) {
    return {
      ok: true,
      amountUsd: round(usd, 2),
      amountBrl: round(brl, 2),
      exchangeRateBrl: round(brl / usd, 8),
      amountUsdSource: "INFORMED",
      exchangeRateSource: "INFORMED",
    };
  }

  const rate = typedRate ?? rateAt(input.occurredOn);
  const rateSource: UsdSource = typedRate ? "INFORMED" : "ESTIMATED";

  if (!rate) {
    return {
      ok: false,
      message:
        usd !== null || brl !== null
          ? `Não há câmbio do dólar em ${formatDay(input.occurredOn)}. Informe o câmbio ou os dois valores (US$ e R$).`
          : "Informe o valor em US$ da operação.",
    };
  }

  if (usd !== null) {
    return {
      ok: true,
      amountUsd: round(usd, 2),
      amountBrl: round(usd * rate, 2),
      exchangeRateBrl: round(rate, 8),
      amountUsdSource: "INFORMED",
      exchangeRateSource: rateSource,
    };
  }

  if (brl !== null) {
    return {
      ok: true,
      amountUsd: round(brl / rate, 2),
      amountBrl: round(brl, 2),
      exchangeRateBrl: round(rate, 8),
      amountUsdSource: "ESTIMATED",
      exchangeRateSource: rateSource,
    };
  }

  return { ok: false, message: "Informe o valor em US$ da operação." };
}

/**
 * Avisos do preenchimento, que não bloqueiam: o câmbio longe do diário da data
 * e o preço por cota em US$ longe do da cotação da competência.
 */
export function usdEntryWarnings({
  entry,
  rateAt,
  occurredOn,
  quantity,
  referencePriceUsd,
}: {
  entry: { amountUsd: number; exchangeRateBrl: number };
  rateAt: RateLookup;
  occurredOn: string;
  quantity: number;
  /** Preço da cota em US$ na competência (cotação em reais ÷ câmbio). */
  referencePriceUsd: number | null;
}) {
  const warnings: string[] = [];
  const daily = rateAt(occurredOn);

  if (daily && Math.abs(entry.exchangeRateBrl / daily - 1) > RATE_WARNING_TOLERANCE) {
    warnings.push(
      `O câmbio ${entry.exchangeRateBrl.toFixed(4)} está a mais de ${Math.round(RATE_WARNING_TOLERANCE * 100)}% do dólar de ${formatDay(occurredOn)} (${daily.toFixed(4)}).`,
    );
  }

  if (quantity > 0 && referencePriceUsd && referencePriceUsd > 0) {
    const price = entry.amountUsd / quantity;

    if (Math.abs(price / referencePriceUsd - 1) > PRICE_WARNING_TOLERANCE) {
      warnings.push(
        `O preço por cota (US$ ${price.toFixed(2)}) está a mais de ${Math.round(PRICE_WARNING_TOLERANCE * 100)}% da cotação da competência (US$ ${referencePriceUsd.toFixed(2)}). Revise a quantidade e o valor.`,
      );
    }
  }

  return warnings;
}

function positive(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function formatDay(day: string) {
  const [year, month, date] = day.split("-");
  return `${date}/${month}/${year}`;
}

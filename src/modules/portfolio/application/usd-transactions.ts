import { Prisma, type UsdValueSource } from "@/generated/prisma/client";
import { MonthEditError, parseDecimal } from "@/modules/portfolio/application/month-editing";
import {
  buildRateLookup,
  isUsdTracked,
  RATE_LOOKBACK_DAYS,
  resolveUsdEntry,
  usdEntryWarnings,
  type RateLookup,
  type UsdSource,
} from "@/modules/portfolio/domain/usd-performance";
import { toDateKey } from "@/modules/quotes/domain/calendar";

// Custo em dólar das movimentações (spec 113): o valor em US$ e o câmbio de
// cada compra ou venda de um ativo cotado em dólar, gravados ao registrar a
// operação. A tela e o MCP passam por aqui, com as mesmas regras.

type Reader = {
  dailyQuote: Pick<Prisma.TransactionClient["dailyQuote"], "findMany">;
};

export type UsdValues = {
  amountUsd: Prisma.Decimal | null;
  exchangeRateBrl: Prisma.Decimal | null;
  amountUsdSource: UsdValueSource | null;
  exchangeRateSource: UsdValueSource | null;
};

export const NO_USD_VALUES: UsdValues = {
  amountUsd: null,
  exchangeRateBrl: null,
  amountUsdSource: null,
  exchangeRateSource: null,
};

export { isUsdTracked };

/** Câmbio do dia, ou do dia útil anterior até `RATE_LOOKBACK_DAYS`, lido de `daily_quotes`. */
export async function readRateLookup(reader: Reader, day: string): Promise<RateLookup> {
  const end = new Date(`${day}T00:00:00.000Z`);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - RATE_LOOKBACK_DAYS);
  const rows = await reader.dailyQuote.findMany({
    where: { symbol: "USD", quoteDate: { gte: start, lte: end } },
    select: { quoteDate: true, valueBrl: true },
  });

  return buildRateLookup(rows.map((row) => ({ day: toDateKey(row.quoteDate), rate: row.valueBrl.toNumber() })));
}

export type UsdEntryInput = {
  /** Valor total em US$ (campo principal), como texto. */
  amountUsd?: string | null;
  /** Câmbio digitado, como texto. */
  exchangeRateBrl?: string | null;
};

export function hasUsdInput(input: UsdEntryInput) {
  return Boolean(input.amountUsd?.trim() || input.exchangeRateBrl?.trim());
}

/**
 * Valores em US$ de uma compra, venda ou saldo inicial. Com US$ ou câmbio
 * digitado, aplica as regras do preenchimento (US$ e R$: câmbio calculado; só
 * US$: R$ pelo câmbio da data); sem eles, é o fluxo antigo em reais e o US$ sai
 * estimado pelo câmbio da data. Sem câmbio nenhum, fica nulo e a leitura estima.
 * O valor em reais devolvido substitui o digitado quando ele vinha vazio.
 */
export async function resolveUsdValues(
  reader: Reader,
  input: UsdEntryInput & { occurredOn: string; quantity: Prisma.Decimal; amountBrl: Prisma.Decimal | null },
): Promise<{ values: UsdValues; amountBrl: Prisma.Decimal | null }> {
  const typedUsd = parsePositiveInput(input.amountUsd, 2, "o valor em US$");
  const typedRate = parsePositiveInput(input.exchangeRateBrl, 8, "o câmbio");
  const rateAt = await readRateLookup(reader, input.occurredOn);

  if (!typedUsd && !typedRate && !input.amountBrl) {
    throw new MonthEditError("Informe o valor da operação em US$.");
  }

  const resolution = resolveUsdEntry(
    {
      amountUsd: typedUsd?.toNumber() ?? null,
      amountBrl: input.amountBrl?.toNumber() ?? null,
      exchangeRate: typedRate?.toNumber() ?? null,
      occurredOn: input.occurredOn,
      quantity: input.quantity.toNumber(),
    },
    rateAt,
  );

  if (!resolution.ok) {
    // Fluxo antigo sem câmbio disponível: guarda só o valor em reais e a leitura estima.
    if (!typedUsd && !typedRate && input.amountBrl) {
      return { values: NO_USD_VALUES, amountBrl: input.amountBrl };
    }

    throw new MonthEditError(resolution.message);
  }

  return {
    values: {
      // Dois valores informados: guarda o US$ digitado, sem o arredondamento do cálculo.
      amountUsd: typedUsd && input.amountBrl ? typedUsd : new Prisma.Decimal(resolution.amountUsd.toFixed(2)),
      exchangeRateBrl: new Prisma.Decimal(resolution.exchangeRateBrl.toFixed(8)),
      amountUsdSource: resolution.amountUsdSource,
      exchangeRateSource: resolution.exchangeRateSource,
    },
    amountBrl: input.amountBrl ?? new Prisma.Decimal(resolution.amountBrl.toFixed(2)),
  };
}

function parsePositiveInput(raw: string | null | undefined, maxDecimals: number, field: string) {
  if (!raw?.trim()) {
    return null;
  }

  const value = parseDecimal(raw.trim());

  if (!value || !value.greaterThan(0) || value.decimalPlaces() > maxDecimals) {
    throw new MonthEditError(`Revise ${field}: maior que zero e com até ${maxDecimals} casas decimais.`);
  }

  return value;
}

export type UsdPreview =
  | {
      ok: true;
      /** Câmbio do dia (ou do dia útil anterior); nulo sem cotação. */
      dailyRate: number | null;
      amountUsd: number;
      amountBrl: number;
      exchangeRateBrl: number;
      amountUsdSource: UsdSource;
      exchangeRateSource: UsdSource;
      warnings: string[];
    }
  | { ok: false; message: string; dailyRate: number | null };

/**
 * Prévia do preenchimento antes de salvar (spec 113): o câmbio da data, o valor
 * em reais ou em US$ que sai dele, a origem de cada um e os avisos que não
 * bloqueiam. Só lê; a gravação refaz a conta.
 */
export async function previewUsdEntry(
  reader: Reader & { position: Pick<Prisma.TransactionClient["position"], "findFirst"> },
  input: UsdEntryInput & { positionId: string; monthId: string; occurredOn: string; quantity: string | null; amountBrl: string | null },
): Promise<UsdPreview> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn)) {
    return { ok: false, message: "Informe o dia da movimentação.", dailyRate: null };
  }

  const rateAt = await readRateLookup(reader, input.occurredOn);
  const dailyRate = rateAt(input.occurredOn);
  const quantity = parseDecimal(input.quantity?.trim() ?? "")?.toNumber() ?? 0;
  const resolution = resolveUsdEntry(
    {
      amountUsd: parseDecimal(input.amountUsd?.trim() ?? "")?.toNumber() ?? null,
      amountBrl: parseDecimal(input.amountBrl?.trim() ?? "")?.toNumber() ?? null,
      exchangeRate: parseDecimal(input.exchangeRateBrl?.trim() ?? "")?.toNumber() ?? null,
      occurredOn: input.occurredOn,
      quantity,
    },
    rateAt,
  );

  if (!resolution.ok) {
    return { ok: false, message: resolution.message, dailyRate };
  }

  const position = await reader.position.findFirst({
    where: { id: input.positionId, portfolioMonthId: input.monthId },
    select: { unitPriceBrl: true, exchangeRateBrl: true },
  });
  const referencePriceUsd =
    position?.unitPriceBrl && position.exchangeRateBrl && !position.exchangeRateBrl.isZero()
      ? position.unitPriceBrl.div(position.exchangeRateBrl).toNumber()
      : null;

  return {
    ok: true,
    dailyRate,
    amountUsd: resolution.amountUsd,
    amountBrl: resolution.amountBrl,
    exchangeRateBrl: resolution.exchangeRateBrl,
    amountUsdSource: resolution.amountUsdSource,
    exchangeRateSource: resolution.exchangeRateSource,
    warnings: usdEntryWarnings({
      entry: { amountUsd: resolution.amountUsd, exchangeRateBrl: resolution.exchangeRateBrl },
      rateAt,
      occurredOn: input.occurredOn,
      quantity,
      referencePriceUsd,
    }),
  };
}

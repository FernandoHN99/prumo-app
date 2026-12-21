import {
  Prisma,
  QuoteRefreshStatus,
  QuoteSymbolStatus,
  QuoteUpdateStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import { QUOTE_REFRESH_LOCK_KEY } from "@/lib/advisory-locks";
import { lockMonths } from "@/modules/portfolio/application/month-lock";
import type {
  HistoryReport,
  QuoteProvider,
  QuoteRunClaim,
  QuoteRunsRepository,
  QuoteSymbolEntry,
  SaveQuoteResultsInput,
  SymbolHistories,
} from "@/modules/quotes/application/ports/quote-sync";
import { fetchCurrentQuotes } from "@/modules/quotes/application/fetch-current-quotes";
import { loadSymbolHistory, type UsdRatesCache } from "@/modules/quotes/application/symbol-history";
import { addMonths, lastDayOf, toDateKey } from "@/modules/quotes/domain/calendar";
import {
  backoffUntil,
  isHistoryDue,
  isQuoteDue,
  MAX_HISTORIES_PER_RUN,
  MAX_QUOTES_PER_RUN,
  missingClosingMonths,
  type QuoteRunStatus,
} from "@/modules/quotes/domain/quote-sync";
import { quoteFailure, type QuoteProviderConfiguration, type QuoteRequest, type QuoteResult } from "@/modules/quotes/domain/quote-types";
import { describeProviderError } from "@/modules/quotes/infrastructure/http";

// Adaptadores do Prisma e dos provedores para as portas do job das cotações (spec 053, F2 da spec 142). O SQL é o
// mesmo de antes da F2; só mudou de lugar. O cliente é o sem escopo: o job trabalha sobre os símbolos de todos os
// usuários.

type Transaction = Prisma.TransactionClient;

export type QuoteFetcher = (requests: QuoteRequest[]) => Promise<QuoteResult[]>;
export type HistoryLoader = typeof loadSymbolHistory;

// O bloqueio consultivo (QUOTE_REFRESH_LOCK_KEY) serializa a reserva de uma execução e dura só a transação curta que
// cria a execução, o que funciona pelo pooler do Neon. Uma execução que continua RUNNING depois de 10 minutos foi
// interrompida.
const STALE_RUN_MS = 10 * 60 * 1000;

export class PrismaQuoteRunsRepository implements QuoteRunsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  claim({ now, today, currentMonth }: { now: Date; today: Date; currentMonth: Date }) {
    return claimRun(this.prisma, now, today, currentMonth);
  }

  async saveResults({ quoteSymbols, ...input }: SaveQuoteResultsInput) {
    await this.prisma.$transaction(
      (transaction) => saveResults(transaction, { ...input, registry: new Map(quoteSymbols.map((symbol) => [symbol.symbol, symbol])) }),
      { maxWait: 10_000, timeout: 60_000 },
    );
  }

  recordFailedRun(runId: string, results: QuoteResult[] | null, finishedAt: Date) {
    return recordFailedRun(this.prisma, runId, results, finishedAt);
  }

  async discardRun(runId: string) {
    await this.prisma.quoteRefreshRun.delete({ where: { id: runId } });
  }
}

/** Provedores de cotação: nunca lança; uma falha geral vira falha de cada símbolo pedido. */
export class FetcherQuoteProvider implements QuoteProvider {
  constructor(private readonly fetch: QuoteFetcher) {}

  static fromConfiguration(configuration: QuoteProviderConfiguration) {
    return new FetcherQuoteProvider((requests) => fetchCurrentQuotes(requests, configuration));
  }

  async fetchCurrent(requests: QuoteRequest[]) {
    if (requests.length === 0) {
      return [];
    }

    try {
      return await this.fetch(requests);
    } catch (error) {
      const described = describeProviderError(error);
      return requests.map((request) => quoteFailure(request.symbol, "provider", described.code, described.message));
    }
  }
}

export class PrismaSymbolHistories implements SymbolHistories {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly configuration: QuoteProviderConfiguration,
    private readonly loadHistory: HistoryLoader = loadSymbolHistory,
  ) {}

  sync(symbols: QuoteSymbolEntry[], { currentMonth, now }: { currentMonth: Date; now: Date }) {
    return syncHistories(this.prisma, symbols, { currentMonth, now, configuration: this.configuration, loadHistory: this.loadHistory });
  }
}

/**
 * Reserva a execução e escolhe os símbolos devidos, dentro do bloqueio: os
 * símbolos em uso (posições da competência mais recente de cada usuário) que
 * faltam no cadastro são cadastrados; dos cadastrados, entram os de cotação
 * vencida e os de histórico por carregar. Sem nada devido, não cria execução.
 */
async function claimRun(prisma: PrismaClient, now: Date, today: Date, currentMonth: Date): Promise<QuoteRunClaim> {
  return prisma.$transaction(
    async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${QUOTE_REFRESH_LOCK_KEY})`;
      await transaction.quoteRefreshRun.updateMany({
        where: { status: QuoteRefreshStatus.RUNNING, startedAt: { lt: new Date(now.getTime() - STALE_RUN_MS) } },
        data: {
          status: QuoteRefreshStatus.FAILED,
          finishedAt: now,
          errorMessage: "A execução foi interrompida antes de terminar.",
        },
      });

      const running = await transaction.quoteRefreshRun.findFirst({
        where: { status: QuoteRefreshStatus.RUNNING },
        select: { id: true },
      });

      if (running) {
        return { state: "busy" as const, runId: running.id };
      }

      const latestMonths = await transaction.portfolioMonth.findMany({
        distinct: ["userId"],
        orderBy: [{ userId: "asc" }, { referenceDate: "desc" }],
        select: { id: true, referenceDate: true },
      });
      const inUse = await symbolsInUse(
        transaction,
        latestMonths.map((month) => month.id),
      );
      const unregistered = await registerMissingSymbols(transaction, inUse);
      const registry = await transaction.quoteSymbol.findMany({
        where: { symbol: { in: inUse } },
        orderBy: [{ lastSuccessAt: { sort: "asc", nulls: "first" } }, { symbol: "asc" }],
      });
      const quoteSymbols = registry.filter((symbol) => isQuoteDue(symbol, now)).slice(0, MAX_QUOTES_PER_RUN);
      const historySymbols = registry
        .filter((symbol) => isHistoryDue(symbol, currentMonth, now))
        .slice(0, MAX_HISTORIES_PER_RUN);
      // Um símbolo sem cadastro possível só é relatado quando a execução já
      // vai acontecer, para não criar execuções de hora em hora só com ele.
      const reportUnregistered = quoteSymbols.length > 0 ? unregistered : [];

      if (quoteSymbols.length === 0 && historySymbols.length === 0) {
        return { state: "idle" as const };
      }

      const run = await transaction.quoteRefreshRun.create({
        data: { status: QuoteRefreshStatus.RUNNING, quoteDate: today, startedAt: now },
        select: { id: true },
      });

      return {
        state: "claimed" as const,
        runId: run.id,
        quoteSymbols,
        historySymbols,
        unregistered: reportUnregistered,
        currentMonthIds: latestMonths
          .filter((month) => month.referenceDate.getTime() === currentMonth.getTime())
          .map((month) => month.id),
      };
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}

async function symbolsInUse(transaction: Transaction, monthIds: string[]) {
  if (monthIds.length === 0) {
    return [];
  }

  const positions = await transaction.position.findMany({
    where: { portfolioMonthId: { in: monthIds }, asset: { quoteSymbol: { not: null } } },
    distinct: ["assetId"],
    select: { asset: { select: { quoteSymbol: true } } },
  });

  return [...new Set(positions.map((position) => position.asset.quoteSymbol!))].sort();
}

/**
 * Cadastra os símbolos em uso que faltam, como os de um backup restaurado, com
 * o tipo e a moeda da cotação mais recente e a moeda da CoinGecko do ativo mais
 * antigo. Devolve os que não têm cotação nenhuma para tirar o tipo.
 */
async function registerMissingSymbols(transaction: Transaction, inUse: string[]) {
  if (inUse.length === 0) {
    return [];
  }

  const known = new Set(
    (await transaction.quoteSymbol.findMany({ where: { symbol: { in: inUse } }, select: { symbol: true } })).map(
      (row) => row.symbol,
    ),
  );
  const missing = inUse.filter((symbol) => !known.has(symbol));

  if (missing.length === 0) {
    return [];
  }

  const [monthly, daily, assets] = await Promise.all([
    transaction.marketQuote.findMany({
      where: { symbol: { in: missing } },
      orderBy: { referenceDate: "desc" },
      select: { symbol: true, instrumentType: true, baseCurrency: true },
    }),
    transaction.dailyQuote.findMany({
      where: { symbol: { in: missing } },
      orderBy: { quoteDate: "desc" },
      select: { symbol: true, instrumentType: true, baseCurrency: true },
    }),
    transaction.asset.findMany({
      where: { quoteSymbol: { in: missing }, quoteProviderId: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { quoteSymbol: true, quoteProviderId: true },
    }),
  ]);
  const metadata = new Map<string, { instrumentType: string; baseCurrency: string }>();

  for (const quote of [...monthly, ...daily]) {
    if (!metadata.has(quote.symbol)) {
      metadata.set(quote.symbol, { instrumentType: quote.instrumentType, baseCurrency: quote.baseCurrency });
    }
  }

  const providerIds = new Map<string, string>();

  for (const asset of assets) {
    if (asset.quoteSymbol && asset.quoteProviderId && !providerIds.has(asset.quoteSymbol)) {
      providerIds.set(asset.quoteSymbol, asset.quoteProviderId);
    }
  }

  // O símbolo reservado TD identifica Tesouro mesmo depois de restaurar um
  // backup sem cotações. O provedor ainda confere o identificador na fonte.
  for (const symbol of missing) {
    if (symbol.startsWith("TD:") && providerIds.has(symbol) && !metadata.has(symbol)) {
      metadata.set(symbol, { instrumentType: "TESOURO", baseCurrency: "BRL" });
    }
  }

  const registrable = missing.filter((symbol) => metadata.has(symbol));

  if (registrable.length > 0) {
    await transaction.quoteSymbol.createMany({
      data: registrable.map((symbol) => ({
        symbol,
        ...metadata.get(symbol)!,
        providerId: providerIds.get(symbol) ?? null,
      })),
      skipDuplicates: true,
    });
  }

  return missing.filter((symbol) => !metadata.has(symbol));
}

async function saveResults(
  transaction: Transaction,
  {
    runId,
    completed,
    registry,
    currentMonthIds,
    currentMonth,
    today,
    fetchedAt,
    status,
    finishedAt,
  }: {
    runId: string;
    completed: QuoteResult[];
    registry: Map<string, QuoteSymbolEntry>;
    currentMonthIds: string[];
    currentMonth: Date;
    today: Date;
    fetchedAt: Date;
    status: QuoteRunStatus;
    finishedAt: Date;
  },
) {
  const successes = completed.flatMap((result) =>
    result.status === "SUCCESS" && registry.has(result.symbol)
      ? [{ ...registry.get(result.symbol)!, provider: result.provider, price: toPrice(result.valueBrl), quoteDay: result.quoteDate ?? toDateKey(today) }]
      : [],
  );
  const failures = completed.flatMap((result) => (result.status === "FAILED" ? [result] : []));

  await transaction.quoteRefreshResult.createMany({
    data: completed.map((result) => ({
      runId,
      symbol: result.symbol,
      provider: result.provider,
      status: result.status === "SUCCESS" ? QuoteUpdateStatus.SUCCESS : QuoteUpdateStatus.FAILED,
      valueBrl: result.status === "SUCCESS" ? toPrice(result.valueBrl) : null,
      errorCode: result.status === "FAILED" ? result.errorCode : null,
      errorMessage: result.status === "FAILED" ? result.errorMessage : null,
      fetchedAt,
    })),
  });

  if (successes.length > 0) {
    // Trava as competências antes de qualquer escrita de cotação: uma edição em andamento termina antes de a
    // reprecificação mexer nas posições, e a inclusão de um ticker novo (que grava a cotação do mês dentro da
    // trava do mês) não espera por esta transação em círculo (spec 117).
    if (currentMonthIds.length > 0) {
      await lockMonths(transaction, currentMonthIds);
    }

    const symbols = successes.map((success) => success.symbol);
    const prices = successes.map((success) => success.price.toString());

    // Guarda o dia do preço informado pela fonte, que pode ser anterior ao da
    // busca. Uma consulta no domingo não cria um pregão fictício no domingo.
    await transaction.$executeRaw`
      INSERT INTO "daily_quotes" (
        "id", "symbol", "quote_date", "instrument_type", "base_currency", "value_brl", "provider", "fetched_at", "run_id"
      )
      SELECT gen_random_uuid(), "s"."symbol", "s"."quote_day"::date, "s"."instrument_type", "s"."base_currency",
             "s"."price", "s"."provider", ${fetchedAt}, ${runId}::uuid
      FROM UNNEST(
        ${symbols}::text[],
        ${successes.map((success) => success.instrumentType)}::text[],
        ${successes.map((success) => success.baseCurrency)}::text[],
        ${prices}::numeric[],
        ${successes.map((success) => success.provider)}::text[],
        ${successes.map((success) => success.quoteDay)}::text[]
      ) AS "s"("symbol", "instrument_type", "base_currency", "price", "provider", "quote_day")
      ON CONFLICT ("symbol", "quote_date") DO UPDATE SET
        "instrument_type" = EXCLUDED."instrument_type",
        "base_currency" = EXCLUDED."base_currency",
        "value_brl" = EXCLUDED."value_brl",
        "provider" = EXCLUDED."provider",
        "fetched_at" = EXCLUDED."fetched_at",
        "run_id" = EXCLUDED."run_id"`;

    // A cotação buscada substitui as digitadas à mão naquele mês, de todos os
    // usuários (spec 028): elas valiam só enquanto a busca falhava.
    await transaction.manualQuote.deleteMany({ where: { referenceDate: currentMonth, symbol: { in: symbols } } });

    await transaction.quoteSymbol.updateMany({
      where: { symbol: { in: symbols } },
      data: {
        status: QuoteSymbolStatus.ACTIVE,
        lastAttemptAt: fetchedAt,
        lastSuccessAt: fetchedAt,
        failureCount: 0,
        lastErrorCode: null,
        lastErrorMessage: null,
        nextAttemptAt: null,
      },
    });

    if (currentMonthIds.length > 0) {
      await transaction.$executeRaw`
        INSERT INTO "market_quotes" (
          "id", "reference_date", "symbol", "instrument_type", "base_currency", "value_brl", "quote_date", "carried_from"
        )
        SELECT gen_random_uuid(), ${toDateKey(currentMonth)}::date, "s"."symbol", "s"."instrument_type", "s"."base_currency",
               "s"."price", "s"."quote_day"::date,
               CASE WHEN "s"."quote_day"::date < ${toDateKey(currentMonth)}::date
                    THEN date_trunc('month', "s"."quote_day"::date)::date ELSE NULL END
        FROM UNNEST(
          ${symbols}::text[],
          ${successes.map((success) => success.instrumentType)}::text[],
          ${successes.map((success) => success.baseCurrency)}::text[],
          ${prices}::numeric[],
          ${successes.map((success) => success.quoteDay)}::text[]
        ) AS "s"("symbol", "instrument_type", "base_currency", "price", "quote_day")
        ON CONFLICT ("reference_date", "symbol") DO UPDATE SET
          "value_brl" = EXCLUDED."value_brl",
          "quote_date" = EXCLUDED."quote_date",
          "carried_from" = EXCLUDED."carried_from"
        WHERE "market_quotes"."quote_date" IS NULL OR EXCLUDED."quote_date" >= "market_quotes"."quote_date"`;

      // Reprecifica as posições do mês corrente de cada usuário.
      await transaction.$executeRaw`
        UPDATE "positions" AS "p"
        SET "unit_price_brl" = "q"."value_brl",
            "total_brl" = ROUND("p"."quantity" * "q"."value_brl", 2),
            "updated_at" = ${fetchedAt}
        FROM "assets" AS "a", "market_quotes" AS "q"
        WHERE "a"."id" = "p"."asset_id"
          AND "a"."quote_symbol" = "q"."symbol"
          AND "q"."symbol" = ANY(${symbols}::text[])
          AND "q"."reference_date" = ${toDateKey(currentMonth)}::date
          AND "p"."portfolio_month_id" = ANY(${currentMonthIds}::uuid[])`;

      const usd = successes.find((success) => success.symbol === "USD");

      if (usd) {
        await transaction.position.updateMany({
          where: { portfolioMonthId: { in: currentMonthIds }, exchangeRateBrl: { not: null } },
          data: { exchangeRateBrl: usd.price },
        });
      }
    }
  }

  for (const failure of failures) {
    const symbol = registry.get(failure.symbol);

    if (!symbol) {
      continue;
    }

    const failureCount = symbol.failureCount + 1;
    await transaction.quoteSymbol.update({
      where: { symbol: failure.symbol },
      data: {
        status: QuoteSymbolStatus.ERROR,
        lastAttemptAt: fetchedAt,
        failureCount,
        lastErrorCode: failure.errorCode,
        lastErrorMessage: `${failure.provider}: ${failure.errorMessage}`.slice(0, 1000),
        nextAttemptAt: backoffUntil(fetchedAt, failureCount),
      },
    });
  }

  await transaction.quoteRefreshRun.update({
    where: { id: runId },
    data: {
      status,
      finishedAt,
      repricedMonth: currentMonthIds.length > 0 ? currentMonth : null,
      errorMessage:
        failures.length === 0 ? null : `${failures.length} de ${completed.length} cotações não foram atualizadas.`,
    },
  });
}

/**
 * Histórico de cada símbolo devido: só os meses sem fechamento conhecido. Sem
 * meses faltando, só registra a conferência, sem consultar provedor. A falha de
 * um símbolo fica no cadastro e não impede os outros.
 */
async function syncHistories(
  prisma: PrismaClient,
  symbols: QuoteSymbolEntry[],
  {
    currentMonth,
    now,
    configuration,
    loadHistory,
  }: { currentMonth: Date; now: Date; configuration: QuoteProviderConfiguration; loadHistory: HistoryLoader },
) {
  const reports: HistoryReport[] = [];
  const usdCache: UsdRatesCache = { rates: null };
  const previousMonth = addMonths(currentMonth, -1);

  for (const symbol of symbols) {
    try {
      const months = missingClosingMonths({
        currentMonth,
        syncedUntil: symbol.historySyncedUntil,
        closingDays: await closingDaysOf(prisma, symbol.symbol, currentMonth),
      });
      const result =
        months.length > 0
          ? await loadHistory(prisma, symbol, { months, currentMonth, now, configuration, usdCache })
          : null;

      await prisma.quoteSymbol.update({
        where: { symbol: symbol.symbol },
        data: { historySyncedUntil: previousMonth, historyAttemptedAt: now, historyError: null },
      });
      reports.push({
        symbol: symbol.symbol,
        status: result ? "SUCCESS" : "UP_TO_DATE",
        provider: result?.provider ?? null,
        months: result?.inserted ?? 0,
      });
    } catch (error) {
      const message = describeProviderError(error).message;
      await prisma.quoteSymbol
        .update({
          where: { symbol: symbol.symbol },
          data: { historyAttemptedAt: now, historyError: message.slice(0, 1000) },
        })
        .catch(() => undefined);
      reports.push({ symbol: symbol.symbol, status: "FAILED", provider: null, months: 0, message });
    }
  }

  return reports;
}

/** Dia mais recente com cotação própria de cada mês (AAAA-MM) da janela. */
async function closingDaysOf(prisma: PrismaClient, symbol: string, currentMonth: Date) {
  const from = addMonths(currentMonth, -48);
  const [daily, monthly] = await Promise.all([
    prisma.dailyQuote.findMany({
      where: { symbol, quoteDate: { gte: from, lt: currentMonth } },
      select: { quoteDate: true },
    }),
    prisma.marketQuote.findMany({
      where: { symbol, carriedFrom: null, referenceDate: { gte: from, lt: currentMonth } },
      select: { referenceDate: true, quoteDate: true },
    }),
  ]);
  const days = new Map<string, string>();
  const keep = (day: string) => {
    const month = day.slice(0, 7);
    const current = days.get(month);

    if (!current || day > current) {
      days.set(month, day);
    }
  };

  for (const quote of daily) {
    keep(toDateKey(quote.quoteDate));
  }

  // As importadas do Excel não têm dia: são o fechamento do mês.
  for (const quote of monthly) {
    keep(toDateKey(quote.quoteDate ?? lastDayOf(quote.referenceDate)));
  }

  return days;
}

// Encerra como falha uma execução cuja gravação não terminou. A transação
// principal foi desfeita, então os resultados são regravados aqui: cada símbolo
// consultado vira uma falha com o motivo, para o aviso indicar cada um.
async function recordFailedRun(
  prisma: PrismaClient,
  runId: string,
  results: QuoteResult[] | null,
  finishedAt: Date,
) {
  await prisma.$transaction(async (transaction) => {
    if (results && results.length > 0) {
      await transaction.quoteRefreshResult.createMany({
        skipDuplicates: true,
        data: results.map((result) => ({
          runId,
          symbol: result.symbol,
          provider: result.provider,
          status: QuoteUpdateStatus.FAILED,
          // Sem o valor: ele pode ter sido a causa da falha na gravação.
          valueBrl: null,
          errorCode: result.status === "FAILED" ? result.errorCode : "NOT_SAVED",
          errorMessage:
            result.status === "FAILED" ? result.errorMessage : "A cotação foi obtida, mas não pôde ser gravada.",
          fetchedAt: finishedAt,
        })),
      });
    }

    await transaction.quoteRefreshRun.update({
      where: { id: runId },
      data: {
        status: QuoteRefreshStatus.FAILED,
        finishedAt,
        errorMessage: results
          ? "As cotações foram consultadas, mas não puderam ser gravadas."
          : "Não foi possível consultar as cotações.",
      },
    });
  });
}

function toPrice(value: number) {
  return new Prisma.Decimal(value).toDecimalPlaces(8);
}

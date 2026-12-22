import { PortfolioMonthStatus, Prisma, type PrismaClient } from "@/generated/prisma/client";
import { runWithDomainEvents, type TrackAggregate } from "@/core/events/run-with-domain-events";
import type { UnitOfWork } from "@/core/unit-of-work";
import { MONTH_ROLLOVER_LOCK_KEY } from "@/lib/advisory-locks";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import { valueCdiPositions } from "@/modules/portfolio/application/cdi-positions";
import { lockMonths } from "@/modules/portfolio/application/month-lock";
import type {
  MonthPositionsRepository,
  MonthQuotesRepository,
  MonthRolloverRepositories,
  PortfolioMonthsRepository,
} from "@/modules/portfolio/application/ports/month-rollover";
import type { ClosingQuote } from "@/modules/portfolio/domain/month-closing";
import type { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";
import { lastDayOf, toDateKey } from "@/modules/quotes/domain/calendar";
import { MONTH_POSITION_SELECT, MonthPositionMapper, PORTFOLIO_MONTH_SELECT, PortfolioMonthMapper } from "@/modules/portfolio/infrastructure/prisma/portfolio-month-mapper";

// Adaptadores do Prisma para as portas da virada (spec 141, piloto da spec 142). O cliente recebido já está preso a um
// usuário (`scopedPrisma`): as tabelas da carteira recebem o filtro sozinhas, e as cotações compartilhadas passam sem
// ele (spec 051).

type Transaction = Prisma.TransactionClient;

export class PrismaPortfolioMonthsRepository implements PortfolioMonthsRepository {
  /** `track` entrega à unidade de trabalho o agregado gravado, para os eventos dele saírem depois do commit. */
  constructor(
    private readonly db: Transaction,
    private readonly track: TrackAggregate = () => {},
  ) {}

  async lockRollover() {
    await this.db.$executeRaw`SELECT pg_advisory_xact_lock(${MONTH_ROLLOVER_LOCK_KEY})`;
  }

  async lock(months: readonly PortfolioMonth[]) {
    await lockMonths(
      this.db,
      months.map((month) => month.id.toString()),
    );
  }

  async findLatest() {
    const row = await this.db.portfolioMonth.findFirst({ orderBy: { referenceDate: "desc" }, select: PORTFOLIO_MONTH_SELECT });
    return row ? PortfolioMonthMapper.toDomain(row) : null;
  }

  async findPendingAutoClose(currentMonth: Date) {
    const rows = await this.db.portfolioMonth.findMany({
      where: { status: PortfolioMonthStatus.DRAFT, closedAt: null, referenceDate: { lt: currentMonth } },
      orderBy: { referenceDate: "asc" },
      select: PORTFOLIO_MONTH_SELECT,
    });
    return rows.map(PortfolioMonthMapper.toDomain);
  }

  async findUnacknowledgedCreations() {
    const rows = await this.db.portfolioMonth.findMany({
      where: { autoCreatedAt: { not: null }, creationNoticeSeenAt: null },
      orderBy: { referenceDate: "asc" },
      select: PORTFOLIO_MONTH_SELECT,
    });
    return rows.map(PortfolioMonthMapper.toDomain);
  }

  async findById(id: string) {
    const row = await this.db.portfolioMonth.findFirst({ where: { id }, select: PORTFOLIO_MONTH_SELECT });
    return row ? PortfolioMonthMapper.toDomain(row) : null;
  }

  async loadPositions(month: PortfolioMonth) {
    const rows = await this.db.position.findMany({
      where: { portfolioMonthId: month.id.toString() },
      orderBy: { id: "asc" },
      select: MONTH_POSITION_SELECT,
    });
    month.loadPositions(rows.map(MonthPositionMapper.toDomain));
  }

  async create(month: PortfolioMonth) {
    await this.db.portfolioMonth.create({ data: { ...PortfolioMonthMapper.toCreate(month), userId: SCOPED_USER } });
    await this.savePositions(month);
    this.track(month);
  }

  async save(month: PortfolioMonth) {
    await this.db.portfolioMonth.updateMany({ where: { id: month.id.toString() }, data: PortfolioMonthMapper.toUpdate(month) });
    await this.savePositions(month);
    this.track(month);
  }

  /** Só a diferença da lista observada: as posições que entraram (com o rateio) e as que saíram. */
  private async savePositions(month: PortfolioMonth) {
    const monthId = month.id.toString();
    const added = month.positions.getNewItems();
    const removed = month.positions.getRemovedItems();

    if (removed.length > 0) {
      await this.db.position.deleteMany({ where: { portfolioMonthId: monthId, id: { in: removed.map((position) => position.id.toString()) } } });
    }

    if (added.length > 0) {
      await this.db.position.createMany({ data: added.map((position) => ({ ...MonthPositionMapper.toPrisma(position, monthId), userId: SCOPED_USER })) });
      const allocations = added.flatMap(MonthPositionMapper.allocationsToPrisma);

      if (allocations.length > 0) {
        await this.db.positionAllocation.createMany({ data: allocations.map((allocation) => ({ ...allocation, userId: SCOPED_USER })) });
      }
    }
  }

  async createFirst(month: Date) {
    const row = await this.db.portfolioMonth.create({
      data: { userId: SCOPED_USER, referenceDate: month, status: PortfolioMonthStatus.DRAFT },
      select: PORTFOLIO_MONTH_SELECT,
    });
    return PortfolioMonthMapper.toDomain(row);
  }

}

export class PrismaMonthPositionsRepository implements MonthPositionsRepository {
  constructor(private readonly db: Transaction) {}

  async quotedSymbols(month: PortfolioMonth) {
    const positions = await this.db.position.findMany({
      where: { portfolioMonthId: month.id.toString() },
      select: { exchangeRateBrl: true, asset: { select: { quoteSymbol: true } } },
    });
    const symbols = new Set(positions.map((position) => position.asset.quoteSymbol).filter((symbol): symbol is string => Boolean(symbol)));

    if (positions.some((position) => position.exchangeRateBrl !== null)) {
      symbols.add("USD");
    }

    return [...symbols].sort();
  }

  async valueIncome(month: PortfolioMonth, asOf: Date) {
    await valueCdiPositions(this.db, { where: { portfolioMonthId: month.id.toString() }, asOf: toDateKey(asOf) });
  }

  async reprice(month: PortfolioMonth, quotes: readonly ClosingQuote[]) {
    for (const quote of quotes) {
      const price = new Prisma.Decimal(quote.valueBrl);
      const positions = await this.db.position.findMany({
        where: { portfolioMonthId: month.id.toString(), asset: { quoteSymbol: quote.symbol } },
        select: { id: true, quantity: true },
      });

      for (const position of positions) {
        await this.db.position.update({
          where: { id: position.id },
          data: { unitPriceBrl: price, totalBrl: position.quantity.mul(price).toDecimalPlaces(2) },
        });
      }

      if (quote.symbol === "USD") {
        await this.db.position.updateMany({
          where: { portfolioMonthId: month.id.toString(), exchangeRateBrl: { not: null } },
          data: { exchangeRateBrl: price },
        });
      }
    }
  }
}

export class PrismaMonthQuotesRepository implements MonthQuotesRepository {
  constructor(private readonly db: Transaction) {}

  /**
   * As cotações do mês `month`, a partir das de `source` (spec 021): uma cotação do histórico diário dentro do mês novo
   * vale como a do mês (e reprecifica a posição); sem ela, repete a do mês anterior, marcada como repetida. As cotações
   * do mês são de todos (spec 051): só entram as dos símbolos das posições, as digitadas pelo usuário e o dólar.
   */
  async carryInto(source: PortfolioMonth, month: Date, today: Date, positionSymbols: readonly string[]) {
    const transaction = this.db;
    const [sharedQuotes, manualQuotes] = await Promise.all([
      transaction.marketQuote.findMany({
        where: { referenceDate: source.referenceDate },
        orderBy: { symbol: "asc" },
        select: { symbol: true, instrumentType: true, baseCurrency: true, valueBrl: true, quoteDate: true, carriedFrom: true },
      }),
      transaction.manualQuote.findMany({
        where: { referenceDate: source.referenceDate },
        orderBy: { symbol: "asc" },
        select: { symbol: true, instrumentType: true, baseCurrency: true, valueBrl: true },
      }),
    ]);

    const relevant = new Set([...positionSymbols, ...manualQuotes.map((quote) => quote.symbol), "USD"]);
    const sharedSymbols = new Set(sharedQuotes.map((quote) => quote.symbol));
    const sourceQuotes = [
      ...sharedQuotes.filter((quote) => relevant.has(quote.symbol)).map((quote) => ({ ...quote, manual: false })),
      ...manualQuotes
        .filter((quote) => !sharedSymbols.has(quote.symbol))
        .map((quote) => ({ ...quote, quoteDate: null, carriedFrom: null, manual: true })),
    ];
    const windowEnd = new Date(Math.min(lastDayOf(month).getTime(), today.getTime()));
    const dailyQuotes = await transaction.dailyQuote.findMany({
      where: { symbol: { in: [...relevant] }, quoteDate: { gte: month, lte: windowEnd } },
      orderBy: { quoteDate: "desc" },
      select: { symbol: true, quoteDate: true, valueBrl: true, instrumentType: true, baseCurrency: true },
    });
    const lastDaily = new Map<string, (typeof dailyQuotes)[number]>();

    for (const quote of dailyQuotes) {
      if (!lastDaily.has(quote.symbol)) {
        lastDaily.set(quote.symbol, quote);
      }
    }

    type MonthQuote = {
      instrumentType: string;
      baseCurrency: string;
      valueBrl: Prisma.Decimal;
      quoteDate: Date | null;
      carriedFrom: Date | null;
      fromHistory: boolean;
      /** Repetida de uma digitada à mão: continua só do usuário. */
      manual: boolean;
    };
    const quotes = new Map<string, MonthQuote>();

    for (const quote of sourceQuotes) {
      const daily = lastDaily.get(quote.symbol);
      quotes.set(
        quote.symbol,
        daily
          ? { ...quote, valueBrl: daily.valueBrl, quoteDate: daily.quoteDate, carriedFrom: null, fromHistory: true, manual: false }
          : // A repetida aponta para a competência que tem o valor próprio, mesmo depois de vários meses repetidos.
            { ...quote, carriedFrom: quote.manual ? null : (quote.carriedFrom ?? source.referenceDate), fromHistory: false },
      );
    }

    for (const [symbol, daily] of lastDaily) {
      if (!quotes.has(symbol)) {
        quotes.set(symbol, {
          instrumentType: daily.instrumentType,
          baseCurrency: daily.baseCurrency,
          valueBrl: daily.valueBrl,
          quoteDate: daily.quoteDate,
          carriedFrom: null,
          fromHistory: true,
          manual: false,
        });
      }
    }

    const shared = [...quotes].filter(([, quote]) => !quote.manual);
    const manual = [...quotes].filter(([, quote]) => quote.manual);

    // Outro usuário pode já ter criado as cotações do mês; as existentes ficam.
    if (shared.length > 0) {
      await transaction.marketQuote.createMany({
        data: shared.map(([symbol, quote]) => ({
          referenceDate: month,
          symbol,
          instrumentType: quote.instrumentType,
          baseCurrency: quote.baseCurrency,
          valueBrl: quote.valueBrl,
          quoteDate: quote.quoteDate,
          carriedFrom: quote.carriedFrom,
        })),
        skipDuplicates: true,
      });
    }

    if (manual.length > 0) {
      await transaction.manualQuote.createMany({
        data: manual.map(([symbol, quote]) => ({
          userId: SCOPED_USER,
          referenceDate: month,
          symbol,
          instrumentType: quote.instrumentType,
          baseCurrency: quote.baseCurrency,
          valueBrl: quote.valueBrl,
        })),
        skipDuplicates: true,
      });
    }

    return new Map([...quotes].map(([symbol, quote]) => [symbol, { valueBrl: quote.valueBrl, fromHistory: quote.fromHistory }]));
  }

  async dailyUpTo(symbols: readonly string[], day: Date) {
    if (symbols.length === 0) {
      return [];
    }

    // A mais recente de cada símbolo até o dia (DISTINCT ON pelo símbolo).
    const rows = await this.db.dailyQuote.findMany({
      where: { symbol: { in: [...symbols] }, quoteDate: { lte: day } },
      distinct: ["symbol"],
      orderBy: [{ symbol: "asc" }, { quoteDate: "desc" }],
      select: { symbol: true, quoteDate: true, valueBrl: true },
    });

    return rows.map((row) => ({ symbol: row.symbol, quoteDate: row.quoteDate, valueBrl: row.valueBrl.toString() }));
  }

  async manualSymbols(month: PortfolioMonth) {
    const rows = await this.db.manualQuote.findMany({ where: { referenceDate: month.referenceDate }, select: { symbol: true } });
    return rows.map((row) => row.symbol);
  }

  async recordClosing(month: PortfolioMonth, quotes: readonly ClosingQuote[]) {
    if (quotes.length === 0) {
      return;
    }

    const reference = toDateKey(month.referenceDate);
    // O tipo e a moeda vêm do cadastro de símbolos; um símbolo fora dele não cria cotação do mês (só reprecifica).
    const registry = await this.db.quoteSymbol.findMany({
      where: { symbol: { in: quotes.map((quote) => quote.symbol) } },
      select: { symbol: true, instrumentType: true, baseCurrency: true },
    });
    const known = new Map(registry.map((entry) => [entry.symbol, entry]));
    const rows = quotes.filter((quote) => known.has(quote.symbol));

    if (rows.length === 0) {
      return;
    }

    // Cotação de um dia anterior ao mês fica marcada como repetida, como no job (spec 053). Uma cotação do mês já
    // gravada com dia mais recente não é trocada.
    await this.db.$executeRaw`
      INSERT INTO "market_quotes" (
        "id", "reference_date", "symbol", "instrument_type", "base_currency", "value_brl", "quote_date", "carried_from"
      )
      SELECT gen_random_uuid(), ${reference}::date, "s"."symbol", "s"."instrument_type", "s"."base_currency",
             "s"."price", "s"."quote_day"::date,
             CASE WHEN "s"."quote_day"::date < ${reference}::date
                  THEN date_trunc('month', "s"."quote_day"::date)::date ELSE NULL END
      FROM UNNEST(
        ${rows.map((quote) => quote.symbol)}::text[],
        ${rows.map((quote) => known.get(quote.symbol)!.instrumentType)}::text[],
        ${rows.map((quote) => known.get(quote.symbol)!.baseCurrency)}::text[],
        ${rows.map((quote) => quote.valueBrl)}::numeric[],
        ${rows.map((quote) => toDateKey(quote.quoteDate))}::text[]
      ) AS "s"("symbol", "instrument_type", "base_currency", "price", "quote_day")
      ON CONFLICT ("reference_date", "symbol") DO UPDATE SET
        "value_brl" = EXCLUDED."value_brl",
        "quote_date" = EXCLUDED."quote_date",
        "carried_from" = EXCLUDED."carried_from"
      WHERE "market_quotes"."quote_date" IS NULL OR EXCLUDED."quote_date" >= "market_quotes"."quote_date"`;
  }
}

/** Unidade de trabalho da virada sobre uma transação do Prisma. */
export class PrismaMonthRolloverUnitOfWork implements UnitOfWork<MonthRolloverRepositories> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (repositories: MonthRolloverRepositories) => Promise<T>) {
    return runWithDomainEvents((track) =>
      this.prisma.$transaction(
        (transaction) =>
          work({
            months: new PrismaPortfolioMonthsRepository(transaction, track),
            positions: new PrismaMonthPositionsRepository(transaction),
            quotes: new PrismaMonthQuotesRepository(transaction),
          }),
        { maxWait: 10_000, timeout: 60_000 },
      ),
    );
  }
}

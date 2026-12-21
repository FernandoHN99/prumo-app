import { createHash } from "node:crypto";

import { PortfolioMonthStatus, PositionTransactionKind, Prisma, QuoteUpdateStatus, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { MONTH_ROLLOVER_LOCK_KEY } from "@/lib/advisory-locks";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import type { AssetState } from "@/modules/portfolio/domain/asset-attributes";
import { valueCdiPositions } from "@/modules/portfolio/application/cdi-positions";
import { lockMonths } from "@/modules/portfolio/application/month-lock";
import type {
  AllocationRow,
  CatalogRepository,
  ClonablePosition,
  CreatedEntities,
  EditableMonthsRepository,
  EditablePositionsRepository,
  IncomeValuation,
  MonthEditRepositories,
  MonthQuotesRepository,
  MonthSnapshot,
  MonthUndoRepository,
  MovementsRepository,
  MovementValues,
  NewAsset,
  NewPosition,
  NewTransaction,
  QuoteType,
  UndoEntry,
  UsdValuation,
} from "@/modules/portfolio/application/ports/month-editing";
import { consumeUndoEntry, readUndoEntry, saveUndoEntry } from "@/modules/portfolio/application/undo-store";
import { resolveUsdValues } from "@/modules/portfolio/application/usd-transactions";
import { readMonthQuoteValues } from "@/modules/quotes/application/month-quote-values";
import { addMonths } from "@/modules/quotes/domain/calendar";
import { runWithDomainEvents, type TrackAggregate } from "@/core/events/run-with-domain-events";
import { PrismaPortfolioMonthsRepository } from "@/modules/portfolio/infrastructure/prisma/prisma-month-rollover";

// Adaptadores do Prisma para as portas da edição da carteira (spec 142, F4). O cliente recebido está preso a um usuário
// (`scopedPrisma`): as tabelas da carteira recebem o filtro sozinhas; as cotações compartilhadas passam sem ele (spec 051).
// A fotografia, a restauração e a limpeza do desfazer são as mesmas de antes da F4.

type Transaction = Prisma.TransactionClient;

export class PrismaEditableMonthsRepository implements EditableMonthsRepository {
  constructor(private readonly db: Transaction) {}

  async lockRollover() {
    await this.db.$executeRaw`SELECT pg_advisory_xact_lock(${MONTH_ROLLOVER_LOCK_KEY})`;
  }

  async lock(monthIds: readonly string[]) {
    await lockMonths(this.db, monthIds);
  }

  async findById(id: string) {
    const month = await this.db.portfolioMonth.findUnique({ where: { id }, select: { id: true, referenceDate: true, status: true, closedAt: true } });
    return month ? { ...month, status: month.status === PortfolioMonthStatus.DRAFT ? ("DRAFT" as const) : ("REVIEWED" as const) } : null;
  }

  findLatest() {
    return this.db.portfolioMonth.findFirst({ orderBy: { referenceDate: "desc" }, select: { id: true, referenceDate: true } });
  }

  async setStatus(id: string, status: "DRAFT" | "REVIEWED", closedAt: Date | null) {
    await this.db.portfolioMonth.update({ where: { id }, data: { status, closedAt } });
  }

  async create(referenceDate: Date) {
    const month = await this.db.portfolioMonth.create({
      data: { userId: SCOPED_USER, referenceDate, status: PortfolioMonthStatus.DRAFT },
      select: { id: true },
    });
    return month.id;
  }
}

export class PrismaMonthUndoRepository implements MonthUndoRepository {
  constructor(private readonly db: Transaction) {}

  snapshot(month: { id: string; referenceDate: Date }): Promise<MonthSnapshot> {
    return readSnapshot(this.db, month);
  }

  fingerprint(snapshot: MonthSnapshot) {
    return fingerprint(snapshot as StoredSnapshot);
  }

  restore(month: { id: string; referenceDate: Date }, snapshot: MonthSnapshot) {
    return restoreSnapshot(this.db, month, snapshot as StoredSnapshot);
  }

  save(entry: UndoEntry) {
    return saveUndoEntry(this.db, entry);
  }

  read(token: string) {
    return readUndoEntry<UndoEntry>(this.db, token);
  }

  consume(token: string) {
    return consumeUndoEntry(this.db, token);
  }

  removeUnusedCreated(created: CreatedEntities) {
    return removeUnusedCreated(this.db, created);
  }

  async deleteMonth(month: { id: string; referenceDate: Date }) {
    await this.db.manualQuote.deleteMany({ where: { referenceDate: month.referenceDate } });
    await this.db.portfolioMonth.delete({ where: { id: month.id } });
  }
}

export class PrismaEditablePositionsRepository implements EditablePositionsRepository {
  constructor(private readonly db: Transaction) {}

  identities(monthId: string) {
    return this.db.position.findMany({ where: { portfolioMonthId: monthId }, select: { accountId: true, assetId: true } });
  }

  findInMonth(positionId: string, monthId: string) {
    return this.db.position.findFirst({
      where: { id: positionId, portfolioMonthId: monthId },
      select: {
        id: true,
        assetId: true,
        openingQuantity: true,
        calculationStartDate: true,
        allocations: { select: { assetClass: true, subclass: true, duration: true } },
      },
    });
  }

  async create({ monthId, ...position }: NewPosition) {
    const created = await this.db.position.create({
      data: { ...position, userId: SCOPED_USER, portfolioMonthId: monthId },
      select: { id: true },
    });
    return created.id;
  }

  async setStrategy(positionId: string, strategy: string | null) {
    await this.db.position.update({ where: { id: positionId }, data: { strategy } });
  }

  async setAllocations(positionId: string, allocations: readonly AllocationRow[]) {
    await this.db.positionAllocation.deleteMany({ where: { positionId } });
    if (allocations.length > 0) {
      await this.db.positionAllocation.createMany({
        data: allocations.map((allocation) => ({ ...allocation, userId: SCOPED_USER, positionId })),
      });
    }
  }

  async deleteInMonth(positionId: string, monthId: string) {
    return (await this.db.position.deleteMany({ where: { id: positionId, portfolioMonthId: monthId } })).count;
  }

  async setCalculationStart(positionId: string, start: Date | null) {
    await this.db.position.update({ where: { id: positionId }, data: { calculationStartDate: start } });
  }

  withQuoteSymbol(monthId: string, symbol: string) {
    return this.db.position.findMany({ where: { portfolioMonthId: monthId, asset: { quoteSymbol: symbol } }, select: { id: true, quantity: true } });
  }

  async reprice(positionId: string, unitPriceBrl: Prisma.Decimal, totalBrl: Prisma.Decimal) {
    await this.db.position.update({ where: { id: positionId }, data: { unitPriceBrl, totalBrl } });
  }

  async setExchangeRate(monthId: string, rate: Prisma.Decimal) {
    await this.db.position.updateMany({ where: { portfolioMonthId: monthId, exchangeRateBrl: { not: null } }, data: { exchangeRateBrl: rate } });
  }

  clonable(monthId: string): Promise<ClonablePosition[]> {
    // Posições zeradas, como um título liquidado (spec 059), ficam no mês.
    return this.db.position.findMany({
      where: { portfolioMonthId: monthId, quantity: { gt: 0 } },
      select: {
        accountId: true,
        assetId: true,
        quantity: true,
        unitPriceBrl: true,
        exchangeRateBrl: true,
        totalBrl: true,
        strategy: true,
        asset: { select: { quoteSymbol: true, autoIncome: true } },
        allocations: { select: { assetClass: true, subclass: true, duration: true, weight: true, ratePercent: true } },
      },
    });
  }

  async createTransaction({ positionId, ...transaction }: NewTransaction) {
    await this.db.positionTransaction.create({
      data: { ...transaction, kind: transaction.kind as PositionTransactionKind, userId: SCOPED_USER, positionId },
    });
  }

  countTransactionsWithNotePrefix(positionId: string, prefix: string) {
    return this.db.positionTransaction.count({ where: { positionId, note: { startsWith: prefix } } });
  }

  countManualIncome(positionId: string, autoIncomeNote: string) {
    return this.db.positionTransaction.count({
      where: {
        positionId,
        kind: PositionTransactionKind.INCOME,
        // Sem observação também conta: no SQL, NOT LIKE de nulo não é verdadeiro.
        OR: [{ note: null }, { NOT: { note: { startsWith: autoIncomeNote } } }],
      },
    });
  }

  async deleteAutoIncome(positionId: string, autoIncomeNote: string) {
    await this.db.positionTransaction.deleteMany({
      where: { positionId, kind: PositionTransactionKind.INCOME, note: { startsWith: autoIncomeNote } },
    });
  }

  incomeState(positionId: string) {
    return this.db.position.findUniqueOrThrow({ where: { id: positionId }, select: { calculatedIncomeBrl: true, incomeCalculatedThrough: true } });
  }

  async clearIncomeCalculation(positionId: string) {
    await this.db.position.update({
      where: { id: positionId },
      data: { calculationStartDate: null, calculatedIncomeBrl: 0, incomeCalculatedThrough: null, incomeCalculationError: null },
    });
  }
}

export class PrismaCatalogRepository implements CatalogRepository {
  constructor(private readonly db: Transaction) {}

  async findAccount(id: string) {
    const account = await this.db.account.findUnique({ where: { id }, select: { id: true, institution: { select: { name: true } } } });
    return account ? { id: account.id, institutionName: account.institution.name } : null;
  }

  findInstitution(id: string) {
    return this.db.institution.findUnique({ where: { id }, select: { id: true, name: true } });
  }

  findInstitutionByKey(normalizedName: string) {
    return this.db.institution.findFirst({ where: { normalizedName }, select: { name: true } });
  }

  createInstitution(name: string, normalizedName: string) {
    return this.db.institution.create({ data: { userId: SCOPED_USER, name, normalizedName }, select: { id: true, name: true } });
  }

  async accountNames(institutionId: string) {
    return (await this.db.account.findMany({ where: { institutionId }, select: { name: true } })).map((account) => account.name);
  }

  async createAccount(institutionId: string, name: string) {
    return (await this.db.account.create({ data: { userId: SCOPED_USER, institutionId, name }, select: { id: true } })).id;
  }

  findAsset(id: string) {
    return this.db.asset.findUnique({ where: { id }, select: { id: true, quoteSymbol: true } });
  }

  findAssetByKey(normalizedKey: string) {
    return this.db.asset.findFirst({ where: { normalizedKey }, select: { name: true } });
  }

  async providerIdOf(symbol: string) {
    const asset = await this.db.asset.findFirst({
      where: { quoteSymbol: symbol, quoteProviderId: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { quoteProviderId: true },
    });
    return asset?.quoteProviderId ?? null;
  }

  async createAsset(asset: NewAsset) {
    return (await this.db.asset.create({ data: { ...asset, userId: SCOPED_USER }, select: { id: true } })).id;
  }

  incomeInfo(assetId: string) {
    return this.db.asset.findUniqueOrThrow({
      where: { id: assetId },
      select: { autoIncome: true, quoteSymbol: true, assetType: true, baseCurrency: true, name: true, cashAccount: true },
    });
  }

  async appliedOn(assetId: string) {
    return (await this.db.asset.findUnique({ where: { id: assetId }, select: { appliedOn: true } }))?.appliedOn ?? null;
  }

  currencyOf(assetId: string) {
    return this.db.asset.findUnique({ where: { id: assetId }, select: { baseCurrency: true, quoteSymbol: true } });
  }

  assetForAttributes(assetId: string) {
    return this.db.asset.findUnique({
      where: { id: assetId },
      select: {
        id: true,
        name: true,
        normalizedKey: true,
        liquidity: true,
        maturityDate: true,
        quoteSymbol: true,
        cashAccount: true,
        autoIncome: true,
        assetType: true,
        baseCurrency: true,
      },
    });
  }

  async keyOwner(normalizedKey: string) {
    return (await this.db.asset.findFirst({ where: { normalizedKey }, select: { id: true } }))?.id ?? null;
  }

  async updateAttributes(assetId: string, data: Omit<AssetState, "id">) {
    await this.db.asset.updateMany({ where: { id: assetId }, data });
  }
}

export class PrismaEditingQuotesRepository implements MonthQuotesRepository {
  constructor(private readonly db: Transaction) {}

  monthValues(referenceDate: Date, symbols?: string[]) {
    return readMonthQuoteValues(this.db, referenceDate, symbols);
  }

  async storedType(symbol: string) {
    return (
      (await this.db.marketQuote.findFirst({ where: { symbol }, orderBy: { referenceDate: "desc" }, select: { instrumentType: true, baseCurrency: true } })) ??
      (await this.db.dailyQuote.findFirst({ where: { symbol }, orderBy: { quoteDate: "desc" }, select: { instrumentType: true, baseCurrency: true } }))
    );
  }

  async referenceType(symbol: string) {
    return (
      (await this.db.marketQuote.findFirst({ where: { symbol }, orderBy: { referenceDate: "desc" }, select: { instrumentType: true, baseCurrency: true } })) ??
      (await this.db.manualQuote.findFirst({ where: { symbol }, orderBy: { referenceDate: "desc" }, select: { instrumentType: true, baseCurrency: true } }))
    );
  }

  async lastFailed(symbols: readonly string[], referenceDate: Date) {
    const results = await this.db.quoteRefreshResult.findMany({
      where: { symbol: { in: [...symbols] }, run: { quoteDate: { gte: referenceDate, lt: addMonths(referenceDate, 1) } } },
      orderBy: [{ fetchedAt: "desc" }, { id: "desc" }],
      distinct: ["symbol"],
      select: { symbol: true, status: true },
    });
    return new Set(results.filter((result) => result.status === QuoteUpdateStatus.FAILED).map((result) => result.symbol));
  }

  async createShared(quote: QuoteType & { referenceDate: Date; symbol: string; valueBrl: Prisma.Decimal; quoteDate: Date | null }) {
    await this.db.marketQuote.createMany({ data: [quote], skipDuplicates: true });
  }

  async saveManual(quote: QuoteType & { referenceDate: Date; symbol: string; valueBrl: Prisma.Decimal }) {
    const existing = await this.db.manualQuote.findFirst({ where: { referenceDate: quote.referenceDate, symbol: quote.symbol }, select: { id: true } });

    if (existing) {
      await this.db.manualQuote.update({ where: { id: existing.id }, data: { valueBrl: quote.valueBrl } });
    } else {
      await this.db.manualQuote.create({ data: { ...quote, userId: SCOPED_USER } });
    }
  }

  async registerSymbol(symbol: string, type: QuoteType, providerId: string | null) {
    await this.db.quoteSymbol.createMany({ data: [{ symbol, ...type, providerId }], skipDuplicates: true });
  }

  async createDailyIfMissing(quote: QuoteType & { symbol: string; quoteDate: Date; valueBrl: Prisma.Decimal; provider: string; fetchedAt: Date }) {
    const existing = await this.db.dailyQuote.findUnique({ where: { symbol_quoteDate: { symbol: quote.symbol, quoteDate: quote.quoteDate } }, select: { id: true } });

    if (existing) {
      return null;
    }

    return (await this.db.dailyQuote.create({ data: quote, select: { id: true } })).id;
  }

  carry(source: Date, target: Date) {
    return carryMonthQuotes(this.db, source, target);
  }
}

export class PrismaIncomeValuation implements IncomeValuation {
  constructor(private readonly db: Transaction) {}

  value(where: { monthId: string } | { positionId: string }, asOf?: string) {
    return valueCdiPositions(this.db, {
      where: "monthId" in where ? { portfolioMonthId: where.monthId } : { id: where.positionId },
      ...(asOf ? { asOf } : {}),
    });
  }
}

export class PrismaMovementsRepository implements MovementsRepository {
  constructor(private readonly db: Transaction) {}

  findPosition(monthId: string, positionId: string) {
    return this.db.position.findFirst({
      where: { id: positionId, portfolioMonthId: monthId },
      select: {
        id: true,
        accountId: true,
        assetId: true,
        quantity: true,
        unitPriceBrl: true,
        totalBrl: true,
        calculationStartDate: true,
        asset: { select: { quoteSymbol: true, baseCurrency: true, name: true, autoIncome: true } },
      },
    });
  }

  findInMonth(monthId: string, transactionId: string) {
    return this.db.positionTransaction.findFirst({
      where: { id: transactionId, position: { portfolioMonthId: monthId } },
      select: {
        id: true,
        kind: true,
        positionId: true,
        transferId: true,
        occurredOn: true,
        quantity: true,
        amountBrl: true,
        amountUsd: true,
        exchangeRateBrl: true,
        amountUsdSource: true,
        exchangeRateSource: true,
      },
    });
  }

  async update(transactionId: string, values: MovementValues) {
    await this.db.positionTransaction.update({ where: { id: transactionId }, data: { ...values, kind: values.kind as PositionTransactionKind } });
  }

  legs(transferId: string, monthId: string) {
    return this.db.positionTransaction.findMany({
      where: { transferId, position: { portfolioMonthId: monthId } },
      select: { id: true, positionId: true },
    });
  }

  async deleteMany(transactionIds: readonly string[]) {
    await this.db.positionTransaction.deleteMany({ where: { id: { in: [...transactionIds] } } });
  }

  async existsLater(accountId: string, assetId: string, referenceDate: Date) {
    const later = await this.db.position.findFirst({
      where: { accountId, assetId, portfolioMonth: { referenceDate: { gt: referenceDate } } },
      select: { id: true },
    });
    return later !== null;
  }

  async quantityInputs(positionId: string) {
    const position = await this.db.position.findUniqueOrThrow({
      where: { id: positionId },
      select: {
        openingQuantity: true,
        calculatedIncomeBrl: true,
        asset: { select: { quoteSymbol: true } },
        transactions: { select: { kind: true, quantity: true, amountBrl: true } },
      },
    });
    return {
      openingQuantity: position.openingQuantity,
      calculatedIncomeBrl: position.calculatedIncomeBrl,
      quoted: Boolean(position.asset.quoteSymbol),
      transactions: position.transactions,
    };
  }

  pricing(positionId: string) {
    return this.db.position.findUniqueOrThrow({
      where: { id: positionId },
      select: { unitPriceBrl: true, calculationStartDate: true, asset: { select: { quoteSymbol: true, autoIncome: true } } },
    });
  }

  async setQuantity(positionId: string, quantity: Prisma.Decimal, totalBrl: Prisma.Decimal) {
    await this.db.position.update({ where: { id: positionId }, data: { quantity, totalBrl } });
  }

  async totalOf(positionId: string) {
    return (await this.db.position.findUniqueOrThrow({ where: { id: positionId }, select: { totalBrl: true } })).totalBrl;
  }
}

export class PrismaUsdValuation implements UsdValuation {
  constructor(private readonly db: Transaction) {}

  resolve(input: Parameters<UsdValuation["resolve"]>[0]) {
    return resolveUsdValues(this.db, input);
  }
}

export function monthEditRepositories(db: Transaction, track: TrackAggregate = () => {}): MonthEditRepositories {
  return {
    months: new PrismaEditableMonthsRepository(db),
    portfolioMonths: new PrismaPortfolioMonthsRepository(db, track),
    undo: new PrismaMonthUndoRepository(db),
    positions: new PrismaEditablePositionsRepository(db),
    catalog: new PrismaCatalogRepository(db),
    quotes: new PrismaEditingQuotesRepository(db),
    income: new PrismaIncomeValuation(db),
    usd: new PrismaUsdValuation(db),
    movements: new PrismaMovementsRepository(db),
  };
}

/** Unidade de trabalho da edição sobre uma transação do Prisma, já presa ao usuário. */
export class PrismaMonthEditUnitOfWork implements UnitOfWork<MonthEditRepositories> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (repositories: MonthEditRepositories) => Promise<T>) {
    return runWithDomainEvents((track) =>
      this.prisma.$transaction((transaction) => work(monthEditRepositories(transaction, track)), { maxWait: 10_000, timeout: 60_000 }),
    );
  }
}

type SnapshotPosition = {
  id: string;
  accountId: string;
  assetId: string;
  quantity: Prisma.Decimal;
  openingQuantity: Prisma.Decimal;
  calculationStartDate: Date | null;
  calculatedIncomeBrl: Prisma.Decimal;
  incomeCalculatedThrough: Date | null;
  incomeCalculationError: string | null;
  unitPriceBrl: Prisma.Decimal | null;
  exchangeRateBrl: Prisma.Decimal | null;
  totalBrl: Prisma.Decimal;
  strategy: string | null;
  allocations: {
    id: string;
    assetClass: string;
    subclass: string;
    duration: string;
    weight: Prisma.Decimal;
    ratePercent: Prisma.Decimal | null;
  }[];
};

/** Cotação digitada à mão pelo usuário (spec 051); as compartilhadas ficam fora. */
type SnapshotQuote = {
  id: string;
  symbol: string;
  instrumentType: string;
  baseCurrency: string;
  valueBrl: Prisma.Decimal;
};

/** Movimentação registrada no mês (spec 056), que volta junto no desfazer. */
type SnapshotTransaction = {
  id: string;
  positionId: string;
  kind: PositionTransactionKind;
  occurredOn: Date;
  quantity: Prisma.Decimal;
  unitPriceBrl: Prisma.Decimal | null;
  amountBrl: Prisma.Decimal;
  note: string | null;
  transferId: string | null;
  createdAt: Date;
};

type StoredSnapshot = { positions: SnapshotPosition[]; quotes: SnapshotQuote[]; transactions: SnapshotTransaction[] };

async function readSnapshot(
  transaction: Transaction,
  month: { id: string; referenceDate: Date },
): Promise<StoredSnapshot> {
  const [positions, quotes] = await Promise.all([
    transaction.position.findMany({
      where: { portfolioMonthId: month.id },
      orderBy: { id: "asc" },
      select: {
        id: true,
        accountId: true,
        assetId: true,
        quantity: true,
        openingQuantity: true,
        calculationStartDate: true,
        calculatedIncomeBrl: true,
        incomeCalculatedThrough: true,
        incomeCalculationError: true,
        unitPriceBrl: true,
        exchangeRateBrl: true,
        totalBrl: true,
        strategy: true,
        allocations: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            assetClass: true,
            subclass: true,
            duration: true,
            weight: true,
            ratePercent: true,
          },
        },
      },
    }),
    transaction.manualQuote.findMany({
      where: { referenceDate: month.referenceDate },
      orderBy: { symbol: "asc" },
      select: { id: true, symbol: true, instrumentType: true, baseCurrency: true, valueBrl: true },
    }),
  ]);
  const transactions = await transaction.positionTransaction.findMany({
    where: { position: { portfolioMonthId: month.id } },
    orderBy: { id: "asc" },
    select: {
      id: true,
      positionId: true,
      kind: true,
      occurredOn: true,
      quantity: true,
      unitPriceBrl: true,
      amountBrl: true,
      note: true,
      transferId: true,
      createdAt: true,
    },
  });

  return { positions, quotes, transactions };
}

async function restoreSnapshot(
  transaction: Transaction,
  month: { id: string; referenceDate: Date },
  snapshot: StoredSnapshot,
) {
  const keepPositionIds = snapshot.positions.map((position) => position.id);
  await transaction.position.deleteMany({
    where: { portfolioMonthId: month.id, id: { notIn: keepPositionIds } },
  });

  for (const { allocations, ...position } of snapshot.positions) {
    await transaction.position.upsert({
      where: { id: position.id },
      create: { ...position, userId: SCOPED_USER, portfolioMonthId: month.id },
      update: {
        quantity: position.quantity,
        openingQuantity: position.openingQuantity,
        calculationStartDate: position.calculationStartDate,
        calculatedIncomeBrl: position.calculatedIncomeBrl,
        incomeCalculatedThrough: position.incomeCalculatedThrough,
        incomeCalculationError: position.incomeCalculationError,
        unitPriceBrl: position.unitPriceBrl,
        exchangeRateBrl: position.exchangeRateBrl,
        totalBrl: position.totalBrl,
        strategy: position.strategy,
      },
    });
    await transaction.positionAllocation.deleteMany({ where: { positionId: position.id } });

    if (allocations.length > 0) {
      await transaction.positionAllocation.createMany({
        data: allocations.map((allocation) => ({ ...allocation, userId: SCOPED_USER, positionId: position.id })),
      });
    }
  }

  // Só as cotações digitadas pelo usuário voltam; as compartilhadas não são
  // dele para desfazer (spec 051).
  const keepQuoteIds = snapshot.quotes.map((quote) => quote.id);
  await transaction.manualQuote.deleteMany({
    where: { referenceDate: month.referenceDate, id: { notIn: keepQuoteIds } },
  });

  for (const quote of snapshot.quotes) {
    await transaction.manualQuote.upsert({
      where: { id: quote.id },
      create: { ...quote, userId: SCOPED_USER, referenceDate: month.referenceDate },
      update: { valueBrl: quote.valueBrl },
    });
  }

  // As movimentações do mês voltam como estavam (spec 056); as de posições
  // apagadas acima já saíram junto com elas.
  const keepTransactionIds = snapshot.transactions.map((entry) => entry.id);
  await transaction.positionTransaction.deleteMany({
    where: { position: { portfolioMonthId: month.id }, id: { notIn: keepTransactionIds } },
  });

  for (const entry of snapshot.transactions) {
    const { id, ...data } = entry;
    await transaction.positionTransaction.upsert({
      where: { id },
      create: { id, ...data, userId: SCOPED_USER },
      update: data,
    });
  }
}

/**
 * Remove, no desfazer, os cadastros criados por uma inclusão que ficaram sem
 * uso depois de restaurar a competência. Um cadastro usado em outro lugar
 * nesse meio-tempo é mantido.
 */
async function removeUnusedCreated(transaction: Transaction, created: CreatedEntities) {
  if (created.assetIds.length > 0) {
    await transaction.asset.deleteMany({ where: { id: { in: created.assetIds }, positions: { none: {} } } });
  }

  if (created.dailyQuoteIds.length > 0) {
    const daily = await transaction.dailyQuote.findMany({
      where: { id: { in: created.dailyQuoteIds } },
      select: { id: true, symbol: true },
    });
    // O histórico diário é de todos (spec 051): fica se o ativo de qualquer
    // usuário usa o símbolo. A consulta crua passa por cima do escopo.
    const symbols = daily.map((entry) => entry.symbol);
    const inUse = new Set(
      symbols.length > 0
        ? (
            await transaction.$queryRaw<{ quote_symbol: string }[]>`
              SELECT DISTINCT "quote_symbol" FROM "assets" WHERE "quote_symbol" = ANY(${symbols})
            `
          ).map((row) => row.quote_symbol)
        : [],
    );
    const removable = daily.filter((entry) => !inUse.has(entry.symbol)).map((entry) => entry.id);

    if (removable.length > 0) {
      await transaction.dailyQuote.deleteMany({ where: { id: { in: removable } } });
    }
  }

  if (created.accountIds.length > 0) {
    await transaction.account.deleteMany({ where: { id: { in: created.accountIds }, positions: { none: {} } } });
  }

  if (created.institutionIds.length > 0) {
    await transaction.institution.deleteMany({
      where: { id: { in: created.institutionIds }, accounts: { none: {} } },
    });
  }
}

/**
 * Repete as cotações de um mês no seguinte, marcadas como repetidas, como na
 * virada automática (spec 021). As compartilhadas só entram se o mês ainda não
 * as tiver, porque outro usuário pode tê-las criado (spec 051); uma digitada à
 * mão sem compartilhada correspondente é repetida como digitada do usuário.
 */
async function carryMonthQuotes(transaction: Transaction, source: Date, target: Date) {
  const [shared, manual] = await Promise.all([
    transaction.marketQuote.findMany({
      where: { referenceDate: source },
      select: { symbol: true, instrumentType: true, baseCurrency: true, valueBrl: true, quoteDate: true, carriedFrom: true },
    }),
    transaction.manualQuote.findMany({
      where: { referenceDate: source },
      select: { symbol: true, instrumentType: true, baseCurrency: true, valueBrl: true },
    }),
  ]);

  if (shared.length > 0) {
    await transaction.marketQuote.createMany({
      data: shared.map((quote) => ({ ...quote, referenceDate: target, carriedFrom: quote.carriedFrom ?? source })),
      skipDuplicates: true,
    });
  }

  const sharedSymbols = new Set(shared.map((quote) => quote.symbol));
  const manualOnly = manual.filter((quote) => !sharedSymbols.has(quote.symbol));

  if (manualOnly.length > 0) {
    await transaction.manualQuote.createMany({
      data: manualOnly.map((quote) => ({ ...quote, userId: SCOPED_USER, referenceDate: target })),
      skipDuplicates: true,
    });
  }
}

function fingerprint(snapshot: StoredSnapshot) {
  return createHash("sha256")
    .update(
      JSON.stringify(snapshot, (_key, value: unknown) => (value instanceof Prisma.Decimal ? value.toString() : value)),
    )
    .digest("hex");
}

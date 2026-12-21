import { Decimal } from "@/core/decimal";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { PortfolioMonthsRepository } from "@/modules/portfolio/application/ports/month-rollover";
import { MonthPosition } from "@/modules/portfolio/domain/month-position";
import { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";
import type { UnitOfWork } from "@/core/unit-of-work";
import type {
  AllocationRow,
  EditableMonth,
  MonthEditRepositories,
  MonthSnapshot,
  NewPosition,
  NewTransaction,
  UndoEntry,
} from "@/modules/portfolio/application/ports/month-editing";
import type { MonthQuoteValue } from "@/modules/quotes/application/month-quote-values";

// Repositórios em memória da edição da carteira (spec 142, F4), para os testes unitários dos casos de uso. Guardam o
// estado em arrays simples. O que os testes não usam lança, para um uso novo não passar em silêncio.

export type MemoryPosition = NewPosition & { id: string; allocations: AllocationRow[] };

export class InMemoryMonthEditStore {
  months: EditableMonth[] = [];
  positions: MemoryPosition[] = [];
  transactions: NewTransaction[] = [];
  accounts: { id: string; institutionName: string }[] = [];
  assets: { id: string; quoteSymbol: string | null; baseCurrency: string; name: string }[] = [];
  quotes = new Map<string, MonthQuoteValue>();
  manual: { referenceDate: Date; symbol: string; valueBrl: Decimal }[] = [];
  failed = new Set<string>();
  undo = new Map<string, UndoEntry>();
  carried: { source: Date; target: Date }[] = [];
  private sequence = 0;

  id(prefix: string) {
    this.sequence += 1;
    return `${prefix}-${this.sequence}`;
  }

  addMonth(referenceDate: string, status: "DRAFT" | "REVIEWED" = "DRAFT") {
    const month: EditableMonth = { id: this.id("month"), referenceDate: new Date(`${referenceDate}T00:00:00.000Z`), status, closedAt: null };
    this.months.push(month);
    return month;
  }

  addPosition(position: Omit<MemoryPosition, "id" | "allocations"> & { allocations?: AllocationRow[] }) {
    const created = { ...position, id: this.id("position"), allocations: position.allocations ?? [] };
    this.positions.push(created);
    return created;
  }

  quote(symbol: string, value: string, extra: Partial<MonthQuoteValue> = {}) {
    this.quotes.set(symbol, {
      symbol,
      instrumentType: "ETF",
      baseCurrency: "USD",
      valueBrl: new Decimal(value),
      quoteDate: null,
      carriedFrom: null,
      manual: false,
      ...extra,
    });
  }
}

const unused = (name: string) => () => {
  throw new Error(`${name} não é usado neste teste.`);
};

export class InMemoryMonthEditUnitOfWork implements UnitOfWork<MonthEditRepositories> {
  constructor(readonly store = new InMemoryMonthEditStore()) {}

  async run<T>(work: (repositories: MonthEditRepositories) => Promise<T>) {
    // Transação: em falha, o estado volta ao de antes. `Decimal` não muda depois de criado, então cópias rasas bastam.
    const store = this.store;
    const before = {
      months: store.months.map((month) => ({ ...month })),
      positions: store.positions.map((position) => ({ ...position, allocations: [...position.allocations] })),
      transactions: [...store.transactions],
      quotes: new Map(store.quotes),
      manual: [...store.manual],
      undo: new Map(store.undo),
      carried: [...store.carried],
    };

    try {
      return await work(this.repositories());
    } catch (error) {
      for (const month of before.months) {
        Object.assign(store.months.find((entry) => entry.id === month.id) ?? month, month);
      }
      store.months = store.months.filter((month) => before.months.some((entry) => entry.id === month.id));
      Object.assign(store, { positions: before.positions, transactions: before.transactions, quotes: before.quotes, manual: before.manual, undo: before.undo, carried: before.carried });
      throw error;
    }
  }

  /** O mês como agregado sobre os mesmos arrays (spec 142, F7). */
  private portfolioMonths(): PortfolioMonthsRepository {
    const store = this.store;
    const restore = (month: EditableMonth) =>
      PortfolioMonth.restore(
        { ownerId: "user-1", referenceDate: month.referenceDate, status: month.status, closedAt: month.closedAt, autoCreatedAt: null, creationNoticeSeenAt: null },
        new UniqueEntityId(month.id),
      );
    const write = (month: PortfolioMonth) => {
      for (const position of month.positions.getNewItems()) {
        store.positions.push({
          id: position.id.toString(),
          monthId: month.id.toString(),
          accountId: position.accountId,
          assetId: position.assetId,
          quantity: position.quantity,
          openingQuantity: position.openingQuantity,
          calculationStartDate: position.calculationStartDate,
          unitPriceBrl: position.unitPriceBrl,
          exchangeRateBrl: position.exchangeRateBrl,
          totalBrl: position.totalBrl,
          strategy: position.strategy,
          allocations: [...position.allocations],
        });
      }
    };

    return {
      lockRollover: async () => undefined,
      lock: async () => undefined,
      findLatest: unused("portfolioMonths.findLatest"),
      findPendingAutoClose: unused("portfolioMonths.findPendingAutoClose"),
      findUnacknowledgedCreations: unused("portfolioMonths.findUnacknowledgedCreations"),
      createFirst: unused("portfolioMonths.createFirst"),
      findById: async (id) => {
        const month = store.months.find((entry) => entry.id === id);
        return month ? restore(month) : null;
      },
      loadPositions: async (month) => {
        month.loadPositions(
          store.positions
            .filter((position) => position.monthId === month.id.toString())
            .map(({ id, allocations, ...position }) =>
              MonthPosition.create(
                {
                  ...position,
                  openingQuantity: position.openingQuantity ?? position.quantity,
                  calculationStartDate: position.calculationStartDate ?? null,
                  allocations,
                  asset: { quoteSymbol: store.assets.find((asset) => asset.id === position.assetId)?.quoteSymbol ?? null, autoIncome: false },
                },
                new UniqueEntityId(id),
              ),
            ),
        );
      },
      create: async (month) => {
        store.months.push({ id: month.id.toString(), referenceDate: month.referenceDate, status: month.status, closedAt: month.closedAt });
        write(month);
      },
      save: async (month) => {
        const stored = store.months.find((entry) => entry.id === month.id.toString())!;
        stored.status = month.status;
        stored.closedAt = month.closedAt;
        write(month);
      },
    };
  }

  private repositories(): MonthEditRepositories {
    const store = this.store;

    return {
      portfolioMonths: this.portfolioMonths(),
      months: {
        lockRollover: async () => undefined,
        lock: async () => undefined,
        findById: async (id) => store.months.find((month) => month.id === id) ?? null,
        findLatest: async () => [...store.months].sort((left, right) => right.referenceDate.getTime() - left.referenceDate.getTime())[0] ?? null,
        setStatus: async (id, status, closedAt) => {
          const month = store.months.find((entry) => entry.id === id)!;
          month.status = status;
          month.closedAt = closedAt;
        },
        create: async (referenceDate) => {
          const month: EditableMonth = { id: store.id("month"), referenceDate, status: "DRAFT", closedAt: null };
          store.months.push(month);
          return month.id;
        },
      },
      undo: {
        snapshot: async (month) => ({
          positions: store.positions.filter((position) => position.monthId === month.id).map((position) => ({ ...position, allocations: [...position.allocations] })),
        }),
        fingerprint: (snapshot: MonthSnapshot) => JSON.stringify(snapshot),
        restore: async (month, snapshot) => {
          store.positions = [...store.positions.filter((position) => position.monthId !== month.id), ...(snapshot as { positions: MemoryPosition[] }).positions];
        },
        save: async (entry) => {
          const token = store.id("undo");
          store.undo.set(token, entry);
          return token;
        },
        read: async (token) => store.undo.get(token) ?? null,
        consume: async (token) => store.undo.delete(token),
        removeUnusedCreated: async () => undefined,
        deleteMonth: async (month) => {
          store.months = store.months.filter((entry) => entry.id !== month.id);
          store.positions = store.positions.filter((position) => position.monthId !== month.id);
        },
      },
      positions: {
        identities: async (monthId) => store.positions.filter((position) => position.monthId === monthId),
        findInMonth: async (positionId, monthId) => {
          const position = store.positions.find((entry) => entry.id === positionId && entry.monthId === monthId);
          return position
            ? { id: position.id, assetId: position.assetId, openingQuantity: position.openingQuantity ?? new Decimal(0), calculationStartDate: position.calculationStartDate ?? null, allocations: position.allocations }
            : null;
        },
        create: async (position) => store.addPosition(position).id,
        setStrategy: async (positionId, strategy) => {
          store.positions.find((position) => position.id === positionId)!.strategy = strategy;
        },
        setAllocations: async (positionId, allocations) => {
          store.positions.find((position) => position.id === positionId)!.allocations = [...allocations];
        },
        deleteInMonth: async (positionId, monthId) => {
          const before = store.positions.length;
          store.positions = store.positions.filter((position) => !(position.id === positionId && position.monthId === monthId));
          return before - store.positions.length;
        },
        setCalculationStart: async (positionId, start) => {
          store.positions.find((position) => position.id === positionId)!.calculationStartDate = start;
        },
        withQuoteSymbol: async (monthId, symbol) =>
          store.positions.filter((position) => position.monthId === monthId && store.assets.find((asset) => asset.id === position.assetId)?.quoteSymbol === symbol),
        reprice: async (positionId, unitPriceBrl, totalBrl) => {
          Object.assign(store.positions.find((position) => position.id === positionId)!, { unitPriceBrl, totalBrl });
        },
        setExchangeRate: async (monthId, rate) => {
          for (const position of store.positions.filter((entry) => entry.monthId === monthId && entry.exchangeRateBrl !== null)) {
            position.exchangeRateBrl = rate;
          }
        },
        clonable: async (monthId) =>
          store.positions
            .filter((position) => position.monthId === monthId && position.quantity.greaterThan(0))
            .map((position) => ({
              accountId: position.accountId,
              assetId: position.assetId,
              quantity: position.quantity,
              unitPriceBrl: position.unitPriceBrl,
              exchangeRateBrl: position.exchangeRateBrl,
              totalBrl: position.totalBrl,
              strategy: position.strategy,
              asset: { quoteSymbol: store.assets.find((asset) => asset.id === position.assetId)?.quoteSymbol ?? null, autoIncome: false },
              allocations: position.allocations,
            })),
        createTransaction: async (transaction) => {
          store.transactions.push(transaction);
        },
        countTransactionsWithNotePrefix: async () => 0,
        countManualIncome: async () => 0,
        deleteAutoIncome: async () => undefined,
        incomeState: unused("incomeState"),
        clearIncomeCalculation: unused("clearIncomeCalculation"),
      },
      catalog: {
        findAccount: async (id) => store.accounts.find((account) => account.id === id) ?? null,
        findInstitution: unused("findInstitution"),
        findInstitutionByKey: unused("findInstitutionByKey"),
        createInstitution: unused("createInstitution"),
        accountNames: unused("accountNames"),
        createAccount: unused("createAccount"),
        findAsset: async (id) => store.assets.find((asset) => asset.id === id) ?? null,
        findAssetByKey: async () => null,
        providerIdOf: async () => null,
        createAsset: unused("createAsset"),
        incomeInfo: async (assetId) => {
          const asset = store.assets.find((entry) => entry.id === assetId)!;
          return { autoIncome: false, quoteSymbol: asset.quoteSymbol, assetType: null, baseCurrency: asset.baseCurrency, name: asset.name, cashAccount: false };
        },
        appliedOn: async () => null,
        currencyOf: async (assetId) => store.assets.find((asset) => asset.id === assetId) ?? null,
        assetForAttributes: unused("assetForAttributes"),
        keyOwner: async () => null,
        updateAttributes: unused("updateAttributes"),
      },
      quotes: {
        monthValues: async (_referenceDate, symbols) =>
          new Map([...store.quotes].filter(([symbol]) => !symbols || symbols.includes(symbol))),
        storedType: async () => null,
        referenceType: async (symbol) => (store.quotes.has(symbol) ? { instrumentType: "ETF", baseCurrency: "USD" } : null),
        lastFailed: async (symbols) => new Set(symbols.filter((symbol) => store.failed.has(symbol))),
        createShared: unused("createShared"),
        saveManual: async (quote) => {
          store.manual = store.manual.filter((entry) => entry.symbol !== quote.symbol);
          store.manual.push(quote);
        },
        registerSymbol: unused("registerSymbol"),
        createDailyIfMissing: unused("createDailyIfMissing"),
        carry: async (source, target) => {
          store.carried.push({ source, target });
        },
      },
      income: { value: async () => [] },
      movements: {
        findPosition: unused("movements.findPosition"),
        findInMonth: unused("movements.findInMonth"),
        update: unused("movements.update"),
        legs: unused("movements.legs"),
        deleteMany: unused("movements.deleteMany"),
        existsLater: unused("movements.existsLater"),
        quantityInputs: unused("movements.quantityInputs"),
        pricing: unused("movements.pricing"),
        setQuantity: unused("movements.setQuantity"),
        totalOf: unused("movements.totalOf"),
      },
      usd: { resolve: async (input) => ({ values: { amountUsd: null, exchangeRateBrl: null, amountUsdSource: null, exchangeRateSource: null }, amountBrl: input.amountBrl }) },
    };
  }
}

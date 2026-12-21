import type { UnitOfWork } from "@/core/unit-of-work";
import type {
  MonthPositionsRepository,
  MonthQuotesRepository,
  MonthRolloverRepositories,
  PortfolioMonthsRepository,
} from "@/modules/portfolio/application/ports/month-rollover";
import type { ClosingQuote, DailyQuoteRow } from "@/modules/portfolio/domain/month-closing";
import { PortfolioMonth, type PortfolioMonthProps } from "@/modules/portfolio/domain/portfolio-month";
import { toDateKey } from "@/modules/quotes/domain/calendar";

// Repositórios em memória da virada (spec 142): os testes unitários do caso de uso rodam sem banco, como no
// `node-nest-forum-api`. Guardam o estado em arrays simples, que os testes leem direto.

export type MemoryPosition = {
  monthId: string;
  symbol: string | null;
  quantity: number;
  unitPrice: number | null;
  total: number;
  exchangeRate: number | null;
};

export class InMemoryMonthRolloverStore {
  months: PortfolioMonthProps[] = [];
  positions: MemoryPosition[] = [];
  daily: DailyQuoteRow[] = [];
  /** Cotações digitadas à mão, por mês (AAAA-MM-DD do dia 1). */
  manual: { month: string; symbol: string }[] = [];
  /** Cotações do mês gravadas no fechamento. */
  monthQuotes: { month: string; symbol: string; quoteDate: string; valueBrl: string }[] = [];
  /** Datas (exclusivas) até onde o rendimento automático foi calculado, por mês. */
  incomeValuedUntil = new Map<string, string>();
  private sequence = 0;

  nextId() {
    this.sequence += 1;
    return `month-${this.sequence}`;
  }

  addMonth(referenceDate: string, overrides: Partial<PortfolioMonthProps> = {}) {
    const props: PortfolioMonthProps = {
      id: this.nextId(),
      referenceDate: new Date(`${referenceDate}T00:00:00.000Z`),
      status: "DRAFT",
      closedAt: null,
      autoCreatedAt: null,
      creationNoticeSeenAt: null,
      ...overrides,
    };
    this.months.push(props);
    return props;
  }

  month(referenceDate: string) {
    return this.months.find((month) => toDateKey(month.referenceDate) === referenceDate);
  }

  positionsOf(referenceDate: string) {
    const month = this.month(referenceDate);
    return this.positions.filter((position) => position.monthId === month?.id);
  }
}

class InMemoryPortfolioMonthsRepository implements PortfolioMonthsRepository {
  constructor(private readonly store: InMemoryMonthRolloverStore) {}

  async lockRollover() {}

  async lock() {}

  async findLatest() {
    const latest = [...this.store.months].sort((left, right) => right.referenceDate.getTime() - left.referenceDate.getTime())[0];
    return latest ? PortfolioMonth.restore(latest) : null;
  }

  async findPendingAutoClose(currentMonth: Date) {
    return this.store.months
      .filter((month) => month.status === "DRAFT" && month.closedAt === null && month.referenceDate < currentMonth)
      .map((month) => PortfolioMonth.restore(month));
  }

  async findUnacknowledgedCreations() {
    return this.store.months
      .filter((month) => month.autoCreatedAt !== null && month.creationNoticeSeenAt === null)
      .sort((left, right) => left.referenceDate.getTime() - right.referenceDate.getTime())
      .map((month) => PortfolioMonth.restore(month));
  }

  async findById(id: string) {
    const month = this.store.months.find((entry) => entry.id === id);
    return month ? PortfolioMonth.restore(month) : null;
  }

  async save(month: PortfolioMonth) {
    const stored = this.store.months.find((entry) => entry.id === month.id);

    if (stored) {
      stored.status = month.status;
      stored.closedAt = month.closedAt;
      stored.creationNoticeSeenAt = month.creationNoticeSeenAt;
    }
  }

  async createFirst(month: Date) {
    return PortfolioMonth.restore(this.store.addMonth(toDateKey(month)));
  }

  async createFrom(source: PortfolioMonth, month: Date, { automatic, at }: { today: Date; automatic: boolean; at: Date }) {
    const created = this.store.addMonth(toDateKey(month), { autoCreatedAt: automatic ? at : null });
    const copied = this.store.positions.filter((position) => position.monthId === source.id && position.quantity > 0);
    this.store.positions.push(...copied.map((position) => ({ ...position, monthId: created.id })));

    return {
      month: PortfolioMonth.restore(created),
      view: {
        month: toDateKey(month).slice(0, 7),
        sourceMonth: toDateKey(source.referenceDate).slice(0, 7),
        positions: copied.length,
        quotesFromHistory: [],
        carriedQuotes: [],
      },
    };
  }
}

class InMemoryMonthPositionsRepository implements MonthPositionsRepository {
  constructor(private readonly store: InMemoryMonthRolloverStore) {}

  async quotedSymbols(month: PortfolioMonth) {
    const positions = this.store.positions.filter((position) => position.monthId === month.id);
    const symbols = new Set(positions.map((position) => position.symbol).filter((symbol): symbol is string => symbol !== null));

    if (positions.some((position) => position.exchangeRate !== null)) {
      symbols.add("USD");
    }

    return [...symbols].sort();
  }

  async valueIncome(month: PortfolioMonth, asOf: Date) {
    this.store.incomeValuedUntil.set(toDateKey(month.referenceDate), toDateKey(asOf));
  }

  async reprice(month: PortfolioMonth, quotes: readonly ClosingQuote[]) {
    for (const quote of quotes) {
      const price = Number(quote.valueBrl);

      for (const position of this.store.positions.filter((entry) => entry.monthId === month.id)) {
        if (position.symbol === quote.symbol) {
          position.unitPrice = price;
          position.total = Math.round(position.quantity * price * 100) / 100;
        }

        if (quote.symbol === "USD" && position.exchangeRate !== null) {
          position.exchangeRate = price;
        }
      }
    }
  }
}

class InMemoryMonthQuotesRepository implements MonthQuotesRepository {
  constructor(private readonly store: InMemoryMonthRolloverStore) {}

  async dailyUpTo(symbols: readonly string[], day: Date) {
    return this.store.daily.filter((row) => symbols.includes(row.symbol) && row.quoteDate <= day);
  }

  async manualSymbols(month: PortfolioMonth) {
    return this.store.manual.filter((entry) => entry.month === toDateKey(month.referenceDate)).map((entry) => entry.symbol);
  }

  async recordClosing(month: PortfolioMonth, quotes: readonly ClosingQuote[]) {
    const reference = toDateKey(month.referenceDate);

    for (const quote of quotes) {
      this.store.monthQuotes = this.store.monthQuotes.filter((entry) => !(entry.month === reference && entry.symbol === quote.symbol));
      this.store.monthQuotes.push({ month: reference, symbol: quote.symbol, quoteDate: toDateKey(quote.quoteDate), valueBrl: quote.valueBrl });
    }
  }
}

export class InMemoryMonthRolloverUnitOfWork implements UnitOfWork<MonthRolloverRepositories> {
  constructor(readonly store = new InMemoryMonthRolloverStore()) {}

  run<T>(work: (repositories: MonthRolloverRepositories) => Promise<T>) {
    return work({
      months: new InMemoryPortfolioMonthsRepository(this.store),
      positions: new InMemoryMonthPositionsRepository(this.store),
      quotes: new InMemoryMonthQuotesRepository(this.store),
    });
  }
}

export function day(value: string) {
  return new Date(`${value}T00:00:00.000Z`);
}

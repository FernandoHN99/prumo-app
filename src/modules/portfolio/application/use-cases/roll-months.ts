import type { Clock } from "@/core/clock";
import { right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { UseCaseError } from "@/core/use-case-error";
import type { MonthRolloverRepositories } from "@/modules/portfolio/application/ports/month-rollover";
import { monthsToCreate, pickClosingQuotes } from "@/modules/portfolio/domain/month-closing";
import type { ClosedMonthView, GeneratedMonthView, MonthRolloverOutcome } from "@/modules/portfolio/domain/month-rollover";
import type { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";
import { calendarDay, monthOf, toDateKey } from "@/modules/quotes/domain/calendar";

const toMonthParam = (month: Date) => toDateKey(month).slice(0, 7);

export type RollMonthsRequest = {
  /** Criação sem pedido do usuário (job, abertura do app): o app avisa até ele dar OK (D4 da spec 141). */
  automatic: boolean;
};

export type RollMonthsResult =
  | { state: "started"; month: string }
  | { state: "up-to-date"; latestMonth: string; closed: ClosedMonthView[] }
  | { state: "created"; months: GeneratedMonthView[]; closed: ClosedMonthView[] };

/**
 * Virada de mês automática (spec 141): fecha cada mês encerrado que nunca foi fechado, com o rendimento até o fim do
 * mês e a última cotação até o último dia (D1), e cria os meses que faltam até o corrente, cada um a partir do
 * anterior já fechado. Um mês reaberto à mão não é fechado (D2). Idempotente: rodar de novo não encontra nada.
 *
 * O mesmo caso de uso serve ao job (sem sessão), à abertura do app e ao MCP: o usuário vem da fábrica.
 */
export class RollMonthsUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<MonthRolloverRepositories>,
    private readonly clock: Clock,
  ) {}

  async execute({ automatic }: RollMonthsRequest): Promise<Either<UseCaseError, RollMonthsResult>> {
    const now = this.clock.now();
    const today = calendarDay(now);
    const currentMonth = monthOf(today);

    const result = await this.unitOfWork.run(async (repositories): Promise<RollMonthsResult> => {
      const { months } = repositories;
      await months.lockRollover();
      const latest = await months.findLatest();

      if (!latest) {
        const first = await months.createFirst(currentMonth);
        return { state: "started", month: toMonthParam(first.referenceDate) };
      }

      const pending = (await months.findPendingAutoClose(currentMonth)).filter((month) => month.isPendingAutoClose(currentMonth));
      const missing = monthsToCreate(latest.referenceDate, currentMonth);
      await months.lock([...pending, latest]);

      const closed: ClosedMonthView[] = [];

      // Fecha antes de copiar: o mês novo nasce do fechamento do anterior.
      for (const month of sortByDate(pending)) {
        closed.push(await this.close(repositories, month, now));
      }

      const created: GeneratedMonthView[] = [];
      let source = (await months.findById(latest.id.toString())) ?? latest;

      for (const target of missing) {
        const generated = await this.openNext(repositories, source, target, { today, autoCreatedAt: automatic ? now : null });
        const isCurrent = target.getTime() === currentMonth.getTime();
        created.push({ ...generated.view, isCurrent });

        // Um mês do meio, criado depois de encerrado (job parado por mais de um mês), já fecha também.
        if (!isCurrent) {
          closed.push(await this.close(repositories, generated.month, now));
        }

        source = generated.month;
      }

      return created.length > 0
        ? { state: "created", months: created, closed }
        : { state: "up-to-date", latestMonth: toMonthParam(latest.referenceDate), closed };
    });

    return right(result);
  }

  /**
   * Abre `target` a partir de `source` (spec 021): a origem fecha o rendimento automático até o dia 1 do mês novo
   * (spec 060), as cotações do mês novo saem das da origem e do histórico, e o agregado leva as posições.
   */
  private async openNext(
    { months, positions, quotes }: MonthRolloverRepositories,
    source: PortfolioMonth,
    target: Date,
    { today, autoCreatedAt }: { today: Date; autoCreatedAt: Date | null },
  ): Promise<OpenedMonth> {
    await positions.valueIncome(source, target);
    await months.loadPositions(source);

    const carried = source.positions.getItems().filter((position) => position.carriesOver);
    const symbols = [...new Set(carried.map((position) => position.quoteSymbol).filter((symbol): symbol is string => Boolean(symbol)))].sort((a, b) =>
      a.localeCompare(b),
    );
    const monthQuotes = await quotes.carryInto(source, target, today, symbols);
    const usd = monthQuotes.get("USD");

    const month = source.openNext(target, {
      autoCreatedAt,
      pricing: (position) => {
        const quote = position.quoteSymbol ? monthQuotes.get(position.quoteSymbol) : undefined;
        return { price: quote?.fromHistory ? quote.valueBrl : null, usdRate: usd?.fromHistory ? usd.valueBrl : null };
      },
    });
    await months.create(month);

    return {
      month,
      view: {
        month: toMonthParam(target),
        sourceMonth: toMonthParam(source.referenceDate),
        positions: month.positions.getItems().length,
        quotesFromHistory: symbols.filter((symbol) => monthQuotes.get(symbol)?.fromHistory),
        carriedQuotes: symbols.filter((symbol) => monthQuotes.has(symbol) && !monthQuotes.get(symbol)?.fromHistory),
      },
    };
  }

  /** Fecha um mês pelo último dia (D1): rendimento até o fim do mês e a última cotação até o último dia. */
  private async close({ months, positions, quotes }: MonthRolloverRepositories, month: PortfolioMonth, now: Date) {
    await positions.valueIncome(month, month.nextMonthStart);

    const symbols = await positions.quotedSymbols(month);
    const manual = new Set(await quotes.manualSymbols(month));
    const priced = symbols.filter((symbol) => !manual.has(symbol));
    const closing = [...pickClosingQuotes(await quotes.dailyUpTo(priced, month.lastDay), month.lastDay).values()];

    if (closing.length > 0) {
      await quotes.recordClosing(month, closing);
      await positions.reprice(month, closing);
    }

    month.close(now, "automatic");
    await months.save(month);

    const repriced = new Set(closing.map((quote) => quote.symbol));

    return {
      month: toMonthParam(month.referenceDate),
      closingDay: toDateKey(month.lastDay),
      repriced: [...repriced].sort(),
      kept: symbols.filter((symbol) => !repriced.has(symbol)).sort(),
    } satisfies ClosedMonthView;
  }
}

/** Um mês aberto a partir de outro, com o resumo que a tela e o job mostram. */
type OpenedMonth = { month: PortfolioMonth; view: Omit<GeneratedMonthView, "isCurrent"> };

function sortByDate(months: readonly PortfolioMonth[]) {
  return [...months].sort((left, right) => left.referenceDate.getTime() - right.referenceDate.getTime());
}

/** O resultado no formato que a tela, o MCP e o job já conhecem (`MonthRolloverOutcome`). */
export function toRolloverOutcome(result: RollMonthsResult): MonthRolloverOutcome {
  return result.state === "started"
    ? result
    : result.state === "created"
      ? { state: "created", months: result.months, closed: result.closed }
      : { state: "up-to-date", latestMonth: result.latestMonth, closed: result.closed };
}

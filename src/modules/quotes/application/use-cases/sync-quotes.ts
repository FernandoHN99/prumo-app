import type { Clock } from "@/core/clock";
import { right, type Either } from "@/core/either";
import type { UseCaseError } from "@/core/use-case-error";
import type { CdiReport } from "@/modules/portfolio/application/cdi-positions";
import type { AccountRollover } from "@/modules/portfolio/application/month-rollover-job";
import type {
  HistoryReport,
  QuoteJobSteps,
  QuoteProvider,
  QuoteRunsRepository,
  SymbolHistories,
} from "@/modules/quotes/application/ports/quote-sync";
import type { SelicSyncReport } from "@/modules/quotes/application/selic-reference";
import { calendarDay, monthOf, toDateKey } from "@/modules/quotes/domain/calendar";
import { completeResults, runStatus, type QuoteRunStatus } from "@/modules/quotes/domain/quote-sync";
import { quoteFailure, type QuoteRequest, type QuoteResult } from "@/modules/quotes/domain/quote-types";

export type QuoteSyncOutcome =
  | { state: "idle"; selic?: SelicSyncReport; cdi?: CdiReport; rollover?: AccountRollover[] }
  | { state: "busy"; runId: string }
  | {
      state: "done";
      runId: string;
      status: QuoteRunStatus;
      succeeded: string[];
      failed: { symbol: string; errorCode: string; errorMessage: string }[];
      histories: HistoryReport[];
      /** Meta Selic informativa, com cadência própria de 24 horas (spec 064). */
      selic?: SelicSyncReport;
      /** Rendimento automático (spec 079): CDI buscado e posições recalculadas. */
      cdi?: CdiReport;
      /** Virada automática de cada conta (spec 141). */
      rollover?: AccountRollover[];
    }
  | { state: "unavailable"; message: string };

/**
 * Job agendado das cotações (spec 053, caso de uso desde a F2 da spec 142). Uma execução:
 * 1. vira o mês de cada conta (spec 141), para a reprecificação já alcançar o mês novo;
 * 2. reserva a vez e escolhe os símbolos devidos de todas as carteiras;
 * 3. busca as cotações atuais fora de qualquer transação e grava tudo numa transação só;
 * 4. completa o histórico dos símbolos devidos, a meta Selic e o CDI.
 * Rodar de novo só encontra os símbolos em dia. O relógio anda durante a execução: as gravações levam a hora real.
 */
export class SyncQuotesUseCase {
  constructor(
    private readonly runs: QuoteRunsRepository,
    private readonly provider: QuoteProvider,
    private readonly histories: SymbolHistories,
    private readonly steps: QuoteJobSteps,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<Either<UseCaseError, QuoteSyncOutcome>> {
    const now = this.clock.now();
    const today = calendarDay(now);
    const currentMonth = monthOf(today);

    const rollover = await this.steps.rollMonths(now);
    const claim = await this.runs.claim({ now, today, currentMonth });
    await this.steps.pruneUndo();

    if (claim.state === "idle") {
      return right({ state: "idle", selic: await this.steps.syncSelic(now), cdi: await this.steps.syncCdi(now), rollover });
    }

    if (claim.state === "busy") {
      return right(claim);
    }

    let outcome: Extract<QuoteSyncOutcome, { state: "done" }> = {
      state: "done",
      runId: claim.runId,
      status: "FAILED",
      succeeded: [],
      failed: [],
      histories: [],
      rollover,
    };

    if (claim.quoteSymbols.length > 0 || claim.unregistered.length > 0) {
      let results: QuoteResult[] | null = null;

      // Os resultados ficam fora do try: se a gravação falhar, cada símbolo consultado ainda aparece como falha.
      try {
        const requests = claim.quoteSymbols.map(
          (symbol): QuoteRequest => ({
            symbol: symbol.symbol,
            instrumentType: symbol.instrumentType,
            baseCurrency: symbol.baseCurrency,
            providerId: symbol.providerId ?? undefined,
          }),
        );
        const fetched = requests.length > 0 ? await this.provider.fetchCurrent(requests) : [];
        const fetchedAt = this.clock.now();
        const completed = completeResults(requests, fetched, toDateKey(today)).concat(
          claim.unregistered.map((symbol) =>
            quoteFailure(symbol, "configuration", "MISSING_QUOTE_METADATA", `Não há histórico de ${symbol} para escolher o provedor da cotação.`),
          ),
        );
        results = completed;
        const status = runStatus(completed);

        await this.runs.saveResults({
          runId: claim.runId,
          completed,
          quoteSymbols: claim.quoteSymbols,
          currentMonthIds: claim.currentMonthIds,
          currentMonth,
          today,
          fetchedAt,
          status,
          finishedAt: this.clock.now(),
        });

        outcome = {
          ...outcome,
          status,
          succeeded: completed.filter((result) => result.status === "SUCCESS").map((result) => result.symbol),
          failed: completed.flatMap((result) =>
            result.status === "FAILED" ? [{ symbol: result.symbol, errorCode: result.errorCode, errorMessage: result.errorMessage }] : [],
          ),
        };
      } catch (error) {
        console.error("A atualização de cotações falhou.", error);
        await this.runs.recordFailedRun(claim.runId, results, this.clock.now()).catch(() => undefined);
      }
    }

    outcome.histories = await this.histories.sync(claim.historySymbols, { currentMonth, now: this.clock.now() });
    outcome.selic = await this.steps.syncSelic(now);
    outcome.cdi = await this.steps.syncCdi(now);

    // Uma execução só de histórico serviu de reserva contra execuções simultâneas; sem cotações, ela não entra no
    // histórico de execuções.
    if (claim.quoteSymbols.length === 0 && claim.unregistered.length === 0) {
      await this.runs.discardRun(claim.runId).catch(() => undefined);
      outcome.status = outcome.histories.some((report) => report.status === "FAILED") ? "COMPLETED_WITH_ISSUES" : "COMPLETED";
    }

    return right(outcome);
  }
}

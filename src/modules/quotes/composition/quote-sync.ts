import type { Clock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import { syncCdi, type CdiRatesFetcher, type CdiReport } from "@/modules/portfolio/application/cdi-positions";
import { rollMonthsForAllAccounts, type AccountRollover } from "@/modules/portfolio/application/month-rollover-job";
import { pruneExpiredUndoEntries } from "@/modules/portfolio/application/undo-store";
import type { QuoteJobSteps } from "@/modules/quotes/application/ports/quote-sync";
import { syncSelicReference, type SelicSyncReport } from "@/modules/quotes/application/selic-reference";
import { SyncQuotesUseCase } from "@/modules/quotes/application/use-cases/sync-quotes";
import type { QuoteProviderConfiguration } from "@/modules/quotes/domain/quote-types";
import type { SelicFetcher } from "@/modules/quotes/infrastructure/bcb-selic";
import { describeProviderError } from "@/modules/quotes/infrastructure/http";
import {
  FetcherQuoteProvider,
  PrismaQuoteRunsRepository,
  PrismaSymbolHistories,
  type HistoryLoader,
  type QuoteFetcher,
} from "@/modules/quotes/infrastructure/prisma/prisma-quote-sync";

// Raiz de composição do job das cotações (F2 da spec 142): liga o caso de uso ao Prisma sem escopo (o job é de
// todos os usuários), aos provedores e aos passos das outras áreas. Os testes trocam os provedores por falsos.

export type SyncQuotesDependencies = {
  prisma: PrismaClient;
  /** Início da execução; o relógio anda a partir daqui. */
  now: Date;
  configuration: QuoteProviderConfiguration;
  fetchQuotes?: QuoteFetcher;
  loadHistory?: HistoryLoader;
  fetchSelicRate?: SelicFetcher;
  fetchCdiRates?: CdiRatesFetcher;
};

/** Relógio que começa em `start` e anda com o tempo real: as gravações levam a hora em que acontecem. */
function runningClock(start: Date): Clock {
  const started = Date.now();
  return { now: () => new Date(start.getTime() + (Date.now() - started)) };
}

function message(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 300) : "Falha inesperada.";
}

function jobSteps({ prisma, fetchSelicRate, fetchCdiRates }: SyncQuotesDependencies): QuoteJobSteps {
  return {
    rollMonths: (now) =>
      rollMonthsForAllAccounts(prisma, now).catch((error: unknown): AccountRollover[] => {
        console.error("A virada automática falhou.", error);
        return [{ userId: "-", outcome: { state: "unavailable", message: message(error) } }];
      }),
    // Limpeza que não pode atrapalhar a rodada.
    pruneUndo: async () => {
      await pruneExpiredUndoEntries(prisma).catch(() => undefined);
    },
    syncSelic: (now) =>
      syncSelicReference(prisma, { now, ...(fetchSelicRate ? { fetchRate: fetchSelicRate } : {}) }).catch(
        (error: unknown): SelicSyncReport => ({ state: "failed", observedOn: null, message: describeProviderError(error).message }),
      ),
    syncCdi: (now) =>
      syncCdi(prisma, { now, ...(fetchCdiRates ? { fetchRates: fetchCdiRates } : {}) }).catch(
        (error: unknown): CdiReport => ({
          rates: { state: "failed", inserted: 0, through: null, message: describeProviderError(error).message },
          valued: 0,
          failed: [],
        }),
      ),
  };
}

export function makeSyncQuotes(dependencies: SyncQuotesDependencies) {
  const { prisma, configuration, fetchQuotes, loadHistory, now } = dependencies;

  return new SyncQuotesUseCase(
    new PrismaQuoteRunsRepository(prisma),
    fetchQuotes ? new FetcherQuoteProvider(fetchQuotes) : FetcherQuoteProvider.fromConfiguration(configuration),
    new PrismaSymbolHistories(prisma, configuration, loadHistory),
    jobSteps(dependencies),
    runningClock(now),
  );
}

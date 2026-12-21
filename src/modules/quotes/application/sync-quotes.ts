import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import type { CdiRatesFetcher } from "@/modules/portfolio/application/cdi-positions";
import { getQuoteProviderConfiguration } from "@/modules/quotes/application/fetch-current-quotes";
import type { QuoteSyncOutcome } from "@/modules/quotes/application/use-cases/sync-quotes";
import { makeSyncQuotes } from "@/modules/quotes/composition/quote-sync";
import type { QuoteProviderConfiguration } from "@/modules/quotes/domain/quote-types";
import type { SelicFetcher } from "@/modules/quotes/infrastructure/bcb-selic";
import type { HistoryLoader, QuoteFetcher } from "@/modules/quotes/infrastructure/prisma/prisma-quote-sync";

// Entrada do job agendado das cotações (spec 053): o roteiro `pnpm quotes:sync`, a função do Neon e o GitHub Actions
// chamam esta função. A regra está no caso de uso `SyncQuotesUseCase` (F2 da spec 142). Sem dependências do Next.js
// nem de sessão: trabalha com o cliente sem escopo, sobre os símbolos de todos os usuários.

export type { HistoryReport } from "@/modules/quotes/application/ports/quote-sync";
export type { QuoteSyncOutcome } from "@/modules/quotes/application/use-cases/sync-quotes";
export type { HistoryLoader, QuoteFetcher } from "@/modules/quotes/infrastructure/prisma/prisma-quote-sync";

export async function syncQuotes({
  now = new Date(),
  fetchQuotes,
  loadHistory,
  configuration = getQuoteProviderConfiguration(),
  prisma = getPrismaClient(),
  fetchSelicRate,
  fetchCdiRates,
}: {
  now?: Date;
  fetchQuotes?: QuoteFetcher;
  loadHistory?: HistoryLoader;
  configuration?: QuoteProviderConfiguration;
  prisma?: PrismaClient | null;
  fetchSelicRate?: SelicFetcher;
  fetchCdiRates?: CdiRatesFetcher;
} = {}): Promise<QuoteSyncOutcome> {
  if (!prisma) {
    return { state: "unavailable", message: "O banco de dados não está configurado." };
  }

  const result = await makeSyncQuotes({ prisma, now, configuration, fetchQuotes, loadHistory, fetchSelicRate, fetchCdiRates }).execute();
  return result.isRight() ? result.value : { state: "unavailable", message: result.value.message };
}

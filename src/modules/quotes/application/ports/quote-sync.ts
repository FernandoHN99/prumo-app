import type { CdiReport } from "@/modules/portfolio/application/cdi-positions";
import type { AccountRollover } from "@/modules/portfolio/application/month-rollover-job";
import type { SelicSyncReport } from "@/modules/quotes/application/selic-reference";
import type { QuoteRunStatus } from "@/modules/quotes/domain/quote-sync";
import type { QuoteRequest, QuoteResult } from "@/modules/quotes/domain/quote-types";

// Portas do job das cotações (spec 053, F2 da spec 142): o que o caso de uso precisa, sem dizer como. Cada
// gravação do repositório abre a própria transação: a reserva da execução é curta, para funcionar pelo pooler do
// Neon, e a busca nos provedores fica fora de qualquer transação.

/** Símbolo do cadastro de cotações, como o job o lê. */
export type QuoteSymbolEntry = {
  symbol: string;
  instrumentType: string;
  baseCurrency: string;
  providerId: string | null;
  failureCount: number;
  /** Último mês com o histórico conferido. */
  historySyncedUntil: Date | null;
};

export type QuoteRunClaim =
  | {
      state: "claimed";
      runId: string;
      /** Símbolos com a cotação atual devida. */
      quoteSymbols: QuoteSymbolEntry[];
      /** Símbolos com meses de histórico por conferir. */
      historySymbols: QuoteSymbolEntry[];
      /** Símbolos em uso sem cadastro possível (sem cotação para tirar o tipo). */
      unregistered: string[];
      /** Competências do mês corrente, que a execução reprecifica. */
      currentMonthIds: string[];
    }
  | { state: "idle" }
  | { state: "busy"; runId: string };

export type SaveQuoteResultsInput = {
  runId: string;
  completed: QuoteResult[];
  quoteSymbols: QuoteSymbolEntry[];
  currentMonthIds: string[];
  currentMonth: Date;
  today: Date;
  fetchedAt: Date;
  status: QuoteRunStatus;
  finishedAt: Date;
};

export interface QuoteRunsRepository {
  /**
   * Reserva a execução, dentro do bloqueio: encerra como falha a que ficou parada, devolve "ocupado" se outra roda,
   * cadastra os símbolos em uso que faltam e escolhe os devidos. Sem nada devido, não cria execução.
   */
  claim(input: { now: Date; today: Date; currentMonth: Date }): Promise<QuoteRunClaim>;
  /** Grava os resultados, as cotações do dia e do mês corrente, a reprecificação e o estado de cada símbolo. */
  saveResults(input: SaveQuoteResultsInput): Promise<void>;
  /** Encerra como falha uma execução cuja gravação não terminou, com o motivo de cada símbolo. */
  recordFailedRun(runId: string, results: QuoteResult[] | null, finishedAt: Date): Promise<void>;
  /** Apaga a execução que só reservou a vez para o histórico. */
  discardRun(runId: string): Promise<void>;
}

/** Provedores de cotação. Nunca lança: uma falha geral vira uma falha por símbolo. */
export interface QuoteProvider {
  fetchCurrent(requests: QuoteRequest[]): Promise<QuoteResult[]>;
}

export type HistoryReport = {
  symbol: string;
  status: "SUCCESS" | "FAILED" | "UP_TO_DATE";
  provider: string | null;
  months: number;
  message?: string;
};

/** Histórico de cada símbolo devido: só os meses sem fechamento conhecido. A falha de um não impede os outros. */
export interface SymbolHistories {
  sync(symbols: QuoteSymbolEntry[], options: { currentMonth: Date; now: Date }): Promise<HistoryReport[]>;
}

/** Os passos de outras áreas que o job também roda. Nenhum lança: a falha volta no relatório. */
export interface QuoteJobSteps {
  /** Virada automática de cada conta (spec 141). */
  rollMonths(now: Date): Promise<AccountRollover[]>;
  /** Entradas vencidas do desfazer (spec 117). */
  pruneUndo(): Promise<void>;
  /** Meta Selic, informativa (spec 064). */
  syncSelic(now: Date): Promise<SelicSyncReport>;
  /** CDI e rendimento automático (spec 079). */
  syncCdi(now: Date): Promise<CdiReport>;
}

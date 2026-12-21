import assert from "node:assert/strict";
import { test } from "node:test";

import { fixedClock } from "@/core/clock";
import type {
  HistoryReport,
  QuoteJobSteps,
  QuoteRunClaim,
  QuoteRunsRepository,
  QuoteSymbolEntry,
  SaveQuoteResultsInput,
  SymbolHistories,
} from "@/modules/quotes/application/ports/quote-sync";
import { SyncQuotesUseCase } from "@/modules/quotes/application/use-cases/sync-quotes";
import { completeResults, runStatus } from "@/modules/quotes/domain/quote-sync";
import type { QuoteRequest, QuoteResult } from "@/modules/quotes/domain/quote-types";
import { FetcherQuoteProvider } from "@/modules/quotes/infrastructure/prisma/prisma-quote-sync";

// Spec 142, F2: o job das cotações como caso de uso, sem banco nem rede. 2026-12-16T15:00Z é meio-dia em São Paulo.
const NOW = "2026-12-16T15:00:00.000Z";

const entry = (symbol: string): QuoteSymbolEntry => ({
  symbol,
  instrumentType: "STOCK",
  baseCurrency: "USD",
  providerId: null,
  failureCount: 0,
  historySyncedUntil: null,
});

class MemoryRuns implements QuoteRunsRepository {
  saved: SaveQuoteResultsInput[] = [];
  failedRuns: { runId: string; results: QuoteResult[] | null }[] = [];
  discarded: string[] = [];
  calls: string[];

  constructor(
    private readonly claimResult: QuoteRunClaim,
    calls: string[],
    private readonly saveError: Error | null = null,
  ) {
    this.calls = calls;
  }

  async claim() {
    this.calls.push("claim");
    return this.claimResult;
  }

  async saveResults(input: SaveQuoteResultsInput) {
    if (this.saveError) throw this.saveError;
    this.saved.push(input);
  }

  async recordFailedRun(runId: string, results: QuoteResult[] | null) {
    this.failedRuns.push({ runId, results });
  }

  async discardRun(runId: string) {
    this.discarded.push(runId);
  }
}

class MemoryProvider {
  requests: QuoteRequest[][] = [];

  constructor(private readonly results: QuoteResult[]) {}

  async fetchCurrent(requests: QuoteRequest[]) {
    this.requests.push(requests);
    return this.results;
  }
}

class MemoryHistories implements SymbolHistories {
  constructor(private readonly reports: HistoryReport[] = []) {}

  async sync() {
    return this.reports;
  }
}

function steps(calls: string[]): QuoteJobSteps {
  return {
    rollMonths: async () => {
      calls.push("rollMonths");
      return [];
    },
    pruneUndo: async () => {
      calls.push("pruneUndo");
    },
    syncSelic: async () => ({ state: "fresh", observedOn: "2026-12-15" }),
    syncCdi: async () => ({ rates: { state: "skipped", inserted: 0, through: null }, valued: 0, failed: [] }),
  };
}

const claimed = (overrides: Partial<Extract<QuoteRunClaim, { state: "claimed" }>> = {}): QuoteRunClaim => ({
  state: "claimed",
  runId: "run-1",
  quoteSymbols: [],
  historySymbols: [],
  unregistered: [],
  currentMonthIds: ["month-dec"],
  ...overrides,
});

test("domínio: resultado completo por símbolo e situação da execução", () => {
  const requests = ["VOO", "BTC", "XLE", "SOL"].map((symbol) => ({ symbol, instrumentType: "STOCK", baseCurrency: "USD" }));
  const completed = completeResults(
    requests,
    [
      { symbol: "VOO", provider: "p", status: "SUCCESS", valueBrl: 3000, quoteDate: "2026-12-15" },
      { symbol: "BTC", provider: "p", status: "SUCCESS", valueBrl: 0 },
      { symbol: "XLE", provider: "p", status: "SUCCESS", valueBrl: 400, quoteDate: "2026-12-17" },
    ],
    "2026-12-16",
  );
  assert.deepEqual(
    completed.map((result) => [result.symbol, result.status === "FAILED" ? result.errorCode : "OK"]),
    [["VOO", "OK"], ["BTC", "INVALID_VALUE"], ["XLE", "INVALID_DATE"], ["SOL", "MISSING_RESULT"]],
  );
  assert.equal(runStatus(completed), "COMPLETED_WITH_ISSUES");
  assert.equal(runStatus(completed.slice(0, 1)), "COMPLETED");
  assert.equal(runStatus(completed.slice(1)), "FAILED");
});

test("sem nada devido: vira o mês, roda Selic e CDI e não cria execução", async () => {
  const calls: string[] = [];
  const result = await new SyncQuotesUseCase(new MemoryRuns({ state: "idle" }, calls), new MemoryProvider([]), new MemoryHistories(), steps(calls), fixedClock(NOW)).execute();

  assert.ok(result.isRight());
  assert.equal(result.value.state, "idle");
  // A virada vem antes da reserva: a reprecificação da mesma execução já alcança o mês novo.
  assert.deepEqual(calls, ["rollMonths", "claim", "pruneUndo"]);
});

test("outra execução em andamento: sai sem buscar cotação", async () => {
  const provider = new MemoryProvider([]);
  const result = await new SyncQuotesUseCase(new MemoryRuns({ state: "busy", runId: "outra" }, []), provider, new MemoryHistories(), steps([]), fixedClock(NOW)).execute();

  assert.ok(result.isRight());
  assert.deepEqual(result.value, { state: "busy", runId: "outra" });
  assert.equal(provider.requests.length, 0);
});

test("execução com sucesso, falha e símbolo sem cadastro", async () => {
  const runs = new MemoryRuns(claimed({ quoteSymbols: [entry("VOO"), entry("BTC")], unregistered: ["XYZ"] }), []);
  const provider = new MemoryProvider([
    { symbol: "VOO", provider: "p", status: "SUCCESS", valueBrl: 3000 },
    { symbol: "BTC", provider: "p", status: "FAILED", errorCode: "TIMEOUT", errorMessage: "demorou" },
  ]);
  const result = await new SyncQuotesUseCase(runs, provider, new MemoryHistories(), steps([]), fixedClock(NOW)).execute();

  assert.ok(result.isRight());
  assert.equal(result.value.state, "done");
  if (result.value.state !== "done") return;
  assert.equal(result.value.status, "COMPLETED_WITH_ISSUES");
  assert.deepEqual(result.value.succeeded, ["VOO"]);
  assert.deepEqual(result.value.failed.map((failure) => [failure.symbol, failure.errorCode]), [["BTC", "TIMEOUT"], ["XYZ", "MISSING_QUOTE_METADATA"]]);

  const [saved] = runs.saved;
  assert.equal(saved.status, "COMPLETED_WITH_ISSUES");
  assert.deepEqual(saved.currentMonthIds, ["month-dec"]);
  assert.equal(saved.today.toISOString().slice(0, 10), "2026-12-16");
  assert.equal(saved.currentMonth.toISOString().slice(0, 10), "2026-12-01");
  assert.equal(runs.discarded.length, 0);
});

test("gravação falhou: a execução fica como falha, com o motivo de cada símbolo", async () => {
  const runs = new MemoryRuns(claimed({ quoteSymbols: [entry("VOO")] }), [], new Error("banco caiu"));
  const provider = new MemoryProvider([{ symbol: "VOO", provider: "p", status: "SUCCESS", valueBrl: 3000 }]);
  const originalError = console.error;
  console.error = () => undefined;

  try {
    const result = await new SyncQuotesUseCase(runs, provider, new MemoryHistories(), steps([]), fixedClock(NOW)).execute();
    assert.ok(result.isRight());
    assert.equal(result.value.state, "done");
    if (result.value.state !== "done") return;
    assert.equal(result.value.status, "FAILED");
    assert.deepEqual(result.value.succeeded, []);
    assert.deepEqual(runs.failedRuns.map((run) => [run.runId, run.results?.map((entry) => entry.symbol)]), [["run-1", ["VOO"]]]);
  } finally {
    console.error = originalError;
  }
});

test("execução só de histórico: a reserva é apagada e a situação vem do histórico", async () => {
  const runs = new MemoryRuns(claimed({ historySymbols: [entry("VOO")] }), []);
  const histories = new MemoryHistories([{ symbol: "VOO", status: "FAILED", provider: null, months: 0, message: "fora do ar" }]);
  const result = await new SyncQuotesUseCase(runs, new MemoryProvider([]), histories, steps([]), fixedClock(NOW)).execute();

  assert.ok(result.isRight());
  assert.equal(result.value.state, "done");
  if (result.value.state !== "done") return;
  assert.equal(result.value.status, "COMPLETED_WITH_ISSUES");
  assert.deepEqual(runs.discarded, ["run-1"]);
  assert.equal(runs.saved.length, 0);
});

test("provedor que lança vira falha de cada símbolo pedido", async () => {
  const provider = new FetcherQuoteProvider(async () => {
    throw new Error("rede fora do ar");
  });
  const results = await provider.fetchCurrent([
    { symbol: "VOO", instrumentType: "STOCK", baseCurrency: "USD" },
    { symbol: "BTC", instrumentType: "CRYPTO", baseCurrency: "USD" },
  ]);

  assert.deepEqual(results.map((result) => [result.symbol, result.status]), [["VOO", "FAILED"], ["BTC", "FAILED"]]);
  assert.deepEqual(await provider.fetchCurrent([]), []);
});

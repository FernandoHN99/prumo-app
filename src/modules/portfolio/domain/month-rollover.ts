import type { QuoteRefreshSummary } from "@/modules/quotes/domain/quote-refresh";

// Tipos da virada de mês e da checagem de abertura, sem dependências de banco,
// para poderem ser usados no navegador.

export type GeneratedMonthView = {
  month: string;
  sourceMonth: string;
  isCurrent: boolean;
  positions: number;
  // Símbolos das posições cuja cotação veio do histórico diário do próprio mês.
  quotesFromHistory: string[];
  // Símbolos das posições que repetem a cotação do mês anterior por falta de
  // histórico diário dentro do mês.
  carriedQuotes: string[];
};

/** Mês fechado pela virada automática (spec 141), com os valores do último dia. */
export type ClosedMonthView = {
  month: string;
  /** Último dia do mês (AAAA-MM-DD): as cotações são as últimas até ele. */
  closingDay: string;
  /** Símbolos reprecificados pela última cotação até o último dia. */
  repriced: string[];
  /** Símbolos sem cotação até o último dia ou digitados à mão: mantêm o valor que tinham. */
  kept: string[];
};

export type MonthRolloverOutcome =
  | { state: "up-to-date"; latestMonth: string | null; closed?: ClosedMonthView[] }
  | { state: "created"; months: GeneratedMonthView[]; closed?: ClosedMonthView[] }
  /** Primeira competência de um usuário novo, vazia e aberta (spec 055). */
  | { state: "started"; month: string }
  | { state: "unavailable"; message: string };

/**
 * Aviso dos meses criados sozinhos (D4 da spec 141): aparece em qualquer tela de Investimentos até o usuário dar OK.
 * `closedMonth` é o mês anterior ao primeiro criado, fechado com os valores do último dia.
 */
export type RolloverNotice = {
  monthIds: string[];
  months: string[];
  closedMonth: string | null;
  closingDay: string | null;
};

/**
 * Metas padrão na abertura (spec 048): criadas agora, já existentes, sem
 * posições para tirar as categorias ou indisponíveis por uma falha.
 */
export type TargetPlanCheck = "created" | "existing" | "no-positions" | "unavailable";

export type OpenCheckResponse = {
  rollover: MonthRolloverOutcome;
  /** Meses criados sozinhos ainda sem o OK do usuário. */
  notice?: RolloverNotice | null;
  targetPlan: TargetPlanCheck;
  summary: QuoteRefreshSummary | null;
};

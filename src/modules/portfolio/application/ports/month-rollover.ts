import type { Decimal } from "@/core/decimal";
import type { ClosingQuote, DailyQuoteRow } from "@/modules/portfolio/domain/month-closing";
import type { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";

// Portas da virada e do fechamento automáticos (spec 141, piloto da spec 142): o que o caso de uso precisa, sem dizer
// como. Cada implementação já está presa a um usuário e a uma transação; quem monta é a fábrica.

export interface PortfolioMonthsRepository {
  /** Uma virada, clonagem ou restauração de cada vez (spec 117). */
  lockRollover(): Promise<void>;
  /** Trava as competências até o fim da transação, na ordem de data (spec 117). */
  lock(months: readonly PortfolioMonth[]): Promise<void>;
  findLatest(): Promise<PortfolioMonth | null>;
  /** Rascunhos anteriores ao mês corrente que nunca foram fechados. */
  findPendingAutoClose(currentMonth: Date): Promise<PortfolioMonth[]>;
  /** Meses criados sozinhos cujo aviso o usuário ainda não viu (D4). */
  findUnacknowledgedCreations(): Promise<PortfolioMonth[]>;
  findById(id: string): Promise<PortfolioMonth | null>;
  /** Carrega as posições gravadas do mês no agregado. */
  loadPositions(month: PortfolioMonth): Promise<void>;
  /** Grava um mês novo com as posições da lista observada. */
  create(month: PortfolioMonth): Promise<void>;
  /** Grava status, fechamento, aviso e a diferença das posições. */
  save(month: PortfolioMonth): Promise<void>;
  /** Primeira competência de um usuário novo, vazia e aberta (spec 055). */
  createFirst(month: Date): Promise<PortfolioMonth>;
}

export interface MonthPositionsRepository {
  /** Símbolos cotados das posições do mês, com `USD` quando alguma posição guarda o câmbio. */
  quotedSymbols(month: PortfolioMonth): Promise<string[]>;
  /** Rendimento automático (spec 079) calculado até `asOf`, exclusivo. */
  valueIncome(month: PortfolioMonth, asOf: Date): Promise<void>;
  /** Preço, total e câmbio das posições do mês pelas cotações de fechamento. */
  reprice(month: PortfolioMonth, quotes: readonly ClosingQuote[]): Promise<void>;
}

export interface MonthQuotesRepository {
  /** Cotações diárias dos símbolos até `day`, inclusive. Podem vir só as mais recentes de cada símbolo. */
  dailyUpTo(symbols: readonly string[], day: Date): Promise<DailyQuoteRow[]>;
  /** Símbolos com cotação digitada pelo usuário no mês (spec 028): essas ficam como estão. */
  manualSymbols(month: PortfolioMonth): Promise<string[]>;
  /** Grava as cotações de fechamento como as do mês, sem trocar uma mais recente. */
  recordClosing(month: PortfolioMonth, quotes: readonly ClosingQuote[]): Promise<void>;
  /**
   * Grava as cotações do mês `month` a partir das de `source` (spec 021) e devolve, por símbolo, o valor e se veio do
   * histórico diário do mês (só essa reprecifica a posição).
   */
  carryInto(source: PortfolioMonth, month: Date, today: Date, positionSymbols: readonly string[]): Promise<Map<string, CarriedQuote>>;
}

export type CarriedQuote = { valueBrl: Decimal; fromHistory: boolean };

export type MonthRolloverRepositories = {
  months: PortfolioMonthsRepository;
  positions: MonthPositionsRepository;
  quotes: MonthQuotesRepository;
};

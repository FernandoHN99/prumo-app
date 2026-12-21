import { addMonths, toDateKey } from "@/modules/quotes/domain/calendar";

// Regras puras do fechamento e da virada automáticos (spec 141), sem banco.

/** Meses (dia 1) que faltam criar depois de `latest` até o mês corrente, inclusive. */
export function monthsToCreate(latest: Date, currentMonth: Date) {
  const months: Date[] = [];

  for (let month = addMonths(latest, 1); month.getTime() <= currentMonth.getTime(); month = addMonths(month, 1)) {
    months.push(month);
  }

  return months;
}

export type DailyQuoteRow = { symbol: string; quoteDate: Date; valueBrl: string };

export type ClosingQuote = { symbol: string; quoteDate: Date; valueBrl: string };

/**
 * Cotação de fechamento de cada símbolo (D1 da spec 141): a última registrada até o último dia do mês. Fim de semana
 * ou feriado no último dia pegam o último pregão. Linhas depois do último dia são ignoradas. Símbolo sem nenhuma
 * cotação até lá fica de fora, e a posição mantém o valor que tem.
 */
export function pickClosingQuotes(rows: readonly DailyQuoteRow[], lastDay: Date) {
  const limit = toDateKey(lastDay);
  const bySymbol = new Map<string, ClosingQuote>();

  for (const row of rows) {
    const day = toDateKey(row.quoteDate);

    if (day > limit) {
      continue;
    }

    const current = bySymbol.get(row.symbol);

    if (!current || day > toDateKey(current.quoteDate)) {
      bySymbol.set(row.symbol, { symbol: row.symbol, quoteDate: row.quoteDate, valueBrl: row.valueBrl });
    }
  }

  return bySymbol;
}

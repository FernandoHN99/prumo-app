import { left, type Either } from "@/core/either";
import type { MonthEditRepositories } from "@/modules/portfolio/application/ports/month-editing";
import type { EditResult, MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { MonthEditError, parsePositive } from "@/modules/portfolio/domain/month-edit-rules";
import { isQuoteEditable } from "@/modules/quotes/domain/quote-refresh";

export type QuoteInput = { symbol: string; valueBrl: string };

/**
 * Cotações digitadas à mão (spec 028): valem só para o usuário, por cima da compartilhada, até a próxima busca
 * bem-sucedida, e só para símbolos sem cotação, repetidos ou com falha na última busca. Reprecificam as posições do mês.
 */
export class UpdateMonthQuotesUseCase {
  constructor(private readonly editor: MonthEditor) {}

  async execute({ monthId, quotes }: { monthId: string; quotes: QuoteInput[] }): Promise<Either<MonthEditError, EditResult>> {
    let parsed: { symbol: string; valueBrl: ReturnType<typeof parsePositive> }[];

    try {
      parsed = quotes.map((quote) => ({ symbol: quote.symbol.trim(), valueBrl: parsePositive(quote.valueBrl, 8) }));

      if (parsed.length === 0) {
        throw new MonthEditError("Não há cotações para salvar.");
      }

      if (new Set(parsed.map((quote) => quote.symbol)).size !== parsed.length) {
        throw new MonthEditError("Há cotações repetidas.");
      }
    } catch (error) {
      // A entrada é conferida antes de abrir a transação, como antes da F4.
      if (error instanceof MonthEditError) {
        return left(error);
      }
      throw error;
    }

    return this.editor.edit(monthId, async (repositories, month) => {
      await assertQuotesEditable(repositories, month.referenceDate, parsed.map((quote) => quote.symbol));

      for (const quote of parsed) {
        const reference = await repositories.quotes.referenceType(quote.symbol);

        if (!reference) {
          throw new MonthEditError(`Não há histórico de ${quote.symbol} para identificar o tipo de cotação.`);
        }

        await repositories.quotes.saveManual({ ...reference, referenceDate: month.referenceDate, symbol: quote.symbol, valueBrl: quote.valueBrl });

        for (const position of await repositories.positions.withQuoteSymbol(month.id, quote.symbol)) {
          await repositories.positions.reprice(position.id, quote.valueBrl, position.quantity.mul(quote.valueBrl).toDecimalPlaces(2));
        }

        if (quote.symbol === "USD") {
          await repositories.positions.setExchangeRate(month.id, quote.valueBrl);
        }
      }
    });
  }
}

/** A edição à mão vale só para cotações não encontradas ou com falha na última busca do mês (spec 028). */
async function assertQuotesEditable({ quotes }: MonthEditRepositories, referenceDate: Date, symbols: string[]) {
  const [values, failed] = await Promise.all([quotes.monthValues(referenceDate, symbols), quotes.lastFailed(symbols, referenceDate)]);
  const locked = symbols.filter((symbol) => {
    const quote = values.get(symbol);
    // A digitada à mão continua editável até a próxima busca bem-sucedida.
    return !quote?.manual && !isQuoteEditable({ hasValue: quote !== undefined, carried: Boolean(quote?.carriedFrom), lastFailed: failed.has(symbol) });
  });

  if (locked.length > 0) {
    const one = locked.length === 1;
    throw new MonthEditError(
      `${locked.join(", ")} ${one ? "vem" : "vêm"} da atualização automática e não ${one ? "pode" : "podem"} ser ${one ? "editada" : "editadas"}.`,
    );
  }
}

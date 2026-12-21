import type { Clock } from "@/core/clock";
import type { Either } from "@/core/either";
import { foldCalculatedIncome } from "@/modules/portfolio/application/use-cases/month-editing/auto-income";
import type { EditResult, MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { recomputePosition, requirePosition } from "@/modules/portfolio/application/use-cases/movements/movement-steps";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";
import {
  isAutomatic,
  LIQUIDATION_NOTE,
  parseAmount,
  parseOccurredOn,
  positionQuantity,
  type LiquidationInput,
} from "@/modules/portfolio/domain/movement-rules";
import { toDateKey } from "@/modules/quotes/domain/calendar";

/**
 * Liquida uma posição (spec 076): uma retirada total, com desfazer. A posição fica zerada no mês, com todo o histórico,
 * e não passa ao mês seguinte. Num saldo em reais, um valor recebido diferente do saldo registra a diferença como
 * rendimento antes da retirada (negativo quando chega menos, como imposto retido); num ativo cotado, a diferença fica
 * no preço executado da venda.
 */
export class LiquidatePositionUseCase {
  constructor(
    private readonly editor: MonthEditor,
    private readonly clock: Clock,
  ) {}

  execute({ monthId, liquidation }: { monthId: string; liquidation: LiquidationInput }): Promise<Either<MonthEditError, EditResult>> {
    const now = this.clock.now();

    return this.editor.edit(monthId, async (repositories, month) => {
      const { movements, positions, income } = repositories;
      const position = await requirePosition(repositories, month.id, liquidation.positionId);
      const occurredOn = parseOccurredOn(liquidation.occurredOn, month.referenceDate, now);

      // Uma segunda submissão encontra a posição já zerada e não retira de novo.
      if (!position.quantity.greaterThan(0)) {
        throw new MonthEditError(`${position.asset.name} já está liquidada.`);
      }

      // Sem cascata: liquidar antes de um mês que ainda tem a posição deixaria os meses seguintes com um saldo que não
      // existe mais.
      if (await movements.existsLater(position.accountId, position.assetId, month.referenceDate)) {
        throw new MonthEditError(`${position.asset.name} continua nos meses seguintes. Liquide no último mês em que ela aparece.`);
      }

      const received = parseAmount(liquidation.amountBrl);
      const quoted = Boolean(position.asset.quoteSymbol);
      let balance = position.totalBrl;

      // Rendimento automático (spec 079): como no resgate do banco, o cálculo fecha no dia da liquidação, com o
      // rendimento até a véspera guardado como "Rendimento automático até…".
      if (isAutomatic(position)) {
        await income.value({ positionId: position.id }, toDateKey(occurredOn));
        await foldCalculatedIncome(repositories, month, position.id, occurredOn);
        balance = await movements.totalOf(position.id);
      }

      if (!quoted) {
        const difference = received.minus(balance);

        if (!difference.isZero()) {
          await positions.createTransaction({
            positionId: position.id,
            kind: "INCOME",
            occurredOn,
            quantity: difference.abs(),
            unitPriceBrl: null,
            amountBrl: difference,
            note: difference.isNegative() ? `${LIQUIDATION_NOTE}: recebido abaixo do saldo` : LIQUIDATION_NOTE,
          });
        }
      }

      // A retirada leva a posição exatamente a zero: a quantidade dela é o que sobra depois da base e das outras
      // movimentações do mês.
      const rest = positionQuantity(await movements.quantityInputs(position.id));
      await positions.createTransaction({
        positionId: position.id,
        kind: "WITHDRAWAL",
        occurredOn,
        quantity: rest,
        unitPriceBrl: quoted ? received.div(rest).toDecimalPlaces(8) : null,
        amountBrl: received,
        note: LIQUIDATION_NOTE,
      });
      await recomputePosition(repositories, position.id, `${position.asset.name} não pôde ser zerada.`);
    });
  }
}

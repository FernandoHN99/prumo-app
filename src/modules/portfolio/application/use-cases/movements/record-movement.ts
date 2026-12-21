import type { Clock } from "@/core/clock";
import type { Either } from "@/core/either";
import type { EditResult, MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { recomputePosition, requireMovement, requirePosition, withUsdValues } from "@/modules/portfolio/application/use-cases/movements/movement-steps";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";
import { isAutomatic, parseMovementValues, type TransactionInput } from "@/modules/portfolio/domain/movement-rules";

/** Registra uma movimentação (spec 056): aporte, retirada ou rendimento, com desfazer. */
export class AddMovementUseCase {
  constructor(
    private readonly editor: MonthEditor,
    private readonly clock: Clock,
  ) {}

  execute({ monthId, transaction }: { monthId: string; transaction: TransactionInput }): Promise<Either<MonthEditError, EditResult>> {
    const now = this.clock.now();

    return this.editor.edit(monthId, async (repositories, month) => {
      const position = await requirePosition(repositories, month.id, transaction.positionId);

      // O rendimento de uma aplicação com cálculo automático vem da taxa (spec 079): um manual somaria duas vezes.
      if (transaction.kind === "INCOME" && isAutomatic(position)) {
        throw new MonthEditError(`O rendimento de ${position.asset.name} é calculado automaticamente.`);
      }

      const usd = await withUsdValues(repositories, position, month.referenceDate, transaction.kind, transaction, now);
      const values = parseMovementValues(position, month.referenceDate, transaction.kind, usd.input, now);
      await repositories.positions.createTransaction({ positionId: position.id, ...values, ...usd.values });
      await recomputePosition(repositories, position.id, `A retirada é maior que a posição de ${position.asset.name}.`);
    });
  }
}

/** Corrige uma movimentação do mês aberto (spec 057): o registro muda no lugar, e a posição do mês é recalculada. */
export class UpdateMovementUseCase {
  constructor(
    private readonly editor: MonthEditor,
    private readonly clock: Clock,
  ) {}

  execute({ monthId, transactionId, transaction }: { monthId: string; transactionId: string; transaction: TransactionInput }): Promise<Either<MonthEditError, EditResult>> {
    const now = this.clock.now();

    return this.editor.edit(monthId, async (repositories, month) => {
      const entry = await requireMovement(repositories, month.id, transactionId);

      if (entry.transferId) {
        throw new MonthEditError("Uma liquidação não é corrigida por partes: apague-a e liquide de novo.");
      }

      if (entry.positionId !== transaction.positionId) {
        throw new MonthEditError("A movimentação não pertence a esta posição.");
      }

      const position = await requirePosition(repositories, month.id, entry.positionId);
      // O saldo inicial continua saldo inicial; os demais trocam de tipo à vontade.
      const kind = entry.kind === "OPENING" ? "OPENING" : transaction.kind;

      if (kind === "INCOME" && entry.kind !== "INCOME" && isAutomatic(position)) {
        throw new MonthEditError(`O rendimento de ${position.asset.name} é calculado automaticamente.`);
      }

      const usd = await withUsdValues(repositories, position, month.referenceDate, kind, transaction, now, entry);
      const values = parseMovementValues(position, month.referenceDate, kind, usd.input, now);
      await repositories.movements.update(entry.id, { ...values, ...usd.values });
      await recomputePosition(repositories, position.id, "A correção deixaria a posição negativa.");
    });
  }
}

/** Apaga uma movimentação do mês aberto e recalcula a posição. As pernas de uma liquidação saem juntas. */
export class RemoveMovementUseCase {
  constructor(private readonly editor: MonthEditor) {}

  execute({ monthId, transactionId }: { monthId: string; transactionId: string }): Promise<Either<MonthEditError, EditResult>> {
    return this.editor.edit(monthId, async (repositories, month) => {
      const entry = await requireMovement(repositories, month.id, transactionId);
      const legs = entry.transferId ? await repositories.movements.legs(entry.transferId, month.id) : [{ id: entry.id, positionId: entry.positionId }];

      await repositories.movements.deleteMany(legs.map((leg) => leg.id));

      for (const positionId of new Set(legs.map((leg) => leg.positionId))) {
        await recomputePosition(repositories, positionId, "Apagar esta movimentação deixaria a posição negativa.");
      }
    });
  }
}

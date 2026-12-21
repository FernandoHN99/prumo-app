import { left, type Either } from "@/core/either";
import { applyAssetAttributes } from "@/modules/portfolio/application/use-cases/month-editing/asset-attribute-steps";
import type { AssetAttributes, AssetState } from "@/modules/portfolio/domain/asset-attributes";
import { AssetAttributeError } from "@/modules/portfolio/domain/rate-input";
import { applyAutoIncome, assertIncomeRates } from "@/modules/portfolio/application/use-cases/month-editing/auto-income";
import type { EditResult, MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import {
  assertAllocationRules,
  MonthEditError,
  normalizeStrategy,
  parseAllocations,
  type AllocationInput,
} from "@/modules/portfolio/domain/month-edit-rules";

/**
 * Edição pelo formulário da posição (spec 043): os atributos da posição, o rateio e o ativo. Quantidade e saldo só
 * mudam por movimentações (spec 057).
 */
export type PositionEdit = {
  positionId: string;
  strategy: string | null;
  allocations: AllocationInput[];
  asset: AssetAttributes;
};

/**
 * Edita uma posição: estratégia, rateio e os atributos do ativo, que valem para todos os meses. Tudo numa transação,
 * com desfazer que também volta o ativo.
 */
export class EditPositionUseCase {
  constructor(private readonly editor: MonthEditor) {}

  async execute({ monthId, edit }: { monthId: string; edit: PositionEdit }): Promise<Either<MonthEditError, EditResult>> {
    let allocations: ReturnType<typeof parseAllocations>;

    try {
      allocations = parseAllocations(edit.allocations);
    } catch (error) {
      if (error instanceof MonthEditError) {
        return left(error);
      }
      throw error;
    }

    return this.editor.edit(monthId, async (repositories, month) => {
      const { positions, catalog } = repositories;
      const position = await positions.findInMonth(edit.positionId, month.id);

      if (!position) {
        throw new MonthEditError("A posição não pertence a esta competência.");
      }

      // O lápis edita só os atributos: quantidade e saldo vêm das movimentações (spec 057).
      await positions.setStrategy(position.id, normalizeStrategy(edit.strategy));

      // Uma classificação fora da lista só continua se a posição já a tinha.
      assertAllocationRules(allocations, position.allocations);
      await positions.setAllocations(position.id, allocations);

      let previous: AssetState | null;

      try {
        previous = await applyAssetAttributes(catalog, position.assetId, edit.asset);
      } catch (error) {
        if (error instanceof AssetAttributeError) {
          throw new MonthEditError(error.message);
        }
        throw error;
      }

      await applyAutoIncome(repositories, month, position, await assertIncomeRates(repositories, position.assetId, allocations));

      return previous ? { assets: [previous] } : undefined;
    });
  }
}

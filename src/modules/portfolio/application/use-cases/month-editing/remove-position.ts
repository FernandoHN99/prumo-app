import type { Either } from "@/core/either";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";
import type { EditResult, MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";

/** Remove uma posição da competência (spec 043), com desfazer. */
export class RemovePositionUseCase {
  constructor(private readonly editor: MonthEditor) {}

  execute({ monthId, positionId }: { monthId: string; positionId: string }): Promise<Either<MonthEditError, EditResult>> {
    return this.editor.edit(monthId, async ({ positions }, month) => {
      if ((await positions.deleteInMonth(positionId, month.id)) === 0) {
        throw new MonthEditError("A posição não pertence a esta competência.");
      }
    });
  }
}

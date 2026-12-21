import type { Clock } from "@/core/clock";
import type { Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { MonthEditRepositories } from "@/modules/portfolio/application/ports/month-editing";
import { expected } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";

/**
 * Abre ou fecha um mês (spec 034). Aberto é rascunho e aceita edição; fechado trava posições, rateio e cotações à mão
 * até ser aberto de novo. A primeira data de fechamento fica (spec 141): reabrir não a apaga, e o job não fecha um mês
 * reaberto.
 */
export class SetMonthOpenUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<MonthEditRepositories>,
    private readonly clock: Clock,
  ) {}

  execute({ monthId, open }: { monthId: string; open: boolean }): Promise<Either<MonthEditError, void>> {
    return expected(() =>
      this.unitOfWork.run(async ({ months }) => {
        // Lê o status já travado: uma edição em andamento termina antes de o mês fechar (spec 117).
        await months.lock([monthId]);
        const month = await months.findById(monthId);

        if (!month) {
          throw new MonthEditError("Esta competência não existe.");
        }

        if ((month.status === "DRAFT") === open) {
          throw new MonthEditError(open ? "Este mês já está aberto." : "Este mês já está fechado.");
        }

        await months.setStatus(month.id, open ? "DRAFT" : "REVIEWED", open ? month.closedAt : (month.closedAt ?? this.clock.now()));
      }),
    );
  }
}

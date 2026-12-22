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
      this.unitOfWork.run(async ({ months, portfolioMonths }) => {
        // Lê o status já travado: uma edição em andamento termina antes de o mês fechar (spec 117).
        await months.lock([monthId]);
        const month = await portfolioMonths.findById(monthId);

        if (!month) {
          throw new MonthEditError("Esta competência não existe.");
        }

        if (month.isOpen === open) {
          throw new MonthEditError(open ? "Este mês já está aberto." : "Este mês já está fechado.");
        }

        // Fechar registra "competência fechada", publicado depois do commit.
        if (open) {
          month.reopen();
        } else {
          month.close(this.clock.now(), "user");
        }

        await portfolioMonths.save(month);
      }),
    );
  }
}

import type { Clock } from "@/core/clock";
import { right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { UseCaseError } from "@/core/use-case-error";
import type { MonthRolloverRepositories } from "@/modules/portfolio/application/ports/month-rollover";
import type { RolloverNotice } from "@/modules/portfolio/domain/month-rollover";
import { addMonths, lastDayOf, toDateKey } from "@/modules/quotes/domain/calendar";

const toMonthParam = (month: Date) => toDateKey(month).slice(0, 7);

/**
 * Aviso dos meses criados sozinhos (D4 da spec 141): os meses sem o OK do usuário e o mês fechado antes do primeiro
 * deles, com o dia do fechamento. Sem mês a avisar, nulo.
 */
export class GetRolloverNoticeUseCase {
  constructor(private readonly unitOfWork: UnitOfWork<MonthRolloverRepositories>) {}

  async execute(): Promise<Either<UseCaseError, RolloverNotice | null>> {
    const months = await this.unitOfWork.run(({ months }) => months.findUnacknowledgedCreations());
    const pending = months.filter((month) => month.needsCreationNotice);

    if (pending.length === 0) {
      return right(null);
    }

    const closedMonth = addMonths(pending[0].referenceDate, -1);

    return right({
      monthIds: pending.map((month) => month.id.toString()),
      months: pending.map((month) => toMonthParam(month.referenceDate)),
      closedMonth: toMonthParam(closedMonth),
      closingDay: toDateKey(lastDayOf(closedMonth)),
    });
  }
}

/** O usuário deu OK no aviso: os meses informados deixam de ser avisados. Ids de outro usuário não são achados. */
export class AcknowledgeRolloverNoticeUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<MonthRolloverRepositories>,
    private readonly clock: Clock,
  ) {}

  async execute({ monthIds }: { monthIds: readonly string[] }): Promise<Either<UseCaseError, { acknowledged: number }>> {
    const at = this.clock.now();

    const acknowledged = await this.unitOfWork.run(async ({ months }) => {
      let count = 0;

      for (const id of new Set(monthIds)) {
        const month = await months.findById(id);

        if (month?.needsCreationNotice) {
          month.acknowledgeCreationNotice(at);
          await months.save(month);
          count += 1;
        }
      }

      return count;
    });

    return right({ acknowledged });
  }
}

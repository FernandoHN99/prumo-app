import type { Clock } from "@/core/clock";
import type { Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { MonthEditRepositories } from "@/modules/portfolio/application/ports/month-editing";
import { expected } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { autoIncomeParts } from "@/modules/portfolio/domain/fixed-income-policy";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";
import { addMonths, currentReferenceMonth, toDateKey } from "@/modules/quotes/domain/calendar";

export type CloneResult = { monthId: string; referenceDate: Date; undoToken: string | undefined };

/**
 * Cria o mês seguinte à competência mais recente copiando posições, rateios e cotações (spec 021), com desfazer que
 * apaga o mês criado. A origem fecha o rendimento automático até o dia 1 do mês novo antes de servir de base (spec 060).
 */
export class CloneLatestMonthUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<MonthEditRepositories>,
    private readonly clock: Clock,
  ) {}

  execute(): Promise<Either<MonthEditError, CloneResult>> {
    return expected(() =>
      this.unitOfWork.run(async ({ months, positions, quotes, income, undo }) => {
        // Uma clonagem, virada ou restauração de cada vez (spec 117), antes das travas dos meses.
        await months.lockRollover();
        const head = await months.findLatest();

        if (head) {
          // Trava o mês de origem: uma edição nele termina antes de ele servir de base ao mês novo (spec 117).
          await months.lock([head.id]);
          await income.value({ monthId: head.id }, toDateKey(addMonths(head.referenceDate, 1)));
        }

        const latest = await months.findLatest();
        const source = latest ? await positions.clonable(latest.id) : [];

        if (!latest || source.length === 0) {
          throw new MonthEditError("Não existe competência com posições para clonar.");
        }

        // O fechamento do CDI e a cópia usam o mesmo mês, o que foi travado.
        if (latest.id !== head?.id) {
          throw new MonthEditError("A competência mais recente mudou. Tente de novo.");
        }

        const target = addMonths(latest.referenceDate, 1);

        if (target.getTime() > currentReferenceMonth(this.clock.now()).getTime()) {
          throw new MonthEditError("A competência mais recente já é a do mês corrente.");
        }

        const monthId = await months.create(target);

        for (const position of source) {
          const { allocations, asset, ...fields } = position;
          // O mês novo herda uma vez o fechamento do anterior como base, sem as movimentações dele (spec 056); com o
          // rendimento automático ligado, o cálculo recomeça no dia 1 (specs 060 e 079).
          const created = await positions.create({
            ...fields,
            monthId,
            openingQuantity: fields.quantity,
            calculationStartDate: autoIncomeParts(asset, allocations) ? target : null,
          });

          if (allocations.length > 0) {
            await positions.setAllocations(created, allocations);
          }
        }

        await quotes.carry(latest.referenceDate, target);

        const after = await undo.snapshot({ id: monthId, referenceDate: target });
        const undoToken = await undo.save({ kind: "delete-month", monthId, fingerprint: undo.fingerprint(after) });

        return { monthId, referenceDate: target, undoToken };
      }),
    );
  }
}

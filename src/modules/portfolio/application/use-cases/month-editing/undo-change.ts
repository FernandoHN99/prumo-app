import type { Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import { restoreAssetAttributes } from "@/modules/portfolio/application/use-cases/month-editing/asset-attribute-steps";
import { AssetAttributeError } from "@/modules/portfolio/domain/rate-input";
import type { MonthEditRepositories } from "@/modules/portfolio/application/ports/month-editing";
import { expected } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";

/**
 * Desfaz a última alteração de uma competência (spec 117): só do dono, em até dez minutos, e só se o mês não mudou
 * depois. Volta a fotografia do mês e os ativos editados, ou apaga o mês criado pela clonagem.
 */
export class UndoChangeUseCase {
  constructor(private readonly unitOfWork: UnitOfWork<MonthEditRepositories>) {}

  execute(token: string): Promise<Either<MonthEditError, { referenceDate: Date; deleted: boolean }>> {
    return expected(() =>
      this.unitOfWork.run(async ({ months, undo, catalog }) => {
        // A entrada de outro usuário, vencida ou já usada é tratada como inexistente (spec 050).
        const entry = await undo.read(token);

        if (!entry) {
          throw new MonthEditError("Não é mais possível desfazer esta alteração.");
        }

        // Trava o mês antes de consumir a entrada: o desfazer não corre junto com outra edição (spec 117).
        await months.lock([entry.monthId]);

        if (!(await undo.consume(token))) {
          throw new MonthEditError("Não é mais possível desfazer esta alteração.");
        }

        const found = await months.findById(entry.monthId);

        if (!found) {
          throw new MonthEditError("A competência não existe mais.");
        }

        const month = { id: found.id, referenceDate: found.referenceDate };

        if (undo.fingerprint(await undo.snapshot(month)) !== entry.fingerprint) {
          throw new MonthEditError("A competência mudou depois desta alteração. Desfazer agora sobrescreveria mudanças posteriores.");
        }

        if (entry.kind === "delete-month") {
          // As cotações compartilhadas do mês ficam: podem servir a outros usuários (spec 051).
          await undo.deleteMonth(month);
          return { referenceDate: month.referenceDate, deleted: true };
        }

        await undo.restore(month, entry.snapshot);

        for (const asset of entry.assets ?? []) {
          try {
            await restoreAssetAttributes(catalog, asset);
          } catch (error) {
            if (error instanceof AssetAttributeError) {
              throw new MonthEditError(error.message);
            }
            throw error;
          }
        }

        if (entry.created) {
          await undo.removeUnusedCreated(entry.created);
        }

        return { referenceDate: month.referenceDate, deleted: false };
      }),
    );
  }
}

import { left, right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { AssetState } from "@/modules/portfolio/domain/asset-attributes";
import type { CreatedEntities, EditableMonth, MonthEditRepositories } from "@/modules/portfolio/application/ports/month-editing";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";

export type EditResult = { referenceDate: Date; undoToken: string | undefined };
export type EditExtras = { created?: CreatedEntities; assets?: AssetState[] } | void;
export type EditableMonthRef = { id: string; referenceDate: Date };

/**
 * Uma edição de competência (specs 043, 117 e 142): numa transação, trava o mês, confere que está aberto, fotografa
 * antes e depois e guarda o desfazer de dez minutos. Sem desfazer (o MCP), não fotografa. Erro esperado da regra
 * volta em `left`; qualquer outra falha vira "Nenhuma alteração foi aplicada", sem expor o motivo técnico.
 */
export class MonthEditor {
  constructor(
    private readonly unitOfWork: UnitOfWork<MonthEditRepositories>,
    private readonly undoEnabled: boolean,
  ) {}

  async edit(
    monthId: string,
    mutate: (repositories: MonthEditRepositories, month: EditableMonthRef) => Promise<EditExtras>,
  ): Promise<Either<MonthEditError, EditResult>> {
    try {
      const result = await this.unitOfWork.run(async (repositories) => {
        // Trava antes de ler o estado: duas edições do mesmo mês andam uma depois da outra (spec 117).
        await repositories.months.lock([monthId]);
        const month = assertEditable(await repositories.months.findById(monthId));
        const { undo } = repositories;
        const before = this.undoEnabled ? await undo.snapshot(month) : null;
        const extras = await mutate(repositories, month);
        const after = this.undoEnabled ? await undo.snapshot(month) : null;
        const undoToken =
          before && after
            ? await undo.save({
                kind: "restore",
                monthId: month.id,
                snapshot: before,
                fingerprint: undo.fingerprint(after),
                created: extras?.created,
                assets: extras?.assets,
              })
            : undefined;

        return { referenceDate: month.referenceDate, undoToken };
      });

      return right(result);
    } catch (error) {
      if (error instanceof MonthEditError) {
        return left(error);
      }

      console.error("A edição da competência falhou.", error);
      return left(new MonthEditError("Não foi possível salvar. Nenhuma alteração foi aplicada."));
    }
  }
}

/** Só um mês aberto (rascunho) aceita edição (spec 034); um mês fechado é aberto antes na linha do tempo. */
export function assertEditable(month: EditableMonth | null): EditableMonthRef {
  if (!month) {
    throw new MonthEditError("Esta competência não existe.");
  }

  if (month.status !== "DRAFT") {
    throw new MonthEditError("Este mês está fechado. Abra o mês na linha do tempo para editar.");
  }

  return { id: month.id, referenceDate: month.referenceDate };
}

/** Converte o erro esperado em `left`; os demais seguem como exceção. */
export async function expected<T>(operation: () => Promise<T>): Promise<Either<MonthEditError, T>> {
  try {
    return right(await operation());
  } catch (error) {
    if (error instanceof MonthEditError) {
      return left(error);
    }

    throw error;
  }
}

import type { Clock } from "@/core/clock";
import { left, right, type Either } from "@/core/either";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { UnitOfWork } from "@/core/unit-of-work";
import { formatCompetenceLong, type Competence } from "@/lib/competence";
import {
  IncomeUniqueConflict,
  type IncomeRepository,
  type IncomeUndoStore,
  type StoredFile,
  type StoredFileRemover,
} from "@/modules/income/application/ports/income";
import { IncomeMonth } from "@/modules/income/domain/entities/income-month";
import { Payslip } from "@/modules/income/domain/entities/payslip";
import {
  assertIncomeMonth,
  assertPayslipHours,
  IncomeEditError,
  MONTH_NOT_FOUND,
  monthTaken,
  PAID_HOURS_NOTE,
  UNDO_EXPIRED,
  UNDO_TTL_MS,
  type IncomeMonthInput,
  type PayslipHoursInput,
} from "@/modules/income/domain/income-edit-rules";
import type { PaymentLine } from "@/modules/income/domain/overtime";
import { cleanStatement, sameStatement, type PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Gravações de Renda (specs 088, 100, 103, 105, 107 e 131; F5 da spec 142, agregado desde a F7). O mês e o que grava
// junto (holerites, entradas, anexos, transcrição, horas pagas) entram numa transação só. O mês com holerites e
// entradas é o agregado `IncomeMonth`; o formato do banco é do mapper do adaptador. Os ids recebidos só indicam o
// registro; quem confere o dono é o repositório.

export type IncomeDependencies = {
  unitOfWork: UnitOfWork<IncomeRepository>;
  undo: IncomeUndoStore;
  files: StoredFileRemover;
  userId: string;
  clock: Clock;
};

export type PayslipHoursResult = {
  /** Pagamentos gravados (um por mês de trabalho). */
  payments: number;
  /** Pagamentos que este holerite tinha e saíram da distribuição. */
  removed: number;
  /** Linhas da transcrição gravadas; nulo se o mês do holerite não está em Recebimentos. */
  hourRecords: number | null;
};

/** Grava um holerite transcrito no mês, trocando o que for o mesmo (spec 131). */
async function writeStatement(income: IncomeRepository, monthId: string, statement: PayslipStatement, id?: string) {
  const replaced = (await income.statements(monthId)).filter((stored) => sameStatement(statement, stored)).map((stored) => stored.id);

  if (replaced.length > 0) {
    await income.deleteStatements(replaced);
  }

  return { id: await income.createStatement(monthId, cleanStatement(statement), id), replaced: replaced.length };
}

/** As mudanças de holerite que vêm com o salvar do mês: primeiro as exclusões, depois os lidos. */
async function applyStatements(income: IncomeRepository, monthId: string, statements: readonly PayslipStatement[] | undefined, removeIds?: readonly string[]) {
  if (removeIds && removeIds.length > 0) {
    await income.deleteStatements(removeIds, monthId);
  }

  for (const statement of statements ?? []) {
    await writeStatement(income, monthId, statement);
  }
}

const hoursOf = (lines: readonly PaymentLine[]) => {
  const of = (kind: PaymentLine["kind"]) => lines.find((line) => line.kind === kind)?.hours ?? 0;
  return { OVERTIME_50: of("OVERTIME_50"), OVERTIME_75: of("OVERTIME_75"), OVERTIME_100: of("OVERTIME_100") };
};

/**
 * Grava a distribuição confirmada das horas pagas por um holerite (spec 105) e a transcrição das horas dele (spec 094).
 * A distribuição substitui a que esse holerite já tinha e nunca toca nas de outros.
 */
async function applyPayslipHours(income: IncomeRepository, input: PayslipHoursInput): Promise<PayslipHoursResult> {
  assertPayslipHours(input);

  const paymentMonth = input.paymentMonth;
  const kept = input.allocations.filter((allocation) => allocation.lines.some((line) => line.hours > 0));
  const monthIds: string[] = [];

  for (const allocation of kept) {
    const id = await income.overtimeMonthAt(allocation.workMonth);

    if (!id) {
      throw new IncomeEditError(`${formatCompetenceLong(allocation.workMonth)} não tem horas extras lançadas. Lance as horas do mês antes de registrar o pagamento.`);
    }

    monthIds.push(id);
  }

  const removed = await income.deletePaymentsExcept(paymentMonth, monthIds);

  for (const [index, allocation] of kept.entries()) {
    await income.savePayment(monthIds[index], paymentMonth, hoursOf(allocation.lines), PAID_HOURS_NOTE);
  }

  // A transcrição só entra se o mês do holerite já está em Recebimentos.
  const incomeMonth = await income.monthAt(paymentMonth);
  let hourRecords: number | null = null;

  if (incomeMonth) {
    hourRecords = 0;

    for (const record of input.hourRecords) {
      await income.saveHourRecord(incomeMonth, record.kind, { paidHours: record.hours, paidAmount: record.amountCents, note: PAID_HOURS_NOTE });
      hourRecords += 1;
    }
  }

  return { payments: kept.length, removed, hourRecords };
}

async function expected<T>(operation: () => Promise<T>): Promise<Either<IncomeEditError, T>> {
  try {
    return right(await operation());
  } catch (error) {
    if (error instanceof IncomeEditError) {
      return left(error);
    }
    throw error;
  }
}

async function assertMonthFree(income: IncomeRepository, month: Competence, exceptId?: string) {
  if (await income.monthTaken(month, exceptId)) {
    throw new IncomeEditError(monthTaken(month));
  }
}

/** O mês de dinheiro de Renda, com tudo que grava junto, e o desfazer da exclusão. */
export class IncomeEditing {
  constructor(private readonly deps: IncomeDependencies) {}

  /**
   * Inclui um mês com os holerites. O id é escolhido pelo navegador: repetir o pedido encontra o mês já gravado e não
   * duplica. O mês é único por usuário.
   */
  createMonth(input: IncomeMonthInput & { requestId: string }): Promise<Either<IncomeEditError, { repeated: boolean }>> {
    return expected(async () => {
      assertIncomeMonth(input);

      try {
        return await this.deps.unitOfWork.run(async (income) => {
          // O mesmo pedido já gravado é repetição, não um mês ocupado.
          if (await income.exists(input.requestId)) {
            return { repeated: true };
          }

          await assertMonthFree(income, input.month);
          await income.create(IncomeMonth.open(input, new UniqueEntityId(input.requestId), this.deps.clock.now()));
          await income.linkDocuments(input.requestId, input.documentIds ?? []);
          await applyStatements(income, input.requestId, input.statements);

          if (input.overtime) {
            await applyPayslipHours(income, { paymentMonth: input.month, ...input.overtime });
          }

          return { repeated: false };
        });
      } catch (error) {
        if (!(error instanceof IncomeUniqueConflict)) {
          throw error;
        }

        if (await this.deps.unitOfWork.run((income) => income.exists(input.requestId))) {
          return { repeated: true };
        }

        // Outro pedido gravou o mesmo mês ao mesmo tempo.
        throw new IncomeEditError(monthTaken(input.month));
      }
    });
  }

  /** Salva o mês: os valores e a lista inteira de holerites, trocada de uma vez. */
  updateMonth(id: string, input: IncomeMonthInput): Promise<Either<IncomeEditError, void>> {
    return expected(async () => {
      assertIncomeMonth(input);
      let removedFiles: StoredFile[] = [];

      try {
        await this.deps.unitOfWork.run(async (income) => {
          const month = await income.findById(id);

          if (!month) {
            throw new IncomeEditError(MONTH_NOT_FOUND);
          }

          await assertMonthFree(income, input.month, id);
          month.change(input.month, input.values);
          month.replacePayslips(input.payslips.map(Payslip.fromInput));

          if (input.entries) {
            month.replaceEntries(input.entries, this.deps.clock.now());
          }

          // As horas extras que este recebimento pagou acompanham o mês quando ele muda (spec 105).
          const from = month.movedFrom;

          if (from) {
            const [moving, inTheWay] = await Promise.all([income.countPayments(from), income.countPayments(input.month)]);

            // Horas pagas de um holerite que não está em Recebimentos (de antes da spec 105) barram a troca.
            if (moving > 0 && inTheWay > 0) {
              throw new IncomeEditError(`Já há horas extras pagas registradas para ${formatCompetenceLong(input.month)}. Escolha outro mês para este recebimento.`);
            }

            if (moving > 0) {
              await income.movePayments(from, input.month);
            }
          }

          await income.save(month);
          await income.linkDocuments(id, input.documentIds ?? []);
          removedFiles = await income.removeDocuments(id, input.removeDocumentIds ?? []);
          await applyStatements(income, id, input.statements, input.removeStatementIds);

          if (input.overtime) {
            await applyPayslipHours(income, { paymentMonth: input.month, ...input.overtime });
          }
        });
      } catch (error) {
        throw error instanceof IncomeUniqueConflict ? new IncomeEditError(monthTaken(input.month)) : error;
      }

      await this.deps.files.remove(removedFiles);
    });
  }

  /** Liga a um mês já lançado um PDF guardado e ainda sem mês. */
  linkDocument(monthId: string, documentId: string): Promise<Either<IncomeEditError, void>> {
    return expected(() =>
      this.deps.unitOfWork.run(async (income) => {
        if (!(await income.exists(monthId))) {
          throw new IncomeEditError(MONTH_NOT_FOUND);
        }

        if ((await income.linkDocuments(monthId, [documentId])) === 0) {
          throw new IncomeEditError("Este PDF acabou de ser ligado a outro mês ou apagado. Confira e tente de novo.");
        }
      }),
    );
  }

  /** Remove só um PDF anexado ao mês; o resto do mês fica. O arquivo sai do armazenamento depois da transação. */
  removeDocument(monthId: string, documentId: string): Promise<Either<IncomeEditError, void>> {
    return expected(async () => {
      const removed = await this.deps.unitOfWork.run((income) => income.removeDocuments(monthId, [documentId]));

      if (removed.length === 0) {
        throw new IncomeEditError("PDF não encontrado neste mês. Atualize a página e tente de novo.");
      }

      await this.deps.files.remove(removed);
    });
  }

  /** Exclui o mês, os holerites e as horas dele. Devolve o token do desfazer; os PDFs saem com o mês. */
  deleteMonth(id: string): Promise<Either<IncomeEditError, { month: Competence; undoToken: string }>> {
    return expected(async () => {
      const deleted = await this.deps.unitOfWork.run((income) => income.deleteMonth(id));

      if (!deleted) {
        throw new IncomeEditError(MONTH_NOT_FOUND);
      }

      const undoToken = this.deps.undo.save({ userId: this.deps.userId, expiresAt: this.deps.clock.now().getTime() + UNDO_TTL_MS, bundle: deleted.bundle });
      // O desfazer devolve o mês, mas não os anexos.
      await this.deps.files.remove(deleted.files);
      return { month: deleted.bundle.month, undoToken };
    });
  }

  /** Desfaz uma exclusão recente do mesmo usuário. */
  undo(token: string): Promise<Either<IncomeEditError, void>> {
    return expected(async () => {
      const entry = this.deps.undo.read(token);

      if (!entry || entry.expiresAt < this.deps.clock.now().getTime()) {
        this.deps.undo.delete(token);
        throw new IncomeEditError(UNDO_EXPIRED);
      }

      // O retrato só volta para o próprio dono.
      if (entry.userId !== this.deps.userId) {
        throw new IncomeEditError(UNDO_EXPIRED);
      }

      await this.deps.unitOfWork.run(async (income) => {
        await assertMonthFree(income, entry.bundle.month);
        await income.restoreMonth(entry.bundle);
      });

      this.deps.undo.delete(token);
    });
  }

  /** Grava a distribuição confirmada das horas pagas e a transcrição delas, numa transação. */
  savePayslipHours(input: PayslipHoursInput): Promise<Either<IncomeEditError, PayslipHoursResult>> {
    return expected(() => this.deps.unitOfWork.run((income) => applyPayslipHours(income, input)));
  }

  /** Grava um holerite num mês já lançado (MCP). O `requestId` vira o id do holerite: repetir o pedido não grava de novo. */
  saveStatement(month: Competence, statement: PayslipStatement, requestId: string): Promise<Either<IncomeEditError, { id: string; repeated: boolean; replaced: number }>> {
    return expected(() =>
      this.deps.unitOfWork.run(async (income) => {
        if (await income.statementExists(requestId)) {
          return { id: requestId, repeated: true, replaced: 0 };
        }

        const monthId = await income.monthAt(month);

        if (!monthId) {
          throw new IncomeEditError(`${formatCompetenceLong(month)} ainda não está lançado. Lance o mês antes de guardar o holerite.`);
        }

        return { ...(await writeStatement(income, monthId, statement, requestId)), repeated: false };
      }),
    );
  }

  deleteStatement(id: string): Promise<Either<IncomeEditError, void>> {
    return expected(async () => {
      if ((await this.deps.unitOfWork.run((income) => income.deleteStatements([id]))) === 0) {
        throw new IncomeEditError("Holerite não encontrado. Atualize a página e tente de novo.");
      }
    });
  }
}

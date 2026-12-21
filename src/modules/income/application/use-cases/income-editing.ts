import type { Clock } from "@/core/clock";
import { left, right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import { competenceDate, competenceOf, formatCompetenceLong, type Competence } from "@/lib/competence";
import { centsToDecimal, type Cents } from "@/lib/money";
import { redactIdentifiers } from "@/modules/documents/domain/redaction";
import {
  IncomeUniqueConflict,
  type IncomeRepository,
  type IncomeUndoStore,
  type StatementRow,
  type StoredFile,
  type StoredFileRemover,
} from "@/modules/income/application/ports/income";
import type { IncomeValues } from "@/modules/income/domain/income";
import {
  assertIncomeMonth,
  assertPayslipHours,
  IncomeEditError,
  MONTH_NOT_FOUND,
  monthTaken,
  PAID_HOURS_NOTE,
  UNDO_EXPIRED,
  UNDO_TTL_MS,
  type EntryInput,
  type IncomeMonthInput,
  type PayslipHoursInput,
  type PayslipInput,
} from "@/modules/income/domain/income-edit-rules";
import { OVERTIME_PAY_KINDS, type PaymentLine } from "@/modules/income/domain/overtime";
import { sameStatement, type PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Gravações de Renda (specs 088, 100, 103, 105, 107 e 131; F5 da spec 142). O mês e o que grava junto (holerites,
// entradas, anexos, transcrição, horas pagas) entram numa transação só. Os ids recebidos só indicam o registro; quem
// confere o dono é o repositório.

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

const decimal = (cents: Cents | null) => (cents === null ? null : centsToDecimal(cents));
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

// As colunas antigas `net_income` e `meal_voucher` não são mais lidas nem gravadas (spec 107).
const monthValues = (values: IncomeValues) => ({
  cardSpend: decimal(values.cardSpendCents),
  pixSpend: decimal(values.pixSpendCents),
  mealVoucherSpend: decimal(values.mealVoucherSpendCents),
});

const payslipRow = (payslip: PayslipInput) => ({
  kind: payslip.kind,
  label: payslip.label?.trim() || null,
  employer: payslip.employer.trim().replace(/\s+/g, " "),
  startsOn: day(payslip.startsOn),
  endsOn: day(payslip.endsOn),
  grossSalary: centsToDecimal(payslip.grossCents),
  netSalary: centsToDecimal(payslip.netCents),
  prorated: payslip.prorated,
  taxable: payslip.taxable,
});

/** Gravadas no mesmo instante: o milissegundo a mais guarda a ordem digitada. */
const entryRows = (entries: readonly EntryInput[], now: number) =>
  entries.map((entry, index) => ({
    createdAt: new Date(now + index),
    kind: entry.kind,
    label: entry.kind === "OTHER" ? entry.label?.trim().replace(/\s+/g, " ") || null : null,
    amount: centsToDecimal(entry.amountCents),
  }));

/** Sem identificadores e dentro do limite do campo: o marcador pode ser maior que o que substitui. */
const clean = (text: string | null, max: number) => (text === null ? null : redactIdentifiers(text.replace(/\s+/g, " ").trim()).slice(0, max).trim() || null);

function statementRow(statement: PayslipStatement): StatementRow {
  return {
    employer: clean(statement.employer, 120),
    reference: clean(statement.reference, 40),
    paymentDate: statement.paymentDate ? day(statement.paymentDate) : null,
    earningsTotal: decimal(statement.earningsCents),
    deductionsTotal: decimal(statement.deductionsCents),
    netTotal: decimal(statement.netCents),
    sourceName: clean(statement.sourceName, 120),
    lines: statement.lines.map((line, position) => ({
      position,
      code: clean(line.code, 20),
      description: clean(line.description, 120) ?? "-",
      quantity: clean(line.quantity, 30),
      amount: centsToDecimal(line.amountCents),
      column: line.column,
    })),
  };
}

/** Grava um holerite transcrito no mês, trocando o que for o mesmo (spec 131). */
async function writeStatement(income: IncomeRepository, monthId: string, statement: PayslipStatement, id?: string) {
  const replaced = (await income.statements(monthId)).filter((stored) => sameStatement(statement, stored)).map((stored) => stored.id);

  if (replaced.length > 0) {
    await income.deleteStatements(replaced);
  }

  return { id: await income.createStatement(monthId, statementRow(statement), id), replaced: replaced.length };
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

const hoursOf = (lines: readonly PaymentLine[], kind: (typeof OVERTIME_PAY_KINDS)[number]) => lines.find((line) => line.kind === kind)?.hours ?? 0;

/**
 * Grava a distribuição confirmada das horas pagas por um holerite (spec 105) e a transcrição das horas dele (spec 094).
 * A distribuição substitui a que esse holerite já tinha e nunca toca nas de outros.
 */
async function applyPayslipHours(income: IncomeRepository, input: PayslipHoursInput): Promise<PayslipHoursResult> {
  assertPayslipHours(input);

  const paymentMonth = competenceDate(input.paymentMonth);
  const kept = input.allocations.filter((allocation) => allocation.lines.some((line) => line.hours > 0));
  const monthIds: string[] = [];

  for (const allocation of kept) {
    const id = await income.overtimeMonthAt(competenceDate(allocation.workMonth));

    if (!id) {
      throw new IncomeEditError(`${formatCompetenceLong(allocation.workMonth)} não tem horas extras lançadas. Lance as horas do mês antes de registrar o pagamento.`);
    }

    monthIds.push(id);
  }

  const removed = await income.deletePaymentsExcept(paymentMonth, monthIds);

  for (const [index, allocation] of kept.entries()) {
    await income.savePayment(
      monthIds[index],
      paymentMonth,
      {
        hours50: centsToDecimal(hoursOf(allocation.lines, "OVERTIME_50")),
        hours75: centsToDecimal(hoursOf(allocation.lines, "OVERTIME_75")),
        hours100: centsToDecimal(hoursOf(allocation.lines, "OVERTIME_100")),
      },
      PAID_HOURS_NOTE,
    );
  }

  // A transcrição só entra se o mês do holerite já está em Recebimentos.
  const incomeMonth = await income.monthAt(paymentMonth);
  let hourRecords: number | null = null;

  if (incomeMonth) {
    hourRecords = 0;

    for (const record of input.hourRecords) {
      await income.saveHourRecord(incomeMonth, record.kind, { paidHours: centsToDecimal(record.hours), paidAmount: centsToDecimal(record.amountCents), note: PAID_HOURS_NOTE });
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
  if (await income.monthTaken(competenceDate(month), exceptId)) {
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
          if (await income.monthExists(input.requestId)) {
            return { repeated: true };
          }

          await assertMonthFree(income, input.month);
          await income.createMonth(input.requestId, competenceDate(input.month), monthValues(input.values));
          await income.replacePayslips(input.requestId, input.payslips.map(payslipRow));

          if (input.entries && input.entries.length > 0) {
            await income.replaceEntries(input.requestId, entryRows(input.entries, this.deps.clock.now().getTime()));
          }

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

        if (await this.deps.unitOfWork.run((income) => income.monthExists(input.requestId))) {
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
          const current = await income.month(id);

          if (!current) {
            throw new IncomeEditError(MONTH_NOT_FOUND);
          }

          await assertMonthFree(income, input.month, id);
          await income.updateMonth(id, competenceDate(input.month), monthValues(input.values));

          // As horas extras que este recebimento pagou acompanham o mês quando ele muda (spec 105).
          if (competenceOf(current.month) !== input.month) {
            const target = competenceDate(input.month);
            const [moving, inTheWay] = await Promise.all([income.countPayments(current.month), income.countPayments(target)]);

            // Horas pagas de um holerite que não está em Recebimentos (de antes da spec 105) barram a troca.
            if (moving > 0 && inTheWay > 0) {
              throw new IncomeEditError(`Já há horas extras pagas registradas para ${formatCompetenceLong(input.month)}. Escolha outro mês para este recebimento.`);
            }

            if (moving > 0) {
              await income.movePayments(current.month, target);
            }
          }

          await income.replacePayslips(id, input.payslips.map(payslipRow));

          if (input.entries) {
            await income.replaceEntries(id, entryRows(input.entries, this.deps.clock.now().getTime()));
          }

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
      return { month: competenceOf(deleted.bundle.month), undoToken };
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
        await assertMonthFree(income, competenceOf(entry.bundle.month));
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

        const monthId = await income.monthAt(competenceDate(month));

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

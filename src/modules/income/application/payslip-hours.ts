import type { Either } from "@/core/either";
import { getIncomeContext } from "@/modules/income/application/income-db";
import type { PayslipHoursResult } from "@/modules/income/application/use-cases/income-editing";
import { makeIncomeEditing } from "@/modules/income/composition/income";
import type { IncomeEditError, PayslipHoursInput } from "@/modules/income/domain/income-edit-rules";

// Horas extras que um recebimento pagou (specs 101 e 105). Desde a F5 da spec 142 a regra está em
// `IncomeEditing.savePayslipHours` e roda também dentro da gravação do mês.

export type { PayslipHoursInput } from "@/modules/income/domain/income-edit-rules";
export type { PayslipHoursResult } from "@/modules/income/application/use-cases/income-editing";

function unwrap<T>(result: Either<IncomeEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Grava a distribuição confirmada do recebimento e a transcrição das horas dele, numa transação. */
export async function savePayslipHours(input: PayslipHoursInput): Promise<PayslipHoursResult> {
  return unwrap(await makeIncomeEditing(await getIncomeContext()).savePayslipHours(input));
}

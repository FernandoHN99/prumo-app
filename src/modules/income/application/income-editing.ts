import type { Either } from "@/core/either";
import { getIncomeContext } from "@/modules/income/application/income-db";
import { makeIncomeEditing } from "@/modules/income/composition/income";
import type { IncomeEditError, IncomeMonthInput } from "@/modules/income/domain/income-edit-rules";

// Gravações de Renda (spec 088). Desde a F5 da spec 142 a regra está em `application/use-cases/income-editing.ts`;
// aqui ficam as entradas da tela e do MCP, com o cliente da área (concessão conferida, usuário da sessão). Um erro
// esperado vira `IncomeEditError`, como sempre.

export { IncomeEditError } from "@/modules/income/domain/income-edit-rules";
export type { EntryInput, IncomeMonthInput, PayslipInput } from "@/modules/income/domain/income-edit-rules";

async function income() {
  return makeIncomeEditing(await getIncomeContext());
}

function unwrap<T>(result: Either<IncomeEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Inclui um mês com os holerites; repetir o pedido não duplica. */
export async function createIncomeMonth(input: IncomeMonthInput & { requestId: string }): Promise<{ repeated: boolean }> {
  return unwrap(await (await income()).createMonth(input));
}

/** Salva o mês: os valores e a lista inteira de holerites, trocada de uma vez. */
export async function updateIncomeMonth(id: string, input: IncomeMonthInput) {
  unwrap(await (await income()).updateMonth(id, input));
}

/** Exclui o mês, os holerites e as horas dele. Devolve o token do desfazer. */
export async function deleteIncomeMonth(id: string) {
  return unwrap(await (await income()).deleteMonth(id));
}

/** Desfaz uma exclusão recente do mesmo usuário. */
export async function undoIncomeChange(token: string) {
  unwrap(await (await income()).undo(token));
}

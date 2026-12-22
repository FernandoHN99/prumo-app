import type { Either } from "@/core/either";
import { getIncomeContext } from "@/modules/income/application/income-db";
import { makeOvertimeEditing } from "@/modules/income/composition/overtime";
import type { IncomeEditError } from "@/modules/income/domain/income-edit-rules";
import type { EntryInput, RuleInput } from "@/modules/income/domain/overtime-edit-rules";

// Gravações das horas extras (spec 098). Desde a F5 da spec 142 a regra está em
// `application/use-cases/overtime-editing.ts` e em `domain/overtime-edit-rules.ts`; aqui ficam as entradas da tela e
// do MCP, com o cliente de Renda (concessão conferida, usuário da sessão).

export { periodProblem, ruleProblem, type EntryInput, type PaymentInput, type RuleInput } from "@/modules/income/domain/overtime-edit-rules";

async function overtime() {
  return makeOvertimeEditing(await getIncomeContext());
}

function unwrap<T>(result: Either<IncomeEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Salva o mês do formulário único (declaração, tipo dos dias e pagamentos). Devolve o id do mês. */
export async function saveOvertimeEntry(input: EntryInput) {
  return unwrap(await (await overtime()).saveEntry(input));
}

/** Troca o tipo de dias da folha e refaz as horas do mês por ela (MCP; na tela, faz parte do salvar do formulário). */
export async function changeOvertimeDayTypes(monthId: string, changes: EntryInput["dayTypes"]) {
  unwrap(await (await overtime()).changeDayTypes(monthId, changes));
}

/** Exclui o mês de trabalho com os dias e os pagamentos dele. Devolve o token do desfazer. */
export async function deleteOvertimeMonth(id: string) {
  return unwrap(await (await overtime()).deleteMonth(id));
}

/** Desfaz a exclusão recente de um mês, do mesmo usuário. */
export async function undoOvertimeChange(token: string) {
  unwrap(await (await overtime()).undo(token));
}

/** Troca as versões da regra de uma vez e recalcula os meses importados. */
export async function saveOvertimeRules(rules: RuleInput[]) {
  unwrap(await (await overtime()).saveRules(rules));
}

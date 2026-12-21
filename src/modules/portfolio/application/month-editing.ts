import { editingDependencies, unwrap } from "@/modules/portfolio/application/editing-session";
import type { PositionAddition } from "@/modules/portfolio/application/use-cases/month-editing/add-position";
import type { PositionEdit } from "@/modules/portfolio/application/use-cases/month-editing/edit-position";
import type { QuoteInput } from "@/modules/portfolio/application/use-cases/month-editing/update-month-quotes";
import {
  makeAddPosition,
  makeCloneLatestMonth,
  makeEditPosition,
  makeRemovePosition,
  makeSetMonthOpen,
  makeUndoChange,
  makeUpdateMonthQuotes,
} from "@/modules/portfolio/composition/month-editing";

// Edição da carteira (specs 043, 056, 117 e outras). Desde a F4 da spec 142 a regra está nos casos de uso de
// `application/use-cases/month-editing/`; aqui ficam as entradas que a tela, o MCP e as movimentações já usam, com o
// usuário da operação (sessão ou `runAsUser`) e o desfazer ligado só fora do MCP. Um erro esperado vira
// `MonthEditError`, como sempre.

export { MonthEditError, parseDecimal, transactionDay, type AllocationInput } from "@/modules/portfolio/domain/month-edit-rules";
export type { NewAccountInput, NewAssetInput, PositionAddition } from "@/modules/portfolio/application/use-cases/month-editing/add-position";
export type { PositionEdit } from "@/modules/portfolio/application/use-cases/month-editing/edit-position";
export type { QuoteInput } from "@/modules/portfolio/application/use-cases/month-editing/update-month-quotes";

/** Inclui uma posição pelo formulário (spec 043). */
export async function addPosition(input: { monthId: string; addition: PositionAddition }) {
  return unwrap(await makeAddPosition(await editingDependencies()).execute(input));
}

/** Edita estratégia, rateio e atributos do ativo de uma posição (spec 043). */
export async function editPosition(input: { monthId: string; edit: PositionEdit }) {
  return unwrap(await makeEditPosition(await editingDependencies()).execute(input));
}

/** Remove uma posição da competência (spec 043), com desfazer. */
export async function removePosition(input: { monthId: string; positionId: string }) {
  return unwrap(await makeRemovePosition(await editingDependencies()).execute(input));
}

/** Cotações digitadas à mão (spec 028). */
export async function updateMonthQuotes(input: { monthId: string; quotes: QuoteInput[] }) {
  return unwrap(await makeUpdateMonthQuotes(await editingDependencies()).execute(input));
}

/** Cria o mês seguinte à competência mais recente (spec 021), com desfazer. */
export async function cloneLatestMonth() {
  return unwrap(await makeCloneLatestMonth(await editingDependencies()).execute());
}

/** Desfaz a última alteração de uma competência (spec 117). */
export async function undoChange(token: string) {
  return unwrap(await makeUndoChange(await editingDependencies()).execute(token));
}

/** Abre ou fecha um mês (spec 034). */
export async function setMonthOpen(input: { monthId: string; open: boolean }) {
  unwrap(await makeSetMonthOpen(await editingDependencies()).execute(input));
}

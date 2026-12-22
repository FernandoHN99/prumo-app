import type { Either } from "@/core/either";
import { competenceOf, formatCompetenceLong } from "@/lib/competence";
import { StorageError } from "@/modules/documents/domain/storage";
import { isPayslipPdf, storePayslipPdf } from "@/modules/income/application/income-documents";
import { getIncomeContext } from "@/modules/income/application/income-db";
import { makeIncomeEditing } from "@/modules/income/composition/income";
import { IncomeEditError, MONTH_NOT_FOUND, type IncomeMonthInput } from "@/modules/income/domain/income-edit-rules";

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

/** Guarda um PDF e o liga a um mês já lançado (MCP; na tela, o anexo entra no salvar do mês). O mesmo PDF não entra duas vezes. */
export async function attachIncomeDocument(monthId: string, bytes: Uint8Array, name: unknown): Promise<{ id: string; repeated: boolean }> {
  const { prisma } = await getIncomeContext();

  // Antes de guardar: sem o mês, o arquivo ficaria solto até a limpeza.
  const month = await prisma.incomeMonth.findFirst({ where: { id: monthId }, select: { month: true } });
  if (!month) throw new IncomeEditError(MONTH_NOT_FOUND);
  if (!isPayslipPdf(bytes)) throw new IncomeEditError("O arquivo precisa ser um PDF de até 2 MB.");

  const document = await storePayslipPdf(bytes, name).catch((error: unknown) => {
    if (!(error instanceof StorageError)) throw error;
    console.error("Falha ao guardar o PDF do holerite:", error.message);
    throw new IncomeEditError("Não consegui guardar o PDF agora. Tente de novo.");
  });
  if (!document) throw new IncomeEditError("Não há onde guardar o PDF neste ambiente.");

  if (document.month) {
    if (document.month === competenceOf(month.month)) return { id: document.id, repeated: true };
    throw new IncomeEditError(`Este PDF já está anexado a ${formatCompetenceLong(document.month)}.`);
  }

  unwrap(await (await income()).linkDocument(monthId, document.id));
  return { id: document.id, repeated: false };
}

/** Remove só um PDF anexado ao mês (MCP; na tela, faz parte do salvar do mês). */
export async function removeIncomeDocument(monthId: string, documentId: string) {
  unwrap(await (await income()).removeDocument(monthId, documentId));
}

/** Exclui o mês, os holerites e as horas dele. Devolve o token do desfazer. */
export async function deleteIncomeMonth(id: string) {
  return unwrap(await (await income()).deleteMonth(id));
}

/** Desfaz uma exclusão recente do mesmo usuário. */
export async function undoIncomeChange(token: string) {
  unwrap(await (await income()).undo(token));
}

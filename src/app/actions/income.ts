"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { ModuleAccessError } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import {
  createIncomeMonth,
  deleteIncomeMonth,
  IncomeEditError,
  undoIncomeChange,
  updateIncomeMonth,
} from "@/modules/income/application/income-editing";
import { deleteIncomeMonthSchema, incomeId, saveIncomeMonthSchema, toIncomeMonthInput } from "@/modules/income/application/income-input";

// Ações de Recebimentos (spec 088). Cada uma confere a sessão, valida a
// entrada aqui no servidor e grava pelo cliente da área, que confere a
// concessão e o dono. Valores chegam como texto e viram centavos exatos.

export type IncomeActionResult =
  | { ok: true; message: string; undoToken?: string }
  | { ok: false; message: string };

const INVALID = "Revise os campos do mês e tente novamente.";

export async function saveIncomeMonthAction(input: unknown): Promise<IncomeActionResult> {
  const parsed = saveIncomeMonthSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: INVALID };
  }

  return run(async () => {
    const data = parsed.data;
    const month = toIncomeMonthInput(data);

    if ("id" in data) {
      await updateIncomeMonth(data.id, month);
      return { ok: true, message: "Mês salvo." };
    }

    const result = await createIncomeMonth({ ...month, requestId: data.requestId });
    return { ok: true, message: result.repeated ? "Este mês já tinha sido incluído." : "Mês incluído." };
  });
}

export async function deleteIncomeMonthAction(input: unknown): Promise<IncomeActionResult> {
  const parsed = deleteIncomeMonthSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Escolha o mês para excluir." };
  }

  return run(async () => {
    const result = await deleteIncomeMonth(parsed.data.id);
    return { ok: true, message: "Mês excluído.", undoToken: result.undoToken };
  });
}

export async function undoIncomeChangeAction(token: unknown): Promise<IncomeActionResult> {
  const parsed = incomeId.safeParse(token);

  if (!parsed.success) {
    return { ok: false, message: "Não é mais possível desfazer esta alteração." };
  }

  return run(async () => {
    await undoIncomeChange(parsed.data);
    return { ok: true, message: "Alteração desfeita." };
  });
}

async function run(operation: () => Promise<IncomeActionResult>): Promise<IncomeActionResult> {
  // Sem sessão, leva à entrada (spec 050), fora do try para não virar erro.
  await requireSessionUser();

  try {
    const result = await operation();
    // A Previdência lê os holerites daqui (spec 089).
    revalidatePath("/recebimentos");
    revalidatePath("/recebimentos/horas-extras");
    revalidatePath("/previdencia");
    return result;
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof ModuleAccessError) {
      return { ok: false, message: "Esta área não está disponível para a sua conta." };
    }

    return {
      ok: false,
      message: error instanceof IncomeEditError ? error.message : "Não foi possível concluir a operação.",
    };
  }
}

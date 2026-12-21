"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import type { IncomeActionResult } from "@/app/actions/income";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import { IncomeEditError } from "@/modules/income/application/income-db";
import { deleteOvertimeMonth, saveOvertimeEntry, saveOvertimeRules, undoOvertimeChange } from "@/modules/income/application/overtime-editing";
import {
  deleteOvertimeMonthSchema,
  overtimeId,
  saveOvertimeEntrySchema,
  saveOvertimeRulesSchema,
} from "@/modules/income/application/overtime-input";

// Ações das Horas extras (spec 098). Como as de Recebimentos: conferem a
// sessão, validam aqui e gravam pelo cliente da área, que confere a concessão
// e o dono. Horas chegam como texto ("9", "9,5", "9:30") e viram centésimos.

/**
 * O formulário único do mês (declaração, folha e pagamentos). A folha, quando
 * anexada, já foi gravada pela rota de importação; aqui entram as horas como
 * estão nos campos, o tipo dos dias, os ajustes e os pagamentos (só as horas).
 */
export async function saveOvertimeEntryAction(input: unknown): Promise<IncomeActionResult> {
  const parsed = saveOvertimeEntrySchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise as horas do mês e dos pagamentos." };
  }

  return run(async () => {
    const { weekday, weekdayBeyond, saturday, sunday, holiday, ...data } = parsed.data;
    await saveOvertimeEntry({ ...data, totals: { weekday, weekdayBeyond, saturday, sunday, holiday } });
    return { ok: true, message: data.id ? "Mês salvo." : "Horas lançadas." };
  });
}

export async function deleteOvertimeMonthAction(input: unknown): Promise<IncomeActionResult> {
  const parsed = deleteOvertimeMonthSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Escolha o mês para excluir." };
  }

  return run(async () => {
    const result = await deleteOvertimeMonth(parsed.data.id);
    return { ok: true, message: "Mês excluído.", undoToken: result.undoToken };
  });
}

export async function undoOvertimeChangeAction(token: unknown): Promise<IncomeActionResult> {
  const parsed = overtimeId.safeParse(token);

  if (!parsed.success) {
    return { ok: false, message: "Não é mais possível desfazer esta alteração." };
  }

  return run(async () => {
    await undoOvertimeChange(parsed.data);
    return { ok: true, message: "Alteração desfeita." };
  });
}

export async function saveOvertimeRulesAction(input: unknown): Promise<IncomeActionResult> {
  const parsed = saveOvertimeRulesSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os campos da regra e tente novamente." };
  }

  return run(async () => {
    await saveOvertimeRules(parsed.data.rules);
    return { ok: true, message: "Regras salvas." };
  });
}

async function run(operation: () => Promise<IncomeActionResult>): Promise<IncomeActionResult> {
  await requireSessionUser();

  try {
    const result = await operation();
    // As horas são lançadas no formulário do mês, aberto nas duas telas (spec 129).
    revalidatePath("/recebimentos");
    revalidatePath("/recebimentos/horas-extras");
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

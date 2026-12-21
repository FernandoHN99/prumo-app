"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import { targetPlanSchema } from "@/modules/portfolio/application/edit-input";
import { getMonthContext } from "@/modules/portfolio/application/get-month-context";
import { getTargetEditor, type TargetEditorResult } from "@/modules/portfolio/application/get-target-editor";
import { ensureDefaultTargetPlan, saveTargetPlan, TargetPlanError } from "@/modules/portfolio/application/target-plan-editing";

export type TargetPlanActionResult = { ok: boolean; message: string };

/**
 * Carrega o editor de metas quando o modal "Ajustes" da Visão geral abre (spec 116), para a Visão geral não pagar a
 * consulta toda vez. Sem metas, cria as padrão a partir das categorias da carteira (spec 048), como a página fazia.
 */
export async function loadTargetEditorAction(month?: string): Promise<TargetEditorResult> {
  await requireSessionUser();
  const { selected } = await getMonthContext(month);
  let result = await getTargetEditor(selected?.referenceDate);

  if (result.state === "missing" && (await ensureDefaultTargetPlan().catch(() => null)) === "created") {
    result = await getTargetEditor(selected?.referenceDate);
  }

  return result;
}

export async function saveTargetPlanAction(input: unknown): Promise<TargetPlanActionResult> {
  await requireSessionUser();
  const parsed = targetPlanSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os percentuais informados." };
  }

  try {
    await saveTargetPlan(parsed.data);
    revalidatePath("/");
    return { ok: true, message: "Metas salvas. Elas passam a valer em todas as análises." };
  } catch (error) {
    unstable_rethrow(error);
    return {
      ok: false,
      message:
        error instanceof TargetPlanError
          ? error.message
          : error instanceof ModuleAccessError
            ? "Esta área não está disponível para a sua conta."
            : "Não foi possível salvar as metas.",
    };
  }
}

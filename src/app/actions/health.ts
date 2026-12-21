"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { ModuleAccessError } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import {
  createMedication,
  deleteDoses,
  deleteMedication,
  HealthEditError,
  registerDoses,
  setMedicationArchived,
  updateDose,
  updateMedication,
} from "@/modules/health/application/health-editing";
import {
  archiveMedicationSchema,
  createMedicationSchema,
  deleteDosesSchema,
  deleteMedicationSchema,
  registerDosesSchema,
  updateDoseSchema,
  updateMedicationSchema,
} from "@/modules/health/application/health-input";

// Ações de Saúde (spec 120). Cada uma confere a sessão, valida a entrada aqui no servidor e grava pelo
// cliente da área, que confere a concessão `HEALTH` e o dono. A tela usa o `id` da dose como idempotência.

export type HealthActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string };

const INVALID_MEDICATION = "Revise o nome, a dose e a unidade do remédio.";
const INVALID_DOSE = "Revise a dose, a data e a hora, e o motivo (até 280 caracteres).";

export async function createMedicationAction(input: unknown): Promise<HealthActionResult> {
  const parsed = createMedicationSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: INVALID_MEDICATION };
  }

  return run(async () => {
    const { id } = await createMedication(parsed.data);
    return { ok: true, message: "Remédio cadastrado.", id };
  });
}

export async function updateMedicationAction(input: unknown): Promise<HealthActionResult> {
  const parsed = updateMedicationSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: INVALID_MEDICATION };
  }

  return run(async () => {
    const { id, ...fields } = parsed.data;
    await updateMedication(id, fields);
    return { ok: true, message: "Remédio salvo." };
  });
}

export async function archiveMedicationAction(input: unknown): Promise<HealthActionResult> {
  const parsed = archiveMedicationSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Remédio não encontrado." };
  }

  return run(async () => {
    await setMedicationArchived(parsed.data.id, parsed.data.archived);
    return { ok: true, message: parsed.data.archived ? "Remédio arquivado." : "Remédio reativado." };
  });
}

export async function deleteMedicationAction(input: unknown): Promise<HealthActionResult> {
  const parsed = deleteMedicationSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Remédio não encontrado." };
  }

  return run(async () => {
    await deleteMedication(parsed.data.id);
    return { ok: true, message: "Remédio excluído." };
  });
}

export async function registerDoseAction(input: unknown): Promise<HealthActionResult> {
  const parsed = registerDosesSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: INVALID_DOSE };
  }

  return run(async () => {
    const result = await registerDoses(parsed.data.doses);

    return { ok: true, message: result.created === 0 ? "Esta dose já tinha sido registrada." : "Dose registrada." };
  });
}

export async function updateDoseAction(input: unknown): Promise<HealthActionResult> {
  const parsed = updateDoseSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: INVALID_DOSE };
  }

  return run(async () => {
    const { id, ...fields } = parsed.data;
    await updateDose(id, fields);
    return { ok: true, message: "Dose salva." };
  });
}

export async function deleteDoseAction(input: unknown): Promise<HealthActionResult> {
  const parsed = deleteDosesSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Dose não encontrada." };
  }

  return run(async () => {
    const count = await deleteDoses(parsed.data.ids);
    return { ok: true, message: count === 1 ? "Dose apagada." : `${count} doses apagadas.` };
  });
}

async function run(operation: () => Promise<HealthActionResult>): Promise<HealthActionResult> {
  // Sem sessão, leva à entrada (spec 050), fora do try para não virar erro.
  await requireSessionUser();

  try {
    const result = await operation();
    revalidatePath("/remedios");
    return result;
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof ModuleAccessError) {
      return { ok: false, message: "Esta área não está disponível para a sua conta." };
    }

    return {
      ok: false,
      message: error instanceof HealthEditError ? error.message : "Não foi possível concluir a operação.",
    };
  }
}

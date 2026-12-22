"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { ModuleAccessError } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import {
  deleteAdjustment,
  deleteCheckIn,
  deleteEvent,
  deletePhase,
  deletePhoto,
  deletePlan,
  DietEditError,
  removePlanFile,
  saveAdjustment,
  saveCheckIn,
  saveEvent,
  saveItemMacros,
  savePhase,
  savePlan,
  updatePhotoFields,
} from "@/modules/diet/application/diet-editing";
import { deleteFood, listFoods, type DietFoodView } from "@/modules/diet/application/diet-foods";
import {
  adjustmentSchema,
  checkInSchema,
  deleteSchema,
  eventSchema,
  itemMacrosSchema,
  phaseSchema,
  photoFieldsSchema,
  savePlanSchema,
} from "@/modules/diet/application/diet-input";

// Ações da Dieta (spec 137). Cada uma confere a sessão, valida a entrada aqui no servidor e grava pelo cliente da
// área, que confere a concessão `DIET` e o dono. Os arquivos (fotos e PDF) chegam pelas rotas de `api/dieta`,
// porque passam do limite de corpo das Server Actions.

export type DietActionResult = { ok: true; message: string; id?: string } | { ok: false; message: string };

type Schema<T> = { safeParse(input: unknown): { success: true; data: T } | { success: false } };

function action<T>(schema: Schema<T>, invalid: string, operation: (input: T) => Promise<string>) {
  return async (input: unknown): Promise<DietActionResult> => {
    const parsed = schema.safeParse(input);

    if (!parsed.success) {
      return { ok: false, message: invalid };
    }

    await requireSessionUser();

    try {
      const message = await operation(parsed.data);
      revalidatePath("/dieta", "layout");
      return { ok: true, message, id: (parsed.data as { id?: string }).id };
    } catch (error) {
      unstable_rethrow(error);

      if (error instanceof ModuleAccessError) {
        return { ok: false, message: "Esta área não está disponível para a sua conta." };
      }

      return { ok: false, message: error instanceof DietEditError ? error.message : "Não foi possível concluir a operação." };
    }
  };
}

const saved = (created: boolean, what: string) => (created ? `${what} cadastrado.` : `${what} salvo.`);

export const savePlanAction = action(savePlanSchema, "Revise o rótulo e as datas da dieta.", async (input) => {
  const { created } = await savePlan(input);
  return created ? "Dieta cadastrada." : "Dieta salva.";
});

export const saveItemMacrosAction = action(itemMacrosSchema, "Revise as calorias e os macros (números positivos).", async (input) => {
  await saveItemMacros(input);
  return "Macros salvos.";
});

export const deletePlanAction = action(deleteSchema, "Dieta não encontrada.", async ({ id }) => {
  await deletePlan(id);
  return "Dieta apagada.";
});

export const removePlanFileAction = action(deleteSchema, "Dieta não encontrada.", async ({ id }) => {
  await removePlanFile(id);
  return "PDF removido.";
});

export const deleteFoodAction = action(deleteSchema, "Alimento não encontrado.", async ({ id }) => {
  await deleteFood(id);
  return "Alimento apagado.";
});

/** O cadastro de alimentos, lido só quando o usuário abre a lista; nulo se não deu para ler. */
export async function listFoodsAction(): Promise<DietFoodView[] | null> {
  await requireSessionUser();

  try {
    return await listFoods();
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

export const saveCheckInAction = action(checkInSchema, "Revise a data, o peso (20 a 400 kg) e a nota de adesão (0 a 10).", async (input) => {
  const { created } = await saveCheckIn(input);
  return saved(created, "Check-in");
});

export const deleteCheckInAction = action(deleteSchema, "Check-in não encontrado.", async ({ id }) => {
  await deleteCheckIn(id);
  return "Check-in apagado, com as fotos dele.";
});

export const savePhaseAction = action(phaseSchema, "Revise o nome, o tipo e as datas da fase.", async (input) => {
  const { created } = await savePhase(input);
  return created ? "Fase cadastrada." : "Fase salva.";
});

export const deletePhaseAction = action(deleteSchema, "Fase não encontrada.", async ({ id }) => {
  await deletePhase(id);
  return "Fase apagada.";
});

export const saveEventAction = action(eventSchema, "Revise a data e a descrição (até 280 caracteres).", async (input) => {
  const { created } = await saveEvent(input);
  return saved(created, "Evento");
});

export const deleteEventAction = action(deleteSchema, "Evento não encontrado.", async ({ id }) => {
  await deleteEvent(id);
  return "Evento apagado.";
});

export const saveAdjustmentAction = action(adjustmentSchema, "Revise a data e a descrição do ajuste.", async (input) => {
  const { created } = await saveAdjustment(input);
  return saved(created, "Ajuste");
});

export const deleteAdjustmentAction = action(deleteSchema, "Ajuste não encontrado.", async ({ id }) => {
  await deleteAdjustment(id);
  return "Ajuste apagado.";
});

export const updatePhotoAction = action(photoFieldsSchema, "Revise a data e a pose da foto.", async (input) => {
  await updatePhotoFields(input);
  return "Foto salva.";
});

export const deletePhotoAction = action(deleteSchema, "Foto não encontrada.", async ({ id }) => {
  await deletePhoto(id);
  return "Foto apagada.";
});

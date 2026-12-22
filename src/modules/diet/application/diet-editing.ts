import type { SavePhotoOptions } from "@/modules/diet/application/use-cases/diet-editing";
import type { Either } from "@/core/either";
import { getDietContext } from "@/modules/diet/application/diet-db";
import type {
  AdjustmentInput,
  CheckInInput,
  EventInput,
  ItemMacrosInput,
  PhaseInput,
  PhotoFieldsInput,
  SavePlanInput,
} from "@/modules/diet/application/diet-input";
import { makeDietEditing } from "@/modules/diet/composition/diet";
import type { DietEditError } from "@/modules/diet/domain/diet-rules";

// Gravações da Dieta (spec 137). Desde a F5 da spec 142 a regra está em `application/use-cases/diet-editing.ts`; aqui
// ficam as entradas da tela, do MCP e da importação, com o cliente da área (concessão `DIET`, usuário da operação). Um
// erro esperado vira `DietEditError`, como sempre.

export { DietEditError } from "@/modules/diet/domain/diet-rules";
export type { DietFile } from "@/modules/diet/application/use-cases/diet-editing";

async function diet() {
  return makeDietEditing(await getDietContext());
}

function unwrap<T>(result: Either<DietEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Cria a dieta ou altera a existente com o mesmo id. Com `structure`, troca refeições, tipos de dia e itens. */
export const savePlan = async (input: SavePlanInput) => unwrap(await (await diet()).savePlan(input));
/** Preenche ou corrige os macros e a referência de itens de uma dieta. */
export const saveItemMacros = async (input: ItemMacrosInput) => unwrap(await (await diet()).saveItemMacros(input));
/** Apaga a dieta com a estrutura, os ajustes e o PDF. */
export const deletePlan = async (id: string) => unwrap(await (await diet()).deletePlan(id));
/** Guarda (ou troca) o PDF original da dieta. */
export const attachPlanFile = async (planId: string, bytes: Uint8Array, fileName: string) => unwrap(await (await diet()).attachPlanFile(planId, bytes, fileName));
/** Tira o PDF da dieta, sem mexer nas refeições. */
export const removePlanFile = async (planId: string, confirmedKey?: string) => unwrap(await (await diet()).removePlanFile(planId, confirmedKey));
export const saveCheckIn = async (input: CheckInInput) => unwrap(await (await diet()).saveCheckIn(input));
/** Apaga o check-in e as fotos dele (as linhas e os arquivos). */
export const deleteCheckIn = async (id: string) => unwrap(await (await diet()).deleteCheckIn(id));
export const savePhase = async (input: PhaseInput) => unwrap(await (await diet()).savePhase(input));
export const saveEvent = async (input: EventInput) => unwrap(await (await diet()).saveEvent(input));
export const saveAdjustment = async (input: AdjustmentInput) => unwrap(await (await diet()).saveAdjustment(input));
export const deletePhase = async (id: string) => unwrap(await (await diet()).deleteRecord("phase", id));
export const deleteEvent = async (id: string) => unwrap(await (await diet()).deleteRecord("event", id));
export const deleteAdjustment = async (id: string) => unwrap(await (await diet()).deleteRecord("adjustment", id));
/** Guarda uma foto de evolução; repetir o envio com o mesmo id troca o arquivo e os dados. */
export const savePhoto = async (fields: PhotoFieldsInput, bytes: Uint8Array, options?: SavePhotoOptions) => unwrap(await (await diet()).savePhoto(fields, bytes, options));
/** Altera só os dados da foto, sem trocar o arquivo. */
export const updatePhotoFields = async (fields: PhotoFieldsInput) => unwrap(await (await diet()).updatePhotoFields(fields));
export const deletePhoto = async (id: string) => unwrap(await (await diet()).deletePhoto(id));
/** O arquivo de uma foto do usuário, para a rota que o serve; nulo se não existe. */
export const readPhotoFile = async (id: string) => (await diet()).readPhotoFile(id);
/** O PDF original de uma dieta do usuário; nulo se não existe. */
export const readPlanFile = async (id: string) => (await diet()).readPlanFile(id);

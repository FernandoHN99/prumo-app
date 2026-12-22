import { UseCaseError } from "@/core/use-case-error";

// Regras e mensagens da Dieta (spec 137) que não dependem de banco.

/** Erro de regra da Dieta: a mensagem é a que a tela e o MCP mostram. */
export class DietEditError extends UseCaseError {
  readonly code = "DIET_EDIT";
}

export const PLAN_NOT_FOUND = "Dieta não encontrada. Atualize a página e tente de novo.";
export const CHECK_IN_NOT_FOUND = "Check-in não encontrado. Atualize a página e tente de novo.";
export const PHOTO_NOT_FOUND = "Foto não encontrada.";
export const FOOD_NOT_FOUND = "Alimento não encontrado.";
export const FILE_CHANGED = "O arquivo mudou enquanto este pedido corria. Confira como ficou e tente de novo.";
export const PLAN_WITHOUT_FILE = "Esta dieta não tem PDF guardado.";

export type DeletableDietRecord = "phase" | "event" | "adjustment";

export const DELETE_MESSAGES: Record<DeletableDietRecord, string> = {
  phase: "Fase não encontrada.",
  event: "Evento não encontrado.",
  adjustment: "Ajuste não encontrado.",
};

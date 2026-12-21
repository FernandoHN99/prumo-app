import type { Either } from "@/core/either";
import { getDietContext } from "@/modules/diet/application/diet-db";
import type { FoodInput } from "@/modules/diet/application/diet-input";
import { makeDietEditing } from "@/modules/diet/composition/diet";
import type { DietEditError } from "@/modules/diet/domain/diet-rules";

// Cadastro de alimentos da Dieta (spec 139). Desde a F5 da spec 142 a regra está em `DietEditing.saveFood`.

function unwrap<T>(result: Either<DietEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Cadastra ou corrige um alimento; corrigir recalcula todas as dietas que o usam. */
export async function saveFood(input: FoodInput): Promise<{ id: string; created: boolean; recalculated: number }> {
  return unwrap(await makeDietEditing(await getDietContext()).saveFood(input));
}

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

/** Apaga um alimento que nenhuma dieta usa. */
export async function deleteFood(id: string): Promise<void> {
  unwrap(await makeDietEditing(await getDietContext()).deleteFood(id));
}

export type DietFoodView = { id: string; name: string; source: string; sourceName: string; kcal: number; proteinG: number; carbsG: number; fatG: number; /** Rótulos das dietas que o usam. */ plans: string[] };

/** O cadastro em ordem alfabética, com as dietas que usam cada alimento. */
export async function listFoods(): Promise<DietFoodView[]> {
  const { prisma } = await getDietContext();
  const foods = await prisma.dietFood.findMany({ orderBy: { normalizedName: "asc" }, include: { items: { select: { item: { select: { plan: { select: { label: true } } } } } } } });

  return foods.map((food) => ({
    id: food.id,
    name: food.name,
    source: food.source,
    sourceName: food.sourceName,
    kcal: food.kcal.toNumber(),
    proteinG: food.proteinG.toNumber(),
    carbsG: food.carbsG.toNumber(),
    fatG: food.fatG.toNumber(),
    plans: [...new Set(food.items.map((part) => part.item.plan.label))],
  }));
}

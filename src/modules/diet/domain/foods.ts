import type { Macros } from "@/modules/diet/domain/macros";
import { normalizeLabel } from "@/modules/diet/domain/text";

// Cadastro de alimentos (spec 139): cada alimento tem uma fonte só, e as calorias de um item da dieta saem daqui, por
// 100 g, e não de números digitados. É o que garante que o arroz de uma dieta é o mesmo arroz de outra.

/** Fontes com tabela ou rótulo: os números delas só entram na dieta pelo cadastro. */
export const CATALOG_SOURCES = ["TACO", "TBCA", "USDA", "OPEN_FOOD_FACTS", "LABEL"] as const;

const SHORT_SOURCE: Record<string, string> = { OPEN_FOOD_FACTS: "Open Food Facts", LABEL: "rótulo", MANUAL: "manual", PROFESSIONAL: "profissional" };

export type CatalogFood = Macros & { id: string; name: string; source: string; sourceCode: string | null; sourceName: string };

export type FoodPart = { food: CatalogFood; grams: number };

export const isCatalogSource = (source: string | null) => (CATALOG_SOURCES as readonly string[]).includes(source ?? "");

const round = (value: number) => Math.round((value + Number.EPSILON) * 10) / 10;

/** Calorias e macros das partes somadas, com uma casa. */
export function macrosOfParts(parts: readonly FoodPart[]): Macros {
  const total = (pick: (food: CatalogFood) => number) => round(parts.reduce((sum, { food, grams }) => sum + (pick(food) * grams) / 100, 0));
  return { kcal: total((food) => food.kcal), proteinG: total((food) => food.proteinG), carbsG: total((food) => food.carbsG), fatG: total((food) => food.fatG) };
}

/** A fonte que a tela mostra: a do primeiro alimento; num item composto, os gramas de cada um e a fonte dos que diferem. */
export function referenceOfParts(parts: readonly FoodPart[], note: string | null = null): { source: string; name: string } {
  const source = parts[0].food.source;
  const label = ({ food }: FoodPart) => (food.sourceCode && food.source !== "TACO" ? `${food.sourceName} (${food.sourceCode})` : food.sourceName);
  const name =
    parts.length === 1
      ? label(parts[0])
      : parts.map((part) => `${String(round(part.grams)).replace(".", ",")} g de ${label(part)}${part.food.source === source ? "" : ` [${SHORT_SOURCE[part.food.source] ?? part.food.source}]`}`).join(" + ");
  return { source, name: note ? `${name} (${note})` : name };
}

/** A palavra que diz o que é ("Arroz, tipo 1" → "arroz"; "Ovos" → "ovo"). */
const mainWord = (name: string) => (normalizeLabel(name).match(/[a-z0-9]+/)?.[0] ?? "").replace(/s$/, "");

/** Alimentos do cadastro que podem ser o mesmo: começam pela mesma palavra, no nome ou no nome da fonte. */
export function similarFoods<T extends { name: string; sourceName: string }>(candidate: { name: string; sourceName: string }, foods: readonly T[]): T[] {
  const words = new Set([mainWord(candidate.name), mainWord(candidate.sourceName)].filter((word) => word.length >= 3));
  return foods.filter((food) => words.has(mainWord(food.name)) || words.has(mainWord(food.sourceName)));
}

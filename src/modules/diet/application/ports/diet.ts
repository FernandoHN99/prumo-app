import type { CatalogFood } from "@/modules/diet/domain/foods";
import type { DeletableDietRecord } from "@/modules/diet/domain/diet-rules";

// Portas da Dieta (spec 142, F5). O repositório está preso ao usuário e à transação. Os dados de cada registro chegam
// já no formato de gravação (datas como `Date`); o adaptador só acrescenta o dono.

/** O banco recusou por unicidade (rótulo da dieta, alimento repetido). */
export class DietUniqueConflict extends Error {}

type Data = Record<string, unknown>;

export type ItemNumbers = {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  referenceSource: string | null;
  referenceName: string | null;
};

export type StructureRows = {
  dayTypes: { id: string; label: string; daysPerCycle: number | null; position: number }[];
  meals: { id: string; position: number; name: string; optional: boolean; notes: string | null }[];
  items: (ItemNumbers & {
    id: string;
    mealId: string;
    dayTypeId: string | null;
    position: number;
    food: string;
    quantity: number | null;
    unit: string | null;
    alternatives: string | null;
    rawText: string | null;
  })[];
  itemFoods: ItemFoodRow[];
};

export type ItemFoodRow = { id: string; itemId: string; foodId: string; position: number; grams: number };

export type PlanFileData = { fileKey: string; fileName: string; fileBytes: number; fileContentType: string };

export type FoodRecord = CatalogFood & { normalizedName: string };

export type ItemUsingFood = { id: string; referenceName: string | null; foods: { food: CatalogFood; grams: number }[] };

export interface DietRepository {
  planExists(id: string): Promise<boolean>;
  /** Lança `DietUniqueConflict` com o rótulo de outra dieta. */
  createPlan(id: string, data: Data): Promise<void>;
  /** Lança `DietUniqueConflict` com o rótulo de outra dieta. */
  updatePlan(id: string, data: Data): Promise<void>;
  replaceStructure(planId: string, rows: StructureRows): Promise<void>;
  /** Os ids informados que são itens desta dieta. */
  planItems(planId: string, ids: readonly string[]): Promise<string[]>;
  setItemNumbers(itemId: string, numbers: ItemNumbers): Promise<void>;
  replaceItemFoods(itemIds: readonly string[], rows: readonly ItemFoodRow[]): Promise<void>;
  planFileKey(id: string): Promise<{ fileKey: string | null } | null>;
  deletePlan(id: string): Promise<void>;
  /** Nulo tira o PDF da dieta. Só grava se o caminho guardado ainda for `expectedKey`; falso se mudou. */
  setPlanFile(id: string, file: PlanFileData | null, expectedKey: string | null): Promise<boolean>;
  planFile(id: string): Promise<{ fileKey: string | null; fileName: string | null } | null>;

  checkInExists(id: string): Promise<boolean>;
  saveCheckIn(id: string, data: Data, exists: boolean): Promise<void>;
  /** Apaga o check-in e as fotos dele; devolve as chaves dos arquivos. */
  deleteCheckIn(id: string): Promise<string[]>;

  phases(): Promise<{ id: string; name: string; startDate: Date; endDate: Date | null }[]>;
  savePhase(id: string, data: Data, exists: boolean): Promise<void>;
  eventExists(id: string): Promise<boolean>;
  saveEvent(id: string, data: Data, exists: boolean): Promise<void>;
  adjustmentExists(id: string): Promise<boolean>;
  saveAdjustment(id: string, data: Data, exists: boolean): Promise<void>;
  deleteRecord(kind: DeletableDietRecord, id: string): Promise<number>;

  photo(id: string): Promise<{ fileKey: string; contentType: string; takenOn: Date; pose: string } | null>;
  /** Cria com `expectedKey` nulo (lança `DietUniqueConflict` se o id já existe); senão altera, só se o caminho ainda for esse. Falso se mudou. */
  savePhoto(id: string, data: Data, expectedKey: string | null): Promise<boolean>;
  updatePhotoFields(id: string, data: Data): Promise<number>;
  deletePhoto(id: string): Promise<void>;

  foodsByIds(ids: readonly string[]): Promise<CatalogFood[]>;
  allFoods(): Promise<FoodRecord[]>;
  /** Lança `DietUniqueConflict`. */
  saveFood(id: string, data: Data, exists: boolean): Promise<void>;
  itemsUsingFood(foodId: string): Promise<ItemUsingFood[]>;
  /** Os rótulos das dietas que usam o alimento. */
  plansUsingFood(foodId: string): Promise<string[]>;
  /** Quantos apagou. */
  deleteFood(id: string): Promise<number>;
}

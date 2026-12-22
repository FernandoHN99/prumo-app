import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import {
  DietUniqueConflict,
  type DietRepository,
  type ItemFoodRow,
  type ItemNumbers,
  type PlanFileData,
  type StructureRows,
} from "@/modules/diet/application/ports/diet";
import type { DeletableDietRecord } from "@/modules/diet/domain/diet-rules";
import type { CatalogFood } from "@/modules/diet/domain/foods";

// Adaptador do Prisma da Dieta (spec 142, F5). O cliente está preso ao usuário; o adaptador acrescenta o dono nas
// gravações e traduz a unicidade do banco no erro da porta.

type Transaction = Prisma.TransactionClient;
type Data = Record<string, unknown>;

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

async function unique<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    throw isUniqueViolation(error) ? new DietUniqueConflict() : error;
  }
}

type FoodRow = Prisma.DietFoodGetPayload<object>;

const toCatalogFood = (row: FoodRow): CatalogFood => ({
  id: row.id,
  name: row.name,
  source: row.source,
  sourceCode: row.sourceCode,
  sourceName: row.sourceName,
  kcal: row.kcal.toNumber(),
  proteinG: row.proteinG.toNumber(),
  carbsG: row.carbsG.toNumber(),
  fatG: row.fatG.toNumber(),
});

const owned = <T extends object>(rows: T[]) => rows.map((row) => ({ ...row, userId: SCOPED_USER }));

export class PrismaDietRepository implements DietRepository {
  constructor(private readonly db: Transaction) {}

  async planExists(id: string) {
    return (await this.db.dietPlan.findFirst({ where: { id }, select: { id: true } })) !== null;
  }

  async createPlan(id: string, data: Data) {
    await unique(() => this.db.dietPlan.create({ data: { id, userId: SCOPED_USER, ...data } as Prisma.DietPlanUncheckedCreateInput }));
  }

  async updatePlan(id: string, data: Data) {
    await unique(() => this.db.dietPlan.update({ where: { id }, data: data as Prisma.DietPlanUncheckedUpdateInput }));
  }

  async replaceStructure(planId: string, rows: StructureRows) {
    await this.db.dietMealItem.deleteMany({ where: { planId } });
    await this.db.dietMeal.deleteMany({ where: { planId } });
    await this.db.dietDayType.deleteMany({ where: { planId } });

    if (rows.dayTypes.length > 0) {
      await this.db.dietDayType.createMany({ data: owned(rows.dayTypes.map((type) => ({ ...type, planId }))) });
    }
    if (rows.meals.length > 0) {
      await this.db.dietMeal.createMany({ data: owned(rows.meals.map((meal) => ({ ...meal, planId }))) });
    }
    if (rows.items.length > 0) {
      await this.db.dietMealItem.createMany({ data: owned(rows.items.map((item) => ({ ...item, planId }))) as Prisma.DietMealItemCreateManyInput[] });
    }
    if (rows.itemFoods.length > 0) {
      await this.db.dietItemFood.createMany({ data: owned(rows.itemFoods) });
    }
  }

  async planItems(planId: string, ids: readonly string[]) {
    return (await this.db.dietMealItem.findMany({ where: { planId, id: { in: [...ids] } }, select: { id: true } })).map((item) => item.id);
  }

  async setItemNumbers(itemId: string, numbers: ItemNumbers) {
    await this.db.dietMealItem.update({ where: { id: itemId }, data: numbers as Prisma.DietMealItemUncheckedUpdateInput });
  }

  async replaceItemFoods(itemIds: readonly string[], rows: readonly ItemFoodRow[]) {
    await this.db.dietItemFood.deleteMany({ where: { itemId: { in: [...itemIds] } } });
    if (rows.length > 0) {
      await this.db.dietItemFood.createMany({ data: owned([...rows]) });
    }
  }

  planFileKey(id: string) {
    return this.db.dietPlan.findFirst({ where: { id }, select: { fileKey: true } });
  }

  async deletePlan(id: string) {
    await this.db.dietMealItem.deleteMany({ where: { planId: id } });
    await this.db.dietPlan.delete({ where: { id } });
  }

  async setPlanFile(id: string, file: PlanFileData | null, expectedKey: string | null) {
    const data = file ?? { fileKey: null, fileName: null, fileBytes: null, fileContentType: null };
    return (await this.db.dietPlan.updateMany({ where: { id, fileKey: expectedKey }, data })).count === 1;
  }

  planFile(id: string) {
    return this.db.dietPlan.findFirst({ where: { id }, select: { fileKey: true, fileName: true } });
  }

  async checkInExists(id: string) {
    return (await this.db.dietCheckIn.findFirst({ where: { id }, select: { id: true } })) !== null;
  }

  async saveCheckIn(id: string, data: Data, exists: boolean) {
    const row = { ...data, hunger: data.hunger ?? Prisma.DbNull };
    await (exists
      ? this.db.dietCheckIn.update({ where: { id }, data: row as Prisma.DietCheckInUncheckedUpdateInput })
      : this.db.dietCheckIn.create({ data: { id, userId: SCOPED_USER, ...row } as Prisma.DietCheckInUncheckedCreateInput }));
  }

  async deleteCheckIn(id: string) {
    const photos = await this.db.dietPhoto.findMany({ where: { checkInId: id }, select: { fileKey: true } });
    await this.db.dietPhoto.deleteMany({ where: { checkInId: id } });
    await this.db.dietCheckIn.delete({ where: { id } });
    return photos.map((photo) => photo.fileKey);
  }

  phases() {
    return this.db.dietPhase.findMany({ select: { id: true, name: true, startDate: true, endDate: true } });
  }

  async savePhase(id: string, data: Data, exists: boolean) {
    await (exists
      ? this.db.dietPhase.update({ where: { id }, data: data as Prisma.DietPhaseUncheckedUpdateInput })
      : this.db.dietPhase.create({ data: { id, userId: SCOPED_USER, ...data } as Prisma.DietPhaseUncheckedCreateInput }));
  }

  async eventExists(id: string) {
    return (await this.db.dietEvent.findFirst({ where: { id }, select: { id: true } })) !== null;
  }

  async saveEvent(id: string, data: Data, exists: boolean) {
    await (exists
      ? this.db.dietEvent.update({ where: { id }, data: data as Prisma.DietEventUncheckedUpdateInput })
      : this.db.dietEvent.create({ data: { id, userId: SCOPED_USER, ...data } as Prisma.DietEventUncheckedCreateInput }));
  }

  async adjustmentExists(id: string) {
    return (await this.db.dietAdjustment.findFirst({ where: { id }, select: { id: true } })) !== null;
  }

  async saveAdjustment(id: string, data: Data, exists: boolean) {
    await (exists
      ? this.db.dietAdjustment.update({ where: { id }, data: data as Prisma.DietAdjustmentUncheckedUpdateInput })
      : this.db.dietAdjustment.create({ data: { id, userId: SCOPED_USER, ...data } as Prisma.DietAdjustmentUncheckedCreateInput }));
  }

  async deleteRecord(kind: DeletableDietRecord, id: string) {
    const where = { where: { id } };
    const result =
      kind === "phase" ? await this.db.dietPhase.deleteMany(where) : kind === "event" ? await this.db.dietEvent.deleteMany(where) : await this.db.dietAdjustment.deleteMany(where);
    return result.count;
  }

  photo(id: string) {
    return this.db.dietPhoto.findFirst({ where: { id }, select: { fileKey: true, contentType: true, takenOn: true, pose: true } });
  }

  async savePhoto(id: string, data: Data, expectedKey: string | null) {
    if (expectedKey !== null) {
      return (await this.db.dietPhoto.updateMany({ where: { id, fileKey: expectedKey }, data: data as Prisma.DietPhotoUncheckedUpdateManyInput })).count === 1;
    }

    await unique(() => this.db.dietPhoto.create({ data: { id, userId: SCOPED_USER, ...data } as Prisma.DietPhotoUncheckedCreateInput }));
    return true;
  }

  async updatePhotoFields(id: string, data: Data) {
    return (await this.db.dietPhoto.updateMany({ where: { id }, data: data as Prisma.DietPhotoUncheckedUpdateManyInput })).count;
  }

  async deletePhoto(id: string) {
    await this.db.dietPhoto.deleteMany({ where: { id } });
  }

  async foodsByIds(ids: readonly string[]) {
    return (await this.db.dietFood.findMany({ where: { id: { in: [...ids] } } })).map(toCatalogFood);
  }

  async allFoods() {
    return (await this.db.dietFood.findMany()).map((row) => ({ ...toCatalogFood(row), normalizedName: row.normalizedName }));
  }

  async saveFood(id: string, data: Data, exists: boolean) {
    await unique(() =>
      exists
        ? this.db.dietFood.update({ where: { id }, data: data as Prisma.DietFoodUncheckedUpdateInput })
        : this.db.dietFood.create({ data: { id, userId: SCOPED_USER, ...data } as Prisma.DietFoodUncheckedCreateInput }),
    );
  }

  async plansUsingFood(foodId: string) {
    const plans = await this.db.dietPlan.findMany({ where: { items: { some: { foods: { some: { foodId } } } } }, orderBy: { startDate: "desc" }, select: { label: true } });
    return plans.map((plan) => plan.label);
  }

  async deleteFood(id: string) {
    return (await this.db.dietFood.deleteMany({ where: { id } })).count;
  }

  async itemsUsingFood(foodId: string) {
    const items = await this.db.dietMealItem.findMany({
      where: { foods: { some: { foodId } } },
      select: { id: true, referenceName: true, foods: { orderBy: { position: "asc" }, include: { food: true } } },
    });
    return items.map((item) => ({
      id: item.id,
      referenceName: item.referenceName,
      foods: item.foods.map((part) => ({ food: toCatalogFood(part.food), grams: part.grams.toNumber() })),
    }));
  }
}

export class PrismaDietUnitOfWork implements UnitOfWork<DietRepository> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (diet: DietRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaDietRepository(transaction)), { maxWait: 10_000, timeout: 60_000 });
  }
}

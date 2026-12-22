import { randomUUID } from "node:crypto";

import { left, right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { FileStorage } from "@/modules/documents/domain/storage";
import type {
  AdjustmentInput,
  CheckInInput,
  EventInput,
  FoodInput,
  ItemFoodsInput,
  ItemMacrosInput,
  PhaseInput,
  PhotoFieldsInput,
  PlanStructureInput,
  SavePlanInput,
} from "@/modules/diet/application/diet-input";
import { DietUniqueConflict, type DietRepository, type ItemNumbers } from "@/modules/diet/application/ports/diet";
import { dateOnlyToDate, dateToDateOnly, type DateOnly } from "@/modules/diet/domain/dates";
import { CHECK_IN_NOT_FOUND, DELETE_MESSAGES, DietEditError, FILE_CHANGED, FOOD_NOT_FOUND, PHOTO_NOT_FOUND, PLAN_NOT_FOUND, PLAN_WITHOUT_FILE, type DeletableDietRecord } from "@/modules/diet/domain/diet-rules";
import { cleanFileName, detectImage, isPdf, MAX_PDF_BYTES, MAX_PHOTO_BYTES, photoKey, planFileKey, versionedKey } from "@/modules/diet/domain/files";
import { isCatalogSource, macrosOfParts, referenceOfParts, similarFoods, type CatalogFood, type FoodPart } from "@/modules/diet/domain/foods";
import { overlappingPhase } from "@/modules/diet/domain/phases";
import { LIMITS, normalizeLabel } from "@/modules/diet/domain/text";

// Gravações da Dieta (spec 137; F5 da spec 142). Os ids vêm de quem grava: gravar de novo com o mesmo id altera o
// registro. As mesmas regras servem à tela, ao MCP e à importação. Arquivos vão ao armazenamento recebido (R2 na
// produção, pasta local nos testes); sem ele, quem precisa de arquivo recusa.

export type DietDependencies = { unitOfWork: UnitOfWork<DietRepository>; storage: FileStorage | null; userId: string };
export type PhotoField = Exclude<keyof PhotoFieldsInput, "id">;
export type SavePhotoOptions = { replace?: readonly PhotoField[] };
export type DietFile = { bytes: Uint8Array; contentType: string; fileName: string };

const toDate = (value: DateOnly | null) => (value === null ? null : dateOnlyToDate(value));

async function expected<T>(operation: () => Promise<T>): Promise<Either<DietEditError, T>> {
  try {
    return right(await operation());
  } catch (error) {
    if (error instanceof DietEditError) {
      return left(error);
    }
    throw error;
  }
}

function requireStorage(storage: FileStorage | null): FileStorage {
  if (!storage) {
    throw new DietEditError("O armazenamento de arquivos não está configurado neste servidor.");
  }
  return storage;
}

/**
 * Grava um arquivo novo num caminho só dele e o devolve: o padrão do id (é por ele que um backup sem arquivos o
 * reencontra) ou, se já há algo lá, outro. Nenhum envio escreve por cima do arquivo que outro pedido usa ou vai apagar.
 */
async function storeNew(storage: FileStorage, standard: string, bytes: Uint8Array, contentType: string) {
  if (await storage.create(standard, bytes, contentType)) {
    return standard;
  }

  const key = versionedKey(standard, randomUUID().slice(0, 8));
  await storage.put(key, bytes, contentType);
  return key;
}

// ---------------------------------------------------------------------------------------------------- números dos itens

type NumbersInput = ItemNumbers & { referenceSource: FoodInput["source"] | null; foods: ItemFoodsInput; foodsNote: string | null };

function numbersOfParts(parts: readonly FoodPart[], note: string | null): ItemNumbers {
  const reference = referenceOfParts(parts, note);
  return { ...macrosOfParts(parts), referenceSource: reference.source, referenceName: reference.name.slice(0, LIMITS.referenceName) };
}

/**
 * Os números de cada item (spec 139): com `foods`, calculados pelo cadastro (os enviados são ignorados); sem, os que
 * vieram, desde que não digam ser de uma tabela. Nenhum número de tabela entra sem passar pelo alimento único.
 */
async function resolveItemNumbers(diet: DietRepository, items: readonly NumbersInput[]) {
  const ids = [...new Set(items.flatMap((item) => (item.foods ?? []).map((part) => part.foodId)))];
  const foods = new Map((ids.length ? await diet.foodsByIds(ids) : []).map((food) => [food.id, food]));

  if (foods.size !== ids.length) {
    throw new DietEditError("Algum alimento não está no cadastro. Veja os ids na tabela diet_foods ou cadastre o alimento antes.");
  }

  return items.map((item) => {
    if (item.foods) {
      const parts = item.foods.map((part) => ({ food: foods.get(part.foodId)!, grams: part.grams }));
      return { numbers: numbersOfParts(parts, item.foodsNote), parts };
    }

    if (isCatalogSource(item.referenceSource)) {
      throw new DietEditError("Número de tabela ou rótulo entra pelo cadastro de alimentos: informe os alimentos e os gramas do item, em vez das calorias.");
    }

    const { kcal, proteinG, carbsG, fatG, referenceSource, referenceName } = item;
    return { numbers: { kcal, proteinG, carbsG, fatG, referenceSource, referenceName }, parts: [] as FoodPart[] };
  });
}

const itemFoodRows = (itemId: string, parts: readonly FoodPart[]) =>
  parts.map(({ food, grams }, position) => ({ id: randomUUID() as string, itemId, foodId: food.id, position, grams }));

async function writeStructure(diet: DietRepository, planId: string, structure: PlanStructureInput) {
  const dayTypeIds = new Map(structure.dayTypes.map((type) => [type.key, randomUUID() as string]));
  const meals = structure.meals.map((meal, position) => ({ ...meal, id: randomUUID() as string, position }));
  const entries = meals.flatMap((meal) => meal.items.map((item, position) => ({ meal, item, position, id: randomUUID() as string })));
  const resolved = await resolveItemNumbers(diet, entries.map(({ item }) => item));

  await diet.replaceStructure(planId, {
    dayTypes: structure.dayTypes.map((type, position) => ({ id: dayTypeIds.get(type.key)!, label: type.label, daysPerCycle: type.daysPerCycle, position })),
    meals: meals.map((meal) => ({ id: meal.id, position: meal.position, name: meal.name, optional: meal.optional, notes: meal.notes })),
    items: entries.map(({ meal, item, position, id }, index) => ({
      id,
      mealId: meal.id,
      dayTypeId: item.dayType === null ? null : dayTypeIds.get(item.dayType)!,
      position,
      food: item.food,
      quantity: item.quantity,
      unit: item.unit,
      alternatives: item.alternatives,
      rawText: item.rawText,
      ...resolved[index].numbers,
    })),
    itemFoods: entries.flatMap(({ id }, index) => itemFoodRows(id, resolved[index].parts)),
  });
}

// ---------------------------------------------------------------------------------------------------- casos de uso

/** Dietas, check-ins, fases, eventos, ajustes, fotos e alimentos da Dieta. */
export class DietEditing {
  constructor(private readonly deps: DietDependencies) {}

  /** Cria a dieta ou altera a existente com o mesmo id. Com `structure`, troca refeições, tipos de dia e itens. */
  savePlan(input: SavePlanInput) {
    const { structure, ...fields } = input;
    const data = {
      label: fields.label,
      normalizedLabel: normalizeLabel(fields.label),
      title: fields.title,
      kind: fields.kind,
      professional: fields.professional,
      receivedOn: toDate(fields.receivedOn),
      startDate: dateOnlyToDate(fields.startDate),
      endDate: toDate(fields.endDate),
      dayStructure: fields.dayStructure,
      cycle: fields.cycle,
      waterLiters: fields.waterLiters,
      notes: fields.notes,
      sourceText: fields.sourceText,
      coachFeedback: fields.coachFeedback,
      cardio: fields.cardio,
      freeMealRule: fields.freeMealRule,
      nextCheckInOn: toDate(fields.nextCheckInOn),
    };

    return expected(async () => {
      try {
        return await this.deps.unitOfWork.run(async (diet) => {
          const existing = await diet.planExists(fields.id);
          await (existing ? diet.updatePlan(fields.id, data) : diet.createPlan(fields.id, data));

          if (structure) {
            await writeStructure(diet, fields.id, structure);
          }

          return { id: fields.id, created: !existing };
        });
      } catch (error) {
        throw error instanceof DietUniqueConflict ? new DietEditError(`Já existe uma dieta com o rótulo "${fields.label}".`) : error;
      }
    });
  }

  /** Preenche ou corrige os macros e a referência de itens de uma dieta (o caminho do assistente pelo MCP). */
  saveItemMacros(input: ItemMacrosInput) {
    return expected(() =>
      this.deps.unitOfWork.run(async (diet) => {
        const ids = input.items.map((item) => item.id);

        if ((await diet.planItems(input.planId, ids)).length !== ids.length) {
          throw new DietEditError("Algum item não pertence a esta dieta. Leia a dieta de novo e use os ids atuais.");
        }

        const resolved = await resolveItemNumbers(diet, input.items);

        for (const [index, item] of input.items.entries()) {
          await diet.setItemNumbers(item.id, resolved[index].numbers);
        }

        await diet.replaceItemFoods(ids, input.items.flatMap((item, index) => itemFoodRows(item.id, resolved[index].parts)));
        return { updated: input.items.length };
      }),
    );
  }

  /** Apaga a dieta com a estrutura, os ajustes e o PDF. */
  deletePlan(id: string) {
    return expected(async () => {
      const fileKey = await this.deps.unitOfWork.run(async (diet) => {
        const plan = await diet.planFileKey(id);

        if (!plan) {
          throw new DietEditError(PLAN_NOT_FOUND);
        }

        await diet.deletePlan(id);
        return plan.fileKey;
      });

      if (fileKey) {
        await this.deps.storage?.delete(fileKey);
      }
    });
  }

  /** Guarda (ou troca) o PDF original da dieta. */
  attachPlanFile(planId: string, bytes: Uint8Array, fileName: string) {
    return expected(async () => {
      if (bytes.length === 0 || bytes.length > MAX_PDF_BYTES || !isPdf(bytes)) {
        throw new DietEditError("Envie o PDF da dieta, de até 10 MB.");
      }

      const { unitOfWork, userId } = this.deps;
      const plan = await unitOfWork.run((diet) => diet.planFileKey(planId));

      if (!plan) {
        throw new DietEditError(PLAN_NOT_FOUND);
      }

      const storage = requireStorage(this.deps.storage);
      const key = await storeNew(storage, planFileKey(userId, planId), bytes, "application/pdf");
      const file = { fileKey: key, fileName: cleanFileName(fileName), fileBytes: bytes.length, fileContentType: "application/pdf" };
      await this.swapFile(key, plan.fileKey, (diet) => diet.setPlanFile(planId, file, plan.fileKey), async (diet) => (await diet.planFileKey(planId))?.fileKey);
    });
  }

  /**
   * Aponta o registro para o arquivo que este pedido acabou de guardar e só então apaga o anterior. Se o registro mudou no meio, este
   * pedido desiste e apaga só o que ele mesmo gravou, nunca o arquivo que o registro usa.
   */
  private async swapFile(key: string, previous: string | null, point: (diet: DietRepository) => Promise<boolean>, currentKey: (diet: DietRepository) => Promise<string | null | undefined>) {
    const { unitOfWork, storage } = this.deps;

    try {
      if (!(await unitOfWork.run(point))) {
        throw new DietEditError(FILE_CHANGED);
      }
    } catch (error) {
      // Sem conseguir ler o registro, o arquivo fica: sobrar é melhor que apagar o que está em uso.
      const current = await unitOfWork.run(currentKey).catch(() => key);

      if (current !== key) {
        await storage?.delete(key).catch(() => undefined);
      }

      throw error instanceof DietUniqueConflict ? new DietEditError(FILE_CHANGED) : error;
    }

    if (previous !== null && previous !== key) {
      await storage?.delete(previous);
    }
  }

  /**
   * Tira o PDF da dieta: a linha primeiro, depois o arquivo. As refeições e o texto extraído ficam. `confirmedKey`: o
   * PDF que o usuário confirmou; se já é outro, recusa.
   */
  removePlanFile(planId: string, confirmedKey?: string) {
    return expected(async () => {
      const fileKey = await this.deps.unitOfWork.run(async (diet) => {
        const plan = await diet.planFileKey(planId);

        if (!plan) {
          throw new DietEditError(PLAN_NOT_FOUND);
        }

        if (!plan.fileKey) {
          throw new DietEditError(PLAN_WITHOUT_FILE);
        }

        if ((confirmedKey !== undefined && plan.fileKey !== confirmedKey) || !(await diet.setPlanFile(planId, null, plan.fileKey))) {
          throw new DietEditError(FILE_CHANGED);
        }

        return plan.fileKey;
      });

      await this.deps.storage?.delete(fileKey);
    });
  }

  saveCheckIn(input: CheckInInput) {
    const { id, ...fields } = input;
    // `hunger` nulo grava o nulo do JSON do banco: o adaptador traduz.
    const data = { ...fields, date: dateOnlyToDate(fields.date), hunger: fields.hunger ?? null };

    return expected(() =>
      this.deps.unitOfWork.run(async (diet) => {
        const existing = await diet.checkInExists(id);
        await diet.saveCheckIn(id, data, existing);
        return { id, created: !existing };
      }),
    );
  }

  /** Apaga o check-in e as fotos dele (as linhas e os arquivos). */
  deleteCheckIn(id: string) {
    return expected(async () => {
      const keys = await this.deps.unitOfWork.run(async (diet) => {
        if (!(await diet.checkInExists(id))) {
          throw new DietEditError(CHECK_IN_NOT_FOUND);
        }
        return diet.deleteCheckIn(id);
      });

      for (const key of keys) {
        await this.deps.storage?.delete(key);
      }
    });
  }

  savePhase(input: PhaseInput) {
    return expected(() =>
      this.deps.unitOfWork.run(async (diet) => {
        const phases = await diet.phases();
        const clash = overlappingPhase(
          phases.map((phase) => ({ ...phase, startDate: dateToDateOnly(phase.startDate), endDate: phase.endDate ? dateToDateOnly(phase.endDate) : null })),
          input,
        );

        if (clash) {
          throw new DietEditError(`O período se sobrepõe à fase "${clash.name}". Ajuste as datas de uma delas.`);
        }

        const { id, ...fields } = input;
        const existing = phases.some((phase) => phase.id === id);
        await diet.savePhase(id, { ...fields, startDate: dateOnlyToDate(fields.startDate), endDate: toDate(fields.endDate) }, existing);
        return { id, created: !existing };
      }),
    );
  }

  saveEvent(input: EventInput) {
    const { id, ...fields } = input;

    return expected(() =>
      this.deps.unitOfWork.run(async (diet) => {
        const existing = await diet.eventExists(id);
        await diet.saveEvent(id, { ...fields, date: dateOnlyToDate(fields.date), endDate: toDate(fields.endDate) }, existing);
        return { id, created: !existing };
      }),
    );
  }

  saveAdjustment(input: AdjustmentInput) {
    return expected(() =>
      this.deps.unitOfWork.run(async (diet) => {
        if (!(await diet.planExists(input.planId))) {
          throw new DietEditError(PLAN_NOT_FOUND);
        }

        const { id, ...fields } = input;
        const existing = await diet.adjustmentExists(id);
        await diet.saveAdjustment(id, { ...fields, date: dateOnlyToDate(fields.date) }, existing);
        return { id, created: !existing };
      }),
    );
  }

  deleteRecord(kind: DeletableDietRecord, id: string) {
    return expected(async () => {
      if ((await this.deps.unitOfWork.run((diet) => diet.deleteRecord(kind, id))) === 0) {
        throw new DietEditError(DELETE_MESSAGES[kind]);
      }
    });
  }

  /**
   * Guarda uma foto de evolução. O tipo vem dos bytes (JPEG, PNG, WebP ou HEIC, até 15 MB). Repetir o envio com o
   * mesmo id troca o arquivo e os dados, sem duplicar; sem a linha, o arquivo novo não fica órfão. Com `replace`, a foto
   * precisa existir (uma troca que chega depois de a foto ser apagada não a traz de volta) e só os campos listados mudam:
   * o que o usuário corrigiu enquanto o arquivo vinha fica.
   */
  savePhoto(fields: PhotoFieldsInput, bytes: Uint8Array, { replace }: SavePhotoOptions = {}) {
    return expected(async () => {
      const image = bytes.length > 0 && bytes.length <= MAX_PHOTO_BYTES ? detectImage(bytes) : null;

      if (!image) {
        throw new DietEditError("Envie uma foto JPEG, PNG, WebP ou HEIC de até 15 MB.");
      }

      const { unitOfWork, userId } = this.deps;

      if (fields.checkInId && !(await unitOfWork.run((diet) => diet.checkInExists(fields.checkInId!)))) {
        throw new DietEditError(CHECK_IN_NOT_FOUND);
      }

      const storage = requireStorage(this.deps.storage);
      const existing = await unitOfWork.run((diet) => diet.photo(fields.id));

      if (replace && !existing) {
        throw new DietEditError(PHOTO_NOT_FOUND);
      }

      const key = await storeNew(storage, photoKey(userId, fields.id, image.contentType), bytes, image.contentType);
      const { id, ...rest } = fields;
      const values = { ...rest, takenOn: dateOnlyToDate(fields.takenOn) };
      const changed = replace ? Object.fromEntries(replace.map((field) => [field, values[field]])) : values;
      const data = { ...changed, fileKey: key, contentType: image.contentType, bytes: bytes.length, width: image.width, height: image.height };
      const previous = existing?.fileKey ?? null;
      await this.swapFile(key, previous, (diet) => diet.savePhoto(id, data, previous), async (diet) => (await diet.photo(id))?.fileKey);

      return { id, created: !existing };
    });
  }

  /** Altera só os dados da foto (check-in, data, pose, jejum, nota), sem trocar o arquivo. */
  updatePhotoFields(fields: PhotoFieldsInput) {
    return expected(() =>
      this.deps.unitOfWork.run(async (diet) => {
        if (fields.checkInId && !(await diet.checkInExists(fields.checkInId))) {
          throw new DietEditError(CHECK_IN_NOT_FOUND);
        }

        const { id, ...rest } = fields;

        if ((await diet.updatePhotoFields(id, { ...rest, takenOn: dateOnlyToDate(fields.takenOn) })) === 0) {
          throw new DietEditError(PHOTO_NOT_FOUND);
        }
      }),
    );
  }

  deletePhoto(id: string) {
    return expected(async () => {
      const photo = await this.deps.unitOfWork.run(async (diet) => {
        const found = await diet.photo(id);

        if (!found) {
          throw new DietEditError(PHOTO_NOT_FOUND);
        }

        await diet.deletePhoto(id);
        return found;
      });

      await this.deps.storage?.delete(photo.fileKey);
    });
  }

  /** O arquivo de uma foto do usuário, para a rota que o serve; nulo se não existe. */
  async readPhotoFile(id: string): Promise<DietFile | null> {
    const photo = await this.deps.unitOfWork.run((diet) => diet.photo(id));
    const bytes = photo ? await this.deps.storage?.get(photo.fileKey) : null;

    return photo && bytes
      ? { bytes, contentType: photo.contentType, fileName: `${dateToDateOnly(photo.takenOn)}-${photo.pose.toLowerCase()}.${photo.fileKey.split(".").pop()}` }
      : null;
  }

  /** O PDF original de uma dieta do usuário; nulo se não existe. */
  async readPlanFile(id: string): Promise<DietFile | null> {
    const plan = await this.deps.unitOfWork.run((diet) => diet.planFile(id));
    const bytes = plan?.fileKey ? await this.deps.storage?.get(plan.fileKey) : null;
    return plan && bytes ? { bytes, contentType: "application/pdf", fileName: plan.fileName ?? "dieta.pdf" } : null;
  }

  /**
   * Cadastra ou corrige um alimento (spec 139). Recusa o nome ou o registro da fonte que já existe e, se houver um
   * parecido, pede a confirmação de que é mesmo outro (`distinct`). Corrigir um alimento recalcula as dietas que o usam.
   */
  saveFood(input: FoodInput) {
    const { id, distinct, ...fields } = input;
    const data = { ...fields, normalizedName: normalizeLabel(fields.name) };
    const describe = (food: { name: string; source: string; sourceName: string; id: string }) => `"${food.name}" (${food.source}: ${food.sourceName}; id ${food.id})`;

    return expected(async () => {
      try {
        return await this.deps.unitOfWork.run(async (diet) => {
          const foods = await diet.allFoods();
          const existing = foods.find((food) => food.id === id);
          const others = foods.filter((food) => food.id !== id);
          const same = others.find(
            (food) => food.normalizedName === data.normalizedName || (data.sourceCode !== null && food.source === data.source && food.sourceCode === data.sourceCode),
          );

          if (same) {
            throw new DietEditError(`Este alimento já está no cadastro: ${describe(same)}. Use o que existe, para não haver duas fontes.`);
          }

          const similar = existing || distinct ? [] : similarFoods(data, others);

          if (similar.length > 0) {
            throw new DietEditError(
              `O cadastro já tem ${similar.slice(0, 8).map(describe).join(", ")}. Se for o mesmo alimento, use o que existe; se for outro de verdade, repita com distinct: true.`,
            );
          }

          await diet.saveFood(id, data, existing !== undefined);

          if (!existing) {
            return { id, created: true, recalculated: 0 };
          }

          const changed = (["kcal", "proteinG", "carbsG", "fatG", "source", "sourceCode", "sourceName"] as const).some((field) => existing[field] !== data[field]);
          return { id, created: false, recalculated: changed ? await recalculate(diet, existing) : 0 };
        });
      } catch (error) {
        throw error instanceof DietUniqueConflict ? new DietEditError("Este alimento já está no cadastro.") : error;
      }
    });
  }

  /** Apaga um alimento do cadastro, só se nenhuma dieta o usa: as calorias delas saem dele. */
  deleteFood(id: string) {
    return expected(() =>
      this.deps.unitOfWork.run(async (diet) => {
        const plans = await diet.plansUsingFood(id);

        if (plans.length > 0) {
          const shown = plans.slice(0, 5).join(", ");
          throw new DietEditError(`Este alimento está em uso (${shown}${plans.length > 5 ? ` e mais ${plans.length - 5}` : ""}). Troque-o nessas dietas antes de apagar.`);
        }

        if ((await diet.deleteFood(id)) === 0) {
          throw new DietEditError(FOOD_NOT_FOUND);
        }
      }),
    );
  }
}

/** Refaz os números dos itens que usam o alimento (já corrigido), mantendo os gramas e a nota de cada um. */
async function recalculate(diet: DietRepository, before: CatalogFood) {
  const items = await diet.itemsUsingFood(before.id);

  for (const item of items) {
    // A nota ("geleia sem quantidade: 20 g") é o que vem entre parênteses depois do nome que o cadastro dava antes.
    const old = referenceOfParts(item.foods.map((part) => (part.food.id === before.id ? { ...part, food: before } : part))).name;
    const name = item.referenceName ?? "";
    const note = name.startsWith(`${old} (`) && name.endsWith(")") ? name.slice(old.length + 2, -1) : null;
    await diet.setItemNumbers(item.id, numbersOfParts(item.foods, note));
  }

  return items.length;
}

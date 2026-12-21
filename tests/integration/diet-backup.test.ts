import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { DietBackupValidationError, exportDietBackup, missingDietFiles, previewDietBackup, restoreDietBackup, storeDietBackupFile } from "@/modules/diet/application/diet-backup";
import { saveFood } from "@/modules/diet/application/diet-foods";
import { attachPlanFile, deletePlan, readPhotoFile, saveAdjustment, saveCheckIn, saveEvent, savePhase, savePhoto, savePlan } from "@/modules/diet/application/diet-editing";
import { adjustmentSchema, checkInSchema, eventSchema, foodSchema, phaseSchema, photoFieldsSchema, savePlanSchema } from "@/modules/diet/application/diet-input";
import type { DietBackupFile } from "@/modules/diet/domain/diet-backup-format";

// Spec 137, fase 5, no banco: o arquivo próprio da Dieta vai e volta exato, é estrito, respeita a área ligada e não deixa
// um arquivo adulterado alcançar a foto de outra pessoa. Só num schema descartável (`teste`, ou o de DIET_TEST_SCHEMA).
const schema = databaseSchema(process.env.DATABASE_URL ?? "");
const isolated = schema !== "public" && schema === (process.env.DIET_TEST_SCHEMA ?? "teste");
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const users = [owner, other, stranger];
const NOW = new Date("2026-12-12T15:00:00Z");
const storageDir = mkdtempSync(path.join(tmpdir(), "dieta-backup-"));
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const PLAN = randomUUID();
const OATS = randomUUID();
const OIL = randomUUID();
const CHECK_IN = randomUUID();
const PHOTO = randomUUID();
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xd9]);
const pdf = new TextEncoder().encode("%PDF-1.4 teste");

before(async () => {
  process.env.DOCUMENT_STORAGE_DIR = storageDir;
  if (!isolated) return;
  await prisma.user.createMany({ data: users.map((id) => ({ id, name: "teste", email: `${id}@example.test` })) });
  await prisma.moduleGrant.createMany({ data: [{ userId: owner, module: "DIET" }, { userId: other, module: "DIET" }, { userId: owner, module: "HEALTH" }] });

  await as(owner, async () => {
    await savePhase(phaseSchema.parse({ id: randomUUID(), name: "Cutting", kind: "CUTTING", startDate: "2026-11-01" }));
    await saveFood(foodSchema.parse({ id: OATS, name: "Aveia em flocos", source: "TACO", sourceCode: "7", sourceName: "Aveia, flocos, crua", kcal: 393.82, proteinG: 13.92, carbsG: 66.64, fatG: 8.5 }));
    await saveFood(foodSchema.parse({ id: OIL, name: "Azeite", source: "TACO", sourceCode: "260", sourceName: "Azeite, de oliva", kcal: 884, proteinG: 0, carbsG: 0, fatG: 100, gramsPerMl: 0.916 }));
    await savePlan(
      savePlanSchema.parse({
        id: PLAN,
        label: "D26",
        startDate: "2026-11-25",
        waterLiters: 5,
        coachFeedback: "Linha 1\nLinha 2",
        structure: {
          dayTypes: [{ key: "m", label: "Médio", daysPerCycle: 1 }, { key: "b", label: "Baixo", daysPerCycle: 3 }],
          meals: [
            { name: "Refeição 1", items: [{ dayType: "m", food: "Farelo", quantity: "40,5", unit: "G", foods: [{ foodId: OATS, grams: "40,5" }, { foodId: OIL, grams: 4.58 }] }, { food: "Café" }] },
          ],
        },
      }),
    );
    await attachPlanFile(PLAN, pdf, "dieta.pdf");
    await saveAdjustment(adjustmentSchema.parse({ id: randomUUID(), planId: PLAN, date: "2026-11-28", kind: "Troca", description: "Arroz por batata" }));
    await saveCheckIn(checkInSchema.parse({ id: CHECK_IN, date: "2026-11-24", weightKg: "72,4", weightApprox: true, adherenceDiet: 8, hunger: { baixo: 5 }, report: "Bom dia" }));
    await saveCheckIn(checkInSchema.parse({ id: randomUUID(), date: "2026-12-08" }));
    await savePhoto(photoFieldsSchema.parse({ id: PHOTO, checkInId: CHECK_IN, takenOn: "2026-11-24", pose: "FRONT" }), jpeg);
    await saveEvent(eventSchema.parse({ id: randomUUID(), date: "2026-11-27", category: "TRAVEL", description: "Viagem" }));
  });
});

after(async () => {
  rmSync(storageDir, { recursive: true, force: true });
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: users } } });
  await prisma.$disconnect();
});

test("sem a área ligada, exportar, conferir e restaurar são recusados", { skip: !isolated }, async () => {
  await assert.rejects(as(stranger, () => exportDietBackup()), ModuleAccessError);
  await assert.rejects(as(stranger, () => previewDietBackup({})), ModuleAccessError);
  await assert.rejects(as(stranger, () => restoreDietBackup({})), ModuleAccessError);
});

test("ida e volta exata, com as fotos e o PDF, e repetir não duplica", { skip: !isolated }, async () => {
  const exported = clone(await as(owner, () => exportDietBackup(NOW)));
  const text = JSON.stringify(exported);

  assert.equal(exported.format, "prumo-dieta");
  assert.ok(!text.includes(owner), "o arquivo não traz o usuário nem o caminho dos arquivos");
  assert.deepEqual(exported.tables.dietMealItems.map((row) => row.quantity).sort(), ["40.50", null].sort());
  assert.deepEqual([exported.version, exported.tables.dietFoods.find((row) => row.id === OIL)!.gramsPerMl, exported.tables.dietItemFoods.map((row) => row.grams).sort()], [2, "0.916", ["4.58", "40.50"]]);
  assert.equal(exported.tables.dietMealItems.find((row) => row.quantity === "40.50")!.kcal, "200.00"); // 40,5 g de aveia + 4,58 g de azeite
  assert.equal(exported.tables.dietCheckIns.find((row) => row.id === CHECK_IN)!.date, "2026-11-24");

  await as(owner, () => savePlan(savePlanSchema.parse({ id: randomUUID(), label: "Extra", startDate: "2026-12-10" })));
  const preview = await as(owner, () => previewDietBackup(exported));
  assert.deepEqual([preview.firstDay, preview.lastDay, preview.file.dietPlans, preview.current.dietPlans, preview.fileWarnings], ["2026-11-24", "2026-12-08", 1, 2, []]);

  for (let round = 0; round < 2; round += 1) {
    await as(owner, () => restoreDietBackup(exported));
    const again = clone(await as(owner, () => exportDietBackup(NOW)));
    assert.deepEqual(again, exported);
  }
  assert.ok(await as(owner, () => readPhotoFile(PHOTO)), "a foto continua abrindo");
  assert.equal(await prisma.backupImportLog.count({ where: { userId: owner, area: "diet" } }), 2);
});

test("em outra conta: ids novos, sem as fotos e o PDF que não são dela, e o dono não muda", { skip: !isolated }, async () => {
  const exported = clone(await as(owner, () => exportDietBackup(NOW)));
  const preview = await as(other, () => previewDietBackup(exported));
  assert.equal(preview.fileWarnings.length, 2);

  const counts = await as(other, () => restoreDietBackup(exported));
  assert.deepEqual([counts.dietPlans, counts.dietMealItems, counts.dietCheckIns, counts.dietPhotos], [1, 2, 2, 0]);
  const parts = await prisma.dietItemFood.findMany({ where: { userId: other }, include: { food: true } });
  assert.deepEqual([parts.length, parts.every((part) => part.food.userId === other && part.foodId !== OATS && part.foodId !== OIL)], [2, true], "o cadastro vai junto, com ids próprios");
  const plan = await prisma.dietPlan.findFirstOrThrow({ where: { userId: other }, include: { items: true, dayTypes: true, meals: true } });
  assert.notEqual(plan.id, PLAN);
  assert.equal(plan.fileKey, null);
  assert.equal(plan.items.filter((item) => item.dayTypeId === plan.dayTypes.find((type) => type.label === "Médio")!.id).length, 1);
  assert.deepEqual(clone(await as(owner, () => exportDietBackup(NOW))), exported);

  // Apagar a cópia não alcança o PDF do dono.
  await as(other, () => deletePlan(plan.id));
  assert.equal((await as(owner, () => previewDietBackup(exported))).fileWarnings.length, 0);
});

test("com os arquivos do .zip, outra conta recebe as fotos e o PDF, e o próprio backup dela volta inteiro", { skip: !isolated }, async () => {
  const exported = clone(await as(owner, () => exportDietBackup(NOW)));
  const refs = [
    { kind: "photo", id: PHOTO, contentType: "image/jpeg", bytes: jpeg.length },
    { kind: "plan", id: PLAN, contentType: "application/pdf", bytes: pdf.length },
  ];
  assert.deepEqual(await as(owner, () => missingDietFiles(refs)), [], "o dono já tem os dois");
  assert.deepEqual(await as(owner, () => missingDietFiles([{ ...refs[0], bytes: 1 }])), [PHOTO], "outro tamanho é outro arquivo");
  assert.deepEqual((await as(other, () => missingDietFiles(refs))).sort(), [PHOTO, PLAN].sort());

  await assert.rejects(as(other, () => storeDietBackupFile("photo", PHOTO, pdf)), /não pode ser guardado/);
  await assert.rejects(as(other, () => storeDietBackupFile("plan", PLAN, jpeg)), /não pode ser guardado/);
  await assert.rejects(as(stranger, () => storeDietBackupFile("photo", PHOTO, jpeg)), ModuleAccessError);
  await as(other, () => storeDietBackupFile("photo", PHOTO, jpeg));
  await as(other, () => storeDietBackupFile("plan", PLAN, pdf));

  const counts = await as(other, () => restoreDietBackup(exported));
  assert.deepEqual([counts.dietPhotos, counts.dietPlans], [1, 1]);
  const photo = await prisma.dietPhoto.findFirstOrThrow({ where: { userId: other } });
  assert.ok(photo.fileKey.startsWith(`users/${other}/`));
  assert.notEqual(photo.id, PHOTO, "o id era de outra pessoa");
  assert.deepEqual(new Uint8Array((await as(other, () => readPhotoFile(photo.id)))!.bytes), jpeg);

  // O caminho da foto ficou com o id antigo; mesmo só com o JSON, o backup desta conta a encontra.
  const own = clone(await as(other, () => exportDietBackup(NOW)));
  assert.deepEqual((await as(other, () => previewDietBackup(own))).fileWarnings, []);
  assert.equal((await as(other, () => restoreDietBackup(own))).dietPhotos, 1);
  assert.ok(await as(other, () => readPhotoFile(photo.id)));
});

test("um arquivo da versão 1, sem o cadastro de alimentos, ainda restaura", { skip: !isolated }, async () => {
  const exported = clone(await as(owner, () => exportDietBackup(NOW)));
  const { dietFoods, dietItemFoods, ...tables } = exported.tables;
  assert.ok(dietFoods.length > 0 && dietItemFoods.length > 0);
  const counts = await as(other, () => restoreDietBackup({ ...exported, version: 1, tables }));
  assert.deepEqual([counts.dietMealItems, counts.dietFoods, counts.dietItemFoods], [2, 0, 0]);
  assert.equal((await prisma.dietMealItem.findFirstOrThrow({ where: { userId: other, quantity: { not: null } } })).kcal?.toNumber(), 200);
  await assert.rejects(as(other, () => restoreDietBackup({ ...exported, tables })), /não traz a tabela dietFoods/);
});

test("o arquivo é conferido inteiro antes de gravar", { skip: !isolated }, async () => {
  const good = clone(await as(owner, () => exportDietBackup(NOW)));
  const bad = async (change: (file: DietBackupFile) => void, pattern: RegExp) => {
    const file = clone(good);
    change(file);
    await assert.rejects(as(owner, () => restoreDietBackup(file)), (error: Error) => error instanceof DietBackupValidationError && pattern.test(error.message), String(pattern));
  };

  await bad((file) => Object.assign(file, { format: "prumo-saude" }), /outra área/);
  await bad((file) => Object.assign(file, { version: 3 }), /mais nova/);
  await bad((file) => Object.assign(file.tables.dietFoods[1], { name: ` ${String(file.tables.dietFoods[0].name).toUpperCase()}` }), /dois alimentos com o mesmo nome/);
  await bad((file) => Object.assign(file.tables.dietFoods[1], { sourceCode: file.tables.dietFoods[0].sourceCode }), /mesmo registro da fonte/);
  await bad((file) => Object.assign(file.tables.dietItemFoods[0], { foodId: randomUUID() }), /dietFoods que não existe/);
  await bad((file) => Object.assign(file.tables, { dietEvents: undefined }), /não traz a tabela dietEvents/);
  await bad((file) => Object.assign(file.tables, { users: [] }), /não conhece/);
  await bad((file) => Object.assign(file.tables.dietPhotos[0], { fileKey: "users/outro/dieta/fotos/x.jpg" }), /dietPhotos/);
  await bad((file) => Object.assign(file.tables.dietMealItems[0], { kcal: "-1" }), /kcal/);
  await bad((file) => Object.assign(file.tables.dietMealItems[0], { mealId: randomUUID() }), /dietMeals que não existe/);
  await bad((file) => file.tables.dietPlans.push({ ...file.tables.dietPlans[0], id: randomUUID(), label: "d26" }), /mesmo rótulo/);
  await bad((file) => file.tables.dietPhases.push({ ...file.tables.dietPhases[0], id: randomUUID() }), /sobrepostas/);
  await bad((file) => Object.assign(file.tables.dietPlans[0], { endDate: "2026-01-01" }), /fim antes/);
  await bad((file) => {
    const plan = { ...file.tables.dietPlans[0], id: randomUUID(), label: "D27" };
    file.tables.dietPlans.push(plan);
    file.tables.dietMealItems[0].planId = plan.id;
  }, /outra dieta/);
  assert.deepEqual(clone(await as(owner, () => exportDietBackup(NOW))), good);
});

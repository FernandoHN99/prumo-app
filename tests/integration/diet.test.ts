import "../support/env";

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import {
  deleteCheckIn,
  deletePlan,
  DietEditError,
  readPhotoFile,
  saveCheckIn,
  saveItemMacros,
  savePhase,
  savePhoto,
  savePlan,
} from "@/modules/diet/application/diet-editing";
import { checkInSchema, phaseSchema, photoFieldsSchema, savePlanSchema } from "@/modules/diet/application/diet-input";
import { compareDietPeriods, getDietOverview, getDietPeriod, getDietSummary } from "@/modules/diet/application/get-diet-view";

// Spec 137, no banco: só roda num schema descartável (`teste`, ou o de `DIET_TEST_SCHEMA`). Em public, é ignorado.
const schema = databaseSchema(process.env.DATABASE_URL ?? "");
const isolated = schema !== "public" && schema === (process.env.DIET_TEST_SCHEMA ?? "teste");
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const NOW = new Date("2026-12-11T15:00:00Z");
const storageDir = mkdtempSync(path.join(tmpdir(), "dieta-teste-"));

before(async () => {
  process.env.DOCUMENT_STORAGE_DIR = storageDir;
  if (!isolated) return;
  for (const [id, label] of [
    [owner, "dono da Dieta"],
    [other, "outro com a Dieta"],
    [stranger, "só com Remédios"],
  ]) {
    await prisma.user.create({ data: { id, name: label, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.createMany({
    data: [
      { userId: owner, module: "DIET" },
      { userId: other, module: "DIET" },
      { userId: stranger, module: "HEALTH" },
    ],
  });
});

after(async () => {
  rmSync(storageDir, { recursive: true, force: true });
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [owner, other, stranger] } } });
  await prisma.$disconnect();
});

const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
const plan = (input: Record<string, unknown>) => savePlanSchema.parse(input);
const checkIn = (input: Record<string, unknown>) => checkInSchema.parse(input);

const D1 = randomUUID();
const D2 = randomUUID();

test("sem a concessão DIET, leitura e gravação são recusadas e nada é gravado", { skip: !isolated }, async () => {
  await assert.rejects(as(stranger, () => getDietOverview({ now: NOW })), ModuleAccessError);
  await assert.rejects(as(stranger, () => savePlan(plan({ id: randomUUID(), label: "X", startDate: "2026-01-01" }))), ModuleAccessError);
  assert.equal(await prisma.dietPlan.count({ where: { userId: stranger } }), 0);
});

test("a dieta grava com tipos de dia, refeições e itens; regravar com o mesmo id altera sem duplicar", { skip: !isolated }, async () => {
  const structure = {
    dayTypes: [
      { key: "alto", label: "Alto", daysPerCycle: 3 },
      { key: "medio", label: "Médio", daysPerCycle: 2 },
    ],
    meals: [
      {
        name: "Refeição 1",
        items: [
          { dayType: "alto", food: "Pão", quantity: 3, unit: "UNIT", kcal: 300, proteinG: 10, carbsG: 50, fatG: 5, referenceSource: "PROFESSIONAL" },
          { dayType: "medio", food: "Whey", quantity: "20", unit: "G", kcal: 80, proteinG: 16, carbsG: 2, fatG: 1, referenceSource: "PROFESSIONAL" },
          { dayType: null, food: "Creatina", quantity: 5, unit: "G" },
        ],
      },
      { name: "Opcional", optional: true, items: [{ food: "Whey + gelatina", kcal: 120, proteinG: 20, carbsG: 5, fatG: 1 }] },
    ],
  };

  const first = await as(owner, () => savePlan(plan({ id: D1, label: "D21B", professional: "Marcelo", startDate: "2026-08-25", endDate: "2026-08-31", structure })));
  assert.equal(first.created, true);
  const again = await as(owner, () => savePlan(plan({ id: D1, label: "D21B", title: "agosto 2", startDate: "2026-08-25", endDate: "2026-08-31" })));
  assert.equal(again.created, false);
  assert.equal(await prisma.dietPlan.count({ where: { userId: owner } }), 1);
  assert.equal(await prisma.dietMealItem.count({ where: { userId: owner } }), 4, "sem `structure`, a estrutura fica");

  await assert.rejects(as(owner, () => savePlan(plan({ id: randomUUID(), label: "d21b", startDate: "2026-09-01" }))), DietEditError, "rótulo único sem caixa");
  // O outro usuário pode usar o mesmo rótulo, e não enxerga a dieta do dono.
  await as(other, () => savePlan(plan({ id: randomUUID(), label: "D21B", startDate: "2026-09-01" })));
  assert.equal((await as(other, () => getDietOverview({ now: NOW }))).plans.some((entry) => entry.id === D1), false);
  await assert.rejects(as(other, () => deletePlan(D1)), DietEditError);
});

test("macros: soma por tipo de dia, sem a opcional, média pesada pelo ciclo e item sem número deixa parcial", { skip: !isolated }, async () => {
  const summary = (await as(owner, () => getDietOverview({ now: NOW }))).plans.find((entry) => entry.id === D1);
  assert.ok(summary);
  assert.deepEqual(summary.totals.map((total) => [total.label, total.macros.kcal, total.missing]), [
    ["Alto", 300, 1],
    ["Médio", 80, 1],
  ]);
  assert.equal(summary.average.complete, false);
  assert.equal(Math.round(summary.average.macros.kcal), 212); // (300×3 + 80×2) / 5

  const creatina = await prisma.dietMealItem.findFirstOrThrow({ where: { planId: D1, food: "Creatina" } });
  await as(owner, () => saveItemMacros({ planId: D1, items: [{ id: creatina.id, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, referenceSource: "MANUAL", referenceName: null, foods: null, foodsNote: null }] }));
  const after = (await as(owner, () => getDietOverview({ now: NOW }))).plans.find((entry) => entry.id === D1);
  assert.equal(after?.average.complete, true);

  await assert.rejects(
    as(owner, () => saveItemMacros({ planId: D1, items: [{ id: randomUUID(), kcal: 1, proteinG: 0, carbsG: 0, fatG: 0, referenceSource: null, referenceName: null, foods: null, foodsNote: null }] })),
    DietEditError,
  );
});

const CI1 = randomUUID();
const CI2 = randomUUID();

test("o check-in abre um período até o próximo: dietas pelos dias, peso, relato do fim e fotos", { skip: !isolated }, async () => {
  await as(owner, () => saveCheckIn(checkIn({ id: CI1, date: "2026-08-24", weightKg: "69,5", adherenceDiet: 7, hunger: { baixo: 2 } })));
  await as(owner, () =>
    saveCheckIn(checkIn({ id: CI2, date: "2026-09-01", weightKg: 70.3, weightApprox: true, adherenceDiet: 8, adherenceTraining: 9, adherenceNote: "Viagem no meio." })),
  );
  await as(owner, () => savePlan(plan({ id: D2, label: "D23", startDate: "2026-09-02", coachFeedback: "Gostei do físico.", cardio: "30 min 6x" })));

  const detail = await as(owner, () => getDietPeriod(CI1, { now: NOW }));
  assert.ok(detail);
  assert.equal(detail.period.lastDate, "2026-08-31");
  assert.deepEqual(detail.period.plans.map((entry) => [entry.summary.label, entry.days]), [["D21B", 7]]);
  assert.equal(detail.period.weight?.days, 8);
  assert.equal(Math.round(detail.period.weight!.gramsPerDay!), 100);
  assert.equal(detail.period.weight?.approx, true);
  assert.equal(detail.period.next?.adherenceTraining, 9);
  assert.equal(detail.period.next?.adherenceNote, "Viagem no meio.");
  assert.equal(detail.nextId, CI2);

  const last = await as(owner, () => getDietPeriod(CI2, { now: NOW }));
  assert.equal(last?.period.current, true);
  assert.equal(last?.period.plans[0].summary.coachFeedback, "Gostei do físico.");
  assert.equal(await as(other, () => getDietPeriod(CI1, { now: NOW })), null);
  assert.equal(checkInSchema.safeParse({ id: randomUUID(), date: "2026-09-03", weightKg: 500 }).success, false);
  assert.equal(checkInSchema.safeParse({ id: randomUUID(), date: "2026-09-03", adherenceTraining: 11 }).success, false);
});

test("fases não se sobrepõem", { skip: !isolated }, async () => {
  await as(owner, () => savePhase(phaseSchema.parse({ id: randomUUID(), name: "Recomposição", kind: "RECOMPOSITION", startDate: "2026-05-26", endDate: "2026-11-05" })));
  await assert.rejects(
    as(owner, () => savePhase(phaseSchema.parse({ id: randomUUID(), name: "Cutting 2", kind: "CUTTING", startDate: "2026-11-01" }))),
    /sobrepõe/,
  );
  await as(owner, () => savePhase(phaseSchema.parse({ id: randomUUID(), name: "Cutting 2", kind: "CUTTING", startDate: "2026-11-06" })));
  const overview = await as(owner, () => getDietOverview({ now: NOW }));
  assert.equal(overview.phases.find((phase) => phase.endDate === null)?.name, "Cutting 2");
  assert.equal(overview.plans.find((entry) => entry.id === D1)?.phase?.name, "Recomposição");
});

// JPEG mínimo de 2×1: cabeçalho, um SOF0 com as dimensões e o fim.
const TINY_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x02, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);

test("fotos: tipo pelos bytes, dimensões, só do dono, e apagar o check-in leva as fotos", { skip: !isolated }, async () => {
  const checkInId = randomUUID();
  await as(owner, () => saveCheckIn(checkIn({ id: checkInId, date: "2026-10-14", weightKg: 72.8 })));
  const photoId = randomUUID();
  const fields = photoFieldsSchema.parse({ id: photoId, checkInId, takenOn: "2026-10-14", pose: "FRONT", fasted: true });

  await assert.rejects(as(owner, () => savePhoto(fields, new TextEncoder().encode("não é imagem"))), DietEditError);
  await as(owner, () => savePhoto(fields, TINY_JPEG));
  const row = await prisma.dietPhoto.findUniqueOrThrow({ where: { id: photoId } });
  assert.deepEqual([row.contentType, row.width, row.height], ["image/jpeg", 2, 1]);
  assert.ok(row.fileKey.startsWith(`users/${owner}/dieta/fotos/`));

  assert.equal((await as(owner, () => readPhotoFile(photoId)))?.bytes.length, TINY_JPEG.length);
  assert.equal(await as(other, () => readPhotoFile(photoId)), null);

  await as(owner, () => deleteCheckIn(checkInId));
  assert.equal(await prisma.dietPhoto.count({ where: { id: photoId } }), 0);
});

test("comparar e resumir para o MCP usam o mesmo cálculo", { skip: !isolated }, async () => {
  const compared = await as(owner, () => compareDietPeriods(CI1, CI2, { now: NOW }));
  assert.equal(compared?.first.period.checkIn.date, "2026-08-24");
  assert.equal(compared?.second.period.current, true);
  assert.equal(await as(owner, () => compareDietPeriods(CI1, randomUUID(), { now: NOW })), null);

  const summary = await as(owner, () => getDietSummary({ now: NOW }));
  assert.deepEqual(summary.plans.map((entry) => entry.label), ["D21B", "D23"]);
  assert.equal(summary.periods.length, 2);

  await as(owner, () => deletePlan(D1));
  assert.equal(await prisma.dietMealItem.count({ where: { planId: D1 } }), 0);
  assert.deepEqual((await as(owner, () => getDietPeriod(CI1, { now: NOW })))?.period.plans, []);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { fixedClock } from "@/core/clock";
import { DoseAlreadyRecorded, MedicationNameTaken, type HealthRepository, type MedicationData } from "@/modules/health/application/ports/health";
import {
  CreateMedicationUseCase,
  DeleteDosesUseCase,
  DeleteMedicationUseCase,
  RegisterDosesUseCase,
  UpdateMedicationUseCase,
} from "@/modules/health/application/use-cases/health-editing";

// Spec 142, F5: os casos de uso da Saúde sem banco.

class MemoryHealth implements HealthRepository {
  medications: (MedicationData & { id: string; archivedAt: Date | null })[] = [];
  doses: { id: string; medicationId: string; amount: string }[] = [];
  raceOnce = false;

  async createMedication(data: MedicationData) {
    if (this.medications.some((entry) => entry.normalizedName === data.normalizedName)) throw new MedicationNameTaken();
    const id = `m${this.medications.length + 1}`;
    this.medications.push({ ...data, id, archivedAt: null });
    return { id };
  }
  async medicationUnit(id: string) {
    return this.medications.find((entry) => entry.id === id)?.unit ?? null;
  }
  async medicationExists(id: string) {
    return this.medications.some((entry) => entry.id === id);
  }
  async updateMedication(id: string, data: MedicationData) {
    Object.assign(this.medications.find((entry) => entry.id === id)!, data);
  }
  async setArchivedAt(id: string, archivedAt: Date | null) {
    const medication = this.medications.find((entry) => entry.id === id);
    if (medication) medication.archivedAt = archivedAt;
    return medication ? 1 : 0;
  }
  async deleteMedication(id: string) {
    this.medications = this.medications.filter((entry) => entry.id !== id);
  }
  async countDosesOf(medicationId: string) {
    return this.doses.filter((dose) => dose.medicationId === medicationId).length;
  }
  async medicationsForDoses(ids: readonly string[]) {
    return this.medications.filter((entry) => ids.includes(entry.id));
  }
  async existingDoseIds(ids: readonly string[]) {
    return new Set(this.doses.filter((dose) => ids.includes(dose.id)).map((dose) => dose.id));
  }
  async createDoses(doses: { id: string; medicationId: string; amount: string }[]) {
    if (this.raceOnce) {
      this.raceOnce = false;
      this.doses.push(doses[0]);
      throw new DoseAlreadyRecorded();
    }
    this.doses.push(...doses);
  }
  async updateDose() {
    return 0;
  }
  async countDoses(ids: readonly string[]) {
    return this.doses.filter((dose) => ids.includes(dose.id)).length;
  }
  async deleteDoses(ids: readonly string[]) {
    const before = this.doses.length;
    this.doses = this.doses.filter((dose) => !ids.includes(dose.id));
    return before - this.doses.length;
  }
}

const NOW = fixedClock("2026-12-16T15:00:00Z");

function setup() {
  const health = new MemoryHealth();
  return { health, unitOfWork: { run: <T>(work: (repository: HealthRepository) => Promise<T>) => work(health) } };
}

test("remédio: nome único sem caixa nem acento; unidade trava depois da primeira dose", async () => {
  const { health, unitOfWork } = setup();
  const create = new CreateMedicationUseCase(unitOfWork);
  const created = await create.execute({ name: "  Dipirona ", defaultDose: 500_000, unit: "MG" });
  assert.ok(created.isRight());
  assert.equal(health.medications[0].name, "Dipirona");

  const twin = await create.execute({ name: "DIPIRONA", defaultDose: 1, unit: "MG" });
  assert.ok(twin.isLeft());
  assert.equal(twin.value.message, "Já existe um remédio com este nome.");

  health.doses.push({ id: "d1", medicationId: created.value.id, amount: "500" });
  const changed = await new UpdateMedicationUseCase(unitOfWork).execute(created.value.id, { name: "Dipirona", defaultDose: 1, unit: "ML" });
  assert.ok(changed.isLeft());
  assert.match(changed.value.message, /unidade não muda/);

  const removed = await new DeleteMedicationUseCase(unitOfWork).execute(created.value.id);
  assert.ok(removed.isLeft());
  assert.match(removed.value.message, /Arquive-o/);
});

test("doses: a padrão preenche, repetir não duplica, corrida com outro pedido vira repetição", async () => {
  const { health, unitOfWork } = setup();
  health.medications.push({ id: "m1", name: "Dipirona", normalizedName: "dipirona", defaultDose: "500", unit: "MG", archivedAt: null });
  const register = new RegisterDosesUseCase(unitOfWork, NOW);
  const dose = { id: "d1", medicationId: "m1", takenAt: new Date("2026-12-16T12:00:00Z"), reason: null };

  const first = await register.execute([dose]);
  assert.deepEqual(first.isRight() && first.value, { created: 1, repeated: 0 });
  assert.equal(health.doses[0].amount, "500");
  assert.deepEqual((await register.execute([dose])).value, { created: 0, repeated: 1 });

  health.raceOnce = true;
  const raced = await register.execute([{ ...dose, id: "d2" }]);
  assert.deepEqual(raced.value, { created: 0, repeated: 1 });

  const future = await register.execute([{ ...dose, id: "d3", takenAt: new Date("2026-12-16T15:10:00Z") }]);
  assert.ok(future.isLeft());
  assert.match(future.value.message, /futuro/);

  health.medications[0].archivedAt = new Date();
  const archived = await register.execute([{ ...dose, id: "d4" }]);
  assert.ok(archived.isLeft());
  assert.match(archived.value.message, /arquivado/);
});

test("apagar doses é tudo ou nada", async () => {
  const { health, unitOfWork } = setup();
  health.doses.push({ id: "d1", medicationId: "m1", amount: "1" });
  const partial = await new DeleteDosesUseCase(unitOfWork).execute(["d1", "outra"]);
  assert.ok(partial.isLeft());
  assert.equal(health.doses.length, 1);
  assert.deepEqual((await new DeleteDosesUseCase(unitOfWork).execute(["d1", "d1"])).value, 1);
});

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import { DoseAlreadyRecorded, MedicationNameTaken, type HealthRepository, type MedicationData } from "@/modules/health/application/ports/health";
import type { DoseUnit } from "@/modules/health/domain/dose";

// Adaptador do Prisma da Saúde (spec 142, F5). O cliente está preso ao usuário; a unicidade do nome e do id da dose é
// do banco, e o adaptador a traduz nos erros da porta.

type Transaction = Prisma.TransactionClient;

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export class PrismaHealthRepository implements HealthRepository {
  constructor(private readonly db: Transaction) {}

  async createMedication(data: MedicationData) {
    try {
      return await this.db.medication.create({ data: { ...data, userId: SCOPED_USER }, select: { id: true } });
    } catch (error) {
      throw isUniqueViolation(error) ? new MedicationNameTaken() : error;
    }
  }

  async medicationUnit(id: string) {
    return ((await this.db.medication.findFirst({ where: { id }, select: { unit: true } }))?.unit as DoseUnit | undefined) ?? null;
  }

  async medicationExists(id: string) {
    return (await this.db.medication.findFirst({ where: { id }, select: { id: true } })) !== null;
  }

  async updateMedication(id: string, data: MedicationData) {
    try {
      await this.db.medication.update({ where: { id }, data });
    } catch (error) {
      throw isUniqueViolation(error) ? new MedicationNameTaken() : error;
    }
  }

  async setArchivedAt(id: string, archivedAt: Date | null) {
    return (await this.db.medication.updateMany({ where: { id }, data: { archivedAt } })).count;
  }

  async deleteMedication(id: string) {
    await this.db.medication.deleteMany({ where: { id } });
  }

  countDosesOf(medicationId: string) {
    return this.db.medicationDose.count({ where: { medicationId } });
  }

  async medicationsForDoses(ids: readonly string[]) {
    const rows = await this.db.medication.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, defaultDose: true, archivedAt: true } });
    return rows.map((row) => ({ ...row, defaultDose: row.defaultDose.toString() }));
  }

  async existingDoseIds(ids: readonly string[]) {
    return new Set((await this.db.medicationDose.findMany({ where: { id: { in: [...ids] } }, select: { id: true } })).map((dose) => dose.id));
  }

  async createDoses(doses: { id: string; medicationId: string; takenAt: Date; amount: string; reason: string | null }[]) {
    try {
      await this.db.medicationDose.createMany({ data: doses.map((dose) => ({ ...dose, userId: SCOPED_USER })) });
    } catch (error) {
      throw isUniqueViolation(error) ? new DoseAlreadyRecorded() : error;
    }
  }

  async updateDose(id: string, data: { takenAt: Date; amount: string; reason: string | null }) {
    return (await this.db.medicationDose.updateMany({ where: { id }, data })).count;
  }

  countDoses(ids: readonly string[]) {
    return this.db.medicationDose.count({ where: { id: { in: [...ids] } } });
  }

  async deleteDoses(ids: readonly string[]) {
    return (await this.db.medicationDose.deleteMany({ where: { id: { in: [...ids] } } })).count;
  }
}

export class PrismaHealthUnitOfWork implements UnitOfWork<HealthRepository> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (health: HealthRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaHealthRepository(transaction)), { maxWait: 10_000, timeout: 30_000 });
  }
}

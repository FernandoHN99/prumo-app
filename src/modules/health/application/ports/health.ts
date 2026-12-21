import type { DoseUnit } from "@/modules/health/domain/dose";

// Portas da Saúde (spec 142, F5): remédios e doses do usuário da operação. As doses guardam a dose em texto decimal
// exato (milésimos convertidos), como o banco.

/** O nome já é de outro remédio do usuário (único sem caixa nem acento). */
export class MedicationNameTaken extends Error {}

/** Algum id de dose já foi gravado (outro pedido no meio do caminho). */
export class DoseAlreadyRecorded extends Error {}

export type MedicationData = { name: string; normalizedName: string; defaultDose: string; unit: DoseUnit };

export interface HealthRepository {
  /** Lança `MedicationNameTaken`. */
  createMedication(data: MedicationData): Promise<{ id: string }>;
  medicationUnit(id: string): Promise<DoseUnit | null>;
  medicationExists(id: string): Promise<boolean>;
  /** Lança `MedicationNameTaken`. */
  updateMedication(id: string, data: MedicationData): Promise<void>;
  /** Devolve quantos achou. */
  setArchivedAt(id: string, archivedAt: Date | null): Promise<number>;
  deleteMedication(id: string): Promise<void>;
  countDosesOf(medicationId: string): Promise<number>;
  medicationsForDoses(ids: readonly string[]): Promise<{ id: string; name: string; defaultDose: string; archivedAt: Date | null }[]>;
  existingDoseIds(ids: readonly string[]): Promise<Set<string>>;
  /** Lança `DoseAlreadyRecorded`. */
  createDoses(doses: { id: string; medicationId: string; takenAt: Date; amount: string; reason: string | null }[]): Promise<void>;
  /** Devolve quantas achou. */
  updateDose(id: string, data: { takenAt: Date; amount: string; reason: string | null }): Promise<number>;
  countDoses(ids: readonly string[]): Promise<number>;
  deleteDoses(ids: readonly string[]): Promise<number>;
}

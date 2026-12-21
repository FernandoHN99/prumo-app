import { fixedClock, systemClock } from "@/core/clock";
import type { Either } from "@/core/either";
import { getHealthContext } from "@/modules/health/application/health-db";
import {
  makeCreateMedication,
  makeDeleteDoses,
  makeDeleteMedication,
  makeRegisterDoses,
  makeSetMedicationArchived,
  makeUpdateDose,
  makeUpdateMedication,
} from "@/modules/health/composition/health";
import type { HealthEditError } from "@/modules/health/domain/health-rules";
import type { DoseFields, MedicationFields, NewDose } from "@/modules/health/domain/health-rules";

// Gravações de Saúde (spec 120). Desde a F5 da spec 142 a regra está nos casos de uso de
// `application/use-cases/health-editing.ts`; aqui ficam as entradas da tela (Server Actions) e do MCP, com o cliente da
// área (concessão conferida, usuário da sessão ou do MCP). Um erro esperado vira `HealthEditError`, como sempre.

export { HealthEditError } from "@/modules/health/domain/health-rules";
export type { DoseFields, MedicationFields, NewDose } from "@/modules/health/domain/health-rules";
export type { RegisterResult } from "@/modules/health/application/use-cases/health-editing";

async function dependencies(now?: Date) {
  const { prisma } = await getHealthContext();
  return { prisma, clock: now ? fixedClock(now) : systemClock };
}

function unwrap<T>(result: Either<HealthEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Cadastra um remédio. O nome é único por usuário, sem diferenciar caixa e acento. */
export async function createMedication(input: MedicationFields): Promise<{ id: string }> {
  return unwrap(await makeCreateMedication(await dependencies()).execute(input));
}

/** Altera nome, dose padrão e unidade (a unidade trava depois da primeira dose). */
export async function updateMedication(id: string, input: MedicationFields): Promise<void> {
  unwrap(await makeUpdateMedication(await dependencies()).execute(id, input));
}

/** Arquiva (some da lista, o histórico fica) ou reativa um remédio. */
export async function setMedicationArchived(id: string, archived: boolean, now = new Date()): Promise<void> {
  unwrap(await makeSetMedicationArchived(await dependencies(now)).execute(id, archived));
}

/** Exclui um remédio sem doses. */
export async function deleteMedication(id: string): Promise<void> {
  unwrap(await makeDeleteMedication(await dependencies()).execute(id));
}

/** Registra doses (de uma a 200) numa transação; repetir o id não grava de novo. */
export async function registerDoses(doses: readonly NewDose[], options: { now?: Date } = {}) {
  return unwrap(await makeRegisterDoses(await dependencies(options.now)).execute(doses));
}

/** Corrige a data e hora, a dose e o motivo de uma dose já registrada. */
export async function updateDose(id: string, fields: DoseFields, options: { now?: Date } = {}): Promise<void> {
  unwrap(await makeUpdateDose(await dependencies(options.now)).execute(id, fields));
}

/** Apaga doses, todas ou nenhuma. */
export async function deleteDoses(ids: readonly string[]): Promise<number> {
  return unwrap(await makeDeleteDoses(await dependencies()).execute(ids));
}

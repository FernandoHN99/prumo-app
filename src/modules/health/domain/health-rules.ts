import { UseCaseError } from "@/core/use-case-error";
import { cleanMedicationName, MAX_NAME_LENGTH, type DoseUnit, type Milli } from "@/modules/health/domain/dose";

// Regras puras da Saúde (spec 120): nome do remédio, data da dose e as mensagens que a tela e o MCP mostram.

/** Erro de regra da Saúde: a mensagem é a que a tela e o MCP mostram. */
export class HealthEditError extends UseCaseError {
  readonly code = "HEALTH_EDIT";
}

/** A margem do relógio: a dose pode estar até cinco minutos à frente do servidor. */
export const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;
const EARLIEST = new Date("2000-01-01T00:00:00Z");

export const NAME_TAKEN = "Já existe um remédio com este nome.";
export const MEDICATION_NOT_FOUND = "Remédio não encontrado. Atualize a página e tente de novo.";

export type MedicationFields = { name: string; defaultDose: Milli; unit: DoseUnit };
export type DoseFields = { amount: Milli; takenAt: Date; reason: string | null };
export type NewDose = {
  /** UUID do pedido: repetir o mesmo envio não grava de novo. */
  id: string;
  medicationId: string;
  /** Em milésimos; sem ela, vale a dose padrão do remédio. */
  amount?: Milli;
  takenAt: Date;
  reason: string | null;
};

export function assertTakenAt(takenAt: Date, now: Date) {
  if (takenAt.getTime() > now.getTime() + CLOCK_TOLERANCE_MS) {
    throw new HealthEditError("A data e a hora da dose não podem estar no futuro.");
  }

  if (takenAt < EARLIEST) {
    throw new HealthEditError("A data da dose não pode ser anterior a 2000.");
  }
}

export function assertMedicationName(name: string) {
  const clean = cleanMedicationName(name);

  if (clean.length < 1 || clean.length > MAX_NAME_LENGTH) {
    throw new HealthEditError(`O nome do remédio deve ter de 1 a ${MAX_NAME_LENGTH} caracteres.`);
  }

  return clean;
}

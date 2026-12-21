import type { DateOnly } from "@/modules/diet/domain/dates";

// Fases do acompanhamento (spec 137): a fase de uma data é a que a contém; fim nulo = em andamento.

export type PhaseRange = { id: string; startDate: DateOnly; endDate: DateOnly | null };

export function containsDate(phase: Pick<PhaseRange, "startDate" | "endDate">, date: DateOnly): boolean {
  return phase.startDate <= date && (phase.endDate === null || date <= phase.endDate);
}

export function phaseAt<T extends PhaseRange>(phases: readonly T[], date: DateOnly): T | null {
  return phases.find((phase) => containsDate(phase, date)) ?? null;
}

/** A primeira fase (diferente de `candidate`) que se sobrepõe a ela, para recusar a gravação. */
export function overlappingPhase<T extends PhaseRange>(phases: readonly T[], candidate: PhaseRange): T | null {
  const candidateEnd = candidate.endDate ?? "9999-12-31";

  return (
    phases.find((phase) => {
      if (phase.id === candidate.id) return false;
      const phaseEnd = phase.endDate ?? "9999-12-31";
      return phase.startDate <= candidateEnd && candidate.startDate <= phaseEnd;
    }) ?? null
  );
}

import { type Competence } from "@/lib/competence";
import { formatHoursInput, OVERTIME_PAY_KINDS, parseHoursInput, type Hours, type OvertimePayKind } from "@/modules/income/domain/overtime";
import {
  emptyKindHours,
  kindTotal,
  paymentCandidates,
  registeredPayments,
  type AllocationMonth,
  type KindHours,
  type WorkMonthForPayment,
} from "@/modules/income/domain/payslip-hours";

// A aba "Horas extras pagas" do recebimento (spec 105): quantas horas de cada mês de
// trabalho declarado este recebimento pagou, por adicional. Funções puras, sem React.

/** Horas digitadas por mês de trabalho e adicional; o que falta é campo vazio. */
export type PaidHoursGrid = Record<string, Partial<Record<OvertimePayKind, string>>>;

const cell = (hours: Hours) => (hours > 0 ? formatHoursInput(hours) : "");

/** As horas em aberto de um mês: o declarado menos o que outros recebimentos já pagaram. */
export const openHours = (month: AllocationMonth): Hours => Math.max(0, month.payable - kindTotal(month.paid));

/**
 * A grade ao abrir o recebimento: o que ele já tem registrado, por mês de trabalho e adicional. Só entram meses de
 * trabalho declarados.
 */
export function buildPaidHoursGrid({ workMonths, paymentMonth }: { workMonths: readonly WorkMonthForPayment[]; paymentMonth: Competence }): PaidHoursGrid {
  const candidates = paymentCandidates(workMonths, paymentMonth);
  const given = registeredPayments(workMonths, paymentMonth);

  return Object.fromEntries(candidates.map((month) => [month.month, Object.fromEntries(OVERTIME_PAY_KINDS.map((kind) => [kind, cell(given.get(month.month)?.[kind] ?? 0)]))]));
}

/**
 * Separa os meses da tabela: os que ainda têm horas em aberto ficam à vista; os já pagos ficam
 * numa lista à parte, onde ainda dá para pôr horas (ficam como pagas além do declarado). A divisão
 * não depende do que foi digitado, para a linha não pular de lugar enquanto o usuário escreve.
 */
export function splitMonths(candidates: readonly AllocationMonth[]) {
  return { open: candidates.filter((month) => openHours(month) > 0), paid: candidates.filter((month) => openHours(month) === 0) };
}

/** As horas de uma célula: vazio vale zero; texto inválido é NaN. */
export function cellHours(text: string | undefined): Hours {
  const hours = parseHoursInput(text ?? "");
  return hours === null ? 0 : hours;
}

/** Total digitado por adicional nos meses da tabela (texto inválido não conta). */
export function distributedHours(candidates: readonly AllocationMonth[], grid: PaidHoursGrid): KindHours {
  const total = emptyKindHours();

  for (const month of candidates) {
    for (const kind of OVERTIME_PAY_KINDS) {
      const hours = cellHours(grid[month.month]?.[kind]);
      if (!Number.isNaN(hours)) total[kind] += hours;
    }
  }

  return total;
}

/** Alguma célula com texto que não é hora. */
export function hasInvalidCell(candidates: readonly AllocationMonth[], grid: PaidHoursGrid) {
  return candidates.some((month) => OVERTIME_PAY_KINDS.some((kind) => Number.isNaN(cellHours(grid[month.month]?.[kind]))));
}

/** O que a ação grava: só os meses com algo digitado, com o texto das horas como está. */
export function gridAllocations(candidates: readonly AllocationMonth[], grid: PaidHoursGrid) {
  return candidates
    .map((month) => ({
      workMonth: month.month,
      lines: OVERTIME_PAY_KINDS.map((kind) => ({ kind, hours: grid[month.month]?.[kind] ?? "" })).filter((line) => line.hours.trim() !== ""),
    }))
    .filter((allocation) => allocation.lines.length > 0);
}

/** Quanto do que está digitado num mês passa do declarado (contando o que outros recebimentos já pagaram). */
export function overpaidHours(month: AllocationMonth, grid: PaidHoursGrid): Hours {
  const typed = OVERTIME_PAY_KINDS.reduce((sum, kind) => {
    const hours = cellHours(grid[month.month]?.[kind]);
    return Number.isNaN(hours) ? sum : sum + hours;
  }, 0);

  return Math.max(0, kindTotal(month.paid) + typed - month.payable);
}

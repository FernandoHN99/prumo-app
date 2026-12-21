import { addCompetenceMonths, type Competence } from "@/lib/competence";
import { formatHoursInput, OVERTIME_PAY_KINDS, parseHoursInput, type Hours, type OvertimePayKind } from "@/modules/income/domain/overtime";
import {
  allocatePayslipHours,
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
 * O mês que fica com as horas que nenhum mês pedia: o esperado (o anterior ao do recebimento), se foi
 * declarado; senão o declarado mais recente. Sem nenhum mês declarado, não há onde pôr as horas.
 */
export function overflowMonth(candidates: readonly AllocationMonth[], paymentMonth: Competence): Competence | null {
  const expected = addCompetenceMonths(paymentMonth, -1);
  if (candidates.some((month) => month.month === expected)) return expected;
  return candidates.map((month) => month.month).sort().at(-1) ?? null;
}

/**
 * A grade ao abrir o recebimento: com um holerite lido, a sugestão de distribuição das horas que ele
 * pagou (o mês anterior primeiro, depois os mais antigos); sem ele, o que o recebimento já tem
 * registrado. Só entram meses de trabalho declarados.
 *
 * As horas que o holerite pagou além de tudo o que os meses declarados pedem não se perdem: ficam no
 * mês esperado (`overflowMonth`), e a tabela as marca como "além do declarado".
 */
export function buildPaidHoursGrid({
  workMonths,
  paymentMonth,
  pdfHours,
}: {
  workMonths: readonly WorkMonthForPayment[];
  paymentMonth: Competence;
  /** As horas que o holerite pagou por adicional, se há um lido. */
  pdfHours: KindHours | null;
}): PaidHoursGrid {
  const candidates = paymentCandidates(workMonths, paymentMonth);
  let given: Map<string, KindHours>;

  if (pdfHours && kindTotal(pdfHours) > 0) {
    const { allocations, unassigned } = allocatePayslipHours({ paymentMonth, hours: pdfHours, months: candidates });
    given = new Map(allocations.map((allocation) => [allocation.month, { ...allocation.hours }]));
    const target = overflowMonth(candidates, paymentMonth);

    if (target && kindTotal(unassigned) > 0) {
      const hours = given.get(target) ?? emptyKindHours();
      for (const kind of OVERTIME_PAY_KINDS) hours[kind] += unassigned[kind];
      given.set(target, hours);
    }
  } else {
    given = registeredPayments(workMonths, paymentMonth);
  }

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

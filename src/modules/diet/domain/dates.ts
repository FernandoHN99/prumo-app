// Datas sem hora da Dieta (spec 137): dias do calendário em "AAAA-MM-DD". O banco guarda `date`, e o dia "de
// hoje" é o de São Paulo (`businessToday`). Contas em dias usam meia-noite UTC dos dois lados, sem fuso.

export type DateOnly = string;

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateOnly(value: string): value is DateOnly {
  const match = PATTERN.exec(value);

  if (!match) {
    return false;
  }

  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year >= 2000 && year <= 2100;
}

/** O `Date` que o Prisma grava numa coluna `date`: meia-noite UTC do dia. */
export function dateOnlyToDate(value: DateOnly): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** O dia de uma coluna `date` lida do banco. */
export function dateToDateOnly(date: Date): DateOnly {
  return date.toISOString().slice(0, 10);
}

export function addDays(value: DateOnly, amount: number): DateOnly {
  const date = dateOnlyToDate(value);
  date.setUTCDate(date.getUTCDate() + amount);
  return dateToDateOnly(date);
}

export function daysBetween(from: DateOnly, to: DateOnly): number {
  return Math.round((dateOnlyToDate(to).getTime() - dateOnlyToDate(from).getTime()) / 86_400_000);
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "09/12/26". */
export function formatDateShort(value: DateOnly): string {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(2, 4)}`;
}

/** "9 dez 2026". */
export function formatDateLong(value: DateOnly): string {
  return `${Number(value.slice(8, 10))} ${MONTHS[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;
}

// Datas de calendário guardadas como meia-noite UTC, como as colunas DATE do
// banco. O dia e o mês corrente são os do relógio de São Paulo (spec 117), onde o
// usuário vive, e não os do processo: na Vercel o processo roda em UTC, e o app
// tratava o mês seguinte como corrente a partir das 21h do último dia do mês.

import { BUSINESS_TIME_ZONE } from "@/lib/competence";

// O fuso fica numa fonte só, em `src/lib/competence.ts`, porque as áreas pessoais usam o mesmo relógio (spec 119).
export { BUSINESS_TIME_ZONE };

const businessDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function calendarDay(now: Date) {
  const parts = Object.fromEntries(businessDate.formatToParts(now).map((part) => [part.type, part.value]));
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

// Competência do mês corrente: primeiro dia do mês, no relógio de São Paulo.
export function currentReferenceMonth(now = new Date()) {
  return monthOf(calendarDay(now));
}

export function monthOf(day: Date) {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
}

export function addMonths(month: Date, amount: number) {
  return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + amount, 1));
}

export function lastDayOf(month: Date) {
  return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0));
}

export function toDateKey(day: Date) {
  return day.toISOString().slice(0, 10);
}

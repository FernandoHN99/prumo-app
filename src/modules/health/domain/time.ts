import { BUSINESS_TIME_ZONE, businessToday, type Competence } from "@/lib/competence";

// Dia e hora de uma dose (spec 120). A dose guarda o instante (`takenAt`); o dia dela é o do relógio
// de São Paulo (`BUSINESS_TIME_ZONE`), e não o do processo nem o do navegador: a dose das 00:30 é do dia
// novo mesmo quando o servidor (UTC) ainda está no anterior. Tudo aqui é função pura sobre `Intl`, sem
// depender da localidade do motor, para o servidor e o navegador escreverem o mesmo texto.

const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export type BusinessParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

/** O instante visto no relógio de São Paulo. */
export function businessParts(date: Date): BusinessParts {
  const values = Object.fromEntries(parts.formatToParts(date).map((part) => [part.type, part.value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

/** O dia no relógio de São Paulo, "AAAA-MM-DD". */
export function businessDayOf(date: Date): string {
  return businessToday(date);
}

/** O mês no relógio de São Paulo, "AAAA-MM". */
export function businessMonthOf(date: Date): Competence {
  return businessToday(date).slice(0, 7);
}

/** A hora no relógio de São Paulo, "HH:mm". */
export function businessTimeOf(date: Date): string {
  const { hour, minute } = businessParts(date);
  return `${pad(hour)}:${pad(minute)}`;
}

/** O instante como se digita nos campos de data e hora: "AAAA-MM-DDTHH:mm" no relógio de São Paulo. */
export function toLocalInput(date: Date): string {
  return `${businessDayOf(date)}T${businessTimeOf(date)}`;
}

/** Diferença do relógio de São Paulo para o UTC no instante dado, em milissegundos (-3 h hoje). */
function offsetMs(at: Date): number {
  const local = businessParts(at);
  return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/** O instante de uma data e hora do relógio de São Paulo. Duas passadas acertam também os dias de mudança de horário. */
export function instantFromBusinessLocal(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const first = asUtc - offsetMs(new Date(asUtc));
  return new Date(asUtc - offsetMs(new Date(first)));
}

function isCalendarDay(year: number, month: number, day: number) {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

/** A meia-noite de um dia "AAAA-MM-DD" no relógio de São Paulo. */
export function startOfBusinessDay(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return instantFromBusinessLocal(year, month, date);
}

/** A meia-noite do dia 1 do mês no relógio de São Paulo: o começo de um filtro de mês. */
export function startOfBusinessMonth(competence: Competence): Date {
  return startOfBusinessDay(`${competence}-01`);
}

/** O mês seguinte, "AAAA-MM", para o fim (exclusivo) de um filtro. */
export function nextCompetence(competence: Competence): Competence {
  const [year, month] = competence.split("-").map(Number);
  return month === 12 ? `${year + 1}-01` : `${year}-${pad(month + 1)}`;
}

export function previousCompetence(competence: Competence): Competence {
  const [year, month] = competence.split("-").map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${pad(month - 1)}`;
}

/** O dia anterior a um dia "AAAA-MM-DD". */
export function previousDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10);
}

export function daysInCompetence(competence: Competence): number {
  const [year, month] = competence.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
const WITH_OFFSET = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * O instante de um texto de data e hora, ou nulo se não for uma data real. Aceita a hora do relógio de
 * São Paulo ("2026-11-24T08:40" ou "2026-11-24 08:40", o formato dos campos da tela e o mais fácil para o
 * Claude) e o instante com fuso ("2026-11-24T11:40:00Z", "2026-11-24T08:40:00-03:00").
 */
export function parseTakenAt(text: string): Date | null {
  const value = text.trim();
  const local = LOCAL_INPUT.exec(value);

  if (local) {
    const [year, month, day, hour, minute, second] = local.slice(1).map((piece) => (piece === undefined ? 0 : Number(piece)));

    if (!isCalendarDay(year, month, day) || hour > 23 || minute > 59 || second > 59) {
      return null;
    }

    return instantFromBusinessLocal(year, month, day, hour, minute, second);
  }

  const offset = WITH_OFFSET.exec(value);

  if (offset) {
    // `new Date` empurraria 30/02 para março: a data e a hora têm de existir antes de aplicar o fuso.
    const [year, month, day] = offset[1].split("-").map(Number);
    const [hour, minute] = offset[2].split(":").map(Number);

    if (!isCalendarDay(year, month, day) || hour > 23 || minute > 59) {
      return null;
    }

    const zone = offset[3].toUpperCase() === "Z" ? "Z" : offset[3].replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
    const date = new Date(`${offset[1]}T${offset[2]}${zone}`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  return null;
}

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "Qua, 12 nov" para o cabeçalho de um dia "AAAA-MM-DD". */
export function formatDayHeading(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();

  return `${WEEKDAYS[weekday]}, ${date} ${MONTHS[month - 1]}`;
}

/** "12/11/2026 08:40", a data e a hora de um instante no relógio de São Paulo. */
export function formatDateTime(date: Date): string {
  const [year, month, day] = businessDayOf(date).split("-");
  return `${day}/${month}/${year} ${businessTimeOf(date)}`;
}

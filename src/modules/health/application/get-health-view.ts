import type { Prisma } from "@/generated/prisma/client";
import { businessToday, isCompetence, type Competence } from "@/lib/competence";
import { getHealthContext } from "@/modules/health/application/health-db";
import { decimalToMilli, type DoseUnit, type Milli } from "@/modules/health/domain/dose";
import { businessDayOf, nextCompetence, previousCompetence, startOfBusinessMonth } from "@/modules/health/domain/time";
import { groupDosesByDay, HISTORY_PAGE_SIZE, sortedSelection, summarizePeriod, type DoseRecord, type PeriodSummary } from "@/modules/health/domain/summary";

// Leitura da tela de Remédios (spec 120): os remédios, o escolhido e, do período filtrado, os cards, as
// barras e o histórico. Tudo volta serializável (datas em ISO, doses em milésimos) para a tela. A
// concessão `HEALTH` e o dono são conferidos por `getHealthContext`.

const MAX_HISTORY = 1_000;

export type MedicationItem = {
  id: string;
  name: string;
  defaultDose: Milli;
  unit: DoseUnit;
  archived: boolean;
  doseCount: number;
};

export type HistoryDose = { id: string; takenAt: string; amount: Milli; reason: string | null };
export type HistoryDay = { day: string; count: number; totalMilli: Milli; doses: HistoryDose[] };

export type HealthView = {
  medications: MedicationItem[];
  selected: MedicationItem | null;
  /** Os meses do filtro, do mais antigo ao mais recente. */
  selection: Competence[];
  /** Hoje no relógio de São Paulo, "AAAA-MM-DD". */
  today: string;
  /** Os meses que o seletor oferece: os doze de cada ano, do primeiro com dose até o corrente. */
  months: Competence[];
  summary: PeriodSummary | null;
  /** O mês anterior, para o detalhe dos cards, só quando o filtro é de um mês. */
  previous: { count: number; totalMilli: Milli } | null;
  /** A dose mais recente do remédio inteiro, sem depender do filtro; ISO. */
  lastTakenAt: string | null;
  history: { days: HistoryDay[]; total: number; shown: number };
};

export type HealthViewParams = {
  medicationId?: string | null;
  /** Os meses do filtro; sem eles, o mês de hoje. */
  competences?: readonly string[];
  historyLimit?: number;
  now?: Date;
};

function milliOf(value: Prisma.Decimal): Milli {
  return decimalToMilli(value.toFixed(3));
}

/** Os doze meses de cada ano, do primeiro ano com dose (ou do corrente) até o último ano em uso. */
function pickerMonths(today: string, selection: readonly Competence[], firstTakenAt: Date | null): Competence[] {
  const years = new Set([Number(today.slice(0, 4)), ...selection.map((month) => Number(month.slice(0, 4)))]);

  if (firstTakenAt) {
    years.add(Number(businessDayOf(firstTakenAt).slice(0, 4)));
  }

  const first = Math.min(...years);
  const last = Math.max(...years);

  return Array.from({ length: last - first + 1 }, (_, yearIndex) =>
    Array.from({ length: 12 }, (_, monthIndex) => `${first + yearIndex}-${String(monthIndex + 1).padStart(2, "0")}`),
  ).flat();
}

export async function getHealthView(params: HealthViewParams = {}): Promise<HealthView> {
  const { prisma } = await getHealthContext();
  const now = params.now ?? new Date();
  const today = businessToday(now);
  const selection = sortedSelection((params.competences ?? []).filter(isCompetence));
  const months = selection.length > 0 ? selection : [today.slice(0, 7)];

  const [first, rows] = await Promise.all([
    prisma.medicationDose.findFirst({ orderBy: { takenAt: "asc" }, select: { takenAt: true } }),
    prisma.medication.findMany({
      orderBy: { normalizedName: "asc" },
      select: { id: true, name: true, defaultDose: true, unit: true, archivedAt: true, _count: { select: { doses: true } } },
    }),
  ]);
  const offered = pickerMonths(today, months, first?.takenAt ?? null);
  const medications: MedicationItem[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    defaultDose: milliOf(row.defaultDose),
    unit: row.unit,
    archived: row.archivedAt !== null,
    doseCount: row._count.doses,
  }));
  const selected =
    medications.find((medication) => medication.id === params.medicationId) ?? medications.find((medication) => !medication.archived) ?? null;

  if (!selected) {
    return {
      medications,
      selected: null,
      selection: months,
      today,
      months: offered,
      summary: null,
      previous: null,
      lastTakenAt: null,
      history: { days: [], total: 0, shown: 0 },
    };
  }

  const single = months.length === 1;
  const from = startOfBusinessMonth(single ? previousCompetence(months[0]) : months[0]);
  const to = startOfBusinessMonth(nextCompetence(months[months.length - 1]));
  const [rowsInRange, last] = await Promise.all([
    prisma.medicationDose.findMany({
      where: { medicationId: selected.id, takenAt: { gte: from, lt: to } },
      orderBy: { takenAt: "desc" },
      select: { id: true, takenAt: true, amount: true, reason: true },
    }),
    prisma.medicationDose.findFirst({ where: { medicationId: selected.id }, orderBy: { takenAt: "desc" }, select: { takenAt: true } }),
  ]);
  const doses: DoseRecord[] = rowsInRange.map((row) => ({
    id: row.id,
    takenAt: row.takenAt,
    amountMilli: milliOf(row.amount),
    reason: row.reason,
  }));

  const wanted = new Set(months);
  const inSelection = doses.filter((dose) => wanted.has(businessDayOf(dose.takenAt).slice(0, 7)));
  const limit = Math.min(Math.max(params.historyLimit ?? HISTORY_PAGE_SIZE, 1), MAX_HISTORY);
  const shownDoses = inSelection.slice(0, limit);
  const previousSummary = single ? summarizePeriod(doses, [previousCompetence(months[0])], today) : null;

  return {
    medications,
    selected,
    selection: months,
    today,
    months: offered,
    summary: summarizePeriod(doses, months, today),
    previous: previousSummary ? { count: previousSummary.count, totalMilli: previousSummary.totalMilli } : null,
    lastTakenAt: last?.takenAt.toISOString() ?? null,
    history: {
      total: inSelection.length,
      shown: shownDoses.length,
      days: groupDosesByDay(shownDoses).map((group) => ({
        day: group.day,
        count: group.count,
        totalMilli: group.totalMilli,
        doses: group.doses.map((dose) => ({ id: dose.id, takenAt: dose.takenAt.toISOString(), amount: dose.amountMilli, reason: dose.reason })),
      })),
    },
  };
}

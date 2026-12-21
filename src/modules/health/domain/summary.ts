import { formatCompetence, formatCompetenceMonth, type Competence } from "@/lib/competence";
import type { Milli } from "@/modules/health/domain/dose";
import { businessDayOf, daysInCompetence } from "@/modules/health/domain/time";

// Resumo do período de um remédio (spec 120): os números dos cards, as barras do gráfico e o histórico por
// dia. Funções puras sobre as doses já lidas; o dia e o mês de cada dose são os do relógio de São Paulo.

/** Quantas doses o histórico mostra por vez; "Ver mais" soma outra página. */
export const HISTORY_PAGE_SIZE = 50;

export type DoseRecord = { id: string; takenAt: Date; amountMilli: Milli; reason: string | null };

export type Bucket = {
  /** "AAAA-MM-DD" num mês só; "AAAA-MM" em vários meses. */
  key: string;
  /** "12" (dia) ou "Nov" / "Nov/26" (mês). */
  label: string;
  count: number;
  totalMilli: Milli;
  /** Ainda não chegou: o gráfico não desenha barra, e o dia não conta nos "dias do período". */
  future: boolean;
};

export type PeriodSummary = {
  count: number;
  totalMilli: Milli;
  daysWithDose: number;
  /** Dias do período até hoje: o mês corrente conta só até o dia de hoje, e meses futuros não contam. */
  daysInPeriod: number;
  /** Um mês: uma barra por dia. Vários meses ou o ano todo: uma barra por mês. */
  granularity: "day" | "month";
  buckets: Bucket[];
};

/** Os meses de uma seleção, sem repetir e do mais antigo ao mais recente. */
export function sortedSelection(selection: readonly Competence[]): Competence[] {
  return [...new Set(selection)].sort();
}

function dayNumber(day: string) {
  return Number(day.slice(8, 10));
}

/**
 * Resume as doses dos meses selecionados. Doses fora da seleção são ignoradas. `today` é o dia de
 * hoje no relógio de São Paulo ("AAAA-MM-DD"), que separa o que já passou do que ainda vem.
 */
export function summarizePeriod(doses: readonly DoseRecord[], selection: readonly Competence[], today: string): PeriodSummary {
  const months = sortedSelection(selection);
  const wanted = new Set(months);
  const perDay = new Map<string, { count: number; totalMilli: Milli }>();
  const perMonth = new Map<Competence, { count: number; totalMilli: Milli }>();
  let count = 0;
  let totalMilli = 0;

  for (const dose of doses) {
    const day = businessDayOf(dose.takenAt);
    const month = day.slice(0, 7);

    if (!wanted.has(month)) {
      continue;
    }

    count += 1;
    totalMilli += dose.amountMilli;

    for (const [map, key] of [
      [perDay, day],
      [perMonth, month],
    ] as const) {
      const bucket = map.get(key) ?? { count: 0, totalMilli: 0 };
      bucket.count += 1;
      bucket.totalMilli += dose.amountMilli;
      map.set(key, bucket);
    }
  }

  const todayMonth = today.slice(0, 7);
  let daysInPeriod = 0;

  for (const month of months) {
    if (month < todayMonth) {
      daysInPeriod += daysInCompetence(month);
    } else if (month === todayMonth) {
      daysInPeriod += dayNumber(today);
    }
  }

  const granularity = months.length === 1 ? "day" : "month";
  const buckets: Bucket[] = [];

  if (granularity === "day") {
    const [month] = months;
    const total = daysInCompetence(month);

    for (let day = 1; day <= total; day += 1) {
      const key = `${month}-${String(day).padStart(2, "0")}`;
      const found = perDay.get(key);
      buckets.push({ key, label: String(day), count: found?.count ?? 0, totalMilli: found?.totalMilli ?? 0, future: key > today });
    }
  } else {
    const oneYear = months.every((month) => month.slice(0, 4) === months[0].slice(0, 4));

    for (const month of months) {
      const found = perMonth.get(month);
      buckets.push({
        key: month,
        label: oneYear ? formatCompetenceMonth(month) : formatCompetence(month),
        count: found?.count ?? 0,
        totalMilli: found?.totalMilli ?? 0,
        future: month > todayMonth,
      });
    }
  }

  return { count, totalMilli, daysWithDose: perDay.size, daysInPeriod, granularity, buckets };
}

export type DayGroup = { day: string; count: number; totalMilli: Milli; doses: DoseRecord[] };

/** O histórico agrupado por dia: do dia mais recente ao mais antigo, e em cada dia da dose mais recente à mais antiga. */
export function groupDosesByDay(doses: readonly DoseRecord[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();

  for (const dose of [...doses].sort((left, right) => right.takenAt.getTime() - left.takenAt.getTime())) {
    const day = businessDayOf(dose.takenAt);
    const group = groups.get(day) ?? { day, count: 0, totalMilli: 0, doses: [] };

    group.count += 1;
    group.totalMilli += dose.amountMilli;
    group.doses.push(dose);
    groups.set(day, group);
  }

  return [...groups.values()];
}

/** A diferença entre dois totais para o detalhe de um card: "+3", "-2" ou "igual". */
export function describeDifference(current: number, previous: number): string {
  const difference = current - previous;
  return difference === 0 ? "igual" : difference > 0 ? `+${difference}` : String(difference);
}

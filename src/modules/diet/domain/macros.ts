// Calorias e macros das dietas (spec 137). Cada item guarda os próprios números, calculados pelo cadastro de alimentos
// (spec 139) ou informados pelo profissional ou à mão, e aqui eles são somados por tipo de dia e
// resumidos na média diária da dieta, ponderada pelos dias de cada tipo no ciclo.

export type Macros = { kcal: number; proteinG: number; carbsG: number; fatG: number };

export const ZERO_MACROS: Macros = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };

/** Um item com os macros que tiver: algum nulo conta como item sem referência. */
export type MacroItem = {
  dayTypeId: string | null;
  /** Item de refeição opcional: fica fora dos totais. */
  optional: boolean;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export type DayTypeRef = { id: string; label: string; daysPerCycle: number | null; position: number };

export type DayTypeTotal = {
  /** Nulo no tipo único "Todos os dias", de uma dieta sem tipos de dia. */
  dayTypeId: string | null;
  label: string;
  daysPerCycle: number | null;
  macros: Macros;
  items: number;
  /** Itens sem algum dos quatro números: o total é parcial. */
  missing: number;
};

export function addMacros(a: Macros, b: Macros): Macros {
  return { kcal: a.kcal + b.kcal, proteinG: a.proteinG + b.proteinG, carbsG: a.carbsG + b.carbsG, fatG: a.fatG + b.fatG };
}

function itemMacros(item: MacroItem): Macros | null {
  if (item.kcal === null || item.proteinG === null || item.carbsG === null || item.fatG === null) {
    return null;
  }

  return { kcal: item.kcal, proteinG: item.proteinG, carbsG: item.carbsG, fatG: item.fatG };
}

/** Soma os itens de cada tipo de dia: os do próprio tipo e os de "todos os dias", sem as refeições opcionais. */
export function dayTypeTotals(dayTypes: readonly DayTypeRef[], items: readonly MacroItem[]): DayTypeTotal[] {
  const groups: { dayTypeId: string | null; label: string; daysPerCycle: number | null }[] =
    dayTypes.length > 0
      ? [...dayTypes].sort((a, b) => a.position - b.position).map((type) => ({ dayTypeId: type.id, label: type.label, daysPerCycle: type.daysPerCycle }))
      : [{ dayTypeId: null, label: "Todos os dias", daysPerCycle: null }];

  return groups.map((group) => {
    let macros = ZERO_MACROS;
    let count = 0;
    let missing = 0;

    for (const item of items) {
      if (item.optional || (item.dayTypeId !== null && item.dayTypeId !== group.dayTypeId)) {
        continue;
      }

      count += 1;
      const values = itemMacros(item);

      if (values) {
        macros = addMacros(macros, values);
      } else {
        missing += 1;
      }
    }

    return { ...group, macros, items: count, missing };
  });
}

export type DailyAverage = {
  macros: Macros;
  /** Pesada pelos dias de cada tipo no ciclo; sem esse dado em algum tipo, média simples. */
  weighted: boolean;
  /** Todos os itens têm os quatro números. */
  complete: boolean;
  /** Nenhum item tem números: não há o que mostrar. */
  empty: boolean;
};

export function dailyAverage(totals: readonly DayTypeTotal[]): DailyAverage {
  const withItems = totals.filter((total) => total.items > 0);

  if (withItems.length === 0) {
    return { macros: ZERO_MACROS, weighted: false, complete: false, empty: true };
  }

  const weighted = withItems.length > 1 && withItems.every((total) => total.daysPerCycle !== null && total.daysPerCycle > 0);
  const weightOf = (total: DayTypeTotal) => (weighted ? total.daysPerCycle! : 1);
  const totalWeight = withItems.reduce((sum, total) => sum + weightOf(total), 0);
  const macros = withItems.reduce<Macros>(
    (sum, total) => ({
      kcal: sum.kcal + (total.macros.kcal * weightOf(total)) / totalWeight,
      proteinG: sum.proteinG + (total.macros.proteinG * weightOf(total)) / totalWeight,
      carbsG: sum.carbsG + (total.macros.carbsG * weightOf(total)) / totalWeight,
      fatG: sum.fatG + (total.macros.fatG * weightOf(total)) / totalWeight,
    }),
    ZERO_MACROS,
  );
  const missing = withItems.reduce((sum, total) => sum + total.missing, 0);
  const counted = withItems.reduce((sum, total) => sum + total.items, 0);

  return { macros, weighted, complete: missing === 0, empty: missing === counted };
}

/** A parte de cada macro nas calorias (4 kcal/g para proteína e carboidrato, 9 kcal/g para gordura), em %. */
export function macroShares(macros: Macros): { protein: number; carbs: number; fat: number } | null {
  const total = macros.proteinG * 4 + macros.carbsG * 4 + macros.fatG * 9;

  if (total <= 0) {
    return null;
  }

  return { protein: (macros.proteinG * 4 * 100) / total, carbs: (macros.carbsG * 4 * 100) / total, fat: (macros.fatG * 9 * 100) / total };
}

/** Por quilo de peso corporal, quando há peso. */
export function perKilo(grams: number, weightKg: number | null): number | null {
  return weightKg && weightKg > 0 ? grams / weightKg : null;
}

export function diffMacros(a: Macros, b: Macros): Macros {
  return { kcal: b.kcal - a.kcal, proteinG: b.proteinG - a.proteinG, carbsG: b.carbsG - a.carbsG, fatG: b.fatG - a.fatG };
}

const dayTypeKey = (total: { label: string }) => total.label.trim().toLocaleLowerCase("pt-BR");

export type DietChange<T> = {
  /** Média por dia: a nova menos a anterior. Nulo quando uma das duas não tem números. */
  average: Macros | null;
  /** O mesmo tipo de dia na dieta anterior (pelo nome), por tipo da nova; ausente quando não havia. */
  before: Map<string | null, T>;
  /** Alguma das duas tem item sem número: a diferença é parcial. */
  partial: boolean;
};

/** O que mudou de uma dieta para a seguinte: a média por dia e cada tipo de dia que as duas têm. */
export function dietChange<T extends DayTypeTotal>(before: { average: DailyAverage; totals: readonly T[] }, after: { average: DailyAverage; totals: readonly T[] }): DietChange<T> {
  const key = dayTypeKey;
  const counted = (total: DayTypeTotal) => total.items > 0 && total.missing < total.items;
  const known = new Map(before.totals.filter(counted).map((total) => [key(total), total]));
  const matched = new Map<string | null, T>();

  for (const total of after.totals.filter(counted)) {
    const match = known.get(key(total));
    if (match) matched.set(total.dayTypeId, match);
  }

  return {
    average: before.average.empty || after.average.empty ? null : diffMacros(before.average.macros, after.average.macros),
    before: matched,
    partial: !before.average.complete || !after.average.complete,
  };
}

/**
 * Os tipos de dia de duas dietas em pares, para ficarem na mesma linha: os de mesmo nome juntos (baixo com baixo) e, entre
 * eles, os outros na ordem em que aparecem (médio com alto). O que sobra de um lado fica sem par.
 */
export function pairDayTypes<T extends { label: string }>(a: readonly T[], b: readonly T[]): [T | null, T | null][] {
  const pairs: [T | null, T | null][] = [];
  let i = 0;
  let j = 0;
  const fill = (endA: number, endB: number) => {
    while (i < endA || j < endB) pairs.push([i < endA ? a[i++] : null, j < endB ? b[j++] : null]);
  };

  for (let index = 0; index < a.length; index += 1) {
    const match = b.findIndex((other, position) => position >= j && dayTypeKey(other) === dayTypeKey(a[index]));
    if (match < 0) continue;
    fill(index, match);
    pairs.push([a[i++], b[j++]]);
  }

  fill(a.length, b.length);
  return pairs;
}

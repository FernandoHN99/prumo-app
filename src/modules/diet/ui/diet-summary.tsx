import { cn } from "@/lib/utils";
import type { DietPlanSummary } from "@/modules/diet/application/get-diet-view";
import { dietChange, macroShares, type DayTypeTotal, type Macros } from "@/modules/diet/domain/macros";
import { formatDiff, formatKcal, formatNumber, MACRO_COLORS } from "@/modules/diet/ui/diet-format";

// O resumo visual de uma dieta (spec 137): por tipo de dia, a caloria, a barra com a parte de cada macro e as gramas. No
// check-in, com o que mudou da dieta anterior; na Comparação, em linhas enxutas. As refeições ficam nos detalhes e no PDF.

const PARTS = [
  ["protein", "proteinG", "Proteína"],
  ["carbs", "carbsG", "Carbo"],
  ["fat", "fatG", "Gordura"],
] as const;

/** A barra com a parte de cada macro e, embaixo, as gramas. Em `dense`, no celular, uma linha por macro: cabe em qualquer largura. */
export function MacroSplit({ macros, grams = true, dense = false }: { macros: Macros; grams?: boolean; dense?: boolean }) {
  const shares = macroShares(macros);
  if (!shares) return null;

  return (
    <div>
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {PARTS.map(([share]) => (
          <span key={share} style={{ width: `${shares[share]}%`, backgroundColor: MACRO_COLORS[share] }} />
        ))}
      </div>
      {grams ? (
        <dl className={cn("flex flex-wrap gap-x-3 gap-y-1", dense ? "mt-1.5 text-[length:var(--fs-10)] max-sm:flex-col max-sm:gap-y-0.5" : "mt-2 text-[length:var(--fs-11)]")}>
          {PARTS.map(([share, key, label]) => (
            <div key={key} className={cn("flex items-center gap-1 whitespace-nowrap", dense && "max-sm:justify-between")}>
              <dt className="flex items-center gap-1 text-muted-foreground">
                <span className="size-2 rounded-[2px]" style={{ backgroundColor: MACRO_COLORS[share] }} />
                {label}
              </dt>
              <dd className="font-mono">{formatNumber(macros[key])} g</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

const CHANGES = [
  ["kcal", "Calorias", " kcal", null],
  ["proteinG", "Proteína", " g", MACRO_COLORS.protein],
  ["carbsG", "Carbo", " g", MACRO_COLORS.carbs],
  ["fatG", "Gordura", " g", MACRO_COLORS.fat],
] as const;

/** O que mudou: a diferença em destaque, as calorias primeiro, e embaixo de quanto para quanto. */
function ChangeGrid({ before, after }: { before: Macros; after: Macros }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-3 @sm:grid-cols-[1.35fr_1fr_1fr_1fr]" data-testid="diet-change">
      {CHANGES.map(([key, label, unit, color]) => (
        <div key={key} className="min-w-0">
          <dt className="flex items-center gap-1 text-[length:var(--fs-11)] text-muted-foreground">
            {color ? <span className="size-2 rounded-[2px]" style={{ backgroundColor: color }} /> : null}
            {label}
          </dt>
          <dd className={cn("mt-0.5 font-mono font-semibold tracking-[-0.04em] whitespace-nowrap", key === "kcal" ? "text-lg" : "text-base leading-7")}>{formatDiff(before[key], after[key], unit)}</dd>
          <dd className="font-mono text-[length:var(--fs-10)] whitespace-nowrap text-muted-foreground">
            {formatNumber(before[key])} → {formatNumber(after[key])}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const shownTotals = (plan: DietPlanSummary) => plan.totals.filter((total) => total.items > 0 && total.missing < total.items);
const daysText = (days: number) => `${days} ${days === 1 ? "dia" : "dias"}`;
const typeName = (total: DayTypeTotal) => (total.dayTypeId ? total.label : "Todos os dias");

/**
 * Um quadro por tipo de dia. Com a dieta anterior (`previous`), cada quadro traz o que mudou no mesmo tipo de dia; se
 * nenhum tipo é comum às duas (treino e sem treino contra médio e baixo), a comparação é uma só, da média por dia.
 */
export function DayTypeTiles({ plan, previous = null }: { plan: DietPlanSummary; previous?: DietPlanSummary | null }) {
  const totals = shownTotals(plan);

  if (totals.length === 0) {
    return <p className="text-xs text-muted-foreground">Calorias ainda não calculadas.</p>;
  }

  const change = previous ? dietChange(previous, plan) : null;
  const onlyAverage = change !== null && change.average !== null && change.before.size === 0;

  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(17rem,1fr))]" data-testid="diet-daytypes">
        {totals.map((total) => {
          const before = change?.before.get(total.dayTypeId);
          const daysChanged = before?.daysPerCycle && total.daysPerCycle && before.daysPerCycle !== total.daysPerCycle;
          return (
            <li key={total.dayTypeId ?? "all"} className="@container rounded-2xl border border-border/60 bg-background/40 p-4">
              <p className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-semibold">{typeName(total)}</span>
                {total.daysPerCycle ? (
                  <span className="text-muted-foreground">
                    {daysText(total.daysPerCycle)} no ciclo{daysChanged ? ` (antes ${before.daysPerCycle})` : ""}
                  </span>
                ) : null}
              </p>
              <p className="mt-2 mb-3 font-mono text-xl tracking-[-0.04em] whitespace-nowrap">{formatKcal(total.macros.kcal)}</p>
              <MacroSplit macros={total.macros} grams={!before} />
              {before && previous ? (
                <div className="mt-4 border-t border-border/60 pt-3">
                  <p className="mb-2 text-[length:var(--fs-11)] text-muted-foreground">Diferença para a {previous.label}</p>
                  <ChangeGrid before={before.macros} after={total.macros} />
                </div>
              ) : change && !onlyAverage && change.average ? (
                <p className="mt-3 text-[length:var(--fs-11)] text-muted-foreground">A {previous!.label} não tinha este tipo de dia.</p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {onlyAverage ? (
        <div className="@container mt-3 rounded-2xl border border-border/60 bg-background/40 p-4">
          <p className="mb-2 text-[length:var(--fs-11)] text-muted-foreground">Diferença para a {previous!.label}, na média por dia (os tipos de dia são outros)</p>
          <ChangeGrid before={previous!.average.macros} after={plan.average.macros} />
        </div>
      ) : null}
      {change?.average && change.partial ? <p className="mt-2 text-[length:var(--fs-10)] text-muted-foreground">Há itens sem calorias: as diferenças são parciais.</p> : null}
    </>
  );
}

/**
 * Um tipo de dia em versão enxuta, para duas dietas lado a lado. São duas linhas da grade de quem chama (`subgrid`): o nome
 * com a caloria, e a barra; se o nome quebra de um lado, a barra do outro acompanha.
 */
export function DayTypeLine({ total }: { total: DayTypeTotal }) {
  return (
    <>
      <p className="flex justify-between gap-x-2 pb-1.5 text-xs max-sm:flex-col">
        <span className="min-w-0">
          {typeName(total)}
          {total.daysPerCycle ? <span className="text-muted-foreground"> · {daysText(total.daysPerCycle)}</span> : null}
        </span>
        <span className="font-mono whitespace-nowrap">{formatKcal(total.macros.kcal)}</span>
      </p>
      <MacroSplit macros={total.macros} dense />
    </>
  );
}

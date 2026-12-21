"use client";

import { FireIcon, HeartbeatIcon, TargetIcon } from "@phosphor-icons/react/dist/ssr";
import { tv } from "tailwind-variants";

import { Badge } from "@/components/product/badge";
import { KpiCard } from "@/components/product/kpi-card";
import { field } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import {
  completeWith,
  completionTarget,
  distributionStatus,
  macroLimits,
  weeklyWeightChangeKg,
  type FilledMacros,
} from "@/modules/diet-calculator/domain/macros";
import { KCAL_PER_GRAM } from "@/modules/diet-calculator/domain/parameters";
import { pt, UnitInput } from "@/modules/diet-calculator/ui/fields";
import { parseInteger, planMacros, type PlanForm } from "@/modules/diet-calculator/ui/form-model";

// As metas da calculadora de dieta (spec 135): TMB e gasto diário (do último cálculo), a meta editável, os três
// macros e o indicador "X de Y kcal". A conta da distribuição roda a cada digitação.

const MACRO_ROWS: readonly { key: keyof FilledMacros; label: string }[] = [
  { key: "protein", label: "Proteína" },
  { key: "fat", label: "Gordura" },
  { key: "carbs", label: "Carboidrato" },
];

const indicator = tv({
  slots: {
    root: "rounded-2xl border p-4 sm:p-5",
    bar: "h-full rounded-full transition-[width] duration-300 ease-out",
  },
  variants: {
    state: {
      reached: { root: "border-primary/25 bg-primary/[0.04]", bar: "bg-primary" },
      missing: { root: "border-border bg-card/40", bar: "bg-primary/60" },
      over: { root: "border-chart-spent/35 bg-chart-spent/[0.04]", bar: "bg-chart-spent" },
    },
  },
});

export function PlanPanel({
  plan,
  weightKg,
  onGoalChange,
  onMacroChange,
  onComplete,
}: {
  plan: PlanForm;
  /** Peso do perfil, para o g/kg; nulo enquanto o perfil está incompleto. */
  weightKg: number | null;
  onGoalChange: (text: string) => void;
  onMacroChange: (key: keyof FilledMacros, text: string, limit: number | null) => void;
  onComplete: (key: keyof FilledMacros) => void;
}) {
  const goalKcal = parseInteger(plan.goalKcal);
  const macros = planMacros(plan);
  const limits = goalKcal !== null ? macroLimits(goalKcal, macros) : null;
  const status = goalKcal !== null && goalKcal > 0 ? distributionStatus(goalKcal, macros) : null;
  const gap = plan.tdee !== null && goalKcal !== null ? goalKcal - plan.tdee : null;
  const belowBmr = plan.bmr !== null && goalKcal !== null && goalKcal > 0 && goalKcal < plan.bmr;
  // "Completar" segue o campo vazio (o que a pessoa ainda está distribuindo); com os três preenchidos, o carboidrato.
  const target = status?.state === "missing" ? completionTarget(macros) : null;
  const targetGrams = target && goalKcal !== null ? (completeWith(goalKcal, macros, target)[target] ?? 0) : 0;
  const added = target ? targetGrams - (macros[target] ?? 0) : 0;
  const targetLabel = MACRO_ROWS.find((row) => row.key === target)?.label.toLowerCase();

  return (
    <div className="@container space-y-5">
      <h2 className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Metas do dia</h2>

      <div className="grid grid-cols-2 gap-3">
        <KpiCard
          dense
          label="TMB"
          icon={<HeartbeatIcon aria-hidden="true" size={16} weight="duotone" />}
          value={plan.bmr !== null ? `${pt(plan.bmr)} kcal` : "—"}
          detail="Metabolismo em repouso"
          testId="diet-bmr"
          valueClassName="whitespace-nowrap max-[359px]:text-base"
        />
        <KpiCard
          dense
          label="Gasto diário"
          icon={<FireIcon aria-hidden="true" size={16} weight="duotone" />}
          value={plan.tdee !== null ? `${pt(plan.tdee)} kcal` : "—"}
          detail="Com o nível de atividade"
          testId="diet-tdee"
          valueClassName="whitespace-nowrap max-[359px]:text-base"
        />
      </div>

      <KpiCard
        emphasis
        label="Meta diária"
        icon={<TargetIcon aria-hidden="true" size={16} weight="duotone" />}
        value={
          <span className="relative block max-w-56">
            <input
              aria-label="Meta diária em kcal"
              data-testid="diet-goal-kcal"
              data-featured
              value={plan.goalKcal}
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              onChange={(event) => onGoalChange(event.target.value)}
              className={cn(field({ size: "featured" }), "pr-14 font-mono tabular-nums")}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted-foreground">
              kcal
            </span>
          </span>
        }
        detail={
          gap !== null && plan.tdee ? (
            <span data-testid="diet-goal-context" className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                {gap === 0
                  ? "Igual ao gasto diário"
                  : `${gap > 0 ? "+" : "−"}${pt(Math.abs((gap / plan.tdee) * 100))}% · ${gap > 0 ? "+" : "−"}${pt(Math.abs(gap))} kcal por dia`}
              </span>
              {gap !== 0 ? (
                <span className="text-chart-up">≈ {formatWeekly(weeklyWeightChangeKg(goalKcal!, plan.tdee))} por semana</span>
              ) : null}
              {belowBmr ? (
                <Badge tone="warning" data-testid="diet-below-bmr">
                  Abaixo da TMB
                </Badge>
              ) : null}
            </span>
          ) : (
            "Calcule pelo perfil ou digite a sua"
          )
        }
      />

      <div className="space-y-2">
        {MACRO_ROWS.map(({ key, label }) => {
          const grams = macros[key];
          const kcal = (grams ?? 0) * KCAL_PER_GRAM[key];
          const limit = limits?.[key] ?? null;

          return (
            <div
              key={key}
              data-testid={`diet-row-${key}`}
              className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-x-3 gap-y-2 rounded-xl border border-border/60 bg-card/40 px-3 py-2.5 @lg:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,12rem)]"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{label}</p>
                <p id={`diet-limit-${key}`} data-testid={`diet-limit-${key}`} className="text-[length:var(--fs-11)] text-muted-foreground">
                  {limit !== null ? `até ${pt(limit)} g` : `${KCAL_PER_GRAM[key]} kcal por g`}
                </p>
              </div>
              <UnitInput
                label={`${label} em gramas`}
                unit="g"
                value={plan[key]}
                onChange={(text) => onMacroChange(key, text, limit)}
                testId={`diet-${key}`}
                describedBy={`diet-limit-${key}`}
              />
              <dl className="col-span-2 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums @lg:col-span-1">
                <Stat label="g/kg" value={grams !== null && weightKg ? pt(grams / weightKg, 1) : "—"} testId={`diet-perkg-${key}`} />
                <Stat label="kcal" value={grams !== null ? pt(kcal) : "—"} />
                <Stat label="da meta" value={grams !== null && goalKcal ? `${pt((kcal / goalKcal) * 100)}%` : "—"} />
              </dl>
            </div>
          );
        })}
      </div>

      {status && goalKcal ? (
        <div data-testid="diet-status" data-state={status.state} className={indicator({ state: status.state }).root()}>
          <div role="status" aria-live="polite" aria-atomic="true" className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="font-mono text-lg font-medium tracking-[-0.03em] tabular-nums">
              {pt(status.total)} <span className="text-sm text-muted-foreground">de {pt(goalKcal)} kcal</span>
            </p>
            {status.state === "reached" ? (
              <Badge tone="primary">Meta atingida</Badge>
            ) : status.state === "missing" ? (
              <span className="text-sm text-muted-foreground">faltam {pt(status.difference)} kcal</span>
            ) : (
              <Badge tone="spent">Passou {pt(-status.difference)} kcal</Badge>
            )}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-border/60" aria-hidden="true">
            <div
              className={indicator({ state: status.state }).bar()}
              style={{ width: `${Math.min(100, (status.total / goalKcal) * 100)}%` }}
            />
          </div>
          {target && added > 0 ? (
            <button
              type="button"
              onClick={() => onComplete(target)}
              data-testid="diet-complete"
              data-target={target}
              className="mt-3 text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {macros[target] === null
                ? `Completar com ${targetLabel} (${pt(targetGrams)} g)`
                : `Completar com ${targetLabel} (+${pt(added)} g)`}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="min-w-0 text-right">
      <dt className="font-sans text-[length:var(--fs-10)] tracking-[0.06em] text-muted-foreground uppercase">{label}</dt>
      <dd data-testid={testId} className="truncate">
        {value}
      </dd>
    </div>
  );
}

function formatWeekly(kg: number) {
  const sign = kg > 0 ? "+" : kg < 0 ? "−" : "";
  return `${sign}${pt(Math.abs(kg), 2)} kg`;
}

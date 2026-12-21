"use client";

import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Badge } from "@/components/product/badge";
import { filterBadge } from "@/components/product/page-controls";
import { field } from "@/components/ui/field";
import type { DietPeriod } from "@/modules/diet/application/get-diet-view";
import { formatDateShort } from "@/modules/diet/domain/dates";
import { dietsOfPeriod } from "@/modules/diet/domain/periods";
import { formatKcal, formatKg, formatOneDecimal, formatSignedGrams, formatSignedKg, PHASE_KIND_LABELS } from "@/modules/diet/ui/diet-format";

// Check-ins (spec 137), no padrão de Posições: uma linha por check-in (o período até o próximo), do mais recente ao mais
// antigo, com a fase, as dietas, as calorias médias, o peso do começo ao fim, o ritmo e as notas do relato que fecha o
// período. Filtros por fase, ano e faixa de calorias. No celular, cada um vira um cartão.

type Phase = keyof typeof PHASE_KIND_LABELS;

const adherence = (period: DietPeriod) => {
  const diet = period.next?.adherenceDiet;
  const training = period.next?.adherenceTraining;
  if (diet == null) return null;
  return training == null ? formatOneDecimal(diet) : `${formatOneDecimal(diet)} / ${formatOneDecimal(training)}`;
};

const plansText = (period: DietPeriod) =>
  dietsOfPeriod(period.plans)
    .current.map((entry) => entry.summary.label)
    .join(", ") || "—";

export function CheckInsList({ periods }: { periods: DietPeriod[] }) {
  const router = useRouter();
  const [phases, setPhases] = useState<Phase[]>([]);
  const [years, setYears] = useState<string[]>([]);
  const [minKcal, setMinKcal] = useState("");
  const [maxKcal, setMaxKcal] = useState("");

  const ordered = useMemo(() => [...periods].reverse(), [periods]);
  const phaseOptions = [...new Set(periods.map((period) => period.phase?.kind).filter((kind): kind is Phase => Boolean(kind)))];
  const yearOptions = [...new Set(periods.map((period) => period.startDate.slice(0, 4)))].reverse();
  const min = minKcal.trim() === "" ? null : Number(minKcal.replace(",", "."));
  const max = maxKcal.trim() === "" ? null : Number(maxKcal.replace(",", "."));

  const visible = ordered.filter((period) => {
    if (phases.length > 0 && (!period.phase || !phases.includes(period.phase.kind))) return false;
    if (years.length > 0 && !years.includes(period.startDate.slice(0, 4))) return false;
    if (min !== null || max !== null) {
      if (period.average.empty) return false;
      if (min !== null && period.average.macros.kcal < min) return false;
      if (max !== null && period.average.macros.kcal > max) return false;
    }
    return true;
  });

  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const filtered = phases.length > 0 || years.length > 0 || min !== null || max !== null;

  return (
    <section aria-label="Check-ins" className="premium-panel mt-6 overflow-hidden rounded-[24px]">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3 sm:px-7">
        <div className="flex items-baseline gap-3">
          <h2 className="text-sm font-semibold tracking-[-0.025em]">Check-ins</h2>
          <span className="text-[length:var(--fs-11)] text-muted-foreground" data-testid="diet-checkins-count">
            {visible.length} de {periods.length}
          </span>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-5 pb-4 sm:px-7" role="group" aria-label="Filtros">
        {phaseOptions.map((kind) => (
          <button key={kind} type="button" aria-pressed={phases.includes(kind)} onClick={() => setPhases((current) => toggle(current, kind))} className={filterBadge({ active: phases.includes(kind) })}>
            {PHASE_KIND_LABELS[kind]}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        {yearOptions.map((year) => (
          <button key={year} type="button" aria-pressed={years.includes(year)} onClick={() => setYears((current) => toggle(current, year))} className={filterBadge({ active: years.includes(year), class: "font-mono" })}>
            {year}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <label className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
          kcal de
          <input value={minKcal} onChange={(event) => setMinKcal(event.target.value)} inputMode="numeric" aria-label="Calorias mínimas por dia" className={field({ size: "compact", class: "w-20 font-mono" })} />
          a
          <input value={maxKcal} onChange={(event) => setMaxKcal(event.target.value)} inputMode="numeric" aria-label="Calorias máximas por dia" className={field({ size: "compact", class: "w-20 font-mono" })} />
        </label>
        {filtered ? (
          <button
            type="button"
            onClick={() => {
              setPhases([]);
              setYears([]);
              setMinKcal("");
              setMaxKcal("");
            }}
            className="text-[length:var(--fs-11)] text-primary hover:underline"
          >
            Limpar
          </button>
        ) : null}
      </div>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full text-xs" data-testid="diet-checkins-table">
          <thead>
            <tr className="border-y border-border/60 text-left text-[length:var(--fs-9)] tracking-[0.12em] text-muted-foreground uppercase">
              <th className="px-2 py-2.5 pl-7">Check-in</th>
              <th className="px-2 py-2.5">Até</th>
              <th className="px-2 py-2.5">Fase</th>
              <th className="hidden px-2 py-2.5 xl:table-cell">Dietas</th>
              <th className="px-2 py-2.5 text-right">Kcal/dia</th>
              <th className="hidden px-2 py-2.5 text-right xl:table-cell">Peso</th>
              <th className="px-2 py-2.5 text-right">Variação</th>
              <th className="px-2 py-2.5 text-right">Ritmo</th>
              <th className="px-2 py-2.5 pr-7 text-right">Adesão</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {visible.map((period) => (
              <tr
                key={period.id}
                onClick={() => router.push(`/dieta/check-ins/${period.id}`)}
                className="cursor-pointer transition-colors hover:bg-white/[0.03]"
                data-testid="diet-checkin-row"
              >
                <td className="px-2 py-3 pl-7 whitespace-nowrap">
                  <Link href={`/dieta/check-ins/${period.id}`} className="inline-flex items-baseline gap-3 hover:text-primary" onClick={(event) => event.stopPropagation()}>
                    <span className="w-8 font-mono text-sm font-semibold">#{period.number}</span>
                    <span className="text-muted-foreground">{formatDateShort(period.startDate)}</span>
                  </Link>
                </td>
                <td className="px-2 py-3 font-mono whitespace-nowrap text-muted-foreground">
                  {period.current ? <Badge tone="primary">em andamento</Badge> : `${formatDateShort(period.lastDate)} · ${period.days}d`}
                </td>
                <td className="px-2 py-3 whitespace-nowrap text-muted-foreground">{period.phase ? PHASE_KIND_LABELS[period.phase.kind] : "—"}</td>
                <td className="hidden px-2 py-3 whitespace-nowrap text-muted-foreground xl:table-cell">{plansText(period)}</td>
                <td className="px-2 py-3 text-right font-mono whitespace-nowrap">
                  {period.average.empty ? <span className="text-muted-foreground">—</span> : formatKcal(period.average.macros.kcal)}
                </td>
                <td className="hidden px-2 py-3 text-right font-mono whitespace-nowrap xl:table-cell">
                  {period.checkIn.weightKg ? formatKg(period.checkIn.weightKg) : "—"}
                  {period.next?.weightKg ? <span className="text-muted-foreground"> → {formatKg(period.next.weightKg)}</span> : null}
                </td>
                <td className="px-2 py-3 text-right font-mono whitespace-nowrap">{period.weight ? `${period.weight.approx ? "≈ " : ""}${formatSignedKg(period.weight.deltaKg)}` : "—"}</td>
                <td className="px-2 py-3 text-right font-mono whitespace-nowrap">{period.weight?.gramsPerDay != null ? formatSignedGrams(period.weight.gramsPerDay) : "—"}</td>
                <td className="px-2 py-3 pr-7 text-right font-mono whitespace-nowrap">{adherence(period) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-border/50 lg:hidden">
        {visible.map((period) => (
          <li key={period.id} data-testid="diet-checkin-card">
            {/* Só o que identifica e as calorias (pedido do usuário); o resto está no check-in, e a seta diz que abre. */}
            <Link href={`/dieta/check-ins/${period.id}`} className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono text-base font-semibold">#{period.number}</span>
                  <span className="text-sm text-muted-foreground">{formatDateShort(period.startDate)}</span>
                  {period.current ? <Badge tone="primary">atual</Badge> : null}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{[period.phase ? PHASE_KIND_LABELS[period.phase.kind] : null, plansText(period)].filter(Boolean).join(" · ")}</span>
              </span>
              {period.average.empty ? null : <span className="shrink-0 font-mono text-sm">{formatKcal(period.average.macros.kcal)}</span>}
              <CaretRightIcon aria-hidden="true" size={14} weight="bold" className="shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>

      {visible.length === 0 ? <p className="px-7 py-10 text-center text-sm text-muted-foreground">Nenhum check-in com esses filtros.</p> : null}
    </section>
  );
}

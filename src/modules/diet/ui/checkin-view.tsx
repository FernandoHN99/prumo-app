import { BowlFoodIcon, FilePdfIcon, ScalesIcon, TrendDownIcon, TrendUpIcon } from "@phosphor-icons/react/dist/ssr";

import { Badge } from "@/components/product/badge";
import { KpiCard } from "@/components/product/kpi-card";
import { headerButton } from "@/components/product/page-controls";
import type { DietCheckInView, DietPeriod, DietPeriodDetail, DietPlanDetail } from "@/modules/diet/application/get-diet-view";
import { formatDateLong, formatDateShort } from "@/modules/diet/domain/dates";
import { dietsOfPeriod } from "@/modules/diet/domain/periods";
import { checkInName, EVENT_CATEGORY_LABELS, formatKcal, formatKg, formatOneDecimal, formatPeriod, formatSignedGrams, formatSignedKg, HUNGER_LABELS, planFileUrl } from "@/modules/diet/ui/diet-format";
import { CheckInPhotosButton, EventActions, PlanManageButtons } from "@/modules/diet/ui/diet-manage";
import { DayTypeTiles } from "@/modules/diet/ui/diet-summary";
import { PhotoComparison } from "@/modules/diet/ui/photo-comparison";
import { PlanDetailsButton } from "@/modules/diet/ui/plan-details";
import { CollapsibleSection } from "@/modules/portfolio/ui/collapsible-section";

// Um check-in (spec 137), feito para bater o olho: os cards, depois o que é texto em quadros recolhidos, cada assunto no
// seu (a dieta, as orientações do profissional, como foi o período e os eventos), com um resumo ao lado do
// título, e por último as fotos do começo e do fim, sempre à vista. As refeições ficam nos detalhes da dieta e no PDF.

/** Ajuste que a importação cria quando o profissional respondeu o check-in sem passar dieta nova. */
const FEEDBACK_ADJUSTMENT = "Retorno do check-in";

export function CheckInView({ detail }: { detail: DietPeriodDetail }) {
  const { period } = detail;
  const delta = period.weight?.deltaKg ?? null;

  return (
    <>
      <section aria-label="Resumo" className="mt-6 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Peso no começo"
          icon={<ScalesIcon aria-hidden="true" size={18} weight="duotone" />}
          value={period.checkIn.weightKg ? `${period.checkIn.weightApprox ? "≈ " : ""}${formatKg(period.checkIn.weightKg)}` : "—"}
          detail={formatDateShort(period.startDate)}
          testId="diet-checkin-start-weight"
          dense
        />
        <KpiCard
          label="Peso no fim"
          icon={<ScalesIcon aria-hidden="true" size={18} weight="duotone" />}
          value={period.next?.weightKg ? `${period.next.weightApprox ? "≈ " : ""}${formatKg(period.next.weightKg)}` : "—"}
          detail={period.next ? checkInName(period.number + 1, period.next.date) : "no próximo check-in"}
          dense
        />
        <KpiCard
          label="Variação e ritmo"
          icon={delta !== null && delta < 0 ? <TrendDownIcon aria-hidden="true" size={18} weight="duotone" /> : <TrendUpIcon aria-hidden="true" size={18} weight="duotone" />}
          value={delta === null ? "—" : formatSignedKg(delta)}
          detail={period.weight?.gramsPerDay != null ? `${formatSignedGrams(period.weight.gramsPerDay)} em ${period.weight.days} dias` : `${period.days} dias até agora`}
          testId="diet-checkin-delta"
          dense
        />
        <KpiCard
          label="Calorias por dia"
          icon={<BowlFoodIcon aria-hidden="true" size={18} weight="duotone" />}
          value={period.average.empty ? "—" : formatKcal(period.average.macros.kcal)}
          detail={
            period.average.empty
              ? "ainda não calculadas"
              : `${Math.round(period.average.macros.proteinG)} P · ${Math.round(period.average.macros.carbsG)} C · ${Math.round(period.average.macros.fatG)} G${period.average.complete ? "" : " · parcial"}`
          }
          dense
        />
      </section>

      <div className="mt-6 space-y-3">
        <DietPanel detail={detail} />
        <GuidancePanel detail={detail} />
        <ReportPanel period={period} />
        {period.events.length > 0 ? (
          <CollapsibleSection id="diet-events" title="Eventos" summary={`${period.events.length}`} className="mt-0" testId="diet-events-panel">
            <ul className="space-y-2 p-5 sm:px-6">
              {period.events.map((event) => (
                <li key={event.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono text-xs text-muted-foreground">{formatDateShort(event.date)}</span>
                  <Badge tone="spent">{EVENT_CATEGORY_LABELS[event.category]}</Badge>
                  <span>{event.description}</span>
                  <EventActions event={event} />
                </li>
              ))}
            </ul>
          </CollapsibleSection>
        ) : null}
      </div>

      <section aria-label="Fotos" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-[-0.025em]">Shape no começo e no fim</h2>
          <CheckInPhotosButton checkIn={period.checkIn} />
        </header>
        <PhotoComparison
          left={{ title: "Começo", photos: period.photosStart }}
          right={{ title: "Fim", photos: period.photosEnd, empty: period.current ? "no próximo check-in" : "sem fotos" }}
        />
      </section>
    </>
  );
}

const kcalOf = (plan: DietPlanDetail["summary"]) => (plan.average.empty ? null : formatKcal(plan.average.macros.kcal));

function PdfLink({ plan }: { plan: DietPlanDetail["summary"] }) {
  return plan.hasFile ? (
    <a href={planFileUrl(plan.id)} target="_blank" rel="noreferrer" className={headerButton({ variant: "secondary" })} aria-label={`PDF da dieta ${plan.label}`}>
      <FilePdfIcon aria-hidden="true" size={14} weight="duotone" />
      PDF
    </a>
  ) : null;
}

/** A dieta do check-in, com o que mudou da anterior em cada tipo de dia; a anterior e os high carbs são só uma linha. */
function DietPanel({ detail }: { detail: DietPeriodDetail }) {
  const { period } = detail;
  const { current, previous, refeeds } = dietsOfPeriod(period.plans);
  const others = [...(previous ? [{ entry: previous, label: "Antes" }] : []), ...refeeds.map((entry) => ({ entry, label: "High carb" }))];
  const planOf = (id: string) => detail.plans.find((plan) => plan.summary.id === id)!;
  const summary = [current.map((entry) => entry.summary.label).join(" → "), current.length === 1 ? kcalOf(current[0].summary) : null, previous ? `antes ${previous.summary.label}` : null].filter(Boolean).join(" · ");

  return (
    <CollapsibleSection id="diet-plan" title="Dieta" summary={summary || "nenhuma"} className="mt-0" testId="diet-plan-panel">
      <div className="divide-y divide-border/60">
        {current.length === 0 ? <p className="p-5 text-sm text-muted-foreground sm:px-6">Nenhuma dieta neste check-in.</p> : null}
        {current.map((entry, index) => {
          const plan = planOf(entry.summary.id);
          const adjustments = plan.adjustments.filter((item) => item.kind !== FEEDBACK_ADJUSTMENT && item.date >= period.startDate && item.date <= period.lastDate);
          // Com duas dietas novas no mesmo check-in, a segunda se compara à primeira.
          const before = (index === 0 ? previous : current[index - 1])?.summary ?? null;
          return (
            <article key={entry.summary.id} className="p-5 sm:px-6" data-testid="diet-current-plan">
              <header className="mb-4 flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold tracking-[-0.03em]">{entry.summary.label}</h3>
                <Badge tone="primary">{entry.carried ? "mantida" : "nova"}</Badge>
                <span className="text-xs text-muted-foreground">{formatPeriod(entry.summary.startDate, entry.summary.endDate)}</span>
                <div className="ml-auto flex gap-2">
                  <PlanDetailsButton plan={plan} adjustments={adjustments} newAdjustmentDate={period.lastDate} />
                  <PlanManageButtons plan={plan} today={detail.today} />
                  <PdfLink plan={entry.summary} />
                </div>
              </header>
              <DayTypeTiles plan={entry.summary} previous={before} />
            </article>
          );
        })}
        {others.length > 0 ? (
          <ul className="space-y-2 px-5 py-4 text-sm sm:px-6">
            {others.map(({ entry, label }) => (
              <li key={entry.summary.id} className="flex items-center gap-2.5" data-testid="diet-other-plan">
                <Badge tone="neutral">{label}</Badge>
                <span className="font-semibold">{entry.summary.label}</span>
                {entry.summary.hasFile ? (
                  <a href={planFileUrl(entry.summary.id)} target="_blank" rel="noreferrer" aria-label={`PDF da dieta ${entry.summary.label}`} className="-my-2 inline-flex items-center gap-1 px-1 py-2 text-xs text-primary hover:underline">
                    <FilePdfIcon aria-hidden="true" size={14} weight="duotone" />
                    PDF
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </CollapsibleSection>
  );
}

/** O que o profissional combinou neste check-in: com a dieta nova, ou na resposta que manteve a atual. */
function GuidancePanel({ detail }: { detail: DietPeriodDetail }) {
  const { period } = detail;
  const started = dietsOfPeriod(period.plans).current.filter((entry) => !entry.carried).map((entry) => entry.summary);
  const guided = started.find((plan) => plan.coachFeedback || plan.cardio || plan.freeMealRule || plan.nextCheckInOn);
  const kept = detail.plans.flatMap((plan) => plan.adjustments).filter((item) => item.kind === FEEDBACK_ADJUSTMENT && item.date === period.startDate);

  if (!guided && kept.length === 0) return null;

  const rules = guided
    ? ([
        ["Aeróbio", guided.cardio],
        ["Refeição livre", guided.freeMealRule],
        ["Próximo check-in", guided.nextCheckInOn ? formatDateLong(guided.nextCheckInOn) : null],
      ].filter((rule) => rule[1]) as [string, string][])
    : [];

  return (
    <CollapsibleSection
      id="diet-guidance"
      title="Orientações"
      summary={guided?.nextCheckInOn ? `próximo check-in ${formatDateShort(guided.nextCheckInOn)}` : "dieta mantida"}
      className="mt-0"
      testId="diet-guidance-panel"
    >
      <div className="space-y-4 p-5 sm:px-6">
        {rules.length > 0 ? (
          <dl className="grid gap-3 sm:grid-cols-3">
            {rules.map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-border/60 bg-background/40 p-4">
                <dt className="text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">{label}</dt>
                <dd className="mt-1.5 text-sm leading-5">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {guided?.coachFeedback ? <p className="text-sm leading-6 whitespace-pre-line text-muted-foreground">{guided.coachFeedback}</p> : null}
        {kept.map((item) => (
          <p key={item.id} className="text-sm leading-6 whitespace-pre-line text-muted-foreground">{item.description}</p>
        ))}
      </div>
    </CollapsibleSection>
  );
}

const gradesOf = (checkIn: DietCheckInView) =>
  [
    checkIn.adherenceDiet != null ? `dieta ${formatOneDecimal(checkIn.adherenceDiet)}` : null,
    checkIn.adherenceTraining != null ? `treinos ${formatOneDecimal(checkIn.adherenceTraining)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** O relato do check-in seguinte, no formato pedido pelo profissional: conta como este período foi. */
function ReportPanel({ period }: { period: DietPeriod }) {
  const { next } = period;
  const hunger = next?.hunger ? Object.entries(next.hunger).map(([key, value]) => `${HUNGER_LABELS[key] ?? key}: ${value}`).join(" · ") : null;
  const lines = next
    ? ([
        ["Nota (0 a 10)", gradesOf(next)],
        ["Fome (0 a 10)", hunger],
        ["Por que não foi 10", next.adherenceNote],
        ["Refeição livre", next.freeMeals],
        ["Digestão", next.digestion],
        ["Sono", next.sleep],
        ["Intestino", next.gut],
        ["Treino", next.training],
        ["Observação", next.extra],
      ].filter((line) => line[1]) as [string, string][])
    : [];

  return (
    <CollapsibleSection id="diet-report" title="Como foi o período" summary={next ? gradesOf(next) || "relato" : "no próximo check-in"} className="mt-0" testId="diet-report-panel">
      {next ? (
        <dl className="grid gap-4 p-5 sm:grid-cols-2 sm:px-6" data-testid="diet-report">
          {lines.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">{label}</dt>
              <dd className="mt-1 text-sm leading-6 whitespace-pre-line first-letter:uppercase">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="p-5 text-sm text-muted-foreground sm:px-6">O relato deste período chega com o próximo check-in.</p>
      )}
    </CollapsibleSection>
  );
}

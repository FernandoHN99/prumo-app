"use client";

import { CoinsIcon, FlagCheckeredIcon, PiggyBankIcon, TrendUpIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";

import { AdjustmentsButton } from "@/components/product/adjustments-button";
import { ChartFrame } from "@/components/product/chart-frame";
import { KpiCard } from "@/components/product/kpi-card";
import { Segmented } from "@/components/product/segmented";
import { adornmentClass } from "@/components/ui/field";
import { addCompetenceMonths, formatCompetence } from "@/lib/competence";
import { cn } from "@/lib/utils";
import type { ProjectionStart } from "@/modules/portfolio/application/get-projection-baseline";
import {
  contributedOf,
  formatDuration,
  project,
  simulate,
  startingAssumptions,
  valueOf,
  PROJECTION_DEFAULTS,
  PROJECTION_LIMITS,
  type ScenarioKey,
  type ValueBasis,
} from "@/modules/portfolio/domain/projection";
import { formatBrl, parseTypedNumber } from "@/modules/portfolio/presentation/portfolio-format";
import { inputClass } from "@/modules/portfolio/ui/edit-dialogs";
import { EditableValue } from "@/modules/portfolio/ui/editable-value";
import { ProjectionSettingsDialog, type ProjectionSettings } from "@/modules/portfolio/ui/projection-settings-dialog";
import { StepSlider } from "@/modules/portfolio/ui/step-slider";

// Projeção do patrimônio (spec 124): juros compostos a partir do patrimônio da última competência, do
// aporte médio e do retorno histórico. Na tela ficam só os deslizantes e a escolha entre "quanto vou ter"
// (pelo prazo) e "quando chego" (pela meta); as demais premissas estão no modal "Ajustes". Os três
// cenários mudam só o retorno anual.
// Cores dos cenários da paleta acessível dos gráficos (menta, azul e laranja, guia de estilos), e cada
// linha tem também um traçado próprio, para não depender só da cor.

const SCENARIOS: { key: ScenarioKey; label: string; color: string; dash?: string }[] = [
  { key: "pessimistic", label: "Pessimista", color: "var(--chart-down)", dash: "6 4" },
  { key: "base", label: "Base", color: "var(--primary)" },
  { key: "optimistic", label: "Otimista", color: "var(--chart-up)", dash: "2 4" },
];

const MAX_YEARS = PROJECTION_LIMITS.years.max;
const DEFAULT_TARGET = "1.000.000";
const CONTRIBUTION_STEP = 50;
const RETURN_STEP = 0.5;

type Mode = "horizon" | "target";

const subscribeNothing = () => () => {};
const isClient = () => true;
const isServer = () => false;

function round(value: number) {
  return String(Number(value.toFixed(2))).replace(".", ",");
}

function num(text: string, { min, max }: { min: number; max: number }) {
  const value = parseTypedNumber(text);
  return value !== null && value >= min && value <= max ? value : null;
}

/** Sem centavos: numa estimativa de anos eles só ocupariam espaço. */
function formatWhole(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

export function ProjectionView({ start, menu }: { start: ProjectionStart | null; menu?: ReactNode }) {
  const hydrated = useSyncExternalStore(subscribeNothing, isClient, isServer);
  const baseline = start?.baseline;
  const historicalReturn = baseline?.annualReturnPercent ?? null;
  const { annualReturnPercent: startingReturn, monthlyContribution: startingContribution } = startingAssumptions(baseline);
  // As faixas sempre contêm o ponto de partida, por mais fora do comum que seja o histórico.
  const maxContribution = Math.max(20_000, Math.ceil((startingContribution * 3) / 1000) * 1000);
  const minReturn = Math.min(-30, Math.floor(startingReturn));
  const maxReturn = Math.max(40, Math.ceil(startingReturn));

  const [mode, setMode] = useState<Mode>("horizon");
  const [basis, setBasis] = useState<ValueBasis>("nominal");
  const [years, setYears] = useState<number>(PROJECTION_DEFAULTS.years);
  const [targetText, setTargetText] = useState(DEFAULT_TARGET);
  // Nulo é "como no histórico": assim o deslizante acompanha os dados quando a tela se atualiza sozinha.
  const [chosenContribution, setContribution] = useState<number | null>(null);
  const [chosenReturn, setAnnualReturn] = useState<number | null>(null);
  const contribution = chosenContribution ?? startingContribution;
  const annualReturn = chosenReturn ?? startingReturn;
  const [settings, setSettings] = useState<ProjectionSettings>({
    growth: round(PROJECTION_DEFAULTS.contributionGrowthPercent),
    inflation: round(PROJECTION_DEFAULTS.inflationPercent),
    spread: round(PROJECTION_DEFAULTS.spreadPoints),
  });
  const [settingsOpen, setSettingsOpen] = useState(false);

  const growth = num(settings.growth, PROJECTION_LIMITS.contributionGrowthPercent);
  const inflation = num(settings.inflation, PROJECTION_LIMITS.inflationPercent);
  const spread = num(settings.spread, PROJECTION_LIMITS.spreadPoints);
  const target = num(targetText, PROJECTION_LIMITS.targetBrl);
  const invalid = new Set(Object.entries({ growth, inflation, spread }).filter(([, v]) => v === null).map(([k]) => k));
  const changed = contribution !== startingContribution || annualReturn !== startingReturn;

  const result = useMemo(() => {
    if (!start || growth === null || inflation === null || spread === null || (mode === "target" && target === null)) return null;
    const assumptions = {
      startBrl: start.startBrl,
      monthlyContribution: contribution,
      contributionGrowthPercent: growth,
      annualReturnPercent: annualReturn,
      inflationPercent: inflation,
    };
    const simulation = simulate({ ...assumptions, spreadPoints: spread, basis, goal: mode === "target" ? { targetBrl: target! } : { years } });
    // A mesma conta com o retorno e o aporte do histórico, para dizer quanto a simulação muda.
    const reference = project({
      ...assumptions,
      annualReturnPercent: startingReturn,
      monthlyContribution: startingContribution,
      months: simulation.months,
    });

    return { ...simulation, reference };
  }, [start, mode, basis, years, target, contribution, annualReturn, growth, inflation, spread, startingReturn, startingContribution]);

  if (!start) {
    return (
      <Frame menu={menu} hydrated={hydrated}>
        <section className="premium-panel mt-8 rounded-[24px] p-8 text-center text-sm text-muted-foreground">
          Sem competências na carteira ainda.{" "}
          <Link href="/posicoes" className="text-primary underline-offset-4 hover:underline">
            Ir para Posições
          </Link>
        </section>
      </Frame>
    );
  }

  // O mês que os cartões descrevem (ver `simulate`).
  const kpiMonth = result?.focusMonth ?? 0;
  const point = result?.series.base[kpiMonth];
  const end = point ? valueOf(point, basis) : 0;
  const diff = result ? end - valueOf(result.reference[kpiMonth], basis) : 0;
  const contributed = point ? contributedOf(point, basis) : 0;
  const gain = end - start.startBrl - contributed;
  const kpiDate = formatCompetence(addCompetenceMonths(start.startMonth, kpiMonth));
  // Meta fora de alcance: os cartões ao lado mostram os 50 anos, e precisam dizer isso.
  const outOfReach = result?.targets?.base === null;
  const lowHistory = historicalReturn === null;
  const referenceName = lowHistory ? "padrão" : "histórico";
  const chartRows = result
    ? result.series.base.map((point, index) => ({
        month: point.month,
        label: formatCompetence(addCompetenceMonths(start.startMonth, point.month)),
        pessimistic: valueOf(result.series.pessimistic[index], basis),
        base: valueOf(point, basis),
        optimistic: valueOf(result.series.optimistic[index], basis),
      }))
    : [];
  const yearRows = chartRows.filter((row) => row.month > 0 && row.month % 12 === 0);

  return (
    <Frame menu={menu} hydrated={hydrated} action={<AdjustmentsButton onClick={() => setSettingsOpen(true)} expanded={settingsOpen} testId="projection-adjustments" />}>
      <ProjectionSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        invalid={invalid}
        onChange={(field, value) => setSettings((current) => ({ ...current, [field]: value }))}
      />

      <section aria-label="Simulação" className="premium-panel mt-6 rounded-[24px] p-4 sm:p-6" data-testid="projection-form">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label="O que calcular"
            options={[
              { value: "horizon", label: "Quanto vou ter", testId: "projection-mode-horizon" },
              { value: "target", label: "Quando chego", testId: "projection-mode-target" },
            ]}
            value={mode}
            onChange={setMode}
          />
          <Segmented
            label="Valores"
            options={[
              {
                value: "nominal",
                label: "Nominais",
                info: { label: "O que são valores nominais", content: "O número que vai aparecer na conta lá na frente, sem descontar a inflação." },
              },
              {
                value: "real",
                label: "De hoje (reais)",
                info: {
                  label: "O que são valores de hoje",
                  content: "O mesmo dinheiro em poder de compra de hoje: o resultado descontado do IPCA informado nos Ajustes.",
                },
              },
            ]}
            value={basis}
            onChange={setBasis}
          />
        </div>

        <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-3">
          {mode === "horizon" ? (
            <Control label="Horizonte" value={<EditableValue label="horizonte em anos" value={years} display={`${years} ${years === 1 ? "ano" : "anos"}`} min={1} max={MAX_YEARS} integer onCommit={setYears} />} testId="projection-years" hint={`Até ${formatCompetence(addCompetenceMonths(start.startMonth, years * 12))}.`}>
              <RangeSlider label="Horizonte em anos" value={years} min={1} max={MAX_YEARS} step={1} largeStep={5} text={(v) => `${v} ${v === 1 ? "ano" : "anos"}`} onChange={setYears} />
            </Control>
          ) : (
            <div className="min-w-0">
              <label className="block">
                <span className="mb-1.5 block text-[length:var(--fs-11)] font-medium text-muted-foreground">Meta de patrimônio</span>
                <span className="relative block">
                  <span className={cn("pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center", adornmentClass)}>R$</span>
                  <input
                    value={targetText}
                    inputMode="decimal"
                    autoComplete="off"
                    aria-invalid={target === null || undefined}
                    data-testid="projection-field-target"
                    onChange={(event) => setTargetText(event.target.value)}
                    className={cn(inputClass, "pl-8 font-mono tabular-nums", target === null && "border-destructive")}
                  />
                </span>
              </label>
              <span className="mt-1 block text-[length:var(--fs-11)] text-muted-foreground/80">
                {basis === "nominal" ? "Em valores nominais." : "Em poder de compra de hoje."}
              </span>
            </div>
          )}

          <Control
            label="Aporte mensal"
            value={<EditableValue label="aporte mensal em reais" value={contribution} display={formatWhole(contribution)} {...PROJECTION_LIMITS.monthlyContribution} onCommit={setContribution} />}
            testId="projection-contribution"
            hint={`${baseline?.contributionSource === "income" ? "Balanço médio de Renda, entradas menos saídas" : "Média do que entrou na carteira, já descontado o que saiu"} (${baseline?.contributionMonths ?? 0} meses): ${formatBrl(startingContribution)}.`}
          >
            <RangeSlider label="Aporte mensal" value={contribution} min={0} max={maxContribution} step={CONTRIBUTION_STEP} largeStep={20} text={formatWhole} onChange={setContribution} />
          </Control>

          <Control
            label="Retorno anual"
            value={<EditableValue label="retorno anual em porcentagem" value={annualReturn} display={`${round(annualReturn)}%`} {...PROJECTION_LIMITS.annualReturnPercent} onCommit={setAnnualReturn} />}
            testId="projection-return"
            hint={
              historicalReturn === null
                ? `Histórico curto (${baseline?.returnMonths ?? 0} meses): padrão de ${PROJECTION_DEFAULTS.annualReturnPercent}%.`
                : `Histórico: ${round(historicalReturn)}% ao ano (${baseline?.returnMonths} meses)${historicalReturn < 0 ? "; negativo, confira os aportes e retiradas lançados" : ""}.`
            }
          >
            <RangeSlider label="Retorno anual" value={annualReturn} min={minReturn} max={maxReturn} step={RETURN_STEP} largeStep={10} text={(v) => `${round(v)}% ao ano`} onChange={setAnnualReturn} />
          </Control>
        </div>

        {changed ? (
          <button
            type="button"
            data-testid="projection-reset"
            onClick={() => {
              setContribution(null);
              setAnnualReturn(null);
            }}
            className="mt-4 rounded-md text-[length:var(--fs-11)] font-medium text-primary outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            Voltar ao histórico
          </button>
        ) : null}
      </section>

      {result ? (
        <>
          <section aria-label="Resumo" className="mt-6 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 min-[360px]:[&>article:first-child]:col-span-2 lg:grid-cols-3 lg:[&>article:first-child]:col-span-1">
            {result.targets ? (
              <KpiCard
                label={`Chegar a ${formatBrl(target!, { compact: true })}`}
                icon={<FlagCheckeredIcon aria-hidden="true" size={16} weight="bold" />}
                value={formatDuration(result.targets.base)}
                detail={`${result.targets.base ? `Em ${kpiDate} · ` : ""}Pessimista: ${formatDuration(result.targets.pessimistic)} · Otimista: ${formatDuration(result.targets.optimistic)}`}
                tone="neutral"
                testId="projection-kpi-target"
                emphasis
                dense
              />
            ) : (
              <KpiCard
                label={`Patrimônio em ${kpiDate}`}
                icon={<TrendUpIcon aria-hidden="true" size={16} weight="bold" />}
                value={formatWhole(end)}
                detail={
                  Math.abs(diff) < 1
                    ? `Igual ao ${referenceName}`
                    : `${formatWhole(Math.abs(diff))} ${diff > 0 ? "a mais" : "a menos"} que no ${referenceName}`
                }
                tone={diff < -1 ? "down" : "up"}
                testId="projection-kpi-end"
                valueText={String(Math.round(end))}
                emphasis
                dense
              />
            )}
            <KpiCard
              label="Total aportado"
              icon={<PiggyBankIcon aria-hidden="true" size={16} weight="bold" />}
              value={formatWhole(contributed)}
              detail={`${outOfReach ? `Em 50 anos (${kpiDate}). ` : ""}Partindo de ${formatBrl(start.startBrl)} em ${formatCompetence(start.startMonth)}`}
              tone="neutral"
              testId="projection-kpi-contributed"
              dense
            />
            <KpiCard
              label="Rendimento acumulado"
              icon={<CoinsIcon aria-hidden="true" size={16} weight="bold" />}
              value={formatWhole(gain)}
              detail={`${outOfReach ? `Em 50 anos (${kpiDate}). ` : ""}${basis === "nominal" ? "Patrimônio menos o investido" : "Ganho acima da inflação, em valores de hoje"}`}
              tone={gain < 0 ? "down" : "up"}
              testId="projection-kpi-yield"
              dense
            />
          </section>

          <section aria-label="Evolução projetada" className="premium-panel mt-6 rounded-[24px] p-4 sm:p-6" data-testid="projection-chart">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
              <h2 className="text-sm font-semibold tracking-[-0.025em]">Evolução projetada</h2>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[length:var(--fs-11)] text-muted-foreground">
                {SCENARIOS.map((scenario) => (
                  <li key={scenario.key} className="flex items-center gap-1.5">
                    <svg width="22" height="6" aria-hidden="true">
                      <line x1="0" y1="3" x2="22" y2="3" stroke={scenario.color} strokeWidth="2.5" strokeDasharray={scenario.dash} />
                    </svg>
                    {scenario.label}
                  </li>
                ))}
              </ul>
            </div>
            <ChartFrame className="h-[320px]">
              <LineChart data={chartRows} margin={{ top: 8, right: 20, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--border)" strokeOpacity={0.5} vertical={false} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  interval="preserveStartEnd"
                  minTickGap={28}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                />
                <YAxis
                  width={64}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) => formatBrl(value, { compact: true })}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ stroke: "var(--muted-foreground)", strokeOpacity: 0.4 }}
                  contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12 }}
                  formatter={(value, name) => [formatBrl(Number(value)), SCENARIOS.find((s) => s.key === name)?.label ?? String(name)]}
                  labelFormatter={(label) => String(label)}
                />
                {result.targets ? (
                  <ReferenceLine y={target!} ifOverflow="extendDomain" stroke="var(--chart-spent)" strokeDasharray="4 4" label={{ value: "Meta", fill: "var(--chart-spent)", fontSize: 11, position: "insideTopLeft" }} />
                ) : null}
                {SCENARIOS.map((scenario) => (
                  <Line
                    key={scenario.key}
                    type="monotone"
                    dataKey={scenario.key}
                    stroke={scenario.color}
                    strokeWidth={scenario.key === "base" ? 2.5 : 2}
                    strokeDasharray={scenario.dash}
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ChartFrame>
          </section>

          <section aria-label="Ano a ano" className="premium-panel mt-6 min-w-0 rounded-[24px] p-4 sm:p-6" data-testid="projection-table">
            <h2 className="mb-4 px-1 text-sm font-semibold tracking-[-0.025em]">
              Ano a ano <span className="font-normal text-muted-foreground sm:hidden">em R$</span>
            </h2>
            <table className="w-full text-xs max-[359px]:text-[length:var(--fs-9)]">
              <thead>
                <tr className="text-left text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase sm:tracking-[0.12em]">
                  <th className="px-1 py-2 font-semibold sm:px-2">Fim de</th>
                  {SCENARIOS.map((s) => (
                    <th key={s.key} className="px-1 py-2 text-right font-semibold sm:px-2">{s.label}</th>
                  ))}
                  <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">Aportado</th>
                </tr>
              </thead>
              <tbody>
                {yearRows.map((row) => (
                  <tr key={row.month} className="border-t border-border/60 font-mono tabular-nums">
                    <td className="px-1 py-2 font-sans text-muted-foreground sm:px-2">{row.label}</td>
                    {SCENARIOS.map((s) => (
                      <td key={s.key} className={cn("px-1 py-2 text-right sm:px-2", s.key === "base" && "text-foreground")}>
                        <Amount value={row[s.key]} />
                      </td>
                    ))}
                    <td className="hidden px-2 py-2 text-right text-muted-foreground sm:table-cell">
                      {formatWhole(contributedOf(result.series.base[row.month], basis))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <p className="mt-6 text-sm text-destructive" role="alert">
          {invalid.size > 0 ? "Revise os campos destacados nos Ajustes." : "Informe uma meta válida, maior que zero."}
        </p>
      )}
    </Frame>
  );
}

/** Compacto e sem o "R$" no celular ("1,2 mi"), para as quatro colunas caberem; por extenso a partir de `sm`. */
function Amount({ value }: { value: number }) {
  return (
    <>
      <span className="sm:hidden">{formatBrl(value, { compact: true }).replace(/^(-?)R\$\s/, "$1")}</span>
      <span className="hidden sm:inline">{formatWhole(value)}</span>
    </>
  );
}

function Frame({ menu, hydrated, action, children }: { menu?: ReactNode; hydrated: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <div
      data-testid="projection-view"
      data-hydrated={hydrated || undefined}
      className="relative mx-auto w-full max-w-[1472px] px-5 py-8 sm:px-7 sm:py-10 xl:px-12 xl:py-12"
    >
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />
      <header className="border-b border-border/70 pb-8">
        <div className="flex items-center gap-3">
          {menu}
          <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">Investimentos</p>
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">Projeção</h1>
          {action}
        </div>
      </header>
      {children}
    </div>
  );
}

/** Um controle da simulação: o nome, o valor escolhido ao lado, o deslizante e de onde ele partiu. */
function Control({ label, value, hint, testId, children }: { label: string; value: ReactNode; hint: string; testId: string; children: ReactNode }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[length:var(--fs-11)] font-medium whitespace-nowrap text-muted-foreground">{label}</span>
        {value}
      </div>
      {children}
      <span className="block text-[length:var(--fs-11)] text-muted-foreground/80">{hint}</span>
    </div>
  );
}

/** O deslizante do app (que vai de 0 ao máximo de 1 em 1) numa faixa com mínimo e passo próprios. */
function RangeSlider({
  label,
  value,
  min,
  max,
  step,
  largeStep,
  text,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  largeStep: number;
  text: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const toValue = (position: number) => Number((min + position * step).toFixed(2));
  return (
    <StepSlider
      label={label}
      value={(value - min) / step}
      max={Math.round((max - min) / step)}
      largeStep={largeStep}
      valueText={(position) => text(toValue(position))}
      onChange={(position) => onChange(toValue(position))}
    />
  );
}

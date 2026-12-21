"use client";

import { Bar, BarChart, Cell, LabelList, Tooltip, XAxis, YAxis, type LabelProps, type XAxisTickContentProps } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { cn } from "@/lib/utils";
import { categoryColor } from "@/modules/portfolio/presentation/category-colors";
import { formatSharePercent } from "@/modules/portfolio/presentation/portfolio-format";

export type AllocationBarRow = {
  label: string;
  currentShare: number;
  targetShare: number | null;
};

type Mode = "current" | "target";

/**
 * Atual contra ideal de um recorte da alocação (spec 078), no mesmo modelo da
 * renda fixa por resgate: uma barra por item, o atual e o ideal lado a lado na
 * mesma escala, com o percentual sobre cada barra. Substituiu as roscas, que
 * deixavam a comparação menos clara.
 */
export function AllocationBars({ title, rows }: { title: string; rows: AllocationBarRow[] }) {
  const hasCurrent = rows.some((row) => row.currentShare > 0);
  const hasTarget = rows.some((row) => (row.targetShare ?? 0) > 0);
  const scale = shareScale(Math.max(0, ...rows.flatMap((row) => [row.currentShare, row.targetShare ?? 0])));

  return (
    <section className="premium-panel rounded-[24px] p-5 sm:p-6" aria-labelledby="allocation-chart-title" data-testid="composition-chart">
      <h2 id="allocation-chart-title" className="text-base font-semibold tracking-[-0.025em]">
        {title}
      </h2>

      {rows.length === 0 ? (
        <p className="mt-5 grid h-[160px] place-items-center rounded-xl border border-dashed border-border/70 text-[length:var(--fs-11)] text-muted-foreground">
          Sem posições neste recorte
        </p>
      ) : (
        <>
          <ul aria-label="Itens" className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 pointer-coarse:select-none">
            {rows.map((row) => (
              <li key={row.label} className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
                <span className="size-2 rounded-full" style={{ backgroundColor: categoryColor(row.label) }} />
                {row.label}
              </li>
            ))}
          </ul>

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)]">
            <ShareBars mode="current" title="Atual" empty={!hasCurrent} emptyText="Sem posições neste recorte" rows={rows} scale={scale} />
            <div aria-hidden="true" className="h-px bg-border/60 lg:h-auto lg:w-px" />
            <ShareBars mode="target" title="Ideal" empty={!hasTarget} emptyText="Sem metas neste recorte" rows={rows} scale={scale} />
          </div>

          <div className="sr-only">
            <table>
              <caption>{title}, atual e ideal</caption>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Atual</th>
                  <th scope="col">Ideal</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{formatSharePercent(row.currentShare)}</td>
                    <td>{row.targetShare === null ? "sem meta" : formatSharePercent(row.targetShare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function ShareBars({
  mode,
  title,
  empty,
  emptyText,
  rows,
  scale,
}: {
  mode: Mode;
  title: string;
  empty: boolean;
  emptyText: string;
  rows: AllocationBarRow[];
  scale: { top: number; ticks: number[] };
}) {
  const data = rows.map((row) => ({ ...row, value: mode === "current" ? row.currentShare : (row.targetShare ?? 0) }));

  return (
    <figure aria-label={title} data-testid={`allocation-${mode}`}>
      <figcaption className="text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{title}</figcaption>

      {empty ? (
        <div className="mt-2 h-[200px] w-full">
          <div className="grid h-full place-items-center rounded-xl border border-dashed border-border/70 text-[length:var(--fs-11)] text-muted-foreground">
            {emptyText}
          </div>
        </div>
      ) : (
        <ChartFrame className="mt-2 h-[200px]">
          <BarChart data={data} barCategoryGap="18%" margin={{ top: 18, right: 4, bottom: 0, left: 0 }}>
            <XAxis
              axisLine={false}
              dataKey="label"
              interval={0}
              height={34}
              tick={(props: XAxisTickContentProps) => <CategoryTick {...props} />}
              tickLine={false}
            />
            <YAxis
              axisLine={false}
              domain={[0, scale.top]}
              tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
              tickFormatter={(value: number) => `${value}%`}
              tickLine={false}
              ticks={scale.ticks}
              width={36}
            />
            <Tooltip
              cursor={{ fill: "oklch(1 0 0 / 0.04)" }}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as AllocationBarRow | undefined;

                if (!active || !row) {
                  return null;
                }

                return (
                  <div className="rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full" style={{ backgroundColor: categoryColor(row.label) }} />
                      <p className="text-[length:var(--fs-11)] font-medium text-foreground">{row.label}</p>
                    </div>
                    <p className="mt-1.5 font-mono text-[length:var(--fs-10)]">
                      <span className={cn(mode === "current" ? "text-foreground" : "text-muted-foreground")}>
                        {formatSharePercent(row.currentShare)}
                      </span>
                      <span className="text-muted-foreground/50"> / </span>
                      <span className={cn(mode === "target" ? "text-foreground" : "text-muted-foreground")}>
                        {row.targetShare === null ? "sem meta" : formatSharePercent(row.targetShare)}
                      </span>
                      <span className="ml-2 text-[length:var(--fs-9)] tracking-[0.1em] text-muted-foreground uppercase">atual / ideal</span>
                    </p>
                  </div>
                );
              }}
            />
            <Bar dataKey="value" maxBarSize={44} radius={[3, 3, 0, 0]}>
              {data.map((row) => (
                <Cell key={row.label} fill={categoryColor(row.label)} />
              ))}
              <LabelList dataKey="value" content={(props) => <ValueLabel viewBox={props.viewBox} value={props.value} />} />
            </Bar>
          </BarChart>
        </ChartFrame>
      )}
    </figure>
  );
}

function ValueLabel({ viewBox, value }: { viewBox: LabelProps["viewBox"]; value: unknown }) {
  const share = typeof value === "number" ? value : Number(value);

  if (!viewBox || !("width" in viewBox) || !Number.isFinite(share) || share <= 0) {
    return null;
  }

  const width = Number(viewBox.width ?? 0);
  // Na Geist Mono todo caractere avança 0,6 em; sem espaço, o valor fica no tooltip.
  const precise = 5 * 0.6 * 10 <= width + 8;
  const text = precise ? formatSharePercent(share) : `${Math.round(share)}%`;

  if (text.length * 0.6 * 10 > width + 16) {
    return null;
  }

  return (
    <text
      x={Number(viewBox.x ?? 0) + width / 2}
      y={Number(viewBox.y ?? 0) - 6}
      className="font-mono"
      fill="var(--foreground)"
      fillOpacity={0.8}
      fontSize={10}
      textAnchor="middle"
    >
      {text}
    </text>
  );
}

/** Mesma escala da renda fixa por resgate: passos de 10, 20 ou 25 pontos. */
function shareScale(max: number) {
  const padded = max * 1.1;
  const step = padded <= 40 ? 10 : padded <= 60 ? 20 : 25;
  const top = Math.min(100, Math.max(step, Math.ceil(padded / step) * step));

  return {
    top,
    ticks: Array.from({ length: Math.floor(top / step) + 1 }, (_, index) => index * step),
  };
}

// No celular os rótulos do eixo sobem para 12 px (globals.css) e "Renda Fixa" encostava em "Renda Variável": quando o
// nome não cabe na largura da barra, quebra nas palavras, em até duas linhas. A largura usa a letra de 12 px, a maior.
const TICK_CHAR_WIDTH = 7;

function tickLines(label: string, band: number) {
  const text = label.length > 14 ? `${label.slice(0, 13)}…` : label;

  if (text.length * TICK_CHAR_WIDTH <= band || !text.includes(" ")) {
    return [text];
  }

  const words = text.split(" ");
  const [first, ...rest] = words;
  return [first, rest.join(" ")];
}

function CategoryTick({ x, y, payload, width, visibleTicksCount }: XAxisTickContentProps) {
  const band = Number(width) / Math.max(visibleTicksCount, 1);
  const lines = tickLines(String(payload.value), band - 4);

  return (
    <text x={Number(x)} y={Number(y)} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10} className="recharts-cartesian-axis-tick-value">
      {lines.map((line, index) => (
        <tspan key={index} x={Number(x)} dy={index === 0 ? "0.71em" : "1.15em"}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

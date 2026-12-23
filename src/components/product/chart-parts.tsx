import { CartesianGrid } from "recharts";

// Peças dos gráficos de Saúde vindos do relógio (specs 144 e 147): eixo, grade, legenda e tooltip, iguais nas duas áreas.

export const axisTick = { fill: "var(--muted-foreground)", fontSize: 10 };
export const tooltipBox = "min-w-[180px] rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur";
export const chartGrid = <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.55} />;

export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul aria-label="Legenda" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
          <span className="size-2.5 rounded-[3px]" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function TooltipRow({ color, label, value }: { color?: string; label: string; value: string }) {
  return (
    <p className="flex items-center justify-between gap-4 text-muted-foreground">
      <span className="flex items-center gap-1.5">
        {color ? <span className="size-2 rounded-full" style={{ background: color }} /> : null}
        {label}
      </span>
      <span className="font-mono text-foreground">{value}</span>
    </p>
  );
}

// Reserva o espaço de um gráfico enquanto o `recharts` carrega sob demanda
// (spec 125): a altura fixa evita o salto de layout quando o gráfico entra.
export function ChartFallback({ height = 320 }: { height?: number }) {
  return (
    <div
      aria-hidden="true"
      style={{ height }}
      className="w-full rounded-2xl bg-white/[0.04] motion-safe:animate-pulse"
    />
  );
}

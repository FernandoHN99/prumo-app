import type { PresentSlot } from "@/modules/portfolio/domain/position-history";
import { categoryColor } from "@/modules/portfolio/presentation/category-colors";
import { formatBrl, formatSharePercent } from "@/modules/portfolio/presentation/portfolio-format";

/**
 * Rateio da posição na competência: a parte de cada classificação, com o valor
 * rateado e, quando a competência é a selecionada, quanto ela representa do
 * total da classe na carteira.
 */
export function PositionAllocation({
  slot,
  selectedMonth,
  classTotals,
}: {
  slot: PresentSlot | null;
  selectedMonth: string;
  classTotals: Record<string, number>;
}) {
  const sameMonth = slot?.month === selectedMonth;

  return (
    <section className="premium-panel mt-6 rounded-[24px] p-5 sm:p-6" aria-labelledby="allocation-title">
      <h2 id="allocation-title" className="text-base font-semibold tracking-[-0.025em]">
        Rateio
      </h2>

      {!slot || slot.allocations.length === 0 ? (
        <div className="mt-5 grid h-[120px] place-items-center rounded-xl border border-dashed border-border/70 text-[length:var(--fs-11)] text-muted-foreground">
          Posição sem rateio
        </div>
      ) : (
        <>
          <div aria-hidden="true" className="mt-5 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full">
            {slot.allocations.map((slice) => (
              <span
                key={`${slice.assetClass}-${slice.subclass}-${slice.duration}`}
                className="h-full first:rounded-l-full last:rounded-r-full"
                style={{ width: `${slice.weight}%`, backgroundColor: categoryColor(slice.assetClass) }}
              />
            ))}
          </div>

          <ul className="mt-5 grid gap-x-8 gap-y-3.5 sm:grid-cols-2 xl:grid-cols-3" data-testid="position-allocation">
            {slot.allocations.map((slice) => {
              const classTotal = classTotals[slice.assetClass];
              const classShare = sameMonth && classTotal ? (slice.valueBrl / classTotal) * 100 : null;

              return (
                <li key={`${slice.assetClass}-${slice.subclass}-${slice.duration}`} className="flex items-start gap-2.5">
                  <span
                    className="mt-1 size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: categoryColor(slice.assetClass) }}
                  />
                  <div className="min-w-0">
                    <p className="text-xs text-foreground/90">{slice.assetClass}</p>
                    <p className="mt-0.5 text-[length:var(--fs-11)] text-muted-foreground">
                      {[slice.subclass, slice.duration].filter((part) => part && part !== "-").join(" · ") || "Sem subclasse"}
                    </p>
                  </div>
                  <div className="ml-auto shrink-0 text-right">
                    <p className="font-mono text-xs text-foreground">{formatSharePercent(slice.weight)}</p>
                    <p className="mt-0.5 font-mono text-[length:var(--fs-10)] text-muted-foreground">{formatBrl(slice.valueBrl)}</p>
                    {classShare !== null ? (
                      <p className="mt-0.5 text-[length:var(--fs-10)] text-muted-foreground">
                        {formatSharePercent(classShare)} de {slice.assetClass}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

import { mainZone, ZONE_NAMES, zoneLimits, zoneShares, type PerZone } from "@/modules/training/domain/training";
import { formatDuration, formatInteger, ZONE_COLORS } from "@/modules/training/ui/training-format";

// Zonas cardíacas (spec 147). Uma cor só, mais forte a cada zona, e sempre o número escrito: a ordem não depende da cor.

/** O tempo em cada zona no período: uma linha por zona, com os limites na legenda. */
export function HeartZones({ zones, floors }: { zones: PerZone; floors: PerZone | null }) {
  const shares = zoneShares(zones);
  const longest = Math.max(...shares);

  return (
    <ul className="space-y-3" data-testid="training-zones">
      {zones.map((seconds, index) => (
        <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[13.5rem_minmax(0,1fr)_7.5rem]">
          <span className="text-xs">
            <span className="font-medium">
              Zona {index + 1} · {ZONE_NAMES[index]}
            </span>
            {floors ? <span className="mt-0.5 block text-[length:var(--fs-11)] text-muted-foreground">{zoneLimits(floors, index)}</span> : null}
          </span>
          <span className="text-right font-mono text-xs sm:order-last">
            {formatDuration(seconds)} <span className="inline-block w-9 text-muted-foreground">{formatInteger(shares[index] * 100)}%</span>
          </span>
          <span aria-hidden="true" className="col-span-2 h-2 overflow-hidden rounded-full bg-white/[0.05] sm:col-span-1">
            <span className="block h-full rounded-full" style={{ width: `${longest ? (shares[index] / longest) * 100 : 0}%`, background: ZONE_COLORS[index] }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** As zonas de um treino em miniatura, com a que teve mais tempo escrita ao lado. */
export function ZoneStrip({ zones }: { zones: PerZone | null }) {
  const main = mainZone(zones);
  if (!zones || main === null) return <>—</>;
  const shares = zoneShares(zones);

  return (
    <span className="inline-flex items-center gap-2.5" title={shares.map((share, index) => `Zona ${index + 1}: ${formatInteger(share * 100)}%`).join(" · ")}>
      <span aria-hidden="true" className="flex h-1.5 w-20 gap-px overflow-hidden rounded-full">
        {shares.map((share, index) => (share > 0 ? <span key={index} style={{ width: `${share * 100}%`, background: ZONE_COLORS[index] }} /> : null))}
      </span>
      Zona {main + 1}
    </span>
  );
}

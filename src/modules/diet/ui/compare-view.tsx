import { FilePdfIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Fragment } from "react";

import type { DietPeriod, DietPeriodDetail } from "@/modules/diet/application/get-diet-view";
import { formatDateShort } from "@/modules/diet/domain/dates";
import { pairDayTypes } from "@/modules/diet/domain/macros";
import { dietsOfPeriod } from "@/modules/diet/domain/periods";
import { formatDiff, formatKg, formatNumber, formatOneDecimal, formatSignedKg, PHASE_KIND_LABELS, PHASE_KIND_SHORT, planFileUrl } from "@/modules/diet/ui/diet-format";
import { DayTypeLine, shownTotals } from "@/modules/diet/ui/diet-summary";
import { PhotoComparison } from "@/modules/diet/ui/photo-comparison";

// Dois check-ins lado a lado (spec 137), enxuto: uma tabela só, com A à esquerda, B ao lado e a diferença (B menos A) no
// fim, em três grupos (período, peso e dieta); depois as dietas por tipo de dia e, por último, as fotos, sempre na mesma
// ordem. Número, data e fase de cada check-in ficam no cabeçalho. Sem textos do profissional: eles ficam no check-in.

/** `hint` completa o nome do dado onde há largura; a unidade longa vai no nome, para os números caberem no celular. */
type Row = { label: string; hint?: string; a: string; b: string; diff?: string | null };

const kg = (value: number | null | undefined) => (value == null ? "—" : formatKg(value));
const signed = (value: number | null | undefined) => (value == null ? "—" : formatDiff(0, value, "")!.replace("igual", "0"));
const kgDiff = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : formatSignedKg(b - a));

function grade(period: DietPeriod) {
  const next = period.next;
  if (next?.adherenceDiet == null) return "—";
  return next.adherenceTraining == null ? formatOneDecimal(next.adherenceDiet) : `${formatOneDecimal(next.adherenceDiet)} / ${formatOneDecimal(next.adherenceTraining)}`;
}

function groupsOf(a: DietPeriod, b: DietPeriod): { title: string; rows: Row[] }[] {
  const macro = (period: DietPeriod, key: "kcal" | "proteinG" | "carbsG" | "fatG") => (period.average.empty ? null : period.average.macros[key]);
  const grams = (label: string, key: "proteinG" | "carbsG" | "fatG"): Row => {
    const [first, second] = [macro(a, key), macro(b, key)];
    return { label, a: first === null ? "—" : `${formatNumber(first)} g`, b: second === null ? "—" : `${formatNumber(second)} g`, diff: formatDiff(first, second, " g") };
  };
  const kcal = [macro(a, "kcal"), macro(b, "kcal")];
  const rate = [a.weight?.gramsPerDay, b.weight?.gramsPerDay];

  return [
    {
      title: "Período",
      rows: [
        { label: "Duração", a: `${a.days} dias`, b: `${b.days} dias`, diff: formatDiff(a.days, b.days, " dias") },
        { label: "Nota", hint: "(dieta / treinos)", a: grade(a), b: grade(b) },
      ],
    },
    {
      title: "Peso",
      rows: [
        { label: "Começo", a: kg(a.checkIn.weightKg), b: kg(b.checkIn.weightKg), diff: kgDiff(a.checkIn.weightKg, b.checkIn.weightKg) },
        { label: "Fim", a: kg(a.next?.weightKg), b: kg(b.next?.weightKg), diff: kgDiff(a.next?.weightKg, b.next?.weightKg) },
        { label: "Variação", a: a.weight ? formatSignedKg(a.weight.deltaKg) : "—", b: b.weight ? formatSignedKg(b.weight.deltaKg) : "—", diff: kgDiff(a.weight?.deltaKg, b.weight?.deltaKg) },
        { label: "g por dia", a: signed(rate[0]), b: signed(rate[1]), diff: formatDiff(rate[0], rate[1], "") },
      ],
    },
    {
      title: "Dieta, média por dia",
      rows: [
        { label: "Calorias", a: kcal[0] === null ? "—" : formatNumber(kcal[0]), b: kcal[1] === null ? "—" : formatNumber(kcal[1]), diff: formatDiff(kcal[0], kcal[1], "") },
        grams("Proteína", "proteinG"),
        grams("Carbo", "carbsG"),
        grams("Gordura", "fatG"),
      ],
    },
  ];
}

function SideHead({ period }: { period: DietPeriod }) {
  return (
    <th scope="col" className="px-2 py-3 text-left align-top font-normal sm:px-3">
      <Link href={`/dieta/check-ins/${period.id}`} className="font-mono text-sm font-semibold hover:text-primary">
        #{period.number}
      </Link>
      <span className="block text-[length:var(--fs-11)] text-muted-foreground">
        {formatDateShort(period.startDate)}
        {period.phase ? <span className="block sm:inline"><span className="hidden sm:inline"> · {PHASE_KIND_LABELS[period.phase.kind]}</span><span className="sm:hidden">{PHASE_KIND_SHORT[period.phase.kind]}</span></span> : null}
      </span>
    </th>
  );
}

/** As dietas lado a lado, linha a linha: o título de uma na altura do da outra, e cada tipo de dia ao lado do seu par. */
function DietsSideBySide({ a, b }: { a: DietPeriod; b: DietPeriod }) {
  const sides = [a, b].map((period) => ({ period, diets: dietsOfPeriod(period.plans).current.map((entry) => entry.summary) }));
  const count = Math.max(1, ...sides.map((side) => side.diets.length));

  return (
    <section aria-label="Dietas por tipo de dia" className="premium-panel rounded-[24px] py-5 sm:py-7" data-testid="diet-compare-diets">
      {Array.from({ length: count }, (_, index) => {
        const [first, second] = sides.map((side) => side.diets[index] ?? null);
        return (
          <div key={index} className={index > 0 ? "mt-6" : undefined}>
            <div className="grid grid-cols-2">
              {[first, second].map((diet, side) => (
                <div key={side} className={sideCell(side)}>
                  {diet ? (
                    <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
                      <span className="whitespace-nowrap">#{sides[side].period.number} · {diet.label}</span>
                      {diet.hasFile ? (
                        <a href={planFileUrl(diet.id)} target="_blank" rel="noreferrer" aria-label={`PDF da dieta ${diet.label}`} className="-my-2 ml-auto inline-flex shrink-0 items-center gap-1 py-2 font-normal text-primary hover:underline">
                          <FilePdfIcon aria-hidden="true" size={14} weight="duotone" />
                          PDF
                        </a>
                      ) : null}
                    </h3>
                  ) : index === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhuma dieta.</p>
                  ) : null}
                  {diet && shownTotals(diet).length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Calorias ainda não calculadas.</p> : null}
                </div>
              ))}
            </div>
            {pairDayTypes(first ? shownTotals(first) : [], second ? shownTotals(second) : []).map((pair, row) => (
              <div key={row} className="grid grid-cols-2 grid-rows-[auto_auto]" data-testid="diet-compare-daytypes">
                {pair.map((total, side) => (
                  <div key={side} className={`${sideCell(side)} row-span-2 grid grid-rows-subgrid pt-3`}>
                    {total ? <DayTypeLine total={total} /> : null}
                  </div>
                ))}
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}

const sideCell = (side: number) => `min-w-0 px-4 sm:px-7 ${side === 1 ? "border-l border-border/60" : ""}`;

export function CompareView({ first, second }: { first: DietPeriodDetail; second: DietPeriodDetail }) {
  const a = first.period;
  const b = second.period;

  return (
    <div className="mt-6 space-y-6">
      <section aria-label="Números" className="premium-panel overflow-hidden rounded-[24px]" data-testid="diet-compare-table">
        <table className="w-full table-fixed text-xs">
          <colgroup>
            <col className="w-[25%] sm:w-[28%]" />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <td className="py-3 pl-4 sm:pl-7" />
              <SideHead period={a} />
              <SideHead period={b} />
              <th scope="col" className="py-3 pr-4 text-right align-top text-[length:var(--fs-11)] leading-5 font-normal text-muted-foreground sm:pr-7">Diferença</th>
            </tr>
          </thead>
          <tbody>
            {groupsOf(a, b).map((group) => (
              <Fragment key={group.title}>
                <tr className="border-y border-border/60 bg-white/[0.02]">
                  <th scope="rowgroup" colSpan={4} className="py-1.5 pl-4 text-left text-[length:var(--fs-9)] font-semibold tracking-[0.12em] text-muted-foreground uppercase sm:pl-7">{group.title}</th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row" className="py-1.5 pl-4 text-left font-normal text-muted-foreground sm:pl-7">{row.label}{row.hint ? <span className="hidden sm:inline"> {row.hint}</span> : null}</th>
                    <td className="px-2 py-1.5 font-mono whitespace-nowrap max-sm:tracking-[-0.06em] sm:px-3">{row.a}</td>
                    <td className="px-2 py-1.5 font-mono whitespace-nowrap max-sm:tracking-[-0.06em] sm:px-3">{row.b}</td>
                    <td className="py-1.5 pr-4 text-right font-mono font-semibold whitespace-nowrap max-sm:tracking-[-0.06em] sm:pr-7">{row.diff ?? ""}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>

      <DietsSideBySide a={a} b={b} />

      <section aria-label="Shapes" className="premium-panel rounded-[24px] p-5 sm:p-7">
        <PhotoComparison left={{ title: `#${a.number}`, photos: a.photosStart }} right={{ title: `#${b.number}`, photos: b.photosStart }} />
      </section>
    </div>
  );
}

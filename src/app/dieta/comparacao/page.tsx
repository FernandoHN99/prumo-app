import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { compareDietPeriods, getDietOverview } from "@/modules/diet/application/get-diet-view";
import { ComparePickers } from "@/modules/diet/ui/compare-pickers";
import { CompareView } from "@/modules/diet/ui/compare-view";
import { checkInName, formatKg, PHASE_KIND_SHORT } from "@/modules/diet/ui/diet-format";
import { DietEmpty, DietPage } from "@/modules/diet/ui/diet-page";
import { DietShell } from "@/modules/diet/ui/diet-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Comparação",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const valid = (value: string | undefined) => (value && UUID.test(value) ? value.toLowerCase() : null);

// Dieta, Comparação (spec 137): dois check-ins lado a lado (`?a=` e `?b=`). Só com a concessão `DIET`; os demais, 404.
export default async function DietComparePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  await requireModulePage("DIET");
  const search = await searchParams;
  const a = valid(search.a);
  const b = valid(search.b);
  const [view, pair] = await Promise.all([getDietOverview(), a && b ? compareDietPeriods(a, b) : Promise.resolve(null)]);
  const options = [...view.periods].reverse().map((period) => ({
    value: period.id,
    // O peso do começo do check-in ajuda a achar o par certo; dá para filtrar digitando qualquer parte.
    label: [
      checkInName(period.number, period.startDate),
      period.checkIn.weightKg ? formatKg(period.checkIn.weightKg) : null,
      period.phase ? PHASE_KIND_SHORT[period.phase.kind] : null,
    ]
      .filter(Boolean)
      .join(" · "),
  }));

  return (
    <DietShell page="diet-compare">
      {(menu) => (
        <DietPage title="Comparação" menu={menu} testId="diet-compare-page">
          <ComparePickers options={options} a={a} b={b} />
          {pair ? <CompareView first={pair.first} second={pair.second} /> : <DietEmpty title="Escolha dois check-ins" text="Compare o shape, as dietas, as calorias e o peso de dois momentos." />}
        </DietPage>
      )}
    </DietShell>
  );
}

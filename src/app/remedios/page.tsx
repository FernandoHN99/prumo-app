import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { getHealthView } from "@/modules/health/application/get-health-view";
import { HISTORY_PAGE_SIZE } from "@/modules/health/domain/summary";
import { HealthShell } from "@/modules/health/ui/health-shell";
import { MedicationsWorkspace } from "@/modules/health/ui/medications-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Remédios",
};

type Search = { remedio?: string; meses?: string; multimes?: string; limite?: string };

// Remédios (spec 120): só para quem tem a concessão `HEALTH`; os demais recebem 404, inclusive pelo endereço
// direto. O remédio, os meses e o tamanho do histórico vêm da URL; sem eles, vale o primeiro remédio ativo e o
// mês de hoje em São Paulo.
export default async function MedicationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireModulePage("HEALTH");
  const search = await searchParams;
  const requested = Number(search.limite);
  const historyLimit = Number.isInteger(requested) && requested >= HISTORY_PAGE_SIZE ? Math.min(requested, 1_000) : HISTORY_PAGE_SIZE;
  const view = await getHealthView({
    medicationId: search.remedio ?? null,
    competences: search.meses ? search.meses.split(",") : [],
    historyLimit,
  });

  return (
    <HealthShell>
      {(menu) => <MedicationsWorkspace view={view} menu={menu} multipleFromUrl={search.multimes === "1"} historyLimit={historyLimit} />}
    </HealthShell>
  );
}

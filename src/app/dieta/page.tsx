import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { getDietOverview } from "@/modules/diet/application/get-diet-view";
import { DietEmpty, DietPage } from "@/modules/diet/ui/diet-page";
import { DietShell } from "@/modules/diet/ui/diet-shell";
import { DietOverviewWorkspace } from "@/modules/diet/ui/overview-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dieta",
};

// Dieta, Visão geral (spec 137): só gráficos (o registro fica em Check-ins). Só com a concessão `DIET`; os demais, 404.
export default async function DietOverviewPage() {
  await requireModulePage("DIET");
  const view = await getDietOverview();

  return (
    <DietShell page="diet-overview">
      {(menu) => (
        <DietPage title="Visão geral" menu={menu} testId="diet-overview">
          {view.checkIns.length === 0 ? (
            <DietEmpty title="Nenhum check-in ainda" text="Registre o primeiro check-in em Check-ins, ou peça ao assistente pelo MCP." />
          ) : (
            <DietOverviewWorkspace view={view} />
          )}
        </DietPage>
      )}
    </DietShell>
  );
}

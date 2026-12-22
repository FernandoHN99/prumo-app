import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { getDietOverview } from "@/modules/diet/application/get-diet-view";
import { CheckInsList } from "@/modules/diet/ui/checkins-list";
import { DietActions } from "@/modules/diet/ui/diet-dialogs";
import { DietEmpty, DietPage } from "@/modules/diet/ui/diet-page";
import { FoodsButton } from "@/modules/diet/ui/foods-dialog";
import { DietShell } from "@/modules/diet/ui/diet-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Check-ins",
};

// Dieta, Check-ins (spec 137): a tabela dos check-ins e o registro. Só com a concessão `DIET`; os demais, 404.
export default async function DietCheckInsPage() {
  await requireModulePage("DIET");
  const view = await getDietOverview();

  return (
    <DietShell page="diet-checkins">
      {(menu) => (
        <DietPage title="Check-ins" menu={menu} testId="diet-checkins" actions={
          <>
            <FoodsButton />
            <DietActions today={view.today} />
          </>
        }>
          {view.periods.length === 0 ? (
            <DietEmpty title="Nenhum check-in ainda" text="Registre o primeiro check-in com o peso e as fotos, ou peça ao assistente pelo MCP." />
          ) : (
            <CheckInsList periods={view.periods} />
          )}
        </DietPage>
      )}
    </DietShell>
  );
}

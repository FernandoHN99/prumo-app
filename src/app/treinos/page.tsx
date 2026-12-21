import type { Metadata } from "next";

import { AppFrame } from "@/components/product/app-frame";
import { requireModulePage } from "@/modules/access/application/module-access";
import { getTrainingView } from "@/modules/training/application/get-training-view";
import { TrainingOverview } from "@/modules/training/ui/training-overview";
import { TrainingEmpty, TrainingPage } from "@/modules/training/ui/training-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Treinos",
};

// Treinos, Visão geral (spec 144). Só com a concessão `TRAINING`; os demais, 404.
export default async function TrainingOverviewPage() {
  await requireModulePage("TRAINING");
  const view = await getTrainingView();

  return (
    <AppFrame page="training-overview" header={() => null}>
      {(menu) => (
        <TrainingPage title="Visão geral" menu={menu} lastSync={view.lastSync} testId="training-overview">
          {view.lastSync ? <TrainingOverview view={view} /> : <TrainingEmpty />}
        </TrainingPage>
      )}
    </AppFrame>
  );
}

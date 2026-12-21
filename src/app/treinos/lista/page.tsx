import type { Metadata } from "next";

import { AppFrame } from "@/components/product/app-frame";
import { requireModulePage } from "@/modules/access/application/module-access";
import { getTrainingView } from "@/modules/training/application/get-training-view";
import { TrainingList } from "@/modules/training/ui/training-list";
import { TrainingEmpty, TrainingPage } from "@/modules/training/ui/training-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Treinos: lista",
};

// Treinos, lista (spec 144). Só com a concessão `TRAINING`; os demais, 404.
export default async function TrainingListPage() {
  await requireModulePage("TRAINING");
  const view = await getTrainingView();

  return (
    <AppFrame page="training-list" header={() => null}>
      {(menu) => (
        <TrainingPage title="Treinos" menu={menu} lastSync={view.lastSync} testId="training-list">
          {view.lastSync ? <TrainingList view={view} /> : <TrainingEmpty />}
        </TrainingPage>
      )}
    </AppFrame>
  );
}

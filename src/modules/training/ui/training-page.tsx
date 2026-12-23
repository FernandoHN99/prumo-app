import { PersonSimpleRunIcon } from "@phosphor-icons/react/dist/ssr";
import type { ComponentProps } from "react";

import { SyncedEmpty, SyncedPage } from "@/components/product/synced-page";

/** Corpo das telas de Treinos (spec 144). */
export function TrainingPage(props: Omit<ComponentProps<typeof SyncedPage>, "area">) {
  return <SyncedPage area="Saúde · Treinos" {...props} />;
}

export function TrainingEmpty() {
  return (
    <SyncedEmpty
      icon={PersonSimpleRunIcon}
      title="Nenhum treino ainda"
      text="Os treinos aparecem depois da primeira sincronização com a Garmin, feita no seu computador."
      testId="training-empty"
    />
  );
}

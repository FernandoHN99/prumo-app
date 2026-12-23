import { HeartbeatIcon } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";

import { AppFrame } from "@/components/product/app-frame";
import { SyncedEmpty, SyncedPage } from "@/components/product/synced-page";
import { requireModulePage } from "@/modules/access/application/module-access";
import { getRecoveryView } from "@/modules/recovery/application/get-recovery-view";
import { RecoveryWorkspace } from "@/modules/recovery/ui/recovery-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Recuperação",
};

// Recuperação (spec 147). Só com a concessão `RECOVERY`; os demais, 404.
export default async function RecoveryPage() {
  await requireModulePage("RECOVERY");
  const view = await getRecoveryView();

  return (
    <AppFrame page="recovery" header={() => null}>
      {(menu) => (
        <SyncedPage area="Saúde" title="Recuperação" menu={menu} lastSync={view.lastSync} testId="recovery">
          {view.lastSync ? (
            <RecoveryWorkspace view={view} />
          ) : (
            <SyncedEmpty
              icon={HeartbeatIcon}
              title="Nenhum dado ainda"
              text="O sono e a recuperação aparecem depois da próxima sincronização com a Garmin, feita no seu computador."
              testId="recovery-empty"
            />
          )}
        </SyncedPage>
      )}
    </AppFrame>
  );
}

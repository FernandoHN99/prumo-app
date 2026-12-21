import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { getIncomeLedger } from "@/modules/income/application/get-income-ledger";
import { getOvertimeView } from "@/modules/income/application/get-overtime-view";
import { IncomeShell } from "@/modules/income/ui/income-shell";
import { OvertimeWorkspace } from "@/modules/income/ui/overtime-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Horas extras",
};

// Horas extras (specs 098 e 110): tela de Renda, com a mesma concessão.
export default async function OvertimePage() {
  await requireModulePage("INCOME");
  const [view, ledger] = await Promise.all([getOvertimeView(), getIncomeLedger()]);

  return (
    <IncomeShell page="overtime">
      {(menu) => <OvertimeWorkspace view={view} ledger={ledger} menu={menu} />}
    </IncomeShell>
  );
}

import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { getIncomeLedger } from "@/modules/income/application/get-income-ledger";
import { getOvertimeView } from "@/modules/income/application/get-overtime-view";
import { IncomeShell } from "@/modules/income/ui/income-shell";
import { IncomeWorkspace } from "@/modules/income/ui/income-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Entradas e saídas",
};

// Entradas e saídas, de Renda, (specs 088 e 129): só para quem tem a concessão da área; os demais
// recebem 404, inclusive pelo endereço direto.
export default async function IncomePage() {
  await requireModulePage("INCOME");
  const [ledger, overtime] = await Promise.all([getIncomeLedger(), getOvertimeView()]);

  return (
    <IncomeShell page="income">
      {(menu) => <IncomeWorkspace ledger={ledger} overtime={overtime} menu={menu} />}
    </IncomeShell>
  );
}

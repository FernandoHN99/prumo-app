import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { CompensationShell } from "@/modules/compensation/ui/compensation-shell";
import { CompensationView } from "@/modules/compensation/ui/compensation-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "CLT × PJ",
};

// Calculadora CLT × PJ (spec 114): ferramenta opcional (spec 121), sem dados no servidor; as contas rodam no navegador.
export default async function CltPjPage() {
  await requireModulePage("CLT_PJ");

  return <CompensationShell>{(menu) => <CompensationView menu={menu} />}</CompensationShell>;
}

import type { Metadata } from "next";

import { AppFrame } from "@/components/product/app-frame";
import { requireModulePage } from "@/modules/access/application/module-access";
import { DietCalculatorView } from "@/modules/diet-calculator/ui/diet-calculator-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Calculadora de dieta",
};

// Calculadora de dieta (spec 135): ferramenta opcional, sem dados no servidor; as contas rodam no navegador.
// A rota fica fora de `/dieta`, que é da futura aba de Saúde.
export default async function DietCalculatorPage() {
  const user = await requireModulePage("DIET_CALCULATOR");

  return <AppFrame page="diet-calculator" header={() => null}>{(menu) => <DietCalculatorView userId={user.id} menu={menu} />}</AppFrame>;
}

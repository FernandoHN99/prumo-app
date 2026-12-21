import type { ReactNode } from "react";

import { AppFrame } from "@/components/product/app-frame";

/** O menu compacto entra no título da página, como em Gastos familiares e no CLT × PJ (spec 120). */
export function HealthShell({ children }: { children: (menu: ReactNode | null) => ReactNode }) {
  return (
    <AppFrame page="medications" header={() => null}>
      {children}
    </AppFrame>
  );
}

import type { ReactNode } from "react";

import { AppFrame } from "@/components/product/app-frame";

/** O menu compacto entra no título da página, como na Previdência e em Gastos familiares. */
export function CompensationShell({ children }: { children: (menu: ReactNode | null) => ReactNode }) {
  return (
    <AppFrame page="clt-pj" header={() => null}>
      {children}
    </AppFrame>
  );
}

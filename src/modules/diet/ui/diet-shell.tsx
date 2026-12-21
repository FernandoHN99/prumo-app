import type { ReactNode } from "react";

import { AppFrame } from "@/components/product/app-frame";
import type { PageKey } from "@/modules/access/domain/areas";

/** Moldura das telas da Dieta (spec 137): o menu compacto entra no título, como em Remédios. */
export function DietShell({ page, children }: { page: Extract<PageKey, "diet-overview" | "diet-checkins" | "diet-compare">; children: (menu: ReactNode | null) => ReactNode }) {
  return (
    <AppFrame page={page} header={() => null}>
      {children}
    </AppFrame>
  );
}

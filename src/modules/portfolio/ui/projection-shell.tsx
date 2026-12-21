import type { ReactNode } from "react";

import { AppFrame } from "@/components/product/app-frame";

/** O menu compacto entra no título da página, como na Previdência. */
export function ProjectionShell({ children }: { children: (menu: ReactNode | null) => ReactNode }) {
  return <AppFrame page="projection" header={() => null}>{children}</AppFrame>;
}

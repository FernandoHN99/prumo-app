import type { ReactNode } from "react";

import { requireModulePage } from "@/modules/access/application/module-access";

// A concessão é conferida aqui, fora do esqueleto de `loading.tsx` (spec 125):
// assim a área desligada continua respondendo 404. A página confere de novo.
export default async function Layout({ children }: { children: ReactNode }) {
  await requireModulePage("INVESTMENTS");
  await requireModulePage("PENSION");
  return children;
}

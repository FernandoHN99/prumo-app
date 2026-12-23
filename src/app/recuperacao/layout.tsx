import type { ReactNode } from "react";

import { requireModulePage } from "@/modules/access/application/module-access";

// A concessão é conferida aqui, fora do esqueleto de `loading.tsx` (spec 125), para a área desligada responder 404.
export default async function Layout({ children }: { children: ReactNode }) {
  await requireModulePage("RECOVERY");
  return children;
}

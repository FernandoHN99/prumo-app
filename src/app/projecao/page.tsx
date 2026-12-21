import type { Metadata } from "next";

import { requireModulePage } from "@/modules/access/application/module-access";
import { getProjectionStart } from "@/modules/portfolio/application/get-projection-baseline";
import { ProjectionShell } from "@/modules/portfolio/ui/projection-shell";
import { ProjectionView } from "@/modules/portfolio/ui/projection-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Projeção",
};

// Projeção do patrimônio (spec 124): tela de Investimentos, só leitura; as contas rodam no navegador
// a partir do patrimônio atual e das médias históricas.
export default async function ProjectionPage() {
  await requireModulePage("INVESTMENTS");
  const start = await getProjectionStart();

  return <ProjectionShell>{(menu) => <ProjectionView start={start} menu={menu} />}</ProjectionShell>;
}

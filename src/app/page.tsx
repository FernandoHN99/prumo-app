import { Suspense } from "react";

import { AppShell } from "@/components/product/app-shell";
import { PageSkeleton } from "@/components/product/page-skeleton";
import { requireModulePageOrHome } from "@/modules/access/application/module-access";
import { getMonthContext } from "@/modules/portfolio/application/get-month-context";
import { getOverviewData } from "@/modules/portfolio/application/get-overview-data";
import { OverviewDashboard } from "@/modules/portfolio/ui/overview-dashboard";
import { getSelicForMonth } from "@/modules/quotes/application/selic-reference";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  // Sem Investimentos ligado (spec 121), a entrada leva à primeira área ligada ou à Configuração.
  await requireModulePageOrHome("INVESTMENTS");
  const { mes } = await searchParams;

  // O esqueleto fica aqui, depois da conferência, e não num `loading.tsx` na raiz: aquele envolveria
  // todas as telas e transformaria o 404 e o redirecionamento delas em resposta 200 (spec 125).
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview mes={mes} />
    </Suspense>
  );
}

async function Overview({ mes }: { mes?: string }) {
  const { months, selected } = await getMonthContext(mes);
  const [overview, selic] = await Promise.all([getOverviewData(selected?.referenceDate), getSelicForMonth(selected?.referenceDate)]);

  return (
    <AppShell active="overview" months={months} selectedMonth={selected?.month ?? null}>
      <OverviewDashboard overview={overview} selic={selic} />
    </AppShell>
  );
}

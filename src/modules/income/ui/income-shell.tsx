import type { ReactNode } from "react";

import { AppFrame } from "@/components/product/app-frame";

export type IncomePage = "income" | "overtime";

/**
 * Recebimentos tem duas telas (specs 098 e 110): a Visão geral do mês a mês e
 * as Horas extras. Quem troca entre elas é a barra lateral, sem abas no topo e
 * sem faixa própria: o menu compacto entra no título da página, como em Gastos
 * familiares.
 */
export function IncomeShell({ page, children }: { page: IncomePage; children: (menu: ReactNode | null) => ReactNode }) {
  return <AppFrame page={page} header={() => null}>{children}</AppFrame>;
}

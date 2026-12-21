"use server";

import { z } from "zod";

import { ModuleAccessError } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import { getRunHistory, type QuoteRunHistoryPage } from "@/modules/quotes/application/get-run-history";

/** Próxima página do histórico de execuções da competência (spec 046). */
export async function loadRunHistoryAction(month: unknown, before: unknown): Promise<QuoteRunHistoryPage | null> {
  await requireSessionUser();
  const parsed = z
    .object({ month: z.string().regex(/^\d{4}-\d{2}$/), before: z.string().datetime() })
    .safeParse({ month, before });
  // Sem Investimentos ligado (spec 121), não há histórico a mostrar.
  return parsed.success
    ? getRunHistory(new Date(`${parsed.data.month}-01T00:00:00.000Z`), parsed.data.before).catch((error: unknown) => {
        if (error instanceof ModuleAccessError) return null;
        throw error;
      })
    : null;
}

"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import {
  addPosition,
  cloneLatestMonth,
  editPosition,
  MonthEditError,
  removePosition,
  setMonthOpen,
  undoChange,
  updateMonthQuotes,
} from "@/modules/portfolio/application/month-editing";
import { acknowledgeRolloverNotice, ensureMonthsUpToDate } from "@/modules/portfolio/application/month-rollover";
import {
  addTransaction,
  liquidatePosition,
  removeTransaction,
  updateTransaction,
} from "@/modules/portfolio/application/position-transactions";
import { getPortfolioDb } from "@/modules/portfolio/application/portfolio-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import { previewUsdEntry, type UsdPreview } from "@/modules/portfolio/application/usd-transactions";
import { TRANSACTION_KINDS } from "@/modules/portfolio/domain/position-transactions";
import {
  addPositionSchema,
  editPositionSchema,
  liquidationSchema,
  removePositionSchema,
  saveQuotesSchema,
  setMonthOpenSchema,
  transactionRemovalSchema,
  transactionSchema,
  transactionUpdateSchema,
} from "@/modules/portfolio/application/edit-input";
import { toMonthParam } from "@/modules/portfolio/presentation/reference-month";

export type EditActionResult =
  | { ok: true; message: string; undoToken?: string; month?: string }
  | { ok: false; message: string };

export async function addPositionAction(input: unknown): Promise<EditActionResult> {
  const parsed = addPositionSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os campos da posição e tente novamente." };
  }

  return run(async () => {
    // Um ticker novo fica cadastrado como pendente, e o job agendado carrega o
    // histórico dele (spec 053).
    const result = await addPosition(parsed.data);
    return { ok: true, message: "Posição incluída.", undoToken: result.undoToken };
  });
}

export async function editPositionAction(input: unknown): Promise<EditActionResult> {
  const parsed = editPositionSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os campos da posição e tente novamente." };
  }

  return run(async () => {
    const result = await editPosition(parsed.data);
    return { ok: true, message: "Posição salva.", undoToken: result.undoToken };
  });
}

export async function removePositionAction(input: unknown): Promise<EditActionResult> {
  const parsed = removePositionSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Posição inválida." };
  }

  return run(async () => {
    const result = await removePosition(parsed.data);
    return { ok: true, message: "Posição removida.", undoToken: result.undoToken };
  });
}

export async function saveQuotesAction(input: unknown): Promise<EditActionResult> {
  const parsed = saveQuotesSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise as cotações informadas." };
  }

  return run(async () => {
    const result = await updateMonthQuotes(parsed.data);
    return { ok: true, message: "Cotações salvas e posições recalculadas.", undoToken: result.undoToken };
  });
}

export async function setMonthOpenAction(input: unknown): Promise<EditActionResult> {
  const parsed = setMonthOpenSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Competência inválida." };
  }

  return run(async () => {
    await setMonthOpen(parsed.data);
    return { ok: true, message: parsed.data.open ? "Mês aberto para edição." : "Mês fechado." };
  });
}

export async function cloneLatestMonthAction(): Promise<EditActionResult> {
  return run(async () => {
    const result = await cloneLatestMonth();
    return {
      ok: true,
      message: "Competência criada a partir da anterior.",
      undoToken: result.undoToken,
      month: toMonthParam(result.referenceDate),
    };
  });
}

const TRANSACTION_DONE: Record<(typeof TRANSACTION_KINDS)[number], string> = {
  CONTRIBUTION: "Aporte registrado.",
  WITHDRAWAL: "Retirada registrada.",
  INCOME: "Rendimento registrado.",
};

/** Aporte, retirada ou rendimento numa posição do mês aberto (spec 056). */
export async function addTransactionAction(input: unknown): Promise<EditActionResult> {
  const parsed = transactionSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os campos da movimentação e tente novamente." };
  }

  return run(async () => {
    const result = await addTransaction(parsed.data);
    return { ok: true, message: TRANSACTION_DONE[parsed.data.transaction.kind], undoToken: result.undoToken };
  });
}

const usdPreviewSchema = z.object({
  monthId: z.string().uuid(),
  positionId: z.string().uuid(),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  quantity: z.string().trim().max(40).nullable(),
  amountBrl: z.string().trim().max(40).nullable(),
  amountUsd: z.string().trim().max(40).nullable(),
  exchangeRateBrl: z.string().trim().max(40).nullable(),
});

/**
 * Prévia do preenchimento em dólar (spec 113): o câmbio da data, o que ele
 * completa e os avisos, antes de salvar. Só lê.
 */
export async function previewUsdEntryAction(input: unknown): Promise<UsdPreview> {
  const parsed = usdPreviewSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os campos da movimentação.", dailyRate: null };
  }

  try {
    await requireSessionUser();
    const prisma = await getPortfolioDb();

    if (!prisma) {
      return { ok: false, message: "O banco de dados não está disponível.", dailyRate: null };
    }

    return await previewUsdEntry(prisma, parsed.data);
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: "Não foi possível calcular o câmbio agora.", dailyRate: null };
  }
}

/** Corrige uma movimentação do mês aberto, no lugar (spec 057). */
export async function updateTransactionAction(input: unknown): Promise<EditActionResult> {
  const parsed = transactionUpdateSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os campos da movimentação e tente novamente." };
  }

  return run(async () => {
    const result = await updateTransaction(parsed.data);
    return { ok: true, message: "Movimentação corrigida.", undoToken: result.undoToken };
  });
}

/** Apaga uma movimentação do mês aberto, desfazendo o efeito no saldo. */
export async function removeTransactionAction(input: unknown): Promise<EditActionResult> {
  const parsed = transactionRemovalSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Não foi possível identificar a movimentação." };
  }

  return run(async () => {
    const result = await removeTransaction(parsed.data);
    return { ok: true, message: "Movimentação apagada.", undoToken: result.undoToken };
  });
}

/** Liquida uma posição com uma retirada total (spec 076). */
export async function liquidatePositionAction(input: unknown): Promise<EditActionResult> {
  const parsed = liquidationSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Revise os campos da liquidação e tente novamente." };
  }

  return run(async () => {
    const result = await liquidatePosition(parsed.data);
    return { ok: true, message: "Posição liquidada.", undoToken: result.undoToken };
  });
}

/**
 * OK no aviso dos meses criados sozinhos (D4 da spec 141): os meses informados deixam de ser avisados. Ids de outro
 * usuário não são achados.
 */
export async function acknowledgeRolloverNoticeAction(monthIds: unknown): Promise<{ ok: boolean }> {
  await requireSessionUser();
  const parsed = z.array(z.string().uuid()).max(60).safeParse(monthIds);

  if (!parsed.success) {
    return { ok: false };
  }

  try {
    await acknowledgeRolloverNotice(parsed.data);
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false };
  }
}

/**
 * Primeira competência de um usuário novo (spec 055), quando ele quer incluir a
 * primeira posição antes da checagem de abertura criá-la.
 */
export async function startPortfolioAction(): Promise<EditActionResult> {
  return run(async () => {
    const outcome = await ensureMonthsUpToDate();

    if (outcome.state === "unavailable") {
      return { ok: false, message: outcome.message };
    }

    return { ok: true, message: "Competência do mês criada." };
  });
}

export async function undoChangeAction(token: unknown): Promise<EditActionResult> {
  const parsed = z.string().uuid().safeParse(token);

  if (!parsed.success) {
    return { ok: false, message: "Não é mais possível desfazer esta alteração." };
  }

  return run(async () => {
    const result = await undoChange(parsed.data);
    return {
      ok: true,
      message: result.deleted ? "Competência removida." : "Alteração desfeita.",
      month: result.deleted ? undefined : toMonthParam(result.referenceDate),
    };
  });
}

async function run(operation: () => Promise<EditActionResult>): Promise<EditActionResult> {
  // Sem sessão, leva à entrada (spec 050), fora do try para não virar erro.
  await requireSessionUser();

  try {
    const result = await operation();
    revalidatePath("/");
    revalidatePath("/posicoes");
    revalidatePath("/posicoes/cotacoes");
    revalidatePath("/posicoes/[accountId]/[assetId]", "page");
    return result;
  } catch (error) {
    unstable_rethrow(error);
    return {
      ok: false,
      message:
        error instanceof MonthEditError
          ? error.message
          : error instanceof ModuleAccessError
            ? "Esta área não está disponível para a sua conta."
            : "Não foi possível concluir a operação.",
    };
  }
}

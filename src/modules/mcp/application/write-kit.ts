import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { DietEditError } from "@/modules/diet/application/diet-db";
import { FamilyEditError } from "@/modules/family-expenses/application/family-db";
import { HealthEditError } from "@/modules/health/application/health-db";
import { IncomeEditError } from "@/modules/income/application/income-db";
import { countChanges, diffRows, isEmpty, limitChanges, type Changes, type Rows } from "@/modules/mcp/application/change-report";
import { ToolInputError, type ToolContext, type ToolOutput } from "@/modules/mcp/application/tool-kit";
import { MonthEditError } from "@/modules/portfolio/application/month-editing";
import { TargetPlanError } from "@/modules/portfolio/application/target-plan-editing";

// Peças comuns das ferramentas de escrita (spec 111): rodar como o dono da conexão, traduzir os erros
// de regra do app em respostas que o Claude entende, montar o "antes e depois" e atualizar as telas.

/** Erros de regra do app (mês fechado, rateio que não fecha, área sem concessão...): a mensagem é a da tela. */
const RULE_ERRORS: readonly (new (...args: never[]) => Error)[] = [MonthEditError, TargetPlanError, FamilyEditError, IncomeEditError, HealthEditError, DietEditError, ModuleAccessError];

/**
 * Roda a operação como o dono da conexão, com as mesmas conferências das telas (concessão da área, dono
 * das linhas, regras do mês). Erros de regra viram `ToolInputError`; o resto segue como falha interna.
 */
export async function asOwner<T>(context: ToolContext, operation: () => Promise<T>): Promise<T> {
  try {
    // O MCP não tem desfazer (spec 111): as gravações não guardam a fotografia do mês (spec 117).
    return await runAsUser(context.userId, operation, { undo: false });
  } catch (error) {
    if (RULE_ERRORS.some((rule) => error instanceof rule)) {
      throw new ToolInputError((error as Error).message);
    }

    throw error;
  }
}

/** Faz o app aberto no navegador refletir a gravação. Fora do Next (testes, roteiros) não há o que atualizar. */
export async function refreshScreens(paths: readonly string[]) {
  try {
    const { revalidatePath } = await import("next/cache");

    for (const path of paths) {
      revalidatePath(path);
    }

    revalidatePath("/posicoes/[accountId]/[assetId]", "page");
  } catch {
    // Sem contexto de pedido do Next: nada a revalidar.
  }
}

export const INVESTMENT_SCREENS = ["/", "/posicoes", "/posicoes/cotacoes", "/configuracao"] as const;
export const FAMILY_SCREENS = ["/gastos-familiares"] as const;
export const HEALTH_SCREENS = ["/remedios"] as const;
export const DIET_SCREENS = ["/dieta", "/dieta/check-ins", "/dieta/comparacao"] as const;
/** Recebimentos paga as horas extras e a Previdência lê os holerites (specs 089 e 105): as três telas mudam juntas. */
export const INCOME_SCREENS = ["/recebimentos", "/recebimentos/horas-extras", "/previdencia"] as const;

type Snapshots = Record<string, () => Promise<Rows>>;

async function readAll(snapshots: Snapshots) {
  const entries = await Promise.all(Object.entries(snapshots).map(async ([name, read]) => [name, await read()] as const));
  return Object.fromEntries(entries) as Record<string, Rows>;
}

/** Faz a gravação entre dois retratos e devolve o que mudou, por nome ("posicoes", "movimentacoes"...). */
export async function withChanges<T>(snapshots: Snapshots, operation: () => Promise<T>) {
  const before = await readAll(snapshots);
  const result = await operation();
  const after = await readAll(snapshots);
  const changes: Record<string, Changes> = {};

  for (const name of Object.keys(snapshots)) {
    const diff = diffRows(before[name], after[name]);

    if (!isEmpty(diff)) {
      changes[name] = diff;
    }
  }

  return { result, changes };
}

/** Resposta de uma gravação: a mensagem, o que mudou e, se houver, o resultado da regra. */
export function writeOutput(message: string, changes: Record<string, Changes>, extra: Record<string, unknown> = {}): ToolOutput {
  const total = Object.values(changes).reduce((sum, change) => sum + countChanges(change), 0);
  const shown = Object.fromEntries(Object.entries(changes).map(([name, change]) => [name, limitChanges(change)]));

  return {
    rows: total,
    payload: {
      ok: true,
      mensagem: message,
      ...extra,
      mudancas: total === 0 ? "nenhuma linha acompanhada mudou" : shown,
      lembrete: "Não há desfazer pelo MCP: para reverter, use a operação inversa com os valores de 'antes'.",
    },
  };
}

import { Decimal } from "@/core/decimal";
import { UseCaseError } from "@/core/use-case-error";
import { REDEMPTIONS_BY_CLASS, SUBCLASSES_BY_CLASS } from "@/modules/portfolio/domain/classification";
import { deriveCurrencyTargets } from "@/modules/portfolio/domain/currency-targets";
import { fixedIncomeTaxonomyTargets } from "@/modules/portfolio/domain/default-targets";
import { MAX_REBALANCE_TOLERANCE } from "@/modules/portfolio/domain/rebalance";
import { isGroupComplete, targetGroupKey } from "@/modules/portfolio/presentation/target-groups";

// Regras puras das metas de alocação (specs 054 e 140): percentuais, somas por grupo, moeda derivada e o que mudou.

/** Erro esperado das metas; a mensagem é a que o usuário vê. */
export class TargetPlanError extends UseCaseError {
  readonly code = "TARGET_PLAN";
}

const SUM_TOLERANCE = new Decimal("0.0001");

export type StoredTarget = { key: string; scope: string; primaryLabel: string; secondaryLabel: string | null; percentage: Decimal };
export type ActivePlan = { id: string; tolerancePercent: Decimal; periodStart: Date | null; targets: StoredTarget[] };
export type TargetPlanSubmission = {
  targets: { key: string; percent: string }[];
  tolerance: string;
  /** "AAAA-MM", null para a primeira competência, ausente para não mudar (spec 140). */
  periodStart?: string | null;
};
export type TargetPlanChange = {
  added: (StoredTarget & { fraction: Decimal })[];
  changed: (StoredTarget & { fraction: Decimal })[];
  tolerance: Decimal;
  periodStart: Date | null;
};

/**
 * Confere o envio contra o plano ativo e devolve o que gravar: metas de renda fixa da lista fixa que o plano ainda não
 * tem (como o prefixado), percentuais mudados, tolerância e início do período. A moeda sobre o total não é editada: vem
 * da moeda dentro de cada classe, ponderada pela meta da classe (spec 054).
 */
export function planTargetChange(active: ActivePlan, input: TargetPlanSubmission): TargetPlanChange {
  const submitted = new Map(input.targets.map((entry) => [entry.key, entry.percent]));
  const existingKeys = new Set(active.targets.map((target) => target.key));
  const added = fixedIncomeTaxonomyTargets(SUBCLASSES_BY_CLASS["Renda Fixa"], REDEMPTIONS_BY_CLASS["Renda Fixa"])
    .filter((target) => !existingKeys.has(target.key) && submitted.has(target.key))
    .map((target) => ({ ...target, percentage: new Decimal(0) }));
  const planTargets: StoredTarget[] = [...active.targets, ...added];

  if (submitted.size !== input.targets.length || submitted.size !== planTargets.length) {
    throw new TargetPlanError("As metas enviadas não correspondem às categorias do plano.");
  }

  const submittedTargets = planTargets.map((target) => {
    const raw = submitted.get(target.key);

    if (raw === undefined) {
      throw new TargetPlanError("As metas enviadas não correspondem às categorias do plano.");
    }

    return { ...target, fraction: parsePercent(raw).div(100) };
  });

  const derived = deriveCurrencyTargets(submittedTargets.map((target) => ({ ...target, fraction: target.fraction.toNumber() })));
  const parsed = submittedTargets.map((target) =>
    target.scope === "CURRENCY" ? { ...target, fraction: new Decimal(derived.get(target.primaryLabel) ?? 0).toDecimalPlaces(10) } : target,
  );

  const sums = new Map<string, Decimal>();
  for (const target of parsed) {
    // A soma da moeda calculada depende das outras metas, já conferidas.
    if (target.scope === "CURRENCY") {
      continue;
    }
    const group = targetGroupKey(target.scope, target.primaryLabel);
    sums.set(group, (sums.get(group) ?? new Decimal(0)).plus(target.fraction));
  }

  // Mesma regra da tela: um grupo que detalha uma classe sem meta pode ficar vazio (spec 140).
  const classPercent = (assetClass: string) =>
    parsed.filter((target) => target.scope === "ASSET_CLASS" && target.primaryLabel === assetClass).reduce((total, target) => total + target.fraction.toNumber() * 100, 0);
  const invalid = [...sums.entries()].filter(([group, total]) => !isGroupComplete(group, total.toNumber() * 100, classPercent, SUM_TOLERANCE.toNumber() * 100));

  if (invalid.length > 0) {
    throw new TargetPlanError(`${invalid.length === 1 ? "Um grupo não soma" : `${invalid.length} grupos não somam`} 100%. Ajuste antes de salvar.`);
  }

  const tolerance = parseTolerance(input.tolerance);
  const addedKeys = new Set(added.map((target) => target.key));
  const changed = parsed.filter((target) => !target.fraction.equals(target.percentage));
  const periodStart =
    input.periodStart === undefined ? active.periodStart : input.periodStart === null ? null : new Date(`${input.periodStart}-01T00:00:00Z`);
  const periodStartChanged = (periodStart?.getTime() ?? null) !== (active.periodStart?.getTime() ?? null);

  if (changed.length === 0 && tolerance.equals(active.tolerancePercent) && !periodStartChanged) {
    throw new TargetPlanError("Nada mudou nas metas.");
  }

  return {
    added: parsed.filter((target) => addedKeys.has(target.key)),
    changed: changed.filter((target) => !addedKeys.has(target.key)),
    tolerance,
    periodStart,
  };
}

export function parseTolerance(raw: string) {
  const value = parseTargetDecimal(raw);

  if (value === null || value.greaterThan(MAX_REBALANCE_TOLERANCE) || value.decimalPlaces() > 2) {
    throw new TargetPlanError(`Use uma tolerância entre 0 e ${MAX_REBALANCE_TOLERANCE} pontos, com até duas casas decimais.`);
  }

  return value;
}

export function parsePercent(raw: string) {
  const value = parseTargetDecimal(raw);

  if (value === null) {
    throw new TargetPlanError("Use apenas percentuais numéricos entre 0 e 100.");
  }

  if (value.greaterThan(100) || value.decimalPlaces() > 8) {
    throw new TargetPlanError("Use percentuais entre 0 e 100, com até oito casas decimais.");
  }

  return value;
}

function parseTargetDecimal(raw: string) {
  const trimmed = raw.trim().replace(/\s/g, "");
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  return /^\d+(?:\.\d+)?$/.test(normalized) ? new Decimal(normalized) : null;
}

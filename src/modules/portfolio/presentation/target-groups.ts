import type { AllocationGroupKey } from "@/modules/portfolio/domain/rebalance";

export const TARGET_SCOPES: { scope: AllocationGroupKey; title: string; description: string }[] = [
  { scope: "ASSET_CLASS", title: "Classe de ativos", description: "Sobre o patrimônio total." },
  {
    scope: "CURRENCY",
    title: "Moeda",
    description: "Sobre o patrimônio total, calculada pela moeda dentro de cada classe e pela meta de cada classe.",
  },
  { scope: "STRATEGY", title: "Estratégia", description: "Sobre o patrimônio total." },
  { scope: "CLASS_CURRENCY", title: "Moeda dentro de cada classe", description: "Cada classe soma 100%." },
  { scope: "FIXED_INCOME", title: "Renda fixa: subclasse × resgate", description: "Sobre o total de renda fixa." },
  { scope: "VARIABLE_INCOME", title: "Renda variável", description: "Sobre o total de renda variável." },
];

export function targetGroupKey(scope: string, primaryLabel: string) {
  return scope === "CLASS_CURRENCY" ? `${scope}:${primaryLabel}` : scope;
}

/** A classe que um grupo detalha: a renda fixa, a renda variável ou a classe da moeda dentro de cada classe. */
function classOfGroup(group: string) {
  if (group === "FIXED_INCOME") return "Renda Fixa";
  if (group === "VARIABLE_INCOME") return "Renda Variável";
  return group.startsWith("CLASS_CURRENCY:") ? group.slice("CLASS_CURRENCY:".length) : null;
}

/**
 * Um grupo vale com a soma em 100% ou, quando detalha uma classe sem meta (0% ou ausente), vazio: uma carteira
 * sem renda fixa não precisa distribuir 100% entre subclasses que não usa. Antes, o grupo da renda fixa a 0%
 * impedia salvar qualquer ajuste numa carteira assim (achado na spec 140). Percentuais de 0 a 100.
 */
export function isGroupComplete(
  group: string,
  sumPercent: number,
  classPercent: (assetClass: string) => number,
  epsilon: number,
) {
  if (Math.abs(sumPercent - 100) <= epsilon) return true;
  const assetClass = classOfGroup(group);
  return assetClass !== null && Math.abs(sumPercent) <= epsilon && Math.abs(classPercent(assetClass)) <= epsilon;
}

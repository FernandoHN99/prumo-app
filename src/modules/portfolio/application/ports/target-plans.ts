import type { Decimal } from "@/core/decimal";
import type { DefaultTarget } from "@/modules/portfolio/domain/default-targets";
import type { ActivePlan, StoredTarget } from "@/modules/portfolio/domain/target-plan-rules";

// Portas das metas de alocação (spec 142, F4b). Presas ao usuário da operação.

export interface TargetPlansRepository {
  findActive(): Promise<ActivePlan | null>;
  hasActive(): Promise<boolean>;
  /** Um plano padrão de cada vez (spec 048). */
  lockDefaults(): Promise<void>;
  addTargets(planId: string, targets: (StoredTarget & { fraction: Decimal })[]): Promise<void>;
  setPercentage(planId: string, key: string, fraction: Decimal): Promise<void>;
  updatePlan(planId: string, data: { tolerancePercent: Decimal; periodStart: Date | null }): Promise<{ id: string; name: string }>;
  createDefault(targets: DefaultTarget[]): Promise<void>;
}

/** As metas padrão saem das categorias da competência mais recente. */
export interface DefaultTargetsSource {
  build(): Promise<DefaultTarget[]>;
}

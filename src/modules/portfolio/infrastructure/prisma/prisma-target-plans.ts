import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { Decimal } from "@/core/decimal";
import { Decimal as DecimalValue } from "@/core/decimal";
import type { UnitOfWork } from "@/core/unit-of-work";
import { DEFAULT_TARGETS_LOCK_KEY } from "@/lib/advisory-locks";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import type { TargetPlansRepository } from "@/modules/portfolio/application/ports/target-plans";
import { DEFAULT_TARGET_PLAN_NAME, type DefaultTarget } from "@/modules/portfolio/domain/default-targets";
import { DEFAULT_REBALANCE_TOLERANCE } from "@/modules/portfolio/domain/rebalance";
import type { StoredTarget } from "@/modules/portfolio/domain/target-plan-rules";

// Adaptador do Prisma das metas de alocação (spec 142, F4b). O cliente está preso ao usuário.

type Transaction = Prisma.TransactionClient;

export class PrismaTargetPlansRepository implements TargetPlansRepository {
  constructor(private readonly db: Transaction) {}

  findActive() {
    return this.db.targetPlan.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        tolerancePercent: true,
        periodStart: true,
        targets: { select: { key: true, scope: true, primaryLabel: true, secondaryLabel: true, percentage: true } },
      },
    });
  }

  async hasActive() {
    return (await this.db.targetPlan.findFirst({ where: { isActive: true }, select: { id: true } })) !== null;
  }

  async lockDefaults() {
    await this.db.$executeRaw`SELECT pg_advisory_xact_lock(${DEFAULT_TARGETS_LOCK_KEY})`;
  }

  async addTargets(planId: string, targets: (StoredTarget & { fraction: Decimal })[]) {
    await this.db.allocationTarget.createMany({
      data: targets.map((target) => ({
        userId: SCOPED_USER,
        planId,
        key: target.key,
        scope: target.scope as Prisma.AllocationTargetCreateManyInput["scope"],
        primaryLabel: target.primaryLabel,
        secondaryLabel: target.secondaryLabel,
        percentage: target.fraction,
      })),
    });
  }

  async setPercentage(planId: string, key: string, fraction: Decimal) {
    await this.db.allocationTarget.updateMany({ where: { planId, key }, data: { percentage: fraction } });
  }

  updatePlan(planId: string, data: { tolerancePercent: Decimal; periodStart: Date | null }) {
    return this.db.targetPlan.update({ where: { id: planId }, data, select: { id: true, name: true } });
  }

  async createDefault(targets: DefaultTarget[]) {
    const plan = await this.db.targetPlan.create({
      data: { userId: SCOPED_USER, name: DEFAULT_TARGET_PLAN_NAME, isActive: true, tolerancePercent: DEFAULT_REBALANCE_TOLERANCE },
      select: { id: true },
    });

    await this.db.allocationTarget.createMany({
      data: targets.map((target) => ({
        userId: SCOPED_USER,
        planId: plan.id,
        key: target.key,
        scope: target.scope,
        primaryLabel: target.primaryLabel,
        secondaryLabel: target.secondaryLabel,
        percentage: new DecimalValue(target.percent).div(100),
      })),
    });
  }
}

export class PrismaTargetPlansUnitOfWork implements UnitOfWork<TargetPlansRepository> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (repositories: TargetPlansRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaTargetPlansRepository(transaction)));
  }
}

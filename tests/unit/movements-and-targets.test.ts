import assert from "node:assert/strict";
import { test } from "node:test";

import { Decimal } from "@/core/decimal";
import type { TargetPlansRepository } from "@/modules/portfolio/application/ports/target-plans";
import { EnsureDefaultTargetPlanUseCase, SaveTargetPlanUseCase } from "@/modules/portfolio/application/use-cases/targets/target-plans";
import { planAssetAttributes, type AssetCurrent } from "@/modules/portfolio/domain/asset-attributes";
import { isAutomatic, parseMovementValues, parseOccurredOn, positionQuantity, positionTotal } from "@/modules/portfolio/domain/movement-rules";
import { planTargetChange, type ActivePlan } from "@/modules/portfolio/domain/target-plan-rules";

// Spec 142, F4b: regras puras das movimentações, dos atributos do ativo e das metas, e os casos de uso das metas com
// um repositório em memória.

const NOW = new Date("2026-12-16T15:00:00Z");
const DEC = new Date("2026-12-01T00:00:00Z");
const d = (value: string | number) => new Decimal(value);

test("movimentação: dia dentro da competência e nunca no futuro", () => {
  assert.equal(parseOccurredOn("2026-12-10", DEC, NOW).toISOString().slice(0, 10), "2026-12-10");
  assert.throws(() => parseOccurredOn("2026-11-30", DEC, NOW), /dentro da competência/);
  assert.throws(() => parseOccurredOn("2026-12-17", DEC, NOW), /no futuro/);
  assert.throws(() => parseOccurredOn("2026-12-32", DEC, NOW), /dia válido/);
});

test("movimentação: no cotado, quantidade × preço fecha com o valor; no saldo, a quantidade é o valor", () => {
  const quoted = { asset: { quoteSymbol: "VOO" } };
  const base = { positionId: "p", occurredOn: "2026-12-10", unitPriceBrl: null, note: "  nota  " };
  const sale = parseMovementValues(quoted, DEC, "WITHDRAWAL", { ...base, kind: "WITHDRAWAL", quantity: "2", amountBrl: "101" }, NOW);
  assert.deepEqual([sale.quantity.toString(), sale.unitPriceBrl?.toString(), sale.note], ["2", "50.5", "nota"]);
  assert.throws(
    () => parseMovementValues(quoted, DEC, "CONTRIBUTION", { ...base, kind: "CONTRIBUTION", quantity: "2", unitPriceBrl: "10", amountBrl: "100" }, NOW),
    /não fecham/,
  );
  // Dividendo: rendimento sem quantidade num cotado.
  const dividend = parseMovementValues(quoted, DEC, "INCOME", { ...base, kind: "INCOME", quantity: null, amountBrl: "7,50" }, NOW);
  assert.deepEqual([dividend.quantity.toString(), dividend.unitPriceBrl], ["0", null]);
  const cash = parseMovementValues({ asset: { quoteSymbol: null } }, DEC, "CONTRIBUTION", { ...base, kind: "CONTRIBUTION", quantity: null, amountBrl: "300" }, NOW);
  assert.equal(cash.quantity.toString(), "300");
});

test("posição: base mais movimentos; retirada e acerto negativo tiram; total pelo preço do mês", () => {
  const quantity = positionQuantity({
    openingQuantity: d(1000),
    calculatedIncomeBrl: d("12.345"),
    quoted: false,
    transactions: [
      { kind: "CONTRIBUTION", quantity: d(200), amountBrl: d(200) },
      { kind: "WITHDRAWAL", quantity: d(50), amountBrl: d(50) },
      { kind: "INCOME", quantity: d(10), amountBrl: d(-10) },
    ],
  });
  assert.equal(quantity.toString(), "1152.35");
  assert.equal(positionTotal(d(3), d("10.555"), true).toString(), "31.67");
  assert.throws(() => positionTotal(d(3), null, true), /sem preço/);
  assert.equal(isAutomatic({ calculationStartDate: DEC, asset: { autoIncome: true, quoteSymbol: null } }), true);
  assert.equal(isAutomatic({ calculationStartDate: null, asset: { autoIncome: true, quoteSymbol: null } }), false);
});

const asset: AssetCurrent = {
  id: "a",
  name: "CDB Banco",
  normalizedKey: "private:banco:cdb banco",
  liquidity: null,
  maturityDate: null,
  cashAccount: false,
  autoIncome: false,
  assetType: "fixed-income",
  quoteSymbol: null,
  baseCurrency: "BRL",
};

test("ativo: nada mudou devolve nulo; nome e vencimento novos mudam a chave", () => {
  assert.equal(planAssetAttributes(asset, { name: "CDB Banco", liquidity: null, maturityDate: null }), null);
  const plan = planAssetAttributes(asset, { name: "CDB Novo", liquidity: "D+0", maturityDate: "2028-01-15" });
  assert.equal(plan?.data.normalizedKey, "private:banco:cdb-novo:2028-01-15");
  assert.equal(plan?.previous.name, "CDB Banco");
  assert.throws(() => planAssetAttributes({ ...asset, quoteSymbol: "VOO" }, { name: "VOO", liquidity: null, maturityDate: "2028-01-15" }), /cotados não têm vencimento/);
  assert.throws(() => planAssetAttributes(asset, { name: "", liquidity: null, maturityDate: null }), /Informe um nome/);
});

const plan = (): ActivePlan => ({
  id: "plan",
  tolerancePercent: d(3),
  periodStart: null,
  targets: [
    { key: "class:caixa", scope: "ASSET_CLASS", primaryLabel: "Caixa", secondaryLabel: null, percentage: d("0.4") },
    { key: "class:rv", scope: "ASSET_CLASS", primaryLabel: "Renda Variável", secondaryLabel: null, percentage: d("0.6") },
  ],
});

test("metas: soma por grupo, nada mudou, tolerância", () => {
  const same = [{ key: "class:caixa", percent: "40" }, { key: "class:rv", percent: "60" }];
  assert.throws(() => planTargetChange(plan(), { targets: same, tolerance: "3" }), /Nada mudou/);
  assert.throws(() => planTargetChange(plan(), { targets: [{ key: "class:caixa", percent: "50" }, { key: "class:rv", percent: "60" }], tolerance: "3" }), /não soma/);
  assert.throws(() => planTargetChange(plan(), { targets: same, tolerance: "abc" }), /tolerância/);
  const change = planTargetChange(plan(), { targets: [{ key: "class:caixa", percent: "30" }, { key: "class:rv", percent: "70" }], tolerance: "2,5" });
  assert.deepEqual(change.changed.map((target) => [target.key, target.fraction.toString()]), [["class:caixa", "0.3"], ["class:rv", "0.7"]]);
  assert.equal(change.tolerance.toString(), "2.5");
});

class MemoryPlans implements TargetPlansRepository {
  active: ActivePlan | null = null;
  created = 0;
  async findActive() {
    return this.active;
  }
  async hasActive() {
    return this.active !== null;
  }
  async lockDefaults() {}
  async addTargets() {}
  async setPercentage(_planId: string, key: string, fraction: Decimal) {
    this.active!.targets.find((target) => target.key === key)!.percentage = fraction;
  }
  async updatePlan(planId: string, data: { tolerancePercent: Decimal; periodStart: Date | null }) {
    Object.assign(this.active!, data);
    return { id: planId, name: "Metas" };
  }
  async createDefault() {
    this.created += 1;
    this.active = plan();
  }
}

test("metas: casos de uso salvam no lugar e criam o padrão uma vez", async () => {
  const plans = new MemoryPlans();
  const unitOfWork = { run: <T>(work: (repositories: TargetPlansRepository) => Promise<T>) => work(plans) };
  const save = new SaveTargetPlanUseCase(unitOfWork);

  const none = await save.execute({ targets: [], tolerance: "3" });
  assert.ok(none.isLeft());
  assert.match(none.value.message, /Não existe um plano/);

  const ensure = new EnsureDefaultTargetPlanUseCase(unitOfWork, { build: async () => [{ key: "class:caixa", scope: "ASSET_CLASS", primaryLabel: "Caixa", secondaryLabel: null, percent: 100 }] });
  assert.deepEqual((await ensure.execute()).value, "created");
  assert.deepEqual((await ensure.execute()).value, "existing");
  assert.equal(plans.created, 1);

  const saved = await save.execute({ targets: [{ key: "class:caixa", percent: "30" }, { key: "class:rv", percent: "70" }], tolerance: "3" });
  assert.ok(saved.isRight());
  assert.equal(plans.active?.targets[0].percentage.toString(), "0.3");

  const empty = new EnsureDefaultTargetPlanUseCase({ run: <T>(work: (repositories: TargetPlansRepository) => Promise<T>) => work(new MemoryPlans()) }, { build: async () => [] });
  assert.deepEqual((await empty.execute()).value, "no-positions");
});

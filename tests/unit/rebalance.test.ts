import assert from "node:assert/strict";
import { test } from "node:test";

import { buildAllocationGroups, type AllocationAggregates } from "@/modules/portfolio/domain/rebalance";

// Comprar o valor indicado numa subcategoria precisa equilibrá-la, mesmo com a
// classe-mãe longe da meta: o ideal da subcategoria parte do ideal da classe.
const targets = [
  { scope: "ASSET_CLASS" as const, primaryLabel: "Renda Fixa", secondaryLabel: null, fraction: 0.5 },
  { scope: "ASSET_CLASS" as const, primaryLabel: "Caixa", secondaryLabel: null, fraction: 0.5 },
  { scope: "FIXED_INCOME" as const, primaryLabel: "Pós-fixado", secondaryLabel: "Curto", fraction: 0.3 },
  { scope: "FIXED_INCOME" as const, primaryLabel: "IPCA", secondaryLabel: "Longo", fraction: 0.7 },
];

function aggregates(curto: number, longo: number, caixa: number): AllocationAggregates {
  const rendaFixa = curto + longo;
  return {
    totalBrl: rendaFixa + caixa,
    unclassifiedBrl: 0,
    assetClass: [
      { label: "Renda Fixa", value: rendaFixa },
      { label: "Caixa", value: caixa },
    ],
    currency: [],
    strategy: [],
    classCurrency: [],
    fixedIncome: [
      { primary: "Pós-fixado", secondary: "Curto", value: curto },
      { primary: "IPCA", secondary: "Longo", value: longo },
    ],
    variableIncome: [],
  };
}

const fixedIncomeRow = (groups: ReturnType<typeof buildAllocationGroups>, label: string) =>
  groups.find((group) => group.key === "FIXED_INCOME")!.rows.find((row) => row.label === label)!;

test("comprar o valor indicado numa subcategoria a deixa equilibrada", () => {
  // Renda fixa de 20.000 num total de 100.000 (ideal 50.000): curto ideal 15.000.
  const before = fixedIncomeRow(buildAllocationGroups(aggregates(2_000, 18_000, 80_000), targets, 2), "Pós-fixado · Curto");
  assert.equal(before.direction, "BUY");
  assert.equal(Math.round(before.differenceBrl!), -13_000);

  // O dinheiro sai do caixa: o total não muda.
  const after = fixedIncomeRow(buildAllocationGroups(aggregates(15_000, 18_000, 67_000), targets, 2), "Pós-fixado · Curto");
  assert.equal(after.direction, "BALANCED");
  assert.equal(Math.round(after.differenceBrl!), 0);
});

test("a diferença acima da tolerância mantém o rótulo pelo sinal em R$", () => {
  const row = fixedIncomeRow(buildAllocationGroups(aggregates(30_000, 18_000, 52_000), targets, 2), "Pós-fixado · Curto");
  assert.equal(row.direction, "SELL");
  assert.ok(row.differenceBrl! > 0);
});

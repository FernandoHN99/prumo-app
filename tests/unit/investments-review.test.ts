import "../support/env";

import assert from "node:assert/strict";
import { test } from "node:test";

import { Prisma } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import { allocationForMcp, overviewForMcp } from "@/modules/mcp/application/investment-views";
import { buildTableRegistry, readNullableFields, readRuntimeModels } from "@/modules/mcp/application/tables";
import { buildWhere, type ColumnInfo } from "@/modules/mcp/domain/query";
import type { AllocationOverview } from "@/modules/portfolio/application/get-allocation-overview";
import type { OverviewData } from "@/modules/portfolio/application/get-overview-data";
import { decodeUndo, encodeUndo } from "@/modules/portfolio/application/undo-store";
import { calendarDay, currentReferenceMonth, toDateKey } from "@/modules/quotes/domain/calendar";

// Spec 117: as regras puras das correções da revisão de Investimentos. O que precisa do banco (trava,
// desfazer, CHECK) está em tests/integration/investments-review.test.ts.

// --- O dia e o mês de negócio são os de São Paulo ----------------------------------

test("calendário: o dia e o mês corrente são os de São Paulo, não os do processo", () => {
  // 22h30 de 30/11 em Brasília já é 1º/12 em UTC: o mês continua novembro.
  const lateNight = new Date("2026-12-01T01:30:00Z");
  assert.equal(toDateKey(calendarDay(lateNight)), "2026-11-30");
  assert.equal(toDateKey(currentReferenceMonth(lateNight)), "2026-11-01");

  // Meia-noite de Brasília (03h UTC) vira o dia; um segundo antes ainda é o dia anterior.
  assert.equal(toDateKey(calendarDay(new Date("2026-11-30T03:00:00Z"))), "2026-11-30");
  assert.equal(toDateKey(calendarDay(new Date("2026-11-30T02:59:59Z"))), "2026-11-29");

  // Virada de ano e de mês.
  assert.equal(toDateKey(currentReferenceMonth(new Date("2027-01-01T02:59:59Z"))), "2026-12-01");
  assert.equal(toDateKey(currentReferenceMonth(new Date("2027-01-01T03:00:00Z"))), "2027-01-01");
});

// --- `diferente` não esconde linhas sem valor --------------------------------------

const columns = new Map<string, ColumnInfo>([
  ["strategy", { name: "strategy", type: "texto", nullable: true }],
  ["name", { name: "name", type: "texto" }],
]);

test("diferente: em coluna anulável inclui as linhas nulas; em coluna obrigatória fica como estava", () => {
  assert.deepEqual(buildWhere(columns, [{ coluna: "strategy", operador: "diferente", valor: "Crescimento" }]), {
    AND: [{ OR: [{ strategy: { not: "Crescimento" } }, { strategy: { equals: null } }] }],
  });
  assert.deepEqual(buildWhere(columns, [{ coluna: "name", operador: "diferente", valor: "x" }]), { AND: [{ name: { not: "x" } }] });
});

test("anulabilidade das colunas vem do texto do esquema embutido no cliente do Prisma", () => {
  const fake = {
    _engineConfig: {
      inlineSchema: [
        "model Position {",
        "  id       String  @id",
        "  strategy String?",
        "  total    Decimal @db.Decimal(24, 2)",
        "  note     String? @map(\"note_x\")",
        "  tags     String[]",
        "  owner    User?   @relation(fields: [id], references: [id])",
        "}",
        "model Other {",
        "  label String?",
        "}",
      ].join("\n"),
    },
  };
  const found = readNullableFields(fake as never);
  assert.deepEqual([...found.get("Position")!].sort(), ["note", "owner", "strategy"]);
  assert.deepEqual([...found.get("Other")!], ["label"]);
  assert.equal(readNullableFields({} as never).size, 0, "sem o texto, nenhuma coluna é opcional");
});

const prisma = getPrismaClient();

test("o cliente do Prisma entrega o esquema: Position.strategy é opcional e totalBrl não", { skip: prisma === null }, () => {
  const registry = buildTableRegistry(readRuntimeModels(prisma!), readNullableFields(prisma!));
  const positions = registry.find((table) => table.name === "positions")!;
  assert.equal(positions.columnMap.get("strategy")?.nullable, true);
  assert.equal(positions.columnMap.get("totalBrl")?.nullable, false);
  assert.equal(positions.columnMap.get("id")?.nullable, false);
});

// --- A entrada do desfazer volta com os mesmos tipos -------------------------------

test("desfazer: Decimal e Date sobrevivem ao JSON, em qualquer nível, e o resto fica como está", () => {
  const entry = {
    kind: "restore",
    monthId: "m1",
    snapshot: {
      positions: [
        {
          id: "p1",
          quantity: new Prisma.Decimal("1234.123456789012"),
          calculationStartDate: new Date("2026-11-01T00:00:00.000Z"),
          unitPriceBrl: null,
          allocations: [{ weight: new Prisma.Decimal("0.3333333333"), ratePercent: null }],
        },
      ],
    },
    assets: undefined,
    fingerprint: "abc",
  };
  const stored = JSON.parse(JSON.stringify(encodeUndo(entry)));
  const back = decodeUndo(stored) as typeof entry;

  assert.ok(Prisma.Decimal.isDecimal(back.snapshot.positions[0].quantity));
  assert.equal(back.snapshot.positions[0].quantity.toString(), "1234.123456789012");
  assert.ok(back.snapshot.positions[0].calculationStartDate instanceof Date);
  assert.equal(back.snapshot.positions[0].calculationStartDate.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(back.snapshot.positions[0].unitPriceBrl, null);
  assert.equal(back.snapshot.positions[0].allocations[0].weight.toString(), "0.3333333333");
  assert.equal(back.kind, "restore");
  assert.equal("assets" in back, false, "o que é undefined não vai para o JSON");
});

// --- Dinheiro do MCP: texto com duas casas, nunca número ----------------------------

function overviewFixture(): OverviewData {
  return {
    referenceDate: new Date("2026-11-01T00:00:00.000Z"),
    monthStatus: "DRAFT",
    totalBrl: 1234.5600000000001,
    totalUsd: 228.62222,
    usdRate: 5.4,
    btcRate: null,
    changeBrl: 0.30000000000000004,
    changePercent: 1.25,
    previousMonth: new Date("2026-10-01T00:00:00.000Z"),
    previousComparedMonth: new Date("2026-10-01T00:00:00.000Z"),
    previousMissing: false,
    change12mBrl: null,
    change12mPercent: null,
    yearAgoMonth: new Date("2025-11-01T00:00:00.000Z"),
    yearAgoComparedMonth: null,
    yearAgoMissing: false,
    periodStart: new Date("2023-10-01T00:00:00.000Z"),
    beforePeriodStart: false,
    changeSinceStartBrl: 1000.005,
    changeSinceStartPercent: 80,
    positionCount: 2,
    institutionCount: 1,
    offTargetTolerance: 2,
    history: [
      {
        month: "2026-10",
        date: new Date("2026-10-01T00:00:00.000Z"),
        totalBrl: 1234.26,
        byClass: { "Renda Fixa": 1000.1, Caixa: 234.16 },
        byCurrency: { BRL: 1234.26 },
      },
    ],
    returns: [{ month: "2026-10", fromMonth: "2026-09", spanMonths: 1, factor: 1.01, gainBrl: 12.340000000000002 }],
    periodReturns: {
      month: { percent: 1, gainBrl: 12.340000000000002, fromMonth: "2026-10", approximate: false, missingMonths: 0 },
      year: null,
      all: null,
    },
    byType: [{ label: "Caixa", valueBrl: 234.16, share: 18.97 }],
    rebalanceGroups: [
      {
        key: "ASSET_CLASS",
        title: "Classe de ativos",
        description: "Percentual sobre o patrimônio total da competência.",
        rows: [
          {
            key: "Renda Fixa",
            label: "Renda Fixa",
            currentBrl: 1000.1,
            currentShare: 81,
            targetShare: 70,
            targetBrl: 864.19200000000001,
            differenceShare: 11,
            differenceBrl: 135.90799999999999,
            direction: "SELL",
          },
          { key: "Sem", label: "Sem", currentBrl: 5, currentShare: 1, targetShare: null, targetBrl: null, differenceShare: null, differenceBrl: null, direction: null },
        ],
      },
    ],
    fixedIncomeDuration: { durations: ["Curto"], rows: [{ subclass: "Pós-fixado", current: { Curto: 100 }, target: { Curto: 100 } }], hasCurrent: true, hasTarget: true },
    classLabels: ["Renda Fixa", "Caixa"],
    currencyLabels: ["BRL"],
  };
}

/** Caminhos de campos de dinheiro (nome terminado em Brl ou Usd, ou `value`) que continuam números. */
function moneyNumbers(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => moneyNumbers(item, `${path}[${index}]`));
  }

  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    return Object.entries(value).flatMap(([key, entry]) => {
      const here = path ? `${path}.${key}` : key;
      return typeof entry === "number" && /(Brl|Usd)$|^value$/.test(key) ? [here] : moneyNumbers(entry, here);
    });
  }

  return [];
}

test("visão geral no MCP: todo valor em reais vai como texto com duas casas, sem ruído de ponto flutuante", () => {
  const out = overviewForMcp(overviewFixture());

  assert.equal(out.totalBrl, "1234.56");
  assert.equal(out.totalUsd, "228.62");
  assert.equal(out.changeBrl, "0.30", "0,1 + 0,2 não vira 0.30000000000000004");
  assert.equal(out.change12mBrl, null);
  assert.equal(out.changeSinceStartBrl, "1000.01");
  assert.equal(out.usdRate, "5.4", "a cotação não é arredondada para centavos");
  assert.equal(out.btcRate, null);
  assert.deepEqual(out.history[0].byClass, { "Renda Fixa": "1000.10", Caixa: "234.16" });
  assert.equal(out.byType[0].valueBrl, "234.16");
  assert.equal(out.rebalanceGroups[0].rows[0].targetBrl, "864.19");
  assert.equal(out.rebalanceGroups[0].rows[0].differenceBrl, "135.91");
  assert.equal(out.rebalanceGroups[0].rows[1].targetBrl, null);
  // Percentuais e contagens seguem números.
  assert.equal(out.changePercent, 1.25);
  assert.equal(out.positionCount, 2);
  assert.equal(out.rebalanceGroups[0].rows[0].currentShare, 81);
  assert.deepEqual(moneyNumbers(out), []);
});

test("alocação no MCP: valores em reais como texto; metas e percentuais continuam números", () => {
  const data: AllocationOverview = {
    referenceDate: new Date("2026-11-01T00:00:00.000Z"),
    monthStatus: "DRAFT",
    totalBrl: 1234.5600000000001,
    hasTargetPlan: true,
    unclassifiedBrl: 0,
    unclassifiedShare: 0,
    aggregates: {
      totalBrl: 1234.5600000000001,
      unclassifiedBrl: 0,
      assetClass: [{ label: "Renda Fixa", value: 1000.1 }],
      currency: [{ label: "BRL", value: 1234.56 }],
      strategy: [{ label: "Sem classificação", value: 1234.56 }],
      classCurrency: [{ primary: "Renda Fixa", secondary: "BRL", value: 1000.1 }],
      fixedIncome: [{ primary: "Pós-fixado", secondary: "Curto", value: 500.05 }],
      variableIncome: [{ primary: "Ações", secondary: null, value: 0.1 + 0.2 }],
    },
    targets: [{ scope: "ASSET_CLASS", primaryLabel: "Renda Fixa", secondaryLabel: null, fraction: 0.7 }],
    tolerance: 2,
    groups: [],
  };
  const out = allocationForMcp(data);

  assert.equal(out.totalBrl, "1234.56");
  assert.equal(out.unclassifiedBrl, "0.00");
  assert.deepEqual(out.aggregates.assetClass, [{ label: "Renda Fixa", value: "1000.10" }]);
  assert.deepEqual(out.aggregates.variableIncome, [{ primary: "Ações", secondary: null, value: "0.30" }]);
  assert.equal(out.targets[0].fraction, 0.7);
  assert.equal(out.tolerance, 2);
  assert.deepEqual(moneyNumbers(out), []);
});

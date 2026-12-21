import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildRateLookup,
  computeUsdPerformance,
  resolveUsdEntry,
  resolveUsdMovements,
  usdEntryWarnings,
  type UsdTransaction,
} from "@/modules/portfolio/domain/usd-performance";

// Spec 113: rendimento em dólar das posições em USD, com os números reais do
// ARGT (recibos do Inter) e as regras do preenchimento manual.

const tx = (overrides: Partial<UsdTransaction> & Pick<UsdTransaction, "kind" | "occurredOn" | "quantity" | "amountBrl">): UsdTransaction => ({
  amountUsd: null,
  exchangeRateBrl: null,
  amountUsdSource: null,
  ...overrides,
});

const noRate = () => null;

test("ARGT: custo, venda e ganho realizado em US$ batem com o Inter (62,07)", () => {
  const movements = resolveUsdMovements(
    [
      tx({ kind: "CONTRIBUTION", occurredOn: "2024-12-23", quantity: 6, amountBrl: 3096.99, amountUsd: 501.13, amountUsdSource: "INFORMED" }),
      tx({ kind: "CONTRIBUTION", occurredOn: "2025-01-10", quantity: 0.09534, amountBrl: 44.11, amountUsd: 7.23, amountUsdSource: "INFORMED" }),
      tx({ kind: "WITHDRAWAL", occurredOn: "2026-04-17", quantity: 6.09534, amountBrl: 2834.75, amountUsd: 570.43, amountUsdSource: "INFORMED" }),
    ],
    noRate,
  );
  const result = computeUsdPerformance({
    movements,
    valueBrl: 0,
    rate: 5.7,
    appliedBrl: 0,
    gainBrl: -306.35,
    realizedBrl: -306.35,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.performance.realizedUsd, 62.07);
  assert.equal(result.performance.costUsd, 0);
  assert.equal(result.performance.assetGainUsd, 0);
  assert.equal(result.performance.hasRealized, true);
  // Ganho em US$ x câmbio da venda (570,43 → 4,9695) = 308,46; o resto do prejuízo em R$ é o dólar.
  assert.equal(result.performance.fxRealizedBrl, -614.81);
  assert.equal(result.performance.approximate, false);
});

test("posição em aberto: rendimento do ativo em US$ e efeito cambial em R$", () => {
  // Duas compras de US$ 1.000 a 5,00 e 5,50; 20 cotas; hoje 25 cotas... usa 20 cotas a US$ 55.
  const movements = resolveUsdMovements(
    [
      tx({ kind: "CONTRIBUTION", occurredOn: "2026-01-10", quantity: 10, amountBrl: 5000, amountUsd: 1000, amountUsdSource: "INFORMED" }),
      tx({ kind: "CONTRIBUTION", occurredOn: "2026-02-10", quantity: 10, amountBrl: 5500, amountUsd: 1000, amountUsdSource: "INFORMED" }),
    ],
    noRate,
  );
  const rate = 6;
  const valueBrl = 20 * 55 * rate; // US$ 1.100 → R$ 6.600... 20 cotas a US$ 55 = US$ 1.100? não: 20 x 55 = 1100
  const result = computeUsdPerformance({
    movements,
    valueBrl,
    rate,
    appliedBrl: 10500,
    gainBrl: valueBrl - 10500,
    realizedBrl: 0,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  const p = result.performance;
  assert.equal(p.costUsd, 2000);
  assert.equal(p.valueUsd, 1100);
  assert.equal(p.assetGainUsd, -900);
  assert.equal(p.averageRate, 5.25);
  // Total em R$ = 6.600 - 10.500 = -3.900; ativo = -900 x 6 = -5.400; o dólar compensou +1.500.
  assert.equal(p.totalGainBrl, -3900);
  assert.equal(p.fxOpenBrl, 1500);
  assert.equal(p.hasRealized, false);
});

test("venda parcial baixa o custo em US$ pelo custo médio", () => {
  const movements = resolveUsdMovements(
    [
      tx({ kind: "CONTRIBUTION", occurredOn: "2026-01-10", quantity: 10, amountBrl: 5000, amountUsd: 1000, amountUsdSource: "INFORMED" }),
      tx({ kind: "WITHDRAWAL", occurredOn: "2026-02-10", quantity: 4, amountBrl: 2400, amountUsd: 480, amountUsdSource: "INFORMED" }),
    ],
    noRate,
  );
  const result = computeUsdPerformance({
    movements,
    valueBrl: 6 * 110 * 5,
    rate: 5,
    appliedBrl: 3000,
    gainBrl: 6 * 110 * 5 - 3000 + 400,
    realizedBrl: 400,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.performance.costUsd, 600);
  // Vendeu 4 de 10 cotas: custo tirado US$ 400; ganho US$ 80.
  assert.equal(result.performance.realizedUsd, 80);
  assert.equal(result.performance.assetGainUsd, 60);
});

test("sem US$ gravado, estima pelo câmbio da data e marca como aproximado", () => {
  const rateAt = buildRateLookup([{ day: "2025-09-09", rate: 5.5 }]);
  const movements = resolveUsdMovements(
    [tx({ kind: "OPENING", occurredOn: "2025-09-09", quantity: 10, amountBrl: 5500 })],
    rateAt,
  );

  assert.equal(movements[0].amountUsd, 1000);
  assert.equal(movements[0].estimated, true);

  const result = computeUsdPerformance({ movements, valueBrl: 6000, rate: 6, appliedBrl: 5500, gainBrl: 500, realizedBrl: 0 });
  assert.equal(result.ok && result.performance.approximate, true);
});

test("sem US$ nem câmbio da data, a trilha não inventa: custo em US$ indisponível", () => {
  const movements = resolveUsdMovements([tx({ kind: "OPENING", occurredOn: "2025-09-09", quantity: 10, amountBrl: 5500 })], noRate);
  const result = computeUsdPerformance({ movements, valueBrl: 6000, rate: 6, appliedBrl: 5500, gainBrl: 500, realizedBrl: 0 });

  assert.deepEqual(result, { ok: false, reason: "missing-usd" });
});

test("o câmbio da data vale até 7 dias para trás e nunca olha para a frente", () => {
  const rateAt = buildRateLookup([
    { day: "2026-02-02", rate: 5.2587 },
    { day: "2026-02-20", rate: 5.3 },
  ]);

  assert.equal(rateAt("2026-02-02"), 5.2587);
  assert.equal(rateAt("2026-02-07"), 5.2587);
  assert.equal(rateAt("2026-02-12"), null);
  assert.equal(rateAt("2026-02-01"), null);
});

test("preenchimento: US$ e R$ informados calculam o câmbio (informado)", () => {
  const result = resolveUsdEntry({ amountUsd: 570.43, amountBrl: 2834.75, occurredOn: "2026-04-17", quantity: 6.09534 }, noRate);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.exchangeRateBrl, 4.9694967);
  assert.equal(result.amountUsdSource, "INFORMED");
  assert.equal(result.exchangeRateSource, "INFORMED");
});

test("preenchimento: só US$ usa o câmbio da data e marca o câmbio como estimado", () => {
  const rateAt = buildRateLookup([{ day: "2026-06-09", rate: 5.1693 }]);
  const result = resolveUsdEntry({ amountUsd: 500, occurredOn: "2026-06-09", quantity: 0.75 }, rateAt);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.amountBrl, 2584.65);
  assert.equal(result.amountUsdSource, "INFORMED");
  assert.equal(result.exchangeRateSource, "ESTIMATED");
});

test("preenchimento: só R$ estima o US$ (aproximado) e sem câmbio pede o dado", () => {
  const rateAt = buildRateLookup([{ day: "2026-06-09", rate: 5 }]);
  const estimated = resolveUsdEntry({ amountBrl: 1000, occurredOn: "2026-06-09", quantity: 1 }, rateAt);

  assert.equal(estimated.ok && estimated.amountUsd, 200);
  assert.equal(estimated.ok && estimated.amountUsdSource, "ESTIMATED");

  const missing = resolveUsdEntry({ amountUsd: 100, occurredOn: "2024-01-05", quantity: 1 }, noRate);
  assert.equal(missing.ok, false);
});

test("avisos: câmbio longe do diário e preço por cota fora da cotação, sem bloquear", () => {
  const rateAt = buildRateLookup([{ day: "2026-06-09", rate: 5 }]);
  const warnings = usdEntryWarnings({
    entry: { amountUsd: 100, exchangeRateBrl: 6 },
    rateAt,
    occurredOn: "2026-06-09",
    quantity: 10,
    referencePriceUsd: 20,
  });

  assert.equal(warnings.length, 2);
  assert.equal(
    usdEntryWarnings({ entry: { amountUsd: 200, exchangeRateBrl: 5.05 }, rateAt, occurredOn: "2026-06-09", quantity: 10, referencePriceUsd: 20 }).length,
    0,
  );
});

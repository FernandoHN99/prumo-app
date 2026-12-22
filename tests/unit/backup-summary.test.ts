import assert from "node:assert/strict";
import { test } from "node:test";

import { describeRestored, summarizePreview } from "@/modules/backup/ui/backup-summary";

// Spec 112: o diálogo do backup único mostra, para cada área do arquivo, a mesma
// tabela "Hoje × No backup" dos diálogos antigos, a partir do resumo que cada
// rota devolve. Aqui se confere só essa normalização.

test("Investimentos mostra as tabelas com rótulo e o intervalo de competências", () => {
  const summary = summarizePreview("investments", {
    exportedAt: "2026-11-16T10:00:00.000Z",
    version: 5,
    firstMonth: "2024-01",
    lastMonth: "2026-09",
    file: { positions: 1234, portfolioMonths: 33, institutions: 4, accounts: 9 },
    current: { positions: 12, portfolioMonths: 2, institutions: 4, accounts: 9 },
  });

  assert.equal(summary.exportedAt, "2026-11-16T10:00:00.000Z");
  assert.equal(summary.range, "de Jan/24 a Set/26");
  const positions = summary.rows.find((row) => row.label === "Posições");
  assert.deepEqual(positions, { table: "positions", label: "Posições", current: "12", file: "1.234" });
  // As tabelas auxiliares (contas, importações) não têm rótulo e ficam fora do resumo.
  assert.ok(summary.rows.every((row) => row.label !== "accounts"));
  assert.equal(summary.warnings.length, 0);
});

test("Gastos familiares acrescenta o saldo pendente do arquivo", () => {
  const summary = summarizePreview("familyExpenses", {
    exportedAt: "2026-11-16T10:00:00.000Z",
    version: 1,
    firstCompetence: "2026-01",
    lastCompetence: "2026-11",
    pendingCents: -12345,
    file: { familyContacts: 3, familySeries: 2, familyEntries: 494 },
    current: { familyContacts: 0, familySeries: 0, familyEntries: 0 },
  });

  assert.equal(summary.range, "de Jan/26 a Nov/26");
  assert.deepEqual(summary.rows.find((row) => row.label === "Lançamentos"), { table: "familyEntries", label: "Lançamentos", current: "0", file: "494" });
  const pending = summary.rows.at(-1)!;
  assert.equal(pending.label, "Saldo pendente");
  assert.equal(pending.current, null);
  assert.match(pending.file, /123,45/);
});

test("Recebimentos leva os avisos da conferência e aceita arquivo sem meses", () => {
  const summary = summarizePreview("income", {
    exportedAt: "2026-11-16T10:00:00.000Z",
    version: 3,
    firstMonth: null,
    lastMonth: null,
    warnings: ["As horas extras desta versão não existem."],
    file: { incomeMonths: 0 },
    current: { incomeMonths: 21, incomePayslips: 24 },
  });

  assert.equal(summary.range, null);
  assert.deepEqual(summary.warnings, ["As horas extras desta versão não existem."]);
  // Tabela que o arquivo não traz vale zero.
  assert.deepEqual(summary.rows.find((row) => row.label === "Holerites"), { table: "incomePayslips", label: "Holerites", current: "24", file: "0" });
});

test("a descrição do que foi restaurado cita as contagens de cada área", () => {
  assert.equal(describeRestored("investments", { portfolioMonths: 33, positions: 1234 }), "33 competências e 1.234 posições");
  assert.equal(describeRestored("familyExpenses", { familyEntries: 494, familyContacts: 3 }), "494 lançamentos de 3 pessoas");
  assert.equal(
    describeRestored("income", { incomeMonths: 21, incomePayslips: 24, incomeEntries: 5 }),
    "21 meses, 24 holerites e 5 outras entradas",
  );
});

test("Saúde mostra remédios e doses, o intervalo em dias e o que a restauração gravou (spec 120)", () => {
  const summary = summarizePreview("health", {
    exportedAt: "2026-12-07T10:00:00.000Z",
    version: 1,
    firstDay: "2026-10-31",
    lastDay: "2026-11-30",
    file: { medications: 2, medicationDoses: 1500 },
    current: { medications: 1, medicationDoses: 12 },
  });

  assert.equal(summary.range, "de 31/10/2026 a 30/11/2026");
  assert.deepEqual(summary.rows, [
    { table: "medications", label: "Remédios", current: "1", file: "2" },
    { table: "medicationDoses", label: "Doses", current: "12", file: "1.500" },
  ]);
  assert.equal(describeRestored("health", { medications: 2, medicationDoses: 1500 }), "1.500 doses de 2 remédios");
  assert.equal(summarizePreview("health", { exportedAt: "2026-12-07T10:00:00.000Z", file: {}, current: {} }).range, null);
});

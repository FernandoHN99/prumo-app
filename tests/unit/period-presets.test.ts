import assert from "node:assert/strict";
import test from "node:test";

import { presetRange, visiblePresets } from "@/lib/period-presets";

const presets = [
  { key: "1m", label: "1M", months: 1 },
  { key: "3m", label: "3M", months: 3 },
  { key: "ytd", label: "YTD", months: "ytd" },
  { key: "all", label: "Tudo", months: "all" },
] as const;

test("o atalho conta meses até o último dia e não passa do primeiro dado", () => {
  assert.deepEqual(presetRange(1, "2026-01-01", "2026-12-21"), { from: "2026-11-22", to: "2026-12-21" });
  assert.deepEqual(presetRange(3, "2026-10-17", "2026-12-21"), { from: "2026-10-17", to: "2026-12-21" });
  // 31 de março menos um mês cai no último dia de fevereiro.
  assert.deepEqual(presetRange(1, "2026-01-01", "2026-03-31"), { from: "2026-03-01", to: "2026-03-31" });
  assert.deepEqual(presetRange("ytd", "2025-05-01", "2026-12-21"), { from: "2026-01-01", to: "2026-12-21" });
});

test("só aparece o atalho que muda algo; Tudo aparece sempre", () => {
  assert.deepEqual(visiblePresets(presets, "2026-10-17", "2026-12-21").map((preset) => preset.key), ["1m", "all"]);
  assert.deepEqual(visiblePresets(presets, "2025-01-01", "2026-12-21").map((preset) => preset.key), ["1m", "3m", "ytd", "all"]);
  assert.deepEqual(visiblePresets(presets, "2026-12-21", "2026-12-21").map((preset) => preset.key), ["all"]);
});

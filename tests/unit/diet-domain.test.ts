import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays, dateOnlyToDate, dateToDateOnly, daysBetween, formatDateLong, isDateOnly } from "@/modules/diet/domain/dates";
import { dailyAverage, dayTypeTotals, macroShares, type MacroItem } from "@/modules/diet/domain/macros";
import { overlappingPhase, phaseAt } from "@/modules/diet/domain/phases";
import { normalizeLabel } from "@/modules/diet/domain/text";
import { periodWeight, weightSteps } from "@/modules/diet/domain/weight";

// Spec 137: cálculos puros da Dieta.

const item = (dayTypeId: string | null, kcal: number | null, extra: Partial<MacroItem> = {}): MacroItem => ({
  dayTypeId,
  optional: false,
  kcal,
  proteinG: kcal === null ? null : kcal / 20,
  carbsG: kcal === null ? null : kcal / 10,
  fatG: kcal === null ? null : kcal / 40,
  ...extra,
});

test("datas sem hora: validação, soma de dias e ida e volta com o banco", () => {
  assert.equal(isDateOnly("2026-02-29"), false);
  assert.equal(isDateOnly("2024-02-29"), true);
  assert.equal(isDateOnly("1999-12-31"), false);
  assert.equal(isDateOnly("2026-1-01"), false);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(daysBetween("2025-12-03", "2025-12-15"), 12);
  assert.equal(dateToDateOnly(dateOnlyToDate("2026-11-24")), "2026-11-24");
  assert.equal(formatDateLong("2026-12-09"), "9 dez 2026");
});

test("o total de cada tipo de dia soma os itens dele e os de todos os dias, sem a refeição opcional", () => {
  const types = [
    { id: "baixo", label: "Baixo", daysPerCycle: 3, position: 1 },
    { id: "medio", label: "Médio", daysPerCycle: 2, position: 0 },
  ];
  const items = [item("medio", 500), item("baixo", 300), item(null, 1000), item(null, 200, { optional: true })];
  const totals = dayTypeTotals(types, items);

  assert.deepEqual(totals.map((total) => [total.label, total.macros.kcal, total.items, total.missing]), [
    ["Médio", 1500, 2, 0],
    ["Baixo", 1300, 2, 0],
  ]);
  assert.equal(totals[0].macros.proteinG, 75);
});

test("a média diária pesa cada tipo pelos dias no ciclo, ou faz média simples sem esse dado", () => {
  const weighted = dailyAverage(
    dayTypeTotals(
      [
        { id: "a", label: "Alto", daysPerCycle: 3, position: 0 },
        { id: "b", label: "Médio", daysPerCycle: 2, position: 1 },
      ],
      [item("a", 2500), item("b", 2000)],
    ),
  );
  assert.equal(weighted.weighted, true);
  assert.equal(weighted.macros.kcal, 2300);
  assert.equal(weighted.complete, true);

  const simple = dailyAverage(
    dayTypeTotals(
      [
        { id: "t", label: "Treino", daysPerCycle: null, position: 0 },
        { id: "s", label: "Sem treino", daysPerCycle: null, position: 1 },
      ],
      [item("t", 2400), item("s", 2000)],
    ),
  );
  assert.equal(simple.weighted, false);
  assert.equal(simple.macros.kcal, 2200);
});

test("item sem números deixa o total parcial, e sem número algum a média fica vazia", () => {
  const partial = dailyAverage(dayTypeTotals([], [item(null, 400), item(null, null)]));
  assert.equal(partial.complete, false);
  assert.equal(partial.empty, false);
  assert.equal(partial.macros.kcal, 400);

  const empty = dailyAverage(dayTypeTotals([], [item(null, null)]));
  assert.equal(empty.empty, true);
  assert.equal(dailyAverage(dayTypeTotals([], [])).empty, true);
});

test("a parte de cada macro nas calorias usa 4, 4 e 9 kcal por grama", () => {
  const shares = macroShares({ kcal: 0, proteinG: 100, carbsG: 200, fatG: 400 / 9 });
  assert.ok(shares);
  assert.equal(Math.round(shares.protein), 25);
  assert.equal(Math.round(shares.carbs), 50);
  assert.equal(Math.round(shares.fat), 25);
  assert.equal(macroShares({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }), null);
});

test("passos de peso entre check-ins, com gramas por dia", () => {
  const steps = weightSteps([
    { date: "2025-09-22", weightKg: 80, approx: false },
    { date: "2025-08-27", weightKg: 76, approx: false },
  ]);
  assert.equal(steps[0].deltaKg, null);
  assert.equal(steps[1].days, 26);
  assert.equal(Math.round(steps[1].gramsPerDay!), 154);
});

test("peso da dieta: o check-in que a originou contra o último até o dia seguinte ao fim", () => {
  const points = [
    { date: "2025-12-03", weightKg: 82, approx: false },
    { date: "2025-12-15", weightKg: 80, approx: false },
    { date: "2026-01-09", weightKg: 78.4, approx: false },
    { date: "2026-01-27", weightKg: 75.9, approx: true },
  ];
  const period = periodWeight(points, "2025-12-04", "2026-01-12", "2026-12-11");
  assert.ok(period);
  assert.equal(period.start.date, "2025-12-03");
  assert.equal(period.end.date, "2026-01-09");
  assert.equal(period.days, 37);
  assert.equal(period.approx, false);

  const current = periodWeight(points, "2026-01-13", null, "2026-12-11");
  assert.equal(current?.end.date, "2026-01-27");
  assert.equal(current?.approx, true);
  assert.equal(periodWeight(points, "2026-02-01", null, "2026-12-11"), null);
});

test("fase de uma data e sobreposição de fases", () => {
  const phases = [
    { id: "f1", startDate: "2025-08-29", endDate: "2025-10-20" },
    { id: "f2", startDate: "2025-10-21", endDate: null },
  ];
  assert.equal(phaseAt(phases, "2025-10-20")?.id, "f1");
  assert.equal(phaseAt(phases, "2027-01-01")?.id, "f2");
  assert.equal(phaseAt(phases, "2025-01-01"), null);
  assert.equal(overlappingPhase(phases, { id: "novo", startDate: "2025-10-01", endDate: "2025-10-05" })?.id, "f1");
  assert.equal(overlappingPhase(phases, { id: "f1", startDate: "2025-08-01", endDate: "2025-10-20" }), null);
  assert.equal(overlappingPhase(phases, { id: "x", startDate: "2025-01-01", endDate: "2025-08-28" }), null);
});

test("rótulo da dieta único sem caixa e acento", () => {
  assert.equal(normalizeLabel("  Dieta  Médio "), "dieta medio");
});

test("arquivos: o tipo vem dos bytes, e o nome do usuário nunca vira caminho", async () => {
  const { cleanFileName, detectImage, isPdf, photoKey } = await import("@/modules/diet/domain/files");
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(png.buffer).setUint32(16, 3120);
  new DataView(png.buffer).setUint32(20, 4160);

  assert.deepEqual(detectImage(png), { contentType: "image/png", width: 3120, height: 4160 });
  assert.equal(detectImage(new TextEncoder().encode("%PDF-1.7 qualquer")), null);
  assert.equal(isPdf(new TextEncoder().encode("%PDF-1.4")), true);
  assert.equal(isPdf(new TextEncoder().encode("<html>")), false);
  assert.equal(cleanFileName("../../etc/passwd"), "passwd");
  assert.equal(cleanFileName('C:\\dietas\\dez "final".pdf'), "dez final.pdf");
  assert.equal(cleanFileName(""), "dieta.pdf");
  assert.equal(photoKey("u1", "p1", "image/heic"), "users/u1/dieta/fotos/p1.heic");
});

test("período de check-in: vai até a véspera do próximo, com os dias de cada dieta e a fase dominante", async () => {
  const { dominantPhase, overlapDays, periodAverage, periodRange } = await import("@/modules/diet/domain/periods");
  const range = periodRange("2025-12-03", "2025-12-15", "2026-12-11");
  assert.deepEqual(range, { start: "2025-12-03", last: "2025-12-14" });
  assert.equal(overlapDays("2025-11-21", "2025-12-03", range), 1);
  assert.equal(overlapDays("2025-12-04", null, range), 11);
  assert.equal(overlapDays("2026-01-01", null, range), 0);
  assert.deepEqual(periodRange("2026-12-08", null, "2026-12-11"), { start: "2026-12-08", last: "2026-12-11" });

  const phases = [
    { name: "Transição", startDate: "2025-11-21", endDate: "2025-12-03" },
    { name: "Cutting", startDate: "2025-12-04", endDate: null },
  ];
  assert.equal(dominantPhase(phases, range)?.name, "Cutting");

  const full = { macros: { kcal: 2000, proteinG: 200, carbsG: 150, fatG: 60 }, weighted: false, complete: true, empty: false };
  const low = { macros: { kcal: 1600, proteinG: 200, carbsG: 80, fatG: 50 }, weighted: false, complete: true, empty: false };
  const average = periodAverage([
    { average: full, days: 1 },
    { average: low, days: 3 },
  ]);
  assert.equal(average.macros.kcal, 1700);
  assert.equal(average.complete, true);
  const partial = periodAverage([
    { average: full, days: 2 },
    { average: { ...low, empty: true, complete: false }, days: 2 },
  ]);
  assert.equal(partial.complete, false);
  assert.equal(partial.macros.kcal, 2000);
});

test("a dieta do check-in é a que começou nele; sem dieta nova, a que já valia", async () => {
  const { dietsOfPeriod } = await import("@/modules/diet/domain/periods");
  const entry = (label: string, carried: boolean, kind: "PLAN" | "REFEED" = "PLAN") => ({ carried, summary: { label, kind } });
  const labels = (list: readonly { summary: { label: string } }[]) => list.map((item) => item.summary.label);

  const changed = dietsOfPeriod([entry("D25", true), entry("D26", false)]);
  assert.deepEqual([labels(changed.current), changed.previous?.summary.label], [["D26"], "D25"]);

  const kept = dietsOfPeriod([entry("D03", true)]);
  assert.deepEqual([labels(kept.current), kept.previous], [["D03"], null]);

  const two = dietsOfPeriod([entry("D21", true), entry("D21B", false), entry("D13B", false, "REFEED"), entry("D22", false)]);
  assert.deepEqual([labels(two.current), two.previous?.summary.label, labels(two.refeeds)], [["D21B", "D22"], "D21", ["D13B"]]);
  assert.deepEqual(dietsOfPeriod([]), { current: [], previous: null, refeeds: [] });
});

test("o que mudou de uma dieta para a outra: média por dia e os tipos de dia de mesmo nome", async () => {
  const { dietChange } = await import("@/modules/diet/domain/macros");
  const diet = (types: [string, number][], kcals: number[], missing = false) => {
    const dayTypes = types.map(([label, daysPerCycle], position) => ({ id: `${label}-${kcals[position]}`, label, daysPerCycle, position }));
    const totals = dayTypeTotals(dayTypes, [...dayTypes.map((type, index) => item(type.id, kcals[index])), ...(missing ? [item(null, null)] : [])]);
    return { totals, average: dailyAverage(totals) };
  };
  const before = diet([["Alto", 1], ["Baixo", 1]], [2400, 1600]);
  const after = diet([["Médio", 1], ["baixo ", 3]], [1800, 1400]);

  const change = dietChange(before, after);
  assert.equal(change.average?.kcal, 1500 - 2000);
  assert.deepEqual([...change.before.entries()].map(([id, total]) => [id, total.macros.kcal]), [["baixo -1400", 1600]]);
  assert.equal(change.partial, false);

  assert.equal(dietChange(before, diet([["Baixo", 1]], [1400], true)).partial, true);
  assert.equal(dietChange(diet([["Baixo", 1]], [null as unknown as number]), after).average, null);
});

test("tipos de dia em pares: mesmo nome na mesma linha e os outros na ordem", async () => {
  const { pairDayTypes } = await import("@/modules/diet/domain/macros");
  const of = (...labels: string[]) => labels.map((label) => ({ label }));
  const names = (a: string[], b: string[]) => pairDayTypes(of(...a), of(...b)).map((pair) => pair.map((item) => item?.label ?? null));

  assert.deepEqual(names(["Médio", "Baixo"], ["Alto", "Baixo"]), [["Médio", "Alto"], ["Baixo", "Baixo"]]);
  assert.deepEqual(names(["Médio", "Baixo"], ["Alto", "Médio", "Baixo"]), [[null, "Alto"], ["Médio", "Médio"], ["Baixo", "Baixo"]]);
  assert.deepEqual(names(["Treino", "Sem treino"], ["Alto"]), [["Treino", "Alto"], ["Sem treino", null]]);
  assert.deepEqual(names([], ["Alto"]), [[null, "Alto"]]);
});

test("a dieta em aberto termina na véspera da próxima, e o high carb não encerra nada", async () => {
  const { closeOpenPlans } = await import("@/modules/diet/domain/periods");
  const plan = (startDate: string, endDate: string | null = null, kind: "PLAN" | "REFEED" = "PLAN") => ({ kind, startDate, endDate, current: endDate === null });
  const ends = (plans: ReturnType<typeof plan>[], today = "2026-12-12") => closeOpenPlans(plans, today).map((item) => [item.endDate, item.current]);

  assert.deepEqual(ends([plan("2026-12-01"), plan("2026-12-05", null, "REFEED"), plan("2026-12-10")]), [["2026-12-09", false], [null, true], [null, true]]);
  assert.deepEqual(ends([plan("2026-12-01"), plan("2026-12-20")]), [["2026-12-19", true], [null, true]], "a próxima ainda não começou");
  assert.deepEqual(ends([plan("2026-12-01", "2026-12-03"), plan("2026-12-10")]), [["2026-12-03", false], [null, true]]);
});

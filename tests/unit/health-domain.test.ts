import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cleanMedicationName,
  decimalToMilli,
  formatDose,
  formatDoseInput,
  formatDoseNumber,
  isValidDose,
  milliToDecimal,
  normalizeMedicationName,
  parseDoseInput,
} from "@/modules/health/domain/dose";
import { describeDifference, groupDosesByDay, summarizePeriod, type DoseRecord } from "@/modules/health/domain/summary";
import {
  businessDayOf,
  businessMonthOf,
  businessTimeOf,
  daysInCompetence,
  formatDateTime,
  formatDayHeading,
  instantFromBusinessLocal,
  nextCompetence,
  parseTakenAt,
  previousCompetence,
  startOfBusinessMonth,
  toLocalInput,
} from "@/modules/health/domain/time";

// Spec 120: o domínio da Saúde, sem banco. Dose em milésimos exatos, dia e mês no relógio de São Paulo
// (o servidor roda em UTC) e o resumo do período que alimenta os cards, o gráfico e o histórico.

test("a dose digitada vira milésimos exatos, com vírgula ou ponto e até três casas", () => {
  assert.equal(parseDoseInput("0,25"), 250);
  assert.equal(parseDoseInput("0.25"), 250);
  assert.equal(parseDoseInput(" 1,5 "), 1500);
  assert.equal(parseDoseInput("2"), 2000);
  assert.equal(parseDoseInput("0,125"), 125);
  assert.equal(parseDoseInput("1.250"), 1250);
});

test("a dose recusa sinal, texto, vazio e mais de três casas", () => {
  for (const text of ["", " ", "-1", "abc", "0,1255", "1,2,3", "1 mg", "--", ",5"]) {
    assert.equal(parseDoseInput(text), null, `"${text}" deveria ser recusado`);
  }
});

test("a dose válida é positiva e vai até 99.999", () => {
  assert.equal(isValidDose(250), true);
  assert.equal(isValidDose(99_999_000), true);
  assert.equal(isValidDose(99_999_001), false);
  assert.equal(isValidDose(0), false);
  assert.equal(isValidDose(null), false);
  assert.equal(parseDoseInput("99999,001"), 99_999_001);
  assert.equal(isValidDose(parseDoseInput("100000")), false);
});

test("o texto da dose: campo, tela com milhar, unidade e decimal do banco", () => {
  assert.equal(formatDoseInput(250), "0,25");
  assert.equal(formatDoseInput(1500), "1,5");
  assert.equal(formatDoseInput(2000), "2");
  assert.equal(formatDoseInput(125), "0,125");
  assert.equal(formatDoseNumber(1_250_500), "1.250,5");
  assert.equal(formatDose(250, "MG"), "0,25 mg");
  assert.equal(formatDose(10_000, "DROPS"), "10 gotas");
  assert.equal(formatDose(2000, "UNITS"), "2 un");
  assert.equal(milliToDecimal(250), "0.250");
  assert.equal(milliToDecimal(0), "0.000");
  assert.equal(milliToDecimal(99_999_000), "99999.000");
  assert.equal(decimalToMilli("0.25"), 250);
  assert.equal(decimalToMilli("0.250"), 250);
  assert.equal(decimalToMilli("10"), 10_000);
  assert.throws(() => decimalToMilli("-1"));
});

test("o nome do remédio não diferencia caixa, acento nem espaços", () => {
  assert.equal(normalizeMedicationName("  Alprazolam  "), "alprazolam");
  assert.equal(normalizeMedicationName("Ácido   Fólico"), "acido folico");
  assert.equal(normalizeMedicationName("ALPRAZOLAM"), normalizeMedicationName("alprazolam"));
  assert.equal(cleanMedicationName("  Ácido   Fólico "), "Ácido Fólico");
});

test("o dia e o mês de uma dose são os de São Paulo, não os de UTC", () => {
  // 23h30 de 30/11 em Brasília já é 1º/12 em UTC.
  const lateNight = new Date("2026-12-01T02:30:00Z");

  assert.equal(businessDayOf(lateNight), "2026-11-30");
  assert.equal(businessMonthOf(lateNight), "2026-11");
  assert.equal(businessTimeOf(lateNight), "23:30");
  // A meia-noite de Brasília (03:00Z) já é o dia novo.
  assert.equal(businessDayOf(new Date("2026-12-01T03:30:00Z")), "2026-12-01");
  assert.equal(businessTimeOf(new Date("2026-12-01T03:00:00Z")), "00:00");
});

test("a data e a hora de São Paulo viram o instante certo, também no horário de verão antigo", () => {
  assert.equal(instantFromBusinessLocal(2026, 11, 24, 8, 40).toISOString(), "2026-11-24T11:40:00.000Z");
  assert.equal(startOfBusinessMonth("2026-11").toISOString(), "2026-11-01T03:00:00.000Z");
  assert.equal(startOfBusinessMonth("2026-12").toISOString(), "2026-12-01T03:00:00.000Z");
  // Em 2018 o horário de verão ainda existia: dezembro era UTC-2.
  assert.equal(instantFromBusinessLocal(2018, 12, 1, 0, 0).toISOString(), "2018-12-01T02:00:00.000Z");
  assert.equal(instantFromBusinessLocal(2018, 7, 1, 0, 0).toISOString(), "2018-07-01T03:00:00.000Z");
});

test("o texto de data e hora vale em São Paulo ou com o fuso informado, e recusa data que não existe", () => {
  const expected = "2026-11-24T11:40:00.000Z";

  assert.equal(parseTakenAt("2026-11-24T08:40")?.toISOString(), expected);
  assert.equal(parseTakenAt("2026-11-24 08:40")?.toISOString(), expected);
  assert.equal(parseTakenAt("2026-11-24T08:40:00")?.toISOString(), expected);
  assert.equal(parseTakenAt("2026-11-24T11:40:00Z")?.toISOString(), expected);
  assert.equal(parseTakenAt("2026-11-24T08:40:00-03:00")?.toISOString(), expected);
  assert.equal(parseTakenAt("2026-11-24T08:40:00-0300")?.toISOString(), expected);
  assert.equal(parseTakenAt("2026-11-24T11:40:00.000Z")?.toISOString(), expected);

  for (const text of ["", "ontem", "2026-02-30 08:00", "2026-13-01 08:00", "2026-11-24 25:00", "2026-11-24 08:60", "24/11/2026 08:40", "2026-11-24", "2026-02-30T08:00-03:00", "2026-11-24T25:00Z", "2026-04-31T10:00:00Z"]) {
    assert.equal(parseTakenAt(text), null, `"${text}" deveria ser recusado`);
  }
});

test("o instante volta ao texto dos campos e às legendas da tela, no relógio de São Paulo", () => {
  const date = new Date("2026-12-01T02:30:00Z");

  assert.equal(toLocalInput(date), "2026-11-30T23:30");
  assert.equal(parseTakenAt(toLocalInput(date))?.toISOString(), "2026-12-01T02:30:00.000Z");
  assert.equal(formatDateTime(date), "30/11/2026 23:30");
  assert.equal(formatDayHeading("2026-11-24"), "Ter, 24 nov");
  assert.equal(formatDayHeading("2026-11-01"), "Dom, 1 nov");
});

test("meses vizinhos e dias de cada mês", () => {
  assert.equal(nextCompetence("2026-11"), "2026-12");
  assert.equal(nextCompetence("2026-12"), "2027-01");
  assert.equal(previousCompetence("2026-01"), "2025-12");
  assert.equal(previousCompetence("2026-11"), "2026-10");
  assert.equal(daysInCompetence("2026-02"), 28);
  assert.equal(daysInCompetence("2028-02"), 29);
  assert.equal(daysInCompetence("2026-11"), 30);
});

const dose = (id: string, takenAt: string, amountMilli = 250, reason: string | null = null): DoseRecord => ({
  id,
  takenAt: new Date(takenAt),
  amountMilli,
  reason,
});

const DOSES = [
  dose("a", "2026-11-02T11:00:00Z"), // 02/11 08:00
  dose("b", "2026-11-02T23:00:00Z"), // 02/11 20:00
  dose("c", "2026-12-01T02:30:00Z"), // 30/11 23:30 (já é dezembro em UTC)
  dose("d", "2026-10-31T23:00:00Z", 500), // 31/10 20:00
  dose("e", "2026-12-01T03:30:00Z"), // 01/12 00:30
];

test("um mês: uma barra por dia, e a dose das 23h30 do dia 30 fica em novembro", () => {
  const summary = summarizePeriod(DOSES, ["2026-11"], "2026-12-05");

  assert.equal(summary.granularity, "day");
  assert.equal(summary.count, 3);
  assert.equal(summary.totalMilli, 750);
  assert.equal(summary.daysWithDose, 2);
  assert.equal(summary.daysInPeriod, 30);
  assert.equal(summary.buckets.length, 30);
  assert.deepEqual(
    summary.buckets.filter((bucket) => bucket.count > 0).map((bucket) => [bucket.key, bucket.count, bucket.totalMilli]),
    [
      ["2026-11-02", 2, 500],
      ["2026-11-30", 1, 250],
    ],
  );
  assert.equal(summary.buckets.every((bucket) => !bucket.future), true);
});

test("o mês corrente conta os dias só até hoje, e os dias que ainda não chegaram ficam sem barra", () => {
  const summary = summarizePeriod(DOSES.slice(0, 2), ["2026-11"], "2026-11-24");

  assert.equal(summary.daysInPeriod, 24);
  assert.equal(summary.daysWithDose, 1);
  assert.equal(summary.buckets[23].future, false);
  assert.equal(summary.buckets[24].future, true);
  assert.equal(summary.buckets.filter((bucket) => bucket.future).length, 6);
});

test("vários meses: uma barra por mês, com o mês sem o ano quando é um ano só", () => {
  const summary = summarizePeriod(DOSES, ["2026-11", "2026-10"], "2026-12-05");

  assert.equal(summary.granularity, "month");
  assert.deepEqual(
    summary.buckets.map((bucket) => [bucket.key, bucket.label, bucket.count, bucket.totalMilli]),
    [
      ["2026-10", "Out", 1, 500],
      ["2026-11", "Nov", 3, 750],
    ],
  );
  assert.equal(summary.count, 4);
  assert.equal(summary.totalMilli, 1250);
  assert.equal(summary.daysWithDose, 3);
  assert.equal(summary.daysInPeriod, 61);
});

test("meses de anos diferentes levam o ano no rótulo, e meses futuros não contam como dias", () => {
  const summary = summarizePeriod([], ["2025-12", "2026-01", "2027-01"], "2026-01-10");

  assert.deepEqual(summary.buckets.map((bucket) => bucket.label), ["Dez/25", "Jan/26", "Jan/27"]);
  assert.deepEqual(summary.buckets.map((bucket) => bucket.future), [false, false, true]);
  assert.equal(summary.daysInPeriod, 31 + 10);
  assert.equal(summary.count, 0);
});

test("o histórico agrupa por dia de São Paulo, do mais recente ao mais antigo", () => {
  const groups = groupDosesByDay(DOSES);

  assert.deepEqual(
    groups.map((group) => [group.day, group.count, group.totalMilli, group.doses.map((record) => record.id)]),
    [
      ["2026-12-01", 1, 250, ["e"]],
      ["2026-11-30", 1, 250, ["c"]],
      ["2026-11-02", 2, 500, ["b", "a"]],
      ["2026-10-31", 1, 500, ["d"]],
    ],
  );
});

test("a diferença para o mês anterior", () => {
  assert.equal(describeDifference(5, 2), "+3");
  assert.equal(describeDifference(2, 5), "-3");
  assert.equal(describeDifference(4, 4), "igual");
});

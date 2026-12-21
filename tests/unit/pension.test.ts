import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultTaxable, monthBounds, type PayslipKind } from "@/modules/income/domain/income";
import {
  deductionLimitCents,
  limitUsagePercent,
  paymentCompetence,
  pensionYears,
  receiptYear,
  summarizePensionYear,
  usageSegments,
  type PensionContribution,
  type WorkedPeriod,
} from "@/modules/pension/domain/pension";

// Spec 089, com o ano-base trocado pela spec 123: o limite de 12% da renda
// recebida no ano (salário no mês seguinte ao registro; férias na data do pagamento). Os meses trabalhados
// formam um histórico fictício (troca de empregador, reajustes e férias em setembro), e os
// aportes são sete, num fundo de previdência (docs/privacidade.md).

const ROWS: [string, string, string, number, boolean, PayslipKind?][] = [
  ["2025-01-01", "2025-01-31", "Empresa A", 295425, false],
  ["2025-02-01", "2025-02-28", "Empresa A", 295425, false],
  ["2025-03-01", "2025-03-02", "Empresa A", 295425, true],
  ["2025-03-03", "2025-03-31", "Empresa B", 630000, true],
  ["2025-04-01", "2025-04-30", "Empresa B", 630000, false],
  ["2025-05-01", "2025-05-09", "Empresa B", 630000, true],
  ["2025-05-12", "2025-05-31", "ACME", 945000, true],
  ...["06", "07", "08", "09", "10", "11", "12"].map(
    (month): [string, string, string, number, boolean] => [`2025-${month}-01`, monthBounds(`2025-${month}`).last, "ACME", 945000, false],
  ),
  ["2026-01-01", "2026-01-31", "ACME", 945000, false],
  ["2026-02-01", "2026-02-28", "ACME", 998613, false],
  ["2026-03-01", "2026-03-31", "ACME", 1061330, false],
  ["2026-04-01", "2026-04-30", "ACME", 970232, false],
  ["2026-05-01", "2026-05-31", "ACME", 1043921, false],
  ["2026-06-01", "2026-06-30", "ACME", 1421390, false],
  ["2026-07-01", "2026-07-31", "ACME", 1106599, false],
  ["2026-08-01", "2026-08-31", "ACME", 1249584, false],
  ["2026-09-08", "2026-09-13", "ACME", 179045, false, "VACATION"],
  ["2026-09-01", "2026-09-30", "ACME", 1389920, false],
];

const PERIODS: WorkedPeriod[] = ROWS.map(([startsOn, endsOn, employer, grossCents, prorated, kind = "SALARY"], index) => ({
  id: String(index),
  month: startsOn.slice(0, 7),
  kind,
  label: null,
  employer,
  startsOn,
  endsOn,
  grossCents,
  prorated,
  taxable: defaultTaxable(kind),
}));

const CONTRIBUTIONS: PensionContribution[] = (
  [
    ["2025-09-01", 459000, "OPENING"],
    ["2025-12-08", 655200, "CONTRIBUTION"],
    ["2026-03-12", 360000, "CONTRIBUTION"],
    ["2026-04-15", 270000, "CONTRIBUTION"],
    ["2026-06-09", 90000, "CONTRIBUTION"],
    ["2026-07-06", 180000, "CONTRIBUTION"],
    ["2026-09-02", 180000, "CONTRIBUTION"],
  ] as const
).map(([occurredOn, amountCents, kind]) => ({
  id: occurredOn,
  occurredOn,
  kind,
  amountCents,
  assetName: "Previdência - Fundo Exemplo",
  institutionName: "Inter",
  accountId: "conta",
  assetId: "ativo",
}));

test("2025: o limite de 12% foi ultrapassado em R$ 1.135,75, sem o holerite de dez/24", () => {
  const year = summarizePensionYear(CONTRIBUTIONS, PERIODS, 2025);

  // Os dados começam em jan/25: a janela de 2025 pede dez/24, que não existe. O total fica incompleto.
  assert.equal(year.taxableCents, 8338545);
  assert.equal(year.limitCents, 1000625);
  assert.equal(year.contributedCents, 1114200);
  assert.equal(year.remainingCents, -113575);
  assert.equal(year.missingWindowStart, true);
  assert.deepEqual(
    year.contributions.map((contribution) => [contribution.number, contribution.kind]),
    [
      [1, "OPENING"],
      [2, "CONTRIBUTION"],
    ],
  );
});

test("2026: sobram R$ 2.772,76 com o salário de dez/25 e as férias de set/26", () => {
  const year = summarizePensionYear(CONTRIBUTIONS, PERIODS, 2026);

  assert.equal(year.taxableCents, 11310634);
  assert.equal(year.limitCents, 1357276);
  assert.equal(year.contributedCents, 1080000);
  assert.equal(year.remainingCents, 277276);
  assert.equal(year.missingWindowStart, false);
  assert.equal(year.periods.length, 11);
  // Pela data do recebimento: as férias de set (pagas em 6/9) antes do salário de set (pago em out).
  assert.deepEqual(year.periods.slice(-2).map((period) => period.kind), ["VACATION", "SALARY"]);
});

test("linha não tributável fica no ano do registro, sem data de recebimento", () => {
  const thirteenth2025: WorkedPeriod = {
    ...PERIODS[0],
    id: "13-2025",
    kind: "THIRTEENTH",
    taxable: false,
    startsOn: "2025-12-01",
    endsOn: "2025-12-31",
    month: "2025-12",
    grossCents: 350000,
  };
  const withIt = [...PERIODS, thirteenth2025];
  const y2025 = summarizePensionYear(CONTRIBUTIONS, withIt, 2025);
  const y2026 = summarizePensionYear(CONTRIBUTIONS, withIt, 2026);

  assert.deepEqual(
    y2025.periods.filter((period) => period.id === "13-2025").map((period) => period.receivedCompetence),
    [null],
  );
  assert.equal(y2026.periods.some((period) => period.id === "13-2025"), false);
  assert.equal(y2026.taxableCents, 11310634, "o 13º não muda o total de 2026");
});

test("o salário de dez/25 entra em 2026, recebido em jan/26", () => {
  const first = summarizePensionYear(CONTRIBUTIONS, PERIODS, 2026).periods[0];

  assert.equal(first.startsOn, "2025-12-01");
  assert.equal(first.receivedCompetence, "2026-01");
});

test("salário conta no mês seguinte ao registro; férias, na data em que são pagas", () => {
  const salary = PERIODS.find((period) => period.startsOn === "2025-12-01")!;
  assert.equal(paymentCompetence(salary), "2026-01");
  assert.equal(receiptYear(salary), 2026);

  const vacation = (startsOn: string): WorkedPeriod => ({
    ...PERIODS[0],
    kind: "VACATION",
    startsOn,
    endsOn: startsOn,
    month: startsOn.slice(0, 7) as WorkedPeriod["month"],
  });
  // Início em 3 de janeiro: paga até 1º de janeiro, já do ano que começa.
  assert.equal(receiptYear(vacation("2026-01-03")), 2026);
  // Início em 2 de janeiro: paga até 31 de dezembro, então é do ano anterior.
  assert.equal(paymentCompetence(vacation("2026-01-02")), "2025-12");
  assert.equal(receiptYear(vacation("2026-01-02")), 2025);
});

test("aviso quando falta o holerite de dezembro do ano anterior", () => {
  const withoutDecember2025 = PERIODS.filter((period) => period.month !== "2025-12");

  assert.equal(summarizePensionYear(CONTRIBUTIONS, withoutDecember2025, 2026).missingWindowStart, true);
  assert.equal(summarizePensionYear(CONTRIBUTIONS, PERIODS, 2026).missingWindowStart, false);
  assert.equal(summarizePensionYear(CONTRIBUTIONS, PERIODS, 2025).windowStart, "2024-12");
  // Sem linhas no ano não há o que avisar.
  assert.equal(summarizePensionYear(CONTRIBUTIONS, PERIODS, 2027).missingWindowStart, false);
});

test("todos os anos juntos dão o total da tabela colada", () => {
  const all = summarizePensionYear(CONTRIBUTIONS, PERIODS, 2025).taxableCents + summarizePensionYear(CONTRIBUTIONS, PERIODS, 2026).taxableCents;
  assert.equal(all, 19649179);
});

test("13º salário e PLR aparecem no ano, mas fora da base", () => {
  const extra: WorkedPeriod[] = [
    { ...PERIODS[0], id: "13", kind: "THIRTEENTH", taxable: false, startsOn: "2026-11-01", endsOn: "2026-11-30", month: "2026-11", grossCents: 1000000 },
    { ...PERIODS[0], id: "plr", kind: "PROFIT_SHARING", taxable: false, startsOn: "2026-11-01", endsOn: "2026-11-30", month: "2026-11", grossCents: 500000 },
  ];
  // Registrados em nov/26, recebidos em dez/26: entram no ano, fora da base.
  const year = summarizePensionYear(CONTRIBUTIONS, [...PERIODS, ...extra], 2026);

  assert.equal(year.taxableCents, 11310634);
  assert.deepEqual(year.periods.filter((period) => !period.counted).map((period) => period.incomeCents), [1000000, 500000]);
});

test("a marcação da linha manda: 13º marcado entra na base e salário desmarcado sai", () => {
  const thirteenth: WorkedPeriod = { ...PERIODS[0], id: "13", kind: "THIRTEENTH", taxable: true, startsOn: "2026-11-01", endsOn: "2026-11-30", month: "2026-11", grossCents: 1000000 };
  const withThirteenth = summarizePensionYear(CONTRIBUTIONS, [...PERIODS, thirteenth], 2026);
  assert.equal(withThirteenth.taxableCents, 11310634 + 1000000);
  assert.ok(withThirteenth.periods.every((period) => period.counted));

  const july = PERIODS.find((period) => period.startsOn === "2026-07-01")!;
  const withoutJuly = summarizePensionYear(CONTRIBUTIONS, PERIODS.map((period) => (period === july ? { ...period, taxable: false } : period)), 2026);
  assert.equal(withoutJuly.taxableCents, 11310634 - 1106599);
  assert.deepEqual(withoutJuly.periods.filter((period) => !period.counted).map((period) => period.incomeCents), [1106599]);
});

test("limite arredondado aos centavos e anos com dados ou o atual", () => {
  assert.equal(deductionLimitCents(10365633), 1243876);
  assert.equal(deductionLimitCents(0), 0);
  assert.deepEqual(pensionYears(CONTRIBUTIONS, PERIODS, 2027), [2027, 2026, 2025]);
});

test("acumulado de cada aporte e quanto do limite ele já usa", () => {
  const y2026 = summarizePensionYear(CONTRIBUTIONS, PERIODS, 2026);
  assert.deepEqual(
    y2026.contributions.map((contribution) => [contribution.cumulativeCents, contribution.usagePercent]),
    [
      [360000, 27],
      [630000, 46],
      [720000, 53],
      [900000, 66],
      [1080000, 80],
    ],
  );
  assert.equal(y2026.usagePercent, 80);

  const y2025 = summarizePensionYear(CONTRIBUTIONS, PERIODS, 2025);
  assert.deepEqual(y2025.contributions.map((contribution) => contribution.cumulativeCents), [459000, 1114200]);
  assert.equal(y2025.usagePercent, 111);
});

test("a barra do limite: o que passa de R$ 10.006,25 em 2025 vira um trecho violeta de R$ 1.135,75", () => {
  const { segments, limitCents } = summarizePensionYear(CONTRIBUTIONS, PERIODS, 2025);

  assert.equal(limitCents, 1000625);
  assert.deepEqual(
    segments.map((segment) => [segment.id, segment.startCents, segment.endCents, segment.over]),
    [
      ["2025-09-01", 0, 459000, false],
      ["2025-12-08", 459000, 1000625, false],
      ["2025-12-08", 1000625, 1114200, true],
    ],
  );
  // Os trechos são contínuos: cada um começa onde o anterior terminou.
  assert.deepEqual(
    segments.slice(1).map((segment, index) => segment.startCents === segments[index].endCents),
    [true, true],
  );
});

test("limite e uso: sem holerites não há limite, e nada é marcado como acima dele", () => {
  assert.equal(limitUsagePercent(120000, 0), null);
  assert.equal(limitUsagePercent(0, 100000), 0);
  assert.equal(limitUsagePercent(150000, 100000), 150);

  const segments = usageSegments(
    [
      { id: "a", amountCents: 100 },
      { id: "b", amountCents: 250 },
    ],
    0,
  );
  assert.deepEqual(segments.map((segment) => segment.over), [false, false]);
  assert.equal(segments.at(-1)?.endCents, 350);
  assert.equal(summarizePensionYear(CONTRIBUTIONS, [], 2026).usagePercent, null);
});

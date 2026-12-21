import assert from "node:assert/strict";
import { test } from "node:test";

import { formatAmountInput, parseAmountInput, parseSignedAmountInput } from "@/lib/money";
import {
  coversWholeMonth,
  dailyRateCents,
  daysWorked,
  defaultTaxable,
  entryName,
  entryProblem,
  incomeYears,
  monthBounds,
  monthTotals,
  payslipIncomeCents,
  payslipName,
  payslipProblem,
  savingsRatePercent,
  summarizeYear,
  taxableIncomeCents,
  type IncomeEntry,
  type IncomeMonth,
  type Payslip,
} from "@/modules/income/domain/income";

// Spec 088: totais do mês e do ano e a renda dos holerites. Os valores de 2026
// são os da tabela de entradas e saídas do Excel (pedido do usuário, 07/10).

const SHEET_2026: [string, number | null, number | null, number | null, number | null, number | null][] = [
  ["2026-01", 699289, 59400, 89941, 149468, 55091],
  ["2026-02", 742175, 99000, 49652, 182273, 99000],
  ["2026-03", 828809, 99000, 147330, 194104, 99000],
  ["2026-04", 720732, 99000, 160186, 51631, 90000],
  ["2026-05", 774157, 99000, 198500, 155124, 90000],
  ["2026-06", 1844793, 99000, 255560, 71628, 90000],
  ["2026-07", 819590, 99000, 208361, 6611, 90000],
  ["2026-08", 923262, 99000, 413657, 99664, 99000],
  ["2026-09", null, 99000, null, null, null],
];

/**
 * Um mês da planilha no modelo atual (spec 107): o "líquido + extras" fica no holerite do mês (o primeiro
 * dos recebidos ou, na falta de um, um holerite com bruto igual ao líquido) e o VA/VR vira uma entrada.
 */
function month(row: (typeof SHEET_2026)[number], payslips: Payslip[] = [], entries: IncomeEntry[] = []): IncomeMonth {
  const [id, net, mealVoucher, card, pix, mealVoucherSpend] = row;
  const { last } = monthBounds(id);
  const carried =
    payslips.length > 0
      ? payslips.map((item, index) => ({ ...item, netCents: index === 0 ? (net ?? 0) : 0 }))
      : net === null
        ? []
        : [payslip(`${id}-01`, last, net, false, "SALARY", true, net)];

  return {
    id,
    month: id,
    cardSpendCents: card,
    pixSpendCents: pix,
    mealVoucherSpendCents: mealVoucherSpend,
    payslips: carried,
    entries: [...(mealVoucher === null ? [] : [{ id: `${id}:va`, kind: "MEAL_VOUCHER" as const, label: null, amountCents: mealVoucher }]), ...entries],
    documents: [],
    statements: [],
  };
}

function payslip(
  startsOn: string,
  endsOn: string,
  grossCents: number,
  prorated: boolean,
  kind: Payslip["kind"] = "SALARY",
  taxable = defaultTaxable(kind),
  netCents = 0,
): Payslip {
  return { id: `${startsOn}:${endsOn}:${grossCents}`, kind, label: null, employer: "ACME", startsOn, endsOn, grossCents, netCents, prorated, taxable };
}

test("o ano de 2026 reproduz os totais do Excel", () => {
  const summary = summarizeYear(SHEET_2026.map((row) => month(row)), 2026);

  assert.equal(summary.totals.incomeCents, 8204207);
  assert.equal(summary.totals.spendCents, 3145781);
  assert.equal(summary.totals.balanceCents, 5058426);
  assert.deepEqual(
    summary.months.map((entry) => entry.totals.balanceCents),
    [464189, 510250, 487375, 517915, 429533, 1526605, 613618, 409941, 99000],
  );
});

test("campo de saída não lançado é diferente de zero, e o mês só com holerite conta como lançado (spec 107)", () => {
  const empty = { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null };
  assert.equal(monthTotals({ ...empty, payslips: [] }).hasValues, false);

  // O líquido é obrigatório no holerite, então o mês só com holerite tem entradas; zero é um valor.
  const onlyPayslip = monthTotals({ ...empty, payslips: [payslip("2025-06-01", "2025-06-30", 945000, false, "SALARY", true, 720000)] });
  assert.equal(onlyPayslip.hasValues, true);
  assert.equal(onlyPayslip.grossCents, 945000);
  assert.equal(onlyPayslip.incomeCents, 720000);
  assert.equal(monthTotals({ ...empty, cardSpendCents: 0, payslips: [] }).hasValues, true);

  const september = monthTotals(month(SHEET_2026[8]));
  assert.equal(september.hasValues, true);
  assert.equal(september.spendCents, 0);
  assert.equal(september.balanceCents, 99000);
});

test("renda proporcional com o mês de 30 dias, arredondada por linha como a planilha", () => {
  assert.equal(daysWorked("2025-03-01", "2025-03-02"), 2);
  assert.equal(daysWorked("2025-02-01", "2025-02-28"), 28);
  assert.equal(dailyRateCents(295425), 9848);
  assert.equal(payslipIncomeCents(payslip("2025-03-01", "2025-03-02", 295425, true)), 19695);
  assert.equal(payslipIncomeCents(payslip("2025-03-03", "2025-03-31", 630000, true)), 609000);
  assert.equal(payslipIncomeCents(payslip("2025-05-01", "2025-05-09", 630000, true)), 189000);
  assert.equal(payslipIncomeCents(payslip("2025-05-12", "2025-05-31", 945000, true)), 630000);
  // "Necessário calcular: Não" usa o bruto inteiro, mesmo num período curto.
  assert.equal(payslipIncomeCents(payslip("2026-09-08", "2026-09-13", 179045, false)), 179045);
});

test("a marcação da linha decide a renda tributável; o tipo só sugere o padrão", () => {
  assert.deepEqual(
    (["SALARY", "VACATION", "OTHER", "THIRTEENTH", "PROFIT_SHARING"] as const).map(defaultTaxable),
    [true, true, true, false, false],
  );

  // Trocar a marcação muda a renda tributável, nunca a renda da linha.
  const thirteenth = payslip("2026-06-01", "2026-06-30", 498857, false, "THIRTEENTH", true);
  const salary = payslip("2026-06-01", "2026-06-30", 1421390, false, "SALARY", false);
  assert.equal(taxableIncomeCents(thirteenth), 498857);
  assert.equal(taxableIncomeCents(salary), 0);
  assert.equal(payslipIncomeCents(salary), 1421390);

  // Bruto e bruto tributável do mês e do ano: só as linhas marcadas entram no segundo.
  const june = month(["2026-06", null, null, null, null, null], [payslip("2026-06-01", "2026-06-30", 1421390, false), payslip("2026-06-01", "2026-06-30", 498857, false, "THIRTEENTH")]);
  assert.equal(monthTotals(june).grossCents, 1920247);
  assert.equal(monthTotals(june).taxableGrossCents, 1421390);
  assert.equal(summarizeYear([june], 2026).totals.taxableGrossCents, 1421390);
  assert.equal(summarizeYear([{ ...june, payslips: june.payslips.map((item) => ({ ...item, taxable: true })) }], 2026).totals.taxableGrossCents, 1920247);
});

test("13º salário e PLR ficam fora da renda tributável", () => {
  assert.equal(taxableIncomeCents(payslip("2026-12-01", "2026-12-31", 900000, false, "THIRTEENTH")), 0);
  assert.equal(taxableIncomeCents(payslip("2026-03-01", "2026-03-31", 450000, false, "PROFIT_SHARING")), 0);
  assert.equal(taxableIncomeCents(payslip("2026-09-08", "2026-09-13", 179045, false, "VACATION")), 179045);
  assert.equal(payslipName({ kind: "VACATION", label: null }), "Férias");
  assert.equal(payslipName({ kind: "OTHER", label: "Bônus" }), "Bônus");
});

test("o período do holerite precisa caber no mês do registro", () => {
  const base = { kind: "SALARY" as const, label: null, employer: "ACME", grossCents: 100, netCents: 80 };
  assert.deepEqual(monthBounds("2024-02"), { first: "2024-02-01", last: "2024-02-29" });
  assert.equal(coversWholeMonth("2026-09", "2026-09-01", "2026-09-30"), true);
  assert.equal(coversWholeMonth("2026-09", "2026-09-08", "2026-09-13"), false);
  assert.equal(payslipProblem("2026-09", { ...base, startsOn: "2026-09-01", endsOn: "2026-09-30" }), null);
  assert.equal(payslipProblem("2026-09", { ...base, startsOn: "2026-08-31", endsOn: "2026-09-30" }), "outside");
  assert.equal(payslipProblem("2026-09", { ...base, startsOn: "2026-09-13", endsOn: "2026-09-08" }), "order");
  assert.equal(payslipProblem("2026-09", { ...base, startsOn: "2026-09-31", endsOn: "2026-09-30" }), "dates");
  assert.equal(payslipProblem("2026-09", { ...base, employer: " ", startsOn: "2026-09-01", endsOn: "2026-09-30" }), "employer");
  assert.equal(payslipProblem("2026-09", { ...base, kind: "OTHER", startsOn: "2026-09-01", endsOn: "2026-09-30" }), "label");
  assert.equal(payslipProblem("2026-09", { ...base, grossCents: 0, startsOn: "2026-09-01", endsOn: "2026-09-30" }), "gross");
});

test("o líquido do holerite pode ser zero, mas nunca negativo (spec 107)", () => {
  const base = { kind: "SALARY" as const, label: null, employer: "ACME", grossCents: 100, startsOn: "2026-09-01", endsOn: "2026-09-30" };
  assert.equal(payslipProblem("2026-09", { ...base, netCents: 0 }), null);
  assert.equal(payslipProblem("2026-09", { ...base, netCents: 80 }), null);
  assert.equal(payslipProblem("2026-09", { ...base, netCents: -1 }), "net");
  assert.equal(payslipProblem("2026-09", { ...base, netCents: 0.5 }), "net");
});

test("as entradas do mês são o líquido dos holerites, o VA/VR e as demais entradas (spec 107)", () => {
  const salary = payslip("2026-10-01", "2026-10-31", 1761949, false, "SALARY", true, 1294727);
  const vacation = payslip("2026-10-01", "2026-10-31", 179045, false, "VACATION", true, 0);
  const va: IncomeEntry = { id: "va", kind: "MEAL_VOUCHER", label: null, amountCents: 99000 };
  const fgts: IncomeEntry = { id: "fgts", kind: "FGTS_BIRTHDAY", label: null, amountCents: 363666 };
  const totals = monthTotals({ cardSpendCents: 390885, pixSpendCents: null, mealVoucherSpendCents: null, payslips: [salary, vacation], entries: [va, fgts] });

  assert.equal(totals.netIncomeCents, 1294727);
  assert.equal(totals.mealVoucherCents, 99000);
  assert.equal(totals.otherIncomeCents, 363666);
  assert.equal(totals.incomeCents, 1294727 + 99000 + 363666);
  assert.equal(totals.balanceCents, totals.incomeCents - 390885);
  // O bruto e o tributável não mudam com o líquido nem com as entradas.
  assert.equal(totals.grossCents, 1761949 + 179045);
  assert.equal(totals.taxableGrossCents, 1761949 + 179045);

  // Uma entrada só de VA/VR não vai para a coluna Outras, e um mês sem holerite não tem Líquido.
  const only = summarizeYear([{ id: "m", month: "2026-10", cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null, payslips: [], entries: [va], documents: [], statements: [] }], 2026);
  assert.deepEqual(only.columns.mealVoucher, { totalCents: 99000, averageCents: 99000, months: 1 });
  assert.equal(only.columns.other.months, 0);
  assert.equal(only.columns.net.months, 0);
  assert.equal(entryName({ kind: "MEAL_VOUCHER", label: null }), "VA/VR");
});

test("os anos vão do mais recente ao mais antigo, sempre com o atual", () => {
  assert.deepEqual(incomeYears([{ month: "2025-01" }, { month: "2026-03" }], 2027), [2027, 2026, 2025]);
});

test("taxa de poupança: balanço como parte das entradas, sem entradas não há taxa", () => {
  assert.equal(savingsRatePercent(758689, 464189), 61);
  assert.equal(savingsRatePercent(1943793, 1526605), 79);
  assert.equal(savingsRatePercent(90000, -22500), -25);
  assert.equal(savingsRatePercent(0, 0), null);
});

test("valor com sinal: o menos vale antes do número, e os campos sem sinal continuam recusando", () => {
  assert.equal(parseSignedAmountInput("-300,00"), -30000);
  assert.equal(parseSignedAmountInput("−1.234,56"), -123456);
  assert.equal(parseSignedAmountInput("R$ -15"), -1500);
  assert.equal(parseSignedAmountInput("-0,5"), -50);
  assert.equal(parseSignedAmountInput("300"), 30000);
  assert.equal(parseSignedAmountInput("-0"), 0);
  assert.equal(Object.is(parseSignedAmountInput("-0,00"), 0), true);
  assert.equal(parseSignedAmountInput("-"), null);
  assert.equal(parseSignedAmountInput("--5"), null);
  assert.equal(parseSignedAmountInput("5-"), null);
  assert.equal(parseSignedAmountInput("+5"), null);
  assert.equal(parseSignedAmountInput("-1,234"), null);
  assert.equal(parseSignedAmountInput(""), null);
  assert.equal(parseAmountInput("-5"), null);
  assert.equal(parseSignedAmountInput(formatAmountInput(-30000)), -30000);
});

test("saída negativa reduz as saídas do mês e aumenta o balanço", () => {
  // PIX de R$ 900,00 num mês e R$ 270,00 de reembolso recebidos no seguinte.
  const reimbursed = month(["2026-10", 900000, 99000, 180000, -27000, 99000]);
  const totals = monthTotals(reimbursed);

  assert.equal(totals.spendCents, 180000 - 27000 + 99000);
  assert.equal(totals.balanceCents, 900000 + 99000 - 252000);
  assert.equal(totals.hasValues, true);
  assert.equal(savingsRatePercent(totals.incomeCents, totals.balanceCents), 75);

  const summary = summarizeYear([reimbursed], 2026);
  assert.deepEqual(summary.columns.pix, { totalCents: -27000, averageCents: -27000, months: 1 });
  assert.equal(summary.totals.spendCents, 252000);
});

test("outras entradas somam nas Entradas, mas ficam fora do bruto e do tributável (spec 100)", () => {
  const fgts: IncomeEntry = { id: "e1", kind: "FGTS_BIRTHDAY", label: null, amountCents: 363666 };
  const sale: IncomeEntry = { id: "e2", kind: "OTHER", label: "Venda do monitor", amountCents: 45000 };
  const salary = payslip("2026-10-01", "2026-10-31", 1761949, false);

  const only = monthTotals(month(["2026-11", null, null, null, null, null], [], [fgts]));
  assert.equal(only.otherIncomeCents, 363666);
  assert.equal(only.mealVoucherCents, 0);
  assert.equal(only.incomeCents, 363666);
  assert.equal(only.balanceCents, 363666);
  assert.equal(only.hasValues, true);
  assert.equal(only.grossCents, 0);
  assert.equal(only.taxableGrossCents, 0);

  // Com o salário no mês, o bruto continua sendo só o do holerite.
  const mixed = monthTotals(month(["2026-10", 1294727, 99000, 390885, 0, null], [salary], [fgts, sale]));
  assert.equal(mixed.otherIncomeCents, 408666);
  assert.equal(mixed.mealVoucherCents, 99000);
  assert.equal(mixed.incomeCents, 1294727 + 99000 + 408666);
  assert.equal(mixed.grossCents, 1761949);
  assert.equal(mixed.taxableGrossCents, 1761949);

  // A coluna da tabela e o total do ano acompanham; mês sem entrada fica fora da coluna.
  const summary = summarizeYear([month(["2026-10", 1294727, 99000, 390885, 0, null], [salary], [fgts, sale]), month(["2026-09", 905294, 99000, 179903, 163635, null])], 2026);
  assert.deepEqual(summary.columns.other, { totalCents: 408666, averageCents: 408666, months: 1 });
  assert.equal(summary.totals.incomeCents, mixed.incomeCents + 905294 + 99000);
});

test("outra entrada: valor positivo, e nome no tipo Outro", () => {
  assert.equal(entryProblem({ kind: "FGTS_BIRTHDAY", label: null, amountCents: 100 }), null);
  assert.equal(entryProblem({ kind: "OTHER", label: " Venda ", amountCents: 100 }), null);
  assert.equal(entryProblem({ kind: "OTHER", label: "  ", amountCents: 100 }), "label");
  assert.equal(entryProblem({ kind: "SALE", label: null, amountCents: 0 }), "amount");
  assert.equal(entryProblem({ kind: "SALE", label: null, amountCents: -5 }), "amount");
  assert.equal(entryName({ kind: "FGTS_BIRTHDAY", label: null }), "FGTS (saque-aniversário)");
  assert.equal(entryName({ kind: "OTHER", label: "Venda do monitor" }), "Venda do monitor");
});

test("rodapé da tabela: total e média de cada coluna, só dos meses com valor", () => {
  const months = [
    ...SHEET_2026.map((row) =>
      month(row, row[0] === "2026-08" ? [payslip("2026-08-01", "2026-08-31", 1249584, false)] : []),
    ),
    month(["2025-12", null, null, null, null, null], [payslip("2025-12-01", "2025-12-31", 945000, false)]),
  ];
  const { columns, launched } = summarizeYear(months, 2026);

  assert.equal(launched, 9);
  assert.deepEqual(columns.income, { totalCents: 8204207, averageCents: Math.round(8204207 / 9), months: 9 });
  assert.deepEqual(columns.spend, { totalCents: 3145781, averageCents: Math.round(3145781 / 9), months: 9 });
  assert.equal(columns.balance.totalCents, 5058426);
  // Setembro só tem VA/VR: a média do líquido considera os oito meses que o têm.
  assert.equal(columns.net.months, 8);
  assert.equal(columns.net.averageCents, Math.round((699289 + 742175 + 828809 + 720732 + 774157 + 1844793 + 819590 + 923262) / 8));
  assert.equal(columns.mealVoucher.months, 9);
  assert.equal(columns.card.months, 8);
  // O bruto vem dos holerites (os da planilha têm bruto igual ao líquido; agosto tem o seu), e dezembro de 2025 é de outro ano.
  const grossTotal = 699289 + 742175 + 828809 + 720732 + 774157 + 1844793 + 819590 + 1249584;
  assert.deepEqual(columns.gross, { totalCents: grossTotal, averageCents: Math.round(grossTotal / 8), months: 8 });
  assert.equal(summarizeYear([], 2026).columns.income.averageCents, 0);
});

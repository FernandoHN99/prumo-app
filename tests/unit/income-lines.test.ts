import assert from "node:assert/strict";
import { test } from "node:test";

import {
  changeLineType,
  checkLine,
  firstLineMessage,
  lineFromEntry,
  lineFromPayslip,
  lineTotals,
  linesPayload,
  LINE_TYPE_LABELS,
  LINE_TYPES,
  lineTypeOptions,
  moveWholeMonthLines,
  newLine,
  suggestedType,
  type LineDraft,
} from "@/modules/income/ui/income-lines";

// Spec 107: a lista única de entradas do formulário "Lançar mês".

const context = { month: "2026-11", employer: "ACME" };
const fresh = (type: Parameters<typeof newLine>[0], key = "k") => newLine(type, { ...context, key });

function salary(overrides: Partial<LineDraft> = {}): LineDraft {
  return { ...fresh("payslip:SALARY"), net: "9.800,00", gross: "14.100,00", ...overrides };
}

test("o seletor oferece só Salário, Férias, 13º, PLR, VA/VR e Outra entrada; o tipo antigo de uma linha gravada continua nela", () => {
  assert.deepEqual(
    lineTypeOptions("payslip:SALARY").map((option) => option.label),
    ["Salário", "Férias", "13º salário", "PLR", "VA/VR", "Outra entrada"],
  );
  assert.deepEqual(lineTypeOptions("entry:OTHER").map((option) => option.value), lineTypeOptions("payslip:VACATION").map((option) => option.value));

  // Reembolso, Venda, Presente, FGTS e Outro holerite não se escolhem, mas uma linha gravada com eles os mostra e salva como está.
  for (const legacy of ["entry:FGTS_BIRTHDAY", "entry:REIMBURSEMENT", "entry:SALE", "entry:GIFT", "payslip:OTHER"] as const) {
    const options = lineTypeOptions(legacy);
    assert.equal(options.length, 7, legacy);
    assert.equal(options.at(-1)?.value, legacy);
    assert.equal(options.at(-1)?.label, LINE_TYPE_LABELS[legacy]);
    // Escolhida outra opção, a linha deixa de listá-lo.
    assert.equal(lineTypeOptions("entry:OTHER").some((option) => option.value === legacy), false);
  }
});

test("os tipos: holerites primeiro, depois as entradas simples, e os dois 'Outro' têm nomes diferentes", () => {
  assert.deepEqual(LINE_TYPES.slice(0, 5), ["payslip:SALARY", "payslip:VACATION", "payslip:THIRTEENTH", "payslip:PROFIT_SHARING", "payslip:OTHER"]);
  assert.deepEqual(LINE_TYPES.slice(5), ["entry:MEAL_VOUCHER", "entry:FGTS_BIRTHDAY", "entry:REIMBURSEMENT", "entry:SALE", "entry:GIFT", "entry:OTHER"]);
  assert.equal(LINE_TYPE_LABELS["entry:MEAL_VOUCHER"], "VA/VR");
  assert.equal(LINE_TYPE_LABELS["payslip:SALARY"], "Salário");
  assert.notEqual(LINE_TYPE_LABELS["payslip:OTHER"], LINE_TYPE_LABELS["entry:OTHER"]);
});

test("a linha nova de holerite começa com o mês inteiro, a última empresa e o tributável do tipo", () => {
  const line = fresh("payslip:THIRTEENTH");
  assert.deepEqual([line.employer, line.startsOn, line.endsOn, line.taxable, line.prorated], ["ACME", "2026-11-01", "2026-11-30", false, false]);
  assert.equal(fresh("entry:MEAL_VOUCHER").startsOn, "2026-11-01");
  // O botão sugere Salário enquanto não há holerite e, depois, o VA/VR.
  assert.equal(suggestedType([]), "payslip:SALARY");
  assert.equal(suggestedType([salary()]), "entry:MEAL_VOUCHER");
  assert.equal(suggestedType([fresh("entry:GIFT")]), "payslip:SALARY");
});

test("trocar o tipo dentro da família refaz o tributável; entre famílias o valor acompanha e volta sem perda", () => {
  const thirteenth = changeLineType(salary(), "payslip:THIRTEENTH", context);
  assert.equal(thirteenth.taxable, false);
  assert.equal(changeLineType(thirteenth, "payslip:SALARY", context).taxable, true);

  // Holerite → VA/VR: o líquido vira o valor (o bruto e o resto ficam guardados na linha).
  const asEntry = changeLineType(salary(), "entry:MEAL_VOUCHER", context);
  assert.equal(asEntry.amount, "9.800,00");
  assert.equal(asEntry.gross, "14.100,00");
  // E de volta: nada se perdeu.
  const back = changeLineType(asEntry, "payslip:SALARY", context);
  assert.deepEqual([back.net, back.gross, back.employer], ["9.800,00", "14.100,00", "ACME"]);

  // Entrada → holerite: o valor vira o líquido, e empresa e período recebem os padrões do mês.
  const typed = { ...fresh("entry:MEAL_VOUCHER"), amount: "1.100,00", employer: "", startsOn: "", endsOn: "" };
  const asPayslip = changeLineType(typed, "payslip:SALARY", context);
  assert.deepEqual([asPayslip.net, asPayslip.employer, asPayslip.startsOn, asPayslip.endsOn], ["1.100,00", "ACME", "2026-11-01", "2026-11-30"]);
  assert.equal(changeLineType(typed, typed.type, context), typed);

  // O valor que está na tela é o que acompanha, nunca um valor antigo guardado do outro lado: ida, edição e volta.
  const corrected = { ...asEntry, amount: "1.100,00" };
  const backAgain = changeLineType(corrected, "payslip:SALARY", context);
  assert.deepEqual([backAgain.net, backAgain.gross], ["1.100,00", "14.100,00"], "o valor corrigido vira o líquido; o bruto continua");
  // No sentido inverso: o líquido corrigido vira o valor da entrada, mesmo havendo um valor antigo guardado.
  const second = changeLineType({ ...backAgain, net: "7.000,00" }, "entry:GIFT", context);
  assert.equal(second.amount, "7.000,00");
  // Um campo limpo na tela também acompanha (fica vazio), em vez de trazer o que havia antes.
  assert.equal(changeLineType({ ...second, amount: "" }, "payslip:SALARY", context).net, "");
});

test("conferência: holerite pede empresa, bruto e líquido (zero vale), entrada pede valor e nome no Outro", () => {
  assert.equal(checkLine("2026-11", salary()).problem, null);
  assert.equal(checkLine("2026-11", salary({ net: "0" })).problem, null);
  assert.equal(checkLine("2026-11", salary({ net: "" })).problem, "net");
  assert.equal(checkLine("2026-11", salary({ net: "-5" })).problem, "net");
  assert.equal(checkLine("2026-11", salary({ net: "10.000.000,00" })).problem, "net");
  assert.equal(checkLine("2026-11", salary({ gross: "0" })).problem, "gross");
  assert.equal(checkLine("2026-11", salary({ employer: " " })).problem, "employer");
  assert.equal(checkLine("2026-11", salary({ type: "payslip:OTHER", label: " " })).problem, "label");
  assert.equal(checkLine("2026-11", salary({ startsOn: "2026-10-31" })).problem, "outside");
  assert.equal(checkLine("", salary()).problem, "dates");

  const va = { ...fresh("entry:MEAL_VOUCHER"), amount: "1.100,00" };
  assert.equal(checkLine("2026-11", va).problem, null);
  assert.equal(checkLine("2026-11", { ...va, amount: "" }).problem, "amount");
  assert.equal(checkLine("2026-11", { ...va, amount: "0" }).problem, "amount");
  assert.equal(checkLine("2026-11", { ...va, amount: "-3" }).problem, "amount");
  assert.equal(checkLine("2026-11", { ...va, type: "entry:OTHER", label: "" }).problem, "label");
  assert.equal(checkLine("2026-11", { ...va, type: "entry:OTHER", label: "Restituição" }).problem, null);

  assert.equal(firstLineMessage([checkLine("2026-11", va)]), null);
  assert.match(firstLineMessage([checkLine("2026-11", va), checkLine("2026-11", salary({ net: "" }))]) ?? "", /líquido de cada holerite/);
  assert.match(firstLineMessage([checkLine("2026-11", { ...va, amount: "" })]) ?? "", /valor maior que zero/);
});

test("prévia: o líquido dos holerites e as entradas somam nas entradas; o bruto vem só dos holerites", () => {
  const thirteenth = salary({ key: "13", type: "payslip:THIRTEENTH", net: "0", gross: "5.000,00", taxable: false });
  const va = { ...fresh("entry:MEAL_VOUCHER", "va"), amount: "1.100,00" };
  const broken = salary({ key: "x", net: "" });
  const totals = lineTotals([salary(), thirteenth, va, broken].map((line) => checkLine("2026-11", line)));

  assert.equal(totals.netCents, 980000);
  assert.equal(totals.entriesCents, 110000);
  assert.equal(totals.incomeCents, 1090000);
  assert.equal(totals.grossCents, 1410000 + 500000);
  assert.equal(totals.taxableGrossCents, 1410000);
  // A linha sem líquido válido não soma, mas conta como holerite.
  assert.equal(totals.payslipCount, 3);

  // O líquido conta assim que é válido, mesmo com a empresa em branco; o bruto espera a linha toda certa.
  const noEmployer = lineTotals([checkLine("2026-11", salary({ employer: "" }))]);
  assert.deepEqual([noEmployer.netCents, noEmployer.incomeCents, noEmployer.grossCents, noEmployer.taxableGrossCents], [980000, 980000, 0, 0]);
  // Valor de entrada inválido (zero, negativo ou vazio) não soma.
  assert.equal(lineTotals([checkLine("2026-11", { ...va, amount: "0" }), checkLine("2026-11", { ...va, amount: "" })]).entriesCents, 0);
});

test("o envio separa holerites e entradas na ordem digitada, com o nome livre só nos tipos Outro", () => {
  const other = { ...fresh("entry:OTHER", "o"), amount: "50,00", label: " Venda " };
  const va = { ...fresh("entry:MEAL_VOUCHER", "va"), amount: "1.100,00", label: "ignorado" };
  const payload = linesPayload([va, salary(), other, salary({ key: "2", type: "payslip:VACATION", employer: " ACME ", label: "ignorado" })]);

  assert.deepEqual(payload.entries, [
    { kind: "MEAL_VOUCHER", label: null, amount: "1.100,00" },
    { kind: "OTHER", label: "Venda", amount: "50,00" },
  ]);
  assert.deepEqual(payload.payslips.map((row) => [row.kind, row.label, row.employer, row.net, row.gross]), [
    ["SALARY", null, "ACME", "9.800,00", "14.100,00"],
    ["VACATION", null, "ACME", "9.800,00", "14.100,00"],
  ]);
});

test("os dados gravados voltam ao formulário, e a troca de mês leva só os holerites do mês inteiro", () => {
  const stored = lineFromPayslip({
    key: "p",
    kind: "SALARY",
    label: null,
    employer: "ACME",
    startsOn: "2026-10-01",
    endsOn: "2026-10-31",
    grossCents: 1410000,
    netCents: 980000,
    prorated: false,
    taxable: true,
  });
  assert.deepEqual([stored.type, stored.net, stored.gross], ["payslip:SALARY", "9.800,00", "14.100,00"]);
  assert.equal(lineFromPayslip({ ...{ key: "p", kind: "SALARY", label: null, employer: "A", startsOn: "", endsOn: "", grossCents: 1, prorated: false, taxable: true }, netCents: null }).net, "");

  const entry = lineFromEntry({ key: "e", kind: "MEAL_VOUCHER", label: null, amountCents: 110000 });
  assert.deepEqual([entry.type, entry.amount], ["entry:MEAL_VOUCHER", "1.100,00"]);

  const partial = lineFromPayslip({ ...{ key: "q", kind: "VACATION", label: null, employer: "A", grossCents: 1, netCents: 0, prorated: true, taxable: true }, startsOn: "2026-10-08", endsOn: "2026-10-13" });
  const moved = moveWholeMonthLines([stored, partial, entry], "2026-10", "2026-11");
  assert.deepEqual([moved[0].startsOn, moved[0].endsOn], ["2026-11-01", "2026-11-30"]);
  assert.deepEqual([moved[1].startsOn, moved[1].endsOn], ["2026-10-08", "2026-10-13"]);
  assert.equal(moved[2], entry);
});

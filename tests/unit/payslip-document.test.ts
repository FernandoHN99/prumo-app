import assert from "node:assert/strict";
import { test } from "node:test";

import { remainingIdentifiers } from "@/modules/documents/domain/redaction";
import { mergePayslipPreview } from "@/modules/income/domain/payslip-merge";
import {
  appearsInText,
  buildPayslipPreview,
  classifyEarning,
  parseBrl,
  parsePaymentDate,
  parseQuantityHours,
  parseReference,
  payslipExtractionSchema,
  payslipJsonSchema,
  realOvertimePercent,
  redactPayslipText,
  type PayslipExtraction,
} from "@/modules/income/domain/payslip-document";

// Spec 101: a leitura do holerite. Os textos são inventados, com a forma dos
// três leiautes reais (sistema antigo, o de dezembro a maio e o novo), e os
// números repetem os casos que importam: o "OVERTIME 25%" que paga 50%, as
// férias que aparecem em dois PDFs e a página com duas vias.

const NEW_LAYOUT = `Demonstrativo de Pagamento

EMPRESA                                CNPJ
EMPRESA EXEMPLO LTDA                   00.000.000/0001-00
ESTAB     CR     FUNÇÃO                DEP   FILH
0001      0001   ANALISTA              0     0
NOME                                   MATRÍCULA
MARIA DA SILVA                         12345
REFERÊNCIA     BCO    AG     CONTA
31/outubro/2026  341  3412  12345678-9
DATA DE PAGAMENTO          SALÁRIO
03/11/2026                 10.000,00/MÊS

CONTA                        QTDE     VENCIMENTOS     DESCONTOS
0010 Salário Base            200      10.000,00
0502 DSR (H.E./Adic.Not.)             200,00
1601 Horas Extras - 75%      4        350,00
3034 OVERTIME 25%            10       750,00
5500 IR Retido                                        1.000,00
5560 INSS                                             800,00
----- BASE / OUTROS -----
5501 Base IR                                          9.000,00
8100 Inss Empregador         20                       2.260,00
VENCIMENTOS     DESCONTOS     LÍQUIDO
TOTAIS          11.300,00     1.800,00     9.500,00`;

const OLD_LAYOUT = `1234-EMPRESA EXEMPLO LTDA                         Demonstrativo de Pagamento de Salário
EMPRESA EXEMPLO LTDA    São Paulo - SP      05/2025     Mensal
CNPJ  00.000.000/0001-00                    CPF: 123.456.789-09
Cadastro   Nome do Funcionário    CBO    Empresa   Local   Departamento   FL
12345      MARIA DA SILVA         100001 1234      1       0001           01
ANALISTA                          Data Admissão:   12/05/2025
Ev  Descrição           Referência    Proventos    Descontos
1   Horas Normais       20 Dias       6.096,77
1518 Alimentação em Ticket/Cartão - RubricaInformativa   450,00
1920 IRRF               27,50 %                    671,16
1950 INSS               14,00 %                    682,17
Banco: 341 Itaú S/A - Agência: 3412 Conta: 12345678-9
Total      6.096,77     1.353,33
4.743,44
Total Líquido
Recebi em: ____/____/____   Assinatura:_______________`;

const line = (code: string | null, description: string, quantity: string | null, amount: string, column: "EARNING" | "DEDUCTION" | "INFORMATIVE") => ({
  code,
  description,
  quantity,
  amount,
  column,
});

const NEW_EXTRACTION: PayslipExtraction = {
  employer: "EMPRESA EXEMPLO LTDA",
  reference: "31/outubro/2026",
  paymentDate: "03/11/2026",
  lines: [
    line("0010", "Salário Base", "200", "10.000,00", "EARNING"),
    line("0502", "DSR (H.E./Adic.Not.)", null, "200,00", "EARNING"),
    line("1601", "Horas Extras - 75%", "4", "350,00", "EARNING"),
    line("3034", "OVERTIME 25%", "10", "750,00", "EARNING"),
    line("5500", "IR Retido", null, "1.000,00", "DEDUCTION"),
    line("5560", "INSS", null, "800,00", "DEDUCTION"),
    line("5501", "Base IR", null, "9.000,00", "INFORMATIVE"),
    line("8100", "Inss Empregador", "20", "2.260,00", "INFORMATIVE"),
  ],
  totals: { earnings: "11.300,00", deductions: "1.800,00", net: "9.500,00" },
};

test("referência: o mês do holerite, em qualquer dos formatos, nunca a data de pagamento", () => {
  assert.equal(parseReference("31/outubro/2026"), "2026-10");
  assert.equal(parseReference("30/Setembro/2026"), "2026-09");
  assert.equal(parseReference("28/fevereiro/2026"), "2026-02");
  assert.equal(parseReference("31/março/2026"), "2026-03");
  assert.equal(parseReference("05/2025"), "2025-05");
  assert.equal(parseReference("12/2025"), "2025-12");
  assert.equal(parseReference("outubro/2026"), "2026-10");
  assert.equal(parseReference("31/10/2026"), "2026-10");
  assert.equal(parseReference("13/2025"), null);
  assert.equal(parseReference("sem data"), null);
  assert.equal(parsePaymentDate("03/11/2026"), "2026-11-03");
  assert.equal(parsePaymentDate("31/02/2026"), null);
  assert.equal(parsePaymentDate(null), null);
});

test("valores e quantidades impressos: só o formato brasileiro, horas em centésimos", () => {
  assert.equal(parseBrl("10.000,00"), 1000000);
  assert.equal(parseBrl("0,00"), 0);
  assert.equal(parseBrl("834,5"), null);
  assert.equal(parseBrl("1234.56"), null);
  assert.equal(parseBrl("1.23,00"), null);
  assert.equal(parseBrl("-5,00"), null);

  assert.equal(parseQuantityHours("200"), 20000);
  assert.equal(parseQuantityHours("173.33"), 17333);
  assert.equal(parseQuantityHours("200:00 hs"), 20000);
  assert.equal(parseQuantityHours("009:00 hs"), 900);
  assert.equal(parseQuantityHours("003:01 hs"), 302);
  assert.equal(parseQuantityHours("20 Dias"), null);
  assert.equal(parseQuantityHours("8 Avos"), null);
  assert.equal(parseQuantityHours("27,50 %"), null);
  assert.equal(parseQuantityHours(null), null);
});

test("classificação das linhas pelos nomes que os holerites usam", () => {
  const expected: [string, ReturnType<typeof classifyEarning>][] = [
    ["Salário Base", "BASE_SALARY"],
    ["Horas Normais", "BASE_SALARY"],
    ["DSR (H.E./Adic.Not.)", "DSR"],
    ["DSR S/Horas Extras Diurnas", "DSR"],
    ["Horas Extras - 75%", "OVERTIME"],
    ["Horas Extras 75%", "OVERTIME"],
    ["OVERTIME 25%", "OVERTIME"],
    ["1/3 Adic Const Fer Rec", "VACATION"],
    ["Media de Férias Rec", "VACATION"],
    ["Férias no Mês", "VACATION"],
    ["13º Salário - Adiantamento", "THIRTEENTH"],
    ["13o Salário Adiantamento", "THIRTEENTH"],
    ["MÉDIA ADTO. 13º SALÁRIO", "THIRTEENTH"],
    ["PLR", "PROFIT_SHARING"],
    ["Participação nos Lucros", "PROFIT_SHARING"],
    ["Alimentação em Ticket/Cartão - RubricaInformativa", "OTHER"],
  ];

  for (const [description, category] of expected) {
    assert.equal(classifyEarning(description), category, description);
  }
});

test("o texto enviado à IA não leva nome, CPF, matrícula nem conta, nos dois leiautes", () => {
  for (const text of [NEW_LAYOUT, OLD_LAYOUT]) {
    const redacted = redactPayslipText(text);

    assert.equal(/MARIA|SILVA/i.test(redacted), false, "nome");
    assert.equal(/12345678-9|123\.456\.789-09|\b12345\b|\b3412\b/.test(redacted), false, "documento, matrícula, agência ou conta");
    assert.deepEqual(remainingIdentifiers(redacted), []);
  }

  const redacted = redactPayslipText(NEW_LAYOUT);
  assert.match(redacted, /REFERÊNCIA: 31\/outubro\/2026/);
  assert.match(redacted, /03\/11\/2026/);
  assert.match(redacted, /10\.000,00/);
  assert.match(redacted, /TOTAIS\s+11\.300,00/);
  assert.match(redactPayslipText(OLD_LAYOUT), /05\/2025/);
  assert.match(redactPayslipText(OLD_LAYOUT), /CNPJ\s+00\.000\.000\/0001-00/);
});

test("valor impresso: inteiro no texto e sem ser pedaço de outro número", () => {
  assert.equal(appearsInText("TOTAIS 11.300,00 1.800,00", "11.300,00"), true);
  assert.equal(appearsInText("TOTAIS 111.300,00", "11.300,00"), false);
  assert.equal(appearsInText("TOTAIS 11.300,001", "11.300,00"), false);
  assert.equal(appearsInText("sem o valor", "11.300,00"), false);
});

test("o adicional vem do valor pago: o OVERTIME 25% de 1,5 vez a hora é 50%", () => {
  assert.equal(realOvertimePercent(1000, 75000, 5000), 50);
  assert.equal(realOvertimePercent(400, 35000, 5000), 75);
  assert.equal(realOvertimePercent(200, 20000, 5000), 100);
  assert.equal(realOvertimePercent(1000, 62500, 5000), null);
  assert.equal(realOvertimePercent(1000, 75000, null), null);
  // Um holerite de exemplo: R$ 5.175,00 por 69 h com a hora a R$ 50,00 (salário de R$ 10.000,00).
  assert.equal(realOvertimePercent(6900, 517500, 1000000 / 200), 50);
});

test("holerite do leiaute novo: um salário só, o adicional pelo valor, e os totais batem", () => {
  const preview = buildPayslipPreview(NEW_EXTRACTION, NEW_LAYOUT);

  assert.equal(preview.competence, "2026-10");
  assert.equal(preview.paymentDate, "2026-11-03");
  assert.equal(preview.grossCents, 1130000);
  assert.equal(preview.netCents, 950000);
  assert.deepEqual(preview.checks, { earnings: true, deductions: true, net: true });
  assert.deepEqual(preview.rows.map((row) => [row.kind, row.grossCents, row.taxable]), [["SALARY", 1130000, true]]);
  assert.deepEqual(preview.hours.normal, { hours: 20000, amountCents: 1000000, hourlyCents: 5000 });
  assert.equal(preview.hours.dsrCents, 20000);
  assert.deepEqual(
    preview.hours.overtime.map((entry) => [entry.hours, entry.amountCents, entry.labelPercent, entry.percent]),
    [[400, 35000, 75, 75], [1000, 75000, 25, 50]],
  );
  assert.deepEqual(preview.warnings.map((warning) => [warning.code, warning.severity]), [["OVERTIME_PERCENT_MISMATCH", "info"]]);
});

test("holerite do leiaute antigo: valor informativo fora dos totais e referência em mês/ano", () => {
  const preview = buildPayslipPreview(
    {
      employer: "1234-EMPRESA EXEMPLO LTDA",
      reference: "05/2025",
      paymentDate: null,
      lines: [
        line("1", "Horas Normais", "20 Dias", "6.096,77", "EARNING"),
        line("1518", "Alimentação em Ticket/Cartão - RubricaInformativa", null, "450,00", "INFORMATIVE"),
        line("1920", "IRRF", "27,50 %", "671,16", "DEDUCTION"),
        line("1950", "INSS", "14,00 %", "682,17", "DEDUCTION"),
      ],
      totals: { earnings: "6.096,77", deductions: "1.353,33", net: "4.743,44" },
    },
    OLD_LAYOUT,
  );

  assert.equal(preview.competence, "2025-05");
  assert.deepEqual(preview.checks, { earnings: true, deductions: true, net: true });
  assert.deepEqual(preview.rows.map((row) => [row.kind, row.grossCents]), [["SALARY", 609677]]);
  assert.equal(preview.hours.normal, null);
  assert.deepEqual(preview.warnings, []);
});

test("valor que não está no texto é recusado, e a soma deixa de bater", () => {
  const invented = { ...NEW_EXTRACTION, lines: NEW_EXTRACTION.lines.map((entry) => (entry.code === "3034" ? { ...entry, amount: "751,00" } : entry)) };
  const preview = buildPayslipPreview(invented, NEW_LAYOUT);
  const codes = preview.warnings.map((warning) => warning.code);

  assert.ok(codes.includes("VALUE_NOT_IN_TEXT"));
  assert.ok(codes.includes("EARNINGS_MISMATCH"));
  assert.equal(preview.checks.earnings, false);
  assert.ok(preview.warnings.every((warning) => warning.code === "OVERTIME_PERCENT_MISMATCH" || warning.severity === "error"));
  // A linha inventada não entra no salário.
  assert.deepEqual(preview.rows.map((row) => row.grossCents), [1055000]);

  const unreadable = buildPayslipPreview({ ...NEW_EXTRACTION, lines: [line("0010", "Salário Base", "200", "10000", "EARNING")] }, NEW_LAYOUT);
  assert.ok(unreadable.warnings.some((warning) => warning.code === "UNREADABLE_AMOUNT"));
  assert.ok(unreadable.warnings.some((warning) => warning.code === "NO_EARNINGS"));
});

test("campo que não é valor ('Dep 00') é ignorado sem erro; ilegível numa linha de valor só é erro se os totais não fecham", () => {
  const extra = (column: "INFORMATIVE" | "EARNING") => ({ ...NEW_EXTRACTION, lines: [...NEW_EXTRACTION.lines, line(null, "Dep", null, "00", column)] });

  const informative = buildPayslipPreview(extra("INFORMATIVE"), NEW_LAYOUT);
  assert.deepEqual(informative.checks, { earnings: true, deductions: true, net: true });
  assert.deepEqual(informative.warnings.map((warning) => warning.code), ["OVERTIME_PERCENT_MISMATCH"]);

  // Numa linha de provento, com os totais fechando, é só um aviso informativo.
  const reconciled = buildPayslipPreview(extra("EARNING"), NEW_LAYOUT);
  assert.deepEqual(reconciled.warnings.map((warning) => [warning.code, warning.severity]), [["UNREADABLE_AMOUNT", "info"], ["OVERTIME_PERCENT_MISMATCH", "info"]]);

  // Se os totais não fecham, o valor ilegível pode ser a causa: erro.
  const broken = buildPayslipPreview({ ...extra("EARNING"), totals: { earnings: "11.301,00", deductions: "1.800,00", net: "9.501,00" } }, `${NEW_LAYOUT}\n11.301,00 9.501,00`);
  assert.equal(broken.warnings.find((warning) => warning.code === "UNREADABLE_AMOUNT")?.severity, "error");
});

test("página com duas vias: só uma conta, e o aviso é só informativo", () => {
  const twice = { ...NEW_EXTRACTION, lines: [...NEW_EXTRACTION.lines, ...NEW_EXTRACTION.lines] };
  const preview = buildPayslipPreview(twice, `${NEW_LAYOUT}\n${NEW_LAYOUT}`);

  assert.deepEqual(preview.checks, { earnings: true, deductions: true, net: true });
  assert.equal(preview.rows[0].grossCents, 1130000);
  assert.deepEqual(preview.warnings.map((warning) => warning.code), ["COPIES_REMOVED", "OVERTIME_PERCENT_MISMATCH"]);
});

test("referência ilegível e totais ausentes são avisos de erro", () => {
  const preview = buildPayslipPreview({ ...NEW_EXTRACTION, reference: "???", totals: { earnings: null, deductions: null, net: null } }, NEW_LAYOUT);

  assert.equal(preview.competence, null);
  assert.deepEqual(preview.checks, { earnings: null, deductions: null, net: null });
  assert.ok(preview.warnings.some((warning) => warning.code === "REFERENCE_UNREADABLE"));
  assert.ok(preview.warnings.some((warning) => warning.code === "NO_TOTALS"));
});

const SEPTEMBER_TEXT = `Salário Base 173.33 9.000,00
DSR 600,00
1/3 Adic Const Fer 500,00
Horas Extras - 75% 18 1.800,00
Media Férias 10,00
Férias no Mês 1.490,00
IR Retido 2.500,00
INSS 800,00
INSS de Ferias 150,00
Líquido Férias 1.800,00
TOTAIS 13.400,00 5.250,00 8.150,00`;

const SEPTEMBER: PayslipExtraction = {
  employer: "1234-ACME DO BRASIL CONSULTORIA LTDA",
  reference: "30/setembro/2026",
  paymentDate: "01/10/2026",
  lines: [
    line("0010", "Salário Base", "173.33", "9.000,00", "EARNING"),
    line("0502", "DSR (H.E./Adic.Not.)", null, "600,00", "EARNING"),
    line("0591", "1/3 Adic Const Fer", null, "500,00", "EARNING"),
    line("1601", "Horas Extras - 75%", "18", "1.800,00", "EARNING"),
    line("2751", "Media Férias", null, "10,00", "EARNING"),
    line("2761", "Férias no Mês", "4", "1.490,00", "EARNING"),
    line("5500", "IR Retido", null, "2.500,00", "DEDUCTION"),
    line("5560", "INSS", null, "800,00", "DEDUCTION"),
    line("5580", "INSS de Ferias", null, "150,00", "DEDUCTION"),
    line("9953", "Líquido Férias", null, "1.800,00", "DEDUCTION"),
  ],
  totals: { earnings: "13.400,00", deductions: "5.250,00", net: "8.150,00" },
};

test("férias no mesmo PDF do salário viram duas linhas, e o que já estava lançado não entra de novo", () => {
  const preview = buildPayslipPreview(SEPTEMBER, SEPTEMBER_TEXT);

  assert.deepEqual(preview.checks, { earnings: true, deductions: true, net: true });
  assert.deepEqual(preview.rows.map((row) => [row.kind, row.grossCents]), [["SALARY", 1140000], ["VACATION", 200000]]);
  assert.deepEqual(preview.hours.overtime.map((entry) => entry.percent), [75]);

  // Mês vazio: as duas linhas entram, com o período do mês todo, a empresa já usada e o líquido somado.
  const fresh = mergePayslipPreview(preview, [], ["ACME"]);
  assert.deepEqual(fresh.added.map((row) => [row.kind, row.employer, row.startsOn, row.endsOn]), [
    ["SALARY", "ACME", "2026-09-01", "2026-09-30"],
    ["VACATION", "ACME", "2026-09-01", "2026-09-30"],
  ]);
  // O líquido do PDF (R$ 8.150,00) fica na linha de Salário; a de férias fica com zero (spec 107).
  assert.deepEqual(fresh.added.map((row) => row.netCents), [815000, 0]);
  assert.match(fresh.notes.join(" "), /ficou no holerite de Salário; as outras linhas ficaram com líquido 0/);

  // O PDF das férias já foi lançado: elas ficam de fora e só o salário entra.
  const after = mergePayslipPreview(preview, [{ kind: "VACATION", grossCents: 200000 }], ["ACME"]);
  assert.deepEqual(after.added.map((row) => row.kind), ["SALARY"]);
  assert.deepEqual(after.skipped.map((row) => row.kind), ["VACATION"]);
  assert.deepEqual(after.added.map((row) => row.netCents), [815000]);
  assert.match(after.notes.join(" "), /entrou no holerite lançado/);
  assert.match(after.notes.join(" "), /As férias de R\$\s2\.000,00 já estava lançado/);

  // O mesmo PDF de novo não acrescenta nada, nem o líquido.
  const again = mergePayslipPreview(preview, [{ kind: "SALARY", grossCents: 1140000 }, { kind: "VACATION", grossCents: 200000 }], ["ACME"]);
  assert.deepEqual(again.added, []);
  assert.deepEqual(again.notes.filter((note) => /líquido/.test(note)), []);
  assert.match(again.notes.join(" "), /já estava lançado: nada foi acrescentado/);
});

test("13º, PLR e empresa: tipo pela descrição, tributável pelo tipo e nome pela lista conhecida", () => {
  const preview = buildPayslipPreview(
    {
      employer: "EMPRESA EXEMPLO LTDA",
      reference: "30/junho/2026",
      paymentDate: "30/06/2026",
      lines: [
        line("0508", "13º Salário - Adiantamento", "12", "5.000,00", "EARNING"),
        line("2764", "MÉDIA ADTO. 13º SALÁRIO", null, "150,00", "EARNING"),
        line("9000", "PLR", null, "1.000,00", "EARNING"),
      ],
      totals: { earnings: "6.150,00", deductions: null, net: "6.150,00" },
    },
    "13º Salário - Adiantamento 12 5.000,00\nMÉDIA ADTO. 13º SALÁRIO 150,00\nPLR 1.000,00\n6.150,00 0,00 6.150,00",
  );

  assert.deepEqual(preview.rows.map((row) => [row.kind, row.grossCents, row.taxable]), [
    ["THIRTEENTH", 515000, false],
    ["PROFIT_SHARING", 100000, false],
  ]);
  assert.equal(mergePayslipPreview(preview, [], ["Outra", "EXEMPLO"]).added[0].employer, "EXEMPLO");
  assert.equal(mergePayslipPreview(preview, [], []).added[0].employer, "EMPRESA EXEMPLO LTDA");
  assert.equal(mergePayslipPreview({ ...preview, competence: null }, [], []).added.length, 0);

  // Sem linha de Salário, o líquido fica na de maior bruto; sem líquido no PDF, o campo fica vazio para digitar.
  assert.deepEqual(mergePayslipPreview(preview, [], []).added.map((row) => [row.kind, row.netCents]), [["THIRTEENTH", 615000], ["PROFIT_SHARING", 0]]);
  const withoutNet = mergePayslipPreview({ ...preview, netCents: null }, [], []);
  assert.deepEqual(withoutNet.added.map((row) => row.netCents), [null, 0]);
  assert.match(withoutNet.notes.join(" "), /não trouxe o líquido/);
});

test("o schema pedido ao modelo vem do mesmo schema que valida a resposta", () => {
  assert.equal("$schema" in payslipJsonSchema, false);
  // O Gemini recusa estes limites no schema; o zod continua conferindo a resposta com eles.
  assert.equal(/maxLength|minLength|maxItems/.test(JSON.stringify(payslipJsonSchema)), false);
  assert.equal(payslipExtractionSchema.safeParse({ ...NEW_EXTRACTION, reference: "x".repeat(41) }).success, false);
  assert.equal(payslipJsonSchema.type, "object");
  assert.deepEqual(Object.keys(payslipJsonSchema.properties as object).sort(), ["employer", "lines", "paymentDate", "reference", "totals"]);
  assert.equal(payslipExtractionSchema.safeParse(NEW_EXTRACTION).success, true);
  assert.equal(payslipExtractionSchema.safeParse({ ...NEW_EXTRACTION, lines: [{ ...NEW_EXTRACTION.lines[0], column: "OUTRA" }] }).success, false);
  assert.equal(payslipExtractionSchema.safeParse({ ...NEW_EXTRACTION, reference: undefined }).success, false);
});

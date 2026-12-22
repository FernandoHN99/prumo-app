import assert from "node:assert/strict";
import { test } from "node:test";

import { equivalentPj } from "@/modules/compensation/domain/comparison";
import { pjNet } from "@/modules/compensation/domain/pj";
import { cltPjForm } from "@/modules/mcp/application/calculator-tools";
import { computeHorizons, DEFAULT_FORM, parseForm, sanitizeDraft, type FormState } from "@/modules/compensation/application/form-model";

// Spec 114: o modelo do formulário, do texto digitado às ofertas do domínio e aos três prazos.

const form = (patch: Partial<FormState> = {}): FormState => ({ ...DEFAULT_FORM, ...patch });

function ready(patch: Partial<FormState>) {
  const parsed = parseForm(form(patch));

  assert.equal(parsed.kind, "ready");
  return parsed.kind === "ready" ? parsed.inputs : (undefined as never);
}

const close = (actual: number, expected: number, tolerance = 0.011) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `esperado ${expected}, veio ${actual}`);

test("sem o valor principal, o formulário está incompleto e não inválido", () => {
  assert.equal(parseForm(form()).kind, "incomplete");
  assert.equal(parseForm(form({ origin: "pj" })).kind, "incomplete");
  assert.equal(parseForm(form({ cltAmount: "0" })).kind, "incomplete");
});

test("texto que não é número destaca o campo, em qualquer aba", () => {
  const parsed = parseForm(form({ cltAmount: "15.000,00", dependents: "abc", cltMeal: "mil" }));

  assert.equal(parsed.kind, "invalid");
  assert.deepEqual(parsed.kind === "invalid" ? [...parsed.fields].sort() : [], ["cltMeal", "dependents"]);
});

test("valores fora da faixa também são inválidos", () => {
  const parsed = parseForm(form({ cltAmount: "15.000,00", daysOff: "45", shortMonths: "12", fgtsReturn: "80" }));

  assert.equal(parsed.kind, "invalid");
  assert.deepEqual(parsed.kind === "invalid" ? [...parsed.fields].sort() : [], ["daysOff", "fgtsReturn", "shortMonths"]);
});

test("a proposta CLT pronta traz reais, inteiros e percentuais em fração", () => {
  const inputs = ready({ cltAmount: "15.000,00", cltMeal: "1.200,00", cltHealth: "900", dependents: "2", cltRaise: "5,5" });

  assert.equal(inputs.origin, "clt");
  close(inputs.clt.gross, 15000);
  close(inputs.clt.mealVoucher, 1200);
  close(inputs.clt.healthPlan, 900);
  assert.equal(inputs.clt.dependents, 2);
  close(inputs.clt.annualRaise, 0.055, 1e-9);
  assert.equal(inputs.shortMonths, 6);
  assert.equal(inputs.assumptions.vacationDaysOff, 30);
  assert.equal(inputs.assumptions.fgtsBirthday, true);
  close(inputs.assumptions.fgtsAnnualReturn, 0.05, 1e-9);
});

test("a alíquota livre e o pró-labore informado chegam ao domínio", () => {
  const inputs = ready({
    cltAmount: "10.000,00",
    regime: "flat",
    flatRate: "6",
    proLabore: "fixed",
    proLaboreAmount: "1.621,00",
  });

  assert.deepEqual(inputs.assumptions.company.regime, { kind: "flat", rate: 0.06 });
  assert.deepEqual(inputs.assumptions.company.proLabore, { kind: "fixed", monthly: 1621 });
});

test("os três prazos: o curto vem do campo, e 1 ano e 5 anos são fixos", () => {
  const inputs = ready({ cltAmount: "15.000,00", shortMonths: "3" });

  assert.deepEqual(
    computeHorizons(inputs, "rights").map((horizon) => horizon.months),
    [3, 12, 60],
  );
});

test("partindo da CLT, o equivalente é a nota do domínio, com a diferença da tabela item a item", () => {
  const inputs = ready({ cltAmount: "15.000,00", cltMeal: "1.200,00", cltHealth: "900,00" });
  const [, year] = computeHorizons(inputs, "rights");
  const direct = equivalentPj(inputs.clt, inputs.pjBase, inputs.assumptions, 12, "rights");

  assert.ok(year.result.ok && direct.ok);
  assert.equal(year.result.kind, "invoice");
  close(year.result.equivalent, direct.invoice);
  close(year.result.clt.total, year.result.pj.total, 1);
});

test("partindo do líquido, o bruto é convertido antes da conta", () => {
  const fromGross = computeHorizons(ready({ cltAmount: "15.000,00" }), "rights")[1];
  const fromNet = computeHorizons(ready({ cltAmount: "11.067,36", cltBasis: "net" }), "rights")[1];

  assert.ok(fromGross.result.ok && fromNet.result.ok);
  close(fromNet.result.equivalent, fromGross.result.equivalent, 1);
});

test("partindo do PJ, o equivalente é o bruto da CLT, com o líquido", () => {
  const inputs = ready({ origin: "pj", pjInvoice: "21.000,00", cltMeal: "1.200,00" });
  const [, year] = computeHorizons(inputs, "rights");

  assert.ok(year.result.ok);
  assert.equal(year.result.kind, "gross");
  assert.ok(year.result.equivalent > 0);
  assert.ok(year.result.net !== undefined && year.result.net < year.result.equivalent);
});

test("quando a nota equivalente passa do limite da busca, o prazo diz isso em vez de mostrar um número", () => {
  const [, year] = computeHorizons(ready({ cltAmount: "9.999.999,00" }), "rights");

  assert.equal(year.result.ok, false);
  assert.equal(year.result.ok ? "" : year.result.reason, "above-limit");
});

test("um salário líquido que nenhum bruto da busca alcança é inválido, não um número errado", () => {
  assert.equal(parseForm(form({ cltAmount: "9.999.999,00", cltBasis: "net" })).kind, "invalid");
});

test("o rascunho do navegador só aceita texto conhecido e volta ao padrão no resto", () => {
  const draft = sanitizeDraft({ origin: "pj", pjInvoice: "21.000,00", regime: "outro", cltAmount: 15000, dependents: "x".repeat(60), extra: "?" });

  assert.equal(draft.origin, "pj");
  assert.equal(draft.pjInvoice, "21.000,00");
  assert.equal(draft.regime, DEFAULT_FORM.regime);
  assert.equal(draft.cltAmount, DEFAULT_FORM.cltAmount);
  assert.equal(draft.dependents, DEFAULT_FORM.dependents);
  assert.deepEqual(sanitizeDraft("lixo"), DEFAULT_FORM);
  assert.deepEqual(sanitizeDraft(null), DEFAULT_FORM);
});

test("optar por não ter o saque-aniversário chega ao domínio, e um valor desconhecido volta ao padrão", () => {
  assert.equal(ready({ cltAmount: "15.000,00", fgtsBirthday: "no" }).assumptions.fgtsBirthday, false);
  assert.equal(sanitizeDraft({ fgtsBirthday: "talvez" }).fgtsBirthday, DEFAULT_FORM.fgtsBirthday);
  assert.equal(sanitizeDraft({ fgtsBirthday: "no" }).fgtsBirthday, "no");
});

test("o PJ informado em líquido é convertido em nota antes da conta", () => {
  const company = { regime: { kind: "simples" as const }, proLabore: { kind: "auto" as const }, fixedCostsMonthly: 400 };
  // Padrão do formulário: 30 dias de férias sem remuneração, ou seja, onze notas por ano.
  const net = pjNet({ invoice: 21000, invoices: 11, months: 12, steadyInvoicesPerYear: 11, company }).net / 12;
  const inputs = ready({ origin: "pj", pjBasis: "net", pjInvoice: net.toFixed(2).replace(".", ",") });

  close(inputs.pjInvoice, 21000, 1);
});

test("um líquido do PJ que nenhuma nota da busca alcança é inválido", () => {
  assert.equal(parseForm(form({ origin: "pj", pjBasis: "net", pjInvoice: "9.999.999,00" })).kind, "invalid");
});

test("a nota do PJ acima do limite do Simples chega à conta de cada prazo como aviso", () => {
  const over = computeHorizons(ready({ origin: "pj", pjInvoice: "450.000,00" }), "rights");
  const normal = computeHorizons(ready({ origin: "pj", pjInvoice: "21.000,00" }), "rights");

  assert.ok(over[1].result.ok && over[1].result.pj.exceedsSimplesLimit);
  assert.ok(normal[1].result.ok && !normal[1].result.pj.exceedsSimplesLimit);
});

test("MCP: os argumentos de calcular_clt_pj viram o mesmo formulário da tela", () => {
  assert.deepEqual(cltPjForm({ partir_de: "clt", valor: 8500.5 }), { ...DEFAULT_FORM, cltAmount: "8500,50" });
  assert.deepEqual(
    cltPjForm({ partir_de: "pj", valor: 15000, valor_e: "liquido", clt: { va_vr: 1000 }, pj: { reajuste_anual_pct: 4.5 }, premissas: { aliquota_livre_pct: 10, saque_aniversario: false } }),
    { ...DEFAULT_FORM, origin: "pj", pjBasis: "net", pjInvoice: "15000,00", cltMeal: "1000,00", pjRaise: "4.5", regime: "flat", flatRate: "10", fgtsBirthday: "no" },
  );
});

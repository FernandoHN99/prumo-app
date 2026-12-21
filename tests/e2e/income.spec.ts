import { expect, test, type Page } from "@playwright/test";

import { decimalToCents } from "@/lib/money";
import { payslipIncomeCents, taxableIncomeCents } from "@/modules/income/domain/income";

import { stubQuoteChecks } from "./support/quote-checks";

// Spec 088: Recebimentos. O usuário dos testes decide o que roda: sem a
// concessão, a área não aparece nem responde; com ela (servidor
// `recebimentos-teste`, E2E_BASE_URL), confere resumo, gráfico, tabela e o
// celular, só lendo.

test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

async function hasIncomeAccess(page: Page) {
  return (await page.request.get("/api/recebimentos/backup")).status() === 200;
}

async function openIncome(page: Page, query = "") {
  await page.goto(`/recebimentos${query}`);
  await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");
}

type MonthRow = {
  month: string;
  cardSpend: string | null;
  pixSpend: string | null;
  mealVoucherSpend: string | null;
};

const cents = (value: unknown) => (value === null || value === undefined ? 0 : Math.round(Number(value) * 100));

/** Abre o "Lançar mês" já num mês livre (um futuro distante), para os cenários que só preenchem. */
async function openLaunch(page: Page, month = "12/2035") {
  await openIncome(page);
  await page.getByRole("button", { name: "Lançar mês" }).click();
  const form = page.getByTestId("income-month-form");
  await expect(form).toBeVisible();
  await expect(form.getByRole("heading", { name: "Lançar mês" })).toBeVisible();
  const field = form.getByRole("textbox", { name: "Mês" });
  await field.fill(month);
  await field.blur();
  await expect(field).toHaveValue(month);
  return form;
}

/** Escolhe o tipo da entrada `index` (a partir de 1) no seletor da linha. */
async function pickType(page: Page, form: ReturnType<Page["getByTestId"]>, index: number, type: string) {
  await form.getByRole("combobox", { name: `Entrada ${index}: tipo` }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
}

test("sem a concessão, Recebimentos não aparece no menu nem responde por URL ou API", async ({ page }) => {
  test.skip(await hasIncomeAccess(page), "O usuário dos testes tem a área; este cenário é do amigo sem ela.");

  await page.goto("/");
  await expect(page.locator('a[href="/recebimentos"]')).toHaveCount(0);
  expect((await page.goto("/recebimentos"))?.status()).toBe(404);
  expect((await page.request.get("/api/recebimentos/backup")).status()).toBe(404);
  const restore = await page.request.post("/api/recebimentos/backup/restore", { data: { mode: "check", backup: {} } });
  expect(restore.status()).toBe(404);
});

test.describe("com a concessão", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await hasIncomeAccess(page)), "O usuário dos testes não tem Recebimentos.");
  });

  test("cards e meses do ano batem com os dados do backup", async ({ page }) => {
    const backup = await (await page.request.get("/api/recebimentos/backup")).json();
    const months = (backup.tables.incomeMonths as (MonthRow & { id: string })[]).map((row) => ({ ...row, month: row.month.slice(0, 7) }));
    const year = new Date().getFullYear();
    const ofYear = months.filter((row) => row.month.startsWith(`${year}-`));
    test.skip(ofYear.length === 0, "Sem meses no ano atual.");

    await openIncome(page);
    // Desde a spec 107 as entradas são o líquido dos holerites e as entradas com tipo (VA/VR, FGTS...).
    const ids = new Set(ofYear.map((row) => row.id));
    const payslips = (backup.tables.incomePayslips as { incomeMonthId: string; netSalary: string }[]).filter((row) => ids.has(row.incomeMonthId));
    const entries = (backup.tables.incomeEntries as { incomeMonthId: string; amount: string }[]).filter((row) => ids.has(row.incomeMonthId));
    const income = payslips.reduce((sum, row) => sum + cents(row.netSalary), 0) + entries.reduce((sum, row) => sum + cents(row.amount), 0);
    const spend = ofYear.reduce((sum, row) => sum + cents(row.cardSpend) + cents(row.pixSpend) + cents(row.mealVoucherSpend), 0);
    await expect(page.getByTestId("income-kpi-income")).toHaveAttribute("data-cents", String(income));
    await expect(page.getByTestId("income-kpi-spend")).toHaveAttribute("data-cents", String(spend));
    await expect(page.getByTestId("income-kpi-balance")).toHaveAttribute("data-cents", String(income - spend));
    await expect(page.getByTestId("income-year-badges").getByRole("button", { name: String(year) })).toHaveAttribute("aria-pressed", "true");

    const desktop = await page.getByTestId("income-table").isVisible();
    await expect(page.getByTestId(desktop ? "income-row" : "income-card")).toHaveCount(ofYear.length);
    if (payslips.length + entries.length > 0 || ofYear.some((row) => [row.cardSpend, row.pixSpend, row.mealVoucherSpend].some((value) => value !== null))) {
      await expect(page.getByTestId("income-chart")).toBeVisible();
    }
  });

  test("o link de um mês abre o formulário dele, com os holerites", async ({ page }) => {
    const backup = await (await page.request.get("/api/recebimentos/backup")).json();
    const withPayslip = (backup.tables.incomePayslips as { incomeMonthId: string }[])[0];
    test.skip(!withPayslip, "Sem holerites.");
    const month = (backup.tables.incomeMonths as (MonthRow & { id: string })[]).find((row) => row.id === withPayslip.incomeMonthId)!.month.slice(0, 7);
    const count = (backup.tables.incomePayslips as { incomeMonthId: string }[]).filter((row) => row.incomeMonthId === withPayslip.incomeMonthId).length;

    await openIncome(page, `?mes=${month}`);
    const form = page.getByTestId("income-month-form");
    await expect(form).toBeVisible();
    await expect(form.getByTestId("income-payslip")).toHaveCount(count);
    await expect(page).not.toHaveURL(/mes=/);
    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  test("o card Salário bruto mostra o bruto tributável do ano (spec 095)", async ({ page }) => {
    const backup = await (await page.request.get("/api/recebimentos/backup")).json();
    const year = String(new Date().getFullYear());
    const yearOf = new Map((backup.tables.incomeMonths as (MonthRow & { id: string })[]).map((row) => [row.id, row.month.slice(0, 4)]));
    const payslips = (backup.tables.incomePayslips as Record<string, unknown>[])
      .filter((row) => yearOf.get(row.incomeMonthId as string) === year)
      .map((row) => ({
        kind: row.kind as "SALARY",
        grossCents: decimalToCents(row.grossSalary as string),
        prorated: row.prorated as boolean,
        taxable: row.taxable as boolean,
        startsOn: (row.startsOn as string).slice(0, 10),
        endsOn: (row.endsOn as string).slice(0, 10),
      }));
    test.skip(payslips.length === 0, "Sem holerites no ano atual.");

    await openIncome(page);
    const gross = payslips.reduce((sum, payslip) => sum + payslipIncomeCents(payslip), 0);
    const taxable = payslips.reduce((sum, payslip) => sum + taxableIncomeCents(payslip), 0);
    await expect(page.getByTestId("income-kpi-gross")).toHaveAttribute("data-cents", String(gross));
    await expect(page.getByTestId("income-kpi-taxable")).toHaveAttribute("data-cents", String(taxable));
    expect(taxable).toBeLessThanOrEqual(gross);
  });

  test("cada holerite tem a marcação Tributável, e o bruto tributável da prévia acompanha", async ({ page }) => {
    const backup = await (await page.request.get("/api/recebimentos/backup")).json();
    const withPayslip = (backup.tables.incomePayslips as { incomeMonthId: string }[])[0];
    test.skip(!withPayslip, "Sem holerites.");
    const month = (backup.tables.incomeMonths as (MonthRow & { id: string })[]).find((row) => row.id === withPayslip.incomeMonthId)!.month.slice(0, 7);

    await openIncome(page, `?mes=${month}`);
    const form = page.getByTestId("income-month-form");
    const preview = form.getByTestId("income-month-preview");
    const box = form.getByRole("checkbox", { name: "Entrada 1: tributável" });
    await expect(preview).toContainText("Bruto tributável");

    // Trocar a marcação muda só o bruto tributável da prévia; nada é salvo.
    const before = await preview.innerText();
    await box.click();
    await expect(async () => expect(await preview.innerText()).not.toBe(before)).toPass();
    await box.click();
    await expect(async () => expect(await preview.innerText()).toBe(before)).toPass();

    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  test("Lançar mês: o botão, o título e a lista única de entradas no lugar do líquido + extras (spec 107)", async ({ page }) => {
    await openIncome(page);
    await expect(page.getByRole("button", { name: "Novo recebimento" })).toHaveCount(0);
    const form = await openLaunch(page);

    // Saem o campo fixo de líquido + extras e o VA/VR fixo; entram a lista com tipo e as abas renomeadas.
    await expect(form.getByRole("textbox", { name: /Salário líquido \+ extras/ })).toHaveCount(0);
    await expect(form.getByRole("textbox", { name: "Entradas: VA/VR" })).toHaveCount(0);
    await expect(form.getByRole("tab", { name: "Lançamento" })).toBeVisible();
    await expect(form.getByRole("tab", { name: /Horas extras pagas/ })).toBeVisible();
    await expect(form.getByTestId("income-payslip")).toHaveCount(0);

    // O primeiro "Adicionar entrada" sugere o Salário: um holerite com líquido e bruto.
    await form.getByRole("button", { name: "Adicionar entrada" }).click();
    await expect(form.getByTestId("income-payslip")).toHaveCount(1);
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário líquido" })).toBeVisible();
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário bruto" })).toBeVisible();
    await expect(form.getByRole("combobox", { name: "Entrada 1: tipo" })).toHaveValue("Salário");

    // O líquido já entra na prévia, antes de a empresa e o bruto estarem preenchidos.
    const preview = form.getByTestId("income-month-preview");
    await form.getByRole("textbox", { name: "Entrada 1: salário líquido" }).fill("9800");
    await expect(preview).toContainText("R$ 9.800,00");

    // Sem líquido nem bruto, o holerite é recusado com a mensagem do campo; nada é salvo.
    await form.getByRole("textbox", { name: "Entrada 1: salário líquido" }).fill("");
    await form.getByRole("button", { name: "Salvar" }).click();
    await expect(form.getByRole("alert").filter({ hasText: /empresa|bruto|líquido/ })).toBeVisible();

    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  test("VA/VR é uma entrada com tipo; o sinal de menos fica só nas saídas (specs 099 e 107)", async ({ page }) => {
    const form = await openLaunch(page);
    const preview = form.getByTestId("income-month-preview");

    await form.getByRole("button", { name: "Adicionar entrada" }).click();
    await pickType(page, form, 1, "VA/VR");
    // A entrada simples só pede o valor: sem empresa, período, líquido nem bruto.
    await expect(form.getByTestId("income-entry")).toHaveCount(1);
    await expect(form.getByTestId("income-payslip")).toHaveCount(0);
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário bruto" })).toHaveCount(0);
    await form.getByRole("textbox", { name: "Entrada 1: valor" }).fill("1000");

    // O botão do sinal só existe nas saídas.
    await expect(form.getByRole("button", { name: /valor negativo/ })).toHaveCount(3);
    await expect(form.getByRole("textbox", { name: "Entrada 1: valor" }).locator("xpath=..").getByRole("button")).toHaveCount(0);

    const pix = form.getByRole("textbox", { name: "Saídas: PIX" });
    await pix.fill("300");
    await form.getByRole("button", { name: "Saídas: PIX: valor negativo" }).click();
    // Sair do campo já formata o valor; o botão só põe o menos na frente.
    await expect(pix).toHaveValue("-300,00");
    await expect(form.getByRole("button", { name: "Saídas: PIX: tirar o sinal de menos" })).toHaveAttribute("aria-pressed", "true");
    await expect(preview).toContainText("−R$ 300,00");
    await expect(preview).toContainText("+R$ 1.300,00");

    // Entrada negativa é recusada, com o campo destacado; nada é salvo.
    const value = form.getByRole("textbox", { name: "Entrada 1: valor" });
    await value.fill("-5");
    await form.getByRole("button", { name: "Salvar" }).click();
    await expect(form).toContainText("Informe um valor maior que zero em cada entrada.");
    await expect(value).toHaveAttribute("aria-invalid", "true");

    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  test("o seletor de tipo só oferece Salário, Férias, 13º, PLR, VA/VR e Outra entrada (spec 107)", async ({ page }) => {
    const form = await openLaunch(page);
    await form.getByRole("button", { name: "Adicionar entrada" }).click();
    await form.getByRole("combobox", { name: "Entrada 1: tipo" }).click();
    await expect(page.getByRole("option")).toHaveText(["Salário", "Férias", "13º salário", "PLR", "VA/VR", "Outra entrada"]);
    await page.keyboard.press("Escape");
    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  test("outra entrada: o nome que a caracteriza e a prévia somam sem salvar (specs 100 e 107)", async ({ page }) => {
    const form = await openLaunch(page);
    const preview = form.getByTestId("income-month-preview");

    await form.getByRole("button", { name: "Adicionar entrada" }).click();
    await pickType(page, form, 1, "VA/VR");
    await expect(form.getByTestId("income-entry")).toHaveCount(1);
    await form.getByRole("textbox", { name: "Entrada 1: valor" }).fill("3636,66");
    await expect(preview).toContainText("R$ 3.636,66");

    // A Outra entrada pede um nome (ex.: Reembolso, venda); o valor precisa ser positivo.
    await pickType(page, form, 1, "Outra entrada");
    await form.getByRole("button", { name: "Salvar" }).click();
    await expect(form).toContainText("Dê um nome à entrada do tipo Outro.");
    await form.getByRole("textbox", { name: "Entrada 1: nome" }).fill("Venda do monitor");
    await form.getByRole("textbox", { name: "Entrada 1: valor" }).fill("0");
    await form.getByRole("button", { name: "Salvar" }).click();
    await expect(form).toContainText("Informe um valor maior que zero em cada entrada.");

    await form.getByRole("button", { name: "Remover" }).first().click();
    await expect(form.getByTestId("income-entry")).toHaveCount(0);
    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  test("trocar o tipo de uma entrada entre holerite e entrada simples leva o valor e não perde o que foi digitado", async ({ page }) => {
    const form = await openLaunch(page);
    await form.getByRole("button", { name: "Adicionar entrada" }).click();
    await form.getByRole("textbox", { name: "Entrada 1: salário líquido" }).fill("9800");
    await form.getByRole("textbox", { name: "Entrada 1: salário bruto" }).fill("14100");

    await pickType(page, form, 1, "VA/VR");
    await expect(form.getByRole("textbox", { name: "Entrada 1: valor" })).toHaveValue("9.800,00");
    await pickType(page, form, 1, "Salário");
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário líquido" })).toHaveValue("9.800,00");
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário bruto" })).toHaveValue("14.100,00");

    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  test("escolher um mês que já tem cadastro traz os dados dele; com algo digitado, pede confirmação (spec 107)", async ({ page }) => {
    const backup = await (await page.request.get("/api/recebimentos/backup")).json();
    const existing = (backup.tables.incomeMonths as (MonthRow & { id: string })[])[0];
    test.skip(!existing, "Sem meses lançados.");
    const competence = existing.month.slice(0, 7);
    const display = `${competence.slice(5, 7)}/${competence.slice(0, 4)}`;
    const payslips = (backup.tables.incomePayslips as { incomeMonthId: string }[]).filter((row) => row.incomeMonthId === existing.id).length;
    const entries = (backup.tables.incomeEntries as { incomeMonthId: string }[]).filter((row) => row.incomeMonthId === existing.id).length;

    // Formulário limpo: escolher o mês abre o lançamento dele, com a nota e os dados preenchidos.
    const form = await openLaunch(page);
    const month = form.getByRole("textbox", { name: "Mês" });
    await month.fill(display);
    await expect(form.getByRole("heading", { name: /^Lançamento de / })).toBeVisible();
    await expect(form.getByTestId("income-month-opened-note")).toContainText("Mês já lançado");
    await expect(form.getByRole("textbox", { name: "Mês" })).toHaveValue(display);
    await expect(form.getByTestId("income-payslip")).toHaveCount(payslips);
    await expect(form.getByTestId("income-entry")).toHaveCount(entries);
    await expect(form.getByRole("button", { name: "Excluir mês" })).toBeVisible();
    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();

    // Com uma entrada digitada, o formulário não descarta nada sem perguntar.
    const typed = await openLaunch(page);
    await typed.getByRole("button", { name: "Adicionar entrada" }).click();
    await pickType(page, typed, 1, "VA/VR");
    await typed.getByRole("textbox", { name: "Entrada 1: valor" }).fill("123");
    await typed.getByRole("textbox", { name: "Mês" }).fill(display);
    const confirm = typed.getByTestId("income-month-switch");
    await expect(confirm).toContainText("já está lançado");
    await expect(confirm).toContainText("descarta o que você digitou");
    // Sair do campo mostra de novo o mês que continua escolhido.
    await typed.getByRole("textbox", { name: "Mês" }).blur();
    await expect(typed.getByRole("textbox", { name: "Mês" })).toHaveValue("12/2035");

    // Manter volta ao que estava, com o valor digitado.
    await confirm.getByRole("button", { name: "Manter o que digitei" }).click();
    await expect(confirm).toBeHidden();
    await expect(typed.getByRole("textbox", { name: "Entrada 1: valor" })).toHaveValue("123,00");

    // Abrir descarta e traz o mês existente.
    await typed.getByRole("textbox", { name: "Mês" }).fill(display);
    await confirm.getByRole("button", { name: /^Abrir / }).click();
    await expect(typed.getByRole("heading", { name: /^Lançamento de / })).toBeVisible();
    await expect(typed.getByTestId("income-payslip")).toHaveCount(payslips);
    await typed.getByRole("button", { name: "Cancelar" }).click();
    await expect(typed).toBeHidden();
  });

  test("tabela larga: o bruto fica nas Entradas, e os totais batem com os cartões", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chrome", "A tabela só aparece a partir de 1420 px.");
    await page.setViewportSize({ width: 1440, height: 900 });
    await openIncome(page);
    const table = page.getByTestId("income-table");
    test.skip(!(await table.isVisible()), "Sem meses no ano atual.");

    const headers = (await table.locator("thead tr").nth(1).locator("th").allTextContents()).map((text) => text.replace(/ref\.$/, "").trim());
    expect(headers).toEqual(["Bruto", "Líquido", "VA/VR", "Outras", "Total", "Cartão", "PIX", "VA/VR", "Total", "Balanço"]);
    await expect(table.locator("thead tr").first().locator("th").nth(1)).toHaveText("Entradas");
    // O bruto é referência: o total de entradas não o soma.
    for (const [total, card] of [["income-total-income", "income-kpi-income"], ["income-total-spend", "income-kpi-spend"], ["income-total-balance", "income-kpi-balance"]]) {
      expect(await page.getByTestId(total).getAttribute("data-cents")).toBe(await page.getByTestId(card).getAttribute("data-cents"));
    }
    await expect(table.locator("tfoot tr")).toHaveCount(2);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });

  test("sem rolagem lateral no celular e no computador", async ({ page }, testInfo) => {
    const widths = testInfo.project.name === "desktop-chrome" ? [1024, 1280, 1420, 1440] : [320, 375, 430];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 860 });
      await openIncome(page);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(scrollWidth, `${width} px`).toBeLessThanOrEqual(innerWidth);
    }
  });
});

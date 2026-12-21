import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";

import { currentPageLink, goToPage, openNav } from "./support/area-nav";
import { stubQuoteChecks } from "./support/quote-checks";

// Specs 098, 105 e 129: Horas extras, a segunda tela de Renda, só de acompanhamento.
// Só leitura: confere os cards contra a tabela, a aba "Horas lançadas" do formulário do mês (a
// folha .xlsx preenche os campos, sem gravar) e a largura no celular. Roda
// no servidor `recebimentos-teste` (E2E_BASE_URL) com o usuário que tem a área
// e as folhas importadas.

test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

async function hasIncomeAccess(page: Page) {
  return (await page.request.get("/api/recebimentos/backup")).status() === 200;
}

async function openOvertime(page: Page) {
  await page.goto("/recebimentos/horas-extras");
  await expect(page.getByTestId("overtime-workspace")).toHaveAttribute("data-hydrated");
}

test("sem a concessão, as Horas extras não respondem por URL nem pela importação", async ({ page }) => {
  test.skip(await hasIncomeAccess(page), "O usuário dos testes tem a área.");
  expect((await page.goto("/recebimentos/horas-extras"))?.status()).toBe(404);
  const response = await page.request.post("/api/recebimentos/horas-extras/importar", { data: { mode: "check", files: [] } });
  expect(response.status()).toBe(404);
});

test.describe("com a concessão", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await hasIncomeAccess(page)), "O usuário dos testes não tem Recebimentos.");
  });

  test("o menu leva de Entradas e saídas às Horas extras e de volta", async ({ page }) => {
    await page.goto("/recebimentos");
    await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");
    await goToPage(page, "Horas extras");
    await expect(page).toHaveURL(/\/recebimentos\/horas-extras/);
    await expect(page.getByTestId("overtime-workspace")).toBeVisible();
    await expect(currentPageLink(await openNav(page))).toHaveText("Horas extras");
    await page.keyboard.press("Escape");
    await goToPage(page, "Entradas e saídas");
    await expect(page).toHaveURL(/\/recebimentos$/);
  });

  test("os cards batem com o total da tabela, que aparece em toda largura", async ({ page }) => {
    await openOvertime(page);
    test.skip((await page.getByTestId("overtime-row").count()) === 0, "Sem meses de horas extras.");

    const hours = async (testId: string) => Number(await page.getByTestId(testId).getAttribute("data-hours"));
    const total = async (testId: string) => Math.round(Number((await page.getByTestId(testId).innerText()).replace(/\./g, "").replace(",", ".")) * 100);
    expect(await hours("overtime-kpi-worked")).toBe(await total("overtime-total-worked"));
    expect(await hours("overtime-kpi-paid")).toBe(await total("overtime-total-paid"));
    expect((await hours("overtime-kpi-overdue")) + (await hours("overtime-kpi-awaiting"))).toBe(await total("overtime-total-open"));
  });

  test("a linha abre o formulário do mês na aba Horas lançadas, com os pagamentos para ler", async ({ page }) => {
    await openOvertime(page);
    // A tela só acompanha: nada de lançar por aqui.
    await expect(page.getByTestId("overtime-declare-button")).toHaveCount(0);
    await expect(page.getByTestId("overtime-payment-button")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Holerites" })).toHaveCount(0);
    const paidRow = page.locator('[data-testid="overtime-row"][data-status="PAID"]').first();
    test.skip((await paidRow.count()) === 0, "Sem mês pago.");
    await paidRow.getByRole("button", { name: /^Abrir / }).filter({ visible: true }).click();

    const form = page.getByTestId("income-month-form");
    await expect(form.getByRole("tab")).toHaveCount(3);
    await expect(form.getByTestId("income-declared-tab")).toHaveAttribute("aria-selected", "true");
    await expect(form.getByTestId("overtime-attach-button")).toBeVisible();
    await expect(form.getByTestId("overtime-declared-total")).toBeVisible();
    await expect(form.getByRole("textbox", { name: "Dia útil, até 2 h/dia" })).toBeEditable();
    // O PDF do holerite não é desta aba.
    await expect(form.getByRole("button", { name: /Ler holerite/ })).toBeHidden();

    const days = form.getByTestId("overtime-days");
    if ((await days.count()) > 0) {
      await expect(days).not.toHaveAttribute("open");
      await days.locator("summary").click();
      await expect(days.getByTestId("overtime-day").first()).toBeVisible();
    }

    // Os pagamentos aparecem sem campos: quem os registra é a aba ao lado.
    await expect(form.getByTestId("overtime-payment-summary")).toContainText("Lançadas");
    const row = form.getByTestId("overtime-payment-row").first();
    await expect(row).toContainText("Holerite de");
    await expect(row.getByTestId("overtime-payment-total")).toContainText("R$");
    await expect(form.getByTestId("overtime-payment-add")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
  });

  test("Lançar mês: a folha anexada preenche o mês, o período e as horas (sem gravar)", async ({ page }) => {
    await page.goto("/recebimentos");
    await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Versão Dividida");
    sheet.getRow(7).values = ["Date", "Week Day", "Worked", "Activities", "Project 1", "Hours"];
    sheet.getRow(8).values = [new Date("2031-11-24T00:00:00.000Z"), "segunda-feira", "Yes", "Teste", "Projeto", 10];
    sheet.getRow(9).values = [new Date("2031-11-25T00:00:00.000Z"), "terça-feira", "Yes", "Teste", "Projeto", 8];
    sheet.getRow(10).values = ["Total"];
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    await page.getByRole("button", { name: "Lançar mês" }).click();
    const form = page.getByTestId("income-month-form");
    await form.getByTestId("income-declared-tab").click();
    await expect(form.getByTestId("overtime-attach-button")).toHaveText("Anexar a folha de horas (.xlsx)");

    // Sem nada de dinheiro digitado, a folha de outro mês leva o formulário para o mês dela.
    await form.getByLabel("Folha de horas").setInputFiles({ name: "11-Novembro.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
    // A primeira leitura compila a rota no servidor de desenvolvimento.
    await expect(form.getByTestId("overtime-attachment-match")).toContainText("2 h", { timeout: 30_000 });
    await expect(form.getByRole("textbox", { name: "Mês", exact: true })).toHaveValue("11/2031");
    await expect(form.getByRole("textbox", { name: "Início da folha" })).not.toHaveValue("");
    await expect(form.getByRole("textbox", { name: "Fim da folha" })).not.toHaveValue("");
    await expect(form.getByTestId("overtime-declared-total")).toContainText("2 h");
    await expect(form.getByTestId("overtime-attach-button")).toHaveText("Trocar a folha de horas (.xlsx)");

    // Remover a folha devolve as horas ao que estava.
    await form.getByTestId("overtime-attachment-match").getByRole("button", { name: "Remover" }).click();
    await expect(form.getByTestId("overtime-attachment-match")).toHaveCount(0);
    await expect(form.getByTestId("overtime-declared-total")).not.toContainText("2 h");

    // Sem dinheiro e sem horas, Salvar não cria um mês vazio.
    await form.getByRole("button", { name: "Salvar" }).click();
    await expect(form).toContainText("Nada para salvar");

    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
  });

  test("sem rolagem lateral no celular e no computador", async ({ page }) => {
    await openOvertime(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    // Sem meses declarados a tela mostra só o convite, sem tabela: a conferência da tabela fica para quem tem meses.
    const table = page.getByTestId("overtime-table");
    const hasTable = (await table.count()) > 0;
    if (page.viewportSize()!.width < 640) {
      for (const width of [320, 375, 430]) {
        await page.setViewportSize({ width, height: 900 });
        if (hasTable) {
          await expect(table.getByRole("columnheader")).toHaveText(["Mês", "Lançadas", "Pagas", "Em aberto"]);
          expect(await page.getByTestId("overtime-table-scroll").evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
        }
        // O WebKit leva um instante para refazer o layout depois de trocar a largura.
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        if (hasTable && width === 375) {
          await table.screenshot({ path: "artifacts/overtime-table-mobile.png" });
        }
      }
    } else if (hasTable) {
      await expect(table.getByRole("columnheader", { name: "Recebido", exact: true })).toBeVisible();
    }
  });

});

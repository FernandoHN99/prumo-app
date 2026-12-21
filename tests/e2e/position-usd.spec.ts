import { expect, test, type Locator, type Page } from "@playwright/test";

import { closeForm, expectFormStep, openEditableMonth, openPositionPage, chooseOption } from "./support/position-form";
import { stubQuoteChecks } from "./support/quote-checks";

// Spec 113: o formulário de movimentação de um ativo em dólar pede o valor em US$ e o câmbio, mostra a prévia
// do que o servidor vai gravar e os avisos; o card de rendimento abre o detalhamento em dólar. Os cenários
// preenchem e cancelam: nunca registram movimentações.
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

// Os ativos que não são em dólar têm nomes que variam por conta ("Bitcoin 01"...): pega o primeiro da lista.
async function nonUsdAsset(page: Page) {
  const link = page.getByTestId("position-row").getByRole("link", { name: /^Bitcoin/ }).first();
  await expect(link).toBeVisible();
  return ((await link.textContent()) ?? "").trim();
}

async function openMovement(page: Page, asset: string) {
  await openPositionPage(page, asset);
  await page.getByRole("button", { name: "Movimentar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Movimentar ${asset}` });
  await expect(dialog).toBeVisible();
  await expectFormStep(dialog, "Movimento");
  return dialog;
}

async function toValues(dialog: Locator) {
  await chooseOption(dialog, "Tipo de movimentação", /^Aporte/);
  await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
  await expectFormStep(dialog, "Valores");
  await chooseOption(dialog, "Como informar", "Pelo valor desta operação");
}

test("ativo em dólar: o formulário pede o US$ e o câmbio e mostra a prévia antes de registrar", async ({ page }) => {
  test.skip(!(await openEditableMonth(page)), "Nenhum mês aberto para editar.");
  const dialog = await openMovement(page, "ETF - VOO");
  await toValues(dialog);

  const usd = dialog.getByTestId("usd-entry");
  await expect(usd).toBeVisible();
  await dialog.getByRole("textbox", { name: "Quantidade movimentada" }).fill("2");
  await usd.getByRole("textbox", { name: "Valor total em US$" }).fill("1000");
  await usd.getByRole("textbox", { name: "Câmbio da operação" }).fill("5");

  // Com US$ e câmbio digitados, o servidor completa o valor em reais: US$ 1000 × 5 = R$ 5.000.
  const preview = dialog.getByTestId("usd-entry-preview");
  await expect(preview).toContainText("US$ 1000");
  await expect(preview).toContainText("câmbio 5");
  await expect(preview).toContainText("5.000,00");
  await expect(dialog.getByRole("button", { name: "Conferir movimento" })).toBeEnabled();
  await closeForm(dialog);
});

test("ativo em dólar: um câmbio longe do cotado avisa sem bloquear", async ({ page }) => {
  test.skip(!(await openEditableMonth(page)), "Nenhum mês aberto para editar.");
  const dialog = await openMovement(page, "ETF - VOO");
  await toValues(dialog);

  const usd = dialog.getByTestId("usd-entry");
  await dialog.getByRole("textbox", { name: "Quantidade movimentada" }).fill("1");
  // O preço por cota (US$ 1) está muito abaixo da cotação do mês: só avisa.
  await usd.getByRole("textbox", { name: "Valor total em US$" }).fill("1");
  await usd.getByRole("textbox", { name: "Câmbio da operação" }).fill("5");
  await expect(dialog.getByTestId("usd-entry-warning").first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Conferir movimento" })).toBeEnabled();
  await closeForm(dialog);
});

test("ativo que não é em dólar não pede o valor em US$", async ({ page }) => {
  test.skip(!(await openEditableMonth(page)), "Nenhum mês aberto para editar.");
  const dialog = await openMovement(page, await nonUsdAsset(page));
  await toValues(dialog);
  await expect(dialog.getByTestId("usd-entry")).toHaveCount(0);
  await closeForm(dialog);
});

test("o card de rendimento abre o detalhamento em dólar, só nas posições em dólar", async ({ page }) => {
  test.skip(!(await openEditableMonth(page)), "Nenhum mês aberto para editar.");
  await openPositionPage(page, "ETF - VOO");
  const trigger = page.getByTestId("position-usd-breakdown");
  await expect(trigger).toBeVisible();
  await trigger.click();
  // Com US$ gravado, o detalhamento; sem ele (dados antigos), o aviso de como completar.
  await expect(page.getByTestId("position-usd-details").or(page.getByTestId("position-usd-missing"))).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/posicoes");
  await openPositionPage(page, await nonUsdAsset(page));
  await expect(page.getByTestId("position-usd-breakdown")).toHaveCount(0);
});

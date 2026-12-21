import { expect, test, type Page } from "@playwright/test";

import { openNav } from "./support/area-nav";
import { SIGNED_OUT } from "./support/auth";
import { createAccount, SCHEMA, signIn, uniqueEmail } from "./support/mcp";
import { stubQuoteChecks } from "./support/quote-checks";

// Spec 135: calculadora de dieta, a tela de metas do NutrIA. Só conta no navegador, sem gravar nada. Cada cenário
// cria uma conta nova (contas novas nascem com a calculadora ligada) num servidor com schema de teste
// (E2E_BASE_URL e E2E_MCP_SCHEMA). Os números são os dos unitários: homem, 30 anos, 80 kg, 180 cm, moderado, perder
// peso → TMB 1.780, gasto 2.759, meta 2.207, 200 g de proteína, 48 g de gordura e 244 g de carboidrato.
test.skip(!SCHEMA, "Defina E2E_MCP_SCHEMA com o schema de teste do servidor (por exemplo, teste).");
test.use({ storageState: SIGNED_OUT });

test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
  const email = uniqueEmail();
  createAccount(email);
  await page.goto("/entrar");
  await signIn(page, email);
  await expect(page).not.toHaveURL(/\/entrar/, { timeout: 30_000 });
});

async function openCalculator(page: Page) {
  await page.goto("/calculadora-dieta");
  await expect(page.getByTestId("diet-calculator-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });
}

async function fillProfile(page: Page) {
  await page.getByTestId("diet-age").fill("30");
  await page.getByTestId("diet-weight").fill("80");
  await page.getByTestId("diet-height").fill("180");
  await page.getByRole("combobox", { name: "Nível de atividade" }).click();
  await page.getByRole("option", { name: /Moderado/ }).click();
  await page.getByTestId("diet-goal-loss").click();
}

test("a conta nova vê a calculadora em Ferramentas e calcula as metas do perfil", async ({ page }) => {
  await page.goto("/");
  const nav = await openNav(page);
  await nav.getByTestId("area-link-diet-calculator").click();
  await expect(page).toHaveURL(/\/calculadora-dieta$/, { timeout: 30_000 });
  await expect(page.getByTestId("diet-calculator-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });

  await expect(page.getByTestId("diet-calculate")).toBeDisabled();
  await fillProfile(page);
  await page.getByTestId("diet-calculate").click();

  await expect(page.getByTestId("diet-bmr")).toHaveText("1.780 kcal");
  await expect(page.getByTestId("diet-tdee")).toHaveText("2.759 kcal");
  await expect(page.getByTestId("diet-goal-kcal")).toHaveValue("2207");
  await expect(page.getByTestId("diet-protein")).toHaveValue("200");
  await expect(page.getByTestId("diet-fat")).toHaveValue("48");
  await expect(page.getByTestId("diet-carbs")).toHaveValue("244");
  await expect(page.getByTestId("diet-perkg-protein")).toHaveText("2,5");
  await expect(page.getByTestId("diet-limit-protein")).toHaveText("até 200 g");
  await expect(page.getByTestId("diet-status")).toHaveAttribute("data-state", "reached");
  await expect(page.getByTestId("diet-goal-context")).toContainText("−20%");

  // Mudar o perfil não mexe nas metas: a tela só avisa.
  await page.getByTestId("diet-weight").fill("82");
  await expect(page.getByTestId("diet-stale")).toBeVisible();
  await expect(page.getByTestId("diet-protein")).toHaveValue("200");

  // O rascunho volta depois de recarregar.
  await openCalculator(page);
  await expect(page.getByTestId("diet-weight")).toHaveValue("82");
  await expect(page.getByTestId("diet-goal-kcal")).toHaveValue("2207");
});

test("meta digitada limpa os macros; o indicador mostra o que falta e completa com carboidrato", async ({ page }) => {
  await openCalculator(page);
  await fillProfile(page);
  await page.getByTestId("diet-calculate").click();
  await expect(page.getByTestId("diet-protein")).toHaveValue("200");

  await page.getByTestId("diet-goal-kcal").fill("2000");
  for (const macro of ["protein", "fat", "carbs"]) await expect(page.getByTestId(`diet-${macro}`)).toHaveValue("");
  await expect(page.getByTestId("diet-status")).toContainText("faltam 2.000 kcal");

  await page.getByTestId("diet-protein").fill("150");
  await page.getByTestId("diet-fat").fill("60");
  await page.getByTestId("diet-carbs").fill("195");
  await expect(page.getByTestId("diet-status")).toHaveAttribute("data-state", "missing");
  await expect(page.getByTestId("diet-status")).toContainText("1.920");
  await expect(page.getByTestId("diet-status")).toContainText("faltam 80 kcal");
  await expect(page.getByTestId("diet-limit-protein")).toHaveText("até 170 g");

  // O campo não aceita mais do que cabe na meta.
  await page.getByTestId("diet-protein").pressSequentially("9");
  await expect(page.getByTestId("diet-protein")).toHaveValue("170");
  await page.getByTestId("diet-protein").fill("150");

  // Com um campo vazio, o "Completar" é dele: a pessoa ainda está distribuindo aquele macro.
  await page.getByTestId("diet-protein").fill("");
  await expect(page.getByTestId("diet-complete")).toHaveText("Completar com proteína (170 g)");
  await page.getByTestId("diet-protein").fill("150");

  await expect(page.getByTestId("diet-complete")).toHaveText("Completar com carboidrato (+20 g)");
  await page.getByTestId("diet-complete").click();
  await expect(page.getByTestId("diet-carbs")).toHaveValue("215");
  await expect(page.getByTestId("diet-status")).toHaveAttribute("data-state", "reached");
  await expect(page.getByTestId("diet-status")).toContainText("Meta atingida");
  await expect(page.getByTestId("diet-complete")).toHaveCount(0);
});

test("ajustes que levam proteína e gordura acima da meta mostram o erro com os números", async ({ page }) => {
  await openCalculator(page);
  await fillProfile(page);

  await page.getByTestId("diet-settings").click();
  await expect(page.getByTestId("diet-settings-dialog")).toBeVisible();
  await page.getByTestId("diet-setting-fatMale").fill("5");
  await page.getByTestId("diet-settings-done").click();
  await expect(page.getByTestId("diet-settings-dialog")).toBeHidden();

  await page.getByTestId("diet-calculate").click();
  // 200 g de proteína (800 kcal) e 400 g de gordura (3.600 kcal) contra a meta de 2.207 kcal.
  await expect(page.getByTestId("diet-error")).toContainText("4.400 kcal");
  await expect(page.getByTestId("diet-goal-kcal")).toHaveValue("");

  await page.getByTestId("diet-settings").click();
  await page.getByTestId("diet-settings-reset").click();
  await expect(page.getByTestId("diet-setting-fatMale")).toHaveValue("0,6");
  await page.getByTestId("diet-settings-done").click();
  await page.getByTestId("diet-calculate").click();
  await expect(page.getByTestId("diet-fat")).toHaveValue("48");
});

test("sem rolagem lateral a 320 e a 390 px", async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await openCalculator(page);
    await fillProfile(page);
    await page.getByTestId("diet-calculate").click();
    await expect(page.getByTestId("diet-status")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

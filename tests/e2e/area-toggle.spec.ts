import { expect, test, type Page } from "@playwright/test";

import { openNav } from "./support/area-nav";
import { SIGNED_OUT } from "./support/auth";
import { createAccount, SCHEMA, signIn, uniqueEmail } from "./support/mcp";
import { stubQuoteChecks } from "./support/quote-checks";

// Spec 121: o usuário liga as áreas que quer usar na Configuração. Cada cenário cria uma conta nova (as contas novas
// nascem com Investimentos e CLT × PJ ligados) num servidor com schema de teste (E2E_BASE_URL e E2E_MCP_SCHEMA), sem
// tocar na conta compartilhada dos outros cenários.
test.skip(!SCHEMA, "Defina E2E_MCP_SCHEMA com o schema de teste do servidor (por exemplo, teste).");
test.use({ storageState: SIGNED_OUT });

test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

async function newAccount(page: Page) {
  const email = uniqueEmail();
  createAccount(email);
  await page.goto("/entrar");
  await signIn(page, email);
  await expect(page).not.toHaveURL(/\/entrar/, { timeout: 30_000 });
}

/**
 * Se a página abre ou responde 404. As telas têm `loading.tsx`, então o Next já mandou o cabeçalho 200 quando `notFound()`
 * roda, e o 404 vem no corpo da resposta (o marcador do erro) em vez de no status: confere os dois.
 */
async function pageState(page: Page, path: string): Promise<"open" | "notfound"> {
  const response = await page.request.get(path);

  if (response.status() === 404) return "notfound";
  return /NEXT_HTTP_ERROR_FALLBACK;404/.test(await response.text()) ? "notfound" : "open";
}

const toggle = (page: Page, area: string) => page.getByTestId(`area-toggle-${area}`);

async function openSettings(page: Page) {
  await page.goto("/configuracao");
  await expect(page.getByTestId("areas-section")).toBeVisible({ timeout: 30_000 });
}

test("a conta nova nasce com Investimentos, CLT × PJ e a calculadora de dieta, e a Configuração mostra o que está ligado", async ({ page }) => {
  await newAccount(page);
  await expect(page).toHaveURL(/\/$/);

  const nav = await openNav(page);
  await expect(nav.getByTestId("area-link-investments")).toBeVisible();
  await expect(nav.getByTestId("area-link-clt-pj")).toBeVisible();
  await expect(nav.getByTestId("area-link-diet-calculator")).toBeVisible();
  await expect(nav.getByTestId("area-link-medications")).toHaveCount(0);
  await expect(nav.getByTestId("area-link-family-expenses")).toHaveCount(0);
  await expect(nav.getByTestId("page-link-family-expenses")).toHaveCount(0);
  await expect(nav.getByTestId("area-link-income")).toHaveCount(0);

  await openSettings(page);
  for (const area of ["INVESTMENTS", "CLT_PJ", "DIET_CALCULATOR"]) await expect(toggle(page, area)).toBeChecked();
  for (const area of ["PENSION", "FAMILY_EXPENSES", "INCOME", "HEALTH"]) await expect(toggle(page, area)).not.toBeChecked();
  // Sem a área ligada ela não existe: a página responde 404.
  for (const path of ["/remedios", "/gastos-familiares", "/recebimentos", "/previdencia"]) {
    expect(await pageState(page, path), path).toBe("notfound");
  }
});

test("ligar Remédios na Configuração põe a área no menu e abre a página; desligar tira e volta ao 404", async ({ page }) => {
  await newAccount(page);
  await openSettings(page);

  await toggle(page, "HEALTH").click();
  await expect(page.getByTestId("areas-message")).toContainText("Remédios ligado.");
  await expect(toggle(page, "HEALTH")).toBeChecked();

  const nav = await openNav(page);
  await expect(nav.getByTestId("area-link-medications")).toBeVisible({ timeout: 20_000 });
  expect(await pageState(page, "/remedios")).toBe("open");
  await nav.getByTestId("area-link-medications").click();
  await expect(page).toHaveURL(/\/remedios$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Remédios" })).toBeVisible();
  // Espera a tela assentar antes de sair dela: uma navegação em curso interromperia o `goto` seguinte.
  await expect(page.getByTestId("medications-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });

  await openSettings(page);
  await toggle(page, "HEALTH").click();
  await expect(page.getByTestId("areas-message")).toContainText("Remédios desligado. Os dados continuam guardados.");
  await expect(toggle(page, "HEALTH")).not.toBeChecked();
  expect(await pageState(page, "/remedios")).toBe("notfound");
  await expect((await openNav(page)).getByTestId("area-link-medications")).toHaveCount(0, { timeout: 20_000 });
});

test("a escolha vale depois de recarregar, e a Previdência depende de Investimentos", async ({ page }) => {
  await newAccount(page);
  await openSettings(page);

  await toggle(page, "PENSION").click();
  await expect(page.getByTestId("areas-message")).toContainText("Previdência ligado.");
  await page.reload();
  await expect(toggle(page, "PENSION")).toBeChecked();
  expect(await pageState(page, "/previdencia")).toBe("open");

  await toggle(page, "INVESTMENTS").click();
  await expect(page.getByTestId("areas-message")).toContainText("Investimentos desligado.");
  await expect(toggle(page, "PENSION")).toBeDisabled();
  await expect(page.getByTestId("areas-section")).toContainText("Precisa de Investimentos ligado.");
  // Previdência é tela de Investimentos: some junto, mesmo ligada.
  expect(await pageState(page, "/previdencia")).toBe("notfound");
  expect(await pageState(page, "/posicoes")).toBe("notfound");
  expect((await page.request.get("/api/backup")).status()).toBe(404);
});

test("sem Investimentos a entrada leva à primeira área ligada, e sem nenhuma leva à Configuração", async ({ page }) => {
  await newAccount(page);
  await openSettings(page);

  // A chave muda na hora (otimista); o aviso confirma que o servidor gravou.
  await toggle(page, "INVESTMENTS").click();
  await expect(page.getByTestId("areas-message")).toContainText("Investimentos desligado.");
  await page.goto("/");
  await expect(page).toHaveURL(/\/clt-pj$/, { timeout: 30_000 });

  await openSettings(page);
  await toggle(page, "CLT_PJ").click();
  await expect(page.getByTestId("areas-message")).toContainText("CLT × PJ desligado.");
  await page.goto("/");
  await expect(page).toHaveURL(/\/calculadora-dieta$/, { timeout: 30_000 });

  await openSettings(page);
  await toggle(page, "DIET_CALCULATOR").click();
  await expect(page.getByTestId("areas-message")).toContainText("Calculadora de dieta desligado.");
  expect(await pageState(page, "/calculadora-dieta")).toBe("notfound");
  await page.goto("/");
  await expect(page).toHaveURL(/\/configuracao$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Configuração" })).toBeVisible();
  await expect(page.getByTestId("areas-section")).toBeVisible();

  // Voltar a ligar traz a área de volta.
  await toggle(page, "INVESTMENTS").click();
  await expect(page.getByTestId("areas-message")).toContainText("Investimentos ligado.");
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("nav-trail")).toBeVisible({ timeout: 30_000 });
});

test("Gastos familiares aparece direto no menu sozinho, e dentro de Renda quando as duas estão ligadas", async ({ page }) => {
  await newAccount(page);
  await openSettings(page);

  await toggle(page, "FAMILY_EXPENSES").click();
  await expect(page.getByTestId("areas-message")).toContainText("Gastos familiares ligado.");
  await expect((await openNav(page)).getByTestId("area-link-family-expenses")).toBeVisible({ timeout: 20_000 });

  // Recarrega: no celular a gaveta aberta cobriria a próxima chave.
  await openSettings(page);
  await toggle(page, "INCOME").click();
  await expect(page.getByTestId("areas-message")).toContainText("Renda ligado.");
  await page.goto("/gastos-familiares");
  const nav = await openNav(page);
  await expect(nav.getByTestId("area-link-income")).toBeVisible();
  await expect(nav.getByTestId("page-link-family-expenses")).toHaveAttribute("aria-current", "page");
  await expect(nav.getByTestId("area-link-family-expenses")).toHaveCount(0);
});

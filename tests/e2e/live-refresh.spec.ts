import { expect, test, type Page } from "@playwright/test";

import { AUTH_STATE } from "./support/auth";
import { stubQuoteChecks } from "./support/quote-checks";

// Spec 122: a tela aberta se atualiza sozinha quando os dados mudam fora dela (outro aparelho, o MCP). Roda no servidor
// `saude-teste` (E2E_BASE_URL, schema `teste`) e usa a Saúde por ser a tela mais simples de gravar; o mecanismo é o mesmo
// de todas as telas (a marca de mudança vem de gatilhos do banco e o `LiveRefresh` está no `AppFrame`).
// A consulta é de 15 s: os cenários esperam até ~40 s.
test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

const unique = () => `Ao vivo ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function createMedication(page: Page, name: string) {
  await page.goto("/remedios");
  await expect(page.getByTestId("medications-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });
  await page.getByTestId("medication-new").first().click();
  const dialog = page.getByTestId("medication-dialog");
  await dialog.getByTestId("medication-name").fill(name);
  await dialog.getByTestId("medication-dose").fill("0,25");
  await dialog.getByTestId("medication-save").click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/remedio=/, { timeout: 20_000 });
  return new URL(page.url()).searchParams.get("remedio")!;
}

/** Outro aparelho da mesma conta registra uma dose, sem a primeira tela saber. */
async function registerFromAnotherDevice(page: Page, medicationId: string) {
  const baseURL = test.info().project.use.baseURL ?? process.env.E2E_BASE_URL;
  const other = await page.context().browser()!.newContext({ baseURL, storageState: AUTH_STATE });

  try {
    const second = await other.newPage();
    await stubQuoteChecks(second);
    await second.goto(`/remedios?remedio=${medicationId}`);
    await expect(second.getByTestId("medications-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });
    await second.getByTestId("register-dose").click();
    await second.getByTestId("dose-dialog").getByTestId("dose-save").click();
    await expect(second.getByTestId("dose-dialog")).toBeHidden({ timeout: 20_000 });
    await expect(second.getByTestId("kpi-doses")).toHaveText("1");
  } finally {
    await other.close();
  }
}

test("a tela aberta se atualiza sozinha quando outro aparelho registra uma dose", async ({ page }) => {
  const id = await createMedication(page, unique());
  await expect(page.getByTestId("kpi-doses")).toHaveText("0");

  await registerFromAnotherDevice(page, id);

  await expect(page.getByTestId("kpi-doses")).toHaveText("1", { timeout: 45_000 });
  await expect(page.getByTestId("dose-row")).toHaveCount(1);
});

test("com um diálogo aberto a tela espera, e atualiza assim que ele fecha", async ({ page }) => {
  const id = await createMedication(page, unique());
  await page.getByTestId("register-dose").click();
  const dialog = page.getByTestId("dose-dialog");
  await dialog.getByTestId("dose-reason").fill("Texto que não pode sumir");

  await registerFromAnotherDevice(page, id);

  // Mais que uma consulta inteira (15 s): nada mudou embaixo de quem digita.
  await page.waitForTimeout(20_000);
  await expect(dialog.getByTestId("dose-reason")).toHaveValue("Texto que não pode sumir");
  await expect(page.getByTestId("kpi-doses")).toHaveText("0");

  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("kpi-doses")).toHaveText("1", { timeout: 15_000 });
});

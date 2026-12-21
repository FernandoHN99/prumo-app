import { expect, test, type Page } from "@playwright/test";

import { openNav } from "./support/area-nav";
import { stubQuoteChecks } from "./support/quote-checks";

// Spec 120: Saúde › Remédios. Grava dados, então roda só no servidor `saude-teste` (E2E_BASE_URL, schema `teste`), cujo
// usuário de teste tem a concessão `HEALTH`; nunca sobre os dados reais. Cada cenário cria o próprio remédio com um nome
// único (os projetos do Playwright rodam em paralelo na mesma conta) e escolhe o remédio pelo selo, nunca pela posição.
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function openMedications(page: Page, query = "") {
  await page.goto(`/remedios${query}`);
  await expect(page.getByTestId("medications-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });
}

/** Cadastra um remédio pelo selo "Novo remédio" (ou pelo botão do estado vazio) e espera ele ficar escolhido. */
async function createMedication(page: Page, name: string, dose = "0,25") {
  await openMedications(page);
  await page.getByTestId("medication-new").first().click();
  const dialog = page.getByTestId("medication-dialog");
  await dialog.getByTestId("medication-name").fill(name);
  await dialog.getByTestId("medication-dose").fill(dose);
  await dialog.getByTestId("medication-save").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("medication-chip").filter({ hasText: name })).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });
  await expect(page.getByTestId("medication-summary")).toContainText(name);
}

async function chooseMedication(page: Page, name: string) {
  await page.getByTestId("medication-chip").filter({ hasText: name }).click();
  await expect(page.getByTestId("medication-chip").filter({ hasText: name })).toHaveAttribute("aria-pressed", "true");
}

async function registerDose(page: Page, options: { reason?: string; amount?: string; time?: string } = {}) {
  await page.getByTestId("register-dose").click();
  const dialog = page.getByTestId("dose-dialog");
  await expect(dialog).toBeVisible();

  if (options.amount) await dialog.getByTestId("dose-amount").fill(options.amount);
  if (options.reason) await dialog.getByTestId("dose-reason").fill(options.reason);

  if (options.time) {
    await dialog.getByTestId("dose-when-toggle").click();
    await dialog.getByTestId("dose-time").fill(options.time);
  }

  await dialog.getByTestId("dose-save").click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

const value = (page: Page, testId: string) => page.getByTestId(testId);

test("a barra lateral mostra o grupo Saúde com a área Remédios, e a tela abre", async ({ page }) => {
  await page.goto("/");
  const nav = await openNav(page);

  await expect(nav.getByText("Saúde", { exact: true })).toBeVisible();
  await nav.getByTestId("area-link-medications").click();

  await expect(page).toHaveURL(/\/remedios$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Remédios" })).toBeVisible();
  await expect(page.getByTestId("medications-view")).toBeVisible();
});

test("cadastra um remédio e registra a dose em dois toques, com a dose padrão já preenchida", async ({ page }) => {
  const name = unique("Alprazolam");
  await createMedication(page, name);
  await expect(page.getByTestId("medication-summary")).toContainText("dose padrão 0,25 mg");
  await expect(value(page, "kpi-doses")).toHaveText("0");

  await page.getByTestId("register-dose").click();
  const dialog = page.getByTestId("dose-dialog");
  await expect(dialog.getByTestId("dose-amount")).toHaveValue("0,25");
  await expect(dialog.getByTestId("dose-when-now")).toHaveText("Agora");
  await dialog.getByTestId("dose-save").click();

  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText("Dose registrada.")).toBeVisible();
  await expect(value(page, "kpi-doses")).toHaveText("1");
  await expect(value(page, "kpi-total")).toHaveText("0,25 mg");
  await expect(value(page, "kpi-days")).toHaveText("1");
  await expect(value(page, "kpi-last")).toContainText("Hoje,");
  await expect(page.getByTestId("dose-row")).toHaveCount(1);
  await expect(page.getByTestId("dose-row")).toContainText("0,25 mg");
  await expect(page.getByTestId("dose-chart")).toHaveAttribute("data-granularity", "day");
});

test("o motivo e uma hora de antes aparecem no histórico, e a soma do dia vai no cabeçalho", async ({ page }) => {
  await createMedication(page, unique("Melatonina"), "3");
  await registerDose(page, { reason: "Não consegui dormir", time: "00:01" });
  await registerDose(page, { amount: "1,5" });

  await expect(value(page, "kpi-doses")).toHaveText("2");
  await expect(value(page, "kpi-total")).toHaveText("4,5 mg");
  await expect(page.getByTestId("dose-day")).toHaveCount(1);
  await expect(page.getByTestId("dose-day")).toContainText("2 doses · 4,5 mg");
  await expect(page.getByTestId("dose-row").filter({ hasText: "00:01" })).toContainText("3 mg");
  await expect(page.getByTestId("dose-reason-text")).toHaveText("Não consegui dormir");
});

test("corrige a dose e o motivo, e apagar pede confirmação", async ({ page }) => {
  await createMedication(page, unique("Corrigir"));
  await registerDose(page);

  await page.getByTestId("dose-edit").click();
  const dialog = page.getByTestId("dose-dialog");
  await expect(dialog.getByTestId("dose-amount")).toHaveValue("0,25");
  await expect(dialog.getByTestId("dose-time")).not.toHaveValue("");
  await dialog.getByTestId("dose-amount").fill("0,5");
  await dialog.getByTestId("dose-reason").fill("Corrigida");
  await dialog.getByTestId("dose-save").click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  await expect(value(page, "kpi-total")).toHaveText("0,5 mg");
  await expect(page.getByTestId("dose-reason-text")).toHaveText("Corrigida");

  await page.getByTestId("dose-delete").click();
  const confirm = page.getByTestId("dose-delete-dialog");
  await expect(confirm).toContainText("Não dá para desfazer");
  await confirm.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByTestId("dose-row")).toHaveCount(1);

  await page.getByTestId("dose-delete").click();
  await page.getByTestId("dose-delete-confirm").click();
  await expect(page.getByTestId("dose-row")).toHaveCount(0, { timeout: 20_000 });
  await expect(value(page, "kpi-doses")).toHaveText("0");
  await expect(page.getByText("Nenhuma dose registrada neste período.")).toBeVisible();
});

test("Ajustes muda a dose padrão sem mexer no passado, trava a unidade e arquiva sem apagar o histórico", async ({ page }) => {
  const name = unique("Ajustes");
  await createMedication(page, name);
  await registerDose(page);

  await page.getByTestId("medication-settings").click();
  const dialog = page.getByTestId("medication-dialog");
  await expect(dialog.getByRole("combobox", { name: "Unidade da dose" })).toBeDisabled();
  await expect(dialog).toContainText("fica fixa depois da primeira dose");
  await expect(dialog.getByTestId("medication-delete")).toHaveCount(0);
  await dialog.getByTestId("medication-dose").fill("0,5");
  await dialog.getByTestId("medication-save").click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  await expect(page.getByTestId("medication-summary")).toContainText("dose padrão 0,5 mg");
  await expect(page.getByTestId("dose-row")).toContainText("0,25 mg");
  await page.getByTestId("register-dose").click();
  await expect(page.getByTestId("dose-dialog").getByTestId("dose-amount")).toHaveValue("0,5");
  await page.getByTestId("dose-dialog").getByRole("button", { name: "Cancelar" }).click();

  await page.getByTestId("medication-settings").click();
  await page.getByTestId("medication-archive").click();
  await expect(page.getByTestId("medication-dialog")).toBeHidden({ timeout: 20_000 });
  await expect(page.getByTestId("medication-summary")).toContainText("Arquivado");
  await expect(page.getByTestId("register-dose")).toBeDisabled();
  await expect(page.getByTestId("dose-row")).toHaveCount(1);

  await page.getByTestId("medication-settings").click();
  await page.getByTestId("medication-archive").click();
  await expect(page.getByTestId("medication-dialog")).toBeHidden({ timeout: 20_000 });
  await expect(page.getByTestId("register-dose")).toBeEnabled();
});

test("um remédio sem doses pode ser excluído, com confirmação", async ({ page }) => {
  const name = unique("Excluir");
  await createMedication(page, name);

  await page.getByTestId("medication-settings").click();
  await page.getByTestId("medication-delete").click();
  await page.getByTestId("medication-delete-confirm").click();
  await expect(page.getByTestId("medication-dialog")).toBeHidden({ timeout: 20_000 });
  await expect(page.getByTestId("medication-chip").filter({ hasText: name })).toHaveCount(0, { timeout: 20_000 });
});

test("nome repetido é recusado com a mensagem do servidor, e o formulário vazio mostra o que falta", async ({ page }) => {
  const name = unique("Repetido");
  await createMedication(page, name);

  await page.getByTestId("medication-new").first().click();
  const dialog = page.getByTestId("medication-dialog");
  await dialog.getByTestId("medication-save").click();
  await expect(dialog.getByRole("alert").first()).toBeVisible();
  await dialog.getByTestId("medication-name").fill(name.toUpperCase());
  await dialog.getByTestId("medication-dose").fill("1");
  await dialog.getByTestId("medication-save").click();
  await expect(dialog.getByTestId("medication-error")).toContainText("Já existe um remédio com este nome");
});

test("dois remédios têm contagens separadas, e o período troca o gráfico de dias para meses", async ({ page }) => {
  const first = unique("Primeiro");
  const second = unique("Segundo");
  await createMedication(page, first);
  await registerDose(page);
  await createMedication(page, second, "2");
  await expect(value(page, "kpi-doses")).toHaveText("0");

  await chooseMedication(page, first);
  await expect(value(page, "kpi-doses")).toHaveText("1");
  await expect(page.getByTestId("medication-summary")).toContainText(first);

  // "Ano todo" vira um gráfico por mês; um mês sem doses mostra o estado vazio do histórico.
  const picker = page.getByTestId("family-month-picker");

  if (await picker.isVisible()) {
    await picker.getByRole("button", { name: /ano todo/i }).click();
  } else {
    // No celular o seletor é um botão que abre a folha de baixo.
    await page.getByTestId("family-month-trigger").click();
    const sheet = page.getByTestId("family-month-sheet");
    await sheet.getByRole("button", { name: /ano todo/i }).click();
    await sheet.getByRole("button", { name: /^Ver \d+ doses?$/ }).click();
  }

  await expect(page.getByTestId("dose-chart")).toHaveAttribute("data-granularity", "month");
  await expect(value(page, "kpi-doses")).toHaveText("1");

  await page.goto("/remedios?meses=2020-01");
  await expect(page.getByTestId("medications-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });
  await expect(value(page, "kpi-doses")).toHaveText("0");
  await expect(page.getByText("Nenhuma dose registrada neste período.")).toBeVisible();
});

test("a tela não transborda na largura e o botão Registrar dose fica à vista", async ({ page }) => {
  await createMedication(page, unique("Largura"));
  await registerDose(page, { reason: "Um motivo bem longo para conferir a quebra de linha na lista do histórico sem estourar a tela do celular" });

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByTestId("register-dose")).toBeInViewport();
});

import { readFile } from "node:fs/promises";

import { expect, test, type Download, type Page } from "@playwright/test";

import { readZip } from "../../src/modules/backup/domain/zip";
import { SIGNED_OUT } from "./support/auth";
import { createAccount, grantArea, SCHEMA, signIn, uniqueEmail } from "./support/mcp";
import { stubQuoteChecks } from "./support/quote-checks";

// Backup único (specs 042 e 112), na Configuração. Os testes rodam
// sobre os dados reais: baixam o backup e conferem um arquivo, que só lê, mas
// nunca confirmam a restauração. As áreas com concessão só entram se o usuário
// dos testes as tem (o servidor `recebimentos-teste` tem todas).
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

type AreaFile = { format: string; version: number; exportedAt: string; tables: Record<string, unknown[]> };
type FullBackup = { format: string; version: number; exportedAt: string; areas: Record<string, AreaFile> };

const AREAS = [
  { key: "investments", label: "Investimentos", url: "/api/backup", format: "prumo-backup" },
  { key: "familyExpenses", label: "Gastos familiares", url: "/api/gastos-familiares/backup", format: "prumo-gastos-familiares" },
  { key: "income", label: "Renda", url: "/api/recebimentos/backup", format: "prumo-recebimentos" },
  { key: "health", label: "Saúde", url: "/api/saude/backup", format: "prumo-saude" },
  { key: "diet", label: "Dieta", url: "/api/dieta/backup", format: "prumo-dieta" },
  { key: "training", label: "Treinos", url: "/api/treinos/backup", format: "prumo-treinos" },
  { key: "recovery", label: "Recuperação", url: "/api/recuperacao/backup", format: "prumo-recuperacao" },
] as const;

// As tabelas que a restauração devolve com a mesma quantidade de linhas do arquivo (as outras, como o registro de
// importações e as cotações compartilhadas, ganham ou perdem linhas por conta da própria restauração).
const PRIMARY_TABLES: Record<string, string[]> = {
  investments: ["positions", "portfolioMonths"],
  familyExpenses: ["familyContacts", "familyEntries"],
  income: ["incomeMonths", "incomePayslips"],
  health: ["medications", "medicationDoses"],
  // As fotos e os PDFs são arquivos da conta de origem: numa conta nova, voltam só os dados.
  diet: ["dietPlans", "dietMealItems", "dietCheckIns", "dietEvents"],
  training: ["trainingActivities", "trainingDays", "trainingHeartZones"],
  recovery: ["recoveryDays"],
};

async function downloadArea(page: Page, url: string) {
  const response = await page.request.get(url);
  return response.status() === 200 ? ((await response.json()) as AreaFile) : null;
}

async function accessibleAreas(page: Page) {
  const found = [];

  for (const area of AREAS) {
    const file = await downloadArea(page, area.url);

    if (file) {
      found.push({ ...area, file });
    }
  }

  return found;
}

function envelope(areas: { key: string; file: AreaFile }[]): FullBackup {
  return {
    format: "prumo-backup-completo",
    version: 1,
    exportedAt: new Date().toISOString(),
    areas: Object.fromEntries(areas.map(({ key, file }) => [key, file])),
  };
}

async function openGeneral(page: Page) {
  await page.goto("/configuracao");
  const section = page.getByRole("region", { name: "Backup dos dados" });
  await expect(section).toHaveAttribute("data-hydrated", "true");
  return section;
}

// "Exportar backup" abre um modal para marcar as áreas quando há mais de uma; com uma só, baixa direto.
async function exportFile(page: Page, section: ReturnType<Page["getByRole"]>, areaCount: number, unchecked: string[] = []) {
  await section.getByRole("button", { name: "Exportar backup" }).click();

  if (areaCount < 2) {
    return page.waitForEvent("download");
  }

  const dialog = page.getByRole("dialog", { name: "Exportar backup" });
  await expect(dialog).toBeVisible();

  for (const label of unchecked) {
    await dialog.getByRole("checkbox", { name: label, exact: true }).uncheck();
  }

  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Exportar", exact: true }).click()]);
  await expect(dialog).toBeHidden();
  return download;
}

// Com fotos ou PDFs na conta, o arquivo é um .zip com o backup.json dentro (spec 138); sem eles, o próprio .json.
async function readBackup(download: Download) {
  const content = await readFile((await download.path())!);

  if (!download.suggestedFilename().endsWith(".zip")) {
    return JSON.parse(content.toString("utf8")) as FullBackup;
  }

  const entry = (await readZip(new Blob([content]))).find(({ name }) => name === "backup.json");
  expect(entry, "o .zip traz o backup.json").toBeDefined();
  return JSON.parse(Buffer.from(await entry!.read()).toString("utf8")) as FullBackup;
}

function chooseFile(section: ReturnType<Page["getByRole"]>, name: string, content: unknown) {
  return section
    .getByLabel("Arquivo de backup")
    .setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)) });
}

test("a Configuração tem só backup, conexões e conta, e as metas abrem em Ajustes na Visão geral", async ({ page }) => {
  await page.goto("/configuracao");

  await expect(page.getByRole("heading", { level: 1, name: "Configuração" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Seções da configuração" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Backup dos dados" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Conexões com assistentes" })).toBeVisible();
  await expect(page.getByTestId("general-settings").getByRole("button", { name: "Sair" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Metas da carteira" })).toHaveCount(0);

  // As metas da carteira ficam na Visão geral, atrás do botão Ajustes (spec 116).
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Patrimônio consolidado" })).toBeVisible();
  await page.getByTestId("target-settings-button").click();
  const dialog = page.getByRole("dialog", { name: "Ajustes" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Percentual de Caixa" })).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Backup dos dados" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("o histórico de importações fica no card de backup da Configuração, com as áreas de cada importação embaixo", async ({ page }) => {
  const section = await openGeneral(page);
  const history = section.getByRole("region", { name: "Histórico de importações" });
  test.skip((await history.count()) === 0, "O usuário dos testes ainda não importou nenhum backup.");

  // Cada importação é uma linha-mãe, e as áreas que ela restaurou ficam embaixo (as importações antigas, só da carteira).
  const imports = history.locator("[data-history-kind='import']");
  await expect(imports.first()).toBeVisible();
  await expect(imports.first()).toContainText("Backup importado");
  await expect(imports.first()).toContainText("exportado em");
  const children = imports.first().locator("[data-history-area]");
  await expect(children.first()).toBeVisible();
  await expect(children.first()).toHaveAttribute("data-history-area", /^(investments|familyExpenses|income|health|diet|training|recovery)$/);
  await expect(children.first()).toContainText(/Investimentos|Gastos familiares|Renda|Saúde|Dieta|Treinos/);
});

test("exporta as áreas marcadas num arquivo completo", async ({ page }) => {
  const areas = await accessibleAreas(page);
  expect(areas.length).toBeGreaterThan(0);
  const section = await openGeneral(page);

  const download = await exportFile(page, section, areas.length);
  expect(download.suggestedFilename()).toMatch(/^prumo-backup-completo-\d{4}-\d{2}-\d{2}-\d{4}\.(json|zip)$/);

  const backup = await readBackup(download);
  expect(backup.format).toBe("prumo-backup-completo");
  expect(backup.version).toBe(1);
  expect(Object.keys(backup.areas)).toEqual(areas.map((area) => area.key));
  // Cada área é o arquivo próprio dela, como as rotas de cada uma o entregam.
  for (const area of areas) {
    expect(backup.areas[area.key].format).toBe(area.format);
    expect(Object.keys(backup.areas[area.key].tables)).toEqual(Object.keys(area.file.tables));
  }
  expect(backup.areas.investments.version).toBe(areas[0].file.version);
  expect(backup.areas.investments.tables.positions.length).toBeGreaterThan(0);
  expect(backup.areas.investments.tables.portfolioMonths.length).toBeGreaterThan(0);
  expect(backup.areas.investments.tables.targetPlans.length).toBeGreaterThan(0);
  expect(backup.areas.investments.tables.positions.every((row) => !("userId" in (row as object)))).toBe(true);
});

test("o modal de exportar escolhe as áreas, e desmarcar uma a tira do arquivo", async ({ page }) => {
  const areas = await accessibleAreas(page);
  test.skip(areas.length < 2, "O usuário dos testes só tem Investimentos.");
  const section = await openGeneral(page);
  const dropped = areas[areas.length - 1];

  // As áreas não ficam na tela: só aparecem no modal, depois de clicar em Exportar.
  await expect(section.getByRole("checkbox")).toHaveCount(0);
  const download = await exportFile(page, section, areas.length, [dropped.label]);
  const backup = await readBackup(download);
  expect(Object.keys(backup.areas)).toEqual(areas.slice(0, -1).map((area) => area.key));

  // Sem nenhuma área marcada não há o que exportar.
  await section.getByRole("button", { name: "Exportar backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Exportar backup" });
  for (const area of areas) {
    await dialog.getByRole("checkbox", { name: area.label, exact: true }).uncheck();
  }
  await expect(dialog.getByRole("button", { name: "Exportar", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
});

test("exporta só as partes marcadas de uma área, com o meio-termo na caixa dela", async ({ page }) => {
  const section = await openGeneral(page);
  await section.getByRole("button", { name: "Exportar backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Exportar backup" });
  const area = dialog.getByRole("checkbox", { name: "Investimentos", exact: true });
  const parts = dialog.getByRole("group", { name: "Partes de Investimentos" });
  await expect(area).toBeChecked();

  // Pelo teclado: a barra de espaço desmarca a parte, e a área fica no estado intermediário.
  await parts.getByRole("checkbox", { name: "Carteira" }).focus();
  await page.keyboard.press("Space");
  await expect(area).toBeChecked({ indeterminate: true });
  for (const other of await dialog.getByRole("checkbox", { checked: true }).all()) expect(await other.isVisible()).toBe(true);
  for (const { label } of (await accessibleAreas(page)).slice(1)) await dialog.getByRole("checkbox", { name: label, exact: true }).uncheck();

  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Exportar", exact: true }).click()]);
  const { areas } = await readBackup(download);
  expect(Object.keys(areas)).toEqual(["investments"]);
  expect((areas.investments as AreaFile & { groups?: string[] }).groups).toEqual(["targets"]);
  expect(Object.keys(areas.investments.tables).sort()).toEqual(["allocationTargets", "targetPlans"]);

  // O arquivo parcial, na importação, só oferece a parte que traz.
  await chooseFile(section, "parcial.json", { format: "prumo-backup-completo", version: 1, exportedAt: "x", areas });
  const importing = page.getByRole("dialog", { name: "Importar este backup?" });
  await expect(importing.getByRole("checkbox", { name: "Metas" })).toBeChecked();
  await expect(importing.getByRole("checkbox", { name: "Carteira" })).toHaveCount(0);
  await expect(importing.getByRole("row", { name: /^Posições/ })).toHaveCount(0);
  await importing.getByRole("button", { name: "Cancelar" }).click();
});

test("confere o arquivo completo, mostra cada área e cancela sem gravar", async ({ page }) => {
  const areas = await accessibleAreas(page);
  const section = await openGeneral(page);

  await chooseFile(section, "completo.json", envelope(areas));

  const dialog = page.getByRole("dialog", { name: "Importar este backup?" });
  await expect(dialog).toBeVisible();

  for (const area of areas) {
    const block = dialog.getByRole("region", { name: area.label });
    await expect(block).toBeVisible();
    await expect(block.getByRole("checkbox", { name: new RegExp(`^${area.label}`) }).first()).toBeChecked();
  }

  const investments = dialog.getByRole("region", { name: "Investimentos" });
  await expect(investments.getByRole("row", { name: /^Posições/ })).toContainText(
    areas[0].file.tables.positions.length.toLocaleString("pt-BR"),
  );
  await expect(investments.getByRole("row", { name: /^Competências/ })).toContainText(
    areas[0].file.tables.portfolioMonths.length.toLocaleString("pt-BR"),
  );

  // A caixa da área vem antes das partes dela, e o nome traz o período do arquivo.
  // Desmarcando todas as áreas, não há o que importar.
  for (const area of areas) {
    await dialog.getByRole("checkbox", { name: new RegExp(`^${area.label}`) }).first().uncheck();
  }
  await expect(dialog.getByRole("button", { name: "Importar", exact: true })).toBeDisabled();

  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
});

test("o arquivo antigo da carteira ainda é aceito, com só a área de Investimentos", async ({ page }) => {
  const investments = (await downloadArea(page, "/api/backup"))!;
  const section = await openGeneral(page);

  await chooseFile(section, "backup.json", investments);

  const dialog = page.getByRole("dialog", { name: "Importar este backup?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("region")).toHaveCount(1);
  await expect(dialog.getByRole("region", { name: "Investimentos" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: /^Posições/ })).toContainText(investments.tables.positions.length.toLocaleString("pt-BR"));

  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
});

test("recusa um arquivo que não é backup", async ({ page }) => {
  const section = await openGeneral(page);

  await chooseFile(section, "outro.json", '{"format":"outro"}');
  await expect(section.getByRole("alert")).toHaveText("O arquivo não é um backup deste aplicativo.");

  await chooseFile(section, "texto.json", "não é json");
  await expect(section.getByRole("alert")).toHaveText("texto.json não é um arquivo de backup válido.");

  await chooseFile(section, "vazio.json", { format: "prumo-backup-completo", version: 1, exportedAt: "x", areas: {} });
  await expect(section.getByRole("alert")).toHaveText("O backup não traz nenhuma área.");

  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("uma área que o arquivo traz mas o usuário não pode usar fica desabilitada", async ({ page }) => {
  const areas = await accessibleAreas(page);
  test.skip(areas.length === AREAS.length, "O usuário dos testes tem todas as áreas.");
  const section = await openGeneral(page);
  const missing = AREAS.find((area) => !areas.some((candidate) => candidate.key === area.key))!;

  await chooseFile(section, "completo.json", {
    ...envelope(areas),
    areas: { investments: areas[0].file, [missing.key]: { format: missing.format, version: 1, exportedAt: "x", tables: {} } },
  });

  const dialog = page.getByRole("dialog", { name: "Importar este backup?" });
  const blocked = dialog.getByRole("region", { name: missing.label });
  await expect(blocked.getByRole("checkbox")).toBeDisabled();
  await expect(blocked.getByRole("alert")).toHaveText(`Você não tem acesso a ${missing.label}.`);
  await expect(dialog.getByRole("checkbox", { name: /^Investimentos/ })).toBeChecked();
});

test("Gastos familiares e Recebimentos não têm mais o botão Backup", async ({ page }) => {
  for (const area of AREAS.slice(1)) {
    const response = await page.goto(area.key === "familyExpenses" ? "/gastos-familiares" : "/recebimentos");

    if (response?.status() !== 200) {
      continue;
    }

    await expect(page.getByRole("button", { name: "Backup", exact: true })).toHaveCount(0);
  }
});

// A importação grava de verdade, então roda numa conta nova do schema de teste (como os cenários do MCP),
// nunca nos dados do usuário dos testes: E2E_MCP_SCHEMA=teste.
test("importar o arquivo completo numa conta nova restaura só as áreas marcadas", async ({ page, browser, baseURL }) => {
  test.skip(!SCHEMA, "Defina E2E_MCP_SCHEMA (schema de teste) para gravar numa conta nova.");
  test.setTimeout(120_000);
  const areas = await accessibleAreas(page);
  test.skip(areas.length < 2, "O usuário dos testes só tem Investimentos.");

  const email = uniqueEmail();
  createAccount(email);
  // A conta nova já nasce com Investimentos (spec 121); as demais áreas do arquivo, ela liga como o usuário faria.
  grantArea(email, "gastos-familiares");
  grantArea(email, "recebimentos");
  grantArea(email, "saude");
  grantArea(email, "dieta");
  grantArea(email, "treinos");
  grantArea(email, "recuperacao");

  const context = await browser.newContext({ baseURL, storageState: SIGNED_OUT });
  const fresh = await context.newPage();
  await stubQuoteChecks(fresh);

  try {
    await fresh.goto("/entrar");
    await signIn(fresh, email);
    await expect(fresh).toHaveURL(/\/$/);

    // Conta nova: nada ainda, e o convite dos estados vazios leva ao backup da Configuração.
    for (const route of ["/gastos-familiares", "/recebimentos"]) {
      await fresh.goto(route);
      await expect(fresh.getByRole("link", { name: "Importar backup" })).toHaveAttribute("href", "/configuracao#backup");
    }
    expect((await downloadArea(fresh, "/api/backup"))!.tables.positions).toHaveLength(0);

    const section = await openGeneral(fresh);
    await chooseFile(section, "completo.json", envelope(areas));
    const dialog = fresh.getByRole("dialog", { name: "Importar este backup?" });
    await expect(dialog).toBeVisible();

    // Fica de fora a última área do arquivo: as outras entram, essa não.
    const skipped = areas[areas.length - 1];
    await dialog.getByRole("checkbox", { name: new RegExp(`^${skipped.label}`) }).first().uncheck();
    await dialog.getByRole("button", { name: "Importar", exact: true }).click();

    await expect(fresh.getByTestId("app-toast").filter({ hasText: "Backup restaurado" })).toBeVisible({ timeout: 60_000 });
    await expect(dialog).toBeHidden();

    // O histórico guarda uma importação só, com as áreas restauradas embaixo (a desmarcada não entra).
    const imported = fresh.getByTestId("backup-history").locator("[data-history-kind='import']");
    await expect(imported).toHaveCount(1);
    await expect(imported.locator("[data-history-area]")).toHaveText(
      areas.filter((area) => area.key !== skipped.key).map((area) => new RegExp(`^${area.label}`)),
    );

    // Ids que outro usuário já usa ganham id novo; o que se confere é a quantidade de linhas das tabelas principais.
    for (const area of areas) {
      const restored = (await downloadArea(fresh, area.url))!;

      for (const table of PRIMARY_TABLES[area.key]) {
        const expected = area.key === skipped.key ? 0 : area.file.tables[table].length;
        expect(restored.tables[table], `${area.label} › ${table}`).toHaveLength(expected);
      }
    }
  } finally {
    await context.close();
  }
});

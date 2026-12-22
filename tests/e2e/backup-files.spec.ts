import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { createZip, readZip } from "../../src/modules/backup/domain/zip";
import { SIGNED_OUT } from "./support/auth";
import { createAccount, grantArea, SCHEMA, signIn, uniqueEmail } from "./support/mcp";

// Spec 138: o backup com fotos e PDFs num .zip só, pela tela. Grava de verdade, então roda em contas novas do schema de
// teste (E2E_MCP_SCHEMA=teste), num servidor com DOCUMENT_STORAGE_DIR: nunca no bucket de verdade.

test.skip(!SCHEMA, "Defina E2E_MCP_SCHEMA (schema de teste) para gravar numa conta nova.");
test.use({ storageState: SIGNED_OUT });

const PLAN = "0d1e7a00-0000-4000-8000-000000000001";
const CHECK_IN = "0d1e7a00-0000-4000-8000-000000000002";
const PHOTO = "0d1e7a00-0000-4000-8000-000000000003";
const stamps = { createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z" };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const pdf = Buffer.from("%PDF-1.4\n% dieta de teste\n%%EOF\n");

const diet = {
  format: "prumo-dieta",
  version: 2,
  exportedAt: "2026-12-12T12:00:00.000Z",
  tables: {
    dietPhases: [],
    dietPlans: [
      { id: PLAN, label: "D99", title: null, kind: "PLAN", professional: null, receivedOn: null, startDate: "2026-12-01", endDate: null, dayStructure: null, cycle: null, waterLiters: "4.50", notes: null, sourceText: null, coachFeedback: null, cardio: null, freeMealRule: null, nextCheckInOn: null, fileName: "dieta.pdf", fileBytes: pdf.length, fileContentType: "application/pdf", ...stamps },
    ],
    dietDayTypes: [],
    dietMeals: [],
    dietMealItems: [],
    dietFoods: [],
    dietItemFoods: [],
    dietAdjustments: [],
    dietCheckIns: [
      { id: CHECK_IN, date: "2026-12-01", weightKg: "72.40", weightApprox: false, adherenceDiet: null, adherenceTraining: null, adherenceNote: null, freeMeals: null, hunger: null, digestion: null, sleep: null, gut: null, training: null, extra: null, report: null, ...stamps },
    ],
    dietPhotos: [{ id: PHOTO, checkInId: CHECK_IN, takenOn: "2026-12-01", pose: "FRONT", fasted: null, contentType: "image/png", bytes: png.length, width: 1, height: 1, notes: null, ...stamps }],
    dietEvents: [],
  },
};
const envelope = { format: "prumo-backup-completo", version: 1, exportedAt: diet.exportedAt, areas: { diet } };
const zipOf = async (photo: Buffer) =>
  Buffer.from(
    await (await createZip([{ name: "backup.json", data: Buffer.from(JSON.stringify(envelope)) }, { name: `dieta/fotos/x-${PHOTO}.png`, data: photo }, { name: `dieta/pdfs/x-${PLAN}.pdf`, data: pdf }])).arrayBuffer(),
  );

async function newAccount(page: Page) {
  const email = uniqueEmail();
  createAccount(email);
  grantArea(email, "dieta");
  await page.goto("/entrar");
  await signIn(page, email);
  await expect(page).toHaveURL(/\/$/);
}

async function choose(page: Page, buffer: Buffer) {
  await page.goto("/configuracao");
  const section = page.getByRole("region", { name: "Backup dos dados" });
  await expect(section).toHaveAttribute("data-hydrated", "true");
  await section.getByLabel("Arquivo de backup").setInputFiles({ name: "backup.zip", mimeType: "application/zip", buffer });
  return section;
}

async function restore(page: Page, buffer: Buffer) {
  const section = await choose(page, buffer);
  const dialog = page.getByRole("dialog", { name: "Importar este backup?" });
  await expect(dialog.getByTestId("backup-area-diet")).toContainText("2 fotos e PDFs vão junto com os dados.");
  await dialog.getByRole("button", { name: "Importar", exact: true }).click();
  return section;
}

test("importa e exporta as fotos e os PDFs num arquivo só, e os leva a outra conta", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  await newAccount(page);
  const section = await restore(page, await zipOf(png));
  await expect(page.getByTestId("app-toast").filter({ hasText: "Backup restaurado" })).toBeVisible({ timeout: 30_000 });

  await section.getByRole("button", { name: "Exportar backup" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("dialog", { name: "Exportar backup" }).getByRole("button", { name: "Exportar", exact: true }).click()]);
  expect(download.suggestedFilename()).toMatch(/^prumo-backup-completo-.*\.zip$/);
  const exported = readFileSync(await download.path());
  const entries = await readZip(new Blob([exported]));
  expect(entries.map((entry) => entry.name.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/, "id")).sort()).toEqual(["backup.json", "dieta/fotos/2026-12-01-frente-id.png", "dieta/pdfs/D99-id.pdf"]);
  expect(Buffer.from(await entries.find((entry) => entry.name.endsWith(".png"))!.read())).toEqual(png);
  expect(Buffer.from(await entries.find((entry) => entry.name.endsWith(".pdf"))!.read())).toEqual(pdf);

  const context = await browser.newContext({ baseURL, storageState: SIGNED_OUT });
  const other = await context.newPage();
  await newAccount(other);
  await restore(other, exported);
  await expect(other.getByTestId("app-toast").filter({ hasText: "1 fotos" })).toBeVisible({ timeout: 30_000 });
  const copy = (await (await other.request.get("/api/dieta/backup")).json()) as typeof diet;
  const photo = await other.request.get(`/api/dieta/fotos/${copy.tables.dietPhotos[0].id}`);
  expect(Buffer.from(await photo.body())).toEqual(png);
  await context.close();
});

test("sem fotos e PDFs: exportar não os baixa, importar não os envia, e dá para trocar só uma parte da Dieta", async ({ page }) => {
  test.setTimeout(120_000);
  await newAccount(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  const fileRequests = () => requests.filter((path) => path === "/api/backup/arquivos" || /^\/api\/dieta\/(fotos|dietas|planos)\//.test(path));
  const current = async () => (await (await page.request.get("/api/dieta/backup")).json()) as typeof diet;

  // Importar sem os arquivos: o diálogo diz antes o que não volta.
  await choose(page, await zipOf(png));
  const dialog = page.getByRole("dialog", { name: "Importar este backup?" });
  const area = dialog.getByTestId("backup-area-diet");
  await dialog.getByRole("checkbox", { name: /^Incluir fotos e PDFs/ }).uncheck();
  await expect(area).toContainText("1 foto não está guardada nesta conta");
  await expect(area).toContainText("1 dieta volta sem o PDF");

  // Só os check-ins: o aviso da dieta some, e as outras partes ficam de fora.
  await area.getByRole("checkbox", { name: "Dietas e alimentos" }).uncheck();
  await area.getByRole("checkbox", { name: "Fases e eventos" }).uncheck();
  await expect(area.getByRole("checkbox", { name: /^Dieta/ }).first()).toBeChecked({ indeterminate: true });
  await expect(area).not.toContainText("sem o PDF");
  await dialog.getByRole("button", { name: "Importar", exact: true }).click();
  await expect(page.getByTestId("app-toast").filter({ hasText: "Dieta (Check-ins e fotos)" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("backup-history")).toContainText("Dieta (Check-ins e fotos)");
  expect(fileRequests()).toEqual([]);
  let now = await current();
  expect([now.tables.dietCheckIns.length, now.tables.dietPhotos.length, now.tables.dietPlans.length]).toEqual([1, 0, 0]);

  // Agora com tudo, para a conta ter arquivos; e a exportação sem eles sai em .json.
  const section = await restore(page, await zipOf(png));
  await expect(page.getByTestId("app-toast").filter({ hasText: "1 fotos" })).toBeVisible({ timeout: 30_000 });
  await page.reload();
  requests.length = 0;
  await section.getByRole("button", { name: "Exportar backup" }).click();
  const exporting = page.getByRole("dialog", { name: "Exportar backup" });
  await expect(exporting).toContainText("2 arquivos");
  await exporting.getByRole("checkbox", { name: /^Incluir fotos e PDFs/ }).uncheck();
  const [download] = await Promise.all([page.waitForEvent("download"), exporting.getByRole("button", { name: "Exportar", exact: true }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  expect(fileRequests()).toEqual([]);

  // Restaurar esse .json na mesma conta reaproveita os arquivos já guardados.
  await choose(page, readFileSync(await download.path()));
  await expect(dialog.getByRole("checkbox", { name: /^Incluir fotos e PDFs/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Importar", exact: true }).click();
  await expect(page.getByTestId("app-toast").filter({ hasText: "1 fotos" })).toBeVisible({ timeout: 30_000 });
  now = await current();
  expect([now.tables.dietPhotos.length, now.tables.dietPlans[0].fileName]).toEqual([1, "dieta.pdf"]);
});

test("zip cortado é recusado, e foto trocada por outra coisa não muda os dados", async ({ page }) => {
  await newAccount(page);
  const good = await zipOf(png);
  let section = await choose(page, good.subarray(0, good.length - 60));
  await expect(section.getByRole("alert")).toContainText("incompleto ou danificado");

  section = await restore(page, await zipOf(Buffer.from("<html>não é foto</html>")));
  await expect(section.getByRole("alert")).toContainText("Dieta não foi restaurado");
  const after = (await (await page.request.get("/api/dieta/backup")).json()) as typeof diet;
  expect(after.tables.dietCheckIns).toHaveLength(0);
});

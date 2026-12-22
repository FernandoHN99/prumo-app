import { expect, test, type Page } from "@playwright/test";

// Spec 143: o que a Dieta só fazia pelo MCP agora tem tela. Grava e apaga de verdade, na conta local de testes, e cada cenário
// cria os próprios registros (rótulos únicos, datas de 2020 que não colidem com o histórico) e os apaga no fim.
const DAY = "15/01/2020";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

async function fillDate(page: Page, label: string, value: string) {
  const input = page.getByRole("textbox", { name: label });
  await input.fill(value);
  await expect(input).toHaveValue(value);
}

test("fases: criar, corrigir e apagar pela Visão geral", async ({ page }) => {
  await page.goto("/dieta");
  const name = unique("Fase T");
  await page.getByTestId("diet-new-phase").click();
  const dialog = page.getByTestId("diet-phase-dialog");
  await dialog.getByTestId("diet-phase-name").fill(name);
  await fillDate(page, "Início da fase", DAY);
  await fillDate(page, "Fim da fase", "20/01/2020");
  await dialog.getByTestId("diet-dialog-save").click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  const row = page.getByTestId("diet-phase").filter({ hasText: name });
  await expect(row).toContainText("15/01/20 a 20/01/20");

  await row.getByTestId("diet-edit-phase").click();
  const edit = page.getByTestId("diet-edit-phase-dialog");
  await edit.getByTestId("diet-phase-name").fill(`${name} B`);
  await edit.getByTestId("diet-dialog-save").click();
  await expect(edit).toBeHidden({ timeout: 20_000 });
  const renamed = page.getByTestId("diet-phase").filter({ hasText: `${name} B` });
  await expect(renamed).toBeVisible();

  await renamed.getByTestId("diet-delete-phase").click();
  await page.getByTestId("diet-delete-phase-dialog").getByTestId("diet-dialog-save").click();
  await expect(page.getByTestId("diet-phase").filter({ hasText: name })).toHaveCount(0, { timeout: 20_000 });
});

test("check-in com foto, evento, dieta e ajuste: criar, corrigir e apagar pelas telas", async ({ page }) => {
  test.setTimeout(120_000);
  const label = `T${Date.now().toString(36)}`.slice(0, 30);
  const description = unique("Viagem T");

  // Um check-in antigo, com uma foto de frente.
  await page.goto("/dieta/check-ins");
  await page.getByTestId("diet-new-checkin").click();
  let dialog = page.getByTestId("diet-checkin-dialog");
  await fillDate(page, "Data do check-in", DAY);
  await dialog.getByTestId("diet-checkin-weight").fill("70,5");
  await dialog.getByLabel("Foto: Frente").setInputFiles({ name: "frente.png", mimeType: "image/png", buffer: png });
  await dialog.getByTestId("diet-dialog-save").click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  // Um evento e uma dieta no mesmo dia.
  await page.getByTestId("diet-new-event").click();
  dialog = page.getByTestId("diet-event-dialog");
  await fillDate(page, "Data do evento", DAY);
  await dialog.getByTestId("diet-event-description").fill(description);
  await dialog.getByTestId("diet-dialog-save").click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  await page.getByTestId("diet-new-plan").click();
  dialog = page.getByTestId("diet-plan-dialog").filter({ has: page.getByTestId("diet-plan-label") });
  await dialog.getByTestId("diet-plan-label").fill(label);
  await fillDate(page, "Início da dieta", DAY);
  await dialog.getByTestId("diet-dialog-save").click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  await page.getByRole("link", { name: /15\/01\/20/ }).first().click();
  await expect(page.getByTestId("diet-checkin")).toBeVisible();
  const checkInUrl = page.url();

  // Foto: corrigir os dados e apagar só ela.
  await page.getByRole("button", { name: /^Ampliar Frente/ }).first().click();
  const viewer = page.getByTestId("diet-photo-viewer");
  await viewer.getByTestId("diet-photo-edit").click();
  const panel = viewer.getByTestId("diet-photo-edit-panel");
  await panel.getByRole("textbox", { name: "Observação da foto" }).fill("Em jejum, de manhã");
  await panel.getByTestId("diet-photo-edit-save").click();
  await expect(panel).toBeHidden({ timeout: 20_000 });
  await expect(viewer).toBeVisible();

  await viewer.getByTestId("diet-photo-delete").click();
  await viewer.getByTestId("diet-photo-delete-confirm-button").click();
  await expect(viewer).toBeHidden({ timeout: 20_000 });
  // O fim do período mostra as fotos do check-in seguinte; a do começo, que era a deste, sumiu.
  await expect(page.getByRole("button", { name: /^Ampliar Frente, 15 jan 2020/ })).toHaveCount(0);

  // Fotos num check-in já salvo (spec 146): enviar de novo a de frente e depois trocar o arquivo dela.
  await page.getByTestId("diet-checkin-photos").click();
  const photosDialog = page.getByTestId("diet-checkin-photos-dialog");
  await photosDialog.getByLabel("Foto: Frente").setInputFiles({ name: "frente.png", mimeType: "image/png", buffer: png });
  await photosDialog.getByTestId("diet-dialog-save").click();
  await expect(photosDialog).toBeHidden({ timeout: 30_000 });
  const front = page.getByRole("button", { name: /^Ampliar Frente, 15 jan 2020/ }).locator("img");
  await expect(front).toBeVisible();
  const firstSource = await front.getAttribute("src");
  await page.getByTestId("diet-checkin-photos").click();
  await photosDialog.getByLabel("Trocar a foto: Frente").setInputFiles({ name: "frente.png", mimeType: "image/png", buffer: png });
  await photosDialog.getByTestId("diet-dialog-save").click();
  await expect(photosDialog).toBeHidden({ timeout: 30_000 });
  await expect(front).not.toHaveAttribute("src", firstSource!);
  await expect(front).toHaveCount(1);

  // Check-in: corrigir o peso, que a tela mostra de volta.
  await page.getByTestId("diet-edit-checkin").click();
  const edit = page.getByTestId("diet-edit-checkin-dialog");
  await expect(edit.getByTestId("diet-checkin-weight")).toHaveValue("70,5");
  await edit.getByTestId("diet-checkin-weight").fill("71,2");
  await edit.getByTestId("diet-dialog-save").click();
  await expect(edit).toBeHidden({ timeout: 20_000 });
  await expect(page.getByTestId("diet-checkin")).toContainText("71,2 kg");

  // Evento: corrigir a descrição e apagar (o período é longo e mostra também eventos antigos: cada passo mira o da linha).
  await page.getByRole("button", { name: /^Eventos/ }).click();
  const events = page.getByTestId("diet-events-panel");
  await events.locator("li").filter({ hasText: description }).getByTestId("diet-edit-event").click();
  const eventEdit = page.getByTestId("diet-edit-event-dialog");
  await eventEdit.getByTestId("diet-event-description").fill(`${description} B`);
  await eventEdit.getByTestId("diet-dialog-save").click();
  await expect(eventEdit).toBeHidden({ timeout: 20_000 });
  const eventRow = events.locator("li").filter({ hasText: `${description} B` });
  await expect(eventRow).toBeVisible();
  await eventRow.getByTestId("diet-delete-event").click();
  await page.getByTestId("diet-delete-event-dialog").getByTestId("diet-dialog-save").click();
  await expect(events.locator("li").filter({ hasText: description })).toHaveCount(0, { timeout: 20_000 });

  // Dieta: ajuste novo, corrigido e apagado; depois os dados da dieta e a dieta toda.
  await page.getByRole("button", { name: new RegExp(`^Dieta ${label}`) }).click();
  await page.getByTestId("diet-plan-details").click();
  const details = page.getByRole("dialog").filter({ hasText: `Dieta ${label}` });
  await details.getByTestId("diet-new-adjustment").click();
  const adjustment = page.getByTestId("diet-adjustment-dialog");
  await adjustment.getByTestId("diet-adjustment-kind").fill("Troca de alimento");
  await adjustment.getByTestId("diet-adjustment-description").fill("Arroz por batata");
  await adjustment.getByTestId("diet-dialog-save").click();
  await expect(adjustment).toBeHidden({ timeout: 20_000 });
  await expect(details).toContainText("Arroz por batata");

  await details.getByRole("button", { name: /^Editar o ajuste/ }).click();
  const adjustmentEdit = page.getByTestId("diet-edit-adjustment-dialog");
  await adjustmentEdit.getByTestId("diet-adjustment-description").fill("Arroz por mandioca");
  await adjustmentEdit.getByTestId("diet-dialog-save").click();
  await expect(adjustmentEdit).toBeHidden({ timeout: 20_000 });
  await expect(details).toContainText("Arroz por mandioca");

  await details.getByRole("button", { name: /^Apagar o ajuste/ }).click();
  await page.getByTestId("diet-delete-adjustment-dialog").getByTestId("diet-dialog-save").click();
  await expect(details).not.toContainText("Arroz por mandioca", { timeout: 20_000 });
  await page.keyboard.press("Escape");

  await page.getByTestId("diet-edit-plan").click();
  const planEdit = page.getByTestId("diet-edit-plan-dialog");
  await expect(planEdit.getByTestId("diet-plan-label")).toHaveValue(label);
  await planEdit.getByTestId("diet-plan-label").fill(`${label}B`);
  await planEdit.getByTestId("diet-dialog-save").click();
  await expect(planEdit).toBeHidden({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: new RegExp(`^Dieta ${label}B`) })).toBeVisible();

  // PDF: anexar pela edição e depois tirar só ele.
  const pdfLink = page.getByRole("link", { name: `PDF da dieta ${label}B` });
  await page.getByTestId("diet-edit-plan").click();
  await planEdit.getByLabel("PDF da dieta").setInputFiles({ name: "dieta.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 teste") });
  await planEdit.getByTestId("diet-dialog-save").click();
  await expect(planEdit).toBeHidden({ timeout: 20_000 });
  await expect(pdfLink).toBeVisible();
  await page.getByTestId("diet-edit-plan").click();
  await planEdit.getByTestId("diet-plan-remove-pdf").check();
  await planEdit.getByTestId("diet-dialog-save").click();
  await expect(planEdit).toBeHidden({ timeout: 20_000 });
  await expect(pdfLink).toHaveCount(0);

  await page.getByTestId("diet-delete-plan").click();
  await page.getByTestId("diet-delete-plan-dialog").getByTestId("diet-dialog-save").click();
  await expect(page.getByRole("button", { name: new RegExp(`^Dieta ${label}`) })).toHaveCount(0, { timeout: 20_000 });

  // Por fim, o check-in.
  await page.getByTestId("diet-delete-checkin").click();
  await page.getByTestId("diet-delete-checkin-dialog").getByTestId("diet-dialog-save").click();
  await page.waitForURL("**/dieta/check-ins");
  await expect(page.getByTestId("diet-checkins")).toBeVisible();
  await expect(page.locator(`a[href="${new URL(checkInUrl).pathname}"]`)).toHaveCount(0);
});

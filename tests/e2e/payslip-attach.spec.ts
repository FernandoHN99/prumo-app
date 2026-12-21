import { expect, test } from "@playwright/test";

import { stubQuoteChecks } from "./support/quote-checks";

// Spec 143 (e 103): o holerite em PDF só se anexa, sem leitura por IA. Roda na conta local de testes: o PDF fica órfão (sem
// mês) e o app o limpa sozinho, então nada além disso fica gravado. Precisa de armazenamento configurado (MinIO ou disco).
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

const pdf = Buffer.from("%PDF-1.4\n% holerite de teste\n%%EOF\n");

async function openNewMonth(page: import("@playwright/test").Page) {
  await page.goto("/recebimentos");
  await page.getByRole("button", { name: "Lançar mês" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("payslip-pdf-button")).toHaveText(/Anexar holerite \(PDF\)/);
  return dialog;
}

test("o PDF é guardado, aparece como anexo que entra ao salvar e se abre pela rota autenticada", async ({ page }) => {
  const dialog = await openNewMonth(page);
  const name = `holerite-${Date.now().toString(36)}.pdf`;

  await dialog.getByTestId("payslip-pdf-input").setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.concat([pdf, Buffer.from(String(Date.now()))]) });
  const item = dialog.getByTestId("income-document").filter({ hasText: name });
  await expect(item).toBeVisible({ timeout: 20_000 });
  await expect(item).toContainText("entra ao salvar");
  await expect(dialog.getByTestId("payslip-pdf-report")).toHaveCount(0);

  const href = await item.getByRole("link", { name: "Abrir" }).getAttribute("href");
  const file = await page.request.get(href!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("application/pdf");
  expect((await file.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

  // Remover da lista tira o anexo antes de salvar.
  await item.getByRole("button", { name: `Remover ${name}` }).click();
  await expect(item).toHaveCount(0);
});

test("o mesmo PDF não vira dois anexos, e arquivo que não é PDF é recusado", async ({ page }) => {
  const dialog = await openNewMonth(page);
  const same = { name: `igual-${Date.now().toString(36)}.pdf`, mimeType: "application/pdf", buffer: Buffer.concat([pdf, Buffer.from(String(Math.random()))]) };

  // Cada envio espera a resposta da rota: um que ainda está no ar limparia o erro do seguinte.
  const send = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    const answered = page.waitForResponse((response) => response.url().endsWith("/api/recebimentos/holerite") && response.request().method() === "POST");
    await dialog.getByTestId("payslip-pdf-input").setInputFiles(file);
    await answered;
  };

  await send(same);
  await expect(dialog.getByTestId("income-document")).toHaveCount(1, { timeout: 20_000 });
  await send(same);
  await expect(dialog.getByTestId("income-document")).toHaveCount(1);

  await send({ name: "foto.pdf", mimeType: "application/pdf", buffer: Buffer.from("isto não é um PDF") });
  await expect(dialog.getByTestId("payslip-pdf-error")).toContainText(/PDF/, { timeout: 20_000 });
  await expect(dialog.getByTestId("income-document")).toHaveCount(1);

  const response = await page.request.post("/api/recebimentos/holerite", { data: { name: "x.pdf", data: Buffer.from("não é PDF").toString("base64") } });
  expect(response.status()).toBe(422);
});

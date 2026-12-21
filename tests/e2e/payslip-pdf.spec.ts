import { expect, test, type Page } from "@playwright/test";

import { SIGNED_OUT } from "./support/auth";
import { stubQuoteChecks } from "./support/quote-checks";
import { buildTextPdf, syntheticPayslipPdf } from "../support/pdf";

// Specs 101 e 105: ler o holerite em PDF, dentro do "Lançar mês" (o único lugar
// do botão). Roda no servidor `holerite-ia-teste`, que
// fala com o Gemini de mentira (`gemini-falso`) e o schema `teste`:
//   E2E_BASE_URL=http://localhost:3121 pnpm exec playwright test tests/e2e/payslip-pdf.spec.ts
// Os cenários que só leem usam dezembro de 2031; os que gravam, dezembro de 2030, para não se atropelarem.
// O PDF é inventado, com nome e CPF falsos, e nada é gravado: a leitura só
// preenche o formulário, e os cenários cancelam sem salvar.

test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

async function hasIncomeAccess(page: Page) {
  return (await page.request.get("/api/recebimentos/backup")).status() === 200;
}

async function hasFakeProvider(page: Page) {
  const response = await page.request.post("/api/recebimentos/holerite", { data: { data: "" } });
  // Sem a chave, a rota nem chega ao PDF: responde 503 antes de qualquer leitura.
  return response.status() !== 503;
}

const pdf = (reference: string, extraLine?: string) => ({
  name: "holerite.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(syntheticPayslipPdf(reference, extraLine)),
});

async function openIncome(page: Page) {
  await page.goto("/recebimentos");
  await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");
}

/** Abre o "Lançar mês": o PDF só se lê aqui dentro, nunca no cabeçalho nem nas Horas extras. */
async function openNewReceipt(page: Page) {
  await openIncome(page);
  await page.getByRole("button", { name: "Lançar mês" }).click();
  const form = page.getByTestId("income-month-form");
  await expect(form).toBeVisible();
  return form;
}

test.describe("ler o holerite em PDF", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await hasIncomeAccess(page)), "O usuário dos testes não tem Recebimentos.");
    test.skip(!(await hasFakeProvider(page)), "Suba o servidor holerite-ia-teste (Gemini de mentira) e aponte E2E_BASE_URL para ele.");
  });

  test("o PDF só se lê no Lançar mês: nem o cabeçalho de Entradas e saídas nem o das Horas extras têm o botão", async ({ page }) => {
    await openIncome(page);
    await expect(page.getByTestId("payslip-pdf-button")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Ler holerite/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Lançar mês" }).click();
    await expect(page.getByTestId("income-month-form").getByRole("button", { name: /Ler holerite/ })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.goto("/recebimentos/horas-extras");
    await expect(page.getByTestId("overtime-workspace")).toHaveAttribute("data-hydrated");
    await expect(page.getByTestId("payslip-pdf-button")).toHaveCount(0);
    await expect(page.getByTestId("payslip-pdf-input")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Ler holerite/ })).toHaveCount(0);
  });

  test("o PDF preenche um mês novo, com os avisos, e não grava nada", async ({ page }) => {
    const form = await openNewReceipt(page);
    await form.getByTestId("payslip-pdf-input").setInputFiles(pdf("31/dezembro/2031"));

    await expect(form.getByRole("textbox", { name: "Mês" })).toHaveValue("12/2031");
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário líquido" })).toHaveValue("9.500,00");
    await expect(form.getByTestId("income-payslip")).toHaveCount(1);
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário bruto" })).toHaveValue("11.300,00");
    await expect(form.getByTestId("income-month-preview")).toContainText("11.300,00");

    const report = form.getByTestId("payslip-pdf-report");
    await expect(report).toContainText("Lido do PDF");
    await expect(report).toContainText("O líquido do holerite");
    await expect(report).toContainText("Horas extras no holerite: 10 h a 50% e 4 h a 75%.");
    // O nome diz 25%, mas o valor paga 50%: só um aviso, nada de erro.
    await expect(report.locator('[data-severity="info"]')).toContainText("OVERTIME 25%");
    await expect(report.locator('[data-severity="error"]')).toHaveCount(0);

    // O mesmo PDF de novo não duplica a linha nem muda o líquido dela.
    await form.getByTestId("payslip-pdf-input").setInputFiles(pdf("31/dezembro/2031"));
    await expect(report).toContainText("já estava lançado: nada foi acrescentado");
    await expect(form.getByTestId("income-payslip")).toHaveCount(1);
    await expect(form.getByRole("textbox", { name: "Entrada 1: salário líquido" })).toHaveValue("9.500,00");

    // O holerite linha a linha entra uma vez só e abre para consulta (spec 131).
    const statement = form.getByTestId("payslip-statement");
    await expect(statement).toHaveCount(1);
    await expect(statement).toContainText("6 linhas · entra ao salvar");
    await statement.getByRole("button", { name: /^Linhas do holerite de/ }).click();
    await expect(statement.getByText("INSS")).toBeVisible();
    await expect(statement.getByText("Descontos")).toBeVisible();

    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();

    // Nada foi gravado: o mês não existe.
    const backup = await (await page.request.get("/api/recebimentos/backup")).json();
    expect((backup.tables.incomeMonths as { month: string }[]).some((row) => row.month.startsWith("2031-12"))).toBe(false);
  });

  test("num mês aberto, só o holerite da mesma competência entra", async ({ page }) => {
    const backup = await (await page.request.get("/api/recebimentos/backup")).json();
    const months = backup.tables.incomeMonths as { month: string }[];
    test.skip(months.length === 0, "Sem meses lançados.");
    // `?mes=AAAA-MM` abre o mês na tabela, como os links da Previdência.
    await page.goto(`/recebimentos?mes=${months[0].month.slice(0, 7)}`);
    await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");

    const form = page.getByTestId("income-month-form");
    await expect(form).toBeVisible();
    await form.getByTestId("payslip-pdf-input").setInputFiles(pdf("31/dezembro/2031"));
    await expect(form.getByTestId("payslip-pdf-error")).toContainText("Este holerite é de Dezembro de 2031");
    await form.getByRole("button", { name: "Cancelar" }).click();
  });

  test("erros da leitura aparecem, e arquivo que não é PDF nem sai do navegador", async ({ page }) => {
    const form = await openNewReceipt(page);
    const input = form.getByTestId("payslip-pdf-input");

    // O provedor recusa por cota: a mensagem aparece no formulário.
    await input.setInputFiles({ name: "holerite.pdf", mimeType: "application/pdf", buffer: Buffer.from(syntheticPayslipPdf("31/dezembro/2031", "FORCAR-LIMITE")) });
    await expect(page.getByText("O provedor de IA recusou por excesso de uso")).toBeVisible();

    // Resposta que não é JSON.
    await input.setInputFiles({ name: "holerite.pdf", mimeType: "application/pdf", buffer: Buffer.from(syntheticPayslipPdf("31/dezembro/2031", "FORCAR-LIXO")) });
    await expect(page.getByText("A resposta da IA não veio em JSON")).toBeVisible();

    // PDF sem texto: o servidor recusa antes de falar com a IA.
    await input.setInputFiles({ name: "vazio.pdf", mimeType: "application/pdf", buffer: Buffer.from(buildTextPdf([[{ column: 1, text: "x" }]])) });
    await expect(page.getByText("O PDF não tem texto")).toBeVisible();

    // Não é PDF: recusado no navegador, sem requisição.
    let requests = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/recebimentos/holerite")) requests += 1;
    });
    await input.setInputFiles({ name: "notas.txt", mimeType: "text/plain", buffer: Buffer.from("não sou um PDF") });
    await expect(page.getByText("O arquivo precisa ser um PDF.")).toBeVisible();
    expect(requests).toBe(0);
  });

  // Sem mês de horas extras declarado até o recebimento, não há o que pagar: a aba avisa e o
  // recebimento grava só o dinheiro. Nada é salvo.
  test("a aba das horas pagas trava sem horas lançadas e aponta a aba ao lado", async ({ page }) => {
    const form = await openNewReceipt(page);
    const month = form.getByRole("textbox", { name: "Mês" });
    await month.fill("01/2000");
    await month.blur();

    await form.getByTestId("income-hours-tab").click();
    const locked = form.getByTestId("paid-hours-locked");
    await expect(locked).toContainText("Nenhum mês até Janeiro de 2000 tem horas lançadas");
    await expect(locked).toContainText("preencha a aba Horas lançadas");
    await expect(form.getByTestId("paid-hours-table")).toHaveCount(0);
    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();
  });

  // Os cenários abaixo gravam (e desfazem) dados do mês 12/2030 no schema de teste: só um perfil
  // roda, em sequência, para não disputarem os mesmos registros.
  test.describe("recebimento com horas extras pagas", () => {
    test.describe.configure({ mode: "serial" });

    const backupOf = async (page: Page) => (await (await page.request.get("/api/recebimentos/backup")).json()).tables as Record<string, Record<string, unknown>[]>;
    const paymentsOf = async (page: Page) => (await backupOf(page)).overtimePayments.filter((row) => String(row.paymentMonth).startsWith("2030-12"));

    /** Exclui o recebimento de 12/2030 (e, com ele, as horas que pagou). */
    async function removeReceipt(page: Page) {
      await page.goto("/recebimentos?mes=2030-12");
      await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");
      const form = page.getByTestId("income-month-form");
      // Um mês que não existe abre o formulário de inclusão (sem "Excluir mês"): é só fechar.
      const remove = form.getByRole("button", { name: "Excluir mês" });
      await expect(form.getByRole("button", { name: "Cancelar" })).toBeVisible();
      if (await remove.isVisible()) {
        await remove.click();
        await expect(form).toBeHidden();
      } else {
        await form.getByRole("button", { name: "Cancelar" }).click();
      }
    }

    test("salvar guarda o holerite linha a linha, e remover vale ao salvar (spec 131)", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop-chrome", "Grava dados do schema de teste: só um perfil.");
      await removeReceipt(page);

      try {
        const form = await openNewReceipt(page);
        await form.getByTestId("payslip-pdf-input").setInputFiles(pdf("31/dezembro/2030"));
        await expect(form.getByTestId("payslip-statement")).toHaveCount(1);
        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toBeHidden();

        const lines = (await backupOf(page)).incomeStatementLines;
        expect(lines.length).toBeGreaterThanOrEqual(6);

        await page.goto("/recebimentos?mes=2030-12");
        await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");
        const statement = form.getByTestId("payslip-statement");
        await expect(statement).toContainText("6 linhas");
        await expect(statement).not.toContainText("entra ao salvar");
        await form.getByRole("button", { name: /Remover o holerite linha a linha/ }).click();
        await expect(statement).toHaveCount(0);
        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toBeHidden();
        expect((await backupOf(page)).incomeStatementLines.length).toBe(lines.length - 6);
      } finally {
        await removeReceipt(page);
      }
    });

    test("o PDF preenche o dinheiro e as horas pagas; gravar é um passo só, e excluir leva as horas", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop-chrome", "Grava dados do schema de teste: só um perfil.");
      test.skip((await backupOf(page)).overtimeMonths.length === 0, "Sem meses de horas extras.");

      try {
        const form = await openNewReceipt(page);
        await form.getByTestId("payslip-pdf-input").setInputFiles(pdf("31/dezembro/2030"));
        await expect(form.getByRole("textbox", { name: "Mês" })).toHaveValue("12/2030");
        await expect(form.getByTestId("income-payslip")).toHaveCount(1);

        // A aba já mostra as horas distribuídas pela sugestão.
        const tab = form.getByTestId("income-hours-tab");
        await expect(tab).toContainText("14 h");
        await tab.click();
        await expect(form.getByTestId("paid-hours-summary")).toContainText("O holerite pagou 14 h: 10 h a 50% e 4 h a 75%");

        // A sugestão distribui tudo o que o holerite pagou, sem passar das horas em aberto de cada mês.
        const totals = form.getByTestId("paid-hours-totals");
        await expect(totals.locator('[data-kind="OVERTIME_50"]')).toHaveText("10 / 10");
        await expect(totals.locator('[data-kind="OVERTIME_75"]')).toHaveText("4 / 4");
        await expect(totals.locator('[data-kind="OVERTIME_100"]')).toHaveText("0 / 0");

        // Passar do que o holerite pagou é recusado, com o aviso na tela.
        const first = form.getByTestId("paid-hours-row").first().getByRole("textbox").first();
        const original = await first.inputValue();
        await first.fill("99");
        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toContainText("mais horas a 50% do que o holerite pagou");

        // Tirar horas da tabela deixa-as sem mês de trabalho, e a aba avisa.
        await first.fill("");
        await expect(form.getByTestId("paid-hours-leftover")).toContainText("ficam sem mês de trabalho");
        await first.fill(original);

        // Um Salvar só grava o recebimento, as horas pagas e a transcrição do holerite.
        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toBeHidden();
        const tables = await backupOf(page);
        const month = tables.incomeMonths.find((row) => String(row.month).startsWith("2030-12"))!;
        expect(month).toBeTruthy();
        const saved = await paymentsOf(page);
        expect(saved.length).toBeGreaterThan(0);
        expect(saved.reduce((sum, row) => sum + Number(row.hours50) + Number(row.hours75) + Number(row.hours100), 0)).toBe(14);
        const records = tables.incomeHourRecords.filter((row) => row.incomeMonthId === month.id).map((row) => [row.kind, Number(row.paidHours), Number(row.paidAmount)]);
        expect(records).toEqual(expect.arrayContaining([["NORMAL", 200, 10000], ["OVERTIME_50", 10, 750], ["OVERTIME_75", 4, 350]]));

        // Reabrir o recebimento mostra o que ele pagou, e a lista de Horas extras não tem como editá-lo.
        await page.goto("/recebimentos?mes=2030-12");
        const reopened = page.getByTestId("income-month-form");
        await expect(reopened).toBeVisible();
        await reopened.getByTestId("income-hours-tab").click();
        await expect(reopened.getByTestId("paid-hours-registered")).toContainText("Este recebimento pagou 14 h em horas extras");
        const reopenedTotals = reopened.getByTestId("paid-hours-totals");
        await expect(reopenedTotals.locator('[data-kind="OVERTIME_50"]')).toHaveText("10");
        await expect(reopenedTotals.locator('[data-kind="OVERTIME_75"]')).toHaveText("4");

        // Excluir o recebimento tira o dinheiro e as horas que ele pagou, juntos.
        await reopened.getByRole("button", { name: "Excluir mês" }).click();
        await expect(reopened).toBeHidden();
        expect(await paymentsOf(page)).toHaveLength(0);
      } finally {
        await removeReceipt(page);
      }

      const tables = await backupOf(page);
      expect(tables.incomeMonths.some((row) => String(row.month).startsWith("2030-12"))).toBe(false);
      expect(await paymentsOf(page)).toHaveLength(0);
    });

    test("horas além do lançado ficam registradas, marcadas nas duas telas, e sobem para o resumo", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop-chrome", "Grava dados do schema de teste: só um perfil.");
      test.skip((await backupOf(page)).overtimeMonths.length === 0, "Sem meses de horas extras.");

      try {
        const form = await openNewReceipt(page);
        const month = form.getByRole("textbox", { name: "Mês" });
        await month.fill("12/2030");
        await month.blur();
        await form.getByTestId("income-hours-tab").click();

        // Muito mais do que o mês pede: a linha é marcada, e nada é recusado (não há holerite lido para limitar).
        const row = form.getByTestId("paid-hours-table").getByTestId("paid-hours-row").first();
        const workMonth = (await row.getAttribute("data-month"))!;
        await expect(row.getByTestId("paid-hours-over")).toHaveCount(0);
        await row.getByRole("textbox").first().fill("300");
        await expect(row.getByTestId("paid-hours-over")).toContainText("além do lançado");
        expect(Number(await row.getByTestId("paid-hours-over").getAttribute("data-hours"))).toBeGreaterThan(0);

        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toBeHidden();
        expect((await paymentsOf(page)).some((payment) => Number(payment.hours50) === 300)).toBe(true);

        // Nas Horas extras, o mês aparece com o que passou do lançado; ao abrir, o resumo diz o mesmo.
        await page.goto("/recebimentos/horas-extras");
        await expect(page.getByTestId("overtime-workspace")).toHaveAttribute("data-hydrated");
        const tableRow = page.locator(`[data-testid="overtime-row"][data-month="${workMonth}"]`).filter({ visible: true });
        await expect(tableRow.getByTestId("overtime-overpaid")).toContainText("a mais");
        await tableRow.getByRole("button", { name: /^Abrir / }).click();
        await expect(page.getByTestId("income-month-form").getByTestId("overtime-payment-summary")).toContainText("Além do lançado");
        await page.keyboard.press("Escape");
      } finally {
        await removeReceipt(page);
      }

      expect(await paymentsOf(page)).toHaveLength(0);
    });

    test("horas que o holerite pagou e ficaram sem mês aparecem nas Horas extras, com Distribuir", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop-chrome", "Grava dados do schema de teste: só um perfil.");
      test.skip((await backupOf(page)).overtimeMonths.length === 0, "Sem meses de horas extras.");

      try {
        const form = await openNewReceipt(page);
        await form.getByTestId("payslip-pdf-input").setInputFiles(pdf("31/dezembro/2030"));
        await expect(form.getByRole("textbox", { name: "Mês" })).toHaveValue("12/2030");
        await form.getByTestId("income-hours-tab").click();
        await expect(form.getByTestId("paid-hours-totals").locator('[data-kind="OVERTIME_50"]')).toHaveText("10 / 10");
        // Nada vai para mês nenhum: as 14 h do holerite ficam sem mês de trabalho.
        for (const input of await form.getByTestId("paid-hours-table").getByRole("textbox").all()) await input.fill("");
        await expect(form.getByTestId("paid-hours-leftover")).toBeVisible();
        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toBeHidden();

        await page.goto("/recebimentos/horas-extras?ano=2030");
        await expect(page.getByTestId("overtime-workspace")).toHaveAttribute("data-hydrated");
        const distribute = page.getByTestId("overtime-unassigned").locator('button[data-payslip="2030-12"]');
        await expect(distribute).toHaveAttribute("data-hours", "1400");
        await distribute.click();
        const reopened = page.getByTestId("income-month-form");
        await expect(reopened.getByTestId("income-hours-tab")).toHaveAttribute("aria-selected", "true");
        await expect(reopened.getByTestId("paid-hours-recorded")).toContainText("10 h a 50%");
        await page.keyboard.press("Escape");
      } finally {
        await removeReceipt(page);
      }
    });

    test("só as horas lançadas se salvam antes de o holerite chegar, sem criar o mês de dinheiro", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop-chrome", "Grava dados do schema de teste: só um perfil.");
      const form = await openNewReceipt(page);
      const month = form.getByRole("textbox", { name: "Mês" });
      await month.fill("11/2030");
      await month.blur();
      await form.getByTestId("income-declared-tab").click();
      await form.getByRole("textbox", { name: "Dia útil, até 2 h/dia" }).fill("5");
      await form.getByRole("button", { name: "Salvar" }).click();
      await expect(form).toBeHidden();

      const saved = await backupOf(page);
      expect(saved.overtimeMonths.some((row) => String(row.month).startsWith("2030-11"))).toBe(true);
      expect(saved.incomeMonths.some((row) => String(row.month).startsWith("2030-11"))).toBe(false);

      // O mês aparece no acompanhamento e se exclui pela própria aba.
      await page.goto("/recebimentos/horas-extras?ano=2030");
      await expect(page.getByTestId("overtime-workspace")).toHaveAttribute("data-hydrated");
      await page.locator('[data-testid="overtime-row"][data-month="2030-11"]').getByRole("button", { name: /^Abrir / }).filter({ visible: true }).click();
      const reopened = page.getByTestId("income-month-form");
      await expect(reopened.getByTestId("overtime-declared-total")).toContainText("5 h");

      // Trocar de mês com horas digitadas e não salvas pede confirmação; recusar mantém tudo.
      const hours = reopened.getByRole("textbox", { name: "Dia útil, até 2 h/dia" });
      await hours.fill("7");
      let question = "";
      page.once("dialog", (dialog) => {
        question = dialog.message();
        void dialog.dismiss();
      });
      const picker = reopened.getByRole("textbox", { name: "Mês", exact: true });
      await picker.fill("10/2030");
      await picker.blur();
      await expect.poll(() => question).toContain("serão descartadas");
      await expect(picker).toHaveValue("11/2030");
      await expect(hours).toHaveValue("7");
      await hours.fill("5");

      await reopened.getByRole("button", { name: "Excluir horas lançadas" }).click();
      await expect(reopened).toBeHidden();
      expect((await backupOf(page)).overtimeMonths.some((row) => String(row.month).startsWith("2030-11"))).toBe(false);
    });

    test("o PDF lido é guardado, abre pelo anexo do mês e só para quem está logado", async ({ page, playwright, baseURL }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop-chrome", "Grava dados do schema de teste: só um perfil.");
      let href: string | null = null;

      try {
        const form = await openNewReceipt(page);
        await form.getByTestId("payslip-pdf-input").setInputFiles(pdf("31/dezembro/2030"));
        // Com o Gemini de verdade a leitura leva 15 a 30 s: E2E_READ_TIMEOUT_MS dá o prazo.
        await expect(form.getByRole("textbox", { name: "Mês" })).toHaveValue("12/2030", { timeout: Number(process.env.E2E_READ_TIMEOUT_MS) || 10_000 });

        // O PDF já foi guardado, mas só passa a ser do mês quando o usuário salva.
        const attachment = form.getByTestId("income-document");
        await expect(attachment).toHaveCount(1);
        await expect(attachment).toContainText("holerite.pdf");
        await expect(attachment).toContainText("entra ao salvar");
        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toBeHidden();

        // Reabrir o mês mostra o anexo, e o link entrega o PDF pelo app, sem guardar no navegador.
        await page.goto("/recebimentos?mes=2030-12");
        await expect(form).toBeVisible();
        await expect(form.getByTestId("income-document")).toHaveCount(1);
        await expect(form.getByTestId("income-document")).not.toContainText("entra ao salvar");
        href = await form.getByTestId("income-document").getByRole("link", { name: "Abrir" }).getAttribute("href");
        expect(href).toMatch(/^\/api\/recebimentos\/documentos\/[0-9a-f-]{36}$/);

        const file = await page.request.get(href!);
        expect(file.status()).toBe(200);
        expect(file.headers()["content-type"]).toBe("application/pdf");
        expect(file.headers()["cache-control"]).toBe("private, no-store");
        expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");

        // Sem sessão, não abre (401), e um endereço que não é de documento é 404.
        const anonymous = await playwright.request.newContext({ baseURL: baseURL!, storageState: SIGNED_OUT });
        expect((await anonymous.get(href!)).status()).toBe(401);
        await anonymous.dispose();
        expect((await page.request.get("/api/recebimentos/documentos/nao-e-um-id")).status()).toBe(404);

        // Remover o anexo e salvar apaga o arquivo.
        await form.getByRole("button", { name: /^Remover holerite\.pdf/ }).click();
        await expect(form.getByTestId("income-document")).toHaveCount(0);
        await form.getByRole("button", { name: "Salvar" }).click();
        await expect(form).toBeHidden();
        expect((await page.request.get(href!)).status()).toBe(404);
      } finally {
        await removeReceipt(page);
      }

      expect(((await backupOf(page)).incomeMonths).some((row) => String(row.month).startsWith("2030-12"))).toBe(false);
      expect(await paymentsOf(page)).toHaveLength(0);
    });
  });
});

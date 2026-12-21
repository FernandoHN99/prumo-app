import { expect, test, type Page } from "@playwright/test";

import { stubQuoteChecks, stubRun, stubSummary } from "./support/quote-checks";

// A checagem de abertura grava no banco; aqui ela é substituída por uma
// resposta fixa, e os cenários de edição sempre descartam.
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

// A edição à mão só existe para cotação não encontrada ou com falha (spec
// 028). Os dados reais costumam não ter nenhuma; os cenários de edição rodam
// só quando a competência aberta tem uma.
async function skipWithoutEditableQuote(page: Page) {
  const editable = await page.getByRole("button", { name: "Editar cotações" }).count();
  test.skip(editable === 0, "Nenhuma cotação editável nos dados reais desta competência.");
}

// Só o mês aberto aceita edição (spec 034).
async function enterQuoteEditMode(page: Page) {
  await page.getByRole("button", { name: "Editar cotações" }).click();
  await expect(page.locator('[data-quote-cell="value"]').first()).toBeVisible();
}

test("o botão de Posições abre as cotações do mês", async ({ page }) => {
  await page.goto("/posicoes?mes=2026-09");
  await expect(page.getByRole("heading", { level: 1, name: "Carteira do mês" })).toBeVisible();

  // O botão fica só no cabeçalho de Posições, não no topo (spec 048).
  const icon = page.getByRole("link", { name: "Cotações do mês" });
  await expect(icon).toHaveCount(1);
  const topBar = page.locator("header").filter({ has: page.getByTestId("nav-trail") });
  await expect(topBar.getByRole("link", { name: "Cotações do mês" })).toHaveCount(0);
  await icon.click();
  await expect(page).toHaveURL(/\/posicoes\/cotacoes\?mes=2026-09$/);
  await expect(page.getByRole("heading", { level: 1, name: "Cotações do mês" })).toBeVisible();
  await expect(page.getByTestId("nav-trail")).toHaveAttribute("data-kind", "quotes");
  await expect(page.getByTestId("nav-trail").getByRole("link", { name: "Posições" })).toBeVisible();

  await expect(page.getByRole("heading", { name: "Cotações de Set/26" })).toBeVisible();
  // O nome do ativo vem da carteira do usuário dos testes ("Bitcoin", "Bitcoin 01"...).
  const btc = page.getByTestId("quote-row").filter({ hasText: "BTC" });
  await expect(btc).toContainText(/Bitcoin/);
  await expect(btc).toContainText("R$");
  await expect(page.getByRole("region", { name: "Última atualização" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Histórico de execuções" })).toBeVisible();
  // O histórico de execuções é o da competência (spec 046).
  await expect(page.getByTestId("run-history-count")).toContainText(/execuç(ão|ões) em Set\/26$/);
  await expect(page.locator("[data-quote-cell]")).toHaveCount(0);

  // Setembro vem inteiro da planilha e dos provedores: nada para editar à mão.
  await expect(page.getByRole("button", { name: "Editar cotações" })).toHaveCount(0);
  await expect(page.getByTestId("quotes-locked")).toContainText("A edição à mão fica disponível só para");

  await page.getByRole("link", { name: "Voltar para Posições" }).click();
  await expect(page).toHaveURL(/\/posicoes\?mes=2026-09$/);
  await expect(page.getByRole("heading", { level: 1, name: "Carteira do mês" })).toBeVisible();
});

test("voltar para Posições com edição pendente pede confirmação", async ({ page }) => {
  await page.goto("/posicoes/cotacoes");
  await skipWithoutEditableQuote(page);
  await enterQuoteEditMode(page);
  const field = page.locator('[data-quote-cell="value"]').first();
  await field.fill("400000,5");
  await expect(page.getByText("1 alteração pendente")).toBeVisible();

  const back = page.getByRole("link", { name: "Voltar para Posições" });
  const messages: string[] = [];
  page.once("dialog", (dialog) => {
    messages.push(dialog.message());
    void dialog.dismiss();
  });
  await back.click();
  await expect.poll(() => messages).toEqual(["Há 1 alteração não salva. Sair e descartá-las?"]);
  await expect(page).toHaveURL(/\/posicoes\/cotacoes$/);
  await expect(field).toHaveValue("400000,5");

  // Aceitar descarta a edição sem gravar e volta para a tabela.
  page.once("dialog", (dialog) => void dialog.accept());
  await back.click();
  await expect(page).toHaveURL(/\/posicoes$/);
  await expect(page.getByRole("heading", { level: 1, name: "Carteira do mês" })).toBeVisible();
});

test("editar cotações mostra a prévia e bloqueia valor inválido", async ({ page }) => {
  await page.goto("/posicoes/cotacoes");
  await skipWithoutEditableQuote(page);
  await enterQuoteEditMode(page);
  await expect(page.getByText("Modo de edição")).toBeVisible();

  const inputs = page.getByRole("textbox", { name: /^Cotação de / });
  await inputs.first().fill("abc");
  await expect(page.getByText("1 valor inválido")).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(page.locator("[data-quote-cell]")).toHaveCount(0);
  await expect(page.getByText(/alteraç(ão|ões) pendente/)).toHaveCount(0);
});

test("a última execução do job aparece no card e avisa cada ativo", async ({ page }) => {
  const automatic = stubRun({
    id: "00000000-0000-4000-8000-000000000003",
    status: "COMPLETED_WITH_ISSUES",
    succeeded: 9,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    failures: [
      {
        symbol: "BTC",
        assets: ["Bitcoin 01", "Bitcoin 02"],
        provider: "coingecko",
        errorCode: "NETWORK_ERROR",
        errorMessage: "Não foi possível conectar ao provedor.",
      },
    ],
  });
  await page.unrouteAll();
  await stubQuoteChecks(page, {
    openCheck: { summary: stubSummary(automatic, automatic.finishedAt) },
    delayMs: 1500,
  });
  // O card da última atualização só aparece no mês corrente, aberto sem mês na URL.
  await page.goto("/posicoes/cotacoes");

  const card = page.getByRole("region", { name: "Última atualização" });
  test.skip((await card.count()) === 0, "A carteira dos testes não tem a competência do mês corrente, a única com o card.");
  // As cotações vêm do job agendado (spec 053): a abertura não as atualiza, e o
  // card não diz que está atualizando nem tem botão.
  await expect(card).not.toContainText("Atualizando cotações…");
  await expect(card.getByRole("button")).toHaveCount(0);

  const toast = page.getByTestId("app-toast");
  await expect(toast).toContainText("Cotação de BTC não atualizada");
  await expect(toast).toContainText("Bitcoin 01, Bitcoin 02");
  await expect(toast).toContainText("CoinGecko: Não foi possível conectar ao provedor.");
  await expect(card).toContainText("Atualizado agora");
  await expect(card).toContainText("Nessa atualização: 1 cotação com falha (BTC).");
});

test("as páginas removidas não existem mais", async ({ page }) => {
  for (const path of ["/atualizacao", "/importacao"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }

  await page.goto("/configuracao");
  await expect(page.getByRole("heading", { level: 1, name: "Configuração" })).toBeVisible();
  await expect(page.getByText("Dados da carteira")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Revisão de dados|Atualização/ })).toHaveCount(0);
});

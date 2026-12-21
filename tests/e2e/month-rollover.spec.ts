import { expect, test } from "@playwright/test";

import { stubQuoteChecks } from "./support/quote-checks";

// A virada real cria competências no banco; aqui a checagem de abertura devolve
// um resultado fixo e só a apresentação é conferida.

const NOTICE = {
  monthIds: ["00000000-0000-4000-8000-0000000000aa"],
  months: ["2026-12"],
  closedMonth: "2026-11",
  closingDay: "2026-11-30",
};

test("a competência criada sozinha é avisada até o OK (spec 141)", async ({ page }) => {
  await stubQuoteChecks(page, {
    openCheck: {
      rollover: {
        state: "created",
        months: [{ month: "2026-12", sourceMonth: "2026-11", isCurrent: true, positions: 21, quotesFromHistory: [], carriedQuotes: [] }],
      },
      notice: NOTICE,
      summary: null,
    },
  });
  await page.goto("/");

  const notice = page.getByTestId("month-rollover-notice");
  await expect(notice).toContainText("Competência de dezembro de 2026 criada");
  await expect(notice).toContainText("As posições e os rateios passaram para Dez/26.");
  await expect(notice).toContainText("Nov/26 foi fechada com os valores de 30/11/2026");
  // A criação do mês corrente não repete o aviso num toast.
  await expect(page.getByTestId("app-toast")).toHaveCount(0);

  // Os ids do cenário não existem: o OK não grava nada nos dados reais.
  await notice.getByRole("button", { name: "OK" }).click();
  await expect(notice).toHaveCount(0);
});

test("o aviso aparece em qualquer tela de Investimentos e lista vários meses", async ({ page }) => {
  await stubQuoteChecks(page, {
    openCheck: { notice: { ...NOTICE, months: ["2026-11", "2026-12"], closedMonth: "2026-10", closingDay: "2026-10-31" }, summary: null },
  });
  await page.goto("/posicoes");

  const notice = page.getByTestId("month-rollover-notice");
  await expect(notice).toContainText("2 competências criadas");
  await expect(notice).toContainText("Nov/26 e Dez/26, cada uma a partir da anterior.");
  await expect(notice).toContainText("Out/26 foi fechada com os valores de 31/10/2026");
  await page.keyboard.press("Escape");
  await expect(notice).toHaveCount(0);
});

test("meses passados sem cotação diária são apontados", async ({ page }) => {
  await stubQuoteChecks(page, {
    openCheck: {
      rollover: {
        state: "created",
        months: [
          {
            month: "2026-11",
            sourceMonth: "2026-10",
            isCurrent: false,
            positions: 21,
            quotesFromHistory: [],
            carriedQuotes: ["BTC", "VOO"],
          },
          {
            month: "2026-12",
            sourceMonth: "2026-11",
            isCurrent: true,
            positions: 21,
            quotesFromHistory: [],
            carriedQuotes: ["BTC", "VOO"],
          },
        ],
      },
      summary: null,
    },
  });
  await page.goto("/posicoes?mes=2026-09");

  const toast = page.getByTestId("app-toast");
  await expect(toast).toContainText("2 competências criadas: Nov/26 e Dez/26");
  await expect(toast).toContainText("Cada mês copiou as posições e os rateios do anterior, a partir de Out/26.");
  await expect(toast).toContainText("Nov/26");
  await expect(toast).toContainText("Repete a cotação de Out/26 em BTC, VOO.");
  await expect(toast).not.toContainText("Repete a cotação de Nov/26");

  await toast.locator('button[aria-label="Fechar aviso"]').click();
  await expect(toast).toHaveCount(0);
});

test("uma falha na virada de mês é avisada sem quebrar a página", async ({ page }) => {
  await stubQuoteChecks(page, {
    openCheck: {
      rollover: { state: "unavailable", message: "Não foi possível criar a competência do mês." },
      summary: null,
    },
  });
  await page.goto("/");

  await expect(page.getByTestId("app-toast")).toContainText("Não foi possível criar a competência do mês");
  await expect(page.getByRole("heading", { level: 1, name: "Patrimônio consolidado" })).toBeVisible();
});

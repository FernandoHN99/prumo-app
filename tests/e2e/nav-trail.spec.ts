import { expect, test } from "@playwright/test";

import { currentPageLink, openNav } from "./support/area-nav";
import { firstPositionName } from "./support/positions";
import { stubQuoteChecks } from "./support/quote-checks";
import { competenceNav, waitForCompetenceHydration } from "./support/competence";

// Specs 073 e 110: a trilha do topo diz onde o usuário está ("Investimentos ›
// Posições › Porquinho") e substitui as abas e a pílula "Você está em"; a
// Configuração é um item do rodapé do menu, não uma aba. Só leitura.
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

test("a trilha mostra a tela, a posição e as cotações; a Configuração é um item do rodapé", async ({ page }) => {
  const trail = page.getByTestId("nav-trail");
  const current = trail.locator("[aria-current='page']");

  await page.goto("/posicoes?mes=2026-09");
  await waitForCompetenceHydration(page);
  await expect(trail).toContainText("Investimentos");
  await expect(current).toHaveText("Posições");
  await expect(trail).not.toHaveAttribute("data-kind", /.+/);
  await expect(page.getByTestId("nav-island")).toHaveCount(0);

  // A primeira posição da carteira do usuário dos testes, seja qual for.
  const asset = await firstPositionName(page);
  await page.getByTestId("position-row").getByRole("link", { name: asset, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: asset })).toBeVisible();
  await expect(trail).toHaveAttribute("data-kind", "position");
  await expect(current).toHaveText(asset);
  // "Posições" vira o caminho de volta, com o mês aberto; a faixa de
  // competências mostra só os meses da posição.
  await expect(trail.getByRole("link", { name: "Posições" })).toHaveAttribute("href", "/posicoes?mes=2026-09");
  await expect(competenceNav(page)).toHaveAttribute("data-scoped", "true");

  await page.goto("/posicoes/cotacoes?mes=2026-09");
  await expect(trail).toHaveAttribute("data-kind", "quotes");
  await expect(current).toContainText("Cotações · Set/26");
  // Nas cotações, a faixa é a de sempre.
  await expect(competenceNav(page)).not.toHaveAttribute("data-scoped", "true");

  await page.goto("/configuracao?mes=2026-09");
  await expect(trail).not.toContainText("Investimentos");
  await expect(current).toHaveText("Configuração");
  await expect(page.getByRole("link", { name: "Configuração da carteira" })).toHaveCount(0);
  await expect(page.getByTestId("settings-tab")).toHaveCount(0);

  const nav = await openNav(page);
  await expect(currentPageLink(nav)).toHaveCount(1);
  await expect(nav.getByTestId("area-link-settings")).toHaveAttribute("aria-current", "page");
});

test("o topo cabe em telas estreitas, com a trilha e o menu", async ({ page }) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 760 });
    for (const path of ["/posicoes/cotacoes?mes=2026-09", "/configuracao?mes=2026-09"]) {
      await page.goto(path);
      await expect(page.getByTestId("nav-trail")).toBeVisible();
      await expect(page.getByTestId("area-menu-button")).toBeVisible();
      // O topo inteiro cabe na tela.
      const header = await page.locator("header").first().evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(header, `${width} px (${path})`).toBeLessThanOrEqual(0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${width} px (${path})`).toBeLessThanOrEqual(0);
    }
  }
});

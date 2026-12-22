import { expect, test, type Page } from "@playwright/test";

import { currentPageLink, goToPage, openNav } from "./support/area-nav";
import { competenceNav, competenceTrigger } from "./support/competence";
import { stubQuoteChecks } from "./support/quote-checks";
import { openTargetSettings, waitForTargetEditorHydration } from "./support/target-editor";

// Specs 110 e 129: a barra lateral é uma árvore. Clicar numa área só abre ou
// fecha as telas dela (por padrão, aberta só a área atual), a Configuração fica no
// rodapé e a Previdência é uma tela de Investimentos. No celular a árvore é a
// gaveta do hambúrguer. Só leitura; as áreas com concessão rodam no servidor
// `recebimentos-teste` (E2E_BASE_URL).
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

const responds = async (page: Page, url: string) => (await page.request.get(url)).status() === 200;

test("Investimentos abre na Visão geral, com as telas dentro do grupo e um único item preenchido", async ({ page }) => {
  await page.goto("/?mes=2026-09");
  const nav = await openNav(page);
  const pages = nav.getByTestId("area-pages-investments");

  await expect(pages.getByRole("link", { name: "Visão geral" })).toHaveAttribute("aria-current", "page");
  await expect(pages.getByRole("link", { name: "Posições" })).toBeVisible();
  await expect(pages.getByRole("link", { name: "Previdência" })).toHaveCount((await responds(page, "/previdencia")) ? 1 : 0);
  await expect(currentPageLink(nav)).toHaveCount(1);
  // As outras áreas ficam fechadas: sem as telas delas.
  await expect(nav.getByTestId("area-pages-income")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Horas extras" })).toHaveCount(0);
});

test("clicar na área só abre e fecha as telas dela, sem sair da tela atual", async ({ page }) => {
  await page.goto("/posicoes?mes=2026-09");
  const nav = await openNav(page);
  const area = nav.getByTestId("area-link-investments");

  await expect(nav.getByTestId("page-link-positions")).toHaveAttribute("aria-current", "page");
  await expect(nav.getByTestId("page-link-overview")).toHaveAttribute("href", "/?mes=2026-09");
  await expect(area).toHaveAttribute("aria-expanded", "true");

  await area.click();
  await expect(area).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByTestId("area-pages-investments")).toHaveCount(0);
  await expect(page).toHaveURL(/\/posicoes\?mes=2026-09$/);

  // A escolha vale ao recarregar, e outro clique reabre.
  await page.reload();
  const again = await openNav(page);
  await expect(again.getByTestId("area-link-investments")).toHaveAttribute("aria-expanded", "false");
  await again.getByTestId("area-link-investments").click();
  await expect(again.getByTestId("area-pages-investments")).toBeVisible();
  await expect(page).toHaveURL(/\/posicoes\?mes=2026-09$/);
});

test("a Configuração fica no rodapé, fora dos grupos, e fecha o grupo de Investimentos", async ({ page }) => {
  await page.goto("/posicoes?mes=2026-09");
  await goToPage(page, "Configuração");
  await expect(page).toHaveURL(/\/configuracao\?mes=2026-09$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Configuração" })).toBeVisible();

  const nav = await openNav(page);
  await expect(nav.getByTestId("area-link-settings")).toHaveAttribute("aria-current", "page");
  await expect(nav.getByTestId("area-pages-investments")).toHaveCount(0);
  await expect(currentPageLink(nav)).toHaveCount(1);
});

test("a Configuração não tem seletor de mês nem abas", async ({ page }) => {
  await page.goto("/configuracao?mes=2026-09");
  await expect(page.getByRole("heading", { level: 1, name: "Configuração" })).toBeVisible();
  await expect(competenceNav(page)).toHaveCount(0);
  await expect(competenceTrigger(page)).toHaveCount(0);
  await expect(page.getByTestId("nav-trail")).toHaveText("Configuração");
  await expect(page.getByRole("navigation", { name: "Seções da configuração" })).toHaveCount(0);
});

test("o endereço antigo das metas abre o modal Ajustes da Visão geral, na mesma competência", async ({ page }) => {
  await page.goto("/configuracao?secao=investimentos&mes=2026-09");
  await expect(page).toHaveURL(/\/\?mes=2026-09&ajustes=1$/);
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();
  await waitForTargetEditorHydration(page);
});

test("alterações pendentes seguram o fechamento do modal Ajustes", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });

  const modal = await openTargetSettings(page, "2026-09");
  await page.getByRole("textbox", { name: "Tolerância em pontos percentuais" }).fill("3");
  await expect(page.getByText("1 alteração", { exact: true })).toBeVisible();

  // Fechar com meta por salvar pergunta antes de descartar; recusado, o modal e o rascunho ficam.
  await page.keyboard.press("Escape");
  await expect.poll(() => dialogs.length).toBe(1);
  expect(dialogs[0]).toContain("alteração não salva");
  await expect(modal).toBeVisible();
  await expect(page.getByText("1 alteração", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(page.getByText("1 alteração", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
});

test("com a concessão, a Previdência é uma tela de Investimentos, não uma área", async ({ page }) => {
  test.skip(!(await responds(page, "/previdencia")), "O usuário dos testes não tem Previdência.");

  await page.goto("/previdencia");
  await expect(page.getByTestId("pension-view")).toHaveAttribute("data-hydrated");
  await expect(page.getByRole("heading", { level: 1, name: "Previdência" })).toBeVisible();

  const nav = await openNav(page);
  await expect(nav.getByTestId("area-link-pension")).toHaveCount(0);
  await expect(nav.getByTestId("area-pages-investments").getByTestId("page-link-pension")).toHaveAttribute("aria-current", "page");
});

test("com a concessão, Renda abre em Entradas e saídas, com as Horas extras e o ano na troca", async ({ page }) => {
  test.skip(!(await responds(page, "/api/recebimentos/backup")), "O usuário dos testes não tem Recebimentos.");

  await page.goto("/recebimentos?ano=2026");
  await expect(page.getByTestId("income-workspace")).toHaveAttribute("data-hydrated");

  const nav = await openNav(page);
  const pages = nav.getByTestId("area-pages-income");
  await expect(pages.getByTestId("page-link-income")).toHaveAttribute("aria-current", "page");
  await expect(pages.getByTestId("page-link-overtime")).toHaveAttribute("href", "/recebimentos/horas-extras?ano=2026");
  await expect(nav.getByTestId("area-pages-investments")).toHaveCount(0);
  await expect(currentPageLink(nav)).toHaveCount(1);
});

test("no celular, a gaveta fecha ao escolher uma tela", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "desktop-chrome", "A gaveta é do celular; no computador a barra fica à vista.");

  await page.goto("/");
  await goToPage(page, "Posições");
  await expect(page).toHaveURL(/\/posicoes/, { timeout: 20_000 });
  await expect(page.getByTestId("area-menu")).toBeHidden();
  await expect(page.getByTestId("nav-trail").locator("[aria-current='page']")).toHaveText("Posições");
});

test("barra recolhida: só ícones, com as telas do grupo aberto e o nome no title", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chrome", "A barra recolhível é do computador.");

  await page.goto("/");
  const sidebar = page.getByTestId("area-sidebar");
  await page.getByTestId("area-sidebar-toggle").click();

  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  await expect.poll(async () => (await sidebar.boundingBox())?.width).toBe(72);
  await expect(sidebar.getByTestId("page-link-positions")).toHaveAttribute("title", "Posições");
  await expect(sidebar.getByTestId("area-link-settings")).toHaveAttribute("title", "Configuração");
  await expect(currentPageLink(sidebar)).toHaveCount(1);

  await page.getByTestId("area-sidebar-toggle").click();
  await expect(sidebar).not.toHaveAttribute("data-collapsed", "true");
});

test("a barra lateral fica fixa e rola separada da página", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chrome", "A barra fixa é do computador.");

  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto("/configuracao");
  const sidebar = page.getByTestId("area-sidebar");
  const nav = sidebar.getByRole("navigation", { name: "Áreas" });
  const investments = nav.getByTestId("area-link-investments");
  if ((await investments.getAttribute("aria-expanded")) === "false") await investments.click();

  // Rolar o menu até o fim não leva a página junto.
  await nav.hover();
  for (let turn = 0; turn < 8; turn++) await page.mouse.wheel(0, 300);
  await expect.poll(() => nav.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1)).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // Rolar a página até o fim não tira a barra do lugar.
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await sidebar.boundingBox()).toMatchObject({ y: 0, height: 420 });
});

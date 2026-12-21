import { expect, test, type Page } from "@playwright/test";

import { stubQuoteChecks } from "./support/quote-checks";

// Puxar para atualizar (spec 133): só leitura. O gesto é simulado com eventos de toque.

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, "Gesto de toque.");
  await stubQuoteChecks(page);
});

async function drag(page: Page, distance: number, release = true) {
  const target = page.locator("main");
  const at = (y: number) => [{ identifier: 1, clientX: 200, clientY: y }];
  const send = (type: string, touches: ReturnType<typeof at>, changed = touches) =>
    target.dispatchEvent(type, { touches, targetTouches: touches, changedTouches: changed });

  await send("touchstart", at(200));
  await send("touchmove", at(200 + distance / 2));
  await send("touchmove", at(200 + distance));
  if (release) await send("touchend", [], at(200 + distance));
}

/** Conta as releituras da tela pedidas ao servidor (o `router.refresh()`). */
function countRefreshes(page: Page) {
  const seen = { total: 0 };
  page.on("request", (request) => {
    const headers = request.headers();
    if (headers["rsc"] && !headers["next-router-prefetch"] && new URL(request.url()).pathname === "/configuracao") seen.total += 1;
  });
  return seen;
}

async function openSettings(page: Page) {
  await page.goto("/configuracao", { waitUntil: "networkidle" });
}

test("puxar no topo relê a tela e o indicador some depois", async ({ page }) => {
  await openSettings(page);
  const refreshes = countRefreshes(page);
  const indicator = page.getByTestId("pull-to-refresh");

  await drag(page, 180, false);
  await expect(indicator).toHaveAttribute("data-state", "ready");
  await page.locator("main").dispatchEvent("touchend", { touches: [], targetTouches: [], changedTouches: [] });

  await expect.poll(() => refreshes.total).toBeGreaterThan(0);
  await expect(indicator).toHaveCount(0);
});

test("um puxão curto não atualiza", async ({ page }) => {
  await openSettings(page);
  const refreshes = countRefreshes(page);

  await drag(page, 60);
  await expect(page.getByTestId("pull-to-refresh")).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(refreshes.total).toBe(0);
});

test("com o menu aberto, puxar não faz nada", async ({ page }) => {
  await openSettings(page);
  await page.getByRole("button", { name: /Abrir o menu/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const refreshes = countRefreshes(page);

  await drag(page, 180);
  await page.waitForTimeout(800);
  expect(refreshes.total).toBe(0);
});

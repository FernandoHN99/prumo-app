import { expect, type Locator, type Page } from "@playwright/test";

// Navegação por áreas e telas (spec 110). No computador a barra lateral já está
// à vista; no celular o menu é a gaveta do hambúrguer, que o teste abre antes
// de procurar os links e que fecha ao escolher uma tela.

/** O menu à vista: a barra lateral, ou a gaveta recém-aberta no celular. */
export async function openNav(page: Page): Promise<Locator> {
  const sidebar = page.getByTestId("area-sidebar");
  const menuButton = page.getByTestId("area-menu-button");

  // As telas têm `loading.tsx`: logo depois de navegar o menu ainda não montou. Espera a barra (computador) ou o botão
  // do menu (celular) aparecer antes de escolher, para não tomar a pressa por um menu ausente.
  await expect.poll(async () => (await sidebar.isVisible()) || (await menuButton.isVisible()), { timeout: 30_000 }).toBe(true);

  if (await sidebar.isVisible()) {
    return sidebar;
  }

  await menuButton.click();
  const menu = page.getByTestId("area-menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** Abre o menu e vai à tela pelo nome do link ("Posições", "Horas extras"). */
export async function goToPage(page: Page, name: string) {
  const nav = await openNav(page);
  await nav.getByRole("link", { name, exact: true }).click();
}

/** A tela atual no menu: o único link preenchido, com `aria-current="page"`. */
export function currentPageLink(nav: Locator) {
  return nav.locator("a[aria-current='page']");
}

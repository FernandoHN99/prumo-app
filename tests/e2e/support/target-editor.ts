import { expect, type Page } from "@playwright/test";

// As metas da carteira abrem no modal "Ajustes" da Visão geral (spec 116), que antes
// eram a página de Configuração. O editor carrega ao abrir e marca `data-hydrated` ao
// montar no navegador; antes disso os campos e botões não respondem.

/** Espera o editor de metas hidratar. */
export async function waitForTargetEditorHydration(page: Page) {
  await expect(page.getByTestId("target-editor")).toHaveAttribute("data-hydrated");
}

/** Abre o modal Ajustes da Visão geral (por `?ajustes=1`) e espera o editor de metas ficar pronto. */
export async function openTargetSettings(page: Page, month?: string) {
  await page.goto(month ? `/?mes=${month}&ajustes=1` : "/?ajustes=1");
  const dialog = page.getByRole("dialog", { name: "Ajustes" });
  await expect(dialog).toBeVisible();
  await waitForTargetEditorHydration(page);
  return dialog;
}

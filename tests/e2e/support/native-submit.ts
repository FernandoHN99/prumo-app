import type { Page } from "@playwright/test";

/**
 * Envia o primeiro `<form>` da página pelo caminho nativo do navegador, como faria um clique ou um Enter
 * dado antes de o React hidratar. `requestSubmit()` ignora um botão desabilitado: é o pior caso, uma
 * automação ou extensão que não espera a página ficar pronta. Devolve a navegação que o envio causou, para
 * o cenário conferir o método e o endereço pedidos.
 */
export async function submitNatively(page: Page) {
  const navigation = page.waitForRequest(
    (request) => request.isNavigationRequest() && request.frame() === page.mainFrame(),
    { timeout: 10_000 },
  );

  await page.locator("form").first().evaluate((form) => (form as HTMLFormElement).requestSubmit());

  const request = await navigation;
  await page.waitForLoadState("domcontentloaded");

  return { method: request.method(), url: new URL(request.url()) };
}

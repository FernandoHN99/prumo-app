import { expect, test } from "@playwright/test";

import { SIGNED_OUT, testUser } from "./support/auth";
import { submitNatively } from "./support/native-submit";
import { stubQuoteChecks } from "./support/quote-checks";

// Login (spec 050): sem sessão, nada dos dados aparece.
test.describe("sem sessão", () => {
  test.use({ storageState: SIGNED_OUT });

  test("as páginas levam à entrada e voltam ao endereço pedido", async ({ page }) => {
    await stubQuoteChecks(page);
    await page.goto("/posicoes");
    await expect(page).toHaveURL(/\/entrar\?para=%2Fposicoes$/);
    await expect(page.getByRole("heading", { name: "Prumo" })).toBeVisible();

    const { email, password } = testUser();
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha").fill(password);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/posicoes$/);
    await expect(page.getByRole("heading", { level: 1, name: "Carteira do mês" })).toBeVisible();
  });

  test("senha errada mostra o aviso e não entra", async ({ page }) => {
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(testUser().email);
    await page.getByLabel("Senha").fill("senha-incorreta-do-teste");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("E-mail ou senha incorretos.");
    await expect(page).toHaveURL(/\/entrar$/);
  });

  test("o botão habilita quando a página hidrata e o Enter entra", async ({ page }) => {
    await stubQuoteChecks(page);
    await page.goto("/entrar");

    const { email, password } = testUser();
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha").fill(password);
    await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeEnabled();
    await page.getByLabel("Senha").press("Enter");
    await expect(page).toHaveURL(/\/$/);
  });

  test("as rotas de dados respondem 401", async ({ request }) => {
    expect((await request.get("/api/backup")).status()).toBe(401);
    const check = await request.post("/api/quotes/open-check", { data: {} });
    expect(check.status()).toBe(401);
  });

  test("um e-mail fora da lista não cria conta", async ({ page }) => {
    await page.goto("/entrar");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await page.getByLabel("Nome").fill("Visitante");
    await page.getByLabel("E-mail").fill("visitante@exemplo.test");
    await page.getByLabel("Senha").fill("senha-de-visitante-123");
    await page.getByRole("button", { name: "Criar conta", exact: true }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText("não tem permissão para criar conta");
  });
});

// Antes de o React hidratar, o <form> é HTML puro. Sem `method="post"`, um envio nesse intervalo vira um GET
// para a própria página e leva e-mail e senha para a URL: histórico, logs e cabeçalho Referer (visto em
// 2026-11-09, ao preencher o login por automação logo depois do carregamento). Sem JavaScript o "antes de
// hidratar" dura para sempre, então aqui o que vale é o mesmo que vale no intervalo curto do carregamento.
test.describe("envio antes de hidratar", () => {
  test.use({ storageState: SIGNED_OUT, javaScriptEnabled: false });

  test("um envio nativo vai por POST e a URL não leva e-mail nem senha", async ({ page }) => {
    const { email, password } = testUser();
    await page.goto("/entrar?para=%2Fposicoes");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha").fill(password);

    const navigation = await submitNatively(page);

    expect(navigation.method).toBe("POST");
    // A URL continua a do pedido (com o `para`), sem nenhum campo do formulário.
    expect(navigation.url.search).toBe("?para=%2Fposicoes");
    expect(navigation.url.href).not.toContain(encodeURIComponent(email));
    expect(navigation.url.href).not.toContain(password);
    await expect(page).toHaveURL(/\/entrar\?para=%2Fposicoes$/);
  });

  test("o botão fica desabilitado e o Enter não envia nada enquanto a página não hidrata", async ({ page }) => {
    const { email, password } = testUser();
    const navigations: string[] = [];
    await page.goto("/entrar");
    page.on("request", (request) => {
      if (request.isNavigationRequest()) {
        navigations.push(`${request.method()} ${request.url()}`);
      }
    });

    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha").fill(password);
    await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeDisabled();

    await page.getByLabel("Senha").press("Enter");
    // Um envio nativo começaria agora; dá-lhe tempo para aparecer antes de afirmar que não houve nenhum.
    await page.waitForTimeout(500);

    expect(navigations).toEqual([]);
    await expect(page).toHaveURL(/\/entrar$/);
    await expect(page.getByLabel("Senha")).toHaveValue(password);
  });
});

test("a configuração mostra a conta e o botão de sair", async ({ page }) => {
  await stubQuoteChecks(page);
  await page.goto("/configuracao");
  const account = page.getByRole("region").filter({ hasText: testUser().email });
  await expect(account).toHaveCount(1);
  await expect(account.getByRole("button", { name: "Sair" })).toBeVisible();
});

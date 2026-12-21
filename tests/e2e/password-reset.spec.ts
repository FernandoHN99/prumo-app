import { execFileSync } from "node:child_process";

import { expect, test, type Page } from "@playwright/test";

import { SIGNED_OUT } from "./support/auth";
import { submitNatively } from "./support/native-submit";
import { stubQuoteChecks } from "./support/quote-checks";

// Spec 106: redefinir a senha pelo e-mail. Roda no servidor `senha-teste` (porta 3130, schema
// `teste`), que fala com o Resend de mentira (`resend-falso`, porta 4020): nenhum e-mail
// de verdade sai e nenhum dado real muda. Cada cenário cria a própria conta (e-mail único),
// então não atropelam uns aos outros nem o usuário local dos testes.
//
//   pnpm db:test-schema create teste
//   (subir `resend-falso` e `senha-teste` pelo .claude/launch.json)
//   E2E_PASSWORD_RESET_SCHEMA=teste E2E_BASE_URL=http://localhost:3130 \
//     pnpm exec playwright test tests/e2e/password-reset.spec.ts --no-deps \
//     --project=desktop-chrome --project=mobile-chrome --project=mobile-safari
//
// Sem E2E_PASSWORD_RESET_SCHEMA os cenários são pulados: criar a conta mexe no banco.

const SCHEMA = process.env.E2E_PASSWORD_RESET_SCHEMA;
const FAKE_RESEND = process.env.E2E_FAKE_RESEND_URL ?? "http://127.0.0.1:4020";
const OLD_PASSWORD = "senha-antiga-de-teste-1";
const NEW_PASSWORD = "senha-nova-de-teste-2";

test.skip(!SCHEMA, "Defina E2E_PASSWORD_RESET_SCHEMA (schema de teste) para rodar a redefinição de senha.");
test.use({ storageState: SIGNED_OUT });

function uniqueEmail(prefix = "reset") {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@exemplo.test`;
}

/** Cria a conta direto no schema de teste (o cadastro pela tela só aceita e-mails da lista). */
function createAccount(email: string, password = OLD_PASSWORD) {
  const databaseUrl = execFileSync("pnpm", ["--silent", "db:test-schema", "url", SCHEMA ?? ""], {
    encoding: "utf8",
  }).trim();

  execFileSync("pnpm", ["--silent", "auth:user", "create", email, "Maria", "Teste"], {
    env: { ...process.env, DATABASE_URL: databaseUrl, AUTH_USER_PASSWORD: password },
    stdio: "pipe",
  });
}

type FakeMail = { id: string; to: string[]; subject: string; text: string; html: string };

async function lastMail(to: string): Promise<FakeMail | null> {
  const response = await fetch(`${FAKE_RESEND}/emails/last?to=${encodeURIComponent(to)}`);
  return response.ok ? ((await response.json()) as FakeMail) : null;
}

async function mailCount(to: string) {
  const response = await fetch(`${FAKE_RESEND}/emails/count?to=${encodeURIComponent(to)}`);
  return ((await response.json()) as { count: number }).count;
}

/** O envio sai depois da resposta (`after`), então o e-mail pode chegar um instante depois. */
async function waitForMail(to: string): Promise<FakeMail> {
  let mail: FakeMail | null = null;
  await expect
    .poll(async () => (mail = await lastMail(to)), { message: `e-mail para ${to}`, timeout: 15_000 })
    .not.toBeNull();
  return mail as unknown as FakeMail;
}

function linkIn(mail: FakeMail) {
  const link = /https?:\/\/\S+/.exec(mail.text)?.[0];
  if (!link) {
    throw new Error("O e-mail não trouxe o link.");
  }
  return link;
}

/** O botão só responde depois da hidratação; repete o clique até o modo trocar. */
async function openForgotMode(page: Page) {
  await page.goto("/entrar");
  await expect(async () => {
    await page.getByRole("button", { name: "Esqueci minha senha" }).click();
    await expect(page.getByRole("heading", { name: "Redefinir a senha" })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

async function requestLink(page: Page, email: string) {
  await openForgotMode(page);
  await page.getByLabel("E-mail").fill(email);
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(page.getByRole("status")).toContainText("o link já está a caminho");
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/entrar");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

test("pede o link, abre o e-mail, digita a nova senha duas vezes e entra com ela", async ({ page }) => {
  const email = uniqueEmail();
  createAccount(email);

  await requestLink(page, email);
  const mail = await waitForMail(email);
  expect(mail.subject).toBe("Redefinir a senha do Prumo");
  expect(mail.text).toContain("Maria Teste");
  expect(mail.text).toContain("1 hora");
  expect(mail.html).toContain("Escolher nova senha");

  await page.goto(linkIn(mail));
  await expect(page).toHaveURL(/\/entrar\/redefinir-senha\?token=/);
  await expect(page.getByRole("heading", { name: "Escolha uma nova senha" })).toBeVisible();
  await page.waitForLoadState("networkidle");

  // Mínimo de caracteres e as duas iguais: o aviso aparece antes de qualquer envio.
  await page.getByLabel("Nova senha", { exact: true }).fill("curta");
  await page.getByLabel("Repita a nova senha").fill("curta");
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("pelo menos 10 caracteres");

  await page.getByLabel("Nova senha", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Repita a nova senha").fill(`${NEW_PASSWORD}x`);
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("não são iguais");
  await expect(page).toHaveURL(/\/entrar\/redefinir-senha\?token=/);

  await page.getByLabel("Repita a nova senha").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page).toHaveURL(/\/entrar\?senha=redefinida$/);
  await expect(page.getByRole("status")).toHaveText("Senha redefinida. Entre com a nova senha.");

  // A senha antiga deixa de valer e a nova entra.
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(OLD_PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("E-mail ou senha incorretos.");

  await page.getByLabel("Senha").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  // A primeira visita à página inicial compila no servidor de desenvolvimento: dá tempo.
  await expect(page).toHaveURL(/\/$/, { timeout: 30_000 });
});

test("o link só vale uma vez", async ({ page }) => {
  const email = uniqueEmail();
  createAccount(email);

  await requestLink(page, email);
  const link = linkIn(await waitForMail(email));

  await page.goto(link);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Nova senha", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Repita a nova senha").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page).toHaveURL(/\/entrar\?senha=redefinida$/);

  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Link inválido ou expirado" })).toBeVisible();
  await expect(page.getByLabel("Nova senha", { exact: true })).toHaveCount(0);

  // "Pedir um novo link" é um botão de verdade (com a cor do botão principal) e volta ao
  // pedido, já no modo certo.
  const again = page.getByRole("link", { name: "Pedir um novo link" });
  await expect(again).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await again.click();
  await expect(page).toHaveURL(/\/entrar\?esqueci=1$/);
  await expect(page.getByRole("heading", { name: "Redefinir a senha" })).toBeVisible();
});

test("um link inventado é recusado, na página e no envio", async ({ page }) => {
  await page.goto("/api/auth/reset-password/token-inventado?callbackURL=%2Fentrar%2Fredefinir-senha");
  await expect(page).toHaveURL(/\/entrar\/redefinir-senha\?error=INVALID_TOKEN$/);
  await expect(page.getByRole("heading", { name: "Link inválido ou expirado" })).toBeVisible();

  await page.goto("/entrar/redefinir-senha");
  await expect(page.getByRole("heading", { name: "Link inválido ou expirado" })).toBeVisible();

  // Um token que a página aceita ver, mas o servidor não reconhece, não troca nada.
  await page.goto("/entrar/redefinir-senha?token=token-inventado");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Nova senha", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Repita a nova senha").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("inválido ou já expirou");
});

test("e-mail sem conta recebe a mesma resposta e nenhuma mensagem sai", async ({ page }) => {
  const stranger = uniqueEmail("ninguem");

  await requestLink(page, stranger);
  // O envio, quando existe, sai logo depois da resposta: espera um pouco antes de contar.
  await page.waitForTimeout(1_500);
  expect(await mailCount(stranger)).toBe(0);
});

test("se o Resend recusar o envio, a tela não revela nada e nenhuma mensagem sai", async ({ page }) => {
  const email = uniqueEmail("recusado");
  createAccount(email);

  await requestLink(page, email);
  await page.waitForTimeout(1_500);
  expect(await mailCount(email)).toBe(0);
});

// Como em auth.spec.ts ("envio antes de hidratar"): sem o `onSubmit`, o envio nativo não pode levar o
// e-mail nem as senhas para a URL, e a nova senha não pode tirar o `?token=` do endereço.
test.describe("envio antes de hidratar", () => {
  test.use({ javaScriptEnabled: false });

  test("o pedido do link vai por POST e o e-mail fica fora da URL", async ({ page }) => {
    const email = uniqueEmail("nativo");
    await page.goto("/entrar?esqueci=1");
    await expect(page.getByRole("button", { name: "Enviar link" })).toBeDisabled();
    await page.getByLabel("E-mail").fill(email);

    const navigation = await submitNatively(page);

    expect(navigation.method).toBe("POST");
    expect(navigation.url.search).toBe("?esqueci=1");
    expect(navigation.url.href).not.toContain(encodeURIComponent(email));
  });

  test("a nova senha vai por POST e a URL mantém o token e não ganha as senhas", async ({ page }) => {
    await page.goto("/entrar/redefinir-senha?token=token-inventado");
    await expect(page.getByRole("button", { name: "Salvar nova senha" })).toBeDisabled();
    await page.getByLabel("Nova senha", { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel("Repita a nova senha").fill(NEW_PASSWORD);

    const navigation = await submitNatively(page);

    expect(navigation.method).toBe("POST");
    expect(navigation.url.search).toBe("?token=token-inventado");
    expect(navigation.url.href).not.toContain(NEW_PASSWORD);
  });
});

test("trocar a senha encerra as sessões abertas", async ({ browser, page }) => {
  const email = uniqueEmail();
  createAccount(email);

  // Um aparelho já está logado com a senha antiga.
  const other = await browser.newContext({ storageState: SIGNED_OUT });
  const otherPage = await other.newPage();
  await stubQuoteChecks(otherPage);
  await signIn(otherPage, email, OLD_PASSWORD);
  await expect(otherPage).toHaveURL(/\/$/, { timeout: 30_000 });
  const before = await otherPage.request.get("/api/auth/get-session");
  expect((await before.json())?.user?.email).toBe(email);
  // Uma rota protegida pelo servidor (o acesso normal do app, sem opções especiais) atende o aparelho.
  expect((await otherPage.request.get("/api/backup")).status()).toBe(200);

  await requestLink(page, email);
  await page.goto(linkIn(await waitForMail(email)));
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Nova senha", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Repita a nova senha").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page).toHaveURL(/\/entrar\?senha=redefinida$/);

  // Na hora, pelo caminho normal do app: um cookie de sessão com cache assinado não pode manter
  // o acesso depois da troca (o cache da sessão está desligado por causa disto).
  expect((await otherPage.request.get("/api/backup")).status()).toBe(401);
  await otherPage.goto("/posicoes");
  await expect(otherPage).toHaveURL(/\/entrar\?para=%2Fposicoes$/);

  await other.close();
});

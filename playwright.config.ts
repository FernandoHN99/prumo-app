import "./tests/support/env";

import { existsSync } from "node:fs";
import path from "node:path";

import { defineConfig, devices, type Project } from "@playwright/test";

import { AUTH_STATE } from "./tests/e2e/support/auth";

// E2E_BASE_URL aponta os testes para outro servidor já rodando, como um app
// ligado a um schema de teste do banco (pnpm db:test-schema), sem subir o dev.
const externalBaseUrl = process.env.E2E_BASE_URL;

// Testes que conferem valores da carteira real ficam fora do repositório público, em
// `.private/e2e/` (docs/privacidade.md). Rodam do checkout principal, onde a pasta está:
// de um worktree, os imports dela carregariam outra cópia do Playwright.
function privateE2eDir() {
  const dir = path.resolve(".private/e2e");
  return existsSync(dir) ? dir : undefined;
}

const privateDir = privateE2eDir();

/** Cada projeto de navegador ganha um gêmeo que roda os testes privados, quando a pasta existe. */
function withPrivate(projects: Project[]): Project[] {
  if (!privateDir) return projects;
  return projects.flatMap((project) => [project, { ...project, name: `${project.name}-privado`, testDir: privateDir }]);
}

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "html",
  use: {
    baseURL: externalBaseUrl ?? "http://127.0.0.1:3000",
    trace: "on-first-retry",
  },
  // Com login (spec 050): o projeto "setup" entra com o usuário local de
  // testes (E2E_USER_EMAIL e E2E_USER_PASSWORD, no .env.test), e os demais reaproveitam a sessão.
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    ...withPrivate([
      {
        name: "desktop-chrome",
        use: { ...devices["Desktop Chrome"], channel: "chrome", storageState: AUTH_STATE },
        dependencies: ["setup"],
      },
      {
        name: "mobile-chrome",
        use: { ...devices["Pixel 7"], channel: "chrome", storageState: AUTH_STATE },
        dependencies: ["setup"],
      },
      {
        name: "mobile-safari",
        use: { ...devices["iPhone 16 Plus"], storageState: AUTH_STATE },
        dependencies: ["setup"],
      },
    ]),
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: "pnpm dev --hostname 127.0.0.1",
        url: "http://127.0.0.1:3000",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});

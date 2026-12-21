import { expect, test, type Page } from "@playwright/test";

import { currentPageLink, openNav } from "./support/area-nav";

// Spec 114: calculadora CLT × PJ. Só conta no navegador, sem gravar nada; vale em qualquer servidor
// com login. No topo, "Partir de" (CLT ou PJ) e o botão "Ajustes"; o painel tem só "Salário e
// benefícios", e o campo de salário é só o do lado escolhido em "Partir de" (o equivalente do outro
// lado aparece no resultado). No computador o resultado fica ao lado do formulário; no celular, numa
// faixa fixa que abre a folha de baixo.

async function openCalculator(page: Page) {
  await page.goto("/clt-pj");
  await expect(page.getByTestId("clt-pj-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });
}

/** No celular a faixa de baixo abre a folha com o resultado; no computador o resultado já está ao lado. */
async function openResult(page: Page) {
  const trigger = page.getByTestId("result-bar-trigger");

  if (await trigger.isVisible()) {
    if (!(await page.getByTestId("result-sheet").isVisible())) {
      await trigger.click();
    }
    await expect(page.getByTestId("result-sheet")).toBeVisible();
  }
}

/** O painel de resultado à vista: o ao lado do formulário, ou o da folha. */
async function resultPanel(page: Page) {
  await openResult(page);
  const panel = page.locator("[data-testid='result-panel']:visible");
  await expect(panel).toBeVisible();
  return panel;
}

/** O estado vazio do resultado (sem valor ou com campo inválido). */
async function resultEmpty(page: Page) {
  await openResult(page);
  const empty = page.locator("[data-testid='result-empty']:visible");
  await expect(empty).toBeVisible();
  return empty;
}

async function closeSheet(page: Page) {
  if (await page.getByTestId("result-sheet").isVisible()) {
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("result-sheet")).toBeHidden();
  }
}

/** O botão Ajustes do topo abre o modal de ajustes; o painel principal fica onde está. */
async function openSettings(page: Page) {
  await page.getByTestId("view-settings").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
}

/** Fecha o modal pelo "Concluir"; no celular o resultado só se lê depois de fechá-lo. */
async function closeSettings(page: Page) {
  await page.getByTestId("settings-done").click();
  await expect(page.getByTestId("settings-dialog")).toBeHidden();
}

const cltSalary = (page: Page) => page.getByTestId("salary-clt");
const pjSalary = (page: Page) => page.getByTestId("salary-pj");

const numberOf = (text: string | null) => Number((text ?? "").replace(/[^\d]/g, ""));

test("a barra lateral tem o grupo Ferramentas com CLT × PJ, e o link leva à calculadora", async ({ page }) => {
  await openCalculator(page);
  await expect(page.getByRole("heading", { level: 1, name: "CLT × PJ" })).toBeVisible();

  const nav = await openNav(page);

  await expect(nav.getByText("Ferramentas")).toBeVisible();
  await expect(nav.getByTestId("area-link-clt-pj")).toHaveAttribute("href", "/clt-pj");
  await expect(currentPageLink(nav)).toHaveCount(1);
  await expect(currentPageLink(nav)).toHaveText("CLT × PJ");
  // Investimentos continua no grupo Finanças, com as telas dele fechadas.
  await expect(nav.getByTestId("area-link-investments")).toBeVisible();
  await expect(nav.getByTestId("area-pages-investments")).toHaveCount(0);
});

test("o topo tem Partir de e o botão Ajustes; o painel é só Salário e benefícios, com o campo do lado escolhido", async ({
  page,
}) => {
  await openCalculator(page);

  await expect(page.getByTestId("origin-switch")).toBeVisible();
  await expect(page.getByTestId("main-view")).toBeVisible();
  // Não há abas dentro do painel: nem Proposta, nem Benefícios, nem Ajustes.
  await expect(page.getByRole("tab", { name: "Proposta", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Benefícios", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Ajustes", exact: true })).toHaveCount(0);

  // O Ajustes é um botão do topo da tela, na mesma linha do Partir de e à direita dele.
  const settings = page.getByTestId("view-settings");
  await expect(settings).toHaveAttribute("aria-haspopup", "dialog");
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  const origin = await page.getByTestId("origin-switch").boundingBox();
  const button = await settings.boundingBox();
  const field = await cltSalary(page).boundingBox();

  expect(origin && button && field).toBeTruthy();

  if (origin && button && field) {
    expect(button.y).toBeLessThan(field.y);
    expect(button.x > origin.x || button.y > origin.y).toBe(true);
  }

  // Só o campo do lado escolhido: a CLT no começo; o PJ some, e vice-versa.
  await expect(cltSalary(page)).toBeVisible();
  await expect(pjSalary(page)).toHaveCount(0);
  await page.getByTestId("origin-pj").click();
  await expect(pjSalary(page)).toBeVisible();
  await expect(cltSalary(page)).toHaveCount(0);
  await page.getByTestId("origin-clt").click();
  await expect(cltSalary(page)).toBeVisible();
  await expect(pjSalary(page)).toHaveCount(0);
});

test("sem valor, a tela convida a preencher; com o salário da CLT, mostra a nota PJ em três prazos", async ({ page }) => {
  await openCalculator(page);

  await expect(await resultEmpty(page)).toContainText("Preencha o salário da CLT");
  await closeSheet(page);

  await cltSalary(page).fill("15.000,00");
  const panel = await resultPanel(page);

  await expect(panel.getByTestId("result-headline")).toContainText("R$");
  await expect(panel.getByTestId("horizon-value-0")).toContainText("R$");
  await expect(panel.getByTestId("horizon-value-1")).toContainText("R$");
  await expect(panel.getByTestId("horizon-value-2")).toContainText("R$");
  await expect(panel.getByTestId("breakdown")).toBeVisible();
  await expect(panel.getByTestId("horizon-1")).toHaveAttribute("aria-pressed", "true");
  // O líquido por mês vem em destaque, logo abaixo do valor principal; o prazo curto é "6 meses" direto.
  await expect(panel.getByTestId("result-net")).toContainText("R$");
  await expect(panel.getByTestId("result-net")).toContainText("≈");
  await expect(panel.getByTestId("horizon-group")).toContainText("Escolha o prazo");
  await expect(panel.getByTestId("horizon-0")).toContainText("6 meses");
  await expect(panel.getByTestId("horizon-0")).not.toContainText("Até 1 ano");
  // A tabela diz que soma o período; e não há mais o rodapé de estimativa.
  await expect(panel.getByTestId("breakdown-title")).toContainText("somado em 12 meses");
  await expect(panel.getByText("Estimativa com as tabelas")).toHaveCount(0);
});

test("Partir de PJ: a nota digitada vira a origem e o resultado mostra o salário bruto da CLT equivalente", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");

  await page.getByTestId("origin-pj").click();
  await expect(page.getByTestId("origin-pj")).toHaveAttribute("aria-pressed", "true");
  await pjSalary(page).fill("21.000,00");

  const panel = await resultPanel(page);

  await expect(panel.getByRole("heading", { name: /CLT equivalente/ })).toBeVisible();
  await expect(panel.getByText("de salário bruto por mês")).toBeVisible();
  const gross = numberOf(await panel.getByTestId("result-headline").textContent());

  expect(gross).toBeGreaterThan(5_000);
  expect(gross).toBeLessThan(21_000);
});

test("Bruto | Líquido é um botão de escolha em cada lado, com a mesma conta por baixo", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");

  let panel = await resultPanel(page);
  const gross = numberOf(await panel.getByTestId("horizon-value-1").textContent());
  await closeSheet(page);

  // Informar o líquido equivalente ao bruto de R$ 15.000 dá a mesma nota.
  const clt = page.getByRole("group", { name: "Valor informado da CLT" });
  await expect(clt.getByRole("button", { name: "Bruto" })).toHaveAttribute("aria-pressed", "true");
  await clt.getByRole("button", { name: "Líquido" }).click();
  await expect(page.getByRole("textbox", { name: "Salário líquido mensal (CLT)" })).toBeVisible();
  await cltSalary(page).fill("11.067,36");
  panel = await resultPanel(page);
  expect(Math.abs(numberOf(await panel.getByTestId("horizon-value-1").textContent()) - gross)).toBeLessThanOrEqual(2);
  await closeSheet(page);

  // No PJ, o mesmo número vale mais como líquido do que como nota: pede um salário CLT maior.
  await page.getByTestId("origin-pj").click();
  await pjSalary(page).fill("10.000,00");
  panel = await resultPanel(page);
  const fromInvoice = numberOf(await panel.getByTestId("result-headline").textContent());
  await closeSheet(page);

  await page.getByRole("group", { name: "Valor informado do PJ" }).getByRole("button", { name: "Líquido" }).click();
  await expect(page.getByRole("textbox", { name: "Líquido por mês (PJ)" })).toBeVisible();
  panel = await resultPanel(page);
  const fromNet = numberOf(await panel.getByTestId("result-headline").textContent());

  expect(fromNet).toBeGreaterThan(fromInvoice);
});

test("antes de 1 ano, contando só o que recebo, a nota equivalente é menor que a de 1 ano; com todos os direitos, ficam próximas", async ({
  page,
}) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");

  const panel = await resultPanel(page);
  // O (i) só existe na opção selecionada e abre a explicação dela; fecha com Esc.
  await expect(panel.getByTestId("mode-info-pocket")).toHaveCount(0);
  await panel.getByTestId("mode-info-rights").click();
  await expect(page.getByTestId("mode-note")).toContainText("saldo inteiro do FGTS");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("mode-note")).toBeHidden();

  await panel.getByTestId("mode-switch").getByRole("button", { name: "Só o que recebo", exact: true }).click();
  await expect(panel.getByTestId("mode-info-rights")).toHaveCount(0);
  await panel.getByTestId("mode-info-pocket").click();
  await expect(page.getByTestId("mode-note")).toContainText("saque-aniversário");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("mode-note")).toBeHidden();

  const shortPocket = numberOf(await panel.getByTestId("horizon-value-0").textContent());
  const yearPocket = numberOf(await panel.getByTestId("horizon-value-1").textContent());

  expect(shortPocket).toBeGreaterThan(0);
  expect(shortPocket).toBeLessThan(yearPocket);

  // Em 6 meses, só o que recebo já traz o 13º proporcional (a lei o paga em dinheiro todo ano), mas ainda não
  // traz as férias nem o 1/3, que só chegam depois de 12 meses, nem o FGTS (sem saque-aniversário antes de 1 ano).
  await panel.getByTestId("horizon-0").click();
  const table = panel.getByTestId("breakdown");
  await expect(panel.getByTestId("breakdown-title")).toContainText("somado em 6 meses");
  await expect(table.getByRole("row", { name: /^13º/ })).toContainText("R$");
  await expect(table.getByRole("row", { name: /Férias pagas/ })).toHaveCount(0);
  await expect(table.getByRole("row", { name: /1\/3 de férias/ })).toHaveCount(0);
  await expect(table.getByRole("row", { name: /FGTS/ })).toHaveCount(0);
  await panel.getByTestId("horizon-1").click();

  await panel.getByTestId("mode-switch").getByRole("button", { name: "Todos os direitos", exact: true }).click();
  const yearRights = numberOf(await panel.getByTestId("horizon-value-1").textContent());

  expect(yearRights).toBeGreaterThan(yearPocket);
  await expect(panel.getByTestId("horizon-1")).toHaveAttribute("aria-pressed", "true");
  await closeSheet(page);
});

test("escolher um prazo muda o destaque e a tabela item a item mostra os dois lados", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");

  const panel = await resultPanel(page);
  const headline = panel.getByTestId("result-headline");
  const before = await headline.textContent();

  await panel.getByTestId("horizon-2").click();
  await expect(panel.getByTestId("horizon-2")).toHaveAttribute("aria-pressed", "true");
  await expect(headline).not.toHaveText(before ?? "");

  const table = panel.getByTestId("breakdown");
  await expect(table.getByRole("columnheader", { name: "CLT" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "PJ" })).toBeVisible();
  await expect(table.getByRole("row", { name: /FGTS/ })).toBeVisible();
  await expect(panel.getByTestId("breakdown-title")).toContainText("somado em 60 meses");
  // O salário do descanso e o 1/3 aparecem à parte; o PJ sem férias pagas fica em branco nelas.
  await expect(table.getByRole("row", { name: /Férias pagas/ })).toContainText("—");
  await expect(table.getByRole("row", { name: /1\/3 de férias/ })).toContainText("R$");
  await expect(table.getByTestId("total-clt")).toContainText("R$");
  await expect(table.getByTestId("total-pj")).toContainText("R$");
});

test("o VA/VR da CLT sobe a nota equivalente, e todos os assuntos são blocos em destaque", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");

  let panel = await resultPanel(page);
  const without = numberOf(await panel.getByTestId("horizon-value-1").textContent());
  await closeSheet(page);

  // O salário e os seis assuntos dos benefícios, todos em blocos com o título em menta.
  await expect(page.getByTestId("salary-block")).toContainText("Salário mensal");
  const rows = page.getByTestId("benefit-row");
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0)).toContainText("VA / VR por mês");
  await expect(rows.nth(1)).toContainText("Plano de saúde por mês");
  // O que a CLT dá por lei fica travado à esquerda; o que o PJ oferece, preenchível à direita.
  const sides = rows.last();
  await expect(sides).toContainText("Só na CLT e só no PJ");
  await expect(sides.getByTestId("law-cell")).toHaveCount(3);
  await expect(sides.getByRole("textbox", { name: "Notas extras por ano do PJ (13º)" })).toBeVisible();
  await expect(sides.getByRole("textbox", { name: "Dias de férias que o PJ paga por ano" })).toBeVisible();

  await page.getByRole("textbox", { name: "VA/VR da CLT por mês" }).fill("1.200,00");

  panel = await resultPanel(page);
  const withMeal = numberOf(await panel.getByTestId("horizon-value-1").textContent());

  expect(withMeal).toBeGreaterThan(without);
});

test("o botão Ajustes abre um modal sobre a tela, com uma aba para a CLT e outra para o PJ, sem mexer no painel", async ({
  page,
}) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");

  await openSettings(page);
  await expect(page.getByTestId("view-settings")).toHaveAttribute("aria-expanded", "true");
  // O painel principal continua por baixo, igual: o salário digitado e os blocos de benefícios.
  await expect(page.getByTestId("main-view")).toBeAttached();
  await expect(cltSalary(page)).toHaveValue("15.000,00");
  const dialog = page.getByTestId("settings-dialog");

  // CLT: dependentes, saque-aniversário e rendimento do FGTS.
  await expect(dialog.getByTestId("settings-clt")).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("textbox", { name: "Dependentes no imposto de renda" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Saque-aniversário do FGTS" })).toBeVisible();

  // PJ: regime, pró-labore, custos e dias de férias.
  await dialog.getByTestId("settings-pj").click();
  await expect(dialog.getByRole("group", { name: "Regime do PJ" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Dias de férias que você tira por ano" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Dependentes no imposto de renda" })).toHaveCount(0);
  // O que vale para os dois lados fica à parte.
  await expect(dialog.getByRole("textbox", { name: "Prazo curto" })).toBeVisible();

  // Fecha por Concluir, por Esc e pelo X; o valor digitado fica.
  await closeSettings(page);
  await expect(page.getByTestId("view-settings")).toHaveAttribute("aria-expanded", "false");
  await expect(cltSalary(page)).toHaveValue("15.000,00");
  await openSettings(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toBeHidden();
  await openSettings(page);
  await page.getByTestId("settings-dialog").getByRole("button", { name: "Fechar" }).click();
  await expect(page.getByTestId("settings-dialog")).toBeHidden();
});

test("um campo com texto inválido é destacado e o resultado pede a conferência", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");
  await openSettings(page);
  const dependents = page.getByTestId("settings-dialog").getByRole("textbox", { name: "Dependentes no imposto de renda" });
  await dependents.fill("abc");

  await expect(dependents).toHaveAttribute("aria-invalid", "true");
  await closeSettings(page);
  await expect(await resultEmpty(page)).toContainText("Confira os campos destacados");
});

test("o rascunho volta depois de recarregar a página", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("12.345,00");
  await cltSalary(page).blur();
  await page.reload();
  await expect(page.getByTestId("clt-pj-view")).toHaveAttribute("data-hydrated", "true", { timeout: 30_000 });

  await expect(cltSalary(page)).toHaveValue("12.345,00");
});

test("a página não rola na horizontal, e o modal de Ajustes cabe na tela", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");
  await expect(page.getByTestId("main-view")).toBeVisible();

  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  expect(await overflow()).toBeLessThanOrEqual(0);
  await openSettings(page);
  await page.getByTestId("settings-pj").click();
  expect(await overflow()).toBeLessThanOrEqual(0);

  // O modal cabe na janela, dentro da altura, e o miolo rola quando os ajustes são mais altos que ela.
  const box = await page.getByTestId("settings-dialog").boundingBox();
  const viewport = page.viewportSize();

  expect(box && viewport).toBeTruthy();

  if (box && viewport) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  }

  // O botão Concluir fica sempre à vista, no rodapé, mesmo com o miolo rolando.
  await expect(page.getByTestId("settings-done")).toBeInViewport();
});

test("o (i) de cada modo abre ao passar o mouse", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");
  const canHover = await page.evaluate(() => window.matchMedia("(hover: hover)").matches);
  test.skip(!canHover, "só com mouse");

  const panel = await resultPanel(page);
  await panel.getByTestId("mode-info-rights").hover();
  await expect(page.getByTestId("mode-note")).toContainText("saldo inteiro do FGTS");
});

test("sem saque-aniversário, o FGTS some de Só o que recebo e a nota equivalente cai", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");

  let panel = await resultPanel(page);
  await panel.getByTestId("mode-switch").getByRole("button", { name: "Só o que recebo", exact: true }).click();
  const withBirthday = numberOf(await panel.getByTestId("horizon-value-1").textContent());
  await expect(panel.getByTestId("breakdown").getByRole("row", { name: /FGTS/ })).toBeVisible();
  await closeSheet(page);

  await openSettings(page);
  const choice = page.getByRole("group", { name: "Saque-aniversário do FGTS" });
  await expect(choice.getByRole("button", { name: "Sim" })).toHaveAttribute("aria-pressed", "true");
  await choice.getByRole("button", { name: "Não" }).click();
  await closeSettings(page);

  panel = await resultPanel(page);
  const without = numberOf(await panel.getByTestId("horizon-value-1").textContent());

  expect(without).toBeLessThan(withBirthday);
  await expect(panel.getByTestId("breakdown").getByRole("row", { name: /FGTS/ })).toHaveCount(0);
});

test("a nota do PJ acima do limite do Simples traz um aviso; abaixo dele, nada", async ({ page }) => {
  await openCalculator(page);
  await page.getByTestId("origin-pj").click();

  await pjSalary(page).fill("21.000,00");
  let panel = await resultPanel(page);
  await expect(panel.getByTestId("result-headline")).toBeVisible();
  await expect(panel.getByTestId("result-warning")).toHaveCount(0);
  await closeSheet(page);

  // 450 mil por nota, com 11 notas por ano, passam de R$ 4,8 milhões de receita: o Simples não vale mais.
  await pjSalary(page).fill("450.000,00");
  panel = await resultPanel(page);
  await expect(panel.getByTestId("result-warning")).toContainText("R$ 3,6 milhões");
  await expect(panel.getByTestId("result-warning")).toContainText("alíquota livre");
});

test("renda anual acima de R$ 600 mil traz o aviso do imposto mínimo, nos dois lados; abaixo dela, nada", async ({ page }) => {
  await openCalculator(page);
  await cltSalary(page).fill("15.000,00");
  let panel = await resultPanel(page);
  await expect(panel.getByTestId("result-headline")).toBeVisible();
  await expect(panel.getByTestId("result-warning-tax")).toHaveCount(0);
  await closeSheet(page);

  await cltSalary(page).fill("50.000,00");
  panel = await resultPanel(page);
  await expect(panel.getByTestId("result-warning-tax")).toContainText("IRPFM");
});

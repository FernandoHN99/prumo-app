import { expect, test } from "@playwright/test";

import { goToPage } from "./support/area-nav";
import { waitForHydration } from "./support/position-form";
import { chooseFilter, filterOptions, usesFilterSheet } from "./support/position-filters";
import { stubQuoteChecks } from "./support/quote-checks";
import { openTargetSettings } from "./support/target-editor";
import { expectCompetence } from "./support/competence";

// A checagem de abertura grava no banco; aqui ela é substituída por uma
// resposta fixa para que os cenários não alterem os dados nem mudem de mês.
test.beforeEach(async ({ page }) => {
  await stubQuoteChecks(page);
});

test("apresenta a carteira normalizada", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Patrimônio consolidado",
    }),
  ).toBeVisible();
  await expect(page.getByTestId("portfolio-total")).toContainText("R$");
  await expect(page.getByRole("heading", { name: "Evolução do patrimônio" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Classe de ativos" })).toBeVisible();

  await goToPage(page, "Configuração");
  await expect(page.getByRole("heading", { level: 1, name: "Configuração" })).toBeVisible();
});

test("o seletor global de mês governa as telas", async ({ page }) => {
  await page.goto("/?mes=2026-02");

  await expectCompetence(page, "Fevereiro de 2026");

  await goToPage(page, "Posições");
  await expect(page).toHaveURL(/\/posicoes\?mes=2026-02/);
  await expect(page.getByRole("heading", { level: 1, name: "Carteira do mês" })).toBeVisible();
});

test("um mês inexistente cai para a competência mais recente", async ({ page }) => {
  await page.goto("/?mes=1999-01");

  await expect(page.getByRole("heading", { level: 1, name: "Patrimônio consolidado" })).toBeVisible();
  await expect(page.getByTestId("portfolio-total")).toContainText("R$");
});

test("a visão geral alterna o empilhamento do gráfico", async ({ page }) => {
  await page.goto("/?mes=2026-05");
  await waitForHydration(page);

  await expect(page.getByTestId("portfolio-total")).toContainText("R$");

  const chart = page.locator("#evolucao");
  await chart.getByRole("button", { name: "Classe", exact: true }).click();
  await expect(chart.getByRole("button", { name: "Classe", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("o período do gráfico de evolução fica marcado ao clicar", async ({ page }) => {
  await page.goto("/?mes=2026-05");
  await waitForHydration(page);

  const chart = page.locator("#evolucao");
  const six = chart.getByRole("button", { name: "6M", exact: true });
  const all = chart.getByRole("button", { name: "Tudo", exact: true });

  await six.click();
  await expect(six).toHaveAttribute("aria-pressed", "true");
  await expect(all).toHaveAttribute("aria-pressed", "false");

  await all.click();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(six).toHaveAttribute("aria-pressed", "false");
});

test("os filtros de posições combinam e somam o recorte", async ({ page }) => {
  await page.goto("/posicoes?mes=2026-09");
  await waitForHydration(page);

  // Os números vêm da carteira do usuário dos testes: a contagem e a classe saem da própria tela.
  const counter = page.getByText(/^\d+ de \d+ posições$/);
  await expect(counter).toBeVisible();
  const total = Number((await counter.innerText()).match(/de (\d+)/)![1]);
  await expect(counter).toHaveText(`${total} de ${total} posições`);
  const assetClass = (await page.getByTestId("position-row").first().getByTestId("position-classes").innerText()).split(" · ")[0].trim();

  const institutions = (await filterOptions(page, "Instituição")).filter((option) => option && !/^tod/i.test(option));
  test.skip(institutions.length === 0, "A carteira dos testes não tem instituições.");
  await chooseFilter(page, "Instituição", institutions[0], /inst=/);
  await expect(page.getByText(new RegExp(`^\\d+ de ${total} posições$`))).toBeVisible();

  await page.goto(`/posicoes?mes=2026-09&classe=${encodeURIComponent(assetClass)}&agrupar=classe`);
  await expect(page.getByText("Parcela nas classes selecionadas")).toBeVisible();

  await page.reload();
  // No celular, a contagem fica no botão Filtros (spec 077).
  await expect(
    (await usesFilterSheet(page))
      ? page.getByRole("button", { name: "Filtros, 1 ativo" })
      : page.getByRole("combobox", { name: /Classe\s*1/ }),
  ).toBeVisible();
});

test("a tabela mostra classe, subclasse e resgate e a seta expande a linha", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/posicoes?mes=2026-09");

  // Cotação, moeda e liquidez saíram das colunas e ficaram nos filtros (spec 044).
  const headers = page.getByRole("columnheader");
  await expect(headers.filter({ hasText: /^Classes$/ })).toHaveCount(1);
  for (const removed of [/Cotação/, /^Moeda$/, /^Liquidez$/]) {
    await expect(headers.filter({ hasText: removed })).toHaveCount(0);
  }
  await expect(page.getByRole("combobox", { name: "Moeda", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Liquidez", exact: true })).toBeVisible();

  // Toda linha traz a classificação da lista fixa (spec 068), a classe primeiro.
  const rows = page.getByTestId("position-row");
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < Math.min(count, 8); index++) {
    await expect(rows.nth(index).getByTestId("position-classes")).toHaveText(/^(Caixa|Cripto|Renda Fixa|Renda Variável|Reserva)/);
  }

  // Uma posição com várias classificações mostra a maior e "…+N"; a seta abre as N + 1.
  const multi = rows.filter({ has: page.getByText(/…\+\d+/) }).first();
  const target = (await multi.count()) > 0 ? multi : rows.first();
  const extra = (await target.getByTestId("position-classes").innerText()).match(/…\+(\d+)/);
  const expand = target.getByRole("button", { name: /^Expandir / });
  const name = (await expand.getAttribute("aria-label"))!.replace(/^Expandir /, "");
  await expand.click();
  const details = page.getByTestId("position-details");
  await expect(details).toBeVisible();
  const allocations = details.getByTestId("position-details-allocations").getByRole("listitem");
  if (extra) {
    await expect(allocations).toHaveCount(Number(extra[1]) + 1);
  } else {
    await expect(allocations.first()).toBeVisible();
  }
  await target.getByRole("button", { name: `Recolher ${name}` }).click();
  await expect(details).toHaveCount(0);
});

test("um mês fechado não oferece edição", async ({ page }) => {
  await page.goto("/posicoes?mes=2026-08");

  await expect(page.getByTestId("month-locked")).toContainText("Ago/26 está fechado");
  await expect(page.getByRole("button", { name: "Adicionar posição" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Editar / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Remover / })).toHaveCount(0);
});

test("a configuração simula metas antes de salvar", async ({ page }) => {
  await openTargetSettings(page, "2026-09");

  const preview = page.getByRole("complementary", { name: "Prévia do rebalanceamento" });
  // No celular, a prévia sai (spec 080).
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await expect(preview).toContainText("Set/26");
  } else {
    await expect(preview).toBeHidden();
  }

  const caixa = page.getByRole("textbox", { name: "Percentual de Caixa" });
  const original = await caixa.inputValue();
  await caixa.fill(String(Number(original.replace(",", ".")) + 5).replace(".", ","));

  await expect(page.getByText("1 grupo não soma 100%")).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar metas" })).toBeDisabled();

  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(caixa).toHaveValue(original);
});

test("a tolerância muda a prévia antes de salvar", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, "No celular, a prévia sai (spec 080).");
  await openTargetSettings(page, "2026-09");

  const tolerance = page.getByRole("textbox", { name: "Tolerância em pontos percentuais" });
  await expect(tolerance).toHaveValue("2");
  // Com a faixa mais larga, menos linhas da prévia pedem comprar ou vender.
  const actions = page
    .getByRole("complementary", { name: "Prévia do rebalanceamento" })
    .getByText(/^(Comprar|Vender)$/);
  const before = await actions.count();

  await tolerance.fill("20");
  await expect(page.getByText("1 alteração")).toBeVisible();
  await expect.poll(() => actions.count()).toBeLessThan(before);
  await expect(page.getByRole("button", { name: "Salvar metas" })).toBeEnabled();

  await tolerance.fill("25");
  await expect(page.getByText("Use uma tolerância entre 0 e 20")).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar metas" })).toBeDisabled();

  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(tolerance).toHaveValue("2");
  await expect.poll(() => actions.count()).toBe(before);
});

test("as abas da alocação trocam o gráfico e o comprar e vender juntos", async ({ page }) => {
  await page.goto("/?mes=2026-09");

  // Spec 078: as abas ficam fora de comprar e vender e escolhem o gráfico de
  // cima. Evolução e tipo de ativo ficam sempre à vista.
  const tabs = page.getByRole("group", { name: "Recorte da alocação" });
  const division = page.getByRole("group", { name: "Divisão do recorte" });
  const chart = page.getByTestId("composition-chart");
  await expect(page.getByRole("heading", { name: "Comprar e vender" })).toBeVisible();
  await expect(chart.getByRole("heading", { name: "Classe de ativos" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tipo de ativo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Moeda", exact: true })).toHaveCount(0);

  await division.getByRole("button", { name: "Moeda", exact: true }).click();
  await expect(page).toHaveURL(/sub=moeda/);
  await expect(chart.getByRole("heading", { name: "Moeda", exact: true })).toBeVisible();

  await tabs.getByRole("button", { name: "Renda Fixa", exact: true }).click();
  await expect(page).toHaveURL(/corte=renda-fixa/);
  // A divisão fica sempre embaixo do recorte, mesmo com uma opção só.
  await expect(division.getByRole("button", { name: "Subclasse", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Renda fixa por resgate" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Comprar e vender" }).getByRole("row").filter({ hasText: "IPCA ·" }).first()).toBeVisible();

  await tabs.getByRole("button", { name: "Caixa", exact: true }).click();
  await expect(chart.getByRole("heading", { name: "Caixa por moeda" })).toBeVisible();
  await tabs.getByRole("button", { name: "Renda Variável", exact: true }).click();
  await expect(chart.getByRole("heading", { name: "Renda variável por subclasse" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Evolução do patrimônio" })).toBeVisible();
});

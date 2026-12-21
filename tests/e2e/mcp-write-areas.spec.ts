import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { SIGNED_OUT } from "./support/auth";
import {
  authorizeUrl,
  CALLBACK,
  captureCallback,
  createAccount,
  grantArea,
  mcp,
  pkce,
  registerClient,
  SCHEMA,
  signIn,
  uniqueEmail,
} from "./support/mcp";

// Spec 111, fases 2 e 3: Gastos familiares e Recebimentos (com horas extras) pelo MCP, de ponta a ponta no
// servidor `mcp-teste` (porta 3140, schema `teste`): consentimento com escrita, token, gravação pela rota
// do Next (a atualização das telas roda no contexto do pedido) e as telas do app mostrando o que o Claude
// gravou. Nenhum dado real é lido ou mudado.
//
//   E2E_MCP_SCHEMA=teste E2E_BASE_URL=http://localhost:3140 \
//     pnpm exec playwright test tests/e2e/mcp-write-areas.spec.ts --no-deps --project=desktop-chrome

test.skip(!SCHEMA, "Defina E2E_MCP_SCHEMA (schema de teste) para rodar o fluxo do MCP.");
test.use({ storageState: SIGNED_OUT });

/** A competência 'AAAA-MM' deslocada do mês corrente (o app abre no mês de hoje). */
function competence(offset: number) {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

test("Gastos familiares e Recebimentos pelo MCP: grava pela rota do Next e as telas mostram o que foi gravado", async ({ page, request, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const email = uniqueEmail();
  createAccount(email);
  grantArea(email, "gastos-familiares");
  grantArea(email, "recebimentos");
  grantArea(email, "previdencia");
  const clientId = await registerClient(request, "Claude Code (áreas)");
  const { verifier, challenge } = pkce();
  const callbacks = await captureCallback(page);

  // Consentimento: a tela lista as áreas da conta e a escrita pedida vem marcada.
  await page.goto(authorizeUrl(baseURL!, clientId, challenge, { scope: "leitura escrita" }));
  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "Autorizar acesso" })).toBeVisible();
  await expect(page.getByText("Gastos familiares")).toBeVisible();
  await expect(page.getByText("Renda e horas extras")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: /^Previdência$/ })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Permitir que o assistente também altere meus dados/ })).toBeChecked();
  await page.getByRole("button", { name: "Autorizar", exact: true }).click();
  await expect.poll(() => callbacks.length).toBe(1);
  const tokenResponse = await request.post("/api/oauth/token", {
    form: {
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: CALLBACK,
      code: new URL(callbacks[0]).searchParams.get("code")!,
      code_verifier: verifier,
      resource: new URL("/api/mcp", baseURL!).toString(),
    },
  });
  expect(tokenResponse.status()).toBe(200);
  const tokens = (await tokenResponse.json()) as { access_token: string; scope: string };
  expect(tokens.scope).toBe("leitura escrita");

  const call = async (name: string, args: unknown) => {
    const result = (await mcp(request, tokens.access_token, "tools/call", { name, arguments: args })).body.result as {
      content: { text: string }[];
      isError?: boolean;
    };
    return { isError: result.isError === true, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
  };

  // As 41 ferramentas de escrita aparecem para a conexão com escrita (27 da spec 111, 5 de Saúde da 120, 2 do holerite da 131 e 7 da Dieta da 137).
  const list = (await mcp(request, tokens.access_token, "tools/list")).body.result.tools as { name: string; annotations: { readOnlyHint: boolean } }[];
  expect(list.filter((tool) => !tool.annotations.readOnlyHint)).toHaveLength(42);
  expect(list.map((tool) => tool.name)).toEqual(
    expect.arrayContaining(["criar_lancamento_familia", "apagar_lancamentos_familia", "salvar_mes_recebimento", "salvar_hora_extra", "salvar_regras_horas_extras"]),
  );

  // --- Gastos familiares -------------------------------------------------------------
  const requestId = randomUUID();
  const created = await call("criar_lancamento_familia", {
    competence: competence(0),
    description: "Mercado do MCP",
    contact: { newContactName: "Clara do MCP" },
    direction: "RECEIVABLE",
    amount: "1234,56",
    status: "PENDING",
    repeat: null,
    requestId,
  });
  expect(created.isError, created.text).toBe(false);
  expect(created.data.mudancas.lancamentos.incluidas[0].id).toBe(requestId);

  await page.goto("/gastos-familiares");
  await expect(page.getByText("Mercado do MCP").first()).toBeVisible();
  await expect(page.getByText("Clara do MCP").first()).toBeVisible();
  await expect(page.getByText("1.234,56").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("gastos-depois-de-criar.png"), fullPage: true });

  // Apagar pede as duas etapas: a primeira não grava (a tela segue igual); a segunda remove.
  const preview = await call("apagar_lancamentos_familia", { ids: [requestId] });
  expect(preview.data.confirmacao_necessaria).toBe(true);
  await page.reload();
  await expect(page.getByText("Mercado do MCP").first()).toBeVisible();
  const removed = await call("apagar_lancamentos_familia", { ids: [requestId], confirmacao: preview.data.codigo_de_confirmacao });
  expect(removed.isError, removed.text).toBe(false);
  await page.reload();
  await expect(page.getByText("Mercado do MCP")).toHaveCount(0);

  // --- Recebimentos e horas extras ---------------------------------------------------
  const work = competence(-2);
  const paid = competence(-1);
  const declared = await call("salvar_hora_extra", {
    month: work,
    startsOn: `${work}-01`,
    endsOn: `${work}-28`,
    weekday: "10",
    weekdayBeyond: "5:30",
    saturday: "4",
    sunday: "0",
    holiday: "",
    compensated: "2",
    note: null,
    requestId: randomUUID(),
  });
  expect(declared.isError, declared.text).toBe(false);

  const launched = await call("salvar_mes_recebimento", {
    month: paid,
    cardSpend: "1500,00",
    pixSpend: "",
    mealVoucherSpend: "-50",
    payslips: [
      { kind: "SALARY", label: null, employer: "Empresa do MCP", startsOn: `${paid}-01`, endsOn: `${paid}-28`, gross: "8500.00", net: "6200,50", prorated: false, taxable: true },
    ],
    entries: [{ kind: "MEAL_VOUCHER", label: null, amount: "600.00" }],
    overtime: { allocations: [{ workMonth: work, lines: [{ kind: "OVERTIME_50", hours: "8" }] }], hourRecords: [] },
    requestId: randomUUID(),
  });
  expect(launched.isError, launched.text).toBe(false);
  expect(launched.data.mudancas.horasExtrasPagas.incluidas).toHaveLength(1);

  await page.goto("/recebimentos");
  await expect(page.getByText(/6\.800,50/).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("recebimentos-depois-de-lancar.png"), fullPage: true });

  await page.goto("/recebimentos/horas-extras");
  await expect(page.getByText(/19,5\s?h|19h30|19,50/).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("horas-extras-depois-de-declarar.png"), fullPage: true });

  const pension = await page.goto("/previdencia");
  expect(pension?.status()).toBe(200);
  await page.screenshot({ path: testInfo.outputPath("previdencia-depois-de-lancar.png"), fullPage: true });

  // A leitura do próprio Claude enxerga o que ele gravou.
  const rows = await call("consultar_tabela", { tabela: "income_payslips", colunas: ["employer", "grossSalary", "netSalary"] });
  expect(rows.data.linhas).toEqual([{ employer: "Empresa do MCP", grossSalary: "8500", netSalary: "6200.5" }]);
});

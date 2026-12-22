import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import {
  authenticateBearer,
  checkAuthorizeRequest,
  exchangeAuthorizationCode,
  issueAuthorizationCode,
  listConnections,
  refreshTokens,
  registerClient,
  type McpPrincipal,
} from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { challengeFromVerifier } from "@/modules/mcp/domain/pkce";

// Spec 111, no banco: escopo de escrita no OAuth, lista de ferramentas por escopo, as duas etapas das
// ferramentas que apagam e a escrita de Investimentos pelas mesmas regras das telas. Só roda no schema
// descartável `teste` (pnpm db:test-schema create teste); em public é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const ORIGIN = "http://localhost:3140";
const REDIRECT = "http://localhost:51234/callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const alice = randomUUID();
const bob = randomUUID();
const cleanupClients: string[] = [];
let monthId = "";
let closedMonthId = "";
let accountId = "";
let bobMonthId = "";

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({
    data: [
      { id: alice, name: "Alice", email: `${alice}@example.test` },
      { id: bob, name: "Bob", email: `${bob}@example.test` },
    ],
  });
  // Investimentos é uma área ligada pelo usuário (spec 121): as duas contas a ligaram.
  await prisma.moduleGrant.createMany({
    data: [
      { userId: alice, module: "INVESTMENTS" },
      { userId: bob, module: "INVESTMENTS" },
    ],
  });
  const institution = await prisma.institution.create({ data: { userId: alice, name: "Banco Escrita", normalizedName: "banco escrita" } });
  accountId = (await prisma.account.create({ data: { userId: alice, institutionId: institution.id, name: "Conta principal" } })).id;
  monthId = (await prisma.portfolioMonth.create({ data: { userId: alice, referenceDate: new Date("2026-11-01"), status: "DRAFT" } })).id;
  closedMonthId = (await prisma.portfolioMonth.create({ data: { userId: alice, referenceDate: new Date("2026-10-01"), status: "REVIEWED" } })).id;
  bobMonthId = (await prisma.portfolioMonth.create({ data: { userId: bob, referenceDate: new Date("2026-11-01"), status: "DRAFT" } })).id;
});

after(async () => {
  if (!isolated) return;
  // Contas e instituições não caem em cascata com o usuário (chave estrangeira sem ação): saem antes.
  const owners = { userId: { in: [alice, bob] } };
  await prisma.position.deleteMany({ where: owners });
  await prisma.account.deleteMany({ where: owners });
  await prisma.institution.deleteMany({ where: owners });
  await prisma.user.deleteMany({ where: { id: { in: [alice, bob] } } });
  await prisma.mcpClient.deleteMany({ where: { id: { in: cleanupClients } } });
  await prisma.$disconnect();
});

// --- OAuth: o escopo na conexão ----------------------------------------------------

function authorizeParams(clientId: string, extra: Record<string, string | undefined> = {}) {
  return {
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challengeFromVerifier(VERIFIER),
    code_challenge_method: "S256",
    state: "abc",
    resource: `${ORIGIN}/api/mcp`,
    ...extra,
  };
}

async function connect(userId: string, requestedScope: string | undefined, allowWrite: boolean) {
  const client = await registerClient({ client_name: "Claude Code (escrita)", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" });
  // Mesmo nome e mesmos retornos devolvem o mesmo cliente: não gasta o limite de registros por hora.
  cleanupClients.push(client.client_id);
  const check = await checkAuthorizeRequest(authorizeParams(client.client_id, { scope: requestedScope }), ORIGIN);
  assert.ok(check.ok);
  const back = new URL(await issueAuthorizationCode(userId, check.request, ORIGIN, allowWrite));
  const tokens = await exchangeAuthorizationCode(
    { grant_type: "authorization_code", code: back.searchParams.get("code")!, code_verifier: VERIFIER, client_id: client.client_id, redirect_uri: REDIRECT },
    ORIGIN,
  );
  return { client, check: check.request, tokens };
}

test("escopo na autorização: a caixa decide; a tela nunca amplia o que o cliente pediu", { skip: !isolated }, async () => {
  const asked = await connect(alice, "leitura escrita", true);
  assert.equal(asked.check.writeByDefault, true, "pedida de forma explícita, a caixa já vem marcada");
  assert.equal(asked.tokens.scope, "leitura escrita");

  const unchecked = await connect(alice, "leitura escrita", false);
  assert.equal(unchecked.tokens.scope, "leitura", "caixa desmarcada: só leitura");

  const unspecified = await connect(alice, undefined, true);
  assert.equal(unspecified.check.scope, "leitura escrita", "sem escopo no pedido, a tela oferece a escrita");
  assert.equal(unspecified.check.writeByDefault, false, "mas desmarcada por padrão");
  assert.equal(unspecified.tokens.scope, "leitura escrita");

  const readOnly = await connect(alice, "leitura", true);
  assert.equal(readOnly.check.scope, "leitura");
  assert.equal(readOnly.tokens.scope, "leitura", "o cliente pediu só leitura: marcar a caixa não amplia");
});

test("a renovação e a lista de conexões mantêm o escopo concedido", { skip: !isolated }, async () => {
  const { client, tokens } = await connect(alice, "leitura escrita", true);
  const renewed = await refreshTokens({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id }, ORIGIN);
  assert.equal(renewed.scope, "leitura escrita");
  const principal = await authenticateBearer(`Bearer ${renewed.access_token}`, ORIGIN);
  assert.equal(principal?.scope, "leitura escrita");
  const listed = await listConnections(alice);
  assert.ok(listed.some((connection) => connection.scope === "leitura escrita"));
  assert.ok(listed.some((connection) => connection.scope === "leitura"));
});

// --- Ferramentas -------------------------------------------------------------------

const principalOf = (userId: string, scope: string): McpPrincipal => ({
  connectionId: randomUUID(),
  userId,
  clientId: randomUUID(),
  clientName: "teste",
  scope,
});
const writer = (userId: string) => principalOf(userId, "leitura escrita");

async function rpc(principal: McpPrincipal, method: string, params?: unknown) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method, params }, principal);
  assert.equal(outcome.status, 200);
  return (outcome as { body: { result?: Record<string, unknown>; error?: { code: number } } }).body;
}

/** A resposta de uma ferramenta, já em JSON: o formato varia por ferramenta, então o teste a lê por caminho. */
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(principal: McpPrincipal, name: string, args: unknown) {
  const body = await rpc(principal, "tools/call", { name, arguments: args });
  const result = body.result as { content: { text: string }[]; isError?: boolean };
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: result.isError ? null : (JSON.parse(text) as Reply) };
}

const WRITE_TOOLS = [
  "incluir_posicao",
  "editar_posicao",
  "remover_posicao",
  "salvar_cotacoes_manuais",
  "definir_mes_aberto",
  "criar_competencia_a_partir_da_anterior",
  "virar_mes",
  "registrar_movimentacao",
  "corrigir_movimentacao",
  "apagar_movimentacao",
  "liquidar_posicao",
  "salvar_metas_alocacao",
  "criar_metas_padrao",
  "verificar_ticker",
];

// Fase 2: Gastos familiares (o comportamento delas é de mcp-write-family.test.ts).
const FAMILY_WRITE_TOOLS = [
  "criar_lancamento_familia",
  "editar_lancamento_familia",
  "editar_serie_familia",
  "apagar_lancamentos_familia",
  "quitar_lancamentos_familia",
  "reabrir_lancamento_familia",
  "criar_contato_familia",
  "renomear_contato_familia",
  "excluir_contato_familia",
];
// Fase 3: Recebimentos e horas extras (o comportamento delas é de mcp-write-income.test.ts).
const INCOME_WRITE_TOOLS = [
  "salvar_mes_recebimento",
  "apagar_mes_recebimento",
  "salvar_holerite_detalhado",
  "apagar_holerite_detalhado",
  "salvar_hora_extra",
  "apagar_horas_extras_mes",
  "salvar_regras_horas_extras",
  "corrigir_dias_folha",
  "apagar_pdf_holerite",
];
// Saúde (o comportamento delas é de mcp-write-health.test.ts).
const HEALTH_WRITE_TOOLS = ["salvar_remedio", "excluir_remedio", "registrar_doses", "corrigir_dose", "apagar_doses"];
// Dieta (o comportamento delas é de mcp-write-diet.test.ts).
const DIET_WRITE_TOOLS = ["salvar_dieta", "salvar_macros_dieta", "salvar_alimento_dieta", "salvar_checkin", "salvar_fase_dieta", "salvar_evento_dieta", "salvar_ajuste_dieta", "salvar_foto_dieta", "apagar_da_dieta", "enviar_foto_dieta", "enviar_pdf_dieta"];
// Arquivos de Renda (o comportamento delas é de mcp-income-files.test.ts).
const INCOME_FILE_TOOLS = ["enviar_pdf_holerite", "importar_folha_horas"];
const ALL_WRITE_TOOLS = [...WRITE_TOOLS, ...FAMILY_WRITE_TOOLS, ...INCOME_WRITE_TOOLS, ...HEALTH_WRITE_TOOLS, ...DIET_WRITE_TOOLS, ...INCOME_FILE_TOOLS];

test("tools/list: a leitura vê 17 ferramentas; a escrita vê as de gravação, anotadas, com esquema válido", { skip: !isolated }, async () => {
  const read = (await rpc(principalOf(alice, "leitura"), "tools/list")).result as { tools: { name: string }[] };
  assert.equal(read.tools.length, 17);
  assert.ok(!read.tools.some((tool) => ALL_WRITE_TOOLS.includes(tool.name)));

  const write = (await rpc(writer(alice), "tools/list")).result as {
    tools: { name: string; inputSchema: Record<string, unknown>; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
  };
  assert.deepEqual(write.tools.slice(17).map((tool) => tool.name), ALL_WRITE_TOOLS);

  for (const tool of write.tools.slice(17)) {
    assert.equal(tool.annotations.readOnlyHint, false, tool.name);
    assert.equal(tool.inputSchema.type, "object", tool.name);
    assert.ok(!("$schema" in tool.inputSchema));
  }

  const destructive = write.tools.filter((tool) => tool.annotations.destructiveHint).map((tool) => tool.name);
  assert.deepEqual(destructive.sort(), [
    "apagar_da_dieta",
    "apagar_doses",
    "apagar_holerite_detalhado",
    "apagar_horas_extras_mes",
    "apagar_lancamentos_familia",
    "apagar_mes_recebimento",
    "apagar_movimentacao",
    "apagar_pdf_holerite",
    "definir_mes_aberto",
    "excluir_contato_familia",
    "excluir_remedio",
    "importar_folha_horas",
    "liquidar_posicao",
    "remover_posicao",
  ]);

  const init = (await rpc(principalOf(alice, "leitura"), "initialize", { protocolVersion: "2025-03-26" })).result as { instructions: string };
  assert.match(init.instructions, /SOMENTE LEITURA/);
  assert.doesNotMatch(init.instructions, /DUAS ETAPAS/);
  const initWrite = (await rpc(writer(alice), "initialize", { protocolVersion: "2025-03-26" })).result as { instructions: string };
  assert.match(initWrite.instructions, /LEITURA E ESCRITA/);
  assert.match(initWrite.instructions, /DUAS ETAPAS/);
});

const NEW_CASH = { name: "Caixa do teste", kind: "brl-cash", ticker: null, maturityDate: null, quoteCheckToken: null, manualPriceBrl: null };
const CASH_ALLOCATION = [{ assetClass: "Caixa", subclass: "Pós-fixado", duration: "Curto", weightPercent: "100" }];

test("conexão só de leitura não escreve, nem pelo nome da ferramenta: nada muda", { skip: !isolated }, async () => {
  const before = await prisma.position.count({ where: { userId: alice } });
  const refused = await call(principalOf(alice, "leitura"), "incluir_posicao", {
    monthId,
    addition: { accountId, newAsset: NEW_CASH, value: "1", strategy: null, allocations: CASH_ALLOCATION },
  });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /só tem permissão de leitura/);
  const unknown = await rpc(principalOf(alice, "leitura"), "tools/call", { name: "apagar_tudo", arguments: {} });
  assert.equal(unknown.error?.code, -32602);
  assert.equal(await prisma.position.count({ where: { userId: alice } }), before);
});

test("Investimentos: incluir, movimentar e corrigir pelas regras da tela, com o antes e o depois", { skip: !isolated }, async () => {
  const lines: string[] = [];
  const originalInfo = console.info;
  console.info = (...parts: unknown[]) => void lines.push(parts.join(" "));

  try {
    const added = await call(writer(alice), "incluir_posicao", {
      monthId,
      addition: { accountId, newAsset: NEW_CASH, value: "1000", strategy: null, allocations: CASH_ALLOCATION },
    });
    assert.equal(added.isError, false, added.text);
    assert.equal(added.data!.ok, true);
    assert.equal(added.data!.mudancas.posicoes.incluidas.length, 1);
    assert.equal(added.data!.mudancas.posicoes.incluidas[0].totalBrl, "1000");
    assert.equal("undoToken" in added.data!, false, "sem desfazer pelo MCP");
    const positionId = added.data!.mudancas.posicoes.incluidas[0].id as string;
    const stored = await prisma.position.findUniqueOrThrow({ where: { id: positionId } });
    assert.equal(stored.userId, alice);
    assert.equal(stored.portfolioMonthId, monthId);

    const contributed = await call(writer(alice), "registrar_movimentacao", {
      monthId,
      transaction: { positionId, kind: "CONTRIBUTION", occurredOn: "2026-11-05", quantity: null, unitPriceBrl: null, amountBrl: "250.00", note: "via MCP" },
    });
    assert.equal(contributed.isError, false, contributed.text);
    assert.equal(contributed.data!.mudancas.movimentacoes.incluidas.length, 1);
    const change = contributed.data!.mudancas.posicoes.alteradas[0];
    assert.equal(change.antes.totalBrl, "1000");
    assert.equal(change.depois.totalBrl, "1250");
    const transactionId = contributed.data!.mudancas.movimentacoes.incluidas[0].id as string;

    const corrected = await call(writer(alice), "corrigir_movimentacao", {
      monthId,
      transactionId,
      transaction: { positionId, kind: "CONTRIBUTION", occurredOn: "2026-11-05", quantity: null, unitPriceBrl: null, amountBrl: "300.00", note: "via MCP (corrigido)" },
    });
    assert.equal(corrected.isError, false, corrected.text);
    assert.equal(corrected.data!.mudancas.posicoes.alteradas[0].depois.totalBrl, "1300");

    // Uma entrada inválida volta com a mesma explicação da tela, sem gravar.
    const invalid = await call(writer(alice), "registrar_movimentacao", {
      monthId,
      transaction: { positionId, kind: "CONTRIBUTION", occurredOn: "dia-errado", quantity: null, unitPriceBrl: null, amountBrl: "1", note: null },
    });
    assert.equal(invalid.isError, true);
    assert.match(invalid.text, /Argumentos inválidos/);
    assert.equal((await prisma.position.findUniqueOrThrow({ where: { id: positionId } })).totalBrl.toString(), "1300");
  } finally {
    console.info = originalInfo;
  }

  // Auditoria: uma linha por chamada, com ferramenta e acesso, e nunca com os valores.
  const audit = lines.filter((line) => line.includes('"evento":"mcp"'));
  assert.ok(audit.length >= 4);
  assert.ok(audit.every((line) => line.includes('"acesso":"escrita"')));
  assert.ok(audit.every((line) => !/1000|250\.00|300\.00|via MCP|Caixa do teste/.test(line)), "o log não traz valores");
  assert.ok(audit.some((line) => line.includes('"etapa":"execucao"')));
});

test("duas etapas: sem código nada é apagado; o código só vale para os mesmos argumentos", { skip: !isolated }, async () => {
  const positionId = (await prisma.position.findFirstOrThrow({ where: { userId: alice, portfolioMonthId: monthId } })).id;
  const transaction = await prisma.positionTransaction.findFirstOrThrow({ where: { userId: alice, positionId, kind: "CONTRIBUTION" } });
  const args = { monthId, transactionId: transaction.id };

  const first = await call(writer(alice), "apagar_movimentacao", args);
  assert.equal(first.isError, false, first.text);
  assert.equal(first.data!.confirmacao_necessaria, true);
  assert.equal(first.data!.nada_foi_alterado, true);
  assert.equal(first.data!.resumo.movimentacao.id, transaction.id);
  assert.equal(await prisma.positionTransaction.count({ where: { id: transaction.id } }), 1, "a primeira etapa não grava");
  const code = first.data!.codigo_de_confirmacao as string;

  // Código de outros argumentos, de outra ferramenta, de outro usuário, adulterado ou inventado: recusados.
  const other = await prisma.positionTransaction.create({
    data: { userId: alice, positionId, kind: "INCOME", occurredOn: new Date("2026-11-06"), quantity: 0, amountBrl: "1.00" },
  });
  const wrongArgs = await call(writer(alice), "apagar_movimentacao", { monthId, transactionId: other.id, confirmacao: code });
  assert.equal(wrongArgs.isError, true);
  assert.match(wrongArgs.text, /Código de confirmação inválido/);
  const wrongTool = await call(writer(alice), "liquidar_posicao", {
    monthId,
    liquidation: { positionId, occurredOn: "2026-11-30", amountBrl: "1" },
    confirmacao: code,
  });
  assert.equal(wrongTool.isError, true);
  assert.equal((await call(writer(bob), "apagar_movimentacao", { ...args, confirmacao: code })).isError, true);
  assert.equal((await call(writer(alice), "apagar_movimentacao", { ...args, confirmacao: `${code}x` })).isError, true);
  assert.equal((await call(writer(alice), "apagar_movimentacao", { ...args, confirmacao: "inventado" })).isError, true);
  assert.equal(await prisma.positionTransaction.count({ where: { id: { in: [transaction.id, other.id] } } }), 2, "nada foi apagado");

  const done = await call(writer(alice), "apagar_movimentacao", { ...args, confirmacao: code });
  assert.equal(done.isError, false, done.text);
  assert.equal(done.data!.mudancas.movimentacoes.removidas.length, 1);
  assert.equal(await prisma.positionTransaction.count({ where: { id: transaction.id } }), 0);
  assert.equal(await prisma.positionTransaction.count({ where: { id: other.id } }), 1);
});

test("fechar a competência pede as duas etapas; abrir é direto; mês fechado recusa edição", { skip: !isolated }, async () => {
  const positionId = (await prisma.position.findFirstOrThrow({ where: { userId: alice, portfolioMonthId: monthId } })).id;

  const preview = await call(writer(alice), "definir_mes_aberto", { monthId, open: false });
  assert.equal(preview.data!.confirmacao_necessaria, true);
  assert.equal((await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: monthId } })).status, "DRAFT");

  const closed = await call(writer(alice), "definir_mes_aberto", { monthId, open: false, confirmacao: preview.data!.codigo_de_confirmacao });
  assert.equal(closed.isError, false, closed.text);
  assert.equal((await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: monthId } })).status, "REVIEWED");

  const blocked = await call(writer(alice), "registrar_movimentacao", {
    monthId,
    transaction: { positionId, kind: "CONTRIBUTION", occurredOn: "2026-11-07", quantity: null, unitPriceBrl: null, amountBrl: "10", note: null },
  });
  assert.equal(blocked.isError, true, "a regra do mês fechado vem da camada do app");
  assert.ok(blocked.text.length > 0);

  const reopened = await call(writer(alice), "definir_mes_aberto", { monthId, open: true });
  assert.equal(reopened.isError, false, reopened.text);
  assert.equal(reopened.data!.confirmacao_necessaria, undefined, "abrir não pede confirmação");
  assert.equal((await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: monthId } })).status, "DRAFT");
});

test("isolamento: outra conta não alcança as competências e posições da Alice", { skip: !isolated }, async () => {
  const position = await prisma.position.findFirstOrThrow({ where: { userId: alice, portfolioMonthId: monthId } });
  const before = await prisma.position.findUniqueOrThrow({ where: { id: position.id } });

  const attempts = [
    call(writer(bob), "registrar_movimentacao", {
      monthId,
      transaction: { positionId: position.id, kind: "CONTRIBUTION", occurredOn: "2026-11-08", quantity: null, unitPriceBrl: null, amountBrl: "999", note: null },
    }),
    call(writer(bob), "remover_posicao", { monthId, positionId: position.id }),
    call(writer(bob), "definir_mes_aberto", { monthId, open: true }),
    call(writer(bob), "registrar_movimentacao", {
      monthId: bobMonthId,
      transaction: { positionId: position.id, kind: "CONTRIBUTION", occurredOn: "2026-11-08", quantity: null, unitPriceBrl: null, amountBrl: "999", note: null },
    }),
  ];

  for (const outcome of await Promise.all(attempts)) {
    assert.equal(outcome.isError, true, outcome.text);
    assert.equal(outcome.data, null);
  }

  const after = await prisma.position.findUniqueOrThrow({ where: { id: position.id } });
  assert.equal(after.totalBrl.toString(), before.totalBrl.toString());
  assert.equal(await prisma.positionTransaction.count({ where: { userId: bob } }), 0);
  assert.equal(await prisma.position.count({ where: { userId: bob } }), 0);
  assert.equal((await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: monthId } })).status, "DRAFT");
});

test("remover posição: duas etapas, e a posição some só na segunda", { skip: !isolated }, async () => {
  const position = await prisma.position.findFirstOrThrow({ where: { userId: alice, portfolioMonthId: monthId } });
  const preview = await call(writer(alice), "remover_posicao", { monthId, positionId: position.id });
  assert.equal(preview.data!.confirmacao_necessaria, true);
  assert.equal(preview.data!.resumo.posicao.id, position.id);
  assert.equal(await prisma.position.count({ where: { id: position.id } }), 1);

  const removed = await call(writer(alice), "remover_posicao", { monthId, positionId: position.id, confirmacao: preview.data!.codigo_de_confirmacao });
  assert.equal(removed.isError, false, removed.text);
  assert.equal(removed.data!.mudancas.posicoes.removidas.length, 1);
  assert.equal(await prisma.position.count({ where: { id: position.id } }), 0);
});

test("a escrita do mês fechado de outra competência e as ferramentas de competência respondem sem quebrar", { skip: !isolated }, async () => {
  const rollover = await call(writer(alice), "virar_mes", {});
  assert.equal(rollover.isError, false, rollover.text);
  assert.equal(rollover.data!.ok, true);
  const missing = await call(writer(alice), "definir_mes_aberto", { monthId: randomUUID(), open: true });
  assert.equal(missing.isError, true);
  assert.equal(await prisma.portfolioMonth.count({ where: { id: closedMonthId, userId: alice } }), 1);
});

test("com Investimentos desligado, nem a primeira etapa das ferramentas que apagam mostra a carteira (spec 121)", { skip: !isolated }, async () => {
  const position = await prisma.position.findFirst({ where: { userId: alice } });
  const transaction = await prisma.positionTransaction.findFirst({ where: { userId: alice } });
  const month = await prisma.portfolioMonth.findFirstOrThrow({ where: { userId: alice } });

  await prisma.moduleGrant.deleteMany({ where: { userId: alice, module: "INVESTMENTS" } });

  try {
    const calls = [
      call(writer(alice), "definir_mes_aberto", { monthId: month.id, open: false }),
      call(writer(alice), "remover_posicao", { monthId: month.id, positionId: position?.id ?? randomUUID() }),
      call(writer(alice), "apagar_movimentacao", { monthId: month.id, transactionId: transaction?.id ?? randomUUID() }),
      call(writer(alice), "liquidar_posicao", {
        monthId: month.id,
        liquidation: { positionId: position?.id ?? randomUUID(), occurredOn: "2026-11-30", amountBrl: "1.00" },
      }),
    ];

    for (const result of await Promise.all(calls)) {
      assert.equal(result.isError, true);
      assert.match(result.text, /não está ligada/);
      assert.equal(result.data, null, "nada da carteira vai na resposta");
    }
  } finally {
    await prisma.moduleGrant.create({ data: { userId: alice, module: "INVESTMENTS" } });
  }
});

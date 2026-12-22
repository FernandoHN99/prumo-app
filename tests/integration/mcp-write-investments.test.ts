import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { TOOLS } from "@/modules/mcp/application/registry";
import { handleRpcBody } from "@/modules/mcp/application/server";

// Spec 138: as ferramentas de Investimentos que mcp-write.test.ts só listava (editar posição, cotações à mão, nova
// competência, metas e ticker). Só roda no schema descartável `teste`.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const dora = randomUUID();
const symbol = `TMCP${dora.slice(0, 4).toUpperCase()}`;
let monthId = "";
let positionId = "";
let accountId = "";

before(async () => {
  if (!isolated) return;
  await prisma.user.create({ data: { id: dora, name: "Dora", email: `${dora}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId: dora, module: "INVESTMENTS" } });
  const institution = await prisma.institution.create({ data: { userId: dora, name: "Banco Dora", normalizedName: "banco dora" } });
  accountId = (await prisma.account.create({ data: { userId: dora, institutionId: institution.id, name: "Principal" } })).id;
  monthId = (await prisma.portfolioMonth.create({ data: { userId: dora, referenceDate: new Date("2026-11-01"), status: "DRAFT" } })).id;
  const assetId = (await prisma.asset.create({ data: { userId: dora, normalizedKey: `acao-${dora}`, name: "Ação de teste", ticker: symbol, quoteSymbol: symbol, baseCurrency: "BRL" } })).id;
  // A cotação do mês anterior diz ao app que tipo de cotação o símbolo tem.
  await prisma.marketQuote.create({ data: { symbol, referenceDate: new Date("2026-10-01"), instrumentType: "EQUITY", baseCurrency: "BRL", valueBrl: "20" } });
  positionId = (await prisma.position.create({ data: { userId: dora, portfolioMonthId: monthId, accountId, assetId, quantity: "10", openingQuantity: "10", unitPriceBrl: "20", totalBrl: "200" } })).id;
  await prisma.positionAllocation.create({ data: { userId: dora, positionId, assetClass: "Ações", subclass: "Brasil", duration: "Longo", weight: "1" } });
});

after(async () => {
  if (!isolated) return;
  const owner = { userId: dora };
  await prisma.position.deleteMany({ where: owner });
  await prisma.asset.deleteMany({ where: owner });
  await prisma.account.deleteMany({ where: owner });
  await prisma.institution.deleteMany({ where: owner });
  await prisma.marketQuote.deleteMany({ where: { symbol } });
  await prisma.user.deleteMany({ where: { id: dora } });
  await prisma.userChangeMark.deleteMany({ where: owner });
  await prisma.$disconnect();
});

const principal: McpPrincipal = { connectionId: randomUUID(), userId: dora, clientId: randomUUID(), clientName: "teste", scope: "leitura escrita" };
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(name: string, args: unknown) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, principal);
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: (result.isError ? {} : JSON.parse(text)) as Reply };
}

async function ok(name: string, args: unknown) {
  const reply = await call(name, args);
  assert.equal(reply.isError, false, `${name}: ${reply.text}`);
  return reply.data;
}

test("editar_posicao muda os atributos, e não o saldo", { skip: !isolated }, async () => {
  const allocations = [{ assetClass: "Caixa", subclass: "Pós-fixado", duration: "Curto", weightPercent: "100" }];
  const added = await ok("incluir_posicao", {
    monthId,
    addition: { accountId, newAsset: { name: "Caixa de teste", kind: "brl-cash", ticker: null, maturityDate: null, quoteCheckToken: null, manualPriceBrl: null }, value: "1000", strategy: null, allocations },
  });
  const edit = { positionId: added.mudancas.posicoes.incluidas[0].id, strategy: "Reserva", allocations, asset: { name: "Caixa renomeado", liquidity: "D+0", maturityDate: null } };
  const [row] = (await ok("editar_posicao", { monthId, edit })).mudancas.posicoes.alteradas;
  assert.deepEqual([row.antes.ativo, row.depois.ativo, row.depois.estrategia, row.depois.totalBrl], ["Caixa de teste", "Caixa renomeado", "Reserva", row.antes.totalBrl]);
  assert.equal((await call("editar_posicao", { monthId, edit: { ...edit, positionId: randomUUID() } })).isError, true);
});

test("salvar_cotacoes_manuais recalcula a posição", { skip: !isolated }, async () => {
  await ok("salvar_cotacoes_manuais", { monthId, quotes: [{ symbol, valueBrl: "25.50" }] });
  const position = await prisma.position.findUniqueOrThrow({ where: { id: positionId } });
  assert.deepEqual([position.unitPriceBrl?.toNumber(), position.totalBrl.toNumber()], [25.5, 255]);
  assert.equal((await call("salvar_cotacoes_manuais", { monthId, quotes: [{ symbol, valueBrl: "-1" }] })).isError, true);
});

test("salvar_metas_alocacao troca as metas do plano, e recusa lista incompleta", { skip: !isolated }, async () => {
  await ok("alocacao_vs_metas", {});
  const targets = (await ok("consultar_tabela", { tabela: "allocation_targets", limite: 200 })).linhas as Reply[];
  if (targets.length === 0) {
    // Sem plano salvo, a ferramenta explica o que falta em vez de quebrar.
    const refused = await call("salvar_metas_alocacao", { targets: [{ key: "x", percent: "100" }], tolerance: "3" });
    assert.equal(refused.isError, true);
    assert.doesNotMatch(refused.text, /Não foi possível executar/);
    return;
  }
  const all = targets.map((target) => ({ key: target.key, percent: String(Math.round(Number(target.targetWeight ?? target.weight ?? target.target) * 10_000) / 100) }));
  await ok("salvar_metas_alocacao", { targets: all, tolerance: "3" });
  assert.equal((await call("salvar_metas_alocacao", { targets: all.slice(1), tolerance: "3" })).isError, true);
});

test("criar_competencia_a_partir_da_anterior copia as posições para o mês seguinte", { skip: !isolated }, async () => {
  const created = await ok("criar_competencia_a_partir_da_anterior", {});
  assert.equal(created.competencia, "2026-12");
  assert.equal(await prisma.position.count({ where: { userId: dora, portfolioMonth: { referenceDate: new Date("2026-12-01") } } }), 2);
});

test("verificar_ticker recusa o que não tem cotação sem gastar a cota dos provedores", { skip: !isolated }, async () => {
  const reply = await ok("verificar_ticker", { monthId, kind: "brl-cash", ticker: "CDB" });
  assert.equal(reply.status, "invalid");
});

test("toda ferramenta do MCP é chamada por algum teste de integração", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const source = readdirSync("tests/integration").filter((name) => name.endsWith(".test.ts")).map((name) => readFileSync(`tests/integration/${name}`, "utf8")).join("\n");
  // Uma chamada passa os argumentos depois do nome; as listas de nomes, não.
  const uncalled = TOOLS.map((tool) => tool.name).filter((name) => !new RegExp(`"${name}",\\s*[^"\\s\\]]|\\["[^\\n]*"${name}"[^\\n]*\\]\\) \\{`).test(source));
  assert.deepEqual(uncalled, []);
});

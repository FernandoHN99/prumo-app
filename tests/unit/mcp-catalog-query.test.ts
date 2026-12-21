import "../support/env";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { getPrismaClient } from "@/lib/prisma";
import { areasForModules, buildTableRegistry, readRuntimeModels, undecidedModels } from "@/modules/mcp/application/tables";
import { EXCLUDED_MODELS, EXPOSED_TABLES } from "@/modules/mcp/domain/catalog";
import {
  buildAggregate,
  buildGroupBy,
  buildOrderBy,
  buildSelect,
  buildWhere,
  coerceValue,
  QueryError,
  type ColumnInfo,
} from "@/modules/mcp/domain/query";

// Spec 109: o catálogo cobre todo modelo do Prisma e o construtor de consultas só
// aceita o que o modelo permite. O primeiro bloco precisa dos metadados do Prisma,
// que vêm do cliente gerado (sem abrir conexão).
const prisma = getPrismaClient();
const hasPrisma = prisma !== null;

test("todo modelo do Prisma está exposto ou excluído de propósito", { skip: !hasPrisma }, () => {
  const models = readRuntimeModels(prisma!);
  assert.deepEqual(undecidedModels(models), [], "modelo novo sem decisão: ponha em EXPOSED_TABLES ou EXCLUDED_MODELS");
  const exposed = new Set(EXPOSED_TABLES.map((table) => table.model));
  for (const excluded of Object.keys(EXCLUDED_MODELS)) {
    assert.ok(!exposed.has(excluded), `${excluded} não pode estar nas duas listas`);
    assert.ok(excluded in models, `${excluded} está excluído mas não existe mais no Prisma`);
  }
});

test("nada sensível sai: senha, tokens, caminho do arquivo e o usuário", { skip: !hasPrisma }, () => {
  const registry = buildTableRegistry(readRuntimeModels(prisma!));
  const names = registry.map((table) => table.name);

  for (const forbidden of ["users", "sessions", "auth_accounts", "verifications", "rate_limits", "module_grants", "role_grants", "quote_symbols"]) {
    assert.ok(!names.includes(forbidden), forbidden);
  }
  assert.ok(![...names].some((name) => name.startsWith("mcp_")));

  for (const table of registry) {
    const columns = table.columns.map((column) => column.name);
    assert.ok(!columns.includes("userId"), `${table.name} expõe userId`);
    for (const column of columns) {
      assert.doesNotMatch(column, /password|token|secret|hash/i, `${table.name}.${column}`);
    }
  }

  const documents = registry.find((table) => table.name === "income_documents")!;
  const documentColumns = documents.columns.map((column) => column.name);
  for (const hidden of ["storage", "storageKey", "sha256"]) {
    assert.ok(!documentColumns.includes(hidden), hidden);
  }
  assert.ok(documentColumns.includes("name"));
});

test("tabelas e colunas conhecidas têm o tipo certo", { skip: !hasPrisma }, () => {
  const registry = buildTableRegistry(readRuntimeModels(prisma!));
  const positions = registry.find((table) => table.name === "positions")!;
  assert.equal(positions.columnMap.get("totalBrl")?.type, "decimal");
  assert.equal(registry.find((table) => table.name === "portfolio_months")!.columnMap.get("status")?.type, "enum");
  assert.deepEqual(registry.find((table) => table.name === "portfolio_months")!.columnMap.get("status")?.enumValues, ["DRAFT", "REVIEWED"]);
  assert.equal(registry.find((table) => table.name === "family_entries")!.columnMap.get("competence")?.type, "data_hora");
});

// Spec 111: as ferramentas de escrita não gravam direto no banco. Quem grava é a camada `application/` do
// app (a mesma das telas), com as regras e o dono conferidos; aqui só se lê (consultas e "antes e depois").
test("sem escrita direta no banco: as ferramentas só leem; gravar passa pela camada do app", () => {
  for (const file of ["tools.ts", "planning-tools.ts", "server.ts", "tables.ts", "change-report.ts", "write-kit.ts", "write-tools-investments.ts", "write-tools-family.ts", "write-tools-income.ts"]) {
    const source = readFileSync(`src/modules/mcp/application/${file}`, "utf8");
    assert.doesNotMatch(
      source,
      /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(|\$executeRaw|\$queryRaw|\$transaction/,
      `${file} não pode escrever`,
    );
  }
});

test("a Previdência entra no consentimento só para quem a ligou, sem depender de Recebimentos", () => {
  assert.ok(areasForModules(["INVESTMENTS", "PENSION"]).includes("previdencia"));
  assert.ok(!areasForModules(["INVESTMENTS", "INCOME"]).includes("previdencia"));
});

const columns = new Map<string, ColumnInfo>(
  (
    [
      { name: "id", type: "texto" },
      { name: "name", type: "texto" },
      { name: "totalBrl", type: "decimal" },
      { name: "quantity", type: "inteiro" },
      { name: "big", type: "bigint" },
      { name: "when", type: "data_hora" },
      { name: "flag", type: "booleano" },
      { name: "status", type: "enum", enumValues: ["DRAFT", "REVIEWED"] },
      { name: "payload", type: "json" },
    ] as ColumnInfo[]
  ).map((column) => [column.name, column]),
);

test("valores são convertidos pelo tipo da coluna", () => {
  assert.equal(coerceValue(columns.get("totalBrl")!, "1234.50"), "1234.50");
  assert.equal(coerceValue(columns.get("totalBrl")!, 10), "10");
  assert.equal(coerceValue(columns.get("quantity")!, "7"), 7);
  assert.equal(coerceValue(columns.get("big")!, "9007199254740993"), BigInt("9007199254740993"));
  assert.equal((coerceValue(columns.get("when")!, "2026-10-01") as Date).toISOString(), "2026-10-01T00:00:00.000Z");
  assert.equal(coerceValue(columns.get("flag")!, "true"), true);
  assert.equal(coerceValue(columns.get("status")!, "DRAFT"), "DRAFT");
  for (const [name, value] of [
    ["totalBrl", "abc"],
    ["quantity", 1.5],
    ["when", "ontem"],
    ["flag", "talvez"],
    ["status", "OUTRO"],
    ["name", 5],
    ["payload", "x"],
  ] as const) {
    assert.throws(() => coerceValue(columns.get(name)!, value), QueryError, `${name}=${String(value)}`);
  }
});

test("filtros viram condições do Prisma e recusam o que não faz sentido", () => {
  assert.deepEqual(buildWhere(columns, []), {});
  assert.deepEqual(
    buildWhere(columns, [
      { coluna: "totalBrl", operador: "maior", valor: "100" },
      { coluna: "status", operador: "em", valor: ["DRAFT", "REVIEWED"] },
      { coluna: "name", operador: "contem", valor: "tes" },
      { coluna: "when", operador: "nulo" },
    ]),
    {
      AND: [
        { totalBrl: { gt: "100" } },
        { status: { in: ["DRAFT", "REVIEWED"] } },
        { name: { contains: "tes", mode: "insensitive" } },
        { when: { equals: null } },
      ],
    },
  );
  assert.throws(() => buildWhere(columns, [{ coluna: "userId", operador: "igual", valor: "x" }]), QueryError);
  assert.throws(() => buildWhere(columns, [{ coluna: "payload", operador: "igual", valor: "x" }]), QueryError);
  assert.throws(() => buildWhere(columns, [{ coluna: "name", operador: "maior", valor: "a" }]), QueryError);
  assert.throws(() => buildWhere(columns, [{ coluna: "totalBrl", operador: "contem", valor: "1" }]), QueryError);
  assert.throws(() => buildWhere(columns, [{ coluna: "totalBrl", operador: "igual" }]), QueryError);
  assert.throws(() => buildWhere(columns, [{ coluna: "name", operador: "em", valor: [] }]), QueryError);
});

test("colunas, ordem e agrupamento só usam colunas da tabela", () => {
  assert.deepEqual(buildSelect(columns, ["name", "totalBrl"]), { name: true, totalBrl: true });
  assert.equal(Object.keys(buildSelect(columns, undefined)).length, columns.size);
  assert.throws(() => buildSelect(columns, ["password"]), QueryError);
  assert.deepEqual(buildOrderBy(columns, [{ coluna: "totalBrl", direcao: "desc" }]), [{ totalBrl: "desc" }, { id: "asc" }]);
  assert.deepEqual(buildOrderBy(columns, undefined), [{ id: "asc" }]);
  assert.throws(() => buildOrderBy(columns, [{ coluna: "payload" }]), QueryError);
  assert.deepEqual(buildGroupBy(columns, ["status"]), ["status"]);
  assert.throws(() => buildGroupBy(columns, ["payload"]), QueryError);
});

test("agregações: soma e média só de números; contagem não pede coluna", () => {
  const plan = buildAggregate(columns, [{ funcao: "contagem" }, { funcao: "soma", coluna: "totalBrl" }, { funcao: "maximo", coluna: "when" }]);
  assert.deepEqual(plan.args, { _count: { _all: true }, _sum: { totalBrl: true }, _max: { when: true } });
  assert.deepEqual(plan.outputs.map((output) => output.name), ["contagem", "soma_totalBrl", "maximo_when"]);
  assert.throws(() => buildAggregate(columns, [{ funcao: "soma", coluna: "name" }]), QueryError);
  assert.throws(() => buildAggregate(columns, [{ funcao: "media" }]), QueryError);
  assert.throws(() => buildAggregate(columns, [{ funcao: "minimo", coluna: "payload" }]), QueryError);
});

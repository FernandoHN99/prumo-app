import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BackupValidationError, parseBackup } from "@/modules/backup/application/backup";
import { BACKUP_PARTIAL_VERSION, BACKUP_TABLES, BACKUP_VERSION } from "@/modules/backup/domain/backup-format";
import { requestedGroups, shrunkTable, tablesOfGroups } from "@/modules/backup/domain/backup-groups";
import { areaState, chosenGroups, describeArea, groupsInFile, includesTable, isGroupSelected, selectAll, toggleArea, toggleGroup, type Offer } from "@/modules/backup/domain/backup-selection";
import { BACKUP_AREAS, backupAreaOf } from "@/modules/backup/domain/full-backup-format";
import { DietBackupValidationError, parseDietBackup } from "@/modules/diet/application/diet-backup";
import { DIET_BACKUP_PARTIAL_VERSION, DIET_BACKUP_TABLES, DIET_BACKUP_VERSION } from "@/modules/diet/domain/diet-backup-format";
import { IncomeBackupValidationError, parseIncomeBackup } from "@/modules/income/application/income-backup";
import { INCOME_BACKUP_PARTIAL_VERSION, INCOME_BACKUP_TABLES, INCOME_BACKUP_VERSION } from "@/modules/income/domain/income-backup-format";

// Spec 145, fases 2 e 3: as partes de uma área que se exportam e se restauram sozinhas, e a escolha delas nos diálogos.

const AREAS = {
  investments: { tables: BACKUP_TABLES, full: BACKUP_VERSION, partial: BACKUP_PARTIAL_VERSION, parse: parseBackup, error: BackupValidationError },
  income: { tables: INCOME_BACKUP_TABLES, full: INCOME_BACKUP_VERSION, partial: INCOME_BACKUP_PARTIAL_VERSION, parse: parseIncomeBackup, error: IncomeBackupValidationError },
  diet: { tables: DIET_BACKUP_TABLES, full: DIET_BACKUP_VERSION, partial: DIET_BACKUP_PARTIAL_VERSION, parse: parseDietBackup, error: DietBackupValidationError },
} as const;
const DIVIDED = Object.keys(AREAS) as (keyof typeof AREAS)[];

/** As ligações entre tabelas no schema: nome da tabela no banco -> tabelas para as quais ela aponta. */
function foreignKeys() {
  const models = [...readFileSync("prisma/schema.prisma", "utf8").matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, name, body]) => ({
    name,
    table: /@@map\("(\w+)"\)/.exec(body)![1],
    targets: [...body.matchAll(/^\s+\w+\s+(\w+)\??\s+@relation\([^)]*fields:/gm)].map((match) => match[1]),
  }));
  const tableOf = new Map(models.map(({ name, table }) => [name, table]));
  return new Map(models.map(({ table, targets }) => [table, targets.map((target) => tableOf.get(target)!)]));
}

const tableName = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

test("cada tabela da área está em um grupo só, e nenhuma aponta para fora do dela", () => {
  const keys = foreignKeys();
  assert.deepEqual(BACKUP_AREAS.filter(({ groups }) => groups.length > 0).map(({ key }) => key), DIVIDED);
  let links = 0;

  for (const area of DIVIDED) {
    const groups = backupAreaOf(area).groups;
    const all = AREAS[area].tables.map(({ key }) => key as string);
    assert.deepEqual(groups.flatMap(({ tables }) => tables).sort(), [...all].sort(), area);
    const areaTables = all.map(tableName);

    for (const group of groups) {
      const own = group.tables.map(tableName);
      for (const table of own) {
        assert.ok(keys.has(table), `${table} existe no schema`);
        const inArea = keys.get(table)!.filter((target) => areaTables.includes(target));
        links += inArea.length;
        assert.deepEqual(inArea.filter((target) => !own.includes(target)), [], `${table} aponta para fora de ${group.label}`);
      }
    }
  }

  assert.ok(links > 15, "as ligações foram lidas do schema");
});

for (const area of DIVIDED) {
  const { tables, full, partial, parse, error } = AREAS[area];
  const groups = backupAreaOf(area).groups;
  const { format } = backupAreaOf(area);
  const emptyTables = (keys: Iterable<string>) => Object.fromEntries([...keys].map((key) => [key, [] as unknown[]]));
  const file = (version: number, keys: Iterable<string>, extra: object = {}) => ({ format, version, exportedAt: "2026-12-21T12:00:00.000Z", tables: emptyTables(keys), ...extra });
  const everyTable = tables.map(({ key }) => key as string);

  test(`${area}: o arquivo parcial vale só com as tabelas que declara, numa versão que o app anterior recusa`, () => {
    assert.ok(partial > full);

    for (const group of groups) {
      const good = file(partial, group.tables, { groups: [group.key] });
      assert.deepEqual(parse(good).chosen, [group.key]);

      const required = group.tables.filter((key) => !tables.some((table) => table.key === key && "shared" in table && table.shared));
      for (const key of required) {
        assert.throws(() => parse(file(partial, group.tables.filter((table) => table !== key), { groups: [group.key] })), { message: `O backup não traz a tabela ${key}.` });
      }

      const other = groups.find((candidate) => candidate !== group)!;
      assert.throws(() => parse(file(partial, [...group.tables, other.tables[0]], { groups: [group.key] })), /não é das partes que ele declara/);
      assert.throws(() => parse(good, [other.key]), { message: `O backup não traz ${other.label}.` });
      assert.throws(() => parse({ ...good, version: full }), error, "a versão completa não declara grupos");
    }

    for (const declared of [undefined, [], ["x"], "x", [groups[0].key, groups[0].key], [1]]) {
      assert.throws(() => parse(file(partial, groups[0].tables, { groups: declared })), error, JSON.stringify(declared));
    }
    assert.throws(() => parse(file(partial + 1, everyTable)), /mais nova/);
  });

  test(`${area}: do arquivo completo se restaura tudo ou só os grupos pedidos`, () => {
    const complete = file(full, everyTable);
    assert.deepEqual(parse(complete).chosen, groups.map(({ key }) => key));
    for (const { key } of groups) assert.deepEqual(parse(complete, [key]).chosen, [key]);
    for (const requested of [[], ["x"], "x", null, [groups[0].key, groups[0].key]]) assert.throws(() => parse(complete, requested), error, JSON.stringify(requested));
  });
}

test("a rota de exportar só aceita as partes da área", () => {
  const { groups } = backupAreaOf("diet");
  assert.equal(requestedGroups(groups, "http://x.test/api"), undefined);
  assert.deepEqual(requestedGroups(groups, "http://x.test/api?grupos=checkIns,plans"), ["plans", "checkIns"]);
  for (const bad of ["", "x", "plans,x", "plans,plans"]) assert.equal(requestedGroups(groups, `http://x.test/api?grupos=${bad}`), null, bad);
});

test("a tabela de fora que encolheu é achada; a do grupo trocado, não", () => {
  const replaced = tablesOfGroups([{ key: "a", label: "A", tables: ["one"] }], ["a"]);
  assert.equal(shrunkTable({ one: 5, two: 3 }, { one: 0, two: 3 }, replaced as ReadonlySet<"one" | "two">), undefined);
  assert.equal(shrunkTable({ one: 5, two: 3 }, { one: 5, two: 2 }, replaced as ReadonlySet<"one" | "two">), "two");
});

test("as caixas: tudo marcado é a área inteira, algumas partes deixam o meio-termo, nenhuma tira a área", () => {
  const income: Offer = { area: "income", groups: backupAreaOf("income").groups };
  const health: Offer = { area: "health", groups: [] };
  const all = selectAll([income, health]);
  assert.deepEqual([areaState(all, income), areaState(all, health), chosenGroups(all, "income"), chosenGroups(all, "health")], ["all", "all", undefined, undefined]);

  const partial = toggleGroup(all, "income", "overtime");
  assert.deepEqual([areaState(partial, income), chosenGroups(partial, "income"), isGroupSelected(partial, "income", "overtime")], ["some", ["income"], false]);
  assert.equal(areaState(toggleArea(partial, income), income), "all", "do meio-termo, a área volta inteira");

  const none = toggleArea(all, income);
  assert.deepEqual([areaState(none, income), areaState(none, health)], ["none", "all"]);
  assert.equal(areaState(toggleArea(none, health), health), "none");
});

test("um arquivo parcial oferece só as partes dele, e marcá-las todas ainda é um pedido parcial", () => {
  const groups = groupsInFile("diet", { groups: ["checkIns", "plans"] });
  assert.deepEqual(groups.map(({ key }) => key), ["plans", "checkIns"]);
  assert.equal(groupsInFile("diet", { tables: {} }).length, 3);
  assert.deepEqual(chosenGroups(selectAll([{ area: "diet", groups }]), "diet"), ["plans", "checkIns"]);
});

test("os nomes e as tabelas do que foi marcado", () => {
  assert.equal(describeArea("income"), "Renda");
  assert.equal(describeArea("income", ["overtime"]), "Renda (Horas extras)");
  assert.deepEqual([includesTable("diet", undefined, "dietPhotos"), includesTable("diet", ["plans"], "dietPhotos"), includesTable("diet", ["checkIns"], "dietPhotos")], [true, false, true]);
});

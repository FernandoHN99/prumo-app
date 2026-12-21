import assert from "node:assert/strict";
import { test } from "node:test";

import { BackupValidationError, parseBackup } from "@/modules/backup/application/backup";
import { BACKUP_TABLES } from "@/modules/backup/domain/backup-format";
import { FamilyBackupValidationError, parseFamilyBackup } from "@/modules/family-expenses/application/family-backup";
import { FAMILY_BACKUP_TABLES } from "@/modules/family-expenses/domain/family-backup-format";
import { IncomeBackupValidationError, parseIncomeBackup } from "@/modules/income/application/income-backup";
import { INCOME_BACKUP_TABLES } from "@/modules/income/domain/income-backup-format";

// Spec 145, fase 1: restaurar substitui a área inteira, então uma tabela que falta no arquivo apagaria os dados dela. O
// arquivo incompleto é recusado; só vale faltar o que ainda não existia na versão do arquivo.

const exportedAt = "2026-12-21T12:00:00.000Z";
const emptyTables = (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, [] as unknown[]]));
const without = (tables: Record<string, unknown[]>, key: string) => Object.fromEntries(Object.entries(tables).filter(([name]) => name !== key));

const investments = (tables: unknown, version = 5) => ({ format: "prumo-backup", version, exportedAt, tables });
const family = (tables: unknown) => ({ format: "prumo-gastos-familiares", version: 1, exportedAt, tables });
const income = (tables: unknown, version = 8) => ({ format: "prumo-recebimentos", version, exportedAt, tables });

test("Investimentos recusa o arquivo sem uma tabela da carteira", () => {
  const tables = emptyTables(BACKUP_TABLES.map(({ key }) => key));
  assert.doesNotThrow(() => parseBackup(investments(tables)));
  assert.throws(() => parseBackup(investments({})), BackupValidationError);

  for (const { key, shared } of BACKUP_TABLES) {
    if (shared) {
      // As cotações de todos nunca são apagadas: sem elas, só não há o que completar.
      assert.doesNotThrow(() => parseBackup(investments(without(tables, key))), key);
    } else {
      assert.throws(() => parseBackup(investments(without(tables, key))), { message: `O backup não traz a tabela ${key}.` });
    }
  }
});

test("Investimentos aceita o que a versão antiga não tinha, e recusa o que ela devia trazer", () => {
  const v4 = without(emptyTables(BACKUP_TABLES.map(({ key }) => key)), "positionTransactions");
  assert.doesNotThrow(() => parseBackup(investments(v4, 4)));
  assert.throws(() => parseBackup(investments(without(v4, "positions"), 4)), { message: "O backup não traz a tabela positions." });
});

test("Gastos familiares recusa o arquivo sem uma das tabelas", () => {
  const tables = emptyTables(FAMILY_BACKUP_TABLES.map(({ key }) => key));
  assert.doesNotThrow(() => parseFamilyBackup(family(tables)));

  for (const { key } of FAMILY_BACKUP_TABLES) {
    assert.throws(() => parseFamilyBackup(family(without(tables, key))), FamilyBackupValidationError, key);
  }
});

test("Renda recusa o arquivo sem uma das tabelas", () => {
  const tables = emptyTables(INCOME_BACKUP_TABLES.map(({ key }) => key));
  assert.doesNotThrow(() => parseIncomeBackup(income(tables)));

  for (const { key } of INCOME_BACKUP_TABLES) {
    assert.throws(() => parseIncomeBackup(income(without(tables, key))), IncomeBackupValidationError, key);
  }
});

test("Renda cobra só as tabelas que a versão do arquivo já tinha", () => {
  const v1 = emptyTables(["incomeMonths", "incomePayslips"]);
  const v2 = { ...v1, incomeHourRecords: [] };
  const v4 = { ...v2, overtimeRules: [], overtimeMonths: [], overtimeDays: [], overtimePayments: [] };
  const v5 = { ...v4, incomeEntries: [] };
  const v6 = { ...v5, incomeDocuments: [] };
  const files: [number, Record<string, unknown[]>][] = [[1, v1], [2, v2], [3, v2], [4, v4], [5, v5], [6, v6], [7, v6]];

  for (const [version, tables] of files) {
    assert.doesNotThrow(() => parseIncomeBackup(income(tables, version)), `versão ${version}`);
    for (const key of Object.keys(tables)) {
      assert.throws(() => parseIncomeBackup(income(without(tables, key), version)), { message: `O backup não traz a tabela ${key}.` }, `versão ${version}, ${key}`);
    }
  }
});

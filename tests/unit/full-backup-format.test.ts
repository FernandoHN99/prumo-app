import assert from "node:assert/strict";
import { test } from "node:test";

import {
  areaFileOf,
  BACKUP_AREAS,
  buildFullBackup,
  FULL_BACKUP_FORMAT,
  FULL_BACKUP_VERSION,
  fullBackupFileName,
  readBackupFile,
  selectableAreas,
} from "@/modules/backup/domain/full-backup-format";
import { currentFormatName } from "@/modules/backup/domain/format-name";

// Spec 112: o backup único é um envelope sobre os três arquivos próprios das
// áreas. Aqui só se confere o envelope e o reconhecimento do arquivo; a conferência
// de cada área continua nos testes e nas rotas dela.

const investments = { format: "prumo-backup", version: 5, exportedAt: "2026-11-16T10:00:00.000Z", tables: {} };
const family = { format: "prumo-gastos-familiares", version: 1, exportedAt: "2026-11-16T10:00:01.000Z", tables: {} };
const income = { format: "prumo-recebimentos", version: 7, exportedAt: "2026-11-16T10:00:02.000Z", tables: {} };
const health = { format: "prumo-saude", version: 1, exportedAt: "2026-12-07T10:00:03.000Z", tables: {} };

test("o envelope junta só as áreas pedidas, com o formato e a versão dele", () => {
  const file = buildFullBackup({ investments, income }, new Date("2026-11-16T10:05:00.000Z"));

  assert.equal(file.format, FULL_BACKUP_FORMAT);
  assert.equal(file.version, FULL_BACKUP_VERSION);
  assert.equal(file.exportedAt, "2026-11-16T10:05:00.000Z");
  assert.deepEqual(Object.keys(file.areas), ["investments", "income"]);
  assert.equal(file.areas.investments, investments);
});

test("o nome do arquivo segue o dos outros backups, em UTC", () => {
  assert.equal(
    fullBackupFileName(new Date("2026-11-16T10:05:30.000Z")),
    "prumo-backup-completo-2026-11-16-1005.json",
  );
});

test("o arquivo completo volta como as áreas que ele traz", () => {
  const result = readBackupFile(buildFullBackup({ investments, familyExpenses: family }, new Date()));

  assert.ok(result.ok);
  assert.equal(result.kind, "completo");
  assert.deepEqual(Object.keys(result.areas), ["investments", "familyExpenses"]);
  assert.equal(result.areas.familyExpenses, family);
});

test("o arquivo antigo de uma área vale como um arquivo com só essa área", () => {
  for (const [key, file] of [
    ["investments", investments],
    ["familyExpenses", family],
    ["income", income],
  ] as const) {
    const result = readBackupFile(file);

    assert.ok(result.ok, key);
    assert.equal(result.kind, key);
    assert.deepEqual(Object.keys(result.areas), [key]);
    assert.equal(result.areas[key], file);
    assert.equal(result.exportedAt, file.exportedAt);
  }
});

test("recusa o que não é backup deste aplicativo", () => {
  for (const input of [null, "texto", 12, [], {}, { format: "outro" }]) {
    assert.deepEqual(readBackupFile(input), { ok: false, message: "O arquivo não é um backup deste aplicativo." });
  }
});

test("recusa o arquivo completo de uma versão mais nova que a do app", () => {
  const result = readBackupFile({ ...buildFullBackup({ investments }, new Date()), version: FULL_BACKUP_VERSION + 1 });

  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.message, /versão mais nova/);
});

test("recusa o arquivo completo sem áreas, com área desconhecida ou trocada", () => {
  const base = buildFullBackup({ investments }, new Date());

  const empty = readBackupFile({ ...base, areas: {} });
  assert.equal(empty.ok, false);
  assert.match(empty.ok ? "" : empty.message, /nenhuma área/i);

  const unknown = readBackupFile({ ...base, areas: { ...base.areas, previdencia: investments } });
  assert.equal(unknown.ok, false);
  assert.match(unknown.ok ? "" : unknown.message, /previdencia/);

  // Gastos familiares dentro da chave de Investimentos: cada área tem de ser o arquivo próprio dela.
  const swapped = readBackupFile({ ...base, areas: { investments: family } });
  assert.equal(swapped.ok, false);
  assert.match(swapped.ok ? "" : swapped.message, /Investimentos/);

  const notObject = readBackupFile({ ...base, areas: { investments: "texto" } });
  assert.equal(notObject.ok, false);
});

test("as áreas selecionáveis seguem as concessões e a ordem do descritor", () => {
  assert.deepEqual(
    BACKUP_AREAS.map((area) => area.key),
    ["investments", "familyExpenses", "income", "health", "diet", "training", "recovery"],
  );
  // Todas as áreas são opcionais (spec 121): Investimentos também só entra com a concessão.
  assert.deepEqual(selectableAreas([]), []);
  assert.deepEqual(selectableAreas(["INVESTMENTS"]), ["investments"]);
  assert.deepEqual(selectableAreas(["INVESTMENTS", "INCOME"]), ["investments", "income"]);
  assert.deepEqual(selectableAreas(["INCOME"]), ["income"]);
  assert.deepEqual(selectableAreas(["PENSION", "FAMILY_EXPENSES", "INCOME", "INVESTMENTS"]), ["investments", "familyExpenses", "income"]);
  assert.deepEqual(selectableAreas(["HEALTH"]), ["health"]);
  assert.deepEqual(selectableAreas(["INVESTMENTS", "HEALTH", "CLT_PJ"]), ["investments", "health"]);
});

test("cada área aponta para as rotas e as tabelas do arquivo próprio dela", () => {
  const byKey = Object.fromEntries(BACKUP_AREAS.map((area) => [area.key, area]));

  assert.equal(byKey.health.exportUrl, "/api/saude/backup");
  assert.equal(byKey.health.restoreUrl, "/api/saude/backup/restore");
  assert.equal(byKey.health.format, "prumo-saude");
  assert.deepEqual(byKey.health.tables.map((table) => table.key), ["medications", "medicationDoses"]);
  assert.equal(byKey.diet.exportUrl, "/api/dieta/backup");
  assert.equal(byKey.diet.restoreUrl, "/api/dieta/backup/restore");
  assert.equal(byKey.diet.format, "prumo-dieta");
  assert.equal(byKey.investments.exportUrl, "/api/backup");
  assert.equal(byKey.investments.restoreUrl, "/api/backup/restore");
  assert.equal(byKey.familyExpenses.exportUrl, "/api/gastos-familiares/backup");
  assert.equal(byKey.income.restoreUrl, "/api/recebimentos/backup/restore");
  // O resumo só mostra tabelas com rótulo: as auxiliares da carteira ficam de fora.
  assert.ok(byKey.investments.tables.every((table) => table.label.length > 0));
  assert.ok(byKey.investments.tables.some((table) => table.key === "positions"));
  assert.ok(byKey.familyExpenses.tables.some((table) => table.key === "familyEntries"));
  assert.ok(byKey.income.tables.some((table) => table.key === "incomePayslips"));
});

test("os scripts do terminal tiram o arquivo da área do arquivo completo ou usam o arquivo próprio", () => {
  const full = buildFullBackup({ investments, income }, new Date());

  assert.equal(areaFileOf(full, "investments"), investments);
  assert.equal(areaFileOf(full, "income"), income);
  // O arquivo próprio da área passa como está; o que não é dela segue para a conferência da área, que o recusa.
  assert.equal(areaFileOf(investments, "investments"), investments);
  assert.equal(areaFileOf(family, "investments"), family);
  // Área que o arquivo completo não traz: o script recusa com a mensagem da área, e não quebra.
  assert.equal(areaFileOf(full, "familyExpenses"), undefined);
});

test("o arquivo próprio da Saúde é reconhecido sozinho e dentro do envelope, e outra área no lugar dele é recusada (spec 120)", () => {
  const alone = readBackupFile(health);
  assert.equal(alone.ok && alone.kind, "health");
  assert.deepEqual(alone.ok && Object.keys(alone.areas), ["health"]);

  const full = readBackupFile(buildFullBackup({ investments, health }, new Date("2026-12-07T10:05:00.000Z")));
  assert.equal(full.ok && full.kind, "completo");
  assert.deepEqual(full.ok && Object.keys(full.areas), ["investments", "health"]);

  const swapped = readBackupFile({ ...buildFullBackup({ health }), areas: { health: family } });
  assert.equal(swapped.ok, false);
  assert.equal(!swapped.ok && swapped.message, "A área Saúde do backup não é um backup de Saúde.");
});

test("os backups exportados com o nome antigo do app (meu-portfolio-*) continuam sendo reconhecidos", () => {
  const legacyFull = { format: "meu-portfolio-backup-completo", version: 1, exportedAt: "2026-11-16T10:05:00.000Z", areas: { investments: { ...investments, format: "meu-portfolio-backup" } } };
  const full = readBackupFile(legacyFull);
  assert.ok(full.ok);
  assert.equal(full.kind, "completo");
  assert.deepEqual(Object.keys(full.areas), ["investments"]);

  const single = readBackupFile({ ...health, format: "meu-portfolio-saude" });
  assert.ok(single.ok);
  assert.equal(single.kind, "health");

  assert.equal(currentFormatName("meu-portfolio-recebimentos"), "prumo-recebimentos");
  assert.equal(currentFormatName("prumo-recebimentos"), "prumo-recebimentos");
  assert.equal(currentFormatName("outro-app"), "outro-app");
});

test("uma data de exportação ilegível vale como ausente, em vez de quebrar a tela", () => {
  const areas = { investments: { format: "prumo-backup", version: 5, exportedAt: "x", tables: {} } };
  for (const file of [{ format: "prumo-backup-completo", version: 1, exportedAt: "x", areas }, areas.investments]) {
    const source = readBackupFile(file);
    assert.ok(source.ok);
    assert.equal(source.exportedAt, null);
  }
});

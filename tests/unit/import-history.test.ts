import assert from "node:assert/strict";
import { test } from "node:test";

import { groupImports, importAreaLabel, parseImportId, type ImportLogRow } from "@/modules/backup/domain/import-history";

// Spec 112: o histórico de importações mostra cada importação do arquivo como uma
// linha-mãe e, embaixo, as áreas que ela restaurou. A tabela guarda uma linha por
// área, ligadas pelo mesmo `groupId`; qualquer área nova com backup entra sem mudança.

const row = (groupId: string, area: string, importedAt: string, exportedAt = "2026-11-16T10:00:00.000Z", formatVersion = 1): ImportLogRow => ({
  groupId,
  area,
  importedAt: new Date(importedAt),
  exportedAt: new Date(exportedAt),
  formatVersion,
});

test("as áreas de uma mesma importação viram filhas de uma linha só, na ordem das áreas do backup", () => {
  const groups = groupImports([
    row("g1", "income", "2026-11-17T10:00:03.000Z", "2026-11-16T10:00:02.000Z", 7),
    row("g1", "investments", "2026-11-17T10:00:01.000Z", "2026-11-16T10:00:00.000Z", 5),
    row("g1", "familyExpenses", "2026-11-17T10:00:02.000Z", "2026-11-16T10:00:01.000Z", 1),
  ]);

  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].areas.map((area) => [area.area, area.formatVersion]),
    [
      ["investments", 5],
      ["familyExpenses", 1],
      ["income", 7],
    ],
  );
  // A linha-mãe usa o primeiro instante da importação e a primeira exportação do arquivo.
  assert.equal(groups[0].importedAt, "2026-11-17T10:00:01.000Z");
  assert.equal(groups[0].exportedAt, "2026-11-16T10:00:00.000Z");
});

test("as importações vêm da mais recente para a mais antiga, no limite pedido", () => {
  const groups = groupImports(
    [
      row("velha", "investments", "2026-10-03T10:00:00.000Z"),
      row("nova", "income", "2026-11-17T10:00:00.000Z"),
      row("meio", "investments", "2026-11-01T10:00:00.000Z"),
    ],
    2,
  );

  assert.deepEqual(
    groups.map((group) => group.id),
    ["nova", "meio"],
  );
});

test("uma área que o app não conhece (de uma versão futura) aparece depois das conhecidas, com a própria chave", () => {
  const [group] = groupImports([
    row("g1", "previdencia", "2026-11-17T10:00:00.000Z"),
    row("g1", "income", "2026-11-17T10:00:01.000Z"),
  ]);

  assert.deepEqual(
    group.areas.map((area) => area.area),
    ["income", "previdencia"],
  );
  assert.equal(importAreaLabel("income"), "Renda");
  assert.equal(importAreaLabel("health"), "Saúde");
  assert.equal(importAreaLabel("previdencia"), "previdencia");
});

test("sem linhas não há importações", () => {
  assert.deepEqual(groupImports([]), []);
});

test("o id da importação que vem do navegador só vale se for um UUID", () => {
  assert.equal(parseImportId("0b8f6a52-6f3e-4c2d-9a47-1f5d8c3e7a90"), "0b8f6a52-6f3e-4c2d-9a47-1f5d8c3e7a90");
  for (const value of [undefined, null, 12, "", "abc", "0b8f6a52-6f3e-4c2d-9a47", { id: "x" }]) {
    assert.equal(parseImportId(value), undefined);
  }
});

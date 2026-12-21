import assert from "node:assert/strict";
import { test } from "node:test";

import { diffRows, limitChanges, type Changes, type Rows } from "@/modules/mcp/application/change-report";

// Spec 111: o "antes e depois" das gravações. Um lote grande não pode estourar o limite da resposta
// depois de já ter gravado, então cada lista é cortada em 100 linhas com o aviso do que ficou de fora.

const rows = (count: number, prefix = "id"): Rows => new Map(Array.from({ length: count }, (_, index) => [`${prefix}${index}`, { id: `${prefix}${index}`, valor: index }]));

test("diffRows separa o que entrou, saiu e mudou", () => {
  const before: Rows = new Map([["a", { id: "a", valor: 1 }], ["b", { id: "b", valor: 2 }], ["c", { id: "c", valor: 3 }]]);
  const after: Rows = new Map([["b", { id: "b", valor: 2 }], ["c", { id: "c", valor: 30 }], ["d", { id: "d", valor: 4 }]]);
  const changes = diffRows(before, after);
  assert.deepEqual(changes.incluidas, [{ id: "d", valor: 4 }]);
  assert.deepEqual(changes.removidas, [{ id: "a", valor: 1 }]);
  assert.deepEqual(changes.alteradas, [{ id: "c", antes: { id: "c", valor: 3 }, depois: { id: "c", valor: 30 } }]);
});

test("limitChanges deixa listas curtas como estão e corta as longas avisando o que sobrou", () => {
  const short = diffRows(rows(0), rows(100));
  assert.equal(limitChanges(short), short, "100 linhas cabem: o mesmo objeto, sem aviso");
  assert.equal("omitidas" in limitChanges(short), false);

  const long = diffRows(rows(0), rows(120)) as Changes;
  const limited = limitChanges(long);
  assert.equal(limited.incluidas.length, 100);
  assert.deepEqual(limited.omitidas, { incluidas: 20 });
  assert.equal(long.incluidas.length, 120, "o original não é alterado");

  const mixed = limitChanges(diffRows(rows(130), rows(0)));
  assert.equal(mixed.removidas.length, 100);
  assert.deepEqual(mixed.omitidas, { removidas: 30 });
  assert.equal(mixed.incluidas.length, 0);
});

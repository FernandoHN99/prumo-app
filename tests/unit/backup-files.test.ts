import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";

import { filesOfArea, findBackupJson, indexById } from "@/modules/backup/domain/backup-files";
import { crc32, createZip, isZip, readZip, ZipError } from "@/modules/backup/domain/zip";

// Spec 138: o .zip do backup e a ligação de cada arquivo com o dado dele.

const text = (value: string) => new TextEncoder().encode(value);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const random = Uint8Array.from({ length: 70_000 }, (_, index) => (index * 31 + (index >> 3)) & 0xff);

test("o zip vai e volta, com nome acentuado, arquivo vazio e binário", async () => {
  assert.equal(crc32(text("123456789")), 0xcbf43926);
  const zip = await createZip([{ name: "backup.json", data: new Blob(['{"a":1}']) }, { name: "dieta/fotos/ação.jpg", data: random }, { name: "vazio", data: new Uint8Array() }], new Date(2026, 11, 13, 10, 30));
  assert.equal(await isZip(zip), true);
  assert.equal(await isZip(new Blob(['{"a":1}'.repeat(10)])), false);

  const entries = await readZip(zip);
  assert.deepEqual(entries.map((entry) => [entry.name, entry.size]), [["backup.json", 7], ["dieta/fotos/ação.jpg", random.length], ["vazio", 0]]);
  assert.equal(decode(await entries[0].read()), '{"a":1}');
  assert.deepEqual(await entries[1].read(), random);
  assert.equal((await readZip(await createZip([]))).length, 0);
});

test("os programas do sistema abrem o zip, e o app abre o que eles compactam de novo", async (context) => {
  const folder = mkdtempSync(path.join(tmpdir(), "zip-"));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(path.join(folder, "a.zip"), await bytesOf(await createZip([{ name: "backup.json", data: text("{}") }, { name: "dieta/fotos/x.jpg", data: random }])));

  try {
    execFileSync("unzip", ["-q", "a.zip", "-d", "pasta"], { cwd: folder });
    execFileSync("zip", ["-q", "-r", "b.zip", "pasta"], { cwd: folder });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return context.skip("sem zip e unzip nesta máquina");
    throw error;
  }

  assert.deepEqual(new Uint8Array(readFileSync(path.join(folder, "pasta/dieta/fotos/x.jpg"))), random);
  const entries = await readZip(new Blob([readFileSync(path.join(folder, "b.zip"))]));
  assert.equal(decode(await findBackupJson(entries)!.read()), "{}", "o JSON é achado dentro da pasta");
  assert.deepEqual(await entries.find((entry) => entry.name.endsWith("x.jpg"))!.read(), random);
  assert.ok(deflateRawSync(random).length > 0);
});

test("zip cortado ou adulterado é recusado", async () => {
  const good = await bytesOf(await createZip([{ name: "foto.jpg", data: random }]));
  await assert.rejects(readZip(new Blob([good.subarray(0, good.length - 40)])), ZipError);
  await assert.rejects(readZip(new Blob([good.subarray(1000)])), ZipError);
  await assert.rejects(readZip(new Blob(["nada"])), ZipError);

  const changed = good.slice();
  changed[5000] ^= 0xff;
  const [entry] = await readZip(new Blob([changed]));
  await assert.rejects(entry.read(), /danificado/);
});

test("cada foto e PDF do JSON ganha um nome legível que termina no id, e volta por ele", () => {
  const id = (digit: string) => `${digit.repeat(8)}-1111-4111-8111-111111111111`;
  const diet = {
    tables: {
      dietPhotos: [{ id: id("a"), takenOn: "2026-11-24", pose: "FRONT", contentType: "image/jpeg", bytes: 10 }, { id: "../../fora", takenOn: "x", pose: "FRONT", contentType: "image/jpeg", bytes: 1 }],
      dietPlans: [{ id: id("b"), label: "D26 / São João", fileName: "dieta.pdf", fileBytes: 20 }, { id: id("c"), label: "D27", fileName: null }],
    },
  };
  const refs = filesOfArea("diet", diet);
  assert.deepEqual(refs.map((ref) => [ref.kind, ref.path, ref.bytes]), [
    ["photo", `dieta/fotos/2026-11-24-frente-${id("a")}.jpg`, 10],
    ["plan", `dieta/pdfs/D26-Sao-Joao-${id("b")}.pdf`, 20],
  ]);
  assert.deepEqual(filesOfArea("income", { tables: { incomeDocuments: [{ id: id("d"), name: "Holerite set.pdf", sizeBytes: 5 }] } }).map((ref) => ref.path), [`renda/holerites/Holerite-set-${id("d")}.pdf`]);
  for (const other of [filesOfArea("investments", diet), filesOfArea("diet", null), filesOfArea("diet", { tables: { dietPhotos: "x" } })]) assert.deepEqual(other, []);

  const index = indexById([{ name: "backup.json" }, ...refs.map((ref) => ({ name: `pasta/${ref.path}` })), { name: `__MACOSX/pasta/._${refs[0].path}` }]);
  assert.equal(index.size, 2);
  assert.equal(index.get(id("a"))!.name, `pasta/${refs[0].path}`);
});

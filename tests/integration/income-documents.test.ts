import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { getFileStorage } from "@/modules/documents/application/file-storage";
import { getIncomeLedger } from "@/modules/income/application/get-income-ledger";
import { exportIncomeBackup, IncomeBackupValidationError, missingIncomeFiles, previewIncomeBackup, restoreIncomeBackup, storeIncomeBackupFile } from "@/modules/income/application/income-backup";
import { cleanFileName, readDocumentFile, storePayslipPdf } from "@/modules/income/application/income-documents";
import { createIncomeMonth, deleteIncomeMonth, undoIncomeChange, updateIncomeMonth, type IncomeMonthInput } from "@/modules/income/application/income-editing";

import { syntheticPayslipPdf } from "../support/pdf";

// Spec 103: PDFs anexados aos meses, com um armazenamento em pasta temporária. Só
// roda no schema descartável `teste`; no `public` é ignorado.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
let root = "";

const EMPTY = { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null };
const month = (competence: string, extra: Partial<IncomeMonthInput> = {}): IncomeMonthInput => ({ month: competence, values: EMPTY, payslips: [], ...extra });
const pdf = (reference: string) => syntheticPayslipPdf(reference);
const files = async () => (await readdir(root, { recursive: true })).filter((entry) => entry.endsWith(".pdf")).sort();

before(async () => {
  if (!isolated) return;
  root = await mkdtemp(path.join(tmpdir(), "anexos-"));
  process.env.DOCUMENT_STORAGE_DIR = root;

  for (const [id, label] of [[owner, "dono"], [other, "outro com a área"], [stranger, "sem a área"]]) {
    await prisma.user.create({ data: { id, name: label, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.createMany({ data: [{ userId: owner, module: "INCOME" }, { userId: other, module: "INCOME" }] });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [owner, other, stranger] } } });
  await prisma.$disconnect();
  delete process.env.DOCUMENT_STORAGE_DIR;
  await rm(root, { recursive: true, force: true });
});

test("nome do arquivo: sem pasta, sem caracteres de controle e com tamanho limitado", () => {
  assert.equal(cleanFileName("C:\\Users\\eu\\holerite.pdf"), "holerite.pdf");
  assert.equal(cleanFileName("../../etc/passwd.pdf"), "passwd.pdf");
  assert.equal(cleanFileName("a\u0000b\nc.pdf"), "abc.pdf");
  assert.equal(cleanFileName("x".repeat(300)).length, 120);
  assert.equal(cleanFileName(""), "holerite.pdf");
  assert.equal(cleanFileName(undefined), "holerite.pdf");
});

test("guarda o PDF sem mês, não duplica o mesmo arquivo e o liga ao salvar o mês", { skip: !isolated }, async () => {
  const bytes = pdf("31/outubro/2026");
  const first = await as(owner, () => storePayslipPdf(bytes, "C:\\pasta\\outubro.pdf"));
  assert.ok(first);
  assert.deepEqual([first.name, first.sizeBytes, first.duplicate, first.month], ["outubro.pdf", bytes.length, false, null]);

  // O arquivo está no armazenamento com um caminho sem o nome dele, e a linha não tem o conteúdo.
  assert.deepEqual(await files(), [`users/${owner}/${first.id}.pdf`.replace(/\//g, path.sep)]);
  const row = await prisma.incomeDocument.findFirstOrThrow({ where: { id: first.id } });
  assert.deepEqual([row.incomeMonthId, row.kind, row.storage, row.sha256.length], [null, "PAYSLIP", "disk", 64]);
  assert.equal(row.storageKey.includes("outubro"), false);

  // O mesmo PDF de novo é reconhecido pelo hash.
  const again = await as(owner, () => storePayslipPdf(bytes, "outro-nome.pdf"));
  assert.deepEqual([again?.id, again?.duplicate, again?.name], [first.id, true, "outubro.pdf"]);
  assert.equal((await files()).length, 1);

  // Salvar o mês liga o PDF, e o razão o mostra.
  await as(owner, () => createIncomeMonth({ ...month("2026-10", { documentIds: [first.id] }), requestId: randomUUID() }));
  const saved = (await as(owner, () => getIncomeLedger())).months.find((entry) => entry.month === "2026-10")!;
  assert.deepEqual(saved.documents, [{ id: first.id, name: "outubro.pdf", sizeBytes: bytes.length }]);

  // Um PDF já ligado a um mês aparece ligado, e outro mês não o toma.
  assert.equal((await as(owner, () => storePayslipPdf(bytes, "x.pdf")))?.month, "2026-10");
  await as(owner, () => createIncomeMonth({ ...month("2026-11", { documentIds: [first.id] }), requestId: randomUUID() }));
  assert.equal((await as(owner, () => getIncomeLedger())).months.find((entry) => entry.month === "2026-11")!.documents.length, 0);

  // O arquivo volta pelo serviço, e só para o dono.
  assert.equal((await as(owner, () => readDocumentFile(first.id)))?.bytes.length, bytes.length);
  assert.equal(await as(other, () => readDocumentFile(first.id)), null);
  await assert.rejects(as(stranger, () => readDocumentFile(first.id)), ModuleAccessError);
  assert.equal(await as(owner, () => readDocumentFile(randomUUID())), null);
});

test("cada usuário guarda o seu: o mesmo PDF de outro usuário é outro documento, e documento alheio não se liga", { skip: !isolated }, async () => {
  const bytes = pdf("31/outubro/2026");
  const mine = (await prisma.incomeDocument.findFirstOrThrow({ where: { userId: owner } })).id;
  const theirs = await as(other, () => storePayslipPdf(bytes, "do-outro.pdf"));

  assert.ok(theirs);
  assert.notEqual(theirs.id, mine);
  assert.equal(theirs.duplicate, false);
  assert.equal((await files()).length, 2);

  // O outro usuário não consegue ligar o documento do dono ao mês dele.
  await as(other, () => createIncomeMonth({ ...month("2026-10", { documentIds: [mine, theirs.id] }), requestId: randomUUID() }));
  assert.deepEqual((await as(other, () => getIncomeLedger())).months[0].documents.map((entry) => entry.id), [theirs.id]);
  assert.equal((await prisma.incomeDocument.findFirstOrThrow({ where: { id: mine } })).userId, owner);
});

test("remover o anexo do mês apaga a linha e o arquivo, e excluir o mês leva os anexos", { skip: !isolated }, async () => {
  const month10 = (await as(owner, () => getIncomeLedger())).months.find((entry) => entry.month === "2026-10")!;
  const attachedId = month10.documents[0].id;
  const second = await as(owner, () => storePayslipPdf(pdf("30/setembro/2026"), "setembro.pdf"));
  assert.ok(second);
  await as(owner, () => updateIncomeMonth(month10.id, month("2026-10", { documentIds: [second.id] })));
  assert.equal((await as(owner, () => getIncomeLedger())).months.find((entry) => entry.month === "2026-10")!.documents.length, 2);

  // Sem as listas, os anexos ficam como estão.
  await as(owner, () => updateIncomeMonth(month10.id, month("2026-10")));
  assert.equal(await prisma.incomeDocument.count({ where: { incomeMonthId: month10.id } }), 2);

  // Remover um anexo do mês apaga a linha e o arquivo; remover um que não é do mês não faz nada.
  const removed = (await prisma.incomeDocument.findFirstOrThrow({ where: { id: attachedId } })).storageKey;
  const foreignId = (await prisma.incomeDocument.findFirstOrThrow({ where: { userId: other } })).id;
  await as(owner, () => updateIncomeMonth(month10.id, month("2026-10", { removeDocumentIds: [attachedId, foreignId] })));
  assert.equal(await prisma.incomeDocument.count({ where: { id: attachedId } }), 0);
  assert.equal(await prisma.incomeDocument.count({ where: { userId: other } }), 1, "o do outro usuário não foi tocado");
  assert.equal((await files()).includes(removed.replace(/\//g, path.sep)), false);
  assert.equal(await as(owner, () => readDocumentFile(attachedId)), null);

  // Excluir o mês leva o anexo que sobrou, linha e arquivo; o desfazer devolve o mês sem anexos.
  const { undoToken } = await as(owner, () => deleteIncomeMonth(month10.id));
  assert.equal(await prisma.incomeDocument.count({ where: { userId: owner } }), 0);
  assert.equal((await files()).filter((entry) => entry.includes(owner)).length, 0);
  await as(owner, () => undoIncomeChange(undoToken));
  assert.equal((await as(owner, () => getIncomeLedger())).months.find((entry) => entry.month === "2026-10")!.documents.length, 0);
});

test("PDF lido e nunca ligado a um mês é apagado depois de 24 horas", { skip: !isolated }, async () => {
  const old = await as(owner, () => storePayslipPdf(pdf("31/julho/2026"), "velho.pdf"));
  assert.ok(old);
  await prisma.incomeDocument.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
  const recent = await as(owner, () => storePayslipPdf(pdf("31/agosto/2026"), "recente.pdf"));

  // O próximo PDF guardado faz a limpeza: o velho sai, o recente fica.
  await as(owner, () => storePayslipPdf(pdf("30/junho/2026"), "outro.pdf"));
  assert.equal(await prisma.incomeDocument.count({ where: { id: old.id } }), 0);
  assert.equal(await prisma.incomeDocument.count({ where: { id: recent!.id } }), 1);
  assert.equal(await as(owner, () => readDocumentFile(old.id)), null);
});

test("sem armazenamento configurado nada é guardado, e o backup leva os dados dos anexos", { skip: !isolated }, async () => {
  assert.equal(getFileStorage({ NODE_ENV: "production" }), null);
  assert.equal(await as(owner, () => storePayslipPdf(pdf("31/maio/2026"), "x.pdf", { storage: null })), null);

  // O backup traz os dados do PDF (o arquivo fica no armazenamento) e confere a volta.
  const ledger = await as(owner, () => getIncomeLedger());
  const target = ledger.months.find((entry) => entry.month === "2026-10")!;
  const kept = await as(owner, () => storePayslipPdf(pdf("31/outubro/2026-anexo"), "anexo.pdf"));
  await as(owner, () => updateIncomeMonth(target.id, month("2026-10", { documentIds: [kept!.id] })));

  const exported = await as(owner, () => exportIncomeBackup());
  assert.equal(exported.version, 8);
  const documents = exported.tables.incomeDocuments as Record<string, unknown>[];
  assert.ok(documents.some((row) => row.id === kept!.id && row.incomeMonthId === target.id && !("userId" in row)));
  await as(owner, () => restoreIncomeBackup(exported));
  assert.deepEqual((await as(owner, () => exportIncomeBackup())).tables.incomeDocuments, exported.tables.incomeDocuments);

  const broken = (change: (file: ReturnType<typeof structuredClone<typeof exported>>) => void) => {
    const file = structuredClone(exported);
    change(file);
    return as(owner, () => restoreIncomeBackup(file));
  };
  const first = (file: typeof exported) => file.tables.incomeDocuments[0] as Record<string, unknown>;
  await assert.rejects(broken((file) => (first(file).sha256 = "abc")), IncomeBackupValidationError, "hash curto");
  await assert.rejects(broken((file) => (first(file).sizeBytes = 0)), IncomeBackupValidationError, "tamanho zero");
  await assert.rejects(broken((file) => (first(file).sizeBytes = 2_097_153)), IncomeBackupValidationError, "passa de 2 MB");
  await assert.rejects(broken((file) => (first(file).storageKey = "../fora.pdf")), IncomeBackupValidationError, "caminho para fora");
  await assert.rejects(broken((file) => (first(file).storage = "s3")), IncomeBackupValidationError, "armazenamento desconhecido");
  await assert.rejects(broken((file) => (first(file).incomeMonthId = randomUUID())), IncomeBackupValidationError, "mês que não existe");
  await assert.rejects(broken((file) => (first(file).userId = owner)), IncomeBackupValidationError, "userId");
  await assert.rejects(broken((file) => file.tables.incomeDocuments.push({ ...first(file), id: randomUUID() })), IncomeBackupValidationError, "o mesmo PDF duas vezes");
});

test("um backup adulterado não alcança o PDF de outra pessoa, e o .zip leva o PDF a outra conta", { skip: !isolated }, async () => {
  const bytes = pdf("31/dezembro/2026-zip");
  const kept = await as(owner, () => storePayslipPdf(bytes, "dezembro.pdf"));
  const target = (await as(owner, () => getIncomeLedger())).months.find((entry) => entry.month === "2026-10")!;
  await as(owner, () => updateIncomeMonth(target.id, month("2026-10", { documentIds: [kept!.id] })));
  const exported = await as(owner, () => exportIncomeBackup());
  const row = (exported.tables.incomeDocuments as Record<string, unknown>[]).find((document) => document.id === kept!.id)!;
  assert.ok(String(row.storageKey).startsWith(`users/${owner}/`));

  // Só o JSON: o caminho do dono não vale para a outra conta.
  const preview = await as(other, () => previewIncomeBackup(exported));
  assert.match(preview.fileWarnings![0].message, /PDF/);
  await as(other, () => restoreIncomeBackup(exported));
  const taken = await prisma.incomeDocument.findMany({ where: { userId: other } });
  assert.ok(taken.length > 0 && taken.every((document) => document.storageKey.startsWith(`users/${other}/`)));
  for (const document of taken) assert.equal(await as(other, () => readDocumentFile(document.id)), null);

  // Com os arquivos: os que faltam são guardados antes, e o PDF abre na outra conta.
  const refs = (exported.tables.incomeDocuments as Record<string, unknown>[]).map((document) => ({ kind: "document", id: String(document.id), bytes: Number(document.sizeBytes) }));
  assert.deepEqual((await as(other, () => missingIncomeFiles(refs))).sort(), refs.map((ref) => ref.id).sort());
  await assert.rejects(as(other, () => storeIncomeBackupFile("document", kept!.id, new TextEncoder().encode("<html>"))), /não pode ser guardado/);
  await assert.rejects(as(stranger, () => storeIncomeBackupFile("document", kept!.id, bytes)));
  for (const { id } of refs) await as(other, async () => storeIncomeBackupFile("document", id, (await as(owner, () => readDocumentFile(id)))!.bytes));
  await as(other, () => restoreIncomeBackup(exported));
  const restored = await prisma.incomeDocument.findFirstOrThrow({ where: { userId: other, sha256: String(row.sha256) } });
  assert.deepEqual(new Uint8Array((await as(other, () => readDocumentFile(restored.id)))!.bytes), new Uint8Array(bytes));
  assert.ok(await as(owner, () => readDocumentFile(kept!.id)), "o PDF do dono continua lá");
});

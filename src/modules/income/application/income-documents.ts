import { createHash, randomUUID } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import { competenceOf, type Competence } from "@/lib/competence";
import { SCOPED_USER } from "@/lib/user-db";
import { getFileStorage } from "@/modules/documents/application/file-storage";
import { StorageError, type FileStorage } from "@/modules/documents/domain/storage";
import { getIncomeContext } from "@/modules/income/application/income-db";

// PDFs anexados aos meses de Recebimentos (spec 103). O arquivo fica no
// armazenamento privado (R2 em produção) e o banco guarda só os dados dele. O PDF
// entra quando o holerite é lido, ainda sem mês; ao salvar o mês, é ligado a ele;
// o que ninguém ligou em 24 horas é apagado.

export const DOCUMENT_KIND_PAYSLIP = "PAYSLIP";
/** O limite do PDF de um holerite anexado. */
export const MAX_PAYSLIP_PDF_BYTES = 2 * 1024 * 1024;
const ORPHAN_TTL_MS = 24 * 60 * 60 * 1000;

export type StoredDocument = {
  id: string;
  name: string;
  sizeBytes: number;
  /** O mesmo PDF já estava guardado; nada foi gravado de novo. */
  duplicate: boolean;
  /** O mês a que o PDF já está ligado, se está. */
  month: Competence | null;
};

/** Nome do arquivo sem pasta, caracteres de controle ou tamanho exagerado. */
export function cleanFileName(name: unknown) {
  const base = typeof name === "string" ? (name.split(/[\\/]/).pop() ?? "") : "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  return cleaned || "holerite.pdf";
}

/** Um PDF pelos primeiros bytes, dentro do limite. */
export function isPayslipPdf(bytes: Uint8Array) {
  return bytes.length <= MAX_PAYSLIP_PDF_BYTES && Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";
}

const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function storageOrNull(storage?: FileStorage | null) {
  return storage === undefined ? getFileStorage() : storage;
}

async function deleteObjects(storage: FileStorage | null, keys: readonly { storage: string; storageKey: string }[]) {
  for (const key of keys) {
    if (!storage || storage.kind !== key.storage) continue;

    try {
      await storage.delete(key.storageKey);
    } catch (error) {
      // O arquivo que sobrar é só espaço ocupado: nunca derruba a operação do usuário.
      console.error("Falha ao apagar um arquivo anexado:", error instanceof StorageError ? error.message : "erro desconhecido");
    }
  }
}

/** Apaga os PDFs lidos e nunca ligados a um mês há mais de 24 horas. */
export async function purgeOrphanDocuments(prisma: PrismaClient, storage: FileStorage | null, now = new Date()) {
  const orphans = await prisma.incomeDocument.findMany({
    where: { incomeMonthId: null, createdAt: { lt: new Date(now.getTime() - ORPHAN_TTL_MS) } },
    select: { id: true, storage: true, storageKey: true },
  });

  if (orphans.length === 0) return 0;
  await prisma.incomeDocument.deleteMany({ where: { id: { in: orphans.map((orphan) => orphan.id) } } });
  await deleteObjects(storage, orphans);
  return orphans.length;
}

/**
 * Guarda o PDF lido, sem mês ainda. Sem armazenamento configurado devolve nulo
 * (a leitura continua valendo, só o arquivo não é guardado). O mesmo PDF não é
 * guardado duas vezes: devolve o que já existe.
 */
export async function storePayslipPdf(
  bytes: Uint8Array,
  name: unknown,
  deps: { storage?: FileStorage | null; now?: Date } = {},
): Promise<StoredDocument | null> {
  const storage = storageOrNull(deps.storage);

  if (!storage) return null;

  const { prisma, userId } = await getIncomeContext();
  await purgeOrphanDocuments(prisma, storage, deps.now);

  const sha256 = sha256Of(bytes);
  const found = await prisma.incomeDocument.findFirst({ where: { sha256 }, select: { id: true, name: true, sizeBytes: true, month: { select: { month: true } } } });

  if (found) {
    return { id: found.id, name: found.name, sizeBytes: found.sizeBytes, duplicate: true, month: found.month ? competenceOf(found.month.month) : null };
  }

  const id = randomUUID();
  const storageKey = `users/${userId}/${id}.pdf`;
  await storage.put(storageKey, bytes, "application/pdf");

  try {
    await prisma.incomeDocument.create({
      data: { id, userId: SCOPED_USER, kind: DOCUMENT_KIND_PAYSLIP, name: cleanFileName(name), sizeBytes: bytes.length, sha256, storage: storage.kind, storageKey },
    });
  } catch (error) {
    // Dois pedidos com o mesmo PDF ao mesmo tempo: fica o primeiro, e o arquivo que sobrou sai.
    await deleteObjects(storage, [{ storage: storage.kind, storageKey }]);
    const raced = await prisma.incomeDocument.findFirst({ where: { sha256 }, select: { id: true, name: true, sizeBytes: true, month: { select: { month: true } } } });
    if (!raced) throw error;
    return { id: raced.id, name: raced.name, sizeBytes: raced.sizeBytes, duplicate: true, month: raced.month ? competenceOf(raced.month.month) : null };
  }

  return { id, name: cleanFileName(name), sizeBytes: bytes.length, duplicate: false, month: null };
}

/** O arquivo de um documento do usuário (o escopo do cliente confere o dono), ou nulo. */
export async function readDocumentFile(id: string, deps: { storage?: FileStorage | null } = {}): Promise<{ name: string; bytes: Uint8Array } | null> {
  const storage = storageOrNull(deps.storage);
  const { prisma } = await getIncomeContext();
  const document = await prisma.incomeDocument.findFirst({ where: { id }, select: { name: true, storage: true, storageKey: true } });

  if (!document || !storage || storage.kind !== document.storage) return null;

  const bytes = await storage.get(document.storageKey);
  return bytes ? { name: document.name, bytes } : null;
}

/** Os arquivos que saem do armazenamento depois que a transação do mês termina. */
export async function removeStoredObjects(keys: readonly { storage: string; storageKey: string }[], deps: { storage?: FileStorage | null } = {}) {
  if (keys.length > 0) await deleteObjects(storageOrNull(deps.storage), keys);
}

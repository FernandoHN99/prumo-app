import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { getFileStorage } from "@/modules/documents/application/file-storage";
import { assertStorageKey, StorageError } from "@/modules/documents/domain/storage";
import { DiskStorage } from "@/modules/documents/infrastructure/storage/disk";
import { R2Storage } from "@/modules/documents/infrastructure/storage/r2";

// Spec 103: o armazenamento privado dos PDFs, sem rede de verdade.

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array | null) => (data ? new TextDecoder().decode(data) : null);

test("caminho de arquivo: só letras, números e separadores, sem subir de pasta", () => {
  assert.doesNotThrow(() => assertStorageKey("users/0f8f3c1e-aaaa-bbbb-cccc-123456789abc/doc.pdf"));
  for (const key of ["", "../fora", "users/../fora", "/absoluto", "users//duplo", "com espaço.pdf", "acentuação/é.pdf", "a".repeat(201), "users/./x"]) {
    assert.throws(() => assertStorageKey(key), StorageError, key);
  }
});

test("disco: grava, lê, sobrescreve e apaga, e arquivo que não existe é nulo", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "armazenamento-"));

  try {
    const storage = new DiskStorage(root);
    assert.equal(storage.kind, "disk");
    assert.equal(text(await storage.get("users/u1/a.pdf")), null);

    await storage.put("users/u1/a.pdf", bytes("primeiro"));
    assert.equal(text(await storage.get("users/u1/a.pdf")), "primeiro");
    await storage.put("users/u1/a.pdf", bytes("segundo"));
    assert.equal(text(await storage.get("users/u1/a.pdf")), "segundo");

    await storage.delete("users/u1/a.pdf");
    await storage.delete("users/u1/a.pdf");
    assert.equal(text(await storage.get("users/u1/a.pdf")), null);

    assert.equal(await storage.create("users/u1/novo.pdf", bytes("um")), true);
    assert.equal(await storage.create("users/u1/novo.pdf", bytes("dois")), false);
    assert.deepEqual(await storage.get("users/u1/novo.pdf"), bytes("um"));
    await assert.rejects(storage.put("../fora.pdf", bytes("x")), StorageError);
    await assert.rejects(storage.get("users/../../fora.pdf"), StorageError);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

type Request = { method: string; url: string; authorization: string | undefined; contentType: string | undefined; body: string };

/** Um S3 de mentira: guarda o que recebe em memória e anota os pedidos. */
async function fakeS3() {
  const objects = new Map<string, string>();
  const requests: Request[] = [];
  let failWith: number | null = null;

  const server = createServer((request: IncomingMessage, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      requests.push({ method: request.method!, url: request.url!, authorization: request.headers.authorization, contentType: request.headers["content-type"], body });

      if (failWith) {
        response.writeHead(failWith).end();
      } else if (request.method === "PUT") {
        objects.set(request.url!, body);
        response.writeHead(200).end();
      } else if (request.method === "GET") {
        const found = objects.get(request.url!);
        if (found === undefined) response.writeHead(404).end();
        else response.writeHead(200).end(found);
      } else if (request.method === "DELETE") {
        objects.delete(request.url!);
        response.writeHead(204).end();
      } else {
        response.writeHead(405).end();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    objects,
    requests,
    fail: (status: number | null) => (failWith = status),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const R2 = { accountId: "conta", accessKeyId: "chave-de-acesso", secretAccessKey: "segredo-muito-secreto", bucket: "meu-bucket" };

test("R2: grava, lê e apaga pela API S3, com o bucket no caminho e a assinatura no header", async () => {
  const s3 = await fakeS3();

  try {
    const storage = new R2Storage({ ...R2, endpoint: s3.endpoint });
    assert.equal(storage.kind, "r2");

    await storage.put("users/u1/doc.pdf", bytes("conteúdo do pdf"), "application/pdf");
    assert.equal(text(await storage.get("users/u1/doc.pdf")), "conteúdo do pdf");
    assert.equal(await storage.get("users/u1/outro.pdf"), null);
    await storage.delete("users/u1/doc.pdf");
    await storage.delete("users/u1/doc.pdf");
    assert.equal(await storage.get("users/u1/doc.pdf"), null);

    const [put] = s3.requests;
    assert.equal(put.url, "/meu-bucket/users/u1/doc.pdf");
    assert.equal(put.contentType, "application/pdf");
    assert.match(put.authorization!, /^AWS4-HMAC-SHA256 Credential=chave-de-acesso\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=.*, Signature=[0-9a-f]{64}$/);
    // O segredo nunca viaja: só a assinatura.
    assert.equal(s3.requests.some((request) => request.authorization?.includes("segredo-muito-secreto")), false);
    assert.ok(s3.requests.every((request) => request.authorization?.startsWith("AWS4-HMAC-SHA256")));
  } finally {
    await s3.close();
  }
});

test("R2: falhas do armazenamento viram erro, e caminho ou bucket ruins são recusados antes de qualquer pedido", async () => {
  const s3 = await fakeS3();

  try {
    const storage = new R2Storage({ ...R2, endpoint: s3.endpoint });
    s3.fail(403);
    await assert.rejects(storage.put("users/u1/a.pdf", bytes("x"), "application/pdf"), StorageError);
    await assert.rejects(storage.get("users/u1/a.pdf"), StorageError);
    await assert.rejects(storage.delete("users/u1/a.pdf"), StorageError);
    s3.fail(null);

    const before = s3.requests.length;
    await assert.rejects(storage.put("../fora.pdf", bytes("x"), "application/pdf"), StorageError);
    assert.equal(s3.requests.length, before);
  } finally {
    await s3.close();
  }

  assert.throws(() => new R2Storage({ ...R2, bucket: "Bucket Inválido" }), StorageError);
  assert.throws(() => new R2Storage({ ...R2, endpoint: "http://exemplo.com" }), StorageError);
  assert.doesNotThrow(() => new R2Storage({ ...R2, endpoint: "http://storage:9000" }), "serviço do Docker, sem ponto no nome");
  assert.doesNotThrow(() => new R2Storage(R2));
});

test("escolha do armazenamento: R2 completo, disco no desenvolvimento, nenhum em produção sem R2", () => {
  const all = { R2_ACCOUNT_ID: "c", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "meu-bucket" };

  assert.equal(getFileStorage(all)?.kind, "r2");
  assert.equal(getFileStorage({ ...all, NODE_ENV: "production" })?.kind, "r2");
  assert.equal(getFileStorage({ NODE_ENV: "development" })?.kind, "disk");
  assert.equal(getFileStorage({})?.kind, "disk");
  assert.equal(getFileStorage({ NODE_ENV: "production" }), null);
  assert.equal(getFileStorage({ NODE_ENV: "production", DOCUMENT_STORAGE_DIR: "/tmp/x" })?.kind, "disk");
  // A pasta explícita ganha do R2: os testes herdam as variáveis do .env e não podem gravar no bucket.
  assert.equal(getFileStorage({ ...all, DOCUMENT_STORAGE_DIR: "/tmp/x" })?.kind, "disk");
  assert.equal(getFileStorage({ ...all, DOCUMENT_STORAGE_DIR: "  " })?.kind, "r2");

  // Configuração pela metade é erro, não um silêncio: evitaria guardar num lugar e ler de outro.
  assert.throws(() => getFileStorage({ R2_ACCOUNT_ID: "c", R2_BUCKET: "meu-bucket" }), /faltam R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY/);
});

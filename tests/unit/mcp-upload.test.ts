import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { attachmentFormat } from "@/modules/mcp/application/file-kit";
import { ToolInputError } from "@/modules/mcp/application/tool-kit";
import { createUploadGrant, readUploadGrant, UPLOAD_GRANT_TTL_MS, type UploadGrant } from "@/modules/mcp/domain/upload-grant";
import { downloadChatFile, isChatFileUrl } from "@/modules/mcp/infrastructure/chat-file";

// Envio de arquivo pelo assistente (spec 146): o código de um envio e o download do anexo do chat.
const SECRET = "segredo-de-teste-com-mais-de-32-caracteres!!";
const grant: UploadGrant = { connectionId: "c1", userId: "u1", target: { kind: "pdf", planId: "p1", fileName: "D28.pdf" } };
const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("o código volta com o que autoriza, e só com a assinatura e dentro do prazo", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  const code = createUploadGrant(grant, SECRET, now);
  assert.deepEqual(readUploadGrant(code, SECRET, now), grant);
  assert.equal(readUploadGrant(code, SECRET, new Date(now.getTime() + UPLOAD_GRANT_TTL_MS)), null, "vencido");
  assert.equal(readUploadGrant(code, "outro segredo", now), null);

  const forged = Buffer.from(JSON.stringify({ v: 1, c: "c1", u: "u2", t: grant.target, e: now.getTime() + 1000 })).toString("base64url");
  assert.equal(readUploadGrant(`${forged}.${code.split(".")[1]}`, SECRET, now), null, "conteúdo trocado");
  for (const junk of ["", ".", "a.b", "a", `${code}.x`, "x".repeat(5000)]) {
    assert.equal(readUploadGrant(junk, SECRET, now), null);
  }
});

test("uma foto com a observação mais longa cabe no código", () => {
  const photo = { id: "0".repeat(36), checkInId: "0".repeat(36), takenOn: "2026-12-08", pose: "FRONT", fasted: true, notes: '"é€'.repeat(166) };
  const target = { kind: "foto" as const, replace: ["notes" as const], photo };
  const code = createUploadGrant({ ...grant, target }, SECRET);
  assert.deepEqual(readUploadGrant(code, SECRET)?.target, target);
});

test("só os arquivos do ChatGPT são baixados", () => {
  assert.ok(isChatFileUrl("https://files.oaiusercontent.com/file-1?sig=x"));
  assert.ok(isChatFileUrl("https://a.b.oaiusercontent.com/x"));
  assert.ok(isChatFileUrl("https://oaisdmntprbrazilsouth.blob.core.windows.net/files/x/raw?sig=x"), "o armazenamento da OpenAI no Azure");
  for (const address of [
    "http://files.oaiusercontent.com/x",
    "https://files.oaiusercontent.com:8443/x",
    "https://files.oaiusercontent.com@evil.test/x",
    "https://user:pass@files.oaiusercontent.com/x",
    "https://oaiusercontent.com.evil.test/x",
    "https://eviloaiusercontent.com/x",
    // Qualquer pessoa registra uma conta do Azure: só valem as regiões que a OpenAI usa.
    "https://blob.core.windows.net/x",
    "https://evil.blob.core.windows.net/x",
    "https://oaisdmntpr.blob.core.windows.net/x",
    "https://oaisdmntprevil.blob.core.windows.net/x",
    "https://oaisdmntprbrazilsouthx.blob.core.windows.net/x",
    "https://x.oaisdmntprbrazilsouth.blob.core.windows.net/x",
    "https://oaisdmntprbrazilsouth.blob.core.windows.net.evil.test/x",
    "http://oaisdmntprbrazilsouth.blob.core.windows.net/x",
    "https://127.0.0.1/x",
    "http://169.254.169.254/latest",
    "file:///etc/passwd",
    "chat_upload",
  ]) {
    assert.equal(isChatFileUrl(address), false, address);
  }
});

test("o download recusa redirecionamento, falha e arquivo grande, e devolve os bytes", async () => {
  const address = "https://files.oaiusercontent.com/x";
  let options: RequestInit | undefined;
  globalThis.fetch = async (_url, init) => {
    options = init;
    return new Response(new Uint8Array([1, 2, 3]));
  };
  assert.deepEqual([...(await downloadChatFile(address, 3))], [1, 2, 3]);
  assert.equal(options?.redirect, "error");
  await assert.rejects(downloadChatFile(address, 2), /passa de/);

  globalThis.fetch = async () => new Response("não", { status: 403 });
  await assert.rejects(downloadChatFile(address, 100), (error: Error) => error instanceof ToolInputError && /baixar o anexo/.test(error.message));
  globalThis.fetch = async () => {
    throw new TypeError("redirect");
  };
  await assert.rejects(downloadChatFile(address, 100), ToolInputError);

  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response();
  };
  await assert.rejects(downloadChatFile("https://evil.test/x", 100), ToolInputError);
  assert.equal(called, false, "nem chega a pedir");
});

test("o log diz como o anexo veio, sem o endereço", () => {
  const file = { download_url: "https://files.oaiusercontent.com/x", file_id: "file_1" };
  assert.equal(attachmentFormat(undefined), "ausente");
  assert.equal(attachmentFormat("file_1"), "texto");
  assert.equal(attachmentFormat({ ...file, mime_type: "image/jpeg" }), "recebido");
  assert.equal(attachmentFormat({ file_id: "file_1" }), "invalido");
  assert.equal(attachmentFormat([file]), "invalido");
});

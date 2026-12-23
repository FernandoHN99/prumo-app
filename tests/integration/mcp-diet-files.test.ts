import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";

import { PUT } from "@/app/api/mcp/arquivos/route";
import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { attachPlanFile, removePlanFile } from "@/modules/diet/application/diet-editing";
import { getFileStorage } from "@/modules/documents/application/file-storage";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";

// Spec 146 no banco: a foto e o PDF que o assistente envia, pelo anexo do chat e pelo envio direto, a troca, o PDF e o
// alimento apagados, e quem não pode. Arquivos numa pasta temporária; só num schema descartável.
const schema = databaseSchema(process.env.DATABASE_URL ?? "");
const isolated = schema !== "public" && schema === (process.env.DIET_TEST_SCHEMA ?? "teste");
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const ORIGIN = "https://prumo.example.test";
const alice = randomUUID();
const bob = randomUUID();
const client = randomUUID();
const connections = { [alice]: randomUUID(), [bob]: randomUUID() };
const CHECK_IN = randomUUID();
const PLAN = randomUUID();
// O host em que o ChatGPT entregou o anexo na produção (2026-12-23).
const FILE = { download_url: "https://oaisdmntprbrazilsouth.blob.core.windows.net/files/1/raw?sig=x", file_id: "file_1" };
const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const pdf = new TextEncoder().encode("%PDF-1.4 teste");
const realFetch = globalThis.fetch;
let folder = "";

before(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "prumo-fotos-"));
  process.env.DOCUMENT_STORAGE_DIR = folder;
  if (!isolated) return;
  await prisma.user.createMany({ data: [alice, bob].map((id) => ({ id, name: "teste", email: `${id}@example.test` })) });
  await prisma.moduleGrant.createMany({ data: [alice, bob].map((userId) => ({ userId, module: "DIET" as const })) });
  await prisma.mcpClient.create({ data: { id: client, name: "teste", redirectUris: [], fingerprint: randomUUID() } });
  const later = new Date(Date.now() + 3_600_000);
  await prisma.mcpConnection.createMany({
    data: [alice, bob].map((userId) => ({ id: connections[userId], userId, clientId: client, resource: `${ORIGIN}/api/mcp`, scope: "leitura escrita", accessTokenHash: randomUUID(), accessExpiresAt: later, refreshTokenHash: randomUUID(), refreshExpiresAt: later })),
  });
  await prisma.dietCheckIn.create({ data: { id: CHECK_IN, userId: alice, date: new Date("2026-12-08") } });
  await prisma.dietPlan.create({ data: { id: PLAN, userId: alice, label: "D26", normalizedLabel: "d26", kind: "PLAN", startDate: new Date("2026-12-08") } });
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

after(async () => {
  await rm(folder, { recursive: true, force: true });
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [alice, bob] } } });
  await prisma.mcpClient.deleteMany({ where: { id: client } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: [alice, bob] } } });
  await prisma.$disconnect();
});

const principal = (userId: string, scope = "leitura escrita"): McpPrincipal => ({ connectionId: connections[userId], userId, clientId: client, clientName: "teste", scope, origin: ORIGIN });

type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(userId: string, name: string, args: unknown, scope?: string) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, principal(userId, scope));
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  return { isError: result.isError === true, text: result.content[0].text, data: (result.isError ? {} : JSON.parse(result.content[0].text)) as Reply };
}

async function ok(userId: string, name: string, args: unknown) {
  const reply = await call(userId, name, args);
  assert.equal(reply.isError, false, reply.text);
  return reply.data;
}

const chatSends = (bytes: Uint8Array) => {
  globalThis.fetch = async () => new Response(bytes as BodyInit);
};

const put = async (authorization: string | null, bytes: Uint8Array) => {
  const response = await PUT(new Request(`${ORIGIN}/api/mcp/arquivos`, { method: "PUT", headers: authorization ? { authorization } : {}, body: bytes as BodyInit }));
  return { status: response.status, body: (await response.json()) as Reply };
};

const stored = async (id: string) => getFileStorage()!.get((await prisma.dietPhoto.findUniqueOrThrow({ where: { id } })).fileKey);

test("tools/list anuncia o arquivo no formato que o ChatGPT exige", { skip: !isolated }, async () => {
  const outcome = (await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/list" }, principal(alice))) as { body: { result: { tools: Reply[] } } };
  for (const name of ["enviar_foto_dieta", "enviar_pdf_dieta"]) {
    const tool = outcome.body.result.tools.find((entry) => entry.name === name)!;
    assert.deepEqual(tool._meta["openai/fileParams"], ["arquivo"]);
    const { type, properties, required } = tool.inputSchema.properties.arquivo;
    assert.deepEqual([type, Object.keys(properties).sort(), [...required].sort()], ["object", ["download_url", "file_id", "file_name", "mime_type"], ["download_url", "file_id"]]);
    assert.ok(!(tool.inputSchema.required ?? []).includes("arquivo"));
  }
  assert.ok(!("openai/fileParams" in outcome.body.result.tools.find((entry) => entry.name === "salvar_checkin")!._meta));
});

test("a foto anexada no chat entra no check-in, sem duplicar, e a mesma pose pede a troca", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  chatSends(png);
  const args = { requestId, checkInId: CHECK_IN, pose: "FRONT", fasted: true, arquivo: FILE };
  const sent = await ok(alice, "enviar_foto_dieta", args);
  assert.deepEqual([sent.id, sent.arquivo_recebido, sent.mensagem], [requestId, true, "Foto guardada."]);
  assert.ok(!/fileKey|users\//.test(JSON.stringify(sent)), "o caminho do arquivo não sai");
  await ok(alice, "enviar_foto_dieta", args);

  const row = await prisma.dietPhoto.findUniqueOrThrow({ where: { id: requestId } });
  assert.deepEqual([row.pose, row.takenOn.toISOString().slice(0, 10), row.fasted, row.contentType, row.checkInId], ["FRONT", "2026-12-08", true, "image/png", CHECK_IN]);
  assert.equal(await prisma.dietPhoto.count({ where: { userId: alice } }), 1);
  assert.deepEqual(await stored(requestId), png);

  assert.match((await call(alice, "enviar_foto_dieta", { ...args, requestId: randomUUID() })).text, new RegExp(`já tem uma foto nesta pose \\(id ${requestId}`));

  // Trocar o arquivo mantém os dados, e o arquivo antigo sai.
  const before = row.fileKey;
  chatSends(jpeg);
  assert.equal((await ok(alice, "enviar_foto_dieta", { id: requestId, arquivo: FILE })).mensagem, "Foto trocada.");
  const swapped = await prisma.dietPhoto.findUniqueOrThrow({ where: { id: requestId } });
  assert.deepEqual([swapped.pose, swapped.fasted, swapped.contentType], ["FRONT", true, "image/jpeg"]);
  assert.equal(await getFileStorage()!.get(before), null);
});

test("repetir o envio enquanto o primeiro corre não perde o arquivo", { skip: !isolated }, async () => {
  for (let round = 0; round < 5; round++) {
    const requestId = randomUUID();
    chatSends(png);
    const args = { requestId, checkInId: CHECK_IN, pose: "OTHER", arquivo: FILE };
    const replies = await Promise.all([1, 2, 3].map(() => call(alice, "enviar_foto_dieta", args)));
    assert.ok(replies.some((reply) => !reply.isError));
    assert.deepEqual(await stored(requestId), png);
    await prisma.dietPhoto.delete({ where: { id: requestId } });
  }
});

test("sem o anexo, nada é gravado e o envio direto guarda a foto", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  // Um cliente que manda um texto no lugar do anexo recebe os outros caminhos.
  const reply = await ok(alice, "enviar_foto_dieta", { requestId, checkInId: CHECK_IN, pose: "BACK", arquivo: "chat_upload" });
  assert.deepEqual([reply.ok, reply.arquivo_recebido, reply.envio_direto.endereco, reply.tela], [false, false, `${ORIGIN}/api/mcp/arquivos`, `${ORIGIN}/dieta/check-ins/${CHECK_IN}`]);
  assert.equal(await prisma.dietPhoto.count({ where: { id: requestId } }), 0);

  const code = reply.envio_direto.cabecalhos.Authorization as string;
  assert.equal((await put(null, jpeg)).status, 401);
  assert.equal((await put(`${code}x`, jpeg)).status, 401);
  assert.equal((await put(code, new TextEncoder().encode("<html>"))).status, 400, "não é imagem");
  assert.equal((await put(code, new Uint8Array(4 * 1024 * 1024 + 1))).status, 413);
  assert.equal(await prisma.dietPhoto.count({ where: { id: requestId } }), 0);

  const sent = await put(code, jpeg);
  assert.deepEqual([sent.status, sent.body.id], [200, requestId]);
  assert.deepEqual(await stored(requestId), jpeg);

  // Conexão revogada, ou sem a área: o código para de valer na hora.
  await prisma.moduleGrant.deleteMany({ where: { userId: alice, module: "DIET" } });
  assert.equal((await put(code, png)).status, 403);
  await prisma.moduleGrant.create({ data: { userId: alice, module: "DIET" } });
  await prisma.mcpConnection.update({ where: { id: connections[alice] }, data: { scope: "leitura" } });
  assert.equal((await put(code, png)).status, 401);
  await prisma.mcpConnection.update({ where: { id: connections[alice] }, data: { scope: "leitura escrita", revokedAt: new Date() } });
  assert.equal((await put(code, png)).status, 401);
  await prisma.mcpConnection.update({ where: { id: connections[alice] }, data: { revokedAt: null } });
  assert.deepEqual(await stored(requestId), jpeg);
});

test("trocar chega depois de a foto ser apagada: ela não volta", { skip: !isolated }, async () => {
  const id = randomUUID();
  chatSends(png);
  await ok(alice, "enviar_foto_dieta", { requestId: id, checkInId: CHECK_IN, pose: "OTHER", arquivo: FILE });
  const code = (await ok(alice, "enviar_foto_dieta", { id })).envio_direto.cabecalhos.Authorization;
  const { fileKey } = await prisma.dietPhoto.delete({ where: { id } });
  assert.equal((await put(code, jpeg)).status, 400);
  assert.equal(await prisma.dietPhoto.count({ where: { id } }), 0);
  await getFileStorage()!.delete(fileKey);
});

test("trocar o arquivo não desfaz o que o usuário corrigiu enquanto ele vinha", { skip: !isolated }, async () => {
  const id = randomUUID();
  chatSends(png);
  await ok(alice, "enviar_foto_dieta", { requestId: id, checkInId: CHECK_IN, pose: "OTHER", arquivo: FILE });
  const code = (await ok(alice, "enviar_foto_dieta", { id, fasted: true })).envio_direto.cabecalhos.Authorization;
  await prisma.dietPhoto.update({ where: { id }, data: { pose: "RIGHT", notes: "corrigida" } });
  assert.equal((await put(code, jpeg)).status, 200);
  const photo = await prisma.dietPhoto.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([photo.pose, photo.notes, photo.fasted, photo.contentType], ["RIGHT", "corrigida", true, "image/jpeg"]);
  await ok(alice, "apagar_da_dieta", { tipo: "foto", id, confirmacao: (await ok(alice, "apagar_da_dieta", { tipo: "foto", id })).codigo_de_confirmacao });
});

test("primeiros envios ao mesmo tempo: o registro aponta para os bytes de quem venceu", { skip: !isolated }, async () => {
  const files = [pdf, new TextEncoder().encode("%PDF-1.4 outro conteúdo"), new TextEncoder().encode("%PDF-1.4 terceiro, maior ainda")];
  for (let round = 0; round < 8; round++) {
    await Promise.allSettled(files.map((bytes) => runAsUser(alice, () => attachPlanFile(PLAN, bytes, `${bytes.length}.pdf`), { undo: false })));
    const plan = await prisma.dietPlan.findUniqueOrThrow({ where: { id: PLAN } });
    assert.equal((await getFileStorage()!.get(plan.fileKey!))?.length, plan.fileBytes);
    await assert.rejects(runAsUser(alice, () => removePlanFile(PLAN, "outro/caminho.pdf"), { undo: false }), /mudou/);
    await runAsUser(alice, () => removePlanFile(PLAN, plan.fileKey!), { undo: false });
  }
});

test("conexão revogada durante a transferência não grava", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  const args = { requestId, checkInId: CHECK_IN, pose: "OTHER" };
  const code = (await ok(alice, "enviar_foto_dieta", args)).envio_direto.cabecalhos.Authorization as string;
  const setRevoked = (revokedAt: Date | null) => prisma.mcpConnection.update({ where: { id: connections[alice] }, data: { revokedAt } });
  // O corpo só termina depois da revogação.
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      await setRevoked(new Date());
      controller.enqueue(jpeg);
      controller.close();
    },
  }, { highWaterMark: 0 });
  const response = await PUT(new Request(`${ORIGIN}/api/mcp/arquivos`, { method: "PUT", headers: { authorization: code }, body, duplex: "half" } as RequestInit));
  assert.equal(response.status, 401);
  await setRevoked(null);

  globalThis.fetch = async () => {
    await setRevoked(new Date());
    return new Response(png as BodyInit);
  };
  assert.match((await call(alice, "enviar_foto_dieta", { ...args, arquivo: FILE })).text, /não pode mais gravar/);
  await setRevoked(null);
  assert.equal(await prisma.dietPhoto.count({ where: { id: requestId } }), 0);
});

test("remover e guardar o PDF ao mesmo tempo nunca deixa a dieta sem o arquivo que ela aponta", { skip: !isolated }, async () => {
  const asAlice = <T,>(operation: () => Promise<T>) => runAsUser(alice, operation, { undo: false });
  for (let round = 0; round < 8; round++) {
    await asAlice(() => attachPlanFile(PLAN, pdf, "antes.pdf"));
    await Promise.allSettled([asAlice(() => removePlanFile(PLAN)), asAlice(() => attachPlanFile(PLAN, pdf, "depois.pdf")), asAlice(() => attachPlanFile(PLAN, pdf, "outro.pdf"))]);
    const { fileKey } = await prisma.dietPlan.findUniqueOrThrow({ where: { id: PLAN } });
    if (fileKey) {
      assert.deepEqual(await getFileStorage()!.get(fileKey), pdf);
      await asAlice(() => removePlanFile(PLAN));
    }
  }
});

test("o PDF entra pelos dois caminhos e sai sozinho, em duas etapas", { skip: !isolated }, async () => {
  assert.match((await call(alice, "apagar_da_dieta", { tipo: "pdf", id: PLAN })).text, /não tem PDF/);
  chatSends(png);
  assert.match((await call(alice, "enviar_pdf_dieta", { planId: PLAN, arquivo: FILE })).text, /Envie o PDF/);
  chatSends(pdf);
  await ok(alice, "enviar_pdf_dieta", { planId: PLAN, arquivo: FILE });
  let plan = await prisma.dietPlan.findUniqueOrThrow({ where: { id: PLAN } });
  assert.deepEqual([plan.fileName, plan.fileBytes], ["D26.pdf", pdf.length]);

  const reply = await ok(alice, "enviar_pdf_dieta", { planId: PLAN, nome: "Dieta 26.pdf" });
  assert.equal(reply.tela, `${ORIGIN}/dieta/check-ins/${CHECK_IN}`);
  assert.equal((await put(reply.envio_direto.cabecalhos.Authorization, pdf)).status, 200);
  plan = await prisma.dietPlan.findUniqueOrThrow({ where: { id: PLAN } });
  assert.equal(plan.fileName, "Dieta 26.pdf");

  const first = await ok(alice, "apagar_da_dieta", { tipo: "pdf", id: PLAN });
  assert.match(first.resumo.acao, /só o PDF/);
  // Um PDF trocado depois do resumo não sai com o código antigo.
  chatSends(pdf);
  await ok(alice, "enviar_pdf_dieta", { planId: PLAN, nome: "Dieta 26.pdf", arquivo: FILE });
  assert.match((await call(alice, "apagar_da_dieta", { tipo: "pdf", id: PLAN, confirmacao: first.codigo_de_confirmacao })).text, /mudou desde o resumo/);
  plan = await prisma.dietPlan.findUniqueOrThrow({ where: { id: PLAN } });
  const second = await ok(alice, "apagar_da_dieta", { tipo: "pdf", id: PLAN });
  await ok(alice, "apagar_da_dieta", { tipo: "pdf", id: PLAN, confirmacao: second.codigo_de_confirmacao });
  assert.equal(await getFileStorage()!.get(plan.fileKey!), null);
  plan = await prisma.dietPlan.findUniqueOrThrow({ where: { id: PLAN } });
  assert.deepEqual([plan.label, plan.fileKey, plan.fileName, plan.fileBytes], ["D26", null, null, null]);
});

test("um alimento só se apaga quando nenhuma dieta o usa", { skip: !isolated }, async () => {
  const food = randomUUID();
  await ok(alice, "salvar_alimento_dieta", { requestId: food, name: "Arroz cozido", source: "TACO", sourceCode: "3", sourceName: "Arroz", kcal: 128, proteinG: 2.5, carbsG: 28.1, fatG: 0.2 });
  const structure = (foods: unknown) => ({ dayTypes: [], meals: [{ name: "R1", items: [{ food: "Arroz", quantity: 100, unit: "G", foods }] }] });
  await ok(alice, "salvar_dieta", { id: PLAN, structure: structure([{ foodId: food, grams: 100 }]) });

  const confirm = async (userId: string) => (await ok(userId, "apagar_da_dieta", { tipo: "alimento", id: food })).codigo_de_confirmacao;
  assert.match((await call(alice, "apagar_da_dieta", { tipo: "alimento", id: food, confirmacao: await confirm(alice) })).text, /em uso \(D26\)/);
  assert.equal((await call(bob, "apagar_da_dieta", { tipo: "alimento", id: food })).isError, true);

  await ok(alice, "salvar_dieta", { id: PLAN, structure: structure(null) });
  await ok(alice, "apagar_da_dieta", { tipo: "alimento", id: food, confirmacao: await confirm(alice) });
  assert.equal(await prisma.dietFood.count({ where: { id: food } }), 0);
});

test("outra pessoa, só leitura ou pedido incompleto não enviam nada", { skip: !isolated }, async () => {
  const photo = await prisma.dietPhoto.findFirstOrThrow({ where: { userId: alice, pose: "FRONT" } });
  let downloads = 0;
  globalThis.fetch = async () => {
    downloads++;
    return new Response(png as BodyInit);
  };

  for (const [userId, name, args] of [
    [bob, "enviar_foto_dieta", { requestId: randomUUID(), checkInId: CHECK_IN, pose: "FRONT", arquivo: FILE }],
    [bob, "enviar_foto_dieta", { id: photo.id, arquivo: FILE }],
    [bob, "enviar_pdf_dieta", { planId: PLAN, arquivo: FILE }],
    [alice, "enviar_foto_dieta", { requestId: randomUUID(), pose: "LEFT", arquivo: FILE }],
    [alice, "enviar_foto_dieta", { requestId: randomUUID(), checkInId: CHECK_IN, arquivo: FILE }],
    [alice, "enviar_foto_dieta", { checkInId: CHECK_IN, pose: "LEFT", arquivo: FILE }],
    [alice, "enviar_foto_dieta", { requestId: randomUUID(), checkInId: CHECK_IN, pose: "LEFT", arquivo: { ...FILE, download_url: "https://127.0.0.1/x" } }],
  ] as const) {
    assert.equal((await call(userId, name, args)).isError, true, JSON.stringify(args));
  }
  assert.match((await call(alice, "enviar_foto_dieta", { id: photo.id }, "leitura")).text, /só tem permissão de leitura/);
  assert.equal(downloads, 0, "nada é baixado antes de o pedido valer");
  assert.equal((await prisma.dietPhoto.findUniqueOrThrow({ where: { id: photo.id } })).fileKey, photo.fileKey);

  // Um id de foto que já é de outra pessoa: não grava nem mexe na dela.
  const own = randomUUID();
  await ok(bob, "salvar_checkin", { requestId: own, date: "2026-12-08" });
  assert.equal((await call(bob, "enviar_foto_dieta", { requestId: photo.id, checkInId: own, pose: "LEFT", arquivo: FILE })).isError, true);
  assert.deepEqual(await stored(photo.id), jpeg);
});

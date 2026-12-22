import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";

import { PUT } from "@/app/api/mcp/arquivos/route";
import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { getFileStorage } from "@/modules/documents/application/file-storage";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";

import { timesheet } from "../support/timesheet";

// Spec 148 no banco: o PDF do holerite e a folha de horas pelo assistente, pelo anexo do chat e pelo envio direto. Só roda
// no schema descartável `teste`; os arquivos vão para uma pasta temporária.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const ORIGIN = "https://prumo.example.test";
const FILE = { download_url: "https://files.oaiusercontent.com/file-1?sig=x", file_id: "file_1", file_name: "arquivo" };
const rita = randomUUID();
const joao = randomUUID();
const semArea = randomUUID();
const users = [rita, joao, semArea];
const client = randomUUID();
const connections = Object.fromEntries(users.map((id) => [id, randomUUID()]));
const [march, april] = [randomUUID(), randomUUID()];
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4 ${text}`);
const realFetch = globalThis.fetch;
let folder = "";

before(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "prumo-holerites-"));
  process.env.DOCUMENT_STORAGE_DIR = folder;
  if (!isolated) return;
  await prisma.user.createMany({ data: users.map((id) => ({ id, name: "teste", email: `${id}@example.test` })) });
  await prisma.moduleGrant.createMany({ data: [rita, joao].map((userId) => ({ userId, module: "INCOME" as const })) });
  await prisma.mcpClient.create({ data: { id: client, name: "teste", redirectUris: [], fingerprint: randomUUID() } });
  const later = new Date(Date.now() + 3_600_000);
  await prisma.mcpConnection.createMany({
    data: users.map((userId) => ({ id: connections[userId], userId, clientId: client, resource: `${ORIGIN}/api/mcp`, scope: "leitura escrita", accessTokenHash: randomUUID(), accessExpiresAt: later, refreshTokenHash: randomUUID(), refreshExpiresAt: later })),
  });
  await prisma.incomeMonth.createMany({ data: [{ id: march, userId: rita, month: new Date("2026-03-01") }, { id: april, userId: rita, month: new Date("2026-04-01") }] });
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

after(async () => {
  await rm(folder, { recursive: true, force: true });
  delete process.env.DOCUMENT_STORAGE_DIR;
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.mcpClient.deleteMany({ where: { id: client } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: users } } });
  await prisma.$disconnect();
});

type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(userId: string, name: string, args: unknown, scope = "leitura escrita") {
  const principal: McpPrincipal = { connectionId: connections[userId], userId, clientId: client, clientName: "teste", scope, origin: ORIGIN };
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, principal);
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  return { isError: result.isError === true, text: result.content[0].text, data: (result.isError ? {} : JSON.parse(result.content[0].text)) as Reply };
}

async function ok(name: string, args: unknown) {
  const reply = await call(rita, name, args);
  assert.equal(reply.isError, false, `${name}: ${reply.text}`);
  return reply.data;
}

const chatSends = (bytes: Uint8Array) => {
  globalThis.fetch = async () => new Response(bytes as BodyInit);
};

async function put(upload: Reply, bytes: Uint8Array) {
  const response = await PUT(new Request(`${ORIGIN}/api/mcp/arquivos`, { method: "PUT", headers: upload.cabecalhos, body: bytes as BodyInit }));
  return { status: response.status, body: (await response.json()) as Reply };
}

const documents = (monthId: string) => prisma.incomeDocument.findMany({ where: { incomeMonthId: monthId }, orderBy: { createdAt: "asc" } });

test("PDF do holerite: o anexo entra no mês, uma vez só, e não passa para outro mês", { skip: !isolated }, async () => {
  chatSends(pdf("março"));
  const sent = await ok("enviar_pdf_holerite", { mesId: march, nome: "pasta/holerite-marco.pdf", arquivo: FILE });
  assert.equal(sent.arquivo_recebido, true);
  const [stored] = await documents(march);
  assert.deepEqual([stored.id, stored.name], [sent.documentoId, "holerite-marco.pdf"]);
  assert.deepEqual(await getFileStorage()!.get(stored.storageKey), pdf("março"));
  assert.doesNotMatch(JSON.stringify(sent), /storageKey|sha256|users\//);

  assert.match((await ok("enviar_pdf_holerite", { mesId: march, arquivo: FILE })).mensagem, /já estava no mês/);
  assert.match((await call(rita, "enviar_pdf_holerite", { mesId: april, arquivo: FILE })).text, /já está anexado a março/i);
  assert.deepEqual([(await documents(march)).length, (await documents(april)).length], [1, 0]);
});

test("PDF do holerite: envio direto, e o que não é PDF ou passa do limite é recusado", { skip: !isolated }, async () => {
  const asked = await ok("enviar_pdf_holerite", { mesId: april });
  assert.deepEqual([asked.nada_foi_alterado, asked.envio_direto.limite_mb, asked.tela], [true, 2, `${ORIGIN}/recebimentos`]);
  assert.equal((await put(asked.envio_direto, new TextEncoder().encode("texto"))).status, 400);
  assert.equal((await put(asked.envio_direto, new Uint8Array(Buffer.concat([pdf("grande"), Buffer.alloc(2 * 1024 * 1024)])))).status, 400);
  assert.equal((await documents(april)).length, 0);

  const sent = await put(asked.envio_direto, pdf("abril"));
  assert.deepEqual([sent.status, sent.body.documentoId], [200, (await documents(april))[0].id]);
  assert.equal(sent.body.mudancas.pdfsAnexados.incluidas.length, 1);
});

test("PDF do holerite: mês de outra pessoa, só leitura e área desligada não gravam nada", { skip: !isolated }, async () => {
  chatSends(pdf("intruso"));
  const files = (await readdir(folder, { recursive: true })).length;
  assert.match((await call(joao, "enviar_pdf_holerite", { mesId: march, arquivo: FILE })).text, /Mês não encontrado/);
  assert.match((await call(joao, "enviar_pdf_holerite", { mesId: march })).text, /Mês não encontrado/);
  assert.match((await call(semArea, "enviar_pdf_holerite", { mesId: march, arquivo: FILE })).text, /Área não disponível|não está ligada/);
  assert.match((await call(rita, "enviar_pdf_holerite", { mesId: march, arquivo: FILE }, "leitura")).text, /permissão de leitura/);

  // O mês apagado entre a autorização e o envio: recusado, sem deixar arquivo.
  const gone = randomUUID();
  await prisma.incomeMonth.create({ data: { id: gone, userId: rita, month: new Date("2026-05-01") } });
  const asked = await ok("enviar_pdf_holerite", { mesId: gone });
  await prisma.incomeMonth.delete({ where: { id: gone } });
  assert.equal((await put(asked.envio_direto, pdf("sumiu"))).status, 400);
  assert.equal((await readdir(folder, { recursive: true })).length, files);
});

// 22/06 a 21/07/2026: dias úteis de 8 h, com 2 h a mais no primeiro e sem horas no feriado de 09/07.
const HOURS = Array.from({ length: 30 }, (_, index) => ([5, 6].includes(index % 7) || index === 17 ? 0 : index === 0 ? 10 : 8));
const months = () => prisma.overtimeMonth.findMany({ where: { userId: rita }, orderBy: { month: "asc" }, include: { _count: { select: { days: true } } } });

test("folha de horas pelo anexo: o resumo não grava, e a segunda etapa exige o mesmo arquivo", { skip: !isolated }, async () => {
  const { data: sheet } = await timesheet("julho.xlsx", "2026-06-22", HOURS);
  chatSends(sheet);
  const preview = await ok("importar_folha_horas", { arquivo: FILE });
  assert.deepEqual([preview.confirmacao_necessaria, preview.resumo.meses_que_serao_gravados, preview.resumo.meses[0].horas_extras], [true, ["2026-07"], 2]);
  assert.equal((await months()).length, 0, "a primeira etapa não grava");
  const confirmacao = preview.codigo_de_confirmacao;

  // O endereço do anexo muda a cada chamada; o que vale é o conteúdo.
  const again = { ...FILE, download_url: "https://files.oaiusercontent.com/file-2?sig=y" };
  chatSends((await timesheet("julho.xlsx", "2026-06-22", HOURS.map((value, index) => (index === 1 ? 12 : value)))).data);
  assert.match((await call(rita, "importar_folha_horas", { arquivo: again, confirmacao })).text, /mudaram desde o resumo/);
  chatSends(sheet);
  assert.match((await call(rita, "importar_folha_horas", { arquivo: again, confirmacao, meses: ["2026-08"] })).text, /meses são outros/);
  assert.match((await call(joao, "importar_folha_horas", { arquivo: again, confirmacao })).text, /inválido ou vencido/);
  assert.match((await call(rita, "importar_folha_horas", { arquivo: again, confirmacao: `${confirmacao}x` })).text, /inválido ou vencido/);
  assert.equal((await months()).length, 0);

  assert.deepEqual((await ok("importar_folha_horas", { arquivo: again, confirmacao })).meses_gravados, ["2026-07"]);
  const [saved] = await months();
  assert.deepEqual([saved.weekdayHours.toNumber(), saved.source, saved._count.days], [2, "IMPORT", 30]);

  // Repetir a mesma confirmação não grava de novo: o estado gravado já é outro.
  assert.match((await call(rita, "importar_folha_horas", { arquivo: again, confirmacao })).text, /mudaram desde o resumo/);
  const same = await ok("importar_folha_horas", { arquivo: again });
  assert.deepEqual([same.confirmacao_necessaria, same.resumo.meses[0].situacao], [undefined, "igual ao gravado"]);
});

test("folha de horas pelo envio direto: avisa das horas digitadas à mão e recusa se elas mudarem", { skip: !isolated }, async () => {
  await prisma.overtimeMonth.updateMany({ where: { userId: rita }, data: { source: "MANUAL", weekdayHours: "5" } });
  const { data: sheet } = await timesheet("julho.xlsx", "2026-06-22", HOURS);
  const asked = await ok("importar_folha_horas", {});
  assert.deepEqual([asked.nada_foi_alterado, asked.envio_direto.limite_mb], [true, 3]);

  const preview = await put(asked.envio_direto, sheet);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.envio_direto.endereco, `${ORIGIN}/api/mcp/arquivos`);
  assert.deepEqual([preview.body.resumo.meses[0].gravado_hoje.horas_extras, preview.body.resumo.meses[0].horas_extras], [5, 2]);
  assert.match(preview.body.resumo.meses[0].atencao, /digitadas à mão/);
  assert.equal((await months())[0].weekdayHours.toNumber(), 5, "o primeiro envio não grava");

  await prisma.overtimeMonth.updateMany({ where: { userId: rita }, data: { weekdayHours: "6" } });
  assert.equal((await put(preview.body.envio_direto, sheet)).status, 400, "o gravado mudou desde o resumo");
  assert.equal((await months())[0].weekdayHours.toNumber(), 6);

  const fresh = await put(asked.envio_direto, sheet);
  const done = await put(fresh.body.envio_direto, sheet);
  assert.deepEqual([done.status, done.body.meses_gravados], [200, ["2026-07"]]);
  assert.equal((await months())[0].weekdayHours.toNumber(), 2);
});

test("folha de horas: a mesma soma dividida de outro jeito também invalida o resumo, e o que é do usuário fica", { skip: !isolated }, async () => {
  const { data: sheet } = await timesheet("julho.xlsx", "2026-06-22", HOURS);
  await prisma.overtimeMonth.updateMany({ where: { userId: rita }, data: { source: "MANUAL", weekdayHours: "5", saturdayHours: "0", compensatedHours: "4", note: "combinado" } });
  chatSends(sheet);
  const stale = await ok("importar_folha_horas", { arquivo: FILE });
  assert.deepEqual(stale.resumo.meses[0].compensadas_reduzidas, { de: 4, para: 2 });
  await prisma.overtimeMonth.updateMany({ where: { userId: rita }, data: { weekdayHours: "3", saturdayHours: "2" } });
  assert.match((await call(rita, "importar_folha_horas", { arquivo: FILE, confirmacao: stale.codigo_de_confirmacao })).text, /mudaram desde o resumo/);
  const [kept] = await months();
  assert.deepEqual([kept.weekdayHours.toNumber(), kept.saturdayHours.toNumber()], [3, 2]);

  const fresh = await ok("importar_folha_horas", { arquivo: FILE });
  const done = await ok("importar_folha_horas", { arquivo: FILE, confirmacao: fresh.codigo_de_confirmacao });
  assert.equal(done.mudancas.meses.alteradas.length, 1);
  const [saved] = await months();
  assert.deepEqual([saved.weekdayHours.toNumber(), saved.compensatedHours.toNumber(), saved.note], [2, 2, "combinado"]);
});

test("folha de horas: duas confirmações ao mesmo tempo gravam uma vez, sem erro interno", { skip: !isolated }, async () => {
  chatSends((await timesheet("agosto.xlsx", "2026-07-22", HOURS)).data);
  const { codigo_de_confirmacao: confirmacao, resumo } = await ok("importar_folha_horas", { arquivo: FILE });
  assert.deepEqual(resumo.meses_que_serao_gravados, ["2026-08"]);
  const replies = await Promise.all([1, 2].map(() => call(rita, "importar_folha_horas", { arquivo: FILE, confirmacao })));
  assert.equal(replies.filter((reply) => !reply.isError).length, 1);
  assert.match(replies.find((reply) => reply.isError)!.text, /mudaram desde o resumo/);
  assert.equal((await months()).length, 2);
});

test("o código de confirmação é da conexão e não se renova; conexão revogada e área desligada barram o envio direto", { skip: !isolated }, async () => {
  chatSends((await timesheet("setembro.xlsx", "2026-08-22", HOURS)).data);
  const { codigo_de_confirmacao: confirmacao } = await ok("importar_folha_horas", { arquivo: FILE });
  const own = connections[rita];
  connections[rita] = randomUUID();
  const elsewhere = await call(rita, "importar_folha_horas", { arquivo: FILE, confirmacao });
  connections[rita] = own;
  assert.match(elsewhere.text, /inválido ou vencido/);
  assert.ok(JSON.stringify((await ok("importar_folha_horas", { confirmacao })).envio_direto.cabecalhos).includes(confirmacao), "devolve o mesmo código, com o prazo dele");

  const [sheetUpload, pdfUpload] = [(await ok("importar_folha_horas", {})).envio_direto, (await ok("enviar_pdf_holerite", { mesId: april })).envio_direto];
  const count = (await documents(april)).length;
  const sheet = (await timesheet("setembro.xlsx", "2026-08-22", HOURS)).data;
  await prisma.moduleGrant.deleteMany({ where: { userId: rita, module: "INCOME" } });
  assert.deepEqual([(await put(sheetUpload, sheet)).status, (await put(pdfUpload, pdf("sem área"))).status], [403, 403]);
  await prisma.moduleGrant.create({ data: { userId: rita, module: "INCOME" } });
  await prisma.mcpConnection.update({ where: { id: own }, data: { revokedAt: new Date() } });
  for (const [upload, bytes] of [[sheetUpload, sheet], [pdfUpload, pdf("revogada")]] as const) assert.ok([401, 403].includes((await put(upload, bytes)).status));
  await prisma.mcpConnection.update({ where: { id: own }, data: { revokedAt: null } });
  assert.deepEqual([(await documents(april)).length, (await months()).length], [count, 2]);
});

test("folha de horas: arquivo que não é planilha, mês que não está nela, só leitura e área desligada", { skip: !isolated }, async () => {
  chatSends(pdf("não é planilha"));
  const broken = await ok("importar_folha_horas", { arquivo: FILE });
  assert.deepEqual([broken.confirmacao_necessaria, broken.resumo.meses.length, broken.resumo.erros.length], [undefined, 0, 1]);
  chatSends((await timesheet("julho.xlsx", "2026-06-22", HOURS)).data);
  assert.match((await call(rita, "importar_folha_horas", { arquivo: FILE, meses: ["2026-01"] })).text, /Nada a gravar em 2026-01/);
  assert.match((await call(rita, "importar_folha_horas", { arquivo: FILE }, "leitura")).text, /permissão de leitura/);
  assert.match((await call(semArea, "importar_folha_horas", {})).text, /Área não disponível|não está ligada/);
  assert.equal(await prisma.overtimeMonth.count({ where: { userId: { in: [joao, semArea] } } }), 0);
});

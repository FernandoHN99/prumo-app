import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { createConfirmationCode } from "@/modules/mcp/domain/confirmation";

// Spec 111, fase 2, no banco: as ferramentas de escrita de Gastos familiares pelas mesmas regras das telas,
// com a concessão da área, o isolamento entre contas, as duas etapas e o log sem valores. Só roda no schema
// descartável `teste` (pnpm db:test-schema create teste); em public é ignorado sem gravar nada. Os
// principais são montados direto (sem registrar clientes OAuth, que têm limite por hora).
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const alice = randomUUID();
const bob = randomUUID();
const carol = randomUUID(); // escopo de escrita, mas sem a concessão de Gastos familiares

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({
    data: [
      { id: alice, name: "Alice", email: `${alice}@example.test` },
      { id: bob, name: "Bob", email: `${bob}@example.test` },
      { id: carol, name: "Carol", email: `${carol}@example.test` },
    ],
  });
  await prisma.moduleGrant.createMany({
    data: [
      { userId: alice, module: "FAMILY_EXPENSES" },
      { userId: bob, module: "FAMILY_EXPENSES" },
    ],
  });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [alice, bob, carol] } } });
  await prisma.$disconnect();
});

const principalOf = (userId: string, scope: string): McpPrincipal => ({
  connectionId: randomUUID(),
  userId,
  clientId: randomUUID(),
  clientName: "teste",
  scope,
});
const writer = (userId: string) => principalOf(userId, "leitura escrita");

async function rpc(principal: McpPrincipal, method: string, params?: unknown) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method, params }, principal);
  assert.equal(outcome.status, 200);
  return (outcome as { body: { result?: Record<string, unknown>; error?: { code: number } } }).body;
}

/** A resposta de uma ferramenta, já em JSON: o formato varia por ferramenta, então o teste a lê por caminho. */
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(principal: McpPrincipal, name: string, args: unknown) {
  const body = await rpc(principal, "tools/call", { name, arguments: args });
  const result = body.result as { content: { text: string }[]; isError?: boolean };
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: result.isError ? null : (JSON.parse(text) as Reply) };
}

const FAMILY_TOOLS = [
  "criar_lancamento_familia",
  "editar_lancamento_familia",
  "editar_serie_familia",
  "apagar_lancamentos_familia",
  "quitar_lancamentos_familia",
  "reabrir_lancamento_familia",
  "criar_contato_familia",
  "renomear_contato_familia",
  "excluir_contato_familia",
];

const ENTRY = {
  competence: "2026-11",
  description: "Mercado do mês",
  direction: "RECEIVABLE",
  amount: "10.00",
  status: "PENDING",
  repeat: null,
};

/** Cria um lançamento (ou uma série) pela ferramenta e devolve a resposta. */
async function addEntry(userId: string, overrides: Record<string, unknown> = {}) {
  const outcome = await call(writer(userId), "criar_lancamento_familia", {
    ...ENTRY,
    contact: { newContactName: "Clara" },
    requestId: randomUUID(),
    ...overrides,
  });
  assert.equal(outcome.isError, false, outcome.text);
  return outcome;
}

const ledgerOf = async (userId: string) =>
  JSON.stringify({
    entries: await prisma.familyEntry.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    series: await prisma.familySeries.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    contacts: await prisma.familyContact.findMany({ where: { userId }, orderBy: { id: "asc" } }),
  });

test("tools/list: as de Gastos só aparecem com o escopo de escrita, anotadas e com esquema válido", { skip: !isolated }, async () => {
  const read = (await rpc(principalOf(alice, "leitura"), "tools/list")).result as { tools: { name: string }[] };
  assert.ok(!read.tools.some((tool) => FAMILY_TOOLS.includes(tool.name)));

  const write = (await rpc(writer(alice), "tools/list")).result as {
    tools: { name: string; inputSchema: Record<string, any>; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const family = write.tools.filter((tool) => FAMILY_TOOLS.includes(tool.name));
  assert.deepEqual(family.map((tool) => tool.name), FAMILY_TOOLS);

  for (const tool of family) {
    assert.equal(tool.annotations.readOnlyHint, false, tool.name);
    assert.equal(tool.inputSchema.type, "object", tool.name);
    assert.ok(!("$schema" in tool.inputSchema));
  }

  assert.deepEqual(
    family.filter((tool) => tool.annotations.destructiveHint).map((tool) => tool.name),
    ["apagar_lancamentos_familia", "excluir_contato_familia"],
  );
  // Quem confirma é o código: as ferramentas em duas etapas expõem o campo, as demais não.
  assert.ok("confirmacao" in family.find((tool) => tool.name === "apagar_lancamentos_familia")!.inputSchema.properties);
  assert.ok("confirmacao" in family.find((tool) => tool.name === "excluir_contato_familia")!.inputSchema.properties);
  assert.ok(!("confirmacao" in family.find((tool) => tool.name === "criar_lancamento_familia")!.inputSchema.properties));
});

test("conexão só de leitura não escreve em Gastos, nem pelo nome da ferramenta", { skip: !isolated }, async () => {
  const before = await ledgerOf(alice);
  const refused = await call(principalOf(alice, "leitura"), "criar_lancamento_familia", {
    ...ENTRY,
    contact: { newContactName: "Clara" },
    requestId: randomUUID(),
  });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /só tem permissão de leitura/);
  assert.equal((await call(principalOf(alice, "leitura"), "apagar_lancamentos_familia", { ids: [randomUUID()] })).isError, true);
  assert.equal(await ledgerOf(alice), before);
});

test("lançamento único e série: gravam pelas regras da tela, com o antes e o depois, e repetir o pedido não duplica", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  const created = await addEntry(alice, { description: "Spotify", amount: "825,00", requestId });
  assert.equal(created.data!.ok, true);
  assert.equal(created.data!.repetido, false);
  assert.equal("undoToken" in created.data!, false, "sem desfazer pelo MCP");
  const entry = created.data!.mudancas.lancamentos.incluidas[0];
  assert.equal(entry.id, requestId);
  assert.equal(entry.valorBrl, "825");
  assert.equal(entry.pessoa, "Clara");
  assert.equal(entry.competencia, "2026-11");
  assert.equal(entry.tipo, "RECEIVABLE");
  assert.equal(entry.situacao, "PENDING");
  assert.equal(created.data!.mudancas.pessoas.incluidas.length, 1);
  const stored = await prisma.familyEntry.findUniqueOrThrow({ where: { id: requestId } });
  assert.equal(stored.userId, alice);
  assert.equal(stored.amount.toString(), "825");

  const repeated = await call(writer(alice), "criar_lancamento_familia", {
    ...ENTRY,
    description: "Spotify",
    amount: "825,00",
    contact: { newContactName: "Clara" },
    requestId,
  });
  assert.equal(repeated.isError, false, repeated.text);
  assert.equal(repeated.data!.repetido, true);
  assert.equal(repeated.data!.mudancas, "nenhuma linha acompanhada mudou");
  assert.equal(await prisma.familyEntry.count({ where: { userId: alice, description: "Spotify" } }), 1);

  // Entradas que a tela recusa voltam recusadas, sem gravar.
  for (const patch of [{ amount: "-5" }, { amount: "0" }, { amount: "abc" }, { competence: "2026-13" }, { description: "  " }]) {
    const invalid = await call(writer(alice), "criar_lancamento_familia", { ...ENTRY, contact: { newContactName: "Clara" }, requestId: randomUUID(), ...patch });
    assert.equal(invalid.isError, true, JSON.stringify(patch));
    assert.match(invalid.text, /Argumentos inválidos/);
  }
  assert.equal(await prisma.familyEntry.count({ where: { userId: alice } }), 1);

  // Edição de um lançamento só: antes e depois.
  const edited = await call(writer(alice), "editar_lancamento_familia", {
    id: requestId,
    ...ENTRY,
    description: "Spotify família",
    amount: "900.50",
    contact: { contactId: entry.pessoaId },
  });
  assert.equal(edited.isError, false, edited.text);
  const change = edited.data!.mudancas.lancamentos.alteradas[0];
  assert.equal(change.antes.valorBrl, "825");
  assert.equal(change.depois.valorBrl, "900.5");
  assert.equal(change.depois.descricao, "Spotify família");

  // Série: todas as competências já na criação, uma por mês, todas pendentes.
  const seriesId = randomUUID();
  const series = await addEntry(alice, { description: "Notebook", amount: "100.00", contact: { contactId: entry.pessoaId }, repeat: { kind: "INSTALLMENTS", count: 3 }, requestId: seriesId });
  assert.equal(series.data!.criados, 3);
  assert.equal(series.data!.mudancas.lancamentos.incluidas.length, 3);
  assert.equal(series.data!.mudancas.series.incluidas.length, 1);
  assert.deepEqual(
    series.data!.mudancas.lancamentos.incluidas.map((row: Reply) => [row.parcela, row.competencia]),
    [[1, "2026-11"], [2, "2026-12"], [3, "2027-01"]],
  );
  assert.equal(series.data!.mudancas.pessoas, undefined, "a pessoa já existia");
  const members = series.data!.mudancas.lancamentos.incluidas.map((row: Reply) => row.id as string);

  // Acertar e reabrir: lote atômico e a mensagem da tela quando não dá.
  const settled = await call(writer(alice), "quitar_lancamentos_familia", { ids: [members[0]] });
  assert.equal(settled.isError, false, settled.text);
  assert.equal(settled.data!.mudancas.lancamentos.alteradas[0].antes.situacao, "PENDING");
  assert.equal(settled.data!.mudancas.lancamentos.alteradas[0].depois.situacao, "SETTLED");
  const again = await call(writer(alice), "quitar_lancamentos_familia", { ids: [members[0], members[1]] });
  assert.equal(again.isError, true);
  assert.match(again.text, /já estava acertado/);
  assert.equal((await prisma.familyEntry.findUniqueOrThrow({ where: { id: members[1] } })).status, "PENDING", "lote atômico: nada mudou");

  // Editar a série: pendentes mudam, acertados ficam; a regra do mês inicial vem da camada do app.
  const edit = {
    seriesId,
    competence: "2026-11",
    description: "Notebook novo",
    contact: { contactId: entry.pessoaId },
    direction: "RECEIVABLE",
    amount: "120.00",
    kind: "INSTALLMENTS",
    count: 4,
  };
  const updated = await call(writer(alice), "editar_serie_familia", edit);
  assert.equal(updated.isError, false, updated.text);
  assert.equal(updated.data!.pendentesAtualizados, 2);
  assert.equal(updated.data!.novos, 1);
  assert.equal(updated.data!.excluidos, 0);
  assert.equal(updated.data!.mudancas.lancamentos.incluidas.length, 1);
  assert.equal(updated.data!.mudancas.series.alteradas[0].antes.quantidade, 3);
  assert.equal(updated.data!.mudancas.series.alteradas[0].depois.quantidade, 4);
  assert.equal((await prisma.familyEntry.findUniqueOrThrow({ where: { id: members[0] } })).amount.toString(), "100", "o acertado não muda");
  assert.equal((await prisma.familyEntry.findUniqueOrThrow({ where: { id: members[1] } })).amount.toString(), "120");

  const moved = await call(writer(alice), "editar_serie_familia", { ...edit, competence: "2027-02" });
  assert.equal(moved.isError, true, "o mês inicial só muda sem acertados");
  assert.equal((await prisma.familySeries.findUniqueOrThrow({ where: { id: seriesId } })).count, 4);

  const reopened = await call(writer(alice), "reabrir_lancamento_familia", { id: members[0] });
  assert.equal(reopened.isError, false, reopened.text);
  assert.equal(reopened.data!.mudancas.lancamentos.alteradas[0].depois.situacao, "PENDING");
  assert.equal((await call(writer(alice), "reabrir_lancamento_familia", { id: members[0] })).isError, true, "já pendente");
});

test("pessoas: incluir (sem duplicar o nome), renomear (nome único) e a lista inteira no antes e depois", { skip: !isolated }, async () => {
  const added = await call(writer(alice), "criar_contato_familia", { name: "  Tia   Marta " });
  assert.equal(added.isError, false, added.text);
  assert.equal(added.data!.mensagem, "Pessoa incluída.");
  assert.equal(added.data!.mudancas.pessoas.incluidas[0].nome, "Tia Marta");
  const contactId = added.data!.pessoaId as string;

  const repeated = await call(writer(alice), "criar_contato_familia", { name: "tia marta" });
  assert.equal(repeated.isError, false, repeated.text);
  assert.match(repeated.data!.mensagem, /já existia/);
  assert.equal(repeated.data!.pessoaId, contactId);
  assert.equal(await prisma.familyContact.count({ where: { userId: alice, normalizedName: "tia marta" } }), 1);

  const clash = await call(writer(alice), "renomear_contato_familia", { id: contactId, name: "Clara" });
  assert.equal(clash.isError, true);
  assert.match(clash.text, /Já existe uma pessoa chamada Clara/);

  const renamed = await call(writer(alice), "renomear_contato_familia", { id: contactId, name: "Tia Marta Souza" });
  assert.equal(renamed.isError, false, renamed.text);
  assert.equal(renamed.data!.mudancas.pessoas.alteradas[0].antes.nome, "Tia Marta");
  assert.equal(renamed.data!.mudancas.pessoas.alteradas[0].depois.nome, "Tia Marta Souza");
});

test("duas etapas ao apagar lançamentos: sem código nada some, e o código só vale para os mesmos argumentos", { skip: !isolated }, async () => {
  const contact = await prisma.familyContact.create({ data: { userId: alice, name: "Beto", normalizedName: "beto" } });
  const rows = await Promise.all(
    [["A pagar luz", "PAYABLE", "30.00"], ["Cinema", "RECEIVABLE", "20.00"], ["Outro", "RECEIVABLE", "5.00"]].map(([description, direction, amount]) =>
      prisma.familyEntry.create({
        data: { userId: alice, contactId: contact.id, competence: new Date("2026-11-01"), description, direction: direction as "PAYABLE", amount },
      }),
    ),
  );
  const [first, second, third] = rows.map((row) => row.id);
  const args = { ids: [first, second] };

  const preview = await call(writer(alice), "apagar_lancamentos_familia", args);
  assert.equal(preview.isError, false, preview.text);
  assert.equal(preview.data!.confirmacao_necessaria, true);
  assert.equal(preview.data!.nada_foi_alterado, true);
  assert.equal(preview.data!.resumo.quantidade, 2);
  assert.equal(preview.data!.resumo.totalQueOUsuarioDeveBrl, "30.00");
  assert.equal(preview.data!.resumo.totalQueDevemAoUsuarioBrl, "20.00");
  assert.equal(await prisma.familyEntry.count({ where: { id: { in: rows.map((row) => row.id) } } }), 3, "a primeira etapa não grava");
  const code = preview.data!.codigo_de_confirmacao as string;

  // Outros argumentos, outra ferramenta, outro usuário, adulterado ou inventado: recusados e nada some.
  const wrongArgs = await call(writer(alice), "apagar_lancamentos_familia", { ids: [first, third], confirmacao: code });
  assert.equal(wrongArgs.isError, true);
  assert.match(wrongArgs.text, /Código de confirmação inválido/);
  assert.equal((await call(writer(alice), "excluir_contato_familia", { id: contact.id, confirmacao: code })).isError, true);
  assert.equal((await call(writer(bob), "apagar_lancamentos_familia", { ...args, confirmacao: code })).isError, true);
  assert.equal((await call(writer(alice), "apagar_lancamentos_familia", { ...args, confirmacao: `${code}x` })).isError, true);
  assert.equal((await call(writer(alice), "apagar_lancamentos_familia", { ...args, confirmacao: "inventado" })).isError, true);
  assert.equal(await prisma.familyEntry.count({ where: { id: { in: rows.map((row) => row.id) } } }), 3, "nada foi apagado");

  // Pedidos mal formados: nem a primeira etapa devolve código.
  assert.match((await call(writer(alice), "apagar_lancamentos_familia", {})).text, /Argumentos inválidos/);
  assert.match((await call(writer(alice), "apagar_lancamentos_familia", { ids: [first], seriesId: randomUUID() })).text, /Argumentos inválidos/);
  assert.match((await call(writer(alice), "apagar_lancamentos_familia", { ids: [first, randomUUID()] })).text, /não foi encontrado/);

  const done = await call(writer(alice), "apagar_lancamentos_familia", { ...args, confirmacao: code });
  assert.equal(done.isError, false, done.text);
  assert.equal(done.data!.mudancas.lancamentos.removidas.length, 2);
  assert.equal(await prisma.familyEntry.count({ where: { id: { in: [first, second] } } }), 0);
  assert.equal(await prisma.familyEntry.count({ where: { id: third } }), 1, "só o que o resumo mostrou");
});

test("apagar a série pelo id remove só os pendentes; o acertado fica, e a série some quando esvazia", { skip: !isolated }, async () => {
  const seriesId = randomUUID();
  const created = await addEntry(alice, { description: "Geladeira", contact: { newContactName: "Loja" }, repeat: { kind: "MONTHLY", count: 3 }, requestId: seriesId });
  const [one, two, three] = created.data!.mudancas.lancamentos.incluidas.map((row: Reply) => row.id as string);
  assert.equal((await call(writer(alice), "quitar_lancamentos_familia", { ids: [one] })).isError, false);

  const preview = await call(writer(alice), "apagar_lancamentos_familia", { seriesId });
  assert.equal(preview.data!.resumo.quantidade, 2);
  assert.equal(preview.data!.resumo.ficamNaSerie, 1);
  const removed = await call(writer(alice), "apagar_lancamentos_familia", { seriesId, confirmacao: preview.data!.codigo_de_confirmacao });
  assert.equal(removed.isError, false, removed.text);
  assert.deepEqual(removed.data!.mudancas.lancamentos.removidas.map((row: Reply) => row.id).sort(), [two, three].sort());
  assert.equal(removed.data!.mudancas.series, undefined, "a série ainda tem o acertado");
  assert.equal(await prisma.familyEntry.count({ where: { seriesId } }), 1);
  assert.equal(await prisma.familySeries.count({ where: { id: seriesId } }), 1);

  // Sem pendentes não há o que apagar pela série.
  const nothing = await call(writer(alice), "apagar_lancamentos_familia", { seriesId });
  assert.equal(nothing.isError, true);
  assert.match(nothing.text, /não tem lançamentos pendentes/);

  // Apagar o último pelo id esvazia a série, que sai junto.
  const last = await call(writer(alice), "apagar_lancamentos_familia", { ids: [one] });
  const finished = await call(writer(alice), "apagar_lancamentos_familia", { ids: [one], confirmacao: last.data!.codigo_de_confirmacao });
  assert.equal(finished.isError, false, finished.text);
  assert.equal(finished.data!.mudancas.series.removidas.length, 1);
  assert.equal(await prisma.familySeries.count({ where: { id: seriesId } }), 0);
});

test("apagar uma parcela de uma série que continua existindo não dá a série como removida", { skip: !isolated }, async () => {
  const seriesId = randomUUID();
  const created = await addEntry(alice, { description: "Sofá", contact: { newContactName: "Loja do sofá" }, repeat: { kind: "INSTALLMENTS", count: 3 }, requestId: seriesId });
  const [first, second, third] = created.data!.mudancas.lancamentos.incluidas.map((row: Reply) => row.id as string);

  const preview = await call(writer(alice), "apagar_lancamentos_familia", { ids: [first] });
  const removed = await call(writer(alice), "apagar_lancamentos_familia", { ids: [first], confirmacao: preview.data!.codigo_de_confirmacao });
  assert.equal(removed.isError, false, removed.text);
  assert.equal(removed.data!.mudancas.lancamentos.removidas.length, 1);
  assert.equal(removed.data!.mudancas.series, undefined, "a série continua com as outras parcelas");
  assert.equal(await prisma.familySeries.count({ where: { id: seriesId } }), 1);
  assert.equal(await prisma.familyEntry.count({ where: { seriesId } }), 2);

  // Só ao apagar as que sobram é que a série some, e então o recibo diz isso.
  const rest = await call(writer(alice), "apagar_lancamentos_familia", { ids: [second, third] });
  const gone = await call(writer(alice), "apagar_lancamentos_familia", { ids: [second, third], confirmacao: rest.data!.codigo_de_confirmacao });
  assert.equal(gone.isError, false, gone.text);
  assert.equal(gone.data!.mudancas.series.removidas.length, 1);
  assert.equal(await prisma.familySeries.count({ where: { id: seriesId } }), 0);
});

test("apagar é limitado a 100 lançamentos por chamada, para o recibo vir completo; em lotes funciona", { skip: !isolated }, async () => {
  const seriesId = randomUUID();
  const big = await addEntry(alice, { description: "Casa", repeat: { kind: "INSTALLMENTS", count: 120 }, requestId: seriesId });
  assert.equal(big.data!.criados, 120);
  const ids = (await prisma.familyEntry.findMany({ where: { seriesId }, orderBy: { installment: "asc" } })).map((row) => row.id);

  // Pela série (120 pendentes) e por 101 ids: recusado já na primeira etapa, sem código e sem apagar nada.
  for (const args of [{ seriesId }, { ids: ids.slice(0, 101) }]) {
    const refused = await call(writer(alice), "apagar_lancamentos_familia", args);
    assert.equal(refused.isError, true);
    assert.match(refused.text, /máximo por chamada é 100/);
  }
  assert.equal(await prisma.familyEntry.count({ where: { seriesId } }), 120);

  // 100 por vez: o recibo vem completo (sem 'omitidas') e a série continua com as 20 restantes.
  const batch = { ids: ids.slice(0, 100) };
  const preview = await call(writer(alice), "apagar_lancamentos_familia", batch);
  assert.equal(preview.isError, false, preview.text);
  const done = await call(writer(alice), "apagar_lancamentos_familia", { ...batch, confirmacao: preview.data!.codigo_de_confirmacao });
  assert.equal(done.isError, false, done.text);
  assert.equal(done.data!.mudancas.lancamentos.removidas.length, 100);
  assert.equal(done.data!.mudancas.lancamentos.omitidas, undefined, "nada ficou de fora do recibo");
  assert.equal(done.data!.mudancas.series, undefined);
  assert.equal(await prisma.familyEntry.count({ where: { seriesId } }), 20);
  assert.equal((await call(writer(alice), "apagar_lancamentos_familia", { seriesId })).isError, false, "20 pendentes cabem");

  // O limite vale de novo na segunda etapa: a série pode ter crescido depois do resumo e do código.
  const small = randomUUID();
  const edit = {
    seriesId: small,
    competence: "2026-11",
    description: "Carro",
    contact: { newContactName: "Concessionária" },
    direction: "RECEIVABLE",
    amount: "50.00",
    kind: "MONTHLY",
    count: 5,
  };
  await addEntry(alice, { description: "Carro", contact: { newContactName: "Concessionária" }, amount: "50.00", repeat: { kind: "MONTHLY", count: 5 }, requestId: small });
  const early = await call(writer(alice), "apagar_lancamentos_familia", { seriesId: small });
  assert.equal(early.isError, false, early.text);
  assert.equal((await call(writer(alice), "editar_serie_familia", { ...edit, count: 120 })).isError, false);
  const late = await call(writer(alice), "apagar_lancamentos_familia", { seriesId: small, confirmacao: early.data!.codigo_de_confirmacao });
  assert.equal(late.isError, true);
  assert.match(late.text, /máximo por chamada é 100/);
  assert.equal(await prisma.familyEntry.count({ where: { seriesId: small } }), 120, "nada foi apagado");
});

test("excluir pessoa: duas etapas, recusada com lançamentos, e o código não serve a outro usuário nem a outra pessoa", { skip: !isolated }, async () => {
  const busy = await addEntry(alice, { contact: { newContactName: "Com lançamentos" } });
  const busyId = busy.data!.mudancas.pessoas.incluidas[0].id as string;
  const blocked = await call(writer(alice), "excluir_contato_familia", { id: busyId });
  assert.equal(blocked.isError, true);
  assert.match(blocked.text, /apague ou mude a pessoa/);
  assert.equal(await prisma.familyContact.count({ where: { id: busyId } }), 1);

  const idle = await prisma.familyContact.create({ data: { userId: alice, name: "Sem lançamentos", normalizedName: "sem lancamentos" } });
  const other = await prisma.familyContact.create({ data: { userId: alice, name: "Outra sem lançamentos", normalizedName: "outra sem lancamentos" } });
  const preview = await call(writer(alice), "excluir_contato_familia", { id: idle.id });
  assert.equal(preview.data!.confirmacao_necessaria, true);
  assert.equal(preview.data!.resumo.pessoa.nome, "Sem lançamentos");
  assert.equal(await prisma.familyContact.count({ where: { id: idle.id } }), 1, "a primeira etapa não grava");
  const code = preview.data!.codigo_de_confirmacao as string;

  assert.equal((await call(writer(alice), "excluir_contato_familia", { id: other.id, confirmacao: code })).isError, true, "outros argumentos");
  assert.equal((await call(writer(bob), "excluir_contato_familia", { id: idle.id, confirmacao: code })).isError, true, "outro usuário");
  assert.equal(await prisma.familyContact.count({ where: { id: { in: [idle.id, other.id] } } }), 2);

  const done = await call(writer(alice), "excluir_contato_familia", { id: idle.id, confirmacao: code });
  assert.equal(done.isError, false, done.text);
  assert.equal(done.data!.mudancas.pessoas.removidas.length, 1);
  assert.equal(await prisma.familyContact.count({ where: { id: idle.id } }), 0);
  assert.equal(await prisma.familyContact.count({ where: { id: other.id } }), 1);
});

test("sem a concessão da área, nenhuma ferramenta de Gastos grava nem lê, inclusive a primeira etapa", { skip: !isolated }, async () => {
  const mine = await addEntry(alice, { contact: { newContactName: "Da Alice" } });
  const entryId = mine.data!.mudancas.lancamentos.incluidas[0].id as string;
  const contactId = mine.data!.mudancas.pessoas.incluidas[0].id as string;
  const before = await ledgerOf(alice);
  // Um código válido para a Carol (como se a concessão tivesse sido retirada entre as duas etapas): a
  // segunda etapa confere a concessão de novo, então ainda assim nada é apagado.
  const signed = (tool: string, args: unknown) => createConfirmationCode({ userId: carol, tool, args }, process.env.BETTER_AUTH_SECRET);
  const attempts: [string, unknown][] = [
    ["criar_lancamento_familia", { ...ENTRY, contact: { newContactName: "Intrusa" }, requestId: randomUUID() }],
    ["editar_lancamento_familia", { id: entryId, ...ENTRY, contact: { contactId } }],
    ["editar_serie_familia", { seriesId: randomUUID(), ...ENTRY, contact: { contactId }, kind: "MONTHLY", count: 2 }],
    ["apagar_lancamentos_familia", { ids: [entryId] }],
    ["apagar_lancamentos_familia", { ids: [entryId], confirmacao: signed("apagar_lancamentos_familia", { ids: [entryId] }) }],
    ["quitar_lancamentos_familia", { ids: [entryId] }],
    ["reabrir_lancamento_familia", { id: entryId }],
    ["criar_contato_familia", { name: "Intrusa" }],
    ["renomear_contato_familia", { id: contactId, name: "Intrusa" }],
    ["excluir_contato_familia", { id: contactId }],
    ["excluir_contato_familia", { id: contactId, confirmacao: signed("excluir_contato_familia", { id: contactId }) }],
  ];

  for (const [name, args] of attempts) {
    const outcome = await call(writer(carol), name, args);
    assert.equal(outcome.isError, true, name);
    assert.match(outcome.text, /Área não disponível/, name);
  }

  assert.equal(await prisma.familyEntry.count({ where: { userId: carol } }), 0);
  assert.equal(await prisma.familyContact.count({ where: { userId: carol } }), 0);
  assert.equal(await ledgerOf(alice), before);
});

test("isolamento: outra conta com a área não alcança lançamentos, séries nem pessoas da Alice", { skip: !isolated }, async () => {
  const seriesId = randomUUID();
  const created = await addEntry(alice, { description: "Da Alice", contact: { newContactName: "Alice contato" }, repeat: { kind: "MONTHLY", count: 2 }, requestId: seriesId });
  const [first, second] = created.data!.mudancas.lancamentos.incluidas.map((row: Reply) => row.id as string);
  const contactId = created.data!.mudancas.pessoas.incluidas[0].id as string;
  assert.equal((await call(writer(alice), "quitar_lancamentos_familia", { ids: [first] })).isError, false);
  const before = await ledgerOf(alice);
  const bobBefore = await ledgerOf(bob);

  const attempts: [string, unknown][] = [
    ["editar_lancamento_familia", { id: second, ...ENTRY, contact: { newContactName: "Bob contato" } }],
    ["editar_serie_familia", { seriesId, ...ENTRY, contact: { newContactName: "Bob contato" }, kind: "MONTHLY", count: 3 }],
    ["quitar_lancamentos_familia", { ids: [second] }],
    ["reabrir_lancamento_familia", { id: first }],
    ["apagar_lancamentos_familia", { ids: [first, second] }],
    ["apagar_lancamentos_familia", { seriesId }],
    ["renomear_contato_familia", { id: contactId, name: "Renomeada por Bob" }],
    ["excluir_contato_familia", { id: contactId }],
    ["criar_lancamento_familia", { ...ENTRY, contact: { contactId }, requestId: randomUUID() }],
  ];

  for (const [name, args] of attempts) {
    const outcome = await call(writer(bob), name, args);
    assert.equal(outcome.isError, true, name);
    assert.equal(outcome.data, null, name);
    assert.doesNotMatch(outcome.text, /Da Alice|Alice contato/, `${name} não revela dados da outra conta`);
  }

  // Reusar o id de um lançamento alheio como requestId também não toca no original (e não vaza o que existe).
  const originalError = console.error;
  console.error = () => {};
  try {
    const collision = await call(writer(bob), "criar_lancamento_familia", { ...ENTRY, contact: { newContactName: "Bob contato" }, requestId: second });
    assert.equal(collision.isError, true);
  } finally {
    console.error = originalError;
  }

  assert.equal(await ledgerOf(alice), before, "nada mudou nos dados da Alice");
  assert.equal(await ledgerOf(bob), bobBefore, "nada foi criado para o Bob");
});

test("uma série grande grava inteira e o antes e depois é cortado em 100 linhas, com o aviso do que ficou de fora", { skip: !isolated }, async () => {
  const seriesId = randomUUID();
  const big = await addEntry(alice, { description: "Financiamento", repeat: { kind: "INSTALLMENTS", count: 120 }, requestId: seriesId });
  assert.equal(big.data!.criados, 120);
  assert.equal(big.data!.mudancas.lancamentos.incluidas.length, 100);
  assert.equal(big.data!.mudancas.lancamentos.omitidas.incluidas, 20);
  assert.equal(await prisma.familyEntry.count({ where: { seriesId } }), 120);
});

test("o log de auditoria de Gastos traz a ferramenta e o resultado, nunca valores nem nomes", { skip: !isolated }, async () => {
  const lines: string[] = [];
  const originalInfo = console.info;
  console.info = (...parts: unknown[]) => void lines.push(parts.join(" "));

  try {
    const created = await addEntry(alice, { description: "Descrição-secreta-XYZ", amount: "7777.77", contact: { newContactName: "Pessoa-secreta-XYZ" } });
    const id = created.data!.mudancas.lancamentos.incluidas[0].id as string;
    const preview = await call(writer(alice), "apagar_lancamentos_familia", { ids: [id] });
    await call(writer(alice), "apagar_lancamentos_familia", { ids: [id], confirmacao: preview.data!.codigo_de_confirmacao });
    await call(writer(carol), "criar_contato_familia", { name: "Pessoa-secreta-XYZ" });
  } finally {
    console.info = originalInfo;
  }

  const audit = lines.filter((line) => line.includes('"evento":"mcp"'));
  assert.ok(audit.length >= 4);
  assert.ok(audit.every((line) => line.includes('"acesso":"escrita"')));
  assert.ok(audit.every((line) => !/secreta|7777|XYZ/.test(line)), "o log não traz valores");
  assert.ok(audit.some((line) => line.includes('"etapa":"previa"')));
  assert.ok(audit.some((line) => line.includes('"etapa":"execucao"')));
  assert.ok(audit.some((line) => line.includes('"erro":"pedido"')), "a recusa por falta de concessão também fica no log");
});

import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { createConfirmationCode } from "@/modules/mcp/domain/confirmation";

// Spec 111, fase 3, no banco: as ferramentas de escrita de Recebimentos e horas extras pelas mesmas regras
// das telas, com a concessão da área, o isolamento entre contas, as duas etapas, os PDFs anexados e o log
// sem valores. Só roda no schema descartável `teste` (pnpm db:test-schema create teste); em public é
// ignorado sem gravar nada. Os principais são montados direto (sem registrar clientes OAuth, que têm
// limite por hora) e os PDFs vão para uma pasta temporária, nunca para o armazenamento de verdade.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const alice = randomUUID();
const bob = randomUUID();
const carol = randomUUID(); // escopo de escrita, mas sem a concessão de Recebimentos
let storageRoot = "";

before(async () => {
  if (!isolated) return;
  storageRoot = await mkdtemp(path.join(tmpdir(), "mcp-recebimentos-"));
  process.env.DOCUMENT_STORAGE_DIR = storageRoot;
  await prisma.user.createMany({
    data: [
      { id: alice, name: "Alice", email: `${alice}@example.test` },
      { id: bob, name: "Bob", email: `${bob}@example.test` },
      { id: carol, name: "Carol", email: `${carol}@example.test` },
    ],
  });
  await prisma.moduleGrant.createMany({
    data: [
      { userId: alice, module: "INCOME" },
      { userId: bob, module: "INCOME" },
    ],
  });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [alice, bob, carol] } } });
  await prisma.$disconnect();
  delete process.env.DOCUMENT_STORAGE_DIR;
  await rm(storageRoot, { recursive: true, force: true });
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

const INCOME_TOOLS = [
  "salvar_mes_recebimento",
  "apagar_mes_recebimento",
  "salvar_holerite_detalhado",
  "apagar_holerite_detalhado",
  "salvar_hora_extra",
  "apagar_horas_extras_mes",
  "salvar_regras_horas_extras",
  "corrigir_dias_folha",
  "apagar_pdf_holerite",
];

const payslip = (month: string, overrides: Record<string, unknown> = {}) => ({
  kind: "SALARY",
  label: null,
  employer: "Empresa Teste",
  startsOn: `${month}-01`,
  endsOn: `${month}-28`,
  gross: "8500.00",
  net: "6200,50",
  prorated: false,
  taxable: true,
  ...overrides,
});

const monthArgs = (month: string, overrides: Record<string, unknown> = {}) => ({
  month,
  cardSpend: "1500,00",
  pixSpend: "",
  mealVoucherSpend: "-50",
  payslips: [payslip(month)],
  entries: [{ kind: "MEAL_VOUCHER", label: null, amount: "600.00" }],
  overtime: null,
  requestId: randomUUID(),
  ...overrides,
});

const overtimeArgs = (month: string, overrides: Record<string, unknown> = {}) => ({
  month,
  startsOn: `${month}-01`,
  endsOn: `${month}-28`,
  weekday: "10",
  weekdayBeyond: "5:30",
  saturday: "4",
  sunday: "0",
  holiday: "",
  compensated: "2",
  note: null,
  requestId: randomUUID(),
  ...overrides,
});

/** Os argumentos de um mês sem o requestId: para editar pelo id, que é o outro modo da ferramenta. */
function withoutRequestId(args: Record<string, unknown>) {
  const copy = { ...args };
  delete copy.requestId;
  return copy;
}

async function launch(userId: string, month: string, overrides: Record<string, unknown> = {}) {
  const outcome = await call(writer(userId), "salvar_mes_recebimento", monthArgs(month, overrides));
  assert.equal(outcome.isError, false, outcome.text);
  return outcome;
}

async function declare(userId: string, month: string, overrides: Record<string, unknown> = {}) {
  const outcome = await call(writer(userId), "salvar_hora_extra", overtimeArgs(month, overrides));
  assert.equal(outcome.isError, false, outcome.text);
  return outcome;
}

const areaOf = async (userId: string) =>
  JSON.stringify({
    months: await prisma.incomeMonth.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    payslips: await prisma.incomePayslip.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    entries: await prisma.incomeEntry.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    documents: await prisma.incomeDocument.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    hourRecords: await prisma.incomeHourRecord.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    overtimeMonths: await prisma.overtimeMonth.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    overtimeDays: await prisma.overtimeDay.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    overtimePayments: await prisma.overtimePayment.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    overtimeRules: await prisma.overtimeRule.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    statements: await prisma.incomeStatement.findMany({ where: { userId }, orderBy: { id: "asc" } }),
    statementLines: await prisma.incomeStatementLine.findMany({ where: { userId }, orderBy: { id: "asc" } }),
  });

test("tools/list: as de Recebimentos só aparecem com o escopo de escrita, sem enviar anexos nem folha, anotadas e com esquema válido", { skip: !isolated }, async () => {
  const read = (await rpc(principalOf(alice, "leitura"), "tools/list")).result as { tools: { name: string }[] };
  assert.ok(!read.tools.some((tool) => INCOME_TOOLS.includes(tool.name)));

  const write = (await rpc(writer(alice), "tools/list")).result as {
    tools: { name: string; inputSchema: Record<string, any>; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const income = write.tools.filter((tool) => INCOME_TOOLS.includes(tool.name));
  assert.deepEqual(income.map((tool) => tool.name), INCOME_TOOLS);

  for (const tool of income) {
    assert.equal(tool.annotations.readOnlyHint, false, tool.name);
    assert.equal(tool.inputSchema.type, "object", tool.name);
    assert.ok(!("$schema" in tool.inputSchema));
  }

  assert.deepEqual(
    income.filter((tool) => tool.annotations.destructiveHint).map((tool) => tool.name),
    ["apagar_mes_recebimento", "apagar_holerite_detalhado", "apagar_horas_extras_mes", "apagar_pdf_holerite"],
  );
  const properties = (name: string) => Object.keys(income.find((tool) => tool.name === name)!.inputSchema.properties);
  assert.ok(properties("apagar_mes_recebimento").includes("confirmacao"));
  assert.ok(properties("apagar_horas_extras_mes").includes("confirmacao"));
  assert.ok(!properties("salvar_mes_recebimento").includes("confirmacao"));
  // Sem enviar PDF nem folha: estas duas não oferecem os campos da tela que mexem neles.
  assert.ok(!properties("salvar_mes_recebimento").includes("documentIds"));
  assert.ok(!properties("salvar_mes_recebimento").includes("removeDocumentIds"));
  for (const hidden of ["attached", "dayTypes", "payments"]) assert.ok(!properties("salvar_hora_extra").includes(hidden), hidden);
});

test("holerite linha a linha: guarda num mês lançado, avisa da soma, consulta e apaga em duas etapas (spec 131)", { skip: !isolated }, async () => {
  const args = (overrides: Record<string, unknown> = {}) => ({
    month: "2025-05",
    requestId: randomUUID(),
    employer: "Empresa Teste",
    earningsTotal: "8.500,00",
    deductionsTotal: "900.00",
    netTotal: "7.600,00",
    lines: [
      { description: "Salário", amount: "8.500,00", column: "EARNING" },
      { description: "INSS", amount: "900,00", column: "DEDUCTION" },
    ],
    ...overrides,
  });

  assert.match((await call(writer(alice), "salvar_holerite_detalhado", args())).text, /ainda não está lançado/);
  const month = await launch(alice, "2025-05");

  const request = args();
  const saved = await call(writer(alice), "salvar_holerite_detalhado", request);
  assert.equal(saved.isError, false, saved.text);
  assert.doesNotMatch(saved.text, /avisos/);
  assert.match((await call(writer(alice), "salvar_holerite_detalhado", request)).text, /nada foi gravado de novo/);
  assert.match((await call(writer(alice), "salvar_holerite_detalhado", args({ netTotal: "1,00" }))).text, /avisos/);

  const lines = await call(principalOf(alice, "leitura"), "consultar_tabela", { tabela: "income_statement_lines" });
  assert.equal(lines.isError, false, lines.text);
  assert.match(lines.text, /INSS/);
  assert.equal((await call(principalOf(alice, "leitura"), "salvar_holerite_detalhado", args())).isError, true);

  const id = request.requestId;
  assert.match((await call(writer(bob), "apagar_holerite_detalhado", { id })).text, /Holerite não encontrado/);
  const preview = await call(writer(alice), "apagar_holerite_detalhado", { id });
  assert.equal(await prisma.incomeStatement.count({ where: { id } }), 1, "a primeira etapa não grava");
  const done = await call(writer(alice), "apagar_holerite_detalhado", { id, confirmacao: preview.data!.codigo_de_confirmacao });
  assert.equal(done.isError, false, done.text);
  assert.equal(await prisma.incomeStatement.count({ where: { id } }), 0);

  const remove = { id: month.data!.mesId };
  const monthPreview = await call(writer(alice), "apagar_mes_recebimento", remove);
  assert.match(monthPreview.text, /holeritesTranscritos/);
  await call(writer(alice), "apagar_mes_recebimento", { ...remove, confirmacao: monthPreview.data!.codigo_de_confirmacao });
});

test("conexão só de leitura não escreve em Recebimentos, nem pelo nome da ferramenta", { skip: !isolated }, async () => {
  const before = await areaOf(alice);
  const refused = await call(principalOf(alice, "leitura"), "salvar_mes_recebimento", monthArgs("2026-01"));
  assert.equal(refused.isError, true);
  assert.match(refused.text, /só tem permissão de leitura/);
  assert.equal((await call(principalOf(alice, "leitura"), "apagar_mes_recebimento", { id: randomUUID() })).isError, true);
  assert.equal((await call(principalOf(alice, "leitura"), "salvar_regras_horas_extras", { rules: [] })).isError, true);
  assert.equal(await areaOf(alice), before);
});

test("lançar e editar um mês: pelas regras da tela, com o antes e o depois, e repetir o pedido não duplica", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  const created = await launch(alice, "2026-10", { requestId });
  assert.equal(created.data!.ok, true);
  assert.equal(created.data!.repetido, false);
  assert.equal(created.data!.mesId, requestId);
  assert.equal("undoToken" in created.data!, false, "sem desfazer pelo MCP");
  const changes = created.data!.mudancas;
  assert.equal(changes.mes.incluidas[0].competencia, "2026-10");
  assert.equal(changes.mes.incluidas[0].cartaoBrl, "1500");
  assert.equal(changes.mes.incluidas[0].pixBrl, null, "'' é não lançado");
  assert.equal(changes.mes.incluidas[0].vaVrGastoBrl, "-50", "a saída pode ser negativa (estorno)");
  assert.equal(changes.holerites.incluidas.length, 1);
  assert.equal(changes.holerites.incluidas[0].brutoBrl, "8500");
  assert.equal(changes.holerites.incluidas[0].liquidoBrl, "6200.5");
  assert.equal(changes.holerites.incluidas[0].empresa, "Empresa Teste");
  assert.equal(changes.entradas.incluidas[0].tipo, "MEAL_VOUCHER");
  const stored = await prisma.incomeMonth.findUniqueOrThrow({ where: { id: requestId } });
  assert.equal(stored.userId, alice);

  const repeated = await call(writer(alice), "salvar_mes_recebimento", monthArgs("2026-10", { requestId }));
  assert.equal(repeated.isError, false, repeated.text);
  assert.equal(repeated.data!.repetido, true);
  assert.equal(repeated.data!.mudancas, "nenhuma linha acompanhada mudou");
  assert.equal(await prisma.incomeMonth.count({ where: { userId: alice, month: new Date("2026-10-01") } }), 1);

  // O mês é único: outro pedido para a mesma competência manda editar pelo id.
  const taken = await call(writer(alice), "salvar_mes_recebimento", monthArgs("2026-10"));
  assert.equal(taken.isError, true);
  assert.match(taken.text, /já está lançado/);

  // O que a tela recusa volta recusado, sem gravar.
  const refusals: [string, Record<string, unknown>, RegExp][] = [
    ["OTHER sem nome", { payslips: [payslip("2026-09", { kind: "OTHER" })] }, /Dê um nome ao holerite/],
    ["período fora do mês", { payslips: [payslip("2026-09", { endsOn: "2026-10-05" })] }, /dentro do mês/],
    ["entrada Outro sem nome", { entries: [{ kind: "OTHER", label: null, amount: "10" }] }, /Argumentos inválidos/],
    ["líquido negativo", { payslips: [payslip("2026-09", { net: "-1" })] }, /Argumentos inválidos/],
    ["bruto zero", { payslips: [payslip("2026-09", { gross: "0" })] }, /Argumentos inválidos/],
    ["saída com texto", { cardSpend: "muito" }, /Argumentos inválidos/],
    ["id e requestId juntos", { id: randomUUID() }, /só um dos dois/],
  ];

  for (const [label, patch, message] of refusals) {
    const outcome = await call(writer(alice), "salvar_mes_recebimento", monthArgs("2026-09", patch));
    assert.equal(outcome.isError, true, label);
    assert.match(outcome.text, message, label);
  }

  const neither = await call(writer(alice), "salvar_mes_recebimento", withoutRequestId(monthArgs("2026-09")));
  assert.equal(neither.isError, true);
  assert.match(neither.text, /só um dos dois/);
  assert.equal(await prisma.incomeMonth.count({ where: { userId: alice } }), 1, "nada foi gravado pelos pedidos recusados");

  // Editar pelo id troca as listas inteiras: o holerite que não vem sai, o novo entra, e as entradas vazias somem.
  const base = withoutRequestId(monthArgs("2026-10"));
  const edited = await call(writer(alice), "salvar_mes_recebimento", {
    ...base,
    id: requestId,
    pixSpend: "320,10",
    payslips: [payslip("2026-10", { kind: "VACATION", gross: "3000", net: "2500", taxable: false })],
    entries: [],
  });
  assert.equal(edited.isError, false, edited.text);
  assert.equal(edited.data!.mudancas.mes.alteradas[0].antes.pixBrl, null);
  assert.equal(edited.data!.mudancas.mes.alteradas[0].depois.pixBrl, "320.1");
  assert.equal(edited.data!.mudancas.holerites.removidas.length, 1);
  assert.equal(edited.data!.mudancas.holerites.incluidas[0].tipo, "VACATION");
  assert.equal(edited.data!.mudancas.holerites.incluidas[0].tributavel, false);
  assert.equal(edited.data!.mudancas.entradas.removidas.length, 1);
  assert.equal(await prisma.incomeEntry.count({ where: { incomeMonthId: requestId } }), 0);
  assert.equal(await prisma.incomePayslip.count({ where: { incomeMonthId: requestId } }), 1);
});

test("horas extras: declarar, corrigir pelo id e as regras do mês de trabalho", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  const declared = await declare(alice, "2026-05", { requestId });
  assert.equal(declared.data!.mensagem, "Horas lançadas.");
  assert.equal(declared.data!.mesId, requestId);
  const row = declared.data!.mudancas.meses.incluidas[0];
  assert.equal(row.competencia, "2026-05");
  assert.equal(row.diaUtilAte2h, "10");
  assert.equal(row.diaUtilAlem2h, "5.5");
  assert.equal(row.sabado, "4");
  assert.equal(row.compensadas, "2");
  assert.equal(row.origem, "MANUAL");
  assert.equal((await prisma.overtimeMonth.findUniqueOrThrow({ where: { id: requestId } })).userId, alice);

  // Um mês já declarado só se corrige pelo id.
  const duplicate = await call(writer(alice), "salvar_hora_extra", overtimeArgs("2026-05"));
  assert.equal(duplicate.isError, true);
  assert.match(duplicate.text, /já tem horas extras/);

  const edited = await call(writer(alice), "salvar_hora_extra", overtimeArgs("2026-05", { id: requestId, saturday: "6" }));
  assert.equal(edited.isError, false, edited.text);
  assert.equal(edited.data!.mensagem, "Mês salvo.");
  assert.equal(edited.data!.mudancas.meses.alteradas[0].antes.sabado, "4");
  assert.equal(edited.data!.mudancas.meses.alteradas[0].depois.sabado, "6");

  // Repetir o pedido de criação depois de uma correção não desfaz a correção: é repetição, não atualização.
  const retried = await call(writer(alice), "salvar_hora_extra", overtimeArgs("2026-05", { requestId }));
  assert.equal(retried.isError, false, retried.text);
  assert.equal(retried.data!.repetido, true);
  assert.equal(retried.data!.mudancas, "nenhuma linha acompanhada mudou");
  assert.equal((await prisma.overtimeMonth.findUniqueOrThrow({ where: { id: requestId } })).saturdayHours.toString(), "6", "a correção ficou");
  assert.equal(await prisma.overtimeMonth.count({ where: { userId: alice, month: new Date("2026-05-01") } }), 1);

  const refusals: [string, Record<string, unknown>, RegExp][] = [
    ["compensadas acima do total", { month: "2026-04", compensated: "40" }, /compensadas passam das horas extras/],
    ["período de mais de 45 dias", { month: "2026-04", startsOn: "2026-02-01" }, /até 45 dias/],
    ["período que não termina no mês", { month: "2026-04", endsOn: "2026-05-02" }, /termina no mês da competência/],
    ["horas em texto", { month: "2026-04", weekday: "abc" }, /Argumentos inválidos/],
    ["horas acima de 744", { month: "2026-04", weekday: "745" }, /Argumentos inválidos/],
  ];

  for (const [label, patch, message] of refusals) {
    const outcome = await call(writer(alice), "salvar_hora_extra", overtimeArgs("2026-04", patch));
    assert.equal(outcome.isError, true, label);
    assert.match(outcome.text, message, label);
  }

  assert.equal(await prisma.overtimeMonth.count({ where: { userId: alice, month: new Date("2026-04-01") } }), 0);
});

test("o recebimento paga horas extras só de mês declarado, e a distribuição troca inteira", { skip: !isolated }, async () => {
  const work = await declare(alice, "2026-02");
  const workMonthId = work.data!.mesId as string;
  const lines = [{ kind: "OVERTIME_50", hours: "8" }, { kind: "OVERTIME_75", hours: "2,5" }];
  const overtime = {
    allocations: [{ workMonth: "2026-02", lines }],
    hourRecords: [{ kind: "NORMAL", hours: 17600, amountCents: 500000 }],
  };

  // Mês de trabalho sem declaração, ou posterior ao recebimento: recusado como na tela.
  const undeclared = await call(writer(alice), "salvar_mes_recebimento", monthArgs("2026-03", { overtime: { ...overtime, allocations: [{ workMonth: "2026-01", lines }] } }));
  assert.equal(undeclared.isError, true);
  assert.match(undeclared.text, /não tem horas extras lançadas/);
  const later = await call(writer(alice), "salvar_mes_recebimento", monthArgs("2026-01", { overtime }));
  assert.equal(later.isError, true);
  assert.match(later.text, /posterior/);
  assert.equal(await prisma.incomeMonth.count({ where: { userId: alice, month: { in: [new Date("2026-03-01"), new Date("2026-01-01")] } } }), 0, "nada foi gravado");

  const paid = await launch(alice, "2026-03", { overtime });
  const payment = paid.data!.mudancas.horasExtrasPagas.incluidas[0];
  assert.equal(payment.mesDeTrabalho, "2026-02");
  assert.equal(payment.mesDoHolerite, "2026-03");
  assert.equal(payment.horas50, "8");
  assert.equal(payment.horas75, "2.5");
  assert.equal(payment.horas100, "0");
  assert.equal(paid.data!.mudancas.transcricaoDasHoras.incluidas[0].horas, "176");
  assert.equal(paid.data!.mudancas.transcricaoDasHoras.incluidas[0].valorBrl, "5000");
  assert.equal(await prisma.overtimePayment.count({ where: { overtimeMonthId: workMonthId } }), 1);

  // Sem 'overtime', as horas pagas ficam como estão; com a lista vazia, a distribuição é removida.
  const monthId = paid.data!.mesId as string;
  const base = withoutRequestId(monthArgs("2026-03"));
  const untouched = await call(writer(alice), "salvar_mes_recebimento", { ...base, id: monthId, overtime: undefined, cardSpend: "1" });
  assert.equal(untouched.isError, false, untouched.text);
  assert.equal(untouched.data!.mudancas.horasExtrasPagas, undefined);
  assert.equal(untouched.data!.mudancas.holerites, undefined, "holerites e entradas iguais não aparecem como mudança");
  assert.equal(untouched.data!.mudancas.entradas, undefined);
  assert.equal(untouched.data!.mudancas.mes.alteradas[0].depois.cartaoBrl, "1");
  assert.equal(await prisma.overtimePayment.count({ where: { overtimeMonthId: workMonthId } }), 1);

  const cleared = await call(writer(alice), "salvar_mes_recebimento", { ...base, id: monthId, overtime: { allocations: [], hourRecords: [] } });
  assert.equal(cleared.isError, false, cleared.text);
  assert.equal(cleared.data!.mudancas.horasExtrasPagas.removidas.length, 1);
  assert.equal(await prisma.overtimePayment.count({ where: { overtimeMonthId: workMonthId } }), 0);
});

test("duas etapas ao apagar o mês de Recebimentos: o resumo mostra os PDFs, e o código só vale para os mesmos argumentos", { skip: !isolated }, async () => {
  const work = await declare(alice, "2025-11");
  const workMonthId = work.data!.mesId as string;
  const month = await launch(alice, "2025-12", {
    overtime: { allocations: [{ workMonth: "2025-11", lines: [{ kind: "OVERTIME_50", hours: "3" }] }], hourRecords: [] },
  });
  const monthId = month.data!.mesId as string;
  const other = await launch(alice, "2025-10");
  const otherId = other.data!.mesId as string;

  // Um PDF de verdade na pasta temporária, ligado ao mês (o MCP não anexa; o anexo veio pela tela).
  const key = `teste-mcp/${randomUUID()}.pdf`;
  await mkdir(path.dirname(path.join(storageRoot, key)), { recursive: true });
  await writeFile(path.join(storageRoot, key), "%PDF-1.4 teste");
  const document = await prisma.incomeDocument.create({
    data: { userId: alice, incomeMonthId: monthId, kind: "PAYSLIP", name: "holerite-dezembro.pdf", sizeBytes: 14, sha256: randomUUID().replace(/-/g, ""), storage: "disk", storageKey: key },
  });

  // Editar o mês pelo MCP não toca nos anexos.
  const base = withoutRequestId(monthArgs("2025-12"));
  assert.equal((await call(writer(alice), "salvar_mes_recebimento", { ...base, id: monthId, overtime: undefined, pixSpend: "9" })).isError, false);
  assert.equal(await prisma.incomeDocument.count({ where: { id: document.id } }), 1, "o anexo continua");
  assert.ok(existsSync(path.join(storageRoot, key)));

  const args = { id: monthId };
  const preview = await call(writer(alice), "apagar_mes_recebimento", args);
  assert.equal(preview.isError, false, preview.text);
  assert.equal(preview.data!.confirmacao_necessaria, true);
  assert.equal(preview.data!.nada_foi_alterado, true);
  assert.equal(preview.data!.resumo.mes.id, monthId);
  assert.equal(preview.data!.resumo.holerites.length, 1);
  assert.equal(preview.data!.resumo.entradas.length, 1);
  assert.equal(preview.data!.resumo.horasExtrasPagasQueSaemJuntas.length, 1);
  assert.equal(preview.data!.resumo.pdfsAnexados.length, 1);
  assert.match(preview.data!.resumo.aviso, /não podem ser recuperados/);
  // O caminho, o hash e a chave do armazenamento nunca saem.
  assert.doesNotMatch(preview.text, new RegExp(`${key}|storageKey|sha256|teste-mcp`));
  assert.equal(await prisma.incomeMonth.count({ where: { id: monthId } }), 1, "a primeira etapa não grava");
  const code = preview.data!.codigo_de_confirmacao as string;

  // Outro mês, outra ferramenta, outro usuário, adulterado ou inventado: recusados e nada some.
  assert.match((await call(writer(alice), "apagar_mes_recebimento", { id: otherId, confirmacao: code })).text, /Código de confirmação inválido/);
  assert.equal((await call(writer(alice), "apagar_horas_extras_mes", { id: workMonthId, confirmacao: code })).isError, true);
  assert.equal((await call(writer(bob), "apagar_mes_recebimento", { ...args, confirmacao: code })).isError, true);
  assert.equal((await call(writer(alice), "apagar_mes_recebimento", { ...args, confirmacao: `${code}x` })).isError, true);
  assert.equal((await call(writer(alice), "apagar_mes_recebimento", { ...args, confirmacao: "inventado" })).isError, true);
  assert.match((await call(writer(alice), "apagar_mes_recebimento", { id: randomUUID() })).text, /Mês não encontrado/);
  assert.equal(await prisma.incomeMonth.count({ where: { id: { in: [monthId, otherId] } } }), 2, "nada foi apagado");
  assert.ok(existsSync(path.join(storageRoot, key)));

  const done = await call(writer(alice), "apagar_mes_recebimento", { ...args, confirmacao: code });
  assert.equal(done.isError, false, done.text);
  assert.equal(done.data!.mudancas.mes.removidas.length, 1);
  assert.equal(done.data!.mudancas.holerites.removidas.length, 1);
  assert.equal(done.data!.mudancas.entradas.removidas.length, 1);
  assert.equal(done.data!.mudancas.horasExtrasPagas.removidas.length, 1);
  assert.equal(done.data!.pdfsApagadosDoArmazenamento, 1);
  assert.equal(await prisma.incomeMonth.count({ where: { id: monthId } }), 0);
  assert.equal(await prisma.incomeDocument.count({ where: { id: document.id } }), 0);
  assert.equal(existsSync(path.join(storageRoot, key)), false, "o PDF saiu do armazenamento");
  assert.equal(await prisma.overtimeMonth.count({ where: { id: workMonthId } }), 1, "o mês de trabalho continua; só o pagamento saiu");
  assert.equal(await prisma.incomeMonth.count({ where: { id: otherId } }), 1);
});

test("duas etapas ao apagar o mês de horas extras: o resumo mostra os dias e os pagamentos; o código não serve a outros", { skip: !isolated }, async () => {
  const work = await declare(alice, "2025-08");
  const workMonthId = work.data!.mesId as string;
  const spare = await declare(alice, "2025-07");
  await prisma.overtimeDay.createMany({
    data: [
      { userId: alice, overtimeMonthId: workMonthId, date: new Date("2025-08-04"), hours: "10.00", dayType: "WORKDAY" },
      { userId: alice, overtimeMonthId: workMonthId, date: new Date("2025-08-05"), hours: "9.50", dayType: "WORKDAY" },
    ],
  });
  await launch(alice, "2025-09", { overtime: { allocations: [{ workMonth: "2025-08", lines: [{ kind: "OVERTIME_100", hours: "4" }] }], hourRecords: [] } });

  const preview = await call(writer(alice), "apagar_horas_extras_mes", { id: workMonthId });
  assert.equal(preview.isError, false, preview.text);
  assert.equal(preview.data!.confirmacao_necessaria, true);
  assert.equal(preview.data!.resumo.mes.competencia, "2025-08");
  assert.equal(preview.data!.resumo.diasDaFolhaQueSaemJuntos, 2);
  assert.equal(preview.data!.resumo.pagamentosQueSaemJuntos.length, 1);
  assert.equal(await prisma.overtimeMonth.count({ where: { id: workMonthId } }), 1, "a primeira etapa não grava");
  const code = preview.data!.codigo_de_confirmacao as string;

  assert.equal((await call(writer(alice), "apagar_horas_extras_mes", { id: spare.data!.mesId, confirmacao: code })).isError, true, "outro mês");
  assert.equal((await call(writer(alice), "apagar_mes_recebimento", { id: workMonthId, confirmacao: code })).isError, true, "outra ferramenta");
  assert.equal((await call(writer(bob), "apagar_horas_extras_mes", { id: workMonthId, confirmacao: code })).isError, true, "outro usuário");
  assert.equal((await call(writer(alice), "apagar_horas_extras_mes", { id: workMonthId, confirmacao: `${code}x` })).isError, true, "adulterado");
  assert.match((await call(writer(alice), "apagar_horas_extras_mes", { id: randomUUID() })).text, /Mês não encontrado/);
  assert.equal(await prisma.overtimeMonth.count({ where: { id: workMonthId } }), 1);

  const done = await call(writer(alice), "apagar_horas_extras_mes", { id: workMonthId, confirmacao: code });
  assert.equal(done.isError, false, done.text);
  assert.equal(done.data!.mudancas.meses.removidas.length, 1);
  assert.equal(done.data!.mudancas.diasDaFolha.removidas.length, 2);
  assert.equal(done.data!.mudancas.pagamentos.removidas.length, 1);
  assert.equal(await prisma.overtimeMonth.count({ where: { id: workMonthId } }), 0);
  assert.equal(await prisma.overtimeDay.count({ where: { overtimeMonthId: workMonthId } }), 0);
  assert.equal(await prisma.overtimeMonth.count({ where: { id: spare.data!.mesId } }), 1);
});

test("regras das horas extras: substituem a lista inteira, com o antes e o depois e as validações da tela", { skip: !isolated }, async () => {
  const rule = (effectiveFrom: string, overrides: Record<string, unknown> = {}) => ({
    effectiveFrom,
    dailyHours: "8",
    weekdayPercent: 50,
    weekdayBeyondPercent: 75,
    saturdayPercent: 75,
    sundayPercent: 100,
    holidayPercent: 100,
    usualDailyLimit: "",
    exceptionalDailyLimit: "",
    netShortfall: false,
    note: null,
    ...overrides,
  });

  const first = await call(writer(alice), "salvar_regras_horas_extras", { rules: [rule("2024-01"), rule("2026-01", { dailyHours: "7,5", netShortfall: true, usualDailyLimit: "2", exceptionalDailyLimit: "4" })] });
  assert.equal(first.isError, false, first.text);
  assert.equal(first.data!.mudancas.regras.incluidas.length, 2);
  assert.equal(first.data!.mesesRecalculados, 0);
  const stored = await prisma.overtimeRule.findMany({ where: { userId: alice }, orderBy: { effectiveFrom: "asc" } });
  assert.deepEqual(stored.map((row) => row.dailyHours.toString()), ["8", "7.5"]);

  const second = await call(writer(alice), "salvar_regras_horas_extras", { rules: [rule("2026-01", { dailyHours: "7,5", netShortfall: true, usualDailyLimit: "2", exceptionalDailyLimit: "4" })] });
  assert.equal(second.isError, false, second.text);
  assert.equal(second.data!.mudancas.regras.removidas.length, 1, "o que não vem na lista sai");
  assert.equal(await prisma.overtimeRule.count({ where: { userId: alice } }), 1);

  const refusals: [string, unknown, RegExp][] = [
    ["duas versões no mesmo mês", [rule("2026-01"), rule("2026-01", { dailyHours: "6" })], /mesmo mês/],
    ["limite excepcional abaixo do habitual", [rule("2026-01", { usualDailyLimit: "4", exceptionalDailyLimit: "2" })], /excepcional/],
    ["jornada fora de 1 a 12 horas", [rule("2026-01", { dailyHours: "13" })], /Argumentos inválidos/],
    ["adicional acima de 300%", [rule("2026-01", { weekdayPercent: 301 })], /Argumentos inválidos/],
    ["competência inválida", [rule("2026-13")], /Argumentos inválidos/],
  ];

  for (const [label, rules, message] of refusals) {
    const outcome = await call(writer(alice), "salvar_regras_horas_extras", { rules });
    assert.equal(outcome.isError, true, label);
    assert.match(outcome.text, message, label);
  }

  assert.equal(await prisma.overtimeRule.count({ where: { userId: alice } }), 1, "as recusas não gravaram");
});

test("sem a concessão da área, nenhuma ferramenta de Recebimentos grava nem lê, inclusive a primeira etapa", { skip: !isolated }, async () => {
  const month = await launch(alice, "2025-04");
  const work = await declare(alice, "2025-03");
  const monthId = month.data!.mesId as string;
  const workMonthId = work.data!.mesId as string;
  const before = await areaOf(alice);

  // Um código válido para a Carol (como se a concessão tivesse sido retirada entre as duas etapas): a
  // segunda etapa confere a concessão de novo, então ainda assim nada é apagado.
  const signed = (tool: string, args: unknown) => createConfirmationCode({ userId: carol, tool, args }, process.env.BETTER_AUTH_SECRET);
  const attempts: [string, unknown][] = [
    ["salvar_mes_recebimento", monthArgs("2025-02")],
    ["salvar_mes_recebimento", { ...withoutRequestId(monthArgs("2025-04")), id: monthId }],
    ["apagar_mes_recebimento", { id: monthId }],
    ["apagar_mes_recebimento", { id: monthId, confirmacao: signed("apagar_mes_recebimento", { id: monthId }) }],
    ["salvar_hora_extra", overtimeArgs("2025-02")],
    ["salvar_hora_extra", overtimeArgs("2025-03", { id: workMonthId, saturday: "9" })],
    ["apagar_horas_extras_mes", { id: workMonthId }],
    ["apagar_horas_extras_mes", { id: workMonthId, confirmacao: signed("apagar_horas_extras_mes", { id: workMonthId }) }],
    ["salvar_regras_horas_extras", { rules: [] }],
  ];

  for (const [name, args] of attempts) {
    const outcome = await call(writer(carol), name, args);
    assert.equal(outcome.isError, true, name);
    assert.match(outcome.text, /Área não disponível/, name);
  }

  for (const table of ["incomeMonth", "incomePayslip", "incomeEntry", "overtimeMonth", "overtimeRule"] as const) {
    assert.equal(await (prisma[table] as unknown as { count(args: unknown): Promise<number> }).count({ where: { userId: carol } }), 0, table);
  }

  assert.equal(await areaOf(alice), before);
});

test("isolamento: outra conta com a área não alcança meses, horas extras nem regras da Alice", { skip: !isolated }, async () => {
  const month = await launch(alice, "2025-06");
  const work = await declare(alice, "2025-05");
  const monthId = month.data!.mesId as string;
  const workMonthId = work.data!.mesId as string;
  await call(writer(alice), "salvar_regras_horas_extras", {
    rules: [{ effectiveFrom: "2025-01", dailyHours: "8", weekdayPercent: 50, weekdayBeyondPercent: 75, saturdayPercent: 75, sundayPercent: 100, holidayPercent: 100, usualDailyLimit: "", exceptionalDailyLimit: "", netShortfall: false, note: null }],
  });
  const before = await areaOf(alice);
  const bobBefore = await areaOf(bob);
  const monthBase = withoutRequestId(monthArgs("2025-06"));

  const attempts: [string, unknown][] = [
    ["salvar_mes_recebimento", { ...monthBase, id: monthId, cardSpend: "999" }],
    ["salvar_mes_recebimento", monthArgs("2025-07", { overtime: { allocations: [{ workMonth: "2025-05", lines: [{ kind: "OVERTIME_50", hours: "1" }] }], hourRecords: [] } })],
    ["apagar_mes_recebimento", { id: monthId }],
    ["salvar_hora_extra", overtimeArgs("2025-05", { id: workMonthId, saturday: "9" })],
    ["apagar_horas_extras_mes", { id: workMonthId }],
  ];

  for (const [name, args] of attempts) {
    const outcome = await call(writer(bob), name, args);
    assert.equal(outcome.isError, true, name);
    assert.equal(outcome.data, null, name);
    assert.doesNotMatch(outcome.text, /Empresa Teste/, `${name} não revela dados da outra conta`);
  }

  // As regras do Bob são só dele: salvar a lista dele não alcança a da Alice.
  const bobRules = await call(writer(bob), "salvar_regras_horas_extras", { rules: [] });
  assert.equal(bobRules.isError, false, bobRules.text);
  assert.equal(await prisma.overtimeRule.count({ where: { userId: alice } }), 1);

  // Reusar o id de um mês alheio como requestId também não toca no original.
  const originalError = console.error;
  console.error = () => {};
  try {
    const collision = await call(writer(bob), "salvar_mes_recebimento", monthArgs("2025-08", { requestId: monthId }));
    assert.equal(collision.isError, true);
    const overtimeCollision = await call(writer(bob), "salvar_hora_extra", overtimeArgs("2025-08", { requestId: workMonthId }));
    assert.equal(overtimeCollision.isError, true);
  } finally {
    console.error = originalError;
  }

  assert.equal(await areaOf(alice), before, "nada mudou nos dados da Alice");
  assert.equal(await areaOf(bob), bobBefore, "nada foi criado para o Bob");
});

test("o log de auditoria de Recebimentos traz a ferramenta e o resultado, nunca valores nem nomes", { skip: !isolated }, async () => {
  const lines: string[] = [];
  const originalInfo = console.info;
  console.info = (...parts: unknown[]) => void lines.push(parts.join(" "));

  try {
    const created = await launch(alice, "2024-12", {
      cardSpend: "9876,54",
      payslips: [payslip("2024-12", { employer: "Empresa-secreta-XYZ", gross: "7777.77" })],
    });
    const preview = await call(writer(alice), "apagar_mes_recebimento", { id: created.data!.mesId });
    await call(writer(alice), "apagar_mes_recebimento", { id: created.data!.mesId, confirmacao: preview.data!.codigo_de_confirmacao });
    await call(writer(carol), "salvar_mes_recebimento", monthArgs("2024-11", { payslips: [payslip("2024-11", { employer: "Empresa-secreta-XYZ" })] }));
  } finally {
    console.info = originalInfo;
  }

  const audit = lines.filter((line) => line.includes('"evento":"mcp"'));
  assert.ok(audit.length >= 4);
  assert.ok(audit.every((line) => line.includes('"acesso":"escrita"')));
  assert.ok(audit.every((line) => !/secreta|XYZ|9876|7777|6200/.test(line)), "o log não traz valores");
  assert.ok(audit.some((line) => line.includes('"etapa":"previa"')));
  assert.ok(audit.some((line) => line.includes('"etapa":"execucao"')));
  assert.ok(audit.some((line) => line.includes('"erro":"pedido"')), "a recusa por falta de concessão também fica no log");
});

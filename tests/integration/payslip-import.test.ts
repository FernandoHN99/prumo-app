import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { ExtractionError, type DocumentExtractor, type ExtractionRequest } from "@/modules/documents/domain/extractor";
import { createIncomeMonth } from "@/modules/income/application/income-editing";
import { readPayslipPdf } from "@/modules/income/application/payslip-import";
import type { PayslipExtraction } from "@/modules/income/domain/payslip-document";

import { buildTextPdf, syntheticPayslipPdf } from "../support/pdf";

// Spec 101: a leitura do holerite no banco, com um provedor de mentira. Só roda
// no schema descartável `teste`; no `public` é ignorado sem gravar.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);

const line = (code: string | null, description: string, quantity: string | null, amount: string, column: "EARNING" | "DEDUCTION" | "INFORMATIVE") => ({
  code,
  description,
  quantity,
  amount,
  column,
});

const EXTRACTION: PayslipExtraction = {
  employer: "EMPRESA EXEMPLO LTDA",
  reference: "31/outubro/2026",
  paymentDate: "03/11/2026",
  lines: [
    line("0010", "Salário Base", "200", "10.000,00", "EARNING"),
    line("0502", "DSR (H.E./Adic.Not.)", null, "200,00", "EARNING"),
    line("1601", "Horas Extras - 75%", "4", "350,00", "EARNING"),
    line("3034", "OVERTIME 25%", "10", "750,00", "EARNING"),
    line("5500", "IR Retido", null, "1.000,00", "DEDUCTION"),
    line("5560", "INSS", null, "800,00", "DEDUCTION"),
  ],
  totals: { earnings: "11.300,00", deductions: "1.800,00", net: "9.500,00" },
};

class FakeExtractor implements DocumentExtractor {
  readonly provider = "falso";
  readonly model = "modelo-de-teste";
  requests: ExtractionRequest[] = [];
  constructor(private readonly reply: () => unknown) {}
  async extract(request: ExtractionRequest) {
    this.requests.push(request);
    return { data: this.reply(), provider: this.provider, model: this.model };
  }
}

before(async () => {
  if (!isolated) return;
  for (const [id, label] of [[owner, "dono"], [other, "outro com a área"], [stranger, "sem a área"]]) {
    await prisma.user.create({ data: { id, name: label, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.createMany({ data: [{ userId: owner, module: "INCOME" }, { userId: other, module: "INCOME" }] });
});

after(async () => {
  if (!isolated) return;
  const userId = { in: [owner, other, stranger] };
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

test("lê o PDF sem enviar dados pessoais, devolve a prévia e registra a chamada sem o conteúdo", { skip: !isolated }, async () => {
  const extractor = new FakeExtractor(() => EXTRACTION);
  const read = await as(owner, () => readPayslipPdf(syntheticPayslipPdf(), { extractor }));

  // O que saiu do app: texto sem nome, CPF, matrícula e conta, com o que a leitura precisa.
  assert.equal(extractor.requests.length, 1);
  const sent = extractor.requests[0].text;
  assert.equal(/MARIA|SILVA|123\.456|12345678|3412|12345\b/.test(sent), false, "sem dados pessoais");
  assert.match(sent, /REFERÊNCIA: 31\/outubro\/2026/);
  assert.match(sent, /TOTAIS\s+11\.300,00/);
  assert.equal((extractor.requests[0].schema as { type?: string }).type, "object");

  assert.equal(read.preview.competence, "2026-10");
  assert.deepEqual(read.preview.checks, { earnings: true, deductions: true, net: true });
  assert.deepEqual(read.preview.rows.map((row) => [row.kind, row.grossCents]), [["SALARY", 1130000]]);
  assert.equal(read.month, null);
  assert.deepEqual([read.provider, read.model], ["falso", "modelo-de-teste"]);

  // Só o registro: tipo, provedor, tamanho, e nenhum conteúdo do documento.
  const logs = await prisma.documentExtraction.findMany({ where: { userId: owner } });
  assert.equal(logs.length, 1);
  assert.deepEqual([logs[0].kind, logs[0].provider, logs[0].model, logs[0].status, logs[0].errorCode], ["PAYSLIP", "falso", "modelo-de-teste", "SUCCEEDED", null]);
  assert.equal(logs[0].inputChars, sent.length);
  assert.equal(logs[0].warnings, 1, "o aviso do adicional que o nome erra");
  assert.deepEqual(Object.keys(logs[0]).sort(), ["createdAt", "durationMs", "errorCode", "id", "inputChars", "kind", "model", "provider", "status", "userId", "warnings"]);

  // Nada foi gravado nos recebimentos.
  assert.equal(await prisma.incomeMonth.count({ where: { userId: owner } }), 0);
});

test("o mês da competência já lançado vem junto, com as empresas usadas", { skip: !isolated }, async () => {
  await as(owner, () =>
    createIncomeMonth({
      requestId: randomUUID(),
      month: "2026-10",
      values: { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null },
      payslips: [{ kind: "SALARY", label: null, employer: "EXEMPLO", startsOn: "2026-10-01", endsOn: "2026-10-31", grossCents: 1130000, netCents: 123400, prorated: false, taxable: true }],
    }),
  );

  const read = await as(owner, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: new FakeExtractor(() => EXTRACTION) }));
  assert.ok(read.month);
  assert.ok(read.month.id);
  assert.deepEqual(read.employers, ["EXEMPLO"]);

  // Outro usuário não enxerga o mês nem as empresas do dono.
  const foreign = await as(other, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: new FakeExtractor(() => EXTRACTION) }));
  assert.equal(foreign.month, null);
  assert.deepEqual(foreign.employers, []);
});

test("falhas viram código e registro; PDF ruim nem chega à IA", { skip: !isolated }, async () => {
  const code = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      assert.ok(error instanceof ExtractionError);
      return error.code;
    }
    return assert.fail("devia falhar");
  };

  const refusing = new FakeExtractor(() => {
    throw new ExtractionError("RATE_LIMITED", "cota");
  });
  assert.equal(await code(as(other, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: refusing }))), "RATE_LIMITED");

  const malformed = new FakeExtractor(() => ({ reference: "x" }));
  assert.equal(await code(as(other, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: malformed }))), "BAD_RESPONSE");

  const untouched = new FakeExtractor(() => EXTRACTION);
  assert.equal(await code(as(other, () => readPayslipPdf(new TextEncoder().encode("isto não é um PDF"), { extractor: untouched }))), "UNREADABLE_DOCUMENT");
  assert.equal(await code(as(other, () => readPayslipPdf(buildTextPdf([[{ column: 1, text: "x" }]]), { extractor: untouched }))), "UNREADABLE_DOCUMENT");
  assert.equal(untouched.requests.length, 0, "PDF recusado não vai ao provedor");

  const failed = await prisma.documentExtraction.findMany({ where: { userId: other, status: "FAILED" }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(failed.map((row) => row.errorCode), ["RATE_LIMITED", "BAD_RESPONSE"]);
});

test("limite diário por usuário, e sem a concessão nada é lido nem registrado", { skip: !isolated }, async () => {
  const previous = process.env.AI_DAILY_LIMIT;
  process.env.AI_DAILY_LIMIT = "3";

  try {
    const used = await prisma.documentExtraction.count({ where: { userId: owner } });
    assert.equal(used, 2);
    await as(owner, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: new FakeExtractor(() => EXTRACTION) }));

    const blocked = new FakeExtractor(() => EXTRACTION);
    await assert.rejects(as(owner, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: blocked })), (error) => error instanceof ExtractionError && error.code === "LIMIT_REACHED");
    assert.equal(blocked.requests.length, 0);

    // As chamadas de outro usuário não contam para este, e as de mais de 24 horas saem da conta.
    await prisma.documentExtraction.updateMany({ where: { userId: owner }, data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
    await as(owner, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: new FakeExtractor(() => EXTRACTION) }));
  } finally {
    if (previous === undefined) delete process.env.AI_DAILY_LIMIT;
    else process.env.AI_DAILY_LIMIT = previous;
  }

  const untouched = new FakeExtractor(() => EXTRACTION);
  await assert.rejects(as(stranger, () => readPayslipPdf(syntheticPayslipPdf(), { extractor: untouched })), ModuleAccessError);
  assert.equal(untouched.requests.length, 0);
  assert.equal(await prisma.documentExtraction.count({ where: { userId: stranger } }), 0);
});

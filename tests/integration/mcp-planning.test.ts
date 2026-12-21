import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { businessToday } from "@/lib/competence";
import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { project } from "@/modules/portfolio/domain/projection";

// Spec 127, no banco: a Previdência e a Projeção pelo MCP, com o mesmo cálculo das telas, as áreas conferidas como nas
// páginas e o escopo por usuário. Só roda no schema descartável `teste` (pnpm db:test-schema create teste).
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const alice = randomUUID(); // Investimentos e Previdência (sem Recebimentos)
const bob = randomUUID(); // as duas áreas, um holerite só e nenhuma carteira
const carol = randomUUID(); // só Previdência
const dave = randomUUID(); // só Investimentos
const users = [alice, bob, carol, dave];

const iso = (value: string) => new Date(`${value}T00:00:00.000Z`);

async function payslip(
  userId: string,
  month: string,
  data: { kind?: "SALARY" | "VACATION" | "THIRTEENTH"; startsOn: string; endsOn: string; gross: string; taxable?: boolean; prorated?: boolean },
) {
  const record = await prisma.incomeMonth.upsert({
    where: { userId_month: { userId, month: iso(`${month}-01`) } },
    update: {},
    create: { userId, month: iso(`${month}-01`) },
  });
  await prisma.incomePayslip.create({
    data: {
      userId,
      incomeMonthId: record.id,
      kind: data.kind ?? "SALARY",
      employer: "EMPRESA 127",
      startsOn: iso(data.startsOn),
      endsOn: iso(data.endsOn),
      grossSalary: data.gross,
      netSalary: "0",
      taxable: data.taxable ?? true,
      prorated: data.prorated ?? false,
    },
  });
}

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({ data: users.map((id) => ({ id, name: "Planejamento", email: `${id}@example.test` })) });
  await prisma.moduleGrant.createMany({
    data: [
      { userId: alice, module: "INVESTMENTS" },
      { userId: alice, module: "PENSION" },
      { userId: bob, module: "INVESTMENTS" },
      { userId: bob, module: "PENSION" },
      { userId: carol, module: "PENSION" },
      { userId: dave, module: "INVESTMENTS" },
    ],
  });

  // Carteira da Alice: uma previdência em três competências (a última aberta), com um aporte em set e outro em out.
  const institution = await prisma.institution.create({ data: { userId: alice, name: "Banco 127", normalizedName: "banco 127" } });
  const account = await prisma.account.create({ data: { userId: alice, institutionId: institution.id, name: "Conta 127" } });
  const asset = await prisma.asset.create({
    data: { userId: alice, normalizedKey: "prev-127", name: "Previdência 127", baseCurrency: "BRL", assetType: "pension" },
  });

  for (const [reference, total, contribution, status] of [
    ["2026-09-01", "7000", "1000", "REVIEWED"],
    ["2026-10-01", "9000", "2000", "REVIEWED"],
    ["2026-11-01", "10000", null, "DRAFT"],
  ] as const) {
    const month = await prisma.portfolioMonth.create({ data: { userId: alice, referenceDate: iso(reference), status } });
    const position = await prisma.position.create({
      data: { userId: alice, portfolioMonthId: month.id, accountId: account.id, assetId: asset.id, quantity: total, totalBrl: total },
    });

    if (contribution) {
      await prisma.positionTransaction.create({
        data: {
          userId: alice,
          positionId: position.id,
          kind: "CONTRIBUTION",
          occurredOn: iso(reference.replace(/-01$/, "-05")),
          quantity: contribution,
          amountBrl: contribution,
        },
      });
    }
  }

  await payslip(alice, "2025-12", { startsOn: "2025-12-01", endsOn: "2025-12-31", gross: "10000" });
  await payslip(alice, "2026-01", { startsOn: "2026-01-01", endsOn: "2026-01-31", gross: "10000" });
  await payslip(alice, "2026-01", { kind: "THIRTEENTH", startsOn: "2026-01-01", endsOn: "2026-01-31", gross: "5000", taxable: false });
  await payslip(alice, "2026-02", { kind: "VACATION", startsOn: "2026-02-10", endsOn: "2026-02-19", gross: "3000" });
  await payslip(alice, "2026-12", { startsOn: "2026-12-01", endsOn: "2026-12-31", gross: "7000" });
  await payslip(bob, "2026-03", { startsOn: "2026-03-01", endsOn: "2026-03-31", gross: "2000" });
  await payslip(bob, "2026-04", { startsOn: "2026-04-01", endsOn: "2026-04-15", gross: "3000", prorated: true });
});

after(async () => {
  if (!isolated) return;
  const owners = { userId: { in: users } };
  await prisma.positionTransaction.deleteMany({ where: owners });
  await prisma.position.deleteMany({ where: owners });
  await prisma.portfolioMonth.deleteMany({ where: owners });
  await prisma.account.deleteMany({ where: owners });
  await prisma.asset.deleteMany({ where: owners });
  await prisma.institution.deleteMany({ where: owners });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.userChangeMark.deleteMany({ where: owners });
  await prisma.$disconnect();
});

const reader = (userId: string): McpPrincipal => ({
  connectionId: randomUUID(),
  userId,
  clientId: randomUUID(),
  clientName: "teste",
  scope: "leitura",
});

/** A resposta de uma ferramenta, já em JSON: o formato varia por ferramenta, então o teste a lê por caminho. */
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(userId: string, name: string, args: unknown) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, reader(userId));
  assert.equal(outcome.status, 200);
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: result.isError ? null : (JSON.parse(text) as Reply) };
}

// --- Previdência -----------------------------------------------------------

test("previdência: a renda conta no ano em que é recebida, e o excesso aparece", { skip: !isolated }, async () => {
  const reply = await call(alice, "resumo_previdencia", { ano: 2026 });
  assert.equal(reply.isError, false, reply.text);
  const data = reply.data!;

  // dez/25 (recebido em jan/26) + jan/26 + férias de fev/26; o 13º não conta e dez/26 fica para 2027.
  assert.equal(data.renda_tributavel, "23000.00");
  assert.equal(data.limite, "2760.00");
  assert.equal(data.aportado, "3000.00");
  assert.equal(data.falta_aportar, "0.00");
  assert.equal(data.acima_do_limite, "240.00");
  assert.equal(data.uso_do_limite_pct, 109);
  assert.deepEqual(data.avisos, []);
  assert.deepEqual(data.anos_disponiveis, [...new Set([Number(businessToday().slice(0, 4)), 2027, 2026])].sort((a, b) => b - a));

  assert.deepEqual(
    data.holerites.map((row: Reply) => [row.mes_trabalhado, row.recebido_em, row.valor_que_conta]),
    [
      ["2025-12", "2026-01", "10000.00"],
      ["2026-01", null, "0.00"],
      ["2026-01", "2026-02", "10000.00"],
      ["2026-02", "2026-02", "3000.00"],
    ],
  );
  assert.deepEqual(
    data.aportes.map((row: Reply) => [row.data, row.tipo, row.valor, row.acumulado, row.plano]),
    [
      ["2026-09-05", "aporte", "1000.00", "1000.00", "Previdência 127"],
      ["2026-10-05", "aporte", "2000.00", "3000.00", "Previdência 127"],
    ],
  );
});

test("previdência: sem ano vale o de hoje; ano seguinte, ano sem dados e janela incompleta dizem o que são", { skip: !isolated }, async () => {
  const today = await call(alice, "resumo_previdencia", {});
  assert.equal(today.data!.ano, Number(businessToday().slice(0, 4)));

  const next = await call(alice, "resumo_previdencia", { ano: 2027 });
  assert.equal(next.data!.renda_tributavel, "7000.00");
  assert.equal(next.data!.falta_aportar, "840.00");
  assert.equal(next.data!.acima_do_limite, "0.00");

  const none = await call(alice, "resumo_previdencia", { ano: 2019 });
  assert.match(none.data!.mensagem, /Não há aporte nem holerite recebido em 2019\. Anos: /);

  const partial = await call(bob, "resumo_previdencia", { ano: 2026 });
  assert.equal(partial.data!.renda_tributavel, "3500.00", "só os holerites do próprio usuário");
  assert.deepEqual(
    partial.data!.holerites.map((row: Reply) => [row.dias, row.bruto, row.proporcional, row.valor_no_periodo]),
    [
      [31, "2000.00", false, "2000.00"],
      [15, "3000.00", true, "1500.00"],
    ],
  );
  assert.equal(partial.data!.aportado, "0.00");
  assert.deepEqual(partial.data!.aportes, []);
  assert.equal(partial.data!.avisos.length, 1);
  assert.match(partial.data!.avisos[0], /Falta o holerite de 2025-12/);
});

test("previdência: exige Investimentos e Previdência ligadas, como a tela", { skip: !isolated }, async () => {
  for (const userId of [carol, dave]) {
    const reply = await call(userId, "resumo_previdencia", {});
    assert.equal(reply.isError, true);
    assert.match(reply.text, /não está ligada/);
  }
});

// --- Projeção ----------------------------------------------------------------

test("projeção sem argumentos: parte da última competência com as premissas da tela", { skip: !isolated }, async () => {
  const reply = await call(alice, "projecao_patrimonio", {});
  assert.equal(reply.isError, false, reply.text);
  const data = reply.data!;

  assert.deepEqual(data.partida, { competencia: "2026-11", patrimonio: "10000.00" });
  assert.deepEqual(data.historico, { retorno_anual_pct: null, meses_de_retorno: 1, aporte_medio_mensal: "2000.00", meses_de_aporte: 1, fonte_do_aporte: "entradas_na_carteira" });
  assert.deepEqual(data.premissas, {
    valores: "nominais",
    aporte_mensal: "2000.00",
    origem_do_aporte: "historico",
    retorno_anual_pct: 10,
    origem_do_retorno: "padrao",
    reajuste_anual_do_aporte_pct: 0,
    inflacao_anual_pct: 4.5,
    variacao_dos_cenarios_pp: 2,
  });
  assert.match(data.avisos[0], /Histórico curto/);
  assert.equal(data.prazo_anos, 10);
  assert.equal(data.competencia_do_resultado, "2036-11");
  assert.equal(data.tabela_anual.length, 10);

  const expected = (annualReturnPercent: number) =>
    project({ startBrl: 10_000, monthlyContribution: 2_000, contributionGrowthPercent: 0, annualReturnPercent, inflationPercent: 4.5, months: 120 })[120].nominalBrl.toFixed(2);
  assert.equal(data.cenarios.pessimista.patrimonio, expected(8));
  assert.equal(data.cenarios.base.patrimonio, expected(10));
  assert.equal(data.cenarios.otimista.patrimonio, expected(12));
  assert.equal(data.tabela_anual.at(-1).base, expected(10));
});

test("projeção com Recebimentos ligada: o aporte é o balanço médio dos meses completos", { skip: !isolated }, async () => {
  await prisma.moduleGrant.create({ data: { userId: dave, module: "INCOME" } });
  const month = await prisma.portfolioMonth.create({ data: { userId: dave, referenceDate: iso("2026-10-01"), status: "REVIEWED" } });

  // Julho não tem salário e outubro só tem o gasto do vale: os dois estão pela metade.
  for (const [reference, net, card] of [
    ["2026-07-01", null, "6000"],
    ["2026-08-01", "12000", "4000"],
    ["2026-09-01", "12000", "5000"],
    ["2026-10-01", "12000", null],
  ] as const) {
    const record = await prisma.incomeMonth.create({
      data: { userId: dave, month: iso(reference), cardSpend: card, mealVoucherSpend: card === null ? "800" : null },
    });
    await prisma.incomeEntry.create({ data: { userId: dave, incomeMonthId: record.id, kind: "MEAL_VOUCHER", amount: "800" } });

    if (net) {
      await prisma.incomePayslip.create({
        data: { userId: dave, incomeMonthId: record.id, kind: "SALARY", employer: "EMPRESA 124", startsOn: iso(reference), endsOn: iso(reference), grossSalary: net, netSalary: net, taxable: true, prorated: false },
      });
    }
  }

  try {
    const reply = await call(dave, "projecao_patrimonio", {});
    assert.equal(reply.isError, false, reply.text);
    // 8.800 e 7.800.
    assert.equal(reply.data!.historico.aporte_medio_mensal, "8300.00");
    assert.equal(reply.data!.historico.meses_de_aporte, 2);
    assert.equal(reply.data!.historico.fonte_do_aporte, "balanco_de_recebimentos");
  } finally {
    await prisma.incomeEntry.deleteMany({ where: { userId: dave } });
    await prisma.incomePayslip.deleteMany({ where: { userId: dave } });
    await prisma.incomeMonth.deleteMany({ where: { userId: dave } });
    await prisma.portfolioMonth.delete({ where: { id: month.id } });
    await prisma.moduleGrant.deleteMany({ where: { userId: dave, module: "INCOME" } });
  }
});

test("projeção com premissas informadas: a conta fecha sem retorno, e valores de hoje descontam a inflação", { skip: !isolated }, async () => {
  const flat = await call(alice, "projecao_patrimonio", { anos: 1, aporte_mensal: 1000, retorno_anual_pct: 0, inflacao_anual_pct: 0, variacao_dos_cenarios_pp: 0 });
  assert.equal(flat.data!.cenarios.base.patrimonio, "22000.00");
  assert.equal(flat.data!.cenarios.base.rendimento, "0.00");
  assert.equal(flat.data!.total_aportado, "12000.00");
  assert.equal(flat.data!.premissas.origem_do_aporte, "informado");
  assert.equal(flat.data!.premissas.origem_do_retorno, "informado");
  assert.deepEqual(flat.data!.avisos, []);
  assert.deepEqual(flat.data!.tabela_anual, [
    { ano: 1, competencia: "2027-11", pessimista: "22000.00", base: "22000.00", otimista: "22000.00", total_aportado: "12000.00" },
  ]);

  const real = await call(alice, "projecao_patrimonio", { anos: 1, aporte_mensal: 0, retorno_anual_pct: 0, inflacao_anual_pct: 100, valores: "de_hoje" });
  assert.equal(real.data!.premissas.valores, "de_hoje");
  assert.equal(real.data!.cenarios.base.patrimonio, "5000.00");
});

test("projeção pela meta: quando chega, meta já atingida e meta fora de alcance", { skip: !isolated }, async () => {
  const assumptions = { aporte_mensal: 1000, retorno_anual_pct: 0, variacao_dos_cenarios_pp: 0 };
  const goal = await call(alice, "projecao_patrimonio", { meta: 13_000, ...assumptions });
  assert.equal(goal.data!.meta, "13000.00");
  assert.equal(goal.data!.prazo_anos, undefined);
  assert.deepEqual(
    [goal.data!.cenarios.base.meses_ate_a_meta, goal.data!.cenarios.base.tempo_ate_a_meta, goal.data!.cenarios.base.mes_da_meta],
    [3, "3 meses", "2027-02"],
  );
  assert.equal(goal.data!.competencia_do_resultado, "2027-02");
  assert.equal(goal.data!.cenarios.base.patrimonio, "13000.00");
  assert.deepEqual(["patrimonio" in goal.data!.cenarios.pessimista, "rendimento" in goal.data!.cenarios.otimista], [false, false], "só o base tem valores");
  assert.equal(goal.data!.tabela_anual.length, 1, "até o fim do ano em que o cenário base chega");

  const reached = await call(alice, "projecao_patrimonio", { meta: 5_000, ...assumptions });
  assert.equal(reached.data!.cenarios.base.tempo_ate_a_meta, "Já atingida");

  const never = await call(alice, "projecao_patrimonio", { meta: 1_000_000_000, ...assumptions, aporte_mensal: 0 });
  assert.deepEqual(
    [never.data!.cenarios.base.meses_ate_a_meta, never.data!.cenarios.base.tempo_ate_a_meta, never.data!.cenarios.base.mes_da_meta],
    [null, "Mais de 50 anos", null],
  );
  assert.equal(never.data!.tabela_anual.length, 50);
  assert.ok(never.data!.avisos.some((warning: string) => warning.includes("não chega à meta em 50 anos")));
});

test("projeção: pedido que não dá para atender é recusado, sem carteira ou sem área também", { skip: !isolated }, async () => {
  for (const args of [{ anos: 5, meta: 1000 }, { anos: 51 }, { retorno: 5 }, { aporte_mensal: -1 }]) {
    const reply = await call(alice, "projecao_patrimonio", args);
    assert.equal(reply.isError, true, JSON.stringify(args));
  }

  assert.equal((await call(bob, "projecao_patrimonio", {})).data!.mensagem, "Não há competências na carteira.");
  assert.match((await call(carol, "projecao_patrimonio", {})).text, /não está ligada/);
});

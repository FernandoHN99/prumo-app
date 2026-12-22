import "../support/env";
import "../support/treasury-stub";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

import { centsToDecimal } from "@/lib/money";
import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { getOvertimeView } from "@/modules/income/application/get-overtime-view";
import { computeHorizons, DEFAULT_FORM, parseForm } from "@/modules/compensation/application/form-model";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { getPortfolioMonths } from "@/modules/portfolio/application/get-portfolio-months";
import { getPositionHistory } from "@/modules/portfolio/application/get-position-history";

// Spec 148, no banco: o que só a tela fazia ou mostrava. Só roda no schema descartável `teste`; o PDF vai para uma pasta
// temporária e o Tesouro é de mentira.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const eva = randomUUID(); // todas as áreas usadas aqui
const caio = randomUUID(); // as mesmas áreas, sem os dados
const nina = randomUUID(); // nenhuma área
const symbol = `T${eva.slice(0, 6).toUpperCase()}`;
let storageRoot = "";
let accountId = "";
let otherAccountId = "";
let assetId = "";
let overtimeId = "";
let incomeId = "";
const dayIds = { wednesday: randomUUID(), saturday: randomUUID() };

before(async () => {
  if (!isolated) return;
  storageRoot = await mkdtemp(path.join(tmpdir(), "mcp-paridade-"));
  process.env.DOCUMENT_STORAGE_DIR = storageRoot;
  await prisma.user.createMany({ data: [eva, caio, nina].map((id) => ({ id, name: "Teste", email: `${id}@example.test` })) });
  await prisma.moduleGrant.createMany({
    data: [eva, caio].flatMap((userId) => (["INVESTMENTS", "INCOME", "CLT_PJ", "DIET_CALCULATOR"] as const).map((module) => ({ userId, module }))),
  });

  // Uma posição com aporte em outubro e valorização em novembro, em duas contas.
  const institution = await prisma.institution.create({ data: { userId: eva, name: "Banco Eva", normalizedName: "banco eva" } });
  accountId = (await prisma.account.create({ data: { userId: eva, institutionId: institution.id, name: "Principal" } })).id;
  const second = await prisma.institution.create({ data: { userId: eva, name: "Corretora Eva", normalizedName: "corretora eva" } });
  otherAccountId = (await prisma.account.create({ data: { userId: eva, institutionId: second.id, name: "Principal" } })).id;
  assetId = (await prisma.asset.create({ data: { userId: eva, normalizedKey: `acao-${eva}`, name: "Ação de teste", ticker: symbol, quoteSymbol: symbol, baseCurrency: "BRL" } })).id;
  for (const [reference, price] of [["2026-10-01", 20], ["2026-11-01", 25]] as const) {
    const month = await prisma.portfolioMonth.create({ data: { userId: eva, referenceDate: new Date(reference), status: reference === "2026-10-01" ? "REVIEWED" : "DRAFT" } });
    const first = reference === "2026-10-01";
    for (const account of [accountId, otherAccountId]) {
      const position = await prisma.position.create({
        data: { userId: eva, portfolioMonthId: month.id, accountId: account, assetId, quantity: "10", openingQuantity: first ? "0" : "10", unitPriceBrl: String(price), totalBrl: String(price * 10) },
      });
      await prisma.positionAllocation.create({ data: { userId: eva, positionId: position.id, assetClass: "Ações", subclass: "Brasil", duration: "Longo", weight: "1" } });
      if (first) {
        await prisma.positionTransaction.create({ data: { userId: eva, positionId: position.id, kind: "CONTRIBUTION", occurredOn: new Date("2026-10-05"), quantity: "10", unitPriceBrl: "20", amountBrl: "200" } });
      }
    }
  }

  // Um mês de folha: quarta com 10 h e sábado com 4 h.
  overtimeId = (
    await prisma.overtimeMonth.create({
      data: { userId: eva, month: new Date("2026-03-01"), startsOn: new Date("2026-02-21"), endsOn: new Date("2026-03-20"), source: "IMPORT", weekdayHours: "2", saturdayHours: "4" },
    })
  ).id;
  await prisma.overtimeDay.createMany({
    data: [
      { id: dayIds.wednesday, userId: eva, overtimeMonthId: overtimeId, date: new Date("2026-03-04"), hours: "10", dayType: "WORKDAY" },
      { id: dayIds.saturday, userId: eva, overtimeMonthId: overtimeId, date: new Date("2026-03-07"), hours: "4", dayType: "SATURDAY" },
    ],
  });

  const launched = await call(eva, "salvar_mes_recebimento", {
    requestId: randomUUID(),
    month: "2026-04",
    cardSpend: "1500,00",
    pixSpend: "",
    mealVoucherSpend: "",
    payslips: [{ kind: "SALARY", label: null, employer: "Empresa Teste", startsOn: "2026-04-01", endsOn: "2026-04-30", gross: "8500.00", net: "6200,50", prorated: false, taxable: true }],
    entries: [{ kind: "MEAL_VOUCHER", label: null, amount: "600.00" }, { kind: "GIFT", label: null, amount: "100.00" }],
    overtime: null,
  });
  incomeId = launched.data.mesId;
});

after(async () => {
  if (!isolated) return;
  const owners = { userId: { in: [eva, caio, nina] } };
  await prisma.position.deleteMany({ where: owners });
  await prisma.asset.deleteMany({ where: owners });
  await prisma.account.deleteMany({ where: owners });
  await prisma.institution.deleteMany({ where: owners });
  await prisma.user.deleteMany({ where: { id: { in: [eva, caio, nina] } } });
  await prisma.userChangeMark.deleteMany({ where: owners });
  await prisma.$disconnect();
  delete process.env.DOCUMENT_STORAGE_DIR;
  await rm(storageRoot, { recursive: true, force: true });
});

type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(userId: string, name: string, args: unknown, scope = "leitura escrita") {
  const principal: McpPrincipal = { connectionId: randomUUID(), userId, clientId: randomUUID(), clientName: "teste", scope };
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, principal);
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: (result.isError ? {} : JSON.parse(text)) as Reply };
}

async function ok(name: string, args: unknown, scope?: string) {
  const reply = await call(eva, name, args, scope);
  assert.equal(reply.isError, false, `${name}: ${reply.text}`);
  return reply.data;
}

test("detalhe_posicao: os números da página da posição, nesta conta e em todas", { skip: !isolated }, async () => {
  const detail = await ok("detalhe_posicao", { accountId, assetId }, "leitura");
  const page = await runAsUser(eva, async () => {
    const months = await getPortfolioMonths();
    return getPositionHistory({ accountId, assetId, months, selected: months.at(-1)! });
  });
  const summary = page!.account.summary;

  assert.equal(detail.mes, "2026-11", "sem mês, a última competência com a posição");
  assert.deepEqual([detail.posicao.valor, detail.posicao.quantidade, detail.posicao.parte_da_carteira_pct], ["250.00", 10, 50]);
  assert.deepEqual([detail.resultado.aplicado, detail.resultado.rendimento_acumulado, detail.resultado.rendimento_acumulado_pct], ["200.00", "50.00", 25]);
  assert.deepEqual([Number(detail.resultado.aplicado), Number(detail.resultado.rendimento_acumulado)], [summary.appliedBrl, summary.gainBrl]);
  assert.equal(Number(detail.no_mes.variacao), summary.monthStep!.changeBrl);
  assert.deepEqual(detail.historico.map((slot: Reply) => [slot.mes, slot.valor]), [["2026-10", "200.00"], ["2026-11", "250.00"]]);
  assert.deepEqual([detail.movimentacoes.length, detail.movimentacoes[0].tipo, detail.outras_contas.length], [1, "CONTRIBUTION", 1]);

  // Em dólar, com ou sem câmbio na competência: o mesmo valor do topo da página.
  assert.equal(detail.posicao.valor_usd, page!.usdRate ? (250 / page!.usdRate).toFixed(2) : null);

  const all = await ok("detalhe_posicao", { accountId, assetId, contas: "todas" });
  assert.deepEqual([all.posicao.valor, all.resultado.aplicado, all.movimentacoes.length], ["500.00", "400.00", 2]);
  assert.equal((await ok("detalhe_posicao", { accountId, assetId, mes: "2026-10" })).posicao.valor, "200.00");
  assert.match((await call(eva, "detalhe_posicao", { accountId, assetId, mes: "2025-01" })).text, /Não há competência em 2025-01/);
  assert.match((await call(caio, "detalhe_posicao", { accountId, assetId })).text, /Posição não encontrada/, "a posição de outra conta não aparece");
});

test("criar_metas_padrao: cria uma vez, e depois nada muda", { skip: !isolated }, async () => {
  assert.match((await call(caio, "criar_metas_padrao", {})).text, /Ainda não há posições/);
  const created = await ok("criar_metas_padrao", {});
  assert.match(created.mensagem, /criadas/);
  assert.ok(created.mudancas.metas.incluidas.length > 1);
  const plans = await prisma.targetPlan.count({ where: { userId: eva } });
  assert.match((await ok("criar_metas_padrao", {})).mensagem, /Já existe/);
  assert.equal(await prisma.targetPlan.count({ where: { userId: eva } }), plans);
});

test("listar_titulos_tesouro: só os que não venceram, com o que verificar_ticker pede", { skip: !isolated }, async () => {
  const list = await ok("listar_titulos_tesouro", {}, "leitura");
  assert.deepEqual(list.titulos.map((bond: Reply) => bond.nome), ["Tesouro Selic 2091", "Tesouro Prefixado 2092"]);
  assert.deepEqual([list.titulos[0].preco, list.titulos[0].coinId], ["15000.50", "Tesouro Selic|2091-03-01"]);
  assert.equal((await ok("listar_titulos_tesouro", { busca: "prefixado 2092" })).total, 1);
});

test("resumo_renda: totais, médias e balanço do ano", { skip: !isolated }, async () => {
  const year = await ok("resumo_renda", { ano: 2026 }, "leitura");
  assert.deepEqual(year.totais, { entradas: "6900.50", saidas: "1500.00", balanco: "5400.50", bruto: "8500.00", bruto_tributavel: "8500.00", taxa_de_poupanca_pct: 78 });
  assert.deepEqual([year.meses.length, year.meses[0].gasto_pix, year.colunas.gasto_pix.media, year.colunas.outras_entradas.total], [1, null, null, "100.00"]);
  assert.match((await ok("resumo_renda", { ano: 2020 })).mensagem, /Não há mês lançado em 2020. Anos: 2026\./);

  // Um mês só com gasto: o que não foi lançado é nulo, e não zero.
  await ok("salvar_mes_recebimento", { requestId: randomUUID(), month: "2025-07", cardSpend: "50.00", pixSpend: "", mealVoucherSpend: "", payslips: [], entries: [], overtime: null });
  const [spendOnly] = (await ok("resumo_renda", { ano: 2025 })).meses;
  assert.deepEqual([spendOnly.bruto, spendOnly.liquido_dos_holerites, spendOnly.va_vr_recebido, spendOnly.entradas, spendOnly.saidas], [null, null, null, "0.00", "50.00"]);
});

test("resumo_horas_extras e corrigir_dias_folha: a conciliação da tela, e o dia corrigido refaz as horas", { skip: !isolated }, async () => {
  const [screen] = (await runAsUser(eva, () => getOvertimeView())).months;
  const summary = await ok("resumo_horas_extras", { ano: 2026 }, "leitura");
  assert.deepEqual([summary.resumo.horas_lancadas, summary.resumo.horas_vencidas, summary.meses[0].situacao], [6, 6, "Não pago"]);
  assert.equal(summary.meses[0].valor_em_aberto, centsToDecimal(screen.openValueCents!));

  const month = await ok("resumo_horas_extras", { mes: "2026-03" });
  assert.deepEqual(month.dias_da_folha.map((day: Reply) => [day.id, day.tipo, day.horas_extras]), [[dayIds.wednesday, "WORKDAY", 2], [dayIds.saturday, "SATURDAY", 4]]);
  assert.equal((await call(eva, "resumo_horas_extras", { mes: "2026-03", ano: 2026 })).isError, true);
  assert.match((await call(eva, "resumo_horas_extras", { mes: "2026-05" })).text, /Não há horas extras/);

  const change = { id: overtimeId, dias: [{ dayId: dayIds.wednesday, dayType: "HOLIDAY" }] };
  assert.equal((await call(eva, "corrigir_dias_folha", change, "leitura")).isError, true, "só leitura não grava");
  assert.match((await call(caio, "corrigir_dias_folha", change)).text, /Mês não encontrado/);
  assert.equal((await call(eva, "corrigir_dias_folha", { ...change, dias: [change.dias[0], change.dias[0]] })).isError, true);
  assert.equal((await prisma.overtimeDay.findUniqueOrThrow({ where: { id: dayIds.wednesday } })).dayType, "WORKDAY");

  const changed = await ok("corrigir_dias_folha", change);
  assert.equal(changed.mudancas.diasDaFolha.alteradas.length, 1);
  const stored = await prisma.overtimeMonth.findUniqueOrThrow({ where: { id: overtimeId } });
  assert.deepEqual([stored.weekdayHours.toNumber(), stored.holidayHours.toNumber(), stored.saturdayHours.toNumber(), stored.source], [0, 10, 4, "IMPORT"]);

  // Um dia que não é do mês desfaz a chamada inteira.
  const mixed = { id: overtimeId, dias: [{ dayId: dayIds.saturday, dayType: "SUNDAY" }, { dayId: randomUUID(), dayType: "SUNDAY" }] };
  assert.match((await call(eva, "corrigir_dias_folha", mixed)).text, /Dia não encontrado/);
  assert.equal((await prisma.overtimeDay.findUniqueOrThrow({ where: { id: dayIds.saturday } })).dayType, "SATURDAY");
});

test("apagar_pdf_holerite: duas etapas, e só o PDF sai", { skip: !isolated }, async () => {
  const key = `teste-mcp/${randomUUID()}.pdf`;
  await mkdir(path.dirname(path.join(storageRoot, key)), { recursive: true });
  await writeFile(path.join(storageRoot, key), "%PDF-1.4 teste");
  const document = await prisma.incomeDocument.create({
    data: { userId: eva, incomeMonthId: incomeId, kind: "PAYSLIP", name: "holerite.pdf", sizeBytes: 14, sha256: randomUUID(), storage: "disk", storageKey: key },
  });
  const args = { mesId: incomeId, documentoId: document.id };

  const preview = await ok("apagar_pdf_holerite", args);
  assert.equal(preview.resumo.pdf.nome, "holerite.pdf");
  assert.doesNotMatch(JSON.stringify(preview), /storageKey|teste-mcp/);
  assert.ok(existsSync(path.join(storageRoot, key)), "a primeira etapa não apaga");
  assert.match((await call(caio, "apagar_pdf_holerite", args)).text, /PDF não encontrado/);
  assert.equal((await call(caio, "apagar_pdf_holerite", { ...args, confirmacao: preview.codigo_de_confirmacao })).isError, true);

  await ok("apagar_pdf_holerite", { ...args, confirmacao: preview.codigo_de_confirmacao });
  assert.equal(existsSync(path.join(storageRoot, key)), false);
  assert.equal(await prisma.incomeDocument.count({ where: { id: document.id } }), 0);
  assert.deepEqual([await prisma.incomeMonth.count({ where: { id: incomeId } }), await prisma.incomePayslip.count({ where: { incomeMonthId: incomeId } })], [1, 1]);
});

test("calculadoras: fazem a conta da tela sem gravar", { skip: !isolated }, async () => {
  const clt = await ok("calcular_clt_pj", { partir_de: "clt", valor: 10000 }, "leitura");
  assert.deepEqual(clt.prazos.map((horizon: Reply) => horizon.meses), [6, 12, 60]);
  const parsed = parseForm({ ...DEFAULT_FORM, cltAmount: "10000,00" });
  assert.ok(parsed.kind === "ready");
  const year = computeHorizons(parsed.inputs, "rights")[1].result;
  assert.ok(year.ok && year.kind === "invoice");
  assert.deepEqual(
    [clt.prazos[1].nota_pj_equivalente_por_mes, clt.prazos[1].liquido_pj_por_mes, clt.prazos[1].clt_no_prazo.total, clt.prazos[1].clt_no_prazo.fgts, clt.prazos[1].pj_no_prazo.total],
    [year.equivalent, year.monthlyCash, year.clt.total, year.clt.fgts, year.pj.total].map((value) => value.toFixed(2)),
  );
  assert.match((await call(eva, "calcular_clt_pj", { partir_de: "clt", valor: 8500.555 })).text, /duas casas/);
  assert.equal((await call(eva, "calcular_clt_pj", { partir_de: "clt", valor: 10000, inventado: 1 })).isError, true);

  const diet = await ok("calcular_dieta", { sexo: "masculino", idade: 30, peso_kg: 80, altura_cm: 180, atividade: "moderate", objetivo: "manter" }, "leitura");
  assert.deepEqual([diet.taxa_metabolica_basal_kcal, diet.gasto_diario_kcal, diet.meta_kcal, diet.variacao_de_peso_estimada_kg_por_semana], [1780, 2759, 2759, 0]);
  assert.deepEqual([diet.macros.proteina_g, diet.macros.gordura_g], [200, 48]);
});

test("sem a área ligada, nenhuma das ferramentas novas responde", { skip: !isolated }, async () => {
  const requests: [string, unknown][] = [
    ["detalhe_posicao", { accountId, assetId }],
    ["listar_titulos_tesouro", {}],
    ["criar_metas_padrao", {}],
    ["resumo_renda", {}],
    ["resumo_horas_extras", {}],
    ["corrigir_dias_folha", { id: overtimeId, dias: [{ dayId: dayIds.saturday, dayType: "SUNDAY" }] }],
    ["apagar_pdf_holerite", { mesId: incomeId, documentoId: randomUUID() }],
    ["calcular_clt_pj", { partir_de: "pj", valor: 10000 }],
    ["calcular_dieta", { sexo: "feminino", idade: 30, peso_kg: 60, altura_cm: 165, atividade: "light", objetivo: "perder" }],
  ];
  for (const [name, args] of requests) {
    const reply = await call(nina, name, args);
    assert.equal(reply.isError, true, name);
    assert.match(reply.text, /Área não disponível/, name);
  }
});

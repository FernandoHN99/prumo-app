import assert from "node:assert/strict";
import { test } from "node:test";

import { annexFor, pjInvoiceFromNet, pjNet, simplesRate, type PjCompany } from "@/modules/compensation/domain/pj";

// Spec 114: o lado PJ. Valores esperados feitos à mão sobre os Anexos III e V do
// Simples Nacional e a tabela de 2026 do pró-labore.

const close = (actual: number, expected: number, tolerance = 0.011) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `esperado ${expected}, veio ${actual}`);

const simples: PjCompany = { regime: { kind: "simples" }, proLabore: { kind: "auto" }, fixedCostsMonthly: 400 };

test("alíquota efetiva do Simples: (RBT12 × alíquota − parcela a deduzir) ÷ RBT12", () => {
  close(simplesRate(252000, "III"), 0.074857, 1e-6);
  close(simplesRate(252000, "V"), 0.162143, 1e-6);
  close(simplesRate(180000, "III"), 0.06, 1e-9);
  close(simplesRate(0, "III"), 0.06, 1e-9);
});

test("com Fator R de 28% ou mais vale o Anexo III; abaixo, o V", () => {
  assert.equal(annexFor(0.28), "III");
  assert.equal(annexFor(0.2799), "V");
});

test("nota de R$ 21.000 em 12 meses: Anexo III, DAS, pró-labore de 28% e o líquido mensal", () => {
  const result = pjNet({ invoice: 21000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples });

  assert.equal(result.annex, "III");
  close(result.factorR ?? 0, 0.28, 1e-9);
  close(result.das, 18864);
  close(result.proLaboreMonthly, 5880);
  close(result.proLaboreInss, 646.8);
  close(result.proLaboreIrrf, 334.67);
  close(result.dividendWithholding, 0);
  close(result.net / 12, 18046.53, 0.011);
});

test("o mês de férias sem remuneração tira uma nota e muda a faixa do Simples", () => {
  const result = pjNet({ invoice: 21000, invoices: 11, months: 12, steadyInvoicesPerYear: 11, company: simples });

  close(result.revenue, 231000);
  close(result.das, 16512);
});

test("pró-labore baixo derruba o Fator R e leva ao Anexo V", () => {
  const company: PjCompany = { ...simples, proLabore: { kind: "fixed", monthly: 1621 } };
  const result = pjNet({ invoice: 10000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company });

  assert.equal(result.annex, "V");
  close(result.factorR ?? 0, 0.1621, 1e-9);
});

test("alíquota livre: DAS é a alíquota sobre a receita, e pró-labore zero não paga INSS", () => {
  const company: PjCompany = {
    regime: { kind: "flat", rate: 0.06 },
    proLabore: { kind: "fixed", monthly: 0 },
    fixedCostsMonthly: 300,
  };
  const result = pjNet({ invoice: 10000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company });

  assert.equal(result.annex, null);
  close(result.net / 12, 9100);
});

test("dividendos acima de R$ 50 mil por mês levam 10% de retenção; abaixo disso, nada", () => {
  const high = pjNet({ invoice: 100000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples });

  assert.ok(high.distributionMonthly > 50000);
  close(high.dividendWithholding, 0.1 * 12 * high.distributionMonthly, 0.5);

  const low = pjNet({ invoice: 21000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples });

  assert.equal(low.dividendWithholding, 0);
});

test("período parcial: custos fixos e pró-labore por mês do período, DAS pela alíquota do ano estável", () => {
  const result = pjNet({ invoice: 21000, invoices: 6, months: 6, steadyInvoicesPerYear: 11, company: simples });

  close(result.fixedCosts, 2400);
  close(result.das, 6 * 21000 * simplesRate(231000, "III"));
});

test("receita anual acima de R$ 4,8 milhões sai do limite do Simples e isso é sinalizado", () => {
  const result = pjNet({ invoice: 500000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples });

  assert.equal(result.exceedsSimplesLimit, true);
});

test("do líquido à nota: o líquido médio mensal de um ano estável devolve a mesma nota", () => {
  const net = pjNet({ invoice: 21000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples }).net / 12;

  close(pjInvoiceFromNet(net, simples, 12) ?? 0, 21000, 1);
});

test("do líquido à nota com um mês de férias sem remuneração: onze notas por ano", () => {
  const net = pjNet({ invoice: 21000, invoices: 11, months: 12, steadyInvoicesPerYear: 11, company: simples }).net / 12;

  close(pjInvoiceFromNet(net, simples, 11) ?? 0, 21000, 1);
});

test("líquido que nenhuma nota paga os custos dá zero, e líquido fora da busca dá nulo", () => {
  assert.equal(pjInvoiceFromNet(-5000, simples, 12), 0);
  assert.equal(pjInvoiceFromNet(1e9, simples, 12), null);
});

// Achado da revisão do Codex (2026-11-18): com pró-labore informado, passar de 28% de Fator R derruba o líquido de
// repente (Anexo III para o V), e a bisseção sobre a faixa inteira devolvia a segunda solução, bem mais cara. A nota
// equivalente tem de ser a MENOR que dá o líquido pedido.

const smallestInvoice = (netAt: (invoice: number) => number, target: number, limit: number, step: number) => {
  for (let invoice = 0; invoice < limit; invoice += step) {
    if (netAt(invoice) >= target) return invoice;
  }
  return Number.POSITIVE_INFINITY;
};

test("pró-labore informado: o líquido pedido acha a menor nota, mesmo com a queda do Fator R (Anexo III para o V)", () => {
  const fixed: PjCompany = { regime: { kind: "simples" }, proLabore: { kind: "fixed", monthly: 5600 }, fixedCostsMonthly: 400 };
  const netAt = (invoice: number) =>
    pjNet({ invoice, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: fixed }).net / 12;

  // Acima de R$ 20.000 de nota o Fator R cai abaixo de 28%: o líquido de R$ 20.100 é menor que o de R$ 19.700.
  assert.ok(netAt(20100) < netAt(19700));

  for (const target of [14000, 16000, 17000, 17300, 17500]) {
    const found = pjInvoiceFromNet(target, fixed, 12);
    const brute = smallestInvoice(netAt, target, 60000, 1);

    assert.ok(found !== null, `líquido ${target}`);
    assert.ok(found <= brute + 1, `líquido ${target}: veio ${found}, a menor é ${brute}`);
    assert.ok(netAt(found) >= target - 1, `líquido ${target}: a nota ${found} não chega lá`);
  }
});

test("dividendos acima de R$ 50 mil por mês: a retenção de 10% também cria um salto, e a menor nota continua sendo achada", () => {
  const netAt = (invoice: number) =>
    pjNet({ invoice, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples }).net / 12;
  // Acha onde a retenção entra e escolhe líquidos dentro da faixa em que o salto esconde a menor solução.
  let jump = 0;
  for (let invoice = 60000; invoice < 120000; invoice += 10) {
    if (netAt(invoice + 10) < netAt(invoice) - 100) {
      jump = invoice;
      break;
    }
  }

  assert.ok(jump > 0, "a retenção de dividendos deveria derrubar o líquido em algum ponto");
  const before = netAt(jump);
  const after = netAt(jump + 10);

  for (const target of [after + 100, (after + before) / 2, before - 100]) {
    const found = pjInvoiceFromNet(target, simples, 12);
    const brute = smallestInvoice(netAt, target, 200000, 5);

    assert.ok(found !== null, `líquido ${Math.round(target)}`);
    assert.ok(found <= brute + 5, `líquido ${Math.round(target)}: veio ${found}, a menor é ${brute}`);
  }
});

test("receita acima do limite do Simples é sinalizada em cada ano, também com reajuste", () => {
  assert.equal(
    pjNet({ invoice: 450000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples }).exceedsSimplesLimit,
    true,
  );
  assert.equal(
    pjNet({ invoice: 21000, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples }).exceedsSimplesLimit,
    false,
  );
});

test("acima de R$ 3,6 milhões por ano o ISS sai do DAS: a conta é sinalizada antes mesmo do limite de R$ 4,8 milhões", () => {
  const at = (invoice: number) =>
    pjNet({ invoice, invoices: 12, months: 12, steadyInvoicesPerYear: 12, company: simples }).exceedsSimplesLimit;

  assert.equal(at(290000), false); // 3,48 milhões
  assert.equal(at(310000), true); // 3,72 milhões
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { fgtsWithdrawal, netMonthly, thirteenthNet, vacationThirdNet } from "@/modules/compensation/domain/clt";
import {
  cltValue,
  equivalentClt,
  equivalentPj,
  pjValue,
  type Assumptions,
  type CltOffer,
  type Mode,
  type PjBase,
} from "@/modules/compensation/domain/comparison";
import { pjNet, type PjCompany } from "@/modules/compensation/domain/pj";

// Spec 114: valor de cada proposta num prazo e a equivalência entre os lados.

const close = (actual: number, expected: number, tolerance = 0.011) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `esperado ${expected}, veio ${actual}`);

const company: PjCompany = { regime: { kind: "simples" }, proLabore: { kind: "auto" }, fixedCostsMonthly: 400 };
const assumptions: Assumptions = { company, vacationDaysOff: 30, fgtsAnnualReturn: 0.05, fgtsBirthday: true };

const clt: CltOffer = {
  gross: 15000,
  dependents: 0,
  healthDiscount: 0,
  mealVoucher: 1200,
  healthPlan: 900,
  other: 0,
  annualBonusNet: 0,
  annualRaise: 0,
};

const pjBase: PjBase = {
  extraInvoices: 0,
  paidVacationDays: 0,
  mealVoucher: 0,
  healthPlan: 0,
  other: 0,
  annualBonusNet: 0,
  annualRaise: 0,
};

const monthlyRate = 1.05 ** (1 / 12) - 1;
const deposit = (1200 * (1 + 1 / 12 + 1 / 36)) / 1; // 8% de 15.000 sobre salário, 13º e 1/3
const balanceAfter = (months: number) => (deposit * ((1 + monthlyRate) ** months - 1)) / monthlyRate;

test("CLT antes de 1 ano, no bolso: salário, benefícios e o 13º proporcional; sem férias, 1/3 nem FGTS", () => {
  const value = cltValue(clt, assumptions, 6, "pocket");

  close(value.salary, 6 * netMonthly(15000));
  close(value.mealVoucher, 7200);
  close(value.healthPlan, 5400);
  // A lei paga o 13º proporcional em dinheiro, em novembro e dezembro, mesmo no primeiro ano.
  close(value.thirteenth, thirteenthNet(7500));
  assert.equal(value.vacation, 0);
  assert.equal(value.vacationThird, 0);
  assert.equal(value.fgts, 0);
});

test("o 13º proporcional conta igual nos dois modos, em qualquer prazo; o que separa os modos são as férias e o FGTS", () => {
  for (const months of [3, 6, 9, 12, 18, 60]) {
    const pocket = cltValue(clt, assumptions, months, "pocket");
    const rights = cltValue(clt, assumptions, months, "rights");

    close(pocket.thirteenth, rights.thirteenth, 0.01);
    // INSS e IRRF incidem sobre o 13º proporcional de cada ano-calendário, não sobre o integral vezes a fração.
    const years = Math.floor(months / 12);
    const rest = months - years * 12;

    close(pocket.thirteenth, years * thirteenthNet(15000) + (rest > 0 ? thirteenthNet((15000 * rest) / 12) : 0), 0.01);
  }
});

test("o 13º pago pelo PJ (nota extra) também conta proporcional antes de 1 ano, no bolso", () => {
  const plain = pjValue({ invoice: 21000, ...pjBase }, assumptions, 6, "pocket");
  const withExtra = pjValue({ invoice: 21000, ...pjBase, extraInvoices: 1 }, assumptions, 6, "pocket");

  assert.equal(plain.thirteenth, 0);
  assert.ok(withExtra.thirteenth > 0);
  assert.ok(withExtra.total > plain.total);
  // Meia nota extra em seis meses: o líquido dela é uns 10 mil, não o ano inteiro.
  assert.ok(withExtra.thirteenth < 0.6 * (withExtra.salary + withExtra.thirteenth));
});

test("o PJ que paga um 13º pede uma nota menor também antes de 1 ano, no bolso", () => {
  const plain = equivalentPj(clt, pjBase, assumptions, 6, "pocket");
  const withExtra = equivalentPj(clt, { ...pjBase, extraInvoices: 1 }, assumptions, 6, "pocket");

  assert.ok(plain.ok && withExtra.ok);
  assert.ok(withExtra.invoice < plain.invoice);
});

test("CLT antes de 1 ano, com direitos: 13º e 1/3 proporcionais e o saldo do FGTS com correção", () => {
  const value = cltValue(clt, assumptions, 6, "rights");

  close(value.thirteenth, thirteenthNet(7500));
  close(value.vacationThird, 0.5 * vacationThirdNet(15000));
  // O salário do mês de descanso (meio mês até aqui) sai da linha do salário e vai para a das férias.
  close(value.vacation, 0.5 * netMonthly(15000));
  close(value.salary, 5.5 * netMonthly(15000));
  close(value.fgts, balanceAfter(6), 0.5);
});

test("CLT em 1 ano, no bolso: 13º e 1/3 inteiros e um saque-aniversário", () => {
  const value = cltValue(clt, assumptions, 12, "pocket");

  close(value.thirteenth, thirteenthNet(15000));
  close(value.vacationThird, vacationThirdNet(15000));
  close(value.vacation, netMonthly(15000));
  close(value.salary, 11 * netMonthly(15000));
  close(value.fgts, fgtsWithdrawal(balanceAfter(12)), 0.5);
});

test("sem saque-aniversário, o FGTS não sai da conta durante o contrato: zero no bolso, saldo inteiro com direitos", () => {
  const without = { ...assumptions, fgtsBirthday: false };

  for (const months of [12, 60]) {
    assert.equal(cltValue(clt, without, months, "pocket").fgts, 0);
    // Sem saque o saldo fica inteiro; com saque, o que saiu não rende mais dentro do FGTS (e não é reinvestido).
    // Em 12 meses o saque é o último ato do período (sem rendimento depois), então empata; dali em diante o saldo sem saque rende mais.
    assert.ok(cltValue(clt, without, months, "rights").fgts >= cltValue(clt, assumptions, months, "rights").fgts - 0.01);
  }
});

test("sem saque-aniversário, a CLT vale menos no bolso e a nota equivalente cai", () => {
  const without = { ...assumptions, fgtsBirthday: false };
  const withBirthday = equivalentPj(clt, pjBase, assumptions, 12, "pocket");
  const noBirthday = equivalentPj(clt, pjBase, without, 12, "pocket");

  assert.ok(withBirthday.ok && noBirthday.ok);
  assert.ok(noBirthday.invoice < withBirthday.invoice);
});

test("o total é a soma das linhas, e os direitos nunca valem menos que o bolso", () => {
  for (const months of [6, 12, 60]) {
    const pocket = cltValue(clt, assumptions, months, "pocket");
    const rights = cltValue(clt, assumptions, months, "rights");
    const sum =
      rights.salary +
      rights.thirteenth +
      rights.vacation +
      rights.vacationThird +
      rights.mealVoucher +
      rights.healthPlan +
      rights.other +
      rights.bonus +
      rights.fgts;

    close(rights.total, sum, 0.01);
    assert.ok(rights.total >= pocket.total, `${months} meses`);
  }
});

test("reajuste anual da CLT entra por ano de contrato", () => {
  const raised = cltValue({ ...clt, annualRaise: 0.1 }, assumptions, 24, "pocket");

  // Doze salários por ano de contrato: onze de trabalho e um de férias, cada ano no seu reajuste.
  close(raised.salary + raised.vacation, 12 * netMonthly(15000) + 12 * netMonthly(16500));
  close(raised.vacation, netMonthly(15000) + netMonthly(16500));
});

test("CLT que tira só 15 dias de férias: meio mês de salário na linha das férias", () => {
  const value = cltValue(clt, { ...assumptions, vacationDaysOff: 15 }, 12, "pocket");

  close(value.vacation, 0.5 * netMonthly(15000));
  close(value.salary + value.vacation, 12 * netMonthly(15000));
});

test("o salário que a CLT paga no descanso não existe no PJ sem férias pagas: a linha das férias do PJ fica zerada", () => {
  const value = pjValue({ invoice: 21000, ...pjBase }, assumptions, 12, "rights");

  assert.equal(value.vacation, 0);
  assert.equal(value.vacationThird, 0);
});

test("PJ com 30 dias de férias sem remuneração fatura 11 notas por ano", () => {
  const value = pjValue({ invoice: 21000, ...pjBase }, assumptions, 12, "rights");
  const expected = pjNet({ invoice: 21000, invoices: 11, months: 12, steadyInvoicesPerYear: 11, company }).net;

  close(value.total, expected, 0.01);
  assert.equal(value.vacation, 0);
});

test("PJ antes de 1 ano, no bolso: ainda não tirou férias, então fatura todos os meses", () => {
  const value = pjValue({ invoice: 21000, ...pjBase }, assumptions, 6, "pocket");
  const expected = pjNet({ invoice: 21000, invoices: 6, months: 6, steadyInvoicesPerYear: 11, company }).net;

  close(value.total, expected, 0.01);
});

test("PJ com férias pagas e nota extra mostra essas linhas separadas", () => {
  const value = pjValue({ invoice: 21000, ...pjBase, paidVacationDays: 30, extraInvoices: 1 }, assumptions, 12, "rights");

  assert.ok(value.vacation > 0);
  assert.ok(value.thirteenth > 0);
  assert.equal(value.vacationThird, 0);
});

const horizons: Array<[number, Mode]> = [
  [6, "pocket"],
  [6, "rights"],
  [12, "pocket"],
  [12, "rights"],
  [60, "pocket"],
  [60, "rights"],
];

test("a nota equivalente fecha a conta com a CLT em todos os prazos e modos", () => {
  for (const [months, mode] of horizons) {
    const result = equivalentPj(clt, pjBase, assumptions, months, mode);

    assert.ok(result.ok, `${months} meses, ${mode}`);
    const pj = pjValue({ invoice: result.invoice, ...pjBase }, assumptions, months, mode);

    close(pj.total, cltValue(clt, assumptions, months, mode).total, 1);
  }
});

test("o bruto equivalente de uma nota volta ao bruto de origem (a conta é simétrica)", () => {
  for (const [months, mode] of horizons) {
    const forward = equivalentPj(clt, pjBase, assumptions, months, mode);

    assert.ok(forward.ok);
    const cltBase: Omit<CltOffer, "gross"> = clt;
    const back = equivalentClt({ invoice: forward.invoice, ...pjBase }, cltBase, assumptions, months, mode);

    assert.ok(back.ok, `${months} meses, ${mode}`);
    close(back.gross, 15000, 1);
    close(back.net, netMonthly(back.gross, 0, 0), 0.01);
  }
});

test("antes de 1 ano a CLT vale menos no bolso: a nota equivalente é menor que a de 1 ano", () => {
  const short = equivalentPj(clt, pjBase, assumptions, 6, "pocket");
  const year = equivalentPj(clt, pjBase, assumptions, 12, "pocket");

  assert.ok(short.ok && year.ok);
  assert.ok(short.invoice < year.invoice);
});

test("em 5 anos com direitos, o rendimento do FGTS deixa a equivalência igual ou maior que a de 1 ano", () => {
  const year = equivalentPj(clt, pjBase, assumptions, 12, "rights");
  const five = equivalentPj(clt, pjBase, assumptions, 60, "rights");

  assert.ok(year.ok && five.ok);
  assert.ok(five.invoice >= year.invoice - 1);
});

test("um bruto maior pede uma nota maior", () => {
  const low = equivalentPj({ ...clt, gross: 10000 }, pjBase, assumptions, 12, "rights");
  const high = equivalentPj({ ...clt, gross: 20000 }, pjBase, assumptions, 12, "rights");

  assert.ok(low.ok && high.ok);
  assert.ok(high.invoice > low.invoice);
});

test("o PJ que oferece VA/VR, férias pagas ou 13º pede uma nota menor", () => {
  const plain = equivalentPj(clt, pjBase, assumptions, 12, "rights");
  const withMeal = equivalentPj(clt, { ...pjBase, mealVoucher: 1200 }, assumptions, 12, "rights");
  const withVacation = equivalentPj(clt, { ...pjBase, paidVacationDays: 30 }, assumptions, 12, "rights");
  const withThirteenth = equivalentPj(clt, { ...pjBase, extraInvoices: 1 }, assumptions, 12, "rights");

  assert.ok(plain.ok && withMeal.ok && withVacation.ok && withThirteenth.ok);
  assert.ok(plain.invoice - withMeal.invoice > 1200 && plain.invoice - withMeal.invoice < 2000);
  assert.ok(withVacation.invoice < plain.invoice);
  assert.ok(withThirteenth.invoice < plain.invoice);
});

test("sem equivalente dentro do limite, a conta diz isso em vez de devolver um número", () => {
  const result = equivalentPj({ ...clt, gross: 50_000_000 }, pjBase, assumptions, 12, "rights");

  assert.equal(result.ok, false);
});

test("a nota equivalente é a menor que fecha a conta, mesmo com pró-labore informado e a queda do Fator R", () => {
  const fixed: Assumptions = {
    ...assumptions,
    company: { regime: { kind: "simples" }, proLabore: { kind: "fixed", monthly: 5600 }, fixedCostsMonthly: 400 },
  };

  for (const gross of [9000, 11000, 13000, 15000, 17000]) {
    for (const months of [12, 60]) {
      const offer = { ...clt, gross };
      const target = cltValue(offer, fixed, months, "rights").total;
      const found = equivalentPj(offer, pjBase, fixed, months, "rights");

      assert.ok(found.ok, `bruto ${gross}, ${months} meses`);

      // Busca fina: nenhuma nota menor que 0,5% abaixo da achada chega ao valor da CLT.
      for (let invoice = 0; invoice < found.invoice * 0.995; invoice += 25) {
        assert.ok(
          pjValue({ ...pjBase, invoice }, fixed, months, "rights").total < target,
          `bruto ${gross}, ${months} meses: a nota ${invoice} já fecha, mas veio ${found.invoice}`,
        );
      }
    }
  }
});

test("o limite do Simples chega ao resultado: sinalizado quando a receita passa de R$ 4,8 milhões em qualquer ano", () => {
  const over = pjValue({ invoice: 450000, ...pjBase }, assumptions, 12, "rights");
  const under = pjValue({ invoice: 21000, ...pjBase }, assumptions, 12, "rights");

  assert.equal(over.exceedsSimplesLimit, true);
  assert.equal(under.exceedsSimplesLimit, false);
  assert.equal(cltValue(clt, assumptions, 12, "rights").exceedsSimplesLimit, false);

  // O reajuste leva o segundo ano para cima do limite (R$ 3,6 milhões, acima do qual o ISS sai do DAS): com 11 notas
  // por ano (30 dias de férias sem remuneração), 300 mil dão 3,3 mi no primeiro ano e 3,96 mi no segundo.
  const raised = { invoice: 300000, ...pjBase, annualRaise: 0.2 };

  assert.equal(pjValue(raised, assumptions, 12, "rights").exceedsSimplesLimit, false);
  assert.equal(pjValue(raised, assumptions, 24, "rights").exceedsSimplesLimit, true);

  // Com alíquota livre não há limite do Simples.
  const flat: Assumptions = { ...assumptions, company: { ...company, regime: { kind: "flat", rate: 0.06 } } };

  assert.equal(pjValue({ invoice: 450000, ...pjBase }, flat, 12, "rights").exceedsSimplesLimit, false);
});

test("com saque-aniversário, Todos os direitos soma o saldo que sobrou e o que foi sacado, sem reinvestir os saques", () => {
  const rights = cltValue(clt, assumptions, 60, "rights").fgts;
  const noWithdrawals = cltValue(clt, { ...assumptions, fgtsBirthday: false }, 60, "rights").fgts;
  const withdrawn = cltValue(clt, assumptions, 60, "pocket").fgts;

  // Achado da revisão do Codex: antes contava o saldo como se nada tivesse sido sacado (R$ 90.418).
  assert.ok(rights < noWithdrawals);
  assert.ok(rights > withdrawn);
  close(rights, 88160, 60);
});

test("a nota equivalente é a menor também no período parcial do bolso, onde a retenção de dividendos cai em outra nota", () => {
  const offer = { ...clt, gross: 82843.66, mealVoucher: 0, healthPlan: 0 };
  const target = cltValue(offer, assumptions, 6, "pocket").total;
  const found = equivalentPj(offer, pjBase, assumptions, 6, "pocket");

  assert.ok(found.ok);

  for (let invoice = 0; invoice < found.invoice * 0.995; invoice += 25) {
    assert.ok(
      pjValue({ ...pjBase, invoice }, assumptions, 6, "pocket").total < target,
      `a nota ${invoice} já fecha, mas veio ${found.invoice}`,
    );
  }
});

test("renda anual acima de R$ 600 mil, nos dois lados, sinaliza o imposto mínimo que a conta não considera", () => {
  assert.equal(cltValue({ ...clt, gross: 50000 }, assumptions, 12, "rights").mayOweMinimumTax, true);
  assert.equal(cltValue(clt, assumptions, 12, "rights").mayOweMinimumTax, false);
  assert.equal(pjValue({ invoice: 90000, ...pjBase }, assumptions, 12, "rights").mayOweMinimumTax, true);
  assert.equal(pjValue({ invoice: 21000, ...pjBase }, assumptions, 12, "rights").mayOweMinimumTax, false);
});

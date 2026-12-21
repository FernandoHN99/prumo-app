import assert from "node:assert/strict";
import { test } from "node:test";

import {
  fgtsMonthlyDeposit,
  fgtsWithdrawal,
  grossFromNet,
  inss,
  irrf,
  netMonthly,
  thirteenthNet,
  vacationThirdNet,
} from "@/modules/compensation/domain/clt";

// Spec 114: o lado CLT da calculadora. Os valores esperados saem de contas feitas
// à mão sobre as tabelas de 2026 (INSS por faixa, IRRF com o redutor da Lei
// 15.270 e saque-aniversário do FGTS), não do próprio código.

const close = (actual: number, expected: number, tolerance = 0.011) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `esperado ${expected}, veio ${actual}`);

test("INSS soma cada faixa pela alíquota dela e para no teto", () => {
  close(inss(0), 0);
  close(inss(1000), 75);
  close(inss(3000), 248.6);
  close(inss(10000), 988.09);
  close(inss(50000), 988.09);
});

test("IRRF: quem ganha até R$ 5.000 é isento pelo redutor", () => {
  close(irrf(3000, inss(3000)), 0);
  close(irrf(5000, inss(5000)), 0);
});

test("IRRF: o redutor some de forma contínua entre R$ 5.000 e R$ 7.350", () => {
  close(irrf(5400, inss(5400)), 149.65);
  close(irrf(6000, inss(6000)), 385.1);
  close(irrf(7350, inss(7350)), 884.13);
});

test("IRRF: acima de R$ 7.350 vale a tabela inteira, sem redutor", () => {
  close(irrf(15000, inss(15000)), 2944.55);
});

test("IRRF: cada dependente tira R$ 189,59 da base", () => {
  close(irrf(6000, inss(6000), 2), 280.83);
});

test("o líquido mensal é o bruto menos INSS e IRRF, e menos o desconto do plano no holerite", () => {
  close(netMonthly(15000), 11067.36);
  close(netMonthly(15000, 0, 300), 10767.36);
});

test("do líquido ao bruto: a conta volta ao mesmo bruto", () => {
  const gross = grossFromNet(11067.36);

  assert.ok(gross !== null);
  close(gross, 15000, 0.05);
  assert.equal(grossFromNet(0), 0);
});

test("13º tem INSS e IRRF próprios e o líquido é o do mês; o 1/3 de férias é o líquido marginal", () => {
  close(thirteenthNet(15000), 11067.36);
  close(vacationThirdNet(15000), 3625);
});

test("saque-aniversário: alíquota e parcela adicional por faixa do saldo", () => {
  close(fgtsWithdrawal(400), 200);
  close(fgtsWithdrawal(800), 370);
  close(fgtsWithdrawal(3000), 1050);
  close(fgtsWithdrawal(8000), 2250);
  close(fgtsWithdrawal(14800), 3370);
  close(fgtsWithdrawal(18000), 3700);
  close(fgtsWithdrawal(50000), 5400);
  close(fgtsWithdrawal(0), 0);
});

test("o depósito mensal do FGTS é 8% do salário, do 13º e do 1/3 de férias", () => {
  close(fgtsMonthlyDeposit(15000), 1333.33);
});

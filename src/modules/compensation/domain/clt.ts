import {
  FGTS_BIRTHDAY_BRACKETS,
  FGTS_DEPOSIT_RATE,
  INSS_BRACKETS,
  INSS_CEILING,
  IRRF_BRACKETS,
  IRRF_DEPENDENT_DEDUCTION,
  IRRF_REDUCER,
  IRRF_SIMPLIFIED_DEDUCTION,
  SEARCH_LIMIT_MONTHLY,
} from "@/modules/compensation/domain/parameters";

// O lado CLT da calculadora (spec 114): INSS, IRRF, 13º, 1/3 de férias e FGTS.
// Valores em reais; INSS e IRRF arredondados a centavos como no holerite.

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** INSS do empregado: soma de cada faixa pela alíquota dela, até o teto. */
export function inss(gross: number): number {
  const base = Math.min(Math.max(gross, 0), INSS_CEILING);
  let total = 0;
  let floor = 0;

  for (const bracket of INSS_BRACKETS) {
    if (base > floor) {
      total += (Math.min(base, bracket.upTo) - floor) * bracket.rate;
    }
    floor = bracket.upTo;
  }

  return round2(total);
}

/**
 * IRRF mensal (Lei 15.270/2025). A base é o rendimento bruto menos a maior entre
 * INSS + dependentes e o desconto simplificado; o redutor é calculado sobre o
 * rendimento bruto e nunca passa do imposto.
 */
export function irrf(gross: number, inssPaid: number, dependents = 0): number {
  const deduction = Math.max(inssPaid + dependents * IRRF_DEPENDENT_DEDUCTION, IRRF_SIMPLIFIED_DEDUCTION);
  const base = Math.max(0, gross - deduction);
  const bracket = IRRF_BRACKETS.find((candidate) => base <= candidate.upTo) ?? IRRF_BRACKETS[IRRF_BRACKETS.length - 1];
  const tax = Math.max(0, base * bracket.rate - bracket.deduction);
  const reducer =
    gross <= IRRF_REDUCER.fullUntil
      ? IRRF_REDUCER.fullAmount
      : gross <= IRRF_REDUCER.phaseOutUntil
        ? Math.max(0, IRRF_REDUCER.phaseOutBase - IRRF_REDUCER.phaseOutSlope * gross)
        : 0;

  return round2(tax - Math.min(reducer, tax));
}

/** Líquido do mês: bruto − INSS − IRRF − desconto do plano no holerite. */
export function netMonthly(gross: number, dependents = 0, healthDiscount = 0): number {
  const inssPaid = inss(gross);

  return round2(gross - inssPaid - irrf(gross, inssPaid, dependents) - healthDiscount);
}

/**
 * Bruto que resulta num líquido (bisseção; o líquido só cresce com o bruto).
 * Nulo se nem o maior bruto da busca chega ao líquido pedido.
 */
export function grossFromNet(net: number, dependents = 0, healthDiscount = 0): number | null {
  if (net <= netMonthly(0, dependents, healthDiscount)) {
    return 0;
  }

  let low = 0;
  let high = SEARCH_LIMIT_MONTHLY;

  if (netMonthly(high, dependents, healthDiscount) < net) {
    return null;
  }

  for (let step = 0; step < 100 && high - low > 0.001; step += 1) {
    const middle = (low + high) / 2;

    if (netMonthly(middle, dependents, healthDiscount) < net) {
      low = middle;
    } else {
      high = middle;
    }
  }

  return round2(high);
}

/** 13º líquido: INSS e IRRF próprios sobre o valor, com as regras do mês (ver "A verificar" na spec). */
export function thirteenthNet(gross: number, dependents = 0): number {
  return netMonthly(gross, dependents, 0);
}

/**
 * Líquido do 1/3 de férias: o mês de férias já é um dos 12 salários, então o
 * adicional entra como líquido marginal, `líquido(bruto × 4/3) − líquido(bruto)`.
 */
export function vacationThirdNet(gross: number, dependents = 0): number {
  return round2(netMonthly((gross * 4) / 3, dependents, 0) - netMonthly(gross, dependents, 0));
}

/** Depósito mensal do FGTS: 8% sobre salário, 13º e 1/3 de férias (1 + 1/12 + 1/36 do bruto por mês). */
export function fgtsMonthlyDeposit(gross: number): number {
  return round2(FGTS_DEPOSIT_RATE * Math.max(gross, 0) * (1 + 1 / 12 + 1 / 36));
}

/** Saque-aniversário: saldo × alíquota + parcela adicional da faixa do saldo. */
export function fgtsWithdrawal(balance: number): number {
  if (balance <= 0) {
    return 0;
  }

  const bracket = FGTS_BIRTHDAY_BRACKETS.find((candidate) => balance <= candidate.upTo);

  return round2(balance * (bracket?.rate ?? 0) + (bracket?.extra ?? 0));
}

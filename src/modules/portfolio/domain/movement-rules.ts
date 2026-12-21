import { Decimal } from "@/core/decimal";
import { MonthEditError, parseDecimal } from "@/modules/portfolio/domain/month-edit-rules";
import type { StoredTransactionKind, TransactionKind } from "@/modules/portfolio/domain/position-transactions";
import { calendarDay, lastDayOf, toDateKey } from "@/modules/quotes/domain/calendar";

// Regras puras das movimentações das posições (specs 056, 057, 076 e 113): datas, valores, o efeito na quantidade e
// o total da posição. Sem banco: os casos de uso e os testes chamam direto.

export const AMOUNT_TOLERANCE = new Decimal("0.01");
export const MAX_NOTE_LENGTH = 200;
export const LIQUIDATION_NOTE = "Liquidação";

export type TransactionInput = {
  positionId: string;
  kind: TransactionKind;
  /** AAAA-MM-DD, dentro da competência e nunca depois de hoje. */
  occurredOn: string;
  /** Unidades nos ativos cotados (dólares no caixa em dólar); nulo nos saldos em reais. */
  quantity: string | null;
  /** Preço executado em reais; nulo nos saldos em reais e no rendimento em dinheiro. */
  unitPriceBrl: string | null;
  /** Em reais. Nas posições em dólar pode vir vazio quando o US$ é informado (spec 113). */
  amountBrl: string;
  /** Valor total em US$ da compra ou venda de um ativo cotado em dólar (spec 113). */
  amountUsd?: string | null;
  /** Câmbio da operação, em reais por dólar; sem ele, o do dia (`daily_quotes`). */
  exchangeRateBrl?: string | null;
  note?: string | null;
};

export type LiquidationInput = {
  positionId: string;
  /** AAAA-MM-DD */
  occurredOn: string;
  /** Valor recebido em reais. */
  amountBrl: string;
};

/** Rendimento automático ligado na posição (spec 079): a flag do ativo e o início do cálculo no mês. */
export function isAutomatic(position: { calculationStartDate: Date | null; asset: { autoIncome: boolean; quoteSymbol: string | null } }) {
  return Boolean(position.calculationStartDate && position.asset.autoIncome && !position.asset.quoteSymbol);
}

/** Dia da movimentação: dentro da competência aberta e nunca depois de hoje (São Paulo). */
export function parseOccurredOn(raw: string, referenceDate: Date, now: Date = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new MonthEditError("Informe o dia da movimentação.");
  }

  const day = new Date(`${raw}T00:00:00.000Z`);

  if (Number.isNaN(day.getTime()) || toDateKey(day) !== raw) {
    throw new MonthEditError("Informe um dia válido para a movimentação.");
  }

  if (day < referenceDate || day > lastDayOf(referenceDate)) {
    throw new MonthEditError("O dia da movimentação precisa estar dentro da competência aberta.");
  }

  if (day > calendarDay(now)) {
    throw new MonthEditError("A movimentação não pode ter dia no futuro.");
  }

  return day;
}

export function parseAmount(raw: string) {
  const value = parseDecimal(raw.trim());

  if (!value || !value.greaterThan(0) || value.decimalPlaces() > 2) {
    throw new MonthEditError("Informe o valor em reais, maior que zero e com até dois centavos.");
  }

  return value;
}

export function parseNonNegativeDecimal(raw: string, maxDecimals: number, field: string) {
  const value = parseDecimal(raw.trim());

  if (!value || value.lessThan(0) || value.decimalPlaces() > maxDecimals) {
    throw new MonthEditError(`Revise ${field}.`);
  }

  return value;
}

/**
 * Confere e normaliza os campos da movimentação. Nos ativos cotados, quantidade, preço executado e valor precisam
 * fechar; no rendimento sem quantidade (dividendos), só o valor. Nos saldos em reais, a quantidade é o próprio valor.
 */
export function parseMovementValues(
  position: { asset: { quoteSymbol: string | null } },
  referenceDate: Date,
  kind: StoredTransactionKind,
  input: TransactionInput,
  now: Date = new Date(),
) {
  const occurredOn = parseOccurredOn(input.occurredOn, referenceDate, now);
  const amount = parseAmount(input.amountBrl);
  let quantity: Decimal;
  let unitPriceBrl: Decimal | null = null;

  if (!position.asset.quoteSymbol) {
    quantity = amount;
  } else {
    quantity = input.quantity ? parseNonNegativeDecimal(input.quantity, 12, "a quantidade") : new Decimal(0);

    if (quantity.isZero() && kind !== "INCOME") {
      throw new MonthEditError("Informe a quantidade movimentada.");
    }

    if (!quantity.isZero() && kind !== "OPENING") {
      unitPriceBrl = input.unitPriceBrl ? parseNonNegativeDecimal(input.unitPriceBrl, 8, "o preço executado") : amount.div(quantity).toDecimalPlaces(8);

      if (quantity.mul(unitPriceBrl).minus(amount).abs().greaterThan(AMOUNT_TOLERANCE.plus(amount.mul("0.000001")))) {
        throw new MonthEditError("Quantidade, preço executado e valor não fecham. Revise os campos.");
      }
    }
  }

  return { kind, occurredOn, quantity, unitPriceBrl, amountBrl: amount, note: input.note?.trim().slice(0, MAX_NOTE_LENGTH) || null };
}

/**
 * Efeito da movimentação na quantidade: a retirada e o acerto negativo de uma liquidação tiram; os demais põem. O
 * rendimento em dinheiro tem quantidade zero e não muda a posição.
 */
export function quantityEffect(entry: { kind: StoredTransactionKind; quantity: Decimal; amountBrl: Decimal }) {
  return entry.kind === "WITHDRAWAL" || entry.amountBrl.isNegative() ? entry.quantity.neg() : entry.quantity;
}

/**
 * Quantidade da posição: a base do mês mais as movimentações. No saldo em reais, soma o rendimento automático já
 * calculado, arredondado: reproduz o último saldo, inclusive numa retirada total, sem deixar centavos para trás.
 */
export function positionQuantity(input: {
  openingQuantity: Decimal;
  calculatedIncomeBrl: Decimal;
  quoted: boolean;
  transactions: { kind: StoredTransactionKind; quantity: Decimal; amountBrl: Decimal }[];
}) {
  const plain = input.transactions.reduce((total, entry) => total.plus(quantityEffect(entry)), input.openingQuantity);
  return input.quoted ? plain : plain.plus(input.calculatedIncomeBrl).toDecimalPlaces(2);
}

/** Total da posição: quantidade × preço do mês, ou o próprio saldo em reais. */
export function positionTotal(quantity: Decimal, unitPriceBrl: Decimal | null, quoted: boolean) {
  if (!quoted) {
    return quantity.toDecimalPlaces(2);
  }

  if (!unitPriceBrl) {
    throw new MonthEditError("Uma posição cotada está sem preço e não pode ser recalculada.");
  }

  return quantity.mul(unitPriceBrl).toDecimalPlaces(2);
}

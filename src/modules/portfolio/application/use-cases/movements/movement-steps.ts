import { Decimal } from "@/core/decimal";
import type { MonthEditRepositories, MovementPosition, StoredMovement } from "@/modules/portfolio/application/ports/month-editing";
import { hasUsdInput, isUsdTracked, NO_USD_VALUES, type UsdValues } from "@/modules/portfolio/application/usd-transactions";
import { WITHDRAWAL_ABOVE_BALANCE } from "@/modules/portfolio/domain/cdi-valuation";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";
import {
  isAutomatic,
  parseAmount,
  parseNonNegativeDecimal,
  parseOccurredOn,
  positionQuantity,
  positionTotal,
  type TransactionInput,
} from "@/modules/portfolio/domain/movement-rules";
import type { StoredTransactionKind } from "@/modules/portfolio/domain/position-transactions";

// Passos comuns das movimentações (specs 056, 057 e 113), usados por registrar, corrigir, apagar e liquidar.

/**
 * Recalcula a posição do mês a partir da base e de todas as movimentações dele: quantidade, e o total pelo preço do mês
 * (ou o próprio saldo em reais). Com o rendimento automático, a movimentação nova rende desde o próprio dia.
 */
export async function recomputePosition({ movements, income }: MonthEditRepositories, positionId: string, negativeMessage: string) {
  const [inputs, pricing] = await Promise.all([movements.quantityInputs(positionId), movements.pricing(positionId)]);
  const quantity = positionQuantity(inputs);

  if (quantity.lessThan(0)) {
    throw new MonthEditError(negativeMessage);
  }

  const totalBrl = positionTotal(quantity, pricing.unitPriceBrl, Boolean(pricing.asset.quoteSymbol));
  await movements.setQuantity(positionId, quantity, totalBrl);

  if (isAutomatic(pricing)) {
    const [result] = await income.value({ positionId });

    // Pelo cálculo, cada retirada sai do saldo do próprio dia.
    if (result?.state === "unavailable" && result.message === WITHDRAWAL_ABOVE_BALANCE) {
      throw new MonthEditError(negativeMessage);
    }
  }

  return { quantity, totalBrl };
}

/**
 * O custo em dólar da operação (spec 113), só nos ativos cotados em dólar. Com US$ ou câmbio digitado, vale o que o
 * usuário informou; no fluxo antigo, só em reais, o US$ sai estimado pelo câmbio da data. Numa correção sem esses
 * campos, o que já estava gravado fica se dia, quantidade e valor não mudaram.
 */
export async function withUsdValues(
  { usd }: MonthEditRepositories,
  position: Pick<MovementPosition, "asset">,
  referenceDate: Date,
  kind: StoredTransactionKind,
  input: TransactionInput,
  now: Date,
  stored?: StoredMovement,
): Promise<{ input: TransactionInput; values: UsdValues }> {
  if (!isUsdTracked(position.asset)) {
    if (hasUsdInput(input)) {
      throw new MonthEditError("O valor em US$ e o câmbio valem só para ativos cotados em dólar.");
    }

    return { input, values: NO_USD_VALUES };
  }

  const quantity = input.quantity ? parseNonNegativeDecimal(input.quantity, 12, "a quantidade") : new Decimal(0);

  if (kind === "INCOME" || quantity.isZero()) {
    return { input, values: NO_USD_VALUES };
  }

  const day = parseOccurredOn(input.occurredOn, referenceDate, now);
  const amountBrl = input.amountBrl.trim() ? parseAmount(input.amountBrl) : null;

  if (
    stored?.amountUsd &&
    !hasUsdInput(input) &&
    amountBrl &&
    stored.occurredOn.getTime() === day.getTime() &&
    stored.quantity.equals(quantity) &&
    stored.amountBrl.equals(amountBrl)
  ) {
    return {
      input,
      values: {
        amountUsd: stored.amountUsd,
        exchangeRateBrl: stored.exchangeRateBrl,
        amountUsdSource: stored.amountUsdSource,
        exchangeRateSource: stored.exchangeRateSource,
      },
    };
  }

  const resolved = await usd.resolve({ amountUsd: input.amountUsd, exchangeRateBrl: input.exchangeRateBrl, occurredOn: input.occurredOn, quantity, amountBrl });

  return {
    input: { ...input, amountBrl: resolved.amountBrl ? resolved.amountBrl.toFixed(2) : input.amountBrl },
    values: resolved.values,
  };
}

export async function requirePosition({ movements }: MonthEditRepositories, monthId: string, positionId: string) {
  const position = await movements.findPosition(monthId, positionId);

  if (!position) {
    throw new MonthEditError("A posição não pertence a esta competência.");
  }

  return position;
}

export async function requireMovement({ movements }: MonthEditRepositories, monthId: string, transactionId: string) {
  const entry = await movements.findInMonth(monthId, transactionId);

  if (!entry) {
    throw new MonthEditError("A movimentação não pertence à competência aberta ou já foi apagada.");
  }

  return entry;
}

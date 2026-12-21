import type { Decimal } from "@/core/decimal";
import type { MonthEditRepositories } from "@/modules/portfolio/application/ports/month-editing";
import { assetTypeOf } from "@/modules/portfolio/domain/classification";
import { autoIncomeParts, supportsAutoIncome } from "@/modules/portfolio/domain/fixed-income-policy";
import { formatDay, MonthEditError, transactionDay } from "@/modules/portfolio/domain/month-edit-rules";
import { LIQUIDATION_NOTE } from "@/modules/portfolio/domain/movement-rules";

// Rendimento automático na edição da carteira (spec 079), dividido entre incluir, editar e as movimentações.

export const AUTO_INCOME_NOTE = "Rendimento automático";

/**
 * Confere as taxas do rateio contra o ativo: só renda fixa e caixa em reais, sem cotação de mercado, têm
 * rentabilidade, e o rendimento automático exige a taxa em cada classificação. Devolve se o cálculo fica ligado.
 */
export async function assertIncomeRates(
  { catalog }: Pick<MonthEditRepositories, "catalog">,
  assetId: string,
  allocations: { subclass: string; weight: Decimal; ratePercent: Decimal | null }[],
) {
  const asset = await catalog.incomeInfo(assetId);
  const supported = !asset.quoteSymbol && supportsAutoIncome(assetTypeOf(asset));

  if (allocations.some((allocation) => allocation.ratePercent !== null) && !supported) {
    throw new MonthEditError("Só renda fixa e caixa em reais, sem cotação de mercado, têm rentabilidade.");
  }

  if (asset.autoIncome && !autoIncomeParts(asset, allocations)) {
    throw new MonthEditError("Com o rendimento automático, cada classificação precisa ser pós-fixada ou prefixada e ter a rentabilidade.");
  }

  return Boolean(autoIncomeParts(asset, allocations));
}

/**
 * Liga, recalcula ou desliga o rendimento automático da posição, pela flag e pela taxa do ativo. Ligado, a base do mês
 * rende desde o dia 1, e cada movimentação desde o próprio dia. Desligar guarda o rendimento já calculado como um
 * rendimento registrado, para o saldo não sumir.
 */
export async function applyAutoIncome(
  repositories: MonthEditRepositories,
  month: { id: string; referenceDate: Date },
  position: { id: string; calculationStartDate: Date | null },
  automatic: boolean,
) {
  const { positions, income } = repositories;

  if (!automatic) {
    if (position.calculationStartDate) {
      await foldCalculatedIncome(repositories, month, position.id);
    }
    return;
  }

  if (!position.calculationStartDate) {
    // Uma posição liquidada no mês fechou o cálculo no dia do resgate.
    if ((await positions.countTransactionsWithNotePrefix(position.id, LIQUIDATION_NOTE)) > 0) {
      return;
    }

    // Um rendimento manual no mês somaria duas vezes com o calculado. O que o próprio cálculo guardou ao ser desligado
    // volta a ser calculado.
    if ((await positions.countManualIncome(position.id, AUTO_INCOME_NOTE)) > 0) {
      throw new MonthEditError("Este mês já tem rendimento registrado à mão. Apague-o nas movimentações antes de ligar o cálculo automático.");
    }

    await positions.deleteAutoIncome(position.id, AUTO_INCOME_NOTE);
    await positions.setCalculationStart(position.id, month.referenceDate);
  }

  await income.value({ positionId: position.id });
}

/**
 * Desliga o cálculo da posição no mês e guarda o rendimento já calculado como um rendimento registrado,
 * "Rendimento automático até…". Na liquidação, o registro fica no dia do resgate.
 */
export async function foldCalculatedIncome(
  { positions }: Pick<MonthEditRepositories, "positions">,
  month: { referenceDate: Date },
  positionId: string,
  occurredOn: Date = transactionDay(month.referenceDate),
) {
  const current = await positions.incomeState(positionId);
  const amount = current.calculatedIncomeBrl.toDecimalPlaces(2);

  if (amount.greaterThan(0)) {
    await positions.createTransaction({
      positionId,
      kind: "INCOME",
      occurredOn,
      quantity: amount,
      unitPriceBrl: null,
      amountBrl: amount,
      note: `${AUTO_INCOME_NOTE}${current.incomeCalculatedThrough ? ` até ${formatDay(current.incomeCalculatedThrough)}` : ""}`,
    });
  }

  await positions.clearIncomeCalculation(positionId);
}

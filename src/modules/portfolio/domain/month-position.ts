import { Entity } from "@/core/entities/entity";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { Decimal } from "@/core/decimal";
import { autoIncomeParts } from "@/modules/portfolio/domain/fixed-income-policy";

// Uma posição da competência dentro do agregado do mês (spec 142, F7): conta, ativo, quantidade, preço e rateio. Só o
// que a virada e a clonagem precisam; a edição e as movimentações continuam nos seus casos de uso.

export type PositionAllocation = { assetClass: string; subclass: string; duration: string; weight: Decimal; ratePercent: Decimal | null };

export type MonthPositionProps = {
  accountId: string;
  assetId: string;
  quantity: Decimal;
  openingQuantity: Decimal;
  calculationStartDate: Date | null;
  unitPriceBrl: Decimal | null;
  exchangeRateBrl: Decimal | null;
  totalBrl: Decimal;
  strategy: string | null;
  allocations: PositionAllocation[];
  asset: { quoteSymbol: string | null; autoIncome: boolean };
};

/** Preço do mês novo: só a cotação vinda do histórico do mês reprecifica; a repetida mantém o que foi copiado. */
export type CarryPricing = { price: Decimal | null; usdRate: Decimal | null };

export class MonthPosition extends Entity<MonthPositionProps> {
  static create(props: MonthPositionProps, id?: UniqueEntityId) {
    return new MonthPosition({ ...props, allocations: [...props.allocations] }, id);
  }

  get accountId() {
    return this.props.accountId;
  }

  get assetId() {
    return this.props.assetId;
  }

  get quantity() {
    return this.props.quantity;
  }

  get openingQuantity() {
    return this.props.openingQuantity;
  }

  get calculationStartDate() {
    return this.props.calculationStartDate;
  }

  get unitPriceBrl() {
    return this.props.unitPriceBrl;
  }

  get exchangeRateBrl() {
    return this.props.exchangeRateBrl;
  }

  get totalBrl() {
    return this.props.totalBrl;
  }

  get strategy() {
    return this.props.strategy;
  }

  get allocations(): readonly PositionAllocation[] {
    return this.props.allocations;
  }

  get quoteSymbol() {
    return this.props.asset.quoteSymbol;
  }

  /** Uma posição zerada, como um título liquidado (spec 059), não passa ao mês seguinte. */
  get carriesOver() {
    return this.props.quantity.gt(0);
  }

  /**
   * A mesma posição no mês `target` (spec 021). O fechamento do mês anterior vira, uma vez, a base do mês novo, sem as
   * movimentações dele (spec 056); com o rendimento automático ligado, o cálculo começa no dia 1 (specs 060 e 079).
   */
  carryTo(target: Date, pricing: CarryPricing = { price: null, usdRate: null }) {
    const { quantity, unitPriceBrl, exchangeRateBrl, totalBrl, asset, allocations } = this.props;

    return MonthPosition.create({
      ...this.props,
      openingQuantity: quantity,
      calculationStartDate: autoIncomeParts(asset, allocations) ? target : null,
      unitPriceBrl: pricing.price ?? unitPriceBrl,
      exchangeRateBrl: exchangeRateBrl !== null && pricing.usdRate ? pricing.usdRate : exchangeRateBrl,
      totalBrl: pricing.price ? quantity.mul(pricing.price).toDecimalPlaces(2) : totalBrl,
    });
  }
}

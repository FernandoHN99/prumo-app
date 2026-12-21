import { AggregateRoot } from "@/core/entities/aggregate-root";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { MonthClosedEvent, type MonthClosedBy } from "@/modules/portfolio/domain/events/month-closed";
import type { CarryPricing, MonthPosition } from "@/modules/portfolio/domain/month-position";
import { MonthPositionList } from "@/modules/portfolio/domain/month-position-list";
import { addMonths, lastDayOf } from "@/modules/quotes/domain/calendar";

// Competência da carteira (spec 141; agregado desde a F7 da spec 142): guarda as regras de abrir, fechar, marcar a
// criação automática e abrir o mês seguinte com as posições, e registra o evento de fechamento. Quem grava é o
// repositório. Datas de calendário à meia-noite UTC, como em `calendar.ts`.

export type PortfolioMonthStatus = "DRAFT" | "REVIEWED";

export type PortfolioMonthProps = {
  ownerId: string;
  referenceDate: Date;
  status: PortfolioMonthStatus;
  closedAt: Date | null;
  autoCreatedAt: Date | null;
  creationNoticeSeenAt: Date | null;
};

export class PortfolioMonth extends AggregateRoot<PortfolioMonthProps> {
  private _positions = new MonthPositionList();
  private positionsLoaded = false;

  /** Recria a entidade a partir do que está gravado, sem as posições (`loadPositions` as traz quando preciso). */
  static restore(props: PortfolioMonthProps, id: UniqueEntityId) {
    return new PortfolioMonth({ ...props }, id);
  }

  /** Um mês novo, aberto e ainda sem posições. */
  static create(props: Pick<PortfolioMonthProps, "ownerId" | "referenceDate" | "autoCreatedAt">, id?: UniqueEntityId) {
    const month = new PortfolioMonth({ ...props, status: "DRAFT", closedAt: null, creationNoticeSeenAt: null }, id);
    month.positionsLoaded = true;
    return month;
  }

  get ownerId() {
    return this.props.ownerId;
  }

  get referenceDate() {
    return this.props.referenceDate;
  }

  get status() {
    return this.props.status;
  }

  get closedAt() {
    return this.props.closedAt;
  }

  get autoCreatedAt() {
    return this.props.autoCreatedAt;
  }

  get creationNoticeSeenAt() {
    return this.props.creationNoticeSeenAt;
  }

  get isOpen() {
    return this.props.status === "DRAFT";
  }

  /** Último dia do mês: o dia do fechamento. */
  get lastDay() {
    return lastDayOf(this.props.referenceDate);
  }

  /** Primeiro dia do mês seguinte, o limite (exclusivo) do rendimento do mês. */
  get nextMonthStart() {
    return addMonths(this.props.referenceDate, 1);
  }

  get positions(): MonthPositionList {
    return this._positions;
  }

  /** As posições gravadas do mês, como estão agora. */
  loadPositions(positions: readonly MonthPosition[]) {
    this._positions = new MonthPositionList(positions);
    this.positionsLoaded = true;
  }

  /**
   * O job fecha sozinho só o rascunho de um mês já encerrado que **nunca** foi fechado (D2 da spec 141). Um mês
   * reaberto à mão já tem `closedAt` e fica aberto até o usuário fechá-lo.
   */
  isPendingAutoClose(currentMonth: Date) {
    return this.isOpen && this.props.closedAt === null && this.props.referenceDate.getTime() < currentMonth.getTime();
  }

  /**
   * Fecha o mês. A primeira data de fechamento fica; fechar de novo depois de reabrir não a muda. Fechar um mês aberto
   * registra `MonthClosedEvent`.
   */
  close(at: Date, by: MonthClosedBy) {
    if (!this.isOpen) {
      return;
    }

    this.props.status = "REVIEWED";
    this.props.closedAt ??= at;
    this.addDomainEvent(new MonthClosedEvent(this, by, at));
  }

  reopen() {
    this.props.status = "DRAFT";
  }

  /** O app avisa o mês criado sozinho até o usuário dar OK (D4 da spec 141). */
  get needsCreationNotice() {
    return this.props.autoCreatedAt !== null && this.props.creationNoticeSeenAt === null;
  }

  acknowledgeCreationNotice(at: Date) {
    if (this.needsCreationNotice) {
      this.props.creationNoticeSeenAt = at;
    }
  }

  /**
   * Abre o mês `target` a partir deste (spec 021): as posições com quantidade passam com o fechamento deste como base,
   * e com o preço do mês novo quando a cotação vem do histórico. `automatic` marca a criação sem pedido do usuário.
   */
  openNext(target: Date, options: { autoCreatedAt: Date | null; pricing?: (position: MonthPosition) => CarryPricing }) {
    if (!this.positionsLoaded) {
      throw new Error("As posições do mês de origem não foram carregadas.");
    }

    const next = PortfolioMonth.create({ ownerId: this.props.ownerId, referenceDate: target, autoCreatedAt: options.autoCreatedAt });

    for (const position of this._positions.getItems()) {
      if (position.carriesOver) {
        next.positions.add(position.carryTo(target, options.pricing?.(position)));
      }
    }

    return next;
  }
}

import { addMonths, lastDayOf } from "@/modules/quotes/domain/calendar";

// Competência da carteira como entidade (spec 141, piloto da spec 142). Guarda as regras de abrir, fechar e marcar a
// criação automática; quem grava é o repositório. Datas de calendário à meia-noite UTC, como em `calendar.ts`.

export type PortfolioMonthStatus = "DRAFT" | "REVIEWED";

export type PortfolioMonthProps = {
  id: string;
  referenceDate: Date;
  status: PortfolioMonthStatus;
  closedAt: Date | null;
  autoCreatedAt: Date | null;
  creationNoticeSeenAt: Date | null;
};

export class PortfolioMonth {
  private constructor(private readonly props: PortfolioMonthProps) {}

  /** Recria a entidade a partir do que está gravado. */
  static restore(props: PortfolioMonthProps) {
    return new PortfolioMonth({ ...props });
  }

  get id() {
    return this.props.id;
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

  /**
   * O job fecha sozinho só o rascunho de um mês já encerrado que **nunca** foi fechado (D2 da spec 141). Um mês
   * reaberto à mão já tem `closedAt` e fica aberto até o usuário fechá-lo.
   */
  isPendingAutoClose(currentMonth: Date) {
    return this.isOpen && this.props.closedAt === null && this.props.referenceDate.getTime() < currentMonth.getTime();
  }

  /** Fecha o mês. A primeira data de fechamento fica; fechar de novo depois de reabrir não a muda. */
  close(at: Date) {
    this.props.status = "REVIEWED";
    this.props.closedAt ??= at;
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
}

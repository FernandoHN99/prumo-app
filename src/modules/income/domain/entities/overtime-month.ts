import { AggregateRoot } from "@/core/entities/aggregate-root";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { Competence } from "@/lib/competence";
import type { IsoDate } from "@/modules/income/domain/income";
import { IncomeEditError } from "@/modules/income/domain/income-edit-rules";
import { overtimeHours, type Hours, type OvertimeTotals } from "@/modules/income/domain/overtime";
import { sameTotals } from "@/modules/income/domain/overtime-edit-rules";
import type { OvertimePayment } from "@/modules/income/domain/entities/overtime-payment";

// O mês de trabalho das horas extras (spec 098; F7 da spec 142), raiz do agregado com os pagamentos. Horas em
// centésimos, datas de calendário em texto ISO: o formato de gravação fica no mapper do Prisma.

export type OvertimeSource = "IMPORT" | "MANUAL";

export type OvertimeMonthProps = {
  month: Competence;
  startsOn: IsoDate;
  endsOn: IsoDate;
  source: OvertimeSource;
  totals: OvertimeTotals;
  compensated: Hours;
  note: string | null;
  payments: OvertimePayment[];
};

export type OvertimeDeclaration = {
  month: Competence;
  startsOn: IsoDate;
  endsOn: IsoDate;
  /** As horas digitadas; a falta vem da folha, quando houver, ou fica a que já estava. */
  totals: Omit<OvertimeTotals, "shortfall">;
  compensated: Hours;
  note: string | null;
};

export class OvertimeMonth extends AggregateRoot<OvertimeMonthProps> {
  private paymentsTouched = false;

  static create(props: OvertimeMonthProps, id?: UniqueEntityId) {
    return new OvertimeMonth({ ...props, payments: [...props.payments] }, id);
  }

  /** Um mês declarado agora, ainda sem dias nem pagamentos. */
  static declare(declaration: OvertimeDeclaration, id?: UniqueEntityId) {
    const month = OvertimeMonth.create(
      { ...declaration, source: "MANUAL", totals: { ...declaration.totals, shortfall: 0 }, payments: [] },
      id,
    );
    month.update(declaration, null);
    return month;
  }

  get month() {
    return this.props.month;
  }

  get startsOn() {
    return this.props.startsOn;
  }

  get endsOn() {
    return this.props.endsOn;
  }

  get source() {
    return this.props.source;
  }

  get totals(): Readonly<OvertimeTotals> {
    return this.props.totals;
  }

  get compensated() {
    return this.props.compensated;
  }

  get note() {
    return this.props.note;
  }

  get payments(): readonly OvertimePayment[] {
    return this.props.payments;
  }

  /** Os pagamentos foram trocados nesta edição (o repositório só os regrava então). */
  get paymentsChanged() {
    return this.paymentsTouched;
  }

  /**
   * Troca a declaração. Com os totais de uma folha (`fromSheet`), o mês segue a folha enquanto as horas batem com ela
   * e vira "declarado à mão" quando o usuário as muda; a falta é sempre a da folha.
   */
  update(declaration: OvertimeDeclaration, fromSheet: OvertimeTotals | null) {
    const totals: OvertimeTotals = { ...declaration.totals, shortfall: fromSheet ? fromSheet.shortfall : this.props.totals.shortfall };

    if (declaration.compensated > overtimeHours(totals)) {
      throw new IncomeEditError("As horas compensadas passam das horas extras do mês.");
    }

    Object.assign(this.props, {
      month: declaration.month,
      startsOn: declaration.startsOn,
      endsOn: declaration.endsOn,
      totals,
      compensated: declaration.compensated,
      note: declaration.note,
      source: fromSheet && sameTotals(fromSheet, totals) ? "IMPORT" : "MANUAL",
    } satisfies Partial<OvertimeMonthProps>);
  }

  /**
   * Os pagamentos passam a ser os do formulário: os sem horas saem, um id que não é deste mês é recusado e os que já
   * existiam guardam a data de criação.
   */
  replacePayments(payments: readonly OvertimePayment[]) {
    const kept = payments.filter((payment) => payment.totalHours > 0);

    for (const payment of kept) {
      const stored = this.props.payments.find((current) => current.equals(payment));

      if (payment.createdAt === null && stored) {
        payment.keepCreatedAt(stored.createdAt);
      }
    }

    this.props.payments = kept;
    this.paymentsTouched = true;
  }

  /** O pagamento já gravado neste mês com o id (para o formulário que edita um existente). */
  hasPayment(id: UniqueEntityId) {
    return this.props.payments.some((payment) => payment.id.equals(id));
  }
}

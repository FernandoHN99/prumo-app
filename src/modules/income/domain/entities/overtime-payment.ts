import { Entity } from "@/core/entities/entity";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { Competence } from "@/lib/competence";
import type { Hours, OvertimePayKind, PaymentLine } from "@/modules/income/domain/overtime";

// Um pagamento de horas extras de um mês de trabalho (spec 098): o mês do holerite e as horas pagas em cada adicional,
// em centésimos de hora. Os valores em reais são calculados, não guardados aqui.

export type OvertimePaymentProps = {
  paymentMonth: Competence;
  hours: Record<OvertimePayKind, Hours>;
  note: string | null;
  /** Data de criação do que já estava gravado; um pagamento novo ganha a do banco. */
  createdAt: Date | null;
};

export class OvertimePayment extends Entity<OvertimePaymentProps> {
  static create(props: OvertimePaymentProps, id?: UniqueEntityId) {
    return new OvertimePayment({ ...props, hours: { ...props.hours } }, id);
  }

  /** Pagamento a partir das linhas do formulário (as que faltam valem zero). */
  static fromLines(input: { paymentMonth: Competence; lines: readonly PaymentLine[]; note: string | null }, id?: UniqueEntityId) {
    const hours = (kind: OvertimePayKind) => input.lines.find((line) => line.kind === kind)?.hours ?? 0;

    return OvertimePayment.create(
      {
        paymentMonth: input.paymentMonth,
        hours: { OVERTIME_50: hours("OVERTIME_50"), OVERTIME_75: hours("OVERTIME_75"), OVERTIME_100: hours("OVERTIME_100") },
        note: input.note,
        createdAt: null,
      },
      id,
    );
  }

  get paymentMonth() {
    return this.props.paymentMonth;
  }

  get hours(): Readonly<Record<OvertimePayKind, Hours>> {
    return this.props.hours;
  }

  get note() {
    return this.props.note;
  }

  get createdAt() {
    return this.props.createdAt;
  }

  get totalHours() {
    return this.props.hours.OVERTIME_50 + this.props.hours.OVERTIME_75 + this.props.hours.OVERTIME_100;
  }

  /** Mantém a data de criação de quando já estava gravado. */
  keepCreatedAt(createdAt: Date | null) {
    this.props.createdAt = createdAt;
  }
}

import { Entity } from "@/core/entities/entity";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { Cents } from "@/lib/money";
import type { IsoDate, PayslipKind } from "@/modules/income/domain/income";
import type { PayslipInput } from "@/modules/income/domain/income-edit-rules";

// Um holerite do mês de Renda (spec 088): o período, o bruto e o líquido em centavos. A empresa e o rótulo ficam com
// os espaços acertados.

export type PayslipProps = {
  kind: PayslipKind;
  label: string | null;
  employer: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  grossCents: Cents;
  netCents: Cents;
  prorated: boolean;
  taxable: boolean;
};

export class Payslip extends Entity<PayslipProps> {
  static create(props: PayslipProps, id?: UniqueEntityId) {
    return new Payslip({ ...props }, id);
  }

  static fromInput(input: PayslipInput) {
    return Payslip.create({
      ...input,
      label: input.label?.trim() || null,
      employer: input.employer.trim().replace(/\s+/g, " "),
    });
  }

  get kind() {
    return this.props.kind;
  }

  get label() {
    return this.props.label;
  }

  get employer() {
    return this.props.employer;
  }

  get startsOn() {
    return this.props.startsOn;
  }

  get endsOn() {
    return this.props.endsOn;
  }

  get grossCents() {
    return this.props.grossCents;
  }

  get netCents() {
    return this.props.netCents;
  }

  get prorated() {
    return this.props.prorated;
  }

  get taxable() {
    return this.props.taxable;
  }
}

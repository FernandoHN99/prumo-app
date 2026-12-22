import { Entity } from "@/core/entities/entity";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { Cents } from "@/lib/money";
import type { IncomeEntryKind } from "@/modules/income/domain/income";
import type { EntryInput } from "@/modules/income/domain/income-edit-rules";

// Uma entrada do mês fora do holerite (spec 100). Só "Outro" tem rótulo. A data de criação guarda a ordem digitada.

export type IncomeEntryProps = { kind: IncomeEntryKind; label: string | null; amountCents: Cents; createdAt: Date };

export class IncomeEntry extends Entity<IncomeEntryProps> {
  static create(props: IncomeEntryProps, id?: UniqueEntityId) {
    return new IncomeEntry({ ...props }, id);
  }

  static fromInput(input: EntryInput, createdAt: Date) {
    return IncomeEntry.create({
      kind: input.kind,
      label: input.kind === "OTHER" ? input.label?.trim().replace(/\s+/g, " ") || null : null,
      amountCents: input.amountCents,
      createdAt,
    });
  }

  get kind() {
    return this.props.kind;
  }

  get label() {
    return this.props.label;
  }

  get amountCents() {
    return this.props.amountCents;
  }

  get createdAt() {
    return this.props.createdAt;
  }
}

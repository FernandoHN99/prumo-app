import { AggregateRoot } from "@/core/entities/aggregate-root";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { Competence } from "@/lib/competence";
import type { IncomeValues } from "@/modules/income/domain/income";
import type { EntryInput, IncomeMonthInput } from "@/modules/income/domain/income-edit-rules";
import { IncomeEntry } from "@/modules/income/domain/entities/income-entry";
import { Payslip } from "@/modules/income/domain/entities/payslip";

// O mês de dinheiro de Renda (specs 088, 100 e 107; F7 da spec 142), raiz do agregado com os holerites e as entradas.
// Os anexos, os holerites transcritos e as horas pagas têm ciclo próprio e continuam com o repositório.

export type IncomeMonthProps = {
  month: Competence;
  values: IncomeValues;
  payslips: Payslip[];
  entries: IncomeEntry[];
};

export class IncomeMonth extends AggregateRoot<IncomeMonthProps> {
  private readonly loadedMonth: Competence | null;
  private payslipsTouched = false;
  private entriesTouched = false;

  private constructor(props: IncomeMonthProps, id: UniqueEntityId | undefined, loadedMonth: Competence | null) {
    super(props, id);
    this.loadedMonth = loadedMonth;
  }

  /** Recria o mês gravado. */
  static restore(props: IncomeMonthProps, id: UniqueEntityId) {
    return new IncomeMonth({ ...props, payslips: [...props.payslips], entries: [...props.entries] }, id, props.month);
  }

  /** Um mês lançado agora, com os holerites e, se vieram, as entradas. */
  static open(input: IncomeMonthInput, id: UniqueEntityId, now: Date) {
    const month = new IncomeMonth({ month: input.month, values: input.values, payslips: [], entries: [] }, id, null);
    month.replacePayslips(input.payslips.map(Payslip.fromInput));

    if (input.entries && input.entries.length > 0) {
      month.replaceEntries(input.entries, now);
    }

    return month;
  }

  get month() {
    return this.props.month;
  }

  get values(): Readonly<IncomeValues> {
    return this.props.values;
  }

  get payslips(): readonly Payslip[] {
    return this.props.payslips;
  }

  get entries(): readonly IncomeEntry[] {
    return this.props.entries;
  }

  get payslipsChanged() {
    return this.payslipsTouched;
  }

  get entriesChanged() {
    return this.entriesTouched;
  }

  /** A competência que o mês tinha ao ser carregado, quando o usuário a trocou (as horas pagas a acompanham). */
  get movedFrom(): Competence | null {
    return this.loadedMonth !== null && this.loadedMonth !== this.props.month ? this.loadedMonth : null;
  }

  /** Troca a competência e os gastos do mês. */
  change(month: Competence, values: IncomeValues) {
    this.props.month = month;
    this.props.values = { ...values };
  }

  /** A lista inteira de holerites troca de uma vez. */
  replacePayslips(payslips: readonly Payslip[]) {
    this.props.payslips = [...payslips];
    this.payslipsTouched = true;
  }

  /** A lista inteira de entradas troca de uma vez; o milissegundo a mais em cada uma guarda a ordem digitada. */
  replaceEntries(entries: readonly EntryInput[], now: Date) {
    this.props.entries = entries.map((entry, index) => IncomeEntry.fromInput(entry, new Date(now.getTime() + index)));
    this.entriesTouched = true;
  }
}

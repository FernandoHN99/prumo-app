import { randomUUID } from "node:crypto";

import type { Clock } from "@/core/clock";
import { left, right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import { competenceDate, competenceOf, type Competence } from "@/lib/competence";
import { centsToDecimal, decimalToCents } from "@/lib/money";
import { OvertimeUniqueConflict, type OvertimeRepository, type OvertimeUndoStore } from "@/modules/income/application/ports/overtime";
import { totalsData } from "@/modules/income/application/overtime-data";
import { IncomeEditError, UNDO_EXPIRED, UNDO_TTL_MS } from "@/modules/income/domain/income-edit-rules";
import {
  defaultDayType,
  formatDayMonth,
  overtimeHours,
  paymentHours,
  ruleFor,
  totalsFromDays,
  type OvertimePayKind,
  type OvertimeTotals,
} from "@/modules/income/domain/overtime";
import {
  assertOvertimeEntry,
  noteOf,
  ruleProblem,
  sameTotals,
  takenMessage,
  type EntryInput,
  type PaymentInput,
  type RuleInput,
} from "@/modules/income/domain/overtime-edit-rules";

// Gravações das horas extras (spec 098; F5 da spec 142). O formulário único do mês grava tudo de uma vez: a
// declaração, o tipo dos dias da folha e os pagamentos (só as horas; os valores são calculados). Excluir o mês tem
// desfazer.

export type OvertimeDependencies = { unitOfWork: UnitOfWork<OvertimeRepository>; undo: OvertimeUndoStore; userId: string; clock: Clock };

const isoDateOf = (date: Date) => date.toISOString().slice(0, 10);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

async function expected<T>(operation: () => Promise<T>): Promise<Either<IncomeEditError, T>> {
  try {
    return right(await operation());
  } catch (error) {
    if (error instanceof IncomeEditError) {
      return left(error);
    }
    throw error;
  }
}

function paymentRow(input: PaymentInput, createdAt: Map<string, Date>) {
  const hours = (kind: OvertimePayKind) => centsToDecimal(input.lines.find((line) => line.kind === kind)?.hours ?? 0);

  return {
    id: input.id ?? randomUUID(),
    paymentMonth: competenceDate(input.paymentMonth),
    hours50: hours("OVERTIME_50"),
    hours75: hours("OVERTIME_75"),
    hours100: hours("OVERTIME_100"),
    note: noteOf(input.note),
    ...(input.id ? { createdAt: createdAt.get(input.id) } : {}),
  };
}

export class OvertimeEditing {
  constructor(private readonly deps: OvertimeDependencies) {}

  /**
   * Salva o mês do formulário único: cria ou atualiza a declaração (mês, período e horas), troca o tipo dos dias e
   * acerta os pagamentos (pagamento sem horas não fica). Com os dias de uma folha, o mês segue a folha enquanto as
   * horas batem com ela e vira "declarado à mão" quando o usuário as muda. Devolve o id do mês.
   */
  saveEntry(input: EntryInput): Promise<Either<IncomeEditError, { monthId: string }>> {
    return expected(async () => {
      assertOvertimeEntry(input);

      try {
        return await this.deps.unitOfWork.run(async (overtime) => {
          let current = input.id ? await overtime.monthById(input.id) : null;

          if (input.id && !current) {
            throw new IncomeEditError("Mês não encontrado. Atualize a página e tente de novo.");
          }

          if (!input.id) {
            const existing = await overtime.monthAt(competenceDate(input.month));
            if (existing && existing.id !== input.requestId && !input.attached) throw new IncomeEditError(takenMessage(input.month));
            current = existing;
          }

          const monthId = current?.id ?? input.requestId;

          if (current) {
            if (await overtime.monthTaken(competenceDate(input.month), current.id)) {
              throw new IncomeEditError(takenMessage(input.month));
            }

            for (const { dayId, dayType } of input.dayTypes) {
              const date = await overtime.dayDate(dayId, current.id);
              if (!date) throw new IncomeEditError("Dia não encontrado. Atualize a página e tente de novo.");
              await overtime.setDayType(dayId, dayType, dayType !== defaultDayType(isoDateOf(date)));
            }
          }

          const days = current
            ? (await overtime.days(current.id)).map((entry) => ({ date: isoDateOf(entry.date), hours: decimalToCents(entry.hours), dayType: entry.dayType }))
            : [];

          if (days.length > 0 && (days[0].date < input.startsOn || days.at(-1)!.date > input.endsOn)) {
            throw new IncomeEditError(`Os dias da folha vão de ${formatDayMonth(days[0].date)} a ${formatDayMonth(days.at(-1)!.date)}: o período precisa incluí-los.`);
          }

          const fromSheet = days.length > 0 ? totalsFromDays(days, ruleFor(input.month, await overtime.rules()).dailyHours) : null;
          const totals: OvertimeTotals = {
            ...input.totals,
            shortfall: fromSheet ? fromSheet.shortfall : current ? decimalToCents(current.shortfallHours) : 0,
          };

          if (input.compensated > overtimeHours(totals)) {
            throw new IncomeEditError("As horas compensadas passam das horas extras do mês.");
          }

          await overtime.saveMonth(
            monthId,
            {
              month: competenceDate(input.month),
              startsOn: day(input.startsOn),
              endsOn: day(input.endsOn),
              source: fromSheet && sameTotals(fromSheet, totals) ? "IMPORT" : "MANUAL",
              ...totalsData(totals),
              compensatedHours: centsToDecimal(input.compensated),
              note: noteOf(input.note),
            },
            current !== null,
          );

          // Os pagamentos saem e voltam como estão no formulário (com o id e a data de criação dos que já existiam),
          // o que deixa trocar o holerite de dois pagamentos sem esbarrar na unicidade.
          if (input.payments !== undefined) {
            const createdAt = await overtime.paymentsCreatedAt(monthId);
            const kept = input.payments.filter((payment) => paymentHours(payment) > 0);

            if (kept.some((payment) => payment.id && !createdAt.has(payment.id))) {
              throw new IncomeEditError("Pagamento não encontrado. Atualize a página e tente de novo.");
            }

            await overtime.replacePayments(monthId, kept.map((payment) => paymentRow(payment, createdAt)));
          }

          return { monthId };
        });
      } catch (error) {
        throw error instanceof OvertimeUniqueConflict ? new IncomeEditError(takenMessage(input.month)) : error;
      }
    });
  }

  /** Exclui o mês de trabalho com os dias e os pagamentos dele. Devolve o token do desfazer. */
  deleteMonth(id: string): Promise<Either<IncomeEditError, { month: Competence; undoToken: string }>> {
    return expected(async () => {
      const bundle = await this.deps.unitOfWork.run((overtime) => overtime.deleteMonth(id));

      if (!bundle) {
        throw new IncomeEditError("Mês não encontrado. Atualize a página e tente de novo.");
      }

      const undoToken = this.deps.undo.save({ userId: this.deps.userId, expiresAt: this.deps.clock.now().getTime() + UNDO_TTL_MS, bundle });
      return { month: competenceOf(bundle.month), undoToken };
    });
  }

  /** Desfaz a exclusão recente de um mês, do mesmo usuário. */
  undo(token: string): Promise<Either<IncomeEditError, void>> {
    return expected(async () => {
      const entry = this.deps.undo.read(token);

      if (!entry || entry.expiresAt < this.deps.clock.now().getTime()) {
        this.deps.undo.delete(token);
        throw new IncomeEditError(UNDO_EXPIRED);
      }

      if (entry.userId !== this.deps.userId) {
        throw new IncomeEditError(UNDO_EXPIRED);
      }

      await this.deps.unitOfWork.run(async (overtime) => {
        if (await overtime.monthTaken(entry.bundle.month)) {
          throw new IncomeEditError(takenMessage(competenceOf(entry.bundle.month)));
        }
        await overtime.restoreMonth(entry.bundle);
      });

      this.deps.undo.delete(token);
    });
  }

  /** Troca as versões da regra de uma vez e recalcula os meses importados, porque a jornada pode ter mudado. */
  saveRules(rules: RuleInput[]): Promise<Either<IncomeEditError, void>> {
    return expected(async () => {
      const problem = ruleProblem(rules);
      if (problem) throw new IncomeEditError(problem);

      await this.deps.unitOfWork.run(async (overtime) => {
        await overtime.replaceRules(
          rules.map((rule) => ({
            effectiveFrom: competenceDate(rule.effectiveFrom),
            dailyHours: centsToDecimal(rule.dailyHours),
            weekdayPercent: rule.weekdayPercent,
            weekdayBeyondPercent: rule.weekdayBeyondPercent,
            saturdayPercent: rule.saturdayPercent,
            sundayPercent: rule.sundayPercent,
            holidayPercent: rule.holidayPercent,
            usualDailyLimit: rule.usualDailyLimit === null ? null : centsToDecimal(rule.usualDailyLimit),
            exceptionalDailyLimit: rule.exceptionalDailyLimit === null ? null : centsToDecimal(rule.exceptionalDailyLimit),
            netShortfall: rule.netShortfall,
            note: noteOf(rule.note),
          })),
        );
        await overtime.recomputeImported();
      });
    });
  }
}

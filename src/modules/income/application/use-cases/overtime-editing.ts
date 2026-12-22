import type { Clock } from "@/core/clock";
import { left, right, type Either } from "@/core/either";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { Competence } from "@/lib/competence";
import { OvertimeUniqueConflict, type OvertimeRepository, type OvertimeUndoStore } from "@/modules/income/application/ports/overtime";
import { OvertimeMonth, type OvertimeDeclaration } from "@/modules/income/domain/entities/overtime-month";
import { OvertimePayment } from "@/modules/income/domain/entities/overtime-payment";
import { IncomeEditError, UNDO_EXPIRED, UNDO_TTL_MS } from "@/modules/income/domain/income-edit-rules";
import { defaultDayType, formatDayMonth, paymentHours, ruleFor, totalsFromDays } from "@/modules/income/domain/overtime";
import {
  assertOvertimeEntry,
  noteOf,
  ruleProblem,
  takenMessage,
  type EntryInput,
  type PaymentInput,
  type RuleInput,
} from "@/modules/income/domain/overtime-edit-rules";

// Gravações das horas extras (spec 098; F5 da spec 142, agregado desde a F7). O formulário único do mês grava tudo de
// uma vez: a declaração, o tipo dos dias da folha e os pagamentos (só as horas; os valores são calculados). Excluir o
// mês tem desfazer. O caso de uso fala só com o agregado `OvertimeMonth`; o formato do banco é do mapper.

export type OvertimeDependencies = { unitOfWork: UnitOfWork<OvertimeRepository>; undo: OvertimeUndoStore; userId: string; clock: Clock };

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

const paymentOf = (input: PaymentInput) =>
  OvertimePayment.fromLines({ paymentMonth: input.paymentMonth, lines: input.lines, note: noteOf(input.note) }, input.id ? new UniqueEntityId(input.id) : undefined);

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
          let current = input.id ? await overtime.findById(input.id) : null;

          if (input.id && !current) {
            throw new IncomeEditError("Mês não encontrado. Atualize a página e tente de novo.");
          }

          if (!input.id) {
            const existing = await overtime.findAt(input.month);
            if (existing && existing.id.toString() !== input.requestId && !input.attached) throw new IncomeEditError(takenMessage(input.month));
            current = existing;
          }

          if (current) {
            if (await overtime.monthTaken(input.month, current.id.toString())) {
              throw new IncomeEditError(takenMessage(input.month));
            }

            for (const { dayId, dayType } of input.dayTypes) {
              const date = await overtime.dayDate(dayId, current.id.toString());
              if (!date) throw new IncomeEditError("Dia não encontrado. Atualize a página e tente de novo.");
              await overtime.setDayType(dayId, dayType, dayType !== defaultDayType(date));
            }
          }

          const days = current ? await overtime.days(current.id.toString()) : [];

          if (days.length > 0 && (days[0].date < input.startsOn || days.at(-1)!.date > input.endsOn)) {
            throw new IncomeEditError(`Os dias da folha vão de ${formatDayMonth(days[0].date)} a ${formatDayMonth(days.at(-1)!.date)}: o período precisa incluí-los.`);
          }

          const declaration: OvertimeDeclaration = {
            month: input.month,
            startsOn: input.startsOn,
            endsOn: input.endsOn,
            totals: input.totals,
            compensated: input.compensated,
            note: noteOf(input.note),
          };
          const fromSheet = days.length > 0 ? totalsFromDays(days, ruleFor(input.month, await overtime.rules()).dailyHours) : null;
          const month = current ?? OvertimeMonth.declare(declaration, new UniqueEntityId(input.requestId));

          if (current) {
            current.update(declaration, fromSheet);
          }

          if (input.payments !== undefined) {
            // Um pagamento existente que fica (com horas) precisa ser deste mês.
            if (input.payments.some((payment) => payment.id && paymentHours(payment) > 0 && !month.hasPayment(new UniqueEntityId(payment.id)))) {
              throw new IncomeEditError("Pagamento não encontrado. Atualize a página e tente de novo.");
            }

            month.replacePayments(input.payments.map(paymentOf));
          }

          await (current ? overtime.save(month) : overtime.create(month));
          return { monthId: month.id.toString() };
        });
      } catch (error) {
        throw error instanceof OvertimeUniqueConflict ? new IncomeEditError(takenMessage(input.month)) : error;
      }
    });
  }

  /**
   * Troca o tipo de dias da folha e refaz as horas do mês por ela, como o formulário faz ao trocar um dia: horas
   * digitadas à mão por cima da folha dão lugar às da folha. Período, compensadas, nota e pagamentos ficam.
   */
  changeDayTypes(monthId: string, changes: EntryInput["dayTypes"]): Promise<Either<IncomeEditError, void>> {
    return expected(() =>
      this.deps.unitOfWork.run(async (overtime) => {
        const month = await overtime.findById(monthId);
        if (!month) throw new IncomeEditError("Mês não encontrado. Atualize a página e tente de novo.");

        const current = new Map((await overtime.days(monthId)).map((day) => [day.date, day.dayType]));
        let changed = false;

        for (const { dayId, dayType } of changes) {
          const date = await overtime.dayDate(dayId, monthId);
          if (!date) throw new IncomeEditError("Dia não encontrado. Atualize a página e tente de novo.");
          if (current.get(date) === dayType) continue;
          await overtime.setDayType(dayId, dayType, dayType !== defaultDayType(date));
          changed = true;
        }

        // Sem troca de verdade, as horas digitadas à mão ficam como estão.
        if (!changed) throw new IncomeEditError("Os dias já têm esse tipo: nada mudou.");

        const sheet = totalsFromDays(await overtime.days(monthId), ruleFor(month.month, await overtime.rules()).dailyHours);
        const { startsOn, endsOn, compensated, note } = month;
        month.update({ month: month.month, startsOn, endsOn, totals: sheet, compensated, note }, sheet);
        await overtime.save(month);
      }),
    );
  }

  /** Exclui o mês de trabalho com os dias e os pagamentos dele. Devolve o token do desfazer. */
  deleteMonth(id: string): Promise<Either<IncomeEditError, { month: Competence; undoToken: string }>> {
    return expected(async () => {
      const bundle = await this.deps.unitOfWork.run((overtime) => overtime.deleteMonth(id));

      if (!bundle) {
        throw new IncomeEditError("Mês não encontrado. Atualize a página e tente de novo.");
      }

      const undoToken = this.deps.undo.save({ userId: this.deps.userId, expiresAt: this.deps.clock.now().getTime() + UNDO_TTL_MS, bundle });
      return { month: bundle.month, undoToken };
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
          throw new IncomeEditError(takenMessage(entry.bundle.month));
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
        await overtime.replaceRules(rules.map((rule) => ({ ...rule, note: noteOf(rule.note) })));
        await overtime.recomputeImported();
      });
    });
  }
}

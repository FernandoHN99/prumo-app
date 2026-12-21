import { fixedClock } from "@/core/clock";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { Competence } from "@/lib/competence";
import { memoryUndoStore } from "@/lib/memory-undo-store";
import type {
  DeletedOvertimeMonth,
  OvertimeRepository,
  OvertimeUndoEntry,
  SheetDay,
} from "@/modules/income/application/ports/overtime";
import { OvertimeEditing } from "@/modules/income/application/use-cases/overtime-editing";
import type { OvertimeMonth } from "@/modules/income/domain/entities/overtime-month";
import type { DayType, OvertimeRule } from "@/modules/income/domain/overtime";
import type { RuleInput } from "@/modules/income/domain/overtime-edit-rules";

// Repositório em memória das horas extras (spec 142, F7): guarda os próprios agregados, como os repositórios em memória
// do `node-nest-forum-api`. Os testes leem `items` direto.

export class InMemoryOvertimeRepository implements OvertimeRepository {
  items: OvertimeMonth[] = [];
  sheetDays = new Map<string, (SheetDay & { id: string; manualType: boolean })[]>();
  storedRules: OvertimeRule[] = [];
  savedRules: RuleInput[] = [];
  recomputed = 0;

  async findById(id: string) {
    return this.items.find((month) => month.id.toString() === id) ?? null;
  }

  async findAt(month: Competence) {
    return this.items.find((item) => item.month === month) ?? null;
  }

  async monthTaken(month: Competence, exceptId?: string) {
    return this.items.some((item) => item.month === month && item.id.toString() !== exceptId);
  }

  async create(month: OvertimeMonth) {
    this.items.push(month);
  }

  async save(month: OvertimeMonth) {
    const index = this.items.findIndex((item) => item.equals(month));
    this.items[index] = month;
  }

  async dayDate(dayId: string, monthId: string) {
    return this.sheetDays.get(monthId)?.find((day) => day.id === dayId)?.date ?? null;
  }

  async setDayType(dayId: string, dayType: DayType, manualType: boolean) {
    for (const days of this.sheetDays.values()) {
      const day = days.find((entry) => entry.id === dayId);
      if (day) Object.assign(day, { dayType, manualType });
    }
  }

  async days(monthId: string): Promise<SheetDay[]> {
    return (this.sheetDays.get(monthId) ?? []).map(({ date, hours, dayType }) => ({ date, hours, dayType }));
  }

  async rules() {
    return this.storedRules;
  }

  async replaceRules(rules: readonly RuleInput[]) {
    this.savedRules = [...rules];
  }

  async recomputeImported() {
    this.recomputed += 1;
  }

  async deleteMonth(id: string) {
    const month = await this.findById(id);
    if (!month) return null;
    this.items = this.items.filter((item) => item !== month);
    return { month: month.month, aggregate: month } as DeletedOvertimeMonth;
  }

  async restoreMonth(bundle: DeletedOvertimeMonth) {
    this.items.push(bundle.aggregate as OvertimeMonth);
  }
}

export function makeInMemoryOvertime(now = new Date("2026-12-21T12:00:00Z")) {
  const repository = new InMemoryOvertimeRepository();
  const unitOfWork: UnitOfWork<OvertimeRepository> = { run: (work) => work(repository) };
  const editing = new OvertimeEditing({
    unitOfWork,
    undo: memoryUndoStore<OvertimeUndoEntry>(`overtimeUndoTest-${Math.random()}`),
    userId: "user-1",
    clock: fixedClock(now),
  });
  return { repository, editing };
}

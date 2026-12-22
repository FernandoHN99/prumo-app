import type { Competence } from "@/lib/competence";
import { localToday } from "@/modules/income/application/get-overtime-view";
import { getIncomeDb } from "@/modules/income/application/income-db";
import { applyOvertimeImport, reviewOvertimeImport, type ImportMonthState, type TimesheetFile } from "@/modules/income/application/overtime-import";
import { IncomeEditError } from "@/modules/income/domain/income-edit-rules";
import { CATEGORY_LABELS, OVERTIME_CATEGORIES, type OvertimeTotals } from "@/modules/income/domain/overtime";
import { snapshotOvertimeMonths, type Changes } from "@/modules/mcp/application/change-report";
import { withChanges } from "@/modules/mcp/application/write-kit";
import type { TimesheetTarget } from "@/modules/mcp/domain/upload-grant";

// A folha de horas `.xlsx` pelo assistente (spec 148), em dois passos como na tela: ler e mostrar o que mudaria, e gravar
// os meses escolhidos. Vale para o anexo do chat e para o envio direto. O segundo passo recebe o arquivo de novo e só
// grava se ele e a prévia forem os que o usuário viu.

/** A soma dos arquivos que a tela aceita. */
export const MAX_TIMESHEET_BYTES = 3 * 1024 * 1024;

const STATES: Record<ImportMonthState, string> = {
  new: "novo",
  replace: "substitui o que está gravado",
  same: "igual ao gravado",
  conflict: "duas folhas diferentes para o mês: não entra",
};

const byCategory = (totals: OvertimeTotals) =>
  Object.fromEntries(OVERTIME_CATEGORIES.filter((category) => totals[category] > 0).map((category) => [CATEGORY_LABELS[category], totals[category] / 100]));

export type TimesheetResult =
  | { step: "preview"; next: TimesheetTarget | null; resumo: Record<string, unknown> }
  | { step: "saved"; months: Competence[]; changes: Record<string, Changes> };

export async function receiveTimesheet(target: TimesheetTarget, bytes: Uint8Array): Promise<TimesheetResult> {
  if (bytes.length === 0 || bytes.length > MAX_TIMESHEET_BYTES) {
    throw new IncomeEditError("Envie uma folha .xlsx de até 3 MB.");
  }

  const files: TimesheetFile[] = [{ name: target.fileName, data: bytes }];
  const today = localToday();

  if (target.stamp !== null) {
    const stamp = target.stamp;
    const db = await getIncomeDb();
    const { result, changes } = await withChanges({ meses: () => snapshotOvertimeMonths(db) }, () => applyOvertimeImport(files, target.months ?? [], today, stamp));
    return { step: "saved", months: result, changes };
  }

  const { preview, stored, stamp } = await reviewOvertimeImport(files, today);
  const writable = preview.months.filter((month) => month.state === "new" || month.state === "replace").map((month) => month.month);
  const missing = (target.months ?? []).filter((month) => !writable.includes(month));

  if (missing.length > 0) {
    throw new IncomeEditError(`Nada a gravar em ${missing.join(", ")} com este arquivo. Meses que entram: ${writable.join(", ") || "nenhum"}.`);
  }

  const months = target.months ?? writable;

  return {
    step: "preview",
    next: months.length > 0 ? { ...target, months, stamp } : null,
    resumo: {
      meses_que_serao_gravados: months,
      meses: preview.months.map((month) => {
        const current = stored.get(month.month);
        const compensated = current ? Math.min(current.compensated, month.worked) : 0;

        return {
          mes_de_trabalho: month.month,
          periodo: { inicio: month.startsOn, fim: month.endsOn },
          aba: month.sourceName,
          dias: month.days,
          situacao: STATES[month.state],
          horas_extras: month.worked / 100,
          por_tipo: byCategory(month.totals),
          gravado_hoje: current ? { horas_extras: (month.currentWorked ?? 0) / 100, por_tipo: byCategory(current.totals), horas_compensadas: current.compensated / 100 } : null,
          ...(month.state === "replace" && month.currentSource === "MANUAL" ? { atencao: "As horas gravadas foram digitadas à mão e serão trocadas pelas da folha." } : {}),
          ...(month.state === "replace" && current && compensated < current.compensated ? { compensadas_reduzidas: { de: current.compensated / 100, para: compensated / 100 } } : {}),
          avisos: month.warnings,
        };
      }),
      abas_sem_folha: preview.skipped,
      erros: preview.errors.map((error) => ({ aba: error.sourceName, mensagem: error.message })),
    },
  };
}

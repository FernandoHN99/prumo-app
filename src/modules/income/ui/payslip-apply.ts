import { formatCompetenceLong, isCompetence } from "@/lib/competence";
import { parseAmountInput } from "@/lib/money";
import type { PayslipRead } from "@/modules/income/application/payslip-import";
import type { PayslipKind } from "@/modules/income/domain/income";
import { mergePayslipPreview, type MergedPayslipRow } from "@/modules/income/domain/payslip-merge";
import { describeOvertime } from "@/modules/income/domain/payslip-hours";
import type { PayslipWarning } from "@/modules/income/domain/payslip-document";

// Como a leitura do holerite entra no formulário do mês (spec 101): o formulário
// é a revisão do usuário, então a leitura só preenche campos que ele ainda edita
// e confirma ao salvar. Função pura, sem React, para testar.

export type FormPayslipState = { kind: PayslipKind; gross: string };

export type AppliedPayslipRead =
  | { ok: false; message: string }
  | {
      ok: true;
      month: string;
      added: MergedPayslipRow[];
      notes: string[];
      warnings: PayslipWarning[];
    };

/**
 * Aplica uma leitura ao mês do formulário. No mês já aberto, só o holerite da
 * mesma competência entra; num mês novo, a competência do holerite vira o mês.
 */
export function applyPayslipRead(input: {
  read: PayslipRead;
  /** O mês que está aberto para edição, ou nulo no mês novo. */
  editingMonth: string | null;
  month: string;
  payslips: readonly FormPayslipState[];
  employers: readonly string[];
}): AppliedPayslipRead {
  const { preview } = input.read;
  const competence = preview.competence;

  if (competence === null || !isCompetence(competence)) {
    return { ok: false, message: "Não consegui saber o mês do holerite. Preencha o mês à mão." };
  }

  // Num mês novo, um holerite de mês que já existe não pode ser criado de novo.
  if (input.editingMonth === null && input.read.month) {
    return { ok: false, message: `${formatCompetenceLong(competence)} já está lançado. Escolha esse mês no campo Mês para abrir o lançamento e leia o PDF de novo.` };
  }

  if (input.editingMonth !== null && input.editingMonth !== competence) {
    return {
      ok: false,
      message: `Este holerite é de ${formatCompetenceLong(competence)}, e o mês aberto é ${formatCompetenceLong(input.editingMonth)}.`,
    };
  }

  const existing = input.payslips.map((payslip) => ({ kind: payslip.kind, grossCents: parseAmountInput(payslip.gross) ?? 0 }));
  const merge = mergePayslipPreview(preview, existing, input.employers);
  const notes = [...merge.notes];

  if (merge.added.length > 0 && preview.hours.overtime.length > 0) {
    notes.push(`Horas extras no holerite: ${describeOvertime(preview.hours.overtime)}.`);
  }

  return { ok: true, month: competence, added: merge.added, notes, warnings: preview.warnings };
}

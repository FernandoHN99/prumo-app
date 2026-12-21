"use client";

import { useCallback, useRef, useState, useTransition } from "react";

import { undoIncomeChangeAction, type IncomeActionResult } from "@/app/actions/income";
import { undoOvertimeChangeAction } from "@/app/actions/overtime";
import { isCompetence } from "@/lib/competence";
import type { IncomeLedger } from "@/modules/income/application/get-income-ledger";
import type { OvertimeView } from "@/modules/income/application/get-overtime-view";
import { MonthDialog, type MonthDialogTarget, type MonthTab, type UndoArea } from "@/modules/income/ui/month-dialog";
import { EditToast, type EditToastState } from "@/modules/portfolio/ui/edit-toast";

// O formulário do mês e o aviso com "Desfazer", iguais nas duas telas de Renda (spec 129).

type DialogState = { open: boolean; target: MonthDialogTarget | null; tab: MonthTab; key: number };

export function useMonthDialog({ ledger, overtime, initialMonth }: { ledger: IncomeLedger; overtime: OvertimeView; initialMonth?: string | null }) {
  const targetFor = useCallback(
    (month: string): MonthDialogTarget => {
      const existing = ledger.months.find((entry) => entry.month === month);
      return existing ? { mode: "edit", month: existing } : { mode: "create", month };
    },
    [ledger.months],
  );
  const [dialog, setDialog] = useState<DialogState>(() =>
    initialMonth && isCompetence(initialMonth)
      ? { open: true, target: targetFor(initialMonth), tab: "lancamento", key: 1 }
      : { open: false, target: null, tab: "lancamento", key: 0 },
  );
  const [toast, setToast] = useState<(EditToastState & { undoArea: UndoArea }) | null>(null);
  const [isUndoing, startUndo] = useTransition();
  const sequence = useRef(0);

  const notify = useCallback((result: IncomeActionResult, undoArea: UndoArea = "income") => {
    setToast({
      id: ++sequence.current,
      tone: result.ok ? "success" : "error",
      message: result.message,
      undoToken: result.ok ? result.undoToken : undefined,
      undoArea,
    });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  const undo = (token: string) => {
    const area = toast?.undoArea ?? "income";
    startUndo(async () => notify(await (area === "overtime" ? undoOvertimeChangeAction(token) : undoIncomeChangeAction(token)), area));
  };

  const openMonth = (month: string, tab: MonthTab = "lancamento") => setDialog((current) => ({ open: true, key: current.key + 1, target: targetFor(month), tab }));

  // "Lançar mês" abre no mês atual, se ainda não está lançado; senão, sem mês escolhido. Escolher no formulário
  // um mês que já existe abre o lançamento dele com os dados (spec 107).
  const openCreate = () => {
    const taken = new Set(ledger.months.map((entry) => entry.month));
    const month = !taken.has(ledger.currentCompetence) ? ledger.currentCompetence : "";
    setDialog((current) => ({ open: true, key: current.key + 1, target: { mode: "create", month }, tab: "lancamento" }));
  };

  const element = (
    <>
      <MonthDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        target={dialog.target}
        formKey={dialog.key}
        initialTab={dialog.tab}
        employers={ledger.employers}
        overtime={overtime}
        months={ledger.months}
        onRetarget={(target) => setDialog((current) => ({ ...current, key: current.key + 1, target }))}
        onSaved={notify}
      />
      <EditToast toast={toast} onDismiss={dismissToast} onUndo={undo} undoing={isUndoing} />
    </>
  );

  return { isOpen: dialog.open, openMonth, openCreate, notify, element };
}

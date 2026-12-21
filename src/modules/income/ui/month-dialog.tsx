"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import { FilePdfIcon, TrashIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { useId, useState, useTransition } from "react";

import { randomId } from "@/lib/random-id";
import { deleteIncomeMonthAction, saveIncomeMonthAction, type IncomeActionResult } from "@/app/actions/income";
import { deleteOvertimeMonthAction } from "@/app/actions/overtime";
import { MonthPicker } from "@/components/ui/date-picker";
import { formatCompetenceLong, isCompetence } from "@/lib/competence";
import { formatAmountInput, formatCents, MAX_AMOUNT_CENTS, parseSignedAmountInput, type Cents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { OvertimeView } from "@/modules/income/application/get-overtime-view";
import type { IncomeMonth } from "@/modules/income/domain/income";
import type { PayslipRead } from "@/modules/income/application/payslip-import";
import { formatHours, PAY_KIND_PERCENT } from "@/modules/income/domain/overtime";
import type { PayslipWarning } from "@/modules/income/domain/payslip-document";
import { sameStatement } from "@/modules/income/domain/payslip-statement";
import {
  emptyKindHours,
  kindTotal,
  mergeHourRecords,
  paymentCandidates,
  payslipHourRecords,
  payslipHoursByKind,
  registeredPayments,
  type HourRecordInput,
  type KindHours,
  type WorkMonthForPayment,
} from "@/modules/income/domain/payslip-hours";
import { OVERTIME_PAY_KINDS } from "@/modules/income/domain/overtime";
import { buildPaidHoursGrid, distributedHours, gridAllocations, hasInvalidCell, type PaidHoursGrid } from "@/modules/income/ui/paid-hours";
import { PaidHoursPanel } from "@/modules/income/ui/paid-hours-panel";
import { IncomeLinesSection } from "@/modules/income/ui/income-lines-section";
import { PayslipStatements, statementPayload, type StatementDraft } from "@/modules/income/ui/payslip-statements";
import {
  changeLineType,
  checkLine,
  familyOf,
  firstLineMessage,
  lineFromEntry,
  lineFromPayslip,
  lineTotals,
  linesPayload,
  moveWholeMonthLines,
  newLine,
  payslipKindOf,
  suggestedType,
  type LineDraft,
  type LineType,
} from "@/modules/income/ui/income-lines";
import { MoneyInput, PreviewRow } from "@/modules/income/ui/month-fields";
import { DeclarationPanel, useOvertimeDeclaration } from "@/modules/income/ui/overtime-declaration";
import type { AttachedSheet } from "@/modules/income/ui/overtime-entry-parts";
import { applyPayslipRead } from "@/modules/income/ui/payslip-apply";
import { PayslipPdfButton } from "@/modules/income/ui/payslip-pdf-button";
import { backdropClass, Field, highlightedButtonClass, primaryButtonClass, secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// Formulário "Lançar mês" (specs 088, 107 e 129), o único lugar onde se lança: as entradas numa lista com tipo
// (holerites, com líquido e bruto, que alimentam a Previdência, e entradas simples como o VA/VR), as saídas, as
// horas extras lançadas do mês de trabalho e as que o holerite pagou. As duas telas de horas e dinheiro de Renda o abrem.

/** `opened: "picked"`: o mês foi aberto por ter sido escolhido num lançamento novo (o formulário avisa). */
export type MonthTab = "lancamento" | "lancadas" | "pagas";

/** Qual "Desfazer" o aviso usa: o do dinheiro do mês ou o das horas lançadas. */
export type UndoArea = "income" | "overtime";

export type MonthDialogTarget = { mode: "create"; month: string } | { mode: "edit"; month: IncomeMonth; opened?: "picked" };

type PdfReport = { notes: string[]; warnings: PayslipWarning[]; model: string };

/** Um PDF anexado ao mês no formulário; `saved` é o que já estava ligado ao mês, e o resto entra ao salvar. */
type Attachment = { id: string; name: string; sizeBytes: number; saved: boolean };

const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`);

// As saídas aceitam valor negativo (spec 099): o estorno, ou o reembolso que
// chega no mês seguinte ao gasto. As entradas, não.
const VALUE_FIELDS = [
  { key: "cardSpend", label: "Cartão" },
  { key: "pixSpend", label: "PIX" },
  { key: "mealVoucherSpend", label: "VA/VR" },
] as const;

type ValueKey = (typeof VALUE_FIELDS)[number]["key"];

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(620px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

export function MonthDialog({
  open,
  onOpenChange,
  target,
  formKey,
  employers,
  overtime,
  initialTab,
  months,
  onRetarget,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: MonthDialogTarget | null;
  formKey: number;
  employers: string[];
  /** As horas lançadas e pagas (specs 105 e 129). */
  overtime: OvertimeView;
  initialTab: MonthTab;
  /** Os meses já lançados: escolher um deles num lançamento novo abre o lançamento dele (spec 107). */
  months: readonly IncomeMonth[];
  onRetarget: (target: MonthDialogTarget) => void;
  onSaved: (result: IncomeActionResult, undoArea?: UndoArea) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="income-month-form">
          {target ? (
            <MonthForm
              key={formKey}
              target={target}
              employers={employers}
              overtime={overtime}
              initialTab={initialTab}
              months={months}
              onRetarget={onRetarget}
              onDone={(result, undoArea) => {
                onSaved(result, undoArea);
                if (result.ok) {
                  onOpenChange(false);
                }
              }}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function amountText(cents: Cents | null) {
  return cents === null ? "" : formatAmountInput(cents);
}

/** As horas extras de um holerite lido: por adicional, as de adicional desconhecido e a transcrição para o valor da hora. */
function hoursOfRead(read: PayslipRead) {
  const { byKind, unknown } = payslipHoursByKind(read.preview.hours.overtime);
  return { byKind, unknown, records: payslipHourRecords(read.preview.hours) };
}

const addKinds = (a: KindHours, b: KindHours): KindHours => ({ OVERTIME_50: a.OVERTIME_50 + b.OVERTIME_50, OVERTIME_75: a.OVERTIME_75 + b.OVERTIME_75, OVERTIME_100: a.OVERTIME_100 + b.OVERTIME_100 });

/** A empresa do último holerite da lista, para sugerir nas linhas novas. */
function lastEmployer(lines: readonly LineDraft[]) {
  return [...lines].reverse().find((line) => familyOf(line.type) === "payslip" && line.employer.trim() !== "")?.employer;
}

const tabClass =
  "relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-active:text-foreground";

function MonthForm({
  target,
  employers,
  overtime,
  initialTab,
  months,
  onRetarget,
  onDone,
}: {
  target: MonthDialogTarget;
  employers: string[];
  overtime: OvertimeView;
  initialTab: MonthTab;
  months: readonly IncomeMonth[];
  onRetarget: (target: MonthDialogTarget) => void;
  onDone: (result: IncomeActionResult, undoArea?: UndoArea) => void;
}) {
  const editing = target.mode === "edit" ? target.month : null;
  const opened = target.mode === "edit" ? target.opened : undefined;
  // O que o formulário tem ao abrir: o mês como está. A leitura de um holerite em PDF é um botão aqui dentro.
  const baseMonth = target.mode === "edit" ? target.month.month : target.month;
  const [month, setMonth] = useState(baseMonth);
  const [report, setReport] = useState<PdfReport | null>(null);
  // Os PDFs anexados: os do mês e o que a leitura acabou de guardar (spec 103).
  const [attachments, setAttachments] = useState<Attachment[]>(() => editing?.documents.map((document) => ({ ...document, saved: true })) ?? []);
  const [removedDocuments, setRemovedDocuments] = useState<string[]>([]);
  // Os holerites linha a linha (spec 131): os do mês e os que a leitura trouxe, gravados ao salvar.
  const [statements, setStatements] = useState<StatementDraft[]>(() => editing?.statements.map((statement) => ({ ...statement, key: statement.id, saved: true })) ?? []);
  const [removedStatements, setRemovedStatements] = useState<string[]>([]);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [values, setValues] = useState<Record<ValueKey, string>>({
    cardSpend: amountText(editing?.cardSpendCents ?? null),
    pixSpend: amountText(editing?.pixSpendCents ?? null),
    mealVoucherSpend: amountText(editing?.mealVoucherSpendCents ?? null),
  });
  // A lista única de entradas (spec 107): os holerites do mês e depois as entradas simples.
  const [lines, setLines] = useState<LineDraft[]>(() => [
    ...(editing?.payslips.map((payslip) => lineFromPayslip({ ...payslip, key: payslip.id })) ?? []),
    ...(editing?.entries.map((entry) => lineFromEntry({ ...entry, key: entry.id })) ?? []),
  ]);
  const [pendingMonth, setPendingMonth] = useState<string | null>(null);
  const [tab, setTab] = useState<MonthTab>(initialTab);
  const declaration = useOvertimeDeclaration({ month: baseMonth, overtime });
  // Os meses com horas lançadas, no que o pagamento precisa saber deles.
  const workMonths: WorkMonthForPayment[] = overtime.months.map((entry) => ({
    month: entry.month,
    payable: entry.payable,
    payableByCategory: entry.payableByCategory,
    rule: entry.rule,
    payments: entry.payments.map((payment) => ({ paymentMonth: payment.paymentMonth, lines: payment.lines })),
  }));
  // As horas extras que este recebimento pagou (spec 105): o que o holerite lido pagou e a grade por mês de trabalho.
  const [pdfHours, setPdfHours] = useState<KindHours | null>(null);
  const [pdfUnknown, setPdfUnknown] = useState<PayslipRead["preview"]["hours"]["overtime"]>([]);
  const [hourRecords, setHourRecords] = useState<HourRecordInput[]>([]);
  const [grid, setGrid] = useState<PaidHoursGrid>(() => (isCompetence(baseMonth) ? buildPaidHoursGrid({ workMonths, paymentMonth: baseMonth, pdfHours: null }) : {}));
  const [registeredHours] = useState(() => (isCompetence(baseMonth) ? [...registeredPayments(workMonths, baseMonth).values()].reduce((sum, hours) => sum + kindTotal(hours), 0) : 0));
  const [requestId] = useState(() => randomId());
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [saving, startSaving] = useTransition();
  const [deleting, startDeleting] = useTransition();
  const formId = useId();

  const parsedValues = Object.fromEntries(
    VALUE_FIELDS.map(({ key }) => {
      const text = values[key].trim();
      return [key, text === "" ? null : parseSignedAmountInput(text)];
    }),
  ) as Record<ValueKey, Cents | null>;
  const invalidValue = (key: ValueKey) =>
    values[key].trim() !== "" && (parsedValues[key] === null || Math.abs(parsedValues[key]!) > MAX_AMOUNT_CENTS);

  const checkedLines = lines.map((draft) => checkLine(month, draft));
  const totals = lineTotals(checkedLines);
  const valuesValid = VALUE_FIELDS.every(({ key }) => !invalidValue(key));
  const valid = isCompetence(month) && valuesValid && checkedLines.every((item) => item.problem === null);

  const value = (key: ValueKey) => parsedValues[key] ?? 0;
  const incomeCents = totals.incomeCents;
  const spendCents = value("cardSpend") + value("pixSpend") + value("mealVoucherSpend");

  const lineContext = () => ({ month, employer: lastEmployer(lines) ?? employers[0] ?? "" });
  const updateLine = (key: string, patch: Partial<LineDraft>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const changeType = (key: string, type: LineType) => setLines((current) => current.map((line) => (line.key === key ? changeLineType(line, type, lineContext()) : line)));
  const addLine = () => setLines((current) => [...current, newLine(suggestedType(current), { ...lineContext(), key: randomId() })]);

  const applyRead = (read: PayslipRead) => {
    const applied = applyPayslipRead({
      read,
      editingMonth: editing ? editing.month : null,
      month,
      payslips: lines.filter((line) => familyOf(line.type) === "payslip").map((line) => ({ kind: payslipKindOf(line.type), gross: line.gross })),
      employers,
    });

    if (!applied.ok) {
      setPdfError(applied.message);
      return;
    }

    // As horas digitadas são de um mês de trabalho: o PDF de outro mês não as leva junto.
    const typedFor = declaration.draft.month;
    const otherMonth = isCompetence(typedFor) && applied.month !== typedFor;

    if (otherMonth && declaration.changed && !window.confirm(`O holerite é de ${formatCompetenceLong(applied.month)}. As horas lançadas digitadas para ${formatCompetenceLong(typedFor)}, ainda não salvas, serão descartadas. Continuar?`)) return;

    setPdfError(null);
    setMonth(applied.month);
    if (otherMonth) declaration.reset(applied.month);
    else declaration.moveTo(applied.month);
    setLines((current) => [
      ...current,
      ...applied.added.map((row) =>
        lineFromPayslip({
          key: randomId(),
          kind: row.kind,
          label: null,
          employer: row.employer,
          startsOn: row.startsOn,
          endsOn: row.endsOn,
          grossCents: row.grossCents,
          netCents: row.netCents,
          prorated: false,
          taxable: row.taxable,
        }),
      ),
    ]);
    setReport({ notes: applied.notes, warnings: applied.warnings, model: read.model });

    // As horas pagas entram só se o holerite acrescentou linhas ao mês; a grade é refeita pela sugestão.
    if (applied.added.length > 0) {
      const extra = hoursOfRead(read);
      const total = addKinds(pdfHours ?? emptyKindHours(), extra.byKind);
      const nextHours = kindTotal(total) > 0 ? total : null;
      setPdfHours(nextHours);
      setPdfUnknown((current) => [...current, ...extra.unknown]);
      setHourRecords((current) => mergeHourRecords(current, extra.records));
      // A sugestão conta as horas deste mês ainda não salvas.
      if (isCompetence(applied.month)) setGrid(buildPaidHoursGrid({ workMonths: otherMonth ? workMonths : payableMonths, paymentMonth: applied.month, pdfHours: nextHours }));
    }

    // A transcrição entra mesmo quando os valores do PDF já estavam lançados (preencher um mês antigo). O mesmo
    // holerite substitui o anterior, aqui e no servidor.
    const transcription = read.preview.statement;
    if (transcription.lines.length > 0) {
      const draft: StatementDraft = { ...transcription, sourceName: read.document?.name ?? null, key: randomId(), saved: false, month: applied.month };
      // O gravado que ela substitui sai junto: remover a nova depois não o traz de volta.
      const replaced = statements.filter((item) => item.saved && sameStatement(draft, item)).map((item) => item.key);
      setRemovedStatements((current) => [...current, ...replaced]);
      // Um PDF de outro mês lido antes, e ainda não gravado, não vai junto para este.
      setStatements((current) => [...current.filter((item) => (item.saved || item.month === applied.month) && !sameStatement(draft, item)), draft]);
    }

    // O PDF guardado entra na lista se ainda não tem mês, ou já é deste (e ainda não está na lista).
    const stored = read.document;
    if (stored && (stored.month === null || stored.month === applied.month)) {
      setAttachments((current) => (current.some((item) => item.id === stored.id) ? current : [...current, { id: stored.id, name: stored.name, sizeBytes: stored.sizeBytes, saved: false }]));
    }
  };

  const removeStatement = (statement: StatementDraft) => {
    setStatements((current) => current.filter((item) => item.key !== statement.key));
    if (statement.saved) setRemovedStatements((current) => [...current, statement.key]);
  };

  const removeAttachment = (attachment: Attachment) => {
    setAttachments((current) => current.filter((item) => item.id !== attachment.id));
    if (attachment.saved) setRemovedDocuments((current) => [...current, attachment.id]);
  };

  // As horas pagas: só de meses com horas lançadas (as digitadas aqui já contam), e nunca mais que o holerite pagou.
  const typedMonth = declaration.forPayment;
  const payableMonths = typedMonth ? [...workMonths.filter((entry) => entry.month !== typedMonth.month), typedMonth].sort((a, b) => a.month.localeCompare(b.month)) : workMonths;
  const candidates = isCompetence(month) ? paymentCandidates(payableMonths, month) : [];
  const distributed = distributedHours(candidates, grid);
  const paidTotal = kindTotal(distributed);
  const paidProblem = hasInvalidCell(candidates, grid)
    ? "Revise as horas pagas destacadas."
    : pdfHours && OVERTIME_PAY_KINDS.some((kind) => distributed[kind] > pdfHours[kind])
      ? `Você distribuiu mais horas a ${OVERTIME_PAY_KINDS.filter((kind) => distributed[kind] > pdfHours[kind]).map((kind) => `${PAY_KIND_PERCENT[kind]}%`).join(" e ")} do que o holerite pagou.`
      : null;

  // Num lançamento novo, sem nada de dinheiro: o Salvar grava só as horas lançadas.
  const emptyLaunch =
    editing === null && lines.length === 0 && VALUE_FIELDS.every(({ key }) => values[key].trim() === "") && attachments.length === 0 && statements.length === 0 && hourRecords.length === 0 && paidTotal === registeredHours;
  // Algo digitado ou lido neste formulário novo: trocar de mês o descartaria (spec 107).
  const dirty =
    editing === null &&
    (lines.length > 0 || VALUE_FIELDS.some(({ key }) => values[key].trim() !== "") || report !== null || attachments.length > 0 || statements.length > 0 || pdfHours !== null || paidTotal !== registeredHours || declaration.changed);
  const snapshot = JSON.stringify([month, values, lines, grid, attachments, statements]);
  const [openedSnapshot] = useState(snapshot);

  const changeMonth = (next: string) => {
    setPendingMonth(null);
    // Num lançamento novo, escolher um mês que já tem cadastro abre o lançamento dele com os dados (spec 107).
    const existing = editing === null && isCompetence(next) ? months.find((entry) => entry.month === next) : undefined;

    if (existing) {
      if (dirty) {
        setPendingMonth(next);
        return;
      }

      onRetarget({ mode: "edit", month: existing, opened: "picked" });
      return;
    }

    if (isCompetence(declaration.draft.month) && declaration.losesTyped(next) && !window.confirm(`As horas lançadas digitadas para ${formatCompetenceLong(declaration.draft.month)}, ainda não salvas, serão descartadas. Trocar de mês?`)) return;

    // As entradas de holerite do mês inteiro acompanham a troca de mês.
    setLines((current) => moveWholeMonthLines(current, month, next));
    setMonth(next);
    declaration.moveTo(next);
  };

  // A folha lida preenche as horas do mês do formulário. Num lançamento novo sem dinheiro digitado, uma folha
  // de outro mês leva o formulário para o mês mais recente dela que ainda não tem horas.
  const attachSheet = (sheet: AttachedSheet) => {
    const options = sheet.months.map((entry) => entry.month).sort();
    const declared = new Set(overtime.months.map((entry) => entry.month));
    const picked = options.filter((option) => !declared.has(option)).at(-1) ?? options.at(-1);
    // Horas digitadas à mão ficam no mês delas: só uma folha (ou nada) no formulário pode levá-lo a outro mês.
    const free = !declaration.changed || declaration.draft.attached !== null;
    const retarget = editing === null && emptyLaunch && free && picked !== undefined && !options.some((option) => option === month) && !months.some((entry) => entry.month === picked);
    const next = retarget ? picked : month;

    if (!isCompetence(next)) {
      setError("Escolha o mês no campo Mês e anexe a folha de novo.");
      return;
    }

    if (retarget) setMonth(picked);
    declaration.attach(sheet, next);
    setError(null);
  };

  const pendingExisting = pendingMonth ? months.find((entry) => entry.month === pendingMonth) : undefined;

  const submit = () => {
    setTouched(true);

    if (paidProblem) {
      setError(paidProblem);
      setTab("pagas");
      return;
    }

    if (declaration.changed && declaration.problem) {
      setError(declaration.problem);
      setTab("lancadas");
      return;
    }

    // Sem dinheiro e sem horas, um lançamento novo não vira um mês vazio em Entradas e saídas.
    if (emptyLaunch && !declaration.changed) {
      setError("Nada para salvar: preencha o lançamento ou as horas do mês.");
      return;
    }

    const onlyHours = declaration.changed && emptyLaunch;

    if (!onlyHours && !valid) {
      setError(!isCompetence(month) ? "Escolha o mês." : !valuesValid ? "Revise os valores destacados." : (firstLineMessage(checkedLines) ?? "Revise os campos do mês."));
      setTab("lancamento");
      return;
    }

    setError(null);
    const payload = {
      month,
      ...values,
      documentIds: attachments.filter((attachment) => !attachment.saved).map((attachment) => attachment.id),
      removeDocumentIds: removedDocuments,
      statements: statements.filter((statement) => !statement.saved).map(statementPayload),
      removeStatementIds: removedStatements,
      // Sem mês com horas nem holerite lido não há o que pagar: os pagamentos ficam como estão. Com o holerite
      // lido e sem horas lançadas, só a transcrição dele é guardada (o que ele pagou não se perde).
      overtime: candidates.length > 0 || hourRecords.length > 0 ? { allocations: gridAllocations(candidates, grid), hourRecords } : null,
      ...linesPayload(lines),
    };

    startSaving(async () => {
      // As horas lançadas vão primeiro: o pagamento do mesmo Salvar pode apontar para elas.
      let hours: IncomeActionResult | null = null;

      if (declaration.changed) {
        hours = await declaration.save();

        if (!hours.ok) {
          setError(hours.message);
          setTab("lancadas");
          return;
        }

        if (onlyHours) {
          onDone(hours);
          return;
        }
      }

      const result = editing
        ? await saveIncomeMonthAction({ ...payload, id: editing.id })
        : await saveIncomeMonthAction({ ...payload, requestId });

      if (!result.ok) {
        setError(hours ? `As horas lançadas foram salvas, o restante não. ${result.message}` : result.message);
        return;
      }

      onDone(result);
    });
  };

  const remove = () => {
    if (declaration.changed && !window.confirm("As horas lançadas digitadas e não salvas serão descartadas. Excluir o mês?")) return;

    startDeleting(async () => {
      const result = await deleteIncomeMonthAction({ id: editing!.id });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      onDone(result);
    });
  };

  const removeHours = () => {
    // Excluir as horas fecha o formulário: o que mudou no restante e não foi salvo se perde.
    if (snapshot !== openedSnapshot && !window.confirm("O que você mudou no lançamento e não salvou será descartado. Excluir as horas lançadas?")) return;

    startDeleting(async () => {
      const result = await deleteOvertimeMonthAction({ id: declaration.existing!.id });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      onDone(result, "overtime");
    });
  };

  return (
    <form
      id={formId}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <Dialog.Title className="truncate text-base font-semibold tracking-[-0.02em]">
            {editing ? `Lançamento de ${formatCompetenceLong(editing.month)}` : "Lançar mês"}
          </Dialog.Title>
        </div>
        <Dialog.Close
          aria-label="Fechar"
          className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <XIcon aria-hidden="true" size={14} weight="bold" />
        </Dialog.Close>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
        <div>
          <div className="max-w-[220px]">
            <Field label="Mês">
              <MonthPicker aria-label="Mês" value={month} onChange={changeMonth} invalid={touched && !isCompetence(month)} />
            </Field>
          </div>
          {opened === "picked" ? (
            <p data-testid="income-month-opened-note" className="mt-2 text-[length:var(--fs-11)] text-muted-foreground">
              Mês já lançado: aberto com os dados dele.
            </p>
          ) : null}
          {pendingExisting ? (
            <div role="alert" data-testid="income-month-switch" className="mt-2 space-y-2 rounded-xl border border-border bg-background/30 p-3 text-xs">
              <p className="text-foreground">
                {formatCompetenceLong(pendingExisting.month)} já está lançado. Abrir esse mês descarta o que você digitou aqui.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onRetarget({ mode: "edit", month: pendingExisting, opened: "picked" })}
                  className={primaryButtonClass}
                >
                  Abrir {formatCompetenceLong(pendingExisting.month)}
                </button>
                <button type="button" onClick={() => setPendingMonth(null)} className={secondaryButtonClass}>
                  Manter o que digitei
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className={cn("space-y-2", tab === "lancadas" && "hidden")} data-testid="income-payslip-pdf">
          <PayslipPdfButton
            onRead={applyRead}
            onError={setPdfError}
            className={highlightedButtonClass}
          />
          {pdfError ? (
            <p role="alert" data-testid="payslip-pdf-error" className="text-xs text-destructive">
              {pdfError}
            </p>
          ) : null}
          {report ? <PdfReportPanel report={report} /> : null}
          {attachments.length > 0 ? (
            <ul data-testid="income-documents" className="space-y-1.5">
              {attachments.map((attachment) => (
                <li key={attachment.id} data-testid="income-document" className="flex items-center gap-2 rounded-lg border border-border bg-background/30 px-2.5 py-1.5 text-xs">
                  <FilePdfIcon aria-hidden="true" className="shrink-0 text-primary" size={15} weight="duotone" />
                  <span className="min-w-0 flex-1 truncate">
                    {attachment.name} <span className="text-muted-foreground">· {formatSize(attachment.sizeBytes)}{attachment.saved ? "" : " · entra ao salvar"}</span>
                  </span>
                  <a href={`/api/recebimentos/documentos/${attachment.id}`} target="_blank" rel="noreferrer" className="shrink-0 font-medium text-primary hover:underline">
                    Abrir
                  </a>
                  <button type="button" aria-label={`Remover ${attachment.name}`} onClick={() => removeAttachment(attachment)} className="shrink-0 text-muted-foreground transition-colors hover:text-destructive">
                    <TrashIcon aria-hidden="true" size={13} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <Tabs.Root value={tab} onValueChange={(value) => setTab(value as MonthTab)}>
          <Tabs.List aria-label="Partes do lançamento" className="relative grid grid-cols-3 rounded-xl border border-border bg-background/40 p-1">
            <Tabs.Indicator className="absolute top-1 bottom-1 left-[var(--active-tab-left)] w-[var(--active-tab-width)] rounded-lg bg-white/[0.07] transition-[left,width] duration-200 ease-out" />
            <Tabs.Tab value="lancamento" className={tabClass}>
              Lançamento
            </Tabs.Tab>
            <Tabs.Tab value="lancadas" data-testid="income-declared-tab" className={tabClass}>
              <span>
                <span className="max-sm:sr-only">Horas</span> <span className="max-sm:inline-block max-sm:first-letter:uppercase">lançadas</span>
              </span>
              {declaration.declared > 0 ? <span className="font-mono text-[length:var(--fs-10)] text-primary max-sm:hidden">{formatHours(declaration.declared)}</span> : null}
            </Tabs.Tab>
            <Tabs.Tab value="pagas" data-testid="income-hours-tab" className={tabClass}>
              <span>
                <span className="max-sm:sr-only">Horas extras</span> <span className="max-sm:inline-block max-sm:first-letter:uppercase">pagas</span>
              </span>
              {paidTotal > 0 ? <span className="font-mono text-[length:var(--fs-10)] text-primary max-sm:hidden">{formatHours(paidTotal)}</span> : null}
            </Tabs.Tab>
          </Tabs.List>

          <Tabs.Panel value="lancamento" className="mt-5 space-y-5 outline-none">
        <IncomeLinesSection
          lines={checkedLines}
          month={month}
          employers={employers}
          touched={touched}
          onChange={updateLine}
          onType={changeType}
          onRemove={(key) => setLines((current) => current.filter((line) => line.key !== key))}
          onAdd={addLine}
        />

        <fieldset className="min-w-0">
          <legend className="mb-2 flex items-center gap-2 text-[length:var(--fs-11)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-chart-spent" />
            Saídas
          </legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {VALUE_FIELDS.map((field) => (
              <Field key={field.key} label={field.label}>
                <MoneyInput
                  label={`Saídas: ${field.label}`}
                  value={values[field.key]}
                  signed
                  invalid={touched && invalidValue(field.key)}
                  onChange={(text) => setValues((current) => ({ ...current, [field.key]: text }))}
                />
              </Field>
            ))}
          </div>
        </fieldset>

        <dl data-testid="income-month-preview" className="space-y-1.5 rounded-xl border border-border bg-background/30 px-3 py-2.5 text-xs">
          <PreviewRow label="Entradas">{formatCents(incomeCents)}</PreviewRow>
          <PreviewRow label="Saídas">{formatCents(spendCents)}</PreviewRow>
          <PreviewRow label="Balanço">
            <span className={incomeCents === spendCents ? "text-foreground" : incomeCents > spendCents ? "text-primary" : "text-chart-spent"}>
              {formatCents(incomeCents - spendCents, { signed: true })}
            </span>
          </PreviewRow>
          {totals.payslipCount > 0 ? <PreviewRow label="Líquido dos holerites">{formatCents(totals.netCents)}</PreviewRow> : null}
          {totals.payslipCount > 0 ? <PreviewRow label="Salário bruto">{formatCents(totals.grossCents)}</PreviewRow> : null}
          {totals.payslipCount > 0 ? <PreviewRow label="Bruto tributável">{formatCents(totals.taxableGrossCents)}</PreviewRow> : null}
        </dl>

        <PayslipStatements statements={statements} onRemove={removeStatement} />
          </Tabs.Panel>

          <Tabs.Panel value="lancadas" className="mt-5 outline-none">
            <DeclarationPanel declaration={declaration} touched={touched} onAttach={attachSheet} onDelete={removeHours} busy={saving || deleting} />
          </Tabs.Panel>

          <Tabs.Panel value="pagas" className="mt-5 outline-none">
            <PaidHoursPanel
              paymentMonth={month}
              candidates={candidates}
              grid={grid}
              onCell={(workMonth, kind, value) => setGrid((current) => ({ ...current, [workMonth]: { ...current[workMonth], [kind]: value } }))}
              pdfHours={pdfHours}
              unknown={pdfUnknown}
              registeredHours={registeredHours}
              recordedHours={overtime.recorded[month] ?? null}
            />
          </Tabs.Panel>
        </Tabs.Root>

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <footer className="flex items-center gap-2 border-t border-border/70 px-5 py-4 sm:px-6">
        {editing && tab !== "lancadas" ? (
          <button
            type="button"
            onClick={remove}
            disabled={saving || deleting}
            className="mr-auto inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40"
          >
            <TrashIcon aria-hidden="true" size={14} />
            Excluir mês
          </button>
        ) : null}
        <Dialog.Close className={cn(secondaryButtonClass, (!editing || tab === "lancadas") && "ml-auto")}>Cancelar</Dialog.Close>
        <button type="submit" disabled={saving || deleting} className={primaryButtonClass}>
          {saving ? "Salvando…" : "Salvar"}
        </button>
      </footer>
    </form>
  );
}

/** O que a leitura do PDF preencheu e o que merece conferência, antes de o usuário salvar. */
function PdfReportPanel({ report }: { report: PdfReport }) {
  return (
    <div data-testid="payslip-pdf-report" className="space-y-1.5 rounded-xl border border-border bg-background/30 px-3 py-2.5 text-xs">
      <p className="font-medium text-foreground">
        Lido do PDF <span className="font-normal text-muted-foreground">({report.model}) · confira antes de salvar</span>
      </p>
      <ul className="space-y-1">
        {report.notes.map((note) => (
          <li key={note} className="text-muted-foreground">
            {note}
          </li>
        ))}
        {report.warnings.map((warning) => (
          <li key={warning.message} data-severity={warning.severity} className={warning.severity === "error" ? "text-destructive" : "text-muted-foreground"}>
            {warning.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

"use client";

import { TrashIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { randomId } from "@/lib/random-id";
import type { IncomeActionResult } from "@/app/actions/income";
import { saveOvertimeEntryAction } from "@/app/actions/overtime";
import { Badge } from "@/components/product/badge";
import { addCompetenceMonths, formatCompetence, formatCompetenceLong, isCompetence, type Competence } from "@/lib/competence";
import type { OvertimeMonthView, OvertimeView } from "@/modules/income/application/get-overtime-view";
import {
  dayOvertime,
  formatHours,
  formatHoursInput,
  isOverdue,
  OVERTIME_CATEGORIES,
  payableByCategory,
  ruleFor,
  STATUS_LABELS,
  totalsFromDays,
  type DayType,
  type OvertimeTotals,
} from "@/modules/income/domain/overtime";
import type { WorkMonthForPayment } from "@/modules/income/domain/payslip-hours";
import {
  Days,
  DeclarationSection,
  invalidHours,
  parseHours,
  PaymentsReadOnly,
  postTimesheet,
  SheetAttach,
  type AttachedSheet,
  type FormDay,
  type Totals,
} from "@/modules/income/ui/overtime-entry-parts";
import { STATUS_TONES } from "@/modules/income/ui/overtime-status";
import { addDays } from "@/modules/portfolio/domain/business-days";

// As horas lançadas de um mês de trabalho (specs 098, 105 e 129): a aba do formulário do mês em que o usuário
// anexa a folha .xlsx ou digita as horas. O estado fica no hook, para o Salvar do mês gravar tudo junto.

type Draft = {
  month: string;
  typed: Totals;
  period: { startsOn: string; endsOn: string };
  compensated: string;
  note: string;
  dayTypes: Record<string, DayType>;
  attached: AttachedSheet | null;
  /** O que havia antes de anexar a folha, para voltar ao remover. */
  beforeAttach: { typed: Totals; period: { startsOn: string; endsOn: string } } | null;
};

const textOf = (totals: Pick<OvertimeTotals, (typeof OVERTIME_CATEGORIES)[number]>): Totals =>
  Object.fromEntries(OVERTIME_CATEGORIES.map((category) => [category, totals[category] > 0 ? formatHoursInput(totals[category]) : ""])) as Totals;

const hoursOf = (totals: Totals) => Object.fromEntries(OVERTIME_CATEGORIES.map((category) => [category, parseHours(totals[category])])) as Record<(typeof OVERTIME_CATEGORIES)[number], number>;

const NO_HOURS = { weekday: 0, weekdayBeyond: 0, saturday: 0, sunday: 0, holiday: 0 };

/** Período sugerido: do dia seguinte ao fim do mês lançado antes até o dia 20. */
function suggestedPeriod(month: string, months: readonly OvertimeMonthView[]) {
  if (!isCompetence(month)) return { startsOn: "", endsOn: "" };
  const previous = months.find((entry) => entry.month === addCompetenceMonths(month, -1));
  return { startsOn: previous ? addDays(previous.endsOn, 1) : `${addCompetenceMonths(month, -1)}-21`, endsOn: `${month}-20` };
}

function draftOf(month: string, months: readonly OvertimeMonthView[]): Draft {
  const existing = months.find((entry) => entry.month === month);

  return {
    month,
    typed: textOf(existing?.totals ?? NO_HOURS),
    period: existing ? { startsOn: existing.startsOn, endsOn: existing.endsOn } : suggestedPeriod(month, months),
    compensated: existing && existing.compensated > 0 ? formatHoursInput(existing.compensated) : "",
    note: existing?.note ?? "",
    dayTypes: {},
    attached: null,
    beforeAttach: null,
  };
}

export function useOvertimeDeclaration({ month, overtime }: { month: string; overtime: OvertimeView }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => draftOf(month, overtime.months));
  const [requestId, setRequestId] = useState(() => randomId());
  const existing = overtime.months.find((entry) => entry.month === draft.month) ?? null;
  const base = draftOf(draft.month, overtime.months);

  const rule = ruleFor(isCompetence(draft.month) ? draft.month : overtime.currentCompetence, overtime.rules);
  const match = draft.attached?.months.find((entry) => entry.month === draft.month) ?? null;
  const importing = match !== null && (match.state === "new" || match.state === "replace");

  // Os dias da folha gravada, com os tipos trocados neste formulário.
  const days: FormDay[] = (existing?.days ?? []).map((day) => {
    const dayType = draft.dayTypes[day.id] ?? day.dayType;
    return { ...day, dayType, ...dayOvertime({ ...day, dayType }, rule.dailyHours) };
  });
  const sheetTotals = match ? match.totals : days.length > 0 ? totalsFromDays(days, rule.dailyHours) : null;
  const typedHours = hoursOf(draft.typed);
  const declared = OVERTIME_CATEGORIES.reduce((sum, category) => sum + typedHours[category], 0);
  const byCategory = payableByCategory({ ...typedHours, shortfall: sheetTotals?.shortfall ?? existing?.totals.shortfall ?? 0 }, parseHours(draft.compensated), rule);
  const payable = Object.values(byCategory).reduce((sum, hours) => sum + hours, 0);

  // Algo a gravar: num mês novo, horas, folha ou observação; num lançado, qualquer campo diferente do gravado.
  const changed =
    draft.attached !== null ||
    Object.keys(draft.dayTypes).length > 0 ||
    draft.note.trim() !== base.note.trim() ||
    OVERTIME_CATEGORIES.some((category) => typedHours[category] !== parseHours(base.typed[category])) ||
    Object.values(draft.typed).some(invalidHours) ||
    (existing !== null &&
      (draft.period.startsOn !== base.period.startsOn || draft.period.endsOn !== base.period.endsOn || parseHours(draft.compensated) !== parseHours(base.compensated)));

  const problem = !isCompetence(draft.month)
    ? "Escolha o mês."
    : !draft.period.startsOn || !draft.period.endsOn
      ? "Informe o período da folha."
      : Object.values(draft.typed).some(invalidHours)
        ? "Revise as horas destacadas."
        : invalidHours(draft.compensated)
          ? "Revise as horas compensadas."
          : parseHours(draft.compensated) > declared
            ? "As horas compensadas passam das lançadas."
            : !draft.attached
              ? null
              : !match
                ? "A folha anexada não tem este mês: remova-a ou anexe a folha certa."
                : match.state === "conflict"
                  ? `O arquivo tem duas folhas diferentes de ${formatCompetence(draft.month)}.`
                  : null;

  const lancado = (value: string) => overtime.months.some((entry) => entry.month === value);
  /** Há horas digitadas e não salvas de um mês escolhido, que ir para `next` descartaria. */
  const losesTyped = (next: string) => changed && next !== draft.month && (lancado(next) || lancado(draft.month));

  /** Recomeça no mês `next`, sem levar o que estava digitado. */
  const reset = (next: string) => setDraft((current) => (next === current.month ? current : draftOf(next, overtime.months)));

  /** O usuário mudou o mês do formulário. Entre meses sem horas lançadas, o que foi digitado acompanha. */
  const moveTo = (next: string) =>
    setDraft((current) => {
      if (next === current.month) return current;
      if (lancado(next) || lancado(current.month)) return draftOf(next, overtime.months);
      return { ...current, month: next, period: current.attached ? current.period : suggestedPeriod(next, overtime.months) };
    });

  // Anexar a folha preenche as horas do mês do formulário.
  const attach = (sheet: AttachedSheet, target: string) => {
    const found = sheet.months.find((entry) => entry.month === target);

    setDraft((current) => {
      const start = target === current.month ? current : draftOf(target, overtime.months);
      return {
        ...start,
        attached: sheet,
        beforeAttach: start.beforeAttach ?? { typed: start.typed, period: start.period },
        ...(found ? { typed: textOf(found.totals), period: { startsOn: found.startsOn, endsOn: found.endsOn } } : {}),
      };
    });
  };

  const clearAttachment = () => setDraft((current) => ({ ...current, ...(current.beforeAttach ?? {}), attached: null, beforeAttach: null }));

  // Trocar o tipo de um dia refaz as horas pela folha.
  const changeDayType = (day: FormDay, dayType: DayType) =>
    setDraft((current) => {
      const dayTypes = { ...current.dayTypes, [day.id]: dayType };
      const next = days.map((entry) => ({ ...entry, dayType: dayTypes[entry.id] ?? entry.dayType }));
      return { ...current, dayTypes, typed: textOf(totalsFromDays(next, rule.dailyHours)) };
    });

  /** Grava a folha anexada e depois as horas como estão nos campos. */
  const save = async (): Promise<IncomeActionResult> => {
    if (importing && draft.attached) {
      const applied = await postTimesheet({ mode: "apply", files: [draft.attached.file], months: [draft.month] });
      if (applied.state !== "imported" || !applied.months.includes(draft.month as Competence)) {
        return { ok: false, message: applied.state === "invalid" ? applied.message : "Não foi possível gravar a folha." };
      }
    }

    // Sem `payments`: os pagamentos do mês ficam como estão (são do holerite).
    const result = await saveOvertimeEntryAction({
      id: existing?.id,
      requestId,
      attached: importing,
      month: draft.month,
      ...draft.period,
      ...draft.typed,
      compensated: draft.compensated,
      note: draft.note.trim() === "" ? null : draft.note,
      dayTypes: importing ? [] : Object.entries(draft.dayTypes).map(([dayId, dayType]) => ({ dayId, dayType })),
    });

    if (!result.ok) return result;

    setDraft((current) => ({ ...current, attached: null, beforeAttach: null, dayTypes: {} }));
    // O pedido foi atendido: um próximo mês novo, neste mesmo formulário, é outro pedido.
    setRequestId(randomId());
    router.refresh();
    return { ok: true, message: `${formatCompetenceLong(draft.month)}: ${formatHours(declared)} lançadas.` };
  };

  /** O mês como o pagamento o vê, já com o que está digitado: dá para lançar e pagar no mesmo Salvar. */
  const forPayment: WorkMonthForPayment | null =
    changed && problem === null && (existing !== null || declared > 0)
      ? {
          month: draft.month as Competence,
          payable,
          payableByCategory: byCategory,
          rule,
          payments: existing?.payments.map((payment) => ({ paymentMonth: payment.paymentMonth, lines: payment.lines })) ?? [],
        }
      : null;

  return { draft, setDraft, existing, days, sheetTotals, typedHours, payable, declared, changed, problem, forPayment, losesTyped, reset, moveTo, attach, clearAttachment, changeDayType, save };
}

export type OvertimeDeclaration = ReturnType<typeof useOvertimeDeclaration>;

export function DeclarationPanel({
  declaration,
  touched,
  onAttach,
  onDelete,
  busy,
}: {
  declaration: OvertimeDeclaration;
  touched: boolean;
  /** A folha foi lida: quem manda no mês é o formulário. */
  onAttach: (sheet: AttachedSheet) => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const { draft, setDraft, existing, days, sheetTotals, typedHours, payable } = declaration;
  const differsFromSheet = sheetTotals !== null && OVERTIME_CATEGORIES.some((category) => sheetTotals[category] !== typedHours[category]);

  if (!isCompetence(draft.month)) {
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">Escolha o mês, ou anexe a folha para ela escolher.</p>
        <SheetAttach competence={draft.month} attached={draft.attached} onAttach={onAttach} onClear={declaration.clearAttachment} month={null} />
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="overtime-entry">
      <p className="flex flex-wrap items-center gap-2 text-[length:var(--fs-11)] text-muted-foreground" data-testid="overtime-entry-subtitle">
        Trabalho de {formatCompetenceLong(draft.month)}, esperado no holerite de {formatCompetence(addCompetenceMonths(draft.month as Competence, 1))}.
        {existing ? <Badge tone={STATUS_TONES[existing.status]}>{STATUS_LABELS[existing.status]}</Badge> : null}
      </p>

      <SheetAttach competence={draft.month} attached={draft.attached} onAttach={onAttach} onClear={declaration.clearAttachment} month={existing} />

      <DeclarationSection
        period={draft.period}
        onPeriod={(patch) => setDraft((current) => ({ ...current, period: { ...current.period, ...patch } }))}
        totals={draft.typed}
        onTotals={(category, value) => setDraft((current) => ({ ...current, typed: { ...current.typed, [category]: value } }))}
        sheetHours={differsFromSheet ? OVERTIME_CATEGORIES.reduce((sum, category) => sum + sheetTotals[category], 0) : null}
        onUseSheet={() => sheetTotals && setDraft((current) => ({ ...current, typed: textOf(sheetTotals) }))}
        compensated={draft.compensated}
        onCompensated={(compensated) => setDraft((current) => ({ ...current, compensated }))}
        note={draft.note}
        onNote={(note) => setDraft((current) => ({ ...current, note }))}
        showCompensated={existing !== null}
        touched={touched}
      />

      {days.length > 0 && !draft.attached ? <Days days={days} onDayType={declaration.changeDayType} /> : null}

      {existing ? (
        <>
          <PaymentsReadOnly payable={payable} paid={existing.paid} overdue={isOverdue(existing.status)} payments={existing.payments} />
          <button
            type="button"
            onClick={onDelete}
            disabled={busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40"
          >
            <TrashIcon aria-hidden="true" size={14} />
            Excluir horas lançadas
          </button>
        </>
      ) : null}
    </div>
  );
}

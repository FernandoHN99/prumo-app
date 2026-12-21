"use client";

import { CaretDownIcon, CircleNotchIcon, FileArrowUpIcon, WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { useRef, useState, type ChangeEvent } from "react";

import { Badge } from "@/components/product/badge";
import { DatePicker } from "@/components/ui/date-picker";
import { adornmentClass } from "@/components/ui/field";
import { Picker } from "@/components/ui/picker";
import { formatCompetence } from "@/lib/competence";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { OvertimeMonthView } from "@/modules/income/application/get-overtime-view";
import type { ImportPreviewMonth, OvertimeImportResponse } from "@/modules/income/application/overtime-import";
import type { IsoDate } from "@/modules/income/domain/income";
import {
  CATEGORY_LABELS,
  DAY_TYPE_LABELS,
  DAY_TYPES,
  defaultDayType,
  formatDayMonth,
  formatHours,
  formatHoursInput,
  formatPeriod,
  OVERTIME_CATEGORIES,
  OVERTIME_PAY_KINDS,
  PAY_KIND_PERCENT,
  parseHoursInput,
  TIMING_LABELS,
  type DayType,
  type OvertimeCategory,
  type PaymentView,
} from "@/modules/income/domain/overtime";
import { Field, highlightedButtonClass, inputClass } from "@/modules/portfolio/ui/edit-dialogs";

// As partes da aba "Horas lançadas" do mês (specs 098, 105 e 129): a folha .xlsx,
// que preenche as horas logo abaixo, e os dias da folha. O pagamento é a aba ao
// lado ("Horas extras pagas") e aqui aparece só para ler. O estado fica em
// `overtime-declaration.tsx` e só é gravado no Salvar; aqui só os campos.

export const sectionTitle = "mb-2 text-[length:var(--fs-11)] font-semibold tracking-[0.12em] text-muted-foreground uppercase";

export type Totals = Record<OvertimeCategory, string>;

export function parseHours(text: string) {
  const hours = parseHoursInput(text);
  return hours === null || Number.isNaN(hours) ? 0 : hours;
}

export function invalidHours(text: string) {
  const hours = parseHoursInput(text);
  return hours !== null && (Number.isNaN(hours) || hours > 74400);
}

export function HoursInput({ label, value, invalid, onChange }: { label: string; value: string; invalid: boolean; onChange: (value: string) => void }) {
  return (
    <span className="relative block">
      <input
        aria-label={label}
        value={value}
        inputMode="decimal"
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          const hours = parseHoursInput(value);
          if (hours !== null && !Number.isNaN(hours)) onChange(formatHoursInput(hours));
        }}
        placeholder="0"
        aria-invalid={invalid || undefined}
        className={cn(inputClass, "pr-7 text-right font-mono tabular-nums", invalid && "border-destructive")}
      />
      <span className={cn("pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center", adornmentClass)}>h</span>
    </span>
  );
}

// ---------------------------------------------------------------- declaração

export function DeclarationSection({
  period,
  onPeriod,
  totals,
  onTotals,
  sheetHours,
  onUseSheet,
  compensated,
  onCompensated,
  note,
  onNote,
  showCompensated,
  touched,
}: {
  period: { startsOn: string; endsOn: string };
  onPeriod: (patch: Partial<{ startsOn: string; endsOn: string }>) => void;
  totals: Totals;
  onTotals: (category: OvertimeCategory, value: string) => void;
  /** As horas da folha, quando os campos não batem com ela. */
  sheetHours: number | null;
  onUseSheet: () => void;
  compensated: string;
  onCompensated: (value: string) => void;
  note: string;
  onNote: (value: string) => void;
  showCompensated: boolean;
  touched: boolean;
}) {
  const declared = OVERTIME_CATEGORIES.reduce((sum, category) => sum + parseHours(totals[category]), 0);

  return (
    <div className="space-y-5" data-testid="overtime-declaration">
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <Field label="Folha de">
          <DatePicker aria-label="Início da folha" value={period.startsOn} onChange={(startsOn) => onPeriod({ startsOn })} invalid={touched && !period.startsOn} />
        </Field>
        <Field label="Até">
          <DatePicker aria-label="Fim da folha" value={period.endsOn} onChange={(endsOn) => onPeriod({ endsOn })} invalid={touched && !period.endsOn} />
        </Field>
      </div>

      <fieldset className="min-w-0">
        <legend className={cn(sectionTitle, "flex w-full items-baseline justify-between")}>
          <span>Horas a mais lançadas</span>
          <span className="font-mono text-foreground normal-case" data-testid="overtime-declared-total">
            {formatHours(declared)}
          </span>
        </legend>
        <div className="divide-y divide-border/60 rounded-xl border border-border bg-background/30">
          {OVERTIME_CATEGORIES.map((category) => (
            <div key={category} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-xs text-foreground/85">{CATEGORY_LABELS[category]}</span>
              <span className="w-[96px] shrink-0">
                <HoursInput label={CATEGORY_LABELS[category]} value={totals[category]} invalid={touched && invalidHours(totals[category])} onChange={(value) => onTotals(category, value)} />
              </span>
            </div>
          ))}
        </div>
        {sheetHours !== null ? (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[length:var(--fs-11)] text-muted-foreground" data-testid="overtime-sheet-differs">
            A folha registra {formatHours(sheetHours)} extras.
            <button type="button" onClick={onUseSheet} className="font-medium text-primary outline-none hover:underline focus-visible:underline">
              Usar as horas da folha
            </button>
          </p>
        ) : null}
      </fieldset>

      <div className={cn("grid grid-cols-1 gap-3", showCompensated && "min-[420px]:grid-cols-[140px_minmax(0,1fr)]")}>
        {showCompensated ? (
          <Field label="Compensadas">
            <HoursInput label="Horas compensadas com folga" value={compensated} invalid={touched && invalidHours(compensated)} onChange={onCompensated} />
          </Field>
        ) : null}
        <Field label="Observação">
          <input aria-label="Observação" value={note} maxLength={500} onChange={(event) => onNote(event.target.value)} className={inputClass} />
        </Field>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- folha

export type EncodedFile = { name: string; data: string };

async function encode(file: File): Promise<EncodedFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return { name: file.name, data: btoa(binary) };
}

/** A rota da importação: `check` lê o arquivo; `apply` grava o mês escolhido. */
export async function postTimesheet(body: unknown): Promise<OvertimeImportResponse> {
  try {
    const response = await fetch("/api/recebimentos/horas-extras/importar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await response.json()) as OvertimeImportResponse;
  } catch {
    return { state: "invalid", message: "Não foi possível falar com o aplicativo. Tente de novo." };
  }
}

export type AttachedSheet = { file: EncodedFile; months: ImportPreviewMonth[]; errors: string[] };

/** Um dia da folha como está no formulário: o tipo pode ter sido trocado e ainda não salvo. */
export type FormDay = { id: string; date: IsoDate; hours: number; dayType: DayType; activity: string | null; hint: string | null; extra: number; shortfall: number };

/**
 * A folha .xlsx que o usuário envia à empresa, no topo do formulário. Lida, ela
 * preenche a declaração logo abaixo (o mês, o período e as horas a mais). No mês
 * que já tem a folha, o botão a troca.
 */
export function SheetAttach({
  competence,
  attached,
  onAttach,
  onClear,
  month,
}: {
  competence: string;
  attached: AttachedSheet | null;
  onAttach: (sheet: AttachedSheet) => void;
  onClear: () => void;
  month: OvertimeMonthView | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const match = attached?.months.find((entry) => entry.month === competence) ?? null;

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setChecking(true);
    const encoded = await encode(file);
    const result = await postTimesheet({ mode: "check", files: [encoded] });
    setChecking(false);

    if (result.state !== "checked") {
      setError(result.state === "invalid" ? result.message : "Resposta inesperada do aplicativo.");
      return;
    }

    onAttach({ file: encoded, months: result.preview.months, errors: result.preview.errors.map((item) => `${item.sourceName}: ${item.message}`) });
  }

  return (
    <div className="space-y-2" data-testid="overtime-attachment">
      <button type="button" className={highlightedButtonClass} disabled={checking} onClick={() => input.current?.click()} data-testid="overtime-attach-button">
        {checking ? <CircleNotchIcon aria-hidden="true" className="animate-spin" size={16} weight="bold" /> : <FileArrowUpIcon aria-hidden="true" size={16} weight="duotone" />}
        {checking ? "Lendo a folha…" : attached || month?.sourceName ? "Trocar a folha de horas (.xlsx)" : "Anexar a folha de horas (.xlsx)"}
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        tabIndex={-1}
        aria-label="Folha de horas"
        onChange={choose}
      />

      {month?.sourceName && !attached ? (
        <p className="text-xs text-muted-foreground">
          Folha <span className="text-foreground">{month.sourceName}</span>
        </p>
      ) : null}

      {attached ? (
        <div className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-xs" data-testid="overtime-attachment-match">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-medium text-foreground">{attached.file.name}</span>
            <button type="button" onClick={onClear} className="shrink-0 text-[length:var(--fs-11)] font-medium text-muted-foreground hover:text-foreground">
              Remover
            </button>
          </div>
          {match ? (
            <>
              <p className="mt-1 text-muted-foreground">
                {formatCompetence(match.month)} · folha de {formatPeriod(match.startsOn, match.endsOn)} · <span className="font-mono text-foreground">{formatHours(match.worked)}</span> a mais
              </p>
              {match.warnings.map((warning) => (
                <p key={warning} className="mt-1 flex gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
                  <WarningCircleIcon aria-hidden="true" size={12} className="mt-0.5 shrink-0" />
                  {warning}
                </p>
              ))}
            </>
          ) : (
            <p role="alert" className="mt-1 text-destructive">
              {attached.months.length === 0
                ? "O arquivo não tem a folha de horas."
                : `O arquivo não tem a folha de ${formatCompetence(competence)} (tem ${attached.months.map((entry) => formatCompetence(entry.month)).join(", ")}).`}
            </p>
          )}
          {attached.errors.map((message) => (
            <p key={message} className="mt-1 text-[length:var(--fs-11)] text-destructive">
              {message}
            </p>
          ))}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="flex items-start gap-2 text-xs leading-5 text-destructive">
          <WarningCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={14} weight="fill" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Os dias da folha, começando recolhidos; trocar o tipo de um dia refaz as horas da declaração. */
export function Days({ days, onDayType }: { days: FormDay[]; onDayType: (day: FormDay, dayType: DayType) => void }) {
  return (
    <details className="group rounded-xl border border-border" data-testid="overtime-days">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[length:var(--fs-11)] font-semibold tracking-[0.12em] text-muted-foreground uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        Dias da folha ({days.length})
        <CaretDownIcon aria-hidden="true" size={12} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="overflow-x-auto border-t border-border/70">
        <table className="w-full text-left text-xs">
          <thead className="text-[length:var(--fs-9)] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
            <tr>
              <th className="px-3 py-2">Dia</th>
              <th className="px-3 py-2">Tipo</th>
              <th className="px-3 py-2 text-right">Horas</th>
              <th className="px-3 py-2 text-right">A mais</th>
              <th className="px-3 py-2">Atividade</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.id} data-testid="overtime-day" data-date={day.date} className={cn("border-t border-border/50", day.extra > 0 && "bg-chart-saved/[0.04]")}>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  <span className="font-mono">{formatDayMonth(day.date)}</span>
                  {day.hint ? <span className="block text-[length:var(--fs-10)] text-muted-foreground">{day.hint}</span> : null}
                </td>
                <td className="px-3 py-1.5">
                  <Picker
                    className="w-[118px]"
                    size="sm"
                    aria-label={`Tipo de ${formatDayMonth(day.date)}`}
                    options={DAY_TYPES.map((type) => ({ value: type, label: DAY_TYPE_LABELS[type] }))}
                    value={day.dayType}
                    searchable={false}
                    changed={day.dayType !== defaultDayType(day.date)}
                    onValueChange={(value) => value !== day.dayType && onDayType(day, value as DayType)}
                  />
                </td>
                <td className="px-3 py-1.5 text-right font-mono">{day.hours === 0 ? <span className="text-muted-foreground/50">—</span> : formatHours(day.hours, { unit: false })}</td>
                <td className={cn("px-3 py-1.5 text-right font-mono", day.extra > 0 ? "text-primary" : "text-muted-foreground/50")}>
                  {day.extra > 0 ? `+${formatHours(day.extra, { unit: false })}` : day.shortfall > 0 ? <span className="text-muted-foreground">−{formatHours(day.shortfall, { unit: false })}</span> : "—"}
                </td>
                <td className="max-w-[220px] truncate px-3 py-1.5 text-muted-foreground max-sm:min-w-[180px] max-sm:whitespace-normal" title={day.activity ?? undefined}>
                  {day.activity ?? ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------- pagamentos (só leitura)

/**
 * O que os holerites já pagaram deste mês, só para ler: as horas pagas se
 * registram no recebimento do holerite (spec 105), onde o PDF preenche tudo
 * junto. O valor e o DSR vêm calculados com a hora normal do holerite.
 */
export function PaymentsReadOnly({ payable, paid, overdue, payments }: { payable: number; paid: number; overdue: boolean; payments: PaymentView[] }) {
  const overpaid = paid > payable;

  return (
    <section className="space-y-3" data-testid="overtime-payment">
      <h3 className={sectionTitle}>Pagamentos</h3>
      <dl className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-background/30 px-3 py-2.5 text-xs" data-testid="overtime-payment-summary">
        <SummaryValue label="Lançadas" value={formatHours(payable)} />
        <SummaryValue label="Pagas" value={formatHours(paid)} />
        <SummaryValue label={overpaid ? "Além do lançado" : "Em aberto"} value={formatHours(Math.abs(payable - paid))} emphasis={overdue && payable > paid} />
      </dl>

      {payments.length > 0 ? (
        <ul className="divide-y divide-border/60 rounded-xl border border-border bg-background/30" aria-label="Pagamentos registrados">
          {payments.map((payment) => (
            <li key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs" data-testid="overtime-payment-row" data-payslip={payment.paymentMonth}>
              <span className="font-medium text-foreground">Holerite de {formatCompetence(payment.paymentMonth)}</span>
              {payment.timing !== "onTime" ? <Badge tone="accent">{TIMING_LABELS[payment.timing]}</Badge> : null}
              <span className="font-mono text-muted-foreground">
                {OVERTIME_PAY_KINDS.flatMap((kind) => {
                  const hours = payment.lines.find((line) => line.kind === kind)?.hours ?? 0;
                  return hours > 0 ? [`${formatHours(hours, { unit: false })} h a ${PAY_KIND_PERCENT[kind]}%`] : [];
                }).join(" · ")}
              </span>
              <span className="ml-auto font-mono text-foreground" data-testid="overtime-payment-total">
                {payment.amountCents === null ? "—" : formatCents(payment.amountCents + (payment.dsrCents ?? 0))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground" data-testid="overtime-payment-none">
          Nenhum holerite pagou este mês ainda.
        </p>
      )}
    </section>
  );
}

function SummaryValue({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div>
      <dt className="text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">{label}</dt>
      <dd className={cn("mt-1 font-mono text-sm", emphasis ? "font-semibold text-chart-spent" : "text-foreground")}>{value}</dd>
    </div>
  );
}

"use client";

import { ScalesIcon, WarningIcon } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { tv } from "tailwind-variants";

import { Segmented, type SegmentedOption } from "@/components/product/segmented";
import type { Breakdown, Mode } from "@/modules/compensation/domain/comparison";
import { SEARCH_LIMIT_MONTHLY } from "@/modules/compensation/domain/parameters";
import type { Horizon, HorizonResult, Origin, ParsedForm } from "@/modules/compensation/application/form-model";

// O resultado da calculadora CLT × PJ (spec 114): o equivalente do outro lado em três prazos, o
// prazo aberto em destaque e a tabela item a item. O mesmo painel aparece ao lado do formulário no
// computador e na folha de baixo no celular.

const reaisFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export function reais(value: number): string {
  const text = reaisFormat.format(Math.abs(Math.round(value)));

  return Math.round(value) < 0 ? `−${text}` : text;
}

const horizonCard = tv({
  base: "relative min-w-0 cursor-pointer rounded-2xl border p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-[0.99]",
  variants: {
    active: {
      true: "border-primary/30 bg-primary/[0.08]",
      false: "border-border bg-card/60 hover:border-primary/20 hover:bg-white/[0.04]",
    },
  },
  defaultVariants: { active: false },
});

// A bolinha de escolha de cada prazo: cheia no prazo aberto, vazia nos outros, para o conjunto ler como botões de clicar.
const horizonDot = tv({
  base: "absolute top-3.5 right-3.5 grid size-3.5 place-items-center rounded-full border transition-colors",
  variants: {
    active: { true: "border-primary bg-primary/20", false: "border-muted-foreground/40" },
  },
  defaultVariants: { active: false },
});

const MODE_OPTIONS: readonly SegmentedOption<Mode>[] = [
  {
    value: "pocket",
    label: "Só o que recebo",
    info: {
      label: "O que conta em Só o que recebo",
      testId: "mode-info-pocket",
      contentTestId: "mode-note",
      content: (
        <p>
          O que chega em dinheiro: salário, benefícios, o 13º proporcional e, do FGTS, só o saque-aniversário (se você
          optou por ele). As férias, o descanso pago e o 1/3, só contam depois de 12 meses.
        </p>
      ),
    },
  },
  {
    value: "rights",
    label: "Todos os direitos",
    info: {
      label: "O que conta em Todos os direitos",
      testId: "mode-info-rights",
      contentTestId: "mode-note",
      content: (
        <p>
          Soma também o que fica guardado em seu nome: as férias proporcionais ao tempo trabalhado e o saldo inteiro do
          FGTS, com rendimento. O 13º entra nos dois.
        </p>
      ),
    },
  },
];

/** Linhas da tabela; as vazias dos dois lados saem. */
function rowsOf(clt: Breakdown, pj: Breakdown, mode: Mode) {
  const rows = [
    { key: "salary", label: "Salário ou nota, líquidos", clt: clt.salary, pj: pj.salary },
    { key: "thirteenth", label: "13º", clt: clt.thirteenth, pj: pj.thirteenth },
    { key: "vacation", label: "Férias pagas (descanso)", clt: clt.vacation, pj: pj.vacation },
    { key: "vacationThird", label: "1/3 de férias", clt: clt.vacationThird, pj: pj.vacationThird },
    { key: "mealVoucher", label: "VA / VR", clt: clt.mealVoucher, pj: pj.mealVoucher },
    { key: "healthPlan", label: "Plano de saúde", clt: clt.healthPlan, pj: pj.healthPlan },
    { key: "other", label: "Outros benefícios", clt: clt.other, pj: pj.other },
    { key: "bonus", label: "Bônus", clt: clt.bonus, pj: pj.bonus },
    {
      key: "fgts",
      label: mode === "pocket" ? "FGTS (saques-aniversário)" : "FGTS (saldo com correção)",
      clt: clt.fgts,
      pj: pj.fgts,
    },
  ];

  return rows.filter((row) => Math.round(row.clt) !== 0 || Math.round(row.pj) !== 0);
}

type Headline = { value: string; unit: string; net: { value: string; unit: string } };

function headline(result: HorizonResult): Headline | null {
  if (!result.ok) {
    return null;
  }

  if (result.kind === "invoice") {
    return {
      value: reais(result.equivalent),
      unit: "por mês na nota",
      net: { value: reais(result.monthlyCash), unit: "líquido por mês, depois de impostos e custos do PJ" },
    };
  }

  return {
    value: reais(result.equivalent),
    unit: "de salário bruto por mês",
    net: { value: reais(result.net), unit: "líquido por mês, depois do INSS e do IR" },
  };
}

function failureText(origin: Origin, result: Extract<HorizonResult, { ok: false }>): string {
  if (result.reason === "above-limit") {
    return `Sem equivalente até ${reais(SEARCH_LIMIT_MONTHLY)} por mês.`;
  }

  return origin === "clt"
    ? "Os benefícios do PJ sozinhos já passam do valor da CLT: qualquer nota empata."
    : "Os benefícios da CLT sozinhos já passam do valor do PJ: qualquer salário empata.";
}

export function ResultEmpty({ origin, invalid }: { origin: Origin; invalid: boolean }) {
  return (
    <div data-testid="result-empty" className="flex flex-col items-center gap-3 py-10 text-center">
      <span className="grid size-12 place-items-center rounded-2xl border border-border bg-card text-primary">
        <ScalesIcon aria-hidden="true" size={22} weight="duotone" />
      </span>
      <p className="max-w-xs text-sm text-muted-foreground">
        {invalid
          ? "Confira os campos destacados para ver o equivalente."
          : origin === "clt"
            ? "Preencha o salário da CLT para ver a nota PJ equivalente."
            : "Preencha a nota do PJ para ver o salário CLT equivalente."}
      </p>
    </div>
  );
}

export function ResultPanel({
  parsed,
  origin,
  horizons,
  selected,
  onSelect,
  mode,
  onMode,
}: {
  parsed: ParsedForm;
  origin: Origin;
  horizons: Horizon[];
  selected: number;
  onSelect: (index: number) => void;
  mode: Mode;
  onMode: (mode: Mode) => void;
}) {
  if (parsed.kind !== "ready") {
    return <ResultEmpty origin={origin} invalid={parsed.kind === "invalid"} />;
  }

  const current = horizons[selected] ?? horizons[1];
  const top = headline(current.result);

  return (
    <div data-testid="result-panel" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-[-0.025em]">
          {origin === "clt" ? "Para empatar com a CLT, peça no PJ" : "CLT equivalente a esta proposta PJ"}
        </h2>
        <Segmented label="O que contar" options={MODE_OPTIONS} value={mode} onChange={onMode} testId="mode-switch" />
      </div>

      <div>
        {top ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span data-testid="result-headline" className="font-mono text-4xl font-medium tracking-[-0.05em] text-primary">
                {top.value}
              </span>
              <span className="text-sm text-muted-foreground">{top.unit}</span>
            </p>
            <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
              <span data-testid="result-net" className="font-mono text-2xl font-medium tracking-[-0.04em] text-chart-up">
                <span className="sr-only">Cerca de </span>
                <span aria-hidden="true" className="mr-1.5 text-chart-up/70">
                  ≈
                </span>
                {top.net.value}
              </span>
              <span className="text-xs text-muted-foreground">{top.net.unit}</span>
            </p>
          </>
        ) : (
          <p data-testid="result-failure" className="text-sm text-muted-foreground">
            {current.result.ok ? "" : failureText(origin, current.result)}
          </p>
        )}
      </div>

      {current.result.ok && current.result.pj.exceedsSimplesLimit ? (
        <Notice testId="result-warning">
          A receita do PJ passa de R$ 3,6 milhões por ano: acima disso o ISS sai do DAS e o Simples deixa de valer (o limite é
          R$ 4,8 milhões). Esta conta não vale; use a alíquota livre nos Ajustes.
        </Notice>
      ) : null}
      {current.result.ok && (current.result.pj.mayOweMinimumTax || current.result.clt.mayOweMinimumTax) ? (
        <Notice testId="result-warning-tax">
          Renda anual acima de R$ 600 mil: pode haver imposto mínimo (IRPFM), que esta conta não considera.
        </Notice>
      ) : null}

      <div role="group" aria-label="Escolha o prazo" data-testid="horizon-group" className="space-y-2">
        <p className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Escolha o prazo</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {horizons.map((horizon, index) => (
            <button
              key={horizon.label}
              type="button"
              aria-pressed={index === selected}
              data-testid={`horizon-${index}`}
              onClick={() => onSelect(index)}
              className={horizonCard({ active: index === selected })}
            >
              <span aria-hidden="true" className={horizonDot({ active: index === selected })}>
                {index === selected ? <span className="size-1.5 rounded-full bg-primary" /> : null}
              </span>
              <span className="block text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                {horizon.label}
              </span>
              <span className="block font-mono text-base font-medium tracking-[-0.04em]" data-testid={`horizon-value-${index}`}>
                {horizon.result.ok ? reais(horizon.result.equivalent) : "Sem equivalente"}
              </span>
            </button>
          ))}
        </div>
      </div>

      {current.result.ok ? <BreakdownTable result={current.result} mode={mode} period={current.hint} /> : null}

    </div>
  );
}

function BreakdownTable({
  result,
  mode,
  period,
}: {
  result: Extract<HorizonResult, { ok: true }>;
  mode: Mode;
  /** O prazo da tabela, por extenso, como "12 meses". */
  period: string;
}) {
  const rows = rowsOf(result.clt, result.pj, mode);

  return (
    <div className="space-y-2">
      <p data-testid="breakdown-title" className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        Item a item, somado em {period}
      </p>
      <div data-testid="breakdown" className="overflow-hidden rounded-2xl border border-border/70">
        <table className="w-full table-fixed text-xs">
          <caption className="sr-only">Item a item, somado em {period}</caption>
          <thead>
            <tr className="text-[length:var(--fs-9)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              <th scope="col" className="w-[44%] px-3 py-2 text-left font-semibold">
                Item
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                CLT
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                PJ
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-border/60">
                <th scope="row" className="px-3 py-2 text-left font-normal text-muted-foreground">
                  {row.label}
                </th>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{Math.round(row.clt) === 0 ? "—" : reais(row.clt)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{Math.round(row.pj) === 0 ? "—" : reais(row.pj)}</td>
              </tr>
            ))}
            <tr className="border-t border-border bg-white/[0.02] font-medium">
              <th scope="row" className="px-3 py-2.5 text-left font-medium">
                Total em {period}
              </th>
              <td data-testid="total-clt" className="px-3 py-2.5 text-right font-mono tabular-nums">
                {reais(result.clt.total)}
              </td>
              <td data-testid="total-pj" className="px-3 py-2.5 text-right font-mono tabular-nums">
                {reais(result.pj.total)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Notice({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <p
      role="note"
      data-testid={testId}
      className="flex items-start gap-2 rounded-xl border border-warning-border bg-warning/60 px-3 py-2.5 text-[length:var(--fs-11)] leading-relaxed text-warning-foreground"
    >
      <WarningIcon aria-hidden="true" size={14} weight="duotone" className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

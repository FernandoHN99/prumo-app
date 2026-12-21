import { isCompetence } from "@/lib/competence";
import { formatAmountInput, MAX_AMOUNT_CENTS, parseAmountInput, type Cents } from "@/lib/money";
import {
  coversWholeMonth,
  defaultTaxable,
  ENTRY_PROBLEMS,
  entryProblem,
  INCOME_ENTRY_KIND_LABELS,
  INCOME_ENTRY_KINDS,
  monthBounds,
  PAYSLIP_KIND_LABELS,
  PAYSLIP_KINDS,
  PAYSLIP_PROBLEMS,
  payslipIncomeCents,
  payslipProblem,
  taxableIncomeCents,
  type EntryProblem,
  type IncomeEntry,
  type IncomeEntryKind,
  type Payslip,
  type PayslipKind,
  type PayslipProblem,
} from "@/modules/income/domain/income";

// A lista única de entradas do formulário "Lançar mês" (spec 107). Cada linha tem um tipo: os de holerite
// (Salário, Férias, 13º e PLR) pedem empresa, período, líquido e bruto; os de entrada simples (VA/VR e
// Outra entrada, esta com nome livre) pedem só o valor. Lógica pura, sem React, para testar. A linha guarda
// os campos das duas famílias, então trocar o tipo e voltar não perde nada.

export type LineType = `payslip:${PayslipKind}` | `entry:${IncomeEntryKind}`;

export type LineFamily = "payslip" | "entry";

/** Todos os tipos que uma linha pode ter, os gravados antes da spec 107 inclusive. */
export const LINE_TYPES: readonly LineType[] = [
  ...PAYSLIP_KINDS.map((kind) => `payslip:${kind}` as const),
  ...INCOME_ENTRY_KINDS.map((kind) => `entry:${kind}` as const),
];

/**
 * O que o seletor oferece para escolher (pedido do usuário em 2026-11-05): os holerites de Salário, Férias, 13º
 * e PLR, o VA/VR e a "Outra entrada", que ele caracteriza com o nome livre. Reembolso, Venda, Presente, FGTS e
 * "Outro holerite" saíram da escolha.
 */
export const SELECTABLE_LINE_TYPES: readonly LineType[] = [
  "payslip:SALARY",
  "payslip:VACATION",
  "payslip:THIRTEENTH",
  "payslip:PROFIT_SHARING",
  "entry:MEAL_VOUCHER",
  "entry:OTHER",
];

/**
 * As opções do seletor de uma linha: as que se podem escolher e, se a linha foi gravada com um tipo que saiu da
 * escolha (FGTS, Venda, Outro holerite...), esse tipo também, para o lançamento antigo abrir e salvar como está.
 * Trocado o tipo, ele não volta a aparecer.
 */
export function lineTypeOptions(current: LineType) {
  const types = SELECTABLE_LINE_TYPES.includes(current) ? SELECTABLE_LINE_TYPES : [...SELECTABLE_LINE_TYPES, current];
  return types.map((type) => ({ value: type, label: LINE_TYPE_LABELS[type] }));
}

/** Nomes do seletor; "Outro" existe nas duas famílias, então ganha um nome que as distingue. */
export const LINE_TYPE_LABELS: Record<LineType, string> = {
  ...(Object.fromEntries(PAYSLIP_KINDS.map((kind) => [`payslip:${kind}`, PAYSLIP_KIND_LABELS[kind]])) as Record<`payslip:${PayslipKind}`, string>),
  ...(Object.fromEntries(INCOME_ENTRY_KINDS.map((kind) => [`entry:${kind}`, INCOME_ENTRY_KIND_LABELS[kind]])) as Record<`entry:${IncomeEntryKind}`, string>),
  "payslip:OTHER": "Outro holerite",
  "entry:OTHER": "Outra entrada",
};

export type LineDraft = {
  key: string;
  type: LineType;
  /** Nome livre: obrigatório nos tipos "Outro". */
  label: string;
  /** Valor da entrada simples. */
  amount: string;
  employer: string;
  startsOn: string;
  endsOn: string;
  net: string;
  gross: string;
  prorated: boolean;
  taxable: boolean;
};

export const familyOf = (type: LineType): LineFamily => (type.startsWith("payslip:") ? "payslip" : "entry");
export const payslipKindOf = (type: LineType) => type.slice("payslip:".length) as PayslipKind;
export const entryKindOf = (type: LineType) => type.slice("entry:".length) as IncomeEntryKind;
export const isOtherType = (type: LineType) => type === "payslip:OTHER" || type === "entry:OTHER";

type Context = { month: string; employer: string };

/** Uma linha nova do tipo pedido: o holerite começa com o mês inteiro e a última empresa usada. */
export function newLine(type: LineType, context: Context & { key: string }): LineDraft {
  const bounds = isCompetence(context.month) ? monthBounds(context.month) : { first: "", last: "" };
  return {
    key: context.key,
    type,
    label: "",
    amount: "",
    employer: context.employer,
    startsOn: bounds.first,
    endsOn: bounds.last,
    net: "",
    gross: "",
    prorated: false,
    taxable: familyOf(type) === "payslip" ? defaultTaxable(payslipKindOf(type)) : true,
  };
}

/**
 * O tipo que o botão "Adicionar entrada" sugere: Salário enquanto não há holerite no mês e, depois, o VA/VR.
 * Só uma sugestão; o seletor da linha troca.
 */
export function suggestedType(lines: readonly LineDraft[]): LineType {
  if (!lines.some((line) => familyOf(line.type) === "payslip")) return "payslip:SALARY";
  return "entry:MEAL_VOUCHER";
}

/**
 * Troca o tipo da linha. Dentro da família, o tipo do holerite refaz o "tributável" pelo padrão dele
 * (13º e PLR começam fora). Entre famílias, o valor que está na tela acompanha, sempre: o líquido vira o
 * valor da entrada e o valor da entrada vira o líquido do holerite (nunca um valor antigo guardado do
 * outro lado); o bruto, a empresa e o período ficam guardados na linha, e vazios recebem os padrões do mês.
 */
export function changeLineType(line: LineDraft, type: LineType, context: Context): LineDraft {
  if (type === line.type) return line;

  const next: LineDraft = { ...line, type };

  if (familyOf(type) === "payslip") {
    if (familyOf(line.type) === "entry") next.net = line.amount;
    if (next.employer.trim() === "") next.employer = context.employer;

    if (isCompetence(context.month) && (next.startsOn === "" || next.endsOn === "")) {
      const bounds = monthBounds(context.month);
      next.startsOn = bounds.first;
      next.endsOn = bounds.last;
    }

    next.taxable = defaultTaxable(payslipKindOf(type));
  } else if (familyOf(line.type) === "payslip") {
    next.amount = line.net;
  }

  return next;
}

/** O mês mudou: as linhas de holerite que cobriam o mês inteiro acompanham o mesmo período no mês novo. */
export function moveWholeMonthLines(lines: readonly LineDraft[], from: string, to: string): LineDraft[] {
  if (!isCompetence(from) || !isCompetence(to)) return [...lines];

  const bounds = monthBounds(to);
  return lines.map((line) =>
    familyOf(line.type) === "payslip" && coversWholeMonth(from, line.startsOn, line.endsOn) ? { ...line, startsOn: bounds.first, endsOn: bounds.last } : line,
  );
}

/** Uma linha de holerite já gravada (ou lida do PDF), no formato do formulário. */
export function lineFromPayslip(payslip: {
  key: string;
  kind: PayslipKind;
  label: string | null;
  employer: string;
  startsOn: string;
  endsOn: string;
  grossCents: Cents;
  netCents: Cents | null;
  prorated: boolean;
  taxable: boolean;
}): LineDraft {
  return {
    key: payslip.key,
    type: `payslip:${payslip.kind}`,
    label: payslip.label ?? "",
    amount: "",
    employer: payslip.employer,
    startsOn: payslip.startsOn,
    endsOn: payslip.endsOn,
    net: payslip.netCents === null ? "" : formatAmountInput(payslip.netCents),
    gross: formatAmountInput(payslip.grossCents),
    prorated: payslip.prorated,
    taxable: payslip.taxable,
  };
}

/** Uma entrada simples já gravada, no formato do formulário. */
export function lineFromEntry(entry: Pick<IncomeEntry, "kind" | "label" | "amountCents"> & { key: string }): LineDraft {
  return {
    key: entry.key,
    type: `entry:${entry.kind}`,
    label: entry.label ?? "",
    amount: formatAmountInput(entry.amountCents),
    employer: "",
    startsOn: "",
    endsOn: "",
    net: "",
    gross: "",
    prorated: false,
    taxable: true,
  };
}

export type LineProblem = PayslipProblem | EntryProblem;

export type CheckedLine = {
  draft: LineDraft;
  family: LineFamily;
  problem: LineProblem | null;
  /** O holerite digitado, com os valores já em centavos (só nas linhas de holerite). */
  payslip: Pick<Payslip, "kind" | "label" | "employer" | "startsOn" | "endsOn" | "grossCents" | "netCents" | "prorated" | "taxable"> | null;
  /** O valor da entrada simples em centavos (só nas linhas de entrada simples). */
  amountCents: Cents | null;
};

/** Confere uma linha pelas regras do domínio, as mesmas que o servidor aplica. */
export function checkLine(month: string, draft: LineDraft): CheckedLine {
  if (familyOf(draft.type) === "entry") {
    const amountCents = parseAmountInput(draft.amount);
    const problem: LineProblem | null =
      amountCents !== null && amountCents > MAX_AMOUNT_CENTS
        ? "amount"
        : entryProblem({ kind: entryKindOf(draft.type), label: draft.label, amountCents: amountCents ?? 0 });
    return { draft, family: "entry", problem, payslip: null, amountCents };
  }

  const grossCents = parseAmountInput(draft.gross);
  const netCents = parseAmountInput(draft.net);
  const payslip = {
    kind: payslipKindOf(draft.type),
    label: draft.label,
    employer: draft.employer,
    startsOn: draft.startsOn,
    endsOn: draft.endsOn,
    grossCents: grossCents ?? 0,
    netCents: netCents ?? -1,
    prorated: draft.prorated,
    taxable: draft.taxable,
  };
  const problem: LineProblem | null = !isCompetence(month)
    ? "dates"
    : grossCents !== null && grossCents > MAX_AMOUNT_CENTS
      ? "gross"
      : netCents !== null && netCents > MAX_AMOUNT_CENTS
        ? "net"
        : payslipProblem(month, payslip);
  return { draft, family: "payslip", problem, payslip, amountCents: null };
}

/** A primeira mensagem de erro entre as linhas, ou nulo se todas estão certas. */
export function firstLineMessage(checked: readonly CheckedLine[]) {
  const found = checked.find((item) => item.problem !== null);
  if (!found || found.problem === null) return null;
  return found.family === "payslip" ? PAYSLIP_PROBLEMS[found.problem as PayslipProblem] : ENTRY_PROBLEMS[found.problem as EntryProblem];
}

export type LineTotals = {
  /** Soma do líquido dos holerites. */
  netCents: Cents;
  /** Soma das entradas simples (VA/VR e as demais). */
  entriesCents: Cents;
  /** Entradas do mês: o líquido dos holerites e as entradas simples. */
  incomeCents: Cents;
  grossCents: Cents;
  taxableGrossCents: Cents;
  payslipCount: number;
};

/**
 * Os totais da prévia. O líquido e o valor da entrada contam assim que são válidos, mesmo com a empresa ou o
 * período ainda em branco; o bruto e o tributável só contam com a linha toda certa.
 */
export function lineTotals(checked: readonly CheckedLine[]): LineTotals {
  let netCents = 0;
  let entriesCents = 0;
  let grossCents = 0;
  let taxableGrossCents = 0;
  let payslipCount = 0;

  for (const item of checked) {
    if (item.payslip) {
      payslipCount += 1;
      if (item.payslip.netCents >= 0 && item.payslip.netCents <= MAX_AMOUNT_CENTS) netCents += item.payslip.netCents;

      if (item.problem === null) {
        grossCents += payslipIncomeCents(item.payslip);
        taxableGrossCents += taxableIncomeCents(item.payslip);
      }
    } else if (item.amountCents !== null && item.amountCents > 0 && item.amountCents <= MAX_AMOUNT_CENTS) {
      entriesCents += item.amountCents;
    }
  }

  return { netCents, entriesCents, incomeCents: netCents + entriesCents, grossCents, taxableGrossCents, payslipCount };
}

export type LinesPayload = {
  payslips: {
    kind: PayslipKind;
    label: string | null;
    employer: string;
    startsOn: string;
    endsOn: string;
    gross: string;
    net: string;
    prorated: boolean;
    taxable: boolean;
  }[];
  entries: { kind: IncomeEntryKind; label: string | null; amount: string }[];
};

/** Separa a lista nas duas listas que a ação grava, mantendo a ordem digitada dentro de cada uma. */
export function linesPayload(lines: readonly LineDraft[]): LinesPayload {
  const payload: LinesPayload = { payslips: [], entries: [] };

  for (const line of lines) {
    const label = isOtherType(line.type) ? line.label.trim() : null;

    if (familyOf(line.type) === "payslip") {
      payload.payslips.push({
        kind: payslipKindOf(line.type),
        label,
        employer: line.employer.trim(),
        startsOn: line.startsOn,
        endsOn: line.endsOn,
        gross: line.gross,
        net: line.net,
        prorated: line.prorated,
        taxable: line.taxable,
      });
    } else {
      payload.entries.push({ kind: entryKindOf(line.type), label, amount: line.amount });
    }
  }

  return payload;
}

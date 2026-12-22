import type { Competence } from "@/lib/competence";
import type { Cents } from "@/lib/money";
import type { StoredStatement } from "@/modules/income/domain/payslip-statement";

// Recebimentos (spec 088): entradas, saídas e holerites de cada mês, como a
// tabela de entradas e saídas e a aba Previdência do Excel. Tudo em centavos.
// Os totais e o balanço são derivados aqui e nunca guardados no banco. Desde a
// spec 107 as entradas do mês são os holerites (cada um com líquido e bruto) e as
// entradas com tipo, VA/VR incluído; o mês não tem mais um líquido próprio.

/** Data no formato AAAA-MM-DD. */
export type IsoDate = string;

export const PAYSLIP_KINDS = ["SALARY", "VACATION", "THIRTEENTH", "PROFIT_SHARING", "OTHER"] as const;
export type PayslipKind = (typeof PAYSLIP_KINDS)[number];

/** Nomes padrão das linhas do holerite; "Outro" pede um nome livre. */
export const PAYSLIP_KIND_LABELS: Record<PayslipKind, string> = {
  SALARY: "Salário",
  VACATION: "Férias",
  THIRTEENTH: "13º salário",
  PROFIT_SHARING: "PLR",
  OTHER: "Outro",
};

/**
 * Se a linha começa tributável, pelo tipo: 13º salário e PLR têm tributação
 * exclusiva na fonte e ficam fora da renda tributável que define o limite de
 * 12% do PGBL (spec 089). É só o padrão; quem decide é o campo `taxable` da
 * linha, que o usuário pode trocar (spec 095).
 */
export function defaultTaxable(kind: PayslipKind) {
  return kind !== "THIRTEENTH" && kind !== "PROFIT_SHARING";
}

/** As saídas digitadas do mês; nulo é campo não lançado, diferente de zero. */
export type IncomeValues = {
  cardSpendCents: Cents | null;
  pixSpendCents: Cents | null;
  mealVoucherSpendCents: Cents | null;
};

export const INCOME_VALUE_KEYS = [
  "cardSpendCents",
  "pixSpendCents",
  "mealVoucherSpendCents",
] as const satisfies readonly (keyof IncomeValues)[];

export type Payslip = {
  id: string;
  kind: PayslipKind;
  label: string | null;
  employer: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  grossCents: Cents;
  /** Salário líquido deste holerite (spec 107); zero quando o líquido do PDF está em outra linha. */
  netCents: Cents;
  prorated: boolean;
  /** Entra na renda tributável do limite do PGBL. */
  taxable: boolean;
};

/**
 * Entradas do mês fora do holerite (spec 100): rendas que não vêm do holerite,
 * como o saque-aniversário do FGTS, e o VA/VR recebido (spec 107). Somam nas
 * Entradas e ficam fora do bruto, da Previdência e das horas extras.
 */
export const INCOME_ENTRY_KINDS = ["MEAL_VOUCHER", "FGTS_BIRTHDAY", "REIMBURSEMENT", "SALE", "GIFT", "OTHER"] as const;
export type IncomeEntryKind = (typeof INCOME_ENTRY_KINDS)[number];

export const INCOME_ENTRY_KIND_LABELS: Record<IncomeEntryKind, string> = {
  MEAL_VOUCHER: "VA/VR",
  FGTS_BIRTHDAY: "FGTS (saque-aniversário)",
  REIMBURSEMENT: "Reembolso",
  SALE: "Venda",
  GIFT: "Presente",
  OTHER: "Outro",
};

export type IncomeEntry = {
  id: string;
  kind: IncomeEntryKind;
  label: string | null;
  amountCents: Cents;
};

/** Um PDF anexado ao mês (spec 103): o arquivo fica no armazenamento privado. */
export type IncomeDocument = {
  id: string;
  name: string;
  sizeBytes: number;
};

export type IncomeMonth = IncomeValues & {
  id: string;
  month: Competence;
  payslips: Payslip[];
  entries: IncomeEntry[];
  documents: IncomeDocument[];
  /** Os holerites transcritos linha a linha (spec 131). */
  statements: StoredStatement[];
};

export type MonthTotals = {
  /** Entradas do mês: o líquido dos holerites e as entradas com tipo (VA/VR, FGTS...). */
  incomeCents: Cents;
  /** Parte das entradas que vem do líquido dos holerites (spec 107). */
  netIncomeCents: Cents;
  /** Parte das entradas que vem do VA/VR recebido (entradas do tipo MEAL_VOUCHER). */
  mealVoucherCents: Cents;
  /** Parte das entradas que vem das demais entradas (spec 100): tudo que não é VA/VR. */
  otherIncomeCents: Cents;
  spendCents: Cents;
  balanceCents: Cents;
  /** Soma da renda das linhas do holerite, de todos os tipos. */
  grossCents: Cents;
  /** Parte do bruto que entra na renda tributável: só as linhas marcadas. */
  taxableGrossCents: Cents;
  /** Algum valor de entrada ou saída foi lançado. */
  hasValues: boolean;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string): value is IsoDate {
  const match = ISO_DATE.exec(value);

  if (!match) {
    return false;
  }

  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

function utc(date: IsoDate) {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Primeiro e último dia do mês, AAAA-MM-DD. */
export function monthBounds(month: Competence): { first: IsoDate; last: IsoDate } {
  const [year, number] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, "0")}` };
}

/** Dias trabalhados, contando o início e o fim, como `DAYS(fim; início) + 1`. */
export function daysWorked(startsOn: IsoDate, endsOn: IsoDate) {
  return Math.round((utc(endsOn) - utc(startsOn)) / DAY_MS) + 1;
}

/** O período cobre o mês inteiro, do dia 1 ao último. */
export function coversWholeMonth(month: Competence, startsOn: IsoDate, endsOn: IsoDate) {
  const bounds = monthBounds(month);
  return startsOn === bounds.first && endsOn === bounds.last;
}

/** Salário por dia, com o mês comercial de 30 dias da planilha. */
export function dailyRateCents(grossCents: Cents): Cents {
  return Math.round(grossCents / 30);
}

/**
 * Renda da linha: proporcional, dias × bruto ÷ 30, quando "Necessário
 * calcular"; senão, o bruto inteiro. Arredonda por linha, como a planilha
 * mostra (R$ 200,00 de 2 dias de R$ 3.000,00).
 */
export function payslipIncomeCents(payslip: Pick<Payslip, "grossCents" | "prorated" | "startsOn" | "endsOn">): Cents {
  if (!payslip.prorated) {
    return payslip.grossCents;
  }

  return Math.round((payslip.grossCents * daysWorked(payslip.startsOn, payslip.endsOn)) / 30);
}

/** Renda que entra na base dos 12%: a da linha, se ela está marcada como tributável. */
export function taxableIncomeCents(payslip: Pick<Payslip, "taxable" | "grossCents" | "prorated" | "startsOn" | "endsOn">): Cents {
  return payslip.taxable ? payslipIncomeCents(payslip) : 0;
}

/** Nome da entrada: o nome livre ou o do tipo. */
export function entryName(entry: Pick<IncomeEntry, "kind" | "label">) {
  return entry.label?.trim() || INCOME_ENTRY_KIND_LABELS[entry.kind];
}

/** Nome da linha: o nome livre ou o do tipo. */
export function payslipName(payslip: Pick<Payslip, "kind" | "label">) {
  return payslip.label?.trim() || PAYSLIP_KIND_LABELS[payslip.kind];
}

/** Soma das entradas de um grupo: o VA/VR, ou as demais. */
export function entriesTotalCents(entries: readonly Pick<IncomeEntry, "kind" | "amountCents">[], group: "mealVoucher" | "other") {
  return entries.reduce((sum, entry) => sum + ((entry.kind === "MEAL_VOUCHER") === (group === "mealVoucher") ? entry.amountCents : 0), 0);
}

export function monthTotals(
  month: IncomeValues & { payslips: readonly Payslip[]; entries?: readonly Pick<IncomeEntry, "kind" | "amountCents">[] },
): MonthTotals {
  const value = (cents: Cents | null) => cents ?? 0;
  const entries = month.entries ?? [];
  const netIncomeCents = month.payslips.reduce((sum, payslip) => sum + payslip.netCents, 0);
  const mealVoucherCents = entriesTotalCents(entries, "mealVoucher");
  const otherIncomeCents = entriesTotalCents(entries, "other");
  const incomeCents = netIncomeCents + mealVoucherCents + otherIncomeCents;
  const spendCents = value(month.cardSpendCents) + value(month.pixSpendCents) + value(month.mealVoucherSpendCents);

  return {
    incomeCents,
    netIncomeCents,
    mealVoucherCents,
    otherIncomeCents,
    spendCents,
    balanceCents: incomeCents - spendCents,
    grossCents: month.payslips.reduce((sum, payslip) => sum + payslipIncomeCents(payslip), 0),
    taxableGrossCents: month.payslips.reduce((sum, payslip) => sum + taxableIncomeCents(payslip), 0),
    // Um holerite sempre traz o líquido (spec 107), então o mês só com holerites também conta como lançado.
    hasValues: month.payslips.length > 0 || entries.length > 0 || INCOME_VALUE_KEYS.some((key) => month[key] !== null),
  };
}

/** Soma de uma coluna no ano e a média dos meses em que ela tem valor. */
export type ColumnStat = { totalCents: Cents; averageCents: Cents; months: number };

export const YEAR_COLUMN_KEYS = [
  "gross",
  "net",
  "mealVoucher",
  "other",
  "income",
  "card",
  "pix",
  "mealVoucherSpend",
  "spend",
  "balance",
] as const;
export type YearColumnKey = (typeof YEAR_COLUMN_KEYS)[number];
export type YearColumns = Record<YearColumnKey, ColumnStat>;

export type YearSummary = {
  year: number;
  months: (IncomeMonth & { totals: MonthTotals })[];
  totals: { incomeCents: Cents; spendCents: Cents; balanceCents: Cents; grossCents: Cents; taxableGrossCents: Cents };
  /** Total e média de cada coluna da tabela, para o rodapé. */
  columns: YearColumns;
  /** Meses com entradas ou saídas lançadas. */
  launched: number;
};

/**
 * Taxa de poupança: o balanço como parte das entradas, em % inteiro. Sem
 * entradas não há taxa; um balanço negativo dá taxa negativa.
 */
export function savingsRatePercent(incomeCents: Cents, balanceCents: Cents): number | null {
  return incomeCents > 0 ? Math.round((balanceCents / incomeCents) * 100) : null;
}

export function yearOf(month: Competence) {
  return Number(month.slice(0, 4));
}

/** Anos com meses lançados e o ano atual, do mais recente ao mais antigo. */
export function incomeYears(months: readonly Pick<IncomeMonth, "month">[], currentYear: number) {
  return [...new Set([currentYear, ...months.map((month) => yearOf(month.month))])].sort((a, b) => b - a);
}

const COLUMN_VALUES: Record<YearColumnKey, (month: IncomeMonth & { totals: MonthTotals }) => Cents | null> = {
  gross: (month) => (month.payslips.length > 0 ? month.totals.grossCents : null),
  net: (month) => (month.payslips.length > 0 ? month.totals.netIncomeCents : null),
  mealVoucher: (month) => (month.entries.some((entry) => entry.kind === "MEAL_VOUCHER") ? month.totals.mealVoucherCents : null),
  other: (month) => (month.entries.some((entry) => entry.kind !== "MEAL_VOUCHER") ? month.totals.otherIncomeCents : null),
  income: (month) => (month.totals.hasValues ? month.totals.incomeCents : null),
  card: (month) => month.cardSpendCents,
  pix: (month) => month.pixSpendCents,
  mealVoucherSpend: (month) => month.mealVoucherSpendCents,
  spend: (month) => (month.totals.hasValues ? month.totals.spendCents : null),
  balance: (month) => (month.totals.hasValues ? month.totals.balanceCents : null),
};

/** Valor de uma coluna num mês; nulo é não lançado (a tela mostra "—"), diferente de zero. */
export function columnValue(month: IncomeMonth & { totals: MonthTotals }, key: YearColumnKey): Cents | null {
  return COLUMN_VALUES[key](month);
}

export function summarizeYear(months: readonly IncomeMonth[], year: number): YearSummary {
  const selected = months
    .filter((month) => yearOf(month.month) === year)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((month) => ({ ...month, totals: monthTotals(month) }));

  const columns = Object.fromEntries(
    YEAR_COLUMN_KEYS.map((key) => {
      const values = selected.map((month) => columnValue(month, key)).filter((value): value is Cents => value !== null);
      const totalCents = values.reduce((sum, value) => sum + value, 0);
      return [key, { totalCents, averageCents: values.length > 0 ? Math.round(totalCents / values.length) : 0, months: values.length }];
    }),
  ) as YearColumns;

  return {
    year,
    months: selected,
    columns,
    launched: selected.filter((month) => month.totals.hasValues).length,
    totals: selected.reduce(
      (sum, month) => ({
        incomeCents: sum.incomeCents + month.totals.incomeCents,
        spendCents: sum.spendCents + month.totals.spendCents,
        balanceCents: sum.balanceCents + month.totals.balanceCents,
        grossCents: sum.grossCents + month.totals.grossCents,
        taxableGrossCents: sum.taxableGrossCents + month.totals.taxableGrossCents,
      }),
      { incomeCents: 0, spendCents: 0, balanceCents: 0, grossCents: 0, taxableGrossCents: 0 },
    ),
  };
}

export type PayslipProblem = "employer" | "label" | "gross" | "net" | "dates" | "order" | "outside";

/**
 * Confere uma linha do holerite: empresa, nome no tipo Outro, bruto positivo,
 * líquido sem negativo (zero vale, spec 107) e o período dentro do mês do
 * registro, com o fim depois do início.
 */
export function payslipProblem(
  month: Competence,
  payslip: Pick<Payslip, "kind" | "label" | "employer" | "startsOn" | "endsOn" | "grossCents" | "netCents">,
): PayslipProblem | null {
  if (payslip.employer.trim() === "") return "employer";
  if (payslip.kind === "OTHER" && !payslip.label?.trim()) return "label";
  if (!(payslip.grossCents > 0)) return "gross";
  if (!Number.isInteger(payslip.netCents) || payslip.netCents < 0) return "net";
  if (!isIsoDate(payslip.startsOn) || !isIsoDate(payslip.endsOn)) return "dates";
  if (payslip.endsOn < payslip.startsOn) return "order";

  const bounds = monthBounds(month);
  if (payslip.startsOn < bounds.first || payslip.endsOn > bounds.last) return "outside";

  return null;
}

export type EntryProblem = "label" | "amount";

/** Confere uma outra entrada: nome no tipo Outro e valor positivo. */
export function entryProblem(entry: Pick<IncomeEntry, "kind" | "label" | "amountCents">): EntryProblem | null {
  if (entry.kind === "OTHER" && !entry.label?.trim()) return "label";
  if (!(entry.amountCents > 0)) return "amount";
  return null;
}

export const ENTRY_PROBLEMS: Record<EntryProblem, string> = {
  label: "Dê um nome à entrada do tipo Outro.",
  amount: "Informe um valor maior que zero em cada entrada.",
};

export const PAYSLIP_PROBLEMS: Record<PayslipProblem, string> = {
  employer: "Informe a empresa de cada holerite.",
  label: "Dê um nome ao holerite do tipo Outro.",
  gross: "Informe um salário bruto maior que zero.",
  net: "Informe o líquido de cada holerite (use 0 quando ele está em outra linha).",
  dates: "Informe o início e o fim de cada holerite.",
  order: "O fim do período vem antes do início.",
  outside: "O período do holerite precisa estar dentro do mês.",
};

import { MAX_AMOUNT_CENTS, parseAmountInput } from "@/lib/money";
import { grossFromNet } from "@/modules/compensation/domain/clt";
import {
  cltValue,
  equivalentClt,
  equivalentPj,
  pjValue,
  steadyInvoices,
  type Assumptions,
  type Breakdown,
  type CltOffer,
  type Mode,
  type PjBase,
} from "@/modules/compensation/domain/comparison";
import { FGTS_DEFAULT_ANNUAL_RETURN } from "@/modules/compensation/domain/parameters";
import { pjInvoiceFromNet } from "@/modules/compensation/domain/pj";

// O modelo do formulário da calculadora CLT × PJ (spec 114): o texto digitado nos
// campos vira as ofertas do domínio e, delas, o equivalente nos três prazos. Sem
// React, para testar sem tela. Campos em branco valem zero (exceto o prazo curto);
// texto que não é número, ou fora da faixa, destaca o campo em vez de calcular.

export type Origin = "clt" | "pj";
export type CltBasis = "gross" | "net";

export type FormState = {
  /** O lado que o usuário preencheu por último; o outro é calculado. */
  origin: Origin;
  cltBasis: CltBasis;
  /** O valor do PJ informado: a nota (bruto) ou o líquido médio por mês. */
  pjBasis: CltBasis;
  cltAmount: string;
  dependents: string;
  pjInvoice: string;
  cltMeal: string;
  cltHealth: string;
  cltOther: string;
  cltDiscount: string;
  cltBonus: string;
  cltRaise: string;
  pjMeal: string;
  pjHealth: string;
  pjOther: string;
  pjBonus: string;
  pjRaise: string;
  pjExtra: string;
  pjPaidDays: string;
  regime: "simples" | "flat";
  flatRate: string;
  proLabore: "auto" | "fixed";
  proLaboreAmount: string;
  fixedCosts: string;
  daysOff: string;
  fgtsReturn: string;
  /** Saque-aniversário do FGTS: "yes" ou "no". */
  fgtsBirthday: "yes" | "no";
  shortMonths: string;
};

export const DEFAULT_FORM: FormState = {
  origin: "clt",
  cltBasis: "gross",
  pjBasis: "gross",
  cltAmount: "",
  dependents: "0",
  pjInvoice: "",
  cltMeal: "",
  cltHealth: "",
  cltOther: "",
  cltDiscount: "",
  cltBonus: "",
  cltRaise: "",
  pjMeal: "",
  pjHealth: "",
  pjOther: "",
  pjBonus: "",
  pjRaise: "",
  pjExtra: "",
  pjPaidDays: "",
  regime: "simples",
  flatRate: "6",
  proLabore: "auto",
  proLaboreAmount: "",
  fixedCosts: "400,00",
  daysOff: "30",
  fgtsReturn: String(Math.round(FGTS_DEFAULT_ANNUAL_RETURN * 1000) / 10),
  fgtsBirthday: "yes",
  shortMonths: "6",
};

export type FieldName = keyof FormState;

const CHOICES: Partial<Record<FieldName, readonly string[]>> = {
  origin: ["clt", "pj"],
  cltBasis: ["gross", "net"],
  pjBasis: ["gross", "net"],
  regime: ["simples", "flat"],
  proLabore: ["auto", "fixed"],
  fgtsBirthday: ["yes", "no"],
};

/** Rascunho guardado no navegador, conferido campo a campo; o que não servir volta ao padrão. */
export function sanitizeDraft(value: unknown): FormState {
  const draft: Record<string, string> = { ...DEFAULT_FORM };

  if (typeof value !== "object" || value === null) {
    return draft as FormState;
  }

  for (const key of Object.keys(DEFAULT_FORM) as FieldName[]) {
    const saved = (value as Record<string, unknown>)[key];
    const choices = CHOICES[key];

    if (typeof saved !== "string" || saved.length > 40 || (choices && !choices.includes(saved))) {
      continue;
    }

    draft[key] = saved;
  }

  return draft as FormState;
}

export type Inputs = {
  origin: Origin;
  /** A oferta CLT; no sentido PJ → CLT o bruto é zero e só os benefícios valem. */
  clt: CltOffer;
  pjBase: PjBase;
  /** A nota do PJ preenchida; zero quando o usuário parte da CLT. */
  pjInvoice: number;
  assumptions: Assumptions;
  shortMonths: number;
};

export type ParsedForm =
  | { kind: "incomplete" }
  | { kind: "invalid"; fields: FieldName[] }
  | { kind: "ready"; inputs: Inputs };

const DECIMAL = /^\d+([.,]\d+)?$/;

type Collector = { invalid: Set<FieldName> };

/** Reais de um campo de dinheiro; em branco vale zero e texto inválido marca o campo. */
function amount(state: FormState, field: FieldName, collector: Collector): number {
  const text = String(state[field]).trim();

  if (text === "") {
    return 0;
  }

  const cents = parseAmountInput(text);

  if (cents === null || cents > MAX_AMOUNT_CENTS) {
    collector.invalid.add(field);
    return 0;
  }

  return cents / 100;
}

function decimal(state: FormState, field: FieldName, min: number, max: number, collector: Collector, blank = 0): number {
  const text = String(state[field]).trim();

  if (text === "") {
    return blank;
  }

  const value = DECIMAL.test(text) ? Number(text.replace(",", ".")) : Number.NaN;

  if (!Number.isFinite(value) || value < min || value > max) {
    collector.invalid.add(field);
    return blank;
  }

  return value;
}

function integer(state: FormState, field: FieldName, min: number, max: number, collector: Collector, blank = 0): number {
  const text = String(state[field]).trim();

  if (text !== "" && !/^\d+$/.test(text)) {
    collector.invalid.add(field);
    return blank;
  }

  return decimal(state, field, min, max, collector, blank);
}

export function parseForm(state: FormState): ParsedForm {
  const collector: Collector = { invalid: new Set() };
  const main = state.origin === "clt" ? amount(state, "cltAmount", collector) : amount(state, "pjInvoice", collector);

  const dependents = integer(state, "dependents", 0, 20, collector);
  const healthDiscount = amount(state, "cltDiscount", collector);

  const clt: CltOffer = {
    gross: 0,
    dependents,
    healthDiscount,
    mealVoucher: amount(state, "cltMeal", collector),
    healthPlan: amount(state, "cltHealth", collector),
    other: amount(state, "cltOther", collector),
    annualBonusNet: amount(state, "cltBonus", collector),
    annualRaise: decimal(state, "cltRaise", 0, 50, collector) / 100,
  };

  const pjBase: PjBase = {
    extraInvoices: decimal(state, "pjExtra", 0, 3, collector),
    paidVacationDays: integer(state, "pjPaidDays", 0, 30, collector),
    mealVoucher: amount(state, "pjMeal", collector),
    healthPlan: amount(state, "pjHealth", collector),
    other: amount(state, "pjOther", collector),
    annualBonusNet: amount(state, "pjBonus", collector),
    annualRaise: decimal(state, "pjRaise", 0, 50, collector) / 100,
  };

  const flatRate = state.regime === "flat" ? decimal(state, "flatRate", 0, 40, collector) / 100 : 0;
  const proLaboreAmount = state.proLabore === "fixed" ? amount(state, "proLaboreAmount", collector) : 0;

  const assumptions: Assumptions = {
    company: {
      regime: state.regime === "flat" ? { kind: "flat", rate: flatRate } : { kind: "simples" },
      proLabore: state.proLabore === "fixed" ? { kind: "fixed", monthly: proLaboreAmount } : { kind: "auto" },
      fixedCostsMonthly: amount(state, "fixedCosts", collector),
    },
    vacationDaysOff: integer(state, "daysOff", 0, 30, collector),
    fgtsAnnualReturn: decimal(state, "fgtsReturn", 0, 30, collector) / 100,
    fgtsBirthday: state.fgtsBirthday === "yes",
  };

  const shortMonths = integer(state, "shortMonths", 1, 11, collector, 6);

  if (state.origin === "clt" && state.cltBasis === "gross") {
    clt.gross = main;
  } else if (state.origin === "clt" && collector.invalid.size === 0 && main > 0) {
    const gross = grossFromNet(main, dependents, healthDiscount);

    if (gross === null) {
      collector.invalid.add("cltAmount");
    } else {
      clt.gross = gross;
    }
  }

  // O PJ informado em líquido vira nota: o líquido médio mensal de um ano estável, com as premissas de agora.
  let pjInvoice = state.origin === "pj" ? main : 0;

  if (state.origin === "pj" && state.pjBasis === "net" && collector.invalid.size === 0 && main > 0) {
    const invoice = pjInvoiceFromNet(main, assumptions.company, steadyInvoices(pjBase, assumptions));

    if (invoice === null) {
      collector.invalid.add("pjInvoice");
    } else {
      pjInvoice = invoice;
    }
  }

  if (collector.invalid.size > 0) {
    return { kind: "invalid", fields: [...collector.invalid] };
  }

  if (main <= 0) {
    return { kind: "incomplete" };
  }

  return {
    kind: "ready",
    inputs: {
      origin: state.origin,
      clt,
      pjBase,
      pjInvoice,
      assumptions,
      shortMonths,
    },
  };
}

export type HorizonResult =
  | { ok: true; kind: "invoice"; equivalent: number; monthlyCash: number; clt: Breakdown; pj: Breakdown }
  | { ok: true; kind: "gross"; equivalent: number; net: number; clt: Breakdown; pj: Breakdown }
  | { ok: false; reason: "above-limit" | "below-floor" };

export type Horizon = {
  months: number;
  /** O prazo no cartão: os meses do prazo curto ("6 meses"), "1 ano" ou "5 anos". */
  label: string;
  /** Os meses, por extenso ("12 meses"), para o título da tabela. */
  hint: string;
  result: HorizonResult;
};

function monthsText(months: number): string {
  return months === 1 ? "1 mês" : `${months} meses`;
}

/** O equivalente do outro lado em cada prazo: o curto (até 1 ano), 1 ano e 5 anos. */
export function computeHorizons(inputs: Inputs, mode: Mode): Horizon[] {
  const periods = [
    { months: inputs.shortMonths, label: monthsText(inputs.shortMonths) },
    { months: 12, label: "1 ano" },
    { months: 60, label: "5 anos" },
  ];

  return periods.map(({ months, label }) => ({
    months,
    label,
    hint: monthsText(months),
    result: resultFor(inputs, months, mode),
  }));
}

function resultFor(inputs: Inputs, months: number, mode: Mode): HorizonResult {
  const { assumptions } = inputs;

  if (inputs.origin === "clt") {
    const found = equivalentPj(inputs.clt, inputs.pjBase, assumptions, months, mode);

    if (!found.ok) {
      return found;
    }

    const { salary, vacation, thirteenth } = found.value;

    return {
      ok: true,
      kind: "invoice",
      equivalent: found.invoice,
      monthlyCash: (salary + vacation + thirteenth) / months,
      clt: cltValue(inputs.clt, assumptions, months, mode),
      pj: found.value,
    };
  }

  const pj = { ...inputs.pjBase, invoice: inputs.pjInvoice };
  const cltBase: Omit<CltOffer, "gross"> = inputs.clt;
  const found = equivalentClt(pj, cltBase, assumptions, months, mode);

  if (!found.ok) {
    return found;
  }

  return {
    ok: true,
    kind: "gross",
    equivalent: found.gross,
    net: found.net,
    clt: found.value,
    pj: pjValue(pj, assumptions, months, mode),
  };
}

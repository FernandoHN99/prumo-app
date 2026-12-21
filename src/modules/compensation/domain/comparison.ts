import {
  fgtsMonthlyDeposit,
  fgtsWithdrawal,
  netMonthly,
  thirteenthNet,
  vacationThirdNet,
} from "@/modules/compensation/domain/clt";
import { IRPFM_ANNUAL_THRESHOLD } from "@/modules/compensation/domain/parameters";
import { pjBreakpoints, pjNet, type PjCompany } from "@/modules/compensation/domain/pj";
import { smallestAtLeast, type Solution } from "@/modules/compensation/domain/search";

// Valor de cada proposta num prazo e a equivalência entre os lados (spec 114).
//
// Dois modos:
// - "pocket" ("Só o que recebo" na tela): só o que já entrou na conta. O 13º conta proporcional aos meses
//   (a lei o paga em dinheiro todo ano, até no primeiro); 1/3 de férias, o mês de descanso pago e o bônus só
//   contam em anos completos; o FGTS só pelos saques-aniversário (mês 12, 24…), se o usuário optou por eles; e,
//   no PJ, o mês de férias sem remuneração só pesa em anos completos.
// - "rights" ("Todos os direitos" na tela): 13º, 1/3, descanso pago, bônus e o mês sem remuneração
//   proporcionais aos meses; o FGTS pelo saldo inteiro, com correção.
// Os dois modos só se separam pelas férias, pelo bônus e pelo FGTS.

export type Mode = "pocket" | "rights";

type InKind = {
  /** VA/VR por mês. */
  mealVoucher: number;
  /** Plano de saúde que o lado oferece, por mês, no valor que ele teria para o usuário. */
  healthPlan: number;
  /** Outros benefícios por mês. */
  other: number;
  /** Bônus anual, já líquido de impostos. */
  annualBonusNet: number;
  /** Reajuste anual, em fração (0,05 = 5%). */
  annualRaise: number;
};

export type CltOffer = InKind & {
  gross: number;
  dependents: number;
  /** Desconto do plano de saúde no holerite, por mês. */
  healthDiscount: number;
};

export type PjBase = InKind & {
  /** Notas extras por ano (um "13º" pago pelo contratante). */
  extraInvoices: number;
  /** Dias de férias que o contratante paga. */
  paidVacationDays: number;
};

export type PjOffer = PjBase & { invoice: number };

export type Assumptions = {
  company: PjCompany;
  /** Dias de férias que o usuário tira por ano. */
  vacationDaysOff: number;
  /** Rendimento anual do FGTS, em fração. */
  fgtsAnnualReturn: number;
  /** Optou pelo saque-aniversário: sem ele, o FGTS só sai na dispensa (fora do escopo) e não entra no "bolso". */
  fgtsBirthday: boolean;
};

export type Breakdown = {
  /** CLT: líquido dos meses trabalhados. PJ: o que sobra das notas dos meses trabalhados depois de impostos e custos. */
  salary: number;
  thirteenth: number;
  /** O mês de descanso pago: na CLT, o salário líquido dos dias de férias; no PJ, só os dias que o contratante paga. */
  vacation: number;
  /** O 1/3 constitucional de férias, só da CLT. */
  vacationThird: number;
  mealVoucher: number;
  healthPlan: number;
  other: number;
  bonus: number;
  fgts: number;
  total: number;
  /** A receita anual do PJ passou do limite do Simples (R$ 4,8 milhões) em algum ano: a conta usa a última faixa e não vale. */
  exceedsSimplesLimit: boolean;
  /** A renda anual passou de R$ 600 mil em algum ano: o imposto mínimo (IRPFM) pode incidir e esta conta não o considera. */
  mayOweMinimumTax: boolean;
};

type Slice = { year: number; months: number; complete: boolean };

function slicesOf(months: number): Slice[] {
  const slices: Slice[] = [];
  let remaining = Math.max(0, Math.round(months));

  for (let year = 0; remaining > 0; year += 1) {
    const length = Math.min(12, remaining);

    slices.push({ year, months: length, complete: length === 12 });
    remaining -= length;
  }

  return slices;
}

/** Parte do ano contada: os meses, no modo "rights"; o ano inteiro só se completo, no "pocket". */
function share(slice: Slice, mode: Mode): number {
  return mode === "rights" ? slice.months / 12 : slice.complete ? 1 : 0;
}

function raised(value: number, raise: number, year: number): number {
  return value * (1 + raise) ** year;
}

function totalOf(
  parts: Omit<Breakdown, "total" | "exceedsSimplesLimit" | "mayOweMinimumTax">,
  flags: { exceedsSimplesLimit?: boolean; mayOweMinimumTax?: boolean } = {},
): Breakdown {
  const total =
    parts.salary +
    parts.thirteenth +
    parts.vacation +
    parts.vacationThird +
    parts.mealVoucher +
    parts.healthPlan +
    parts.other +
    parts.bonus +
    parts.fgts;

  return { ...parts, total, exceedsSimplesLimit: flags.exceedsSimplesLimit ?? false, mayOweMinimumTax: flags.mayOweMinimumTax ?? false };
}

export function cltValue(offer: CltOffer, assumptions: Assumptions, months: number, mode: Mode): Breakdown {
  let mayOweMinimumTax = false;
  const parts = { salary: 0, thirteenth: 0, vacation: 0, vacationThird: 0, mealVoucher: 0, healthPlan: 0, other: 0, bonus: 0, fgts: 0 };

  for (const slice of slicesOf(months)) {
    const gross = raised(offer.gross, offer.annualRaise, slice.year);
    const counted = share(slice, mode);

    const net = netMonthly(gross, offer.dependents, offer.healthDiscount);
    // Os 12 salários do ano incluem o mês de descanso, que a CLT paga: ele sai da linha do salário e
    // aparece nas férias, junto do 1/3. O total não muda; só fica claro o que o PJ não tem.
    const restMonths = (Math.min(30, Math.max(0, assumptions.vacationDaysOff)) / 30) * counted;

    parts.salary += (slice.months - restMonths) * net;
    parts.vacation += restMonths * net;
    // O 13º proporcional é pago em dinheiro todo ano, em novembro e dezembro, mesmo no primeiro: conta igual nos dois modos.
    parts.thirteenth += thirteenthNet((gross * slice.months) / 12, offer.dependents);
    mayOweMinimumTax = mayOweMinimumTax || gross * (12 + 1 + 1 / 3) > IRPFM_ANNUAL_THRESHOLD;
    parts.vacationThird += counted * vacationThirdNet(gross, offer.dependents);
    parts.bonus += counted * offer.annualBonusNet;
    parts.mealVoucher += slice.months * offer.mealVoucher;
    parts.healthPlan += slice.months * offer.healthPlan;
    parts.other += slice.months * offer.other;
  }

  parts.fgts = fgtsValue(offer, assumptions, months, mode);

  return totalOf(parts, { mayOweMinimumTax });
}

/** Saldo inteiro com correção ("rights") ou só os saques-aniversário no mês 12, 24… ("pocket"), se optou por eles. */
function fgtsValue(offer: CltOffer, assumptions: Assumptions, months: number, mode: Mode): number {
  const monthlyReturn = (1 + assumptions.fgtsAnnualReturn) ** (1 / 12) - 1;
  let balance = 0;
  let afterWithdrawals = 0;
  let withdrawn = 0;

  for (let month = 1; month <= Math.round(months); month += 1) {
    const year = Math.floor((month - 1) / 12);
    const deposit = fgtsMonthlyDeposit(raised(offer.gross, offer.annualRaise, year));

    balance = balance * (1 + monthlyReturn) + deposit;
    afterWithdrawals = afterWithdrawals * (1 + monthlyReturn) + deposit;

    if (assumptions.fgtsBirthday && month % 12 === 0) {
      const withdrawal = fgtsWithdrawal(afterWithdrawals);

      withdrawn += withdrawal;
      afterWithdrawals -= withdrawal;
    }
  }

  // Com saque-aniversário, o valor dos direitos é o que sobrou na conta mais o que foi sacado (sem reinvestir os saques).
  if (mode === "rights") {
    return assumptions.fgtsBirthday ? afterWithdrawals + withdrawn : balance;
  }

  return withdrawn;
}

/** Notas por ano num ano estável: 12 menos os dias de férias sem remuneração, mais as notas extras. */
export function steadyInvoices(pj: PjBase, assumptions: Assumptions): number {
  const daysOff = Math.min(30, Math.max(0, assumptions.vacationDaysOff));
  const paidDays = Math.min(daysOff, Math.max(0, pj.paidVacationDays));

  return 12 - (daysOff - paidDays) / 30 + pj.extraInvoices;
}

/** As notas e os meses de um período do PJ: todo o ano estável, ou, no bolso antes de um ano inteiro, só os meses (com a parte proporcional do 13º pago). */
function pjSlice(offer: PjBase, assumptions: Assumptions, slice: Slice, mode: Mode) {
  const steady = steadyInvoices(offer, assumptions);
  const full = mode === "rights" || slice.complete;
  const extraSlice = (offer.extraInvoices * slice.months) / 12;

  return { full, extraSlice, steady, invoices: full ? (steady * slice.months) / 12 : slice.months + extraSlice };
}

export function pjValue(offer: PjOffer, assumptions: Assumptions, months: number, mode: Mode): Breakdown {
  const parts = { salary: 0, thirteenth: 0, vacation: 0, vacationThird: 0, mealVoucher: 0, healthPlan: 0, other: 0, bonus: 0, fgts: 0 };

  const daysOff = Math.min(30, Math.max(0, assumptions.vacationDaysOff));
  const paidDays = Math.min(daysOff, Math.max(0, offer.paidVacationDays));
  const workedMonths = 12 - daysOff / 30;
  const paidVacationMonths = paidDays / 30;
  const divisor = steadyInvoices(offer, assumptions) > 0 ? steadyInvoices(offer, assumptions) : 1;
  let exceedsSimplesLimit = false;
  let mayOweMinimumTax = false;

  for (const slice of slicesOf(months)) {
    const invoice = raised(offer.invoice, offer.annualRaise, slice.year);
    const { full, extraSlice, steady, invoices } = pjSlice(offer, assumptions, slice, mode);
    const result = pjNet({
      invoice,
      invoices,
      months: slice.months,
      steadyInvoicesPerYear: steady,
      company: assumptions.company,
    });

    exceedsSimplesLimit = exceedsSimplesLimit || result.exceedsSimplesLimit;
    // Renda da pessoa (pró-labore e lucros) levada a 12 meses, para comparar com o limite do imposto mínimo.
    mayOweMinimumTax = mayOweMinimumTax || (result.net * 12) / slice.months > IRPFM_ANNUAL_THRESHOLD;

    if (full) {
      parts.salary += (result.net * workedMonths) / divisor;
      parts.vacation += (result.net * paidVacationMonths) / divisor;
      parts.thirteenth += (result.net * offer.extraInvoices) / divisor;
    } else {
      const total = invoices > 0 ? invoices : 1;

      parts.salary += (result.net * slice.months) / total;
      parts.thirteenth += (result.net * extraSlice) / total;
    }

    parts.bonus += share(slice, mode) * offer.annualBonusNet;
    parts.mealVoucher += slice.months * offer.mealVoucher;
    parts.healthPlan += slice.months * offer.healthPlan;
    parts.other += slice.months * offer.other;
  }

  return totalOf(parts, { exceedsSimplesLimit, mayOweMinimumTax });
}

export type Equivalence<T> = ({ ok: true } & T) | Extract<Solution, { ok: false }>;

/** A nota mensal do PJ que iguala o valor da proposta CLT no prazo e no modo. */
export function equivalentPj(
  clt: CltOffer,
  pj: PjBase,
  assumptions: Assumptions,
  months: number,
  mode: Mode,
): Equivalence<{ invoice: number; value: Breakdown }> {
  const target = cltValue(clt, assumptions, months, mode).total;
  // Os saltos da lei (Fator R e retenção de dividendos) caem em notas diferentes em cada ano de contrato,
  // por causa do reajuste: a nota do primeiro ano é a que se procura, e a do ano y é `nota × (1 + r)^y`.
  const jumps = slicesOf(months).flatMap((slice) => {
    const { steady, invoices } = pjSlice(pj, assumptions, slice, mode);

    return pjBreakpoints(assumptions.company, steady, invoices, slice.months).map((point) => point / (1 + pj.annualRaise) ** slice.year);
  });
  const found = smallestAtLeast((invoice) => pjValue({ ...pj, invoice }, assumptions, months, mode).total, target, jumps);

  if (!found.ok) {
    return found;
  }

  return { ok: true, invoice: found.x, value: pjValue({ ...pj, invoice: found.x }, assumptions, months, mode) };
}

/** O bruto mensal da CLT que iguala o valor da proposta PJ no prazo e no modo. */
export function equivalentClt(
  pj: PjOffer,
  clt: Omit<CltOffer, "gross">,
  assumptions: Assumptions,
  months: number,
  mode: Mode,
): Equivalence<{ gross: number; net: number; value: Breakdown }> {
  const target = pjValue(pj, assumptions, months, mode).total;
  const found = smallestAtLeast((gross) => cltValue({ ...clt, gross }, assumptions, months, mode).total, target);

  if (!found.ok) {
    return found;
  }

  return {
    ok: true,
    gross: found.x,
    net: netMonthly(found.x, clt.dependents, clt.healthDiscount),
    value: cltValue({ ...clt, gross: found.x }, assumptions, months, mode),
  };
}

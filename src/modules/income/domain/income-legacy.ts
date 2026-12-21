import type { Cents } from "@/lib/money";
import type { PayslipKind } from "@/modules/income/domain/income";

// Conversão do modelo anterior à spec 107, em que o mês tinha um líquido ("líquido + extras") e um VA/VR
// próprios, para o atual, em que o líquido é de cada holerite e o VA/VR é uma entrada com tipo.
//
// É a MESMA regra da migração `20261105100100_income_net_per_payslip` (em SQL) e serve à restauração dos
// backups das versões 1 a 6. Mude as duas juntas.

/** Nome da entrada criada para o líquido de um mês que não tem holerite. */
export const LEGACY_NET_ENTRY_LABEL = "Líquido do mês (sem holerite)";

export type LegacyPayslip = {
  id: string;
  kind: PayslipKind;
  grossCents: Cents;
  /** Quando foi criado, em milissegundos; desempata os holerites iguais. */
  createdAt: number;
};

export type LegacyMonth = {
  /** O antigo "líquido + extras" do mês; nulo vale zero. */
  netCents: Cents | null;
  /** O antigo VA/VR recebido do mês; nulo ou zero não gera entrada. */
  mealVoucherCents: Cents | null;
  payslips: readonly LegacyPayslip[];
};

export type LegacyEntry = {
  kind: "MEAL_VOUCHER" | "OTHER";
  label: string | null;
  amountCents: Cents;
};

export type ConvertedMonth = {
  /** O líquido de cada holerite do mês, por id. */
  netByPayslip: Map<string, Cents>;
  /** Entradas novas: o líquido de um mês sem holerite e o VA/VR. */
  entries: LegacyEntry[];
  /** O líquido ficou num holerite entre vários: o usuário pode dividi-lo depois. */
  splitAmongPayslips: boolean;
};

/**
 * O holerite que leva o líquido do mês: o de tipo Salário, depois o de maior bruto, depois o mais antigo
 * (e, por fim, o de menor id, para o resultado nunca depender da ordem de entrada).
 */
export function legacyNetCarrier(payslips: readonly LegacyPayslip[]): LegacyPayslip | null {
  const ranked = [...payslips].sort(
    (a, b) =>
      Number(b.kind === "SALARY") - Number(a.kind === "SALARY") ||
      b.grossCents - a.grossCents ||
      a.createdAt - b.createdAt ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return ranked[0] ?? null;
}

export function convertLegacyMonth(month: LegacyMonth): ConvertedMonth {
  const net = month.netCents ?? 0;
  const carrier = legacyNetCarrier(month.payslips);
  const netByPayslip = new Map(month.payslips.map((payslip) => [payslip.id, payslip.id === carrier?.id ? net : 0]));
  const entries: LegacyEntry[] = [];

  if (!carrier && net > 0) {
    entries.push({ kind: "OTHER", label: LEGACY_NET_ENTRY_LABEL, amountCents: net });
  }

  if ((month.mealVoucherCents ?? 0) > 0) {
    entries.push({ kind: "MEAL_VOUCHER", label: null, amountCents: month.mealVoucherCents! });
  }

  return { netByPayslip, entries, splitAmongPayslips: month.payslips.length > 1 && net > 0 };
}

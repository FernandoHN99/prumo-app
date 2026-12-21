import { centsToDecimal, decimalToCents, type Cents } from "@/lib/money";
import { PAYSLIP_KINDS, type PayslipKind } from "@/modules/income/domain/income";
import { convertLegacyMonth, type LegacyPayslip } from "@/modules/income/domain/income-legacy";

// Backups de Recebimentos até a versão 6 (spec 107): o mês trazia `netIncome` (líquido + extras) e
// `mealVoucher`, e o holerite não tinha líquido. Na versão 7 o líquido é de cada holerite
// (`netSalary`) e o VA/VR é uma entrada do tipo MEAL_VOUCHER. A conversão usa a mesma regra da
// migração em SQL (`domain/income-legacy.ts`) e roda antes da conferência estrita das linhas.

export class LegacyBackupConversionError extends Error {}

type Row = Record<string, unknown>;

export type LegacyTables = Record<string, unknown>;

export type UpgradedTables = {
  tables: LegacyTables;
  /** Meses (AAAA-MM) cujo líquido ficou num holerite entre vários: o usuário pode dividi-lo depois. */
  splitMonths: string[];
};

const isRow = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);

/** Centavos de um campo decimal opcional do arquivo; nulo vale zero. Valor inválido recusa o arquivo. */
function legacyCents(row: Row, field: string, table: string, index: number): Cents | null {
  const value = row[field];

  if (value === null || value === undefined) return null;

  try {
    const cents = decimalToCents(String(value));
    if (cents >= 0) return cents;
  } catch {
    // Cai na recusa abaixo.
  }

  throw new LegacyBackupConversionError(`A linha ${index + 1} de ${table} tem ${field} inválido.`);
}

/** Instante do arquivo em milissegundos; inválido vale zero e a conferência estrita recusa a linha depois. */
function instantMs(value: unknown) {
  const ms = Date.parse(String(value));
  return Number.isNaN(ms) ? 0 : ms;
}

const withoutKeys = (row: Row, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

/**
 * Leva as tabelas de um arquivo das versões 1 a 6 ao formato da 7. Linhas que não são objetos passam
 * como estão, para a conferência estrita das linhas recusá-las com a mensagem de sempre.
 */
export function upgradeLegacyIncomeTables(tables: LegacyTables): UpgradedTables {
  // Tabela ausente vale como vazia (as versões antigas não têm todas); presente, tem de ser uma lista, como na
  // conferência da versão atual. Tratar um objeto como lista vazia apagaria dados na restauração.
  const listOf = (key: string): unknown[] => {
    const value = tables[key];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) throw new LegacyBackupConversionError(`A tabela ${key} do backup não é uma lista.`);
    return value;
  };
  const months = listOf("incomeMonths");
  const payslips = listOf("incomePayslips");
  const entries = listOf("incomeEntries");

  const payslipsByMonth = new Map<string, Row[]>();

  for (const payslip of payslips) {
    if (isRow(payslip) && typeof payslip.incomeMonthId === "string") {
      payslipsByMonth.set(payslip.incomeMonthId, [...(payslipsByMonth.get(payslip.incomeMonthId) ?? []), payslip]);
    }
  }

  const netByPayslip = new Map<string, Cents>();
  const createdEntries: Row[] = [];
  const splitMonths: string[] = [];

  months.forEach((month, index) => {
    if (!isRow(month) || typeof month.id !== "string") return;

    const own = payslipsByMonth.get(month.id) ?? [];
    const legacyPayslips: LegacyPayslip[] = own.map((payslip, position) => {
      let grossCents = 0;

      try {
        grossCents = decimalToCents(String(payslip.grossSalary));
      } catch {
        // A conferência estrita recusa o bruto inválido depois.
      }

      return {
        id: typeof payslip.id === "string" ? payslip.id : `#${position}`,
        kind: (PAYSLIP_KINDS as readonly unknown[]).includes(payslip.kind) ? (payslip.kind as PayslipKind) : "OTHER",
        grossCents,
        createdAt: instantMs(payslip.createdAt),
      };
    });

    const converted = convertLegacyMonth({
      netCents: legacyCents(month, "netIncome", "incomeMonths", index),
      mealVoucherCents: legacyCents(month, "mealVoucher", "incomeMonths", index),
      payslips: legacyPayslips,
    });

    for (const [id, cents] of converted.netByPayslip) netByPayslip.set(id, cents);

    converted.entries.forEach((entry, position) => {
      const createdAt = instantMs(month.createdAt);
      createdEntries.push({
        id: crypto.randomUUID(),
        incomeMonthId: month.id,
        kind: entry.kind,
        label: entry.label,
        amount: centsToDecimal(entry.amountCents),
        // O milissegundo a mais guarda a ordem: o líquido do mês antes do VA/VR.
        createdAt: createdAt === 0 ? month.createdAt : new Date(createdAt + position).toISOString(),
        updatedAt: month.updatedAt,
      });
    });

    if (converted.splitAmongPayslips && typeof month.month === "string") splitMonths.push(month.month.slice(0, 7));
  });

  return {
    splitMonths,
    tables: {
      ...tables,
      incomeMonths: months.map((month) => (isRow(month) ? withoutKeys(month, ["netIncome", "mealVoucher"]) : month)),
      incomePayslips: payslips.map((payslip, index) =>
        isRow(payslip) ? { ...payslip, netSalary: centsToDecimal(netByPayslip.get(typeof payslip.id === "string" ? payslip.id : `#${index}`) ?? 0) } : payslip,
      ),
      incomeEntries: [...entries, ...createdEntries],
    },
  };
}

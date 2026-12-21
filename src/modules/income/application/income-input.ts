import { z } from "zod";

import { isCompetence } from "@/lib/competence";
import { MAX_AMOUNT_CENTS, parseAmountInput, parseSignedAmountInput } from "@/lib/money";
import type { IncomeMonthInput } from "@/modules/income/application/income-editing";
import { INCOME_ENTRY_KINDS, isIsoDate, PAYSLIP_KINDS } from "@/modules/income/domain/income";
import { HOUR_KINDS } from "@/modules/income/domain/income-hours";
import { MAX_MONTH_OVERTIME, OVERTIME_PAY_KINDS, parseHoursInput } from "@/modules/income/domain/overtime";
import { MAX_STATEMENT_LINES, PAYSLIP_COLUMNS, type PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Esquemas de entrada do mês de Recebimentos (specs 088, 099, 100, 105 e 107). Ficam fora do arquivo
// `"use server"` (que só exporta funções assíncronas) para a tela, pela Server Action, e o MCP (spec 111)
// validarem exatamente o mesmo formato. Valores chegam como texto e viram centavos exatos.

export const incomeId = z.string().uuid();

/** Líquido do holerite (spec 107): obrigatório; zero vale, negativo não. */
const netAmount = z
  .string()
  .max(24)
  .transform((text, context) => {
    const cents = parseAmountInput(text);

    if (cents === null || cents < 0 || cents > MAX_AMOUNT_CENTS) {
      context.addIssue({ code: "custom", message: "valor" });
      return z.NEVER;
    }

    return cents;
  });

/**
 * Saída do mês (cartão, PIX, VA/VR gasto): pode ser negativa, como o estorno
 * ou o reembolso que chega depois do gasto (spec 099). Vazio é não lançado.
 */
const optionalSpend = z
  .string()
  .max(24)
  .transform((text, context) => {
    if (text.trim() === "") {
      return null;
    }

    const cents = parseSignedAmountInput(text);

    if (cents === null || Math.abs(cents) > MAX_AMOUNT_CENTS) {
      context.addIssue({ code: "custom", message: "valor" });
      return z.NEVER;
    }

    return cents;
  });

const grossAmount = z
  .string()
  .max(24)
  .transform((text, context) => {
    const cents = parseAmountInput(text);

    if (cents === null || cents <= 0 || cents > MAX_AMOUNT_CENTS) {
      context.addIssue({ code: "custom", message: "valor" });
      return z.NEVER;
    }

    return cents;
  });

const isoDate = z.string().refine(isIsoDate);

/** Horas digitadas ("9", "9,5", "9:30") em centésimos; vazio vale zero. */
const paidHours = z
  .string()
  .max(12)
  .transform((text, context) => {
    const hours = parseHoursInput(text);

    if (hours === null) return 0;

    if (Number.isNaN(hours) || hours < 0 || hours > MAX_MONTH_OVERTIME) {
      context.addIssue({ code: "custom", message: "horas" });
      return z.NEVER;
    }

    return hours;
  });

/**
 * As horas extras que o recebimento pagou (spec 105): em que meses de trabalho entram, por adicional, e a
 * transcrição das horas do holerite. Nulo deixa os pagamentos do recebimento como estão.
 */
const overtime = z
  .object({
    allocations: z
      .array(z.object({ workMonth: z.string().refine(isCompetence), lines: z.array(z.object({ kind: z.enum(OVERTIME_PAY_KINDS), hours: paidHours })).max(OVERTIME_PAY_KINDS.length) }))
      .max(36),
    hourRecords: z
      .array(z.object({ kind: z.enum(HOUR_KINDS), hours: z.number().int().min(0).max(74400), amountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS) }))
      .max(HOUR_KINDS.length),
  })
  .nullable();

/** Entrada do mês fora do holerite (specs 100 e 107): valor sempre positivo, nome obrigatório no tipo Outro. */
const entry = z
  .object({
    kind: z.enum(INCOME_ENTRY_KINDS),
    label: z.string().trim().max(60).nullable(),
    amount: grossAmount,
  })
  .refine((value) => value.kind !== "OTHER" || (value.label?.trim() ?? "") !== "", { message: "label" });

const payslip = z.object({
  kind: z.enum(PAYSLIP_KINDS),
  label: z.string().trim().max(60).nullable(),
  employer: z.string().trim().min(1).max(80),
  startsOn: isoDate,
  endsOn: isoDate,
  gross: grossAmount,
  net: netAmount,
  prorated: z.boolean(),
  taxable: z.boolean(),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((text) => text || null);

/** Total impresso do holerite; ausente ou vazio é não informado. */
const optionalTotal = z
  .string()
  .max(24)
  .nullable()
  .optional()
  .transform((text, context) => {
    if (!text?.trim()) return null;
    const cents = parseAmountInput(text);

    if (cents === null || cents < 0 || cents > MAX_AMOUNT_CENTS) {
      context.addIssue({ code: "custom", message: "valor" });
      return z.NEVER;
    }

    return cents;
  });

/** O holerite transcrito (spec 131), o mesmo formato para a tela e o MCP. */
export const statementFields = {
  employer: optionalText(120),
  reference: optionalText(40),
  paymentDate: isoDate.nullable().optional().transform((value) => value ?? null),
  earningsTotal: optionalTotal,
  deductionsTotal: optionalTotal,
  netTotal: optionalTotal,
  sourceName: optionalText(120),
  lines: z
    .array(
      z.object({
        code: optionalText(20),
        description: z.string().trim().min(1).max(120),
        quantity: optionalText(30),
        amount: netAmount,
        column: z.enum(PAYSLIP_COLUMNS),
      }),
    )
    .min(1)
    .max(MAX_STATEMENT_LINES),
};

const statement = z.object(statementFields);

export function toStatement({ earningsTotal, deductionsTotal, netTotal, lines, ...data }: z.infer<typeof statement>): PayslipStatement {
  return {
    ...data,
    earningsCents: earningsTotal,
    deductionsCents: deductionsTotal,
    netCents: netTotal,
    lines: lines.map(({ amount, ...line }) => ({ ...line, amountCents: amount })),
  };
}

/** O conteúdo do mês, sem os PDFs: o que a tela e o MCP (que não mexe em anexos) compartilham. */
export const incomeMonthContentFields = {
  month: z.string().refine(isCompetence),
  cardSpend: optionalSpend,
  pixSpend: optionalSpend,
  mealVoucherSpend: optionalSpend,
  payslips: z.array(payslip).max(12),
  entries: z.array(entry).max(12),
  overtime,
};

type MonthContent = z.infer<z.ZodObject<typeof incomeMonthContentFields>>;

const fields = {
  ...incomeMonthContentFields,
  /** PDFs lidos para ligar ao mês e PDFs do mês para remover (spec 103). */
  documentIds: z.array(incomeId).max(8),
  removeDocumentIds: z.array(incomeId).max(8),
  /** Holerites lidos para guardar linha a linha e os do mês para excluir (spec 131). */
  statements: z.array(statement).max(8).optional(),
  removeStatementIds: z.array(incomeId).max(24).optional(),
};

export const saveIncomeMonthSchema = z.union([z.object({ ...fields, id: incomeId }), z.object({ ...fields, requestId: incomeId })]);
export const deleteIncomeMonthSchema = z.object({ id: incomeId });

/** O que a gravação do mês recebe, a partir do conteúdo validado (centavos exatos, rótulos limpos). */
export function toIncomeMonthInput(
  data: Omit<MonthContent, "overtime"> & { overtime?: MonthContent["overtime"]; documentIds?: string[]; removeDocumentIds?: string[]; statements?: z.infer<typeof statement>[]; removeStatementIds?: string[] },
): IncomeMonthInput {
  return {
    month: data.month,
    values: {
      cardSpendCents: data.cardSpend,
      pixSpendCents: data.pixSpend,
      mealVoucherSpendCents: data.mealVoucherSpend,
    },
    payslips: data.payslips.map(({ gross, net, label, ...rest }) => ({ ...rest, label: label || null, grossCents: gross, netCents: net })),
    entries: data.entries.map(({ amount, label, ...rest }) => ({ ...rest, label: label || null, amountCents: amount })),
    documentIds: data.documentIds,
    removeDocumentIds: data.removeDocumentIds,
    statements: data.statements?.map(toStatement),
    removeStatementIds: data.removeStatementIds,
    ...(data.overtime ? { overtime: data.overtime } : {}),
  };
}

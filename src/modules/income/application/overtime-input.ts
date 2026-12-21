import { z } from "zod";

import { isCompetence } from "@/lib/competence";
import { isIsoDate } from "@/modules/income/domain/income";
import { DAY_TYPES, MAX_MONTH_OVERTIME, MAX_PERCENT, OVERTIME_PAY_KINDS, parseHoursInput } from "@/modules/income/domain/overtime";

// Esquemas de entrada das Horas extras (spec 098). Ficam fora do arquivo `"use server"` para a tela, pelas
// Server Actions, e o MCP (spec 111) validarem exatamente o mesmo formato. Horas chegam como texto ("9",
// "9,5", "9:30") e viram centésimos.

export const overtimeId = z.string().uuid();

function hoursField({ required = false, max = MAX_MONTH_OVERTIME } = {}) {
  return z
    .string()
    .max(12)
    .transform((text, context) => {
      const hours = parseHoursInput(text);

      if (hours === null) {
        if (!required) return 0;
        context.addIssue({ code: "custom", message: "horas" });
        return z.NEVER;
      }

      if (Number.isNaN(hours) || hours < 0 || hours > max) {
        context.addIssue({ code: "custom", message: "horas" });
        return z.NEVER;
      }

      return hours;
    });
}

/** Limite diário opcional: vazio é "desconhecido". */
const optionalLimit = z
  .string()
  .max(12)
  .transform((text, context) => {
    const hours = parseHoursInput(text);
    if (hours === null) return null;
    if (Number.isNaN(hours) || hours < 0 || hours > 1600) {
      context.addIssue({ code: "custom", message: "limite" });
      return z.NEVER;
    }
    return hours;
  });

const isoDate = z.string().refine(isIsoDate);
const note = z.string().max(500).nullable();

const payment = z.object({
  id: overtimeId.optional(),
  paymentMonth: z.string().refine(isCompetence),
  lines: z.array(z.object({ kind: z.enum(OVERTIME_PAY_KINDS), hours: hoursField() })).max(OVERTIME_PAY_KINDS.length),
  note,
});

export const saveOvertimeEntrySchema = z.object({
  id: overtimeId.optional(),
  requestId: overtimeId,
  attached: z.boolean(),
  month: z.string().refine(isCompetence),
  startsOn: isoDate,
  endsOn: isoDate,
  weekday: hoursField(),
  weekdayBeyond: hoursField(),
  saturday: hoursField(),
  sunday: hoursField(),
  holiday: hoursField(),
  compensated: hoursField(),
  note,
  dayTypes: z.array(z.object({ dayId: overtimeId, dayType: z.enum(DAY_TYPES) })).max(62),
  // Desde a spec 105 o pagamento é do recebimento: a declaração das horas não o envia nem o toca.
  payments: z.array(payment).max(12).optional(),
});

export const deleteOvertimeMonthSchema = z.object({ id: overtimeId });

const percent = z.number().int().min(0).max(MAX_PERCENT);

const rule = z.object({
  effectiveFrom: z.string().refine(isCompetence),
  dailyHours: hoursField({ required: true, max: 1200 }),
  weekdayPercent: percent,
  weekdayBeyondPercent: percent,
  saturdayPercent: percent,
  sundayPercent: percent,
  holidayPercent: percent,
  usualDailyLimit: optionalLimit,
  exceptionalDailyLimit: optionalLimit,
  netShortfall: z.boolean(),
  note: z.string().max(300).nullable(),
});

export const saveOvertimeRulesSchema = z.object({ rules: z.array(rule).max(24) });

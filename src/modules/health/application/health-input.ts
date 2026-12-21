import { z } from "zod";

import { isCompetence } from "@/lib/competence";
import {
  cleanMedicationName,
  DOSE_UNITS,
  isValidDose,
  MAX_NAME_LENGTH,
  MAX_REASON_LENGTH,
  parseDoseInput,
} from "@/modules/health/domain/dose";
import { parseTakenAt } from "@/modules/health/domain/time";

// Esquemas de entrada das operações de Saúde (spec 120). Ficam fora do arquivo `"use server"` (que só
// exporta funções assíncronas) para a tela, pelas Server Actions, e o MCP validarem exatamente o mesmo
// formato. A dose chega como texto ou número e sai em milésimos exatos; a data e a hora, como instante.

// Em minúsculas, como o Postgres devolve: um UUID em maiúsculas (o `uuidgen` do Mac) repetido tem de ser reconhecido.
export const healthId = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());

const name = z
  .string()
  .max(200)
  .transform((text, context) => {
    const clean = cleanMedicationName(text);

    if (clean.length < 1 || clean.length > MAX_NAME_LENGTH) {
      context.addIssue({ code: "custom", message: "nome" });
      return z.NEVER;
    }

    return clean;
  });

/** A dose em milésimos: "0,25", "0.25" ou o número 0.25. */
const dose = z.union([z.string().max(24), z.number()]).transform((value, context) => {
  const milli = parseDoseInput(String(value));

  if (!isValidDose(milli)) {
    context.addIssue({ code: "custom", message: "dose" });
    return z.NEVER;
  }

  return milli;
});

const unit = z.enum(DOSE_UNITS);

/** A data e a hora da dose: hora de São Paulo ("2026-11-24T08:40") ou instante com fuso. */
const takenAt = z
  .string()
  .max(40)
  .transform((text, context) => {
    const date = parseTakenAt(text);

    if (!date) {
      context.addIssue({ code: "custom", message: "data" });
      return z.NEVER;
    }

    return date;
  });

/** O motivo é opcional: vazio vira nulo, e passar de 280 caracteres é recusado. */
const reason = z
  .string()
  .transform((text) => text.trim())
  .refine((text) => text.length <= MAX_REASON_LENGTH, { message: "motivo" })
  .transform((text) => (text === "" ? null : text))
  .nullish()
  .transform((value) => value ?? null);

export const createMedicationSchema = z.object({ name, defaultDose: dose, unit });
export const updateMedicationSchema = z.object({ id: healthId, name, defaultDose: dose, unit });
export const archiveMedicationSchema = z.object({ id: healthId, archived: z.boolean() });
export const deleteMedicationSchema = z.object({ id: healthId });

/** Uma dose a registrar. `id` é o UUID do pedido: repetir o envio não duplica. Sem `amount`, vale a dose padrão. */
export const newDoseSchema = z.object({
  id: healthId,
  medicationId: healthId,
  amount: dose.optional(),
  takenAt,
  reason,
});

export const MAX_DOSES_PER_BATCH = 200;

export const registerDosesSchema = z.object({
  doses: z
    .array(newDoseSchema)
    .min(1)
    .max(MAX_DOSES_PER_BATCH)
    .refine((doses) => new Set(doses.map((entry) => entry.id)).size === doses.length, { message: "ids repetidos" }),
});

export const updateDoseSchema = z.object({ id: healthId, amount: dose, takenAt, reason });
export const deleteDosesSchema = z.object({ ids: z.array(healthId).min(1).max(500) });

/** O período do filtro: meses "AAAA-MM", sem repetir, no máximo 120. */
export const competencesSchema = z
  .array(z.string().refine(isCompetence))
  .min(1)
  .max(120)
  .transform((months) => [...new Set(months)].sort());

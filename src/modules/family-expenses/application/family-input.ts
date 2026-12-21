import { z } from "zod";

import { isCompetence } from "@/lib/competence";
import { MAX_AMOUNT_CENTS, parseAmountInput } from "@/lib/money";
import { MAX_SERIES_COUNT } from "@/modules/family-expenses/domain/series";

// Esquemas de entrada das operações de Gastos familiares (specs 082 e 083). Ficam fora do arquivo
// `"use server"` (que só exporta funções assíncronas) para a tela, pelas Server Actions, e o MCP
// (spec 111) validarem exatamente o mesmo formato. Valores chegam como texto e viram centavos exatos.

export const familyId = z.string().uuid();
const competence = z.string().refine(isCompetence);
const name = z.string().trim().min(1).max(60);
const amount = z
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
const contact = z.union([z.object({ contactId: familyId }), z.object({ newContactName: name })]);
const fields = {
  competence,
  description: z.string().trim().min(1).max(120),
  contact,
  direction: z.enum(["RECEIVABLE", "PAYABLE"]),
  amount,
};
const status = z.enum(["PENDING", "SETTLED"]);
const repeat = z.object({ kind: z.enum(["INSTALLMENTS", "MONTHLY"]), count: z.number().int().min(2).max(MAX_SERIES_COUNT) });

export const createEntrySchema = z.object({ ...fields, status, repeat: repeat.nullable(), requestId: familyId });
export const updateEntrySchema = z.object({ id: familyId, ...fields, status });
export const updateSeriesSchema = z.object({
  seriesId: familyId,
  ...fields,
  kind: repeat.shape.kind,
  count: z.number().int().min(1).max(MAX_SERIES_COUNT),
});
export const entryIdsSchema = z.array(familyId).min(1).max(1_000);
export const deleteEntriesSchema = z.union([z.object({ ids: entryIdsSchema }), z.object({ seriesId: familyId })]);
export const settleEntriesSchema = z.object({ ids: entryIdsSchema });
export const reopenEntrySchema = z.object({ id: familyId });
export const createContactSchema = z.object({ name });
export const renameContactSchema = z.object({ id: familyId, name });
export const deleteContactSchema = z.object({ id: familyId });

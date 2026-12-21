import { competenceDate } from "@/lib/competence";
import { assertUnderDailyLimit, dailyLimit, recordExtraction } from "@/modules/documents/application/extraction-log";
import { getDocumentExtractor } from "@/modules/documents/application/extractor-provider";
import { ExtractionError, type DocumentExtractor, type ExtractionErrorCode } from "@/modules/documents/domain/extractor";
import { remainingIdentifiers } from "@/modules/documents/domain/redaction";
import { readPdfText } from "@/modules/documents/infrastructure/pdf-text";
import { getIncomeContext } from "@/modules/income/application/income-db";
import type { StoredDocument } from "@/modules/income/application/income-documents";
import {
  buildPayslipPreview,
  PAYSLIP_INSTRUCTIONS,
  payslipExtractionSchema,
  payslipJsonSchema,
  redactPayslipText,
  type PayslipPreview,
} from "@/modules/income/domain/payslip-document";

// Leitura do holerite em PDF (spec 101): PDF → texto → sem dados pessoais → IA →
// JSON → conferência. Nada é gravado nos recebimentos aqui: o resultado é uma
// prévia que o usuário revisa no formulário do mês e confirma ao salvar. A
// gravação do que foi lido segue o caminho de sempre (`saveIncomeMonthAction`).

export const PAYSLIP_KIND = "PAYSLIP";

/** O que a rota devolve ao navegador. */
export type PayslipReadResponse =
  | ({ state: "read" } & PayslipRead)
  | { state: "failed"; code: ExtractionErrorCode | "INVALID_REQUEST"; message: string };

export type PayslipRead = {
  preview: PayslipPreview;
  /** O mês da competência lida, se já está lançado (o formulário abre nele). */
  month: { id: string } | null;
  /** Empresas já usadas, para reconhecer o nome do PDF. */
  employers: string[];
  provider: string;
  model: string;
  /** O PDF guardado no armazenamento privado (spec 103), posto pela rota; nulo se não há onde guardar. */
  document?: StoredDocument | null;
};

/** Lê um PDF de holerite. O extrator só é trocado pelos testes. */
export async function readPayslipPdf(bytes: Uint8Array, deps: { extractor?: DocumentExtractor; now?: Date } = {}): Promise<PayslipRead> {
  const { prisma } = await getIncomeContext();
  const extractor = deps.extractor ?? getDocumentExtractor();

  const { text } = await readPdfText(bytes);
  const redacted = redactPayslipText(text);

  // Falha fechada: se ainda sobra um identificador, nada sai do app.
  if (remainingIdentifiers(redacted).length > 0) {
    throw new ExtractionError("UNSAFE_TEXT", "O PDF tem dados pessoais que não consegui remover com segurança, então não o enviei à IA.");
  }

  await assertUnderDailyLimit(prisma, dailyLimit(), deps.now);

  const startedAt = Date.now();
  const base = { kind: PAYSLIP_KIND, provider: extractor.provider, model: extractor.model, inputChars: redacted.length };
  let preview: PayslipPreview;

  try {
    const response = await extractor.extract({ instructions: PAYSLIP_INSTRUCTIONS, text: redacted, schema: payslipJsonSchema });
    base.model = response.model;
    const parsed = payslipExtractionSchema.safeParse(response.data);

    if (!parsed.success) {
      throw new ExtractionError("BAD_RESPONSE", "A resposta da IA não seguiu o formato esperado. Tente de novo.");
    }

    preview = buildPayslipPreview(parsed.data, redacted);
  } catch (error) {
    const code = error instanceof ExtractionError ? error.code : "PROVIDER_ERROR";
    await recordExtraction(prisma, { ...base, durationMs: Date.now() - startedAt, errorCode: code });
    throw error instanceof ExtractionError ? error : new ExtractionError("PROVIDER_ERROR", "Não consegui ler o holerite.");
  }

  await recordExtraction(prisma, { ...base, durationMs: Date.now() - startedAt, warnings: preview.warnings.length });

  const month = preview.competence
    ? await prisma.incomeMonth.findFirst({ where: { month: competenceDate(preview.competence) }, select: { id: true } })
    : null;
  const employers = await prisma.incomePayslip.findMany({
    distinct: ["employer"],
    orderBy: [{ employer: "asc" }],
    select: { employer: true },
  });

  return {
    preview,
    month: month ? { id: month.id } : null,
    employers: employers.map((row) => row.employer),
    provider: extractor.provider,
    model: extractor.model,
  };
}

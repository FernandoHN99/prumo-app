import { rejectForeignRequest } from "@/lib/same-origin-request";
import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { storePayslipPdf } from "@/modules/income/application/income-documents";
import { readPayslipPdf, type PayslipReadResponse } from "@/modules/income/application/payslip-import";
import { ExtractionError, type ExtractionErrorCode } from "@/modules/documents/domain/extractor";
import { MAX_PDF_BYTES } from "@/modules/documents/infrastructure/pdf-text";

export const dynamic = "force-dynamic";
// A chamada à IA tem até 25 s e uma nova tentativa.
export const maxDuration = 60;

/** O PDF vai em base64 dentro de um JSON, para a rota exigir a mesma origem das demais. */
const MAX_BASE64_CHARS = Math.ceil((MAX_PDF_BYTES * 4) / 3) + 16;

const STATUS: Record<ExtractionErrorCode | "INVALID_REQUEST", number> = {
  INVALID_REQUEST: 400,
  UNREADABLE_DOCUMENT: 422,
  UNSAFE_TEXT: 422,
  BAD_RESPONSE: 502,
  PROVIDER_ERROR: 502,
  TIMEOUT: 504,
  RATE_LIMITED: 429,
  LIMIT_REACHED: 429,
  NOT_CONFIGURED: 503,
};

// Leitura do holerite em PDF (spec 101): só quem tem Recebimentos chega aqui, e
// nada é gravado. Devolve a prévia para o formulário do mês.
export async function POST(request: Request) {
  const rejection = rejectForeignRequest(request) ?? (await rejectWithoutModule("INCOME"));

  if (rejection) {
    return rejection;
  }

  let data: unknown;
  let name: unknown;

  try {
    ({ data, name } = (await request.json()) as { data?: unknown; name?: unknown });
  } catch {
    return fail("INVALID_REQUEST", "O pedido não é um JSON válido.");
  }

  if (typeof data !== "string" || data.length === 0 || data.length > MAX_BASE64_CHARS) {
    return fail("INVALID_REQUEST", "Envie um PDF de até 2 MB.");
  }

  try {
    const bytes = new Uint8Array(Buffer.from(data, "base64"));
    const read = await readPayslipPdf(bytes);

    // O PDF lido é guardado no armazenamento privado e ligado ao mês quando o usuário salva (spec 103).
    // Se não há onde guardar, ou o armazenamento falha, a leitura continua valendo sem o anexo.
    const document = await storePayslipPdf(bytes, name).catch((error) => {
      console.error("Falha ao guardar o PDF do holerite:", error instanceof Error ? error.name : "erro desconhecido");
      return null;
    });

    return Response.json({ state: "read", ...read, document } satisfies PayslipReadResponse);
  } catch (error) {
    if (error instanceof ExtractionError) {
      return fail(error.code, error.message);
    }

    // Sem o conteúdo do documento no registro: só o tipo do erro.
    console.error("Falha ao ler o holerite:", error instanceof Error ? error.name : "erro desconhecido");
    return fail("PROVIDER_ERROR", "Não consegui ler o holerite.");
  }
}

function fail(code: ExtractionErrorCode | "INVALID_REQUEST", message: string) {
  return Response.json({ state: "failed", code, message } satisfies PayslipReadResponse, { status: STATUS[code] });
}

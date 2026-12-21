import { rejectForeignRequest } from "@/lib/same-origin-request";
import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { storePayslipPdf, type StoredDocument } from "@/modules/income/application/income-documents";

export const dynamic = "force-dynamic";

/** O limite do PDF de um holerite anexado. */
export const MAX_PAYSLIP_PDF_BYTES = 2 * 1024 * 1024;

/** O PDF vai em base64 dentro de um JSON, para a rota exigir a mesma origem das demais. */
const MAX_BASE64_CHARS = Math.ceil((MAX_PAYSLIP_PDF_BYTES * 4) / 3) + 16;

/** O que a rota devolve ao navegador. */
export type PayslipAttachResponse = { state: "stored"; document: StoredDocument | null } | { state: "failed"; message: string };

// Anexo do PDF de um holerite (spec 103; a leitura por IA saiu na spec 143): só quem tem Recebimentos chega aqui. O
// arquivo é guardado no armazenamento privado e ligado ao mês quando o usuário salva. Nada é lido nem enviado a terceiros.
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
    return fail("O pedido não é um JSON válido.", 400);
  }

  if (typeof data !== "string" || data.length === 0 || data.length > MAX_BASE64_CHARS) {
    return fail("Envie um PDF de até 2 MB.", 400);
  }

  const bytes = new Uint8Array(Buffer.from(data, "base64"));

  if (bytes.length === 0 || bytes.length > MAX_PAYSLIP_PDF_BYTES || Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") {
    return fail("O arquivo precisa ser um PDF de até 2 MB.", 422);
  }

  try {
    // Sem armazenamento configurado o documento volta nulo, e o formulário avisa.
    const document = await storePayslipPdf(bytes, name);
    return Response.json({ state: "stored", document } satisfies PayslipAttachResponse);
  } catch (error) {
    console.error("Falha ao guardar o PDF do holerite:", error instanceof Error ? `${error.name}: ${error.message}` : "erro desconhecido");
    return fail("Não consegui guardar o PDF.", 500);
  }
}

function fail(message: string, status: number) {
  return Response.json({ state: "failed", message } satisfies PayslipAttachResponse, { status });
}

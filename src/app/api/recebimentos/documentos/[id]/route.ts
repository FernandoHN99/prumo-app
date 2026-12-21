import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { readDocumentFile } from "@/modules/income/application/income-documents";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// O PDF anexado a um mês de Recebimentos (spec 103). O arquivo está no
// armazenamento privado: esta rota confere a sessão e a concessão, o escopo do
// cliente confere o dono, e o app repassa os bytes. O navegador nunca recebe um
// endereço do armazenamento.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejection = await rejectWithoutModule("INCOME");

  if (rejection) {
    return rejection;
  }

  // Link de outro site não abre o arquivo.
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const { id } = await params;
  const file = UUID.test(id) ? await readDocumentFile(id).catch(() => null) : null;

  if (!file) {
    return Response.json({ message: "Documento não encontrado." }, { status: 404 });
  }

  return new Response(file.bytes as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}

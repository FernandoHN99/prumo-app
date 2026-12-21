import { readPhotoFile } from "@/modules/diet/application/diet-editing";
import { fileResponse, rejectDownload, UUID } from "@/modules/diet/application/diet-routes";

export const dynamic = "force-dynamic";

// Uma foto de evolução (spec 137): a rota confere a sessão e a concessão, o escopo do cliente confere o dono, e o
// app repassa os bytes. O navegador nunca recebe um endereço do armazenamento.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejection = await rejectDownload(request);

  if (rejection) {
    return rejection;
  }

  const { id } = await params;
  const file = UUID.test(id) ? await readPhotoFile(id).catch(() => null) : null;
  return file ? fileResponse(file) : Response.json({ message: "Foto não encontrada." }, { status: 404 });
}

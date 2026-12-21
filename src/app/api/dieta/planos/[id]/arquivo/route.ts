import { revalidatePath } from "next/cache";
import { z } from "zod";

import { attachPlanFile, readPlanFile } from "@/modules/diet/application/diet-editing";
import { base64File, decodeBase64, errorResponse, fileResponse, rejectDownload, rejectUpload, UUID } from "@/modules/diet/application/diet-routes";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ name: z.string().max(300), data: base64File });

// O PDF original de uma dieta (spec 137): GET lê, POST guarda ou troca.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejection = await rejectDownload(request);

  if (rejection) {
    return rejection;
  }

  const { id } = await params;
  const file = UUID.test(id) ? await readPlanFile(id).catch(() => null) : null;
  return file ? fileResponse(file) : Response.json({ message: "Arquivo não encontrado." }, { status: 404 });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejection = await rejectUpload(request);

  if (rejection) {
    return rejection;
  }

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));

  if (!UUID.test(id) || !parsed.success) {
    return Response.json({ ok: false, message: "Envie o PDF da dieta, de até 10 MB." }, { status: 400 });
  }

  try {
    await attachPlanFile(id.toLowerCase(), decodeBase64(parsed.data.data), parsed.data.name);
    revalidatePath("/dieta", "layout");
    return Response.json({ ok: true, message: "PDF guardado." });
  } catch (error) {
    return errorResponse(error);
  }
}

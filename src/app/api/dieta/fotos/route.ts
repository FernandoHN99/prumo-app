import { revalidatePath } from "next/cache";
import { z } from "zod";

import { savePhoto } from "@/modules/diet/application/diet-editing";
import { photoFieldsSchema } from "@/modules/diet/application/diet-input";
import { base64File, decodeBase64, errorResponse, rejectUpload } from "@/modules/diet/application/diet-routes";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ photo: photoFieldsSchema, data: base64File });

// Envio de uma foto de evolução (spec 137): JSON com os dados da foto e o arquivo em base64. O tipo é conferido
// pelos bytes no servidor; repetir o envio com o mesmo id troca a foto.
export async function POST(request: Request) {
  const rejection = await rejectUpload(request);

  if (rejection) {
    return rejection;
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return Response.json({ ok: false, message: "Revise a data e a pose da foto." }, { status: 400 });
  }

  try {
    const { id, created } = await savePhoto(parsed.data.photo, decodeBase64(parsed.data.data));
    revalidatePath("/dieta", "layout");
    return Response.json({ ok: true, id, message: created ? "Foto enviada." : "Foto trocada." });
  } catch (error) {
    return errorResponse(error);
  }
}

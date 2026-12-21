"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { setAreaEnabled } from "@/modules/access/application/area-settings";
import { AREA_TOGGLES, isAreaModule } from "@/modules/access/domain/area-toggles";
import { requireSessionUser } from "@/modules/auth/session";

// Liga e desliga as áreas do aplicativo (spec 121). A sessão decide de quem é a escolha; o servidor continua
// conferindo a concessão em cada página, ação e rota.

export type AreaActionResult = { ok: true; message: string } | { ok: false; message: string };

const schema = z.object({ module: z.string().refine(isAreaModule), enabled: z.boolean() });

export async function setAreaEnabledAction(input: unknown): Promise<AreaActionResult> {
  // Sem sessão, leva à entrada (spec 050), fora do try para não virar erro.
  await requireSessionUser();
  const parsed = schema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Área não encontrada." };
  }

  const area = parsed.data.module as Parameters<typeof setAreaEnabled>[0];
  const label = AREA_TOGGLES.find((toggle) => toggle.module === area)?.label ?? "Área";

  try {
    await setAreaEnabled(area, parsed.data.enabled);
    // O menu de todas as telas muda com a escolha.
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: parsed.data.enabled ? `${label} ligado.` : `${label} desligado. Os dados continuam guardados.`,
    };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: "Não foi possível salvar a escolha. Tente de novo." };
  }
}

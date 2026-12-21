import { z } from "zod";

import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { rejectForeignRequest } from "@/lib/same-origin-request";
import { DietEditError, type DietFile } from "@/modules/diet/application/diet-editing";

// Partes comuns das rotas de arquivo da Dieta (spec 137): o envio chega como JSON com o arquivo em base64 (força o
// pré-voo em outra origem, como as rotas de Renda), e a leitura repassa os bytes do armazenamento privado.

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Base64 de até ~15 MB de arquivo. */
export const base64File = z.string().min(4).max(21_000_000);

export function decodeBase64(data: string): Uint8Array {
  return new Uint8Array(Buffer.from(data, "base64"));
}

export async function rejectUpload(request: Request): Promise<Response | null> {
  return rejectForeignRequest(request) ?? (await rejectWithoutModule("DIET"));
}

export async function rejectDownload(request: Request): Promise<Response | null> {
  const rejection = await rejectWithoutModule("DIET");

  if (rejection) {
    return rejection;
  }

  // Link de outro site não abre o arquivo.
  return request.headers.get("sec-fetch-site") === "cross-site" ? Response.json({ message: "Origem não permitida." }, { status: 403 }) : null;
}

export function fileResponse(file: DietFile) {
  return new Response(file.bytes as BodyInit, {
    headers: {
      "content-type": file.contentType,
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}

export function errorResponse(error: unknown) {
  if (error instanceof DietEditError) {
    return Response.json({ ok: false, message: error.message }, { status: 400 });
  }

  // O log leva só o tipo do erro: nada de dado de saúde.
  console.error("dieta: falha na rota de arquivo", error instanceof Error ? error.name : typeof error);
  return Response.json({ ok: false, message: "Não foi possível concluir a operação." }, { status: 500 });
}

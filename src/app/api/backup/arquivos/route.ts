import { rejectForeignRequest } from "@/lib/same-origin-request";
import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { backupFilesRequest, FILE_AREA_MODULES, missingBackupFiles, storeBackupFile } from "@/modules/backup/application/backup-files";
import { DietEditError } from "@/modules/diet/application/diet-db";
import { IncomeEditError } from "@/modules/income/application/income-db";

export const dynamic = "force-dynamic";

// Fotos e PDFs na importação do backup (spec 138): `check` diz quais faltam na conta; `store` guarda um. Só da própria
// interface, só com a área ligada, e o log não leva nomes nem conteúdo.
export async function POST(request: Request) {
  const foreign = rejectForeignRequest(request);

  if (foreign) {
    return foreign;
  }

  const parsed = backupFilesRequest.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return Response.json({ message: "Pedido inválido." }, { status: 400 });
  }

  const rejection = await rejectWithoutModule(FILE_AREA_MODULES[parsed.data.area]);

  if (rejection) {
    return rejection;
  }

  try {
    if (parsed.data.mode === "check") {
      return Response.json({ missing: await missingBackupFiles(parsed.data.area, parsed.data.files) });
    }

    await storeBackupFile(parsed.data.area, parsed.data.kind, parsed.data.id, new Uint8Array(Buffer.from(parsed.data.data, "base64")));
    return Response.json({ stored: true });
  } catch (error) {
    if (error instanceof DietEditError || error instanceof IncomeEditError) {
      return Response.json({ message: error.message }, { status: 400 });
    }

    console.error("backup: falha nos arquivos", error instanceof Error ? error.name : "erro");
    return Response.json({ message: "Não foi possível guardar as fotos e os PDFs." }, { status: 500 });
  }
}

import "./support/env";

import { getPrismaClient } from "../src/lib/prisma";
import { scopedPrisma } from "../src/lib/scoped-prisma";
import { readUserAccess } from "../src/modules/access/application/module-access";
import { isDateOnly } from "../src/modules/diet/domain/dates";
import { makeSyncTraining } from "../src/modules/training/composition/training";
import { GarminTrainingSource } from "../src/modules/training/infrastructure/garmin/garmin-training-source";
import { McpStdioClient } from "../src/modules/training/infrastructure/garmin/mcp-stdio-client";

// Sincronização de Treinos com a Garmin (spec 144): lê o MCP `garmin` desta máquina e grava na conta de
// GARMIN_SYNC_USER_EMAIL, que precisa da área Treinos ligada. Sem IA no meio; rodar de novo não duplica.
//
//   pnpm garmin:sync                      os últimos 14 dias (na primeira vez, tudo)
//   pnpm garmin:sync --desde 2026-01-01   relê desde a data
//   ENV_FILE=.env pnpm garmin:sync        na produção
//
// O agendamento diário é o `pnpm garmin:schedule`.

function fromArgument() {
  const index = process.argv.indexOf("--desde");
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || !isDateOnly(value)) throw new Error("Use --desde AAAA-MM-DD.");
  return value;
}

async function main() {
  const from = fromArgument();
  const email = process.env.GARMIN_SYNC_USER_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error("Defina GARMIN_SYNC_USER_EMAIL (o e-mail da conta que recebe os treinos).");

  const prisma = getPrismaClient();
  if (!prisma) throw new Error("Defina DATABASE_URL.");

  const user = await prisma.user.findFirst({ where: { email }, select: { id: true } });
  if (!user) throw new Error("A conta de GARMIN_SYNC_USER_EMAIL não existe neste banco.");
  if (!(await readUserAccess(prisma, user.id)).modules.includes("TRAINING")) {
    throw new Error("Ligue a área Treinos na Configuração dessa conta antes de sincronizar.");
  }

  const [command, ...args] = (process.env.GARMIN_MCP_COMMAND?.trim() || "uvx garmin-personal-mcp@0.5.0").split(/\s+/);
  const garmin = await McpStdioClient.start(command, args);

  try {
    const result = await makeSyncTraining({ prisma: scopedPrisma(prisma, user.id), source: new GarminTrainingSource(garmin) }).execute({ from });
    // Só contagens no log: nada de calorias, frequência nem nomes de treino.
    console.log(`${new Date().toISOString()} Garmin ${result.from} a ${result.to}: ${result.days} dias, ${result.activities} treinos, ${result.removed} removidos.`);
  } finally {
    garmin.close();
  }
}

main()
  .catch((error: unknown) => {
    // Erro do banco pode trazer os valores gravados: dele, só o tipo.
    const message = error instanceof Error ? (error.name.startsWith("Prisma") ? error.name : error.message) : "erro desconhecido";
    console.error(`${new Date().toISOString()} Falha na sincronização: ${message}`);
    process.exitCode = 1;
  })
  .finally(() => getPrismaClient()?.$disconnect());

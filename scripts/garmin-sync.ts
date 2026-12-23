import "./support/env";

import { getPrismaClient } from "../src/lib/prisma";
import { scopedPrisma } from "../src/lib/scoped-prisma";
import { readUserAccess } from "../src/modules/access/application/module-access";
import { isDateOnly } from "../src/modules/diet/domain/dates";
import { makeSyncTraining } from "../src/modules/training/composition/training";
import { makeSyncRecovery } from "../src/modules/recovery/composition/recovery";
import { GarminRecoverySource } from "../src/modules/recovery/infrastructure/garmin/garmin-recovery-source";
import { GarminTrainingSource } from "../src/modules/training/infrastructure/garmin/garmin-training-source";
import { patientCaller } from "../src/modules/training/infrastructure/garmin/patient-caller";
import { McpStdioClient } from "../src/modules/training/infrastructure/garmin/mcp-stdio-client";

// Sincronização de Treinos (spec 144) e de Recuperação (spec 147) com a Garmin: lê o MCP `garmin` desta máquina e grava
// na conta de GARMIN_SYNC_USER_EMAIL, só nas áreas que ela tem ligadas. Sem IA no meio; rodar de novo não duplica.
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
  const { modules } = await readUserAccess(prisma, user.id);
  if (!modules.includes("TRAINING") && !modules.includes("RECOVERY")) {
    throw new Error("Ligue a área Treinos ou Recuperação na Configuração dessa conta antes de sincronizar.");
  }

  const [command, ...args] = (process.env.GARMIN_MCP_COMMAND?.trim() || "uvx garmin-personal-mcp@0.5.0").split(/\s+/);
  const garmin = await McpStdioClient.start(command, args);

  const source = patientCaller(garmin);
  const scoped = scopedPrisma(prisma, user.id);

  try {
    // Só contagens no log: nada de calorias, frequência, sono nem nomes de treino.
    if (modules.includes("TRAINING")) {
      await report("Treinos", async () => {
        const result = await makeSyncTraining({ prisma: scoped, source: new GarminTrainingSource(source) }).execute({ from });
        return `${result.from} a ${result.to}: ${result.days} dias, ${result.activities} treinos, ${result.removed} removidos`;
      });
    }

    if (modules.includes("RECOVERY")) {
      await report("Recuperação", async () => {
        const result = await makeSyncRecovery({ prisma: scoped, source: new GarminRecoverySource(source) }).execute({ from });
        return `${result.from} a ${result.to}: ${result.days} dias`;
      });
    }
  } finally {
    garmin.close();
  }
}

/** Uma linha de log por área; a falha de uma não impede a outra. */
async function report(area: string, sync: () => Promise<string>) {
  try {
    console.log(`${new Date().toISOString()} ${area}, ${await sync()}.`);
  } catch (error) {
    fail(`na sincronização de ${area}`, error);
  }
}

function fail(where: string, error: unknown) {
  // Erro do banco ou de formato pode trazer os valores lidos: deles, só o tipo.
  const message = error instanceof Error ? (/^(Prisma|Zod|\$Zod)/.test(error.name) ? error.name : error.message) : "erro desconhecido";
  console.error(`${new Date().toISOString()} Falha ${where}: ${message}`);
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => fail("na sincronização", error))
  .finally(() => getPrismaClient()?.$disconnect());

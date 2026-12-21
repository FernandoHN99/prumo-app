import "./env";

import { getPrismaClient } from "../../src/lib/prisma";

// Dados de teste do MCP (spec 109), só para o e2e: pnpm exec tsx tests/support/mcp-test-data.ts
// institution <e-mail> <nome>. Age no schema da DATABASE_URL (use um schema de teste).
async function main() {
  const [command, email, name] = process.argv.slice(2);
  const prisma = getPrismaClient();

  if (!prisma || command !== "institution" || !email || !name) {
    throw new Error("Uso: mcp-test-data institution <e-mail> <nome> (com DATABASE_URL de um schema de teste).");
  }

  const user = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  await prisma.institution.create({ data: { userId: user.id, name, normalizedName: name.toLowerCase() } });
  await prisma.$disconnect();
}

void main();

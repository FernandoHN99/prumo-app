import "./support/env";

import type { AppModule, AppRole } from "../src/generated/prisma/enums";
import { getPrismaClient } from "../src/lib/prisma";
import { readUserAccess } from "../src/modules/access/application/module-access";

// Áreas e papéis pelo terminal (specs 081 e 121). Os usuários ligam as próprias áreas na Configuração;
// este roteiro serve ao suporte (ligar ou desligar uma área de uma conta) e aos papéis.
//
//   pnpm auth:access list
//   pnpm auth:access grant <e-mail> investimentos | clt-pj | calculadora-dieta | gastos-familiares | recebimentos | previdencia | saude | dieta | treinos | recuperacao | admin
//   pnpm auth:access revoke <e-mail> investimentos | clt-pj | calculadora-dieta | gastos-familiares | recebimentos | previdencia | saude | dieta | treinos | recuperacao | admin
//
// Com DATABASE_URL de um schema de teste, age só nele.

const MODULES: Record<string, AppModule> = {
  investimentos: "INVESTMENTS",
  "clt-pj": "CLT_PJ",
  "calculadora-dieta": "DIET_CALCULATOR",
  "gastos-familiares": "FAMILY_EXPENSES",
  recebimentos: "INCOME",
  previdencia: "PENSION",
  saude: "HEALTH",
  dieta: "DIET",
  treinos: "TRAINING",
  recuperacao: "RECOVERY",
};
const ROLES: Record<string, AppRole> = { admin: "ADMIN" };

async function main() {
  const [command, email, name] = process.argv.slice(2);
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new Error("DATABASE_URL não está configurada.");
  }

  if (command === "list") {
    const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, email: true } });
    for (const user of users) {
      const access = await readUserAccess(prisma, user.id);
      console.info(`${user.email}\t${access.modules.join(", ") || "nenhuma área"}${access.roles.length ? `\t[${access.roles.join(", ")}]` : ""}`);
    }
    return;
  }

  const area = name ? MODULES[name] : undefined;
  const role = name ? ROLES[name] : undefined;

  if ((command !== "grant" && command !== "revoke") || !email || (!area && !role)) {
    console.error("Uso: auth:access list | auth:access grant|revoke <e-mail> investimentos|clt-pj|gastos-familiares|recebimentos|previdencia|saude|dieta|treinos|recuperacao|admin");
    process.exitCode = 1;
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() }, select: { id: true } });

  if (!user) {
    throw new Error(`Não existe conta com o e-mail ${email}.`);
  }

  if (area) {
    if (command === "grant") {
      await prisma.moduleGrant.upsert({
        where: { userId_module: { userId: user.id, module: area } },
        create: { userId: user.id, module: area },
        update: {},
      });
    } else {
      await prisma.moduleGrant.deleteMany({ where: { userId: user.id, module: area } });
    }
  } else if (role) {
    if (command === "grant") {
      await prisma.roleGrant.upsert({
        where: { userId_role: { userId: user.id, role } },
        create: { userId: user.id, role },
        update: {},
      });
    } else {
      await prisma.roleGrant.deleteMany({ where: { userId: user.id, role } });
    }
  }

  console.info(`${command === "grant" ? "Concedido" : "Retirado"}: ${name} para ${email}.`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => getPrismaClient()?.$disconnect());

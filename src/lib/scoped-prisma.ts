import type { PrismaClient } from "@/generated/prisma/client";

// Dados por usuário (spec 050). As tabelas da carteira têm `user_id`; este
// cliente acrescenta o usuário a toda leitura e gravação delas, para o código
// de cada tela não precisar lembrar do filtro. As cotações são compartilhadas
// (spec 051) e passam sem filtro. As chaves estrangeiras compostas com o
// usuário garantem no banco que nenhuma linha aponte para dados de outro.

const OWNED_MODELS = new Set([
  "DataImport",
  // Histórico de importações de backup de todas as áreas (spec 112): gravado dentro da restauração de cada uma.
  "BackupImportLog",
  "Institution",
  "Account",
  "Asset",
  "PortfolioMonth",
  "Position",
  "PositionAllocation",
  "PositionTransaction",
  "TargetPlan",
  "AllocationTarget",
  "ManualQuote",
  // Desfazer das alterações de uma competência (spec 117): dado operacional de dez minutos, só do dono.
  "PortfolioUndoEntry",
  // Gastos familiares (spec 082), lidos e gravados só por getFamilyDb, que
  // confere antes a concessão da área.
  "FamilyContact",
  "FamilySeries",
  "FamilyEntry",
  // Recebimentos (spec 088), lidos e gravados só por getIncomeContext e pela
  // Previdência (spec 089), que conferem antes a concessão de cada área.
  "IncomeMonth",
  "IncomePayslip",
  // Outras entradas do mês (spec 100), gravadas com o mês de Recebimentos.
  "IncomeEntry",
  // PDFs anexados aos meses de Recebimentos (spec 103).
  "IncomeDocument",
  // Registro das chamadas de leitura de documentos (spec 101), gravado só depois de
  // conferir a concessão da área do documento.
  "DocumentExtraction",
  // Horas do holerite (specs 094 e 098), gravadas com o mês de Recebimentos.
  "IncomeHourRecord",
  // O holerite transcrito linha a linha (spec 131).
  "IncomeStatement",
  "IncomeStatementLine",
  // Horas extras (spec 098), também só pelo cliente de Recebimentos.
  "OvertimeMonth",
  "OvertimeDay",
  "OvertimeRule",
  "OvertimePayment",
  // Saúde: Remédios (spec 120), lidos e gravados só por getHealthDb, que confere antes a concessão da área.
  "Medication",
  "MedicationDose",
  // Saúde: Dieta (spec 137), lidos e gravados só por getDietContext, que confere antes a concessão da área.
  "DietPhase",
  "DietPlan",
  "DietDayType",
  "DietMeal",
  "DietMealItem",
  "DietFood",
  "DietItemFood",
  "DietAdjustment",
  "DietCheckIn",
  "DietPhoto",
  "DietEvent",
  // Saúde: Treinos (spec 144), lidos pelo getTrainingContext e gravados pela sincronização e pelo backup.
  "TrainingDay",
  "TrainingActivity",
  "TrainingHeartZones",
  // Saúde: Recuperação (spec 147), lida pelo getRecoveryContext e gravada pela sincronização e pelo backup.
  "RecoveryDay",
]);

const WHERE_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
]);

type Args = { where?: object; data?: object | object[]; create?: object };

/**
 * Valor de `userId` nas gravações pelo cliente com escopo: os tipos do Prisma
 * pedem o campo, e a extensão sempre o troca pelo usuário da operação. No
 * cliente comum, o texto vazio não é um UUID e a gravação falha, em vez de
 * criar uma linha sem dono. Só nos dados gravados: dentro de uma chave única
 * composta (como `userId_referenceDate_symbol`) ele não é trocado; nesses casos,
 * busque com `findFirst`, que recebe o usuário.
 */
export const SCOPED_USER = "";

function scope(operation: string, args: Args, userId: string): Args {
  const scoped: Args = { ...args };

  if (WHERE_OPERATIONS.has(operation)) {
    scoped.where = { ...args.where, userId };
  } else if (operation === "create") {
    scoped.data = { ...args.data, userId };
  } else if (operation === "createMany" || operation === "createManyAndReturn") {
    const rows = Array.isArray(args.data) ? args.data : [args.data ?? {}];
    scoped.data = rows.map((row) => ({ ...row, userId }));
  } else if (operation === "upsert") {
    scoped.where = { ...args.where, userId };
    scoped.create = { ...args.create, userId };
  } else {
    throw new Error(`Operação ${operation} sem escopo de usuário.`);
  }

  return scoped;
}

const globalForScoped = globalThis as unknown as { scopedClients?: Map<string, PrismaClient> };
const scopedClients = (globalForScoped.scopedClients ??= new Map());

/**
 * Cliente do Prisma restrito a um usuário. As gravações nas tabelas da carteira
 * recebem o usuário, e as leituras, atualizações e exclusões só alcançam as
 * linhas dele. O tipo continua o do cliente comum: a extensão só muda os
 * argumentos das consultas, não os resultados.
 */
export function scopedPrisma(base: PrismaClient, userId: string): PrismaClient {
  const cached = scopedClients.get(userId);

  if (cached) {
    return cached;
  }

  const client = base.$extends({
    name: "user-scope",
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          return OWNED_MODELS.has(model) ? query(scope(operation, args as Args, userId)) : query(args);
        },
      },
    },
  }) as unknown as PrismaClient;

  scopedClients.set(userId, client);
  return client;
}

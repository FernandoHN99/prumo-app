import { z } from "zod";

import type { PrismaClient } from "@/generated/prisma/client";
import { businessToday, isCompetence } from "@/lib/competence";
import { runAsUser } from "@/lib/user-db";
import { getHealthDb } from "@/modules/health/application/health-db";
import {
  createMedication,
  deleteDoses,
  deleteMedication,
  registerDoses,
  setMedicationArchived,
  updateDose,
  updateMedication,
} from "@/modules/health/application/health-editing";
import {
  createMedicationSchema,
  healthId,
  MAX_DOSES_PER_BATCH,
  newDoseSchema,
  updateDoseSchema,
} from "@/modules/health/application/health-input";
import { decimalToMilli, MAX_REASON_LENGTH, milliToDecimal } from "@/modules/health/domain/dose";
import { summarizePeriod, type DoseRecord } from "@/modules/health/domain/summary";
import { nextCompetence, startOfBusinessMonth, toLocalInput } from "@/modules/health/domain/time";
import { MAX_RECEIPT_ROWS, snapshotDoses, snapshotMedications, type Changes } from "@/modules/mcp/application/change-report";
import { confirmationField, ToolInputError, type ToolContext, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner, HEALTH_SCREENS, refreshScreens, withChanges, writeOutput } from "@/modules/mcp/application/write-kit";

// Ferramentas de Saúde (spec 120, fase 5): o resumo de leitura e as gravações. Cada gravação chama as mesmas funções e os
// mesmos esquemas de `src/modules/health/application/` que a tela usa: as regras (dose positiva, data não futura, remédio
// arquivado, unidade travada, excluir só sem doses) são as da tela. A área `HEALTH` é conferida por `getHealthDb` antes de
// qualquer leitura ou gravação, inclusive na primeira etapa das ferramentas que apagam. O log do servidor não leva doses,
// motivos nem nomes de remédio.

const MAX_SUMMARY_MONTHS = 120;
const MAX_DELETE = MAX_RECEIPT_ROWS;

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/** Grava com o "antes e depois" dos remédios e/ou das doses pedidas, atualiza a tela e monta a resposta. */
async function inHealth<T>(
  context: ToolContext,
  scope: { doseIds?: readonly string[]; medications?: boolean },
  operation: () => Promise<T>,
  describe: (result: T, changes: Record<string, Changes>) => { message: string; extra?: Record<string, unknown> },
) {
  const { result, changes } = await asOwner(context, async () => {
    // Confere a área antes de ler ou gravar: sem ela, o pedido é recusado aqui.
    const db = await getHealthDb();
    return withChanges(
      {
        ...(scope.medications ? { remedios: () => snapshotMedications(db) } : {}),
        ...(scope.doseIds ? { doses: () => snapshotDoses(db, scope.doseIds!) } : {}),
      },
      operation,
    );
  });
  await refreshScreens(HEALTH_SCREENS);
  const { message, extra } = describe(result, changes);
  return writeOutput(message, changes, extra);
}

/** Lê para a primeira etapa (sem gravar), com a área conferida. */
function readingHealth<T>(context: ToolContext, read: (db: PrismaClient) => Promise<T>) {
  return asOwner(context, async () => read(await getHealthDb()));
}

// ---------------------------------------------------------------- Leitura

const competence = z.string().refine(isCompetence, "competência 'AAAA-MM'");

const summaryInput = z.object({
  medicationId: healthId.optional().describe("Id do remédio (medications.id). Sem ele, resume todos."),
  de: competence.optional().describe("Primeiro mês, 'AAAA-MM'. Sem ele, o mês de hoje em São Paulo."),
  ate: competence.optional().describe("Último mês, 'AAAA-MM'. Sem ele, o mesmo de 'de'."),
  agrupar: z.enum(["dia", "mes"]).optional().describe("'dia' (um período por dia com dose) ou 'mes' (padrão)."),
});

function monthsBetween(first: string, last: string) {
  const months = [first];

  while (months.at(-1)! < last && months.length <= MAX_SUMMARY_MONTHS) {
    months.push(nextCompetence(months.at(-1)!));
  }

  return months;
}

const summaryTool: ToolDefinition = {
  name: "resumo_remedios",
  title: "Resumo das doses de remédios",
  description:
    "O mesmo cálculo da tela Remédios: doses, total e dias com dose de cada remédio no período, por dia ou por mês, no relógio de São Paulo. Dose e total voltam como texto decimal na unidade do remédio. Use para dizer quanto o usuário tomou; para as linhas de cada dose use consultar_tabela (medication_doses).",
  schema: summaryInput,
  async run(args: z.infer<typeof summaryInput>, context) {
    return runAsUser(context.userId, async () => {
      const db = await getHealthDb();
      const today = businessToday();
      const first = args.de ?? args.ate ?? today.slice(0, 7);
      const last = args.ate ?? first;

      if (last < first) {
        throw new ToolInputError("'ate' não pode ser anterior a 'de'.");
      }

      const months = monthsBetween(first, last);

      if (months.length > MAX_SUMMARY_MONTHS) {
        throw new ToolInputError(`O período é longo demais: no máximo ${MAX_SUMMARY_MONTHS} meses por chamada.`);
      }

      const medications = await db.medication.findMany({
        where: args.medicationId ? { id: args.medicationId } : {},
        orderBy: { normalizedName: "asc" },
        select: { id: true, name: true, defaultDose: true, unit: true, archivedAt: true },
      });

      if (args.medicationId && medications.length === 0) {
        throw new ToolInputError("Remédio não encontrado. Confira o id com consultar_tabela (medications).");
      }

      const rows = await db.medicationDose.findMany({
        where: {
          medicationId: { in: medications.map((medication) => medication.id) },
          takenAt: { gte: startOfBusinessMonth(months[0]), lt: startOfBusinessMonth(nextCompetence(months.at(-1)!)) },
        },
        orderBy: { takenAt: "asc" },
        select: { id: true, medicationId: true, takenAt: true, amount: true },
      });

      const result = medications.map((medication) => {
        const doses: DoseRecord[] = rows
          .filter((row) => row.medicationId === medication.id)
          .map((row) => ({ id: row.id, takenAt: row.takenAt, amountMilli: decimalToMilli(row.amount.toFixed(3)), reason: null }));
        // Mês a mês: um mês só viria por dia no gráfico da tela, então o "mes" é somado aqui, e o "dia" junta os dias de cada mês.
        const monthly = months.map((month) => ({ month, summary: summarizePeriod(doses, [month], today) }));
        const periods =
          args.agrupar === "dia"
            ? monthly.flatMap(({ summary }) =>
                summary.buckets.filter((bucket) => bucket.count > 0).map((bucket) => ({ periodo: bucket.key, doses: bucket.count, total: milliToDecimal(bucket.totalMilli) })),
              )
            : monthly
                .filter(({ summary }) => summary.count > 0)
                .map(({ month, summary }) => ({ periodo: month, doses: summary.count, total: milliToDecimal(summary.totalMilli) }));
        const totals = summarizePeriod(doses, months, today);

        return {
          id: medication.id,
          nome: medication.name,
          unidade: medication.unit,
          dosePadrao: milliToDecimal(decimalToMilli(medication.defaultDose.toFixed(3))),
          arquivado: medication.archivedAt !== null,
          doses: totals.count,
          total: milliToDecimal(totals.totalMilli),
          diasComDose: totals.daysWithDose,
          periodos: periods,
          ultimaDoseNoPeriodo: doses.length > 0 ? toLocalInput(doses.at(-1)!.takenAt) : null,
        };
      });

      return { payload: { de: months[0], ate: months.at(-1), agrupamento: args.agrupar ?? "mes", remedios: result }, rows: result.length };
    });
  },
};

// ---------------------------------------------------------------- Gravações

const saveMedicationInput = z
  .object({
    id: healthId.optional().describe("Sem id, cadastra um remédio novo. Com id (medications.id), altera só os campos enviados."),
    name: createMedicationSchema.shape.name.optional(),
    defaultDose: createMedicationSchema.shape.defaultDose.optional().describe("A dose padrão, como '0,25' ou 0.25."),
    unit: createMedicationSchema.shape.unit.optional().describe("MG, MCG, G, ML, DROPS (gotas) ou UNITS (comprimidos). Fica fixa depois da primeira dose."),
    archived: z.boolean().optional().describe("true arquiva (some da lista, o histórico fica); false reativa."),
  })
  .refine((value) => value.id !== undefined || (value.name !== undefined && value.defaultDose !== undefined && value.unit !== undefined), {
    message: "Para cadastrar, informe name, defaultDose e unit; para alterar, o id.",
  });

type SaveMedicationArgs = z.infer<typeof saveMedicationInput>;

const saveMedicationTool: ToolDefinition = {
  name: "salvar_remedio",
  title: "Cadastrar ou alterar remédio",
  access: "write",
  description:
    "Cadastra um remédio (name, defaultDose e unit) ou altera um existente (id e só o que muda), como a tela Remédios. A dose padrão vale para os próximos registros: as doses já registradas não mudam. Remédios com o mesmo nome (sem diferenciar caixa e acento) são recusados, então repetir um cadastro não duplica.",
  schema: saveMedicationInput,
  async run(args: SaveMedicationArgs, context) {
    return inHealth(
      context,
      { medications: true },
      async () => {
        if (args.id === undefined) {
          const { id } = await createMedication({ name: args.name!, defaultDose: args.defaultDose!, unit: args.unit! });
          if (args.archived) await setMedicationArchived(id, true);
          return { id, created: true };
        }

        const db = await getHealthDb();
        const current = await db.medication.findFirst({ where: { id: args.id }, select: { name: true, defaultDose: true, unit: true } });

        if (!current) {
          throw new ToolInputError("Remédio não encontrado. Confira o id com consultar_tabela (medications).");
        }

        const edits = args.name !== undefined || args.defaultDose !== undefined || args.unit !== undefined;

        if (!edits && args.archived === undefined) {
          throw new ToolInputError("Nada para alterar: envie name, defaultDose, unit ou archived junto do id.");
        }

        if (edits) {
          await updateMedication(args.id, {
            name: args.name ?? current.name,
            defaultDose: args.defaultDose ?? decimalToMilli(current.defaultDose.toFixed(3)),
            unit: args.unit ?? current.unit,
          });
        }

        if (args.archived !== undefined) await setMedicationArchived(args.id, args.archived);
        return { id: args.id, created: false };
      },
      (result) => ({ message: result.created ? "Remédio cadastrado." : "Remédio salvo.", extra: { id: result.id } }),
    );
  },
};

const deleteMedicationInput = z.object({ id: healthId, confirmacao: confirmationField });
type DeleteMedicationArgs = z.infer<typeof deleteMedicationInput>;

const deleteMedicationTool: ToolDefinition = {
  name: "excluir_remedio",
  title: "Excluir remédio sem doses",
  access: "write",
  destructive: true,
  description:
    "Exclui um remédio que nunca teve dose registrada (com doses, use salvar_remedio com archived: true). Duas etapas: a primeira chamada não grava e devolve o resumo e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com o mesmo id e confirmacao=<código>.",
  schema: deleteMedicationInput,
  async preview(args: DeleteMedicationArgs, context) {
    const medication = await readingHealth(context, (db) =>
      db.medication.findFirst({ where: { id: args.id }, select: { id: true, name: true, _count: { select: { doses: true } } } }),
    );

    if (!medication) {
      throw new ToolInputError("Remédio não encontrado. Confira o id com consultar_tabela (medications).");
    }

    if (medication._count.doses > 0) {
      throw new ToolInputError("Este remédio tem doses registradas: não se exclui, só se arquiva (salvar_remedio com archived: true).");
    }

    return { resumo: { acao: "Excluir o remédio", remedio: { id: medication.id, nome: medication.name, doses: 0 } } };
  },
  async run(args: DeleteMedicationArgs, context) {
    return inHealth(context, { medications: true }, () => deleteMedication(args.id), () => ({ message: "Remédio excluído." }));
  },
};

const batchDose = newDoseSchema.omit({ id: true }).extend({
  requestId: healthId.describe("UUID novo para cada dose pedida; repetir a chamada com o MESMO requestId não duplica."),
});

const registerInput = z.object({
  doses: z
    .array(batchDose)
    .min(1)
    .max(MAX_DOSES_PER_BATCH)
    .refine((doses) => new Set(doses.map((dose) => dose.requestId)).size === doses.length, { message: "requestId repetido no mesmo lote" }),
});

type RegisterArgs = z.infer<typeof registerInput>;

const registerDosesTool: ToolDefinition = {
  name: "registrar_doses",
  title: "Registrar doses de remédio",
  access: "write",
  description: `Registra de 1 a ${MAX_DOSES_PER_BATCH} doses numa transação (todas ou nenhuma), como o botão 'Registrar dose'. Cada dose: medicationId (medications.id), takenAt (hora de São Paulo 'AAAA-MM-DDTHH:mm', ou com fuso), amount opcional (sem ele vale a dose padrão do remédio), reason opcional (até ${MAX_REASON_LENGTH} caracteres) e requestId (um UUID novo por dose; reenvie o mesmo se a conexão falhar). Não aceita data futura nem remédio arquivado. Nunca invente data, hora ou motivo: pergunte ao usuário.`,
  schema: registerInput,
  async run(args: RegisterArgs, context) {
    const doses = args.doses.map(({ requestId, ...dose }) => ({ id: requestId, ...dose }));

    return inHealth(
      context,
      { doseIds: doses.map((dose) => dose.id) },
      () => registerDoses(doses),
      (result) => ({
        message:
          result.created === 0
            ? "Todas estas doses já tinham sido registradas (mesmos requestId): nada foi gravado de novo."
            : `${plural(result.created, "dose registrada", "doses registradas")}.`,
        extra: { criadas: result.created, repetidas: result.repeated },
      }),
    );
  },
};

const correctInput = z.object({
  id: healthId.describe("Id da dose (medication_doses.id)."),
  amount: updateDoseSchema.shape.amount.optional(),
  takenAt: updateDoseSchema.shape.takenAt.optional(),
  reason: z.string().max(MAX_REASON_LENGTH).nullable().optional().describe("Omitir mantém o motivo; null ou '' apaga."),
});

type CorrectArgs = z.infer<typeof correctInput>;

const correctDoseTool: ToolDefinition = {
  name: "corrigir_dose",
  title: "Corrigir uma dose",
  access: "write",
  description: "Corrige a data e hora (takenAt), a dose (amount) e/ou o motivo (reason) de uma dose já registrada; envie só o que muda. Mesmos formatos de registrar_doses.",
  schema: correctInput,
  async run(args: CorrectArgs, context) {
    return inHealth(
      context,
      { doseIds: [args.id] },
      async () => {
        const db = await getHealthDb();
        const current = await db.medicationDose.findFirst({ where: { id: args.id }, select: { takenAt: true, amount: true, reason: true } });

        if (!current) {
          throw new ToolInputError("Dose não encontrada. Confira o id com consultar_tabela (medication_doses).");
        }

        await updateDose(args.id, {
          takenAt: args.takenAt ?? current.takenAt,
          amount: args.amount ?? decimalToMilli(current.amount.toFixed(3)),
          reason: args.reason === undefined ? current.reason : args.reason?.trim() || null,
        });
      },
      () => ({ message: "Dose salva." }),
    );
  },
};

const deleteDosesInput = z.object({
  ids: z.array(healthId).min(1).max(MAX_DELETE).describe(`Ids (medication_doses.id), de 1 a ${MAX_DELETE}.`),
  confirmacao: confirmationField,
});

type DeleteDosesArgs = z.infer<typeof deleteDosesInput>;

const deleteDosesTool: ToolDefinition = {
  name: "apagar_doses",
  title: "Apagar doses",
  access: "write",
  destructive: true,
  description: `Apaga doses registradas (todas ou nenhuma), até ${MAX_DELETE} por chamada. Duas etapas: a primeira chamada não grava e devolve o resumo (quais, quando e quanto) e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos ids e confirmacao=<código>. Não há desfazer: para reverter, registre de novo com os valores de 'antes'.`,
  schema: deleteDosesInput,
  async preview(args: DeleteDosesArgs, context) {
    const rows = await readingHealth(context, async (db) => [...(await snapshotDoses(db, args.ids)).values()]);

    if (rows.length !== new Set(args.ids).size) {
      throw new ToolInputError("Alguma dose não foi encontrada. Confira os ids com consultar_tabela (medication_doses).");
    }

    return { resumo: { acao: "Apagar doses", quantidade: rows.length, doses: rows } };
  },
  async run(args: DeleteDosesArgs, context) {
    return inHealth(
      context,
      { doseIds: args.ids },
      () => deleteDoses(args.ids),
      (count) => ({ message: `${plural(count, "dose apagada", "doses apagadas")}.` }),
    );
  },
};

/** A leitura vai com as demais leituras do servidor; as gravações, com as outras de escrita (a ordem de tools/list). */
// Todas tratam dado de saúde: uma falha interna não leva o erro inteiro para o log.
const sensitive = (tool: ToolDefinition): ToolDefinition => ({ ...tool, sensitive: true });

export const HEALTH_READ_TOOLS: readonly ToolDefinition[] = [summaryTool].map(sensitive);

export const HEALTH_WRITE_TOOLS: readonly ToolDefinition[] = [
  saveMedicationTool,
  deleteMedicationTool,
  registerDosesTool,
  correctDoseTool,
  deleteDosesTool,
].map(sensitive);

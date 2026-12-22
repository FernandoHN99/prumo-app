import { z } from "zod";

import type { PrismaClient } from "@/generated/prisma/client";
import { runAsUser } from "@/lib/user-db";
import { getDietContext } from "@/modules/diet/application/diet-db";
import { deleteFood, saveFood } from "@/modules/diet/application/diet-foods";
import {
  deleteAdjustment,
  deleteCheckIn,
  deleteEvent,
  deletePhase,
  deletePhoto,
  deletePlan,
  removePlanFile,
  saveAdjustment,
  saveCheckIn,
  saveEvent,
  saveItemMacros,
  savePhase,
  savePlan,
  updatePhotoFields,
} from "@/modules/diet/application/diet-editing";
import {
  adjustmentSchema,
  checkInSchema,
  dateOnly,
  dietId,
  EVENT_CATEGORIES,
  eventSchema,
  foodSchema,
  itemMacrosSchema,
  NUTRITION_SOURCES,
  PHASE_KINDS,
  phaseSchema,
  PLAN_KINDS,
  photoFieldsSchema,
  planStructureSchema,
  POSES,
  savePlanSchema,
} from "@/modules/diet/application/diet-input";
import { getDietPlanDetail, getDietSummary, type DietPeriod, type DietPlanSummary } from "@/modules/diet/application/get-diet-view";
import { dateToDateOnly } from "@/modules/diet/domain/dates";
import type { DailyAverage, Macros } from "@/modules/diet/domain/macros";
import { PLAN_WITHOUT_FILE } from "@/modules/diet/domain/diet-rules";
import { dietsOfPeriod } from "@/modules/diet/domain/periods";
import { snapshotDiet, type Changes, type DietRecordKind } from "@/modules/mcp/application/change-report";
import { confirmationField, ToolInputError, type ToolContext, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner, DIET_SCREENS, refreshScreens, withChanges, writeOutput } from "@/modules/mcp/application/write-kit";

// Ferramentas da Dieta (spec 137, fase 5): o resumo por check-in, a dieta completa e as gravações. As gravações chamam as
// mesmas funções e os mesmos esquemas da tela; a área `DIET` é conferida por `getDietContext` em toda chamada, inclusive na
// primeira etapa da que apaga. Alterar envia só o que muda: o resto vem do registro atual, para o assistente não apagar um
// campo por esquecimento. Fotos e PDFs são arquivos: o assistente vê só os dados deles. Nada disso vai para o log.

const round = (value: number | null | undefined) => (value == null ? null : Math.round(value * 10) / 10);
const macrosOut = (macros: Macros) => ({ kcal: round(macros.kcal), proteinaG: round(macros.proteinG), carboidratoG: round(macros.carbsG), gorduraG: round(macros.fatG) });
/** `parcial`: há itens sem número, e a soma é menor que a dieta de verdade. */
const averageOut = (average: DailyAverage) => (average.empty ? null : { ...macrosOut(average.macros), parcial: !average.complete });

// ---------------------------------------------------------------- Leitura

function planOut(plan: DietPlanSummary) {
  return {
    id: plan.id,
    rotulo: plan.label,
    tipo: plan.kind,
    inicio: plan.startDate,
    fim: plan.endDate,
    atual: plan.current,
    profissional: plan.professional,
    estrutura: plan.dayStructure,
    ciclo: plan.cycle,
    aguaLitros: plan.waterLiters,
    mediaPorDia: averageOut(plan.average),
    tiposDeDia: plan.totals.map((total) => ({ tipo: total.label, diasNoCiclo: total.daysPerCycle, ...macrosOut(total.macros), itensSemMacros: total.missing })),
    itens: plan.items,
    itensComMacros: plan.itemsWithMacros,
    temPdf: plan.hasFile,
  };
}

function periodOut(period: DietPeriod) {
  const { checkIn, next } = period;
  const { current, previous, refeeds } = dietsOfPeriod(period.plans);
  const label = (entry: { summary: DietPlanSummary }) => entry.summary.label;

  return {
    numero: period.number,
    id: period.id,
    de: period.startDate,
    ate: period.lastDate,
    dias: period.days,
    emAndamento: period.current,
    fase: period.phase?.kind ?? null,
    dietas: current.map(label),
    dietaAnterior: previous ? label(previous) : null,
    highCarbs: refeeds.map(label),
    mediaPorDia: averageOut(period.average),
    pesoNoComecoKg: checkIn.weightKg,
    pesoNoComecoAproximado: checkIn.weightApprox,
    pesoNoFimKg: next?.weightKg ?? null,
    variacaoKg: round(period.weight?.deltaKg),
    gramasPorDia: period.weight?.gramsPerDay == null ? null : Math.round(period.weight.gramsPerDay),
    // O relato do check-in seguinte conta como este período foi.
    comoFoi: next
      ? {
          notaDieta: next.adherenceDiet,
          notaTreinos: next.adherenceTraining,
          porQueNaoFoi10: next.adherenceNote,
          refeicaoLivre: next.freeMeals,
          fome: next.hunger,
          digestao: next.digestion,
          sono: next.sleep,
          intestino: next.gut,
          treino: next.training,
          observacao: next.extra,
        }
      : null,
    eventos: period.events.map((event) => ({ id: event.id, data: event.date, categoria: event.category, descricao: event.description })),
    fotos: checkIn.photos.map((photo) => ({ id: photo.id, data: photo.takenOn, pose: photo.pose })),
  };
}

const summaryInput = z.object({
  numeros: z.array(z.number().int().min(1)).max(50).optional().describe("Só estes check-ins, pelo número que o usuário vê na tela (#31). Dois números servem para comparar."),
  de: dateOnly.optional().describe("Só check-ins feitos a partir deste dia, 'AAAA-MM-DD'."),
  ate: dateOnly.optional().describe("Só check-ins feitos até este dia, 'AAAA-MM-DD'."),
});

const summaryTool: ToolDefinition = {
  name: "resumo_dieta",
  title: "Resumo da dieta por check-in",
  description:
    "O mesmo cálculo das telas da Dieta. Cada check-in (numero = o #31 da tela) abre um período que vai até a véspera do próximo: dietas, calorias e macros médios por dia, peso no começo e no fim, gramas por dia, como foi (o relato do check-in seguinte) e eventos. Traz também as dietas citadas, com as calorias por tipo de dia, e as fases. Use para comparar períodos e analisar o histórico; para as refeições de uma dieta, use detalhe_dieta. 'parcial: true' ou itensSemMacros > 0 quer dizer que faltam calorias em alguns alimentos.",
  schema: summaryInput,
  async run(args: z.infer<typeof summaryInput>, context) {
    return runAsUser(context.userId, async () => {
      const view = await getDietSummary();
      const periods = view.periods.filter(
        (period) => (!args.numeros || args.numeros.includes(period.number)) && (!args.de || period.startDate >= args.de) && (!args.ate || period.startDate <= args.ate),
      );
      const filtered = args.numeros !== undefined || args.de !== undefined || args.ate !== undefined;
      const cited = new Set(periods.flatMap((period) => period.plans.map((entry) => entry.summary.id)));

      return {
        payload: {
          hoje: view.today,
          fases: view.phases.map((phase) => ({ id: phase.id, nome: phase.name, tipo: phase.kind, inicio: phase.startDate, fim: phase.endDate })),
          checkins: periods.map(periodOut),
          dietas: view.plans.filter((plan) => !filtered || cited.has(plan.id)).map(planOut),
        },
        rows: periods.length,
      };
    });
  },
};

const detailInput = z
  .object({
    id: dietId.optional().describe("Id da dieta (diet_plans.id)."),
    rotulo: z.string().max(60).optional().describe("Ou o rótulo, como 'D26'."),
    textoOriginal: z.boolean().optional().describe("true traz também o texto extraído do PDF."),
  })
  .refine((value) => value.id !== undefined || value.rotulo !== undefined, { message: "Informe o id ou o rótulo da dieta." });

const detailTool: ToolDefinition = {
  name: "detalhe_dieta",
  title: "Uma dieta completa, com as refeições",
  description:
    "Uma dieta com os tipos de dia, as refeições e cada alimento (id, quantidade, unidade, calorias, macros, fonte e composicao, com os gramas de cada alimento do cadastro), as orientações do profissional e os ajustes. Os ids dos alimentos são os que salvar_macros_dieta pede. tipoDeDia nulo = vale para todos os dias.",
  schema: detailInput,
  async run(args: z.infer<typeof detailInput>, context) {
    return runAsUser(context.userId, async () => {
      const plan = await getDietPlanDetail(args.id ? { id: args.id } : { label: args.rotulo! });

      if (!plan) {
        throw new ToolInputError("Dieta não encontrada. Veja os rótulos em resumo_dieta.");
      }

      const dayType = new Map(plan.dayTypes.map((type) => [type.id, type.label]));
      const { prisma } = await getDietContext();
      const parts = await prisma.dietItemFood.findMany({ where: { item: { planId: plan.summary.id } }, orderBy: { position: "asc" }, include: { food: { select: { name: true } } } });
      return {
        payload: {
          ...planOut(plan.summary),
          titulo: plan.summary.title,
          orientacoes: { retorno: plan.summary.coachFeedback, aerobio: plan.summary.cardio, refeicaoLivre: plan.summary.freeMealRule, proximoCheckin: plan.summary.nextCheckInOn },
          observacoes: plan.notes,
          refeicoes: plan.meals.map((meal) => ({
            nome: meal.name,
            opcional: meal.optional,
            observacoes: meal.notes,
            alimentos: meal.items.map((item) => ({
              id: item.id,
              tipoDeDia: item.dayTypeId ? dayType.get(item.dayTypeId) : null,
              alimento: item.food,
              quantidade: item.quantity,
              unidade: item.unit,
              alternativas: item.alternatives,
              macros: item.macros ? macrosOut(item.macros) : null,
              fonte: item.referenceSource,
              nomeNaFonte: item.referenceName,
              composicao: parts.filter((part) => part.itemId === item.id).map((part) => ({ foodId: part.foodId, alimento: part.food.name, gramas: part.grams.toNumber() })),
            })),
          })),
          ajustes: plan.adjustments.map((item) => ({ id: item.id, data: item.date, tipo: item.kind, descricao: item.description })),
          ...(args.textoOriginal ? { textoOriginal: plan.sourceText } : {}),
        },
        rows: plan.summary.items,
      };
    });
  },
};

// ---------------------------------------------------------------- Gravações

const text = (description?: string) => {
  const field = z.string().max(40_000).nullable().optional();
  return description ? field.describe(description) : field;
};
const number = (description?: string) => {
  const field = z.union([z.number(), z.string().max(20)]).nullable().optional();
  return description ? field.describe(description) : field;
};
const day = (description?: string) => {
  const field = dateOnly.nullable().optional();
  return field.describe(description ?? "'AAAA-MM-DD'.");
};

const recordIds = (what: string) => ({
  id: dietId.optional().describe(`Para ALTERAR: o id (${what}). Envie só os campos que mudam; null apaga o campo.`),
  requestId: dietId.optional().describe("Para CRIAR: um UUID novo, gerado para este pedido. Repetir a chamada com o mesmo não duplica."),
});

type RecordArgs = { id?: string; requestId?: string };

const FIELD_NAMES: Record<string, string> = { startDate: "início", endDate: "fim", label: "rótulo", date: "data" };

/** Confere com o esquema da tela; o erro diz o campo, sem repetir o valor. */
export function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);

  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 5).map((issue) => {
      const path = issue.path.join(".");
      return `${FIELD_NAMES[path] ?? (path || "registro")}: ${issue.code === "invalid_type" ? "obrigatório ou de outro tipo" : issue.message}`;
    });
    throw new ToolInputError(`Confira os campos. ${problems.join("; ")}.`);
  }

  return parsed.data;
}

/**
 * Junta o pedido ao registro atual: alterar exige que ele exista, e criar usa o `requestId` como id (repetir o pedido
 * grava por cima do que ele mesmo criou).
 */
async function merge(args: RecordArgs & Record<string, unknown>, missing: string, read: (id: string) => Promise<Record<string, unknown> | null>) {
  const { id, requestId, ...fields } = args;

  if ((id === undefined) === (requestId === undefined)) {
    throw new ToolInputError("Envie o id (para alterar) ou um requestId novo (para criar), e só um dos dois.");
  }

  const current = id ? await read(id) : null;

  if (id && !current) {
    throw new ToolInputError(missing);
  }

  const sent = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

  if (id && Object.keys(sent).length === 0) {
    throw new ToolInputError("Nada para alterar: envie junto do id os campos que mudam.");
  }

  return { ...current, ...sent, id: (id ?? requestId)! };
}

const dayOf = (value: Date | null) => (value ? dateToDateOnly(value) : null);

/** Roda como o dono, com a área conferida, o "antes e depois" do registro e a tela atualizada. */
export async function inDiet<T>(
  context: ToolContext,
  kind: DietRecordKind,
  ids: readonly string[],
  operation: (db: PrismaClient) => Promise<T>,
  describe: (result: T) => { message: string; extra?: Record<string, unknown> },
) {
  const { result, changes } = await asOwner(context, async () => {
    const { prisma } = await getDietContext();
    return withChanges({ [kind]: () => snapshotDiet(prisma, kind, ids.filter(Boolean)) }, () => operation(prisma));
  });
  await refreshScreens(DIET_SCREENS);
  const { message, extra } = describe(result);
  return writeOutput(message, changes as Record<string, Changes>, extra);
}

const SOURCE_ORDER =
  "nesta ordem: TACO (Unicamp, 4ª ed.) para alimento brasileiro in natura ou preparo simples; na falta, TBCA (USP); depois USDA FoodData Central; produto de marca, OPEN_FOOD_FACTS ou o rótulo (LABEL). Use o mesmo estado da dieta (cru ou cozido; se ela não diz, o cozido/pronto para arroz, carnes e legumes).";

const REFERENCE_ORDER =
  "Calorias e macros saem do cadastro de alimentos (tabela diet_foods, em consultar_tabela): em foods, diga o foodId e os gramas de cada alimento do item, e o servidor calcula. O mesmo alimento usa sempre o mesmo cadastro, em qualquer dieta; o que faltar, cadastre antes com salvar_alimento_dieta. Entre opções ('arroz ou batata'), conte a primeira. Converta unidade e ml por gramsPerUnit e gramsPerMl, e explique o que estimou em foodsNote. kcal, proteinG, carbsG e fatG direto só para número do profissional (PROFESSIONAL) ou sem tabela (MANUAL). Se não achar, deixe nulo e avise o usuário: nunca invente.";

const savePlanInput = z.object({
  ...recordIds("diet_plans.id"),
  label: z.string().max(120).optional().describe("Rótulo único, como 'D28'. Obrigatório ao criar."),
  kind: z.enum(PLAN_KINDS).optional().describe("PLAN (padrão) ou REFEED (um high carb pontual, que vale só no dia do início)."),
  startDate: dateOnly.optional().describe("Primeiro dia da dieta, 'AAAA-MM-DD'. Obrigatório ao criar."),
  endDate: day("Último dia. Sem ele, a dieta vale até a véspera da próxima."),
  receivedOn: day("Dia em que o profissional a mandou."),
  title: text(),
  professional: text("Nome do nutricionista."),
  dayStructure: text("Como '1 dia médio / 3 dias baixo'."),
  cycle: text("O ciclo combinado, por extenso."),
  waterLiters: number("Litros de água por dia."),
  notes: text(),
  coachFeedback: text("O retorno do profissional sobre o shape."),
  cardio: text("Aeróbio combinado."),
  freeMealRule: text("Refeição livre combinada."),
  nextCheckInOn: day("Data combinada do próximo check-in."),
  sourceText: text("Texto do PDF, para consulta futura."),
  structure: planStructureSchema
    .optional()
    .describe(
      "Tipos de dia, refeições e alimentos. Enviar TROCA tudo o que havia (os alimentos ganham ids novos e os macros antigos se perdem): para só preencher macros, use salvar_macros_dieta. key liga o alimento ao tipo de dia; dayType nulo = todos os dias.",
    ),
});

const savePlanTool: ToolDefinition = {
  name: "salvar_dieta",
  title: "Cadastrar ou alterar uma dieta",
  access: "write",
  description: `Cadastra a dieta que o profissional passou (por exemplo, lendo o PDF que o usuário enviou) ou altera uma existente. Transcreva as refeições como estão no PDF, com a quantidade e a unidade (G, ML ou UNIT); o que for 'ou' vai em alternatives. ${REFERENCE_ORDER} O arquivo PDF em si se guarda com enviar_pdf_dieta.`,
  schema: savePlanInput,
  async run(args: z.infer<typeof savePlanInput>, context) {
    const id = args.id ?? args.requestId ?? "";
    return inDiet(
      context,
      "dietas",
      [id],
      async (db) => {
        const merged = await merge(args, "Dieta não encontrada. Veja os ids em resumo_dieta.", async (planId) => {
          const row = await db.dietPlan.findFirst({ where: { id: planId } });
          return row
            ? {
                ...row,
                receivedOn: dayOf(row.receivedOn),
                startDate: dayOf(row.startDate),
                endDate: dayOf(row.endDate),
                nextCheckInOn: dayOf(row.nextCheckInOn),
                waterLiters: row.waterLiters?.toNumber() ?? null,
              }
            : null;
        });
        return savePlan(check(savePlanSchema, merged));
      },
      (result) => ({ message: result.created ? "Dieta cadastrada." : "Dieta salva.", extra: { id: result.id } }),
    );
  },
};

const saveMacrosTool: ToolDefinition = {
  name: "salvar_macros_dieta",
  title: "Preencher calorias e macros dos alimentos",
  access: "write",
  description: `Grava calorias, proteína, carboidrato e gordura de alimentos de UMA dieta, pelos ids de detalhe_dieta (todos ou nenhum). Cada item enviado troca os números, a fonte e a composição. ${REFERENCE_ORDER}`,
  schema: itemMacrosSchema,
  async run(args: z.infer<typeof itemMacrosSchema>, context) {
    return inDiet(
      context,
      "alimentos",
      args.items.map((item) => item.id),
      () => saveItemMacros(args),
      (result) => ({ message: `${result.updated} ${result.updated === 1 ? "alimento atualizado" : "alimentos atualizados"}.` }),
    );
  },
};

const saveFoodInput = z.object({
  ...recordIds("diet_foods.id"),
  name: z.string().max(400).optional().describe("Como chamar o alimento, com o estado: 'Arroz branco cozido'. Obrigatório ao criar."),
  source: z.enum(NUTRITION_SOURCES).optional().describe("A fonte. Obrigatória ao criar."),
  sourceCode: text("O número ou código do alimento na fonte: TACO '3', TBCA 'BRC0016K', USDA '170250' ou o código de barras."),
  sourceName: z.string().max(600).optional().describe("O nome exato na fonte. Obrigatório ao criar."),
  kcal: number("Calorias por 100 g."),
  proteinG: number("Proteína por 100 g."),
  carbsG: number("Carboidrato por 100 g."),
  fatG: number("Gordura por 100 g."),
  gramsPerUnit: number("Peso de uma unidade em gramas (ovo 50), se a dieta conta por unidade."),
  gramsPerMl: number("Gramas de 1 ml (azeite 0,916), se a dieta mede em ml."),
  notes: text("Por que esta fonte, quando não é a TACO, e de onde veio o peso da unidade."),
  distinct: z.boolean().optional().describe("true só depois de conferir que é outro alimento, quando a ferramenta avisar que há um parecido."),
});

const saveFoodTool: ToolDefinition = {
  name: "salvar_alimento_dieta",
  title: "Cadastrar ou corrigir um alimento",
  access: "write",
  description: `Cadastra um alimento com a fonte e os valores por 100 g, ou corrige um existente (corrigir recalcula todas as dietas que o usam). Cada alimento tem uma fonte só: consulte diet_foods antes, e a ferramenta recusa o que já existe. De onde tirar os valores, ${SOURCE_ORDER} Nunca invente um valor.`,
  schema: saveFoodInput,
  async run(args: z.infer<typeof saveFoodInput>, context) {
    return inDiet(
      context,
      "cadastro",
      [args.id ?? args.requestId ?? ""],
      async (db) => {
        const merged = await merge(args, "Alimento não encontrado. Veja os ids na tabela diet_foods.", async (id) => {
          const row = await db.dietFood.findFirst({ where: { id } });
          return row
            ? {
                ...row,
                kcal: row.kcal.toNumber(),
                proteinG: row.proteinG.toNumber(),
                carbsG: row.carbsG.toNumber(),
                fatG: row.fatG.toNumber(),
                gramsPerUnit: row.gramsPerUnit?.toNumber() ?? null,
                gramsPerMl: row.gramsPerMl?.toNumber() ?? null,
              }
            : null;
        });
        return saveFood(check(foodSchema, merged));
      },
      (result) => ({
        message: `${result.created ? "Alimento cadastrado." : "Alimento salvo."}${result.recalculated > 0 ? ` ${result.recalculated} ${result.recalculated === 1 ? "item recalculado" : "itens recalculados"} nas dietas.` : ""}`,
        extra: { id: result.id },
      }),
    );
  },
};

const saveCheckInInput = z.object({
  ...recordIds("diet_check_ins.id"),
  date: dateOnly.optional().describe("Dia do check-in, 'AAAA-MM-DD'. Obrigatório ao criar."),
  weightKg: number("Peso em jejum, em kg."),
  weightApprox: z.boolean().optional().describe("true se o peso é aproximado."),
  adherenceDiet: number("Quanto seguiu a dieta, de 0 a 10."),
  adherenceTraining: number("Quanto seguiu os treinos, de 0 a 10."),
  adherenceNote: text("Por que não foi 10."),
  freeMeals: text("Refeição livre: se fez e qual."),
  hunger: z.record(z.string(), z.number().int()).nullable().optional().describe("Fome de 0 a 10 por tipo de dia: {\"medio\": 2, \"baixo\": 5}, ou {\"geral\": 3}."),
  digestion: text(),
  sleep: text(),
  gut: text("Intestino."),
  training: text("Treino: cargas, disposição."),
  extra: text("Observação adicional."),
  report: text("A mensagem original do usuário, inteira."),
});

const saveCheckInTool: ToolDefinition = {
  name: "salvar_checkin",
  title: "Registrar ou alterar um check-in",
  access: "write",
  description:
    "Registra o check-in no formato do relato do usuário (peso, notas, fome, digestão, sono, intestino, treino) ou altera um existente. O relato conta como foi o período que termina nele. Deixe vazio o que o usuário não disse; nunca invente. As fotos entram depois, uma a uma, por enviar_foto_dieta.",
  schema: saveCheckInInput,
  async run(args: z.infer<typeof saveCheckInInput>, context) {
    const id = args.id ?? args.requestId ?? "";
    return inDiet(
      context,
      "checkins",
      [id],
      async (db) => {
        const merged = await merge(args, "Check-in não encontrado. Veja os ids em resumo_dieta.", async (checkInId) => {
          const row = await db.dietCheckIn.findFirst({ where: { id: checkInId } });
          return row
            ? {
                ...row,
                date: dayOf(row.date),
                weightKg: row.weightKg?.toNumber() ?? null,
                adherenceDiet: row.adherenceDiet?.toNumber() ?? null,
                adherenceTraining: row.adherenceTraining?.toNumber() ?? null,
              }
            : null;
        });
        const input = check(checkInSchema, merged);
        const sameDay = (await db.dietCheckIn.findMany({ select: { id: true, date: true } })).find((row) => row.id !== input.id && dayOf(row.date) === input.date);

        if (sameDay) {
          throw new ToolInputError(`Já existe um check-in neste dia (id ${sameDay.id}): altere-o em vez de criar outro.`);
        }

        return saveCheckIn(input);
      },
      (result) => ({ message: result.created ? "Check-in registrado." : "Check-in salvo.", extra: { id: result.id } }),
    );
  },
};

const savePhaseInput = z.object({
  ...recordIds("diet_phases.id"),
  name: z.string().max(240).optional().describe("Obrigatório ao criar."),
  kind: z.enum(PHASE_KINDS).optional().describe("Obrigatório ao criar."),
  startDate: dateOnly.optional().describe("'AAAA-MM-DD'. Obrigatório ao criar."),
  endDate: day("Sem ele, a fase está em andamento."),
  notes: text(),
});

const savePhaseTool: ToolDefinition = {
  name: "salvar_fase_dieta",
  title: "Criar ou alterar uma fase",
  access: "write",
  description: "Cria ou altera uma fase do acompanhamento (bulking, cutting, recomposição…). As fases não se sobrepõem: feche a atual com endDate antes de abrir a próxima.",
  schema: savePhaseInput,
  async run(args: z.infer<typeof savePhaseInput>, context) {
    return inDiet(
      context,
      "fases",
      [args.id ?? args.requestId ?? ""],
      async (db) => {
        const merged = await merge(args, "Fase não encontrada. Veja os ids em resumo_dieta.", async (id) => {
          const row = await db.dietPhase.findFirst({ where: { id } });
          return row ? { ...row, startDate: dayOf(row.startDate), endDate: dayOf(row.endDate) } : null;
        });
        return savePhase(check(phaseSchema, merged));
      },
      (result) => ({ message: result.created ? "Fase criada." : "Fase salva.", extra: { id: result.id } }),
    );
  },
};

const saveEventInput = z.object({
  ...recordIds("diet_events.id"),
  date: dateOnly.optional().describe("'AAAA-MM-DD'. Obrigatório ao criar."),
  endDate: day("Último dia, se durou mais de um."),
  category: z.enum(EVENT_CATEGORIES).optional().describe("Obrigatório ao criar."),
  description: z.string().max(1200).optional().describe("Uma frase. Obrigatório ao criar."),
});

const saveEventTool: ToolDefinition = {
  name: "salvar_evento_dieta",
  title: "Registrar ou alterar um evento",
  access: "write",
  description: "Registra um acontecimento que explica oscilações (doença, lesão, viagem, família, social), mostrado no gráfico de peso.",
  schema: saveEventInput,
  async run(args: z.infer<typeof saveEventInput>, context) {
    return inDiet(
      context,
      "eventos",
      [args.id ?? args.requestId ?? ""],
      async (db) => {
        const merged = await merge(args, "Evento não encontrado. Veja os ids em resumo_dieta.", async (id) => {
          const row = await db.dietEvent.findFirst({ where: { id } });
          return row ? { ...row, date: dayOf(row.date), endDate: dayOf(row.endDate) } : null;
        });
        return saveEvent(check(eventSchema, merged));
      },
      (result) => ({ message: result.created ? "Evento registrado." : "Evento salvo.", extra: { id: result.id } }),
    );
  },
};

const savePhotoInput = z.object({
  id: dietId.describe("A foto (diet_photos.id, em consultar_tabela ou nas fotos de resumo_dieta). Envie só os campos que mudam; null apaga o campo."),
  takenOn: dateOnly.optional().describe("Dia em que a foto foi tirada, 'AAAA-MM-DD'."),
  pose: z.enum(POSES).optional().describe("FRONT (frente), LEFT (perfil esquerdo), BACK (costas), RIGHT (perfil direito) ou OTHER."),
  fasted: z.boolean().nullable().optional().describe("true se foi em jejum."),
  checkInId: dietId.nullable().optional().describe("O check-in a que a foto pertence (diet_check_ins.id); null a deixa sem check-in."),
  notes: text("Observação da foto."),
});

const savePhotoTool: ToolDefinition = {
  name: "salvar_foto_dieta",
  title: "Corrigir os dados de uma foto",
  access: "write",
  description:
    "Corrige a data, a pose, o jejum, o check-in ou a observação de uma foto que já existe. Não mexe no arquivo: para enviar ou trocar, use enviar_foto_dieta; para apagar, apagar_da_dieta.",
  schema: savePhotoInput,
  async run(args: z.infer<typeof savePhotoInput>, context) {
    return inDiet(
      context,
      "fotos",
      [args.id],
      async (db) => {
        const merged = await merge(args, "Foto não encontrada. Veja os ids em resumo_dieta.", async (id) => {
          const row = await db.dietPhoto.findFirst({ where: { id } });
          return row ? { id: row.id, checkInId: row.checkInId, takenOn: dayOf(row.takenOn), pose: row.pose, fasted: row.fasted, notes: row.notes } : null;
        });
        await updatePhotoFields(check(photoFieldsSchema, merged));
        return { id: args.id };
      },
      (result) => ({ message: "Foto salva.", extra: { id: result.id } }),
    );
  },
};

const saveAdjustmentInput = z.object({
  ...recordIds("diet_adjustments.id"),
  planId: dietId.optional().describe("A dieta ajustada (diet_plans.id). Obrigatório ao criar."),
  date: dateOnly.optional().describe("'AAAA-MM-DD'. Obrigatório ao criar."),
  kind: z.string().max(160).optional().describe("Como 'Troca de alimento' ou 'Retorno do check-in' (o profissional respondeu e manteve a dieta). Obrigatório ao criar."),
  description: z.string().max(4000).optional().describe("Obrigatório ao criar."),
});

const saveAdjustmentTool: ToolDefinition = {
  name: "salvar_ajuste_dieta",
  title: "Registrar ou alterar um ajuste da dieta",
  access: "write",
  description: "Registra o que o profissional mudou sem mandar uma dieta nova (troca de alimento, ciclo, ajuste provisório) ou o retorno que manteve a atual.",
  schema: saveAdjustmentInput,
  async run(args: z.infer<typeof saveAdjustmentInput>, context) {
    return inDiet(
      context,
      "ajustes",
      [args.id ?? args.requestId ?? ""],
      async (db) => {
        const merged = await merge(args, "Ajuste não encontrado. Veja os ids em detalhe_dieta.", async (id) => {
          const row = await db.dietAdjustment.findFirst({ where: { id } });
          return row ? { ...row, date: dayOf(row.date) } : null;
        });
        return saveAdjustment(check(adjustmentSchema, merged));
      },
      (result) => ({ message: result.created ? "Ajuste registrado." : "Ajuste salvo.", extra: { id: result.id } }),
    );
  },
};

const DELETABLE = {
  dieta: { kind: "dietas", run: deletePlan, loses: "as refeições, os macros, os ajustes e o PDF" },
  checkin: { kind: "checkins", run: deleteCheckIn, loses: "o relato e as fotos" },
  fase: { kind: "fases", run: deletePhase, loses: null },
  evento: { kind: "eventos", run: deleteEvent, loses: null },
  ajuste: { kind: "ajustes", run: deleteAdjustment, loses: null },
  foto: { kind: "fotos", run: deletePhoto, loses: "o arquivo" },
  // O id é o da dieta: tira só o PDF, e as refeições e os macros ficam.
  pdf: { kind: "dietas", run: removePlanFile, loses: null },
  alimento: { kind: "cadastro", run: deleteFood, loses: null },
} as const satisfies Record<string, { kind: DietRecordKind; run: (id: string) => Promise<void>; loses: string | null }>;

const deleteInput = z.object({
  tipo: z.enum(Object.keys(DELETABLE) as [keyof typeof DELETABLE, ...(keyof typeof DELETABLE)[]]),
  id: dietId.describe("O id do registro (resumo_dieta ou detalhe_dieta). Em 'pdf', o id da dieta; em 'alimento', diet_foods.id."),
  confirmacao: confirmationField,
});

type DeleteArgs = z.infer<typeof deleteInput>;

const deleteTool: ToolDefinition = {
  name: "apagar_da_dieta",
  title: "Apagar um registro da Dieta",
  access: "write",
  destructive: true,
  description:
    "Apaga uma dieta, um check-in, uma fase, um evento, um ajuste, uma foto, só o PDF de uma dieta (pdf) ou um alimento do cadastro que nenhuma dieta usa (alimento). Duas etapas: a primeira chamada não grava e devolve o resumo e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>. Não há desfazer, e fotos e PDFs apagados não voltam.",
  schema: deleteInput,
  async preview(args: DeleteArgs, context) {
    const { kind, loses } = DELETABLE[args.tipo];
    const row = await asOwner(context, async () => (await snapshotDiet((await getDietContext()).prisma, kind, [args.id])).get(args.id));

    if (!row) {
      throw new ToolInputError("Registro não encontrado. Confira o tipo e o id em resumo_dieta ou detalhe_dieta.");
    }

    if (args.tipo === "pdf" && !row.fileBytes) {
      throw new ToolInputError(PLAN_WITHOUT_FILE);
    }

    return { resumo: { acao: args.tipo === "pdf" ? "Apagar só o PDF desta dieta (o resto fica)" : `Apagar ${args.tipo}`, registro: row, ...(loses ? { tambemApaga: loses } : {}) } };
  },
  // Só o PDF: o id é o da dieta, então um PDF trocado depois do resumo seria apagado no lugar do que o usuário viu.
  async confirmationState(args: DeleteArgs, context) {
    if (args.tipo !== "pdf") {
      return null;
    }

    const plan = await asOwner(context, async () => (await getDietContext()).prisma.dietPlan.findFirst({ where: { id: args.id }, select: { fileKey: true } }));
    return plan?.fileKey ?? null;
  },
  async run(args: DeleteArgs, context, state) {
    const { kind, run } = DELETABLE[args.tipo];
    return inDiet(context, kind, [args.id], () => (args.tipo === "pdf" ? removePlanFile(args.id, state ?? undefined) : run(args.id)), () => ({ message: "Registro apagado." }));
  },
};

// Todas tratam dado de saúde: uma falha interna não leva o erro inteiro para o log.
const sensitive = (tool: ToolDefinition): ToolDefinition => ({ ...tool, sensitive: true });

export const DIET_READ_TOOLS: readonly ToolDefinition[] = [summaryTool, detailTool].map(sensitive);

export const DIET_WRITE_TOOLS: readonly ToolDefinition[] = [
  savePlanTool,
  saveMacrosTool,
  saveFoodTool,
  saveCheckInTool,
  savePhaseTool,
  saveEventTool,
  saveAdjustmentTool,
  savePhotoTool,
  deleteTool,
].map(sensitive);

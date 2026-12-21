import "./support/env";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { getPrismaClient } from "../src/lib/prisma";
import { runAsUser } from "../src/lib/user-db";
import { saveFood } from "../src/modules/diet/application/diet-foods";
import { attachPlanFile, saveAdjustment, saveCheckIn, saveEvent, saveItemMacros, savePhase, savePhoto, savePlan } from "../src/modules/diet/application/diet-editing";
import {
  adjustmentSchema,
  checkInSchema,
  eventSchema,
  foodSchema,
  itemMacrosSchema,
  phaseSchema,
  photoFieldsSchema,
  planStructureSchema,
  savePlanSchema,
  type AdjustmentInput,
  type CheckInInput,
  type EventInput,
  type PhaseInput,
  type PhotoFieldsInput,
  type SavePlanInput,
} from "../src/modules/diet/application/diet-input";

// Importação do histórico da Dieta (spec 137) a partir da pasta organizada fora do app
// (`02-Organizado/dados/dataset.json`, com as fotos e os PDFs ao lado):
//
//   pnpm diet:import <e-mail> <pasta 02-Organizado>            confere e resume, sem gravar
//   pnpm diet:import <e-mail> <pasta 02-Organizado> --apply    grava (e regrava: os ids são estáveis)
//   --sem-macros    deixa calorias e macros vazios, mesmo com os arquivos
//   --so-macros     grava só o cadastro de alimentos e as calorias das dietas já importadas: não toca em check-in, foto,
//                   texto nem refeição, então o que foi editado no app fica
//
// Grava pelas mesmas funções e esquemas da tela e do MCP, como o usuário (`runAsUser`), que precisa da concessão
// `DIET`. Os ids saem do id do dataset e do usuário (mesma entrada, mesmo id): rodar de novo altera, não duplica.
// As calorias saem do cadastro de alimentos (spec 139): `dados/alimentos.json` (cada alimento, com a fonte e os valores por
// 100 g) e `dados/macros_itens.json` (gramas de cada alimento por item da dieta). Quem calcula é o app; o que faltar fica
// vazio para o assistente preencher pelo MCP. Com
// DATABASE_URL de um schema de teste e DOCUMENT_STORAGE_DIR, age só neles.

type Dataset = {
  fases: { id: string; chave: string; nome: string; data_inicio: string; data_fim: string | null; descricao: string }[];
  checkins: Record<string, unknown>[];
  dietas: Record<string, unknown>[];
  ajustes_dieta: { id: string; data: string; dieta_id: string; tipo: string; descricao: string }[];
  fotos: Record<string, unknown>[];
  eventos: { data: string; categoria: string; descricao: string }[];
};

type CatalogRow = {
  nome: string;
  fonte: string;
  codigo: string | null;
  nome_na_fonte: string;
  kcal: number;
  proteina_g: number;
  carboidrato_g: number;
  gordura_g: number;
  g_por_unidade: number | null;
  g_por_ml: number | null;
  observacao: string | null;
};

/** Sem componentes, o item não conta ("à vontade", creatina), e a nota diz por quê. */
type ItemRow = { alimento: string; quantidade: number | null; unidade: string | null; componentes: { alimento: string; gramas: number }[]; nota: string | null };

const itemKey = (food: string, quantity: number | null, unit: string | null) => `${food}|${quantity ?? ""}|${unit ?? ""}`;

const PROFESSIONAL = "Marcelo Steinle";

function stableId(userId: string, key: string): string {
  const hex = createHash("sha256").update(`dieta:${userId}:${key}`).digest("hex");
  // Formato de UUID v4 (versão e variante), para o validador de UUID.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const PHASE_KINDS: Record<string, PhaseInput["kind"]> = {
  bulking: "BULKING",
  bulking_consolidacao: "BULKING",
  transicao: "TRANSITION",
  cutting: "CUTTING",
  recomposicao: "RECOMPOSITION",
  cutting_2: "CUTTING",
};

const DAY_LABELS: Record<string, string> = {
  alto: "Alto",
  medio: "Médio",
  baixo: "Baixo",
  treino: "Treino",
  sem_treino: "Sem treino",
  treino_costas_peito: "Treino de costas e peito",
  demais_dias: "Demais dias",
};

/**
 * Rótulos trocados nos próprios PDFs, conferidos à mão (spec 137): na D10 (alto/baixo) a refeição 2 diz "Dia Médio";
 * na D15B (médio/baixo) a refeição 3 ainda diz "dias de treino" (com arroz, = médio) e "dias sem treino" (= baixo).
 */
const DAY_TYPE_FIXES: Record<string, Record<string, string>> = {
  D10: { medio: "alto" },
  D15B: { treino: "medio", sem_treino: "baixo" },
};

const UNITS: Record<string, "G" | "ML" | "UNIT"> = { g: "G", ml: "ML", un: "UNIT" };

const EVENT_CATEGORIES: Record<string, EventInput["category"]> = {
  saude: "HEALTH",
  lesao: "INJURY",
  viagem: "TRAVEL",
  familia: "FAMILY",
  social: "SOCIAL",
};

const POSES: Record<string, PhotoFieldsInput["pose"]> = {
  frente: "FRONT",
  perfil_esquerda: "LEFT",
  costas: "BACK",
  perfil_direita: "RIGHT",
};

const str = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value : null);
const cut = (value: string | null, max: number) => (value && value.length > max ? `${value.slice(0, max - 1)}…` : value);

type PlanItem = { quantidade: number | null; unidade: string | null; alimento: string; alternativas: string[]; texto: string };
type PlanGroup = { tipo_dia: string; dias_no_ciclo: number | null; itens: PlanItem[] };
type PlanMeal = { numero: number; opcional?: boolean; grupos: PlanGroup[]; notas: string[] };

/** A estrutura do plano lido do PDF: tipos de dia (com os dias no ciclo mais citados), refeições e itens. */
function structureOf(plano: { refeicoes: PlanMeal[] } | null, fixes: Record<string, string> = {}): SavePlanInput["structure"] {
  if (!plano) {
    return undefined;
  }

  const typeOf = (key: string) => fixes[key] ?? key;

  const counts = new Map<string, Map<number, number>>();

  for (const meal of plano.refeicoes) {
    for (const group of meal.grupos) {
      if (group.tipo_dia === "todos") continue;
      const perType = counts.get(typeOf(group.tipo_dia)) ?? new Map<number, number>();
      if (group.dias_no_ciclo) perType.set(group.dias_no_ciclo, (perType.get(group.dias_no_ciclo) ?? 0) + 1);
      counts.set(typeOf(group.tipo_dia), perType);
    }
  }

  const dayTypes = [...counts].map(([key, days]) => ({
    key,
    label: DAY_LABELS[key] ?? key,
    daysPerCycle: [...days].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null,
  }));

  const meals = plano.refeicoes.map((meal) => ({
    name: meal.numero === 0 ? "Refeição opcional" : `Refeição ${meal.numero}`,
    optional: meal.numero === 0,
    notes: meal.notas.length > 0 ? meal.notas.join("\n") : null,
    items: meal.grupos.flatMap((group) =>
      group.itens.map((item) => ({
        dayType: group.tipo_dia === "todos" ? null : typeOf(group.tipo_dia),
        food: cut(item.alimento, 200)!,
        quantity: item.quantidade,
        unit: item.unidade ? (UNITS[item.unidade] ?? null) : null,
        alternatives: item.alternativas.length > 1 ? cut(item.alternativas.join(" | "), 500) : null,
        rawText: cut(item.texto, 500),
      })),
    ),
  }));

  return planStructureSchema.parse({ dayTypes, meals });
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const withoutMacros = args.includes("--sem-macros");
  const onlyMacros = args.includes("--so-macros");

  if (withoutMacros && onlyMacros) {
    throw new Error("Use --sem-macros ou --so-macros, não os dois.");
  }

  const [email, folder] = args.filter((arg) => !arg.startsWith("--"));

  if (!email || !folder) {
    console.error("Uso: pnpm diet:import <e-mail> <pasta 02-Organizado> [--apply] [--sem-macros | --so-macros]");
    process.exit(1);
  }

  const prisma = getPrismaClient();
  const user = await prisma?.user.findUnique({ where: { email: email.toLowerCase() }, select: { id: true } });

  if (!prisma || !user) {
    throw new Error("Conta não encontrada neste banco.");
  }

  const root = path.resolve(folder);
  const data = JSON.parse(await readFile(path.join(root, "dados", "dataset.json"), "utf8")) as Dataset;
  const id = (key: string) => stableId(user.id, key);

  const phases: PhaseInput[] = data.fases.map((phase) =>
    phaseSchema.parse({ id: id(`fase:${phase.id}`), name: phase.nome, kind: PHASE_KINDS[phase.chave], startDate: phase.data_inicio, endDate: phase.data_fim, notes: phase.descricao }),
  );

  const readRows = async <T>(name: string) => (withoutMacros ? [] : (JSON.parse(await readFile(path.join(root, "dados", name), "utf8").catch(() => "[]")) as T[]));
  const foodId = (name: string) => id(`alimento:${name}`);
  const foods = (await readRows<CatalogRow>("alimentos.json")).map((row) =>
    foodSchema.parse({
      id: foodId(row.nome),
      name: row.nome,
      source: row.fonte,
      sourceCode: row.codigo,
      sourceName: row.nome_na_fonte,
      kcal: row.kcal,
      proteinG: row.proteina_g,
      carbsG: row.carboidrato_g,
      fatG: row.gordura_g,
      gramsPerUnit: row.g_por_unidade,
      gramsPerMl: row.g_por_ml,
      notes: row.observacao,
      // O arquivo já é um cadastro conferido: pão integral e pão de milho são mesmo dois.
      distinct: true,
    }),
  );
  const compositions = new Map((await readRows<ItemRow>("macros_itens.json")).map((row) => [itemKey(row.alimento, row.quantidade, row.unidade), row]));
  const numbersOf = (food: string, quantity: number | null, unit: string | null) => {
    const row = compositions.get(itemKey(food, quantity, unit));
    if (!row) return null;
    return row.componentes.length > 0
      ? { foods: row.componentes.map((part) => ({ foodId: foodId(part.alimento), grams: part.gramas })), foodsNote: row.nota }
      : { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, referenceSource: "MANUAL" as const, referenceName: row.nota };
  };
  const withMacros = (structure: ReturnType<typeof structureOf>) =>
    structure && { ...structure, meals: structure.meals.map((meal) => ({ ...meal, items: meal.items.map((item) => ({ ...item, ...numbersOf(item.food, item.quantity, item.unit) })) })) };

  const plans: { input: SavePlanInput; pdf: string | null }[] = [];

  for (const diet of data.dietas) {
    const file = str(diet.arquivo);
    const textPath = file ? path.join(root, file.replace(/\.(pdf|txt)$/, ".texto.txt")) : null;
    const sourceText = textPath ? await readFile(textPath, "utf8").catch(() => null) : null;

    plans.push({
      input: savePlanSchema.parse({
        id: id(`dieta:${diet.id}`),
        label: diet.id,
        title: str(diet.titulo_pdf),
        kind: diet.tipo === "high_carb_pontual" ? "REFEED" : "PLAN",
        professional: PROFESSIONAL,
        receivedOn: diet.data_recebida,
        startDate: diet.data_inicio,
        endDate: diet.data_fim ?? null,
        dayStructure: cut(str(diet.estrutura_dias), 120),
        cycle: str(diet.ciclo),
        waterLiters: diet.agua_litros ?? null,
        notes: str(diet.observacoes),
        sourceText,
        structure: withMacros(structureOf(diet.plano as { refeicoes: PlanMeal[] } | null, DAY_TYPE_FIXES[diet.id as string])),
      }),
      pdf: file && file.endsWith(".pdf") ? path.join(root, file) : null,
    });
  }

  // As duas notas do relato: "Dieta 8 / Treinos 9" vira 8 e 9; uma nota só vale para a dieta.
  const grades = (entry: Record<string, unknown>) => {
    const text = str(entry.adesao_texto) ?? "";
    const diet = /dieta\D*(\d+(?:[.,]\d+)?)/i.exec(text);
    const training = /treinos?\D*(\d+(?:[.,]\d+)?)/i.exec(text);
    return {
      adherenceDiet: diet ? diet[1] : (entry.adesao_nota ?? null),
      adherenceTraining: training ? training[1] : null,
    };
  };

  const checkIns: CheckInInput[] = data.checkins.map((entry) => {
    const hunger = Object.fromEntries(
      (["geral", "treino", "sem_treino", "alto", "medio", "baixo"] as const)
        .map((key) => [key, entry[`fome_${key}`]] as const)
        .filter((pair) => typeof pair[1] === "number"),
    );
    const messages = str(entry.mensagens_nutri);
    const report = [str(entry.relato_original) ? `Relato:\n${entry.relato_original}` : null, messages ? `Mensagens do nutricionista no período:\n${messages}` : null]
      .filter(Boolean)
      .join("\n\n");

    return checkInSchema.parse({
      id: id(`checkin:${entry.id}`),
      date: entry.data,
      weightKg: entry.peso_kg ?? null,
      weightApprox: entry.peso_aproximado === true,
      ...grades(entry),
      adherenceNote: str(entry.explicacao_adesao),
      freeMeals: str(entry.refeicao_livre),
      hunger,
      digestion: str(entry.digestao),
      sleep: str(entry.sono),
      gut: str(entry.intestino),
      training: str(entry.treino),
      extra: str(entry.observacao_extra),
      report: cut(report || null, 20_000),
    });
  });

  // O retorno do profissional a cada check-in: vai para a dieta que ele passou depois; quando não passou dieta nova
  // (manteve a atual), vira um ajuste "Retorno do check-in" na dieta que estava valendo.
  const guidanceOf = (entry: Record<string, unknown>) => ({
    coachFeedback: str(entry.feedback_nutri_resumo),
    cardio: str(entry.aerobio),
    freeMealRule: str(entry.refeicao_livre_orientacao),
    nextCheckInOn: (entry.proximo_checkin as string | null) ?? null,
  });
  const feedbackAdjustments: AdjustmentInput[] = [];

  for (const entry of data.checkins) {
    const planKey = str(entry.dieta_resultante_id);
    const plan = plans.find((candidate) => candidate.input.label === planKey);
    if (!plan) continue;
    const guidance = guidanceOf(entry);

    if (plan.input.startDate > (entry.data as string) && !plan.input.coachFeedback) {
      Object.assign(plan.input, guidance);
      continue;
    }

    const lines = [
      guidance.coachFeedback,
      guidance.cardio ? `Aeróbio: ${guidance.cardio}` : null,
      guidance.freeMealRule ? `Refeição livre: ${guidance.freeMealRule}` : null,
      guidance.nextCheckInOn ? `Próximo check-in: ${guidance.nextCheckInOn.split("-").reverse().join("/")}` : null,
    ].filter(Boolean);

    if (lines.length > 0) {
      feedbackAdjustments.push(
        adjustmentSchema.parse({ id: id(`retorno:${entry.id}`), planId: plan.input.id, date: entry.data, kind: "Retorno do check-in", description: cut(lines.join("\n"), 2000) }),
      );
    }
  }

  const adjustments: AdjustmentInput[] = [
    ...data.ajustes_dieta.map((adjustment) =>
      adjustmentSchema.parse({ id: id(`ajuste:${adjustment.id}`), planId: id(`dieta:${adjustment.dieta_id}`), date: adjustment.data, kind: adjustment.tipo, description: adjustment.descricao }),
    ),
    ...feedbackAdjustments,
  ];

  const events: EventInput[] = data.eventos.map((event, index) =>
    eventSchema.parse({ id: id(`evento:${event.data}:${index}`), date: event.data, category: EVENT_CATEGORIES[event.categoria] ?? "OTHER", description: event.descricao }),
  );

  // Só as fotos principais de cada check-in (a cópia em baixa resolução fica de fora) e as extras ligadas a um.
  const photos = data.fotos
    .filter((photo) => photo.principal === true && str(photo.checkin_id) && (photo.categoria === "checkin" || photo.categoria === "extra"))
    .map((photo) => ({
      fields: photoFieldsSchema.parse({
        id: id(`foto:${photo.arquivo_original}`),
        checkInId: id(`checkin:${photo.checkin_id}`),
        takenOn: photo.data,
        pose: POSES[photo.pose as string] ?? "OTHER",
        fasted: typeof photo.em_jejum === "boolean" ? photo.em_jejum : null,
        notes: cut(str(photo.descricao), 500),
      }),
      file: path.join(root, photo.arquivo as string),
    }));

  const allItems = plans.flatMap((plan) => plan.input.structure?.meals.flatMap((meal) => meal.items) ?? []);
  const items = allItems.length;
  console.info(
    `Lido: ${phases.length} fases, ${plans.length} dietas (${items} itens, ${allItems.filter((item) => item.foods !== null || item.kcal !== null).length} com calorias, ${foods.length} alimentos no cadastro, ${plans.filter((plan) => plan.pdf).length} PDFs), ` +
      `${checkIns.length} check-ins, ${adjustments.length} ajustes, ${events.length} eventos, ${photos.length} fotos.`,
  );

  if (!apply) {
    console.info("Nada foi gravado. Rode de novo com --apply para gravar.");
    return;
  }

  const saveFoods = async () => {
    for (const food of foods) await saveFood(food);
  };

  if (onlyMacros) {
    await runAsUser(user.id, async () => {
      await saveFoods();

      for (const { input } of plans) {
        const current = await prisma.dietMealItem.findMany({ where: { planId: input.id, userId: user.id }, select: { id: true, food: true, quantity: true, unit: true } });
        const found = current.map((item) => ({ id: item.id, numbers: numbersOf(item.food, item.quantity?.toNumber() ?? null, item.unit) }));
        const missing = found.filter((item) => item.numbers === null).length;
        const ready = found.flatMap((item) => (item.numbers ? [{ id: item.id, ...item.numbers }] : []));
        if (ready.length > 0) await saveItemMacros(itemMacrosSchema.parse({ planId: input.id, items: ready }));
        console.info(`  ${input.label}: ${ready.length} itens${missing > 0 ? `, ${missing} sem par no arquivo` : ""}`);
      }
    });
    console.info("Cadastro e macros gravados.");
    return;
  }

  await runAsUser(user.id, async () => {
    await saveFoods();
    for (const phase of phases) await savePhase(phase);

    for (const plan of plans) {
      await savePlan(plan.input);
      if (plan.pdf) await attachPlanFile(plan.input.id, new Uint8Array(await readFile(plan.pdf)), path.basename(plan.pdf));
    }

    for (const checkIn of checkIns) await saveCheckIn(checkIn);
    for (const adjustment of adjustments) await saveAdjustment(adjustment);
    for (const event of events) await saveEvent(event);

    let done = 0;
    for (const photo of photos) {
      await savePhoto(photo.fields, new Uint8Array(await readFile(photo.file)));
      done += 1;
      if (done % 25 === 0) console.info(`  fotos: ${done} de ${photos.length}`);
    }
  });

  console.info("Gravado.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => getPrismaClient()?.$disconnect());

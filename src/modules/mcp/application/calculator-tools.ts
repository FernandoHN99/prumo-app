import { z } from "zod";

import { MAX_AMOUNT_CENTS } from "@/lib/money";
import { assertModuleAccess } from "@/modules/access/application/module-access";
import { computeHorizons, DEFAULT_FORM, parseForm, type FieldName, type FormState, type HorizonResult } from "@/modules/compensation/application/form-model";
import type { Breakdown } from "@/modules/compensation/domain/comparison";
import { calculateTargets, macroKcal, weeklyWeightChangeKg } from "@/modules/diet-calculator/domain/macros";
import {
  ACTIVITY_LEVELS,
  COEFFICIENT_LIMITS,
  DEFAULT_COEFFICIENTS,
  PROFILE_LIMITS,
  type ActivityKey,
  type Coefficients,
} from "@/modules/diet-calculator/domain/parameters";
import { cents as money } from "@/modules/mcp/application/investment-views";
import { ToolInputError, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner } from "@/modules/mcp/application/write-kit";

// As duas calculadoras do grupo Ferramentas (spec 148). Não leem nem gravam dados do usuário: tudo vem nos argumentos, e
// a conta é a das telas. Cada uma exige a própria área ligada. Argumento desconhecido é recusado, como na Projeção.

const bounded = ({ min, max }: { min: number; max: number }) => z.number().min(min).max(max);
const reais = z
  .number()
  .min(0)
  .max(MAX_AMOUNT_CENTS / 100)
  .refine((value) => Number(value.toFixed(2)) === value, "no máximo duas casas decimais, como na tela");

// ---------------------------------------------------------------- CLT × PJ

const cltPjInput = z.strictObject({
  partir_de: z.enum(["clt", "pj"]).describe("O lado conhecido; o outro é calculado."),
  valor: reais.positive().describe("Reais por mês: o salário CLT ou a nota do PJ, conforme 'partir_de'."),
  valor_e: z.enum(["bruto", "liquido"]).optional().describe("Padrão 'bruto' (salário bruto, ou a nota cheia). No PJ, 'liquido' é a média mensal depois de impostos e custos."),
  contar: z.enum(["todos_os_direitos", "so_o_que_recebo"]).optional().describe("'todos_os_direitos' (padrão): férias proporcionais e o saldo inteiro do FGTS. 'so_o_que_recebo': só o que já entrou na conta. O 13º entra nos dois."),
  prazo_curto_meses: z.number().int().min(1).max(11).optional().describe("O primeiro dos três prazos (padrão 6); os outros são 1 ano e 5 anos."),
  clt: z
    .strictObject({
      dependentes: z.number().int().min(0).max(20).optional(),
      va_vr: reais.optional().describe("Por mês."),
      plano_de_saude: reais.optional().describe("Valor do benefício por mês."),
      outros_beneficios: reais.optional().describe("Por mês."),
      desconto_plano_de_saude: reais.optional().describe("Descontado do salário por mês."),
      bonus_anual_liquido: reais.optional(),
      reajuste_anual_pct: bounded({ min: 0, max: 50 }).optional(),
    })
    .optional(),
  pj: z
    .strictObject({
      va_vr: reais.optional().describe("Por mês."),
      plano_de_saude: reais.optional().describe("Pago pelo contratante, por mês."),
      outros_beneficios: reais.optional().describe("Por mês."),
      bonus_anual_liquido: reais.optional(),
      reajuste_anual_pct: bounded({ min: 0, max: 50 }).optional(),
      notas_extras_por_ano: bounded({ min: 0, max: 3 }).optional().describe("Como um 13º: 1 é uma nota a mais por ano."),
      dias_de_descanso_pagos: z.number().int().min(0).max(30).optional(),
    })
    .optional(),
  premissas: z
    .strictObject({
      aliquota_livre_pct: bounded({ min: 0, max: 40 }).optional().describe("Sem ela, o Simples Nacional."),
      pro_labore: reais.optional().describe("Fixo por mês. Sem ele, automático."),
      custos_fixos: reais.optional().describe("Contador e outros, por mês (padrão 400)."),
      dias_de_ferias_por_ano: z.number().int().min(0).max(30).optional().describe("Padrão 30."),
      rendimento_do_fgts_pct: bounded({ min: 0, max: 30 }).optional().describe("Por ano."),
      saque_aniversario: z.boolean().optional().describe("Padrão true."),
    })
    .optional(),
});
type CltPjArgs = z.infer<typeof cltPjInput>;

/** Os argumentos no formato do formulário da tela, que é quem valida e converte. */
export function cltPjForm(args: CltPjArgs): FormState {
  const amount = (value: number | undefined, fallback = "") => (value === undefined ? fallback : value.toFixed(2).replace(".", ","));
  const number = (value: number | undefined, fallback = "") => (value === undefined ? fallback : String(value));
  const { clt = {}, pj = {}, premissas = {} } = args;
  const fromClt = args.partir_de === "clt";
  const basis = args.valor_e === "liquido" ? "net" : "gross";

  return {
    ...DEFAULT_FORM,
    origin: args.partir_de,
    cltBasis: fromClt ? basis : DEFAULT_FORM.cltBasis,
    pjBasis: fromClt ? DEFAULT_FORM.pjBasis : basis,
    cltAmount: fromClt ? amount(args.valor) : "",
    pjInvoice: fromClt ? "" : amount(args.valor),
    dependents: number(clt.dependentes, DEFAULT_FORM.dependents),
    cltMeal: amount(clt.va_vr),
    cltHealth: amount(clt.plano_de_saude),
    cltOther: amount(clt.outros_beneficios),
    cltDiscount: amount(clt.desconto_plano_de_saude),
    cltBonus: amount(clt.bonus_anual_liquido),
    cltRaise: number(clt.reajuste_anual_pct),
    pjMeal: amount(pj.va_vr),
    pjHealth: amount(pj.plano_de_saude),
    pjOther: amount(pj.outros_beneficios),
    pjBonus: amount(pj.bonus_anual_liquido),
    pjRaise: number(pj.reajuste_anual_pct),
    pjExtra: number(pj.notas_extras_por_ano),
    pjPaidDays: number(pj.dias_de_descanso_pagos),
    regime: premissas.aliquota_livre_pct === undefined ? "simples" : "flat",
    flatRate: number(premissas.aliquota_livre_pct, DEFAULT_FORM.flatRate),
    proLabore: premissas.pro_labore === undefined ? "auto" : "fixed",
    proLaboreAmount: amount(premissas.pro_labore),
    fixedCosts: amount(premissas.custos_fixos, DEFAULT_FORM.fixedCosts),
    daysOff: number(premissas.dias_de_ferias_por_ano, DEFAULT_FORM.daysOff),
    fgtsReturn: number(premissas.rendimento_do_fgts_pct, DEFAULT_FORM.fgtsReturn),
    fgtsBirthday: premissas.saque_aniversario === false ? "no" : "yes",
    shortMonths: number(args.prazo_curto_meses, DEFAULT_FORM.shortMonths),
  };
}

const FIELD_ARGUMENTS: Partial<Record<FieldName, string>> = {
  cltAmount: "valor",
  pjInvoice: "valor",
  cltRaise: "clt.reajuste_anual_pct",
  pjRaise: "pj.reajuste_anual_pct",
  pjExtra: "pj.notas_extras_por_ano",
  flatRate: "premissas.aliquota_livre_pct",
  fgtsReturn: "premissas.rendimento_do_fgts_pct",
};

const breakdownForMcp = (side: Breakdown) => ({
  salario_ou_nota_liquidos: money(side.salary),
  decimo_terceiro: money(side.thirteenth),
  ferias_pagas: money(side.vacation),
  terco_de_ferias: money(side.vacationThird),
  va_vr: money(side.mealVoucher),
  plano_de_saude: money(side.healthPlan),
  outros_beneficios: money(side.other),
  bonus: money(side.bonus),
  fgts: money(side.fgts),
  total: money(side.total),
});

function horizonForMcp(result: HorizonResult, from: CltPjArgs["partir_de"]) {
  if (!result.ok) {
    return {
      mensagem:
        result.reason === "above-limit"
          ? "Sem equivalente dentro do limite da calculadora."
          : from === "clt"
            ? "Os benefícios do PJ sozinhos já passam do valor da CLT: qualquer nota empata."
            : "Os benefícios da CLT sozinhos já passam do valor do PJ: qualquer salário empata.",
    };
  }

  const warnings = [
    ...(result.pj.exceedsSimplesLimit ? ["A receita do PJ passa do limite em que o Simples vale: esta conta não vale. Use premissas.aliquota_livre_pct."] : []),
    ...(result.pj.mayOweMinimumTax || result.clt.mayOweMinimumTax ? ["Renda anual acima de R$ 600 mil: pode haver imposto mínimo (IRPFM), que esta conta não considera."] : []),
  ];

  return {
    ...(result.kind === "invoice"
      ? { nota_pj_equivalente_por_mes: money(result.equivalent), liquido_pj_por_mes: money(result.monthlyCash) }
      : { salario_clt_bruto_equivalente: money(result.equivalent), liquido_clt_por_mes: money(result.net) }),
    clt_no_prazo: breakdownForMcp(result.clt),
    pj_no_prazo: breakdownForMcp(result.pj),
    ...(warnings.length > 0 ? { avisos: warnings } : {}),
  };
}

const cltPj: ToolDefinition = {
  name: "calcular_clt_pj",
  title: "Calculadora CLT × PJ",
  description:
    "A mesma conta da calculadora CLT × PJ: a partir de um lado, quanto o outro precisa pagar para empatar, em três prazos (o curto, 1 ano e 5 anos), com o que cada lado soma no período. É uma estimativa com as tabelas de INSS, IR e Simples do app; não é orientação contábil. Só calcula: nada é lido da conta do usuário nem gravado. Pergunte os valores que ele não disse; o que ficar de fora vale zero ou o padrão da tela. Dinheiro em reais entra como número e volta como texto com duas casas. Exige a área CLT × PJ.",
  schema: cltPjInput,
  async run(args: CltPjArgs, context) {
    await asOwner(context, () => assertModuleAccess("CLT_PJ"));
    const parsed = parseForm(cltPjForm(args));

    if (parsed.kind !== "ready") {
      const fields = parsed.kind === "invalid" ? [...new Set(parsed.fields.map((field) => FIELD_ARGUMENTS[field] ?? field))] : ["valor"];
      throw new ToolInputError(`Não dá para calcular com estes valores. Revise: ${fields.join(", ")}.`);
    }

    const { assumptions, clt, pjInvoice } = parsed.inputs;

    return {
      payload: {
        partir_de: args.partir_de,
        contar: args.contar ?? "todos_os_direitos",
        // O valor de partida em bruto, também quando veio em líquido.
        ...(args.partir_de === "clt" ? { salario_clt_bruto: money(clt.gross) } : { nota_pj_por_mes: money(pjInvoice) }),
        premissas: {
          imposto_do_pj: assumptions.company.regime.kind === "flat" ? `alíquota livre de ${args.premissas?.aliquota_livre_pct}%` : "Simples Nacional",
          pro_labore: assumptions.company.proLabore.kind === "fixed" ? money(assumptions.company.proLabore.monthly) : "automático",
          custos_fixos: money(assumptions.company.fixedCostsMonthly),
          dias_de_ferias_por_ano: assumptions.vacationDaysOff,
          rendimento_do_fgts_pct: Number((assumptions.fgtsAnnualReturn * 100).toFixed(2)),
          saque_aniversario: assumptions.fgtsBirthday,
        },
        prazos: computeHorizons(parsed.inputs, args.contar === "so_o_que_recebo" ? "pocket" : "rights").map((horizon) => ({
          meses: horizon.months,
          ...horizonForMcp(horizon.result, args.partir_de),
        })),
      },
    };
  },
};

// ---------------------------------------------------------------- Dieta

const ACTIVITIES = ["sedentary", "light", "moderate", "intense", "extreme"] as const satisfies readonly ActivityKey[];
const coefficient = (key: keyof Coefficients, text: string) => bounded(COEFFICIENT_LIMITS[key]).optional().describe(`${text} (padrão ${DEFAULT_COEFFICIENTS[key]}).`);

const dietInput = z.strictObject({
  sexo: z.enum(["masculino", "feminino"]),
  idade: bounded(PROFILE_LIMITS.age).int(),
  peso_kg: bounded(PROFILE_LIMITS.weightKg).refine((value) => /^\d+(\.\d)?$/.test(String(value)), "no máximo uma casa decimal, como na tela"),
  altura_cm: bounded(PROFILE_LIMITS.heightCm),
  atividade: z.enum(ACTIVITIES).describe(ACTIVITY_LEVELS.map((level) => `${level.key}: ${level.label} (${level.hint})`).join("; ") + "."),
  objetivo: z.enum(["perder", "manter", "ganhar"]),
  ajustes: z
    .strictObject({
      proteina_perder: coefficient("proteinLoss", "Proteína em g por kg para perder"),
      proteina_manter: coefficient("proteinMaintain", "Proteína em g por kg para manter"),
      proteina_ganhar: coefficient("proteinGain", "Proteína em g por kg para ganhar"),
      gordura_masculino: coefficient("fatMale", "Gordura em g por kg, homens"),
      gordura_feminino: coefficient("fatFemale", "Gordura em g por kg, mulheres"),
      deficit_pct: coefficient("deficitPercent", "Quanto cortar do gasto para perder, em %"),
      superavit_kcal: coefficient("surplusKcal", "Quanto somar ao gasto para ganhar, em kcal"),
    })
    .optional(),
});

const dietTargets: ToolDefinition = {
  name: "calcular_dieta",
  title: "Calculadora de dieta",
  description:
    "A mesma conta da Calculadora de dieta: taxa metabólica basal (Mifflin–St Jeor), gasto diário pelo nível de atividade, meta de calorias pelo objetivo e os gramas de proteína, gordura e carboidrato, com a variação de peso estimada por semana. É uma estimativa, não uma prescrição. Só calcula: nada é lido da Dieta do usuário nem gravado. Pergunte os dados que ele não disse. Exige a área Calculadora de dieta.",
  schema: dietInput,
  sensitive: true,
  async run(args: z.infer<typeof dietInput>, context) {
    await asOwner(context, () => assertModuleAccess("DIET_CALCULATOR"));
    const changes = args.ajustes ?? {};
    const coefficients: Coefficients = {
      proteinLoss: changes.proteina_perder ?? DEFAULT_COEFFICIENTS.proteinLoss,
      proteinMaintain: changes.proteina_manter ?? DEFAULT_COEFFICIENTS.proteinMaintain,
      proteinGain: changes.proteina_ganhar ?? DEFAULT_COEFFICIENTS.proteinGain,
      fatMale: changes.gordura_masculino ?? DEFAULT_COEFFICIENTS.fatMale,
      fatFemale: changes.gordura_feminino ?? DEFAULT_COEFFICIENTS.fatFemale,
      deficitPercent: changes.deficit_pct ?? DEFAULT_COEFFICIENTS.deficitPercent,
      surplusKcal: changes.superavit_kcal ?? DEFAULT_COEFFICIENTS.surplusKcal,
    };
    const goals = { perder: "loss", manter: "maintain", ganhar: "gain" } as const;
    const targets = calculateTargets(
      {
        sex: args.sexo === "masculino" ? "male" : "female",
        age: args.idade,
        weightKg: args.peso_kg,
        heightCm: args.altura_cm,
        activity: args.atividade,
        goal: goals[args.objetivo],
      },
      coefficients,
    );

    if (!targets.ok) {
      throw new ToolInputError(`A proteína e a gordura somam ${targets.proteinFatKcal} kcal e passam da meta de ${targets.goalKcal} kcal. Diminua os g por kg em 'ajustes'.`);
    }

    return {
      payload: {
        taxa_metabolica_basal_kcal: targets.bmr,
        gasto_diario_kcal: targets.tdee,
        meta_kcal: targets.goalKcal,
        macros: { proteina_g: targets.macros.protein, gordura_g: targets.macros.fat, carboidrato_g: targets.macros.carbs, soma_kcal: macroKcal(targets.macros) },
        variacao_de_peso_estimada_kg_por_semana: weeklyWeightChangeKg(targets.goalKcal, targets.tdee),
      },
    };
  },
};

export const CALCULATOR_TOOLS: readonly ToolDefinition[] = [cltPj, dietTargets];

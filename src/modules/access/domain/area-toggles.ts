import type { AppModule } from "@/generated/prisma/enums";

// As áreas que o usuário liga e desliga na Configuração (spec 121): o texto de cada interruptor e o que
// uma conta nova já traz ligado. O servidor confere a concessão em cada página, ação e rota; aqui só há
// o catálogo da tela. Horas extras acompanha Renda, e a Previdência é uma tela de Investimentos.

export type AreaToggle = {
  module: AppModule;
  label: string;
  /** O grupo do menu onde a área aparece. */
  group: string;
  description: string;
  /** A área em que esta aparece: com ela desligada, o interruptor não tem efeito e fica desabilitado. */
  requires?: AppModule;
};

export const AREA_TOGGLES: readonly AreaToggle[] = [
  {
    module: "INVESTMENTS",
    label: "Investimentos",
    group: "Finanças",
    description: "Carteira mês a mês, posições, cotações e metas de alocação.",
  },
  {
    module: "PENSION",
    label: "Previdência",
    group: "Finanças",
    description: "Limite de 12% do PGBL por ano-base, a partir dos holerites e dos aportes. Aparece dentro de Investimentos.",
    requires: "INVESTMENTS",
  },
  {
    module: "INCOME",
    label: "Renda",
    group: "Finanças",
    description: "Entradas e saídas do mês, holerites em PDF e controle de horas extras.",
  },
  {
    module: "FAMILY_EXPENSES",
    label: "Gastos familiares",
    group: "Finanças",
    description: "Acerto de contas com pessoas da família: lançamentos, parcelas e saldo. Com Renda ligada, aparece dentro dela no menu.",
  },
  {
    module: "HEALTH",
    label: "Remédios",
    group: "Saúde",
    description: "Registro de doses de cada remédio, com histórico e gráfico por mês.",
  },
  {
    module: "DIET",
    label: "Dieta",
    group: "Saúde",
    description: "Dietas com calorias e macros, check-ins com peso, fotos de evolução, fases e eventos.",
  },
  {
    module: "TRAINING",
    label: "Treinos",
    group: "Saúde",
    description: "Gasto de calorias por dia e treinos, vindos do relógio Garmin, para comparar com a dieta.",
  },
  {
    module: "RECOVERY",
    label: "Recuperação",
    group: "Saúde",
    description: "Sono, HRV, frequência em repouso, Body Battery e estresse, vindos do relógio Garmin.",
  },
  {
    module: "CLT_PJ",
    label: "CLT × PJ",
    group: "Ferramentas",
    description: "Calculadora que compara propostas CLT e PJ. Não guarda dados.",
  },
  {
    module: "DIET_CALCULATOR",
    label: "Calculadora de dieta",
    group: "Ferramentas",
    description: "Calcula a meta diária de calorias e a divide em proteína, gordura e carboidrato. Não guarda dados.",
  },
];

export const AREA_MODULES_ALL: readonly AppModule[] = AREA_TOGGLES.map((toggle) => toggle.module);

/** Uma conta nova nasce com Investimentos e as ferramentas, que não guardam dados (spec 135). O resto o usuário liga. */
export const DEFAULT_MODULES: readonly AppModule[] = ["INVESTMENTS", "CLT_PJ", "DIET_CALCULATOR"];

export function isAreaModule(value: string): value is AppModule {
  return (AREA_MODULES_ALL as readonly string[]).includes(value);
}

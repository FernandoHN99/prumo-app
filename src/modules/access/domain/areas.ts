import type { AppModule } from "@/generated/prisma/enums";

// Áreas do aplicativo (specs 081, 110 e 121), agrupadas por assunto. Cada área tem uma ou mais telas, e a
// barra lateral mostra as telas da área aberta. Todas as áreas são opcionais: o usuário liga cada uma na
// Configuração (`module_grants`), e o servidor confere a concessão em cada página, ação e rota. A
// Previdência é uma tela de Investimentos com concessão própria.

export type AreaKey = "investments" | "income" | "medications" | "diet" | "training" | "recovery" | "clt-pj" | "diet-calculator";

export type PageKey =
  | "overview"
  | "positions"
  | "pension"
  | "projection"
  | "family-expenses"
  | "income"
  | "overtime"
  | "medications"
  | "diet-overview"
  | "diet-checkins"
  | "diet-compare"
  | "training-overview"
  | "training-list"
  | "recovery"
  | "clt-pj"
  | "diet-calculator"
  | "settings";

/** Cookie da barra lateral recolhida, lido no servidor para não piscar. */
export const SIDEBAR_COOKIE = "areas-sidebar";
/** As áreas que o usuário abriu ou fechou na barra: `investments:1,income:0` (spec 129). */
export const AREA_CHOICES_COOKIE = "areas-open";

export type AppPage = {
  key: PageKey;
  label: string;
  href: string;
  /** Concessão exigida só por esta tela; nula quando vale a da área. */
  module: AppModule | null;
};

export type AppArea = {
  key: AreaKey;
  label: string;
  group: string;
  /** A concessão que o usuário liga na Configuração (spec 121); nula quando cada tela tem a sua. */
  module: AppModule | null;
  /** A primeira tela é a de entrada: clicar na área leva a ela. */
  pages: readonly AppPage[];
};

export const APP_AREAS: readonly AppArea[] = [
  {
    key: "investments",
    label: "Investimentos",
    group: "Finanças",
    module: "INVESTMENTS",
    pages: [
      { key: "overview", label: "Visão geral", href: "/", module: null },
      { key: "positions", label: "Posições", href: "/posicoes", module: null },
      { key: "projection", label: "Projeção", href: "/projecao", module: null },
      { key: "pension", label: "Previdência", href: "/previdencia", module: "PENSION" },
    ],
  },
  // Renda (spec 129): o grupo do menu reúne telas de duas concessões; cada uma confere a sua.
  {
    key: "income",
    label: "Renda",
    group: "Finanças",
    module: null,
    pages: [
      { key: "income", label: "Entradas e saídas", href: "/recebimentos", module: "INCOME" },
      { key: "overtime", label: "Horas extras", href: "/recebimentos/horas-extras", module: "INCOME" },
      { key: "family-expenses", label: "Gastos familiares", href: "/gastos-familiares", module: "FAMILY_EXPENSES" },
    ],
  },
  // Saúde (spec 120): dados pessoais de saúde.
  {
    key: "medications",
    label: "Remédios",
    group: "Saúde",
    module: "HEALTH",
    pages: [{ key: "medications", label: "Remédios", href: "/remedios", module: null }],
  },
  // Saúde: Dieta (spec 137): o check-in é o pai (período até o próximo), com as dietas, as fotos e os eventos.
  {
    key: "diet",
    label: "Dieta",
    group: "Saúde",
    module: "DIET",
    pages: [
      { key: "diet-overview", label: "Visão geral", href: "/dieta", module: null },
      { key: "diet-checkins", label: "Check-ins", href: "/dieta/check-ins", module: null },
      { key: "diet-compare", label: "Comparação", href: "/dieta/comparacao", module: null },
    ],
  },
  // Saúde: Treinos (spec 144): o gasto e os treinos que vêm da Garmin.
  {
    key: "training",
    label: "Treinos",
    group: "Saúde",
    module: "TRAINING",
    pages: [
      { key: "training-overview", label: "Visão geral", href: "/treinos", module: null },
      { key: "training-list", label: "Treinos", href: "/treinos/lista", module: null },
    ],
  },
  // Saúde: Recuperação (spec 147): sono, HRV, repouso, Body Battery e estresse que vêm da Garmin.
  {
    key: "recovery",
    label: "Recuperação",
    group: "Saúde",
    module: "RECOVERY",
    pages: [{ key: "recovery", label: "Recuperação", href: "/recuperacao", module: null }],
  },
  // Ferramentas (spec 114): calculadoras que não guardam os dados de uma área. Opcional como as demais (spec 121).
  {
    key: "clt-pj",
    label: "CLT × PJ",
    group: "Ferramentas",
    module: "CLT_PJ",
    pages: [{ key: "clt-pj", label: "CLT × PJ", href: "/clt-pj", module: null }],
  },
  // Calculadora de dieta (spec 135): a rota fica fora de `/dieta`, que é da futura aba de Saúde.
  {
    key: "diet-calculator",
    label: "Calculadora de dieta",
    group: "Ferramentas",
    module: "DIET_CALCULATOR",
    pages: [{ key: "diet-calculator", label: "Calculadora de dieta", href: "/calculadora-dieta", module: null }],
  },
];

/** Configuração da carteira: item do rodapé da barra, fora dos grupos. */
export const SETTINGS_PAGE: AppPage = { key: "settings", label: "Configuração", href: "/configuracao", module: null };

/** Para onde `/` leva quem não tem Investimentos: a primeira tela da primeira área ligada, ou a Configuração (spec 121). */
export function homeHref(modules: readonly AppModule[]): string {
  return areasFor(modules)[0]?.pages[0]?.href ?? SETTINGS_PAGE.href;
}

/** As áreas e telas que o usuário pode abrir, na ordem do menu. */
export function areasFor(modules: readonly AppModule[]): AppArea[] {
  const allowed = (module: AppModule | null) => module === null || modules.includes(module);

  return APP_AREAS.filter((area) => allowed(area.module))
    .map((area) => ({ ...area, pages: area.pages.filter((page) => allowed(page.module)) }))
    .filter((area) => area.pages.length > 0);
}

/** Sem escolha gravada, a área fica aberta só quando a tela atual é dela. */
export function parseAreaChoices(value: string | undefined): ReadonlyMap<string, boolean> {
  return new Map(
    (value ?? "")
      .split(",")
      .map((item) => item.split(":"))
      .filter(([key, open]) => key && (open === "0" || open === "1"))
      .map(([key, open]) => [key, open === "1"]),
  );
}

export function serializeAreaChoices(choices: ReadonlyMap<string, boolean>) {
  return [...choices].map(([key, open]) => `${key}:${open ? 1 : 0}`).join(",");
}

/** A área que contém a tela; a Configuração e telas fora das concessões não têm. */
export function areaOfPage(areas: readonly AppArea[], page: PageKey) {
  return areas.find((area) => area.pages.some((candidate) => candidate.key === page));
}

/** A tela e a área dela no catálogo inteiro, para a trilha do topo; a Configuração não tem área. */
export function findPage(key: PageKey): { area: AppArea | undefined; page: AppPage } {
  const area = APP_AREAS.find((candidate) => candidate.pages.some((page) => page.key === key));
  const page = area?.pages.find((candidate) => candidate.key === key) ?? SETTINGS_PAGE;

  return { area, page };
}

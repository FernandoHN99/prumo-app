import { formatDateShort, type DateOnly } from "@/modules/diet/domain/dates";

// Formatos e rótulos das telas da Dieta (spec 137). Só funções puras: componente cliente pode importar.

const kg = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export const formatKg = (value: number) => `${kg.format(value)} kg`;
export const formatKcal = (value: number) => `${whole.format(value)} kcal`;
export const formatGrams = (value: number) => `${whole.format(value)} g`;
export const formatNumber = (value: number) => whole.format(value);
export const formatOneDecimal = (value: number) => oneDecimal.format(value);

/** "+1,2 kg" / "−0,8 kg": o sinal sempre visível (o usuário é daltônico, a cor não basta). */
export function formatSignedKg(value: number) {
  const sign = value > 0.0001 ? "+" : value < -0.0001 ? "−" : "";
  return `${sign}${kg.format(Math.abs(value))} kg`;
}

export function formatSignedGrams(value: number) {
  const rounded = Math.round(value);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${whole.format(Math.abs(rounded))} g/dia`;
}

/** A diferença dos números como aparecem (já arredondados): 38 g contra 38 g é "igual". */
export function formatDiff(a: number | null | undefined, b: number | null | undefined, unit: string) {
  if (a == null || b == null) return null;
  const diff = Math.round(b) - Math.round(a);
  return diff === 0 ? "igual" : `${diff > 0 ? "+" : "−"}${formatNumber(Math.abs(diff))}${unit}`;
}

/** O check-in pelo número, que é como o usuário se refere a ele, e a data. */
export const checkInName = (number: number, date: DateOnly) => `#${number} · ${formatDateShort(date)}`;

export function formatPeriod(start: DateOnly, end: DateOnly | null) {
  return end === null ? `desde ${formatDateShort(start)}` : start === end ? formatDateShort(start) : `${formatDateShort(start)} a ${formatDateShort(end)}`;
}

export const PHASE_KIND_LABELS = {
  BULKING: "Bulking",
  CUTTING: "Cutting",
  MAINTENANCE: "Manutenção",
  RECOMPOSITION: "Recomposição",
  TRANSITION: "Transição",
} as const;

/** Para colunas estreitas no celular. */
export const PHASE_KIND_SHORT = { ...PHASE_KIND_LABELS, RECOMPOSITION: "Recomp." } as const;

// Paleta Okabe-Ito (spec 038), distinguível com daltonismo; nas faixas do gráfico vai bem transparente e sempre
// com o nome escrito em cima.
export const PHASE_KIND_COLORS = {
  BULKING: "#56b4e9",
  CUTTING: "#e69f00",
  MAINTENANCE: "#cc79a7",
  RECOMPOSITION: "#009e73",
  TRANSITION: "#bbbbbb",
} as const;

export const MACRO_COLORS = { protein: "#56b4e9", carbs: "#e69f00", fat: "#cc79a7" } as const;

export const EVENT_CATEGORY_LABELS: Record<string, string> = {
  HEALTH: "Saúde",
  INJURY: "Lesão",
  TRAVEL: "Viagem",
  FAMILY: "Família",
  SOCIAL: "Social",
  OTHER: "Outro",
};

export const POSE_LABELS = { FRONT: "Frente", LEFT: "Perfil (esquerda)", BACK: "Costas", RIGHT: "Perfil (direita)", OTHER: "Outra" } as const;
export const POSE_ORDER = ["FRONT", "LEFT", "BACK", "RIGHT", "OTHER"] as const;

export const SOURCE_LABELS: Record<string, string> = {
  TACO: "TACO",
  TBCA: "TBCA",
  USDA: "USDA",
  OPEN_FOOD_FACTS: "Open Food Facts",
  LABEL: "Rótulo",
  PROFESSIONAL: "Profissional",
  MANUAL: "Manual",
};

export const UNIT_LABELS = { G: "g", ML: "ml", UNIT: "un" } as const;

export function formatQuantity(quantity: number | null, unit: "G" | "ML" | "UNIT" | null) {
  if (quantity === null) return "";
  return unit === "UNIT" || unit === null ? oneDecimal.format(quantity) : `${oneDecimal.format(quantity)} ${UNIT_LABELS[unit]}`;
}

export const HUNGER_LABELS: Record<string, string> = {
  geral: "Geral",
  treino: "Dia de treino",
  sem_treino: "Dia sem treino",
  alto: "Dia alto",
  medio: "Dia médio",
  baixo: "Dia baixo",
};

/** A versão troca o endereço quando o arquivo muda: sem ela, o navegador manteria na tela a imagem antiga. */
export const photoUrl = (photo: { id: string; version: number }) => `/api/dieta/fotos/${photo.id}?v=${photo.version}`;
export const planFileUrl = (id: string) => `/api/dieta/planos/${id}/arquivo`;

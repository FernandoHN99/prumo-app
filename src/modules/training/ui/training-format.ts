import type { TrainingCategory } from "@/modules/training/domain/training";

// Formatos e cores de Treinos (spec 144). Paleta Okabe-Ito, sempre com o nome escrito: nada depende só de cor.

export const CATEGORY_COLORS: Record<TrainingCategory, string> = {
  STRENGTH: "#56b4e9",
  CARDIO: "#e69f00",
  MOBILITY: "#cc79a7",
  OTHER: "#bbbbbb",
};

/** As zonas cardíacas: um tom só, mais forte a cada zona. */
export const ZONE_COLORS: readonly string[] = [28, 46, 64, 82, 100].map((strength) => `color-mix(in oklab, var(--primary) ${strength}%, var(--card))`);

const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export const formatInteger = (value: number) => integer.format(value);
export const formatOneDecimal = (value: number) => oneDecimal.format(value);
export const formatKcal = (value: number) => `${integer.format(value)} kcal`;
export const formatSignedKcal = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${integer.format(Math.abs(value))} kcal`;
export const formatKm = (meters: number) => `${oneDecimal.format(meters / 1000)} km`;

/** "45 min" ou "1h05". */
export function formatDuration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

/** "14/12". */
export const formatDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
/** "14/12/26". */
export const formatDate = (date: string) => `${formatDay(date)}/${date.slice(2, 4)}`;

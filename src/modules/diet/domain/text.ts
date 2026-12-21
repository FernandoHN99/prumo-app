// Textos da Dieta (spec 137): limpeza dos campos livres e o rótulo da dieta único sem caixa e acento.

export const LIMITS = {
  label: 30,
  title: 120,
  professional: 120,
  dayStructure: 120,
  cycle: 500,
  notes: 4000,
  sourceText: 100_000,
  dayTypeLabel: 40,
  mealName: 60,
  mealNotes: 1000,
  food: 200,
  alternatives: 500,
  rawText: 500,
  referenceName: 200,
  foodName: 120,
  foodSourceName: 160,
  foodSourceCode: 40,
  foodNotes: 500,
  foodsNote: 80,
  adjustmentKind: 40,
  adjustmentDescription: 2000,
  phaseName: 60,
  phaseNotes: 2000,
  eventDescription: 280,
  checkInText: 4000,
  report: 20_000,
  photoNotes: 500,
} as const;

export function cleanText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim();
}

export function cleanLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function normalizeLabel(value: string): string {
  return cleanLine(value)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

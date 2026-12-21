// Doses de remédio (spec 120) em milésimos inteiros da unidade: somas e comparações exatas, sem ponto
// flutuante, e o mesmo número na tela, no servidor e no MCP. O banco guarda DECIMAL(9,3), com CHECK
// de 0 a 99999. 0,25 mg é 250; 1,5 mg é 1500.

export type Milli = number;

/** As mesmas unidades do enum `DoseUnit` do Prisma; o domínio não depende do cliente gerado. */
export const DOSE_UNITS = ["MG", "MCG", "G", "ML", "DROPS", "UNITS"] as const;
export type DoseUnit = (typeof DOSE_UNITS)[number];

/** Abreviação na tela: "0,25 mg". */
export const DOSE_UNIT_LABELS: Record<DoseUnit, string> = {
  MG: "mg",
  MCG: "mcg",
  G: "g",
  ML: "ml",
  DROPS: "gotas",
  UNITS: "un",
};

/** Nome por extenso, para a lista de escolha da unidade. */
export const DOSE_UNIT_NAMES: Record<DoseUnit, string> = {
  MG: "mg (miligramas)",
  MCG: "mcg (microgramas)",
  G: "g (gramas)",
  ML: "ml (mililitros)",
  DROPS: "gotas",
  UNITS: "unidades (comprimidos, cápsulas)",
};

/** O maior valor aceito: 99.999 (o CHECK do banco). */
export const MAX_DOSE_MILLI: Milli = 99_999_000;

export function isDoseUnit(value: string): value is DoseUnit {
  return (DOSE_UNITS as readonly string[]).includes(value);
}

/**
 * Milésimos de uma dose digitada: "0,25", "0.25", "1,5", "2". Vírgula e ponto são decimais (dose
 * não tem separador de milhar), até três casas. Recusa sinal, texto, vazio e mais de três casas.
 */
export function parseDoseInput(text: string): Milli | null {
  const match = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(text.trim().replace(/\s/g, ""));

  if (!match) {
    return null;
  }

  const milli = Number(match[1]) * 1000 + Number((match[2] ?? "").padEnd(3, "0"));
  return Number.isSafeInteger(milli) ? milli : null;
}

/** A dose é válida para gravar: positiva e até o máximo do banco. */
export function isValidDose(milli: Milli | null): milli is Milli {
  return milli !== null && Number.isInteger(milli) && milli > 0 && milli <= MAX_DOSE_MILLI;
}

/** Texto decimal do banco e do MCP: 250 → "0.250". */
export function milliToDecimal(milli: Milli): string {
  const whole = Math.trunc(milli / 1000);
  return `${whole}.${String(milli % 1000).padStart(3, "0")}`;
}

/** Milésimos de um decimal do banco, do backup ou do MCP ("0.25", "0.250", "10"). */
export function decimalToMilli(value: { toString(): string } | string): Milli {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.toString().trim());

  if (!match) {
    throw new Error(`Dose inválida: ${value.toString()}`);
  }

  return Number(match[1]) * 1000 + Number((match[2] ?? "").slice(0, 3).padEnd(3, "0"));
}

/** O número como se digita no campo: 250 → "0,25", 1500 → "1,5", 2000 → "2" (sem milhar). */
export function formatDoseInput(milli: Milli): string {
  const whole = Math.trunc(milli / 1000);
  const fraction = String(milli % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");

  return fraction ? `${whole},${fraction}` : String(whole);
}

/** O número na tela, com o ponto de milhar: 1250500 → "1.250,5". Não depende da localidade do motor. */
export function formatDoseNumber(milli: Milli): string {
  const [whole, fraction] = formatDoseInput(milli).split(",");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  return fraction ? `${grouped},${fraction}` : grouped;
}

/** "0,25 mg", "10 gotas", "2 un". */
export function formatDose(milli: Milli, unit: DoseUnit): string {
  return `${formatDoseNumber(milli)} ${DOSE_UNIT_LABELS[unit]}`;
}

/** Nome para comparar e garantir um só remédio por nome: sem caixa, acento nem espaço repetido. */
export function normalizeMedicationName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** O nome como é guardado: sem espaço nas pontas e com um espaço entre as palavras. */
export function cleanMedicationName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

export const MAX_NAME_LENGTH = 60;
export const MAX_REASON_LENGTH = 280;

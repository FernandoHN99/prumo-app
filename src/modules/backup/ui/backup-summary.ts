import { formatCompetence } from "@/lib/competence";
import { formatCents } from "@/lib/money";
import { backupAreaOf, type BackupAreaKey } from "@/modules/backup/domain/full-backup-format";

// Resumo da conferência do backup único (spec 112): cada rota de área devolve o
// resumo no formato dela; aqui ele vira as mesmas linhas "Hoje × No backup" dos
// diálogos de antes, para o diálogo mostrar todas as áreas do mesmo jeito.

/** `table`: a tabela da linha, que diz de que parte da área ela é; nula nas linhas calculadas. */
export type SummaryRow = { table: string | null; label: string; current: string | null; file: string };

export type AreaSummary = {
  exportedAt: string;
  /** "de Jan/24 a Set/26", quando o arquivo tem meses. */
  range: string | null;
  rows: SummaryRow[];
  warnings: string[];
  /** Só valem quando o backup não traz os arquivos. */
  fileWarnings: FileWarning[];
};

/** O que não volta sem os arquivos, e a parte da área a que se refere (spec 145). */
export type FileWarning = { group: string; message: string };

type RawPreview = {
  exportedAt: string;
  file: Record<string, number>;
  current: Record<string, number>;
  firstMonth?: string | null;
  lastMonth?: string | null;
  firstCompetence?: string | null;
  lastCompetence?: string | null;
  /** O dia do primeiro e do último registro, "AAAA-MM-DD": doses (spec 120) e check-ins (spec 137). */
  firstDay?: string | null;
  lastDay?: string | null;
  pendingCents?: number;
  warnings?: string[];
  fileWarnings?: FileWarning[];
};

const count = (value: number | undefined) => (value ?? 0).toLocaleString("pt-BR");

/** "2026-11-30" -> "30/11/2026". */
const formatDay = (day: string) => day.split("-").reverse().join("/");

export function summarizePreview(key: BackupAreaKey, preview: unknown): AreaSummary {
  const raw = preview as RawPreview;
  const first = raw.firstMonth ?? raw.firstCompetence ?? null;
  const last = raw.lastMonth ?? raw.lastCompetence ?? null;

  const rows: SummaryRow[] = backupAreaOf(key).tables.map(({ key: table, label }) => ({
    table,
    label,
    current: count(raw.current[table]),
    file: count(raw.file[table]),
  }));

  if (typeof raw.pendingCents === "number") {
    rows.push({ table: null, label: "Saldo pendente", current: null, file: formatCents(raw.pendingCents, { signed: true }) });
  }

  const range =
    first && last
      ? `de ${formatCompetence(first)} a ${formatCompetence(last)}`
      : raw.firstDay && raw.lastDay
        ? `de ${formatDay(raw.firstDay)} a ${formatDay(raw.lastDay)}`
        : null;

  return {
    exportedAt: raw.exportedAt,
    range,
    rows,
    warnings: raw.warnings ?? [],
    fileWarnings: raw.fileWarnings ?? [],
  };
}

/** O que a restauração gravou, para o aviso depois de importar. */
export function describeRestored(key: BackupAreaKey, counts: Record<string, number>): string {
  switch (key) {
    case "investments":
      return `${count(counts.portfolioMonths)} competências e ${count(counts.positions)} posições`;
    case "familyExpenses":
      return `${count(counts.familyEntries)} lançamentos de ${count(counts.familyContacts)} pessoas`;
    case "income":
      return `${count(counts.incomeMonths)} meses, ${count(counts.incomePayslips)} holerites e ${count(counts.incomeEntries)} outras entradas`;
    case "health":
      return `${count(counts.medicationDoses)} doses de ${count(counts.medications)} remédios`;
    case "training":
      return `${count(counts.trainingActivities)} treinos e ${count(counts.trainingDays)} dias de gasto`;
    case "recovery":
      return `${count(counts.recoveryDays)} dias de sono e recuperação`;
    case "diet":
      return `${count(counts.dietCheckIns)} check-ins, ${count(counts.dietPlans)} dietas e ${count(counts.dietPhotos)} fotos`;
  }
}

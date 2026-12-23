import type { RecoveryMetric } from "@/modules/recovery/domain/recovery";
import { formatDuration, formatInteger } from "@/modules/training/ui/training-format";

// Nomes e formatos de Recuperação (spec 147).

export const METRIC_LABELS: Record<RecoveryMetric, string> = {
  sleepSeconds: "Sono",
  hrvMs: "HRV",
  restingHeartRate: "Repouso",
  wakeBattery: "Body Battery",
  stress: "Estresse",
};

export function formatMetric(metric: RecoveryMetric, value: number) {
  if (metric === "sleepSeconds") return formatDuration(value);
  if (metric === "hrvMs") return `${formatInteger(value)} ms`;
  if (metric === "restingHeartRate") return `${formatInteger(value)} bpm`;
  return formatInteger(value);
}

export const orDash = (metric: RecoveryMetric, value: number | null) => (value === null ? "—" : formatMetric(metric, value));

/** "+12 min" ou "−3 bpm", já no arredondamento da tela; nulo quando dá no mesmo. */
export function formatDifference(metric: RecoveryMetric, value: number, reference: number) {
  const unit = metric === "sleepSeconds" ? 60 : 1;
  const difference = (Math.round(value / unit) - Math.round(reference / unit)) * unit;
  return difference === 0 ? null : `${difference > 0 ? "+" : "−"}${formatMetric(metric, Math.abs(difference))}`;
}

const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });
/** "seg", "ter"… */
export const formatWeekday = (date: string) => weekday.format(new Date(`${date}T00:00:00Z`)).replace(".", "");

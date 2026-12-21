import { businessDayOf, businessTimeOf, previousDay } from "@/modules/health/domain/time";

// Textos da tela de Remédios (spec 120), sem depender da localidade do motor nem do relógio do navegador:
// o "hoje" vem do servidor (`HealthView.today`), então a tela escreve o mesmo texto no servidor e no cliente.

/** "Hoje, 08:40", "Ontem, 21:10" ou "22/11, 08:40" (com o ano, se não for o de hoje); sem dose, "Nenhuma". */
export function formatLastDose(iso: string | null, today: string): string {
  if (!iso) {
    return "Nenhuma";
  }

  const date = new Date(iso);
  const day = businessDayOf(date);
  const time = businessTimeOf(date);

  if (day === today) return `Hoje, ${time}`;
  if (day === previousDay(today)) return `Ontem, ${time}`;

  const [year, month, dayOfMonth] = day.split("-");
  return `${dayOfMonth}/${month}${year === today.slice(0, 4) ? "" : `/${year}`}, ${time}`;
}

export function pluralDoses(count: number): string {
  return `${count} ${count === 1 ? "dose" : "doses"}`;
}

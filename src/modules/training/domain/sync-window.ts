import { addDays, type DateOnly } from "@/modules/training/domain/training";

/** Quantos dias cada execução relê, para pegar o que o relógio enviou atrasado e o que foi editado ou apagado. */
export const SYNC_WINDOW_DAYS = 14;

/** Onde a sincronização recomeça: 14 dias atrás, ou na última leitura se ela for mais antiga (spec 144). */
export const resumeFrom = (today: DateOnly, lastSync: DateOnly | null): DateOnly => {
  const windowStart = addDays(today, -(SYNC_WINDOW_DAYS - 1));
  return lastSync && lastSync < windowStart ? lastSync : windowStart;
};

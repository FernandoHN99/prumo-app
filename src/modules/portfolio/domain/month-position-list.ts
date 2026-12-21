import { WatchedList } from "@/core/entities/watched-list";
import type { MonthPosition } from "@/modules/portfolio/domain/month-position";

// As posições do mês como lista observada (spec 142, F7): a mesma conta e ativo é a mesma posição. O repositório grava
// só as que entraram e as que saíram desde a carga.
export class MonthPositionList extends WatchedList<MonthPosition> {
  compareItems(a: MonthPosition, b: MonthPosition) {
    return a.accountId === b.accountId && a.assetId === b.assetId;
  }
}

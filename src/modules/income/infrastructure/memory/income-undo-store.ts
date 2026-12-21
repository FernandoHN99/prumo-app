import { memoryUndoStore } from "@/lib/memory-undo-store";
import type { IncomeUndoEntry, IncomeUndoStore } from "@/modules/income/application/ports/income";

// Desfazer da exclusão de um mês de Renda na memória do servidor, pelo adaptador comum.
export const memoryIncomeUndoStore: IncomeUndoStore = memoryUndoStore<IncomeUndoEntry>("incomeUndo");

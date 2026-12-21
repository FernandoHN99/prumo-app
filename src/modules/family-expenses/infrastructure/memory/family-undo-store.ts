import { memoryUndoStore } from "@/lib/memory-undo-store";
import type { FamilyUndoEntry, FamilyUndoStore } from "@/modules/family-expenses/application/ports/family";

// Desfazer de Gastos familiares na memória do servidor (spec 087), pelo adaptador comum.
export const memoryFamilyUndoStore: FamilyUndoStore = memoryUndoStore<FamilyUndoEntry>("familyUndo");

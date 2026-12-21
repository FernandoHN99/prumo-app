import { randomUUID } from "node:crypto";

// Desfazer na memória do servidor (Gastos familiares, Renda, Horas extras): o retrato fica alguns minutos, com o dono,
// e o navegador só recebe o token. Vencidos saem a cada gravação. Um mapa por área, guardado no `globalThis` para
// sobreviver ao recarregamento do servidor de desenvolvimento. Adaptador comum das portas de desfazer (spec 142).

export type ExpiringEntry = { expiresAt: number };

export type MemoryUndoStore<T extends ExpiringEntry> = {
  save(entry: T): string;
  read(token: string): T | null;
  delete(token: string): void;
};

export function memoryUndoStore<T extends ExpiringEntry>(key: string): MemoryUndoStore<T> {
  const holder = globalThis as unknown as Record<string, Map<string, T> | undefined>;
  const store: Map<string, T> = (holder[key] ??= new Map<string, T>());

  return {
    save(entry) {
      const now = Date.now();

      for (const [token, value] of store) {
        if (value.expiresAt < now) {
          store.delete(token);
        }
      }

      const token = randomUUID();
      store.set(token, entry);
      return token;
    },
    read: (token) => store.get(token) ?? null,
    delete: (token) => {
      store.delete(token);
    },
  };
}

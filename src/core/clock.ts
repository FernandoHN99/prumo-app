/** Relógio dos casos de uso (spec 142): os testes passam um fixo, o resto do app usa o do sistema. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export function fixedClock(at: Date | string): Clock {
  const value = new Date(at);
  return { now: () => new Date(value) };
}

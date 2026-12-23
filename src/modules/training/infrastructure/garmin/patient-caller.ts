import type { ToolCaller } from "@/modules/training/infrastructure/garmin/garmin-training-source";

const ATTEMPTS = 4;
const DEFAULT_WAIT_SECONDS = 60;

const pause = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/** A Garmin aceita 100 consultas por minuto: ao passar disso, espera o tempo que ela pede e repete (spec 147). */
export const patientCaller = (garmin: ToolCaller, wait: (seconds: number) => Promise<void> = pause): ToolCaller => ({
  async callTool(name, args) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await garmin.callTool(name, args);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (attempt === ATTEMPTS || !message.includes("HTTP 429")) throw error;
        await wait(Math.min(Number(/"retryInSeconds":(\d+)/.exec(message)?.[1] ?? DEFAULT_WAIT_SECONDS) + 1, 120));
      }
    }
  },
});

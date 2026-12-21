import { SEARCH_LIMIT_MONTHLY } from "@/modules/compensation/domain/parameters";

// Busca da equivalência (spec 114): a MENOR entrada que dá, no mínimo, o valor pedido. O valor de uma
// proposta PJ cresce com a nota, mas **cai de repente** em dois pontos da lei: quando o Fator R passa a
// ficar abaixo de 28% (Anexo III para o V, com pró-labore informado) e quando a distribuição de lucros
// passa de R$ 50 mil por mês (retenção de 10%). Bissecar a faixa inteira poderia cair na segunda
// solução, mais cara, depois do salto (achado da revisão do Codex, 2026-11-18). Por isso a busca varre
// uma grade fina, para cima, e só bisseca dentro da primeira célula em que o valor cruza o pedido, com os
// saltos conhecidos como pontos da grade para nenhuma célula atravessar um deles.

const GRID_START = 100;
const GRID_RATIO = 1.03;
/** Distância relativa entre um ponto de salto e os dois pontos da grade que o cercam. */
const JUMP_EPSILON = 1e-9;

export type Solution = { ok: true; x: number } | { ok: false; reason: "above-limit" | "below-floor" };

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Menor x em [0, limite] com `f(x) >= target`. `f` só pode ter quedas nos `jumps` informados; entre eles
 * cresce. Sem solução, diz se o valor pedido já é menor que `f(0)` ou maior que `f(limite)`.
 */
export function smallestAtLeast(f: (x: number) => number, target: number, jumps: readonly number[] = []): Solution {
  if (f(0) > target) {
    return { ok: false, reason: "below-floor" };
  }

  const points = new Set<number>([SEARCH_LIMIT_MONTHLY]);

  for (let x = GRID_START; x < SEARCH_LIMIT_MONTHLY; x *= GRID_RATIO) {
    points.add(x);
  }

  for (const jump of jumps) {
    if (jump > 0 && jump < SEARCH_LIMIT_MONTHLY) {
      points.add(jump * (1 - JUMP_EPSILON));
      points.add(jump * (1 + JUMP_EPSILON));
    }
  }

  let previous = 0;

  for (const x of [...points].sort((a, b) => a - b)) {
    if (f(x) >= target) {
      let low = previous;
      let high = x;

      for (let step = 0; step < 100 && high - low > 0.001; step += 1) {
        const middle = (low + high) / 2;

        if (f(middle) < target) {
          low = middle;
        } else {
          high = middle;
        }
      }

      return { ok: true, x: round2(high) };
    }

    previous = x;
  }

  return { ok: false, reason: "above-limit" };
}

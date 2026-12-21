import type { PageKey } from "@/modules/access/domain/areas";

// Memória da tela Posições (spec 110): a faixa de competências é a mesma de
// Visão geral a Posições, então o caminho do usuário atravessa as duas. Quem abre
// um ativo, passa pela Visão geral e volta a Posições reencontra o ativo, desde
// que o mês não tenha mudado no caminho; mudando o mês, Posições recomeça na lista
// dele. A página do ativo grava o cookie e a lista o apaga; o menu só lê.

export const POSITION_MEMORY_COOKIE = "last-position";

export type PositionMemory = {
  /** Dono da memória: outro usuário no mesmo navegador não herda o ativo dele. */
  userId: string;
  /** Competência (`?mes=`) da página do ativo; nula quando o endereço não trazia. */
  month: string | null;
  /** Endereço da página do ativo, com a competência e os filtros de volta. */
  href: string;
  /** Nome do ativo, mostrado no menu. */
  label: string;
};

/** O que o menu precisa para levar de volta ao ativo. */
export type PositionReturn = Pick<PositionMemory, "href" | "label" | "month">;

// O cookie vem do navegador: só endereços da página de posição e meses no formato
// de sempre entram no menu, qualquer outra coisa é descartada.
const HREF = /^\/posicoes\/[\w-]+\/[\w-]+(\?[^#\s]*)?$/;
const MONTH = /^\d{4}-\d{2}$/;
const LABEL_MAX = 80;

export function serializePositionMemory(memory: PositionMemory): string {
  return encodeURIComponent(JSON.stringify({ ...memory, label: memory.label.slice(0, LABEL_MAX) }));
}

/** Lê o cookie; vale só para o usuário da sessão e só com o formato esperado. */
export function parsePositionMemory(raw: string | undefined, userId: string): PositionReturn | null {
  if (!raw) {
    return null;
  }

  try {
    // O servidor pode entregar o valor já decodificado; o JSON decodificado começa em `{`.
    const value: unknown = JSON.parse(raw.startsWith("{") ? raw : decodeURIComponent(raw));

    if (typeof value !== "object" || value === null) {
      return null;
    }

    const { userId: owner, month, href, label } = value as Record<string, unknown>;

    if (
      owner !== userId ||
      typeof href !== "string" ||
      !HREF.test(href) ||
      typeof label !== "string" ||
      label.trim() === "" ||
      !(month === null || (typeof month === "string" && MONTH.test(month)))
    ) {
      return null;
    }

    return { href, label: label.slice(0, LABEL_MAX), month };
  } catch {
    return null;
  }
}

/**
 * O ativo a que "Posições" volta. Só vindo de outra tela (dentro de Posições o
 * item leva à lista, como a trilha) e na mesma competência em que o ativo foi aberto.
 */
export function positionsReturn(
  memory: PositionReturn | null | undefined,
  current: PageKey,
  month: string | null,
): PositionReturn | null {
  return memory && current !== "positions" && memory.month === month ? memory : null;
}

"use client";

import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

import { confirmDiscardChanges } from "@/components/product/unsaved-changes";

/**
 * Onde o usuário está dentro de Posições, para a trilha do topo (specs 073 e
 * 110): uma posição ou as cotações.
 */
export type NavContext = { kind: "position" | "quotes"; label: string };

export type TrailSegment = { label: string; href?: string };

/**
 * Trilha do topo de Investimentos (spec 110), no lugar das abas e da pílula
 * "Você está em": "Investimentos › Posições › Porquinho". O último trecho é a
 * tela atual; os anteriores que têm endereço levam de volta a ela.
 */
export function PageTrail({ segments, kind }: { segments: readonly TrailSegment[]; kind?: NavContext["kind"] }) {
  return (
    <nav aria-label="Você está em" data-testid="nav-trail" data-kind={kind} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-[length:var(--fs-12)] leading-none">
        {segments.map((segment, index) => {
          const last = index === segments.length - 1;

          return (
            <li key={`${index}:${segment.label}`} className={last ? "flex min-w-0 items-center gap-1.5" : "flex shrink-0 items-center gap-1.5"}>
              {index > 0 ? <CaretRightIcon aria-hidden="true" size={10} weight="bold" className="shrink-0 text-muted-foreground/60" /> : null}
              {segment.href && !last ? (
                <Link
                  href={segment.href}
                  onClick={(event) => {
                    if (!confirmDiscardChanges()) event.preventDefault();
                  }}
                  className="rounded text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {segment.label}
                </Link>
              ) : (
                <span
                  aria-current={last ? "page" : undefined}
                  className={last ? "truncate font-medium text-foreground max-sm:leading-snug max-sm:whitespace-normal" : "text-muted-foreground"}
                >
                  {segment.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

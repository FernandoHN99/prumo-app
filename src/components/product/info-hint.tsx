"use client";

import { Popover } from "@base-ui/react/popover";
import { InfoIcon } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";

// O ícone (i) que abre uma explicação curta (spec 114): no lugar de um parágrafo de ajuda fixo na tela.
// Abre ao passar o mouse (`hover`), ao toque ou ao clique, serve ao celular e ao computador, e fecha
// com Esc ou fora do balão. `inherit` herda a cor do texto ao redor, para ficar dentro de um botão
// de seleção sem brigar com ele.

export function InfoHint({
  label,
  children,
  testId,
  contentTestId,
  hover = false,
  inherit = false,
}: {
  /** Nome acessível do botão, que diz sobre o que é a explicação. */
  label: string;
  children: ReactNode;
  testId?: string;
  contentTestId?: string;
  /** Abre também ao passar o mouse, com um pequeno atraso. */
  hover?: boolean;
  /** Pequeno, na cor do texto ao redor. */
  inherit?: boolean;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={label}
        data-testid={testId}
        openOnHover={hover}
        delay={hover ? 120 : undefined}
        closeDelay={hover ? 80 : undefined}
        className={
          inherit
            ? "grid size-8 shrink-0 place-items-center rounded-full opacity-70 outline-none transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:opacity-100 sm:size-7"
            : "grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:text-primary sm:size-8"
        }
      >
        <InfoIcon aria-hidden="true" size={inherit ? 15 : 18} weight="duotone" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={12} className="z-[60] outline-none">
          <Popover.Popup
            data-testid={contentTestId}
            className="w-[min(20rem,calc(100vw-1.5rem))] origin-[var(--transform-origin)] rounded-xl border border-border bg-popover p-3.5 text-xs leading-relaxed text-popover-foreground shadow-xl outline-none transition-[scale,opacity] duration-100 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

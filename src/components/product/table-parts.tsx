import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { tv } from "tailwind-variants";

import { cn } from "@/lib/utils";

// Peças das tabelas no padrão de Posições: a linha do cabeçalho, o botão que ordena e o total do rodapé.

export const tableHeadRow = tv({
  base: "border-b border-border/60 text-[length:var(--fs-9)] font-semibold tracking-[0.13em] text-muted-foreground uppercase",
});

export function SortButton({
  sorted,
  align = "left",
  onClick,
  children,
}: {
  sorted: false | "asc" | "desc";
  align?: "left" | "right";
  onClick: ((event: unknown) => void) | undefined;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 uppercase outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
        align === "right" && "w-full justify-end",
        sorted && "text-foreground",
      )}
    >
      {children}
      {sorted === "asc" ? (
        <ArrowUpIcon aria-hidden="true" size={10} weight="bold" />
      ) : sorted === "desc" ? (
        <ArrowDownIcon aria-hidden="true" size={10} weight="bold" />
      ) : null}
    </button>
  );
}

export function FooterValue({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <span className={cn("font-mono text-sm", emphasis ? "text-primary" : "text-foreground")}>{value}</span>
    </span>
  );
}

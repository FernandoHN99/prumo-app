import type { ReactNode } from "react";

/** Cabeçalho das telas da Dieta (spec 137), no padrão de Remédios: "Saúde" em cima e o título grande. */
export function DietHeader({ title, menu, subtitle, actions }: { title: string; menu?: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-6 border-b border-border/70 pb-8 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex items-center gap-3">
          {menu}
          <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">Saúde · Dieta</p>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">{title}</h1>
        {subtitle ? <p className="mt-3 text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div> : null}
    </header>
  );
}

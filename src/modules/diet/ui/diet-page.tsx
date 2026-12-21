import { BarbellIcon } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";

import { DietHeader } from "@/modules/diet/ui/diet-header";

/** Corpo das telas da Dieta (spec 137): largura, brilho de fundo e cabeçalho, como Remédios. */
export function DietPage({ title, menu, testId, subtitle, actions, children }: { title: string; menu?: ReactNode; testId: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div data-testid={testId} className="relative mx-auto w-full max-w-[1472px] px-5 py-8 pb-28 sm:px-7 sm:py-10 sm:pb-28 lg:pb-10 xl:px-12 xl:py-12">
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />
      <DietHeader title={title} menu={menu} subtitle={subtitle} actions={actions} />
      {children}
    </div>
  );
}

/** Estado vazio padrão (ícone, uma frase), enquanto não há dieta nem check-in. */
export function DietEmpty({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex min-h-[45dvh] flex-col items-center justify-center text-center" data-testid="diet-empty">
      <span className="grid size-12 place-items-center rounded-2xl border border-border bg-card text-primary">
        <BarbellIcon aria-hidden="true" size={22} weight="duotone" />
      </span>
      <h2 className="mt-6 text-2xl font-semibold tracking-[-0.04em]">{title}</h2>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

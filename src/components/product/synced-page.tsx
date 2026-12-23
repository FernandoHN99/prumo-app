import type { Icon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

import { LocalDateTime } from "@/components/product/local-time";

/** Corpo das telas de Saúde que vêm da Garmin (specs 144 e 147), no padrão de Remédios e Dieta. */
export function SyncedPage({
  area,
  title,
  menu,
  lastSync,
  testId,
  children,
}: {
  /** O texto pequeno de cima: "Saúde · Treinos". */
  area: string;
  title: string;
  menu?: ReactNode;
  lastSync: string | null;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className="relative mx-auto w-full max-w-[1472px] px-5 py-8 pb-28 sm:px-7 sm:py-10 sm:pb-28 lg:pb-10 xl:px-12 xl:py-12">
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />
      <header className="border-b border-border/70 pb-8">
        <div className="flex items-center gap-3">
          {menu}
          <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">{area}</p>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">{title}</h1>
        {lastSync ? (
          <p className="mt-3 text-sm text-muted-foreground" data-testid="garmin-last-sync">
            Garmin sincronizada em <LocalDateTime iso={lastSync} />
          </p>
        ) : null}
      </header>
      {children}
    </div>
  );
}

export function SyncedEmpty({ icon: EmptyIcon, title, text, testId }: { icon: Icon; title: string; text: string; testId: string }) {
  return (
    <div className="flex min-h-[45dvh] flex-col items-center justify-center text-center" data-testid={testId}>
      <span className="grid size-12 place-items-center rounded-2xl border border-border bg-card text-primary">
        <EmptyIcon aria-hidden="true" size={22} weight="duotone" />
      </span>
      <h2 className="mt-6 text-2xl font-semibold tracking-[-0.04em]">{title}</h2>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

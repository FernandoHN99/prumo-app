"use client";

import { Switch } from "@base-ui/react/switch";
import { useState, useTransition } from "react";

import { setAreaEnabledAction } from "@/app/actions/areas";
import type { AppModule } from "@/generated/prisma/enums";
import { AREA_TOGGLES, type AreaToggle } from "@/modules/access/domain/area-toggles";

// "Áreas" da Configuração (spec 121): um interruptor por área do aplicativo. Salva na hora, e o menu muda
// no mesmo instante. Desligar não apaga os dados, só esconde a área; ligar de novo traz tudo de volta.

const GROUPS = ["Finanças", "Saúde", "Ferramentas"] as const;

export function AreasSection({ modules }: { modules: readonly AppModule[] }) {
  const [enabled, setEnabled] = useState<ReadonlySet<AppModule>>(() => new Set(modules));
  // O servidor manda as áreas de novo depois de cada escolha (ou de uma escolha feita em outro aparelho): a tela acompanha.
  const incoming = [...modules].sort().join(",");
  const [seen, setSeen] = useState(incoming);

  if (seen !== incoming) {
    setSeen(incoming);
    setEnabled(new Set(modules));
  }

  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const toggle = (area: AreaToggle, next: boolean) => {
    const before = enabled;
    setEnabled((current) => {
      const copy = new Set(current);
      if (next) copy.add(area.module);
      else copy.delete(area.module);
      return copy;
    });
    setMessage(null);

    startTransition(async () => {
      const result = await setAreaEnabledAction({ module: area.module, enabled: next });

      if (!result.ok) {
        setEnabled(before);
      }

      setMessage({ tone: result.ok ? "ok" : "error", text: result.message });
    });
  };

  return (
    <section aria-labelledby="areas-title" className="premium-panel rounded-[24px] p-5 sm:p-7" data-testid="areas-section">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="areas-title" className="text-base font-semibold tracking-[-0.025em]">
          Áreas
        </h2>
        <p className="text-[length:var(--fs-11)] text-muted-foreground" role="status" aria-live="polite" data-testid="areas-message">
          {message ? <span className={message.tone === "error" ? "text-destructive" : undefined}>{message.text}</span> : null}
        </p>
      </div>
      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
        Escolha o que aparece no menu. Desligar uma área só a esconde: os dados dela continuam guardados.
      </p>

      <div className="mt-5 grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
        {GROUPS.map((group) => (
          <div key={group}>
            <p className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">{group}</p>
            <ul className="mt-2 divide-y divide-border/50 rounded-xl border border-border/70">
              {AREA_TOGGLES.filter((area) => area.group === group).map((area) => {
                const blocked = area.requires !== undefined && !enabled.has(area.requires);
                const checked = enabled.has(area.module);

                return (
                  <li key={area.module} className="flex items-start gap-3 px-3.5 py-3">
                    <div className="min-w-0 flex-1">
                      <p id={`area-${area.module}`} className="text-sm font-medium text-foreground">
                        {area.label}
                      </p>
                      <p className="mt-0.5 text-[length:var(--fs-11)] leading-4 text-muted-foreground">{area.description}</p>
                      {blocked ? (
                        <p className="mt-1 text-[length:var(--fs-11)] leading-4 text-warning-foreground">Precisa de Investimentos ligado.</p>
                      ) : null}
                    </div>
                    <Switch.Root
                      checked={checked}
                      onCheckedChange={(next) => toggle(area, next)}
                      disabled={pending || blocked}
                      aria-labelledby={`area-${area.module}`}
                      data-testid={`area-toggle-${area.module}`}
                      className="relative mt-0.5 inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-border bg-background/60 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-40 data-checked:border-primary/40 data-checked:bg-primary/25"
                    >
                      <Switch.Thumb className="block size-4 translate-x-1 rounded-full bg-muted-foreground transition-[translate,background-color] duration-150 data-checked:translate-x-5 data-checked:bg-primary" />
                    </Switch.Root>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

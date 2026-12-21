"use client";

import { Popover } from "@base-ui/react/popover";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { UsdPerformanceResult } from "@/modules/portfolio/domain/usd-performance";
import { formatPercent } from "@/modules/portfolio/presentation/portfolio-format";
import { formatSignedBrl, formatSignedUsd } from "@/modules/portfolio/presentation/position-page";

/**
 * Rendimento em dólar (spec 113), dentro do card "Rendimento", no mesmo padrão
 * do "Melhor e pior mês": um botão discreto abre um popover. Separa o ganho do
 * ativo, em US$ como a corretora mostra, do efeito do dólar em reais.
 */
export function UsdBreakdown({ usd }: { usd: UsdPerformanceResult | null }) {
  if (!usd || (!usd.ok && usd.reason !== "missing-usd")) {
    return null;
  }

  return (
    <Popover.Root>
      <Popover.Trigger
        data-testid="position-usd-breakdown"
        className="group mt-3 -ml-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[length:var(--fs-11)] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:text-foreground"
      >
        Rendimento em dólar
        <CaretDownIcon
          aria-hidden="true"
          size={10}
          weight="bold"
          className="transition-transform duration-150 group-data-popup-open:rotate-180"
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={12} className="z-[60] outline-none">
          <Popover.Popup
            aria-label="Rendimento em dólar"
            className="w-[min(19rem,calc(100vw-1.5rem))] origin-[var(--transform-origin)] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl outline-none transition-[scale,opacity] duration-100 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
          >
            {usd.ok ? <Details performance={usd.performance} /> : <MissingUsd />}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Details({ performance }: { performance: Extract<UsdPerformanceResult, { ok: true }>["performance"] }) {
  const p = performance;
  const rate = (value: number) => value.toFixed(4).replace(".", ",");
  // Alta do dólar entre o câmbio médio das compras e o de hoje: é o efeito cambial sobre o valor aplicado.
  const fxPercent = p.averageRate ? (p.currentRate / p.averageRate - 1) * 100 : null;

  return (
    <div className="space-y-3" data-testid="position-usd-details">
      <Section title={p.hasRealized ? "Em aberto" : null}>
        <Row
          label="Rendimento do ativo"
          value={formatSignedUsd(p.assetGainUsd)}
          tone={p.assetGainUsd}
          note={p.assetGainPercent !== null ? formatPercent(p.assetGainPercent) : undefined}
          testId="position-usd-asset-gain"
        />
        <Row
          label="Efeito cambial"
          value={formatSignedBrl(p.fxOpenBrl)}
          tone={p.fxOpenBrl}
          note={fxPercent !== null ? formatPercent(fxPercent) : undefined}
          testId="position-usd-fx"
        />
      </Section>

      {p.hasRealized ? (
        <Section title="Já realizado nas vendas">
          <Row label="Ganho do ativo" value={formatSignedUsd(p.realizedUsd)} tone={p.realizedUsd} testId="position-usd-realized" />
          <Row label="Efeito cambial" value={formatSignedBrl(p.fxRealizedBrl)} tone={p.fxRealizedBrl} />
        </Section>
      ) : null}

      <p className="border-t border-border pt-2 text-[length:var(--fs-11)] text-muted-foreground" data-testid="position-usd-rates">
        Câmbio das compras <span className="font-mono text-foreground/90">{p.averageRate !== null ? rate(p.averageRate) : "—"}</span>
        {" → "}
        hoje <span className="font-mono text-foreground/90">{rate(p.currentRate)}</span>
      </p>

      {p.approximate ? (
        <p className="text-[length:var(--fs-11)] text-muted-foreground" data-testid="position-usd-approximate">
          Aproximado: parte do custo em US$ foi estimada pelo câmbio da data da compra.
        </p>
      ) : null}
    </div>
  );
}

function MissingUsd() {
  return (
    <p className="text-xs text-muted-foreground" data-testid="position-usd-missing">
      Sem o valor em US$ de alguma compra ou venda, e sem o dólar da data para estimá-lo. Edite a movimentação e
      informe o valor em US$ para ver o rendimento em dólar.
    </p>
  );
}

function Section({ title, children }: { title: string | null; children: ReactNode }) {
  return (
    <section>
      {title ? <h3 className="mb-1 text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{title}</h3> : null}
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

function Row({
  label,
  value,
  tone,
  note,
  strong,
  muted,
  testId,
}: {
  label: string;
  value: string;
  tone: number;
  note?: string;
  strong?: boolean;
  /** Linha de apoio (valor atual e custo): sem cor de ganho ou perda. */
  muted?: boolean;
  testId?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className={cn("text-xs", muted ? "text-muted-foreground" : strong ? "font-medium text-foreground" : "text-foreground/90")}>{label}</p>
        {note ? <p className="mt-0.5 text-[length:var(--fs-10)] text-muted-foreground">{note}</p> : null}
      </div>
      <p
        data-testid={testId}
        className={cn(
          "shrink-0 font-mono text-xs",
          muted ? "text-muted-foreground" : tone >= 0 ? "text-primary" : "text-destructive",
          strong && "font-semibold",
        )}
      >
        {value}
      </p>
    </div>
  );
}

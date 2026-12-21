import { tv } from "tailwind-variants";

// Esqueleto de carregamento das telas (spec 125). É estático de propósito:
// sem cookies nem consultas, para o Next poder pré-carregá-lo e mostrá-lo na
// hora da navegação. A moldura real (barra lateral) é montada dentro de cada
// página, então o esqueleto leva um molde da barra expandida no computador.
// Os blocos usam o mesmo `premium-panel` e `metric-card` das telas; o pulso
// só roda para quem não pediu menos movimento.

const skeleton = tv({
  slots: {
    block: "rounded-lg bg-white/[0.06] motion-safe:animate-pulse",
    sidebar: "hidden h-[100dvh] w-[248px] shrink-0 border-r border-border/70 bg-background lg:sticky lg:top-0 lg:block",
    header: "flex h-16 items-center gap-3 border-b border-border/70 px-4 sm:px-6",
    body: "mx-auto w-full max-w-[1472px] space-y-6 px-5 py-8 sm:px-7 sm:py-10 xl:px-12",
    kpi: "metric-card rounded-2xl p-4 sm:p-5",
    panel: "premium-panel rounded-[24px] p-5 sm:p-7",
  },
});

const parts = skeleton();

export type PageSkeletonProps = {
  /** Quantos cartões de indicador aparecem no topo (0 para telas sem eles). */
  kpis?: number;
  /** Painéis abaixo dos indicadores: `chart` reserva a altura de um gráfico; `rows` simula uma lista. */
  panels?: Array<"chart" | "rows">;
};

function Bar({ className }: { className: string }) {
  return <div className={parts.block({ className })} />;
}

export function PageSkeleton({ kpis = 4, panels = ["chart", "rows"] }: PageSkeletonProps) {
  return (
    <div className="bg-background lg:flex" aria-busy="true">
      <span role="status" className="sr-only">
        Carregando a tela
      </span>
      <div className={parts.sidebar()}>
        <div className="flex h-16 items-center px-4">
          <Bar className="h-5 w-32" />
        </div>
        <div className="space-y-2 px-3 pt-4">
          {[0, 1, 2, 3].map((item) => (
            <Bar key={item} className="h-9 w-full" />
          ))}
        </div>
      </div>

      <main className="app-canvas min-h-[100dvh] min-w-0 flex-1 bg-background">
        <div className={parts.header()}>
          <Bar className="h-4 w-48" />
        </div>

        <div className={parts.body()}>
          <div className="space-y-3 border-b border-border/70 pb-8">
            <Bar className="h-3 w-28" />
            <Bar className="h-9 w-72 max-w-full" />
          </div>

          {kpis > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              {Array.from({ length: kpis }, (_, index) => (
                <div key={index} className={parts.kpi()}>
                  <Bar className="h-2.5 w-20" />
                  <Bar className="mt-5 h-7 w-28 max-w-full" />
                  <Bar className="mt-2 h-3 w-24 max-w-full" />
                </div>
              ))}
            </div>
          ) : null}

          {panels.map((panel, index) => (
            <div key={index} className={parts.panel()}>
              <Bar className="h-4 w-40" />
              {panel === "chart" ? (
                <Bar className="mt-6 h-[260px] w-full sm:h-[320px]" />
              ) : (
                <div className="mt-6 space-y-3">
                  {[0, 1, 2, 3, 4].map((row) => (
                    <Bar key={row} className="h-10 w-full" />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

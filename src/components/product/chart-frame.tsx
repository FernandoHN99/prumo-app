"use client";

import type { ComponentProps, ReactNode } from "react";
import { ResponsiveContainer } from "recharts";

import { useTouchTooltip } from "@/components/product/use-touch-tooltip";
import { cn } from "@/lib/utils";

type ChartFrameProps = Omit<ComponentProps<"div">, "children"> & {
  /** O gráfico do Recharts (`BarChart`, `LineChart`…). */
  children: ReactNode & ComponentProps<typeof ResponsiveContainer>["children"];
  /** Só para quem precisa de `isTouch()`; sem isso a moldura cria o seu. */
  touch?: ReturnType<typeof useTouchTooltip>;
  /** O gráfico é mais largo que a tela e rola de lado. */
  scrollsSideways?: boolean;
};

/**
 * Moldura de todo gráfico (spec 128). No toque: a indicação aparece enquanto o
 * dedo está no gráfico (spec 078), o toque longo não seleciona os rótulos dos
 * eixos, arrastar de lado percorre os valores e arrastar para cima rola a
 * página. `className` define a altura.
 */
export function ChartFrame({ children, className, touch, scrollsSideways = false, ...props }: ChartFrameProps) {
  const own = useTouchTooltip();

  return (
    <div
      data-chart-frame=""
      className={cn(
        "w-full select-none [-webkit-touch-callout:none]",
        scrollsSideways ? "touch-manipulation" : "touch-pan-y touch-pinch-zoom",
        className,
      )}
      {...(touch ?? own).containerProps}
      {...props}
    >
      <ResponsiveContainer height="100%" width="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

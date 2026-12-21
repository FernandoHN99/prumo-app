"use client";

import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

// Puxar para atualizar (spec 133). No toque, arrastar para baixo com a tela no topo relê os dados dela com
// `router.refresh()`, como o `LiveRefresh`, sem perder filtros nem o que está na tela. Não vale com diálogo,
// folha ou menu abertos, nem quando o toque começa numa lista que ainda tem o que rolar para cima.

/** Quanto o indicador precisa descer para soltar e atualizar; o dedo anda o dobro. */
const THRESHOLD = 64;
const MAX_PULL = 96;
/** O indicador não pisca quando a releitura é instantânea. */
const MIN_SPIN_MS = 500;

const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]') !== null;

function insideScrolled(target: EventTarget | null) {
  for (let node = target instanceof Element ? target : null; node && node !== document.body; node = node.parentElement) {
    if (node.scrollTop > 0) return true;
  }

  return false;
}

export function PullToRefresh() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pull, setPull] = useState(0);
  const [holding, setHolding] = useState(false);
  const refreshing = holding || isPending;

  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let distance = 0;
    let holdTimer: number | undefined;

    const reset = () => {
      start = null;
      distance = 0;
      setPull(0);
    };

    const onStart = (event: TouchEvent) => {
      const [touch] = event.touches;
      reset();

      if (event.touches.length !== 1 || !touch || window.scrollY > 0 || dialogOpen() || insideScrolled(event.target)) {
        return;
      }

      start = { x: touch.clientX, y: touch.clientY };
    };

    const onMove = (event: TouchEvent) => {
      const [touch] = event.touches;

      if (!start || !touch) {
        return;
      }

      const down = touch.clientY - start.y;

      // Gesto para os lados (faixas, gráficos, controles deslizantes), para cima ou com dois dedos: não é daqui.
      if (event.touches.length !== 1 || window.scrollY > 0 || (distance === 0 && (down <= 0 || Math.abs(touch.clientX - start.x) > down))) {
        reset();
        return;
      }

      if (event.cancelable) event.preventDefault();
      distance = Math.max(0, Math.min(down / 2, MAX_PULL));
      setPull(distance);
    };

    const onEnd = () => {
      const release = distance >= THRESHOLD;
      reset();

      // Sem conexão, a releitura trocaria a tela pelo erro do navegador.
      if (!release || !navigator.onLine) {
        return;
      }

      setHolding(true);
      window.clearTimeout(holdTimer);
      holdTimer = window.setTimeout(() => setHolding(false), MIN_SPIN_MS);
      startTransition(() => router.refresh());
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", reset);

    return () => {
      window.clearTimeout(holdTimer);
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
    };
  }, [router]);

  const offset = refreshing ? THRESHOLD : pull;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top,0px)] z-40 flex justify-center"
    >
      {offset > 0 ? (
        <div
          data-testid="pull-to-refresh"
          data-state={refreshing ? "refreshing" : offset >= THRESHOLD ? "ready" : "pulling"}
          className="grid size-10 place-items-center rounded-full border border-border bg-card text-primary shadow-lg"
          style={{ transform: `translateY(${offset - 28}px)`, opacity: Math.min(1, offset / THRESHOLD) }}
        >
          <ArrowClockwiseIcon
            aria-hidden="true"
            size={18}
            weight="bold"
            className={refreshing ? "animate-spin" : undefined}
            style={refreshing ? undefined : { transform: `rotate(${offset * 4}deg)` }}
          />
          {refreshing ? <span className="sr-only">Atualizando os dados</span> : null}
        </div>
      ) : null}
    </div>
  );
}

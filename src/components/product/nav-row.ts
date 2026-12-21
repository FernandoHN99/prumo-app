import { tv } from "tailwind-variants";

// Linhas da barra lateral e da gaveta (spec 110): a área (ícone de 18 px) e as
// telas dela, um nível abaixo. Um só item fica preenchido por vez (`current`);
// a área aberta, que guarda a tela atual, só ganha texto e ícone em destaque
// (`open`). Átomos usam `tailwind-variants` (guia de estilos).

export const navRow = tv({
  base: "nav-row group/area relative flex items-center rounded-xl outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/50",
  variants: {
    level: {
      area: "h-10 gap-3 px-3 text-[length:var(--fs-13)] font-medium max-sm:h-12 max-sm:text-base",
      page: "h-9 gap-2.5 px-2.5 text-[length:var(--fs-13)] font-medium max-sm:h-11 max-sm:text-base",
    },
    state: {
      current: "bg-sidebar-accent text-sidebar-accent-foreground",
      open: "text-foreground hover:bg-white/[0.04]",
      idle: "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
    },
    // Barra recolhida: só o ícone, centralizado.
    compact: { true: "justify-center px-0", false: "" },
  },
  defaultVariants: { level: "area", state: "idle", compact: false },
});

export const navRowIcon = tv({
  base: "shrink-0",
  variants: {
    state: {
      current: "text-primary",
      open: "text-primary",
      idle: "text-muted-foreground group-hover/area:text-foreground",
    },
  },
  defaultVariants: { state: "idle" },
});

/** Marca verde do item preenchido: na borda da barra, ou sobre o fio das telas. */
export const navRowMark = tv({
  base: "absolute rounded-full bg-primary",
  variants: {
    placement: {
      edge: "top-2.5 bottom-2.5 left-0 w-[3px] rounded-l-none",
      guide: "top-2 bottom-2 -left-[9px] w-[2px]",
    },
  },
  defaultVariants: { placement: "edge" },
});

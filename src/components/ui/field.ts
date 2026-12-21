import { tv } from "tailwind-variants";

/**
 * Campo de formulário do app (spec 128). Todo campo de texto sai daqui: no
 * toque, 44 px de altura (40 px dentro de tabelas e linhas densas) e texto de
 * 16 px, abaixo do qual o Safari do iPhone amplia a página. No mouse vale a
 * escala compacta. Não mude a altura por `className`: use `size`, porque um
 * `h-*` solto não vence a altura do toque.
 */
export const field = tv({
  base: "w-full border border-border text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/50",
  variants: {
    size: {
      default: "h-9 rounded-lg bg-background/60 px-2.5 text-xs pointer-coarse:h-11 pointer-coarse:text-base",
      compact: "h-8 rounded-lg bg-background/60 px-2 text-xs pointer-coarse:h-10 pointer-coarse:text-base",
      area: "h-auto min-h-16 resize-none rounded-lg bg-background/60 px-2.5 py-2 text-xs leading-5 pointer-coarse:text-base pointer-coarse:leading-6",
      search:
        "h-10 rounded-xl bg-card/60 pr-2.5 pl-9 text-xs placeholder:text-muted-foreground/70 sm:h-8 sm:rounded-lg sm:pl-8 pointer-coarse:h-11 pointer-coarse:text-base",
      // O número em destaque (dose, valor do card) é maior que os 16 px do
      // toque; o `<input>` leva `data-featured` para escapar da regra global.
      featured: "h-12 rounded-lg bg-background/60 px-2.5 text-lg",
    },
  },
  defaultVariants: { size: "default" },
});

export const inputClass = field();

/** `R$`, `%`, `h`: o texto preso dentro do campo cresce junto com ele no toque. */
export const adornmentClass = "text-[length:var(--fs-11)] text-muted-foreground pointer-coarse:text-sm";

/** Moldura dos campos compostos (data, mês, seletor), que têm o `<input>` por dentro. */
export const fieldBox = tv({
  base: "relative flex w-full items-center border bg-background/60 text-xs text-foreground transition-[border-color,box-shadow] duration-150 focus-within:ring-2 pointer-coarse:text-base",
  variants: {
    size: {
      default: "h-9 rounded-lg pointer-coarse:h-11",
      compact: "h-8 rounded-md pointer-coarse:h-10",
    },
  },
  defaultVariants: { size: "default" },
});

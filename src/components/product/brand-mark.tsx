import { tv, type VariantProps } from "tailwind-variants";

const brandMark = tv({
  base: "block shrink-0 ring-1 ring-white/10",
  variants: {
    size: {
      sm: "size-9 rounded-[9px]",
      md: "size-11 rounded-[11px]",
    },
  },
  defaultVariants: { size: "md" },
});

// O ícone do Prumo (spec 130). O mesmo desenho está em `src/app/icon.svg` e em
// `src/app/apple-icon.png`; mudou aqui, mude nos três.
export function BrandMark({ size }: VariantProps<typeof brandMark>) {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" className={brandMark({ size })}>
      <rect width="64" height="64" rx="16" fill="#123B29" />
      <path d="M17 17h30M32 17v11" fill="none" stroke="#ACEDC7" strokeWidth="5" strokeLinecap="round" />
      <path d="M32 25l12 13-12 12-12-12z" fill="#ACEDC7" />
    </svg>
  );
}

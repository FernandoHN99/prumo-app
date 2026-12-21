import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/ssr";

import { headerButton } from "@/components/product/page-controls";

/**
 * O botão "Ajustes" de toda tela com ajustes próprios (spec 116): as metas da
 * carteira na Visão geral, as regras das horas extras e os ajustes do CLT × PJ.
 * Mesmo texto, mesmo ícone e mesmo botão do topo; cada tela abre o próprio modal.
 */
export function AdjustmentsButton({ onClick, testId, expanded }: { onClick: () => void; testId?: string; expanded?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      className={headerButton({ variant: "secondary" })}
      data-testid={testId}
    >
      <SlidersHorizontalIcon aria-hidden="true" className="text-primary" size={16} weight="duotone" />
      Ajustes
    </button>
  );
}
